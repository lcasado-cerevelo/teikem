namespace Teikem.Infrastructure.Contracts;

// ======================================================================================================================
// Lote 266 — pedido de venta SIN CONEXIÓN en la app del vendedor (GET/POST /api/v1/sync/sales/*; módulo SALES_ORDERS; sales.create y sales.offline).
// La descarga es COMPLETA por generación (sin since): la app baja meta → clients → products → prices → stock a una generación nueva y solo al completarla
// reemplaza la anterior. Páginas de hasta 500 (SyncPage, cursor opaco). Los precios llegan ya resueltos por el servidor: el teléfono nunca calcula reglas.
// ======================================================================================================================

/// <summary>Un valor de catálogo con su etiqueta en el idioma de la persona (formas de pago y términos).</summary>
public sealed record SalesOfflineCodeLabelDto(string Code, string Label);

/// <summary>Los permisos útiles para el pedido sin conexión (la app esconde lo que no se puede): precio a mano, forma de pago más flexible, autorizar crédito y vencido.</summary>
public sealed record SalesOfflinePermissionsDto(bool CanPrice, bool CanLoosenPayment, bool CanOverrideCredit, bool CanOverrideOverdue);

/// <summary>Conteos para la barra de progreso y el aviso de espacio (DECISIÓN D16): clientes de la cartera, productos y fotos de ofertas.</summary>
public sealed record SalesOfflineCountsDto(int Clients, int Products, int OfferPhotos, bool ClientsCapped);

/// <summary>Un consignatario o localización de entrega (propio del cliente o compartido del operador): nombre y dirección para escoger a dónde se entrega.</summary>
public sealed record SyncSalesConsigneeDto(Guid PublicId, string Name, string? Code, string? Line1, string? City, string? PostalCode);

/// <summary>
/// GET /sync/sales/meta — lo que la app necesita antes de bajar lo demás: hora del servidor (GeneratedAtUtc = marca de la generación; la app la guarda y la manda en
/// cada pedido como catalogGeneratedAtUtc), antigüedad máxima de la compañía (MaxAgeHours; WarnAgeHours = cuándo avisar), si hay fotos, la política de confirmación del
/// Lote 261 (SubmitMode, SubmitWindowMinutes), las formas de pago y términos con su etiqueta, los almacenes activos (el principal marcado), los consignatarios
/// compartidos (sirven para todos los clientes), los permisos útiles, cómo se armó la cartera (PortfolioMode ROUTE | ALL) y los conteos.
/// </summary>
public sealed record SalesOfflineMetaDto(DateTime ServerTimeUtc, DateTime GeneratedAtUtc, DateOnly Today, int MaxAgeHours, int WarnAgeHours, bool PhotosEnabled,
    string SubmitMode, int SubmitWindowMinutes, IReadOnlyList<SalesOfflineCodeLabelDto> PaymentMethods, IReadOnlyList<SalesOfflineCodeLabelDto> PaymentTerms,
    IReadOnlyList<SalesStockWarehouseDto> Warehouses, IReadOnlyList<SyncSalesConsigneeDto> SharedConsignees, SalesOfflinePermissionsDto Permissions,
    string PortfolioMode, SalesOfflineCountsDto Counts, int MaxOrdersPerPush, int MaxPageSize);

/// <summary>Crédito del cliente hoy: límite (null = sin límite), en curso (órdenes de transporte y de venta abiertas) y disponible (null = sin límite).</summary>
public sealed record SyncSalesCreditDto(decimal? Limit, decimal Exposure, decimal? Available);

/// <summary>
/// Vencido del cliente hoy (Lote 257): Decision NONE | WARN | BLOCK con su mensaje, monto, días, si la foto de cobros está vieja y su fecha de corte; y la promesa de
/// pago vigente (Lote 258) con su fecha y lo que le queda.
/// </summary>
public sealed record SyncSalesOverdueDto(string Decision, decimal Overdue, int? OldestDays, string? Message, bool Stale, DateOnly? CutoffDate,
    DateOnly? PromiseValidUntil = null, decimal? PromiseRemaining = null);

