using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Billing;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 255 — «Mis pedidos»: las órdenes de venta del cliente en su portal, SOLO LECTURA. Es del portal de TODAS las compañías: aplica a quien tenga el módulo de órdenes de venta (SALES_ORDERS) encendido, no a una compañía en particular.
/// Mismas reglas que el resto del portal: el cliente sale de la sesión (<c>cid</c>, nunca del request) y se exige además de la compañía; una orden de otro cliente o de otra compañía responde 404, igual que una que no existe (sin oráculo).
/// Los borradores (la orden que el vendedor todavía arma) nunca se muestran. Se devuelven DTOs propios y mínimos: sin vendedor, ruta, almacén, notas internas, lotes, componentes de kits, origen del precio ni distintivos de la oficina.
/// Los precios que aparecen son los de la propia orden del cliente (lo que se le vende), igual que las facturas del portal. Cualquier rol del portal del cliente puede verlas, también el de solo lectura.
/// </summary>
public sealed class PortalSalesOrderService(TeikemDbContext db, ITenantContext tenant, ILookupCache lookups, ModuleService modules)
{
    public const int MaxTake = 100;
    private TenantContext T => (TenantContext)tenant;
    private int ClientId => T.PortalClientId ?? throw new ForbiddenException(AuthService.PortalNoAccessMessage);

    /// <summary>Columnas por las que se puede ordenar la lista (cualquier otro valor se ignora y vale la fecha).</summary>
    public static readonly IReadOnlyList<string> SortKeys = new[] { "date", "number", "status", "total" };

    public async Task<PagedResult<PortalSalesOrderListItemDto>> ListAsync(string? search, string? status, DateOnly? from, DateOnly? to, string? sort, bool desc, int skip, int take, CancellationToken ct)
    {
        await modules.EnsureEnabledAsync(ModuleKeys.SalesOrders, ct);
        var cid = ClientId;
        take = Math.Clamp(take <= 0 ? 25 : take, 1, MaxTake);
        skip = Math.Max(0, skip);
        var map = await StatusMapAsync(ct);
        var visible = map.Where(kv => kv.Value.Code != SalesOrderStatuses.Draft).Select(kv => kv.Key).ToList();
        var query = db.Set<SalesOrder>().AsNoTracking().Where(o => o.ClientId == cid && visible.Contains(o.StatusCodeId));
        if (!string.IsNullOrWhiteSpace(status))
        {
            var ids = map.Where(kv => kv.Value.Code.Equals(status.Trim(), StringComparison.OrdinalIgnoreCase)).Select(kv => kv.Key).ToList();
            query = query.Where(o => ids.Contains(o.StatusCodeId));
        }
        if (from is DateOnly f) query = query.Where(o => o.RequestedDate >= f);
        if (to is DateOnly t) query = query.Where(o => o.RequestedDate <= t);
        var s = search?.Trim();
        if (!string.IsNullOrEmpty(s))
        {
            // por número de pedido o por lo que lleva (SKU o nombre del producto)
            query = query.Where(o => o.Number.Contains(s)
                || db.Set<SalesOrderLine>().Any(l => l.SalesOrderId == o.SalesOrderId && db.Set<Teikem.Domain.Wms.Product>().Any(p => p.ProductId == l.ProductId && (p.Sku.Contains(s) || p.Name.Contains(s)))));
        }
        var total = await query.CountAsync(ct);
        var ordered = (sort?.Trim().ToLowerInvariant()) switch
        {
            "number" => desc ? query.OrderByDescending(o => o.Number) : query.OrderBy(o => o.Number),
            "status" => desc ? query.OrderByDescending(o => o.StatusCodeId) : query.OrderBy(o => o.StatusCodeId),
            "total" => desc ? query.OrderByDescending(o => o.Subtotal + o.TaxAmount + o.ShippingCharge + o.ShippingTaxAmount) : query.OrderBy(o => o.Subtotal + o.TaxAmount + o.ShippingCharge + o.ShippingTaxAmount),
            _ => desc ? query.OrderByDescending(o => o.RequestedDate) : query.OrderBy(o => o.RequestedDate),   // «date» y cualquier valor desconocido
        };
        var rows = await ordered.ThenByDescending(o => o.SalesOrderId).Skip(skip).Take(take).ToListAsync(ct);
        var ids2 = rows.Select(r => r.SalesOrderId).ToList();
        var lines = (await db.Set<SalesOrderLine>().AsNoTracking().Where(l => ids2.Contains(l.SalesOrderId)).Select(l => new { l.SalesOrderId, l.QtyOrdered, l.QtyBackordered, l.IsClosed }).ToListAsync(ct))
            .Where(l => !IsRemoved(l.QtyOrdered, l.IsClosed)).GroupBy(l => l.SalesOrderId).ToDictionary(g => g.Key, g => (Count: g.Count(), Back: g.Any(l => SalesRules.IsBackordered(l.QtyBackordered, l.IsClosed))));
        var items = new List<PortalSalesOrderListItemDto>(rows.Count);
        foreach (var o in rows)
        {
            var st = map[o.StatusCodeId];
            var l = lines.GetValueOrDefault(o.SalesOrderId);
            items.Add(new PortalSalesOrderListItemDto(o.PublicId, o.Number, st.Code, st.Label, o.RequestedDate, o.RequiredDate, l.Count, o.Subtotal, o.TaxAmount, o.ShippingCharge,
                SalesOrderExtraRules.Total(o.Subtotal, o.TaxAmount, o.ShippingCharge, o.ShippingTaxAmount), await CurrencyAsync(o.CurrencyLookupId, ct), l.Back));
        }
        return new PagedResult<PortalSalesOrderListItemDto>(items, total, skip, take);
    }

