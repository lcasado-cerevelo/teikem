using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Teikem.Api.Controllers;
using Teikem.Api.Middleware;
using Teikem.Domain.Analytics;
using Teikem.Domain.Constants;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Seeding;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Mensajes bilingües F5 (K1, plan §6.2-7) — nombres de las vistas, indicadores y gráficos que la plataforma siembra en cada compañía. La base no
/// cambia (el nombre sigue en español y es llave del resembrado); se traduce AL MOSTRARLO al idioma de la petición, solo si el elemento es de sistema
/// (o un gráfico de la compañía sembrado que conserva su nombre) y el diccionario tiene la frase exacta. Lo que una persona crea o renombra, tal cual.
/// Puras: la regla de <see cref="SeededNameText"/>. Con SQL Server REAL (los tres scripts de producción; se omiten sin TEIKEM_TEST_SQLSERVER): una
/// compañía con su contenido sembrado, listada con Accept-Language en y es.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SeededAnalyticsNameLanguageTests(RealOrdersFixture fx)
{
    // ---------------------------------------------------------------- la regla (pura)

    private static readonly IMessageLocalizer Loc = new MessageLocalizer(new Dictionary<string, string>
    {
        ["Clientes"] = "Clients",
        ["No se pudo {0}"] = "Could not {0}",
    });

    [Fact]
    public void A_seeded_name_is_translated_only_in_english_and_only_with_an_exact_entry()
    {
        Assert.Equal("Clients", Loc.Show("Clientes", seeded: true, "en"));
        Assert.Equal("Clients", Loc.Show("Clientes", seeded: true, "EN"));
        Assert.Equal("Clientes", Loc.Show("Clientes", seeded: true, "es"));
        Assert.Equal("Clientes", Loc.Show("Clientes", seeded: true, null));
        Assert.Equal("Clientes", Loc.Show("Clientes", seeded: false, "en"));   // lo creó una persona
        Assert.Equal("Clientes", ((IMessageLocalizer?)null).Show("Clientes", seeded: true, "en"));   // sin traductor
        Assert.Equal("Sin traducción", Loc.Show("Sin traducción", seeded: true, "en"));
        Assert.Equal("No se pudo correr", Loc.Show("No se pudo correr", seeded: true, "en"));   // nunca por plantilla: un nombre no se traduce a medias
    }

    [Fact]
    public void A_company_chart_counts_as_seeded_only_while_it_keeps_its_seeded_name()
    {
        Assert.True(SeededNameText.IsSeeded(new ChartDefinition { SeedKey = ChartSeedKeys.InventoryValue, Name = SystemAnalyticsSeeder.InventoryValueChartName }));
        Assert.True(SeededNameText.IsSeeded(new ChartDefinition { SeedKey = ChartSeedKeys.MovementsByType, Name = SystemAnalyticsSeeder.MovementsByTypeChartName }));
        Assert.False(SeededNameText.IsSeeded(new ChartDefinition { SeedKey = ChartSeedKeys.InventoryValue, Name = "Inventario" }));   // renombrado (aunque a otra frase del diccionario)
        Assert.False(SeededNameText.IsSeeded(new ChartDefinition { SeedKey = "OTRA", Name = SystemAnalyticsSeeder.InventoryValueChartName }));
        Assert.False(SeededNameText.IsSeeded(new ChartDefinition { Name = SystemAnalyticsSeeder.InventoryValueChartName }));   // uno propio con el mismo nombre
        Assert.True(SeededNameText.IsSeeded(new IndicatorDefinition { IsSystem = true, Name = "Usuarios activos" }));
        Assert.False(SeededNameText.IsSeeded(new IndicatorDefinition { Name = "Usuarios activos" }));
        Assert.True(SeededNameText.IsSeeded(new ReportDefinition { IsSystem = true, Name = "Clientes" }));
        Assert.False(SeededNameText.IsSeeded(new ReportDefinition { Name = "Clientes" }));
    }

    [Fact]
    public void Saving_the_shown_english_name_keeps_the_stored_spanish_name()
    {
        Assert.Equal("Clientes", Loc.KeepStoredIfShown("Clientes", seeded: true, "Clients", "en"));   // abrir y guardar en inglés: no renombra
        Assert.Equal("Mis clientes", Loc.KeepStoredIfShown("Clientes", seeded: true, "Mis clientes", "en"));   // un nombre nuevo sí
        Assert.Equal("Clients", Loc.KeepStoredIfShown("Clientes", seeded: true, "Clients", "es"));   // en español se le mostró «Clientes»: «Clients» es un nombre nuevo
        Assert.Equal("Clients", Loc.KeepStoredIfShown("Clientes", seeded: false, "Clients", "en"));
    }

    // ---------------------------------------------------------------- con SQL Server real

    /// <summary>El idioma como lo deja el middleware a partir del encabezado Accept-Language de la petición.</summary>
    private static string LangFromAcceptLanguage(string acceptLanguage)
    {
        var http = new DefaultHttpContext();
        http.Request.Headers.AcceptLanguage = acceptLanguage;
        return TenantContextMiddleware.ResolveLang(http);
    }

    /// <summary>Una compañía nueva con el contenido de análisis que trae de fábrica y los módulos que lo dejan ver.</summary>
    private async Task<RealWorld> ProvisionedWorldAsync(string name)
    {
        var w = await fx.NewWorldAsync(name, products: 1);
        foreach (var m in new[] { ModuleKeys.Analytics, ModuleKeys.LtlGround, ModuleKeys.WmsLotSerial, ModuleKeys.Cod })
            await w.ExecAsync($"IF EXISTS (SELECT 1 FROM dbo.ModuleDefinition WHERE ModuleKey = N'{m}') AND NOT EXISTS (SELECT 1 FROM dbo.TenantModule WHERE TenantId = {w.TenantId} AND ModuleKey = N'{m}') INSERT dbo.TenantModule (TenantId, ModuleKey, IsEnabled) VALUES ({w.TenantId}, N'{m}', 1)");
        await using var s = w.Scope();
        await s.Get<SystemAnalyticsSeeder>().SeedForTenantAsync(w.TenantId, default);
        return w;
    }

    private static RealScope Request(RealWorld w, string acceptLanguage)
    {
        var s = w.Scope();
        s.Tenant.Lang = LangFromAcceptLanguage(acceptLanguage);
        return s;
    }

    [SqlServerFact]
    public async Task Every_name_the_platform_seeds_has_an_english_version()
    {
        var w = await ProvisionedWorldAsync("Nombres F5 cobertura");
        await using var s = w.Scope();
        var names = (await s.Db.ReportDefinitions.AsNoTracking().Where(r => r.TenantId == w.TenantId && r.IsSystem).Select(r => r.Name).ToListAsync())
            .Concat(await s.Db.IndicatorDefinitions.AsNoTracking().Where(i => i.TenantId == w.TenantId && i.IsSystem).Select(i => i.Name).ToListAsync())
            .Concat(await s.Db.ChartDefinitions.AsNoTracking().Where(c => c.TenantId == w.TenantId && (c.IsSystem || c.SeedKey != null)).Select(c => c.Name).ToListAsync())
            .Distinct().ToList();
        Assert.True(names.Count > 60, $"Se esperaba el contenido de fábrica completo; hay {names.Count}.");
        var loc = new MessageLocalizer();
        var missing = names.Where(n => !loc.HasTranslation(n)).ToList();
        Assert.True(missing.Count == 0, "Nombres sembrados sin inglés: " + string.Join(" | ", missing));
    }

    [SqlServerFact]
    public async Task System_names_are_listed_in_the_language_of_the_request_and_the_users_own_names_as_they_are()
    {
        var w = await ProvisionedWorldAsync("Nombres F5 listas");
        int ownReportId;
        await using (var s = w.Scope())
        {
            // uno propio que se llama igual que una frase del diccionario (en otra fuente): no es de sistema, no se traduce
            ownReportId = (await s.Get<AnalyticsService>().CreateReportAsync(EntityTypes.Client,
                new ReportUpsertRequest("Inventario", null, ReportVisibilities.Tenant, null, new[] { "Code", "Name" }, null, null, null, null, null, null, null), default)).Id;
        }
        // un indicador de sistema que alguien renombró directo en la base: el nombre ya no es el sembrado, sale tal cual
        await w.ExecAsync($"UPDATE dbo.IndicatorDefinition SET Name = N'Usuarios activos (planta)' WHERE TenantId = {w.TenantId} AND IsSystem = 1 AND Name = N'Usuarios activos'");

        // inglés
        await using (var s = Request(w, "en-US,en;q=0.9,es;q=0.5"))
        {
            var controller = new AnalyticsController(s.Get<AnalyticsService>());
            var reports = await controller.Reports(null, default);
            Assert.Contains(reports, r => r.IsSystem && r.Name == "Clients");
            Assert.Contains(reports, r => r.IsSystem && r.Name == "Recent activity");
            Assert.Contains(reports, r => r.IsSystem && r.Name == "Movement ledger");
            Assert.Contains(reports, r => r.IsSystem && r.Name == "Movements by type and product");
            Assert.Contains(reports, r => r.IsSystem && r.Name == "Sales orders");   // traducción que ya venía de SalesAnalyticsRules
            Assert.DoesNotContain(reports, r => r.IsSystem && (r.Name == "Clientes" || r.Name == "Actividad reciente" || r.Name == "Kárdex de movimientos"));
            Assert.Equal("Inventario", Assert.Single(reports, r => r.Id == ownReportId).Name);   // el propio, tal cual
            var system = reports.Where(r => r.IsSystem).Select(r => r.Name).ToList();
            Assert.Equal(system.OrderBy(n => n, StringComparer.Create(System.Globalization.CultureInfo.InvariantCulture, true)).ToList(), system);   // ordenadas por el nombre que se ve
            Assert.Equal("Clients", (await controller.Report(reports.Single(r => r.Name == "Clients").Id, default)).Name);   // la ficha

            var indicators = await controller.Indicators(default);
            Assert.Contains(indicators, i => i.IsSystem && i.Name == "Recorded changes");
            Assert.Contains(indicators, i => i.Name == "Usuarios activos (planta)");   // renombrado: tal cual
            Assert.DoesNotContain(indicators, i => i.Name == "Active users");
            var charts = await controller.Charts(default);
            Assert.Contains(charts, c => c.IsSystem && c.Name == "Changes by action");
            Assert.Contains(charts, c => !c.IsSystem && c.Name == "Inventory value by category");   // de la compañía, sembrado sin renombrar

            var indicatorId = indicators.Single(i => i.Name == "Recorded changes").Id;
            Assert.Equal("Recorded changes", (await controller.IndicatorValue(indicatorId, default)).Name);
            var chartId = charts.Single(c => c.Name == "Changes by action").Id;
            Assert.Equal("Changes by action", (await controller.ChartData(chartId, default)).Name);

            // el Pulso del día
            var pulse = await s.Get<AnalyticsService>().GetPulseAsync(companyOnly: false, computeValues: false, default);
            Assert.Contains(pulse.Indicators, i => i.Name == "Recorded changes");
            Assert.Contains(pulse.Charts, c => c.Name == "Inventory value by category");
            Assert.DoesNotContain(pulse.Indicators, i => i.Name == "Cambios registrados");
        }

        // español: todo como está guardado
        await using (var s = Request(w, "es-MX,es;q=0.9"))
        {
            var controller = new AnalyticsController(s.Get<AnalyticsService>());
            var reports = await controller.Reports(null, default);
            Assert.Contains(reports, r => r.IsSystem && r.Name == "Clientes");
            Assert.Contains(reports, r => r.IsSystem && r.Name == SystemAnalyticsSeeder.MovementsByTypeReportName);
            Assert.DoesNotContain(reports, r => r.Name == "Clients");
            Assert.Equal("Inventario", reports.Single(r => r.Id == ownReportId).Name);
            Assert.Contains(await controller.Indicators(default), i => i.Name == "Cambios registrados");
            Assert.Contains(await controller.Charts(default), c => c.Name == SystemAnalyticsSeeder.InventoryValueChartName);
        }

        // la base no cambió: el resembrado y las correcciones por nombre siguen encontrando sus filas
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ReportDefinition WHERE TenantId = {w.TenantId} AND IsSystem = 1 AND Name = N'{SystemAnalyticsSeeder.MovementsByTypeReportName}'"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ReportDefinition WHERE TenantId = {w.TenantId} AND Name = N'Clients'"));
        var before = await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ReportDefinition WHERE TenantId = {w.TenantId}");
        await using (var s = w.Scope()) await s.Get<SystemAnalyticsSeeder>().SeedForTenantAsync(w.TenantId, default);
        Assert.Equal(before, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ReportDefinition WHERE TenantId = {w.TenantId}"));
    }

    [SqlServerFact]
    public async Task A_seeded_company_chart_saved_in_english_keeps_its_name_and_once_renamed_is_no_longer_translated()
    {
        var w = await ProvisionedWorldAsync("Nombres F5 gráfico");
        AnalyticsDefinitionDto chart;
        await using (var s = Request(w, "en"))
            chart = (await s.Get<AnalyticsService>().GetChartsAsync(default)).Single(c => c.Name == "Inventory movements by type");
        Assert.True(chart.CanEdit);   // de la compañía: lo edita quien administra el análisis

        ChartUpsertRequest Save(string name) => new(name, null, chart.DataSource, chart.GroupByField!, chart.Field, chart.AggregateFn, chart.ChartType, chart.FilterJson,
            chart.BusinessModule, chart.IsMoney, chart.Visibility, chart.DateRangeMode, chart.DateFrom, chart.DateTo, chart.ShowInPulse, null, chart.SortOrder);

        // abrir y guardar en inglés (la pantalla devuelve el nombre que se le mostró): el nombre guardado sigue en español y sigue traduciéndose
        await using (var s = Request(w, "en"))
            Assert.Equal("Inventory movements by type", (await s.Get<AnalyticsService>().UpdateChartAsync(chart.Id, Save("Inventory movements by type"), default)).Name);
        Assert.Equal(SystemAnalyticsSeeder.MovementsByTypeChartName, await w.ScalarAsync<string>($"SELECT Name FROM dbo.ChartDefinition WHERE ChartDefinitionId = {chart.Id}"));

        // renombrado por una persona (aunque sea a otra frase del diccionario): ya no es el nombre sembrado, sale tal cual en los dos idiomas
        await using (var s = Request(w, "en"))
            Assert.Equal("Inventario", (await s.Get<AnalyticsService>().UpdateChartAsync(chart.Id, Save("Inventario"), default)).Name);
        await using (var s = Request(w, "en"))
            Assert.Equal("Inventario", (await s.Get<AnalyticsService>().GetChartAsync(chart.Id, default)).Name);
        Assert.Equal("Inventario", await w.ScalarAsync<string>($"SELECT Name FROM dbo.ChartDefinition WHERE ChartDefinitionId = {chart.Id}"));
    }
}
