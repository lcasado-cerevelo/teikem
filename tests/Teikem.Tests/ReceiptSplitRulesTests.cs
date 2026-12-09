using Teikem.Domain.Wms;
using Xunit;

namespace Teikem.Tests;

/// <summary>Lote 262 — reglas puras del recibo repartido: cómo se reparte lo esperado de una línea del documento entre sus líneas hermanas y los mensajes exactos.</summary>
public sealed class ReceiptSplitRulesTests
{
    private static decimal[] D(decimal expected, params (decimal Received, decimal Posted)[] siblings)
        => ReceiptSplitRules.DistributeExpected(expected, siblings).ToArray();

    [Fact]
    public void Messages_are_exact()
    {
        Assert.Equal("Indique al menos dos partes para repartir la línea.", ReceiptSplitRules.SplitPartsRequired);
        Assert.Equal("Una línea se reparte en como máximo 20 partes.", ReceiptSplitRules.SplitTooManyParts);
        Assert.Equal("El producto PS se controla por serie: sus series se capturan en una sola línea.", ReceiptSplitRules.SplitSerialNotAllowed("PS"));
        Assert.Equal(20, ReceiptSplitRules.MaxParts);
    }

    [Theory]
    [InlineData(0, ReceiptSplitRules.SplitPartsRequired)]
    [InlineData(1, ReceiptSplitRules.SplitPartsRequired)]
    [InlineData(2, null)]
    [InlineData(20, null)]
    [InlineData(21, ReceiptSplitRules.SplitTooManyParts)]
    public void Part_count_between_two_and_twenty(int count, string? error) => Assert.Equal(error, ReceiptSplitRules.ValidatePartCount(count));

    [Fact]
    public void Exact_split_leaves_no_variance_in_any_sibling()
    {
        Assert.Equal(new[] { 60m, 40m }, D(100m, (60m, 0m), (40m, 0m)));
        Assert.Equal(new[] { 100m }, D(100m, (100m, 0m)));
    }

    [Fact]
    public void Shortage_goes_to_the_last_sibling()
    {
        Assert.Equal(new[] { 60m, 40m }, D(100m, (60m, 0m), (30m, 0m)));     // la segunda recibió 30 de 40: faltan 10 ahí
        Assert.Equal(new[] { 0m, 100m }, D(100m, (0m, 0m), (0m, 0m)));       // nada recibido: todo lo esperado a la última
    }

    [Fact]
    public void Overage_shows_on_the_siblings_that_received_more()
    {
        Assert.Equal(new[] { 60m, 40m }, D(100m, (60m, 0m), (50m, 0m)));     // la segunda recibió 10 de más
        Assert.Equal(new[] { 100m, 0m }, D(100m, (100m, 0m), (20m, 0m)));    // una hermana con esperado 0 entra como sobrante
    }

    [Fact]
    public void Posted_quantities_are_covered_first()
    {
        // la segunda ya asentó 50 en una tanda: se le cubre primero, aunque la primera vaya antes en el orden
        Assert.Equal(new[] { 50m, 50m }, D(100m, (80m, 0m), (50m, 50m)));
        Assert.Equal(new[] { 60m, 40m }, D(100m, (60m, 60m), (40m, 0m)));
    }

    [Theory]
    [InlineData(100, new[] { 60, 40 })]
    [InlineData(100, new[] { 10, 10, 10 })]
    [InlineData(5, new[] { 3, 9, 0, 2 })]
    [InlineData(0, new[] { 3, 2 })]
    public void The_shares_always_add_up_to_what_the_document_expects_and_are_never_negative(int expected, int[] received)
    {
        var shares = D(expected, received.Select(r => ((decimal)r, 0m)).ToArray());
        Assert.Equal((decimal)expected, shares.Sum());
        Assert.All(shares, s => Assert.True(s >= 0m));
        // sin sobrante si lo recibido no pasa de lo esperado
        if (received.Sum() <= expected) Assert.All(shares.Zip(received), x => Assert.True(x.Second <= x.First));
    }

    [Fact]
    public void No_siblings_returns_nothing() => Assert.Empty(ReceiptSplitRules.DistributeExpected(10m, Array.Empty<(decimal, decimal)>()));
}
