using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Exceptions;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-15 (requerimiento 12 del plan de ventas y rutas) — el pedido ligado a la visita del vendedor (SalesOrder.FieldVisitId, <see cref="SalesFieldOrderLinkRules"/>):
/// al crear, la visita que manda la app (del mismo cliente y en una jornada de quien captura; si no, 400); al solicitar, si no tiene, la del mismo cliente y vendedor
/// ese día que ya había empezado (primero la abierta). Así el informe de visitas suma la duración por pedido y cuenta las visitas sin venta.
/// </summary>
public sealed partial class SalesOrderService
{
    /// <summary>La visita que manda la app al crear el pedido (null si no manda). 400 si no es del cliente o no es una visita de quien captura.</summary>
    private async Task<int?> ResolveFieldVisitAsync(Guid? visitPublicId, int clientId, CancellationToken ct)
    {
        if (visitPublicId is not Guid g || g == Guid.Empty) return null;
        var uid = tenant.UserId;
        var id = await (from v in db.Set<SalesFieldVisit>().AsNoTracking()
                        join s in db.Set<SalesFieldSession>().AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                        where v.PublicId == g && v.IsActive && s.IsActive && v.ClientId == clientId && s.UserId == uid
                        select (int?)v.SalesFieldVisitId).FirstOrDefaultAsync(ct);
        return id ?? throw new ValidationException("fieldVisitId", SalesFieldOrderLinkRules.VisitNotForClientMessage);
    }

    /// <summary>
    /// Al solicitar: si la orden no trae visita, la liga a la del mismo cliente y vendedor (quien la capturó) ese día de la compañía que ya había empezado a la hora del
    /// pedido (la del teléfono si se tomó sin conexión, si no la de solicitar). Sin visita así, la orden se queda sin visita.
    /// </summary>
    private async Task LinkFieldVisitOnRequestAsync(SalesOrder order, DateTime requestedAtUtc, CancellationToken ct)
    {
        if (order.FieldVisitId is not null) return;
        if ((order.RequestedBy ?? order.CreatedBy) is not int uid) return;
        var at = order.CapturedOfflineAtUtc ?? requestedAtUtc;
        var day = clock.DayOf(at);
        var (dayFrom, dayTo) = (clock.StartOfDayUtc(day), clock.StartOfDayUtc(day.AddDays(1)));
        var clientId = order.ClientId;
        var candidates = await (from v in db.Set<SalesFieldVisit>().AsNoTracking()
                                join s in db.Set<SalesFieldSession>().AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                                where s.UserId == uid && s.IsActive && v.IsActive && v.ClientId == clientId && v.ArrivedAtUtc >= dayFrom && v.ArrivedAtUtc < dayTo
                                select new { v.SalesFieldVisitId, s.UserId, v.ClientId, v.ArrivedAtUtc, v.LeftAtUtc }).ToListAsync(ct);
        order.FieldVisitId = SalesFieldOrderLinkRules.Pick(
            candidates.Select(c => new VisitCandidate(c.SalesFieldVisitId, c.UserId, c.ClientId, c.ArrivedAtUtc, c.LeftAtUtc)), uid, clientId, at);
    }
}
