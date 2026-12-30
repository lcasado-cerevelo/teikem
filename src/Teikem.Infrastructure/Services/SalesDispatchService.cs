using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Numbering;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Tax;
using Teikem.Infrastructure.Wms;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 264 — despacho por orden: el TABLERO (hoy, después y despachados con un mismo filtro) y el DOCUMENTO DE DESPACHO (DSP-#####) de cada orden de venta.
/// <para>
/// Tablero: «Sale hoy» y «Sale después» son las órdenes SOLICITADAS o DESPACHADAS EN PARTE con algo reservado que NO esperan la aprobación del cliente (lo que espera
/// autorización no sale a despacho; pedido de Luis, 2026-12-11), clasificadas con <see cref="DispatchDayRules.Classify"/> contra el día de hoy de la compañía y ordenadas con
/// <see cref="SalesDispatchBoardRules.Compare"/> (urgente, día, solicitud, número). «Despachados» = las órdenes con alguna recolección ACTIVA cuyo momento de
/// recolección cae en el rango de días locales (por omisión hoy), paginadas (máx. 200), la más reciente primero. Almacén, buscador, nivel/zona/sin zona y «solo
/// urgentes» filtran las TRES listas. Todo bajo el filtro de compañía y el alcance de almacén y cliente del usuario.
/// </para>
/// <para>
/// Documento: el número se asigna UNA sola vez por orden, en la primera impresión, con el candado de la orden (UPDLOCK) y el único (TenantId, SalesOrderId) como red;
/// cada impresión sube PrintCount. Cada orden va en su propia transacción corta (candado de la orden → contador), así dos «Imprimir todas» a la vez nunca se
/// bloquean en círculo. Borrador o cancelada = 422. El contenido (cliente, a dónde va o «Recoge», zona y día, líneas con lote, precio, IVU por componente y totales)
/// lo arma el navegador en PDF.
/// </para>
/// </summary>
public sealed class SalesDispatchService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, INumberSequenceService numbers)
{
    /// <summary>409 si el documento cambió a la vez (la red de los únicos; con el candado no debería pasar).</summary>
    public const string Concurrency = "El documento de despacho cambió mientras se imprimía. Vuelva a intentarlo.";

    private TenantContext T => (TenantContext)tenant;

    private sealed record StatusInfo(string Code, string Label, string Color);

    private async Task<Dictionary<int, StatusInfo>> StatusMapAsync(CancellationToken ct)
        => (await db.StatusCodes.AsNoTracking().Where(s => s.Entity == SalesCodes.StatusDomain).ToListAsync(ct))
            .ToDictionary(s => s.StatusCodeId, s => new StatusInfo(s.InternalCode, MultilingualText.Resolve(s.LabelJson, T.Lang) ?? s.InternalCode, s.ColorHex ?? "#9CA3AF"));

    private static bool IsOpen(string code) => code is SalesOrderStatuses.Requested or SalesOrderStatuses.Partial;

    // ================================================================ tablero

