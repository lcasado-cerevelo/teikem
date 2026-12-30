using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>Constantes de las órdenes de venta (Lote 57). Viven aquí (y no en CatalogDomains) para que el lote se pueda pasar solo a otra rama.</summary>
public static class SalesCodes
{
    /// <summary>EntityType de la bitácora y del historial de estatus.</summary>
    public const string EntityType = "SALES_ORDER";
    /// <summary>Dominio de estatus (StatusCode).</summary>
    public const string StatusDomain = "SalesOrderStatus";
    /// <summary>Contador de números (NumberSequence.Kind), por compañía (ClientId NULL).</summary>
    public const string NumberKind = "SALESORDER";
    public const string NumberPattern = "OV-#####";
}

/// <summary>
/// Estatus de una orden de venta. DRAFT = ventas la arma; REQUESTED = solicitada (validada y reservada; el almacén la ve); PARTIAL = se despachó
/// parte; SHIPPED = todo despachado o cerrado; CANCELLED. El backorder NO es un estatus: es la marca de que alguna línea tiene QtyBackordered &gt; 0.
/// </summary>
public static class SalesOrderStatuses
{
    public const string Draft = "DRAFT";
    public const string Requested = "REQUESTED";
    public const string Partial = "PARTIAL";
    public const string Shipped = "SHIPPED";
    public const string Cancelled = "CANCELLED";
}

/// <summary>
/// Lote 57 — orden de venta (OV-#####): el documento que viaja de Ventas a Almacén. ClientId = el comprador (obligatorio); ConsigneeId solo si habrá
/// entrega. Los totales (Subtotal, TaxAmount) son copia de las líneas al guardar. Nunca DELETE: se cancela.
/// </summary>
[AuditEntity(SalesCodes.EntityType)]
public class SalesOrder : ITenantScoped, IHasStatus, IAuditStamped
{
    public int SalesOrderId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public string Number { get; set; } = string.Empty;
    public int WarehouseId { get; set; }
    public int ClientId { get; set; }
    public int? ConsigneeId { get; set; }
    public int? RequestedBy { get; set; }
    public DateOnly RequestedDate { get; set; }
    public DateOnly? RequiredDate { get; set; }
    public int? CurrencyLookupId { get; set; }
    public string? Notes { get; set; }
    public decimal Subtotal { get; set; }
    public decimal TaxAmount { get; set; }
    public int StatusCodeId { get; set; }
    public DateTime? RequestedAtUtc { get; set; }
    [NotAudited] public DateTime CreatedAtUtc { get; set; }
    public int? CreatedBy { get; set; }
    [NotAudited] public DateTime? UpdatedAtUtc { get; set; }
    public int? UpdatedBy { get; set; }
    [NotAudited] public byte[]? RowVersion { get; set; }
    /// <summary>Lote 195: a quién se le asignó despacharla (NULL = sin asignar; lo puede tomar cualquiera con permiso de recolectar).</summary>
    public int? AssignedToUserId { get; set; }

