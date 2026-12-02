using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Numbering;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 252 — números POR CLIENTE de la orden de envío contra SQL Server REAL (<see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER):
/// el contador es de cada cliente (también con el patrón de la compañía), la factura del cliente sale FCL- por omisión, el reinicio de la compañía
/// corre por cliente con su propia clave de período, dos altas simultáneas del mismo cliente no repiten número, y una orden real (OrderService)
/// toma el formato propio del cliente con {consignee} sin tocar los números ya emitidos.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class ClientNumberingLote252SqlTests(RealOrdersFixture fx)
{
    private static TenantClock FixedLocal(DateTime local)
        => new(LocalDay.DefaultZone, () => TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(local, DateTimeKind.Unspecified), LocalDay.DefaultZone));

    private static async Task<string> DrawAsync(RealWorld w, string kind, NumberContext ctx, ITenantClock? clock = null)
    {
        await using var s = w.Scope();
        var svc = clock is null ? s.Get<INumberSequenceService>() : new NumberSequenceService(s.Db, s.Tenant, s.Get<INumberPatternProvider>(), clock);
        return await s.Db.RunInTransactionAsync(ct => svc.NextNumberAsync(kind, ctx, ct), default);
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

    private static async Task<int> SecondClientAsync(RealWorld w, string code = "C2")
    {
        await using var s = w.Scope();
        var status = await s.Db.StatusCodes.AsNoTracking().Where(x => x.Entity == StatusDomains.ClientStatus && x.InternalCode == ClientStatuses.Active).Select(x => x.StatusCodeId).SingleAsync();
        var c = new Client { PublicId = Guid.NewGuid(), TenantId = w.TenantId, Code = code, Name = "Cliente " + code, StatusCodeId = status, IsActive = true, CreatedAtUtc = DateTime.UtcNow };
        s.Db.Clients.Add(c);
        await s.Db.SaveChangesAsync();
        return c.ClientId;
    }

    [SqlServerFact]
    public async Task Each_client_has_its_own_counter_and_the_client_invoice_is_FCL_by_default()
    {
        var w = await fx.NewWorldAsync("L252 por cliente");
        var c2 = await SecondClientAsync(w);
        Assert.Equal("ORD-00001", await DrawAsync(w, NumberKinds.Order, NumberContext.ForClientNumber(w.ClientId, "C1", null, "")));
        Assert.Equal("ORD-00002", await DrawAsync(w, NumberKinds.Order, NumberContext.ForClientNumber(w.ClientId, "C1", null, "")));
        Assert.Equal("ORD-00001", await DrawAsync(w, NumberKinds.Order, NumberContext.ForClientNumber(c2, "C2", null, "")));
        Assert.Equal("FCL-00001", await DrawAsync(w, NumberKinds.Invoice, NumberContext.ForClientNumber(w.ClientId, "C1", null, "")));
        Assert.Equal(new[] { ((int?)w.ClientId, "", 3L), ((int?)c2, "", 2L) }, await CountersAsync(w, NumberKinds.Order));
        // un formato propio sigue con el MISMO contador del cliente (los números ya emitidos no cambian; el consecutivo sigue)
        Assert.Equal("AX-00003", await DrawAsync(w, NumberKinds.Order, NumberContext.ForClientNumber(w.ClientId, "C1", "AX-#####", "")));
    }

    [SqlServerFact]
    public async Task The_company_reset_runs_per_client_with_its_own_period_key()
    {
        var w = await fx.NewWorldAsync("L252 reinicio");
        var c2 = await SecondClientAsync(w);
        await using (var s = w.Scope())
            await s.Get<TenantNumberingService>().SaveAsync(NumberKinds.Order, new TenantNumberingSaveRequest("ORD-{yyyy}-#####", NumberResetPeriods.Year), default);
        var lastSecond = FixedLocal(new DateTime(2026, 12, 31, 23, 59, 59));
        var firstSecond = FixedLocal(new DateTime(2027, 1, 1, 0, 0, 0));
        NumberContext C1() => NumberContext.ForClientNumber(w.ClientId, "C1", null, "");
        Assert.Equal("ORD-2026-00001", await DrawAsync(w, NumberKinds.Order, C1(), lastSecond));
        Assert.Equal("ORD-2026-00002", await DrawAsync(w, NumberKinds.Order, C1(), lastSecond));
        Assert.Equal("ORD-2027-00001", await DrawAsync(w, NumberKinds.Order, C1(), firstSecond));
        Assert.Equal("ORD-2026-00001", await DrawAsync(w, NumberKinds.Order, NumberContext.ForClientNumber(c2, "C2", null, ""), lastSecond));
        Assert.Equal(new[] { ((int?)w.ClientId, "2026", 3L), ((int?)w.ClientId, "2027", 2L), ((int?)c2, "2026", 2L) }, await CountersAsync(w, NumberKinds.Order));
        // el cliente con formato propio SIN año no se reinicia (fila de siempre)
        Assert.Equal("AX-00001", await DrawAsync(w, NumberKinds.Order, NumberContext.ForClientNumber(c2, "C2", "AX-#####", ""), firstSecond));
        // {client} en el patrón de la compañía de un número por cliente no se guarda
        await using (var s = w.Scope())
        {
            var ex = await Assert.ThrowsAsync<ValidationException>(() => s.Get<TenantNumberingService>().SaveAsync(NumberKinds.Order, new TenantNumberingSaveRequest("ORD-{client}-#####", NumberResetPeriods.Never), default));
            Assert.Contains("ya lleva el consecutivo de cada cliente", string.Join(" ", ex.Errors!.SelectMany(e => e.Value)));
        }
    }

    [SqlServerFact]
    public async Task Simultaneous_draws_of_the_same_client_never_repeat_a_number()
    {
        var w = await fx.NewWorldAsync("L252 simultáneas");
        await using (var s = w.Scope())
            await s.Get<TenantNumberingService>().SaveAsync(NumberKinds.Invoice, new TenantNumberingSaveRequest("FCL-{yy}{MM}{dd}-####", NumberResetPeriods.Day), default);
        var numbers = await Task.WhenAll(Enumerable.Range(0, 12).Select(_ => Task.Run(() =>
            DrawAsync(w, NumberKinds.Invoice, NumberContext.ForClientNumber(w.ClientId, "C1", null, "")))));
        Assert.Equal(12, numbers.Distinct().Count());
        Assert.Equal(Enumerable.Range(1, 12).Select(i => i.ToString("0000")).OrderBy(x => x), numbers.Select(n => n[^4..]).OrderBy(x => x));
        var rows = await CountersAsync(w, NumberKinds.Invoice);
        Assert.Single(rows);
        Assert.Equal(w.ClientId, rows[0].ClientId);
        Assert.Equal(13, rows[0].NextValue);
    }

    [SqlServerFact]
    public async Task Simultaneous_real_orders_of_the_same_client_and_consignee_never_repeat_numbers_or_waybills()
    {
        var w = await fx.NewWorldAsync("L252 altas simultáneas");
        await using (var s = w.Scope())
        {
            var loc = await s.Db.Locations.SingleAsync(l => l.PublicId == w.ConsigneePublicId);
            loc.Code = "C0457";
            await s.Db.SaveChangesAsync();
            await s.Get<ClientService>().UpdateNumberSettingsAsync(w.ClientPublicId, new ClientNumberSettingsRequest(null, null, "AX-{consignee}-####", null, null), default);
        }
        var req = new OrderCreateRequest(w.ClientPublicId, w.ConsigneePublicId, null, null, "STANDARD", null,
            new List<OrderPackageLineRequest> { new("BOX", "Cajas", 1) }, null, null, null, null, null, null, null);
        var created = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => Task.Run(async () =>
        {
            await using var s = w.Scope();
            return await s.Get<OrderService>().CreateAsync(req, OrderScope.Any, null, default);
        })));
        Assert.Equal(Enumerable.Range(1, 6).Select(i => $"AX-C0457-{i:0000}"), created.Select(o => o.OrderNumber).OrderBy(x => x));
        Assert.Equal(Enumerable.Range(1, 6).Select(i => $"FCL-{i:00000}"), created.Select(o => o.ClientInvoiceNumber).OrderBy(x => x));
        await using (var s = w.Scope())
        {
            var ids = created.Select(o => o.PublicId).ToList();
            var waybills = await s.Db.TransportOrders.AsNoTracking().Where(o => ids.Contains(o.PublicId)).Select(o => o.WaybillNumber).ToListAsync();
            Assert.Equal(6, waybills.Distinct().Count());
            Assert.All(waybills, wb => Assert.StartsWith("C1C0457", wb));   // el conduce del Lote 110 no cambia: {cliente}{consignatario}{aammdd}{secuencial del día}
        }
    }

    [SqlServerFact]
    public async Task A_real_order_takes_the_own_format_with_the_consignee_and_issued_numbers_do_not_change()
    {
        var w = await fx.NewWorldAsync("L252 orden real");
        var req = new OrderCreateRequest(w.ClientPublicId, w.ConsigneePublicId, null, null, "STANDARD", null,
            new List<OrderPackageLineRequest> { new("BOX", "Cajas", 1) }, null, null, null, null, null, null, null);
        Guid first;
        await using (var s = w.Scope())
        {
            var created = await s.Get<OrderService>().CreateAsync(req, OrderScope.Any, null, default);
            first = created.PublicId;
            Assert.Equal("ORD-00001", created.OrderNumber);
            Assert.Equal("FCL-00001", created.ClientInvoiceNumber);
        }
        // el consignatario recibe su código y el cliente un formato propio con {consignee} y el año
        await using (var s = w.Scope())
        {
            var loc = await s.Db.Locations.SingleAsync(l => l.PublicId == w.ConsigneePublicId);
            loc.Code = "C0457";
            await s.Db.SaveChangesAsync();
            var clients = s.Get<ClientService>();
            var bad = await Assert.ThrowsAsync<ValidationException>(() => clients.UpdateNumberSettingsAsync(w.ClientPublicId, new ClientNumberSettingsRequest(null, null, "AX-{client}-###", null, null), default));
            Assert.Equal(NumberTemplate.ClientPatternClientMessage, bad.Errors!["orderNumberFormat"].Single());
            var detail = await clients.UpdateNumberSettingsAsync(w.ClientPublicId, new ClientNumberSettingsRequest(null, null, "AX-{consignee}-{yyyy}-###", null, null), default);
            Assert.Equal("AX-{consignee}-{yyyy}-###", detail.NumberSettings!.EffectiveOrderNumberFormat);
            Assert.Equal("FCL-#####", detail.NumberSettings.EffectiveInvoiceNumberFormat);   // sin formato propio: el de la compañía (fábrica FCL-)
            // la vista previa del siguiente número no consume nada y usa un consignatario del cliente con código
            var preview = await clients.PreviewClientNumberAsync(w.ClientPublicId, "ORDER", null, default);
            Assert.True(preview.IsOwn);
            Assert.Equal(2, preview.NextValue);
            Assert.Equal("C0457", preview.ConsigneeCode);
            Assert.Equal("ORD-#####", preview.CompanyPattern);
            var badPreview = await Assert.ThrowsAsync<ValidationException>(() => clients.PreviewClientNumberAsync(w.ClientPublicId, "ORDER", "X-{client}-##", default));
            Assert.Equal(NumberTemplate.ClientPatternClientMessage, badPreview.Errors!["pattern"].Single());
        }
        var year = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, LocalDay.DefaultZone).Year;
        await using (var s = w.Scope())
        {
            var created = await s.Get<OrderService>().CreateAsync(req, OrderScope.Any, null, default);
            Assert.Equal($"AX-C0457-{year}-002", created.OrderNumber);   // el consecutivo del cliente sigue (2)
            Assert.Equal("FCL-00002", created.ClientInvoiceNumber);
        }
        await using (var s = w.Scope())
        {
            var o = await s.Db.TransportOrders.AsNoTracking().SingleAsync(x => x.PublicId == first);
            Assert.Equal("ORD-00001", o.OrderNumber);   // el número ya emitido no cambió
            Assert.Equal("FCL-00001", o.ClientInvoiceNumber);
        }
    }
}
