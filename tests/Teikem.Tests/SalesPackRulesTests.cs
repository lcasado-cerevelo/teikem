using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence.Scripts;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 6 del plan de ventas y rutas) — venta por paquete: la regla pura de múltiplos (SalesPackRules) con su mensaje exacto y su traducción,
/// el paso del + / −, la casilla «Se vende solo por paquete» del producto (ProductRules), el sí/no de la importación, la sección idempotente de update.sql y que
/// los contratos la lleven como campos opcionales al final.
/// </summary>
public sealed class SalesPackRulesTests
{
    private const string Marker = "2026-12-15 — Venta por paquete";

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección «Venta por paquete» en logistica-db-update.sql.");
        var start = sql.LastIndexOf("/* ----", at, StringComparison.Ordinal);
        var next = sql.IndexOf("\n/* ----", at, StringComparison.Ordinal);
        return next < 0 ? sql[start..] : sql[start..next];
    }

    [Theory]
    [InlineData("6", "6", true)]
    [InlineData("12", "6", true)]
    [InlineData("18", "6", true)]
    [InlineData("2", "6", false)]
    [InlineData("7", "6", false)]
    [InlineData("1.5", "0.5", true)]
    [InlineData("1.4999", "0.5", true)]   // a 3 decimales es 1.500
    [InlineData("1.499", "0.5", false)]
    [InlineData("2.25", "0.75", true)]
    [InlineData("10", "2.5", true)]
    [InlineData("11", "2.5", false)]
    public void A_quantity_is_a_multiple_of_the_pack_with_three_decimals(string qty, string pack, bool expected)
        => Assert.Equal(expected, SalesPackRules.IsMultiple(decimal.Parse(qty, System.Globalization.CultureInfo.InvariantCulture), decimal.Parse(pack, System.Globalization.CultureInfo.InvariantCulture)));

    [Fact]
    public void Without_a_pack_everything_is_a_multiple()
    {
        Assert.True(SalesPackRules.IsMultiple(7m, null));
        Assert.True(SalesPackRules.IsMultiple(7m, 0m));
        Assert.True(SalesPackRules.IsMultiple(7m, -6m));
    }

    [Fact]
    public void Only_a_product_sold_by_pack_is_checked_with_the_exact_message()
    {
        Assert.Null(SalesPackRules.ValidateMultiple(2m, sellByPack: false, 6m, "MED-1"));   // el empaque solo es informativo
        Assert.Null(SalesPackRules.ValidateMultiple(2m, sellByPack: true, null, "MED-1"));
        Assert.Null(SalesPackRules.ValidateMultiple(12m, sellByPack: true, 6m, "MED-1"));
        Assert.Equal("La cantidad de MED-1 debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.",
            SalesPackRules.ValidateMultiple(2m, sellByPack: true, 6m, "MED-1"));
        Assert.Equal("La cantidad de G-9 debe ser múltiplo de 0.5 (paquete de 0.5 unidades). Por ejemplo: 0.5, 1, 1.5.",
            SalesPackRules.ValidateMultiple(0.7m, sellByPack: true, 0.500m, "G-9"));
    }

    [Fact]
    public void The_message_is_translated_to_english()
    {
        var en = new MessageLocalizer();
        Assert.Equal("The quantity of MED-1 must be a multiple of 6 (pack of 6 units). For example: 6, 12, 18.",
            en.Localize(SalesPackRules.NotMultiple("MED-1", 6m), MessageLocalizer.English));
        Assert.Equal("Specify how many units the sale pack contains.", en.Localize(SalesPackRules.SalePackQtyRequired, MessageLocalizer.English));
        Assert.Equal("Units per sale pack must be a number greater than 0 (up to 3 decimals).", en.Localize(SalesPackRules.SalePackQtyInvalid, MessageLocalizer.English));
        Assert.Equal("Check \"Sold by pack only\" to specify the units per sale pack.", en.Localize(SalesPackRules.SalePackQtyWithoutRule, MessageLocalizer.English));
        Assert.Equal("Indicate whether it is sold by pack only with YES or NO (also 1 or 0).", en.Localize(ProductRules.SellByPackInvalid, MessageLocalizer.English));
    }

    [Theory]
    [InlineData(0, 1, 6)]
    [InlineData(6, 1, 12)]
    [InlineData(7, 1, 12)]
    [InlineData(12, -1, 6)]
    [InlineData(7, -1, 6)]
    [InlineData(6, -1, 0)]
    [InlineData(0, -1, 0)]
    public void The_stepper_jumps_by_pack(int current, int delta, int expected)
        => Assert.Equal(expected, SalesPackRules.Step(current, 6m, delta));

    [Fact]
    public void The_stepper_without_pack_goes_one_by_one()
    {
        Assert.Equal(3m, SalesPackRules.Step(2m, null, 1));
        Assert.Equal(1m, SalesPackRules.Step(2m, null, -1));
        Assert.Equal(1.5m, SalesPackRules.Step(1.2m, 0.5m, 1));
    }

    [Fact]
    public void V7_sell_by_pack_needs_its_own_quantity()
    {
        Assert.Equal("Indique cuántas unidades trae el paquete de venta.", SalesPackRules.SalePackQtyError(null));
        Assert.Equal("Las unidades del paquete de venta deben ser un número mayor que 0 (hasta 3 decimales).", SalesPackRules.SalePackQtyError(0m));
        foreach (var bad in new[] { -1m, 1.2345m, 10_000_000_000m }) Assert.Equal(SalesPackRules.SalePackQtyInvalid, SalesPackRules.SalePackQtyError(bad));
        foreach (var ok in new[] { 0.5m, 6m, 12.125m }) Assert.Null(SalesPackRules.SalePackQtyError(ok));

        // encendida sin cantidad o con una que no vale: 400 en salePackQty
        Assert.Equal((null, ("salePackQty", SalesPackRules.SalePackQtyRequired)), SalesPackRules.FinalRule(null, true, null));
        Assert.Equal((null, ("salePackQty", SalesPackRules.SalePackQtyInvalid)), SalesPackRules.FinalRule(6m, true, 0m));
        // la cantidad sola, con el precio suelto: no se pierde en silencio
        Assert.Equal((null, ("sellByPack", SalesPackRules.SalePackQtyWithoutRule)), SalesPackRules.FinalRule(null, null, 6m));
    }

    [Fact]
    public void The_final_rule_keeps_what_does_not_come_and_an_old_client_uses_the_receiving_pack()
    {
        Assert.Equal((6m, null), SalesPackRules.FinalRule(6m, null, null));       // sin cambio
        Assert.Equal((8m, null), SalesPackRules.FinalRule(6m, null, 8m));         // solo la cantidad
        Assert.Equal((6m, null), SalesPackRules.FinalRule(null, true, 6m));       // se enciende
        Assert.Equal((null, null), SalesPackRules.FinalRule(6m, false, null));    // se apaga: borra la cantidad
        Assert.Equal((null, null), SalesPackRules.FinalRule(6m, false, 0m));      // y no revisa lo que mandó
        // un cliente anterior: sellByPack true sin salePackQty = el empaque de recibo; si ya tenía regla, la suya
        Assert.Equal((12m, null), SalesPackRules.FinalRule(null, true, null, fallback: 12m));
        Assert.Equal((6m, null), SalesPackRules.FinalRule(6m, true, null, fallback: 12m));
        Assert.Equal((4m, null), SalesPackRules.FinalRule(null, true, 4m, fallback: 12m));
        Assert.Equal((null, null), SalesPackRules.FinalRule(null, null, null, fallback: 12m));   // tener empaque no enciende nada
    }

    [Theory]
    [InlineData("", true, null)]
    [InlineData("  ", true, null)]
    [InlineData("sí", true, true)]
    [InlineData("SI", true, true)]
    [InlineData("yes", true, true)]
    [InlineData("1", true, true)]
    [InlineData("True", true, true)]
    [InlineData("x", true, true)]
    [InlineData("no", true, false)]
    [InlineData("0", true, false)]
    [InlineData("false", true, false)]
    [InlineData("tal vez", false, null)]
    public void The_import_reads_yes_or_no(string text, bool ok, bool? expected)
    {
        Assert.Equal(ok, ProductRules.TryYesNo(text, out var value));
        Assert.Equal(expected, value);
    }

    [Fact]
    public void The_import_and_export_know_the_field()
    {
        Assert.Contains(ProductImportFields.SellByPack, ProductImportFields.All);
        Assert.Equal("sellByPack", ProductImportFields.Canonical("SELLBYPACK"));
        Assert.Contains(ProductImportFields.SalePackQty, ProductImportFields.All);
    }

    [Fact]
    public void The_section_adds_the_column_with_default_and_the_check_idempotently()
    {
        var code = Section();
        Assert.Contains("IF COL_LENGTH(N'dbo.Product', N'SellByPack') IS NULL", code);
        Assert.Contains("ALTER TABLE dbo.Product ADD SellByPack BIT NOT NULL CONSTRAINT DF_Product_SellByPack DEFAULT 0;", code);
        Assert.Contains("IF OBJECT_ID(N'dbo.CK_Product_SellByPack', N'C') IS NULL", code);
        Assert.Contains("CHECK (SellByPack = 0 OR (PackQty IS NOT NULL AND PackQty > 0))", code);
        foreach (var word in new[] { "DELETE ", "DROP ", "UPDATE dbo.", "WHEN MATCHED" })
            Assert.DoesNotContain(word, code, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void The_contracts_carry_it_as_optional_fields_at_the_end()
    {
        Assert.Null(new ProductCreateRequest("S", "N").SellByPack);
        Assert.True(new ProductCreateRequest("S", "N", SellByPack: true).SellByPack);
        Assert.Null(new ProductPatchRequest().SellByPack);
        var item = new SalesCatalogItemDto(Guid.NewGuid(), "S", "N", null, false, false, false, null, null, 1m, "PRODUCT", null, null, 1m, null);
        Assert.Null(item.PackQty);
        Assert.False(item.SellByPack);
        Assert.True((item with { PackQty = 6m, SellByPack = true }).SellByPack);
    }
}
