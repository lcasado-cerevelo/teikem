using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Contracts;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 251 (Lote B del plan de numeración) — «Numeración» de Ajustes de la compañía: ruta api/v1/tenant/numbering, [Authorize], módulo SYSTEM; leer pide
/// settings.view o admin.tenant; la vista previa admin.tenant sin AAL2 (no guarda); cambiar el patrón, subir el siguiente número y «Restablecer» piden
/// admin.tenant Y confirmar la identidad ([RequireAal2]). Ninguna acción es anónima ni recibe el tenant del request. Y el contrato JSON que lee la web.
/// </summary>
public class TenantNumberingControllerSecurityTests
{
    private const string View = "settings.view|" + PermissionCatalog.AdminTenant;
    private const string Edit = PermissionCatalog.AdminTenant;

    [Fact]
    public void Numbering_needs_the_system_module_and_each_action_its_permission_and_identity_check()
    {
        var t = typeof(TenantNumberingController);
        Assert.Equal("api/v1/tenant/numbering", t.GetCustomAttribute<RouteAttribute>()!.Template);
        Assert.NotNull(t.GetCustomAttribute<AuthorizeAttribute>());
        Assert.NotNull(t.GetCustomAttribute<ApiControllerAttribute>());
        Assert.Null(t.GetCustomAttribute<AllowAnonymousAttribute>());
        Assert.Equal(new[] { ModuleKeys.System }, t.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey));
        Assert.Equal(View, TenantNumberingController.ViewPermission);

        var expected = new Dictionary<string, (string Perm, string Verb, string? Template, bool Aal2)>
        {
            ["List"] = (View, "GET", null, false),
            ["Preview"] = (Edit, "POST", "preview", false),
            ["Save"] = (Edit, "PUT", "{kind}", true),
            ["SetNext"] = (Edit, "PUT", "{kind}/next-number", true),
            ["Reset"] = (Edit, "POST", "{kind}/reset", true),
        };
        var actions = t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).ToList();
        Assert.Equal(expected.Keys.OrderBy(x => x), actions.Select(a => a.Name).OrderBy(x => x));
        foreach (var a in actions)
        {
            var (perm, verb, template, aal2) = expected[a.Name];
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + perm }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal(new[] { verb }, http.HttpMethods);
            Assert.Equal(template, http.Template);
            Assert.Equal(aal2, a.GetCustomAttribute<RequireAal2Attribute>() is not null);
            Assert.Null(a.GetCustomAttribute<AllowAnonymousAttribute>());
            Assert.DoesNotContain(a.GetParameters(), p => string.Equals(p.Name, "tenantId", StringComparison.OrdinalIgnoreCase));
        }
    }

    [Fact]
    public void Every_write_that_changes_the_numbering_asks_for_the_identity_check()
    {
        var writes = typeof(TenantNumberingController).GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .Where(m => m.GetCustomAttributes<HttpMethodAttribute>().Any(h => h.HttpMethods.Any(v => v is "POST" or "PUT" or "PATCH" or "DELETE")))
            .Where(m => m.Name != "Preview");   // la vista previa no guarda nada
        Assert.All(writes, m => Assert.NotNull(m.GetCustomAttribute<RequireAal2Attribute>()));
    }

    [Fact]
    public void The_json_contract_the_web_reads_is_camel_case_with_these_fields()
    {
        var web = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var dto = new TenantNumberingDto("SALESORDER", "Orden de venta", "SALES", ModuleKeys.SalesOrders, "OV-{yyyy}-#####", "YEAR", false,
            "OV-#####", "NEVER", true, true, 40, 23, "OV-2026-00023", null);
        using var d = JsonDocument.Parse(JsonSerializer.Serialize(dto, web));
        Assert.Equal(new[]
        {
            "kind", "name", "group", "moduleKey", "pattern", "resetPeriod", "isFactory", "defaultPattern", "defaultResetPeriod",
            "acceptsClient", "acceptsConsignee", "maxLength", "nextValue", "example", "updatedAtUtc", "perClient",
        }, d.RootElement.EnumerateObject().Select(p => p.Name));

        var preview = new TenantNumberingPreviewDto("PURCHASE", "PO-{nope}-#", "NEVER", false, "El comodín {nope} no existe.", "pattern", null, 0, "NEVER",
            false, false, false, "CLIENTE1", "C0457");
        using var p = JsonDocument.Parse(JsonSerializer.Serialize(preview, web));
        Assert.Equal(new[]
        {
            "kind", "pattern", "resetPeriod", "isValid", "error", "errorField", "example", "nextValue", "suggestedResetPeriod",
            "usesClient", "usesConsignee", "usesSampleCodes", "sampleClientCode", "sampleConsigneeCode",
        }, p.RootElement.EnumerateObject().Select(x => x.Name));

        var save = JsonSerializer.Deserialize<TenantNumberingSaveRequest>("""{"pattern":"OV-#####","resetPeriod":"YEAR"}""", web)!;
        Assert.Equal(("OV-#####", "YEAR"), (save.Pattern, save.ResetPeriod));
        Assert.Equal(31, JsonSerializer.Deserialize<TenantNumberingNextRequest>("""{"nextValue":31}""", web)!.NextValue);
        var req = JsonSerializer.Deserialize<TenantNumberingPreviewRequest>("""{"kind":"PURCHASE","pattern":"PO-#","resetPeriod":null}""", web)!;
        Assert.Equal(("PURCHASE", "PO-#", (string?)null), (req.Kind, req.Pattern, req.ResetPeriod));
    }
}
