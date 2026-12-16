using System.Reflection;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence.Scripts;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 9 del plan de ventas y rutas) — pedidos parciales: las reglas puras de lo «por confirmar» (SalesPendingConfirmRules) con sus mensajes
/// exactos y su traducción, la ruta de la confirmación, el verificador de invariantes con la línea entera por confirmar, la sección idempotente de update.sql, los
/// contratos con campos opcionales al final y los permisos de las dos entradas nuevas.
/// </summary>
public sealed class SalesPendingConfirmRulesTests
{
    private const string Marker = "2026-12-15 — Pedidos parciales";

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección «Pedidos parciales» en logistica-db-update.sql.");
        var start = sql.LastIndexOf("/* ----", at, StringComparison.Ordinal);
        var next = sql.IndexOf("\n/* ----", at, StringComparison.Ordinal);
        return next < 0 ? sql[start..] : sql[start..next];
    }

    [Fact]
    public void The_pending_quantity_is_optional_not_negative_and_not_above_the_line()
    {
        Assert.Null(SalesPendingConfirmRules.PendingError(null, 5m));
        Assert.Null(SalesPendingConfirmRules.PendingError(0m, 5m));
        Assert.Null(SalesPendingConfirmRules.PendingError(5m, 5m));   // la línea entera puede quedar por confirmar
        Assert.Equal(SalesPendingConfirmRules.PendingNegative, SalesPendingConfirmRules.PendingError(-1m, 5m));
        Assert.Equal(SalesPendingConfirmRules.PendingAboveQuantity, SalesPendingConfirmRules.PendingError(6m, 5m));
        Assert.Equal(SalesPendingConfirmRules.PendingDecimals, SalesPendingConfirmRules.PendingError(1.2345m, 5m));
        Assert.Equal(3m, SalesPendingConfirmRules.Confirmed(5m, 2m));
        Assert.Equal(5m, SalesPendingConfirmRules.Confirmed(5m, null));
        Assert.Equal(0m, SalesPendingConfirmRules.Confirmed(5m, 5m));
    }

    [Fact]
    public void What_is_confirmed_or_discarded_is_all_or_a_valid_part_of_what_is_pending()
    {
        Assert.Equal((4m, (string?)null), SalesPendingConfirmRules.Take(null, 4m, "MED-1"));
        Assert.Equal((1.5m, (string?)null), SalesPendingConfirmRules.Take(1.5m, 4m, "MED-1"));
        Assert.Equal(SalesPendingConfirmRules.QuantityRequired, SalesPendingConfirmRules.Take(0m, 4m, "MED-1").Error);
        Assert.Equal(SalesRules.QuantityDecimals, SalesPendingConfirmRules.Take(1.0001m, 4m, "MED-1").Error);
        Assert.Equal("De MED-1 solo quedan 4 por confirmar.", SalesPendingConfirmRules.Take(5m, 4m, "MED-1").Error);
    }

    [Fact]
    public void The_discard_reason_is_required_and_limited()
    {
        Assert.Equal(SalesPendingConfirmRules.DiscardReasonRequired, SalesPendingConfirmRules.NormalizeReason("  ").Error);
        Assert.Equal("No lo quiso.", SalesPendingConfirmRules.NormalizeReason("  No lo quiso. ").Reason);
        Assert.Equal("El motivo del descarte no puede pasar de 300 caracteres.", SalesPendingConfirmRules.NormalizeReason(new string('x', 301)).Error);
        Assert.Null(SalesPendingConfirmRules.NormalizeReason(new string('x', 300)).Error);
    }

    [Theory]
    [InlineData(SalesOrderStatuses.Draft, false, false, SalesPendingConfirmRoute.DraftInPlace)]
    [InlineData(SalesOrderStatuses.Requested, false, false, SalesPendingConfirmRoute.InPlace)]
    [InlineData(SalesOrderStatuses.Requested, false, true, SalesPendingConfirmRoute.Addition)]   // facturada al solicitar (ON_REQUEST)
    [InlineData(SalesOrderStatuses.Partial, true, false, SalesPendingConfirmRoute.Addition)]
    [InlineData(SalesOrderStatuses.Shipped, true, false, SalesPendingConfirmRoute.Addition)]
    [InlineData(SalesOrderStatuses.Cancelled, false, false, SalesPendingConfirmRoute.Blocked)]
    public void The_route_depends_on_the_status_and_on_what_was_already_picked_or_billed(string status, bool shipped, bool billed, SalesPendingConfirmRoute expected)
        => Assert.Equal(expected, SalesPendingConfirmRules.RouteOf(status, shipped, billed));

    [Fact]
    public void The_route_codes_are_the_ones_the_screens_read()
    {
        Assert.Equal("DRAFT_IN_PLACE", SalesPendingConfirmRules.RouteCode(SalesPendingConfirmRoute.DraftInPlace));
        Assert.Equal("IN_PLACE", SalesPendingConfirmRules.RouteCode(SalesPendingConfirmRoute.InPlace));
        Assert.Equal("ADDITION", SalesPendingConfirmRules.RouteCode(SalesPendingConfirmRoute.Addition));
        Assert.Equal("BLOCKED", SalesPendingConfirmRules.RouteCode(SalesPendingConfirmRoute.Blocked));
        Assert.Equal(0m, SalesPendingConfirmRules.PendingAmount(0m, 10m));
        Assert.Equal(25m, SalesPendingConfirmRules.PendingAmount(2.5m, 10m));
    }

    [Fact]
    public void A_line_that_is_all_pending_is_coherent_with_ordered_zero_and_open()
    {
        var pending = new InvariantLine(1, 1, 0m, 0m, 0m, 0m, 0m, 0m, false, 10m, 0m, QtyPendingConfirm: 3m);
        Assert.Empty(SalesLineInvariants.Violations(pending));
        var broken = pending with { QtyPendingConfirm = 0m };
        Assert.Contains(SalesLineInvariants.Violations(broken), v => v.Rule == SalesLineInvariantRules.ZeroOpen);
        Assert.Contains(SalesLineInvariants.Violations(pending with { QtyPendingConfirm = -1m }), v => v.Rule == SalesLineInvariantRules.NonNegative);
    }

    [Fact]
    public void Every_message_has_its_english_version()
    {
        var en = new MessageLocalizer();
        string E(string es) => en.Localize(es, MessageLocalizer.English);
        Assert.Equal("The quantity pending confirmation cannot be negative.", E(SalesPendingConfirmRules.PendingNegative));
        Assert.Equal("The quantity pending confirmation cannot exceed the line quantity.", E(SalesPendingConfirmRules.PendingAboveQuantity));
        Assert.Equal("The quantity pending confirmation can have up to 3 decimals.", E(SalesPendingConfirmRules.PendingDecimals));
        Assert.Equal("The whole order is pending confirmation: confirm at least one product to send it.", E(SalesPendingConfirmRules.NothingConfirmed));
        Assert.Equal("The order is cancelled: what was pending confirmation can no longer be confirmed or discarded.", E(SalesPendingConfirmRules.OrderCancelled));
        Assert.Equal("Enter a quantity greater than zero.", E(SalesPendingConfirmRules.QuantityRequired));
        Assert.Equal("Enter the reason for discarding what was pending confirmation.", E(SalesPendingConfirmRules.DiscardReasonRequired));
        Assert.Equal("The discard reason cannot be longer than 300 characters.", E(SalesPendingConfirmRules.DiscardReasonTooLong));
        Assert.Equal("You can only confirm or discard what is pending confirmation in the orders you took.", E(SalesPendingConfirmRules.NotOwner));
        Assert.Equal("Line 2 (MED-1) has nothing pending confirmation.", E(SalesPendingConfirmRules.NothingPending(2, "MED-1")));
        Assert.Equal("Only 4 of MED-1 remain pending confirmation.", E(SalesPendingConfirmRules.AbovePending("MED-1", 4m)));
        Assert.Equal("MED-1 has 2 pending confirmation: confirm or discard it before closing the line.", E(SalesPendingConfirmRules.CloseWithPending("MED-1", 2m)));
        Assert.Equal("What was pending confirmation was resolved.", E(SalesPendingConfirmRules.ResolvedComment));
        Assert.Equal("Ana confirmed 2 of MED-1 that was pending confirmation.", E(SalesPendingConfirmRules.ConfirmedNote("Ana", "MED-1", 2m)));
        Assert.Equal("Ana confirmed 2 of MED-1 that was pending confirmation: it goes in addition OV-00009.",
            E(SalesPendingConfirmRules.ConfirmedAsAdditionNote("Ana", "MED-1", 2m, "OV-00009")));
        Assert.Equal("Ana discarded 1 of MED-1 that was pending confirmation. Reason: No lo quiso.", E(SalesPendingConfirmRules.DiscardedNote("Ana", "MED-1", 1m, "No lo quiso.")));
    }

    [Fact]
    public void The_section_adds_the_columns_with_defaults_and_relaxes_the_check_idempotently()
    {
        var code = Section();
        Assert.Contains("IF COL_LENGTH(N'dbo.SalesOrderLine', N'QtyPendingConfirm') IS NULL", code);
        Assert.Contains("ADD QtyPendingConfirm DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrderLine_QtyPendingConfirm DEFAULT 0;", code);
        Assert.Contains("IF COL_LENGTH(N'dbo.SalesOrder', N'PendingConfirmQty') IS NULL", code);
        Assert.Contains("IF OBJECT_ID(N'dbo.CK_SalesOrderLine_PendingConfirm', N'C') IS NULL", code);
        Assert.Contains("AND definition NOT LIKE '%QtyPendingConfirm%'", code);   // solo se rehace el CHECK viejo, una vez
        Assert.Contains("(IsClosed = 1 OR QtyPendingConfirm > 0)", code);
        foreach (var word in new[] { "DELETE ", "UPDATE dbo.", "WHEN MATCHED", "TRUNCATE" })
            Assert.DoesNotContain(word, code, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void The_contracts_carry_it_as_optional_fields_at_the_end()
    {
        Assert.Null(new SalesOrderLineRequest(Guid.NewGuid(), 5m).PendingQuantity);
        Assert.Equal(2m, new SalesOrderLineRequest(Guid.NewGuid(), 5m, PendingQuantity: 2m).PendingQuantity);
        Assert.Null(new SalesOfflineLineRequest(Guid.NewGuid(), 5m).PendingQuantity);
        Assert.Null(new SalesPendingConfirmRequest().Quantity);
        Assert.Null(new SalesPendingDiscardRequest().Reason);
    }

    [Fact]
    public void The_two_endpoints_ask_for_sales_create_or_sales_modify()
    {
        var t = typeof(SalesOrdersController);
        foreach (var (name, template) in new[] { (nameof(SalesOrdersController.ConfirmPending), "{publicId:guid}/lines/{lineId:int}/confirm-pending"),
                     (nameof(SalesOrdersController.DiscardPending), "{publicId:guid}/lines/{lineId:int}/discard-pending") })
        {
            var m = t.GetMethod(name)!;
            Assert.Equal(template, m.GetCustomAttribute<Microsoft.AspNetCore.Mvc.HttpPostAttribute>()!.Template);
            Assert.Equal(RequirePermissionAttribute.Prefix + PermissionCatalog.SalesCreate + "|" + PermissionCatalog.SalesModify, m.GetCustomAttribute<RequirePermissionAttribute>()!.Policy);
        }
    }
}