/// <summary>
/// GET /sync/sales/clients — un cliente de la cartera (DECISIÓN D9): código, nombre, estatus (ACTIVE | PROSPECT | SUSPENDED, con etiqueta), término de pago, si exige
/// firma, exención de IVU (NONE | ALL | PARTIAL), cadena, dirección física, sus consignatarios de entrega (los compartidos van en meta), crédito, vencido y las formas de
/// pago del Lote 260 con la MISMA forma que SalesCatalogDto (AllowedPaymentOptions, PaymentOptions, CanLoosenPayment).
/// </summary>
public sealed record SyncSalesClientDto(int Id, Guid PublicId, string Code, string Name, string Status, string? StatusLabel, string? PaymentTerm, string? PaymentTermLabel,
    bool RequireOrderSignature, string TaxExempt, Guid? ChainPublicId, string? ChainName, SyncSalesConsigneeDto? PhysicalAddress,
    IReadOnlyList<SyncSalesConsigneeDto> Consignees, SyncSalesCreditDto Credit, SyncSalesOverdueDto Overdue,
    IReadOnlyList<SalesPaymentOptionDto> AllowedPaymentOptions, IReadOnlyList<SalesPaymentOptionDto> PaymentOptions, bool CanLoosenPayment);

/// <summary>
/// GET /sync/sales/products — un producto vendible (los mismos que SalesCatalogService.CatalogAsync: propios, activos, sin serie; más los kits de oferta que solo
/// algunos clientes pueden comprar, con SoldToAll = false) con el precio GENERAL ya resuelto (sin cliente), la oferta que lo presenta, la foto (ImagePublicId; null con
/// las fotos apagadas) y la tasa de IVU sin exención (TaxRatePct; 0 sin el módulo TAX). El precio de un cliente = su renglón de /prices o, si no tiene, este.
/// </summary>
public sealed record SyncSalesProductDto(int Id, Guid PublicId, string Sku, string Name, string? Brand, bool IsKit, bool KitAdjustable, bool IsOfferKit, bool SoldToAll,
    decimal? Price, string PriceSource, Guid? PriceListPublicId, bool IsPromotion, Guid? OfferPublicId, string? OfferName, DateOnly? OfferValidFrom, DateOnly? OfferValidTo,
    decimal? OfferPrice, decimal? SalePrice, Guid? ImagePublicId, decimal TaxRatePct, string? Barcode,
    // 2026-12-15 (requerimiento 6): si se vende solo por paquete (múltiplos de PackQty), como el catálogo en línea. 2026-12-30: es la regla del precio GENERAL ya resuelto
    // (la de un cliente = la de su renglón de /prices o, si no tiene, esta); SalePackQty = unidades del paquete de venta (null = suelto); sin regla, PackQty = las de despacho
    decimal? PackQty = null, bool SellByPack = false, decimal? SalePackQty = null,
    // 2026-12-30: el precio por paquete de la OFERTA que dio el precio general, como en el catálogo en línea: PackPrice = el total de un paquete de PackQty unidades (null = no
    // hay); PackOnly = solo por paquete
    decimal? PackPrice = null, bool PackOnly = false);

/// <summary>
/// GET /sync/sales/prices — una EXCEPCIÓN de precio de un cliente frente al precio general (lista del cliente, de su cadena, oferta solo para él…), ya resuelta por el
/// servidor con las mismas reglas del pedido. Available = false: ese producto (un kit de oferta) NO se le vende a ese cliente; Available = true con un kit que no se
/// vende a todos: solo ese cliente (o su cadena) puede comprarlo.
/// </summary>
/// <remarks>
/// 2026-12-15 (requerimiento 7): PriceAdjustable / MinPrice como en el catálogo en línea (SalesCatalogItemDto): el producto con «Permitir ajuste del vendedor» para
/// ese cliente baja SIEMPRE su renglón (aunque el precio sea igual al general), para que la app sepa el mínimo sin conexión.
/// 2026-12-30: PackQty / SellByPack / SalePackQty = la regla de paquete de ESE precio para ese cliente, con el mismo significado que en SyncSalesProductDto (y la reemplazan);
/// un producto cuya regla difiere de la general baja su renglón aunque el precio sea el mismo. Una app anterior los ignora y usa la del producto: si no coincide, el servidor
/// lo rechaza al sincronizar con el mensaje de múltiplos.
/// PackPrice / PackOnly = el precio por paquete de la oferta que le ganó a ESE cliente (null / false = no hay; reemplazan a los del producto). El teléfono calcula el mismo
/// descuento que el servidor: paquetes completos × PackPrice + sueltas × Price.
/// </remarks>
public sealed record SyncSalesPriceDto(Guid ClientPublicId, Guid ProductPublicId, bool Available, decimal? Price, string PriceSource, Guid? PriceListPublicId,
    bool IsPromotion, Guid? OfferPublicId, string? OfferName, DateOnly? OfferValidFrom, DateOnly? OfferValidTo, decimal? OfferPrice,
    bool PriceAdjustable = false, decimal? MinPrice = null, decimal? PackQty = null, bool SellByPack = false, decimal? SalePackQty = null,
    decimal? PackPrice = null, bool PackOnly = false);

