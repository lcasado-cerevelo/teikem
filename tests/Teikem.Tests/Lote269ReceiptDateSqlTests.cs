using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Accounting;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Teikem.Infrastructure.Wms;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 269 — fecha del documento en el recibo y en la orden de compra contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>;
/// se omite sin TEIKEM_TEST_SQLSERVER): (a) la sección corre dos veces sin cambiar nada, respalda ConfirmedAtUtc, deja el CHECK y propaga el permiso a los roles ya
/// clonados con warehouse.manage y a TenantAdmin; (b) un recibo contra orden de compra con fecha de ayer deja ReceivedAtUtc = ayer 23:59:59 de la compañía, ConfirmedAtUtc
/// = ahora, el movimiento con EffectiveAtUtc = ayer, la capa con su costo, FirstReceivedAtUtc = ayer en un saldo nuevo y sin bajar en uno con existencia, (c) la
/// contabilización de compras de ayer lo trae, (d) el Kárdex de ayer también y (h) la conciliación da 0; (e) una corrida CMP viva que cubre el día → 422 al crear y al
/// confirmar, cancelada pasa, otra compañía no se entera; (f) futura 400, más de 365 días 400, más del límite 422 sin el permiso y bien con él; (g) las partes del aparato:
/// repetir la misma ClientKey no suma dos veces y la fecha queda fija desde la primera tanda. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote269ReceiptDateSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "(Lote 269) — Fecha del documento en recibo y orden de compra";
    private static readonly TimeZoneInfo Pr = LocalDay.DefaultZone;
    private static DateOnly Today => LocalDay.Today(DateTime.UtcNow, Pr);
    private static DateOnly Yesterday => Today.AddDays(-1);
    private static DateTime EndOf(DateOnly d) => LocalDay.StartOfDayUtc(d.AddDays(1), Pr).AddSeconds(-1);

    private sealed record World(RealWorld W, int ProductId, Guid ProductPublicId, int SupplierId, int Bin2, int StagingBin);

    /// <summary>Compañía con todos los módulos, un producto propio sin existencia (costo 2), un proveedor, otra posición de picking y una zona de recepción (STAGING).</summary>
    private async Task<World> WorldAsync(string name)
    {
        var w = await fx.NewWorldAsync(name, products: 0);
        await w.ExecAsync($"""
            INSERT dbo.TenantModule (TenantId, ModuleKey, IsEnabled)
            SELECT {w.TenantId}, d.ModuleKey, 1 FROM dbo.ModuleDefinition d
            WHERE NOT EXISTS (SELECT 1 FROM dbo.TenantModule m WHERE m.TenantId = {w.TenantId} AND m.ModuleKey = d.ModuleKey);
            """);
        await using var s = w.Scope();
        var db = s.Db;
        int Lookup(string domain, string code) => db.LookupCodes.AsNoTracking().Single(l => l.Entity == domain && l.InternalCode == code).LookupCodeId;
        var p = new Product
        {
            PublicId = Guid.NewGuid(), TenantId = w.TenantId, Sku = "DOC-1", Name = "Producto con fecha", BaseUomLookupId = Lookup(LookupDomains.UnitOfMeasure, "UN"),
            TrackingTypeLookupId = Lookup(LookupDomains.TrackingType, TrackingTypes.None), IsActive = true, PurchaseCost = 2m, SalePrice = 5m,
        };
        db.Products.Add(p);
        var supplier = new Supplier { TenantId = w.TenantId, Name = "Proveedor 269", IsActive = true };
        db.Set<Supplier>().Add(supplier);
        var pickZone = await db.WarehouseBins.AsNoTracking().Where(b => b.WarehouseBinId == w.BinId).Select(b => b.WarehouseZoneId).SingleAsync();
        var staging = new WarehouseZone { WarehouseId = w.WarehouseId, Code = "RZ", Name = "Recepción", ZoneTypeLookupId = Lookup(LookupDomains.ZoneType, ZoneTypes.Staging), IsActive = true };
        db.WarehouseZones.Add(staging);
        await db.SaveChangesAsync();
        var bin2 = new WarehouseBin { WarehouseZoneId = pickZone, WarehouseId = w.WarehouseId, Code = "P-02", IsActive = true };
        var rec = new WarehouseBin { WarehouseZoneId = staging.WarehouseZoneId, WarehouseId = w.WarehouseId, Code = "R-01", IsActive = true };
        db.WarehouseBins.AddRange(bin2, rec);
        await db.SaveChangesAsync();
        return new World(w, p.ProductId, p.PublicId, supplier.SupplierId, bin2.WarehouseBinId, rec.WarehouseBinId);
    }

    /// <summary>Orden de compra enviada de <paramref name="qty"/> a costo 2.</summary>
    private static async Task<PurchaseOrderDto> SentOrderAsync(World x, decimal qty, DateOnly? orderDate = null)
    {
        await using var s = x.W.Scope();
        var orders = s.Get<PurchaseOrderService>();
        var po = await orders.CreateAsync(new PurchaseOrderCreateRequest(x.SupplierId, x.W.WarehousePublicId, orderDate,
            Lines: new[] { new PurchaseOrderLineRequest(x.ProductPublicId, qty, 2m) }), default);
        return await orders.SendAsync(po.PublicId, null, default);
    }

    /// <summary>Recibo a ciegas directo a una posición, confirmado o abierto.</summary>
    private static async Task<ReceiptDetailDto> BlindAsync(World x, int bin, decimal qty, DateOnly? date, bool confirm = true, int? userId = null, bool platformAdmin = true)
    {
        await using var s = x.W.Scope(userId, platformAdmin);
        return await s.Get<ReceiptService>().CreateAsync(new ReceiptCreateRequest(x.W.WarehousePublicId, ReceiptTypes.Blind,
            Lines: new[] { new ReceiptLineRequest(x.ProductPublicId, qty, TargetBinId: bin) }, Confirm: confirm, ReceivingMode: ReceivingModes.Direct, ReceivedDate: date), default);
    }

    /// <summary>Una persona de la compañía (membresía ACTIVE) con un rol de esos permisos.</summary>
    private static async Task<int> UserWithAsync(RealWorld w, string name, params string[] perms)
    {
        var user = await w.AddUserAsync(name);
        var codes = string.Join(", ", perms.Select(p => $"N'{p}'"));
        await w.ExecAsync($"""
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {user}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            DECLARE @role INT;
            INSERT dbo.Role (TenantId, Name, IsActive, IsSystem) VALUES ({w.TenantId}, N'Rol {name}', 1, 0);
            SET @role = SCOPE_IDENTITY();
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @role, PermissionId FROM dbo.Permission WHERE Code IN ({codes});
            INSERT dbo.UserRole (UserId, RoleId, TenantId) VALUES ({user}, @role, {w.TenantId});
            """);
        return user;
    }

    private static async Task<int> ReceiptIdAsync(RealWorld w, Guid publicId) => await w.ScalarAsync<int>($"SELECT ReceiptHeaderId FROM dbo.ReceiptHeader WHERE PublicId = '{publicId}'");

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 269 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    // ---------------------------------------------------------------- (a) la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_backfills_the_confirmation_and_propagates_the_permission_to_cloned_roles_with_warehouse_manage()
    {
        var x = await WorldAsync("L269 sección");
        var w = x.W;
        var done = await BlindAsync(x, w.BinId, 1m, null);
        var receiptId = await ReceiptIdAsync(w, done.Header.PublicId);
        await w.ExecAsync($"""
            UPDATE dbo.ReceiptHeader SET ConfirmedAtUtc = NULL WHERE ReceiptHeaderId = {receiptId};   -- un recibo confirmado «de antes del lote»
            INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                ({w.TenantId}, N'TenantAdmin', 0, 1), ({w.TenantId}, N'WarehouseOperator', 0, 1), ({w.TenantId}, N'Bodega baja', 0, 0), ({w.TenantId}, N'Recibe nada mas', 0, 1);
            INSERT dbo.RolePermission (RoleId, PermissionId)
            SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN dbo.Permission p ON p.Code = N'warehouse.manage'
            WHERE r.TenantId = {w.TenantId} AND r.Name IN (N'WarehouseOperator', N'Bodega baja');
            INSERT dbo.RolePermission (RoleId, PermissionId)
            SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN dbo.Permission p ON p.Code = N'warehouse.receive' WHERE r.TenantId = {w.TenantId} AND r.Name = N'Recibe nada mas';
            DELETE rp FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId JOIN dbo.Role r ON r.RoleId = rp.RoleId
            WHERE p.Code = 'warehouse.receive_backdate' AND r.TenantId = {w.TenantId};
            DELETE dbo.AppliedMigration WHERE Code = 'L269_RECEIVE_BACKDATE_PERM';
            """);
        const string shape = """
            SELECT (SELECT COUNT(*) FROM dbo.Permission) * 1000000
                 + (SELECT COUNT(*) FROM sys.columns WHERE object_id IN (OBJECT_ID('dbo.ReceiptHeader'), OBJECT_ID('dbo.InventoryTransaction'), OBJECT_ID('dbo.Tenant'))) * 1000
                 + (SELECT COUNT(*) FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.InventoryTransaction'))
            """;
        var before = await w.ScalarAsync<long>(shape);
        var afterFirst = 0;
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
                var count = await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId WHERE p.Code = 'warehouse.receive_backdate'");
                if (run == 1) afterFirst = count;
                else Assert.Equal(afterFirst, count);
            }
        }
        Assert.Equal(before, await w.ScalarAsync<long>(shape));   // la segunda corrida (y la primera: la base ya traía la sección) no agrega nada
        Assert.Equal("WAREHOUSE", await w.ScalarAsync<string>("SELECT l.InternalCode FROM dbo.Permission p JOIN dbo.LookupCode l ON l.LookupCodeId = p.CategoryLookupId WHERE p.Code = 'warehouse.receive_backdate'"));
        var roles = new List<string>();
        await using (var c = new SqlConnection(w.ConnectionString))
        {
            await c.OpenAsync();
            await using var cmd = c.CreateCommand();
            cmd.CommandText = $"""
                SELECT r.Name FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
                WHERE p.Code = 'warehouse.receive_backdate' AND r.TenantId = {w.TenantId} ORDER BY r.Name
                """;
            await using var rd = await cmd.ExecuteReaderAsync();
            while (await rd.ReadAsync()) roles.Add(rd.GetString(0));
        }
        Assert.Equal(new[] { "TenantAdmin", "WarehouseOperator" }, roles);   // el rol dado de baja no; el que solo recibe no (el límite sigue valiendo para él)
        // el respaldo del momento real, las columnas, el índice filtrado y el ajuste de la compañía (DEFAULT 7, CHECK 0..365)
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ReceiptHeader WHERE ReceiptHeaderId = {receiptId} AND ConfirmedAtUtc = ReceivedAtUtc"));
        Assert.Equal("date", await w.ScalarAsync<string>("SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'ReceiptHeader' AND COLUMN_NAME = 'ReceivedDate'"));
        Assert.Equal("([EffectiveAtUtc] IS NOT NULL)", await w.ScalarAsync<string>("SELECT filter_definition FROM sys.indexes WHERE name = 'IX_InvTxn_Effective'"));
        Assert.Equal(7, await w.ScalarAsync<int>($"SELECT ReceiptBackdateDays FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));
        await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Tenant SET ReceiptBackdateDays = 366 WHERE TenantId = {w.TenantId}"));
        await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Tenant SET ReceiptBackdateDays = -1 WHERE TenantId = {w.TenantId}"));
    }

    // ---------------------------------------------------------------- (b) (c) (d) (h) recibo con fecha de ayer contra orden de compra

    [SqlServerFact]
    public async Task A_purchase_order_receipt_dated_yesterday_posts_with_that_effective_date_feeds_accounting_and_kardex_and_reconciles()
    {
        var x = await WorldAsync("L269 ayer");
        var w = x.W;
        var po = await SentOrderAsync(x, 5m, Yesterday);
        Assert.Equal(Yesterday, po.OrderDate);

        // un recibo de HOY primero (en la posición P-01), y luego el de ayer contra la orden en una posición nueva (P-02) y otro de ayer en P-01
        var todayReceipt = await BlindAsync(x, w.BinId, 2m, null);
        var firstAtP1 = await w.ScalarAsync<DateTime>($"SELECT FirstReceivedAtUtc FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ProductId} AND WarehouseBinId = {w.BinId}");
        ReceiptDetailDto backdated;
        await using (var s = w.Scope())
            backdated = await s.Get<ReceiptService>().CreateAsync(new ReceiptCreateRequest(w.WarehousePublicId, PurchaseOrderPublicId: po.PublicId,
                Lines: new[] { new ReceiptLineRequest(x.ProductPublicId, 5m, TargetBinId: x.Bin2) }, Confirm: true, ReceivingMode: ReceivingModes.Direct,
                ReceivedDate: Yesterday), default);
        var intoP1 = await BlindAsync(x, w.BinId, 1m, Yesterday);

        var instant = EndOf(Yesterday);
        var h = backdated.Header;
        Assert.Equal(instant, DateTime.SpecifyKind(h.ReceivedAtUtc!.Value, DateTimeKind.Utc));
        Assert.True(Math.Abs((DateTime.UtcNow - h.ConfirmedAtUtc!.Value).TotalMinutes) < 5);
        Assert.Equal((Yesterday, true), (h.ReceivedDate, h.IsBackdated));
        Assert.False(todayReceipt.Header.IsBackdated);
        Assert.Equal(Today, todayReceipt.Header.ReceivedDate);
        var id = await ReceiptIdAsync(w, h.PublicId);
        // el movimiento: fecha efectiva ayer, registrado hoy
        Assert.Equal(instant, await w.ScalarAsync<DateTime>($"SELECT EffectiveAtUtc FROM dbo.InventoryTransaction WHERE TenantId = {w.TenantId} AND ToBinId = {x.Bin2} AND RefId = {id}"));
        Assert.True(Math.Abs((DateTime.UtcNow - await w.ScalarAsync<DateTime>($"SELECT CreatedAtUtc FROM dbo.InventoryTransaction WHERE TenantId = {w.TenantId} AND ToBinId = {x.Bin2} AND RefId = {id}")).TotalMinutes) < 5);
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.InventoryTransaction WHERE RefId = {await ReceiptIdAsync(w, todayReceipt.Header.PublicId)} AND EffectiveAtUtc IS NOT NULL AND TenantId = {w.TenantId}"));
        // FIFO: el saldo nuevo nace con la fecha de ayer; el que ya tenía existencia no la baja
        Assert.Equal(instant, await w.ScalarAsync<DateTime>($"SELECT FirstReceivedAtUtc FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ProductId} AND WarehouseBinId = {x.Bin2}"));
        Assert.Equal(firstAtP1, await w.ScalarAsync<DateTime>($"SELECT FirstReceivedAtUtc FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ProductId} AND WarehouseBinId = {w.BinId}"));
        // la capa: costo de la orden congelado y ordenada antes que la del recibo confirmado hoy más temprano
        Assert.Equal((2m, "PO"), (backdated.Lines.Single().UnitCost!.Value, backdated.Lines.Single().CostSource!));
        Assert.True(h.ReceivedAtUtc < todayReceipt.Header.ReceivedAtUtc);
        // el historial dice la fecha y el día del registro
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.EntityStatusHistory WHERE EntityId = {id} AND Comment = N'{ReceiptDateRules.ConfirmNote(Yesterday, Today)}'"));

        // (c) la contabilización de compras de ayer trae las dos líneas de ayer con DocDate = ayer; la de hoy no
        await using (var s = w.Scope())
        {
            var acct = s.Get<AccountingRunService>();
            var yesterdayRun = await acct.PreviewAsync(AccountingCodes.KindPurchases, new AccountingRunRequest(null, Yesterday, Yesterday), default);
            Assert.Equal(new[] { h.Number, intoP1.Header.Number }.OrderBy(n => n), yesterdayRun.Lines.Select(l => l.DocumentNumber).OrderBy(n => n));
            Assert.All(yesterdayRun.Lines, l => Assert.Equal(Yesterday, l.DocDate));
            var todayRun = await acct.PreviewAsync(AccountingCodes.KindPurchases, new AccountingRunRequest(null, Today, Today), default);
            Assert.Equal(new[] { todayReceipt.Header.Number }, todayRun.Lines.Select(l => l.DocumentNumber));
        }
        // (d) el Kárdex del día de ayer lo trae, con «Registrado» = hoy
        await using (var s = w.Scope())
        {
            var k = await s.Get<InventoryReadService>().KardexAsync(new KardexQuery(Yesterday, Yesterday, ProductPublicIds: new[] { x.ProductPublicId }), InventoryScope.Any, default);
            Assert.Equal(2, k.Total);
            Assert.All(k.Items, r => Assert.Equal(instant, DateTime.SpecifyKind(r.EffectiveAtUtc!.Value, DateTimeKind.Utc)));
            Assert.All(k.Items, r => Assert.NotEqual(r.EffectiveAtUtc, r.CreatedAtUtc));
            var todayK = await s.Get<InventoryReadService>().KardexAsync(new KardexQuery(Today, Today, ProductPublicIds: new[] { x.ProductPublicId }), InventoryScope.Any, default);
            Assert.Equal(1, todayK.Total);
            // (h) la conciliación sigue en 0
            var rec = await s.Get<InventoryReconciler>().ComputeAsync(new[] { x.ProductId }, default);
            Assert.Empty(rec.Mismatches);
        }

        // la orden de compra: su fecha se edita en DRAFT, futura 400, marcada «en QuickBooks» 409
        await using (var s = w.Scope())
        {
            var orders = s.Get<PurchaseOrderService>();
            var draft = await orders.CreateAsync(new PurchaseOrderCreateRequest(x.SupplierId, w.WarehousePublicId, Lines: new[] { new PurchaseOrderLineRequest(x.ProductPublicId, 1m, 2m) }), default);
            Assert.Equal(Today.AddDays(-4), (await orders.UpdateAsync(draft.PublicId, new PurchaseOrderPatchRequest(OrderDate: Today.AddDays(-4)), default)).OrderDate);
            var future = await Assert.ThrowsAsync<ValidationException>(() => orders.UpdateAsync(draft.PublicId, new PurchaseOrderPatchRequest(OrderDate: Today.AddDays(1)), default));
            Assert.Equal(new[] { PurchaseOrderRules.OrderDateInFuture }, future.Errors!["orderDate"]);
            await w.ExecAsync($"UPDATE dbo.PurchaseOrder SET QuickBooksAt = SYSUTCDATETIME() WHERE PublicId = '{draft.PublicId}'");
            var qb = await Assert.ThrowsAsync<ConflictException>(() => orders.UpdateAsync(draft.PublicId, new PurchaseOrderPatchRequest(OrderDate: Today.AddDays(-5)), default));
            Assert.Equal(PurchaseOrderRules.OrderDateInQuickBooks(draft.Number), qb.Message);
        }
    }

    // ---------------------------------------------------------------- (e) contabilización de compras viva y aislamiento

    [SqlServerFact]
    public async Task A_live_purchase_accounting_run_blocks_the_date_on_create_and_on_confirm_and_a_cancelled_one_does_not()
    {
        var x = await WorldAsync("L269 corrida");
        var w = x.W;
        var other = await WorldAsync("L269 otra compañía");
        await BlindAsync(x, w.BinId, 3m, Yesterday);
        var open = await BlindAsync(x, w.BinId, 1m, Yesterday, confirm: false);   // abierto con la fecha de ayer (todavía no hay corrida)

        AccountingRunDto run;
        await using (var s = w.Scope())
        {
            var acct = s.Get<AccountingRunService>();
            run = await acct.GenerateAsync(AccountingCodes.KindPurchases, new AccountingRunRequest(null, Yesterday, Yesterday), default);
            run = await acct.AcceptAsync(AccountingCodes.KindPurchases, run.PublicId, default);
        }
        var expected = ReceiptDateRules.InClosedRun(Yesterday, run.Number, Yesterday, Yesterday, AccountingRunStatuses.Accepted);
        Assert.Equal($"La fecha {Yesterday:yyyy-MM-dd} cae en la contabilización de compras {run.Number} ({Yesterday:yyyy-MM-dd} a {Yesterday:yyyy-MM-dd}), que está aceptada. Use una fecha posterior o cancele esa corrida.", expected);

        var onCreate = await Assert.ThrowsAsync<StatusRuleException>(() => BlindAsync(x, w.BinId, 1m, Yesterday));
        Assert.Equal(expected, onCreate.Message);
        Assert.Equal(422, onCreate.StatusCode);
        // el recibo que ya estaba abierto con esa fecha: se vuelve a revisar al confirmar, dentro de la transacción
        await using (var s = w.Scope())
        {
            var onConfirm = await Assert.ThrowsAsync<StatusRuleException>(() => s.Get<ReceiptService>().ConfirmAsync(open.Header.PublicId, null, default));
            Assert.Equal(expected, onConfirm.Message);
        }
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ReceiptHeader WHERE PublicId = '{open.Header.PublicId}' AND ReceivedAtUtc IS NULL"));
        // hoy sigue como siempre (no se revisa) y otra compañía no se entera de la corrida
        await BlindAsync(x, w.BinId, 1m, Today);
        Assert.True((await BlindAsync(other, other.W.BinId, 1m, Yesterday)).Header.IsBackdated);

        await using (var s = w.Scope())
            await s.Get<AccountingRunService>().CancelAsync(AccountingCodes.KindPurchases, run.PublicId, "prueba", default);
        Assert.True((await BlindAsync(x, w.BinId, 1m, Yesterday)).Header.IsBackdated);
        await using (var s = w.Scope())
            Assert.Equal(Yesterday, (await s.Get<ReceiptService>().ConfirmAsync(open.Header.PublicId, null, default)).Header.ReceivedDate);
    }

    // ---------------------------------------------------------------- (f) futura, tope duro y límite con y sin permiso

    [SqlServerFact]
    public async Task Future_and_too_old_are_400_and_beyond_the_limit_is_422_without_the_permission()
    {
        var x = await WorldAsync("L269 límite");
        var w = x.W;
        var clerk = await UserWithAsync(w, "almacenista", PermissionCatalog.WarehouseReceive);
        var boss = await UserWithAsync(w, "jefe", PermissionCatalog.WarehouseReceive, PermissionCatalog.WarehouseReceiveBackdate);

        var future = await Assert.ThrowsAsync<ValidationException>(() => BlindAsync(x, w.BinId, 1m, Today.AddDays(1), confirm: false));
        Assert.Equal(new[] { $"La fecha de recepción no puede ser posterior a hoy ({Today:yyyy-MM-dd})." }, future.Errors!["receivedDate"]);
        var old = await Assert.ThrowsAsync<ValidationException>(() => BlindAsync(x, w.BinId, 1m, Today.AddDays(-366), confirm: false));
        Assert.Equal(new[] { ReceiptDateRules.TooOld }, old.Errors!["receivedDate"]);

        var limit = await Assert.ThrowsAsync<StatusRuleException>(() => BlindAsync(x, w.BinId, 1m, Today.AddDays(-8), confirm: false, userId: clerk, platformAdmin: false));
        Assert.Equal(ReceiptDateRules.BeyondLimit(7, Today.AddDays(-7)), limit.Message);
        Assert.Equal(422, limit.StatusCode);
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SecurityEvent WHERE UserId = {clerk}"));   // sin PERMISSION_DENIED escrito
        Assert.Equal(Today.AddDays(-7), (await BlindAsync(x, w.BinId, 1m, Today.AddDays(-7), confirm: false, userId: clerk, platformAdmin: false)).Header.ReceivedDate);
        Assert.Equal(Today.AddDays(-8), (await BlindAsync(x, w.BinId, 1m, Today.AddDays(-8), userId: boss, platformAdmin: false)).Header.ReceivedDate);

        // el ajuste de la compañía: 0..365 (400 fuera) y 0 = solo hoy
        await using (var s = w.Scope())
        {
            var tenants = s.Get<TenantService>();
            var bad = await Assert.ThrowsAsync<ValidationException>(() => tenants.UpdateSettingsAsync(Settings(366), default));
            Assert.Equal(new[] { ReceiptDateRules.BackdateDaysInvalid }, bad.Errors!["receiptBackdateDays"]);
            Assert.Equal(0, (await tenants.UpdateSettingsAsync(Settings(0), default)).ReceiptBackdateDays);
        }
        var onlyToday = await Assert.ThrowsAsync<StatusRuleException>(() => BlindAsync(x, w.BinId, 1m, Yesterday, confirm: false, userId: clerk, platformAdmin: false));
        Assert.Equal(ReceiptDateRules.BeyondLimit(0, Today), onlyToday.Message);
        // el PATCH del encabezado sigue las mismas reglas y «quitar la fecha» vuelve a «el día en que se confirme»
        var open = await BlindAsync(x, w.BinId, 1m, null, confirm: false, userId: clerk, platformAdmin: false);
        await using (var s = w.Scope(clerk, platformAdmin: false))
        {
            var receipts = s.Get<ReceiptService>();
            await Assert.ThrowsAsync<StatusRuleException>(() => receipts.UpdateHeaderAsync(open.Header.PublicId, new ReceiptHeaderUpdateRequest(ReceivedDate: Yesterday), default));
            Assert.Equal(Today, (await receipts.UpdateHeaderAsync(open.Header.PublicId, new ReceiptHeaderUpdateRequest(ReceivedDate: Today), default)).Header.ReceivedDate);
            Assert.Null((await receipts.UpdateHeaderAsync(open.Header.PublicId, new ReceiptHeaderUpdateRequest(ClearReceivedDate: true), default)).Header.ReceivedDate);
        }
    }

    private static TenantSettingsUpdateRequest Settings(int days)
        => new(null, null, null, null, null, null, null, null, null, null, null) { ReceiptBackdateDays = days };

    // ---------------------------------------------------------------- (g) partes del aparato: idempotentes y con la fecha fija desde la primera tanda

    [SqlServerFact]
    public async Task Device_parts_are_idempotent_and_the_date_is_fixed_by_the_first_batch()
    {
        var x = await WorldAsync("L269 partes");
        var w = x.W;
        var po = await SentOrderAsync(x, 10m);
        var key = Guid.NewGuid();
        var captured = DateTime.UtcNow.AddDays(-1);
        ReceiptPartRequest Part(Guid k, decimal qty, DateOnly date) => new(w.WarehousePublicId, PurchaseOrderPublicId: po.PublicId,
            Lines: new[] { new ReceiptLineRequest(x.ProductPublicId, qty) }, ClientKey: k, ReceivedDate: date, CapturedAtUtc: captured);

        ReceiptDetailDto first;
        await using (var s = w.Scope())
            first = await s.Get<ReceiptService>().ReceivePartAsync(Part(key, 4m, Yesterday), default);
        await using (var s = w.Scope())
            await s.Get<ReceiptService>().ReceivePartAsync(Part(key, 4m, Yesterday), default);   // reintento de la cola: no suma otra vez
        var id = await ReceiptIdAsync(w, first.Header.PublicId);
        Assert.Equal(4m, await w.ScalarAsync<decimal>($"SELECT SUM(Quantity) FROM dbo.InventoryTransaction WHERE TenantId = {w.TenantId} AND RefId = {id} AND ProductId = {x.ProductId}"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.ReceiptBatch WHERE ReceiptHeaderId = {id}"));
        Assert.Equal(Yesterday, first.Header.ReceivedDate);
        Assert.True(first.Header.IsOpen);

        // la segunda parte llega con la fecha de hoy: la del recibo (la de la primera tanda) manda
        await using (var s = w.Scope())
            await s.Get<ReceiptService>().ReceivePartAsync(Part(Guid.NewGuid(), 3m, Today), default);
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.InventoryTransaction WHERE TenantId = {w.TenantId} AND RefId = {id} AND (EffectiveAtUtc IS NULL OR EffectiveAtUtc <> '{EndOf(Yesterday):yyyy-MM-ddTHH:mm:ss}')"));
        // desde la web, cambiar la fecha con tandas confirmadas → 422
        await using (var s = w.Scope())
        {
            var batches = await Assert.ThrowsAsync<StatusRuleException>(() => s.Get<ReceiptService>().UpdateHeaderAsync(first.Header.PublicId, new ReceiptHeaderUpdateRequest(ReceivedDate: Today), default));
            Assert.Equal(ReceiptDateRules.BatchesFixed, batches.Message);
        }
        // el cierre desde el aparato conserva la fecha
        ReceiptDetailDto closed;
        await using (var s = w.Scope())
            closed = await s.Get<ReceiptService>().CreateAsync(new ReceiptCreateRequest(w.WarehousePublicId, PurchaseOrderPublicId: po.PublicId,
                Lines: new[] { new ReceiptLineRequest(x.ProductPublicId, 3m) }, Confirm: true, ReceivedDate: Today, CapturedAtUtc: DateTime.UtcNow), default);
        Assert.Equal(Yesterday, closed.Header.ReceivedDate);
        Assert.Equal(EndOf(Yesterday), DateTime.SpecifyKind(closed.Header.ReceivedAtUtc!.Value, DateTimeKind.Utc));
        Assert.Equal(10m, await w.ScalarAsync<decimal>($"SELECT SUM(QtyOnHand) FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ProductId}"));
        await using (var s = w.Scope())
            Assert.Empty((await s.Get<InventoryReconciler>().ComputeAsync(new[] { x.ProductId }, default)).Mismatches);
    }
}
