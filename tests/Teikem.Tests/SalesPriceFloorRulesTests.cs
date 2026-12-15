using Teikem.Domain.Sales;
using Teikem.Infrastructure.Localization;
using Xunit;

namespace Teikem.Tests;

/// <summary>2026-12-15 (requerimiento 7) — reglas puras del ajuste del vendedor por producto y cliente y su precio mínimo.</summary>
public sealed class SalesPriceFloorRulesTests
{
    [Fact]
    public void The_message_is_exact_and_has_its_english_version()
    {
        var msg = SalesPriceFloorRules.BelowMinimum("MED-1", 8m);
        Assert.Equal("El precio de MED-1 no puede ser menor que el mínimo permitido para este cliente ($8.00).", msg);
        Assert.Equal("The price of MED-1 cannot be lower than the minimum allowed for this client ($8.00).", new MessageLocalizer().Localize(msg, "en"));
        Assert.Equal("El precio de X no puede ser menor que el mínimo permitido para este cliente ($7.125).", SalesPriceFloorRules.BelowMinimum("X", 7.125m));
    }

    [Theory]
    // el precio resuelto y el que la línea ya tenía no se revisan (aunque haya mínimo)
    [InlineData("10", "10", null, "8", SalesPriceDecision.Unchanged)]
    [InlineData("7", "10", "7", "8", SalesPriceDecision.Unchanged)]
    // ajuste hacia abajo, entre el mínimo y el resuelto (extremos incluidos)
    [InlineData("9", "10", null, "8", SalesPriceDecision.Adjusted)]
    [InlineData("8", "10", null, "8", SalesPriceDecision.Adjusted)]
    // por debajo del mínimo: 400 (con o sin sales.price)
    [InlineData("7.99", "10", null, "8", SalesPriceDecision.BelowMinimum)]
    [InlineData("0", "10", null, "8", SalesPriceDecision.BelowMinimum)]
    // subir sigue pidiendo sales.price; sin mínimo, cualquier otro precio también
    [InlineData("11", "10", null, "8", SalesPriceDecision.NeedsPermission)]
    [InlineData("9", "10", null, null, SalesPriceDecision.NeedsPermission)]
    public void Decide_covers_every_case(string given, string resolved, string? previous, string? min, SalesPriceDecision expected)
        => Assert.Equal(expected, SalesPriceFloorRules.Decide(D(given)!.Value, D(resolved), D(previous), D(min)));

    private static decimal? D(string? v) => v is null ? null : decimal.Parse(v, System.Globalization.CultureInfo.InvariantCulture);

    [Fact]
    public void A_minimum_above_the_resolved_price_allows_no_adjustment()
    {
        // una oferta o la lista general salen más baratas (6) que el mínimo (8): el precio resuelto vale, pero no se puede ajustar
        Assert.False(SalesPriceFloorRules.IsAdjustable(8m, 6m));
        Assert.Equal(SalesPriceDecision.Unchanged, SalesPriceFloorRules.Decide(6m, 6m, null, 8m));
        Assert.Equal(SalesPriceDecision.BelowMinimum, SalesPriceFloorRules.Decide(7m, 6m, null, 8m));
        Assert.Equal(SalesPriceDecision.NeedsPermission, SalesPriceFloorRules.Decide(9m, 6m, null, 8m));
        Assert.True(SalesPriceFloorRules.IsAdjustable(8m, 8m));
        Assert.False(SalesPriceFloorRules.IsAdjustable(null, 8m));
        Assert.False(SalesPriceFloorRules.IsAdjustable(5m, null));
    }

    [Fact]
    public void A_product_without_price_and_a_minimum_needs_the_permission_above_the_minimum()
        => Assert.Equal(SalesPriceDecision.NeedsPermission, SalesPriceFloorRules.Decide(9m, null, null, 8m));

    [Fact]
    public void The_special_price_adjustment_is_validated()
    {
        Assert.Null(SpecialPriceRules.AdjustError(false, null, 10m, true));
        Assert.Null(SpecialPriceRules.AdjustError(false, 99m, 10m, false));   // sin ajuste no se revisa (el mínimo se borra)
        Assert.Null(SpecialPriceRules.AdjustError(true, 8m, 10m, true));
        Assert.Null(SpecialPriceRules.AdjustError(true, 10m, 10m, true));
        Assert.Equal(("minPrice", SpecialPriceRules.MinPriceRequired), SpecialPriceRules.AdjustError(true, null, 10m, true));
        Assert.Equal(("minPrice", SpecialPriceRules.MinPriceRequired), SpecialPriceRules.AdjustError(true, 0m, 10m, true));
        Assert.Equal(("minPrice", SpecialPriceRules.MinPriceAbovePrice), SpecialPriceRules.AdjustError(true, 10.01m, 10m, true));
        Assert.Equal(("allowSellerAdjust", SpecialPriceRules.AdjustOnlyForClients), SpecialPriceRules.AdjustError(true, 8m, 10m, false));
        Assert.Equal("minPrice", SpecialPriceRules.AdjustError(true, 1.00001m, 10m, true)?.Field);   // más de 4 decimales
        Assert.Null(SpecialPriceRules.StoredMinPrice(false, 8m));
        Assert.Equal(8m, SpecialPriceRules.StoredMinPrice(true, 8m));
        Assert.Equal("Indique el precio mínimo (mayor que cero) para permitir el ajuste del vendedor.", SpecialPriceRules.MinPriceRequired);
        Assert.Equal("El precio mínimo no puede ser mayor que el precio especial.", SpecialPriceRules.MinPriceAbovePrice);
    }
}
