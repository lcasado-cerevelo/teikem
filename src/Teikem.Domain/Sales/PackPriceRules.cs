using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>El precio por paquete de un renglón: <paramref name="Qty"/> unidades base por <paramref name="Price"/> (el precio TOTAL del paquete, no por unidad).</summary>
public sealed record PackPrice(decimal Qty, decimal Price)
{
    /// <summary>Las dos columnas de la base (PackQty / PackPrice) como un solo dato; null si no hay paquete.</summary>
    public static PackPrice? Of(decimal? qty, decimal? price) => qty is > 0m && price is decimal p ? new PackPrice(qty.Value, p) : null;
}

/// <summary>El paquete de un renglón de oferta como queda guardado: el paquete (null = sin paquete) y si solo se vende así.</summary>
public sealed record OfferPack(PackPrice? Pack, bool PackOnly)
{
    public static readonly OfferPack None = new(null, false);
    public static OfferPack Of(OfferItem i) => new(PackPrice.Of(i.PackQty, i.PackPrice), i.PackOnly);
}

/// <summary>El precio (y su paquete) que una línea ya tenía acordado: lo que se conserva al volver a guardar un borrador o al confirmar lo pendiente en una adición.</summary>
public sealed record KeptPrice(decimal UnitPrice, PackPrice? Pack = null)
{
    public static KeptPrice Of(SalesOrderLine l) => new(l.UnitPrice, PackPrice.Of(l.PackQty, l.PackPrice));
}

/// <summary>
/// 2026-12-30 (parte 3 de docs/empaques-y-venta-por-paquete-diseno.md, sección 5) — PRECIO POR PAQUETE de un renglón de oferta: reglas puras del costo, el descuento del
/// renglón, el amarre precio ↔ %, las validaciones y lo que va por partes (factura parcial y devolución). Ejemplo: unidad a $2.00 y 3 por $5.00.
/// <list type="bullet">
/// <item><b>Costo</b>: Cost(q) = paquetes completos × precio del paquete + sueltas × precio por unidad. El renglón es UNO solo (precio por unidad) y el ahorro va como
/// descuento en dinero del renglón completo: Discount(q) = q × precio por unidad − Cost(q), a centavos. Neto = importe − descuento; el IVU es sobre el neto.</item>
/// <item><b>Cantidades con decimales</b> (hasta 3): paquetes = la parte entera de q ÷ N, con las dos a 3 decimales; TODO lo demás (también la fracción) va suelto al precio
/// por unidad. Con paquete de 3, 4.5 = 1 paquete + 1.5 sueltas; con paquete de 0.5, 1.25 = 2 paquetes + 0.25 sueltas. Nada se redondea a un paquete.</item>
/// <item><b>Redondeo</b>: se guarda el precio total del paquete, al centavo; el % es solo ayuda y se vuelve a calcular. El descuento se guarda a 2 decimales.</item>
/// <item><b>Por partes</b>: se lleva la cuenta del DESCUENTO ya dado, así lo cobrado menos lo acreditado es siempre el costo de lo que se queda (<see cref="InvoiceDiscount"/>
/// y <see cref="CreditDiscount"/>).</item>
/// <item><b>Cuando completar el paquete cuesta menos que llevarlo incompleto</b> (6 al 50 %: 5 sueltas cuestan más que el paquete), la resta de dos costos daría un renglón
/// negativo. Ningún renglón de factura ni de nota sale negativo: la factura nunca cobra por una parte más de lo que cuesta el renglón entero, y la devolución que deja al cliente
/// con algo que habría costado más de lo que pagó no acredita (ni cobra) y la diferencia se recupera en la siguiente. Facturado todo, la suma es exactamente el costo; devuelto todo, se
/// acredita exactamente lo pagado.</item>
/// </list>
/// El precio por paquete es solo de las OFERTAS. Una línea con el precio escrito a mano, o cuyo precio salió de una lista, no lo lleva (<see cref="PackFor"/>).
/// Mensajes públicos: el manual y la FAQ los citan tal cual.
/// </summary>
public static class PackPriceRules
{
    // ---------------------------------------------------------------- mensajes (400; el campo va al lado)

