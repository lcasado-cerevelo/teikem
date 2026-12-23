using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using UglyToad.PdfPig;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-23 (pedido de Luis) — el shopper de una oferta sobre la base en memoria del mundo de precios: los textos libres del renglón y de la oferta, las letras pequeñas que
/// propone la compañía, el departamento de cada producto, PDF / Excel / CSV con el filtro de departamentos, el aislamiento entre compañías y los permisos del endpoint.
/// </summary>
public sealed class OfferFlyerServiceTests
{
    private static OfferFlyerService Flyer(PriceWorld x) => new(x.Offers, x.Files, x.F.Db, x.F.Tenant, x.F.Lookups, new MessageLocalizer());

    private static async Task<ProductCategory> CategoryAsync(PriceWorld x, string name, int? parentId = null)
    {
        var c = new ProductCategory { TenantId = WmsFixture.TenantId, Name = name, ParentId = parentId, IsActive = true };
        x.F.Db.Set<ProductCategory>().Add(c);
        await x.F.Db.SaveChangesAsync();
        x.F.Db.ChangeTracker.Clear();
        return c;
    }

    private static async Task<Product> ProductAsync(PriceWorld x, string sku, int? categoryId, string? brand = null)
    {
        var p = await x.ProductAsync(sku, 5m, brand);
        var row = await x.F.Db.Set<Product>().AsTracking().SingleAsync(k => k.ProductId == p.ProductId);
        row.ProductCategoryId = categoryId;
        await x.F.Db.SaveChangesAsync();
        x.F.Db.ChangeTracker.Clear();
        return row;
    }

    private sealed record Seed(OfferDto Offer, Product Meat, Product Milk, Product Loose, ProductCategory Butcher, ProductCategory Beef, ProductCategory Dairy);

    /// <summary>Una oferta con un producto suelto (sin categoría), uno de Dairy y uno de Carnicería › Res, agregados en ese orden.</summary>
    private static async Task<Seed> SeedAsync(PriceWorld x)
    {
        var dairy = await CategoryAsync(x, "Dairy");
        var butcher = await CategoryAsync(x, "Carnicería");
        var beef = await CategoryAsync(x, "Res", butcher.ProductCategoryId);
        var loose = await ProductAsync(x, "BOL-1", null);
        var milk = await ProductAsync(x, "LEC-1", dairy.ProductCategoryId, "Suiza");
        var meat = await ProductAsync(x, "RES-1", beef.ProductCategoryId);
        var o = await x.Offers.CreateAsync(new OfferRequest("Navidad", new DateOnly(2026, 12, 23), new DateOnly(2026, 12, 31), FinePrint: "Uno\r\nDos", FlyerTitle: "Gran especial"), default);
        o = await x.Offers.UpsertItemsAsync(o.PublicId, new OfferItemsRequest(new[]
        {
            new OfferItemRequest(loose.PublicId, 1.25m), new OfferItemRequest(milk.PublicId, 2m, PriceText: "3 x $6", FinePrint: "$2.00 c/u\r\nLímite 6, \"por cliente\"", Highlight: "Nuevo"),
            new OfferItemRequest(meat.PublicId, 3.99m),
        }), default);
        return new Seed(o, meat, milk, loose, butcher, beef, dairy);
    }

    private static OfferItemDto Item(OfferDto o, Product p) => o.Items.Single(i => i.ProductPublicId == p.PublicId);

