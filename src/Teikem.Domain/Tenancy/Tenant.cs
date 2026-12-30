using Teikem.Domain.Common;

namespace Teikem.Domain.Tenancy;

[AuditEntity(Constants.EntityTypes.Tenant)]
public class Tenant : ISoftDeletable
{
    public int TenantId { get; set; }
    [NotAudited] public Guid PublicId { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = string.Empty;
    public string? LegalName { get; set; }
    public string? TaxId { get; set; }
    public string DefaultLangCode { get; set; } = "es";
    /// <summary>Bits Dom=1,Lun=2,Mar=4,Mié=8,Jue=16,Vie=32,Sáb=64; 62 = L-V.</summary>
    public byte WorkDaysMask { get; set; } = 62;
    public int MaxStopsPerRouteDefault { get; set; } = 25;
    /// <summary>Lote 212 (B): días que viven las fotos del chat y qué se hace al vencer (DELETE = borrar, ARCHIVE = quitar del chat y conservar). El texto nunca se borra.</summary>
    public int MessagePhotoDays { get; set; } = 30;
    public string MessagePhotoAction { get; set; } = "DELETE";
    public bool IsActive { get; set; } = true;
    [NotAudited] public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    [NotAudited] public byte[]? RowVersion { get; set; }

    // --- Extensiones Lote 1 (estructura, Lote 1) ---
    /// <summary>Tipo de servicio por defecto para Entrada de órdenes (doc módulo 2).</summary>
    public int? DefaultServiceTypeLookupId { get; set; }
    /// <summary>Tipo de paquete por defecto para Entrada de órdenes (doc módulo 2).</summary>
    public int? DefaultPackageTypeLookupId { get; set; }
    /// <summary>Política MFA: obligatorio para usuarios internos del tenant. Por default true (Lote F8a); el tenant demo
    /// de desarrollo lo apaga explícitamente (DemoTenantSeeder) para no bloquear pruebas automatizadas.</summary>
    public bool MfaRequired { get; set; } = true;
    /// <summary>Ventana de reautenticación AAL2 en minutos (step-up para acciones sensibles).</summary>
    public int Aal2WindowMinutes { get; set; } = 30;
    /// <summary>2026-10-12: vida de la sesión en MINUTOS (NULL = sin configurar: vale el valor por omisión, 30 días). Ver SessionRules.</summary>
    public int? SessionMinutes { get; set; }
    /// <summary>2026-10-12: vida de la sesión de un aparato de almacén en MINUTOS (NULL = sin configurar: vale el valor por omisión, 30 días). Se renueva al refrescar.</summary>
    public int? DeviceSessionMinutes { get; set; }
    /// <summary>2026-10-23: vida de la sesión del CHOFER en la app en MINUTOS (NULL = vale la sesión general de la compañía). Nunca pasa del tope de la aplicación (DriverApp:MaxSessionMinutes). Reglas: DriverSessionRules.</summary>
    public int? DriverSessionMinutes { get; set; }
    /// <summary>Marca por compañía: tema de color y logos (JSON libre, validado en servicio).</summary>
    public string? BrandingJson { get; set; }
    /// <summary>2026-10-22: dominio propio de la compañía (logistica.miempresa.com); la pantalla de entrada muestra su logo cuando se abre con esa dirección. NULL = sin dominio. Reglas: TenantDomainRules.</summary>
    public string? CustomDomain { get; set; }
    /// <summary>2026-10-22: subdominio de la plataforma (depot → depot.teikem.com), la otra forma de reconocer la compañía por la dirección. NULL = sin subdominio.</summary>
    public string? Subdomain { get; set; }
    /// <summary>2026-10-26: teléfono de la compañía (para cartas y documentos). NULL = sin teléfono (las compañías anteriores a esta fecha); el alta de una compañía nueva lo exige.</summary>
    public string? PhoneNumber { get; set; }
    /// <summary>2026-10-26: domicilio físico de la compañía: una fila de dbo.Location (ClientId NULL, tipo CORPORATE) como cualquier otra dirección. NULL = todavía sin domicilio.</summary>
    public int? CorporateLocationId { get; set; }
    /// <summary>2026-10-26: dirección postal de la compañía: una fila de dbo.Location (ClientId NULL, tipo BILLING). NULL = la misma que la física.</summary>
    public int? BillingLocationId { get; set; }
    /// <summary>Lote 113: con cuántos intentos fallidos se SUGIERE devolver una orden (por omisión 2; 0 = nunca sugiere). Solo una marca y un mensaje: no bloquea nada.</summary>
    public int ReturnSuggestAfterAttempts { get; set; } = 2;

    // --- Región y formatos de la compañía (2026-10). Defaults = los de dbo.Tenant (Puerto Rico); reglas en TenantFormatRules. ---
    /// <summary>Región que trae el juego de valores por defecto: 'PR' o 'US'.</summary>
    public string RegionCode { get; set; } = TenantFormatRules.PuertoRico;
    /// <summary>Zona horaria (nombre IANA): "hoy", los días locales y el SLA cuentan en esta zona (ITenantClock).</summary>
    public string TimeZoneId { get; set; } = TenantFormatRules.PuertoRicoTimeZone;
    /// <summary>Moneda base ISO 4217.</summary>
    public string CurrencyCode { get; set; } = "USD";
    public string CurrencySymbol { get; set; } = "$";
    /// <summary>'B' = símbolo antes del monto, 'A' = después.</summary>
    public string CurrencySymbolPosition { get; set; } = TenantFormatRules.SymbolPositions.Before;
    /// <summary>0, 2 o 3.</summary>
    public byte CurrencyDecimals { get; set; } = 2;
    /// <summary>'MDY', 'DMY' o 'YMD'.</summary>
    public string DateOrder { get; set; } = TenantFormatRules.PuertoRicoDateOrder;
    /// <summary>'/', '-' o '.'.</summary>
    public string DateSeparator { get; set; } = "/";
    /// <summary>12 o 24 horas.</summary>
    public byte TimeFormat { get; set; } = 12;
    /// <summary>0 = domingo, 1 = lunes.</summary>
    public byte WeekStartDay { get; set; }
    /// <summary>',', '.' o espacio; nunca igual al decimal.</summary>
    public string ThousandsSeparator { get; set; } = ",";
    /// <summary>'.' o ','.</summary>
    public string DecimalSeparator { get; set; } = ".";
    public string PhoneCountryCode { get; set; } = "+1";
    /// <summary>Cada '#' es un dígito; el teléfono se guarda solo con dígitos y se muestra con esta máscara.</summary>
    public string PhoneMask { get; set; } = "(###) ###-####";

    // --- Conteo informado al capturar (tarea 25); reglas en CountRevealRules. ---
    /// <summary>'NONE' | 'MARKED' | 'ALL': quién ve lo esperado al contar, después de capturar cada línea.</summary>
    public string CountExpectedReveal { get; set; } = "MARKED";
    /// <summary>Margen (%) dentro del cual no se pide reconteo; 0 = cualquier diferencia.</summary>
    public decimal CountRecountTolerancePct { get; set; }
    /// <summary>true = muestra el número esperado; false = solo "Coincide" / "No coincide".</summary>
    public bool CountRevealShowsNumber { get; set; } = true;
    /// <summary>2026-10-10: true = al terminar un conteo que CUADRA (todo contado, nada que ajustar) se confirma solo (Concordancia); apagado por defecto.</summary>
    public bool CountAutoCloseMatching { get; set; }
    /// <summary>2026-10-11: categoría con la que se preselecciona un producto NUEVO (ProductCategory de la misma compañía); NULL = sin categoría por defecto. Solo la usa la pantalla: la API no la aplica sola.</summary>
    public int? DefaultProductCategoryId { get; set; }
    /// <summary>Lote 34: método de rotación del inventario de la compañía ('FEFO' | 'FIFO'). FEFO para todas las existentes.</summary>
    public string RotationMethod { get; set; } = "FEFO";
    /// <summary>2026-10-20: método de rotación de los productos SIN lote y por serie (no vencen): 'FIFO' (por omisión) | 'POSITION' (por posición). <see cref="RotationMethod"/> queda para los productos por lote (FEFO | FIFO).</summary>
    public string RotationMethodNoLot { get; set; } = "FIFO";
    /// <summary>2026-10-20: cómo se aplica la rotación en las salidas: 'SUGGEST' (se propone y se puede cambiar, con advertencia) | 'ENFORCE' (el sistema escoge y el servidor rechaza lo distinto). SUGGEST para todas las existentes.</summary>
    public string RotationEnforcement { get; set; } = "SUGGEST";
    /// <summary>2026-10-20 (Lote 149): el recibo exige documento: 'FREE' (por omisión) | 'ANY_DOCUMENT' | 'ASN' | 'PURCHASE_ORDER'. Aplica a recibos a ciegas y devoluciones manuales; los de una devolución de venta quedan fuera.</summary>
    public string ReceiptRequirement { get; set; } = "FREE";
    /// <summary>2026-10-20 (Lote 148): método de valuación del inventario: 'AVERAGE' (costo promedio, por omisión) | 'LAYERS' (por capas, lo primero que entró).</summary>
    public string ValuationMethod { get; set; } = "AVERAGE";
    /// <summary>2026-10-20 (Lote 145): el despacho exige documento: 'FREE' (por omisión) | 'ANY_DOCUMENT' | 'EXIT_NOTICE' | 'SALES_ORDER'. Aplica al despacho manual; Empacar queda fuera.</summary>
    public string DispatchRequirement { get; set; } = "FREE";
    /// <summary>2026-10-20: días de anticipación del aviso «lotes por vencer» (1 a 365; 30 por omisión).</summary>
    public int InventoryExpiryWarnDays { get; set; } = 30;
    /// <summary>2026-10-20: días sin movimientos para el aviso «productos sin movimiento» (1 a 3650; 90 por omisión).</summary>
    public int InventoryNoMovementDays { get; set; } = 90;
    /// <summary>2026-10-21 (Lote 168): días de anticipación del aviso de documentos de vehículos y choferes por vencer (1 a 365; 30 por omisión).</summary>
    public int FleetDocWarnDays { get; set; } = 30;
    /// <summary>
    /// Lote 248 (Ajustes → Operación → Avisos de vencimiento): umbrales de los avisos de documentos del cliente (y precios especiales) por vencer, en días separados por coma
    /// («30,15,5» por omisión; positivo = antes de vencer, 0 = el día, negativo = después; reglas en ExpiryNoticeRules). «Avisar a diario después de vencido» y «Avisar al
    /// cliente» (apagados por omisión). Los audita la compañía (EntityTypes.Tenant).
    /// </summary>
    public string DocExpiryThresholdDays { get; set; } = Teikem.Domain.Clients.DocumentExpiryCodes.DefaultThresholds;
    public bool DocExpiryDailyAfterExpiry { get; set; }
    public bool DocExpiryNotifyClient { get; set; }
    /// <summary>
    /// Lote 249 (Lote E): segunda aprobación de las modificaciones de órdenes de venta. Modo 'NONE' (por omisión: se aplican al registrarlas) | 'ALWAYS' |
    /// 'ABOVE_AMOUNT' (cuando el cambio del total, en valor absoluto, es ESTRICTAMENTE mayor que SalesChangeApprovalAmount, que entonces es > 0); y si el adjunto
    /// (la evidencia de la autorización del cliente) es obligatorio. El cliente puede pisarlos (Client.SalesChange*; NULL = hereda de la compañía).
    /// </summary>
    public string SalesChangeApprovalMode { get; set; } = "NONE";
    public decimal? SalesChangeApprovalAmount { get; set; }
    public bool SalesChangeAttachmentRequired { get; set; }
    /// <summary>Lote 72 (P5): base de facturación del producto vendido: 'ON_DISPATCH' (al despachar) | 'ON_DELIVERY' (al entregar).</summary>
    public string SalesBillingTrigger { get; set; } = "ON_DISPATCH";
    /// <summary>Lote 72 (P5): días entre la emisión de una factura y su vencimiento.</summary>
    public int InvoiceDueDays { get; set; } = 30;
    /// <summary>
    /// Lote 257 (Ajustes → Operación → Ventas, «Clientes con facturas vencidas»): bloqueo de órdenes de venta nuevas por vencido. Modo 'OFF' (por omisión) | 'WARN' | 'BLOCK';
    /// días de gracia para términos con días (5) y para términos inmediatos (30); monto vencido mínimo que cuenta (25.00) y días que puede tener de viejo el último
    /// reporte de cobros confirmado antes de que deje de bloquear (7; solo avisa). El cliente puede pisar el modo (Client.OverdueGuard). CHECK en el SQL.
    /// </summary>
    public string OverdueGuardMode { get; set; } = "OFF";
    public int OverdueGraceDays { get; set; } = 5;
    public int OverdueGraceDaysImmediate { get; set; } = 30;
    public decimal OverdueMinAmount { get; set; } = 25m;
    public int OverdueMaxStaleDays { get; set; } = 7;
    /// <summary>Lote 258: horas para que caduque una solicitud de autorización de una orden con vencido (48 por omisión; 1 a 720; CHECK en el SQL).</summary>
    public int AuthRequestExpiryHours { get; set; } = 48;
    /// <summary>Lote 222 (Ajustes → Operación → Ventas): cargo de envío de la compañía (NULL = sin cargo de envío), mínimo para envío gratis (NULL = sin mínimo: siempre se cobra)
    /// y si el cargo lleva IVU. El mínimo se compara con el total de los productos DESPUÉS del IVU y solo en entrega (ShippingRules).</summary>
    public decimal? SalesShippingCharge { get; set; }
    public decimal? SalesShippingFreeFrom { get; set; }
    public bool SalesShippingTaxable { get; set; }
    /// <summary>Lote 233 (Ajustes → Operación → Kits): «La compañía trabaja con kits armados». Apagado por omisión: «Nuevo producto» no pregunta «¿Es un kit?» y el alta de un
    /// kit armado se rechaza (422). Los kits armados que ya existan siguen funcionando (armar, desarmar, vender) aunque se apague. No toca los kits de oferta.</summary>
    public bool UsesAssembledKits { get; set; }
    /// <summary>Lote 240 (Ajustes → Operación → Fotos): «La compañía maneja fotos de productos». Encendido por omisión (como era). Apagado: no se pueden subir fotos de productos,
    /// ofertas ni listas de precios (422) y NINGUNA pantalla ni app las muestra (el API deja de devolver sus identificadores). Las fotos ya subidas se conservan y reaparecen al volver a encender.</summary>
    public bool ProductPhotosEnabled { get; set; } = true;
    /// <summary>2026-12-23: las letras pequeñas del shopper que se proponen al crear una oferta (NULL = ninguna). Se cambian en Precios y ofertas con sales.pricelist
    /// (PUT /offers/flyer-settings); cambiarlas no toca las ofertas que ya existen.</summary>
    public string? OfferFinePrintDefault { get; set; }
    /// <summary>
    /// Lote 225 (Ajustes → Operación → QuickBooks): las cuentas e ítems con que sale el archivo IIF de QuickBooks Desktop (NULL = el valor por omisión de QuickBooksRules)
    /// y el mapa término de pago de Teikem → nombre del término en QuickBooks (JSON {"NET30":"Net 30"}; NULL = sin mapa: la factura sale sin término).
    /// </summary>
    public string? QuickBooksReceivableAccount { get; set; }
    public string? QuickBooksSalesAccount { get; set; }
    public string? QuickBooksCostAccount { get; set; }
    public string? QuickBooksInventoryAccount { get; set; }
    public string? QuickBooksTaxAccount { get; set; }
    public string? QuickBooksTaxItem { get; set; }
    public string? QuickBooksShippingItem { get; set; }
    /// <summary>2026-12-30: el ítem (tipo Descuento) y la cuenta con que sale el descuento por paquete de un renglón. NULL = «Discount» y la cuenta de ventas.</summary>
    public string? QuickBooksDiscountItem { get; set; }
    public string? QuickBooksDiscountAccount { get; set; }
    public string? QuickBooksTermsJson { get; set; }
    /// <summary>Lote 246 (Lote F): la cuenta (no contable) de las órdenes de compra en el archivo IIF (TRNS PURCHORD). NULL = «Purchase Orders».</summary>
    public string? QuickBooksPurchaseOrderAccount { get; set; }
    /// <summary>
    /// Lote 259 (Ajustes → Operación → QuickBooks, «Ítem de impuesto por componente»): código del componente de IVU (STATE, CITY…) → nombre del ítem de impuesto en
    /// QuickBooks (JSON {"CITY":"Sales Tax Municipal","STATE":"Sales Tax Estatal"}). NULL = sin mapa: el IVU de cada factura va en UNA línea con QuickBooksTaxItem (como siempre).
    /// </summary>
    public string? QuickBooksTaxItemsJson { get; set; }
    /// <summary>Lote 81: días después del último despacho en que se acepta pedir una devolución de venta (0 = sin ventana).</summary>
    public int SalesReturnWindowDays { get; set; } = 30;
    /// <summary>Lote 86 (P8): comisión por omisión de la remesa COD (% de lo cobrado) cuando el contrato del cliente no trae la suya.</summary>
    public decimal CodDefaultCommissionPct { get; set; } = 8m;
    /// <summary>
    /// Lote 43 (F-G1): «Imprimir labels directo a la impresora». Encendido, el label de cada paquete de una orden nueva (entrada rápida y
    /// detallada) sale solo a la impresora de labels de la estación (QZ Tray; sin QZ Tray, el PDF del navegador). Apagado por defecto.
    /// Lo cambia quien tiene printers.manage (PUT /api/v1/printing/settings).
    /// </summary>
    public bool PrintLabelsDirect { get; set; }
    /// <summary>2026-10-12: máximo de entradas de «IP preferida» (TenantTrustedNetwork) de la compañía; NULL = sin tope. Lo cambia la administración de la compañía.</summary>
    public int? TrustedNetworkMaxEntries { get; set; }
    /// <summary>
    /// Lote 261 (Ajustes → Seguridad, política de la compañía): cómo se confirma «Enviar pedido» de una orden de venta: 'ALWAYS' (por omisión: contraseña y MFA en cada
    /// envío) | 'WINDOW' (los envíos siguientes dentro de la ventana Aal2WindowMinutes se confirman con la verificación de la sesión) | 'TRUSTED_NETWORK' (desde la red de
    /// confianza solo la contraseña). Reglas en SalesSubmitReauthRules; CHECK CK_Tenant_SalesSubmitReauthMode en el SQL. Lo audita la compañía (EntityTypes.Tenant).
    /// </summary>
    public string SalesSubmitReauthMode { get; set; } = "ALWAYS";
    /// <summary>
    /// Lote 263 (Ajustes → Operación → Ventas): cómo despacha la compañía sus órdenes de venta: 'BATCH' (por omisión: por lotes, como hasta hoy) | 'ORDER' (por orden,
    /// con el tablero «Sale hoy» / «Sale después»). Reglas en SalesDispatchModeRules; CHECK CK_Tenant_SalesDispatchMode en el SQL. Lo audita la compañía.
    /// </summary>
    public string SalesDispatchMode { get; set; } = "BATCH";
    /// <summary>
    /// Lote 266 (Ajustes → Operación → Ventas): cuántas horas vale la descarga de ventas en la app del vendedor para tomar pedidos sin conexión (1 a 720; por omisión 72).
    /// Pasado ese tiempo la app no toma pedidos nuevos hasta sincronizar (el servidor igual vuelve a evaluar todo al recibirlos). CHECK CK_Tenant_SalesOfflineMaxAgeHours.
    /// </summary>
    public int SalesOfflineMaxAgeHours { get; set; } = 72;
    /// <summary>
    /// Lote 269 (Ajustes → Operación → Almacén): cuántos días hacia atrás se puede fechar un recibo sin el permiso warehouse.receive_backdate (0 a 365; por omisión 7;
    /// 0 = solo hoy). Con el permiso se llega hasta el tope duro de 365 días (ReceiptDateRules). CHECK CK_Tenant_ReceiptBackdateDays en el SQL. Lo audita la compañía.
    /// </summary>
    public int ReceiptBackdateDays { get; set; } = 7;

    // --- Despacho manual (2026-10-11 b) ---
    /// <summary>
    /// Motivo por default del despacho manual (FK a LookupCode, Entity='ManualIssueReason'); NULL = sin default. Solo
    /// preselecciona el motivo en la app y la web: el servidor sigue exigiendo motivo. Si la compañía luego deshabilita o se
    /// inactiva ese motivo, el default se ignora (no se preselecciona) sin borrarlo.
    /// </summary>
    public int? DefaultManualIssueReasonLookupId { get; set; }

    public ICollection<TenantHoliday> Holidays { get; set; } = new List<TenantHoliday>();
    public ICollection<TenantModule> Modules { get; set; } = new List<TenantModule>();
}

/// <summary>Feriados del tenant; con WorkDaysMask define el calendario laboral (SLA en días hábiles, tendencias).</summary>
[AuditEntity(Constants.EntityTypes.Tenant)]
public class TenantHoliday : ITenantScoped, ISoftDeletable
{
    public int TenantHolidayId { get; set; }
    public int TenantId { get; set; }
    public DateOnly HolidayDate { get; set; }
    public string Name { get; set; } = string.Empty;
    public bool IsRecurring { get; set; }
    public bool IsActive { get; set; } = true;
    public Tenant? Tenant { get; set; }
}

/// <summary>
/// Logo de la marca de la compañía (Ajustes → Marca): una fila por (compañía, ranura) —lockup, lockup-inverted, mark,
/// mark-inverted— con el archivo en la base. Quitar el logo es soft delete (IsActive = 0, el binario se libera); subir otro
/// reutiliza la fila. La bitácora de cambios registra quién y cuándo sin el binario (<see cref="Content"/> no se audita).
/// Reglas: <see cref="BrandLogoRules"/>.
/// </summary>
[AuditEntity(Constants.EntityTypes.TenantLogo)]
public class TenantBrandLogo : ITenantScoped, ISoftDeletable, IAuditStamped
{
    public int TenantBrandLogoId { get; set; }
    public int TenantId { get; set; }
    /// <summary>Ranura (<see cref="BrandLogoSlots"/>).</summary>
    public string Slot { get; set; } = string.Empty;
    /// <summary>Tipo de contenido REAL (por cabecera): image/svg+xml, image/png, image/jpeg o image/webp.</summary>
    public string ContentType { get; set; } = string.Empty;
    public int SizeBytes { get; set; }
    /// <summary>SHA-256 del archivo en hexadecimal (ETag del endpoint).</summary>
    public string ContentHash { get; set; } = string.Empty;
    [NotAudited] public byte[] Content { get; set; } = [];
    public bool IsActive { get; set; } = true;
    [NotAudited] public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    [NotAudited] public int? CreatedBy { get; set; }
    /// <summary>Cuándo se subió o quitó por última vez (Last-Modified del endpoint).</summary>
    [NotAudited] public DateTime? UpdatedAtUtc { get; set; }
    [NotAudited] public int? UpdatedBy { get; set; }
    public Tenant? Tenant { get; set; }
}

/// <summary>Catálogo completo de capacidades de la plataforma (siempre vive en el esquema, activo o no).</summary>
public class ModuleDefinition
{
    public string ModuleKey { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string NameEn { get; set; } = string.Empty;
    public string? Description { get; set; }
    /// <summary>Agrupación de menú: Operacion, Almacen, Dinero, Equipos, Catalogo, Analisis, Sistema.</summary>
    public string Category { get; set; } = string.Empty;
    public string? DependsOnModuleKey { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
    /// <summary>Lote 1: módulo núcleo que ningún tenant puede apagar (LTL_GROUND, SYSTEM).</summary>
    public bool IsCore { get; set; }

    public ModuleDefinition? DependsOn { get; set; }
}

/// <summary>Encendido por tenant. Ausencia de fila = módulo apagado (default seguro).</summary>
[AuditEntity(Constants.EntityTypes.TenantModule)]
public class TenantModule : ITenantScoped
{
    public int TenantId { get; set; }
    public string ModuleKey { get; set; } = string.Empty;
    public bool IsEnabled { get; set; } = true;
    [NotAudited] public DateTime EnabledAtUtc { get; set; } = DateTime.UtcNow;
    public int? EnabledBy { get; set; }
    public Tenant? Tenant { get; set; }
    public ModuleDefinition? Module { get; set; }
}
