namespace Teikem.Infrastructure.Contracts;

// ======================================================================================================================
// Lote 248 — exención de producto por temporada (TaxExemptionPeriod). Permiso tax.manage, módulo TAX. Ruta /api/v1/tax/exemption-periods.
// ======================================================================================================================

/// <summary>Un producto escogido de un período SELECTED.</summary>
public sealed record TaxExemptionPeriodProductDto(Guid ProductPublicId, int ProductId, string Sku, string Name);

/// <summary>Una categoría de productos escogida de un período SELECTED (incluye sus subcategorías).</summary>
public sealed record TaxExemptionPeriodCategoryDto(int CategoryId, string Name);

/// <summary>
/// Un período. State (derivado de la fecha, sin StatusCode): SCHEDULED (empieza después: se edita todo), ACTIVE (vigente hoy: solo se mueve la fecha final o se
/// da de baja), ENDED (ya terminó) o INACTIVE (dado de baja). Scope: ALL (todos los productos) o SELECTED (Products y Categories). RowVersion (base64) va en el
/// PATCH para el control de concurrencia (409 si cambió).
/// 2026-12-30 — TaxScope: QUÉ se exime: ALL (todo el impuesto) o COMPONENTS (solo los componentes de ComponentCodes, códigos de la tasa: «STATE», «CITY»…; la línea
/// paga el resto). Con ALL, ComponentCodes va vacía. Scope sigue diciendo qué productos cubre.
/// </summary>
public sealed record TaxExemptionPeriodDto(Guid PublicId, string Name, string Reason, DateOnly ValidFrom, DateOnly ValidTo, string Scope, bool IsActive, string State,
    IReadOnlyList<TaxExemptionPeriodProductDto> Products, IReadOnlyList<TaxExemptionPeriodCategoryDto> Categories, string? RowVersion,
    string TaxScope, IReadOnlyList<string> ComponentCodes);

/// <summary>
/// Período nuevo. Todo obligatorio salvo la selección, que con SELECTED lleva al menos un producto (por PublicId) o una categoría (por id).
/// 2026-12-30 — TaxScope vacío = ALL (todo el impuesto); con COMPONENTS, ComponentCodes lleva de 1 a 10 códigos de componente de la tasa por omisión.
/// </summary>
public sealed record TaxExemptionPeriodRequest(string? Name = null, string? Reason = null, DateOnly? ValidFrom = null, DateOnly? ValidTo = null, string? Scope = null,
    IReadOnlyList<Guid>? ProductPublicIds = null, IReadOnlyList<int>? CategoryIds = null, string? TaxScope = null, IReadOnlyList<string>? ComponentCodes = null);

/// <summary>
/// PATCH: lo que no viene no cambia. ProductPublicIds / CategoryIds REEMPLAZAN la selección (lo quitado queda con IsActive = 0, lo que vuelve se reactiva).
/// TaxScope / ComponentCodes (2026-12-30): ComponentCodes reemplaza la lista; pasar a ALL la vacía.
/// Ya empezado, solo cambia ValidTo (de hoy en adelante); cualquier otro cambio (también lo que se exime) da 409.
/// </summary>
public sealed record TaxExemptionPeriodPatchRequest(string? Name = null, string? Reason = null, DateOnly? ValidFrom = null, DateOnly? ValidTo = null, string? Scope = null,
    IReadOnlyList<Guid>? ProductPublicIds = null, IReadOnlyList<int>? CategoryIds = null, string? RowVersion = null,
    string? TaxScope = null, IReadOnlyList<string>? ComponentCodes = null);
