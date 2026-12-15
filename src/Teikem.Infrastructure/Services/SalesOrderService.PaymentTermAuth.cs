using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence;
using P = Teikem.Domain.Sales.SalesPaymentTermAuthRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-15 (requerimiento 2 del plan de ventas y rutas, «Cambio de término de pago y autorización») — lo que la orden de venta necesita de la solicitud
/// PAYMENT_TERM (reglas en <see cref="SalesPaymentTermAuthRules"/>):
/// <list type="bullet">
/// <item>Al SOLICITAR (POST /request, «Enviar pedido», pedidos sin conexión, autorizar un vencido): si la forma de pago es distinta de la del perfil del cliente y quien
/// somete no tiene sales.payment.approve, la orden se solicita igual (reserva) y queda una solicitud PENDING en la misma transacción, con el aviso a quienes aprueban.</item>
/// <item>Al MODIFICAR la forma de pago de una orden solicitada (Lote 249): se crea, se reemplaza o se retira la solicitud (<see cref="SalesPaymentTermAuthRules.Sync"/>).</item>
/// <item>Mientras está pendiente la orden no se despacha (recolección), no sale en el tablero de despacho ni se factura.</item>
/// <item>Rechazar, caducar o retirar la devuelve a la forma de pago del cliente (<see cref="RevertPaymentToClientAsync"/>) con el comentario en la bitácora.</item>
/// </list>
/// </summary>
public sealed partial class SalesOrderService
{
    // ---------------------------------------------------------------- reglas de aviso (fuera de la transacción)

    /// <summary>Las reglas administradas de los avisos del cambio de término (pedido y resuelto), una vez por compañía. Fuera de una transacción y sin cambios pendientes.</summary>
    private async Task EnsurePaymentTermRulesAsync(CancellationToken ct)
    {
        if (notifications is null || db.Database.CurrentTransaction is not null || db.ChangeTracker.HasChanges() || tenant.TenantId is not int tenantId) return;
        var events = new SalesAuthEventProvider().Events.ToList();
        foreach (var code in new[] { SalesAuthEventCodes.PaymentTermRequested, SalesAuthEventCodes.PaymentTermDecided })
            await SalesAuthNoticeRules.EnsureAsync(db, tenantId, tenant.UserId, events.FirstOrDefault(e => e.Code == code), ct);
    }

    // ---------------------------------------------------------------- abrir, reemplazar y retirar

