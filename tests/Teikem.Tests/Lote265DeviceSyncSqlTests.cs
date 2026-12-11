using Teikem.Domain.Constants;
using Teikem.Domain.Fleet;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 265 — lo que la pistola necesita para despachar POR ORDEN, contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se omite sin
/// TEIKEM_TEST_SQLSERVER): GET /sync/sales-orders trae la zona y el nivel, el día de despacho, el lugar en el tablero (el MISMO orden que el tablero de la web, contado entre todas las
/// abiertas del almacén aunque se pida por páginas, sin mezclar compañías y sin las que esperan la aprobación del cliente), urgente y el número del documento de despacho impreso. Sin SQL nuevo: todo sale de las columnas de los
/// Lotes 263 y 264. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote265DeviceSyncSqlTests(RealOrdersFixture fx)
{
    private static async Task<SalesOrderDto> RequestedAsync(RealWorld w, bool pickup = false, bool urgent = false)
    {
        await using var s = w.Scope();
        var svc = s.Get<SalesOrderService>();
        var draft = await svc.CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId,
            ConsigneePublicId: pickup ? null : w.ConsigneePublicId, Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 1m) }, IsUrgent: urgent,
            DeliveryMode: pickup ? SalesDeliveryModes.Pickup : SalesDeliveryModes.Delivery), default);
        return await svc.RequestAsync(draft.PublicId, new SalesOrderRequestRequest(), default);
    }

    private static Task EnableWmsAsync(RealWorld w)
        => w.ExecAsync($"IF NOT EXISTS (SELECT 1 FROM dbo.TenantModule WHERE TenantId = {w.TenantId} AND ModuleKey = N'{ModuleKeys.WmsLotSerial}') INSERT dbo.TenantModule (TenantId, ModuleKey, IsEnabled) VALUES ({w.TenantId}, N'{ModuleKeys.WmsLotSerial}', 1)");

    private static async Task<IReadOnlyList<SyncSalesOrderDto>> SyncAllAsync(RealWorld w, int take = 500)
    {
        var all = new List<SyncSalesOrderDto>();
        string? cursor = null;
        do
        {
            await using var s = w.Scope();
            var page = await s.Get<SyncService>().SalesOrdersAsync(new SyncQuery(Cursor: cursor, Take: take, WarehousePublicId: w.WarehousePublicId), default);
            all.AddRange(page.Items);
            cursor = page.NextCursor;
        } while (cursor is not null);
        return all;
    }

    [SqlServerFact]
    public async Task The_device_heartbeat_and_enroll_carry_the_company_sales_dispatch_mode()
    {
        var w = await fx.NewWorldAsync("L265 latido", products: 1);
        await EnableWmsAsync(w);   // el aparato solo se registra en una compañía con el módulo WMS
        DeviceEnrolledDto enrolled;
        await using (var s = w.Scope())
        {
            var created = await s.Get<DeviceService>().CreateAsync(new DeviceCreateRequest("AP-265", null, null, null, null), default);
            enrolled = await s.Get<DeviceService>().EnrollAsync(new DeviceEnrollRequest(created.EnrollCode, "TC52", "1.0.0"), default);
        }
        Assert.Equal("BATCH", enrolled.SalesDispatchMode);   // por omisión (columna NOT NULL DEFAULT 'BATCH' del Lote 263)

        async Task<DeviceHeartbeatDto> BeatAsync()
        {
            await using var s = w.Scope();
            return await s.Get<DeviceService>().HeartbeatAsync(new HeartbeatRequest(enrolled.DevicePublicId, enrolled.DeviceSecret, "1.0.1"), default);
        }
        Assert.Equal(("BATCH", "FREE", true), ((await BeatAsync()).SalesDispatchMode, (await BeatAsync()).ReceiptRequirement, (await BeatAsync()).IsActive));
        await w.ExecAsync($"UPDATE dbo.Tenant SET SalesDispatchMode = 'ORDER' WHERE TenantId = {w.TenantId}");
        Assert.Equal("ORDER", (await BeatAsync()).SalesDispatchMode);
        await w.ExecAsync($"UPDATE dbo.Tenant SET SalesDispatchMode = 'BATCH' WHERE TenantId = {w.TenantId}");
        Assert.Equal("BATCH", (await BeatAsync()).SalesDispatchMode);
    }

    [SqlServerFact]
    public async Task The_sync_brings_zone_day_board_rank_urgency_and_the_dispatch_document_in_the_web_board_order()
    {
        var w = await fx.NewWorldAsync("L265 sync", products: 1);
        var other = await fx.NewWorldAsync("L265 sync otra", products: 1);
        // nivel ISLA con corte 00:00 (todo lo de hoy sale el siguiente día hábil) y la zona PONCE por pueblo (el consignatario del mundo está en Ponce)
        await using (var s = w.Scope())
        {
            var isla = await s.Get<ZoneGroupService>().CreateAsync(new ZoneGroupRequest("ISLA", "Isla") { CutoffTime = "00:00" }, default);
            var zones = s.Get<DispatchZoneService>();
            var ponce = await zones.CreateAsync(new DispatchZoneRequest("PONCE", "Ponce", isla.Id), default);
            await zones.AddMemberAsync(ponce.Id, new DispatchZoneMemberRequest(ZoneMatchTypes.Municipality, "Ponce"), default);
        }
        await w.ExecAsync($"UPDATE dbo.Tenant SET WorkDaysMask = 127 WHERE TenantId = {w.TenantId}");
        var isla1 = await RequestedAsync(w);                         // a Ponce: sale después
        var pickup = await RequestedAsync(w, pickup: true);          // sin zona: sale hoy
        var urgent = await RequestedAsync(w, pickup: true, urgent: true);
        await RequestedAsync(other, pickup: true, urgent: true);     // otra compañía: nunca cuenta para el lugar
        var waiting = await RequestedAsync(w, pickup: true, urgent: true);   // espera la aprobación del cliente: no está en el tablero, así que no tiene lugar
        await w.ExecAsync($"UPDATE dbo.SalesOrder SET AwaitingClientApproval = 1 WHERE PublicId = '{waiting.PublicId}'");
        await EnableWmsAsync(w);
        string dsp;
        await using (var s = w.Scope())
            dsp = (await s.Get<SalesDispatchService>().PrintAsync(new SalesDispatchDocumentsRequest(new[] { pickup.PublicId }), default)).Single().Number;

        var items = await SyncAllAsync(w);
        var byId = items.ToDictionary(i => i.PublicId);
        Assert.Equal(4, items.Count);
        // la que espera la aprobación llega (activa, para que la pistola la cuente y avise si la escanean) pero SIN lugar: el urgente de ella no corre a nadie
        Assert.Equal((true, true, (int?)null), (byId[waiting.PublicId].IsActive, byId[waiting.PublicId].AwaitingClientApproval, byId[waiting.PublicId].BoardRank));
        var row = byId[isla1.PublicId];
        Assert.Equal(("PONCE", "ISLA", 3), (row.DispatchZoneCode, row.ZoneGroupCode, row.BoardRank));
        DateOnly today;
        await using (var s = w.Scope()) today = s.Get<ITenantClock>().Today;
        Assert.True(row.DispatchDate > today);   // «Más tarde» en la pistola
        Assert.Equal((null, null, today, 2, dsp), (byId[pickup.PublicId].DispatchZoneCode, byId[pickup.PublicId].ZoneGroupCode, byId[pickup.PublicId].DispatchDate, byId[pickup.PublicId].BoardRank, byId[pickup.PublicId].DispatchDocumentNumber));
        Assert.StartsWith("DSP-", dsp);
        Assert.Equal((1, true, (string?)null), (byId[urgent.PublicId].BoardRank, byId[urgent.PublicId].IsUrgent, byId[urgent.PublicId].DispatchDocumentNumber));

        // el mismo orden que el tablero de la web (hoy y después, uno tras otro)
        SalesDispatchBoardDto board;
        await using (var s = w.Scope())
            board = await s.Get<SalesDispatchService>().BoardAsync(w.WarehousePublicId, null, null, null, false, false, null, null, 0, 0, default);
        Assert.Equal(board.Today.Concat(board.Later).Select(b => b.PublicId).ToArray(), items.Where(i => i.BoardRank != null).OrderBy(i => i.BoardRank).Select(i => i.PublicId).ToArray());
        Assert.DoesNotContain(waiting.PublicId, board.Today.Concat(board.Later).Select(b => b.PublicId));

        // por páginas de una en una, el lugar sigue siendo el de todas (no el de la página)
        var paged = await SyncAllAsync(w, take: 1);
        Assert.Equal(items.Select(i => (i.PublicId, i.BoardRank)).OrderBy(x => x.BoardRank), paged.Select(i => (i.PublicId, i.BoardRank)).OrderBy(x => x.BoardRank));

        // despachada del todo: sale como no activa (con since) y sin lugar; las demás se recorren
        await using (var s = w.Scope())
            await s.Get<SalesOrderService>().DispatchAsync(urgent.PublicId, new SalesDispatchRequest(new[] { new SalesDispatchLineRequest(urgent.Lines[0].Id, 1m) }), default);
        await using (var s = w.Scope())
        {
            var delta = await s.Get<SyncService>().SalesOrdersAsync(new SyncQuery(Since: DateTime.UtcNow.AddMinutes(-10), WarehousePublicId: w.WarehousePublicId), default);
            var gone = delta.Items.Single(i => i.PublicId == urgent.PublicId);
            Assert.Equal((false, (int?)null), (gone.IsActive, gone.BoardRank));
            Assert.Equal((1, 2), (delta.Items.Single(i => i.PublicId == pickup.PublicId).BoardRank, delta.Items.Single(i => i.PublicId == isla1.PublicId).BoardRank));
        }

        // la otra compañía solo ve lo suyo, con su propio lugar 1
        var foreign = Assert.Single(await SyncAllAsync(other));
        Assert.Equal(1, foreign.BoardRank);
    }
}
