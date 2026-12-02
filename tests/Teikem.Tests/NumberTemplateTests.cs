using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Numbering;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 250 (Lote A del plan de numeración de los documentos de la compañía) — patrones con comodines, puros: cada comodín y sus combinaciones,
/// {yy}/{yyyy} y {MM}/{mm}, fin e inicio de año, la zona de la compañía, {client}/{consignee} con y sin código (separadores juntados), el
/// máximo de 40 resuelto, todos los mensajes de error y que un patrón de antes (sin llaves) se dibuja EXACTAMENTE como NumberFormat.Resolve.
/// </summary>
public class NumberTemplateTests
{
    private static readonly DateTime Moment = new(2026, 12, 2, 14, 5, 9);   // local de la compañía
    private static NumberTemplate.Values At(DateTime local, string? client = null, string? consignee = null) => new(local, client, consignee);
    private static string R(string pattern, long n, string? client = null, string? consignee = null) => NumberTemplate.Render(pattern, n, At(Moment, client, consignee));

    // ---------------------------------------------------------------- comodines

    [Theory]
    [InlineData("A-{yyyy}-#", "A-2026-7")]
    [InlineData("A-{yy}-#", "A-26-7")]
    [InlineData("A-{MM}-#", "A-12-7")]
    [InlineData("A-{dd}-#", "A-02-7")]
    [InlineData("A-{HH}-#", "A-14-7")]
    [InlineData("A-{mm}-#", "A-05-7")]
    [InlineData("A-{ss}-#", "A-09-7")]
    public void Each_date_wildcard_resolves_with_the_local_moment(string pattern, string expected)
        => Assert.Equal(expected, R(pattern, 7));

    [Fact]
    public void Wildcards_combine_as_in_the_plan_examples()
    {
        Assert.Equal("OV-202612-00023", R("OV-{yyyy}{MM}-#####", 23));
        Assert.Equal("REC-261202-007", R("REC-{yy}{MM}{dd}-###", 7));
        Assert.Equal("LLE-20261202140509-01", R("LLE-{yyyy}{MM}{dd}{HH}{mm}{ss}-##", 1));
        Assert.Equal("OV-AXISCARE-00023", R("OV-{client}-#####", 23, "AXISCARE"));
        Assert.Equal("ORD-AXISCARE-C0457-001", R("ORD-{client}-{consignee}-###", 1, "AXISCARE", "C0457"));
        Assert.Equal("FAC-2026-AXISCARE-00008", R("FAC-{yyyy}-{client}-#####", 8, "AXISCARE"));
    }

    [Fact]
    public void Two_and_four_digit_year_and_month_versus_minute_are_different()
    {
        var m = new DateTime(2009, 3, 4, 7, 45, 0);
        Assert.Equal("09-2009-1", NumberTemplate.Render("{yy}-{yyyy}-#", 1, At(m)));
        Assert.Equal("03-45-1", NumberTemplate.Render("{MM}-{mm}-#", 1, At(m)));   // MM mes, mm minuto
        Assert.Equal("MM-1", NumberTemplate.Render("MM-#", 1, At(m)));             // sin llaves es texto
        Assert.Equal("DD-yyyy-1", NumberTemplate.Render("DD-yyyy-#", 1, At(m)));
    }

    [Fact]
    public void The_last_second_of_the_year_and_the_first_of_the_next_resolve_to_their_own_year()
    {
        var last = new DateTime(2026, 12, 31, 23, 59, 59);
        var first = new DateTime(2027, 1, 1, 0, 0, 0);
        Assert.Equal("X-20261231235959-1", NumberTemplate.Render("X-{yyyy}{MM}{dd}{HH}{mm}{ss}-#", 1, At(last)));
        Assert.Equal("X-20270101000000-1", NumberTemplate.Render("X-{yyyy}{MM}{dd}{HH}{mm}{ss}-#", 1, At(first)));
        Assert.Equal("2026", NumberResetPeriods.PeriodKey(NumberResetPeriods.Year, last));
        Assert.Equal("2027", NumberResetPeriods.PeriodKey(NumberResetPeriods.Year, first));
        Assert.Equal("202612", NumberResetPeriods.PeriodKey(NumberResetPeriods.Month, last));
        Assert.Equal("202701", NumberResetPeriods.PeriodKey(NumberResetPeriods.Month, first));
        Assert.Equal("20261231", NumberResetPeriods.PeriodKey(NumberResetPeriods.Day, last));
        Assert.Equal("20270101", NumberResetPeriods.PeriodKey(NumberResetPeriods.Day, first));
    }

