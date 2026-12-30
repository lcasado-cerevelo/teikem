namespace Teikem.Infrastructure.Contracts;

// ---------------------------------------------------------------- Lote 229 — ofertas, kits de oferta, fotos del producto y avisos de precio

/// <summary>Alta o edición (PATCH: lo que no viene no cambia) de una oferta. ValidTo null = sin fecha de fin (la oferta no vence); ClearValidTo la quita al editar.</summary>
/// <remarks>
/// Lote 247: AudienceMode = ALL (todos), INCLUDE (solo los clientes y cadenas escogidos) o EXCLUDE (todos menos los escogidos). Con solo AppliesToAll se mapea como
/// antes (true = ALL, false = INCLUDE); si llegan los dos y no coinciden, 400 en «audienceMode».
/// 2026-12-23 (shopper): FinePrint = las letras pequeñas (al crear, sin dato = las de la compañía; "" = sin ellas) y FlyerTitle = el titular (sin él, el nombre de la
/// oferta). Al editar, "" los quita.
/// </remarks>
public sealed record OfferRequest(string? Name = null, DateOnly? ValidFrom = null, DateOnly? ValidTo = null, bool? ClearValidTo = null, bool? AppliesToAll = null,
    string? Notes = null, string? AudienceMode = null, string? FinePrint = null, string? FlyerTitle = null);

/// <summary>
/// Un renglón a agregar o cambiar: el producto o kit y su precio de oferta. Lote 231: con un kit de oferta de la biblioteca el precio puede omitirse si el kit ya se usó
/// en otra oferta: se pone el último precio con que se usó (OfferKitLibraryItemDto.LastPrice); si nunca se usó, el precio es obligatorio.
/// </summary>
/// <remarks>
/// 2026-12-23 (shopper): tres textos libres del renglón, que se imprimen tal cual: PriceText (junto al precio, «3 x $6» o «c/u»), FinePrint (letras pequeñas, con sus
/// saltos de línea) y Highlight (dato especial, como etiqueta).
/// En un renglón que ya estaba, lo que no viene se queda como está.
/// 2026-12-30 (precio por paquete): PackQty = unidades del paquete y PackPrice = su precio TOTAL (se guarda al centavo; no puede ser mayor que PackQty × Price); PackOnly = se
/// vende solo por paquete (exige el paquete). Sin PackQty ni PackPrice el renglón se vende suelto. ClearPack lo quita de un renglón que ya estaba. Un kit no lo lleva (400).
/// </remarks>
public sealed record OfferItemRequest(Guid? ProductPublicId = null, decimal? Price = null, string? PriceText = null, string? FinePrint = null, string? Highlight = null,
    decimal? PackQty = null, decimal? PackPrice = null, bool? PackOnly = null, bool? ClearPack = null);

/// <summary>Renglones a agregar o cambiar (si el producto ya está en la oferta, se le cambia el precio). Los que no vienen no se tocan.</summary>
public sealed record OfferItemsRequest(IReadOnlyList<OfferItemRequest>? Items = null);

/// <summary>Cambiar un renglón: el precio de oferta y (2026-12-23) lo que sale en el shopper. Lo que no viene no cambia; hay que mandar al menos un dato.</summary>
/// <remarks>PriceText, FinePrint (varias líneas) y Highlight son textos libres; "" quita el que se mande así. 2026-12-30: PackQty, PackPrice y PackOnly como en
/// OfferItemRequest; ClearPack = quitar el precio por paquete (vuelve a venderse suelto).</remarks>
public sealed record OfferItemPriceRequest(decimal? Price = null, string? PriceText = null, string? FinePrint = null, string? Highlight = null,
    decimal? PackQty = null, decimal? PackPrice = null, bool? PackOnly = null, bool? ClearPack = null);

/// <summary>2026-12-23 — las letras pequeñas que la compañía propone al crear una oferta (null = ninguna).</summary>
public sealed record OfferFlyerSettingsDto(string? FinePrintDefault);

/// <summary>Cambiar las letras pequeñas por omisión (vacío = quitarlas). Las ofertas que ya existen no cambian.</summary>
public sealed record OfferFlyerSettingsRequest(string? FinePrintDefault = null);

