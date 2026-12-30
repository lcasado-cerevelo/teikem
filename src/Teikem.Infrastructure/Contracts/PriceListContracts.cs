namespace Teikem.Infrastructure.Contracts;

// ---------------------------------------------------------------- Lote 221 — listas de precios y ofertas

/// <summary>Alta o edición (PATCH: lo que no viene no cambia) de una lista de precios. ClearValidTo quita la fecha «hasta» (sin fin).</summary>
public sealed record PriceListRequest(string? Name = null, DateOnly? ValidFrom = null, DateOnly? ValidTo = null, bool? ClearValidTo = null, bool? AppliesToAll = null,
    string? Notes = null);

/// <summary>Un renglón a agregar o cambiar: el producto o kit y su precio.</summary>
/// <remarks>2026-12-30: SellByPack = «Se vende solo por paquete» a este precio y SalePackQty = unidades del paquete (obligatoria y &gt; 0 con la casilla). Lo que no viene no
/// cambia; un renglón nuevo sin SellByPack se vende suelto; SellByPack false borra la cantidad.</remarks>
public sealed record PriceListItemRequest(Guid? ProductPublicId = null, decimal? Price = null, bool? SellByPack = null, decimal? SalePackQty = null);

/// <summary>Renglones a agregar o cambiar (si el producto ya está en la lista, se le cambia el precio). Los que no vienen no se tocan.</summary>
public sealed record PriceListItemsRequest(IReadOnlyList<PriceListItemRequest>? Items = null);

/// <summary>Cambiar el precio de un renglón y (2026-12-30) su regla de paquete: al menos un dato; lo que no viene no cambia.</summary>
public sealed record PriceListItemPriceRequest(decimal? Price = null, bool? SellByPack = null, decimal? SalePackQty = null);

/// <summary>Clientes a agregar a una lista que no es general (los que ya están se ignoran).</summary>
public sealed record PriceListClientsRequest(IReadOnlyList<Guid>? ClientPublicIds = null);

/// <summary>Lote 247 — cadenas a agregar a una lista que no es general (las que ya están se ignoran; máximo 500 por lista).</summary>
public sealed record PriceListChainsRequest(IReadOnlyList<Guid>? ChainPublicIds = null);

/// <summary>Lote 247 — una cadena de la lista: alcanza a sus clientes mientras esté activa (IsActive = la cadena).</summary>
public sealed record PriceListChainDto(Guid ChainPublicId, string Name, bool IsActive, int ClientCount);

/// <summary>
/// Lote 247 — aviso de la lista (no es error): SPECIAL_ABOVE_GENERAL = un precio de la lista dedicada sale más caro que la lista general vigente (se cobra el más
/// bajo). Message = el texto para mostrar (PriceListRules.SpecialAboveGeneral). 2026-12-30: OWN_ABOVE_GENERAL = lo mismo, pero el dueño está en «precio propio»
/// (pricePolicy OWN) y se cobra el especial.
/// </summary>
public sealed record PriceListWarningDto(string Code, string Message, Guid ProductPublicId, string Sku, decimal Price, decimal? GeneralListPrice);

/// <summary>
/// Una lista en la lista de listas. State = DRAFT (borrador), SCHEDULED (publicada, empieza más adelante), ACTIVE (vigente hoy) o EXPIRED (vencida); sale de IsPublished
/// y de las fechas.
/// </summary>
/// <remarks>Lote 247: ChainCount = cadenas de la lista; SpecialOwnerKind = CLIENT / CHAIN si es un precio especial (lista dedicada; null = lista normal) y su dueño.</remarks>
public sealed record PriceListListItemDto(Guid PublicId, string Name, DateOnly ValidFrom, DateOnly? ValidTo, bool IsPublished, string State, bool AppliesToAll,
    int ItemCount, int ClientCount, bool IsActive, DateTime CreatedAtUtc, DateTime? UpdatedAtUtc,
    int ChainCount = 0, string? SpecialOwnerKind = null, string? SpecialOwnerName = null);

/// <summary>
/// Renglón: el producto o kit, su precio de lista (el de venta del producto, para comparar) y la foto opcional. Lote 229: IsPromotion ya no se usa (siempre false: las
/// ofertas son /offers); EffectiveImagePublicId = la foto que se muestra (renglón → producto → primera pieza con foto si es kit).
/// </summary>
/// <remarks>Lote 247: GeneralListPrice = el precio del producto en la lista general vigente hoy (para comparar; null = no está en ninguna).</remarks>
public sealed record PriceListItemDto(int Id, Guid ProductPublicId, string Sku, string ProductName, string? Brand, bool IsKit, bool IsPromotion, decimal Price,
    decimal? ProductSalePrice, Guid? ImagePublicId, bool ProductIsActive, Guid? EffectiveImagePublicId = null, decimal? GeneralListPrice = null,
    bool SellByPack = false, decimal? SalePackQty = null);   // 2026-12-30: la regla de paquete de este precio (SalePackQty null = se vende suelto)

