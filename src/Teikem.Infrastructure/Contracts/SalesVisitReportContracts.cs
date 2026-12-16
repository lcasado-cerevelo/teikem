using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Contracts;

// 2026-12-15 (requerimientos 1, 12 y 14) — informe diario de visitas. App del vendedor (api/v1/sales-field/visit-report, sales.fieldtrack: solo lo suyo) y
// supervisor (api/v1/sales-analysis/visit-reports, sales.visitreport.review). Horas en UTC; días en la zona de la compañía («AAAA-MM-DD»). Los catálogos van por
// código (LookupCode.InternalCode) con su etiqueta en el idioma de la petición; las categorías del inventario y las marcas de la competencia, por PublicId.

// ================================================================ catálogos

/// <summary>Un valor de un catálogo cerrado: el código (lo que se manda) y su etiqueta en el idioma de la petición.</summary>
public sealed record SalesVisitCodeLabelDto(string Code, string Label);

/// <summary>Una categoría del inventario de la compañía: PublicId (lo que se manda), código corto («M»), etiqueta, las dos etiquetas, orden y si está activa.</summary>
public sealed record SalesVisitInventoryCategoryDto(Guid PublicId, string Code, string Label, IReadOnlyDictionary<string, string> Labels, int SortOrder, bool IsActive);

/// <summary>Una marca de la competencia de la compañía: PublicId (lo que se manda), nombre, orden y si está activa.</summary>
public sealed record SalesCompetitorBrandDto(Guid PublicId, string Name, int SortOrder, bool IsActive);

/// <summary>
/// Todo lo que el formulario ofrece para tocar: acciones (varias), con quién habló (una), razones de no orden (una), lugares de la competencia (recetario y piso),
/// las categorías del inventario y las marcas de la competencia (en la app solo las activas; en la configuración, todas).
/// </summary>
public sealed record SalesVisitReportCatalogDto(IReadOnlyList<SalesVisitCodeLabelDto> Actions, IReadOnlyList<SalesVisitCodeLabelDto> ContactRoles,
    IReadOnlyList<SalesVisitCodeLabelDto> NoOrderReasons, IReadOnlyList<SalesVisitCodeLabelDto> CompetitorPlaces,
    IReadOnlyList<SalesVisitInventoryCategoryDto> InventoryCategories, IReadOnlyList<SalesCompetitorBrandDto> CompetitorBrands);

/// <summary>Nueva categoría del inventario: código corto (1 a 6 letras o números), nombre en español y, opcional, en inglés; orden (0 a 9999; 100 por omisión).</summary>
public sealed record VisitInventoryCategoryCreateRequest(string? Code, string? LabelEs, string? LabelEn = null, int? SortOrder = null);

/// <summary>Cambiar una categoría (null = sin cambio): código, nombres, orden o activarla / darla de baja.</summary>
public sealed record VisitInventoryCategoryUpdateRequest(string? Code = null, string? LabelEs = null, string? LabelEn = null, int? SortOrder = null, bool? IsActive = null);

/// <summary>Nueva marca de la competencia: nombre (hasta 60) y orden (0 a 9999; 100 por omisión).</summary>
public sealed record CompetitorBrandCreateRequest(string? Name, int? SortOrder = null);

/// <summary>Cambiar una marca (null = sin cambio): nombre, orden o activarla / darla de baja.</summary>
public sealed record CompetitorBrandUpdateRequest(string? Name = null, int? SortOrder = null, bool? IsActive = null);

// ================================================================ formulario de una visita

/// <summary>Un renglón del inventario: la categoría (PublicId), su código corto, su etiqueta y la cantidad.</summary>
public sealed record SalesVisitInventoryItemDto(Guid CategoryPublicId, string Code, string Label, int Quantity);

/// <summary>Una marca de la competencia vista: lugar (PHARMACY_COUNTER o FLOOR), la marca del catálogo (BrandPublicId) o «otra» (IsOther, sin BrandPublicId) y el nombre.</summary>
public sealed record SalesVisitCompetitorDto(string Place, Guid? BrandPublicId, string Name, bool IsOther);

