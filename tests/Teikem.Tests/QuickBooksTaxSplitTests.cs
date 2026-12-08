using System.Globalization;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Tax;
using Xunit;

namespace Teikem.Tests;

// Lote 259: IIF de QuickBooks con el IVU por componente — reglas PURAS del reparto (QuickBooksTaxSplitRules) y del escritor (una SPL por ítem de impuesto, cada
// transacción cuadra a 0.00 y, sin mapa, el archivo queda idéntico al de antes del lote).
public sealed class QuickBooksTaxSplitTests
{
    private const string Estatal = "Sales Tax Estatal";
    private const string Municipal = "Sales Tax Municipal";
    private const string Fallback = "IVU";

    /// <summary>La tasa de la compañía de Luis: IVU 11.5 % = estatal 10.5 % + municipal 1 %; la 2 es otra tasa (solo estatal 7 %).</summary>
    private static readonly IReadOnlyDictionary<int, TaxRateInfo> Rates = new Dictionary<int, TaxRateInfo>
    {
        [1] = new(1, "IVU", "IVU", 11.5m, new[] { new TaxComponentInfo("STATE", "IVU estatal", 10.5m), new TaxComponentInfo("CITY", "IVU municipal", 1m) }),
        [2] = new(2, "IVU7", "IVU 7", 7m, new[] { new TaxComponentInfo("STATE", "IVU estatal", 7m) }),
        [3] = new(3, "PLANO", "IVU sin componentes", 11.5m, Array.Empty<TaxComponentInfo>()),
    };

