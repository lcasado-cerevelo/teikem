using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Tax;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Tax;
using Xunit;

namespace Teikem.Tests;

// 2026-12-30 — parte 4 de docs/empaques-y-venta-por-paquete-diseno.md (casos I1–I19, los puros): el período de exención que quita solo PARTE del IVU, por línea, sumado a la
// exención parcial del cliente. IVU 11.5 % = estatal (STATE) 10.5 % + municipal (CITY) 1 %.
public sealed class TaxPeriodComponentRulesTests
{
    private static readonly DateOnly Aug1 = new(2026, 8, 1);
    private static readonly DateOnly Aug31 = new(2026, 8, 31);
    private static readonly Dictionary<int, int?> Tree = new() { [1] = null, [2] = 1, [3] = 1, [4] = 2 };   // 1 → 2 → 4; 1 → 3
    private static readonly string[] State = { "STATE" };
    private static readonly string[] City = { "CITY" };

    private static readonly TaxRateInfo Ivu = new(1, "IVU", "IVU", 11.5m, new[] { new TaxComponentInfo("STATE", "Estatal", 10.5m), new TaxComponentInfo("CITY", "Municipal", 1m) });
    private static readonly TaxRateInfo Three = new(2, "IVU3", "IVU", 11.5m,
        new[] { new TaxComponentInfo("STATE", "Estatal", 6m), new TaxComponentInfo("CITY", "Municipal", 1m), new TaxComponentInfo("SPECIAL", "Especial", 4.5m) });

    private static TaxLineInput L(string key, decimal amount = 100m, string[]? exempt = null, TaxTreatment t = TaxTreatment.Taxable) => new(key, amount, t, exempt);

    private static TaxDocumentResult Calc(TaxLineInput[] lines, bool included = false, string rounding = TaxRoundingModes.Line, string[]? client = null, TaxRateInfo? rate = null)
        => TaxRules.Calculate(lines, rate ?? Ivu, included, rounding, client);

    private static TaxPeriodInfo P(int id, string taxScope, string[]? codes = null, DateOnly? from = null, string scope = TaxExemptionPeriodScopes.All, int[]? products = null, int[]? categories = null)
        => new(id, "P" + id, from ?? Aug1, Aug31, scope, (products ?? Array.Empty<int>()).ToHashSet(), (categories ?? Array.Empty<int>()).ToHashSet(), taxScope, codes);

    private static (string Code, decimal Amount, bool IsExempt)[] Comps(IEnumerable<TaxComponentAmount> c) => c.Select(x => (x.Code, x.Amount, x.IsExempt)).ToArray();

    // ---------------------------------------------------------------- I1, I2, I3

    [Theory]
    [InlineData("STATE", 1.00, 1)]      // I1: exento el estatal → 1 %
    [InlineData("CITY", 10.50, 10.5)]   // I2: exento el municipal → 10.5 %
    public void I1_I2_a_period_of_one_component_charges_the_rest(string code, double tax, double pct)
    {
        foreach (var mode in TaxRoundingModes.All)
        {
            var r = Calc(new[] { L("a", exempt: new[] { code }) }, rounding: mode);
            var l = r.Lines[0];
            Assert.Equal(((decimal)tax, (decimal)pct, TaxReasons.ExemptProductPeriodPartial, false, (int?)1), (l.TaxAmount, l.TaxRatePct, l.Reason, l.IsTaxExempt, l.TaxRateId));
            var expected = Ivu.Components.Select(c => (c.Code, c.Code == code ? 0m : (decimal)tax, c.Code == code)).ToArray();
            Assert.Equal(expected, Comps(l.Components));
            Assert.Equal(expected, Comps(r.Components));
            Assert.Equal((decimal)tax, r.TaxAmount);
        }
    }

    [Fact]
    public void I3_a_period_of_every_component_exempts_the_line_with_the_period_reason()
    {
        var l = Calc(new[] { L("a", exempt: new[] { "CITY", "STATE" }) }).Lines[0];
        Assert.Equal((0m, 0m, TaxReasons.ExemptProductPeriod, true, (int?)null), (l.TaxAmount, l.TaxRatePct, l.Reason, l.IsTaxExempt, l.TaxRateId));
        Assert.Empty(l.Components);
    }

