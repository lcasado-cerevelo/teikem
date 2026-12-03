using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Export;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F5 (K2, plan §6.2-10): los nombres de los roles de plantilla y la plantilla de exportación «Formato estándar» se traducen al
/// MOSTRARLOS, sin cambiar la base. Puras: la regla (solo el nombre sembrado exacto; uno renombrado, tal cual) y el diccionario. Con SQL Server REAL (los
/// tres scripts de producción; se omiten sin TEIKEM_TEST_SQLSERVER): los roles clonados de una compañía en español y en inglés, el rol renombrado intacto,
/// guardar con la etiqueta mostrada conserva la clave, los chips del usuario, la auditoría y la plantilla de exportación (lista, guardado y archivo).
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class TemplateNameLanguageTests(RealOrdersFixture fx)
{
    // ---------------------------------------------------------------- regla (pura)

    [Theory]
    [InlineData("TenantAdmin", "es", "Admin de compañía")]
    [InlineData("TenantAdmin", "en", "Tenant admin")]
    [InlineData("Dispatcher", "es", "Despachador")]
    [InlineData("Dispatcher", "EN", "Dispatcher")]
    [InlineData("SalesSupervisor", "en", "Sales supervisor")]
    [InlineData("WarehouseOperator", null, "Operador de almacén")]
    [InlineData("Despachadores de la noche", "en", "Despachadores de la noche")]   // creado por la compañía: tal cual
    [InlineData("dispatcher", "es", "dispatcher")]                                 // no coincide EXACTO: tal cual
    [InlineData("", "en", "")]
    public void A_template_role_shows_its_label_in_the_language_and_any_other_name_stays_as_is(string name, string? lang, string expected)
        => Assert.Equal(expected, TemplateNameText.Role(name, lang));

    [Fact]
    public void Every_template_role_has_a_label_in_both_languages()
    {
        foreach (var key in PermissionCatalog.RoleTemplates.Keys)
        {
            Assert.True(TemplateNameText.IsTemplateRole(key), key);
            Assert.False(string.IsNullOrWhiteSpace(TemplateNameText.Role(key, "es")), key);
            Assert.False(string.IsNullOrWhiteSpace(TemplateNameText.Role(key, "en")), key);
        }
    }

    [Fact]
    public void Saving_with_the_shown_label_is_not_a_rename()
    {
        Assert.True(TemplateNameText.IsShownRoleName("Dispatcher", "Despachador"));
        Assert.True(TemplateNameText.IsShownRoleName("Dispatcher", " dispatcher "));
        Assert.True(TemplateNameText.IsShownRoleName("TenantAdmin", "Tenant admin"));
        Assert.False(TemplateNameText.IsShownRoleName("Dispatcher", "Despacho"));
        Assert.False(TemplateNameText.IsShownRoleName("Mi rol", "Mi rol"));
        Assert.False(TemplateNameText.IsShownRoleName("Dispatcher", null));
    }

    [Fact]
    public void The_standard_export_template_is_translated_only_with_its_seeded_name()
    {
        IMessageLocalizer loc = new MessageLocalizer();
        Assert.True(loc.HasTranslation(TemplateNameTexts.StandardExportTemplate));
        Assert.Equal("Standard format", TemplateNameText.ExportTemplate(loc, ExportCodes.DefaultTemplateName, "en"));
        Assert.Equal("Formato estándar", TemplateNameText.ExportTemplate(loc, ExportCodes.DefaultTemplateName, "es"));
        Assert.Equal("Formato QuickBooks", TemplateNameText.ExportTemplate(loc, "Formato QuickBooks", "en"));   // propia: tal cual
        Assert.Equal("formato estándar", TemplateNameText.ExportTemplate(loc, "formato estándar", "en"));     // renombrada (otra grafía): tal cual
        Assert.Equal("Formato estándar", TemplateNameText.ExportTemplate(null, ExportCodes.DefaultTemplateName, "en"));   // sin traductor: tal cual
        Assert.True(TemplateNameText.IsShownExportTemplateName(loc, ExportCodes.DefaultTemplateName, "Standard format"));
        Assert.True(TemplateNameText.IsShownExportTemplateName(loc, ExportCodes.DefaultTemplateName, "Formato estándar"));
        Assert.False(TemplateNameText.IsShownExportTemplateName(loc, ExportCodes.DefaultTemplateName, "Formato contable"));
        Assert.False(TemplateNameText.IsShownExportTemplateName(loc, "Formato contable", "Formato contable"));
    }

    [Fact]
    public void The_harvester_collects_the_seeded_name_so_the_coverage_test_demands_its_english()
        => Assert.Contains(Localization.MessageHarvester.Harvest(), m => m.Template == ExportCodes.DefaultTemplateName);

    // ---------------------------------------------------------------- con SQL Server real

    private static async Task CloneRolesAsync(RealWorld w)
    {
        await using var s = w.Scope();
        await s.Get<PermissionService>().CloneTemplatesAsync(w.TenantId, default);
    }

    private static async Task<IReadOnlyList<RoleDto>> RolesAsync(RealWorld w, string lang)
    {
        await using var s = w.Scope();
        s.Tenant.Lang = lang;
        return await s.Get<PermissionService>().GetRolesAsync(false, default);
    }

    [SqlServerFact]
    public async Task The_roles_of_a_company_show_in_spanish_and_in_english_and_a_renamed_role_stays_intact()
    {
        var w = await fx.NewWorldAsync("Roles F5 idioma", products: 1);
        await CloneRolesAsync(w);
        // la compañía renombra su «Facturación» y crea un rol propio
        var billingId = await w.ScalarAsync<int>($"SELECT RoleId FROM dbo.Role WHERE TenantId = {w.TenantId} AND Name = N'Billing'");
        await w.ExecAsync($"UPDATE dbo.Role SET Name = N'Cobros y facturas' WHERE RoleId = {billingId}");
        await using (var s = w.Scope())
            await s.Get<PermissionService>().CreateRoleAsync(new RoleUpsertRequest("Despacho nocturno", null, new[] { PermissionCatalog.OrdersView }), default);

        var es = await RolesAsync(w, "es");
        var en = await RolesAsync(w, "en");
        string Shown(IReadOnlyList<RoleDto> list, string stored) => list.Single(r => r.Name == stored).DisplayName;

        Assert.Equal(("Admin de compañía", "Tenant admin"), (Shown(es, "TenantAdmin"), Shown(en, "TenantAdmin")));
        Assert.Equal(("Despachador", "Dispatcher"), (Shown(es, "Dispatcher"), Shown(en, "Dispatcher")));
        Assert.Equal(("Supervisor de ventas", "Sales supervisor"), (Shown(es, "SalesSupervisor"), Shown(en, "SalesSupervisor")));
        Assert.Equal(("Chofer", "Driver"), (Shown(es, "Driver"), Shown(en, "Driver")));
        // renombrado o propio: tal cual en los dos idiomas
        Assert.Equal(("Cobros y facturas", "Cobros y facturas"), (Shown(es, "Cobros y facturas"), Shown(en, "Cobros y facturas")));
        Assert.Equal(("Despacho nocturno", "Despacho nocturno"), (Shown(es, "Despacho nocturno"), Shown(en, "Despacho nocturno")));
        Assert.DoesNotContain(es, r => r.Name == "Billing");
        // las plantillas de sistema (TenantId NULL) también
        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "es";
            var all = await s.Get<PermissionService>().GetRolesAsync(true, default);
            Assert.Contains(all, r => r.IsTemplate && r.Name == "Billing" && r.DisplayName == "Facturación");
        }

        // la base no cambió: el nombre guardado sigue siendo la clave interna
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.Role WHERE TenantId = {w.TenantId} AND Name = N'Dispatcher'"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.Role WHERE TenantId = {w.TenantId} AND Name IN (N'Despachador', N'Admin de compañía')"));
    }

    [SqlServerFact]
    public async Task Saving_a_template_role_with_its_shown_name_keeps_the_key_and_a_real_rename_changes_it()
    {
        var w = await fx.NewWorldAsync("Roles F5 guardar", products: 1);
        await CloneRolesAsync(w);
        var dispatcher = (await RolesAsync(w, "es")).Single(r => r.Name == "Dispatcher");
        var readOnly = (await RolesAsync(w, "en")).Single(r => r.Name == "ReadOnly");

        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "es";
            var saved = await s.Get<PermissionService>().UpdateRoleAsync(dispatcher.Id, new RoleUpsertRequest("Despachador", null, dispatcher.Permissions.ToList()), default);
            Assert.Equal(("Dispatcher", "Despachador"), (saved.Name, saved.DisplayName));
        }
        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "en";
            var saved = await s.Get<PermissionService>().UpdateRoleAsync(readOnly.Id, new RoleUpsertRequest("Read only", null, readOnly.Permissions.ToList()), default);
            Assert.Equal(("ReadOnly", "Read only"), (saved.Name, saved.DisplayName));
            // un cambio de nombre de verdad sí se guarda, y desde ahí se muestra tal cual
            var renamed = await s.Get<PermissionService>().UpdateRoleAsync(readOnly.Id, new RoleUpsertRequest("Consulta", null, readOnly.Permissions.ToList()), default);
            Assert.Equal(("Consulta", "Consulta"), (renamed.Name, renamed.DisplayName));
        }
        Assert.Equal("Dispatcher", await w.ScalarAsync<string>($"SELECT Name FROM dbo.Role WHERE RoleId = {dispatcher.Id}"));
        Assert.Equal("Consulta", await w.ScalarAsync<string>($"SELECT Name FROM dbo.Role WHERE RoleId = {readOnly.Id}"));
    }

    [SqlServerFact]
    public async Task The_user_chips_and_the_audit_name_the_template_role_in_the_language_of_the_request()
    {
        var w = await fx.NewWorldAsync("Roles F5 usuario", products: 1);
        await CloneRolesAsync(w);
        var person = await w.AddUserAsync("chips");
        await w.ExecAsync($"""
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {person}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            UPDATE dbo.Role SET Name = N'Mi equipo' WHERE TenantId = {w.TenantId} AND Name = N'ReadOnly';
            """);

        // se asignan por el nombre GUARDADO (la clave), como siempre
        await using (var s = w.Scope())
            await s.Get<UserAdminService>().SetRolesAsync(person, new UserRolesRequest(new List<string> { "Dispatcher", "Mi equipo" }), default);

        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "en";
            var u = await s.Get<UserAdminService>().GetUserAsync(person, default);
            Assert.Equal(new[] { "Dispatcher", "Mi equipo" }, u.Roles);
            Assert.Equal(new[] { "Dispatcher", "Mi equipo" }, u.RoleLabels);
            s.Tenant.Lang = "es";
            u = await s.Get<UserAdminService>().GetUserAsync(person, default);
            Assert.Equal(new[] { "Dispatcher", "Mi equipo" }, u.Roles);          // lo que se manda al servidor no cambia
            Assert.Equal(new[] { "Despachador", "Mi equipo" }, u.RoleLabels);    // lo que se muestra
        }

        // la bitácora nombra el rol (renglón del rol mismo) en el idioma de la petición
        var dispatcherId = await w.ScalarAsync<int>($"SELECT RoleId FROM dbo.Role WHERE TenantId = {w.TenantId} AND Name = N'Dispatcher'");
        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "es";
            await s.Get<PermissionService>().UpdateRoleAsync(dispatcherId, new RoleUpsertRequest("Despachador", new Dictionary<string, string> { ["es"] = "Despacha rutas", ["en"] = "Dispatches routes" }, null!), default);
        }
        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "en";
            var page = await s.Get<AuditQueryService>().GetActivityAsync("changes", null, null, null, 0, 50, default);
            var row = page.Items.FirstOrDefault(i => i.Kind == "change" && i.Type.Contains("Dispatcher", StringComparison.Ordinal));
            Assert.True(row is not null, string.Join(" | ", page.Items.Select(i => i.Type)));
            Assert.Contains("Dispatcher", row!.Type);
            s.Tenant.Lang = "es";
            page = await s.Get<AuditQueryService>().GetActivityAsync("changes", null, null, null, 0, 50, default);
            Assert.Contains(page.Items, i => i.Kind == "change" && i.Type.Contains("Despachador", StringComparison.Ordinal));
        }
    }

    [SqlServerFact]
    public async Task The_standard_export_template_shows_in_english_keeps_its_name_when_saved_and_a_renamed_one_stays_intact()
    {
        var w = await fx.NewWorldAsync("Exportación F5", products: 1);
        Guid id;
        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "en";
            var t = Assert.Single(await s.Get<ExportTemplateService>().ListAsync(null, default));   // la primera consulta siembra «Formato estándar»
            Assert.Equal("Standard format", t.Name);
            id = t.PublicId;
            Assert.Equal("Standard format", (await s.Get<ExportTemplateService>().GetAsync(id, default)).Name);
            // el editor devuelve lo que mostró: no es un cambio de nombre
            var saved = await s.Get<ExportTemplateService>().UpdateAsync(id, new ExportTemplateRequest(Name: "Standard format", Delimiter: ";"), default);
            Assert.Equal(("Standard format", ";"), (saved.Name, saved.Delimiter));
            // los encabezados de columna no se traducen (contrato con terceros)
            Assert.All(saved.Columns, c => Assert.Null(c.Header));
            // crear otra con el nombre mostrado de la sembrada choca
            await Assert.ThrowsAnyAsync<Teikem.Infrastructure.Exceptions.ConflictException>(() => s.Get<ExportTemplateService>().CreateAsync(new ExportTemplateRequest(Name: "Standard format"), default));
        }
        Assert.Equal(ExportCodes.DefaultTemplateName, await w.ScalarAsync<string>($"SELECT Name FROM dbo.ExportTemplate WHERE PublicId = '{id}'"));
        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "es";
            Assert.Equal("Formato estándar", Assert.Single(await s.Get<ExportTemplateService>().ListAsync(null, default)).Name);
            // renombrada: tal cual en los dos idiomas
            await s.Get<ExportTemplateService>().UpdateAsync(id, new ExportTemplateRequest(Name: "Formato QuickBooks"), default);
            s.Tenant.Lang = "en";
            Assert.Equal("Formato QuickBooks", Assert.Single(await s.Get<ExportTemplateService>().ListAsync(null, default)).Name);
        }
        Assert.Equal("Formato QuickBooks", await w.ScalarAsync<string>($"SELECT Name FROM dbo.ExportTemplate WHERE PublicId = '{id}'"));
    }
}
