using Teikem.Domain.Sales;
using Teikem.Infrastructure.Localization;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — parte 2 de docs/empaques-y-venta-por-paquete-diseno.md, reglas puras: la regla «se vende solo por paquete» sale de donde sale el precio (V1–V6b) y el «precio
/// propio» del cliente y de la cadena (P1–P6), con el MISMO resultado en <see cref="OfferRules.Resolve"/> y <see cref="PriceListRules.Resolve"/>. V7 está en SalesPackRulesTests;
/// lo que toca la base y los servicios, en SalePackPricingSqlTests y Lote266SalesOfflineSqlTests.
/// </summary>
public sealed class SalePackPricingRulesTests
{
    private static readonly DateOnly Day = new(2026, 12, 30);
    private const int Product = 10, Client = 100, Chain = 70;

    private static PriceListView List(int id, decimal price, decimal? pack = null, bool client = false, bool chain = false, DateOnly? to = null, bool published = true)
        => new(id, $"Lista {id}", published, !client && !chain, new DateOnly(2026, 12, 1), to, client ? new[] { Client } : Array.Empty<int>(),
            new[] { new PriceListItemView(Product, price, null, pack) }, chain ? new[] { Chain } : null);

    private static PriceListView General(decimal price, decimal? pack = null) => List(1, price, pack);
    private static PriceListView Own(decimal price, decimal? pack = null, DateOnly? to = null, bool published = true) => List(2, price, pack, client: true, to: to, published: published);
    private static PriceListView OfChain(decimal price, decimal? pack = null) => List(3, price, pack, chain: true);
    private static OfferView Offer(decimal price) => new(9, "Oferta", true, true, true, new DateOnly(2026, 12, 1), null, Array.Empty<int>(), new[] { new OfferItemView(Product, price) });

    private static readonly PricePolicies Lowest = default;
    private static readonly PricePolicies ClientOwn = new(true, false), ChainOwn = new(false, true), BothOwn = new(true, true);

    /// <summary>El precio con ofertas; sin ofertas, además, las dos resoluciones tienen que dar lo mismo.</summary>
    private static ResolvedPrice Resolve(PricePolicies policies, PriceListView[] lists, OfferView[]? offers = null, decimal? sale = 5m, decimal? salePack = null)
    {
        var r = OfferRules.Resolve(Product, Client, Day, lists, offers ?? Array.Empty<OfferView>(), sale, Chain, policies, salePack);
        if (offers is null) Assert.Equal(r with { Notices = null }, PriceListRules.Resolve(Product, Client, Day, lists, sale, Chain, policies, salePack));
        return r;
    }

    private static string? Check(ResolvedPrice r, decimal qty) => SalesPackRules.ValidateMultiple(qty, r.SellByPack, r.SalePackQty, "MED-1");

    // ---------------------------------------------------------------- V: la regla sale de donde sale el precio

    [Fact]
    public void V1_V2_the_general_list_with_a_pack_of_six_takes_multiples_only()
    {
        var r = Resolve(Lowest, new[] { General(2m, 6m) });
        Assert.Equal((2m, PriceSources.GeneralList, true, 6m), (r.Price, r.Source, r.SellByPack, r.SalePackQty));
        foreach (var ok in new[] { 6m, 12m, 18m }) Assert.Null(Check(r, ok));
        foreach (var bad in new[] { 2m, 7m }) Assert.Equal("La cantidad de MED-1 debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.", Check(r, bad));
    }

    [Fact]
    public void V5_the_cheaper_general_list_brings_its_pack_even_if_the_client_list_has_none()
    {
        var r = Resolve(Lowest, new[] { Own(2m), General(1.80m, 6m) });
        Assert.Equal((1.80m, PriceSources.GeneralList, 6m), (r.Price, r.Source, r.SalePackQty));
        Assert.NotNull(Check(r, 2m));
    }

