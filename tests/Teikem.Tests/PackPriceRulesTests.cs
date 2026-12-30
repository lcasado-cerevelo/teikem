using Teikem.Domain.Billing;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Localization;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — parte 3 de docs/empaques-y-venta-por-paquete-diseno.md, reglas puras: el costo con paquete y el descuento del renglón (O1–O4), el amarre precio ↔ % (O5–O7), las
/// validaciones (O8, O16d), la factura parcial y la devolución (O10–O14), la resolución del precio (O16–O16e), el archivo de QuickBooks (O20, O21) y una prueba de propiedad al azar.
/// Lo que toca la base y los servicios está en PackPriceSqlTests. Base del ejemplo: unidad $2.00, paquete de 3 por $5.00.
/// </summary>
public sealed class PackPriceRulesTests
{
    private static readonly PackPrice Three = new(3m, 5m);

    // ---------------------------------------------------------------- la cuenta

    [Theory]
    [InlineData(1, 2, 0)]
    [InlineData(2, 4, 0)]
    [InlineData(3, 5, 1)]
    [InlineData(6, 10, 2)]
    [InlineData(7, 12, 2)]
    [InlineData(300, 500, 100)]   // O2: 300 × $1.6667 daría $500.01
    [InlineData(5, 9, 1)]         // O13: cerrada en 5
    [InlineData(9, 15, 3)]        // O14: de 7 a 9
    public void O1_O2_O13_O14_cost_and_discount(double qty, double net, double discount)
    {
        var q = (decimal)qty;
        Assert.Equal(((decimal)net, (decimal)discount, (decimal)net), (PackPriceRules.Cost(q, 2m, Three), PackPriceRules.Discount(q, 2m, Three), PackPriceRules.Net(q, 2m, Three)));
    }

    [Fact]
    public void O4_without_a_pack_there_is_no_discount()
    {
        foreach (var q in new[] { 1m, 3m, 7m, 300m, 2.5m }) Assert.Equal((q * 2m, 0m), (PackPriceRules.Cost(q, 2m, null), PackPriceRules.Discount(q, 2m, null)));
        Assert.Null(PackPrice.Of(null, 5m));
        Assert.Null(PackPrice.Of(3m, null));
    }

    [Theory]   // cantidades con decimales: solo cuentan los paquetes completos; lo demás (también la fracción) va suelto
    [InlineData(4.5, 3, 5, 8)]
    [InlineData(2.999, 3, 5, 5.998)]
    [InlineData(3.001, 3, 5, 5.002)]
    [InlineData(1.25, 0.5, 0.9, 2.3)]
    [InlineData(5, 2.5, 4, 8)]
    public void Fractional_quantities_only_count_complete_packs(double qty, double n, double price, double cost)
        => Assert.Equal((decimal)cost, PackPriceRules.Cost((decimal)qty, 2m, new PackPrice((decimal)n, (decimal)price)));

    // ---------------------------------------------------------------- precio ↔ %

    [Fact]
    public void O5_O6_O7_the_pack_price_and_its_percent()
    {
        Assert.Equal(16.67m, PackPriceRules.PercentOf(2m, Three));                     // O5
        Assert.Equal(5.10m, PackPriceRules.PriceFromPercent(2m, 3m, 15m));             // O6
        Assert.Equal(15m, PackPriceRules.PercentOf(2m, new PackPrice(3m, 5.10m)));
        var price = PackPriceRules.PriceFromPercent(1.99m, 3m, 17m);                   // O7: 4.9551 → 4.96
        Assert.Equal((4.96m, 16.92m), (price, PackPriceRules.PercentOf(1.99m, new PackPrice(3m, price))));
        Assert.Equal(0m, PackPriceRules.PercentOf(0m, Three));
        Assert.Equal(6m, PackPriceRules.RegularPrice(2m, 3m));
    }

    // ---------------------------------------------------------------- el renglón de la oferta

    private static (OfferPack Value, (string Field, string Message)? Error) Final(OfferPack? current = null, decimal was = 2m, decimal unit = 2m, decimal? qty = null, decimal? price = null,
        bool? only = null, bool clear = false, bool kit = false)
        => PackPriceRules.FinalPack(current ?? OfferPack.None, was, unit, qty, price, only, clear, kit, "MED-1");

    [Fact]
    public void O8_O16d_what_is_not_valid_says_which_field()
    {
        void Bad(string field, string message, (OfferPack, (string Field, string Message)? Error) r) => Assert.Equal((field, message), r.Error!.Value);
        Bad("packPrice", "El precio del paquete ($6.01) no puede ser mayor que el de sus 3 unidades sueltas ($6.00).", Final(qty: 3m, price: 6.01m));
        foreach (var q in new[] { 0m, -3m, 1.2345m }) Bad("packQty", PackPriceRules.PackQtyInvalid, Final(qty: q, price: 5m));
        Bad("packOnly", PackPriceRules.PackOnlyNeedsPack, Final(only: true));
        Bad("packOnly", PackPriceRules.PackOnlyNeedsPack, Final(new OfferPack(Three, true), only: true, clear: true));
        Bad("packQty", PackPriceRules.PackQtyRequired, Final(price: 5m));
        Bad("packPrice", PackPriceRules.PackPriceRequired, Final(qty: 3m));
        Bad("packPrice", PackPriceRules.PackPriceRequired, Final(new OfferPack(Three, false), qty: 6m));   // cambió la cantidad: el precio de antes no vale
        foreach (var p in new[] { 0m, -1m, 0.004m }) Bad("packPrice", PackPriceRules.PackPriceInvalid, Final(qty: 3m, price: p));
        Bad("packPrice", "El precio del paquete ($5.00) no puede ser mayor que el de sus 3 unidades sueltas ($4.50).", Final(new OfferPack(Three, false), unit: 1.50m));   // bajó el precio por unidad
        const string kit = "El kit MED-1 no lleva precio por paquete: en una oferta un kit se vende solo por unidad.";   // O16d
        Bad("packQty", kit, Final(qty: 3m, price: 5m, kit: true));
        Bad("packQty", kit, Final(only: true, kit: true));
    }

