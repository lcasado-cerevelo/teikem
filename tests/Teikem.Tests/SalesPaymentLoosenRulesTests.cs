using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Xunit;
using L = Teikem.Domain.Sales.SalesPaymentLoosenRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 260 — reglas puras de «la forma de pago de una orden no puede ser más flexible que la del perfil del cliente»: la matriz completa perfil × forma escogida ×
/// permiso (y el motivo), el orden de estrictez de la lista, el motivo (vacío, espacios, 300, 301), «mismo término = permitido» y el permiso en las plantillas de rol.
/// </summary>
public sealed class SalesPaymentLoosenRulesTests
{
    private static readonly string?[] Profiles = { null, "", "COD", "CHEQUE", "CASH", "ACH", "NET15", "NET20", "NET30", "NET45", "NET60", "PK_BY_REP", "CONSIGNMENT", "RARO" };

    private static readonly (string? Method, string? Term)[] Choices =
    {
        (null, null), ("COD_CHECK", null), ("COD_CASH", null), ("COD_ACH", null),
        ("CREDIT", "NET15"), ("CREDIT", "NET20"), ("CREDIT", "NET30"), ("CREDIT", "NET45"), ("CREDIT", "NET60"), ("CREDIT", "PK_BY_REP"), ("CONSIGNMENT", null),
    };

    /// <summary>
    /// Lote 271 (pedido de Luis) — lo que se permite SIN el permiso «Cambiar términos de pago», escrito a mano: SOLO la forma del cliente (bloqueada). Un cliente contra
    /// entrega sin decir cómo (COD), sin término o con uno desconocido acepta las tres de contra entrega; nada escogido no cambia nada.
    /// </summary>
    private static bool ExpectedAllowed(string? profile, string? method, string? term)
    {
        if (method is null) return true;
        return (profile ?? string.Empty) switch
        {
            "CHEQUE" => method == "COD_CHECK",
            "CASH" => method == "COD_CASH",
            "ACH" => method == "COD_ACH",
            "NET15" or "NET20" or "NET30" or "NET45" or "NET60" => method == "CREDIT" && term == profile,
            "PK_BY_REP" => method == "CREDIT" && term == "PK_BY_REP",
            "CONSIGNMENT" => method == "CONSIGNMENT",
            _ => method.StartsWith("COD_", StringComparison.Ordinal),
        };
    }

    /// <summary>Lote 260 — ¿más flexible que el perfil? (IsLooser, que sigue igual para ordenar y explicar), escrito a mano.</summary>
    private static bool ExpectedNotLooser(string? profile, string? method, string? term)
    {
        if (method is null || method.StartsWith("COD_", StringComparison.Ordinal)) return true;   // nada escogido o contra entrega: siempre
        var p = profile ?? string.Empty;
        return p switch
        {
            "NET15" => method == "CREDIT" && term is "NET15",
            "NET20" => method == "CREDIT" && term is "NET15" or "NET20",
            "NET30" => method == "CREDIT" && term is "NET15" or "NET20" or "NET30",
            "NET45" => method == "CREDIT" && term is "NET15" or "NET20" or "NET30" or "NET45",
            "NET60" => method == "CREDIT" && term is "NET15" or "NET20" or "NET30" or "NET45" or "NET60",
            "PK_BY_REP" => method == "CREDIT" && term == "PK_BY_REP",
            "CONSIGNMENT" => method == "CONSIGNMENT",
            _ => false,   // sin término, COD, CHEQUE, CASH, ACH o desconocido = contra entrega: nada de crédito ni especiales
        };
    }

    public static IEnumerable<object?[]> Matrix()
    {
        foreach (var p in Profiles)
            foreach (var (m, t) in Choices)
                foreach (var perm in new[] { false, true })
                    yield return new object?[] { p, m, t, perm };
    }

