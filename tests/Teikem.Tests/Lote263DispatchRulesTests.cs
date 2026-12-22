using Teikem.Domain.Common;
using Teikem.Domain.Fleet;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Localization;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 263 — reglas puras del despacho por orden: día de despacho con la hora de corte INCLUSIVE, Metro sin corte, sin zona, sábado, feriados (también recurrentes),
/// otra zona horaria; la clasificación «Sale hoy» / «Sale después»; el orden del tablero; las validaciones (modo, hora de corte, zona forzada) y la zona de la orden
/// (recogida sin zona, la forzada gana). Puerto Rico es UTC−4 todo el año: 15:00 UTC = 11:00 en Puerto Rico.
/// </summary>
public sealed class Lote263DispatchRulesTests
{
    private static readonly TimeZoneInfo Pr = LocalDay.DefaultZone;
    private static readonly TimeOnly Isla = new(11, 0);
    private const byte MonToFri = 62;

    private static DateTime Utc(int day, int hour, int minute = 0, int second = 0) => new(2026, 12, day, hour, minute, second, DateTimeKind.Utc);
    private static DateOnly D(int month, int day) => new(2026, month, day);

    // ---------------------------------------------------------------- día de despacho

    [Fact]
    public void Until_the_cutoff_inclusive_it_ships_today_and_one_second_later_the_next_work_day()
    {
        // miércoles 9 de diciembre: 10:59, 11:00:00 (incluida), 11:00:01 y 15:00 en Puerto Rico
        Assert.Equal(new DispatchDayResult(D(12, 9), false), DispatchDayRules.Compute(Utc(9, 14, 59), Isla, Pr, MonToFri, null));
        Assert.Equal(new DispatchDayResult(D(12, 9), false), DispatchDayRules.Compute(Utc(9, 15, 0, 0), Isla, Pr, MonToFri, null));
        Assert.Equal(new DispatchDayResult(D(12, 9), false), DispatchDayRules.Compute(Utc(9, 15, 0, 0).AddMilliseconds(900), Isla, Pr, MonToFri, null));
        Assert.Equal(new DispatchDayResult(D(12, 10), true), DispatchDayRules.Compute(Utc(9, 15, 0, 1), Isla, Pr, MonToFri, null));
        Assert.Equal(new DispatchDayResult(D(12, 10), true), DispatchDayRules.Compute(Utc(9, 19, 0), Isla, Pr, MonToFri, null));
    }

    [Fact]
    public void Without_cutoff_or_without_zone_it_ships_the_local_day_of_the_request()
    {
        // Metro (sin corte) a las 18:00 y a las 23:30 de un viernes: ese mismo día; también un sábado (Metro no corre al siguiente hábil)
        Assert.Equal(new DispatchDayResult(D(12, 11), false), DispatchDayRules.Compute(Utc(11, 22, 0), null, Pr, MonToFri, null));
        Assert.Equal(new DispatchDayResult(D(12, 12), false), DispatchDayRules.Compute(Utc(12, 14, 0), null, Pr, MonToFri, null));
        // 02:00 UTC del 10 = 22:00 del 9 en Puerto Rico: cuenta el día LOCAL, no el de UTC
        Assert.Equal(new DispatchDayResult(D(12, 9), false), DispatchDayRules.Compute(Utc(10, 2, 0), null, Pr, MonToFri, null));
    }

    [Fact]
    public void Friday_after_the_cutoff_and_the_weekend_go_to_monday()
    {
        Assert.Equal(new DispatchDayResult(D(12, 14), true), DispatchDayRules.Compute(Utc(11, 16, 0), Isla, Pr, MonToFri, null));   // viernes 12:00 → lunes
        // sábado ANTES del corte: el sábado no es hábil → lunes (no «después del corte»)
        Assert.Equal(new DispatchDayResult(D(12, 14), false), DispatchDayRules.Compute(Utc(12, 13, 0), Isla, Pr, MonToFri, null));
        Assert.Equal(new DispatchDayResult(D(12, 14), true), DispatchDayRules.Compute(Utc(13, 18, 0), Isla, Pr, MonToFri, null));   // domingo tarde → lunes
        // una compañía que trabaja sábados (126 = L-S): viernes después del corte → sábado
        Assert.Equal(new DispatchDayResult(D(12, 12), true), DispatchDayRules.Compute(Utc(11, 16, 0), Isla, Pr, 126, null));
    }

