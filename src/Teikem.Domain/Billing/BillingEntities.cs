using Teikem.Domain.Common;

namespace Teikem.Domain.Billing;

/// <summary>Constantes de la facturación (Lote 72, P5). Viven aquí (y no en CatalogDomains) para que el lote se pueda pasar solo a otra rama.</summary>
public static class BillingCodes
{
    /// <summary>EntityType de la bitácora y del historial de estatus de la factura (sembrado desde el seed original).</summary>
    public const string InvoiceEntityType = "INVOICE";
    /// <summary>EntityType de la corrida de facturación.</summary>
    public const string RunEntityType = "BILLING_RUN";
    public const string InvoiceStatusDomain = "InvoiceStatus";
    public const string RunStatusDomain = "BillingRunStatus";
    public const string ChargeTypeDomain = "ChargeType";
    /// <summary>Lote 126: tipo de cargo del cotejo de la factura del cliente (cuando el contrato lo cobra).</summary>
    public const string InvoiceCheck = "INVOICE_CHECK";
    public const string PaymentMethodDomain = "PaymentMethod";
    /// <summary>Tipo de cargo de la venta de producto (sembrado en el seed original).</summary>
    public const string ProductSale = "PRODUCT_SALE";
    /// <summary>Contador de números de factura (NumberSequence.Kind), uno por compañía.</summary>
    public const string NumberKind = "BILLINVOICE";
    public const string NumberPattern = "FAC-#####";
}

public static class InvoiceStatuses
{
    public const string Draft = "DRAFT";
    public const string Issued = "ISSUED";
    public const string Paid = "PAID";
    public const string Overdue = "OVERDUE";
    public const string Void = "VOID";
}

public static class BillingRunStatuses
{
    public const string Generated = "GENERATED";
    public const string Reviewed = "REVIEWED";
    public const string Approved = "APPROVED";
    public const string Exported = "EXPORTED";
}

/// <summary>
/// Base de facturación del producto vendido (ajuste de la compañía): al despachar (recoger), al entregar o, desde el Lote 249 (respuesta de Luis 2026-11-26), ON_REQUEST:
/// cuando el usuario lo decida, ya solicitada la orden (lo facturable es lo pedido y aún no facturado, sin esperar el despacho).
/// </summary>
public static class SalesBillingTriggers
{
    public const string OnDispatch = "ON_DISPATCH";
    public const string OnDelivery = "ON_DELIVERY";
    public const string OnRequest = "ON_REQUEST";
    public static readonly string[] All = { OnDispatch, OnDelivery, OnRequest };
}

/// <summary>
/// Corrida de facturación: generar → revisar → aprobar (AAL2) → exportar. Congela el cálculo al generar. ClientId = corrida de un solo cliente (NULL = todos con algo por facturar).
/// </summary>
[AuditEntity(BillingCodes.RunEntityType)]
public class BillingRun : ITenantScoped, IHasStatus
{
    public int BillingRunId { get; set; }
    public int TenantId { get; set; }
    public DateOnly PeriodStart { get; set; }
    public DateOnly PeriodEnd { get; set; }
    public int StatusCodeId { get; set; }
    public DateTime GeneratedAtUtc { get; set; } = DateTime.UtcNow;
    public int? ApprovedBy { get; set; }
    public DateTime? ApprovedAtUtc { get; set; }
    public int InvoiceCount { get; set; }
    public decimal TotalAmount { get; set; }
    public int? ClientId { get; set; }
    public string? Note { get; set; }
    public int? ReviewedBy { get; set; }
    public DateTime? ReviewedAtUtc { get; set; }
    public DateTime? ExportedAtUtc { get; set; }
    public int? ExportedBy { get; set; }
}

