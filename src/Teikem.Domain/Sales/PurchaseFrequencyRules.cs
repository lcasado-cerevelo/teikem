namespace Teikem.Domain.Sales;

/// <summary>
/// Una compra del cliente para la frecuencia: el día (de la compañía), el monto (sin IVU), si viene del historial importado de QuickBooks y si cuenta como compra
/// (false = una adición de Teikem: suma al total pero no es otra compra).
/// </summary>
public readonly record struct PurchaseEvent(DateOnly Day, decimal Amount, bool FromHistory, bool CountsAsOrder = true);

/// <summary>
/// Frecuencia de compra de un cliente en una ventana. OrderCount = compras en la ventana (órdenes de Teikem + documentos del historial); PurchaseDays = días distintos
/// con compra; AvgDaysBetween = promedio de días entre compras (null = «sin datos suficientes»: menos de dos días con compra); LastPurchase / DaysSinceLast = la
/// última compra de CUALQUIER fecha (no solo de la ventana) y los días desde ella hasta hoy; TotalAmount = lo comprado en la ventana (sin IVU).
/// </summary>
public sealed record PurchaseFrequency(int OrderCount, int PurchaseDays, decimal? AvgDaysBetween, DateOnly? FirstPurchase, DateOnly? LastPurchase, int? DaysSinceLast,
    decimal TotalAmount, int TeikemOrders, int HistoryOrders)
{
    public bool EnoughData => AvgDaysBetween is not null;
}

/// <summary>
/// 2026-12-15 (requerimiento 14 del plan de ventas y rutas) — FRECUENCIA DE COMPRA del cliente, lógica pura (probada con xunit).
/// <para>
/// Qué cuenta: las órdenes de venta de Teikem SOLICITADAS (estatus distinto de borrador y de cancelada: REQUESTED, PARTIAL, SHIPPED; no hay estatus «rechazada»: una
/// orden que no se autoriza se queda en borrador o se cancela), por el día de la compañía en que se solicitaron (RequestedAtUtc; si no, CreatedAtUtc). Una ADICIÓN
/// (orden complementaria de una modificación, ParentSalesOrderId) suma al total pero no cuenta como otra compra. Monto = subtotal + envío, sin IVU.
/// </para>
/// <para>
/// Historial importado de QuickBooks (SalesHistoryLine, el mismo del Análisis de ventas): cada documento de venta (fecha + número; no las notas de crédito) con monto
/// positivo es una compra. Para no contar dos veces lo mismo, el historial cuenta SOLO ANTES de su límite: la fecha de corte del análisis (SalesAnalysisSetting.CutoffDate)
/// y nunca desde el primer pedido de Teikem de ese cliente (el menor de los dos, <see cref="HistoryLimit"/>). Las órdenes de Teikem cuentan siempre.
/// </para>
/// Ventana: los últimos 3, 6 o 12 meses hasta hoy, con hoy incluido (<see cref="Window"/>).
/// </summary>
public static class PurchaseFrequencyRules
{
    public static readonly int[] AllowedMonths = { 3, 6, 12 };
    public const int DefaultMonths = 6;
    /// <summary>Máximo de clientes por consulta en lote.</summary>
    public const int MaxClientsPerBatch = 500;

    public const string MonthsInvalidMessage = "La ventana de la frecuencia de compra debe ser de 3, 6 o 12 meses.";
    public const string TooManyClientsMessage = "Se pueden consultar hasta 500 clientes a la vez.";
    public const string ClientsRequiredMessage = "Indica al menos un cliente.";

    /// <summary>Los meses de la ventana: vacío = 6; 3, 6 o 12; cualquier otro valor = null (400).</summary>
    public static int? NormalizeMonths(int? months) => months is null ? DefaultMonths : AllowedMonths.Contains(months.Value) ? months : null;

    /// <summary>Ventana [desde, hasta] (las dos incluidas): de hoy menos N meses (más un día) a hoy. Ej.: hoy 2026-12-15 y 3 meses = 2026-09-16 a 2026-12-15.</summary>
    public static (DateOnly From, DateOnly To) Window(DateOnly today, int months) => (today.AddMonths(-months).AddDays(1), today);

    /// <summary>Hasta qué día (exclusivo) cuenta el historial de un cliente: el menor entre la fecha de corte y su primer pedido en Teikem; null = sin límite.</summary>
    public static DateOnly? HistoryLimit(DateOnly? cutoff, DateOnly? firstTeikemDay)
        => cutoff is DateOnly c && firstTeikemDay is DateOnly f ? (c < f ? c : f) : cutoff ?? firstTeikemDay;

    /// <summary>¿Una compra del historial cuenta (antes del límite)?</summary>
    public static bool HistoryCounts(DateOnly day, DateOnly? limit) => limit is not DateOnly l || day < l;

    /// <summary>
    /// Los indicadores de la ventana. <paramref name="events"/> = las compras YA filtradas por el límite del historial (pueden traer de fuera de la ventana: se
    /// ignoran para el conteo y el total); <paramref name="lastEver"/> = la última compra de cualquier fecha (si se conoce; si no, la última de los eventos).
    /// </summary>
    public static PurchaseFrequency Compute(IEnumerable<PurchaseEvent> events, DateOnly from, DateOnly to, DateOnly? lastEver = null)
    {
        var all = events.Where(e => e.Day <= to).ToList();
        var inWindow = all.Where(e => e.Day >= from).ToList();
        // las adiciones (CountsAsOrder false) suman al total pero no son otra compra: no cuentan días ni órdenes
        var orders = inWindow.Where(e => e.CountsAsOrder).ToList();
        var days = orders.Select(e => e.Day).Distinct().OrderBy(d => d).ToList();
        decimal? avg = days.Count >= 2 ? Math.Round((decimal)(days[^1].DayNumber - days[0].DayNumber) / (days.Count - 1), 1, MidpointRounding.AwayFromZero) : null;
        var counted = all.Where(e => e.CountsAsOrder).ToList();
        DateOnly? last = counted.Count == 0 ? null : counted.Max(e => e.Day);
        if (lastEver is DateOnly le && le <= to && (last is null || le > last)) last = le;
        int? since = last is DateOnly l ? Math.Max(0, to.DayNumber - l.DayNumber) : null;
        return new PurchaseFrequency(orders.Count, days.Count, avg, days.Count == 0 ? null : days[0], last, since,
            Math.Round(inWindow.Sum(e => e.Amount), 2), orders.Count(e => !e.FromHistory), orders.Count(e => e.FromHistory));
    }
}
