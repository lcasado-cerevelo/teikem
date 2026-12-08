using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>Un destinatario candidato de un aviso: el usuario y su correo (puede faltar).</summary>
public readonly record struct SalesAuthRecipient(int UserId, string? Email);

/// <summary>
/// Lote 258 — reglas puras de la autorización de ventas a clientes con vencido (probadas con xunit): caducidad de la solicitud, notas, tope por monto de quien autoriza
/// (por autorización, no acumulado), promesa de pago (fecha y monto obligatorios, vigencia y cobertura de una orden) y destinatarios sin repetir usuarios ni correos.
/// Mensajes exactos en español; su versión en inglés vive en Localization/en/autorizacion-de-ventas.json.
/// </summary>
public static class SalesAuthRules
{
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    // ---------------------------------------------------------------- límites (los mismos CHECK del SQL)

    /// <summary>Horas para que caduque una solicitud pendiente (Tenant.AuthRequestExpiryHours): 48 por omisión, de 1 a 720.</summary>
    public const int DefaultExpiryHours = 48;
    public const int MinExpiryHours = 1;
    public const int MaxExpiryHours = 720;

    /// <summary>Largo máximo de las notas (la del vendedor, la de quien decide y la de la promesa).</summary>
    public const int MaxNoteLength = 500;

    /// <summary>Monto máximo de un tope o de una promesa de pago.</summary>
    public const decimal MaxAmount = 100_000_000m;

    /// <summary>Lo más lejos que puede llegar una promesa de pago (días desde hoy).</summary>
    public const int MaxPromiseDays = 365;

    // ---------------------------------------------------------------- mensajes

    public const string OnlyDraftMessage = "Solo se puede pedir autorización para una orden en borrador.";
    public const string AdditionMessage = "La orden interna de adición no necesita autorización por vencido.";
    public const string EmptyOrderMessage = "La orden no tiene productos: agréguelos antes de pedir autorización.";
    public const string NotBlockedMessage = "El cliente no está bloqueado por facturas vencidas: solicite la orden directamente.";
    public const string AlreadyPendingMessage = "La orden ya tiene una solicitud de autorización pendiente.";
    public const string LockedMessage = "La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.";
    public const string NoPendingMessage = "La orden no tiene una solicitud de autorización pendiente.";
    public const string NotPendingMessage = "La solicitud de autorización ya no está pendiente.";
    public const string ExpiredMessage = "La solicitud de autorización caducó: el vendedor puede volver a pedirla.";
    public const string OnlyRequesterWithdrawsMessage = "Solo quien pidió la autorización (o quien autoriza) puede retirarla.";
    public const string OnlyOwnRequestsMessage = "Solo puede ver sus propias solicitudes de autorización.";
    public const string RejectNoteRequiredMessage = "Escriba el motivo del rechazo.";
    public const string NoteTooLongMessage = "La nota puede tener hasta 500 caracteres.";
    public const string StatusInvalidMessage = "El estado debe ser PENDING, APPROVED, REJECTED, EXPIRED o WITHDRAWN.";
    public const string PromiseDateRequiredMessage = "Indique hasta qué fecha se autoriza al cliente.";
    public const string PromiseDatePastMessage = "La fecha de la promesa de pago no puede ser anterior a hoy.";
    public const string PromiseDateTooFarMessage = "La promesa de pago puede llegar hasta 365 días después de hoy.";
    public const string PromiseAmountRequiredMessage = "Indique hasta qué monto se autoriza al cliente.";
    public const string PromiseAmountInvalidMessage = "El monto de la promesa de pago debe ser mayor que 0, hasta 100,000,000, con dos decimales.";
    public const string PromiseRevokedMessage = "La promesa de pago ya estaba revocada.";
    public const string PromiseConflictMessage = "El cliente ya tiene otra promesa de pago vigente; recargue e intente de nuevo.";
    public const string LimitAmountRequiredMessage = "Indique el tope de autorización.";
    public const string LimitAmountInvalidMessage = "El tope de autorización debe ser mayor que 0, hasta 100,000,000, con dos decimales.";
    public const string ExpiryHoursRangeMessage = "Las horas para que caduque una solicitud de autorización van de 1 a 720.";
    public const string WithdrawnOnCancelNote = "La orden se canceló.";
    public const string ReplacedPromiseNote = "Reemplazada por otra promesa de pago.";
    public const string HasAuthHistoryMessage = "La orden tiene historial de autorización por vencido: cancélela en lugar de borrarla.";