/// <summary>
/// Factura al cliente. Una por cliente y corrida. Total = Subtotal + Impuesto (columna calculada en la base). Nunca se borra: se anula (VOID) y libera lo que había facturado.
/// </summary>
[AuditEntity(BillingCodes.InvoiceEntityType)]
public class Invoice : ITenantScoped, IHasStatus
{
    public int InvoiceId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int ClientId { get; set; }
    public int? ContractId { get; set; }
    public string InvoiceNumber { get; set; } = string.Empty;
    public int StatusCodeId { get; set; }
    public DateOnly? IssueDate { get; set; }
    public DateOnly? DueDate { get; set; }
    public int CurrencyLookupId { get; set; }
    public decimal Subtotal { get; set; }
    public decimal TaxAmount { get; set; }
    public int? BillingRunId { get; set; }
    public bool IsActive { get; set; } = true;
    public string? Notes { get; set; }
    [NotAudited] public byte[]? RowVersion { get; set; }
    // --- Lote 225 (P5 del pedido de vendedores): QuickBooks ---
    /// <summary>La marca «en QuickBooks»: cuándo (UTC) y quién la puso (a mano con sales.quickbooks.mark o al confirmar un archivo con sales.quickbooks.export). NULL = por pasar.</summary>
    public DateTime? QuickBooksAt { get; set; }
    public int? QuickBooksBy { get; set; }
    /// <summary>La última vez (UTC) que la factura salió en un archivo IIF (aviso «N de estas ya salieron el …»). No la marca: sigue por pasar hasta que la confirmen.</summary>
    public DateTime? QuickBooksExportedAt { get; set; }
    /// <summary>
    /// 2026-12-30: el nombre del ítem de descuento con que la factura salió en su último archivo (o el configurado al marcarla a mano). NULL = sin descuento por paquete. Con la factura
    /// marcada «en QuickBooks» dice qué ítem ya existe allá: si en Ajustes le cambian el nombre, el archivo siguiente crea el nuevo.
    /// </summary>
    public string? QuickBooksDiscountItem { get; set; }
    // --- Lote 257: cobro según QuickBooks (el reporte «Facturas abiertas» confirmado) ---
    /// <summary>
    /// 'OPEN' (abierta en el último reporte) | 'PAID_QB' (cobrada según QuickBooks, confirmada por una persona) | 'TO_CONFIRM' (estaba en QuickBooks antes del corte y no
    /// salió en el reporte); NULL = sin conciliar. No cambia el estatus de la factura en Teikem (ni sus pagos): QuickBooks es la fuente del dinero cobrado. Cada cambio
    /// queda en ArInvoiceEvent.
    /// </summary>
    public string? CollectionState { get; set; }
    public DateTime? CollectionAtUtc { get; set; }
    public int? CollectionBatchId { get; set; }
    public int? CollectionBy { get; set; }
    public List<InvoiceLine> Lines { get; set; } = new();
}

/// <summary>
/// Línea de factura. PRODUCT_SALE = venta de producto de una línea de orden de venta (SalesOrderLineId) con la copia de su impuesto; el ajuste manual cambia UnitAmount y conserva
/// el calculado en OriginalUnitAmount.
/// </summary>
public class InvoiceLine
{
    public int InvoiceLineId { get; set; }
    public int InvoiceId { get; set; }
    public int? TransportOrderId { get; set; }
    public int? ProductId { get; set; }
    public int ChargeTypeLookupId { get; set; }
    public string Description { get; set; } = string.Empty;
    public decimal Quantity { get; set; } = 1m;
    public decimal UnitAmount { get; set; }
    /// <summary>2026-12-30: el descuento por paquete del renglón completo (≥ 0; PackPriceRules.InvoiceDiscount). Neto = Quantity × UnitAmount − DiscountAmount.</summary>
    public decimal DiscountAmount { get; set; }
    /// <summary>
    /// 2026-12-30: el descuento como se calculó al generar, si al ajustar el monto a mano no cupo entero; NULL = DiscountAmount es el calculado. De aquí se vuelve a sacar en cada ajuste y
    /// es el que cuenta la factura siguiente del mismo renglón.
    /// </summary>
    public decimal? OriginalDiscountAmount { get; set; }
    public int? RateComponentId { get; set; }
    public int? TaxRateId { get; set; }
    public decimal? TaxRatePct { get; set; }
    public decimal TaxAmount { get; set; }
    public bool IsTaxExempt { get; set; }
    public int? SalesOrderLineId { get; set; }
    /// <summary>El monto unitario como lo calculó el sistema al generar; NULL = nunca se ajustó.</summary>
    public decimal? OriginalUnitAmount { get; set; }
    public string? AdjustmentNote { get; set; }
    /// <summary>Lote 115: la línea es el cargo por devolución de la orden (se libera aparte del flete al anular).</summary>
    public bool IsReturnFee { get; set; }
    /// <summary>Lote 222: la línea es el cargo de envío de esa orden de venta (SalesOrder.ShippingInvoiced se libera al anular).</summary>
    public int? SalesOrderId { get; set; }
}

/// <summary>Pago recibido de una factura. Una factura se salda (PAID) cuando sus pagos cubren el total.</summary>
[AuditEntity(BillingCodes.InvoiceEntityType)]
public class Payment : ITenantScoped
{
    public int PaymentId { get; set; }
    public int TenantId { get; set; }
    public int InvoiceId { get; set; }
    public int PaymentMethodLookupId { get; set; }
    public decimal Amount { get; set; }
    public DateTime PaidAtUtc { get; set; }
    public string? Reference { get; set; }
    /// <summary>Lote 75: quién lo registró; un pago no se borra: se anula (VoidedAtUtc) con motivo y deja de contar en el saldo.</summary>
    public int? RecordedBy { get; set; }
    public DateTime? VoidedAtUtc { get; set; }
    public int? VoidedBy { get; set; }
    public string? VoidReason { get; set; }
}
