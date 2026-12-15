namespace Teikem.Infrastructure.Contracts;

// Lote 258 — autorización de ventas a clientes con facturas vencidas (módulo SALES_ORDERS). Pedir y retirar la autorización de una orden en borrador (sales.create), la
// cola «Pendientes de autorización» y su detalle (orders.overdue_override; el vendedor ve las suyas con sales.create), autorizar (la orden se solicita sola) y rechazar
// (orders.overdue_override), promesas de pago por cliente (orders.overdue_override; verlas también con sales.analysis.view) y el tope de autorización de cada persona
// (admin.users). Montos con dos decimales; fechas «AAAA-MM-DD» en días de la compañía. Estados en Teikem.Domain.Sales.SalesAuthCodes.

// ---------------------------------------------------------------- pedir, autorizar, rechazar

/// <summary>Pedir autorización: nota opcional para quien autoriza (p. ej. «el cliente paga el viernes»; hasta 500 caracteres).</summary>
public sealed record SalesAuthRequestCreateRequest(string? Note = null);

/// <summary>
/// La promesa de pago: hasta qué fecha (inclusive; hoy o después, hasta 365 días) y hasta qué monto (OBLIGATORIO, mayor que 0) se autoriza al cliente; nota opcional.
/// </summary>
public sealed record ClientOverdueAuthorizationCreateRequest(DateOnly? ValidUntil = null, decimal? MaxAmount = null, string? Note = null);

/// <summary>
/// Autorizar la solicitud: nota opcional (queda en el historial de la orden); GrantClient = «Autorizar también a este cliente hasta [fecha] / hasta [monto]» (crea la
/// promesa de pago; su monto se compara con el tope de quien autoriza); AllowBackorder y OverrideCredit como al solicitar la orden (faltante 409 / crédito 422).
/// </summary>
public sealed record SalesAuthApproveRequest(string? Note = null, ClientOverdueAuthorizationCreateRequest? GrantClient = null, bool? AllowBackorder = null,
    bool? OverrideCredit = null);

/// <summary>Rechazar (el motivo es obligatorio: lo recibe el vendedor) o retirar (nota opcional).</summary>
public sealed record SalesAuthDecisionRequest(string? Note = null);

// ---------------------------------------------------------------- la cola y el detalle

/// <summary>
/// Una solicitud de autorización: la orden, el cliente, la foto al pedirla (total de la orden, vencido, días de la factura más vieja), la nota del vendedor, quién y
/// cuándo la pidió, cuándo caduca y, si ya se resolvió, quién, cuándo y la nota. ClientAuthorizationPublicId = la promesa de pago creada al autorizarla. Para quien
/// pregunta: IsMine (la pidió él), CanAuthorize (tiene orders.overdue_override y el total no pasa de su tope), RequiresHigherLimit («Requiere un tope mayor») y
/// CanWithdraw (pendiente y es suya o autoriza).
/// </summary>
public sealed record SalesAuthRequestListItemDto(Guid PublicId, string Kind, string Status, Guid OrderPublicId, string OrderNumber, string OrderStatus,
    Guid ClientPublicId, string ClientCode, string ClientName, decimal OrderTotal, decimal OverdueAmount, int? OldestDaysOverdue, string? RequestNote,
    int RequestedByUserId, string? RequestedByName, DateTime RequestedAtUtc, DateTime ExpiresAtUtc, int? DecidedByUserId, string? DecidedByName, DateTime? DecidedAtUtc,
    string? DecisionNote, Guid? ClientAuthorizationPublicId, bool IsMine, bool CanAuthorize, bool RequiresHigherLimit, bool CanWithdraw,
    // 2026-12-15 (Kind = PAYMENT_TERM): la forma y el término pedidos (códigos y etiqueta «Crédito (30 días)») y el término del perfil del cliente al pedirla
    string? PaymentMethod = null, string? PaymentTerm = null, string? RequestedPaymentLabel = null, string? ClientPaymentTerm = null, string? ClientPaymentLabel = null);

/// <summary>
/// La cola paginada (pendientes primero, la más reciente primero). MyLimit = el tope de autorización del usuario conectado (ausente = sin tope); CanAuthorize = tiene
/// orders.overdue_override.
/// </summary>
public sealed record SalesAuthQueueDto(IReadOnlyList<SalesAuthRequestListItemDto> Items, int Total, int Skip, int Take, decimal? MyLimit, bool CanAuthorize)
{
    /// <summary>2026-12-15: tiene orders.overdue_override (autoriza el vencido).</summary>
    public bool CanAuthorizeOverdue { get; init; }

