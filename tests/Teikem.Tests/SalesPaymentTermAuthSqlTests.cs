using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Billing;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using P = Teikem.Domain.Sales.SalesPaymentTermAuthRules;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 2 del plan de ventas y rutas, «Cambio de término de pago y autorización») contra SQL Server REAL (los tres scripts de producción y el DI
/// real; <see cref="RealOrdersFixture"/>; base desechable que se borra al terminar; se omite sin TEIKEM_TEST_SQLSERVER): la sección (dos corridas, CHECK, índice por
/// clase, permiso propagado solo a TenantAdmin, SalesSupervisor y SalesOffice), someter con un término distinto deja la orden SOLICITADA y pendiente (reserva, no se
/// despacha ni se factura, aviso a quien aprueba), aprobar, rechazar (vuelve al término del cliente con el comentario en la bitácora), caducar, retirar, la
/// modificación (crea, reemplaza, retira), quien aprueba no se pide nada, y las dos clases a la vez en la misma orden.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesPaymentTermAuthSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "2026-12-15 — Autorización del cambio de término de pago";
    private const string Why = "Cliente de 10 años, siempre paga a tiempo";

    // ---------------------------------------------------------------- ayudantes

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del cambio de término de pago en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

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

    /// <summary>El vendedor CON «Cambiar términos de pago» (sales.payment.loosen) pero sin aprobarlo.</summary>
    private static Task<int> SellerAsync(RealWorld w) => UserAsync(w, "vendedora", PermissionCatalog.SalesView, PermissionCatalog.SalesCreate, PermissionCatalog.SalesModify,
        PermissionCatalog.SalesPaymentLoosen);
    /// <summary>Quien aprueba (oficina o supervisor): ve las ventas y aprueba los cambios de término.</summary>
    private static Task<int> ApproverAsync(RealWorld w) => UserAsync(w, "supervisor", PermissionCatalog.SalesView, PermissionCatalog.SalesCreate, PermissionCatalog.SalesModify,
        PermissionCatalog.SalesPaymentLoosen, PermissionCatalog.SalesPaymentApprove);

    private static async Task<T> As<T>(RealWorld w, int user, Func<RealScope, Task<T>> f)
    {
        await using var s = w.Scope(user, platformAdmin: false);
        return await f(s);
    }

    private static Task<T> Auth<T>(RealWorld w, int user, Func<SalesAuthorizationService, Task<T>> f) => As(w, user, s => f(s.Get<SalesAuthorizationService>()));

    private static Task SetClientTermAsync(RealWorld w, string term) => w.ExecAsync(
        $"UPDATE dbo.Client SET PaymentTermLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PaymentTerm' AND InternalCode = N'{term}') WHERE ClientId = {w.ClientId}");

    /// <summary>Un borrador del usuario con la forma de pago dada (con motivo si no es la del cliente) y, en seguida, solicitado.</summary>
    private static async Task<SalesOrderDto> SubmitAs(RealWorld w, int user, string method, string? term, decimal qty = 2m)
    {
        var draft = await As(w, user, s => s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
            DeliveryMode: SalesDeliveryModes.Delivery, Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, qty) }, PaymentMethod: method, PaymentTerm: term,
            PaymentChangeNote: Why), default));
        return await As(w, user, s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default));
    }

    private static Task<int> PendingAsync(RealWorld w, Guid order, string kind = SalesAuthCodes.KindPaymentTerm) => w.ScalarAsync<int>($"""
        SELECT COUNT(*) FROM dbo.SalesOrderAuthRequest r JOIN dbo.SalesOrder o ON o.SalesOrderId = r.SalesOrderId
        WHERE o.PublicId = '{order}' AND r.Kind = N'{kind}' AND r.Status = N'PENDING'
        """);

    private static Task<string?> TermOfAsync(RealWorld w, Guid order) => w.ScalarAsync<string?>($"""
        SELECT l.InternalCode FROM dbo.SalesOrder o LEFT JOIN dbo.LookupCode l ON l.LookupCodeId = o.PaymentTermLookupId WHERE o.PublicId = '{order}'
        """);

    private static Task<int> OutboxAsync(RealWorld w, string eventCode)
        => w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.NotificationOutbox WHERE TenantId = {w.TenantId} AND EventCode = '{eventCode}'");

    private static async Task<int> AuditWithReasonAsync(RealWorld w, Guid order, string reason)
    {
        var found = 0;
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = $"""
            SELECT a.ChangesJson FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE l.InternalCode = N'{SalesCodes.EntityType}' AND a.TenantId = {w.TenantId}
              AND a.EntityId = (SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{order}') AND a.ChangesJson LIKE N'%$reason%'
            """;
        await using var rd = await cmd.ExecuteReaderAsync();
        while (await rd.ReadAsync())
        {
            using var doc = System.Text.Json.JsonDocument.Parse(rd.GetString(0));
            if (doc.RootElement.TryGetProperty("$reason", out var r) && r.GetString() == reason) found++;
        }
        return found;
    }

    private static BillingRunRequest Period()
        => new(PeriodStart: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-2)), PeriodEnd: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(2)));

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_and_propagates_the_approve_permission_only_to_supervisor_office_and_admin()
    {
        var a = await fx.NewWorldAsync("Término sección A", products: 1);
        await a.ExecAsync($"""
            INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                ({a.TenantId}, N'TenantAdmin', 0, 1), ({a.TenantId}, N'SalesSupervisor', 0, 1), ({a.TenantId}, N'SalesOffice', 0, 0), ({a.TenantId}, N'Sales', 0, 1),
                ({a.TenantId}, N'Gerente', 0, 1);
            -- un rol clonado que ya cambia términos (sales.payment.loosen) NO recibe el de aprobar
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT r.RoleId, p.PermissionId FROM dbo.Role r, dbo.Permission p
            WHERE r.TenantId = {a.TenantId} AND r.Name = N'Gerente' AND p.Code = N'sales.payment.loosen';
            DELETE rp FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId JOIN dbo.Role r ON r.RoleId = rp.RoleId
            WHERE p.Code = 'sales.payment.approve' AND r.TenantId IS NOT NULL;
            DELETE dbo.AppliedMigration WHERE Code = 'D20261215_PAYMENT_APPROVE';
            """);
        int afterFirst = 0;
        await using (var c = new SqlConnection(a.ConnectionString))
        {
            await c.OpenAsync();
            foreach (var run in new[] { 1, 2 })
            {
                foreach (var batch in Batches(Section()))
                {
                    await using var cmd = c.CreateCommand();
                    cmd.CommandText = batch;
                    await cmd.ExecuteNonQueryAsync();
                }
                var count = await a.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId WHERE p.Code = 'sales.payment.approve'");
                if (run == 1) afterFirst = count;
                else Assert.Equal(afterFirst, count);
            }
        }
        var names = await a.ScalarAsync<string>($"""
            SELECT STRING_AGG(r.Name, ',') WITHIN GROUP (ORDER BY r.Name) FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId
            JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId WHERE p.Code = 'sales.payment.approve' AND r.TenantId = {a.TenantId}
            """);
        Assert.Equal("SalesSupervisor,TenantAdmin", names);   // la oficina dada de baja, el vendedor y el gerente con «cambiar» no
        Assert.Equal("BILLING", await a.ScalarAsync<string>("""
            SELECT l.InternalCode FROM dbo.Permission p JOIN dbo.LookupCode l ON l.LookupCodeId = p.CategoryLookupId WHERE p.Code = 'sales.payment.approve'
            """));
        Assert.Contains("PAYMENT_TERM", await a.ScalarAsync<string>("SELECT definition FROM sys.check_constraints WHERE name = 'CK_SalesOrderAuthRequest_Kind'"));
        Assert.Equal("SalesOrderId,Kind", await a.ScalarAsync<string>("""
            SELECT STRING_AGG(c.name, ',') WITHIN GROUP (ORDER BY ic.key_ordinal) FROM sys.indexes i JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
            JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id WHERE i.name = 'UX_SalesOrderAuthRequest_Pending'
            """));
        foreach (var col in new[] { "PaymentMethodLookupId", "PaymentTermLookupId", "ClientPaymentTermLookupId" })
            Assert.Equal("YES", await a.ScalarAsync<string>($"SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SalesOrderAuthRequest' AND COLUMN_NAME = '{col}'"));

        // una pendiente por clase: vencido y término de pago a la vez sí; dos del término no
        var order = await a.DraftAsync(0, 1m);
        var insert = $"""
            INSERT dbo.SalesOrderAuthRequest (TenantId, SalesOrderId, ClientId, Kind, Status, RequestedBy, RequestedAtUtc, ExpiresAtUtc)
            SELECT {a.TenantId}, SalesOrderId, ClientId, N'KIND', N'PENDING', {a.UserId}, SYSUTCDATETIME(), DATEADD(HOUR, 48, SYSUTCDATETIME()) FROM dbo.SalesOrder WHERE PublicId = '{order.PublicId}'
            """;
        await a.ExecAsync(insert.Replace("KIND", SalesAuthCodes.KindOverdue));
        await a.ExecAsync(insert.Replace("KIND", SalesAuthCodes.KindPaymentTerm));
        await Assert.ThrowsAsync<SqlException>(() => a.ExecAsync(insert.Replace("KIND", SalesAuthCodes.KindPaymentTerm)));
        await Assert.ThrowsAsync<SqlException>(() => a.ExecAsync(insert.Replace("KIND", "CREDIT")));
    }

    // ---------------------------------------------------------------- someter, aprobar

    [SqlServerFact]
    public async Task Submitting_a_different_term_requests_the_order_but_holds_dispatch_and_billing_until_approved()
    {
        var w = await fx.NewWorldAsync("Término: someter y aprobar", products: 1);
        await SetClientTermAsync(w, "NET30");
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        var seller = await SellerAsync(w);
        var boss = await ApproverAsync(w);

        var order = await SubmitAs(w, seller, SalesPaymentMethods.Credit, "NET60");
        // la orden se sometió completa: solicitada, reservada, con el término pedido y pendiente del cambio
        Assert.Equal((SalesOrderStatuses.Requested, "NET60", 2m), (order.Status, order.Terms!.PaymentTerm, order.Lines[0].QtyReserved));
        Assert.True(order.AwaitingPaymentTermAuthorization);
        Assert.False(order.AwaitingAuthorization);   // el chip del vencido no se enciende
        var state = order.PaymentTermAuthorization!;
        Assert.Equal((SalesAuthCodes.KindPaymentTerm, SalesAuthCodes.Pending, "CREDIT", "NET60", Why), (state.Kind, state.Status, state.PaymentMethod, state.PaymentTerm, state.RequestNote));
        Assert.Equal(("Crédito (60 días)", "30 días"), (state.RequestedPaymentLabel, state.ClientPaymentLabel));
        Assert.Equal(1, await PendingAsync(w, order.PublicId));
        Assert.Equal(1, await OutboxAsync(w, SalesAuthEventCodes.PaymentTermRequested));
        var list = await As(w, seller, s => s.Get<SalesOrderService>().ListAsync(null, null, null, false, null, null, 0, 50, default));
        Assert.True(list.Items.Single(i => i.PublicId == order.PublicId).AwaitingPaymentTermAuthorization);

        // no se despacha ni se factura mientras espera
        var hold = await Assert.ThrowsAsync<StatusRuleException>(() => w.DispatchAsync(order.PublicId, order.Lines[0].Id, 1m));
        Assert.Equal(P.AwaitingDispatchMessage, hold.Message);
        await Assert.ThrowsAsync<StatusRuleException>(() => w.ScopedAsync(s => s.Get<BillingService>().GenerateAsync(Period(), default)));

        // la cola: la vendedora ve la suya (sin poder decidir); quien aprueba la ve con «puede aprobarla»
        var mine = await Auth(w, seller, a => a.ListAsync(SalesAuthCodes.Pending, null, null, 0, 50, default));
        var mineItem = Assert.Single(mine.Items);
        Assert.Equal((SalesAuthCodes.KindPaymentTerm, true, false, true), (mineItem.Kind, mineItem.IsMine, mineItem.CanAuthorize, mineItem.CanWithdraw));
        Assert.Equal(("Crédito (60 días)", "NET30"), (mineItem.RequestedPaymentLabel, mineItem.ClientPaymentTerm));
        Assert.False(mine.CanApprovePaymentTerm);
        var queue = await Auth(w, boss, a => a.ListAsync(SalesAuthCodes.Pending, null, null, 0, 50, default, SalesAuthCodes.KindPaymentTerm));
        var item = Assert.Single(queue.Items);
        Assert.True(item.CanAuthorize && !item.RequiresHigherLimit && queue.CanApprovePaymentTerm && !queue.CanAuthorizeOverdue);
        Assert.Empty((await Auth(w, boss, a => a.ListAsync(null, null, null, 0, 50, default, SalesAuthCodes.KindOverdue))).Items);
        await Assert.ThrowsAsync<ValidationException>(() => Auth(w, boss, a => a.ListAsync(null, null, null, 0, 50, default, "CREDIT")));

        // la vendedora no puede aprobarla (403); quien aprueba sí: la orden sigue con NET60 y ya se despacha
        var denied = await Assert.ThrowsAsync<ForbiddenException>(() => Auth(w, seller, a => a.ApproveAsync(item.PublicId, null, default)));
        Assert.Equal("Falta el permiso 'sales.payment.approve'.", denied.Message);
        var approved = await Auth(w, boss, a => a.ApproveAsync(item.PublicId, new SalesAuthApproveRequest("Lo autorizo"), default));
        Assert.Equal((SalesAuthCodes.Approved, "NET60", false), (approved.Request.Status, approved.Order.Terms!.PaymentTerm, approved.Order.AwaitingPaymentTermAuthorization));
        Assert.Equal(SalesAuthCodes.Approved, approved.Order.PaymentTermAuthorization!.Status);
        Assert.Equal(1, await OutboxAsync(w, SalesAuthEventCodes.PaymentTermDecided));
        await Assert.ThrowsAsync<ConflictException>(() => Auth(w, boss, a => a.ApproveAsync(item.PublicId, null, default)));   // ya no está pendiente
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 1m);
        await w.AssertInvariantsAsync(50m);
    }

    [SqlServerFact]
    public async Task Who_can_approve_does_not_ask_and_the_client_term_never_asks()
    {
        var w = await fx.NewWorldAsync("Término: quien aprueba", products: 1);
        await SetClientTermAsync(w, "NET30");
        var boss = await ApproverAsync(w);
        var seller = await SellerAsync(w);
        var own = await SubmitAs(w, boss, SalesPaymentMethods.Credit, "NET45");
        Assert.Equal(("NET45", false, (SalesOrderAuthStateDto?)null), (own.Terms!.PaymentTerm, own.AwaitingPaymentTermAuthorization, own.PaymentTermAuthorization));
        var same = await SubmitAs(w, seller, SalesPaymentMethods.Credit, "NET30");
        Assert.False(same.AwaitingPaymentTermAuthorization);
        Assert.Equal(0, await w.CountAsync("SalesOrderAuthRequest"));

        // sin «Cambiar términos de pago» el vendedor ni siquiera lo cambia (403 con el mensaje de siempre)
        var plain = await UserAsync(w, "sin permiso", PermissionCatalog.SalesView, PermissionCatalog.SalesCreate);
        var denied = await Assert.ThrowsAsync<ForbiddenException>(() => SubmitAs(w, plain, SalesPaymentMethods.Credit, "NET60"));
        Assert.Equal(SalesPaymentLoosenRules.PermissionMissing, denied.Message);
    }

    // ---------------------------------------------------------------- rechazar, caducar, retirar

    [SqlServerFact]
    public async Task Rejecting_expiring_or_withdrawing_puts_the_order_back_on_the_client_term()
    {
        var w = await fx.NewWorldAsync("Término: rechazar", products: 1);
        await SetClientTermAsync(w, "NET30");
        var seller = await SellerAsync(w);
        var boss = await ApproverAsync(w);

        // rechazar: el motivo es obligatorio; la orden vuelve a NET30 sin marca de cambio y la bitácora lo dice
        var a = await SubmitAs(w, seller, SalesPaymentMethods.Credit, "NET60");
        var reqA = a.PaymentTermAuthorization!.PublicId;
        var noNote = await Assert.ThrowsAsync<ValidationException>(() => Auth(w, boss, x => x.RejectAsync(reqA, new SalesAuthDecisionRequest("  "), default)));
        Assert.Equal(SalesAuthRules.RejectNoteRequiredMessage, noNote.Message);
        var rejected = await Auth(w, boss, x => x.RejectAsync(reqA, new SalesAuthDecisionRequest("No tiene crédito a 60 días"), default));
        Assert.Equal(SalesAuthCodes.Rejected, rejected.Status);
        var afterReject = await w.GetAsync(a.PublicId);
        Assert.Equal(("NET30", false, false, (string?)null), (afterReject.Terms!.PaymentTerm, afterReject.AwaitingPaymentTermAuthorization, afterReject.Terms.PaymentLoosened,
            afterReject.Terms.PaymentChangeNote));
        Assert.Equal(SalesOrderStatuses.Requested, afterReject.Status);   // sigue su curso
        Assert.Equal(1, await AuditWithReasonAsync(w, a.PublicId,
            "Cambio de término de pago a Crédito (60 días) rechazado por supervisor: No tiene crédito a 60 días. La orden vuelve a la forma de pago del cliente (30 días)."));
        await w.DispatchAsync(a.PublicId, a.Lines[0].Id, 1m);

        // caducar: el trabajo la marca EXPIRED y la orden vuelve a NET30
        var b = await SubmitAs(w, seller, SalesPaymentMethods.Credit, "NET45");
        await w.ExecAsync($"UPDATE dbo.SalesOrderAuthRequest SET ExpiresAtUtc = DATEADD(MINUTE, -1, SYSUTCDATETIME()) WHERE PublicId = '{b.PaymentTermAuthorization!.PublicId}'");
        Assert.Equal(1, await w.ScopedAsync(s => s.Get<SalesAuthorizationService>().ExpireDueAsync(DateTime.UtcNow, default)));
        Assert.Equal("NET30", await TermOfAsync(w, b.PublicId));
        Assert.Equal(SalesAuthCodes.Expired, (await w.GetAsync(b.PublicId)).PaymentTermAuthorization!.Status);
        Assert.Equal(1, await AuditWithReasonAsync(w, b.PublicId, P.ExpiredAudit("Crédito (45 días)", "30 días")));

        // retirar: la vendedora la retira (kind = PAYMENT_TERM); un tipo que no existe es 400
        var c = await SubmitAs(w, seller, SalesPaymentMethods.CodCheck, null);
        Assert.True(c.AwaitingPaymentTermAuthorization);   // más estricta que la del cliente también es un cambio
        var badKind = await Assert.ThrowsAsync<ValidationException>(() => Auth(w, seller, x => x.WithdrawAsync(c.PublicId, null, default, "CREDIT")));
        Assert.Equal(P.KindInvalidMessage, badKind.Message);
        await Assert.ThrowsAsync<ConflictException>(() => Auth(w, seller, x => x.WithdrawAsync(c.PublicId, null, default)));   // de vencido no tiene
        var withdrawn = await Auth(w, seller, x => x.WithdrawAsync(c.PublicId, null, default, SalesAuthCodes.KindPaymentTerm));
        Assert.Equal(SalesAuthCodes.Withdrawn, withdrawn.Status);
        var afterWithdraw = await w.GetAsync(c.PublicId);
        Assert.Equal((SalesPaymentMethods.Credit, "NET30"), (afterWithdraw.Terms!.PaymentMethod, afterWithdraw.Terms.PaymentTerm));

        // cancelar la orden retira la pendiente
        var d = await SubmitAs(w, seller, SalesPaymentMethods.Credit, "NET60");
        await w.ScopedAsync(s => s.Get<SalesOrderService>().CancelAsync(d.PublicId, "Ya no lo quiere", default));
        Assert.Equal(0, await PendingAsync(w, d.PublicId));
        await w.AssertInvariantsAsync(50m);
    }

    // ---------------------------------------------------------------- la modificación

    [SqlServerFact]
    public async Task Modifying_the_term_of_a_requested_order_creates_replaces_and_withdraws_the_request()
    {
        var w = await fx.NewWorldAsync("Término: modificación", products: 1);
        await SetClientTermAsync(w, "NET30");
        var seller = await SellerAsync(w);
        var boss = await ApproverAsync(w);
        var order = await SubmitAs(w, seller, SalesPaymentMethods.Credit, "NET30");
        Assert.False(order.AwaitingPaymentTermAuthorization);
        SalesOrderChangeRequest Terms(string method, string? term) => RealOrdersKit.Req() with { Terms = new SalesOrderChangeTermsRequest(method, term, PaymentChangeNote: Why) };
        Task Modify(int user, string method, string? term) => As(w, user, s => s.Get<SalesOrderChangeService>().CreateAsync(order.PublicId, Terms(method, term), default));

        await Modify(seller, SalesPaymentMethods.Credit, "NET45");   // crea
        Assert.Equal(1, await PendingAsync(w, order.PublicId));
        Assert.Equal("NET45", (await w.GetAsync(order.PublicId)).PaymentTermAuthorization!.PaymentTerm);
        await Modify(seller, SalesPaymentMethods.Credit, "NET60");   // reemplaza
        Assert.Equal(1, await PendingAsync(w, order.PublicId));
        Assert.Equal(1, await w.CountAsync("SalesOrderAuthRequest", $"Status = N'WITHDRAWN' AND DecisionNote = N'{P.ReplacedNote}'"));
        Assert.Equal("NET60", (await w.GetAsync(order.PublicId)).PaymentTermAuthorization!.PaymentTerm);
        await Modify(seller, SalesPaymentMethods.Credit, "NET30");   // volvió a la del cliente: se retira
        Assert.Equal(0, await PendingAsync(w, order.PublicId));
        Assert.Equal(1, await w.CountAsync("SalesOrderAuthRequest", $"Status = N'WITHDRAWN' AND DecisionNote = N'{P.BackToClientNote}'"));
        await Modify(seller, SalesPaymentMethods.Credit, "NET45");
        // 2026-12-30: la orden es de la vendedora: quien aprueba la cambia con sales.editothers y su firma
        await w.ExecAsync($"""
            INSERT dbo.UserPermission (UserId, TenantId, PermissionId) SELECT {boss}, {w.TenantId}, PermissionId FROM dbo.Permission
            WHERE Code IN ('{PermissionCatalog.SalesViewAll}', '{PermissionCatalog.SalesEditOthers}')
            """);
        await w.SignedByAsync(order.PublicId, boss);
        await Modify(boss, SalesPaymentMethods.Credit, "NET20");   // quien aprueba la cambia: su cambio manda y no se pide nada
        Assert.Equal(0, await PendingAsync(w, order.PublicId));
        Assert.Equal(1, await w.CountAsync("SalesOrderAuthRequest", $"Status = N'WITHDRAWN' AND DecisionNote = N'{P.SupersededByApproverNote}'"));
        Assert.Equal("NET20", await TermOfAsync(w, order.PublicId));
    }

    // ---------------------------------------------------------------- avisos

    [SqlServerFact]
    public async Task The_notice_goes_to_the_approvers_with_the_requested_and_the_client_term()
    {
        var w = await fx.NewWorldAsync("Término: avisos", products: 1);
        await SetClientTermAsync(w, "NET30");
        var seller = await SellerAsync(w);
        var boss = await ApproverAsync(w);
        var order = await SubmitAs(w, seller, SalesPaymentMethods.Credit, "NET60");
        await using var s = w.Scope();
        var content = s.Get<IEnumerable<INotificationContentProvider>>().OfType<SalesAuthNoticeContent>().Single();
        var values = new Dictionary<string, string> { ["requestPublicId"] = order.PaymentTermAuthorization!.PublicId.ToString("N") };
        var people = await content.RecipientsAsync(w.TenantId, SalesAuthEventCodes.PaymentTermRequested, SalesAuthContextRecipients.PaymentTermApprovers, values, default);
        Assert.Contains(boss, people.People.Select(p => p.UserId!.Value));
        Assert.DoesNotContain(seller, people.People.Select(p => p.UserId!.Value));
        var es = await content.BuildAsync(new NotificationContentRequest(w.TenantId, SalesAuthEventCodes.PaymentTermRequested, values, NotificationAudience.Staff, "es"), default);
        Assert.Equal(("Crédito (60 días)", "30 días", Why), (es!.Values["requestedTerm"], es.Values["clientTerm"], es.Values["note"]));
        var catalog = s.Get<NotificationEventCatalog>();
        Assert.True(catalog.Find(SalesAuthEventCodes.PaymentTermRequested)!.ContextRecipient(SalesAuthContextRecipients.PaymentTermApprovers)!.IsDefault);
        Assert.True(catalog.Find(SalesAuthEventCodes.PaymentTermDecided)!.ContextRecipient(SalesAuthContextRecipients.Requester)!.IsDefault);
        Assert.Equal(1, await w.CountAsync("NotificationRule", $"ScopeKey = N'{SalesAuthNoticeRules.PaymentTermRequestedScopeKey}'"));
    }
}