/// <summary>Clientes a agregar a una oferta que no es para todos (los que ya están se ignoran).</summary>
public sealed record OfferClientsRequest(IReadOnlyList<Guid>? ClientPublicIds = null);

/// <summary>Lote 247 — cadenas a incluir o excluir (según el público de la oferta; las que ya están se ignoran; máximo 500 por oferta).</summary>
public sealed record OfferChainsRequest(IReadOnlyList<Guid>? ChainPublicIds = null);

/// <summary>Lote 247 — una cadena incluida o excluida de la oferta (IsActive = la cadena; una inactiva no cuenta para los precios).</summary>
public sealed record OfferChainDto(Guid ChainPublicId, string Name, bool IsActive, int ClientCount);

/// <summary>
/// POST /offers/{id}/kits — crear un kit de oferta NUEVO y ponerlo en esta oferta: SKU y nombre, sus piezas (cantidad y «no sustituible») y su precio de oferta (el
/// renglón). Lote 231: el kit queda en la biblioteca de kits de oferta (otras ofertas lo pueden usar). Brand y CategoryId opcionales (sin categoría: la de la primera
/// pieza); SalePrice = el precio de venta del kit (opcional; por omisión, el de la oferta); Adjustable = «ajustable al pedir» (por omisión, no).
/// </summary>
public sealed record OfferKitRequest(string? Sku = null, string? Name = null, decimal? Price = null, IReadOnlyList<KitComponentRequest>? Components = null,
    string? Brand = null, int? CategoryId = null, decimal? SalePrice = null, bool? Adjustable = null);

/// <summary>
/// Cambiar un kit de oferta (PATCH /offers/kits/{kit} o PUT /offers/{id}/kits/{kit}): el nombre siempre; las piezas (si vienen, reemplazan a las anteriores) y
/// Adjustable solo mientras el kit no se haya usado en ninguna oferta ni pedido (si no, 422: se crea un kit nuevo). Mandar la misma composición no es un cambio.
/// </summary>
public sealed record OfferKitUpdateRequest(string? Name = null, IReadOnlyList<KitComponentRequest>? Components = null, bool? Adjustable = null);

/// <summary>
/// Lote 231 — POST /offers/kits: crear un kit de la biblioteca de kits de oferta (sin ponerlo en ninguna oferta): SKU, nombre y piezas (cantidad y «no sustituible»);
/// Adjustable (por omisión, no), Brand, CategoryId (sin categoría: la de la primera pieza) y SalePrice opcionales.
/// </summary>
public sealed record OfferKitLibraryRequest(string? Sku = null, string? Name = null, IReadOnlyList<KitComponentRequest>? Components = null, bool? Adjustable = null,
    string? Brand = null, int? CategoryId = null, decimal? SalePrice = null);

/// <summary>
/// Lote 231 — un kit de la biblioteca de kits de oferta: sus piezas, si es ajustable, la foto que se muestra, el ÚLTIMO uso (oferta y precio: el precio que se sugiere al
/// ponerlo en otra oferta), en cuántas ofertas está hoy (renglones activos de ofertas activas) y si su composición ya no se puede cambiar (CompositionLocked: ya se usó
/// en una oferta o en un pedido; cambiarla es crear un kit nuevo).
/// </summary>
public sealed record OfferKitLibraryItemDto(Guid ProductPublicId, string Sku, string Name, string? Brand, int? CategoryId, bool Adjustable, bool IsActive,
    decimal? SalePrice, Guid? EffectiveImagePublicId, IReadOnlyList<KitComponentDto> Components, decimal? LastPrice, Guid? LastOfferPublicId, string? LastOfferName,
    int OfferCount, bool CompositionLocked);

