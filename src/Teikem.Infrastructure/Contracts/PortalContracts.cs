namespace Teikem.Infrastructure.Contracts;

// Lote 101 — contratos del portal del cliente. Son DTOs propios y mínimos: nunca se reutilizan los de la operación interna (llevan precios, notas internas, rutas y choferes).

public sealed record PortalClientDto(Guid ClientPublicId, string Name, string TenantName, bool IsCurrent);

/// <summary>La cuenta que entró al portal: quién es, con qué cliente está trabajando y a qué otros clientes tiene acceso.</summary>
/// <remarks>PreferredLang (mensajes bilingües F2): el idioma guardado de la persona («es»/«en»; desde 2026-12-02 siempre viene: nadie se queda sin idioma).</remarks>
public sealed record PortalMeDto(string? FullName, string? Email, bool MfaEnabled, PortalClientDto CurrentClient, IReadOnlyList<PortalClientDto> Clients, PortalCapabilitiesDto? Capabilities = null, string? PreferredLang = null);

public sealed record PortalOrderListItemDto(
    Guid PublicId,
    string WaybillNumber,
    string OrderNumber,
    string ClientInvoiceNumber,
    string ConsigneeName,
    string ConsigneeCity,
    string? ConsigneeState,
    string ServiceTypeLabel,
    int TotalPieces,
    decimal? CodAmount,
    string Status,
    string StatusLabel,
    DateTime CreatedAtUtc,
    PortalProgressDto? Progress = null);

/// <summary>
/// El avance de la orden para la barra de progreso: etapa actual (Step) de Total (las etapas son los estatus del camino normal de la compañía), estado (IN_PROGRESS, COMPLETED, ALERT = detenida, CANCELLED) y el estatus actual
/// con su texto, más cuántos intentos fallidos lleva (0 = ninguno; una orden asignada con intentos ya salió a la calle y volvió). En la ficha, StepLabels trae el texto de cada etapa.
/// </summary>
public sealed record PortalProgressDto(int Step, int Total, string State, string StatusCode, string StatusLabel, int FailedAttempts = 0);

public sealed record PortalOrderStopDto(string? Name, string Line1, string? Line2, string City, string? State, string? PostalCode);

public sealed record PortalOrderPackageDto(string Description, int Pieces, decimal? WeightKg);

/// <summary>Un cambio de estatus de la orden (la línea de tiempo del cliente). Sin comentarios ni quién lo hizo: eso es interno.</summary>
public sealed record PortalOrderEventDto(string Status, string StatusLabel, DateTime AtUtc);

public sealed record PortalOrderDto(
    Guid PublicId,
    string WaybillNumber,
    string OrderNumber,
    string ClientInvoiceNumber,
    string ServiceTypeLabel,
    string Status,
    string StatusLabel,
    int TotalPieces,
    decimal? TotalWeightKg,
    decimal? CodAmount,
    string? CodStatusLabel,
    DateTime? RequestedDate,
    DateTime? PromisedDate,
    DateTime CreatedAtUtc,
    PortalOrderStopDto? Pickup,
    PortalOrderStopDto Delivery,
    IReadOnlyList<PortalOrderPackageDto> Packages,
    IReadOnlyList<PortalOrderEventDto> Timeline,
    PortalProgressDto? Progress = null,
    IReadOnlyList<string>? StepLabels = null,
    PortalDeliveryProofDto? DeliveryProof = null,
    // Lote 126: cuándo se procesó la factura del cliente de esta orden (hoja de COD cuadrada o cotejo); NULL = todavía no
    DateTime? InvoiceProcessedAtUtc = null);

/// <summary>
/// Lote 119 — el comprobante de entrega que ve el cliente: quién recibió y cuándo, si lo registró el personal de la compañía (sin nombre del usuario) y si el consignatario firmó, y la ubicación si se encontró. Sin notas internas.
/// </summary>
public sealed record PortalDeliveryProofDto(DateTime DeliveredAtUtc, string RecipientName, bool RegisteredByStaff, bool SignedByRecipient, double? Latitude, double? Longitude);

/// <summary>Cuántas órdenes del cliente hay en cada estatus (para el inicio del portal).</summary>
public sealed record PortalStatusCountDto(string Status, string StatusLabel, int Count);

/// <summary>Inicio del portal: total de órdenes, cuántas hay por estatus y las más recientes.</summary>
public sealed record PortalSummaryDto(int TotalOrders, IReadOnlyList<PortalStatusCountDto> ByStatus, IReadOnlyList<PortalOrderListItemDto> RecentOrders);

