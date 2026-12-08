using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Billing;
using Teikem.Domain.Clients;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Migration;
using Teikem.Infrastructure.Persistence;
using R = Teikem.Domain.Sales.ReceivableRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 257 — importar el reporte «Facturas abiertas» (Open Invoices) de QuickBooks (POST /receivables/import, sales.receivables.import). QuickBooks es la fuente del
/// dinero cobrado: Teikem guarda una FOTO de las facturas abiertas del último reporte confirmado y concilia por número con sus facturas.
/// <list type="bullet">
/// <item>Simulación (dryRun, por omisión) → no escribe nada y devuelve el reporte; confirmar aplica en una transacción y deja quién, cuándo y la huella del archivo.</item>
/// <item>Factura del reporte con el mismo número que una de Teikem = conciliada (toma el saldo y queda OPEN); sin ella = externa, con el cliente del emparejador de
/// QuickBooks (<see cref="QuickBooksClientMatcher"/>) o, si no empareja, el de una factura conciliada con el mismo nombre; sin cliente = sin emparejar.</item>
/// <item>Factura de Teikem marcada en QuickBooks ANTES del corte que no salió en el reporte = por confirmar (TO_CONFIRM): no se marca cobrada sola; solo las que la
/// persona marcó (markToConfirmAsPaid o markAllToConfirmAsPaid) pasan a cobradas según QuickBooks (PAID_QB). Una pagada en Teikem que estaba abierta pasa a PAID_QB.
/// Marcadas después del corte o nunca exportadas: no se esperan (se listan aparte).</item>
/// <item>Pago sin aplicar, nota de crédito, asiento (saldo negativo) = créditos a favor del cliente.</item>
/// <item>Conflicto (Teikem la tenía pagada, cobrada según un reporte anterior o anulada y QuickBooks la trae abierta): se muestra con las dos versiones; al confirmar
/// gana QuickBooks y queda en ArInvoiceEvent. El vencimiento de Teikem prevalece en sus facturas (la diferencia se muestra).</item>
/// <item>Cambio grande: si más de 20 facturas abiertas y conciliadas dejarían de estarlo y son más del 30 %, confirmar exige confirmLargeChange (409 large_change).</item>
/// <item>El mismo archivo (misma huella) otra vez reemplaza su lote; un archivo distinto deja inactivos los anteriores (se conservan).</item>
/// </list>
/// </summary>
public sealed class ReceivableImportService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, ILookupCache lookups, SalesAnalysisSetupService setup)
{
    private int TenantId => ((TenantContext)tenant).RequireTenantId();

    private static string Cut(string s, int max) => s.Length <= max ? s : s[..max];
    private static string? CutOrNull(string? s, int max) => string.IsNullOrEmpty(s) ? null : s.Length <= max ? s : s[..max];

    private sealed record TeikemInvoice(int InvoiceId, Guid PublicId, string Number, int ClientId, string Status, DateOnly? IssueDate, DateOnly? DueDate, decimal Total,
        DateTime? QuickBooksAt, string? CollectionState, DateTime? CollectionAtUtc, int? CollectionBy);

    private sealed record Planned(ArOpenItem Item, QbOpenItemRow Row, TeikemInvoice? Invoice);