    [Fact]
    public void The_date_is_the_company_time_zone_not_utc()
    {
        // 2027-01-01 02:30 UTC es todavía 31 de diciembre de 2026 en Puerto Rico (UTC−4): el número y el período son de 2026
        var utc = new DateTime(2027, 1, 1, 2, 30, 0, DateTimeKind.Utc);
        var local = CompanyNumbering.LocalMoment(LocalDay.ToLocal(utc, LocalDay.DefaultZone), null);
        Assert.Equal("OV-20261231-22-1", NumberTemplate.Render("OV-{yyyy}{MM}{dd}-{HH}-#", 1, At(local)));
        Assert.Equal("2026", NumberResetPeriods.PeriodKey(NumberResetPeriods.Year, local));
        // la misma hora en UTC daría 2027: la zona manda
        Assert.Equal("OV-20270101-1", NumberTemplate.Render("OV-{yyyy}{MM}{dd}-#", 1, At(utc)));
    }

    [Fact]
    public void A_document_date_keeps_its_day_and_takes_the_time_of_now()
    {
        var local = CompanyNumbering.LocalMoment(new DateTime(2026, 12, 31, 23, 10, 0), new DateOnly(2027, 1, 2));
        Assert.Equal(new DateTime(2027, 1, 2, 23, 10, 0), local);
        Assert.Equal("2027-0005", NumberTemplate.Render(NumberDocumentCatalog.TripDefaultPattern, 5, At(local)));
    }

    // ---------------------------------------------------------------- cliente y consignatario

    [Fact]
    public void An_empty_consignee_collapses_the_separator()
    {
        Assert.Equal("ORD-AXISCARE-001", R("ORD-{client}-{consignee}-###", 1, "AXISCARE", null));
        Assert.Equal("ORD-AXISCARE-001", R("ORD-{client}-{consignee}-###", 1, "AXISCARE", "  "));
        Assert.Equal("ORD-001", R("{consignee}-ORD-###", 1));                // al principio
        Assert.Equal("ORD-001", R("ORD-###-{consignee}", 1));                // al final
        Assert.Equal("ORD-001", R("ORD-{client}-{consignee}-###", 1));       // los dos vacíos
        Assert.Equal("ORD-AXIS-001", R("ORD-{consignee}{client}-###", 1, "AXIS"));
        Assert.Equal("ORD-AXIS-001", R("ORD-{client}{consignee}-###", 1, "AXIS"));
        Assert.Equal("ORD001", R("ORD{consignee}###", 1));
        Assert.Equal("ORD-C9-001", R("ORD-{consignee}-###", 1, consignee: "C9"));
    }

    [Fact]
    public void Codes_are_copied_as_they_are_and_never_fill_digits()
    {
        Assert.Equal("OV-A#B-01", R("OV-{client}-##", 1, "A#B"));   // un '#' dentro del código no es un dígito del consecutivo
        Assert.Equal("OV-12-0003", R("OV-{client}-####", 3, " 12 "));
    }

    // ---------------------------------------------------------------- patrones de antes

