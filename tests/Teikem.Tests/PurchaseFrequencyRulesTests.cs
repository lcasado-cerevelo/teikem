using Teikem.Domain.Sales;
using Teikem.Infrastructure.Localization;
using Xunit;
using F = Teikem.Domain.Sales.PurchaseFrequencyRules;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 14) — frecuencia de compra: ventana de 3/6/12 meses, promedio de días entre compras (con dos días o más), la última compra de cualquier
/// fecha, el total, las adiciones que no son otra compra y el límite del historial importado para no contar dos veces.
/// </summary>
public class PurchaseFrequencyRulesTests
{
    private static readonly DateOnly Today = new(2026, 12, 15);
    private static DateOnly Day(int m, int d, int y = 2026) => new(y, m, d);

    [Theory]
    [InlineData(null, 6)]
    [InlineData(3, 3)]
    [InlineData(6, 6)]
    [InlineData(12, 12)]
    [InlineData(1, null)]
    [InlineData(0, null)]
    [InlineData(24, null)]
    public void Only_3_6_or_12_months(int? given, int? expected) => Assert.Equal(expected, F.NormalizeMonths(given));

    [Fact]
    public void The_window_includes_today_and_has_exactly_n_months()
    {
        Assert.Equal((Day(9, 16), Today), F.Window(Today, 3));
        Assert.Equal((Day(6, 16), Today), F.Window(Today, 6));
        Assert.Equal((Day(12, 16, 2025), Today), F.Window(Today, 12));
    }

    [Fact]
    public void Average_days_between_purchases_last_purchase_and_total()
    {
        var (from, to) = F.Window(Today, 3);
        var events = new[]
        {
            new PurchaseEvent(Day(10, 1), 100m, false), new PurchaseEvent(Day(10, 31), 50.5m, false), new PurchaseEvent(Day(11, 30), 25m, true),
            new PurchaseEvent(Day(11, 30), 10m, false),   // dos compras el mismo día: dos órdenes, un día
            new PurchaseEvent(Day(8, 1), 999m, false),     // fuera de la ventana: no cuenta en el total
        };
        var f = F.Compute(events, from, to);
        Assert.Equal(4, f.OrderCount);
        Assert.Equal(3, f.PurchaseDays);
        Assert.Equal(30m, f.AvgDaysBetween);   // (30-nov - 1-oct) = 60 días / 2 intervalos
        Assert.True(f.EnoughData);
        Assert.Equal(Day(10, 1), f.FirstPurchase);
        Assert.Equal(Day(11, 30), f.LastPurchase);
        Assert.Equal(15, f.DaysSinceLast);
        Assert.Equal(185.5m, f.TotalAmount);
        Assert.Equal(3, f.TeikemOrders);
        Assert.Equal(1, f.HistoryOrders);
    }

    [Fact]
    public void With_one_purchase_day_there_is_not_enough_data()
    {
        var (from, to) = F.Window(Today, 6);
        var f = F.Compute(new[] { new PurchaseEvent(Day(12, 1), 10m, false), new PurchaseEvent(Day(12, 1), 5m, false) }, from, to);
        Assert.Equal(2, f.OrderCount);
        Assert.Null(f.AvgDaysBetween);
        Assert.False(f.EnoughData);
        Assert.Equal(14, f.DaysSinceLast);
    }

    [Fact]
    public void Without_purchases_in_the_window_the_last_purchase_comes_from_before()
    {
        var (from, to) = F.Window(Today, 3);
        var f = F.Compute(Array.Empty<PurchaseEvent>(), from, to, lastEver: Day(3, 2));
        Assert.Equal(0, f.OrderCount);
        Assert.Equal(0m, f.TotalAmount);
        Assert.Null(f.AvgDaysBetween);
        Assert.Equal(Day(3, 2), f.LastPurchase);
        Assert.Equal(288, f.DaysSinceLast);
        var never = F.Compute(Array.Empty<PurchaseEvent>(), from, to);
        Assert.Null(never.LastPurchase);
        Assert.Null(never.DaysSinceLast);
    }

    [Fact]
    public void An_addition_adds_to_the_total_but_is_not_another_purchase()
    {
        var (from, to) = F.Window(Today, 3);
        var f = F.Compute(new[]
        {
            new PurchaseEvent(Day(11, 1), 100m, false), new PurchaseEvent(Day(11, 20), 40m, false, CountsAsOrder: false),
            new PurchaseEvent(Day(12, 1), 60m, false),
        }, from, to);
        Assert.Equal(2, f.OrderCount);
        Assert.Equal(2, f.PurchaseDays);
        Assert.Equal(30m, f.AvgDaysBetween);
        Assert.Equal(200m, f.TotalAmount);
        Assert.Equal(Day(12, 1), f.LastPurchase);
    }

    [Fact]
    public void The_history_counts_only_before_the_cutoff_and_before_the_first_teikem_order()
    {
        Assert.Null(F.HistoryLimit(null, null));
        Assert.Equal(Day(10, 1), F.HistoryLimit(Day(10, 1), null));
        Assert.Equal(Day(9, 5), F.HistoryLimit(null, Day(9, 5)));
        Assert.Equal(Day(9, 5), F.HistoryLimit(Day(10, 1), Day(9, 5)));
        Assert.Equal(Day(10, 1), F.HistoryLimit(Day(10, 1), Day(11, 5)));
        Assert.True(F.HistoryCounts(Day(9, 4), Day(9, 5)));
        Assert.False(F.HistoryCounts(Day(9, 5), Day(9, 5)));   // el día del primer pedido ya es de Teikem
        Assert.True(F.HistoryCounts(Day(12, 1), null));
    }

    [Fact]
    public void The_messages_are_exact_and_have_their_english_version()
    {
        var en = new MessageLocalizer();
        Assert.Equal("La ventana de la frecuencia de compra debe ser de 3, 6 o 12 meses.", F.MonthsInvalidMessage);
        Assert.Equal("The purchase frequency window must be 3, 6 or 12 months.", en.Localize(F.MonthsInvalidMessage, "en"));
        Assert.Equal("Up to 500 clients can be queried at once.", en.Localize(F.TooManyClientsMessage, "en"));
        Assert.Equal("Enter at least one client.", en.Localize(F.ClientsRequiredMessage, "en"));
    }
}
