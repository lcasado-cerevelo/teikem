using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Xunit;
using R = Teikem.Domain.Sales.SalesFieldRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 256 — reglas PURAS de la ruta del vendedor en campo: coordenadas y validaciones con sus mensajes exactos, haversine, km del camino con el filtro de saltos,
/// estimación de la salida de una visita, reducción de puntos, parada y clientes cercanos, el período del informe y el permiso nuevo en el catálogo.
/// </summary>
public sealed class SalesFieldRulesTests
{
    private static readonly DateTime T0 = new(2026, 12, 4, 13, 0, 0, DateTimeKind.Utc);

    /// <summary>Un grado de latitud ≈ 111,195 m en la esfera de 6,371 km: 0.001° ≈ 111.2 m.</summary>
    private const double MetersPerMilliDegree = 111.19492664455873;

    private static GeoSample P(int minutes, double lat, double lng) => new(T0.AddMinutes(minutes), lat, lng);

    // ---------------------------------------------------------------- coordenadas y validaciones

    [Fact]
    public void ValidCoordinate_rejects_out_of_range_zero_zero_and_nan()
    {
        Assert.True(R.ValidCoordinate(18.4655, -66.1057));
        Assert.True(R.ValidCoordinate(-90d, 180d));
        Assert.False(R.ValidCoordinate(90.0001, 0));
        Assert.False(R.ValidCoordinate(10, -180.5));
        Assert.False(R.ValidCoordinate(0d, 0d));   // teléfono sin señal
        Assert.False(R.ValidCoordinate(double.NaN, 1));
        Assert.False(R.ValidCoordinate(1, double.PositiveInfinity));
        Assert.True(R.ValidCoordinate(18.1m, -66.2m));
    }

    [Fact]
    public void Points_and_validations_use_the_exact_messages()
    {
        Assert.Equal(((decimal?)null, (decimal?)null, (string?)null), R.OptionalPoint(null, null));
        Assert.Equal("La ubicación es obligatoria (latitud y longitud).", R.OptionalPoint(18m, null).Error);
        Assert.Equal("La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180.", R.OptionalPoint(91m, 0m).Error);
        Assert.Equal((18.123457m, -66.000001m), (R.OptionalPoint(18.1234565m, -66.0000005m).Lat, R.OptionalPoint(18.1234565m, -66.0000005m).Lng));
        Assert.Equal("La ubicación es obligatoria (latitud y longitud).", R.RequiredPoint(null, null).Error);
        Assert.Equal("La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180.", R.RequiredPoint(0m, 0m).Error);
        Assert.Null(R.RequiredPoint(18.4m, -66.1m).Error);

        Assert.Equal(SalesFieldCodes.ModeTrack, R.NormalizeMode(" track "));
        Assert.Equal(SalesFieldCodes.ModeCheckin, R.NormalizeMode("CHECKIN"));
        Assert.Null(R.NormalizeMode("walk"));
        Assert.Null(R.NormalizeMode(null));
        Assert.Equal(SalesFieldCodes.SourceManual, R.NormalizeSource(null));
        Assert.Equal(SalesFieldCodes.SourceSuggested, R.NormalizeSource("suggested"));
        Assert.Null(R.NormalizeSource("AUTO"));

        Assert.Equal(((string?)null, (string?)null), R.NormalizeNote("   "));
        Assert.Equal("Compró", R.NormalizeNote(" Compró ").Note);
        Assert.Null(R.NormalizeNote(new string('n', 500)).Error);
        Assert.Equal("La nota de la visita admite hasta 500 caracteres.", R.NormalizeNote(new string('n', 501)).Error);

        Assert.Null(R.Measure(-1m, 100m, 1));
        Assert.Null(R.Measure(101m, 100m, 1));
        Assert.Equal(12.3m, R.Measure(12.34m, 100m, 1));

        Assert.Equal("El modo de la jornada debe ser TRACK (persígueme) o CHECKIN (solo llegadas).", R.ModeInvalidMessage);
        Assert.Equal("Máximo 200 puntos por envío.", R.TooManyPointsMessage);
        Assert.Equal("El origen de la visita debe ser MANUAL o SUGGESTED.", R.SourceInvalidMessage);
        Assert.Equal("Escoge el cliente de la visita.", R.ClientRequiredMessage);
        Assert.Equal("La jornada ya está cerrada.", R.SessionClosedMessage);
        Assert.Equal("La jornada se cerró hace más de 24 horas: ya no recibe puntos ni visitas.", R.SessionClosedTooLongMessage);
        Assert.Equal("La hora de llegada no puede ser futura.", R.ArrivedInFutureMessage);
        Assert.Equal("La hora de llegada debe caer dentro de la jornada.", R.ArrivedOutsideSessionMessage);
        Assert.Equal("La hora de salida no puede ser anterior a la llegada.", R.LeftBeforeArrivedMessage);
        Assert.Equal("Ya se marcó la salida de esta visita.", R.AlreadyLeftMessage);
        Assert.Equal(200, R.MaxPointsPerBatch);
    }