    [Fact]
    public void I4_I17_a_whole_tax_period_and_the_calls_without_line_components_are_the_same_as_before()
    {
        var full = Calc(new[] { L("a", t: TaxTreatment.ExemptProductPeriod), L("b") }, client: City);
        Assert.Equal((0m, TaxReasons.ExemptProductPeriod), (full.Lines[0].TaxAmount, full.Lines[0].Reason));
        Assert.Equal((10.5m, TaxReasons.ExemptClientPartial), (full.Lines[1].TaxAmount, full.Lines[1].Reason));
        // lista vacía por línea = null (y un código que la tasa no tiene, o de 0 %, tampoco cambia nada)
        var zero = new TaxRateInfo(9, "Z", "Z", 10.5m, new[] { new TaxComponentInfo("STATE", "Estatal", 10.5m), new TaxComponentInfo("CITY", "Municipal", 0m) });
        foreach (var mode in TaxRoundingModes.All)
        {
            var before = Calc(new[] { L("a", 0.33m), L("b", 7.77m) }, rounding: mode);
            foreach (var codes in new[] { Array.Empty<string>(), new[] { "COUNTY" } })
            {
                var same = Calc(new[] { L("a", 0.33m, codes), L("b", 7.77m) }, rounding: mode);
                Assert.Equal(before.Lines.Select(x => (x.TaxAmount, x.Reason, x.TaxRatePct)), same.Lines.Select(x => (x.TaxAmount, x.Reason, x.TaxRatePct)));
                Assert.Equal(Comps(before.Components), Comps(same.Components));
            }
            var z = Calc(new[] { L("a", exempt: City), L("b") }, rounding: mode, rate: zero);
            Assert.All(z.Lines, x => Assert.Equal((10.5m, TaxReasons.Taxable), (x.TaxAmount, x.Reason)));
            Assert.DoesNotContain(z.Components, c => c.IsExempt);
        }
    }

    // ---------------------------------------------------------------- I5, I13, I14

    [Fact]
    public void I5_one_line_inside_and_one_outside_square_to_the_cent_and_the_component_is_not_exempt_in_the_document()
    {
        foreach (var mode in TaxRoundingModes.All)
        {
            var r = Calc(new[] { L("in", exempt: State), L("out") }, rounding: mode);
            Assert.Equal(new[] { (1m, 1m), (11.5m, 11.5m) }, r.Lines.Select(l => (l.TaxAmount, l.TaxRatePct)).ToArray());
            Assert.Equal(12.5m, r.TaxAmount);
            Assert.Equal(new[] { ("STATE", 10.5m, false), ("CITY", 2m, false) }, Comps(r.Components));
        }
    }

    [Fact]
    public void I13_document_rounding_the_components_always_add_up_to_exactly_the_document_tax()
    {
        // 0.33 dentro (1 % → 0.0033) y 0.33 fuera (11.5 % → 0.03795): 0.04125 → 0.04 una sola vez
        var small = Calc(new[] { L("in", 0.33m, State), L("out", 0.33m) }, rounding: TaxRoundingModes.Document);
        Assert.Equal(0.04m, small.TaxAmount);
        Assert.Equal(new[] { ("STATE", 0.03m, false), ("CITY", 0.01m, false) }, Comps(small.Components));   // 0.03465 y 0.0066: el centavo va al de mayor residuo

        // barrido determinista: montos, exentos por línea, exención del cliente, precios con y sin impuesto, dos y tres componentes
        var rnd = new Random(20261230);
        foreach (var rate in new[] { Ivu, Three })
            for (var n = 0; n < 2000; n++)
            {
                var codes = rate.Components.Select(c => c.Code).ToArray();
                string[] Pick() => codes.Where(_ => rnd.Next(3) == 0).ToArray();
                var lines = Enumerable.Range(0, rnd.Next(1, 7)).Select(i => L("l" + i, rnd.Next(0, 5000) / 100m, Pick())).ToArray();
                var client = rnd.Next(2) == 0 ? null : Pick();
                foreach (var mode in TaxRoundingModes.All)
                {
                    var r = Calc(lines, rnd.Next(2) == 0, mode, client, rate);
                    if (r.TaxAmount != 0m || r.Components.Count > 0) Assert.Equal(r.TaxAmount, r.Components.Sum(c => c.Amount));
                    Assert.All(r.Components.Where(c => c.IsExempt), c => Assert.Equal(0m, c.Amount));
                    Assert.Equal(r.Total, r.Subtotal + r.TaxAmount);
                }
            }
    }

