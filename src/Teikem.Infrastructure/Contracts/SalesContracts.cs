namespace Teikem.Infrastructure.Contracts;

// ======================================================================================================================
// Lote 57 — órdenes de venta (módulo SALES_ORDERS). Permisos sales.view / sales.create / sales.cancel / sales.price.
// ======================================================================================================================

/// <summary>Una línea a vender. Con UnitPrice vacío se usa el precio de venta del producto; escribir otro exige sales.price.</summary>
/// <summary>Lote 69: Components solo para un kit «ajustable al pedir»: las piezas de ESTA línea (si no vienen, las del catálogo).</summary>
/// <remarks>
/// Lote 230: también en un kit fijo, para SUSTITUIR piezas: se mandan todas las piezas del kit y la que cambia lleva substitutesProductPublicId = la pieza original
/// (misma categoría exacta, mismo precio de venta, misma cantidad; la pieza no debe estar marcada «no sustituible»). El precio de la línea no cambia.
/// </remarks>
/// <remarks>
/// 2026-12-15 (requerimiento 9, pedidos parciales): PendingQuantity = cuánto de Quantity queda «por confirmar» (vacío o 0 = la línea va completa, la omisión; hasta
/// Quantity). Quantity sigue siendo el total que pidió el cliente; la línea guarda QtyOrdered = Quantity − PendingQuantity y QtyPendingConfirm = PendingQuantity.
/// </remarks>
public sealed record SalesOrderLineRequest(Guid? ProductPublicId = null, decimal? Quantity = null, decimal? UnitPrice = null, int? LotId = null,
    IReadOnlyList<KitComponentRequest>? Components = null, decimal? PendingQuantity = null);

/// <summary>
/// Orden de venta a crear o a reemplazar (PATCH, solo en borrador). WarehousePublicId vacío = el único almacén activo. ClearConsignee quita el consignatario.
/// </summary>
/// <remarks>
/// Lote 222 (null = sin cambio en el PATCH): IsUrgent; DeliveryMode DELIVERY | PICKUP ("" = se deduce del consignatario); PaymentMethod (COD_CHECK, COD_CASH, COD_ACH, CREDIT,
/// CONSIGNMENT; "" = quitarla) y PaymentTerm (término del crédito, solo con CREDIT; "" = quitarlo): sin forma de pago al crear se prellena con la del cliente y, si es otra,
/// la orden queda marcada «cambió»; IsConsignment solo con CONSIGNMENT; AuthorizedByName = nombre de quien autoriza ("" = quitarlo).
/// Lote 223 (pedido guiado): Step = el paso que se guarda (CLIENT, PRODUCTS, DELIVERY, AUTHORIZATION; vacío = guardado normal). Con CLIENT el borrador puede no llevar
/// productos (Lines vacío o ausente); desde PRODUCTS la orden necesita al menos uno; en DELIVERY y AUTHORIZATION un pedido marcado DELIVERY necesita consignatario.
/// </remarks>
public sealed record SalesOrderRequest(Guid? WarehousePublicId = null, Guid? ClientPublicId = null, Guid? ConsigneePublicId = null, bool? ClearConsignee = null,
    DateOnly? RequiredDate = null, bool? ClearRequiredDate = null, string? Notes = null, IReadOnlyList<SalesOrderLineRequest>? Lines = null,
    bool? IsUrgent = null, string? DeliveryMode = null, string? PaymentMethod = null, string? PaymentTerm = null, bool? IsConsignment = null, string? AuthorizedByName = null,
    string? Step = null,
    // Lote 244: el vendedor escogido en el BORRADOR (el preferido del cliente o una persona vigente de su ruta; 400 si no). ClearSeller = volver a la propuesta.
    int? SellerUserId = null, bool? ClearSeller = null,
    // Lote 260: el motivo (máx. 300) cuando se escoge una forma de pago MÁS FLEXIBLE que la del perfil del cliente (exige sales.payment.loosen; sin motivo, 400 en
    // paymentChangeNote). Se ignora si la forma no afloja o no cambia.
    string? PaymentChangeNote = null,
    // 2026-12-15 (requerimiento 11): por qué medio se recibió el pedido (IN_PERSON, PHONE, MESSAGE, EMAIL, OTHER; null = sin cambio en el PATCH; "" = quitarlo).
    // Código desconocido: 400 en orderMedium.
    string? OrderMedium = null,
    // 2026-12-15 (requerimiento 12): la visita (PublicId de SalesFieldVisit) en que se tomó el pedido; solo al crear (el PATCH la ignora). Debe ser del mismo cliente y
    // de una jornada de quien captura (400 en fieldVisitId). Sin ella, al solicitar se liga sola a la visita del vendedor a ese cliente ese día.
    Guid? FieldVisitId = null);

