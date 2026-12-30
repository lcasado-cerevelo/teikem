using System.Globalization;
using Teikem.Domain.Orders;

namespace Teikem.Domain.Sales;

/// <summary>Lote 266 — modo de la subida de pedidos sin conexión: CHECK (borrador, sin reservar ni correo) | SUBMIT (solicita con la confirmación del Lote 261).</summary>
public static class SalesOfflineModes
{
    public const string Check = "CHECK";
    public const string Submit = "SUBMIT";
}

/// <summary>Lote 266 — lo que pasó con cada pedido de la subida.</summary>
public static class SalesOfflineOutcomes
{
    /// <summary>La orden quedó solicitada (o ya lo estaba): tiene número y reserva; el correo salió una sola vez.</summary>
    public const string Accepted = "ACCEPTED";
    /// <summary>La orden quedó esperando autorización por facturas vencidas (Lote 258): se solicita sola cuando la autoricen.</summary>
    public const string AwaitingAuthorization = "AWAITING_AUTHORIZATION";
    /// <summary>CHECK: el borrador quedó al día en el servidor y no tiene problemas.</summary>
    public const string Checked = "CHECKED";
    /// <summary>Hay algo que resolver (ver problems): el pedido no se solicitó.</summary>
    public const string NeedsAttention = "NEEDS_ATTENTION";
    /// <summary>La orden se canceló en la oficina: el pedido ya no se puede enviar.</summary>
    public const string Cancelled = "CANCELLED";
    /// <summary>El vendedor descartó el pedido (discard): el borrador quedó cancelado o nunca se creó.</summary>
    public const string Discarded = "DISCARDED";
}

/// <summary>Lote 266 — códigos de los motivos por pedido (el teléfono decide las acciones con ellos).</summary>
public static class SalesOfflineProblemCodes
{
    public const string InsufficientStock = "insufficient_stock";
    public const string CreditExceeded = "credit_exceeded";
    public const string OverdueBlocked = "overdue_blocked";
    public const string OverdueWarning = "overdue_warning";
    public const string PriceChanged = "price_changed";
    public const string PriceLowered = "price_lowered";
    public const string ProductUnavailable = "product_unavailable";
    public const string ClientInactive = "client_inactive";
    public const string ClientSuspended = "client_suspended";
    public const string PaymentNotAllowed = "payment_not_allowed";
    public const string SignatureRequired = "signature_required";
    public const string OrderLocked = "order_locked";
    public const string EditedElsewhere = "edited_elsewhere";
    public const string OrderCancelled = "order_cancelled";
    public const string KeyConflict = "key_conflict";
    public const string Forbidden = "forbidden";
    public const string NotFound = "not_found";
    public const string Conflict = "conflict";
    public const string Validation = "validation";
    // 2026-12-30: la firma del teléfono (SalesDeviceKeyRules). El pedido queda en borrador; la app pide la confirmación y lo vuelve a subir sin deviceSignature
    public const string DeviceSignatureInvalid = "device_signature_invalid";
    public const string DeviceKeyRevoked = "device_key_revoked";
    public const string DeviceKeyNotRegistered = "device_key_not_registered";
    /// <summary>El pedido llegó sin firma en un envío sin confirmación en el que otros sí venían firmados.</summary>
    public const string ConfirmationRequired = "confirmation_required";
}

/// <summary>Lote 266 — qué hacer con un pedido que ya existe en el servidor según su revisión.</summary>
public enum SalesOfflineRevisionDecision
{
    /// <summary>La revisión que llega es menor que la guardada: es un envío viejo; no se toca nada y se devuelve el estado actual.</summary>
    Old,
    /// <summary>La misma revisión: es una repetición; el contenido no se vuelve a aplicar (solo se reintenta solicitar si el modo es SUBMIT).</summary>
    Repeat,
    /// <summary>Una revisión mayor: el vendedor editó el pedido; se reaplica si la orden sigue en borrador y sin solicitud pendiente.</summary>
    Newer,
}