    [Fact]
    public void Late_data_is_accepted_up_to_24_hours_after_closing()
    {
        Assert.Null(R.AcceptsLateData(null, T0));
        Assert.Null(R.AcceptsLateData(T0.AddHours(-24), T0));
        Assert.Equal(R.SessionClosedTooLongMessage, R.AcceptsLateData(T0.AddHours(-24).AddSeconds(-1), T0));
    }

    [Fact]
    public void A_point_must_fall_inside_the_session_and_not_in_the_future()
    {
        var start = T0;
        var now = T0.AddHours(2);
        Assert.True(R.AcceptablePoint(18.4, -66.1, start.AddMinutes(10), start, null, now));
        Assert.True(R.AcceptablePoint(18.4, -66.1, start.AddMinutes(-5), start, null, now));   // tolerancia del reloj
        Assert.False(R.AcceptablePoint(18.4, -66.1, start.AddMinutes(-6), start, null, now));
        Assert.False(R.AcceptablePoint(18.4, -66.1, now.AddMinutes(6), start, null, now));     // futuro
        Assert.False(R.AcceptablePoint(18.4, -66.1, start.AddMinutes(40), start, start.AddMinutes(30), now));   // después del cierre
        Assert.True(R.AcceptablePoint(18.4, -66.1, start.AddMinutes(34), start, start.AddMinutes(30), now));
        Assert.False(R.AcceptablePoint(0, 0, start.AddMinutes(10), start, null, now));
    }

