using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Billing;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Wms;
using Teikem.Domain.Numbering;

namespace Teikem.Infrastructure.Services;

/// <summary>Lo aplicado de notas de crédito a facturas, para que el saldo de una factura lo descuente igual que un pago.</summary>
public static class CreditQueries
{
    public static async Task<Dictionary<int, decimal>> AppliedByInvoiceAsync(this TeikemDbContext db, IEnumerable<int> invoiceIds, CancellationToken ct)
    {
        var list = invoiceIds.Distinct().ToList();
        if (list.Count == 0) return new Dictionary<int, decimal>();
        var rows = await db.Set<CreditApplication>().AsNoTracking().Where(a => list.Contains(a.InvoiceId)).Select(a => new { a.InvoiceId, a.Amount }).ToListAsync(ct);
        return rows.GroupBy(r => r.InvoiceId).ToDictionary(g => g.Key, g => g.Sum(r => r.Amount));
    }
}

/// <summary>
/// Lote 79 (P6) — notas de crédito. DRAFT → APPROVED (AAL2 en el controlador) → APPLIED (todo su monto aplicado) o VOID.
/// - Con factura: cada línea acredita una línea de la factura (por omisión toda lo facturado a su monto) y no se acredita más de lo facturado de esa línea, descontando lo ya acreditado por notas
///   aprobadas; el impuesto es el de la línea original (copia) proporcional a lo acreditado y nunca pasa del que se cobró. Acreditar menos monto unitario es un ajuste de precio.
/// - 2026-12-30: una línea con descuento por paquete acredita, al devolver unidades (mismo monto unitario), la diferencia entre lo que el cliente pagó y lo que habría pagado por lo que se
///   queda (PackPriceRules.CreditDiscount, con la copia del paquete de la línea de la orden): el descuento que pierde va en CreditNoteLine.DiscountAmount. Nunca acredita negativo.
///   Con una factura en borrador del mismo renglón no se acredita (422), ni en una factura que no tiene el descuento que se pierde si otra sí (422: esa primero). Las líneas de la
///   orden y la factura quedan bloqueadas mientras se calcula, y al aprobar se vuelve a calcular con lo que hay en ese momento (pudo anularse otra nota).
/// - Sin factura de Teikem (factura externa o ajuste): líneas libres con el impuesto del motor de impuestos.
/// - Aprobar vuelve a comprobar el tope (bajo bloqueo de la factura) y no mueve inventario. Aplicar descuenta del saldo de una factura abierta del mismo cliente (igual que un pago: la factura
///   pasa a PAGADA si queda en cero) y la nota pasa a APLICADA cuando se agota; lo que no se aplica queda como saldo a favor del cliente.
/// </summary>
public sealed class CreditNoteService(TeikemDbContext db, ITenantContext tenant, StatusService statuses, INumberSequenceService numbers, ILookupCache lookups, ITenantClock clock, TaxService taxes)
{
    public const int MaxPageSize = 200;
    private TenantContext T => (TenantContext)tenant;

    // ================================================================ consultas

    private sealed record StatusInfo(string Code, string Label, string Color);

    private async Task<Dictionary<int, StatusInfo>> StatusMapAsync(CancellationToken ct)
        => (await db.StatusCodes.AsNoTracking().Where(s => s.Entity == CreditCodes.StatusDomain).ToListAsync(ct))
            .ToDictionary(s => s.StatusCodeId, s => new StatusInfo(s.InternalCode, MultilingualText.Resolve(s.LabelJson, T.Lang) ?? s.InternalCode, s.ColorHex ?? "#9CA3AF"));

    private async Task<(string Code, string Label)> LookupAsync(int id, CancellationToken ct)
    {
        var l = await lookups.GetAsync(id, ct);
        return (l?.InternalCode ?? string.Empty, MultilingualText.Resolve(l?.LabelJson, T.Lang) ?? l?.InternalCode ?? string.Empty);
    }

