using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Services;
using Teikem.Infrastructure.Wms;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 262 — pruebas de SERVICIO (InMemory, ReceivingFixture) del recibo con lotes obligatorios y del recibo repartido: el vencimiento se exige al
/// capturar y al confirmar (y se completa en un lote que no lo tenía), el mismo producto del documento con otro lote u otro destino entra como línea
/// HERMANA (cuenta contra la orden de compra y no marca diferencia falsa), POST …/split reparte una línea, y quitar una hermana sí, la única no.
/// </summary>
public sealed class ReceiptLotsAndSplitTests
{
    private const int LotProductId = 302;   // PL (LOT, propio) del fixture
    private const int Reserve2BinId = 202;
    private static readonly DateOnly ExpA = new(2027, 1, 31);
    private static readonly DateOnly ExpB = new(2027, 9, 30);

    private static async Task<ReceivingFixture> FixtureAsync(bool directMode = false, decimal poQty = 100m)
    {
        var f = await ReceivingFixture.CreateAsync();
        f.Db.Set<WarehouseBin>().Add(new WarehouseBin { WarehouseBinId = Reserve2BinId, WarehouseZoneId = 12, WarehouseId = f.WarehouseId, Code = "R-02", IsActive = true });
        if (directMode)
        {
            var w = await f.Db.Set<Warehouse>().SingleAsync(x => x.WarehouseId == f.WarehouseId);
            w.ReceivingModeLookupId = f.LookupId(LookupDomains.ReceivingMode, ReceivingModes.Direct);
        }
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        // la orden de compra pendiente es de PL (por lote): 100
        f.PurchaseOrders.Pending = new PurchaseOrderForReceipt(f.PoId, "PO-00001", f.WarehouseId,
            new[] { new PurchaseOrderPendingLine(f.PoLineId, LotProductId, poQty, 2m) });
        return f;
    }

    private static LotInput Lot(string number, DateOnly? expiry) => new(number, null, expiry);

    private static async Task<List<InventoryTransaction>> TxnsAsync(ReceivingFixture f, string type)
    {
        var typeId = f.LookupId(LookupDomains.InventoryTxnType, type);
        return await f.Db.Set<InventoryTransaction>().AsNoTracking().Where(t => t.TxnTypeLookupId == typeId).OrderBy(t => t.InventoryTransactionId).ToListAsync();
    }

    private static Task<int> LotIdAsync(ReceivingFixture f, string number)
        => f.Db.Set<InventoryLot>().AsNoTracking().Where(l => l.ProductId == LotProductId && l.LotNumber == number).Select(l => l.LotId).SingleAsync();

    // ---------------------------------------------------------------- el caso del pedido: PO de 100 = 60 del lote A + 40 del lote B

    [Fact]
    public async Task Po_of_100_received_as_60_of_lot_A_and_40_of_lot_B_is_received_without_variance()
    {
        await using var f = await FixtureAsync();
        var receipts = f.Get<ReceiptService>();

        var done = await receipts.CreateAsync(new ReceiptCreateRequest(PurchaseOrderPublicId: f.PoPublicId, Lines: new[]
        {
            new ReceiptLineRequest(f.ProductLotPublicId, 60m, Lot("A-1", ExpA)),
            new ReceiptLineRequest(f.ProductLotPublicId, 40m, Lot("B-1", ExpB)),
        }, Confirm: true), default);

        Assert.Equal(ReceiptStatuses.Received, done.Header.StatusCode);   // sin diferencia: no es RECEIVED_VARIANCE
        Assert.False(done.Header.HasVariance);
        Assert.Equal(2, done.Lines.Count);
        Assert.Single(done.Lines.Select(l => l.AsnLineId).Distinct());   // las dos son de la misma línea de la orden (hermanas)
        Assert.Equal(new[] { ("A-1", 60m, (decimal?)60m), ("B-1", 40m, (decimal?)40m) },
            done.Lines.Select(l => (l.LotNumber!, l.ReceivedQty, l.ExpectedQty)).ToArray());
        Assert.All(done.Lines, l => Assert.Equal((100m, 2, 0m), (l.DocumentExpectedQty!.Value, l.SplitCount, l.VarianceQty)));
        // la orden de compra recibe el total de su línea
        var applied = Assert.Single(f.PurchaseOrders.Applied);
        Assert.Equal(100m, applied.Quantities.Where(q => q.PurchaseOrderLineId == f.PoLineId).Sum(q => q.Quantity));
        // dos RECEIPT, cada uno con su lote, y ningún ajuste de varianza
        var receiptsTxns = await TxnsAsync(f, InventoryTxnTypes.Receipt);
        var lotA = await LotIdAsync(f, "A-1");
        var lotB = await LotIdAsync(f, "B-1");
        Assert.Equal(new[] { (lotA, 60m), (lotB, 40m) }, receiptsTxns.Select(t => (t.LotId!.Value, t.Quantity)).OrderBy(x => x.Item2 == 60m ? 0 : 1).ToArray());
        Assert.Empty(await TxnsAsync(f, InventoryTxnTypes.Adjustment));
    }

