using Microsoft.Data.SqlClient;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 7) — ajuste de precios por producto y cliente contra SQL Server REAL (los tres scripts de producción y el DI real;
/// <see cref="RealOrdersFixture"/>; base desechable que se borra al terminar; se omite sin TEIKEM_TEST_SQLSERVER). MED-1 vale 10 (precio de venta); el cliente
/// tiene un precio especial de 9 con «Permitir ajuste del vendedor» y mínimo 7. El vendedor de prueba tiene SOLO sales.view y sales.create (sin sales.price).
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesPriceFloorSqlTests(RealOrdersFixture fx)
{
    private const string Msg7 = "El precio de MED-1 no puede ser menor que el mínimo permitido para este cliente ($7.00).";
    private static readonly DateOnly From = new(2026, 1, 1);

    private static async Task<int> SellerAsync(RealWorld w, string name)
    {
        var userId = await w.AddUserAsync(name);
        await w.ExecAsync($"""
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {userId}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            DECLARE @role INT;
            INSERT dbo.Role (TenantId, Name, IsActive, IsSystem) VALUES ({w.TenantId}, N'Rol {name}', 1, 0);
            SET @role = SCOPE_IDENTITY();
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @role, PermissionId FROM dbo.Permission WHERE Code IN (N'{PermissionCatalog.SalesView}', N'{PermissionCatalog.SalesCreate}');
            INSERT dbo.UserRole (UserId, RoleId, TenantId) VALUES ({userId}, @role, {w.TenantId});
            """);
        return userId;
    }

    private static async Task<T> As<T>(RealWorld w, int user, Func<RealScope, Task<T>> f)
    {
        await using var s = w.Scope(user, platformAdmin: false);
        return await f(s);
    }

    /// <summary>El precio especial de MED-1 para el cliente: 9, con ajuste y mínimo 7.</summary>
    private static Task<SpecialPricesDto> AdjustableAsync(RealWorld w, decimal price = 9m, decimal min = 7m)
        => w.ScopedAsync(s => s.Get<PriceListService>().AddClientSpecialPriceAsync(w.ClientPublicId,
            new SpecialPriceRequest(w.Products[0].PublicId, price, From, null, AllowSellerAdjust: true, MinPrice: min), default));

    private static SalesOrderRequest Draft(RealWorld w, decimal? price, int product = 0) => new(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
        Lines: new[] { new SalesOrderLineRequest(w.Products[product].PublicId, 2m, price) }, DeliveryMode: SalesDeliveryModes.Delivery);

    [SqlServerFact]
    public async Task The_special_price_keeps_the_adjustment_and_validates_the_minimum()
    {
        var w = await fx.NewWorldAsync("Mínimo: configuración");
        var dto = await AdjustableAsync(w);
        var row = Assert.Single(dto.Rows);
        Assert.Equal((true, (decimal?)7m, 9m), (row.AllowSellerAdjust, row.MinPrice, row.Price));
        Assert.Equal(1, await w.CountAsync("PriceListItem", "AllowSellerAdjust = 1 AND MinPrice = 7"));

        var svc = (Func<RealScope, PriceListService>)(s => s.Get<PriceListService>());
        // mínimo mayor que el precio especial, o sin mínimo: 400 y nada cambia
        var above = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => svc(s).UpdateClientSpecialPriceAsync(w.ClientPublicId, row.ItemId,
            new SpecialPricePatchRequest(MinPrice: 9.5m), default)));
        Assert.Equal(SpecialPriceRules.MinPriceAbovePrice, Assert.Single(above.Errors!["minPrice"]));
        var lower = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => svc(s).UpdateClientSpecialPriceAsync(w.ClientPublicId, row.ItemId,
            new SpecialPricePatchRequest(Price: 6m), default)));   // bajar el precio por debajo del mínimo
        Assert.Equal(SpecialPriceRules.MinPriceAbovePrice, Assert.Single(lower.Errors!["minPrice"]));
        var none = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => svc(s).AddClientSpecialPriceAsync(w.ClientPublicId,
            new SpecialPriceRequest(w.Products[1].PublicId, 18m, From, null, AllowSellerAdjust: true), default)));
        Assert.Equal(SpecialPriceRules.MinPriceRequired, Assert.Single(none.Errors!["minPrice"]));
        Assert.Equal(1, await w.CountAsync("PriceListItem", "MinPrice = 7 AND Price = 9"));

        // desde «Precios y ofertas» tampoco se baja el renglón por debajo del mínimo
        var listPublicId = row.PriceListPublicId;
        var generic = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => svc(s).SetItemPriceAsync(listPublicId, row.ItemId, new PriceListItemPriceRequest(5m), default)));
        Assert.Equal(SpecialPriceRules.MinPriceAbovePrice, Assert.Single(generic.Errors!["price"]));

        // quitar el ajuste borra el mínimo
        var off = await w.ScopedAsync(s => svc(s).UpdateClientSpecialPriceAsync(w.ClientPublicId, row.ItemId, new SpecialPricePatchRequest(AllowSellerAdjust: false), default));
        Assert.Equal((false, (decimal?)null), (off.Rows[0].AllowSellerAdjust, off.Rows[0].MinPrice));
        Assert.Equal(0, await w.CountAsync("PriceListItem", "MinPrice IS NOT NULL"));

        // y la base lo defiende con su CHECK
        var sql = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.PriceListItem SET AllowSellerAdjust = 1 WHERE PriceListItemId = {row.ItemId}"));
        Assert.Contains("CK_PriceListItem_MinPrice", sql.Message);
    }

    [SqlServerFact]
    public async Task The_seller_adjusts_down_to_the_minimum_and_never_below()
    {
        var w = await fx.NewWorldAsync("Mínimo: borrador");
        await AdjustableAsync(w);
        var seller = await SellerAsync(w, "vendedor");
        var sales = (Func<RealScope, SalesOrderService>)(s => s.Get<SalesOrderService>());

        // 8 (entre el mínimo y el precio especial) sin sales.price: se guarda el ajustado y el original queda en ResolvedUnitPrice
        var ok = await As(w, seller, s => sales(s).CreateAsync(Draft(w, 8m), default));
        var line = Assert.Single(ok.Lines!);
        Assert.Equal(8m, line.UnitPrice);
        Assert.Equal(1, await w.CountAsync("SalesOrderLine", "UnitPrice = 8 AND ResolvedUnitPrice = 9"));

        // 6.5: 400 con el mensaje exacto en lines[0].unitPrice y nada escrito
        var before = await w.CountAsync("SalesOrder");
        var low = await Assert.ThrowsAsync<ValidationException>(() => As(w, seller, s => sales(s).CreateAsync(Draft(w, 6.5m), default)));
        Assert.Equal(Msg7, Assert.Single(low.Errors!["lines[0].unitPrice"]));
        Assert.Equal(before, await w.CountAsync("SalesOrder"));

        // subir (9.5) sigue pidiendo sales.price; un producto sin la combinación, también
        await Assert.ThrowsAsync<ForbiddenException>(() => As(w, seller, s => sales(s).CreateAsync(Draft(w, 9.5m), default)));
        await Assert.ThrowsAsync<ForbiddenException>(() => As(w, seller, s => sales(s).CreateAsync(Draft(w, 15m, product: 1), default)));

        // editar el borrador: el precio que ya tenía vale; bajarlo del mínimo, 400
        var again = await As(w, seller, s => sales(s).UpdateAsync(ok.PublicId, new SalesOrderRequest(Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 3m, 8m) }), default));
        Assert.Equal(8m, Assert.Single(again.Lines!).UnitPrice);
        var upd = await Assert.ThrowsAsync<ValidationException>(() => As(w, seller, s => sales(s).UpdateAsync(ok.PublicId,
            new SalesOrderRequest(Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 3m, 6m) }), default)));
        Assert.Equal(Msg7, Assert.Single(upd.Errors!["lines[0].unitPrice"]));

        // con sales.price (el administrador): cualquier precio, pero con el piso del mínimo
        var admin = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => sales(s).CreateAsync(Draft(w, 6.5m), default)));
        Assert.Equal(Msg7, Assert.Single(admin.Errors!["lines[0].unitPrice"]));
        var up = await w.ScopedAsync(s => sales(s).CreateAsync(Draft(w, 12m), default));
        Assert.Equal(12m, Assert.Single(up.Lines!).UnitPrice);
    }

    [SqlServerFact]
    public async Task Modifications_and_the_old_line_route_respect_the_minimum()
    {
        var w = await fx.NewWorldAsync("Mínimo: modificación");
        await AdjustableAsync(w);
        var order = await w.OrderAsync((0, 2m));
        var lineId = Assert.Single(order.Lines!).Id;
        var priceOp = (decimal p) => RealOrdersKit.Req(false, new SalesOrderChangeLineOp(ChangeOpKinds.Price, lineId, UnitPrice: p));

        // vista previa: bloqueo; registrar: 400 y nada cambia
        var state = await w.StateAsync();
        var preview = await w.ScopedAsync(s => s.Get<SalesOrderChangeService>().PreviewAsync(order.PublicId, priceOp(6m), default));
        Assert.Contains(Msg7, preview.Blockers);
        var ex = await Assert.ThrowsAsync<ValidationException>(() => w.ModifyAsync(order.PublicId, priceOp(6m)));
        Assert.Equal(Msg7, Assert.Single(ex.Errors!["unitPrice"]));
        Assert.Equal(state, await w.StateAsync());

        // la ruta vieja de modificar línea: 400; 7.5 sí
        var old = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().ModifyLineAsync(order.PublicId, lineId,
            new SalesOrderLineModifyRequest(UnitPrice: 6m), default)));
        Assert.Equal(Msg7, Assert.Single(old.Errors!["unitPrice"]));
        await w.ModifyAsync(order.PublicId, priceOp(7.5m));
        Assert.Equal(1, await w.CountAsync("SalesOrderLine", $"SalesOrderLineId = {lineId} AND UnitPrice = 7.5 AND ResolvedUnitPrice = 9"));

        // la adición con un precio por debajo del mínimo: 400 antes de escribir nada
        var orders = await w.CountAsync("SalesOrder");
        var add = new SalesOrderAdditionRequest(new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 1m, 5m) }, null, RealOrdersKit.AuthorizedBy, null, null,
            SalesChangeChannels.Phone, null, RealOrdersKit.Reason);
        var aex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderChangeService>().CreateAdditionAsync(order.PublicId, add, default)));
        Assert.Equal(Msg7, Assert.Single(aex.Errors!["unitPrice"]));
        Assert.Equal(orders, await w.CountAsync("SalesOrder"));
    }

    [SqlServerFact]
    public async Task The_sales_catalog_carries_the_minimum_for_the_client()
    {
        var w = await fx.NewWorldAsync("Mínimo: catálogo");
        await AdjustableAsync(w);
        var catalog = await w.ScopedAsync(s => s.Get<SalesCatalogService>().CatalogAsync(w.ClientPublicId, default));
        var items = catalog.Brands.SelectMany(b => b.Products).ToList();
        var med1 = items.Single(i => i.ProductPublicId == w.Products[0].PublicId);
        Assert.Equal((9m, true, (decimal?)7m), (med1.Price, med1.PriceAdjustable, med1.MinPrice));
        var med2 = items.Single(i => i.ProductPublicId == w.Products[1].PublicId);
        Assert.Equal((false, (decimal?)null), (med2.PriceAdjustable, med2.MinPrice));
        // sin cliente no hay mínimo
        var general = await w.ScopedAsync(s => s.Get<SalesCatalogService>().CatalogAsync(null, default));
        Assert.All(general.Brands.SelectMany(b => b.Products), i => Assert.Null(i.MinPrice));
    }
}
