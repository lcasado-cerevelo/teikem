using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Clients;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 266 (pedido de venta sin conexión, docs/lote266-267-268-diseno.md §3) — la DESCARGA de la app del vendedor: meta, cartera de clientes (con crédito, vencido,
/// consignatarios y formas de pago del Lote 260), productos con el precio general ya resuelto, las excepciones de precio por cliente y las existencias. Todo bajo el
/// filtro de compañía; páginas de hasta 500 con el cursor opaco de SyncService (los precios con su propio cursor cliente/producto). Descarga COMPLETA por generación
/// (sin since): la cartera, los precios y el crédito cambian sin bitácora (pedidos nuevos, cobros importados). Los precios salen de
/// <see cref="SalesCatalogService.PricingAsync"/>, la misma resolución que el catálogo del pedido: el teléfono nunca calcula reglas.
/// </summary>
public sealed class SalesOfflineSyncService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, ILookupCache lookups, PermissionService permissions,
    ModuleService modules, SalesCatalogService catalog, SalesStockService stock, TaxService tax, IClientBalanceProvider balance)
{
    private TenantContext T => (TenantContext)tenant;

    // ================================================================ meta

    public async Task<SalesOfflineMetaDto> MetaAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var tenantId = T.RequireTenantId();
        var userId = T.RequireUserId();
        var settings = await db.Tenants.AsNoTracking().IgnoreQueryFilters().Where(t => t.TenantId == tenantId)
            .Select(t => new { t.SalesOfflineMaxAgeHours, t.SalesSubmitReauthMode, t.Aal2WindowMinutes, t.ProductPhotosEnabled }).FirstAsync(ct);
        var methods = await LabelsAsync(SalesPaymentMethods.Domain, ct);
        var terms = await LabelsAsync(LookupDomains.PaymentTerm, ct);

        var warehouses = await db.Warehouses.AsNoTracking().Where(w => w.IsActive).OrderBy(w => w.Code)
            .Select(w => new { w.WarehouseId, w.PublicId, w.Code, w.Name, w.IsMain }).ToListAsync(ct);
        var mainId = warehouses.Count == 0 ? (int?)null : WarehouseRules.MainWarehouseId(warehouses.Select(w => (w.WarehouseId, w.IsMain, true)));
        var deliveryId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Delivery, ct);
        var shared = await db.Locations.AsNoTracking().Where(l => l.ClientId == null && l.IsActive && l.LocationTypeLookupId == deliveryId).OrderBy(l => l.Name)
            .Select(l => new SyncSalesConsigneeDto(l.PublicId, l.Name, l.Code, l.Line1, l.City, l.PostalCode)).ToListAsync(ct);

        var perms = new SalesOfflinePermissionsDto(await permissions.HasPermissionAsync(PermissionCatalog.SalesPrice, ct),
            await permissions.HasPermissionAsync(PermissionCatalog.SalesPaymentLoosen, ct), await permissions.HasPermissionAsync(OrderStatusService.CreditOverridePermission, ct),
            await permissions.HasPermissionAsync(PermissionCatalog.OrdersOverdueOverride, ct));
        var (mode, clients, capped) = await SalesSellerQueries.PortfolioAsync(db, tenantId, userId, SalesOfflineRules.MaxPortfolioClients, ct);
        var products = await GeneralProductsAsync(ct);
        var counts = new SalesOfflineCountsDto(await clients.CountAsync(ct), products.Count, products.Count(p => p.IsPromotion && p.ImagePublicId is not null), capped);
        return new SalesOfflineMetaDto(now, now, clock.Today, settings.SalesOfflineMaxAgeHours, SalesOfflineRules.WarnAgeHours, settings.ProductPhotosEnabled,
            SalesSubmitReauthRules.Normalize(settings.SalesSubmitReauthMode), settings.Aal2WindowMinutes <= 0 ? 30 : settings.Aal2WindowMinutes, methods, terms,
            warehouses.Select(w => new SalesStockWarehouseDto(w.PublicId, w.Code, w.Name, w.WarehouseId == mainId)).ToList(), shared, perms, mode, counts,
            SalesOfflineRules.MaxOrdersPerPush, SyncRules.MaxTake);
    }

    // ================================================================ cartera de clientes

    /// <summary>La cartera (DECISIÓN D9) por páginas de ClientId, con crédito, vencido, consignatarios propios y formas de pago del Lote 260.</summary>
    public async Task<SyncPage<SyncSalesClientDto>> ClientsAsync(string? cursor, int? take, CancellationToken ct)
    {
        var (size, afterId, now) = Prepare(cursor, take);
        var tenantId = T.RequireTenantId();
        var (_, portfolio, _) = await SalesSellerQueries.PortfolioAsync(db, tenantId, T.RequireUserId(), SalesOfflineRules.MaxPortfolioClients, ct);
        if (afterId is int after) portfolio = portfolio.Where(c => c.ClientId > after);
        var rows = await portfolio.OrderBy(c => c.ClientId).Take(size + 1).ToListAsync(ct);
        var (page, next) = SyncRules.Cut(rows, size, c => c.ClientId);
        if (page.Count == 0) return new SyncPage<SyncSalesClientDto>(Array.Empty<SyncSalesClientDto>(), null, now);

        var today = clock.Today;
        var ids = page.Select(c => c.ClientId).ToList();
        var statuses = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == StatusDomains.ClientStatus).ToDictionaryAsync(s => s.StatusCodeId, ct);
        var chains = await ClientChainQueries.ChainsByIdAsync(db, page.Where(c => c.ChainId != null).Select(c => c.ChainId!.Value), ct);

        // direcciones: la física (CORPORATE) y los consignatarios propios de entrega (DELIVERY); los compartidos van en meta
        var corporateId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Corporate, ct);
        var deliveryId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Delivery, ct);
        var locations = await db.Locations.AsNoTracking()
            .Where(l => l.ClientId != null && ids.Contains(l.ClientId.Value) && l.IsActive && (l.LocationTypeLookupId == corporateId || l.LocationTypeLookupId == deliveryId))
            .OrderBy(l => l.Name).ThenBy(l => l.LocationId)
            .Select(l => new { ClientId = l.ClientId!.Value, l.LocationTypeLookupId, Dto = new SyncSalesConsigneeDto(l.PublicId, l.Name, l.Code, l.Line1, l.City, l.PostalCode) })
            .ToListAsync(ct);
        var byClient = locations.ToLookup(l => l.ClientId);

        // crédito: lo vendido y sin despachar de sus órdenes de venta abiertas (una consulta) + lo pendiente de transporte (la costura IClientBalanceProvider, solo con límite)
        var openIds = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == SalesCodes.StatusDomain
            && (s.InternalCode == SalesOrderStatuses.Requested || s.InternalCode == SalesOrderStatuses.Partial)).Select(s => s.StatusCodeId).ToListAsync(ct);
        var openSales = await db.Set<SalesOrder>().AsNoTracking().Where(o => ids.Contains(o.ClientId) && openIds.Contains(o.StatusCodeId))
            .GroupBy(o => o.ClientId).Select(g => new { g.Key, Sum = g.Sum(o => o.Subtotal + o.TaxAmount + o.ShippingCharge + o.ShippingTaxAmount) })
            .ToDictionaryAsync(x => x.Key, x => x.Sum, ct);
        var transport = new Dictionary<int, decimal>();
        foreach (var c in page.Where(c => c.CreditLimit is not null)) transport[c.ClientId] = await balance.PendingBalanceAsync(c.ClientId, null, ct);

        // vencido (Lote 257) en lote: los ajustes y la foto una vez, la posición de los clientes de la página en una consulta; la promesa vigente (Lote 258)
        var arSettings = await ReceivableQueries.SettingsAsync(db, tenantId, ct);
        var batch = await ReceivableQueries.CurrentBatchAsync(db, ct);
        var stale = batch is not null && ReceivableRules.IsStale(batch.CutoffDate, today, arSettings.MaxStaleDays);
        var positions = batch is null ? new Dictionary<int, ArPosition>() : await ReceivableQueries.PositionsAsync(db, batch, ids, today, arSettings, ct);
        var promises = (await db.Set<ClientOverdueAuthorization>().AsNoTracking().Where(a => ids.Contains(a.ClientId) && a.IsActive && a.RevokedAtUtc == null).ToListAsync(ct))
            .GroupBy(a => a.ClientId).ToDictionary(g => g.Key, g => g.OrderByDescending(a => a.ClientOverdueAuthorizationId).First());

        // exención de IVU (estimado del total, DECISIÓN D14): ALL = de todo el impuesto; PARTIAL = de algunos componentes
        var exempt = new Dictionary<int, string>();
        if (await modules.IsEnabledAsync(ModuleKeys.Tax, ct))
            foreach (var e in (await tax.ListExemptionsAsync(null, ct)).Where(e => ids.Contains(e.ClientId) && e.IsActive && e.ValidFrom <= today && (e.ValidTo is null || e.ValidTo >= today)))
                exempt[e.ClientId] = e.Scope == "ALL" || exempt.GetValueOrDefault(e.ClientId) == "ALL" ? "ALL" : "PARTIAL";

        var items = new List<SyncSalesClientDto>(page.Count);
        foreach (var c in page)
        {
            var status = statuses.GetValueOrDefault(c.StatusCodeId);
            var chain = c.ChainId is int chId && chains.TryGetValue(chId, out var ch) && ch.IsActive ? ch : null;
            var mine = byClient[c.ClientId].ToList();
            var physical = mine.FirstOrDefault(l => l.LocationTypeLookupId == corporateId)?.Dto;
            var consignees = mine.Where(l => l.LocationTypeLookupId == deliveryId).Select(l => l.Dto).ToList();
            var exposure = openSales.GetValueOrDefault(c.ClientId) + transport.GetValueOrDefault(c.ClientId);
            var (_, available) = CreditRules.Evaluate(new CreditCheck(c.CreditLimit, exposure, 0m));
            var credit = new SyncSalesCreditDto(c.CreditLimit, Math.Max(0m, exposure), available);

            var clientMode = ReceivableRules.ParseClientMode(c.OverdueGuard) ?? ArCodes.ClientInherit;
            var effective = ReceivableRules.EffectiveMode(arSettings.Mode, clientMode);
            SyncSalesOverdueDto overdue;
            if (effective == ArCodes.GuardOff || batch is null) overdue = new SyncSalesOverdueDto(ArCodes.DecisionNone, 0m, null, null, false, batch?.CutoffDate);
            else
            {
                var eval = ReceivableQueries.Decide(arSettings, clientMode, effective, batch, stale, positions.GetValueOrDefault(c.ClientId) ?? ArPosition.Empty(c.ClientId, arSettings));
                overdue = new SyncSalesOverdueDto(eval.Decision, eval.OverdueCounted, eval.OldestDays, eval.Message, eval.Stale, batch.CutoffDate);
            }
            if (promises.GetValueOrDefault(c.ClientId) is { } p && SalesAuthRules.IsCurrent(p.IsActive, p.RevokedAtUtc, p.ValidUntil, today))
                overdue = overdue with { PromiseValidUntil = p.ValidUntil, PromiseRemaining = SalesAuthRules.Remaining(p.MaxAmount, p.UsedAmount) };

            var pay = await catalog.PaymentOptionsForAsync(c.PaymentTermLookupId, ct);
            items.Add(new SyncSalesClientDto(c.ClientId, c.PublicId, c.Code, c.Name, status?.InternalCode ?? string.Empty,
                status is null ? null : MultilingualText.Resolve(status.LabelJson, T.Lang), pay.ClientTerm, pay.ClientTermLabel, c.RequireOrderSignature,
                exempt.GetValueOrDefault(c.ClientId, "NONE"), chain?.PublicId, chain?.Name, physical, consignees, credit, overdue, pay.Allowed, pay.All, pay.CanLoosen));
        }
        return new SyncPage<SyncSalesClientDto>(items, next, now);
    }

    // ================================================================ productos

    /// <summary>Los productos vendibles con el precio general resuelto (los mismos que CatalogAsync sin cliente, más los kits de oferta de algunos clientes), por ProductId.</summary>
    public async Task<SyncPage<SyncSalesProductDto>> ProductsAsync(string? cursor, int? take, CancellationToken ct)
    {
        var (size, afterId, now) = Prepare(cursor, take);
        var all = await GeneralProductsAsync(ct);
        var rows = all.Where(p => afterId is not int a || p.Id > a).Take(size + 1).ToList();
        var (page, next) = SyncRules.Cut(rows, size, p => p.Id);
        if (page.Count == 0) return new SyncPage<SyncSalesProductDto>(page, next, now);
        // la tasa de IVU sin exención de cada producto de la página (0 sin el módulo TAX): un cálculo con 100 por línea
        var rates = new Dictionary<int, decimal>();
        if (await modules.IsEnabledAsync(ModuleKeys.Tax, ct))
        {
            var calc = await tax.CalculateAsync(new TaxCalcRequest(null, clock.Today, page.Select(p => new TaxCalcLineRequest(p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture), p.Id, null, 100m)).ToList()), ct);
            foreach (var l in calc.Lines) rates[int.Parse(l.Key, System.Globalization.CultureInfo.InvariantCulture)] = l.TaxRatePct;
        }
        return new SyncPage<SyncSalesProductDto>(page.Select(p => p with { TaxRatePct = rates.GetValueOrDefault(p.Id) }).ToList(), next, now);
    }

    private List<SyncSalesProductDto>? _general;
    private SalesCatalogService.ClientPricing? _generalPricing;
    private List<Product>? _sellable;
    private HashSet<int>? _clientOnlyKits;

    /// <summary>La lista completa de productos con el precio general (se calcula una vez por petición), ordenada por ProductId.</summary>
    private async Task<List<SyncSalesProductDto>> GeneralProductsAsync(CancellationToken ct)
    {
        if (_general is not null) return _general;
        var today = clock.Today;
        _sellable ??= await catalog.SellableProductsAsync(ct);
        var g = _generalPricing ??= await catalog.PricingAsync(null, today, _sellable, ct);
        var inGeneral = g.Products.Select(p => p.ProductId).ToHashSet();
        // kits de oferta que no se venden a todos pero sí a algún cliente o cadena (están en una oferta publicada y vigente)
        var inAnyOffer = (await db.Set<OfferItem>().AsNoTracking()
            .Where(i => i.IsActive && db.Set<Offer>().Any(o => o.OfferId == i.OfferId && o.IsActive && o.IsPublished && o.ValidFrom <= today && (o.ValidTo == null || o.ValidTo >= today)))
            .Select(i => i.ProductId).Distinct().ToListAsync(ct)).ToHashSet();
        _clientOnlyKits = _sellable.Where(p => p.IsOfferKit && !inGeneral.Contains(p.ProductId) && inAnyOffer.Contains(p.ProductId)).Select(p => p.ProductId).ToHashSet();
        var listed = _sellable.Where(p => inGeneral.Contains(p.ProductId) || _clientOnlyKits.Contains(p.ProductId)).OrderBy(p => p.ProductId).ToList();

        var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        var productImages = await PriceListQueries.ProductImagesAsync(db, listed, kitTypeId, ct);
        var images = await PriceListQueries.FilePublicIdsAsync(db, productImages.Values.Concat(g.Resolved.Values.Select(r => r.ImageFileId)).Concat(g.OfferOf.Values.Select(x => x.Item.ImageFileId)), ct);
        var refs = await RefsAsync(new[] { g }, ct);
        _general = listed.Select(p =>
        {
            var isKit = kitTypeId is not null && p.ProductTypeLookupId == kitTypeId;
            var sold = g.Resolved.TryGetValue(p.ProductId, out var r);
            (OfferView Offer, OfferItemView Item)? shown = g.OfferOf.TryGetValue(p.ProductId, out var oo) ? oo : null;
            // la foto como el catálogo: la del renglón (de la oferta para un kit de oferta; de la lista u oferta que dio el precio para lo demás) → la del producto → la de sus piezas
            var rowImage = p.IsOfferKit ? shown?.Item.ImageFileId ?? r?.ImageFileId : r?.ImageFileId;
            var fileId = ProductImageRules.Resolve(rowImage, productImages.GetValueOrDefault(p.ProductId), false, null);
            var f = Fields(sold ? r : null, shown, refs, p);
            return new SyncSalesProductDto(p.ProductId, p.PublicId, p.Sku, p.Name, p.Brand, isKit, isKit && p.IsOfferKit && p.KitAdjustable, p.IsOfferKit, sold,
                f.Price, f.Source, f.ListPublicId, f.IsPromotion, f.OfferPublicId, f.OfferName, f.OfferFrom, f.OfferTo, f.OfferPrice, p.SalePrice,
                fileId is int fid && images.TryGetValue(fid, out var gid) ? gid : null, 0m, p.Barcode,
                PackQty: f.PackQty, SellByPack: f.SalePackQty > 0m, SalePackQty: f.SalePackQty, PackPrice: f.PackPrice, PackOnly: f.PackPrice is not null && f.SalePackQty > 0m);   // 2026-12-15 (requerimiento 6); 2026-12-30: la regla del precio general
        }).ToList();
        return _general;
    }

    // ================================================================ precios por cliente

    /// <summary>
    /// Las EXCEPCIONES de precio de cada cliente de la cartera frente al precio general (lo que difiere en precio, origen, lista u oferta que lo presenta; los kits de
    /// oferta que solo él compra; 2026-12-30: también lo que difiere solo en la regla de paquete; los que a él no se le venden con Available = false). Páginas de hasta 500 renglones, en orden de cliente y producto.
    /// </summary>
    public async Task<SyncPage<SyncSalesPriceDto>> PricesAsync(string? cursor, int? take, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var (size, takeError) = SyncRules.ResolveTake(take);
        if (takeError is not null) throw new ValidationException("take", takeError);
        var (position, cursorError) = SalesOfflineRules.DecodePriceCursor(cursor);
        if (cursorError is not null) throw new ValidationException("cursor", cursorError);

        await GeneralProductsAsync(ct);
        var g = _generalPricing!;
        var candidates = g.Products.Select(p => p.ProductId).Concat(_clientOnlyKits!).Distinct().OrderBy(id => id).ToList();
        var sellable = _sellable!.ToDictionary(p => p.ProductId);
        var (_, portfolio, _) = await SalesSellerQueries.PortfolioAsync(db, T.RequireTenantId(), T.RequireUserId(), SalesOfflineRules.MaxPortfolioClients, ct);
        var today = clock.Today;

        // los clientes de la cartera desde el del cursor (inclusive: puede quedar a medias), de 50 en 50, hasta juntar más de una página de renglones
        var rows = new List<(int ClientId, int ProductId, SyncSalesPriceDto Dto)>();
        int? processed = null;
        const int chunk = 50;
        while (rows.Count <= size)
        {
            var q = portfolio;
            if (processed is int last) q = q.Where(c => c.ClientId > last);
            else if (position is { } start) q = q.Where(c => c.ClientId >= start.ClientId);
            var clients = await q.OrderBy(c => c.ClientId).Select(c => new { c.ClientId, c.PublicId }).Take(chunk).ToListAsync(ct);
            foreach (var c in clients)
            {
                var mine = await catalog.PricingAsync(c.ClientId, today, _sellable!, ct);
                var refs = await RefsAsync(new[] { g, mine }, ct);
                foreach (var pid in candidates)
                {
                    if (position is { } p1 && c.ClientId == p1.ClientId && pid <= p1.ProductId) continue;
                    var dto = PriceRow(c.PublicId, sellable[pid], g, mine, refs);
                    if (dto is not null) rows.Add((c.ClientId, pid, dto));
                }
                processed = c.ClientId;
                if (rows.Count > size) break;
            }
            if (clients.Count < chunk) break;
        }
        if (rows.Count <= size) return new SyncPage<SyncSalesPriceDto>(rows.Select(r => r.Dto).ToList(), null, now);
        var items = rows.Take(size).ToList();
        return new SyncPage<SyncSalesPriceDto>(items.Select(r => r.Dto).ToList(), SalesOfflineRules.EncodePriceCursor(items[^1].ClientId, items[^1].ProductId), now);
    }

    /// <summary>El renglón de excepción de un producto para un cliente (null = el cliente lo compra igual que el precio general).</summary>
    private static SyncSalesPriceDto? PriceRow(Guid clientPublicId, Product product, SalesCatalogService.ClientPricing general,
        SalesCatalogService.ClientPricing mine, Refs refs)
    {
        var (productId, productPublicId) = (product.ProductId, product.PublicId);
        var inGeneral = general.Resolved.TryGetValue(productId, out var gr);
        var inMine = mine.Resolved.TryGetValue(productId, out var mr);
        if (!inMine && !inGeneral) return null;
        if (!inMine) return new SyncSalesPriceDto(clientPublicId, productPublicId, false, null, PriceSources.None, null, false, null, null, null, null, null);
        var m = Fields(mr, mine.OfferOf.TryGetValue(productId, out var mo) ? mo : null, refs, product);
        var floor = mine.FloorOf(productId);   // 2026-12-15 (requerimiento 7): con ajuste del vendedor, el renglón va siempre (lleva el mínimo)
        if (inGeneral && floor is null)
        {
            var g = Fields(gr, general.OfferOf.TryGetValue(productId, out var go) ? go : null, refs, product);   // 2026-12-30: también si solo cambia la regla de paquete
            if (m == g) return null;
        }
        return new SyncSalesPriceDto(clientPublicId, productPublicId, true, m.Price, m.Source, m.ListPublicId, m.IsPromotion, m.OfferPublicId, m.OfferName, m.OfferFrom,
            m.OfferTo, m.OfferPrice, SalesPriceFloorRules.IsAdjustable(floor, m.Price), floor, m.PackQty, m.SalePackQty > 0m, m.SalePackQty,
            m.PackPrice, m.PackPrice is not null && m.SalePackQty > 0m);
    }

    private sealed record PriceFields(decimal? Price, string Source, Guid? ListPublicId, bool IsPromotion, Guid? OfferPublicId, string? OfferName, DateOnly? OfferFrom,
        DateOnly? OfferTo, decimal? OfferPrice, decimal? SalePackQty, decimal? PackQty, decimal? PackPrice);

    private sealed record Refs(IReadOnlyDictionary<int, Guid> Lists, IReadOnlyDictionary<int, Guid> Offers);

    /// <remarks>2026-12-30: con el precio va su regla de paquete; un producto que no se vende a todos (r null) lleva la de su ficha.</remarks>
    private static PriceFields Fields(ResolvedPrice? r, (OfferView Offer, OfferItemView Item)? shown, Refs refs, Product p)
        => new(r?.Price, r?.Source ?? PriceSources.None, r?.PriceListId is int lid && refs.Lists.TryGetValue(lid, out var lp) ? lp : null, shown is not null,
            shown is { } s && refs.Offers.TryGetValue(s.Offer.OfferId, out var op) ? op : null, shown?.Offer.Name, shown?.Offer.ValidFrom, shown?.Offer.ValidTo, shown?.Item.Price,
            SaleRuleOf(r, p), SalesPackRules.CatalogPackQty(SaleRuleOf(r, p), p.DispatchPackQty, r?.Pack), r?.Pack?.Price);

    private static decimal? SaleRuleOf(ResolvedPrice? r, Product p) => r is not null ? r.SalePackQty : p.SellByPack ? p.SalePackQty : null;

    private readonly Dictionary<int, Guid> _listPublic = new();
    private readonly Dictionary<int, Guid> _offerPublic = new();

    /// <summary>El PublicId de las listas y ofertas que aparecen en esas resoluciones (se recuerdan en la petición).</summary>
    private async Task<Refs> RefsAsync(IEnumerable<SalesCatalogService.ClientPricing> pricings, CancellationToken ct)
    {
        var list = pricings.ToList();
        var listIds = list.SelectMany(p => p.Lists.Select(l => l.PriceListId)).Distinct().Where(id => !_listPublic.ContainsKey(id)).ToList();
        if (listIds.Count > 0)
            foreach (var l in await db.Set<PriceList>().AsNoTracking().Where(l => listIds.Contains(l.PriceListId)).Select(l => new { l.PriceListId, l.PublicId }).ToListAsync(ct))
                _listPublic[l.PriceListId] = l.PublicId;
        var offerIds = list.SelectMany(p => p.Offers.Select(o => o.OfferId)).Distinct().Where(id => !_offerPublic.ContainsKey(id)).ToList();
        if (offerIds.Count > 0)
            foreach (var o in await db.Set<Offer>().AsNoTracking().Where(o => offerIds.Contains(o.OfferId)).Select(o => new { o.OfferId, o.PublicId }).ToListAsync(ct))
                _offerPublic[o.OfferId] = o.PublicId;
        return new Refs(_listPublic, _offerPublic);
    }

    // ================================================================ existencias

    /// <summary>Lo disponible para vender por producto y almacén: lo mismo que GET /sales-orders/stock (SalesStockService), en una sola consulta.</summary>
    public Task<SalesStockDto> StockAsync(CancellationToken ct) => stock.GetAsync(ct);

    // ================================================================ apoyo

    private static (int Take, int? AfterId, DateTime Now) Prepare(string? cursor, int? take)
    {
        var now = DateTime.UtcNow;
        var (size, takeError) = SyncRules.ResolveTake(take);
        if (takeError is not null) throw new ValidationException("take", takeError);
        var (afterId, cursorError) = SyncRules.DecodeCursor(cursor);
        if (cursorError is not null) throw new ValidationException("cursor", cursorError);
        return (size, afterId, now);
    }

    /// <summary>Los valores ACTIVOS de un catálogo (globales o de la compañía) con su etiqueta en el idioma de la persona, en su orden.</summary>
    private async Task<List<SalesOfflineCodeLabelDto>> LabelsAsync(string domain, CancellationToken ct)
        => (await lookups.GetDomainAsync(domain, ct)).Where(l => l.IsActive && (l.TenantId is null || l.TenantId == tenant.TenantId))
            .OrderBy(l => l.SortOrder).GroupBy(l => l.InternalCode.ToUpperInvariant()).Select(g => g.First())
            .Select(l => new SalesOfflineCodeLabelDto(l.InternalCode, MultilingualText.Resolve(l.LabelJson, T.Lang) ?? l.InternalCode)).ToList();
}