    [Fact]
    public async Task Splitting_the_po_line_by_lot_and_position_step_by_step_counts_the_total_against_the_order()
    {
        await using var f = await FixtureAsync();
        var receipts = f.Get<ReceiptService>();
        var open = await receipts.CreateAsync(new ReceiptCreateRequest(PurchaseOrderPublicId: f.PoPublicId), default);
        var line = Assert.Single(open.Lines);

        var split = await receipts.SplitLineAsync(open.Header.PublicId, line.Id, new ReceiptLineSplitRequest(new[]
        {
            new ReceiptLineSplitPart(60m, Lot("A-2", ExpA), TargetBinId: f.ReserveBinId),
            new ReceiptLineSplitPart(40m, Lot("B-2", ExpB), TargetBinId: Reserve2BinId),
        }, open.RowVersion), default);

        Assert.Equal(2, split.Lines.Count);
        Assert.Equal(line.Id, split.Lines[0].Id);   // la parte 0 reescribe la línea
        Assert.Equal(new[] { (60m, (decimal?)60m, "A-2", f.ReserveBinId), (40m, (decimal?)40m, "B-2", Reserve2BinId) },
            split.Lines.Select(l => (l.ReceivedQty, l.ExpectedQty, l.LotNumber!, l.TargetBinId!.Value)).ToArray());
        Assert.Equal(ReceiptStatuses.Receiving, split.Header.StatusCode);

        // quitar una hermana: lo esperado vuelve a la otra (60 recibidos de 100: faltante a la vista); la única ya no se quita
        var removed = await receipts.RemoveLineAsync(open.Header.PublicId, split.Lines[1].Id, default);
        Assert.Equal((60m, (decimal?)100m, 1), (removed.Lines[0].ReceivedQty, removed.Lines[0].ExpectedQty, removed.Lines[0].SplitCount));
        Assert.Equal(ReceiptRules.AsnLineNotRemovable,
            (await Assert.ThrowsAsync<ConflictException>(() => receipts.RemoveLineAsync(open.Header.PublicId, line.Id, default))).Message);

        // volver a repartir y confirmar: la orden recibe 100 y cada lote tiene su tarea de acomodo a su posición
        var again = await receipts.SplitLineAsync(open.Header.PublicId, line.Id, new ReceiptLineSplitRequest(new[]
        {
            new ReceiptLineSplitPart(60m),   // conserva lote y destino de la línea
            new ReceiptLineSplitPart(40m, Lot("B-2", null), TargetBinCode: "R-02"),   // B-2 ya existe con su vencimiento: no hace falta repetirlo
        }), default);
        Assert.Equal(new[] { "A-2", "B-2" }, again.Lines.Select(l => l.LotNumber!).ToArray());
        var done = await receipts.ConfirmAsync(open.Header.PublicId, null, default);
        Assert.Equal(ReceiptStatuses.Received, done.Header.StatusCode);
        Assert.Equal(100m, f.PurchaseOrders.Applied.SelectMany(a => a.Quantities).Sum(q => q.Quantity));
        Assert.Equal(new[] { (f.ReserveBinId, "A-2", 60m), (Reserve2BinId, "B-2", 40m) },
            done.PutawayTasks.Select(t => (t.ToBinId!.Value, t.LotNumber!, t.Quantity!.Value)).OrderBy(x => x.Item1).ToArray());
    }