    public async Task<PortalSalesOrderDto> GetAsync(Guid publicId, CancellationToken ct)
    {
        await modules.EnsureEnabledAsync(ModuleKeys.SalesOrders, ct);
        var cid = ClientId;
        var map = await StatusMapAsync(ct);
        var o = await db.Set<SalesOrder>().AsNoTracking().Include(x => x.Lines).FirstOrDefaultAsync(x => x.PublicId == publicId && x.ClientId == cid, ct);
        if (o is null || map[o.StatusCodeId].Code == SalesOrderStatuses.Draft) throw new NotFoundException("Orden de venta", feminine: true);   // de otro cliente, borrador o inexistente: la misma respuesta

        var visibleLines = o.Lines.Where(l => !IsRemoved(l.QtyOrdered, l.IsClosed)).OrderBy(l => l.LineNo).ToList();
        var productIds = visibleLines.Select(l => l.ProductId).Distinct().ToList();
        var products = await db.Set<Teikem.Domain.Wms.Product>().AsNoTracking().Where(p => productIds.Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, ct);
        var lines = visibleLines.Select(l =>
        {
            var p = products.GetValueOrDefault(l.ProductId);
            return new PortalSalesOrderLineDto(l.LineNo, p?.Sku ?? string.Empty, p?.Name ?? string.Empty, l.QtyOrdered, l.QtyShipped, l.IsClosed ? 0m : Math.Max(0m, l.QtyOrdered - l.QtyShipped), l.IsClosed,
                l.UnitPrice, PackPriceRules.NetAmount(l.QtyOrdered, l.UnitPrice, l.DiscountAmount), l.TaxAmount, SalesRules.LineAmount(l.QtyOrdered, l.UnitPrice), l.DiscountAmount);
        }).ToList();

        var consignee = o.ConsigneeId is int ci ? await db.Set<Teikem.Domain.Clients.Location>().AsNoTracking().Where(x => x.LocationId == ci).Select(x => x.Name).FirstOrDefaultAsync(ct) : null;
        var parent = o.ParentSalesOrderId is int pid ? await db.Set<SalesOrder>().AsNoTracking().Where(x => x.SalesOrderId == pid && x.ClientId == cid).Select(x => x.Number).FirstOrDefaultAsync(ct) : null;

        // historial: solo el estatus y cuándo (sin comentarios internos ni quién lo cambió); el borrador no se cuenta, el cliente no sabía de él
        var typeId = await lookups.GetIdAsync(LookupDomains.EntityType, SalesCodes.EntityType, ct);
        var history = await db.EntityStatusHistories.AsNoTracking().Include(h => h.ToStatus)
            .Where(h => h.EntityTypeLookupId == typeId && h.EntityId == o.SalesOrderId).OrderBy(h => h.ChangedAtUtc).ThenBy(h => h.EntityStatusHistoryId).ToListAsync(ct);
        var timeline = history.Where(h => h.ToStatus != null && h.ToStatus.InternalCode != SalesOrderStatuses.Draft)
            .Select(h => new PortalSalesOrderEventDto(h.ToStatus!.InternalCode, MultilingualText.Resolve(h.ToStatus.LabelJson, tenant.Lang) ?? h.ToStatus.InternalCode, h.ChangedAtUtc)).ToList();

        var st = map[o.StatusCodeId];
        return new PortalSalesOrderDto(o.PublicId, o.Number, st.Code, st.Label, o.RequestedDate, o.RequiredDate, o.RequestedAtUtc, consignee, await CurrencyAsync(o.CurrencyLookupId, ct), o.Subtotal, o.TaxAmount,
            o.ShippingCharge, o.ShippingTaxAmount, SalesOrderExtraRules.Total(o.Subtotal, o.TaxAmount, o.ShippingCharge, o.ShippingTaxAmount),
            visibleLines.Any(l => SalesRules.IsBackordered(l.QtyBackordered, l.IsClosed)), parent, lines, timeline, await InvoicesOfAsync(o, cid, ct),
            visibleLines.Sum(l => l.DiscountAmount));
    }

