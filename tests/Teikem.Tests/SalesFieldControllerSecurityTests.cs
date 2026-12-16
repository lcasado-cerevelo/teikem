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
/// Lote 256 — la app del vendedor (api/v1/sales-field) exige sesión, el módulo SALES_ORDERS y sales.fieldtrack en TODO el controlador; el informe (field/* bajo
/// api/v1/sales-analysis) pide sales.analysis.view|sales.analysis.manage. Ninguna acción es anónima ni recibe el tenant ni el usuario del request, y las rutas del
/// informe no chocan con las del análisis de ventas ni con las de «Por cadena».
/// </summary>
public class SalesFieldControllerSecurityTests
{
    private const string View = PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;

    private static List<MethodInfo> Actions(Type t) => t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();

    [Fact]
    public void The_app_controller_needs_session_module_and_the_fieldtrack_permission()
    {
        var t = typeof(SalesFieldController);
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.Contains(t.GetCustomAttributes<AuthorizeAttribute>(), a => a.GetType() == typeof(AuthorizeAttribute));
        Assert.Null(t.GetCustomAttribute<AllowAnonymousAttribute>());
        Assert.Equal("api/v1/sales-field", t.GetCustomAttribute<RouteAttribute>()!.Template);
        Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesFieldTrack }, t.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));

        var expected = new Dictionary<string, string>
        {
            ["Config"] = "GET config", ["Current"] = "GET sessions/current", ["Start"] = "POST sessions", ["List"] = "GET sessions",
            ["Pings"] = "POST sessions/{id:guid}/pings", ["Visit"] = "POST sessions/{id:guid}/visits", ["Leave"] = "POST sessions/{id:guid}/visits/{visitId:guid}/leave",
            ["End"] = "POST sessions/{id:guid}/end", ["Nearby"] = "GET nearby",
            ["UntrackedVisit"] = "POST visits", ["UntrackedToday"] = "GET visits/untracked", ["LeaveVisit"] = "POST visits/{visitId:guid}/leave",
            // 2026-12-15 (requerimiento 12): corregir las horas de una visita propia y las visitas propias de un día con duración y frecuencia
            ["EditVisit"] = "PATCH visits/{visitId:guid}", ["DayVisits"] = "GET day-visits",
        };
        var actions = Actions(t);
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(expected[a.Name], $"{http.HttpMethods.Single()} {http.Template}");
            Assert.Empty(a.GetCustomAttributes<RequirePermissionAttribute>());   // el del controlador vale para todas
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.DoesNotContain(a.GetParameters(), p => p.Name is not null && (p.Name.Equals("tenantId", StringComparison.OrdinalIgnoreCase) || p.Name.Equals("userId", StringComparison.OrdinalIgnoreCase)));
        }
    }

    [Fact]
    public void The_report_needs_the_analysis_permission_and_does_not_collide_with_other_sales_analysis_routes()
    {
        var t = typeof(SalesFieldReportController);
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.NotNull(t.GetCustomAttribute<AuthorizeAttribute>());
        Assert.Equal("api/v1/sales-analysis", t.GetCustomAttribute<RouteAttribute>()!.Template);
        var expected = new Dictionary<string, string>
        {
            ["Days"] = "field/days", ["Session"] = "field/sessions/{publicId:guid}", ["Coverage"] = "field/coverage",
            ["DayVisits"] = "field/day-visits",   // 2026-12-15: las visitas de un vendedor en un día (informe diario de visitas)
        };
        var actions = Actions(t);
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var get = Assert.IsType<HttpGetAttribute>(a.GetCustomAttribute<HttpGetAttribute>());
            Assert.Equal(expected[a.Name], get.Template);
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + View }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.DoesNotContain(a.GetParameters(), p => string.Equals(p.Name, "tenantId", StringComparison.OrdinalIgnoreCase));
        }

        static IEnumerable<string> Routes(Type type)
        {
            var prefix = type.GetCustomAttribute<RouteAttribute>()!.Template;
            return Actions(type).SelectMany(m => m.GetCustomAttributes<HttpMethodAttribute>())
                .SelectMany(h => h.HttpMethods.Select(v => $"{v} {prefix}/{h.Template}".ToLowerInvariant()));
        }
        var others = Routes(typeof(SalesAnalysisController)).Concat(Routes(typeof(SalesAnalysisChainController))).ToHashSet();
        var mine = Routes(t).ToList();
        Assert.Equal(4, mine.Count);
        Assert.Empty(mine.Where(others.Contains));
    }
}

/// <summary>
/// 2026-12-15 (requerimiento 14) — la frecuencia de compra: módulo Órdenes de venta, sesión, por cliente y por lote con ver ventas o el Análisis de ventas, el listado
/// solo con el Análisis de ventas; ninguna acción recibe la compañía ni el usuario; sus rutas no chocan con las del Análisis de ventas.
/// </summary>
public class PurchaseFrequencyControllerSecurityTests
{
    [Fact]
    public void Each_action_has_its_permission_and_route()
    {
        var t = typeof(PurchaseFrequencyController);
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.NotNull(t.GetCustomAttribute<AuthorizeAttribute>());
        Assert.Equal("api/v1", t.GetCustomAttribute<RouteAttribute>()!.Template);
        const string seeSales = PermissionCatalog.SalesView + "|" + PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;
        const string analysis = PermissionCatalog.SalesAnalysisView + "|" + PermissionCatalog.SalesAnalysisManage;
        var expected = new Dictionary<string, (string Route, string Perm)>
        {
            ["ForClient"] = ("GET clients/{publicId:guid}/purchase-frequency", seeSales),
            ["ForClients"] = ("POST sales-analysis/purchase-frequency", seeSales),
            ["List"] = ("GET sales-analysis/purchase-frequency", analysis),
        };
        var actions = t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(expected[a.Name].Route, $"{http.HttpMethods.Single()} {http.Template}");
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + expected[a.Name].Perm }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
            Assert.DoesNotContain(a.GetParameters(), p => p.Name is not null && (p.Name.Equals("tenantId", StringComparison.OrdinalIgnoreCase) || p.Name.Equals("userId", StringComparison.OrdinalIgnoreCase)));
        }
        var others = typeof(SalesAnalysisController).GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .SelectMany(m => m.GetCustomAttributes<HttpMethodAttribute>()).SelectMany(h => h.HttpMethods.Select(v => $"{v} sales-analysis/{h.Template}".ToLowerInvariant())).ToHashSet();
        Assert.Empty(actions.SelectMany(m => m.GetCustomAttributes<HttpMethodAttribute>()).SelectMany(h => h.HttpMethods.Select(v => $"{v} {h.Template}".ToLowerInvariant()))
            .Where(others.Contains));
    }
}
