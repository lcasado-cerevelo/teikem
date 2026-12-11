using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Teikem.Domain.Constants;
using Teikem.Domain.Fleet;
using Teikem.Domain.Notifications;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 264 — despacho por orden contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se omite sin
/// TEIKEM_TEST_SQLSERVER): la sección del lote dos veces; el tablero (hoy / después en el orden del despacho, filtros, sin mezclar compañías, sin las que esperan la
/// aprobación del cliente, una orden recolectada pasa a «Despachados»); las compuertas de módulo y permiso; el documento de despacho (número asignado UNA vez aunque se imprima a la vez, PrintCount, 400, 404,
/// 422; lotes de la reserva antes de recolectar y de la recolección después, precios y totales, recogida, backorder); el aviso al almacén (una vez por orden,
/// campana a quien puede recolectar y NINGÚN correo por omisión) y «Un solo correo para todos» (un solo envío y un solo renglón con un correo falso). Nunca hay
/// correo real: el correo de la prueba de grupo es un remitente falso en memoria.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote264SalesDispatchSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 264: Despacho por orden: tablero, documento de despacho";

    // ---------------------------------------------------------------- ayudantes

    private static List<string> SectionBatches()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 264 en logistica-db-update.sql.");
        return Regex.Split(SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal)), @"^\s*GO\s*$", RegexOptions.Multiline)
            .Select(b => b.Trim()).Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();
    }

    private static async Task RunSectionAsync(RealWorld w, int times)
    {
        await using var con = new SqlConnection(w.ConnectionString);
        await con.OpenAsync();
        var batches = SectionBatches();
        for (var i = 0; i < times; i++)
            foreach (var batch in batches)
            {
                await using var cmd = con.CreateCommand();
                cmd.CommandText = batch;
                await cmd.ExecuteNonQueryAsync();
            }
    }

    /// <summary>Una persona de la compañía (membresía ACTIVE) con un rol propio que solo tiene los permisos dados.</summary>
    private static async Task<int> UserAsync(RealWorld w, string name, params string[] permissions)
    {
        var userId = await w.AddUserAsync(name);
        var codes = permissions.Length == 0 ? "N'-'" : string.Join(", ", permissions.Select(p => $"N'{p}'"));
        await w.ExecAsync($"""
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {userId}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            DECLARE @role INT;
            INSERT dbo.Role (TenantId, Name, IsActive, IsSystem) VALUES ({w.TenantId}, N'Rol {name}', 1, 0);
            SET @role = SCOPE_IDENTITY();
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @role, PermissionId FROM dbo.Permission WHERE Code IN ({codes});
            INSERT dbo.UserRole (UserId, RoleId, TenantId) VALUES ({userId}, @role, {w.TenantId});
            """);
        return userId;
    }

    private static async Task<SalesOrderDto> DraftAsync(RealWorld w, bool pickup = false, bool urgent = false, params (int Product, decimal Qty)[] lines)
    {
        await using var s = w.Scope();
        var items = (lines.Length == 0 ? new[] { (0, 1m) } : lines).Select(l => new SalesOrderLineRequest(w.Products[l.Item1].PublicId, l.Item2)).ToList();
        return await s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId,
            ConsigneePublicId: pickup ? null : w.ConsigneePublicId, Lines: items, IsUrgent: urgent,
            DeliveryMode: pickup ? SalesDeliveryModes.Pickup : SalesDeliveryModes.Delivery), default);
    }

    private static async Task<SalesOrderDto> RequestAsync(RealWorld w, Guid order, bool allowBackorder = false)
    {
        await using var s = w.Scope();
        return await s.Get<SalesOrderService>().RequestAsync(order, new SalesOrderRequestRequest(AllowBackorder: allowBackorder), default);
    }

    private static async Task<SalesOrderDto> RequestedAsync(RealWorld w, bool pickup = false, bool urgent = false, params (int Product, decimal Qty)[] lines)
        => await RequestAsync(w, (await DraftAsync(w, pickup, urgent, lines)).PublicId);

    private static async Task DispatchAsync(RealWorld w, SalesOrderDto order, decimal? qtyOfFirstLine = null)
    {
        await using var s = w.Scope();
        var lines = qtyOfFirstLine is decimal q
            ? new[] { new SalesDispatchLineRequest(order.Lines[0].Id, q) }
            : order.Lines.Where(l => l.QtyReserved > 0m).Select(l => new SalesDispatchLineRequest(l.Id, l.QtyReserved)).ToArray();
        await s.Get<SalesOrderService>().DispatchAsync(order.PublicId, new SalesDispatchRequest(lines), default);
    }

    private static async Task<SalesOrderDto> GetAsync(RealWorld w, Guid order)
    {
        await using var s = w.Scope();
        return await s.Get<SalesOrderService>().GetAsync(order, default);
    }

    private static async Task<SalesDispatchBoardDto> BoardAsync(RealWorld w, Guid? warehouse = null, string? search = null, int[]? groups = null, int[]? zones = null,
        bool noZone = false, bool urgentOnly = false, DateOnly? from = null, DateOnly? to = null, int skip = 0, int take = 0, string? dispatchedSearch = null)
    {
        await using var s = w.Scope();
        return await s.Get<SalesDispatchService>().BoardAsync(warehouse, search, groups, zones, noZone, urgentOnly, from, to, skip, take, default, dispatchedSearch);
    }

    private static async Task<IReadOnlyList<SalesDispatchDocumentDto>> PrintAsync(RealWorld w, params Guid[] orders)
    {
        await using var s = w.Scope();
        return await s.Get<SalesDispatchService>().PrintAsync(new SalesDispatchDocumentsRequest(orders), default);
    }

    private static async Task<DateOnly> TodayAsync(RealWorld w)
    {
        await using var s = w.Scope();
        return s.Get<ITenantClock>().Today;
    }

    private static Guid[] Ids(IEnumerable<SalesDispatchBoardItemDto> items) => items.Select(i => i.PublicId).ToArray();

    /// <summary>Nivel ISLA con corte 00:00 (todo lo de hoy sale el siguiente día hábil) y la zona PONCE por pueblo (el consignatario del mundo está en Ponce).</summary>
    private static async Task<(int Group, int Zone)> IslaPonceAsync(RealWorld w)
    {
        await using var s = w.Scope();
        var isla = await s.Get<ZoneGroupService>().CreateAsync(new ZoneGroupRequest("ISLA", "Isla") { CutoffTime = "00:00" }, default);
        var zones = s.Get<DispatchZoneService>();
        var ponce = await zones.CreateAsync(new DispatchZoneRequest("PONCE", "Ponce", isla.Id), default);
        await zones.AddMemberAsync(ponce.Id, new DispatchZoneMemberRequest(ZoneMatchTypes.Municipality, "Ponce"), default);
        await w.ExecAsync($"UPDATE dbo.Tenant SET WorkDaysMask = 127 WHERE TenantId = {w.TenantId}");
        return (isla.Id, ponce.Id);
    }

    private static Task EnableLotModuleAsync(RealWorld w)
        => w.ExecAsync($"IF NOT EXISTS (SELECT 1 FROM dbo.TenantModule WHERE TenantId = {w.TenantId} AND ModuleKey = N'{ModuleKeys.WmsLotSerial}') INSERT dbo.TenantModule (TenantId, ModuleKey, IsEnabled) VALUES ({w.TenantId}, N'{ModuleKeys.WmsLotSerial}', 1)");

    private static Task<long> OutboxIdAsync(RealWorld w, Guid order)
        => w.ScalarAsync<long>($"SELECT NotificationOutboxId FROM dbo.NotificationOutbox WHERE TenantId = {w.TenantId} AND EventCode = N'{SalesEventCodes.OrderToDispatch}' AND DedupKey = N'{SalesDispatchNotice.DedupKey(order)}'");

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_without_changes()
    {
        var w = await fx.NewWorldAsync("L264 sección", products: 1);
        const string shape = """
            SELECT (SELECT COUNT(*) FROM sys.columns WHERE object_id IN (OBJECT_ID('dbo.SalesDispatchDocument'), OBJECT_ID('dbo.NotificationRuleChannel'))) * 1000
                 + (SELECT COUNT(*) FROM sys.objects WHERE parent_object_id = OBJECT_ID('dbo.SalesDispatchDocument')) * 10
                 + (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID('dbo.NumberSequence'))
            """;
        var before = await w.ScalarAsync<int>(shape);
        await RunSectionAsync(w, 2);
        Assert.Equal(before, await w.ScalarAsync<int>(shape));
        foreach (var c in new[] { "UQ_SalesDispatchDocument_Order", "UQ_SalesDispatchDocument_Number", "UQ_SalesDispatchDocument_PublicId", "FK_SalesDispatchDocument_Order",
                     "CK_SalesDispatchDocument_PrintCount", "DF_NotificationRuleChannel_SingleMessage" })
            Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM sys.objects WHERE name = '{c}'"));
        // el contador DISPATCHDOC entra en el CHECK; un tipo inventado no
        await w.ExecAsync($"INSERT dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue) VALUES ({w.TenantId}, 'DISPATCHDOC', NULL, '', 1)");
        await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"INSERT dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue) VALUES ({w.TenantId}, 'NOPE', NULL, '', 1)"));
        // las reglas que ya existían quedan con un correo por persona
        Assert.Equal(0, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.NotificationRuleChannel WHERE SingleMessage = 1 AND NotificationRuleId NOT IN (SELECT NotificationRuleId FROM dbo.NotificationRule WHERE ScopeKey = 'sales:to-dispatch')"));
    }

    // ---------------------------------------------------------------- tablero

    [SqlServerFact]
    public async Task The_board_splits_today_and_later_in_dispatch_order_with_one_filter_and_never_mixes_companies()
    {
        var w = await fx.NewWorldAsync("L264 tablero", products: 1);
        var other = await fx.NewWorldAsync("L264 tablero otra", products: 1);
        var (group, zone) = await IslaPonceAsync(w);
        var isla = await RequestedAsync(w);                          // a Ponce: Isla con corte 00:00 → sale después
        var pickup = await RequestedAsync(w, pickup: true);          // sin zona → hoy
        var urgent = await RequestedAsync(w, pickup: true, urgent: true);
        var draft = await DraftAsync(w, pickup: true);               // borrador: no entra
        var foreign = await RequestedAsync(other, pickup: true);     // otra compañía: nunca entra
        var waiting = await RequestedAsync(w, pickup: true);         // espera la aprobación del cliente: no sale a despacho (no entra)
        await w.ExecAsync($"UPDATE dbo.SalesOrder SET AwaitingClientApproval = 1 WHERE PublicId = '{waiting.PublicId}'");

        var b = await BoardAsync(w);
        Assert.Equal(await TodayAsync(w), b.CompanyToday);
        Assert.Equal(new[] { urgent.PublicId, pickup.PublicId }, Ids(b.Today));   // urgente primero; luego por día y solicitud
        Assert.Equal(new[] { isla.PublicId }, Ids(b.Later));
        Assert.Empty(b.Dispatched.Items);
        Assert.Equal((b.CompanyToday, b.CompanyToday), (b.From, b.To));
        var row = b.Later.Single();
        Assert.Equal(("PONCE", "ISLA", SalesDispatchDays.Later, true, SalesDeliveryModes.Delivery), (row.DispatchZoneCode, row.ZoneGroupCode, row.DispatchDay, row.AfterCutoff, row.DeliveryMode));
        Assert.Equal((1, 1m, 0m, "Farmacia Uno", "Ponce"), (row.LineCount, row.QtyReserved, row.QtyShipped, row.ClientName, row.ConsigneeCity));
        Assert.True(b.Today[0].IsUrgent);
        Assert.Null(b.Today[0].DispatchDocumentNumber);
        var all = Ids(b.Today.Concat(b.Later));
        Assert.DoesNotContain(draft.PublicId, all);
        Assert.DoesNotContain(foreign.PublicId, all);
        Assert.DoesNotContain(waiting.PublicId, all);
        Assert.DoesNotContain(waiting.PublicId, Ids((await BoardAsync(w, search: waiting.Number)).Today));
        Assert.DoesNotContain(isla.PublicId, Ids((await BoardAsync(other)).Today.Concat((await BoardAsync(other)).Later)));

        // un mismo filtro para las listas: buscador, solo urgentes, a dónde va
        Assert.Equal(new[] { pickup.PublicId }, Ids((await BoardAsync(w, search: pickup.Number)).Today));
        Assert.Empty((await BoardAsync(w, search: pickup.Number)).Later);
        Assert.Equal(new[] { urgent.PublicId }, Ids((await BoardAsync(w, urgentOnly: true)).Today));
        Assert.Empty((await BoardAsync(w, urgentOnly: true)).Later);
        var nz = await BoardAsync(w, noZone: true);
        Assert.Equal((2, 0), (nz.Today.Count, nz.Later.Count));
        Assert.Equal(new[] { isla.PublicId }, Ids((await BoardAsync(w, zones: new[] { zone })).Later));
        Assert.Empty((await BoardAsync(w, zones: new[] { zone })).Today);
        Assert.Equal(new[] { isla.PublicId }, Ids((await BoardAsync(w, groups: new[] { group })).Later));
        Assert.Equal(3, (await BoardAsync(w, warehouse: w.WarehousePublicId)).Today.Count + (await BoardAsync(w, warehouse: w.WarehousePublicId)).Later.Count);
        Assert.Equal(new[] { pickup.PublicId, urgent.PublicId }.OrderBy(x => x), Ids((await BoardAsync(w, search: "Farmacia", noZone: true)).Today).OrderBy(x => x));

        // el almacén de otra compañía no existe aquí (404); el rango al revés es 400
        var nf = await Assert.ThrowsAsync<NotFoundException>(() => BoardAsync(w, warehouse: other.WarehousePublicId));
        Assert.Equal(404, nf.StatusCode);
        var today = b.CompanyToday;
        var bad = await Assert.ThrowsAsync<ValidationException>(() => BoardAsync(w, from: today, to: today.AddDays(-1)));
        Assert.Equal(("La fecha inicial de «Despachados» no puede ser posterior a la final.", 400), (bad.Message, bad.StatusCode));
        Assert.True(bad.Errors!.ContainsKey("from"));
    }

    [SqlServerFact]
    public async Task A_collected_order_moves_to_dispatched_and_a_partial_one_stays_open_too()
    {
        var w = await fx.NewWorldAsync("L264 despachados", products: 2);
        var order = await RequestedAsync(w, pickup: true, lines: new[] { (0, 4m), (1, 2m) });
        var other = await RequestedAsync(w, pickup: true);

        await DispatchAsync(w, order, qtyOfFirstLine: 1m);   // parcial: sigue con reserva
        var b = await BoardAsync(w);
        Assert.Contains(order.PublicId, Ids(b.Today));
        var d = Assert.Single(b.Dispatched.Items);
        Assert.Equal((order.PublicId, SalesOrderStatuses.Partial, 1, 1), (d.PublicId, d.Status, d.PickBatchNumbers.Count, b.Dispatched.Total));
        Assert.Equal((5m, 1m), (d.QtyReserved, d.QtyShipped));
        Assert.NotNull(d.LastCollectedAtUtc);
        Assert.Equal(SalesDispatchDays.Today, d.DispatchDay);   // parcial: sigue abierta y sale hoy

        await DispatchAsync(w, await GetAsync(w, order.PublicId));   // todo lo demás: despachada
        await DispatchAsync(w, other);
        b = await BoardAsync(w);
        Assert.DoesNotContain(order.PublicId, Ids(b.Today.Concat(b.Later)));
        Assert.Empty(b.Today);
        Assert.Equal(2, b.Dispatched.Total);
        var shipped = b.Dispatched.Items.Single(i => i.PublicId == order.PublicId);
        Assert.Equal((SalesOrderStatuses.Shipped, 2, (string?)null), (shipped.Status, shipped.PickBatchNumbers.Count, shipped.DispatchDay));
        Assert.Equal(other.PublicId, b.Dispatched.Items[0].PublicId);   // la más reciente primero

        // paginado y rango: ayer no hay nada; la página de uno trae una y el total sigue en 2
        var page = await BoardAsync(w, take: 1, skip: 1);
        Assert.Equal((2, 1, 1), (page.Dispatched.Total, page.Dispatched.Items.Count, page.Dispatched.Take));
        Assert.Equal(order.PublicId, page.Dispatched.Items[0].PublicId);
        var yesterday = b.CompanyToday.AddDays(-1);
        Assert.Empty((await BoardAsync(w, from: yesterday, to: yesterday)).Dispatched.Items);
        // el filtro también aplica a «Despachados»
        Assert.Equal(new[] { other.PublicId }, Ids((await BoardAsync(w, search: other.Number)).Dispatched.Items));
        // 2026-12-11: el buscador propio de «Despachados» solo filtra esa lista (las columnas quedan igual) y se suma al del tablero
        var all = await BoardAsync(w);
        var own = await BoardAsync(w, dispatchedSearch: other.Number);
        Assert.Equal(new[] { other.PublicId }, Ids(own.Dispatched.Items));
        Assert.Equal(1, own.Dispatched.Total);
        Assert.Equal(Ids(all.Today), Ids(own.Today));
        Assert.Equal(Ids(all.Later), Ids(own.Later));
        Assert.Empty((await BoardAsync(w, search: order.Number, dispatchedSearch: other.Number)).Dispatched.Items);
    }

    [SqlServerFact]
    public async Task The_module_and_the_permissions_gate_the_board()
    {
        var w = await fx.NewWorldAsync("L264 compuertas", products: 1);
        var seller = await UserAsync(w, "solovende", PermissionCatalog.SalesView);
        var picker = await UserAsync(w, "despacha", PermissionCatalog.SalesView, SalesDispatchControllerPermission);
        await using (var s = w.Scope())
        {
            // sin WMS_LOTSERIAL el endpoint no existe para la compañía: 403 module_disabled
            var off = await Assert.ThrowsAsync<ModuleDisabledException>(() => s.Get<ModuleService>().EnsureEnabledAsync(ModuleKeys.WmsLotSerial, default));
            Assert.Equal(403, off.StatusCode);
        }
        await EnableLotModuleAsync(w);
        await using (var s = w.Scope())
        {
            s.Get<ModuleService>().Invalidate(w.TenantId);   // la caché de módulos (como al encenderlo desde Ajustes)
            await s.Get<ModuleService>().EnsureEnabledAsync(ModuleKeys.WmsLotSerial, default);
        }
        await using (var s = w.Scope(seller, platformAdmin: false))
        {
            var perms = s.Get<PermissionService>();
            Assert.True(await perms.HasPermissionAsync(PermissionCatalog.SalesView, default));
            Assert.False(await perms.HasPermissionAsync(SalesDispatchControllerPermission, default));   // sin la entrada de Recolección y empaque: 403
        }
        await using (var s = w.Scope(picker, platformAdmin: false))
        {
            var perms = s.Get<PermissionService>();
            Assert.True(await perms.HasPermissionAsync(PermissionCatalog.SalesView, default));
            Assert.True(await perms.HasPermissionAsync(SalesDispatchControllerPermission, default));
        }
        // el permiso de la entrada existe en la base (sembrado): ningún permiso nuevo hizo falta
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.Permission WHERE Code = N'{SalesDispatchControllerPermission}'"));
    }

    private const string SalesDispatchControllerPermission = Teikem.Api.Controllers.SalesDispatchController.MenuPermission;

    // ---------------------------------------------------------------- documento de despacho

    [SqlServerFact]
    public async Task The_number_is_assigned_once_and_every_print_counts_even_at_the_same_time()
    {
        var w = await fx.NewWorldAsync("L264 número", products: 1);
        var a = await RequestedAsync(w, pickup: true);
        var b = await RequestedAsync(w, pickup: true);
        var c = await RequestedAsync(w, pickup: true);

        var first = Assert.Single(await PrintAsync(w, a.PublicId));
        Assert.Matches(@"^DSP-\d{5}$", first.Number);
        Assert.Equal((1, a.PublicId, a.Number), (first.PrintCount, first.OrderPublicId, first.OrderNumber));
        var again = await PrintAsync(w, b.PublicId, a.PublicId, b.PublicId);   // repetida cuenta una vez; en el orden pedido
        Assert.Equal(new[] { b.PublicId, a.PublicId }, again.Select(d => d.OrderPublicId));
        Assert.Equal((first.Number, 2, first.PublicId), (again[1].Number, again[1].PrintCount, again[1].PublicId));
        Assert.NotEqual(first.Number, again[0].Number);
        Assert.Equal(1, again[0].PrintCount);
        Assert.Equal(2, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesDispatchDocument WHERE TenantId = {w.TenantId}"));

        // dos impresiones a la vez de una orden sin número: UN número, PrintCount 2
        var t1 = PrintAsync(w, c.PublicId);
        var t2 = PrintAsync(w, c.PublicId);
        var both = await Task.WhenAll(t1, t2);
        Assert.Equal(both[0][0].Number, both[1][0].Number);
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesDispatchDocument WHERE SalesOrderId = (SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{c.PublicId}')"));
        Assert.Equal(2, await w.ScalarAsync<int>($"SELECT PrintCount FROM dbo.SalesDispatchDocument WHERE SalesOrderId = (SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{c.PublicId}')"));
        Assert.Equal(3, await w.ScalarAsync<int>($"SELECT COUNT(DISTINCT Number) FROM dbo.SalesDispatchDocument WHERE TenantId = {w.TenantId}"));

        // el tablero muestra el número y las impresiones
        var board = await BoardAsync(w);
        var rowA = board.Today.Single(i => i.PublicId == a.PublicId);
        Assert.Equal((first.Number, 2), (rowA.DispatchDocumentNumber, rowA.DispatchDocumentPrintCount));
        // otra compañía: su propio contador, y la orden de aquí no existe allá (404)
        var other = await fx.NewWorldAsync("L264 número otra", products: 1);
        var o = await RequestedAsync(other, pickup: true);
        Assert.Equal("DSP-00001", Assert.Single(await PrintAsync(other, o.PublicId)).Number);
        Assert.Equal(404, (await Assert.ThrowsAsync<NotFoundException>(() => PrintAsync(other, a.PublicId))).StatusCode);
    }

    [SqlServerFact]
    public async Task Printing_validates_the_list_and_the_status_before_numbering_anything()
    {
        var w = await fx.NewWorldAsync("L264 validación", products: 1);
        var ok = await RequestedAsync(w, pickup: true);
        var draft = await DraftAsync(w, pickup: true);
        var cancelled = await RequestedAsync(w, pickup: true);
        await using (var s = w.Scope()) await s.Get<SalesOrderService>().CancelAsync(cancelled.PublicId, "prueba", default);

        var empty = await Assert.ThrowsAsync<ValidationException>(() => PrintAsync(w));
        Assert.Equal(("Indique al menos una orden.", 400), (empty.Message, empty.StatusCode));
        Assert.True(empty.Errors!.ContainsKey("orderPublicIds"));
        var many = await Assert.ThrowsAsync<ValidationException>(() => PrintAsync(w, Enumerable.Range(0, 101).Select(_ => Guid.NewGuid()).ToArray()));
        Assert.Equal("Se pueden imprimir como máximo 100 documentos a la vez.", many.Message);
        Assert.Equal(404, (await Assert.ThrowsAsync<NotFoundException>(() => PrintAsync(w, ok.PublicId, Guid.NewGuid()))).StatusCode);
        var d = await Assert.ThrowsAsync<StatusRuleException>(() => PrintAsync(w, ok.PublicId, draft.PublicId));
        Assert.Equal(($"La orden {draft.Number} no está solicitada: no tiene documento de despacho.", 422), (d.Message, d.StatusCode));
        var c = await Assert.ThrowsAsync<StatusRuleException>(() => PrintAsync(w, cancelled.PublicId));
        Assert.Equal($"La orden {cancelled.Number} no está solicitada: no tiene documento de despacho.", c.Message);
        // nada se numeró: la orden buena tampoco
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesDispatchDocument WHERE TenantId = {w.TenantId}"));
    }

    [SqlServerFact]
    public async Task The_document_carries_lots_from_the_reservation_then_from_the_collection_with_prices_and_totals()
    {
        var w = await fx.NewWorldAsync("L264 contenido", products: 2);
        // el producto 2 tiene su existencia en el lote L264-A (vence el 30 de junio de 2027)
        await w.ExecAsync($"""
            INSERT dbo.InventoryLot (ProductId, LotNumber, ExpiryDate, IsActive) VALUES ({w.Products[1].Id}, N'L264-A', '2027-06-30', 1);
            UPDATE dbo.StockBalance SET LotId = SCOPE_IDENTITY() WHERE ProductId = {w.Products[1].Id};
            """);
        var order = await RequestedAsync(w, lines: new[] { (0, 2m), (1, 3m) });
        var doc = Assert.Single(await PrintAsync(w, order.PublicId));
        Assert.Equal((order.Number, SalesOrderStatuses.Requested, "Farmacia Uno", SalesDeliveryModes.Delivery), (doc.OrderNumber, doc.OrderStatus, doc.ClientName, doc.DeliveryMode));
        Assert.Equal(("Farmacia Uno", "Calle 1", "Ponce", "Almacén 1"), (doc.ConsigneeName, doc.AddressLine1, doc.City, doc.WarehouseName));
        Assert.Equal(SalesDispatchDays.Today, doc.DispatchDay);
        Assert.Equal(2, doc.Lines.Count);
        var l1 = doc.Lines[0];
        Assert.Equal(("MED-1", 2m, 10m, 20m), (l1.Sku, l1.Quantity, l1.UnitPrice, l1.Amount));
        Assert.Empty(l1.Lots);
        var l2 = doc.Lines[1];
        Assert.Equal(("MED-2", 3m, 20m, 60m), (l2.Sku, l2.Quantity, l2.UnitPrice, l2.Amount));
        var lot = Assert.Single(l2.Lots);
        Assert.Equal(((string?)null, "L264-A", (DateOnly?)new DateOnly(2027, 6, 30), 3m), (lot.Sku, lot.LotNumber, lot.ExpiryDate, lot.Quantity));
        Assert.Equal((80m, 0m, 0m, 80m), (doc.Subtotal, doc.TaxAmount, doc.ShippingCharge, doc.Total));
        Assert.Empty(doc.Taxes);

        // se recolecta una del lote: la línea sigue con 3 (1 recolectada + 2 reservadas) y el lote también
        var line2 = order.Lines.Single(l => l.Sku == "MED-2");
        await using (var s = w.Scope())
            await s.Get<SalesOrderService>().DispatchAsync(order.PublicId, new SalesDispatchRequest(new[] { new SalesDispatchLineRequest(line2.Id, 1m) }), default);
        var after = Assert.Single(await PrintAsync(w, order.PublicId));
        Assert.Equal((doc.Number, 2, SalesOrderStatuses.Partial), (after.Number, after.PrintCount, after.OrderStatus));
        Assert.Equal(3m, after.Lines[1].Quantity);
        Assert.Equal(3m, Assert.Single(after.Lines[1].Lots).Quantity);
        // todo recolectado: el documento sigue saliendo (despachada) con los lotes de la recolección
        await DispatchAsync(w, await GetAsync(w, order.PublicId));
        var shipped = Assert.Single(await PrintAsync(w, order.PublicId));
        Assert.Equal((SalesOrderStatuses.Shipped, (string?)null, 80m), (shipped.OrderStatus, shipped.DispatchDay, shipped.Total));
        Assert.Equal(("L264-A", 3m), (Assert.Single(shipped.Lines[1].Lots).LotNumber, shipped.Lines[1].Lots[0].Quantity));

        // recogida: «Recoge», sin dirección; con backorder sale solo lo reservado
        var pickup = await RequestedAsync(w, pickup: true);
        var p = Assert.Single(await PrintAsync(w, pickup.PublicId));
        Assert.Equal((SalesDeliveryModes.Pickup, (string?)null, (string?)null), (p.DeliveryMode, p.ConsigneeName, p.AddressLine1));
        var back = await RequestAsync(w, (await DraftAsync(w, pickup: true, lines: new[] { (0, 60m) })).PublicId, allowBackorder: true);
        var reserved = back.Lines[0].QtyReserved;
        Assert.True(reserved is > 0m and < 60m);
        var bd = Assert.Single(await PrintAsync(w, back.PublicId));
        Assert.Equal((reserved, reserved * 10m), (bd.Lines[0].Quantity, bd.Subtotal));
    }

    // ---------------------------------------------------------------- aviso al almacén

    [SqlServerFact]
    public async Task The_warehouse_is_told_once_per_order_by_the_bell_and_gets_no_email_by_default()
    {
        var w = await fx.NewWorldAsync("L264 aviso", products: 1);
        var picker = await UserAsync(w, "almacen", PermissionCatalog.WarehousePick);
        var seller = await UserAsync(w, "ventas", PermissionCatalog.SalesView);
        var first = await RequestedAsync(w, urgent: true);
        var second = await RequestedAsync(w, pickup: true);
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationOutbox WHERE TenantId = {w.TenantId} AND EventCode = N'{SalesEventCodes.OrderToDispatch}' AND DedupKey = N'{SalesDispatchNotice.DedupKey(first.PublicId)}'"));
        Assert.Equal(2, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationOutbox WHERE TenantId = {w.TenantId} AND EventCode = N'{SalesEventCodes.OrderToDispatch}'"));

        // las dos reglas administradas, creadas UNA vez
        Assert.Equal(2, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationRule WHERE TenantId = {w.TenantId} AND ScopeKey = N'{SalesDispatchNotice.ScopeKey}'"));
        Assert.Equal("1|APP|CONTEXT:WAREHOUSE_STAFF", await w.ScalarAsync<string>($"""
            SELECT CONCAT(r.IsActive, '|', (SELECT STRING_AGG(c.Channel, ',') FROM dbo.NotificationRuleChannel c WHERE c.NotificationRuleId = r.NotificationRuleId AND c.IsEnabled = 1),
                '|', (SELECT STRING_AGG(CONCAT(x.Kind, ':', x.Value), ',') FROM dbo.NotificationRuleRecipient x WHERE x.NotificationRuleId = r.NotificationRuleId))
            FROM dbo.NotificationRule r WHERE r.TenantId = {w.TenantId} AND r.Name = N'{SalesDispatchNotice.BellRuleName}'
            """));
        Assert.Equal("0|EMAIL|1|0", await w.ScalarAsync<string>($"""
            SELECT CONCAT(r.IsActive, '|', (SELECT STRING_AGG(c.Channel, ',') FROM dbo.NotificationRuleChannel c WHERE c.NotificationRuleId = r.NotificationRuleId AND c.IsEnabled = 1),
                '|', (SELECT CAST(c.SingleMessage AS INT) FROM dbo.NotificationRuleChannel c WHERE c.NotificationRuleId = r.NotificationRuleId AND c.Channel = 'EMAIL'),
                '|', (SELECT COUNT(*) FROM dbo.NotificationRuleRecipient x WHERE x.NotificationRuleId = r.NotificationRuleId))
            FROM dbo.NotificationRule r WHERE r.TenantId = {w.TenantId} AND r.Name = N'{SalesDispatchNotice.GroupEmailRuleName}'
            """));

        // se envía: campana a quien puede recolectar; nadie más; NINGÚN renglón de correo
        var outbox = await OutboxIdAsync(w, first.PublicId);
        await using (var s = w.Scope())
            Assert.True(await s.Get<NotificationProcessor>().TryProcessAsync(w.TenantId, outbox, DateTime.UtcNow.AddSeconds(5), default));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.UserNotification WHERE UserId = {picker} AND EventCode = N'{SalesEventCodes.OrderToDispatch}'"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.UserNotification WHERE UserId = {seller} AND EventCode = N'{SalesEventCodes.OrderToDispatch}'"));
        var title = await w.ScalarAsync<string>($"SELECT Title FROM dbo.UserNotification WHERE UserId = {picker} AND EventCode = N'{SalesEventCodes.OrderToDispatch}'");
        Assert.Equal($"Orden {first.Number} por despachar: Farmacia Uno", title);
        Assert.Contains("URGENTE", await w.ScalarAsync<string>($"SELECT Body FROM dbo.UserNotification WHERE UserId = {picker} AND EventCode = N'{SalesEventCodes.OrderToDispatch}'"));
        Assert.Equal("/sales-orders?order=" + first.PublicId.ToString("N"), await w.ScalarAsync<string>($"SELECT LinkUrl FROM dbo.UserNotification WHERE UserId = {picker} AND EventCode = N'{SalesEventCodes.OrderToDispatch}'"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationLog WHERE NotificationOutboxId = {outbox} AND Channel = 'EMAIL'"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationLog WHERE NotificationOutboxId = {outbox} AND Channel = 'APP' AND Status = 'SENT'"));
    }

    [SqlServerFact]
    public async Task One_email_for_everyone_sends_a_single_message_and_writes_a_single_log_row()
    {
        var w = await fx.NewWorldAsync("L264 grupo", products: 1);
        var p1 = await UserAsync(w, "bodega1", PermissionCatalog.WarehousePick);
        var p2 = await UserAsync(w, "bodega2", PermissionCatalog.WarehousePick);
        var order = await RequestedAsync(w, pickup: true);
        // el administrador enciende la regla del correo al grupo con el destinatario del evento
        await w.ExecAsync($"""
            UPDATE dbo.NotificationRule SET IsActive = 1 WHERE TenantId = {w.TenantId} AND Name = N'{SalesDispatchNotice.GroupEmailRuleName}';
            INSERT dbo.NotificationRuleRecipient (TenantId, NotificationRuleId, Kind, Value)
            SELECT {w.TenantId}, NotificationRuleId, 'CONTEXT', 'WAREHOUSE_STAFF' FROM dbo.NotificationRule WHERE TenantId = {w.TenantId} AND Name = N'{SalesDispatchNotice.GroupEmailRuleName}';
            """);

        var mail = new GroupCapturingEmailSender();
        NotificationEventCatalog catalog;
        await using (var s = w.Scope()) catalog = s.Get<NotificationEventCatalog>();
        var processor = Processor(w.ConnectionString, mail, catalog);
        var outbox = await OutboxIdAsync(w, order.PublicId);
        Assert.True(await processor.TryProcessAsync(w.TenantId, outbox, DateTime.UtcNow.AddSeconds(5), default));

        var sent = Assert.Single(mail.Sent);   // UN correo
        var emails = new[] { $"bodega1{w.TenantId}@pruebas.invalid", $"bodega2{w.TenantId}@pruebas.invalid" };
        Assert.Equal(emails, sent.Recipients);
        Assert.Equal($"Orden {order.Number} por despachar: Farmacia Uno", sent.Subject);
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationLog WHERE NotificationOutboxId = {outbox} AND Channel = 'EMAIL'"));
        Assert.Equal($"grupo (2): {emails[0]}, {emails[1]}|SENT", await w.ScalarAsync<string>($"SELECT CONCAT(Recipient, '|', Status) FROM dbo.NotificationLog WHERE NotificationOutboxId = {outbox} AND Channel = 'EMAIL'"));
        Assert.Equal(2, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationLog WHERE NotificationOutboxId = {outbox} AND Channel = 'APP'"));   // la campana, una por persona
        _ = (p1, p2);

        // «Un solo correo para todos» solo vale para el correo (400 con el mensaje exacto); en el correo se guarda
        await using (var s = w.Scope())
        {
            var rules = s.Get<NotificationRuleService>();
            var bell = Guid.Parse(await w.ScalarAsync<string>($"SELECT CAST(PublicId AS NVARCHAR(36)) FROM dbo.NotificationRule WHERE TenantId = {w.TenantId} AND Name = N'{SalesDispatchNotice.BellRuleName}'"));
            var e = await Assert.ThrowsAsync<ValidationException>(() => rules.UpdateRuleAsync(bell,
                new NotificationRuleRequest(Channels: new[] { new NotificationChannelRequest(NotificationChannels.App, SingleMessage: true) }), default));
            Assert.Equal(("\"Un solo correo para todos\" solo vale para el canal correo.", 400), (e.Message, e.StatusCode));
            Assert.True(e.Errors!.ContainsKey("channels"));
            var dto = await rules.UpdateRuleAsync(bell, new NotificationRuleRequest(Channels: new[] { new NotificationChannelRequest(NotificationChannels.Email, SingleMessage: true) }), default);
            Assert.True(dto.Channels.Single(c => c.Channel == NotificationChannels.Email).SingleMessage);
            Assert.False(dto.Channels.Single(c => c.Channel == NotificationChannels.App).SingleMessage);
        }
    }

    /// <summary>Un procesador de avisos sobre la base real con un correo FALSO (nunca sale nada) y la campana real.</summary>
    private static NotificationProcessor Processor(string connectionString, ITransactionalEmailSender mail, NotificationEventCatalog catalog)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSingleton<IConfiguration>(new ConfigurationBuilder().Build());
        services.AddScoped<TenantContext>();
        services.AddScoped<ITenantContext>(sp => sp.GetRequiredService<TenantContext>());
        var options = new DbContextOptionsBuilder<TeikemDbContext>().UseSqlServer(connectionString)
            .ConfigureWarnings(x => x.Ignore(CoreEventId.PossibleIncorrectRequiredNavigationWithQueryFilterInteractionWarning)).Options;
        services.AddScoped(sp => new TeikemDbContext(options, sp.GetRequiredService<ITenantContext>()));
        services.AddSingleton(mail);
        services.AddScoped<INotificationChannelSender, EmailChannelSender>();
        services.AddScoped<INotificationChannelSender, AppChannelSender>();
        services.AddScoped<ILanguageResolver, Teikem.Infrastructure.Localization.LanguageResolver>();
        services.AddScoped<INotificationContentProvider, SalesDispatchNoticeContent>();
        var provider = services.BuildServiceProvider();
        return new NotificationProcessor(provider.GetRequiredService<IServiceScopeFactory>(), catalog, NullLogger<NotificationProcessor>.Instance);
    }

    /// <summary>Correo falso en memoria que anota el mensaje completo (con la lista del correo de grupo).</summary>
    private sealed class GroupCapturingEmailSender : ITransactionalEmailSender
    {
        private readonly object _gate = new();
        public List<EmailMessage> Sent { get; } = new();
        public bool IsConfigured => true;
        public Task SendAsync(string toEmail, string? toName, string subject, string htmlContent, CancellationToken ct, string? companyName = null)
            => SendAsync(new EmailMessage(toEmail, toName, subject, htmlContent, companyName), ct);
        public Task SendAsync(EmailMessage message, CancellationToken ct)
        {
            lock (_gate) Sent.Add(message);
            return Task.CompletedTask;
        }
    }
}
