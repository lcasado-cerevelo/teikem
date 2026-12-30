using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Clients;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using R = Teikem.Domain.Sales.OfferSuggestionRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-23 — SUGERENCIAS DE OFERTAS (pedido de Luis): el sistema sugiere con reglas (<see cref="OfferSuggestionRules"/>, puras) y una persona decide. Se calcula al
/// pedirlo (sin trabajo programado): unas pocas consultas proyectadas de 12 meses y el cruce en memoria. Todo bajo el filtro de compañía (AsNoTracking) y con el día de la
/// compañía (ITenantClock).
/// <para>
/// De dónde sale cada dato: VENTAS = las órdenes de venta de Teikem solicitadas (ni borrador ni cancelada; por el día en que se solicitaron; pedido menos devuelto; los kits
/// repartidos en sus piezas) y el historial importado de QuickBooks antes de su límite (la misma regla de la frecuencia de compra, <see cref="PurchaseFrequencyRules.HistoryLimit"/>,
/// así nada se cuenta dos veces). EXISTENCIA = lo disponible para vender (la cuenta de <see cref="SalesStockService"/>), sin lo ya vencido. PRECIO = el de la lista general
/// vigente o, sin ella, el de venta del producto. COSTO = Product.PurchaseCost. PRECIO MÍNIMO = el más alto de los «Permitir ajuste del vendedor» vigentes de los clientes a
/// los que llegaría la oferta. PRODUCTO NUEVO = su alta en la bitácora (Product no guarda la fecha de creación). DEPARTAMENTO = la categoría raíz del producto.
/// </para>
/// Solo productos propios activos, sin kits, que no estén en una oferta publicada y vigente. Crear la oferta usa <see cref="OfferService"/> tal cual, en una sola
/// transacción que la deja EN BORRADOR: nunca se ve publicada.
/// </summary>
public sealed class OfferSuggestionService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, ILookupCache lookups, OfferService offers)
{
    private int TenantId => ((TenantContext)tenant).RequireTenantId();

    private sealed record ProductRow(int ProductId, Guid PublicId, string Sku, string Name, string? Brand, int? CategoryId, decimal? SalePrice, decimal? Cost);

    // ================================================================ sugerencias

