using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Xunit;
using P = Teikem.Domain.Sales.SalesPaymentTermAuthRules;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 2 del plan de ventas y rutas) — reglas puras de la autorización del cambio de término de pago: cuándo someter abre la solicitud,
/// qué pasa al modificar la forma de pago de una orden solicitada (crear, reemplazar, retirar), a qué forma vuelve la orden al rechazarla, el tipo de la cola y el
/// permiso nuevo en el catálogo y en las plantillas.
/// </summary>
public sealed class SalesPaymentTermAuthRulesTests
{
    [Theory]
    [InlineData(true, false, false, true)]    // distinta, orden normal, sin poder aprobar: se pide
    [InlineData(true, false, true, false)]    // quien puede aprobar se lo aprueba solo
    [InlineData(true, true, false, false)]    // la adición interna hereda la de la madre
    [InlineData(false, false, false, false)]  // la del cliente: nada que pedir
    public void Submitting_opens_a_request_only_for_a_different_term_without_the_approve_permission(bool differs, bool addition, bool canApprove, bool expected)
        => Assert.Equal(expected, P.NeedsAuthorization(differs, addition, canApprove));

    [Theory]
    [InlineData(false, false, true, false, P.SyncAction.Create)]
    [InlineData(true, true, true, false, P.SyncAction.None)]       // la misma forma pendiente: nada
    [InlineData(true, false, true, false, P.SyncAction.Replace)]   // otra forma distinta: se reemplaza
    [InlineData(true, false, false, false, P.SyncAction.Withdraw)] // volvió a la del cliente
    [InlineData(true, false, true, true, P.SyncAction.Withdraw)]   // la cambió quien aprueba: su cambio manda
    [InlineData(false, false, false, false, P.SyncAction.None)]
    [InlineData(false, false, true, true, P.SyncAction.None)]
    public void Changing_the_payment_of_a_requested_order_creates_replaces_or_withdraws_the_request(bool hasPending, bool same, bool differs, bool canApprove, P.SyncAction expected)
        => Assert.Equal(expected, P.Sync(hasPending, same, differs, canApprove));

    [Fact]
    public void The_auto_withdraw_note_says_why()
    {
        Assert.Equal(P.ReplacedNote, P.AutoWithdrawNote(P.SyncAction.Replace, false));
        Assert.Equal(P.BackToClientNote, P.AutoWithdrawNote(P.SyncAction.Withdraw, false));
        Assert.Equal(P.SupersededByApproverNote, P.AutoWithdrawNote(P.SyncAction.Withdraw, true));
    }

    [Theory]
    [InlineData("NET30", SalesPaymentMethods.Credit, "NET30")]
    [InlineData("CHEQUE", SalesPaymentMethods.CodCheck, null)]
    [InlineData("CONSIGNMENT", SalesPaymentMethods.Consignment, null)]
    [InlineData("PK_BY_REP", SalesPaymentMethods.Credit, "PK_BY_REP")]
    [InlineData(null, null, null)]     // sin término: la orden queda sin forma (contra entrega sin decir cómo)
    [InlineData("COD", null, null)]
    public void Rejecting_goes_back_to_the_client_profile(string? clientTerm, string? method, string? term)
        => Assert.Equal((method, term), P.RevertTarget(clientTerm));

    [Fact]
    public void Consignment_only_stays_when_going_back_to_consignment()
    {
        Assert.True(P.KeepConsignment(true, SalesPaymentMethods.Consignment));
        Assert.False(P.KeepConsignment(true, SalesPaymentMethods.Credit));
        Assert.False(P.KeepConsignment(false, SalesPaymentMethods.Consignment));
    }

    [Theory]
    [InlineData(null, null, true, null)]
    [InlineData("", "OVERDUE", true, "OVERDUE")]
    [InlineData(" payment_term ", null, true, SalesAuthCodes.KindPaymentTerm)]
    [InlineData("credit", null, false, null)]
    public void The_kind_is_parsed(string? raw, string? fallback, bool valid, string? kind)
        => Assert.Equal((kind, valid), P.ParseKind(raw, fallback));

    [Fact]
    public void Labels_and_messages()
    {
        Assert.Equal("Crédito (30 días)", P.PaymentLabel("Crédito", "30 días"));
        Assert.Equal("Contra entrega: cheque", P.PaymentLabel("Contra entrega: cheque", null));
        Assert.Equal(string.Empty, P.PaymentLabel(null, null));
        Assert.Equal("Cambio de término de pago a Crédito (60 días) rechazado por Luis: no tiene crédito. La orden vuelve a la forma de pago del cliente (30 días).",
            P.RejectedAudit("Crédito (60 días)", "Luis", "no tiene crédito", "30 días"));
        Assert.True(P.IsPaymentTerm(SalesAuthCodes.KindPaymentTerm));
        Assert.False(P.IsPaymentTerm(SalesAuthCodes.KindOverdue));
        Assert.Equal(new[] { "OVERDUE", "PAYMENT_TERM" }, SalesAuthCodes.Kinds);
    }

    [Fact]
    public void The_approve_permission_is_in_the_catalog_and_goes_to_supervisor_office_and_admin_but_not_to_the_seller()
    {
        Assert.Contains(PermissionCatalog.All, p => p.Code == "sales.payment.approve" && p.Category == "BILLING");
        foreach (var role in new[] { "SalesSupervisor", "SalesOffice", "TenantAdmin" })
            Assert.Contains(PermissionCatalog.SalesPaymentApprove, PermissionCatalog.RoleTemplates[role]);
        Assert.DoesNotContain(PermissionCatalog.SalesPaymentApprove, PermissionCatalog.RoleTemplates["Sales"]);
        Assert.DoesNotContain(PermissionCatalog.SalesPaymentLoosen, PermissionCatalog.RoleTemplates["Sales"]);   // el vendedor no cambia el término sin que se lo den
    }
}
