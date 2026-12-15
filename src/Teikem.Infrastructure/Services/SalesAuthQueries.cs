using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using A = Teikem.Domain.Sales.SalesAuthRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 258 — 422 overdue_authorization_limit_exceeded: lo que se autoriza (el total de UNA orden o el monto de UNA promesa de pago) pasa del tope de quien autoriza.
/// Errors {kind: ORDER | PROMISE, amount, limit}. La solicitud, si la hay, sigue pendiente para otra persona.
/// </summary>
public sealed class OverdueLimitExceededException : TeikemException
{
    public const string ErrorCode = "overdue_authorization_limit_exceeded";
    public const string KindOrder = "ORDER";
    public const string KindPromise = "PROMISE";

    public OverdueLimitExceededException(string kind, decimal amount, decimal limit)
        : base(kind == KindPromise ? A.PromiseLimitMessage(amount, limit) : A.OrderLimitMessage(amount, limit), 422, ErrorCode)
    {
        Errors = new Dictionary<string, string[]>
        {
            ["kind"] = [kind],
            ["amount"] = [A.Money(amount)],
            ["limit"] = [A.Money(limit)],
        };
    }
}

/// <summary>Una persona que recibe el aviso de «orden por autorizar» (ya sin repetir usuarios ni correos).</summary>
public sealed record SalesAuthNoticePerson(int UserId, string? Name, string? Email, string? Phone);

/// <summary>
/// Lote 258 — consultas compartidas de la autorización de ventas con vencido (sin DI propio: las usan la orden de venta, el servicio de autorizaciones, el resumen del
/// cliente y el contenido de los avisos). Todo filtrado por la compañía de la sesión (filtro de tenant) y, donde se pasa, por TenantId explícito.
/// </summary>
public static class SalesAuthQueries
{
    /// <summary>La solicitud PENDING de la orden de esa clase (por omisión, la del vencido; null = no tiene).</summary>
    public static Task<SalesOrderAuthRequest?> PendingAsync(TeikemDbContext db, int salesOrderId, CancellationToken ct, string kind = SalesAuthCodes.KindOverdue)
        => db.Set<SalesOrderAuthRequest>().AsNoTracking()
            .FirstOrDefaultAsync(r => r.SalesOrderId == salesOrderId && r.Kind == kind && r.Status == SalesAuthCodes.Pending, ct);

    /// <summary>
    /// 409 si la orden espera autorización por vencido: no se edita ni se solicita hasta que se retire, se rechace, caduque o se autorice. (La del cambio de término
    /// de pago no bloquea editar: solo existe en órdenes ya solicitadas.)
    /// </summary>
    public static async Task EnsureNotAwaitingAsync(TeikemDbContext db, int salesOrderId, CancellationToken ct)
    {
        if (await db.Set<SalesOrderAuthRequest>().AsNoTracking()
                .AnyAsync(r => r.SalesOrderId == salesOrderId && r.Kind == SalesAuthCodes.KindOverdue && r.Status == SalesAuthCodes.Pending, ct))
            throw new ConflictException(A.LockedMessage);
    }

    /// <summary>
    /// 2026-12-15: los ids de las órdenes que esperan la autorización del cambio de término de pago (PAYMENT_TERM PENDING), como subconsulta componible:
    /// <c>!SalesAuthQueries.AwaitingPaymentTerm(db).Contains(o.SalesOrderId)</c> deja fuera del despacho y de la facturación a las que esperan.
    /// </summary>
    public static IQueryable<int> AwaitingPaymentTerm(TeikemDbContext db)
        => db.Set<SalesOrderAuthRequest>().AsNoTracking().Where(r => r.Kind == SalesAuthCodes.KindPaymentTerm && r.Status == SalesAuthCodes.Pending)
            .Select(r => r.SalesOrderId);

    /// <summary>El tope de autorización del usuario en la compañía de la sesión (null = sin tope o sin usuario).</summary>
    public static async Task<decimal?> LimitOfAsync(TeikemDbContext db, int? userId, CancellationToken ct)
    {
        if (userId is not int uid) return null;
        return await db.Set<UserOverdueAuthLimit>().AsNoTracking().Where(l => l.UserId == uid && l.IsActive).Select(l => (decimal?)l.MaxAmount).FirstOrDefaultAsync(ct);
    }

    /// <summary>422 overdue_authorization_limit_exceeded si <paramref name="amount"/> pasa del tope de <paramref name="userId"/> (sin tope = pasa siempre).</summary>
    public static async Task EnsureWithinLimitAsync(TeikemDbContext db, int? userId, string kind, decimal amount, CancellationToken ct)
    {
        var limit = await LimitOfAsync(db, userId, ct);
        if (A.ExceedsLimit(amount, limit)) throw new OverdueLimitExceededException(kind, amount, limit!.Value);
    }

