namespace Teikem.Domain.Sales;

/// <summary>Un punto del camino para las reglas (hora UTC, latitud y longitud en grados).</summary>
public readonly record struct GeoSample(DateTime AtUtc, double Lat, double Lng);

/// <summary>Un cliente con ubicación conocida, candidato a «cliente cercano».</summary>
public readonly record struct GeoCandidate(int Id, double Lat, double Lng);

/// <summary>Salida de una visita: la hora (null = no se puede estimar) y si es estimada.</summary>
public readonly record struct VisitExit(DateTime? LeftAtUtc, bool Estimated);

/// <summary>
/// Lote 256 — reglas puras de la «Ruta del vendedor en campo» (probadas con xunit): validar coordenadas y la jornada, distancia haversine, kilómetros del camino
/// (ignora saltos imposibles), estimar la salida de una visita, reducir los puntos del camino, detectar una parada y los clientes cercanos. Mensajes en español
/// exactos; su versión en inglés vive en Localization/en/ruta-vendedor.json.
/// </summary>
public static class SalesFieldRules
{
    /// <summary>Radio medio de la Tierra (m), el de la fórmula haversine.</summary>
    public const double EarthRadiusMeters = 6_371_000d;
    /// <summary>Máximo de puntos por envío de la app.</summary>
    public const int MaxPointsPerBatch = 200;
    /// <summary>Velocidad por encima de la cual un tramo es un salto del GPS (no se cuenta en los km).</summary>
    public const double MaxPlausibleSpeedKmh = 150d;
    /// <summary>Radio para estimar la salida de una visita: el último punto consecutivo a esta distancia del punto de la visita.</summary>
    public const double ExitRadiusMeters = 150d;
    /// <summary>Una jornada cerrada todavía recibe los lotes de puntos (y visitas) que la app no pudo mandar, hasta estas horas después del cierre.</summary>
    public const int LateGraceHours = 24;
    /// <summary>Tolerancia del reloj del teléfono hacia el futuro.</summary>
    public static readonly TimeSpan FutureTolerance = TimeSpan.FromMinutes(5);
    /// <summary>Máximo de puntos del camino que devuelve el informe de una jornada (se reducen).</summary>
    public const int MaxReportPoints = 1500;
    /// <summary>Máximo de clientes cercanos que devuelve /nearby.</summary>
    public const int MaxNearby = 5;
    /// <summary>Largo máximo de la nota de una visita.</summary>
    public const int NoteMaxLength = 500;
    /// <summary>Período máximo del informe (días).</summary>
    public const int MaxReportDays = 366;
    /// <summary>Historial propio en la app: máximo de jornadas.</summary>
    public const int MaxHistory = 100;

    public const string ModeInvalidMessage = "El modo de la jornada debe ser TRACK (persígueme) o CHECKIN (solo llegadas).";
    public const string CoordinatesInvalidMessage = "La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180.";
    public const string CoordinatesRequiredMessage = "La ubicación es obligatoria (latitud y longitud).";
    public const string TooManyPointsMessage = "Máximo 200 puntos por envío.";
    public const string SourceInvalidMessage = "El origen de la visita debe ser MANUAL o SUGGESTED.";
    public const string NoteTooLongMessage = "La nota de la visita admite hasta 500 caracteres.";
    public const string ClientRequiredMessage = "Escoge el cliente de la visita.";
    public const string SessionClosedMessage = "La jornada ya está cerrada.";
    public const string SessionClosedTooLongMessage = "La jornada se cerró hace más de 24 horas: ya no recibe puntos ni visitas.";
    public const string ArrivedInFutureMessage = "La hora de llegada no puede ser futura.";
    public const string ArrivedOutsideSessionMessage = "La hora de llegada debe caer dentro de la jornada.";
    public const string LeftBeforeArrivedMessage = "La hora de salida no puede ser anterior a la llegada.";
    public const string LeftInFutureMessage = "La hora de salida no puede ser futura.";
    public const string AlreadyLeftMessage = "Ya se marcó la salida de esta visita.";
    public const string OpenSessionRaceMessage = "Ya tienes una jornada abierta. Vuelve a intentarlo.";
    public const string DateRangeInvalidMessage = "La fecha «desde» no puede ser posterior a «hasta».";
    public const string DateRangeTooLongMessage = "El período del informe puede ser de hasta 366 días.";
    /// <summary>2026-12-15 — «Registrar visita» (sin rastreo): la llegada puede ser de hasta 24 horas atrás.</summary>
    public const string UntrackedTooOldMessage = "La hora de llegada de una visita sin rastreo puede ser de hasta 24 horas atrás.";

