using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 249 — reabrir una MAESTRA (recolección maestra empacada: varias recolecciones, un solo envío) DESDE el servicio de modificaciones, con SQL Server real (se omite sin
/// TEIKEM_TEST_SQLSERVER). La maestra nace con la unión real de dos recolecciones de la misma orden (<c>JoinOrderShipmentAsync</c>) y se empaca con el empaque real (envío y cotización
/// reales). Se prueba: que la modificación con «Reabrir el empaque» da de baja el envío y devuelve las recolecciones a COLLECTED, que la maestra se queda con lo que no se
/// deshizo y que la maestra que se queda SIN recolecciones activas se da de baja (IsActive = 0), con el inventario de vuelta, las reservas y las invariantes.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesOrderChangeMasterReopenSqlTests(RealOrdersFixture fx)
{
    private const decimal Stock = 50m;

    private sealed record Master(RealWorld W, SalesOrderDto Order, int LineId, SalesDispatchResultDto B1, SalesDispatchResultDto B2, PickGroupDto Group);

    /// <summary>Una orden de 10 con dos recolecciones de 3 unidades unidas en una maestra y empacada (un solo envío).</summary>
    private async Task<Master> PackedMasterAsync(string name)
    {
        var w = await fx.NewWorldAsync(name, stock: Stock);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        var b1 = await w.DispatchAsync(order.PublicId, lineId, 3m);
        var b2 = await w.DispatchAsync(order.PublicId, lineId, 3m);
        var group = await w.JoinAsync(b2.PickBatchPublicId, b1.PickBatchPublicId);
        await w.PackGroupAsync(group.PublicId);
        return new Master(w, order, lineId, b1, b2, group);
    }

    [SqlServerFact]
    public async Task The_master_is_built_with_the_real_services_before_any_modification()
    {
        var m = await PackedMasterAsync("Maestra: armado");
        Assert.Equal(2, await m.W.CountAsync("PickBatch", $"PickGroupId = {m.Group.Id} AND IsActive = 1"));
        Assert.Equal(1, await m.W.CountAsync("TransportOrder", "IsActive = 1"));
        Assert.Equal(1, await m.W.CountAsync("PickGroup", "IsActive = 1 AND TransportOrderId IS NOT NULL"));
        await m.W.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_packed_master_needs_the_reopen_flag_and_the_message_names_its_number()
    {
        var m = await PackedMasterAsync("Maestra: pide reabrir");
        var before = await m.W.StateAsync();

        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => m.W.ModifyAsync(m.Order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(m.LineId, 5m))));
        Assert.Equal(SalesChangeRules.LineNeedsReopen(m.W.Products[0].Sku, m.Group.Number), ex.Message);
        Assert.Equal(before, await m.W.StateAsync());
    }

    [SqlServerFact]
    public async Task Reopening_a_master_and_undoing_one_pick_leaves_the_master_with_the_other_collected()
    {
        var m = await PackedMasterAsync("Maestra: deshacer una");
        var shipmentsBefore = await m.W.CountAsync("TransportOrder", "IsActive = 1");
        Assert.Equal(1, shipmentsBefore);

        var dto = await m.W.ModifyAsync(m.Order.PublicId, RealOrdersKit.Req(true, RealOrdersKit.Qty(m.LineId, 5m)));   // 6 salidas: una recolección (3) sobra

        Assert.Equal((SalesOrderChangeStatuses.Applied, true, 1), (dto.Item.Status, dto.ReopenedPack, dto.ReversedBatchCount));
        Assert.Equal(new[] { m.Group.Number }, dto.Effects!.ReopenedPacks);   // se reabrió la MAESTRA (con el número que ya veía el cliente)
        var undone = Assert.Single(dto.Effects.ReversedBatches);
        Assert.Contains(undone, new[] { m.B1.PickBatchNumber, m.B2.PickBatchNumber });

        // el envío se dio de baja, la maestra queda sin envío pero ACTIVA con la recolección que sobrevivió, ya COLLECTED
        Assert.Equal(0, await m.W.CountAsync("TransportOrder", "IsActive = 1"));
        Assert.Equal(1, await m.W.CountAsync("PickGroup", $"PickGroupId = {m.Group.Id} AND IsActive = 1 AND TransportOrderId IS NULL AND PackedAtUtc IS NULL"));
        Assert.Equal(1, await m.W.CountAsync("PickBatch", $"PickGroupId = {m.Group.Id} AND IsActive = 1 AND TransportOrderId IS NULL"));
        Assert.Equal(1, await m.W.CountAsync("PickBatch", $"PickGroupId = {m.Group.Id} AND IsActive = 0"));
        Assert.Equal("COLLECTED", await m.W.ScalarAsync<string>($"SELECT s.InternalCode FROM dbo.PickBatch b JOIN dbo.StatusCode s ON s.StatusCodeId = b.StatusCodeId WHERE b.TenantId = {m.W.TenantId} AND b.PickGroupId = {m.Group.Id} AND b.IsActive = 1"));
        var line = Assert.Single((await m.W.GetAsync(m.Order.PublicId)).Lines);
        Assert.Equal((5m, 3m, 2m), (line.QtyOrdered, line.QtyShipped, line.QtyReserved));
        await m.W.AssertInvariantsAsync(Stock);
        // la maestra, ya reabierta, se vuelve a empacar con su mismo número
        var repacked = await m.W.PackGroupAsync(m.Group.PublicId);
        Assert.Equal(m.Group.Number, repacked.Group.Number);
        await m.W.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task Undoing_every_pick_of_a_reopened_master_deactivates_the_empty_master_and_returns_the_inventory()
    {
        var m = await PackedMasterAsync("Maestra: vaciarla");

        var dto = await m.W.ModifyAsync(m.Order.PublicId, RealOrdersKit.Req(true, RealOrdersKit.Qty(m.LineId, 2m)));   // 2 < 3: no queda ninguna de las dos recolecciones

        Assert.Equal((true, 2), (dto.ReopenedPack, dto.ReversedBatchCount));
        Assert.Equal(new[] { m.Group.Number }, dto.Effects!.ReopenedPacks);
        Assert.Equal(2, dto.Effects.ReversedBatches.Count);
        Assert.Equal(0, await m.W.CountAsync("PickBatch", $"PickGroupId = {m.Group.Id} AND IsActive = 1"));
        Assert.Equal(1, await m.W.CountAsync("PickGroup", $"PickGroupId = {m.Group.Id} AND IsActive = 0"));   // la maestra vacía se dio de baja
        Assert.Equal(0, await m.W.CountAsync("TransportOrder", "IsActive = 1"));
        var line = Assert.Single((await m.W.GetAsync(m.Order.PublicId)).Lines);
        Assert.Equal((2m, 0m, 2m), (line.QtyOrdered, line.QtyShipped, line.QtyReserved));
        // el inventario volvió completo a su posición: 50 en mano, solo 2 reservadas
        Assert.Equal((Stock, 2m), (await m.W.ScalarAsync<decimal>($"SELECT QtyOnHand FROM dbo.StockBalance WHERE TenantId = {m.W.TenantId} AND ProductId = {m.W.Products[0].Id}"),
            await m.W.ScalarAsync<decimal>($"SELECT QtyReserved FROM dbo.StockBalance WHERE TenantId = {m.W.TenantId} AND ProductId = {m.W.Products[0].Id}")));
        await m.W.AssertInvariantsAsync(Stock);
        // la orden sigue siendo normal: se despacha lo que queda sin tropezar con la maestra vieja
        await m.W.DispatchAsync(m.Order.PublicId, m.LineId, 2m);
        await m.W.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_failure_after_reopening_the_master_and_undoing_its_picks_leaves_the_master_packed_with_its_shipment()
    {
        var m = await PackedMasterAsync("Maestra: atomicidad");
        var before = await m.W.StateAsync();

        await using var s = m.W.Scope();
        s.Gate.On(RaceGate.FinalChangeUpdate, RealOrdersKit.Boom());
        var ex = await Assert.ThrowsAnyAsync<Exception>(() => s.Get<SalesOrderChangeService>().CreateAsync(m.Order.PublicId, RealOrdersKit.Req(true, RealOrdersKit.Qty(m.LineId, 2m)), default));
        Assert.True(RealOrdersKit.IsBoom(ex), ex.ToString());

        Assert.Equal(before, await m.W.StateAsync());
        Assert.Equal(1, await m.W.CountAsync("PickGroup", $"PickGroupId = {m.Group.Id} AND IsActive = 1 AND TransportOrderId IS NOT NULL"));
        Assert.Equal(1, await m.W.CountAsync("TransportOrder", "IsActive = 1"));
        Assert.Equal(2, await m.W.CountAsync("PickBatch", $"PickGroupId = {m.Group.Id} AND IsActive = 1"));
        await m.W.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_shipment_that_already_left_blocks_reopening_the_master_and_changes_nothing()
    {
        var m = await PackedMasterAsync("Maestra: el envío ya salió");
        // el envío sale de su etapa inicial (lo recoge el chofer): ya no se reabre
        await m.W.ExecAsync($"""
            UPDATE t SET StatusCodeId = (SELECT TOP 1 StatusCodeId FROM dbo.StatusCode WHERE Entity = N'OrderStatus' AND IsInitial = 0 AND InternalCode = N'IN_TRANSIT')
            FROM dbo.TransportOrder t WHERE t.TenantId = {m.W.TenantId}
            """);
        var before = await m.W.StateAsync();

        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => m.W.ModifyAsync(m.Order.PublicId, RealOrdersKit.Req(true, RealOrdersKit.Qty(m.LineId, 5m))));
        Assert.Equal(SalesChangeRules.BelowLeft(m.W.Products[0].Sku, 5m, 6m), ex.Message);   // lo que ya salió no se deshace
        Assert.Equal(before, await m.W.StateAsync());
        await m.W.AssertInvariantsAsync(Stock);
    }
}