    public async Task<SalesDispatchBoardDto> BoardAsync(Guid? warehousePublicId, string? search, IReadOnlyCollection<int>? zoneGroupIds, IReadOnlyCollection<int>? zoneIds,
        bool noZone, bool urgentOnly, DateOnly? from, DateOnly? to, int skip, int take, CancellationToken ct, string? dispatchedSearch = null)
    {
        var today = clock.Today;
        var (rangeFrom, rangeTo, rangeError, rangeField) = SalesDispatchBoardQueryRules.Range(from, to, today);
        if (rangeError is not null) throw new ValidationException(rangeField!, rangeError);
        var (sk, tk) = SalesDispatchBoardQueryRules.Page(skip, take);
        int? warehouseId = null;
        if (warehousePublicId is Guid wp)
            warehouseId = await db.Set<Warehouse>().AsNoTracking().Where(w => w.PublicId == wp).Select(w => (int?)w.WarehouseId).FirstOrDefaultAsync(ct)
                ?? throw new NotFoundException("Almacén");
        var term = SalesDispatchBoardQueryRules.Search(search);
        var groupFilter = (zoneGroupIds ?? Array.Empty<int>()).Distinct().ToList();
        var zoneFilter = (zoneIds ?? Array.Empty<int>()).Distinct().ToList();
        var statuses = await StatusMapAsync(ct);
        var openIds = statuses.Where(kv => IsOpen(kv.Value.Code)).Select(kv => kv.Key).ToList();

        // 2026-12-11 (pedido de Luis): «Despachados» lleva además SU buscador (`dispatchedSearch`), que solo filtra esa lista (no las columnas)
        var dispatchedTerm = SalesDispatchBoardQueryRules.Search(dispatchedSearch);

        IQueryable<SalesOrder> Matching(IQueryable<SalesOrder> q, string t)
            => q.Where(o => o.Number.Contains(t)
                || db.Set<Client>().Any(c => c.ClientId == o.ClientId && (c.Name.Contains(t) || (c.Code != null && c.Code.Contains(t))))
                || (o.ConsigneeId != null && db.Locations.Any(l => l.LocationId == o.ConsigneeId && l.Name.Contains(t))));

        // el MISMO filtro para las tres listas
        IQueryable<SalesOrder> Filtered()
        {
            var q = db.Set<SalesOrder>().AsNoTracking();
            if (warehouseId is int w) q = q.Where(o => o.WarehouseId == w);
            if (urgentOnly) q = q.Where(o => o.IsUrgent);
            if (term is not null) q = Matching(q, term);
            // a dónde va (como la lista de órdenes del Lote 263): nivel, zona o «sin zona» son UN filtro; entra la orden que cumpla cualquiera
            if (groupFilter.Count > 0 || zoneFilter.Count > 0 || noZone)
                q = q.Where(o => (noZone && o.DispatchZoneId == null)
                    || (o.DispatchZoneId != null && zoneFilter.Contains(o.DispatchZoneId.Value))
                    || (o.DispatchZoneId != null && db.DispatchZones.Any(z => z.DispatchZoneId == o.DispatchZoneId && z.ZoneGroupId != null && groupFilter.Contains(z.ZoneGroupId.Value))));
            return q;
        }

        // hoy y después: solicitadas o parciales con algo reservado, sin las que esperan la aprobación del cliente (el MISMO conjunto con el que la sincronización de
        // la pistola cuenta el lugar en el tablero, SyncService.SalesOrdersAsync → BoardRank)
        var open = await Filtered()
            .Where(o => openIds.Contains(o.StatusCodeId) && !o.AwaitingClientApproval
                && !SalesAuthQueries.AwaitingPaymentTerm(db).Contains(o.SalesOrderId)   // 2026-12-15: el cambio de término de pago pendiente no se despacha
                && db.Set<SalesOrderLine>().Any(l => l.SalesOrderId == o.SalesOrderId && l.QtyReserved > 0m))
            .ToListAsync(ct);
        var ordered = SalesDispatchBoardRules.Order(open, o => new SalesDispatchBoardKey(o.IsUrgent, o.DispatchDate, o.RequestedAtUtc, o.Number));

        // despachados: alguna recolección activa en el rango de días locales
        var fromUtc = clock.StartOfDayUtc(rangeFrom);
        var toUtc = clock.StartOfDayUtc(rangeTo.AddDays(1));
        var batches = db.Set<PickBatch>().AsNoTracking().Where(b => b.IsActive && b.SalesOrderId != null && b.CollectedAtUtc >= fromUtc && b.CollectedAtUtc < toUtc);
        var dispatchedQuery = Filtered().Where(o => batches.Any(b => b.SalesOrderId == o.SalesOrderId));
        if (dispatchedTerm is not null) dispatchedQuery = Matching(dispatchedQuery, dispatchedTerm);
        var total = await dispatchedQuery.CountAsync(ct);
        var page = await dispatchedQuery
            .Select(o => new { Order = o, Last = batches.Where(b => b.SalesOrderId == o.SalesOrderId).Max(b => b.CollectedAtUtc) })
            .OrderByDescending(x => x.Last).ThenBy(x => x.Order.Number)
            .Skip(sk).Take(tk).ToListAsync(ct);
        var dispatched = page.Select(x => x.Order).ToList();

        var items = await ToItemsAsync(ordered.Concat(dispatched).DistinctBy(o => o.SalesOrderId).ToList(), statuses, today, ct);
        var todayList = new List<SalesDispatchBoardItemDto>();
        var laterList = new List<SalesDispatchBoardItemDto>();
        foreach (var o in ordered)
            (DispatchDayRules.Classify(o.DispatchDate, today) == SalesDispatchDays.Today ? todayList : laterList).Add(items[o.SalesOrderId]);
        return new SalesDispatchBoardDto(todayList, laterList,
            new PagedResult<SalesDispatchBoardItemDto>(dispatched.Select(o => items[o.SalesOrderId]).ToList(), total, sk, tk), today, rangeFrom, rangeTo);
    }

