using Microsoft.Data.SqlClient;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 250 — la sección del lote de logistica-db-update.sql contra SQL Server REAL (se omite sin TEIKEM_TEST_SQLSERVER), sobre la base desechable de
/// <see cref="NotificationSqlFixture"/> (creada desde el modelo EF y sin FK). PrepareAsync deja la base «como antes del lote» (NumberSequence sin
/// PeriodKey y con el único viejo, sin TenantNumbering, los números angostos con sus únicos), siembra contadores y reclamaciones de dos compañías y corre
/// DOS veces los lotes GO de la sección. Después: los contadores siguen donde iban (PeriodKey ''), el contador CLAIM quedó tras la última reclamación,
/// el único nuevo, los CHECK, la tabla nueva y las columnas a NVARCHAR(40).
/// </summary>
public sealed class Lote250SqlTests(NotificationSqlFixture fx) : IClassFixture<NotificationSqlFixture>
{
    private const string TenantAName = "Compañía A numeración (sección 250)";
    private const string TenantBName = "Compañía B numeración (sección 250)";
    private static readonly SemaphoreSlim Gate = new(1, 1);
    // xunit crea una instancia por prueba: el estado de la preparación vive con la clase (una base por clase, la del fixture)
    private static bool _prepared;
    private static int _a, _b;

    private static async Task ExecAsync(SqlConnection c, string sql)
    {
        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        await cmd.ExecuteNonQueryAsync();
    }

    private static async Task<object?> ScalarAsync(SqlConnection c, string sql)
    {
        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        var v = await cmd.ExecuteScalarAsync();
        return v is DBNull ? null : v;
    }

    private async Task<SqlConnection> OpenAsync()
    {
        var c = new SqlConnection(fx.ConnectionString);
        await c.OpenAsync();
        return c;
    }

    private async Task PrepareAsync()
    {
        await Gate.WaitAsync();
        try
        {
            if (_prepared) return;
            _a = await fx.NewTenantAsync(TenantAName);
            _b = await fx.NewTenantAsync(TenantBName);
            await using var c = await OpenAsync();
            // la base como antes del lote (lo que EnsureCreated hizo desde el modelo EF de hoy se devuelve a la forma vieja)
            await ExecAsync(c, """
                IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_NumberSequence' AND object_id = OBJECT_ID('dbo.NumberSequence') AND is_unique_constraint = 0)
                    DROP INDEX UQ_NumberSequence ON dbo.NumberSequence;
                DECLARE @sql NVARCHAR(MAX) = N'';
                SELECT @sql += N'ALTER TABLE dbo.NumberSequence DROP CONSTRAINT ' + QUOTENAME(d.name) + N';'
                  FROM sys.default_constraints d JOIN sys.columns col ON col.object_id = d.parent_object_id AND col.column_id = d.parent_column_id
                  WHERE d.parent_object_id = OBJECT_ID('dbo.NumberSequence') AND col.name = 'PeriodKey';
                EXEC sp_executesql @sql;
                IF COL_LENGTH('dbo.NumberSequence', 'PeriodKey') IS NOT NULL ALTER TABLE dbo.NumberSequence DROP COLUMN PeriodKey;
                ALTER TABLE dbo.NumberSequence ADD CONSTRAINT UQ_NumberSequence UNIQUE (TenantId, Kind, ClientId);
                ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL','EXITNOTICE','ASN','ACCTPURCH','ACCTDISP','RECEIPTGROUP','KITASSEMBLY','KITDISASSEMBLY'));
                IF OBJECT_ID(N'dbo.TenantNumbering', N'U') IS NOT NULL DROP TABLE dbo.TenantNumbering;
                DROP INDEX UX_Claim_Number ON dbo.Claim;
                ALTER TABLE dbo.Claim ALTER COLUMN Number NVARCHAR(30) NOT NULL;
                CREATE UNIQUE INDEX UX_Claim_Number ON dbo.Claim (TenantId, Number);
                DROP INDEX UX_SalesReturn_Number ON dbo.SalesReturn;
                ALTER TABLE dbo.SalesReturn ALTER COLUMN Number NVARCHAR(30) NOT NULL;
                CREATE UNIQUE INDEX UX_SalesReturn_Number ON dbo.SalesReturn (TenantId, Number);
                DROP INDEX UX_CreditNote_Number ON dbo.CreditNote;
                ALTER TABLE dbo.CreditNote ALTER COLUMN CreditNumber NVARCHAR(30) NOT NULL;
                CREATE UNIQUE INDEX UX_CreditNote_Number ON dbo.CreditNote (TenantId, CreditNumber);
                DROP INDEX UQ_ExitNotice_Number ON dbo.ExitNotice;
                ALTER TABLE dbo.ExitNotice ALTER COLUMN Number VARCHAR(40) NOT NULL;
                ALTER TABLE dbo.ExitNotice ADD CONSTRAINT UQ_ExitNotice_Number UNIQUE (TenantId, Number);
                IF NOT EXISTS (SELECT 1 FROM sys.default_constraints d JOIN sys.columns col ON col.object_id = d.parent_object_id AND col.column_id = d.parent_column_id
                               WHERE d.parent_object_id = OBJECT_ID('dbo.LookupCode') AND col.name = 'CreatedAtUtc')
                    ALTER TABLE dbo.LookupCode ADD CONSTRAINT DF_LookupCode_CreatedAtUtc_L250Test DEFAULT SYSUTCDATETIME() FOR CreatedAtUtc;
                """);
            // contadores y reclamaciones de antes del lote
            await ExecAsync(c, $"""
                INSERT dbo.NumberSequence (TenantId, Kind, ClientId, NextValue) VALUES
                    ({_a}, 'PURCHASE', NULL, 42), ({_a}, 'ORDER', 900001, 99), ({_a}, 'PACKBATCH', NULL, 1234), ({_b}, 'SALESORDER', NULL, 7);
                INSERT dbo.Claim (PublicId, TenantId, Number, TransportOrderId, ClientId, StatusCodeId, Description, IsActive, CreatedAtUtc) VALUES
                    (NEWID(), {_a}, N'RCL-00003', 1, 900001, 1, N'x', 1, SYSUTCDATETIME()),
                    (NEWID(), {_a}, N'RCL-00012', 1, 900001, 1, N'x', 1, SYSUTCDATETIME());
                INSERT dbo.ExitNotice (PublicId, TenantId, Number, WarehouseId, ClientId, RequestedDate, StatusCodeId, CreatedAtUtc) VALUES
                    (NEWID(), {_a}, 'SAL-00001', 1, 900001, '2026-12-01', 1, SYSUTCDATETIME());
                """);
            // dos corridas: la segunda no hace nada ni falla
            foreach (var _ in new[] { 1, 2 })
                foreach (var batch in Lote248SqlTests.Batches(NumberDocumentCatalogTests.Section()))
                    await ExecAsync(c, batch);
            _prepared = true;
        }
        finally { Gate.Release(); }
    }