    [Fact]
    public void Holidays_are_skipped_including_recurring_ones()
    {
        // jueves 10 después del corte, viernes 11 feriado → lunes 14
        var friday = new[] { new CompanyHoliday(D(12, 11), false) };
        Assert.Equal(new DispatchDayResult(D(12, 14), true), DispatchDayRules.Compute(Utc(10, 16, 0), Isla, Pr, MonToFri, friday));
        // feriado recurrente con otro año (25 de diciembre de 2020): el jueves 24 después del corte sale el lunes 28
        var christmas = new[] { new CompanyHoliday(new DateOnly(2020, 12, 25), true) };
        Assert.Equal(new DispatchDayResult(D(12, 28), true), DispatchDayRules.Compute(Utc(24, 16, 0), Isla, Pr, MonToFri, christmas));
        // antes del corte en un día feriado: no es hábil → siguiente hábil
        Assert.Equal(new DispatchDayResult(D(12, 14), false), DispatchDayRules.Compute(Utc(11, 13, 0), Isla, Pr, MonToFri, friday));
        // un feriado de otro año que NO se repite no cuenta
        var oldOnce = new[] { new CompanyHoliday(new DateOnly(2020, 12, 10), false) };
        Assert.Equal(new DispatchDayResult(D(12, 10), true), DispatchDayRules.Compute(Utc(9, 16, 0), Isla, Pr, MonToFri, oldOnce));
    }

    [Fact]
    public void Another_time_zone_measures_the_cutoff_in_its_own_local_time()
    {
        var ny = LocalDay.ResolveZone("America/New_York");
        Assert.NotEqual(Pr.BaseUtcOffset, ny.GetUtcOffset(Utc(9, 15, 30)));
        // 15:30 UTC: 11:30 en Puerto Rico (después del corte) y 10:30 en Nueva York (diciembre, UTC−5: antes del corte)
        Assert.Equal(new DispatchDayResult(D(12, 10), true), DispatchDayRules.Compute(Utc(9, 15, 30), Isla, Pr, MonToFri, null));
        Assert.Equal(new DispatchDayResult(D(12, 9), false), DispatchDayRules.Compute(Utc(9, 15, 30), Isla, ny, MonToFri, null));
    }

    [Fact]
    public void An_invalid_mask_falls_back_to_monday_to_friday()
    {
        Assert.True(WorkCalendarRules.IsWorkDay(D(12, 11), 0, null));
        Assert.False(WorkCalendarRules.IsWorkDay(D(12, 12), 0, null));
        Assert.Equal(D(12, 14), WorkCalendarRules.NextWorkDayAfter(D(12, 11), MonToFri, null));
        Assert.Equal(D(12, 13), WorkCalendarRules.NextWorkDayAfter(D(12, 12), 1, null));   // solo domingos
    }

    // ---------------------------------------------------------------- clasificación y «después del corte»

    [Fact]
    public void Classify_puts_today_past_and_dateless_orders_in_today_and_future_ones_later()
    {
        var today = D(12, 9);
        Assert.Equal(SalesDispatchDays.Today, DispatchDayRules.Classify(null, today));
        Assert.Equal(SalesDispatchDays.Today, DispatchDayRules.Classify(D(12, 8), today));   // lo no despachado ayer pasa solo a hoy
        Assert.Equal(SalesDispatchDays.Today, DispatchDayRules.Classify(today, today));
        Assert.Equal(SalesDispatchDays.Later, DispatchDayRules.Classify(D(12, 10), today));
    }

    [Fact]
    public void Moved_past_request_day_compares_with_the_local_day_of_the_request()
    {
        Assert.True(DispatchDayRules.MovedPastRequestDay(D(12, 10), Utc(9, 16, 0), Pr));
        Assert.False(DispatchDayRules.MovedPastRequestDay(D(12, 9), Utc(9, 14, 0), Pr));
        Assert.False(DispatchDayRules.MovedPastRequestDay(D(12, 9), Utc(10, 2, 0), Pr));   // 22:00 del 9 en Puerto Rico
        Assert.False(DispatchDayRules.MovedPastRequestDay(null, Utc(9, 16, 0), Pr));
        Assert.False(DispatchDayRules.MovedPastRequestDay(D(12, 10), null, Pr));
    }

