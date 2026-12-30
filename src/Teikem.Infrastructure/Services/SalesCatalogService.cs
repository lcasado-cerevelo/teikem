using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Files;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Clients;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Wms;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 221 (P1 del pedido de vendedores) — las ofertas (kits en promoción con foto y vigencia) y el catálogo del pedido por marca. Lote 229: el catálogo lee las
/// ofertas nuevas (entidad Offer, ver OfferService); los métodos de «promo» de abajo son OBSOLETOS (siguen funcionando para el frontend viejo, ya no afectan ventas).
/// - Oferta = un kit marcado «es promoción», con vigencia opcional (desde / hasta) y foto. Solo un kit puede serlo. Fuera de vigencia no se vende; las órdenes ya
///   hechas no cambian.
/// - Catálogo: los productos propios, activos y vendibles (sin serie) agrupados por Product.Brand (los sin marca al final), con sus ofertas vigentes arriba y la
///   lista completa de la marca debajo, cada uno con el precio ya resuelto para el cliente (Lote 247: el más bajo entre la lista del cliente, la de su cadena, la
///   oferta y la lista general; si no, el precio de venta del producto).
/// </summary>
/// <remarks>
/// Lote 260: con el cliente, el catálogo trae también las formas de pago que se pueden escoger sin sales.payment.loosen (AllowedPaymentOptions), todas (PaymentOptions,
/// con IsLooser) y si quien pregunta puede aflojar (CanLoosenPayment).
/// </remarks>
public sealed class SalesCatalogService(TeikemDbContext db, ITenantClock clock, ILookupCache lookups, StoredFileService files, ITenantContext tenant, PermissionService permissions)
{
    // ---------------------------------------------------------------- ofertas

    /// <summary>Los kits marcados como oferta (también los fuera de vigencia, con InEffect=false), por SKU. Con includeInactive, también los productos dados de baja.</summary>
    public async Task<IReadOnlyList<ProductPromoDto>> ListOffersAsync(bool includeInactive, CancellationToken ct)
    {
        var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        if (kitTypeId is null) return Array.Empty<ProductPromoDto>();
        var query = db.Set<Product>().AsNoTracking().Where(p => p.IsPromotion && p.ProductTypeLookupId == kitTypeId && p.ClientId == null);
        if (!includeInactive) query = query.Where(p => p.IsActive);
        var rows = await query.OrderBy(p => p.Sku).ToListAsync(ct);
        var images = await FilePublicIdsAsync(rows.Where(p => p.PromoImageFileId is not null).Select(p => p.PromoImageFileId!.Value), ct);
        return rows.Select(p => ToPromoDto(p, true, images)).ToList();
    }

    public async Task<ProductPromoDto> GetPromoAsync(Guid productPublicId, CancellationToken ct)
    {
        var p = await db.Set<Product>().AsNoTracking().FirstOrDefaultAsync(x => x.PublicId == productPublicId, ct) ?? throw WmsResolve.ProductNotFound();
        var isKit = await IsKitAsync(p, ct);
        var images = await FilePublicIdsAsync(p.PromoImageFileId is int f ? new[] { f } : Array.Empty<int>(), ct);
        return ToPromoDto(p, isKit, images);
    }

    /// <summary>Marca (o desmarca) el kit como oferta y fija su vigencia (null = sin esa fecha). Solo un kit puede ser oferta.</summary>
    public async Task<ProductPromoDto> SetPromoAsync(Guid productPublicId, ProductPromoRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var datesError = KitPromoRules.DatesError(req.PromoFrom, req.PromoTo);
        if (datesError is not null) throw new ValidationException("promoTo", datesError);
        await db.RunInTransactionAsync(async ct2 =>
        {
            var p = await db.Set<Product>().AsTracking().FirstOrDefaultAsync(x => x.PublicId == productPublicId, ct2) ?? throw WmsResolve.ProductNotFound();
            var wantPromo = req.IsPromotion ?? p.IsPromotion;
            if (wantPromo && !await IsKitAsync(p, ct2)) throw new StatusRuleException(KitPromoRules.OnlyKits);
            p.IsPromotion = wantPromo;
            p.PromoFrom = req.PromoFrom;
            p.PromoTo = req.PromoTo;
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
        }, ct);
        return await GetPromoAsync(productPublicId, ct);
    }