    /// <summary>
    /// Las sugerencias de hoy, las de más escalón primero. type = solo las filas con ese motivo (la fila conserva los demás); q = el SKU, el nombre, la marca o la categoría
    /// contiene; brand = la marca exacta; categoryId = el departamento o la categoría CON sus subcategorías (0 = sin categoría). 400 si el tipo no existe.
    /// </summary>
    public async Task<OfferSuggestionListDto> ListAsync(string? type, string? q, string? brand, int? categoryId, CancellationToken ct)
    {
        string? wantedType = null;
        if (!string.IsNullOrWhiteSpace(type)) wantedType = OfferSuggestionTypes.Normalize(type) ?? throw new ValidationException("type", R.TypeInvalid);
        var today = clock.Today;
        var from = R.WindowStart(today);
        var settings = await SettingsRowAsync(ct);

        var all = await ProductsAsync(null, ct);
        var inOffer = (await InEffectOffersAsync(today, null, ct)).Select(x => x.ProductId).ToHashSet();
        var candidates = all.Where(p => !inOffer.Contains(p.ProductId)).ToList();
        var prices = await GeneralPricesAsync(all, today, ct);
        var created = await RecentlyCreatedAsync(today, settings.NewProductDays, ct);
        var past = await PastOffersAsync(today, from, all.Select(p => p.ProductId).ToHashSet(), ct);
        var clients = await ClientsAsync(ct);
        var computed = R.Compute(new SuggestionInput(today, settings,
            candidates.Select(p => new SuggestionProduct(p.ProductId, prices.GetValueOrDefault(p.ProductId), p.Cost, created.TryGetValue(p.ProductId, out var c) ? c : null)).ToList(),
            await SalesAsync(from, today, ct), await StockAsync(ct),
            clients.Select(c => new SuggestionClient(c.ClientId, c.ChainId, c.RouteId)).ToList(), past.Select(p => p.View).ToList()));

        var dismissed = (await db.Set<OfferSuggestionDismissal>().AsNoTracking().Where(d => d.IsActive && d.DismissedUntil >= today)
            .Select(d => new { d.ProductId, d.SuggestionType }).ToListAsync(ct)).Select(d => (d.ProductId, d.SuggestionType)).ToHashSet();
        var (kept, truncated) = R.Cap(computed.Reasons.Where(r => !dismissed.Contains((r.ProductId, r.Type))), OfferSuggestionCodes.MaxPerType);
        var merged = R.Merge(kept);

        // ---- departamento (categoría raíz) y ruta de cada producto
        var byId = all.ToDictionary(p => p.ProductId);
        var categoryRows = await db.ProductCategories.AsNoTracking().Select(c => new { c.ProductCategoryId, c.ParentId, c.Name }).ToListAsync(ct);
        var parents = categoryRows.ToDictionary(c => c.ProductCategoryId, c => c.ParentId);
        var categoryNames = categoryRows.ToDictionary(c => c.ProductCategoryId, c => c.Name);
        var chains = merged.Select(m => byId[m.ProductId].CategoryId).Where(c => c is not null).Select(c => c!.Value).Distinct()
            .ToDictionary(c => c, c => OfferFlyerRules.CategoryChain(c, parents));
        string PathOf(IEnumerable<int> chain) => string.Join(OfferSuggestionCodes.CategorySeparator, chain.Select(id => categoryNames[id]));
        IReadOnlyList<int> ChainOf(int productId) => byId[productId].CategoryId is int c && chains.TryGetValue(c, out var chain) ? chain : Array.Empty<int>();

        var term = q?.Trim();
        var wantedBrand = brand?.Trim();
        var rows = merged.Where(m =>
        {
            var p = byId[m.ProductId];
            var chain = ChainOf(m.ProductId);
            return (wantedType is null || m.Reasons.Any(r => r.Type == wantedType))
                   && (string.IsNullOrEmpty(term) || Has(p.Sku, term) || Has(p.Name, term) || Has(p.Brand, term) || Has(PathOf(chain), term))
                   && (string.IsNullOrEmpty(wantedBrand) || string.Equals(p.Brand, wantedBrand, StringComparison.OrdinalIgnoreCase))
                   && R.InCategory(chain, categoryId);
        }).ToList();

        // ---- nombres y datos de lo que sale
        var chainNames = await ClientChainQueries.ChainsByIdAsync(db, GroupIds(rows, SuggestionGroups.Chain), ct);
        var routeIds = GroupIds(rows, SuggestionGroups.Route);
        var routeNames = routeIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Set<SalesRoute>().AsNoTracking().Where(r => routeIds.Contains(r.SalesRouteId)).ToDictionaryAsync(r => r.SalesRouteId, r => r.Name, ct);
        var pastById = past.ToDictionary(p => p.View.OfferId);
        var others = await OtherOffersAsync(today, rows.Select(r => r.ProductId).ToHashSet(), ct);
        var floors = await FloorsAsync(today, null, ct);
        var clientById = clients.ToDictionary(c => c.ClientId);

        var items = rows.Select(m =>
        {
            var p = byId[m.ProductId];
            var chain = ChainOf(m.ProductId);
            var stats = computed.Stats[m.ProductId];
            var price = R.Suggest(prices.GetValueOrDefault(p.ProductId), p.Cost, MinPrice(floors, p.ProductId, m.AudienceClientIds), R.DiscountFor(m.Severity, settings), settings.MinMarginPercent);
            return new OfferSuggestionDto(p.PublicId, p.Sku, p.Name, p.Brand, chain.Count == 0 ? null : chain[0], chain.Count == 0 ? null : categoryNames[chain[0]],
                chain.Count == 0 ? null : p.CategoryId, chain.Count == 0 ? null : PathOf(chain), m.Severity, m.Reasons.Select(ReasonDto).ToList(), stats.Stock, stats.NearestExpiry,
                stats.Units30, stats.Units90, stats.LastSale, prices.GetValueOrDefault(p.ProductId), p.Cost, price.CurrentMargin, price.Price, price.DiscountPercent,
                price.SuggestedMargin, price.Floor, price.LimitedByFloor, price.Blocker, m.AudienceClientIds is not null,
                m.AudienceClientIds?.Select(c => clientById[c].PublicId).ToList() ?? new List<Guid>(), others.GetValueOrDefault(p.ProductId) ?? new List<OfferSuggestionOtherOfferDto>());
        }).ToList();
        var named = rows.Where(m => m.AudienceClientIds is not null).SelectMany(m => m.AudienceClientIds!).Distinct().Select(id => clientById[id])
            .OrderBy(c => c.Name, StringComparer.OrdinalIgnoreCase).Select(c => new OfferClientDto(c.PublicId, c.Code, c.Name)).ToList();
        var categories = chains.Values.SelectMany(c => c).Distinct()
            .Select(id => new OfferSuggestionCategoryDto(id, parents[id] is int parent && parents.ContainsKey(parent) ? parent : null, categoryNames[id], PathOf(OfferFlyerRules.CategoryChain(id, parents))))
            .OrderBy(c => c.Path, StringComparer.OrdinalIgnoreCase).ToList();
        var flops = computed.Flops.Where(f => !pastById[f.OfferId].HasKits).Select(f =>
        {
            var o = pastById[f.OfferId];
            return new OfferSuggestionFlopDto(o.PublicId, o.View.Name, o.View.From, o.View.To, f.Units, f.PreviousUnits);
        }).OrderByDescending(f => f.ValidTo).ToList();
        return new OfferSuggestionListDto(today, from, items, named, categories, flops, all.Count(p => inOffer.Contains(p.ProductId)),
            dismissed.Select(d => d.ProductId).Distinct().Count(), truncated, OfferSuggestionCodes.MaxPerType);

        OfferSuggestionReasonDto ReasonDto(SuggestionReason r)
        {
            var partner = r.PartnerProductId is int pp ? byId[pp] : null;
            var group = r.GroupId is not int g ? null : r.GroupKind == SuggestionGroups.Chain ? chainNames.GetValueOrDefault(g)?.Name : routeNames.GetValueOrDefault(g);
            var offer = r.OfferId is int o ? pastById[o] : null;
            return new OfferSuggestionReasonDto(r.Type, r.Severity, r.Quantity, r.Date, r.DateTo, r.Days, r.Months, r.Units, r.PreviousUnits, r.Percent, r.Clients, r.Orders,
                r.TotalOrders, partner?.PublicId, partner?.Sku, partner?.Name, r.GroupKind, group, offer?.PublicId, offer?.View.Name);
        }
    }

    private static bool Has(string? text, string term) => text is not null && text.Contains(term, StringComparison.OrdinalIgnoreCase);

    private static List<int> GroupIds(IEnumerable<MergedSuggestion> rows, string kind)
        => rows.SelectMany(r => r.Reasons).Where(r => r.GroupKind == kind && r.GroupId is not null).Select(r => r.GroupId!.Value).Distinct().ToList();

    // ================================================================ criterios

    public async Task<OfferSuggestionSettingsDto> GetSettingsAsync(CancellationToken ct) => await SettingsDtoAsync(await SettingsRowAsync(ct), ct);