    [Fact]
    public void The_pack_of_an_offer_line_as_it_stays()
    {
        void Is(decimal? qty, decimal? price, bool only, (OfferPack Value, (string, string)? Error) r)
        {
            Assert.Null(r.Error);
            Assert.Equal((qty, price, only), (r.Value.Pack?.Qty, r.Value.Pack?.Price, r.Value.PackOnly));
        }
        var loose = new OfferPack(Three, false);
        Is(null, null, false, Final());                                              // suelto
        Is(3m, 5m, false, Final(qty: 3m, price: 5m));                                // suelto o por paquete
        Is(3m, 6m, true, Final(qty: 3m, price: 6m, only: true));                     // solo por paquete, sin descuento
        Is(3m, 4.96m, false, Final(unit: 1.99m, qty: 3m, price: 4.9551m));           // al centavo
        Is(3m, 5m, true, Final(loose, only: true));                                  // lo que no viene no cambia
        Is(3m, 4m, false, Final(loose, price: 4m));
        Is(3m, 5m, false, Final(loose, unit: 2.50m));                                // con descuento, el precio del paquete se queda
        Is(null, null, false, Final(new OfferPack(Three, true), clear: true));
        Is(6m, 9m, false, Final(new OfferPack(Three, true), clear: true, qty: 6m, price: 9m));
        Is(6m, 9m, true, Final(new OfferPack(new PackPrice(6m, 12m), true), unit: 1.50m));   // sin descuento (los que pasó la actualización): sigue al precio por unidad
        Is(6m, 9m, true, Final(new OfferPack(new PackPrice(6m, 12m), true), unit: 1.50m, kit: true));
        Is(3m, 6m, false, Final(unit: 1.9999m, qty: 3m, price: 6m));                 // 5.9997 al centavo
    }

    // ---------------------------------------------------------------- resolución del precio

    private static readonly DateOnly Day = new(2026, 12, 30);
    private const int Product = 10, Client = 100;

    private static PriceListView List(decimal price, decimal? pack = null, bool client = false)
        => new(client ? 2 : 1, "Lista", true, !client, new DateOnly(2026, 12, 1), null, client ? new[] { Client } : Array.Empty<int>(), new[] { new PriceListItemView(Product, price, null, pack) });

    private static OfferView Offer(decimal price, PackPrice? pack = null, bool only = false, int id = 9)
        => new(id, "Oferta " + id, true, true, true, new DateOnly(2026, 12, 1), null, Array.Empty<int>(), new[] { new OfferItemView(Product, price, null, pack, only) });

    private static ResolvedPrice Resolve(PriceListView[] lists, OfferView[] offers, bool own = false) => OfferRules.Resolve(Product, Client, Day, lists, offers, 9m, null, new PricePolicies(own, false), 12m);

    [Fact]
    public void O3_an_offer_sold_by_pack_only_takes_multiples()
    {
        var r = Resolve(Array.Empty<PriceListView>(), new[] { Offer(2m, Three, only: true) });
        Assert.Equal((true, 3m, Three), (r.SellByPack, r.SalePackQty, r.Pack));
        Assert.Equal("La cantidad de MED-1 debe ser múltiplo de 3 (paquete de 3 unidades). Por ejemplo: 3, 6, 9.", SalesPackRules.ValidateMultiple(7m, r.SellByPack, r.SalePackQty, "MED-1"));
        Assert.Null(SalesPackRules.ValidateMultiple(6m, r.SellByPack, r.SalePackQty, "MED-1"));
        // suelto o por paquete: cualquier cantidad
        Assert.False(Resolve(Array.Empty<PriceListView>(), new[] { Offer(2m, Three) }).SellByPack);
    }

