namespace Teikem.Infrastructure.Contracts;

public sealed record ModuleDto(string Key, string Name, string? Description, string Category, string? DependsOn, int SortOrder, bool IsCore, bool IsEnabled, DateTime? EnabledAtUtc);
public sealed record TenantModuleRequest(bool IsEnabled);

/// <summary>
/// Configuración de la compañía. La vida de la sesión va en minutos (SessionMinutes, DeviceSessionMinutes, DriverSessionMinutes).
/// 2026-10-26: PhoneNumber (teléfono), Address (domicilio) y PostalAddress (dirección postal; null = la misma que el domicilio), y los dominios CustomDomain / Subdomain (los cambia solo el administrador de la plataforma).
/// Región y formatos (2026-10): RegionCode ('PR' | 'US') y los valores con que se muestran fechas, horas, dinero, números y
/// teléfonos (TenantFormatRules); TimeZoneId es la zona de "hoy". IsRegionCustomized = algún valor difiere del juego de su región
/// (la pantalla la muestra como "Personalizada").
/// DefaultManualIssueReason (2026-10-11 b): código del motivo por default del despacho manual (catálogo ManualIssueReason) que la
/// app y la web preseleccionan; null = sin default, o el guardado ya no está activo y habilitado para la compañía (se ignora).
/// </summary>
public sealed record TenantSettingsDto(
    int Id, Guid PublicId, string Name, string? LegalName, string? TaxId, string DefaultLangCode, byte WorkDaysMask, int MaxStopsPerRouteDefault,
    string? DefaultServiceType, string? DefaultPackageType, bool MfaRequired, int Aal2WindowMinutes, string? BrandingJson, bool IsActive,
    string RegionCode, string TimeZoneId, string CurrencyCode, string CurrencySymbol, string CurrencySymbolPosition, byte CurrencyDecimals,
    string DateOrder, string DateSeparator, byte TimeFormat, byte WeekStartDay, string ThousandsSeparator, string DecimalSeparator,
    string PhoneCountryCode, string PhoneMask, bool IsRegionCustomized,
    string CountExpectedReveal = "MARKED", decimal CountRecountTolerancePct = 0m, bool CountRevealShowsNumber = true,
    bool CountAutoCloseMatching = false, string? DefaultManualIssueReason = null, int? DefaultProductCategoryId = null, string RotationMethod = "FEFO",
    int SessionMinutes = 43200, int DeviceSessionMinutes = 43200, string RotationEnforcement = "SUGGEST",
    int InventoryExpiryWarnDays = 30, int InventoryNoMovementDays = 90, string RotationMethodNoLot = "FIFO",
    string DispatchRequirement = "FREE", string ValuationMethod = "AVERAGE", string ReceiptRequirement = "FREE",
    int FleetDocWarnDays = 30, int? DriverSessionMinutes = null,
    string? PhoneNumber = null, TenantAddressDto? Address = null, TenantAddressDto? PostalAddress = null, string? CustomDomain = null, string? Subdomain = null)
{
    /// <summary>Lote 233 (Ajustes → Operación → Kits): la compañía trabaja con kits armados (false por omisión). Con false, «Nuevo producto» no pregunta «¿Es un kit?» y
    /// POST /products con isAssembledKit=true contesta 422. Va como propiedad (no en el constructor) para no mover el orden de los campos de antes.</summary>
    public bool UsesAssembledKits { get; init; }

    /// <summary>Lote 240 (Ajustes → Operación → Fotos): la compañía maneja fotos de productos (true por omisión). Con false no se suben fotos y ninguna pantalla las muestra.</summary>
    public bool ProductPhotosEnabled { get; init; } = true;

    /// <summary>
    /// Lote 248 (Ajustes → Operación → Avisos de vencimiento): umbrales de los avisos de documentos del cliente y precios especiales por vencer, de mayor a menor
    /// (positivo = días antes de vencer, 0 = el día, negativo = días después; 30, 15 y 5 por omisión).
    /// </summary>
    public IReadOnlyList<int> DocExpiryThresholdDays { get; init; } = new[] { 30, 15, 5 };

    /// <summary>Lote 248: «Avisar a diario después de vencido» (apagado por omisión).</summary>
    public bool DocExpiryDailyAfterExpiry { get; init; }

    /// <summary>Lote 248: «Avisar al cliente» (apagado por omisión): el aviso de documentos por vencer también va al correo del cliente.</summary>
    public bool DocExpiryNotifyClient { get; init; }

    /// <summary>
    /// Lote 257 (Ajustes → Operación → Ventas, «Clientes con facturas vencidas»): bloqueo de órdenes de venta nuevas por vencido: OFF (por omisión) | WARN (avisa y la orden
    /// sigue) | BLOCK (422 overdue_blocked; se autoriza con orders.overdue_override). El cliente lo puede pisar (ClientDetailDto.OverdueGuard).
    /// </summary>
    public string OverdueGuardMode { get; init; } = "OFF";

    /// <summary>Lote 257: días de gracia después del vencimiento para términos con días (5 por omisión; 0 a 365).</summary>
    public int OverdueGraceDays { get; init; } = 5;

    /// <summary>Lote 257: días de gracia para términos inmediatos (COD, CHEQUE, CASH, ACH; consignación vence a 90 días; 30 por omisión; 0 a 365).</summary>
    public int OverdueGraceDaysImmediate { get; init; } = 30;

    /// <summary>Lote 257: monto vencido mínimo que cuenta (25.00 por omisión).</summary>
    public decimal OverdueMinAmount { get; init; } = 25m;

    /// <summary>Lote 257: días que puede tener de viejo el último reporte de cobros confirmado antes de dejar de bloquear (solo avisa; 7 por omisión; 1 a 365).</summary>
    public int OverdueMaxStaleDays { get; init; } = 7;

    /// <summary>Lote 258: horas para que caduque una solicitud de autorización de una orden con vencido (48 por omisión; 1 a 720).</summary>
    public int AuthRequestExpiryHours { get; init; } = 48;

    /// <summary>
    /// Lote 261 (política de seguridad de la compañía): cómo se confirma «Enviar pedido» de una orden de venta: ALWAYS (por omisión: contraseña y MFA en cada envío) |
    /// WINDOW (los envíos siguientes dentro de la ventana Aal2WindowMinutes se confirman con la verificación de la sesión, authMethod SESSION) | TRUSTED_NETWORK (desde la
    /// red de confianza de la compañía solo la contraseña, sin el código MFA).
    /// </summary>
    public string SalesSubmitReauthMode { get; init; } = "ALWAYS";

    /// <summary>
    /// Lote 261: ¿está encendida en el servidor la red de confianza (Auth:TrustedNetworks:Enabled)? Con false, TRUSTED_NETWORK se guarda pero se comporta como ALWAYS:
    /// la pantalla lo avisa.
    /// </summary>
    public bool TrustedNetworkEnabled { get; init; }

    /// <summary>
    /// Lote 263 (Ajustes → Operación → Ventas): cómo despacha la compañía sus órdenes de venta: BATCH (por omisión: por lotes, como hasta hoy) | ORDER (por orden, con el
    /// tablero «Sale hoy» / «Sale después»). La zona y el día de despacho de cada orden se calculan en los dos modos.
    /// </summary>
    public string SalesDispatchMode { get; init; } = "BATCH";

    /// <summary>Lote 266 (Ajustes → Operación → Ventas): horas que vale la descarga de ventas de la app del vendedor para tomar pedidos sin conexión (1 a 720; por omisión 72).</summary>
    public int SalesOfflineMaxAgeHours { get; init; } = 72;

    /// <summary>Lote 269 (Ajustes → Operación → Almacén): días hacia atrás para registrar recibos sin el permiso warehouse.receive_backdate (0 a 365; por omisión 7).</summary>
    public int ReceiptBackdateDays { get; init; } = 7;
}

