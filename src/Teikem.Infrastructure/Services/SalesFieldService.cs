using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Teikem.Domain.Clients;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using R = Teikem.Domain.Sales.SalesFieldRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Valores GLOBALES de la ruta del vendedor en campo (appsettings `SalesField`), iguales para todas las compañías: cada cuánto toma un punto la app y a qué distancia
/// mínima, cada cuánto sube el lote, el radio de «cliente cercano», cuánto debe durar una parada y en qué radio, a los cuántos minutos se vuelve a preguntar por un
/// cliente al que el vendedor dijo No y cuántos días se guardan los puntos del camino.
/// </summary>
public sealed class SalesFieldOptions
{
    public int PingEverySeconds { get; set; } = 300;
    public int MinDistanceMeters { get; set; } = 100;
    public int UploadEverySeconds { get; set; } = 300;
    public int NearbyRadiusMeters { get; set; } = 75;
    public int StopMinutes { get; set; } = 3;
    public int StopRadiusMeters { get; set; } = 50;
    public int SuggestCooldownMinutes { get; set; } = 120;
    public int RetentionDays { get; set; } = 60;
}

/// <summary>
/// Lote 256 — la app del vendedor en campo (api/v1/sales-field, sales.fieldtrack): abrir la jornada (cierra la abierta anterior con AUTO_CLOSED), recibir los lotes de
/// puntos del camino (también tardíos, hasta 24 h después del cierre), «Llegué a un cliente» (la llegada MANUAL actualiza la ubicación del cliente y guarda la
/// anterior en la visita; la SUGGESTED no la toca), marcar la salida, cerrar la jornada, el historial propio y los clientes cercanos.
/// <para>
/// El usuario y la compañía salen de la sesión: cada uno solo ve y toca SUS jornadas (una ajena o de otra compañía da 404 sin decir de quién es). Los reintentos de
/// la app sin señal no duplican nada: los puntos se descartan por hora repetida y la visita con el mismo cliente y la misma llegada devuelve la que ya existe.
/// </para>
/// <para>
/// 2026-12-15 — «Registrar visita» sin rastreo (<see cref="AddUntrackedVisitAsync"/>): una visita sin ubicación que no pide GPS ni abre seguimiento.
/// </para>
/// </summary>
public sealed class SalesFieldService(TeikemDbContext db, ITenantContext tenant, IOptions<SalesFieldOptions> options, ITenantClock clock)
{
    private const string SessionWhat = "Jornada";
    private const string VisitWhat = "Visita";
    private const string ClientWhat = "Cliente";
    private const decimal MaxAccuracyM = 99_999m;
    private const decimal MaxSpeedMps = 999m;

    private SalesFieldOptions O => options.Value;
    private int TenantId => ((TenantContext)tenant).RequireTenantId();
    private int UserId => ((TenantContext)tenant).RequireUserId();
    private IQueryable<SalesFieldSession> Sessions => db.Set<SalesFieldSession>();
    private IQueryable<SalesFieldVisit> Visits => db.Set<SalesFieldVisit>();
    private IQueryable<SalesFieldPing> Pings => db.Set<SalesFieldPing>();

    public SalesFieldConfigDto Config() => new(O.PingEverySeconds, O.MinDistanceMeters, O.UploadEverySeconds, O.NearbyRadiusMeters, O.StopMinutes, O.StopRadiusMeters,
        O.SuggestCooldownMinutes, R.MaxPointsPerBatch, Math.Max(1, O.RetentionDays));

    // ================================================================ jornada

    /// <summary>La jornada abierta del usuario con sus visitas; Active false si no tiene.</summary>
    public async Task<SalesFieldCurrentDto> CurrentAsync(CancellationToken ct)
    {
        var uid = UserId;
        var id = await Sessions.AsNoTracking().Where(s => s.UserId == uid && s.IsActive && s.EndedAtUtc == null)
            .OrderByDescending(s => s.StartedAtUtc).Select(s => (int?)s.SalesFieldSessionId).FirstOrDefaultAsync(ct);
        return id is int sid ? new SalesFieldCurrentDto(true, await SessionDtoAsync(sid, ct)) : new SalesFieldCurrentDto(false, null);
    }