/// <summary>
/// Aviso al armar la oferta (no es error): CHEAPER_OFFER = otra oferta publicada, en fechas y clientes que se cruzan, trae el producto igual o más barato;
/// OFFER_ABOVE_GENERAL = el precio de oferta es más caro que la lista general vigente. En ambos casos al pedir gana el precio más bajo.
/// </summary>
/// <remarks>2026-12-30: OWN_PRICE_POLICY (uno por producto) = a los clientes y cadenas de OwnPriceOwners la oferta NO les aplica en ese producto: están en «precio propio»
/// (pricePolicy OWN) y lo tienen en su lista. OwnPriceOwners solo va con ese aviso (null en los demás).
/// OFFER_PACK_LOSES_TO_LIST (uno por producto) = el precio por unidad de la oferta no le gana al de una o más listas (Lists, de la más barata a la más cara; OtherPrice = la más
/// barata) aunque por paquete la oferta saldría más barata: con esas listas se cobra el de la lista, sin el paquete.</remarks>
public sealed record OfferWarningDto(string Code, string Message, Guid ProductPublicId, string Sku, Guid? OtherOfferPublicId, string? OtherOfferName, decimal? OtherPrice,
    IReadOnlyList<OfferOwnPriceOwnerDto>? OwnPriceOwners = null, IReadOnlyList<OfferWarningListDto>? Lists = null);

/// <summary>2026-12-30 — una lista de precios que le gana al precio por unidad de la oferta: su identificador, su nombre, si es la general y su precio.</summary>
public sealed record OfferWarningListDto(Guid PriceListPublicId, string Name, bool IsGeneral, decimal Price);

/// <summary>2026-12-30 — un cliente o cadena (OwnerKind CLIENT | CHAIN) que paga su precio propio en vez de la oferta, y el precio de su lista.</summary>
public sealed record OfferOwnPriceOwnerDto(string OwnerKind, Guid OwnerPublicId, string OwnerName, decimal Price);

/// <summary>
/// Una oferta en la lista de ofertas. HasEndDate = false → «sin fecha de fin» (ValidTo null: no vence); ValidityText la vigencia en palabras. State = DRAFT, SCHEDULED,
/// ACTIVE o EXPIRED (sale de IsPublished y de las fechas); InEffect = se aplica hoy (publicada, activa y vigente).
/// </summary>
/// <remarks>Lote 247: AudienceMode = ALL, INCLUDE o EXCLUDE; ChainCount = cadenas incluidas o excluidas.</remarks>
public sealed record OfferListItemDto(Guid PublicId, string Name, DateOnly ValidFrom, DateOnly? ValidTo, bool HasEndDate, string ValidityText, bool IsPublished,
    string State, bool InEffect, bool AppliesToAll, int ItemCount, int ClientCount, Guid? ImagePublicId, bool IsActive, DateTime CreatedAtUtc, DateTime? UpdatedAtUtc,
    string? AudienceMode = null, int ChainCount = 0);

/// <summary>
/// Renglón de la oferta. IsOfferKit = kit de oferta (de la biblioteca; Kit trae sus piezas). Lote 231: antes «creado para ESTA oferta»; ahora un mismo kit de oferta
/// puede estar en varias ofertas. ImagePublicId = la foto propia del renglón (null = no tiene);
/// EffectiveImagePublicId = la que se muestra (renglón → producto → primera pieza con foto si es kit). GeneralListPrice = el de la lista general vigente (para comparar).
/// </summary>
/// <remarks>2026-12-23 (shopper): PriceText, FinePrint y Highlight = los textos libres del renglón. DepartmentId / DepartmentName = la categoría raíz del producto
/// (Carnicería, Dairy…; null = sin categoría) y CategoryPath = la ruta («Carnicería › Res»).
/// 2026-12-30 (precio por paquete): PackQty, PackPrice (el total del paquete) y PackOnly; de solo lectura, PackRegularPrice = lo que costarían sueltas esas unidades
/// («sin descuento serían $6.00») y PackDiscountPct = el % real de descuento (16.67). Todo null y PackOnly = false si se vende suelto.</remarks>
public sealed record OfferItemDto(int Id, Guid ProductPublicId, string Sku, string ProductName, string? Brand, bool IsKit, bool IsOfferKit, bool KitAdjustable, decimal Price,
    decimal? ProductSalePrice, decimal? GeneralListPrice, Guid? ImagePublicId, Guid? EffectiveImagePublicId, bool ProductIsActive, KitDto? Kit,
    string? PriceText = null, string? FinePrint = null, string? Highlight = null, int? DepartmentId = null, string? DepartmentName = null, string? CategoryPath = null,
    decimal? PackQty = null, decimal? PackPrice = null, bool PackOnly = false, decimal? PackRegularPrice = null, decimal? PackDiscountPct = null);

public sealed record OfferClientDto(Guid ClientPublicId, string Code, string Name);