    [Theory]
    [InlineData("AX-#####", 1)]
    [InlineData("AX-#####", 12345)]
    [InlineData("AX-##", 123)]
    [InlineData("AX-##-Z", 123)]
    [InlineData("@@-###", 7)]
    [InlineData("PO-#####", 42)]
    [InlineData("AJM-######", 1234567)]
    [InlineData("CND-#######", 7)]
    [InlineData("A#B#C#", 98765)]
    [InlineData("x.y/z_#", 0)]
    public void A_pattern_without_braces_resolves_exactly_like_number_format(string pattern, long n)
    {
        Assert.Equal(NumberFormat.Resolve(pattern, n), NumberTemplate.Render(pattern, n, At(Moment)));
        Assert.Equal(NumberFormat.Resolve(pattern, n, 'B'), NumberTemplate.Render(pattern, n, At(Moment), 'B'));
        Assert.Equal(NumberFormat.Validate(pattern), NumberTemplate.Parse(pattern).Error);
    }

    // ---------------------------------------------------------------- validación (mensajes exactos)

    private static string? V(string? pattern, string reset = NumberResetPeriods.Never, bool client = true, bool consignee = true)
        => NumberTemplate.Validate(pattern, reset, "Orden de compra", client, consignee, Moment);

    [Fact]
    public void Validation_messages_are_the_exact_ones()
    {
        Assert.Equal("El patrón es obligatorio.", V(null));
        Assert.Equal("El patrón es obligatorio.", V("   "));
        Assert.Equal("El patrón debe incluir al menos un '#' para el consecutivo.", V("OV-{yyyy}"));
        Assert.Equal("Carácter no permitido en el patrón: ' '. Use letras, dígitos y - _ / . # @.", V("OV #####"));
        Assert.Equal("Carácter no permitido en el patrón: '}'. Use letras, dígitos y - _ / . # @.", V("OV}-#####"));
        Assert.Equal("Falta cerrar una llave del patrón.", V("OV-{yyyy-#####"));
        Assert.Equal("El comodín {YYYY} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.", V("OV-{YYYY}-#####"));
        Assert.Equal("El comodín {} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.", V("OV-{}-#####"));
        Assert.Equal("El comodín {Client} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.", V("OV-{Client}-#####"));
        Assert.Equal("El documento «Orden de compra» no tiene cliente; no puede llevar {client}.", V("PO-{client}-#####", client: false));
        Assert.Equal("El documento «Orden de compra» no tiene consignatario; no puede llevar {consignee}.", V("PO-{consignee}-#####", consignee: false));
        Assert.Equal("Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.", V("OV-#####", NumberResetPeriods.Year));
        Assert.Equal("Para reiniciar cada mes el patrón debe llevar el año ({yyyy} o {yy}) y {MM}.", V("OV-{yyyy}-#####", NumberResetPeriods.Month));
        Assert.Equal("Para reiniciar cada mes el patrón debe llevar el año ({yyyy} o {yy}) y {MM}.", V("OV-{MM}-#####", NumberResetPeriods.Month));
        Assert.Equal("Para reiniciar cada día el patrón debe llevar el año ({yyyy} o {yy}), {MM} y {dd}.", V("OV-{yy}{MM}-#####", NumberResetPeriods.Day));
        Assert.Equal("El reinicio debe ser NEVER, YEAR, MONTH o DAY.", V("OV-#####", "SEMANA"));
        Assert.Null(V("OV-{yy}{MM}{dd}-#####", NumberResetPeriods.Day));
        Assert.Null(V("OV-{yyyy}-#####", NumberResetPeriods.Year));
        Assert.Null(V("OV-{yy}-{MM}-####", "month"));
    }