    // --- Lote 222 (P2 del pedido de vendedores) ---
    /// <summary>Pedido urgente: el almacén lo ve arriba y con distintivo, y entra a los avisos.</summary>
    public bool IsUrgent { get; set; }
    /// <summary>DELIVERY (entrega) | PICKUP (recogido). NULL = se deduce del consignatario (ShippingRules.EffectiveMode).</summary>
    public string? DeliveryMode { get; set; }
    /// <summary>Forma de pago acordada para ESTE pedido (catálogo SalesPaymentMethod), prellenada con la del cliente.</summary>
    public int? PaymentMethodLookupId { get; set; }
    /// <summary>Término del crédito (catálogo PaymentTerm), solo con la forma de pago Crédito.</summary>
    public int? PaymentTermLookupId { get; set; }
    /// <summary>La forma de pago es distinta de la del cliente (SalesPaymentRules.IsChange): la oficina lo ve marcado.</summary>
    public bool PaymentChanged { get; set; }
    /// <summary>
    /// Lote 260: el motivo (máx. 300) con que alguien con sales.payment.loosen escogió una forma de pago MÁS FLEXIBLE que la del perfil del cliente. NULL = la forma
    /// no se aflojó (o la orden es de antes del lote). Se pone al aflojar, se quita al cambiar a una forma que no afloja y se conserva si la forma no cambia.
    /// </summary>
    public string? PaymentChangeNote { get; set; }
    /// <summary>Cargo de envío (antes de su IVU), calculado con ShippingRules al guardar y al solicitar; ShippingTaxAmount = su IVU (si la compañía lo cobra con IVU).</summary>
    public decimal ShippingCharge { get; set; }
    public decimal ShippingTaxAmount { get; set; }
    /// <summary>Por qué lleva (o no) envío (catálogo ShippingReason); NULL = no hay cargo de envío configurado.</summary>
    public int? ShippingReasonLookupId { get; set; }
    /// <summary>El cargo de envío ya está en una factura (se libera al cancelar la corrida o anular la factura).</summary>
    public bool ShippingInvoiced { get; set; }
    /// <summary>Venta en consignación (solo con la forma de pago Consignación).</summary>
    public bool IsConsignment { get; set; }
    /// <summary>Nombre de quien autoriza el pedido (del lado del cliente) y su firma dibujada (StoredFile SIGNATURE).</summary>
    public string? AuthorizedByName { get; set; }
    public int? SignatureFileId { get; set; }
    /// <summary>Cómo se reautenticó el vendedor al enviar: BIOMETRIC | PASSWORD | SESSION | DEVICE_KEY (SalesSubmitAuth; DEVICE_KEY = con la firma del teléfono, al subir sola). NULL = solicitada sin reautenticación (la ventana de siempre).</summary>
    public string? SubmittedWithAuth { get; set; }
    /// <summary>El cliente es un prospecto sin aprobar: la orden se solicita y reserva, pero NO se despacha hasta que lo aprueben.</summary>
    public bool AwaitingClientApproval { get; set; }

    // --- Lote 244 (Lote A del plan de rutas): ruta y vendedor de la orden ---
    // En BORRADOR, SellerUserId es la elección explícita del vendedor (NULL = vale la propuesta) y SalesRouteId queda NULL. Con SalesCopyAtUtc puesto, las tres
    // columnas son la copia CONGELADA al solicitar (DRAFT → REQUESTED): ruta efectiva del cliente, vendedor (la elección si sigue valiendo, si no la propuesta; NULL =
    // «Sin vendedor») y el momento. Las órdenes solicitadas antes del lote quedan con las tres en NULL (no se rellenan).
    public int? SalesRouteId { get; set; }
    public int? SellerUserId { get; set; }
    public DateTime? SalesCopyAtUtc { get; set; }

    /// <summary>
    /// Lote 249 (Lote E): la orden de la que esta es la ADICIÓN (orden complementaria que nace de una modificación «agregar a una orden que ya salió»).
    /// NULL = orden normal. La FK compuesta (ParentSalesOrderId, TenantId) y CK_SalesOrder_ParentNotSelf viven en SQL.
    /// </summary>
    public int? ParentSalesOrderId { get; set; }

    // --- Lote 263 (despacho por orden) ---
    /// <summary>
    /// Zona de despacho de la orden (SalesOrderZoneResolver): la forzada del cliente o la del código postal y pueblo del consignatario; NULL en una recogida, sin
    /// consignatario o sin zona que lo cubra. Se calcula al crear, al cambiar el consignatario y al solicitar, en los dos modos de despacho; «Asignar zona» la recalcula.
    /// </summary>
    public int? DispatchZoneId { get; set; }
    /// <summary>
    /// Día en que sale la orden (día local de la compañía), fijado al SOLICITAR (o al autorizar una orden detenida por vencido) con DispatchDayRules: hora de corte del
    /// nivel de su zona, días hábiles y feriados. NULL en borrador y en las órdenes solicitadas antes del lote. No se mueve después (sin «mover de día» manual).
    /// </summary>
    public DateOnly? DispatchDate { get; set; }

    // --- Lote 266 (pedido de venta sin conexión) ---
    /// <summary>
    /// Clave del pedido creada en el teléfono del vendedor (UUID): repetir la subida nunca duplica la orden (índice único filtrado UX_SalesOrder_ClientOrderKey por
    /// compañía). NULL = la orden no vino de la app sin conexión.
    /// </summary>
    public Guid? ClientOrderKey { get; set; }
    /// <summary>Revisión del pedido en el teléfono que quedó aplicada (sube con cada edición; una menor o igual no se vuelve a aplicar). NULL sin ClientOrderKey.</summary>
    public int? ClientRevision { get; set; }
    /// <summary>Cuándo se tomó el pedido en el teléfono (UTC, la hora del teléfono, nunca después de la llegada). NULL = no se tomó sin conexión.</summary>
    public DateTime? CapturedOfflineAtUtc { get; set; }

