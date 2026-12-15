using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Analytics;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Analytics;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (pendiente del 2026-12-11, «ventas del vendedor» punto 2) — reglas puras del permiso sales.viewall: de quién es una orden (vendedor o quien la capturó),
/// a quién se acota la vista y qué plantillas traen el permiso (todas las que ven ventas menos «Sales»).
/// </summary>
public sealed class SalesViewAllRulesTests
{
    private static SalesOrder Order(int? seller = null, int? created = null, int? requested = null) => new() { SellerUserId = seller, CreatedBy = created, RequestedBy = requested };

    [Theory]
    [InlineData(7, null, null, true)]     // es el vendedor de la orden
    [InlineData(null, 7, null, true)]     // la capturó (borrador sin vendedor escogido)
    [InlineData(null, null, 7, true)]     // la pidió (RequestedBy)
    [InlineData(9, 7, 7, true)]           // la capturó para otro vendedor: la ven los dos
    [InlineData(7, 9, 9, true)]           // la capturó otro (la oficina) a su nombre
    [InlineData(9, 9, 9, false)]          // de otro
    [InlineData(null, null, null, false)] // «Sin vendedor» y sin quién la capturó
    public void An_order_belongs_to_its_seller_and_to_whoever_captured_it(int? seller, int? created, int? requested, bool owned)
    {
        var o = Order(seller, created, requested);
        Assert.Equal(owned, SalesOrderOwnershipRules.IsOwnedBy(o, 7));
        Assert.Equal(owned, SalesOrderOwnershipRules.OwnedBy(7).Compile()(o));   // la expresión de EF dice lo mismo
    }

    [Theory]
    [InlineData(7, false, false, 7)]      // vendedor sin el permiso: solo las suyas
    [InlineData(7, true, false, null)]    // con sales.viewall: todas
    [InlineData(7, false, true, null)]    // administrador de la plataforma: todas
    [InlineData(null, false, false, null)] // un proceso del sistema (sin persona): todas
    public void Only_a_person_without_the_permission_is_restricted(int? user, bool canViewAll, bool platformAdmin, int? expected)
        => Assert.Equal(expected, SalesOrderOwnershipRules.RestrictTo(user, canViewAll, platformAdmin));

    [Fact]
    public void Every_template_that_sees_sales_sees_all_sellers_except_the_seller()
    {
        Assert.DoesNotContain(PermissionCatalog.SalesViewAll, PermissionCatalog.RoleTemplates["Sales"]);
        foreach (var role in new[] { "SalesOffice", "SalesSupervisor", "WarehouseOperator", "TenantAdmin" })
            Assert.Contains(PermissionCatalog.SalesViewAll, PermissionCatalog.RoleTemplates[role]);
        foreach (var (name, codes) in PermissionCatalog.RoleTemplates.Where(r => r.Key != "Sales" && r.Value.Contains(PermissionCatalog.SalesView)))
            Assert.True(codes.Contains(PermissionCatalog.SalesViewAll), $"La plantilla {name} ve ventas y no trae sales.viewall.");
    }

    [Fact]
    public void The_permission_is_in_the_catalog_in_sales_and_implies_entering_sales()
    {
        var def = Assert.Single(PermissionCatalog.All, p => p.Code == PermissionCatalog.SalesViewAll);
        Assert.Equal(("BILLING", "Ver las ventas de todos los vendedores", "View the sales of all sellers"), (def.Category, def.LabelEs, def.LabelEn));
        Assert.True(PermissionDisplayOrder.IndexOf(PermissionCatalog.SalesViewAll) == PermissionDisplayOrder.IndexOf(PermissionCatalog.SalesView) + 1);
        var set = new HashSet<string> { PermissionCatalog.SalesViewAll };
        PermissionCatalog.ExpandImplied(set);
        Assert.Contains(PermissionCatalog.SalesView, set);
    }
}

