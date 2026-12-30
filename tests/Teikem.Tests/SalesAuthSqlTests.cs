using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Jobs;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Teikem.Infrastructure.Wms;
using Xunit;
using A = Teikem.Domain.Sales.SalesAuthRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 258 — autorización de ventas a clientes con facturas vencidas contra SQL Server REAL armado con los tres scripts de producción y el DI real
/// (<see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER): la sección del lote (otra corrida no cambia nada), los CHECK e índices únicos, pedir
/// autorización (422 con canRequestAuthorization, doble solicitud, edición bloqueada, sin reservar, retirar), autorizar (la orden queda solicitada, historial, avisos,
/// falta de inventario deja la solicitud pendiente), rechazar (motivo obligatorio), caducidad (trabajo y al autorizar), el tope por autorización (orden y promesa, sin
/// tope, la cola marca «Requiere un tope mayor», otra persona con tope mayor), la promesa de pago (fecha y monto obligatorios, consumo, una sola vigente, revocar, vence),
/// los destinatarios sin repetir usuarios ni correos, la fuga entre compañías y los permisos.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesAuthSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 258: Autorización de ventas a clientes con facturas vencidas";

    // ---------------------------------------------------------------- ayudantes

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 258 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    private static async Task<DateOnly> TodayAsync(RealWorld w)
    {
        await using var s = w.Scope();
        return s.Get<ITenantClock>().Today;
    }

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>
    /// El cliente del mundo queda bloqueado: modo BLOCK y una foto de cobros de hoy con una factura externa de 500.00 vencida hace 40 días (término con días: gracia 5).
    /// </summary>
    private static async Task<DateOnly> BlockAsync(RealWorld w, int? clientId = null)
    {
        var today = await TodayAsync(w);
        var c = clientId ?? w.ClientId;
        await w.ExecAsync($"""
            UPDATE dbo.Tenant SET OverdueGuardMode = N'BLOCK' WHERE TenantId = {w.TenantId};
            IF NOT EXISTS (SELECT 1 FROM dbo.ArImportBatch WHERE TenantId = {w.TenantId} AND IsActive = 1)
                INSERT dbo.ArImportBatch (TenantId, FileName, Sha256, CutoffDate, ImportedAtUtc, ImportedBy, IsActive)
                VALUES ({w.TenantId}, N'Open Invoices.CSV', REPLICATE('a', 64), '{Iso(today)}', SYSUTCDATETIME(), {w.UserId}, 1);
            INSERT dbo.ArOpenItem (TenantId, ArImportBatchId, ItemType, DocNumber, DocDate, DueDate, NameRaw, ClientId, OpenBalance, Origin)
            SELECT {w.TenantId}, b.ArImportBatchId, N'INVOICE', N'Q-{c}', '{Iso(today.AddDays(-60))}', '{Iso(today.AddDays(-40))}', N'Cliente {c}', {c}, 500.00, N'EXTERNAL'
            FROM dbo.ArImportBatch b WHERE b.TenantId = {w.TenantId} AND b.IsActive = 1;
            """);
        return today;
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

    private static Task<int> SellerAsync(RealWorld w, string name = "vendedor") => UserAsync(w, name, PermissionCatalog.SalesCreate, PermissionCatalog.SalesView);
    private static Task<int> AuthorizerAsync(RealWorld w, string name) => UserAsync(w, name, PermissionCatalog.OrdersOverdueOverride, PermissionCatalog.SalesView, PermissionCatalog.SalesCreate);

    private static async Task<T> As<T>(RealWorld w, int user, Func<RealScope, Task<T>> f)
    {
        await using var s = w.Scope(user, platformAdmin: false);
        return await f(s);
    }

    private static Task<T> Auth<T>(RealWorld w, int user, Func<SalesAuthorizationService, Task<T>> f) => As(w, user, s => f(s.Get<SalesAuthorizationService>()));
    private static Task<T> Sales<T>(RealWorld w, int user, Func<SalesOrderService, Task<T>> f) => As(w, user, s => f(s.Get<SalesOrderService>()));

    private static Task SetLimitAsync(RealWorld w, int user, decimal amount)
        => w.ExecAsync($"INSERT dbo.UserOverdueAuthLimit (TenantId, UserId, MaxAmount, UpdatedAtUtc, IsActive) VALUES ({w.TenantId}, {user}, {amount.ToString(CultureInfo.InvariantCulture)}, SYSUTCDATETIME(), 1)");

    private static Task<int> OrderIdAsync(RealWorld w, Guid order) => w.ScalarAsync<int>($"SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{order}'");

    private static Task<string> LastCommentAsync(RealWorld w, int orderId) => w.ScalarAsync<string>($"""
        SELECT TOP 1 h.Comment FROM dbo.EntityStatusHistory h JOIN dbo.LookupCode l ON l.LookupCodeId = h.EntityTypeLookupId
        WHERE h.EntityId = {orderId} AND l.InternalCode = N'{SalesCodes.EntityType}' ORDER BY h.EntityStatusHistoryId DESC
        """);

    private static Task<int> OutboxAsync(RealWorld w, string eventCode, Guid request)
        => w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationOutbox WHERE TenantId = {w.TenantId} AND EventCode = '{eventCode}' AND DedupKey LIKE '%{request:N}'");

    private static Task<string> StatusAsync(RealWorld w, Guid request) => w.ScalarAsync<string>($"SELECT Status FROM dbo.SalesOrderAuthRequest WHERE PublicId = '{request}'");

    // ---------------------------------------------------------------- la sección y la base

    [SqlServerFact]
    public async Task The_section_runs_again_without_changes()
    {
        var w = await fx.NewWorldAsync("Autorización sección", products: 1);
        var before = await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.LookupCode) + (SELECT COUNT(*) FROM dbo.Permission) + (SELECT COUNT(*) FROM sys.indexes WHERE name LIKE '%Overdue%' OR name LIKE '%AuthRequest%')");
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
        Assert.Equal(before, await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.LookupCode) + (SELECT COUNT(*) FROM dbo.Permission) + (SELECT COUNT(*) FROM sys.indexes WHERE name LIKE '%Overdue%' OR name LIKE '%AuthRequest%')"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'{SalesAuthCodes.EntityType}'"));
        Assert.Equal(48, await w.ScalarAsync<int>($"SELECT AuthRequestExpiryHours FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));
        foreach (var t in new[] { "SalesOrderAuthRequest", "ClientOverdueAuthorization", "UserOverdueAuthLimit" })
            Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM sys.tables WHERE name = '{t}'"));
        // no hay permiso nuevo: el de autorizar es el del Lote 257
        Assert.Equal(0, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.Permission WHERE Code LIKE 'sales.auth%'"));
    }

    [SqlServerFact]
    public async Task The_database_keeps_the_checks_and_the_unique_indexes()
    {
        var w = await fx.NewWorldAsync("Autorización CHECK", products: 1);
        var draft = await w.DraftAsync(0, 1m);
        var orderId = await OrderIdAsync(w, draft.PublicId);
        async Task Fails(string sql) => await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync(sql));
        await Fails($"UPDATE dbo.Tenant SET AuthRequestExpiryHours = 0 WHERE TenantId = {w.TenantId}");
        await Fails($"UPDATE dbo.Tenant SET AuthRequestExpiryHours = 721 WHERE TenantId = {w.TenantId}");
        // la promesa sin monto (0) o con monto negativo no entra
        await Fails($"INSERT dbo.ClientOverdueAuthorization (TenantId, ClientId, ValidUntil, MaxAmount, GrantedBy, GrantedAtUtc) VALUES ({w.TenantId}, {w.ClientId}, '2030-01-01', 0, {w.UserId}, SYSUTCDATETIME())");
        await Fails($"INSERT dbo.ClientOverdueAuthorization (TenantId, ClientId, ValidUntil, GrantedBy, GrantedAtUtc) VALUES ({w.TenantId}, {w.ClientId}, '2030-01-01', {w.UserId}, SYSUTCDATETIME())");
        // una sola promesa abierta por cliente
        await w.ExecAsync($"INSERT dbo.ClientOverdueAuthorization (TenantId, ClientId, ValidUntil, MaxAmount, GrantedBy, GrantedAtUtc) VALUES ({w.TenantId}, {w.ClientId}, '2030-01-01', 10, {w.UserId}, SYSUTCDATETIME())");
        await Fails($"INSERT dbo.ClientOverdueAuthorization (TenantId, ClientId, ValidUntil, MaxAmount, GrantedBy, GrantedAtUtc) VALUES ({w.TenantId}, {w.ClientId}, '2030-01-01', 10, {w.UserId}, SYSUTCDATETIME())");
        // el tope > 0 y una fila por persona
        await Fails($"INSERT dbo.UserOverdueAuthLimit (TenantId, UserId, MaxAmount, UpdatedAtUtc) VALUES ({w.TenantId}, {w.UserId}, 0, SYSUTCDATETIME())");
        await SetLimitAsync(w, w.UserId, 10m);
        await Fails($"INSERT dbo.UserOverdueAuthLimit (TenantId, UserId, MaxAmount, UpdatedAtUtc) VALUES ({w.TenantId}, {w.UserId}, 20, SYSUTCDATETIME())");
        // una sola solicitud PENDING por orden; estado fuera de catálogo no entra
        string Insert(string status, string decided) => $"""
            INSERT dbo.SalesOrderAuthRequest (TenantId, SalesOrderId, ClientId, Status, RequestedBy, RequestedAtUtc, ExpiresAtUtc, DecidedAtUtc)
            VALUES ({w.TenantId}, {orderId}, {w.ClientId}, N'{status}', {w.UserId}, SYSUTCDATETIME(), SYSUTCDATETIME(), {decided})
            """;
        await w.ExecAsync(Insert("PENDING", "NULL"));
        await Fails(Insert("PENDING", "NULL"));
        await Fails(Insert("OTRO", "SYSUTCDATETIME()"));
        await Fails(Insert("REJECTED", "NULL"));   // resuelta sin fecha de decisión
        await w.ExecAsync(Insert("REJECTED", "SYSUTCDATETIME()"));
    }

    // ---------------------------------------------------------------- pedir, retirar, edición bloqueada

    [SqlServerFact]
    public async Task Asking_for_authorization_locks_the_draft_without_reserving_and_withdrawing_unlocks_it()
    {
        var w = await fx.NewWorldAsync("Autorización pedir", products: 1);
        var seller = await SellerAsync(w);
        var draft = await w.DraftAsync(0, 2m, seller);
        var orderId = await OrderIdAsync(w, draft.PublicId);

        // sin bloqueo no hay nada que pedir
        var notBlocked = await Assert.ThrowsAsync<ConflictException>(() => Auth(w, seller, a => a.RequestAsync(draft.PublicId, null, default)));
        Assert.Equal(A.NotBlockedMessage, notBlocked.Message);

        await BlockAsync(w);
        var blocked = await Assert.ThrowsAsync<OverdueBlockedException>(() => Sales(w, seller, s => s.RequestAsync(draft.PublicId, null, default)));
        Assert.Equal(new[] { "true" }, blocked.Errors!["canRequestAuthorization"]);
        Assert.False(blocked.Errors.ContainsKey("pendingRequestId"));
        var check = await Sales(w, seller, s => s.CheckAsync(draft.PublicId, default));
        Assert.Equal((ArCodes.DecisionBlock, true), (check.Overdue!.Decision, check.Overdue.CanRequestAuthorization));

        var tooLong = await Assert.ThrowsAsync<ValidationException>(() => Auth(w, seller, a => a.RequestAsync(draft.PublicId, new SalesAuthRequestCreateRequest(new string('x', 501)), default)));
        Assert.Equal(A.NoteTooLongMessage, tooLong.Message);
        var req = await Auth(w, seller, a => a.RequestAsync(draft.PublicId, new SalesAuthRequestCreateRequest("  el cliente paga el viernes "), default));
        Assert.Equal((SalesAuthCodes.Pending, "el cliente paga el viernes", 20m, 500m, 40), (req.Status, req.RequestNote, req.OrderTotal, req.OverdueAmount, req.OldestDaysOverdue!.Value));
        Assert.True(req.IsMine && req.CanWithdraw && !req.CanAuthorize);
        Assert.InRange((req.ExpiresAtUtc - req.RequestedAtUtc).TotalHours, 47.99, 48.01);
        Assert.Equal(1, await OutboxAsync(w, SalesAuthEventCodes.Requested, req.PublicId));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationRule WHERE TenantId = {w.TenantId} AND ScopeKey = '{SalesAuthorizationService.RequestedScopeKey}' AND IsActive = 1"));

        // doble solicitud: 409
        var twice = await Assert.ThrowsAsync<ConflictException>(() => Auth(w, seller, a => a.RequestAsync(draft.PublicId, null, default)));
        Assert.Equal(A.AlreadyPendingMessage, twice.Message);

        // la orden sigue en borrador, sin reservar, con su chip y bloqueada para editar (PATCH, firma) y para solicitar por la vía normal
        var order = await w.GetAsync(draft.PublicId);
        Assert.Equal((SalesOrderStatuses.Draft, true, SalesAuthCodes.Pending), (order.Status, order.AwaitingAuthorization, order.Authorization!.Status));
        Assert.All(order.Lines, l => Assert.Equal(0m, l.QtyReserved));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SalesOrderReservation r JOIN dbo.SalesOrderLine l ON l.SalesOrderLineId = r.SalesOrderLineId WHERE l.SalesOrderId = {orderId}"));
        var list = await Sales(w, seller, s => s.ListAsync(null, null, null, false, null, null, 0, 50, default));
        Assert.True(list.Items.Single(i => i.PublicId == draft.PublicId).AwaitingAuthorization);
        var edit = await Assert.ThrowsAsync<ConflictException>(() => Sales(w, seller, s => s.UpdateAsync(draft.PublicId, new SalesOrderRequest(Notes: "otra"), default)));
        Assert.Equal(A.LockedMessage, edit.Message);
        await Assert.ThrowsAsync<ConflictException>(() => As(w, seller, s => s.Get<SalesDraftService>().ClearSignatureAsync(draft.PublicId, default)));
        var again = await Assert.ThrowsAsync<OverdueBlockedException>(() => Sales(w, seller, s => s.RequestAsync(draft.PublicId, null, default)));
        Assert.Equal(new[] { "false" }, again.Errors!["canRequestAuthorization"]);
        Assert.Equal(new[] { req.PublicId.ToString() }, again.Errors["pendingRequestId"]);
        Assert.Equal(req.PublicId, (await Sales(w, seller, s => s.CheckAsync(draft.PublicId, default))).Overdue!.PendingRequestId);

        // retirar: solo quien la pidió (u otro que autorice); vuelve a ser editable
        var other = await SellerAsync(w, "otrovendedor");
        await Assert.ThrowsAsync<ForbiddenException>(() => Auth(w, other, a => a.WithdrawAsync(draft.PublicId, null, default)));
        var withdrawn = await Auth(w, seller, a => a.WithdrawAsync(draft.PublicId, null, default));
        Assert.Equal(SalesAuthCodes.Withdrawn, withdrawn.Status);
        Assert.False((await w.GetAsync(draft.PublicId)).AwaitingAuthorization);
        var noPending = await Assert.ThrowsAsync<ConflictException>(() => Auth(w, seller, a => a.WithdrawAsync(draft.PublicId, null, default)));
        Assert.Equal(A.NoPendingMessage, noPending.Message);
        Assert.Equal("otra", (await Sales(w, seller, s => s.UpdateAsync(draft.PublicId, new SalesOrderRequest(Notes: "otra"), default))).Notes);

        // otra vez; cancelar la orden retira la pendiente; y una orden con historial no se borra
        var second = await Auth(w, seller, a => a.RequestAsync(draft.PublicId, null, default));
        await w.ScopedAsync(s => s.Get<SalesOrderService>().CancelAsync(draft.PublicId, null, default));
        Assert.Equal(SalesAuthCodes.Withdrawn, await StatusAsync(w, second.PublicId));
        Assert.Equal(A.WithdrawnOnCancelNote, await w.ScalarAsync<string>($"SELECT DecisionNote FROM dbo.SalesOrderAuthRequest WHERE PublicId = '{second.PublicId}'"));

        // una orden vacía o ya solicitada no pide autorización
        var empty = await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, Step: SalesDraftSteps.Client), default));
        await w.OwnedByAsync(empty.PublicId, seller);
        Assert.Equal(A.EmptyOrderMessage, (await Assert.ThrowsAsync<ConflictException>(() => Auth(w, seller, a => a.RequestAsync(empty.PublicId, null, default)))).Message);
        Assert.Equal(A.OnlyDraftMessage, (await Assert.ThrowsAsync<ConflictException>(() => Auth(w, seller, a => a.RequestAsync(draft.PublicId, null, default)))).Message);
    }

    // ---------------------------------------------------------------- autorizar, inventario, rechazar

    [SqlServerFact]
    public async Task Approving_requests_the_order_in_the_same_operation_and_a_shortage_keeps_it_pending()
    {
        var w = await fx.NewWorldAsync("Autorización aprobar", products: 1, stock: 50m);
        await BlockAsync(w);
        var seller = await SellerAsync(w);
        var boss = await AuthorizerAsync(w, "jefa");
        var draft = await w.DraftAsync(0, 60m, seller);   // pide 60 y hay 50
        var req = await Auth(w, seller, a => a.RequestAsync(draft.PublicId, null, default));

        // la cola de quien autoriza la trae con su vencido y puede autorizarla (sin tope)
        var queue = await Auth(w, boss, a => a.ListAsync(SalesAuthCodes.Pending, null, null, 0, 50, default));
        var row = Assert.Single(queue.Items);
        Assert.Equal((req.PublicId, true, false, (decimal?)null, true), (row.PublicId, row.CanAuthorize, row.RequiresHigherLimit, queue.MyLimit, queue.CanAuthorize));
        var detail = await Auth(w, boss, a => a.GetAsync(req.PublicId, default));
        Assert.Equal((500m, 600m), (detail.Receivable.Guard.OverdueCounted, detail.CurrentOrderTotal));
        Assert.Single(detail.Receivable.Invoices);

        // falta inventario: responde como cualquier solicitud y la solicitud sigue PENDIENTE (no se escribe nada)
        await Assert.ThrowsAsync<InsufficientStockException>(() => Auth(w, boss, a => a.ApproveAsync(req.PublicId, null, default)));
        Assert.Equal(SalesAuthCodes.Pending, await StatusAsync(w, req.PublicId));
        Assert.Equal(SalesOrderStatuses.Draft, (await w.GetAsync(draft.PublicId)).Status);
        Assert.Equal(0, await OutboxAsync(w, SalesAuthEventCodes.Decided, req.PublicId));

        // con backorder: se aprueba y la orden queda SOLICITADA en la misma operación, con el historial «Vencido autorizado por … (solicitado por …)»
        var result = await Auth(w, boss, a => a.ApproveAsync(req.PublicId, new SalesAuthApproveRequest("cliente de años", AllowBackorder: true), default));
        Assert.Equal((SalesAuthCodes.Approved, SalesOrderStatuses.Requested, true), (result.Request.Status, result.Order.Status, result.Order.HasBackorder));
        Assert.True(result.Order.Overdue!.Overridden);
        Assert.Null(result.Authorization);
        Assert.Equal((50m, 10m), (result.Order.Lines[0].QtyReserved, result.Order.Lines[0].QtyBackordered));
        Assert.Equal(string.Format(CultureInfo.InvariantCulture, A.ApprovedCommentWithNoteFormat, "jefa", "vendedor", "500.00", "40", "cliente de años"),
            await LastCommentAsync(w, await OrderIdAsync(w, draft.PublicId)));
        Assert.Equal(1, await OutboxAsync(w, SalesAuthEventCodes.Decided, req.PublicId));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SecurityEvent WHERE TenantId = {w.TenantId} AND DetailJson LIKE '%\"action\":\"overdue_request_approved\"%'"));
        var after = await w.GetAsync(draft.PublicId);
        Assert.Equal((false, SalesAuthCodes.Approved, "jefa"), (after.AwaitingAuthorization, after.Authorization!.Status, after.Authorization.DecidedByName));
        // ya no está pendiente
        Assert.Equal(A.NotPendingMessage, (await Assert.ThrowsAsync<ConflictException>(() => Auth(w, boss, a => a.ApproveAsync(req.PublicId, null, default)))).Message);
        Assert.Equal(A.NotPendingMessage, (await Assert.ThrowsAsync<ConflictException>(() => Auth(w, boss, a => a.RejectAsync(req.PublicId, new SalesAuthDecisionRequest("no"), default)))).Message);
    }

    [SqlServerFact]
    public async Task Rejecting_needs_a_reason_and_the_seller_sees_it()
    {
        var w = await fx.NewWorldAsync("Autorización rechazar", products: 1);
        await BlockAsync(w);
        var seller = await SellerAsync(w);
        var boss = await AuthorizerAsync(w, "jefe");
        var draft = await w.DraftAsync(0, 1m, seller);
        var req = await Auth(w, seller, a => a.RequestAsync(draft.PublicId, null, default));
        var noReason = await Assert.ThrowsAsync<ValidationException>(() => Auth(w, boss, a => a.RejectAsync(req.PublicId, new SalesAuthDecisionRequest("  "), default)));
        Assert.Equal(A.RejectNoteRequiredMessage, noReason.Message);
        var rejected = await Auth(w, boss, a => a.RejectAsync(req.PublicId, new SalesAuthDecisionRequest("Que pague primero"), default));
        Assert.Equal((SalesAuthCodes.Rejected, "Que pague primero", "jefe"), (rejected.Status, rejected.DecisionNote, rejected.DecidedByName));
        Assert.Equal(1, await OutboxAsync(w, SalesAuthEventCodes.Decided, req.PublicId));
        var order = await Sales(w, seller, s => s.GetAsync(draft.PublicId, default));
        Assert.Equal((SalesOrderStatuses.Draft, false, "Que pague primero"), (order.Status, order.AwaitingAuthorization, order.Authorization!.DecisionNote));
        // vuelve a ser editable
        await Sales(w, seller, s => s.UpdateAsync(draft.PublicId, new SalesOrderRequest(Notes: "editada"), default));
        // el vendedor ve sus solicitudes (sin el permiso, aunque no pida mine) y no ve las de otro
        var mine = await Auth(w, seller, a => a.ListAsync(null, null, null, 0, 50, default));
        Assert.Equal((1, false), (mine.Total, mine.CanAuthorize));
        var other = await SellerAsync(w, "otro");
        Assert.Empty((await Auth(w, other, a => a.ListAsync(null, null, null, 0, 50, default))).Items);
        await Assert.ThrowsAsync<ForbiddenException>(() => Auth(w, other, a => a.GetAsync(req.PublicId, default)));
        // sin el permiso no se autoriza ni se rechaza
        var draft2 = await w.DraftAsync(0, 1m, seller);
        var req2 = await Auth(w, seller, a => a.RequestAsync(draft2.PublicId, null, default));
        await Assert.ThrowsAsync<ForbiddenException>(() => Auth(w, other, a => a.ApproveAsync(req2.PublicId, null, default)));
        await Assert.ThrowsAsync<ForbiddenException>(() => Auth(w, other, a => a.RejectAsync(req2.PublicId, new SalesAuthDecisionRequest("no"), default)));
        Assert.Equal(SalesAuthCodes.Pending, await StatusAsync(w, req2.PublicId));
        Assert.Equal(A.StatusInvalidMessage, (await Assert.ThrowsAsync<ValidationException>(() => Auth(w, boss, a => a.ListAsync("OTRO", null, null, 0, 50, default)))).Message);
    }

    // ---------------------------------------------------------------- caducidad

    [SqlServerFact]
    public async Task Pending_requests_expire_with_the_job_and_when_approving_late()
    {
        var w = await fx.NewWorldAsync("Autorización caducidad", products: 1);
        await BlockAsync(w);
        var seller = await SellerAsync(w);
        var boss = await AuthorizerAsync(w, "jefa");
        // el ajuste de la compañía: 1 a 720 horas
        var bad = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<TenantService>().UpdateSettingsAsync(
            new TenantSettingsUpdateRequest(null, null, null, null, null, null, null, null, null, null, null) { AuthRequestExpiryHours = 0 }, default)));
        Assert.Equal(A.ExpiryHoursRangeMessage, bad.Message);
        var settings = await w.ScopedAsync(s => s.Get<TenantService>().UpdateSettingsAsync(
            new TenantSettingsUpdateRequest(null, null, null, null, null, null, null, null, null, null, null) { AuthRequestExpiryHours = 72 }, default));
        Assert.Equal(72, settings.AuthRequestExpiryHours);

        var d1 = await w.DraftAsync(0, 1m, seller);
        var d2 = await w.DraftAsync(0, 1m, seller);
        var r1 = await Auth(w, seller, a => a.RequestAsync(d1.PublicId, null, default));
        var r2 = await Auth(w, seller, a => a.RequestAsync(d2.PublicId, null, default));
        Assert.InRange((r1.ExpiresAtUtc - r1.RequestedAtUtc).TotalHours, 71.99, 72.01);
        // nada vence todavía
        Assert.Equal(0, await w.ScopedAsync(s => s.Get<SalesAuthorizationService>().ExpireDueAsync(DateTime.UtcNow, default)));
        await w.ExecAsync($"UPDATE dbo.SalesOrderAuthRequest SET ExpiresAtUtc = DATEADD(MINUTE, -1, SYSUTCDATETIME()) WHERE PublicId IN ('{r1.PublicId}', '{r2.PublicId}')");

        // autorizar una que ya caducó: 409 y queda EXPIRED (el vendedor recibe el aviso)
        var late = await Assert.ThrowsAsync<ConflictException>(() => Auth(w, boss, a => a.ApproveAsync(r2.PublicId, null, default)));
        Assert.Equal(A.ExpiredMessage, late.Message);
        Assert.Equal(SalesAuthCodes.Expired, await StatusAsync(w, r2.PublicId));

        // el trabajo programado (como la compañía, sin usuario) caduca la otra y avisa
        var job = new SalesAuthExpiryJob();
        Assert.Equal((JobKeys.SalesAuthExpiry, 900), (job.Key, job.DefaultIntervalSeconds!.Value));
        await using (var s = w.Scope())
        {
            using var _ = s.Tenant.AsAnonymous(w.TenantId);
            var summary = await job.RunAsync(new JobRunContext(w.TenantId, "test", WrapProvider(s), DateTime.UtcNow), default);
            Assert.Equal("1 solicitud(es) de autorización caducada(s).", summary);
        }
        Assert.Equal(SalesAuthCodes.Expired, await StatusAsync(w, r1.PublicId));
        Assert.Null(await w.ScalarAsync<int?>($"SELECT DecidedBy FROM dbo.SalesOrderAuthRequest WHERE PublicId = '{r1.PublicId}'"));
        Assert.Equal(1, await OutboxAsync(w, SalesAuthEventCodes.Decided, r1.PublicId));
        Assert.Equal(1, await OutboxAsync(w, SalesAuthEventCodes.Decided, r2.PublicId));
        // la orden vuelve a ser editable
        await Sales(w, seller, s => s.UpdateAsync(d1.PublicId, new SalesOrderRequest(Notes: "otra vez"), default));
    }

    private static IServiceProvider WrapProvider(RealScope s) => new ScopeProvider(s);

    private sealed class ScopeProvider(RealScope s) : IServiceProvider
    {
        public object? GetService(Type serviceType)
            => typeof(RealScope).GetMethod(nameof(RealScope.Get))!.MakeGenericMethod(serviceType).Invoke(s, null);
    }

    // ---------------------------------------------------------------- el tope

    [SqlServerFact]
    public async Task The_limit_is_compared_with_each_order_and_a_higher_limit_can_approve()
    {
        var w = await fx.NewWorldAsync("Autorización tope", products: 1, stock: 500m);
        await BlockAsync(w);
        var seller = await SellerAsync(w);
        var small = await AuthorizerAsync(w, "chico");
        var big = await AuthorizerAsync(w, "grande");
        await SetLimitAsync(w, small, 100m);
        var draft = await w.DraftAsync(0, 20m, seller);   // 200.00
        var req = await Auth(w, seller, a => a.RequestAsync(draft.PublicId, null, default));

        // la cola de quien tiene tope menor: «Requiere un tope mayor»
        var queue = await Auth(w, small, a => a.ListAsync(SalesAuthCodes.Pending, null, null, 0, 50, default));
        Assert.Equal((100m, false, true), (queue.MyLimit!.Value, queue.Items[0].CanAuthorize, queue.Items[0].RequiresHigherLimit));
        var tooMuch = await Assert.ThrowsAsync<OverdueLimitExceededException>(() => Auth(w, small, a => a.ApproveAsync(req.PublicId, null, default)));
        Assert.Equal((422, OverdueLimitExceededException.ErrorCode, A.OrderLimitMessage(200m, 100m)), (tooMuch.StatusCode, tooMuch.Code, tooMuch.Message));
        Assert.Equal(new[] { "ORDER" }, tooMuch.Errors!["kind"]);
        Assert.Equal(SalesAuthCodes.Pending, await StatusAsync(w, req.PublicId));   // sigue pendiente para otra persona
        // sin tope (otra persona): autoriza
        Assert.Equal(SalesOrderStatuses.Requested, (await Auth(w, big, a => a.ApproveAsync(req.PublicId, null, default))).Order.Status);

        // la autorización inmediata del Lote 257 (overrideOverdue) también compara el total con el tope: 200 no, 100 sí (igual al tope)
        var d2 = await w.DraftAsync(0, 20m, small);   // 2026-12-30: suyas (la de otro vendedor pide además sales.editothers y firma)
        var immediate = await Assert.ThrowsAsync<OverdueLimitExceededException>(() => Sales(w, small, s => s.RequestAsync(d2.PublicId, new SalesOrderRequestRequest(OverrideOverdue: true), default)));
        Assert.Equal(A.OrderLimitMessage(200m, 100m), immediate.Message);
        Assert.Equal(SalesOrderStatuses.Draft, (await w.GetAsync(d2.PublicId)).Status);
        var d3 = await w.DraftAsync(0, 10m, small);
        Assert.Equal(SalesOrderStatuses.Requested, (await Sales(w, small, s => s.RequestAsync(d3.PublicId, new SalesOrderRequestRequest(OverrideOverdue: true), default))).Status);
        // el tope es por autorización, no un acumulado: otra de 100 también pasa
        var d4 = await w.DraftAsync(0, 10m, small);
        Assert.Equal(SalesOrderStatuses.Requested, (await Sales(w, small, s => s.RequestAsync(d4.PublicId, new SalesOrderRequestRequest(OverrideOverdue: true), default))).Status);

        // el tope se administra con admin.users (400 / 404 / quitarlo = sin tope)
        var admin = await UserAsync(w, "admin", PermissionCatalog.AdminUsers);
        Assert.Equal((true, 100m), await Auth(w, admin, async a => { var l = await a.GetLimitAsync(small, default); return (l.HasLimit, l.MaxAmount!.Value); }));
        Assert.False((await Auth(w, admin, a => a.GetLimitAsync(big, default))).HasLimit);
        Assert.Equal(A.LimitAmountRequiredMessage, (await Assert.ThrowsAsync<ValidationException>(() => Auth(w, admin, a => a.SetLimitAsync(big, new UserOverdueAuthLimitRequest(), default)))).Message);
        Assert.Equal(A.LimitAmountInvalidMessage, (await Assert.ThrowsAsync<ValidationException>(() => Auth(w, admin, a => a.SetLimitAsync(big, new UserOverdueAuthLimitRequest(0m), default)))).Message);
        var set = await Auth(w, admin, a => a.SetLimitAsync(big, new UserOverdueAuthLimitRequest(5000m), default));
        Assert.Equal((true, 5000m, "admin"), (set.HasLimit, set.MaxAmount!.Value, set.UpdatedByName));
        await Assert.ThrowsAsync<NotFoundException>(() => Auth(w, admin, a => a.GetLimitAsync(999999, default)));
        await Assert.ThrowsAsync<ForbiddenException>(() => Auth(w, small, a => a.SetLimitAsync(small, new UserOverdueAuthLimitRequest(1000000m), default)));
        await Auth(w, admin, async a => { await a.RemoveLimitAsync(small, default); return 0; });
        Assert.False((await Auth(w, admin, a => a.GetLimitAsync(small, default))).HasLimit);
        var d5 = await w.DraftAsync(0, 20m, small);
        Assert.Equal(SalesOrderStatuses.Requested, (await Sales(w, small, s => s.RequestAsync(d5.PublicId, new SalesOrderRequestRequest(OverrideOverdue: true), default))).Status);
        // queda en la bitácora (SALES_AUTH)
        Assert.True(await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE a.TenantId = {w.TenantId} AND l.InternalCode = N'{SalesAuthCodes.EntityType}'
            """) >= 3);
    }

    // ---------------------------------------------------------------- promesa de pago

    [SqlServerFact]
    public async Task A_payment_promise_needs_date_and_amount_is_consumed_by_orders_and_only_one_is_current()
    {
        var w = await fx.NewWorldAsync("Autorización promesa", products: 1, stock: 500m);
        var today = await BlockAsync(w);
        var seller = await SellerAsync(w);
        var boss = await AuthorizerAsync(w, "jefa");
        await SetLimitAsync(w, boss, 150m);

        Assert.Equal("validUntil", (await Assert.ThrowsAsync<ValidationException>(() => Auth(w, boss, a => a.GrantAsync(w.ClientPublicId,
            new ClientOverdueAuthorizationCreateRequest(null, 100m), default)))).Errors!.Keys.Single());
        var noAmount = await Assert.ThrowsAsync<ValidationException>(() => Auth(w, boss, a => a.GrantAsync(w.ClientPublicId,
            new ClientOverdueAuthorizationCreateRequest(today.AddDays(5), null), default)));
        Assert.Equal(("maxAmount", A.PromiseAmountRequiredMessage), (noAmount.Errors!.Keys.Single(), noAmount.Message));
        // el monto de la promesa contra el tope de quien la da
        var over = await Assert.ThrowsAsync<OverdueLimitExceededException>(() => Auth(w, boss, a => a.GrantAsync(w.ClientPublicId,
            new ClientOverdueAuthorizationCreateRequest(today.AddDays(5), 200m), default)));
        Assert.Equal(A.PromiseLimitMessage(200m, 150m), over.Message);
        Assert.Equal(new[] { "PROMISE" }, over.Errors!["kind"]);
        // sin el permiso no se da
        await Assert.ThrowsAsync<ForbiddenException>(() => Auth(w, seller, a => a.GrantAsync(w.ClientPublicId, new ClientOverdueAuthorizationCreateRequest(today.AddDays(5), 100m), default)));

        var promise = await Auth(w, boss, a => a.GrantAsync(w.ClientPublicId, new ClientOverdueAuthorizationCreateRequest(today.AddDays(5), 100m, "paga el viernes"), default));
        Assert.Equal((SalesAuthCodes.PromiseActive, true, 100m, 0m, "jefa"), (promise.Status, promise.IsCurrent, promise.MaxAmount, promise.UsedAmount, promise.GrantedByName));
        var summary = await Sales(w, seller, async s => await s.CheckAsync((await w.DraftAsync(0, 3m, seller)).PublicId, default));
        Assert.Equal((ArCodes.DecisionWarn, true, promise.PublicId), (summary.Overdue!.Decision, summary.Overdue.CoveredByAuthorization, summary.Overdue.AuthorizationPublicId!.Value));
        var receivable = await w.ScopedAsync(s => s.Get<ReceivableReportService>().ClientAsync(w.ClientPublicId, default));
        Assert.Equal(promise.PublicId, receivable.ActiveAuthorization!.PublicId);

        // un vendedor SIN permiso solicita una orden de 30: pasa por la promesa (sin tope), la consume y lo dice el historial
        var d1 = await w.DraftAsync(0, 3m, seller);
        var ok = await Sales(w, seller, s => s.RequestAsync(d1.PublicId, null, default));
        Assert.Equal((SalesOrderStatuses.Requested, ArCodes.DecisionWarn, true, false), (ok.Status, ok.Overdue!.Decision, ok.Overdue.CoveredByAuthorization, ok.Overdue.Overridden));
        Assert.Equal(string.Format(CultureInfo.InvariantCulture, A.PromiseCommentFormat, "jefa", Iso(today.AddDays(5)), "30.00", "100.00"),
            await LastCommentAsync(w, await OrderIdAsync(w, d1.PublicId)));
        Assert.Equal(30m, await w.ScalarAsync<decimal>($"SELECT UsedAmount FROM dbo.ClientOverdueAuthorization WHERE PublicId = '{promise.PublicId}'"));
        // una de 80 ya no cabe (30 + 80 > 100): 422 con la promesa que no alcanza
        var d2 = await w.DraftAsync(0, 8m, seller);
        var blocked = await Assert.ThrowsAsync<OverdueBlockedException>(() => Sales(w, seller, s => s.RequestAsync(d2.PublicId, null, default)));
        Assert.Equal(new[] { promise.PublicId.ToString() }, blocked.Errors!["activeAuthorization"]);
        Assert.Equal(new[] { "70.00" }, blocked.Errors["activeAuthorizationRemaining"]);
        Assert.Equal(new[] { "true" }, blocked.Errors["canRequestAuthorization"]);
        // una de 70 cabe justo
        var d3 = await w.DraftAsync(0, 7m, seller);
        Assert.Equal(SalesOrderStatuses.Requested, (await Sales(w, seller, s => s.RequestAsync(d3.PublicId, null, default))).Status);
        Assert.Equal(100m, await w.ScalarAsync<decimal>($"SELECT UsedAmount FROM dbo.ClientOverdueAuthorization WHERE PublicId = '{promise.PublicId}'"));

        // otra promesa reemplaza la anterior: una sola vigente por cliente (la nueva se compara con el tope completo)
        var second = await Auth(w, boss, a => a.GrantAsync(w.ClientPublicId, new ClientOverdueAuthorizationCreateRequest(today.AddDays(10), 150m), default));
        var all = await Auth(w, boss, a => a.PromisesAsync(w.ClientPublicId, default));
        Assert.Equal((2, second.PublicId, 150m, true), (all.Items.Count, all.Current!.PublicId, all.MyLimit!.Value, all.CanGrant));
        var old = all.Items.Single(i => i.PublicId == promise.PublicId);
        Assert.Equal((SalesAuthCodes.PromiseRevoked, false, A.ReplacedPromiseNote), (old.Status, old.IsCurrent, old.RevokeNote));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ClientOverdueAuthorization WHERE ClientId = {w.ClientId} AND RevokedAtUtc IS NULL"));

        // revocar: luego el bloqueo vuelve a aplicar; revocar otra vez = 409
        var revoked = await Auth(w, boss, a => a.RevokeAsync(w.ClientPublicId, second.PublicId, new SalesAuthDecisionRequest("no pagó"), default));
        Assert.Equal((SalesAuthCodes.PromiseRevoked, "no pagó"), (revoked.Status, revoked.RevokeNote));
        Assert.Equal(A.PromiseRevokedMessage, (await Assert.ThrowsAsync<ConflictException>(() => Auth(w, boss, a => a.RevokeAsync(w.ClientPublicId, second.PublicId, null, default)))).Message);
        await Assert.ThrowsAsync<OverdueBlockedException>(() => Sales(w, seller, s => s.RequestAsync(d2.PublicId, null, default)));

        // vence: con su fecha «hasta» ayer ya no cubre
        var third = await Auth(w, boss, a => a.GrantAsync(w.ClientPublicId, new ClientOverdueAuthorizationCreateRequest(today, 100m), default));
        await w.ExecAsync($"UPDATE dbo.ClientOverdueAuthorization SET ValidUntil = '{Iso(today.AddDays(-1))}' WHERE PublicId = '{third.PublicId}'");
        await Assert.ThrowsAsync<OverdueBlockedException>(() => Sales(w, seller, s => s.RequestAsync(d2.PublicId, null, default)));
        var list = await w.ScopedAsync(s => s.Get<SalesAuthorizationService>().PromisesAsync(w.ClientPublicId, default));
        Assert.Null(list.Current);
        Assert.Equal(SalesAuthCodes.PromiseExpired, list.Items.Single(i => i.PublicId == third.PublicId).Status);

        // autorizar una solicitud con «Autorizar también a este cliente hasta…»: crea la promesa (fecha y monto obligatorios)
        var req = await Auth(w, seller, a => a.RequestAsync(d2.PublicId, null, default));
        var noDate = await Assert.ThrowsAsync<ValidationException>(() => Auth(w, boss, a => a.ApproveAsync(req.PublicId,
            new SalesAuthApproveRequest(GrantClient: new ClientOverdueAuthorizationCreateRequest(null, 50m)), default)));
        Assert.Equal("grantClient.validUntil", noDate.Errors!.Keys.Single());
        var approved = await Auth(w, boss, a => a.ApproveAsync(req.PublicId,
            new SalesAuthApproveRequest(GrantClient: new ClientOverdueAuthorizationCreateRequest(today.AddDays(3), 120m)), default));
        Assert.Equal((SalesOrderStatuses.Requested, 120m, 0m), (approved.Order.Status, approved.Authorization!.MaxAmount, approved.Authorization.UsedAmount));
        Assert.Equal(approved.Authorization.PublicId, approved.Request.ClientAuthorizationPublicId);
    }

    // ---------------------------------------------------------------- destinatarios

    [SqlServerFact]
    public async Task The_notice_goes_to_authorizers_and_route_people_without_repeating_users_nor_emails()
    {
        var w = await fx.NewWorldAsync("Autorización avisos", products: 1);
        var today = await TodayAsync(w);
        var ana = await AuthorizerAsync(w, "ana");                                          // autoriza
        var beto = await UserAsync(w, "beto", PermissionCatalog.SalesView);                 // titular de la ruta, sin el permiso
        var caro = await AuthorizerAsync(w, "caro");                                        // autoriza Y es apoyo de la ruta
        var dani = await UserAsync(w, "dani", PermissionCatalog.SalesView);                 // apoyo de la ruta con el correo de ana (en mayúsculas)
        var eli = await UserAsync(w, "eli", PermissionCatalog.SalesView);                   // no tiene que ver
        var anaEmail = await w.ScalarAsync<string>($"SELECT Email FROM dbo.AspNetUsers WHERE Id = {ana}");
        await w.ExecAsync($"UPDATE dbo.AspNetUsers SET Email = N' {anaEmail.ToUpperInvariant()} ' WHERE Id = {dani}");
        await w.ExecAsync($"""
            DECLARE @route INT;
            INSERT dbo.SalesRoute (TenantId, Name) VALUES ({w.TenantId}, N'Ruta Norte');
            SET @route = SCOPE_IDENTITY();
            INSERT dbo.SalesRouteAssignment (TenantId, SalesRouteId, UserId, IsPrimary, ValidFrom) VALUES
                ({w.TenantId}, @route, {beto}, 1, '{Iso(today.AddDays(-30))}'), ({w.TenantId}, @route, {caro}, 0, '{Iso(today.AddDays(-30))}'),
                ({w.TenantId}, @route, {dani}, 0, '{Iso(today.AddDays(-30))}');
            UPDATE dbo.Client SET SalesRouteId = @route WHERE ClientId = {w.ClientId};
            """);
        var people = await w.ScopedAsync(s => SalesAuthQueries.NoticeRecipientsAsync(s.Db, w.TenantId, w.ClientId, default));
        Assert.Equal(new[] { ana, caro, beto }, people.Select(p => p.UserId).ToArray());   // autorizadores primero; caro una vez; dani no (correo repetido); eli no
        Assert.DoesNotContain(eli, people.Select(p => p.UserId));

        // el contenido del aviso resuelve a las mismas personas y arma el texto en el idioma de cada uno
        await BlockAsync(w);
        var seller = await SellerAsync(w);
        var draft = await w.DraftAsync(0, 2m, seller);
        var req = await Auth(w, seller, a => a.RequestAsync(draft.PublicId, new SalesAuthRequestCreateRequest("paga el viernes"), default));
        await using var s = w.Scope();
        var content = s.Get<IEnumerable<INotificationContentProvider>>().OfType<SalesAuthNoticeContent>().Single();
        var values = new Dictionary<string, string> { ["requestPublicId"] = req.PublicId.ToString("N") };
        var resolution = await content.RecipientsAsync(w.TenantId, SalesAuthEventCodes.Requested, SalesAuthContextRecipients.Authorizers, values, default);
        Assert.Equal(new[] { ana, caro, beto }, resolution.People.Select(p => p.UserId!.Value).ToArray());
        var requester = await content.RecipientsAsync(w.TenantId, SalesAuthEventCodes.Decided, SalesAuthContextRecipients.Requester, values, default);
        Assert.Equal(seller, Assert.Single(requester.People).UserId);
        var es = await content.BuildAsync(new NotificationContentRequest(w.TenantId, SalesAuthEventCodes.Requested, values, NotificationAudience.Staff, "es"), default);
        var en = await content.BuildAsync(new NotificationContentRequest(w.TenantId, SalesAuthEventCodes.Decided, values, NotificationAudience.Staff, "en"), default);
        Assert.Contains("20.00", es!.Values["total"]);
        Assert.Equal(("paga el viernes", "vendedor"), (es.Values["note"], es.Values["seller"]));
        Assert.Equal("pending", en!.Values["result"]);
        // ya resuelta: el aviso de «orden por autorizar» no sale
        await Auth(w, seller, a => a.WithdrawAsync(draft.PublicId, null, default));
        var skipped = await content.BuildAsync(new NotificationContentRequest(w.TenantId, SalesAuthEventCodes.Requested, values, NotificationAudience.Staff, "es"), default);
        Assert.Equal(SalesAuthNoticeContent.NotPendingReason, skipped!.SkipReason);
        // los eventos están en el catálogo con su destinatario por omisión
        var catalog = s.Get<NotificationEventCatalog>();
        Assert.True(catalog.Find(SalesAuthEventCodes.Requested)!.ContextRecipient(SalesAuthContextRecipients.Authorizers)!.IsDefault);
        Assert.True(catalog.Find(SalesAuthEventCodes.Decided)!.ContextRecipient(SalesAuthContextRecipients.Requester)!.IsDefault);
    }

    // ---------------------------------------------------------------- compañías

    [SqlServerFact]
    public async Task Nothing_leaks_between_companies()
    {
        var w = await fx.NewWorldAsync("Autorización compañía A", products: 1);
        var other = await fx.NewWorldAsync("Autorización compañía B", products: 1);
        await BlockAsync(w);
        var seller = await SellerAsync(w);
        var draft = await w.DraftAsync(0, 1m, seller);
        var req = await Auth(w, seller, a => a.RequestAsync(draft.PublicId, null, default));
        var promise = await w.ScopedAsync(s => s.Get<SalesAuthorizationService>().GrantAsync(w.ClientPublicId,
            new ClientOverdueAuthorizationCreateRequest(DateOnly.FromDateTime(DateTime.UtcNow).AddDays(5), 10m), default));
        await SetLimitAsync(w, seller, 10m);

        Assert.Empty((await other.ScopedAsync(s => s.Get<SalesAuthorizationService>().ListAsync(null, null, null, 0, 50, default))).Items);
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<SalesAuthorizationService>().GetAsync(req.PublicId, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<SalesAuthorizationService>().ApproveAsync(req.PublicId, null, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<SalesAuthorizationService>().RejectAsync(req.PublicId, new SalesAuthDecisionRequest("x"), default)));
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<SalesAuthorizationService>().WithdrawAsync(draft.PublicId, null, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<SalesAuthorizationService>().RequestAsync(draft.PublicId, null, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<SalesAuthorizationService>().PromisesAsync(w.ClientPublicId, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<SalesAuthorizationService>().RevokeAsync(w.ClientPublicId, promise.PublicId, null, default)));
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<SalesAuthorizationService>().GetLimitAsync(seller, default)));
        // el trabajo de la otra compañía no caduca lo de la primera
        await w.ExecAsync($"UPDATE dbo.SalesOrderAuthRequest SET ExpiresAtUtc = DATEADD(MINUTE, -1, SYSUTCDATETIME()) WHERE PublicId = '{req.PublicId}'");
        Assert.Equal(0, await other.ScopedAsync(s => s.Get<SalesAuthorizationService>().ExpireDueAsync(DateTime.UtcNow, default)));
        Assert.Equal(SalesAuthCodes.Pending, await StatusAsync(w, req.PublicId));
        // ni el tope ni la promesa de una compañía cuentan en la otra
        Assert.Null(await other.ScopedAsync(s => SalesAuthQueries.LimitOfAsync(s.Db, seller, default)));
        Assert.Null(await other.ScopedAsync(s => SalesAuthQueries.OpenPromiseAsync(s.Db, w.ClientId, default)));
    }
}
