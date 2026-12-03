using Teikem.Infrastructure.Abstractions;

namespace Teikem.Infrastructure.Localization;

/// <summary>
/// Mensajes bilingües F3 (docs/plan-mensajes-bilingues.md §6.2-4 y §6.5): los mensajes de resultado que el servidor GUARDA en español (resultado de
/// un trabajo programado, de una corrida o de un envío de integración, motivo de la bandeja) no se migran. Al mostrarlos en un endpoint se traducen
/// al idioma de la petición si el diccionario (Localization/en/*.json) tiene su plantilla; si no, se muestran tal cual (nunca vacío ni error).
/// </summary>
public static class StoredResultText
{
    /// <summary>El texto guardado en el idioma pedido; sin traductor, sin texto o sin plantilla, el texto tal cual.</summary>
    public static string? Show(this IMessageLocalizer? localizer, string? stored, string? lang)
    {
        if (localizer is null || string.IsNullOrEmpty(stored) || string.IsNullOrEmpty(lang)) return stored;
        var whole = localizer.Localize(stored, lang);
        if (!string.Equals(whole, stored, StringComparison.Ordinal) || !stored.Contains(" | ", StringComparison.Ordinal)) return whole;
        // motivo compuesto (p. ej. «encabezado | Fila 3 · campo: detalle»): se traduce cada tramo que tenga plantilla; el detalle por fila de una importación es de la fase F4
        return string.Join(" | ", stored.Split(" | ").Select(part => localizer.Localize(part, lang)));
    }
}