/// <summary>La oferta completa, con sus renglones, clientes y los avisos (Warnings) de choques con otras ofertas o con la lista general.</summary>
/// <remarks>Lote 247: AudienceMode = ALL, INCLUDE o EXCLUDE (Clients y Chains son los incluidos o los excluidos, según el público).</remarks>
public sealed record OfferDto(Guid PublicId, string Name, DateOnly ValidFrom, DateOnly? ValidTo, bool HasEndDate, string ValidityText, bool IsPublished, string State,
    bool InEffect, bool AppliesToAll, string? Notes, Guid? ImagePublicId, bool IsActive, IReadOnlyList<OfferItemDto> Items, IReadOnlyList<OfferClientDto> Clients,
    IReadOnlyList<OfferWarningDto> Warnings, DateTime CreatedAtUtc, string? CreatedByName, DateTime? UpdatedAtUtc, string? UpdatedByName,
    string? AudienceMode = null, IReadOnlyList<OfferChainDto>? Chains = null, string? FinePrint = null, string? FlyerTitle = null);

/// <summary>Respuesta de crear un kit para la oferta: el producto nuevo (ya en la biblioteca de kits de oferta) y la oferta como queda.</summary>
public sealed record OfferKitCreatedDto(Guid ProductPublicId, string Sku, OfferDto Offer);

/// <summary>
/// Aviso de precio de un producto (no es error): TWO_OFFERS (está en dos ofertas vigentes a la vez para el cliente: se aplica la más barata, Offer*) u
/// OFFER_ABOVE_GENERAL (la oferta sale más cara que la lista general: se aplica el precio más bajo). Message = el texto para mostrar.
/// </summary>
/// <remarks>Lote 247: SPECIAL_ABOVE_GENERAL (un precio especial más caro que la lista general: se aplica el de la lista general) trae la lista en PriceList*.
/// 2026-12-30: OWN_ABOVE_GENERAL trae lo mismo, pero el cliente (o su cadena) está en «precio propio» y se cobra el de su lista.</remarks>
public sealed record SalesPriceNoticeDto(string Code, string Message, Guid ProductPublicId, string Sku, Guid? OfferPublicId, string? OfferName,
    Guid? OtherOfferPublicId, string? OtherOfferName, Guid? PriceListPublicId = null, string? PriceListName = null,
    // Datos estructurados para que la web arme el texto en su idioma (Message queda en español como respaldo): Price = el precio de la oferta o del precio
    // especial, OtherPrice = el de la otra oferta o el de la lista general; PriceListIsSpecial = la lista es dedicada (dueño y fechas ISO).
    decimal? Price = null, decimal? OtherPrice = null, bool PriceListIsSpecial = false, string? PriceListOwnerName = null, DateOnly? PriceListValidFrom = null,
    DateOnly? PriceListValidTo = null);

/// <summary>
/// De dónde salió hoy el precio de un producto de la orden (solo en la respuesta de crear o editar el borrador con líneas): PriceSource = OFFER, CLIENT_LIST,
/// GENERAL_LIST, PRODUCT o NONE; la oferta o la lista; y los avisos.
/// </summary>
/// <remarks>Lote 247: PriceSource CHAIN_LIST = la lista de la cadena del cliente (ChainPublicId / ChainName).</remarks>
public sealed record SalesLinePriceDto(Guid ProductPublicId, string Sku, decimal? ResolvedPrice, string PriceSource, Guid? OfferPublicId, string? OfferName,
    Guid? PriceListPublicId, string? PriceListName, IReadOnlyList<SalesPriceNoticeDto> Notices, Guid? ChainPublicId = null, string? ChainName = null,
    bool SellByPack = false, decimal? SalePackQty = null,   // 2026-12-30: la regla de paquete de ese precio (null = se vende suelto)
    decimal? PackQty = null, decimal? PackPrice = null, bool PackOnly = false);   // 2026-12-30: el paquete de la oferta que ganó y su precio total (null = sin precio por paquete)

/// <summary>La foto del producto: la propia (ImagePublicId; null = no tiene) y la que se muestra (EffectiveImagePublicId: si es un kit sin foto, la de sus piezas).</summary>
public sealed record ProductImageDto(Guid ProductPublicId, string Sku, bool IsKit, Guid? ImagePublicId, Guid? EffectiveImagePublicId);
