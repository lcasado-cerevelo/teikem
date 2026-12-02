namespace Teikem.Infrastructure.Contracts;

// Lote 250 — numeración de los documentos de la compañía. El API y la pantalla son del lote B; estos contratos los usa TenantNumberingService.

/// <summary>
/// Un documento de la compañía con su numeración vigente. Pattern/ResetPeriod = los vigentes (IsFactory = los de fábrica); NextValue = el
/// siguiente consecutivo del contador de la compañía en el período de hoy; Example = cómo saldría el siguiente número ahora mismo (con
/// {client}/{consignee} vacíos si el patrón los lleva).
/// </summary>
public sealed record TenantNumberingDto(
    string Kind, string Name, string Group, string? ModuleKey,
    string Pattern, string ResetPeriod, bool IsFactory,
    string DefaultPattern, string DefaultResetPeriod,
    bool AcceptsClient, bool AcceptsConsignee, int MaxLength,
    long NextValue, string Example, DateTime? UpdatedAtUtc);

/// <summary>Cambiar el patrón y el reinicio de un documento (null en el reinicio = NEVER).</summary>
public sealed record TenantNumberingSaveRequest(string? Pattern, string? ResetPeriod);

/// <summary>Subir el siguiente número del contador de la compañía (solo hacia arriba).</summary>
public sealed record TenantNumberingNextRequest(long? NextValue);