    [Fact]
    public async Task Direct_receipt_without_document_enters_two_positions()
    {
        await using var f = await FixtureAsync(directMode: true);
        var receipts = f.Get<ReceiptService>();
        var open = await receipts.CreateAsync(new ReceiptCreateRequest(Type: ReceiptTypes.Blind,
            Lines: new[] { new ReceiptLineRequest(f.ProductNonePublicId, 10m, ExpectedQty: 10m, TargetBinId: f.ReserveBinId) }), default);
        var split = await receipts.SplitLineAsync(open.Header.PublicId, open.Lines[0].Id, new ReceiptLineSplitRequest(new[]
        {
            new ReceiptLineSplitPart(6m),
            new ReceiptLineSplitPart(4m, TargetBinId: Reserve2BinId),
        }), default);
        // sin documento: lo esperado capturado a mano se reparte una vez entre las partes
        Assert.Equal(new[] { (6m, (decimal?)6m, (int?)null), (4m, (decimal?)4m, (int?)null) }, split.Lines.Select(l => (l.ReceivedQty, l.ExpectedQty, l.AsnLineId)).ToArray());

        var done = await receipts.ConfirmAsync(open.Header.PublicId, null, default);
        Assert.Equal(ReceiptStatuses.Putaway, done.Header.StatusCode);
        var onHand = await f.Db.Set<StockBalance>().AsNoTracking().Where(b => b.ProductId == f.ProductNoneId).ToDictionaryAsync(b => b.WarehouseBinId!.Value, b => b.QtyOnHand);
        Assert.Equal((6m, 4m), (onHand[f.ReserveBinId], onHand[Reserve2BinId]));
    }

    [Fact]
    public async Task A_part_from_the_device_with_another_lot_becomes_a_sibling_and_counts_against_the_asn()
    {
        await using var f = await FixtureAsync();
        var clientLot = Guid.NewGuid();
        f.Db.Set<Product>().Add(new Product
        {
            ProductId = 306, PublicId = clientLot, TenantId = ReceivingFixture.TenantId, ClientId = f.ClientId, Sku = "PCL", Name = "Producto PCL",
            BaseUomLookupId = f.LookupId(LookupDomains.UnitOfMeasure, "UN"), TrackingTypeLookupId = f.LookupId(LookupDomains.TrackingType, TrackingTypes.Lot),
            PurchaseCost = 1m, IsActive = true,
        });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var asn = await f.Get<AsnService>().CreateAsync(new AsnCreateRequest(null, f.ClientPublicId, Lines: new[] { new AsnLineRequest(clientLot, 10m) }), default);
        var receipts = f.Get<ReceiptService>();
        ReceiptPartRequest Part(decimal qty, string lot, DateOnly exp) => new(AsnId: asn.Id,
            Lines: new[] { new ReceiptLineRequest(clientLot, qty, Lot(lot, exp)) }, ClientKey: Guid.NewGuid());

        var one = await receipts.ReceivePartAsync(Part(6m, "C-1", ExpA), default);
        var two = await receipts.ReceivePartAsync(Part(4m, "C-2", ExpB), default);

        Assert.Equal(one.Header.PublicId, two.Header.PublicId);
        Assert.Equal(2, two.Lines.Count);
        Assert.All(two.Lines, l => Assert.Equal(one.Lines[0].AsnLineId, l.AsnLineId));   // hermana, no línea extra
        Assert.Equal(new[] { (6m, 6m, (decimal?)6m), (4m, 4m, (decimal?)4m) }, two.Lines.Select(l => (l.ReceivedQty, l.PostedQty, l.ExpectedQty)).ToArray());
        Assert.Empty(await TxnsAsync(f, InventoryTxnTypes.Adjustment));   // nada de ajuste de varianza: todo es RECEIPT
        var done = await receipts.ConfirmAsync(one.Header.PublicId, null, default);
        Assert.Equal(ReceiptStatuses.Received, done.Header.StatusCode);
        Assert.Equal(10m, (await f.Get<AsnService>().GetAsync(asn.Id, InventoryScope.Any, default)).PostedQty);
    }

