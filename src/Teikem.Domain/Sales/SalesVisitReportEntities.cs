using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

// ======================================================================================================================
// 2026-12-15 (requerimientos 1, 12 y 14 de docs/ventas-y-rutas-plan-2026-12-15.md) — INFORME DIARIO DE VISITAS («PLANTILLA RESUMIDA – INFORME DIARIO DE
// VENTAS» del cliente: el informe de visitas y la plantilla son el mismo informe). El vendedor TOCA, no escribe: lo que el sistema sabe (visitas, horas, duración,
// pedidos, término de pago, pueblo, frecuencia de compra) se llena solo; por cada visita contesta las preguntas (qué hizo, con quién habló, por qué no hubo orden,
// inventario y competencia, cobro, nota) y al final SOMETE el día, que avisa al supervisor.
// Mapeo 1:1 con la sección «2026-12-15 — Informe diario de visitas» de logistica-db-update.sql.
// ======================================================================================================================

/// <summary>Códigos del informe diario de visitas: EntityType (bitácora y estatus), dominio de estatus y sus dos estatus.</summary>
public static class SalesVisitReportCodes
{
    /// <summary>EntityType de los informes y de los formularios de visita (bitácora SALES_VISIT_REPORT e historial de estatus).</summary>
    public const string EntityType = "SALES_VISIT_REPORT";
    /// <summary>Dominio de estatus (StatusCode) del informe del día.</summary>
    public const string StatusDomain = "SalesDailyVisitReportStatus";
    /// <summary>Borrador: el vendedor todavía lo llena (etapa inicial).</summary>
    public const string Draft = "DRAFT";
    /// <summary>Sometido: el vendedor lo envió; queda de solo lectura para él hasta que el supervisor lo reabra.</summary>
    public const string Submitted = "SUBMITTED";
    public static readonly string[] Statuses = { Draft, Submitted };
}

/// <summary>«¿Qué se hizo?» (varias): catálogo LookupCode «SalesVisitAction».</summary>
public static class SalesVisitActions
{
    public const string Domain = "SalesVisitAction";
    /// <summary>Tomé orden (se marca solo si la visita tiene un pedido ligado).</summary>
    public const string Order = "ORDER";
    /// <summary>Presenté la oferta.</summary>
    public const string Offer = "OFFER";
    /// <summary>Seguimiento (abre el calendario de la fecha de seguimiento).</summary>
    public const string FollowUp = "FOLLOWUP";
    /// <summary>Recogí cheque o cobro (abre el monto cobrado).</summary>
    public const string Collection = "COLLECTION";
    /// <summary>Envié información (mensaje o correo).</summary>
    public const string InfoSent = "INFO_SENT";
    /// <summary>Cierre telefónico.</summary>
    public const string PhoneClose = "PHONE_CLOSE";
    /// <summary>Propuesta enviada.</summary>
    public const string ProposalSent = "PROPOSAL_SENT";
    public static readonly string[] All = { Order, Offer, FollowUp, Collection, InfoSent, PhoneClose, ProposalSent };
}

/// <summary>«¿Con quién hablé?» (una): catálogo LookupCode «SalesVisitContactRole».</summary>
public static class SalesVisitContactRoles
{
    public const string Domain = "SalesVisitContactRole";
    public const string Buyer = "BUYER";
    /// <summary>Recetario (farmacia).</summary>
    public const string PharmacyCounter = "PHARMACY_COUNTER";
    /// <summary>Piso (tienda).</summary>
    public const string Floor = "FLOOR";
    public const string Owner = "OWNER";
    public const string Manager = "MANAGER";
    /// <summary>Nadie disponible.</summary>
    public const string Nobody = "NOBODY";
    public static readonly string[] All = { Buyer, PharmacyCounter, Floor, Owner, Manager, Nobody };
}

/// <summary>«Si no hubo orden, ¿por qué?» (una): catálogo LookupCode «SalesVisitNoOrderReason».</summary>
public static class SalesVisitNoOrderReasons
{
    public const string Domain = "SalesVisitNoOrderReason";
    public const string HasStock = "HAS_STOCK";
    public const string NoSpace = "NO_SPACE";
    public const string OtherSupplier = "OTHER_SUPPLIER";
    public const string InventoryClose = "INVENTORY_CLOSE";
    public const string NoAuthorized = "NO_AUTHORIZED";
    public const string Evaluating = "EVALUATING";
    public const string ComeBack = "COME_BACK";
    public static readonly string[] All = { HasStock, NoSpace, OtherSupplier, InventoryClose, NoAuthorized, Evaluating, ComeBack };
}

/// <summary>Dónde está la marca de la competencia: catálogo LookupCode «SalesVisitCompetitorPlace» (en recetario o en piso).</summary>
public static class SalesVisitCompetitorPlaces
{
    public const string Domain = "SalesVisitCompetitorPlace";
    public const string PharmacyCounter = "PHARMACY_COUNTER";
    public const string Floor = "FLOOR";
    public static readonly string[] All = { PharmacyCounter, Floor };
}