    [Fact]
    public void The_length_is_measured_resolved_with_the_worst_case()
    {
        // 40 exactos resueltos: vale
        Assert.Null(V("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456-######"));
        // 41: no vale, con el resuelto en el mensaje
        Assert.Equal("Con ese patrón el número queda de 41 caracteres (resuelto: ABCDEFGHIJKLMNOPQRSTUVWXYZ01234567-000001); el máximo es 40.",
            V("ABCDEFGHIJKLMNOPQRSTUVWXYZ01234567-######"));
        // escrito largo (26 caracteres) pero resuelto corto (14 + '-' + 5 = 20): vale
        Assert.Null(V("{yyyy}{MM}{dd}{HH}{mm}{ss}-#####"));
        // el cliente cuenta como 10 y el consignatario como 20: 'OV-' + 10 + '-' + 20 + '-' + 5 = 40 vale; un dígito más no
        Assert.Null(V("OV-{client}-{consignee}-#####"));
        Assert.Equal("Con ese patrón el número queda de 41 caracteres (resuelto: OV-CCCCCCCCCC-NNNNNNNNNNNNNNNNNNNN-000001); el máximo es 40.",
            V("OV-{client}-{consignee}-######"));
        // más de 80 escrito
        Assert.Equal("El patrón no puede exceder 80 caracteres.", V(string.Concat(Enumerable.Repeat("{dd}", 20)) + "#"));
    }

    // ---------------------------------------------------------------- reinicio

    [Fact]
    public void Period_keys_and_suggestions()
    {
        Assert.Equal(string.Empty, NumberResetPeriods.PeriodKey(NumberResetPeriods.Never, Moment));
        Assert.Equal("2026", NumberResetPeriods.PeriodKey("year", Moment));
        Assert.Equal("202612", NumberResetPeriods.PeriodKey(NumberResetPeriods.Month, Moment));
        Assert.Equal("20261202", NumberResetPeriods.PeriodKey(NumberResetPeriods.Day, Moment));
        Assert.Throws<ArgumentOutOfRangeException>(() => NumberResetPeriods.PeriodKey("WEEK", Moment));
        Assert.Equal(NumberResetPeriods.Never, NumberResetPeriods.Normalize(null));
        Assert.Null(NumberResetPeriods.Normalize("x"));
        Assert.Equal(NumberResetPeriods.Never, NumberResetPeriods.Suggest(NumberTemplate.Parse("OV-#####")));
        Assert.Equal(NumberResetPeriods.Year, NumberResetPeriods.Suggest(NumberTemplate.Parse("OV-{yy}-#####")));
        Assert.Equal(NumberResetPeriods.Month, NumberResetPeriods.Suggest(NumberTemplate.Parse("OV-{yyyy}{MM}-#####")));
        Assert.Equal(NumberResetPeriods.Day, NumberResetPeriods.Suggest(NumberTemplate.Parse("OV-{yyyy}{MM}{dd}-#####")));
        Assert.Equal(NumberResetPeriods.Year, NumberResetPeriods.Suggest(NumberTemplate.Parse("OV-{yyyy}{dd}-#####")));   // día sin mes: solo año
    }

    // ---------------------------------------------------------------- ámbito del contador

    [Fact]
    public void Client_in_the_pattern_makes_the_counter_per_client_and_consignee_does_not()
    {
        Assert.Equal(new NumberCounterScope(7, string.Empty), CompanyNumbering.Scope(NumberTemplate.Parse("OV-{client}-#####"), NumberResetPeriods.Never, Moment, 7));
        Assert.Equal(new NumberCounterScope(null, string.Empty), CompanyNumbering.Scope(NumberTemplate.Parse("OV-#####"), NumberResetPeriods.Never, Moment, 7));
        Assert.Equal(new NumberCounterScope(null, string.Empty), CompanyNumbering.Scope(NumberTemplate.Parse("OV-{consignee}-#####"), NumberResetPeriods.Never, Moment, 7));
        Assert.Equal(new NumberCounterScope(7, "2026"), CompanyNumbering.Scope(NumberTemplate.Parse("OV-{yyyy}-{client}-#####"), NumberResetPeriods.Year, Moment, 7));
        Assert.Equal(new NumberCounterScope(null, "202612"), CompanyNumbering.Scope(NumberTemplate.Parse("OV-{yyyy}{MM}-#####"), NumberResetPeriods.Month, Moment, null));
        // {client} sin cliente en el alta: de la compañía
        Assert.Equal(new NumberCounterScope(null, string.Empty), CompanyNumbering.Scope(NumberTemplate.Parse("OV-{client}-#####"), NumberResetPeriods.Never, Moment, null));
    }
}