    /// <summary>
    /// Abre una jornada (TRACK o CHECKIN → 400 si no) con la ubicación opcional (las dos coordenadas o ninguna → 400). La abierta anterior del usuario se cierra con
    /// AUTO_CLOSED en la misma transacción. SalesRepId = el representante activo ligado al usuario (si hay).
    /// </summary>
    public async Task<SalesFieldSessionDto> StartAsync(SalesFieldStartRequest? req, CancellationToken ct)
    {
        var mode = R.NormalizeMode(req?.Mode) ?? throw new ValidationException("mode", R.ModeInvalidMessage);
        var (lat, lng, pointError) = R.OptionalPoint(req?.Lat, req?.Lng);
        if (pointError is not null) throw new ValidationException("lat", pointError);
        var (tid, uid, now) = (TenantId, UserId, clock.UtcNow);
        var repId = await db.Set<SalesRep>().AsNoTracking().Where(r => r.UserId == uid && r.IsActive).OrderBy(r => r.SalesRepId)
            .Select(r => (int?)r.SalesRepId).FirstOrDefaultAsync(ct);

        var newId = await db.RunInTransactionAsync(async c =>
        {
            var open = await db.Set<SalesFieldSession>().Where(s => s.UserId == uid && s.IsActive && s.EndedAtUtc == null).ToListAsync(c);
            foreach (var s in open)
            {
                s.EndedAtUtc = now < s.StartedAtUtc ? s.StartedAtUtc : now;
                s.EndReason = SalesFieldCodes.EndAutoClosed;
            }
            if (open.Count > 0) await db.SaveGuardedAsync(R.OpenSessionRaceMessage, c);
            var session = new SalesFieldSession
            {
                PublicId = Guid.NewGuid(), TenantId = tid, UserId = uid, SalesRepId = repId, Mode = mode, StartedAtUtc = now, StartLat = lat, StartLng = lng, IsActive = true,
            };
            db.Set<SalesFieldSession>().Add(session);
            await db.SaveGuardedAsync(R.OpenSessionRaceMessage, c);
            return session.SalesFieldSessionId;
        }, ct);
        return await SessionDtoAsync(newId, ct);
    }

    /// <summary>Cierra la jornada (EndReason USER) con la ubicación opcional. Idempotente: una jornada ya cerrada se devuelve tal cual. 404 si no es suya.</summary>
    public async Task<SalesFieldSessionDto> EndAsync(Guid publicId, SalesFieldEndRequest? req, CancellationToken ct)
    {
        var (lat, lng, pointError) = R.OptionalPoint(req?.Lat, req?.Lng);
        if (pointError is not null) throw new ValidationException("lat", pointError);
        var session = await OwnSessionAsync(publicId, tracked: true, ct);
        if (session.EndedAtUtc is null)
        {
            var now = clock.UtcNow;
            session.EndedAtUtc = now < session.StartedAtUtc ? session.StartedAtUtc : now;
            session.EndReason = SalesFieldCodes.EndUser;
            session.EndLat = lat;
            session.EndLng = lng;
            await db.SaveGuardedAsync(R.OpenSessionRaceMessage, ct);
        }
        return await SessionDtoAsync(session.SalesFieldSessionId, ct);
    }

