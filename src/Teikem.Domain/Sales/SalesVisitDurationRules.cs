namespace Teikem.Domain.Sales;

/// <summary>2026-12-15 (requerimiento 12) — de dónde sale la duración de una visita.</summary>
public static class SalesVisitDurationSources
{
    /// <summary>El vendedor marcó la llegada y la salida («Llegué» / «Salí»): duración medida.</summary>
    public const string Measured = "MEASURED";
    /// <summary>La salida no se marcó: se estimó con el camino (último punto a ≤ 150 m de la visita), la siguiente llegada o el cierre de la jornada.</summary>
    public const string Estimated = "ESTIMATED";
    /// <summary>El vendedor corrigió la fecha o las horas de llegada y salida (PATCH de la visita).</summary>
    public const string Manual = "MANUAL";
    public static readonly string[] All = { Measured, Estimated, Manual };
}

/// <summary>Duración de una visita en minutos y su origen (los dos null si no se puede calcular: sin salida y sin con qué estimarla).</summary>
public readonly record struct VisitDuration(int? Minutes, string? Source);

/// <summary>Una visita de una jornada, para calcular las salidas (Lat/Lng null = sin rastreo).</summary>
public readonly record struct VisitTimes(int Id, DateTime ArrivedAtUtc, DateTime? LeftAtUtc, double? Lat, double? Lng);

/// <summary>
/// 2026-12-15 (requerimiento 12 del plan de ventas y rutas) — la DURACIÓN de una visita, calculada en un solo lugar para la app, el informe y Excel:
/// <list type="bullet">
/// <item>MEASURED: hay salida marcada (y las horas no se corrigieron) → minutos de la llegada a la salida.</item>
/// <item>MANUAL: el vendedor corrigió las horas y la visita tiene salida → minutos de la llegada a la salida corregidas.</item>
/// <item>ESTIMATED: sin salida marcada, con <see cref="SalesFieldRules.EstimateExit"/>: con camino (TRACK), el último punto CONSECUTIVO después de la llegada a ≤ 150 m
/// (<see cref="SalesFieldRules.ExitRadiusMeters"/>) del punto de la visita; sin camino, la siguiente llegada o el cierre de la jornada. Una visita sin rastreo (sin
/// ubicación) nunca se estima.</item>
/// </list>
/// La llegada la marca el vendedor («Llegué a un cliente») o la sugiere la app al detectar una parada (3 min dentro de 50 m) cerca de un cliente con ubicación (75 m)
/// y el vendedor dice Sí (SalesField:StopMinutes, StopRadiusMeters, NearbyRadiusMeters). Corregir las horas (PATCH): salida ≥ llegada, ninguna futura (5 min de
/// tolerancia del reloj) y a lo sumo 24 horas de visita. Mensajes en español exactos; el inglés vive en Localization/en/duracion-de-la-visita.json.
/// </summary>
public static class SalesVisitDurationRules
{
    /// <summary>Lo más que puede durar una visita al corregir sus horas.</summary>
    public const int MaxVisitHours = 24;

    public const string TooLongMessage = "Una visita puede durar a lo sumo 24 horas: revisa la fecha y las horas de llegada y salida.";
    public const string NothingToEditMessage = "Indica la nueva hora de llegada o de salida de la visita.";
    public const string TimeSourceManual = SalesVisitDurationSources.Manual;

    /// <summary>La duración de una visita con su salida (marcada o estimada) y si sus horas se corrigieron a mano.</summary>
    public static VisitDuration Duration(DateTime arrivedAtUtc, VisitExit exit, bool manual)
    {
        if (exit.LeftAtUtc is not DateTime left) return new VisitDuration(null, null);
        var minutes = SalesFieldRules.Minutes(arrivedAtUtc, left);
        var source = exit.Estimated ? SalesVisitDurationSources.Estimated : manual ? SalesVisitDurationSources.Manual : SalesVisitDurationSources.Measured;
        return new VisitDuration(minutes, source);
    }

