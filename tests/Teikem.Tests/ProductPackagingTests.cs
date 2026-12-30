using Microsoft.Extensions.DependencyInjection;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Analytics;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Services;
using Teikem.Infrastructure.Wms;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — Empaques del producto (parte 1 de docs/empaques-y-venta-por-paquete-diseno.md): recibo, almacenaje y despacho, independientes y opcionales. Casos E1–E10 de la sección
/// 9.1 y quién lee cada empaque (aparato, vistas, shopper). Los de la base (E11–E14) están en ProductPackagingSqlTests.
/// </summary>
public sealed class ProductPackagingTests
{
    private const int Unit = 1, Box = 2, Pallet = 3;

    private static readonly ProductPack Box12 = new(Box, 12m), Box24 = new(Box, 24m), Box6 = new(Box, 6m), Pallet480 = new(Pallet, 480m), PerUnit = default;
    private static readonly PackChange NoChange = default, Clear = new(null, null, true);
    private static PackChange Set(ProductPack p) => new(p.UomId, p.Qty, false);

    private static ProductPacks Create(PackChange receiving, PackChange storage, PackChange dispatch) => ProductRules.FinalPacks(ProductPacks.None, receiving, storage, dispatch, independent: true);

    // ================================================================ reglas puras

    [Fact]
    public void E1_the_three_empty_is_valid_and_means_per_unit()
    {
        Assert.Equal(ProductPacks.None, ProductRules.FinalPacks(ProductPacks.None, NoChange, NoChange, NoChange, independent: false));
        Assert.True(ProductPacks.None.AllEqual);
        Assert.Empty(ProductRules.ValidatePacks(ProductPacks.None, Unit, independent: true));
    }

    [Fact]
    public void E2_E7_only_the_receiving_pack_sets_the_three()
    {
        var packs = ProductRules.FinalPacks(ProductPacks.None, Set(Box12), NoChange, NoChange, independent: false);
        Assert.Equal(new ProductPacks(Box12, Box12, Box12), packs);
        Assert.True(packs.AllEqual);
        Assert.Empty(ProductRules.ValidatePacks(packs, Unit, independent: false));
        // también sobre un producto que los tenía distintos; y solo la cantidad conserva la unidad del recibo
        Assert.Equal(new ProductPacks(Box24, Box24, Box24), ProductRules.FinalPacks(new(Box12, PerUnit, Pallet480), new(null, 24m, false), NoChange, NoChange, independent: false));
        // y si no se dice nada del empaque, nada cambia
        var mixed = new ProductPacks(Box12, PerUnit, Pallet480);
        Assert.Equal(mixed, ProductRules.FinalPacks(mixed, NoChange, NoChange, NoChange, independent: false));
    }

    [Fact]
    public void E3_E4_E5_each_one_is_worth_what_it_says_without_inheriting()
    {
        var e3 = Create(NoChange, NoChange, Set(Pallet480));
        Assert.Equal(new ProductPacks(PerUnit, PerUnit, Pallet480), e3);
        var e4 = Create(Set(Box12), Clear, Set(Box12));
        Assert.Equal(new ProductPacks(Box12, PerUnit, Box12), e4);
        var e5 = Create(Set(Box24), NoChange, Set(Box6));   // la misma unidad con otra cantidad; no se exige que uno sea múltiplo del otro
        foreach (var packs in new[] { e3, e4, e5, Create(Set(Box24), Set(new(Box, 7m)), Set(Pallet480)) })
        {
            Assert.False(packs.AllEqual);
            Assert.Empty(ProductRules.ValidatePacks(packs, Unit, independent: true));
        }
    }

    [Fact]
    public void E8_E9_clearing_from_an_old_client_empties_the_three_and_from_a_new_one_only_its_own()
    {
        var current = new ProductPacks(Box12, Box6, Pallet480);
        Assert.Equal(ProductPacks.None, ProductRules.FinalPacks(current, Clear, NoChange, NoChange, independent: false));
        Assert.Equal(new ProductPacks(PerUnit, Box6, Pallet480), ProductRules.FinalPacks(current, Clear, NoChange, NoChange, independent: true));
        Assert.Equal(new ProductPacks(Box12, PerUnit, Pallet480), ProductRules.FinalPacks(current, NoChange, Clear, NoChange, independent: true));
    }