    /// <summary>Historial propio, de la más nueva a la más vieja (take de 1 a 100; 20 por omisión).</summary>
    public async Task<IReadOnlyList<SalesFieldSessionListItemDto>> ListAsync(int take, CancellationToken ct)
    {
        var uid = UserId;
        take = Math.Clamp(take <= 0 ? 20 : take, 1, R.MaxHistory);
        var sessions = await Sessions.AsNoTracking().Where(s => s.UserId == uid && s.IsActive)
            .OrderByDescending(s => s.StartedAtUtc).ThenByDescending(s => s.SalesFieldSessionId).Take(take).ToListAsync(ct);
        if (sessions.Count == 0) return Array.Empty<SalesFieldSessionListItemDto>();
        var ids = sessions.Select(s => s.SalesFieldSessionId).ToList();
        var visits = await Visits.AsNoTracking().Where(v => v.IsActive && ids.Contains(v.SalesFieldSessionId))
            .Select(v => new { v.SalesFieldSessionId, v.ClientId }).ToListAsync(ct);
        var bySession = visits.GroupBy(v => v.SalesFieldSessionId).ToDictionary(g => g.Key, g => (Count: g.Count(), Clients: g.Select(x => x.ClientId).Distinct().Count()));
        return sessions.Select(s =>
        {
            var (count, clients) = bySession.GetValueOrDefault(s.SalesFieldSessionId);
            return new SalesFieldSessionListItemDto(s.PublicId, s.Mode, s.StartedAtUtc, s.EndedAtUtc, s.EndReason, s.EndedAtUtc is null, count, clients);
        }).ToList();
    }

    // ================================================================ puntos

    /// <summary>
    /// Recibe un lote de puntos (400 si pasa de 200). Se descarta lo inválido (coordenadas fuera de rango o (0,0), hora fuera de la jornada o futura) y lo repetido
    /// (misma hora ya guardada o repetida en el lote). Una jornada cerrada recibe lotes tardíos hasta 24 h después del cierre (409 después). 404 si no es suya.
    /// </summary>
    public async Task<SalesFieldPingsResultDto> AddPingsAsync(Guid publicId, SalesFieldPingsRequest? req, CancellationToken ct)
    {
        var points = req?.Points ?? Array.Empty<SalesFieldPointDto>();
        if (points.Count > R.MaxPointsPerBatch) throw new ValidationException("points", R.TooManyPointsMessage);
        var session = await OwnSessionAsync(publicId, tracked: false, ct);
        var now = clock.UtcNow;
        if (R.AcceptsLateData(session.EndedAtUtc, now) is { } late) throw new ConflictException(late);
        if (points.Count == 0) return new SalesFieldPingsResultDto(0, 0, 0);

        var valid = points.Where(p => p is not null)
            .Select(p => p with { CapturedAtUtc = Utc(p.CapturedAtUtc) })
            .Where(p => R.AcceptablePoint((double)p.Lat, (double)p.Lng, p.CapturedAtUtc, session.StartedAtUtc, session.EndedAtUtc, now))
            .ToList();
        var invalid = points.Count - valid.Count;
        var unique = valid.GroupBy(p => p.CapturedAtUtc).Select(g => g.First()).ToList();
        var duplicates = valid.Count - unique.Count;
        if (unique.Count > 0)
        {
            var (min, max) = (unique.Min(p => p.CapturedAtUtc), unique.Max(p => p.CapturedAtUtc));
            var sid = session.SalesFieldSessionId;
            var existing = (await Pings.AsNoTracking().Where(p => p.SalesFieldSessionId == sid && p.CapturedAtUtc >= min && p.CapturedAtUtc <= max)
                .Select(p => p.CapturedAtUtc).ToListAsync(ct)).ToHashSet();
            var fresh = unique.Where(p => !existing.Contains(p.CapturedAtUtc)).ToList();
            duplicates += unique.Count - fresh.Count;
            unique = fresh;
            var tid = TenantId;
            foreach (var p in unique)
                db.Set<SalesFieldPing>().Add(new SalesFieldPing
                {
                    TenantId = tid, SalesFieldSessionId = sid, CapturedAtUtc = p.CapturedAtUtc, Latitude = R.Round6(p.Lat), Longitude = R.Round6(p.Lng),
                    AccuracyM = R.Measure(p.AccuracyM, MaxAccuracyM, 1), SpeedMps = R.Measure(p.SpeedMps, MaxSpeedMps, 2),
                });
            if (unique.Count > 0) await db.SaveChangesAsync(ct);
        }
        return new SalesFieldPingsResultDto(unique.Count, invalid, duplicates);
    }