/// <summary>2026-10-26: una dirección de la compañía (domicilio o postal); Country es el código ISO de 2 letras y CountryLabel su nombre en el idioma de la persona.</summary>
public sealed record TenantAddressDto(string Line1, string? Line2, string City, string? State, string? PostalCode, string Country, string? CountryLabel);

/// <summary>2026-10-26: lo que se manda para guardar una dirección de la compañía (Country vacío = «PR»).</summary>
public sealed record TenantAddressInput(string? Line1, string? Line2, string? City, string? State, string? PostalCode, string? Country);

/// <summary>
/// Cambio parcial de los ajustes: null = sin cambio. Región y formatos: si RegionCode es distinto del actual se cargan los valores
/// por defecto de esa región y los campos de formato que vengan mandan sobre ellos (sin campos = la región completa).
/// Conteo informado al capturar (tarea 25): CountExpectedReveal ('NONE' | 'MARKED' | 'ALL'), CountRecountTolerancePct (0 a 100) y CountRevealShowsNumber.
/// CountAutoCloseMatching (2026-10-10): terminar un conteo que cuadra lo confirma solo.
/// DefaultManualIssueReason (2026-10-11 b): código del catálogo ManualIssueReason activo y habilitado para la compañía; "" = quitar
/// el default; null = sin cambio.
/// DefaultProductCategoryId (2026-10-11 c): categoría de producto que se preselecciona en un producto nuevo; null = sin cambio; 0 = quitar;
/// un id = debe existir y estar activa en la compañía.
/// RotationMethod (2026-10-11, Lote 34): método de rotación del inventario de la compañía, 'FEFO' (por omisión) o 'FIFO'; null = sin cambio.
/// RotationMethodNoLot (2026-10-20): método de rotación de los productos sin lote ni series, 'FIFO' (por omisión) o 'POSITION' (por posición); RotationMethod queda para los productos por lote (FEFO | FIFO); null = sin cambio.
/// InventoryExpiryWarnDays / InventoryNoMovementDays (2026-10-20, Lote 141): días de anticipación del aviso de lotes por vencer (1 a 365) y días sin movimiento del aviso de productos sin movimiento (1 a 3650); null = sin cambio.
/// RotationEnforcement (2026-10-20): cómo se aplica en las salidas, 'SUGGEST' (por omisión: se propone y se puede cambiar con advertencia) o 'ENFORCE' (el sistema escoge solo); null = sin cambio.
/// </summary>
public sealed record TenantSettingsUpdateRequest(
    string? Name, string? LegalName, string? TaxId, string? DefaultLangCode, byte? WorkDaysMask, int? MaxStopsPerRouteDefault,
    string? DefaultServiceType, string? DefaultPackageType, bool? MfaRequired, int? Aal2WindowMinutes, string? BrandingJson,
    string? RegionCode = null, string? TimeZoneId = null, string? CurrencyCode = null, string? CurrencySymbol = null, string? CurrencySymbolPosition = null,
    byte? CurrencyDecimals = null, string? DateOrder = null, string? DateSeparator = null, byte? TimeFormat = null, byte? WeekStartDay = null,
    string? ThousandsSeparator = null, string? DecimalSeparator = null, string? PhoneCountryCode = null, string? PhoneMask = null,
    string? CountExpectedReveal = null, decimal? CountRecountTolerancePct = null, bool? CountRevealShowsNumber = null,
    bool? CountAutoCloseMatching = null, string? DefaultManualIssueReason = null, int? DefaultProductCategoryId = null, string? RotationMethod = null,
    int? SessionMinutes = null, int? DeviceSessionMinutes = null, string? RotationEnforcement = null,
    int? InventoryExpiryWarnDays = null, int? InventoryNoMovementDays = null, string? RotationMethodNoLot = null,
    string? DispatchRequirement = null, string? ValuationMethod = null, string? ReceiptRequirement = null,
    int? FleetDocWarnDays = null, int? DriverSessionMinutes = null,
    string? PhoneNumber = null, TenantAddressInput? Address = null, TenantAddressInput? PostalAddress = null, bool? PostalSameAsAddress = null)
{
    /// <summary>Lote 233: «La compañía trabaja con kits armados»; null = sin cambio. Apagarlo no toca los kits armados que ya existen.</summary>
    public bool? UsesAssembledKits { get; init; }

    /// <summary>Lote 240: «La compañía maneja fotos de productos»; null = sin cambio. Apagarlo no borra las fotos ya subidas: se ocultan y reaparecen al encenderlo.</summary>
    public bool? ProductPhotosEnabled { get; init; }

    /// <summary>
    /// Lote 248: umbrales de los avisos de vencimiento; null = sin cambio; [] = sin umbrales (no se avisa). Cada uno entero de -365 a 365, sin repetir, hasta 10; se
    /// guardan de mayor a menor (400 en docExpiryThresholdDays con el mensaje exacto).
    /// </summary>
    public IReadOnlyList<int>? DocExpiryThresholdDays { get; init; }

    /// <summary>Lote 248: «Avisar a diario después de vencido»; null = sin cambio.</summary>
    public bool? DocExpiryDailyAfterExpiry { get; init; }

    /// <summary>Lote 248: «Avisar al cliente»; null = sin cambio.</summary>
    public bool? DocExpiryNotifyClient { get; init; }

    /// <summary>Lote 257: bloqueo por vencido de la compañía (OFF | WARN | BLOCK); null = sin cambio; otro valor → 400 en overdueGuardMode.</summary>
    public string? OverdueGuardMode { get; init; }

    /// <summary>Lote 257: días de gracia para términos con días (0 a 365); null = sin cambio.</summary>
    public int? OverdueGraceDays { get; init; }

    /// <summary>Lote 257: días de gracia para términos inmediatos (0 a 365); null = sin cambio.</summary>
    public int? OverdueGraceDaysImmediate { get; init; }

    /// <summary>Lote 257: monto vencido mínimo que cuenta (0 a 1,000,000, dos decimales); null = sin cambio.</summary>
    public decimal? OverdueMinAmount { get; init; }

    /// <summary>Lote 257: edad máxima del reporte de cobros en días (1 a 365); null = sin cambio.</summary>
    public int? OverdueMaxStaleDays { get; init; }

    /// <summary>Lote 258: horas para que caduque una solicitud de autorización (1 a 720); null = sin cambio.</summary>
    public int? AuthRequestExpiryHours { get; init; }

    /// <summary>Lote 261: cómo se confirma el envío del pedido (ALWAYS | WINDOW | TRUSTED_NETWORK); null = sin cambio; otro valor → 400 en salesSubmitReauthMode.</summary>
    public string? SalesSubmitReauthMode { get; init; }

    /// <summary>Lote 263: cómo despacha la compañía (BATCH | ORDER); null = sin cambio; otro valor → 400 en salesDispatchMode.</summary>
    public string? SalesDispatchMode { get; init; }

    /// <summary>Lote 266: horas que vale la descarga de ventas sin conexión (1 a 720); null = sin cambio; fuera de rango → 400 en salesOfflineMaxAgeHours.</summary>
    public int? SalesOfflineMaxAgeHours { get; init; }

    /// <summary>Lote 269: días hacia atrás para registrar recibos (0 a 365); null = sin cambio; fuera de rango → 400 en receiptBackdateDays.</summary>
    public int? ReceiptBackdateDays { get; init; }
}

