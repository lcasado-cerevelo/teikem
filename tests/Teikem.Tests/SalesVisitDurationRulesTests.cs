using Teikem.Domain.Sales;
using Teikem.Infrastructure.Localization;
using Xunit;
using D = Teikem.Domain.Sales.SalesVisitDurationRules;
using R = Teikem.Domain.Sales.SalesFieldRules;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 12) — duración de la visita (MEASURED, ESTIMATED, MANUAL), salidas de una jornada igual que el informe, validación de las horas corregidas
/// (mensajes exactos y su inglés) y a qué visita se liga un pedido.
/// </summary>
public class SalesVisitDurationRulesTests
{
    private static readonly DateTime T0 = new(2026, 12, 15, 13, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime Now = new(2026, 12, 15, 20, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void The_duration_says_where_it_comes_from()
    {
        Assert.Equal(new VisitDuration(25, SalesVisitDurationSources.Measured), D.Duration(T0, new VisitExit(T0.AddMinutes(25), false), manual: false));
        Assert.Equal(new VisitDuration(25, SalesVisitDurationSources.Manual), D.Duration(T0, new VisitExit(T0.AddMinutes(25), false), manual: true));
        Assert.Equal(new VisitDuration(12, SalesVisitDurationSources.Estimated), D.Duration(T0, new VisitExit(T0.AddMinutes(12), true), manual: false));
        // corrigió solo la llegada y la salida se sigue estimando: estimada
        Assert.Equal(new VisitDuration(12, SalesVisitDurationSources.Estimated), D.Duration(T0, new VisitExit(T0.AddMinutes(12), true), manual: true));
        Assert.Equal(new VisitDuration(null, null), D.Duration(T0, new VisitExit(null, true), manual: false));
        Assert.True(D.IsManual("MANUAL"));
        Assert.False(D.IsManual(null));
    }

    [Fact]
    public void The_exits_of_a_session_match_the_report_rule()
    {
        // visita 1 con ubicación: los puntos siguen cerca 10 min y luego se aleja → salida estimada a los 10 min
        // visita 2 sin rastreo con salida marcada; visita 3 con ubicación y salida marcada (no se estima)
        var lat = 18.4; var lng = -66.1;
        var pings = new List<GeoSample>
        {
            new(T0.AddMinutes(5), lat, lng), new(T0.AddMinutes(10), lat + 0.0005, lng), new(T0.AddMinutes(15), lat + 0.01, lng),
        };
        var visits = new List<VisitTimes>
        {
            new(1, T0, null, lat, lng),
            new(2, T0.AddMinutes(30), T0.AddMinutes(45), null, null),
            new(3, T0.AddMinutes(60), T0.AddMinutes(70), lat, lng),
        };
        var exits = D.Exits(visits, pings, T0.AddHours(3));
        Assert.Equal(new VisitExit(T0.AddMinutes(10), true), exits[1]);
        Assert.Equal(new VisitExit(T0.AddMinutes(45), false), exits[2]);
        Assert.Equal(new VisitExit(T0.AddMinutes(70), false), exits[3]);
        // sin rastreo y sin salida: no se estima
        Assert.Equal(new VisitExit(null, false), D.Exits(new List<VisitTimes> { new(9, T0, null, null, null) }, pings, T0.AddHours(1))[9]);
    }

    [Fact]
    public void Edited_times_are_validated_with_exact_messages()
    {
        Assert.Null(D.ValidateEdit(T0, T0.AddMinutes(30), Now));
        Assert.Null(D.ValidateEdit(T0, null, Now));
        Assert.Null(D.ValidateEdit(T0, T0, Now));   // salida igual a la llegada: 0 minutos
        Assert.Equal(("arrivedAtUtc", R.ArrivedInFutureMessage), D.ValidateEdit(Now.AddMinutes(10), null, Now));
        Assert.Null(D.ValidateEdit(Now.AddMinutes(4), null, Now));   // tolerancia del reloj
        Assert.Equal(("leftAtUtc", R.LeftInFutureMessage), D.ValidateEdit(T0, Now.AddMinutes(10), Now));
        Assert.Equal(("leftAtUtc", R.LeftBeforeArrivedMessage), D.ValidateEdit(T0, T0.AddMinutes(-1), Now));
        Assert.Equal(("leftAtUtc", D.TooLongMessage), D.ValidateEdit(T0.AddDays(-2), T0.AddDays(-1).AddMinutes(1), Now));
        Assert.Null(D.ValidateEdit(T0.AddDays(-2), T0.AddDays(-1), Now));   // 24 horas justas
    }

    [Fact]
    public void The_messages_are_exact_and_have_their_english_version()
    {
        Assert.Equal("Una visita puede durar a lo sumo 24 horas: revisa la fecha y las horas de llegada y salida.", D.TooLongMessage);
        Assert.Equal("Indica la nueva hora de llegada o de salida de la visita.", D.NothingToEditMessage);
        Assert.Equal("La visita indicada no es de este cliente o no es tuya.", SalesFieldOrderLinkRules.VisitNotForClientMessage);
        var en = new MessageLocalizer();
        Assert.Equal("A visit can last at most 24 hours: check the date and the arrival and departure times.", en.Localize(D.TooLongMessage, "en"));
        Assert.Equal("Enter the new arrival or departure time of the visit.", en.Localize(D.NothingToEditMessage, "en"));
        Assert.Equal("The given visit is not for this client or is not yours.", en.Localize(SalesFieldOrderLinkRules.VisitNotForClientMessage, "en"));
    }

    [Fact]
    public void The_average_ignores_visits_without_duration()
    {
        Assert.Equal(20, D.AverageMinutes(new int?[] { 10, null, 30 }));
        Assert.Equal(16, D.AverageMinutes(new int?[] { 15, 16 }));   // 15.5 redondea hacia arriba
        Assert.Null(D.AverageMinutes(new int?[] { null }));
        Assert.Null(D.AverageMinutes(Array.Empty<int?>()));
    }

    [Fact]
    public void An_order_links_to_the_open_visit_or_the_latest_started_of_the_same_client_and_seller()
    {
        var c = new List<VisitCandidate>
        {
            new(1, 7, 100, T0, T0.AddMinutes(20)),                  // ya salió
            new(2, 7, 100, T0.AddHours(2), null),                   // abierta
            new(3, 7, 200, T0.AddHours(1), null),                   // otro cliente
            new(4, 8, 100, T0.AddHours(1), null),                   // otro vendedor
            new(5, 7, 100, T0.AddHours(5), null),                   // empieza después del pedido
        };
        Assert.Equal(2, SalesFieldOrderLinkRules.Pick(c, 7, 100, T0.AddHours(2).AddMinutes(10)));
        // a las 13:30 la única que había empezado ya salió: la que empezó más tarde
        Assert.Equal(1, SalesFieldOrderLinkRules.Pick(c, 7, 100, T0.AddMinutes(30)));
        // pedido dentro de una visita con salida posterior al pedido: cuenta como abierta
        Assert.Equal(1, SalesFieldOrderLinkRules.Pick(c, 7, 100, T0.AddMinutes(10)));
        // 5 minutos de tolerancia: la visita que empieza 3 min después del pedido sí cuenta
        Assert.Equal(5, SalesFieldOrderLinkRules.Pick(c, 7, 100, T0.AddHours(5).AddMinutes(-3)));
        // nada empezado: sin visita
        Assert.Null(SalesFieldOrderLinkRules.Pick(c, 7, 100, T0.AddMinutes(-30)));
        Assert.Null(SalesFieldOrderLinkRules.Pick(c, 9, 100, T0.AddHours(3)));
    }
}