    // ================================================================ visitas

    /// <summary>
    /// «Llegué a un cliente». 400 sin cliente, sin ubicación o con ubicación inválida, origen inválido, nota larga u hora de llegada futura o fuera de la jornada;
    /// 404 si la jornada no es suya o el cliente no es de la compañía (o está inactivo); 409 si la jornada está cerrada (solo admite visitas tardías con su hora de
    /// llegada, hasta 24 h después del cierre). Calcula la distancia a la ubicación que tenía el cliente. MANUAL: la ubicación del cliente pasa a ser la de la visita
    /// (la anterior queda en la visita). SUGGESTED: no la cambia. Idempotente por cliente y hora de llegada.
    /// </summary>
    public async Task<SalesFieldVisitDto> AddVisitAsync(Guid publicId, SalesFieldVisitRequest? req, CancellationToken ct)
    {
        if (req?.ClientId is not Guid clientPublicId || clientPublicId == Guid.Empty) throw new ValidationException("clientId", R.ClientRequiredMessage);
        var source = R.NormalizeSource(req.Source) ?? throw new ValidationException("source", R.SourceInvalidMessage);
        var (lat, lng, pointError) = R.RequiredPoint(req.Lat, req.Lng);
        if (pointError is not null) throw new ValidationException("lat", pointError);
        var (note, noteError) = R.NormalizeNote(req.Note);
        if (noteError is not null) throw new ValidationException("note", noteError);

        var session = await OwnSessionAsync(publicId, tracked: false, ct);
        var now = clock.UtcNow;
        if (session.EndedAtUtc is not null)
        {
            if (R.AcceptsLateData(session.EndedAtUtc, now) is { } late) throw new ConflictException(late);
            if (req.ArrivedAtUtc is null) throw new ConflictException(R.SessionClosedMessage);
        }
        var arrived = req.ArrivedAtUtc is DateTime a ? Utc(a) : now;
        if (arrived > now + R.FutureTolerance) throw new ValidationException("arrivedAtUtc", R.ArrivedInFutureMessage);
        if (arrived < session.StartedAtUtc - R.FutureTolerance || (session.EndedAtUtc is DateTime end && arrived > end + R.FutureTolerance))
            throw new ValidationException("arrivedAtUtc", R.ArrivedOutsideSessionMessage);
        if (arrived < session.StartedAtUtc) arrived = session.StartedAtUtc;

        var client = await db.Clients.FirstOrDefaultAsync(c => c.PublicId == clientPublicId && c.IsActive, ct) ?? throw new NotFoundException(ClientWhat, clientPublicId);
        var sid = session.SalesFieldSessionId;
        var already = await Visits.AsNoTracking().Where(v => v.SalesFieldSessionId == sid && v.ClientId == client.ClientId && v.ArrivedAtUtc == arrived && v.IsActive)
            .Select(v => (int?)v.SalesFieldVisitId).FirstOrDefaultAsync(ct);
        if (already is int existingId) return (await VisitDtosAsync(sid, existingId, ct)).Single();

        int? distance = client.GeoLatitude is decimal clat && client.GeoLongitude is decimal clng
            ? (int)Math.Round(R.HaversineMeters((double)clat, (double)clng, (double)lat, (double)lng), MidpointRounding.AwayFromZero)
            : null;
        var visit = new SalesFieldVisit
        {
            PublicId = Guid.NewGuid(), TenantId = TenantId, SalesFieldSessionId = sid, ClientId = client.ClientId, ArrivedAtUtc = arrived, Latitude = lat, Longitude = lng,
            AccuracyM = R.Measure(req.AccuracyM, MaxAccuracyM, 1), Source = source, DistanceToClientM = distance, Note = note, IsActive = true,
        };
        if (source == SalesFieldCodes.SourceManual)
        {
            visit.PrevClientLat = client.GeoLatitude;
            visit.PrevClientLng = client.GeoLongitude;
            visit.ClientLocationUpdated = true;
            client.GeoLatitude = lat;
            client.GeoLongitude = lng;
            client.GeoUpdatedAtUtc = now;
            client.GeoUpdatedBy = UserId;
            client.GeoSource = SalesFieldCodes.GeoSourceFieldVisit;
        }
        db.Set<SalesFieldVisit>().Add(visit);
        await db.SaveGuardedAsync(R.OpenSessionRaceMessage, ct);
        return (await VisitDtosAsync(sid, visit.SalesFieldVisitId, ct)).Single();
    }