public sealed record PriceListClientDto(Guid ClientPublicId, string Code, string Name);

/// <remarks>
/// Lote 247: Chains = las cadenas de la lista; SpecialOwnerKind (CLIENT / CHAIN), SpecialOwnerPublicId y SpecialOwnerName = el dueño si es un precio especial (lista
/// dedicada: nombre, fechas y a quién aplica se cambian en «Precios especiales» de su ficha); Warnings = avisos (SPECIAL_ABOVE_GENERAL).
/// </remarks>
public sealed record PriceListDto(Guid PublicId, string Name, DateOnly ValidFrom, DateOnly? ValidTo, bool IsPublished, string State, bool AppliesToAll, string? Notes,
    bool IsActive, IReadOnlyList<PriceListItemDto> Items, IReadOnlyList<PriceListClientDto> Clients, DateTime CreatedAtUtc, string? CreatedByName,
    DateTime? UpdatedAtUtc, string? UpdatedByName,
    IReadOnlyList<PriceListChainDto>? Chains = null, string? SpecialOwnerKind = null, Guid? SpecialOwnerPublicId = null, string? SpecialOwnerName = null,
    IReadOnlyList<PriceListWarningDto>? Warnings = null);

/// <summary>La oferta de un kit: vigencia (opcional en ambos lados) y la marca «es promoción». Todo se reemplaza (null = sin esa fecha).</summary>
public sealed record ProductPromoRequest(bool? IsPromotion = null, DateOnly? PromoFrom = null, DateOnly? PromoTo = null);

/// <summary>
/// La oferta de un producto: si es kit, si es promoción, su vigencia, su foto y si se puede vender hoy (InEffect). Price = el precio de venta del kit (el de la lista
/// sale al pedir, por cliente).
/// </summary>
public sealed record ProductPromoDto(Guid ProductPublicId, string Sku, string Name, string? Brand, bool IsKit, bool IsActive, bool IsPromotion, DateOnly? PromoFrom,
    DateOnly? PromoTo, bool InEffect, Guid? ImagePublicId, decimal? SalePrice);

/// <summary>
/// Un producto o kit del catálogo del pedido con su precio ya resuelto para el cliente: PriceSource = OFFER (oferta vigente, Lote 229), CLIENT_LIST (lista del cliente),
/// CHAIN_LIST (lista de su cadena, Lote 247),
/// GENERAL_LIST (lista general), PRODUCT (precio de venta del producto) o NONE (no tiene precio: no se puede pedir sin sales.price).
/// Lote 229: ImagePublicId = la foto ya resuelta (renglón de la oferta o de la lista → producto → primera pieza con foto si es kit). IsPromotion = el producto está en
/// una oferta vigente que aplica al cliente (Offer* = esa oferta, la más barata; PromoFrom/PromoTo = sus fechas, por compatibilidad); OfferPrice = el precio de la
/// oferta (Price puede ser menor si el negociado gana); IsOfferKit = kit creado para la oferta; Notices = avisos de precio (dos ofertas, oferta más cara que la general).
/// </summary>
public sealed record SalesCatalogItemDto(Guid ProductPublicId, string Sku, string Name, string? Brand, bool IsKit, bool KitAdjustable, bool IsPromotion,
    DateOnly? PromoFrom, DateOnly? PromoTo, decimal? Price, string PriceSource, Guid? PriceListPublicId, string? PriceListName, decimal? SalePrice, Guid? ImagePublicId,
    Guid? OfferPublicId = null, string? OfferName = null, DateOnly? OfferValidFrom = null, DateOnly? OfferValidTo = null, decimal? OfferPrice = null,
    bool IsOfferKit = false, IReadOnlyList<SalesPriceNoticeDto>? Notices = null,
    // Lote 247: la cadena cuyo precio se aplicó (solo con PriceSource CHAIN_LIST; solo la web del personal la muestra)
    Guid? ChainPublicId = null, string? ChainName = null,
    // 2026-12-15 (requerimiento 6): si se vende SOLO por paquete, la cantidad va en múltiplos de PackQty (las pantallas saltan de a paquete con + / − y avisan antes de
    // mandar). SellByPack solo es true con PackQty > 0.
    // 2026-12-30: la regla viene YA RESUELTA para el cliente, de donde salió el precio (la lista o la oferta que ganó, o la ficha). Con SellByPack, PackQty son las
    // unidades del paquete de VENTA (= SalePackQty); si la oferta que ganó tiene precio por paquete, las de ESE paquete (PackPrice va lleno); si no, las del empaque de DESPACHO
    // (solo ayuda de captura).
    decimal? PackQty = null, bool SellByPack = false,
    // 2026-12-15 (requerimiento 7): MinPrice = el precio mínimo de la combinación producto + cliente (precio especial con «Permitir ajuste del vendedor»; null = sin
    // ajuste); PriceAdjustable = el vendedor puede bajar el precio de esa línea hasta MinPrice sin sales.price (el mínimo no pasa del precio resuelto). Solo con cliente.
    bool PriceAdjustable = false, decimal? MinPrice = null,
    decimal? SalePackQty = null,   // 2026-12-30: unidades del paquete de venta de la regla resuelta (null = se vende suelto)
    // 2026-12-30 (precio por paquete de la oferta que ganó): PackPrice = el precio TOTAL de un paquete de PackQty unidades (null = no hay precio por paquete, aunque PackQty venga
    // lleno como ayuda). Cada paquete completo va a PackPrice y las sueltas a Price; el renglón muestra Price por unidad y el ahorro como descuento. PackOnly = solo por paquete
    // (igual que SellByPack). Con un precio escrito a mano no aplica.
    decimal? PackPrice = null, bool PackOnly = false);