    // ---------------------------------------------------------------- el reparto: reglas y errores

    [Fact]
    public async Task Split_rules_parts_serial_cross_dock_batches_row_version_and_confirmed()
    {
        await using var f = await FixtureAsync();
        var receipts = f.Get<ReceiptService>();
        var open = await receipts.CreateAsync(new ReceiptCreateRequest(Type: ReceiptTypes.Blind,
            Lines: new[] { new ReceiptLineRequest(f.ProductNonePublicId, 10m) }), default);
        var id = open.Header.PublicId;
        var lineId = open.Lines[0].Id;

        // menos de dos partes / más de veinte → 400 parts
        var one = await Assert.ThrowsAsync<ValidationException>(() => receipts.SplitLineAsync(id, lineId, new ReceiptLineSplitRequest(new[] { new ReceiptLineSplitPart(10m) }), default));
        Assert.Equal(new[] { ReceiptSplitRules.SplitPartsRequired }, one.Errors!["parts"]);
        var many = await Assert.ThrowsAsync<ValidationException>(() => receipts.SplitLineAsync(id, lineId,
            new ReceiptLineSplitRequest(Enumerable.Range(0, 21).Select(_ => new ReceiptLineSplitPart(1m)).ToList()), default));
        Assert.Equal(new[] { ReceiptSplitRules.SplitTooManyParts }, many.Errors!["parts"]);
        // cada parte se valida como una línea: sin cantidad → parts[1].receivedQty; lote en un producto sin lote → parts[0].lot
        var noQty = await Assert.ThrowsAsync<ValidationException>(() => receipts.SplitLineAsync(id, lineId,
            new ReceiptLineSplitRequest(new[] { new ReceiptLineSplitPart(5m), new ReceiptLineSplitPart(null) }), default));
        Assert.Equal(new[] { ReceiptRules.ReceivedQtyRequired }, noQty.Errors!["parts[1].receivedQty"]);
        var lotOnNone = await Assert.ThrowsAsync<ValidationException>(() => receipts.SplitLineAsync(id, lineId,
            new ReceiptLineSplitRequest(new[] { new ReceiptLineSplitPart(5m, Lot("X", ExpA)), new ReceiptLineSplitPart(5m) }), default));
        Assert.Equal(new[] { ReceiptRules.LotNotAllowed("PN") }, lotOnNone.Errors!["parts[0].lot"]);

        // rowVersion vieja → 409
        var header = await f.Db.Set<ReceiptHeader>().SingleAsync(r => r.PublicId == id);
        header.RowVersion = new byte[] { 1, 2, 3, 4, 5, 6, 7, 8 };
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var stale = await Assert.ThrowsAsync<ConflictException>(() => receipts.SplitLineAsync(id, lineId, new ReceiptLineSplitRequest(new[]
            { new ReceiptLineSplitPart(5m), new ReceiptLineSplitPart(5m) }, Convert.ToBase64String(new byte[] { 9, 9, 9, 9, 9, 9, 9, 9 })), default));
        Assert.Equal(Teikem.Infrastructure.Persistence.DbExtensions.ConcurrencyMessage, stale.Message);

        // con tandas: la parte 0 no baja de lo asentado → 409 LineHasBatches; por encima sí
        await receipts.ConfirmBatchAsync(id, null, default);   // asienta 10
        var below = await Assert.ThrowsAsync<ConflictException>(() => receipts.SplitLineAsync(id, lineId, new ReceiptLineSplitRequest(new[]
            { new ReceiptLineSplitPart(6m), new ReceiptLineSplitPart(4m) }), default));
        Assert.Equal(ReceiptBatchRules.LineHasBatches, below.Message);
        var ok = await receipts.SplitLineAsync(id, lineId, new ReceiptLineSplitRequest(new[] { new ReceiptLineSplitPart(10m), new ReceiptLineSplitPart(3m, TargetBinId: Reserve2BinId) }), default);
        Assert.Equal(new[] { (10m, 10m), (3m, 0m) }, ok.Lines.Select(l => (l.ReceivedQty, l.PostedQty)).ToArray());

        // cruce de muelle asignado → 409
        f.Db.Set<CrossDockAllocation>().Add(new CrossDockAllocation
        {
            CrossDockPlanId = 1, ReceiptLineId = ok.Lines[1].Id, TransportOrderId = 1, AllocatedQty = 1m,
            StatusCodeId = f.StatusId(StatusDomains.AllocationStatus, AllocationStatuses.Planned), CreatedAtUtc = DateTime.UtcNow,
        });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var xd = await Assert.ThrowsAsync<ConflictException>(() => receipts.SplitLineAsync(id, ok.Lines[1].Id, new ReceiptLineSplitRequest(new[]
            { new ReceiptLineSplitPart(2m), new ReceiptLineSplitPart(1m) }), default));
        Assert.Equal(ReceiptRules.LineHasCrossDock, xd.Message);

        // recibo confirmado → 422
        var po = await receipts.CreateAsync(new ReceiptCreateRequest(PurchaseOrderPublicId: f.PoPublicId,
            Lines: new[] { new ReceiptLineRequest(f.ProductLotPublicId, 100m, Lot("A-9", ExpA)) }, Confirm: true), default);
        var closed = await Assert.ThrowsAsync<StatusRuleException>(() => receipts.SplitLineAsync(po.Header.PublicId, po.Lines[0].Id, new ReceiptLineSplitRequest(new[]
            { new ReceiptLineSplitPart(50m), new ReceiptLineSplitPart(50m) }), default));
        Assert.Equal(ReceiptRules.ReceiptNotOpen(po.Header.Number), closed.Message);
    }

