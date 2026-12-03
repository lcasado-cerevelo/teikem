using Teikem.Domain.Trips;
using Teikem.Infrastructure.Abstractions;

namespace Teikem.Infrastructure.Localization;

/// <summary>
/// Mensajes bilingües F4 (H1, plan §6.2-3, §6.4 y §6.5): los avisos al chofer (<see cref="DriverNotice"/>) se siguen guardando en español, ya armados
/// («Nuevo manifiesto 2026-0001»), y se traducen al MOSTRARLOS o al mandarlos por push con <see cref="IMessageLocalizer"/> (coincidencia inversa con
/// las plantillas de <c>DriverNoticeRules</c>), en el idioma de quien los lee. Así sirve también para los avisos viejos ya guardados.
/// Solo se traducen los que escribe el SISTEMA: el aviso que escribe la oficina (<see cref="DriverNoticeCodes.Message"/>) es texto libre y se queda
/// en el idioma en que se escribió (plan §6.3). Sin plantilla, el texto tal cual (nunca vacío ni error).
/// </summary>
public static class DriverNoticeText
{
    /// <summary>¿El aviso lo escribió el sistema (y por tanto tiene plantilla)? El de la oficina es texto libre.</summary>
    public static bool IsSystem(string? kind) => !string.Equals(kind, DriverNoticeCodes.Message, StringComparison.OrdinalIgnoreCase);

    /// <summary>Título y texto del aviso en el idioma pedido; un aviso de la oficina, sin traductor o sin plantilla, tal cual.</summary>
    public static (string Title, string? Body) Show(IMessageLocalizer? localizer, string? kind, string title, string? body, string? lang)
        => IsSystem(kind) ? (localizer.Show(title, lang) ?? title, localizer.Show(body, lang)) : (title, body);
}