    [SqlServerFact]
    public async Task The_existing_counters_stay_where_they_were_and_claim_continues_after_the_last_claim()
    {
        await PrepareAsync();
        await using var c = await OpenAsync();
        Assert.Equal(42L, await ScalarAsync(c, $"SELECT NextValue FROM dbo.NumberSequence WHERE TenantId = {_a} AND Kind = 'PURCHASE' AND ClientId IS NULL AND PeriodKey = ''"));
        Assert.Equal(99L, await ScalarAsync(c, $"SELECT NextValue FROM dbo.NumberSequence WHERE TenantId = {_a} AND Kind = 'ORDER' AND ClientId = 900001 AND PeriodKey = ''"));
        Assert.Equal(1234L, await ScalarAsync(c, $"SELECT NextValue FROM dbo.NumberSequence WHERE TenantId = {_a} AND Kind = 'PACKBATCH' AND PeriodKey = ''"));
        Assert.Equal(7L, await ScalarAsync(c, $"SELECT NextValue FROM dbo.NumberSequence WHERE TenantId = {_b} AND Kind = 'SALESORDER' AND PeriodKey = ''"));
        Assert.Equal(0, (int)(await ScalarAsync(c, $"SELECT COUNT(*) FROM dbo.NumberSequence WHERE TenantId = {_a} AND PeriodKey <> ''"))!);   // (la compañía B recibe filas de período en otra prueba)
        // CLAIM: tras RCL-00012 (dos corridas: no se mueve), y nada para la compañía sin reclamaciones
        Assert.Equal(13L, await ScalarAsync(c, $"SELECT NextValue FROM dbo.NumberSequence WHERE TenantId = {_a} AND Kind = 'CLAIM' AND ClientId IS NULL AND PeriodKey = ''"));
        Assert.Equal(0, (int)(await ScalarAsync(c, $"SELECT COUNT(*) FROM dbo.NumberSequence WHERE TenantId = {_b} AND Kind = 'CLAIM'"))!);
    }

