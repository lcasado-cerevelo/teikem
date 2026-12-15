using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 258 — las rutas de la autorización de ventas con vencido exigen sesión y el módulo SALES_ORDERS; pedir y retirar, sales.create (retirar también quien
/// autoriza); la cola y el detalle, orders.overdue_override o sales.create (el servicio limita a las propias); autorizar, rechazar, dar y revocar promesas,
/// orders.overdue_override; ver promesas, también sales.analysis.view|manage; el tope por persona, admin.users. Ninguna acción es anónima ni recibe el tenant del
/// request y las rutas no chocan con las de los otros controladores del mismo prefijo. No hay permiso nuevo.
/// </summary>
public class SalesAuthorizationsControllerSecurityTests
{
    private static List<MethodInfo> Actions(Type t) => t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();

    private static IEnumerable<string> Routes(Type type)
    {
        var prefix = type.GetCustomAttribute<RouteAttribute>()!.Template;
        return Actions(type).SelectMany(m => m.GetCustomAttributes<HttpMethodAttribute>())
            .SelectMany(h => h.HttpMethods.Select(v => $"{v} {prefix}/{h.Template}".ToLowerInvariant()));
    }

    [Theory]
    [InlineData(typeof(SalesAuthorizationsController), "api/v1/sales-orders")]
    [InlineData(typeof(ClientOverdueAuthorizationsController), "api/v1/clients")]
    [InlineData(typeof(UserOverdueAuthLimitController), "api/v1/users")]
    public void Every_controller_needs_session_and_the_sales_orders_module(Type t, string route)
    {
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.NotNull(t.GetCustomAttribute<AuthorizeAttribute>());
        Assert.Null(t.GetCustomAttribute<AllowAnonymousAttribute>());
        Assert.Equal(route, t.GetCustomAttribute<RouteAttribute>()!.Template);
        foreach (var a in Actions(t))
        {
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.Single(a.GetCustomAttributes<RequirePermissionAttribute>());
            Assert.DoesNotContain(a.GetParameters(), p => string.Equals(p.Name, "tenantId", StringComparison.OrdinalIgnoreCase));
        }
    }

    [Fact]
    public void Each_action_has_its_route_and_permission()
    {
        // 2026-12-15: la cola atiende también el cambio de término de pago (sales.payment.approve decide esa clase)
        const string queue = PermissionCatalog.OrdersOverdueOverride + "|" + PermissionCatalog.SalesCreate + "|" + PermissionCatalog.SalesPaymentApprove;
        const string decide = PermissionCatalog.OrdersOverdueOverride + "|" + PermissionCatalog.SalesPaymentApprove;
        const string viewPromises = PermissionCatalog.OrdersOverdueOverride + "|" + PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;
        var expected = new Dictionary<(Type, string), (string Route, string Permission)>
        {
            [(typeof(SalesAuthorizationsController), "RequestAuthorization")] = ("POST {publicId:guid}/request-authorization", PermissionCatalog.SalesCreate),
            [(typeof(SalesAuthorizationsController), "Withdraw")] = ("POST {publicId:guid}/request-authorization/withdraw",
                PermissionCatalog.SalesCreate + "|" + decide),
            [(typeof(SalesAuthorizationsController), "List")] = ("GET authorizations", queue),
            [(typeof(SalesAuthorizationsController), "Get")] = ("GET authorizations/{requestId:guid}", queue),
            [(typeof(SalesAuthorizationsController), "Approve")] = ("POST authorizations/{requestId:guid}/approve", decide),
            [(typeof(SalesAuthorizationsController), "Reject")] = ("POST authorizations/{requestId:guid}/reject", decide),
            [(typeof(ClientOverdueAuthorizationsController), "List")] = ("GET {publicId:guid}/overdue-authorizations", viewPromises),
            [(typeof(ClientOverdueAuthorizationsController), "Grant")] = ("POST {publicId:guid}/overdue-authorizations", PermissionCatalog.OrdersOverdueOverride),
            [(typeof(ClientOverdueAuthorizationsController), "Revoke")] = ("POST {publicId:guid}/overdue-authorizations/{authorizationId:guid}/revoke", PermissionCatalog.OrdersOverdueOverride),
            [(typeof(UserOverdueAuthLimitController), "Get")] = ("GET {userId:int}/overdue-auth-limit", PermissionCatalog.AdminUsers),
            [(typeof(UserOverdueAuthLimitController), "Put")] = ("PUT {userId:int}/overdue-auth-limit", PermissionCatalog.AdminUsers),
            [(typeof(UserOverdueAuthLimitController), "Delete")] = ("DELETE {userId:int}/overdue-auth-limit", PermissionCatalog.AdminUsers),
        };
        var actual = new[] { typeof(SalesAuthorizationsController), typeof(ClientOverdueAuthorizationsController), typeof(UserOverdueAuthLimitController) }
            .SelectMany(t => Actions(t).Select(a => (t, a))).ToList();
        Assert.Equal(expected.Count, actual.Count);
        foreach (var (t, a) in actual)
        {
            var (route, permission) = expected[(t, a.Name)];
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(route, $"{http.HttpMethods.Single()} {http.Template}");
            Assert.Equal(RequirePermissionAttribute.Prefix + permission, Assert.Single(a.GetCustomAttributes<RequirePermissionAttribute>()).Policy);
        }
    }

    [Fact]
    public void The_routes_do_not_collide_with_the_other_controllers_of_the_same_prefix()
    {
        var sales = Routes(typeof(SalesOrdersController)).Concat(Routes(typeof(SalesOrderChangesController))).ToHashSet();
        Assert.Empty(Routes(typeof(SalesAuthorizationsController)).Where(sales.Contains));
        var clients = Routes(typeof(ClientsController)).Concat(Routes(typeof(ClientReceivableController))).ToHashSet();
        Assert.Empty(Routes(typeof(ClientOverdueAuthorizationsController)).Where(clients.Contains));
        var users = Routes(typeof(UserPinsController)).ToHashSet();
        Assert.Empty(Routes(typeof(UserOverdueAuthLimitController)).Where(users.Contains));
    }
}
