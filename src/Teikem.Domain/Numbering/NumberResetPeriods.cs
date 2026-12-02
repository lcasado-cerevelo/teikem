using System.Globalization;

namespace Teikem.Domain.Numbering;

/// <summary>
/// Lote 250 — «Reiniciar el consecutivo» de un patrón (columna TenantNumbering.ResetPeriod; CHECK CK_TenantNumbering_Reset): NEVER (por omisión,
/// como hoy), YEAR, MONTH o DAY. El contador usa una CLAVE DE PERÍODO (NumberSequence.PeriodKey): '' si nunca, '2026', '202612' o '20261202',
/// calculada con el momento LOCAL de la compañía. Para que nunca se repita un número, el patrón debe cubrir el período: año ⇒ {yyyy} o {yy};
/// mes ⇒ año y {MM}; día ⇒ año, {MM} y {dd}.
/// </summary>
public static class NumberResetPeriods
{
    public const string Never = "NEVER";
    public const string Year = "YEAR";
    public const string Month = "MONTH";
    public const string Day = "DAY";

    public static readonly IReadOnlyList<string> All = [Never, Year, Month, Day];

    /// <summary>Largo máximo de la clave de período (VARCHAR(8)).</summary>
    public const int PeriodKeyMaxLength = 8;

    public const string UnknownMessage = "El reinicio debe ser NEVER, YEAR, MONTH o DAY.";
    public const string YearNotCoveredMessage = "Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.";
    public const string MonthNotCoveredMessage = "Para reiniciar cada mes el patrón debe llevar el año ({yyyy} o {yy}) y {MM}.";
    public const string DayNotCoveredMessage = "Para reiniciar cada día el patrón debe llevar el año ({yyyy} o {yy}), {MM} y {dd}.";

    /// <summary>Normaliza (mayúsculas, sin espacios); vacío → NEVER; desconocido → null.</summary>
    public static string? Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return Never;
        var v = value.Trim().ToUpperInvariant();
        return All.Contains(v) ? v : null;
    }

    /// <summary>Clave de período del momento LOCAL: '' (NEVER), 'yyyy', 'yyyyMM' o 'yyyyMMdd'.</summary>
    public static string PeriodKey(string resetPeriod, DateTime localMoment) => (Normalize(resetPeriod) ?? throw new ArgumentOutOfRangeException(nameof(resetPeriod), resetPeriod, UnknownMessage)) switch
    {
        Year => localMoment.ToString("yyyy", CultureInfo.InvariantCulture),
        Month => localMoment.ToString("yyyyMM", CultureInfo.InvariantCulture),
        Day => localMoment.ToString("yyyyMMdd", CultureInfo.InvariantCulture),
        _ => string.Empty,
    };

    /// <summary>¿El patrón (ya analizado) cubre el período? Devuelve el mensaje (400) o null.</summary>
    public static string? CoverageError(string resetPeriod, NumberTemplate.ParseResult parsed)
    {
        ArgumentNullException.ThrowIfNull(parsed);
        var reset = Normalize(resetPeriod);
        if (reset is null) return UnknownMessage;
        return reset switch
        {
            Year when !parsed.UsesYear => YearNotCoveredMessage,
            Month when !(parsed.UsesYear && parsed.Uses(NumberTemplate.Wildcards.Month)) => MonthNotCoveredMessage,
            Day when !(parsed.UsesYear && parsed.Uses(NumberTemplate.Wildcards.Month) && parsed.Uses(NumberTemplate.Wildcards.Day)) => DayNotCoveredMessage,
            _ => null,
        };
    }

    /// <summary>
    /// Lote 252: el reinicio que de verdad puede usar un patrón: el pedido si el patrón lo cubre; si no, el más largo que sí cubre (día → mes →
    /// año → nunca). Lo usa el formato propio de un cliente, que hereda el reinicio de la compañía para ese tipo: un formato sin la fecha
    /// necesaria no se reinicia (así nunca repite un número). Desconocido → nunca.
    /// </summary>
    public static string Covered(string? resetPeriod, NumberTemplate.ParseResult parsed)
    {
        ArgumentNullException.ThrowIfNull(parsed);
        var reset = Normalize(resetPeriod) ?? Never;
        foreach (var candidate in new[] { Day, Month, Year })
        {
            if (Rank(candidate) > Rank(reset)) continue;   // nunca más fino que lo pedido
            if (CoverageError(candidate, parsed) is null) return candidate;
        }
        return Never;
    }

    private static int Rank(string reset) => reset switch { Day => 3, Month => 2, Year => 1, _ => 0 };

    /// <summary>El reinicio que la pantalla sugiere según los comodines escritos: día si lleva año, mes y día; mes si lleva año y mes; año si lleva año; si no, nunca.</summary>
    public static string Suggest(NumberTemplate.ParseResult parsed)
    {
        ArgumentNullException.ThrowIfNull(parsed);
        if (!parsed.UsesYear) return Never;
        if (!parsed.Uses(NumberTemplate.Wildcards.Month)) return Year;
        return parsed.Uses(NumberTemplate.Wildcards.Day) ? Day : Month;
    }
}
