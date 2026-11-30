using Teikem.Domain.Billing;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 249 — carreras de la modificación de una orden de venta contra despachar, facturar y empacar, con SQL Server REAL (base con los tres scripts de producción y el DI
/// real; se omite sin TEIKEM_TEST_SQLSERVER). Cada prueba es DETERMINISTA: la compuerta (<see cref="RaceGate"/>) pausa una petición justo antes de su candado de cabecera
/// (o de recolección), después de que planeó con la foto vieja; la prueba hace pasar a la otra petición completa (con su transacción real) y suelta la pausa. Así se
/// ejercita el orden exacto «A planeó, B confirmó, A toma el candado» sin depender del reloj. Al final se compara el estado COMPLETO (<see cref="RealOrdersKit.StateAsync"/>):
/// lo que perdió la carrera no deja nada. Las pruebas de «simultáneas» al final no pausan nada: lanzan las dos peticiones a la vez varias veces y exigen que nunca se
/// escape un error de SQL (interbloqueo) y que las invariantes del inventario se cumplan.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesOrderChangeRaceSqlTests(RealOrdersFixture fx)
{
    private const decimal Stock = 50m;
    private const decimal Big = 1000m;

    private static async Task<T> Timed<T>(Task<T> t) => await t.WaitAsync(TimeSpan.FromSeconds(120));
    private static async Task Timed(Task t) => await t.WaitAsync(TimeSpan.FromSeconds(120));

    // ---------------------------------------------------------------- modificar contra despachar

    [SqlServerFact]
    public async Task A_dispatch_that_commits_between_the_plan_and_the_lock_makes_the_modification_fail_with_409_and_leave_nothing()
    {
        var w = await fx.NewWorldAsync("Carrera: modificar contra despachar", stock: Stock);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;

        await using var mod = w.Scope();
        var pause = new Pause();
        mod.Gate.On(RaceGate.HeaderLock, pause.Action);   // la modificación planeó (sin recolecciones) y se detiene antes de su candado
        var task = Task.Run(() => mod.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m)), default));
        await pause.Reached;

        await w.DispatchAsync(order.PublicId, lineId, 4m);   // entre el plan y el candado: sale una recolección
        var afterDispatch = await w.StateAsync();
        pause.Release();

        var ex = await Assert.ThrowsAsync<ConflictException>(() => Timed(task));
        Assert.Equal(SalesOrderChangeService.OrderChangedConcurrently, ex.Message);
        Assert.Equal(afterDispatch, await w.StateAsync());   // ni modificación, ni líneas, ni historial, ni Kárdex de la perdedora
        Assert.Equal(0, await w.CountAsync("SalesOrderChange"));
        await w.AssertInvariantsAsync(Stock);
        // y la orden sigue siendo modificable: reintentando ahora planea con la recolección y gana
        var retry = await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m)));
        Assert.Equal(SalesOrderChangeStatuses.Applied, retry.Item.Status);
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_modification_that_commits_before_a_waiting_dispatch_makes_it_fail_with_409_when_it_asks_for_more_than_is_reserved()
    {
        var w = await fx.NewWorldAsync("Carrera: despachar contra modificar", stock: Stock);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;

        await using var dispatch = w.Scope();
        var pause = new Pause();
        dispatch.Gate.On(RaceGate.HeaderLock, pause.Action);   // el despacho (8 de 10 reservados) se detiene antes de su candado
        var task = Task.Run(() => RealOrdersKit.DispatchAsync(dispatch, order.PublicId, lineId, 8m));
        await pause.Reached;

        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m)));   // baja la reserva a 6
        var afterModify = await w.StateAsync();
        pause.Release();

        var ex = await Assert.ThrowsAsync<ConflictException>(() => Timed(task));
        Assert.Equal(SalesRules.DispatchMoreThanReserved(w.Products[0].Sku, 6m), ex.Message);
        Assert.Equal(afterModify, await w.StateAsync());   // el despacho perdedor no deja recolección ni salida de inventario
        await w.AssertInvariantsAsync(Stock);
        Assert.Equal(0, await w.CountAsync("PickBatch"));
    }

    [SqlServerFact]
    public async Task A_modification_that_commits_before_a_waiting_dispatch_lets_it_dispatch_what_is_still_reserved()
    {
        var w = await fx.NewWorldAsync("Carrera: despachar lo que queda", stock: Stock);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;

        await using var dispatch = w.Scope();
        var pause = new Pause();
        dispatch.Gate.On(RaceGate.HeaderLock, pause.Action);
        var task = Task.Run(() => RealOrdersKit.DispatchAsync(dispatch, order.PublicId, lineId, 5m));
        await pause.Reached;
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m)));
        pause.Release();

        var result = await Timed(task);
        var line = Assert.Single((await w.GetAsync(order.PublicId)).Lines);
        Assert.Equal((6m, 1m, 5m), (line.QtyOrdered, line.QtyReserved, line.QtyShipped));
        Assert.Equal(1, await w.CountAsync("PickBatch"));
        Assert.NotEqual(Guid.Empty, result.PickBatchPublicId);
        await w.AssertInvariantsAsync(Stock);
    }

    // ---------------------------------------------------------------- modificar contra empacar

    [SqlServerFact]
    public async Task A_pack_that_commits_between_the_plan_and_the_lock_blocks_the_modification_with_the_reopen_message_and_leaves_nothing()
    {
        var w = await fx.NewWorldAsync("Carrera: modificar contra empacar", stock: Stock);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        var batch = await w.DispatchAsync(order.PublicId, lineId, 4m);   // collected: bajar a 2 exige deshacer esta recolección (sin reabrir nada todavía)

        await using var mod = w.Scope();
        var pause = new Pause();
        mod.Gate.On(RaceGate.BatchLock, pause.Action);   // planeó con la recolección COLLECTED y se detiene antes de bloquearla
        var task = Task.Run(() => mod.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 2m)), default));
        await pause.Reached;

        await w.PackAsync(order.PublicId, batch.PickBatchPublicId);   // entre el plan y el candado: se empaca
        var afterPack = await w.StateAsync();
        pause.Release();

        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => Timed(task));
        Assert.Equal(SalesChangeRules.LineNeedsReopen(w.Products[0].Sku, batch.PickBatchNumber), ex.Message);
        Assert.Equal(afterPack, await w.StateAsync());   // la recolección sigue empacada, con su envío; nada deshecho
        Assert.Equal(0, await w.CountAsync("SalesOrderChange"));
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_pack_that_commits_between_the_plan_and_the_lock_changes_the_reopen_plan_so_the_modification_fails_with_409()
    {
        var w = await fx.NewWorldAsync("Carrera: reapertura por el empaque", stock: Stock);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        var batch = await w.DispatchAsync(order.PublicId, lineId, 4m);

        await using var mod = w.Scope();
        var pause = new Pause();
        mod.Gate.On(RaceGate.BatchLock, pause.Action);
        // pide reabrir «por si acaso»: el plan viejo no tenía nada que reabrir (la recolección estaba sin empacar)
        var task = Task.Run(() => mod.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, RealOrdersKit.Req(true, RealOrdersKit.Qty(lineId, 2m)), default));
        await pause.Reached;
        await w.PackAsync(order.PublicId, batch.PickBatchPublicId);
        var afterPack = await w.StateAsync();
        pause.Release();

        var ex = await Assert.ThrowsAsync<ConflictException>(() => Timed(task));
        Assert.Equal(SalesOrderChangeService.OrderChangedConcurrently, ex.Message);
        Assert.Equal(afterPack, await w.StateAsync());
        await w.AssertInvariantsAsync(Stock);
        // con el estado nuevo el reintento sí reabre y deshace
        var retry = await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(true, RealOrdersKit.Qty(lineId, 2m)));
        Assert.True(retry.ReopenedPack);
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_modification_that_undoes_the_batch_before_a_waiting_pack_makes_the_pack_fail_with_404_and_create_no_shipment()
    {
        var w = await fx.NewWorldAsync("Carrera: empacar contra modificar", stock: Stock);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        var batch = await w.DispatchAsync(order.PublicId, lineId, 4m);

        await using var pack = w.Scope();
        var pause = new Pause();
        pack.Gate.On(RaceGate.BatchLock, pause.Action);   // el empaque se detiene antes de bloquear la recolección
        var task = Task.Run(() => RealOrdersKit.PackAsync(pack, order.PublicId, batch.PickBatchPublicId));
        await pause.Reached;

        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 2m)));   // deshace la recolección (collected) y baja a 2
        var afterModify = await w.StateAsync();
        pause.Release();

        await Assert.ThrowsAsync<NotFoundException>(() => Timed(task));
        Assert.Equal(afterModify, await w.StateAsync());
        Assert.Equal(0, await w.CountAsync("TransportOrder"));   // el envío del empaque perdedor no quedó
        await w.AssertInvariantsAsync(Stock);
    }

    // ---------------------------------------------------------------- modificar contra facturar

    [SqlServerFact]
    public async Task With_ON_REQUEST_a_modification_that_commits_before_the_billing_lock_makes_the_invoice_use_the_new_quantity()
    {
        var w = await fx.NewWorldAsync("Carrera: facturar lo pedido contra modificar", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;

        await using var billing = w.Scope();
        var pause = new Pause();
        billing.Gate.On(RaceGate.HeaderLock, pause.Action);   // la corrida contó 10 por facturar y se detiene antes de bloquear
        var task = Task.Run(() => billing.Get<BillingService>().GenerateAsync(BillingPeriod(), default));
        await pause.Reached;
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m)));
        pause.Release();

        var run = await Timed(task);
        var invoice = await InvoiceOfAsync(w, run);
        Assert.Equal(6m, Assert.Single(invoice.Lines.Where(l => l.ChargeType == BillingCodes.ProductSale)).Quantity);   // lo pedido AHORA, no lo de la foto vieja
        var line = Assert.Single((await w.GetAsync(order.PublicId)).Lines);
        Assert.Equal(6m, line.QtyOrdered);
        Assert.Equal(6m, await w.ScalarAsync<decimal>($"SELECT QtyInvoiced FROM dbo.SalesOrderLine WHERE SalesOrderLineId = {lineId}"));
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task With_ON_REQUEST_a_modification_that_is_waiting_for_the_billing_run_sees_what_was_invoiced_and_does_not_go_below_it()
    {
        var w = await fx.NewWorldAsync("Carrera: modificar contra facturar lo pedido", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;

        await using var mod = w.Scope();
        var pause = new Pause();
        mod.Gate.On(RaceGate.HeaderLock, pause.Action);   // planeó una baja a 6 con la orden sin facturar
        var task = Task.Run(() => mod.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m)), default));
        await pause.Reached;

        await using (var billing = w.Scope()) await billing.Get<BillingService>().GenerateAsync(BillingPeriod(), default);   // factura las 10
        var afterBilling = await w.StateAsync();
        pause.Release();

        // la orden ya está facturada: la modificación no puede dejarla por debajo de lo facturado (el servidor lo bloquea con el candado puesto)
        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => Timed(task));
        Assert.Equal(SalesChangeRules.Billed, ex.Message);
        Assert.Equal(afterBilling, await w.StateAsync());
        Assert.Equal(0, await w.CountAsync("SalesOrderChange"));
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task With_ON_DISPATCH_a_billing_run_that_commits_between_the_plan_and_the_lock_blocks_undoing_the_invoiced_pick()
    {
        var w = await fx.NewWorldAsync("Carrera: facturar lo despachado contra modificar", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnDispatch);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        await w.DispatchAsync(order.PublicId, lineId, 4m);

        await using var mod = w.Scope();
        var pause = new Pause();
        mod.Gate.On(RaceGate.BatchLock, pause.Action);   // planeó deshacer la recolección (sin facturar) para bajar a 2
        var task = Task.Run(() => mod.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 2m)), default));
        await pause.Reached;

        await using (var billing = w.Scope()) await billing.Get<BillingService>().GenerateAsync(BillingPeriod(), default);   // factura las 4 despachadas
        var afterBilling = await w.StateAsync();
        pause.Release();

        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => Timed(task));
        Assert.Equal(SalesChangeRules.Billed, ex.Message);
        Assert.Equal(afterBilling, await w.StateAsync());   // lo facturado no se deshizo: la recolección y el inventario siguen donde estaban
        await w.AssertInvariantsAsync(Stock);
    }

    // ---------------------------------------------------------------- simultáneas de verdad (sin compuerta)

    [SqlServerFact]
    public async Task Simultaneous_modification_and_dispatch_never_deadlock_and_keep_the_inventory_invariants()
    {
        var w = await fx.NewWorldAsync("Simultáneas: modificar y despachar", stock: Big);
        for (var round = 0; round < 6; round++)
        {
            var order = await w.OrderAsync((0, 10m));
            var lineId = order.Lines[0].Id;
            var (mod, dis) = await RunTogetherAsync(
                () => w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m))),
                () => w.DispatchAsync(order.PublicId, lineId, 6m));
            AssertAllowed(mod);
            AssertAllowed(dis);
            Assert.True(mod.Error is null || dis.Error is null, "Alguna de las dos debe ganar.");
            await w.AssertInvariantsAsync(Big);
        }
    }

    [SqlServerFact]
    public async Task Simultaneous_modification_and_billing_never_deadlock_and_never_invoice_more_than_was_ordered()
    {
        var w = await fx.NewWorldAsync("Simultáneas: modificar y facturar", stock: Big);
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        for (var round = 0; round < 6; round++)
        {
            var order = await w.OrderAsync((0, 10m));
            var lineId = order.Lines[0].Id;
            var (mod, bill) = await RunTogetherAsync(
                () => w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 6m))),
                async () => { await using var s = w.Scope(); return await s.Get<BillingService>().GenerateAsync(BillingPeriod(), default); });
            AssertAllowed(mod);
            AssertAllowed(bill);
            Assert.True(mod.Error is null || bill.Error is null, "Alguna de las dos debe ganar.");
            await w.AssertInvariantsAsync(Big);
            Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesOrderLine WHERE TenantId = {w.TenantId} AND QtyInvoiced > QtyOrdered"));
        }
    }

    [SqlServerFact]
    public async Task Simultaneous_modification_and_pack_never_deadlock_and_keep_the_inventory_invariants()
    {
        var w = await fx.NewWorldAsync("Simultáneas: modificar y empacar", stock: Big);
        for (var round = 0; round < 6; round++)
        {
            var order = await w.OrderAsync((0, 10m));
            var lineId = order.Lines[0].Id;
            var batch = await w.DispatchAsync(order.PublicId, lineId, 4m);
            var (mod, pack) = await RunTogetherAsync(
                () => w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 2m))),
                async () => { await w.PackAsync(order.PublicId, batch.PickBatchPublicId); return 0; });
            AssertAllowed(mod);
            AssertAllowed(pack);
            Assert.True(mod.Error is null || pack.Error is null, "Alguna de las dos debe ganar.");
            await w.AssertInvariantsAsync(Big);
        }
    }

    // ---------------------------------------------------------------- ayudas

    private static BillingRunRequest BillingPeriod()
        => new(PeriodStart: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-2)), PeriodEnd: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(2)));

    private static async Task<InvoiceDto> InvoiceOfAsync(RealWorld w, BillingRunDto run)
    {
        await using var s = w.Scope();
        return await s.Get<BillingService>().GetInvoiceAsync(run.Invoices[0].PublicId, default);
    }

    /// <summary>Lanza las dos escrituras a la vez (con una barrera) y devuelve lo que pasó en cada una.</summary>
    private static async Task<(Outcome<A>, Outcome<B>)> RunTogetherAsync<A, B>(Func<Task<A>> first, Func<Task<B>> second)
    {
        using var start = new ManualResetEventSlim(false);
        var t1 = Task.Run(async () => { start.Wait(); return await first(); });
        var t2 = Task.Run(async () => { start.Wait(); return await second(); });
        start.Set();
        return (await Outcome<A>.OfAsync(t1), await Outcome<B>.OfAsync(t2));
    }

    private sealed record Outcome<T>(T? Value, Exception? Error)
    {
        public static async Task<Outcome<T>> OfAsync(Task<T> t)
        {
            try { return new Outcome<T>(await t.WaitAsync(TimeSpan.FromSeconds(120)), null); }
            catch (Exception ex) { return new Outcome<T>(default, ex); }
        }
    }

    /// <summary>Solo vale haber ganado o haber perdido con un error de DOMINIO (409, 422, 400, 404): nunca un error de SQL (interbloqueo, tiempo de espera, FK).</summary>
    private static void AssertAllowed<T>(Outcome<T> o)
    {
        if (o.Error is null) return;
        Assert.True(o.Error is TeikemException, "La perdedora debe fallar con un error de dominio y no con SQL: " + o.Error);
    }
}