    /// <summary>Los códigos de la forma de pago de la orden y del perfil del cliente, y si son distintos (la regla del Lote 271).</summary>
    private async Task<(string? ClientTerm, int? ClientTermId, bool Differs)> PaymentVsClientAsync(SalesOrder order, CancellationToken ct)
    {
        var clientTermId = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == order.ClientId).Select(c => c.PaymentTermLookupId).FirstOrDefaultAsync(ct);
        var clientTerm = clientTermId is int ct1 ? (await lookups.GetAsync(ct1, ct))?.InternalCode : null;
        var method = order.PaymentMethodLookupId is int m ? (await lookups.GetAsync(m, ct))?.InternalCode : null;
        var term = order.PaymentTermLookupId is int t ? (await lookups.GetAsync(t, ct))?.InternalCode : null;
        return (clientTerm, clientTermId, SalesPaymentLoosenRules.DiffersFromClient(clientTerm, method, term));
    }

    /// <summary>
    /// Dentro de la transacción de SOLICITAR, con la orden rastreada y ya solicitada: abre la solicitud PAYMENT_TERM si hace falta. Al autorizar un vencido
    /// (<paramref name="approval"/>) la pide a nombre del vendedor que pidió esa autorización y nunca se da por aprobada sola.
    /// </summary>
    private async Task OpenPaymentTermOnRequestAsync(SalesOrder order, SalesAuthApproval? approval, CancellationToken ct)
    {
        if (order.ParentSalesOrderId is not null) return;
        var (_, clientTermId, differs) = await PaymentVsClientAsync(order, ct);
        if (!differs) return;
        var canApprove = approval is null && await permissions.HasPermissionAsync(PermissionCatalog.SalesPaymentApprove, ct);
        if (!P.NeedsAuthorization(differs, order.ParentSalesOrderId is not null, canApprove)) return;
        var requester = approval?.RequesterId ?? tenant.UserId;
        if (requester is not int requestedBy) return;
        await AddPaymentTermRequestAsync(order, clientTermId, requestedBy, ct);
    }

    /// <summary>
    /// Después de guardar una MODIFICACIÓN que tocó la forma de pago de una orden solicitada (dentro de la transacción de quien modifica): crea, reemplaza o retira la
    /// solicitud del cambio de término. Guarda lo suyo.
    /// </summary>
    private async Task SyncPaymentTermAfterChangeAsync(SalesOrder order, CancellationToken ct)
    {
        if (order.ParentSalesOrderId is not null || tenant.UserId is not int me) return;
        var (_, clientTermId, differs) = await PaymentVsClientAsync(order, ct);
        var pending = await db.Set<SalesOrderAuthRequest>().AsTracking()
            .FirstOrDefaultAsync(r => r.SalesOrderId == order.SalesOrderId && r.Kind == SalesAuthCodes.KindPaymentTerm && r.Status == SalesAuthCodes.Pending, ct);
        var same = pending is not null && pending.PaymentMethodLookupId == order.PaymentMethodLookupId && pending.PaymentTermLookupId == order.PaymentTermLookupId;
        var canApprove = await permissions.HasPermissionAsync(PermissionCatalog.SalesPaymentApprove, ct);
        var action = P.Sync(pending is not null, same, differs, canApprove);
        if (action == P.SyncAction.None) return;
        if (pending is not null && action is P.SyncAction.Withdraw or P.SyncAction.Replace)
        {
            pending.Status = SalesAuthCodes.Withdrawn;
            pending.DecidedAtUtc = DateTime.UtcNow;
            pending.DecidedBy = me;
            pending.DecisionNote = P.AutoWithdrawNote(action, canApprove);
            await db.SaveGuardedAsync(SalesRules.Concurrency, ct);   // primero se cierra la anterior (índice único de la pendiente)
        }
        if (action is P.SyncAction.Create or P.SyncAction.Replace)
        {
            await AddPaymentTermRequestAsync(order, clientTermId, me, ct);
            await db.SaveGuardedAsync(SalesAuthRules.AlreadyPendingMessage, ct);
        }
    }

    /// <summary>La solicitud PENDING con la foto de hoy (forma pedida, término del cliente, total, motivo) y el aviso a quienes aprueban. No guarda.</summary>
    private async Task AddPaymentTermRequestAsync(SalesOrder order, int? clientTermId, int requestedBy, CancellationToken ct)
    {
        var hours = await db.Tenants.AsNoTracking().Where(t => t.TenantId == order.TenantId).Select(t => t.AuthRequestExpiryHours).FirstOrDefaultAsync(ct);
        var now = DateTime.UtcNow;
        var row = new SalesOrderAuthRequest
        {
            PublicId = Guid.NewGuid(), TenantId = order.TenantId, SalesOrderId = order.SalesOrderId, ClientId = order.ClientId, Kind = SalesAuthCodes.KindPaymentTerm,
            Status = SalesAuthCodes.Pending, RequestedBy = requestedBy, RequestedAtUtc = now, RequestNote = order.PaymentChangeNote, OverdueAmount = 0m,
            OrderTotal = TotalForAuthorization(order), ExpiresAtUtc = SalesAuthRules.ExpiresAt(now, hours),
            PaymentMethodLookupId = order.PaymentMethodLookupId, PaymentTermLookupId = order.PaymentTermLookupId, ClientPaymentTermLookupId = clientTermId,
        };
        db.Set<SalesOrderAuthRequest>().Add(row);
        if (notifications is null) return;
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == order.ClientId).Select(c => c.Name).FirstOrDefaultAsync(ct) ?? string.Empty;
        var seller = (await SalesAuthQueries.UserNamesAsync(db, new[] { requestedBy }, ct)).GetValueOrDefault(requestedBy) ?? string.Empty;
        await notifications.PublishAsync(SalesAuthEventCodes.PaymentTermRequested, new Dictionary<string, string?>
        {
            ["orderNumber"] = order.Number, ["client"] = client, ["total"] = SalesAuthRules.Money(row.OrderTotal), ["requestPublicId"] = row.PublicId.ToString("N"),
            ["orderPublicId"] = order.PublicId.ToString("N"), ["seller"] = seller, ["note"] = row.RequestNote ?? string.Empty,
            ["requestedTerm"] = await SalesAuthQueries.PaymentLabelAsync(db, row.PaymentMethodLookupId, row.PaymentTermLookupId, "es", ct),
            ["clientTerm"] = await ClientTermLabelAsync(clientTermId, "es", ct),
            ["expiresAt"] = row.ExpiresAtUtc.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture) + " UTC", ["scopeKey"] = SalesAuthNoticeRules.PaymentTermRequestedScopeKey,
        }, $"PAYTERMREQ-{row.PublicId:N}", ct);
    }

    private async Task<string> ClientTermLabelAsync(int? clientTermId, string lang, CancellationToken ct)
    {
        var label = await SalesAuthQueries.PaymentLabelAsync(db, null, clientTermId, lang, ct);
        return label.Length > 0 ? label : lang == "en" ? "no payment term" : P.NoClientTermLabel;
    }

    // ---------------------------------------------------------------- volver a la forma de pago del cliente

    /// <summary>Qué pasó con la solicitud al volver a la forma del cliente (el comentario de la bitácora de la orden).</summary>
    internal enum PaymentRevertReason { Rejected, Expired, Withdrawn }

    /// <summary>
    /// Rechazada, caducada o retirada: la orden (rastreada, dentro de la transacción de quien decide) vuelve a la forma de pago del perfil del cliente de HOY
    /// (SalesPaymentRules.Prefill; un cliente sin término queda sin forma), sin marca de cambio ni motivo; la consignación solo se queda si vuelve a Consignación.
    /// El comentario va como motivo ($reason) de la bitácora de la orden en el próximo guardado. No guarda.
    /// </summary>
    internal async Task RevertPaymentToClientAsync(SalesOrderAuthRequest request, PaymentRevertReason reason, string? who, string? note, CancellationToken ct)
    {
        var order = await db.Set<SalesOrder>().AsTracking().FirstAsync(o => o.SalesOrderId == request.SalesOrderId, ct);
        var clientTermId = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == order.ClientId).Select(c => c.PaymentTermLookupId).FirstOrDefaultAsync(ct);
        var clientTerm = clientTermId is int cid ? (await lookups.GetAsync(cid, ct))?.InternalCode : null;
        var (method, term) = P.RevertTarget(clientTerm);
        order.PaymentMethodLookupId = method is null ? null : await lookups.TryGetIdAsync(SalesPaymentMethods.Domain, method, ct);
        order.PaymentTermLookupId = term is null ? null : await lookups.TryGetIdAsync(LookupDomains.PaymentTerm, term, ct);
        order.PaymentChanged = false;
        order.PaymentChangeNote = null;
        order.IsConsignment = P.KeepConsignment(order.IsConsignment, method);
        var requested = await SalesAuthQueries.PaymentLabelAsync(db, request.PaymentMethodLookupId, request.PaymentTermLookupId, "es", ct);
        var client = await ClientTermLabelAsync(clientTermId, "es", ct);
        db.AuditNote = reason switch
        {
            PaymentRevertReason.Rejected => P.RejectedAudit(requested, who ?? string.Empty, note ?? string.Empty, client),
            PaymentRevertReason.Expired => P.ExpiredAudit(requested, client),
            _ => P.WithdrawnAudit(requested, client),
        };
    }

    // ---------------------------------------------------------------- lo que ve la orden

    /// <summary>Las órdenes (de la lista) que esperan la autorización del cambio de término de pago.</summary>
    private async Task<HashSet<int>> AwaitingPaymentTermAsync(IReadOnlyCollection<int> orderIds, CancellationToken ct)
    {
        if (orderIds.Count == 0) return new HashSet<int>();
        var ids = orderIds.ToList();
        return (await SalesAuthQueries.AwaitingPaymentTerm(db).Where(id => ids.Contains(id)).ToListAsync(ct)).ToHashSet();
    }

    /// <summary>La solicitud del cambio de término de pago más reciente de cada orden (para el detalle), con las etiquetas en el idioma de la persona.</summary>
    private async Task<Dictionary<int, SalesOrderAuthStateDto>> PaymentTermStatesAsync(IReadOnlyCollection<int> orderIds, CancellationToken ct)
    {
        if (orderIds.Count == 0) return new Dictionary<int, SalesOrderAuthStateDto>();
        var ids = orderIds.ToList();
        var rows = await db.Set<SalesOrderAuthRequest>().AsNoTracking().Where(r => ids.Contains(r.SalesOrderId) && r.Kind == SalesAuthCodes.KindPaymentTerm).ToListAsync(ct);
        if (rows.Count == 0) return new Dictionary<int, SalesOrderAuthStateDto>();
        var latest = rows.GroupBy(r => r.SalesOrderId).Select(g => g.OrderByDescending(r => r.SalesOrderAuthRequestId).First()).ToList();
        var names = await SalesAuthQueries.UserNamesAsync(db, latest.Select(r => r.RequestedBy).Concat(latest.Where(r => r.DecidedBy != null).Select(r => r.DecidedBy!.Value)), ct);
        var result = new Dictionary<int, SalesOrderAuthStateDto>();
        foreach (var r in latest)
        {
            var method = r.PaymentMethodLookupId is int m ? (await lookups.GetAsync(m, ct))?.InternalCode : null;
            var term = r.PaymentTermLookupId is int t ? (await lookups.GetAsync(t, ct))?.InternalCode : null;
            result[r.SalesOrderId] = new SalesOrderAuthStateDto(r.PublicId, r.Status, r.RequestedAtUtc, r.ExpiresAtUtc, r.RequestedBy, names.GetValueOrDefault(r.RequestedBy),
                r.RequestNote, r.OrderTotal, r.DecidedAtUtc, r.DecidedBy is int d ? names.GetValueOrDefault(d) : null, r.DecisionNote,
                SalesAuthCodes.KindPaymentTerm, method, term, await SalesAuthQueries.PaymentLabelAsync(db, r.PaymentMethodLookupId, r.PaymentTermLookupId, T.Lang, ct),
                await ClientTermLabelAsync(r.ClientPaymentTermLookupId, T.Lang, ct));
        }
        return result;
    }
}
