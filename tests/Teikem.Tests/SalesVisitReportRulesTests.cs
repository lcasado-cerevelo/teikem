using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Documents;
using Xunit;
using R = Teikem.Domain.Sales.SalesVisitReportRules;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 1) — reglas puras del informe diario de visitas: normalizar y validar el formulario, qué le falta a una visita (pendiente), qué permite
/// cada estatus (someter, reabrir), el período de la lista, el texto del inventario, el resumen calculado y el texto narrativo en los dos idiomas.
/// </summary>
public class SalesVisitReportRulesTests
{
    private static readonly DateOnly Day = new(2026, 12, 15);

    [Fact]
    public void Actions_are_normalized_without_repeats_in_catalog_order_and_unknown_ones_fail()
    {
        var (codes, error) = R.NormalizeActions(new[] { " followup", "ORDER", "order", null, "" });
        Assert.Null(error);
        Assert.Equal(new[] { SalesVisitActions.Order, SalesVisitActions.FollowUp }, codes);
        Assert.Equal(R.ActionInvalidMessage, R.NormalizeActions(new[] { "DANCE" }).Error);
        Assert.Equal((SalesVisitContactRoles.Buyer, (string?)null), R.NormalizeOne(" buyer ", SalesVisitContactRoles.All, R.ContactRoleInvalidMessage));
        Assert.Equal(((string?)null, (string?)null), R.NormalizeOne("  ", SalesVisitContactRoles.All, R.ContactRoleInvalidMessage));
        Assert.Equal(R.ReasonInvalidMessage, R.NormalizeOne("NOPE", SalesVisitNoOrderReasons.All, R.ReasonInvalidMessage).Error);
        Assert.Equal(R.NoteTooLongMessage, R.Text(new string('a', 1001), R.NoteMax, R.NoteTooLongMessage).Error);
        Assert.Equal("hola", R.Text("  hola ", R.NoteMax, R.NoteTooLongMessage).Text);
    }

    [Fact]
    public void The_form_is_validated_with_the_exact_messages()
    {
        var none = Array.Empty<R.InventoryInput>();
        var cat = Guid.NewGuid();
        Assert.Null(R.Validate(new[] { SalesVisitActions.Offer }, SalesVisitNoOrderReasons.HasStock, Day, Day.AddDays(10), null, none, 0, hasOrder: false));
        Assert.Equal(R.ReasonWithOrderMessage, R.Validate(new[] { SalesVisitActions.Order }, SalesVisitNoOrderReasons.HasStock, Day, null, null, none, 0, false)!.Value.Message);
        Assert.Equal(R.ReasonWithOrderMessage, R.Validate(Array.Empty<string>(), SalesVisitNoOrderReasons.HasStock, Day, null, null, none, 0, hasOrder: true)!.Value.Message);
        Assert.Equal(R.CollectionWithoutActionMessage, R.Validate(new[] { SalesVisitActions.Offer }, null, Day, null, 10m, none, 0, false)!.Value.Message);
        Assert.Equal(R.CollectionInvalidMessage, R.Validate(new[] { SalesVisitActions.Collection }, null, Day, null, -1m, none, 0, false)!.Value.Message);
        Assert.Null(R.Validate(new[] { SalesVisitActions.Collection }, null, Day, null, 0m, none, 0, false));
        Assert.Equal(R.FollowUpBeforeVisitMessage, R.Validate(new[] { SalesVisitActions.FollowUp }, null, Day, Day.AddDays(-1), null, none, 0, false)!.Value.Message);
        Assert.Equal(R.FollowUpTooFarMessage, R.Validate(new[] { SalesVisitActions.FollowUp }, null, Day, Day.AddDays(400), null, none, 0, false)!.Value.Message);
        Assert.Equal(R.InventoryQuantityMessage, R.Validate(new[] { SalesVisitActions.Offer }, null, Day, null, null, new[] { new R.InventoryInput(cat, 100000) }, 0, false)!.Value.Message);
        Assert.Equal(R.InventoryDuplicateMessage, R.Validate(new[] { SalesVisitActions.Offer }, null, Day, null, null, new[] { new R.InventoryInput(cat, 1), new R.InventoryInput(cat, 2) }, 0, false)!.Value.Message);
        Assert.Equal(R.TooManyCompetitorsMessage, R.Validate(new[] { SalesVisitActions.Offer }, null, Day, null, null, none, 41, false)!.Value.Message);
    }

