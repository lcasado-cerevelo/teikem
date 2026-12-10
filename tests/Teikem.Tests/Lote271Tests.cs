using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Teikem.Infrastructure.Wms;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 271 — reglas puras: los vendedores con sales.create y sales.offline en las plantillas del código (B) y la posición sugerida del acomodo (C:
/// preferida → última usada → nada).
/// </summary>
public sealed class Lote271RulesTests
{
    [Theory]
    [InlineData("Sales")]
    [InlineData("SalesOffice")]
    [InlineData("SalesSupervisor")]
    public void Every_seller_template_creates_orders_and_takes_them_offline(string role)
    {
        Assert.Contains(PermissionCatalog.SalesCreate, PermissionCatalog.RoleTemplates[role]);
        Assert.Contains(PermissionCatalog.SalesOffline, PermissionCatalog.RoleTemplates[role]);
    }

    [Theory]
    // preferida, preferida usable, última → posición, por qué
    [InlineData(7, true, 9, 7, PutawayTaskSuggestionRules.Preferred)]      // la preferida manda aunque haya una última
    [InlineData(7, false, 9, 9, PutawayTaskSuggestionRules.Last)]          // preferida inactiva o de otro almacén: la última
    [InlineData(null, false, 9, 9, PutawayTaskSuggestionRules.Last)]
    [InlineData(null, false, null, null, null)]                            // sin ninguna: nada
    [InlineData(7, false, null, null, null)]
    public void The_suggested_bin_is_preferred_then_last_then_nothing(int? preferred, bool usable, int? last, int? bin, string? by)
        => Assert.Equal((bin, by), PutawayTaskSuggestionRules.Pick(preferred, usable, last));
}

/// <summary>
/// Lote 271 contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER):
/// (B) la sección L271_SELLERS_CREATE_OFFLINE corre dos veces sin cambiar nada y agrega sales.create y sales.offline a las plantillas de ventas y a los roles
/// clonados activos con su nombre (solo agrega); (C) la tarea de acomodo trae la posición sugerida: nada sin historia, la última usada tras un acomodo, la preferida
/// cuando el producto la tiene en ese almacén, nunca una posición inactiva y nunca en una tarea cerrada. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote271SqlTests(RealOrdersFixture fx)
{
    private const string Marker = "(Lote 271) — Todos los vendedores con sales.create y sales.offline";

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 271 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    private static async Task<List<string>> RolesWithAsync(RealWorld w, string code)
    {
        var list = new List<string>();
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = $"""
            SELECT r.Name FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
            WHERE p.Code = '{code}' AND r.TenantId = {w.TenantId} ORDER BY r.Name
            """;
        await using var rd = await cmd.ExecuteReaderAsync();
        while (await rd.ReadAsync()) list.Add(rd.GetString(0));
        return list;
    }

    // ---------------------------------------------------------------- (B)

    [SqlServerFact]
    public async Task The_section_runs_twice_and_gives_create_and_offline_to_every_seller_role_already_cloned()
    {
        var w = await fx.NewWorldAsync("L271 sección", products: 0);
        await w.ExecAsync($"""
            INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                ({w.TenantId}, N'Sales', 0, 1), ({w.TenantId}, N'SalesSupervisor', 0, 1), ({w.TenantId}, N'WarehouseOperator', 0, 1),
                ({w.TenantId}, N'SalesOffice', 0, 0);   -- la oficina dada de baja: no se toca
            -- el supervisor clonado ya traía otro permiso y NO sales.create (como antes del lote): se le agrega sin quitarle nada
            INSERT dbo.RolePermission (RoleId, PermissionId)
            SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN dbo.Permission p ON p.Code = N'sales.pricelist' WHERE r.TenantId = {w.TenantId} AND r.Name = N'SalesSupervisor';
            DELETE dbo.AppliedMigration WHERE Code = 'L271_SELLERS_CREATE_OFFLINE';
            """);
        const string templates = """
            SELECT COUNT(*) FROM dbo.Role r JOIN dbo.RolePermission rp ON rp.RoleId = r.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
            WHERE r.TenantId IS NULL AND r.Name IN ('Sales', 'SalesOffice', 'SalesSupervisor') AND p.Code IN ('sales.create', 'sales.offline')
            """;
        var total = 0;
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
                var count = await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.RolePermission");
                if (run == 1) total = count;
                else Assert.Equal(total, count);   // la segunda corrida no agrega nada
            }
        }
        foreach (var code in new[] { "sales.create", "sales.offline" })
            Assert.Equal(new[] { "Sales", "SalesSupervisor" }, await RolesWithAsync(w, code));   // ni el de almacén ni el dado de baja
        Assert.Equal(new[] { "SalesSupervisor" }, await RolesWithAsync(w, "sales.pricelist"));   // no quita nada
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.AppliedMigration WHERE Code = 'L271_SELLERS_CREATE_OFFLINE'"));
        Assert.Equal(6, await w.ScalarAsync<int>(templates));   // las tres plantillas con los dos permisos
    }

    // ---------------------------------------------------------------- (C)

    [SqlServerFact]
    public async Task The_putaway_task_suggests_the_preferred_bin_then_the_last_used_then_nothing()
    {
        var w = await fx.NewWorldAsync("L271 acomodo", products: 1);
        var productId = w.Products[0].Id;
        int p2, p3;
        await using (var s = w.Scope())
        {
            var zone = await s.Db.WarehouseBins.AsNoTracking().Where(b => b.WarehouseBinId == w.BinId).Select(b => b.WarehouseZoneId).SingleAsync();
            var b2 = new WarehouseBin { WarehouseZoneId = zone, WarehouseId = w.WarehouseId, Code = "P-02", IsActive = true };
            var b3 = new WarehouseBin { WarehouseZoneId = zone, WarehouseId = w.WarehouseId, Code = "P-03", IsActive = true };
            s.Db.WarehouseBins.AddRange(b2, b3);
            await s.Db.SaveChangesAsync();
            (p2, p3) = (b2.WarehouseBinId, b3.WarehouseBinId);
        }

        async Task<int> NewTaskAsync()
        {
            await using var s = w.Scope();
            var t = await s.Get<WarehouseTaskWriter>().CreateAsync(new WarehouseTaskSpec(WarehouseTaskTypes.Putaway, w.WarehouseId, productId, 5m, FromBinId: w.BinId), default);
            return t.WarehouseTaskId;
        }
        async Task<WarehouseTaskDto> ReadAsync(int id)
        {
            await using var s = w.Scope();
            return await s.Get<WarehouseTaskService>().GetAsync(id, default);
        }
        async Task<WarehouseTaskDto> FromListAsync(int id)
        {
            await using var s = w.Scope();
            var page = await s.Get<WarehouseTaskService>().ListAsync(new WarehouseTaskQuery(w.WarehousePublicId, new[] { WarehouseTaskTypes.Putaway }), default);
            return page.Items.Single(t => t.Id == id);
        }

        // sin historia ni preferida: nada
        var first = await NewTaskAsync();
        var dto = await FromListAsync(first);
        Assert.Equal(((int?)null, (string?)null, (string?)null), (dto.SuggestedBinId, dto.SuggestedBinCode, dto.SuggestedBy));

        // se acomoda en P-02: la siguiente tarea sugiere P-02 (la última usada); la cerrada no lleva sugerencia
        await using (var s = w.Scope()) await s.Get<WarehouseTaskService>().CompleteAsync(first, new TaskCompleteRequest(p2, 5m), default);
        var second = await NewTaskAsync();
        dto = await FromListAsync(second);
        Assert.Equal((p2, "P-02", PutawayTaskSuggestionRules.Last), (dto.SuggestedBinId, dto.SuggestedBinCode, dto.SuggestedBy));
        Assert.Null((await ReadAsync(first)).SuggestedBy);

        // la última posición se da de baja: no se sugiere
        await w.ExecAsync($"UPDATE dbo.WarehouseBin SET IsActive = 0 WHERE WarehouseBinId = {p2}");
        Assert.Null((await ReadAsync(second)).SuggestedBinId);
        await w.ExecAsync($"UPDATE dbo.WarehouseBin SET IsActive = 1 WHERE WarehouseBinId = {p2}");

        // el producto tiene posición preferida en este almacén (P-03): esa manda
        await w.ExecAsync($"UPDATE dbo.Product SET PreferredWarehouseId = {w.WarehouseId}, PreferredBinId = {p3} WHERE ProductId = {productId}");
        dto = await ReadAsync(second);
        Assert.Equal((p3, "P-03", PutawayTaskSuggestionRules.Preferred), (dto.SuggestedBinId, dto.SuggestedBinCode, dto.SuggestedBy));

        // la preferida inactiva: vuelve la última usada
        await w.ExecAsync($"UPDATE dbo.WarehouseBin SET IsActive = 0 WHERE WarehouseBinId = {p3}");
        Assert.Equal((p2, PutawayTaskSuggestionRules.Last), ((await ReadAsync(second)).SuggestedBinId, (await ReadAsync(second)).SuggestedBy));
    }
}