/// <summary>Juego de valores de región y formatos (los de una región en <see cref="TenantFormatOptionsDto"/>).</summary>
public sealed record TenantFormatDto(
    string RegionCode, string TimeZoneId, string CurrencyCode, string CurrencySymbol, string CurrencySymbolPosition, byte CurrencyDecimals,
    string DateOrder, string DateSeparator, byte TimeFormat, byte WeekStartDay, string ThousandsSeparator, string DecimalSeparator,
    string PhoneCountryCode, string PhoneMask);

/// <summary>
/// Región y formatos (2026-10): las regiones con sus valores por defecto (para "Restaurar valores de la región" y para marcar
/// "Personalizada") y los valores permitidos de cada campo (los mismos CHECK de dbo.Tenant). La zona horaria es libre: cualquier
/// nombre IANA que conozca la plataforma.
/// </summary>
public sealed record TenantFormatOptionsDto(
    IReadOnlyList<TenantFormatDto> Regions, IReadOnlyList<string> CurrencySymbolPositions, IReadOnlyList<int> CurrencyDecimals,
    IReadOnlyList<string> DateOrders, IReadOnlyList<string> DateSeparators, IReadOnlyList<int> TimeFormats, IReadOnlyList<int> WeekStartDays,
    IReadOnlyList<string> ThousandsSeparators, IReadOnlyList<string> DecimalSeparators);