    [Fact]
    public async Task Serial_products_are_not_split()
    {
        await using var f = await FixtureAsync();
        var serial = Guid.NewGuid();
        f.Db.Set<Product>().Add(new Product
        {
            ProductId = 307, PublicId = serial, TenantId = ReceivingFixture.TenantId, Sku = "PS", Name = "Producto PS",
            BaseUomLookupId = f.LookupId(LookupDomains.UnitOfMeasure, "UN"), TrackingTypeLookupId = f.LookupId(LookupDomains.TrackingType, TrackingTypes.Serial),
            PurchaseCost = 1m, IsActive = true,
        });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var receipts = f.Get<ReceiptService>();
        var open = await receipts.CreateAsync(new ReceiptCreateRequest(Lines: new[] { new ReceiptLineRequest(serial, 2m, SerialNumbers: new[] { "S1", "S2" }) }), default);
        var e = await Assert.ThrowsAsync<ValidationException>(() => receipts.SplitLineAsync(open.Header.PublicId, open.Lines[0].Id,
            new ReceiptLineSplitRequest(new[] { new ReceiptLineSplitPart(1m), new ReceiptLineSplitPart(1m) }), default));
        Assert.Equal(new[] { ReceiptSplitRules.SplitSerialNotAllowed("PS") }, e.Errors!["parts"]);
    }

    // ---------------------------------------------------------------- vencimiento obligatorio