/// <remarks>
/// Lote 247: el ORIGEN guardado del precio de la línea (DECISIÓN 12): PriceSource (CLIENT_LIST, CHAIN_LIST, OFFER, GENERAL_LIST, PRODUCT, NONE; null = línea de antes
/// del lote), la lista, la oferta y la cadena (nombres leídos al mostrar), ResolvedUnitPrice = el precio que daba la resolución e IsManualPrice = UnitPrice distinto
/// de ese precio (precio escrito con sales.price).
/// 2026-12-30 (precio por paquete de la oferta): el renglón es UNO solo. LineAmount = importe (QtyOrdered × UnitPrice), DiscountAmount = el descuento por paquete del renglón
/// completo y LineSubtotal = el NETO (LineAmount − DiscountAmount), lo que suma Subtotal y sobre lo que va el IVU; sin descuento es el importe, como siempre. PackQty y
/// PackPrice = la copia del paquete con que se calculó (null = sin precio por paquete): no cambia aunque la oferta cambie o venza.
/// </remarks>
public sealed record SalesOrderLineDto(int Id, int LineNo, Guid ProductPublicId, string Sku, string ProductName, int? LotId, decimal QtyOrdered, decimal QtyReserved,
    decimal QtyBackordered, decimal QtyShipped, bool IsClosed, decimal UnitPrice, decimal LineSubtotal, decimal TaxRatePct, decimal TaxAmount, bool IsTaxExempt,
    bool IsKit = false, IReadOnlyList<SalesOrderLineComponentDto>? Components = null,
    string? PriceSource = null, Guid? PriceListPublicId = null, string? PriceListName = null, Guid? OfferPublicId = null, string? OfferName = null,
    Guid? PriceChainPublicId = null, string? PriceChainName = null, decimal? ResolvedUnitPrice = null, bool IsManualPrice = false,
    // Lote 249: línea QUITADA por una modificación (pedido 0 y cerrada; nunca se borra) y el IVU: TaxReason (la razón del impuesto; MANUAL_OVERRIDE = IVU manual),
    // el motivo del IVU manual y lo que daría el cálculo de hoy (TaxComputedRatePct / TaxComputedAmount; solo con IVU manual)
    bool IsRemoved = false, string? TaxReason = null, string? TaxOverrideNote = null, decimal? TaxComputedRatePct = null, decimal? TaxComputedAmount = null,
    // 2026-12-15 (requerimiento 9): lo que el cliente todavía tiene que confirmar (QtyOrdered es solo lo confirmado) y su importe (cantidad × precio, sin impuesto)
    decimal QtyPendingConfirm = 0m, decimal PendingConfirmAmount = 0m,
    decimal LineAmount = 0m, decimal DiscountAmount = 0m, decimal? PackQty = null, decimal? PackPrice = null);

/// <summary>Lote 69: un componente de la línea de un kit. Las cantidades son de piezas del componente (cantidad por kit × kits): pedido, reservado, en backorder y despachado.</summary>
/// <remarks>Lote 230: el producto es la pieza REAL; si sustituye a una pieza del kit, SubstitutesProductPublicId / SubstitutesSku / SubstitutesName dicen cuál (para mostrar «en lugar de»).</remarks>
public sealed record SalesOrderLineComponentDto(Guid ProductPublicId, string Sku, string Name, decimal QtyPerKit, decimal Needed, decimal Reserved, decimal Backordered, decimal Shipped,
    Guid? SubstitutesProductPublicId = null, string? SubstitutesSku = null, string? SubstitutesName = null);