    [Fact]
    public void Competitors_need_a_valid_place_and_a_brand_or_another_name_and_repeats_are_dropped()
    {
        var qc = Guid.NewGuid();
        var (values, error) = R.NormalizeCompetitors(new[]
        {
            new R.CompetitorInput("pharmacy_counter", qc, null), new R.CompetitorInput("PHARMACY_COUNTER", qc, null), new R.CompetitorInput("FLOOR", null, " Marca X "),
            new R.CompetitorInput("FLOOR", null, "marca x"),
        });
        Assert.Null(error);
        Assert.Equal(2, values.Count);
        Assert.Equal(new R.CompetitorValue(SalesVisitCompetitorPlaces.Floor, null, "Marca X"), values[1]);
        Assert.Equal(R.PlaceInvalidMessage, R.NormalizeCompetitors(new[] { new R.CompetitorInput("SHELF", qc, null) }).Error);
        Assert.Equal(R.CompetitorBrandRequiredMessage, R.NormalizeCompetitors(new[] { new R.CompetitorInput("FLOOR", null, "  ") }).Error);
        Assert.Equal(R.OtherBrandTooLongMessage, R.NormalizeCompetitors(new[] { new R.CompetitorInput("FLOOR", null, new string('x', 61)) }).Error);
    }

    [Fact]
    public void A_visit_is_pending_until_it_has_actions_who_and_why_there_was_no_order()
    {
        Assert.Equal(new[] { R.MissingForm }, R.Missing(false, Array.Empty<string>(), null, null, hasOrder: true));
        Assert.Equal(new[] { R.MissingActions, R.MissingContactRole, R.MissingNoOrderReason }, R.Missing(true, Array.Empty<string>(), null, null, false));
        Assert.Empty(R.Missing(true, new[] { SalesVisitActions.Offer }, SalesVisitContactRoles.Nobody, SalesVisitNoOrderReasons.ComeBack, false));
        // con orden (pedido ligado o la acción ORDER) no hace falta la razón
        Assert.Empty(R.Missing(true, new[] { SalesVisitActions.Order }, SalesVisitContactRoles.Buyer, null, false));
        Assert.Empty(R.Missing(true, new[] { SalesVisitActions.Offer }, SalesVisitContactRoles.Buyer, null, hasOrder: true));
    }

    [Fact]
    public void Submitting_and_reopening_follow_the_status()
    {
        Assert.True(R.CanEdit(null));
        Assert.True(R.CanEdit(SalesVisitReportCodes.Draft));
        Assert.False(R.CanEdit(SalesVisitReportCodes.Submitted));
        Assert.Null(R.CanSubmit(null, Day, Day, 3, 1, 0));
        Assert.Equal((409, R.AlreadySubmittedMessage), R.CanSubmit(SalesVisitReportCodes.Submitted, Day, Day, 3, 1, 0));
        Assert.Equal((400, R.FutureDayMessage), R.CanSubmit(null, Day.AddDays(1), Day, 3, 1, 0));
        Assert.Equal((400, R.NothingToSubmitMessage), R.CanSubmit(SalesVisitReportCodes.Draft, Day, Day, 0, 0, 0));
        Assert.Null(R.CanSubmit(null, Day, Day, 0, 2, 0));   // solo pedidos por teléfono: también se somete
        Assert.Equal((400, R.PendingVisitsTemplate), R.CanSubmit(null, Day, Day, 3, 0, 1));

        Assert.Equal((409, R.ReopenNotSubmittedMessage), R.CanReopen(SalesVisitReportCodes.Draft, "x").Error);
        Assert.Equal((400, R.ReopenReasonRequiredMessage), R.CanReopen(SalesVisitReportCodes.Submitted, "  ").Error);
        Assert.Equal((400, R.ReopenReasonTooLongMessage), R.CanReopen(SalesVisitReportCodes.Submitted, new string('a', 501)).Error);
        Assert.Equal("Falta la nota", R.CanReopen(SalesVisitReportCodes.Submitted, " Falta la nota ").Reason);
    }

    [Fact]
    public void The_list_period_defaults_to_seven_days_and_allows_at_most_93()
    {
        Assert.Equal((Day.AddDays(-6), Day, (string?)null), R.ListRange(null, null, Day));
        Assert.Equal(R.ListRangeMessage, R.ListRange(Day, Day.AddDays(-1), Day).Error);
        Assert.Null(R.ListRange(Day.AddDays(-92), Day, Day).Error);
        Assert.Equal(R.ListRangeMessage, R.ListRange(Day.AddDays(-93), Day, Day).Error);
        Assert.Equal(("LD", (string?)null), R.CategoryCode(" ld "));
        Assert.Equal(R.CategoryCodeInvalidMessage, R.CategoryCode("M-1").Error);
        Assert.Equal(R.CategoryCodeInvalidMessage, R.CategoryCode("ABCDEFG").Error);
    }

