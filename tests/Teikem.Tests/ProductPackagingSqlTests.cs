using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Integrations;
using Teikem.Domain.Orders;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — Empaques del producto contra SQL Server REAL (los tres scripts de producción y el DI real, en una base propia porque quita y vuelve a crear las columnas; se omite sin
/// TEIKEM_TEST_SQLSERVER): casos E11–E14 de docs/empaques-y-venta-por-paquete-diseno.md, los CHECK y FK de la base y el catálogo del pedido.
/// </summary>
public sealed class ProductPackagingSqlTests(RealOrdersFixture fx) : IClassFixture<RealOrdersFixture>
{
    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf("2026-12-30 — Empaques del producto", StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección «Empaques del producto» en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    [Fact]
    public void The_section_only_adds_and_copies_inside_the_column_guard()
    {
        var code = Regex.Replace(Section(), @"/\*.*?\*/", string.Empty, RegexOptions.Singleline);
        foreach (var kind in new[] { "Storage", "Dispatch" })
        {
            var batch = Regex.Split(code, @"^\s*GO\s*$", RegexOptions.Multiline).Single(b => b.Contains($"IF COL_LENGTH(N'dbo.Product', N'{kind}PackUomLookupId') IS NULL"));
            Assert.Contains($"{kind}PackQty ", batch);
            Assert.Contains($"UPDATE dbo.Product SET {kind}PackUomLookupId = PackUomLookupId, {kind}PackQty = PackQty", batch);   // la copia vive en el mismo lote que crea las columnas
            Assert.Contains($"IF OBJECT_ID(N'dbo.CK_Product_{kind}Pack', N'C') IS NULL", code);
        }
        Assert.Equal(2, Regex.Matches(code, "UPDATE ").Count);
        foreach (var no in new[] { "DROP", "DELETE", "MERGE" }) Assert.DoesNotContain(no, code, StringComparison.OrdinalIgnoreCase);
    }

    private static async Task RunSectionAsync(RealWorld w)
    {
        foreach (var batch in Regex.Split(Section(), @"^\s*GO\s*$", RegexOptions.Multiline).Where(b => b.Trim().Length > 0)) await w.ExecAsync(batch);
    }

    private static Task<string> PacksAsync(RealWorld w, int productId) => w.ScalarAsync<string>($"""
        SELECT CONCAT(ISNULL(r.InternalCode, '-'), ' ', CAST(p.PackQty AS FLOAT), '|', ISNULL(s.InternalCode, '-'), ' ', CAST(p.StoragePackQty AS FLOAT), '|', ISNULL(d.InternalCode, '-'), ' ', CAST(p.DispatchPackQty AS FLOAT))
        FROM dbo.Product p LEFT JOIN dbo.LookupCode r ON r.LookupCodeId = p.PackUomLookupId LEFT JOIN dbo.LookupCode s ON s.LookupCodeId = p.StoragePackUomLookupId
        LEFT JOIN dbo.LookupCode d ON d.LookupCodeId = p.DispatchPackUomLookupId WHERE p.ProductId = {productId}
        """);

    [SqlServerFact]
    public async Task E11_E12_E13_existing_packs_are_copied_once_and_running_it_again_does_not_bring_them_back()
    {
        var w = await fx.NewWorldAsync("Empaques: actualización");
        var (with, without) = (w.Products[0], w.Products[1]);
        // la base «de antes»: sin las columnas nuevas
        await w.ExecAsync("""
            ALTER TABLE dbo.Product DROP CONSTRAINT CK_Product_StoragePack, CK_Product_DispatchPack, FK_Product_StoragePackUom, FK_Product_DispatchPackUom;
            ALTER TABLE dbo.Product DROP COLUMN StoragePackUomLookupId, StoragePackQty, DispatchPackUomLookupId, DispatchPackQty;
            """);
        await w.ExecAsync($"UPDATE dbo.Product SET PackUomLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'UnitOfMeasure' AND InternalCode = 'BOX'), PackQty = 12 WHERE ProductId = {with.Id}");
        // escrito directo en la base: la unidad sin cantidad (CK_Product_Pack lo deja pasar); no se copia y no tumba la actualización
        var broken = await w.ScalarAsync<int>($"""
            INSERT dbo.Product (TenantId, Sku, Name, BaseUomLookupId, TrackingTypeLookupId, PackUomLookupId, PackQty)
            SELECT TenantId, N'ROTO', N'Unidad sin cantidad', BaseUomLookupId, TrackingTypeLookupId, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'UnitOfMeasure' AND InternalCode = 'BOX'), NULL
            FROM dbo.Product WHERE ProductId = {with.Id};
            SELECT CAST(SCOPE_IDENTITY() AS INT);
            """);

        await RunSectionAsync(w);
        Assert.Equal("BOX 12|BOX 12|BOX 12", await PacksAsync(w, with.Id));   // E11
        Assert.Equal("- |- |- ", await PacksAsync(w, without.Id));             // E12
        Assert.Equal("BOX |- |- ", await PacksAsync(w, broken));

        // E13: vaciar Storage a propósito y volver a correr la sección
        var cleared = await w.ScopedAsync(s => s.Get<ProductService>().UpdateAsync(with.PublicId, new ProductPatchRequest(ClearStoragePack: true), default));
        Assert.Null(cleared.Product.StoragePackUomCode);
        await RunSectionAsync(w);
        await RunSectionAsync(w);
        Assert.Equal("BOX 12|- |BOX 12", await PacksAsync(w, with.Id));
        Assert.Equal("- |- |- ", await PacksAsync(w, without.Id));

        // y la base defiende cada par (ambos o ninguno, cantidad mayor que 0, unidad que existe)
        foreach (var (set, constraint) in new[]
                 {
                     ("StoragePackQty = 5", "CK_Product_StoragePack"), ("StoragePackUomLookupId = BaseUomLookupId", "CK_Product_StoragePack"),
                     ("DispatchPackQty = 0", "CK_Product_DispatchPack"), ("DispatchPackQty = NULL", "CK_Product_DispatchPack"),
                     ("StoragePackUomLookupId = -1, StoragePackQty = 5", "FK_Product_StoragePackUom"), ("DispatchPackUomLookupId = -1", "FK_Product_DispatchPackUom"),
                 })
            Assert.Contains(constraint, (await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Product SET {set} WHERE ProductId = {with.Id}"))).Message);
    }

    // ---------------------------------------------------------------- E14

    private static readonly string[] NewFields = { "sku", "name", "baseUom", "packUom", "packQty", "storagePackUom", "storagePackQty", "dispatchPackUom", "dispatchPackQty" };

    private static Task<ImportTemplateDto> TemplateAsync(RealWorld w, string name, string[] fields) => w.ScopedAsync(s => s.Get<ImportTemplateService>().CreateAsync(
        new ImportTemplateCreateRequest(name, fields.Select((field, i) => new ImportTemplateColumnDto(i + 1, field)).ToList(), null), ImportKinds.Product, default));

    private static async Task<EntityImportResultDto> ImportAsync(RealWorld w, Guid template, string csv)
    {
        var r = await w.ScopedAsync(s => s.Get<EntityImportService>().ImportAsync(ImportKinds.Product, template, Encoding.UTF8.GetBytes(csv), "p.csv", commit: true, default));
        Assert.All(r.Rows, row => Assert.True(row.Errors.Count == 0, $"{row.Key}: {string.Join("; ", row.Errors.Select(e => e.Key + " " + e.Value))}"));
        return r;
    }

    /// <summary>El archivo que saca la salida de productos con las columnas de la plantilla nueva.</summary>
    private static Task<string> ExportAsync(RealWorld w) => w.ScopedAsync(async s =>
    {
        var rows = await new ProductExportRows(s.Db).BuildAsync(await new ProductExportRows(s.Db).AllIdsAsync(default), default);
        var mine = rows.Where(r => ((string)r["sku"]!).StartsWith("EMP-", StringComparison.Ordinal)).ToList();
        return OutputRules.RenderRows(new OutputConfig([], "EVENT", "CSV", ",", null, null, null), NewFields.Select(x => new OutputColumn(x, x)).ToList(), mine, "products", "product");
    });

    private static async Task<string> AllAsync(RealWorld w)
    {
        var lines = new List<string>();
        foreach (var sku in new[] { "EMP-1", "EMP-2", "EMP-3", "EMP-4" })
            lines.Add(sku + " " + await PacksAsync(w, await w.ScalarAsync<int>($"SELECT ProductId FROM dbo.Product WHERE TenantId = {w.TenantId} AND Sku = N'{sku}'")));
        return string.Join("\n", lines);
    }

    [SqlServerFact]
    public async Task E14_old_and_new_templates_import_and_the_export_goes_back_in_with_the_same_values()
    {
        var a = await fx.NewWorldAsync("Empaques: importar");
        var old = await TemplateAsync(a, "Vieja", new[] { "sku", "name", "packUom", "packQty" });
        var full = await TemplateAsync(a, "Nueva", NewFields);
        await ImportAsync(a, old.PublicId, "sku,name,u,q\nEMP-1,Uno,BOX,12\n");
        await ImportAsync(a, full.PublicId, "h1,h2,h3,h4,h5,h6,h7,h8,h9\nEMP-2,Dos,UN,BOX,12,,,,\nEMP-3,Tres,UN,PALLET,480,BOX,12.5,PACK,6\nEMP-4,Cuatro,UN,,,,,,\n");
        const string expected = "EMP-1 BOX 12|BOX 12|BOX 12\nEMP-2 BOX 12|- |- \nEMP-3 PALLET 480|BOX 12.5|PACK 6\nEMP-4 - |- |- ";
        Assert.Equal(expected, await AllAsync(a));

        // vuelve a entrar en la misma compañía (actualiza) y en otra (crea): los mismos valores, y se exporta idéntico
        var file = await ExportAsync(a);
        Assert.Equal((0, 4), (await ImportAsync(a, full.PublicId, file)) is var again ? (again.Created, again.Updated) : default);
        Assert.Equal(expected, await AllAsync(a));
        var b = await fx.NewWorldAsync("Empaques: otra compañía");
        var fullB = await TemplateAsync(b, "Nueva", NewFields);
        Assert.Equal(4, (await ImportAsync(b, fullB.PublicId, file)).Created);
        Assert.Equal(expected, await AllAsync(b));
        Assert.Equal(file, await ExportAsync(b));
    }

    [SqlServerFact]
    public async Task The_order_catalog_gives_the_sale_rule_or_the_dispatch_pack()
    {
        var w = await fx.NewWorldAsync("Empaques: catálogo");
        await w.ScopedAsync(s => s.Get<ProductService>().UpdateAsync(w.Products[0].PublicId, new ProductPatchRequest(PackUom: "PACK", PackQty: 12m, SellByPack: true, SalePackQty: 6m, DispatchPackUom: "PALLET", DispatchPackQty: 480m), default));
        await w.ScopedAsync(s => s.Get<ProductService>().UpdateAsync(w.Products[1].PublicId, new ProductPatchRequest(PackUom: "BOX", PackQty: 24m, DispatchPackUom: "BOX", DispatchPackQty: 8m), default));
        var items = (await w.ScopedAsync(s => s.Get<SalesCatalogService>().CatalogAsync(w.ClientPublicId, default))).Brands.SelectMany(b => b.Products).ToDictionary(i => i.ProductPublicId);
        Assert.Equal((6m, true), (items[w.Products[0].PublicId].PackQty, items[w.Products[0].PublicId].SellByPack));
        Assert.Equal((8m, false), (items[w.Products[1].PublicId].PackQty, items[w.Products[1].PublicId].SellByPack));
    }
}
