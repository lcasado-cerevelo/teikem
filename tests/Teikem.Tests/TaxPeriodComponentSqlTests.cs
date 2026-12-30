using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Billing;
using Teikem.Domain.Sales;
using Teikem.Domain.Tax;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — exención temporal del IVU por componente contra SQL Server REAL (los tres scripts de producción y el DI real, en una base propia porque quita y vuelve a crear las
/// columnas; se omite sin TEIKEM_TEST_SQLSERVER): la sección corrida varias veces con un período que ya existía (I17) y su CHECK; el pedido, la factura hecha después de que el
/// período terminó (I18), el IVU del envío (I12) y el archivo de QuickBooks (I19).
/// </summary>
public sealed class TaxPeriodComponentSqlTests(RealOrdersFixture fx) : IClassFixture<RealOrdersFixture>
{
    internal static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf("2026-12-30 — Exención temporal del IVU por componente", StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección «Exención temporal del IVU por componente» en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static async Task RunSectionAsync(RealWorld w)
    {
        foreach (var batch in Regex.Split(Section(), @"^\s*GO\s*$", RegexOptions.Multiline).Where(b => b.Trim().Length > 0)) await w.ExecAsync(batch);
    }

    private static DateOnly Today(RealScope s) => s.Get<Teikem.Infrastructure.Abstractions.ITenantClock>().Today;

    /// <summary>Compañía con el IVU estatal 10.5 % + municipal 1 %, facturación al solicitar y, si se pide, cargo de envío con IVU.</summary>
    private async Task<RealWorld> WorldAsync(string name, decimal? shipping = null)
    {
        var w = await fx.NewWorldAsync(name, stock: 100m, tax: true);
        await using (var s = w.Scope())
        {
            var tax = s.Get<TaxService>();
            await tax.CreateRateAsync(new TaxRateRequest("IVU", "IVU", new DateOnly(2020, 1, 1), null,
                new[] { new TaxComponentDto("STATE", "IVU estatal", 10.5m), new TaxComponentDto("CITY", "IVU municipal", 1m) }), default);
            await tax.UpdateSettingsAsync(new TaxSettingsRequest(DefaultRateCode: "IVU"), default);
        }
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        if (shipping is decimal charge)
            await w.ExecAsync($"UPDATE dbo.Tenant SET SalesShippingCharge = {charge.ToString(System.Globalization.CultureInfo.InvariantCulture)}, SalesShippingTaxable = 1 WHERE TenantId = {w.TenantId}");
        return w;
    }

    private static Task<TaxExemptionPeriodDto> PeriodAsync(RealWorld w, string? taxScope, params string[] codes) => w.ScopedAsync(s => s.Get<TaxExemptionPeriodService>()
        .CreateAsync(new TaxExemptionPeriodRequest("Temporada", "OA 2026-15", Today(s), Today(s).AddDays(5), "ALL", TaxScope: taxScope, ComponentCodes: codes), default));

    private static async Task<InvoiceDto> BillAndIssueAsync(RealWorld w)
    {
        await using var s = w.Scope();
        var billing = s.Get<BillingService>();
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var run = await billing.GenerateAsync(new BillingRunRequest(PeriodStart: today.AddDays(-2), PeriodEnd: today.AddDays(2)), default);
        await billing.ReviewAsync(run.Id, default);
        await billing.ApproveAsync(run.Id, default);
        return await billing.GetInvoiceAsync(Assert.Single(run.Invoices).PublicId, default);
    }

    // ---------------------------------------------------------------- la sección (I17)

    [SqlServerFact]
    public async Task I17_existing_periods_stay_on_the_whole_tax_running_the_section_again_changes_nothing_and_the_check_holds()
    {
        var w = await WorldAsync("Período por componente: sección");
        await PeriodAsync(w, null);
        // la base «de antes»: sin las columnas nuevas, con el período ya guardado
        await w.ExecAsync("""
            ALTER TABLE dbo.TaxExemptionPeriod DROP CONSTRAINT CK_TaxExemptionPeriod_TaxScope, DF_TaxExemptionPeriod_TaxScope;
            ALTER TABLE dbo.TaxExemptionPeriod DROP COLUMN TaxScope, ComponentCodes;
            """);
        await RunSectionAsync(w);
        await RunSectionAsync(w);
        Assert.Equal("ALL|-", await w.ScalarAsync<string>($"SELECT CONCAT(TaxScope, '|', ISNULL(ComponentCodes, '-')) FROM dbo.TaxExemptionPeriod WHERE TenantId = {w.TenantId}"));
        var calc = await w.ScopedAsync(s => s.Get<TaxService>().CalculateAsync(new TaxCalcRequest(null, Today(s), new[] { new TaxCalcLineRequest("a", w.Products[0].Id, null, 100m) }), default));
        Assert.Equal((0m, TaxReasons.ExemptProductPeriod, "Temporada"), (calc.TaxAmount, calc.Lines[0].Reason, calc.Lines[0].ExemptionPeriod));

        // un valor ya puesto no se pisa al volver a correrla
        await w.ExecAsync($"UPDATE dbo.TaxExemptionPeriod SET TaxScope = N'COMPONENTS', ComponentCodes = N'STATE' WHERE TenantId = {w.TenantId}");
        await RunSectionAsync(w);
        Assert.Equal("COMPONENTS|STATE", await w.ScalarAsync<string>($"SELECT CONCAT(TaxScope, '|', ISNULL(ComponentCodes, '-')) FROM dbo.TaxExemptionPeriod WHERE TenantId = {w.TenantId}"));

        foreach (var set in new[] { "TaxScope = N'ALL'", "ComponentCodes = NULL", "ComponentCodes = N''", "TaxScope = N'FOO'" })
            Assert.Contains("CK_TaxExemptionPeriod_TaxScope", (await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.TaxExemptionPeriod SET {set} WHERE TenantId = {w.TenantId}"))).Message);
    }

    // ---------------------------------------------------------------- I18: pedido dentro del período, factura después

    [SqlServerFact]
    public async Task I18_an_order_made_inside_the_period_and_invoiced_after_it_ended_keeps_the_tax_of_the_order()
    {
        await InvoicedAfterAsync(null, 0m, 0m, 0m, TaxReasons.ExemptProductPeriod);                  // todo el IVU, como hoy
        await InvoicedAfterAsync("STATE", 0.30m, 0.50m, 1m, TaxReasons.ExemptProductPeriodPartial);  // solo el estatal
    }

    private async Task InvoicedAfterAsync(string? code, decimal ordered, decimal modified, decimal pct, string reason)
    {
        var w = await WorldAsync("Período por componente: factura después " + (code ?? "ALL"));
        await PeriodAsync(w, code is null ? null : "COMPONENTS", code is null ? Array.Empty<string>() : new[] { code });
        var o = await w.OrderAsync((0, 3m));   // 3 × 10.00
        Assert.Equal((ordered, reason), (o.TaxAmount, o.Lines[0].TaxReason));

        // pasa el tiempo: el pedido es de hace 10 días y el período terminó hace 5
        await w.ExecAsync($"""
            UPDATE dbo.SalesOrder SET RequestedDate = DATEADD(DAY, -10, RequestedDate) WHERE TenantId = {w.TenantId};
            UPDATE dbo.TaxExemptionPeriod SET ValidFrom = DATEADD(DAY, -10, ValidFrom), ValidTo = DATEADD(DAY, -10, ValidTo) WHERE TenantId = {w.TenantId};
            """);
        var calcToday = await w.ScopedAsync(s => s.Get<TaxService>().CalculateAsync(new TaxCalcRequest(null, Today(s), new[] { new TaxCalcLineRequest("a", w.Products[0].Id, null, 100m) }), default));
        Assert.Equal(11.5m, calcToday.TaxAmount);   // un pedido de hoy ya paga completo

        // modificar el pedido después también recalcula con la fecha DEL PEDIDO
        await w.ModifyAsync(o.PublicId, RealOrdersKit.Req(false, new SalesOrderChangeLineOp(ChangeOpKinds.Qty, o.Lines[0].Id, Quantity: 5m)));
        var invoice = await BillAndIssueAsync(w);
        var line = Assert.Single(invoice.Lines);
        Assert.Equal((modified, modified, (decimal?)pct, code is null), (invoice.TaxAmount, line.TaxAmount, line.TaxRatePct, line.IsTaxExempt));
    }

    // ---------------------------------------------------------------- I12 e I19

    [SqlServerFact]
    public async Task I12_I19_the_quickbooks_file_sends_the_tax_only_to_the_city_item_and_the_shipping_pays_everything()
    {
        const string estatal = "Sales Tax Estatal", municipal = "Sales Tax Municipal";
        foreach (var (shipping, expected, expectedTax) in new[]
                 {
                     ((decimal?)null, new[] { (municipal, 0.30m) }, 0.30m),
                     (5m, new[] { (municipal, 0.30m), ("IVU", 0.58m) }, 0.88m),   // el IVU del envío (11.5 % completo) no va todo al municipal: sale con el ítem de siempre
                 })
        {
            var w = await WorldAsync($"Período por componente: QB {shipping}", shipping);
            await PeriodAsync(w, "COMPONENTS", "STATE");
            var o = await w.OrderAsync((0, 3m));   // 30.00 al 1 % = 0.30
            Assert.Equal((0.30m, shipping is null ? 0m : 0.58m), (o.TaxAmount, o.Terms?.ShippingTaxAmount ?? 0m));   // I12: el envío paga su IVU completo
            var invoice = await BillAndIssueAsync(w);
            Assert.Equal(expectedTax, invoice.TaxAmount);
            await w.ScopedAsync(s => s.Get<QuickBooksService>().UpdateSettingsAsync(new QuickBooksSettingsRequest(TaxComponentItems: new Dictionary<string, string?> { ["STATE"] = estatal, ["CITY"] = municipal }), default));
            var warnings = (await w.ScopedAsync(s => s.Get<QuickBooksService>().GetPendingAsync(default))).Warnings;
            Assert.Equal(shipping is null ? Array.Empty<string>() : new[] { QuickBooksRules.UnsplitTax(invoice.Number, "IVU") }, warnings);
            var dto = await w.ScopedAsync(s => s.Get<QuickBooksService>().ExportAsync(new QuickBooksExportRequest(), default));
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            var taxes = QuickBooksTaxSplitTests.AssertBalanced(Encoding.GetEncoding(1252).GetString(Convert.FromBase64String(dto.ContentBase64)));
            Assert.Equal(expected, taxes[invoice.Number].Select(t => (t.Item, t.Amount)).ToArray());
            Assert.Equal(invoice.TaxAmount, taxes[invoice.Number].Sum(t => t.Amount));
        }
    }
}
