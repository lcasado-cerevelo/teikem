using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;
using O = Teikem.Domain.Sales.SalesOfflineOutcomes;
using P = Teikem.Domain.Sales.SalesOfflineProblemCodes;
using R = Teikem.Domain.Sales.SalesOfflineRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 266 — el pedido de venta sin conexión (servidor) contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se omite sin
/// TEIKEM_TEST_SQLSERVER): la sección del lote (dos corridas; columnas, índice filtrado, ajuste de la compañía y el permiso propagado a los roles ya clonados), CHECK
/// (borrador sin reserva ni aviso de correo), SUBMIT (solicita, reserva y UN aviso de orden solicitada), la idempotencia por clave y revisión (repetir no duplica; dos
/// subidas a la vez = una orden), la revisión nueva, vieja y la orden tocada en la oficina, los motivos (faltante, precio, producto dado de baja, crédito, vencido con
/// «pedir autorización»), la contraseña equivocada, el aislamiento entre compañías y la prueba dorada: los precios descargados = CatalogAsync cliente por cliente.
/// Nunca hay correo: el publicador real solo escribe la bandeja de salida (NotificationOutbox) en la base.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote266SalesOfflineSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 266: Pedido de venta sin conexión";
    private const string Password = "Clave-Del-Vendedor-266";

    private sealed record Ctx(RealWorld W, int Seller, long Session);

    // ---------------------------------------------------------------- ayudantes

    /// <summary>Un mundo con un vendedor (membresía ACTIVE, rol con sales.view, sales.create y sales.offline, contraseña real, sin MFA) y su sesión.</summary>
    private async Task<Ctx> WorldAsync(string name, int products = 2, decimal stock = 50m, RealWorld? existing = null, string user = "vendedor", params string[] extra)
    {
        var w = existing ?? await fx.NewWorldAsync(name, products, stock);
        var seller = await w.AddUserAsync(user);
        var hash = new PasswordHasher<ApplicationUser>().HashPassword(new ApplicationUser(), Password);
        var codes = string.Join(", ", new[] { PermissionCatalog.SalesView, PermissionCatalog.SalesCreate, PermissionCatalog.SalesOffline }.Concat(extra).Select(p => $"N'{p}'"));
        await w.ExecAsync($"""
            UPDATE dbo.AspNetUsers SET PasswordHash = N'{hash}', LockoutEnabled = 1 WHERE Id = {seller};
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {seller}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            DECLARE @role INT;
            INSERT dbo.Role (TenantId, Name, IsActive, IsSystem) VALUES ({w.TenantId}, N'Rol {user}', 1, 0);
            SET @role = SCOPE_IDENTITY();
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @role, PermissionId FROM dbo.Permission WHERE Code IN ({codes});
            INSERT dbo.UserRole (UserId, RoleId, TenantId) VALUES ({seller}, @role, {w.TenantId});
            """);
        var session = await w.ScalarAsync<long>($"""
            INSERT dbo.RefreshToken (UserId, TenantId, TokenHash, ExpiresAtUtc) OUTPUT INSERTED.RefreshTokenId
            VALUES ({seller}, {w.TenantId}, N'{Guid.NewGuid():N}', DATEADD(DAY, 30, SYSUTCDATETIME()))
            """);
        return new Ctx(w, seller, session);
    }

    private static RealScope As(Ctx c) => c.W.Scope(c.Seller, platformAdmin: false);

    private static async Task<SalesOfflinePushResultDto> PushAsync(Ctx c, string mode, params SalesOfflineOrderRequest[] orders)
    {
        await using var s = As(c);
        return await s.Get<SalesOfflinePushService>().PushAsync(new SalesOfflinePushRequest(mode,
            mode == SalesOfflineModes.Submit ? new SalesOfflineAuthRequest(SalesSubmitAuth.Password, Password) : null, orders), c.Session, default);
    }

    private static async Task<SalesOfflineOrderResultDto> One(Ctx c, string mode, SalesOfflineOrderRequest order) => Assert.Single((await PushAsync(c, mode, order)).Results);

    /// <summary>Un pedido del cliente del mundo con entrega a su consignatario; el precio esperado es el de venta del producto (10 × número).</summary>
    private static SalesOfflineOrderRequest Order(Ctx c, Guid key, int revision, params (int Product, decimal Qty)[] lines)
        => new(key, revision, DateTime.UtcNow.AddMinutes(-20), DateTime.UtcNow.AddHours(-2), ClientPublicId: c.W.ClientPublicId, WarehousePublicId: c.W.WarehousePublicId,
            DeliveryMode: SalesDeliveryModes.Delivery, ConsigneePublicId: c.W.ConsigneePublicId, LocalConfirmation: R.LocalBiometric,
            Lines: lines.Select(l => new SalesOfflineLineRequest(c.W.Products[l.Product].PublicId, l.Qty, null, 10m * (l.Product + 1))).ToList());

    private static Task<int> NoticesAsync(RealWorld w) => w.CountAsync("NotificationOutbox", $"EventCode = N'{SalesEventCodes.OrderRequested}'");
    private static Task<decimal> ReservedAsync(RealWorld w) => w.ScalarAsync<decimal>($"SELECT ISNULL(SUM(QtyReserved), 0) FROM dbo.StockBalance WHERE TenantId = {w.TenantId}");

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 266 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_and_propagates_the_permission_to_cloned_roles_and_to_roles_with_sales_create()
    {
        var w = await fx.NewWorldAsync("L266 sección", products: 1);
        await w.ExecAsync($"""
            INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                ({w.TenantId}, N'TenantAdmin', 0, 1), ({w.TenantId}, N'Sales', 0, 1), ({w.TenantId}, N'SalesOffice', 0, 0), ({w.TenantId}, N'Bodega', 0, 1), ({w.TenantId}, N'Vende propio', 0, 1);
            INSERT dbo.RolePermission (RoleId, PermissionId)
            SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN dbo.Permission p ON p.Code = N'sales.create' WHERE r.TenantId = {w.TenantId} AND r.Name = N'Vende propio';
            DELETE rp FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId JOIN dbo.Role r ON r.RoleId = rp.RoleId
            WHERE p.Code = 'sales.offline' AND r.TenantId = {w.TenantId};
            DELETE dbo.AppliedMigration WHERE Code = 'L266_SALES_OFFLINE_PERM';
            """);
        const string shape = """
            SELECT (SELECT COUNT(*) FROM dbo.Permission) * 1000000 + (SELECT COUNT(*) FROM sys.columns WHERE object_id IN (OBJECT_ID('dbo.SalesOrder'), OBJECT_ID('dbo.Tenant'))) * 1000
                 + (SELECT COUNT(*) FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.SalesOrder'))
            """;
        var before = await w.ScalarAsync<long>(shape);
        int afterFirst = 0;
        await using (var c = new SqlConnection(w.ConnectionString))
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
                var count = await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId WHERE p.Code = 'sales.offline'");
                if (run == 1) afterFirst = count;
                else Assert.Equal(afterFirst, count);
            }
        }
        Assert.Equal(before, await w.ScalarAsync<long>(shape));   // nada nuevo en la segunda corrida (ni en la primera: la base ya traía la sección)
        Assert.Equal("BILLING", await w.ScalarAsync<string>("SELECT l.InternalCode FROM dbo.Permission p JOIN dbo.LookupCode l ON l.LookupCodeId = p.CategoryLookupId WHERE p.Code = 'sales.offline'"));
        var roles = new List<string>();
        await using (var c = new SqlConnection(w.ConnectionString))
        {
            await c.OpenAsync();
            await using var cmd = c.CreateCommand();
            cmd.CommandText = $"""
                SELECT r.Name FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
                WHERE p.Code = 'sales.offline' AND r.TenantId = {w.TenantId} ORDER BY r.Name
                """;
            await using var rd = await cmd.ExecuteReaderAsync();
            while (await rd.ReadAsync()) roles.Add(rd.GetString(0));
        }
        Assert.Equal(new[] { "Sales", "TenantAdmin", "Vende propio" }, roles);   // la oficina dada de baja no; la bodega (sin sales.create) no
        // las columnas, el índice único filtrado y el ajuste de la compañía (DEFAULT 72, CHECK 1..720)
        Assert.Equal("uniqueidentifier", await w.ScalarAsync<string>("SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'SalesOrder' AND COLUMN_NAME = 'ClientOrderKey'"));
        Assert.Equal("([ClientOrderKey] IS NOT NULL)", await w.ScalarAsync<string>("SELECT filter_definition FROM sys.indexes WHERE name = 'UX_SalesOrder_ClientOrderKey'"));
        Assert.True(await w.ScalarAsync<bool>("SELECT is_unique FROM sys.indexes WHERE name = 'UX_SalesOrder_ClientOrderKey'"));
        Assert.Equal(72, await w.ScalarAsync<int>($"SELECT SalesOfflineMaxAgeHours FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));
        await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Tenant SET SalesOfflineMaxAgeHours = 0 WHERE TenantId = {w.TenantId}"));
        await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Tenant SET SalesOfflineMaxAgeHours = 721 WHERE TenantId = {w.TenantId}"));
        // las plantillas del sembrador: Ventas, Oficina, Supervisor y el administrador
        foreach (var template in new[] { "Sales", "SalesOffice", "SalesSupervisor", "TenantAdmin" })
            Assert.Equal(1, await w.ScalarAsync<int>($"""
                SELECT COUNT(*) FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
                WHERE p.Code = 'sales.offline' AND r.TenantId IS NULL AND r.Name = N'{template}'
                """));
    }

    [SqlServerFact]
    public async Task The_company_setting_is_saved_and_validated()
    {
        var c = await WorldAsync("L266 ajuste", products: 1);
        await using var s = c.W.Scope();
        var svc = s.Get<TenantService>();
        var bad = await Assert.ThrowsAsync<ValidationException>(() => svc.UpdateSettingsAsync(new TenantSettingsUpdateRequest(null, null, null, null, null, null, null, null, null, null, null)
            { SalesOfflineMaxAgeHours = 0 }, default));
        Assert.Equal(R.MaxAgeInvalid, Assert.Single(bad.Errors!["salesOfflineMaxAgeHours"]));
        var saved = await svc.UpdateSettingsAsync(new TenantSettingsUpdateRequest(null, null, null, null, null, null, null, null, null, null, null) { SalesOfflineMaxAgeHours = 24 }, default);
        Assert.Equal(24, saved.SalesOfflineMaxAgeHours);
        await using var s2 = As(c);
        Assert.Equal(24, (await s2.Get<SalesOfflineSyncService>().MetaAsync(default)).MaxAgeHours);
    }

    // ---------------------------------------------------------------- CHECK y SUBMIT

    [SqlServerFact]
    public async Task Check_uploads_a_draft_without_reserving_nor_notifying_and_repeating_it_does_not_duplicate()
    {
        var c = await WorldAsync("L266 check");
        var key = Guid.NewGuid();
        var first = await One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 2m), (1, 1m)));
        Assert.Equal((O.Checked, SalesOrderStatuses.Draft), (first.Outcome, first.Order!.Status));
        Assert.Empty(first.Problems);
        Assert.Equal(0m, await ReservedAsync(c.W));
        Assert.Equal(0, await NoticesAsync(c.W));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT ClientRevision FROM dbo.SalesOrder WHERE ClientOrderKey = '{key}'"));
        Assert.NotNull(await c.W.ScalarAsync<DateTime?>($"SELECT CapturedOfflineAtUtc FROM dbo.SalesOrder WHERE ClientOrderKey = '{key}'"));

        var again = await One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 2m), (1, 1m)));
        Assert.Equal((O.Checked, first.Order.PublicId, first.Order.Number), (again.Outcome, again.Order!.PublicId, again.Order.Number));
        Assert.Equal(1, await c.W.CountAsync("SalesOrder"));
        Assert.Equal(0, await NoticesAsync(c.W));
    }

    [SqlServerFact]
    public async Task Submit_requests_reserves_and_leaves_one_notice_and_repeating_it_returns_the_same_order()
    {
        var c = await WorldAsync("L266 submit");
        var key = Guid.NewGuid();
        Assert.Equal(O.Checked, (await One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 3m)))).Outcome);
        var sent = await One(c, SalesOfflineModes.Submit, Order(c, key, 1, (0, 3m)));
        Assert.Equal((O.Accepted, SalesOrderStatuses.Requested), (sent.Outcome, sent.Order!.Status));
        Assert.Equal(3m, await ReservedAsync(c.W));
        Assert.Equal(1, await NoticesAsync(c.W));
        Assert.Equal(SalesSubmitAuth.Password, await c.W.ScalarAsync<string>($"SELECT SubmittedWithAuth FROM dbo.SalesOrder WHERE ClientOrderKey = '{key}'"));
        var events = await c.W.ScalarAsync<string>($"""
            SELECT TOP 1 e.DetailJson FROM dbo.SecurityEvent e JOIN dbo.LookupCode l ON l.LookupCodeId = e.EventTypeLookupId
            WHERE e.UserId = {c.Seller} AND l.InternalCode = N'{SecurityEventTypes.Reauth}' AND e.DetailJson LIKE N'%sales_submit%' ORDER BY e.SecurityEventId DESC
            """);
        Assert.Contains("\"offline\":true", events);
        Assert.Contains(key.ToString(), events);
        Assert.Contains("BIOMETRIC", events);   // la confirmación del teléfono al guardarlo

        var repeat = await One(c, SalesOfflineModes.Submit, Order(c, key, 1, (0, 3m)));
        Assert.Equal((O.Accepted, sent.Order.Number), (repeat.Outcome, repeat.Order!.Number));
        Assert.Equal((1, 1, 3m), (await c.W.CountAsync("SalesOrder"), await NoticesAsync(c.W), await ReservedAsync(c.W)));
        // una revisión mayor de una orden ya solicitada tampoco la toca
        Assert.Equal(O.Accepted, (await One(c, SalesOfflineModes.Submit, Order(c, key, 2, (0, 9m)))).Outcome);
        Assert.Equal(3m, await ReservedAsync(c.W));
    }

    [SqlServerFact]
    public async Task Two_simultaneous_uploads_with_the_same_key_create_one_order()
    {
        var c = await WorldAsync("L266 carrera");
        var key = Guid.NewGuid();
        var results = await Task.WhenAll(One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 1m))), One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 1m))));
        Assert.Equal(1, await c.W.CountAsync("SalesOrder"));
        Assert.All(results, r => Assert.Equal(O.Checked, r.Outcome));
        Assert.Equal(results[0].Order!.PublicId, results[1].Order!.PublicId);
    }

    [SqlServerFact]
    public async Task A_newer_revision_edits_the_draft_an_older_one_does_not_and_an_office_edit_is_not_overwritten()
    {
        var c = await WorldAsync("L266 revisión");
        var key = Guid.NewGuid();
        await One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 2m)));
        var r2 = await One(c, SalesOfflineModes.Check, Order(c, key, 2, (0, 5m)) with { Notes = "Dejar en recepción" });
        Assert.Equal(O.Checked, r2.Outcome);
        var order = await c.W.GetAsync(r2.Order!.PublicId);
        Assert.Equal((5m, "Dejar en recepción"), (order.Lines.Single().QtyOrdered, order.Notes));
        var old = await One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 1m)));
        Assert.Equal(O.Checked, old.Outcome);
        Assert.Equal(5m, (await c.W.GetAsync(r2.Order.PublicId)).Lines.Single().QtyOrdered);
        Assert.Equal(2, await c.W.ScalarAsync<int>($"SELECT ClientRevision FROM dbo.SalesOrder WHERE ClientOrderKey = '{key}'"));

        // la oficina (otra persona) cambia el borrador: la revisión 3 del teléfono no lo pisa
        await c.W.ScopedAsync(s => s.Get<SalesOrderService>().UpdateAsync(r2.Order.PublicId, new SalesOrderRequest(Notes: "Cambio de la oficina"), default));
        var r3 = await One(c, SalesOfflineModes.Check, Order(c, key, 3, (0, 7m)) with { ServerUpdatedAtUtc = r2.Order.UpdatedAtUtc });
        Assert.Equal(O.NeedsAttention, r3.Outcome);
        var p = Assert.Single(r3.Problems);
        Assert.Equal((P.EditedElsewhere, R.EditedElsewhere(r2.Order.Number)), (p.Code, p.Message));
        Assert.Equal("Cambio de la oficina", (await c.W.GetAsync(r2.Order.PublicId)).Notes);
        // con la versión del servidor a la vista (su hora), el teléfono sí la edita
        var r4 = await One(c, SalesOfflineModes.Check, Order(c, key, 4, (0, 7m)) with { ServerUpdatedAtUtc = r3.Order!.UpdatedAtUtc });
        Assert.Equal(O.Checked, r4.Outcome);
        Assert.Equal(7m, (await c.W.GetAsync(r2.Order.PublicId)).Lines.Single().QtyOrdered);
    }

    [SqlServerFact]
    public async Task Discarding_cancels_the_own_draft()
    {
        var c = await WorldAsync("L266 descartar");
        var key = Guid.NewGuid();
        var checkedOrder = await One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 1m)));
        var gone = await One(c, SalesOfflineModes.Check, Order(c, key, 2, (0, 1m)) with { Discard = true });
        Assert.Equal((O.Discarded, SalesOrderStatuses.Cancelled), (gone.Outcome, gone.Order!.Status));
        Assert.Equal(checkedOrder.Order!.PublicId, gone.Order.PublicId);
        var never = await One(c, SalesOfflineModes.Check, Order(c, Guid.NewGuid(), 1, (0, 1m)) with { Discard = true });
        Assert.Equal(O.Discarded, never.Outcome);
        Assert.Null(never.Order);
        Assert.Equal(1, await c.W.CountAsync("SalesOrder"));
        // la cancelada en la oficina ya no se envía
        var again = await One(c, SalesOfflineModes.Submit, Order(c, key, 3, (0, 1m)));
        Assert.Equal((O.Cancelled, P.OrderCancelled), (again.Outcome, Assert.Single(again.Problems).Code));
    }

    // ---------------------------------------------------------------- motivos

    [SqlServerFact]
    public async Task A_shortage_needs_attention_without_reserving_and_backorder_requests_it()
    {
        var c = await WorldAsync("L266 faltante", products: 1, stock: 5m);
        var key = Guid.NewGuid();
        var check = await One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 8m)));
        var shortage = Assert.Single(check.Problems);
        Assert.Equal((O.NeedsAttention, P.InsufficientStock, 8m, 5m, 1), (check.Outcome, shortage.Code, shortage.Ordered, shortage.Available, shortage.LineNo));
        Assert.Equal(SalesRules.ShortageMessage("MED-1", 8m, 5m), shortage.Message);
        Assert.Contains("BACKORDER", shortage.Actions!);

        var submit = await One(c, SalesOfflineModes.Submit, Order(c, key, 1, (0, 8m)));
        Assert.Equal((O.NeedsAttention, P.InsufficientStock), (submit.Outcome, submit.Problems.Single().Code));
        Assert.Equal((0m, 0), (await ReservedAsync(c.W), await NoticesAsync(c.W)));
        var backorder = await One(c, SalesOfflineModes.Submit, Order(c, key, 2, (0, 8m)) with { AllowBackorder = true });
        Assert.Equal((O.Accepted, true), (backorder.Outcome, backorder.Order!.HasBackorder));
        Assert.Equal((5m, 1), (await ReservedAsync(c.W), await NoticesAsync(c.W)));
    }

    [SqlServerFact]
    public async Task Prices_that_went_up_need_attention_until_accepted_and_prices_that_went_down_are_taken()
    {
        var c = await WorldAsync("L266 precios", products: 2);
        var up = Guid.NewGuid();
        var lines = new[] { new SalesOfflineLineRequest(c.W.Products[0].PublicId, 2m, null, 8m) };   // el teléfono tenía 8; hoy es 10
        var raised = await One(c, SalesOfflineModes.Check, Order(c, up, 1) with { Lines = lines });
        var p = Assert.Single(raised.Problems);
        Assert.Equal((O.NeedsAttention, P.PriceChanged, R.PriceChanged(1, 16m, 20m)), (raised.Outcome, p.Code, p.Message));
        Assert.Equal("Cambió el precio de 1 producto(s) desde la descarga: el total pasa de $16.00 a $20.00.", p.Message);
        Assert.Equal(0, await NoticesAsync(c.W));
        var accepted = await One(c, SalesOfflineModes.Submit, Order(c, up, 2) with { Lines = lines, AcceptNewPrices = true });
        Assert.Equal(O.Accepted, accepted.Outcome);

        var down = await One(c, SalesOfflineModes.Check, Order(c, Guid.NewGuid(), 1) with { Lines = new[] { new SalesOfflineLineRequest(c.W.Products[1].PublicId, 1m, null, 25m) } });
        Assert.Equal((O.Checked, P.PriceLowered), (down.Outcome, Assert.Single(down.Problems).Code));
        Assert.Equal(20m, (await c.W.GetAsync(down.Order!.PublicId)).Lines.Single().UnitPrice);
    }

    [SqlServerFact]
    public async Task A_deactivated_product_and_an_exceeded_credit_are_reported_per_order_and_do_not_stop_the_others()
    {
        var c = await WorldAsync("L266 producto", products: 2);
        await c.W.ExecAsync($"UPDATE dbo.Product SET IsActive = 0 WHERE ProductId = {c.W.Products[1].Id}");
        var gone = Order(c, Guid.NewGuid(), 1, (1, 1m));
        var good = Order(c, Guid.NewGuid(), 1, (0, 1m));
        var result = await PushAsync(c, SalesOfflineModes.Check, gone, good);
        Assert.Equal(new[] { O.NeedsAttention, O.Checked }, result.Results.Select(r => r.Outcome));
        var p = Assert.Single(result.Results[0].Problems);
        Assert.Equal((P.ProductUnavailable, R.ProductUnavailable("MED-2"), 1), (p.Code, p.Message, p.LineNo));
        Assert.Null(result.Results[0].Order);   // no se creó nada

        await c.W.ExecAsync($"UPDATE dbo.Client SET CreditLimit = 5 WHERE ClientId = {c.W.ClientId}");
        var credit = await One(c, SalesOfflineModes.Check, Order(c, Guid.NewGuid(), 1, (0, 3m)));
        Assert.Equal((O.NeedsAttention, P.CreditExceeded), (credit.Outcome, Assert.Single(credit.Problems).Code));
        Assert.StartsWith("El cliente excede su límite de crédito", credit.Problems[0].Message, StringComparison.Ordinal);
    }

    [SqlServerFact]
    public async Task Overdue_with_request_authorization_waits_without_notice_and_the_approval_requests_it_with_one_notice()
    {
        var c = await WorldAsync("L266 vencido", products: 1);
        var today = await TodayAsync(c.W);
        await c.W.ExecAsync($"""
            UPDATE dbo.Tenant SET OverdueGuardMode = N'BLOCK' WHERE TenantId = {c.W.TenantId};
            INSERT dbo.ArImportBatch (TenantId, FileName, Sha256, CutoffDate, ImportedAtUtc, ImportedBy, IsActive)
            VALUES ({c.W.TenantId}, N'Open Invoices.CSV', REPLICATE('a', 64), '{Iso(today)}', SYSUTCDATETIME(), {c.W.UserId}, 1);
            INSERT dbo.ArOpenItem (TenantId, ArImportBatchId, ItemType, DocNumber, DocDate, DueDate, NameRaw, ClientId, OpenBalance, Origin)
            SELECT {c.W.TenantId}, b.ArImportBatchId, N'INVOICE', N'Q-1', '{Iso(today.AddDays(-60))}', '{Iso(today.AddDays(-40))}', N'Cliente', {c.W.ClientId}, 500.00, N'EXTERNAL'
            FROM dbo.ArImportBatch b WHERE b.TenantId = {c.W.TenantId} AND b.IsActive = 1;
            """);
        var key = Guid.NewGuid();
        var check = await One(c, SalesOfflineModes.Check, Order(c, key, 1, (0, 1m)));
        Assert.Equal((O.NeedsAttention, P.OverdueBlocked), (check.Outcome, Assert.Single(check.Problems).Code));
        // la descarga ya lo dice
        await using (var s = As(c))
        {
            var client = Assert.Single((await s.Get<SalesOfflineSyncService>().ClientsAsync(null, null, default)).Items);
            Assert.Equal((ArCodes.DecisionBlock, 500m), (client.Overdue.Decision, client.Overdue.Overdue));
        }

        var waiting = await One(c, SalesOfflineModes.Submit, Order(c, key, 2, (0, 1m)) with { RequestAuthorization = new SalesOfflineAuthorizationRequest("Cliente de años") });
        Assert.Equal((O.AwaitingAuthorization, SalesOrderStatuses.Draft, true), (waiting.Outcome, waiting.Order!.Status, waiting.Order.AwaitingAuthorization));
        Assert.Equal((0, 0m), (await NoticesAsync(c.W), await ReservedAsync(c.W)));
        Assert.Equal(O.AwaitingAuthorization, (await One(c, SalesOfflineModes.Submit, Order(c, key, 2, (0, 1m)))).Outcome);   // repetir: sigue esperando

        var request = await c.W.ScalarAsync<Guid>($"SELECT PublicId FROM dbo.SalesOrderAuthRequest WHERE TenantId = {c.W.TenantId} AND Status = N'PENDING'");
        await c.W.ScopedAsync(s => s.Get<SalesAuthorizationService>().ApproveAsync(request, null, default));
        Assert.Equal(1, await NoticesAsync(c.W));
        var after = await One(c, SalesOfflineModes.Submit, Order(c, key, 2, (0, 1m)));
        Assert.Equal((O.Accepted, SalesOrderStatuses.Requested), (after.Outcome, after.Order!.Status));
        Assert.Equal(1, await NoticesAsync(c.W));
    }

    // ---------------------------------------------------------------- confirmación, validación y aislamiento

    [SqlServerFact]
    public async Task A_wrong_password_rejects_the_whole_upload_and_counts_for_the_lockout()
    {
        var c = await WorldAsync("L266 contraseña", products: 1);
        await using var s = As(c);
        var ex = await Assert.ThrowsAsync<ValidationException>(() => s.Get<SalesOfflinePushService>().PushAsync(new SalesOfflinePushRequest(SalesOfflineModes.Submit,
            new SalesOfflineAuthRequest(SalesSubmitAuth.Password, "equivocada"), new[] { Order(c, Guid.NewGuid(), 1, (0, 1m)) }), c.Session, default));
        Assert.Equal(SalesDraftStepRules.PasswordWrong, Assert.Single(ex.Errors!["password"]));
        Assert.Equal(1, await c.W.ScalarAsync<int>($"SELECT AccessFailedCount FROM dbo.AspNetUsers WHERE Id = {c.Seller}"));
        Assert.Equal(0, await c.W.CountAsync("SalesOrder"));
        var noAuth = await Assert.ThrowsAsync<ValidationException>(() => s.Get<SalesOfflinePushService>().PushAsync(new SalesOfflinePushRequest(SalesOfflineModes.Submit, null,
            new[] { Order(c, Guid.NewGuid(), 1, (0, 1m)) }), c.Session, default));
        Assert.True(noAuth.Errors!.ContainsKey("authMethod"));
        // la huella sin una verificación reciente de la sesión: 403 aal2_required
        var bio = await Assert.ThrowsAsync<StepUpRequiredException>(() => s.Get<SalesOfflinePushService>().PushAsync(new SalesOfflinePushRequest(SalesOfflineModes.Submit,
            new SalesOfflineAuthRequest(SalesSubmitAuth.Biometric), new[] { Order(c, Guid.NewGuid(), 1, (0, 1m)) }), c.Session, default));
        Assert.Equal(403, bio.StatusCode);
    }

    [SqlServerFact]
    public async Task The_upload_is_validated_with_the_exact_messages()
    {
        var c = await WorldAsync("L266 validación", products: 1);
        await using var s = As(c);
        var svc = s.Get<SalesOfflinePushService>();
        async Task<(string Field, string Message)> Bad(SalesOfflinePushRequest req)
        {
            var ex = await Assert.ThrowsAsync<ValidationException>(() => svc.PushAsync(req, c.Session, default));
            var e = Assert.Single(ex.Errors!);
            return (e.Key, Assert.Single(e.Value));
        }
        var one = Order(c, Guid.NewGuid(), 1, (0, 1m));
        Assert.Equal(("mode", R.ModeInvalid), await Bad(new SalesOfflinePushRequest("SEND", null, new[] { one })));
        Assert.Equal(("orders", R.OrdersCountInvalid), await Bad(new SalesOfflinePushRequest("CHECK", null, Array.Empty<SalesOfflineOrderRequest>())));
        Assert.Equal(("orders", R.OrdersCountInvalid), await Bad(new SalesOfflinePushRequest("CHECK", null, Enumerable.Range(0, 21).Select(_ => Order(c, Guid.NewGuid(), 1, (0, 1m))).ToList())));
        Assert.Equal(("orders[1].clientOrderKey", R.KeyRequired), await Bad(new SalesOfflinePushRequest("CHECK", null, new[] { one, one })));
        Assert.Equal(("orders[0].revision", R.RevisionInvalid), await Bad(new SalesOfflinePushRequest("CHECK", null, new[] { one with { Revision = 0 } })));
        Assert.Equal(("orders[0].capturedAtUtc", R.CapturedInFuture), await Bad(new SalesOfflinePushRequest("CHECK", null, new[] { one with { CapturedAtUtc = DateTime.UtcNow.AddHours(1) } })));
        Assert.Equal("Mande entre 1 y 20 pedidos por sincronización.", R.OrdersCountInvalid);
        Assert.Equal(0, await c.W.CountAsync("SalesOrder"));
    }

    [SqlServerFact]
    public async Task Companies_and_users_are_isolated()
    {
        var a = await WorldAsync("L266 compañía A", products: 1);
        var b = await WorldAsync("L266 compañía B", products: 1);
        var key = Guid.NewGuid();
        var inA = await One(a, SalesOfflineModes.Check, Order(a, key, 1, (0, 1m)));
        var inB = await One(b, SalesOfflineModes.Check, Order(b, key, 1, (0, 1m)));   // la misma clave en otra compañía es otro pedido
        Assert.Equal((O.Checked, O.Checked), (inA.Outcome, inB.Outcome));
        Assert.NotEqual(inA.Order!.PublicId, inB.Order!.PublicId);
        Assert.Equal((1, 1), (await a.W.CountAsync("SalesOrder"), await b.W.CountAsync("SalesOrder")));

        // la descarga de A no trae nada de B
        await using (var s = As(a))
        {
            var sync = s.Get<SalesOfflineSyncService>();
            Assert.Equal(new[] { a.W.ClientPublicId }, (await sync.ClientsAsync(null, null, default)).Items.Select(x => x.PublicId));
            Assert.Equal(new[] { a.W.Products[0].PublicId }, (await sync.ProductsAsync(null, null, default)).Items.Select(x => x.PublicId));
        }
        // el cliente de B en un pedido de A: no existe
        var foreign = await One(a, SalesOfflineModes.Check, Order(a, Guid.NewGuid(), 1, (0, 1m)) with { ClientPublicId = b.W.ClientPublicId });
        Assert.Equal((O.NeedsAttention, P.NotFound), (foreign.Outcome, Assert.Single(foreign.Problems).Code));

        // otra persona de la misma compañía con la clave de A: key_conflict, sin tocar la orden
        var other = await WorldAsync("", existing: a.W, user: "otra");
        var conflict = await One(other, SalesOfflineModes.Check, Order(other, key, 5, (0, 9m)));
        Assert.Equal((O.NeedsAttention, P.KeyConflict, R.KeyConflict), (conflict.Outcome, Assert.Single(conflict.Problems).Code, conflict.Problems[0].Message));
        Assert.Null(conflict.Order);
        Assert.Equal(1m, (await a.W.GetAsync(inA.Order.PublicId)).Lines.Single().QtyOrdered);
    }

    // ---------------------------------------------------------------- la prueba dorada de precios

    [SqlServerFact]
    public async Task The_downloaded_prices_are_exactly_the_catalog_prices_client_by_client()
    {
        var c = await WorldAsync("L266 dorada", products: 4);
        var w = c.W;
        var today = await TodayAsync(w);
        var from = today.AddDays(-5);
        int c2 = 0, c3 = 0, c4 = 0;
        await using (var s = w.Scope())
        {
            var db = s.Db;
            int Status(string code) => db.StatusCodes.Single(x => x.Entity == StatusDomains.ClientStatus && x.InternalCode == code).StatusCodeId;
            var chain = new ClientChain { PublicId = Guid.NewGuid(), TenantId = w.TenantId, Name = "Cadena Norte", CreatedAtUtc = DateTime.UtcNow };
            db.Set<ClientChain>().Add(chain);
            await db.SaveChangesAsync();
            Client NewClient(string code, int? chainId) => new()
            {
                PublicId = Guid.NewGuid(), TenantId = w.TenantId, Code = code, Name = "Farmacia " + code, StatusCodeId = Status(ClientStatuses.Active), IsActive = true,
                CreatedAtUtc = DateTime.UtcNow, ChainId = chainId,
            };
            var k2 = NewClient("C2", chain.ClientChainId);
            var k3 = NewClient("C3", null);
            var k4 = NewClient("C4", null);
            db.Clients.AddRange(k2, k3, k4);
            await db.SaveChangesAsync();
            (c2, c3, c4) = (k2.ClientId, k3.ClientId, k4.ClientId);
            var p = w.Products.Select(x => x.Id).ToArray();

            // un kit de oferta (dos piezas de MED-1) que solo C3 puede comprar
            var kitType = db.LookupCodes.Single(l => l.Entity == KitCodes.ProductTypeDomain && l.InternalCode == ProductTypes.Kit).LookupCodeId;
            var basic = db.Products.Single(x => x.ProductId == p[0]);
            var kit = new Product
            {
                PublicId = Guid.NewGuid(), TenantId = w.TenantId, Sku = "KIT-1", Name = "Kit de oferta", BaseUomLookupId = basic.BaseUomLookupId, TrackingTypeLookupId = basic.TrackingTypeLookupId,
                ProductTypeLookupId = kitType, IsOfferKit = true, IsActive = true, SalePrice = 18m,
            };
            db.Products.Add(kit);
            await db.SaveChangesAsync();
            db.Set<ProductKitComponent>().Add(new ProductKitComponent { TenantId = w.TenantId, KitProductId = kit.ProductId, ComponentProductId = p[0], Quantity = 2m, SortOrder = 1 });

            PriceList List(string name, bool all) { var l = new PriceList { PublicId = Guid.NewGuid(), TenantId = w.TenantId, Name = name, ValidFrom = from, IsPublished = true, AppliesToAll = all, CreatedAtUtc = DateTime.UtcNow }; db.Set<PriceList>().Add(l); return l; }
            Offer NewOffer(string name, bool all) { var o = new Offer { PublicId = Guid.NewGuid(), TenantId = w.TenantId, Name = name, ValidFrom = from, IsPublished = true, AppliesToAll = all, CreatedAtUtc = DateTime.UtcNow }; db.Set<Offer>().Add(o); return o; }
            var general = List("General", true);
            var forC1 = List("Lista Farmacia Uno", false);
            var forChain = List("Lista Cadena Norte", false);
            var offerAll = NewOffer("Oferta de diciembre", true);
            var offerC3 = NewOffer("Oferta solo C3", false);
            await db.SaveChangesAsync();
            // 2026-12-30: con la regla de paquete de cada precio (pack) y el cliente C1 en «Precio del cliente»
            void Item(PriceList l, int product, decimal price, decimal? pack = null) => db.Set<PriceListItem>().Add(new PriceListItem { TenantId = w.TenantId, PriceListId = l.PriceListId, ProductId = product, Price = price, SellByPack = pack is not null, SalePackQty = pack, CreatedAtUtc = DateTime.UtcNow });
            db.Clients.Single(x => x.ClientId == w.ClientId).PricePolicy = PricePolicyCodes.Own;
            void OItem(Offer o, int product, decimal price, decimal? pack = null, decimal? packPrice = null, bool only = false)   // 2026-12-30: con su precio por paquete
                => db.Set<OfferItem>().Add(new OfferItem { TenantId = w.TenantId, OfferId = o.OfferId, ProductId = product, Price = price, PackQty = pack, PackPrice = packPrice, PackOnly = only, CreatedAtUtc = DateTime.UtcNow });
            Item(general, p[0], 9m, 6m); Item(general, p[1], 19m, 4m);
            Item(forC1, p[0], 7m); Item(forC1, p[1], 19m, 12m); Item(forC1, p[2], 25m); Item(forC1, p[3], 38m, 3m);
            Item(forChain, p[1], 15m);
            OItem(offerAll, p[3], 35m, 2m, 60m);
            OItem(offerC3, p[2], 22m, 5m, 100m, only: true); OItem(offerC3, kit.ProductId, 15m);
            db.Set<PriceListClient>().Add(new PriceListClient { TenantId = w.TenantId, PriceListId = forC1.PriceListId, ClientId = w.ClientId, CreatedAtUtc = DateTime.UtcNow });
            db.Set<PriceListChain>().Add(new PriceListChain { TenantId = w.TenantId, PriceListId = forChain.PriceListId, ChainId = chain.ClientChainId, CreatedAtUtc = DateTime.UtcNow });
            db.Set<OfferClient>().Add(new OfferClient { TenantId = w.TenantId, OfferId = offerC3.OfferId, ClientId = k3.ClientId, CreatedAtUtc = DateTime.UtcNow });
            await db.SaveChangesAsync();
        }

        // la descarga completa (precios en páginas de 2 para cruzar el cursor entre clientes)
        List<SyncSalesClientDto> clients;
        List<SyncSalesProductDto> products;
        var prices = new List<SyncSalesPriceDto>();
        await using (var s = As(c))
        {
            var sync = s.Get<SalesOfflineSyncService>();
            clients = (await sync.ClientsAsync(null, null, default)).Items.ToList();
            products = (await sync.ProductsAsync(null, null, default)).Items.ToList();
            string? cursor = null;
            var pages = 0;
            do
            {
                var page = await sync.PricesAsync(cursor, 2, default);
                Assert.True(page.Items.Count <= 2);
                prices.AddRange(page.Items);
                cursor = page.NextCursor;
                pages++;
            } while (cursor is not null && pages < 50);
            Assert.True(pages > 1);
            var whole = await sync.PricesAsync(null, 500, default);
            Assert.Equal(whole.Items, prices);   // paginar no pierde ni repite renglones
            Assert.Null(whole.NextCursor);
        }
        Assert.Equal(4, clients.Count);
        Assert.False(products.Single(p => p.Sku == "KIT-1").SoldToAll);
        Assert.True(prices.Count > 0);

        foreach (var client in clients)
        {
            // lo que haría el teléfono: el renglón del cliente o, si no tiene, el precio general (y un kit que no se vende a todos solo con su renglón)
            var phone = new Dictionary<Guid, (decimal? Price, string Source, bool ByPack, decimal? Pack, decimal? SalePack, decimal? PackPrice, bool PackOnly)>();
            foreach (var p in products)
            {
                var row = prices.FirstOrDefault(x => x.ClientPublicId == client.PublicId && x.ProductPublicId == p.PublicId);
                if (row is not null) { if (row.Available) phone[p.PublicId] = (row.Price, row.PriceSource, row.SellByPack, row.PackQty, row.SalePackQty, row.PackPrice, row.PackOnly); }
                else if (p.SoldToAll) phone[p.PublicId] = (p.Price, p.PriceSource, p.SellByPack, p.PackQty, p.SalePackQty, p.PackPrice, p.PackOnly);
            }
            SalesCatalogDto cat;
            await using (var s = As(c)) cat = await s.Get<SalesCatalogService>().CatalogAsync(client.PublicId, default);
            var server = cat.Brands.SelectMany(b => b.Offers.Concat(b.Products)).GroupBy(i => i.ProductPublicId).ToDictionary(g => g.Key, g => (g.First().Price, g.First().PriceSource, g.First().SellByPack, g.First().PackQty, g.First().SalePackQty, g.First().PackPrice, g.First().PackOnly));
            Assert.Equal(server.OrderBy(kv => kv.Key).ToList(), phone.OrderBy(kv => kv.Key).ToList());
        }
        // los casos que arma la prueba, por si la regla cambia sin que la comparación lo note
        decimal? Price(Guid client, int product) => prices.FirstOrDefault(x => x.ClientPublicId == client && x.ProductPublicId == w.Products[product].PublicId)?.Price
                                                    ?? products.Single(p => p.PublicId == w.Products[product].PublicId).Price;
        var byCode = clients.ToDictionary(x => x.Code, x => x.PublicId);
        Assert.Equal((7m, 25m), (Price(byCode["C1"], 0), Price(byCode["C1"], 2)));   // la lista del cliente
        // P8 y P2: C1 en «Precio del cliente» paga 38 aunque haya una oferta a 35, y a él no se le anuncia
        var own = prices.Single(x => x.ClientPublicId == byCode["C1"] && x.ProductPublicId == w.Products[3].PublicId);
        Assert.Equal((38m, PriceSources.ClientList, false, 3m), (own.Price, own.PriceSource, own.IsPromotion, own.SalePackQty));
        // la regla sale de donde sale el precio: suelto en su lista aunque la general exija 6; y con el mismo precio, su renglón baja porque cambia el paquete
        Assert.False(prices.Single(x => x.ClientPublicId == byCode["C1"] && x.ProductPublicId == w.Products[0].PublicId).SellByPack);
        Assert.Equal((19m, 12m), prices.Where(x => x.ClientPublicId == byCode["C1"] && x.ProductPublicId == w.Products[1].PublicId).Select(x => (x.Price!.Value, x.SalePackQty!.Value)).Single());
        Assert.Equal((true, 6m), (products.Single(p => p.PublicId == w.Products[0].PublicId).SellByPack, products.Single(p => p.PublicId == w.Products[0].PublicId).SalePackQty));
        // el precio por paquete de la oferta que ganó: el general (suelto o por paquete) y el de C3 (solo por paquete); a C1, que paga su lista, ninguno
        Assert.Equal((2m, 60m, false), products.Single(p => p.PublicId == w.Products[3].PublicId) is var packed ? (packed.PackQty!.Value, packed.PackPrice!.Value, packed.PackOnly) : default);
        Assert.Equal((5m, 100m, true), prices.Single(x => x.ClientPublicId == byCode["C3"] && x.ProductPublicId == w.Products[2].PublicId) is var c3Row ? (c3Row.PackQty!.Value, c3Row.PackPrice!.Value, c3Row.PackOnly) : default);
        Assert.Null(own.PackPrice);
        Assert.Equal(15m, Price(byCode["C2"], 1));   // la de su cadena
        Assert.Equal(22m, Price(byCode["C3"], 2));   // la oferta solo para él
        Assert.Equal((9m, 35m), (Price(byCode["C4"], 0), Price(byCode["C4"], 3)));   // general y oferta para todos
        Assert.Contains(prices, x => x.ClientPublicId == byCode["C3"] && x.ProductPublicId == products.Single(p => p.Sku == "KIT-1").PublicId && x.Available && x.Price == 15m);
        Assert.Equal("Cadena Norte", clients.Single(x => x.Code == "C2").ChainName);
        _ = (c2, c3, c4);
    }

    /// <summary>O25 (docs/empaques-y-venta-por-paquete-diseno.md): el servidor calcula el mismo neto que el teléfono con lo que bajó; si el paquete de la oferta cambió, avisa como con un precio.</summary>
    [SqlServerFact]
    public async Task O25_the_phone_and_the_server_compute_the_same_net_and_a_pack_that_changed_is_reported()
    {
        var c = await WorldAsync("L266 precio por paquete");
        OfferDto offer;
        await using (var s = c.W.Scope())
        {
            var offers = s.Get<OfferService>();
            offer = await offers.CreateAsync(new OfferRequest("Oferta", await TodayAsync(c.W), AppliesToAll: true), default);
            offer = await offers.UpsertItemsAsync(offer.PublicId, new OfferItemsRequest(new[] { new OfferItemRequest(c.W.Products[0].PublicId, 2m, PackQty: 3m, PackPrice: 5m) }), default);
        }
        SyncSalesProductDto product;
        await using (var s = As(c)) product = (await s.Get<SalesOfflineSyncService>().ProductsAsync(null, null, default)).Items.Single(p => p.PublicId == c.W.Products[0].PublicId);
        var net = PackPriceRules.Net(7m, product.Price!.Value, PackPrice.Of(product.PackQty, product.PackPrice));   // lo que muestra el teléfono
        SalesOfflineLineRequest Line(bool knowsPack) => new(product.PublicId, 7m, null, product.Price, ExpectedPackQty: knowsPack ? product.PackQty : null, ExpectedPackPrice: knowsPack ? product.PackPrice : null);
        async Task<SalesOfflineOrderResultDto> Send(bool knowsPack) => await One(c, SalesOfflineModes.Check, Order(c, Guid.NewGuid(), 1) with { Lines = new[] { Line(knowsPack) } });

        var sent = await Send(true);
        Assert.Equal((O.Checked, 0, 12m, net), (sent.Outcome, sent.Problems.Count, (await c.W.GetAsync(sent.Order!.PublicId)).Subtotal, 12m));
        // un APK anterior no conoce el paquete: el servidor lo aplica igual y le avisa que el total bajó (no detiene)
        var old = await Send(false);
        Assert.Equal((O.Checked, P.PriceLowered), (old.Outcome, Assert.Single(old.Problems).Code));
        Assert.Equal(12m, (await c.W.GetAsync(old.Order!.PublicId)).Subtotal);
        // la oferta dejó de llevar paquete después de la descarga: el total que vio el cliente subió
        await using (var s = c.W.Scope()) await s.Get<OfferService>().SetItemPriceAsync(offer.PublicId, offer.Items[0].Id, new OfferItemPriceRequest(ClearPack: true), default);
        var raised = await Send(true);
        Assert.Equal((O.NeedsAttention, R.PriceChanged(1, 12m, 14m)), (raised.Outcome, Assert.Single(raised.Problems).Message));
    }

    /// <summary>V9 (docs/empaques-y-venta-por-paquete-diseno.md): el pedido sin conexión que sincroniza se revisa igual que el alta, con la regla del precio de ese cliente.</summary>
    [SqlServerFact]
    public async Task V9_an_offline_order_checks_the_sale_pack_of_the_resolved_price()
    {
        var c = await WorldAsync("L266 paquete");
        await using (var s = c.W.Scope())
        {
            var lists = s.Get<PriceListService>();
            var l = await lists.CreateAsync(new PriceListRequest("General", await TodayAsync(c.W), AppliesToAll: true), default);
            await lists.UpsertItemsAsync(l.PublicId, new PriceListItemsRequest(new[] { new PriceListItemRequest(c.W.Products[0].PublicId, 10m, true, 6m) }), default);
            await lists.PublishAsync(l.PublicId, default);
        }
        foreach (var mode in new[] { SalesOfflineModes.Check, SalesOfflineModes.Submit })
        {
            var bad = await One(c, mode, Order(c, Guid.NewGuid(), 1, (0, 7m)));
            Assert.Equal(O.NeedsAttention, bad.Outcome);
            Assert.Contains(bad.Problems, p => p.Message == SalesPackRules.NotMultiple("MED-1", 6m));
        }
        Assert.Equal(O.Accepted, (await One(c, SalesOfflineModes.Submit, Order(c, Guid.NewGuid(), 1, (0, 12m)))).Outcome);
    }

    // ---------------------------------------------------------------- descarga

    [SqlServerFact]
    public async Task The_download_brings_meta_portfolio_credit_payment_options_and_stock()
    {
        var c = await WorldAsync("L266 descarga", products: 2);
        await c.W.OrderAsync((0, 2m));   // una orden solicitada de 20.00: en curso
        await c.W.ExecAsync($"UPDATE dbo.Client SET CreditLimit = 1000, RequireOrderSignature = 1 WHERE ClientId = {c.W.ClientId}");
        await using var s = As(c);
        var sync = s.Get<SalesOfflineSyncService>();
        var meta = await sync.MetaAsync(default);
        Assert.Equal((72, 12, R.PortfolioAll, 1, 2, 20, 500), (meta.MaxAgeHours, meta.WarnAgeHours, meta.PortfolioMode, meta.Counts.Clients, meta.Counts.Products, meta.MaxOrdersPerPush, meta.MaxPageSize));
        Assert.Equal(SalesSubmitReauthModes.Always, meta.SubmitMode);
        Assert.True(Assert.Single(meta.Warehouses).IsMain);
        Assert.Contains(meta.PaymentMethods, m => m.Code == SalesPaymentMethods.Credit);
        Assert.False(meta.Permissions.CanPrice);

        var client = Assert.Single((await sync.ClientsAsync(null, null, default)).Items);
        Assert.Equal((1000m, 20m, 980m), (client.Credit.Limit, client.Credit.Exposure, client.Credit.Available));
        Assert.True(client.RequireOrderSignature);
        Assert.Equal(ClientStatuses.Active, client.Status);
        Assert.Equal(c.W.ConsigneePublicId, Assert.Single(client.Consignees).PublicId);
        Assert.NotEmpty(client.PaymentOptions);
        Assert.False(client.CanLoosenPayment);
        Assert.Equal(ArCodes.DecisionNone, client.Overdue.Decision);

        var stock = await sync.StockAsync(default);
        Assert.Equal(2, stock.Products.Count);
        Assert.Equal(48m, stock.Products.Single(p => p.ProductPublicId == c.W.Products[0].PublicId).Stock.Single().Available);

        // con ruta: TAMBIÉN todos los clientes activos (Luis, 2026-12-11: un vendedor puede venderle a cualquiera; sin tope)
        await c.W.ExecAsync($"""
            INSERT dbo.SalesRoute (TenantId, Name, IsActive) VALUES ({c.W.TenantId}, N'Ruta 1', 1);
            DECLARE @route INT = SCOPE_IDENTITY();
            INSERT dbo.SalesRouteAssignment (TenantId, SalesRouteId, UserId, IsPrimary, ValidFrom, IsActive) VALUES ({c.W.TenantId}, @route, {c.Seller}, 1, '2026-01-01', 1);
            INSERT dbo.Client (PublicId, TenantId, Code, Name, StatusCodeId, IsActive, CreatedAtUtc, SalesRouteId)
            SELECT NEWID(), {c.W.TenantId}, N'C9', N'De la ruta', StatusCodeId, 1, SYSUTCDATETIME(), @route FROM dbo.Client WHERE ClientId = {c.W.ClientId};
            """);
        await using var s2 = As(c);
        var routed = await s2.Get<SalesOfflineSyncService>().ClientsAsync(null, null, default);
        Assert.Equal(2, routed.Items.Count);
        Assert.Contains("C9", routed.Items.Select(x => x.Code));
        var meta2 = await s2.Get<SalesOfflineSyncService>().MetaAsync(default);
        Assert.Equal(R.PortfolioAll, meta2.PortfolioMode);
        Assert.False(meta2.Counts.ClientsCapped);
        await Assert.ThrowsAsync<ValidationException>(() => s2.Get<SalesOfflineSyncService>().ClientsAsync("no-es-un-cursor", null, default));
        await Assert.ThrowsAsync<ValidationException>(() => s2.Get<SalesOfflineSyncService>().ProductsAsync(null, 501, default));
    }

    private static async Task<DateOnly> TodayAsync(RealWorld w)
    {
        await using var s = w.Scope();
        return s.Get<ITenantClock>().Today;
    }

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>
    /// Lote 271 (pedido de Luis) — el pedido sin conexión de un vendedor SIN «Cambiar términos de pago» con una forma de pago distinta de la del cliente (aunque sea más
    /// estricta) no entra: motivo payment_not_allowed con la explicación; con la misma del cliente, sí.
    /// </summary>
    [SqlServerFact]
    public async Task Lote271_an_offline_order_with_a_payment_different_from_the_client_is_not_allowed_without_the_permission()
    {
        var c = await WorldAsync("L271 forma de pago sin conexión", products: 1);
        await c.W.ExecAsync($"UPDATE dbo.Client SET PaymentTermLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PaymentTerm' AND InternalCode = N'NET30') WHERE ClientId = {c.W.ClientId}");
        var stricter = await One(c, SalesOfflineModes.Check, Order(c, Guid.NewGuid(), 1, (0, 1m)) with { PaymentMethod = SalesPaymentMethods.CodCash });
        Assert.Equal(SalesOfflineOutcomes.NeedsAttention, stricter.Outcome);
        var problem = Assert.Single(stricter.Problems, p => p.Code == SalesOfflineProblemCodes.PaymentNotAllowed);
        Assert.Contains("es distinta de la del cliente", problem.Message);
        var same = await One(c, SalesOfflineModes.Check, Order(c, Guid.NewGuid(), 1, (0, 1m)) with { PaymentMethod = SalesPaymentMethods.Credit, PaymentTerm = "NET30" });
        Assert.DoesNotContain(same.Problems, p => p.Code == SalesOfflineProblemCodes.PaymentNotAllowed);
        Assert.NotEqual(SalesOfflineOutcomes.NeedsAttention, same.Outcome);
    }
}
