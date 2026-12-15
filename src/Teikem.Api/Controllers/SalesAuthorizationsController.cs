using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>
/// Lote 258 — autorización de ventas a clientes con facturas vencidas (módulo SALES_ORDERS). Pedir y retirar la autorización de una orden en borrador (sales.create),
/// la cola «Pendientes de autorización» y su detalle (orders.overdue_override; el vendedor ve las suyas con sales.create), autorizar (la orden se solicita sola) y
/// rechazar (orders.overdue_override). Lo de otra compañía responde 404. El servicio vuelve a revisar los permisos (defensa en profundidad).
/// 2026-12-15 (requerimiento 2): la misma cola atiende el cambio de término de pago (kind = PAYMENT_TERM; la solicitud la abre la orden al solicitarse): verlas
/// todas, aprobarlas y rechazarlas con sales.payment.approve.
/// </summary>
[ApiController]
[Route("api/v1/sales-orders")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class SalesAuthorizationsController(SalesAuthorizationService auth) : ControllerBase
{
    private const string Queue = PermissionCatalog.OrdersOverdueOverride + "|" + PermissionCatalog.SalesCreate + "|" + PermissionCatalog.SalesPaymentApprove;
    private const string Decide = PermissionCatalog.OrdersOverdueOverride + "|" + PermissionCatalog.SalesPaymentApprove;

    /// <summary>
    /// Pide autorización para la orden en borrador cuyo cliente está bloqueado por vencido (tras el 422 overdue_blocked con canRequestAuthorization = true). La orden
    /// sigue en borrador, queda bloqueada para editar (409) y no reserva. 409 si no es borrador, es una adición, no tiene productos, ya tiene una pendiente o el cliente
    /// no está bloqueado; 400 si la nota pasa de 500 caracteres.
    /// </summary>
    [HttpPost("{publicId:guid}/request-authorization"), RequirePermission(PermissionCatalog.SalesCreate)]
    [ProducesResponseType(typeof(SalesAuthRequestListItemDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest), ProducesResponseType(StatusCodes.Status404NotFound), ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesAuthRequestListItemDto> RequestAuthorization(Guid publicId, [FromBody] SalesAuthRequestCreateRequest? req, CancellationToken ct) => auth.RequestAsync(publicId, req, ct);

    /// <summary>
    /// Retira la solicitud pendiente de la orden (quien la pidió o quien decide esa clase): la del vencido vuelve a dejarla editable; con kind = PAYMENT_TERM, la del
    /// cambio de término de pago, y la orden vuelve a la forma de pago del cliente. 409 si no tiene una pendiente; 403 si no es suya; 400 si kind no es válido.
    /// </summary>
    [HttpPost("{publicId:guid}/request-authorization/withdraw"), RequirePermission(PermissionCatalog.SalesCreate + "|" + Decide)]
    [ProducesResponseType(typeof(SalesAuthRequestListItemDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest), ProducesResponseType(StatusCodes.Status403Forbidden), ProducesResponseType(StatusCodes.Status404NotFound),
     ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesAuthRequestListItemDto> Withdraw(Guid publicId, [FromBody] SalesAuthDecisionRequest? req, [FromQuery] string? kind, CancellationToken ct)
        => auth.WithdrawAsync(publicId, req, ct, kind);

    /// <summary>
    /// La cola paginada (pendientes primero). status = PENDING | APPROVED | REJECTED | EXPIRED | WITHDRAWN (vacío = todas); mine = solo las que pidió el usuario (sin
    /// orders.overdue_override siempre son solo las suyas); q = número de la orden o cliente. Trae myLimit (el tope del usuario; ausente = sin tope) y, por fila,
    /// canAuthorize / requiresHigherLimit («Requiere un tope mayor»).
    /// </summary>
    [HttpGet("authorizations"), RequirePermission(Queue)]
    [ProducesResponseType(typeof(SalesAuthQueueDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status400BadRequest)]
    // 2026-12-15: kind = OVERDUE | PAYMENT_TERM (vacío = las dos); canAuthorizeOverdue / canApprovePaymentTerm dicen qué clase decide quien pregunta.
    public Task<SalesAuthQueueDto> List([FromQuery] string? status, [FromQuery] bool? mine, [FromQuery] string? q, [FromQuery] int skip, [FromQuery] int take,
        [FromQuery] string? kind, CancellationToken ct) => auth.ListAsync(status, mine, q, skip, take, ct, kind);

    /// <summary>El detalle: la solicitud, las cuentas por cobrar del cliente (facturas vencidas, antigüedad, créditos), su límite de crédito y la promesa vigente.</summary>
    [HttpGet("authorizations/{requestId:guid}"), RequirePermission(Queue)]
    [ProducesResponseType(typeof(SalesAuthRequestDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesAuthRequestDto> Get(Guid requestId, CancellationToken ct) => auth.GetAsync(requestId, ct);

    /// <summary>
    /// Autoriza y SOLICITA la orden en la misma transacción (reserva con las reglas de siempre: faltante 409 / allowBackorder; crédito 422 / overrideCredit).
    /// grantClient = también una promesa de pago al cliente (fecha y monto obligatorios). 422 overdue_authorization_limit_exceeded si el total de la orden o el monto de
    /// la promesa pasa del tope de quien autoriza; 409 si ya no está pendiente o caducó. En cualquier error la solicitud sigue pendiente.
    /// </summary>
    /// <remarks>2026-12-15: la del cambio de término de pago exige sales.payment.approve, no solicita nada (la orden ya lo está) y la deja despachar y facturar.</remarks>
    [HttpPost("authorizations/{requestId:guid}/approve"), RequirePermission(Decide)]
    [ProducesResponseType(typeof(SalesAuthApproveResultDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest), ProducesResponseType(StatusCodes.Status404NotFound), ProducesResponseType(StatusCodes.Status409Conflict),
     ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public Task<SalesAuthApproveResultDto> Approve(Guid requestId, [FromBody] SalesAuthApproveRequest? req, CancellationToken ct) => auth.ApproveAsync(requestId, req, ct);

    /// <summary>Rechaza la solicitud (note obligatorio: lo recibe el vendedor); la orden vuelve a ser editable. 400 sin motivo; 409 si ya no está pendiente.</summary>
    /// <remarks>2026-12-15: la del cambio de término de pago exige sales.payment.approve y devuelve la orden a la forma de pago del cliente.</remarks>
    [HttpPost("authorizations/{requestId:guid}/reject"), RequirePermission(Decide)]
    [ProducesResponseType(typeof(SalesAuthRequestListItemDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest), ProducesResponseType(StatusCodes.Status404NotFound), ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesAuthRequestListItemDto> Reject(Guid requestId, [FromBody] SalesAuthDecisionRequest? req, CancellationToken ct) => auth.RejectAsync(requestId, req, ct);
}

/// <summary>
/// Lote 258 — promesas de pago del cliente (ficha del cliente e informe de morosidad): verlas con orders.overdue_override o sales.analysis.view/manage; darlas y
/// revocarlas con orders.overdue_override. Módulo Órdenes de venta. 404 si el cliente no es de la compañía.
/// </summary>
[ApiController]
[Route("api/v1/clients")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class ClientOverdueAuthorizationsController(SalesAuthorizationService auth) : ControllerBase
{
    private const string View = PermissionCatalog.OrdersOverdueOverride + "|" + PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;

    /// <summary>Las promesas de pago del cliente: la vigente (current), todas (la más reciente primero), myLimit (el tope del usuario) y canGrant.</summary>
    [HttpGet("{publicId:guid}/overdue-authorizations"), RequirePermission(View)]
    [ProducesResponseType(typeof(ClientOverdueAuthorizationsDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<ClientOverdueAuthorizationsDto> List(Guid publicId, CancellationToken ct) => auth.PromisesAsync(publicId, ct);

    /// <summary>
    /// «Autorizar a vender hasta…»: validUntil (hoy o después, hasta 365 días) y maxAmount (obligatorio, mayor que 0). Cierra la promesa abierta anterior (una sola
    /// vigente). 400 con el campo; 422 overdue_authorization_limit_exceeded si el monto pasa del tope de quien la da.
    /// </summary>
    [HttpPost("{publicId:guid}/overdue-authorizations"), RequirePermission(PermissionCatalog.OrdersOverdueOverride)]
    [ProducesResponseType(typeof(ClientOverdueAuthorizationDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest), ProducesResponseType(StatusCodes.Status404NotFound), ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public Task<ClientOverdueAuthorizationDto> Grant(Guid publicId, [FromBody] ClientOverdueAuthorizationCreateRequest? req, CancellationToken ct) => auth.GrantAsync(publicId, req, ct);

    /// <summary>Revoca la promesa de pago (note opcional). 404 si no es de ese cliente; 409 si ya estaba revocada.</summary>
    [HttpPost("{publicId:guid}/overdue-authorizations/{authorizationId:guid}/revoke"), RequirePermission(PermissionCatalog.OrdersOverdueOverride)]
    [ProducesResponseType(typeof(ClientOverdueAuthorizationDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound), ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<ClientOverdueAuthorizationDto> Revoke(Guid publicId, Guid authorizationId, [FromBody] SalesAuthDecisionRequest? req, CancellationToken ct)
        => auth.RevokeAsync(publicId, authorizationId, req, ct);
}

/// <summary>
/// Lote 258 — tope de autorización de ventas con vencido de una persona (Sistema → Roles y usuarios, ficha del usuario; admin.users). Sin tope = sin límite. La persona
/// debe ser de la compañía (404 «Usuario no encontrado.»). Módulo Órdenes de venta.
/// </summary>
[ApiController]
[SkipIdempotency("tope de autorización de otro usuario (todo /api/v1/users queda fuera de la idempotencia)")]
[Route("api/v1/users")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class UserOverdueAuthLimitController(SalesAuthorizationService auth) : ControllerBase
{
    [HttpGet("{userId:int}/overdue-auth-limit"), RequirePermission(PermissionCatalog.AdminUsers)]
    [ProducesResponseType(typeof(UserOverdueAuthLimitDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<UserOverdueAuthLimitDto> Get(int userId, CancellationToken ct) => auth.GetLimitAsync(userId, ct);

    /// <summary>Pone o cambia el tope (maxAmount mayor que 0, hasta 100,000,000, con dos decimales). Queda en la bitácora.</summary>
    [HttpPut("{userId:int}/overdue-auth-limit"), RequirePermission(PermissionCatalog.AdminUsers)]
    [ProducesResponseType(typeof(UserOverdueAuthLimitDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<UserOverdueAuthLimitDto> Put(int userId, [FromBody] UserOverdueAuthLimitRequest? req, CancellationToken ct) => auth.SetLimitAsync(userId, req, ct);

    /// <summary>Quita el tope (204): la persona queda sin límite.</summary>
    [HttpDelete("{userId:int}/overdue-auth-limit"), RequirePermission(PermissionCatalog.AdminUsers)]
    [ProducesResponseType(StatusCodes.Status204NoContent), ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(int userId, CancellationToken ct)
    {
        await auth.RemoveLimitAsync(userId, ct);
        return NoContent();
    }
}