/// <summary>
/// 2026-12-15 — sales.viewall contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; base desechable que se borra al
/// terminar; se omite sin TEIKEM_TEST_SQLSERVER): el vendedor sin el permiso solo ve, busca y suma sus órdenes (lista, detalle 404, búsqueda global, fuentes de datos,
/// Pulso); la oficina con el permiso las ve todas; la sección D20261215_SALES_VIEWALL corre dos veces, se lo da a todo rol activo con sales.view menos «Sales» y no
/// quita nada. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesViewAllSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "2026-12-15 — El vendedor solo ve SUS ventas";

    private static async Task GrantAsync(RealWorld w, int userId, params string[] codes)
    {
        foreach (var code in codes)
            await w.ExecAsync($"INSERT dbo.UserPermission (UserId, TenantId, PermissionId) SELECT {userId}, {w.TenantId}, PermissionId FROM dbo.Permission WHERE Code = '{code}'");
    }

    /// <summary>Tres órdenes solicitadas: una capturada por el vendedor (sin vendedor), una a nombre del vendedor (capturada por la oficina) y una ajena.</summary>
    private static async Task<(int Seller, int Office, Guid Captured, Guid AsSeller, Guid Other)> WorldAsync(RealWorld w)
    {
        var seller = await w.AddUserAsync("vendedor");
        var office = await w.AddUserAsync("oficina");
        await GrantAsync(w, seller, PermissionCatalog.SalesView, PermissionCatalog.SalesCreate, PermissionCatalog.PulseSales);
        await GrantAsync(w, office, PermissionCatalog.SalesView, PermissionCatalog.SalesViewAll, PermissionCatalog.PulseSales);
        var captured = (await w.OrderAsync((0, 1m))).PublicId;
        var asSeller = (await w.OrderAsync((0, 1m))).PublicId;
        var other = (await w.OrderAsync((1, 1m))).PublicId;
        await w.ExecAsync($"""
            UPDATE dbo.SalesOrder SET CreatedBy = {seller}, RequestedBy = {seller}, SellerUserId = NULL WHERE PublicId = '{captured}';
            UPDATE dbo.SalesOrder SET CreatedBy = {w.UserId}, RequestedBy = {w.UserId}, SellerUserId = {seller} WHERE PublicId = '{asSeller}';
            UPDATE dbo.SalesOrder SET CreatedBy = {w.UserId}, RequestedBy = {w.UserId}, SellerUserId = NULL WHERE PublicId = '{other}';
            """);
        return (seller, office, captured, asSeller, other);
    }

    private static async Task<List<Guid>> ListAsync(RealWorld w, int userId)
    {
        await using var s = w.Scope(userId, platformAdmin: false);
        var svc = s.Get<SalesOrderService>();
        var page = await svc.ListAsync(null, null, null, false, null, null, 0, 50, default, ownerUserId: await svc.VisibleOwnerAsync(default));
        Assert.Equal(page.Items.Count, page.Total);   // el total también va acotado
        return page.Items.Select(i => i.PublicId).ToList();
    }

    private static async Task<int> RowsAsync(RealWorld w, int userId, string source)
    {
        await using var s = w.Scope(userId, platformAdmin: false);
        var src = s.Get<IEnumerable<IDataSource>>().Single(d => d.Key == source);
        return (await src.LoadAsync(new DataQuery(), default)).Count;
    }

    [SqlServerFact]
    public async Task The_seller_without_the_permission_sees_lists_and_opens_only_his_orders()
    {
        var w = await fx.NewWorldAsync("Ventas del vendedor: lista");
        var (seller, office, captured, asSeller, other) = await WorldAsync(w);

        Assert.Equal(new[] { captured, asSeller }.OrderBy(g => g), (await ListAsync(w, seller)).OrderBy(g => g));
        Assert.Equal(new[] { captured, asSeller, other }.OrderBy(g => g), (await ListAsync(w, office)).OrderBy(g => g));

        // el detalle de una ajena es 404, igual que una de otra compañía; la propia y, con el permiso, cualquiera, se abren
        await using (var s = w.Scope(seller, platformAdmin: false))
        {
            var svc = s.Get<SalesOrderService>();
            var ex = await Assert.ThrowsAsync<NotFoundException>(() => svc.GetVisibleAsync(other, default));
            Assert.Equal("Orden de venta no encontrada.", ex.Message);
            await Assert.ThrowsAsync<NotFoundException>(() => svc.EnsureVisibleAsync(other, default));
            Assert.Equal(asSeller, (await svc.GetVisibleAsync(asSeller, default)).PublicId);
            Assert.Equal(other, (await svc.GetAsync(other, default)).PublicId);   // los servicios internos (despacho, correo…) no se acotan
        }
        await using (var s = w.Scope(office, platformAdmin: false))
            Assert.Equal(other, (await s.Get<SalesOrderService>().GetVisibleAsync(other, default)).PublicId);
    }

    [SqlServerFact]
    public async Task Search_data_sources_and_the_pulse_count_only_his_orders()
    {
        var w = await fx.NewWorldAsync("Ventas del vendedor: búsqueda");
        var (seller, office, captured, asSeller, other) = await WorldAsync(w);
        var number = await w.ScalarAsync<string>($"SELECT Number FROM dbo.SalesOrder WHERE PublicId = '{other}'");
        var prefix = number[..2];

        async Task<List<string>> SearchAsync(int userId)
        {
            await using var s = w.Scope(userId, platformAdmin: false);
            var r = await s.Get<GlobalSearchService>().SearchAsync(prefix, default);
            return r.Hits.Where(h => h.Type == GlobalSearchService.TypeSalesOrder).Select(h => h.Id).ToList();
        }
        var mine = await SearchAsync(seller);
        Assert.Equal(2, mine.Count);
        Assert.DoesNotContain(other.ToString(), mine);
        Assert.Equal(3, (await SearchAsync(office)).Count);

        // vistas, indicadores y gráficos: órdenes, líneas y lo vendido
        Assert.Equal((2, 3), (await RowsAsync(w, seller, SalesCodes.EntityType), await RowsAsync(w, office, SalesCodes.EntityType)));
        Assert.Equal((2, 3), (await RowsAsync(w, seller, EntityTypes.SalesOrderLine), await RowsAsync(w, office, EntityTypes.SalesOrderLine)));
        Assert.Equal((2, 3), (await RowsAsync(w, seller, FinanceAnalyticsRules.SalesRevenueSource), await RowsAsync(w, office, FinanceAnalyticsRules.SalesRevenueSource)));
        Assert.Equal((0, 0), (await RowsAsync(w, seller, SalesChangeCodes.EntityType), await RowsAsync(w, office, SalesChangeCodes.EntityType)));

        // el Pulso: pedidos de hoy y su monto
        async Task<(int Count, decimal Amount)> PulseAsync(int userId)
        {
            await using var s = w.Scope(userId, platformAdmin: false);
            var p = await s.Get<SalesPulseService>().GetAsync(default);
            return (p.OrdersToday, p.OrdersTodayAmount);
        }
        var (sellerCount, sellerAmount) = await PulseAsync(seller);
        var (officeCount, officeAmount) = await PulseAsync(office);
        Assert.Equal((2, 3), (sellerCount, officeCount));
        Assert.True(sellerAmount < officeAmount);
    }

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección de sales.viewall en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static List<string> Batches(string section)
        => Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline).Select(b => b.Trim())
            .Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();

    private static async Task<List<string>> RolesWithAsync(RealWorld w, string code, bool templates = false)
    {
        var list = new List<string>();
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        await using var cmd = c.CreateCommand();
        cmd.CommandText = $"""
            SELECT r.Name FROM dbo.RolePermission rp JOIN dbo.Role r ON r.RoleId = rp.RoleId JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
            WHERE p.Code = '{code}' AND {(templates ? "r.TenantId IS NULL" : $"r.TenantId = {w.TenantId}")} ORDER BY r.Name
            """;
        await using var rd = await cmd.ExecuteReaderAsync();
        while (await rd.ReadAsync()) list.Add(rd.GetString(0));
        return list;
    }

    [SqlServerFact]
    public async Task The_section_runs_twice_and_gives_the_permission_to_every_role_that_sees_sales_except_the_seller()
    {
        Assert.DoesNotContain("DELETE", Section(), StringComparison.OrdinalIgnoreCase);
        var w = await fx.NewWorldAsync("Ventas del vendedor: sección", products: 0);
        await w.ExecAsync($"""
            INSERT dbo.Role (TenantId, Name, IsSystem, IsActive) VALUES
                ({w.TenantId}, N'Sales', 0, 1), ({w.TenantId}, N'SalesOffice', 0, 1), ({w.TenantId}, N'Bodega', 0, 1), ({w.TenantId}, N'Driver', 0, 1),
                ({w.TenantId}, N'SalesSupervisor', 0, 0);   -- el supervisor dado de baja: no se toca
            -- el vendedor y una bodega propia ven ventas; el chofer no
            INSERT dbo.RolePermission (RoleId, PermissionId)
            SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN dbo.Permission p ON p.Code = N'sales.view' WHERE r.TenantId = {w.TenantId} AND r.Name IN (N'Sales', N'Bodega');
            INSERT dbo.RolePermission (RoleId, PermissionId)
            SELECT r.RoleId, p.PermissionId FROM dbo.Role r JOIN dbo.Permission p ON p.Code = N'orders.view' WHERE r.TenantId = {w.TenantId} AND r.Name = N'Driver';
            DELETE dbo.AppliedMigration WHERE Code = 'D20261215_SALES_VIEWALL';
            """);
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
        Assert.Equal(new[] { "Bodega", "SalesOffice" }, await RolesWithAsync(w, PermissionCatalog.SalesViewAll));   // ni el vendedor, ni el chofer, ni el dado de baja
        Assert.Equal(new[] { "Bodega", "Sales" }, await RolesWithAsync(w, PermissionCatalog.SalesView));   // no quita nada
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.AppliedMigration WHERE Code = 'D20261215_SALES_VIEWALL'"));
        var templates = await RolesWithAsync(w, PermissionCatalog.SalesViewAll, templates: true);
        Assert.DoesNotContain("Sales", templates);
        foreach (var t in new[] { "SalesOffice", "SalesSupervisor", "WarehouseOperator", "TenantAdmin" }) Assert.Contains(t, templates);
    }
}