public sealed record SalesOrderListItemDto(Guid PublicId, string Number, string Status, string StatusLabel, string StatusColor, Guid ClientPublicId, string ClientName,
    Guid WarehousePublicId, string WarehouseName, DateOnly RequestedDate, DateOnly? RequiredDate, decimal Subtotal, decimal TaxAmount, decimal Total,
    int LineCount, bool HasBackorder, string? RequestedByName, DateTime CreatedAtUtc, int? AssignedToUserId = null, string? AssignedToName = null,
    // Lote 222: distintivos de la lista (urgente, cliente nuevo por aprobar, consignación, forma de pago cambiada), entrega efectiva y cargo de envío
    bool IsUrgent = false, bool AwaitingClientApproval = false, bool IsConsignment = false, bool PaymentChanged = false, string? DeliveryMode = null, decimal ShippingCharge = 0m,
    // Lote 244: ruta de venta y vendedor guardados en la orden (la copia congelada al solicitar; en borrador, la elección explícita y sin ruta)
    string? SalesRouteName = null, string? SellerName = null,
    // Lote 245: cadena ACTUAL del cliente (en vivo, sin copia en la orden; null = «Sin cadena»)
    string? ChainName = null, Guid? ChainPublicId = null,
    // Lote 249: la orden es una ADICIÓN (orden interna que complementa otra) y tiene una modificación esperando la segunda aprobación. LineCount no cuenta las quitadas.
    bool IsAddition = false, bool HasPendingChange = false)
{
    /// <summary>Lote 258: la orden espera autorización por facturas vencidas (chip «Pendiente de autorización»).</summary>
    public bool AwaitingAuthorization { get; init; }

    /// <summary>2026-12-15: la orden espera la autorización del cambio de término de pago (chip «Pendiente de autorización del cambio de término»).</summary>
    public bool AwaitingPaymentTermAuthorization { get; init; }

    /// <summary>Lote 260: la forma de pago se aflojó (más flexible que la del perfil del cliente, autorizada con sales.payment.loosen y un motivo).</summary>
    public bool PaymentLoosened { get; init; }

    /// <summary>Lote 263: código de la zona de despacho de la orden (null = sin zona: recogida, sin consignatario o sin zona que lo cubra).</summary>
    public string? DispatchZoneCode { get; init; }

    /// <summary>Lote 263: código del nivel de esa zona (Isla/Metro…; null sin nivel o sin zona).</summary>
    public string? ZoneGroupCode { get; init; }

    /// <summary>Lote 263: día en que sale la orden (fijado al solicitar o autorizar; null en borrador y en las de antes del lote).</summary>
    public DateOnly? DispatchDate { get; init; }

    /// <summary>Lote 263: solo en órdenes solicitadas o despachadas en parte: TODAY («Sale hoy»: su día ya llegó o no tiene) | LATER («Sale después»); null en las demás.</summary>
    public string? DispatchDay { get; init; }

    /// <summary>Lote 263: la orden sale un día después del que se solicitó (pasó la hora de corte de su nivel, o se solicitó en un día no hábil).</summary>
    public bool AfterCutoff { get; init; }

    /// <summary>2026-12-15 (requerimiento 9): la orden (no cancelada) tiene líneas por confirmar (distintivo «Con líneas por confirmar»).</summary>
    public bool HasPendingConfirm { get; init; }

    /// <summary>2026-12-15 (requerimiento 9): lo por confirmar en dinero (Σ cantidad × precio, sin impuesto); no está en Subtotal ni en Total.</summary>
    public decimal PendingConfirmAmount { get; init; }
}