    /// <summary>La promesa de pago ABIERTA del cliente (sin revocar; la vigente si su fecha «hasta» es hoy o después). null = no tiene.</summary>
    public static Task<ClientOverdueAuthorization?> OpenPromiseAsync(TeikemDbContext db, int clientId, CancellationToken ct)
        => db.Set<ClientOverdueAuthorization>().AsNoTracking().Where(a => a.ClientId == clientId && a.IsActive && a.RevokedAtUtc == null)
            .OrderByDescending(a => a.ClientOverdueAuthorizationId).FirstOrDefaultAsync(ct);

    /// <summary>La promesa de pago VIGENTE del cliente hoy (abierta y con su fecha «hasta» hoy o después). null = no tiene.</summary>
    public static async Task<ClientOverdueAuthorization?> CurrentPromiseAsync(TeikemDbContext db, int clientId, DateOnly today, CancellationToken ct)
    {
        var open = await OpenPromiseAsync(db, clientId, ct);
        return open is not null && A.IsCurrent(open.IsActive, open.RevokedAtUtc, open.ValidUntil, today) ? open : null;
    }

    /// <summary>Las promesas de pago como DTO (con los nombres de cliente, de quién la dio y de quién la revocó), en el mismo orden.</summary>
    public static async Task<List<ClientOverdueAuthorizationDto>> PromiseDtosAsync(TeikemDbContext db, ITenantClock clock, IReadOnlyList<ClientOverdueAuthorization> rows,
        CancellationToken ct)
    {
        if (rows.Count == 0) return new List<ClientOverdueAuthorizationDto>();
        var clientIds = rows.Select(r => r.ClientId).Distinct().ToList();
        var clients = await db.Set<Client>().AsNoTracking().Where(c => clientIds.Contains(c.ClientId)).Select(c => new { c.ClientId, c.PublicId, c.Name })
            .ToDictionaryAsync(c => c.ClientId, ct);
        var names = await UserNamesAsync(db, rows.Select(r => r.GrantedBy).Concat(rows.Where(r => r.RevokedBy != null).Select(r => r.RevokedBy!.Value)), ct);
        var today = clock.Today;
        return rows.Select(r =>
        {
            var c = clients.GetValueOrDefault(r.ClientId);
            DateOnly? revokedDay = r.RevokedAtUtc is DateTime at ? clock.DayOf(at) : null;
            return new ClientOverdueAuthorizationDto(r.PublicId, c?.PublicId ?? Guid.Empty, c?.Name ?? string.Empty, r.ValidUntil, r.MaxAmount, r.UsedAmount,
                A.Remaining(r.MaxAmount, r.UsedAmount), A.PromiseStatus(r.RevokedAtUtc, revokedDay, r.ValidUntil, today),
                A.IsCurrent(r.IsActive, r.RevokedAtUtc, r.ValidUntil, today), r.Note, r.GrantedBy, names.GetValueOrDefault(r.GrantedBy), r.GrantedAtUtc, r.RevokedAtUtc,
                r.RevokedBy, r.RevokedBy is int rb ? names.GetValueOrDefault(rb) : null, r.RevokeNote);
        }).ToList();
    }

