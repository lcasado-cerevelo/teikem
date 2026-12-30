using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-15 (requerimiento 6 del plan de ventas y rutas) — VENTA POR PAQUETE: un producto con «Se vende solo por paquete» se pide en múltiplos de las unidades de su
/// paquete de VENTA: paquete de 6 → 6, 12, 18… pero no 2. La cantidad sigue en unidad BASE (no se
/// convierte nada); solo se revisa que sea múltiplo. Se compara con 3 decimales (los de SalePackQty y de la cantidad), así que 0.5 × 3 = 1.5 vale y 1.4999 no.
/// <para>2026-12-30 (parte 2 de docs/empaques-y-venta-por-paquete-diseno.md): la regla va con el PRECIO y sale de donde sale el precio (<see cref="ResolvedPrice.SalePackQty"/>):
/// el renglón de la lista que ganó (PriceListItem.SellByPack / SalePackQty) o la ficha del producto (Product.SellByPack / SalePackQty). No depende de ningún empaque del
/// producto. Un precio escrito a mano no la cambia: vale la del precio que se habría cobrado.</para>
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

    // ---------------------------------------------------------------- la regla de un precio (2026-12-30): la casilla y su cantidad

    /// <summary>400 en salePackQty: la casilla «Se vende solo por paquete» sin su cantidad.</summary>
    public const string SalePackQtyRequired = "Indique cuántas unidades trae el paquete de venta.";
    /// <summary>400 en salePackQty: cantidad ≤ 0 o con más de 3 decimales.</summary>
    public const string SalePackQtyInvalid = "Las unidades del paquete de venta deben ser un número mayor que 0 (hasta 3 decimales).";
    /// <summary>400 en sellByPack: llegó la cantidad sin decir si se vende solo por paquete, y el precio se vende suelto.</summary>
    public const string SalePackQtyWithoutRule = "Marque «Se vende solo por paquete» para indicar las unidades del paquete de venta.";

    /// <summary>
    /// La regla como queda (null = suelto) en una lista de precios o en la ficha del producto. <paramref name="current"/> = la que tenía (null = suelto o nuevo). Lo que no
    /// viene no cambia; apagar la casilla borra la cantidad (y no la revisa). Encendida sin cantidad: la que ya tenía o, si no, <paramref name="fallback"/> (solo el producto:
    /// un cliente del API anterior que manda sellByPack sin salePackQty usa las unidades del empaque de recibo).
    /// </summary>
    public static (decimal? SalePackQty, (string Field, string Message)? Error) FinalRule(decimal? current, bool? sellByPack, decimal? salePackQty, decimal? fallback = null)
    {
        if (sellByPack is null && salePackQty is null) return (current, null);
        if (!(sellByPack ?? current is not null))
            return sellByPack is null ? (null, ("sellByPack", SalePackQtyWithoutRule)) : (null, null);
        var qty = salePackQty ?? current ?? fallback;
        return SalePackQtyError(qty) is string e ? (null, ("salePackQty", e)) : (qty, null);
    }

    /// <summary>¿Vale la cantidad del paquete de venta? Obligatoria, &gt; 0 y con hasta 3 decimales.</summary>
    public static string? SalePackQtyError(decimal? qty) => qty switch
    {
        null => SalePackQtyRequired,
        <= 0m or >= 10_000_000_000m => SalePackQtyInvalid,
        decimal q => decimal.Round(q, Decimals, MidpointRounding.ToZero) == q ? null : SalePackQtyInvalid,
    };

    /// <summary>
    /// Las unidades por paquete que ve el catálogo del pedido en packQty (con y sin conexión): con la regla, las del paquete de venta; sin ella es solo ayuda de captura y van
    /// las del empaque de DESPACHO del producto. Parte 3: si la oferta que ganó tiene precio por paquete (<paramref name="offerPack"/>), las de ese paquete.
    /// </summary>
    public static decimal? CatalogPackQty(decimal? salePackQty, decimal? dispatchPackQty, PackPrice? offerPack = null)
        => salePackQty > 0m ? salePackQty : offerPack?.Qty ?? dispatchPackQty;

    private static string Num(decimal v) => decimal.Round(v, Decimals, MidpointRounding.AwayFromZero).ToString("0.###", CultureInfo.InvariantCulture);
}