    // --- 2026-12-15 (requerimiento 11 del plan de ventas y rutas) ---
    /// <summary>Por qué medio se recibió el pedido (catálogo SalesOrderMedium: IN_PERSON, PHONE, MESSAGE, EMAIL, OTHER). NULL = no se dijo.</summary>
    public int? OrderMediumLookupId { get; set; }

    // --- 2026-12-15 (requerimiento 12 del plan de ventas y rutas) ---
    /// <summary>
    /// La visita del vendedor (SalesFieldVisit) en que se tomó el pedido: la que manda la app al crearlo o, si no, la del mismo cliente y vendedor ese día que había
    /// empezado al solicitar (<see cref="SalesFieldOrderLinkRules"/>). NULL = sin visita (pedido por teléfono, de la oficina o de antes del cambio).
    /// </summary>
    public int? FieldVisitId { get; set; }

    // --- 2026-12-15 (requerimiento 9: pedidos parciales) ---
    /// <summary>
    /// Copia de la suma de lo «por confirmar» de las líneas (SalesOrderLine.QtyPendingConfirm), puesta al guardar. &gt; 0 = la orden tiene líneas por confirmar
    /// (distintivo en la lista y en «Mis pedidos»). Al ser de la cabecera, cada confirmación o descarte queda en la bitácora de la orden con su nota.
    /// </summary>
    public decimal PendingConfirmQty { get; set; }

    public List<SalesOrderLine> Lines { get; set; } = new();
}

/// <summary>
/// Línea de una orden de venta. UnitPrice = copia del precio de venta del producto al crear (cambiarlo exige sales.price). El impuesto
/// (TaxRateId, TaxRatePct, TaxAmount, IsTaxExempt) es la copia del cálculo al guardar. QtyReserved + QtyBackordered + lo despachado = lo pedido.
/// </summary>
public class SalesOrderLine : ITenantScoped
{
    public int SalesOrderLineId { get; set; }
    public int TenantId { get; set; }
    public int SalesOrderId { get; set; }
    public int LineNo { get; set; }
    public int ProductId { get; set; }
    public int? LotId { get; set; }
    public decimal QtyOrdered { get; set; }
    public decimal QtyReserved { get; set; }
    public decimal QtyBackordered { get; set; }
    public decimal QtyShipped { get; set; }
    public decimal QtyInvoiced { get; set; }
    public decimal QtyReturned { get; set; }
    public decimal QtyCredited { get; set; }
    /// <summary>La línea se dio por terminada con faltante (cerrar con faltante): no espera más inventario.</summary>
    public bool IsClosed { get; set; }
    public decimal UnitPrice { get; set; }
    public int? TaxRateId { get; set; }
    public decimal TaxRatePct { get; set; }
    public decimal TaxAmount { get; set; }
    public bool IsTaxExempt { get; set; }

    // --- Lote 247 (Lote C): copia del ORIGEN del precio cada vez que se escribe el precio de la línea (DECISIÓN 12). Se guardan ids, no nombres (el nombre se lee
    // al mostrar). PriceSource = CLIENT_LIST, CHAIN_LIST, OFFER, GENERAL_LIST, PRODUCT o NONE (sin CHECK de códigos); PriceChainId solo con CHAIN_LIST;
    // ResolvedUnitPrice = el precio que daba la resolución (UnitPrice distinto = precio manual con sales.price). Las líneas de antes del lote quedan en NULL.
    public string? PriceSource { get; set; }
    public int? PriceListId { get; set; }
    public int? OfferId { get; set; }
    public int? PriceChainId { get; set; }
    public decimal? ResolvedUnitPrice { get; set; }

