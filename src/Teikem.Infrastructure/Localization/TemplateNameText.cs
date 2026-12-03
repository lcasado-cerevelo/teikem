using Teikem.Domain.Constants;
using Teikem.Domain.Export;
using Teikem.Infrastructure.Abstractions;

namespace Teikem.Infrastructure.Localization;

/// <summary>
/// Mensajes bilingües F5 (K2, plan §6.2-10): nombres SEMBRADOS por el sistema que se traducen al MOSTRARLOS, sin cambiar la base.
/// <list type="bullet">
/// <item><b>Roles de plantilla.</b> <c>Role.Name</c> guarda la clave interna de la plantilla (<c>TenantAdmin</c>, <c>Dispatcher</c>…), igual en la plantilla de
/// sistema (TenantId NULL, <c>IsSystem</c>) y en el rol que cada compañía clona de ella (<c>IsSystem = 0</c>, mismo nombre). El código sigue usando esa clave
/// (<c>PermissionCatalog.CodesToPropagate</c>, el SQL de <c>logistica-db-update.sql</c>, <c>ProvisioningService</c>, la asignación de roles por nombre), así que
/// la traducción vive solo en la presentación: si el nombre guardado coincide EXACTO con una plantilla de <see cref="PermissionCatalog.RoleTemplateLabels"/>, se
/// muestra su etiqueta en el idioma pedido («Despachador» / «Dispatcher»). Un rol renombrado o creado por la compañía se muestra tal cual.</item>
/// <item><b>Plantilla de exportación «Formato estándar»</b> (<see cref="ExportCodes.DefaultTemplateName"/>): se traduce con el diccionario
/// (<c>Localization/en/nombres-plantillas.json</c>) solo si el nombre guardado es exactamente el sembrado. Los encabezados de columna de la plantilla NO se tocan
/// (contrato con terceros, plan §6.3).</item>
/// </list>
/// </summary>
public static class TemplateNameText
{
    /// <summary>¿El nombre guardado es el de una plantilla de rol del sistema (sin renombrar)?</summary>
    public static bool IsTemplateRole(string? name) => !string.IsNullOrEmpty(name) && PermissionCatalog.RoleTemplateLabels.ContainsKey(name);

    /// <summary>Nombre del rol para mostrar en el idioma pedido: la etiqueta de la plantilla si el nombre es el sembrado; si no, tal cual.</summary>
    public static string Role(string? name, string? lang)
    {
        if (string.IsNullOrEmpty(name)) return name ?? string.Empty;
        if (!PermissionCatalog.RoleTemplateLabels.TryGetValue(name, out var label)) return name;
        return MessageLocalizer.IsEnglish(lang) ? label.En : label.Es;
    }

    /// <summary>
    /// ¿El nombre que llega al guardar el rol es la etiqueta mostrada (en cualquier idioma) de la plantilla que el rol ya tiene? Entonces la persona no lo
    /// renombró: el editor solo devolvió lo que se le mostró y se conserva la clave interna.
    /// </summary>
    public static bool IsShownRoleName(string? stored, string? candidate)
    {
        if (string.IsNullOrEmpty(stored) || string.IsNullOrWhiteSpace(candidate)) return false;
        if (!PermissionCatalog.RoleTemplateLabels.TryGetValue(stored, out var label)) return false;
        var c = candidate.Trim();
        return string.Equals(c, label.Es, StringComparison.OrdinalIgnoreCase) || string.Equals(c, label.En, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>¿El nombre guardado es el de la plantilla de exportación sembrada (sin renombrar)?</summary>
    public static bool IsStandardExportTemplate(string? name) => string.Equals(name, ExportCodes.DefaultTemplateName, StringComparison.Ordinal);

    /// <summary>Nombre de la plantilla de exportación para mostrar: la sembrada, traducida si el diccionario la tiene; cualquier otra, tal cual.</summary>
    public static string ExportTemplate(IMessageLocalizer? localizer, string name, string? lang)
        => localizer is not null && !string.IsNullOrEmpty(lang) && IsStandardExportTemplate(name) ? localizer.Localize(name, lang) : name;

    /// <summary>¿El nombre que llega al guardar la plantilla es el nombre mostrado de la sembrada (en cualquier idioma)? Entonces se conserva el guardado.</summary>
    public static bool IsShownExportTemplateName(IMessageLocalizer? localizer, string? stored, string? candidate)
    {
        if (!IsStandardExportTemplate(stored) || string.IsNullOrWhiteSpace(candidate)) return false;
        var c = candidate.Trim();
        if (string.Equals(c, stored, StringComparison.OrdinalIgnoreCase)) return true;
        return localizer is not null && string.Equals(c, localizer.Localize(stored!, MessageLocalizer.English), StringComparison.OrdinalIgnoreCase);
    }
}

/// <summary>
/// F5 (K2): los nombres sembrados que se traducen con el diccionario. La clase termina en «Texts» para que <c>MessageHarvester</c> los coseche y
/// <c>MessageCoverageTests</c> exija su versión en inglés (los roles no pasan por aquí: su etiqueta es+en ya vive en <c>PermissionCatalog.RoleTemplateLabels</c>).
/// </summary>
public static class TemplateNameTexts
{
    /// <summary>La plantilla de exportación que recibe cada compañía la primera vez que consulta un alcance.</summary>
    public const string StandardExportTemplate = ExportCodes.DefaultTemplateName;
}
