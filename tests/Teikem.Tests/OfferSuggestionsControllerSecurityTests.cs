using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Xunit;

namespace Teikem.Tests;

/// <summary>2026-12-23 — sugerencias de ofertas: todo exige sales.pricelist (403 sin él) y el módulo SALES_ORDERS, nada anónimo, y nadie recibe la compañía por parámetro.</summary>
public class OfferSuggestionsControllerSecurityTests
{
    [Fact]
    public void Every_action_requires_the_price_list_permission_and_the_sales_module()
    {
        var t = typeof(OfferSuggestionsController);
        Assert.Equal("api/v1/offer-suggestions", t.GetCustomAttribute<RouteAttribute>()!.Template);
        Assert.Contains(t.GetCustomAttributes<AuthorizeAttribute>(), a => a.GetType() == typeof(AuthorizeAttribute));
        Assert.Equal(ModuleKeys.SalesOrders, t.GetCustomAttribute<RequireModuleAttribute>()!.ModuleKey);
        var actions = t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();
        var expected = new Dictionary<string, string>
        {
            ["List"] = "GET", ["Settings"] = "GET settings", ["UpdateSettings"] = "PUT settings", ["Dismissed"] = "GET dismissed", ["Dismiss"] = "POST dismiss", ["Restore"] = "POST restore",
            ["CreateOffer"] = "POST create-offer",
        };
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(expected[a.Name], $"{http.HttpMethods.Single()} {http.Template}".TrimEnd());
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.Contains(PermissionCatalog.SalesPricelist, Assert.Single(a.GetCustomAttributes<RequirePermissionAttribute>()).Policy!);
            Assert.DoesNotContain(a.GetParameters(), p => p.Name!.Contains("tenant", StringComparison.OrdinalIgnoreCase) || p.Name.Contains("userId", StringComparison.OrdinalIgnoreCase));
        }
    }
}
