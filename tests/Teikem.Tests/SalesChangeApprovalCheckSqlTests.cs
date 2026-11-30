using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 249 — los CHECK de la segunda aprobación (CK_Tenant_SalesChangeApproval y CK_Client_SalesChangeApproval) en la base REAL armada con los tres scripts de producción (se omite sin
/// TEIKEM_TEST_SQLSERVER). La definición se corrigió con ISNULL: sin ella, «ABOVE_AMOUNT» con el monto NULL daba UNKNOWN y SQL Server lo dejaba pasar (un CHECK solo rechaza un FALSE).
/// Aquí se prueba que SQL rechaza el modo ABOVE_AMOUNT sin monto (NULL, 0 y negativo) en la compañía y en el cliente, que los demás casos válidos se guardan, que el servicio lo frena antes
/// con el mensaje exacto, y que correr otra vez la sección del lote (idempotente) no cambia nada.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesChangeApprovalCheckSqlTests(RealOrdersFixture fx)
{
    private static async Task<int> ErrorAsync(RealWorld w, string sql)
    {
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        try { await cmd.ExecuteNonQueryAsync(); return 0; }
        catch (SqlException e) { return e.Number; }
    }

    private static Task<int> TenantAsync(RealWorld w, string mode, string amount)
        => ErrorAsync(w, $"UPDATE dbo.Tenant SET SalesChangeApprovalMode = N'{mode}', SalesChangeApprovalAmount = {amount} WHERE TenantId = {w.TenantId}");

    private static Task<int> ClientAsync(RealWorld w, string? mode, string amount)
        => ErrorAsync(w, $"UPDATE dbo.Client SET SalesChangeApprovalMode = {(mode is null ? "NULL" : $"N'{mode}'")}, SalesChangeApprovalAmount = {amount} WHERE ClientId = {w.ClientId}");

    [SqlServerFact]
    public async Task The_company_check_refuses_ABOVE_AMOUNT_without_a_positive_amount_and_accepts_the_valid_combinations()
    {
        var w = await fx.NewWorldAsync("CHECK de la compañía", products: 1);
        Assert.Contains("ISNULL", await w.ScalarAsync<string>("SELECT definition FROM sys.check_constraints WHERE name = 'CK_Tenant_SalesChangeApproval'"), StringComparison.OrdinalIgnoreCase);

        Assert.Equal(547, await TenantAsync(w, "ABOVE_AMOUNT", "NULL"));   // el caso que el CHECK sin ISNULL dejaba pasar
        Assert.Equal(547, await TenantAsync(w, "ABOVE_AMOUNT", "0"));
        Assert.Equal(547, await TenantAsync(w, "ABOVE_AMOUNT", "-5"));
        Assert.Equal(547, await TenantAsync(w, "SOMETIMES", "NULL"));
        Assert.Equal(515, await ErrorAsync(w, $"UPDATE dbo.Tenant SET SalesChangeApprovalMode = NULL WHERE TenantId = {w.TenantId}"));   // NOT NULL
        Assert.Equal("NONE", await w.ScalarAsync<string>($"SELECT SalesChangeApprovalMode FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));   // nada se guardó

        Assert.Equal(0, await TenantAsync(w, "ABOVE_AMOUNT", "0.01"));
        Assert.Equal(0, await TenantAsync(w, "ABOVE_AMOUNT", "500"));
        Assert.Equal(0, await TenantAsync(w, "ALWAYS", "NULL"));
        Assert.Equal(0, await TenantAsync(w, "ALWAYS", "250"));   // el monto sobra pero no estorba
        Assert.Equal(0, await TenantAsync(w, "NONE", "NULL"));
    }

    [SqlServerFact]
    public async Task The_client_check_refuses_ABOVE_AMOUNT_without_a_positive_amount_and_lets_NULL_inherit_from_the_company()
    {
        var w = await fx.NewWorldAsync("CHECK del cliente", products: 1);
        Assert.Contains("ISNULL", await w.ScalarAsync<string>("SELECT definition FROM sys.check_constraints WHERE name = 'CK_Client_SalesChangeApproval'"), StringComparison.OrdinalIgnoreCase);

        Assert.Equal(547, await ClientAsync(w, "ABOVE_AMOUNT", "NULL"));
        Assert.Equal(547, await ClientAsync(w, "ABOVE_AMOUNT", "0"));
        Assert.Equal(547, await ClientAsync(w, "ABOVE_AMOUNT", "-1"));
        Assert.Equal(547, await ClientAsync(w, "SOMETIMES", "NULL"));
        Assert.Null(await w.ScalarAsync<string?>($"SELECT SalesChangeApprovalMode FROM dbo.Client WHERE ClientId = {w.ClientId}"));   // hereda: nada se guardó

        Assert.Equal(0, await ClientAsync(w, null, "NULL"));          // NULL = hereda de la compañía
        Assert.Equal(0, await ClientAsync(w, "ABOVE_AMOUNT", "100"));
        Assert.Equal(0, await ClientAsync(w, "ALWAYS", "NULL"));
        Assert.Equal(0, await ClientAsync(w, "NONE", "NULL"));
    }

    [SqlServerFact]
    public async Task The_service_stops_a_missing_or_invalid_amount_before_the_database_and_never_saves_it()
    {
        var w = await fx.NewWorldAsync("CHECK por el servicio", products: 1);
        await using var s = w.Scope();
        var svc = s.Get<SalesOrderChangeService>();

        var noAmount = await Assert.ThrowsAsync<ValidationException>(() => svc.UpdateSettingsAsync(new SalesChangeSettingsRequest(ApprovalMode: "ABOVE_AMOUNT"), default));
        Assert.Equal(SalesOrderChangeService.SettingsAmountRequired, noAmount.Message);
        var zero = await Assert.ThrowsAsync<ValidationException>(() => svc.UpdateSettingsAsync(new SalesChangeSettingsRequest("ABOVE_AMOUNT", 0m), default));
        Assert.Equal(SalesOrderChangeService.SettingsAmountRequired, zero.Message);
        var decimals = await Assert.ThrowsAsync<ValidationException>(() => svc.UpdateSettingsAsync(new SalesChangeSettingsRequest("ABOVE_AMOUNT", 10.123m), default));
        Assert.Equal(SalesOrderChangeService.SettingsAmountDecimals, decimals.Message);
        var bad = await Assert.ThrowsAsync<ValidationException>(() => svc.UpdateSettingsAsync(new SalesChangeSettingsRequest("A_VECES"), default));
        Assert.Equal(SalesOrderChangeService.SettingsModeInvalid, bad.Message);
        s.Db.ChangeTracker.Clear();
        Assert.Equal("NONE", await w.ScalarAsync<string>($"SELECT SalesChangeApprovalMode FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));

        var clientNoAmount = await Assert.ThrowsAsync<ValidationException>(() => svc.UpdateClientSettingsAsync(w.ClientPublicId, new SalesClientChangeSettingsRequest("ABOVE_AMOUNT"), default));
        Assert.Equal(SalesOrderChangeService.SettingsAmountRequired, clientNoAmount.Message);
        s.Db.ChangeTracker.Clear();
        Assert.Null(await w.ScalarAsync<string?>($"SELECT SalesChangeApprovalMode FROM dbo.Client WHERE ClientId = {w.ClientId}"));

        // y lo válido llega a SQL y se guarda
        var ok = await svc.UpdateSettingsAsync(new SalesChangeSettingsRequest("ABOVE_AMOUNT", 250.50m), default);
        Assert.Equal(("ABOVE_AMOUNT", 250.50m), (ok.ApprovalMode, ok.ApprovalAmount));
        Assert.Equal(250.50m, await w.ScalarAsync<decimal>($"SELECT SalesChangeApprovalAmount FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));
        // pasar a otro modo borra el monto (el servicio lo limpia)
        await svc.UpdateSettingsAsync(new SalesChangeSettingsRequest("ALWAYS"), default);
        Assert.Null(await w.ScalarAsync<decimal?>($"SELECT SalesChangeApprovalAmount FROM dbo.Tenant WHERE TenantId = {w.TenantId}"));
    }

    [SqlServerFact]
    public async Task Running_the_lote_249_section_again_on_the_real_database_changes_nothing_and_keeps_the_checks()
    {
        var w = await fx.NewWorldAsync("CHECK tras otra corrida", products: 1);
        var definition = async (string name) => await w.ScalarAsync<string>($"SELECT definition FROM sys.check_constraints WHERE name = '{name}'");
        var tenantBefore = await definition("CK_Tenant_SalesChangeApproval");
        var clientBefore = await definition("CK_Client_SalesChangeApproval");
        var rowsBefore = await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.StatusCode) + (SELECT COUNT(*) FROM dbo.LookupCode) + (SELECT COUNT(*) FROM dbo.Permission) + (SELECT COUNT(*) FROM dbo.RolePermission)");

        var batches = Regex.Split(SalesOrderChangeSqlTests.Section(), @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim()).Where(b => b.Length > 0).ToList();
        await using (var c = new SqlConnection(w.ConnectionString))
        {
            await c.OpenAsync();
            foreach (var _ in new[] { 1, 2 })
                foreach (var batch in batches)
                {
                    await using var cmd = c.CreateCommand();
                    cmd.CommandText = batch;
                    await cmd.ExecuteNonQueryAsync();
                }
        }

        Assert.Equal(tenantBefore, await definition("CK_Tenant_SalesChangeApproval"));
        Assert.Equal(clientBefore, await definition("CK_Client_SalesChangeApproval"));
        Assert.Equal(rowsBefore, await w.ScalarAsync<int>("SELECT (SELECT COUNT(*) FROM dbo.StatusCode) + (SELECT COUNT(*) FROM dbo.LookupCode) + (SELECT COUNT(*) FROM dbo.Permission) + (SELECT COUNT(*) FROM dbo.RolePermission)"));
        Assert.Equal(547, await TenantAsync(w, "ABOVE_AMOUNT", "NULL"));
        Assert.Equal(547, await ClientAsync(w, "ABOVE_AMOUNT", "NULL"));
    }
}