    [Fact]
    public void V5b_the_cheaper_client_list_sells_loose_even_if_the_general_one_has_a_pack()
    {
        var r = Resolve(Lowest, new[] { Own(1.70m), General(1.80m, 6m) });
        Assert.Equal((1.70m, PriceSources.ClientList, false, null), (r.Price, r.Source, r.SellByPack, r.SalePackQty));
        Assert.Null(Check(r, 7m));
    }

    [Fact]
    public void V6_a_product_in_no_list_uses_the_price_and_the_pack_of_its_own_record()
    {
        var r = Resolve(Lowest, Array.Empty<PriceListView>(), sale: 5m, salePack: 6m);
        Assert.Equal((5m, PriceSources.Product, 6m), (r.Price, r.Source, r.SalePackQty));
        // sin precio en ningún sitio (solo se pide con un precio a mano): también manda la ficha
        r = Resolve(Lowest, Array.Empty<PriceListView>(), sale: null, salePack: 6m);
        Assert.Equal((null, PriceSources.None, 6m), (r.Price, r.Source, r.SalePackQty));
        // y con una lista, la de la ficha no cuenta
        Assert.False(Resolve(Lowest, new[] { General(4m) }, salePack: 6m).SellByPack);
    }

    [Fact]
    public void V6b_the_chain_list_behaves_like_the_client_list()
    {
        var r = Resolve(Lowest, new[] { OfChain(1.50m, 4m), General(1.80m, 6m) });
        Assert.Equal((1.50m, PriceSources.ChainList, 4m), (r.Price, r.Source, r.SalePackQty));
        Assert.Equal((1.80m, 6m), Resolve(Lowest, new[] { OfChain(2m), General(1.80m, 6m) }) is var g ? (g.Price!.Value, g.SalePackQty!.Value) : default);
        // en empate gana la del cliente, con SU regla
        Assert.Equal((PriceSources.ClientList, (decimal?)3m), Resolve(Lowest, new[] { Own(2m, 3m), OfChain(2m, 4m), General(2m, 6m) }) is var t ? (t.Source, t.SalePackQty) : default);
    }

    [Fact]
    public void An_offer_that_wins_sells_loose()
    {
        var r = Resolve(Lowest, new[] { General(2m, 6m) }, new[] { Offer(1.50m) }, salePack: 12m);
        Assert.Equal((1.50m, PriceSources.Offer, false), (r.Price, r.Source, r.SellByPack));
        Assert.Equal(6m, Resolve(Lowest, new[] { General(1.40m, 6m) }, new[] { Offer(1.50m) }).SalePackQty);   // si pierde, manda la lista
    }

    // ---------------------------------------------------------------- P: precio más bajo o precio propio

    private static readonly PriceListView[] OwnAndGeneral = { Own(2m, 6m), General(1.80m) };

    [Fact]
    public void P1_lowest_price_takes_the_offer()
        => Assert.Equal((1.60m, PriceSources.Offer, false), Resolve(Lowest, OwnAndGeneral, new[] { Offer(1.60m) }) is var r ? (r.Price!.Value, r.Source, r.ByOwnPolicy) : default);

    [Fact]
    public void P2_client_price_takes_its_list_with_its_pack_and_the_offer_does_not_apply()
    {
        var r = Resolve(ClientOwn, OwnAndGeneral, new[] { Offer(1.60m) });
        Assert.Equal((2m, PriceSources.ClientList, 2, null, 6m, true), (r.Price, r.Source, r.PriceListId, r.OfferId, r.SalePackQty, r.ByOwnPolicy));
        // el único aviso: es más caro que la lista general y se cobra igual
        var n = Assert.Single(r.Notices!);
        Assert.Equal((PriceNoticeCodes.OwnAboveGeneral, 2, 2m, 1.80m), (n.Code, n.PriceListId, n.OfferPrice, n.OtherPrice));
        var text = OfferRules.NoticeMessage("MED-1", n);
        Assert.Equal("El precio propio «Lista 2» pone MED-1 a $2.00, más caro que la lista general ($1.80): se cobra el precio propio porque la ficha del cliente o de su cadena así lo dice.", text);
        Assert.StartsWith("The own price \"Lista 2\" sets MED-1 at $2.00", new MessageLocalizer().Localize(text, MessageLocalizer.English));
        Assert.Null(Resolve(ClientOwn, new[] { Own(1.70m), General(1.80m) }).Notices);
    }

