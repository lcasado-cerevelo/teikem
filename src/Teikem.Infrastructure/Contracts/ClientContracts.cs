namespace Teikem.Infrastructure.Contracts;

// ---------------- Lista y alta ----------------

public sealed record ClientListItemDto(
    int Id, Guid PublicId, string Code, string Name, string Status, string StatusLabel, bool IsActive,
    string BillingSummary, int ContractsCount,
    // Lote 245: cadena actual del cliente (null = «Sin cadena»); se filtra con GET /clients?chainPublicId= o ?noChain=true
    Guid? ChainPublicId = null, string? ChainName = null);

/// <summary>
/// Alta compuesta del modal '+ Nuevo cliente': el cliente y, opcionalmente, su contrato inicial (DRAFT, por servicio). NoticeLang (2026-12-02): idioma de
/// los avisos al cliente («es»/«en»; null o vacío = el de la compañía; otro valor → 400).
/// </summary>
public sealed record ClientCreateRequest(
    string? Code, string Name, string? LegalName, string? TaxId, string? PaymentTerm, string? Currency, decimal? CreditLimit,
    ClientInitialContractRequest? Contract, string? NoticeLang = null);

/// <summary>
/// Contrato inicial del alta: StartDate = 'cliente desde'. Title por defecto 'Contrato marco'. Los niveles de servicio
/// usan la misma forma y las mismas reglas (ContractRules.ValidateServiceLevels) que PUT /contracts/{id}/service-levels.
/// </summary>
public sealed record ClientInitialContractRequest(
    DateOnly StartDate, string? Title, DateOnly? EndDate, bool? AutoRenew, IList<ServiceLevelUpsert>? ServiceLevels);

// ---------------- Ficha ----------------

/// <summary>Dirección del cliente (fila de Location de tipo CORPORATE/BILLING/PICKUP/BOTH).</summary>
public sealed record ClientAddressDto(
    int Id, Guid PublicId, string? Code, string Name, string LocationType, string LocationTypeLabel,
    string Line1, string? Line2, string City, string? State, string? PostalCode, string Country, string CountryLabel, bool IsActive);

/// <summary>Punto de recogido habitual: el almacén elegido o, si no hay, la dirección corporativa (IsDefaultFromCorporate).</summary>
public sealed record ClientPickupAddressDto(
    int Id, Guid PublicId, string? Code, string Name, string LocationType, string LocationTypeLabel,
    string Line1, string? Line2, string City, string? State, string? PostalCode, string Country, string CountryLabel, bool IsActive,
    bool IsDefaultFromCorporate);

public sealed record ClientNumberSettingsDto(
    bool ClientAssignsOrderNumber, bool ClientAssignsInvoiceNumber,
    string? OrderNumberFormat, string? InvoiceNumberFormat, string? PackageNumberFormat,
    string EffectiveOrderNumberFormat, string EffectiveInvoiceNumberFormat, string EffectivePackageNumberFormat,
    string OrderNumberPreview, string InvoiceNumberPreview, string PackageNumberPreview);

public sealed record ClientContractBillingDto(
    bool BillPerService, bool BillExtraPiece, bool BillDispatchFee, bool BillCodFee, bool BillSpecialServices, string Summary);

/// <summary>Resumen de contrato dentro de la ficha del cliente (la ficha completa vive en /contracts).</summary>
public sealed record ClientContractSummaryDto(
    int Id, Guid PublicId, string ContractNumber, string Title, DateOnly StartDate, DateOnly? EndDate,
    string Status, string StatusLabel, bool AutoRenew, ClientContractBillingDto BillingModel, string BillingSummary,
    bool IsActive, bool IsCurrent);

public sealed record ClientContactDto(
    int Id, string FullName, string? Role, bool IsPrimary, bool IsActive, IReadOnlyList<ContactPointDto> ContactPoints,
    // Lote 243: «Recibe avisos por correo» y si tiene un correo activo (la web avisa «marcado sin correo»)
    bool ReceivesEmailNotifications = false, bool HasEmail = false);