    public async Task<PagedResult<CreditNoteListItemDto>> ListAsync(string? status, Guid? clientPublicId, string? q, int skip, int take, CancellationToken ct)
    {
        skip = Math.Max(0, skip);
        take = Math.Clamp(take <= 0 ? 50 : take, 1, MaxPageSize);
        var map = await StatusMapAsync(ct);
        var query = db.CreditNotes.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(status))
        {
            var ids = map.Where(kv => kv.Value.Code.Equals(status.Trim(), StringComparison.OrdinalIgnoreCase)).Select(kv => kv.Key).ToList();
            query = query.Where(n => ids.Contains(n.StatusCodeId));
        }
        if (clientPublicId is Guid cp)
        {
            var cid = await db.Set<Client>().AsNoTracking().Where(c => c.PublicId == cp).Select(c => (int?)c.ClientId).FirstOrDefaultAsync(ct);
            query = cid is null ? query.Where(n => false) : query.Where(n => n.ClientId == cid);
        }
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim();
            var clientIds = await db.Set<Client>().AsNoTracking().Where(c => c.Name.Contains(s)).Select(c => c.ClientId).ToListAsync(ct);
            query = query.Where(n => n.CreditNumber.Contains(s) || clientIds.Contains(n.ClientId));
        }
        var total = await query.CountAsync(ct);
        var rows = await query.OrderByDescending(n => n.CreditNoteId).Skip(skip).Take(take).ToListAsync(ct);
        var clients = await db.Set<Client>().AsNoTracking().Where(c => rows.Select(r => r.ClientId).Contains(c.ClientId)).ToDictionaryAsync(c => c.ClientId, ct);
        var invoiceIds = rows.Where(r => r.InvoiceId != null).Select(r => r.InvoiceId!.Value).ToList();
        var invoiceNumbers = await db.Set<Invoice>().AsNoTracking().Where(i => invoiceIds.Contains(i.InvoiceId)).ToDictionaryAsync(i => i.InvoiceId, i => i.InvoiceNumber, ct);
        var noteIds = rows.Select(r => r.CreditNoteId).ToList();
        var applied = (await db.Set<CreditApplication>().AsNoTracking().Where(a => noteIds.Contains(a.CreditNoteId)).ToListAsync(ct)).GroupBy(a => a.CreditNoteId).ToDictionary(g => g.Key, g => g.Sum(a => a.Amount));
        var items = new List<CreditNoteListItemDto>();
        foreach (var n in rows)
        {
            var st = map[n.StatusCodeId];
            var reason = await LookupAsync(n.ReasonLookupId, ct);
            var total2 = n.Subtotal + n.TaxAmount;
            var ap = applied.GetValueOrDefault(n.CreditNoteId);
            var c = clients[n.ClientId];
            items.Add(new CreditNoteListItemDto(n.PublicId, n.CreditNumber, st.Code, st.Label, st.Color, c.PublicId, c.Name, n.InvoiceId is int i && invoiceNumbers.TryGetValue(i, out var num) ? num : null,
                reason.Code, reason.Label, total2, ap, st.Code == CreditNoteStatuses.Approved ? CreditNoteRules.Balance(total2, ap) : 0m, n.CreatedAtUtc));
        }
        return new PagedResult<CreditNoteListItemDto>(items, total, skip, take);
    }

    public async Task<CreditNoteDto> GetAsync(Guid publicId, CancellationToken ct)
    {
        var n = await db.CreditNotes.AsNoTracking().Include(x => x.Lines).FirstOrDefaultAsync(x => x.PublicId == publicId, ct) ?? throw new NotFoundException("Nota de crédito", feminine: true);
        var st = (await StatusMapAsync(ct))[n.StatusCodeId];
        var client = await db.Set<Client>().AsNoTracking().FirstAsync(c => c.ClientId == n.ClientId, ct);
        var invoice = n.InvoiceId is int iid ? await db.Set<Invoice>().AsNoTracking().FirstOrDefaultAsync(i => i.InvoiceId == iid, ct) : null;
        var reason = await LookupAsync(n.ReasonLookupId, ct);
        var currency = (await lookups.GetAsync(n.CurrencyLookupId, ct))?.InternalCode ?? "USD";
        var apps = await db.Set<CreditApplication>().AsNoTracking().Where(a => a.CreditNoteId == n.CreditNoteId).OrderBy(a => a.CreditApplicationId).ToListAsync(ct);
        var appInvoiceIds = apps.Select(a => a.InvoiceId).ToList();
        var appInvoices = await db.Set<Invoice>().AsNoTracking().Where(i => appInvoiceIds.Contains(i.InvoiceId)).ToDictionaryAsync(i => i.InvoiceId, ct);
        var productIds = n.Lines.Where(l => l.ProductId != null).Select(l => l.ProductId!.Value).ToList();
        var skus = await db.Set<Product>().AsNoTracking().Where(p => productIds.Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, p => p.Sku, ct);
        var lines = new List<CreditNoteLineDto>();
        foreach (var l in n.Lines.OrderBy(x => x.CreditNoteLineId))
            lines.Add(new CreditNoteLineDto(l.CreditNoteLineId, l.InvoiceLineId, l.Description, l.ChargeTypeLookupId is int ct2 ? (await LookupAsync(ct2, ct)).Code : null,
                l.ProductId is int p && skus.TryGetValue(p, out var sku) ? sku : null, l.Quantity, l.UnitAmount, CreditNoteRules.LineSubtotal(l.Quantity, l.UnitAmount, l.DiscountAmount), l.TaxRatePct, l.TaxAmount, l.IsTaxExempt,
                CreditNoteRules.LineSubtotal(l.Quantity, l.UnitAmount), l.DiscountAmount));
        var total = n.Subtotal + n.TaxAmount;
        var applied = apps.Sum(a => a.Amount);
        return new CreditNoteDto(n.PublicId, n.CreditNumber, st.Code, st.Label, st.Color, client.PublicId, client.Name, invoice?.PublicId, invoice?.InvoiceNumber, n.ExternalInvoiceRef, reason.Code, reason.Label,
            currency, n.Subtotal, n.TaxAmount, total, applied, st.Code == CreditNoteStatuses.Approved ? CreditNoteRules.Balance(total, applied) : 0m, n.Note, n.CreatedAtUtc, n.ApprovedAtUtc, lines,
            apps.Select(a => new CreditApplicationDto(a.CreditApplicationId, appInvoices[a.InvoiceId].PublicId, appInvoices[a.InvoiceId].InvoiceNumber, a.Amount,
                DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(a.AppliedAtUtc, DateTimeKind.Utc), clock.Zone)))).ToList());
    }

    // ================================================================ crear y cambiar (borrador)

    public Task<CreditNoteDto> CreateAsync(CreditNoteRequest? req, CancellationToken ct) => CreateAsync(req, false, ct);

    /// <summary><paramref name="planned"/> = las líneas las repartió PackPriceRules.PlanReturn (la devolución de venta): ya se sabe que el crédito sale de donde debe.</summary>
    internal async Task<CreditNoteDto> CreateAsync(CreditNoteRequest? req, bool planned, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var reasonId = await RequireReasonAsync(req.Reason, ct);
        var note = NormalizeNote(req.Note);
        var external = string.IsNullOrWhiteSpace(req.ExternalInvoiceRef) ? null : req.ExternalInvoiceRef.Trim();
        if (external is { Length: > CreditNoteRules.MaxRefLength }) throw new ValidationException("externalInvoiceRef", CreditNoteRules.RefTooLong);

        Invoice? invoice = null;
        Client client;
        if (req.InvoicePublicId is Guid ip)
        {
            invoice = await db.Set<Invoice>().AsNoTracking().Include(i => i.Lines).FirstOrDefaultAsync(i => i.PublicId == ip, ct) ?? throw new NotFoundException("Factura", feminine: true);
            var code = await InvoiceStatusCodeAsync(invoice.StatusCodeId, ct);
            if (code is not (InvoiceStatuses.Issued or InvoiceStatuses.Overdue or InvoiceStatuses.Paid)) throw new StatusRuleException(CreditNoteRules.InvoiceNotCreditable);
            client = await db.Set<Client>().AsNoTracking().FirstAsync(c => c.ClientId == invoice.ClientId, ct);
            if (req.ClientPublicId is Guid cpid && cpid != client.PublicId) throw new ValidationException("clientPublicId", CreditNoteRules.InvoiceClientMismatch);
            external = null;
        }
        else
        {
            if (req.ClientPublicId is not Guid cp) throw new ValidationException("clientPublicId", CreditNoteRules.ClientRequired);
            client = await db.Set<Client>().AsNoTracking().FirstOrDefaultAsync(c => c.PublicId == cp, ct) ?? throw new NotFoundException("Cliente");
        }
        var currency = invoice?.CurrencyLookupId ?? client.CurrencyLookupId ?? await lookups.GetIdAsync(LookupDomains.Currency, "USD", ct);

        var id = await db.RunInTransactionAsync(async ct2 =>
        {
            if (invoice is not null)
            {
                // dos notas a la vez no calculan con la misma foto: esperan en la factura (y en las líneas de la orden que comparten el descuento por paquete)
                var locked = await LockForCreditAsync(invoice, ct2);
                if (await InvoiceStatusCodeAsync(locked.StatusCodeId, ct2) is not (InvoiceStatuses.Issued or InvoiceStatuses.Overdue or InvoiceStatuses.Paid)) throw new StatusRuleException(CreditNoteRules.InvoiceNotCreditable);
            }
            var built = (await BuildLinesAsync(client.ClientId, invoice, req.Lines, null, planned, ct2)).Lines;
            await numbers.EnsureAsync(CreditCodes.NumberKind, null, ct2);
            var creditNumber = await numbers.NextNumberAsync(CreditCodes.NumberKind, NumberContext.ForClient(client.ClientId, client.Code), ct2);   // Lote 250: patrón de la compañía (NC-##### de fábrica)
            var initial = await statuses.GetInitialAsync(CreditCodes.StatusDomain, ct2);
            var n = new CreditNote
            {
                PublicId = Guid.NewGuid(), TenantId = T.RequireTenantId(), CreditNumber = creditNumber, ClientId = client.ClientId, InvoiceId = invoice?.InvoiceId,
                ExternalInvoiceRef = external, ReasonLookupId = reasonId, CurrencyLookupId = currency, StatusCodeId = initial.StatusCodeId, Note = note,
            };
            n.Lines.AddRange(built);
            Totals(n);
            db.CreditNotes.Add(n);
            await db.SaveGuardedAsync(BillingService.Concurrency, ct2);
            await statuses.TransitionAsync(CreditCodes.StatusDomain, CreditCodes.EntityType, n.CreditNoteId, null, initial.InternalCode, null, ct2);
            return n.PublicId;
        }, ct);
        return await GetAsync(id, ct);
    }

    /// <summary>Cambia el motivo, la nota y las líneas (reemplaza todas) de una nota en borrador. El cliente y la factura no cambian.</summary>
    public async Task<CreditNoteDto> UpdateAsync(Guid publicId, CreditNoteRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        await db.RunInTransactionAsync(async ct2 =>
        {
            var n = await db.CreditNotes.AsTracking().Include(x => x.Lines).FirstOrDefaultAsync(x => x.PublicId == publicId, ct2) ?? throw new NotFoundException("Nota de crédito", feminine: true);
            if ((await StatusMapAsync(ct2))[n.StatusCodeId].Code != CreditNoteStatuses.Draft) throw new StatusRuleException(CreditNoteRules.NeedsDraft);
            if (req.Reason is not null) n.ReasonLookupId = await RequireReasonAsync(req.Reason, ct2);
            if (req.Note is not null) n.Note = NormalizeNote(req.Note);
            if (req.ExternalInvoiceRef is not null && n.InvoiceId is null)
            {
                var ext = req.ExternalInvoiceRef.Trim();
                if (ext.Length > CreditNoteRules.MaxRefLength) throw new ValidationException("externalInvoiceRef", CreditNoteRules.RefTooLong);
                n.ExternalInvoiceRef = ext.Length == 0 ? null : ext;
            }
            if (req.Lines is not null)
            {
                var invoice = n.InvoiceId is int iid ? await db.Set<Invoice>().AsNoTracking().Include(i => i.Lines).FirstAsync(i => i.InvoiceId == iid, ct2) : null;
                if (invoice is not null) await LockForCreditAsync(invoice, ct2);
                var built = (await BuildLinesAsync(n.ClientId, invoice, req.Lines, n.CreditNoteId, false, ct2)).Lines;
                db.CreditNoteLines.RemoveRange(n.Lines);
                n.Lines.Clear();
                n.Lines.AddRange(built);
                Totals(n);
            }
            await db.SaveGuardedAsync(BillingService.Concurrency, ct2);
        }, ct);
        return await GetAsync(publicId, ct);
    }

    // ================================================================ aprobar, aplicar y anular

    /// <summary>
    /// Aprueba la nota: vuelve a comprobar el tope contra lo ya acreditado (bajo bloqueo de la factura) y la pasa a APROBADA. No mueve inventario. El controlador exige AAL2.
    /// 2026-12-30: lo que acredita una línea con descuento por paquete depende de las demás notas; si cambiaron desde que se guardó (se anuló otra), se aprueba con el monto de ahora.
    /// </summary>
    public async Task<CreditNoteDto> ApproveAsync(Guid publicId, CancellationToken ct)
    {
        await db.RunInTransactionAsync(async ct2 =>
        {
            var n = await db.CreditNotes.AsTracking().Include(x => x.Lines).FirstOrDefaultAsync(x => x.PublicId == publicId, ct2) ?? throw new NotFoundException("Nota de crédito", feminine: true);
            if ((await StatusMapAsync(ct2))[n.StatusCodeId].Code != CreditNoteStatuses.Draft) throw new StatusRuleException(CreditNoteRules.ApproveNeedsDraft);
            if (n.InvoiceId is int iid)
            {
                var invoice = await db.Set<Invoice>().AsNoTracking().Include(i => i.Lines).FirstAsync(i => i.InvoiceId == iid, ct2);
                await LockForCreditAsync(invoice, ct2);
                await RefreshPackCreditAsync(n, invoice, ct2);
                await CheckCapsAsync(invoice, n.Lines, n.CreditNoteId, ct2);
            }
            // 2026-12-30: una devolución que deja al cliente con algo que habría costado lo que pagó (o más) no acredita nada; la nota se aprueba en 0 para que conste
            if (n.Subtotal + n.TaxAmount <= 0m && n.Lines.All(l => l.DiscountAmount == 0m)) throw new StatusRuleException(CreditNoteRules.NothingToCredit);
            var to = await statuses.TransitionAsync(CreditCodes.StatusDomain, CreditCodes.EntityType, n.CreditNoteId, n.StatusCodeId, CreditNoteStatuses.Approved, null, ct2);
            (n.StatusCodeId, n.ApprovedBy, n.ApprovedAtUtc) = (to.StatusCodeId, tenant.UserId, clock.UtcNow);
            await db.SaveGuardedAsync(BillingService.Concurrency, ct2);
        }, ct);
        return await GetAsync(publicId, ct);
    }

    public async Task<CreditNoteDto> VoidAsync(Guid publicId, string? reason, CancellationToken ct)
    {
        var why = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim();
        if (why is null) throw new ValidationException("reason", CreditNoteRules.VoidReasonRequired);
        if (why.Length > 250) throw new ValidationException("reason", CreditNoteRules.VoidReasonTooLong);
        await db.RunInTransactionAsync(async ct2 =>
        {
            var n = await db.CreditNotes.AsTracking().FirstOrDefaultAsync(x => x.PublicId == publicId, ct2) ?? throw new NotFoundException("Nota de crédito", feminine: true);
            var code = (await StatusMapAsync(ct2))[n.StatusCodeId].Code;
            if (code is not (CreditNoteStatuses.Draft or CreditNoteStatuses.Approved)) throw new StatusRuleException(CreditNoteRules.VoidNeedsOpen);
            if (await db.Set<CreditApplication>().AsNoTracking().AnyAsync(a => a.CreditNoteId == n.CreditNoteId, ct2)) throw new StatusRuleException(CreditNoteRules.VoidHasApplications);
            var to = await statuses.TransitionAsync(CreditCodes.StatusDomain, CreditCodes.EntityType, n.CreditNoteId, n.StatusCodeId, CreditNoteStatuses.Void, why, ct2);
            n.StatusCodeId = to.StatusCodeId;
            await db.SaveGuardedAsync(BillingService.Concurrency, ct2);
        }, ct);
        return await GetAsync(publicId, ct);
    }

    /// <summary>Aplica parte (o todo) del saldo de una nota aprobada a una factura abierta del mismo cliente. La factura pasa a PAGADA si queda en cero y la nota a APLICADA si se agota.</summary>
    public async Task<CreditNoteDto> ApplyAsync(Guid publicId, CreditApplyRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        if (req.InvoicePublicId is not Guid ip) throw new ValidationException("invoicePublicId", CreditNoteRules.InvoiceNotFound);
        if (req.Amount is null) throw new ValidationException("amount", CreditNoteRules.ApplyAmountRequired);
        var amount = req.Amount.Value;
        if (!PaymentRules.IsValidAmount(amount)) throw new ValidationException("amount", CreditNoteRules.ApplyAmountInvalid);
        var invoiceId = await db.Set<Invoice>().AsNoTracking().Where(i => i.PublicId == ip).Select(i => (int?)i.InvoiceId).FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Factura", feminine: true);

        await db.RunInTransactionAsync(async ct2 =>
        {
            var inv = await db.LockInvoiceAsync(invoiceId, ct2);
            var n = await db.CreditNotes.AsTracking().FirstOrDefaultAsync(x => x.PublicId == publicId, ct2) ?? throw new NotFoundException("Nota de crédito", feminine: true);
            var noteStatus = (await StatusMapAsync(ct2))[n.StatusCodeId].Code;
            if (noteStatus != CreditNoteStatuses.Approved) throw new StatusRuleException(CreditNoteRules.ApplyNeedsApproved);
            if (n.ClientId != inv.ClientId) throw new StatusRuleException(CreditNoteRules.ApplyOtherClient);
            var invStatuses = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == BillingCodes.InvoiceStatusDomain).ToDictionaryAsync(s => s.StatusCodeId, s => s.InternalCode, ct2);
            if (invStatuses[inv.StatusCodeId] is not (InvoiceStatuses.Issued or InvoiceStatuses.Overdue)) throw new StatusRuleException(CreditNoteRules.ApplyInvoiceNotOpen);

            var noteTotal = n.Subtotal + n.TaxAmount;
            var applied = (await db.Set<CreditApplication>().AsNoTracking().Where(a => a.CreditNoteId == n.CreditNoteId).Select(a => a.Amount).ToListAsync(ct2)).Sum();
            var noteBalance = CreditNoteRules.Balance(noteTotal, applied);
            if (noteBalance <= 0m) throw new StatusRuleException(CreditNoteRules.ApplyNeedsApproved);
            var invTotal = inv.Subtotal + inv.TaxAmount;
            var paid = (await db.Set<Payment>().AsNoTracking().Where(p => p.InvoiceId == inv.InvoiceId && p.VoidedAtUtc == null).Select(p => p.Amount).ToListAsync(ct2)).Sum();
            var credited = (await db.AppliedByInvoiceAsync(new[] { inv.InvoiceId }, ct2)).GetValueOrDefault(inv.InvoiceId);
            var invBalance = PaymentRules.Balance(invTotal, paid + credited);
            if (invBalance <= 0m) throw new StatusRuleException(CreditNoteRules.ApplyInvoiceNotOpen);
            if (amount > noteBalance) throw new StatusRuleException(CreditNoteRules.ExceedsNoteBalance(amount, noteBalance));
            if (amount > invBalance) throw new StatusRuleException(CreditNoteRules.ExceedsInvoiceBalance(amount, invBalance));

            db.Set<CreditApplication>().Add(new CreditApplication { TenantId = T.RequireTenantId(), CreditNoteId = n.CreditNoteId, InvoiceId = inv.InvoiceId, Amount = amount, AppliedAtUtc = clock.UtcNow, AppliedBy = tenant.UserId });
            await db.SaveGuardedAsync(BillingService.Concurrency, ct2);
            if (PaymentRules.IsSettled(invTotal, paid + credited + amount))
            {
                var to = await statuses.TransitionAsync(BillingCodes.InvoiceStatusDomain, BillingCodes.InvoiceEntityType, inv.InvoiceId, inv.StatusCodeId, InvoiceStatuses.Paid, $"Pagada con la nota de crédito {n.CreditNumber}", ct2);
                inv.StatusCodeId = to.StatusCodeId;
            }
            if (CreditNoteRules.Balance(noteTotal, applied + amount) <= 0m)
            {
                var to = await statuses.TransitionAsync(CreditCodes.StatusDomain, CreditCodes.EntityType, n.CreditNoteId, n.StatusCodeId, CreditNoteStatuses.Applied, null, ct2);
                n.StatusCodeId = to.StatusCodeId;
            }
            await db.SaveGuardedAsync(BillingService.Concurrency, ct2);
        }, ct);
        return await GetAsync(publicId, ct);
    }

    // ================================================================ ayudas

    private static string? NormalizeNote(string? note)
    {
        var n = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        if (n is { Length: > CreditNoteRules.MaxNoteLength }) throw new ValidationException("note", CreditNoteRules.NoteTooLong);
        return n;
    }

    private async Task<int> RequireReasonAsync(string? reason, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(reason)) throw new ValidationException("reason", CreditNoteRules.ReasonRequired);
        var code = reason.Trim().ToUpperInvariant();
        if (!CreditReasons.All.Contains(code)) throw new ValidationException("reason", CreditNoteRules.ReasonInvalid);
        return await lookups.TryGetIdAsync(CreditCodes.ReasonDomain, code, ct) ?? throw new ValidationException("reason", CreditNoteRules.ReasonInvalid);
    }

    private async Task<string> InvoiceStatusCodeAsync(int statusCodeId, CancellationToken ct)
        => await db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == statusCodeId).Select(s => s.InternalCode).FirstAsync(ct);

    private static void Totals(CreditNote n)
    {
        n.Subtotal = n.Lines.Sum(l => CreditNoteRules.LineSubtotal(l.Quantity, l.UnitAmount, l.DiscountAmount));
        n.TaxAmount = n.Lines.Sum(l => l.TaxAmount);
    }

    /// <summary>Lo ya acreditado (valor e impuesto) por línea de factura en notas aprobadas o aplicadas, sin contar la nota `exceptNoteId` (drafts = también las que están en borrador).</summary>
    private async Task<Dictionary<int, (decimal Value, decimal Tax)>> CreditedAsync(IReadOnlyCollection<int> invoiceLineIds, int? exceptNoteId, CancellationToken ct, bool drafts = false)
    {
        var counted = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == CreditCodes.StatusDomain && (s.InternalCode == CreditNoteStatuses.Approved || s.InternalCode == CreditNoteStatuses.Applied
                || (drafts && s.InternalCode == CreditNoteStatuses.Draft)))
            .Select(s => s.StatusCodeId).ToListAsync(ct);
        var rows = await (from l in db.CreditNoteLines.AsNoTracking()
                          join n in db.CreditNotes.AsNoTracking() on l.CreditNoteId equals n.CreditNoteId
                          where l.InvoiceLineId != null && invoiceLineIds.Contains(l.InvoiceLineId.Value) && counted.Contains(n.StatusCodeId) && n.CreditNoteId != exceptNoteId
                          select new { l.InvoiceLineId, l.Quantity, l.UnitAmount, l.DiscountAmount, l.TaxAmount }).ToListAsync(ct);
        return rows.GroupBy(r => r.InvoiceLineId!.Value).ToDictionary(g => g.Key, g => (g.Sum(r => CreditNoteRules.LineSubtotal(r.Quantity, r.UnitAmount, r.DiscountAmount)), g.Sum(r => r.TaxAmount)));
    }

    /// <summary>
    /// Bloquea lo que hace falta para acreditar una factura: primero las líneas de la orden con precio por paquete (su descuento se reparte entre TODAS sus facturas y notas) y
    /// después la factura; el mismo orden que facturar y anular.
    /// </summary>
    private async Task<Invoice> LockForCreditAsync(Invoice invoice, CancellationToken ct)
    {
        var ids = invoice.Lines.Where(l => l.SalesOrderLineId is not null).Select(l => l.SalesOrderLineId!.Value).ToList();
        var packed = ids.Count == 0 ? ids
            : await db.Set<SalesOrderLine>().AsNoTracking().Where(l => ids.Contains(l.SalesOrderLineId) && l.PackQty != null).Select(l => l.SalesOrderLineId).ToListAsync(ct);
        foreach (var id in packed.OrderBy(i => i)) await db.LockSalesOrderLineAsync(id, ct);
        return await db.LockInvoiceAsync(invoice.InvoiceId, ct);
    }

    /// <summary>
    /// La cuenta del descuento por paquete de un renglón de la orden mientras se arma la nota: lo facturado y lo ya acreditado de TODAS sus facturas (con la copia de su paquete). Take =
    /// lo que se le resta al crédito de esas unidades, y las deja anotadas para la línea siguiente de la misma nota.
    /// </summary>
    private sealed class PackCredit(decimal unitPrice, PackPrice? price, PackBilled billed, Dictionary<int, (decimal Value, decimal Tax)> credited)
    {
        public Dictionary<int, (decimal Value, decimal Tax)> Credited { get; } = credited;
        private readonly List<PackReturnLine> _lines = billed.Lines.Select(l => l.ToReturnLine()).ToList();

        /// <summary>422 si hay una factura en borrador del renglón, o si el descuento que se pierde está en otra factura (hay que acreditar esa primero).</summary>
        public void EnsureRightInvoice(InvoiceLine il, decimal qty)
        {
            if (billed.DraftWithDiscount is string draft) throw new StatusRuleException(CreditNoteRules.DraftInvoiceFirst(il.Description, draft));
            if (PackPriceRules.BetterReturnLine(_lines, il.InvoiceLineId, qty, unitPrice, price) is int other)
                throw new StatusRuleException(CreditNoteRules.CreditOtherInvoiceFirst(il.Description, billed.Lines.First(l => l.InvoiceLineId == other).InvoiceNumber));
        }

        public decimal Take(int invoiceLineId, decimal qty)
        {
            var at = _lines.FindIndex(l => l.Id == invoiceLineId);
            var line = _lines[at];
            var discount = PackPriceRules.CreditDiscount(qty, unitPrice, price, _lines.Sum(l => l.AgreedLeft), _lines.Sum(l => l.KeptQty) - qty, line);
            _lines[at] = line with { KeptQty = line.KeptQty - qty, DiscountLeft = line.DiscountLeft - discount, NetLeft = line.NetLeft - CreditNoteRules.LineSubtotal(qty, line.UnitAmount, discount) };
            return discount;
        }
    }

    /// <summary>2026-12-30: por línea de factura CON descuento por paquete, la cuenta de su renglón de la orden (null = la factura no trae ninguna: todo como siempre).</summary>
    private async Task<Dictionary<int, PackCredit>?> PackCreditsAsync(Invoice invoice, IReadOnlyCollection<int> invoiceLineIds, int? exceptNoteId, CancellationToken ct)
    {
        var asked = invoice.Lines.Where(l => invoiceLineIds.Contains(l.InvoiceLineId) && l.SalesOrderLineId is not null).ToList();
        var soIds = asked.Select(l => l.SalesOrderLineId!.Value).Distinct().ToList();
        if (soIds.Count == 0) return null;
        var orderLines = await db.Set<SalesOrderLine>().AsNoTracking().Where(l => soIds.Contains(l.SalesOrderLineId) && l.PackQty != null).ToListAsync(ct);
        if (orderLines.Count == 0) return null;
        var voidId = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == BillingCodes.InvoiceStatusDomain && s.InternalCode == InvoiceStatuses.Void).Select(s => s.StatusCodeId).FirstAsync(ct);
        var billed = await PackBillingQueries.LoadAsync(db, orderLines.Select(l => l.SalesOrderLineId).ToList(), voidId, ct, exceptNoteId);
        var credited = await CreditedAsync(invoiceLineIds, exceptNoteId, ct, drafts: true);
        var result = new Dictionary<int, PackCredit>();
        foreach (var ol in orderLines)
        {
            if (!billed.TryGetValue(ol.SalesOrderLineId, out var b) || !b.HasDiscount) continue;
            var pack = new PackCredit(ol.UnitPrice, PackPrice.Of(ol.PackQty, ol.PackPrice), b, credited);
            foreach (var il in asked.Where(l => l.SalesOrderLineId == ol.SalesOrderLineId)) result[il.InvoiceLineId] = pack;
        }
        return result.Count == 0 ? null : result;
    }

    /// <summary>
    /// 2026-12-30: vuelve a calcular lo que acreditan las líneas con descuento por paquete de una nota en borrador con lo que hay AHORA en las demás notas y facturas. Si cambió, la
    /// nota queda con el monto nuevo; y si ya no sale de esta factura, 422 con la que va primero.
    /// </summary>
    private async Task RefreshPackCreditAsync(CreditNote n, Invoice invoice, CancellationToken ct)
    {
        var lines = n.Lines.OrderBy(l => l.CreditNoteLineId).ToList();
        if (lines.Any(l => l.InvoiceLineId is null)) return;
        var req = lines.Select(l => new CreditNoteLineRequest(InvoiceLineId: l.InvoiceLineId, Description: l.Description, Quantity: l.Quantity, UnitAmount: l.UnitAmount)).ToList();
        if (await PackCreditsAsync(invoice, lines.Select(l => l.InvoiceLineId!.Value).Distinct().ToList(), n.CreditNoteId, ct) is null) return;
        var (now, packed) = await BuildLinesAsync(n.ClientId, invoice, req, n.CreditNoteId, true, ct);
        if (lines.Zip(now).Any(x => x.First.DiscountAmount != x.Second.DiscountAmount))
            (now, packed) = await BuildLinesAsync(n.ClientId, invoice, req, n.CreditNoteId, false, ct);
        for (var i = 0; i < lines.Count; i++)
            if (packed.Contains(now[i].InvoiceLineId!.Value)) (lines[i].DiscountAmount, lines[i].TaxAmount) = (now[i].DiscountAmount, now[i].TaxAmount);
        Totals(n);
    }

    private async Task CheckCapsAsync(Invoice invoice, IEnumerable<CreditNoteLine> lines, int exceptNoteId, CancellationToken ct)
    {
        var byLine = lines.Where(l => l.InvoiceLineId != null).GroupBy(l => l.InvoiceLineId!.Value).ToList();
        var credited = await CreditedAsync(byLine.Select(g => g.Key).ToList(), exceptNoteId, ct);
        foreach (var g in byLine)
        {
            var il = invoice.Lines.First(x => x.InvoiceLineId == g.Key);
            var value = g.Sum(l => CreditNoteRules.LineSubtotal(l.Quantity, l.UnitAmount, l.DiscountAmount));
            var creditable = CreditNoteRules.Creditable(BillingRules.LineNet(il), credited.GetValueOrDefault(g.Key).Value);
            if (value > creditable) throw new StatusRuleException(CreditNoteRules.ExceedsCreditable(il.Description, creditable));
        }
    }

    /// <summary>Las líneas de la nota y, de ellas, las líneas de factura cuyo crédito sale de la cuenta del descuento por paquete. planned = el reparto ya está hecho (no se revisa de qué factura sale).</summary>
    private async Task<(List<CreditNoteLine> Lines, HashSet<int> Packed)> BuildLinesAsync(int clientId, Invoice? invoice, IReadOnlyList<CreditNoteLineRequest>? req, int? exceptNoteId, bool planned,
        CancellationToken ct)
    {
        if (req is null || req.Count == 0) throw new ValidationException("lines", CreditNoteRules.LinesRequired);
        if (req.Count > CreditNoteRules.MaxLines) throw new ValidationException("lines", CreditNoteRules.TooManyLines);
        var result = new List<CreditNoteLine>();
        var packed = new HashSet<int>();

        if (invoice is not null)
        {
            var ids = req.Where(l => l.InvoiceLineId != null).Select(l => l.InvoiceLineId!.Value).Distinct().ToList();
            var credited = await CreditedAsync(ids, exceptNoteId, ct);
            var accValue = new Dictionary<int, decimal>();
            var accTax = new Dictionary<int, decimal>();
            var packs = await PackCreditsAsync(invoice, ids, exceptNoteId, ct);   // 2026-12-30: solo las líneas con descuento por paquete
            for (var i = 0; i < req.Count; i++)
            {
                var r = req[i];
                if (r.InvoiceLineId is not int lid) throw new ValidationException($"lines[{i}]", CreditNoteRules.InvoiceLineRequired);
                var il = invoice.Lines.FirstOrDefault(x => x.InvoiceLineId == lid) ?? throw new ValidationException($"lines[{i}]", CreditNoteRules.InvoiceLineNotFound);
                var qty = r.Quantity ?? il.Quantity;
                var unit = r.UnitAmount ?? il.UnitAmount;
                if (qty <= 0m || Math.Round(qty, 3) != qty) throw new ValidationException($"lines[{i}].quantity", CreditNoteRules.QuantityInvalid);
                if (unit <= 0m || Math.Round(unit, 4) != unit) throw new ValidationException($"lines[{i}].unitAmount", CreditNoteRules.AmountInvalid);
                var description = string.IsNullOrWhiteSpace(r.Description) ? il.Description : r.Description.Trim();
                if (description.Length > CreditNoteRules.MaxDescriptionLength) throw new ValidationException($"lines[{i}].description", CreditNoteRules.DescriptionTooLong);
                var pack = packs?.GetValueOrDefault(lid);
                var discount = 0m;
                if (pack is not null && unit == il.UnitAmount)   // con otro monto unitario es un ajuste de precio
                {
                    if (!planned) pack.EnsureRightInvoice(il, qty);
                    discount = pack.Take(lid, qty);
                    packed.Add(lid);
                }
                var value = CreditNoteRules.LineSubtotal(qty, unit, discount);
                var soFar = credited.GetValueOrDefault(lid).Value + accValue.GetValueOrDefault(lid);
                var creditable = CreditNoteRules.Creditable(BillingRules.LineNet(il), soFar);
                if (value > creditable) throw new StatusRuleException(CreditNoteRules.ExceedsCreditable(il.Description, creditable));
                var tax = CreditNoteRules.TaxFor(value, il.TaxRatePct, il.IsTaxExempt, il.TaxAmount, credited.GetValueOrDefault(lid).Tax + accTax.GetValueOrDefault(lid));
                if (pack is not null)
                {
                    // con descuento por paquete, lo que falta por acreditar cuenta también los borradores, y la nota que agota la línea devuelve exactamente el IVU que queda
                    var (paidValue, paidTax) = pack.Credited.GetValueOrDefault(lid);
                    var (leftValue, leftTax) = (BillingRules.LineNet(il) - paidValue - accValue.GetValueOrDefault(lid), Math.Max(0m, il.TaxAmount - paidTax - accTax.GetValueOrDefault(lid)));
                    tax = value >= leftValue ? BillingRules.Money(leftTax) : Math.Min(tax, leftTax);
                }
                accValue[lid] = accValue.GetValueOrDefault(lid) + value;
                accTax[lid] = accTax.GetValueOrDefault(lid) + tax;
                result.Add(new CreditNoteLine
                {
                    InvoiceLineId = lid, ProductId = il.ProductId, ChargeTypeLookupId = il.ChargeTypeLookupId, Description = description, Quantity = qty, UnitAmount = unit, DiscountAmount = discount,
                    TaxRateId = il.TaxRateId, TaxRatePct = il.TaxRatePct, TaxAmount = tax, IsTaxExempt = il.IsTaxExempt,
                });
            }
        }
        else
        {
            var taxLines = new List<TaxCalcLineRequest>();
            for (var i = 0; i < req.Count; i++)
            {
                var r = req[i];
                if (r.InvoiceLineId is not null) throw new ValidationException($"lines[{i}]", CreditNoteRules.InvoiceLineOnFree);
                var description = r.Description?.Trim();
                if (string.IsNullOrEmpty(description)) throw new ValidationException($"lines[{i}].description", CreditNoteRules.DescriptionRequired);
                if (description.Length > CreditNoteRules.MaxDescriptionLength) throw new ValidationException($"lines[{i}].description", CreditNoteRules.DescriptionTooLong);
                var qty = r.Quantity ?? 0m;
                if (qty <= 0m || Math.Round(qty, 3) != qty) throw new ValidationException($"lines[{i}].quantity", CreditNoteRules.QuantityInvalid);
                var unit = r.UnitAmount ?? 0m;
                if (unit <= 0m || Math.Round(unit, 4) != unit) throw new ValidationException($"lines[{i}].unitAmount", CreditNoteRules.AmountInvalid);
                int? productId = null;
                int? chargeId = null;
                string? chargeCode = null;
                if (r.ProductPublicId is Guid pp)
                {
                    productId = await db.Set<Product>().AsNoTracking().Where(p => p.PublicId == pp).Select(p => (int?)p.ProductId).FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Producto");
                    chargeCode = BillingCodes.ProductSale;
                }
                else
                {
                    if (string.IsNullOrWhiteSpace(r.ChargeType)) throw new ValidationException($"lines[{i}].chargeType", CreditNoteRules.ChargeTypeRequired);
                    chargeCode = r.ChargeType.Trim().ToUpperInvariant();
                }
                chargeId = await lookups.TryGetIdAsync(BillingCodes.ChargeTypeDomain, chargeCode, ct) ?? throw new ValidationException($"lines[{i}].chargeType", CreditNoteRules.ChargeTypeInvalid);
                result.Add(new CreditNoteLine { ProductId = productId, ChargeTypeLookupId = chargeId, Description = description, Quantity = qty, UnitAmount = unit });
                taxLines.Add(productId is int pid
                    ? new TaxCalcLineRequest(i.ToString(), pid, null, CreditNoteRules.LineSubtotal(qty, unit))
                    : new TaxCalcLineRequest(i.ToString(), null, chargeCode, CreditNoteRules.LineSubtotal(qty, unit)));
            }
            var calc = await taxes.CalculateAsync(new TaxCalcRequest(clientId, clock.Today, taxLines), ct);
            for (var i = 0; i < result.Count; i++)
            {
                var c = calc.Lines.First(x => x.Key == i.ToString());
                result[i].UnitAmount = Math.Round(c.Net / result[i].Quantity, 4, MidpointRounding.AwayFromZero);
                (result[i].TaxRateId, result[i].TaxRatePct, result[i].TaxAmount, result[i].IsTaxExempt) = (c.TaxRateId, c.TaxRatePct, c.TaxAmount, c.IsTaxExempt);
            }
        }
        return (result, packed);
    }
}
