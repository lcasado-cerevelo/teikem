using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Clients;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Documents;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Tax;

namespace Teikem.Infrastructure.Services;

/// <summary>El PDF ya armado: los bytes y el nombre del archivo («OV-00012.pdf»).</summary>
public sealed record SalesOrderPdfFile(byte[] Content, string FileName);

/// <summary>
/// 2026-12-15 (requerimiento 13 del plan de ventas y rutas) — GET /sales-orders/{id}/pdf: el documento de la orden de venta para mandárselo al cliente.
/// <para>
/// ACCESO: la orden se lee con <see cref="SalesOrderService.GetVisibleAsync"/>, el MISMO camino que GET /sales-orders/{id}: el filtro de compañía, el alcance de
/// datos del usuario (almacenes y clientes) y la regla de 2026-12-15 «sin sales.viewall, el vendedor solo ve sus órdenes» valen igual (fuera de su alcance = 404).
/// </para>
/// <para>
/// CONTENIDO: los totales, el impuesto (con su desglose por componente, igual que el correo de la orden) y el envío son los GUARDADOS por el sistema; no se
/// recalcula nada. La dirección y el teléfono del cliente solo salen con clients.read (la misma regla de la vista previa del correo). Sin datos internos:
/// ni reservas, ni backorder, ni costos, ni listas de precios, ni autorizaciones, ni la nota del cambio de forma de pago. El idioma es el de la petición
/// (X-Lang / ?lang= / Accept-Language; si no, el de la compañía). Cualquier estatus se puede imprimir: el borrador sale marcado «Borrador» y la cancelada,
/// «Cancelada». Solo lectura (AsNoTracking).
/// </para>
/// </summary>
public sealed class SalesOrderPdfService(SalesOrderService sales, TeikemDbContext db, ITenantContext tenant, ILookupCache lookups, PermissionService perms,
    IMessageLocalizer localizer)
{
    /// <summary>Ranuras del logo que sirven en papel (fondo claro), en orden de preferencia.</summary>
    private static readonly string[] LogoSlots = { BrandLogoSlots.Lockup, BrandLogoSlots.Mark };

    public async Task<SalesOrderPdfFile> BuildAsync(Guid publicId, CancellationToken ct)
    {
        var model = await ModelAsync(publicId, ct);
        return new SalesOrderPdfFile(SalesOrderPdfRenderer.Render(model, localizer), SalesOrderPdfRules.FileName(model.OrderNumber));
    }

    /// <summary>El modelo del documento (lo usa también la prueba contra SQL Server para revisar el contenido sin leer el PDF).</summary>
    public async Task<SalesOrderPdfModel> ModelAsync(Guid publicId, CancellationToken ct)
    {
        var dto = await sales.GetVisibleAsync(publicId, ct);   // mismo acceso que GET /sales-orders/{id} (también «sin sales.viewall, solo las mías»)
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        var lang = string.Equals(tenant.Lang, "en", StringComparison.OrdinalIgnoreCase) ? "en" : "es";

        var order = await db.Set<SalesOrder>().AsNoTracking().FirstAsync(o => o.PublicId == publicId && o.TenantId == tenantId, ct);
        var company = await db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TenantId == tenantId, ct);
        var format = company is null ? TenantFormatRules.Defaults(TenantFormatRules.DefaultRegion) : TenantFormatRules.Read(company);

        var companyAddress = company?.CorporateLocationId is int locId
            ? ClientContactQueries.AddressLines(await db.Locations.AsNoTracking().IgnoreQueryFilters().FirstOrDefaultAsync(l => l.LocationId == locId && l.TenantId == tenantId, ct))
            : Array.Empty<string>();

        var client = await db.Clients.AsNoTracking().Where(c => c.ClientId == order.ClientId && c.TenantId == tenantId).Select(c => new { c.Code }).FirstOrDefaultAsync(ct);
        var card = await perms.HasPermissionAsync(PermissionCatalog.ClientsRead, ct)
            ? await ClientContactQueries.CardAsync(db, lookups, tenantId, order.ClientId, ct, d => TenantFormatText.Phone(d, format))
            : ClientCard.Empty;
        var consignee = dto.ConsigneePublicId is Guid cg
            ? await db.Locations.AsNoTracking().FirstOrDefaultAsync(l => l.PublicId == cg && l.TenantId == tenantId, ct)
            : null;
        // el vendedor: el de la orden (copia al solicitar, o la elección / propuesta del borrador); en las órdenes de antes, la regla del correo
        var sellerName = dto.SellerName;
        if (string.IsNullOrWhiteSpace(sellerName)) sellerName = (await SalesOrderSeller.ResolveAsync(db, tenantId, order, ct)).Name;

        // desglose del IVU guardado por componente (estatal, municipal), igual que el correo de la orden
        var lines = await db.Set<SalesOrderLine>().AsNoTracking().Where(l => l.SalesOrderId == order.SalesOrderId && l.TenantId == tenantId).ToListAsync(ct);
        var rateIds = lines.Where(l => l.TaxRateId != null).Select(l => l.TaxRateId!.Value).Distinct().ToList();
        var rates = rateIds.Count == 0 ? new Dictionary<int, TaxRateInfo>()
            : (await db.TaxRates.AsNoTracking().Include(t => t.Components).Where(t => rateIds.Contains(t.TaxRateId) && t.TenantId == tenantId).ToListAsync(ct))
                .ToDictionary(t => t.TaxRateId, t => new TaxRateInfo(t.TaxRateId, t.Code, t.Name, t.Percent,
                    t.Components.OrderBy(c => c.SortOrder).ThenBy(c => c.TaxRateComponentId).Select(c => new TaxComponentInfo(c.Code, c.Name, c.Percent)).ToList()));
        var terms = dto.Terms;
        var taxRows = TaxBreakdownRules.Compute(lines.Select(l => new TaxBreakdownLine(l.TaxRateId, l.TaxRatePct, l.TaxAmount, l.IsTaxExempt,
                l.TaxReason == Teikem.Domain.Tax.TaxReasons.ExemptProductPeriodPartial)).ToList(),
            terms?.ShippingTaxAmount ?? 0m, rates, format.CurrencyDecimals);

        return new SalesOrderPdfModel
        {
            Lang = lang, Format = format, GeneratedAtUtc = DateTime.UtcNow,
            CompanyName = company?.Name ?? string.Empty, CompanyAddress = companyAddress,
            CompanyPhone = string.IsNullOrWhiteSpace(company?.PhoneNumber) ? null : TenantFormatText.Phone(company!.PhoneNumber, format),
            Logo = await LogoAsync(db, ct),
            OrderNumber = dto.Number, Status = dto.Status, OrderDate = dto.RequestedDate, RequiredDate = dto.RequiredDate,
            SellerName = sellerName,
            ClientName = dto.ClientName, ClientCode = client?.Code, ClientAddress = card.Address, ClientPhone = card.Phone,
            DeliveryMode = terms?.DeliveryMode ?? ShippingRules.EffectiveMode(order.DeliveryMode, order.ConsigneeId is not null),
            ConsigneeName = dto.ConsigneeName, ConsigneeAddress = ClientContactQueries.AddressLines(consignee), WarehouseName = dto.WarehouseName,
            OrderMedium = terms?.OrderMediumLabel, PaymentMethod = terms?.PaymentMethodLabel, PaymentTerm = terms?.PaymentTermLabel,
            IsConsignment = terms?.IsConsignment ?? false, Notes = dto.Notes,
            // las líneas quitadas por una modificación (pedido 0, cerradas) no van en el documento del cliente; 2026-12-15 (requerimiento 9): tampoco la línea que está
            // TODA por confirmar (pedido 0): el documento lleva lo confirmado, que es lo que suman el subtotal y el total
            Lines = dto.Lines.Where(l => !l.IsRemoved && l.QtyOrdered > 0m).OrderBy(l => l.LineNo).Select(l => new SalesOrderPdfLine(l.LineNo, l.Sku, l.ProductName, l.QtyOrdered, l.UnitPrice,
                l.LineSubtotal, l.PriceSource, l.IsTaxExempt,
                (l.Components ?? new List<SalesOrderLineComponentDto>()).Select(c => new SalesOrderPdfComponent(c.Sku, c.Name, c.QtyPerKit, c.Needed, c.SubstitutesSku)).ToList(),
                l.DiscountAmount)).ToList(),   // 2026-12-30: descuento por paquete (LineSubtotal es el neto)
            Subtotal = dto.Subtotal, ShippingCharge = terms?.ShippingCharge ?? 0m, ShippingReason = terms?.ShippingReasonLabel,
            Taxes = taxRows.Select(r => new SalesOrderPdfTax(TaxBreakdownRules.Label(r, lang), r.Kind == TaxBreakdownKind.Component ? r.Percent : null, r.Amount, r.IsExempt)).ToList(),
            Total = dto.Total,
        };
    }

    /// <summary>El logo de la compañía para papel (lockup y, si no, la marca), en PNG, JPG o WebP (el SVG no se dibuja); null si no hay.</summary>
    internal static async Task<SalesOrderPdfLogo?> LogoAsync(TeikemDbContext db, CancellationToken ct)   // también el shopper de la oferta
    {
        var rows = await db.TenantBrandLogos.AsNoTracking().Where(l => l.IsActive && LogoSlots.Contains(l.Slot)
                && (l.ContentType == "image/png" || l.ContentType == "image/jpeg" || l.ContentType == "image/webp"))
            .Select(l => new { l.Slot, l.ContentType, l.Content }).ToListAsync(ct);
        var pick = LogoSlots.Select(s => rows.FirstOrDefault(r => r.Slot == s)).FirstOrDefault(r => r is not null);
        return pick is null ? null : new SalesOrderPdfLogo(pick.Content, pick.ContentType);
    }
}
