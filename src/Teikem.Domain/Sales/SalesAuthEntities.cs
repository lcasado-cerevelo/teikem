using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>
/// Lote 258 — constantes de la «Autorización de ventas a clientes con facturas vencidas»: tipo y estados de una solicitud de autorización y estados de una promesa de
/// pago. El EntityType SALES_AUTH se siembra en la sección «2026-12-08 — Lote 258» de logistica-db-update.sql.
/// </summary>
public static class SalesAuthCodes
{
    /// <summary>EntityType de las solicitudes, las promesas de pago y los topes de autorización (bitácora de auditoría).</summary>
    public const string EntityType = "SALES_AUTH";

    /// <summary>El cliente tiene facturas vencidas y el bloqueo del Lote 257 lo detiene: la orden sigue en borrador hasta que se autorice.</summary>
    public const string KindOverdue = "OVERDUE";
    /// <summary>
    /// 2026-12-15 (requerimiento 2 del plan de ventas y rutas): el vendedor, con sales.payment.loosen, escogió un término de pago DISTINTO del perfil del cliente y
    /// sometió la orden. La orden queda solicitada (reserva) pero no se despacha ni se factura hasta que alguien con sales.payment.approve lo apruebe.
    /// </summary>
    public const string KindPaymentTerm = "PAYMENT_TERM";
    public static readonly string[] Kinds = { KindOverdue, KindPaymentTerm };

    // estados de la solicitud (SalesOrderAuthRequest.Status; CHECK en el SQL)
    /// <summary>Esperando a quien autoriza: la orden sigue en borrador, bloqueada para editar y sin reservar.</summary>
    public const string Pending = "PENDING";
    /// <summary>Autorizada: la orden se solicitó en la misma operación.</summary>
    public const string Approved = "APPROVED";
    /// <summary>Rechazada (con motivo): la orden vuelve a ser editable.</summary>
    public const string Rejected = "REJECTED";
    /// <summary>Caducó sin respuesta (Tenant.AuthRequestExpiryHours): la orden vuelve a ser editable.</summary>
    public const string Expired = "EXPIRED";
    /// <summary>La retiró el vendedor (o se canceló la orden): la orden vuelve a ser editable.</summary>
    public const string Withdrawn = "WITHDRAWN";
    public static readonly string[] Statuses = { Pending, Approved, Rejected, Expired, Withdrawn };

    // estado calculado de una promesa de pago (ClientOverdueAuthorization)
    /// <summary>Vigente: no revocada y su fecha «hasta» es hoy o después.</summary>
    public const string PromiseActive = "ACTIVE";
    /// <summary>Pasó su fecha «hasta» sin revocarse.</summary>
    public const string PromiseExpired = "EXPIRED";
    /// <summary>Revocada a mano o reemplazada por otra promesa del mismo cliente.</summary>
    public const string PromiseRevoked = "REVOKED";
}

/// <summary>
/// Lote 258 — solicitud de autorización de una orden de venta en borrador cuyo cliente está bloqueado por vencido (Lote 257). Una sola PENDING por orden
/// (UX_SalesOrderAuthRequest_Pending). Guarda la foto al pedirla (vencido, días de la factura más vieja y total de la orden), cuándo caduca, quién decidió, cuándo y
/// la nota, y la promesa de pago que se creó al autorizarla (si se pidió). Nunca DELETE.
/// </summary>
[AuditEntity(SalesAuthCodes.EntityType)]
public class SalesOrderAuthRequest : ITenantScoped
{
    public int SalesOrderAuthRequestId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int SalesOrderId { get; set; }
    public int ClientId { get; set; }
    public string Kind { get; set; } = SalesAuthCodes.KindOverdue;
    public string Status { get; set; } = SalesAuthCodes.Pending;
    public int RequestedBy { get; set; }
    public DateTime RequestedAtUtc { get; set; }
    public string? RequestNote { get; set; }
    public decimal OverdueAmount { get; set; }
    public int? OldestDaysOverdue { get; set; }
    public decimal OrderTotal { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
    public int? DecidedBy { get; set; }
    public DateTime? DecidedAtUtc { get; set; }
    public string? DecisionNote { get; set; }
    public int? ClientAuthorizationId { get; set; }
    /// <summary>2026-12-15 (PAYMENT_TERM): la forma de pago pedida (SalesPaymentMethod) y, con crédito, su término (PaymentTerm). NULL en las de vencido.</summary>
    public int? PaymentMethodLookupId { get; set; }
    public int? PaymentTermLookupId { get; set; }
    /// <summary>2026-12-15 (PAYMENT_TERM): el término de pago del perfil del cliente al pedirla (foto; NULL = el cliente no tenía término).</summary>
    public int? ClientPaymentTermLookupId { get; set; }
}

/// <summary>
/// Lote 258 — promesa de pago: quien tiene orders.overdue_override autoriza a un cliente bloqueado por vencido a comprar hasta una fecha (ValidUntil, inclusive) y hasta
/// un monto (MaxAmount, obligatorio). Mientras esté vigente (no revocada y ValidUntil ≥ hoy) el bloqueo no aplica a ese cliente si lo usado + el total de la orden no
/// pasa del monto; cada orden que pasa gracias a ella suma su total a UsedAmount. Una sola vigente por cliente (UX_ClientOverdueAuthorization_Open): crear otra cierra la
/// anterior. Nunca DELETE.
/// </summary>
[AuditEntity(SalesAuthCodes.EntityType)]
public class ClientOverdueAuthorization : ITenantScoped, ISoftDeletable
{
    public int ClientOverdueAuthorizationId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int ClientId { get; set; }
    public DateOnly ValidUntil { get; set; }
    public decimal MaxAmount { get; set; }
    /// <summary>Lo que ya consumieron las órdenes (se suma al solicitar, con un UPDATE atómico; la orden lleva el comentario en su historial).</summary>
    [NotAudited] public decimal UsedAmount { get; set; }
    public string? Note { get; set; }
    public int GrantedBy { get; set; }
    public DateTime GrantedAtUtc { get; set; }
    public DateTime? RevokedAtUtc { get; set; }
    public int? RevokedBy { get; set; }
    public string? RevokeNote { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>
/// Lote 258 — tope de autorización de una persona con orders.overdue_override: lo más que puede autorizar de una vez (el total de UNA orden o el monto de UNA promesa;
/// no es un acumulado). Una fila por persona y compañía (UX_UserOverdueAuthLimit_User); sin fila activa = sin tope. Lo pone quien tiene admin.users.
/// </summary>
[AuditEntity(SalesAuthCodes.EntityType)]
public class UserOverdueAuthLimit : ITenantScoped, ISoftDeletable
{
    public int UserOverdueAuthLimitId { get; set; }
    public int TenantId { get; set; }
    public int UserId { get; set; }
    public decimal MaxAmount { get; set; }
    public int? UpdatedBy { get; set; }
    public DateTime UpdatedAtUtc { get; set; }
    public bool IsActive { get; set; } = true;
}