    [Fact]
    public void O16b_O16c_O16e_the_unit_price_decides_and_the_winner_brings_its_way_of_selling()
    {
        // O16b: $2.00 con 3 por $5.00 ($1.67 la unidad) pierde contra $1.90, y la oferta no interviene
        var r = Resolve(new[] { List(1.90m, client: true) }, new[] { Offer(2m, Three, only: true) });
        Assert.Equal((1.90m, PriceSources.ClientList, null, null), (r.Price, r.Source, r.Pack, r.SalePackQty));
        // O16c: la lista exige paquete de 6; gana una oferta que vende suelto
        r = Resolve(new[] { List(2m, 6m) }, new[] { Offer(1.80m) });
        Assert.Equal((1.80m, PriceSources.Offer, false, null), (r.Price, r.Source, r.SellByPack, r.Pack));
        // O16e: precio propio, con una oferta de paquete más barata
        r = Resolve(new[] { List(2.50m, client: true) }, new[] { Offer(2m, Three) }, own: true);
        Assert.Equal((2.50m, PriceSources.ClientList, null), (r.Price, r.Source, r.Pack));
        // dos ofertas (5.5.3): gana la de menor precio por UNIDAD, aunque la otra tenga un paquete mejor
        r = Resolve(Array.Empty<PriceListView>(), new[] { Offer(2m, new PackPrice(3m, 3m)), Offer(1.95m, id: 8) });
        Assert.Equal((1.95m, 8, null, PriceNoticeCodes.TwoOffers), (r.Price, r.OfferId, r.Pack, Assert.Single(r.Notices!).Code));
    }

    [Fact]
    public void O15_O16_the_pack_of_an_order_line()
    {
        var offer = Resolve(Array.Empty<PriceListView>(), new[] { Offer(2m, Three) });
        Assert.Equal(Three, PackPriceRules.PackFor(2m, offer, null));
        Assert.Null(PackPriceRules.PackFor(1.80m, offer, null));                                               // O16: escrito a mano
        Assert.Null(PackPriceRules.PackFor(2m, Resolve(new[] { List(2m, client: true) }, new[] { Offer(2m, Three) }), new KeptPrice(2m, Three)));   // el mismo precio, pero de la lista
        var changed = Resolve(Array.Empty<PriceListView>(), new[] { Offer(2.20m, new PackPrice(3m, 6m)) });
        Assert.Equal(Three, PackPriceRules.PackFor(2m, changed, new KeptPrice(2m, Three)));                     // O15: la oferta cambió y la línea conserva lo suyo
        Assert.Null(PackPriceRules.PackFor(1.80m, changed, new KeptPrice(2m, Three)));
        // al CONFIRMAR lo pendiente gana la copia aunque hoy los mismos $2.00 salgan de la lista; y una línea que no llevaba paquete tampoco lo gana ahora
        var list = Resolve(new[] { List(2m) }, Array.Empty<OfferView>());
        Assert.Equal(new OfferPack(Three, true), PackPriceRules.OfferPackFor(2m, list, new KeptPrice(2m, Three, true, Confirmed: true)));
        Assert.Null(PackPriceRules.PackFor(2m, offer, new KeptPrice(2m, Confirmed: true)));
        // la copia «solo por paquete» manda en los múltiplos de la línea; sin ella, el precio de hoy
        Assert.Equal((3m, 6m, null), (PackPriceRules.LineSalePackQty(true, 3m, list), PackPriceRules.LineSalePackQty(false, 3m, Resolve(new[] { List(2m, 6m) }, Array.Empty<OfferView>())),
            PackPriceRules.LineSalePackQty(false, 3m, list)));

        var line = new SalesOrderLine { QtyOrdered = 7m, UnitPrice = 2m };
        PackPriceRules.Apply(line, Three);
        Assert.Equal((2m, 3m, 5m), (line.DiscountAmount, line.PackQty!.Value, line.PackPrice!.Value));
        line.QtyOrdered = 9m;                                                                                  // O14
        PackPriceRules.Recalculate(line);
        Assert.Equal(3m, line.DiscountAmount);
        PackPriceRules.Apply(line, null);
        Assert.Equal((0m, null, null), (line.DiscountAmount, line.PackQty, line.PackPrice));
        Assert.Equal(1m, SalesPendingConfirmRules.PendingAmount(1m, 2m, 2m, Three));                            // la tercera completa el paquete: $5.00 − $4.00
        Assert.Equal(2m, SalesPendingConfirmRules.PendingAmount(1m, 2m));
    }

    // ---------------------------------------------------------------- por partes

    /// <summary>Un renglón de la orden con sus líneas de factura y lo acreditado de cada una: lo mismo que lleva la base, con las mismas llamadas que hacen los servicios.</summary>
    private sealed class Ledger(decimal total, decimal unit, PackPrice? pack)
    {
        private readonly List<(PackReturnLine Line, decimal Qty, decimal Net)> _lines = new();
        private int _next;
        public decimal Invoiced => _lines.Sum(l => l.Qty);
        public decimal Kept => _lines.Sum(l => l.Line.KeptQty);
        public decimal Charged => _lines.Sum(l => l.Net);
        public decimal Credited { get; private set; }
        public IReadOnlyList<PackReturnLine> Lines => _lines.Select(l => l.Line).ToList();

        public decimal Invoice(decimal qty)
        {
            var d = PackPriceRules.InvoiceDiscount(unit, pack, Kept, Lines.Sum(l => l.AgreedLeft), qty, total - Invoiced);
            var net = BillingRules.LineNet(qty, unit, d);
            _lines.Add((new PackReturnLine(++_next, unit, qty, d, net), qty, net));
            return net;
        }

        /// <summary>Anula una factura sin nada acreditado: sus unidades se pueden volver a facturar.</summary>
        public void Void(int index) { if (_lines[index].Line.KeptQty == _lines[index].Qty) _lines.RemoveAt(index); }