    [Theory]
    [InlineData(ProductPackKind.Receiving, "packUom", "packQty", "")]
    [InlineData(ProductPackKind.Storage, "storagePackUom", "storagePackQty", " de almacenaje")]
    [InlineData(ProductPackKind.Dispatch, "dispatchPackUom", "dispatchPackQty", " de despacho")]
    public void E6_each_pack_is_rejected_with_its_own_field_and_exact_message(ProductPackKind kind, string uomField, string qtyField, string of)
    {
        ProductPacks With(ProductPack p) => new(kind == ProductPackKind.Receiving ? p : Box12, kind == ProductPackKind.Storage ? p : Box12, kind == ProductPackKind.Dispatch ? p : Box12);
        void Rejects(ProductPack p, string field, string message) => Assert.Equal((field, message), Assert.Single(ProductRules.ValidatePacks(With(p), Unit, independent: true)));

        var invalid = $"Las unidades por empaque{of} deben ser un número mayor que 0 (hasta 3 decimales).";
        Rejects(new(Box, 0m), qtyField, invalid);
        Rejects(new(Box, -1m), qtyField, invalid);
        Rejects(new(Box, 1.2345m), qtyField, invalid);
        Rejects(new(null, 12m), uomField, $"Indique la unidad del empaque{of} (caja, barril, paquete…).");
        Rejects(new(Box, null), qtyField, $"Indique cuántas unidades trae el empaque{of}.");
        Rejects(new(Unit, 12m), uomField, $"La unidad del empaque{of} no puede ser la misma que la unidad base.");
        Assert.Equal($"Unidad de empaque{of} desconocida: 'NOPE'.", ProductRules.UnknownPackUom(kind, "NOPE"));
    }

    [Fact]
    public void E6_with_one_pack_for_the_three_the_error_comes_once_and_separately_one_per_pack()
    {
        var bad = new ProductPack(Box, 0m);
        var packs = new ProductPacks(bad, bad, bad);
        Assert.Equal("packQty", Assert.Single(ProductRules.ValidatePacks(packs, Unit, independent: false)).Field);
        Assert.Equal(new[] { "packQty", "storagePackQty", "dispatchPackQty" }, ProductRules.ValidatePacks(packs, Unit, independent: true).Select(e => e.Field));
    }

    [Fact]
    public void E6_the_new_messages_are_translated_to_english()
    {
        var l = new MessageLocalizer();
        string En(string es) => l.Localize(es, MessageLocalizer.English);
        Assert.Equal("Units per storage pack must be a number greater than 0 (up to 3 decimals).", En(ProductRules.StoragePackQtyInvalid));
        Assert.Equal("Specify the storage pack unit (box, barrel, pack…).", En(ProductRules.StoragePackQtyWithoutUnit));
        Assert.Equal("Specify how many units the storage pack contains.", En(ProductRules.StoragePackUnitWithoutQty));
        Assert.Equal("The storage pack unit cannot be the same as the base unit.", En(ProductRules.StoragePackSameAsBase));
        Assert.Equal("Unknown storage pack unit: 'NOPE'.", En(ProductRules.UnknownStoragePackUom("NOPE")));
        Assert.Equal("Units per dispatch pack must be a number greater than 0 (up to 3 decimals).", En(ProductRules.DispatchPackQtyInvalid));
        Assert.Equal("Specify the dispatch pack unit (box, barrel, pack…).", En(ProductRules.DispatchPackQtyWithoutUnit));
        Assert.Equal("Specify how many units the dispatch pack contains.", En(ProductRules.DispatchPackUnitWithoutQty));
        Assert.Equal("The dispatch pack unit cannot be the same as the base unit.", En(ProductRules.DispatchPackSameAsBase));
        Assert.Equal("Unknown dispatch pack unit: 'NOPE'.", En(ProductRules.UnknownDispatchPackUom("NOPE")));
    }

    // ================================================================ alta y edición (ProductService, en memoria)

    private static Task<WmsFixture> CreateAsync() => WmsFixture.CreateAsync(s => { s.AddSingleton<ProductService>(); s.AddSingleton<SyncService>(); });

    private static (string?, decimal?, string?, decimal?, string?, decimal?) Packs(ProductDetailDto d)
        => (d.Product.PackUomCode, d.Product.PackQty, d.Product.StoragePackUomCode, d.Product.StoragePackQty, d.Product.DispatchPackUomCode, d.Product.DispatchPackQty);