/// <summary>
/// Informe de un vendedor en un día de la compañía (uno por vendedor, día y compañía: UX_SalesDailyVisitReport_Day). Nace en BORRADOR la primera vez que el
/// vendedor guarda una visita o escribe la ruta; SOMETIDO = enviado al supervisor (solo lectura para el vendedor). El supervisor lo puede reabrir con motivo
/// (vuelve a BORRADOR; el motivo queda en ReopenReason y en el historial de estatus). Nunca DELETE.
/// </summary>
[AuditEntity(SalesVisitReportCodes.EntityType)]
public class SalesDailyVisitReport : ITenantScoped, IHasStatus, IAuditStamped
{
    public int SalesDailyVisitReportId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    /// <summary>El vendedor (el dueño de las jornadas y visitas del día).</summary>
    public int UserId { get; set; }
    /// <summary>Día de la compañía.</summary>
    public DateOnly ReportDate { get; set; }
    public int StatusCodeId { get; set; }
    /// <summary>Ruta y pueblos recorridos como los escribe el vendedor (opcional; si no, se arma con la ruta y los pueblos de los clientes visitados).</summary>
    public string? RouteNote { get; set; }
    /// <summary>«Acciones para mañana» / conclusión (sección 6 de la plantilla), opcional.</summary>
    public string? Conclusion { get; set; }
    public DateTime? SubmittedAtUtc { get; set; }
    public int? SubmittedBy { get; set; }
    public DateTime? ReopenedAtUtc { get; set; }
    public int? ReopenedBy { get; set; }
    public string? ReopenReason { get; set; }
    [NotAudited] public DateTime CreatedAtUtc { get; set; }
    public int? CreatedBy { get; set; }
    [NotAudited] public DateTime? UpdatedAtUtc { get; set; }
    public int? UpdatedBy { get; set; }
    [NotAudited] public byte[]? RowVersion { get; set; }
}

/// <summary>
/// El formulario de UNA visita (1:1 con SalesFieldVisit mientras esté activo: UX_SalesVisitReport_Visit filtrado). El día y el vendedor salen de la visita (su
/// llegada y su jornada), así que si se corrige la fecha de la visita el formulario se va con ella. Las acciones, el inventario y la competencia son listas
/// hijas que se reemplazan completas en cada guardado. Borrar el registro de la visita = IsActive 0 (visita y formulario), nunca DELETE.
/// </summary>
[AuditEntity(SalesVisitReportCodes.EntityType)]
public class SalesVisitReport : ITenantScoped, ISoftDeletable, IAuditStamped
{
    public int SalesVisitReportId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int SalesFieldVisitId { get; set; }
    /// <summary>Con quién habló (SalesVisitContactRole); NULL = todavía no lo dijo.</summary>
    public int? ContactRoleLookupId { get; set; }
    public string? ContactName { get; set; }
    /// <summary>Por qué no hubo orden (SalesVisitNoOrderReason); solo sin orden.</summary>
    public int? NoOrderReasonLookupId { get; set; }
    public DateOnly? FollowUpDate { get; set; }
    /// <summary>Monto cobrado (solo con la acción COLLECTION).</summary>
    public decimal? CollectionAmount { get; set; }
    public string? Note { get; set; }
    public bool IsActive { get; set; } = true;
    [NotAudited] public DateTime CreatedAtUtc { get; set; }
    public int? CreatedBy { get; set; }
    [NotAudited] public DateTime? UpdatedAtUtc { get; set; }
    public int? UpdatedBy { get; set; }
}

/// <summary>Una acción marcada en el formulario de una visita (SalesVisitAction). Lista hija: se reemplaza completa al guardar.</summary>
public class SalesVisitReportAction : ITenantScoped
{
    public int SalesVisitReportActionId { get; set; }
    public int TenantId { get; set; }
    public int SalesVisitReportId { get; set; }
    public int ActionLookupId { get; set; }
}

/// <summary>Inventario que tiene el cliente de una categoría («M4, T25» de la plantilla). Lista hija: se reemplaza completa al guardar.</summary>
public class SalesVisitReportInventory : ITenantScoped
{
    public int SalesVisitReportInventoryId { get; set; }
    public int TenantId { get; set; }
    public int SalesVisitReportId { get; set; }
    public int VisitInventoryCategoryId { get; set; }
    public int Quantity { get; set; }
}

/// <summary>Una marca de la competencia vista en el cliente, en recetario o en piso: del catálogo (CompetitorBrandId) o «otra» escrita (OtherName). Lista hija.</summary>
public class SalesVisitReportCompetitor : ITenantScoped
{
    public int SalesVisitReportCompetitorId { get; set; }
    public int TenantId { get; set; }
    public int SalesVisitReportId { get; set; }
    public int PlaceLookupId { get; set; }
    public int? CompetitorBrandId { get; set; }
    public string? OtherName { get; set; }
}

/// <summary>
/// Categoría del inventario que el vendedor cuenta en el cliente (Monitores, Tirillas, Lancetas, Lanzadores y las que configure la compañía). Code = código corto
/// de la plantilla (M, T, L, LD); LabelJson = nombre {"es":..,"en":..}. Configurable por compañía; nunca DELETE (IsActive 0).
/// </summary>
[AuditEntity(SalesVisitReportCodes.EntityType)]
public class VisitInventoryCategory : ITenantScoped, ISoftDeletable
{
    public int VisitInventoryCategoryId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public string Code { get; set; } = string.Empty;
    public string LabelJson { get; set; } = "{}";
    public int SortOrder { get; set; } = 100;
    public bool IsActive { get; set; } = true;
    [NotAudited] public DateTime CreatedAtUtc { get; set; }
}

/// <summary>Marca de la competencia (QC, Leader, Cardinal Health…), configurable por compañía; nunca DELETE (IsActive 0).</summary>
[AuditEntity(SalesVisitReportCodes.EntityType)]
public class CompetitorBrand : ITenantScoped, ISoftDeletable
{
    public int CompetitorBrandId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public string Name { get; set; } = string.Empty;
    public int SortOrder { get; set; } = 100;
    public bool IsActive { get; set; } = true;
    [NotAudited] public DateTime CreatedAtUtc { get; set; }
}
