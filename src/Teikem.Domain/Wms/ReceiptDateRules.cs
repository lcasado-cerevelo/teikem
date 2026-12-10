using System.Globalization;
using Teikem.Domain.Common;

namespace Teikem.Domain.Wms;

/// <summary>Resultado de validar una fecha de recepción: el mensaje y si es un 400 (dato inválido) o un 422 (regla de la compañía).</summary>
public sealed record ReceiptDateError(string Message, bool Unprocessable);

/// <summary>
/// Lote 269 — fecha del DOCUMENTO del recibo (docs/lote269-diseno.md §2). Reglas puras; el servicio pone el reloj de la compañía, el permiso y las corridas.
/// Orden en que se revisan (el primero que falla manda):
///   1. Futura → 400 <see cref="InFuture"/>.
///   2. Más de <see cref="HardLimitDays"/> días atrás (tope duro, aunque se tenga el permiso) → 400 <see cref="TooOld"/>.
///   3. Anterior a «día de captura − Tenant.ReceiptBackdateDays» sin el permiso warehouse.receive_backdate → 422 <see cref="BeyondLimit"/>.
///      El día de captura es hoy; desde el aparato sin señal, el día en que se capturó (capturedAtUtc) recortado a los últimos
///      <see cref="OfflineToleranceDays"/> días (<see cref="CaptureDay"/>).
///   4. Cae en una contabilización de compras viva (CMP no cancelada que cubre el día) → 422 <see cref="InClosedRun"/>; no aplica a hoy, a las devoluciones de
///      venta ni a un recibo sin producto propio (lo revisa el servicio al fijar la fecha y otra vez al confirmar).
///   5. Recibo con tandas confirmadas y fecha distinta → 422 <see cref="BatchesFixed"/>.
/// El instante efectivo (<see cref="EffectiveInstant"/>): ahora si la fecha es hoy; si es anterior, las 23:59:59 de la compañía de ese día (queda después de los
/// movimientos reales de ese día y antes de todo lo de hoy: FIFO).
/// </summary>
public static class ReceiptDateRules
{
    /// <summary>Tope duro hacia atrás (días), aunque se tenga el permiso.</summary>
    public const int HardLimitDays = 365;
    /// <summary>Límite por omisión de la compañía (Tenant.ReceiptBackdateDays).</summary>
    public const int DefaultBackdateDays = 7;
    /// <summary>Rango admitido para Tenant.ReceiptBackdateDays (CHECK CK_Tenant_ReceiptBackdateDays).</summary>
    public const int MinBackdateDays = 0;
    public const int MaxBackdateDays = 365;
    /// <summary>Tolerancia sin señal: el límite se mide desde el día de captura del aparato, pero no más de estos días atrás.</summary>
    public const int OfflineToleranceDays = 7;

    public const string Field = "receivedDate";
    public const string BackdateDaysField = "receiptBackdateDays";

    // ---------------------------------------------------------------- mensajes (el manual y la FAQ los citan)
    public const string TooOld = "La fecha de recepción no puede ser de hace más de 365 días.";
    public const string BatchesFixed = "El recibo ya tiene tandas confirmadas: la fecha de recepción ya no se puede cambiar.";
    public const string BackdateDaysInvalid = "Los días hacia atrás para registrar recibos deben estar entre 0 y 365.";

    public static string InFuture(DateOnly today) => $"La fecha de recepción no puede ser posterior a hoy ({Iso(today)}).";

    public static string BeyondLimit(int days, DateOnly earliest)
        => $"La compañía permite registrar recibos de hasta {days} días atrás (desde el {Iso(earliest)}). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite».";

    /// <summary>
    /// 422 de la regla 4. El estatus va en el texto (una plantilla por estatus) para que la traducción al inglés lo diga en inglés.
    /// </summary>
    public static string InClosedRun(DateOnly date, string runNumber, DateOnly from, DateOnly to, string statusCode) => statusCode switch
    {
        "ACCEPTED" => $"La fecha {Iso(date)} cae en la contabilización de compras {runNumber} ({Iso(from)} a {Iso(to)}), que está aceptada. Use una fecha posterior o cancele esa corrida.",
        "EXPORTED" => $"La fecha {Iso(date)} cae en la contabilización de compras {runNumber} ({Iso(from)} a {Iso(to)}), que está exportada. Use una fecha posterior o cancele esa corrida.",
        _ => $"La fecha {Iso(date)} cae en la contabilización de compras {runNumber} ({Iso(from)} a {Iso(to)}), que está generada. Use una fecha posterior o cancele esa corrida.",
    };