    [Fact]
    public async Task Creating_with_one_pack_sets_the_three_and_with_the_new_fields_each_one_is_its_own()
    {
        await using var f = await CreateAsync();
        var products = f.Get<ProductService>();
        Task<ProductDetailDto> New(ProductCreateRequest r) => products.CreateAsync(r, default);

        Assert.Equal((null, null, null, null, null, null), Packs(await New(new("E-1", "x"))));
        var e2 = await New(new("E-2", "x", PackUom: "box", PackQty: 12m));
        Assert.Equal(("BOX", 12m, "BOX", 12m, "BOX", 12m), Packs(e2));
        Assert.Equal(("BOX", "BOX"), (e2.Product.StoragePackUomName, e2.Product.DispatchPackUomName));   // el nombre es el de la lista (en la prueba, su código)
        Assert.Equal((null, null, null, null, "BARREL", 480m), Packs(await New(new("E-3", "x", DispatchPackUom: "BARREL", DispatchPackQty: 480m))));
        Assert.Equal(("BOX", 12m, null, null, "BOX", 12m), Packs(await New(new("E-4", "x", PackUom: "BOX", PackQty: 12m, DispatchPackUom: "BOX", DispatchPackQty: 12m))));
        Assert.Equal(("BOX", 24m, null, null, "BOX", 6m), Packs(await New(new("E-5", "x", PackUom: "BOX", PackQty: 24m, DispatchPackUom: "BOX", DispatchPackQty: 6m))));
        // «recibo por caja, guardo y despacho suelto»: solo se puede decir vaciando los otros a propósito
        Assert.Equal(("BOX", 12m, null, null, null, null), Packs(await New(new("E-6", "x", PackUom: "BOX", PackQty: 12m, ClearStoragePack: true, ClearDispatchPack: true))));
    }

    [Fact]
    public async Task Editing_old_clients_change_the_three_and_new_ones_only_what_they_say()
    {
        await using var f = await CreateAsync();
        var products = f.Get<ProductService>();
        var id = (await products.CreateAsync(new("E-7", "x", PackUom: "BOX", PackQty: 12m), default)).Product.PublicId;
        async Task<(string?, decimal?, string?, decimal?, string?, decimal?)> Patch(ProductPatchRequest r) => Packs(await products.UpdateAsync(id, r, default));

        // E7: cliente viejo, solo packUom / packQty
        Assert.Equal(("BARREL", 24m, "BARREL", 24m, "BARREL", 24m), await Patch(new(PackUom: "BARREL", PackQty: 24m)));
        // cada uno por su cuenta
        Assert.Equal(("BARREL", 24m, "BOX", 6m, "BARREL", 24m), await Patch(new(StoragePackUom: "BOX", StoragePackQty: 6m)));
        Assert.Equal(("BARREL", 24m, "BOX", 6m, "BARREL", 10m), await Patch(new(DispatchPackQty: 10m)));
        // un PATCH que no habla de empaques no los toca
        Assert.Equal(("BARREL", 24m, "BOX", 6m, "BARREL", 10m), await Patch(new(Name: "Otro")));
        // E9: vaciar el recibo sin tocar los otros (basta un campo nuevo, aunque sea clearStoragePack = false)
        Assert.Equal((null, null, "BOX", 6m, "BARREL", 10m), await Patch(new(ClearPack: true, ClearStoragePack: false)));
        Assert.Equal((null, null, null, null, "BARREL", 10m), await Patch(new(ClearStoragePack: true)));
        // E8: cliente viejo vacía: los tres
        Assert.Equal((null, null, null, null, null, null), await Patch(new(ClearPack: true)));
    }

