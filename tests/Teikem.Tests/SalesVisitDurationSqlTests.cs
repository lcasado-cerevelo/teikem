using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using D = Teikem.Domain.Sales.SalesVisitDurationRules;
using F = Teikem.Domain.Sales.PurchaseFrequencyRules;
using R = Teikem.Domain.Sales.SalesFieldRules;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimientos 12 y 14) — duración de la visita, horas corregidas a mano, pedido ligado a la visita y frecuencia de compra contra SQL Server REAL armado
/// con los tres scripts de producción y el DI real (<see cref="RealOrdersFixture"/>; base desechable que se borra al terminar; se omite sin TEIKEM_TEST_SQLSERVER).
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesVisitDurationSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "2026-12-15 — Duración de la visita y pedido ligado a la visita";

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección de la duración de la visita en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    private static string Lit(DateTime d) => d.ToString("yyyy-MM-dd'T'HH:mm:ss.fffffff", CultureInfo.InvariantCulture);

    private static async Task<T> Field<T>(RealWorld w, Func<SalesFieldService, Task<T>> f, int? user = null)
    {
        await using var s = w.Scope(user);
        return await f(s.Get<SalesFieldService>());
    }

    private static async Task<T> Svc<T, TService>(RealWorld w, Func<TService, Task<T>> f, int? user = null) where TService : notnull
    {
        await using var s = w.Scope(user);
        return await f(s.Get<TService>());
    }

    private static async Task<SalesOrderDto> RequestedOrderAsync(RealWorld w, Guid? fieldVisit = null, decimal qty = 2m)
    {
        await using var s = w.Scope();
        var orders = s.Get<SalesOrderService>();
        var draft = await orders.CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
            DeliveryMode: SalesDeliveryModes.Delivery, Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, qty) }, FieldVisitId: fieldVisit), default);
        return await orders.RequestAsync(draft.PublicId, null, default);
    }

    private static Task<int?> FieldVisitOfAsync(RealWorld w, Guid order)
        => w.ScalarAsync<int?>($"SELECT FieldVisitId FROM dbo.SalesOrder WHERE PublicId = '{order}'");

    private static Task<int> VisitIdAsync(RealWorld w, Guid visit) => w.ScalarAsync<int>($"SELECT SalesFieldVisitId FROM dbo.SalesFieldVisit WHERE PublicId = '{visit}'");

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_again_without_changes_and_the_database_checks_the_time_source()
    {
        var w = await fx.NewWorldAsync("Duración sección", products: 1);
        await using (var c = new SqlConnection(w.ConnectionString))
        {
            await c.OpenAsync();
            foreach (var _ in new[] { 1, 2 })
                foreach (var batch in Batches(Section()))
                {
                    await using var cmd = c.CreateCommand();
                    cmd.CommandText = batch;
                    await cmd.ExecuteNonQueryAsync();
                }
        }
        Assert.Equal(3, await w.ScalarAsync<int>("SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.SalesFieldVisit') AND name IN ('TimeSource', 'TimesEditedAtUtc', 'TimesEditedBy')"));
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM sys.foreign_keys WHERE name = 'FK_SalesOrder_FieldVisit'"));
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM sys.indexes WHERE name = 'IX_SalesOrder_FieldVisit' AND has_filter = 1"));

        var session = await Field(w, f => f.StartAsync(new SalesFieldStartRequest(SalesFieldCodes.ModeCheckin), default));
        var visit = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(w.ClientPublicId, 18.4m, -66.1m), default));
        var bad = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.SalesFieldVisit SET TimeSource = N'GPS' WHERE PublicId = '{visit.PublicId}'"));
        Assert.Equal(547, bad.Number);   // CK_SalesFieldVisit_TimeSource: NULL o MANUAL
    }

    // ---------------------------------------------------------------- duración y horas corregidas

    [SqlServerFact]
    public async Task The_seller_corrects_the_times_of_a_visit_and_it_becomes_manual()
    {
        var w = await fx.NewWorldAsync("Duración editar", products: 1);
        var now = DateTime.UtcNow;
        var session = await Field(w, f => f.StartAsync(new SalesFieldStartRequest(SalesFieldCodes.ModeCheckin), default));
        await w.ExecAsync($"UPDATE dbo.SalesFieldSession SET StartedAtUtc = '{Lit(now.AddHours(-3))}' WHERE PublicId = '{session.PublicId}'");
        var visit = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(w.ClientPublicId, 18.4m, -66.1m, ArrivedAtUtc: now.AddHours(-2)), default));
        var left = await Field(w, f => f.LeaveAsync(session.PublicId, visit.PublicId, new SalesFieldLeaveRequest(now.AddHours(-2).AddMinutes(20)), default));
        Assert.Equal((20, SalesVisitDurationSources.Measured, false), (left.DurationMinutes, left.DurationSource, left.TimesEdited));

        var edited = await Field(w, f => f.EditVisitAsync(visit.PublicId, new SalesFieldVisitEditRequest(now.AddHours(-2).AddMinutes(-10), now.AddHours(-2).AddMinutes(35)), default));
        Assert.Equal((45, SalesVisitDurationSources.Manual, true), (edited.DurationMinutes, edited.DurationSource, edited.TimesEdited));
        Assert.Equal(D.TimeSourceManual, await w.ScalarAsync<string>($"SELECT TimeSource FROM dbo.SalesFieldVisit WHERE PublicId = '{visit.PublicId}'"));
        Assert.Equal(w.UserId, await w.ScalarAsync<int>($"SELECT TimesEditedBy FROM dbo.SalesFieldVisit WHERE PublicId = '{visit.PublicId}'"));
        // el cambio queda en la bitácora SALES_FIELD (antes y después)
        var visitId = await VisitIdAsync(w, visit.PublicId);
        Assert.True(await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE a.TenantId = {w.TenantId} AND l.InternalCode = N'{SalesFieldCodes.EntityType}' AND a.EntityId = {visitId} AND a.ChangesJson LIKE N'%TimeSource%'
            """) >= 1);

        // validaciones (400 con el mensaje exacto)
        async Task<ValidationException> Bad(SalesFieldVisitEditRequest r) => await Assert.ThrowsAsync<ValidationException>(() => Field(w, f => f.EditVisitAsync(visit.PublicId, r, default)));
        Assert.Equal(D.NothingToEditMessage, (await Bad(new SalesFieldVisitEditRequest())).Message);
        Assert.Equal(R.LeftBeforeArrivedMessage, (await Bad(new SalesFieldVisitEditRequest(LeftAtUtc: now.AddHours(-2.5)))).Message);
        Assert.Equal(R.LeftInFutureMessage, (await Bad(new SalesFieldVisitEditRequest(LeftAtUtc: now.AddHours(1)))).Message);
        Assert.Equal(R.ArrivedInFutureMessage, (await Bad(new SalesFieldVisitEditRequest(ArrivedAtUtc: now.AddHours(1)))).Message);
        Assert.Equal(R.ArrivedOutsideSessionMessage, (await Bad(new SalesFieldVisitEditRequest(ArrivedAtUtc: now.AddHours(-5)))).Message);

        // otra persona: 404 sin decir de quién es
        var other = await w.AddUserAsync("otro vendedor");
        await Assert.ThrowsAsync<NotFoundException>(() => Field(w, f => f.EditVisitAsync(visit.PublicId, new SalesFieldVisitEditRequest(LeftAtUtc: now), default), other));

        // el informe dice lo mismo que la app
        var report = await Svc<SalesFieldSessionReportDto, SalesFieldReportService>(w, r => r.SessionAsync(session.PublicId, default));
        var rv = Assert.Single(report.Visits);
        Assert.Equal((45, SalesVisitDurationSources.Manual, true), (rv.DurationMinutes, rv.DurationSource, rv.TimesEdited));
        Assert.Equal((1, 45), (report.Header.ManualVisits, report.Header.AvgVisitMinutes ?? 0));
    }

    [SqlServerFact]
    public async Task Changing_the_day_of_an_untracked_visit_moves_it_to_the_untracked_session_of_that_day()
    {
        var w = await fx.NewWorldAsync("Duración mover día", products: 1);
        var now = DateTime.UtcNow;
        var visit = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(w.ClientPublicId, now.AddMinutes(-40), now.AddMinutes(-10)), default));
        Assert.Equal((30, SalesVisitDurationSources.Measured), (visit.DurationMinutes, visit.DurationSource));
        var firstSession = await w.ScalarAsync<int>($"SELECT SalesFieldSessionId FROM dbo.SalesFieldVisit WHERE PublicId = '{visit.PublicId}'");

        var moved = await Field(w, f => f.EditVisitAsync(visit.PublicId, new SalesFieldVisitEditRequest(now.AddDays(-2), now.AddDays(-2).AddMinutes(25)), default));
        Assert.Equal((25, SalesVisitDurationSources.Manual), (moved.DurationMinutes, moved.DurationSource));
        var newSession = await w.ScalarAsync<int>($"SELECT SalesFieldSessionId FROM dbo.SalesFieldVisit WHERE PublicId = '{visit.PublicId}'");
        Assert.NotEqual(firstSession, newSession);
        Assert.Equal((SalesFieldCodes.ModeNoTrack, true), (await w.ScalarAsync<string>($"SELECT Mode FROM dbo.SalesFieldSession WHERE SalesFieldSessionId = {newSession}"),
            await w.ScalarAsync<bool>($"SELECT IsActive FROM dbo.SalesFieldSession WHERE SalesFieldSessionId = {newSession}")));
        // la jornada del día anterior se ajusta a la visita; la que quedó vacía se da de baja
        Assert.Equal(25, await w.ScalarAsync<int>($"SELECT DATEDIFF(MINUTE, StartedAtUtc, EndedAtUtc) FROM dbo.SalesFieldSession WHERE SalesFieldSessionId = {newSession}"));
        Assert.False(await w.ScalarAsync<bool>($"SELECT IsActive FROM dbo.SalesFieldSession WHERE SalesFieldSessionId = {firstSession}"));
        var tooLong = await Assert.ThrowsAsync<ValidationException>(() => Field(w, f => f.EditVisitAsync(visit.PublicId, new SalesFieldVisitEditRequest(LeftAtUtc: now.AddDays(-1).AddHours(1)), default)));
        Assert.Equal(D.TooLongMessage, tooLong.Message);
    }

    // ---------------------------------------------------------------- pedido ligado a la visita

    [SqlServerFact]
    public async Task An_order_taken_during_a_visit_is_linked_to_it_and_the_report_counts_visits_with_and_without_order()
    {
        var w = await fx.NewWorldAsync("Duración pedido", products: 1);
        var other = await w.ScalarAsync<int>($"""
            INSERT dbo.Client (PublicId, TenantId, Code, Name, StatusCodeId, IsActive, CreatedAtUtc)
            OUTPUT INSERTED.ClientId
            SELECT NEWID(), {w.TenantId}, N'C2', N'Farmacia Dos', StatusCodeId, 1, SYSUTCDATETIME() FROM dbo.StatusCode WHERE Entity = N'{StatusDomains.ClientStatus}' AND InternalCode = N'{ClientStatuses.Active}'
            """);
        var otherPublic = await w.ScalarAsync<Guid>($"SELECT PublicId FROM dbo.Client WHERE ClientId = {other}");
        var session = await Field(w, f => f.StartAsync(new SalesFieldStartRequest(SalesFieldCodes.ModeCheckin), default));
        var withOrder = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(w.ClientPublicId, 18.4m, -66.1m), default));

        // sin que la app mande la visita: al solicitar se liga sola a la visita abierta del mismo cliente y vendedor
        var order = await RequestedOrderAsync(w);
        Assert.Equal(await VisitIdAsync(w, withOrder.PublicId), await FieldVisitOfAsync(w, order.PublicId));
        // la app manda la visita: queda esa; una visita de otro cliente da 400
        var explicitOrder = await RequestedOrderAsync(w, withOrder.PublicId, 1m);
        Assert.Equal(await VisitIdAsync(w, withOrder.PublicId), await FieldVisitOfAsync(w, explicitOrder.PublicId));
        await Field(w, f => f.LeaveAsync(session.PublicId, withOrder.PublicId, null, default));
        var noOrder = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(otherPublic, 18.41m, -66.11m), default));
        var wrong = await Assert.ThrowsAsync<ValidationException>(() => RequestedOrderAsync(w, noOrder.PublicId));
        Assert.Equal(SalesFieldOrderLinkRules.VisitNotForClientMessage, wrong.Message);

        var day = await Svc<SalesFieldDayVisitsDto, SalesFieldReportService>(w, r => r.DayVisitsAsync(null, w.UserId, 3, default));
        Assert.Equal(2, day.Visits.Count);
        Assert.Equal(new[] { 1, 2 }, day.Visits.Select(v => v.Visit.Seq));
        var first = day.Visits[0];
        Assert.Equal((2, true), (first.Visit.OrderCount, first.Visit.OrderNumbers!.Contains(order.Number)));
        Assert.NotNull(first.Frequency);
        Assert.Equal((2, 3), (first.Frequency!.OrderCount, first.Frequency.Months));
        Assert.Equal(0, day.Visits[1].Visit.OrderCount);
        Assert.Equal((1, 1, 2), (day.Totals.VisitsWithOrder, day.Totals.VisitsWithoutOrder, day.Totals.OrderCount));
        var days = await Svc<SalesFieldDaysDto, SalesFieldReportService>(w, r => r.DaysAsync(null, null, w.UserId, null, default));
        Assert.Equal((1, 1), (days.Totals.VisitsWithOrder, days.Totals.VisitsWithoutOrder));
        // las mías desde la app
        var mine = await Svc<SalesFieldDayVisitsDto, SalesFieldReportService>(w, r => r.MyDayVisitsAsync(null, null, default));
        Assert.Equal((2, 6), (mine.Visits.Count, mine.Months));
        await Assert.ThrowsAsync<ValidationException>(() => Svc<SalesFieldDayVisitsDto, SalesFieldReportService>(w, r => r.DayVisitsAsync(null, w.UserId, 5, default)));
    }

    // ---------------------------------------------------------------- frecuencia de compra

    [SqlServerFact]
    public async Task The_purchase_frequency_combines_teikem_orders_and_the_history_before_the_first_order()
    {
        var w = await fx.NewWorldAsync("Frecuencia", products: 1);
        await using (var s0 = w.Scope())
        {
            var today = s0.Get<Teikem.Infrastructure.Abstractions.ITenantClock>().Today;
            // tres órdenes de Teikem: hace 40 y 10 días (solicitadas) y una cancelada (no cuenta)
            var a = await RequestedOrderAsync(w);
            var b = await RequestedOrderAsync(w);
            var cancelled = await RequestedOrderAsync(w);
            await using (var sc = w.Scope()) await sc.Get<SalesOrderService>().CancelAsync(cancelled.PublicId, "prueba", default);
            var noon = (DateOnly d) => Lit(new DateTime(d.Year, d.Month, d.Day, 16, 0, 0, DateTimeKind.Utc));
            await w.ExecAsync($"UPDATE dbo.SalesOrder SET RequestedAtUtc = '{noon(today.AddDays(-40))}' WHERE PublicId = '{a.PublicId}'");
            await w.ExecAsync($"UPDATE dbo.SalesOrder SET RequestedAtUtc = '{noon(today.AddDays(-10))}' WHERE PublicId = '{b.PublicId}'");
            // historial importado: un documento antes del primer pedido de Teikem (cuenta), uno después (ya está en Teikem: no cuenta) y una nota de crédito
            var batch = await w.ScalarAsync<int>($"""
                INSERT dbo.SalesHistoryBatch (TenantId, Kind, FileName, FileHash) OUTPUT INSERTED.SalesHistoryBatchId VALUES ({w.TenantId}, 'SALES', N'ventas.csv', REPLICATE('a', 64))
                """);
            string Line(int n, DateOnly d, string type, string doc, decimal amount) =>
                $"({w.TenantId}, {batch}, {n}, '{d:yyyy-MM-dd}', N'{type}', N'{doc}', N'Farmacia Uno', {w.ClientId}, N'MED-1', N'MED-1', 1, {amount.ToString(CultureInfo.InvariantCulture)}, 'PRODUCT')";
            await w.ExecAsync($"""
                INSERT dbo.SalesHistoryLine (TenantId, SalesHistoryBatchId, SourceLine, TxnDate, TxnType, DocNumber, ClientNameRaw, ClientId, ItemRaw, ItemSku, Quantity, Amount, LineClass)
                VALUES {Line(1, today.AddDays(-70), "Invoice", "Q-1", 30m)}, {Line(2, today.AddDays(-70), "Invoice", "Q-1", 20m)},
                       {Line(3, today.AddDays(-10), "Invoice", "Q-2", 99m)}, {Line(4, today.AddDays(-60), "Credit Memo", "CM-1", 15m)},
                       {Line(5, today.AddDays(-200), "Invoice", "Q-0", 5m)}
                """);

            var three = await Svc<ClientPurchaseFrequencyDto, PurchaseFrequencyService>(w, f => f.ForClientAsync(w.ClientPublicId, 3, default));
            Assert.Equal((3, 2, 1), (three.OrderCount, three.TeikemOrders, three.HistoryOrders));   // Q-1 (dos líneas = un documento), a y b
            Assert.Equal(30m, three.AvgDaysBetween);   // -70, -40, -10
            Assert.Equal((today.AddDays(-10), 10), (three.LastPurchaseDate!.Value, three.DaysSinceLast!.Value));
            Assert.Equal(today.AddDays(-40), three.HistoryUntil);
            var teikem = await w.ScalarAsync<decimal>($"SELECT SUM(Subtotal + ShippingCharge) FROM dbo.SalesOrder WHERE PublicId IN ('{a.PublicId}', '{b.PublicId}')");
            Assert.Equal(50m + teikem, three.TotalAmount);
            var twelve = await Svc<ClientPurchaseFrequencyDto, PurchaseFrequencyService>(w, f => f.ForClientAsync(w.ClientPublicId, 12, default));
            Assert.Equal(4, twelve.OrderCount);   // también Q-0, de hace 200 días

            // con fecha de corte del análisis anterior: el historial se corta ahí
            await w.ExecAsync($"INSERT dbo.SalesAnalysisSetting (TenantId, CutoffDate) VALUES ({w.TenantId}, '{today.AddDays(-100):yyyy-MM-dd}')");
            var cut = await Svc<ClientPurchaseFrequencyDto, PurchaseFrequencyService>(w, f => f.ForClientAsync(w.ClientPublicId, 12, default));
            Assert.Equal((3, 1), (cut.OrderCount, cut.HistoryOrders));

            // lote y listado
            var batchDto = await Svc<PurchaseFrequencyBatchDto, PurchaseFrequencyService>(w, f => f.ForClientsAsync(new PurchaseFrequencyBatchRequest(new[] { w.ClientPublicId, Guid.NewGuid() }, 6), default));
            Assert.Equal(w.ClientPublicId, Assert.Single(batchDto.Items).ClientPublicId);
            var list = await Svc<PurchaseFrequencyBatchDto, PurchaseFrequencyService>(w, f => f.ListAsync(6, null, default));
            Assert.Contains(list.Items, x => x.ClientPublicId == w.ClientPublicId);
            Assert.False(list.Restricted);
            var none = await Assert.ThrowsAsync<ValidationException>(() => Svc<PurchaseFrequencyBatchDto, PurchaseFrequencyService>(w, f => f.ForClientsAsync(new PurchaseFrequencyBatchRequest(Array.Empty<Guid>()), default)));
            Assert.Equal(F.ClientsRequiredMessage, none.Message);
            var months = await Assert.ThrowsAsync<ValidationException>(() => Svc<ClientPurchaseFrequencyDto, PurchaseFrequencyService>(w, f => f.ForClientAsync(w.ClientPublicId, 4, default)));
            Assert.Equal(F.MonthsInvalidMessage, months.Message);
            await Assert.ThrowsAsync<NotFoundException>(() => Svc<ClientPurchaseFrequencyDto, PurchaseFrequencyService>(w, f => f.ForClientAsync(Guid.NewGuid(), 6, default)));
        }
    }
}
