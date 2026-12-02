using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Numbering;
using Teikem.Domain.Orders;
using Teikem.Infrastructure.Exceptions;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 252 (Lote C del plan de numeración) — números POR CLIENTE de la orden de envío, lógica pura: el formato propio del cliente acepta los
/// comodines de fecha y {consignee} pero no {client}; el cliente sin formato propio usa el patrón de la COMPAÑÍA para ese tipo (FCL-##### de
/// fábrica para la factura del cliente); el contador es siempre del cliente y el reinicio de la compañía corre por cliente (reducido a lo que el
/// formato propio cubre). El paquete no tiene patrón de la compañía.
/// </summary>
public class ClientNumberingLote252Tests
{
    private static readonly DateTime Moment = new(2026, 12, 2, 14, 5, 9);

    private static string Draw(NumberPlan plan, long n, string? consignee = null)
        => NumberTemplate.Render(plan.Parsed.Tokens, n, new NumberTemplate.Values(Moment, null, plan.UsesConsigneeCode ? consignee : null));

    // ---------------------------------------------------------------- formato propio del cliente

    [Theory]
    [InlineData("AX-{yyyy}-#####", "AX-2026-00007")]
    [InlineData("AX-{yy}{MM}{dd}-###", "AX-261202-007")]
    [InlineData("AX{HH}{mm}{ss}-##", "AX140509-07")]
    [InlineData("AX-{consignee}-###", "AX-C0457-007")]
    [InlineData("{consignee}/{yyyy}/####", "C0457/2026/0007")]
    [InlineData("AX-#####", "AX-00007")]
    public void An_own_pattern_accepts_every_date_wildcard_and_the_consignee(string pattern, string expected)
    {
        Assert.Null(NumberTemplate.ValidateClientPattern(pattern, Moment));
        Assert.Equal(expected, NumberTemplate.Render(pattern, 7, new NumberTemplate.Values(Moment, null, "C0457")));
    }

    [Fact]
    public void A_consignee_without_code_collapses_the_separator()
    {
        Assert.Equal("AX-007", NumberTemplate.Render("AX-{consignee}-###", 7, new NumberTemplate.Values(Moment, null, null)));
        Assert.Equal("2026-0007", NumberTemplate.Render("{consignee}-{yyyy}-####", 7, new NumberTemplate.Values(Moment, null, "")));
    }

    [Fact]
    public void An_own_pattern_with_client_is_rejected_with_a_clear_message()
    {
        Assert.Equal("El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.",
            NumberTemplate.ValidateClientPattern("AX-{client}-#####", Moment));
        Assert.Equal(NumberTemplate.ClientPatternClientMessage, NumberTemplate.ValidateClientPattern("{client}{consignee}###", Moment));
    }

    [Fact]
    public void Own_pattern_errors_have_the_exact_messages()
    {
        Assert.Equal("El comodín {cliente} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss} o {consignee}.", NumberTemplate.ValidateClientPattern("AX-{cliente}-###", Moment));
        Assert.Equal("Falta cerrar una llave del patrón.", NumberTemplate.ValidateClientPattern("AX-{yyyy-###", Moment));
        Assert.Equal("El patrón debe incluir al menos un '#' para el consecutivo.", NumberTemplate.ValidateClientPattern("AX-{yyyy}", Moment));
        Assert.Equal("El patrón es obligatorio.", NumberTemplate.ValidateClientPattern("  ", Moment));
        Assert.Equal("Carácter no permitido en el patrón: ' '. Use letras, dígitos y - _ / . # @.", NumberTemplate.ValidateClientPattern("AX ###", Moment));
        // escrito: hasta 40 (la columna); con llaves el mensaje lo explica
        Assert.Equal("El formato no puede exceder 40 caracteres tal como se escribe (con las llaves de los comodines).",
            NumberTemplate.ValidateClientPattern("AX-{yyyy}{MM}{dd}{HH}{mm}{ss}-{yy}-##########", Moment));
        Assert.Equal("El patrón no puede exceder 40 caracteres.", NumberTemplate.ValidateClientPattern("A" + new string('#', 40), Moment));
        // resuelto: el peor caso (consignatario de 20) contra 40
        Assert.Equal("Con ese patrón el número queda de 41 caracteres (resuelto: AXISCARE-NNNNNNNNNNNNNNNNNNNN-00000000001); el máximo es 40.",
            NumberTemplate.ValidateClientPattern("AXISCARE-{consignee}-###########", Moment));
        Assert.Null(NumberTemplate.ValidateClientPattern("AXISCARE-{consignee}-##########", Moment));
    }

