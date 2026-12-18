using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-17 — «Correos enviados» y «Cuenta de Brevo»: SOLO el administrador de la plataforma (política PlatformAdmin en todo el controlador; cualquier otra
/// sesión recibe 403), ninguna acción anónima ni con permiso de compañía, ninguna recibe tenantId/userId, y la cuenta de Brevo nunca devuelve ni recibe
/// una llave (solo el nombre de la variable).
/// </summary>
public class EmailUsageControllerSecurityTests
{
    private static List<MethodInfo> Actions(Type t) => t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();

    private static void AssertPlatformOnly(Type t, string route, Dictionary<string, string> expected)
    {
        Assert.Equal(route, t.GetCustomAttribute<RouteAttribute>()!.Template);
        var auth = Assert.Single(t.GetCustomAttributes<AuthorizeAttribute>());
        Assert.Equal(Policies.PlatformAdmin, auth.Policy);
        Assert.Null(t.GetCustomAttribute<AllowAnonymousAttribute>());
        Assert.Empty(t.GetCustomAttributes<RequirePermissionAttribute>());
        var actions = Actions(t);
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(expected[a.Name], $"{http.HttpMethods.Single()} {http.Template}".TrimEnd());
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.Empty(a.GetCustomAttributes<AuthorizeAttribute>());   // el del controlador vale para todas
            Assert.DoesNotContain(a.GetParameters(), p => p.Name is not null && (p.Name.Equals("tenantId", StringComparison.OrdinalIgnoreCase) || p.Name.Equals("userId", StringComparison.OrdinalIgnoreCase)));
        }
    }

    [Fact]
    public void Email_usage_is_platform_admin_only()
        => AssertPlatformOnly(typeof(PlatformEmailUsageController), "api/v1/platform/email-usage", new()
        {
            ["Usage"] = "GET", ["Limits"] = "GET limits", ["CreateLimit"] = "POST limits", ["UpdateLimit"] = "PUT limits/{publicId:guid}",
            ["SetLimitActive"] = "PUT limits/{publicId:guid}/active", ["DeleteLimit"] = "DELETE limits/{publicId:guid}", ["Alerts"] = "GET alerts",
        });

    [Fact]
    public void The_brevo_account_is_platform_admin_only_and_never_carries_a_key()
    {
        AssertPlatformOnly(typeof(PlatformEmailAccountsController), "api/v1/platform/email-accounts", new()
        {
            ["Get"] = "GET", ["SetGlobal"] = "PUT global", ["SetTenant"] = "PUT tenants/{publicId:guid}", ["RemoveTenant"] = "DELETE tenants/{publicId:guid}",
        });
        // ni el contrato de lectura ni el de escritura tienen algo que se parezca a una llave: solo nombres de variable
        foreach (var t in new[] { typeof(Teikem.Infrastructure.Contracts.BrevoAccountsDto), typeof(Teikem.Infrastructure.Contracts.BrevoTenantAccountDto), typeof(Teikem.Infrastructure.Contracts.BrevoAccountVariableRequest) })
            Assert.DoesNotContain(t.GetProperties(), p => p.Name.Contains("Key", StringComparison.OrdinalIgnoreCase) || p.Name.Contains("Secret", StringComparison.OrdinalIgnoreCase)
                || p.Name.Contains("Last", StringComparison.OrdinalIgnoreCase) || p.Name.Contains("Exists", StringComparison.OrdinalIgnoreCase));
    }
}
