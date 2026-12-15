using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Localization;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 10) — reglas puras de «Mis pedidos»: qué hace Borrar y Editar con el pedido propio según su estatus, si es suyo, si ya se recolectó o
/// facturó, si espera autorización o tiene un cambio por aprobar; qué cuenta como «recolectado»; los mensajes en inglés; y el controlador (sales.create, módulo
/// SALES_ORDERS, sin tenant en la petición).
/// </summary>
public sealed class SalesOwnOrderRulesTests
{
    private static SalesOwnOrderFacts F(string status, bool owner = true, bool collected = false, bool billed = false, bool awaiting = false, bool pending = false)
        => new(status, owner, collected, billed, awaiting, pending);

    [Fact]
    public void A_draft_is_discarded_and_edited_in_the_wizard()
    {
        Assert.Equal(new SalesOwnOrderDecision(SalesOwnOrderActions.Discard, SalesOwnOrderActions.EditDraft, null, null), SalesOwnOrderRules.Evaluate(F("DRAFT")));
        Assert.Equal(new SalesOwnOrderDecision(SalesOwnOrderActions.Discard, null, null, SalesAuthRules.LockedMessage), SalesOwnOrderRules.Evaluate(F("draft", awaiting: true)));
    }

    [Fact]
    public void A_requested_order_not_picked_is_cancelled_and_modified()
    {
        Assert.Equal(new SalesOwnOrderDecision(SalesOwnOrderActions.Cancel, SalesOwnOrderActions.Modify, null, null), SalesOwnOrderRules.Evaluate(F("REQUESTED")));
        Assert.Equal(new SalesOwnOrderDecision(SalesOwnOrderActions.Cancel, null, null, SalesOwnOrderRules.PendingChange), SalesOwnOrderRules.Evaluate(F("REQUESTED", pending: true)));
    }

    [Theory]
    [InlineData("REQUESTED", false, true, false, false, SalesOwnOrderRules.NotOwner)]   // no es suyo manda sobre todo
    [InlineData("CANCELLED", true, false, false, false, SalesOwnOrderRules.Cancelled)]
    [InlineData("PARTIAL", true, false, false, false, SalesOwnOrderRules.Collected)]
    [InlineData("SHIPPED", true, false, false, false, SalesOwnOrderRules.Collected)]
    [InlineData("REQUESTED", true, true, false, false, SalesOwnOrderRules.Collected)]
    [InlineData("REQUESTED", true, false, true, false, SalesOwnOrderRules.Billed)]
    [InlineData("DRAFT", true, true, false, false, SalesOwnOrderRules.Collected)]
    [InlineData("SOMETHING", true, false, false, false, SalesOwnOrderRules.Collected)]   // un estatus desconocido no se toca
    [InlineData("CANCELLED", true, true, true, true, SalesOwnOrderRules.Cancelled)]
    public void Everything_else_is_blocked_with_the_exact_reason(string status, bool owner, bool collected, bool billed, bool pending, string reason)
        => Assert.Equal(new SalesOwnOrderDecision(null, null, reason, reason), SalesOwnOrderRules.Evaluate(F(status, owner, collected, billed, pending: pending)));

    [Fact]
    public void Picked_means_partial_shipped_something_dispatched_or_an_active_pick()
    {
        Assert.False(SalesOwnOrderRules.IsCollected("REQUESTED", new[] { 0m, 0m }, Array.Empty<string>()));
        Assert.False(SalesOwnOrderRules.IsCollected("REQUESTED", new[] { 0m }, new[] { PickBatchStatuses.Cancelled }));   // una recolección deshecha no cuenta
        Assert.True(SalesOwnOrderRules.IsCollected("REQUESTED", new[] { 0m, 1m }, Array.Empty<string>()));
        Assert.True(SalesOwnOrderRules.IsCollected("REQUESTED", new[] { 0m }, new[] { PickBatchStatuses.Collected }));
        Assert.True(SalesOwnOrderRules.IsCollected("REQUESTED", new[] { 0m }, new[] { PickBatchStatuses.Packed }));
        Assert.True(SalesOwnOrderRules.IsCollected("PARTIAL", Array.Empty<decimal>(), Array.Empty<string>()));
        Assert.True(SalesOwnOrderRules.IsCollected("SHIPPED", Array.Empty<decimal>(), Array.Empty<string>()));

        var line = new ChangeLineState(1, 1, 10, "MED-1", 5m, 5m, 0m, 0m, 0m, 0m, false, 10m);
        Assert.False(SalesOwnOrderRules.IsCollected(new ChangeOrderState("REQUESTED", SalesDeliveryModes.Delivery, false, new[] { line }, Array.Empty<ChangeBatchState>())));
        Assert.True(SalesOwnOrderRules.IsCollected(new ChangeOrderState("REQUESTED", SalesDeliveryModes.Delivery, false, new[] { line with { QtyShipped = 2m } }, Array.Empty<ChangeBatchState>())));
    }

    [Fact]
    public void Every_message_has_its_english_version()
    {
        var en = new MessageLocalizer();
        Assert.Equal("You can only change or delete the orders you took.", en.Localize(SalesOwnOrderRules.NotOwner, MessageLocalizer.English));
        Assert.Equal("The order has already been picked at the warehouse: you can no longer change or delete it. If a change is needed, ask the sales office.",
            en.Localize(SalesOwnOrderRules.Collected, MessageLocalizer.English));
        Assert.Equal("The order is cancelled: it can no longer be changed or deleted.", en.Localize(SalesOwnOrderRules.Cancelled, MessageLocalizer.English));
        Assert.Equal("The order has already been invoiced: you can no longer change or delete it. If a change is needed, ask the sales office.",
            en.Localize(SalesOwnOrderRules.Billed, MessageLocalizer.English));
        Assert.Equal("The order has a change awaiting approval: wait for the decision before changing it again.", en.Localize(SalesOwnOrderRules.PendingChange, MessageLocalizer.English));
        Assert.Equal("The order is a draft: keep editing it in the order.", en.Localize(SalesOwnOrderRules.DraftUsesWizard, MessageLocalizer.English));
        Assert.Equal("Draft discarded by the sales rep from the app.", en.Localize(SalesOwnOrderRules.DiscardComment, MessageLocalizer.English));
        Assert.Equal("Order cancelled by the sales rep from the app, before it was picked.", en.Localize(SalesOwnOrderRules.CancelComment, MessageLocalizer.English));
    }

    [Fact]
    public void The_controller_asks_for_sales_create_and_the_sales_orders_module_and_never_the_tenant()
    {
        var t = typeof(SalesOrderOwnController);
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.NotNull(t.GetCustomAttribute<AuthorizeAttribute>());
        Assert.Equal("api/v1/sales-orders/{publicId:guid}", t.GetCustomAttribute<RouteAttribute>()!.Template);
        var expected = new Dictionary<string, (string Verb, string Template)>
        {
            ["Options"] = ("GET", "own-options"),
            ["Delete"] = ("POST", "own-delete"),
            ["Change"] = ("POST", "own-changes"),
        };
        var actions = t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly);
        Assert.Equal(expected.Keys.OrderBy(k => k), actions.Select(a => a.Name).OrderBy(n => n));
        foreach (var a in actions)
        {
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesCreate }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(new[] { expected[a.Name].Verb }, http.HttpMethods);
            Assert.Equal(expected[a.Name].Template, http.Template);
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.DoesNotContain(a.GetParameters(), p => string.Equals(p.Name, "tenantId", StringComparison.OrdinalIgnoreCase));
        }
    }
}
