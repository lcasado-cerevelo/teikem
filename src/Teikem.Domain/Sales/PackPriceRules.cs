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

/// <summary>
/// El precio (y su paquete) que una línea ya tenía acordado: lo que se conserva al volver a guardar un borrador o al confirmar lo pendiente en una adición. Confirmed = se está
/// confirmando algo que ya se vendió así: manda esta copia aunque hoy el mismo precio salga de otro sitio (y no se vuelve a revisar la regla de paquete de hoy).
/// </summary>
public sealed record KeptPrice(decimal UnitPrice, PackPrice? Pack = null, bool PackOnly = false, bool Confirmed = false)
{
    public static KeptPrice Of(SalesOrderLine l) => new(l.UnitPrice, PackPrice.Of(l.PackQty, l.PackPrice), l.PackOnly);
}

/// <summary>
/// Una línea de factura de un renglón con precio por paquete, para repartir una devolución: lo que le queda al cliente (unidades, descuento y neto, ya sin lo acreditado).
/// ExtraPerUnit = el descuento por unidad que no cupo en la línea porque su monto se bajó a mano (cortesía): cuenta en la cuenta del renglón, no en lo que se le acredita a la línea.
/// </summary>
public sealed record PackReturnLine(int Id, decimal UnitAmount, decimal KeptQty, decimal DiscountLeft, decimal NetLeft, decimal ExtraPerUnit = 0m)
{
    /// <summary>El descuento por paquete que le corresponde a lo que queda de la línea en la cuenta del renglón.</summary>
    public decimal AgreedLeft => DiscountLeft + ExtraPerUnit * KeptQty;
}

