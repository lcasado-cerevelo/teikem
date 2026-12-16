using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using D = Teikem.Domain.Sales.SalesVisitDurationRules;
using R = Teikem.Domain.Sales.SalesFieldRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 256 — informe «Ruta del vendedor» de Análisis de ventas (api/v1/sales-analysis/field/*, sales.analysis.view): jornadas del período con km, minutos en
/// campo, en visitas y de traslado, y las órdenes de venta que el vendedor solicitó ese día; el detalle de una jornada (visitas con todos sus datos y el camino
/// reducido); y la cobertura de los clientes asignados a cada vendedor (Client.SalesRepId → SalesRep.UserId).
/// <para>
/// Órdenes del vendedor = SalesOrder.RequestedBy (quien la capturó) en el día de la compañía de su solicitud (RequestedAtUtc, o CreatedAtUtc si no la tiene), sin
/// borradores ni canceladas; total = subtotal + IVU + envío + IVU del envío. Si el vendedor tuvo dos jornadas ese día, cada orden cuenta una sola vez: en la jornada
/// que había empezado a la hora de la orden (o en la primera del día). En el detalle, cada orden va a la visita a ese cliente que había empezado (o a la primera).
/// </para>
/// Todo sale filtrado por la compañía de la sesión; una jornada de otra compañía da 404.
/// <para>2026-12-15 — visitas «sin rastreo» (sin ubicación): no cuentan en los km ni en el mapa y su duración es solo la de la salida marcada (no se estima).</para>
/// <para>
/// 2026-12-15 (requerimiento 12) — la duración de cada visita sale de <see cref="SalesVisitDurationRules"/> (MEASURED, ESTIMATED o MANUAL, igual que en la app). Un
/// pedido ligado a una visita (SalesOrder.FieldVisitId) cuenta en ESA visita y en su jornada; los que no tienen visita siguen la regla de siempre (cliente y día).
/// Cada jornada y los totales dicen las visitas con pedido y sin pedido y el promedio de minutos por visita. <see cref="DayVisitsAsync"/> = las visitas de un vendedor
/// en un día, con la frecuencia de compra de cada cliente (para el informe diario de visitas).
/// </para>
/// </summary>
public sealed class SalesFieldReportService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, PurchaseFrequencyService? frequency = null)
{
    private const string SessionWhat = "Jornada";

    private IQueryable<SalesFieldSession> Sessions => db.Set<SalesFieldSession>();

    // ================================================================ jornadas

    /// <summary>Jornadas del período (por omisión los últimos 7 días; hasta 366), con filtro opcional de vendedor (userId) y de ruta (salesRouteId).</summary>
    public async Task<SalesFieldDaysDto> DaysAsync(DateOnly? from, DateOnly? to, int? userId, int? salesRouteId, CancellationToken ct)
    {
        var (f, t) = Range(from, to);
        var (fromUtc, toUtc) = clock.UtcRange(f, t);
        var q = Sessions.AsNoTracking().Where(s => s.IsActive && s.StartedAtUtc >= fromUtc!.Value && s.StartedAtUtc < toUtc!.Value);
        if (userId is int u) q = q.Where(s => s.UserId == u);
        var sessions = await q.ToListAsync(ct);

        var calc = await ComputeAsync(sessions, ct);
        var rows = calc.Rows.Where(r => salesRouteId is null || r.Row.SalesRouteId == salesRouteId)
            .OrderByDescending(r => r.Row.StartedAtUtc).ThenBy(r => r.Row.UserName).ToList();

        var keep = rows.Select(r => r.Session.SalesFieldSessionId).ToHashSet();
        var distinctClients = calc.Visits.Where(v => keep.Contains(v.V.SalesFieldSessionId)).Select(v => v.V.ClientId).Distinct().Count();
        var keptVisits = calc.Visits.Where(v => keep.Contains(v.V.SalesFieldSessionId)).ToList();
        var totals = new SalesFieldDaysTotalsDto(rows.Count, rows.Select(r => r.Row.UserId).Distinct().Count(), rows.Sum(r => r.Row.VisitCount), distinctClients,
            rows.Sum(r => r.Row.LocationsUpdated), Math.Round(rows.Sum(r => r.Row.Km ?? 0m), 2), rows.Sum(r => r.Row.FieldMinutes), rows.Sum(r => r.Row.VisitMinutes),
            rows.Sum(r => r.Row.TravelMinutes), rows.Sum(r => r.Row.OrderCount), rows.Sum(r => r.Row.OrderTotal),
            rows.Sum(r => r.Row.VisitsWithOrder), rows.Sum(r => r.Row.VisitsWithoutOrder), D.AverageMinutes(keptVisits.Select(v => v.Duration.Minutes)));
        return new SalesFieldDaysDto(f, t, rows.Select(r => r.Row).ToList(), totals, await SellersAsync(ct));
    }

    // ================================================================ detalle de una jornada

    /// <summary>Encabezado, visitas (con todos sus datos) y camino reducido a 1500 puntos de una jornada de la compañía. 404 si no existe.</summary>
    public async Task<SalesFieldSessionReportDto> SessionAsync(Guid publicId, CancellationToken ct)
    {
        var session = await Sessions.AsNoTracking().FirstOrDefaultAsync(s => s.PublicId == publicId && s.IsActive, ct) ?? throw new NotFoundException(SessionWhat, publicId, true);
        // las jornadas del mismo vendedor ese día (para repartir sus órdenes una sola vez)
        var day = clock.DayOf(session.StartedAtUtc);
        var (dayFrom, dayTo) = (clock.StartOfDayUtc(day), clock.StartOfDayUtc(day.AddDays(1)));
        var uid = session.UserId;
        var sameDay = await Sessions.AsNoTracking().Where(s => s.IsActive && s.UserId == uid && s.StartedAtUtc >= dayFrom && s.StartedAtUtc < dayTo).ToListAsync(ct);
        if (!sameDay.Any(s => s.SalesFieldSessionId == session.SalesFieldSessionId)) sameDay.Add(session);
        var calc = await ComputeAsync(sameDay, ct);
        var me = calc.Rows.Single(r => r.Session.SalesFieldSessionId == session.SalesFieldSessionId);
        var result = await VisitRowsAsync(session, calc, ct);
        var pings = calc.Pings.GetValueOrDefault(session.SalesFieldSessionId) ?? new List<GeoSample>();
        var reduced = R.Reduce(pings, R.MaxReportPoints);
        var path2 = reduced.Select(p => new SalesFieldPathPointDto(R.Round6((decimal)p.Lat), R.Round6((decimal)p.Lng), p.AtUtc)).ToList();
        return new SalesFieldSessionReportDto(me.Row, result, path2, pings.Count, reduced.Count < pings.Count);
    }

    // ================================================================ visitas de un día (2026-12-15)

    /// <summary>
    /// Las visitas de un vendedor en un día de la compañía (de todas sus jornadas de ese día, en orden de llegada y numeradas 1..n), cada una con su duración y origen,
    /// los pedidos ligados y la frecuencia de compra de su cliente en la ventana de <paramref name="months"/> (3, 6 o 12; 6 por omisión; 400 si no). Más los totales
    /// del día. Para el informe diario de visitas (la app pide las suyas; el supervisor, las de cualquiera).
    /// </summary>
    public async Task<SalesFieldDayVisitsDto> DayVisitsAsync(DateOnly? day, int userId, int? months, CancellationToken ct)
    {
        var date = day ?? clock.Today;
        var m = PurchaseFrequencyRules.NormalizeMonths(months) ?? throw new ValidationException("months", PurchaseFrequencyRules.MonthsInvalidMessage);
        var (dayFrom, dayTo) = (clock.StartOfDayUtc(date), clock.StartOfDayUtc(date.AddDays(1)));
        var withVisits = await (from v in db.Set<SalesFieldVisit>().AsNoTracking()
                                join s in Sessions.AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                                where s.UserId == userId && s.IsActive && v.IsActive && v.ArrivedAtUtc >= dayFrom && v.ArrivedAtUtc < dayTo
                                select s.SalesFieldSessionId).Distinct().ToListAsync(ct);
        var sessions = await Sessions.AsNoTracking()
            .Where(s => s.IsActive && s.UserId == userId && (withVisits.Contains(s.SalesFieldSessionId) || (s.StartedAtUtc >= dayFrom && s.StartedAtUtc < dayTo)))
            .OrderBy(s => s.StartedAtUtc).ThenBy(s => s.SalesFieldSessionId).ToListAsync(ct);
        var calc = await ComputeAsync(sessions, ct);
        var rows = new List<(SalesFieldSession Session, SalesFieldReportVisitDto Visit)>();
        foreach (var s in sessions)
            foreach (var v in await VisitRowsAsync(s, calc, ct))
                if (v.ArrivedAtUtc >= dayFrom && v.ArrivedAtUtc < dayTo) rows.Add((s, v));
        rows = rows.OrderBy(r => r.Visit.ArrivedAtUtc).ThenBy(r => r.Visit.VisitPublicId).ToList();

        var clientIds = calc.Visits.Where(v => rows.Any(r => r.Visit.VisitPublicId == v.V.PublicId)).Select(v => v.V.ClientId).Distinct().ToList();
        var freq = frequency is null ? new Dictionary<int, ClientPurchaseFrequencyDto>() : await frequency.ForClientIdsAsync(clientIds, m, ct);
        var clientOf = calc.Visits.ToDictionary(v => v.V.PublicId, v => v.V.ClientId);
        var items = rows.Select((r, i) => new SalesFieldDayVisitDto(r.Session.PublicId, r.Session.Mode, r.Visit with { Seq = i + 1 },
            clientOf.TryGetValue(r.Visit.VisitPublicId, out var cid) ? freq.GetValueOrDefault(cid) : null)).ToList();
        var visits = items.Select(x => x.Visit).ToList();
        var totals = new SalesFieldDayVisitTotalsDto(visits.Count, visits.Sum(v => v.DurationMinutes ?? 0), D.AverageMinutes(visits.Select(v => v.DurationMinutes)),
            visits.Count(v => v.OrderCount > 0), visits.Count(v => v.OrderCount == 0), visits.Sum(v => v.OrderCount), visits.Sum(v => v.OrderTotal));
        var name = (await UserNamesAsync(new[] { userId }, ct)).GetValueOrDefault(userId) ?? string.Empty;
        return new SalesFieldDayVisitsDto(date, userId, name, m, items, totals);
    }

    /// <summary>Las visitas PROPIAS (el usuario de la sesión) de un día (por omisión hoy), para la app del vendedor.</summary>
    public Task<SalesFieldDayVisitsDto> MyDayVisitsAsync(DateOnly? date, int? months, CancellationToken ct)
        => DayVisitsAsync(date, ((TenantContext)tenant).RequireUserId(), months, ct);

    /// <summary>Las visitas de una jornada para el informe: cliente, cadena, ruta, salida, duración, km y minutos desde la anterior, pedidos ligados.</summary>
    private async Task<List<SalesFieldReportVisitDto>> VisitRowsAsync(SalesFieldSession session, Computation calc, CancellationToken ct)
    {
        // clientes de las visitas: código, nombre, cadena y ruta (la directa o la de su representante)
        var visits = calc.Visits.Where(v => v.V.SalesFieldSessionId == session.SalesFieldSessionId).OrderBy(v => v.V.ArrivedAtUtc).ThenBy(v => v.V.SalesFieldVisitId).ToList();
        var clientIds = visits.Select(v => v.V.ClientId).Distinct().ToList();
        var clients = await db.Clients.AsNoTracking().Where(c => clientIds.Contains(c.ClientId))
            .Select(c => new { c.ClientId, c.PublicId, c.Code, c.Name, c.ChainId, c.SalesRouteId, c.SalesRepId }).ToDictionaryAsync(c => c.ClientId, ct);
        var chainIds = clients.Values.Where(c => c.ChainId != null).Select(c => c.ChainId!.Value).Distinct().ToList();
        var chains = chainIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Set<ClientChain>().AsNoTracking().Where(x => chainIds.Contains(x.ClientChainId)).ToDictionaryAsync(x => x.ClientChainId, x => x.Name, ct);
        var repIds = clients.Values.Where(c => c.SalesRepId != null).Select(c => c.SalesRepId!.Value).Distinct().ToList();
        var repRoutes = repIds.Count == 0 ? new Dictionary<int, int?>()
            : await db.Set<SalesRep>().AsNoTracking().Where(r => repIds.Contains(r.SalesRepId)).ToDictionaryAsync(r => r.SalesRepId, r => r.SalesRouteId, ct);
        var routeIds = clients.Values.Select(c => c.SalesRouteId ?? (c.SalesRepId is int rp ? repRoutes.GetValueOrDefault(rp) : null)).OfType<int>().Distinct().ToList();
        var routes = routeIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Set<SalesRoute>().AsNoTracking().Where(r => routeIds.Contains(r.SalesRouteId)).ToDictionaryAsync(r => r.SalesRouteId, r => r.Name, ct);

        var pings = calc.Pings.GetValueOrDefault(session.SalesFieldSessionId) ?? new List<GeoSample>();
        var result = new List<SalesFieldReportVisitDto>(visits.Count);
        GeoSample? prevPoint = session.StartLat is decimal sl && session.StartLng is decimal sg ? new GeoSample(session.StartedAtUtc, (double)sl, (double)sg) : null;
        var prevTime = session.StartedAtUtc;
        // los km se miden entre visitas CON ubicación: una visita sin rastreo no corta el tramo (prevGeoTime sigue en la última con ubicación)
        var prevGeoTime = session.StartedAtUtc;
        for (var i = 0; i < visits.Count; i++)
        {
            var v = visits[i];
            var untracked = v.V.Latitude is null || v.V.Longitude is null;
            decimal? km = null;
            GeoSample? here = untracked ? null : new GeoSample(v.V.ArrivedAtUtc, (double)v.V.Latitude!.Value, (double)v.V.Longitude!.Value);
            if (here is GeoSample hs)
            {
                var between = pings.Where(p => p.AtUtc > prevGeoTime && p.AtUtc < hs.AtUtc).ToList();
                if (between.Count > 0 || prevPoint is not null)
                {
                    var path = new List<GeoSample>();
                    if (prevPoint is GeoSample pp) path.Add(pp with { AtUtc = prevGeoTime });
                    path.AddRange(between);
                    path.Add(hs);
                    km = Math.Round((decimal)(between.Count > 0 ? R.PathKm(path) : R.StraightKm(path)), 2);
                }
            }
            var minutes = R.Minutes(prevTime, v.V.ArrivedAtUtc);
            var c = clients.GetValueOrDefault(v.V.ClientId);
            var routeId = c is null ? null : c.SalesRouteId ?? (c.SalesRepId is int rp ? repRoutes.GetValueOrDefault(rp) : null);
            result.Add(new SalesFieldReportVisitDto(i + 1, v.V.PublicId, c?.PublicId ?? Guid.Empty, c?.Code ?? string.Empty, c?.Name ?? string.Empty,
                c?.ChainId is int ch ? chains.GetValueOrDefault(ch) : null, routeId is int ri ? routes.GetValueOrDefault(ri) : null,
                v.V.ArrivedAtUtc, v.Exit.LeftAtUtc, v.Exit.LeftAtUtc is not null && v.Exit.Estimated, v.Duration.Minutes,
                v.V.DistanceToClientM, v.V.Source, v.V.ClientLocationUpdated, v.V.Latitude, v.V.Longitude, v.V.PrevClientLat, v.V.PrevClientLng,
                km, minutes, v.OrderCount, v.OrderTotal, v.V.Note, untracked, v.Duration.Source, D.IsManual(v.V.TimeSource), v.OrderNumbers.ToList()));
            prevTime = v.Exit.LeftAtUtc ?? v.V.ArrivedAtUtc;
            if (here is not null)
            {
                prevPoint = here;
                prevGeoTime = prevTime;
            }
        }
        return result;
    }

    // ================================================================ cobertura

    /// <summary>
    /// Cobertura del período (por omisión los últimos 7 días; hasta 366): por vendedor, sus clientes asignados (activos, por su representante), cuántos visitó, los
    /// que faltan (con su última visita) y las visitas a clientes que no son suyos. userId = un solo vendedor.
    /// </summary>
    public async Task<SalesFieldCoverageDto> CoverageAsync(DateOnly? from, DateOnly? to, int? userId, CancellationToken ct)
    {
        var (f, t) = Range(from, to);
        var (fromUtc, toUtc) = clock.UtcRange(f, t);
        var (fu, tu) = (fromUtc!.Value, toUtc!.Value);

        var repsQ = db.Set<SalesRep>().AsNoTracking().Where(r => r.IsActive && r.UserId != null);
        if (userId is int u) repsQ = repsQ.Where(r => r.UserId == u);
        var reps = await repsQ.Select(r => new { r.SalesRepId, UserId = r.UserId!.Value }).ToListAsync(ct);
        var repIds = reps.Select(r => r.SalesRepId).ToList();
        var userOfRep = reps.ToDictionary(r => r.SalesRepId, r => r.UserId);
        var assigned = await db.Clients.AsNoTracking().Where(c => c.IsActive && c.SalesRepId != null && repIds.Contains(c.SalesRepId.Value))
            .Select(c => new { c.ClientId, c.PublicId, c.Code, c.Name, RepId = c.SalesRepId!.Value, HasLocation = c.GeoLatitude != null })
            .ToListAsync(ct);

        var visitsQ = from v in db.Set<SalesFieldVisit>().AsNoTracking()
                      join s in Sessions.AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                      where v.IsActive && s.IsActive && v.ArrivedAtUtc >= fu && v.ArrivedAtUtc < tu
                      select new { s.UserId, v.ClientId };
        if (userId is int u2) visitsQ = visitsQ.Where(x => x.UserId == u2);
        var visits = await visitsQ.Distinct().ToListAsync(ct);

        var sellerIds = reps.Select(r => r.UserId).Concat(visits.Select(v => v.UserId)).Distinct().ToList();
        var names = await UserNamesAsync(sellerIds, ct);

        var notVisitedIds = new HashSet<int>();
        var perSeller = new List<(int UserId, List<int> Assigned, HashSet<int> Visited, int Other)>();
        foreach (var sid in sellerIds)
        {
            var mine = assigned.Where(c => userOfRep.GetValueOrDefault(c.RepId) == sid).Select(c => c.ClientId).Distinct().ToList();
            var visited = visits.Where(v => v.UserId == sid).Select(v => v.ClientId).ToHashSet();
            var mineSet = mine.ToHashSet();
            var other = visited.Count(id => !mineSet.Contains(id));
            foreach (var id in mine.Where(id => !visited.Contains(id))) notVisitedIds.Add(id);
            perSeller.Add((sid, mine, visited, other));
        }

        var lastIds = notVisitedIds.ToList();
        var lastVisit = lastIds.Count == 0 ? new Dictionary<int, DateTime>()
            : await db.Set<SalesFieldVisit>().AsNoTracking().Where(v => v.IsActive && lastIds.Contains(v.ClientId) && v.ArrivedAtUtc < tu)
                .GroupBy(v => v.ClientId).Select(g => new { ClientId = g.Key, Last = g.Max(x => x.ArrivedAtUtc) }).ToDictionaryAsync(x => x.ClientId, x => x.Last, ct);
        var clientById = assigned.GroupBy(c => c.ClientId).ToDictionary(g => g.Key, g => g.First());

        var sellers = perSeller.Select(p =>
        {
            var visitedMine = p.Assigned.Count(id => p.Visited.Contains(id));
            var notVisited = p.Assigned.Where(id => !p.Visited.Contains(id)).Select(id => clientById[id])
                .Select(c => new SalesFieldNotVisitedDto(c.PublicId, c.Code, c.Name, lastVisit.TryGetValue(c.ClientId, out var lv) ? lv : null, c.HasLocation))
                .OrderBy(x => x.LastVisitAtUtc ?? DateTime.MinValue).ThenBy(x => x.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
            return new SalesFieldCoverageSellerDto(p.UserId, names.GetValueOrDefault(p.UserId) ?? string.Empty, p.Assigned.Count, visitedMine,
                p.Assigned.Count - visitedMine, Pct(visitedMine, p.Assigned.Count), p.Other, notVisited);
        }).OrderBy(s => s.UserName, StringComparer.CurrentCultureIgnoreCase).ThenBy(s => s.UserId).ToList();

        var (ta, tv) = (sellers.Sum(s => s.AssignedClients), sellers.Sum(s => s.VisitedClients));
        return new SalesFieldCoverageDto(f, t, sellers, new SalesFieldCoverageTotalsDto(ta, tv, ta - tv, Pct(tv, ta)));
    }

    // ================================================================ cálculo común

    private sealed record VisitCalc(SalesFieldVisit V, VisitExit Exit)
    {
        public int OrderCount { get; set; }
        public decimal OrderTotal { get; set; }
        public List<string> OrderNumbers { get; } = new();
        /// <summary>La duración y su origen (una sola regla para la app, el informe y Excel).</summary>
        public VisitDuration Duration => D.Duration(V.ArrivedAtUtc, Exit, D.IsManual(V.TimeSource));

        public void AddOrder(string number, decimal total)
        {
            OrderCount++;
            OrderTotal += total;
            OrderNumbers.Add(number);
        }
    }

    private sealed record RowCalc(SalesFieldSession Session, SalesFieldDayRowDto Row);

    private sealed record Computation(List<RowCalc> Rows, List<VisitCalc> Visits, Dictionary<int, List<GeoSample>> Pings);

    private sealed record OrderRow(int UserId, int ClientId, DateTime AtUtc, decimal Total, string Number, int? FieldVisitId);

    /// <summary>Calcula las filas del informe de un conjunto de jornadas: visitas con su salida (marcada o estimada), km, minutos y órdenes del vendedor.</summary>
    private async Task<Computation> ComputeAsync(List<SalesFieldSession> sessions, CancellationToken ct)
    {
        if (sessions.Count == 0) return new Computation(new(), new(), new());
        var now = clock.UtcNow;
        var ids = sessions.Select(s => s.SalesFieldSessionId).ToList();
        var visits = await db.Set<SalesFieldVisit>().AsNoTracking().Where(v => v.IsActive && ids.Contains(v.SalesFieldSessionId)).ToListAsync(ct);
        var pingRows = await db.Set<SalesFieldPing>().AsNoTracking().Where(p => ids.Contains(p.SalesFieldSessionId))
            .OrderBy(p => p.SalesFieldSessionId).ThenBy(p => p.CapturedAtUtc).ThenBy(p => p.SalesFieldPingId)
            .Select(p => new { p.SalesFieldSessionId, p.CapturedAtUtc, p.Latitude, p.Longitude }).ToListAsync(ct);
        var pings = pingRows.GroupBy(p => p.SalesFieldSessionId)
            .ToDictionary(g => g.Key, g => g.Select(p => new GeoSample(p.CapturedAtUtc, (double)p.Latitude, (double)p.Longitude)).ToList());

        // salida de cada visita (marcada o estimada; sin rastreo, la marcada o ninguna): la misma regla que la app (SalesVisitDurationRules.Exits)
        var visitCalcs = new List<VisitCalc>(visits.Count);
        foreach (var s in sessions)
        {
            var mine = visits.Where(v => v.SalesFieldSessionId == s.SalesFieldSessionId).OrderBy(v => v.ArrivedAtUtc).ThenBy(v => v.SalesFieldVisitId).ToList();
            var track = pings.GetValueOrDefault(s.SalesFieldSessionId) ?? new List<GeoSample>();
            var exits = D.Exits(mine.Select(v => new VisitTimes(v.SalesFieldVisitId, v.ArrivedAtUtc, v.LeftAtUtc,
                v.Latitude is decimal la ? (double)la : null, v.Longitude is decimal lo ? (double)lo : null)).ToList(), track, s.EndedAtUtc);
            foreach (var v in mine) visitCalcs.Add(new VisitCalc(v, exits[v.SalesFieldVisitId]));
        }

        // órdenes de venta de los vendedores en los días de sus jornadas
        var days = sessions.Select(s => clock.DayOf(s.StartedAtUtc)).ToList();
        var (ordersFrom, ordersTo) = (clock.StartOfDayUtc(days.Min()), clock.StartOfDayUtc(days.Max().AddDays(1)));
        var userIds = sessions.Select(s => s.UserId).Distinct().ToList();
        var excluded = await db.StatusCodes.AsNoTracking()
            .Where(x => x.Entity == SalesCodes.StatusDomain && (x.InternalCode == SalesOrderStatuses.Draft || x.InternalCode == SalesOrderStatuses.Cancelled))
            .Select(x => x.StatusCodeId).ToListAsync(ct);
        // 2026-12-15: las órdenes ligadas a una de estas visitas (FieldVisitId) y, de las que no tienen visita, las del vendedor en esos días (la regla de siempre)
        var visitIds = visits.Select(v => v.SalesFieldVisitId).ToList();
        var orders = (await db.SalesOrders.AsNoTracking()
                .Where(o => !excluded.Contains(o.StatusCodeId)
                            && ((o.FieldVisitId != null && visitIds.Contains(o.FieldVisitId.Value))
                                || (o.FieldVisitId == null && o.RequestedBy != null && userIds.Contains(o.RequestedBy.Value)
                                    && (o.RequestedAtUtc ?? o.CreatedAtUtc) >= ordersFrom && (o.RequestedAtUtc ?? o.CreatedAtUtc) < ordersTo)))
                .Select(o => new { o.RequestedBy, o.ClientId, At = o.RequestedAtUtc ?? o.CreatedAtUtc, Total = o.Subtotal + o.TaxAmount + o.ShippingCharge + o.ShippingTaxAmount,
                    o.Number, o.FieldVisitId })
                .ToListAsync(ct))
            .Select(o => new OrderRow(o.RequestedBy ?? 0, o.ClientId, o.At, o.Total, o.Number, o.FieldVisitId)).ToList();
        var visitCalcById = visitCalcs.ToDictionary(v => v.V.SalesFieldVisitId);

        // cada orden va a UNA jornada del vendedor ese día (la que había empezado a esa hora, o la primera) y a UNA visita a su cliente; la ligada, a su visita
        var sessionOrders = new Dictionary<int, (int Count, decimal Total)>();
        var byUserDay = sessions.GroupBy(s => (s.UserId, Day: clock.DayOf(s.StartedAtUtc)))
            .ToDictionary(g => g.Key, g => g.OrderBy(s => s.StartedAtUtc).ThenBy(s => s.SalesFieldSessionId).ToList());
        var sessionById = sessions.ToDictionary(s => s.SalesFieldSessionId);
        var visitsByUserDayClient = visitCalcs.GroupBy(v => (sessionById[v.V.SalesFieldSessionId].UserId, Day: clock.DayOf(sessionById[v.V.SalesFieldSessionId].StartedAtUtc), v.V.ClientId))
            .ToDictionary(g => g.Key, g => g.OrderBy(v => v.V.ArrivedAtUtc).ThenBy(v => v.V.SalesFieldVisitId).ToList());
        foreach (var o in orders)
        {
            if (o.FieldVisitId is int fv && visitCalcById.TryGetValue(fv, out var linked))
            {
                var sc = sessionOrders.GetValueOrDefault(linked.V.SalesFieldSessionId);
                sessionOrders[linked.V.SalesFieldSessionId] = (sc.Count + 1, sc.Total + o.Total);
                linked.AddOrder(o.Number, o.Total);
                continue;
            }
            if (o.FieldVisitId is not null) continue;   // ligada a una visita que no está en este cálculo: no se reparte por la regla de siempre
            var day = clock.DayOf(o.AtUtc);
            if (!byUserDay.TryGetValue((o.UserId, day), out var candidates)) continue;
            var target = candidates.LastOrDefault(s => s.StartedAtUtc <= o.AtUtc) ?? candidates[0];
            var cur = sessionOrders.GetValueOrDefault(target.SalesFieldSessionId);
            sessionOrders[target.SalesFieldSessionId] = (cur.Count + 1, cur.Total + o.Total);
            if (visitsByUserDayClient.TryGetValue((o.UserId, day, o.ClientId), out var clientVisits))
            {
                var vc = clientVisits.LastOrDefault(v => v.V.ArrivedAtUtc <= o.AtUtc) ?? clientVisits[0];
                vc.AddOrder(o.Number, o.Total);
            }
        }

        // ruta y nombre de cada vendedor
        var names = await UserNamesAsync(userIds, ct);
        var routeOfUser = await RoutesOfUsersAsync(sessions, ct);

        var rows = new List<RowCalc>(sessions.Count);
        foreach (var s in sessions)
        {
            var mine = visitCalcs.Where(v => v.V.SalesFieldSessionId == s.SalesFieldSessionId).OrderBy(v => v.V.ArrivedAtUtc).ThenBy(v => v.V.SalesFieldVisitId).ToList();
            var track = pings.GetValueOrDefault(s.SalesFieldSessionId) ?? new List<GeoSample>();
            var end = s.EndedAtUtc ?? (now < s.StartedAtUtc ? s.StartedAtUtc : now);
            var field = R.Minutes(s.StartedAtUtc, end);
            var visitMinutes = mine.Sum(v => v.Duration.Minutes ?? 0);
            if (visitMinutes > field) visitMinutes = field;
            decimal? km;
            var kmEstimated = false;
            if (track.Count >= 2) km = Math.Round((decimal)R.PathKm(track), 2);
            else
            {
                var straight = new List<GeoSample>();
                if (s.StartLat is decimal sl && s.StartLng is decimal sg) straight.Add(new GeoSample(s.StartedAtUtc, (double)sl, (double)sg));
                straight.AddRange(mine.Where(v => v.V.Latitude != null && v.V.Longitude != null)
                    .Select(v => new GeoSample(v.V.ArrivedAtUtc, (double)v.V.Latitude!.Value, (double)v.V.Longitude!.Value)));
                if (s.EndLat is decimal el && s.EndLng is decimal eg) straight.Add(new GeoSample(end, (double)el, (double)eg));
                if (straight.Count >= 2) { km = Math.Round((decimal)R.StraightKm(straight), 2); kmEstimated = true; }
                else km = null;
            }
            var (routeId, routeName) = routeOfUser.GetValueOrDefault((s.UserId, s.SalesRepId));
            var (orderCount, orderTotal) = sessionOrders.GetValueOrDefault(s.SalesFieldSessionId);
            rows.Add(new RowCalc(s, new SalesFieldDayRowDto(s.PublicId, clock.DayOf(s.StartedAtUtc), s.UserId, names.GetValueOrDefault(s.UserId) ?? string.Empty,
                routeId, routeName, s.Mode, s.StartedAtUtc, s.EndedAtUtc, s.EndedAtUtc is null, s.EndReason, mine.Count, mine.Select(v => v.V.ClientId).Distinct().Count(),
                mine.Count(v => v.V.ClientLocationUpdated), km, kmEstimated, field, visitMinutes, Math.Max(0, field - visitMinutes),
                mine.Any(v => v.Exit.LeftAtUtc is not null && v.Exit.Estimated), orderCount, orderTotal, mine.Count(v => v.V.Latitude == null),
                mine.Count(v => v.OrderCount > 0), mine.Count(v => v.OrderCount == 0), D.AverageMinutes(mine.Select(v => v.Duration.Minutes)),
                mine.Count(v => D.IsManual(v.V.TimeSource)))));
        }
        return new Computation(rows, visitCalcs, pings);
    }

    /// <summary>
    /// La ruta de cada vendedor: la del representante con que abrió la jornada; si no, la de su representante activo; si no, la ruta donde es persona vigente
    /// (titular primero).
    /// </summary>
    private async Task<Dictionary<(int UserId, int? RepId), (int? RouteId, string? RouteName)>> RoutesOfUsersAsync(List<SalesFieldSession> sessions, CancellationToken ct)
    {
        var userIds = sessions.Select(s => s.UserId).Distinct().ToList();
        var sessionRepIds = sessions.Where(s => s.SalesRepId != null).Select(s => s.SalesRepId!.Value).Distinct().ToList();
        var reps = await db.Set<SalesRep>().AsNoTracking().Where(r => (r.UserId != null && userIds.Contains(r.UserId.Value)) || sessionRepIds.Contains(r.SalesRepId))
            .Select(r => new { r.SalesRepId, r.UserId, r.SalesRouteId, r.IsActive }).ToListAsync(ct);
        var assignments = await db.Set<SalesRouteAssignment>().AsNoTracking().Where(a => a.IsActive && a.ValidTo == null && userIds.Contains(a.UserId))
            .Select(a => new { a.UserId, a.SalesRouteId, a.IsPrimary, a.SalesRouteAssignmentId }).ToListAsync(ct);
        var result = new Dictionary<(int, int?), (int?, string?)>();
        foreach (var key in sessions.Select(s => (s.UserId, s.SalesRepId)).Distinct())
        {
            int? route = key.SalesRepId is int rid ? reps.FirstOrDefault(r => r.SalesRepId == rid)?.SalesRouteId : null;
            route ??= reps.Where(r => r.UserId == key.UserId && r.IsActive && r.SalesRouteId != null).OrderBy(r => r.SalesRepId).Select(r => r.SalesRouteId).FirstOrDefault();
            route ??= assignments.Where(a => a.UserId == key.UserId).OrderByDescending(a => a.IsPrimary).ThenBy(a => a.SalesRouteAssignmentId)
                .Select(a => (int?)a.SalesRouteId).FirstOrDefault();
            result[key] = (route, null);
        }
        var routeIds = result.Values.Select(v => v.Item1).OfType<int>().Distinct().ToList();
        if (routeIds.Count == 0) return result;
        var names = await db.Set<SalesRoute>().AsNoTracking().Where(r => routeIds.Contains(r.SalesRouteId)).ToDictionaryAsync(r => r.SalesRouteId, r => r.Name, ct);
        foreach (var key in result.Keys.ToList())
            if (result[key].Item1 is int r) result[key] = (r, names.GetValueOrDefault(r));
        return result;
    }

    /// <summary>Vendedores con jornadas en los últimos 366 días (para el filtro del informe).</summary>
    private async Task<IReadOnlyList<SalesFieldSellerDto>> SellersAsync(CancellationToken ct)
    {
        var since = clock.UtcNow.AddDays(-R.MaxReportDays);
        var ids = await Sessions.AsNoTracking().Where(s => s.IsActive && s.StartedAtUtc >= since).Select(s => s.UserId).Distinct().ToListAsync(ct);
        var names = await UserNamesAsync(ids, ct);
        return ids.Select(id => new SalesFieldSellerDto(id, names.GetValueOrDefault(id) ?? string.Empty))
            .OrderBy(s => s.Name, StringComparer.CurrentCultureIgnoreCase).ThenBy(s => s.UserId).ToList();
    }

    private async Task<Dictionary<int, string>> UserNamesAsync(IReadOnlyCollection<int> ids, CancellationToken ct)
    {
        if (ids.Count == 0) return new();
        var list = ids.Distinct().ToList();
        return await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName ?? u.Email ?? string.Empty, ct);
    }

    private (DateOnly From, DateOnly To) Range(DateOnly? from, DateOnly? to)
    {
        var (f, t, error) = R.ReportRange(from, to, clock.Today);
        if (error is not null) throw new ValidationException("from", error);
        return (f, t);
    }

    private static decimal? Pct(int part, int whole) => whole == 0 ? null : Math.Round(part * 100m / whole, 1, MidpointRounding.AwayFromZero);
}
