using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>
/// Lote 263 — cómo despacha la compañía sus órdenes de venta (Tenant.SalesDispatchMode; CHECK CK_Tenant_SalesDispatchMode en el SQL): BATCH (por omisión, como hasta hoy:
/// por lotes, recolectando varias órdenes juntas) | ORDER (por orden: el almacén trabaja cada orden por separado, con el tablero «Sale hoy» / «Sale después»).
/// </summary>
public static class SalesDispatchModes
{
    public const string Batch = "BATCH";
    public const string Order = "ORDER";
    public static readonly string[] All = { Batch, Order };
}

/// <summary>Lote 263 — reglas puras del modo de despacho. El manual y la FAQ citan los mensajes tal cual.</summary>
public static class SalesDispatchModeRules
{
    public const string Invalid = "El modo de despacho debe ser BATCH (por lotes) u ORDER (por orden).";

    /// <summary>BATCH | ORDER (sin distinguir mayúsculas ni espacios); cualquier otra cosa = null.</summary>
    public static string? Parse(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var v = value.Trim().ToUpperInvariant();
        return SalesDispatchModes.All.Contains(v) ? v : null;
    }

    /// <summary>El modo guardado, o BATCH si no se reconoce (lo de siempre).</summary>
    public static string Normalize(string? stored) => Parse(stored) ?? SalesDispatchModes.Batch;
}

/// <summary>Lote 263 — en qué columna del tablero cae una orden abierta: TODAY («Sale hoy») o LATER («Sale después»).</summary>
public static class SalesDispatchDays
{
    public const string Today = "TODAY";
    public const string Later = "LATER";
}

/// <summary>Un feriado de la compañía visto por las reglas puras (TenantHoliday): la fecha y si se repite cada año (mismo mes y día).</summary>
public readonly record struct CompanyHoliday(DateOnly Date, bool IsRecurring);

/// <summary>
/// Lote 263 — calendario laboral de la compañía en reglas puras: WorkDaysMask (Dom=1, Lun=2 … Sáb=64; 62 = L-V) + feriados activos (los recurrentes valen cada año en el
/// mismo mes y día). Mismo criterio que TenantService.IsWorkDayAsync.
/// </summary>
public static class WorkCalendarRules
{
    /// <summary>Tope de días que se buscan hacia adelante (una máscara siempre tiene al menos un día; los feriados no pueden tapar un año entero).</summary>
    public const int MaxLookAheadDays = 400;

    public static bool IsWorkDay(DateOnly day, byte workDaysMask, IReadOnlyCollection<CompanyHoliday>? holidays)
    {
        var mask = workDaysMask is 0 or > 127 ? (byte)62 : workDaysMask;
        if ((mask & (1 << (int)day.DayOfWeek)) == 0) return false;
        if (holidays is null || holidays.Count == 0) return true;
        foreach (var h in holidays)
            if (h.Date == day || (h.IsRecurring && h.Date.Month == day.Month && h.Date.Day == day.Day)) return false;
        return true;
    }

    /// <summary>El primer día hábil DESPUÉS de <paramref name="day"/> (nunca el mismo día). Si no encuentra ninguno en el tope, el día siguiente.</summary>
    public static DateOnly NextWorkDayAfter(DateOnly day, byte workDaysMask, IReadOnlyCollection<CompanyHoliday>? holidays)
    {
        for (var i = 1; i <= MaxLookAheadDays; i++)
        {
            var d = day.AddDays(i);
            if (IsWorkDay(d, workDaysMask, holidays)) return d;
        }
        return day.AddDays(1);
    }
}

/// <summary>El día en que sale una orden y si se solicitó después de la hora de corte de su nivel.</summary>
public sealed record DispatchDayResult(DateOnly DispatchDate, bool AfterCutoff);

/// <summary>
/// Lote 263 — el DÍA DE DESPACHO de una orden de venta (SalesOrder.DispatchDate), en reglas puras. Se mide contra el momento de SOLICITAR (o de autorizar una orden
/// detenida por vencido: RequestedAtUtc), en la zona horaria de la compañía:
/// - sin zona (recogida, sin consignatario o sin zona que lo cubra) o con un nivel SIN hora de corte (Metro): sale el mismo día local de la solicitud;
/// - con hora de corte (Isla, 11:00): hasta la hora de corte INCLUSIVE (se comparan horas, minutos y segundos enteros contra 11:00:00: 11:00:00 sale hoy y 11:00:01
///   ya no) y en un día hábil, sale ese día; después del corte, o si se solicitó en un día que no es hábil, sale el SIGUIENTE día hábil (WorkDaysMask + feriados).
/// Lo que no se despacha pasa solo a «Sale hoy» al día siguiente (Classify compara con el día de hoy): no hay trabajos programados.
/// </summary>
public static class DispatchDayRules
{
    public static DispatchDayResult Compute(DateTime requestedAtUtc, TimeOnly? cutoff, TimeZoneInfo zone, byte workDaysMask, IReadOnlyCollection<CompanyHoliday>? holidays)
    {
        var local = LocalDay.ToLocal(requestedAtUtc, zone ?? LocalDay.DefaultZone);
        var day = DateOnly.FromDateTime(local);
        if (cutoff is not TimeOnly c) return new DispatchDayResult(day, false);
        var time = new TimeOnly(local.Hour, local.Minute, local.Second);
        var limit = new TimeOnly(c.Hour, c.Minute, c.Second);
        var afterCutoff = time > limit;
        if (!afterCutoff && WorkCalendarRules.IsWorkDay(day, workDaysMask, holidays)) return new DispatchDayResult(day, false);
        return new DispatchDayResult(WorkCalendarRules.NextWorkDayAfter(day, workDaysMask, holidays), afterCutoff);
    }

