using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Notifications;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence;
using A = Teikem.Domain.Sales.SalesAuthRules;
using P = Teikem.Domain.Sales.SalesPaymentTermAuthRules;
using NotificationChannels = Teikem.Domain.Notifications.NotificationChannels;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 258 — autorización de ventas a clientes con facturas vencidas (docs/lote258-diseno.md):
/// <list type="bullet">
/// <item><b>Pedir autorización</b> (sales.create): la orden en borrador cuyo cliente bloquea el vencido (modo BLOCK del Lote 257) queda con una solicitud PENDING; sigue en
/// borrador, bloqueada para editar (409) y sin reservar. Se avisa a quienes autorizan y a las personas de la ruta del cliente, sin repetir. El vendedor la puede retirar.</item>
/// <item><b>Cola y detalle</b> (orders.overdue_override; sin el permiso, solo las propias): con el vencido, la nota, el total y si quien mira puede autorizarla o
/// «Requiere un tope mayor».</item>
/// <item><b>Autorizar</b> (orders.overdue_override): el total de la orden se compara con el tope de quien autoriza (422 overdue_authorization_limit_exceeded; la
/// solicitud sigue pendiente para otra persona) y la orden se SOLICITA en la misma transacción que marca la solicitud APPROVED (faltante o crédito: no se escribe nada y
/// la solicitud sigue pendiente). Con grantClient crea también la promesa de pago (su monto contra el tope). <b>Rechazar</b> exige el motivo.</item>
/// <item><b>Caducidad</b>: el trabajo SALES_AUTH_EXPIRY marca EXPIRED las pendientes vencidas y avisa al vendedor; la orden vuelve a ser editable.</item>
/// <item><b>Promesas de pago</b> (orders.overdue_override; verlas también con sales.analysis.view): fecha y monto obligatorios, una sola vigente por cliente (crear otra
/// cierra la anterior), revocar.</item>
/// <item><b>Tope por persona</b> (admin.users): sin fila = sin tope. Es por autorización, no un acumulado.</item>
/// </list>
/// Todo filtrado por la compañía de la sesión; lo de otra compañía da 404.
/// <para>
/// 2026-12-15 (requerimiento 2): la misma cola atiende la clase PAYMENT_TERM (el cambio de término de pago de una orden YA solicitada; la abre SalesOrderService al
/// solicitar o modificar). Verla todas y decidirlas exige sales.payment.approve (sin él, solo las propias); aprobar no solicita nada (la orden ya lo está) y la deja
/// despachar; rechazar, caducar o retirar la devuelve a la forma de pago del cliente. Los avisos son SALES_PAYTERM_REQUESTED / SALES_PAYTERM_DECIDED.
/// </para>
/// </summary>
public sealed class SalesAuthorizationService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, PermissionService permissions, SalesOrderService sales,
    ReceivableReportService receivables, NotificationEventCatalog catalog, ISecurityEventWriter security, INotificationPublisher? notifications = null)
{
    public const int MaxPageSize = 200;
    /// <summary>Clave de las reglas de aviso que administra Teikem para estos eventos (NotificationRule.ScopeKey).</summary>
    public const string RequestedScopeKey = SalesAuthNoticeRules.RequestedScopeKey;
    public const string DecidedScopeKey = SalesAuthNoticeRules.DecidedScopeKey;

    private TenantContext T => (TenantContext)tenant;

    private static NotFoundException RequestNotFound() => new("Solicitud de autorización", feminine: true);
    private static NotFoundException OrderNotFound() => new("Orden de venta", feminine: true);

    // ================================================================ pedir y retirar

    /// <summary>
    /// Pide autorización para la orden en borrador. 409 si no es borrador, es una adición, no tiene productos, ya tiene una pendiente o el cliente no está bloqueado (o
    /// una promesa de pago vigente la cubre); 400 si la nota pasa de 500 caracteres.
    /// </summary>
    public async Task<SalesAuthRequestListItemDto> RequestAsync(Guid orderPublicId, SalesAuthRequestCreateRequest? req, CancellationToken ct)
    {
        var me = T.RequireUserId();
        await sales.EnsureCanEditAsync(orderPublicId, ct);   // 2026-12-30: la de otro vendedor, solo con sales.editothers y firmando
        var (note, noteError) = A.NormalizeNote(req?.Note);
        if (noteError is not null) throw new ValidationException("note", noteError);
        var order = await db.Set<SalesOrder>().AsNoTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == orderPublicId, ct) ?? throw OrderNotFound();
        if (await OrderStatusCodeAsync(order.StatusCodeId, ct) != SalesOrderStatuses.Draft) throw new ConflictException(A.OnlyDraftMessage);
        if (order.ParentSalesOrderId is not null) throw new ConflictException(A.AdditionMessage);
        if (order.Lines.Count == 0) throw new ConflictException(A.EmptyOrderMessage);
        if (await SalesAuthQueries.PendingAsync(db, order.SalesOrderId, ct) is not null) throw new ConflictException(A.AlreadyPendingMessage);
        var eval = await ReceivableQueries.EvaluateAsync(db, clock.Today, order.TenantId, order.ClientId, full: false, ct);
        if (eval.Decision != ArCodes.DecisionBlock) throw new ConflictException(A.NotBlockedMessage);
        var total = SalesOrderService.TotalForAuthorization(order);
        var promise = await SalesAuthQueries.CurrentPromiseAsync(db, order.ClientId, clock.Today, ct);
        if (promise is not null && A.Covers(promise.IsActive, promise.RevokedAtUtc, promise.ValidUntil, promise.MaxAmount, promise.UsedAmount, clock.Today, total))
            throw new ConflictException(A.NotBlockedMessage);
        var hours = await db.Tenants.AsNoTracking().Where(t => t.TenantId == order.TenantId).Select(t => t.AuthRequestExpiryHours).FirstOrDefaultAsync(ct);
        await EnsureRuleAsync(SalesAuthEventCodes.Requested, ct);

        var now = DateTime.UtcNow;
        var row = new SalesOrderAuthRequest
        {
            PublicId = Guid.NewGuid(), TenantId = order.TenantId, SalesOrderId = order.SalesOrderId, ClientId = order.ClientId, Kind = SalesAuthCodes.KindOverdue,
            Status = SalesAuthCodes.Pending, RequestedBy = me, RequestedAtUtc = now, RequestNote = note, OverdueAmount = eval.OverdueCounted,
            OldestDaysOverdue = eval.OldestDays, OrderTotal = total, ExpiresAtUtc = A.ExpiresAt(now, hours),
        };
        await db.RunInTransactionAsync(async ct2 =>
        {
            db.Set<SalesOrderAuthRequest>().Add(row);
            await db.SaveGuardedAsync(A.AlreadyPendingMessage, ct2);   // UX_SalesOrderAuthRequest_Pending: dos solicitudes a la vez → 409
            await PublishRequestedAsync(row, order, ct2);
            await db.SaveChangesAsync(ct2);
        }, ct);
        return (await ItemsAsync(new[] { row }, await HasOverrideAsync(ct), await HasPaymentApproveAsync(ct), await SalesAuthQueries.LimitOfAsync(db, me, ct), me, ct))[0];
    }

    /// <summary>
    /// Retira la solicitud pendiente de la orden (quien la pidió o quien decide esa clase): la del vencido deja la orden editable; la del cambio de término de pago
    /// (kind = PAYMENT_TERM) la devuelve a la forma de pago del cliente. 409 si no tiene una pendiente; 400 si kind no es OVERDUE ni PAYMENT_TERM.
    /// </summary>
    public async Task<SalesAuthRequestListItemDto> WithdrawAsync(Guid orderPublicId, SalesAuthDecisionRequest? req, CancellationToken ct, string? kind = null)
    {
        var me = T.RequireUserId();
        var (k, kindOk) = P.ParseKind(kind, SalesAuthCodes.KindOverdue);
        if (!kindOk) throw new ValidationException("kind", P.KindInvalidMessage);
        var (note, noteError) = A.NormalizeNote(req?.Note);
        if (noteError is not null) throw new ValidationException("note", noteError);
        var orderId = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.PublicId == orderPublicId).Select(o => (int?)o.SalesOrderId).FirstOrDefaultAsync(ct)
                      ?? throw OrderNotFound();
        var pending = await SalesAuthQueries.PendingAsync(db, orderId, ct, k!) ?? throw new ConflictException(A.NoPendingMessage);
        var (hasOverride, hasPay) = (await HasOverrideAsync(ct), await HasPaymentApproveAsync(ct));
        if (pending.RequestedBy != me && !CanDecide(pending.Kind, hasOverride, hasPay)) throw new ForbiddenException(A.OnlyRequesterWithdrawsMessage);
        SalesOrderAuthRequest? done = null;
        await db.RunInTransactionAsync(async ct2 =>
        {
            var r = await LockRequestAsync(pending.SalesOrderAuthRequestId, ct2);
            if (r.Status != SalesAuthCodes.Pending) throw new ConflictException(A.NoPendingMessage);
            Decide(r, SalesAuthCodes.Withdrawn, me, note);
            if (P.IsPaymentTerm(r.Kind)) await sales.RevertPaymentToClientAsync(r, SalesOrderService.PaymentRevertReason.Withdrawn, null, null, ct2);   // 2026-12-15
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
            done = r;
        }, ct);
        return (await ItemsAsync(new[] { done! }, hasOverride, hasPay, await SalesAuthQueries.LimitOfAsync(db, me, ct), me, ct))[0];
    }

    // ================================================================ cola y detalle

    /// <summary>
    /// La cola paginada. Con orders.overdue_override, todas (mine = true: solo las que pidió el usuario); sin él, SOLO las propias. status = PENDING | APPROVED |
    /// REJECTED | EXPIRED | WITHDRAWN (vacío = todas); q busca en el número de la orden y en el nombre o número del cliente.
    /// </summary>
    /// <remarks>
    /// 2026-12-15: kind = OVERDUE | PAYMENT_TERM (vacío = las dos). Cada clase la ve entera quien la decide (orders.overdue_override / sales.payment.approve); de la otra,
    /// solo las propias.
    /// </remarks>
    public async Task<SalesAuthQueueDto> ListAsync(string? status, bool? mine, string? q, int skip, int take, CancellationToken ct, string? kind = null)
    {
        var me = T.RequireUserId();
        var (code, valid) = A.ParseStatus(status);
        if (!valid) throw new ValidationException("status", A.StatusInvalidMessage);
        var (kindCode, kindOk) = P.ParseKind(kind);
        if (!kindOk) throw new ValidationException("kind", P.KindInvalidMessage);
        skip = Math.Max(0, skip);
        take = Math.Clamp(take <= 0 ? 50 : take, 1, MaxPageSize);
        var hasOverride = await HasOverrideAsync(ct);
        var hasPay = await HasPaymentApproveAsync(ct);
        var query = db.Set<SalesOrderAuthRequest>().AsNoTracking();
        if (code is not null) query = query.Where(r => r.Status == code);
        if (kindCode is not null) query = query.Where(r => r.Kind == kindCode);
        if (mine == true || (!hasOverride && !hasPay)) query = query.Where(r => r.RequestedBy == me);
        else if (!hasOverride) query = query.Where(r => r.RequestedBy == me || r.Kind == SalesAuthCodes.KindPaymentTerm);
        else if (!hasPay) query = query.Where(r => r.RequestedBy == me || r.Kind == SalesAuthCodes.KindOverdue);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim();
            query = query.Where(r => db.Set<SalesOrder>().Any(o => o.SalesOrderId == r.SalesOrderId && o.Number.Contains(s))
                || db.Set<Client>().Any(c => c.ClientId == r.ClientId && (c.Name.Contains(s) || c.Code.Contains(s))));
        }
        var total = await query.CountAsync(ct);
        var rows = await query.OrderByDescending(r => r.Status == SalesAuthCodes.Pending).ThenByDescending(r => r.RequestedAtUtc).ThenByDescending(r => r.SalesOrderAuthRequestId)
            .Skip(skip).Take(take).ToListAsync(ct);
        var limit = await SalesAuthQueries.LimitOfAsync(db, me, ct);
        return new SalesAuthQueueDto(await ItemsAsync(rows, hasOverride, hasPay, limit, me, ct), total, skip, take, limit, hasOverride || hasPay)
        {
            CanAuthorizeOverdue = hasOverride, CanApprovePaymentTerm = hasPay,
        };
    }

    /// <summary>El detalle: la solicitud con las cuentas por cobrar del cliente (Lote 257), su límite de crédito, el total de hoy y la promesa vigente. 403 si no es suya y no autoriza.</summary>
    public async Task<SalesAuthRequestDto> GetAsync(Guid requestPublicId, CancellationToken ct)
    {
        var me = T.RequireUserId();
        var r = await db.Set<SalesOrderAuthRequest>().AsNoTracking().FirstOrDefaultAsync(x => x.PublicId == requestPublicId, ct) ?? throw RequestNotFound();
        var (hasOverride, hasPay) = (await HasOverrideAsync(ct), await HasPaymentApproveAsync(ct));
        if (!CanDecide(r.Kind, hasOverride, hasPay) && r.RequestedBy != me) throw new ForbiddenException(A.OnlyOwnRequestsMessage);
        var limit = await SalesAuthQueries.LimitOfAsync(db, me, ct);
        var item = (await ItemsAsync(new[] { r }, hasOverride, hasPay, limit, me, ct))[0];
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == r.ClientId).Select(c => new { c.PublicId, c.CreditLimit }).FirstAsync(ct);
        var receivable = await receivables.ClientAsync(client.PublicId, ct);
        var order = await db.Set<SalesOrder>().AsNoTracking().FirstAsync(o => o.SalesOrderId == r.SalesOrderId, ct);
        return new SalesAuthRequestDto(item, receivable, client.CreditLimit, SalesOrderService.TotalForAuthorization(order), receivable.ActiveAuthorization, limit);
    }

    // ================================================================ autorizar y rechazar

    /// <summary>
    /// Autoriza la solicitud y SOLICITA la orden en la misma transacción (reserva con las mismas reglas: faltante 409 con allowBackorder para reservar lo que hay; crédito
    /// 422 con overrideCredit). 422 overdue_authorization_limit_exceeded si el total de la orden (o el monto de la promesa) pasa del tope de quien autoriza; 409 si ya no
    /// está pendiente o caducó; 400 con el campo si la promesa no trae fecha o monto válidos. En cualquier error la solicitud sigue PENDING.
    /// </summary>
    public async Task<SalesAuthApproveResultDto> ApproveAsync(Guid requestPublicId, SalesAuthApproveRequest? req, CancellationToken ct)
    {
        req ??= new SalesAuthApproveRequest();
        var kind = await db.Set<SalesOrderAuthRequest>().AsNoTracking().Where(x => x.PublicId == requestPublicId).Select(x => x.Kind).FirstOrDefaultAsync(ct);
        if (P.IsPaymentTerm(kind)) return await ApprovePaymentTermAsync(requestPublicId, req, ct);   // 2026-12-15
        await permissions.EnsureAsync(PermissionCatalog.OrdersOverdueOverride, ct);
        var me = T.RequireUserId();
        var (note, noteError) = A.NormalizeNote(req.Note);
        if (noteError is not null) throw new ValidationException("note", noteError);
        (DateOnly ValidUntil, decimal MaxAmount, string? Note)? grant = req.GrantClient is null ? null : ValidatePromise(req.GrantClient, "grantClient.");
        var r = await db.Set<SalesOrderAuthRequest>().AsNoTracking().FirstOrDefaultAsync(x => x.PublicId == requestPublicId, ct) ?? throw RequestNotFound();
        if (r.Status != SalesAuthCodes.Pending) throw new ConflictException(A.NotPendingMessage);
        if (A.IsExpired(r.ExpiresAtUtc, DateTime.UtcNow))
        {
            await EnsureRuleAsync(SalesAuthEventCodes.Decided, ct);
            await ExpireOneAsync(r.SalesOrderAuthRequestId, DateTime.UtcNow, ct);
            throw new ConflictException(A.ExpiredMessage);
        }
        var order = await db.Set<SalesOrder>().AsNoTracking().FirstAsync(o => o.SalesOrderId == r.SalesOrderId, ct);
        var total = SalesOrderService.TotalForAuthorization(order);
        await SalesAuthQueries.EnsureWithinLimitAsync(db, me, OverdueLimitExceededException.KindOrder, total, ct);   // el tope: el total de ESTA orden
        if (grant is not null) await SalesAuthQueries.EnsureWithinLimitAsync(db, me, OverdueLimitExceededException.KindPromise, grant.Value.MaxAmount, ct);
        await EnsureRuleAsync(SalesAuthEventCodes.Decided, ct);
        var requester = (await SalesAuthQueries.UserNamesAsync(db, new[] { r.RequestedBy }, ct)).GetValueOrDefault(r.RequestedBy) ?? string.Empty;
        var requestId = r.SalesOrderAuthRequestId;
        int? promiseId = null;
        var approval = new SalesOrderService.SalesAuthApproval(requester, async (o, ct2) =>
        {
            var tracked = await LockRequestAsync(requestId, ct2);
            if (tracked.Status != SalesAuthCodes.Pending) throw new ConflictException(A.NotPendingMessage);
            Decide(tracked, SalesAuthCodes.Approved, me, note);
            promiseId = null;
            if (grant is not null)
            {
                var p = await CreatePromiseCoreAsync(o.ClientId, grant.Value.ValidUntil, grant.Value.MaxAmount, grant.Value.Note, me, ct2);
                tracked.ClientAuthorizationId = p.ClientOverdueAuthorizationId;
                promiseId = p.ClientOverdueAuthorizationId;
            }
            await PublishDecidedAsync(tracked, ct2);
        }, r.RequestedBy);   // 2026-12-15: si la orden trae un término de pago distinto, el cambio se pide a nombre del vendedor
        var orderDto = await sales.RequestApprovedAsync(order.PublicId, new SalesOrderRequestRequest(req.AllowBackorder, req.OverrideCredit, note), approval, ct);
        await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, me, tenant.TenantId,
            new { action = "overdue_request_approved", request = requestPublicId, salesOrder = order.PublicId, total, promise = promiseId is not null }, ct);
        db.ChangeTracker.Clear();
        var done = await db.Set<SalesOrderAuthRequest>().AsNoTracking().FirstAsync(x => x.SalesOrderAuthRequestId == requestId, ct);
        var item = (await ItemsAsync(new[] { done }, true, await HasPaymentApproveAsync(ct), await SalesAuthQueries.LimitOfAsync(db, me, ct), me, ct))[0];
        ClientOverdueAuthorizationDto? promiseDto = null;
        if (done.ClientAuthorizationId is int pid)
        {
            var p = await db.Set<ClientOverdueAuthorization>().AsNoTracking().FirstAsync(x => x.ClientOverdueAuthorizationId == pid, ct);
            promiseDto = (await SalesAuthQueries.PromiseDtosAsync(db, clock, new[] { p }, ct))[0];
        }
        return new SalesAuthApproveResultDto(item, orderDto, promiseDto);
    }

    /// <summary>Rechaza la solicitud (el motivo es obligatorio: lo recibe el vendedor); la orden vuelve a ser editable. 409 si ya no está pendiente.</summary>
    /// <remarks>2026-12-15: el del cambio de término de pago exige sales.payment.approve y devuelve la orden a la forma de pago del cliente (sigue su curso).</remarks>
    public async Task<SalesAuthRequestListItemDto> RejectAsync(Guid requestPublicId, SalesAuthDecisionRequest? req, CancellationToken ct)
    {
        var kind = await db.Set<SalesOrderAuthRequest>().AsNoTracking().Where(x => x.PublicId == requestPublicId).Select(x => x.Kind).FirstOrDefaultAsync(ct);
        var payment = P.IsPaymentTerm(kind);
        await permissions.EnsureAsync(payment ? PermissionCatalog.SalesPaymentApprove : PermissionCatalog.OrdersOverdueOverride, ct);
        var me = T.RequireUserId();
        var (note, noteError) = A.NormalizeNote(req?.Note);
        if (noteError is not null) throw new ValidationException("note", noteError);
        if (note is null) throw new ValidationException("note", A.RejectNoteRequiredMessage);
        var r = await db.Set<SalesOrderAuthRequest>().AsNoTracking().FirstOrDefaultAsync(x => x.PublicId == requestPublicId, ct) ?? throw RequestNotFound();
        if (r.Status != SalesAuthCodes.Pending) throw new ConflictException(A.NotPendingMessage);
        await EnsureRuleAsync(SalesAuthEventCodes.DecidedOf(r.Kind), ct);
        var who = payment ? (await SalesAuthQueries.UserNamesAsync(db, new[] { me }, ct)).GetValueOrDefault(me) ?? string.Empty : null;
        SalesOrderAuthRequest? done = null;
        await db.RunInTransactionAsync(async ct2 =>
        {
            var tracked = await LockRequestAsync(r.SalesOrderAuthRequestId, ct2);
            if (tracked.Status != SalesAuthCodes.Pending) throw new ConflictException(A.NotPendingMessage);
            Decide(tracked, SalesAuthCodes.Rejected, me, note);
            if (payment) await sales.RevertPaymentToClientAsync(tracked, SalesOrderService.PaymentRevertReason.Rejected, who, note, ct2);   // 2026-12-15
            await PublishDecidedAsync(tracked, ct2);
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
            done = tracked;
        }, ct);
        return (await ItemsAsync(new[] { done! }, await HasOverrideAsync(ct), await HasPaymentApproveAsync(ct), await SalesAuthQueries.LimitOfAsync(db, me, ct), me, ct))[0];
    }

    /// <summary>
    /// 2026-12-15 — aprueba el cambio de término de pago (sales.payment.approve): la orden ya está solicitada; sigue con el término pedido y ya se puede despachar y
    /// facturar. 409 si ya no está pendiente o caducó (al caducar, la orden vuelve a la forma de pago del cliente). Sin tope por monto (eso es del vencido).
    /// </summary>
    private async Task<SalesAuthApproveResultDto> ApprovePaymentTermAsync(Guid requestPublicId, SalesAuthApproveRequest req, CancellationToken ct)
    {
        await permissions.EnsureAsync(PermissionCatalog.SalesPaymentApprove, ct);
        var me = T.RequireUserId();
        var (note, noteError) = A.NormalizeNote(req.Note);
        if (noteError is not null) throw new ValidationException("note", noteError);
        var r = await db.Set<SalesOrderAuthRequest>().AsNoTracking().FirstOrDefaultAsync(x => x.PublicId == requestPublicId, ct) ?? throw RequestNotFound();
        if (r.Status != SalesAuthCodes.Pending) throw new ConflictException(A.NotPendingMessage);
        await EnsureRuleAsync(SalesAuthEventCodes.PaymentTermDecided, ct);
        if (A.IsExpired(r.ExpiresAtUtc, DateTime.UtcNow))
        {
            await ExpireOneAsync(r.SalesOrderAuthRequestId, DateTime.UtcNow, ct);
            throw new ConflictException(A.ExpiredMessage);
        }
        await db.RunInTransactionAsync(async ct2 =>
        {
            var tracked = await LockRequestAsync(r.SalesOrderAuthRequestId, ct2);
            if (tracked.Status != SalesAuthCodes.Pending) throw new ConflictException(A.NotPendingMessage);
            Decide(tracked, SalesAuthCodes.Approved, me, note);
            await PublishDecidedAsync(tracked, ct2);
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
        }, ct);
        var orderPublicId = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.SalesOrderId == r.SalesOrderId).Select(o => o.PublicId).FirstAsync(ct);
        await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, me, tenant.TenantId,
            new { action = "payment_term_approved", request = requestPublicId, salesOrder = orderPublicId }, ct);
        db.ChangeTracker.Clear();
        var done = await db.Set<SalesOrderAuthRequest>().AsNoTracking().FirstAsync(x => x.SalesOrderAuthRequestId == r.SalesOrderAuthRequestId, ct);
        var item = (await ItemsAsync(new[] { done }, await HasOverrideAsync(ct), true, await SalesAuthQueries.LimitOfAsync(db, me, ct), me, ct))[0];
        return new SalesAuthApproveResultDto(item, await sales.GetAsync(orderPublicId, ct), null);
    }

    // ================================================================ caducidad (trabajo SALES_AUTH_EXPIRY)

    /// <summary>Marca EXPIRED las solicitudes pendientes cuyo plazo ya pasó y avisa a cada vendedor. Devuelve cuántas caducaron.</summary>
    public async Task<int> ExpireDueAsync(DateTime nowUtc, CancellationToken ct)
    {
        var due = await db.Set<SalesOrderAuthRequest>().AsNoTracking().Where(r => r.Status == SalesAuthCodes.Pending && r.ExpiresAtUtc <= nowUtc)
            .OrderBy(r => r.ExpiresAtUtc).Select(r => r.SalesOrderAuthRequestId).ToListAsync(ct);
        if (due.Count == 0) return 0;
        await EnsureRuleAsync(SalesAuthEventCodes.Decided, ct);
        await EnsureRuleAsync(SalesAuthEventCodes.PaymentTermDecided, ct);   // 2026-12-15
        var expired = 0;
        foreach (var id in due)
            if (await ExpireOneAsync(id, nowUtc, ct)) expired++;
        return expired;
    }

    private async Task<bool> ExpireOneAsync(int requestId, DateTime nowUtc, CancellationToken ct)
        => await db.RunInTransactionAsync(async ct2 =>
        {
            var r = await LockRequestAsync(requestId, ct2);
            if (r.Status != SalesAuthCodes.Pending || !A.IsExpired(r.ExpiresAtUtc, nowUtc)) return false;
            Decide(r, SalesAuthCodes.Expired, null, null, nowUtc);
            if (P.IsPaymentTerm(r.Kind)) await sales.RevertPaymentToClientAsync(r, SalesOrderService.PaymentRevertReason.Expired, null, null, ct2);   // 2026-12-15
            await PublishDecidedAsync(r, ct2);
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
            return true;
        }, ct);

    // ================================================================ promesas de pago

    /// <summary>Las promesas de pago del cliente (404 si no es de la compañía): la vigente, todas, el tope del usuario y si puede dar una.</summary>
    public async Task<ClientOverdueAuthorizationsDto> PromisesAsync(Guid clientPublicId, CancellationToken ct)
    {
        var clientId = await ClientIdAsync(clientPublicId, ct);
        var rows = await db.Set<ClientOverdueAuthorization>().AsNoTracking().Where(a => a.ClientId == clientId && a.IsActive)
            .OrderByDescending(a => a.GrantedAtUtc).ThenByDescending(a => a.ClientOverdueAuthorizationId).ToListAsync(ct);
        var dtos = await SalesAuthQueries.PromiseDtosAsync(db, clock, rows, ct);
        return new ClientOverdueAuthorizationsDto(dtos.FirstOrDefault(d => d.IsCurrent), dtos, await SalesAuthQueries.LimitOfAsync(db, tenant.UserId, ct),
            await HasOverrideAsync(ct));
    }

    /// <summary>
    /// Autoriza al cliente a vender hasta una fecha Y hasta un monto (obligatorios). 422 overdue_authorization_limit_exceeded si el monto pasa del tope de quien la da.
    /// Si el cliente ya tenía una promesa abierta, queda cerrada («Reemplazada por otra promesa de pago.»): una sola vigente por cliente.
    /// </summary>
    public async Task<ClientOverdueAuthorizationDto> GrantAsync(Guid clientPublicId, ClientOverdueAuthorizationCreateRequest? req, CancellationToken ct)
    {
        await permissions.EnsureAsync(PermissionCatalog.OrdersOverdueOverride, ct);
        var me = T.RequireUserId();
        var input = ValidatePromise(req ?? new ClientOverdueAuthorizationCreateRequest(), string.Empty);
        var clientId = await ClientIdAsync(clientPublicId, ct);
        await SalesAuthQueries.EnsureWithinLimitAsync(db, me, OverdueLimitExceededException.KindPromise, input.MaxAmount, ct);
        var created = await db.RunInTransactionAsync(ct2 => CreatePromiseCoreAsync(clientId, input.ValidUntil, input.MaxAmount, input.Note, me, ct2), ct);
        return (await SalesAuthQueries.PromiseDtosAsync(db, clock, new[] { created }, ct))[0];
    }

    /// <summary>Revoca la promesa de pago (nota opcional). 404 si no es de ese cliente; 409 si ya estaba revocada.</summary>
    public async Task<ClientOverdueAuthorizationDto> RevokeAsync(Guid clientPublicId, Guid authorizationPublicId, SalesAuthDecisionRequest? req, CancellationToken ct)
    {
        await permissions.EnsureAsync(PermissionCatalog.OrdersOverdueOverride, ct);
        var me = T.RequireUserId();
        var (note, noteError) = A.NormalizeNote(req?.Note);
        if (noteError is not null) throw new ValidationException("note", noteError);
        var clientId = await ClientIdAsync(clientPublicId, ct);
        var row = await db.Set<ClientOverdueAuthorization>().AsTracking()
                      .FirstOrDefaultAsync(a => a.PublicId == authorizationPublicId && a.ClientId == clientId && a.IsActive, ct)
                  ?? throw new NotFoundException("Promesa de pago", feminine: true);
        if (row.RevokedAtUtc is not null) throw new ConflictException(A.PromiseRevokedMessage);
        row.RevokedAtUtc = DateTime.UtcNow;
        row.RevokedBy = me;
        row.RevokeNote = note;
        await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct);
        return (await SalesAuthQueries.PromiseDtosAsync(db, clock, new[] { row }, ct))[0];
    }

    /// <summary>Validación de la promesa (fecha y monto obligatorios) con el prefijo del campo (p. ej. «grantClient.»).</summary>
    private (DateOnly ValidUntil, decimal MaxAmount, string? Note) ValidatePromise(ClientOverdueAuthorizationCreateRequest req, string prefix)
    {
        if (A.PromiseDateError(req.ValidUntil, clock.Today) is { } dateError) throw new ValidationException(prefix + "validUntil", dateError);
        if (A.PromiseAmountError(req.MaxAmount) is { } amountError) throw new ValidationException(prefix + "maxAmount", amountError);
        var (note, noteError) = A.NormalizeNote(req.Note);
        if (noteError is not null) throw new ValidationException(prefix + "note", noteError);
        return (req.ValidUntil!.Value, req.MaxAmount!.Value, note);
    }

    /// <summary>Cierra la promesa abierta del cliente (si hay) y crea la nueva, dentro de la transacción de quien llama.</summary>
    private async Task<ClientOverdueAuthorization> CreatePromiseCoreAsync(int clientId, DateOnly validUntil, decimal maxAmount, string? note, int me, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var open = await db.Set<ClientOverdueAuthorization>().AsTracking().Where(a => a.ClientId == clientId && a.IsActive && a.RevokedAtUtc == null).ToListAsync(ct);
        foreach (var o in open)
        {
            o.RevokedAtUtc = now;
            o.RevokedBy = me;
            o.RevokeNote = A.ReplacedPromiseNote;
        }
        if (open.Count > 0) await db.SaveGuardedAsync(A.PromiseConflictMessage, ct);   // primero se cierra la anterior (índice único de la abierta)
        var row = new ClientOverdueAuthorization
        {
            PublicId = Guid.NewGuid(), TenantId = T.RequireTenantId(), ClientId = clientId, ValidUntil = validUntil, MaxAmount = maxAmount, UsedAmount = 0m, Note = note,
            GrantedBy = me, GrantedAtUtc = now, IsActive = true,
        };
        db.Set<ClientOverdueAuthorization>().Add(row);
        await db.SaveGuardedAsync(A.PromiseConflictMessage, ct);
        return row;
    }

    // ================================================================ tope de autorización por persona

    public async Task<UserOverdueAuthLimitDto> GetLimitAsync(int userId, CancellationToken ct)
    {
        await permissions.EnsureAsync(PermissionCatalog.AdminUsers, ct);
        await EnsureMemberAsync(userId, ct);
        var row = await db.Set<UserOverdueAuthLimit>().AsNoTracking().FirstOrDefaultAsync(l => l.UserId == userId, ct);
        return await LimitDtoAsync(userId, row, ct);
    }

    /// <summary>Pone o cambia el tope (mayor que 0, hasta 100,000,000, con dos decimales). Queda en la bitácora.</summary>
    public async Task<UserOverdueAuthLimitDto> SetLimitAsync(int userId, UserOverdueAuthLimitRequest? req, CancellationToken ct)
    {
        await permissions.EnsureAsync(PermissionCatalog.AdminUsers, ct);
        if (req?.MaxAmount is not decimal amount) throw new ValidationException("maxAmount", A.LimitAmountRequiredMessage);
        if (!A.ValidAmount(amount)) throw new ValidationException("maxAmount", A.LimitAmountInvalidMessage);
        await EnsureMemberAsync(userId, ct);
        var row = await db.Set<UserOverdueAuthLimit>().AsTracking().FirstOrDefaultAsync(l => l.UserId == userId, ct);
        if (row is null)
        {
            row = new UserOverdueAuthLimit { TenantId = T.RequireTenantId(), UserId = userId };
            db.Set<UserOverdueAuthLimit>().Add(row);
        }
        row.MaxAmount = amount;
        row.IsActive = true;
        row.UpdatedBy = tenant.UserId;
        row.UpdatedAtUtc = DateTime.UtcNow;
        await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct);
        return await LimitDtoAsync(userId, row, ct);
    }

    /// <summary>Quita el tope (la persona queda sin límite). Sin tope no hace nada.</summary>
    public async Task RemoveLimitAsync(int userId, CancellationToken ct)
    {
        await permissions.EnsureAsync(PermissionCatalog.AdminUsers, ct);
        await EnsureMemberAsync(userId, ct);
        var row = await db.Set<UserOverdueAuthLimit>().AsTracking().FirstOrDefaultAsync(l => l.UserId == userId && l.IsActive, ct);
        if (row is null) return;
        row.IsActive = false;
        row.UpdatedBy = tenant.UserId;
        row.UpdatedAtUtc = DateTime.UtcNow;
        await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct);
    }

    private async Task EnsureMemberAsync(int userId, CancellationToken ct)
    {
        if (!await db.UserTenants.AsNoTracking().AnyAsync(m => m.UserId == userId, ct)) throw new NotFoundException("Usuario");
    }

    private async Task<UserOverdueAuthLimitDto> LimitDtoAsync(int userId, UserOverdueAuthLimit? row, CancellationToken ct)
    {
        if (row is null) return new UserOverdueAuthLimitDto(userId, false, null, null, null, null);
        var by = row.UpdatedBy is int u ? (await SalesAuthQueries.UserNamesAsync(db, new[] { u }, ct)).GetValueOrDefault(u) : null;
        return new UserOverdueAuthLimitDto(userId, row.IsActive, row.IsActive ? row.MaxAmount : null, row.UpdatedBy, by, row.UpdatedAtUtc);
    }

    // ================================================================ piezas

    private Task<bool> HasOverrideAsync(CancellationToken ct) => permissions.HasPermissionAsync(PermissionCatalog.OrdersOverdueOverride, ct);

    /// <summary>2026-12-15: aprueba los cambios de término de pago.</summary>
    private Task<bool> HasPaymentApproveAsync(CancellationToken ct) => permissions.HasPermissionAsync(PermissionCatalog.SalesPaymentApprove, ct);

    /// <summary>¿Quien mira decide esa clase de solicitud? (vencido: orders.overdue_override; término de pago: sales.payment.approve).</summary>
    private static bool CanDecide(string kind, bool hasOverride, bool hasPay) => P.IsPaymentTerm(kind) ? hasPay : hasOverride;

    private Task<string?> OrderStatusCodeAsync(int statusCodeId, CancellationToken ct)
        => db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == statusCodeId && s.Entity == SalesCodes.StatusDomain).Select(s => (string?)s.InternalCode).FirstOrDefaultAsync(ct);

    private async Task<int> ClientIdAsync(Guid clientPublicId, CancellationToken ct)
        => await db.Set<Client>().AsNoTracking().Where(c => c.PublicId == clientPublicId).Select(c => (int?)c.ClientId).FirstOrDefaultAsync(ct)
           ?? throw new NotFoundException("Cliente", clientPublicId);

    /// <summary>
    /// La solicitud con candado de fila dentro de la transacción: un UPDATE que no cambia nada (Status = Status) toma el candado exclusivo hasta confirmar, así aprobar,
    /// rechazar, retirar y caducar no se pisan; luego se lee rastreada (los cambios pasan por la bitácora).
    /// </summary>
    private async Task<SalesOrderAuthRequest> LockRequestAsync(int requestId, CancellationToken ct)
    {
        await db.Set<SalesOrderAuthRequest>().Where(r => r.SalesOrderAuthRequestId == requestId).ExecuteUpdateAsync(u => u.SetProperty(r => r.Status, r => r.Status), ct);
        return await db.Set<SalesOrderAuthRequest>().AsTracking().FirstOrDefaultAsync(r => r.SalesOrderAuthRequestId == requestId, ct) ?? throw RequestNotFound();
    }

    private static void Decide(SalesOrderAuthRequest r, string status, int? by, string? note, DateTime? atUtc = null)
    {
        r.Status = status;
        r.DecidedBy = by;
        r.DecidedAtUtc = atUtc ?? DateTime.UtcNow;
        r.DecisionNote = note;
    }

    /// <summary>Las filas de la cola con los datos de la orden, del cliente, los nombres y lo que puede hacer quien pregunta.</summary>
    private async Task<List<SalesAuthRequestListItemDto>> ItemsAsync(IReadOnlyList<SalesOrderAuthRequest> rows, bool hasOverride, bool hasPay, decimal? myLimit, int me,
        CancellationToken ct)
    {
        if (rows.Count == 0) return new List<SalesAuthRequestListItemDto>();
        // 2026-12-15: los códigos y las etiquetas de las formas de pago de las solicitudes del cambio de término (en el idioma de la persona)
        var lookupIds = rows.SelectMany(r => new[] { r.PaymentMethodLookupId, r.PaymentTermLookupId, r.ClientPaymentTermLookupId }).Where(i => i is not null).Select(i => i!.Value)
            .Distinct().ToList();
        var lookupRows = lookupIds.Count == 0 ? new Dictionary<int, (string Code, string Label)>()
            : (await db.LookupCodes.AsNoTracking().IgnoreQueryFilters().Where(l => lookupIds.Contains(l.LookupCodeId)).Select(l => new { l.LookupCodeId, l.InternalCode, l.LabelJson })
                .ToListAsync(ct)).ToDictionary(l => l.LookupCodeId, l => (Code: l.InternalCode, Label: MultilingualText.Resolve(l.LabelJson, T.Lang)));
        string? CodeOf(int? id) => id is int i && lookupRows.TryGetValue(i, out var v) ? v.Code : null;
        string? LabelOf(int? id) => id is int i && lookupRows.TryGetValue(i, out var v) ? v.Label : null;
        var noTerm = string.Equals(T.Lang, "en", StringComparison.OrdinalIgnoreCase) ? "no payment term" : P.NoClientTermLabel;
        var orderIds = rows.Select(r => r.SalesOrderId).Distinct().ToList();
        var orders = await db.Set<SalesOrder>().AsNoTracking().Where(o => orderIds.Contains(o.SalesOrderId)).Select(o => new { o.SalesOrderId, o.PublicId, o.Number, o.StatusCodeId })
            .ToDictionaryAsync(o => o.SalesOrderId, ct);
        var clientIds = rows.Select(r => r.ClientId).Distinct().ToList();
        var clients = await db.Set<Client>().AsNoTracking().Where(c => clientIds.Contains(c.ClientId)).Select(c => new { c.ClientId, c.PublicId, c.Code, c.Name })
            .ToDictionaryAsync(c => c.ClientId, ct);
        var statuses = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == SalesCodes.StatusDomain).ToDictionaryAsync(s => s.StatusCodeId, s => s.InternalCode, ct);
        var names = await SalesAuthQueries.UserNamesAsync(db, rows.Select(r => r.RequestedBy).Concat(rows.Where(r => r.DecidedBy != null).Select(r => r.DecidedBy!.Value)), ct);
        var promiseIds = rows.Where(r => r.ClientAuthorizationId != null).Select(r => r.ClientAuthorizationId!.Value).Distinct().ToList();
        var promises = promiseIds.Count == 0 ? new Dictionary<int, Guid>()
            : await db.Set<ClientOverdueAuthorization>().AsNoTracking().Where(a => promiseIds.Contains(a.ClientOverdueAuthorizationId))
                .ToDictionaryAsync(a => a.ClientOverdueAuthorizationId, a => a.PublicId, ct);
        return rows.Select(r =>
        {
            var o = orders[r.SalesOrderId];
            var c = clients[r.ClientId];
            var pending = r.Status == SalesAuthCodes.Pending;
            var payment = P.IsPaymentTerm(r.Kind);
            var exceeds = !payment && A.ExceedsLimit(r.OrderTotal, myLimit);   // el tope es del vencido; el cambio de término no tiene tope
            var decides = CanDecide(r.Kind, hasOverride, hasPay);
            var clientLabel = payment ? (LabelOf(r.ClientPaymentTermLookupId) ?? noTerm) : null;
            return new SalesAuthRequestListItemDto(r.PublicId, r.Kind, r.Status, o.PublicId, o.Number, statuses.GetValueOrDefault(o.StatusCodeId) ?? string.Empty, c.PublicId, c.Code,
                c.Name, r.OrderTotal, r.OverdueAmount, r.OldestDaysOverdue, r.RequestNote, r.RequestedBy, names.GetValueOrDefault(r.RequestedBy), r.RequestedAtUtc,
                r.ExpiresAtUtc, r.DecidedBy, r.DecidedBy is int d ? names.GetValueOrDefault(d) : null, r.DecidedAtUtc, r.DecisionNote,
                r.ClientAuthorizationId is int pid ? promises.GetValueOrDefault(pid) : null, r.RequestedBy == me, decides && pending && !exceeds,
                decides && pending && exceeds, pending && (r.RequestedBy == me || decides),
                CodeOf(r.PaymentMethodLookupId), CodeOf(r.PaymentTermLookupId),
                payment ? P.PaymentLabel(LabelOf(r.PaymentMethodLookupId), LabelOf(r.PaymentTermLookupId)) : null, CodeOf(r.ClientPaymentTermLookupId), clientLabel);
        }).ToList();
    }

    // ================================================================ avisos

    /// <summary>
    /// La regla de aviso que administra Teikem para el evento (ScopeKey propio): campana (APP) y correo, con el destinatario del evento. Se crea sola la primera vez
    /// (activa); si ya existe no se toca (el administrador la puede ajustar o apagar). Sin publicador de avisos no hace nada.
    /// </summary>
    private async Task EnsureRuleAsync(string eventCode, CancellationToken ct)
    {
        if (notifications is null) return;
        var def = catalog.Find(eventCode) ?? throw new InvalidOperationException($"Falta el evento {eventCode}.");
        await SalesAuthNoticeRules.EnsureAsync(db, T.RequireTenantId(), tenant.UserId, def, ct);
    }

    /// <summary>«Hay una orden por autorizar» (dentro de la transacción de pedir): una vez por solicitud.</summary>
    private async Task PublishRequestedAsync(SalesOrderAuthRequest r, SalesOrder order, CancellationToken ct)
    {
        if (notifications is null) return;
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == r.ClientId).Select(c => c.Name).FirstOrDefaultAsync(ct) ?? string.Empty;
        var seller = (await SalesAuthQueries.UserNamesAsync(db, new[] { r.RequestedBy }, ct)).GetValueOrDefault(r.RequestedBy) ?? string.Empty;
        await notifications.PublishAsync(SalesAuthEventCodes.Requested, new Dictionary<string, string?>
        {
            ["orderNumber"] = order.Number, ["client"] = client, ["total"] = A.Money(r.OrderTotal), ["requestPublicId"] = r.PublicId.ToString("N"),
            ["orderPublicId"] = order.PublicId.ToString("N"), ["overdue"] = A.Money(r.OverdueAmount),
            ["oldestDays"] = (r.OldestDaysOverdue ?? 0).ToString(CultureInfo.InvariantCulture), ["seller"] = seller, ["note"] = r.RequestNote ?? string.Empty,
            ["expiresAt"] = r.ExpiresAtUtc.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture) + " UTC", ["scopeKey"] = RequestedScopeKey,
        }, $"AUTHREQ-{r.PublicId:N}", ct);
    }

    /// <summary>Al vendedor: autorizada, rechazada o caducada (dentro de la transacción de quien decide): una vez por solicitud.</summary>
    private async Task PublishDecidedAsync(SalesOrderAuthRequest r, CancellationToken ct)
    {
        if (notifications is null) return;
        var order = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.SalesOrderId == r.SalesOrderId).Select(o => new { o.Number, o.PublicId }).FirstAsync(ct);
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == r.ClientId).Select(c => c.Name).FirstOrDefaultAsync(ct) ?? string.Empty;
        var by = r.DecidedBy is int d ? (await SalesAuthQueries.UserNamesAsync(db, new[] { d }, ct)).GetValueOrDefault(d) ?? string.Empty : string.Empty;
        var eventCode = SalesAuthEventCodes.DecidedOf(r.Kind);   // 2026-12-15: el del cambio de término de pago tiene su propio evento
        await notifications.PublishAsync(eventCode, new Dictionary<string, string?>
        {
            ["orderNumber"] = order.Number, ["client"] = client, ["total"] = A.Money(r.OrderTotal), ["requestPublicId"] = r.PublicId.ToString("N"),
            ["orderPublicId"] = order.PublicId.ToString("N"), ["result"] = r.Status, ["resultCode"] = r.Status, ["decidedBy"] = by, ["detail"] = r.DecisionNote ?? string.Empty,
            ["requestedTerm"] = P.IsPaymentTerm(r.Kind) ? await SalesAuthQueries.PaymentLabelAsync(db, r.PaymentMethodLookupId, r.PaymentTermLookupId, "es", ct) : string.Empty,
            ["scopeKey"] = SalesAuthNoticeRules.ScopeKeyOf(eventCode),
        }, $"{(P.IsPaymentTerm(r.Kind) ? "PAYTERMDEC" : "AUTHDEC")}-{r.PublicId:N}", ct);
    }
}