/// <summary>
/// Lo contestado de una visita. Saved = hay formulario guardado (false = son los valores iniciales sugeridos: ORDER si la visita tiene pedido, y el inventario, la
/// competencia y con quién habló de la última visita a ese cliente). Missing = qué le falta (FORM, ACTIONS, CONTACT_ROLE, NO_ORDER_REASON); Pending = le falta algo.
/// </summary>
public sealed record SalesVisitFormDto(Guid VisitPublicId, bool Saved, IReadOnlyList<string> Actions, string? ContactRole, string? ContactName, string? NoOrderReason,
    DateOnly? FollowUpDate, decimal? CollectionAmount, string? Note, IReadOnlyList<SalesVisitInventoryItemDto> Inventory, IReadOnlyList<SalesVisitCompetitorDto> Competitors,
    IReadOnlyList<string> Missing, bool Pending, DateTime? UpdatedAtUtc);

/// <summary>Lo que se dijo en la última visita (de cualquier vendedor de la compañía) a ese cliente: cuándo, quién, con quién habló, el inventario y la competencia.</summary>
public sealed record SalesVisitPreviousDto(Guid VisitPublicId, DateOnly Date, string? SellerName, string? ContactRole, string? ContactName,
    IReadOnlyList<SalesVisitInventoryItemDto> Inventory, IReadOnlyList<SalesVisitCompetitorDto> Competitors);

/// <summary>La última visita con formulario a un cliente (Found false y Previous null = nunca se llenó uno).</summary>
public sealed record SalesVisitLastDto(bool Found, SalesVisitPreviousDto? Previous);

/// <summary>Un contacto del cliente para escoger el nombre de «¿Con quién hablé?» (Role = el puesto que tiene en la ficha del cliente, texto libre).</summary>
public sealed record SalesVisitContactOptionDto(string Name, string? Role);

/// <summary>
/// Todo para pintar el formulario de una visita (la app): la visita (con duración, origen, pedidos ligados y la frecuencia de compra del cliente), el día y el estado
/// de su informe, si se puede cambiar (ReadOnly true = el día ya se sometió), el formulario (guardado o los valores iniciales), la última visita, los contactos del
/// cliente, su pueblo y si tiene pedido ligado.
/// </summary>
public sealed record SalesVisitFormContextDto(SalesFieldDayVisitDto Visit, DateOnly Date, string ReportStatus, bool ReadOnly, SalesVisitFormDto Form,
    SalesVisitPreviousDto? Previous, IReadOnlyList<SalesVisitContactOptionDto> Contacts, string? Town, bool HasLinkedOrder);

/// <summary>Un renglón del inventario que manda la app: la categoría (PublicId) y la cantidad (0 a 99999).</summary>
public sealed record SalesVisitInventoryRequest(Guid CategoryId, int Quantity);

/// <summary>Una marca que manda la app: lugar PHARMACY_COUNTER (recetario) o FLOOR (piso) y BrandId (PublicId del catálogo) u OtherName (texto, hasta 60).</summary>
public sealed record SalesVisitCompetitorRequest(string? Place, Guid? BrandId = null, string? OtherName = null);

/// <summary>
/// Guardar (borrador) el formulario de una visita: REEMPLAZA todo lo contestado (lo que no viene queda vacío). Se puede guardar a medias: lo que falte sale en
/// Missing. Acciones (códigos de SalesVisitAction), con quién habló (SalesVisitContactRole) y su nombre (hasta 100), la razón de no orden (SalesVisitNoOrderReason,
/// solo sin orden), la fecha de seguimiento (del día de la visita a un año), el inventario, la competencia, el monto cobrado (solo con COLLECTION) y la nota (hasta 1000).
/// </summary>
public sealed record SalesVisitFormRequest(IReadOnlyList<string>? Actions = null, string? ContactRole = null, string? ContactName = null, string? NoOrderReason = null,
    DateOnly? FollowUpDate = null, IReadOnlyList<SalesVisitInventoryRequest>? Inventory = null, IReadOnlyList<SalesVisitCompetitorRequest>? Competitors = null,
    decimal? CollectionAmount = null, string? Note = null);

// ================================================================ informe del día

/// <summary>
/// Una visita en el informe («3. Visitas y seguimiento»): la visita del día (orden, horas, duración y su origen, pedidos ligados, frecuencia de compra), el pueblo,
/// lo contestado (Form) y sus textos ya en el idioma de la petición: acciones, con quién habló, razón de no orden, el inventario («M4, T25») y las marcas de la
/// competencia en recetario y en piso.
/// </summary>
public sealed record SalesDailyVisitReportVisitDto(SalesFieldDayVisitDto Day, string? Town, SalesVisitFormDto Form, IReadOnlyList<string> ActionLabels,
    string? ContactRoleLabel, string? NoOrderReasonLabel, string InventoryText, IReadOnlyList<string> CompetitorsCounter, IReadOnlyList<string> CompetitorsFloor,
    bool HasLinkedOrder);