        /// <summary>La nota de una línea, con el tope del servicio: nunca más de lo que queda de la línea (sin centavo de tolerancia) ni negativa.</summary>
        public decimal Credit(int id, decimal qty)
        {
            var at = _lines.FindIndex(l => l.Line.Id == id);
            var (line, billed, was) = _lines[at];
            var d = PackPriceRules.CreditDiscount(qty, unit, pack, Lines.Sum(l => l.AgreedLeft), Kept - qty, line);
            var net = CreditNoteRules.LineSubtotal(qty, unit, d);
            Assert.True(net >= 0m, "un crédito nunca es negativo");
            Assert.True(net <= CreditNoteRules.Creditable(line.NetLeft, 0m), "ninguna devolución se bloquea por «acreditar más de lo facturado»");
            _lines[at] = (line with { KeptQty = line.KeptQty - qty, DiscountLeft = line.DiscountLeft - d, NetLeft = line.NetLeft - net }, billed, was);
            Credited += net;
            return net;
        }

        /// <summary>Como SalesReturnService.CreditAsync: las líneas y el orden los da PlanReturn.</summary>
        public decimal Return(decimal qty) => PackPriceRules.PlanReturn(Lines, qty, unit, pack).Takes.Sum(t => Credit(t.Id, t.Qty));
    }

    [Fact]
    public void O10_O11_O12_partial_invoices_and_returns_add_up()
    {
        var l = new Ledger(7m, 2m, Three);
        Assert.Equal((7m, 5m), (l.Invoice(4m), l.Invoice(3m)));   // O10
        Assert.Equal((2m, 1m), (l.Return(1m), l.Return(1m)));     // O11
        Assert.Equal(PackPriceRules.Cost(5m, 2m, Three), l.Charged - l.Credited);
        Assert.Equal(9m, l.Return(5m));                           // O12
        Assert.Equal(l.Charged, l.Credited);
        Assert.Equal(12m, new Ledger(7m, 2m, Three).Invoice(7m));
    }

    [Fact]
    public void Completing_the_pack_for_less_never_gives_a_negative_line()
    {
        // 12 por $21.60 (10 %): 11 sueltas ($22.00) cuestan más que el paquete. La primera factura no pasa de lo que cuesta el renglón entero
        var dozen = new PackPrice(12m, 21.60m);
        var l = new Ledger(12m, 2m, dozen);
        Assert.Equal((21.60m, 0m), (l.Invoice(11m), l.Invoice(1m)));
        // quedarse con 11 habría costado $22.00: la primera devolución no acredita; la segunda recupera la diferencia (10 = $20.00)
        Assert.Equal((0m, 1.60m), (l.Return(1m), l.Return(1m)));
        Assert.Equal(20m, l.Return(10m));
        // cerrada con faltante en 11: su precio de siempre
        Assert.Equal(22m, new Ledger(11m, 2m, dozen).Invoice(11m));
    }

    [Fact]
    public void Property_any_sequence_of_partial_invoices_and_returns_leaves_exactly_the_cost_of_what_is_kept()
    {
        var rnd = new Random(20261230);
        for (var round = 0; round < 4000; round++)
        {
            var unit = (round % 3) switch { 0 => rnd.Next(1, 2000) / 100m, 1 => rnd.Next(1, 20000) / 1000m, _ => rnd.Next(1, 200000) / 10000m };   // precios de 2, 3 y 4 decimales
            var scale = rnd.Next(4) == 0 ? 0.5m : 1m;                                     // a veces cantidades y paquetes con medias unidades
            // con precios de centavos y cantidades enteras, exacto; con fracciones de centavo el descuento del RENGLÓN va al centavo (hasta medio en cada cuenta)
            var cent = scale == 1m && round % 3 == 0 ? 0m : 0.011m;
            var n = rnd.Next(1, 13) * scale;
            var regular = PackPriceRules.RegularPrice(unit, n);
            var price = Math.Max(0.01m, Math.Round(regular * rnd.Next(1, 101) / 100m, 2));
            var pack = price > regular || rnd.Next(10) == 0 ? null : new PackPrice(n, price);
            var total = rnd.Next(1, 60) * scale;
            // si llevar uno más nunca abarata la cuenta, el saldo es el costo EXACTO en cada paso; si no (completar el paquete cuesta menos que llevarlo incompleto), un paso
            // no puede ser negativo y el saldo es exacto al facturarlo todo y al devolverlo todo
            var steps = Enumerable.Range(0, (int)(total / scale) + 1).Select(i => PackPriceRules.Net(i * scale, unit, pack)).ToList();
            var monotone = steps.Zip(steps.Skip(1)).All(p => p.Second >= p.First);
            var l = new Ledger(total, unit, pack);
            for (var i = 0; i < 40; i++)
            {
                var left = total - l.Invoiced;
                if (left > 0m && rnd.Next(2) == 0) Assert.True(l.Invoice(rnd.Next(1, (int)(left / scale) + 1) * scale) >= 0m, "una factura nunca es negativa");
                else if (l.Kept > 0m) l.Return(rnd.Next(1, (int)(l.Kept / scale) + 1) * scale);
                var balance = l.Charged - l.Credited;
                var cost = PackPriceRules.Net(l.Kept, unit, pack);
                if (monotone) Assert.InRange(balance - cost, -cent, cent);
                Assert.InRange(balance, -Tiny, l.Kept * unit + Tiny);   // siempre: ni negativo ni más que a precio suelto
                if (l.Kept == 0m) Assert.InRange(balance, -Tiny, Tiny);
            }
            var whole = new Ledger(total, unit, pack);
            while (whole.Invoiced < total) whole.Invoice(rnd.Next(1, (int)((total - whole.Invoiced) / scale) + 1) * scale);
            Assert.InRange(whole.Charged - PackPriceRules.Net(total, unit, pack), -Tiny, Tiny);   // las facturas suman el neto del renglón
            whole.Return(total);
            Assert.InRange(whole.Charged - whole.Credited, -Tiny, Tiny);
        }
    }