    [Fact]
    public void Report_range_defaults_to_the_last_7_days_and_is_capped_at_366()
    {
        var today = new DateOnly(2026, 12, 4);
        Assert.Equal((new DateOnly(2026, 11, 28), today, (string?)null), R.ReportRange(null, null, today));
        Assert.Equal((new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 7), (string?)null), R.ReportRange(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 7), today));
        Assert.Equal("La fecha «desde» no puede ser posterior a «hasta».", R.ReportRange(new DateOnly(2026, 12, 5), new DateOnly(2026, 12, 4), today).Error);
        Assert.Null(R.ReportRange(new DateOnly(2025, 12, 4), new DateOnly(2026, 12, 4), today).Error);   // 366 días
        Assert.Equal("El período del informe puede ser de hasta 366 días.", R.ReportRange(new DateOnly(2025, 12, 3), new DateOnly(2026, 12, 4), today).Error);
    }

    // ---------------------------------------------------------------- distancias

    [Fact]
    public void Haversine_matches_known_distances()
    {
        Assert.Equal(0, R.HaversineMeters(18.4, -66.1, 18.4, -66.1), 6);
        Assert.Equal(MetersPerMilliDegree, R.HaversineMeters(18.0, -66.0, 18.001, -66.0), 3);
        // San Juan (Capitolio) → Ponce (plaza): ≈ 74 km en línea recta
        var sjPonce = R.HaversineMeters(18.4655, -66.1057, 18.0111, -66.6141);
        Assert.InRange(sjPonce, 70_000, 76_000);
        // simétrica
        Assert.Equal(sjPonce, R.HaversineMeters(18.0111, -66.6141, 18.4655, -66.1057), 6);
    }

    [Fact]
    public void Path_km_sums_the_legs_and_ignores_impossible_jumps()
    {
        // cuatro tramos de 0.01° de latitud (≈ 1.112 km) cada 5 minutos (≈ 13 km/h)
        var path = Enumerable.Range(0, 5).Select(i => P(i * 5, 18.0 + i * 0.01, -66.0)).ToList();
        Assert.Equal(4 * MetersPerMilliDegree * 10 / 1000, R.PathKm(path), 6);

        // un salto del GPS de 50 km en un minuto (3,000 km/h) en medio: no se cuenta y el camino sigue desde el último bueno
        var withJump = new List<GeoSample> { path[0], path[1], P(6, 18.5, -66.0), path[2], path[3], path[4] };
        Assert.Equal(R.PathKm(path), R.PathKm(withJump), 6);

        // 120 km/h sí se cuenta (bajo el tope de 150)
        var fast = new List<GeoSample> { P(0, 18.0, -66.0), new(T0.AddSeconds(33.36), 18.01, -66.0) };   // 1.112 km en 33.36 s ≈ 120 km/h
        Assert.Equal(MetersPerMilliDegree * 10 / 1000, R.PathKm(fast), 6);

        // el primer punto era el salto: tras tres rechazos seguidos el camino se reanuda desde ahí
        var badStart = new List<GeoSample> { P(0, 19.5, -66.0), P(1, 18.0, -66.0), P(2, 18.0, -66.0), P(3, 18.0, -66.0), P(8, 18.01, -66.0) };
        Assert.Equal(MetersPerMilliDegree * 10 / 1000, R.PathKm(badStart), 6);

        Assert.Equal(0, R.PathKm(Array.Empty<GeoSample>()));
        Assert.Equal(0, R.PathKm(new[] { path[0] }));
        // dos puntos a la misma hora en el mismo sitio no rompen nada
        Assert.Equal(0, R.PathKm(new[] { path[0], path[0] }));
    }

    [Fact]
    public void Straight_km_joins_the_points()
    {
        var pts = new[] { P(0, 18.0, -66.0), P(60, 18.01, -66.0), P(120, 18.02, -66.0) };
        Assert.Equal(2 * MetersPerMilliDegree * 10 / 1000, R.StraightKm(pts), 6);
        Assert.Equal(0, R.StraightKm(new[] { pts[0] }));
    }

    // ---------------------------------------------------------------- salida estimada

    [Fact]
    public void Marked_exit_wins_and_is_not_estimated()
    {
        var exit = R.EstimateExit(T0, T0.AddMinutes(25), 18.0, -66.0, Array.Empty<GeoSample>(), null, null);
        Assert.Equal(new VisitExit(T0.AddMinutes(25), false), exit);
    }

    [Fact]
    public void Track_exit_is_the_last_consecutive_point_within_150_m()
    {
        var pings = new List<GeoSample>
        {
            P(-5, 18.0, -66.0),            // antes de llegar: no cuenta
            P(5, 18.0005, -66.0),          // ≈ 56 m
            P(10, 18.001, -66.0),          // ≈ 111 m
            P(15, 18.003, -66.0),          // ≈ 334 m: ya se fue
            P(20, 18.0, -66.0),            // volvió, pero ya no es consecutivo
        };
        var exit = R.EstimateExit(T0, null, 18.0, -66.0, pings, T0.AddMinutes(60), T0.AddHours(3));
        Assert.Equal(new VisitExit(T0.AddMinutes(10), true), exit);

        // el primer punto después de llegar ya está lejos: para entonces ya se había ido
        var gone = R.EstimateExit(T0, null, 18.0, -66.0, new[] { P(7, 18.01, -66.0) }, null, T0.AddHours(1));
        Assert.Equal(new VisitExit(T0.AddMinutes(7), true), gone);

        // todos los puntos siguen cerca: el último de ellos
        var stayed = R.EstimateExit(T0, null, 18.0, -66.0, new[] { P(5, 18.0, -66.0), P(9, 18.0001, -66.0) }, T0.AddMinutes(30), null);
        Assert.Equal(new VisitExit(T0.AddMinutes(9), true), stayed);

        // los puntos después de la siguiente llegada no cuentan
        var capped = R.EstimateExit(T0, null, 18.0, -66.0, new[] { P(50, 18.0, -66.0) }, T0.AddMinutes(30), null);
        Assert.Equal(new VisitExit(T0.AddMinutes(30), true), capped);
    }

    [Fact]
    public void Without_track_the_exit_is_the_next_arrival_or_the_end_of_the_session()
    {
        Assert.Equal(new VisitExit(T0.AddMinutes(40), true), R.EstimateExit(T0, null, 18.0, -66.0, Array.Empty<GeoSample>(), T0.AddMinutes(40), T0.AddHours(2)));
        Assert.Equal(new VisitExit(T0.AddHours(2), true), R.EstimateExit(T0, null, 18.0, -66.0, Array.Empty<GeoSample>(), null, T0.AddHours(2)));
        // jornada abierta y última visita: no se puede estimar
        Assert.Equal(new VisitExit(null, true), R.EstimateExit(T0, null, 18.0, -66.0, Array.Empty<GeoSample>(), null, null));
        // una salida marcada antes de la llegada (reloj del teléfono) queda en la llegada
        Assert.Equal(new VisitExit(T0, false), R.EstimateExit(T0, T0.AddMinutes(-3), 18.0, -66.0, Array.Empty<GeoSample>(), null, null));
    }

    [Fact]
    public void Minutes_rounds_and_is_never_negative()
    {
        Assert.Equal(30, R.Minutes(T0, T0.AddMinutes(30)));
        Assert.Equal(1, R.Minutes(T0, T0.AddSeconds(30)));
        Assert.Equal(0, R.Minutes(T0, T0.AddSeconds(29)));
        Assert.Equal(0, R.Minutes(T0, T0.AddMinutes(-5)));
    }

    // ---------------------------------------------------------------- reducir puntos

    [Fact]
    public void Reduce_keeps_first_and_last_and_caps_the_count()
    {
        var pts = Enumerable.Range(0, 5000).ToList();
        var r = R.Reduce(pts, 1500);
        Assert.Equal(1500, r.Count);
        Assert.Equal(0, r[0]);
        Assert.Equal(4999, r[^1]);
        Assert.Equal(r.OrderBy(x => x), r);
        Assert.Equal(r.Distinct().Count(), r.Count);

        var few = Enumerable.Range(0, 10).ToList();
        Assert.Same(few, R.Reduce(few, 1500));
        Assert.Equal(new[] { 0, 9 }, R.Reduce(few, 2));
        Assert.Equal(2, R.Reduce(few, 1).Count);   // al menos el primero y el último
    }

    // ---------------------------------------------------------------- parada y clientes cercanos

    [Fact]
    public void Stopped_needs_the_whole_window_within_the_radius()
    {
        // parado 4 minutos en ≈ 20 m
        var still = new[] { P(0, 18.0, -66.0), P(1, 18.0001, -66.0), P(2, 18.0002, -66.0), P(4, 18.0001, -66.0) };
        Assert.Equal(still[^1], R.Stopped(still, 3, 50));
        // solo 2 minutos de datos: todavía no
        Assert.Null(R.Stopped(still.Take(3).ToList(), 3, 50));
        // se movió 111 m dentro de la ventana
        var moving = new[] { P(0, 18.0, -66.0), P(2, 18.001, -66.0), P(4, 18.001, -66.0) };
        Assert.Null(R.Stopped(moving, 3, 50));
        Assert.Null(R.Stopped(new[] { P(0, 18.0, -66.0) }, 3, 50));
    }

    [Fact]
    public void Nearby_returns_up_to_five_within_the_radius_closest_first()
    {
        var candidates = new[]
        {
            new GeoCandidate(1, 18.0006, -66.0),   // ≈ 67 m
            new GeoCandidate(2, 18.0001, -66.0),   // ≈ 11 m
            new GeoCandidate(3, 18.001, -66.0),    // ≈ 111 m: fuera de 75 m
            new GeoCandidate(4, 18.0, -66.0003),   // ≈ 32 m
        };
        var near = R.Nearby(18.0, -66.0, candidates, 75);
        Assert.Equal(new[] { 2, 4, 1 }, near.Select(x => x.Client.Id));
        Assert.InRange(near[0].DistanceM, 10, 12);

        var many = Enumerable.Range(1, 9).Select(i => new GeoCandidate(i, 18.0 + i * 0.00001, -66.0));
        Assert.Equal(new[] { 1, 2, 3, 4, 5 }, R.Nearby(18.0, -66.0, many, 75).Select(x => x.Client.Id));

        var (minLat, maxLat, minLng, maxLng) = R.BoundingBox(18.0, -66.0, 75);
        Assert.All(near, x => Assert.True(x.Client.Lat >= minLat && x.Client.Lat <= maxLat && x.Client.Lng >= minLng && x.Client.Lng <= maxLng));
    }

    // ---------------------------------------------------------------- permiso

    [Fact]
    public void The_new_permission_is_in_the_catalog_and_in_the_sales_templates()
    {
        Assert.Equal("sales.fieldtrack", PermissionCatalog.SalesFieldTrack);
        var def = Assert.Single(PermissionCatalog.All, p => p.Code == PermissionCatalog.SalesFieldTrack);
        Assert.Equal(("BILLING", "Registrar la ruta de visitas desde la app", "Record the visit route from the app"), (def.Category, def.LabelEs, def.LabelEn));
        foreach (var role in new[] { "TenantAdmin", "Sales", "SalesSupervisor", "SalesOffice" })
            Assert.Contains(PermissionCatalog.SalesFieldTrack, PermissionCatalog.RoleTemplates[role]);
        foreach (var role in new[] { "Dispatcher", "Billing", "WarehouseOperator", "CustomerService", "Driver", "ReadOnly" })
            Assert.DoesNotContain(PermissionCatalog.SalesFieldTrack, PermissionCatalog.RoleTemplates[role]);
        Assert.Contains(PermissionCatalog.SalesFieldTrack, PermissionDisplayOrder.Codes);
        Assert.Equal(new[] { PermissionCatalog.ClientsRead }, MenuPermissions.EditImplies[PermissionCatalog.SalesFieldTrack]);
        // el sembrador propaga el código nuevo a los roles clonados con el nombre de una plantilla que lo trae
        var fresh = new HashSet<string> { PermissionCatalog.SalesFieldTrack };
        Assert.Equal(new[] { PermissionCatalog.SalesFieldTrack }, PermissionCatalog.CodesToPropagate("Sales", fresh, new HashSet<string>()));
        Assert.Empty(PermissionCatalog.CodesToPropagate("Dispatcher", fresh, new HashSet<string>()));
    }
}