    /// <summary>Comentario del sistema en el historial de estatus al confirmar con una fecha anterior a hoy.</summary>
    public static string ConfirmNote(DateOnly date, DateOnly today) => $"Fecha de recepción {Iso(date)}; registrado el {Iso(today)}";

    // ---------------------------------------------------------------- reglas

    /// <summary>Error del ajuste Tenant.ReceiptBackdateDays (0 a 365) o null.</summary>
    public static string? BackdateDaysError(int days) => days is < MinBackdateDays or > MaxBackdateDays ? BackdateDaysInvalid : null;

    /// <summary>
    /// Instante de captura que cuenta para el límite: el que manda el aparato (capturedAtUtc de su cola) recortado a [ahora − 7 días, ahora]; sin él, ahora.
    /// Un aparato con la hora adelantada no gana días (nunca después de ahora) y uno atrasado o con mucho tiempo sin señal no gana más de 7.
    /// </summary>
    public static DateTime ClampCapture(DateTime nowUtc, DateTime? capturedAtUtc)
    {
        if (capturedAtUtc is not DateTime c) return nowUtc;
        var cu = DateTime.SpecifyKind(c.Kind == DateTimeKind.Local ? c.ToUniversalTime() : c, DateTimeKind.Utc);
        var min = nowUtc.AddDays(-OfflineToleranceDays);
        return cu > nowUtc ? nowUtc : cu < min ? min : cu;
    }

    /// <summary>Día de la compañía desde el que se mide el límite (ver <see cref="ClampCapture"/>).</summary>
    public static DateOnly CaptureDay(DateTime nowUtc, DateTime? capturedAtUtc, TimeZoneInfo zone)
        => LocalDay.DayOf(ClampCapture(nowUtc, capturedAtUtc), zone);

    /// <summary>Primer día permitido sin el permiso: día de captura − N.</summary>
    public static DateOnly EarliestAllowed(DateOnly captureDay, int backdateDays) => captureDay.AddDays(-Math.Max(0, backdateDays));

    /// <summary>Reglas 1 a 3 (sin base de datos). null = la fecha pasa.</summary>
    public static ReceiptDateError? Validate(DateOnly date, DateOnly today, DateOnly captureDay, int backdateDays, bool canBackdate)
    {
        if (date > today) return new ReceiptDateError(InFuture(today), false);
        if (date < today.AddDays(-HardLimitDays)) return new ReceiptDateError(TooOld, false);
        var earliest = EarliestAllowed(captureDay, backdateDays);
        if (!canBackdate && date < earliest) return new ReceiptDateError(BeyondLimit(Math.Max(0, backdateDays), earliest), true);
        return null;
    }

    /// <summary>La fecha es anterior a hoy (el recibo queda «Con fecha anterior»).</summary>
    public static bool IsBackdated(DateOnly date, DateOnly today) => date < today;

    /// <summary>¿La corrida (viva) cubre el día? Una cancelada no cuenta.</summary>
    public static bool RunCovers(DateOnly date, DateOnly periodStart, DateOnly periodEnd, string statusCode)
        => statusCode != "CANCELLED" && periodStart <= date && date <= periodEnd;

    /// <summary>
    /// Instante efectivo de la recepción: hoy (o una fecha futura, que no llega aquí) → ahora; anterior → 23:59:59 hora de la compañía de ese día
    /// (un segundo antes de las 00:00 locales del día siguiente; en zonas con horario de verano también da ese día).
    /// </summary>
    public static DateTime EffectiveInstant(DateOnly date, DateOnly today, DateTime nowUtc, TimeZoneInfo zone)
        => date >= today ? DateTime.SpecifyKind(nowUtc, DateTimeKind.Utc) : LocalDay.StartOfDayUtc(date.AddDays(1), zone).AddSeconds(-1);

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
