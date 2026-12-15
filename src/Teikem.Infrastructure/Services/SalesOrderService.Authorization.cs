using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 258 — lo que la orden de venta necesita de la autorización por vencido: una orden con solicitud pendiente no se edita ni se solicita por la vía normal (409);
/// autorizar la solicita sola (<see cref="RequestApprovedAsync"/>, en la misma transacción que marca la solicitud); una promesa de pago vigente que la cubre la deja pasar
/// y se consume con un UPDATE atómico; cancelar la orden retira su solicitud pendiente; el detalle y la lista dicen si espera autorización.
/// </summary>
public sealed partial class SalesOrderService
{
    /// <summary>
    /// Lote 258 — la orden se solicita porque se autorizó su solicitud: RequesterName = quién la pidió (va en el historial); OnRequestedAsync corre dentro de la
    /// transacción de solicitar, con la orden ya reservada y antes de guardar (marca la solicitud, crea la promesa y publica el aviso).
    /// </summary>
    /// <remarks>2026-12-15: RequesterId = el vendedor que pidió la autorización (si la orden trae un término de pago distinto, el cambio se pide a su nombre).</remarks>
    public sealed record SalesAuthApproval(string RequesterName, Func<SalesOrder, CancellationToken, Task> OnRequestedAsync, int? RequesterId = null);

    /// <summary>Lote 258 — solicita la orden autorizada (mismas reglas de inventario y crédito que POST /request).</summary>
    internal Task<SalesOrderDto> RequestApprovedAsync(Guid publicId, SalesOrderRequestRequest req, SalesAuthApproval approval, CancellationToken ct)
        => RequestAsync(publicId, req, ct, null, approval);

    /// <summary>El total de la orden con el envío y su IVU (lo que se compara con el tope de quien autoriza).</summary>
    internal static decimal TotalForAuthorization(SalesOrder order) => Math.Round(TotalOf(order), 2, MidpointRounding.AwayFromZero);

    /// <summary>
    /// Suma el total de la orden a lo usado de la promesa con un UPDATE atómico (solo si sigue vigente y le alcanza). Si otra orden la consumió entre la foto y la
    /// transacción, la orden vuelve a quedar bloqueada (422 overdue_blocked) y no se reserva nada.
    /// </summary>
    private async Task ConsumePromiseAsync(SalesOrder order, ClientOverdueAuthorization promise, decimal total, ArGuardEvaluation eval, CancellationToken ct)
    {
        var today = clock.Today;
        var (id, clientId) = (promise.ClientOverdueAuthorizationId, order.ClientId);
        var rows = await db.Set<ClientOverdueAuthorization>()
            .Where(a => a.ClientOverdueAuthorizationId == id && a.ClientId == clientId && a.IsActive && a.RevokedAtUtc == null && a.ValidUntil >= today
                && a.UsedAmount + total <= a.MaxAmount)
            .ExecuteUpdateAsync(u => u.SetProperty(a => a.UsedAmount, a => a.UsedAmount + total), ct);
        if (rows == 0)
            throw new OverdueBlockedException(eval.OverdueCounted, eval.OldestDays ?? 0, new OverdueBlockExtras(true, null, promise.PublicId, promise.ValidUntil, null));
    }

    /// <summary>Al cancelar la orden, su solicitud de autorización pendiente (si hay) pasa a WITHDRAWN con «La orden se canceló.» (en la transacción de cancelar).</summary>
    private async Task WithdrawAuthOnCancelAsync(SalesOrder order, CancellationToken ct)
    {
        var pending = await db.Set<SalesOrderAuthRequest>().AsTracking().Where(r => r.SalesOrderId == order.SalesOrderId && r.Status == SalesAuthCodes.Pending).ToListAsync(ct);
        foreach (var r in pending)
        {
            r.Status = SalesAuthCodes.Withdrawn;
            r.DecidedAtUtc = DateTime.UtcNow;
            r.DecidedBy = tenant.UserId;
            r.DecisionNote = SalesAuthRules.WithdrawnOnCancelNote;
        }
    }