    [Fact]
    public async Task The_line_texts_are_saved_as_written_kept_when_absent_and_cleared_with_empty()
    {
        await using var x = await PriceWorld.CreateAsync();
        var s = await SeedAsync(x);
        Assert.Equal(("Uno\nDos", "Gran especial"), (s.Offer.FinePrint, s.Offer.FlyerTitle));
        var milk = Item(s.Offer, s.Milk);
        Assert.Equal((2m, "3 x $6", "$2.00 c/u\nLímite 6, \"por cliente\"", "Nuevo"), (milk.Price, milk.PriceText, milk.FinePrint, milk.Highlight));
        Assert.Equal((s.Butcher.ProductCategoryId, "Carnicería", "Carnicería › Res"), (Item(s.Offer, s.Meat).DepartmentId, Item(s.Offer, s.Meat).DepartmentName, Item(s.Offer, s.Meat).CategoryPath));
        Assert.Null(Item(s.Offer, s.Loose).DepartmentId);

        // el texto no se compara con el precio: cambiar uno no toca ni objeta el otro
        var o = await x.Offers.SetItemPriceAsync(s.Offer.PublicId, milk.Id, new OfferItemPriceRequest(1.5m), default);
        Assert.Equal((1.5m, "3 x $6", "Nuevo"), (Item(o, s.Milk).Price, Item(o, s.Milk).PriceText, Item(o, s.Milk).Highlight));
        o = await x.Offers.SetItemPriceAsync(o.PublicId, milk.Id, new OfferItemPriceRequest(PriceText: "", Highlight: "Límite 6"), default);
        Assert.Equal((1.5m, null, "Límite 6"), (Item(o, s.Milk).Price, Item(o, s.Milk).PriceText, Item(o, s.Milk).Highlight));
        Assert.StartsWith("$2.00 c/u", Item(o, s.Milk).FinePrint);
        // repetir el producto sin textos no los borra
        o = await x.Offers.UpsertItemsAsync(o.PublicId, new OfferItemsRequest(new[] { new OfferItemRequest(s.Milk.PublicId, 1.75m) }), default);
        Assert.Equal((1.75m, "Límite 6"), (Item(o, s.Milk).Price, Item(o, s.Milk).Highlight));

        var tooLong = await Assert.ThrowsAsync<ValidationException>(() =>
            x.Offers.SetItemPriceAsync(o.PublicId, milk.Id, new OfferItemPriceRequest(PriceText: new string('a', 61)), default));
        Assert.Equal(OfferFlyerRules.PriceTextTooLong, tooLong.Message);
        Assert.True(tooLong.Errors!.ContainsKey("priceText"));
        var inBatch = await Assert.ThrowsAsync<ValidationException>(() => x.Offers.UpsertItemsAsync(o.PublicId,
            new OfferItemsRequest(new[] { new OfferItemRequest(s.Meat.PublicId, 1m), new OfferItemRequest(s.Milk.PublicId, 1m, FinePrint: new string('a', 301)) }), default));
        Assert.True(inBatch.Errors!.ContainsKey("items[1].finePrint"));
        var nothing = await Assert.ThrowsAsync<ValidationException>(() => x.Offers.SetItemPriceAsync(o.PublicId, milk.Id, new OfferItemPriceRequest(), default));
        Assert.Equal(OfferRules.ItemPriceRequired, nothing.Message);
    }

    [Fact]
    public async Task The_company_fine_print_is_proposed_only_when_creating()
    {
        await using var x = await PriceWorld.CreateAsync();
        if (!await x.F.Db.Tenants.AnyAsync(t => t.TenantId == WmsFixture.TenantId))
        {
            x.F.Db.Tenants.Add(new Teikem.Domain.Tenancy.Tenant { TenantId = WmsFixture.TenantId, Name = "Compañía", DefaultLangCode = "es" });
            await x.F.Db.SaveChangesAsync();
            x.F.Db.ChangeTracker.Clear();
        }
        var before = await x.Offers.CreateAsync(new OfferRequest("Antes", x.Today), default);
        Assert.Null(before.FinePrint);
        Assert.Equal("Uno\nDos", (await Flyer(x).UpdateSettingsAsync(new OfferFlyerSettingsRequest(" Uno\r\nDos "), default)).FinePrintDefault);
        x.F.Db.ChangeTracker.Clear();
        Assert.Equal("Uno\nDos", (await Flyer(x).SettingsAsync(default)).FinePrintDefault);

        Assert.Equal("Uno\nDos", (await x.Offers.CreateAsync(new OfferRequest("Con las de siempre", x.Today), default)).FinePrint);
        Assert.Null((await x.Offers.CreateAsync(new OfferRequest("Sin ellas", x.Today, FinePrint: ""), default)).FinePrint);
        Assert.Null((await x.Offers.GetAsync(before.PublicId, default)).FinePrint);   // las que ya existen no cambian

        var ex = await Assert.ThrowsAsync<ValidationException>(() => Flyer(x).UpdateSettingsAsync(new OfferFlyerSettingsRequest(new string('a', 1001)), default));
        Assert.Equal(OfferFlyerRules.FinePrintTooLong, ex.Message);
        Assert.Null((await Flyer(x).UpdateSettingsAsync(new OfferFlyerSettingsRequest(""), default)).FinePrintDefault);
    }