    [Theory]
    [InlineData("AX-#####")]
    [InlineData("ORD/@-####")]
    [InlineData("A.B_C-#")]
    [InlineData("FAC-#####")]
    public void A_pattern_without_braces_is_valid_exactly_as_before(string pattern)
    {
        Assert.Null(NumberFormat.Validate(pattern));
        Assert.Null(NumberTemplate.ValidateClientPattern(pattern, Moment));
        Assert.Equal(NumberFormat.Resolve(pattern, 123), NumberTemplate.Render(pattern, 123, new NumberTemplate.Values(Moment)));
    }

    // ---------------------------------------------------------------- plan: formato propio, compañía, contador por cliente y reinicio

    [Fact]
    public void A_client_with_its_own_pattern_keeps_it_and_its_counter()
    {
        var plan = CompanyNumbering.Plan(NumberDocumentCatalog.Order, "ORD-{yyyy}-#####", NumberResetPeriods.Year, NumberContext.ForClientNumber(42, "AXIS", "AX-#####", "C0457"), Moment);
        Assert.True(plan.IsOwnPattern);
        Assert.Equal(new NumberCounterScope(42, ""), plan.Scope);   // su formato no lleva el año: no se reinicia (y sigue en la fila de siempre)
        Assert.Equal(NumberResetPeriods.Never, plan.ResetPeriod);
        Assert.Equal("AX-00031", Draw(plan, 31));
    }

    [Fact]
    public void A_client_without_own_pattern_uses_the_company_pattern_with_its_own_counter()
    {
        var plan = CompanyNumbering.Plan(NumberDocumentCatalog.Order, "ENV-{consignee}-####", NumberResetPeriods.Never, NumberContext.ForClientNumber(42, "AXIS", null, "C0457"), Moment);
        Assert.False(plan.IsOwnPattern);
        Assert.Equal(new NumberCounterScope(42, ""), plan.Scope);
        Assert.Equal("ENV-C0457-0005", Draw(plan, 5, "C0457"));
        Assert.Equal("ENV-0005", Draw(plan, 5, ""));
    }

    [Fact]
    public void The_factory_invoice_of_a_client_is_FCL_and_the_order_is_ORD()
    {
        Assert.Equal("FCL-#####", NumberDocumentCatalog.Invoice.DefaultPattern);
        Assert.Equal("FAC-#####", Teikem.Domain.Billing.BillingCodes.NumberPattern);   // la factura de Facturación no cambia
        var ctx = NumberContext.ForClientNumber(7, "C7", null, "");
        Assert.Equal("FCL-00001", Draw(CompanyNumbering.Plan(NumberDocumentCatalog.Invoice, NumberDocumentCatalog.Invoice.DefaultPattern, NumberResetPeriods.Never, ctx, Moment), 1));
        Assert.Equal("ORD-00001", Draw(CompanyNumbering.Plan(NumberDocumentCatalog.Order, NumberDocumentCatalog.Order.DefaultPattern, NumberResetPeriods.Never, ctx, Moment), 1));
        // un cliente con su formato de factura propio («FAC-…» incluido) no cambia
        var own = CompanyNumbering.Plan(NumberDocumentCatalog.Invoice, "FCL-#####", NumberResetPeriods.Never, NumberContext.ForClientNumber(7, "C7", "FAC-#####", ""), Moment);
        Assert.Equal("FAC-00012", Draw(own, 12));
    }

