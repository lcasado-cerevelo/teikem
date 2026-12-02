using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Numbering;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 250 — la numeración de los documentos de la compañía contra SQL Server REAL (los tres scripts de Diseño/ y el DI real, <see cref="RealOrdersFixture"/>;
/// se omite sin TEIKEM_TEST_SQLSERVER): dos altas simultáneas no repiten número (también la primera de un período, que crea la fila), un rollback devuelve
/// el número, el primer número de un período nuevo es 1, cambiar el patrón no mueve el contador, {client} hace el contador por cliente, el «Siguiente
/// número» solo sube y un patrón cuyo siguiente número ya existe no se guarda. Y un servicio migrado (la orden de venta) numera con el patrón de la compañía.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class CompanyNumberingSqlTests(RealOrdersFixture fx)
{
    private static async Task SetPatternAsync(RealWorld w, string kind, string pattern, string reset = NumberResetPeriods.Never)
    {
        await using var s = w.Scope();
        await s.Get<TenantNumberingService>().SaveAsync(kind, new TenantNumberingSaveRequest(pattern, reset), default);
    }

    private static async Task<string> DrawAsync(RealWorld w, string kind, NumberContext? ctx = null, ITenantClock? clock = null)
    {
        await using var s = w.Scope();
        var svc = clock is null ? s.Get<INumberSequenceService>() : new NumberSequenceService(s.Db, s.Tenant, s.Get<INumberPatternProvider>(), clock);
        return await s.Db.RunInTransactionAsync(ct => svc.NextNumberAsync(kind, ctx ?? NumberContext.None, ct), default);
    }

    private static async Task<List<(int? ClientId, string PeriodKey, long NextValue)>> CountersAsync(RealWorld w, string kind)
    {
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT ClientId, PeriodKey, NextValue FROM dbo.NumberSequence WHERE TenantId = @t AND Kind = @k ORDER BY ClientId, PeriodKey";
        cmd.Parameters.AddWithValue("@t", w.TenantId);
        cmd.Parameters.AddWithValue("@k", kind);
        var list = new List<(int?, string, long)>();
        await using var r = await cmd.ExecuteReaderAsync();
        while (await r.ReadAsync()) list.Add((r.IsDBNull(0) ? null : r.GetInt32(0), r.GetString(1), r.GetInt64(2)));
        return list;
    }

    private static TenantClock FixedLocal(DateTime local)
        => new(LocalDay.DefaultZone, () => TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(local, DateTimeKind.Unspecified), LocalDay.DefaultZone));

    [SqlServerFact]
    public async Task Factory_numbers_are_the_same_as_before_and_consecutive()
    {
        var w = await fx.NewWorldAsync("Numeración fábrica");
        Assert.Equal("PO-00001", await DrawAsync(w, NumberKinds.Purchase));
        Assert.Equal("PO-00002", await DrawAsync(w, NumberKinds.Purchase));
        Assert.Equal("AJM-000001", await DrawAsync(w, NumberKinds.MultiAdjust));
        Assert.Equal("RCL-00001", await DrawAsync(w, NumberDocumentCatalog.ClaimKind));
        Assert.Equal($"{DateTime.UtcNow.AddHours(-4):yyyy}-0001", await DrawAsync(w, NumberKinds.Trip, new NumberContext(DocumentDate: DateOnly.FromDateTime(DateTime.UtcNow.AddHours(-4)))));
        Assert.Equal("2030-0002", await DrawAsync(w, NumberKinds.Trip, new NumberContext(DocumentDate: new DateOnly(2030, 5, 1))));   // el año de la fecha del plan; no se reinicia
        Assert.Equal(new[] { ((int?)null, "", 3L) }, await CountersAsync(w, NumberKinds.Purchase));
    }

    [SqlServerFact]
    public async Task Many_simultaneous_draws_never_repeat_a_number_even_for_a_brand_new_period_row()
    {
        var w = await fx.NewWorldAsync("Numeración simultánea");
        await SetPatternAsync(w, NumberKinds.Receipt, "R-{yyyy}{MM}{dd}-####", NumberResetPeriods.Day);   // la fila del período aún no existe: la crean las altas
        var numbers = await Task.WhenAll(Enumerable.Range(0, 12).Select(_ => Task.Run(() => DrawAsync(w, NumberKinds.Receipt))));
        Assert.Equal(12, numbers.Distinct().Count());
        Assert.Equal(Enumerable.Range(1, 12).Select(i => i.ToString("0000")).OrderBy(x => x), numbers.Select(n => n[^4..]).OrderBy(x => x));
        var rows = await CountersAsync(w, NumberKinds.Receipt);
        Assert.Single(rows);
        Assert.Equal(13, rows[0].NextValue);
        Assert.Equal(8, rows[0].PeriodKey.Length);
    }

    [SqlServerFact]
    public async Task The_second_first_draw_of_a_period_waits_for_the_first_and_gets_the_next_number()
    {
        var w = await fx.NewWorldAsync("Numeración espera");
        await SetPatternAsync(w, NumberKinds.CycleCount, "CC-{yyyy}-###", NumberResetPeriods.Year);
        var holdA = new TaskCompletionSource();
        var aDrew = new TaskCompletionSource<string>();
        await using var a = w.Scope();
        await using var b = w.Scope();
        var aTask = a.Db.RunInTransactionAsync(async ct =>
        {
            var n = await a.Get<INumberSequenceService>().NextNumberAsync(NumberKinds.CycleCount, NumberContext.None, ct);   // INSERT de la fila del año, con su bloqueo
            aDrew.SetResult(n);
            await holdA.Task;
            return n;
        }, default);
        var first = await aDrew.Task;
        var bTask = b.Db.RunInTransactionAsync(ct => b.Get<INumberSequenceService>().NextNumberAsync(NumberKinds.CycleCount, NumberContext.None, ct), default);
        await Task.Delay(600);
        Assert.False(bTask.IsCompleted, "La segunda alta debe esperar el bloqueo de la primera.");
        holdA.SetResult();
        await aTask;
        var second = await bTask;
        var year = first[3..7];
        Assert.Equal($"CC-{year}-001", first);
        Assert.Equal($"CC-{year}-002", second);
    }

    [SqlServerFact]
    public async Task A_rollback_gives_the_number_back()
    {
        var w = await fx.NewWorldAsync("Numeración rollback");
        await using (var s = w.Scope())
        {
            await Assert.ThrowsAsync<InvalidOperationException>(() => s.Db.RunInTransactionAsync<string>(async ct =>
            {
                await s.Get<INumberSequenceService>().NextNumberAsync(NumberKinds.CrossDock, NumberContext.None, ct);
                throw new InvalidOperationException("falla a medias");
            }, default));
        }
        Assert.Equal("XD-00001", await DrawAsync(w, NumberKinds.CrossDock));
    }

    [SqlServerFact]
    public async Task The_first_number_of_a_new_period_is_1_in_the_company_time_zone()
    {
        var w = await fx.NewWorldAsync("Numeración período");
        await SetPatternAsync(w, NumberKinds.WorkOrder, "OT-{yy}{MM}{dd}-###", NumberResetPeriods.Day);
        var lastSecond = FixedLocal(new DateTime(2026, 12, 31, 23, 59, 59));
        var firstSecond = FixedLocal(new DateTime(2027, 1, 1, 0, 0, 0));
        Assert.Equal("OT-261231-001", await DrawAsync(w, NumberKinds.WorkOrder, clock: lastSecond));
        Assert.Equal("OT-261231-002", await DrawAsync(w, NumberKinds.WorkOrder, clock: lastSecond));
        Assert.Equal("OT-270101-001", await DrawAsync(w, NumberKinds.WorkOrder, clock: firstSecond));
        Assert.Equal("OT-261231-003", await DrawAsync(w, NumberKinds.WorkOrder, clock: lastSecond));   // cada período lleva su cuenta
        var rows = await CountersAsync(w, NumberKinds.WorkOrder);
        Assert.Equal(new[] { ((int?)null, "20261231", 4L), ((int?)null, "20270101", 2L) }, rows);
    }

    [SqlServerFact]
    public async Task Changing_the_pattern_does_not_move_the_counter_and_reset_goes_back_to_the_factory()
    {
        var w = await fx.NewWorldAsync("Numeración cambio");
        Assert.Equal("PO-00001", await DrawAsync(w, NumberKinds.Purchase));
        Assert.Equal("PO-00002", await DrawAsync(w, NumberKinds.Purchase));
        await SetPatternAsync(w, NumberKinds.Purchase, "OC-{yy}-#####");
        Assert.Matches("^OC-[0-9]{2}-00003$", await DrawAsync(w, NumberKinds.Purchase));
        await using (var s = w.Scope())
        {
            var dto = await s.Get<TenantNumberingService>().ResetAsync(NumberKinds.Purchase, default);
            Assert.True(dto.IsFactory);
            Assert.Equal(4, dto.NextValue);
            Assert.Equal("PO-00004", dto.Example);
        }
        Assert.Equal("PO-00004", await DrawAsync(w, NumberKinds.Purchase));
        // la bitácora: la fila quedó auditada (TENANT_NUMBERING)
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = $"SELECT Pattern FROM dbo.TenantNumbering WHERE TenantId = {w.TenantId} AND Kind = 'PURCHASE'";
        Assert.Equal("PO-#####", (string?)await cmd.ExecuteScalarAsync());
    }

    [SqlServerFact]
    public async Task The_client_wildcard_makes_the_counter_per_client()
    {
        var w = await fx.NewWorldAsync("Numeración por cliente");
        int otherId;
        await using (var s = w.Scope())
        {
            var other = new Client
            {
                PublicId = Guid.NewGuid(), TenantId = w.TenantId, Code = "OTRO", Name = "Otro cliente", IsActive = true, CreatedAtUtc = DateTime.UtcNow,
                StatusCodeId = s.Db.StatusCodes.AsNoTracking().Single(x => x.Entity == StatusDomains.ClientStatus && x.InternalCode == ClientStatuses.Active).StatusCodeId,
            };
            s.Db.Clients.Add(other);
            await s.Db.SaveChangesAsync();
            otherId = other.ClientId;
        }
        await SetPatternAsync(w, ExitNoticeCodesKind, "SAL-{client}-###");
        Assert.Equal("SAL-C1-001", await DrawAsync(w, ExitNoticeCodesKind, NumberContext.ForClient(w.ClientId)));   // el código se lee de la base
        Assert.Equal("SAL-OTRO-001", await DrawAsync(w, ExitNoticeCodesKind, NumberContext.ForClient(otherId, "OTRO")));
        Assert.Equal("SAL-C1-002", await DrawAsync(w, ExitNoticeCodesKind, NumberContext.ForClient(w.ClientId, "C1")));
        var rows = await CountersAsync(w, ExitNoticeCodesKind);
        Assert.Contains(((int?)w.ClientId, "", 3L), rows);
        Assert.Contains(((int?)otherId, "", 2L), rows);
        // un documento que no admite {client} no lo deja guardar
        await using var s2 = w.Scope();
        var ex = await Assert.ThrowsAsync<ValidationException>(() => s2.Get<TenantNumberingService>().SaveAsync(NumberKinds.Purchase, new TenantNumberingSaveRequest("PO-{client}-###", null), default));
        Assert.Equal("El documento «Orden de compra» no tiene cliente; no puede llevar {client}.", ex.Message);
    }

    private const string ExitNoticeCodesKind = Teikem.Domain.ExitNotices.ExitNoticeCodes.NumberKind;

    [SqlServerFact]
    public async Task The_next_number_only_goes_up()
    {
        var w = await fx.NewWorldAsync("Numeración siguiente");
        Assert.Equal("LIQ-00001", await DrawAsync(w, Teikem.Domain.Fleet.SettlementCodes.NumberKind));
        await using (var s = w.Scope())
        {
            var svc = s.Get<TenantNumberingService>();
            var up = await svc.SetNextAsync(Teikem.Domain.Fleet.SettlementCodes.NumberKind, new TenantNumberingNextRequest(10), default);
            Assert.Equal(10, up.NextValue);
            Assert.Equal("LIQ-00010", up.Example);
            var bad = await Assert.ThrowsAsync<ValidationException>(() => svc.SetNextAsync(Teikem.Domain.Fleet.SettlementCodes.NumberKind, new TenantNumberingNextRequest(0), default));
            Assert.Equal("El siguiente número debe ser 1 o más.", bad.Message);
        }
        Assert.Equal("LIQ-00010", await DrawAsync(w, Teikem.Domain.Fleet.SettlementCodes.NumberKind));
        await using (var s = w.Scope())
        {
            var conflict = await Assert.ThrowsAsync<ConflictException>(() => s.Get<TenantNumberingService>().SetNextAsync(Teikem.Domain.Fleet.SettlementCodes.NumberKind, new TenantNumberingNextRequest(5), default));
            Assert.Equal("El siguiente número no puede ser menor que el último emitido (LIQ-00010).", conflict.Message);
            // igual al siguiente vale (no baja)
            Assert.Equal(11, (await s.Get<TenantNumberingService>().SetNextAsync(Teikem.Domain.Fleet.SettlementCodes.NumberKind, new TenantNumberingNextRequest(11), default)).NextValue);
        }
    }

    [SqlServerFact]
    public async Task The_next_number_of_a_per_client_document_cannot_be_raised_for_the_company()
    {
        var w = await fx.NewWorldAsync("Numeración por cliente siguiente");
        await using var s = w.Scope();
        foreach (var kind in new[] { NumberKinds.Order, NumberKinds.Invoice })
        {
            var ex = await Assert.ThrowsAsync<ValidationException>(() => s.Get<TenantNumberingService>().SetNextAsync(kind, new TenantNumberingNextRequest(50), default));
            Assert.Equal("Este número lleva el consecutivo de cada cliente; no tiene un siguiente número de la compañía.", ex.Message);
        }
    }

    [SqlServerFact]
    public async Task A_migrated_service_numbers_with_the_company_pattern_and_a_pattern_whose_next_number_exists_is_refused()
    {
        var w = await fx.NewWorldAsync("Numeración orden de venta");
        var year = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, LocalDay.DefaultZone).ToString("yy");
        await SetPatternAsync(w, SalesCodes.NumberKind, "V-{yy}-{client}{consignee}-###", NumberResetPeriods.Year);   // peor caso: 2+2+1+10+20+1+3 = 39
        await using (var s = w.Scope())
        {
            var o = await s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
                Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 1m) }, DeliveryMode: SalesDeliveryModes.Delivery), default);
            Assert.Equal($"V-{year}-C1-001", o.Number);   // el consignatario no tiene código: queda vacío
        }
        // un patrón fijo sin cliente ni período: el contador de la compañía ('') va en 1 y daría V-{aa}-C1-001, que ya existe
        await using (var s = w.Scope())
        {
            var ex = await Assert.ThrowsAsync<ConflictException>(() => s.Get<TenantNumberingService>().SaveAsync(SalesCodes.NumberKind,
                new TenantNumberingSaveRequest($"V-{year}-C1-###", NumberResetPeriods.Never), default));
            Assert.Equal($"Con ese patrón el siguiente número (V-{year}-C1-001) ya existe; suba el siguiente número.", ex.Message);
        }
    }

    [SqlServerFact]
    public async Task A_resolved_number_longer_than_40_is_a_422_and_draws_nothing()
    {
        var w = await fx.NewWorldAsync("Numeración larga");
        await SetPatternAsync(w, SalesCodes.NumberKind, "OV-{consignee}-#####");
        await using var s = w.Scope();
        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => s.Db.RunInTransactionAsync(ct =>
            s.Get<INumberSequenceService>().NextNumberAsync(SalesCodes.NumberKind, new NumberContext(ConsigneeCode: new string('X', 33)), ct), default));
        Assert.Equal("El número resultante pasa de 40 caracteres; acorte el código del consignatario.", ex.Message);
        Assert.Equal("OV-00001", await DrawAsync(w, SalesCodes.NumberKind));   // la transacción revirtió el consecutivo
    }
}