    /// <summary>La foto de la oferta: una imagen, guardada como archivo del producto (se ve con permiso de ver productos). Reemplaza la anterior.</summary>
    public async Task<ProductPromoDto> SetPromoImageAsync(Guid productPublicId, string? fileName, string? contentType, ReadOnlyMemory<byte> content, CancellationToken ct)
    {
        PriceListService.EnsureImage(content);
        var p = await db.Set<Product>().AsNoTracking().FirstOrDefaultAsync(x => x.PublicId == productPublicId, ct) ?? throw WmsResolve.ProductNotFound();
        if (!await IsKitAsync(p, ct)) throw new StatusRuleException(KitPromoRules.OnlyKits);
        if (!p.IsPromotion) throw new StatusRuleException(KitPromoRules.ImageNeedsPromotion);
        var file = await files.AttachAsync(EntityTypes.Product, p.ProductId, StoredFileCodes.KindDocument, fileName, contentType, content, ct, enforceOwnerWrite: false);
        var fileId = await db.Set<StoredFile>().AsNoTracking().Where(f => f.PublicId == file.PublicId).Select(f => f.StoredFileId).FirstAsync(ct);
        await SetImageIdAsync(productPublicId, fileId, ct);
        return await GetPromoAsync(productPublicId, ct);
    }

    public async Task<ProductPromoDto> ClearPromoImageAsync(Guid productPublicId, CancellationToken ct)
    {
        await SetImageIdAsync(productPublicId, null, ct);
        return await GetPromoAsync(productPublicId, ct);
    }