/// <summary>Un aviso de la bandeja del portal: el resumen que la compañía configuró mandar a este cliente (canal «bandeja del portal»).</summary>
public sealed record PortalNotificationDto(Guid PublicId, string Kind, string Subject, string BodyText, DateTime CreatedAtUtc);


// ---------------------------------------------------------------- Lote 105: entrada de órdenes del cliente

/// <summary>
/// Un lugar del cliente para escoger en el formulario (consignatario o punto de recogida): sin zonas. Lote 213: <c>Code</c> = el número del consignatario en el directorio del cliente y <c>Phone</c> = su teléfono principal (móvil,
/// teléfono o WhatsApp; el principal primero), tal cual con su prefijo de país si lo tiene.
/// </summary>
public sealed record PortalPlaceDto(Guid PublicId, string Name, string Line1, string? Line2, string City, string? State, string? PostalCode, string? Code = null, string? Phone = null);

/// <summary>Un valor de catálogo que el portal ofrece (tipo de servicio o de paquete): el código para mandarlo y la etiqueta en el idioma de la sesión (con el nombre que le puso la compañía).</summary>
public sealed record PortalCatalogItemDto(string Code, string Label);

/// <summary>
/// Lo que el formulario de «Nuevo envío» necesita: si esta persona puede crear, los consignatarios y puntos de recogida del cliente y, desde el Lote 213 (los mismos campos que la entrada del personal), los tipos de servicio y de
/// paquete habilitados en la compañía, los predeterminados (del cliente o, si no tiene, de la compañía) y si el cliente teclea sus números de factura (<c>ClientTypesInvoiceNumber</c>) y de orden (<c>ClientAssignsOrderNumber</c>).
/// Sin permiso para crear, las listas vienen vacías.
/// </summary>
public sealed record PortalOrderFormDto(
    bool CanCreate,
    IReadOnlyList<PortalPlaceDto> Consignees,
    IReadOnlyList<PortalPlaceDto> Pickups,
    int MaxPackages,
    bool ClientTypesInvoiceNumber = false,
    bool ClientAssignsOrderNumber = false,
    IReadOnlyList<PortalCatalogItemDto>? ServiceTypes = null,
    IReadOnlyList<PortalCatalogItemDto>? PackageTypes = null,
    string? DefaultServiceType = null,
    string? DefaultPackageType = null);

public sealed record PortalNewConsigneeRequest(string? Name, string? Line1, string? Line2, string? City, string? State, string? PostalCode);

/// <summary>Consignatario nuevo desde el portal (2026-10-23): se guarda al momento, sin esperar a la orden. Nombre, dirección y pueblo son obligatorios; el teléfono es opcional. Si ya existe uno con el mismo nombre y dirección se devuelve ese.</summary>
public sealed record PortalConsigneeCreateRequest(string? Name, string? Line1, string? Line2, string? City, string? State, string? PostalCode, string? Phone = null);

/// <summary>Un paquete del envío. <c>PackageType</c> = código del tipo de paquete (Lote 213); vacío = el predeterminado de la compañía.</summary>
public sealed record PortalPackageRequest(string? Description, int Pieces = 1, decimal? WeightKg = null, string? PackageType = null);

/// <summary>
/// Nueva orden desde el portal. Exactamente uno de ConsigneePublicId / NewConsignee. Sin precios, prioridad ni entrega especial (lo cotiza la compañía). Lote 213: tipo de servicio (código; vacío = el predeterminado de la compañía),
/// número de orden (solo si el cliente asigna los suyos; si no, 400) y fecha límite (<c>PromisedDate</c>, no antes de la fecha lista).
/// </summary>
public sealed record PortalOrderCreateRequest(
    Guid? ConsigneePublicId,
    PortalNewConsigneeRequest? NewConsignee,
    Guid? PickupPublicId,
    IList<PortalPackageRequest>? Packages,
    decimal? CodAmount,
    string? ClientInvoiceNumber,
    DateTime? RequestedDate,
    string? Notes,
    string? ServiceType = null,
    string? OrderNumber = null,
    DateTime? PromisedDate = null);

public sealed record PortalOrderCreatedDto(Guid PublicId, string WaybillNumber, string OrderNumber, string Status, string StatusLabel, string? ClientInvoiceNumber = null);

// Lote 119 (P10) — facturas del cliente en su portal (solo lectura).