/// <summary>Lote 266 — la comparación de precios entre lo que el teléfono mostró y lo que resolvió el servidor hoy (DECISIÓN D5).</summary>
/// <param name="Raised">Cuántos productos subieron de precio.</param>
/// <param name="Lowered">Cuántos bajaron.</param>
/// <param name="OldTotal">Subtotal con los precios del teléfono.</param>
/// <param name="NewTotal">Subtotal con los precios del servidor.</param>
public sealed record SalesOfflinePriceDrift(int Raised, int Lowered, decimal OldTotal, decimal NewTotal)
{
    public bool Any => Raised > 0 || Lowered > 0;
}

/// <summary>
/// Lote 266 (pedido de venta sin conexión, docs/lote266-267-268-diseno.md) — reglas puras de la sincronización de pedidos del vendedor: el lote de 1 a 20 pedidos, el
/// modo, la clave y la revisión de cada pedido, la fecha de captura (con 10 minutos de tolerancia por relojes desfasados), la antigüedad de la descarga, la deriva
/// de precios y si el borrador se tocó en la oficina. Los mensajes exactos viven aquí (traducidos en Localization/en/sales.json).
/// </summary>
public static class SalesOfflineRules
{
    public const int MaxOrdersPerPush = 20;
    /// <summary>Tope de clientes de la cartera cuando la persona no tiene ruta ni clientes preferidos (DECISIÓN D9: todos los activos, hasta 3 000).</summary>
    public const int MaxPortfolioClients = 10000;
    public const int DefaultMaxAgeHours = 72;
    public const int MinMaxAgeHours = 1;
    public const int MaxMaxAgeHours = 720;
    /// <summary>A partir de cuántas horas la app avisa que la descarga es vieja (DECISIÓN D4).</summary>
    public const int WarnAgeHours = 12;
    public static readonly TimeSpan CaptureTolerance = TimeSpan.FromMinutes(10);
    /// <summary>
    /// Tolerancia al comparar la hora de la última actualización que vio el teléfono con la de la orden: el teléfono (JavaScript) la guarda con milisegundos y la base
    /// con diezmillonésimas.
    /// </summary>
    public static readonly TimeSpan UpdatedAtTolerance = TimeSpan.FromMilliseconds(1);

    public const string PortfolioRoute = "ROUTE";
    public const string PortfolioAll = "ALL";

    public const string OrdersCountInvalid = "Mande entre 1 y 20 pedidos por sincronización.";
    public const string KeyRequired = "Cada pedido necesita su clave y no se puede repetir en el mismo envío.";
    public const string RevisionInvalid = "La revisión del pedido debe ser 1 o mayor.";
    public const string CapturedInFuture = "La fecha en que se tomó el pedido no puede ser futura.";
    public const string ModeInvalid = "El modo debe ser CHECK o SUBMIT.";
    public const string MaxAgeInvalid = "Las horas de antigüedad de la descarga de ventas deben estar entre 1 y 720.";
    public const string LocalConfirmationInvalid = "La confirmación en el teléfono debe ser BIOMETRIC o NONE.";
    public const string KeyConflict = "Ese pedido pertenece a otro usuario.";
    public const string DiscardComment = "Descartado por el vendedor desde la app";

    public const string LocalBiometric = "BIOMETRIC";
    public const string LocalNone = "NONE";

    public static string PriceChanged(int count, decimal oldTotal, decimal newTotal)
        => $"Cambió el precio de {count} producto(s) desde la descarga: el total pasa de {Money(oldTotal)} a {Money(newTotal)}.";

    public static string PriceLowered(int count, decimal oldTotal, decimal newTotal)
        => $"Bajó el precio de {count} producto(s) desde la descarga: se tomó el precio nuevo y el total pasa de {Money(oldTotal)} a {Money(newTotal)}.";

    public static string ProductUnavailable(string sku) => $"El producto {sku} ya no se vende (dado de baja o fuera de oferta).";

