using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Billing;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using R = Teikem.Domain.Sales.ReceivableRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 257 — informe de morosidad (Análisis de ventas › Morosidad, sales.analysis.view) y cuentas por cobrar de un cliente (ficha y asistente de la orden). Todo sale
/// de la foto vigente (el último reporte de QuickBooks confirmado): saldo abierto, por vencer, vencido (sin gracia, a hoy), antigüedad (al día, 1–30, 31–60, 61–90,
/// +90), créditos y el bloqueo de cada cliente (con la gracia y el mínimo de la compañía). La ruta del cliente es la directa o la de su representante. Todo filtrado por
/// la compañía de la sesión; un cliente de otra compañía da 404.
/// </summary>
public sealed class ReceivableReportService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, PermissionService permissions)
{
    private int TenantId => ((TenantContext)tenant).RequireTenantId();
    private const string None = "NONE";

    private static ArAgingDto Dto(ArAging a) => new(a.Current, a.Days1To30, a.Days31To60, a.Days61To90, a.Over90);

    // ---------------------------------------------------------------- la foto

    private async Task<ArSnapshotDto> SnapshotAsync(ArImportBatch? batch, ArGuardSettings s, CancellationToken ct)
    {
        if (batch is null) return new ArSnapshotDto(false, null, null, null, null, null, null, false, s.MaxStaleDays);
        var by = batch.ImportedBy is int u ? await db.Users.AsNoTracking().Where(x => x.Id == u).Select(x => x.FullName ?? x.Email).FirstOrDefaultAsync(ct) : null;
        var today = clock.Today;
        return new ArSnapshotDto(true, batch.PublicId, batch.CutoffDate, batch.ImportedAtUtc, by, batch.FileName, today.DayNumber - batch.CutoffDate.DayNumber,
            R.IsStale(batch.CutoffDate, today, s.MaxStaleDays), s.MaxStaleDays);
    }

    // ---------------------------------------------------------------- informe

    private sealed record ClientInfo(int ClientId, Guid PublicId, string Code, string Name, int? RouteId, string? RouteName, int? RepId, string? RepName,
        Guid? ChainPublicId, string? ChainName, string OverdueGuard);

    private async Task<Dictionary<int, ClientInfo>> ClientInfoAsync(IReadOnlyCollection<int> ids, CancellationToken ct)
    {
        if (ids.Count == 0) return new Dictionary<int, ClientInfo>();
        var list = ids.ToList();
        var clients = await db.Set<Client>().AsNoTracking().Where(c => list.Contains(c.ClientId))
            .Select(c => new { c.ClientId, c.PublicId, c.Code, c.Name, c.SalesRouteId, c.SalesRepId, c.ChainId, c.OverdueGuard }).ToListAsync(ct);
        var repIds = clients.Where(c => c.SalesRepId != null).Select(c => c.SalesRepId!.Value).Distinct().ToList();
        var reps = repIds.Count == 0 ? new Dictionary<int, (string Name, int? RouteId)>()
            : (await db.Set<SalesRep>().AsNoTracking().Where(r => repIds.Contains(r.SalesRepId)).Select(r => new { r.SalesRepId, r.Name, r.SalesRouteId }).ToListAsync(ct))
                .ToDictionary(r => r.SalesRepId, r => (Name: r.Name, RouteId: r.SalesRouteId));
        int? RouteOf(int? direct, int? rep) => direct ?? (rep is int rp && reps.TryGetValue(rp, out var r) ? r.RouteId : null);
        var routeIds = clients.Select(c => RouteOf(c.SalesRouteId, c.SalesRepId)).OfType<int>().Distinct().ToList();
        var routes = routeIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Set<SalesRoute>().AsNoTracking().Where(r => routeIds.Contains(r.SalesRouteId)).ToDictionaryAsync(r => r.SalesRouteId, r => r.Name, ct);
        var chainIds = clients.Where(c => c.ChainId != null).Select(c => c.ChainId!.Value).Distinct().ToList();
        var chains = chainIds.Count == 0 ? new Dictionary<int, (Guid PublicId, string Name)>()
            : (await db.Set<ClientChain>().AsNoTracking().Where(x => chainIds.Contains(x.ClientChainId)).Select(x => new { x.ClientChainId, x.PublicId, x.Name }).ToListAsync(ct))
                .ToDictionary(x => x.ClientChainId, x => (x.PublicId, x.Name));
        return clients.ToDictionary(c => c.ClientId, c =>
        {
            var route = RouteOf(c.SalesRouteId, c.SalesRepId);
            var chain = c.ChainId is int ch && chains.TryGetValue(ch, out var cc) ? cc : ((Guid PublicId, string Name)?)null;
            return new ClientInfo(c.ClientId, c.PublicId, c.Code, c.Name, route, route is int ri ? routes.GetValueOrDefault(ri) : null, c.SalesRepId,
                c.SalesRepId is int rp && reps.TryGetValue(rp, out var r) ? r.Name : null, chain?.PublicId, chain?.Name, c.OverdueGuard);
        });
    }