    // ---------------------------------------------------------------- orden del tablero

    [Fact]
    public void The_board_order_is_urgent_then_dispatch_day_then_requested_at_then_number()
    {
        var items = new[]
        {
            new SalesDispatchBoardKey(false, D(12, 10), Utc(9, 16, 0), "OV-00007"),
            new SalesDispatchBoardKey(false, D(12, 9), Utc(9, 13, 0), "OV-00005"),
            new SalesDispatchBoardKey(true, D(12, 10), Utc(9, 17, 0), "OV-00009"),
            new SalesDispatchBoardKey(false, D(12, 9), Utc(9, 12, 0), "OV-00006"),
            new SalesDispatchBoardKey(false, D(12, 9), Utc(9, 12, 0), "OV-00004"),
            new SalesDispatchBoardKey(false, null, Utc(8, 12, 0), "OV-00001"),
            new SalesDispatchBoardKey(false, D(12, 9), null, "OV-00003"),
            new SalesDispatchBoardKey(true, D(12, 9), Utc(9, 18, 0), "OV-00008"),
        };
        var ordered = SalesDispatchBoardRules.Order(items, k => k).Select(k => k.Number).ToList();
        Assert.Equal(new[] { "OV-00008", "OV-00009", "OV-00001", "OV-00004", "OV-00006", "OV-00005", "OV-00003", "OV-00007" }, ordered);
        Assert.Equal(0, SalesDispatchBoardRules.Compare(items[0], items[0]));
        Assert.True(SalesDispatchBoardRules.Compare(items[0], null) < 0);
    }

    // ---------------------------------------------------------------- validaciones y mensajes

