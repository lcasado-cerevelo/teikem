using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Constants;
using Teikem.Domain.Integrations;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — parte 2 de docs/empaques-y-venta-por-paquete-diseno.md contra SQL Server REAL (los tres scripts de producción y el DI real, en una base propia porque quita y
/// vuelve a crear las columnas; se omite sin TEIKEM_TEST_SQLSERVER): el paso de los datos (V8, P7), la regla de paquete de cada precio en el alta, la modificación, lo por
/// confirmar, la vista previa y el catálogo (V1–V11), el «precio propio» del cliente y de la cadena (P1–P8), el aviso de la oferta (P10) y el empaque que llevan las líneas de
/// almacén y el documento de despacho. La resolución pura está en SalePackPricingRulesTests y el pedido sin conexión en Lote266SalesOfflineSqlTests.
/// </summary>
public sealed class SalePackPricingSqlTests(RealOrdersFixture fx) : IClassFixture<RealOrdersFixture>
{
    private static readonly string Msg6 = SalesPackRules.NotMultiple("MED-1", 6m);

    // ---------------------------------------------------------------- ayudantes

    private static Task<DateOnly> TodayAsync(RealWorld w) => w.ScopedAsync(s => Task.FromResult(s.Get<ITenantClock>().Today));

    /// <summary>Una lista general publicada con sus renglones (producto, precio, paquete).</summary>
    private static Task<PriceListDto> GeneralAsync(RealWorld w, params (int Product, decimal Price, decimal? Pack)[] items) => w.ScopedAsync(async s =>
    {
        var lists = s.Get<PriceListService>();
        var l = await lists.CreateAsync(new PriceListRequest("General", s.Get<ITenantClock>().Today, AppliesToAll: true), default);
        await lists.UpsertItemsAsync(l.PublicId, new PriceListItemsRequest(items.Select(i => new PriceListItemRequest(w.Products[i.Product].PublicId, i.Price, i.Pack is null ? null : true, i.Pack)).ToList()), default);
        return await lists.PublishAsync(l.PublicId, default);
    });

    private static Task<SpecialPricesDto> SpecialAsync(RealWorld w, int product, decimal price, decimal? pack = null, Guid? chain = null) => w.ScopedAsync(s =>
    {
        var req = new SpecialPriceRequest(w.Products[product].PublicId, price, s.Get<ITenantClock>().Today, SellByPack: pack is null ? null : true, SalePackQty: pack);
        return chain is Guid c ? s.Get<PriceListService>().AddChainSpecialPriceAsync(c, req, default) : s.Get<PriceListService>().AddClientSpecialPriceAsync(w.ClientPublicId, req, default);
    });

    private static Task<OfferDto> OfferAsync(RealWorld w, params (int Product, decimal Price)[] items) => w.ScopedAsync(async s =>
    {
        var offers = s.Get<OfferService>();
        var o = await offers.CreateAsync(new OfferRequest("Oferta", s.Get<ITenantClock>().Today, AppliesToAll: true), default);
        await offers.UpsertItemsAsync(o.PublicId, new OfferItemsRequest(items.Select(i => new OfferItemRequest(w.Products[i.Product].PublicId, i.Price)).ToList()), default);
        return await offers.PublishAsync(o.PublicId, default);
    });

    private static Task<ClientDetailDto> ClientPolicyAsync(RealWorld w, string? policy)
        => w.ScopedAsync(s => s.Get<ClientService>().UpdateProfileAsync(w.ClientPublicId, new ClientProfileUpdateRequest(null, null, null, null, null, null, false, null) { PricePolicy = policy }, default));

    /// <summary>Una cadena con el cliente del mundo adentro.</summary>
    private static Task<ClientChainDetailDto> ChainAsync(RealWorld w, string? policy = null) => w.ScopedAsync(async s =>
    {
        var chains = s.Get<ClientChainService>();
        var c = await chains.CreateAsync(new ClientChainRequest("Cadena Norte", null, PricePolicy: policy), default);
        await chains.SetClientChainAsync(w.ClientPublicId, new ClientChainSetRequest(c.PublicId), default);
        return c;
    });

    private static async Task<SalesCatalogItemDto> CatalogAsync(RealWorld w, int product = 0, Guid? client = null)
        => (await w.ScopedAsync(s => s.Get<SalesCatalogService>().CatalogAsync(client ?? w.ClientPublicId, default))).Brands.SelectMany(b => b.Products).Single(i => i.ProductPublicId == w.Products[product].PublicId);

    private static async Task<string> RejectedAsync(RealWorld w, int product, decimal qty)
        => Assert.Single((await Assert.ThrowsAsync<ValidationException>(() => w.DraftAsync(product, qty))).Errors!["lines[0].quantity"]);

    private static Task<ProductDetailDto> ProductAsync(RealWorld w, int product, ProductPatchRequest patch)
        => w.ScopedAsync(s => s.Get<ProductService>().UpdateAsync(w.Products[product].PublicId, patch, default));

    // ---------------------------------------------------------------- V8 y P7: el paso de los datos

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf("2026-12-30 — Venta por paquete en los precios", StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección «Venta por paquete en los precios» en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    /// <summary>La sección del 2026-12-15, que crea CK_Product_SellByPack con la regla vieja si no lo encuentra: al volver a correr el archivo entero pasa ANTES que la nueva.</summary>
    private static string OldSection()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf("2026-12-15 — Venta por paquete (requerimiento 6", StringComparison.Ordinal);
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static async Task RunAsync(RealWorld w, string section)
    {
        foreach (var batch in Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Where(b => b.Trim().Length > 0)) await w.ExecAsync(batch);
    }

    private static Task<string> RulesAsync(RealWorld w) => w.ScalarAsync<string>($"""
        SELECT CONCAT((SELECT STRING_AGG(CONCAT(Sku, '=', SellByPack, '/', CAST(SalePackQty AS FLOAT)), ' ') WITHIN GROUP (ORDER BY Sku) FROM dbo.Product WHERE TenantId = {w.TenantId}), ' | ',
            (SELECT STRING_AGG(CONCAT(p.Sku, '=', i.SellByPack, '/', CAST(i.SalePackQty AS FLOAT)), ' ') WITHIN GROUP (ORDER BY p.Sku) FROM dbo.PriceListItem i JOIN dbo.Product p ON p.ProductId = i.ProductId WHERE i.TenantId = {w.TenantId}))
        """);

    [SqlServerFact]
    public async Task V8_P7_the_section_keeps_today_multiples_once_and_every_client_and_chain_in_lowest_price()
    {
        var w = await fx.NewWorldAsync("Paquete en precios: actualización", products: 3);
        await GeneralAsync(w, (0, 9m, null), (1, 18m, null));   // MED-1 (se vende por paquete) y MED-2 (suelto) en la lista general; MED-3 en ninguna
        await ChainAsync(w);
        // la base «de antes»: sin las columnas nuevas y con el CHECK viejo (atado al empaque)
        // (la base la comparten las pruebas de esta clase: se limpian las reglas que otras dejaron sin empaque, que antes no podían existir)
        await w.ExecAsync("""
            UPDATE dbo.Product SET SellByPack = 0, SalePackQty = NULL;
            ALTER TABLE dbo.Product DROP CONSTRAINT CK_Product_SellByPack;
            ALTER TABLE dbo.Product DROP COLUMN SalePackQty;
            ALTER TABLE dbo.PriceListItem DROP CONSTRAINT CK_PriceListItem_SalePack, DF_PriceListItem_SellByPack;
            ALTER TABLE dbo.PriceListItem DROP COLUMN SellByPack, SalePackQty;
            ALTER TABLE dbo.Client DROP CONSTRAINT CK_Client_PricePolicy, DF_Client_PricePolicy;
            ALTER TABLE dbo.Client DROP COLUMN PricePolicy;
            ALTER TABLE dbo.ClientChain DROP CONSTRAINT CK_ClientChain_PricePolicy, DF_ClientChain_PricePolicy;
            ALTER TABLE dbo.ClientChain DROP COLUMN PricePolicy;
            """);
        await RunAsync(w, OldSection());
        await w.ExecAsync($"""
            UPDATE dbo.Product SET SellByPack = 1, PackQty = 12, PackUomLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'UnitOfMeasure' AND InternalCode = 'BOX')
            WHERE ProductId IN ({w.Products[0].Id}, {w.Products[2].Id})
            """);

        await RunAsync(w, Section());
        const string migrated = "MED-1=1/12 MED-2=0/ MED-3=1/12 | MED-1=1/12 MED-2=0/";
        Assert.Equal(migrated, await RulesAsync(w));
        Assert.Equal(0, await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.Client WHERE PricePolicy <> 'LOWEST') + (SELECT COUNT(*) FROM dbo.ClientChain WHERE PricePolicy <> 'LOWEST')"));
        // se siguen pidiendo en los mismos múltiplos, salga el precio de la lista (MED-1) o de la ficha (MED-3)
        foreach (var product in new[] { 0, 2 })
        {
            Assert.Equal(SalesPackRules.NotMultiple(w.Products[product].Sku, 12m), await RejectedAsync(w, product, 6m));
            Assert.Equal(24m, (await w.DraftAsync(product, 24m)).Lines[0].QtyOrdered);
        }

        // lo que alguien cambie después no se pisa al volver a correr el archivo (la sección vieja, que ya no puede reponer su CHECK, y la nueva dos veces)
        await ProductAsync(w, 0, new ProductPatchRequest(SellByPack: false, ClearPack: true));
        await ProductAsync(w, 2, new ProductPatchRequest(SalePackQty: 6m, ClearPack: true));   // por paquete y sin empaque: con el CHECK viejo no se podría
        await ClientPolicyAsync(w, "OWN");
        foreach (var _ in new[] { 1, 2 }) { await RunAsync(w, OldSection()); await RunAsync(w, Section()); }
        Assert.Equal("MED-1=0/ MED-2=0/ MED-3=1/6 | MED-1=1/12 MED-2=0/", await RulesAsync(w));
        Assert.Equal("OWN", await w.ScalarAsync<string>($"SELECT PricePolicy FROM dbo.Client WHERE ClientId = {w.ClientId}"));

        // la base defiende cada regla
        foreach (var (sql, constraint) in new[]
                 {
                     ($"UPDATE dbo.PriceListItem SET SellByPack = 1 WHERE TenantId = {w.TenantId} AND SellByPack = 0", "CK_PriceListItem_SalePack"),
                     ($"UPDATE dbo.PriceListItem SET SalePackQty = 0 WHERE TenantId = {w.TenantId} AND SellByPack = 1", "CK_PriceListItem_SalePack"),
                     ($"UPDATE dbo.Product SET SalePackQty = NULL WHERE ProductId = {w.Products[2].Id}", "CK_Product_SellByPack"),
                     ($"UPDATE dbo.Client SET PricePolicy = 'X' WHERE ClientId = {w.ClientId}", "CK_Client_PricePolicy"),
                     ($"UPDATE dbo.ClientChain SET PricePolicy = 'X' WHERE TenantId = {w.TenantId}", "CK_ClientChain_PricePolicy"),
                 })
            Assert.Contains(constraint, (await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync(sql))).Message);
    }

    // ---------------------------------------------------------------- V1–V6b en el alta y el catálogo

    [SqlServerFact]
    public async Task V1_to_V4_the_general_list_rule_applies_whatever_the_packs_of_the_product_are()
    {
        var w = await fx.NewWorldAsync("Paquete en precios: general");
        await GeneralAsync(w, (0, 9m, 6m));   // MED-1 no tiene ningún empaque (V3)
        foreach (var qty in new[] { 6m, 12m, 18m }) Assert.Equal((qty, 9m), (await w.DraftAsync(0, qty)).Lines[0] is var l ? (l.QtyOrdered, l.UnitPrice) : default);   // V1
        foreach (var qty in new[] { 2m, 7m }) Assert.Equal(Msg6, await RejectedAsync(w, 0, qty));   // V2
        var item = await CatalogAsync(w);
        Assert.Equal((9m, "GENERAL_LIST", true, 6m, 6m), (item.Price, item.PriceSource, item.SellByPack, item.PackQty, item.SalePackQty));

        // V4: con un empaque de despacho de 480, la regla sigue en 6; y en un producto sin regla, packQty es solo la ayuda de captura
        await ProductAsync(w, 0, new ProductPatchRequest(DispatchPackUom: "PALLET", DispatchPackQty: 480m));
        await ProductAsync(w, 1, new ProductPatchRequest(DispatchPackUom: "PALLET", DispatchPackQty: 480m));
        Assert.Equal(6m, (await CatalogAsync(w)).PackQty);
        Assert.Equal(Msg6, await RejectedAsync(w, 0, 7m));
        item = await CatalogAsync(w, 1);
        Assert.Equal((false, 480m, null), (item.SellByPack, item.PackQty, item.SalePackQty));
        Assert.Equal(7m, (await w.DraftAsync(1, 7m)).Lines[0].QtyOrdered);

        // un precio escrito a mano (sales.price) no cambia la regla: vale la del precio que se habría cobrado
        var ex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId,
            ConsigneePublicId: w.ConsigneePublicId, Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 7m, 3m) }, DeliveryMode: SalesDeliveryModes.Delivery), default)));
        Assert.Equal(Msg6, Assert.Single(ex.Errors!["lines[0].quantity"]));
    }

    [SqlServerFact]
    public async Task V5_V5b_V6_V6b_the_rule_comes_from_where_the_price_comes_from()
    {
        var w = await fx.NewWorldAsync("Paquete en precios: origen", products: 4);
        var chain = await ChainAsync(w);
        await GeneralAsync(w, (0, 1.80m, 6m), (1, 1.80m, 6m), (2, 1.80m, null));
        await SpecialAsync(w, 0, 2m);                               // V5: la del cliente, más cara y sin regla
        await SpecialAsync(w, 1, 1.70m);                            // V5b: más barata y sin regla
        await SpecialAsync(w, 2, 1.50m, 4m, chain.PublicId);        // V6b: la de la cadena, con la suya
        await ProductAsync(w, 3, new ProductPatchRequest(SellByPack: true, SalePackQty: 6m));   // V6: en ninguna lista

        async Task<(decimal?, string, decimal?)> Of(int product) => await CatalogAsync(w, product) is var i ? (i.Price, i.PriceSource, i.SalePackQty) : default;
        Assert.Equal((1.80m, "GENERAL_LIST", 6m), await Of(0));
        Assert.Equal((1.70m, "CLIENT_LIST", null), await Of(1));
        Assert.Equal((1.50m, "CHAIN_LIST", 4m), await Of(2));
        Assert.Equal((40m, "PRODUCT", 6m), await Of(3));
        Assert.Equal(Msg6, await RejectedAsync(w, 0, 7m));
        Assert.Equal(7m, (await w.DraftAsync(1, 7m)).Lines[0].QtyOrdered);
        Assert.Equal(SalesPackRules.NotMultiple("MED-3", 4m), await RejectedAsync(w, 2, 6m));
        Assert.Equal(SalesPackRules.NotMultiple("MED-4", 6m), await RejectedAsync(w, 3, 7m));

        // la respuesta del borrador dice la regla de cada precio
        var price = Assert.Single((await w.DraftAsync(2, 8m)).LinePrices!);
        Assert.Equal(("CHAIN_LIST", true, 4m), (price.PriceSource, price.SellByPack, price.SalePackQty));
    }

    // ---------------------------------------------------------------- V7: las listas, los precios especiales y el producto

    [SqlServerFact]
    public async Task V7_the_box_needs_its_quantity_in_lists_and_special_prices_and_what_does_not_come_is_kept()
    {
        var w = await fx.NewWorldAsync("Paquete en precios: validación");
        var list = await GeneralAsync(w, (0, 9m, 6m));
        var item = Assert.Single(list.Items);
        Assert.Equal((true, 6m), (item.SellByPack, item.SalePackQty));

        Task<PriceListDto> Upsert(PriceListItemRequest r) => w.ScopedAsync(s => s.Get<PriceListService>().UpsertItemsAsync(list.PublicId, new PriceListItemsRequest(new[] { r }), default));
        Task<PriceListDto> Patch(PriceListItemPriceRequest r) => w.ScopedAsync(s => s.Get<PriceListService>().SetItemPriceAsync(list.PublicId, item.Id, r, default));
        async Task Bad(Func<Task> call, string field, string message) => Assert.Equal(message, Assert.Single((await Assert.ThrowsAsync<ValidationException>(call)).Errors![field]));

        var med2 = w.Products[1].PublicId;
        await Bad(() => Upsert(new(med2, 5m, true)), "items[0].salePackQty", "Indique cuántas unidades trae el paquete de venta.");
        foreach (var qty in new[] { 0m, -1m, 1.2345m })
            await Bad(() => Upsert(new(med2, 5m, true, qty)), "items[0].salePackQty", "Las unidades del paquete de venta deben ser un número mayor que 0 (hasta 3 decimales).");
        await Bad(() => Upsert(new(med2, 5m, null, 6m)), "items[0].sellByPack", "Marque «Se vende solo por paquete» para indicar las unidades del paquete de venta.");
        await Bad(() => Patch(new(null, null, 0m)), "salePackQty", SalesPackRules.SalePackQtyInvalid);
        await Bad(() => Patch(new()), "price", PriceListRules.ItemPriceRequired);
        Assert.Equal(1, await w.CountAsync("PriceListItem"));   // nada se escribió

        (decimal, bool, decimal?) Row(PriceListDto l, Guid? product = null) => l.Items.Single(i => i.ProductPublicId == (product ?? w.Products[0].PublicId)) is var i ? (i.Price, i.SellByPack, i.SalePackQty) : default;
        Assert.Equal((8m, true, 6m), Row(await Patch(new(8m))));                            // solo el precio
        Assert.Equal((8m, true, 12m), Row(await Patch(new(null, null, 12m))));              // solo la cantidad
        Assert.Equal((7m, true, 12m), Row(await Upsert(new(w.Products[0].PublicId, 7m))));  // el alta masiva de uno que ya estaba
        Assert.Equal((7m, false, null), Row(await Patch(new(null, false))));                // apagarla borra la cantidad
        Assert.Equal((5m, false, null), Row(await Upsert(new(med2, 5m)), med2));            // uno nuevo sin decir nada: suelto

        // precio especial: alta, cambio y pasar a otras fechas conservando la regla
        var row = Assert.Single((await SpecialAsync(w, 0, 6m, 4m)).Rows);
        Assert.Equal((true, 4m), (row.SellByPack, row.SalePackQty));
        var today = await TodayAsync(w);
        Task<SpecialPricesDto> Edit(int id, SpecialPricePatchRequest r) => w.ScopedAsync(s => s.Get<PriceListService>().UpdateClientSpecialPriceAsync(w.ClientPublicId, id, r, default));
        await Bad(() => Edit(row.ItemId, new(SalePackQty: -1m)), "salePackQty", SalesPackRules.SalePackQtyInvalid);
        row = Assert.Single((await Edit(row.ItemId, new(ValidTo: today.AddDays(20)))).Rows);
        Assert.Equal((6m, true, 4m), (row.Price, row.SellByPack, row.SalePackQty));
        row = Assert.Single((await Edit(row.ItemId, new(ValidTo: today.AddDays(30), SalePackQty: 8m))).Rows);
        Assert.Equal(8m, row.SalePackQty);
        row = Assert.Single((await Edit(row.ItemId, new(SellByPack: false))).Rows);
        Assert.Equal((false, null), (row.SellByPack, row.SalePackQty));
    }

    // ---------------------------------------------------------------- V9 y V11: modificar

    [SqlServerFact]
    public async Task V9_V11_a_modification_checks_the_line_it_changes_with_the_rule_of_today_and_leaves_the_others_alone()
    {
        var w = await fx.NewWorldAsync("Paquete en precios: modificar");
        var order = await w.OrderAsync((0, 7m), (1, 2m));   // la orden nace antes de la regla
        await GeneralAsync(w, (0, 9m, 6m));
        var (line0, line1) = (order.Lines[0].Id, order.Lines[1].Id);

        // V11: tocar la otra línea no revisa la de 7
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line1, 3m)));
        // V9: cambiarla, sí (vista previa, registrar y la ruta vieja de modificar línea)
        var preview = await w.ScopedAsync(s => s.Get<SalesOrderChangeService>().PreviewAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line0, 8m)), default));
        Assert.Contains(Msg6, preview.Blockers);
        var ex = await Assert.ThrowsAsync<ValidationException>(() => w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line0, 8m))));
        Assert.Equal(Msg6, Assert.Single(ex.Errors!["quantity"]));
        ex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().ModifyLineAsync(order.PublicId, line0, new SalesOrderLineModifyRequest(8m), default)));
        Assert.Equal(Msg6, Assert.Single(ex.Errors!["quantity"]));
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line0, 12m)));
        var after = await w.GetAsync(order.PublicId);
        Assert.Equal((12m, 3m), (after.Lines[0].QtyOrdered, after.Lines[1].QtyOrdered));

        // «Mis pedidos»: el paquete de cada línea sale del mismo sitio
        var own = await w.ScopedAsync(s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default));
        Assert.Equal(new decimal?[] { 6m, null }, own.Lines.Select(l => l.PackQty).ToArray());
    }

    // ---------------------------------------------------------------- V10 y las líneas de almacén

    [SqlServerFact]
    public async Task V10_an_exit_notice_is_not_checked_and_warehouse_lines_carry_the_pack_that_belongs_to_each_one()
    {
        var w = await fx.NewWorldAsync("Paquete en precios: almacén");
        const string label = "SELECT JSON_VALUE(LabelJson, '$.es') FROM dbo.LookupCode WHERE Entity = 'UnitOfMeasure' AND TenantId IS NULL AND InternalCode = ";
        var (box, pack, pallet) = (await w.ScalarAsync<string>(label + "'BOX'"), await w.ScalarAsync<string>(label + "'PACK'"), await w.ScalarAsync<string>(label + "'PALLET'"));
        var patch = new ProductPatchRequest(SellByPack: true, SalePackQty: 6m, PackUom: "PALLET", PackQty: 48m, StoragePackUom: "BOX", StoragePackQty: 12m, DispatchPackUom: "PACK", DispatchPackQty: 4m);
        await ProductAsync(w, 0, patch);

        // el aviso de salida es del producto del cliente: con regla de venta de 6 salen 5
        await ProductAsync(w, 1, patch with { OwnerClientPublicId = w.ClientPublicId });
        var notice = await w.ScopedAsync(s => s.Get<ExitNoticeService>().CreateAsync(new ExitNoticeRequest(w.WarehousePublicId, w.ClientPublicId,
            Lines: new[] { new ExitNoticeLineRequest(w.Products[1].PublicId, 5m) }), default));
        Assert.Equal((5m, 5m, pack, 4m), Assert.Single(notice.Lines) is var n ? (n.QtyOrdered, n.QtyReserved, n.DispatchPackUomName, n.DispatchPackQty) : default);

        // la orden de venta: el documento por recolectar, la recolección, la maestra y el documento de despacho
        var (a, b) = (await w.OrderAsync((0, 18m)), await w.OrderAsync((0, 6m)));
        var docs = await w.ScopedAsync(s => s.Get<PickBatchDocumentService>().ListAsync(new PickDocumentQuery(), default));
        Assert.All(docs.Items.SelectMany(d => d.Lines!), l => Assert.Equal((pack, 4m), (l.DispatchPackUomName, l.DispatchPackQty)));
        Assert.Equal(3, docs.Items.SelectMany(d => d.Lines!).Count());
        var printed = Assert.Single(await w.ScopedAsync(s => s.Get<SalesDispatchService>().PrintAsync(new SalesDispatchDocumentsRequest(new[] { a.PublicId }), default)));
        Assert.Equal((w.Products[0].PublicId, 18m, pack, 4m), Assert.Single(printed.Lines) is var d ? (d.ProductPublicId!.Value, d.Quantity, d.DispatchPackUomName, d.DispatchPackQty) : default);
        var batchA = await w.DispatchAsync(a.PublicId, a.Lines[0].Id, 12m);
        var batch = await w.ScopedAsync(s => s.Get<PickBatchService>().GetAsync(batchA.PickBatchPublicId, default));
        Assert.Equal((pack, 4m), Assert.Single(batch.Lines) is var bl ? (bl.DispatchPackUomName, bl.DispatchPackQty) : default);
        var group = await w.ScopedAsync(s => s.Get<PickGroupService>().CreateAsync(new PickGroupCreateRequest(new[] { a, b }.Select(o => new PickGroupDocumentRequest(PickGroupRules.KindSalesOrder, o.PublicId)).ToList()), default));
        Assert.Equal(2, group.Movements.Count);
        Assert.All(group.Movements, m => Assert.Equal((pack, 4m), (m.DispatchPackUomName, m.DispatchPackQty)));

        await w.ExecAsync($"""
            INSERT dbo.WarehouseZone (WarehouseId, Code, Name, ZoneTypeLookupId, IsActive)
            SELECT {w.WarehouseId}, N'REC', N'Recepción', LookupCodeId, 1 FROM dbo.LookupCode WHERE Entity = N'{LookupDomains.ZoneType}' AND InternalCode = N'{ZoneTypes.Staging}';
            INSERT dbo.WarehouseBin (WarehouseZoneId, WarehouseId, Code, IsActive) VALUES (SCOPE_IDENTITY(), {w.WarehouseId}, N'REC-01', 1);
            """);
        // recibo: el de recibo; conteo: el de almacenaje
        var receipt = await w.ScopedAsync(s => s.Get<ReceiptService>().CreateAsync(new ReceiptCreateRequest(w.WarehousePublicId, ReceiptTypes.Blind,
            Lines: new[] { new ReceiptLineRequest(w.Products[0].PublicId, 48m, TargetBinId: w.BinId) }), default));
        Assert.Equal((pallet, 48m), Assert.Single(receipt.Lines) is var rl ? (rl.PackUomName, rl.PackQty) : default);
        var count = await w.ScopedAsync(s => s.Get<CycleCountService>().CreateAsync(new CycleCountCreateRequest(w.WarehousePublicId, ProductPublicIds: new[] { w.Products[0].PublicId }), default));
        Assert.Equal((box, 12m), Assert.Single(count.Lines) is var cl ? (cl.StoragePackUomName, cl.StoragePackQty) : default);
    }

    // ---------------------------------------------------------------- P1–P8: precio más bajo o precio propio

    [SqlServerFact]
    public async Task P1_to_P8_the_client_and_chain_policies_decide_the_price_of_the_order_and_of_the_catalog()
    {
        var w = await fx.NewWorldAsync("Precio propio", products: 3);
        var chain = await ChainAsync(w);
        await GeneralAsync(w, (0, 1.80m, null), (1, 1.80m, null), (2, 1.80m, null));
        await SpecialAsync(w, 0, 2m, 6m);                          // MED-1 en la lista del cliente…
        await SpecialAsync(w, 0, 2.50m, null, chain.PublicId);     // …y en la de la cadena
        await SpecialAsync(w, 2, 2.20m, 12m, chain.PublicId);      // MED-3 solo en la de la cadena
        await OfferAsync(w, (0, 1.60m), (1, 1.60m), (2, 1.60m));

        async Task Expect(int product, decimal price, string source, decimal? pack)
        {
            var i = await CatalogAsync(w, product);
            Assert.Equal((price, source, pack), (i.Price!.Value, i.PriceSource, i.SalePackQty));
            Assert.Equal(source == "OFFER", i.IsPromotion);   // a quien paga su precio propio no se le anuncia la oferta
            var line = (await w.DraftAsync(product, 12m)).Lines[0];   // P8: el pedido, el mismo precio y el mismo origen
            Assert.Equal((price, source), (line.UnitPrice, await w.ScalarAsync<string>($"SELECT PriceSource FROM dbo.SalesOrderLine WHERE SalesOrderLineId = {line.Id}")));
        }

        await Expect(0, 1.60m, "OFFER", null);   // P1
        Assert.Equal("LOWEST", (await w.ScopedAsync(s => s.Get<ClientService>().GetAsync(w.ClientPublicId, default))).PricePolicy);

        Assert.Equal("OWN", (await ClientPolicyAsync(w, "own")).PricePolicy);
        await Expect(0, 2m, "CLIENT_LIST", 6m);  // P2
        Assert.Equal(Msg6, await RejectedAsync(w, 0, 7m));
        await Expect(1, 1.60m, "OFFER", null);   // P3
        await Expect(2, 1.60m, "OFFER", null);   // la cadena sigue en el más bajo
        // «se cobra hoy» de la ficha del cliente, y su aviso
        var sheet = await w.ScopedAsync(s => s.Get<PriceListService>().GetClientSpecialPricesAsync(w.ClientPublicId, false, default));
        Assert.Equal((2m, "CLIENT_LIST"), Assert.Single(sheet.Rows) is var row ? (row.ChargedPrice!.Value, row.ChargedSource) : default);
        Assert.Equal((PriceNoticeCodes.OwnAboveGeneral, "Precio propio más caro que la lista general: MED-1 a $2.00 y en la lista general a $1.80. Se cobra el precio propio, como dice la ficha."),
            Assert.Single(sheet.Warnings) is var warn ? (warn.Code, warn.Message) : default);

        // P5: los dos en precio propio; P4: solo la cadena
        var edited = await w.ScopedAsync(s => s.Get<ClientChainService>().UpdateAsync(chain.PublicId, new ClientChainRequest(null, null, PricePolicy: "OWN"), default));
        Assert.Equal("OWN", edited.PricePolicy);
        await Expect(0, 2m, "CLIENT_LIST", 6m);
        await Expect(2, 2.20m, "CHAIN_LIST", 12m);
        await ClientPolicyAsync(w, "LOWEST");
        await Expect(0, 2.50m, "CHAIN_LIST", null);
        await Expect(2, 2.20m, "CHAIN_LIST", 12m);

        // P6: la lista propia devuelta a borrador no cuenta
        await ClientPolicyAsync(w, "OWN");
        await w.ScopedAsync(s => s.Get<ClientChainService>().UpdateAsync(chain.PublicId, new ClientChainRequest(null, null, PricePolicy: "LOWEST"), default));
        await w.ScopedAsync(s => s.Get<PriceListService>().UnpublishAsync(sheet.Rows[0].PriceListPublicId, default));
        await Expect(0, 1.60m, "OFFER", null);

        // valores que no son
        var ex = await Assert.ThrowsAsync<ValidationException>(() => ClientPolicyAsync(w, "CHEAP"));
        Assert.Equal(PricePolicyCodes.ClientInvalid, Assert.Single(ex.Errors!["pricePolicy"]));
        ex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<ClientChainService>().UpdateAsync(chain.PublicId, new ClientChainRequest(null, null, PricePolicy: ""), default)));
        Assert.Equal(PricePolicyCodes.ChainInvalid, Assert.Single(ex.Errors!["pricePolicy"]));
    }

    [SqlServerFact]
    public async Task P10_the_offer_says_who_pays_its_own_price_instead()
    {
        var w = await fx.NewWorldAsync("Precio propio: aviso de la oferta", products: 2);
        var chain = await ChainAsync(w, "OWN");
        await SpecialAsync(w, 0, 2m);
        await SpecialAsync(w, 0, 2.50m, null, chain.PublicId);
        await ClientPolicyAsync(w, "OWN");
        var offer = await OfferAsync(w, (0, 1.60m), (1, 1.60m));
        var warning = Assert.Single(offer.Warnings);
        Assert.Equal((PriceNoticeCodes.OwnPricePolicy, "La oferta no aplica en MED-1 a: Cadena Norte, Farmacia Uno. Se les cobra su precio propio (el de su lista), como dice su ficha."), (warning.Code, warning.Message));
        Assert.Equal(new[] { ("CHAIN", chain.PublicId, "Cadena Norte", 2.50m), ("CLIENT", w.ClientPublicId, "Farmacia Uno", 2m) },
            warning.OwnPriceOwners!.Select(o => (o.OwnerKind, o.OwnerPublicId, o.OwnerName, o.Price)).ToArray());

        // el cliente en «precio más bajo» sale del aviso; una oferta que no los alcanza no avisa
        await ClientPolicyAsync(w, "LOWEST");
        Task<OfferDto> Get() => w.ScopedAsync(s => s.Get<OfferService>().GetAsync(offer.PublicId, default));
        Assert.Equal("Cadena Norte", Assert.Single(Assert.Single((await Get()).Warnings).OwnPriceOwners!).OwnerName);
        await w.ScopedAsync(async s =>
        {
            await s.Get<OfferService>().UnpublishAsync(offer.PublicId, default);
            await s.Get<OfferService>().UpdateAsync(offer.PublicId, new OfferRequest(AudienceMode: "EXCLUDE"), default);
            return await s.Get<OfferService>().AddChainsAsync(offer.PublicId, new OfferChainsRequest(new[] { chain.PublicId }), default);
        });
        Assert.Empty((await Get()).Warnings);
    }

    // ---------------------------------------------------------------- importar y exportar productos

    [SqlServerFact]
    public async Task The_product_import_and_export_carry_the_sale_pack_and_the_old_template_uses_the_receiving_pack()
    {
        var w = await fx.NewWorldAsync("Paquete en precios: importar", products: 1);
        Task<ImportTemplateDto> Template(string name, params string[] fields) => w.ScopedAsync(s => s.Get<ImportTemplateService>().CreateAsync(
            new ImportTemplateCreateRequest(name, fields.Select((f, i) => new ImportTemplateColumnDto(i + 1, f)).ToList(), null), ImportKinds.Product, default));
        Task<EntityImportResultDto> Import(Guid template, string csv, bool commit = true)
            => w.ScopedAsync(s => s.Get<EntityImportService>().ImportAsync(ImportKinds.Product, template, Encoding.UTF8.GetBytes(csv), "p.csv", commit, default));
        Task<string> Rules() => w.ScalarAsync<string>($"SELECT STRING_AGG(CONCAT(Sku, '=', SellByPack, '/', CAST(SalePackQty AS FLOAT)), ' ') WITHIN GROUP (ORDER BY Sku) FROM dbo.Product WHERE TenantId = {w.TenantId} AND Sku LIKE 'V-%'");

        var old = await Template("Vieja", "sku", "name", "packUom", "packQty", "sellByPack");
        var full = await Template("Nueva", "sku", "name", "sellByPack", "salePackQty");
        await Import(old.PublicId, "a,b,c,d,e\nV-1,Uno,BOX,12,SI\nV-2,Dos,BOX,12,NO\n");
        await Import(full.PublicId, "a,b,c,d\nV-3,Tres,SI,6\n");
        Assert.Equal("V-1=1/12 V-2=0/ V-3=1/6", await Rules());

        var bad = await Import(full.PublicId, "a,b,c,d\nV-4,Cuatro,SI,\nV-5,Cinco,SI,0\nV-6,Seis,,6\n", commit: false);
        Assert.Equal(SalesPackRules.SalePackQtyRequired, bad.Rows[0].Errors["salePackQty"]);
        Assert.Equal(SalesPackRules.SalePackQtyInvalid, bad.Rows[1].Errors["salePackQty"]);
        Assert.Equal(SalesPackRules.SalePackQtyWithoutRule, bad.Rows[2].Errors["sellByPack"]);

        // lo que sale vuelve a entrar igual
        var file = await w.ScopedAsync(async s =>
        {
            var rows = await new ProductExportRows(s.Db).BuildAsync(await new ProductExportRows(s.Db).AllIdsAsync(default), default);
            return OutputRules.RenderRows(new OutputConfig([], "EVENT", "CSV", ",", null, null, null), new[] { "sku", "name", "sellByPack", "salePackQty" }.Select(x => new OutputColumn(x, x)).ToList(),
                rows.Where(r => ((string)r["sku"]!).StartsWith("V-", StringComparison.Ordinal)).ToList(), "products", "product");
        });
        await w.ExecAsync($"UPDATE dbo.Product SET SellByPack = 0, SalePackQty = NULL WHERE TenantId = {w.TenantId} AND Sku LIKE 'V-%'");
        var again = await Import(full.PublicId, file);
        Assert.All(again.Rows, r => Assert.Empty(r.Errors));
        Assert.Equal("V-1=1/12 V-2=0/ V-3=1/6", await Rules());
    }
}