    /// <summary>packQty: ≤ 0 o con más de 3 decimales.</summary>
    public const string PackQtyInvalid = "Las unidades del paquete de la oferta deben ser un número mayor que 0 (hasta 3 decimales).";
    /// <summary>packQty: llegó el precio del paquete sin su cantidad.</summary>
    public const string PackQtyRequired = "Indique cuántas unidades trae el paquete de la oferta.";
    /// <summary>packPrice: llegó la cantidad del paquete sin su precio.</summary>
    public const string PackPriceRequired = "Indique el precio del paquete de la oferta.";
    /// <summary>packPrice: ≤ 0 (o que al centavo queda en 0).</summary>
    public const string PackPriceInvalid = "El precio del paquete debe ser mayor que 0.";
    /// <summary>packOnly: «solo por paquete» sin paquete.</summary>
    public const string PackOnlyNeedsPack = "Para vender solo por paquete, indique las unidades y el precio del paquete.";

    /// <summary>packPrice: «El precio del paquete ($7.00) no puede ser mayor que el de sus 3 unidades sueltas ($6.00).»</summary>
    public static string PackPriceTooHigh(decimal packPrice, decimal packQty, decimal regular)
        => $"El precio del paquete ({OfferRules.Money(packPrice)}) no puede ser mayor que el de sus {Num(packQty)} unidades sueltas ({OfferRules.Money(regular)}).";

    /// <summary>packQty: un kit no lleva precio por paquete.</summary>
    public static string KitWithoutPack(string sku) => $"El kit {sku} no lleva precio por paquete: en una oferta un kit se vende solo por unidad.";

    // ---------------------------------------------------------------- la cuenta

    /// <summary>Paquetes completos que hay en la cantidad (0 sin paquete).</summary>
    public static decimal Packs(decimal qty, PackPrice? pack)
    {
        if (pack is null || qty <= 0m) return 0m;
        var n = Q(pack.Qty);
        return n <= 0m ? 0m : decimal.Floor(Q(qty) / n);
    }

    /// <summary>Lo que cuestan <paramref name="qty"/> unidades: paquetes × precio del paquete + sueltas × precio por unidad (sin paquete, todo suelto).</summary>
    public static decimal Cost(decimal qty, decimal unitPrice, PackPrice? pack)
    {
        var packs = Packs(qty, pack);
        return packs == 0m ? qty * unitPrice : packs * pack!.Price + (qty - packs * pack.Qty) * unitPrice;
    }

    /// <summary>El descuento por paquete del renglón completo: q × precio por unidad − Cost(q), a centavos (nunca negativo).</summary>
    public static decimal Discount(decimal qty, decimal unitPrice, PackPrice? pack)
        => pack is null ? 0m : Math.Max(0m, Cents(Packs(qty, pack) * (pack.Qty * unitPrice - pack.Price)));

    /// <summary>El neto de un renglón: importe (cantidad × precio, a 4 decimales) menos su descuento. Es lo que entra al subtotal, al impuesto y a todo total.</summary>
    public static decimal NetAmount(decimal qty, decimal unitPrice, decimal discount) => SalesRules.LineAmount(qty, unitPrice) - discount;

    /// <summary>El neto de una cantidad con su paquete.</summary>
    public static decimal Net(decimal qty, decimal unitPrice, PackPrice? pack) => NetAmount(qty, unitPrice, Discount(qty, unitPrice, pack));

    // ---------------------------------------------------------------- precio ↔ %

    /// <summary>Lo que costarían sueltas las unidades del paquete, al centavo (el precio «sin descuento»).</summary>
    public static decimal RegularPrice(decimal unitPrice, decimal packQty) => Cents(packQty * unitPrice);