    /// <summary>Cada importe va a 4 decimales: con medias unidades y precios de 4 decimales una suma de hasta ~100 documentos puede diferir en esto (muy por debajo de un centavo).</summary>
    private const decimal Tiny = 0.003m;

    [Fact]
    public void Property_after_voiding_an_invoice_in_the_middle_every_return_is_still_exact()
    {
        var rnd = new Random(1230);
        for (var round = 0; round < 3000; round++)
        {
            var n = rnd.Next(2, 7);
            var unit = rnd.Next(10, 500) / 100m;
            var pack = new PackPrice(n, Math.Max(unit * (n - 1), Math.Round(unit * n * rnd.Next(50, 101) / 100m, 2)));   // llevar uno más nunca abarata la cuenta
            var total = rnd.Next(2, 40);
            var l = new Ledger(total, unit, pack);
            for (var i = 0; i < 30; i++)
            {
                var left = total - l.Invoiced;
                if (left > 0m && rnd.Next(2) == 0) l.Invoice(rnd.Next(1, (int)left + 1));
                else if (l.Kept > 0m && l.Credited == 0m && rnd.Next(2) == 0) { l.Void(rnd.Next(l.Lines.Count)); continue; }   // el saldo se vuelve a cuadrar al facturar lo que se anuló
                else if (l.Kept > 0m && left == 0m) l.Return(rnd.Next(1, (int)l.Kept + 1));
                if (total == l.Invoiced) Assert.Equal(PackPriceRules.Net(l.Kept, unit, pack), l.Charged - l.Credited);
            }
        }
    }

    [Fact]
    public void Prices_with_three_and_four_decimals_add_up_and_no_return_is_blocked()
    {
        // $1.125 y 50 por $53.44: 48 cuestan ya el renglón entero, las 2 últimas nada, y devolver una (se queda con 49 sueltas, $55.13) no acredita
        var l = new Ledger(50m, 1.125m, new PackPrice(50m, 53.44m));
        Assert.Equal((53.44m, 0m, 0m), (l.Invoice(48m), l.Invoice(2m), l.Return(1m)));
        Assert.Equal(53.44m, l.Return(49m));
        // $0.0875 y 100 por $7.88: las facturas de 91 y 9 suman exactamente $7.88
        l = new Ledger(100m, 0.0875m, new PackPrice(100m, 7.88m));
        Assert.Equal((7.88m, 0m), (l.Invoice(91m), l.Invoice(9m)));
        l = new Ledger(100m, 0.0875m, new PackPrice(100m, 7.88m));
        Assert.Equal(7.88m, Enumerable.Range(0, 10).Sum(_ => l.Invoice(10m)));
    }

    [Fact]
    public void A_pack_that_does_not_save_never_gives_a_discount()
    {
        // 12 × $0.8334 = $10.0008: lo que pasó la actualización y lo que se escribe a mano al centavo ($10.00) son «a su precio normal»
        foreach (var price in new[] { 10.0008m, 10.00m })
            foreach (var q in new[] { 12m, 120m, 12_000m, 1_200_000m })
            {
                var pack = new PackPrice(12m, price);
                Assert.Equal((0m, q * 0.8334m, 0m, 0m), (PackPriceRules.Discount(q, 0.8334m, pack), PackPriceRules.Cost(q, 0.8334m, pack), PackPriceRules.PercentOf(0.8334m, pack),
                    PackPriceRules.InvoiceDiscount(0.8334m, pack, 0m, 0m, q - 1m, q)));
            }
        Assert.Equal(0.10m, PackPriceRules.Discount(108m, 0.8334m, new PackPrice(12m, 9.99m)));   // $9.99 sí rebaja (9 paquetes × $0.0108 = $0.0972 → $0.10)
        // hacia arriba (6 × $1.9999 = $11.9994, que al centavo es $12.00) y con más de 4 decimales (2.5 × $0.3333 = $0.83325)
        Assert.Equal((0m, 0m), (PackPriceRules.Discount(6_000m, 1.9999m, new PackPrice(6m, 11.9994m)), PackPriceRules.Discount(6_000m, 1.9999m, new PackPrice(6m, 12m))));
        Assert.Equal((0m, 0m), (PackPriceRules.Discount(25_000m, 0.3333m, new PackPrice(2.5m, 0.8333m)), PackPriceRules.Discount(25_000m, 0.3333m, new PackPrice(2.5m, 0.83m))));
        // y al cambiarle el precio por unidad, el del paquete lo sigue; sin tocarlo se queda como está
        var migrated = new OfferPack(new PackPrice(12m, 10.0008m), true);
        Assert.Equal(new OfferPack(new PackPrice(12m, 10.80m), true), Final(migrated, was: 0.8334m, unit: 0.90m).Value);
        Assert.Equal(new OfferPack(new PackPrice(12m, 10.0008m), false), Final(migrated, was: 0.8334m, unit: 0.8334m, only: false).Value);
    }

