namespace Teikem.Infrastructure.Contracts;

// ======================================================================================================================
// Lote 264 — tablero de despacho por orden y documento de despacho (módulos SALES_ORDERS y WMS_LOTSERIAL; permisos pickbatches.view y sales.view).
// ======================================================================================================================

/// <summary>
/// Una orden en el tablero de despacho. Status/StatusLabel/StatusColor = estatus de la orden. DeliveryMode = DELIVERY | PICKUP (efectivo). Zona, nivel y día de
/// despacho del Lote 263 (DispatchDay TODAY | LATER solo en las abiertas). AwaitingClientApproval = el cliente nuevo no está aprobado: se ve con su distintivo y NO
/// se puede recolectar. QtyReserved / QtyShipped = suma de las líneas (lo que falta sacar y lo ya sacado). DispatchDocumentNumber = el DSP-##### si ya se imprimió
/// (null = nunca). LastCollectedAtUtc y PickBatchNumbers = sus recolecciones activas (la última y los números), para «Despachados».
/// </summary>
public sealed record SalesDispatchBoardItemDto(
    Guid PublicId,
    string Number,
    string Status,
    string StatusLabel,
    string StatusColor,
    Guid ClientPublicId,
    string ClientName,
    string? ClientCode,
    Guid WarehousePublicId,
    string WarehouseName,
    string DeliveryMode,
    string? ConsigneeName,
    string? ConsigneeCity,
    string? DispatchZoneCode,
    string? DispatchZoneName,
    string? ZoneGroupCode,
    DateOnly? DispatchDate,
    string? DispatchDay,
    bool AfterCutoff,
    bool IsUrgent,
    bool AwaitingClientApproval,
    DateTime? RequestedAtUtc,
    DateOnly? RequiredDate,
    int LineCount,
    decimal QtyReserved,
    decimal QtyShipped,
    bool HasBackorder,
    decimal Total,
    int? AssignedToUserId,
    string? AssignedToName,
    string? DispatchDocumentNumber,
    int DispatchDocumentPrintCount,
    DateTime? LastCollectedAtUtc,
    IReadOnlyList<string> PickBatchNumbers);

/// <summary>
/// El tablero: Today («Sale hoy») y Later («Sale después») con las órdenes solicitadas o despachadas en parte que tienen algo reservado, en el orden del despacho
/// (urgente, día, solicitud, número); Dispatched = las órdenes con alguna recolección activa en el rango de días (por omisión hoy), paginadas (la más reciente
/// primero). CompanyToday = el día de hoy de la compañía (con el que se clasificó). From/To = el rango de «Despachados» que se usó.
/// </summary>
public sealed record SalesDispatchBoardDto(
    IReadOnlyList<SalesDispatchBoardItemDto> Today,
    IReadOnlyList<SalesDispatchBoardItemDto> Later,
    PagedResult<SalesDispatchBoardItemDto> Dispatched,
    DateOnly CompanyToday,
    DateOnly From,
    DateOnly To);

/// <summary>Imprimir documentos de despacho: las órdenes (de 1 a 100; repetidas cuentan una vez).</summary>
public sealed record SalesDispatchDocumentsRequest(IReadOnlyList<Guid>? OrderPublicIds = null);

/// <summary>Un lote de una línea del documento. Sku solo en un kit (la pieza de la que es el lote); Quantity en las unidades de esa pieza.</summary>
public sealed record SalesDispatchDocumentLotDto(string? Sku, string LotNumber, DateOnly? ExpiryDate, decimal Quantity);

/// <summary>
/// Una línea del documento. Quantity = lo que sale con esta orden (lo despachado más lo reservado; el backorder no va). Lots = de dónde sale: de la reserva antes
/// de recolectar y de las líneas de la recolección después (vacío = producto sin lote). Amount = Quantity × UnitPrice (menos el descuento por paquete, si lo hay); TaxAmount = el IVU de la línea en proporción.
/// 2026-12-30 (precio por paquete de la oferta): LineAmount = Quantity × UnitPrice, DiscountAmount = el descuento por paquete de lo que sale y Amount = el NETO (lo que suma Subtotal).
/// 2026-12-30: DispatchPackUomName y DispatchPackQty = el empaque de DESPACHO del producto (null = por unidad), para imprimir el equivalente («= 3 × Paquete de 6 + 2 sueltas»)
/// cuando la cantidad llega a un empaque completo.
/// </summary>
public sealed record SalesDispatchDocumentLineDto(
    int LineNo,
    string Sku,
    string ProductName,
    IReadOnlyList<SalesDispatchDocumentLotDto> Lots,
    decimal Quantity,
    decimal UnitPrice,
    decimal Amount,
    decimal TaxAmount,
    bool IsTaxExempt,
    Guid? ProductPublicId = null,
    string? DispatchPackUomName = null,
    decimal? DispatchPackQty = null,
    decimal LineAmount = 0m,
    decimal DiscountAmount = 0m);

/// <summary>Un renglón del IVU por componente (TaxBreakdownRules): estatal, municipal… o «IVU» sin desglose; Kind PLAIN | UNSPLIT | SHIPPING | COMPONENT.</summary>
public sealed record SalesDispatchDocumentTaxDto(string Kind, string Label, decimal? Percent, decimal Amount, bool IsExempt);

/// <summary>
/// El documento de despacho de una orden, para armar el PDF en el navegador. Number = DSP-##### (asignado en la primera impresión, uno por orden); PrintCount ya
/// cuenta ESTA impresión. DeliveryMode PICKUP = «Recoge» (sin dirección). Montos en la moneda de la compañía con dos decimales (dólares y centavos).
/// </summary>
public sealed record SalesDispatchDocumentDto(
    Guid PublicId,
    string Number,
    DateTime IssuedAtUtc,
    int PrintCount,
    DateTime? LastPrintedAtUtc,
    Guid OrderPublicId,
    string OrderNumber,
    string OrderStatus,
    string OrderStatusLabel,
    DateTime? RequestedAtUtc,
    DateOnly? RequiredDate,
    bool IsUrgent,
    string? Notes,
    Guid ClientPublicId,
    string ClientName,
    string? ClientCode,
    string WarehouseName,
    string DeliveryMode,
    string? ConsigneeName,
    string? AddressLine1,
    string? AddressLine2,
    string? City,
    string? State,
    string? PostalCode,
    string? DispatchZoneCode,
    string? DispatchZoneName,
    string? ZoneGroupCode,
    DateOnly? DispatchDate,
    string? DispatchDay,
    IReadOnlyList<SalesDispatchDocumentLineDto> Lines,
    IReadOnlyList<SalesDispatchDocumentTaxDto> Taxes,
    decimal Subtotal,
    decimal TaxAmount,
    decimal ShippingCharge,
    decimal ShippingTaxAmount,
    decimal Total);