    private async Task<Dictionary<int, SalesDispatchBoardItemDto>> ToItemsAsync(IReadOnlyList<SalesOrder> orders, Dictionary<int, StatusInfo> statuses, DateOnly today, CancellationToken ct)
    {
        if (orders.Count == 0) return new();
        var ids = orders.Select(o => o.SalesOrderId).ToList();
        var clientIds = orders.Select(o => o.ClientId).Distinct().ToList();
        var warehouseIds = orders.Select(o => o.WarehouseId).Distinct().ToList();
        var consigneeIds = orders.Where(o => o.ConsigneeId != null).Select(o => o.ConsigneeId!.Value).Distinct().ToList();
        var clients = await db.Set<Client>().AsNoTracking().Where(c => clientIds.Contains(c.ClientId))
            .Select(c => new { c.ClientId, c.PublicId, c.Name, c.Code }).ToDictionaryAsync(c => c.ClientId, ct);
        var warehouses = await db.Set<Warehouse>().AsNoTracking().Where(w => warehouseIds.Contains(w.WarehouseId))
            .Select(w => new { w.WarehouseId, w.PublicId, w.Name }).ToDictionaryAsync(w => w.WarehouseId, ct);
        var consignees = consigneeIds.Count == 0 ? new Dictionary<int, (string Name, string City)>()
            : (await db.Locations.AsNoTracking().Where(l => consigneeIds.Contains(l.LocationId)).Select(l => new { l.LocationId, l.Name, l.City }).ToListAsync(ct))
                .ToDictionary(l => l.LocationId, l => (l.Name, l.City));
        var zones = await SalesOrderZoneResolver.ViewsAsync(db, orders.Where(o => o.DispatchZoneId != null).Select(o => o.DispatchZoneId!.Value), ct);
        var lineStats = await db.Set<SalesOrderLine>().AsNoTracking().Where(l => ids.Contains(l.SalesOrderId)).GroupBy(l => l.SalesOrderId)
            .Select(g => new
            {
                Id = g.Key,
                Count = g.Count(l => !(l.QtyOrdered == 0 && l.IsClosed)),
                Reserved = g.Sum(l => l.QtyReserved),
                Shipped = g.Sum(l => l.QtyShipped),
                Back = g.Any(l => l.QtyBackordered > 0 && !l.IsClosed),
            }).ToDictionaryAsync(x => x.Id, ct);
        var assigneeIds = orders.Where(o => o.AssignedToUserId != null).Select(o => o.AssignedToUserId!.Value).Distinct().ToList();
        var assignees = assigneeIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Users.AsNoTracking().Where(u => assigneeIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName ?? u.Email ?? string.Empty, ct);
        var docs = await db.Set<SalesDispatchDocument>().AsNoTracking().Where(d => ids.Contains(d.SalesOrderId))
            .Select(d => new { d.SalesOrderId, d.Number, d.PrintCount }).ToDictionaryAsync(d => d.SalesOrderId, ct);
        var picks = (await db.Set<PickBatch>().AsNoTracking().Where(b => b.IsActive && b.SalesOrderId != null && ids.Contains(b.SalesOrderId.Value))
                .Select(b => new { OrderId = b.SalesOrderId!.Value, b.Number, b.CollectedAtUtc }).ToListAsync(ct))
            .GroupBy(b => b.OrderId).ToDictionary(g => g.Key, g => g.OrderBy(b => b.CollectedAtUtc).ToList());

        return orders.ToDictionary(o => o.SalesOrderId, o =>
        {
            var s = statuses.GetValueOrDefault(o.StatusCodeId) ?? new StatusInfo(string.Empty, string.Empty, "#9CA3AF");
            var c = clients.GetValueOrDefault(o.ClientId);
            var w = warehouses.GetValueOrDefault(o.WarehouseId);
            var z = o.DispatchZoneId is int zid ? zones.GetValueOrDefault(zid) : null;
            var cons = o.ConsigneeId is int ci && consignees.TryGetValue(ci, out var cv) ? cv : ((string Name, string City)?)null;
            var st = lineStats.GetValueOrDefault(o.SalesOrderId);
            var doc = docs.GetValueOrDefault(o.SalesOrderId);
            var pk = picks.GetValueOrDefault(o.SalesOrderId);
            return new SalesDispatchBoardItemDto(o.PublicId, o.Number, s.Code, s.Label, s.Color, c?.PublicId ?? Guid.Empty, c?.Name ?? string.Empty, c?.Code,
                w?.PublicId ?? Guid.Empty, w?.Name ?? string.Empty, ShippingRules.EffectiveMode(o.DeliveryMode, o.ConsigneeId is not null), cons?.Name, cons?.City,
                z?.Code, z is null ? null : z.Name ?? z.Code, z?.ZoneGroupCode, o.DispatchDate,
                IsOpen(s.Code) ? DispatchDayRules.Classify(o.DispatchDate, today) : null,
                DispatchDayRules.MovedPastRequestDay(o.DispatchDate, o.RequestedAtUtc, clock.Zone),
                o.IsUrgent, o.AwaitingClientApproval, o.RequestedAtUtc, o.RequiredDate,
                st?.Count ?? 0, st?.Reserved ?? 0m, st?.Shipped ?? 0m, st?.Back ?? false,
                SalesOrderExtraRules.Total(o.Subtotal, o.TaxAmount, o.ShippingCharge, o.ShippingTaxAmount),
                o.AssignedToUserId, o.AssignedToUserId is int au ? assignees.GetValueOrDefault(au) : null,
                doc?.Number, doc?.PrintCount ?? 0,
                pk is { Count: > 0 } ? pk[^1].CollectedAtUtc : null, pk?.Select(b => b.Number).ToList() ?? new List<string>());
        });
    }