public sealed record SalesOrderDto(Guid PublicId, string Number, string Status, string StatusLabel, string StatusColor, Guid ClientPublicId, string ClientName,
    Guid? ConsigneePublicId, string? ConsigneeName, Guid WarehousePublicId, string WarehouseName, DateOnly RequestedDate, DateOnly? RequiredDate, string? Notes,
    decimal Subtotal, decimal TaxAmount, decimal Total, bool HasBackorder, string? RequestedByName, DateTime? RequestedAtUtc, DateTime CreatedAtUtc,
    IReadOnlyList<SalesOrderLineDto> Lines, IReadOnlyList<SalesDispatchInfoDto>? Dispatches = null, int? AssignedToUserId = null, string? AssignedToName = null,
    SalesOrderTermsDto? Terms = null, IReadOnlyList<SalesLinePriceDto>? LinePrices = null,
    // Lote 244: ruta de venta y vendedor. Solicitada: la copia congelada (SalesCopyAtUtc puesto; NULL = «Sin vendedor» / «Sin ruta»). Borrador: la ruta efectiva
    // del cliente hoy y la elección del vendedor o, sin elección válida, el vendedor PROPUESTO (SellerProposed = true). Órdenes anteriores al lote: todo NULL.
    int? SalesRouteId = null, string? SalesRouteName = null, int? SellerUserId = null, string? SellerName = null, bool SellerProposed = false, DateTime? SalesCopyAtUtc = null,
    // Lote 249: la orden de la que esta es la adición (null = orden normal), sus adiciones, la modificación pendiente de aprobar (si hay), cuántas modificaciones
    // tiene y el RowVersion (base64) que manda la pantalla al modificar (409 si la orden cambió mientras tanto).
    Guid? ParentPublicId = null, string? ParentNumber = null, IReadOnlyList<SalesOrderAdditionRefDto>? Additions = null, Guid? PendingChangePublicId = null,
    int? PendingChangeNo = null, int ChangeCount = 0, string? RowVersion = null)
{
    /// <summary>
    /// Lote 257: solo en la respuesta de solicitar / enviar el pedido: el aviso de facturas vencidas del cliente (WARN, o BLOCK autorizado con overrideOverdue). null =
    /// sin aviso. Va como propiedad (no en el constructor) para no mover el orden de los campos de antes.
    /// </summary>
    public SalesOverdueDto? Overdue { get; init; }

    /// <summary>
    /// 2026-12-30: la orden es de OTRO vendedor para quien pregunta (tiene persona dueña —vendedor o quien la capturó— y no es él): para editarla hace falta
    /// sales.editothers y firmar. false para el administrador de plataforma (la regla no le aplica).
    /// </summary>
    public bool IsOtherSellersOrder { get; init; }

    /// <summary>2026-12-30: quien pregunta tiene sales.editothers (puede editar las de otro vendedor firmando con su contraseña).</summary>
    public bool CanEditOthers { get; init; }

    /// <summary>2026-12-30: hasta cuándo vale la firma de quien pregunta para ESTA orden (POST edit-signature); null = no ha firmado, venció o no le hace falta.</summary>
    public DateTime? EditSignatureValidUntilUtc { get; init; }

    /// <summary>2026-12-30: el descuento por paquete de toda la orden (Σ DiscountAmount de las líneas); Subtotal ya lo tiene restado.</summary>
    public decimal DiscountAmount { get; init; }

    /// <summary>Lote 258: la orden espera autorización por facturas vencidas (solicitud PENDING): sigue en borrador, bloqueada para editar y sin reservar.</summary>
    public bool AwaitingAuthorization { get; init; }

    /// <summary>Lote 258: la solicitud de autorización por vencido más reciente de la orden (cualquier estado; null = nunca se pidió).</summary>
    public SalesOrderAuthStateDto? Authorization { get; init; }

    /// <summary>
    /// 2026-12-15: la orden espera la autorización del cambio de término de pago (solicitud PAYMENT_TERM PENDING): está solicitada y reservada, pero no se despacha
    /// ni se factura hasta que se apruebe.
    /// </summary>
    public bool AwaitingPaymentTermAuthorization { get; init; }

    /// <summary>2026-12-15: la solicitud del cambio de término de pago más reciente de la orden (cualquier estado; null = nunca se pidió).</summary>
    public SalesOrderAuthStateDto? PaymentTermAuthorization { get; init; }

    /// <summary>Lote 263: código de la zona de despacho de la orden (null = sin zona: recogida, sin consignatario o sin zona que lo cubra).</summary>
    public string? DispatchZoneCode { get; init; }

    /// <summary>Lote 263: nombre de esa zona (o su código si no tiene nombre).</summary>
    public string? DispatchZoneName { get; init; }

    /// <summary>Lote 263: código del nivel de esa zona (Isla/Metro…; null sin nivel o sin zona).</summary>
    public string? ZoneGroupCode { get; init; }

    /// <summary>Lote 263: hora de corte del nivel «HH:mm» (null = sin corte).</summary>
    public string? ZoneGroupCutoffTime { get; init; }

    /// <summary>Lote 263: la zona salió de la zona forzada del cliente (y no de la dirección del consignatario).</summary>
    public bool DispatchZoneForced { get; init; }

    /// <summary>Lote 263: día en que sale la orden (fijado al solicitar o autorizar; null en borrador y en las de antes del lote).</summary>
    public DateOnly? DispatchDate { get; init; }

    /// <summary>Lote 263: solo en órdenes solicitadas o despachadas en parte: TODAY («Sale hoy») | LATER («Sale después»); null en las demás.</summary>
    public string? DispatchDay { get; init; }

    /// <summary>Lote 263: la orden sale un día después del que se solicitó (pasó la hora de corte de su nivel, o se solicitó en un día no hábil).</summary>
    public bool AfterCutoff { get; init; }

    /// <summary>
    /// 2026-12-15 (requerimiento 9): la orden (no cancelada) tiene líneas por confirmar. Subtotal, TaxAmount y Total son SOLO de lo confirmado; lo por confirmar va
    /// aparte en <see cref="PendingConfirmAmount"/> (Σ cantidad × precio, sin impuesto).
    /// </summary>
    public bool HasPendingConfirm { get; init; }

    /// <summary>2026-12-15 (requerimiento 9): «Por confirmar: $X» (Σ cantidad por confirmar × precio de la línea, sin impuesto).</summary>
    public decimal PendingConfirmAmount { get; init; }

    /// <summary>
    /// 2026-12-15 (requerimiento 9): cómo se confirmaría hoy lo por confirmar: DRAFT_IN_PLACE (borrador), IN_PLACE (solicitada sin recolectar: la misma línea reserva),
    /// ADDITION (ya se recolectó o facturó algo: viaja en una orden interna de adición) o BLOCKED (cancelada). null = no hay nada por confirmar.
    /// </summary>
    public string? PendingConfirmRoute { get; init; }
}

