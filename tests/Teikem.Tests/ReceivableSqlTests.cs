using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Billing;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Teikem.Tests.Fixtures;
using Xunit;
using F = Teikem.Tests.Fixtures.QuickBooksOpenInvoicesFixture;
using R = Teikem.Domain.Sales.ReceivableRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 257 — cuentas por cobrar y morosidad contra SQL Server REAL armado con los tres scripts de producción y el DI real (<see cref="RealOrdersFixture"/>; se omite sin
/// TEIKEM_TEST_SQLSERVER). Con el reporte «Facturas abiertas» SINTÉTICO (<see cref="QuickBooksOpenInvoicesFixture"/>, nombres inventados): la sección del lote (otra
/// corrida no cambia nada y propaga los dos permisos a los roles clonados), la simulación (no escribe) y la confirmación (clasificación conciliada / externa / sin
/// emparejar / por confirmar / créditos / conflictos / diferencias de vencimiento), por confirmar no se cobra solo, el cambio grande, la huella repetida y el reemplazo de
/// la foto, la fuga entre compañías, el enlace a mano, el informe (por cliente, ruta, cadena y representante, con antigüedad y la lista completa para exportar), el
/// resumen del cliente, el bloqueo de la orden de venta (OFF / WARN / BLOCK, excepción por cliente, gracia de términos inmediatos, mínimo, reporte viejo, con y sin
/// autorización) y el vencimiento de las facturas por el término del cliente.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class ReceivableSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 257: Cuentas por cobrar y morosidad";

    // ---------------------------------------------------------------- ayudantes

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 257 en logistica-db-update.sql.");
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

    private static async Task<int> ClientAsync(RealWorld w, string code, string name)
    {
        await using var s = w.Scope();
        var status = await s.Db.StatusCodes.AsNoTracking().Where(x => x.Entity == StatusDomains.ClientStatus && x.InternalCode == ClientStatuses.Active)
            .Select(x => x.StatusCodeId).SingleAsync();
        var c = new Client { PublicId = Guid.NewGuid(), TenantId = w.TenantId, Code = code, Name = name, StatusCodeId = status, IsActive = true, CreatedAtUtc = DateTime.UtcNow };
        s.Db.Clients.Add(c);
        await s.Db.SaveChangesAsync();
        return c.ClientId;
    }

    private static async Task<int> InvoiceAsync(RealWorld w, int clientId, string number, string status, decimal total, DateOnly issue, DateOnly due, DateTime? qbAt)
    {
        await using var s = w.Scope();
        var inv = new Invoice
        {
            PublicId = Guid.NewGuid(), TenantId = w.TenantId, ClientId = clientId, InvoiceNumber = number,
            StatusCodeId = await s.Db.StatusCodes.AsNoTracking().Where(x => x.Entity == BillingCodes.InvoiceStatusDomain && x.InternalCode == status).Select(x => x.StatusCodeId).SingleAsync(),
            IssueDate = issue, DueDate = due, CurrencyLookupId = await s.Db.LookupCodes.AsNoTracking().Where(l => l.Entity == LookupDomains.Currency && l.InternalCode == "USD").Select(l => l.LookupCodeId).SingleAsync(),
            Subtotal = total, TaxAmount = 0m, IsActive = true, QuickBooksAt = qbAt,
        };
        s.Db.Set<Invoice>().Add(inv);
        await s.Db.SaveChangesAsync();
        if (status == InvoiceStatuses.Paid)
        {
            s.Db.Set<Payment>().Add(new Payment
            {
                TenantId = w.TenantId, InvoiceId = inv.InvoiceId, Amount = total, PaidAtUtc = DateTime.UtcNow.AddDays(-2), RecordedBy = w.UserId,
                PaymentMethodLookupId = await s.Db.LookupCodes.AsNoTracking().Where(l => l.Entity == BillingCodes.PaymentMethodDomain && l.InternalCode == "CASH").Select(l => l.LookupCodeId).SingleAsync(),
            });
            await s.Db.SaveChangesAsync();
        }
        return inv.InvoiceId;
    }

    private sealed record Scenario(DateOnly Today, int ClientTwo, int ClientFour, Dictionary<string, int> Invoices);

    /// <summary>
    /// Los clientes de Teikem del reporte sintético (FARMACIA PRUEBA UNO = el cliente del mundo, por sus facturas; DOS y ESTÉTICA CUATRO por nombre; TRES y CINCO no
    /// existen) y las facturas de Teikem: 9001–9004 conciliadas (9002 con abono parcial, 9003 con otro vencimiento, 9004 pagada en Teikem), 9005 anulada, FAC-0005 en
    /// QuickBooks antes del corte y fuera del reporte, FAC-0006 sin pasar, FAC-0007 pasada hoy (después del corte) y FAC-0008 pagada.
    /// </summary>
    private static async Task<Scenario> ScenarioAsync(RealWorld w)
    {
        var t = await TodayAsync(w);
        var two = await ClientAsync(w, "C2", "Farmacia Prueba Dos");
        var four = await ClientAsync(w, "C4", "Estética Prueba Cuatro");
        DateTime Ago(int d) => DateTime.UtcNow.AddDays(-d);
        var inv = new Dictionary<string, int>
        {
            ["2025-9001"] = await InvoiceAsync(w, w.ClientId, "2025-9001", InvoiceStatuses.Issued, 100m, t.AddDays(-60), t.AddDays(-30), Ago(58)),
            ["2025-9002"] = await InvoiceAsync(w, w.ClientId, "2025-9002", InvoiceStatuses.Issued, 90m, t.AddDays(-40), t.AddDays(-10), Ago(38)),
            ["2025-9003"] = await InvoiceAsync(w, w.ClientId, "2025-9003", InvoiceStatuses.Issued, 55m, t.AddDays(-20), t.AddDays(5), Ago(18)),
            ["2025-9004"] = await InvoiceAsync(w, w.ClientId, "2025-9004", InvoiceStatuses.Paid, 30m, t.AddDays(-25), t.AddDays(5), Ago(23)),
            ["2025-9005"] = await InvoiceAsync(w, w.ClientId, "2025-9005", InvoiceStatuses.Void, 7m, t.AddDays(-15), t.AddDays(15), Ago(14)),
            ["FAC-0005"] = await InvoiceAsync(w, w.ClientId, "FAC-0005", InvoiceStatuses.Issued, 80m, t.AddDays(-35), t.AddDays(-5), Ago(30)),
            ["FAC-0006"] = await InvoiceAsync(w, w.ClientId, "FAC-0006", InvoiceStatuses.Issued, 20m, t.AddDays(-2), t.AddDays(28), null),
            ["FAC-0007"] = await InvoiceAsync(w, w.ClientId, "FAC-0007", InvoiceStatuses.Issued, 25m, t.AddDays(-1), t.AddDays(29), DateTime.UtcNow),
            ["FAC-0008"] = await InvoiceAsync(w, w.ClientId, "FAC-0008", InvoiceStatuses.Paid, 40m, t.AddDays(-50), t.AddDays(-20), Ago(45)),
        };
        return new Scenario(t, two, four, inv);
    }

    private static async Task<ArImportReportDto> ImportAsync(RealWorld w, byte[] file, bool dryRun, bool confirmLarge = false, IReadOnlyCollection<string>? mark = null,
        bool markAll = false, DateOnly? cutoff = null, string name = "Open Invoices.CSV")
    {
        await using var s = w.Scope();
        return await s.Get<ReceivableImportService>().ImportAsync(name, file, cutoff, dryRun, confirmLarge, mark, markAll, default);
    }

    private static async Task<T> Report<T>(RealWorld w, Func<ReceivableReportService, Task<T>> f, int? user = null, bool admin = true)
    {
        await using var s = w.Scope(user, admin);
        return await f(s.Get<ReceivableReportService>());
    }

    private static async Task<string?> StateOf(RealWorld w, int invoiceId) => await w.ScalarAsync<string?>($"SELECT CollectionState FROM dbo.Invoice WHERE InvoiceId = {invoiceId}");

    private static Task SetModeAsync(RealWorld w, string mode) => w.ExecAsync($"UPDATE dbo.Tenant SET OverdueGuardMode = N'{mode}' WHERE TenantId = {w.TenantId}");

    // ---------------------------------------------------------------- la sección y los permisos

    [SqlServerFact]
    public async Task The_section_runs_again_without_changes_and_propagates_both_permissions_to_cloned_roles()
    {
        var w = await fx.NewWorldAsync("CxC sección", products: 1);
        var t = w.TenantId;
        await w.ExecAsync($"""
            INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                ({t}, N'Gerente de ventas', 0, 1), ({t}, N'Cobros', 0, 1), ({t}, N'Bodega', 0, 1), ({t}, N'TenantAdmin', 0, 1), ({t}, N'Viejo', 0, 0);
            INSERT dbo.RolePermission (RoleId, PermissionId)
            SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN dbo.Permission p ON p.Code = CASE r.Name
                WHEN N'Gerente de ventas' THEN 'sales.analysis.manage' WHEN N'Cobros' THEN 'orders.credit_override' WHEN N'Bodega' THEN 'inventory.view'
                WHEN N'Viejo' THEN 'orders.credit_override' END
            WHERE r.TenantId = {t} AND r.Name <> N'TenantAdmin';
            DELETE dbo.AppliedMigration WHERE Code = 'L257_RECEIVABLES_PERMS';
            """);
        var before = await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.LookupCode) + (SELECT COUNT(*) FROM dbo.Permission)");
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
        Assert.Equal(before, await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.LookupCode) + (SELECT COUNT(*) FROM dbo.Permission)"));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'{ArCodes.EntityType}'"));
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.AppliedMigration WHERE Code = 'L257_RECEIVABLES_PERMS'"));
        Assert.Equal(5, await w.ScalarAsync<int>("SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Tenant') AND name LIKE 'Overdue%'"));
        Assert.Equal(4, await w.ScalarAsync<int>("SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Invoice') AND name LIKE 'Collection%'"));
        Assert.Equal("INHERIT", await w.ScalarAsync<string>($"SELECT OverdueGuard FROM dbo.Client WHERE ClientId = {w.ClientId}"));
        Assert.Equal(("OFF", 5, 30, 25m, 7), (await w.ScalarAsync<string>($"SELECT OverdueGuardMode FROM dbo.Tenant WHERE TenantId = {t}"),
            await w.ScalarAsync<int>($"SELECT OverdueGraceDays FROM dbo.Tenant WHERE TenantId = {t}"), await w.ScalarAsync<int>($"SELECT OverdueGraceDaysImmediate FROM dbo.Tenant WHERE TenantId = {t}"),
            await w.ScalarAsync<decimal>($"SELECT OverdueMinAmount FROM dbo.Tenant WHERE TenantId = {t}"), await w.ScalarAsync<int>($"SELECT OverdueMaxStaleDays FROM dbo.Tenant WHERE TenantId = {t}")));

        async Task<string[]> With(string code)
        {
            var names = new List<string>();
            await using var c = new SqlConnection(w.ConnectionString);
            await c.OpenAsync();
            await using var cmd = c.CreateCommand();
            cmd.CommandText = $"""
                SELECT r.Name FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
                WHERE p.Code = '{code}' AND r.TenantId = {t}
                """;
            await using var rd = await cmd.ExecuteReaderAsync();
            while (await rd.ReadAsync()) names.Add(rd.GetString(0));
            return names.OrderBy(x => x, StringComparer.Ordinal).ToArray();
        }
        Assert.Equal(new[] { "Gerente de ventas", "TenantAdmin" }, await With(PermissionCatalog.SalesReceivablesImport));
        Assert.Equal(new[] { "Cobros", "TenantAdmin" }, await With(PermissionCatalog.OrdersOverdueOverride));
        // las plantillas (las pone el sembrador de permisos al arrancar)
        foreach (var (role, code) in new[] { ("TenantAdmin", PermissionCatalog.SalesReceivablesImport), ("TenantAdmin", PermissionCatalog.OrdersOverdueOverride),
                     ("SalesSupervisor", PermissionCatalog.SalesReceivablesImport), ("Billing", PermissionCatalog.OrdersOverdueOverride) })
            Assert.Equal(1, await w.ScalarAsync<int>($"""
                SELECT COUNT(*) FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
                WHERE r.TenantId IS NULL AND r.Name = N'{role}' AND p.Code = '{code}'
                """));
    }

    [SqlServerFact]
    public async Task The_database_keeps_the_checks()
    {
        var w = await fx.NewWorldAsync("CxC CHECK", products: 1);
        Assert.Equal(547, (await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Tenant SET OverdueGuardMode = N'NEVER' WHERE TenantId = {w.TenantId}"))).Number);
        Assert.Equal(547, (await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Tenant SET OverdueMaxStaleDays = 0 WHERE TenantId = {w.TenantId}"))).Number);
        Assert.Equal(547, (await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Client SET OverdueGuard = N'OFF' WHERE ClientId = {w.ClientId}"))).Number);
        var s = await ScenarioAsync(w);
        Assert.Equal(547, (await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync($"UPDATE dbo.Invoice SET CollectionState = N'PAID' WHERE InvoiceId = {s.Invoices["2025-9001"]}"))).Number);
    }

    // ---------------------------------------------------------------- simulación y confirmación

    [SqlServerFact]
    public async Task The_simulation_classifies_everything_and_writes_nothing()
    {
        var w = await fx.NewWorldAsync("CxC simulación", products: 1);
        var sc = await ScenarioAsync(w);
        var r = await ImportAsync(w, F.Bytes(sc.Today), dryRun: true);

        Assert.True(r.DryRun);
        Assert.Null(r.BatchPublicId);
        Assert.Equal(ArCodes.ActionNew, r.Action);
        Assert.Equal(sc.Today.AddDays(-3), r.CutoffDate);   // la fecha más reciente del archivo
        Assert.Equal(new ArImportCountsDto(16, 4, 5, 5, 3, 1, 0, 0, 1, 1, 2, 1, 1), r.Counts);
        Assert.Equal((707.50m, 35.00m, 672.50m, (decimal?)672.50m), (r.TotalOpen, r.TotalCredits, r.RowsTotal, r.ReportTotal));
        Assert.Empty(r.Warnings);
        Assert.False(r.LargeChange);
        Assert.Equal(64, r.Sha256.Length);

        var partial = Assert.Single(r.Matched, m => m.Partial);
        Assert.Equal(("2025-9002", 90m, 40m), (partial.DocNumber, partial.TeikemTotal, partial.OpenBalance));
        var diff = Assert.Single(r.DueDateDiffs);
        Assert.Equal(("2025-9003", sc.Today.AddDays(5), sc.Today.AddDays(10), "TEIKEM"), (diff.DocNumber, diff.DueDateTeikem!.Value, diff.DueDateQuickBooks!.Value, diff.Prevails));
        Assert.Equal(new[] { (ArCodes.ConflictPaidInTeikem, "2025-9004"), (ArCodes.ConflictVoidInTeikem, "2025-9005") },
            r.Conflicts.Select(c => (c.Kind, c.DocNumber)).OrderBy(x => x.DocNumber).ToArray());
        var paid = r.Conflicts.Single(c => c.Kind == ArCodes.ConflictPaidInTeikem);
        Assert.Equal((InvoiceStatuses.Paid, 30m, 30m), (paid.TeikemStatus, paid.TeikemTotal, paid.OpenBalance));
        Assert.NotNull(paid.TeikemAtUtc);
        Assert.NotNull(paid.TeikemByName);   // quién registró el pago
        // externas: la anulada sigue siendo del cliente; DOS y ESTÉTICA CUATRO por el nombre (sin acento)
        Assert.Equal(new[] { "2025-9005", "2025-9101", "2025-9301", "2025-9302", "2025-9303" }, r.External.Where(e => e.Origin == ArCodes.OriginExternal).Select(e => e.DocNumber).OrderBy(x => x));
        Assert.Equal(w.ClientPublicId, r.External.Single(e => e.DocNumber == "2025-9005").ClientPublicId);
        Assert.Equal("Estética Prueba Cuatro", r.External.Single(e => e.DocNumber == "2025-9301").ClientName);
        Assert.Equal(new[] { (F.GroupThree, 2, 65.50m), (F.GroupFive, 3, 45.00m) }, r.Unmatched.Select(u => (u.NameRaw, u.Items, u.Amount)).ToArray());
        // créditos: el pago sin aplicar de UNO va a su cliente (el de sus facturas conciliadas); el asiento de TRES queda sin cliente
        Assert.Equal(w.ClientPublicId, r.Credits.Single(c => c.ItemType == ArCodes.ItemPayment).ClientPublicId);
        Assert.Equal(("Credit Memo", 20m), (r.Credits.Single(c => c.DocNumber == "2025-9102").QbType, r.Credits.Single(c => c.DocNumber == "2025-9102").Amount));
        Assert.Null(r.Credits.Single(c => c.ItemType == ArCodes.ItemOther).ClientPublicId);
        var toConfirm = Assert.Single(r.ToConfirm);
        Assert.Equal(("FAC-0005", ArCodes.StateToConfirm, false), (toConfirm.InvoiceNumber, toConfirm.NewState, toConfirm.MarkedPaid));
        Assert.Equal(new[] { ("FAC-0006", ArCodes.NotExpectedNotExported), ("FAC-0007", ArCodes.NotExpectedAfterCutoff) },
            r.NotInQuickBooks.Select(n => (n.InvoiceNumber, n.Reason!)).OrderBy(x => x.InvoiceNumber).ToArray());

        // no escribió nada
        Assert.Equal(0, await w.CountAsync("ArImportBatch"));
        Assert.Equal(0, await w.CountAsync("ArOpenItem"));
        Assert.Equal(0, await w.CountAsync("Invoice", "CollectionState IS NOT NULL"));
        Assert.Equal(0, await w.CountAsync("ArInvoiceEvent"));
    }

    [SqlServerFact]
    public async Task Confirming_writes_the_snapshot_and_to_confirm_is_never_paid_on_its_own()
    {
        var w = await fx.NewWorldAsync("CxC confirmar", products: 1);
        var sc = await ScenarioAsync(w);
        var r = await ImportAsync(w, F.Bytes(sc.Today), dryRun: false);
        Assert.False(r.DryRun);
        Assert.NotNull(r.BatchPublicId);
        Assert.Equal(1, await w.CountAsync("ArImportBatch", "IsActive = 1"));
        Assert.Equal(16, await w.CountAsync("ArOpenItem"));
        Assert.Equal(4, await w.CountAsync("ArOpenItem", "Origin = N'MATCHED'"));
        Assert.Equal(5, await w.CountAsync("ArOpenItem", "Origin = N'UNMATCHED' AND ClientId IS NULL"));
        Assert.Equal(1, await w.CountAsync("ArOpenItem", "DueDateDiff = 1"));
        foreach (var n in new[] { "2025-9001", "2025-9002", "2025-9003", "2025-9004" }) Assert.Equal(ArCodes.StateOpen, await StateOf(w, sc.Invoices[n]));
        Assert.Equal(ArCodes.StateToConfirm, await StateOf(w, sc.Invoices["FAC-0005"]));   // NO se marca cobrada sola
        foreach (var n in new[] { "2025-9005", "FAC-0006", "FAC-0007", "FAC-0008" }) Assert.Null(await StateOf(w, sc.Invoices[n]));
        Assert.Equal(5, await w.CountAsync("ArInvoiceEvent"));
        Assert.Equal(w.UserId, await w.ScalarAsync<int>($"SELECT CollectionBy FROM dbo.Invoice WHERE InvoiceId = {sc.Invoices["FAC-0005"]}"));
        // el lote guarda quién, cuándo, la huella y los conteos; la bitácora lo registra (AR_ITEM)
        Assert.Equal((16, 4, 5, 1, 3), (await w.ScalarAsync<int>($"SELECT ItemCount FROM dbo.ArImportBatch WHERE TenantId = {w.TenantId}"),
            await w.ScalarAsync<int>($"SELECT MatchedCount FROM dbo.ArImportBatch WHERE TenantId = {w.TenantId}"),
            await w.ScalarAsync<int>($"SELECT UnmatchedCount FROM dbo.ArImportBatch WHERE TenantId = {w.TenantId}"),
            await w.ScalarAsync<int>($"SELECT ToConfirmCount FROM dbo.ArImportBatch WHERE TenantId = {w.TenantId}"),
            await w.ScalarAsync<int>($"SELECT CreditCount FROM dbo.ArImportBatch WHERE TenantId = {w.TenantId}")));
        Assert.Equal(r.Sha256, await w.ScalarAsync<string>($"SELECT Sha256 FROM dbo.ArImportBatch WHERE TenantId = {w.TenantId}"));
        Assert.True(await w.ScalarAsync<int>($"""
            SELECT COUNT(*) FROM dbo.AuditLog a JOIN dbo.LookupCode l ON l.LookupCodeId = a.EntityTypeLookupId
            WHERE a.TenantId = {w.TenantId} AND l.Entity = N'EntityType' AND l.InternalCode = N'{ArCodes.EntityType}'
            """) >= 2);

        // otro reporte (el mismo con un día más de corte): la persona marca la por confirmar como cobrada
        var again = await ImportAsync(w, F.Bytes(sc.Today), dryRun: true, mark: new[] { "fac-0005" }, cutoff: sc.Today.AddDays(-2));
        Assert.Equal((ArCodes.StateToConfirm, ArCodes.StatePaidQb, true), (again.ToConfirm[0].PreviousState, again.ToConfirm[0].NewState, again.ToConfirm[0].MarkedPaid));
        Assert.Equal(ArCodes.StateToConfirm, await StateOf(w, sc.Invoices["FAC-0005"]));   // la simulación no cambia nada
        var marked = await ImportAsync(w, F.Bytes(sc.Today), dryRun: false, mark: new[] { "fac-0005" }, cutoff: sc.Today.AddDays(-2));
        Assert.Equal((0, 1), (marked.Counts.ToConfirm, marked.Counts.MarkedPaid));
        Assert.Equal(ArCodes.StatePaidQb, await StateOf(w, sc.Invoices["FAC-0005"]));
        Assert.Equal(ArCodes.ActionReplaceSameFile, marked.Action);

        // QuickBooks la vuelve a traer abierta: conflicto (confirmada cobrada antes) y gana QuickBooks
        var groups = F.Groups().ToList();
        groups.Add(("FARMACIA PRUEBA UNO B", new[] { new F.Row("Invoice", 35, "FAC-0005", null, "Net 30", 5, 80m) }));
        var back = await ImportAsync(w, F.Bytes(sc.Today, groups), dryRun: false);
        var conflict = Assert.Single(back.Conflicts, c => c.DocNumber == "FAC-0005");
        Assert.Equal((ArCodes.ConflictConfirmedPaid, ArCodes.StatePaidQb), (conflict.Kind, conflict.TeikemState));
        Assert.Equal(ArCodes.StateOpen, await StateOf(w, sc.Invoices["FAC-0005"]));
        Assert.Equal(R.EventReopenedByQuickBooks, await w.ScalarAsync<string>(
            $"SELECT TOP 1 Note FROM dbo.ArInvoiceEvent WHERE InvoiceId = {sc.Invoices["FAC-0005"]} ORDER BY ArInvoiceEventId DESC"));
        Assert.Equal(ArCodes.StatePaidQb, await w.ScalarAsync<string>(
            $"SELECT TOP 1 FromState FROM dbo.ArInvoiceEvent WHERE InvoiceId = {sc.Invoices["FAC-0005"]} ORDER BY ArInvoiceEventId DESC"));
        // y la de 9004 (pagada en Teikem) quedó abierta según QuickBooks
        Assert.Equal(ArCodes.StateOpen, await StateOf(w, sc.Invoices["2025-9004"]));
    }

    [SqlServerFact]
    public async Task The_same_file_replaces_its_batch_and_another_file_keeps_the_old_ones_inactive()
    {
        var w = await fx.NewWorldAsync("CxC huella", products: 1);
        var sc = await ScenarioAsync(w);
        var file = F.Bytes(sc.Today);
        var first = await ImportAsync(w, file, dryRun: false);
        var preview = await ImportAsync(w, file, dryRun: true);
        Assert.Equal((ArCodes.ActionReplaceSameFile, first.BatchPublicId), (preview.Action, preview.ReplacesBatchPublicId));
        var second = await ImportAsync(w, file, dryRun: false);
        Assert.Equal(ArCodes.ActionReplaceSameFile, second.Action);
        Assert.Equal(2, await w.CountAsync("ArImportBatch"));
        Assert.Equal(1, await w.CountAsync("ArImportBatch", $"IsActive = 0 AND ReplacedAtUtc IS NOT NULL AND PublicId = '{first.BatchPublicId}'"));
        Assert.Equal(16, await w.CountAsync("ArOpenItem"));   // las filas del lote reemplazado se sustituyeron
        // otro archivo (otra huella): la foto anterior queda inactiva y se conserva con sus filas
        var other = F.Groups().Take(2).ToList();
        var third = await ImportAsync(w, F.Bytes(sc.Today, other), dryRun: false);
        Assert.Equal(ArCodes.ActionNew, third.Action);
        Assert.Equal(1, await w.CountAsync("ArImportBatch", $"IsActive = 1 AND PublicId = '{third.BatchPublicId}'"));
        Assert.Equal(16 + 8, await w.CountAsync("ArOpenItem"));
        var batches = await w.ScopedAsync(s => s.Get<ReceivableImportService>().BatchesAsync(default));
        Assert.Equal(3, batches.Count);
        Assert.True(batches[0].IsCurrent);
        Assert.Equal(third.BatchPublicId, batches[0].PublicId);
        Assert.Single(batches, b => b.IsCurrent);
        Assert.NotNull(batches.Single(b => b.PublicId == first.BatchPublicId).ReplacedAtUtc);
        // la foto vigente es la del último: sin TRES ni CINCO
        var pending = await Report(w, r => r.PendingAsync(default));
        Assert.Empty(pending.Unmatched);
    }

    [SqlServerFact]
    public async Task A_large_change_needs_the_explicit_confirmation()
    {
        var w = await fx.NewWorldAsync("CxC cambio grande", products: 1);
        var t = await TodayAsync(w);
        var rows = new List<F.Row>();
        for (var i = 1; i <= 25; i++)
        {
            var n = $"2025-8{i:000}";
            await InvoiceAsync(w, w.ClientId, n, InvoiceStatuses.Issued, 10m, t.AddDays(-20), t.AddDays(10), DateTime.UtcNow.AddDays(-19));
            rows.Add(new F.Row("Invoice", 20, n, null, "Net 30", -10, 10m));
        }
        var full = new List<(string, IReadOnlyList<F.Row>)> { (F.GroupOne, rows) };
        Assert.Equal(25, (await ImportAsync(w, F.Bytes(t, full), dryRun: false)).Counts.Matched);
        Assert.Equal(25, await w.CountAsync("Invoice", "CollectionState = N'OPEN'"));

        // un reporte incompleto (solo trae 1): 24 de 25 abiertas pasarían a por confirmar
        var partial = new List<(string, IReadOnlyList<F.Row>)> { (F.GroupOne, rows.Take(1).ToList()) };
        var sim = await ImportAsync(w, F.Bytes(t, partial), dryRun: true, cutoff: t);
        Assert.Equal((true, 25, 24, true), (sim.LargeChange, sim.PreviouslyOpen, sim.LeavingOpen, sim.RequiresConfirmLargeChange));
        var ex = await Assert.ThrowsAsync<ReceivableLargeChangeException>(() => ImportAsync(w, F.Bytes(t, partial), dryRun: false, cutoff: t));
        Assert.Equal(R.LargeChangeMessage(24, 25), ex.Message);
        Assert.Equal((409, "large_change"), (ex.StatusCode, ex.Code));
        Assert.Equal(1, await w.CountAsync("ArImportBatch"));   // no cambió nada
        Assert.Equal(25, await w.CountAsync("Invoice", "CollectionState = N'OPEN'"));
        var ok = await ImportAsync(w, F.Bytes(t, partial), dryRun: false, confirmLarge: true, cutoff: t);
        Assert.False(ok.RequiresConfirmLargeChange);
        Assert.Equal(24, await w.CountAsync("Invoice", "CollectionState = N'TO_CONFIRM'"));
        // marcar todas como cobradas (botón «Marcar todas»)
        var all = await ImportAsync(w, F.Bytes(t, partial), dryRun: false, markAll: true, cutoff: t);
        Assert.Equal(24, all.Counts.MarkedPaid);
        Assert.Equal(24, await w.CountAsync("Invoice", "CollectionState = N'PAID_QB'"));
    }

    [SqlServerFact]
    public async Task Bad_files_and_dates_are_rejected_with_their_message()
    {
        var w = await fx.NewWorldAsync("CxC rechazos", products: 1);
        var t = await TodayAsync(w);
        async Task<string> Bad(byte[] file, DateOnly? cutoff = null)
            => (await Assert.ThrowsAsync<ValidationException>(() => ImportAsync(w, file, dryRun: true, cutoff: cutoff))).Message;
        Assert.Equal(R.FileRequiredMessage, await Bad(Array.Empty<byte>()));
        Assert.Equal(R.NotOpenInvoicesMessage, await Bad(System.Text.Encoding.UTF8.GetBytes("Type,Date,Qty,Amount\r\n")));
        Assert.Equal(R.NoRowsMessage, await Bad(System.Text.Encoding.UTF8.GetBytes(F.Header + "\r\n\"TOTAL\",,,,,,,,,,0.00\r\n")));
        Assert.Equal(R.CutoffInFutureMessage, await Bad(F.Bytes(t), t.AddDays(1)));
        Assert.Equal(R.CutoffTooOldMessage, await Bad(F.Bytes(t), new DateOnly(1999, 12, 31)));
        Assert.StartsWith("Línea 11: la fecha", await Bad(System.Text.Encoding.UTF8.GetBytes(F.Csv(t).Replace(F.D(t, 45), "02/30/2026"))));
    }

    // ---------------------------------------------------------------- compañías

    [SqlServerFact]
    public async Task Nothing_leaks_between_companies()
    {
        var w = await fx.NewWorldAsync("CxC compañía A", products: 1);
        var other = await fx.NewWorldAsync("CxC compañía B", products: 1);
        var sc = await ScenarioAsync(w);
        await ImportAsync(w, F.Bytes(sc.Today), dryRun: false);
        // la otra compañía no ve las facturas de la primera: nada se concilia ni se empareja por sus clientes
        var r = await ImportAsync(other, F.Bytes(sc.Today), dryRun: false);
        Assert.Equal((0, 0, 0), (r.Counts.Matched, r.Counts.External, r.Counts.ToConfirm));
        Assert.Equal(16, r.Counts.Unmatched);
        Assert.Equal(ArCodes.StateOpen, await StateOf(w, sc.Invoices["2025-9001"]));   // la de la primera no se tocó
        Assert.Single(await other.ScopedAsync(s => s.Get<ReceivableImportService>().BatchesAsync(default)));
        var report = await Report(other, x => x.ReportAsync(null, null, null, null, null, false, null, default));
        Assert.Empty(report.Clients);
        Assert.Equal(16, report.Totals.UnmatchedItems);
        await Assert.ThrowsAsync<NotFoundException>(() => Report(other, x => x.ClientAsync(w.ClientPublicId, default)));
        // ni el enlace a mano acepta un cliente de la otra compañía
        await Assert.ThrowsAsync<NotFoundException>(() => other.ScopedAsync(s => s.Get<ReceivableImportService>().LinkAsync(new ArLinkRequest(F.GroupThree, w.ClientId), default)));
    }

    [SqlServerFact]
    public async Task Linking_a_name_by_hand_relinks_the_snapshot_and_the_next_reports()
    {
        var w = await fx.NewWorldAsync("CxC enlace", products: 1);
        var sc = await ScenarioAsync(w);
        await ImportAsync(w, F.Bytes(sc.Today), dryRun: false);
        var three = await ClientAsync(w, "C3", "Botica Tercera");   // otro nombre: no empareja solo
        var bad = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<ReceivableImportService>().LinkAsync(new ArLinkRequest(" ", three), default)));
        Assert.Equal(R.NameRequiredMessage, bad.Message);
        var noClient = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<ReceivableImportService>().LinkAsync(new ArLinkRequest(F.GroupThree, null), default)));
        Assert.Equal(R.LinkClientRequiredMessage, noClient.Message);
        var linked = await w.ScopedAsync(s => s.Get<ReceivableImportService>().LinkAsync(new ArLinkRequest(F.GroupThree, three), default));
        Assert.Equal((2, "Botica Tercera"), (linked.ItemsRelinked, linked.ClientName));
        Assert.Equal(2, await w.CountAsync("ArOpenItem", $"ClientId = {three} AND Origin = N'EXTERNAL'"));
        var next = await ImportAsync(w, F.Bytes(sc.Today), dryRun: true);
        Assert.Equal(3, next.Counts.Unmatched);   // solo CINCO
        Assert.Equal(three, (await w.ScalarAsync<int>($"SELECT ClientId FROM dbo.SalesHistoryAlias WHERE TenantId = {w.TenantId} AND Kind = N'CLIENT'")));
    }

    // ---------------------------------------------------------------- informe y resumen

    [SqlServerFact]
    public async Task The_report_groups_by_client_route_chain_and_rep_with_aging_and_all_rows_for_export()
    {
        var w = await fx.NewWorldAsync("CxC informe", products: 1);
        var sc = await ScenarioAsync(w);
        await ImportAsync(w, F.Bytes(sc.Today), dryRun: false);
        var t = w.TenantId;
        var north = await w.ScalarAsync<int>($"INSERT dbo.SalesRoute (TenantId, Name, SortOrder, IsActive) OUTPUT INSERTED.SalesRouteId VALUES ({t}, N'Ruta Norte', 1, 1)");
        var south = await w.ScalarAsync<int>($"INSERT dbo.SalesRoute (TenantId, Name, SortOrder, IsActive) OUTPUT INSERTED.SalesRouteId VALUES ({t}, N'Ruta Sur', 2, 1)");
        var rep = await w.ScalarAsync<int>($"INSERT dbo.SalesRep (TenantId, Name, SalesRouteId, IsActive) OUTPUT INSERTED.SalesRepId VALUES ({t}, N'Rep Uno', {north}, 1)");
        var chainPid = Guid.NewGuid();
        var chain = await w.ScalarAsync<int>($"INSERT dbo.ClientChain (PublicId, TenantId, Name, IsActive, CreatedAtUtc) OUTPUT INSERTED.ClientChainId VALUES ('{chainPid}', {t}, N'Cadena Prueba', 1, SYSUTCDATETIME())");
        await w.ExecAsync($"""
            UPDATE dbo.Client SET SalesRepId = {rep}, ChainId = {chain} WHERE ClientId = {w.ClientId};
            UPDATE dbo.Client SET SalesRouteId = {south} WHERE ClientId = {sc.ClientTwo};
            UPDATE dbo.Client SET ChainId = {chain} WHERE ClientId = {sc.ClientFour};
            """);

        var r = await Report(w, x => x.ReportAsync(null, null, null, null, null, false, null, default));
        Assert.True(r.Snapshot.HasData);
        Assert.Equal((sc.Today.AddDays(-3), 3, false), (r.Snapshot.CutoffDate!.Value, r.Snapshot.AgeDays!.Value, r.Snapshot.Stale));
        Assert.Equal((ArCodes.GroupClient, "OFF"), (r.GroupBy, r.CompanyMode));
        Assert.Equal(new[] { sc.ClientTwo, w.ClientId, sc.ClientFour }, r.Clients.Select(c => c.ClientId));   // del mayor vencido al menor
        var one = r.Clients.Single(c => c.ClientId == w.ClientId);
        Assert.Equal((5, 232m, 92m, 140m, 5m, 227m, 30), (one.InvoiceCount, one.OpenTotal, one.NotYetDue, one.Overdue, one.Credits, one.NetBalance, one.OldestOverdueDays!.Value));
        Assert.Equal(new ArAgingDto(92m, 140m, 0m, 0m, 0m), one.Aging);
        Assert.Equal(("Ruta Norte", "Rep Uno", "Cadena Prueba", chainPid), (one.RouteName, one.RepName, one.ChainName, one.ChainPublicId!.Value));
        Assert.Equal((135m, "OFF", ArCodes.DecisionNone), (one.OverdueCounted, one.EffectiveMode, one.Decision));
        var two = r.Clients.Single(c => c.ClientId == sc.ClientTwo);
        Assert.Equal((250m, 20m, 230m, 45, "Ruta Sur"), (two.Overdue, two.Credits, two.OverdueCounted, two.OldestOverdueDays!.Value, two.RouteName));
        Assert.Equal(new ArAgingDto(0m, 0m, 250m, 0m, 0m), two.Aging);
        var four = r.Clients.Single(c => c.ClientId == sc.ClientFour);
        Assert.Equal((105m, 0m), (four.Overdue, four.OverdueCounted));   // gracia: nada de lo suyo cuenta para el bloqueo
        Assert.Equal(new ArReportTotalsDto(3, 3, 587m, 92m, 495m, new ArAgingDto(92m, 245m, 250m, 0m, 0m), 25m, 562m, 5, 120.50m, 10m, 1, 2), r.Totals);
        Assert.Equal(3, r.Groups.Count);

        var byRoute = await Report(w, x => x.ReportAsync("route", null, null, null, null, false, null, default));
        Assert.Equal(new[] { (south.ToString(CultureInfo.InvariantCulture), "Ruta Sur", 250m), (north.ToString(CultureInfo.InvariantCulture), "Ruta Norte", 140m), ("NONE", (string?)null, 105m) },
            byRoute.Groups.Select(g => (g.Key, g.Label, g.Overdue)).ToArray());
        var byChain = await Report(w, x => x.ReportAsync("CHAIN", null, null, null, null, false, null, default));
        Assert.Equal(new[] { ("NONE", (string?)null, 1, 250m), (chainPid.ToString(), "Cadena Prueba", 2, 245m) }, byChain.Groups.Select(g => (g.Key, g.Label, g.ClientCount, g.Overdue)).ToArray());
        var byRep = await Report(w, x => x.ReportAsync("REP", null, null, null, null, false, null, default));
        Assert.Equal(new[] { ("NONE", 2), (rep.ToString(CultureInfo.InvariantCulture), 1) }, byRep.Groups.Select(g => (g.Key, g.ClientCount)).ToArray());
        Assert.Equal(3, byRep.Clients.Count);   // la lista completa para exportar no depende de la agrupación

        Assert.Equal(new[] { sc.ClientFour }, (await Report(w, x => x.ReportAsync(null, 0, null, null, null, false, null, default))).Clients.Select(c => c.ClientId));
        Assert.Equal(new[] { w.ClientId }, (await Report(w, x => x.ReportAsync(null, null, rep, null, null, false, null, default))).Clients.Select(c => c.ClientId));
        Assert.Equal(new[] { w.ClientId, sc.ClientFour }, (await Report(w, x => x.ReportAsync(null, null, null, chainPid, null, false, null, default))).Clients.Select(c => c.ClientId));
        Assert.Equal(new[] { sc.ClientTwo }, (await Report(w, x => x.ReportAsync(null, null, null, null, null, true, 200m, default))).Clients.Select(c => c.ClientId));
        Assert.Single((await Report(w, x => x.ReportAsync(null, null, null, null, w.ClientPublicId, false, null, default))).Clients);
        Assert.Equal(R.GroupByInvalidMessage, (await Assert.ThrowsAsync<ValidationException>(() => Report(w, x => x.ReportAsync("CITY", null, null, null, null, false, null, default)))).Message);
        Assert.Equal(R.MinOverdueInvalidMessage, (await Assert.ThrowsAsync<ValidationException>(() => Report(w, x => x.ReportAsync(null, null, null, null, null, false, -1m, default)))).Message);

        // pendientes
        var pending = await Report(w, x => x.PendingAsync(default));
        Assert.Equal(new[] { "FAC-0005" }, pending.ToConfirm.Select(p => p.InvoiceNumber));
        Assert.Equal(new[] { F.GroupThree, F.GroupFive }, pending.Unmatched.Select(u => u.NameRaw));
        Assert.Equal(new[] { ("FAC-0006", ArCodes.NotExpectedNotExported), ("FAC-0007", ArCodes.NotExpectedAfterCutoff) },
            pending.NotInQuickBooks.Select(p => (p.InvoiceNumber, p.Reason)).OrderBy(x => x.InvoiceNumber).ToArray());
    }

    [SqlServerFact]
    public async Task The_client_summary_has_the_snapshot_the_invoices_credits_pending_and_the_guard()
    {
        var w = await fx.NewWorldAsync("CxC cliente", products: 1);
        var sc = await ScenarioAsync(w);
        var before = await Report(w, x => x.ClientAsync(w.ClientPublicId, default));
        Assert.False(before.Snapshot.HasData);
        Assert.Equal((ArCodes.DecisionNone, 0m), (before.Guard.Decision, before.OpenTotal));
        Assert.Equal(new[] { "FAC-0006" }, before.Pending.Select(p => p.InvoiceNumber));   // sin reporte: solo las que no se han pasado

        await ImportAsync(w, F.Bytes(sc.Today), dryRun: false);
        var c = await Report(w, x => x.ClientAsync(w.ClientPublicId, default));
        Assert.Equal((232m, 92m, 140m, 5m, 227m, 30), (c.OpenTotal, c.NotYetDue, c.Overdue, c.Credits, c.NetBalance, c.OldestOverdueDays!.Value));
        Assert.Equal(new[] { "2025-9001", "2025-9002", "2025-9003", "2025-9004", "2025-9005" }, c.Invoices.Select(i => i.DocNumber));
        var i3 = c.Invoices.Single(i => i.DocNumber == "2025-9003");
        Assert.Equal((sc.Today.AddDays(5), sc.Today.AddDays(10), true, ArCodes.OriginMatched), (i3.DueDate!.Value, i3.DueDateQuickBooks!.Value, i3.DueDateDiff, i3.Origin));
        Assert.NotNull(i3.InvoicePublicId);
        Assert.Equal((30, false), (c.Invoices[0].DaysOverdue, c.Invoices[0].Immediate));
        Assert.Equal(ArCodes.OriginExternal, c.Invoices.Single(i => i.DocNumber == "2025-9005").Origin);
        Assert.Equal(new ArClientCreditDto(ArCodes.ItemPayment, "CASH", sc.Today.AddDays(-5), 5m), Assert.Single(c.CreditItems));
        Assert.Equal(new[] { ("FAC-0005", ArCodes.StateToConfirm), ("FAC-0006", ArCodes.NotExpectedNotExported), ("FAC-0007", ArCodes.NotExpectedAfterCutoff) },
            c.Pending.Select(p => (p.InvoiceNumber, p.Reason)).ToArray());
        Assert.Equal(("OFF", "INHERIT", "OFF", 135m, 30, ArCodes.DecisionNone, true), (c.Guard.CompanyMode, c.Guard.ClientMode, c.Guard.EffectiveMode, c.Guard.OverdueCounted,
            c.Guard.OldestOverdueDays!.Value, c.Guard.Decision, c.Guard.CanOverride));
        await SetModeAsync(w, ArCodes.GuardBlock);
        var blocked = await Report(w, x => x.ClientAsync(w.ClientPublicId, default));
        Assert.Equal((ArCodes.DecisionBlock, R.OverdueMessage(135m, 30)), (blocked.Guard.Decision, blocked.Guard.Message));
        // quien no tiene orders.overdue_override lo ve sin la opción de autorizar
        var nobody = await w.AddUserAsync("cxcsinpermiso");
        Assert.False((await Report(w, x => x.ClientAsync(w.ClientPublicId, default), nobody, admin: false)).Guard.CanOverride);
        await Assert.ThrowsAsync<NotFoundException>(() => Report(w, x => x.ClientAsync(Guid.NewGuid(), default)));
    }

    // ---------------------------------------------------------------- el bloqueo de la orden de venta

    [SqlServerFact]
    public async Task The_sales_order_follows_off_warn_and_block_and_needs_the_permission_to_authorize()
    {
        var w = await fx.NewWorldAsync("CxC orden", products: 1);
        var sc = await ScenarioAsync(w);
        await ImportAsync(w, F.Bytes(sc.Today), dryRun: false);
        var message = R.OverdueMessage(135m, 30);

        // OFF (por omisión): ni aviso
        var off = await w.ScopedAsync(async s => await s.Get<SalesOrderService>().RequestAsync((await w.DraftAsync(0, 1m)).PublicId, null, default));
        Assert.Null(off.Overdue);

        // WARN: la orden sigue y la respuesta trae el aviso
        await SetModeAsync(w, ArCodes.GuardWarn);
        var warnDraft = await w.DraftAsync(0, 1m);
        var check = await w.ScopedAsync(s => s.Get<SalesOrderService>().CheckAsync(warnDraft.PublicId, default));
        Assert.Equal((ArCodes.DecisionWarn, 135m, 30, message), (check.Overdue!.Decision, check.Overdue.Overdue, check.Overdue.OldestDays!.Value, check.Overdue.Message));
        var warned = await w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(warnDraft.PublicId, null, default));
        Assert.Equal((SalesOrderStatuses.Requested, ArCodes.DecisionWarn, false), (warned.Status, warned.Overdue!.Decision, warned.Overdue.Overridden));

        // BLOCK: 422 overdue_blocked con el mensaje exacto; sin el permiso no se autoriza; con él sí, y queda en el historial y en la bitácora de seguridad
        var settings = await w.ScopedAsync(s => s.Get<TenantService>().UpdateSettingsAsync(
            new TenantSettingsUpdateRequest(null, null, null, null, null, null, null, null, null, null, null) { OverdueGuardMode = "block" }, default));
        Assert.Equal(ArCodes.GuardBlock, settings.OverdueGuardMode);
        var draft = await w.DraftAsync(0, 1m);
        Assert.Equal(ArCodes.DecisionBlock, (await w.ScopedAsync(s => s.Get<SalesOrderService>().CheckAsync(draft.PublicId, default))).Overdue!.Decision);
        var blocked = await Assert.ThrowsAsync<OverdueBlockedException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default)));
        Assert.Equal((message, 422, "overdue_blocked"), (blocked.Message, blocked.StatusCode, blocked.Code));
        Assert.Equal(new[] { "135.00" }, blocked.Errors!["overdue"]);
        var nobody = await w.AddUserAsync("cxcvendedor");
        await w.OwnedByAsync(draft.PublicId, nobody);
        await using (var s = w.Scope(nobody, platformAdmin: false))
            await Assert.ThrowsAsync<ForbiddenException>(() => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, new SalesOrderRequestRequest(OverrideOverdue: true), default));
        Assert.Equal(SalesOrderStatuses.Draft, (await w.GetAsync(draft.PublicId)).Status);
        var ok = await w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, new SalesOrderRequestRequest(OverrideOverdue: true, Comment: "Prometió pagar el viernes"), default));
        Assert.Equal((SalesOrderStatuses.Requested, true), (ok.Status, ok.Overdue!.Overridden));
        var orderId = await w.ScalarAsync<int>($"SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{draft.PublicId}'");
        var userName = await w.ScalarAsync<string>($"SELECT FullName FROM dbo.AspNetUsers WHERE Id = {w.UserId}");
        Assert.Equal(string.Format(CultureInfo.InvariantCulture, R.OverrideCommentWithNoteFormat, userName, "135.00", "30", "Prometió pagar el viernes"),
            await w.ScalarAsync<string>($"""
                SELECT TOP 1 h.Comment FROM dbo.EntityStatusHistory h JOIN dbo.LookupCode l ON l.LookupCodeId = h.EntityTypeLookupId
                WHERE h.EntityId = {orderId} AND l.InternalCode = N'{SalesCodes.EntityType}' ORDER BY h.EntityStatusHistoryId DESC
                """));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.SecurityEvent WHERE TenantId = {w.TenantId} AND DetailJson LIKE '%\"action\":\"overdue_override\"%'"));

        // la excepción del cliente manda: NEVER con la compañía en BLOCK no detiene; BLOCK con la compañía en OFF sí
        await w.ExecAsync($"UPDATE dbo.Client SET OverdueGuard = N'NEVER' WHERE ClientId = {w.ClientId}");
        Assert.Null((await w.ScopedAsync(async s => await s.Get<SalesOrderService>().RequestAsync((await w.DraftAsync(0, 1m)).PublicId, null, default))).Overdue);
        await SetModeAsync(w, ArCodes.GuardOff);
        var profile = await w.ScopedAsync(s => s.Get<ClientService>().UpdateProfileAsync(w.ClientPublicId,
            new ClientProfileUpdateRequest(null, null, null, null, null, null, false, null, OverdueGuard: "block"), default));
        Assert.Equal("BLOCK", profile.OverdueGuard);
        var draft2 = await w.DraftAsync(0, 1m);
        await Assert.ThrowsAsync<OverdueBlockedException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft2.PublicId, null, default)));
        var badMode = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<ClientService>().UpdateProfileAsync(w.ClientPublicId,
            new ClientProfileUpdateRequest(null, null, null, null, null, null, false, null, OverdueGuard: "OFF"), default)));
        Assert.Equal(R.ClientModeInvalidMessage, badMode.Message);
    }

    [SqlServerFact]
    public async Task Immediate_terms_get_their_grace_the_minimum_counts_and_an_old_report_only_warns()
    {
        var w = await fx.NewWorldAsync("CxC gracia", products: 1);
        var sc = await ScenarioAsync(w);
        await ImportAsync(w, F.Bytes(sc.Today), dryRun: false);
        await SetModeAsync(w, ArCodes.GuardBlock);
        async Task<ArGuardEvaluation> Eval(int client)
        {
            await using var s = w.Scope();
            return await ReceivableQueries.EvaluateAsync(s.Db, sc.Today, w.TenantId, client, full: true, default);
        }
        // ESTÉTICA CUATRO: ACH de 3 días y sin término de 10 (inmediatos, gracia 30) y Net 45 vencida 5 días (gracia 5): nada cuenta
        var four = await Eval(sc.ClientFour);
        Assert.Equal((105m, 0m, ArCodes.DecisionNone), (four.Position!.Aging.Overdue, four.OverdueCounted, four.Decision));
        // DOS: CHEQUE de 45 días > 30 de gracia de inmediatos: bloquea; con 50 días de gracia ya no
        Assert.Equal((ArCodes.DecisionBlock, 230m, 45), ((await Eval(sc.ClientTwo)).Decision, (await Eval(sc.ClientTwo)).OverdueCounted, (await Eval(sc.ClientTwo)).OldestDays!.Value));
        await w.ExecAsync($"UPDATE dbo.Tenant SET OverdueGraceDaysImmediate = 50 WHERE TenantId = {w.TenantId}");
        Assert.Equal(ArCodes.DecisionNone, (await Eval(sc.ClientTwo)).Decision);
        // el mínimo: 135 del cliente UNO no llega a 300
        await w.ExecAsync($"UPDATE dbo.Tenant SET OverdueMinAmount = 300 WHERE TenantId = {w.TenantId}");
        Assert.Equal(ArCodes.DecisionNone, (await Eval(w.ClientId)).Decision);
        await w.ExecAsync($"UPDATE dbo.Tenant SET OverdueMinAmount = 25 WHERE TenantId = {w.TenantId}");
        Assert.Equal(ArCodes.DecisionBlock, (await Eval(w.ClientId)).Decision);
        // el término del cliente decide si su factura de Teikem es inmediata: con CHEQUE, la de 30 días (gracia 50) ya no cuenta, y la de 10 tampoco
        await w.ExecAsync($"UPDATE dbo.Client SET PaymentTermLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PaymentTerm' AND InternalCode = N'CHEQUE') WHERE ClientId = {w.ClientId}");
        Assert.Equal(ArCodes.DecisionNone, (await Eval(w.ClientId)).Decision);
        await w.ExecAsync($"UPDATE dbo.Client SET PaymentTermLookupId = NULL WHERE ClientId = {w.ClientId}");
        // un reporte viejo (corte hace 10 días, máximo 7): no bloquea, solo avisa
        await w.ExecAsync($"UPDATE dbo.ArImportBatch SET CutoffDate = DATEADD(DAY, -10, CutoffDate) WHERE TenantId = {w.TenantId} AND IsActive = 1");
        var stale = await Eval(w.ClientId);
        Assert.Equal((true, ArCodes.DecisionWarn), (stale.Stale, stale.Decision));
        var draft = await w.DraftAsync(0, 1m);
        var order = await w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default));
        Assert.Equal((SalesOrderStatuses.Requested, ArCodes.DecisionWarn, true), (order.Status, order.Overdue!.Decision, order.Overdue.Stale));
        var report = await Report(w, x => x.ReportAsync(null, null, null, null, null, false, null, default));
        Assert.True(report.Snapshot.Stale);
    }

    [SqlServerFact]
    public async Task The_company_settings_are_validated_and_saved()
    {
        var w = await fx.NewWorldAsync("CxC ajustes", products: 1);
        static TenantSettingsUpdateRequest Req() => new(null, null, null, null, null, null, null, null, null, null, null);
        async Task<string> Bad(TenantSettingsUpdateRequest req)
            => (await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<TenantService>().UpdateSettingsAsync(req, default)))).Message;
        Assert.Equal(R.CompanyModeInvalidMessage, await Bad(Req() with { OverdueGuardMode = "NEVER" }));
        Assert.Equal(R.GraceDaysRangeMessage, await Bad(Req() with { OverdueGraceDays = -1 }));
        Assert.Equal(R.GraceDaysRangeMessage, await Bad(Req() with { OverdueGraceDaysImmediate = 366 }));
        Assert.Equal(R.MinAmountRangeMessage, await Bad(Req() with { OverdueMinAmount = 1.005m }));
        Assert.Equal(R.StaleDaysRangeMessage, await Bad(Req() with { OverdueMaxStaleDays = 0 }));
        var saved = await w.ScopedAsync(s => s.Get<TenantService>().UpdateSettingsAsync(Req() with
            { OverdueGuardMode = "WARN", OverdueGraceDays = 3, OverdueGraceDaysImmediate = 20, OverdueMinAmount = 50.5m, OverdueMaxStaleDays = 14 }, default));
        Assert.Equal(("WARN", 3, 20, 50.5m, 14), (saved.OverdueGuardMode, saved.OverdueGraceDays, saved.OverdueGraceDaysImmediate, saved.OverdueMinAmount, saved.OverdueMaxStaleDays));
        var read = await w.ScopedAsync(s => s.Get<TenantService>().GetSettingsAsync(default));
        Assert.Equal(("WARN", 14), (read.OverdueGuardMode, read.OverdueMaxStaleDays));
    }

    // ---------------------------------------------------------------- vencimiento por término (decisión 6)

    [SqlServerFact]
    public async Task Invoices_fall_due_by_the_client_term()
    {
        var w = await fx.NewWorldAsync("CxC vencimiento", products: 1);
        var t = await TodayAsync(w);
        async Task<DateOnly> IssueAsync(string? term)
        {
            await w.ExecAsync(term is null
                ? $"UPDATE dbo.Client SET PaymentTermLookupId = NULL WHERE ClientId = {w.ClientId}"
                : $"UPDATE dbo.Client SET PaymentTermLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PaymentTerm' AND InternalCode = N'{term}') WHERE ClientId = {w.ClientId}");
            var order = await w.OrderAsync((0, 1m));
            await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 1m);
            await using var s = w.Scope();
            var billing = s.Get<BillingService>();
            var run = await billing.GenerateAsync(new BillingRunRequest(w.ClientPublicId, t.AddDays(-30), t.AddDays(1)), default);
            await billing.ReviewAsync(run.Id, default);
            var approved = await billing.ApproveAsync(run.Id, default);
            var inv = Assert.Single(approved.Invoices);
            Assert.Equal(t, inv.IssueDate);
            return inv.DueDate!.Value;
        }
        Assert.Equal(t.AddDays(45), await IssueAsync("NET45"));
        Assert.Equal(t, await IssueAsync("CHEQUE"));     // inmediato: vence el día de emisión (la gracia es del bloqueo)
        Assert.Equal(t, await IssueAsync("COD"));
        Assert.Equal(t.AddDays(30), await IssueAsync(null));   // sin término: los días de la compañía (30)
    }
}