    // ================================================================ documento de despacho

    /// <summary>
    /// Imprime los documentos de despacho de las órdenes (1 a 100, sin repetir): asigna el número DSP-##### a las que no lo tienen (una sola vez), sube PrintCount de
    /// todas y devuelve el contenido en el orden pedido. 400 vacío o más de 100; 404 si alguna no existe en la compañía; 422 si alguna está en borrador o cancelada
    /// (se revisan TODAS antes de numerar ninguna).
    /// </summary>
    public async Task<IReadOnlyList<SalesDispatchDocumentDto>> PrintAsync(SalesDispatchDocumentsRequest? req, CancellationToken ct)
    {
        var ids = SalesDispatchDocumentRules.Distinct(req?.OrderPublicIds);
        var error = SalesDispatchDocumentRules.Validate(ids);
        if (error is not null) throw new ValidationException("orderPublicIds", error);
        var statuses = await StatusMapAsync(ct);
        var heads = await db.Set<SalesOrder>().AsNoTracking().Where(o => ids.Contains(o.PublicId))
            .Select(o => new { o.SalesOrderId, o.PublicId, o.Number, o.StatusCodeId, o.ClientId }).ToListAsync(ct);
        foreach (var id in ids)
        {
            var h = heads.FirstOrDefault(x => x.PublicId == id) ?? throw new NotFoundException("Orden de venta", id, feminine: true);
            if (!SalesDispatchDocumentRules.Printable(statuses.GetValueOrDefault(h.StatusCodeId)?.Code ?? string.Empty))
                throw new StatusRuleException(SalesDispatchDocumentRules.NotRequested(h.Number));
        }

        await numbers.EnsureAsync(SalesDispatchDocumentCodes.NumberKind, null, ct);
        var tenantId = T.RequireTenantId();
        var me = tenant.UserId;
        foreach (var h in heads.OrderBy(x => x.SalesOrderId))
        {
            await db.RunInTransactionAsync(async ct2 =>
            {
                var order = await db.LockSalesOrderAsync(h.SalesOrderId, ct2);   // el candado de la orden: nadie más numera su documento a la vez
                if (!SalesDispatchDocumentRules.Printable(statuses.GetValueOrDefault(order.StatusCodeId)?.Code ?? string.Empty))
                    throw new StatusRuleException(SalesDispatchDocumentRules.NotRequested(order.Number));   // se canceló en medio
                var now = DateTime.UtcNow;
                var doc = await db.Set<SalesDispatchDocument>().AsTracking().FirstOrDefaultAsync(d => d.SalesOrderId == h.SalesOrderId, ct2);
                if (doc is null)
                {
                    var number = await numbers.NextNumberAsync(SalesDispatchDocumentCodes.NumberKind, NumberContext.ForClient(order.ClientId), ct2);
                    doc = new SalesDispatchDocument
                    {
                        PublicId = Guid.NewGuid(), TenantId = tenantId, SalesOrderId = order.SalesOrderId, Number = number, IssuedAtUtc = now, IssuedBy = me, PrintCount = 0,
                    };
                    db.Set<SalesDispatchDocument>().Add(doc);
                }
                doc.PrintCount++;
                doc.LastPrintedAtUtc = now;
                doc.LastPrintedBy = me;
                await db.SaveGuardedAsync(Concurrency, ct2);
            }, ct);
            db.ChangeTracker.Clear();
        }
        var built = await BuildDocumentsAsync(heads.Select(h => h.SalesOrderId).ToList(), statuses, ct);
        return ids.Select(id => built[heads.First(h => h.PublicId == id).SalesOrderId]).ToList();
    }