    [Theory]
    [MemberData(nameof(Matrix))]
    public void The_full_matrix_profile_by_choice_by_permission(string? profile, string? method, string? term, bool hasPermission)
    {
        var allowed = ExpectedAllowed(profile, method, term);
        Assert.Equal(!ExpectedNotLooser(profile, method, term), L.IsLooser(profile, method, term));
        Assert.Equal(!allowed, L.DiffersFromClient(profile, method, term));
        Assert.Equal(allowed, L.IsAllowedWithoutPermission(profile, method, term));
        var expected = allowed ? L.Outcome.Allowed : hasPermission ? L.Outcome.NoteRequired : L.Outcome.Forbidden;
        Assert.Equal(expected, L.Decide(profile, method, term, hasPermission, null));
        Assert.Equal(expected, L.Decide(profile, method, term, hasPermission, "   "));   // solo espacios = sin motivo
        Assert.Equal(allowed || hasPermission ? L.Outcome.Allowed : L.Outcome.Forbidden, L.Decide(profile, method, term, hasPermission, "El cliente pagó todo a tiempo"));
    }

    [Theory]
    [InlineData("NET30", "CREDIT", "NET30")]
    [InlineData("NET15", "CREDIT", "net15")]
    [InlineData("PK_BY_REP", "CREDIT", "PK_BY_REP")]
    [InlineData("CONSIGNMENT", "CONSIGNMENT", null)]
    [InlineData("CHEQUE", "COD_CHECK", null)]
    [InlineData("COD", "COD_ACH", null)]
    [InlineData("cash", "COD_CASH", null)]
    public void The_same_term_is_always_allowed(string profile, string method, string? term)
    {
        Assert.False(L.IsLooser(profile, method, term));
        Assert.False(L.DiffersFromClient(profile, method, term));   // Lote 271: la del cliente siempre se puede sin el permiso
        var (pm, pt) = SalesPaymentRules.Prefill(profile);
        if (pm is not null) Assert.False(L.DiffersFromClient(profile, pm, pt));   // la prellenada nunca exige el permiso
    }

    [Fact]
    public void Levels_follow_the_strictness_order()
    {
        Assert.Equal(new L.Level(L.KindCod, 0), L.OfProfile(null));
        Assert.Equal(new L.Level(L.KindCod, 0), L.OfProfile("ACH"));
        Assert.Equal(new L.Level(L.KindCod, 0), L.OfProfile("RARO"));
        Assert.Equal(new L.Level(L.KindCredit, 45), L.OfProfile(" net45 "));
        Assert.Equal(new L.Level(L.KindPaidByRep, 0), L.OfProfile("PK_BY_REP"));
        Assert.Equal(new L.Level(L.KindConsignment, 0), L.OfProfile("CONSIGNMENT"));
        Assert.Equal(new L.Level(L.KindNone, 0), L.OfChoice(null, null));
        Assert.Equal(new L.Level(L.KindCredit, 20), L.OfChoice("credit", "NET20"));
        Assert.Equal(new L.Level(L.KindPaidByRep, 0), L.OfChoice("CREDIT", "PK_BY_REP"));
        Assert.Equal(90, L.CreditDays("NET90"));
        Assert.Null(L.CreditDays("PK_BY_REP"));
        Assert.True(L.IsLooser("NET60", "CREDIT", "NET90"));   // un término más largo que los del catálogo también se compara por días
        Assert.False(L.IsLooser("NET90", "CREDIT", "NET60"));
    }

    [Fact]
    public void The_list_goes_from_strictest_to_most_flexible_and_the_short_list_is_a_prefix_or_the_same_special()
    {
        var terms = new[] { "COD", "NET60", "NET15", "NET30", "CHEQUE", "CASH", "ACH", "NET20", "NET45", "CONSIGNMENT", "PK_BY_REP" };
        var all = L.AllChoices(terms);
        Assert.Equal(new[]
        {
            "COD_CHECK", "COD_CASH", "COD_ACH", "CREDIT NET15", "CREDIT NET20", "CREDIT NET30", "CREDIT NET45", "CREDIT NET60", "CREDIT PK_BY_REP", "CONSIGNMENT",
        }, all.Select(c => c.Term is null ? c.Method : $"{c.Method} {c.Term}"));

        string[] Short(string? profile) => L.AllowedChoices(profile, terms).Select(c => c.Term ?? c.Method).ToArray();
        // Lote 271: sin el permiso, solo la del cliente (contra entrega sin decir cómo: las tres)
        Assert.Equal(new[] { "COD_CHECK", "COD_CASH", "COD_ACH" }, Short(null));
        Assert.Equal(new[] { "COD_CHECK", "COD_CASH", "COD_ACH" }, Short("COD"));
        Assert.Equal(new[] { "COD_CHECK" }, Short("CHEQUE"));
        Assert.Equal(new[] { "NET30" }, Short("NET30"));
        Assert.Equal(new[] { "NET60" }, Short("NET60"));
        Assert.Equal(new[] { "PK_BY_REP" }, Short("PK_BY_REP"));
        Assert.Equal(new[] { "CONSIGNMENT" }, Short("CONSIGNMENT"));
    }