    /// <summary>422 overdue_authorization_limit_exceeded al autorizar una orden: su total pasa del tope de quien autoriza.</summary>
    public static string OrderLimitMessage(decimal total, decimal limit)
        => $"El total de la orden ({Money(total)}) pasa de su tope de autorización ({Money(limit)}). Pídale a alguien con un tope mayor.";

    /// <summary>422 overdue_authorization_limit_exceeded al crear una promesa: su monto pasa del tope de quien la crea.</summary>
    public static string PromiseLimitMessage(decimal amount, decimal limit)
        => $"El total de la promesa ({Money(amount)}) pasa de su tope de autorización ({Money(limit)}). Pídale a alguien con un tope mayor.";

    /// <summary>
    /// Comentarios del historial de la orden. Aprobada: {0} quien autoriza, {1} quien la pidió, {2} vencido, {3} días de la más vieja; {4} la nota de quien autoriza.
    /// Por promesa: {0} quien dio la promesa, {1} su fecha «hasta» (AAAA-MM-DD), {2} lo usado con esta orden, {3} el monto de la promesa.
    /// </summary>
    public const string ApprovedCommentFormat = ReceivableRules.OverrideCommentPrefix + "{0} (solicitado por {1}; vencido {2}, la factura más vieja lleva {3} días)";
    public const string ApprovedCommentWithNoteFormat = ReceivableRules.OverrideCommentPrefix + "{0} (solicitado por {1}; vencido {2}, la factura más vieja lleva {3} días) — {4}";
    public const string PromiseCommentPrefix = "Autorizada por promesa de pago de ";
    public const string PromiseCommentFormat = PromiseCommentPrefix + "{0} (hasta {1}; usado {2} de {3})";
    public const string PromiseCommentWithNoteFormat = PromiseCommentPrefix + "{0} (hasta {1}; usado {2} de {3}) — {4}";

    /// <summary>Formato monetario de los mensajes: «0.00» invariante (el mismo del Lote 257).</summary>
    public static string Money(decimal amount) => ReceivableRules.Money(amount);

    // ---------------------------------------------------------------- caducidad

    public static bool ValidExpiryHours(int hours) => hours is >= MinExpiryHours and <= MaxExpiryHours;

    /// <summary>Cuándo caduca una solicitud pedida en <paramref name="requestedAtUtc"/> (horas fuera de rango = las de omisión).</summary>
    public static DateTime ExpiresAt(DateTime requestedAtUtc, int hours) => requestedAtUtc.AddHours(ValidExpiryHours(hours) ? hours : DefaultExpiryHours);

    /// <summary>¿Ya caducó? (a la hora exacta de caducidad ya cuenta como caducada).</summary>
    public static bool IsExpired(DateTime expiresAtUtc, DateTime nowUtc) => nowUtc >= expiresAtUtc;

    // ---------------------------------------------------------------- notas

    /// <summary>Nota opcional: sin espacios a los lados; vacía = null; más de 500 caracteres = error.</summary>
    public static (string? Note, string? Error) NormalizeNote(string? raw)
    {
        var n = raw?.Trim();
        if (string.IsNullOrEmpty(n)) return (null, null);
        return n.Length > MaxNoteLength ? (null, NoteTooLongMessage) : (n, null);
    }