    private sealed record LotPortion(int LineId, int ProductId, int LotId, decimal Quantity);

    /// <summary>El contenido de los documentos (ya numerados) de esas órdenes.</summary>
    private async Task<Dictionary<int, SalesDispatchDocumentDto>> BuildDocumentsAsync(IReadOnlyList<int> orderIds, Dictionary<int, StatusInfo> statuses, CancellationToken ct)
    {
        var today = clock.Today;
        var lang = T.Lang;
        var orders = await db.Set<SalesOrder>().AsNoTracking().Include(o => o.Lines).Where(o => orderIds.Contains(o.SalesOrderId)).ToListAsync(ct);
        var docs = await db.Set<SalesDispatchDocument>().AsNoTracking().Where(d => orderIds.Contains(d.SalesOrderId)).ToDictionaryAsync(d => d.SalesOrderId, ct);
        var clientIds = orders.Select(o => o.ClientId).Distinct().ToList();
        var clients = await db.Set<Client>().AsNoTracking().Where(c => clientIds.Contains(c.ClientId))
            .Select(c => new { c.ClientId, c.PublicId, c.Name, c.Code }).ToDictionaryAsync(c => c.ClientId, ct);
        var warehouseIds = orders.Select(o => o.WarehouseId).Distinct().ToList();
        var warehouses = await db.Set<Warehouse>().AsNoTracking().Where(w => warehouseIds.Contains(w.WarehouseId)).ToDictionaryAsync(w => w.WarehouseId, w => w.Name, ct);
        var consigneeIds = orders.Where(o => o.ConsigneeId != null).Select(o => o.ConsigneeId!.Value).Distinct().ToList();
        var consignees = consigneeIds.Count == 0 ? new Dictionary<int, Location>()
            : await db.Locations.AsNoTracking().Where(l => consigneeIds.Contains(l.LocationId)).ToDictionaryAsync(l => l.LocationId, ct);
        var zones = await SalesOrderZoneResolver.ViewsAsync(db, orders.Where(o => o.DispatchZoneId != null).Select(o => o.DispatchZoneId!.Value), ct);

        var lines = orders.SelectMany(o => o.Lines).ToList();
        var lineIds = lines.Select(l => l.SalesOrderLineId).ToList();
        var kitLines = (await db.Set<SalesOrderLineComponent>().AsNoTracking().Where(c => lineIds.Contains(c.SalesOrderLineId)).Select(c => c.SalesOrderLineId).Distinct().ToListAsync(ct))
            .ToHashSet();
        // de dónde sale: lo ya recolectado (líneas de recolecciones activas) y lo que sigue reservado
        var picked = await (from pl in db.Set<PickBatchLine>().AsNoTracking()
                            join b in db.Set<PickBatch>().AsNoTracking() on pl.PickBatchId equals b.PickBatchId
                            where b.IsActive && b.SalesOrderId != null && orderIds.Contains(b.SalesOrderId.Value) && pl.SalesOrderLineId != null && pl.LotId != null
                            select new { LineId = pl.SalesOrderLineId!.Value, pl.ProductId, LotId = pl.LotId!.Value, pl.Quantity }).ToListAsync(ct);
        var reserved = await db.Set<SalesOrderReservation>().AsNoTracking().Where(r => lineIds.Contains(r.SalesOrderLineId) && r.LotId != null)
            .Select(r => new { LineId = r.SalesOrderLineId, r.ProductId, LotId = r.LotId!.Value, r.Quantity }).ToListAsync(ct);
        var lineProduct = lines.ToDictionary(l => l.SalesOrderLineId, l => l.ProductId);
        var portions = picked.Select(p => new LotPortion(p.LineId, p.ProductId, p.LotId, p.Quantity))
            .Concat(reserved.Select(r => new LotPortion(r.LineId, r.ProductId ?? lineProduct.GetValueOrDefault(r.LineId), r.LotId, r.Quantity)))
            .ToList();
        var productIds = lines.Select(l => l.ProductId).Concat(portions.Select(p => p.ProductId)).Distinct().ToList();
        var products = await db.Set<Product>().AsNoTracking().Where(p => productIds.Contains(p.ProductId))
            .Select(p => new { p.ProductId, p.PublicId, p.Sku, p.Name, p.DispatchPackUomLookupId, p.DispatchPackQty }).ToDictionaryAsync(p => p.ProductId, ct);
        var packLabels = await PackLabels.LoadAsync(db, lang, products.Values.Select(p => p.DispatchPackUomLookupId), ct);
        var lotIds = portions.Select(p => p.LotId).Distinct().ToList();
        var lots = lotIds.Count == 0 ? new Dictionary<int, (string Number, DateOnly? Expiry)>()
            : (await db.InventoryLots.AsNoTracking().Where(l => lotIds.Contains(l.LotId)).Select(l => new { l.LotId, l.LotNumber, l.ExpiryDate }).ToListAsync(ct))
                .ToDictionary(l => l.LotId, l => (Number: l.LotNumber, Expiry: l.ExpiryDate));

        var tenantRow = await db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TenantId == T.RequireTenantId(), ct);
        var format = tenantRow is null ? TenantFormatRules.Defaults(TenantFormatRules.DefaultRegion) : TenantFormatRules.Read(tenantRow);
        var decimals = (int)format.CurrencyDecimals;
        var rateIds = lines.Where(l => l.TaxRateId != null).Select(l => l.TaxRateId!.Value).Distinct().ToList();
        var rates = rateIds.Count == 0 ? new Dictionary<int, TaxRateInfo>()
            : (await db.TaxRates.AsNoTracking().Include(t => t.Components).Where(t => rateIds.Contains(t.TaxRateId)).ToListAsync(ct))
                .ToDictionary(t => t.TaxRateId, t => new TaxRateInfo(t.TaxRateId, t.Code, t.Name, t.Percent,
                    t.Components.OrderBy(c => c.SortOrder).ThenBy(c => c.TaxRateComponentId).Select(c => new TaxComponentInfo(c.Code, c.Name, c.Percent)).ToList()));

