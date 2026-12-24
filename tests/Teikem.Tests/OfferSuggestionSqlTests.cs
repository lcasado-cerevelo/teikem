using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Seeding;
using Teikem.Infrastructure.Services;
using Xunit;
using T = Teikem.Domain.Sales.OfferSuggestionTypes;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-23 — sugerencias de ofertas contra SQL Server REAL (la base desechable de RealOrdersFixture: los tres scripts de Diseño/ y el DI real): la sección de
/// logistica-db-update.sql corrida dos veces más, el cálculo con datos sembrados (historial, lotes, órdenes de venta, departamentos), descartar y restaurar, los criterios y
/// la oferta en borrador. Datos INVENTADOS.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class OfferSuggestionSqlTests(RealOrdersFixture fx)
{
    /// <summary>
    /// 4 productos (MED-1 a MED-4, precio 10/20/30/40, costo 5/10/15/39.50, 50 de cada uno) creados «hace más de un año», y un historial que empieza hace 364 días: MED-1 y MED-2
    /// se vendieron hace 100 días (sin movimiento), MED-3 se vende todas las semanas. MED-1 es de «Carnicería › Res» y MED-2 de «Carnicería»; los demás, sin categoría.
    /// </summary>
    private async Task<(RealWorld W, int Meat, int Beef)> WorldAsync(string name)
    {
        var w = await fx.NewWorldAsync(name, products: 4);
        await w.ExecAsync($"UPDATE dbo.AuditLog SET CreatedAtUtc = DATEADD(DAY, -500, CreatedAtUtc) WHERE TenantId = {w.TenantId}");
        await w.ExecAsync($"UPDATE dbo.Product SET PurchaseCost = CASE Sku WHEN 'MED-1' THEN 5 WHEN 'MED-2' THEN 10 WHEN 'MED-3' THEN 15 ELSE 39.5 END WHERE TenantId = {w.TenantId}");
        var ids = await w.ScopedAsync(async s =>
        {
            var meat = new ProductCategory { TenantId = w.TenantId, Name = "Carnicería" };
            s.Db.ProductCategories.Add(meat);
            await s.Db.SaveChangesAsync();
            var beef = new ProductCategory { TenantId = w.TenantId, Name = "Res", ParentId = meat.ProductCategoryId };
            s.Db.ProductCategories.Add(beef);
            await s.Db.SaveChangesAsync();
            return (Meat: meat.ProductCategoryId, Beef: beef.ProductCategoryId);
        });
        await w.ExecAsync($"UPDATE dbo.Product SET ProductCategoryId = {ids.Beef} WHERE ProductId = {w.Products[0].Id}; UPDATE dbo.Product SET ProductCategoryId = {ids.Meat} WHERE ProductId = {w.Products[1].Id}");
        await HistoryAsync(w, 364, 3, 5);
        await HistoryAsync(w, 100, 0, 5);
        await HistoryAsync(w, 100, 1, 5);
        for (var d = 1; d <= 120; d += 7) await HistoryAsync(w, d, 2, 10);
        return (w, ids.Meat, ids.Beef);
    }

    private static Task HistoryAsync(RealWorld w, int daysAgo, int product, decimal qty, string type = "Invoice")
        => w.ExecAsync($"""
            DECLARE @b INT = (SELECT TOP 1 SalesHistoryBatchId FROM dbo.SalesHistoryBatch WHERE TenantId = {w.TenantId});
            IF @b IS NULL BEGIN INSERT dbo.SalesHistoryBatch (TenantId, Kind, FileName, FileHash) VALUES ({w.TenantId}, 'SALES', N'h.csv', REPLICATE('0', 64)); SET @b = SCOPE_IDENTITY(); END
            INSERT dbo.SalesHistoryLine (TenantId, SalesHistoryBatchId, SourceLine, TxnDate, TxnType, DocNumber, ClientNameRaw, ClientId, ItemRaw, ItemSku, ProductId, Quantity, Amount, LineClass)
            VALUES ({w.TenantId}, @b, 1, DATEADD(DAY, -{daysAgo}, CAST(SYSDATETIMEOFFSET() AT TIME ZONE 'SA Western Standard Time' AS DATE)), N'{type}', N'D{daysAgo}', N'Farmacia Uno', {w.ClientId},
                N'x', N'x', {w.Products[product].Id}, {qty}, {qty * 10}, 'PRODUCT')
            """);

    private static Task<OfferSuggestionListDto> ListAsync(RealWorld w, string? type = null, string? q = null, string? brand = null, int? category = null)
        => w.ScopedAsync(s => s.Get<OfferSuggestionService>().ListAsync(type, q, brand, category, default));

    private static async Task<TException> FailsAsync<TException>(RealWorld w, Func<OfferSuggestionService, Task> action) where TException : Exception
        => await Assert.ThrowsAsync<TException>(() => w.ScopedAsync(async s => { await action(s.Get<OfferSuggestionService>()); return 0; }));

    // ---------------------------------------------------------------- la sección SQL

    [SqlServerFact]
    public async Task The_sql_section_runs_again_without_errors_and_keeps_what_was_saved()
    {
        var (w, _, _) = await WorldAsync("Sección");
        await w.ScopedAsync(s => s.Get<OfferSuggestionService>().UpdateSettingsAsync(new OfferSuggestionSettingsRequest(ExpiringDays: 45), default));
        var sql = await File.ReadAllTextAsync(DatabaseInitializer.UpdateScript(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño")).Path);
        var from = sql.LastIndexOf("/*", sql.IndexOf("2026-12-23 — Sugerencias de ofertas", StringComparison.Ordinal), StringComparison.Ordinal);
        var next = Regex.Match(sql[(from + 2)..], @"^/\* -{20,}", RegexOptions.Multiline);
        var section = next.Success ? sql.Substring(from, next.Index + 2) : sql[from..];
        Assert.Contains("CREATE TABLE dbo.OfferSuggestionDismissal", section);
        await using var c = new SqlConnection(w.ConnectionString);
        await c.OpenAsync();
        for (var run = 0; run < 2; run++)
            foreach (var batch in Regex.Split(section, @"^\s*GO\s*$", RegexOptions.Multiline | RegexOptions.IgnoreCase).Where(b => !string.IsNullOrWhiteSpace(b)))
            {
                await using var cmd = c.CreateCommand();
                cmd.CommandText = batch;
                await cmd.ExecuteNonQueryAsync();
            }
        Assert.Equal(45, await w.ScalarAsync<int>($"SELECT ExpiringDays FROM dbo.OfferSuggestionSetting WHERE TenantId = {w.TenantId}"));
        Assert.Equal(1, await w.ScalarAsync<int>("SELECT COUNT(*) FROM dbo.LookupCode WHERE Entity = 'EntityType' AND InternalCode = 'OFFER_SUGGESTION'"));
    }

    [SqlServerFact]
    public async Task The_sql_defaults_and_checks_are_the_ones_in_the_code()
    {
        var w = await fx.NewWorldAsync("Límites");
        await w.ExecAsync($"INSERT dbo.OfferSuggestionSetting (TenantId) VALUES ({w.TenantId})");
        var saved = await w.ScopedAsync(s => s.Db.Set<OfferSuggestionSetting>().AsNoTracking().SingleAsync());
        var code = new OfferSuggestionSetting();
        foreach (var c in OfferSuggestionCriteria.All)
        {
            Assert.Equal(c.Get(code), c.Get(saved));
            // el CHECK acepta los dos extremos que acepta el código y rechaza lo que se sale
            var column = char.ToUpperInvariant(c.Key[0]) + c.Key[1..];
            if (column.StartsWith("Discount")) continue;   // esos tres van atados entre sí
            await w.ExecAsync($"UPDATE dbo.OfferSuggestionSetting SET {column} = {c.Min} WHERE TenantId = {w.TenantId}; UPDATE dbo.OfferSuggestionSetting SET {column} = {c.Max} WHERE TenantId = {w.TenantId}");
            await Assert.ThrowsAnyAsync<Exception>(() => w.ExecAsync($"UPDATE dbo.OfferSuggestionSetting SET {column} = {c.Max + 1} WHERE TenantId = {w.TenantId}"));
            await Assert.ThrowsAnyAsync<Exception>(() => w.ExecAsync($"UPDATE dbo.OfferSuggestionSetting SET {column} = {c.Min - 1} WHERE TenantId = {w.TenantId}"));
        }
        foreach (var type in T.All)
            await w.ExecAsync($"INSERT dbo.OfferSuggestionDismissal (TenantId, ProductId, SuggestionType, DismissedUntil) VALUES ({w.TenantId}, {w.Products[0].Id}, '{type}', '2026-01-01')");
        await Assert.ThrowsAnyAsync<Exception>(() => w.ExecAsync($"INSERT dbo.OfferSuggestionDismissal (TenantId, ProductId, SuggestionType, DismissedUntil) VALUES ({w.TenantId}, {w.Products[0].Id}, 'EXPIRING', '2026-01-01')"));
    }

    // ---------------------------------------------------------------- el cálculo

    [SqlServerFact]
    public async Task The_calculation_reads_history_lots_and_orders_and_gives_department_price_and_margin()
    {
        var (w, meat, beef) = await WorldAsync("Cálculo");
        // un lote de MED-3 que vence en 15 días y otro vencido (no cuenta)
        await w.ScopedAsync(async s =>
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow.AddHours(-4));
            foreach (var (days, qty) in new[] { (15, 20m), (-3, 500m) })
            {
                var lot = new InventoryLot { ProductId = w.Products[2].Id, LotNumber = "L" + days, ExpiryDate = today.AddDays(days) };
                s.Db.InventoryLots.Add(lot);
                await s.Db.SaveChangesAsync();
                s.Db.StockBalances.Add(new StockBalance { TenantId = w.TenantId, ProductId = w.Products[2].Id, WarehouseId = w.WarehouseId, WarehouseBinId = w.BinId, LotId = lot.LotId, QtyOnHand = qty, UpdatedAtUtc = DateTime.UtcNow });
                await s.Db.SaveChangesAsync();
            }
            return 0;
        });

        var list = await ListAsync(w);
        var med1 = list.Items.Single(i => i.Sku == "MED-1");
        Assert.Equal(("Carnicería", "Carnicería › Res", meat, beef), (med1.Department, med1.CategoryPath, med1.DepartmentId, med1.CategoryId));
        var idle = med1.Reasons.Single(r => r.Type == T.NoMovement);
        Assert.Equal((100, 50m), (idle.Days, idle.Quantity));
        Assert.Equal((50m, 10m, 5m, 100m), (med1.Stock, med1.CurrentPrice, med1.Cost, med1.CurrentMarginPercent));
        Assert.True(med1.SuggestedPrice < 10m && med1.SuggestedPrice >= med1.FloorPrice && med1.FloorPrice == 5.25m);
        Assert.False(med1.Targeted);

        var med3 = list.Items.Single(i => i.Sku == "MED-3");
        Assert.Equal((null, null, 70m), (med3.Department, med3.CategoryPath, med3.Stock));   // 50 + 20; lo vencido no cuenta
        Assert.Equal((20m, 15, 3), (med3.Reasons.Single(r => r.Type == T.Expiring).Quantity, med3.Reasons.Single(r => r.Type == T.Expiring).Days, med3.Severity));
        Assert.Equal(50m, med3.Units30);   // hace 1, 8, 15, 22 y 29 días

        // MED-4: costo 39.50 y precio 40 → el piso (41.48) pasa del precio
        var med4 = list.Items.Single(i => i.Sku == "MED-4");
        Assert.Equal((null, OfferSuggestionBlockers.NoRoom), (med4.SuggestedPrice, med4.Blocker));
        Assert.Equal(new[] { "Carnicería", "Carnicería › Res" }, list.Categories.Select(c => c.Path));

        // filtros: el departamento trae las subcategorías; la subcategoría solo lo suyo; 0 = sin categoría
        Assert.Equal(new[] { "MED-1", "MED-2" }, (await ListAsync(w, category: meat)).Items.Select(i => i.Sku).OrderBy(x => x));
        Assert.Equal(new[] { "MED-1" }, (await ListAsync(w, category: beef)).Items.Select(i => i.Sku));
        Assert.Equal(new[] { "MED-3", "MED-4" }, (await ListAsync(w, category: 0)).Items.Select(i => i.Sku).OrderBy(x => x));
        Assert.Equal(new[] { "MED-3" }, (await ListAsync(w, type: "expiring")).Items.Select(i => i.Sku));
        Assert.Equal(new[] { "MED-2" }, (await ListAsync(w, q: "med-2")).Items.Select(i => i.Sku));
        Assert.Equal(OfferSuggestionRules.TypeInvalid, (await FailsAsync<ValidationException>(w, s => s.ListAsync("nada", null, null, null, default))).Message);

        // un pedido de hoy (sin factura todavía) ya cuenta como venta: MED-1 deja de estar sin movimiento
        await w.OrderAsync((0, 3m));
        var after = (await ListAsync(w)).Items.SingleOrDefault(i => i.Sku == "MED-1");
        Assert.DoesNotContain(after?.Reasons ?? Array.Empty<OfferSuggestionReasonDto>(), r => r.Type == T.NoMovement);
    }

    [SqlServerFact]
    public async Task A_new_product_is_known_by_its_audit_and_another_company_sees_nothing()
    {
        var (w, _, _) = await WorldAsync("Nuevo");
        await w.ExecAsync($"UPDATE dbo.AuditLog SET CreatedAtUtc = DATEADD(DAY, -30, SYSUTCDATETIME()) WHERE TenantId = {w.TenantId} AND EntityId = {w.Products[3].Id} AND ChangesJson LIKE '%\"Sku\":%'");
        await w.ExecAsync($"UPDATE dbo.SalesHistoryLine SET ProductId = {w.Products[2].Id} WHERE ProductId = {w.Products[3].Id}");
        var med4 = (await ListAsync(w)).Items.Single(i => i.Sku == "MED-4").Reasons.Single(r => r.Type == T.NewNoTraction);
        Assert.Equal((30, 0), (med4.Days, med4.ClientCount));
        // la fecha más vieja entre el alta y la primera venta: con una venta del historial de hace dos años (fuera de la ventana de 12 meses) ya no es nuevo
        await HistoryAsync(w, 730, 3, 5);
        Assert.DoesNotContain((await ListAsync(w)).Items.SingleOrDefault(i => i.Sku == "MED-4")?.Reasons ?? Array.Empty<OfferSuggestionReasonDto>(), r => r.Type == T.NewNoTraction);

        var other = await fx.NewWorldAsync("Ajena");
        Assert.Empty((await ListAsync(other)).Items);
        await FailsAsync<NotFoundException>(other, s => s.DismissAsync(new OfferSuggestionDismissRequest(new[] { new OfferSuggestionDismissItem(w.Products[0].PublicId) }), default));
        await FailsAsync<NotFoundException>(other, s => s.CreateOfferAsync(new OfferSuggestionCreateOfferRequest("X", Items: new[] { new OfferSuggestionOfferItem(w.Products[0].PublicId, 1m) }), default));
    }

    // ---------------------------------------------------------------- descartar, restaurar, criterios

    [SqlServerFact]
    public async Task Dismiss_hides_only_that_reason_until_the_date_and_restore_brings_it_back()
    {
        var (w, _, _) = await WorldAsync("Descartar");
        var med1 = w.Products[0].PublicId;
        var dismissed = await w.ScopedAsync(s => s.Get<OfferSuggestionService>().DismissAsync(
            new OfferSuggestionDismissRequest(new[] { new OfferSuggestionDismissItem(med1, new[] { T.NoMovement }) }, 10, "  Se vende en verano  "), default));
        var row = Assert.Single(dismissed);
        Assert.Equal(("MED-1", "Se vende en verano"), (row.Sku, row.Reason));
        Assert.Equal(new[] { T.NoMovement }, row.Types);
        Assert.StartsWith("Usuario", row.DismissedByName);
        var list = await ListAsync(w);
        Assert.DoesNotContain(list.Items.Where(i => i.Sku == "MED-1").SelectMany(i => i.Reasons), r => r.Type == T.NoMovement);
        Assert.Contains(list.Items.Single(i => i.Sku == "MED-2").Reasons, r => r.Type == T.NoMovement);
        Assert.Equal(1, list.DismissedCount);

        // otra vez: cambia la fecha, no crea otra fila activa; sin tipos = todos; sin días = los del criterio (30)
        var all = Assert.Single(await w.ScopedAsync(s => s.Get<OfferSuggestionService>().DismissAsync(new OfferSuggestionDismissRequest(new[] { new OfferSuggestionDismissItem(med1) }), default)));
        Assert.Equal((T.All.Count, T.All.Count, null), (all.Types.Count, all.Ids.Count, all.Reason));
        Assert.Equal(30, all.DismissedUntil.DayNumber - list.Today.DayNumber);
        Assert.DoesNotContain((await ListAsync(w)).Items, i => i.Sku == "MED-1");

        Assert.Empty(await w.ScopedAsync(s => s.Get<OfferSuggestionService>().RestoreAsync(new OfferSuggestionRestoreRequest(all.Ids), default)));
        Assert.Contains((await ListAsync(w)).Items, i => i.Sku == "MED-1");
        Assert.Equal(T.All.Count, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.OfferSuggestionDismissal WHERE TenantId = {w.TenantId} AND IsActive = 0 AND RestoredBy = {w.UserId}"));
        Assert.Equal("Sugerencia descartada no encontrada.", (await FailsAsync<NotFoundException>(w, s => s.RestoreAsync(new OfferSuggestionRestoreRequest(all.Ids), default))).Message);

        // vencido el plazo vuelve a salir sola
        await w.ScopedAsync(s => s.Get<OfferSuggestionService>().DismissAsync(new OfferSuggestionDismissRequest(new[] { new OfferSuggestionDismissItem(med1) }), default));
        await w.ExecAsync($"UPDATE dbo.OfferSuggestionDismissal SET DismissedUntil = DATEADD(DAY, -2, SYSUTCDATETIME()) WHERE TenantId = {w.TenantId} AND IsActive = 1");
        Assert.Contains((await ListAsync(w)).Items, i => i.Sku == "MED-1");

        Assert.Equal(OfferSuggestionRules.ItemsRequired, (await FailsAsync<ValidationException>(w, s => s.DismissAsync(new OfferSuggestionDismissRequest(), default))).Message);
        Assert.Equal(OfferSuggestionRules.DismissDaysRange, (await FailsAsync<ValidationException>(w, s => s.DismissAsync(new OfferSuggestionDismissRequest(new[] { new OfferSuggestionDismissItem(med1) }, 366), default))).Message);
        Assert.Equal(OfferSuggestionRules.ReasonTooLong, (await FailsAsync<ValidationException>(w, s => s.DismissAsync(new OfferSuggestionDismissRequest(new[] { new OfferSuggestionDismissItem(med1) }, 5, new string('a', 301)), default))).Message);
        Assert.Equal(OfferSuggestionRules.TypeInvalid, (await FailsAsync<ValidationException>(w, s => s.DismissAsync(new OfferSuggestionDismissRequest(new[] { new OfferSuggestionDismissItem(med1, new[] { "X" }) }), default))).Message);
        Assert.Equal(OfferSuggestionRules.RestoreRequired, (await FailsAsync<ValidationException>(w, s => s.RestoreAsync(new OfferSuggestionRestoreRequest(), default))).Message);
    }

    [SqlServerFact]
    public async Task The_criteria_change_what_comes_out_and_bad_values_are_rejected_by_field()
    {
        var (w, _, _) = await WorldAsync("Criterios");
        var before = await w.ScopedAsync(s => s.Get<OfferSuggestionService>().GetSettingsAsync(default));
        Assert.Equal((60, null, OfferSuggestionCriteria.All.Count), (before.NoMovementDays, before.UpdatedAtUtc, before.Criteria.Count));
        var saved = await w.ScopedAsync(s => s.Get<OfferSuggestionService>().UpdateSettingsAsync(new OfferSuggestionSettingsRequest(NoMovementDays: 150, DiscountHigh: 30), default));
        Assert.Equal((150, 30, 60), (saved.NoMovementDays, saved.DiscountHigh, saved.ExpiringDays));
        Assert.StartsWith("Usuario", saved.UpdatedByName);
        Assert.DoesNotContain((await ListAsync(w)).Items.Where(i => i.Sku == "MED-1").SelectMany(i => i.Reasons), r => r.Type == T.NoMovement);

        var bad = await FailsAsync<ValidationException>(w, s => s.UpdateSettingsAsync(new OfferSuggestionSettingsRequest(ExpiringDays: 0, OfferDays: 999), default));
        Assert.Equal(new[] { "expiringDays", "offerDays" }, bad.Errors!.Keys.OrderBy(k => k));
        Assert.Equal(OfferSuggestionRules.DiscountsOrder, (await FailsAsync<ValidationException>(w, s => s.UpdateSettingsAsync(new OfferSuggestionSettingsRequest(DiscountLow: 40), default))).Errors!["discountHigh"].Single());
        Assert.Equal(150, (await w.ScopedAsync(s => s.Get<OfferSuggestionService>().GetSettingsAsync(default))).NoMovementDays);
    }

    // ---------------------------------------------------------------- la oferta en borrador

    [SqlServerFact]
    public async Task Create_offer_leaves_a_draft_with_the_prices_and_nothing_half_done()
    {
        var (w, _, _) = await WorldAsync("Oferta");
        var today = (await ListAsync(w)).Today;
        Task<OfferDto> Create(OfferSuggestionCreateOfferRequest r) => w.ScopedAsync(s => s.Get<OfferSuggestionService>().CreateOfferAsync(r, default));
        var items = new[] { new OfferSuggestionOfferItem(w.Products[0].PublicId, 9m), new OfferSuggestionOfferItem(w.Products[1].PublicId, 17.5m) };

        // lo que se rechaza no deja oferta
        Assert.Equal(OfferSuggestionRules.ItemsRequired, (await FailsAsync<ValidationException>(w, s => s.CreateOfferAsync(new OfferSuggestionCreateOfferRequest("X"), default))).Message);
        Assert.Equal(OfferSuggestionRules.PriceBelowFloor("MED-1", 5.25m),
            (await FailsAsync<ValidationException>(w, s => s.CreateOfferAsync(new OfferSuggestionCreateOfferRequest("X", today, Items: new[] { items[0] with { Price = 5.24m } }), default))).Message);
        Assert.Equal(OfferSuggestionRules.PriceNotLower("MED-1", 10m),
            (await FailsAsync<ValidationException>(w, s => s.CreateOfferAsync(new OfferSuggestionCreateOfferRequest("X", today, Items: new[] { items[0] with { Price = 10m } }), default))).Message);
        Assert.Equal(OfferSuggestionRules.ItemNoRoom("MED-4"),
            (await FailsAsync<StatusRuleException>(w, s => s.CreateOfferAsync(new OfferSuggestionCreateOfferRequest("X", today, Items: new[] { new OfferSuggestionOfferItem(w.Products[3].PublicId, 39m) }), default))).Message);
        Assert.Equal(OfferRules.ClientsRequired,
            (await FailsAsync<ValidationException>(w, s => s.CreateOfferAsync(new OfferSuggestionCreateOfferRequest("X", today, AudienceMode: "INCLUDE", Items: items), default))).Message);
        // el cliente que no existe falla al final (ya creada la oferta): la transacción lo deshace todo
        await FailsAsync<NotFoundException>(w, s => s.CreateOfferAsync(new OfferSuggestionCreateOfferRequest("X", today, AudienceMode: "INCLUDE", ClientPublicIds: new[] { Guid.NewGuid() }, Items: items), default));
        Assert.Equal(0, await w.CountAsync("Offer", $"TenantId = {w.TenantId}"));

        var draft = await Create(new OfferSuggestionCreateOfferRequest("Ofertas de Carnicería", today, today.AddDays(13), Items: items));
        Assert.Equal((false, PriceListStates.Draft, OfferAudienceModes.All, OfferSuggestionRules.DefaultNotes), (draft.IsPublished, draft.State, draft.AudienceMode, draft.Notes));
        Assert.Equal(new[] { ("MED-1", 9m), ("MED-2", 17.5m) }, draft.Items.OrderBy(i => i.Sku).Select(i => (i.Sku, i.Price)));
        // el borrador no quita la sugerencia, pero la fila lo dice
        Assert.Equal(("Ofertas de Carnicería", PriceListStates.Draft), (await ListAsync(w)).Items.Single(i => i.Sku == "MED-1").OtherOffers.Select(o => (o.Name, o.State)).Single());

        var directed = await Create(new OfferSuggestionCreateOfferRequest("Para uno", today, AudienceMode: "INCLUDE", ClientPublicIds: new[] { w.ClientPublicId }, Items: items, Notes: "Nota mía"));
        Assert.Equal((false, OfferAudienceModes.Include, "Nota mía", w.ClientPublicId), (directed.IsPublished, directed.AudienceMode, directed.Notes, Assert.Single(directed.Clients).ClientPublicId));

        // publicada y vigente: sus productos salen de las sugerencias y no se pueden meter en otra desde aquí
        await w.ScopedAsync(s => s.Get<OfferService>().PublishAsync(draft.PublicId, default));
        var list = await ListAsync(w);
        Assert.DoesNotContain(list.Items, i => i.Sku is "MED-1" or "MED-2");
        Assert.Equal(2, list.InOfferCount);
        Assert.Equal(OfferSuggestionRules.AlreadyInOffer("MED-1", "Ofertas de Carnicería"),
            (await FailsAsync<StatusRuleException>(w, s => s.CreateOfferAsync(new OfferSuggestionCreateOfferRequest("X", today, Items: items), default))).Message);
    }

    [SqlServerFact]
    public async Task A_special_minimum_price_raises_the_floor()
    {
        var (w, _, _) = await WorldAsync("Mínimo");
        await w.ScopedAsync(async s =>
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var list = new PriceList { PublicId = Guid.NewGuid(), TenantId = w.TenantId, Name = "Especial", SpecialClientId = w.ClientId, AppliesToAll = false, ValidFrom = today.AddDays(-5), IsPublished = true, IsActive = true, CreatedAtUtc = DateTime.UtcNow };
            s.Db.Set<PriceList>().Add(list);
            await s.Db.SaveChangesAsync();
            s.Db.Set<PriceListClient>().Add(new PriceListClient { TenantId = w.TenantId, CreatedAtUtc = DateTime.UtcNow, PriceListId = list.PriceListId, ClientId = w.ClientId, IsActive = true });
            s.Db.Set<PriceListItem>().Add(new PriceListItem { PriceListId = list.PriceListId, ProductId = w.Products[0].Id, Price = 9.8m, AllowSellerAdjust = true, MinPrice = 9.5m, IsActive = true });
            await s.Db.SaveChangesAsync();
            return 0;
        });
        var med1 = (await ListAsync(w)).Items.Single(i => i.Sku == "MED-1");
        Assert.Equal((10m, 9.5m), (med1.CurrentPrice, med1.FloorPrice));   // el precio de hoy es el general, no el especial del cliente
        Assert.True(med1.SuggestedPrice >= 9.5m);
    }
}