    /// <summary>
    /// Informe de morosidad con filtros (ruta: 0 = sin ruta; representante: 0 = sin representante; cadena; cliente; solo con vencido; vencido mínimo) agrupado por cliente,
    /// ruta, cadena o representante. Siempre trae todos los clientes filtrados (para exportar) y los totales.
    /// </summary>
    public async Task<ArReportDto> ReportAsync(string? groupBy, int? routeId, int? repId, Guid? chainPublicId, Guid? clientPublicId, bool onlyOverdue, decimal? minOverdue,
        CancellationToken ct)
    {
        var group = R.ParseGroup(groupBy) ?? throw new ValidationException("groupBy", R.GroupByInvalidMessage);
        if (minOverdue is < 0m) throw new ValidationException("minOverdue", R.MinOverdueInvalidMessage);
        var s = await ReceivableQueries.SettingsAsync(db, TenantId, ct);
        var batch = await ReceivableQueries.CurrentBatchAsync(db, ct);
        var snapshot = await SnapshotAsync(batch, s, ct);
        var today = clock.Today;
        var companyMode = R.ParseCompanyMode(s.Mode) ?? ArCodes.GuardOff;
        var pendingCounts = await PendingCountsAsync(batch, ct);
        if (batch is null)
            return new ArReportDto(snapshot, today, group, companyMode, Array.Empty<ArReportGroupDto>(), Array.Empty<ArReportClientRowDto>(),
                new ArReportTotalsDto(0, 0, 0m, 0m, 0m, Dto(ArAging.Zero), 0m, 0m, 0, 0m, 0m, pendingCounts.ToConfirm, pendingCounts.NotInQuickBooks));

        var positions = await ReceivableQueries.PositionsAsync(db, batch, null, today, s, ct);
        var infos = await ClientInfoAsync(positions.Keys.ToList(), ct);
        var stale = R.IsStale(batch.CutoffDate, today, s.MaxStaleDays);
        var rows = new List<ArReportClientRowDto>();
        foreach (var (clientId, p) in positions)
        {
            if (!infos.TryGetValue(clientId, out var c)) continue;
            if (routeId is int ro && (ro == 0 ? c.RouteId is not null : c.RouteId != ro)) continue;
            if (repId is int rp && (rp == 0 ? c.RepId is not null : c.RepId != rp)) continue;
            if (chainPublicId is Guid ch && c.ChainPublicId != ch) continue;
            if (clientPublicId is Guid cp && c.PublicId != cp) continue;
            var overdue = p.Aging.Overdue;
            if (onlyOverdue && overdue <= 0m) continue;
            if (minOverdue is decimal min && overdue < min) continue;
            var effective = R.EffectiveMode(s.Mode, c.OverdueGuard);
            var eval = ReceivableQueries.Decide(s, R.ParseClientMode(c.OverdueGuard) ?? ArCodes.ClientInherit, effective, batch, stale, p);
            rows.Add(new ArReportClientRowDto(c.ClientId, c.PublicId, c.Code, c.Name, c.RouteId, c.RouteName, c.RepId, c.RepName, c.ChainPublicId, c.ChainName,
                p.Debits.Count, p.OpenTotal, p.Aging.Current, overdue, Dto(p.Aging), p.Credits, p.OpenTotal - p.Credits, p.OldestOverdueDays(today), eval.OverdueCounted,
                effective, eval.Decision));
        }
        rows = rows.OrderByDescending(r => r.Overdue).ThenByDescending(r => r.OpenTotal).ThenBy(r => r.ClientName, StringComparer.CurrentCultureIgnoreCase).ToList();

        var groups = rows.GroupBy(r => group switch
            {
                ArCodes.GroupRoute => (r.RouteId?.ToString(System.Globalization.CultureInfo.InvariantCulture) ?? None, r.RouteName),
                ArCodes.GroupRep => (r.RepId?.ToString(System.Globalization.CultureInfo.InvariantCulture) ?? None, r.RepName),
                ArCodes.GroupChain => (r.ChainPublicId?.ToString() ?? None, r.ChainName),
                _ => (r.ClientPublicId.ToString(), (string?)r.ClientName),
            })
            .Select(g => Group(g.Key.Item1, g.Key.Item2, g.ToList()))
            .OrderByDescending(g => g.Overdue).ThenByDescending(g => g.OpenTotal).ThenBy(g => g.Label ?? "￿", StringComparer.CurrentCultureIgnoreCase).ToList();

        var unmatched = await db.Set<ArOpenItem>().AsNoTracking().Where(i => i.ArImportBatchId == batch.ArImportBatchId && i.ClientId == null)
            .Select(i => i.OpenBalance).ToListAsync(ct);
        var all = Group(string.Empty, null, rows);
        var totals = new ArReportTotalsDto(all.ClientCount, all.OverdueClientCount, all.OpenTotal, all.NotYetDue, all.Overdue, all.Aging, all.Credits, all.NetBalance,
            unmatched.Count, unmatched.Where(x => x > 0m).Sum(), -unmatched.Where(x => x < 0m).Sum(), pendingCounts.ToConfirm, pendingCounts.NotInQuickBooks);
        return new ArReportDto(snapshot, today, group, companyMode, groups, rows, totals);
    }

