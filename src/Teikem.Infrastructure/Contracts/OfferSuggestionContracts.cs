namespace Teikem.Infrastructure.Contracts;

// ---------------------------------------------------------------- 2026-12-23 — sugerencias de ofertas

/// <summary>
/// Un motivo con sus números (la pantalla arma la frase en su idioma). Type = OfferSuggestionTypes; Severity 1 a 3 (escalón del descuento). Según el tipo:
/// EXPIRING quantity, date, days · NO_MOVEMENT quantity, date y days (null = sin ventas en 12 meses) · OVERSTOCK quantity, units (venta mensual), months · SALES_DROP
/// units (30 días), previousUnits (promedio mensual anterior), percent · HIGH_MARGIN_SLOW percent, units (venta mensual) · NEW_NO_TRACTION date, days, clientCount ·
/// LAPSED_BUYERS clientCount, days (cada cuánto lo compraban) · INACTIVE_CLIENTS clientCount, days (sin pedir) · BOUGHT_TOGETHER partner…, orders de totalOrders, percent ·
/// LOW_PENETRATION groupKind (CHAIN o ROUTE), groupName, orders de totalOrders clientes lo compran, percent, clientCount (faltan) · SEASONAL date a dateTo (el año pasado),
/// units, previousUnits (lo normal), percent · REPEAT_OFFER offer…, date a dateTo, units, previousUnits, percent.
/// </summary>
public sealed record OfferSuggestionReasonDto(string Type, int Severity, decimal? Quantity, DateOnly? Date, DateOnly? DateTo, int? Days, decimal? Months, decimal? Units,
    decimal? PreviousUnits, decimal? Percent, int? ClientCount, int? Orders, int? TotalOrders, Guid? PartnerProductPublicId, string? PartnerSku, string? PartnerName,
    string? GroupKind, string? GroupName, Guid? OfferPublicId, string? OfferName);

/// <summary>Otra oferta que ya lleva el producto pero todavía no vale: DRAFT (borrador) o SCHEDULED (publicada, empieza después).</summary>
public sealed record OfferSuggestionOtherOfferDto(Guid PublicId, string Name, string State);

/// <summary>
/// Una fila = un producto con todos sus motivos. Department = la categoría raíz (Carnicería, Dairy…) y CategoryPath = la ruta completa («Carnicería › Res»); null = sin
/// categoría. Márgenes en % SOBRE EL COSTO. SuggestedPrice null = no se puede convertir: Blocker dice por qué (NO_PRICE sin precio, NO_COST sin costo, NO_ROOM sin espacio
/// para descontar). LimitedByFloor = el piso recortó el descuento. Targeted = la oferta es solo para ClientPublicIds (sus nombres están en OfferSuggestionListDto.Clients).
/// </summary>
public sealed record OfferSuggestionDto(Guid ProductPublicId, string Sku, string Name, string? Brand, int? DepartmentId, string? Department, int? CategoryId, string? CategoryPath,
    int Severity, IReadOnlyList<OfferSuggestionReasonDto> Reasons, decimal Stock, DateOnly? NearestExpiry, decimal Units30, decimal Units90, DateOnly? LastSale,
    decimal? CurrentPrice, decimal? Cost, decimal? CurrentMarginPercent, decimal? SuggestedPrice, decimal? DiscountPercent, decimal? SuggestedMarginPercent, decimal? FloorPrice,
    bool LimitedByFloor, string? Blocker, bool Targeted, IReadOnlyList<Guid> ClientPublicIds, IReadOnlyList<OfferSuggestionOtherOfferDto> OtherOffers);

/// <summary>Una categoría para el filtro de la pantalla: su padre y su ruta completa. Las raíces (parentId null) son los departamentos.</summary>
public sealed record OfferSuggestionCategoryDto(int Id, int? ParentId, string Name, string Path);

/// <summary>Una oferta ya vencida que no movió las ventas (vendió igual o menos que en el período igual anterior): es un dato, no se sugiere repetirla.</summary>
public sealed record OfferSuggestionFlopDto(Guid OfferPublicId, string Name, DateOnly ValidFrom, DateOnly ValidTo, decimal Units, decimal PreviousUnits);