    [Fact]
    public void The_note_is_trimmed_empty_is_null_and_up_to_300()
    {
        Assert.Equal((null, null), L.NormalizeNote(null));
        Assert.Equal((null, null), L.NormalizeNote("   "));
        Assert.Equal(("Cliente de años", (string?)null), L.NormalizeNote("  Cliente de años  "));
        Assert.Equal((new string('a', 300), (string?)null), L.NormalizeNote(new string('a', 300)));
        Assert.Equal((null, "El motivo de la forma de pago puede tener hasta 300 caracteres."), L.NormalizeNote(new string('a', 301)));
        Assert.Equal((new string('a', 300), (string?)null), L.NormalizeNote(" " + new string('a', 300) + " "));   // se mide recortado
    }

    [Fact]
    public void Messages_are_exact_and_same_detects_unchanged()
    {
        Assert.Equal("Falta el permiso 'sales.payment.loosen'.", L.PermissionMissing);
        Assert.Equal("Indique el motivo de la forma de pago distinta de la del cliente.", L.NoteRequired);
        Assert.Equal("Forma de pago distinta de la del cliente autorizada por Ana Supervisora: Cliente de años",
            L.HistoryComment("Ana Supervisora", "Cliente de años"));
        Assert.True(L.Same("credit", "net30", "CREDIT", "NET30"));
        Assert.True(L.Same(null, "", null, null));
        Assert.False(L.Same("CREDIT", "NET30", "CREDIT", "NET45"));
        Assert.False(L.Same("COD_CASH", null, "COD_CHECK", null));
    }

    [Fact]
    public void The_messages_have_their_english_version()
    {
        var en = new Teikem.Infrastructure.Localization.MessageLocalizer();
        Assert.Equal("Missing permission 'sales.payment.loosen'.", en.Localize(L.PermissionMissing, "en"));
        Assert.Equal("Enter the reason for the payment method that differs from the client's.", en.Localize(L.NoteRequired, "en"));
        Assert.Equal("The payment method Credit (Net 45) differs from the client's (Net 30): only someone with the \u201cChange payment terms\u201d permission (sales.payment.loosen) can change it, with a reason.",
            en.Localize(string.Format(L.ExplanationFormat, "Credit (Net 45)", "Net 30"), "en"));
        Assert.Equal("The payment method Credit (Net 15) differs from the client's (no payment term: cash on delivery): only someone with the \u201cChange payment terms\u201d permission (sales.payment.loosen) can change it, with a reason.",
            en.Localize(string.Format(L.ExplanationNoTermFormat, "Credit (Net 15)"), "en"));
    }

    [Fact]
    public void Only_sales_supervisor_and_tenant_admin_templates_bring_the_permission()
    {
        Assert.Contains(PermissionCatalog.All, p => p.Code == "sales.payment.loosen" && p.Category == "BILLING"
            && p.LabelEs == "Cambiar términos de pago" && p.LabelEn == "Change payment terms");   // Lote 271: solo cambió la etiqueta
        foreach (var (role, codes) in PermissionCatalog.RoleTemplates)
            Assert.Equal(role is "TenantAdmin" or "SalesSupervisor", codes.Contains(PermissionCatalog.SalesPaymentLoosen));
        Assert.Contains(PermissionCatalog.SalesPaymentLoosen, PermissionDisplayOrder.Codes);
    }
}
