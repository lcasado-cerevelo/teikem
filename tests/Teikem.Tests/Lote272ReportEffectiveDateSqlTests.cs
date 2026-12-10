using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Seeding;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 272 — las vistas de sistema 'Kárdex de movimientos' y 'Ajustes de inventario' por la FECHA EFECTIVA (EffectiveAtUtc) con «Registrado el»
/// (CreatedAtUtc) como columna secundaria, contra SQL Server REAL (<see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER):
/// (a) la sección L272_REPORT_EFFECTIVE_DATE corre dos veces, deja las vistas de sistema IGUAL que SystemAnalyticsSeeder (compañías nuevas) y no toca
/// las vistas de la compañía ni una de sistema que ya no tenga la definición original; (b) el Kárdex sembrado ordena por la fecha efectiva: un recibo
/// con fecha de ayer capturado hoy (el último registrado) queda después de los movimientos de hoy. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote272ReportEffectiveDateSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "(Lote 272) — Vistas de sistema del Kárdex por la FECHA EFECTIVA";
    private const string OldKardexColumns = """["CreatedAtUtc","TxnType","Sku","ProductName","Quantity","Position","LotNumber","SerialNumber","RefLabel","Reason","UserName"]""";
    private const string OldAdjustmentsColumns = """["CreatedAtUtc","Sku","ProductName","Quantity","Position","LotNumber","Reason","RefLabel","UserName"]""";
    private const string OldSort = """[{"field":"CreatedAtUtc","dir":"desc"}]""";
    private static readonly TimeZoneInfo Pr = LocalDay.DefaultZone;
    private static DateOnly Today => LocalDay.Today(DateTime.UtcNow, Pr);

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 272 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    private static async Task<List<(string Name, bool IsSystem, string Columns, string? Sort, DateTime? Updated)>> ViewsAsync(RealWorld w)
    {
        var list = new List<(string, bool, string, string?, DateTime?)>();
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = $"SELECT Name, IsSystem, ColumnsJson, SortJson, UpdatedAtUtc FROM dbo.ReportDefinition WHERE TenantId = {w.TenantId} ORDER BY ReportDefinitionId";
        await using var rd = await cmd.ExecuteReaderAsync();
        while (await rd.ReadAsync())
            list.Add((rd.GetString(0), rd.GetBoolean(1), rd.GetString(2), rd.IsDBNull(3) ? null : rd.GetString(3), rd.IsDBNull(4) ? null : rd.GetDateTime(4)));
        return list;
    }

    // ---------------------------------------------------------------- (a) la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_matches_the_seeder_and_leaves_company_views_alone()
    {
        // UQ_ReportDefinition (TenantId, BaseEntityTypeLookupId, Name): las vistas que NO se deben tocar viven en otra compañía.
        var w = await fx.NewWorldAsync("L272 sección", products: 0);
        var other = await fx.NewWorldAsync("L272 sección otra", products: 0);
        const string sortBySku = """[{"field":"Sku","dir":"asc"}]""";
        await w.ExecAsync($$"""
            DECLARE @txn INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'EntityType' AND InternalCode = 'INVENTORY_TRANSACTION');
            DECLARE @vis INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'ReportVisibility' AND InternalCode = 'TENANT');
            INSERT dbo.ReportDefinition (TenantId, BaseEntityTypeLookupId, Name, DescriptionJson, VisibilityLookupId, OwnerUserId, IsSystem, ColumnsJson, FilterJson, GroupJson, SortJson, IsActive)
            VALUES
                -- las de sistema como las sembró SystemAnalyticsSeeder antes del lote
                ({{w.TenantId}}, @txn, N'Kárdex de movimientos', N'{"es":"x","en":"x"}', @vis, NULL, 1, N'{{OldKardexColumns}}', NULL, NULL, N'{{OldSort}}', 1),
                ({{w.TenantId}}, @txn, N'Ajustes de inventario', N'{"es":"x","en":"x"}', @vis, NULL, 1, N'{{OldAdjustmentsColumns}}',
                    N'{{SystemAnalyticsSeeder.AdjustmentsFilter}}', NULL, N'{{OldSort}}', 1),
                -- otra compañía: una vista suya con el mismo nombre y la misma definición (no es de sistema) no se toca
                ({{other.TenantId}}, @txn, N'Kárdex de movimientos', N'{"es":"x","en":"x"}', @vis, {{other.UserId}}, 0, N'{{OldKardexColumns}}', NULL, NULL, N'{{OldSort}}', 1),
                -- ni una de sistema que ya no conserva la definición original (otro orden)
                ({{other.TenantId}}, @txn, N'Ajustes de inventario', N'{"es":"x","en":"x"}', @vis, NULL, 1, N'{{OldAdjustmentsColumns}}', NULL, NULL, N'{{sortBySku}}', 1);
            DELETE dbo.AppliedMigration WHERE Code = 'L272_REPORT_EFFECTIVE_DATE';
            """);

        var mine = new List<(string Name, bool IsSystem, string Columns, string? Sort, DateTime? Updated)>();
        var theirs = new List<(string Name, bool IsSystem, string Columns, string? Sort, DateTime? Updated)>();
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
                var (m, t) = (await ViewsAsync(w), await ViewsAsync(other));
                if (run == 1) (mine, theirs) = (m, t);
                else { Assert.Equal(mine, m); Assert.Equal(theirs, t); }   // la segunda corrida no cambia nada (ni UpdatedAtUtc)
            }
        }
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.AppliedMigration WHERE Code = 'L272_REPORT_EFFECTIVE_DATE'"));

        var kardexColumns = JsonSerializer.Serialize(SystemAnalyticsSeeder.KardexColumns);
        var adjustmentsColumns = JsonSerializer.Serialize(SystemAnalyticsSeeder.AdjustmentsColumns);
        Assert.Equal(2, mine.Count);
        Assert.Equal(2, theirs.Count);
        // las dos de sistema quedan exactamente como las siembra hoy SystemAnalyticsSeeder (las compañías nuevas)
        Assert.Equal(("Kárdex de movimientos", true, kardexColumns, (string?)SystemAnalyticsSeeder.EffectiveDateSort), (mine[0].Name, mine[0].IsSystem, mine[0].Columns, mine[0].Sort));
        Assert.Equal(("Ajustes de inventario", true, adjustmentsColumns, (string?)SystemAnalyticsSeeder.EffectiveDateSort), (mine[1].Name, mine[1].IsSystem, mine[1].Columns, mine[1].Sort));
        Assert.NotNull(mine[0].Updated);
        // la de la compañía y la de sistema ya cambiada, intactas
        Assert.Equal((OldKardexColumns, (string?)OldSort, (DateTime?)null), (theirs[0].Columns, theirs[0].Sort, theirs[0].Updated));
        Assert.Equal((OldAdjustmentsColumns, (string?)sortBySku, (DateTime?)null), (theirs[1].Columns, theirs[1].Sort, theirs[1].Updated));
        // primera columna = fecha efectiva; «Registrado el» al final
        Assert.Equal("EffectiveAtUtc", SystemAnalyticsSeeder.KardexColumns[0]);
        Assert.Equal("CreatedAtUtc", SystemAnalyticsSeeder.KardexColumns[^1]);
        Assert.Equal("EffectiveAtUtc", SystemAnalyticsSeeder.AdjustmentsColumns[0]);
        Assert.Equal("CreatedAtUtc", SystemAnalyticsSeeder.AdjustmentsColumns[^1]);
    }

    // ---------------------------------------------------------------- (b) el Kárdex sembrado ordena por la fecha efectiva

    [SqlServerFact]
    public async Task The_seeded_ledger_view_sorts_by_the_effective_date_and_shows_the_recorded_date_last()
    {
        var w = await fx.NewWorldAsync("L272 kárdex", products: 1);
        await w.ExecAsync($"""
            INSERT dbo.TenantModule (TenantId, ModuleKey, IsEnabled)
            SELECT {w.TenantId}, d.ModuleKey, 1 FROM dbo.ModuleDefinition d
            WHERE NOT EXISTS (SELECT 1 FROM dbo.TenantModule m WHERE m.TenantId = {w.TenantId} AND m.ModuleKey = d.ModuleKey);
            """);
        await using (var s = w.Scope()) await s.Get<SystemAnalyticsSeeder>().SeedForTenantAsync(w.TenantId, default);

        async Task ReceiveAsync(DateOnly? date)
        {
            await using var s = w.Scope();
            await s.Get<ReceiptService>().CreateAsync(new ReceiptCreateRequest(w.WarehousePublicId, ReceiptTypes.Blind,
                Lines: new[] { new ReceiptLineRequest(w.Products[0].PublicId, 1m, TargetBinId: w.BinId) }, Confirm: true, ReceivingMode: ReceivingModes.Direct,
                ReceivedDate: date), default);
        }
        await ReceiveAsync(null);                  // hoy
        await ReceiveAsync(Today.AddDays(-1));     // con fecha de ayer, capturado DESPUÉS

        await using var q = w.Scope();
        var kardexId = await q.Db.ReportDefinitions.AsNoTracking()
            .Where(r => r.TenantId == w.TenantId && r.IsSystem && r.Name == "Kárdex de movimientos").Select(r => r.ReportDefinitionId).SingleAsync();
        var adjustments = await q.Db.ReportDefinitions.AsNoTracking()
            .SingleAsync(r => r.TenantId == w.TenantId && r.IsSystem && r.Name == "Ajustes de inventario");
        Assert.Equal(JsonSerializer.Serialize(SystemAnalyticsSeeder.AdjustmentsColumns), adjustments.ColumnsJson);
        Assert.Equal(SystemAnalyticsSeeder.EffectiveDateSort, adjustments.SortJson);

        var res = await q.Get<AnalyticsService>().RunReportAsync(kardexId, new ReportRunRequest(DateRangeModes.All, null, null, null, null), default);
        Assert.Equal("EffectiveAtUtc", res.Columns[0].Key);
        Assert.Equal("CreatedAtUtc", res.Columns[^1].Key);
        Assert.True(res.Rows.Count >= 2);
        var effective = res.Rows.Select(r => Convert.ToDateTime(r["EffectiveAtUtc"])).ToList();
        var created = res.Rows.Select(r => Convert.ToDateTime(r["CreatedAtUtc"])).ToList();
        for (var i = 1; i < effective.Count; i++) Assert.True(effective[i - 1] >= effective[i], "El Kárdex debe ir de la fecha efectiva más reciente a la más vieja.");
        // el último renglón es el recibo de ayer: fecha efectiva = ayer 23:59:59 de la compañía y es el movimiento registrado más tarde
        var endOfYesterday = LocalDay.StartOfDayUtc(Today, Pr).AddSeconds(-1);
        Assert.True(Math.Abs((effective[^1] - endOfYesterday).TotalSeconds) < 1, $"Fecha efectiva {effective[^1]:O}, se esperaba {endOfYesterday:O}.");
        Assert.Equal(created.Max(), created[^1]);
    }
}