    [Fact]
    public void The_company_reset_runs_per_client_and_is_reduced_to_what_the_own_pattern_covers()
    {
        var company = CompanyNumbering.Plan(NumberDocumentCatalog.Order, "ORD-{yyyy}{MM}-####", NumberResetPeriods.Month, NumberContext.ForClientNumber(9, "C9", null, null), Moment);
        Assert.Equal(new NumberCounterScope(9, "202612"), company.Scope);
        // formato propio con año y mes, compañía cada día ⇒ cada mes (lo más fino que cubre)
        var own = CompanyNumbering.Plan(NumberDocumentCatalog.Order, "ORD-{yyyy}{MM}{dd}-####", NumberResetPeriods.Day, NumberContext.ForClientNumber(9, "C9", "AX-{yy}{MM}-###", null), Moment);
        Assert.Equal(NumberResetPeriods.Month, own.ResetPeriod);
        Assert.Equal(new NumberCounterScope(9, "202612"), own.Scope);
        Assert.Equal("AX-2612-004", Draw(own, 4));
        // formato propio con año y día, compañía nunca ⇒ nunca
        var never = CompanyNumbering.Plan(NumberDocumentCatalog.Order, "ORD-#####", NumberResetPeriods.Never, NumberContext.ForClientNumber(9, "C9", "AX-{yyyy}-###", null), Moment);
        Assert.Equal(new NumberCounterScope(9, ""), never.Scope);
    }

    [Fact]
    public void A_per_client_number_without_client_is_a_programming_error()
        => Assert.Throws<ArgumentException>(() => CompanyNumbering.Plan(NumberDocumentCatalog.Order, "ORD-#####", NumberResetPeriods.Never, NumberContext.None, Moment));

    [Fact]
    public void A_stored_own_pattern_that_is_no_longer_valid_falls_back_to_the_company_pattern()
    {
        var plan = CompanyNumbering.Plan(NumberDocumentCatalog.Order, "ENV-#####", NumberResetPeriods.Never, NumberContext.ForClientNumber(3, "C3", "AX-{client}-###", null), Moment);
        Assert.False(plan.IsOwnPattern);
        Assert.Equal("ENV-00002", Draw(plan, 2));
        // y un patrón de compañía con {client} (no se puede guardar) cae a la fábrica
        var bad = CompanyNumbering.Plan(NumberDocumentCatalog.Order, "ENV-{client}-#####", NumberResetPeriods.Never, NumberContext.ForClientNumber(3, "C3", null, null), Moment);
        Assert.Equal("ORD-00002", Draw(bad, 2));
    }

    [Fact]
    public void The_package_has_no_company_pattern_and_its_own_pattern_never_resets()
    {
        Assert.False(NumberDocumentCatalog.Contains(NumberKinds.Package));
        var plan = CompanyNumbering.Plan(NumberDocumentCatalog.Package, NumberDocumentCatalog.Package.DefaultPattern, NumberDocumentCatalog.Package.DefaultReset,
            NumberContext.ForClientNumber(5, "C5", "PK-{yyyy}-{consignee}-####", "C0457"), Moment);
        Assert.True(plan.IsOwnPattern);
        Assert.Equal(new NumberCounterScope(5, ""), plan.Scope);
        Assert.Equal("PK-2026-C0457-0001", Draw(plan, 1, "C0457"));
    }

    [Fact]
    public void Company_documents_keep_the_lote_250_scope()
    {
        // un documento de la compañía sin {client} sigue con el contador de la compañía aunque traiga cliente
        var plan = CompanyNumbering.Plan(NumberDocumentCatalog.Get(Teikem.Domain.Sales.SalesCodes.NumberKind), "OV-#####", NumberResetPeriods.Never, NumberContext.ForClient(4, "C4"), Moment);
        Assert.Equal(new NumberCounterScope(null, ""), plan.Scope);
        var withClient = CompanyNumbering.Plan(NumberDocumentCatalog.Get(Teikem.Domain.Sales.SalesCodes.NumberKind), "OV-{client}-#####", NumberResetPeriods.Never, NumberContext.ForClient(4, "C4"), Moment);
        Assert.Equal(new NumberCounterScope(4, ""), withClient.Scope);
        Assert.True(withClient.UsesClientCode);
    }

    // ---------------------------------------------------------------- reinicio cubierto, patrón efectivo y validación de la compañía

