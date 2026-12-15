namespace Teikem.Infrastructure.Contracts;

// Lote 256 — ruta del vendedor en campo. App (api/v1/sales-field, sales.fieldtrack; solo sus jornadas) e informe (api/v1/sales-analysis/field/*,
// sales.analysis.view). Coordenadas en grados con 6 decimales; horas en UTC; días en la zona de la compañía.

// ================================================================ app

/// <summary>Valores globales de la app (appsettings SalesField): cada cuánto toma un punto, distancia mínima, cada cuánto sube el lote, radio de «cliente cercano»,
/// minutos y radio de una parada, a los cuántos minutos se vuelve a preguntar por un cliente al que dijo No, máximo de puntos por envío y días que se guardan los puntos.</summary>
public sealed record SalesFieldConfigDto(int PingEverySeconds, int MinDistanceMeters, int UploadEverySeconds, int NearbyRadiusMeters, int StopMinutes,
    int StopRadiusMeters, int SuggestCooldownMinutes, int MaxPointsPerBatch, int RetentionDays);

/// <summary>
/// Una visita de la jornada. DistanceToClientM = distancia a la ubicación que tenía el cliente antes (null si no tenía). Untracked = «sin rastreo» (registrada con
/// «Registrar visita», sin ubicación: Latitude y Longitude null).
/// </summary>
public sealed record SalesFieldVisitDto(Guid PublicId, Guid ClientPublicId, string ClientCode, string ClientName, DateTime ArrivedAtUtc, DateTime? LeftAtUtc,
    decimal? Latitude, decimal? Longitude, decimal? AccuracyM, string Source, int? DistanceToClientM, bool ClientLocationUpdated, string? Note, bool Untracked);

/// <summary>Una jornada con sus visitas (en orden de llegada). IsOpen = sin cerrar.</summary>
public sealed record SalesFieldSessionDto(Guid PublicId, string Mode, DateTime StartedAtUtc, DateTime? EndedAtUtc, string? EndReason, bool IsOpen,
    decimal? StartLat, decimal? StartLng, decimal? EndLat, decimal? EndLng, int PingCount, IReadOnlyList<SalesFieldVisitDto> Visits);

/// <summary>La jornada abierta del usuario (Active false y Session null si no tiene).</summary>
public sealed record SalesFieldCurrentDto(bool Active, SalesFieldSessionDto? Session);

/// <summary>Abrir jornada: modo TRACK o CHECKIN y, opcional, dónde está.</summary>
public sealed record SalesFieldStartRequest(string? Mode, decimal? Lat = null, decimal? Lng = null);

/// <summary>Cerrar jornada: opcional, dónde está.</summary>
public sealed record SalesFieldEndRequest(decimal? Lat = null, decimal? Lng = null);

/// <summary>Un punto del camino: hora UTC del teléfono, coordenadas, precisión (m) y velocidad (m/s) opcionales.</summary>
public sealed record SalesFieldPointDto(DateTime CapturedAtUtc, decimal Lat, decimal Lng, decimal? AccuracyM = null, decimal? SpeedMps = null);

/// <summary>Lote de puntos (máximo 200).</summary>
public sealed record SalesFieldPingsRequest(IReadOnlyList<SalesFieldPointDto>? Points);

/// <summary>Resultado del lote: guardados, descartados por inválidos (rango o fuera de la jornada) y repetidos (misma hora ya guardada o repetida en el lote).</summary>
public sealed record SalesFieldPingsResultDto(int Accepted, int Invalid, int Duplicates);

/// <summary>
/// «Llegué a un cliente»: ClientId = PublicId del cliente; dónde está (obligatorio); Source MANUAL (por omisión: actualiza la ubicación del cliente) o SUGGESTED
/// (la sugirió la app; no la cambia); ArrivedAtUtc (por omisión ahora; la app lo manda si la registró sin señal); nota opcional (hasta 500).
/// </summary>
public sealed record SalesFieldVisitRequest(Guid? ClientId, decimal? Lat, decimal? Lng, decimal? AccuracyM = null, string? Source = null, DateTime? ArrivedAtUtc = null,
    string? Note = null);

/// <summary>Marcar la salida de una visita (por omisión ahora).</summary>
public sealed record SalesFieldLeaveRequest(DateTime? LeftAtUtc = null);

/// <summary>
/// 2026-12-15 — «Registrar visita» sin rastreo (sin GPS ni jornada abierta): ClientId = PublicId del cliente; ArrivedAtUtc (por omisión ahora; hasta 24 h atrás);
/// LeftAtUtc opcional (no antes de la llegada ni futura); nota opcional (hasta 500). Va a la jornada abierta del vendedor si la hay (y la llegada cae en ella) o,
/// si no, a su jornada «Sin rastreo» (NOTRACK) de ese día.
/// </summary>
public sealed record SalesFieldUntrackedVisitRequest(Guid? ClientId, DateTime? ArrivedAtUtc = null, DateTime? LeftAtUtc = null, string? Note = null);

/// <summary>Una jornada del historial propio.</summary>
public sealed record SalesFieldSessionListItemDto(Guid PublicId, string Mode, DateTime StartedAtUtc, DateTime? EndedAtUtc, string? EndReason, bool IsOpen,
    int VisitCount, int ClientCount);

/// <summary>Un cliente con ubicación conocida dentro del radio (DistanceM en metros, entero).</summary>
public sealed record SalesFieldNearbyClientDto(Guid PublicId, string Code, string Name, int DistanceM);

// ================================================================ informe

/// <summary>Un vendedor que aparece en el informe (para el filtro).</summary>
public sealed record SalesFieldSellerDto(int UserId, string Name);

