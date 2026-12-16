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
/// 2026-12-15 (requerimiento 1) — el informe diario de visitas: la app del vendedor (api/v1/sales-field/visit-report) exige sesión, el módulo SALES_ORDERS y
/// sales.fieldtrack en TODO el controlador y ninguna acción recibe la compañía ni el usuario; el supervisor (visit-reports bajo api/v1/sales-analysis) pide
/// sales.visitreport.review y la configuración de los catálogos sales.analysis.manage; sus rutas no chocan con las del análisis de ventas ni con la Ruta del vendedor.
/// </summary>
public class SalesVisitReportControllerSecurityTests
{
    private static List<MethodInfo> Actions(Type t) => t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();

    private static IEnumerable<string> Routes(Type type)
    {
        var prefix = type.GetCustomAttribute<RouteAttribute>()!.Template;
        return Actions(type).SelectMany(m => m.GetCustomAttributes<HttpMethodAttribute>())
            .SelectMany(h => h.HttpMethods.Select(v => $"{v} {prefix}/{h.Template}".TrimEnd('/').ToLowerInvariant()));
    }

    [Fact]
    public void The_seller_controller_needs_session_module_and_the_fieldtrack_permission_and_never_takes_the_user()
    {
        var t = typeof(SalesVisitReportController);
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.Contains(t.GetCustomAttributes<AuthorizeAttribute>(), a => a.GetType() == typeof(AuthorizeAttribute));
        Assert.Null(t.GetCustomAttribute<AllowAnonymousAttribute>());
        Assert.Equal("api/v1/sales-field/visit-report", t.GetCustomAttribute<RouteAttribute>()!.Template);
        Assert.Equal(new[] { RequirePermissionAttribute.Prefix + PermissionCatalog.SalesFieldTrack }, t.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
        var expected = new Dictionary<string, string>
        {
            ["Catalog"] = "GET catalog", ["Day"] = "GET ", ["SaveDay"] = "PUT day", ["Submit"] = "POST submit", ["Pdf"] = "GET pdf",
            ["Form"] = "GET visits/{visitId:guid}", ["SaveForm"] = "PUT visits/{visitId:guid}", ["DeleteVisit"] = "DELETE visits/{visitId:guid}",
            ["Last"] = "GET clients/{clientId:guid}/last",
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
        // no choca con la app de la ruta del vendedor (mismo prefijo api/v1/sales-field)
        var field = Routes(typeof(SalesFieldController)).ToHashSet();
        Assert.Empty(Routes(t).Where(field.Contains));
    }

    [Fact]
    public void The_supervisor_needs_the_review_permission_and_the_catalog_setup_needs_manage()
    {
        var t = typeof(SalesVisitReportReviewController);
        Assert.Equal(new[] { ModuleKeys.SalesOrders }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.NotNull(t.GetCustomAttribute<AuthorizeAttribute>());
        Assert.Equal("api/v1/sales-analysis", t.GetCustomAttribute<RouteAttribute>()!.Template);
        const string review = PermissionCatalog.SalesVisitReportReview;
        const string manage = PermissionCatalog.SalesAnalysisManage;
        var expected = new Dictionary<string, (string Route, string Perm)>
        {
            ["List"] = ("GET visit-reports", review), ["Day"] = ("GET visit-reports/day", review), ["Pdf"] = ("GET visit-reports/pdf", review),
            ["Reopen"] = ("POST visit-reports/reopen", review), ["Catalog"] = ("GET visit-report-catalog", review + "|" + manage),
            ["CreateCategory"] = ("POST visit-report-catalog/inventory-categories", manage),
            ["UpdateCategory"] = ("PATCH visit-report-catalog/inventory-categories/{publicId:guid}", manage),
            ["CreateBrand"] = ("POST visit-report-catalog/competitor-brands", manage),
            ["UpdateBrand"] = ("PATCH visit-report-catalog/competitor-brands/{publicId:guid}", manage),
        };
        var actions = Actions(t);
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(expected[a.Name].Route, $"{http.HttpMethods.Single()} {http.Template}");
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + expected[a.Name].Perm }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.DoesNotContain(a.GetParameters(), p => string.Equals(p.Name, "tenantId", StringComparison.OrdinalIgnoreCase));
        }
        var others = Routes(typeof(SalesAnalysisController)).Concat(Routes(typeof(SalesAnalysisChainController))).Concat(Routes(typeof(SalesFieldReportController)))
            .Concat(Routes(typeof(PurchaseFrequencyController))).ToHashSet();
        Assert.Empty(Routes(t).Where(others.Contains));
    }
}
