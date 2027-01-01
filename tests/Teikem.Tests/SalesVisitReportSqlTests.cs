using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using R = Teikem.Domain.Sales.SalesVisitReportRules;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 1) — el informe diario de visitas contra SQL Server REAL armado con los tres scripts de producción y el DI real
/// (<see cref="RealOrdersFixture"/>; base desechable que se borra al terminar; se omite sin TEIKEM_TEST_SQLSERVER): la sección SQL dos veces, el formulario por
/// visita (borrador, valores de la última visita, ORDER con pedido ligado), pendientes, someter (aviso al supervisor), solo lectura, reabrir (aviso al vendedor),
/// borrar el registro de una visita, la lista del supervisor, el PDF y el aislamiento entre vendedores.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesVisitReportSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "2026-12-15 — Informe diario de visitas";

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del informe diario de visitas en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    /// <summary>
    /// «Hace N minutos», pero sin salirse del día de hoy de la compañía: varias pruebas registran una visita de hace un rato y someten el informe
    /// de HOY, y corridas en la primera media hora después de la medianoche de Puerto Rico la visita caía en ayer («Este día no tiene visitas…»;
    /// pasó en el CI el 2027-01-01). Cerca de la medianoche los minutos se encogen en proporción: el orden entre visitas se conserva.
    /// </summary>
    private static DateTime MinutesAgoToday(int minutes)
    {
        var clock = Teikem.Infrastructure.Abstractions.TenantClock.Default;
        var now = DateTime.UtcNow;
        var start = clock.StartOfDayUtc(clock.Today);
        var wanted = now.AddMinutes(-minutes);
        return wanted > start.AddHours(1) ? wanted : now - TimeSpan.FromTicks((now - start).Ticks / 120 * Math.Min(minutes, 119));
    }

    private static async Task<T> Rep<T>(RealWorld w, Func<SalesVisitReportService, Task<T>> f, int? user = null)
    {
        await using var s = w.Scope(user);
        return await f(s.Get<SalesVisitReportService>());
    }

    private static async Task Act(RealWorld w, Func<SalesVisitReportService, Task> f, int? user = null)
    {
        await using var s = w.Scope(user);
        await f(s.Get<SalesVisitReportService>());
    }

    private static async Task<T> Field<T>(RealWorld w, Func<SalesFieldService, Task<T>> f, int? user = null)
    {
        await using var s = w.Scope(user);
        return await f(s.Get<SalesFieldService>());
    }

    private static async Task<SalesOrderDto> RequestedOrderAsync(RealWorld w, Guid? fieldVisit = null)
    {
        await using var s = w.Scope();
        var orders = s.Get<SalesOrderService>();
        var draft = await orders.CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
            DeliveryMode: SalesDeliveryModes.Delivery, Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 2m) }, FieldVisitId: fieldVisit), default);
        return await orders.RequestAsync(draft.PublicId, null, default);
    }

    private static async Task<Guid> SecondClientAsync(RealWorld w)
    {
        var id = await w.ScalarAsync<int>($"""
            INSERT dbo.Client (PublicId, TenantId, Code, Name, StatusCodeId, IsActive, CreatedAtUtc)
            OUTPUT INSERTED.ClientId
            SELECT NEWID(), {w.TenantId}, N'C2', N'Farmacia Dos', StatusCodeId, 1, SYSUTCDATETIME() FROM dbo.StatusCode WHERE Entity = N'{StatusDomains.ClientStatus}' AND InternalCode = N'{ClientStatuses.Active}'
            """);
        return await w.ScalarAsync<Guid>($"SELECT PublicId FROM dbo.Client WHERE ClientId = {id}");
    }

    private static Task<int> OutboxAsync(RealWorld w, string eventCode)
        => w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationOutbox WHERE TenantId = {w.TenantId} AND EventCode = '{eventCode}'");

    private static SalesVisitFormRequest Complete(SalesVisitReportCatalogDto catalog, int monitors = 4, string reason = SalesVisitNoOrderReasons.HasStock) => new(
        Actions: new[] { SalesVisitActions.Offer, SalesVisitActions.FollowUp }, ContactRole: SalesVisitContactRoles.Buyer, ContactName: "Edamirie",
        NoOrderReason: reason, Inventory: new[] { new SalesVisitInventoryRequest(catalog.InventoryCategories.Single(c => c.Code == "M").PublicId, monitors) },
        Competitors: new[] { new SalesVisitCompetitorRequest(SalesVisitCompetitorPlaces.Floor, catalog.CompetitorBrands.Single(b => b.Name == "QC").PublicId),
            new SalesVisitCompetitorRequest(SalesVisitCompetitorPlaces.PharmacyCounter, OtherName: "Marca nueva") },
        Note: "Hablé con la compradora");

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_again_without_changes_and_seeds_catalogs_statuses_and_the_permission()
    {
        var w = await fx.NewWorldAsync("Informe sección", products: 1);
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
        Assert.Equal(7, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'SalesVisitAction'"));
        Assert.Equal(6, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'SalesVisitContactRole'"));
        Assert.Equal(7, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'SalesVisitNoOrderReason'"));
        Assert.Equal(2, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'SalesVisitCompetitorPlace'"));
        Assert.Equal(2, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.StatusCode WHERE Entity = N'{SalesVisitReportCodes.StatusDomain}'"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'{SalesVisitReportCodes.EntityType}'"));
        // la compañía creada antes de correr la sección otra vez recibió sus catálogos por omisión, una sola vez
        Assert.Equal(4, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.VisitInventoryCategory WHERE TenantId = {w.TenantId}"));
        Assert.Equal(8, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.CompetitorBrand WHERE TenantId = {w.TenantId}"));
        // el permiso: en las plantillas del supervisor, la oficina y el administrador, nunca en la del vendedor
        var roles = await w.ScalarAsync<int>("""
            SELECT COUNT(DISTINCT r.Name) FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
            WHERE p.Code = 'sales.visitreport.review' AND r.TenantId IS NULL AND r.Name IN (N'TenantAdmin', N'SalesSupervisor', N'SalesOffice')
            """);
        Assert.Equal(3, roles);
        Assert.Equal(0, await w.ScalarAsync<int>("""
            SELECT COUNT(*) FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
            WHERE p.Code = 'sales.visitreport.review' AND r.TenantId IS NULL AND r.Name = N'Sales'
            """));
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.AppliedMigration WHERE Code = 'D20261215_VISITREPORT_REVIEW'"));
        // los CHECK de la base: cantidad del inventario y marca u «otra»
        var catalog = await Rep(w, r => r.CatalogAsync(false, default));
        var session = await Field(w, f => f.StartAsync(new SalesFieldStartRequest(SalesFieldCodes.ModeCheckin), default));
        var visit = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(w.ClientPublicId, 18.4m, -66.1m), default));
        await Rep(w, r => r.SaveVisitFormAsync(visit.PublicId, Complete(catalog), default));
        var reportId = await w.ScalarAsync<int>($"SELECT r.SalesVisitReportId FROM dbo.SalesVisitReport r JOIN dbo.SalesFieldVisit v ON v.SalesFieldVisitId = r.SalesFieldVisitId WHERE v.PublicId = '{visit.PublicId}'");
        var bad = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.SalesVisitReportInventory SET Quantity = 100000 WHERE SalesVisitReportId = {reportId}"));
        Assert.Equal(547, bad.Number);
        var both = await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.SalesVisitReportCompetitor SET OtherName = N'x' WHERE SalesVisitReportId = {reportId} AND CompetitorBrandId IS NOT NULL"));
        Assert.Equal(547, both.Number);
    }

    // ---------------------------------------------------------------- el vendedor

    [SqlServerFact]
    public async Task The_seller_fills_the_visits_submits_the_day_and_it_becomes_read_only()
    {
        var w = await fx.NewWorldAsync("Informe vendedor", products: 1);
        var catalog = await Rep(w, r => r.CatalogAsync(false, default));
        Assert.Equal(new[] { "M", "T", "L", "LD" }, catalog.InventoryCategories.Select(c => c.Code));
        Assert.Equal("Tomé orden", catalog.Actions.Single(a => a.Code == SalesVisitActions.Order).Label);
        var second = await SecondClientAsync(w);
        var session = await Field(w, f => f.StartAsync(new SalesFieldStartRequest(SalesFieldCodes.ModeCheckin), default));
        var withOrder = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(w.ClientPublicId, 18.4m, -66.1m), default));
        var order = await RequestedOrderAsync(w, withOrder.PublicId);
        await Field(w, f => f.LeaveAsync(session.PublicId, withOrder.PublicId, null, default));
        var untracked = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(second, MinutesAgoToday(5)), default));

        // sin formularios: las dos visitas pendientes y no se somete (400 con el mensaje exacto y las visitas)
        var day = await Rep(w, r => r.MyDayAsync(null, null, default));
        Assert.Equal((SalesVisitReportCodes.Draft, true, (Guid?)null), (day.Status, day.CanEdit, day.ReportPublicId));
        Assert.Equal(2, day.PendingVisitIds.Count);
        Assert.Equal(new[] { R.MissingForm }, day.Visits[0].Form.Missing);
        var pending = await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.SubmitAsync(null, default)));
        Assert.Equal("Quedan visitas por completar (2): Farmacia Dos, Farmacia Uno.", pending.Message);   // en orden de llegada
        Assert.Equal(2, pending.Errors!["visits"].Length);

        // el formulario de la visita con pedido: ORDER sale marcado solo y no pide la razón
        var ctx = await Rep(w, r => r.VisitFormAsync(withOrder.PublicId, 3, default));
        Assert.Equal((false, true, false), (ctx.Form.Saved, ctx.HasLinkedOrder, ctx.ReadOnly));
        Assert.Equal(new[] { SalesVisitActions.Order }, ctx.Form.Actions);
        Assert.Equal("Ponce", ctx.Town);
        Assert.Equal(3, ctx.Visit.Frequency!.Months);
        var reasonWithOrder = await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.SaveVisitFormAsync(withOrder.PublicId, Complete(catalog), default)));
        Assert.Equal(R.ReasonWithOrderMessage, reasonWithOrder.Message);
        var saved = await Rep(w, r => r.SaveVisitFormAsync(withOrder.PublicId, new SalesVisitFormRequest(new[] { SalesVisitActions.Collection }, SalesVisitContactRoles.PharmacyCounter,
            CollectionAmount: 150.555m), default));
        Assert.Equal(new[] { SalesVisitActions.Order, SalesVisitActions.Collection }, saved.Form.Actions);
        Assert.Equal((false, 150.56m), (saved.Form.Pending, saved.Form.CollectionAmount!.Value));

        // la otra visita, a medias (borrador) y luego completa; validaciones con su mensaje exacto
        var half = await Rep(w, r => r.SaveVisitFormAsync(untracked.PublicId, new SalesVisitFormRequest(new[] { SalesVisitActions.Offer }), default));
        Assert.Equal(new[] { R.MissingContactRole, R.MissingNoOrderReason }, half.Form.Missing);
        async Task<string> Bad(SalesVisitFormRequest req) => (await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.SaveVisitFormAsync(untracked.PublicId, req, default)))).Message;
        Assert.Equal(R.ActionInvalidMessage, await Bad(new SalesVisitFormRequest(new[] { "BAILAR" })));
        Assert.Equal(R.InventoryCategoryUnknownMessage, await Bad(new SalesVisitFormRequest(Inventory: new[] { new SalesVisitInventoryRequest(Guid.NewGuid(), 1) })));
        Assert.Equal(R.CompetitorBrandUnknownMessage, await Bad(new SalesVisitFormRequest(Competitors: new[] { new SalesVisitCompetitorRequest(SalesVisitCompetitorPlaces.Floor, Guid.NewGuid()) })));
        Assert.Equal(R.CollectionWithoutActionMessage, await Bad(new SalesVisitFormRequest(new[] { SalesVisitActions.Offer }, CollectionAmount: 5m)));
        Assert.Equal(R.FollowUpBeforeVisitMessage, await Bad(new SalesVisitFormRequest(FollowUpDate: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-3)))));
        var full = await Rep(w, r => r.SaveVisitFormAsync(untracked.PublicId, Complete(catalog) with { FollowUpDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(20)) }, default));
        Assert.False(full.Form.Pending);
        Assert.Equal(("QC", SalesVisitCompetitorPlaces.Floor, true), (full.Form.Competitors.Single(x => !x.IsOther).Name, full.Form.Competitors.Single(x => !x.IsOther).Place, full.Form.Competitors[0].IsOther));   // recetario primero
        // PUT idempotente: repetirlo no duplica nada
        await Rep(w, r => r.SaveVisitFormAsync(untracked.PublicId, Complete(catalog) with { FollowUpDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(20)) }, default));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesVisitReport WHERE TenantId = {w.TenantId} AND IsActive = 1 AND SalesFieldVisitId = (SELECT SalesFieldVisitId FROM dbo.SalesFieldVisit WHERE PublicId = '{untracked.PublicId}')"));
        Assert.Equal(2, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesVisitReportCompetitor WHERE TenantId = {w.TenantId}"));

        // el informe: resumen, órdenes del día y texto
        day = await Rep(w, r => r.MyDayAsync(null, null, default));
        Assert.Empty(day.PendingVisitIds);
        Assert.NotNull(day.ReportPublicId);
        Assert.Equal((2, 1, 1, 1, 150.56m), (day.Summary.VisitCount, day.Summary.VisitsWithOrder, day.Summary.OrderCount, day.Summary.Collections, day.Summary.CollectionAmount));
        Assert.Equal(order.Number, Assert.Single(day.Orders).Number);
        Assert.Equal("Ponce", day.Orders[0].Town);
        Assert.Equal(withOrder.PublicId, day.Orders[0].VisitPublicId);
        Assert.Equal("Tiene inventario", Assert.Single(day.Summary.Barriers).Label);
        Assert.Equal("M4", day.Visits.Single(v => v.Day.Visit.VisitPublicId == untracked.PublicId).InventoryText);
        Assert.Contains(day.Narrative, p => p.StartsWith("Farmacia Dos", StringComparison.Ordinal) && p.Contains("inventario: Monitores 4", StringComparison.Ordinal));

        // someter: estatus, historial, aviso al supervisor (solo campana) y luego solo lectura
        var submitted = await Rep(w, r => r.SubmitAsync(new SalesDailyVisitReportSubmitRequest(Conclusion: "Ajustar la ruta del viernes"), default));
        Assert.Equal((SalesVisitReportCodes.Submitted, false), (submitted.Status, submitted.CanEdit));
        Assert.Equal("Ajustar la ruta del viernes", submitted.Conclusion);
        Assert.NotNull(submitted.SubmittedAtUtc);
        Assert.Equal(1, await OutboxAsync(w, SalesVisitReportEventCodes.Submitted));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationRule WHERE TenantId = {w.TenantId} AND ScopeKey = N'{SalesVisitReportNoticeRules.SubmittedScopeKey}'"));
        Assert.Equal("APP", await w.ScalarAsync<string>($"""
            SELECT STRING_AGG(c.Channel, ',') FROM dbo.NotificationRuleChannel c JOIN dbo.NotificationRule r ON r.NotificationRuleId = c.NotificationRuleId
            WHERE r.TenantId = {w.TenantId} AND r.ScopeKey = N'{SalesVisitReportNoticeRules.SubmittedScopeKey}'
            """));
        Assert.Equal(2, await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.EntityStatusHistory h JOIN dbo.LookupCode l ON l.LookupCodeId = h.EntityTypeLookupId
            WHERE h.TenantId = {w.TenantId} AND l.InternalCode = N'{SalesVisitReportCodes.EntityType}'
            """));
        var readOnly = await Assert.ThrowsAsync<ConflictException>(() => Rep(w, r => r.SaveVisitFormAsync(untracked.PublicId, Complete(catalog), default)));
        Assert.Equal(R.SubmittedReadOnlyMessage, readOnly.Message);
        Assert.Equal(R.SubmittedReadOnlyMessage, (await Assert.ThrowsAsync<ConflictException>(() => Act(w, r => r.DeleteVisitAsync(untracked.PublicId, default)))).Message);
        Assert.Equal(R.SubmittedReadOnlyMessage, (await Assert.ThrowsAsync<ConflictException>(() =>
            Field(w, f => f.EditVisitAsync(untracked.PublicId, new SalesFieldVisitEditRequest(LeftAtUtc: DateTime.UtcNow), default)))).Message);
        Assert.Equal(R.AlreadySubmittedMessage, (await Assert.ThrowsAsync<ConflictException>(() => Rep(w, r => r.SubmitAsync(null, default)))).Message);
        Assert.True((await Rep(w, r => r.VisitFormAsync(untracked.PublicId, null, default))).ReadOnly);

        // el PDF del día
        var pdf = await Rep(w, r => r.MyPdfAsync(null, default));
        Assert.StartsWith("%PDF", System.Text.Encoding.ASCII.GetString(pdf.Content, 0, 4));
        Assert.StartsWith("informe-visitas-", pdf.FileName);
    }

    [SqlServerFact]
    public async Task The_next_visit_starts_with_what_was_said_last_time_and_another_seller_cannot_touch_it()
    {
        var w = await fx.NewWorldAsync("Informe última visita", products: 1);
        var catalog = await Rep(w, r => r.CatalogAsync(false, default));
        var first = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(w.ClientPublicId, DateTime.UtcNow.AddHours(-20), DateTime.UtcNow.AddHours(-19.5)), default));
        await Rep(w, r => r.SaveVisitFormAsync(first.PublicId, Complete(catalog, monitors: 7), default));
        var last = await Rep(w, r => r.LastForClientAsync(w.ClientPublicId, default));
        Assert.True(last.Found);
        Assert.Equal(7, last.Previous!.Inventory.Single().Quantity);

        var today = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(w.ClientPublicId, MinutesAgoToday(10)), default));
        var ctx = await Rep(w, r => r.VisitFormAsync(today.PublicId, null, default));
        Assert.False(ctx.Form.Saved);
        Assert.Equal((7, SalesVisitContactRoles.Buyer, "Edamirie"), (ctx.Form.Inventory.Single().Quantity, ctx.Form.ContactRole, ctx.Form.ContactName));
        Assert.Equal(2, ctx.Form.Competitors.Count);
        Assert.Equal(first.PublicId, ctx.Previous!.VisitPublicId);

        var other = await w.AddUserAsync("otra vendedora");
        await Assert.ThrowsAsync<NotFoundException>(() => Rep(w, r => r.VisitFormAsync(today.PublicId, null, default), other));
        await Assert.ThrowsAsync<NotFoundException>(() => Rep(w, r => r.SaveVisitFormAsync(today.PublicId, Complete(catalog), default), other));
        await Assert.ThrowsAsync<NotFoundException>(() => Act(w, r => r.DeleteVisitAsync(today.PublicId, default), other));
        Assert.Empty((await Rep(w, r => r.MyDayAsync(null, null, default), other)).Visits);
    }

    [SqlServerFact]
    public async Task Deleting_a_visit_record_is_a_soft_delete_and_a_visit_with_an_order_cannot_be_deleted()
    {
        var w = await fx.NewWorldAsync("Informe borrar", products: 1);
        var catalog = await Rep(w, r => r.CatalogAsync(false, default));
        var visit = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(w.ClientPublicId, MinutesAgoToday(30)), default));
        await Rep(w, r => r.SaveVisitFormAsync(visit.PublicId, Complete(catalog), default));
        var sessionId = await w.ScalarAsync<int>($"SELECT SalesFieldSessionId FROM dbo.SalesFieldVisit WHERE PublicId = '{visit.PublicId}'");
        await Rep(w, async r => { await r.DeleteVisitAsync(visit.PublicId, default); return 0; });
        Assert.False(await w.ScalarAsync<bool>($"SELECT IsActive FROM dbo.SalesFieldVisit WHERE PublicId = '{visit.PublicId}'"));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesVisitReport WHERE TenantId = {w.TenantId} AND IsActive = 1"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesVisitReport WHERE TenantId = {w.TenantId}"));   // nunca DELETE
        Assert.False(await w.ScalarAsync<bool>($"SELECT IsActive FROM dbo.SalesFieldSession WHERE SalesFieldSessionId = {sessionId}"));   // la jornada sin rastreo quedó vacía
        Assert.Empty((await Rep(w, r => r.MyDayAsync(null, null, default))).Visits);

        var session = await Field(w, f => f.StartAsync(new SalesFieldStartRequest(SalesFieldCodes.ModeCheckin), default));
        var sold = await Field(w, f => f.AddVisitAsync(session.PublicId, new SalesFieldVisitRequest(w.ClientPublicId, 18.4m, -66.1m), default));
        await RequestedOrderAsync(w, sold.PublicId);
        Assert.Equal(R.DeleteWithOrdersMessage, (await Assert.ThrowsAsync<ConflictException>(() => Act(w, r => r.DeleteVisitAsync(sold.PublicId, default)))).Message);
    }

    // ---------------------------------------------------------------- el supervisor

    [SqlServerFact]
    public async Task The_supervisor_lists_reviews_and_reopens_and_the_seller_is_notified()
    {
        var w = await fx.NewWorldAsync("Informe supervisor", products: 1);
        var catalog = await Rep(w, r => r.CatalogAsync(false, default));
        var seller = await w.AddUserAsync("vendedora");
        var visit = await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(w.ClientPublicId, MinutesAgoToday(30)), default), seller);
        await Field(w, f => f.AddUntrackedVisitAsync(new SalesFieldUntrackedVisitRequest(w.ClientPublicId, MinutesAgoToday(20)), default));   // otro vendedor (el de la prueba), sin formulario

        var list = await Rep(w, r => r.ListAsync(null, null, null, null, default));
        Assert.Equal(2, list.Rows.Count);
        var row = list.Rows.Single(x => x.UserId == seller);
        Assert.Equal((SalesVisitReportCodes.Draft, 1, 1, 0, (Guid?)null), (row.Status, row.VisitCount, row.PendingCount, row.CompletedCount, row.ReportPublicId));
        Assert.Contains(list.Sellers, s => s.UserId == seller);

        await Rep(w, r => r.SaveVisitFormAsync(visit.PublicId, Complete(catalog), default), seller);
        await Rep(w, r => r.SubmitAsync(null, default), seller);
        var submittedOnly = await Rep(w, r => r.ListAsync(null, null, null, SalesVisitReportCodes.Submitted, default));
        row = Assert.Single(submittedOnly.Rows);
        Assert.Equal((seller, 0, 1), (row.UserId, row.PendingCount, row.FollowUps));
        Assert.Equal(2, list.Totals.Drafts);
        var after = await Rep(w, r => r.ListAsync(null, null, null, null, default));
        Assert.Equal((1, 1), (after.Totals.Submitted, after.Totals.Drafts));
        Assert.Single((await Rep(w, r => r.ListAsync(null, null, null, SalesVisitReportCodes.Draft, default))).Rows);
        Assert.Equal(R.StatusFilterInvalidMessage, (await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.ListAsync(null, null, null, "LISTO", default)))).Message);
        Assert.Equal(R.ListRangeMessage, (await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.ListAsync(DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-200)), null, null, null, default)))).Message);

        // el detalle es el mismo informe del vendedor
        var detail = await Rep(w, r => r.DayAsync(seller, null, 12, default));
        Assert.Equal((SalesVisitReportCodes.Submitted, false, 12), (detail.Status, detail.CanEdit, detail.Months));
        Assert.Equal(visit.PublicId, Assert.Single(detail.Visits).Day.Visit.VisitPublicId);

        // a quién le llega el aviso: quienes revisan, nunca el vendedor
        await using (var s = w.Scope())
        {
            var content = s.Get<IEnumerable<INotificationContentProvider>>().OfType<SalesVisitReportNoticeContent>().Single();
            var reportId = detail.ReportPublicId!.Value.ToString("N");
            var none = await content.RecipientsAsync(w.TenantId, SalesVisitReportEventCodes.Submitted, SalesVisitReportContextRecipients.Reviewers,
                new Dictionary<string, string> { ["reportPublicId"] = reportId }, default);
            Assert.Equal(SalesVisitReportNoticeContent.NoReviewersReason, none.EmptyReason);
            var built = await content.BuildAsync(new NotificationContentRequest(w.TenantId, SalesVisitReportEventCodes.Submitted,
                new Dictionary<string, string> { ["reportPublicId"] = reportId }, NotificationAudience.Staff, "es"), default);
            Assert.Equal("vendedora", built!.Values["seller"]);
        }

        // reabrir: motivo obligatorio, vuelve a borrador, avisa al vendedor y el vendedor ya puede cambiarlo
        var date = detail.Date;
        Assert.Equal(R.ReopenReasonRequiredMessage, (await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.ReopenAsync(new SalesDailyVisitReportReopenRequest(seller, date, " "), default)))).Message);
        await Assert.ThrowsAsync<NotFoundException>(() => Rep(w, r => r.ReopenAsync(new SalesDailyVisitReportReopenRequest(seller, date.AddDays(-5), "x"), default)));
        var reopened = await Rep(w, r => r.ReopenAsync(new SalesDailyVisitReportReopenRequest(seller, date, "Falta la nota de la Farmacia Uno"), default));
        Assert.Equal((SalesVisitReportCodes.Draft, "Falta la nota de la Farmacia Uno"), (reopened.Status, reopened.ReopenReason));
        Assert.NotNull(reopened.ReopenedAtUtc);
        Assert.Equal(1, await OutboxAsync(w, SalesVisitReportEventCodes.Reopened));
        Assert.Equal(R.ReopenNotSubmittedMessage, (await Assert.ThrowsAsync<ConflictException>(() => Rep(w, r => r.ReopenAsync(new SalesDailyVisitReportReopenRequest(seller, date, "x"), default)))).Message);
        Assert.True((await Rep(w, r => r.MyDayAsync(null, null, default), seller)).CanEdit);
        await Rep(w, r => r.SaveVisitFormAsync(visit.PublicId, Complete(catalog) with { Note = "Con la nota" }, default), seller);
        Assert.Equal(SalesVisitReportCodes.Submitted, (await Rep(w, r => r.SubmitAsync(null, default), seller)).Status);
        Assert.True((await Rep(w, r => r.ListAsync(null, null, seller, null, default))).Rows.Single().Reopened);
        // historial: borrador, sometido, reabierto (con el motivo) y sometido otra vez
        Assert.Equal((4, 1), (await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.EntityStatusHistory h JOIN dbo.LookupCode l ON l.LookupCodeId = h.EntityTypeLookupId
            WHERE h.TenantId = {w.TenantId} AND l.InternalCode = N'{SalesVisitReportCodes.EntityType}'
            """), await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.EntityStatusHistory h JOIN dbo.LookupCode l ON l.LookupCodeId = h.EntityTypeLookupId
            WHERE h.TenantId = {w.TenantId} AND l.InternalCode = N'{SalesVisitReportCodes.EntityType}' AND h.Comment = N'Falta la nota de la Farmacia Uno'
            """)));

        // en inglés el texto y las etiquetas salen en inglés; el PDF del supervisor se arma
        await using (var s = w.Scope())
        {
            s.Tenant.Lang = "en";
            var en = await s.Get<SalesVisitReportService>().DayAsync(seller, date, null, default);
            Assert.Equal("Submitted", en.StatusLabel);
            Assert.StartsWith("On ", en.Narrative[0]);
            var pdf = await s.Get<SalesVisitReportService>().PdfAsync(seller, date, default);
            Assert.True(pdf.Content.Length > 1000);
        }
    }

    [SqlServerFact]
    public async Task The_company_configures_its_inventory_categories_and_competitor_brands()
    {
        var w = await fx.NewWorldAsync("Informe catálogos", products: 1);
        var cat = await Rep(w, r => r.CreateCategoryAsync(new VisitInventoryCategoryCreateRequest("gl", "Guantes", "Gloves", 50), default));
        Assert.Equal(("GL", "Guantes"), (cat.Code, cat.Label));
        Assert.Equal(R.CategoryCodeTakenMessage, (await Assert.ThrowsAsync<ConflictException>(() => Rep(w, r => r.CreateCategoryAsync(new VisitInventoryCategoryCreateRequest("GL", "Otra"), default)))).Message);
        Assert.Equal(R.CategoryCodeInvalidMessage, (await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.CreateCategoryAsync(new VisitInventoryCategoryCreateRequest("G-1", "Otra"), default)))).Message);
        Assert.Equal(R.CategoryLabelRequiredMessage, (await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.CreateCategoryAsync(new VisitInventoryCategoryCreateRequest("GX", " "), default)))).Message);
        var off = await Rep(w, r => r.UpdateCategoryAsync(cat.PublicId, new VisitInventoryCategoryUpdateRequest(IsActive: false), default));
        Assert.False(off.IsActive);
        Assert.DoesNotContain((await Rep(w, r => r.CatalogAsync(false, default))).InventoryCategories, c => c.Code == "GL");
        Assert.Contains((await Rep(w, r => r.CatalogAsync(true, default))).InventoryCategories, c => c.Code == "GL" && !c.IsActive);

        var brand = await Rep(w, r => r.CreateBrandAsync(new CompetitorBrandCreateRequest(" Red Cross ", 90), default));
        Assert.Equal("Red Cross", brand.Name);
        Assert.Equal(R.BrandNameTakenMessage, (await Assert.ThrowsAsync<ConflictException>(() => Rep(w, r => r.CreateBrandAsync(new CompetitorBrandCreateRequest("Red Cross"), default)))).Message);
        Assert.Equal(R.BrandNameRequiredMessage, (await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.CreateBrandAsync(new CompetitorBrandCreateRequest(""), default)))).Message);
        Assert.Equal("Red Cross Pharma", (await Rep(w, r => r.UpdateBrandAsync(brand.PublicId, new CompetitorBrandUpdateRequest("Red Cross Pharma"), default))).Name);
        await Assert.ThrowsAsync<NotFoundException>(() => Rep(w, r => r.UpdateBrandAsync(Guid.NewGuid(), new CompetitorBrandUpdateRequest("x"), default)));
        Assert.Equal(R.SortOrderInvalidMessage, (await Assert.ThrowsAsync<ValidationException>(() => Rep(w, r => r.UpdateBrandAsync(brand.PublicId, new CompetitorBrandUpdateRequest(SortOrder: 10000), default)))).Message);
    }
}
