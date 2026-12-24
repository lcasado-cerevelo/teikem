using Teikem.Domain.Sales;
using Xunit;
using R = Teikem.Domain.Sales.OfferSuggestionRules;
using T = Teikem.Domain.Sales.OfferSuggestionTypes;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-23 — sugerencias de ofertas: las reglas puras (cada criterio en su borde, el piso del precio, la fusión de motivos, el tope por tipo, el departamento y los
/// criterios de la compañía). Datos INVENTADOS.
/// </summary>
public sealed class OfferSuggestionRulesTests
{
    private static readonly DateOnly Today = new(2026, 12, 23);
    private const int P = 1;
    private const int Other = 99;   // un producto que solo da historia (la compañía viene vendiendo hace un año)

    private static SuggestionSale Sale(int daysAgo, decimal qty, int? client = 1, int product = P, long? doc = null)
        => new(Today.AddDays(-daysAgo), client, product, doc ?? daysAgo * 1000L + (client ?? 0), qty, qty * 10m);

    /// <summary>El historial de fondo: una venta de otro producto hace 364 días, para que «no se vende» sea un dato y no falta de historia.</summary>
    private static SuggestionSale Since(int daysAgo = 364) => new(Today.AddDays(-daysAgo), 77, Other, -1, 1m, 1m);

    private static R.Computed Compute(IEnumerable<SuggestionSale> sales, IEnumerable<SuggestionStock>? stock = null, SuggestionProduct? product = null, OfferSuggestionSetting? settings = null,
        IEnumerable<SuggestionClient>? clients = null, IEnumerable<SuggestionPastOffer>? past = null, IEnumerable<SuggestionProduct>? more = null)
        => R.Compute(new SuggestionInput(Today, settings ?? new OfferSuggestionSetting(), new[] { product ?? new SuggestionProduct(P, 10m, 8m) }.Concat(more ?? Array.Empty<SuggestionProduct>()).ToList(),
            sales.ToList(), (stock ?? new[] { new SuggestionStock(P, 10m, null) }).ToList(), (clients ?? Array.Empty<SuggestionClient>()).ToList(), (past ?? Array.Empty<SuggestionPastOffer>()).ToList()));

    private static SuggestionReason? Reason(R.Computed c, string type, int product = P) => c.Reasons.SingleOrDefault(r => r.Type == type && r.ProductId == product);

    // ---------------------------------------------------------------- criterios

    [Fact]
    public void Expiring_uses_the_nearest_live_lot_and_the_step_follows_the_days_left()
    {
        var c = Compute(Array.Empty<SuggestionSale>(), new[]
        {
            new SuggestionStock(P, 500m, Today.AddDays(-1)),   // vencido: ni se cuenta ni se sugiere
            new SuggestionStock(P, 40m, Today.AddDays(18)), new SuggestionStock(P, 60m, Today.AddDays(60)), new SuggestionStock(P, 7m, Today.AddDays(61)), new SuggestionStock(P, 3m, null),
        });
        var r = Reason(c, T.Expiring)!;
        Assert.Equal((100m, Today.AddDays(18), 18, 3), (r.Quantity, r.Date, r.Days, r.Severity));
        Assert.Equal((110m, Today.AddDays(18)), (c.Stats[P].Stock, c.Stats[P].NearestExpiry));

        int? Step(int days) => Reason(Compute(Array.Empty<SuggestionSale>(), new[] { new SuggestionStock(P, 1m, Today.AddDays(days)) }), T.Expiring)?.Severity;
        Assert.Equal(new int?[] { 3, 3, 2, 2, 1, 1, null }, new[] { 0, 20, 21, 40, 41, 60, 61 }.Select(Step));
    }

    [Fact]
    public void No_movement_needs_stock_and_enough_history()
    {
        var r = Reason(Compute(new[] { Since(), Sale(75, 5m) }), T.NoMovement)!;
        Assert.Equal((10m, 75, Today.AddDays(-75), 1), (r.Quantity, r.Days, r.Date, r.Severity));
        Assert.Null(Reason(Compute(new[] { Since(), Sale(59, 5m) }), T.NoMovement));
        Assert.NotNull(Reason(Compute(new[] { Since(), Sale(60, 5m) }), T.NoMovement));
        Assert.Equal(2, Reason(Compute(new[] { Since(), Sale(120, 5m) }), T.NoMovement)!.Severity);
        var never = Reason(Compute(new[] { Since() }), T.NoMovement)!;
        Assert.Equal((null, null, 3), (never.Date, never.Days, never.Severity));
        Assert.Null(Reason(Compute(new[] { Since() }, Array.Empty<SuggestionStock>()), T.NoMovement));      // sin existencia no hay nada que mover
        Assert.Null(Reason(Compute(new[] { Since(40) }), T.NoMovement));                                     // la compañía vende hace 40 días: todavía no se sabe
        Assert.Null(Reason(Compute(new[] { Since() }, product: new SuggestionProduct(P, 10m, 8m, Today.AddDays(-20))), T.NoMovement));   // creado hace 20 días
    }

    [Fact]
    public void Overstock_is_more_than_n_months_of_coverage()
    {
        // 30 en 90 días = 10 al mes
        var sales = new[] { Since(), Sale(10, 10m), Sale(40, 10m), Sale(70, 10m) };
        Assert.Null(Reason(Compute(sales, new[] { new SuggestionStock(P, 60m, null) }), T.Overstock));   // 6 meses justos no pasa de 6
        var r = Reason(Compute(sales, new[] { new SuggestionStock(P, 110m, null) }), T.Overstock)!;
        Assert.Equal((110m, 10m, 11m, 1), (r.Quantity, r.Units, r.Months, r.Severity));
        Assert.Equal(3, Reason(Compute(sales, new[] { new SuggestionStock(P, 180m, null) }), T.Overstock)!.Severity);
    }

    [Fact]
    public void Sales_drop_compares_the_last_30_days_with_the_average_of_the_three_months_before()
    {
        // 30 al mes en los tres anteriores; en los últimos 30 días, 12 → −60 %
        var before = new[] { Since(), Sale(35, 30m), Sale(70, 30m), Sale(110, 30m) };
        var r = Reason(Compute(before.Append(Sale(5, 12m))), T.SalesDrop)!;
        Assert.Equal((12m, 30m, 60m, 2), (r.Units, r.PreviousUnits, r.Percent, r.Severity));
        Assert.Null(Reason(Compute(before.Append(Sale(5, 18m))), T.SalesDrop));   // −40 % justo no pasa
        Assert.Equal(3, Reason(Compute(before), T.SalesDrop)!.Severity);          // no vendió nada
        Assert.Null(Reason(Compute(new[] { Since(), Sale(35, 9m), Sale(70, 9m) }), T.SalesDrop));   // volumen por debajo del mínimo
    }

    [Fact]
    public void High_margin_slow_needs_price_and_cost()
    {
        var s = new OfferSuggestionSetting();
        var cost = 10m;
        var price = cost * (1m + (s.HighMarginPercent + 5) / 100m);
        Assert.NotNull(Reason(Compute(new[] { Since(), Sale(5, 1m) }, product: new SuggestionProduct(P, price, cost)), T.HighMarginSlow));
        Assert.Null(Reason(Compute(new[] { Since(), Sale(5, 1m) }, product: new SuggestionProduct(P, price, null)), T.HighMarginSlow));
        Assert.Null(Reason(Compute(new[] { Since(), Sale(5, 1m) }, product: new SuggestionProduct(P, cost * 1.05m, cost)), T.HighMarginSlow));
        Assert.Null(Reason(Compute(new[] { Since(), Sale(5, 3m * s.SlowMonthlyUnits + 3m) }, product: new SuggestionProduct(P, price, cost)), T.HighMarginSlow));
    }

    [Fact]
    public void New_without_traction_needs_a_known_creation_date()
    {
        SuggestionProduct Created(int days) => new(P, 10m, 8m, Today.AddDays(-days));
        var r = Reason(Compute(new[] { Since(), Sale(5, 1m, 1), Sale(6, 1m, 2) }, product: Created(40)), T.NewNoTraction)!;
        Assert.Equal((40, 2, 1), (r.Days, r.Clients, r.Severity));
        Assert.Equal(2, Reason(Compute(new[] { Since() }, product: Created(40)), T.NewNoTraction)!.Severity);
        Assert.Null(Reason(Compute(new[] { Since() }), T.NewNoTraction));                          // sin fecha de alta no es nuevo
        Assert.Null(Reason(Compute(new[] { Since() }, product: Created(13)), T.NewNoTraction));    // muy pronto para saberlo
        Assert.Null(Reason(Compute(new[] { Since() }, product: Created(91)), T.NewNoTraction));
        // la fecha más vieja entre el alta y la primera venta: vendido 80 días atrás → existe hace 80 días (aún nuevo); 120 días atrás → ya no es nuevo
        Assert.Equal(80, Reason(Compute(new[] { Since(), Sale(80, 1m) }, product: Created(40)), T.NewNoTraction)!.Days);
        Assert.Null(Reason(Compute(new[] { Since(), Sale(120, 1m) }, product: Created(40)), T.NewNoTraction));
        var many = Enumerable.Range(1, new OfferSuggestionSetting().NewProductMaxClients + 1).Select(c => Sale(5, 1m, c));
        Assert.Null(Reason(Compute(many.Append(Since()), product: Created(40)), T.NewNoTraction));
    }

    [Fact]
    public void Lapsed_buyers_are_active_clients_who_missed_their_own_frequency()
    {
        var clients = new[] { new SuggestionClient(1), new SuggestionClient(2), new SuggestionClient(3) };
        // el cliente 1 lo compraba cada 10 días y lleva 35 sin él, pero sigue comprando otra cosa; el 2 lo compra a tiempo; el 3 solo lo compró dos veces
        var sales = new[]
        {
            Since(), Sale(55, 5m, 1), Sale(45, 5m, 1), Sale(35, 5m, 1), Sale(3, 1m, 1, Other), Sale(25, 5m, 2), Sale(15, 5m, 2), Sale(5, 5m, 2), Sale(50, 5m, 3), Sale(40, 5m, 3), Sale(2, 1m, 3, Other),
        };
        var r = Reason(Compute(sales, clients: clients), T.LapsedBuyers)!;
        Assert.Equal((1, 10), (r.Clients, r.Days));
        Assert.Equal(new[] { 1 }, r.ClientIds);
    }

    [Fact]
    public void Inactive_clients_get_the_products_they_bought_most()
    {
        var clients = new[] { new SuggestionClient(1), new SuggestionClient(2) };
        var r = Reason(Compute(new[] { Since(), Sale(120, 5m, 1), Sale(80, 5m, 1), Sale(70, 5m, 2) }, clients: clients), T.InactiveClients)!;
        Assert.Equal((1, 80), (r.Clients, r.Days));   // el 2 compró una sola vez: no era un cliente de costumbre
        Assert.Equal(new[] { 1 }, r.ClientIds);
        Assert.Null(Reason(Compute(new[] { Since(), Sale(120, 5m, 1), Sale(59, 5m, 1) }, clients: clients), T.InactiveClients));
        Assert.Null(Reason(Compute(new[] { Since(), Sale(120, 5m, 1), Sale(80, 5m, 1) }), T.InactiveClients));   // un cliente inactivo en el sistema no se cuenta
    }

    [Fact]
    public void Bought_together_marks_both_products_and_names_the_partner()
    {
        const int q = 2;
        var min = new OfferSuggestionSetting().PairMinOrders;
        var both = Enumerable.Range(0, min).SelectMany(i => new[] { Sale(10 + i, 1m, 1, P, 100 + i), Sale(10 + i, 1m, 1, q, 100 + i) });
        var noise = Enumerable.Range(0, min * 4).Select(i => Sale(10 + i, 1m, 2, Other, 500 + i));
        var more = new[] { new SuggestionProduct(q, 5m, 3m), new SuggestionProduct(Other, 5m, 3m) };
        var stock = new[] { new SuggestionStock(P, 10m, null), new SuggestionStock(q, 10m, null), new SuggestionStock(Other, 10m, null) };
        var c = Compute(both.Concat(noise), stock, more: more);
        var (a, b) = (Reason(c, T.BoughtTogether)!, Reason(c, T.BoughtTogether, q)!);
        Assert.Equal((q, min, min, 100m), (a.PartnerProductId, a.Orders, a.TotalOrders, a.Percent));
        Assert.Equal(P, b.PartnerProductId);
        Assert.Null(Reason(c, T.BoughtTogether, Other));
        // uno menos del mínimo: no hay soporte
        Assert.Null(Reason(Compute(both.Skip(2).Concat(noise), stock, more: more), T.BoughtTogether));
        // lo que va en todos los pedidos no hace pareja con nada (saldrían juntos igual)
        Assert.Null(Reason(Compute(both, stock, more: more), T.BoughtTogether));
    }

    [Fact]
    public void Low_penetration_targets_the_members_that_do_not_buy_it()
    {
        // cadena 5 con 5 clientes activos; 3 lo compran
        var clients = Enumerable.Range(1, 5).Select(i => new SuggestionClient(i, ChainId: 5)).Append(new SuggestionClient(6, ChainId: 5));   // el 6 no compra nada: no cuenta
        var sales = Enumerable.Range(1, 5).Select(i => Sale(5, 1m, i, Other)).Concat(Enumerable.Range(1, 3).Select(i => Sale(6, 1m, i))).Append(Since());
        var r = Reason(Compute(sales, clients: clients), T.LowPenetration)!;
        Assert.Equal((SuggestionGroups.Chain, 5, 3, 5, 60m, 2), (r.GroupKind, r.GroupId, r.Orders, r.TotalOrders, r.Percent, r.Clients));
        Assert.Equal(new[] { 4, 5 }, r.ClientIds);
        Assert.Null(Reason(Compute(sales, clients: clients.Take(3)), T.LowPenetration));   // menos de 4 clientes no se comparan
    }

    [Fact]
    public void Seasonal_looks_at_the_same_weeks_of_last_year_and_does_not_need_stock()
    {
        var s = new OfferSuggestionSetting();
        // hace un año, en las semanas que vienen, 120; el resto del año casi nada
        var r = Reason(Compute(new[] { Since(365), new SuggestionSale(Today.AddYears(-1).AddDays(10), 1, P, 1, 120m, 100m), Sale(100, 12m) }, Array.Empty<SuggestionStock>()), T.Seasonal)!;
        Assert.Equal((Today.AddYears(-1), Today.AddYears(-1).AddDays(s.SeasonWeeks * 7 - 1), 120m), (r.Date, r.DateTo, r.Units));
        Assert.True(r.Percent > 100m);
        // con menos de un año de ventas no se sabe de temporadas
        Assert.Null(Reason(Compute(new[] { Since(300), Sale(290, 120m) }), T.Seasonal));
    }

    [Fact]
    public void Repeat_offer_suggests_what_worked_and_reports_what_did_not()
    {
        var worked = new SuggestionPastOffer(1, "Funcionó", Today.AddDays(-60), Today.AddDays(-51), new[] { P });
        var flop = new SuggestionPastOffer(2, "No movió", Today.AddDays(-40), Today.AddDays(-31), new[] { P });
        var c = Compute(new[] { Since(), Sale(65, 10m), Sale(55, 40m), Sale(45, 20m), Sale(35, 20m) }, past: new[] { worked, flop });
        var r = Reason(c, T.RepeatOffer)!;
        Assert.Equal((1, 40m, 10m, 300m), (r.OfferId, r.Units, r.PreviousUnits, r.Percent));
        Assert.Equal(new SuggestionFlop(2, 20m, 20m), Assert.Single(c.Flops));
    }

    [Fact]
    public void Without_any_sales_only_what_the_stock_says_comes_out()
    {
        var c = Compute(Array.Empty<SuggestionSale>(), new[] { new SuggestionStock(P, 10m, Today.AddDays(10)) });
        Assert.Equal(new[] { T.Expiring }, c.Reasons.Select(r => r.Type));
    }

    // ---------------------------------------------------------------- precio

    [Fact]
    public void Suggested_price_takes_the_step_discount_but_never_goes_below_the_floor()
    {
        var free = R.Suggest(20m, 10m, null, 25, 5);
        Assert.Equal((15m, 25m, 10.5m, 100m, 50m, false, null), (free.Price, free.DiscountPercent, free.Floor, free.CurrentMargin, free.SuggestedMargin, free.LimitedByFloor, free.Blocker));
        // el piso (10.50) recorta el 25 %
        var cut = R.Suggest(12m, 10m, null, 25, 5);
        Assert.Equal((10.5m, 12.5m, true), (cut.Price, cut.DiscountPercent, cut.LimitedByFloor));
        // el precio mínimo manda si es mayor que el costo más el margen
        Assert.Equal(18m, R.Suggest(20m, 10m, 18m, 25, 5).Price);
        // sin espacio, sin costo, sin precio
        Assert.Equal((null, OfferSuggestionBlockers.NoRoom), (R.Suggest(10.5m, 10m, null, 10, 5).Price, R.Suggest(10.5m, 10m, null, 10, 5).Blocker));
        Assert.Equal(OfferSuggestionBlockers.NoCost, R.Suggest(10m, null, null, 10, 5).Blocker);
        Assert.Equal(OfferSuggestionBlockers.NoCost, R.Suggest(10m, 0m, null, 10, 5).Blocker);
        Assert.Equal(OfferSuggestionBlockers.NoPrice, R.Suggest(null, 10m, null, 10, 5).Blocker);
    }

    [Fact]
    public void The_floor_rounds_up()
    {
        Assert.Equal(1.06m, R.Floor(1.001m, null, 5));          // 1.05105 → 1.06, nunca 1.05
        Assert.Equal(0.0525m, R.Floor(0.05m, null, 5));         // menos de un dólar conserva 4 decimales
        for (var cents = 1; cents <= 3000; cents += 7)
        {
            var cost = cents / 100m;
            foreach (var pct in new[] { 10, 15, 25, 60 })
            {
                var x = R.Suggest(cost * 1.37m, cost, null, pct, 5);
                Assert.True(x.Price is null || (x.Price >= cost * 1.05m && x.Price < cost * 1.37m), $"costo {cost}, {pct} % → {x.Price}");
            }
        }
    }

    [Fact]
    public void An_edited_price_has_to_stay_between_the_floor_and_todays_price()
    {
        Assert.Null(R.PriceProblem("A", 10.5m, 12m, 10.5m));
        Assert.Equal("El precio de oferta de A no puede ser menor que $10.50 (el costo más el margen mínimo, o el precio mínimo).", R.PriceProblem("A", 10.49m, 12m, 10.5m));
        Assert.Equal("El precio de oferta de A tiene que ser menor que el precio de hoy ($12.00).", R.PriceProblem("A", 12m, 12m, 10.5m));
    }

    // ---------------------------------------------------------------- fusión, tope, departamento, criterios

    [Fact]
    public void One_row_per_product_with_the_highest_step_and_a_directed_audience_only_if_all_reasons_are_directed()
    {
        var rows = R.Merge(new[]
        {
            new SuggestionReason(T.LapsedBuyers, 1, 1, 1m) { ClientIds = new[] { 7, 5 } }, new SuggestionReason(T.LowPenetration, 1, 1, 1m) { ClientIds = new[] { 5, 9 } },
            new SuggestionReason(T.LapsedBuyers, 2, 1, 1m) { ClientIds = new[] { 7 } }, new SuggestionReason(T.Overstock, 2, 3, 1m), new SuggestionReason(T.Overstock, 2, 1, 9m),
        });
        Assert.Equal(new[] { 2, 1 }, rows.Select(r => r.ProductId));
        Assert.Equal((3, 2, true), (rows[0].Severity, rows[0].Reasons.Count, rows[0].AudienceClientIds is null));
        Assert.Equal(new[] { 5, 7, 9 }, rows[1].AudienceClientIds);
    }

    [Fact]
    public void The_cap_keeps_the_heaviest_of_each_type_and_says_which_were_cut()
    {
        var (kept, truncated) = R.Cap(Enumerable.Range(1, 5).Select(i => new SuggestionReason(T.Overstock, i, 1, i)).Append(new SuggestionReason(T.Expiring, 1, 1, 1m)), 3);
        Assert.Equal(new[] { 5, 4, 3 }, kept.Where(r => r.Type == T.Overstock).Select(r => r.ProductId));
        Assert.Equal(new[] { T.Overstock }, truncated);
    }

    [Fact]
    public void A_department_brings_its_subcategories_and_zero_is_no_category()
    {
        var beef = new[] { 1, 4, 9 };   // Carnicería › Res › Molida
        Assert.True(R.InCategory(beef, null) && R.InCategory(beef, 1) && R.InCategory(beef, 4) && R.InCategory(beef, 9));
        Assert.False(R.InCategory(beef, 2) || R.InCategory(beef, OfferSuggestionCodes.NoCategory));
        Assert.True(R.InCategory(Array.Empty<int>(), OfferSuggestionCodes.NoCategory) && R.InCategory(Array.Empty<int>(), null));
        Assert.False(R.InCategory(Array.Empty<int>(), 1));
    }

    [Fact]
    public void The_criteria_have_valid_defaults_and_limits()
    {
        Assert.Empty(R.Validate(new OfferSuggestionSetting()));
        Assert.Equal(OfferSuggestionCriteria.All.Count, OfferSuggestionCriteria.All.Select(c => c.Key).Distinct().Count());
        foreach (var c in OfferSuggestionCriteria.All)
        {
            var s = new OfferSuggestionSetting();
            c.Set(s, c.Max + 1);
            Assert.Equal(R.CriterionRange(c.Min, c.Max), R.Validate(s)[c.Key]);
            c.Set(s, c.Min - 1);
            Assert.Equal(R.CriterionRange(c.Min, c.Max), R.Validate(s)[c.Key]);
        }
        Assert.Equal(R.DiscountsOrder, R.Validate(new OfferSuggestionSetting { DiscountLow = 20, DiscountMedium = 15 })["discountHigh"]);
        Assert.Equal("Este criterio debe ser un número entero entre 1 y 9.", R.CriterionRange(1, 9));
    }

    [Fact]
    public void The_request_and_the_dto_carry_every_criterion()
    {
        string Pascal(string k) => char.ToUpperInvariant(k[0]) + k[1..];
        foreach (var c in OfferSuggestionCriteria.All)
        {
            Assert.NotNull(typeof(Teikem.Infrastructure.Contracts.OfferSuggestionSettingsRequest).GetProperty(Pascal(c.Key)));
            Assert.NotNull(typeof(Teikem.Infrastructure.Contracts.OfferSuggestionSettingsDto).GetProperty(Pascal(c.Key)));
        }
    }
}