/// <summary>
/// Una jornada en el informe. Date = día de la compañía en que empezó. SalesRouteId/SalesRouteName = la ruta del vendedor (la de su representante o, si no, la
/// ruta donde es persona vigente). Km = recorridos (camino de la jornada; KmEstimated = en línea recta entre inicio, visitas y cierre porque no hay camino);
/// FieldMinutes = del inicio al cierre (o a ahora si sigue abierta); VisitMinutes = suma de duraciones de las visitas (HasEstimatedVisits si alguna salida es estimada);
/// TravelMinutes = el resto. OrderCount/OrderTotal = órdenes de venta que el vendedor solicitó ese día (sin borradores ni canceladas) atribuidas a esta jornada.
/// UntrackedVisits = visitas «sin rastreo» (sin ubicación). Mode NOTRACK = la jornada «Sin rastreo» que junta las visitas registradas sin jornada abierta.
/// </summary>
public sealed record SalesFieldDayRowDto(Guid SessionPublicId, DateOnly Date, int UserId, string UserName, int? SalesRouteId, string? SalesRouteName, string Mode,
    DateTime StartedAtUtc, DateTime? EndedAtUtc, bool IsOpen, string? EndReason, int VisitCount, int ClientCount, int LocationsUpdated, decimal? Km, bool KmEstimated,
    int FieldMinutes, int VisitMinutes, int TravelMinutes, bool HasEstimatedVisits, int OrderCount, decimal OrderTotal, int UntrackedVisits);

/// <summary>Totales del período (ClientCount = clientes distintos visitados en todo el período).</summary>
public sealed record SalesFieldDaysTotalsDto(int Sessions, int Sellers, int VisitCount, int ClientCount, int LocationsUpdated, decimal Km, int FieldMinutes,
    int VisitMinutes, int TravelMinutes, int OrderCount, decimal OrderTotal);

/// <summary>Jornadas del período (más nuevas primero) con sus totales y los vendedores con jornadas en los últimos 366 días (para el filtro).</summary>
public sealed record SalesFieldDaysDto(DateOnly From, DateOnly To, IReadOnlyList<SalesFieldDayRowDto> Rows, SalesFieldDaysTotalsDto Totals,
    IReadOnlyList<SalesFieldSellerDto> Sellers);

/// <summary>
/// Una visita en el detalle de la jornada. Seq = orden (1..n). LeftAtUtc = la marcada o la estimada (LeftEstimated); DurationMinutes null si no se pudo estimar.
/// DistanceToClientM = a la ubicación que tenía el cliente; PrevClientLat/PrevClientLng = la que tenía si esta visita la cambió. KmFromPrevious y MinutesFromPrevious =
/// desde la visita anterior (o desde el inicio de la jornada en la primera). OrderCount/OrderTotal = órdenes que el vendedor le solicitó a ese cliente ese día.
/// Untracked = «sin rastreo» (Latitude y Longitude null): no va en el mapa, KmFromPrevious null y la duración solo si se marcó la salida (nunca se estima).
/// </summary>
public sealed record SalesFieldReportVisitDto(int Seq, Guid VisitPublicId, Guid ClientPublicId, string ClientCode, string ClientName, string? ChainName,
    string? SalesRouteName, DateTime ArrivedAtUtc, DateTime? LeftAtUtc, bool LeftEstimated, int? DurationMinutes, int? DistanceToClientM, string Source,
    bool ClientLocationUpdated, decimal? Latitude, decimal? Longitude, decimal? PrevClientLat, decimal? PrevClientLng, decimal? KmFromPrevious,
    int? MinutesFromPrevious, int OrderCount, decimal OrderTotal, string? Note, bool Untracked);

/// <summary>Un punto del camino para el mapa.</summary>
public sealed record SalesFieldPathPointDto(decimal Lat, decimal Lng, DateTime CapturedAtUtc);

/// <summary>
/// Detalle de una jornada: encabezado (la fila del informe), visitas y camino (a lo sumo 1500 puntos; PathReduced = se redujo; PathPointCount = los guardados). Los
/// puntos se borran a los 60 días: una jornada vieja trae el camino vacío.
/// </summary>
public sealed record SalesFieldSessionReportDto(SalesFieldDayRowDto Header, IReadOnlyList<SalesFieldReportVisitDto> Visits, IReadOnlyList<SalesFieldPathPointDto> Path,
    int PathPointCount, bool PathReduced);

/// <summary>Un cliente asignado sin visita en el período, con su última visita (de cualquier fecha anterior; null = nunca) y si tiene ubicación conocida.</summary>
public sealed record SalesFieldNotVisitedDto(Guid ClientPublicId, string Code, string Name, DateTime? LastVisitAtUtc, bool HasLocation);

/// <summary>
/// Cobertura de un vendedor: clientes asignados (Client.SalesRepId → SalesRep.UserId, activos), visitados en el período, los que faltan, el porcentaje (null sin
/// asignados), visitas a clientes que no son suyos y la lista de los no visitados.
/// </summary>
public sealed record SalesFieldCoverageSellerDto(int UserId, string UserName, int AssignedClients, int VisitedClients, int MissingClients, decimal? CoveragePct,
    int OtherClientsVisited, IReadOnlyList<SalesFieldNotVisitedDto> NotVisited);

/// <summary>Totales de la cobertura.</summary>
public sealed record SalesFieldCoverageTotalsDto(int AssignedClients, int VisitedClients, int MissingClients, decimal? CoveragePct);

/// <summary>Cobertura de clientes del período, por vendedor.</summary>
public sealed record SalesFieldCoverageDto(DateOnly From, DateOnly To, IReadOnlyList<SalesFieldCoverageSellerDto> Sellers, SalesFieldCoverageTotalsDto Totals);