/// <summary>
/// Una marca del catálogo (Brand null = productos sin marca, al final): sus ofertas vigentes arriba (Lote 229: los renglones de las ofertas publicadas y vigentes que
/// aplican al cliente, kits de oferta incluidos; uno por producto) y la lista completa de la marca debajo (un producto normal en oferta sale también aquí, con el precio
/// resuelto; los kits de oferta solo arriba).
/// </summary>
public sealed record SalesCatalogBrandDto(string? Brand, IReadOnlyList<SalesCatalogItemDto> Offers, IReadOnlyList<SalesCatalogItemDto> Products);

/// <summary>El catálogo del pedido: por marca, a la fecha de hoy y con los precios del cliente (sin cliente: los de la lista general).</summary>
public sealed record SalesCatalogDto(Guid? ClientPublicId, DateOnly Date, IReadOnlyList<SalesCatalogBrandDto> Brands, bool PhotosEnabled = true)   // Lote 240: PhotosEnabled = la compañía maneja fotos (las apps no pintan recuadros de foto si es false)
{
    /// <summary>Lote 260 (solo con clientPublicId): el término de pago del perfil del cliente (código del catálogo PaymentTerm; null = sin término, se trata como contra entrega) y su etiqueta.</summary>
    public string? ClientPaymentTerm { get; init; }
    public string? ClientPaymentTermLabel { get; init; }

    /// <summary>
    /// Lote 260 (solo con clientPublicId): las formas de pago que se pueden escoger SIN el permiso sales.payment.loosen (iguales o más estrictas que la del perfil del
    /// cliente), ordenadas de más estricta a más flexible; la prellenada lleva IsPrefill. null sin cliente.
    /// </summary>
    public IReadOnlyList<SalesPaymentOptionDto>? AllowedPaymentOptions { get; init; }

    /// <summary>Lote 260 (solo con clientPublicId): TODAS las formas de pago, mismo orden; IsLooser = Lote 271: es DISTINTA de la del cliente (exige el permiso «Cambiar términos de pago» y un motivo; antes: más flexible).</summary>
    public IReadOnlyList<SalesPaymentOptionDto>? PaymentOptions { get; init; }

    /// <summary>Lote 260: quien pregunta tiene sales.payment.loosen (puede escoger cualquiera de PaymentOptions; las IsLooser piden el motivo).</summary>
    public bool CanLoosenPayment { get; init; }
}

/// <summary>
/// Lote 260 — una forma de pago que se puede escoger en el pedido: la forma (COD_CHECK, COD_CASH, COD_ACH, CREDIT, CONSIGNMENT) y, solo con CREDIT, el término (NET15…,
/// PK_BY_REP), con sus etiquetas en el idioma de la persona. IsPrefill = la que se prellena con el perfil del cliente; IsLooser = distinta de la del cliente (Lote 271; antes: más flexible).
/// </summary>
public sealed record SalesPaymentOptionDto(string Method, string? MethodLabel, string? Term, string? TermLabel, bool IsPrefill, bool IsLooser);