    [Fact]
    public void A_manual_amount_never_loses_the_calculated_discount()
    {
        Assert.Equal((0.80m, 1m, 0m), (PackPriceRules.AdjustedDiscount(1m, 4m, 0.20m), PackPriceRules.AdjustedDiscount(1m, 4m, 2m), PackPriceRules.AdjustedDiscount(1m, 4m, 0m)));
        // las 4 de cortesía llevaban $1.00: las 3 siguientes cuestan $5.00, y devolver de ellas sigue la cuenta de siempre
        Assert.Equal(1m, PackPriceRules.InvoiceDiscount(2m, Three, 4m, 1m, 3m, 3m));
        var lines = new[] { new PackReturnLine(1, 0m, 4m, 0m, 0m, 0.25m), new PackReturnLine(2, 2m, 3m, 1m, 5m) };
        Assert.Equal(0m, PackPriceRules.CreditDiscount(1m, 2m, Three, lines.Sum(x => x.AgreedLeft), 6m, lines[1]));   // de 7 a 6: $2.00
        Assert.Equal(1m, PackPriceRules.CreditDiscount(1m, 2m, Three, 2m, 5m, lines[1] with { KeptQty = 2m, NetLeft = 3m }));   // de 6 a 5: $1.00
    }

    [Fact]
    public void The_return_comes_from_the_invoice_that_has_the_discount()
    {
        // 2 a $4.00 y la tercera a $1.00: devolver una son $1.00 y sale de la segunda factura; en la primera serían $2.00
        var lines = new[] { new PackReturnLine(1, 2m, 2m, 0m, 4m), new PackReturnLine(2, 2m, 1m, 1m, 1m) };
        Assert.Equal((2, 1m), Assert.Single(PackPriceRules.PlanReturn(lines, 1m, 2m, Three).Takes));
        Assert.Equal(2, PackPriceRules.BetterReturnLine(lines, 1, 1m, 2m, Three));
        Assert.Null(PackPriceRules.BetterReturnLine(lines, 2, 1m, 2m, Three));
        Assert.Null(PackPriceRules.BetterReturnLine(new[] { lines[0], lines[1] with { KeptQty = 0m, DiscountLeft = 0m, NetLeft = 0m } }, 1, 1m, 2m, Three));   // acreditada esa, ya se puede
        // el descuento está en la PRIMERA (se anuló y se rehízo la otra): también se encuentra
        lines = new[] { new PackReturnLine(1, 2m, 1m, 1m, 1m), new PackReturnLine(2, 2m, 2m, 0m, 4m) };
        Assert.Equal((1, 1m), Assert.Single(PackPriceRules.PlanReturn(lines, 1m, 2m, Three).Takes));
        Assert.Equal(1, PackPriceRules.BetterReturnLine(lines, 2, 1m, 2m, Three));
    }

    [Fact]
    public void O9_the_tax_of_the_parts_follows_the_net_and_adds_up_to_the_line()
    {
        // 7 × $2.00 − $2.00 = $12.00 al 11.5 % = $1.38; factura de 4 ($7.00) y de 3 ($5.00)
        var first = BillingRules.TaxPortionByNet(1.38m, 12m, 7m, 4m, 7m, 0m);
        Assert.Equal((0.81m, 0.57m), (first, BillingRules.TaxPortionByNet(1.38m, 12m, 5m, 3m, 3m, first)));
        Assert.Equal(1.38m, SalesChangeRules.ManualTax(7m, 2m, 11.5m, 2m));
        Assert.Equal(1.61m, SalesChangeRules.ManualTax(7m, 2m, 11.5m));
    }

    // ---------------------------------------------------------------- QuickBooks

    private static string R(params string[] cells) => string.Join('\t', cells) + "\r\n";
    private static readonly string Headers =
        R("!TRNS", "TRNSID", "TRNSTYPE", "DATE", "ACCNT", "NAME", "AMOUNT", "DOCNUM", "MEMO", "CLEAR", "TOPRINT", "NAMEISTAXABLE", "DUEDATE", "TERMS")
        + R("!SPL", "SPLID", "TRNSTYPE", "DATE", "ACCNT", "NAME", "AMOUNT", "DOCNUM", "MEMO", "CLEAR", "QNTY", "PRICE", "INVITEM", "TAXABLE", "EXTRA") + R("!ENDTRNS");

    private static string Iif(QuickBooksAccounts acc, decimal discount, decimal tax, bool newItem = false)
        => QuickBooksIifWriter.Write(acc, Array.Empty<QuickBooksItem>(), Array.Empty<QuickBooksCustomer>(), new[]
        {
            new QuickBooksInvoice("FAC-00001", new DateOnly(2026, 12, 30), null, "Farmacia Central", null, "OV-00012",
                new[] { new QuickBooksInvoiceLine("MED-1", "Guantes", 7m, 2m, true, null, discount), new QuickBooksInvoiceLine("MED-2", "Gasa", 1m, 3m, true) }, tax),
        }, newItem);