    // --- Lote 249 (Lote E): IVU MANUAL de la línea (exige sales.tax y motivo). TaxReason = la razón del impuesto (TaxReasons); con MANUAL_OVERRIDE la línea
    // conserva el % y el importe puestos a mano y guarda lo que daba el cálculo (TaxComputedRatePct / TaxComputedAmount), la nota, quién y cuándo
    // (CK_SalesOrderLine_TaxOverride en SQL). Solo afecta esa línea: la exención del cliente sigue intacta para las demás. Las líneas de antes quedan en NULL.
    public string? TaxReason { get; set; }
    public string? TaxOverrideNote { get; set; }
    public decimal? TaxComputedRatePct { get; set; }
    public decimal? TaxComputedAmount { get; set; }
    public int? TaxOverrideBy { get; set; }
    public DateTime? TaxOverrideAtUtc { get; set; }

    /// <summary>
    /// 2026-12-15 (requerimiento 9: pedidos parciales): lo que el cliente todavía tiene que confirmar (≥ 0). QtyOrdered es SOLO lo confirmado: lo por confirmar no
    /// reserva, no se recolecta, no se factura, no suma al total y no cuenta como vendido (SalesPendingConfirmRules). Una línea entera por confirmar tiene pedido 0.
    /// No es el backorder (QtyBackordered = lo confirmado que falta en el inventario).
    /// </summary>
    public decimal QtyPendingConfirm { get; set; }

    // --- 2026-12-30 (parte 3 de docs/empaques-y-venta-por-paquete-diseno.md): precio por paquete de la oferta ---
    /// <summary>
    /// El descuento por paquete del renglón COMPLETO, en dinero (≥ 0): QtyOrdered × UnitPrice − lo que cuesta con su paquete. El neto (importe − descuento) es lo que entra
    /// al subtotal, al impuesto y a todo total. 0 sin paquete. Lo escribe <see cref="PackPriceRules.Recalculate"/>.
    /// </summary>
    public decimal DiscountAmount { get; set; }
    /// <summary>COPIA del paquete de la oferta con que se calculó (unidades y precio total): la oferta puede cambiar o vencer. NULL = sin precio por paquete.</summary>
    public decimal? PackQty { get; set; }
    public decimal? PackPrice { get; set; }
    /// <summary>La copia era «solo por paquete»: mientras la línea conserve ese precio, su cantidad se modifica en múltiplos de PackQty aunque la oferta haya terminado.</summary>
    public bool PackOnly { get; set; }

    /// <summary>Lote 69: si la línea es de un kit, la FOTO de sus componentes al guardar el borrador (cantidad por kit). Vacío = producto normal.</summary>
    public List<SalesOrderLineComponent> Components { get; set; } = new();
}

/// <summary>
/// Lote 69 — componente de un kit en una línea de orden de venta: copia (foto) de lo que llevaba el kit al guardar el borrador, o lo que el vendedor ajustó (si el kit es
/// ajustable al pedir). Un cambio posterior del catálogo no altera una orden ya guardada. Quantity = piezas del componente por cada kit.
/// </summary>
public class SalesOrderLineComponent : ITenantScoped
{
    public int SalesOrderLineComponentId { get; set; }
    public int TenantId { get; set; }
    public int SalesOrderLineId { get; set; }
    /// <summary>La pieza REAL que lleva la línea (la que se reserva, se despacha, se costea y se factura). Si se sustituyó, es el sustituto.</summary>
    public int ComponentProductId { get; set; }
    public decimal Quantity { get; set; }
    /// <summary>Lote 230: la pieza original del kit que esta sustituye (misma categoría exacta, mismo precio de venta, misma cantidad). NULL = no es sustitución.</summary>
    public int? SubstitutedProductId { get; set; }
}

/// <summary>Qué saldo (almacén, posición, lote) reservó una línea y cuánto: se libera EXACTAMENTE esto al cancelar, modificar o despachar.</summary>
public class SalesOrderReservation : ITenantScoped
{
    public int SalesOrderReservationId { get; set; }
    public int TenantId { get; set; }
    public int SalesOrderLineId { get; set; }
    public int WarehouseId { get; set; }
    public int WarehouseBinId { get; set; }
    public int? LotId { get; set; }
    public decimal Quantity { get; set; }
    /// <summary>Lote 69: el producto que se reservó. NULL = el de la línea (filas anteriores); en una línea de kit es el componente.</summary>
    public int? ProductId { get; set; }
}