    public static string EditedElsewhere(string number) => $"La orden {number} se modificó en la oficina; revise antes de enviar.";

    public static string OrderCancelled(string number) => $"La orden {number} se canceló en la oficina; este pedido ya no se puede enviar.";

    public static string CannotDiscard(string number) => $"La orden {number} ya se solicitó; no se puede descartar desde la app.";

    /// <summary>Monto del aviso de precio: con signo de pesos y dos decimales, independiente de la cultura del servidor.</summary>
    public static string Money(decimal amount) => "$" + CreditRules.Format(amount);

    /// <summary>CHECK o SUBMIT (sin distinguir mayúsculas). Vacío u otro valor = error 'El modo debe ser CHECK o SUBMIT.'.</summary>
    public static (string? Mode, string? Error) ParseMode(string? value)
    {
        var v = value?.Trim().ToUpperInvariant();
        return v is SalesOfflineModes.Check or SalesOfflineModes.Submit ? (v, null) : (null, ModeInvalid);
    }

    /// <summary>BIOMETRIC o NONE; vacío = NONE.</summary>
    public static (string? Value, string? Error) ParseLocalConfirmation(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return (LocalNone, null);
        var v = value.Trim().ToUpperInvariant();
        return v is LocalBiometric or LocalNone ? (v, null) : (null, LocalConfirmationInvalid);
    }

    /// <summary>El lote debe traer de 1 a 20 pedidos.</summary>
    public static string? CountError(int count) => count is < 1 or > MaxOrdersPerPush ? OrdersCountInvalid : null;

    /// <summary>
    /// Las claves del lote: cada pedido con la suya (no vacía) y sin repetir dentro del mismo envío. Devuelve el índice del primer pedido que falla (o null).
    /// </summary>
    public static int? FirstBadKey(IReadOnlyList<Guid?> keys)
    {
        var seen = new HashSet<Guid>();
        for (var i = 0; i < keys.Count; i++)
            if (keys[i] is not Guid k || k == Guid.Empty || !seen.Add(k)) return i;
        return null;
    }

    public static string? RevisionError(int? revision) => revision is null or < 1 ? RevisionInvalid : null;

    /// <summary>La fecha de captura no puede ser futura (con 10 minutos de tolerancia por el reloj del teléfono). Sin fecha no hay error (se toma la de llegada).</summary>
    public static string? CaptureError(DateTime? capturedAtUtc, DateTime nowUtc)
        => capturedAtUtc is DateTime c && ToUtc(c) > nowUtc + CaptureTolerance ? CapturedInFuture : null;

    /// <summary>La fecha de captura que se guarda: la del teléfono en UTC (sin zona se toma como UTC) o, sin ella, la de llegada; nunca después de la de llegada.</summary>
    public static DateTime CapturedAt(DateTime? capturedAtUtc, DateTime nowUtc)
    {
        if (capturedAtUtc is not DateTime c) return nowUtc;
        var utc = ToUtc(c);
        return utc > nowUtc ? nowUtc : utc;
    }

    /// <summary>Las horas de antigüedad permitidas para la descarga (1 a 720).</summary>
    public static string? MaxAgeError(int? hours) => hours is null or < MinMaxAgeHours or > MaxMaxAgeHours ? MaxAgeInvalid : null;

    /// <summary>Horas completas desde que se generó la descarga (nunca negativas).</summary>
    public static int CatalogAgeHours(DateTime generatedAtUtc, DateTime nowUtc)
        => Math.Max(0, (int)Math.Floor((nowUtc - ToUtc(generatedAtUtc)).TotalHours));

    /// <summary>¿La descarga pasó del límite de la compañía? (la app no toma pedidos nuevos con ella; el servidor igual vuelve a evaluar todo).</summary>
    public static bool CatalogTooOld(DateTime generatedAtUtc, DateTime nowUtc, int maxAgeHours) => CatalogAgeHours(generatedAtUtc, nowUtc) >= maxAgeHours;

