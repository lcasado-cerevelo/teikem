namespace Teikem.Infrastructure.Contracts;

// Lote 153 — portal del cliente de almacén (lectura). DTOs propios y mínimos: sin posiciones internas, usuarios, costos del operador ni datos de otros clientes. Firma posicional FIJA.

/// <summary>
/// Qué ofrece la compañía de la sesión a este acceso: CompanyName, Warehouse = tiene el módulo de almacén (el menú muestra Inventario, Productos y Movimientos), Transport = tiene el de transporte (Órdenes, Inicio) y CanSeeValue = su rol puede ver el valor de su
/// inventario (ADMIN y OPERADOR del cliente; el de solo lectura no).
/// </summary>
public sealed record PortalCapabilitiesDto(string CompanyName, bool Warehouse, bool Transport, bool CanSeeValue,
    bool CanCreateProducts = false, bool CanCreateArrivals = false, bool CanCreateExits = false,
    bool SalesOrders = false);   // Lote 255: la compañía tiene el módulo de órdenes de venta (aparece «Mis pedidos»)

/// <summary>Una fila de existencias: producto y lote en un almacén, sumadas todas las posiciones (el cliente no ve la estantería).</summary>
public sealed record PortalStockItemDto(Guid ProductPublicId, string Sku, string ProductName, Guid WarehousePublicId, string WarehouseCode, string WarehouseName, string? LotNumber,
    DateOnly? ExpiryDate, decimal OnHand, decimal Reserved, decimal Available);

public sealed record PortalStockPageDto(int Total, int Skip, int Take, decimal TotalOnHand, decimal TotalAvailable, IReadOnlyList<PortalStockItemDto> Items);

/// <summary>Un producto del cliente con lo que hay en total (todos los almacenes).</summary>
public sealed record PortalProductDto(Guid PublicId, string Sku, string Name, string? Barcode, string? Brand, string? Category, string TrackingType, bool IsActive, decimal OnHand, decimal Available);

public sealed record PortalProductPageDto(int Total, int Skip, int Take, IReadOnlyList<PortalProductDto> Items);

/// <summary>Un movimiento del Kárdex del cliente: Quantity CON signo (entra +, sale −). Sin posición, sin usuario.</summary>
public sealed record PortalMovementDto(long Id, DateTime CreatedAtUtc, string TypeCode, string Type, Guid ProductPublicId, string Sku, string ProductName, decimal Quantity,
    string? WarehouseCode, string? LotNumber, string? Reference, string? Reason);

public sealed record PortalMovementPageDto(int Total, int Skip, int Take, IReadOnlyList<PortalMovementDto> Items);

// ---------------------------------------------------------------- Lote 255: «Mis pedidos» (órdenes de venta del cliente en su portal, solo lectura)

/// <summary>
/// Una orden de venta del cliente en su lista de «Mis pedidos». Solo lo que el cliente puede ver: número, fechas, estatus (con su etiqueta en el idioma de la sesión), cuántas líneas y el total.
/// Nunca el vendedor, la ruta, el almacén, las notas internas ni los distintivos de la oficina (urgente, esperando aprobación, etc.).
/// </summary>
public sealed record PortalSalesOrderListItemDto(Guid PublicId, string Number, string Status, string StatusLabel, DateOnly RequestedDate, DateOnly? RequiredDate, int LineCount,
    decimal Subtotal, decimal TaxAmount, decimal ShippingCharge, decimal Total, string Currency, bool HasBackorder);

/// <summary>Una línea de «Mis pedidos»: producto, cuánto se pidió, cuánto ya se despachó y lo que falta por despachar (sin lotes internos, costos, origen del precio ni componentes de kits).</summary>
/// <remarks>2026-12-30 (precio por paquete de una oferta): LineAmount = QtyOrdered × UnitPrice, DiscountAmount = el descuento por paquete del renglón y LineSubtotal = el neto (LineAmount −
/// DiscountAmount), lo que suma Subtotal.</remarks>
public sealed record PortalSalesOrderLineDto(int LineNo, string Sku, string ProductName, decimal QtyOrdered, decimal QtyShipped, decimal QtyPending, bool IsClosed, decimal UnitPrice, decimal LineSubtotal,
    decimal TaxAmount, decimal LineAmount = 0m, decimal DiscountAmount = 0m);

/// <summary>Un paso del estatus de la orden: el estatus al que pasó y cuándo (sin comentarios internos ni quién lo cambió).</summary>
public sealed record PortalSalesOrderEventDto(string Status, string StatusLabel, DateTime ChangedAtUtc);

/// <summary>Una factura ya emitida que incluye algo de esta orden (para abrirla desde «Mis facturas»). Solo se manda si la compañía tiene Facturación.</summary>
public sealed record PortalSalesOrderInvoiceRefDto(Guid PublicId, string Number, string Status, string StatusLabel);

/// <summary>La orden de venta del cliente con sus líneas, sus totales, su historial de estatus y las facturas que ya la incluyen. ParentNumber = la orden de la que esta es una adición (null = orden normal).</summary>
public sealed record PortalSalesOrderDto(Guid PublicId, string Number, string Status, string StatusLabel, DateOnly RequestedDate, DateOnly? RequiredDate, DateTime? RequestedAtUtc, string? ConsigneeName,
    string Currency, decimal Subtotal, decimal TaxAmount, decimal ShippingCharge, decimal ShippingTaxAmount, decimal Total, bool HasBackorder, string? ParentNumber,
    IReadOnlyList<PortalSalesOrderLineDto> Lines, IReadOnlyList<PortalSalesOrderEventDto> Timeline, IReadOnlyList<PortalSalesOrderInvoiceRefDto> Invoices,
    decimal DiscountAmount = 0m);   // 2026-12-30: el ahorro por paquete de toda la orden (Subtotal ya lo tiene restado)