    /// <summary>¿Las horas de la visita se corrigieron a mano?</summary>
    public static bool IsManual(string? timeSource) => string.Equals(timeSource, SalesVisitDurationSources.Manual, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Las salidas (marcadas o estimadas) de las visitas de UNA jornada, como las calcula el informe: con ubicación, <see cref="SalesFieldRules.EstimateExit"/> con el
    /// camino, la siguiente llegada y el cierre; sin rastreo, la salida marcada o ninguna (nunca se estima).
    /// </summary>
    public static Dictionary<int, VisitExit> Exits(IReadOnlyList<VisitTimes> sessionVisits, IReadOnlyList<GeoSample> pings, DateTime? sessionEndUtc)
    {
        var ordered = sessionVisits.OrderBy(v => v.ArrivedAtUtc).ThenBy(v => v.Id).ToList();
        var result = new Dictionary<int, VisitExit>(ordered.Count);
        for (var i = 0; i < ordered.Count; i++)
        {
            var v = ordered[i];
            DateTime? next = i + 1 < ordered.Count ? ordered[i + 1].ArrivedAtUtc : null;
            result[v.Id] = v.Lat is double la && v.Lng is double lo
                ? SalesFieldRules.EstimateExit(v.ArrivedAtUtc, v.LeftAtUtc, la, lo, pings, next, sessionEndUtc)
                : new VisitExit(v.LeftAtUtc is DateTime marked && marked < v.ArrivedAtUtc ? v.ArrivedAtUtc : v.LeftAtUtc, false);
        }
        return result;
    }

    /// <summary>
    /// Valida las horas corregidas de una visita: ninguna futura (con la tolerancia del reloj), salida ≥ llegada y a lo sumo 24 horas entre las dos. Devuelve el campo
    /// y el mensaje del primer error, o null.
    /// </summary>
    public static (string Field, string Message)? ValidateEdit(DateTime arrivedAtUtc, DateTime? leftAtUtc, DateTime nowUtc)
    {
        if (arrivedAtUtc > nowUtc + SalesFieldRules.FutureTolerance) return ("arrivedAtUtc", SalesFieldRules.ArrivedInFutureMessage);
        if (leftAtUtc is not DateTime left) return null;
        if (left > nowUtc + SalesFieldRules.FutureTolerance) return ("leftAtUtc", SalesFieldRules.LeftInFutureMessage);
        if (left < arrivedAtUtc) return ("leftAtUtc", SalesFieldRules.LeftBeforeArrivedMessage);
        if (left - arrivedAtUtc > TimeSpan.FromHours(MaxVisitHours)) return ("leftAtUtc", TooLongMessage);
        return null;
    }

    /// <summary>Promedio de minutos por visita (de las que tienen duración), redondeado; null si ninguna tiene.</summary>
    public static int? AverageMinutes(IEnumerable<int?> durations)
    {
        var list = durations.OfType<int>().ToList();
        return list.Count == 0 ? null : (int)Math.Round(list.Average(), MidpointRounding.AwayFromZero);
    }
}

/// <summary>Una visita candidata para ligar un pedido: su id, el usuario de la jornada, el cliente, la llegada y la salida marcada.</summary>
public readonly record struct VisitCandidate(int VisitId, int UserId, int ClientId, DateTime ArrivedAtUtc, DateTime? LeftAtUtc);

/// <summary>
/// 2026-12-15 (requerimiento 12) — a qué visita se liga un pedido (SalesOrder.FieldVisitId). La app manda el id si lo conoce (debe ser una visita del MISMO cliente en
/// una jornada del MISMO vendedor; si no, 400). Si no lo manda, al solicitar se toma la visita del mismo cliente y vendedor (quien capturó la orden) ese día de la
/// compañía que ya había empezado a la hora del pedido (la del teléfono si se tomó sin conexión, o la de solicitar), con 5 minutos de tolerancia: primero la que sigue
/// abierta (sin salida); si no, la que empezó más tarde. Sin ninguna: la orden queda sin visita (pedido por teléfono, de la oficina…).
/// </summary>
public static class SalesFieldOrderLinkRules
{
    public const string VisitNotForClientMessage = "La visita indicada no es de este cliente o no es tuya.";

    /// <summary>La visita a la que se liga el pedido, o null. <paramref name="candidates"/> = las del vendedor y el cliente ese día.</summary>
    public static int? Pick(IEnumerable<VisitCandidate> candidates, int userId, int clientId, DateTime orderAtUtc)
    {
        var limit = orderAtUtc + SalesFieldRules.FutureTolerance;
        var started = candidates.Where(c => c.UserId == userId && c.ClientId == clientId && c.ArrivedAtUtc <= limit).ToList();
        if (started.Count == 0) return null;
        var open = started.Where(c => c.LeftAtUtc is null || c.LeftAtUtc >= orderAtUtc).OrderByDescending(c => c.ArrivedAtUtc).ThenByDescending(c => c.VisitId).FirstOrDefault();
        if (open.VisitId != 0) return open.VisitId;
        return started.OrderByDescending(c => c.ArrivedAtUtc).ThenByDescending(c => c.VisitId).First().VisitId;
    }
}