    /// <summary>Revisión guardada vs la que llega: menor = vieja, igual = repetición, mayor = edición nueva. Sin revisión guardada cuenta como 0.</summary>
    public static SalesOfflineRevisionDecision DecideRevision(int? stored, int incoming)
    {
        var s = stored ?? 0;
        return incoming < s ? SalesOfflineRevisionDecision.Old : incoming == s ? SalesOfflineRevisionDecision.Repeat : SalesOfflineRevisionDecision.Newer;
    }

    /// <summary>
    /// DECISIÓN D12 — ¿el borrador se modificó en la oficina después de lo último que vio el teléfono? Sí cuando lo último lo tocó OTRA persona y el teléfono no vio
    /// esa versión (no mandó la hora o la orden es más nueva que la que mandó). Lo que tocó la misma persona (otra pestaña, la web) no cuenta.
    /// </summary>
    public static bool EditedElsewhere(int? updatedBy, int me, DateTime? orderUpdatedAtUtc, DateTime? phoneSawUpdatedAtUtc)
    {
        if (updatedBy is null || updatedBy == me || orderUpdatedAtUtc is null) return false;
        if (phoneSawUpdatedAtUtc is not DateTime saw) return true;
        return ToUtc(orderUpdatedAtUtc.Value) > ToUtc(saw) + UpdatedAtTolerance;
    }

    /// <summary>
    /// DECISIÓN D5 — compara, línea por línea, el precio que el teléfono mostró (expected) con el que resolvió el servidor (actual): cuántos subieron, cuántos bajaron y
    /// los dos subtotales. Las líneas sin precio esperado no cuentan.
    /// </summary>
    public static SalesOfflinePriceDrift PriceDrift(IEnumerable<(decimal Quantity, decimal? Expected, decimal Actual)> lines)
        => PriceDrift(lines.Select(l => (l.Quantity, l.Expected, l.Actual, (PackPrice?)null, (PackPrice?)null)));

    /// <summary>
    /// 2026-12-30 — la misma comparación con el paquete de la oferta de cada lado: si alguno lo lleva, se compara el NETO de la línea (el precio por unidad puede ser el mismo y
    /// el paquete haber cambiado o terminado). Una app anterior no manda el suyo: si el servidor lo aplica, la línea «bajó» (aviso que no detiene).
    /// </summary>
    public static SalesOfflinePriceDrift PriceDrift(IEnumerable<(decimal Quantity, decimal? Expected, decimal Actual, PackPrice? ExpectedPack, PackPrice? ActualPack)> lines)
    {
        int raised = 0, lowered = 0;
        decimal oldTotal = 0m, newTotal = 0m;
        foreach (var (qty, expected, actual, expectedPack, actualPack) in lines)
        {
            var exp = expected ?? actual;
            var (before, now) = (PackPriceRules.Net(qty, exp, expectedPack), PackPriceRules.Net(qty, actual, actualPack));
            var change = expectedPack is null && actualPack is null ? actual.CompareTo(exp) : now.CompareTo(before);
            if (change > 0) raised++;
            else if (change < 0) lowered++;
            oldTotal += before;
            newTotal += now;
        }
        return new SalesOfflinePriceDrift(raised, lowered, oldTotal, newTotal);
    }

    /// <summary>DECISIÓN D5 — si algún precio subió y el vendedor no aceptó los precios nuevos, el pedido requiere atención (el cliente firmó otro total).</summary>
    public static bool PriceNeedsAttention(SalesOfflinePriceDrift drift, bool acceptNewPrices) => drift.Raised > 0 && !acceptNewPrices;