/// <summary>
/// 2026-12-15 (requerimiento 9) — confirmar lo «por confirmar» de una línea: Quantity vacía = todo lo que queda; AllowBackorder = reservar lo que haya y dejar el resto en
/// backorder (sin él, un faltante responde 409); OverrideCredit = autorizar un crédito excedido (orders.credit_override).
/// </summary>
public sealed record SalesPendingConfirmRequest(decimal? Quantity = null, bool? AllowBackorder = null, bool? OverrideCredit = null);

/// <summary>2026-12-15 (requerimiento 9) — descartar lo «por confirmar» de una línea (el cliente no lo quiso): Quantity vacía = todo; Reason obligatorio (≤ 300).</summary>
public sealed record SalesPendingDiscardRequest(decimal? Quantity = null, string? Reason = null);

/// <summary>Lote 249 — una orden interna de adición de la orden: su número, su estatus (con etiqueta) y su total con el envío.</summary>
public sealed record SalesOrderAdditionRefDto(Guid PublicId, string Number, string Status, string StatusLabel, decimal Total);

/// <summary>
/// Lote 244 — una opción de vendedor para el borrador: el usuario (con nombre, sin correo), de dónde sale (PRIMARY = titular de la ruta, SUPPORT = apoyo,
/// PREFERRED = el preferido del cliente cuando no es persona de la ruta), si es el preferido del cliente y si es el propuesto.
/// </summary>
public sealed record SalesSellerOptionDto(int UserId, string Name, string Kind, bool IsPreferred, bool IsProposed);

