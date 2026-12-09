using Teikem.Domain.Common;

namespace Teikem.Domain.Fleet;

/// <summary>
/// Lote 129 (dictado de Luis, 2026-10-19) — NIVEL DE ZONA: un grupo de zonas de despacho por compañía (Advance: METRO e ISLA; cada compañía los suyos o ninguno). Es un dato de la zona, no una
/// tarifa: la orden hereda el nivel de su zona de entrega y queda disponible en listas, filtros, Radar, vistas e indicadores. Las tarifas del chofer y del contrato PUEDEN llevar nivel (opcional).
/// DefaultDriverId: el chofer al que se le mandan las rutas de las zonas de este nivel que no tienen chofer propio (Advance: Isla se la entrega entera a un solo «chofer», una compañía externa).
/// </summary>
[AuditEntity(Constants.EntityTypes.ZoneGroup)]
public class ZoneGroup : ITenantScoped, ISoftDeletable
{
    public int ZoneGroupId { get; set; }
    public int TenantId { get; set; }
    public string Code { get; set; } = string.Empty;
    public string? Name { get; set; }
    public int SortOrder { get; set; }
    public int? DefaultDriverId { get; set; }
    /// <summary>
    /// Lote 263: hora de corte del nivel (TIME(0); NULL = sin corte, como Metro). Una orden de venta solicitada hasta esta hora INCLUSIVE (hora de la compañía) sale ese
    /// día; después, el siguiente día hábil (DispatchDayRules). El SQL le puso 11:00 a ISLA una sola vez (marca L263_ISLA_CUTOFF).
    /// </summary>
    public TimeOnly? CutoffTime { get; set; }
    public bool IsActive { get; set; } = true;

    public Driver? DefaultDriver { get; set; }
}

/// <summary>Reglas puras del nivel de zona.</summary>
public static class ZoneGroupRules
{
    public const int CodeMaxLength = 20;
    public const int NameMaxLength = 120;
    public const string CodeRequiredMessage = "Indique el código del nivel.";
    public static readonly string CodeTooLongMessage = $"El código del nivel admite como máximo {CodeMaxLength} caracteres.";
    public static readonly string NameTooLongMessage = $"El nombre del nivel admite como máximo {NameMaxLength} caracteres.";
    public const string DuplicateMessage = "Ya existe un nivel de zona con ese código.";
    public const string CodeImmutableMessage = "El código del nivel se fija al crearlo y no se puede cambiar.";
    public const string NotFoundMessage = "El nivel de zona no existe o está inactivo.";
    public const string DriverNotFoundMessage = "El chofer por omisión no existe o está inactivo.";
    public const string InUseMessage = "El nivel tiene zonas activas; quíteselo a las zonas antes de inactivarlo.";
    /// <summary>Lote 263: 400 en cutoffTime.</summary>
    public const string CutoffInvalidMessage = "La hora de corte debe tener el formato HH:mm (de 00:00 a 23:59).";

    /// <summary>
    /// Lote 263: la hora de corte «HH:mm» (también «H:mm»), de 00:00 a 23:59, sin segundos. (hora, null) si es válida; (null, mensaje) si no. Vacío también es error: para
    /// quitar el corte se manda clearCutoff.
    /// </summary>
    public static (TimeOnly? Cutoff, string? Error) ParseCutoff(string? raw)
    {
        var text = (raw ?? string.Empty).Trim();
        var parts = text.Split(':');
        if (parts.Length != 2 || parts[0].Length is < 1 or > 2 || parts[1].Length != 2
            || !parts[0].All(char.IsAsciiDigit) || !parts[1].All(char.IsAsciiDigit)) return (null, CutoffInvalidMessage);
        var (h, m) = (int.Parse(parts[0], System.Globalization.CultureInfo.InvariantCulture), int.Parse(parts[1], System.Globalization.CultureInfo.InvariantCulture));
        if (h > 23 || m > 59) return (null, CutoffInvalidMessage);
        return (new TimeOnly(h, m), null);
    }

    /// <summary>La hora de corte como «HH:mm» (null sin corte).</summary>
    public static string? FormatCutoff(TimeOnly? cutoff)
        => cutoff is TimeOnly c ? c.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture) : null;

    public static (string? Code, string? Error) NormalizeCode(string? raw)
    {
        var code = (raw ?? string.Empty).Trim().ToUpperInvariant();
        if (code.Length == 0) return (null, CodeRequiredMessage);
        if (code.Length > CodeMaxLength) return (null, CodeTooLongMessage);
        return (code, null);
    }

    public static (string? Name, string? Error) ValidateName(string? raw)
    {
        var name = (raw ?? string.Empty).Trim();
        if (name.Length == 0) return (null, null);
        return name.Length > NameMaxLength ? (null, NameTooLongMessage) : (name, null);
    }
}