    [Fact]
    public void O20_the_discount_goes_right_after_its_product_and_the_total_is_the_one_of_the_invoice()
    {
        var expected = Headers
            + R("TRNS", "", "INVOICE", "12/30/2026", "Accounts Receivable", "Farmacia Central", "16.73", "FAC-00001", "OV-00012", "N", "N", "Y", "", "")
            + R("SPL", "", "INVOICE", "12/30/2026", "Sales", "", "-14.00", "FAC-00001", "Guantes", "N", "-7", "2.00", "MED-1", "Y", "")
            + R("SPL", "", "INVOICE", "12/30/2026", "Sales", "", "2.00", "FAC-00001", "Guantes", "N", "", "-2.00", "Discount", "Y", "")
            + R("SPL", "", "INVOICE", "12/30/2026", "Sales", "", "-3.00", "FAC-00001", "Gasa", "N", "-1", "3.00", "MED-2", "Y", "")
            + R("SPL", "", "INVOICE", "12/30/2026", "Sales Tax Payable", "", "-1.73", "FAC-00001", "IVU", "N", "", "", "IVU", "N", "AUTOSTAX")
            + R("ENDTRNS");
        Assert.Equal(expected, Iif(QuickBooksAccounts.Defaults, 2m, 1.73m));

        // ítem y cuenta propios, y el ítem nuevo (tipo DISC) en el bloque de ítems
        var acc = QuickBooksAccounts.Defaults with { DiscountItem = "Dto. paquete", DiscountAccount = "Descuentos:Ventas" };
        var file = Iif(acc, 2m, 1.73m, newItem: true);
        Assert.StartsWith(R("!INVITEM", "NAME", "INVITEMTYPE", "DESC", "PURCHASEDESC", "ACCNT", "ASSETACCNT", "COGSACCNT", "PRICE", "COST", "TAXABLE")
            + R("INVITEM", "Dto. paquete", "DISC", "Dto. paquete", "", "Descuentos:Ventas", "", "", "", "", "Y") + Headers, file);
        Assert.Contains(R("SPL", "", "INVOICE", "12/30/2026", "Descuentos:Ventas", "", "2.00", "FAC-00001", "Guantes", "N", "", "-2.00", "Dto. paquete", "Y", ""), file);
    }

    [Fact]
    public void O20_a_discount_with_fractions_of_a_cent_keeps_the_file_balanced()
    {
        static decimal[] Amounts(decimal qty, decimal unit, decimal discount) => QuickBooksIifWriter.Detail(new QuickBooksInvoice("F", Day, null, "C", null, null,
            new[] { new QuickBooksInvoiceLine("MED-1", "Guantes", qty, unit, false, null, discount) }, 0m)).Select(r => r.Amount).ToArray();
        Assert.Equal(new[] { 7.96m, -0.08m }, Amounts(91m, 0.0875m, 0.0825m));
        Assert.Equal(new[] { 0.79m, -0.79m }, Amounts(9m, 0.0875m, 0.7875m));
        Assert.Equal(new[] { 0.13m, -0.13m }, Amounts(1m, 0.125m, 0.125m));
        Assert.Equal(new[] { 14m }, Amounts(7m, 2m, 0.004m));   // no llega a un centavo: sin renglón de descuento
    }

    [Fact]
    public void O21_an_invoice_without_a_discount_is_byte_by_byte_what_it_was()
    {
        // el archivo de antes de la parte 3, escrito a mano celda por celda (los de QuickBooksIifWriterTests, que tampoco cambiaron, cubren clientes, ítems, kits e IVU por componente)
        var golden = Headers
            + R("TRNS", "", "INVOICE", "12/30/2026", "Accounts Receivable", "Farmacia Central", "18.96", "FAC-00001", "OV-00012", "N", "N", "Y", "", "")
            + R("SPL", "", "INVOICE", "12/30/2026", "Sales", "", "-14.00", "FAC-00001", "Guantes", "N", "-7", "2.00", "MED-1", "Y", "")
            + R("SPL", "", "INVOICE", "12/30/2026", "Sales", "", "-3.00", "FAC-00001", "Gasa", "N", "-1", "3.00", "MED-2", "Y", "")
            + R("SPL", "", "INVOICE", "12/30/2026", "Sales Tax Payable", "", "-1.96", "FAC-00001", "IVU", "N", "", "", "IVU", "N", "AUTOSTAX")
            + R("ENDTRNS");
        foreach (var acc in new[] { QuickBooksAccounts.Defaults, QuickBooksAccounts.Defaults with { DiscountItem = "Otro", DiscountAccount = "Otra" } })
            Assert.Equal(QuickBooksIifWriter.Encode(golden), QuickBooksIifWriter.Encode(Iif(acc, 0m, 1.96m)));
    }

    // ---------------------------------------------------------------- lo demás

