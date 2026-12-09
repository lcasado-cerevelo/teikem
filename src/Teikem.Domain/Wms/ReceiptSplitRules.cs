namespace Teikem.Domain.Wms;

/// <summary>
/// Lote 262 — recibo repartido (puro). Una línea del documento (aviso de llegada u orden de compra) puede recibirse en varias
/// líneas «hermanas» del recibo (mismo AsnLineId): otra posición, otro lote o las dos. Lo esperado de la línea del documento se
/// reparte entre sus hermanas para que la varianza y la orden de compra cuenten el total, no cada pedazo: 100 esperados recibidos
/// como 60 del lote A y 40 del lote B quedan sin diferencia.
/// Mensajes públicos: los usan el servicio, las pruebas y el manual (capítulo 71 y FAQ del Lote 262).
/// </summary>
public static class ReceiptSplitRules
{
    /// <summary>Máximo de partes en que se reparte una línea (POST /receipts/{id}/lines/{lineId}/split).</summary>
    public const int MaxParts = 20;

    public const string SplitPartsRequired = "Indique al menos dos partes para repartir la línea.";
    public const string SplitTooManyParts = "Una línea se reparte en como máximo 20 partes.";
    public static string SplitSerialNotAllowed(string sku) => $"El producto {sku} se controla por serie: sus series se capturan en una sola línea.";

    /// <summary>
    /// Reparte lo esperado de una línea del documento entre sus hermanas (en el orden dado, el de la línea del recibo) en tres pasos:
    /// 1) cada hermana toma primero lo que ya asentó en tandas (así lo asentado como RECEIPT sigue cubierto por lo esperado);
    /// 2) luego se llena cada una, en orden, hasta lo que recibió;
    /// 3) lo que sobre de lo esperado (el faltante) va a la última.
    /// La suma de lo repartido es siempre <paramref name="expected"/>: si lo recibido en total no pasa de lo esperado, ninguna hermana
    /// queda con sobrante; si pasa, el sobrante se ve en las que recibieron de más. Nunca negativo.
    /// </summary>
    public static IReadOnlyList<decimal> DistributeExpected(decimal expected, IReadOnlyList<(decimal Received, decimal Posted)> siblings)
    {
        ArgumentNullException.ThrowIfNull(siblings);
        var result = new decimal[siblings.Count];
        if (siblings.Count == 0) return result;
        var remaining = Math.Max(expected, 0m);

        for (var i = 0; i < siblings.Count && remaining > 0m; i++)
        {
            var take = Math.Min(Math.Max(siblings[i].Posted, 0m), remaining);
            result[i] = take;
            remaining -= take;
        }
        for (var i = 0; i < siblings.Count && remaining > 0m; i++)
        {
            var room = Math.Max(siblings[i].Received, 0m) - result[i];
            if (room <= 0m) continue;
            var take = Math.Min(room, remaining);
            result[i] += take;
            remaining -= take;
        }
        result[^1] += remaining;
        return result;
    }

    /// <summary>Partes de un reparto: entre 2 y <see cref="MaxParts"/>. Devuelve el mensaje del 400 (clave parts) o null.</summary>
    public static string? ValidatePartCount(int count)
        => count < 2 ? SplitPartsRequired : count > MaxParts ? SplitTooManyParts : null;
}