    [Fact]
    public void I14_prices_with_tax_included_take_the_net_with_the_charged_percent()
    {
        var r = Calc(new[] { L("in", 101m, State), L("out", 111.5m) }, included: true);
        Assert.Equal((100m, 1m, 101m), (r.Lines[0].Net, r.Lines[0].TaxAmount, r.Lines[0].Total));
        Assert.Equal((100m, 11.5m, 111.5m), (r.Lines[1].Net, r.Lines[1].TaxAmount, r.Lines[1].Total));
        Assert.Equal((200m, 12.5m, 212.5m), (r.Subtotal, r.TaxAmount, r.Total));
        var doc = Calc(new[] { L("in", 101m, State), L("out", 111.5m) }, included: true, rounding: TaxRoundingModes.Document);
        Assert.Equal((200m, 12.5m, 212.5m), (doc.Subtotal, doc.TaxAmount, doc.Total));
        Assert.Equal(12.5m, doc.Components.Sum(c => c.Amount));
    }

    // ---------------------------------------------------------------- I8, I10, I12

    [Fact]
    public void I8_the_period_and_the_partial_client_exemption_add_up_on_the_covered_line_only()
    {
        var r = Calc(new[] { L("in", exempt: State), L("out"), L("envio", 10m) }, client: City);
        Assert.Equal((0m, TaxReasons.ExemptProductPeriod, true), (r.Lines[0].TaxAmount, r.Lines[0].Reason, r.Lines[0].IsTaxExempt));   // entre los dos, toda la tasa
        Assert.Equal((10.5m, TaxReasons.ExemptClientPartial), (r.Lines[1].TaxAmount, r.Lines[1].Reason));
        Assert.Equal((1.05m, TaxReasons.ExemptClientPartial), (r.Lines[2].TaxAmount, r.Lines[2].Reason));
        Assert.Equal(11.55m, r.TaxAmount);
        Assert.Equal(new[] { ("STATE", 11.55m, false), ("CITY", 0m, true) }, Comps(r.Components));

        // con tres componentes la unión puede ser solo una parte: 11.5 − 6 − 1 = 4.5 %; aportó un período, así que el motivo es el suyo
        var t = Calc(new[] { L("in", exempt: State) }, client: City, rate: Three).Lines[0];
        Assert.Equal((4.5m, 4.5m, TaxReasons.ExemptProductPeriodPartial), (t.TaxAmount, t.TaxRatePct, t.Reason));
        // si solo fue el cliente, los motivos del cliente (como antes)
        Assert.Equal(TaxReasons.ExemptClient, Calc(new[] { L("a") }, client: new[] { "CITY", "STATE" }).Lines[0].Reason);
    }

    [Fact]
    public void I10_I12_exempt_zero_rate_and_charges_ignore_the_line_components()
    {
        var r = Calc(new[] { L("e", exempt: State, t: TaxTreatment.ExemptProduct), L("z", exempt: State, t: TaxTreatment.ZeroRate), L("c", exempt: State, t: TaxTreatment.NotTaxableCharge), L("envio", 10m) });
        Assert.Equal(new[] { TaxReasons.ExemptProduct, TaxReasons.ZeroRate, TaxReasons.NotTaxableCharge, TaxReasons.Taxable }, r.Lines.Select(l => l.Reason).ToArray());
        Assert.Equal(1.15m, r.TaxAmount);
    }

    // ---------------------------------------------------------------- qué exime el período a un producto (I3, I6, I7, I9)