    /// <summary>
    /// El vencido frente a la orden (availability) con lo del Lote 258: la promesa de pago vigente (si la cubre, la decisión BLOCK pasa a WARN cubierta), la solicitud
    /// pendiente y si se puede pedir autorización.
    /// </summary>
    private async Task<SalesOverdueDto> DecorateOverdueAsync(SalesOrder order, SalesOverdueDto dto, CancellationToken ct)
    {
        if (dto.Decision != Teikem.Domain.Sales.ArCodes.DecisionBlock) return dto;
        var pending = await SalesAuthQueries.PendingAsync(db, order.SalesOrderId, ct);
        var promise = await SalesAuthQueries.CurrentPromiseAsync(db, order.ClientId, clock.Today, ct);
        var covers = pending is null && promise is not null
            && SalesAuthRules.Covers(promise.IsActive, promise.RevokedAtUtc, promise.ValidUntil, promise.MaxAmount, promise.UsedAmount, clock.Today, TotalForAuthorization(order));
        return dto with
        {
            Decision = covers ? Teikem.Domain.Sales.ArCodes.DecisionWarn : dto.Decision,
            CoveredByAuthorization = covers,
            AuthorizationPublicId = promise?.PublicId,
            CanRequestAuthorization = !covers && pending is null,
            PendingRequestId = pending?.PublicId,
        };
    }

    /// <summary>Lote 258: las órdenes (de la lista) con una solicitud de autorización pendiente.</summary>
    private async Task<HashSet<int>> AwaitingAuthorizationAsync(IReadOnlyCollection<int> orderIds, CancellationToken ct)
    {
        if (orderIds.Count == 0) return new HashSet<int>();
        var ids = orderIds.ToList();
        return (await db.Set<SalesOrderAuthRequest>().AsNoTracking().Where(r => ids.Contains(r.SalesOrderId) && r.Kind == SalesAuthCodes.KindOverdue && r.Status == SalesAuthCodes.Pending)
            .Select(r => r.SalesOrderId).ToListAsync(ct)).ToHashSet();
    }

    /// <summary>Lote 258: la solicitud de autorización por vencido más reciente de cada orden (para el detalle). La del término de pago va aparte (PaymentTermStatesAsync).</summary>
    private async Task<Dictionary<int, SalesOrderAuthStateDto>> AuthorizationStatesAsync(IReadOnlyCollection<int> orderIds, CancellationToken ct)
    {
        if (orderIds.Count == 0) return new Dictionary<int, SalesOrderAuthStateDto>();
        var ids = orderIds.ToList();
        var rows = await db.Set<SalesOrderAuthRequest>().AsNoTracking().Where(r => ids.Contains(r.SalesOrderId) && r.Kind == SalesAuthCodes.KindOverdue).ToListAsync(ct);
        if (rows.Count == 0) return new Dictionary<int, SalesOrderAuthStateDto>();
        var latest = rows.GroupBy(r => r.SalesOrderId).Select(g => g.OrderByDescending(r => r.SalesOrderAuthRequestId).First()).ToList();
        var names = await SalesAuthQueries.UserNamesAsync(db, latest.Select(r => r.RequestedBy).Concat(latest.Where(r => r.DecidedBy != null).Select(r => r.DecidedBy!.Value)), ct);
        return latest.ToDictionary(r => r.SalesOrderId, r => new SalesOrderAuthStateDto(r.PublicId, r.Status, r.RequestedAtUtc, r.ExpiresAtUtc, r.RequestedBy,
            names.GetValueOrDefault(r.RequestedBy), r.RequestNote, r.OrderTotal, r.DecidedAtUtc, r.DecidedBy is int d ? names.GetValueOrDefault(d) : null, r.DecisionNote));
    }
}
