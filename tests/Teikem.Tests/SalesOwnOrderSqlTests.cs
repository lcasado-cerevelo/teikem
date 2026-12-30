using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 10) — el vendedor cambia y borra SUS pedidos contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>;
/// base desechable que se borra al terminar; se omite sin TEIKEM_TEST_SQLSERVER). El vendedor de prueba tiene SOLO sales.view y sales.create (ni sales.cancel ni
/// sales.modify): borrar una solicitada la cancela y libera la reserva; un borrador vacío se borra y uno con productos queda cancelado; otra persona recibe 403;
/// lo recolectado da 422 sin tocar nada; el cambio de cantidad se aplica sin sales.modify y respeta el múltiplo por paquete y la segunda aprobación.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesOwnOrderSqlTests(RealOrdersFixture fx)
{
    private const string Who = "Ana Ruiz";
    private const string Why = "La farmacia pidió menos cajas.";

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

    private static Task<SalesOrderDto> DraftAs(RealWorld w, int user, decimal qty = 5m, bool lines = true) => As(w, user, s => s.Get<SalesOrderService>().CreateAsync(
        new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId, DeliveryMode: SalesDeliveryModes.Delivery,
            Lines: lines ? new[] { new SalesOrderLineRequest(w.Products[0].PublicId, qty) } : Array.Empty<SalesOrderLineRequest>(),
            Step: lines ? null : SalesDraftSteps.Client), default));   // el pedido guiado guarda el borrador vacío en el paso del cliente

    private static async Task<SalesOrderDto> RequestedAs(RealWorld w, int user, decimal qty = 5m)
    {
        var draft = await DraftAs(w, user, qty);
        return await As(w, user, s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default));
    }

    private static SalesOrderChangeRequest QtyReq(int lineId, decimal qty, string? rowVersion = null)
        => new(new[] { new SalesOrderChangeLineOp(ChangeOpKinds.Qty, lineId, Quantity: qty) }, Who, null, null, SalesChangeChannels.InPerson, null, Why, RowVersion: rowVersion);

    private static Task<decimal> ReservedAsync(RealWorld w) => w.ScalarAsync<decimal>($"SELECT ISNULL(SUM(QtyReserved), 0) FROM dbo.StockBalance WHERE TenantId = {w.TenantId}");

    [SqlServerFact]
    public async Task Deleting_my_requested_order_cancels_it_and_releases_the_reservation_without_sales_cancel()
    {
        var w = await fx.NewWorldAsync("Mis pedidos: cancelar");
        var seller = await SellerAsync(w, "vendedor");
        var order = await RequestedAs(w, seller, 5m);
        Assert.Equal(5m, await ReservedAsync(w));

        var options = await As(w, seller, s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default));
        Assert.True(options.IsOwner);
        Assert.Equal((SalesOwnOrderActions.Cancel, SalesOwnOrderActions.Modify), (options.DeleteAction, options.ModifyAction));
        Assert.Single(options.Lines);

        // la ruta de la oficina sigue pidiendo sales.cancel (el servicio no la revisa: la revisa el atributo del controlador; aquí se prueba la del dueño)
        var result = await As(w, seller, s => s.Get<SalesOrderService>().DeleteOwnAsync(order.PublicId, default));
        Assert.Equal(SalesOwnDeleteResults.Cancelled, result.Result);
        Assert.Equal(SalesOrderStatuses.Cancelled, result.Order!.Status);
        Assert.Equal(0m, await ReservedAsync(w));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesOrderReservation r JOIN dbo.SalesOrderLine l ON l.SalesOrderLineId = r.SalesOrderLineId WHERE l.TenantId = {w.TenantId}"));
        Assert.Equal(1, await w.CountAsync("EntityStatusHistory", $"Comment = N'{SalesOwnOrderRules.CancelComment}'"));
        await w.AssertInvariantsAsync(50m);

        // ya cancelada: 422 con el motivo exacto
        var again = await Assert.ThrowsAsync<StatusRuleException>(() => As(w, seller, s => s.Get<SalesOrderService>().DeleteOwnAsync(order.PublicId, default)));
        Assert.Equal(SalesOwnOrderRules.Cancelled, again.Message);
    }

    [SqlServerFact]
    public async Task An_empty_draft_is_deleted_and_a_draft_with_products_is_discarded_as_cancelled()
    {
        var w = await fx.NewWorldAsync("Mis pedidos: borradores");
        var seller = await SellerAsync(w, "vendedor");
        var empty = await DraftAs(w, seller, lines: false);
        var full = await DraftAs(w, seller, 3m);

        var r1 = await As(w, seller, s => s.Get<SalesOrderService>().DeleteOwnAsync(empty.PublicId, default));
        Assert.Equal((SalesOwnDeleteResults.Deleted, (SalesOrderDto?)null), (r1.Result, r1.Order));
        Assert.Equal(0, await w.CountAsync("SalesOrder", $"PublicId = '{empty.PublicId}'"));

        var r2 = await As(w, seller, s => s.Get<SalesOrderService>().DeleteOwnAsync(full.PublicId, default));
        Assert.Equal(SalesOwnDeleteResults.Discarded, r2.Result);
        Assert.Equal(SalesOrderStatuses.Cancelled, r2.Order!.Status);
        Assert.Equal(1, await w.CountAsync("SalesOrderLine", $"SalesOrderId = (SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{full.PublicId}')"));   // nada se borra
        Assert.Equal(1, await w.CountAsync("EntityStatusHistory", $"Comment = N'{SalesOwnOrderRules.DiscardComment}'"));
    }

    [SqlServerFact]
    public async Task Somebody_else_gets_a_403_and_nothing_changes()
    {
        var w = await fx.NewWorldAsync("Mis pedidos: ajeno");
        var seller = await SellerAsync(w, "vendedor");
        var other = await SellerAsync(w, "otra");
        var order = await RequestedAs(w, seller, 4m);
        var before = await w.StateAsync();

        // 2026-12-30: quien no la puede ver (sin sales.viewall) no lee sus datos: 404, como el detalle
        await Assert.ThrowsAsync<NotFoundException>(() => As(w, other, s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default)));
        var viewer = await SellerAsync(w, "oficina");
        await w.ExecAsync($"INSERT dbo.UserPermission (UserId, TenantId, PermissionId) SELECT {viewer}, {w.TenantId}, PermissionId FROM dbo.Permission WHERE Code = '{PermissionCatalog.SalesViewAll}'");
        var options = await As(w, viewer, s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default));
        Assert.False(options.IsOwner);
        Assert.Equal((null, null, SalesOwnOrderRules.NotOwner), (options.DeleteAction, options.ModifyAction, options.DeleteBlockedReason));
        var del = await Assert.ThrowsAsync<ForbiddenException>(() => As(w, other, s => s.Get<SalesOrderService>().DeleteOwnAsync(order.PublicId, default)));
        Assert.Equal(SalesOwnOrderRules.NotOwner, del.Message);
        var line = order.Lines[0].Id;
        var mod = await Assert.ThrowsAsync<ForbiddenException>(() => As(w, other, s => s.Get<SalesOrderChangeService>().CreateOwnAsync(order.PublicId, QtyReq(line, 2m), default)));
        Assert.Equal(SalesOwnOrderRules.NotOwner, mod.Message);
        Assert.Equal(before, await w.StateAsync());
    }

    [SqlServerFact]
    public async Task Once_picked_the_owner_can_neither_change_nor_delete_and_nothing_changes()
    {
        var w = await fx.NewWorldAsync("Mis pedidos: recolectado");
        var seller = await SellerAsync(w, "vendedor");
        var order = await RequestedAs(w, seller, 5m);
        var line = order.Lines[0].Id;
        await w.DispatchAsync(order.PublicId, line, 2m);   // el almacén recolecta (lo hace el administrador)
        var before = await w.StateAsync();

        var options = await As(w, seller, s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default));
        Assert.Equal((null, null, SalesOwnOrderRules.Collected, SalesOwnOrderRules.Collected),
            (options.DeleteAction, options.ModifyAction, options.DeleteBlockedReason, options.ModifyBlockedReason));
        var del = await Assert.ThrowsAsync<StatusRuleException>(() => As(w, seller, s => s.Get<SalesOrderService>().DeleteOwnAsync(order.PublicId, default)));
        Assert.Equal(SalesOwnOrderRules.Collected, del.Message);
        var mod = await Assert.ThrowsAsync<StatusRuleException>(() => As(w, seller, s => s.Get<SalesOrderChangeService>().CreateOwnAsync(order.PublicId, QtyReq(line, 5m), default)));
        Assert.Equal(SalesOwnOrderRules.Collected, mod.Message);
        Assert.Equal(before, await w.StateAsync());
    }

    [SqlServerFact]
    public async Task The_owner_changes_a_quantity_without_sales_modify_and_the_pack_rule_still_applies()
    {
        var w = await fx.NewWorldAsync("Mis pedidos: cambiar");
        var seller = await SellerAsync(w, "vendedor");
        var order = await RequestedAs(w, seller, 6m);
        var line = order.Lines[0].Id;

        // la ruta de la oficina (sales.modify) le sigue diciendo que no
        await Assert.ThrowsAsync<ForbiddenException>(() => As(w, seller, s => s.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, QtyReq(line, 4m), default)));

        var options = await As(w, seller, s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default));
        var applied = await As(w, seller, s => s.Get<SalesOrderChangeService>().CreateOwnAsync(order.PublicId, QtyReq(line, 4m, options.RowVersion), default));
        Assert.False(applied.Item.IsPending);
        Assert.Equal(Who, applied.Item.AuthorizedByName);
        Assert.Equal(SalesChangeChannels.InPerson, applied.Item.Channel);
        Assert.Equal(4m, (await w.GetAsync(order.PublicId)).Lines[0].QtyOrdered);
        Assert.Equal(4m, await ReservedAsync(w));   // bajó lo reservado
        await w.AssertInvariantsAsync(50m);

        // el RowVersion viejo: 409 (la orden cambió mientras se editaba)
        await Assert.ThrowsAsync<ConflictException>(() => As(w, seller, s => s.Get<SalesOrderChangeService>().CreateOwnAsync(order.PublicId, QtyReq(line, 3m, options.RowVersion), default)));

        // el producto se vende solo por paquete de 6: 7 no es múltiplo (mismo mensaje que en el pedido)
        await w.ExecAsync($"UPDATE dbo.Product SET SellByPack = 1, SalePackQty = 6 WHERE ProductId = {w.Products[0].Id}");
        var withPack = await As(w, seller, s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default));
        Assert.Equal(6m, withPack.Lines[0].PackQty);
        var bad = await Assert.ThrowsAsync<ValidationException>(() => As(w, seller, s => s.Get<SalesOrderChangeService>().CreateOwnAsync(order.PublicId, QtyReq(line, 7m), default)));
        Assert.Contains(SalesPackRules.NotMultiple(w.Products[0].Sku, 6m), bad.Errors!.Values.SelectMany(v => v));

        // sin quién lo pidió: el 400 de la modificación
        var noWho = await Assert.ThrowsAsync<ValidationException>(() => As(w, seller, s => s.Get<SalesOrderChangeService>().CreateOwnAsync(order.PublicId,
            QtyReq(line, 6m) with { AuthorizedByName = " " }, default)));
        Assert.Equal(SalesChangeRules.AuthorizedByNameRequired, Assert.Single(noWho.Errors!["authorizedByName"]));
    }

    [SqlServerFact]
    public async Task With_second_approval_the_change_waits_and_deleting_withdraws_it()
    {
        var w = await fx.NewWorldAsync("Mis pedidos: aprobación");
        await w.ExecAsync($"UPDATE dbo.Tenant SET SalesChangeApprovalMode = N'{SalesChangeApprovalModes.Always}' WHERE TenantId = {w.TenantId}");
        var seller = await SellerAsync(w, "vendedor");
        var order = await RequestedAs(w, seller, 5m);
        var line = order.Lines[0].Id;

        var pending = await As(w, seller, s => s.Get<SalesOrderChangeService>().CreateOwnAsync(order.PublicId, QtyReq(line, 2m), default));
        Assert.True(pending.Item.IsPending);
        Assert.Equal(5m, (await w.GetAsync(order.PublicId)).Lines[0].QtyOrdered);   // no se aplicó nada

        var options = await As(w, seller, s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default));
        Assert.Equal((SalesOwnOrderActions.Cancel, (string?)null, SalesOwnOrderRules.PendingChange), (options.DeleteAction, options.ModifyAction, options.ModifyBlockedReason));
        var again = await Assert.ThrowsAsync<ConflictException>(() => As(w, seller, s => s.Get<SalesOrderChangeService>().CreateOwnAsync(order.PublicId, QtyReq(line, 3m), default)));
        Assert.Equal(SalesOwnOrderRules.PendingChange, again.Message);

        await As(w, seller, s => s.Get<SalesOrderService>().DeleteOwnAsync(order.PublicId, default));
        Assert.Equal(0, await w.CountAsync("SalesOrderChange", "IsPending = 1"));
        Assert.Equal(0m, await ReservedAsync(w));
    }
}