    // ---------------------------------------------------------------- validaciones

    /// <summary>Modo en mayúsculas si es TRACK o CHECKIN; null si no es válido.</summary>
    public static string? NormalizeMode(string? mode)
    {
        var m = mode?.Trim().ToUpperInvariant();
        return m is not null && SalesFieldCodes.Modes.Contains(m) ? m : null;
    }

    /// <summary>Origen de la visita en mayúsculas (MANUAL por omisión si viene vacío); null si no es válido.</summary>
    public static string? NormalizeSource(string? source)
    {
        if (string.IsNullOrWhiteSpace(source)) return SalesFieldCodes.SourceManual;
        var s = source.Trim().ToUpperInvariant();
        return SalesFieldCodes.Sources.Contains(s) ? s : null;
    }

    /// <summary>Latitud y longitud en rango, números de verdad y no (0,0): un teléfono sin señal a veces manda ceros.</summary>
    public static bool ValidCoordinate(double lat, double lng)
        => !double.IsNaN(lat) && !double.IsNaN(lng) && !double.IsInfinity(lat) && !double.IsInfinity(lng)
           && lat is >= -90 and <= 90 && lng is >= -180 and <= 180 && !(lat == 0 && lng == 0);

    public static bool ValidCoordinate(decimal lat, decimal lng) => ValidCoordinate((double)lat, (double)lng);

    /// <summary>
    /// Ubicación opcional (abrir y cerrar la jornada): las dos vacías = sin ubicación; una sola o fuera de rango = error. Devuelve las coordenadas redondeadas a 6
    /// decimales (lo que guarda DECIMAL(9,6)) o el mensaje.
    /// </summary>
    public static (decimal? Lat, decimal? Lng, string? Error) OptionalPoint(decimal? lat, decimal? lng)
    {
        if (lat is null && lng is null) return (null, null, null);
        if (lat is null || lng is null) return (null, null, CoordinatesRequiredMessage);
        if (!ValidCoordinate(lat.Value, lng.Value)) return (null, null, CoordinatesInvalidMessage);
        return (Round6(lat.Value), Round6(lng.Value), null);
    }

    /// <summary>Ubicación obligatoria (la visita).</summary>
    public static (decimal Lat, decimal Lng, string? Error) RequiredPoint(decimal? lat, decimal? lng)
    {
        if (lat is null || lng is null) return (0, 0, CoordinatesRequiredMessage);
        if (!ValidCoordinate(lat.Value, lng.Value)) return (0, 0, CoordinatesInvalidMessage);
        return (Round6(lat.Value), Round6(lng.Value), null);
    }

    /// <summary>Redondeo a 6 decimales (≈ 11 cm), lo que cabe en DECIMAL(9,6).</summary>
    public static decimal Round6(decimal v) => Math.Round(v, 6, MidpointRounding.AwayFromZero);

    /// <summary>Precisión (m) o velocidad (m/s) que cabe en la columna: negativa, NaN o enorme = null (no se guarda un dato basura).</summary>
    public static decimal? Measure(decimal? v, decimal max, int decimals)
        => v is null || v < 0 || v > max ? null : Math.Round(v.Value, decimals, MidpointRounding.AwayFromZero);

    /// <summary>Nota de la visita recortada (vacía = null) o el mensaje si pasa de 500.</summary>
    public static (string? Note, string? Error) NormalizeNote(string? note)
    {
        var n = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        return n is not null && n.Length > NoteMaxLength ? (null, NoteTooLongMessage) : (n, null);
    }

    /// <summary>
    /// ¿La jornada todavía recibe puntos o visitas? Abierta, o cerrada hace ≤ 24 h (lotes tardíos de la app sin señal). Devuelve el mensaje si ya no.
    /// </summary>
    public static string? AcceptsLateData(DateTime? endedAtUtc, DateTime nowUtc)
        => endedAtUtc is DateTime end && nowUtc - end > TimeSpan.FromHours(LateGraceHours) ? SessionClosedTooLongMessage : null;

    /// <summary>
    /// ¿El punto sirve para esta jornada? Coordenada válida y hora dentro de la jornada: desde el inicio (con la tolerancia del reloj) hasta el cierre (o ahora) más
    /// la tolerancia, y nunca futura.
    /// </summary>
    public static bool AcceptablePoint(double lat, double lng, DateTime capturedAtUtc, DateTime startedAtUtc, DateTime? endedAtUtc, DateTime nowUtc)
        => ValidCoordinate(lat, lng)
           && capturedAtUtc >= startedAtUtc - FutureTolerance
           && capturedAtUtc <= (endedAtUtc ?? nowUtc) + FutureTolerance
           && capturedAtUtc <= nowUtc + FutureTolerance;