    /// <summary>Cambia los criterios (lo que no viene no cambia). 400 por campo si alguno se sale de sus límites o si los descuentos no van de menor a mayor.</summary>
    public async Task<OfferSuggestionSettingsDto> UpdateSettingsAsync(OfferSuggestionSettingsRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", R.BodyRequired);
        var row = await db.Set<OfferSuggestionSetting>().AsTracking().FirstOrDefaultAsync(ct);
        var isNew = row is null;
        row ??= new OfferSuggestionSetting { TenantId = TenantId };
        foreach (var c in OfferSuggestionCriteria.All)
            if (Requested(req, c.Key) is int v) c.Set(row, v);
        var errors = R.Validate(row);
        if (errors.Count > 0)
        {
            db.ChangeTracker.Clear();
            throw new ValidationException(errors.ToDictionary(e => e.Key, e => new[] { e.Value }));
        }
        if (isNew) db.Set<OfferSuggestionSetting>().Add(row);
        row.UpdatedAtUtc = DateTime.UtcNow;
        row.UpdatedBy = tenant.UserId;
        await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct);
        return await SettingsDtoAsync(row, ct);
    }

    private static int? Requested(OfferSuggestionSettingsRequest q, string key) => key switch
    {
        "expiringDays" => q.ExpiringDays, "noMovementDays" => q.NoMovementDays, "overstockMonths" => q.OverstockMonths, "salesDropPercent" => q.SalesDropPercent,
        "minVolumeUnits" => q.MinVolumeUnits, "highMarginPercent" => q.HighMarginPercent, "slowMonthlyUnits" => q.SlowMonthlyUnits, "newProductDays" => q.NewProductDays,
        "newProductMaxClients" => q.NewProductMaxClients, "lapsedPercent" => q.LapsedPercent, "inactiveClientDays" => q.InactiveClientDays, "pairMinOrders" => q.PairMinOrders,
        "pairConfidencePercent" => q.PairConfidencePercent, "penetrationPercent" => q.PenetrationPercent, "seasonWeeks" => q.SeasonWeeks, "seasonLiftPercent" => q.SeasonLiftPercent,
        "repeatLiftPercent" => q.RepeatLiftPercent, "discountLow" => q.DiscountLow, "discountMedium" => q.DiscountMedium, "discountHigh" => q.DiscountHigh,
        "minMarginPercent" => q.MinMarginPercent, "dismissDays" => q.DismissDays, "offerDays" => q.OfferDays,
        _ => throw new ArgumentOutOfRangeException(nameof(key), key, "Criterio sin campo en el contrato."),
    };

    private async Task<OfferSuggestionSetting> SettingsRowAsync(CancellationToken ct)
        => await db.Set<OfferSuggestionSetting>().AsNoTracking().FirstOrDefaultAsync(ct) ?? new OfferSuggestionSetting();

    private async Task<OfferSuggestionSettingsDto> SettingsDtoAsync(OfferSuggestionSetting s, CancellationToken ct)
    {
        var saved = s.TenantId > 0;
        var by = saved ? (await UserNamesAsync(new[] { s.UpdatedBy }, ct)).Values.FirstOrDefault() : null;
        var defaults = new OfferSuggestionSetting();
        return new OfferSuggestionSettingsDto(s.ExpiringDays, s.NoMovementDays, s.OverstockMonths, s.SalesDropPercent, s.MinVolumeUnits, s.HighMarginPercent, s.SlowMonthlyUnits,
            s.NewProductDays, s.NewProductMaxClients, s.LapsedPercent, s.InactiveClientDays, s.PairMinOrders, s.PairConfidencePercent, s.PenetrationPercent, s.SeasonWeeks,
            s.SeasonLiftPercent, s.RepeatLiftPercent, s.DiscountLow, s.DiscountMedium, s.DiscountHigh, s.MinMarginPercent, s.DismissDays, s.OfferDays,
            saved ? s.UpdatedAtUtc : null, by, OfferSuggestionCriteria.All.Select(c => new OfferSuggestionCriterionDto(c.Key, c.Min, c.Max, c.Get(defaults))).ToList());
    }

    // ================================================================ descartar y restaurar

    /// <summary>
    /// Descarta (pospone) sugerencias hasta hoy + días. Un producto descartado por un tipo sigue saliendo si más adelante cae en otro. Descartar otra vez cambia la fecha y
    /// el motivo. 400 sin productos, tipo desconocido, días fuera de 1 a 365 o motivo largo; 404 producto que no es de la compañía.
    /// </summary>
    public async Task<IReadOnlyList<OfferSuggestionDismissedDto>> DismissAsync(OfferSuggestionDismissRequest? req, CancellationToken ct)
    {
        var items = req?.Items;
        if (req is null || items is null || items.Count == 0) throw new ValidationException("items", R.ItemsRequired);
        if (items.Count > OfferSuggestionCodes.MaxSelection) throw new ValidationException("items", R.TooManyItems);
        var reason = string.IsNullOrWhiteSpace(req.Reason) ? null : req.Reason.Trim();
        if (reason?.Length > OfferSuggestionCodes.MaxReasonLength) throw new ValidationException("reason", R.ReasonTooLong);
        var days = req.Days ?? (await SettingsRowAsync(ct)).DismissDays;
        if (days < 1 || days > OfferSuggestionCodes.MaxDismissDays) throw new ValidationException("days", R.DismissDaysRange);

        var wanted = new HashSet<(Guid Product, string Type)>();
        for (var i = 0; i < items.Count; i++)
        {
            if (items[i].ProductPublicId is not Guid pid) throw new ValidationException($"items[{i}].productPublicId", OfferRules.ItemProductRequired);
            var types = items[i].Types is { Count: > 0 } given ? given : OfferSuggestionTypes.All;
            foreach (var t in types) wanted.Add((pid, OfferSuggestionTypes.Normalize(t) ?? throw new ValidationException($"items[{i}].types", R.TypeInvalid)));
        }
        var publicIds = wanted.Select(w => w.Product).Distinct().ToList();
        var products = await db.Products.AsNoTracking().Where(p => publicIds.Contains(p.PublicId) && p.ClientId == null).ToDictionaryAsync(p => p.PublicId, p => p.ProductId, ct);
        if (products.Count != publicIds.Count) throw new NotFoundException("Producto");
        var until = clock.Today.AddDays(days);
        await db.RunInTransactionAsync(async ct2 =>
        {
            var ids = products.Values.ToList();
            var existing = (await db.Set<OfferSuggestionDismissal>().AsTracking().Where(d => d.IsActive && ids.Contains(d.ProductId)).ToListAsync(ct2))
                .ToDictionary(d => (d.ProductId, d.SuggestionType));
            var now = DateTime.UtcNow;   // el mismo instante para todo lo que se descarta junto (la lista lo agrupa por él)
            foreach (var (product, type) in wanted)
            {
                var id = products[product];
                if (!existing.TryGetValue((id, type), out var row))
                {
                    row = new OfferSuggestionDismissal { TenantId = TenantId, ProductId = id, SuggestionType = type, IsActive = true };
                    db.Set<OfferSuggestionDismissal>().Add(row);
                }
                (row.Reason, row.DismissedUntil, row.DismissedAtUtc, row.DismissedBy) = (reason, until, now, tenant.UserId);
            }
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
        }, ct);
        return await DismissedAsync(ct);
    }

    /// <summary>Lo descartado que todavía no vence, lo más reciente primero (los tipos descartados juntos de un producto van en un renglón).</summary>
    public async Task<IReadOnlyList<OfferSuggestionDismissedDto>> DismissedAsync(CancellationToken ct)
    {
        var today = clock.Today;
        var rows = await (from d in db.Set<OfferSuggestionDismissal>().AsNoTracking()
                          join p in db.Products.AsNoTracking() on d.ProductId equals p.ProductId
                          where d.IsActive && d.DismissedUntil >= today
                          select new { Row = d, p.PublicId, p.Sku, p.Name }).ToListAsync(ct);
        var users = await UserNamesAsync(rows.Select(r => r.Row.DismissedBy), ct);
        return rows.GroupBy(r => (r.Row.ProductId, r.Row.DismissedAtUtc)).Select(g =>
        {
            var f = g.First();
            return new OfferSuggestionDismissedDto(g.Select(x => x.Row.OfferSuggestionDismissalId).OrderBy(x => x).ToList(), f.PublicId, f.Sku, f.Name,
                OfferSuggestionTypes.All.Where(t => g.Any(x => x.Row.SuggestionType == t)).ToList(), f.Row.Reason, f.Row.DismissedUntil, f.Row.DismissedAtUtc,
                f.Row.DismissedBy is int u ? users.GetValueOrDefault(u) : null);
        }).OrderByDescending(d => d.DismissedAtUtc).ThenBy(d => d.Sku, StringComparer.OrdinalIgnoreCase).ToList();
    }

    /// <summary>Restaura lo descartado: vuelve a salir si el producto sigue cumpliendo el criterio. 400 sin ids; 404 si alguno no está descartado.</summary>
    public async Task<IReadOnlyList<OfferSuggestionDismissedDto>> RestoreAsync(OfferSuggestionRestoreRequest? req, CancellationToken ct)
    {
        var ids = req?.Ids?.Distinct().ToList();
        if (ids is null || ids.Count == 0) throw new ValidationException("ids", R.RestoreRequired);
        await db.RunInTransactionAsync(async ct2 =>
        {
            var rows = await db.Set<OfferSuggestionDismissal>().AsTracking().Where(d => ids.Contains(d.OfferSuggestionDismissalId) && d.IsActive).ToListAsync(ct2);
            if (rows.Count != ids.Count) throw new NotFoundException("Sugerencia descartada", feminine: true);
            foreach (var r in rows) (r.IsActive, r.RestoredAtUtc, r.RestoredBy) = (false, DateTime.UtcNow, tenant.UserId);
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
        }, ct);
        return await DismissedAsync(ct);
    }

    // ================================================================ crear la oferta en borrador

    /// <summary>
    /// Crea una oferta EN BORRADOR con los productos escogidos (OfferService: sus validaciones y avisos), con el público pedido y la nota de dónde salió. Todo o nada en una
    /// transacción: la oferta nunca queda publicada ni a medias. 400 sin productos, precio fuera del piso y el precio de hoy, INCLUDE sin clientes; 404 producto o cliente
    /// ajeno; 422 producto inactivo, de un cliente, kit, sin precio, sin costo, sin espacio para descontar o ya en una oferta vigente.
    /// </summary>
    public async Task<OfferDto> CreateOfferAsync(OfferSuggestionCreateOfferRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", R.BodyRequired);
        var items = req.Items;
        if (items is null || items.Count == 0) throw new ValidationException("items", R.ItemsRequired);
        if (items.Count > OfferSuggestionCodes.MaxSelection) throw new ValidationException("items", R.TooManyItems);
        var (mode, modeError) = OfferAudienceModes.Normalize(req.AudienceMode);
        if (modeError is not null) throw new ValidationException("audienceMode", modeError);
        mode ??= OfferAudienceModes.All;
        var clientIds = req.ClientPublicIds?.Distinct().ToList() ?? new List<Guid>();
        if (mode != OfferAudienceModes.All && clientIds.Count == 0) throw new ValidationException("clientPublicIds", OfferRules.ClientsRequired);
        if (mode == OfferAudienceModes.All) clientIds.Clear();
        await EnsurePricesAsync(items, mode == OfferAudienceModes.Include ? clientIds : null, ct);

        var notes = string.IsNullOrWhiteSpace(req.Notes) ? R.DefaultNotes : req.Notes;
        return await db.RunInTransactionAsync(async ct2 =>
        {
            // OfferService crea las ofertas publicadas (lote 234): dentro de la misma transacción vuelve a borrador antes de que nadie la vea
            var created = await offers.CreateAsync(new OfferRequest(req.Name, req.ValidFrom, req.ValidTo, Notes: notes, AudienceMode: mode), ct2);
            await offers.UnpublishAsync(created.PublicId, ct2);
            var offer = await offers.UpsertItemsAsync(created.PublicId, new OfferItemsRequest(items.Select(i => new OfferItemRequest(i.ProductPublicId, i.Price)).ToList()), ct2);
            return clientIds.Count == 0 ? offer : await offers.AddClientsAsync(created.PublicId, new OfferClientsRequest(clientIds), ct2);
        }, ct);
    }

    /// <summary>Los precios escogidos contra lo de hoy: cada producto con precio, costo y espacio, y su precio entre el piso y el de hoy.</summary>
    private async Task EnsurePricesAsync(IReadOnlyList<OfferSuggestionOfferItem> items, IReadOnlyCollection<Guid>? clientPublicIds, CancellationToken ct)
    {
        for (var i = 0; i < items.Count; i++)
        {
            if (items[i].ProductPublicId is null) throw new ValidationException($"items[{i}].productPublicId", OfferRules.ItemProductRequired);
            if (items[i].Price is null) throw new ValidationException($"items[{i}].price", OfferRules.ItemPriceRequired);
        }
        var today = clock.Today;
        var settings = await SettingsRowAsync(ct);
        var publicIds = items.Select(i => i.ProductPublicId!.Value).Distinct().ToList();
        var kitType = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        var state = await db.Products.AsNoTracking().Where(p => publicIds.Contains(p.PublicId))
            .Select(p => new { p.PublicId, p.Sku, p.IsActive, p.ClientId, IsKit = p.IsOfferKit || (kitType != null && p.ProductTypeLookupId == kitType) }).ToListAsync(ct);
        if (state.Count != publicIds.Count) throw new NotFoundException("Producto");
        foreach (var p in state)
        {
            if (p.ClientId is not null) throw new StatusRuleException(OfferRules.ItemProductNotOwn);
            if (!p.IsActive) throw new StatusRuleException(OfferRules.ItemProductInactive(p.Sku));
            if (p.IsKit) throw new StatusRuleException(R.ItemIsKit);
        }
        var products = (await ProductsAsync(publicIds, ct)).ToDictionary(p => p.PublicId);
        var ids = products.Values.Select(p => p.ProductId).ToList();
        var taken = await InEffectOffersAsync(today, ids, ct);
        foreach (var p in products.Values)
            if (taken.FirstOrDefault(t => t.ProductId == p.ProductId) is { } t) throw new StatusRuleException(R.AlreadyInOffer(p.Sku, t.OfferName));
        var prices = await GeneralPricesAsync(products.Values.ToList(), today, ct);
        List<int>? audience = null;
        if (clientPublicIds is not null) audience = await db.Clients.AsNoTracking().Where(c => clientPublicIds.Contains(c.PublicId)).Select(c => c.ClientId).ToListAsync(ct);
        var floors = await FloorsAsync(today, ids, ct);
        for (var i = 0; i < items.Count; i++)
        {
            var p = products[items[i].ProductPublicId!.Value];
            var now = prices.GetValueOrDefault(p.ProductId);
            var check = R.Suggest(now, p.Cost, MinPrice(floors, p.ProductId, audience), settings.DiscountLow, settings.MinMarginPercent);
            if (check.Blocker == OfferSuggestionBlockers.NoPrice) throw new StatusRuleException(R.ItemWithoutPrice(p.Sku));
            if (check.Blocker == OfferSuggestionBlockers.NoCost) throw new StatusRuleException(R.ItemWithoutCost(p.Sku));
            if (check.Blocker == OfferSuggestionBlockers.NoRoom) throw new StatusRuleException(R.ItemNoRoom(p.Sku));
            var problem = R.PriceProblem(p.Sku, items[i].Price!.Value, now!.Value, check.Floor!.Value);
            if (problem is not null) throw new ValidationException($"items[{i}].price", problem);
        }
    }

    // ================================================================ lecturas

    /// <summary>Los productos que se pueden sugerir: propios, activos y que no son kits (null = todos).</summary>
    private async Task<List<ProductRow>> ProductsAsync(IReadOnlyCollection<Guid>? publicIds, CancellationToken ct)
    {
        var kitType = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        var query = db.Products.AsNoTracking().Where(p => p.ClientId == null && p.IsActive && !p.IsOfferKit && (kitType == null || p.ProductTypeLookupId == null || p.ProductTypeLookupId != kitType));
        if (publicIds is not null) query = query.Where(p => publicIds.Contains(p.PublicId));
        return (await query.Select(p => new { p.ProductId, p.PublicId, p.Sku, p.Name, p.Brand, p.ProductCategoryId, p.SalePrice, p.PurchaseCost }).ToListAsync(ct))
            .Select(p => new ProductRow(p.ProductId, p.PublicId, p.Sku, p.Name, string.IsNullOrWhiteSpace(p.Brand) ? null : p.Brand.Trim(), p.ProductCategoryId, p.SalePrice,
                p.PurchaseCost is > 0m ? p.PurchaseCost : null)).ToList();
    }

    /// <summary>El precio de hoy de cada producto: el de la lista general vigente o, sin ella, el de venta (PriceListRules.Resolve sin cliente).</summary>
    private async Task<Dictionary<int, decimal?>> GeneralPricesAsync(IReadOnlyList<ProductRow> products, DateOnly today, CancellationToken ct)
    {
        var lists = await PriceListQueries.InEffectAsync(db, null, today, null, ct);
        // cada producto se resuelve contra listas de un solo renglón: sin recorrer la lista entera por cada uno
        var byProduct = lists.SelectMany(l => l.Items.Select(i => (i.ProductId, View: l with { Items = new[] { i } }))).ToLookup(x => x.ProductId, x => x.View);
        return products.ToDictionary(p => p.ProductId, p => PriceListRules.Resolve(p.ProductId, null, today, byProduct[p.ProductId], p.SalePrice).Price);
    }

    /// <summary>Los precios mínimos vigentes («Permitir ajuste del vendedor») por producto y cliente (la regla de PriceListQueries.FloorsAsync, para todos los clientes).</summary>
    private async Task<ILookup<int, (int ClientId, decimal MinPrice)>> FloorsAsync(DateOnly today, IReadOnlyCollection<int>? productIds, CancellationToken ct)
    {
        var query = from l in db.Set<PriceList>().AsNoTracking()
                    join i in db.Set<PriceListItem>().AsNoTracking() on l.PriceListId equals i.PriceListId
                    where l.SpecialClientId != null && l.IsActive && l.IsPublished && l.ValidFrom <= today && (l.ValidTo == null || l.ValidTo >= today)
                          && i.IsActive && i.AllowSellerAdjust && i.MinPrice != null
                    select new { i.ProductId, ClientId = l.SpecialClientId!.Value, MinPrice = i.MinPrice!.Value };
        if (productIds is not null) query = query.Where(x => productIds.Contains(x.ProductId));
        return (await query.ToListAsync(ct)).ToLookup(x => x.ProductId, x => (x.ClientId, x.MinPrice));
    }

    /// <summary>El mínimo más alto de los clientes a los que llega la oferta (audience null = todos); null = ninguno lo tiene.</summary>
    private static decimal? MinPrice(ILookup<int, (int ClientId, decimal MinPrice)> floors, int productId, IReadOnlyCollection<int>? audience)
    {
        decimal? max = null;
        foreach (var (client, min) in floors[productId])
            if ((audience is null || audience.Contains(client)) && (max is null || min > max)) max = min;
        return max;
    }

    /// <summary>
    /// Lo vendido de [desde, hoy]: órdenes de venta solicitadas y el historial importado antes de su límite. Las adiciones llevan el documento de su orden original.
    /// </summary>
    private async Task<List<SuggestionSale>> SalesAsync(DateOnly from, DateOnly today, CancellationToken ct)
    {
        var (fromUtc, toUtc) = (clock.StartOfDayUtc(from), clock.StartOfDayUtc(today.AddDays(1)));
        var excluded = await db.StatusCodes.AsNoTracking()
            .Where(x => x.Entity == SalesCodes.StatusDomain && (x.InternalCode == SalesOrderStatuses.Draft || x.InternalCode == SalesOrderStatuses.Cancelled))
            .Select(x => x.StatusCodeId).ToListAsync(ct);
        var counted = db.SalesOrders.AsNoTracking().Where(o => !excluded.Contains(o.StatusCodeId));
        var inWindow = counted.Where(o => (o.RequestedAtUtc ?? o.CreatedAtUtc) >= fromUtc && (o.RequestedAtUtc ?? o.CreatedAtUtc) < toUtc);

        var lines = await (from o in inWindow
                           join l in db.SalesOrderLines.AsNoTracking() on o.SalesOrderId equals l.SalesOrderId
                           select new { l.SalesOrderLineId, o.SalesOrderId, o.ParentSalesOrderId, o.ClientId, At = o.RequestedAtUtc ?? o.CreatedAtUtc, l.ProductId, l.QtyOrdered, l.QtyReturned, l.UnitPrice, l.PackQty, l.PackPrice })
            .ToListAsync(ct);
        var parts = (await (from o in inWindow
                            join l in db.SalesOrderLines.AsNoTracking() on o.SalesOrderId equals l.SalesOrderId
                            join c in db.Set<SalesOrderLineComponent>().AsNoTracking() on l.SalesOrderLineId equals c.SalesOrderLineId
                            join p in db.Products.AsNoTracking() on c.ComponentProductId equals p.ProductId
                            select new { c.SalesOrderLineId, c.ComponentProductId, c.Quantity, p.SalePrice }).ToListAsync(ct))
            .ToLookup(c => c.SalesOrderLineId, c => new SalesKitPart(c.ComponentProductId, c.Quantity, c.SalePrice));
        var sales = new List<SuggestionSale>(lines.Count);
        foreach (var l in lines)
        {
            var qty = l.QtyOrdered - l.QtyReturned;
            if (qty <= 0m) continue;   // por confirmar o devuelta entera: no es una venta
            var day = clock.DayOf(l.At);
            long document = l.ParentSalesOrderId ?? l.SalesOrderId;
            var amount = Math.Round(PackPriceRules.Net(qty, l.UnitPrice, PackPrice.Of(l.PackQty, l.PackPrice)), 2, MidpointRounding.AwayFromZero);   // 2026-12-30: con su precio por paquete
            var kit = parts[l.SalesOrderLineId].ToList();
            if (kit.Count == 0) sales.Add(new SuggestionSale(day, l.ClientId, l.ProductId, document, qty, amount));
            else sales.AddRange(SalesAnalysisRules.SplitKit(qty, amount, kit).Select(s => new SuggestionSale(day, l.ClientId, s.ProductId, document, s.Quantity, s.Amount)));
        }

        // historial de QuickBooks: antes de la fecha de corte y, por cliente, antes de su primer pedido en Teikem
        var cutoff = await db.Set<SalesAnalysisSetting>().AsNoTracking().Select(s => s.CutoffDate).FirstOrDefaultAsync(ct);
        var history = db.Set<SalesHistoryLine>().AsNoTracking()
            .Where(l => l.TxnDate >= from && l.TxnDate <= today && l.ProductId != null && l.LineClass == SalesAnalysisCodes.ClassProduct);
        if (cutoff is DateOnly cut) history = history.Where(l => l.TxnDate < cut);
        var hist = await history.Select(l => new { l.TxnDate, l.DocNumber, l.ClientId, l.ClientNameRaw, ProductId = l.ProductId!.Value, l.TxnType, l.Quantity, l.Amount }).ToListAsync(ct);
        if (hist.Count == 0) return sales;
        var first = (await counted.Where(o => o.ParentSalesOrderId == null).GroupBy(o => o.ClientId).Select(g => new { ClientId = g.Key, At = g.Min(o => o.RequestedAtUtc ?? o.CreatedAtUtc) })
            .ToListAsync(ct)).ToDictionary(x => x.ClientId, x => clock.DayOf(x.At));
        var documents = new Dictionary<(DateOnly, string?, int?, string), long>();   // claves negativas: nunca chocan con una orden de Teikem
        foreach (var h in hist)
        {
            DateOnly? firstDay = h.ClientId is int c && first.TryGetValue(c, out var f) ? f : null;
            if (!PurchaseFrequencyRules.HistoryCounts(h.TxnDate, PurchaseFrequencyRules.HistoryLimit(cutoff, firstDay))) continue;
            var key = (h.TxnDate, h.DocNumber, h.ClientId, h.ClientId is null ? h.ClientNameRaw : string.Empty);
            if (!documents.TryGetValue(key, out var document)) documents[key] = document = -(documents.Count + 1L);
            var credit = h.TxnType.Contains("Credit", StringComparison.OrdinalIgnoreCase);
            sales.Add(new SuggestionSale(h.TxnDate, h.ClientId, h.ProductId, document, credit ? -Math.Abs(h.Quantity) : h.Quantity, h.Amount));
        }
        return sales;
    }

    /// <summary>Lo disponible para vender por producto y vencimiento (la misma cuenta de SalesStockService: en mano − reservado, en posiciones y zonas de las que se vende).</summary>
    private async Task<List<SuggestionStock>> StockAsync(CancellationToken ct)
    {
        var blocked = new List<int?>();
        foreach (var code in new[] { ZoneTypes.Quarantine, ZoneTypes.CrossDock, ZoneTypes.Rental })
            if (await lookups.TryGetIdAsync(LookupDomains.ZoneType, code, ct) is int id) blocked.Add(id);
        var rows = await (from b in db.StockBalances.AsNoTracking()
                          join w in db.Warehouses.AsNoTracking() on b.WarehouseId equals w.WarehouseId
                          join bin in db.WarehouseBins.AsNoTracking() on b.WarehouseBinId equals (int?)bin.WarehouseBinId
                          join z in db.WarehouseZones.AsNoTracking() on bin.WarehouseZoneId equals z.WarehouseZoneId
                          join p in db.Products.AsNoTracking() on b.ProductId equals p.ProductId
                          join lot in db.InventoryLots.AsNoTracking() on b.LotId equals (int?)lot.LotId into lots
                          from lot in lots.DefaultIfEmpty()
                          where w.IsActive && b.QtyOnHand > b.QtyReserved && bin.IsActive && z.IsActive && p.IsActive && p.ClientId == null && !blocked.Contains(z.ZoneTypeLookupId)
                          select new { b.ProductId, Expiry = lot != null ? lot.ExpiryDate : null, Qty = b.QtyOnHand - b.QtyReserved } into x
                          group x by new { x.ProductId, x.Expiry } into g
                          select new { g.Key.ProductId, g.Key.Expiry, Qty = g.Sum(x => x.Qty) }).ToListAsync(ct);
        return rows.Select(r => new SuggestionStock(r.ProductId, r.Qty, r.Expiry)).ToList();
    }

    /// <summary>Producto → día en que se creó, de los creados en los últimos <paramref name="days"/> días (el alta en la bitácora; los lotes comparten el tipo PRODUCT y no traen Sku).</summary>
    private async Task<Dictionary<int, DateOnly>> RecentlyCreatedAsync(DateOnly today, int days, CancellationToken ct)
    {
        var entity = await lookups.TryGetIdAsync(LookupDomains.EntityType, EntityTypes.Product, ct);
        var action = await lookups.TryGetIdAsync(LookupDomains.AuditAction, AuditActions.Create, ct);
        if (entity is null || action is null) return new Dictionary<int, DateOnly>();
        var since = clock.StartOfDayUtc(today.AddDays(-days));
        var rows = await db.AuditLogs.AsNoTracking()
            .Where(a => a.EntityTypeLookupId == entity && a.ActionLookupId == action && a.CreatedAtUtc >= since && a.ChangesJson != null && a.ChangesJson.Contains("\"Sku\":"))
            .Select(a => new { a.EntityId, a.CreatedAtUtc }).ToListAsync(ct);
        var created = rows.GroupBy(r => r.EntityId).ToDictionary(g => g.Key, g => clock.DayOf(g.Min(x => x.CreatedAtUtc)));
        if (created.Count == 0) return created;
        // «desde cuándo existe» = la fecha más vieja entre el alta y la primera venta: un producto migrado ya se vendía antes de crearse aquí, aunque esa venta
        // quede fuera de la ventana de 12 meses (historial importado completo, sin límite de fecha) — Luis, 2026-12-23
        var ids = created.Keys.Select(id => (int)id).ToList();
        var sold = await db.Set<SalesHistoryLine>().AsNoTracking()
            .Where(l => l.ProductId != null && ids.Contains(l.ProductId.Value) && l.LineClass == SalesAnalysisCodes.ClassProduct && l.Quantity > 0m)
            .GroupBy(l => l.ProductId!.Value).Select(g => new { ProductId = g.Key, First = g.Min(l => l.TxnDate) }).ToListAsync(ct);
        foreach (var s in sold)
            if (s.First < created[s.ProductId]) created[s.ProductId] = s.First;
        return created;
    }

    private sealed record ClientRow(int ClientId, Guid PublicId, string Code, string Name, int? ChainId, int? RouteId);

    /// <summary>Los clientes activos con su cadena ACTIVA y su ruta efectiva (la propia o la de su representante).</summary>
    private async Task<List<ClientRow>> ClientsAsync(CancellationToken ct)
    {
        var rows = await db.Clients.AsNoTracking().Where(c => c.IsActive)
            .Select(c => new
            {
                c.ClientId, c.PublicId, c.Code, c.Name, c.SalesRouteId, c.SalesRepId,
                ChainId = db.Set<ClientChain>().Any(ch => ch.ClientChainId == c.ChainId && ch.IsActive) ? c.ChainId : null,
            }).ToListAsync(ct);
        var repRoutes = await db.Set<SalesRep>().AsNoTracking().ToDictionaryAsync(r => r.SalesRepId, r => r.SalesRouteId, ct);
        return rows.Select(c => new ClientRow(c.ClientId, c.PublicId, c.Code, c.Name, c.ChainId, c.SalesRouteId ?? (c.SalesRepId is int rep ? repRoutes.GetValueOrDefault(rep) : null))).ToList();
    }

    private sealed record TakenProduct(int ProductId, string OfferName);

    /// <summary>Los productos que están en una oferta publicada y vigente hoy.</summary>
    private async Task<List<TakenProduct>> InEffectOffersAsync(DateOnly today, IReadOnlyCollection<int>? productIds, CancellationToken ct)
    {
        var query = from o in db.Set<Offer>().AsNoTracking()
                    join i in db.Set<OfferItem>().AsNoTracking() on o.OfferId equals i.OfferId
                    where o.IsActive && o.IsPublished && o.ValidFrom <= today && (o.ValidTo == null || o.ValidTo >= today) && i.IsActive
                    select new { i.ProductId, o.Name };
        if (productIds is not null) query = query.Where(x => productIds.Contains(x.ProductId));
        return (await query.ToListAsync(ct)).Select(x => new TakenProduct(x.ProductId, x.Name)).ToList();
    }

    /// <summary>Las ofertas que todavía no valen (borradores sin vencer y publicadas que empiezan después) por producto: se avisan en la fila.</summary>
    private async Task<Dictionary<int, List<OfferSuggestionOtherOfferDto>>> OtherOffersAsync(DateOnly today, IReadOnlySet<int> productIds, CancellationToken ct)
    {
        var rows = await (from o in db.Set<Offer>().AsNoTracking()
                          join i in db.Set<OfferItem>().AsNoTracking() on o.OfferId equals i.OfferId
                          where o.IsActive && i.IsActive && (o.ValidTo == null || o.ValidTo >= today) && (!o.IsPublished || o.ValidFrom > today)
                          orderby o.OfferId descending
                          select new { i.ProductId, o.PublicId, o.Name, o.IsPublished, o.ValidFrom, o.ValidTo }).ToListAsync(ct);
        return rows.Where(r => productIds.Contains(r.ProductId)).GroupBy(r => r.ProductId)
            .ToDictionary(g => g.Key, g => g.Select(r => new OfferSuggestionOtherOfferDto(r.PublicId, r.Name, PriceListRules.StateOf(r.IsPublished, r.ValidFrom, r.ValidTo, today))).ToList());
    }

    private sealed record PastOfferRow(SuggestionPastOffer View, Guid PublicId, bool HasKits);

    /// <summary>
    /// Las ofertas publicadas que vencieron dentro de la ventana, con sus productos (los kits no: su venta cuenta en las piezas). HasKits = también llevaba algo que no se
    /// midió (kits, productos inactivos): no se dice que «no movió nada».
    /// </summary>
    private async Task<List<PastOfferRow>> PastOffersAsync(DateOnly today, DateOnly from, IReadOnlySet<int> productIds, CancellationToken ct)
    {
        var rows = await (from o in db.Set<Offer>().AsNoTracking()
                          join i in db.Set<OfferItem>().AsNoTracking() on o.OfferId equals i.OfferId
                          where o.IsActive && o.IsPublished && o.ValidTo != null && o.ValidTo < today && o.ValidFrom >= @from && i.IsActive
                          select new { o.OfferId, o.PublicId, o.Name, o.ValidFrom, ValidTo = o.ValidTo!.Value, i.ProductId }).ToListAsync(ct);
        return rows.GroupBy(r => r.OfferId).Select(g =>
        {
            var f = g.First();
            var products = g.Select(r => r.ProductId).Distinct().ToList();
            var known = products.Where(productIds.Contains).ToList();
            return new PastOfferRow(new SuggestionPastOffer(f.OfferId, f.Name, f.ValidFrom, f.ValidTo, known), f.PublicId, known.Count < products.Count);
        }).Where(o => o.View.ProductIds.Count > 0).ToList();
    }

    private async Task<Dictionary<int, string>> UserNamesAsync(IEnumerable<int?> ids, CancellationToken ct)
    {
        var list = ids.Where(i => i is not null).Select(i => i!.Value).Distinct().ToList();
        return list.Count == 0 ? new Dictionary<int, string>()
            : await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName ?? u.Email ?? string.Empty, ct);
    }
}