    /// <summary>Las facturas EMITIDAS de este cliente que incluyen algo de la orden (líneas de producto o el cargo de envío). Sin borradores; solo si la compañía tiene Facturación (si no, el cliente no podría abrirlas).</summary>
    private async Task<IReadOnlyList<PortalSalesOrderInvoiceRefDto>> InvoicesOfAsync(SalesOrder o, int cid, CancellationToken ct)
    {
        if (!await modules.IsEnabledAsync(ModuleKeys.Billing, ct)) return Array.Empty<PortalSalesOrderInvoiceRefDto>();
        var lineIds = o.Lines.Select(l => l.SalesOrderLineId).ToList();
        var invoiceIds = await db.Set<InvoiceLine>().AsNoTracking().Where(l => (l.SalesOrderLineId != null && lineIds.Contains(l.SalesOrderLineId.Value)) || l.SalesOrderId == o.SalesOrderId)
            .Select(l => l.InvoiceId).Distinct().ToListAsync(ct);
        if (invoiceIds.Count == 0) return Array.Empty<PortalSalesOrderInvoiceRefDto>();
        var map = (await db.StatusCodes.AsNoTracking().Where(s => s.Entity == BillingCodes.InvoiceStatusDomain).ToListAsync(ct))
            .ToDictionary(s => s.StatusCodeId, s => (s.InternalCode, Label: MultilingualText.Resolve(s.LabelJson, tenant.Lang) ?? s.InternalCode));
        var invoices = await db.Set<Invoice>().AsNoTracking().Where(i => invoiceIds.Contains(i.InvoiceId) && i.IsActive && i.ClientId == cid).OrderBy(i => i.IssueDate).ThenBy(i => i.InvoiceId).ToListAsync(ct);
        return invoices.Where(i => map.TryGetValue(i.StatusCodeId, out var s) && s.InternalCode != InvoiceStatuses.Draft)
            .Select(i => new PortalSalesOrderInvoiceRefDto(i.PublicId, i.InvoiceNumber, map[i.StatusCodeId].InternalCode, map[i.StatusCodeId].Label)).ToList();
    }

    /// <summary>Una línea quitada por una modificación (pedido 0 y cerrada) no se cuenta ni se muestra.</summary>
    private static bool IsRemoved(decimal qtyOrdered, bool isClosed) => qtyOrdered == 0m && isClosed;

    private async Task<string> CurrencyAsync(int? lookupId, CancellationToken ct) => lookupId is int id ? (await lookups.GetAsync(id, ct))?.InternalCode ?? "USD" : "USD";

    private async Task<Dictionary<int, (string Code, string Label)>> StatusMapAsync(CancellationToken ct)
        => (await db.StatusCodes.AsNoTracking().Where(s => s.Entity == SalesCodes.StatusDomain).ToListAsync(ct)).ToDictionary(s => s.StatusCodeId, s => (s.InternalCode, MultilingualText.Resolve(s.LabelJson, tenant.Lang) ?? s.InternalCode));
}