/// <summary>La confirmación del vendedor para SUBMIT (Lote 261): authMethod PASSWORD | BIOMETRIC | SESSION, la contraseña y el código MFA si hacen falta. Nunca se guarda.</summary>
public sealed record SalesOfflineAuthRequest(string? AuthMethod = null, string? Password = null, string? MfaCode = null);

/// <summary>Una línea del pedido: producto, cantidad, precio a mano (solo con sales.price) y el precio que el teléfono mostró (para comparar, DECISIÓN D5).</summary>
/// <remarks>2026-12-15 (requerimiento 9): PendingQuantity = cuánto de Quantity quedó «por confirmar» en el teléfono («Confirmar parcial»; vacío = la línea va completa).
/// 2026-12-30: ExpectedPackQty / ExpectedPackPrice = el paquete de la oferta con que el teléfono calculó el descuento (los del catálogo descargado). Con ExpectedUnitPrice, el
/// servidor compara el NETO de la línea: si el paquete de la oferta cambió o terminó, avisa igual que con un precio. Una app anterior no los manda y no se comparan.</remarks>
public sealed record SalesOfflineLineRequest(Guid? ProductPublicId = null, decimal? Quantity = null, decimal? UnitPrice = null, decimal? ExpectedUnitPrice = null,
    decimal? PendingQuantity = null, decimal? ExpectedPackQty = null, decimal? ExpectedPackPrice = null);

/// <summary>«Pedir autorización al sincronizar» (DECISIÓN D8): si el cliente está bloqueado por vencido, el servidor crea la solicitud con esta nota.</summary>
public sealed record SalesOfflineAuthorizationRequest(string? Note = null);

/// <summary>
/// Un pedido tomado en el teléfono. ClientOrderKey = su UUID (obligatorio, único en el envío); Revision ≥ 1 (sube con cada edición); CapturedAtUtc = cuándo se tomó;
/// CatalogGeneratedAtUtc = la generación de la descarga con la que se tomó; ServerUpdatedAtUtc = la hora de la orden que el teléfono vio la última vez (para saber si se
/// modificó en la oficina, DECISIÓN D12). Los campos del pedido son los del borrador (cliente, almacén, urgente, notas, forma de pago, consignación, entrega,
/// consignatario, fecha requerida, quien autoriza y su firma en PNG/JPG base64). AllowBackorder / OverrideCredit / OverrideOverdue como al solicitar; AcceptNewPrices =
/// aceptar los precios que subieron; Discard = descartar el pedido (si ya se subió, se cancela el borrador); LocalConfirmation = BIOMETRIC | NONE (lo que pidió el
/// teléfono al guardarlo; queda en la bitácora).
/// </summary>
public sealed record SalesOfflineOrderRequest(Guid? ClientOrderKey = null, int? Revision = null, DateTime? CapturedAtUtc = null, DateTime? CatalogGeneratedAtUtc = null,
    DateTime? ServerUpdatedAtUtc = null, Guid? ClientPublicId = null, Guid? WarehousePublicId = null, bool? IsUrgent = null, string? Notes = null, string? PaymentMethod = null,
    string? PaymentTerm = null, string? PaymentChangeNote = null, bool? IsConsignment = null, string? DeliveryMode = null, Guid? ConsigneePublicId = null,
    DateOnly? RequiredDate = null, string? AuthorizedByName = null, string? SignaturePngBase64 = null, IReadOnlyList<SalesOfflineLineRequest>? Lines = null,
    decimal? ExpectedTotal = null, bool? AllowBackorder = null, bool? OverrideCredit = null, bool? OverrideOverdue = null, bool? AcceptNewPrices = null,
    SalesOfflineAuthorizationRequest? RequestAuthorization = null, bool? Discard = null, string? LocalConfirmation = null,
    // 2026-12-15 (requerimiento 11): por qué medio se recibió el pedido (IN_PERSON, PHONE, MESSAGE, EMAIL, OTHER; vacío = sin medio)
    string? OrderMedium = null,
    // 2026-12-15 (requerimiento 12): la visita (PublicId) en que se tomó, si el teléfono la conoce; solo al crear la orden
    Guid? FieldVisitId = null,
    // 2026-12-30: la firma del teléfono registrado; con SUBMIT, el pedido se solicita sin otra confirmación (en CHECK se ignora)
    SalesOfflineDeviceSignature? DeviceSignature = null);