/// <summary>
/// 2026-12-30 (parte 3 de docs/empaques-y-venta-por-paquete-diseno.md, sección 5) — PRECIO POR PAQUETE de un renglón de oferta: reglas puras del costo, el descuento del
/// renglón, el amarre precio ↔ %, las validaciones y lo que va por partes (factura parcial y devolución). Ejemplo: unidad a $2.00 y 3 por $5.00.
/// <list type="bullet">
/// <item><b>Costo</b>: Cost(q) = paquetes completos × precio del paquete + sueltas × precio por unidad. El renglón es UNO solo (precio por unidad) y el ahorro va como
/// descuento en dinero del renglón completo: Discount(q) = q × precio por unidad − Cost(q), a centavos. Neto = importe − descuento; el IVU es sobre el neto.</item>
/// <item><b>Cantidades con decimales</b> (hasta 3): paquetes = la parte entera de q ÷ N, con las dos a 3 decimales; TODO lo demás (también la fracción) va suelto al precio
/// por unidad. Con paquete de 3, 4.5 = 1 paquete + 1.5 sueltas; con paquete de 0.5, 1.25 = 2 paquetes + 0.25 sueltas. Nada se redondea a un paquete.</item>
/// <item><b>Redondeo</b>: el precio total del paquete se escribe al centavo; el % es solo ayuda y se vuelve a calcular. El descuento del renglón del pedido va a 2 decimales.</item>
/// <item><b>Paquete sin descuento</b> (<see cref="NoSaving"/>): si el paquete no cuesta menos que sus unidades sueltas (comparado al centavo, y a 4 decimales) el descuento es 0
/// con cualquier cantidad: 12 × $0.8334 = $10.0008 y un paquete de $10.00 no rebaja nada, ni en 10 paquetes.</item>
/// <item><b>Por partes</b>: se lleva la cuenta del DESCUENTO ya dado, así lo cobrado menos lo acreditado es siempre el costo de lo que se queda (<see cref="InvoiceDiscount"/>
/// y <see cref="CreditDiscount"/>). El descuento de una línea de factura o de nota va a 4 decimales, como el importe: con precios de 3 y 4 decimales los importes traen fracciones
/// de centavo y a 2 decimales las partes no sumarían el neto del renglón.</item>
/// <item><b>De qué factura se devuelve</b>: el descuento está en la factura que completó cada paquete; <see cref="PlanReturn"/> escoge las líneas de donde el crédito sale exacto.</item>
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

    /// <summary>
    /// ¿El paquete no rebaja nada? Sí cuando su precio llega a lo que cuestan sueltas sus unidades, a centavos o a 4 decimales (lo que dé menos): los que pasó la actualización
    /// (precio × unidades, a 4 decimales) y los que se escriben «a su precio normal», que se guardan al centavo. Las fracciones de centavo no son un descuento.
    /// </summary>
    public static bool NoSaving(decimal unitPrice, PackPrice pack)
    {
        var loose = pack.Qty * unitPrice;
        return pack.Price >= Math.Min(Cents(loose), Four(loose));
    }

    /// <summary>Lo que ahorra cada paquete completo (0 si no rebaja).</summary>
    private static decimal Saving(decimal unitPrice, PackPrice pack) => NoSaving(unitPrice, pack) ? 0m : pack.Qty * unitPrice - pack.Price;

    /// <summary>Lo que cuestan <paramref name="qty"/> unidades: paquetes × precio del paquete + sueltas × precio por unidad (sin paquete, o si no rebaja, todo suelto).</summary>
    public static decimal Cost(decimal qty, decimal unitPrice, PackPrice? pack) => pack is null ? qty * unitPrice : qty * unitPrice - Packs(qty, pack) * Saving(unitPrice, pack);

    /// <summary>El descuento por paquete del renglón completo: q × precio por unidad − Cost(q), a centavos (nunca negativo; 0 si el paquete no rebaja).</summary>
    public static decimal Discount(decimal qty, decimal unitPrice, PackPrice? pack) => pack is null ? 0m : Cents(Packs(qty, pack) * Saving(unitPrice, pack));

    /// <summary>El neto de un renglón: importe (cantidad × precio, a 4 decimales) menos su descuento. Es lo que entra al subtotal, al impuesto y a todo total.</summary>
    public static decimal NetAmount(decimal qty, decimal unitPrice, decimal discount) => SalesRules.LineAmount(qty, unitPrice) - discount;

    /// <summary>El neto de una cantidad con su paquete.</summary>
    public static decimal Net(decimal qty, decimal unitPrice, PackPrice? pack) => NetAmount(qty, unitPrice, Discount(qty, unitPrice, pack));

    // ---------------------------------------------------------------- precio ↔ %

    /// <summary>Lo que costarían sueltas las unidades del paquete, al centavo (el precio «sin descuento»).</summary>
    public static decimal RegularPrice(decimal unitPrice, decimal packQty) => Cents(packQty * unitPrice);

    /// <summary>El % de descuento REAL de un precio de paquete, a 2 decimales (17 % sobre 3 × $1.99 queda en $4.96 y se muestra 16.92). 0 si no rebaja o el precio por unidad es 0.</summary>
    public static decimal PercentOf(decimal unitPrice, PackPrice pack)
    {
        var regular = pack.Qty * unitPrice;
        return regular <= 0m ? 0m : Cents(Saving(unitPrice, pack) / regular * 100m);
    }

    /// <summary>El precio total del paquete que resulta de un %, redondeado al centavo (lo que se guarda).</summary>
    public static decimal PriceFromPercent(decimal unitPrice, decimal packQty, decimal percent) => Cents(packQty * unitPrice * (100m - percent) / 100m);

    // ---------------------------------------------------------------- el renglón de la oferta

    /// <summary>
    /// El paquete de un renglón de oferta como queda, o el error con su campo (packQty, packPrice o packOnly). <paramref name="current"/> = el que tenía (con su precio por unidad
    /// anterior). Lo que no viene no cambia; <paramref name="clear"/> lo quita (y apaga «solo por paquete»). El precio que se escribe se guarda al centavo. Si solo cambia el precio
    /// por unidad y el paquete no llevaba descuento (6 a su precio normal), el del paquete lo sigue.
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
        {
            if (unitPrice == currentUnitPrice) return (new OfferPack(had, only), null);   // el paquete no se toca (tampoco sus fracciones de centavo)
            price = NoSaving(currentUnitPrice, had) ? RegularPrice(unitPrice, had.Qty) : had.Price;
        }
        else return (current, ("packPrice", PackPriceRequired));
        price = Cents(price);
        if (price <= 0m) return (current, ("packPrice", PackPriceInvalid));
        var regular = RegularPrice(unitPrice, qty.Value);
        return price > regular ? (current, ("packPrice", PackPriceTooHigh(price, qty.Value, regular))) : (new OfferPack(new PackPrice(qty.Value, price), only), null);
    }

    // ---------------------------------------------------------------- la línea del pedido

    /// <summary>
    /// El paquete que lleva una línea con el precio <paramref name="unitPrice"/> (y si es «solo por paquete»): el de la oferta si es el precio resuelto hoy y salió de ella; si no es
    /// el resuelto pero es el que la línea ya tenía (borrador que se vuelve a guardar cuando la oferta ya cambió), la copia que ya llevaba. Al CONFIRMAR lo pendiente
    /// (<see cref="KeptPrice.Confirmed"/>) gana siempre la copia: ya se vendió así, aunque hoy ese mismo precio salga de una lista o de la ficha. En cualquier otro caso (precio
    /// escrito a mano, precio de una lista o del producto), ninguno.
    /// </summary>
    public static OfferPack OfferPackFor(decimal unitPrice, ResolvedPrice? resolved, KeptPrice? kept)
    {
        var copy = kept?.UnitPrice == unitPrice ? new OfferPack(kept.Pack, kept.Pack is not null && kept.PackOnly) : null;
        if (copy is not null && kept!.Confirmed) return copy;
        return resolved?.Price == unitPrice ? new OfferPack(resolved.Pack, resolved.Pack is not null && resolved.SellByPack) : copy ?? OfferPack.None;
    }

    /// <summary>Solo el paquete de <see cref="OfferPackFor"/>.</summary>
    public static PackPrice? PackFor(decimal unitPrice, ResolvedPrice? resolved, KeptPrice? kept) => OfferPackFor(unitPrice, resolved, kept).Pack;

    /// <summary>
    /// Las unidades del paquete en cuyos múltiplos va la cantidad de una línea que YA está en la orden (null = suelta): si su copia es «solo por paquete», las de la copia (el
    /// precio que se le cobra es el de esa oferta, aunque ya haya terminado); si no, la regla del precio de hoy.
    /// </summary>
    public static decimal? LineSalePackQty(bool packOnly, decimal? packQty, ResolvedPrice? today) => packOnly && packQty > 0m ? packQty : today?.SalePackQty;

    /// <summary>Pone en la línea la copia del paquete (la oferta puede cambiar o vencer: la orden, su factura y su devolución usan esta) y su descuento.</summary>
    public static void Apply(SalesOrderLine line, PackPrice? pack, bool packOnly = false)
    {
        (line.PackQty, line.PackPrice, line.PackOnly) = (pack?.Qty, pack?.Price, pack is not null && packOnly);
        Recalculate(line);
    }

    /// <summary>El descuento de la línea con su cantidad y su precio de ahora y la copia de su paquete.</summary>
    public static void Recalculate(SalesOrderLine line) => line.DiscountAmount = Discount(line.QtyOrdered, line.UnitPrice, PackPrice.Of(line.PackQty, line.PackPrice));

    // ---------------------------------------------------------------- por partes: factura parcial y devolución

    /// <summary>
    /// El descuento de la parte que se factura ahora (a 4 decimales). <paramref name="billedBefore"/> = unidades del renglón ya facturadas y no acreditadas,
    /// <paramref name="discountBefore"/> = el descuento que les corresponde (el CALCULADO: si a una línea se le bajó el monto a mano, el que tenía), <paramref name="qty"/> = lo que se
    /// factura y <paramref name="remaining"/> = lo que falta por facturar en total (contando esto). Normalmente es Discount(hasta ahora) − lo ya dado, así la parte cuesta
    /// Cost(hasta ahora) − Cost(antes); y nunca se cobra por adelantado más de lo que cuesta el renglón entero. Facturado todo, los netos suman el neto del renglón.
    /// </summary>
    public static decimal InvoiceDiscount(decimal unitPrice, PackPrice? pack, decimal billedBefore, decimal discountBefore, decimal qty, decimal remaining)
    {
        if (pack is null) return 0m;
        var after = billedBefore + qty;
        var all = billedBefore + Math.Max(qty, remaining);
        var due = Math.Max(Discount(after, unitPrice, pack), SalesRules.LineAmount(after, unitPrice) - Net(all, unitPrice, pack));
        return Clamp(due - discountBefore, SalesRules.LineAmount(qty, unitPrice));
    }

    /// <summary>
    /// El descuento que lleva una línea de factura cuando se le cambia el monto unitario a mano: el <paramref name="calculated"/> al generarla, sin pasar del importe (nunca queda
    /// negativa). Siempre desde el calculado: bajar el monto y volverlo a subir deja la línea como estaba.
    /// </summary>
    public static decimal AdjustedDiscount(decimal calculated, decimal qty, decimal unitAmount) => Clamp(calculated, SalesRules.LineAmount(qty, unitAmount));

    /// <summary>
    /// El descuento que se le descuenta al crédito de una devolución (lo devuelto × monto − esto = lo que se acredita), a 4 decimales. <paramref name="agreedLeft"/> = el descuento
    /// del renglón entero que queda sin descontar en otras notas, <paramref name="keptQty"/> = lo que el cliente se queda del renglón después de esta; <paramref name="line"/> = la
    /// línea de FACTURA que se acredita, como está antes de esta. Al quedarse con keptQty solo conserva Discount(keptQty): lo demás se le descuenta. Y nunca se acredita de una línea
    /// de factura más de lo que le queda: al devolverla toda se acredita exactamente lo que se pagó por ella.
    /// </summary>
    public static decimal CreditDiscount(decimal qty, decimal unitPrice, PackPrice? pack, decimal agreedLeft, decimal keptQty, PackReturnLine line)
    {
        var amount = SalesRules.LineAmount(qty, line.UnitAmount);
        var lost = Math.Min(agreedLeft - Discount(Math.Max(0m, keptQty), unitPrice, pack), line.DiscountLeft);
        // más unidades de las que quedan no se recorta aquí: es «acreditar de más» y lo rechaza el tope de la nota
        var least = qty > line.KeptQty ? 0m : amount - line.NetLeft;
        return Clamp(Math.Max(lost, least), amount);
    }

    /// <summary>
    /// De qué líneas de factura salen <paramref name="qty"/> unidades devueltas y en qué orden, para que lo acreditado sea lo que se pagó menos lo que cuesta lo que se queda.
    /// <paramref name="lines"/> en orden de facturación. Lo normal es de la última a la primera (al revés de como se cobró); si así no sale exacto (se anuló y se rehízo una factura de
    /// en medio, o se acreditó otra a mano), primero las que llevan más descuento por unidad y el resto de las que llevan menos. Gap = el descuento de más (o de menos) que le quedaría
    /// al cliente (0 = exacto).
    /// </summary>
    public static (IReadOnlyList<(int Id, decimal Qty)> Takes, decimal Gap) PlanReturn(IReadOnlyList<PackReturnLine> lines, decimal qty, decimal unitPrice, PackPrice? pack)
    {
        var last = lines.Where(l => l.KeptQty > 0m).Reverse().ToList();
        var dense = last.OrderByDescending(l => l.AgreedLeft / l.KeptQty).ToList();
        var orders = new List<IEnumerable<PackReturnLine>> { last };
        for (var k = 0; k < dense.Count; k++) orders.Add(dense.Take(k).Concat(dense.Skip(k).Reverse()));
        (IReadOnlyList<(int, decimal)> Takes, decimal Gap)? best = null;
        foreach (var order in orders)
        {
            var (takes, gap) = Take(lines, order, qty, unitPrice, pack);
            if (best is null || Math.Abs(best.Value.Gap) - Math.Abs(gap) >= 0.01m) best = (takes, gap);   // menos de un centavo no cambia el orden de siempre
            if (Math.Abs(best.Value.Gap) < 0.01m) break;
        }
        return best!.Value;
    }

    /// <summary>Toma la cantidad de las líneas en ese orden, como lo harán las notas una tras otra, y dice cuánto descuento de más (o de menos) le quedaría al cliente.</summary>
    private static (IReadOnlyList<(int Id, decimal Qty)> Takes, decimal Gap) Take(IReadOnlyList<PackReturnLine> lines, IEnumerable<PackReturnLine> order, decimal qty, decimal unitPrice, PackPrice? pack)
    {
        var (agreed, kept) = (lines.Sum(l => l.AgreedLeft), lines.Sum(l => l.KeptQty));
        var takes = new List<(int, decimal)>();
        foreach (var l in order)
        {
            var take = Math.Min(qty, l.KeptQty);
            if (take <= 0m) continue;
            var discount = CreditDiscount(take, unitPrice, pack, agreed, kept - take, l);
            agreed -= discount + l.ExtraPerUnit * take;
            (kept, qty) = (kept - take, qty - take);
            takes.Add((l.Id, take));
        }
        return (takes, agreed - Discount(kept, unitPrice, pack));
    }

    /// <summary>
    /// ¿Se puede acreditar <paramref name="qty"/> unidades de ESA línea de factura (nota a mano) sin que el crédito salga mal? Null = sí. Si hay otra línea del renglón de donde sale
    /// mejor (la que lleva el descuento), el id de esa: hay que acreditarla primero. La devolución más pequeña siempre tiene de dónde salir.
    /// </summary>
    public static int? BetterReturnLine(IReadOnlyList<PackReturnLine> lines, int lineId, decimal qty, decimal unitPrice, PackPrice? pack)
    {
        var mine = lines.First(l => l.Id == lineId);
        if (qty > mine.KeptQty) return null;   // lo rechaza el tope de la nota
        var (_, gap) = Take(lines, new[] { mine }, qty, unitPrice, pack);
        var (takes, best) = PlanReturn(lines, qty, unitPrice, pack);
        return Math.Abs(gap) - Math.Abs(best) < 0.01m ? null : takes.Select(t => (int?)t.Id).FirstOrDefault(id => id != lineId);
    }

    private static decimal Clamp(decimal discount, decimal amount) => Four(Math.Clamp(discount, 0m, Math.Max(0m, amount)));

    private static decimal Q(decimal v) => decimal.Round(v, SalesPackRules.Decimals, MidpointRounding.AwayFromZero);
    private static decimal Four(decimal v) => Math.Round(v, 4, MidpointRounding.AwayFromZero);
    private static decimal Cents(decimal v) => Math.Round(v, 2, MidpointRounding.AwayFromZero);
    private static string Num(decimal v) => v.ToString("0.###", CultureInfo.InvariantCulture);
}