    /// <summary>El % de descuento REAL de un precio de paquete, a 2 decimales (17 % sobre 3 × $1.99 queda en $4.96 y se muestra 16.92). 0 si el precio por unidad es 0.</summary>
    public static decimal PercentOf(decimal unitPrice, PackPrice pack)
    {
        var regular = pack.Qty * unitPrice;
        return regular <= 0m ? 0m : Math.Max(0m, Cents((regular - pack.Price) / regular * 100m));
    }

    /// <summary>El precio total del paquete que resulta de un %, redondeado al centavo (lo que se guarda).</summary>
    public static decimal PriceFromPercent(decimal unitPrice, decimal packQty, decimal percent) => Cents(packQty * unitPrice * (100m - percent) / 100m);

    // ---------------------------------------------------------------- el renglón de la oferta

    /// <summary>
    /// El paquete de un renglón de oferta como queda, o el error con su campo (packQty, packPrice o packOnly). <paramref name="current"/> = el que tenía (con su precio por unidad
    /// anterior). Lo que no viene no cambia; <paramref name="clear"/> lo quita (y apaga «solo por paquete»). El precio se guarda al centavo. Si solo cambia el precio por unidad y
    /// el paquete no llevaba descuento (6 a su precio normal), el del paquete lo sigue.
    /// </summary>
    public static (OfferPack Value, (string Field, string Message)? Error) FinalPack(OfferPack current, decimal currentUnitPrice, decimal unitPrice, decimal? packQty, decimal? packPrice,
        bool? packOnly, bool clear, bool isKit, string sku)
    {
        if (isKit && (packQty is not null || packPrice is not null || packOnly == true)) return (current, ("packQty", KitWithoutPack(sku)));
        if (clear)
        {
            return packQty is null && packPrice is null
                ? packOnly == true ? (current, ("packOnly", PackOnlyNeedsPack)) : (OfferPack.None, null)
                : FinalPack(OfferPack.None, 0m, unitPrice, packQty, packPrice, packOnly, false, isKit, sku);
        }
        var only = packOnly ?? current.PackOnly;
        var qty = packQty ?? current.Pack?.Qty;
        if (qty is null)
            return packPrice is not null ? (current, ("packQty", PackQtyRequired)) : only ? (current, ("packOnly", PackOnlyNeedsPack)) : (OfferPack.None, null);
        if (qty <= 0m || qty >= 10_000_000_000m || Q(qty.Value) != qty) return (current, ("packQty", PackQtyInvalid));
        decimal price;
        if (packPrice is decimal given) price = given;
        else if (current.Pack is { } had && had.Qty == qty)
            price = unitPrice != currentUnitPrice && had.Price == RegularPrice(currentUnitPrice, had.Qty) ? RegularPrice(unitPrice, had.Qty) : had.Price;
        else return (current, ("packPrice", PackPriceRequired));
        price = Cents(price);
        if (price <= 0m) return (current, ("packPrice", PackPriceInvalid));
        var regular = RegularPrice(unitPrice, qty.Value);
        return price > regular ? (current, ("packPrice", PackPriceTooHigh(price, qty.Value, regular))) : (new OfferPack(new PackPrice(qty.Value, price), only), null);
    }

    // ---------------------------------------------------------------- la línea del pedido

    /// <summary>
    /// El paquete que lleva una línea con el precio <paramref name="unitPrice"/>: el de la oferta si es el precio resuelto hoy y salió de ella; si no es el resuelto pero es el que
    /// la línea ya tenía (borrador que se vuelve a guardar cuando la oferta ya cambió, o lo pendiente que se confirma), la copia que ya llevaba. En cualquier otro caso (precio
    /// escrito a mano, precio de una lista o del producto), ninguno.
    /// </summary>
    public static PackPrice? PackFor(decimal unitPrice, ResolvedPrice? resolved, KeptPrice? kept)
        => resolved?.Price == unitPrice ? resolved.Pack : kept?.UnitPrice == unitPrice ? kept.Pack : null;