    private async Task SetImageIdAsync(Guid productPublicId, int? fileId, CancellationToken ct)
    {
        await db.RunInTransactionAsync(async ct2 =>
        {
            var p = await db.Set<Product>().AsTracking().FirstOrDefaultAsync(x => x.PublicId == productPublicId, ct2) ?? throw WmsResolve.ProductNotFound();
            p.PromoImageFileId = fileId;
            await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct2);
        }, ct);
    }

    // ---------------------------------------------------------------- catálogo del pedido

    /// <summary>
    /// El catálogo del pedido a la fecha de hoy, por marca (orden alfabético, sin distinguir mayúsculas; los productos sin marca al final). Lote 229:
    /// - Offers de cada marca = los renglones de las ofertas PUBLICADAS y vigentes que aplican al cliente (uno por producto: el de la oferta más barata), kits de
    ///   oferta incluidos, con el precio resuelto (puede ganar el negociado si es más bajo), las fechas de la oferta y sus avisos.
    /// - Products = la lista completa de la marca (un producto normal en oferta sale también aquí con el precio resuelto); los kits de oferta solo salen arriba, y solo
    ///   mientras su oferta esté publicada y vigente (si no, se tratan como inactivos para la venta).
    /// - Precio (OfferRules.Resolve): entre el negociado y la oferta gana el más bajo; si no, la general (o la oferta si es más baja); si no, el precio de venta; si no,
    ///   PriceSource NONE. Sin cliente: lista general y ofertas para todos.
    /// - Foto ya resuelta: la del renglón (oferta o lista) → la del producto → la de la primera pieza con foto si es kit → null.
    /// Ya no se leen IsPromotion/PromoFrom/PromoTo/PromoImageFileId (Lote 221, obsoletos).
    /// </summary>
    public async Task<SalesCatalogDto> CatalogAsync(Guid? clientPublicId, CancellationToken ct)
    {
        int? clientId = null;
        int? clientTermId = null;
        if (clientPublicId is Guid cp)
        {
            var client = await db.Set<Client>().AsNoTracking().Where(c => c.PublicId == cp).Select(c => new { c.ClientId, c.IsActive, c.PaymentTermLookupId }).FirstOrDefaultAsync(ct)
                         ?? throw new NotFoundException("Cliente");
            if (!client.IsActive) throw new StatusRuleException(SalesRules.ClientInactive);
            clientId = client.ClientId;
            clientTermId = client.PaymentTermLookupId;
        }
        var today = clock.Today;
        var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        // Lote 266: la resolución por cliente vive en PricingAsync (la usa también la descarga de precios sin conexión); la salida del catálogo no cambia
        var pricing = await PricingAsync(clientId, today, await SellableProductsAsync(ct), ct);
        var (products, chainId, lists, offers, resolved, offerOf) = (pricing.Products, pricing.ChainId, pricing.Lists, pricing.Offers, pricing.Resolved, pricing.OfferOf);
        var chain = chainId is int chid ? (await ClientChainQueries.ChainsByIdAsync(db, new[] { chid }, ct)).GetValueOrDefault(chid) : null;
        var listIds = lists.Select(x => x.PriceListId).ToList();
        var listInfo = listIds.Count == 0 ? new Dictionary<int, (Guid PublicId, string Name)>()
            : (await db.Set<PriceList>().AsNoTracking().Where(l => listIds.Contains(l.PriceListId)).Select(l => new { l.PriceListId, l.PublicId, l.Name }).ToListAsync(ct))
                .ToDictionary(l => l.PriceListId, l => (l.PublicId, l.Name));
        var listPublic = listInfo.ToDictionary(kv => kv.Key, kv => kv.Value.PublicId);
        var offerIds = offers.Select(o => o.OfferId).ToList();
        var offerPublic = offerIds.Count == 0 ? new Dictionary<int, Guid>()
            : await db.Set<Offer>().AsNoTracking().Where(o => offerIds.Contains(o.OfferId)).ToDictionaryAsync(o => o.OfferId, o => o.PublicId, ct);

        var productImages = await PriceListQueries.ProductImagesAsync(db, products, kitTypeId, ct);
        var images = await PriceListQueries.FilePublicIdsAsync(db, productImages.Values.Concat(resolved.Values.Select(r => r.ImageFileId)).Concat(offerOf.Values.Select(x => x.Item.ImageFileId)), ct);

        SalesCatalogItemDto Item(Product p, bool asOffer)
        {
            var r = resolved[p.ProductId];
            var isKit = kitTypeId is not null && p.ProductTypeLookupId == kitTypeId;
            (OfferView Offer, OfferItemView Item)? shown = offerOf.TryGetValue(p.ProductId, out var oo) ? oo : null;
            // la foto: la del renglón (de la oferta en la tarjeta; de la lista u oferta que dio el precio en la lista de la marca) → la del producto → la de sus piezas
            var rowImage = asOffer ? shown?.Item.ImageFileId ?? r.ImageFileId : r.ImageFileId;
            var fileId = ProductImageRules.Resolve(rowImage, productImages.GetValueOrDefault(p.ProductId), false, null);
            var info = r.PriceListId is int lid && listInfo.TryGetValue(lid, out var li) ? li : ((Guid PublicId, string Name)?)null;
            var notices = r.Notices?.Select(n => Notice(p, n, offerPublic, listPublic)).ToList();
            var byChain = r.Source == PriceSources.ChainList ? chain : null;   // Lote 247: solo la web del personal la muestra (DECISIÓN 28)
            return new SalesCatalogItemDto(p.PublicId, p.Sku, p.Name, p.Brand, isKit, isKit && p.IsOfferKit && p.KitAdjustable, shown is not null, shown?.Offer.ValidFrom, shown?.Offer.ValidTo,
                r.Price, r.Source, info?.PublicId, info?.Name, p.SalePrice, fileId is int f && images.TryGetValue(f, out var g) ? g : null,
                shown is { } s1 && offerPublic.TryGetValue(s1.Offer.OfferId, out var op) ? op : null, shown?.Offer.Name, shown?.Offer.ValidFrom, shown?.Offer.ValidTo,
                shown?.Item.Price, p.IsOfferKit, notices is { Count: > 0 } ? notices : null, byChain?.PublicId, byChain?.Name,
                PackQty: SalesPackRules.CatalogPackQty(r.SalePackQty, p.DispatchPackQty, r.Pack), SellByPack: r.SellByPack,   // 2026-12-15 (requerimiento 6); 2026-12-30: la regla del precio resuelto
                PriceAdjustable: SalesPriceFloorRules.IsAdjustable(pricing.FloorOf(p.ProductId), r.Price), MinPrice: pricing.FloorOf(p.ProductId),   // requerimiento 7
                SalePackQty: r.SalePackQty, PackPrice: r.Pack?.Price, PackOnly: r.Pack is not null && r.SellByPack);   // 2026-12-30: el paquete de la oferta que ganó
        }

        var brands = products
            .GroupBy(p => string.IsNullOrWhiteSpace(p.Brand) ? null : p.Brand.Trim().ToUpperInvariant())
            .OrderBy(g => g.Key is null ? 1 : 0).ThenBy(g => g.Key, StringComparer.OrdinalIgnoreCase)
            .Select(g =>
            {
                var label = g.Key is null ? null : g.Select(p => p.Brand!.Trim()).GroupBy(b => b).OrderByDescending(b => b.Count()).ThenBy(b => b.Key, StringComparer.Ordinal).First().Key;
                var all = g.OrderBy(p => p.Sku, StringComparer.OrdinalIgnoreCase).ToList();
                var inOffer = all.Where(p => offerOf.ContainsKey(p.ProductId)).Select(p => Item(p, true)).ToList();
                var rest = all.Where(p => !p.IsOfferKit).Select(p => Item(p, false)).ToList();
                return new SalesCatalogBrandDto(label, inOffer, rest);
            })
            .Where(b => b.Offers.Count > 0 || b.Products.Count > 0)
            .ToList();
        var dto = new SalesCatalogDto(clientPublicId, today, brands, await PriceListQueries.PhotosEnabledAsync(db, ct));
        return clientId is null ? dto : await WithPaymentOptionsAsync(dto, clientTermId, ct);
    }

    // ---------------------------------------------------------------- resolución de precios (compartida con la descarga sin conexión, Lote 266)

    /// <summary>
    /// Lote 266 — la resolución de precios de un cliente (null = sin cliente) a la fecha: los productos que se le venden (los vendibles menos los kits de oferta que no
    /// están en una oferta publicada y vigente para él o su cadena), su cadena activa, las listas y ofertas que le aplican, el precio resuelto de cada producto
    /// (OfferRules.Resolve) y la oferta que «presenta» a cada producto (la más barata que lo trae, aunque gane el negociado; ninguna si el cliente paga su «precio propio»).
    /// Es EXACTAMENTE lo que usa CatalogAsync.
    /// </summary>
    /// <remarks>2026-12-15 (requerimiento 7): Floors = el precio mínimo de los productos con «Permitir ajuste del vendedor» para ese cliente (vacío sin cliente).</remarks>
    internal sealed record ClientPricing(IReadOnlyList<Product> Products, int? ChainId, IReadOnlyList<PriceListView> Lists, IReadOnlyList<OfferView> Offers,
        IReadOnlyDictionary<int, ResolvedPrice> Resolved, IReadOnlyDictionary<int, (OfferView Offer, OfferItemView Item)> OfferOf,
        IReadOnlyDictionary<int, decimal>? Floors = null)
    {
        /// <summary>El mínimo del producto para el cliente (null = sin ajuste configurado).</summary>
        public decimal? FloorOf(int productId) => Floors is not null && Floors.TryGetValue(productId, out var m) ? m : null;
    }

    /// <summary>Lote 266 — los productos vendibles del catálogo del pedido: propios, activos y sin serie (los kits de oferta se filtran por cliente en PricingAsync).</summary>
    internal async Task<List<Product>> SellableProductsAsync(CancellationToken ct)
    {
        var serialId = await lookups.GetIdAsync(LookupDomains.TrackingType, TrackingTypes.Serial, ct);
        return await db.Set<Product>().AsNoTracking().Where(p => p.IsActive && p.ClientId == null && p.TrackingTypeLookupId != serialId).ToListAsync(ct);
    }

    /// <summary>Lote 266 — ver <see cref="ClientPricing"/>. <paramref name="sellable"/> = <see cref="SellableProductsAsync"/> (se lee una vez para varios clientes).</summary>
    internal async Task<ClientPricing> PricingAsync(int? clientId, DateOnly today, IReadOnlyList<Product> sellable, CancellationToken ct)
    {
        // Lote 247: la cadena ACTIVA del cliente (una vez): sus listas y ofertas compiten con las del cliente y gana el precio más bajo
        var chainId = await ClientChainQueries.ActiveChainOfClientAsync(db, clientId, ct);
        var lists = await PriceListQueries.InEffectAsync(db, clientId, today, null, ct, chainId);
        var offers = await PriceListQueries.OffersInEffectAsync(db, clientId, today, null, ct, chainId);
        // Lote 231: un kit de oferta solo se vende mientras esté en alguna oferta publicada y vigente que aplique al cliente (Lote 247: o a su cadena)
        var products = sellable.Where(p => !p.IsOfferKit || OfferKitRules.IsOnSale(p.ProductId, clientId, today, offers, chainId)).ToList();
        var policies = await PriceListQueries.PoliciesAsync(db, clientId, chainId, ct);   // 2026-12-30: «precio propio» del cliente y de su cadena
        var resolved = products.ToDictionary(p => p.ProductId, p => PriceListQueries.Resolve(p, clientId, today, lists, offers, chainId, policies));
        // la oferta que «presenta» al producto (la más barata que lo trae), aunque gane el negociado; 2026-12-30: salvo que el precio salga del «precio propio»: a ese cliente la
        // oferta no le aplica, así que no se le anuncia
        var ownPriced = resolved.Where(r => r.Value.ByOwnPolicy).Select(r => r.Key).ToHashSet();
        var offerOf = new Dictionary<int, (OfferView Offer, OfferItemView Item)>();
        foreach (var o in offers)
            foreach (var i in o.Items.Where(i => !ownPriced.Contains(i.ProductId)))
                if (!offerOf.TryGetValue(i.ProductId, out var cur) || i.Price < cur.Item.Price
                    || (i.Price == cur.Item.Price && (o.ValidFrom > cur.Offer.ValidFrom || (o.ValidFrom == cur.Offer.ValidFrom && o.OfferId > cur.Offer.OfferId))))
                    offerOf[i.ProductId] = (o, i);
        var floors = await PriceListQueries.FloorsAsync(db, clientId, today, null, ct);   // 2026-12-15 (requerimiento 7)
        return new ClientPricing(products, chainId, lists, offers, resolved, offerOf, floors);
    }

    /// <summary>
    /// Lote 266 — las formas de pago del Lote 260 para un cliente ya leído (término de su perfil): la lista corta, la completa y si quien pregunta puede aflojar. Lo
    /// mismo que trae CatalogAsync con cliente.
    /// </summary>
    internal async Task<(string? ClientTerm, string? ClientTermLabel, IReadOnlyList<SalesPaymentOptionDto> Allowed, IReadOnlyList<SalesPaymentOptionDto> All, bool CanLoosen)>
        PaymentOptionsForAsync(int? clientTermId, CancellationToken ct)
    {
        var dto = await WithPaymentOptionsAsync(new SalesCatalogDto(null, clock.Today, Array.Empty<SalesCatalogBrandDto>()), clientTermId, ct);
        return (dto.ClientPaymentTerm, dto.ClientPaymentTermLabel, dto.AllowedPaymentOptions ?? Array.Empty<SalesPaymentOptionDto>(),
            dto.PaymentOptions ?? Array.Empty<SalesPaymentOptionDto>(), dto.CanLoosenPayment);
    }

    /// <summary>
    /// Lote 260: las formas de pago del cliente: la lista corta (las que se pueden escoger sin sales.payment.loosen: iguales o más estrictas que la de su perfil), la
    /// completa (con IsLooser) y si quien pregunta puede aflojar. Ordenadas de más estricta a más flexible; la prellenada con el perfil lleva IsPrefill. Solo las formas y
    /// los términos de crédito ACTIVOS del catálogo (globales o de la compañía).
    /// </summary>
    private async Task<SalesCatalogDto> WithPaymentOptionsAsync(SalesCatalogDto dto, int? clientTermId, CancellationToken ct)
    {
        var term = clientTermId is int id ? await lookups.GetAsync(id, ct) : null;
        var clientTerm = term?.InternalCode;
        bool Usable(Teikem.Domain.Catalogs.LookupCode l) => l.IsActive && (l.TenantId is null || l.TenantId == tenant.TenantId);
        var methods = (await lookups.GetDomainAsync(SalesPaymentMethods.Domain, ct)).Where(Usable).GroupBy(l => l.InternalCode.ToUpperInvariant())
            .ToDictionary(g => g.Key, g => g.First());
        var terms = (await lookups.GetDomainAsync(LookupDomains.PaymentTerm, ct)).Where(Usable).GroupBy(l => l.InternalCode.ToUpperInvariant())
            .ToDictionary(g => g.Key, g => g.First());
        var (prefillMethod, prefillTerm) = SalesPaymentRules.Prefill(clientTerm);
        string Label(Teikem.Domain.Catalogs.LookupCode l) => MultilingualText.Resolve(l.LabelJson, tenant.Lang);
        var all = SalesPaymentLoosenRules.AllChoices(terms.Keys)
            .Where(c => methods.ContainsKey(c.Method))
            .Select(c => new SalesPaymentOptionDto(c.Method, Label(methods[c.Method]), c.Term, c.Term is null ? null : Label(terms[c.Term]),
                prefillMethod is not null && SalesPaymentLoosenRules.Same(c.Method, c.Term, prefillMethod, prefillTerm),
                SalesPaymentLoosenRules.DiffersFromClient(clientTerm, c.Method, c.Term)))   // Lote 271: IsLooser = distinta de la del cliente (exige el permiso)
            .ToList();
        return dto with
        {
            ClientPaymentTerm = clientTerm, ClientPaymentTermLabel = term is null ? null : Label(term),
            AllowedPaymentOptions = all.Where(o => !o.IsLooser).ToList(), PaymentOptions = all,
            CanLoosenPayment = await permissions.HasPermissionAsync(PermissionCatalog.SalesPaymentLoosen, ct),
        };
    }

    /// <summary>
    /// Un aviso de precio con su texto, la oferta que ganó y la otra (si hay). Lote 247: SPECIAL_ABOVE_GENERAL lleva la lista del precio especial
    /// (<paramref name="listPublic"/> da su PublicId; sin oferta: OfferPublicId y OfferName vacíos).
    /// </summary>
    internal static SalesPriceNoticeDto Notice(Product p, PriceNotice n, IReadOnlyDictionary<int, Guid> offerPublic, IReadOnlyDictionary<int, Guid>? listPublic = null)
    {
        var isList = n.PriceListId is not null;
        return new(n.Code, OfferRules.NoticeMessage(p.Sku, n), p.PublicId, p.Sku, !isList && offerPublic.TryGetValue(n.OfferId, out var a) ? a : null,
            isList ? null : n.OfferName, n.OtherOfferId is int o && offerPublic.TryGetValue(o, out var b) ? b : null, n.OtherOfferName,
            n.PriceListId is int lid && listPublic is not null && listPublic.TryGetValue(lid, out var l) ? l : null, n.PriceListName,
            n.OfferPrice, n.OtherPrice, n.PriceListIsSpecial, n.PriceListOwnerName, n.PriceListValidFrom, n.PriceListValidTo);
    }

    // ---------------------------------------------------------------- piezas

    private async Task<bool> IsKitAsync(Product p, CancellationToken ct)
    {
        var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        return kitTypeId is not null && p.ProductTypeLookupId == kitTypeId;
    }

    private ProductPromoDto ToPromoDto(Product p, bool isKit, IReadOnlyDictionary<int, Guid> images)
        => new(p.PublicId, p.Sku, p.Name, p.Brand, isKit, p.IsActive, p.IsPromotion, p.PromoFrom, p.PromoTo,
            p.IsPromotion && isKit && KitPromoRules.IsSellable(true, p.PromoFrom, p.PromoTo, clock.Today),
            p.PromoImageFileId is int f && images.TryGetValue(f, out var g) ? g : null, p.SalePrice);

    private async Task<Dictionary<int, Guid>> FilePublicIdsAsync(IEnumerable<int> ids, CancellationToken ct)
    {
        var list = ids.Distinct().ToList();
        if (list.Count == 0 || !await PriceListQueries.PhotosEnabledAsync(db, ct)) return new Dictionary<int, Guid>();   // Lote 240: fotos apagadas = ninguna foto
        return await db.Set<StoredFile>().AsNoTracking().Where(f => list.Contains(f.StoredFileId) && f.IsActive).ToDictionaryAsync(f => f.StoredFileId, f => f.PublicId, ct);
    }
}