/// <summary>Un producto de un pedido del día: SKU, nombre y cantidad (lo confirmado).</summary>
public sealed record SalesDailyVisitReportOrderLineDto(string Sku, string Name, decimal Quantity);

/// <summary>
/// Un pedido del día («2. Órdenes del día»): cliente, pueblo, productos (con su texto y el de las cantidades), forma y término de pago, medio, total y la visita a la
/// que va ligado (null = sin visita: teléfono, mensaje…).
/// </summary>
public sealed record SalesDailyVisitReportOrderDto(Guid OrderPublicId, string Number, Guid ClientPublicId, string ClientName, string? Town,
    IReadOnlyList<SalesDailyVisitReportOrderLineDto> Lines, string ProductsText, string QuantityText, string? PaymentLabel, string? MediumCode, string? MediumLabel,
    decimal Total, Guid? VisitPublicId);

/// <summary>
/// El informe diario de visitas de un vendedor (las tres secciones de la plantilla). ReportPublicId null = todavía no se ha guardado nada (borrador «virtual»).
/// Status DRAFT o SUBMITTED; CanEdit = el vendedor puede cambiarlo (borrador). Summary = «1. Resumen del día» calculado; Orders = «2. Órdenes del día»; Visits =
/// «3. Visitas y seguimiento»; PendingVisitIds = las visitas que faltan por completar (no se somete con alguna); Narrative = el texto por párrafos en el idioma de la
/// petición (para el PDF y el correo). Months = la ventana de la frecuencia de compra.
/// </summary>
public sealed record SalesDailyVisitReportDto(Guid? ReportPublicId, DateOnly Date, int UserId, string UserName, string? RouteName, string Status, string StatusLabel,
    bool CanEdit, DateTime? SubmittedAtUtc, string? SubmittedByName, DateTime? ReopenedAtUtc, string? ReopenedByName, string? ReopenReason, string? RouteNote,
    string? Conclusion, int Months, SalesVisitDaySummary Summary, IReadOnlyList<SalesDailyVisitReportVisitDto> Visits, IReadOnlyList<SalesDailyVisitReportOrderDto> Orders,
    IReadOnlyList<Guid> PendingVisitIds, IReadOnlyList<string> Narrative);

/// <summary>Guardar el encabezado del día (borrador): Date (por omisión hoy), la ruta / pueblos (hasta 300) y las acciones para mañana (hasta 1000). null = vacío.</summary>
public sealed record SalesDailyVisitReportHeaderRequest(DateOnly? Date = null, string? RouteNote = null, string? Conclusion = null);

/// <summary>Someter el día (por omisión hoy). RouteNote y Conclusion: si vienen, se guardan antes de someter (null = se quedan como estaban).</summary>
public sealed record SalesDailyVisitReportSubmitRequest(DateOnly? Date = null, string? RouteNote = null, string? Conclusion = null);

/// <summary>Reabrir el informe sometido de un vendedor (UserId) en un día, con el motivo (obligatorio, hasta 500).</summary>
public sealed record SalesDailyVisitReportReopenRequest(int UserId, DateOnly Date, string? Reason);

// ================================================================ lista del supervisor

/// <summary>
/// Un informe en la lista del supervisor (uno por vendedor y día con visitas o informe guardado): estado, cuándo se sometió, visitas, completas y pendientes, pedidos
/// del día (y su total), seguimientos y si se reabrió alguna vez. ReportPublicId null = nadie ha guardado nada (borrador sin abrir).
/// </summary>
public sealed record SalesVisitReportListRowDto(Guid? ReportPublicId, DateOnly Date, int UserId, string UserName, string? RouteName, string Status, string StatusLabel,
    DateTime? SubmittedAtUtc, int VisitCount, int CompletedCount, int PendingCount, int OrderCount, decimal OrderTotal, int FollowUps, bool Reopened);

/// <summary>Totales de la lista: informes, sometidos, en borrador, visitas y visitas pendientes.</summary>
public sealed record SalesVisitReportListTotalsDto(int Reports, int Submitted, int Drafts, int Visits, int PendingVisits);

/// <summary>Los informes del período (más nuevos primero) con sus totales y los vendedores para el filtro.</summary>
public sealed record SalesVisitReportListDto(DateOnly From, DateOnly To, IReadOnlyList<SalesVisitReportListRowDto> Rows, SalesVisitReportListTotalsDto Totals,
    IReadOnlyList<SalesFieldSellerDto> Sellers);