/// <summary>
/// 2026-12-30 — la firma del pedido con la llave del teléfono (SalesDeviceKeyRules.Canonical dice qué se firma): DeviceId = el del registro; SignedAtUtc = el instante, con el
/// formato exacto de <c>new Date().toISOString()</c> y el mismo texto que va en la cadena; Signature = ECDSA P-256 con SHA-256 en IEEE P1363 (r || s, 64 bytes), base64. No caduca.
/// </summary>
public sealed record SalesOfflineDeviceSignature(string? DeviceId = null, string? SignedAtUtc = null, string? Signature = null);

/// <summary>
/// POST /sales-orders/device-keys — registrar este teléfono: la contraseña de la persona (y su código MFA si hace falta), el identificador y el nombre del teléfono, su llave
/// pública (ECDSA P-256, SPKI en base64) y cómo la protege (BIOMETRIC | PIN; informativo).
/// </summary>
public sealed record SalesDeviceKeyRequest(string? Password = null, string? MfaCode = null, string? DeviceId = null, string? DeviceName = null, string? PublicKey = null,
    string? Protection = null);

/// <summary>Un teléfono registrado y activo.</summary>
public sealed record SalesDeviceKeyDto(Guid PublicId, string DeviceId, string DeviceName, string Protection, DateTime CreatedAtUtc);

/// <summary>POST /sync/sales/orders — Mode CHECK | SUBMIT, la confirmación (solo SUBMIT; no hace falta para los pedidos con deviceSignature) y de 1 a 20 pedidos (se procesan en orden de captura, cada uno aislado).</summary>
public sealed record SalesOfflinePushRequest(string? Mode = null, SalesOfflineAuthRequest? Auth = null, IReadOnlyList<SalesOfflineOrderRequest>? Orders = null);

/// <summary>La orden en el servidor como quedó: número, estatus, total con envío, backorder, prospecto por aprobar, el vencido (WARN o BLOCK autorizado) y la hora de su última actualización.</summary>
public sealed record SalesOfflineOrderStateDto(Guid PublicId, string Number, string Status, string StatusLabel, decimal Total, bool HasBackorder, bool AwaitingClientApproval,
    bool AwaitingAuthorization, SalesOverdueDto? Overdue, DateTime? UpdatedAtUtc);

/// <summary>
/// Un motivo del pedido: Code (insufficient_stock, credit_exceeded, overdue_blocked, price_changed, product_unavailable, client_inactive, client_suspended,
/// payment_not_allowed, signature_required, order_locked, edited_elsewhere, order_cancelled, key_conflict, validation, device_signature_invalid, device_key_revoked,
/// device_key_not_registered, confirmation_required…), el mensaje exacto en el idioma de la persona,
/// el campo, la línea y el producto si aplican, las cantidades (faltante), los precios (cambio de precio) y las acciones que ofrece la app.
/// </summary>
public sealed record SalesOfflineProblemDto(string Code, string Message, string? Field = null, int? LineNo = null, Guid? ProductPublicId = null, decimal? Ordered = null,
    decimal? Available = null, decimal? OldPrice = null, decimal? NewPrice = null, IReadOnlyList<string>? Actions = null);

/// <summary>Lo que pasó con un pedido: Outcome (ACCEPTED | AWAITING_AUTHORIZATION | CHECKED | NEEDS_ATTENTION | CANCELLED | DISCARDED), la orden y los motivos.</summary>
public sealed record SalesOfflineOrderResultDto(Guid ClientOrderKey, int Revision, string Outcome, SalesOfflineOrderStateDto? Order, IReadOnlyList<SalesOfflineProblemDto> Problems);

/// <summary>Respuesta de POST /sync/sales/orders (200): la hora del servidor y un resultado por pedido, en el orden en que llegaron.</summary>
public sealed record SalesOfflinePushResultDto(DateTime ServerTimeUtc, IReadOnlyList<SalesOfflineOrderResultDto> Results);