    [Fact]
    public async Task A_lot_without_expiry_is_rejected_when_capturing_and_when_confirming()
    {
        await using var f = await FixtureAsync();
        var receipts = f.Get<ReceiptService>();

        // al capturar (alta, línea nueva, edición de la línea y parte del reparto) → 400 en la clave del lote
        var create = await Assert.ThrowsAsync<ValidationException>(() => receipts.CreateAsync(new ReceiptCreateRequest(
            Lines: new[] { new ReceiptLineRequest(f.ProductLotPublicId, 2m, Lot("N-1", null)) }), default));
        Assert.Equal(new[] { ReceiptRules.LotExpiryRequired("PL") }, create.Errors!["lines[0].lot"]);
        var open = await receipts.CreateAsync(new ReceiptCreateRequest(Lines: new[] { new ReceiptLineRequest(f.ProductLotPublicId, 2m) }), default);   // sin lote todavía: se admite
        var add = await Assert.ThrowsAsync<ValidationException>(() => receipts.AddLineAsync(open.Header.PublicId, new ReceiptLineRequest(f.ProductLotPublicId, 1m, Lot("N-2", null)), default));
        Assert.Equal(new[] { ReceiptRules.LotExpiryRequired("PL") }, add.Errors!["line.lot"]);
        var update = await Assert.ThrowsAsync<ValidationException>(() => receipts.UpdateLineAsync(open.Header.PublicId, open.Lines[0].Id,
            new ReceiptLineUpdateRequest(Lot: Lot("N-3", null)), default));
        Assert.Equal(new[] { ReceiptRules.LotExpiryRequired("PL") }, update.Errors!["lot"]);
        var part = await Assert.ThrowsAsync<ValidationException>(() => receipts.SplitLineAsync(open.Header.PublicId, open.Lines[0].Id,
            new ReceiptLineSplitRequest(new[] { new ReceiptLineSplitPart(1m, Lot("N-4", ExpA)), new ReceiptLineSplitPart(1m, Lot("N-5", null)) }), default));
        Assert.Equal(new[] { ReceiptRules.LotExpiryRequired("PL") }, part.Errors!["parts[1].lot"]);

        // al confirmar: sin lote → el mensaje de siempre; con un lote viejo sin vencimiento → LotWithoutExpiry en lines[i]
        var noLot = await Assert.ThrowsAsync<ValidationException>(() => receipts.ConfirmAsync(open.Header.PublicId, null, default));
        Assert.Equal(new[] { ReceiptRules.LotRequired("PL") }, noLot.Errors!["lines[0]"]);
        f.Db.Set<InventoryLot>().Add(new InventoryLot { LotId = 950, ProductId = LotProductId, LotNumber = "OLD-1", IsActive = true });
        (await f.Db.Set<ReceiptLine>().SingleAsync(l => l.ReceiptLineId == open.Lines[0].Id)).LotId = 950;
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var oldLot = await Assert.ThrowsAsync<ValidationException>(() => receipts.ConfirmAsync(open.Header.PublicId, null, default));
        Assert.Equal(new[] { ReceiptRules.LotWithoutExpiry("PL", "OLD-1") }, oldLot.Errors!["lines[0]"]);
        Assert.Empty(await TxnsAsync(f, InventoryTxnTypes.Receipt));

        // la tanda también lo exige
        var batch = await Assert.ThrowsAsync<ValidationException>(() => receipts.ConfirmBatchAsync(open.Header.PublicId, null, default));
        Assert.Equal(new[] { ReceiptRules.LotWithoutExpiry("PL", "OLD-1") }, batch.Errors!["lines[0]"]);

        // capturar el mismo lote con su vencimiento lo COMPLETA (excepción a D34) y ya se confirma
        var filled = await receipts.UpdateLineAsync(open.Header.PublicId, open.Lines[0].Id, new ReceiptLineUpdateRequest(Lot: Lot("OLD-1", ExpA)), default);
        Assert.Equal(("OLD-1", (DateOnly?)ExpA), (filled.Lines[0].LotNumber, filled.Lines[0].ExpiryDate));
        Assert.Equal(ExpA, (await f.Db.Set<InventoryLot>().AsNoTracking().SingleAsync(l => l.LotId == 950)).ExpiryDate);
        // otra fecha distinta a la ya guardada sigue siendo 409 (D34)
        var other = await Assert.ThrowsAsync<ConflictException>(() => receipts.UpdateLineAsync(open.Header.PublicId, open.Lines[0].Id,
            new ReceiptLineUpdateRequest(Lot: Lot("OLD-1", ExpB)), default));
        Assert.Equal(ReceiptRules.LotExistsWithOtherDates("OLD-1"), other.Message);
        var confirmed = await receipts.ConfirmAsync(open.Header.PublicId, null, default);
        Assert.False(confirmed.Header.IsOpen);
        Assert.Equal(950, Assert.Single(await TxnsAsync(f, InventoryTxnTypes.Receipt)).LotId);
    }

