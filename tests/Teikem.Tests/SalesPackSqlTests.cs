using Microsoft.Data.SqlClient;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 6) — venta por paquete contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se omite sin
/// TEIKEM_TEST_SQLSERVER): la casilla del producto con su propia cantidad (2026-12-30: ya no depende del empaque; el CHECK de la base), el alta del borrador (400 en
/// lines[0].quantity con el mensaje exacto, nada escrito), la modificación (QTY y ADD: bloqueo en la vista previa y 400 al registrar), la adición y el catálogo
/// del pedido (packQty y sellByPack).
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesPackSqlTests(RealOrdersFixture fx)
{
    private const string Msg6 = "La cantidad de MED-1 debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.";

    /// <summary>MED-1 (el índice 0) en paquetes de 6, vendido solo por paquete.</summary>
    private static Task<ProductDetailDto> PackOfSixAsync(RealWorld w, int index = 0)
        => w.ScopedAsync(s => s.Get<ProductService>().UpdateAsync(w.Products[index].PublicId, new ProductPatchRequest(PackUom: "PACK", PackQty: 6m, SellByPack: true), default));

    private static SalesOrderRequest Draft(RealWorld w, decimal qty) => new(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
        Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, qty) }, DeliveryMode: SalesDeliveryModes.Delivery);

    [SqlServerFact]
    public async Task The_checkbox_needs_its_quantity_and_does_not_depend_on_the_pack()
    {
        var w = await fx.NewWorldAsync("Paquete: casilla");
        var products = (Func<RealScope, ProductService>)(s => s.Get<ProductService>());

        // sin cantidad ni empaque de recibo no se puede encender (400 en salePackQty) y la base no cambia
        var ex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => products(s).UpdateAsync(w.Products[0].PublicId, new ProductPatchRequest(SellByPack: true), default)));
        Assert.Equal(SalesPackRules.SalePackQtyRequired, Assert.Single(ex.Errors!["salePackQty"]));
        Assert.Equal(0, await w.CountAsync("Product", "SellByPack = 1"));

        // un cliente anterior (sellByPack sin salePackQty) toma las unidades del empaque de recibo; la ficha y la lista la devuelven
        var detail = await PackOfSixAsync(w);
        Assert.True(detail.Product.SellByPack);
        Assert.Equal((6m, 6m), (detail.Product.PackQty, detail.Product.SalePackQty));
        Assert.Equal(1, await w.CountAsync("Product", $"ProductId = {w.Products[0].Id} AND SellByPack = 1 AND PackQty = 6 AND SalePackQty = 6"));

        // V4: cambiar o quitar el empaque no cambia la regla; apagarla borra su cantidad
        var bigger = await w.ScopedAsync(s => products(s).UpdateAsync(w.Products[0].PublicId, new ProductPatchRequest(PackQty: 480m), default));
        Assert.Equal((480m, true, 6m), (bigger.Product.PackQty, bigger.Product.SellByPack, bigger.Product.SalePackQty));
        var cleared = await w.ScopedAsync(s => products(s).UpdateAsync(w.Products[0].PublicId, new ProductPatchRequest(ClearPack: true), default));
        Assert.Equal((null, true, 6m), (cleared.Product.PackQty, cleared.Product.SellByPack, cleared.Product.SalePackQty));
        var off = await w.ScopedAsync(s => products(s).UpdateAsync(w.Products[0].PublicId, new ProductPatchRequest(SellByPack: false), default));
        Assert.Equal((false, null), (off.Product.SellByPack, off.Product.SalePackQty));
        Assert.Equal(0, await w.CountAsync("Product", "(SellByPack = 1 OR SalePackQty IS NOT NULL)"));

        // el alta: con empaque de recibo o con su propia cantidad se guarda; sin ninguna de las dos, o con una que no vale, 400 y nada escrito
        var own = await w.ScopedAsync(s => products(s).CreateAsync(new ProductCreateRequest("PAQ-0", "Sin empaque, de 6 en 6", SellByPack: true, SalePackQty: 6m), default));
        Assert.Equal((null, true, 6m), (own.Product.PackQty, own.Product.SellByPack, own.Product.SalePackQty));
        var created = await w.ScopedAsync(s => products(s).CreateAsync(new ProductCreateRequest("PAQ-1", "Guantes x 12", PackUom: "BOX", PackQty: 12m, SellByPack: true), default));
        Assert.True(created.Product.SellByPack);
        var before = await w.CountAsync("Product");
        var bad = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => products(s).CreateAsync(new ProductCreateRequest("PAQ-2", "Sin empaque", SellByPack: true), default)));
        Assert.Equal(SalesPackRules.SalePackQtyRequired, Assert.Single(bad.Errors!["salePackQty"]));
        foreach (var qty in new[] { 0m, -6m, 1.2345m })
        {
            var invalid = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => products(s).CreateAsync(new ProductCreateRequest("PAQ-3", "x", SellByPack: true, SalePackQty: qty), default)));
            Assert.Equal(SalesPackRules.SalePackQtyInvalid, Assert.Single(invalid.Errors!["salePackQty"]));
        }
        Assert.Equal(before, await w.CountAsync("Product"));

        // y la base lo defiende con su CHECK (no hay forma de dejarla encendida sin cantidad, ni la cantidad sin ella)
        var sql = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Product SET SellByPack = 1 WHERE ProductId = {w.Products[1].Id}"));
        Assert.Contains("CK_Product_SellByPack", sql.Message);
        sql = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Product SET SalePackQty = 6 WHERE ProductId = {w.Products[1].Id}"));
        Assert.Contains("CK_Product_SellByPack", sql.Message);
    }

    [SqlServerFact]
    public async Task A_draft_with_a_quantity_that_is_not_a_multiple_is_a_400_and_nothing_is_written()
    {
        var w = await fx.NewWorldAsync("Paquete: borrador");
        await PackOfSixAsync(w);
        var before = await w.CountAsync("SalesOrder");
        var ex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Draft(w, 2m), default)));
        Assert.Equal(Msg6, Assert.Single(ex.Errors!["lines[0].quantity"]));
        Assert.Equal(before, await w.CountAsync("SalesOrder"));

        // 12 sí; y el borrador no acepta cambiarlo a 13
        var ok = await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Draft(w, 12m), default));
        Assert.Equal(12m, Assert.Single(ok.Lines!).QtyOrdered);
        var upd = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().UpdateAsync(ok.PublicId,
            new SalesOrderRequest(Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 13m) }), default)));
        Assert.Equal("La cantidad de MED-1 debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.", Assert.Single(upd.Errors!["lines[0].quantity"]));

        // un producto con empaque pero SIN la casilla se sigue pidiendo de a uno (el empaque solo es informativo)
        await w.ScopedAsync(s => s.Get<ProductService>().UpdateAsync(w.Products[1].PublicId, new ProductPatchRequest(PackUom: "PACK", PackQty: 6m), default));
        var free = await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
            Lines: new[] { new SalesOrderLineRequest(w.Products[1].PublicId, 5m) }, DeliveryMode: SalesDeliveryModes.Delivery), default));
        Assert.Equal(5m, Assert.Single(free.Lines!).QtyOrdered);
    }

    [SqlServerFact]
    public async Task A_modification_and_an_addition_check_the_multiple_too()
    {
        var w = await fx.NewWorldAsync("Paquete: modificación");
        var order = await w.OrderAsync((0, 12m), (1, 2m));   // la orden nace antes de la casilla
        await PackOfSixAsync(w);
        var line0 = order.Lines!.First(l => l.ProductPublicId == w.Products[0].PublicId).Id;
        var line1 = order.Lines!.First(l => l.ProductPublicId == w.Products[1].PublicId).Id;

        // la vista previa lo muestra como bloqueo, sin escribir nada
        var state = await w.StateAsync();
        var preview = await w.ScopedAsync(s => s.Get<SalesOrderChangeService>().PreviewAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line0, 7m)), default));
        Assert.Contains(Msg6, preview.Blockers);
        // registrarla: 400 y nada cambia
        var ex = await Assert.ThrowsAsync<ValidationException>(() => w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line0, 7m))));
        Assert.Equal(Msg6, Assert.Single(ex.Errors!["quantity"]));
        Assert.Equal(state, await w.StateAsync());

        // 18 sí; tocar otra línea no vuelve a revisar la que no cambia
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line0, 18m)));
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line1, 3m)));
        Assert.Equal(18m, await w.ScalarAsync<decimal>($"SELECT QtyOrdered FROM dbo.SalesOrderLine WHERE SalesOrderLineId = {line0}"));

        // la adición (orden interna) con 4 de MED-1: 400 antes de escribir nada
        var orders = await w.CountAsync("SalesOrder");
        var add = new SalesOrderAdditionRequest(new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 4m) }, null, RealOrdersKit.AuthorizedBy, null, null,
            SalesChangeChannels.Phone, null, RealOrdersKit.Reason);
        var aex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderChangeService>().CreateAdditionAsync(order.PublicId, add, default)));
        Assert.Equal(Msg6, Assert.Single(aex.Errors!["quantity"]));
        Assert.Equal(orders, await w.CountAsync("SalesOrder"));
    }

    [SqlServerFact]
    public async Task The_sales_catalog_carries_the_pack_and_the_checkbox()
    {
        var w = await fx.NewWorldAsync("Paquete: catálogo");
        await PackOfSixAsync(w);
        var catalog = await w.ScopedAsync(s => s.Get<SalesCatalogService>().CatalogAsync(w.ClientPublicId, default));
        var items = catalog.Brands.SelectMany(b => b.Products).ToList();
        var med1 = items.Single(i => i.ProductPublicId == w.Products[0].PublicId);
        Assert.Equal((6m, true, 6m), (med1.PackQty, med1.SellByPack, med1.SalePackQty));
        var med2 = items.Single(i => i.ProductPublicId == w.Products[1].PublicId);
        Assert.Equal(((decimal?)null, false), (med2.PackQty, med2.SellByPack));
    }
}