/// <summary>Una factura en la lista del portal: número, estatus, fechas, moneda y lo que va pagado y lo que se debe. Sin borradores.</summary>
public sealed record PortalInvoiceListItemDto(Guid PublicId, string Number, string Status, string StatusLabel, DateOnly? IssueDate, DateOnly? DueDate, string Currency, decimal Total, decimal Paid, decimal Balance);

/// <remarks>2026-12-30 (precio por paquete de una oferta): LineAmount = Quantity × UnitAmount, DiscountAmount = el descuento por paquete y LineSubtotal = el neto (LineAmount − DiscountAmount).</remarks>
public sealed record PortalInvoiceLineDto(string Description, decimal Quantity, decimal UnitAmount, decimal LineSubtotal, decimal TaxAmount, string? OrderNumber, decimal LineAmount = 0m,
    decimal DiscountAmount = 0m);

public sealed record PortalInvoicePaymentDto(DateOnly Date, decimal Amount, string MethodLabel, string? Reference);

/// <summary>La factura con sus líneas y los pagos recibidos (sin los anulados). Nunca trae notas internas ni el detalle de un ajuste de la oficina.</summary>
public sealed record PortalInvoiceDto(Guid PublicId, string Number, string Status, string StatusLabel, DateOnly? IssueDate, DateOnly? DueDate, string Currency, decimal Subtotal, decimal TaxAmount, decimal Total,
    decimal Paid, decimal Credited, decimal Balance, IReadOnlyList<PortalInvoiceLineDto> Lines, IReadOnlyList<PortalInvoicePaymentDto> Payments,
    decimal DiscountAmount = 0m);

// Lote 119 (P10) — preferencias de aviso de la persona del portal.

/// <summary>
/// Un aviso con lo que la compañía tiene encendido para este cliente (<c>EmailAvailable</c>, <c>AppAvailable</c>: el techo, no se cambia aquí) y lo que la persona quiere recibir (<c>EmailEnabled</c>, <c>AppEnabled</c>; por omisión sí).
/// </summary>
public sealed record PortalNoticePrefDto(string Kind, bool EmailAvailable, bool AppAvailable, bool EmailEnabled, bool AppEnabled);

/// <summary>Los cinco avisos con la configuración de la persona. <c>EmailConfigured</c>: el servidor puede mandar correo.</summary>
public sealed record PortalNoticePrefsDto(IReadOnlyList<PortalNoticePrefDto> Prefs, bool EmailConfigured);

/// <summary>Lo que la persona quiere recibir de cada aviso; solo cuentan <c>Kind</c>, <c>EmailEnabled</c> y <c>AppEnabled</c>. Un aviso que no venga no cambia.</summary>
public sealed record PortalNoticePrefsRequest(IList<PortalNoticePrefDto>? Prefs);

// Lote 120 (P10) — perfil de la persona, datos de su empresa e indicadores del cliente.

/// <summary>Los datos de la empresa (el cliente) que la persona ve en su portal: solo lectura; los cambia la compañía.</summary>
public sealed record PortalCompanyDto(string Name, string Code, string? LegalName, string? TaxId, string? Line1, string? Line2, string? City, string? State, string? PostalCode);

/// <summary>Mi perfil: quién soy (nombre, correo —con el que entro— y rol) y los datos de mi empresa.</summary>
public sealed record PortalProfileDto(string? FullName, string? Email, string? RoleCode, string? RoleLabel, PortalCompanyDto Company);

/// <summary>Cambiar mi nombre (lo único que la persona cambia sola: el correo es con el que entra y la contraseña tiene su propio cambio).</summary>
public sealed record PortalProfileRequest(string? FullName);

/// <summary>
/// Indicadores del cliente de los últimos <c>Days</c> días (7, 30 o 90; 0 = hoy, desde la medianoche de la compañía): órdenes creadas y entregadas, entregas a tiempo (entregadas hasta su fecha prometida; solo cuenta las que tenían fecha), horas promedio de la creación a la
/// entrega, intentos fallidos, lo que hay en curso ahora y, si la compañía tiene esos módulos, el saldo de facturas, las vencidas y el dinero cobrado por sus entregas que todavía no se le remite. Un número que no aplica viene nulo.
/// </summary>
public sealed record PortalIndicatorsDto(int Days, int Created, int Delivered, int DeliveredWithPromise, int OnTime, double? OnTimePct, double? AvgDeliveryHours, int OpenNow, int InTransitNow, int FailedAttempts,
    decimal? InvoiceBalance, int? OverdueInvoices, decimal? CodToRemit);