    private static ArReportGroupDto Group(string key, string? label, IReadOnlyList<ArReportClientRowDto> rows)
    {
        var aging = rows.Aggregate(ArAging.Zero, (acc, r) => acc.Plus(new ArAging(r.Aging.Current, r.Aging.Days1To30, r.Aging.Days31To60, r.Aging.Days61To90, r.Aging.Over90)));
        return new ArReportGroupDto(key, label, rows.Count, rows.Count(r => r.Overdue > 0m), rows.Sum(r => r.OpenTotal), rows.Sum(r => r.NotYetDue), rows.Sum(r => r.Overdue),
            Dto(aging), rows.Sum(r => r.Credits), rows.Sum(r => r.NetBalance), rows.Select(r => r.OldestOverdueDays).Max());
    }

    // ---------------------------------------------------------------- un cliente

    /// <summary>Cuentas por cobrar de un cliente de la compañía (404 si no existe en ella): la foto, sus facturas, créditos, pendientes y el bloqueo.</summary>
    public async Task<ClientReceivableDto> ClientAsync(Guid clientPublicId, CancellationToken ct)
    {
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.PublicId == clientPublicId).Select(c => new { c.ClientId, c.PublicId, c.Code, c.Name }).FirstOrDefaultAsync(ct)
                     ?? throw new NotFoundException("Cliente", clientPublicId);
        var today = clock.Today;
        var eval = await ReceivableQueries.EvaluateAsync(db, today, TenantId, client.ClientId, full: true, ct);
        var p = eval.Position ?? ArPosition.Empty(client.ClientId, eval.Settings);
        var snapshot = await SnapshotAsync(eval.Batch, eval.Settings, ct);
        var invoiceIds = p.Debits.Select(d => d.Item.InvoiceId).OfType<int>().ToList();
        var invoicePids = invoiceIds.Count == 0 ? new Dictionary<int, Guid>()
            : await db.Set<Invoice>().AsNoTracking().Where(i => invoiceIds.Contains(i.InvoiceId)).ToDictionaryAsync(i => i.InvoiceId, i => i.PublicId, ct);
        var invoices = p.Debits.Select(d => new ArClientInvoiceDto(d.Item.DocNumber, d.Item.ItemType, d.Item.DocDate, d.EffectiveDue, d.Item.DueDate, d.Item.DueDateTeikem,
            d.Item.DueDateDiff, R.DaysOverdue(d.EffectiveDue, d.Item.DocDate, today), d.Item.OpenBalance, d.Item.Origin,
            d.Item.InvoiceId is int iid ? invoicePids.GetValueOrDefault(iid) : null, d.Item.TermsRaw, d.Item.PoNumber, d.Immediate)).ToList();
        var credits = p.CreditItems.Select(c => new ArClientCreditDto(c.ItemType, c.DocNumber, c.DocDate, -c.OpenBalance)).ToList();
        var pending = await PendingInvoicesAsync(eval.Batch, client.ClientId, ct);
        var guard = new ArGuardDto(R.ParseCompanyMode(eval.Settings.Mode) ?? ArCodes.GuardOff, eval.ClientMode, eval.EffectiveMode, eval.Settings.GraceDays,
            eval.Settings.GraceDaysImmediate, eval.Settings.MinAmount, eval.Settings.MaxStaleDays, eval.OverdueCounted, eval.OldestDays, eval.Stale, eval.Decision, eval.Message,
            await permissions.HasPermissionAsync(PermissionCatalog.OrdersOverdueOverride, ct));
        // Lote 258: la promesa de pago vigente del cliente y el tope de autorización de quien pregunta
        var promise = await SalesAuthQueries.CurrentPromiseAsync(db, client.ClientId, today, ct);
        var promiseDto = promise is null ? null : (await SalesAuthQueries.PromiseDtosAsync(db, clock, new[] { promise }, ct))[0];
        return new ClientReceivableDto(client.PublicId, client.Code, client.Name, snapshot, p.OpenTotal, p.Aging.Current, p.Aging.Overdue, p.Credits, p.OpenTotal - p.Credits,
            Dto(p.Aging), p.OldestOverdueDays(today), guard, invoices, credits, pending.ToConfirm.Concat(pending.NotInQuickBooks).ToList())
        {
            ActiveAuthorization = promiseDto,
            MyLimit = await SalesAuthQueries.LimitOfAsync(db, tenant.UserId, ct),
        };
    }

    // ---------------------------------------------------------------- pendientes

    /// <summary>Listas «Por confirmar», «Externas sin emparejar» (de la foto vigente) y «Sin pasar a QuickBooks» (incluye las pasadas después del corte).</summary>
    public async Task<ArPendingDto> PendingAsync(CancellationToken ct)
    {
        var s = await ReceivableQueries.SettingsAsync(db, TenantId, ct);
        var batch = await ReceivableQueries.CurrentBatchAsync(db, ct);
        var pending = await PendingInvoicesAsync(batch, null, ct);
        var unmatched = batch is null ? new List<ArUnmatchedNameDto>()
            : ReceivableImportService.UnmatchedNames(await db.Set<ArOpenItem>().AsNoTracking().Where(i => i.ArImportBatchId == batch.ArImportBatchId && i.ClientId == null).ToListAsync(ct));
        return new ArPendingDto(await SnapshotAsync(batch, s, ct), pending.ToConfirm, unmatched, pending.NotInQuickBooks);
    }

    private async Task<(int ToConfirm, int NotInQuickBooks)> PendingCountsAsync(ArImportBatch? batch, CancellationToken ct)
    {
        var p = await PendingInvoicesAsync(batch, null, ct);
        return (p.ToConfirm.Count, p.NotInQuickBooks.Count);
    }

    /// <summary>
    /// Facturas de Teikem fuera del reporte: por confirmar (CollectionState TO_CONFIRM, sin anular) y abiertas en Teikem (emitidas o vencidas, sin pagar) que no se esperaban
    /// en el reporte: sin pasar a QuickBooks o marcadas el día del corte o después.
    /// </summary>
    private async Task<(List<ArPendingInvoiceDto> ToConfirm, List<ArPendingInvoiceDto> NotInQuickBooks)> PendingInvoicesAsync(ArImportBatch? batch, int? clientId,
        CancellationToken ct)
    {
        var statuses = await db.StatusCodes.AsNoTracking().Where(x => x.Entity == BillingCodes.InvoiceStatusDomain).ToDictionaryAsync(x => x.InternalCode, x => x.StatusCodeId, ct);
        var openIds = new[] { InvoiceStatuses.Issued, InvoiceStatuses.Overdue }.Select(c => statuses.GetValueOrDefault(c)).Where(i => i != 0).ToList();
        var voidId = statuses.GetValueOrDefault(InvoiceStatuses.Void);
        var q = db.Set<Invoice>().AsNoTracking().Where(i => i.StatusCodeId != voidId
            && (i.CollectionState == ArCodes.StateToConfirm || (openIds.Contains(i.StatusCodeId) && i.CollectionState != ArCodes.StateOpen && i.CollectionState != ArCodes.StatePaidQb)));
        if (clientId is int cid) q = q.Where(i => i.ClientId == cid);
        var rows = await q.Select(i => new { i.PublicId, i.InvoiceNumber, i.ClientId, i.IssueDate, i.DueDate, Total = i.Subtotal + i.TaxAmount, i.QuickBooksAt, i.CollectionState,
            i.CollectionAtUtc }).ToListAsync(ct);
        var clientIds = rows.Select(r => r.ClientId).Distinct().ToList();
        var clients = clientIds.Count == 0 ? new Dictionary<int, (Guid, string)>()
            : (await db.Set<Client>().AsNoTracking().Where(c => clientIds.Contains(c.ClientId)).Select(c => new { c.ClientId, c.PublicId, c.Name }).ToListAsync(ct))
                .ToDictionary(c => c.ClientId, c => (c.PublicId, c.Name));
        var toConfirm = new List<ArPendingInvoiceDto>();
        var notIn = new List<ArPendingInvoiceDto>();
        foreach (var r in rows.OrderBy(r => r.IssueDate).ThenBy(r => r.InvoiceNumber, StringComparer.Ordinal))
        {
            var (pid, name) = clients.GetValueOrDefault(r.ClientId, (Guid.Empty, string.Empty));
            ArPendingInvoiceDto Dto(string reason) => new(r.PublicId, r.InvoiceNumber, pid, name, r.IssueDate, r.DueDate, Math.Round(r.Total, 2), r.QuickBooksAt,
                r.CollectionState, r.CollectionAtUtc, reason);
            if (r.CollectionState == ArCodes.StateToConfirm) { toConfirm.Add(Dto(ArCodes.StateToConfirm)); continue; }
            if (r.QuickBooksAt is null) notIn.Add(Dto(ArCodes.NotExpectedNotExported));
            else if (batch is not null && !R.ExpectedInReport(clock.DayOf(r.QuickBooksAt.Value), batch.CutoffDate)) notIn.Add(Dto(ArCodes.NotExpectedAfterCutoff));
        }
        return (toConfirm, notIn);
    }
}
