using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Exceptions;
using Xunit;
using P = Teikem.Domain.Sales.SalesOfflineProblemCodes;
using R = Teikem.Domain.Sales.SalesOfflineRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 266 — reglas puras del pedido sin conexión (lote de 1 a 20, modo, clave, revisión, fecha de captura, antigüedad de la descarga, deriva de precios, orden tocada en
/// la oficina, cursor de precios, acciones por motivo, mensajes exactos) y la seguridad del controlador /api/v1/sync/sales (módulo SALES_ORDERS y LOS DOS permisos).
/// </summary>
public class SalesOfflineRulesTests
{
    private static readonly DateTime Now = new(2026, 12, 9, 15, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void The_messages_are_exact()
    {
        Assert.Equal("Mande entre 1 y 20 pedidos por sincronización.", R.OrdersCountInvalid);
        Assert.Equal("Cada pedido necesita su clave y no se puede repetir en el mismo envío.", R.KeyRequired);
        Assert.Equal("La revisión del pedido debe ser 1 o mayor.", R.RevisionInvalid);
        Assert.Equal("La fecha en que se tomó el pedido no puede ser futura.", R.CapturedInFuture);
        Assert.Equal("El modo debe ser CHECK o SUBMIT.", R.ModeInvalid);
        Assert.Equal("Ese pedido pertenece a otro usuario.", R.KeyConflict);
        Assert.Equal("Cambió el precio de 2 producto(s) desde la descarga: el total pasa de $10.50 a $12.00.", R.PriceChanged(2, 10.5m, 12m));
        Assert.Equal("El producto MED-9 ya no se vende (dado de baja o fuera de oferta).", R.ProductUnavailable("MED-9"));
        Assert.Equal("La orden OV-00012 se modificó en la oficina; revise antes de enviar.", R.EditedElsewhere("OV-00012"));
        Assert.Equal("La orden OV-00012 se canceló en la oficina; este pedido ya no se puede enviar.", R.OrderCancelled("OV-00012"));
    }

    [Theory]
    [InlineData("check", "CHECK")]
    [InlineData(" SUBMIT ", "SUBMIT")]
    public void The_mode_is_check_or_submit(string value, string expected) => Assert.Equal((expected, (string?)null), R.ParseMode(value));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("SEND")]
    public void Any_other_mode_is_rejected(string? value) => Assert.Equal(((string?)null, R.ModeInvalid), R.ParseMode(value));

    [Fact]
    public void The_batch_brings_one_to_twenty_orders_with_unique_keys()
    {
        Assert.Equal(R.OrdersCountInvalid, R.CountError(0));
        Assert.Null(R.CountError(1));
        Assert.Null(R.CountError(20));
        Assert.Equal(R.OrdersCountInvalid, R.CountError(21));
        var a = Guid.NewGuid();
        Assert.Null(R.FirstBadKey(new Guid?[] { a, Guid.NewGuid() }));
        Assert.Equal(1, R.FirstBadKey(new Guid?[] { a, a }));
        Assert.Equal(0, R.FirstBadKey(new Guid?[] { null }));
        Assert.Equal(0, R.FirstBadKey(new Guid?[] { Guid.Empty }));
        Assert.Equal(R.RevisionInvalid, R.RevisionError(0));
        Assert.Equal(R.RevisionInvalid, R.RevisionError(null));
        Assert.Null(R.RevisionError(1));
    }

    [Fact]
    public void The_capture_date_cannot_be_in_the_future_beyond_ten_minutes()
    {
        Assert.Null(R.CaptureError(Now.AddMinutes(9), Now));
        Assert.Equal(R.CapturedInFuture, R.CaptureError(Now.AddMinutes(11), Now));
        Assert.Null(R.CaptureError(null, Now));
        Assert.Equal(Now, R.CapturedAt(Now.AddMinutes(5), Now));   // nunca después de la llegada
        Assert.Equal(Now.AddDays(-1), R.CapturedAt(Now.AddDays(-1), Now));
        Assert.Equal(Now, R.CapturedAt(null, Now));
        Assert.Equal(DateTimeKind.Utc, R.CapturedAt(new DateTime(2026, 12, 8, 10, 0, 0, DateTimeKind.Unspecified), Now).Kind);
    }

    [Fact]
    public void The_download_age_and_the_company_limit()
    {
        Assert.Equal(0, R.CatalogAgeHours(Now.AddMinutes(10), Now));   // reloj adelantado: nunca negativo
        Assert.Equal(12, R.CatalogAgeHours(Now.AddHours(-12.5), Now));
        Assert.False(R.CatalogTooOld(Now.AddHours(-71), Now, 72));
        Assert.True(R.CatalogTooOld(Now.AddHours(-72), Now, 72));
        Assert.Null(R.MaxAgeError(1));
        Assert.Null(R.MaxAgeError(720));
        Assert.Equal(R.MaxAgeInvalid, R.MaxAgeError(0));
        Assert.Equal(R.MaxAgeInvalid, R.MaxAgeError(721));
    }

    [Theory]
    [InlineData(3, 2, SalesOfflineRevisionDecision.Old)]
    [InlineData(3, 3, SalesOfflineRevisionDecision.Repeat)]
    [InlineData(3, 4, SalesOfflineRevisionDecision.Newer)]
    [InlineData(null, 1, SalesOfflineRevisionDecision.Newer)]
    public void The_revision_decides_old_repeat_or_newer(int? stored, int incoming, SalesOfflineRevisionDecision expected)
        => Assert.Equal(expected, R.DecideRevision(stored, incoming));

    [Fact]
    public void Price_drift_counts_what_went_up_and_down_and_only_raises_need_attention()
    {
        var up = R.PriceDrift(new (decimal, decimal?, decimal)[] { (2m, 8m, 10m), (1m, 5m, 5m) });
        Assert.Equal(new SalesOfflinePriceDrift(1, 0, 21m, 25m), up);
        Assert.True(R.PriceNeedsAttention(up, acceptNewPrices: false));
        Assert.False(R.PriceNeedsAttention(up, acceptNewPrices: true));
        var down = R.PriceDrift(new (decimal, decimal?, decimal)[] { (1m, 25m, 20m) });
        Assert.Equal((0, 1), (down.Raised, down.Lowered));
        Assert.False(R.PriceNeedsAttention(down, false));
        var same = R.PriceDrift(new (decimal, decimal?, decimal)[] { (3m, 10m, 10m), (1m, null, 7m) });
        Assert.False(same.Any);
    }

    [Fact]
    public void An_office_edit_counts_only_from_another_person_after_what_the_phone_saw()
    {
        var at = Now;
        Assert.False(R.EditedElsewhere(null, 7, at, null));
        Assert.False(R.EditedElsewhere(7, 7, at, null));   // la misma persona
        Assert.True(R.EditedElsewhere(8, 7, at, null));   // otra persona y el teléfono no vio nada
        Assert.True(R.EditedElsewhere(8, 7, at, at.AddSeconds(-30)));
        Assert.False(R.EditedElsewhere(8, 7, at, at));   // el teléfono ya vio esa versión
        Assert.False(R.EditedElsewhere(8, 7, at.AddTicks(5000), at));   // milisegundos de JavaScript
    }

    [Fact]
    public void The_price_cursor_round_trips_and_rejects_foreign_values()
    {
        var c = R.EncodePriceCursor(12, 345);
        Assert.Equal(((12, 345), (string?)null), R.DecodePriceCursor(c));
        Assert.Equal((((int, int)?)null, (string?)null), R.DecodePriceCursor(null));
        Assert.Equal("El cursor no es válido.", R.DecodePriceCursor("abc").Error);
        Assert.Equal("El cursor no es válido.", R.DecodePriceCursor(Teikem.Infrastructure.Services.SyncRules.EncodeCursor(5)).Error);
    }

    [Fact]
    public void Each_problem_offers_its_actions_and_informative_ones_do_not_block()
    {
        Assert.Equal(new[] { "CHANGE_QUANTITY", "REMOVE_PRODUCT", "BACKORDER", "RETRY" }, R.ActionsFor(P.InsufficientStock));
        Assert.Equal(new[] { "REQUEST_AUTHORIZATION", "OVERRIDE_OVERDUE", "RETRY" }, R.ActionsFor(P.OverdueBlocked));
        Assert.Equal(new[] { "ACCEPT_PRICES", "EDIT", "DISCARD" }, R.ActionsFor(P.PriceChanged));
        Assert.Equal(new[] { "USE_SERVER_VERSION", "DISCARD" }, R.ActionsFor(P.EditedElsewhere));
        Assert.Empty(R.ActionsFor(P.PriceLowered));
        Assert.False(R.IsBlocking(P.PriceLowered));
        Assert.False(R.IsBlocking(P.OverdueWarning));
        Assert.True(R.IsBlocking(P.CreditExceeded));
        Assert.Equal((R.LocalNone, (string?)null), R.ParseLocalConfirmation(null));
        Assert.Equal(((string?)null, R.LocalConfirmationInvalid), R.ParseLocalConfirmation("PIN"));
    }

    [Fact]
    public void The_controller_needs_session_module_and_both_permissions()
    {
        var t = typeof(SalesOfflineSyncController);
        Assert.Equal("api/v1/sync/sales", t.GetCustomAttribute<RouteAttribute>()!.Template);
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.Contains(t.GetCustomAttributes<AuthorizeAttribute>(), a => a.GetType() == typeof(AuthorizeAttribute));
        Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesCreate }, t.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
        var expected = new Dictionary<string, string>
        {
            ["Meta"] = "GET meta", ["Clients"] = "GET clients", ["Products"] = "GET products", ["Prices"] = "GET prices", ["Stock"] = "GET stock", ["Orders"] = "POST orders",
        };
        var actions = t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(expected[a.Name], $"{http.HttpMethods.Single()} {http.Template}");
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesOffline }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.DoesNotContain(a.GetParameters(), p => p.Name is not null && (p.Name.Equals("tenantId", StringComparison.OrdinalIgnoreCase) || p.Name.Equals("userId", StringComparison.OrdinalIgnoreCase)));
        }
        Assert.NotNull(t.GetMethod("Orders")!.GetCustomAttribute<RequestSizeLimitAttribute>());
    }

    [Fact]
    public void The_permission_is_in_the_catalog_and_in_the_sales_templates()
    {
        var def = PermissionCatalog.All.Single(p => p.Code == PermissionCatalog.SalesOffline);
        Assert.Equal("sales.offline", def.Code);
        foreach (var role in new[] { "Sales", "SalesOffice", "SalesSupervisor", "TenantAdmin" })
            Assert.Contains(PermissionCatalog.SalesOffline, PermissionCatalog.RoleTemplates[role]);
        Assert.DoesNotContain(PermissionCatalog.SalesOffline, PermissionCatalog.RoleTemplates["WarehouseOperator"]);
    }

    [Fact]
    public void The_module_message_is_the_standard_one()
        => Assert.Equal("El módulo 'SALES_ORDERS' no está habilitado para esta compañía.", new ModuleDisabledException(ModuleKeys.SalesOrders).Message);
}
