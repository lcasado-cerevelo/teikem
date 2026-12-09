using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 262 — el recibo con lotes obligatorios y el recibo repartido contra SQL Server REAL (los tres scripts de producción y el DI real;
/// <see cref="RealOrdersFixture"/>; se omite sin TEIKEM_TEST_SQLSERVER): la sección del lote corre dos veces sin cambiar nada y deja el índice
/// filtrado IX_ReceiptLine_AsnLine; un aviso de cliente de 10 recibido como 6 del lote A + 4 del lote B (dos líneas hermanas) queda sin
/// diferencia y completa el vencimiento de un lote viejo bajo el candado real de EnsureLot; un recibo directo repartido en dos posiciones y dos
/// lotes deja la existencia en cada una, la recolección de la venta propone el lote que vence primero (FEFO) y el despacho y el empaque lo
/// conservan. Nunca hay correo.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class Lote262ReceiptLotsSqlTests(RealOrdersFixture fx)
{
    private const string Marker = "Lote 262: Recibo con lotes obligatorios";
    private static readonly DateOnly Soon = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(60);
    private static readonly DateOnly Later = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(400);

    private sealed record LotWorld(RealWorld W, int ProductId, Guid ProductPublicId, int ClientProductId, Guid ClientProductPublicId, int Bin2, int Bin3);

    /// <summary>Un mundo con un producto propio por lote (con precio, para venderlo), uno del cliente por lote (para el aviso) y dos posiciones más de picking.</summary>
    private async Task<LotWorld> WorldAsync(string name)
    {
        var w = await fx.NewWorldAsync(name, products: 1);
        await using var s = w.Scope();
        var db = s.Db;
        var lot = await db.LookupCodes.AsNoTracking().Where(l => l.Entity == LookupDomains.TrackingType && l.InternalCode == TrackingTypes.Lot).Select(l => l.LookupCodeId).SingleAsync();
        var uom = await db.LookupCodes.AsNoTracking().Where(l => l.Entity == LookupDomains.UnitOfMeasure && l.InternalCode == "UN").Select(l => l.LookupCodeId).SingleAsync();
        var zone = await db.WarehouseBins.AsNoTracking().Where(b => b.WarehouseBinId == w.BinId).Select(b => b.WarehouseZoneId).SingleAsync();
        var own = new Product { PublicId = Guid.NewGuid(), TenantId = w.TenantId, Sku = "LOT-1", Name = "Jarabe por lote", BaseUomLookupId = uom, TrackingTypeLookupId = lot, IsActive = true, PurchaseCost = 1m, SalePrice = 5m };
        var mine = new Product { PublicId = Guid.NewGuid(), TenantId = w.TenantId, ClientId = w.ClientId, Sku = "LOT-C", Name = "Crema del cliente", BaseUomLookupId = uom, TrackingTypeLookupId = lot, IsActive = true, PurchaseCost = 1m };
        db.Products.AddRange(own, mine);
        var b2 = new WarehouseBin { WarehouseZoneId = zone, WarehouseId = w.WarehouseId, Code = "P-02", IsActive = true };
        var b3 = new WarehouseBin { WarehouseZoneId = zone, WarehouseId = w.WarehouseId, Code = "P-03", IsActive = true };
        db.WarehouseBins.AddRange(b2, b3);
        await db.SaveChangesAsync();
        w.Products.Add((own.ProductId, own.PublicId, own.Sku));
        return new LotWorld(w, own.ProductId, own.PublicId, mine.ProductId, mine.PublicId, b2.WarehouseBinId, b3.WarehouseBinId);
    }

    // ---------------------------------------------------------------- la sección

    [SqlServerFact]
    public async Task The_section_runs_twice_and_leaves_the_filtered_index_on_the_document_line()
    {
        var w = await fx.NewWorldAsync("L262 sección", products: 1);
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 262 en logistica-db-update.sql.");
        var batches = Regex.Split(SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal)), @"^\s*GO\s*$", RegexOptions.Multiline)
            .Select(b => b.Trim()).Where(b => Regex.Replace(b, @"/\*.*?\*/", string.Empty, RegexOptions.Singleline).Trim().Length > 0).ToList();
        const string shape = "SELECT COUNT(*) FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.ReceiptLine')";
        var before = await w.ScalarAsync<int>(shape);
        await using (var con = new SqlConnection(w.ConnectionString))
        {
            await con.OpenAsync();
            foreach (var _ in new[] { 1, 2 })
                foreach (var batch in batches)
                {
                    await using var cmd = con.CreateCommand();
                    cmd.CommandText = batch;
                    await cmd.ExecuteNonQueryAsync();
                }
        }
        Assert.Equal(before, await w.ScalarAsync<int>(shape));
        Assert.Equal("([AsnLineId] IS NOT NULL)", await w.ScalarAsync<string>(
            "SELECT filter_definition FROM sys.indexes WHERE name = 'IX_ReceiptLine_AsnLine' AND object_id = OBJECT_ID('dbo.ReceiptLine')"));
        Assert.Equal("PostedQty,ReceivedQty", await w.ScalarAsync<string>("""
            SELECT STRING_AGG(c.name, ',') WITHIN GROUP (ORDER BY c.name) FROM sys.index_columns ic
            JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
            JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
            WHERE i.name = 'IX_ReceiptLine_AsnLine' AND ic.is_included_column = 1
            """));
    }

    // ---------------------------------------------------------------- aviso de cliente en dos lotes (hermanas) y lote viejo completado

    [SqlServerFact]
    public async Task Client_asn_received_in_two_lots_has_no_variance_and_completes_an_old_lot_without_expiry()
    {
        var x = await WorldAsync("L262 aviso");
        var w = x.W;
        await w.ExecAsync($"INSERT dbo.InventoryLot (ProductId, LotNumber, IsActive) VALUES ({x.ClientProductId}, N'VIEJO', 1)");   // lote de antes del lote 262, sin vencimiento

        int asnId;
        await using (var s = w.Scope())
        {
            var bad = await Assert.ThrowsAsync<ValidationException>(() => s.Get<AsnService>().CreateAsync(new AsnCreateRequest(w.WarehousePublicId, w.ClientPublicId,
                Lines: new[] { new AsnLineRequest(x.ClientProductPublicId, 10m, "VIEJO") }), default));
            Assert.Equal(new[] { ReceiptRules.AsnLotExpiryRequired }, bad.Errors!["lines[0].expiryDate"]);
        }
        await using (var s = w.Scope())
            asnId = (await s.Get<AsnService>().CreateAsync(new AsnCreateRequest(w.WarehousePublicId, w.ClientPublicId,
                Lines: new[] { new AsnLineRequest(x.ClientProductPublicId, 10m) }), default)).Id;

        ReceiptDetailDto done;
        await using (var s = w.Scope())
            done = await s.Get<ReceiptService>().CreateAsync(new ReceiptCreateRequest(w.WarehousePublicId, AsnId: asnId, Lines: new[]
            {
                new ReceiptLineRequest(x.ClientProductPublicId, 6m, new LotInput("VIEJO", null, Soon), TargetBinId: x.Bin2),
                new ReceiptLineRequest(x.ClientProductPublicId, 4m, new LotInput("NUEVO", null, Later), TargetBinId: x.Bin3),
            }, Confirm: true, ReceivingMode: ReceivingModes.Direct), default);

        Assert.Equal(ReceiptStatuses.Putaway, done.Header.StatusCode);   // directo: entra a su posición; sin diferencia
        Assert.False(done.Header.HasVariance);
        Assert.Equal(new[] { ("VIEJO", 6m, (decimal?)6m, 2), ("NUEVO", 4m, (decimal?)4m, 2) },
            done.Lines.Select(l => (l.LotNumber!, l.ReceivedQty, l.ExpectedQty, l.SplitCount)).ToArray());
        Assert.All(done.Lines, l => Assert.Equal(10m, l.DocumentExpectedQty));
        Assert.Equal(1, await w.ScalarAsync<int>($"SELECT COUNT(DISTINCT AsnLineId) FROM dbo.ReceiptLine rl JOIN dbo.ReceiptHeader h ON h.ReceiptHeaderId = rl.ReceiptHeaderId WHERE h.PublicId = '{done.Header.PublicId}'"));
        Assert.Equal(Soon, DateOnly.FromDateTime(await w.ScalarAsync<DateTime>($"SELECT ExpiryDate FROM dbo.InventoryLot WHERE ProductId = {x.ClientProductId} AND LotNumber = N'VIEJO'")));
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.InventoryTransaction t JOIN dbo.LookupCode l ON l.LookupCodeId = t.TxnTypeLookupId WHERE t.TenantId = {w.TenantId} AND t.ProductId = {x.ClientProductId} AND l.InternalCode = N'ADJUSTMENT'"));
        Assert.Equal(10m, await w.ScalarAsync<decimal>($"SELECT SUM(QtyOnHand) FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ClientProductId}"));
        // la ficha del aviso suma lo asentado de las dos hermanas
        await using (var s = w.Scope())
            Assert.Equal(AsnStatuses.Received, (await s.Get<AsnService>().GetAsync(asnId, InventoryScope.Any, default)).StatusCode);
    }

    // ---------------------------------------------------------------- reparto, FEFO al recolectar y el lote en el despacho

    [SqlServerFact]
    public async Task Split_by_lot_and_position_then_picking_proposes_the_lot_that_expires_first_and_the_dispatch_keeps_it()
    {
        var x = await WorldAsync("L262 FEFO");
        var w = x.W;
        ReceiptDetailDto open;
        await using (var s = w.Scope())
            open = await s.Get<ReceiptService>().CreateAsync(new ReceiptCreateRequest(w.WarehousePublicId, ReceiptTypes.Blind,
                Lines: new[] { new ReceiptLineRequest(x.ProductPublicId, 10m, new LotInput("B-LEJOS", null, Later), TargetBinId: x.Bin3) },
                ReceivingMode: ReceivingModes.Direct), default);
        await using (var s = w.Scope())
        {
            // sin vencimiento → 400 en la parte (y nada cambia: la transacción real se deshace)
            var e = await Assert.ThrowsAsync<ValidationException>(() => s.Get<ReceiptService>().SplitLineAsync(open.Header.PublicId, open.Lines[0].Id,
                new ReceiptLineSplitRequest(new[] { new ReceiptLineSplitPart(6m), new ReceiptLineSplitPart(4m, new LotInput("A-PRONTO")) }, open.RowVersion), default));
            Assert.Equal(new[] { ReceiptRules.LotExpiryRequired("LOT-1") }, e.Errors!["parts[1].lot"]);
        }
        Assert.Equal(0, await w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.InventoryLot WHERE ProductId = {x.ProductId} AND LotNumber = N'A-PRONTO'"));
        await using (var s = w.Scope())
        {
            var split = await s.Get<ReceiptService>().SplitLineAsync(open.Header.PublicId, open.Lines[0].Id, new ReceiptLineSplitRequest(new[]
            {
                new ReceiptLineSplitPart(6m),
                new ReceiptLineSplitPart(4m, new LotInput("A-PRONTO", null, Soon), TargetBinCode: "P-02"),
            }, open.RowVersion), default);
            Assert.Equal(new[] { ("B-LEJOS", 6m, x.Bin3), ("A-PRONTO", 4m, x.Bin2) }, split.Lines.Select(l => (l.LotNumber!, l.ReceivedQty, l.TargetBinId!.Value)).ToArray());
        }
        await using (var s = w.Scope())
            Assert.Equal(ReceiptStatuses.Putaway, (await s.Get<ReceiptService>().ConfirmAsync(open.Header.PublicId, null, default)).Header.StatusCode);
        var lotA = await w.ScalarAsync<int>($"SELECT LotId FROM dbo.InventoryLot WHERE ProductId = {x.ProductId} AND LotNumber = N'A-PRONTO'");
        var lotB = await w.ScalarAsync<int>($"SELECT LotId FROM dbo.InventoryLot WHERE ProductId = {x.ProductId} AND LotNumber = N'B-LEJOS'");
        Assert.Equal(4m, await w.ScalarAsync<decimal>($"SELECT QtyOnHand FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ProductId} AND WarehouseBinId = {x.Bin2} AND LotId = {lotA}"));
        Assert.Equal(6m, await w.ScalarAsync<decimal>($"SELECT QtyOnHand FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ProductId} AND WarehouseBinId = {x.Bin3} AND LotId = {lotB}"));

        // la venta de 3: la recolección toma el lote que vence primero (A) y el despacho y el empaque lo conservan
        var order = await w.OrderAsync((w.Products.Count - 1, 3m));
        var dispatched = await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 3m);
        var batchId = await w.ScalarAsync<int>($"SELECT PickBatchId FROM dbo.PickBatch WHERE PublicId = '{dispatched.PickBatchPublicId}'");
        Assert.Equal($"{lotA}|{x.Bin2}|3.000", await w.ScalarAsync<string>(
            $"SELECT STRING_AGG(CONCAT(LotId, '|', FromBinId, '|', Quantity), ';') FROM dbo.PickBatchLine WHERE PickBatchId = {batchId}"));
        Assert.Equal(lotA, await w.ScalarAsync<int>($"""
            SELECT DISTINCT t.LotId FROM dbo.InventoryTransaction t JOIN dbo.LookupCode l ON l.LookupCodeId = t.TxnTypeLookupId
            WHERE t.TenantId = {w.TenantId} AND t.ProductId = {x.ProductId} AND l.InternalCode = N'ISSUE'
            """));
        await w.PackAsync(order.PublicId, dispatched.PickBatchPublicId);
        Assert.Equal(lotA, await w.ScalarAsync<int>($"SELECT DISTINCT LotId FROM dbo.PickBatchLine WHERE PickBatchId = {batchId}"));
        Assert.NotNull(await w.ScalarAsync<int?>($"SELECT TransportOrderId FROM dbo.PickBatch WHERE PickBatchId = {batchId}"));
        Assert.Equal(1m, await w.ScalarAsync<decimal>($"SELECT QtyOnHand FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ProductId} AND LotId = {lotA}"));
        Assert.Equal(6m, await w.ScalarAsync<decimal>($"SELECT QtyOnHand FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {x.ProductId} AND LotId = {lotB}"));
    }
}