    [SqlServerFact]
    public async Task The_unique_includes_the_period_and_the_checks_hold()
    {
        await PrepareAsync();
        await using var c = await OpenAsync();
        // otra fila del mismo contador en otro período: vale; la misma dos veces: 2627
        await ExecAsync(c, $"INSERT dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue) VALUES ({_b}, 'SALESORDER', NULL, '2026', 1)");
        var dup = await Assert.ThrowsAsync<SqlException>(() => ExecAsync(c, $"INSERT dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue) VALUES ({_b}, 'SALESORDER', NULL, '2026', 5)"));
        Assert.Equal(2627, dup.Number);
        // clave de período mal formada y tipo desconocido: 547
        var badKey = await Assert.ThrowsAsync<SqlException>(() => ExecAsync(c, $"INSERT dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue) VALUES ({_b}, 'SALESORDER', NULL, '20AB', 1)"));
        Assert.Equal(547, badKey.Number);
        var badKind = await Assert.ThrowsAsync<SqlException>(() => ExecAsync(c, $"INSERT dbo.NumberSequence (TenantId, Kind, ClientId, PeriodKey, NextValue) VALUES ({_b}, 'NOPE', NULL, '', 1)"));
        Assert.Equal(547, badKind.Number);
        // la tabla nueva: único por compañía y documento, y el reinicio solo NEVER/YEAR/MONTH/DAY
        await ExecAsync(c, $"INSERT dbo.TenantNumbering (TenantId, Kind, Pattern, ResetPeriod) VALUES ({_b}, 'SALESORDER', N'OV-{{yyyy}}-#####', 'YEAR')");
        var dupRow = await Assert.ThrowsAsync<SqlException>(() => ExecAsync(c, $"INSERT dbo.TenantNumbering (TenantId, Kind, Pattern) VALUES ({_b}, 'SALESORDER', N'OV-#####')"));
        Assert.Equal(2627, dupRow.Number);
        var badReset = await Assert.ThrowsAsync<SqlException>(() => ExecAsync(c, $"INSERT dbo.TenantNumbering (TenantId, Kind, Pattern, ResetPeriod) VALUES ({_b}, 'PURCHASE', N'PO-#####', 'WEEK')"));
        Assert.Equal(547, badReset.Number);
        Assert.Equal("NEVER", await ScalarAsync(c, $"INSERT dbo.TenantNumbering (TenantId, Kind, Pattern) OUTPUT INSERTED.ResetPeriod VALUES ({_b}, 'PURCHASE', N'PO-#####')"));
        Assert.Equal("TENANT_NUMBERING", await ScalarAsync(c, "SELECT InternalCode FROM dbo.LookupCode WHERE Entity = N'EntityType' AND InternalCode = N'TENANT_NUMBERING'"));
    }

    [SqlServerFact]
    public async Task The_numbers_widen_to_nvarchar_40_keeping_their_unique_and_data()
    {
        await PrepareAsync();
        await using var c = await OpenAsync();
        foreach (var (table, column) in new[] { ("ExitNotice", "Number"), ("SalesReturn", "Number"), ("Claim", "Number"), ("CreditNote", "CreditNumber") })
        {
            Assert.Equal("nvarchar", await ScalarAsync(c, $"SELECT TYPE_NAME(system_type_id) FROM sys.columns WHERE object_id = OBJECT_ID('dbo.{table}') AND name = '{column}'"));
            Assert.Equal((short)80, await ScalarAsync(c, $"SELECT max_length FROM sys.columns WHERE object_id = OBJECT_ID('dbo.{table}') AND name = '{column}'"));
        }
        Assert.Equal("SAL-00001", await ScalarAsync(c, $"SELECT Number FROM dbo.ExitNotice WHERE TenantId = {_a}"));
        var dupNotice = await Assert.ThrowsAsync<SqlException>(() => ExecAsync(c, $"INSERT dbo.ExitNotice (PublicId, TenantId, Number, WarehouseId, ClientId, RequestedDate, StatusCodeId, CreatedAtUtc) VALUES (NEWID(), {_a}, N'SAL-00001', 1, 900001, '2026-12-01', 1, SYSUTCDATETIME())"));
        Assert.Equal(2627, dupNotice.Number);
        var forty = new string('9', 36);
        await ExecAsync(c, $"INSERT dbo.Claim (PublicId, TenantId, Number, TransportOrderId, ClientId, StatusCodeId, Description, IsActive, CreatedAtUtc) VALUES (NEWID(), {_b}, N'RCL-{forty}', 1, 900001, 1, N'x', 1, SYSUTCDATETIME())");
        var dupClaim = await Assert.ThrowsAsync<SqlException>(() => ExecAsync(c, $"INSERT dbo.Claim (PublicId, TenantId, Number, TransportOrderId, ClientId, StatusCodeId, Description, IsActive, CreatedAtUtc) VALUES (NEWID(), {_a}, N'RCL-00012', 1, 900001, 1, N'x', 1, SYSUTCDATETIME())"));
        Assert.Equal(2601, dupClaim.Number);
    }
}