    /// <summary>
    /// Marca la salida de una visita (por omisión ahora). 400 si es antes de la llegada o futura; 404 si la jornada o la visita no son suyas; 409 si ya tenía otra
    /// salida (repetir la misma no cambia nada) o la jornada se cerró hace más de 24 h. En una jornada «Sin rastreo» (NOTRACK) el cierre se corre a la salida si es
    /// posterior (la jornada abarca de la primera llegada a la última salida del día).
    /// </summary>
    public async Task<SalesFieldVisitDto> LeaveAsync(Guid publicId, Guid visitPublicId, SalesFieldLeaveRequest? req, CancellationToken ct)
    {
        var session = await OwnSessionAsync(publicId, tracked: true, ct);
        var now = clock.UtcNow;
        if (R.AcceptsLateData(session.EndedAtUtc, now) is { } late) throw new ConflictException(late);
        var sid = session.SalesFieldSessionId;
        var visit = await db.Set<SalesFieldVisit>().FirstOrDefaultAsync(v => v.SalesFieldSessionId == sid && v.PublicId == visitPublicId && v.IsActive, ct)
                    ?? throw new NotFoundException(VisitWhat, visitPublicId, true);
        var left = req?.LeftAtUtc is DateTime l ? Utc(l) : now;
        if (left > now + R.FutureTolerance) throw new ValidationException("leftAtUtc", R.LeftInFutureMessage);
        if (left < visit.ArrivedAtUtc) throw new ValidationException("leftAtUtc", R.LeftBeforeArrivedMessage);
        if (visit.LeftAtUtc is DateTime prev)
        {
            if (prev == left) return (await VisitDtosAsync(sid, visit.SalesFieldVisitId, ct)).Single();
            throw new ConflictException(R.AlreadyLeftMessage);
        }
        visit.LeftAtUtc = left;
        if (session.Mode == SalesFieldCodes.ModeNoTrack && session.EndedAtUtc is DateTime end && left > end) session.EndedAtUtc = left;
        await db.SaveChangesAsync(ct);
        return (await VisitDtosAsync(sid, visit.SalesFieldVisitId, ct)).Single();
    }

    // ================================================================ visitas sin rastreo (2026-12-15)