    private static async Task<List<string>> CsvAsync(PriceWorld x, Guid offer, OfferFlyerQuery q)
    {
        var f = await Flyer(x).BuildAsync(offer, q with { Format = "csv" }, default);
        Assert.Equal("text/csv; charset=utf-8", f.ContentType);
        Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, f.Content[..3]);
        return Encoding.UTF8.GetString(f.Content[3..]).Split("\r\n", StringSplitOptions.RemoveEmptyEntries).ToList();
    }

    [Fact]
    public async Task The_csv_goes_by_department_with_the_texts_as_written()
    {
        await using var x = await PriceWorld.CreateAsync();
        var s = await SeedAsync(x);
        var rows = await CsvAsync(x, s.Offer.PublicId, new OfferFlyerQuery(Lang: "es"));
        Assert.Equal("Departamento,Categoría,SKU,Código de barras,Nombre,Descripción,Presentación,Precio,Texto de precio,Precio regular,Ahorro,Letras pequeñas,Dato especial,"
            + "Válido desde,Válido hasta,Titular,Letras pequeñas de la oferta,Foto (archivo)", rows[0]);
        Assert.Equal(4, rows.Count);
        Assert.StartsWith("Carnicería,Carnicería › Res,RES-1,", rows[1]);
        Assert.StartsWith("Dairy,Dairy,LEC-1,", rows[2]);
        Assert.StartsWith("Otros,,BOL-1,", rows[3]);
        Assert.Contains(",2.00,3 x $6,", rows[2]);
        Assert.Contains("\"$2.00 c/u\nLímite 6, \"\"por cliente\"\"\",Nuevo,2026-12-23,2026-12-31,Gran especial,\"Uno\nDos\"", rows[2]);

        // sin agrupar, el orden de la ficha
        var flat = await CsvAsync(x, s.Offer.PublicId, new OfferFlyerQuery(Lang: "en", Grouped: false));
        Assert.StartsWith("Department,Category,SKU,Barcode,Name,", flat[0]);
        Assert.Equal(s.Offer.Items.Select(i => i.Sku), flat.Skip(1).Select(r => r.Split(',')[2]));
        Assert.Contains(flat, r => r.StartsWith("Other,,BOL-1,"));
    }

    [Fact]
    public async Task Only_the_chosen_departments_come_out()
    {
        await using var x = await PriceWorld.CreateAsync();
        var s = await SeedAsync(x);
        async Task<string[]> Skus(params int[] d) => (await CsvAsync(x, s.Offer.PublicId, new OfferFlyerQuery(Departments: d))).Skip(1).Select(r => r.Split(',')[2]).ToArray();
        Assert.Equal(new[] { "RES-1" }, await Skus(s.Butcher.ProductCategoryId));
        Assert.Equal(new[] { "LEC-1", "BOL-1" }, await Skus(s.Dairy.ProductCategoryId, OfferFlyerCodes.NoDepartment));
        Assert.Equal(3, (await Skus()).Length);
        var ex = await Assert.ThrowsAsync<ValidationException>(() => Skus(s.Beef.ProductCategoryId));   // el departamento es la raíz
        Assert.Equal("La oferta no tiene productos en los departamentos escogidos.", ex.Message);
    }

    [Fact]
    public async Task Pdf_and_excel_come_out_and_bad_options_are_400_and_another_company_is_404()
    {
        await using var x = await PriceWorld.CreateAsync();
        var s = await SeedAsync(x);
        var pdf = await Flyer(x).BuildAsync(s.Offer.PublicId, new OfferFlyerQuery(), default);
        Assert.Equal(("application/pdf", "shopper-navidad-20261223.pdf"), (pdf.ContentType, pdf.FileName));
        using (var doc = PdfDocument.Open(pdf.Content))
        {
            var t = string.Join(" ", doc.GetPages().SelectMany(p => p.GetWords()).Select(w => w.Text));
            foreach (var e in new[] { "Gran especial", "Carnicería", "Dairy", "Otros", "3 x $6", "$2.00 c/u", "Límite 6, \"por cliente\"", "Nuevo", "Suiza" }) Assert.Contains(e, t);
            Assert.True(t.IndexOf("Carnicería", StringComparison.Ordinal) < t.IndexOf("Dairy", StringComparison.Ordinal));
            Assert.True(t.IndexOf("Dairy", StringComparison.Ordinal) < t.IndexOf("Otros", StringComparison.Ordinal));
        }
        var xlsx = await Flyer(x).BuildAsync(s.Offer.PublicId, new OfferFlyerQuery("xlsx"), default);
        Assert.EndsWith(".xlsx", xlsx.FileName);
        Assert.Equal((byte)'P', xlsx.Content[0]);

        Assert.True((await Assert.ThrowsAsync<ValidationException>(() => Flyer(x).BuildAsync(s.Offer.PublicId, new OfferFlyerQuery("doc"), default))).Errors!.ContainsKey("format"));
        Assert.True((await Assert.ThrowsAsync<ValidationException>(() => Flyer(x).BuildAsync(s.Offer.PublicId, new OfferFlyerQuery(Layout: "x"), default))).Errors!.ContainsKey("layout"));
        var row = await x.F.Db.Set<Offer>().AsTracking().SingleAsync(o => o.PublicId == s.Offer.PublicId);
        row.TenantId = WmsFixture.TenantId + 1;
        await x.F.Db.SaveChangesAsync();
        x.F.Db.ChangeTracker.Clear();
        await Assert.ThrowsAsync<NotFoundException>(() => Flyer(x).BuildAsync(s.Offer.PublicId, new OfferFlyerQuery(), default));
    }

    [Fact]
    public void The_endpoints_ask_for_their_permission_and_never_take_the_tenant()
    {
        foreach (var (name, perm, verb, template) in new[]
                 {
                     ("Flyer", PermissionCatalog.SalesView, "GET", "{publicId:guid}/flyer"), ("FlyerSettings", PermissionCatalog.SalesView, "GET", "flyer-settings"),
                     ("UpdateFlyerSettings", PermissionCatalog.SalesPricelist, "PUT", "flyer-settings"),
                 })
        {
            var a = typeof(OffersController).GetMethod(name)!;
            Assert.Equal(new[] { RequirePermissionAttribute.Prefix + perm }, a.GetCustomAttributes<RequirePermissionAttribute>().Select(p => p.Policy));
            var http = Assert.Single(a.GetCustomAttributes<HttpMethodAttribute>());
            Assert.Equal((verb, template), (http.HttpMethods.Single(), http.Template));
            Assert.DoesNotContain(a.GetParameters(), p => string.Equals(p.Name, "tenantId", StringComparison.OrdinalIgnoreCase));
        }
    }
}

