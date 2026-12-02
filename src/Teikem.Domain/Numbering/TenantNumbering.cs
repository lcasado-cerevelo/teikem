using Teikem.Domain.Common;

namespace Teikem.Domain.Numbering;

/// <summary>
/// Lote 250 — patrón y reinicio de un documento de la compañía (dbo.TenantNumbering; único UQ_TenantNumbering (TenantId, Kind)). Sin fila =
/// patrón y reinicio de fábrica (<see cref="NumberDocumentCatalog"/>). Cambiar el patrón no toca el contador (NumberSequence): el consecutivo
/// sigue donde iba. «Restablecer» deja la fila con los valores de fábrica (no se borra: queda su historia en la bitácora).
/// </summary>
[AuditEntity(TenantNumberingCodes.EntityType)]
public class TenantNumbering : ITenantScoped
{
    public int TenantNumberingId { get; set; }
    public int TenantId { get; set; }
    /// <summary>Clave del documento (= NumberSequence.Kind): PURCHASE, SALESORDER, CLAIM…</summary>
    public string Kind { get; set; } = string.Empty;
    /// <summary>Patrón con comodines (NumberTemplate), ya validado contra el catálogo del documento.</summary>
    public string Pattern { get; set; } = string.Empty;
    /// <summary>NumberResetPeriods: NEVER, YEAR, MONTH o DAY.</summary>
    public string ResetPeriod { get; set; } = NumberResetPeriods.Never;
    [NotAudited] public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
    public int? UpdatedBy { get; set; }
}

public static class TenantNumberingCodes
{
    /// <summary>Código del EntityType de la bitácora (LookupCode 'EntityType').</summary>
    public const string EntityType = "TENANT_NUMBERING";
    public const int PatternMaxLength = NumberTemplate.MaxPatternLength;
    public const int ResetMaxLength = 10;

    /// <summary>409 al guardar o restablecer: el siguiente número que daría el patrón ya existe en ese documento.</summary>
    public static string NextExistsMessage(string number) => $"Con ese patrón el siguiente número ({number}) ya existe; suba el siguiente número.";
    /// <summary>409 al cambiar el siguiente número: solo hacia arriba.</summary>
    public static string BelowLastIssuedMessage(string lastIssued) => $"El siguiente número no puede ser menor que el último emitido ({lastIssued}).";
    /// <summary>400: el siguiente número falta o es menor que 1.</summary>
    public const string NextValueInvalidMessage = "El siguiente número debe ser 1 o más.";
    /// <summary>400: el envío y la factura del cliente llevan el contador de cada cliente; no hay un siguiente número de la compañía que subir.</summary>
    public const string NextValuePerClientMessage = "Este número lleva el consecutivo de cada cliente; no tiene un siguiente número de la compañía.";
}