    [Fact]
    public void Inventory_text_is_like_the_template()
    {
        var rows = new[] { new R.InventoryText("M", "Monitores", 4), new R.InventoryText("T", "Tirillas", 25), new R.InventoryText("LD", "Lanzadores", 3) };
        Assert.Equal("M4, T25, LD3", R.ShortInventory(rows));
        Assert.Equal("Monitores 4, Tirillas 25, Lanzadores 3", R.LongInventory(rows));
        Assert.Equal(string.Empty, R.ShortInventory(Array.Empty<R.InventoryText>()));
        Assert.Equal(new[] { "M", "T", "L", "LD" }, R.DefaultInventoryCategories.Select(c => c.Code));
        Assert.Contains("Cardinal Health", R.DefaultCompetitorBrands);
    }

    [Fact]
    public void The_summary_counts_like_the_template()
    {
        var visits = new[]
        {
            new R.VisitFacts(true, 20, new[] { SalesVisitActions.Order, SalesVisitActions.Collection }, null, null, 150m, "Carolina", false),
            new R.VisitFacts(false, 10, new[] { SalesVisitActions.FollowUp, SalesVisitActions.ProposalSent }, SalesVisitNoOrderReasons.HasStock, Day.AddDays(20), null, "Carolina", false),
            new R.VisitFacts(false, null, new[] { SalesVisitActions.PhoneClose }, SalesVisitNoOrderReasons.HasStock, null, null, "Loíza", true),
            new R.VisitFacts(false, 30, Array.Empty<string>(), SalesVisitNoOrderReasons.NoSpace, null, null, null, true),
        };
        var orders = new[]
        {
            new R.OrderFacts("1|", "COD cheque", 227.50m, true, SalesOrderMediums.InPerson, "Carolina"),
            new R.OrderFacts("2|30", "Crédito 30", 137.50m, true, null, "Carolina"),
            new R.OrderFacts("1|", "COD cheque", 83.88m, false, SalesOrderMediums.Phone, "Caguas"),
        };
        var s = R.Summarize(visits, orders, code => code == SalesVisitNoOrderReasons.HasStock ? "Tiene inventario" : "No hay espacio");
        Assert.Equal((4, 1, 3), (s.VisitCount, s.VisitsWithOrder, s.VisitsWithoutOrder));
        Assert.Equal((3, 448.88m, 1, 83.88m), (s.OrderCount, s.OrderTotal, s.OrdersWithoutVisit, s.OrdersWithoutVisitTotal));
        Assert.Equal(new[] { ("COD cheque", 2, 311.38m), ("Crédito 30", 1, 137.50m) }, s.SalesByPayment.Select(p => (p.Label, p.OrderCount, p.Total)));
        Assert.Equal((1, 150m), (s.Collections, s.CollectionAmount));
        Assert.Equal(2, s.PhoneCloses);   // una visita con PHONE_CLOSE + un pedido sin visita por teléfono
        Assert.Equal(1, s.ProposalsSent);
        Assert.Equal(1, s.FollowUps);
        Assert.Equal(new[] { "Caguas", "Carolina", "Loíza" }, s.Towns);
        Assert.Equal((60, 20), (s.VisitMinutes, s.AvgVisitMinutes!.Value));
        Assert.Equal(new[] { ("Tiene inventario", 2), ("No hay espacio", 1) }, s.Barriers.Select(b => (b.Label, b.Count)));
        Assert.Equal(2, s.PendingVisits);
    }

    private static R.NarrativeInput Sample() => new("Ana Pérez", "lunes, 14 de diciembre de 2026", "Norte", new[] { "Carolina", "Loíza" }, 2, 1, "$227.50",
        new[] { ("COD cheque", "$227.50") }, 1, "$150.00", 1, 0, new[] { ("Tiene inventario", 1) }, new[] { ("Farmacia Kirie", "01/05/2027") },
        new[]
        {
            new R.NarrativeVisit("Farmacia Metrópolis", "Carolina", "Edamirie", "Recetario", new[] { "Presenté la oferta" }, "Tirillas Prodigy", "$227.50", "COD cheque",
                "Tirillas 5, Monitores 6", new[] { "QC" }, Array.Empty<string>(), null, null, "$150.00", "Habló con la licenciada"),
            new R.NarrativeVisit("Farmacia Kirie", "Loíza", null, null, new[] { "Seguimiento" }, null, null, null, null, Array.Empty<string>(), Array.Empty<string>(),
                "Tiene inventario", "01/05/2027", null, null),
        },
        new[] { new R.NarrativeOrder("Farma Expresso", "Cidra", "Llamada telefónica", "Oferta 6 en 1", "$83.88", "COD cheque") }, "$83.88", "$311.38", "Ajustar la ruta del viernes",
        "45 min");