/// <summary>2026-12-23 — la sección «Shopper (circular) de la oferta» de logistica-db-update.sql: solo agrega y, contra SQL Server REAL (base desechable), corre dos veces.</summary>
public sealed class OfferFlyerSqlTests(NotificationSqlFixture fx) : IClassFixture<NotificationSqlFixture>
{
    private static readonly (string Table, string Column, int Length)[] Columns =
    {
        ("Offer", "FinePrint", OfferFlyerCodes.MaxFinePrintLength), ("Offer", "FlyerTitle", OfferFlyerCodes.MaxTitleLength), ("OfferItem", "PriceText", OfferFlyerCodes.MaxPriceTextLength),
        ("OfferItem", "FinePrint", OfferFlyerCodes.MaxItemFinePrintLength), ("OfferItem", "Highlight", OfferFlyerCodes.MaxHighlightLength),
        ("Tenant", "OfferFinePrintDefault", OfferFlyerCodes.MaxFinePrintLength),
    };

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf("2026-12-23 — Shopper (circular) de la oferta", StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del shopper en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    [Fact]
    public void The_section_only_adds_the_free_text_columns()
    {
        var code = Regex.Replace(Section(), @"/\*.*?\*/", string.Empty, RegexOptions.Singleline);
        foreach (var (table, column, length) in Columns)
            Assert.Contains($"IF COL_LENGTH(N'dbo.{table}', N'{column}') IS NULL\n    ALTER TABLE dbo.{table} ADD {column} NVARCHAR({length}) NULL;", code);
        Assert.Equal(Columns.Length, Regex.Matches(code, "ALTER TABLE").Count);
        foreach (var no in new[] { "DROP", "DELETE", "Promo" }) Assert.DoesNotContain(no, code, StringComparison.OrdinalIgnoreCase);
    }

    [SqlServerFact]
    public async Task The_section_runs_twice_and_leaves_the_columns()
    {
        await using var c = new SqlConnection(fx.ConnectionString);
        await c.OpenAsync();
        async Task<object?> Run(string sql) { await using var cmd = c.CreateCommand(); cmd.CommandText = sql; return await cmd.ExecuteScalarAsync(); }
        // la base nace del modelo EF: se quitan las columnas para dejarla «como antes»
        foreach (var (table, column, _) in Columns) await Run($"ALTER TABLE dbo.[{table}] DROP COLUMN [{column}]");
        for (var i = 0; i < 2; i++)
            foreach (var batch in Regex.Split(Section(), @"^\s*GO\s*$", RegexOptions.Multiline).Where(b => b.Trim().Length > 0)) await Run(batch);
        foreach (var (table, column, length) in Columns)
            Assert.Equal(length * 2, Convert.ToInt32(await Run($"SELECT COL_LENGTH(N'dbo.{table}', N'{column}')")));
    }
}