        var result = new Dictionary<int, SalesDispatchDocumentDto>();
        foreach (var o in orders)
        {
            var s = statuses.GetValueOrDefault(o.StatusCodeId) ?? new StatusInfo(string.Empty, string.Empty, "#9CA3AF");
            var doc = docs[o.SalesOrderId];
            var c = clients.GetValueOrDefault(o.ClientId);
            var mode = ShippingRules.EffectiveMode(o.DeliveryMode, o.ConsigneeId is not null);
            var cons = mode == SalesDeliveryModes.Pickup || o.ConsigneeId is not int ci ? null : consignees.GetValueOrDefault(ci);
            var z = o.DispatchZoneId is int zid ? zones.GetValueOrDefault(zid) : null;
            var docLines = new List<SalesDispatchDocumentLineDto>();
            var taxLines = new List<TaxBreakdownLine>();
            foreach (var l in o.Lines.OrderBy(l => l.LineNo))
            {
                var qty = SalesDispatchDocumentRules.LineQuantity(l.QtyShipped, l.QtyReserved);
                if (qty <= 0m) continue;
                var isKit = kitLines.Contains(l.SalesOrderLineId);
                var lineLots = portions.Where(p => p.LineId == l.SalesOrderLineId)
                    .GroupBy(p => (p.ProductId, p.LotId))
                    .Select(g => new SalesDispatchDocumentLotDto(isKit || g.Key.ProductId != l.ProductId ? products.GetValueOrDefault(g.Key.ProductId)?.Sku : null,
                        lots.TryGetValue(g.Key.LotId, out var lot) ? lot.Number : string.Empty, lots.TryGetValue(g.Key.LotId, out var lot2) ? lot2.Expiry : null, g.Sum(p => p.Quantity)))
                    .OrderBy(x => x.Sku ?? string.Empty, StringComparer.Ordinal).ThenBy(x => x.ExpiryDate ?? DateOnly.MaxValue).ThenBy(x => x.LotNumber, StringComparer.Ordinal)
                    .ToList();
                // 2026-12-30: el importe, su descuento por paquete y el neto (lo que suma el subtotal y sobre lo que va el IVU)
                var lineAmount = SalesDispatchDocumentRules.LineAmount(qty, l.UnitPrice, decimals);
                var exact = SalesDispatchDocumentRules.LineDiscount(l, qty);
                var amount = Math.Round(PackPriceRules.NetAmount(qty, l.UnitPrice, exact), decimals, MidpointRounding.AwayFromZero);
                if (exact == 0m) amount = lineAmount;
                var discount = lineAmount - amount;   // en el papel todo va a los decimales de la moneda y la resta cuadra
                var lineNet = PackPriceRules.NetAmount(l.QtyOrdered, l.UnitPrice, l.DiscountAmount);
                var lineTax = SalesDispatchDocumentRules.LineTax(l.TaxAmount, l.QtyOrdered, qty, l.IsTaxExempt, decimals,
                    l.DiscountAmount > 0m && lineNet > 0m ? PackPriceRules.NetAmount(qty, l.UnitPrice, exact) / lineNet : null);
                taxLines.Add(new TaxBreakdownLine(l.TaxRateId, l.TaxRatePct, lineTax, l.IsTaxExempt, l.TaxReason == Teikem.Domain.Tax.TaxReasons.ExemptProductPeriodPartial));
                var p = products.GetValueOrDefault(l.ProductId);
                docLines.Add(new SalesDispatchDocumentLineDto(l.LineNo, p?.Sku ?? string.Empty, p?.Name ?? string.Empty, lineLots, qty, l.UnitPrice, amount, lineTax, l.IsTaxExempt,
                    p?.PublicId, packLabels.Of(p?.DispatchPackUomLookupId), p?.DispatchPackQty, lineAmount, discount));
            }
            var taxRows = TaxBreakdownRules.Compute(taxLines, o.ShippingTaxAmount, rates, decimals);
            var subtotal = docLines.Sum(x => x.Amount);
            var tax = Math.Round(taxLines.Sum(x => x.TaxAmount) + o.ShippingTaxAmount, decimals, MidpointRounding.AwayFromZero);
            var shipping = Math.Round(o.ShippingCharge, decimals, MidpointRounding.AwayFromZero);
            result[o.SalesOrderId] = new SalesDispatchDocumentDto(doc.PublicId, doc.Number, doc.IssuedAtUtc, doc.PrintCount, doc.LastPrintedAtUtc,
                o.PublicId, o.Number, s.Code, s.Label, o.RequestedAtUtc, o.RequiredDate, o.IsUrgent, o.Notes,
                c?.PublicId ?? Guid.Empty, c?.Name ?? string.Empty, c?.Code, warehouses.GetValueOrDefault(o.WarehouseId) ?? string.Empty,
                mode, cons?.Name, cons?.Line1, cons?.Line2, cons?.City, cons?.State, cons?.PostalCode,
                z?.Code, z is null ? null : z.Name ?? z.Code, z?.ZoneGroupCode, o.DispatchDate, IsOpen(s.Code) ? DispatchDayRules.Classify(o.DispatchDate, today) : null,
                docLines,
                taxRows.Select(r => new SalesDispatchDocumentTaxDto(r.Kind.ToString().ToUpperInvariant(), TaxBreakdownRules.Label(r, lang), r.Percent, r.Amount, r.IsExempt)).ToList(),
                subtotal, tax, shipping, Math.Round(o.ShippingTaxAmount, decimals, MidpointRounding.AwayFromZero), subtotal + tax + shipping);
        }
        return result;
    }
}