    [Theory]
    [InlineData("BATCH", "BATCH")]
    [InlineData(" order ", "ORDER")]
    [InlineData("Order", "ORDER")]
    [InlineData("LOTE", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void The_dispatch_mode_accepts_only_batch_and_order(string? raw, string? expected)
    {
        Assert.Equal(expected, SalesDispatchModeRules.Parse(raw));
        Assert.Equal(expected ?? SalesDispatchModes.Batch, SalesDispatchModeRules.Normalize(raw));
    }

    [Theory]
    [InlineData("11:00", 11, 0)]
    [InlineData("9:30", 9, 30)]
    [InlineData(" 00:00 ", 0, 0)]
    [InlineData("23:59", 23, 59)]
    public void A_valid_cutoff_is_parsed(string raw, int hour, int minute)
    {
        var (cutoff, error) = ZoneGroupRules.ParseCutoff(raw);
        Assert.Null(error);
        Assert.Equal(new TimeOnly(hour, minute), cutoff);
    }

    [Theory]
    [InlineData("24:00")]
    [InlineData("11:60")]
    [InlineData("11")]
    [InlineData("11:00:00")]
    [InlineData("1100")]
    [InlineData("ab:cd")]
    [InlineData("")]
    [InlineData(null)]
    [InlineData("-1:00")]
    [InlineData("111:00")]
    public void An_invalid_cutoff_has_the_exact_message(string? raw)
    {
        var (cutoff, error) = ZoneGroupRules.ParseCutoff(raw);
        Assert.Null(cutoff);
        Assert.Equal("La hora de corte debe tener el formato HH:mm (de 00:00 a 23:59).", error);
    }

    [Fact]
    public void The_cutoff_is_shown_as_hh_mm()
    {
        Assert.Equal("11:00", ZoneGroupRules.FormatCutoff(new TimeOnly(11, 0)));
        Assert.Equal("07:05", ZoneGroupRules.FormatCutoff(new TimeOnly(7, 5)));
        Assert.Null(ZoneGroupRules.FormatCutoff(null));
    }

    [Fact]
    public void Messages_are_the_ones_the_manual_quotes_and_have_english()
    {
        Assert.Equal("El modo de despacho debe ser BATCH (por lotes) u ORDER (por orden).", SalesDispatchModeRules.Invalid);
        Assert.Equal("La zona de despacho «ISLA-SUR» no existe o está inactiva.", SalesDispatchZoneRules.ForcedZoneNotFound("ISLA-SUR"));
        Assert.Equal("La compañía exige despachar contra una orden de venta. Despache desde la orden; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.",
            DispatchRequirementRules.CollectBlocked(DispatchRequirements.SalesOrder));
        Assert.Equal("La compañía exige despachar contra un aviso de salida. Despache desde el aviso; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.",
            DispatchRequirementRules.CollectBlocked(DispatchRequirements.ExitNotice));
        Assert.Equal("La compañía exige despachar contra un documento (aviso de salida u orden de venta). Despache desde él; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.",
            DispatchRequirementRules.CollectBlocked(DispatchRequirements.AnyDocument));
        var en = new MessageLocalizer();
        Assert.Equal("The dispatch zone «ISLA-SUR» does not exist or is inactive.", en.Localize(SalesDispatchZoneRules.ForcedZoneNotFound("ISLA-SUR"), "en"));
        Assert.Equal("The cutoff time must use the HH:mm format (from 00:00 to 23:59).", en.Localize(ZoneGroupRules.CutoffInvalidMessage, "en"));
        Assert.StartsWith("The company requires dispatching against a sales order.", en.Localize(DispatchRequirementRules.CollectBlocked(DispatchRequirements.SalesOrder), "en"));
    }

    // ---------------------------------------------------------------- zona de la orden

    [Fact]
    public void The_order_zone_is_none_for_pickup_the_forced_one_wins_and_otherwise_the_consignee_address()
    {
        var calls = 0;
        int? Address() { calls++; return 7; }
        Assert.Null(SalesDispatchZoneRules.Pick(SalesDeliveryModes.Pickup, 3, true, Address));   // recogida: sin zona aunque el cliente tenga forzada
        Assert.Equal(3, SalesDispatchZoneRules.Pick(SalesDeliveryModes.Delivery, 3, true, Address));   // la forzada gana
        Assert.Equal(3, SalesDispatchZoneRules.Pick(SalesDeliveryModes.Delivery, 3, false, Address));   // también sin consignatario
        Assert.Equal(0, calls);
        Assert.Null(SalesDispatchZoneRules.Pick(SalesDeliveryModes.Delivery, null, false, Address));   // sin consignatario ni forzada
        Assert.Equal(7, SalesDispatchZoneRules.Pick(SalesDeliveryModes.Delivery, null, true, Address));
        Assert.Equal(1, calls);
    }

    [Fact]
    public void The_pure_resolver_uses_postal_code_then_town_of_the_consignee()
    {
        var members = new List<Teikem.Domain.Trips.ZoneMember>
        {
            new("METRO-1", "POSTAL_CODE", "00901"),
            new("ISLA-1", "MUNICIPALITY", "Ponce"),
        };
        var codes = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase) { ["METRO-1"] = 1, ["ISLA-1"] = 2 };
        Assert.Equal(1, Teikem.Infrastructure.Orders.SalesOrderZoneResolver.Resolve(SalesDeliveryModes.Delivery, null, true, "00901", "Ponce", members, codes));
        Assert.Equal(2, Teikem.Infrastructure.Orders.SalesOrderZoneResolver.Resolve(SalesDeliveryModes.Delivery, null, true, null, "PONCE", members, codes));
        Assert.Null(Teikem.Infrastructure.Orders.SalesOrderZoneResolver.Resolve(SalesDeliveryModes.Delivery, null, true, "00777", "Lares", members, codes));
        Assert.Equal(9, Teikem.Infrastructure.Orders.SalesOrderZoneResolver.Resolve(SalesDeliveryModes.Delivery, 9, true, "00901", "Ponce", members, codes));
        Assert.Null(Teikem.Infrastructure.Orders.SalesOrderZoneResolver.Resolve(SalesDeliveryModes.Pickup, 9, true, "00901", "Ponce", members, codes));
    }
}