    [Theory]
    [InlineData("AX-#####", NumberResetPeriods.Day, NumberResetPeriods.Never)]
    [InlineData("AX-{yyyy}-#####", NumberResetPeriods.Day, NumberResetPeriods.Year)]
    [InlineData("AX-{yy}{MM}-#####", NumberResetPeriods.Day, NumberResetPeriods.Month)]
    [InlineData("AX-{yy}{MM}{dd}-#####", NumberResetPeriods.Day, NumberResetPeriods.Day)]
    [InlineData("AX-{yy}{MM}{dd}-#####", NumberResetPeriods.Year, NumberResetPeriods.Year)]
    [InlineData("AX-{MM}{dd}-#####", NumberResetPeriods.Day, NumberResetPeriods.Never)]
    [InlineData("AX-{yyyy}-#####", "RARO", NumberResetPeriods.Never)]
    public void The_covered_reset_never_repeats_a_number(string pattern, string asked, string expected)
        => Assert.Equal(expected, NumberResetPeriods.Covered(asked, NumberTemplate.Parse(pattern)));

    [Fact]
    public void The_effective_pattern_is_own_then_company_then_factory()
    {
        var none = new NumberingSettings(false, false, null, null, null);
        Assert.Equal("ENV-####", NumberingRules.EffectivePattern(NumberKinds.Order, none, "ENV-####"));
        Assert.Equal("ORD-#####", NumberingRules.EffectivePattern(NumberKinds.Order, none));
        Assert.Equal("FCL-#####", NumberingRules.EffectivePattern(NumberKinds.Invoice, none));
        Assert.Equal("AX-####", NumberingRules.EffectivePattern(NumberKinds.Invoice, new NumberingSettings(false, false, null, " AX-#### ", null), "ENV-####"));
    }

    [Fact]
    public void The_company_pattern_of_a_per_client_document_explains_why_it_cannot_have_client()
    {
        Assert.Equal("El documento «Número de envío» ya lleva el consecutivo de cada cliente; no puede llevar {client}.",
            NumberTemplate.Validate(NumberDocumentCatalog.Order, "ORD-{client}-#####", NumberResetPeriods.Never, Moment));
        Assert.Null(NumberTemplate.Validate(NumberDocumentCatalog.Invoice, "FCL-{yyyy}-{consignee}-#####", NumberResetPeriods.Year, Moment));
        Assert.Equal(NumberResetPeriods.YearNotCoveredMessage, NumberTemplate.Validate(NumberDocumentCatalog.Invoice, "FCL-#####", NumberResetPeriods.Year, Moment));
        // un documento de la compañía conserva el mensaje del Lote 250
        Assert.Equal("El documento «Orden de compra» no tiene cliente; no puede llevar {client}.",
            NumberTemplate.Validate(NumberDocumentCatalog.Get(NumberKinds.Purchase), "PO-{client}-#####", NumberResetPeriods.Never, Moment));
    }

    // ---------------------------------------------------------------- el contador de las pruebas sigue el mismo plan

    [Fact]
    public async Task The_in_memory_counter_numbers_per_client_with_the_same_plan()
    {
        var seq = new InMemoryNumberSequence { UtcNow = () => new DateTime(2026, 12, 2, 18, 5, 9, DateTimeKind.Utc) };
        Assert.Equal("ORD-00001", await seq.NextNumberAsync(NumberKinds.Order, NumberContext.ForClientNumber(1, "A", null, ""), default));
        Assert.Equal("ORD-00002", await seq.NextNumberAsync(NumberKinds.Order, NumberContext.ForClientNumber(1, "A", null, ""), default));
        Assert.Equal("ORD-00001", await seq.NextNumberAsync(NumberKinds.Order, NumberContext.ForClientNumber(2, "B", null, ""), default));
        Assert.Equal("FCL-00001", await seq.NextNumberAsync(NumberKinds.Invoice, NumberContext.ForClientNumber(1, "A", null, ""), default));
        Assert.Equal("AX-C0457-003", await seq.NextNumberAsync(NumberKinds.Order, NumberContext.ForClientNumber(1, "A", "AX-{consignee}-###", "C0457"), default));
        // el formato propio que desborda (40 caracteres con un solo '#', consecutivo 10) sin consignatario: el 409 de siempre
        for (var i = 0; i < 9; i++) await seq.NextNumberAsync(NumberKinds.Order, NumberContext.ForClientNumber(9, "Z", null, ""), default);
        var ex = await Assert.ThrowsAsync<ConflictException>(() => seq.NextNumberAsync(NumberKinds.Order,
            NumberContext.ForClientNumber(9, "Z", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABC#", ""), default));
        Assert.Equal(NumberingRules.GeneratedTooLongMessage(NumberKinds.Order), ex.Message);
    }
}