    /// <summary>
    /// «Registrar visita» sin rastreo: el vendedor anota que estuvo en un cliente SIN ubicación (no se pide permiso de GPS ni se abre seguimiento). 400 sin cliente,
    /// nota larga, llegada futura o de hace más de 24 h, salida antes de la llegada o futura; 404 si el cliente no es de la compañía (o está inactivo). La visita va a
    /// la jornada abierta del vendedor si la llegada cae en ella; si no, a su jornada «Sin rastreo» (NOTRACK) de ese día, que se crea ya cerrada y se estira de la
    /// primera llegada a la última salida (o llegada). No toca la ubicación del cliente ni mide distancias. Idempotente por jornada, cliente y hora de llegada.
    /// </summary>
    public async Task<SalesFieldVisitDto> AddUntrackedVisitAsync(SalesFieldUntrackedVisitRequest? req, CancellationToken ct)
    {
        if (req?.ClientId is not Guid clientPublicId || clientPublicId == Guid.Empty) throw new ValidationException("clientId", R.ClientRequiredMessage);
        var (note, noteError) = R.NormalizeNote(req.Note);
        if (noteError is not null) throw new ValidationException("note", noteError);
        var now = clock.UtcNow;
        var arrived = req.ArrivedAtUtc is DateTime a ? Utc(a) : now;
        if (arrived > now + R.FutureTolerance) throw new ValidationException("arrivedAtUtc", R.ArrivedInFutureMessage);
        if (arrived < now - TimeSpan.FromHours(R.LateGraceHours)) throw new ValidationException("arrivedAtUtc", R.UntrackedTooOldMessage);
        DateTime? left = req.LeftAtUtc is DateTime l ? Utc(l) : null;
        if (left is DateTime lf)
        {
            if (lf > now + R.FutureTolerance) throw new ValidationException("leftAtUtc", R.LeftInFutureMessage);
            if (lf < arrived) throw new ValidationException("leftAtUtc", R.LeftBeforeArrivedMessage);
        }

        var client = await db.Clients.AsNoTracking().Where(c => c.PublicId == clientPublicId && c.IsActive).Select(c => (int?)c.ClientId).FirstOrDefaultAsync(ct)
                     ?? throw new NotFoundException(ClientWhat, clientPublicId);
        var (tid, uid) = (TenantId, UserId);
        var day = clock.DayOf(arrived);
        var (dayFrom, dayTo) = (clock.StartOfDayUtc(day), clock.StartOfDayUtc(day.AddDays(1)));
        var repId = await db.Set<SalesRep>().AsNoTracking().Where(r => r.UserId == uid && r.IsActive).OrderBy(r => r.SalesRepId)
            .Select(r => (int?)r.SalesRepId).FirstOrDefaultAsync(ct);

        var (sid, visitId) = await db.RunInTransactionAsync(async c =>
        {
            // la jornada abierta, si la llegada cae en ella; si no, la «Sin rastreo» del día (o una nueva, ya cerrada)
            var session = await db.Set<SalesFieldSession>().Where(s => s.UserId == uid && s.IsActive && s.EndedAtUtc == null)
                .OrderByDescending(s => s.StartedAtUtc).FirstOrDefaultAsync(c);
            if (session is not null && arrived < session.StartedAtUtc - R.FutureTolerance) session = null;
            var at = session is not null && arrived < session.StartedAtUtc ? session.StartedAtUtc : arrived;
            var until = left is DateTime x && x > at ? x : at;
            if (session is null)
            {
                session = await db.Set<SalesFieldSession>()
                    .Where(s => s.UserId == uid && s.IsActive && s.Mode == SalesFieldCodes.ModeNoTrack && s.StartedAtUtc >= dayFrom && s.StartedAtUtc < dayTo)
                    .OrderBy(s => s.SalesFieldSessionId).FirstOrDefaultAsync(c);
                if (session is null)
                {
                    session = new SalesFieldSession
                    {
                        PublicId = Guid.NewGuid(), TenantId = tid, UserId = uid, SalesRepId = repId, Mode = SalesFieldCodes.ModeNoTrack, StartedAtUtc = at,
                        EndedAtUtc = until, EndReason = SalesFieldCodes.EndUser, IsActive = true,
                    };
                    db.Set<SalesFieldSession>().Add(session);
                    await db.SaveChangesAsync(c);
                }
                else
                {
                    if (at < session.StartedAtUtc) session.StartedAtUtc = at;
                    if (session.EndedAtUtc is not DateTime e || until > e) session.EndedAtUtc = until;
                }
            }
            var sessionId = session.SalesFieldSessionId;
            var already = await Visits.AsNoTracking().Where(v => v.SalesFieldSessionId == sessionId && v.ClientId == client && v.ArrivedAtUtc == at && v.IsActive)
                .Select(v => (int?)v.SalesFieldVisitId).FirstOrDefaultAsync(c);
            if (already is int existingId) return (sessionId, existingId);
            var visit = new SalesFieldVisit
            {
                PublicId = Guid.NewGuid(), TenantId = tid, SalesFieldSessionId = sessionId, ClientId = client, ArrivedAtUtc = at, LeftAtUtc = left is DateTime y && y >= at ? y : null,
                Latitude = null, Longitude = null, Source = SalesFieldCodes.SourceManual, Note = note, IsActive = true,
            };
            db.Set<SalesFieldVisit>().Add(visit);
            await db.SaveGuardedAsync(R.OpenSessionRaceMessage, c);
            return (sessionId, visit.SalesFieldVisitId);
        }, ct);
        return (await VisitDtosAsync(sid, visitId, ct)).Single();
    }