    [Fact]
    public void I6_I9_what_the_periods_exempt_for_a_product()
    {
        TaxPeriodExemption For(int product, int? category, params TaxPeriodInfo[] ps) => TaxExemptionPeriodRules.ExemptionFor(ps, product, category, Tree);
        var state = P(1, TaxExemptionScopes.Components, State, Aug1.AddDays(3), TaxExemptionPeriodScopes.Selected, categories: new[] { 2 });
        // I6: la subcategoría entra; la hermana no
        Assert.Equal(State, For(50, 4, state).ComponentCodes);
        Assert.Same(TaxPeriodExemption.None, For(51, 3, state));
        // I9: dos traslapados, cada uno un componente: se unen y el nombre es el del que empieza primero
        var city = P(2, TaxExemptionScopes.Components, City, Aug1);
        var both = For(50, 4, state, city);
        Assert.False(both.Full);
        Assert.Equal(new[] { "CITY", "STATE" }, both.ComponentCodes);
        Assert.Equal("P2", TaxExemptionPeriodRules.FirstName(both.Periods));
        // uno que exime todo gana, y es el que se nombra aunque el parcial empiece antes
        var all = P(3, TaxExemptionScopes.All, from: Aug1.AddDays(9));
        var full = For(50, 4, state, city, all);
        Assert.True(full.Full);
        Assert.Empty(full.ComponentCodes);
        Assert.Equal("P3", TaxExemptionPeriodRules.FirstName(full.Periods));
        // un período que nombra lo que la tasa no tiene no aporta (ni da su nombre)
        var county = P(4, TaxExemptionScopes.Components, new[] { "COUNTY" }, Aug1.AddDays(-5));
        Assert.Equal(new[] { "P1" }, TaxExemptionPeriodRules.Contributing(new[] { county, state }, Ivu).Select(p => p.Name));
        // los que se construyen sin alcance (los de antes) eximen todo
        Assert.True(For(1, null, new TaxPeriodInfo(5, "Viejo", Aug1, Aug31, TaxExemptionPeriodScopes.All, new HashSet<int>(), new HashSet<int>())).Full);
    }

    // ---------------------------------------------------------------- lo que se deduce del renglón guardado: desglose y QuickBooks (I5, I12, I19)

    private static readonly IReadOnlyDictionary<int, TaxRateInfo> Rates = new Dictionary<int, TaxRateInfo> { [1] = Ivu };
    private static readonly IReadOnlyDictionary<string, string> Items = new Dictionary<string, string> { ["STATE"] = "Estatal QB", ["CITY"] = "Municipal QB" };

    [Fact]
    public void The_saved_breakdown_shows_the_exempt_component_and_never_puts_the_full_shipping_tax_on_the_remaining_one()
    {
        TaxBreakdownLine In(decimal tax) => new(1, 1m, tax, false, IsPeriodPartial: true);
        var alone = TaxBreakdownRules.Compute(new[] { In(1m) }, 0m, Rates, 2);
        Assert.Equal(new[] { ("Estatal", 0m, true), ("Municipal", 1m, false) }, alone.Select(r => (r.Name, r.Amount, r.IsExempt)).ToArray());
        // I5: dentro y fuera
        var mixed = TaxBreakdownRules.Compute(new[] { In(1m), new TaxBreakdownLine(1, 11.5m, 11.5m, false) }, 0m, Rates, 2);
        Assert.Equal(new[] { ("Estatal", 10.5m, false), ("Municipal", 2m, false) }, mixed.Select(r => (r.Name, r.Amount, r.IsExempt)).ToArray());
        // I12: el envío pagó 11.5 % completo: va en su renglón, no todo al municipal
        var shipping = TaxBreakdownRules.Compute(new[] { In(1m) }, 1.15m, Rates, 2);
        Assert.Equal(new[] { (TaxBreakdownKind.Component, 0m), (TaxBreakdownKind.Component, 1m), (TaxBreakdownKind.Shipping, 1.15m) }, shipping.Select(r => (r.Kind, r.Amount)).ToArray());
        // con la exención parcial del CLIENTE sí se suma, como siempre (el envío también la lleva)
        var client = TaxBreakdownRules.Compute(new[] { new TaxBreakdownLine(1, 10.5m, 10.5m, false) }, 1.05m, Rates, 2);
        Assert.Equal(new[] { 11.55m, 0m }, client.Select(r => r.Amount).ToArray());
    }