    /// <summary>«Sale hoy» si la fecha de despacho es hoy o ya pasó (o no tiene: órdenes de antes del lote); si no, «Sale después».</summary>
    public static string Classify(DateOnly? dispatchDate, DateOnly today)
        => dispatchDate is not DateOnly d || d <= today ? SalesDispatchDays.Today : SalesDispatchDays.Later;

    /// <summary>
    /// ¿La orden sale un día DESPUÉS del día local en que se solicitó? (pasó la hora de corte de su nivel, o se solicitó en un día no hábil). false sin fecha de despacho
    /// o sin momento de solicitud. Es lo que la lista muestra como «Después del corte».
    /// </summary>
    public static bool MovedPastRequestDay(DateOnly? dispatchDate, DateTime? requestedAtUtc, TimeZoneInfo zone)
        => dispatchDate is DateOnly d && requestedAtUtc is DateTime at && d > LocalDay.DayOf(at, zone ?? LocalDay.DefaultZone);
}

/// <summary>La llave con que se ordena una orden en el tablero de despacho.</summary>
public sealed record SalesDispatchBoardKey(bool IsUrgent, DateOnly? DispatchDate, DateTime? RequestedAtUtc, string Number);

/// <summary>
/// Lote 263 — orden del tablero de despacho (el que usa el Lote 264 y la pistola del 265): urgente primero; luego el día de despacho ascendente (sin día —órdenes de antes
/// del lote— primero: son las más viejas); luego el momento de solicitud ascendente (sin momento al final); luego el número (ordinal).
/// </summary>
public static class SalesDispatchBoardRules
{
    public static int Compare(SalesDispatchBoardKey? a, SalesDispatchBoardKey? b)
    {
        if (ReferenceEquals(a, b)) return 0;
        if (a is null) return 1;
        if (b is null) return -1;
        var c = b.IsUrgent.CompareTo(a.IsUrgent);   // true antes que false
        if (c != 0) return c;
        c = Nullable.Compare(a.DispatchDate, b.DispatchDate);   // null primero
        if (c != 0) return c;
        c = (a.RequestedAtUtc, b.RequestedAtUtc) switch
        {
            (null, null) => 0,
            (null, _) => 1,
            (_, null) => -1,
            var (x, y) => x!.Value.CompareTo(y!.Value),
        };
        if (c != 0) return c;
        return string.CompareOrdinal(a.Number, b.Number);
    }

    public static readonly IComparer<SalesDispatchBoardKey> Comparer = Comparer<SalesDispatchBoardKey>.Create((a, b) => Compare(a, b));

    /// <summary>Ordena cualquier lista por su llave del tablero.</summary>
    public static List<T> Order<T>(IEnumerable<T> items, Func<T, SalesDispatchBoardKey> key)
        => items.OrderBy(key, Comparer).ToList();

    /// <summary>
    /// Lote 265 — el lugar de cada orden en el tablero (1 = la primera), para que la pistola las muestre en el mismo orden que la web sin repetir la regla: se ordenan con
    /// <see cref="Compare"/> y se numeran desde 1. Ids repetidos cuentan una vez (la primera llave gana).
    /// </summary>
    public static Dictionary<int, int> Ranks(IEnumerable<(int Id, SalesDispatchBoardKey Key)> items)
    {
        var ranks = new Dictionary<int, int>();
        foreach (var (id, _) in Order(items.DistinctBy(i => i.Id), i => i.Key))
            ranks[id] = ranks.Count + 1;
        return ranks;
    }
}

/// <summary>Lote 263 — la zona de despacho forzada del cliente (Client.ForcedDispatchZoneId) y la de la orden de venta.</summary>
public static class SalesDispatchZoneRules
{
    /// <summary>400 en forcedDispatchZoneCode: «La zona de despacho «X» no existe o está inactiva.»</summary>
    public static string ForcedZoneNotFound(string code) => $"La zona de despacho «{code}» no existe o está inactiva.";

    /// <summary>
    /// La zona de la orden: una orden de RECOGIDA no lleva zona (no sale camión); si no, la zona forzada del cliente (ya validada como activa) gana; si no, la que dio la
    /// resolución por código postal y pueblo del consignatario (null si no tiene consignatario, es ambigua o ninguna zona lo cubre).
    /// </summary>
    public static int? Pick(string effectiveDeliveryMode, int? forcedZoneId, bool hasConsignee, Func<int?> resolveByAddress)
    {
        if (string.Equals(effectiveDeliveryMode, SalesDeliveryModes.Pickup, StringComparison.OrdinalIgnoreCase)) return null;
        if (forcedZoneId is int forced) return forced;
        return hasConsignee ? resolveByAddress() : null;
    }
}