    /// <summary>Las visitas sin rastreo de hoy (día de la compañía) del vendedor, en cualquiera de sus jornadas, en orden de llegada.</summary>
    public async Task<IReadOnlyList<SalesFieldVisitDto>> UntrackedTodayAsync(CancellationToken ct)
    {
        var uid = UserId;
        var today = clock.Today;
        var (dayFrom, dayTo) = (clock.StartOfDayUtc(today), clock.StartOfDayUtc(today.AddDays(1)));
        var q = from v in Visits.AsNoTracking()
                join s in Sessions.AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                join c in db.Clients.AsNoTracking() on v.ClientId equals c.ClientId
                where s.UserId == uid && s.IsActive && v.IsActive && v.Latitude == null && v.ArrivedAtUtc >= dayFrom && v.ArrivedAtUtc < dayTo
                orderby v.ArrivedAtUtc, v.SalesFieldVisitId
                select new SalesFieldVisitDto(v.PublicId, c.PublicId, c.Code, c.Name, v.ArrivedAtUtc, v.LeftAtUtc, v.Latitude, v.Longitude, v.AccuracyM, v.Source,
                    v.DistanceToClientM, v.ClientLocationUpdated, v.Note, v.Latitude == null);
        return await q.ToListAsync(ct);
    }

    /// <summary>Marca la salida de una visita propia sin decir la jornada (la de «Registrar visita»). Mismas reglas que <see cref="LeaveAsync"/>; 404 si no es suya.</summary>
    public async Task<SalesFieldVisitDto> LeaveVisitAsync(Guid visitPublicId, SalesFieldLeaveRequest? req, CancellationToken ct)
    {
        var uid = UserId;
        var sessionPublicId = await (from v in Visits.AsNoTracking()
                                     join s in Sessions.AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                                     where v.PublicId == visitPublicId && v.IsActive && s.IsActive && s.UserId == uid
                                     select (Guid?)s.PublicId).FirstOrDefaultAsync(ct)
                              ?? throw new NotFoundException(VisitWhat, visitPublicId, true);
        return await LeaveAsync(sessionPublicId, visitPublicId, req, ct);
    }

    // ================================================================ clientes cercanos

    /// <summary>Hasta 5 clientes activos con ubicación conocida dentro del radio (SalesField:NearbyRadiusMeters), del más cercano al más lejano. 400 si la ubicación no es válida.</summary>
    public async Task<IReadOnlyList<SalesFieldNearbyClientDto>> NearbyAsync(decimal? lat, decimal? lng, CancellationToken ct)
    {
        var (la, ln, pointError) = R.RequiredPoint(lat, lng);
        if (pointError is not null) throw new ValidationException("lat", pointError);
        var radius = Math.Max(1, O.NearbyRadiusMeters);
        var (minLat, maxLat, minLng, maxLng) = R.BoundingBox((double)la, (double)ln, radius * 1.1);
        var (dMinLat, dMaxLat, dMinLng, dMaxLng) = ((decimal)minLat, (decimal)maxLat, (decimal)Math.Max(-180, minLng), (decimal)Math.Min(180, maxLng));
        var candidates = await db.Clients.AsNoTracking()
            .Where(c => c.IsActive && c.GeoLatitude != null && c.GeoLongitude != null
                        && c.GeoLatitude >= dMinLat && c.GeoLatitude <= dMaxLat && c.GeoLongitude >= dMinLng && c.GeoLongitude <= dMaxLng)
            .Select(c => new { c.ClientId, c.PublicId, c.Code, c.Name, Lat = c.GeoLatitude!.Value, Lng = c.GeoLongitude!.Value })
            .Take(500).ToListAsync(ct);
        var byId = candidates.ToDictionary(c => c.ClientId);
        return R.Nearby((double)la, (double)ln, candidates.Select(c => new GeoCandidate(c.ClientId, (double)c.Lat, (double)c.Lng)), radius)
            .Select(x =>
            {
                var c = byId[x.Client.Id];
                return new SalesFieldNearbyClientDto(c.PublicId, c.Code, c.Name, (int)Math.Round(x.DistanceM, MidpointRounding.AwayFromZero));
            }).ToList();
    }