    [Fact]
    public void I19_quickbooks_sends_the_tax_only_to_the_city_item_and_the_shipping_tax_apart()
    {
        QuickBooksTaxSource In(decimal tax) => new(1, 1m, tax, IsPeriodPartial: true);
        var s = QuickBooksTaxSplitRules.Split(1m, new[] { In(1m) }, Rates, Items, "IVU");
        Assert.Equal(new[] { ("Municipal QB", 1m) }, s.Lines.Select(l => (l.Item, l.Amount)).ToArray());
        Assert.False(s.HasUnsplit);
        var withShipping = QuickBooksTaxSplitRules.Split(2.15m, new[] { In(1m), new QuickBooksTaxSource(null, 11.5m, 1.15m, IsShipping: true) }, Rates, Items, "IVU");
        Assert.Equal(new[] { ("Municipal QB", 1m), ("IVU", 1.15m) }, withShipping.Lines.Select(l => (l.Item, l.Amount)).ToArray());
        Assert.True(withShipping.HasUnsplit);
    }

    // ---------------------------------------------------------------- textos, modelo y sección SQL

    [Fact]
    public void The_new_messages_have_their_english_and_the_reason_fits_the_column()
    {
        var loc = new MessageLocalizer();
        foreach (var m in new[] { TaxExemptionPeriodRules.ComponentNotInDefaultRateFormat, TaxExemptionPeriodRules.ComponentNotInRateFormat, TaxExemptionPeriodRules.StartedOnlyEnd,
                     TaxRules.ExemptionScopeInvalid, TaxRules.ExemptionComponentsRequired, TaxRules.ExemptionComponentInvalid, TaxRules.ExemptionTooManyComponents, TaxRules.ExemptionComponentUnknownFormat })
            Assert.True(loc.HasTranslation(m), m);
        Assert.Equal("The default rate (IVU) does not have the component «COUNTY».", loc.Localize(string.Format(TaxExemptionPeriodRules.ComponentNotInDefaultRateFormat, "IVU", "COUNTY"), "en"));
        Assert.Equal("The exemption period «Agosto» names component COUNTY, which the current rate does not have: the tax did not change.",
            loc.Localize(string.Format(TaxExemptionPeriodRules.ComponentNotInRateFormat, "Agosto", "COUNTY"), "en"));

        using var db = TenantIsolationModelTests.CreateSqlServerModelContext();
        Assert.True(TaxReasons.ExemptProductPeriodPartial.Length <= db.Model.FindEntityType(typeof(SalesOrderLine))!.FindProperty(nameof(SalesOrderLine.TaxReason))!.GetMaxLength());
        var period = db.Model.FindEntityType(typeof(TaxExemptionPeriod))!;
        Assert.Equal((20, false), (period.FindProperty(nameof(TaxExemptionPeriod.TaxScope))!.GetMaxLength()!.Value, period.FindProperty(nameof(TaxExemptionPeriod.TaxScope))!.IsNullable));
        Assert.Equal((310, true), (period.FindProperty(nameof(TaxExemptionPeriod.ComponentCodes))!.GetMaxLength()!.Value, period.FindProperty(nameof(TaxExemptionPeriod.ComponentCodes))!.IsNullable));
        Assert.Equal(TaxExemptionScopes.All, new TaxExemptionPeriod().TaxScope);
    }

    [Fact]
    public void The_sql_section_only_adds()
    {
        var code = System.Text.RegularExpressions.Regex.Replace(TaxPeriodComponentSqlTests.Section(), @"/\*.*?\*/", string.Empty, System.Text.RegularExpressions.RegexOptions.Singleline);
        Assert.Contains("ADD TaxScope NVARCHAR(20) NOT NULL CONSTRAINT DF_TaxExemptionPeriod_TaxScope DEFAULT N'ALL';", code);
        Assert.Contains("ADD ComponentCodes NVARCHAR(310) NULL;", code);
        foreach (var no in new[] { "DROP", "DELETE", "UPDATE", "MERGE", "INSERT" }) Assert.DoesNotContain(no, code, StringComparison.OrdinalIgnoreCase);
    }
}