    /// <summary>Simula o confirma el reporte. <paramref name="markPaid"/> = números de factura por confirmar que la persona decidió marcar cobradas.</summary>
    public async Task<ArImportReportDto> ImportAsync(string fileName, byte[] content, DateOnly? cutoffDate, bool dryRun, bool confirmLargeChange,
        IReadOnlyCollection<string>? markPaid, bool markAllPaid, CancellationToken ct)
    {
        if (content is null || content.Length == 0) throw new ValidationException("file", R.FileRequiredMessage);
        if (content.LongLength > R.MaxFileBytes) throw new ValidationException("file", R.FileTooLargeMessage);
        QbOpenInvoicesReport parsed;
        try { parsed = QuickBooksOpenInvoicesParser.Parse(QuickBooksDetailReportParser.Decode(content)); }
        catch (FormatException ex) { throw new ValidationException("file", ex.Message); }
        var today = clock.Today;
        var cutoff = cutoffDate ?? parsed.MaxDate ?? today;
        if (cutoff > today) throw new ValidationException("cutoffDate", R.CutoffInFutureMessage);
        if (cutoff < R.MinDate) throw new ValidationException("cutoffDate", R.CutoffTooOldMessage);
        var hash = QuickBooksDetailReportParser.Hash(content);
        var tenantId = TenantId;
        var settings = await ReceivableQueries.SettingsAsync(db, tenantId, ct);
        var warnings = new List<string>(parsed.Warnings);
        var marked = (markPaid ?? Array.Empty<string>()).Select(R.DocKey).Where(k => k.Length > 0).ToHashSet(StringComparer.Ordinal);

        // ---- facturas de Teikem (todas las que tienen número y no son borrador) y estatus
        var statusCodes = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == BillingCodes.InvoiceStatusDomain)
            .ToDictionaryAsync(s => s.StatusCodeId, s => s.InternalCode, ct);
        var invoices = (await db.Set<Invoice>().AsNoTracking()
                .Select(i => new { i.InvoiceId, i.PublicId, i.InvoiceNumber, i.ClientId, i.StatusCodeId, i.IssueDate, i.DueDate, i.Subtotal, i.TaxAmount, i.QuickBooksAt,
                    i.CollectionState, i.CollectionAtUtc, i.CollectionBy })
                .ToListAsync(ct))
            .Select(i => new TeikemInvoice(i.InvoiceId, i.PublicId, i.InvoiceNumber, i.ClientId, statusCodes.GetValueOrDefault(i.StatusCodeId, string.Empty), i.IssueDate,
                i.DueDate, Math.Round(i.Subtotal + i.TaxAmount, 2), i.QuickBooksAt, i.CollectionState, i.CollectionAtUtc, i.CollectionBy))
            .Where(i => i.Status != InvoiceStatuses.Draft && i.Number.Length > 0)
            .ToList();
        var byNumber = invoices.GroupBy(i => R.DocKey(i.Number)).ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);

        // ---- emparejar y clasificar cada fila
        var matcher = await QuickBooksClientMatcher.LoadAsync(db, lookups, ct);
        var planned = new List<Planned>(parsed.Rows.Count);
        var conflicts = new List<(QbOpenItemRow Row, TeikemInvoice Inv, string Kind)>();
        var matchedIds = new HashSet<int>();
        foreach (var row in parsed.Rows)
        {
            TeikemInvoice? inv = null;
            if (row.ItemType == ArCodes.ItemInvoice && !R.IsCredit(row.OpenBalance) && row.Number is string num && byNumber.TryGetValue(R.DocKey(num), out var found))
            {
                if (found.Status == InvoiceStatuses.Void) conflicts.Add((row, found, ArCodes.ConflictVoidInTeikem));
                else if (matchedIds.Add(found.InvoiceId)) inv = found;
            }
            var item = new ArOpenItem
            {
                TenantId = tenantId, SourceLine = row.Line, ItemType = row.ItemType, DocNumber = CutOrNull(row.Number, 40), DocDate = row.Date, DueDate = row.DueDate,
                NameRaw = Cut(row.Name, 200), TermsRaw = CutOrNull(row.Terms, 40), PoNumber = CutOrNull(row.PoNumber, 40), AgingDays = row.Aging,
                OpenBalance = row.OpenBalance,
            };
            if (inv is not null)
            {
                (item.InvoiceId, item.ClientId, item.Origin, item.DueDateTeikem) = (inv.InvoiceId, inv.ClientId, ArCodes.OriginMatched, inv.DueDate);
                item.DueDateDiff = inv.DueDate != row.DueDate;
                if (inv.Status == InvoiceStatuses.Paid) conflicts.Add((row, inv, ArCodes.ConflictPaidInTeikem));
                else if (inv.CollectionState == ArCodes.StatePaidQb) conflicts.Add((row, inv, ArCodes.ConflictConfirmedPaid));
            }
            else
            {
                // el anulado en Teikem sigue siendo de su cliente
                var voided = conflicts.Where(c => c.Row == row).Select(c => (int?)c.Inv.ClientId).FirstOrDefault();
                item.ClientId = voided ?? matcher.Match(row.Name);
            }
            planned.Add(new Planned(item, row, inv));
        }
        // el nombre de QuickBooks de una factura conciliada dice quién es el cliente de las demás filas con ese nombre (si es uno solo)
        var learned = planned.Where(p => p.Invoice is not null).GroupBy(p => SalesAnalysisRules.NameKey(p.Item.NameRaw))
            .Where(g => g.Select(p => p.Item.ClientId).Distinct().Count() == 1).ToDictionary(g => g.Key, g => g.First().Item.ClientId!.Value, StringComparer.Ordinal);
        foreach (var p in planned.Where(p => p.Invoice is null))
        {
            if (p.Item.ClientId is null && learned.TryGetValue(SalesAnalysisRules.NameKey(p.Item.NameRaw), out var cid)) p.Item.ClientId = cid;
            p.Item.Origin = R.OriginOf(false, p.Item.ClientId is not null);
        }

        // ---- facturas de Teikem que no salieron en el reporte
        var toConfirm = new List<(TeikemInvoice Inv, bool Paid)>();
        var autoPaid = new List<TeikemInvoice>();
        var notExpected = new List<(TeikemInvoice Inv, string Reason)>();
        foreach (var inv in invoices.Where(i => !matchedIds.Contains(i.InvoiceId) && i.Status != InvoiceStatuses.Void))
        {
            var markedDay = inv.QuickBooksAt is DateTime qa ? clock.DayOf(qa) : (DateOnly?)null;
            if (R.ExpectedInReport(markedDay, cutoff))
            {
                if (inv.Status == InvoiceStatuses.Paid)
                {
                    if (inv.CollectionState is ArCodes.StateOpen or ArCodes.StateToConfirm) autoPaid.Add(inv);
                    continue;
                }
                if (inv.CollectionState == ArCodes.StatePaidQb) continue;   // ya confirmada cobrada
                toConfirm.Add((inv, markAllPaid || marked.Contains(R.DocKey(inv.Number))));
            }
            else if (inv.Status != InvoiceStatuses.Paid)
                notExpected.Add((inv, inv.QuickBooksAt is null ? ArCodes.NotExpectedNotExported : ArCodes.NotExpectedAfterCutoff));
        }

        // ---- protección contra un reporte incompleto
        var previouslyOpen = invoices.Count(i => i.CollectionState == ArCodes.StateOpen);
        var leaving = toConfirm.Count(t => t.Inv.CollectionState == ArCodes.StateOpen) + autoPaid.Count(i => i.CollectionState == ArCodes.StateOpen);
        var large = R.IsLargeChange(previouslyOpen, leaving);
        if (!dryRun && large && !confirmLargeChange) throw new ReceivableLargeChangeException(leaving, previouslyOpen);

        // ---- totales
        var debits = planned.Where(p => !R.IsCredit(p.Item.OpenBalance)).ToList();
        var creditRows = planned.Where(p => R.IsCredit(p.Item.OpenBalance)).ToList();
        var totalOpen = debits.Sum(p => p.Item.OpenBalance);
        var totalCredits = -creditRows.Sum(p => p.Item.OpenBalance);
        var totalOverdue = R.Aging(debits.Select(p => new ArDebit(p.Item.OpenBalance, p.Item.DocDate,
            R.EffectiveDueDate(p.Item.Origin, p.Item.DueDateTeikem, p.Item.DueDate, p.Item.DocDate, p.Item.TermsRaw), false)), today).Overdue;

        // ---- lo ya importado
        var sameFile = await db.Set<ArImportBatch>().AsNoTracking().Where(b => b.Sha256 == hash && b.ReplacedAtUtc == null)
            .OrderByDescending(b => b.ImportedAtUtc).Select(b => new { b.ArImportBatchId, b.PublicId }).ToListAsync(ct);
        var action = sameFile.Count > 0 ? ArCodes.ActionReplaceSameFile : ArCodes.ActionNew;

        // ---- nombres para el reporte
        var clientIds = planned.Select(p => p.Item.ClientId).OfType<int>().Concat(invoices.Select(i => i.ClientId)).Distinct().ToList();
        var clients = await db.Set<Client>().AsNoTracking().Where(c => clientIds.Contains(c.ClientId))
            .ToDictionaryAsync(c => c.ClientId, c => new { c.PublicId, c.Name }, ct);
        Guid? ClientPid(int? id) => id is int i && clients.TryGetValue(i, out var c) ? c.PublicId : null;
        string? ClientName(int? id) => id is int i && clients.TryGetValue(i, out var c) ? c.Name : null;
        var userIds = conflicts.Select(c => c.Inv.CollectionBy).OfType<int>().ToList();
        var paidIds = conflicts.Where(c => c.Kind == ArCodes.ConflictPaidInTeikem).Select(c => c.Inv.InvoiceId).ToList();
        var lastPayments = paidIds.Count == 0 ? new Dictionary<int, (DateTime At, int? By)>()
            : (await db.Set<Payment>().AsNoTracking().Where(p => paidIds.Contains(p.InvoiceId) && p.VoidedAtUtc == null)
                    .Select(p => new { p.InvoiceId, p.PaidAtUtc, p.RecordedBy }).ToListAsync(ct))
                .GroupBy(p => p.InvoiceId).ToDictionary(g => g.Key, g => { var last = g.OrderByDescending(x => x.PaidAtUtc).First(); return (At: last.PaidAtUtc, By: last.RecordedBy); });
        userIds.AddRange(lastPayments.Values.Select(v => v.By).OfType<int>());
        var users = userIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName ?? u.Email ?? string.Empty, ct);

        Guid? batchPublicId = null;
        if (!dryRun)
            batchPublicId = await ApplyAsync(fileName, hash, cutoff, parsed, planned, toConfirm, autoPaid, sameFile.Select(s => s.ArImportBatchId).ToList(),
                totalOpen, totalOverdue, totalCredits, ct);

        // ---- el reporte
        var matched = planned.Where(p => p.Invoice is not null).Select(p => new ArImportMatchedDto(p.Item.DocNumber ?? string.Empty, p.Invoice!.PublicId,
            ClientPid(p.Invoice.ClientId) ?? Guid.Empty, ClientName(p.Invoice.ClientId) ?? string.Empty, p.Item.DocDate, p.Invoice.Total, p.Item.OpenBalance,
            p.Item.OpenBalance != p.Invoice.Total, p.Row.DueDate, p.Invoice.DueDate, p.Item.DueDateDiff, p.Invoice.CollectionState)).ToList();
        var external = debits.Where(p => p.Invoice is null).Select(p => new ArImportExternalDto(p.Row.Line, p.Item.DocNumber, p.Item.ItemType, p.Item.NameRaw,
            ClientPid(p.Item.ClientId), ClientName(p.Item.ClientId), p.Item.DocDate, p.Item.DueDate, p.Item.TermsRaw, p.Item.OpenBalance, p.Item.Origin)).ToList();
        var unmatched = UnmatchedNames(planned.Select(p => p.Item));
        var credits = creditRows.Select(p => new ArImportCreditDto(p.Row.Line, p.Item.ItemType, p.Row.QbType, p.Item.DocNumber, p.Item.NameRaw, ClientPid(p.Item.ClientId),
            ClientName(p.Item.ClientId), p.Item.DocDate, -p.Item.OpenBalance)).ToList();
        ArImportTeikemInvoiceDto Teikem(TeikemInvoice i, string? newState, bool markedPaid, string? reason)
            => new(i.PublicId, i.Number, ClientPid(i.ClientId) ?? Guid.Empty, ClientName(i.ClientId) ?? string.Empty, i.IssueDate, i.DueDate, i.Total, i.QuickBooksAt,
                i.CollectionState, newState, markedPaid, reason);
        var toConfirmDtos = toConfirm.OrderBy(t => t.Inv.IssueDate).ThenBy(t => t.Inv.Number)
            .Select(t => Teikem(t.Inv, t.Paid ? ArCodes.StatePaidQb : ArCodes.StateToConfirm, t.Paid, ArCodes.StateToConfirm)).ToList();
        var autoPaidDtos = autoPaid.OrderBy(i => i.Number).Select(i => Teikem(i, ArCodes.StatePaidQb, false, ArCodes.ConflictPaidInTeikem)).ToList();
        var notExpectedDtos = notExpected.OrderBy(t => t.Inv.IssueDate).ThenBy(t => t.Inv.Number).Select(t => Teikem(t.Inv, null, false, t.Reason)).ToList();
        var conflictDtos = conflicts.Select(c =>
        {
            DateTime? at = null; int? by = null;
            if (c.Kind == ArCodes.ConflictPaidInTeikem && lastPayments.TryGetValue(c.Inv.InvoiceId, out var lp)) (at, by) = (lp.At, lp.By);
            else if (c.Kind == ArCodes.ConflictConfirmedPaid) (at, by) = (c.Inv.CollectionAtUtc, c.Inv.CollectionBy);
            return new ArImportConflictDto(c.Row.Number ?? string.Empty, c.Inv.PublicId, ClientName(c.Inv.ClientId) ?? string.Empty, c.Kind, c.Inv.Status,
                c.Inv.CollectionState, at, by is int u ? users.GetValueOrDefault(u) : null, c.Inv.Total, c.Row.OpenBalance);
        }).ToList();
        var dueDiffs = planned.Where(p => p.Invoice is not null && p.Item.DueDateDiff)
            .Select(p => new ArImportDueDiffDto(p.Item.DocNumber ?? string.Empty, p.Invoice!.PublicId, p.Invoice.DueDate, p.Row.DueDate, "TEIKEM")).ToList();
        var counts = new ArImportCountsDto(planned.Count, matched.Count, external.Count(e => e.Origin == ArCodes.OriginExternal),
            planned.Count(p => p.Item.Origin == ArCodes.OriginUnmatched), credits.Count, toConfirm.Count(t => !t.Paid), toConfirm.Count(t => t.Paid), autoPaid.Count,
            notExpected.Count(t => t.Reason == ArCodes.NotExpectedNotExported), notExpected.Count(t => t.Reason == ArCodes.NotExpectedAfterCutoff), conflictDtos.Count,
            dueDiffs.Count, matched.Count(m => m.Partial));
        return new ArImportReportDto(dryRun, Path.GetFileName(fileName), hash, cutoff, parsed.MaxDate, action, batchPublicId, sameFile.Select(s => (Guid?)s.PublicId).FirstOrDefault(),
            counts, totalOpen, totalCredits, totalOverdue, parsed.ReportTotal, planned.Sum(p => p.Item.OpenBalance), large, previouslyOpen, leaving, large && !confirmLargeChange,
            matched, external, unmatched, credits, toConfirmDtos, autoPaidDtos, notExpectedDtos, conflictDtos, dueDiffs, warnings);
    }

    /// <summary>Nombres sin cliente (de cualquier tipo de fila), con su saldo neto y la fecha más vieja.</summary>
    public static List<ArUnmatchedNameDto> UnmatchedNames(IEnumerable<ArOpenItem> items)
        => items.Where(i => i.ClientId is null).GroupBy(i => i.NameRaw)
            .Select(g => new ArUnmatchedNameDto(g.Key, g.Count(), g.Sum(i => i.OpenBalance), g.Min(i => i.DocDate)))
            .OrderByDescending(u => Math.Abs(u.Amount)).ThenBy(u => u.NameRaw, StringComparer.Ordinal).ToList();

    // ---------------------------------------------------------------- confirmar

    private async Task<Guid> ApplyAsync(string fileName, string hash, DateOnly cutoff, QbOpenInvoicesReport parsed, List<Planned> planned,
        List<(TeikemInvoice Inv, bool Paid)> toConfirm, List<TeikemInvoice> autoPaid, List<int> sameFileIds, decimal totalOpen, decimal totalOverdue, decimal totalCredits,
        CancellationToken ct)
    {
        return await db.RunInTransactionAsync(async ct2 =>
        {
            var now = DateTime.UtcNow;
            var tenantId = TenantId;
            // el mismo archivo: su lote se reemplaza (sus filas se sustituyen por las nuevas); los demás activos quedan inactivos y se conservan
            if (sameFileIds.Count > 0)
            {
                var oldItems = db.Set<ArOpenItem>().Where(i => sameFileIds.Contains(i.ArImportBatchId));
                if (db.Database.IsRelational()) await oldItems.ExecuteDeleteAsync(ct2);
                else db.Set<ArOpenItem>().RemoveRange(await oldItems.ToListAsync(ct2));
            }
            foreach (var b in await db.Set<ArImportBatch>().AsTracking().Where(b => b.IsActive || sameFileIds.Contains(b.ArImportBatchId)).ToListAsync(ct2))
            {
                b.IsActive = false;
                if (sameFileIds.Contains(b.ArImportBatchId)) b.ReplacedAtUtc = now;
            }
            var batch = new ArImportBatch
            {
                TenantId = tenantId, FileName = Cut(Path.GetFileName(fileName) is { Length: > 0 } f ? f : "reporte.csv", 260), Sha256 = hash, CutoffDate = cutoff,
                ImportedAtUtc = now, ImportedBy = tenant.UserId, ItemCount = planned.Count,
                MatchedCount = planned.Count(p => p.Item.Origin == ArCodes.OriginMatched),
                ExternalCount = planned.Count(p => p.Item.Origin == ArCodes.OriginExternal && !R.IsCredit(p.Item.OpenBalance)),
                UnmatchedCount = planned.Count(p => p.Item.Origin == ArCodes.OriginUnmatched),
                ToConfirmCount = toConfirm.Count(t => !t.Paid), MarkedPaidCount = toConfirm.Count(t => t.Paid),
                CreditCount = planned.Count(p => R.IsCredit(p.Item.OpenBalance)),
                TotalOpen = totalOpen, TotalOverdue = totalOverdue, TotalCredits = totalCredits, ReportTotal = parsed.ReportTotal, IsActive = true,
            };
            db.Set<ArImportBatch>().Add(batch);
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);

            foreach (var chunk in planned.Select(p => p.Item).Chunk(1000))
            {
                foreach (var i in chunk) i.ArImportBatchId = batch.ArImportBatchId;
                db.Set<ArOpenItem>().AddRange(chunk);
                await db.SaveChangesAsync(ct2);
            }

            // estado de cobro de las facturas de Teikem (con su historial)
            var changes = new Dictionary<int, (string To, string Note)>();
            foreach (var p in planned.Where(p => p.Invoice is not null))
                changes[p.Invoice!.InvoiceId] = (ArCodes.StateOpen, p.Invoice.CollectionState is null or ArCodes.StateOpen ? R.EventReportedOpen : R.EventReopenedByQuickBooks);
            foreach (var (inv, paid) in toConfirm) changes[inv.InvoiceId] = paid ? (ArCodes.StatePaidQb, R.EventConfirmedPaid) : (ArCodes.StateToConfirm, R.EventToConfirm);
            foreach (var inv in autoPaid) changes[inv.InvoiceId] = (ArCodes.StatePaidQb, R.EventPaidInTeikem);
            foreach (var ids in changes.Keys.Chunk(500))
            {
                var tracked = await db.Set<Invoice>().AsTracking().Where(i => ids.Contains(i.InvoiceId)).ToListAsync(ct2);
                foreach (var inv in tracked)
                {
                    var (to, note) = changes[inv.InvoiceId];
                    var from = inv.CollectionState;
                    inv.CollectionBatchId = batch.ArImportBatchId;
                    if (from == to) continue;
                    (inv.CollectionState, inv.CollectionAtUtc, inv.CollectionBy) = (to, now, tenant.UserId);
                    db.Set<ArInvoiceEvent>().Add(new ArInvoiceEvent
                    {
                        TenantId = tenantId, InvoiceId = inv.InvoiceId, FromState = from, ToState = to, ArImportBatchId = batch.ArImportBatchId, Note = note, AtUtc = now,
                        By = tenant.UserId,
                    });
                }
                await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
            }
            return batch.PublicId;
        }, ct);
    }

    // ---------------------------------------------------------------- lotes y enlace a mano

    /// <summary>Los reportes confirmados, el vigente primero.</summary>
    public async Task<IReadOnlyList<ArBatchDto>> BatchesAsync(CancellationToken ct)
    {
        var batches = await db.Set<ArImportBatch>().AsNoTracking().OrderByDescending(b => b.ImportedAtUtc).ThenByDescending(b => b.ArImportBatchId).Take(200).ToListAsync(ct);
        var currentId = batches.Where(b => b.IsActive).Select(b => (int?)b.ArImportBatchId).FirstOrDefault();
        var userIds = batches.Select(b => b.ImportedBy).OfType<int>().Distinct().ToList();
        var users = userIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName ?? u.Email ?? string.Empty, ct);
        return batches.Select(b => new ArBatchDto(b.PublicId, b.FileName, b.Sha256, b.CutoffDate, b.ImportedAtUtc, b.ImportedBy,
            b.ImportedBy is int u ? users.GetValueOrDefault(u) : null, b.ItemCount, b.MatchedCount, b.ExternalCount, b.UnmatchedCount, b.ToConfirmCount, b.MarkedPaidCount,
            b.CreditCount, b.TotalOpen, b.TotalOverdue, b.TotalCredits, b.ReportTotal, b.IsActive, b.ArImportBatchId == currentId, b.ReplacedAtUtc)).ToList();
    }

    /// <summary>
    /// Enlaza a mano un nombre de QuickBooks a un cliente: lo guarda como enlace de cliente del emparejador (el mismo del análisis de ventas: re-enlaza también el
    /// historial) y re-enlaza las filas de la foto vigente con ese nombre que no son facturas de Teikem (quedan EXTERNAL).
    /// </summary>
    public async Task<ArLinkResultDto> LinkAsync(ArLinkRequest? req, CancellationToken ct)
    {
        if (req is null || string.IsNullOrWhiteSpace(req.Name)) throw new ValidationException("name", R.NameRequiredMessage);
        if (req.ClientId is not int clientId) throw new ValidationException("clientId", R.LinkClientRequiredMessage);
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == clientId).Select(c => new { c.ClientId, c.PublicId, c.Name }).FirstOrDefaultAsync(ct)
                     ?? throw new NotFoundException("Cliente", clientId);
        var name = req.Name.Trim();
        var history = await setup.LinkAsync(new SalesAliasRequest(SalesAnalysisCodes.AliasClient, name, clientId), ct);
        var key = SalesAnalysisRules.NameKey(name);
        var batch = await ReceivableQueries.CurrentBatchAsync(db, ct);
        var relinked = 0;
        if (batch is not null)
        {
            var batchId = batch.ArImportBatchId;
            var rows = await db.Set<ArOpenItem>().AsTracking().Where(i => i.ArImportBatchId == batchId && i.Origin != ArCodes.OriginMatched).ToListAsync(ct);
            foreach (var r in rows.Where(r => SalesAnalysisRules.NameKey(r.NameRaw) == key && (r.ClientId != clientId || r.Origin != ArCodes.OriginExternal)))
            {
                (r.ClientId, r.Origin) = (clientId, ArCodes.OriginExternal);
                relinked++;
            }
            await db.SaveChangesAsync(ct);
        }
        return new ArLinkResultDto(name, clientId, client.PublicId, client.Name, relinked, history.Relinked);
    }
}