    private static readonly IReadOnlyDictionary<string, string> Map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) { ["STATE"] = Estatal, ["CITY"] = Municipal };

    private static QuickBooksTaxSource Line(decimal tax, decimal pct = 11.5m, int? rate = 1, bool shipping = false, bool manual = false) => new(rate, pct, tax, shipping, manual);

    private static QuickBooksTaxSplit Split(decimal invoiceTax, IReadOnlyDictionary<string, string>? map = null, params QuickBooksTaxSource[] lines)
        => QuickBooksTaxSplitRules.Split(invoiceTax, lines, Rates, map ?? Map, Fallback);

    private static (string, decimal)[] Pairs(QuickBooksTaxSplit s) => s.Lines.Select(l => (l.Item, l.Amount)).ToArray();

    // ---------------------------------------------------------------- reparto por componente

    [Fact]
    public void State_and_city_go_each_to_its_own_item()
    {
        var s = Split(2.30m, null, Line(2.30m));   // 2 × 10.00 al 11.5 %
        Assert.Equal(new[] { (Estatal, 2.10m), (Municipal, 0.20m) }, Pairs(s));
        Assert.False(s.HasUnsplit);
    }

    [Fact]
    public void A_client_exempt_from_the_city_component_pays_only_the_state_line()
    {
        var s = Split(2.10m, null, Line(2.10m, 10.5m));   // exención municipal: la línea cobra 10.5 %
        Assert.Equal(new[] { (Estatal, 2.10m) }, Pairs(s));
        Assert.False(s.HasUnsplit);
    }

    [Fact]
    public void A_fully_exempt_invoice_has_no_tax_lines()
    {
        Assert.Empty(Split(0m, null, Line(0m, 0m)).Lines);
        Assert.Empty(Split(0m, null).Lines);
        Assert.Empty(QuickBooksTaxSplitRules.Split(0m, Array.Empty<QuickBooksTaxSource>(), Rates, new Dictionary<string, string>(), Fallback).Lines);
    }

    [Fact]
    public void A_partial_map_sends_the_unmapped_component_to_the_usual_tax_item_without_calling_it_unsplit()
    {
        var onlyState = new Dictionary<string, string> { ["STATE"] = Estatal };
        var s = Split(2.30m, onlyState, Line(2.30m));
        Assert.Equal(new[] { (Estatal, 2.10m), (Fallback, 0.20m) }, Pairs(s));
        Assert.False(s.HasUnsplit);
    }

    [Fact]
    public void Without_a_map_the_whole_tax_goes_in_one_line_with_the_usual_item()
    {
        var s = QuickBooksTaxSplitRules.Split(2.30m, new[] { Line(2.30m) }, Rates, new Dictionary<string, string>(), Fallback);
        Assert.Equal(new[] { (Fallback, 2.30m) }, Pairs(s));
        Assert.False(s.HasUnsplit);
    }

    [Fact]
    public void The_shipping_tax_joins_the_single_rate_of_the_products_and_is_split_too()
    {
        // productos 20.00 → 2.30; envío 5.00 → 0.58 (la línea del envío no guarda tasa): 2.88 = 2.63 estatal + 0.25 municipal
        var s = Split(2.88m, null, Line(2.30m), Line(0.58m, 11.6m, rate: null, shipping: true));
        Assert.Equal(new[] { (Estatal, 2.63m), (Municipal, 0.25m) }, Pairs(s));
        Assert.Equal(2.88m, s.Lines.Sum(l => l.Amount));
        Assert.False(s.HasUnsplit);
    }

    [Fact]
    public void The_shipping_tax_with_several_product_rates_goes_unsplit_with_the_usual_item()
    {
        // dos grupos (11.5 % y 10.5 % por una exención municipal en una línea): no se sabe de qué tasa es el envío
        var s = Split(4.98m, null, Line(2.30m), Line(2.10m, 10.5m), Line(0.58m, 11.6m, rate: null, shipping: true));
        Assert.Equal(new[] { (Estatal, 4.20m), (Municipal, 0.20m), (Fallback, 0.58m) }, Pairs(s));
        Assert.True(s.HasUnsplit);
    }

    [Fact]
    public void A_kit_line_is_split_like_any_other_line()
    {
        // 2 kits a 41.94 = 83.88 al 11.5 % = 9.65 → 8.81 estatal (8.8109) + 0.84 municipal (0.8391)
        var s = Split(9.65m, null, Line(9.65m));
        Assert.Equal(new[] { (Estatal, 8.81m), (Municipal, 0.84m) }, Pairs(s));
    }

    [Fact]
    public void Cents_are_rounded_with_the_largest_remainder_and_none_is_lost_or_invented()
    {
        // tres líneas de 1.00 al 11.5 % = 0.12 cada una (0.115 redondeado): 0.36 → 0.3287 estatal y 0.0313 municipal; el centavo que sobra va al de mayor residuo
        var s = Split(0.36m, null, Line(0.12m), Line(0.12m), Line(0.12m));
        Assert.Equal(new[] { (Estatal, 0.33m), (Municipal, 0.03m) }, Pairs(s));

        // muchas facturas de montos «feos»: la suma de las líneas es SIEMPRE el IVU de la factura y ningún monto se va a más de 2 decimales
        for (var cents = 1; cents <= 3000; cents += 7)
        {
            var tax = cents / 100m;
            var split = Split(tax, null, Line(tax));
            Assert.Equal(tax, split.Lines.Sum(l => l.Amount));
            Assert.All(split.Lines, l => Assert.Equal(Math.Round(l.Amount, 2), l.Amount));
        }
    }

    [Fact]
    public void Two_rates_with_the_same_component_code_add_up_in_the_same_item()
    {
        // 2.30 de la tasa 11.5 % y 0.70 de una tasa de solo estatal 7 %: estatal = 2.10 + 0.70
        var s = Split(3.00m, null, Line(2.30m), Line(0.70m, 7m, rate: 2));
        Assert.Equal(new[] { (Estatal, 2.80m), (Municipal, 0.20m) }, Pairs(s));
    }

    [Fact]
    public void A_manual_tax_or_a_line_without_a_known_breakdown_goes_whole_with_the_usual_item()
    {
        var manual = Split(0.60m, null, Line(0.60m, 1m, manual: true));   // IVU manual del 1 %
        Assert.Equal(new[] { (Fallback, 0.60m) }, Pairs(manual));
        Assert.True(manual.HasUnsplit);

        var mixed = Split(2.90m, null, Line(2.30m), Line(0.60m, 1m, manual: true));
        Assert.Equal(new[] { (Estatal, 2.10m), (Municipal, 0.20m), (Fallback, 0.60m) }, Pairs(mixed));
        Assert.True(mixed.HasUnsplit);

        // un IVU manual igual a la tasa (11.5 %) también va sin desglose: lo manual no se reparte
        Assert.Equal(new[] { (Fallback, 2.30m) }, Pairs(Split(2.30m, null, Line(2.30m, manual: true))));

        Assert.Equal(new[] { (Fallback, 1.00m) }, Pairs(Split(1.00m, null, Line(1.00m, 5m))));               // 5 % de una tasa 11.5: ningún subconjunto lo explica
        Assert.Equal(new[] { (Fallback, 2.40m) }, Pairs(Split(2.40m, null, Line(2.40m, 12m))));              // más que la tasa
        Assert.Equal(new[] { (Fallback, 2.30m) }, Pairs(Split(2.30m, null, Line(2.30m, rate: null))));       // sin tasa
        Assert.Equal(new[] { (Fallback, 2.30m) }, Pairs(Split(2.30m, null, Line(2.30m, rate: 3))));          // tasa sin componentes
        Assert.Equal(new[] { (Fallback, 2.30m) }, Pairs(Split(2.30m, null, Line(2.30m, rate: 99))));         // tasa que no se encontró
        Assert.True(Split(2.30m, null, Line(2.30m, rate: null)).HasUnsplit);
    }

    [Fact]
    public void When_the_lines_do_not_add_up_to_the_invoice_tax_everything_goes_with_the_usual_item()
    {
        // factura armada sin el IVU en las líneas (o vieja): como antes del lote
        var s = Split(2.30m, null, Line(0m), Line(0m));
        Assert.Equal(new[] { (Fallback, 2.30m) }, Pairs(s));
        Assert.True(s.HasUnsplit);
    }

    [Fact]
    public void The_same_item_for_two_components_is_one_line()
    {
        var one = new Dictionary<string, string> { ["STATE"] = "Sales Tax PR", ["CITY"] = "sales tax pr" };
        Assert.Equal(new[] { ("Sales Tax PR", 2.30m) }, Pairs(Split(2.30m, one, Line(2.30m))));

        // un componente mapeado al MISMO nombre del ítem de siempre se suma a esa línea (y no cuenta como «sin desglose»)
        var same = new Dictionary<string, string> { ["STATE"] = Estatal, ["CITY"] = "ivu" };
        var s = Split(2.30m, same, Line(2.30m));
        Assert.Equal(new[] { (Estatal, 2.10m), (Fallback, 0.20m) }, Pairs(s));
        Assert.False(s.HasUnsplit);
    }

    // ---------------------------------------------------------------- el escritor

    private const string Tab = "\t";
    private static string R(params string[] cells) => string.Join(Tab, cells) + "\r\n";

    private static readonly string InvoiceHeaders =
        R("!TRNS", "TRNSID", "TRNSTYPE", "DATE", "ACCNT", "NAME", "AMOUNT", "DOCNUM", "MEMO", "CLEAR", "TOPRINT", "NAMEISTAXABLE", "DUEDATE", "TERMS")
        + R("!SPL", "SPLID", "TRNSTYPE", "DATE", "ACCNT", "NAME", "AMOUNT", "DOCNUM", "MEMO", "CLEAR", "QNTY", "PRICE", "INVITEM", "TAXABLE", "EXTRA")
        + R("!ENDTRNS");

    private static QuickBooksInvoice Invoice(decimal tax, IReadOnlyList<QuickBooksTaxLine>? taxLines, params QuickBooksInvoiceLine[] lines) => new(
        "FAC-00001", new DateOnly(2026, 11, 2), new DateOnly(2026, 12, 2), "Farmacia Central", "Net 30", "OV-00012",
        lines.Length == 0 ? new[] { new QuickBooksInvoiceLine("MED-1", "Guantes", 2m, 10m, true) } : lines, tax, taxLines);

    private static string Write(params QuickBooksInvoice[] invoices)
        => QuickBooksIifWriter.Write(QuickBooksAccounts.Defaults, Array.Empty<QuickBooksItem>(), Array.Empty<QuickBooksCustomer>(), invoices);

    /// <summary>Cada transacción del archivo cuadra a 0.00 (TRNS + sus SPL) y devuelve los montos de impuesto (las SPL con EXTRA = AUTOSTAX) por factura.</summary>
    internal static Dictionary<string, List<(string Item, decimal Amount)>> AssertBalanced(string iif)
    {
        var taxes = new Dictionary<string, List<(string, decimal)>>();
        decimal? sum = null;
        string? doc = null;
        foreach (var row in iif.Split("\r\n", StringSplitOptions.RemoveEmptyEntries).Select(r => r.Split('\t')))
        {
            switch (row[0])
            {
                case "TRNS":
                    Assert.Null(sum);
                    sum = decimal.Parse(row[6], CultureInfo.InvariantCulture);
                    doc = row[7];
                    taxes[doc] = new List<(string, decimal)>();
                    break;
                case "SPL":
                    Assert.NotNull(sum);
                    sum += decimal.Parse(row[6], CultureInfo.InvariantCulture);
                    if (row.Length > 14 && row[14] == "AUTOSTAX") taxes[doc!].Add((row[12], -decimal.Parse(row[6], CultureInfo.InvariantCulture)));
                    break;
                case "ENDTRNS":
                    Assert.Equal(0.00m, sum);
                    sum = null;
                    break;
            }
        }
        Assert.Null(sum);
        return taxes;
    }

    [Fact]
    public void An_invoice_with_the_map_carries_one_tax_line_per_item_and_balances_to_zero()
    {
        var iif = Write(Invoice(2.30m, new[] { new QuickBooksTaxLine(Estatal, 2.10m), new QuickBooksTaxLine(Municipal, 0.20m) }));
        var expected = InvoiceHeaders
            + R("TRNS", "", "INVOICE", "11/02/2026", "Accounts Receivable", "Farmacia Central", "22.30", "FAC-00001", "OV-00012", "N", "N", "Y", "12/02/2026", "Net 30")
            + R("SPL", "", "INVOICE", "11/02/2026", "Sales", "", "-20.00", "FAC-00001", "Guantes", "N", "-2", "10.00", "MED-1", "Y", "")
            + R("SPL", "", "INVOICE", "11/02/2026", "Sales Tax Payable", "", "-2.10", "FAC-00001", Estatal, "N", "", "", Estatal, "N", "AUTOSTAX")
            + R("SPL", "", "INVOICE", "11/02/2026", "Sales Tax Payable", "", "-0.20", "FAC-00001", Municipal, "N", "", "", Municipal, "N", "AUTOSTAX")
            + R("ENDTRNS");
        Assert.Equal(expected, iif);
        Assert.Equal(new[] { (Estatal, 2.10m), (Municipal, 0.20m) }, AssertBalanced(iif)["FAC-00001"]);
    }

    [Fact]
    public void Without_the_map_the_file_is_identical_to_the_one_before_the_batch()
    {
        // el archivo exacto de antes del lote (QuickBooksIifWriterTests): una sola línea de IVU con el ítem de Ajustes
        var before = InvoiceHeaders
            + R("TRNS", "", "INVOICE", "11/02/2026", "Accounts Receivable", "Farmacia Central", "22.30", "FAC-00001", "OV-00012", "N", "N", "Y", "12/02/2026", "Net 30")
            + R("SPL", "", "INVOICE", "11/02/2026", "Sales", "", "-20.00", "FAC-00001", "Guantes", "N", "-2", "10.00", "MED-1", "Y", "")
            + R("SPL", "", "INVOICE", "11/02/2026", "Sales Tax Payable", "", "-2.30", "FAC-00001", "IVU", "N", "", "", "IVU", "N", "AUTOSTAX")
            + R("ENDTRNS");
        Assert.Equal(before, Write(Invoice(2.30m, null)));
        Assert.Equal(before, Write(Invoice(2.30m, Array.Empty<QuickBooksTaxLine>())));
        Assert.Equal(before, Write(Invoice(2.30m, new[] { new QuickBooksTaxLine("IVU", 2.30m) })));   // todo con el ítem de siempre = lo mismo
        var split = QuickBooksTaxSplitRules.Split(2.30m, new[] { Line(2.30m) }, Rates, new Dictionary<string, string>(), QuickBooksAccounts.Defaults.TaxItem);
        Assert.Equal(before, Write(Invoice(2.30m, split.Lines)));
    }

    [Fact]
    public void The_writer_merges_repeated_items_and_puts_any_difference_in_the_usual_item_so_it_always_balances()
    {
        var taxes = QuickBooksIifWriter.TaxLines(QuickBooksAccounts.Defaults, Invoice(2.30m, new[]
        {
            new QuickBooksTaxLine(Estatal, 1.00m), new QuickBooksTaxLine("sales tax estatal", 1.10m), new QuickBooksTaxLine(Municipal, 0.10m),
        }));
        Assert.Equal(new[] { (Estatal, 2.10m), (Municipal, 0.10m), ("IVU", 0.10m) }, taxes.Select(t => (t.Item, t.Amount)).ToArray());
        Assert.Empty(QuickBooksIifWriter.TaxLines(QuickBooksAccounts.Defaults, Invoice(0m, new[] { new QuickBooksTaxLine(Estatal, 1m) })));   // IVU 0 = sin líneas

        // de más: la diferencia (negativa) va en el ítem de siempre y el archivo sigue cuadrando
        var iif = Write(Invoice(2.30m, new[] { new QuickBooksTaxLine(Estatal, 2.10m), new QuickBooksTaxLine(Municipal, 0.25m) }));
        Assert.Equal(2.30m, AssertBalanced(iif)["FAC-00001"].Sum(t => t.Amount));
    }

    [Fact]
    public void A_kit_with_shipping_and_tax_by_component_balances_to_zero()
    {
        // 2 kits (83.88) + envío 5.00; IVU de los kits 9.65 y del envío 0.58 = 10.23 → 9.34 estatal + 0.89 municipal
        var kit = new QuickBooksInvoiceLine("OFERTA1", "Oferta 1", 2m, 41.94m, true, new[]
        {
            new QuickBooksKitPart("52800", "Tirillas", 6m, 6.99m),
            new QuickBooksKitPart("070120", "Monitor", 1m, 7.99m),
        });
        var shipping = new QuickBooksInvoiceLine("Shipping", "Envío OV-00012", 1m, 5m, true);
        var split = Split(10.23m, null, Line(9.65m), Line(0.58m, 11.6m, rate: null, shipping: true));
        Assert.Equal(new[] { (Estatal, 9.34m), (Municipal, 0.89m) }, Pairs(split));
        var iif = Write(Invoice(10.23m, split.Lines, kit, shipping));
        Assert.Contains("\t99.11\t", iif);   // TRNS: 83.88 + 5.00 + 10.23
        Assert.Equal(new[] { (Estatal, 9.34m), (Municipal, 0.89m) }, AssertBalanced(iif)["FAC-00001"]);
    }
}
