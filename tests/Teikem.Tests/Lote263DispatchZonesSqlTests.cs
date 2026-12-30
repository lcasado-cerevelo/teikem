using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Fleet;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Analytics;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 263 — despacho por orden contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER):
/// la sección del lote (dos corridas, CHECK, índice y la marca única de ISLA); la zona y el día de despacho al crear y al solicitar (Isla con corte, Metro sin corte,
/// feriado, recogida); la zona forzada del cliente gana (validación 400, inactiva, quitarla); cambiar el consignatario (borrador y modificación) vuelve a calcular la
/// zona sin mover el día; una orden detenida por vencido cuenta desde que se AUTORIZA; «Asignar zona» recalcula las solicitadas sin tocar el día; los filtros de la lista;
/// la fuente de datos; el modo de despacho y la hora de corte en sus ajustes; la recolección libre bloqueada por la exigencia de documento (D-11) y el aislamiento por
/// compañía. La hora de solicitar es la real (RequestedAtUtc = ahora): el día esperado se calcula con las mismas reglas puras sobre el RequestedAtUtc guardado; los
/// cortes 00:00 (siempre después) y 23:59 (siempre antes, salvo el último minuto del día) fuerzan cada caso. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote263DispatchZonesSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 263: Despacho por orden";
    private static readonly TimeZoneInfo Pr = LocalDay.DefaultZone;

    private sealed record Zones(int IslaGroup, int MetroGroup, int Ponce, int SanJuan);

    // ---------------------------------------------------------------- ayudantes

    /// <summary>Niveles ISLA (con el corte dado) y METRO (sin corte); zona PONCE (pueblo Ponce, nivel ISLA) y SJ (CP 00901, nivel METRO). La compañía trabaja todos los días.</summary>
    private static async Task<Zones> ZonesAsync(RealWorld w, string? islaCutoff)
    {
        await using var s = w.Scope();
        var groups = s.Get<ZoneGroupService>();
        var isla = await groups.CreateAsync(new ZoneGroupRequest("ISLA", "Isla") { CutoffTime = islaCutoff }, default);
        var metro = await groups.CreateAsync(new ZoneGroupRequest("METRO", "Metro"), default);
        var zones = s.Get<DispatchZoneService>();
        var ponce = await zones.CreateAsync(new DispatchZoneRequest("PONCE", "Ponce", isla.Id), default);
        await zones.AddMemberAsync(ponce.Id, new DispatchZoneMemberRequest(ZoneMatchTypes.Municipality, "Ponce"), default);
        var sj = await zones.CreateAsync(new DispatchZoneRequest("SJ", "San Juan", metro.Id), default);
        await zones.AddMemberAsync(sj.Id, new DispatchZoneMemberRequest(ZoneMatchTypes.PostalCode, "00901"), default);
        await w.ExecAsync($"UPDATE dbo.Tenant SET WorkDaysMask = 127 WHERE TenantId = {w.TenantId}");
        return new Zones(isla.Id, metro.Id, ponce.Id, sj.Id);
    }

    /// <summary>Otro consignatario del cliente del mundo con el código postal y el pueblo dados.</summary>
    private static async Task<Guid> ConsigneeAsync(RealWorld w, string? postalCode, string city)
    {
        await using var s = w.Scope();
        var db = s.Db;
        int Lookup(string domain, string code) => db.LookupCodes.Single(l => l.Entity == domain && l.InternalCode == code).LookupCodeId;
        var loc = new Location
        {
            TenantId = w.TenantId, ClientId = w.ClientId, PublicId = Guid.NewGuid(), Name = "Sucursal " + city, Line1 = "Calle 2", City = city, PostalCode = postalCode, IsActive = true,
            LocationTypeLookupId = Lookup(LookupDomains.LocationType, LocationTypes.Delivery), CountryLookupId = Lookup(LookupDomains.Country, "PR"), CreatedAtUtc = DateTime.UtcNow,
        };
        db.Locations.Add(loc);
        await db.SaveChangesAsync();
        return loc.PublicId;
    }

    private static async Task<SalesOrderDto> DraftAsync(RealWorld w, Guid? consignee = null, string mode = SalesDeliveryModes.Delivery)
    {
        await using var s = w.Scope();
        return await s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId,
            ConsigneePublicId: mode == SalesDeliveryModes.Pickup ? null : consignee ?? w.ConsigneePublicId,
            Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 1m) }, DeliveryMode: mode), default);
    }

    private static async Task<SalesOrderDto> RequestAsync(RealWorld w, Guid order)
    {
        await using var s = w.Scope();
        return await s.Get<SalesOrderService>().RequestAsync(order, null, default);
    }

    private static async Task<SalesOrderListItemDto?> RowAsync(RealWorld w, Guid order, int[]? groups = null, int[]? zones = null, bool noZone = false)
    {
        await using var s = w.Scope();
        var page = await s.Get<SalesOrderService>().ListAsync(null, null, null, false, null, null, 0, 200, default, zoneGroupIds: groups, zoneIds: zones, noZone: noZone);
        return page.Items.FirstOrDefault(i => i.PublicId == order);
    }

    private static async Task<DateTime> RequestedAtAsync(RealWorld w, Guid order)
        => DateTime.SpecifyKind(await w.ScalarAsync<DateTime>($"SELECT RequestedAtUtc FROM dbo.SalesOrder WHERE PublicId = '{order}'"), DateTimeKind.Utc);

    private static async Task<int?> ZoneIdAsync(RealWorld w, Guid order) => await w.ScalarAsync<int?>($"SELECT DispatchZoneId FROM dbo.SalesOrder WHERE PublicId = '{order}'");

    private static async Task<DateOnly?> DispatchDateAsync(RealWorld w, Guid order)
    {
        var d = await w.ScalarAsync<DateTime?>($"SELECT CAST(DispatchDate AS DATETIME2) FROM dbo.SalesOrder WHERE PublicId = '{order}'");
        return d is DateTime v ? DateOnly.FromDateTime(v) : null;
    }

    private static async Task<DateOnly> TodayAsync(RealWorld w)
    {
        await using var s = w.Scope();
        return s.Get<ITenantClock>().Today;
    }

    private static async Task<string> FieldErrorAsync(Func<Task> act, string field)
    {
        var ex = await Assert.ThrowsAsync<ValidationException>(act);
        Assert.Equal(400, ex.StatusCode);
        Assert.True(ex.Errors!.ContainsKey(field), $"Se esperaba el error en {field}.");
        return ex.Message;
    }

    private static async Task SetForcedZoneAsync(RealWorld w, string? code, bool clear = false)
    {
        await using var s = w.Scope();
        var svc = s.Get<ClientService>();
        await svc.UpdateProfileAsync(w.ClientPublicId, new ClientProfileUpdateRequest(null, null, null, null, null, null, false, null)
        {
            ForcedDispatchZoneCode = code, ClearForcedDispatchZone = clear ? true : null,
        }, default);
    }

    private static List<string> SectionBatches()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 263 en logistica-db-update.sql.");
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

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_without_changes_and_sets_isla_to_11_only_once()
    {
        var w = await fx.NewWorldAsync("L263 sección", products: 1);
        const string shape = """
            SELECT (SELECT COUNT(*) FROM sys.columns WHERE object_id IN (OBJECT_ID('dbo.Tenant'), OBJECT_ID('dbo.ZoneGroup'), OBJECT_ID('dbo.Client'), OBJECT_ID('dbo.SalesOrder'))) * 1000
                 + (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID('dbo.Tenant')) * 10
                 + (SELECT COUNT(*) FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.SalesOrder'))
            """;
        var before = await w.ScalarAsync<int>(shape);
        await RunSectionAsync(w, 2);
        Assert.Equal(before, await w.ScalarAsync<int>(shape));

        // columnas, CHECK, FK e índice
        Assert.Equal(SalesDispatchModes.Batch, await w.ScalarAsync<string>($"SELECT SalesDispatchMode FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));
        await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Tenant SET SalesDispatchMode = 'LOTE' WHERE TenantId = {w.TenantId}"));
        Assert.Equal(0, await w.ScalarAsync<int>("SELECT CAST(scale AS INT) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.ZoneGroup') AND name = 'CutoffTime'"));
        Assert.Equal("date", await w.ScalarAsync<string>("SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SalesOrder' AND COLUMN_NAME = 'DispatchDate'"));
        foreach (var fk in new[] { "FK_Client_ForcedDispatchZone", "FK_SalesOrder_DispatchZone" })
            Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM sys.foreign_keys WHERE name = '{fk}'"));
        Assert.Equal(3, await w.ScalarAsync<int>("""
            SELECT COUNT(*) FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
            WHERE i.name = 'IX_SalesOrder_DispatchBoard' AND ic.is_included_column = 1
            """));
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.AppliedMigration WHERE Code = 'L263_ISLA_CUTOFF'"));

        // la marca única: ya aplicada, un ISLA sin corte NO recibe 11:00 al volver a correr la sección
        await w.ExecAsync($"INSERT dbo.ZoneGroup (TenantId, Code, Name, SortOrder, IsActive) VALUES ({w.TenantId}, N'ISLA', N'Isla', 1, 1), ({w.TenantId}, N'METRO', N'Metro', 0, 1)");
        await RunSectionAsync(w, 1);
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ZoneGroup WHERE TenantId = {w.TenantId} AND CutoffTime IS NOT NULL"));
        // sin la marca (una base que nunca la corrió): ISLA queda a las 11:00 y Metro sin corte; correrla otra vez después de quitarle el corte no lo vuelve a poner
        await w.ExecAsync("DELETE dbo.AppliedMigration WHERE Code = 'L263_ISLA_CUTOFF'");
        await RunSectionAsync(w, 1);
        Assert.Equal("11:00:00", await w.ScalarAsync<string>($"SELECT CONVERT(VARCHAR(8), CutoffTime, 108) FROM dbo.ZoneGroup WHERE TenantId = {w.TenantId} AND Code = N'ISLA'"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ZoneGroup WHERE TenantId = {w.TenantId} AND Code = N'METRO' AND CutoffTime IS NOT NULL"));
        await w.ExecAsync($"UPDATE dbo.ZoneGroup SET CutoffTime = NULL WHERE TenantId = {w.TenantId} AND Code = N'ISLA'");
        await RunSectionAsync(w, 1);
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ZoneGroup WHERE TenantId = {w.TenantId} AND CutoffTime IS NOT NULL"));
        // el servicio lo lee como «11:00» en el DTO del nivel
        await w.ExecAsync($"UPDATE dbo.ZoneGroup SET CutoffTime = '11:00' WHERE TenantId = {w.TenantId} AND Code = N'ISLA'");
        await using var s = w.Scope();
        var list = await s.Get<ZoneGroupService>().ListAsync(false, default);
        Assert.Equal(("11:00", (string?)null), (list.Single(g => g.Code == "ISLA").CutoffTime, list.Single(g => g.Code == "METRO").CutoffTime));
    }

    // ---------------------------------------------------------------- zona y día al crear y solicitar

    [SqlServerFact]
    public async Task Isla_after_the_cutoff_ships_the_next_work_day_and_the_list_shows_it_and_filters_by_zone()
    {
        var w = await fx.NewWorldAsync("L263 isla", products: 1);
        var z = await ZonesAsync(w, "00:00");   // corte a medianoche: cualquier solicitud del día es después del corte
        var draft = await DraftAsync(w);   // consignatario del mundo: Ponce
        Assert.Equal((z.Ponce, (DateOnly?)null), (await ZoneIdAsync(w, draft.PublicId), await DispatchDateAsync(w, draft.PublicId)));   // la zona nace con el borrador; el día, al solicitar
        Assert.Equal(("PONCE", "ISLA", (DateOnly?)null, (string?)null), (draft.DispatchZoneCode, draft.ZoneGroupCode, draft.DispatchDate, draft.DispatchDay));

        var o = await RequestAsync(w, draft.PublicId);
        var at = await RequestedAtAsync(w, draft.PublicId);
        var expected = DispatchDayRules.Compute(at, new TimeOnly(0, 0), Pr, 127, null);
        Assert.Equal(LocalDay.DayOf(at, Pr).AddDays(1), expected.DispatchDate);
        Assert.Equal((expected.DispatchDate, true), (o.DispatchDate!.Value, o.AfterCutoff));
        Assert.Equal(("PONCE", "Ponce", "ISLA", "00:00", false, SalesDispatchDays.Later), (o.DispatchZoneCode, o.DispatchZoneName, o.ZoneGroupCode, o.ZoneGroupCutoffTime, o.DispatchZoneForced, o.DispatchDay));
        Assert.Equal(expected.DispatchDate, await DispatchDateAsync(w, draft.PublicId));

        var row = await RowAsync(w, draft.PublicId);
        Assert.Equal(("PONCE", "ISLA", (DateOnly?)expected.DispatchDate, SalesDispatchDays.Later, true), (row!.DispatchZoneCode, row.ZoneGroupCode, row.DispatchDate, row.DispatchDay, row.AfterCutoff));
        // filtros: por nivel, por zona, «sin zona» y combinados (cualquiera de ellos)
        Assert.NotNull(await RowAsync(w, draft.PublicId, groups: new[] { z.IslaGroup }));
        Assert.Null(await RowAsync(w, draft.PublicId, groups: new[] { z.MetroGroup }));
        Assert.NotNull(await RowAsync(w, draft.PublicId, zones: new[] { z.Ponce }));
        Assert.Null(await RowAsync(w, draft.PublicId, zones: new[] { z.SanJuan }));
        Assert.Null(await RowAsync(w, draft.PublicId, noZone: true));
        Assert.NotNull(await RowAsync(w, draft.PublicId, groups: new[] { z.MetroGroup }, noZone: true, zones: new[] { z.Ponce }));

        // la fuente de datos de órdenes de venta trae la zona, el nivel y el día
        await using var s = w.Scope();
        var src = new SalesOrderDataSource(s.Db, s.Get<ILookupCache>(), s.Tenant, s.Get<ITenantClock>());
        Assert.Contains(src.Fields, f => f.Key == "DispatchDate");
        var data = (await src.LoadAsync(new DataQuery(), default)).Single(r => Equals(r["Number"], o.Number));
        Assert.Equal(("PONCE", "ISLA", (object?)z.Ponce, SalesDispatchDays.Later, true), ((string?)data["DispatchZoneCode"], (string?)data["ZoneGroupCode"], data["DispatchZoneId"], (string?)data["DispatchDay"], (bool)data["AfterCutoff"]!));
        Assert.Equal(expected.DispatchDate, (DateOnly?)data["DispatchDate"]);
    }

    [SqlServerFact]
    public async Task Before_the_cutoff_metro_without_cutoff_pickup_and_holidays()
    {
        var w = await fx.NewWorldAsync("L263 metro", products: 1);
        var z = await ZonesAsync(w, "23:59");
        var today = await TodayAsync(w);

        // Isla antes del corte (23:59): sale hoy, salvo que la prueba corra en el último minuto del día
        var isla = await RequestAsync(w, (await DraftAsync(w)).PublicId);
        var islaAt = await RequestedAtAsync(w, isla.PublicId);
        Assert.Equal(DispatchDayRules.Compute(islaAt, new TimeOnly(23, 59), Pr, 127, null).DispatchDate, isla.DispatchDate);
        if (LocalDay.ToLocal(islaAt, Pr).TimeOfDay < new TimeSpan(23, 59, 0))
            Assert.Equal((LocalDay.DayOf(islaAt, Pr), SalesDispatchDays.Today, false), (isla.DispatchDate!.Value, isla.DispatchDay, isla.AfterCutoff));

        // Metro (sin corte): siempre el día de la solicitud
        var metro = await RequestAsync(w, (await DraftAsync(w, await ConsigneeAsync(w, "00901", "San Juan"))).PublicId);
        Assert.Equal(("SJ", "METRO", (string?)null, LocalDay.DayOf(await RequestedAtAsync(w, metro.PublicId), Pr), SalesDispatchDays.Today, false),
            (metro.DispatchZoneCode, metro.ZoneGroupCode, metro.ZoneGroupCutoffTime, metro.DispatchDate!.Value, metro.DispatchDay, metro.AfterCutoff));

        // recogida: sin zona y sale el día de la solicitud
        var pickup = await RequestAsync(w, (await DraftAsync(w, mode: SalesDeliveryModes.Pickup)).PublicId);
        Assert.Equal(((string?)null, LocalDay.DayOf(await RequestedAtAsync(w, pickup.PublicId), Pr), SalesDispatchDays.Today), (pickup.DispatchZoneCode, pickup.DispatchDate!.Value, pickup.DispatchDay));
        Assert.NotNull(await RowAsync(w, pickup.PublicId, noZone: true));

        // un consignatario que ninguna zona cubre: sin zona, hoy
        var none = await RequestAsync(w, (await DraftAsync(w, await ConsigneeAsync(w, "00777", "Lares"))).PublicId);
        Assert.Equal(((int?)null, (string?)null), (await ZoneIdAsync(w, none.PublicId), none.DispatchZoneCode));

        // feriado mañana y corte a medianoche: sale pasado mañana
        await using (var s = w.Scope())
        {
            await s.Get<ZoneGroupService>().UpdateAsync(z.IslaGroup, new ZoneGroupRequest { CutoffTime = "00:00" }, default);
            await s.Get<TenantService>().AddHolidayAsync(new TenantHolidayRequest(today.AddDays(1), "Feriado de prueba", false), default);
        }
        var holiday = await RequestAsync(w, (await DraftAsync(w)).PublicId);
        var holidayAt = await RequestedAtAsync(w, holiday.PublicId);
        var expected = DispatchDayRules.Compute(holidayAt, new TimeOnly(0, 0), Pr, 127, new[] { new CompanyHoliday(today.AddDays(1), false) });
        Assert.Equal(expected.DispatchDate, holiday.DispatchDate);
        if (LocalDay.DayOf(holidayAt, Pr) == today) Assert.Equal(today.AddDays(2), holiday.DispatchDate);
    }

    // ---------------------------------------------------------------- zona forzada del cliente

    [SqlServerFact]
    public async Task The_forced_zone_of_the_client_wins_is_validated_and_can_be_cleared()
    {
        var w = await fx.NewWorldAsync("L263 forzada", products: 1);
        var z = await ZonesAsync(w, "00:00");

        // validaciones: código desconocido o zona inactiva = 400 con el mensaje exacto
        Assert.Equal("La zona de despacho «NO-EXISTE» no existe o está inactiva.", await FieldErrorAsync(() => SetForcedZoneAsync(w, " NO-EXISTE "), "forcedDispatchZoneCode"));
        await using (var s = w.Scope())
        {
            var extra = await s.Get<DispatchZoneService>().CreateAsync(new DispatchZoneRequest("VIEJA", "Vieja"), default);
            await s.Get<DispatchZoneService>().SetActiveAsync(extra.Id, false, default);
        }
        Assert.Equal(SalesDispatchZoneRules.ForcedZoneNotFound("VIEJA"), await FieldErrorAsync(() => SetForcedZoneAsync(w, "VIEJA"), "forcedDispatchZoneCode"));

        // el cliente con zona forzada SJ (Metro): su orden a Ponce va por SJ y sale hoy (Metro sin corte)
        await SetForcedZoneAsync(w, "sj");
        await using (var s = w.Scope())
        {
            var detail = await s.Get<ClientService>().GetAsync(w.ClientPublicId, default);
            Assert.Equal(("SJ", "San Juan", true), (detail.ForcedDispatchZoneCode, detail.ForcedDispatchZoneName, detail.ForcedDispatchZoneIsActive));
        }
        var forced = await RequestAsync(w, (await DraftAsync(w)).PublicId);
        Assert.Equal(("SJ", "METRO", true, LocalDay.DayOf(await RequestedAtAsync(w, forced.PublicId), Pr)), (forced.DispatchZoneCode, forced.ZoneGroupCode, forced.DispatchZoneForced, forced.DispatchDate!.Value));
        // una recogida no lleva zona aunque el cliente tenga forzada
        Assert.Null((await DraftAsync(w, mode: SalesDeliveryModes.Pickup)).DispatchZoneCode);
        // la auditoría del cliente guarda el cambio
        Assert.True(await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE l.InternalCode = N'{EntityTypes.Client}' AND a.EntityId = {w.ClientId} AND a.ChangesJson LIKE N'%ForcedDispatchZoneId%'
            """) >= 1);

        // si la zona forzada se inactiva, se ignora (vuelve la del consignatario)
        await using (var s = w.Scope()) await s.Get<DispatchZoneService>().SetActiveAsync(z.SanJuan, false, default);
        Assert.Equal("PONCE", (await DraftAsync(w)).DispatchZoneCode);
        await using (var s = w.Scope()) await s.Get<DispatchZoneService>().SetActiveAsync(z.SanJuan, true, default);
        // guardar el perfil con la misma zona no falla; quitarla (clear o vacío) vuelve a la del consignatario
        await SetForcedZoneAsync(w, "SJ");
        Assert.Equal("SJ", (await DraftAsync(w)).DispatchZoneCode);
        await SetForcedZoneAsync(w, null, clear: true);
        Assert.Equal("PONCE", (await DraftAsync(w)).DispatchZoneCode);
        await SetForcedZoneAsync(w, "SJ");
        await SetForcedZoneAsync(w, "");
        Assert.Null(await w.ScalarAsync<int?>($"SELECT ForcedDispatchZoneId FROM dbo.Client WHERE ClientId = {w.ClientId}"));
    }

    // ---------------------------------------------------------------- cambiar el consignatario

    [SqlServerFact]
    public async Task Changing_the_consignee_resolves_the_zone_again_without_moving_the_dispatch_day()
    {
        var w = await fx.NewWorldAsync("L263 consignatario", products: 1);
        var z = await ZonesAsync(w, "00:00");
        var sanJuan = await ConsigneeAsync(w, "00901", "San Juan");

        // borrador: cambiar el consignatario o pasarlo a recogida
        var draft = await DraftAsync(w);
        Assert.Equal(z.Ponce, await ZoneIdAsync(w, draft.PublicId));
        await using (var s = w.Scope())
            await s.Get<SalesOrderService>().UpdateAsync(draft.PublicId, new SalesOrderRequest(ConsigneePublicId: sanJuan), default);
        Assert.Equal(z.SanJuan, await ZoneIdAsync(w, draft.PublicId));
        await using (var s = w.Scope())
            await s.Get<SalesOrderService>().UpdateAsync(draft.PublicId, new SalesOrderRequest(DeliveryMode: SalesDeliveryModes.Pickup, ClearConsignee: true), default);
        Assert.Null(await ZoneIdAsync(w, draft.PublicId));

        // solicitada (Isla, sale mañana): la modificación cambia el consignatario a San Juan → zona SJ, el día fijado no se mueve
        var order = await RequestAsync(w, (await DraftAsync(w)).PublicId);
        var day = order.DispatchDate;
        Assert.Equal(z.Ponce, await ZoneIdAsync(w, order.PublicId));
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req() with { Terms = new SalesOrderChangeTermsRequest(ConsigneePublicId: sanJuan) });
        Assert.Equal((z.SanJuan, day), (await ZoneIdAsync(w, order.PublicId), await DispatchDateAsync(w, order.PublicId)));
        var after = await w.GetAsync(order.PublicId);
        Assert.Equal(("SJ", "METRO", day), (after.DispatchZoneCode, after.ZoneGroupCode, after.DispatchDate));
    }

    // ---------------------------------------------------------------- orden detenida por vencido: cuenta desde que se autoriza

    [SqlServerFact]
    public async Task An_order_held_for_overdue_counts_from_the_moment_it_is_authorized()
    {
        var w = await fx.NewWorldAsync("L263 autorizada", products: 1);
        await ZonesAsync(w, null);   // Isla sin corte: el día es el día local de la solicitud efectiva
        var today = await TodayAsync(w);
        await w.ExecAsync($"""
            UPDATE dbo.Tenant SET OverdueGuardMode = N'BLOCK' WHERE TenantId = {w.TenantId};
            INSERT dbo.ArImportBatch (TenantId, FileName, Sha256, CutoffDate, ImportedAtUtc, ImportedBy, IsActive)
            VALUES ({w.TenantId}, N'Open Invoices.CSV', REPLICATE('a', 64), '{Iso(today)}', SYSUTCDATETIME(), {w.UserId}, 1);
            INSERT dbo.ArOpenItem (TenantId, ArImportBatchId, ItemType, DocNumber, DocDate, DueDate, NameRaw, ClientId, OpenBalance, Origin)
            SELECT {w.TenantId}, b.ArImportBatchId, N'INVOICE', N'Q-1', '{Iso(today.AddDays(-60))}', '{Iso(today.AddDays(-40))}', N'Cliente', {w.ClientId}, 500.00, N'EXTERNAL'
            FROM dbo.ArImportBatch b WHERE b.TenantId = {w.TenantId} AND b.IsActive = 1;
            """);
        var seller = await UserAsync(w, "vendedor", PermissionCatalog.SalesCreate, PermissionCatalog.SalesView);
        var boss = await UserAsync(w, "jefa", PermissionCatalog.OrdersOverdueOverride, PermissionCatalog.SalesView, PermissionCatalog.SalesCreate);
        var draft = await DraftAsync(w);
        await w.OwnedByAsync(draft.PublicId, seller);   // 2026-12-30: pedir la autorización de la de otro vendedor exige sales.editothers y firma
        SalesAuthRequestListItemDto req;
        await using (var s = w.Scope(seller, platformAdmin: false)) req = await s.Get<SalesAuthorizationService>().RequestAsync(draft.PublicId, null, default);
        Assert.Null(await DispatchDateAsync(w, draft.PublicId));   // detenida: sin día todavía
        // la orden y la solicitud se armaron hace tres días; se autoriza hoy
        await w.ExecAsync($"UPDATE dbo.SalesOrder SET CreatedAtUtc = DATEADD(DAY, -3, CreatedAtUtc), RequestedDate = '{Iso(today.AddDays(-3))}' WHERE PublicId = '{draft.PublicId}'");
        SalesAuthApproveResultDto approved;
        await using (var s = w.Scope(boss, platformAdmin: false)) approved = await s.Get<SalesAuthorizationService>().ApproveAsync(req.PublicId, null, default);
        Assert.Equal(SalesOrderStatuses.Requested, approved.Order.Status);
        var at = await RequestedAtAsync(w, draft.PublicId);
        Assert.True(at > DateTime.UtcNow.AddMinutes(-10));
        Assert.Equal(LocalDay.DayOf(at, Pr), approved.Order.DispatchDate);
        Assert.Equal(("PONCE", SalesDispatchDays.Today), (approved.Order.DispatchZoneCode, approved.Order.DispatchDay));
    }

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static async Task<int> UserAsync(RealWorld w, string name, params string[] permissions)
    {
        var userId = await w.AddUserAsync(name);
        var codes = string.Join(", ", permissions.Select(p => $"N'{p}'"));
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

    // ---------------------------------------------------------------- «Asignar zona»

    [SqlServerFact]
    public async Task Assign_orders_sets_the_zone_of_requested_sales_orders_without_touching_the_day()
    {
        var w = await fx.NewWorldAsync("L263 asignar", products: 1);
        await ZonesAsync(w, "00:00");
        var lares = await ConsigneeAsync(w, "00669", "Lares");
        var order = await RequestAsync(w, (await DraftAsync(w, lares)).PublicId);
        var day = order.DispatchDate;
        Assert.Null(await ZoneIdAsync(w, order.PublicId));
        var draft = await DraftAsync(w, lares);   // un borrador no entra (se resuelve al solicitar)

        // se crea la zona que cubre Lares (nivel ISLA) y se asignan zonas
        int laresZone;
        AssignOrderZonesResultDto result;
        await using (var s = w.Scope())
        {
            var zones = s.Get<DispatchZoneService>();
            var isla = (await s.Get<ZoneGroupService>().ListAsync(false, default)).Single(g => g.Code == "ISLA");
            laresZone = (await zones.CreateAsync(new DispatchZoneRequest("LARES", "Lares", isla.Id), default)).Id;
            await zones.AddMemberAsync(laresZone, new DispatchZoneMemberRequest(ZoneMatchTypes.Municipality, "Lares"), default);
            result = await zones.AssignOrdersAsync(false, default);
        }
        Assert.Equal((1, 1, 0), (result.SalesOrdersExamined, result.SalesOrdersAssigned, result.SalesOrdersUnresolved));
        Assert.Equal((laresZone, day), (await ZoneIdAsync(w, order.PublicId), await DispatchDateAsync(w, order.PublicId)));
        Assert.Null(await ZoneIdAsync(w, draft.PublicId));
        // con all = true se vuelven a examinar las que ya tienen zona (la del mundo, que ya tenía PONCE, y la de Lares)
        await using (var s = w.Scope()) result = await s.Get<DispatchZoneService>().AssignOrdersAsync(true, default);
        Assert.Equal((1, 1, 0), (result.SalesOrdersExamined, result.SalesOrdersAssigned, result.SalesOrdersUnresolved));
    }

    // ---------------------------------------------------------------- ajustes: modo de despacho y hora de corte

    [SqlServerFact]
    public async Task The_dispatch_mode_and_the_cutoff_are_saved_validated_and_audited()
    {
        var w = await fx.NewWorldAsync("L263 ajustes", products: 1);
        static TenantSettingsUpdateRequest Req(string mode) => new(null, null, null, null, null, null, null, null, null, null, null) { SalesDispatchMode = mode };
        await using (var s = w.Scope())
        {
            var svc = s.Get<TenantService>();
            Assert.Equal(SalesDispatchModes.Batch, (await svc.GetSettingsAsync(default)).SalesDispatchMode);
            var bad = await Assert.ThrowsAsync<ValidationException>(() => svc.UpdateSettingsAsync(Req("LOTES"), default));
            Assert.Equal((400, "El modo de despacho debe ser BATCH (por lotes) u ORDER (por orden)."), (bad.StatusCode, bad.Message));
            Assert.True(bad.Errors!.ContainsKey("salesDispatchMode"));
        }
        await using (var s = w.Scope())
            Assert.Equal(SalesDispatchModes.Order, (await s.Get<TenantService>().UpdateSettingsAsync(Req(" order "), default)).SalesDispatchMode);
        Assert.Equal(SalesDispatchModes.Order, await w.ScalarAsync<string>($"SELECT SalesDispatchMode FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));
        await using (var s = w.Scope())   // otro cambio sin el campo no lo toca
            Assert.Equal(SalesDispatchModes.Order, (await s.Get<TenantService>().UpdateSettingsAsync(new TenantSettingsUpdateRequest(null, null, null, null, null, 30, null, null, null, null, null), default)).SalesDispatchMode);
        Assert.Equal(1, await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE l.InternalCode = N'{EntityTypes.Tenant}' AND a.EntityId = {w.TenantId} AND a.ChangesJson LIKE N'%SalesDispatchMode%'
            """));

        // hora de corte del nivel: al crear, cambiarla, quitarla; inválida = 400 con el mensaje exacto
        await using (var s = w.Scope())
        {
            var groups = s.Get<ZoneGroupService>();
            var g = await groups.CreateAsync(new ZoneGroupRequest("NORTE", "Norte") { CutoffTime = "9:30" }, default);
            Assert.Equal("09:30", g.CutoffTime);
            Assert.Equal("15:45", (await groups.UpdateAsync(g.Id, new ZoneGroupRequest { CutoffTime = "15:45" }, default)).CutoffTime);
            Assert.Equal("15:45", (await groups.UpdateAsync(g.Id, new ZoneGroupRequest(Name: "Norte 2"), default)).CutoffTime);   // sin el campo no cambia
            Assert.Equal(ZoneGroupRules.CutoffInvalidMessage, await FieldErrorAsync(() => groups.UpdateAsync(g.Id, new ZoneGroupRequest { CutoffTime = "25:00" }, default), "cutoffTime"));
            Assert.Equal(ZoneGroupRules.CutoffInvalidMessage, await FieldErrorAsync(() => groups.CreateAsync(new ZoneGroupRequest("SUR") { CutoffTime = "11h" }, default), "cutoffTime"));
            Assert.Null((await groups.UpdateAsync(g.Id, new ZoneGroupRequest { ClearCutoff = true }, default)).CutoffTime);
        }
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ZoneGroup WHERE TenantId = {w.TenantId} AND Code = N'NORTE' AND CutoffTime IS NULL"));
    }

    // ---------------------------------------------------------------- D-11: la exigencia de documento bloquea la recolección libre

    [SqlServerFact]
    public async Task With_a_dispatch_requirement_free_collect_and_collect_and_pack_answer_409()
    {
        // Products[0] es propio de la compañía; el otro es de un cliente. Desde el 2026-12-21 la exigencia no aplica cuando TODAS las líneas son de productos propios.
        var w = await fx.NewWorldAsync("L263 exigencia", products: 1);
        var clients = new Product { PublicId = Guid.NewGuid(), TenantId = w.TenantId, ClientId = w.ClientId, Sku = "CLI-1", Name = "Producto del cliente", IsActive = true, PurchaseCost = 1m };
        await using (var s = w.Scope())
        {
            var like = await s.Db.Products.AsNoTracking().SingleAsync(p => p.ProductId == w.Products[0].Id);
            (clients.BaseUomLookupId, clients.TrackingTypeLookupId) = (like.BaseUomLookupId, like.TrackingTypeLookupId);
            s.Db.Products.Add(clients);
            await s.Db.SaveChangesAsync();
            s.Db.StockBalances.Add(new StockBalance { TenantId = w.TenantId, ProductId = clients.ProductId, WarehouseId = w.WarehouseId, WarehouseBinId = w.BinId, QtyOnHand = 50m, UpdatedAtUtc = DateTime.UtcNow });
            await s.Db.SaveChangesAsync();
        }
        PickBatchCreateRequest Collect(params Guid[] products) => new(w.WarehousePublicId, products.Select(p => new PickBatchLineRequest(p, 1m)).ToArray());
        Task<decimal> OnHandAsync(int productId) => w.ScalarAsync<decimal>($"SELECT SUM(QtyOnHand) FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {productId}");
        var (own, ownId) = (w.Products[0].PublicId, w.Products[0].Id);
        var collected = 0;
        foreach (var (value, message) in new[]
                 {
                     (DispatchRequirements.SalesOrder, "La compañía exige despachar contra una orden de venta. Despache desde la orden; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento."),
                     (DispatchRequirements.ExitNotice, DispatchRequirementRules.CollectBlocked(DispatchRequirements.ExitNotice)),
                     (DispatchRequirements.AnyDocument, DispatchRequirementRules.CollectBlocked(DispatchRequirements.AnyDocument)),
                 })
        {
            await w.ExecAsync($"UPDATE dbo.Tenant SET DispatchRequirement = '{value}' WHERE TenantId = {w.TenantId}");
            await using var s = w.Scope();
            var batches = s.Get<PickBatchService>();
            // del cliente, solo o mezclado con uno propio: 409 en las dos rutas y no sale nada
            foreach (var products in new[] { new[] { clients.PublicId }, new[] { own, clients.PublicId } })
            {
                var collect = await Assert.ThrowsAsync<ConflictException>(() => batches.CollectAsync(Collect(products), default));
                Assert.Equal((409, message), (collect.StatusCode, collect.Message));
                var pack = await Assert.ThrowsAsync<ConflictException>(() => batches.CollectAndPackAsync(Collect(products) with { Pack = new PickBatchPackRequest(RealOrdersKit.EmptyShipment()) }, default));
                Assert.Equal((409, message), (pack.StatusCode, pack.Message));
            }
            Assert.Equal((collected, 50m, 50m - collected), (await w.CountAsync("PickBatch"), await OnHandAsync(clients.ProductId), await OnHandAsync(ownId)));
            // solo productos propios: se recolecta sin documento
            await batches.CollectAsync(Collect(own), default);
            collected++;
            Assert.Equal((collected, 50m - collected), (await w.CountAsync("PickBatch"), await OnHandAsync(ownId)));
        }
        // libre: recolecta como siempre
        await w.ExecAsync($"UPDATE dbo.Tenant SET DispatchRequirement = 'FREE' WHERE TenantId = {w.TenantId}");
        await using (var s = w.Scope()) await s.Get<PickBatchService>().CollectAsync(Collect(clients.PublicId), default);
        Assert.Equal((collected + 1, 49m), (await w.CountAsync("PickBatch"), await OnHandAsync(clients.ProductId)));
    }

    // ---------------------------------------------------------------- aislamiento por compañía

    [SqlServerFact]
    public async Task Zones_cutoffs_and_forced_zones_of_another_company_are_never_used()
    {
        var a = await fx.NewWorldAsync("L263 compañía A", products: 1);
        var b = await fx.NewWorldAsync("L263 compañía B", products: 1);
        var zb = await ZonesAsync(b, "00:00");   // B: Ponce es ISLA con corte a medianoche
        // A no tiene zonas: su orden a Ponce queda sin zona y sale el día de la solicitud
        var order = await RequestAsync(a, (await DraftAsync(a)).PublicId);
        Assert.Equal(((int?)null, (string?)null, LocalDay.DayOf(await RequestedAtAsync(a, order.PublicId), Pr)), (await ZoneIdAsync(a, order.PublicId), order.DispatchZoneCode, order.DispatchDate!.Value));
        // el código de una zona de B no sirve como zona forzada en A
        Assert.Equal(SalesDispatchZoneRules.ForcedZoneNotFound("PONCE"), await FieldErrorAsync(() => SetForcedZoneAsync(a, "PONCE"), "forcedDispatchZoneCode"));
        // filtrar en A por el nivel o la zona de B no trae nada; «Asignar zona» en A no ve las zonas de B
        Assert.Null(await RowAsync(a, order.PublicId, groups: new[] { zb.IslaGroup }));
        Assert.Null(await RowAsync(a, order.PublicId, zones: new[] { zb.Ponce }));
        await using (var s = a.Scope())
        {
            var r = await s.Get<DispatchZoneService>().AssignOrdersAsync(true, default);
            Assert.Equal((1, 0, 1), (r.SalesOrdersExamined, r.SalesOrdersAssigned, r.SalesOrdersUnresolved));
        }
        Assert.Null(await ZoneIdAsync(a, order.PublicId));
        // y A con sus propias zonas usa las suyas (Metro sin corte), no el corte de B
        await using (var s = a.Scope())
        {
            var metro = await s.Get<ZoneGroupService>().CreateAsync(new ZoneGroupRequest("ISLA", "Isla A"), default);
            var ponceA = await s.Get<DispatchZoneService>().CreateAsync(new DispatchZoneRequest("PONCE", "Ponce A", metro.Id), default);
            await s.Get<DispatchZoneService>().AddMemberAsync(ponceA.Id, new DispatchZoneMemberRequest(ZoneMatchTypes.Municipality, "Ponce"), default);
        }
        var mine = await RequestAsync(a, (await DraftAsync(a)).PublicId);
        Assert.Equal(("PONCE", "ISLA", (string?)null, LocalDay.DayOf(await RequestedAtAsync(a, mine.PublicId), Pr)), (mine.DispatchZoneCode, mine.ZoneGroupCode, mine.ZoneGroupCutoffTime, mine.DispatchDate!.Value));
        Assert.NotEqual(zb.Ponce, await ZoneIdAsync(a, mine.PublicId));
    }
}
