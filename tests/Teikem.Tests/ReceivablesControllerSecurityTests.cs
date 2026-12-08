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
/// Lote 257 — las rutas de cuentas por cobrar exigen sesión y el módulo SALES_ORDERS; importar y enlazar piden sales.receivables.import; los lotes y el informe,
/// sales.analysis.view|manage; el resumen del cliente, clients.read|sales.view. Ninguna acción es anónima ni recibe el tenant del request, y las rutas del informe no
/// chocan con las del análisis de ventas, «Por cadena» ni la ruta del vendedor; la del cliente no choca con las de Clientes.
/// </summary>
public class ReceivablesControllerSecurityTests
{
    private const string View = PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;

    private static List<MethodInfo> Actions(Type t) => t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();

    private static IEnumerable<string> Routes(Type type)
    {
        var prefix = type.GetCustomAttribute<RouteAttribute>()!.Template;
        return Actions(type).SelectMany(m => m.GetCustomAttributes<HttpMethodAttribute>())
            .SelectMany(h => h.HttpMethods.Select(v => $"{v} {prefix}/{h.Template}".ToLowerInvariant()));
    }

    [Theory]
    [InlineData(typeof(ReceivablesController), "api/v1/receivables")]
    [InlineData(typeof(ReceivablesReportController), "api/v1/sales-analysis")]
    [InlineData(typeof(ClientReceivableController), "api/v1/clients")]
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
        var expected = new Dictionary<(Type, string), (string Route, string Permission)>
        {
            [(typeof(ReceivablesController), "Import")] = ("POST import", PermissionCatalog.SalesReceivablesImport),
            [(typeof(ReceivablesController), "Batches")] = ("GET batches", View),
            [(typeof(ReceivablesController), "Link")] = ("POST link", PermissionCatalog.SalesReceivablesImport),
            [(typeof(ReceivablesReportController), "Report")] = ("GET receivables", View),
            [(typeof(ReceivablesReportController), "Client")] = ("GET receivables/clients/{clientPublicId:guid}", View),
            [(typeof(ReceivablesReportController), "Pending")] = ("GET receivables/pending", View),
            [(typeof(ClientReceivableController), "Receivable")] = ("GET {publicId:guid}/receivable", PermissionCatalog.ClientsRead + "|" + PermissionCatalog.SalesView),
        };
        var actual = new[] { typeof(ReceivablesController), typeof(ReceivablesReportController), typeof(ClientReceivableController) }
            .SelectMany(t => Actions(t).Select(a => (t, a))).ToList();
        Assert.Equal(expected.Count, actual.Count);
        foreach (var (t, a) in actual)
        {
            var (route, permission) = expected[(t, a.Name)];
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(route, $"{http.HttpMethods.Single()} {http.Template}");
            Assert.Equal(RequirePermissionAttribute.Prefix + permission, Assert.Single(a.GetCustomAttributes<RequirePermissionAttribute>()).Policy);
        }
        // el importador recibe un archivo (multipart)
        Assert.Contains("multipart/form-data", typeof(ReceivablesController).GetMethod("Import")!.GetCustomAttribute<ConsumesAttribute>()!.ContentTypes);
    }

    [Fact]
    public void The_routes_do_not_collide_with_the_other_controllers_of_the_same_prefix()
    {
        var analysis = Routes(typeof(SalesAnalysisController)).Concat(Routes(typeof(SalesAnalysisChainController))).Concat(Routes(typeof(SalesFieldReportController))).ToHashSet();
        var mine = Routes(typeof(ReceivablesReportController)).ToList();
        Assert.Equal(3, mine.Count);
        Assert.Empty(mine.Where(analysis.Contains));
        var clients = Routes(typeof(ClientsController)).ToHashSet();
        Assert.Empty(Routes(typeof(ClientReceivableController)).Where(clients.Contains));
    }
}