    // ================================================================ retención

    /// <summary>Retención: borra los puntos del camino de esta compañía más viejos que SalesField:RetentionDays (60). Jornadas y visitas se quedan.</summary>
    public async Task<int> PurgeAsync(CancellationToken ct)
    {
        var cutoff = clock.UtcNow.AddDays(-Math.Max(1, O.RetentionDays));
        if (db.Database.IsRelational()) return await db.Set<SalesFieldPing>().Where(p => p.CapturedAtUtc < cutoff).ExecuteDeleteAsync(ct);
        var old = await db.Set<SalesFieldPing>().Where(p => p.CapturedAtUtc < cutoff).ToListAsync(ct);
        db.Set<SalesFieldPing>().RemoveRange(old);
        await db.SaveChangesAsync(ct);
        return old.Count;
    }

    // ================================================================ ayudantes

    private async Task<SalesFieldSession> OwnSessionAsync(Guid publicId, bool tracked, CancellationToken ct)
    {
        var uid = UserId;
        var q = Sessions.Where(s => s.PublicId == publicId && s.IsActive && s.UserId == uid);
        return await (tracked ? q : q.AsNoTracking()).FirstOrDefaultAsync(ct) ?? throw new NotFoundException(SessionWhat, publicId, true);
    }

    private async Task<SalesFieldSessionDto> SessionDtoAsync(int sessionId, CancellationToken ct)
    {
        var s = await Sessions.AsNoTracking().FirstAsync(x => x.SalesFieldSessionId == sessionId, ct);
        var pings = await Pings.AsNoTracking().CountAsync(p => p.SalesFieldSessionId == sessionId, ct);
        var visits = await VisitDtosAsync(sessionId, null, ct);
        return new SalesFieldSessionDto(s.PublicId, s.Mode, s.StartedAtUtc, s.EndedAtUtc, s.EndReason, s.EndedAtUtc is null, s.StartLat, s.StartLng, s.EndLat, s.EndLng,
            pings, visits);
    }

    private async Task<List<SalesFieldVisitDto>> VisitDtosAsync(int sessionId, int? visitId, CancellationToken ct)
    {
        var q = from v in Visits.AsNoTracking()
                join c in db.Clients.AsNoTracking() on v.ClientId equals c.ClientId
                where v.SalesFieldSessionId == sessionId && v.IsActive && (visitId == null || v.SalesFieldVisitId == visitId)
                orderby v.ArrivedAtUtc, v.SalesFieldVisitId
                select new SalesFieldVisitDto(v.PublicId, c.PublicId, c.Code, c.Name, v.ArrivedAtUtc, v.LeftAtUtc, v.Latitude, v.Longitude, v.AccuracyM, v.Source,
                    v.DistanceToClientM, v.ClientLocationUpdated, v.Note, v.Latitude == null);
        return await q.ToListAsync(ct);
    }

    /// <summary>La hora del teléfono como UTC (una sin zona se toma como UTC).</summary>
    private static DateTime Utc(DateTime d) => d.Kind switch
    {
        DateTimeKind.Utc => d,
        DateTimeKind.Local => d.ToUniversalTime(),
        _ => DateTime.SpecifyKind(d, DateTimeKind.Utc),
    };
}
