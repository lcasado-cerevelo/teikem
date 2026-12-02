namespace Teikem.Infrastructure.Contracts;

// Lote 250 — numeración de los documentos de la compañía. El API y la pantalla son del lote B; estos contratos los usa TenantNumberingService.

/// <summary>
/// Un documento de la compañía con su numeración vigente. Pattern/ResetPeriod = los vigentes (IsFactory = los de fábrica); NextValue = el
/// siguiente consecutivo del contador de la compañía en el período de hoy; Example = cómo saldría el siguiente número ahora mismo (con
/// {client}/{consignee} vacíos si el patrón los lleva). PerClient (Lote 251, tras el Lote 252) = el consecutivo es SIEMPRE de cada cliente (número de
/// envío, factura del cliente): el «Siguiente número» de la compañía no les aplica y la pestaña no lo deja editar.
/// </summary>
public sealed record TenantNumberingDto(
    string Kind, string Name, string Group, string? ModuleKey,
    string Pattern, string ResetPeriod, bool IsFactory,
    string DefaultPattern, string DefaultResetPeriod,
    bool AcceptsClient, bool AcceptsConsignee, int MaxLength,
    long NextValue, string Example, DateTime? UpdatedAtUtc, bool PerClient = false);

/// <summary>Cambiar el patrón y el reinicio de un documento (null en el reinicio = NEVER).</summary>
public sealed record TenantNumberingSaveRequest(string? Pattern, string? ResetPeriod);

/// <summary>Subir el siguiente número del contador de la compañía (solo hacia arriba).</summary>
public sealed record TenantNumberingNextRequest(long? NextValue);

/// <summary>Lote 251 — vista previa SIN guardar (el «ejemplo en vivo» de la pantalla): documento, patrón y reinicio tal como se escriben.</summary>
public sealed record TenantNumberingPreviewRequest(string? Kind, string? Pattern, string? ResetPeriod);

/// <summary>
/// Lote 251 — resultado de la vista previa. Error/ErrorField = el mismo mensaje (y campo: pattern o resetPeriod) que daría guardar (400), o null si vale.
/// Example = cómo saldría el siguiente número ahora mismo (null si el patrón no se puede dibujar); si el patrón lleva {client}/{consignee} se dibuja con
/// los códigos de muestra SampleClientCode/SampleConsigneeCode (UsesSampleCodes = true) y, con {client}, con el consecutivo 1 (cada cliente lleva su
/// cuenta). SuggestedResetPeriod = el reinicio que corresponde a los comodines de fecha escritos. NextValue = el consecutivo con el que se dibujó.
/// </summary>
public sealed record TenantNumberingPreviewDto(
    string Kind, string Pattern, string ResetPeriod,
    bool IsValid, string? Error, string? ErrorField,
    string? Example, long NextValue, string SuggestedResetPeriod,
    bool UsesClient, bool UsesConsignee, bool UsesSampleCodes,
    string SampleClientCode, string SampleConsigneeCode);