public sealed record ClientDetailDto(
    int Id, Guid PublicId, string Code, string Name, string? LegalName, string? TaxId, decimal? CreditLimit,
    string? PaymentTerm, string? PaymentTermLabel, string? Currency, string? CurrencyLabel,
    string Status, string StatusLabel, bool IsActive,
    ClientAddressDto? PhysicalAddress, ClientAddressDto? PostalAddress, ClientPickupAddressDto? PickupAddress,
    IReadOnlyList<ClientAddressDto> PickupLocations,
    ClientNumberSettingsDto NumberSettings,
    IReadOnlyList<ClientContactDto> Contacts, IReadOnlyList<ContactPointDto> ContactPoints,
    IReadOnlyList<ClientContractSummaryDto> Contracts, ClientContractSummaryDto? CurrentContract, string BillingSummary,
    DateTime CreatedAtUtc, DateTime? UpdatedAtUtc, string? RowVersion,
    bool AutoPrintInvoice = false, bool AutoPrintLabels = false,
    bool PortalCanCreateProducts = false, bool PortalCanCreateArrivals = false, bool PortalCanCreateExits = false,
    // servicio y paquete que la entrada rápida trae puestos para este cliente (códigos; null = los de la compañía)
    string? DefaultServiceType = null, string? DefaultPackageType = null,
    bool RequireDeliverySignature = false, bool RequireDeliveryPhoto = false,
    // Lote 222: SURI, regla de envío (ShippingMode null = la de la compañía | FREE | OWN) y «Exige la firma de quien autoriza el pedido»
    string? MerchantRegistration = null, string? ShippingMode = null, decimal? ShippingCharge = null, decimal? ShippingFreeFrom = null,
    bool RequireOrderSignature = false,
    // Lote 238: representante de ventas asignado (null = sin representante); se cambia en /sales-analysis/clients/{id}/rep
    // Lote 244: SalesRouteName = la ruta EFECTIVA (la directa o, si no tiene, la del representante con SalesRouteFromRep = true; null = «Sin ruta»)
    int? SalesRepId = null, string? SalesRepName = null, string? SalesRouteName = null,
    // Lote 244: ruta directa (null = hereda la del representante) y vendedor preferido; se cambian en /sales-analysis/clients/{id}/sales
    int? DirectSalesRouteId = null, bool SalesRouteFromRep = false, int? PreferredSalesUserId = null, string? PreferredSalesUserName = null,
    // Lote 245: cadena del cliente (null = «Sin cadena»; no es una ruta). Se cambia en PUT /client-chains/by-client/{id} (sales.chain), no en el perfil
    Guid? ChainPublicId = null, string? ChainName = null, bool ChainIsActive = false,
    // 2026-12-02: idioma de los avisos al cliente («es»/«en», siempre uno). Lo cambian el cliente en su portal y el personal con clients.update (PATCH /profile)
    string NoticeLang = "es",
    // Lote 257: excepción del cliente al bloqueo por vencido (INHERIT = el de la compañía | WARN | BLOCK | NEVER). Se cambia en PATCH /profile (overdueGuard)
    string OverdueGuard = "INHERIT")
{
    /// <summary>Lote 263: código de la zona de despacho forzada del cliente (null = la del consignatario). Se cambia en PATCH /profile (forcedDispatchZoneCode).</summary>
    public string? ForcedDispatchZoneCode { get; init; }

    /// <summary>Lote 263: nombre de la zona forzada (o su código si no tiene nombre); null sin zona forzada.</summary>
    public string? ForcedDispatchZoneName { get; init; }

    /// <summary>Lote 263: la zona forzada está activa (una inactiva se ignora al calcular la zona de las órdenes).</summary>
    public bool ForcedDispatchZoneIsActive { get; init; }

    /// <summary>
    /// 2026-12-30: qué precio se le da: LOWEST = el más bajo que le aplique (por omisión) | OWN = «Precio del cliente»: lo que está en su lista vigente va a ese precio aunque haya
    /// otro más bajo o una oferta. Se cambia en PATCH /profile (pricePolicy).
    /// </summary>
    public string PricePolicy { get; init; } = "LOWEST";
}

// ---------------- Edición ----------------