    [Fact]
    public void P3_client_price_without_the_product_in_its_list_takes_the_lowest_of_the_rest()
        => Assert.Equal((1.60m, PriceSources.Offer), Resolve(ClientOwn, new[] { General(1.80m) }, new[] { Offer(1.60m) }) is var r ? (r.Price!.Value, r.Source) : default);

    [Fact]
    public void P4_chain_price_applies_to_a_client_in_lowest_price()
    {
        var r = Resolve(ChainOwn, new[] { Own(1.50m), OfChain(2.20m, 12m), General(1.80m) }, new[] { Offer(1.60m) });
        Assert.Equal((2.20m, PriceSources.ChainList, 12m), (r.Price, r.Source, r.SalePackQty));
    }

    [Fact]
    public void P5_with_both_the_client_price_goes_first_and_the_chain_one_covers_what_it_does_not_have()
    {
        Assert.Equal((2m, PriceSources.ClientList), Resolve(BothOwn, new[] { Own(2m), OfChain(1.50m), General(1.80m) }) is var r ? (r.Price!.Value, r.Source) : default);
        Assert.Equal((2.20m, PriceSources.ChainList), Resolve(BothOwn, new[] { OfChain(2.20m), General(1.80m) }) is var c ? (c.Price!.Value, c.Source) : default);
    }

    [Fact]
    public void P6_an_expired_or_unpublished_own_list_does_not_count()
    {
        foreach (var dead in new[] { Own(2m, to: Day.AddDays(-1)), Own(2m, published: false) })
            Assert.Equal((1.60m, PriceSources.Offer), Resolve(ClientOwn, new[] { dead, General(1.80m) }, new[] { Offer(1.60m) }) is var r ? (r.Price!.Value, r.Source) : default);
        Assert.Equal(2m, Resolve(ClientOwn, new[] { Own(2m, to: Day), General(1.80m) }).Price);   // el último día todavía cuenta
    }

    [Fact]
    public void The_policy_codes_and_their_messages()
    {
        Assert.Equal(("OWN", "LOWEST", null, null), (PricePolicyCodes.Parse(" own "), PricePolicyCodes.Parse("Lowest"), PricePolicyCodes.Parse("x"), PricePolicyCodes.Parse(null)));
        Assert.Equal(new PricePolicies(true, false), PricePolicies.Of("OWN", null));
        var en = new MessageLocalizer();
        Assert.Equal("The price given to the client must be LOWEST (lowest price) or OWN (client price).", en.Localize(PricePolicyCodes.ClientInvalid, MessageLocalizer.English));
        Assert.Equal("The price given to the chain must be LOWEST (lowest price) or OWN (chain price).", en.Localize(PricePolicyCodes.ChainInvalid, MessageLocalizer.English));
        // el aviso de la oferta nombra hasta cinco y cuenta el resto
        Assert.Equal("La oferta no aplica en MED-1 a: A, B. Se les cobra su precio propio (el de su lista), como dice su ficha.", OfferRules.OwnPricePolicyMessage("MED-1", new[] { "A", "B" }));
        var many = OfferRules.OwnPricePolicyMessage("MED-1", new[] { "A", "B", "C", "D", "E", "F", "G" });
        Assert.Equal("La oferta no aplica en MED-1 a: A, B, C, D, E y 2 más. Se les cobra su precio propio (el de su lista), como dice su ficha.", many);
        Assert.Equal("The offer does not apply on MED-1 to: A, B, C, D, E and 2 more. They are charged their own price (from their list), as their record says.", en.Localize(many, MessageLocalizer.English));
        Assert.StartsWith("Own price higher than the general list: MED-1 at $2.00", en.Localize(PriceListRules.OwnAboveGeneral("MED-1", 2m, 1.8m), MessageLocalizer.English));
    }
}