    /// <summary>Período del informe en días de la compañía: por omisión los últimos 7 días hasta hoy; desde ≤ hasta y a lo sumo 366 días.</summary>
    public static (DateOnly From, DateOnly To, string? Error) ReportRange(DateOnly? from, DateOnly? to, DateOnly today)
    {
        var t = to ?? (from is DateOnly f0 && f0 > today ? f0 : today);
        var f = from ?? t.AddDays(-6);
        if (f > t) return (f, t, DateRangeInvalidMessage);
        if (t.DayNumber - f.DayNumber + 1 > MaxReportDays) return (f, t, DateRangeTooLongMessage);
        return (f, t, null);
    }

    // ---------------------------------------------------------------- distancias

    /// <summary>Distancia en metros por la fórmula haversine (esfera de radio 6,371 km).</summary>
    public static double HaversineMeters(double lat1, double lng1, double lat2, double lng2)
    {
        static double Rad(double d) => d * Math.PI / 180d;
        var dLat = Rad(lat2 - lat1);
        var dLng = Rad(lng2 - lng1);
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) + Math.Cos(Rad(lat1)) * Math.Cos(Rad(lat2)) * Math.Sin(dLng / 2) * Math.Sin(dLng / 2);
        return 2 * EarthRadiusMeters * Math.Asin(Math.Min(1d, Math.Sqrt(a)));
    }

    public static double HaversineMeters(GeoSample a, GeoSample b) => HaversineMeters(a.Lat, a.Lng, b.Lat, b.Lng);

    /// <summary>
    /// Kilómetros del camino (puntos ordenados por hora). Un tramo que exigiría más de 150 km/h es un salto del GPS: el punto se ignora y el camino sigue desde el
    /// último bueno. Si tres puntos seguidos parecen saltos, el salto era el punto de partida: el camino se reanuda desde el último sin sumar ese tramo.
    /// </summary>
    public static double PathKm(IReadOnlyList<GeoSample> points)
    {
        if (points.Count < 2) return 0;
        var meters = 0d;
        var anchor = points[0];
        var rejected = 0;
        for (var i = 1; i < points.Count; i++)
        {
            var p = points[i];
            var d = HaversineMeters(anchor, p);
            var seconds = (p.AtUtc - anchor.AtUtc).TotalSeconds;
            var kmh = seconds > 0 ? d / seconds * 3.6 : (d < 1 ? 0 : double.PositiveInfinity);
            if (kmh > MaxPlausibleSpeedKmh)
            {
                if (++rejected >= 3) { anchor = p; rejected = 0; }
                continue;
            }
            meters += d;
            anchor = p;
            rejected = 0;
        }
        return meters / 1000d;
    }

    /// <summary>Kilómetros en línea recta uniendo los puntos (jornada sin camino: inicio → visitas → cierre).</summary>
    public static double StraightKm(IReadOnlyList<GeoSample> points)
    {
        var meters = 0d;
        for (var i = 1; i < points.Count; i++) meters += HaversineMeters(points[i - 1], points[i]);
        return meters / 1000d;
    }

    // ---------------------------------------------------------------- visitas

    /// <summary>
    /// Salida de una visita. Si el vendedor la marcó, esa (no estimada). Si no, se estima: con camino (TRACK), el último punto CONSECUTIVO después de la llegada a ≤ 150 m
    /// del punto de la visita (si el primero ya está lejos, la hora de ese primer punto: para entonces ya se había ido); sin camino, la llegada de la siguiente
    /// visita o, si no hay, el cierre de la jornada. Nunca antes de la llegada ni después de la siguiente llegada o del cierre. Null si no hay con qué estimar.
    /// </summary>
    public static VisitExit EstimateExit(DateTime arrivedAtUtc, DateTime? markedLeftAtUtc, double visitLat, double visitLng,
        IReadOnlyList<GeoSample> pingsAfterArrival, DateTime? nextArrivalUtc, DateTime? sessionEndUtc)
    {
        if (markedLeftAtUtc is DateTime marked) return new VisitExit(marked < arrivedAtUtc ? arrivedAtUtc : marked, false);
        var limit = nextArrivalUtc ?? sessionEndUtc;
        DateTime? estimate = null;
        var relevant = pingsAfterArrival.Where(p => p.AtUtc > arrivedAtUtc && (limit is null || p.AtUtc <= limit)).OrderBy(p => p.AtUtc).ToList();
        if (relevant.Count > 0)
        {
            DateTime? lastInside = null;
            foreach (var p in relevant)
            {
                if (HaversineMeters(visitLat, visitLng, p.Lat, p.Lng) <= ExitRadiusMeters) lastInside = p.AtUtc;
                else { estimate = lastInside ?? p.AtUtc; break; }
            }
            // todos los puntos siguen cerca: el último de ellos (se quedó hasta ahí, o hasta la siguiente llegada si no hubo más camino)
            estimate ??= lastInside;
        }
        estimate ??= limit;
        if (estimate is null) return new VisitExit(null, true);
        var e = estimate.Value;
        if (limit is DateTime l && e > l) e = l;
        if (e < arrivedAtUtc) e = arrivedAtUtc;
        return new VisitExit(e, true);
    }

    /// <summary>Minutos enteros entre dos instantes (redondeados; nunca negativos).</summary>
    public static int Minutes(DateTime fromUtc, DateTime toUtc) => toUtc <= fromUtc ? 0 : (int)Math.Round((toUtc - fromUtc).TotalMinutes, MidpointRounding.AwayFromZero);

    // ---------------------------------------------------------------- camino del informe

    /// <summary>
    /// Reduce el camino a lo sumo <paramref name="max"/> puntos tomando uno cada tantos, sin perder el primero ni el último (para pintar el mapa del informe).
    /// </summary>
    public static IReadOnlyList<T> Reduce<T>(IReadOnlyList<T> points, int max)
    {
        if (max < 2) max = 2;
        if (points.Count <= max) return points;
        var result = new List<T>(max);
        var step = (points.Count - 1) / (double)(max - 1);
        var last = -1;
        for (var i = 0; i < max; i++)
        {
            var idx = i == max - 1 ? points.Count - 1 : (int)Math.Round(i * step, MidpointRounding.AwayFromZero);
            if (idx == last) continue;
            result.Add(points[idx]);
            last = idx;
        }
        return result;
    }

    // ---------------------------------------------------------------- parada y clientes cercanos

    /// <summary>
    /// ¿El vendedor está parado? Los puntos de los últimos <paramref name="stopMinutes"/> minutos (hasta el más nuevo) cubren ese tiempo y todos caen a ≤
    /// <paramref name="radiusMeters"/> del más nuevo. Devuelve el punto de la parada (el más nuevo) o null.
    /// </summary>
    public static GeoSample? Stopped(IReadOnlyList<GeoSample> points, int stopMinutes, double radiusMeters)
    {
        if (points.Count < 2 || stopMinutes <= 0) return null;
        var ordered = points.OrderBy(p => p.AtUtc).ToList();
        var last = ordered[^1];
        var windowStart = last.AtUtc.AddMinutes(-stopMinutes);
        // hace falta un punto en el borde de la ventana o antes (que la parada dure el tiempo pedido)
        var firstIdx = ordered.FindLastIndex(p => p.AtUtc <= windowStart);
        if (firstIdx < 0) return null;
        for (var i = firstIdx; i < ordered.Count; i++)
            if (HaversineMeters(ordered[i], last) > radiusMeters) return null;
        return last;
    }

    /// <summary>Los clientes con ubicación a ≤ <paramref name="radiusMeters"/> del punto, del más cercano al más lejano, a lo sumo <paramref name="max"/>.</summary>
    public static IReadOnlyList<(GeoCandidate Client, double DistanceM)> Nearby(double lat, double lng, IEnumerable<GeoCandidate> candidates, double radiusMeters, int max = MaxNearby)
        => candidates.Select(c => (Client: c, DistanceM: HaversineMeters(lat, lng, c.Lat, c.Lng)))
            .Where(x => x.DistanceM <= radiusMeters)
            .OrderBy(x => x.DistanceM).ThenBy(x => x.Client.Id)
            .Take(Math.Max(0, max)).ToList();

    /// <summary>Caja de búsqueda (grados) alrededor de un punto para filtrar en la base antes de medir: ± metros en latitud y longitud.</summary>
    public static (double MinLat, double MaxLat, double MinLng, double MaxLng) BoundingBox(double lat, double lng, double meters)
    {
        var dLat = meters / 111_320d;
        var cos = Math.Cos(lat * Math.PI / 180d);
        var dLng = cos < 1e-6 ? 180d : meters / (111_320d * cos);
        return (lat - dLat, lat + dLat, lng - dLng, lng + dLng);
    }
}