/// <summary>
/// Perfil editable. NO incluye Name (identidad del cliente, R1) ni Code. AutoPrintInvoice (Lote 43): «Imprimir la factura
/// automáticamente» (null = sin cambio; solo se guarda: la impresión de la factura todavía no existe).
/// </summary>
public sealed record ClientProfileUpdateRequest(
    string? LegalName, string? TaxId, decimal? CreditLimit, string? PaymentTerm, string? Currency,
    Guid? DefaultPickupLocationPublicId, bool ClearDefaultPickup, string? RowVersion, bool? AutoPrintInvoice = null, bool? AutoPrintLabels = null,
    bool? PortalCanCreateProducts = null, bool? PortalCanCreateArrivals = null, bool? PortalCanCreateExits = null,
    // servicio y paquete por omisión del cliente: código = lo elige; cadena vacía = vuelve a los de la compañía; null = sin cambio
    string? DefaultServiceType = null, string? DefaultPackageType = null,
    bool? RequireDeliverySignature = null, bool? RequireDeliveryPhoto = null,
    // Lote 222: SURI ("" = quitarlo); regla de envío: "" o COMPANY = la de la compañía, FREE = no se le cobra, OWN = regla propia (exige ShippingCharge > 0;
    // ShippingFreeFrom opcional, 0 = sin mínimo); RequireOrderSignature = exige nombre y firma de quien autoriza el pedido. null = sin cambio.
    string? MerchantRegistration = null, string? ShippingMode = null, decimal? ShippingCharge = null, decimal? ShippingFreeFrom = null,
    bool? RequireOrderSignature = null,
    // 2026-12-02: «Idioma de los avisos» del cliente («es»/«en»; null o vacío = sin cambio; otro valor → 400). Queda en la bitácora del cliente.
    string? NoticeLang = null,
    // Lote 257: «Bloqueo por vencido» del cliente: INHERIT (usar el de la compañía) | WARN | BLOCK | NEVER; null = sin cambio; otro valor → 400 en overdueGuard.
    string? OverdueGuard = null)
{
    /// <summary>
    /// Lote 263: código de la zona de despacho forzada del cliente (una zona ACTIVA de la compañía; 400 en forcedDispatchZoneCode «La zona de despacho «X» no existe o está
    /// inactiva.»); vacío = quitarla; null = sin cambio.
    /// </summary>
    public string? ForcedDispatchZoneCode { get; init; }

    /// <summary>2026-12-30: qué precio se le da: LOWEST (el más bajo) | OWN (el de su lista); null = sin cambio; otro valor → 400 en pricePolicy.</summary>
    public string? PricePolicy { get; init; }

    /// <summary>Lote 263: true = quitar la zona forzada (sus órdenes vuelven a tomar la zona del consignatario).</summary>
    public bool? ClearForcedDispatchZone { get; init; }
}

/// <summary>Cadena vacía en un patrón = NULL = patrón por defecto del sistema.</summary>
public sealed record ClientNumberSettingsRequest(
    bool? ClientAssignsOrderNumber, bool? ClientAssignsInvoiceNumber,
    string? OrderNumberFormat, string? InvoiceNumberFormat, string? PackageNumberFormat);

public sealed record NumberPreviewDto(string Pattern, long Seq, string Value);

/// <summary>
/// Lote 252 — ejemplo del siguiente número de un cliente (ficha del cliente, panel «Numeración»). Pattern = el formato propio con que se armó
/// (el escrito o el guardado; null = usa el de la compañía); IsOwn = se armó con el formato propio; CompanyPattern = el patrón de la compañía
/// para ese tipo (null en el paquete: no tiene); ResetPeriod = el reinicio efectivo (NEVER/YEAR/MONTH/DAY); NextValue = el siguiente
/// consecutivo del cliente (no se consume); Value = el número de ejemplo; ConsigneeCode = el código de consignatario del cliente con que se
/// armó {consignee} (null si el patrón no lo lleva o el cliente no tiene ninguno con código); SystemNumber = paquete sin formato propio: lleva
/// el número del sistema (cliente, consignatario, fecha y hora, número de la pieza).
/// </summary>
public sealed record ClientNumberPreviewDto(string Kind, string? Pattern, bool IsOwn, string? CompanyPattern, string ResetPeriod, long NextValue,
    string Value, string? ConsigneeCode, bool SystemNumber);

/// <summary>ReceivesEmailNotifications (Lote 243): «Recibe avisos por correo»; null = no (alta) o sin cambio (edición).</summary>
public sealed record ClientContactCreateRequest(string FullName, string? Role, bool IsPrimary, IList<ContactPointUpsertRequest>? ContactPoints,
    bool? ReceivesEmailNotifications = null);
public sealed record ClientContactUpdateRequest(string? FullName, string? Role, bool? IsPrimary, bool? IsActive,
    bool? ReceivesEmailNotifications = null);

/// <summary>Cambio de estatus vía StatusService (cliente y contrato).</summary>
public sealed record StatusChangeRequest(string ToCode, string? Comment);