/// <summary>
/// Lote 244 — GET /sales-orders/seller-options?client=: la ruta de venta efectiva del cliente (RouteFromRep = heredada de su representante), el vendedor
/// propuesto (ProposedKind = PREFERRED | PRIMARY | SUPPORT; NULL = «Sin vendedor») y las opciones que se pueden escoger (solo personas activas; primero las de la ruta).
/// </summary>
public sealed record SalesSellerOptionsDto(int? RouteId, string? RouteName, bool RouteFromRep, int? ProposedUserId, string? ProposedName, string? ProposedKind,
    IReadOnlyList<SalesSellerOptionDto> Options);

/// <summary>
/// Lote 222 — los datos nuevos de la orden (pedido de vendedores). DeliveryMode = la entrega efectiva (DELIVERY | PICKUP) y DeliveryModeSet = si la orden la dice (o se dedujo
/// del consignatario). Forma de pago con su etiqueta y la marca «cambió respecto al cliente». Envío: cargo, su IVU y el porqué (ShippingReason null = sin cargo configurado).
/// ClientIsProspect = el comprador sigue como prospecto (distintivo «Cliente nuevo»); AwaitingClientApproval = no se puede despachar hasta que lo aprueben.
/// La firma de quien autoriza se ve por GET /files/{SignatureFilePublicId}.
/// </summary>
public sealed record SalesOrderTermsDto(bool IsUrgent, string DeliveryMode, bool DeliveryModeSet, string? PaymentMethod, string? PaymentMethodLabel, string? PaymentTerm,
    string? PaymentTermLabel, bool PaymentChanged, decimal ShippingCharge, decimal ShippingTaxAmount, string? ShippingReason, string? ShippingReasonLabel, bool IsConsignment,
    string? AuthorizedByName, Guid? SignatureFilePublicId, string? SubmittedWithAuth, bool AwaitingClientApproval, bool ClientIsProspect, bool ClientRequiresSignature,
    // Lote 260: la forma de pago se aflojó (más flexible que la del perfil del cliente, autorizada con sales.payment.loosen) y el motivo que se escribió
    bool PaymentLoosened = false, string? PaymentChangeNote = null,
    // 2026-12-15 (requerimiento 11): el medio por el que se recibió el pedido (código del catálogo SalesOrderMedium y su etiqueta; null = no se dijo)
    string? OrderMedium = null, string? OrderMediumLabel = null);

// ---------------------------------------------------------------- Lote 58 — solicitar, disponibilidad, modificar línea

/// <summary>
/// Solicitar la orden (DRAFT → REQUESTED): valida y RESERVA en la misma transacción. AllowBackorder = reservar lo disponible y dejar el resto pendiente
/// (backorder); sin él, un faltante responde 409 y no se reserva nada. OverrideCredit = autorizar un crédito excedido (exige orders.credit_override).
/// </summary>
public sealed record SalesOrderRequestRequest(bool? AllowBackorder = null, bool? OverrideCredit = null, string? Comment = null,
    // Lote 257: autorizar una orden a un cliente que el bloqueo por vencido detiene (422 overdue_blocked; exige orders.overdue_override)
    bool? OverrideOverdue = null);

/// <summary>
/// Lote 223 — «Enviar pedido» del pedido guiado: reautenticación del vendedor y, en seguida, solicitar (lo mismo que POST /request: valida inventario y crédito y reserva).
/// AuthMethod = PASSWORD (Password del propio usuario y MfaCode si tiene MFA; la web) o BIOMETRIC (la app, después de la huella o el rostro: exige una verificación reciente
/// de la sesión). Lote 261: SESSION (sin contraseña ni código: solo con el modo WINDOW de la compañía y una verificación reciente de la sesión; si no, 403 aal2_required)
/// y, en el modo TRUSTED_NETWORK desde la red de confianza, PASSWORD sin MfaCode. Qué pedir lo dice GET /sales-orders/submit-auth (SalesSubmitAuthDto).
/// 2026-12-30: WEB (el pedido guiado de la web) no lleva ninguna confirmación: es el mismo camino que POST /request (SalesSubmitAuth.Web).
/// AllowBackorder / OverrideCredit / Comment, como en solicitar. Queda en SalesOrder.SubmittedWithAuth.
/// </summary>
public sealed record SalesOrderSubmitRequest(string? AuthMethod = null, string? Password = null, string? MfaCode = null, bool? AllowBackorder = null,
    bool? OverrideCredit = null, string? Comment = null, bool? OverrideOverdue = null);

