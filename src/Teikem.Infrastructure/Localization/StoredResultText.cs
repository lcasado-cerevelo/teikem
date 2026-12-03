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
        // motivo compuesto (p. ej. «encabezado | Fila 3 · campo: detalle»): tramo por tramo, con el detalle por fila traducido por partes (F4, H3: ImportResultText.Reason).
        // Ninguna plantilla lleva « | »: probar antes el texto completo solo dejaría que una plantilla que termina en un valor se tragara los tramos siguientes.
        if (stored.Contains(ImportResultText.PartSeparator, StringComparison.Ordinal)) return ImportResultText.Reason(localizer, stored, lang);
        return localizer.Localize(stored, lang);
    }
}