    [Fact]
    public async Task E6_the_service_answers_400_in_the_field_of_each_pack()
    {
        await using var f = await CreateAsync();
        var products = f.Get<ProductService>();
        var ex = await Assert.ThrowsAsync<ValidationException>(() => products.CreateAsync(new("E-8", "x", PackQty: 3m, StoragePackUom: "NOPE", StoragePackQty: 0m, DispatchPackUom: "UN", DispatchPackQty: 2m), default));
        Assert.Equal(new[] { "dispatchPackUom", "packUom", "storagePackUom" }, ex.Errors!.Keys.OrderBy(k => k, StringComparer.Ordinal));
        Assert.Equal(ProductRules.PackQtyWithoutUnit, Assert.Single(ex.Errors["packUom"]));
        Assert.Equal(ProductRules.UnknownStoragePackUom("NOPE"), Assert.Single(ex.Errors["storagePackUom"]));
        Assert.Equal(ProductRules.DispatchPackSameAsBase, Assert.Single(ex.Errors["dispatchPackUom"]));

        var id = (await products.CreateAsync(new("E-9", "x", StoragePackUom: "BOX", StoragePackQty: 3m), default)).Product.PublicId;
        var patch = await Assert.ThrowsAsync<ValidationException>(() => products.UpdateAsync(id, new(DispatchPackQty: 5m), default));
        Assert.Equal(ProductRules.DispatchPackQtyWithoutUnit, Assert.Single(patch.Errors!["dispatchPackUom"]));
        // cambiar la unidad base a la de un empaque guardado también se rechaza en ESE empaque
        var baseUom = await Assert.ThrowsAsync<ValidationException>(() => products.UpdateAsync(id, new(BaseUom: "BOX"), default));
        Assert.Equal(ProductRules.StoragePackSameAsBase, Assert.Single(baseUom.Errors!["storagePackUom"]));
        Assert.Equal((null, null, "BOX", 3m, null, null), Packs(await products.GetAsync(id, InventoryScope.Any, default)));
    }

    [Fact]
    public async Task E10_a_pack_can_change_with_stock_and_the_stock_in_base_units_stays()
    {
        await using var f = await CreateAsync();
        var w = await f.AddWarehouseAsync("W1");
        var bin = await f.AddBinAsync(await f.AddZoneAsync(w, "PCK", ZoneTypes.Picking), "A-01");
        var p = await f.AddProductAsync("E-10");
        await f.PostAsync(new InventoryPosting(InventoryTxnTypes.Receipt, p.ProductId, 10m, ToWarehouseId: w.WarehouseId, ToBinId: bin.WarehouseBinId));

        var changed = await f.Get<ProductService>().UpdateAsync(p.PublicId, new(PackUom: "BOX", PackQty: 6m, StoragePackUom: "BARREL", StoragePackQty: 4m, ClearDispatchPack: true), default);
        Assert.Equal(("BOX", 6m, "BARREL", 4m, null, null), Packs(changed));
        Assert.True(changed.HasMovements);
        Assert.Equal((10m, 10m), (changed.Product.QtyOnHand, changed.Product.QtyAvailable));
        Assert.Single(f.Db.Set<InventoryTransaction>().ToList());
    }

    // ================================================================ quién lee cada empaque

    [Fact]
    public async Task The_device_sync_carries_the_three_and_the_old_fields_stay_as_the_receiving_pack()
    {
        await using var f = await CreateAsync();
        var products = f.Get<ProductService>();
        await products.CreateAsync(new("S-1", "x", PackUom: "BARREL", PackQty: 480m, StoragePackUom: "BOX", StoragePackQty: 12m, ClearDispatchPack: true), default);
        var dto = Assert.Single((await f.Get<SyncService>().ProductsAsync(new SyncQuery(), default)).Items);
        Assert.Equal(("BARREL", "BARREL", 480m), (dto.PackUomCode, dto.PackUomName, dto.PackQty));
        Assert.Equal(("BOX", "BOX", 12m), (dto.StoragePackUomCode, dto.StoragePackUomName, dto.StoragePackQty));
        Assert.Equal((null, null, null), (dto.DispatchPackUomCode, dto.DispatchPackUomName, dto.DispatchPackQty));
    }

    [Fact]
    public async Task The_data_source_gives_the_three_packs()
    {
        await using var f = await CreateAsync();
        await f.Get<ProductService>().CreateAsync(new("D-1", "x", PackUom: "BARREL", PackQty: 480m, DispatchPackUom: "BOX", DispatchPackQty: 6m), default);
        var row = Assert.Single(await new ProductDataSource(f.Db, f.Lookups).LoadAsync(new DataQuery(), default));
        Assert.Equal(("BARREL", 480m, null, null, "BOX", 6m), ((string?)row["PackUom"], (decimal?)row["PackQty"], (string?)row["StoragePackUom"], (decimal?)row["StoragePackQty"],
            (string?)row["DispatchPackUom"], (decimal?)row["DispatchPackQty"]));
    }