public sealed record TenantHolidayDto(int Id, DateOnly Date, string Name, bool IsRecurring);
public sealed record TenantHolidayRequest(DateOnly Date, string Name, bool IsRecurring);

public sealed record TenantSummaryDto(int Id, Guid PublicId, string Name, string? LegalName, bool IsActive, DateTime CreatedAtUtc, string? CustomDomain = null, string? Subdomain = null);
/// <summary>2026-10-22: dominio propio y subdominio de la compañía (vacío o null = quitarlo). Solo el administrador de la plataforma.</summary>
public sealed record TenantDomainsRequest(string? CustomDomain, string? Subdomain);
/// <summary>2026-10-22: lo único que se ve de una compañía sin sesión (pantalla de entrada): su nombre y qué logos tiene. `Source`: tenant (la última compañía usada), domain, subdomain o none.</summary>
public sealed record PublicBrandDto(string Source, Guid? TenantPublicId, string? Name, IReadOnlyList<PublicBrandLogoDto> Logos);
public sealed record PublicBrandLogoDto(string Slot, DateTime StampUtc);
/// <summary>
/// `MfaRequired`: sin valor, la compañía nueva queda con la política por default (Lote F8a: exige MFA a todos).
/// Región y formatos (2026-10): `RegionCode` sin valor = 'PR'; la compañía nace con los valores por defecto de su región y los
/// campos de formato que vengan mandan sobre ellos (mismas validaciones que PUT /tenant/settings).
/// </summary>
public sealed record TenantProvisionRequest(string Name, string? LegalName, string? TaxId, string? DefaultLangCode, IList<string>? Modules, string? AdminEmail = null, string? AdminFullName = null, string? AdminPassword = null, bool? MfaRequired = null,
    string? RegionCode = null, string? TimeZoneId = null, string? CurrencyCode = null, string? CurrencySymbol = null, string? CurrencySymbolPosition = null,
    byte? CurrencyDecimals = null, string? DateOrder = null, string? DateSeparator = null, byte? TimeFormat = null, byte? WeekStartDay = null,
    string? ThousandsSeparator = null, string? DecimalSeparator = null, string? PhoneCountryCode = null, string? PhoneMask = null,
    string? PhoneNumber = null, TenantAddressInput? Address = null, TenantAddressInput? PostalAddress = null, string? CustomDomain = null, string? Subdomain = null);