    [Fact]
    public void The_snapshot_fingerprint_and_the_order_check_know_the_discount_and_ignore_it_when_there_is_none()
    {
        SalesChangeSnapshotLine L(decimal discount) => new(1, 1, Product, "MED-1", "Guantes", 7m, 7m, 0m, 0m, 0m, 0m, 2m, 2m, "OFFER", 0m, 0m, null, null, null, false, false, discount);
        SalesChangeSnapshot S(decimal discount) => SalesChangeSnapshot.Create(new[] { L(discount) }, new SalesChangeSnapshotTerms(null, null, null, null, null, false, null), 14m - discount, 0m, 0m, 0m);
        string Print(decimal discount) => SalesChangeSnapshot.Fingerprint("REQUESTED", S(discount), Array.Empty<(int, string, int?)>());
        Assert.NotEqual(Print(0m), Print(2m));
        var changed = Assert.Single(SalesChangeSnapshot.Diff(S(2m), S(0m)).Changed);
        Assert.Contains(changed.Fields, f => f is { Field: "discountAmount", Before: "2", After: "0" });
        // una foto guardada antes de la parte 3 (sin los campos) se lee con descuento 0
        var old = System.Text.RegularExpressions.Regex.Replace(S(0m).ToJson(), ",\"discountAmount\":0,\"packQty\":null,\"packPrice\":null", string.Empty);
        Assert.DoesNotContain("discountAmount", old);
        Assert.Equal((0m, null), SalesChangeSnapshot.FromJson(old)!.Lines[0] is var l ? (l.DiscountAmount, l.PackQty) : default);

        InvariantOrder O(decimal subtotal) => new(subtotal, 0m, new[] { new InvariantLine(1, 1, 7m, 7m, 0m, 0m, 0m, 0m, false, 2m, DiscountAmount: 2m) });
        Assert.Empty(SalesLineInvariants.HeaderViolations(O(12m)));
        Assert.Equal(SalesLineInvariantRules.HeaderSubtotal, Assert.Single(SalesLineInvariants.HeaderViolations(O(14m))).Rule);
    }

    [Fact]
    public void O19_the_email_shows_the_amount_the_discount_and_the_net_and_an_order_without_them_is_as_before()
    {
        string Html(decimal discount, string lang = "es") => Teikem.Infrastructure.Notifications.SalesOrderEmailHtml.Render(new()
        {
            Lang = lang, OrderNumber = "OV-1", Lines = new[] { new Teikem.Infrastructure.Notifications.SalesOrderEmailLine(1, "MED-1", "Guantes", 7m, 2m, 14m - discount, Discount: discount) },
            Subtotal = 14m - discount, Total = 14m - discount,
        });
        var with = Html(2m);
        foreach (var expected in new[] { "$14.00", "Descuento por paquete", "-$2.00", "Neto", "$12.00" }) Assert.Contains(expected, with);
        Assert.Contains("Pack discount", Html(2m, "en"));
        Assert.DoesNotContain("Descuento", Html(0m));
        Assert.DoesNotContain("Neto", Html(0m));
    }

    [Fact]
    public void The_offline_comparison_uses_the_net_when_there_is_a_pack()
    {
        var up = SalesOfflineRules.PriceDrift(new[] { (7m, (decimal?)2m, 2m, (PackPrice?)Three, (PackPrice?)null) });     // el teléfono mostró $12.00 y la oferta ya no lleva paquete
        Assert.Equal((1, 0, 12m, 14m), (up.Raised, up.Lowered, up.OldTotal, up.NewTotal));
        var old = SalesOfflineRules.PriceDrift(new[] { (7m, (decimal?)2m, 2m, (PackPrice?)null, (PackPrice?)Three) });    // una app anterior no conoce el paquete: baja (no detiene)
        Assert.Equal((0, 1, 14m, 12m), (old.Raised, old.Lowered, old.OldTotal, old.NewTotal));
        Assert.False(SalesOfflineRules.PriceDrift(new[] { (7m, (decimal?)2m, 2m, (PackPrice?)Three, (PackPrice?)Three) }).Any);
    }

    [Fact]
    public void Messages_have_their_English_text()
    {
        var localizer = new MessageLocalizer();
        void En(string es, string en) => Assert.Equal(en, localizer.Localize(es, "en"));
        En(PackPriceRules.PackPriceTooHigh(7m, 3m, 6m), "The pack price ($7.00) cannot be higher than the price of its 3 loose units ($6.00).");
        En(PackPriceRules.KitWithoutPack("K-1"), "Kit K-1 cannot have a pack price: in an offer a kit is sold by unit only.");
        En(CreditNoteRules.DraftInvoiceFirst("MED-1", "FAC-2"), "Issue or cancel draft invoice FAC-2 before crediting the return: \"MED-1\" has a pack discount and part of it is on that invoice.");
        En(CreditNoteRules.CreditOtherInvoiceFirst("MED-1", "FAC-2"), "Credit the return on invoice FAC-2 first: \"MED-1\" has a pack discount and the one lost with the return is on that invoice.");
        En(PackPriceRules.PackOnlyNeedsPack, "To sell by pack only, specify the units and the price of the pack.");
        En(OfferRules.PackLosesToListMessage("MED-1", 2m, Three, new[] { ("General", 1.90m) }),
            "The unit price of MED-1 in the offer ($2.00) does not beat the one on: General ($1.90). With those lists the list price is charged and the pack of 3 for $5.00 does not apply, even though it comes to $1.6667 per unit.");
    }
}
