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
/// Lote 229 — ofertas (cosa aparte de las listas de precios, como la circular de una tienda). Las arma el supervisor de ventas (sales.pricelist); verlas usa sales.view.
/// - Nombre, foto, vigencia (desde obligatorio; sin «hasta» la oferta no vence y la respuesta lo dice: HasEndDate = false), publicada o borrador (en borrador no se
///   aplica), aplica a todos los clientes o a los escogidos.
/// - Renglones: producto o kit → precio de oferta, con foto opcional. Lote 231: los kits que se arman al pedir son kits de OFERTA de la biblioteca (Product.IsOfferKit;
///   se crean aquí, sueltos o ya puestos en una oferta, y nacen no ajustables salvo que se pida); una oferta los usa con un renglón normal, varias ofertas pueden usar
///   el mismo kit (cada una con su precio; se sugiere el último) y solo se venden mientras estén en alguna oferta publicada y vigente para el cliente. Su composición no
///   cambia una vez usado (cambiarla = crear un kit nuevo); el nombre sí.
/// - Al pedir gana el precio más bajo entre el negociado y la oferta (OfferRules.Resolve). Choques con otras ofertas o con la lista general no son errores: la
///   respuesta los trae en Warnings.
/// - Las órdenes ya hechas no cambian (la línea guarda la copia del precio). Nunca DELETE: la oferta se desactiva y renglones y clientes se quitan en lógico.
/// - Lote 247: el público se decide en la cabecera (Offer.AudienceMode): ALL (todos), INCLUDE (solo los clientes y cadenas escogidos) o EXCLUDE (todos menos los
///   escogidos). Todo cambio de público pasa por Offer.SetAudienceMode, que deja AppliesToAll sincronizado. Las cadenas se escogen como los clientes (OfferChain).
/// </summary>
public sealed class OfferService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, ILookupCache lookups, StoredFileService files, ProductService products,
    KitService kits)
{
    private TenantContext T => (TenantContext)tenant;

    // ---------------------------------------------------------------- consulta

    /// <summary>
    /// Las ofertas (las desactivadas solo con includeInactive), la de vigencia más reciente primero; q = el nombre contiene; state = DRAFT/SCHEDULED/ACTIVE/EXPIRED.
    /// Lote 247: chainPublicId = solo las ofertas activas, publicadas y no vencidas que le aplican a la cadena (ALL; INCLUDE que la trae; EXCLUDE que no la excluye);
    /// 404 «Cadena no encontrada.» si la cadena no es de la compañía (includeInactive no cuenta en ese caso).
    /// </summary>
    public async Task<IReadOnlyList<OfferListItemDto>> ListAsync(string? q, string? state, bool includeInactive, CancellationToken ct, Guid? chainPublicId = null)
    {
        var query = db.Set<Offer>().AsNoTracking();
        if (chainPublicId is Guid chainPid)
        {
            var chainId = await ClientChainQueries.ChainIdByPublicIdAsync(db, chainPid, ct) ?? throw ChainNotFound();
            var day = clock.Today;
            query = query.Where(o => o.IsActive && o.IsPublished && (o.ValidTo == null || o.ValidTo >= day)
                                     && (o.AudienceMode == OfferAudienceModes.All
                                         || (o.AudienceMode == OfferAudienceModes.Include
                                             && db.Set<OfferChain>().Any(c => c.OfferId == o.OfferId && c.IsActive && c.ChainId == chainId))
                                         || (o.AudienceMode == OfferAudienceModes.Exclude
                                             && !db.Set<OfferChain>().Any(c => c.OfferId == o.OfferId && c.IsActive && c.ChainId == chainId))));
        }
        else if (!includeInactive) query = query.Where(o => o.IsActive);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim();
            query = query.Where(o => o.Name.Contains(s));
        }
        var rows = await query.OrderByDescending(o => o.ValidFrom).ThenByDescending(o => o.OfferId)
            .Select(o => new
            {
                Offer = o,
                Items = db.Set<OfferItem>().Count(i => i.OfferId == o.OfferId && i.IsActive),
                Clients = db.Set<OfferClient>().Count(c => c.OfferId == o.OfferId && c.IsActive),
                Chains = db.Set<OfferChain>().Count(c => c.OfferId == o.OfferId && c.IsActive),
            }).ToListAsync(ct);
        var images = await PriceListQueries.FilePublicIdsAsync(db, rows.Select(r => r.Offer.ImageFileId), ct);
        var today = clock.Today;
        var result = rows.Select(r =>
        {
            var o = r.Offer;
            return new OfferListItemDto(o.PublicId, o.Name, o.ValidFrom, o.ValidTo, o.ValidTo is not null, OfferRules.RangeText(o.ValidFrom, o.ValidTo), o.IsPublished,
                PriceListRules.StateOf(o.IsPublished, o.ValidFrom, o.ValidTo, today), InEffect(o, today), o.AppliesToAll, r.Items, r.Clients,
                o.ImageFileId is int f && images.TryGetValue(f, out var g) ? g : null, o.IsActive, o.CreatedAtUtc, o.UpdatedAtUtc, o.AudienceMode, r.Chains);
        });
        if (!string.IsNullOrWhiteSpace(state))
        {
            var st = state.Trim().ToUpperInvariant();
            result = result.Where(r => r.State == st);
        }
        return result.ToList();
    }

    public async Task<OfferDto> GetAsync(Guid publicId, CancellationToken ct)
    {
        var offer = await db.Set<Offer>().AsNoTracking().Include(o => o.Items).Include(o => o.Clients).Include(o => o.Chains)
            .FirstOrDefaultAsync(o => o.PublicId == publicId, ct) ?? throw NotFound();
        return await ToDtoAsync(offer, ct);
    }

    // ---------------------------------------------------------------- alta y edición

    /// <summary>
    /// Crea la oferta. Lote 234: nace PUBLICADA (las ofertas ya no tienen borrador: vale según sus fechas desde que se crea; se apaga con «Desactivar»).
    /// 400: sin nombre, sin «desde», «hasta» antes de «desde». Lote 247: público por audienceMode (400 si no es ALL, INCLUDE ni EXCLUDE, o si no coincide con
    /// appliesToAll); sin audienceMode, appliesToAll como antes (true o sin dato = ALL; false = INCLUDE).
    /// </summary>
    public async Task<OfferDto> CreateAsync(OfferRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var audience = RequestedAudience(req) ?? OfferAudienceModes.All;
        var (name, nameError) = OfferRules.NormalizeName(req.Name);
        if (nameError is not null) throw new ValidationException("name", nameError);
        if (req.ValidFrom is not DateOnly from) throw new ValidationException("validFrom", OfferRules.ValidFromRequired);
        var to = req.ClearValidTo == true ? null : req.ValidTo;
        var dateError = OfferRules.DateRangeError(from, to);
        if (dateError is not null) throw new ValidationException("validTo", dateError);
        var (notes, notesError) = OfferRules.NormalizeNotes(req.Notes);
        if (notesError is not null) throw new ValidationException("notes", notesError);
        var (finePrint, flyerTitle) = FlyerTexts(req);
        // 2026-12-23: sin letras pequeñas en el pedido, las que propone la compañía; "" = la oferta va sin ellas
        if (req.FinePrint is null)
            finePrint = await db.Tenants.AsNoTracking().Where(t => t.TenantId == db.CurrentTenantId).Select(t => t.OfferFinePrintDefault).FirstOrDefaultAsync(ct);

        var offer = new Offer
        {
            PublicId = Guid.NewGuid(), TenantId = T.RequireTenantId(), Name = name!, ValidFrom = from, ValidTo = to,
            Notes = notes, FinePrint = finePrint, FlyerTitle = flyerTitle, IsPublished = true, IsActive = true, CreatedAtUtc = DateTime.UtcNow, CreatedBy = tenant.UserId,
        };
        offer.SetAudienceMode(audience);   // Lote 247: deja AppliesToAll sincronizado
        db.Set<Offer>().Add(offer);
        await db.SaveGuardedAsync(OfferRules.Concurrency, ct);
        return await GetAsync(offer.PublicId, ct);
    }

    /// <summary>
    /// PATCH: lo que no viene no cambia. Extender la fecha «hasta» (o quitarla) vuelve a poner a la venta los kits de la oferta.
    /// Lote 247, cambio de público: 400 si audienceMode es desconocido o no coincide con appliesToAll; 422 pasar a ALL con clientes o cadenas escogidos; 422 pasar entre
    /// INCLUDE y EXCLUDE con escogidos. Con solo appliesToAll = false, una oferta EXCLUDE se queda en EXCLUDE (ya «no es para todos»).
    /// </summary>
    public Task<OfferDto> UpdateAsync(Guid publicId, OfferRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var (explicitMode, _) = OfferAudienceModes.Normalize(req.AudienceMode);
        var requested = RequestedAudience(req);
        string? name = null;
        if (req.Name is not null)
        {
            var (n, e) = OfferRules.NormalizeName(req.Name);
            if (e is not null) throw new ValidationException("name", e);
            name = n;
        }
        var (notes, notesError) = OfferRules.NormalizeNotes(req.Notes);
        if (notesError is not null) throw new ValidationException("notes", notesError);
        var (finePrint, flyerTitle) = FlyerTexts(req);
        return MutateAsync(publicId, offer =>
        {
            if (name is not null) offer.Name = name;
            if (req.ValidFrom is DateOnly f) offer.ValidFrom = f;
            if (req.ClearValidTo == true) offer.ValidTo = null;
            else if (req.ValidTo is DateOnly t) offer.ValidTo = t;
            var dateError = OfferRules.DateRangeError(offer.ValidFrom, offer.ValidTo);
            if (dateError is not null) throw new ValidationException("validTo", dateError);
            if (req.Notes is not null) offer.Notes = notes;
            if (req.FinePrint is not null) offer.FinePrint = finePrint;       // 2026-12-23: "" las quita
            if (req.FlyerTitle is not null) offer.FlyerTitle = flyerTitle;
            // Lote 247: con solo appliesToAll = false, una EXCLUDE ya «no es para todos»: se queda como está (igual que el «aplica a todos» de antes)
            var target = explicitMode is null && requested == OfferAudienceModes.Include && offer.AudienceMode != OfferAudienceModes.All ? offer.AudienceMode : requested;
            if (target is not null && target != offer.AudienceMode)
            {
                var hasRows = offer.Clients.Any(c => c.IsActive) || offer.Chains.Any(c => c.IsActive);
                if (hasRows && target == OfferAudienceModes.All) throw new StatusRuleException(OfferRules.GeneralWithClients);
                if (hasRows) throw new StatusRuleException(OfferRules.AudienceChangeWithRows);   // entre INCLUDE y EXCLUDE
                // Lote 234: sin borrador, una oferta «solo para algunos clientes» puede quedarse un rato sin clientes (no aplica a nadie hasta que se escojan)
                offer.SetAudienceMode(target);
            }
        }, ct);
    }

    /// <summary>
    /// Publica una oferta que quedó en borrador (las de antes del lote 234; ya no se crean borradores). Exige renglones y clientes si no es para todos; si ya
    /// está publicada no hace nada.
    /// Los choques salen en Warnings.
    /// </summary>
    public Task<OfferDto> PublishAsync(Guid publicId, CancellationToken ct) => MutateAsync(publicId, offer =>
    {
        if (offer.IsPublished) return;   // Lote 234: una oferta nace publicada; publicar otra vez no es un error (quien todavía lo llama después de crear sigue funcionando)
        if (!offer.Items.Any(i => i.IsActive)) throw new StatusRuleException(OfferRules.PublishNeedsItems);
        // Lote 247: una INCLUDE sin escogidos no alcanza a nadie; una EXCLUDE sin escogidos vale para todos y se publica (DECISIÓN 9)
        if (offer.AudienceMode == OfferAudienceModes.Include && !offer.Clients.Any(c => c.IsActive) && !offer.Chains.Any(c => c.IsActive))
            throw new StatusRuleException(OfferRules.PublishNeedsClients);
        offer.IsPublished = true;
    }, ct);

    /// <summary>Compatibilidad (la web ya no lo ofrece desde el lote 234). La devuelve a borrador: deja de aplicarse a los pedidos nuevos y sus kits dejan de venderse (los pedidos ya hechos no cambian).</summary>
    public Task<OfferDto> UnpublishAsync(Guid publicId, CancellationToken ct) => MutateAsync(publicId, offer =>
    {
        if (!offer.IsPublished) throw new StatusRuleException(OfferRules.NotPublished);
        offer.IsPublished = false;
    }, ct);

    /// <summary>Baja lógica: deja de aplicarse y sus kits dejan de venderse. Los pedidos ya hechos no cambian.</summary>
    public Task<OfferDto> DeactivateAsync(Guid publicId, CancellationToken ct) => MutateAsync(publicId, offer =>
    {
        if (!offer.IsActive) throw new StatusRuleException(OfferRules.AlreadyInactive);
        offer.IsActive = false;
    }, ct, allowInactive: true);

    public Task<OfferDto> ReactivateAsync(Guid publicId, CancellationToken ct) => MutateAsync(publicId, offer =>
    {
        if (offer.IsActive) throw new StatusRuleException(OfferRules.AlreadyActive);
        offer.IsActive = true;
    }, ct, allowInactive: true);

    // ---------------------------------------------------------------- renglones

    /// <summary>
    /// Agrega renglones o cambia el precio de los que ya están (por producto). Solo productos propios y activos. Lote 231: un kit de oferta de la biblioteca se puede
    /// poner en cualquier oferta (también en varias a la vez); sin precio se le pone el último con que se usó (si nunca se usó, el precio es obligatorio).
    /// </summary>
    public async Task<OfferDto> UpsertItemsAsync(Guid publicId, OfferItemsRequest? req, CancellationToken ct)
    {
        var items = req?.Items;
        if (items is null || items.Count == 0) throw new ValidationException("items", OfferRules.ItemsRequired);
        if (items.Count > OfferCodes.MaxItems) throw new ValidationException("items", OfferRules.TooManyItems);
        for (var i = 0; i < items.Count; i++)
        {
            if (items[i].ProductPublicId is null) throw new ValidationException($"items[{i}].productPublicId", OfferRules.ItemProductRequired);
            if (items[i].Price is null) continue;   // Lote 231: un kit de oferta ya usado toma su último precio (se revisa abajo)
            var pe = SalesRules.PriceError(items[i].Price);
            if (pe is not null) throw new ValidationException($"items[{i}].price", pe);
        }
        var ids = items.Select(i => i.ProductPublicId!.Value).Distinct().ToList();
        var found = await db.Set<Product>().AsNoTracking().Where(p => ids.Contains(p.PublicId)).ToDictionaryAsync(p => p.PublicId, ct);
        if (!await db.Set<Offer>().AsNoTracking().AnyAsync(o => o.PublicId == publicId, ct)) throw NotFound();
        var seen = new HashSet<Guid>();
        for (var i = 0; i < items.Count; i++)
        {
            var pid = items[i].ProductPublicId!.Value;
            var p = found.GetValueOrDefault(pid) ?? throw new NotFoundException("Producto");
            if (!seen.Add(pid)) throw new ValidationException($"items[{i}].productPublicId", OfferRules.ItemRepeated(p.Sku));
            if (p.ClientId is not null) throw new StatusRuleException(OfferRules.ItemProductNotOwn);
            if (!p.IsActive) throw new StatusRuleException(OfferRules.ItemProductInactive(p.Sku));
        }
        var withoutPrice = items.Where(i => i.Price is null).Select(i => found[i.ProductPublicId!.Value]).Where(p => p.IsOfferKit).Select(p => p.ProductId).Distinct().ToList();
        var usage = withoutPrice.Count == 0 ? new Dictionary<int, KitUsage>() : await UsageAsync(withoutPrice, ct);
        var kitTypeId = items.Any(i => i.PackQty is not null || i.PackPrice is not null || i.PackOnly == true)
            ? await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct) : null;   // 2026-12-30: un kit no lleva precio por paquete
        var texts = items.Select((x, i) => ItemTexts(x.PriceText, x.FinePrint, x.Highlight, $"items[{i}].")).ToList();
        var prices = new decimal[items.Count];
        for (var i = 0; i < items.Count; i++)
        {
            var p = found[items[i].ProductPublicId!.Value];
            prices[i] = items[i].Price
                        ?? (p.IsOfferKit && usage.TryGetValue(p.ProductId, out var u) && u.Last is not null ? u.Last.Price
                            : throw new ValidationException($"items[{i}].price", OfferRules.ItemPriceRequired));
        }
        return await MutateAsync(publicId, offer =>
        {
            var active = offer.Items.Where(x => x.IsActive).ToDictionary(x => x.ProductId);
            for (var i = 0; i < items.Count; i++)
            {
                var product = found[items[i].ProductPublicId!.Value];
                var x = items[i];
                if (!active.TryGetValue(product.ProductId, out var row))
                {
                    row = new OfferItem { TenantId = offer.TenantId, ProductId = product.ProductId, Price = prices[i], IsActive = true, CreatedAtUtc = DateTime.UtcNow };
                    offer.Items.Add(row);
                    active[product.ProductId] = row;
                }
                ApplyPriceAndPack(row, prices[i], x.PackQty, x.PackPrice, x.PackOnly, x.ClearPack, IsKit(product, kitTypeId), product.Sku, $"items[{i}].");
                ApplyTexts(row, items[i].PriceText, items[i].FinePrint, items[i].Highlight, texts[i]);   // 2026-12-23: el shopper
            }
            if (active.Count > OfferCodes.MaxItems) throw new ValidationException("items", OfferRules.TooManyItems);
        }, ct);
    }

    /// <summary>
    /// Cambia el precio del renglón y, desde 2026-12-23, sus textos del shopper (texto de precio, letras pequeñas y dato especial; "" quita el que se mande así). Lo que no
    /// viene no cambia; sin ningún dato, 400 como antes. 2026-12-30: también su precio por paquete (packQty, packPrice, packOnly; clearPack lo quita).
    /// </summary>
    public async Task<OfferDto> SetItemPriceAsync(Guid publicId, int itemId, OfferItemPriceRequest? req, CancellationToken ct)
    {
        if (req is null || (req.Price is null && req.PriceText is null && req.FinePrint is null && req.Highlight is null
                            && req.PackQty is null && req.PackPrice is null && req.PackOnly is null && req.ClearPack is null)) throw new ValidationException("price", OfferRules.ItemPriceRequired);
        var pe = SalesRules.PriceError(req.Price);
        if (pe is not null) throw new ValidationException("price", pe);
        var texts = ItemTexts(req.PriceText, req.FinePrint, req.Highlight, string.Empty);
        var product = await (from i in db.Set<OfferItem>().AsNoTracking()
                             join p in db.Set<Product>().AsNoTracking() on i.ProductId equals p.ProductId
                             where i.OfferItemId == itemId
                             select p).FirstOrDefaultAsync(ct);
        var isKit = product is not null && IsKit(product, await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct));
        return await MutateAsync(publicId, offer =>
        {
            var row = RequireItem(offer, itemId);
            ApplyPriceAndPack(row, req.Price ?? row.Price, req.PackQty, req.PackPrice, req.PackOnly, req.ClearPack, isKit, product?.Sku ?? string.Empty, string.Empty);
            ApplyTexts(row, req.PriceText, req.FinePrint, req.Highlight, texts);
        }, ct);
    }

    private static bool IsKit(Product p, int? kitTypeId) => p.IsOfferKit || (kitTypeId is not null && p.ProductTypeLookupId == kitTypeId);

    /// <summary>2026-12-30: el precio por unidad del renglón y su paquete como quedan (PackPriceRules.FinalPack); 400 en packQty, packPrice o packOnly si no valen.</summary>
    private static void ApplyPriceAndPack(OfferItem row, decimal price, decimal? packQty, decimal? packPrice, bool? packOnly, bool? clearPack, bool isKit, string sku, string prefix)
    {
        var (pack, error) = PackPriceRules.FinalPack(OfferPack.Of(row), row.Price, price, packQty, packPrice, packOnly, clearPack == true, isKit, sku);
        if (error is { } e) throw new ValidationException(prefix + e.Field, e.Message);
        (row.Price, row.PackQty, row.PackPrice, row.PackOnly) = (price, pack.Pack?.Qty, pack.Pack?.Price, pack.PackOnly);
    }

    /// <summary>Los tres textos del renglón recortados (vacío = null); 400 si pasan de su tope (<paramref name="prefix"/> = dónde está el campo en el cuerpo).</summary>
    private static (string? PriceText, string? FinePrint, string? Highlight) ItemTexts(string? priceText, string? finePrint, string? highlight, string prefix)
    {
        var (price, priceError) = OfferFlyerRules.NormalizePriceText(priceText);
        if (priceError is not null) throw new ValidationException(prefix + "priceText", priceError);
        var (fine, fineError) = OfferFlyerRules.NormalizeItemFinePrint(finePrint);
        if (fineError is not null) throw new ValidationException(prefix + "finePrint", fineError);
        var (special, specialError) = OfferFlyerRules.NormalizeHighlight(highlight);
        if (specialError is not null) throw new ValidationException(prefix + "highlight", specialError);
        return (price, fine, special);
    }

    /// <summary>Pone los textos que vinieron en el pedido (los que no vinieron se quedan como están).</summary>
    private static void ApplyTexts(OfferItem row, string? priceText, string? finePrint, string? highlight, (string? PriceText, string? FinePrint, string? Highlight) clean)
    {
        if (priceText is not null) row.PriceText = clean.PriceText;
        if (finePrint is not null) row.FinePrint = clean.FinePrint;
        if (highlight is not null) row.Highlight = clean.Highlight;
    }

    /// <summary>Las letras pequeñas y el titular del cuerpo, recortados (vacío = null); 400 si pasan de su tope.</summary>
    private static (string? FinePrint, string? Title) FlyerTexts(OfferRequest req)
    {
        var (finePrint, finePrintError) = OfferFlyerRules.NormalizeFinePrint(req.FinePrint);
        if (finePrintError is not null) throw new ValidationException("finePrint", finePrintError);
        var (title, titleError) = OfferFlyerRules.NormalizeTitle(req.FlyerTitle);
        if (titleError is not null) throw new ValidationException("flyerTitle", titleError);
        return (finePrint, title);
    }

    /// <summary>Quita el renglón (en lógico). Lote 231: si era un kit de oferta, sigue en la biblioteca; sin otra oferta vigente que lo traiga, deja de venderse.</summary>
    public Task<OfferDto> RemoveItemAsync(Guid publicId, int itemId, CancellationToken ct)
        => MutateAsync(publicId, offer => RequireItem(offer, itemId).IsActive = false, ct);

    /// <summary>Pone (o cambia) la foto del renglón: JPG, PNG o WEBP, guardada como archivo de la oferta (se ve con sales.view). Sin foto propia se muestra la del producto.</summary>
    public async Task<OfferDto> SetItemImageAsync(Guid publicId, int itemId, string? fileName, ReadOnlyMemory<byte> content, CancellationToken ct)
    {
        await PriceListQueries.EnsurePhotosEnabledAsync(db, ct);   // Lote 240
        var bytes = ProductImageService.PreparePhoto(content);
        var row = await db.Set<Offer>().AsNoTracking().Where(o => o.PublicId == publicId)
            .Select(o => new { o.OfferId, o.IsActive, Item = db.Set<OfferItem>().Any(i => i.OfferId == o.OfferId && i.OfferItemId == itemId && i.IsActive) })
            .FirstOrDefaultAsync(ct) ?? throw NotFound();
        if (!row.IsActive) throw new StatusRuleException(OfferRules.Inactive);
        if (!row.Item) throw new NotFoundException(OfferRules.ItemNotFound);
        var fileId = await AttachAsync(row.OfferId, fileName, bytes, ct);
        return await MutateAsync(publicId, offer => RequireItem(offer, itemId).ImageFileId = fileId, ct);
    }

    /// <summary>Quita la foto propia del renglón: vuelve a mostrarse la del producto.</summary>
    public Task<OfferDto> ClearItemImageAsync(Guid publicId, int itemId, CancellationToken ct)
        => MutateAsync(publicId, offer => RequireItem(offer, itemId).ImageFileId = null, ct);

    /// <summary>Pone (o cambia) la foto de la oferta: JPG, PNG o WEBP (se ve con sales.view).</summary>
    public async Task<OfferDto> SetImageAsync(Guid publicId, string? fileName, ReadOnlyMemory<byte> content, CancellationToken ct)
    {
        await PriceListQueries.EnsurePhotosEnabledAsync(db, ct);   // Lote 240
        var bytes = ProductImageService.PreparePhoto(content);
        var row = await db.Set<Offer>().AsNoTracking().Where(o => o.PublicId == publicId).Select(o => new { o.OfferId, o.IsActive }).FirstOrDefaultAsync(ct) ?? throw NotFound();
        if (!row.IsActive) throw new StatusRuleException(OfferRules.Inactive);
        var fileId = await AttachAsync(row.OfferId, fileName, bytes, ct);
        return await MutateAsync(publicId, offer => offer.ImageFileId = fileId, ct);
    }

    public Task<OfferDto> ClearImageAsync(Guid publicId, CancellationToken ct) => MutateAsync(publicId, offer => offer.ImageFileId = null, ct);

    // ---------------------------------------------------------------- clientes

    /// <summary>
    /// Agrega clientes a una oferta que no es para todos (los que ya están se ignoran). Solo clientes activos de la compañía. Lote 247: en INCLUDE se incluyen y en
    /// EXCLUDE se excluyen.
    /// </summary>
    public async Task<OfferDto> AddClientsAsync(Guid publicId, OfferClientsRequest? req, CancellationToken ct)
    {
        var ids = req?.ClientPublicIds?.Distinct().ToList();
        if (ids is null || ids.Count == 0) throw new ValidationException("clientPublicIds", OfferRules.ClientsRequired);
        if (ids.Count > OfferCodes.MaxClients) throw new ValidationException("clientPublicIds", OfferRules.TooManyClients);
        var clients = await db.Set<Client>().AsNoTracking().Where(c => ids.Contains(c.PublicId)).Select(c => new { c.PublicId, c.ClientId, c.IsActive }).ToListAsync(ct);
        if (clients.Count != ids.Count) throw new NotFoundException("Cliente");
        if (clients.Any(c => !c.IsActive)) throw new StatusRuleException(SalesRules.ClientInactive);
        return await MutateAsync(publicId, offer =>
        {
            if (offer.AudienceMode == OfferAudienceModes.All) throw new StatusRuleException(OfferRules.ClientsOnGeneral);
            var active = offer.Clients.Where(c => c.IsActive).Select(c => c.ClientId).ToHashSet();
            foreach (var c in clients)
                if (active.Add(c.ClientId))
                    offer.Clients.Add(new OfferClient { TenantId = offer.TenantId, ClientId = c.ClientId, IsActive = true, CreatedAtUtc = DateTime.UtcNow });
            if (active.Count > OfferCodes.MaxClients) throw new ValidationException("clientPublicIds", OfferRules.TooManyClients);
        }, ct);
    }

    /// <summary>
    /// Quita un cliente de la oferta (en lógico). Una EXCLUDE puede quedarse sin escogidos (vale para todos). Lote 247: el último cliente o cadena de una INCLUDE no
    /// se quita (409 <see cref="OfferRules.IncludeNeedsMember"/>); antes la oferta se quedaba sin público y el editor la pasaba a «para todos».
    /// </summary>
    public async Task<OfferDto> RemoveClientAsync(Guid publicId, Guid clientPublicId, CancellationToken ct)
    {
        var clientId = await db.Set<Client>().AsNoTracking().Where(c => c.PublicId == clientPublicId).Select(c => (int?)c.ClientId).FirstOrDefaultAsync(ct)
                       ?? throw new NotFoundException("Cliente");
        return await MutateAsync(publicId, offer =>
        {
            var row = offer.Clients.FirstOrDefault(c => c.IsActive && c.ClientId == clientId) ?? throw new NotFoundException(OfferRules.ClientNotInOffer);
            row.IsActive = false;
            EnsureIncludeKeepsMember(offer);
        }, ct);
    }

    /// <summary>
    /// Lote 247: una oferta INCLUDE («solo para» los escogidos) no se queda sin clientes ni cadenas: 409 <see cref="OfferRules.IncludeNeedsMember"/>. Se llama
    /// después de marcar la fila como quitada (MutateAsync no guarda nada si esto lanza).
    /// </summary>
    private static void EnsureIncludeKeepsMember(Offer offer)
    {
        if (offer.AudienceMode == OfferAudienceModes.Include && !offer.Clients.Any(c => c.IsActive) && !offer.Chains.Any(c => c.IsActive))
            throw new ConflictException(OfferRules.IncludeNeedsMember);
    }

    // ---------------------------------------------------------------- cadenas (Lote 247)

    /// <summary>
    /// Agrega cadenas a una oferta que no es para todos: en INCLUDE se incluyen (la oferta alcanza a sus clientes) y en EXCLUDE se excluyen. Las que ya están se
    /// ignoran. 400 sin cadenas o más de 500; 404 «Cadena no encontrada.» (también si es de otra compañía); 422 cadena desactivada; 422 si la oferta es para todos.
    /// </summary>
    public async Task<OfferDto> AddChainsAsync(Guid publicId, OfferChainsRequest? req, CancellationToken ct)
    {
        var ids = req?.ChainPublicIds?.Distinct().ToList();
        if (ids is null || ids.Count == 0) throw new ValidationException("chainPublicIds", OfferRules.ChainsRequired);
        if (ids.Count > OfferCodes.MaxChains) throw new ValidationException("chainPublicIds", OfferRules.TooManyChains);
        var chains = await db.Set<ClientChain>().AsNoTracking().Where(c => ids.Contains(c.PublicId)).Select(c => new { c.ClientChainId, c.IsActive }).ToListAsync(ct);
        if (chains.Count != ids.Count) throw ChainNotFound();
        if (chains.Any(c => !c.IsActive)) throw new StatusRuleException(ClientChainRules.ChainInactive);
        return await MutateAsync(publicId, offer =>
        {
            if (offer.AudienceMode == OfferAudienceModes.All) throw new StatusRuleException(OfferRules.ChainsOnGeneral);
            var active = offer.Chains.Where(c => c.IsActive).Select(c => c.ChainId).ToHashSet();
            foreach (var c in chains)
                if (active.Add(c.ClientChainId))
                    offer.Chains.Add(new OfferChain { TenantId = offer.TenantId, ChainId = c.ClientChainId, IsActive = true, CreatedAtUtc = DateTime.UtcNow });
            if (active.Count > OfferCodes.MaxChains) throw new ValidationException("chainPublicIds", OfferRules.TooManyChains);
        }, ct);
    }

    /// <summary>
    /// Quita una cadena de la oferta (en lógico). 404 «Cadena no encontrada.» si no es de la compañía; 404 «Cadena de la oferta no encontrada.» si no está en la oferta.
    /// Una EXCLUDE sin escogidos vale para todos; el último cliente o cadena de una INCLUDE no se quita (409 <see cref="OfferRules.IncludeNeedsMember"/>).
    /// </summary>
    public async Task<OfferDto> RemoveChainAsync(Guid publicId, Guid chainPublicId, CancellationToken ct)
    {
        var chainId = await ClientChainQueries.ChainIdByPublicIdAsync(db, chainPublicId, ct) ?? throw ChainNotFound();
        return await MutateAsync(publicId, offer =>
        {
            var row = offer.Chains.FirstOrDefault(c => c.IsActive && c.ChainId == chainId) ?? throw new NotFoundException(OfferRules.ChainNotInOffer, feminine: true);
            row.IsActive = false;
            EnsureIncludeKeepsMember(offer);
        }, ct);
    }

    // ---------------------------------------------------------------- biblioteca de kits de oferta (Lote 231)

    /// <summary>Tope de kits que devuelve la biblioteca en una consulta (use el buscador para acotar).</summary>
    public const int MaxLibraryRows = 500;

    /// <summary>
    /// La biblioteca de kits de oferta, por SKU: q = el SKU o el nombre contiene; includeInactive = también los dados de baja. Cada kit con sus piezas, si es ajustable,
    /// la última oferta en que se usó y su precio (el que se sugiere), en cuántas ofertas está y si su composición ya no se puede cambiar.
    /// </summary>
    public async Task<IReadOnlyList<OfferKitLibraryItemDto>> ListKitsAsync(string? q, bool includeInactive, CancellationToken ct)
    {
        var query = db.Set<Product>().AsNoTracking().Where(p => p.IsOfferKit);
        if (!includeInactive) query = query.Where(p => p.IsActive);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim();
            query = query.Where(p => p.Sku.Contains(s) || p.Name.Contains(s));
        }
        var rows = await query.OrderBy(p => p.Sku).ThenBy(p => p.ProductId).Take(MaxLibraryRows).ToListAsync(ct);
        return await ToLibraryDtosAsync(rows, ct);
    }

    /// <summary>Un kit de la biblioteca. 404 «Kit de oferta no encontrado.» si no existe o no es kit de oferta.</summary>
    public async Task<OfferKitLibraryItemDto> GetKitAsync(Guid productPublicId, CancellationToken ct)
    {
        var p = await db.Set<Product>().AsNoTracking().FirstOrDefaultAsync(x => x.PublicId == productPublicId && x.IsOfferKit, ct) ?? throw new NotFoundException(OfferKitRules.NotFound);
        return (await ToLibraryDtosAsync(new[] { p }, ct))[0];
    }

    /// <summary>
    /// Crea un kit de la biblioteca (sin ponerlo en ninguna oferta): producto de tipo KIT sin existencia, marcado kit de oferta, con sus piezas (cantidad y «no
    /// sustituible»), ajustable si se pide (por omisión no), categoría (por omisión la de la primera pieza) y categoría de impuesto de la primera pieza. Todo o nada.
    /// 400/404/409 con los mensajes del producto y del kit (SKU repetido = 409).
    /// </summary>
    public async Task<OfferKitLibraryItemDto> CreateLibraryKitAsync(OfferKitLibraryRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        if (req.Components is null || req.Components.Count == 0) throw new ValidationException("components", KitRules.NeedComponents);
        var (productPublicId, _) = await CreateKitCoreAsync(req.Sku, req.Name, req.Components, req.Adjustable, req.Brand, req.CategoryId, req.SalePrice, null, ct);
        return await GetKitAsync(productPublicId, ct);
    }

    /// <summary>
    /// Cambia un kit de la biblioteca: el nombre siempre; las piezas y «ajustable al pedir» solo si el kit nunca se usó en una oferta ni en un pedido (si no, 422
    /// «…cree un kit nuevo…»). Mandar la misma composición no es un cambio.
    /// </summary>
    public async Task<OfferKitLibraryItemDto> UpdateLibraryKitAsync(Guid productPublicId, OfferKitUpdateRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        if (!await db.Set<Product>().AsNoTracking().AnyAsync(p => p.PublicId == productPublicId && p.IsOfferKit, ct)) throw new NotFoundException(OfferKitRules.NotFound);
        await UpdateKitCoreAsync(productPublicId, req, ct);
        return await GetKitAsync(productPublicId, ct);
    }

    // ---------------------------------------------------------------- kits de la oferta (Lote 229, compatibles)

    /// <summary>
    /// Crea un kit de oferta NUEVO y lo pone en esta oferta con su precio (Lote 231: el kit queda en la biblioteca y otras ofertas lo pueden usar). SKU, nombre, marca,
    /// categoría (por omisión la de la primera pieza), categoría de impuesto de la primera pieza, piezas con cantidades y «no sustituible», ajustable si se pide (por
    /// omisión no). Todo o nada. 400/404/409 con los mensajes del producto y del kit; 422 si la oferta está desactivada.
    /// </summary>
    public async Task<OfferKitCreatedDto> CreateKitAsync(Guid publicId, OfferKitRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        if (req.Price is null) throw new ValidationException("price", OfferRules.KitPriceRequired);
        var pe = SalesRules.PriceError(req.Price);
        if (pe is not null) throw new ValidationException("price", pe);
        if (req.Components is null || req.Components.Count == 0) throw new ValidationException("components", KitRules.NeedComponents);
        var offer = await db.Set<Offer>().AsNoTracking().Where(o => o.PublicId == publicId).Select(o => new { o.OfferId, o.IsActive, o.TenantId }).FirstOrDefaultAsync(ct) ?? throw NotFound();
        if (!offer.IsActive) throw new StatusRuleException(OfferRules.Inactive);
        var (productPublicId, sku) = await CreateKitCoreAsync(req.Sku, req.Name, req.Components, req.Adjustable, req.Brand, req.CategoryId, req.SalePrice ?? req.Price,
            (offer.OfferId, offer.TenantId, req.Price.Value), ct);
        return new OfferKitCreatedDto(productPublicId, sku, await GetAsync(publicId, ct));
    }

    /// <summary>
    /// Cambia un kit de oferta que está en esta oferta (compatible con el lote 229; lo mismo que PATCH /offers/kits/{kit}): nombre siempre; piezas y ajustable solo si
    /// nunca se usó (422 si no). 422 si el kit no está en esta oferta o la oferta está desactivada.
    /// </summary>
    public async Task<OfferDto> UpdateKitAsync(Guid publicId, Guid productPublicId, OfferKitUpdateRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var offer = await db.Set<Offer>().AsNoTracking().Where(o => o.PublicId == publicId).Select(o => new { o.OfferId, o.IsActive }).FirstOrDefaultAsync(ct) ?? throw NotFound();
        if (!offer.IsActive) throw new StatusRuleException(OfferRules.Inactive);
        var product = await db.Set<Product>().AsNoTracking().Where(p => p.PublicId == productPublicId).Select(p => new { p.ProductId, p.IsOfferKit }).FirstOrDefaultAsync(ct)
                      ?? throw new NotFoundException(OfferRules.KitNotFound);
        if (!product.IsOfferKit || !await db.Set<OfferItem>().AsNoTracking().AnyAsync(i => i.OfferId == offer.OfferId && i.ProductId == product.ProductId && i.IsActive, ct))
            throw new StatusRuleException(OfferKitRules.NotInThisOffer);
        await UpdateKitCoreAsync(productPublicId, req, ct);
        return await GetAsync(publicId, ct);
    }

    /// <summary>
    /// Crea el producto del kit de oferta (y, si se indica, su renglón en una oferta) en una sola transacción: producto nuevo, sus piezas por KitService, marca de kit
    /// de oferta, ajustable, categoría por omisión y categoría de impuesto de la primera pieza.
    /// </summary>
    private async Task<(Guid PublicId, string Sku)> CreateKitCoreAsync(string? sku, string? name, IReadOnlyList<KitComponentRequest> components, bool? adjustable,
        string? brand, int? categoryId, decimal? salePrice, (int OfferId, int TenantId, decimal Price)? inOffer, CancellationToken ct)
    {
        var firstPiece = components[0].ProductPublicId is Guid fp
            ? await db.Set<Product>().AsNoTracking().Where(p => p.PublicId == fp).Select(p => new { p.ProductCategoryId, p.TaxCategoryLookupId }).FirstOrDefaultAsync(ct)
            : null;
        Guid productPublicId = Guid.Empty;
        string createdSku = string.Empty;
        try
        {
            await db.RunInTransactionAsync(async ct2 =>
            {
                var created = await products.CreateAsync(new ProductCreateRequest(sku, name, CategoryId: categoryId, SalePrice: salePrice, Brand: brand), ct2);
                productPublicId = created.Product.PublicId;
                createdSku = created.Product.Sku;
                await kits.SetAsync(productPublicId, new KitSetRequest(true, adjustable ?? false, components), ct2);
                var product = await db.Set<Product>().AsTracking().FirstAsync(p => p.PublicId == productPublicId, ct2);
                product.IsOfferKit = true;   // Lote 231: kit de la biblioteca de kits de oferta
                product.KitAdjustable = adjustable ?? false;   // nace no ajustable salvo que se pida
                if (categoryId is null && product.ProductCategoryId is null) product.ProductCategoryId = firstPiece?.ProductCategoryId;
                product.TaxCategoryLookupId ??= firstPiece?.TaxCategoryLookupId;
                if (inOffer is { } o)
                    db.Set<OfferItem>().Add(new OfferItem { TenantId = o.TenantId, OfferId = o.OfferId, ProductId = product.ProductId, Price = o.Price, IsActive = true, CreatedAtUtc = DateTime.UtcNow });
                await db.SaveGuardedAsync(OfferRules.Concurrency, ct2);
            }, ct);
        }
        catch
        {
            db.ChangeTracker.Clear();   // lo rechazado no se queda pendiente para el próximo guardado del mismo contexto
            throw;
        }
        return (productPublicId, createdSku);
    }

    /// <summary>Cambia el nombre y, si vienen, las piezas y/o «ajustable» (KitService rechaza con 422 cambiar la composición de un kit de oferta ya usado).</summary>
    private async Task UpdateKitCoreAsync(Guid productPublicId, OfferKitUpdateRequest req, CancellationToken ct)
    {
        try
        {
            await db.RunInTransactionAsync(async ct2 =>
            {
                if (req.Name is not null) await products.UpdateAsync(productPublicId, new ProductPatchRequest(Name: req.Name), ct2);
                if (req.Components is not null || req.Adjustable is not null)
                {
                    var components = req.Components ?? (await kits.GetAsync(productPublicId, ct2)).Components
                        .Select(c => new KitComponentRequest(c.ProductPublicId, c.Quantity, c.NotSubstitutable)).ToList();
                    await kits.SetAsync(productPublicId, new KitSetRequest(true, req.Adjustable, components), ct2);
                }
            }, ct);
        }
        catch
        {
            db.ChangeTracker.Clear();
            throw;
        }
    }

    /// <summary>Lote 231: el uso de cada kit de oferta en las ofertas: el último uso (y su oferta), en cuántas ofertas activas está hoy y si alguna vez se usó.</summary>
    private sealed record KitUsage(OfferKitUse? Last, Guid? LastOfferPublicId, int OfferCount, bool EverUsed);

    private async Task<Dictionary<int, KitUsage>> UsageAsync(IReadOnlyCollection<int> productIds, CancellationToken ct)
    {
        var ids = productIds.Distinct().ToList();
        var rows = await (from i in db.Set<OfferItem>().AsNoTracking()
                          join o in db.Set<Offer>().AsNoTracking() on i.OfferId equals o.OfferId
                          where ids.Contains(i.ProductId)
                          select new { i.ProductId, i.OfferItemId, i.OfferId, o.Name, o.PublicId, i.Price, ItemActive = i.IsActive, OfferActive = o.IsActive }).ToListAsync(ct);
        var publicIds = rows.GroupBy(r => r.OfferId).ToDictionary(g => g.Key, g => g.First().PublicId);
        return rows.GroupBy(r => r.ProductId).ToDictionary(g => g.Key, g =>
        {
            var last = OfferKitRules.LastUse(g.Select(r => new OfferKitUse(r.OfferItemId, r.OfferId, r.Name, r.Price, r.ItemActive, r.OfferActive)));
            return new KitUsage(last, last is null ? null : publicIds[last.OfferId], g.Where(r => r.ItemActive && r.OfferActive).Select(r => r.OfferId).Distinct().Count(), true);
        });
    }

    private async Task<IReadOnlyList<OfferKitLibraryItemDto>> ToLibraryDtosAsync(IReadOnlyList<Product> rows, CancellationToken ct)
    {
        if (rows.Count == 0) return Array.Empty<OfferKitLibraryItemDto>();
        var ids = rows.Select(p => p.ProductId).ToList();
        var pieces = (await (from c in db.Set<ProductKitComponent>().AsNoTracking()
                             join p in db.Set<Product>().AsNoTracking() on c.ComponentProductId equals p.ProductId
                             where ids.Contains(c.KitProductId)
                             select new { c.KitProductId, c.ProductKitComponentId, p.PublicId, p.Sku, p.Name, c.Quantity, c.SortOrder, p.IsActive, c.NotSubstitutable }).ToListAsync(ct))
            .GroupBy(r => r.KitProductId)
            .ToDictionary(g => g.Key, g => (IReadOnlyList<KitComponentDto>)g.OrderBy(r => r.SortOrder).ThenBy(r => r.ProductKitComponentId)
                .Select(r => new KitComponentDto(r.PublicId, r.Sku, r.Name, r.Quantity, r.SortOrder, r.IsActive, r.NotSubstitutable)).ToList());
        var usage = await UsageAsync(ids, ct);
        var inOrders = (await db.Set<SalesOrderLine>().AsNoTracking().Where(l => ids.Contains(l.ProductId)).Select(l => l.ProductId).Distinct().ToListAsync(ct)).ToHashSet();
        var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        var images = await PriceListQueries.ProductImagesAsync(db, rows, kitTypeId, ct);
        var filePublic = await PriceListQueries.FilePublicIdsAsync(db, images.Values, ct);
        return rows.Select(p =>
        {
            var u = usage.GetValueOrDefault(p.ProductId);
            return new OfferKitLibraryItemDto(p.PublicId, p.Sku, p.Name, p.Brand, p.ProductCategoryId, p.KitAdjustable, p.IsActive, p.SalePrice,
                images.GetValueOrDefault(p.ProductId) is int f && filePublic.TryGetValue(f, out var g) ? g : null,
                pieces.GetValueOrDefault(p.ProductId) ?? Array.Empty<KitComponentDto>(), u?.Last?.Price, u?.LastOfferPublicId, u?.Last?.OfferName, u?.OfferCount ?? 0,
                (u?.EverUsed ?? false) || inOrders.Contains(p.ProductId));
        }).ToList();
    }

    // ---------------------------------------------------------------- piezas

    private static NotFoundException NotFound() => new(OfferRules.NotFound, feminine: true);

    /// <summary>«Cadena no encontrada.» (= ClientChainRules.NotFound).</summary>
    private static NotFoundException ChainNotFound() => new("Cadena", feminine: true);

    /// <summary>
    /// Lote 247 — el público que pide el cuerpo: audienceMode normalizado (400 si es desconocido), o el que equivale a appliesToAll si solo viene ese (true = ALL,
    /// false = INCLUDE); null = no pide cambio. Si vienen los dos y no coinciden, 400 AudienceConflict en «audienceMode» (DECISIÓN 24).
    /// </summary>
    private static string? RequestedAudience(OfferRequest req)
    {
        var (mode, error) = OfferAudienceModes.Normalize(req.AudienceMode);
        if (error is not null) throw new ValidationException("audienceMode", error);
        if (mode is not null && req.AppliesToAll is bool all && all != (mode == OfferAudienceModes.All))
            throw new ValidationException("audienceMode", OfferRules.AudienceConflict);
        return mode ?? (req.AppliesToAll is bool a ? OfferAudienceModes.FromAppliesToAll(a) : null);
    }

    private static bool InEffect(Offer o, DateOnly today) => o.IsActive && o.IsPublished && PriceListRules.InEffect(o.ValidFrom, o.ValidTo, today);

    private static OfferItem RequireItem(Offer offer, int itemId)
        => offer.Items.FirstOrDefault(i => i.OfferItemId == itemId && i.IsActive) ?? throw new NotFoundException(OfferRules.ItemNotFound);

    private async Task<int> AttachAsync(int offerId, string? fileName, byte[] bytes, CancellationToken ct)
    {
        var file = await files.AttachAsync(OfferCodes.EntityType, offerId, StoredFileCodes.KindDocument, fileName, null, bytes, ct, enforceOwnerWrite: false);
        return await db.Set<StoredFile>().AsNoTracking().Where(f => f.PublicId == file.PublicId).Select(f => f.StoredFileId).FirstAsync(ct);
    }

    /// <summary>Carga la oferta (con renglones, clientes y cadenas) para cambiarla, aplica el cambio y guarda. Una oferta desactivada no se cambia (salvo reactivarla).</summary>
    private async Task<OfferDto> MutateAsync(Guid publicId, Action<Offer> change, CancellationToken ct, bool allowInactive = false)
    {
        try
        {
            await db.RunInTransactionAsync(async ct2 =>
            {
                var offer = await db.Set<Offer>().AsTracking().Include(o => o.Items).Include(o => o.Clients).Include(o => o.Chains)
                    .FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
                if (!offer.IsActive && !allowInactive) throw new StatusRuleException(OfferRules.Inactive);
                change(offer);
                offer.UpdatedAtUtc = DateTime.UtcNow;
                offer.UpdatedBy = tenant.UserId;
                await db.SaveGuardedAsync(OfferRules.Concurrency, ct2);
            }, ct);
        }
        catch
        {
            db.ChangeTracker.Clear();   // el cambio rechazado no se queda pendiente para el próximo guardado del mismo contexto
            throw;
        }
        return await GetAsync(publicId, ct);
    }

    /// <summary>La oferta vista por las reglas puras: solo renglones, clientes y cadenas activos (Lote 247: con su público).</summary>
    internal static OfferView View(Offer o) => new(o.OfferId, o.Name, o.IsPublished, o.IsActive, o.AppliesToAll, o.ValidFrom, o.ValidTo,
        o.Clients.Where(c => c.IsActive).Select(c => c.ClientId).ToList(),
        o.Items.Where(i => i.IsActive).Select(i => new OfferItemView(i.ProductId, i.Price, i.ImageFileId, PackPrice.Of(i.PackQty, i.PackPrice), i.PackOnly)).ToList(),
        o.AudienceMode, o.Chains.Where(c => c.IsActive).Select(c => c.ChainId).Distinct().ToList());

    private async Task<OfferDto> ToDtoAsync(Offer offer, CancellationToken ct)
    {
        var today = clock.Today;
        var items = offer.Items.Where(i => i.IsActive).ToList();
        var productIds = items.Select(i => i.ProductId).Distinct().ToList();
        var prods = await db.Set<Product>().AsNoTracking().Where(p => productIds.Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, ct);
        var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        var productImages = await PriceListQueries.ProductImagesAsync(db, prods.Values, kitTypeId, ct);
        var effective = items.ToDictionary(i => i.OfferItemId, i => ProductImageRules.Resolve(i.ImageFileId, productImages.GetValueOrDefault(i.ProductId), false, null));
        var filePublic = await PriceListQueries.FilePublicIdsAsync(db, items.Select(i => i.ImageFileId).Concat(effective.Values).Append(offer.ImageFileId), ct);

        // el precio de la lista general vigente (en la fecha en que la oferta empieza a valer, o hoy si ya empezó), para comparar y avisar
        var refDate = offer.ValidFrom > today ? offer.ValidFrom : today;
        var generalLists = productIds.Count == 0 ? Array.Empty<PriceListView>() : await PriceListQueries.InEffectAsync(db, null, refDate, productIds, ct);
        var general = productIds.ToDictionary(id => id, id => PriceListRules.Resolve(id, null, refDate, generalLists, null) is { Source: PriceSources.GeneralList } r ? r.Price : null);

        var kitDtos = new Dictionary<int, KitDto>();
        foreach (var p in prods.Values.Where(p => p.IsOfferKit))   // Lote 231: kits de oferta (de la biblioteca)
            kitDtos[p.ProductId] = await kits.GetAsync(p.PublicId, ct);

        // 2026-12-23: el departamento (categoría raíz) y la ruta de cada producto, para agrupar el shopper
        var categories = items.Count == 0 ? new List<ProductCategory>() : await db.Set<ProductCategory>().AsNoTracking().ToListAsync(ct);
        var parents = categories.ToDictionary(c => c.ProductCategoryId, c => c.ParentId);
        var categoryNames = categories.ToDictionary(c => c.ProductCategoryId, c => c.Name);

        var itemDtos = items.Where(i => prods.ContainsKey(i.ProductId)).Select(i =>
        {
            var p = prods[i.ProductId];
            var isKit = kitTypeId is not null && p.ProductTypeLookupId == kitTypeId;
            var chain = OfferFlyerRules.CategoryChain(p.ProductCategoryId, parents);
            var pack = PackPrice.Of(i.PackQty, i.PackPrice);   // 2026-12-30
            return new OfferItemDto(i.OfferItemId, p.PublicId, p.Sku, p.Name, p.Brand, isKit, p.IsOfferKit, isKit && p.KitAdjustable, i.Price, p.SalePrice,
                general.GetValueOrDefault(i.ProductId), i.ImageFileId is int fid && filePublic.TryGetValue(fid, out var g) ? g : null,
                effective[i.OfferItemId] is int eid && filePublic.TryGetValue(eid, out var ge) ? ge : null, p.IsActive, kitDtos.GetValueOrDefault(p.ProductId),
                i.PriceText, i.FinePrint, i.Highlight, chain.Count > 0 ? chain[0] : null, chain.Count > 0 ? categoryNames[chain[0]] : null,
                chain.Count > 0 ? string.Join(OfferFlyerCodes.PathSeparator, chain.Select(c => categoryNames[c])) : null,
                pack?.Qty, pack?.Price, i.PackOnly, pack is null ? null : PackPriceRules.RegularPrice(i.Price, pack.Qty), pack is null ? null : PackPriceRules.PercentOf(i.Price, pack));
        }).OrderBy(i => i.IsOfferKit ? 0 : 1).ThenBy(i => i.Brand ?? "￿", StringComparer.OrdinalIgnoreCase).ThenBy(i => i.Sku, StringComparer.OrdinalIgnoreCase).ToList();

        var warnings = await WarningsAsync(offer, prods, general, ct);

        var clientIds = offer.Clients.Where(c => c.IsActive).Select(c => c.ClientId).Distinct().ToList();
        var clients = await db.Set<Client>().AsNoTracking().Where(c => clientIds.Contains(c.ClientId)).Select(c => new { c.ClientId, c.PublicId, c.Code, c.Name }).ToListAsync(ct);
        var userIds = new[] { offer.CreatedBy, offer.UpdatedBy }.Where(u => u is not null).Select(u => u!.Value).Distinct().ToList();
        var users = userIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName ?? u.Email ?? string.Empty, ct);
        var clientDtos = clients.OrderBy(c => c.Name, StringComparer.OrdinalIgnoreCase).Select(c => new OfferClientDto(c.PublicId, c.Code, c.Name)).ToList();

        // Lote 247: las cadenas incluidas o excluidas, con su estado y sus clientes activos
        var chainIds = offer.Chains.Where(c => c.IsActive).Select(c => c.ChainId).Distinct().ToList();
        var chainRefs = await ClientChainQueries.ChainsByIdAsync(db, chainIds, ct);
        var chainCounts = chainIds.Count == 0 ? new Dictionary<int, int>()
            : (await db.Clients.AsNoTracking().Where(c => c.IsActive && c.ChainId != null && chainIds.Contains(c.ChainId.Value)).Select(c => c.ChainId!.Value).ToListAsync(ct))
                .GroupBy(id => id).ToDictionary(g => g.Key, g => g.Count());
        var chainDtos = chainRefs.Values.OrderBy(c => c.Name, StringComparer.OrdinalIgnoreCase)
            .Select(c => new OfferChainDto(c.PublicId, c.Name, c.IsActive, chainCounts.GetValueOrDefault(c.Id))).ToList();

        return new OfferDto(offer.PublicId, offer.Name, offer.ValidFrom, offer.ValidTo, offer.ValidTo is not null, OfferRules.RangeText(offer.ValidFrom, offer.ValidTo),
            offer.IsPublished, PriceListRules.StateOf(offer.IsPublished, offer.ValidFrom, offer.ValidTo, today), InEffect(offer, today), offer.AppliesToAll, offer.Notes,
            offer.ImageFileId is int img && filePublic.TryGetValue(img, out var gi) ? gi : null, offer.IsActive, itemDtos, clientDtos, warnings,
            offer.CreatedAtUtc, offer.CreatedBy is int cb ? users.GetValueOrDefault(cb) : null, offer.UpdatedAtUtc, offer.UpdatedBy is int ub ? users.GetValueOrDefault(ub) : null,
            offer.AudienceMode, chainDtos, offer.FinePrint, offer.FlyerTitle);
    }

    /// <summary>
    /// Los avisos de la oferta (no son errores): otra oferta publicada y activa, en fechas y clientes que se cruzan, con el mismo producto igual o más barato
    /// (CHEAPER_OFFER), y los renglones más caros que la lista general (OFFER_ABOVE_GENERAL). Lote 247: el cruce de públicos considera cadenas y exclusiones, con el
    /// mapa cliente → cadena ACTIVA (una cadena desactivada no acerca a sus clientes).
    /// </summary>
    private async Task<IReadOnlyList<OfferWarningDto>> WarningsAsync(Offer offer, IReadOnlyDictionary<int, Product> prods, IReadOnlyDictionary<int, decimal?> general, CancellationToken ct)
    {
        var result = new List<OfferWarningDto>();
        var mine = View(offer);
        if (mine.Items.Count == 0) return result;
        var productIds = mine.Items.Select(i => i.ProductId).ToList();
        var query = db.Set<Offer>().AsNoTracking()
            .Where(o => o.OfferId != offer.OfferId && o.IsActive && o.IsPublished && (o.ValidTo == null || o.ValidTo >= offer.ValidFrom)
                        && db.Set<OfferItem>().Any(i => i.OfferId == o.OfferId && i.IsActive && productIds.Contains(i.ProductId)));
        if (offer.ValidTo is DateOnly to) query = query.Where(o => o.ValidFrom <= to);
        var others = await query.Include(o => o.Items).Include(o => o.Clients).Include(o => o.Chains).ToListAsync(ct);
        var publicIds = others.ToDictionary(o => o.OfferId, o => o.PublicId);
        var views = others.Select(View).ToList();
        var clientIds = mine.ClientIds.Concat(views.SelectMany(v => v.ClientIds)).Distinct().ToList();
        var chainOfClient = await ClientChainQueries.ActiveClientChainMapAsync(db, clientIds, ct);
        foreach (var o in OfferRules.FindCheaperOverlaps(mine, views, chainOfClient))
        {
            if (!prods.TryGetValue(o.ProductId, out var p)) continue;
            result.Add(new OfferWarningDto(PriceNoticeCodes.CheaperOffer, OfferRules.CheaperOfferMessage(p.Sku, o), p.PublicId, p.Sku, publicIds.GetValueOrDefault(o.OtherOfferId),
                o.OtherName, o.OtherPrice));
        }
        foreach (var i in mine.Items)
        {
            if (general.GetValueOrDefault(i.ProductId) is not decimal g || i.Price <= g || !prods.TryGetValue(i.ProductId, out var p)) continue;
            result.Add(new OfferWarningDto(PriceNoticeCodes.OfferAboveGeneral, OfferRules.AboveGeneralMessage(p.Sku, i.Price, g), p.PublicId, p.Sku, null, null, g));
        }
        result.AddRange(await PackLosesToListsAsync(offer, mine, prods, ct));
        foreach (var byProduct in (await OwnPriceOwnersAsync(offer, mine, productIds, ct)).GroupBy(o => o.ProductId))
        {
            if (!prods.TryGetValue(byProduct.Key, out var p)) continue;
            var owners = byProduct.OrderBy(o => o.Owner.OwnerName, StringComparer.OrdinalIgnoreCase).Select(o => o.Owner).ToList();
            result.Add(new OfferWarningDto(PriceNoticeCodes.OwnPricePolicy, OfferRules.OwnPricePolicyMessage(p.Sku, owners.Select(o => o.OwnerName).ToList()), p.PublicId, p.Sku,
                null, null, null, owners));
        }
        return result;
    }

    /// <summary>
    /// 2026-12-30 (5.5.1 de docs/empaques-y-venta-por-paquete-diseno.md) — el precio que se compara es el de la UNIDAD: los renglones con precio por paquete cuya unidad no le gana a
    /// una lista activa, publicada, con fechas que se cruzan con lo que le queda a la oferta y de alguien a quien la oferta alcanza, aunque por paquete saldrían más baratos. A
    /// igual precio también gana la lista del cliente o de la cadena (no la general).
    /// </summary>
    private async Task<List<OfferWarningDto>> PackLosesToListsAsync(Offer offer, OfferView mine, IReadOnlyDictionary<int, Product> prods, CancellationToken ct)
    {
        var result = new List<OfferWarningDto>();
        var packed = mine.Items.Where(i => i.Pack is not null).ToDictionary(i => i.ProductId);
        var start = offer.ValidFrom > clock.Today ? offer.ValidFrom : clock.Today;
        if (packed.Count == 0 || (offer.ValidTo is DateOnly end && end < start)) return result;
        var ids = packed.Keys.ToList();
        var query = from l in db.Set<PriceList>().AsNoTracking()
                    join i in db.Set<PriceListItem>().AsNoTracking() on l.PriceListId equals i.PriceListId
                    where l.IsActive && l.IsPublished && (l.ValidTo == null || l.ValidTo >= start) && i.IsActive && ids.Contains(i.ProductId)
                    select new { l.PriceListId, l.PublicId, l.Name, l.AppliesToAll, l.ValidFrom, i.ProductId, i.Price };
        if (offer.ValidTo is DateOnly to) query = query.Where(x => x.ValidFrom <= to);
        var rows = (await query.ToListAsync(ct)).Where(x => packed[x.ProductId] is { } i && (x.Price < i.Price || (x.Price == i.Price && !x.AppliesToAll)) && i.Pack!.Price / i.Pack.Qty < x.Price).ToList();
        if (rows.Count == 0) return result;
        // a quién alcanza cada lista que no es general: solo cuentan las de alguien a quien le aplica la oferta
        var listIds = rows.Where(r => !r.AppliesToAll).Select(r => r.PriceListId).Distinct().ToList();
        var clients = await db.Set<PriceListClient>().AsNoTracking().Where(c => listIds.Contains(c.PriceListId) && c.IsActive).Select(c => new { c.PriceListId, c.ClientId }).ToListAsync(ct);
        var chains = await db.Set<PriceListChain>().AsNoTracking().Where(c => listIds.Contains(c.PriceListId) && c.IsActive).Select(c => new { c.PriceListId, c.ChainId }).ToListAsync(ct);
        var chainOf = await ClientChainQueries.ActiveClientChainMapAsync(db, clients.Select(c => c.ClientId).Concat(mine.ClientIds).Distinct().ToList(), ct);
        int? ChainOf(int client) => chainOf.TryGetValue(client, out var ch) ? ch : null;
        var named = mine.Mode == OfferAudienceModes.Include ? mine.ClientIds.Select(ChainOf).OfType<int>().ToHashSet() : new HashSet<int>();
        var reached = clients.Where(c => OfferRules.AppliesTo(mine, c.ClientId, ChainOf(c.ClientId))).Select(c => c.PriceListId)
            .Concat(chains.Where(c => OfferRules.AppliesTo(mine, null, c.ChainId) || named.Contains(c.ChainId)).Select(c => c.PriceListId)).ToHashSet();
        foreach (var g in rows.Where(r => r.AppliesToAll || reached.Contains(r.PriceListId)).GroupBy(r => r.ProductId))
        {
            if (!prods.TryGetValue(g.Key, out var p)) continue;
            var lists = g.OrderBy(x => x.Price).ThenBy(x => x.Name, StringComparer.OrdinalIgnoreCase).Select(x => new OfferWarningListDto(x.PublicId, x.Name, x.AppliesToAll, x.Price)).ToList();
            var item = packed[g.Key];
            result.Add(new OfferWarningDto(PriceNoticeCodes.OfferPackLosesToList, OfferRules.PackLosesToListMessage(p.Sku, item.Price, item.Pack!, lists.Select(l => (l.Name, l.Price)).ToList()),
                p.PublicId, p.Sku, null, null, lists[0].Price, Lists: lists));
        }
        return result;
    }

    /// <summary>
    /// 2026-12-30 (4.5 de docs/empaques-y-venta-por-paquete-diseno.md, caso P10) — a quién NO le aplica la oferta en cada producto: los clientes y cadenas activos en «precio
    /// propio» (PricePolicy OWN) que la oferta alcanza y que tienen el producto en una lista suya activa, publicada y con fechas que se cruzan con lo que le queda a la oferta.
    /// Una cadena cuenta también si la oferta nombra a un cliente suyo. Con varias listas, el precio más bajo (el que se cobra).
    /// </summary>
    private async Task<List<(int ProductId, OfferOwnPriceOwnerDto Owner)>> OwnPriceOwnersAsync(Offer offer, OfferView mine, IReadOnlyCollection<int> productIds, CancellationToken ct)
    {
        var start = offer.ValidFrom > clock.Today ? offer.ValidFrom : clock.Today;
        if (offer.ValidTo is DateOnly end && end < start) return new();   // ya venció: no aplica a nadie
        const string own = PricePolicyCodes.Own;
        var items = from l in db.Set<PriceList>().AsNoTracking()
                    join i in db.Set<PriceListItem>().AsNoTracking() on l.PriceListId equals i.PriceListId
                    where l.IsActive && l.IsPublished && !l.AppliesToAll && (l.ValidTo == null || l.ValidTo >= start) && i.IsActive && productIds.Contains(i.ProductId)
                    select new { l.PriceListId, l.ValidFrom, i.ProductId, i.Price };
        if (offer.ValidTo is DateOnly to) items = items.Where(x => x.ValidFrom <= to);
        var clients = await (from x in items
                             join m in db.Set<PriceListClient>().AsNoTracking() on x.PriceListId equals m.PriceListId
                             join c in db.Clients.AsNoTracking() on m.ClientId equals c.ClientId
                             where m.IsActive && c.IsActive && c.PricePolicy == own
                             select new { x.ProductId, x.Price, Id = c.ClientId, c.PublicId, c.Name }).ToListAsync(ct);
        var chains = await (from x in items
                            join m in db.Set<PriceListChain>().AsNoTracking() on x.PriceListId equals m.PriceListId
                            join c in db.Set<ClientChain>().AsNoTracking() on m.ChainId equals c.ClientChainId
                            where m.IsActive && c.IsActive && c.PricePolicy == own
                            select new { x.ProductId, x.Price, Id = c.ClientChainId, c.PublicId, c.Name }).ToListAsync(ct);
        if (clients.Count == 0 && chains.Count == 0) return new();
        var chainOf = await ClientChainQueries.ActiveClientChainMapAsync(db, clients.Select(c => c.Id).Concat(mine.ClientIds).Distinct().ToList(), ct);
        int? ChainOf(int client) => chainOf.TryGetValue(client, out var ch) ? ch : null;
        var namedChains = mine.Mode == OfferAudienceModes.Include ? mine.ClientIds.Select(ChainOf).OfType<int>().ToHashSet() : new HashSet<int>();
        var result = new List<(int ProductId, OfferOwnPriceOwnerDto Owner)>();
        foreach (var g in clients.Where(c => OfferRules.AppliesTo(mine, c.Id, ChainOf(c.Id))).GroupBy(c => (c.ProductId, c.Id)))
            result.Add((g.Key.ProductId, new OfferOwnPriceOwnerDto(SpecialPriceOwnerKinds.Client, g.First().PublicId, g.First().Name, g.Min(x => x.Price))));
        foreach (var g in chains.Where(c => OfferRules.AppliesTo(mine, null, c.Id) || namedChains.Contains(c.Id)).GroupBy(c => (c.ProductId, c.Id)))
            result.Add((g.Key.ProductId, new OfferOwnPriceOwnerDto(SpecialPriceOwnerKinds.Chain, g.First().PublicId, g.First().Name, g.Min(x => x.Price))));
        return result;
    }
}