/// <summary>Resultado del alta: la compañía y, si se pidió un administrador inicial (AdminEmail), su usuario y la contraseña temporal (solo si no se mandó una).</summary>
public sealed record TenantProvisionResult(TenantSummaryDto Tenant, int? AdminUserId, string? TemporaryPassword);
/// <summary>2026-10-26: activar o desactivar una compañía (solo el administrador de la plataforma). Desactivar cierra las sesiones de todas las demás personas y no deja entrar.</summary>
public sealed record TenantActiveRequest(bool IsActive);

/// <summary>Lang = el idioma de esta petición; PreferredLang (mensajes bilingües F2) = el guardado de la persona («es»/«en»; desde 2026-12-02 siempre viene: nadie se queda sin idioma).</summary>
public sealed record MeDto(int UserId, string? FullName, string? Email, bool IsPlatformAdmin, int? TenantId, string? TenantName, string Lang,
    IReadOnlyList<MembershipDto> Memberships, IReadOnlyList<string> Permissions, IReadOnlyList<string> EnabledModules, IReadOnlyList<DataScopeDto> DataScopes, bool MfaEnabled, DateTime? Aal2VerifiedAtUtc, Guid? TenantPublicId = null,
    string? PreferredLang = null);
public sealed record MembershipDto(int TenantId, string TenantName, string Status, bool IsDefault);

/// <summary>
/// Logo de la marca de la compañía (una ranura): tipo real, tamaño, ETag (SHA-256 del archivo, el mismo del endpoint de lectura) y
/// cuándo se subió por última vez.
/// </summary>
public sealed record BrandLogoDto(string Slot, string ContentType, int SizeBytes, string ETag, DateTime UpdatedAtUtc);