    /// <summary>2026-12-15: tiene sales.payment.approve (aprueba los cambios de término de pago).</summary>
    public bool CanApprovePaymentTerm { get; init; }
}

/// <summary>
/// El detalle de una solicitud: la solicitud, las cuentas por cobrar del cliente (las del Lote 257: vencido por antigüedad, facturas con saldo, créditos, bloqueo),
/// su límite de crédito (ausente = sin límite), el total de la orden hoy, la promesa de pago vigente del cliente y el tope del usuario conectado.
/// </summary>
public sealed record SalesAuthRequestDto(SalesAuthRequestListItemDto Request, ClientReceivableDto Receivable, decimal? CreditLimit, decimal CurrentOrderTotal,
    ClientOverdueAuthorizationDto? ActiveAuthorization, decimal? MyLimit);

/// <summary>Resultado de autorizar: la solicitud (APPROVED), la orden ya solicitada (o, en un cambio de término de pago, la orden como queda) y la promesa de pago creada (si se pidió).</summary>
public sealed record SalesAuthApproveResultDto(SalesAuthRequestListItemDto Request, SalesOrderDto Order, ClientOverdueAuthorizationDto? Authorization);

/// <summary>
/// Lote 258 — la autorización de la orden en su detalle (SalesOrderDto.Authorization): la solicitud más reciente de la orden (cualquier estado; con REJECTED el vendedor
/// ve el motivo en DecisionNote).
/// </summary>
public sealed record SalesOrderAuthStateDto(Guid PublicId, string Status, DateTime RequestedAtUtc, DateTime ExpiresAtUtc, int RequestedByUserId, string? RequestedByName,
    string? RequestNote, decimal OrderTotal, DateTime? DecidedAtUtc, string? DecidedByName, string? DecisionNote,
    // 2026-12-15: la clase (OVERDUE | PAYMENT_TERM) y, en la del término de pago, la forma pedida (códigos y etiqueta) y la del perfil del cliente
    string Kind = Teikem.Domain.Sales.SalesAuthCodes.KindOverdue, string? PaymentMethod = null, string? PaymentTerm = null, string? RequestedPaymentLabel = null,
    string? ClientPaymentLabel = null);

// ---------------------------------------------------------------- promesas de pago

/// <summary>
/// Una promesa de pago: hasta qué fecha y monto, lo usado y lo que queda, Status ACTIVE | EXPIRED | REVOKED, IsCurrent (vigente hoy), la nota, quién y cuándo la dio
/// y, si se revocó o reemplazó, quién, cuándo y por qué.
/// </summary>
public sealed record ClientOverdueAuthorizationDto(Guid PublicId, Guid ClientPublicId, string ClientName, DateOnly ValidUntil, decimal MaxAmount, decimal UsedAmount,
    decimal Remaining, string Status, bool IsCurrent, string? Note, int GrantedByUserId, string? GrantedByName, DateTime GrantedAtUtc, DateTime? RevokedAtUtc,
    int? RevokedByUserId, string? RevokedByName, string? RevokeNote);

/// <summary>Las promesas de pago del cliente: la vigente (si hay), todas (la más reciente primero), el tope del usuario conectado y si puede dar una (orders.overdue_override).</summary>
public sealed record ClientOverdueAuthorizationsDto(ClientOverdueAuthorizationDto? Current, IReadOnlyList<ClientOverdueAuthorizationDto> Items, decimal? MyLimit,
    bool CanGrant);

// ---------------------------------------------------------------- tope de autorización de una persona

/// <summary>El tope de autorización de una persona: HasLimit = tiene tope (sin tope = sin límite); MaxAmount; quién lo cambió por última vez y cuándo.</summary>
public sealed record UserOverdueAuthLimitDto(int UserId, bool HasLimit, decimal? MaxAmount, int? UpdatedByUserId, string? UpdatedByName, DateTime? UpdatedAtUtc);

/// <summary>Poner o cambiar el tope (mayor que 0, hasta 100,000,000, con dos decimales). Quitarlo = DELETE.</summary>
public sealed record UserOverdueAuthLimitRequest(decimal? MaxAmount = null);