    [Fact]
    public void The_narrative_reads_like_the_client_reports_in_spanish()
    {
        var p = R.Narrative(Sample(), "es");
        Assert.Equal("El lunes, 14 de diciembre de 2026 visité 2 clientes en Carolina y Loíza. Concreté 1 venta por un total de $227.50 (COD cheque $227.50). Recogí 1 cobro por $150.00. Cierres telefónicos: 1. Tiempo en clientes: 45 min.", p[0]);
        Assert.Equal("Farmacia Metrópolis (Carolina): Hablé con Edamirie (Recetario); vendí Tirillas Prodigy por $227.50, término COD cheque; gestiones: presenté la oferta; inventario: Tirillas 5, Monitores 6; competencia en recetario: QC; en piso: ninguna; cobré $150.00. Nota: Habló con la licenciada.", p[1]);
        Assert.Equal("Farmacia Kirie (Loíza): Gestiones: seguimiento; sin orden: Tiene inventario; seguimiento el 01/05/2027.", p[2]);
        Assert.Equal("Además, recibí 1 pedido sin visita por $83.88. En total vendí $311.38.", p[3]);
        Assert.Equal("Farma Expresso (Cidra), por llamada telefónica: pidió Oferta 6 en 1 por $83.88, término COD cheque.", p[4]);
        Assert.Equal("Las principales barreras para concretar nuevas órdenes fueron: tiene inventario (1).", p[5]);
        Assert.Equal("Oportunidades de seguimiento: Farmacia Kirie (01/05/2027).", p[6]);
        Assert.Equal("Acciones para mañana: Ajustar la ruta del viernes", p[7]);

        // «Nadie disponible» no se escribe como «Hablé con Nadie disponible»
        var nobody = R.Narrative(Sample() with { Visits = new[] { new R.NarrativeVisit("Farmacia Kirie", null, null, null, new[] { "Seguimiento" }, null, null, null, null,
            Array.Empty<string>(), Array.Empty<string>(), "Tiene inventario", null, null, null, NobodyAvailable: true) } }, "es");
        Assert.Equal("Farmacia Kirie: No había nadie disponible; gestiones: seguimiento; sin orden: Tiene inventario.", nobody[1]);
    }

    [Fact]
    public void The_narrative_has_an_english_version()
    {
        var p = R.Narrative(Sample() with { DateText = "Monday, December 14, 2026" }, "en");
        Assert.StartsWith("On Monday, December 14, 2026 I visited 2 clients in Carolina and Loíza. I closed 1 sale for a total of $227.50", p[0]);
        Assert.Contains("competition at the pharmacy counter: QC; on the floor: none", p[1]);
        Assert.StartsWith("I also received 1 order without a visit for $83.88.", p[3]);
        Assert.StartsWith("The main barriers to new orders were:", p[5]);
        Assert.StartsWith("Actions for tomorrow:", p[7]);
        var empty = R.Narrative(Sample() with { VisitCount = 0, SalesCount = 0, Visits = Array.Empty<R.NarrativeVisit>(), OrdersWithoutVisit = Array.Empty<R.NarrativeOrder>(),
            Barriers = Array.Empty<(string, int)>(), FollowUps = Array.Empty<(string, string)>(), Conclusion = null, Towns = Array.Empty<string>(), Collections = 0, PhoneCloses = 0, Minutes = null }, "es");
        Assert.Equal(new[] { "El lunes, 14 de diciembre de 2026 visité 0 clientes. No hubo ventas." }, empty);
    }

    [Fact]
    public void The_pdf_file_name_has_no_accents_and_the_permission_is_in_the_supervisor_templates()
    {
        Assert.Equal("informe-visitas-2026-12-15-ana-perez-diaz.pdf", SalesVisitReportPdfRules.FileName(Day, " Ana Pérez  Díaz"));
        Assert.Equal("informe-visitas-2026-12-15.pdf", SalesVisitReportPdfRules.FileName(Day, ""));
        Assert.Contains(PermissionCatalog.All, p => p.Code == "sales.visitreport.review" && p.Category == "BILLING");
        foreach (var role in new[] { "TenantAdmin", "SalesSupervisor", "SalesOffice" })
            Assert.Contains(PermissionCatalog.SalesVisitReportReview, PermissionCatalog.RoleTemplates[role]);
        Assert.DoesNotContain(PermissionCatalog.SalesVisitReportReview, PermissionCatalog.RoleTemplates["Sales"]);
        Assert.Contains(PermissionCatalog.SalesFieldTrack, PermissionCatalog.RoleTemplates["Sales"]);
    }
}