/// <summary>
/// 2026-12-30 — firma para editar la orden de otro vendedor (POST /sales-orders/{id}/edit-signature): la contraseña de quien firma y su código MFA solo
/// si GET /sales-orders/submit-auth dice que hace falta.
/// </summary>
public sealed record SalesEditSignatureRequest(string? Password = null, string? MfaCode = null);

/// <summary>2026-12-30 — la firma quedó: hasta cuándo se puede editar esa orden sin volver a firmar.</summary>
public sealed record SalesEditSignatureDto(DateTime ExpiresAtUtc);

/// <summary>
/// Lote 261 — qué pedir para confirmar el PRÓXIMO «Enviar pedido» de esta sesión, calculado para esta petición (GET /api/v1/sales-orders/submit-auth): Mode = el modo de la
/// compañía (ALWAYS | WINDOW | TRUSTED_NETWORK); WindowMinutes = la ventana de reautenticación (Tenant.Aal2WindowMinutes); SessionVerified = la sesión tiene una verificación
/// AAL2 dentro de esa ventana (SessionVerifiedUntilUtc = hasta cuándo; null sin verificación); RequiresPassword = hay que escribir la contraseña (false solo con WINDOW y la
/// sesión verificada: se manda authMethod SESSION); RequiresMfaCode = además el código MFA (la persona lo tiene y este envío lo exigiría); TrustedNetworkSkipsMfa = TRUSTED_NETWORK
/// desde la red de confianza (la contraseña sola basta); BiometricAllowed = el servidor acepta BIOMETRIC ahora (hay verificación reciente); SessionAllowed = se acepta SESSION
/// ahora; TrustedNetworkEnabled = la red de confianza está encendida en el servidor (con false, TRUSTED_NETWORK se comporta como ALWAYS).
/// Lote 271: CompanyRequiresMfa = la compañía (Tenant.MfaRequired) o la membresía (UserTenant.MfaRequired) exigen MFA; con false, la contraseña nunca va con el código
/// (los clientes lo usan también cuando caen a la contraseña tras un SESSION rechazado).
/// </summary>
public sealed record SalesSubmitAuthDto(string Mode, int WindowMinutes, bool SessionVerified, DateTime? SessionVerifiedUntilUtc, bool RequiresPassword, bool RequiresMfaCode,
    bool TrustedNetworkSkipsMfa, bool BiometricAllowed, bool SessionAllowed, bool TrustedNetworkEnabled, bool CompanyRequiresMfa = true);

/// <summary>Una línea de la comprobación: pedido, disponible para vender y faltante.</summary>
public sealed record SalesAvailabilityLineDto(int LineNo, Guid ProductPublicId, string Sku, string ProductName, decimal Ordered, decimal Available, decimal Shortage);

/// <summary>Estado del crédito del cliente frente a esta orden (Limit vacío = sin límite).</summary>
public sealed record SalesCreditDto(decimal? Limit, decimal Exposure, decimal NewAmount, decimal? Available, bool Exceeded, string? Message);

/// <summary>
/// Lo que pasaría si se solicitara hoy: por línea pedido / disponible / faltante, y el crédito. No guarda nada. Lote 257: Overdue = el vencido del cliente frente a esta
/// orden (Decision NONE | WARN | BLOCK con su mensaje; null en la orden interna de adición).
/// </summary>
public sealed record SalesAvailabilityDto(IReadOnlyList<SalesAvailabilityLineDto> Lines, bool HasShortage, SalesCreditDto Credit, SalesOverdueDto? Overdue = null);