    [Fact]
    public async Task Returns_accept_an_existing_lot_without_expiry_but_not_a_new_one()
    {
        await using var f = await FixtureAsync();
        f.Db.Set<InventoryLot>().Add(new InventoryLot { LotId = 951, ProductId = LotProductId, LotNumber = "OLD-2", IsActive = true });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var receipts = f.Get<ReceiptService>();

        var fresh = await Assert.ThrowsAsync<ValidationException>(() => receipts.CreateAsync(new ReceiptCreateRequest(Type: ReceiptTypes.Return,
            Lines: new[] { new ReceiptLineRequest(f.ProductLotPublicId, 1m, Lot("NEW-R", null)) }), default));
        Assert.Equal(new[] { ReceiptRules.LotExpiryRequired("PL") }, fresh.Errors!["lines[0].lot"]);

        var done = await receipts.CreateAsync(new ReceiptCreateRequest(Type: ReceiptTypes.Return,
            Lines: new[] { new ReceiptLineRequest(f.ProductLotPublicId, 1m, Lot("OLD-2", null)) }, Confirm: true), default);
        Assert.False(done.Header.IsOpen);
        Assert.Equal(951, Assert.Single(await TxnsAsync(f, InventoryTxnTypes.Receipt)).LotId);
    }

    [Fact]
    public async Task Asn_line_with_a_lot_needs_its_expiry_and_the_receipt_completes_a_lot_without_one()
    {
        await using var f = await FixtureAsync();
        var clientLot = Guid.NewGuid();
        f.Db.Set<Product>().Add(new Product
        {
            ProductId = 308, PublicId = clientLot, TenantId = ReceivingFixture.TenantId, ClientId = f.ClientId, Sku = "PCL2", Name = "Producto PCL2",
            BaseUomLookupId = f.LookupId(LookupDomains.UnitOfMeasure, "UN"), TrackingTypeLookupId = f.LookupId(LookupDomains.TrackingType, TrackingTypes.Lot),
            PurchaseCost = 1m, IsActive = true,
        });
        f.Db.Set<InventoryLot>().Add(new InventoryLot { LotId = 952, ProductId = 308, LotNumber = "OLD-3", IsActive = true });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var asns = f.Get<AsnService>();

        var e = await Assert.ThrowsAsync<ValidationException>(() => asns.CreateAsync(new AsnCreateRequest(null, f.ClientPublicId,
            Lines: new[] { new AsnLineRequest(clientLot, 5m, "OLD-3") }), default));
        Assert.Equal(new[] { ReceiptRules.AsnLotExpiryRequired }, e.Errors!["lines[0].expiryDate"]);

        // sin lote sigue siendo opcional; con lote y vencimiento, el recibo completa el lote existente que no lo tenía
        await asns.CreateAsync(new AsnCreateRequest(null, f.ClientPublicId, Lines: new[] { new AsnLineRequest(clientLot, 1m) }), default);
        var asn = await asns.CreateAsync(new AsnCreateRequest(null, f.ClientPublicId, Lines: new[] { new AsnLineRequest(clientLot, 5m, "OLD-3", ExpiryDate: ExpB) }), default);
        var receipt = await f.Get<ReceiptService>().CreateAsync(new ReceiptCreateRequest(AsnId: asn.Id), default);
        Assert.Equal(("OLD-3", (DateOnly?)ExpB), (receipt.Lines[0].LotNumber, receipt.Lines[0].ExpiryDate));
        Assert.Equal(ExpB, (await f.Db.Set<InventoryLot>().AsNoTracking().SingleAsync(l => l.LotId == 952)).ExpiryDate);
    }
}