/// <summary>
/// Las sugerencias de hoy. WindowFrom = desde cuándo se miran las ventas (12 meses). Categories = las categorías de los productos sugeridos con sus ascendentes (sin contar
/// el filtro pedido). InOfferCount = productos que no salen por estar en una oferta publicada y vigente; DismissedCount = productos con alguna sugerencia descartada;
/// TruncatedTypes = tipos que pasaron del tope (salen los de más peso).
/// </summary>
public sealed record OfferSuggestionListDto(DateOnly Today, DateOnly WindowFrom, IReadOnlyList<OfferSuggestionDto> Items, IReadOnlyList<OfferClientDto> Clients,
    IReadOnlyList<OfferSuggestionCategoryDto> Categories, IReadOnlyList<OfferSuggestionFlopDto> NotWorthRepeating, int InOfferCount, int DismissedCount,
    IReadOnlyList<string> TruncatedTypes, int MaxPerType);

/// <summary>Los criterios de la compañía (los de OfferSuggestionSetting) y los límites de cada uno.</summary>
public sealed record OfferSuggestionSettingsDto(int ExpiringDays, int NoMovementDays, int OverstockMonths, int SalesDropPercent, int MinVolumeUnits, int HighMarginPercent,
    int SlowMonthlyUnits, int NewProductDays, int NewProductMaxClients, int LapsedPercent, int InactiveClientDays, int PairMinOrders, int PairConfidencePercent,
    int PenetrationPercent, int SeasonWeeks, int SeasonLiftPercent, int RepeatLiftPercent, int DiscountLow, int DiscountMedium, int DiscountHigh, int MinMarginPercent,
    int DismissDays, int OfferDays, DateTime? UpdatedAtUtc, string? UpdatedByName, IReadOnlyList<OfferSuggestionCriterionDto> Criteria);

/// <summary>Los límites y el valor por omisión de un criterio (Key = el nombre del campo).</summary>
public sealed record OfferSuggestionCriterionDto(string Key, int Min, int Max, int Default);

/// <summary>Cambiar los criterios: lo que no viene no cambia.</summary>
public sealed record OfferSuggestionSettingsRequest(int? ExpiringDays = null, int? NoMovementDays = null, int? OverstockMonths = null, int? SalesDropPercent = null,
    int? MinVolumeUnits = null, int? HighMarginPercent = null, int? SlowMonthlyUnits = null, int? NewProductDays = null, int? NewProductMaxClients = null,
    int? LapsedPercent = null, int? InactiveClientDays = null, int? PairMinOrders = null, int? PairConfidencePercent = null, int? PenetrationPercent = null,
    int? SeasonWeeks = null, int? SeasonLiftPercent = null, int? RepeatLiftPercent = null, int? DiscountLow = null, int? DiscountMedium = null, int? DiscountHigh = null,
    int? MinMarginPercent = null, int? DismissDays = null, int? OfferDays = null);

/// <summary>Un producto a descartar. Types = los motivos que se descartan (vacío = todos los tipos).</summary>
public sealed record OfferSuggestionDismissItem(Guid? ProductPublicId = null, IReadOnlyList<string>? Types = null);

/// <summary>Descartar (posponer) sugerencias por Days días (sin él, el criterio «días para posponer»), con un motivo opcional.</summary>
public sealed record OfferSuggestionDismissRequest(IReadOnlyList<OfferSuggestionDismissItem>? Items = null, int? Days = null, string? Reason = null);

/// <summary>Restaurar: los ids de los descartes (OfferSuggestionDismissedDto.Ids).</summary>
public sealed record OfferSuggestionRestoreRequest(IReadOnlyList<int>? Ids = null);

/// <summary>Lo que se descartó de un producto de una vez (los tipos descartados juntos salen en un renglón).</summary>
public sealed record OfferSuggestionDismissedDto(IReadOnlyList<int> Ids, Guid ProductPublicId, string Sku, string Name, IReadOnlyList<string> Types, string? Reason,
    DateOnly DismissedUntil, DateTime DismissedAtUtc, string? DismissedByName);

/// <summary>Un renglón de la oferta a crear: el producto y su precio (entre el piso y el precio de hoy).</summary>
public sealed record OfferSuggestionOfferItem(Guid? ProductPublicId = null, decimal? Price = null);

/// <summary>
/// Crear la oferta EN BORRADOR con los productos escogidos. AudienceMode ALL (por omisión) o INCLUDE con ClientPublicIds. Notes vacío = se anota de dónde salió. ValidTo
/// vacío = sin fecha de fin.
/// </summary>
public sealed record OfferSuggestionCreateOfferRequest(string? Name = null, DateOnly? ValidFrom = null, DateOnly? ValidTo = null, string? AudienceMode = null,
    IReadOnlyList<Guid>? ClientPublicIds = null, IReadOnlyList<OfferSuggestionOfferItem>? Items = null, string? Notes = null);