    /// <summary>Nombre visible de los usuarios (FullName o, sin él, el correo).</summary>
    public static async Task<Dictionary<int, string>> UserNamesAsync(TeikemDbContext db, IEnumerable<int> ids, CancellationToken ct)
    {
        var list = ids.Distinct().ToList();
        if (list.Count == 0) return new Dictionary<int, string>();
        return await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName ?? u.Email ?? string.Empty, ct);
    }

    /// <summary>
    /// Las personas ACTIVAS de la compañía (usuario activo, membresía ACTIVE) con el permiso orders.overdue_override, por un rol activo de la compañía o directo. Ordenadas
    /// por id.
    /// </summary>
    public static Task<List<int>> AuthorizerIdsAsync(TeikemDbContext db, int tenantId, CancellationToken ct)
        => HoldersOfAsync(db, tenantId, PermissionCatalog.OrdersOverdueOverride, ct);

    /// <summary>Las personas ACTIVAS de la compañía con el permiso <paramref name="code"/> (por un rol activo de la compañía o directo), ordenadas por id.</summary>
    public static async Task<List<int>> HoldersOfAsync(TeikemDbContext db, int tenantId, string code, CancellationToken ct)
    {
        var viaRoles = await db.AppUserRoles.AsNoTracking().IgnoreQueryFilters()
            .Where(ur => ur.TenantId == tenantId && ur.Role!.IsActive && ur.Role.Permissions.Any(rp => rp.Permission!.Code == code))
            .Select(ur => ur.UserId).ToListAsync(ct);
        var direct = await db.UserPermissions.AsNoTracking().IgnoreQueryFilters().Where(up => up.TenantId == tenantId && up.Permission!.Code == code)
            .Select(up => up.UserId).ToListAsync(ct);
        var ids = viaRoles.Concat(direct).Distinct().ToList();
        var active = await SalesSellerQueries.ActiveMemberIdsAsync(db, tenantId, ids, ct);
        return ids.Where(active.Contains).OrderBy(i => i).ToList();
    }

    /// <summary>
    /// A quién le llega «hay una orden por autorizar» (decisión 3 de Luis): quienes tienen orders.overdue_override ∪ las personas de la ruta del cliente (titular y
    /// apoyo vigentes de su ruta efectiva, y su vendedor preferido, como SalesSellerQueries.NoticeUsersAsync), tengan o no el permiso. SIN repetir: una persona de los
    /// dos grupos recibe UN aviso, y dos usuarios con el mismo correo (sin distinguir mayúsculas) tampoco duplican (gana el primero: los autorizadores primero).
    /// </summary>
    public static async Task<IReadOnlyList<SalesAuthNoticePerson>> NoticeRecipientsAsync(TeikemDbContext db, int tenantId, int clientId, CancellationToken ct)
    {
        var authorizers = await AuthorizerIdsAsync(db, tenantId, ct);
        var route = await SalesSellerQueries.NoticeUsersAsync(db, tenantId, clientId, ct);
        var ids = authorizers.Concat(route).ToList();
        if (ids.Count == 0) return Array.Empty<SalesAuthNoticePerson>();
        var wanted = ids.Distinct().ToList();
        var users = await db.Users.AsNoTracking().Where(u => wanted.Contains(u.Id)).Select(u => new { u.Id, u.FullName, u.Email, u.PhoneNumber })
            .ToDictionaryAsync(u => u.Id, ct);
        var distinct = A.DistinctRecipients(ids.Where(users.ContainsKey).Select(id => new SalesAuthRecipient(id, users[id].Email)));
        return distinct.Select(r =>
        {
            var u = users[r.UserId];
            return new SalesAuthNoticePerson(u.Id, string.IsNullOrWhiteSpace(u.FullName) ? u.Email : u.FullName.Trim(), u.Email, u.PhoneNumber);
        }).ToList();
    }

    /// <summary>
    /// 2026-12-15 — a quién le llega «hay un cambio de término de pago por aprobar»: las personas activas con sales.payment.approve, sin repetir usuarios ni correos.
    /// </summary>
    public static async Task<IReadOnlyList<SalesAuthNoticePerson>> PaymentTermApproversAsync(TeikemDbContext db, int tenantId, CancellationToken ct)
    {
        var ids = await HoldersOfAsync(db, tenantId, PermissionCatalog.SalesPaymentApprove, ct);
        if (ids.Count == 0) return Array.Empty<SalesAuthNoticePerson>();
        var users = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).Select(u => new { u.Id, u.FullName, u.Email, u.PhoneNumber }).ToDictionaryAsync(u => u.Id, ct);
        return A.DistinctRecipients(ids.Where(users.ContainsKey).Select(id => new SalesAuthRecipient(id, users[id].Email))).Select(r =>
        {
            var u = users[r.UserId];
            return new SalesAuthNoticePerson(u.Id, string.IsNullOrWhiteSpace(u.FullName) ? u.Email : u.FullName.Trim(), u.Email, u.PhoneNumber);
        }).ToList();
    }

    /// <summary>
    /// 2026-12-15 — la etiqueta de una forma de pago en el idioma dado («Crédito (30 días)», «Contra entrega: cheque»; vacía sin forma) leyendo LookupCode por id.
    /// </summary>
    public static async Task<string> PaymentLabelAsync(TeikemDbContext db, int? methodLookupId, int? termLookupId, string lang, CancellationToken ct)
    {
        var ids = new[] { methodLookupId, termLookupId }.Where(i => i is not null).Select(i => i!.Value).ToList();
        if (ids.Count == 0) return string.Empty;
        var labels = await db.LookupCodes.AsNoTracking().IgnoreQueryFilters().Where(l => ids.Contains(l.LookupCodeId)).ToDictionaryAsync(l => l.LookupCodeId, l => l.LabelJson, ct);
        string? Label(int? id) => id is int i && labels.TryGetValue(i, out var j) ? Teikem.Domain.Common.MultilingualText.Resolve(j, lang) : null;
        return SalesPaymentTermAuthRules.PaymentLabel(Label(methodLookupId), Label(termLookupId));
    }

    /// <summary>Monto con el formato de los mensajes («0.00»).</summary>
    public static string Money(decimal amount) => A.Money(amount);

    /// <summary>Días como texto invariante.</summary>
    public static string Days(int? days) => (days ?? 0).ToString(CultureInfo.InvariantCulture);
}
