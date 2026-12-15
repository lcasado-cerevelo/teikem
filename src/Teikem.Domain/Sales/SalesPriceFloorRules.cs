namespace Teikem.Domain.Sales;

/// <summary>Qué pasa con el precio escrito en una línea (ver <see cref="SalesPriceFloorRules.Decide"/>).</summary>
public enum SalesPriceDecision
{
    /// <summary>Es el precio resuelto (lista, oferta o producto) o el que la línea ya tenía: no se revisa nada.</summary>
    Unchanged,
    /// <summary>Ajuste del vendedor permitido: la combinación producto + cliente lo permite y el precio está entre el mínimo y el resuelto (no pide sales.price).</summary>
    Adjusted,
    /// <summary>400: por debajo del mínimo de la combinación (con o sin sales.price).</summary>
    BelowMinimum,
    /// <summary>Otro precio: solo con sales.price (si no, 403 como siempre).</summary>
    NeedsPermission,
}

/// <summary>
/// 2026-12-15 (requerimiento 7 del plan de ventas y rutas) — AJUSTE DE PRECIOS POR PRODUCTO Y CLIENTE. En el precio especial de un cliente se marca «Permitir
/// ajuste del vendedor» con su «Precio mínimo» (PriceListItem.AllowSellerAdjust / MinPrice). Reglas (el servidor es la autoridad; web y app las repiten para avisar):
/// <list type="bullet">
/// <item>El precio resuelto (lista, oferta o producto) y el que la línea ya tenía en el borrador se aceptan siempre (lo que no cambia no se vuelve a revisar).</item>
/// <item>Ningún precio escrito puede quedar por debajo del mínimo de la combinación, tampoco con sales.price: 400 con <see cref="BelowMinimum"/>.</item>
/// <item>Sin sales.price, el vendedor solo ajusta HACIA ABAJO: entre el mínimo y el precio resuelto, y solo si la combinación lo permite y el mínimo no es mayor
/// que el precio resuelto (si una oferta o la lista general salen más baratas que el mínimo, no hay ajuste posible). Subir el precio sigue pidiendo sales.price.</item>
/// <item>Con sales.price, como siempre (cualquier precio), pero con el piso del mínimo si la combinación lo tiene.</item>
/// </list>
/// Se aplica en toda ruta que fija el precio de una línea: alta y edición del borrador (pedido guiado web y app, pedidos sin conexión), adición, modificación (PRICE
/// y ADD, también la vista previa) y la ruta vieja de modificar línea. La línea guarda el precio ajustado en UnitPrice y el resuelto en ResolvedUnitPrice.
/// </summary>
public static class SalesPriceFloorRules
{
    /// <summary>400 en unitPrice: «El precio de MED-1 no puede ser menor que el mínimo permitido para este cliente ($8.00).»</summary>
    public static string BelowMinimum(string sku, decimal minPrice)
        => $"El precio de {sku} no puede ser menor que el mínimo permitido para este cliente ({OfferRules.Money(minPrice)}).";

    /// <summary>¿El vendedor puede ajustar el precio de esa línea? Solo con un mínimo configurado que no sea mayor que el precio resuelto.</summary>
    public static bool IsAdjustable(decimal? minPrice, decimal? resolved) => minPrice is decimal m && resolved is decimal r && m <= r;

    /// <summary>
    /// Qué pasa con el precio <paramref name="given"/> de una línea: <paramref name="resolved"/> = el resuelto hoy para el cliente, <paramref name="previous"/> = el
    /// que la línea ya tenía (null = línea nueva o ruta sin borrador), <paramref name="minPrice"/> = el mínimo de la combinación (null = sin ajuste configurado).
    /// </summary>
    public static SalesPriceDecision Decide(decimal given, decimal? resolved, decimal? previous, decimal? minPrice)
    {
        if (!PriceListRules.NeedsPricePermission(given, resolved, previous)) return SalesPriceDecision.Unchanged;
        if (minPrice is decimal m && given < m) return SalesPriceDecision.BelowMinimum;
        if (IsAdjustable(minPrice, resolved) && given <= resolved!.Value) return SalesPriceDecision.Adjusted;
        return SalesPriceDecision.NeedsPermission;
    }
}