    /// <summary>Estado de la cola normalizado (vacío = todos); null si no es válido.</summary>
    public static (string? Status, bool Valid) ParseStatus(string? raw)
    {
        var s = raw?.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(s)) return (null, true);
        return SalesAuthCodes.Statuses.Contains(s) ? (s, true) : (null, false);
    }

    // ---------------------------------------------------------------- montos y tope

    /// <summary>Monto válido de un tope o de una promesa: mayor que 0, hasta 100,000,000 y con dos decimales como mucho.</summary>
    public static bool ValidAmount(decimal amount) => amount > 0m && amount <= MaxAmount && decimal.Round(amount, 2) == amount;

    /// <summary>
    /// ¿El monto pasa del tope? Sin tope (null) = nunca. El tope es POR AUTORIZACIÓN: se compara con UNA orden o UNA promesa, no con lo que ya autorizó.
    /// </summary>
    public static bool ExceedsLimit(decimal amount, decimal? limit) => limit is decimal l && amount > l;

    // ---------------------------------------------------------------- promesa de pago

    /// <summary>Validación de la fecha «hasta» de una promesa (null = válida).</summary>
    public static string? PromiseDateError(DateOnly? validUntil, DateOnly today)
    {
        if (validUntil is not DateOnly d) return PromiseDateRequiredMessage;
        if (d < today) return PromiseDatePastMessage;
        return d.DayNumber - today.DayNumber > MaxPromiseDays ? PromiseDateTooFarMessage : null;
    }

    /// <summary>Validación del monto de una promesa (obligatorio; null = válido).</summary>
    public static string? PromiseAmountError(decimal? maxAmount)
        => maxAmount is not decimal m ? PromiseAmountRequiredMessage : ValidAmount(m) ? null : PromiseAmountInvalidMessage;

    /// <summary>¿La promesa está vigente hoy? (activa, sin revocar y su fecha «hasta» es hoy o después).</summary>
    public static bool IsCurrent(bool isActive, DateTime? revokedAtUtc, DateOnly validUntil, DateOnly today)
        => isActive && revokedAtUtc is null && validUntil >= today;

    /// <summary>Lo que le queda a la promesa (nunca negativo).</summary>
    public static decimal Remaining(decimal maxAmount, decimal usedAmount) => Math.Max(0m, maxAmount - usedAmount);

    /// <summary>¿La promesa cubre esta orden? Vigente y lo usado + el total de la orden no pasa del monto.</summary>
    public static bool Covers(bool isActive, DateTime? revokedAtUtc, DateOnly validUntil, decimal maxAmount, decimal usedAmount, DateOnly today, decimal orderTotal)
        => IsCurrent(isActive, revokedAtUtc, validUntil, today) && usedAmount + orderTotal <= maxAmount;

    /// <summary>
    /// Estado de una promesa: REVOKED si se revocó (o reemplazó) el día de su fecha «hasta» o antes; EXPIRED si pasó esa fecha; ACTIVE si sigue vigente.
    /// </summary>
    public static string PromiseStatus(DateTime? revokedAtUtc, DateOnly? revokedDay, DateOnly validUntil, DateOnly today)
    {
        if (revokedAtUtc is not null && revokedDay is DateOnly rd && rd <= validUntil) return SalesAuthCodes.PromiseRevoked;
        return validUntil >= today && revokedAtUtc is null ? SalesAuthCodes.PromiseActive : SalesAuthCodes.PromiseExpired;
    }

    // ---------------------------------------------------------------- destinatarios

    /// <summary>
    /// Destinatarios sin repetir: un mismo usuario (que está en los dos grupos: autorizadores y personas de la ruta) recibe UN solo aviso, y dos usuarios con la misma
    /// dirección de correo (sin distinguir mayúsculas ni espacios) tampoco duplican: gana el primero en el orden dado.
    /// </summary>
    public static IReadOnlyList<SalesAuthRecipient> DistinctRecipients(IEnumerable<SalesAuthRecipient> candidates)
    {
        var users = new HashSet<int>();
        var emails = new HashSet<string>(StringComparer.Ordinal);
        var result = new List<SalesAuthRecipient>();
        foreach (var c in candidates)
        {
            if (!users.Add(c.UserId)) continue;
            var key = EmailKey(c.Email);
            if (key is not null && !emails.Add(key)) continue;
            result.Add(c);
        }
        return result;
    }

    /// <summary>Clave de un correo para no repetir: sin espacios a los lados y en minúsculas; vacío = null.</summary>
    public static string? EmailKey(string? email)
    {
        var e = email?.Trim();
        return string.IsNullOrEmpty(e) ? null : e.ToLowerInvariant();
    }

    /// <summary>Fecha AAAA-MM-DD de los comentarios y avisos.</summary>
    public static string IsoDate(DateOnly d) => d.ToString("yyyy-MM-dd", Inv);
}
