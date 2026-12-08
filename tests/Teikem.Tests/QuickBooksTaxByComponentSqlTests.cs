using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Billing;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 259 — IIF de QuickBooks con el IVU por componente contra SQL Server REAL armado con los tres scripts de producción y el DI real (<see cref="RealOrdersFixture"/>;
/// se omite sin TEIKEM_TEST_SQLSERVER): la sección del lote (otra corrida no cambia nada) y el modelo EF; los ajustes (catálogo de componentes de la compañía, validación
/// con los mensajes exactos, "" quita la fila, bitácora); la exportación de punta a punta (orden de venta con IVU estatal 10.5 % + municipal 1 % y el IVU del envío,
/// facturada y emitida por BillingService): sin mapa UNA línea de IVU, con el mapa una por componente, cada TRNS cuadra a 0.00, el total de impuestos = el IVU de la factura,
/// y al quitar el mapa el archivo vuelve a ser IDÉNTICO byte por byte; el IVU manual de una línea va completo con el ítem de siempre y la lista lo avisa.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class QuickBooksTaxByComponentSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 259: IIF de QuickBooks con el IVU por componente";
    private const string Estatal = "Sales Tax Estatal";
    private const string Municipal = "Sales Tax Municipal";

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 259 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    /// <summary>Una compañía con el IVU de Luis (estatal 10.5 % + municipal 1 %) como tasa por omisión y facturación al solicitar; shipping = cargo de envío con IVU.</summary>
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

    /// <summary>Factura lo pedido y la emite (generar → revisar → aprobar, como en la pantalla de Facturación).</summary>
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

    private static async Task<T> QbAsync<T>(RealWorld w, Func<QuickBooksService, Task<T>> f)
    {
        await using var s = w.Scope();
        return await f(s.Get<QuickBooksService>());
    }

    private static async Task<string> ExportAsync(RealWorld w)
    {
        var dto = await QbAsync(w, q => q.ExportAsync(new QuickBooksExportRequest(), default));
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        return Encoding.GetEncoding(1252).GetString(Convert.FromBase64String(dto.ContentBase64));
    }

    private static Task<QuickBooksSettingsDto> MapAsync(RealWorld w, Dictionary<string, string?> map)
        => QbAsync(w, q => q.UpdateSettingsAsync(new QuickBooksSettingsRequest(TaxComponentItems: map), default));

    private static string[] Rows(string iif, string kind) => iif.Split("\r\n").Where(l => l.StartsWith(kind + "\t", StringComparison.Ordinal)).ToArray();

    // ---------------------------------------------------------------- la sección y el modelo

    [SqlServerFact]
    public async Task The_section_runs_again_without_changes_and_the_column_is_mapped()
    {
        await using var c = new SqlConnection(fx.ConnectionString);
        await c.OpenAsync();
        foreach (var _ in new[] { 1, 2 })
            foreach (var batch in Batches(Section()))
            {
                await using var cmd = c.CreateCommand();
                cmd.CommandText = batch;
                await cmd.ExecuteNonQueryAsync();
            }
        await using (var cmd = c.CreateCommand())
        {
            cmd.CommandText = "SELECT COL_LENGTH(N'dbo.Tenant', N'QuickBooksTaxItemsJson')";
            Assert.Equal((short)4000, await cmd.ExecuteScalarAsync());   // NVARCHAR(2000)
        }
        var w = await fx.NewWorldAsync("QB IVU por componente: modelo");
        await using var s = w.Scope();
        Assert.Equal(2000, s.Db.Model.FindEntityType(typeof(Tenant))!.FindProperty(nameof(Tenant.QuickBooksTaxItemsJson))!.GetMaxLength());
        Assert.Null(await s.Db.Tenants.AsNoTracking().Where(t => t.TenantId == w.TenantId).Select(t => t.QuickBooksTaxItemsJson).SingleAsync());   // compañía nueva: sin mapa
    }

    // ---------------------------------------------------------------- ajustes

    [SqlServerFact]
    public async Task The_settings_list_the_company_components_and_validate_the_map_with_the_exact_messages()
    {
        var w = await WorldAsync("QB IVU por componente: ajustes");
        var before = await QbAsync(w, q => q.GetSettingsAsync(default));
        Assert.Equal(new[] { ("STATE", "IVU estatal", 10.5m, (string?)null), ("CITY", "IVU municipal", 1m, (string?)null) },
            before.TaxComponentItems.Select(x => (x.Code, x.Name, x.Percent, x.QuickBooksItem)).ToArray());

        var unknown = await Assert.ThrowsAsync<ValidationException>(() => MapAsync(w, new() { ["XX"] = "Algo" }));
        Assert.Equal(QuickBooksRules.UnknownTaxComponent("XX"), unknown.Message);
        Assert.Equal("El componente de IVU «XX» no existe en las tasas de impuesto de la compañía (Contabilidad → Impuestos → Tasas).", unknown.Message);
        Assert.True(unknown.Errors!.ContainsKey("taxComponentItems"));
        var tooLong = await Assert.ThrowsAsync<ValidationException>(() => MapAsync(w, new() { ["STATE"] = new string('a', 32) }));
        Assert.Equal(QuickBooksRules.ItemTooLong, tooLong.Message);

        // en minúsculas y con espacios: se guarda en mayúsculas y recortado; lo que no viene no cambia; "" quita la fila
        var saved = await MapAsync(w, new() { ["state"] = "  Sales Tax Estatal ", ["CITY"] = Municipal });
        Assert.Equal(new[] { ("STATE", (string?)Estatal), ("CITY", (string?)Municipal) }, saved.TaxComponentItems.Select(x => (x.Code, x.QuickBooksItem)).ToArray());
        Assert.Equal("{\"CITY\":\"Sales Tax Municipal\",\"STATE\":\"Sales Tax Estatal\"}",
            await w.ScalarAsync<string>($"SELECT QuickBooksTaxItemsJson FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));
        var other = await QbAsync(w, q => q.UpdateSettingsAsync(new QuickBooksSettingsRequest(TaxItem: "IVU 11.5"), default));   // sin el mapa: no cambia
        Assert.Equal(2, other.TaxComponentItems.Count(x => x.QuickBooksItem is not null));
        var removed = await MapAsync(w, new() { ["CITY"] = "" });
        Assert.Equal(new[] { ("STATE", (string?)Estatal), ("CITY", (string?)null) }, removed.TaxComponentItems.Select(x => (x.Code, x.QuickBooksItem)).ToArray());
        await MapAsync(w, new() { ["STATE"] = null });
        Assert.Null(await w.ScalarAsync<string?>($"SELECT QuickBooksTaxItemsJson FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));   // mapa vacío = NULL

        // la bitácora de la compañía registra el cambio, como el resto de los ajustes de QuickBooks
        Assert.True(await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE a.EntityId = {w.TenantId} AND l.InternalCode = N'TENANT' AND a.ChangesJson LIKE N'%QuickBooksTaxItemsJson%'
            """) >= 3);
    }

    // ---------------------------------------------------------------- la exportación

    [SqlServerFact]
    public async Task The_file_carries_state_and_city_lines_with_the_shipping_tax_balances_to_zero_and_without_the_map_is_identical()
    {
        var w = await WorldAsync("QB IVU por componente: exportación", shipping: 5m);
        await w.OrderAsync((0, 3m));   // 3 × 10.00 = 30.00 → IVU 3.45; envío 5.00 → IVU 0.58
        var invoice = await BillAndIssueAsync(w);
        var shipping = Assert.Single(invoice.Lines, l => l.ChargeType == SalesShippingCodes.ChargeType);
        Assert.Equal((5.00m, 0.58m), (shipping.LineSubtotal, shipping.TaxAmount));
        Assert.Equal(4.03m, invoice.TaxAmount);
        Assert.Equal(InvoiceStatuses.Issued, invoice.Status);

        // sin mapa: UNA línea con el ítem de IVU de Ajustes (como siempre)
        var plain = await ExportAsync(w);
        var plainTaxes = QuickBooksTaxSplitTests.AssertBalanced(plain);
        Assert.Equal(new[] { ("IVU", 4.03m) }, plainTaxes[invoice.Number]);

        // con el mapa: estatal y municipal, cada una con su ítem, en la cuenta de impuesto; el total = el IVU de la factura
        await MapAsync(w, new() { ["STATE"] = Estatal, ["CITY"] = Municipal });
        Assert.Empty((await QbAsync(w, q => q.GetPendingAsync(default))).Warnings);
        var split = await ExportAsync(w);
        var taxes = QuickBooksTaxSplitTests.AssertBalanced(split);
        Assert.Equal(new[] { (Estatal, 3.68m), (Municipal, 0.35m) }, taxes[invoice.Number]);   // 4.03 × 10.5 / 11.5 = 3.6796 → 3.68; 0.3504 → 0.35
        Assert.Equal(invoice.TaxAmount, taxes[invoice.Number].Sum(t => t.Amount));
        var taxRows = Rows(split, "SPL").Select(r => r.Split('\t')).Where(r => r[14] == "AUTOSTAX").ToList();
        Assert.All(taxRows, r => Assert.Equal((QuickBooksRules.DefaultTaxAccount, "N"), (r[4], r[13])));
        Assert.Equal(new[] { Estatal, Municipal }, taxRows.Select(r => r[8]));   // MEMO = el ítem
        // lo demás del archivo no cambia: el TRNS (total) y las líneas de producto y envío son las mismas
        Assert.Equal(Rows(plain, "TRNS"), Rows(split, "TRNS"));
        Assert.Equal(Rows(plain, "SPL").Where(r => !r.EndsWith("\tAUTOSTAX", StringComparison.Ordinal)), Rows(split, "SPL").Where(r => !r.EndsWith("\tAUTOSTAX", StringComparison.Ordinal)));

        // mapa parcial: el municipal sin ítem va con el de siempre
        await MapAsync(w, new() { ["CITY"] = "" });
        Assert.Equal(new[] { (Estatal, 3.68m), ("IVU", 0.35m) }, QuickBooksTaxSplitTests.AssertBalanced(await ExportAsync(w))[invoice.Number]);

        // sin mapa otra vez: el archivo es IDÉNTICO al de antes, byte por byte
        await MapAsync(w, new() { ["STATE"] = "" });
        Assert.Equal(plain, await ExportAsync(w));
    }

    [SqlServerFact]
    public async Task A_manual_tax_line_goes_whole_with_the_usual_item_and_the_list_warns()
    {
        var w = await WorldAsync("QB IVU por componente: IVU manual");
        var manual = await w.OrderAsync((0, 3m));   // 30.00 al 1 % manual = 0.30
        await w.ModifyAsync(manual.PublicId, RealOrdersKit.Req(false, new SalesOrderChangeLineOp(ChangeOpKinds.Tax, manual.Lines[0].Id, TaxPct: 1m, Note: "Acuerdo con el cliente")));
        await w.OrderAsync((1, 2m));   // 2 × 20.00 = 40.00 al 11.5 % = 4.60
        var invoice = await BillAndIssueAsync(w);
        Assert.Equal(4.90m, invoice.TaxAmount);

        await MapAsync(w, new() { ["STATE"] = Estatal, ["CITY"] = Municipal });
        var pending = await QbAsync(w, q => q.GetPendingAsync(default));
        Assert.Equal(QuickBooksRules.UnsplitTax(invoice.Number, "IVU"), Assert.Single(pending.Warnings));
        var taxes = QuickBooksTaxSplitTests.AssertBalanced(await ExportAsync(w));
        Assert.Equal(new[] { (Estatal, 4.20m), (Municipal, 0.40m), ("IVU", 0.30m) }, taxes[invoice.Number]);
        Assert.Equal(invoice.TaxAmount, taxes[invoice.Number].Sum(t => t.Amount));

        // sin mapa no hay aviso (todo va en la línea de siempre)
        await MapAsync(w, new() { ["STATE"] = "", ["CITY"] = "" });
        Assert.Empty((await QbAsync(w, q => q.GetPendingAsync(default))).Warnings);
    }
}