/// <summary>Modificar una línea de una orden solicitada: cantidad y/o precio (lo que no viene no cambia). AllowBackorder para subir más de lo disponible.</summary>
/// <remarks>
/// Lote 249: la ruta PATCH lines/{lineId} se volvió un adaptador de la «Modificación de la orden» (exige sales.modify): quién autorizó en el cliente (nombre y cargo),
/// cómo (PHONE | EMAIL | IN_PERSON | MESSAGE), cuándo (vacío = ahora) y el motivo. Sin ellos, 400 con los mensajes de la modificación.
/// </remarks>
public sealed record SalesOrderLineModifyRequest(decimal? Quantity = null, decimal? UnitPrice = null, bool? AllowBackorder = null,
    string? AuthorizedByName = null, string? AuthorizedByTitle = null, string? AuthorizationChannel = null, DateTime? AuthorizedAtUtc = null, string? Reason = null);

// ---------------------------------------------------------------- Lote 59 — backorders: ver, surtir y cerrar con faltante

/// <summary>
/// Una línea con backorder (lo pendiente de una orden solicitada). Pending = lo que falta; Available = lo vendible hoy de ese producto; Fulfillable =
/// lo que se podría reservar ahora para esta línea (el menor de los dos). DaysWaiting = días desde que se solicitó la orden.
/// </summary>
public sealed record SalesBackorderLineDto(Guid OrderPublicId, string OrderNumber, string OrderStatus, string ClientName, string WarehouseName, int LineId, int LineNo,
    Guid ProductPublicId, string Sku, string ProductName, decimal Ordered, decimal Reserved, decimal Pending, decimal Available, decimal Fulfillable, DateTime RequestedAtUtc,
    int DaysWaiting);

/// <summary>Resultado de surtir: por línea, cuánto se reservó ahora y cuánto sigue pendiente.</summary>
public sealed record SalesFulfillLineDto(Guid OrderPublicId, string OrderNumber, int LineId, string Sku, decimal Reserved, decimal StillPending);

public sealed record SalesFulfillResultDto(IReadOnlyList<SalesFulfillLineDto> Lines, decimal TotalReserved, int LinesCompleted);

// ---------------------------------------------------------------- Lote 61 — despachar contra la orden de venta

/// <summary>
/// Una línea a despachar: cuánto (hasta lo reservado). Sin BinId sale de lo que reservó el sistema; con BinId (y LotId si la posición tiene lotes) el operario tomó de otra
/// posición: la reserva se mueve a ella si hay saldo.
/// </summary>
public sealed record SalesDispatchLineRequest(int? LineId = null, decimal? Quantity = null, int? BinId = null, int? LotId = null);

/// <summary>
/// Lote 64: con Delivery (los datos de la entrega, como el empaque) el despacho y la entrega ocurren en UNA sola transacción: es lo que manda el aparato, que despacha sin
/// señal y no conoce el número de la recolección hasta que sincroniza.
/// </summary>
public sealed record SalesDispatchRequest(IReadOnlyList<SalesDispatchLineRequest>? Lines = null, string? Note = null, OrderCreateRequest? Delivery = null);

/// <summary>La recolección creada (su número EMP) y la orden como quedó.</summary>
public sealed record SalesDispatchResultDto(Guid PickBatchPublicId, string PickBatchNumber, SalesOrderDto Order);

// ---------------------------------------------------------------- Lote 62 — entrega y despachos de la orden

/// <summary>
/// Crea la entrega de un despacho de la orden de venta: la orden de transporte (como el empaque). El cliente y el consignatario se toman de la orden de venta si no se
/// mandan. Order lleva el servicio, los paquetes, el COD, etc.
/// </summary>
public sealed record SalesDeliveryRequest(Guid? PickBatchPublicId = null, OrderCreateRequest? Order = null);

/// <summary>
/// Un despacho de la orden (su recolección): Status = COLLECTED (despachado, sin entrega), PACKED (con entrega) o CANCELLED (deshecho). Lote 227: LinkedDelivery = la entrega
/// hecha por la compañía enlazada (su orden allá, estatus y entrega); en ese caso no hay orden de transporte aquí (TransportOrder* en null).
/// </summary>
public sealed record SalesDispatchInfoDto(Guid PickBatchPublicId, string Number, string Status, DateTime CollectedAtUtc, decimal Quantity, Guid? TransportOrderPublicId, string? TransportOrderNumber,
    TenantLinkDeliveryDto? LinkedDelivery = null);
