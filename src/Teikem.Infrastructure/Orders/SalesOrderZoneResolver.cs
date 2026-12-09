using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Fleet;
using Teikem.Domain.Sales;
using Teikem.Domain.Trips;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Trips;

namespace Teikem.Infrastructure.Orders;

/// <summary>
/// Lote 263 — la zona de despacho de una ORDEN DE VENTA (SalesOrder.DispatchZoneId) y su día de despacho (SalesOrder.DispatchDate).
/// Zona (SalesDispatchZoneRules.Pick): una recogida no lleva zona; si no, la zona FORZADA del cliente (si está activa) gana; si no, la que da OrderZoneResolver con el
/// código postal (y el pueblo de respaldo) del consignatario; sin consignatario, ambigua o sin coincidencia = sin zona. Se calcula al crear, al cambiar el consignatario
/// (borrador o modificación) y dentro de la transacción de solicitar, en los dos modos de despacho. Todo bajo el filtro de compañía del DbContext.
/// Día: DispatchDayRules con la hora de corte del nivel de la zona, el calendario laboral y la zona horaria de la compañía (ITenantClock).
/// </summary>
public static class SalesOrderZoneResolver
{
    /// <summary>Resolución pura sobre lo ya leído: modo de entrega efectivo, zona forzada ACTIVA (o null), dirección del consignatario y los miembros de las zonas activas.</summary>
    public static int? Resolve(string effectiveDeliveryMode, int? activeForcedZoneId, bool hasConsignee, string? postalCode, string? city,
        IReadOnlyList<ZoneMember> members, IReadOnlyDictionary<string, int> zoneIdsByCode)
        => SalesDispatchZoneRules.Pick(effectiveDeliveryMode, activeForcedZoneId, hasConsignee, () => OrderZoneResolver.Resolve(members, zoneIdsByCode, postalCode, city));

    /// <summary>La zona de la orden con los datos que tendrá: cliente, consignatario y modo de entrega guardado (null = se deduce del consignatario).</summary>
    public static async Task<int?> ResolveAsync(TeikemDbContext db, int clientId, int? consigneeId, string? deliveryMode, CancellationToken ct)
    {
        var mode = ShippingRules.EffectiveMode(deliveryMode, consigneeId is not null);
        if (mode == SalesDeliveryModes.Pickup) return null;
        var forced = await db.Clients.AsNoTracking().Where(c => c.ClientId == clientId && c.ForcedDispatchZoneId != null)
            .Select(c => c.ForcedDispatchZoneId).FirstOrDefaultAsync(ct);
        if (forced is int f && await db.DispatchZones.AsNoTracking().AnyAsync(z => z.DispatchZoneId == f && z.IsActive, ct)) return f;
        if (consigneeId is not int cid) return null;
        var address = await db.Locations.AsNoTracking().Where(l => l.LocationId == cid).Select(l => new { l.PostalCode, l.City }).FirstOrDefaultAsync(ct);
        if (address is null) return null;
        return await OrderZoneResolver.ResolveAsync(db, address.PostalCode, address.City, ct);
    }

    /// <summary>
    /// El día de despacho de una orden solicitada en <paramref name="requestedAtUtc"/> con la zona <paramref name="zoneId"/>: sin zona o con un nivel sin hora de corte, el día
    /// local de la solicitud; con hora de corte, DispatchDayRules con el WorkDaysMask y los feriados activos de la compañía.
    /// </summary>
    public static async Task<DispatchDayResult> ComputeDispatchDayAsync(TeikemDbContext db, TimeZoneInfo zone, int tenantId, int? zoneId, DateTime requestedAtUtc, CancellationToken ct)
    {
        var cutoff = zoneId is int z ? await CutoffOfZoneAsync(db, z, ct) : null;
        if (cutoff is null) return DispatchDayRules.Compute(requestedAtUtc, null, zone, 62, null);
        var mask = await db.Tenants.AsNoTracking().Where(t => t.TenantId == tenantId).Select(t => (byte?)t.WorkDaysMask).FirstOrDefaultAsync(ct) ?? 62;
        var holidays = await db.TenantHolidays.AsNoTracking().Where(h => h.IsActive)
            .Select(h => new CompanyHoliday(h.HolidayDate, h.IsRecurring)).ToListAsync(ct);
        return DispatchDayRules.Compute(requestedAtUtc, cutoff, zone, mask, holidays);
    }

    /// <summary>La hora de corte del nivel ACTIVO de la zona (null si la zona no tiene nivel, el nivel no tiene corte o está inactivo).</summary>
    public static async Task<TimeOnly?> CutoffOfZoneAsync(TeikemDbContext db, int zoneId, CancellationToken ct)
        => await (from dz in db.DispatchZones.AsNoTracking()
                  join g in db.ZoneGroups.AsNoTracking() on dz.ZoneGroupId equals (int?)g.ZoneGroupId
                  where dz.DispatchZoneId == zoneId && g.IsActive
                  select g.CutoffTime).FirstOrDefaultAsync(ct);

    /// <summary>Zona → (código, nombre, nivel, hora de corte) para mostrar en listas y detalle (activas o no: una orden puede apuntar a una zona que luego se inactivó).</summary>
    public static async Task<Dictionary<int, SalesOrderZoneView>> ViewsAsync(TeikemDbContext db, IEnumerable<int> zoneIds, CancellationToken ct)
    {
        var ids = zoneIds.Distinct().ToList();
        if (ids.Count == 0) return new Dictionary<int, SalesOrderZoneView>();
        return await (from dz in db.DispatchZones.AsNoTracking()
                      join g0 in db.ZoneGroups.AsNoTracking() on dz.ZoneGroupId equals (int?)g0.ZoneGroupId into gj
                      from g in gj.DefaultIfEmpty()
                      where ids.Contains(dz.DispatchZoneId)
                      select new SalesOrderZoneView(dz.DispatchZoneId, dz.Code, dz.Name, dz.ZoneGroupId, g != null ? g.Code : null, g != null ? g.CutoffTime : null))
            .ToDictionaryAsync(v => v.ZoneId, ct);
    }
}

/// <summary>Lote 263 — lo que se muestra de la zona de una orden de venta.</summary>
public sealed record SalesOrderZoneView(int ZoneId, string Code, string? Name, int? ZoneGroupId, string? ZoneGroupCode, TimeOnly? CutoffTime);
