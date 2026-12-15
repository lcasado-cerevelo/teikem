using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-15 (requerimiento 6 del plan de ventas y rutas) — VENTA POR PAQUETE: un producto con «Se vende solo por paquete» (Product.SellByPack, que exige
/// Product.PackQty &gt; 0) se pide en múltiplos de las unidades de su paquete: paquete de 6 → 6, 12, 18… pero no 2. La cantidad sigue en unidad BASE (no se
/// convierte nada); solo se revisa que sea múltiplo. Se compara con 3 decimales (los de PackQty y de la cantidad), así que 0.5 × 3 = 1.5 vale y 1.4999 no.
/// <para>Se aplica en TODA ruta que fija la cantidad de una línea de orden de venta: alta y edición del borrador (pedido guiado web y app, borrador en línea),
/// pedidos sin conexión (pasan por el mismo alta), adición, modificación (QTY y ADD, también la vista previa) y la ruta vieja de modificar línea. Solo cuando la
/// cantidad CAMBIA o se fija por primera vez: una línea que ya estaba y no se toca no se revisa (no bloquea una modificación de otra cosa). Un kit o una oferta se
/// revisan como cualquier producto si EL KIT tiene la casilla; sus piezas NO (la cantidad de cada pieza sale de la definición del kit).</para>
/// </summary>
public static class SalesPackRules
{
    /// <summary>Decimales con que se compara (los de PackQty y de la cantidad de la línea).</summary>
    public const int Decimals = 3;

    /// <summary>
    /// 400 en quantity: «La cantidad de MED-1 debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.» (los ejemplos son n, 2n y 3n).
    /// </summary>
    public static string NotMultiple(string sku, decimal packQty)
    {
        var n = Num(packQty);
        return $"La cantidad de {sku} debe ser múltiplo de {n} (paquete de {n} unidades). Por ejemplo: {n}, {Num(packQty * 2m)}, {Num(packQty * 3m)}.";
    }

    /// <summary>¿La cantidad es múltiplo del paquete? Sin paquete (null o ≤ 0) siempre sí. Comparación redondeada a 3 decimales.</summary>
    public static bool IsMultiple(decimal quantity, decimal? packQty)
    {
        if (packQty is not decimal pack || pack <= 0m) return true;
        var q = decimal.Round(quantity, Decimals, MidpointRounding.AwayFromZero);
        var p = decimal.Round(pack, Decimals, MidpointRounding.AwayFromZero);
        if (p <= 0m) return true;
        return q % p == 0m;
    }

    /// <summary>
    /// El mensaje de error de la cantidad de una línea, o null si vale: solo con <paramref name="sellByPack"/> encendida y un paquete &gt; 0 (sin eso no se revisa
    /// nada). La cantidad en sí (obligatoria, &gt; 0, decimales) la revisa <see cref="SalesRules.QuantityError"/> antes.
    /// </summary>
    public static string? ValidateMultiple(decimal quantity, bool sellByPack, decimal? packQty, string sku)
        => sellByPack && packQty > 0m && !IsMultiple(quantity, packQty) ? NotMultiple(sku, packQty!.Value) : null;

    /// <summary>
    /// El paso del + / − de la pantalla: el siguiente múltiplo del paquete hacia arriba (delta &gt; 0) o hacia abajo (delta &lt; 0) desde la cantidad actual (que puede
    /// no ser múltiplo). Nunca menos de 0. Sin paquete, de uno en uno (enteros). Lo mismo hacen web y app (wizardRules.ts / salesOrderRules.ts).
    /// </summary>
    public static decimal Step(decimal current, decimal? packQty, int delta)
    {
        var pack = packQty is decimal p && p > 0m ? p : 1m;
        var k = current / pack;
        var next = delta > 0 ? (decimal.Floor(k) + delta) * pack : (decimal.Ceiling(k) + delta) * pack;
        return next < 0m ? 0m : decimal.Round(next, Decimals, MidpointRounding.AwayFromZero);
    }

    private static string Num(decimal v) => decimal.Round(v, Decimals, MidpointRounding.AwayFromZero).ToString("0.###", CultureInfo.InvariantCulture);
}
