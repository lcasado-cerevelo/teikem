using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 249 — ATOMICIDAD de la modificación bajo una transacción real de SQL Server (se omite sin TEIKEM_TEST_SQLSERVER): si algo falla a medio camino no queda NADA a medias.
/// La compuerta (<see cref="RaceGate"/>) hace fallar un comando concreto: el UPDATE final de la modificación (que guarda la foto real y pasa a APPLIED), que llega DESPUÉS de reabrir
/// el empaque, deshacer las recolecciones (el inventario vuelve a su posición) y aplicar las operaciones a las líneas. Después se compara el estado COMPLETO de la compañía
/// (<see cref="RealOrdersKit.StateAsync"/>: cabeceras, líneas, reservas, saldos, recolecciones, envíos, maestras, Kárdex, historial de estatus, modificaciones, facturas): tiene que
/// ser idéntico al de antes. Y la orden queda libre (sin candados colgados): el mismo cambio, sin la falla, se aplica.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesOrderChangeAtomicitySqlTests(RealOrdersFixture fx)
{
    private const decimal Stock = 50m;

    [SqlServerFact]
    public async Task A_failure_after_reopening_the_pack_undoing_the_pick_and_applying_the_lines_leaves_everything_as_it_was()
    {
        var w = await fx.NewWorldAsync("Atomicidad: reabrir y deshacer", stock: Stock);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        var batch = await w.DispatchAsync(order.PublicId, lineId, 4m);
        await w.PackAsync(order.PublicId, batch.PickBatchPublicId);
        var before = await w.StateAsync();
        Assert.Equal(1, await w.CountAsync("TransportOrder", "IsActive = 1"));

        await using var mod = w.Scope();
        // al llegar la falla (con una lectura sucia desde otra conexión) el trabajo ya estaba hecho DENTRO de la transacción: envío dado de baja, recolección deshecha, línea en 2
        var seen = (ActiveShipments: -1, CancelledBatches: -1, QtyOrdered: -1m);
        mod.Gate.On(RaceGate.FinalChangeUpdate, async () =>
        {
            seen = (await w.DirtyAsync<int>("SELECT COUNT(*) FROM dbo.TransportOrder WITH (NOLOCK) WHERE TenantId = " + w.TenantId + " AND IsActive = 1"),
                await w.DirtyAsync<int>("SELECT COUNT(*) FROM dbo.PickBatch WITH (NOLOCK) WHERE TenantId = " + w.TenantId + " AND IsActive = 0"),
                await w.DirtyAsync<decimal>("SELECT QtyOrdered FROM dbo.SalesOrderLine WITH (NOLOCK) WHERE SalesOrderLineId = " + lineId));
            await RealOrdersKit.Boom()();
        });
        var ex = await Assert.ThrowsAnyAsync<Exception>(() => mod.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, RealOrdersKit.Req(true, RealOrdersKit.Qty(lineId, 2m)), default));
        Assert.True(RealOrdersKit.IsBoom(ex), "Debía fallar con la falla simulada y no con otra cosa: " + ex);
        Assert.Equal((0, 1, 2m), seen);   // la prueba no es vacía: a medio camino SÍ había cambios sin confirmar

        Assert.Equal(before, await w.StateAsync());   // el envío sigue activo, la recolección empacada, la línea en 10, el inventario donde estaba, sin historial ni modificación
        Assert.Equal(1, await w.CountAsync("TransportOrder", "IsActive = 1"));
        Assert.Equal(0, await w.CountAsync("SalesOrderChange"));
        await w.AssertInvariantsAsync(Stock);

        // sin candados colgados ni residuos: el mismo cambio, sin la falla, se aplica completo
        var retry = await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(true, RealOrdersKit.Qty(lineId, 2m)));
        Assert.Equal((SalesOrderChangeStatuses.Applied, true, 1), (retry.Item.Status, retry.ReopenedPack, retry.ReversedBatchCount));
        var line = Assert.Single((await w.GetAsync(order.PublicId)).Lines);
        Assert.Equal((2m, 2m, 0m), (line.QtyOrdered, line.QtyReserved, line.QtyShipped));
        Assert.Equal(0, await w.CountAsync("TransportOrder", "IsActive = 1"));
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_failure_while_registering_a_plain_quantity_change_leaves_lines_reservations_and_history_untouched()
    {
        var w = await fx.NewWorldAsync("Atomicidad: cambio simple", stock: Stock);
        var order = await w.OrderAsync((0, 10m), (1, 5m));
        var before = await w.StateAsync();

        await using var mod = w.Scope();
        mod.Gate.On(RaceGate.FinalChangeUpdate, RealOrdersKit.Boom());
        var ex = await Assert.ThrowsAnyAsync<Exception>(() => mod.Get<SalesOrderChangeService>().CreateAsync(order.PublicId,
            RealOrdersKit.Req(false, RealOrdersKit.Qty(order.Lines[0].Id, 3m), RealOrdersKit.Qty(order.Lines[1].Id, 9m)), default));
        Assert.True(RealOrdersKit.IsBoom(ex), ex.ToString());
        Assert.Equal(before, await w.StateAsync());
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_failure_while_approving_a_pending_modification_leaves_it_pending_and_the_order_untouched()
    {
        var w = await fx.NewWorldAsync("Atomicidad: aprobar", stock: Stock);
        await w.ExecAsync($"UPDATE dbo.Tenant SET SalesChangeApprovalMode = N'ALWAYS' WHERE TenantId = {w.TenantId}");
        var approver = await w.AddUserAsync("aprobador");
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        var pending = await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m)));
        Assert.True(pending.Item.IsPending);
        var before = await w.StateAsync();

        await using (var s = w.Scope(approver))
        {
            s.Gate.On(RaceGate.FinalChangeUpdate, RealOrdersKit.Boom());
            var ex = await Assert.ThrowsAnyAsync<Exception>(() => s.Get<SalesOrderChangeService>().ApproveAsync(order.PublicId, pending.Item.PublicId, new SalesOrderChangeDecisionRequest(), default));
            Assert.True(RealOrdersKit.IsBoom(ex), ex.ToString());
        }
        Assert.Equal(before, await w.StateAsync());   // sigue pendiente, sin DecidedBy, la orden en 10
        Assert.Equal(1, await w.CountAsync("SalesOrderChange", "IsPending = 1 AND DecidedBy IS NULL"));

        // y se puede aprobar de verdad después
        await using (var s = w.Scope(approver))
        {
            var ok = await s.Get<SalesOrderChangeService>().ApproveAsync(order.PublicId, pending.Item.PublicId, new SalesOrderChangeDecisionRequest(), default);
            Assert.Equal(SalesOrderChangeStatuses.Applied, ok.Item.Status);
        }
        Assert.Equal(6m, Assert.Single((await w.GetAsync(order.PublicId)).Lines).QtyOrdered);
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task An_addition_without_enough_inventory_leaves_neither_the_change_record_nor_the_new_order()
    {
        var w = await fx.NewWorldAsync("Atomicidad: adición sin inventario", stock: Stock);
        var parent = await w.OrderAsync((0, 10m));
        var before = await w.StateAsync();
        var orders = await w.CountAsync("SalesOrder");

        await using var s = w.Scope();
        var req = new SalesOrderAdditionRequest(new[] { new SalesOrderLineRequest(w.Products[1].PublicId, Stock + 30m) }, null, RealOrdersKit.AuthorizedBy, null, null,
            SalesChangeChannels.Phone, null, RealOrdersKit.Reason);
        var ex = await Assert.ThrowsAnyAsync<TeikemException>(() => s.Get<SalesOrderChangeService>().CreateAdditionAsync(parent.PublicId, req, default));
        Assert.Equal(409, ex.StatusCode);   // InsufficientStock: «No alcanza el inventario…»

        Assert.Equal(before, await w.StateAsync());
        Assert.Equal(0, await w.CountAsync("SalesOrderChange"));    // el registro ADDITION se guarda ANTES de la hija: la transacción lo deshizo
        Assert.Equal(orders, await w.CountAsync("SalesOrder"));      // ni orden nueva
        Assert.Equal(0, await w.CountAsync("SalesOrder", "ParentSalesOrderId IS NOT NULL"));
        await w.AssertInvariantsAsync(Stock);

        // con backorder permitido la misma adición sí se crea, completa
        var ok = await w.ScopedAsync(sc => sc.Get<SalesOrderChangeService>().CreateAdditionAsync(parent.PublicId, req with { AllowBackorder = true }, default));
        Assert.Equal((SalesOrderChangeStatuses.Applied, SalesChangeKinds.Addition), (ok.Item.Status, ok.Item.Kind));
        Assert.Equal(orders + 1, await w.CountAsync("SalesOrder"));
    }

    [SqlServerFact]
    public async Task A_failure_creating_an_addition_after_its_child_order_was_written_removes_the_child_and_the_record()
    {
        var w = await fx.NewWorldAsync("Atomicidad: adición a medias", stock: Stock);
        var parent = await w.OrderAsync((0, 10m));
        var before = await w.StateAsync();

        await using var s = w.Scope();
        s.Gate.On(RaceGate.FinalChangeUpdate, RealOrdersKit.Boom());   // el UPDATE de la modificación que enlaza la hija (AdditionSalesOrderId, AfterJson…) llega al final
        var req = new SalesOrderAdditionRequest(new[] { new SalesOrderLineRequest(w.Products[1].PublicId, 4m) }, null, RealOrdersKit.AuthorizedBy, null, null,
            SalesChangeChannels.Phone, null, RealOrdersKit.Reason);
        var ex = await Assert.ThrowsAnyAsync<Exception>(() => s.Get<SalesOrderChangeService>().CreateAdditionAsync(parent.PublicId, req, default));
        Assert.True(RealOrdersKit.IsBoom(ex), ex.ToString());

        Assert.Equal(before, await w.StateAsync());   // la hija ya estaba escrita y solicitada (con su reserva): todo deshecho
        Assert.Equal(0, await w.CountAsync("SalesOrder", "ParentSalesOrderId IS NOT NULL"));
        await w.AssertInvariantsAsync(Stock);
    }
}