    [Fact]
    public void The_order_catalog_uses_the_sale_rule_or_else_the_dispatch_pack()
    {
        Assert.Equal(6m, SalesPackRules.CatalogPackQty(null, 6m));     // sin regla de venta: ayuda de captura = despacho
        Assert.Equal(4m, SalesPackRules.CatalogPackQty(4m, 480m));     // con ella, las de la regla (parte 2: ya no las del empaque de recibo)
        Assert.Null(SalesPackRules.CatalogPackQty(null, null));
    }

    [Fact]
    public async Task The_offer_flyer_describes_the_dispatch_pack()
    {
        await using var x = await PriceWorld.CreateAsync();
        var p = await x.ProductAsync("FLY-1", 5m);
        await x.F.Get<ProductService>().UpdateAsync(p.PublicId, new(PackUom: "BOX", PackQty: 24m, StoragePackUom: "BOX", StoragePackQty: 12m, DispatchPackUom: "BOX", DispatchPackQty: 6m), default);
        x.F.Db.ChangeTracker.Clear();
        var o = await x.Offers.CreateAsync(new OfferRequest("Oferta", new DateOnly(2026, 12, 23), new DateOnly(2027, 1, 31)), default);
        o = await x.Offers.UpsertItemsAsync(o.PublicId, new OfferItemsRequest(new[] { new OfferItemRequest(p.PublicId, 1m) }), default);
        var csv = await new OfferFlyerService(x.Offers, x.Files, x.F.Db, x.F.Tenant, x.F.Lookups, new MessageLocalizer()).BuildAsync(o.PublicId, new OfferFlyerQuery("csv"), default);
        var text = System.Text.Encoding.UTF8.GetString(csv.Content);
        Assert.Contains("BOX de 6 unidades", text);
        Assert.DoesNotContain("24", text.Split('\n').Single(l => l.Contains("FLY-1")));
    }

    /// <summary>Parte 3: si la OFERTA vende el renglón solo por paquete, el shopper dice SU cantidad (ni el empaque de despacho ni la regla de la ficha, que es de otro precio).</summary>
    [Theory]
    [InlineData(6, "Se vende por barrel de 6 unidades")]      // como el de despacho
    [InlineData(24, "Se vende por box de 24 unidades")]     // como el de recibo
    [InlineData(4, "Se vende por paquete de 4 unidades")]   // ningún empaque trae 4
    public async Task The_offer_flyer_says_the_sale_pack(int salePack, string expected)
    {
        await using var x = await PriceWorld.CreateAsync();
        var p = await x.ProductAsync("FLY-2", 5m);
        await x.F.Get<ProductService>().UpdateAsync(p.PublicId, new(PackUom: "BOX", PackQty: 24m, DispatchPackUom: "BARREL", DispatchPackQty: 6m, SellByPack: true, SalePackQty: 99m), default);
        x.F.Db.ChangeTracker.Clear();
        var o = await x.Offers.CreateAsync(new OfferRequest("Oferta", new DateOnly(2026, 12, 23), new DateOnly(2027, 1, 31)), default);
        o = await x.Offers.UpsertItemsAsync(o.PublicId, new OfferItemsRequest(new[] { new OfferItemRequest(p.PublicId, 1m, PackQty: salePack, PackPrice: salePack, PackOnly: true) }), default);
        async Task<string> Text() => System.Text.Encoding.UTF8.GetString((await new OfferFlyerService(x.Offers, x.Files, x.F.Db, x.F.Tenant, x.F.Lookups, new MessageLocalizer())
            .BuildAsync(o.PublicId, new OfferFlyerQuery("csv"), default)).Content);
        Assert.Contains(expected, await Text());
        // suelto o por paquete: el shopper no propone nada (los textos son libres); queda la presentación de siempre
        await x.Offers.SetItemPriceAsync(o.PublicId, o.Items[0].Id, new OfferItemPriceRequest(PackOnly: false), default);
        var loose = await Text();
        Assert.Contains("BARREL de 6 unidades", loose);
        Assert.DoesNotContain("Se vende por", loose);
    }
}