    /// <summary>Pone en la línea la copia del paquete (la oferta puede cambiar o vencer: la orden, su factura y su devolución usan esta) y su descuento.</summary>
    public static void Apply(SalesOrderLine line, PackPrice? pack)
    {
        (line.PackQty, line.PackPrice) = (pack?.Qty, pack?.Price);
        Recalculate(line);
    }

    /// <summary>El descuento de la línea con su cantidad y su precio de ahora y la copia de su paquete.</summary>
    public static void Recalculate(SalesOrderLine line) => line.DiscountAmount = Discount(line.QtyOrdered, line.UnitPrice, PackPrice.Of(line.PackQty, line.PackPrice));

    // ---------------------------------------------------------------- por partes: factura parcial y devolución

    /// <summary>
    /// El descuento de la parte que se factura ahora. <paramref name="billedBefore"/> = unidades del renglón ya facturadas y no acreditadas, <paramref name="discountBefore"/> = el
    /// descuento que llevan, <paramref name="qty"/> = lo que se factura y <paramref name="remaining"/> = lo que falta por facturar en total (contando esto). Normalmente es
    /// Discount(hasta ahora) − lo ya dado, así la parte cuesta Cost(hasta ahora) − Cost(antes); y nunca se cobra por adelantado más de lo que cuesta el renglón entero.
    /// </summary>
    public static decimal InvoiceDiscount(decimal unitPrice, PackPrice? pack, decimal billedBefore, decimal discountBefore, decimal qty, decimal remaining)
    {
        if (pack is null) return 0m;
        var after = billedBefore + qty;
        var all = billedBefore + Math.Max(qty, remaining);
        var due = Math.Max(Discount(after, unitPrice, pack), Cents(SalesRules.LineAmount(after, unitPrice) - Net(all, unitPrice, pack)));
        return Clamp(due - discountBefore, SalesRules.LineAmount(qty, unitPrice));
    }

    /// <summary>
    /// El descuento que se le descuenta al crédito de una devolución (lo devuelto × precio − esto = lo que se acredita). <paramref name="discountLeft"/> = el descuento facturado del
    /// renglón menos el ya descontado en otras notas, <paramref name="keptQty"/> = lo que el cliente se queda después de esta, <paramref name="lineDiscountLeft"/> y
    /// <paramref name="lineKeptQty"/> = lo mismo de la línea de FACTURA que se acredita. Al quedarse con keptQty solo conserva Discount(keptQty): lo demás se le descuenta. Y
    /// nunca se acredita de una línea de factura más de lo que le queda: al devolverla toda se acredita exactamente lo que se pagó por ella.
    /// </summary>
    public static decimal CreditDiscount(decimal qty, decimal unitAmount, decimal unitPrice, PackPrice? pack, decimal discountLeft, decimal keptQty, decimal lineDiscountLeft, decimal lineKeptQty)
    {
        if (lineDiscountLeft <= 0m) return 0m;
        var amount = SalesRules.LineAmount(qty, unitAmount);
        var lost = Math.Min(discountLeft - Discount(Math.Max(0m, keptQty), unitPrice, pack), lineDiscountLeft);
        var least = Math.Ceiling((lineDiscountLeft - SalesRules.LineAmount(Math.Max(0m, lineKeptQty), unitAmount)) * 100m) / 100m;
        return Clamp(Math.Max(lost, least), amount);
    }

    private static decimal Clamp(decimal discount, decimal amount) => Math.Clamp(discount, 0m, Math.Max(0m, Math.Round(amount, 2, MidpointRounding.ToZero)));

    private static decimal Q(decimal v) => decimal.Round(v, SalesPackRules.Decimals, MidpointRounding.AwayFromZero);
    private static decimal Cents(decimal v) => Math.Round(v, 2, MidpointRounding.AwayFromZero);
    private static string Num(decimal v) => v.ToString("0.###", CultureInfo.InvariantCulture);
}