    /// <summary>Acciones que la app ofrece para cada motivo (§5.4 del diseño). Los motivos informativos (price_lowered, overdue_warning) no traen acciones.</summary>
    public static IReadOnlyList<string> ActionsFor(string code) => code switch
    {
        SalesOfflineProblemCodes.InsufficientStock => new[] { "CHANGE_QUANTITY", "REMOVE_PRODUCT", "BACKORDER", "RETRY" },
        SalesOfflineProblemCodes.CreditExceeded => new[] { "CHANGE_QUANTITY", "OVERRIDE_CREDIT", "RETRY" },
        SalesOfflineProblemCodes.OverdueBlocked => new[] { "REQUEST_AUTHORIZATION", "OVERRIDE_OVERDUE", "RETRY" },
        SalesOfflineProblemCodes.PriceChanged => new[] { "ACCEPT_PRICES", "EDIT", "DISCARD" },
        SalesOfflineProblemCodes.ProductUnavailable => new[] { "REMOVE_PRODUCT" },
        SalesOfflineProblemCodes.ClientInactive or SalesOfflineProblemCodes.ClientSuspended => new[] { "DISCARD" },
        SalesOfflineProblemCodes.PaymentNotAllowed => new[] { "CHANGE_PAYMENT" },
        SalesOfflineProblemCodes.SignatureRequired => new[] { "SIGN" },
        SalesOfflineProblemCodes.OrderLocked => new[] { "VIEW_ORDER" },
        SalesOfflineProblemCodes.EditedElsewhere => new[] { "USE_SERVER_VERSION", "DISCARD" },
        SalesOfflineProblemCodes.OrderCancelled or SalesOfflineProblemCodes.KeyConflict => new[] { "DISCARD" },
        SalesOfflineProblemCodes.PriceLowered or SalesOfflineProblemCodes.OverdueWarning => Array.Empty<string>(),
        SalesOfflineProblemCodes.Conflict => new[] { "RETRY" },
        SalesOfflineProblemCodes.DeviceSignatureInvalid or SalesOfflineProblemCodes.ConfirmationRequired => new[] { "CONFIRM" },
        SalesOfflineProblemCodes.DeviceKeyRevoked or SalesOfflineProblemCodes.DeviceKeyNotRegistered => new[] { "REGISTER_DEVICE", "CONFIRM" },
        _ => new[] { "EDIT" },
    };

    /// <summary>¿El motivo detiene el pedido? Los informativos (bajó un precio, aviso de vencido) no.</summary>
    public static bool IsBlocking(string code) => code is not (SalesOfflineProblemCodes.PriceLowered or SalesOfflineProblemCodes.OverdueWarning);

    /// <summary>Fecha en UTC: Local → UTC; sin zona se toma como UTC.</summary>
    public static DateTime ToUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc),
    };

    /// <summary>Cursor opaco de los precios (cliente y producto): base64url de 'p1:{clientId}:{productId}'.</summary>
    public static string EncodePriceCursor(int clientId, int productId)
        => Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes($"p1:{clientId.ToString(CultureInfo.InvariantCulture)}:{productId.ToString(CultureInfo.InvariantCulture)}"))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    /// <summary>Lee el cursor de precios (null = primera página); uno que no salió de <see cref="EncodePriceCursor"/> → error 'El cursor no es válido.'.</summary>
    public static ((int ClientId, int ProductId)? Position, string? Error) DecodePriceCursor(string? cursor)
    {
        const string invalid = "El cursor no es válido.";
        if (string.IsNullOrWhiteSpace(cursor)) return (null, null);
        var s = cursor.Trim().Replace('-', '+').Replace('_', '/');
        if (s.Length > 96) return (null, invalid);
        s = s.PadRight(s.Length + (4 - s.Length % 4) % 4, '=');
        string text;
        try { text = System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(s)); }
        catch (FormatException) { return (null, invalid); }
        var parts = text.Split(':');
        if (parts.Length != 3 || parts[0] != "p1") return (null, invalid);
        if (!parts[1].All(char.IsAsciiDigit) || !parts[2].All(char.IsAsciiDigit) || parts[1].Length is 0 or > 10 || parts[2].Length is 0 or > 10) return (null, invalid);
        if (!int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var c) || !int.TryParse(parts[2], NumberStyles.None, CultureInfo.InvariantCulture, out var p))
            return (null, invalid);
        return ((c, p), null);
    }
}
