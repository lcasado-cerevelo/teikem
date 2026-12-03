using Teikem.Domain.Common;

namespace Teikem.Infrastructure.Localization;

/// <summary>Una columna de un CSV que arma el servidor con encabezado FIJO: su texto en español y en inglés.</summary>
public sealed record CsvColumn(string Es, string En);

/// <summary>
/// Mensajes bilingües F3 (docs/plan-mensajes-bilingues.md §6.2-5 y §6.4, regla 1): los CSV que el servidor arma con encabezados fijos los baja quien
/// hace la petición, así que los encabezados, el nombre del archivo y las etiquetas de los valores salen en el idioma de su pantalla
/// (<c>TenantContext.Lang</c>: X-Lang, ?lang= o Accept-Language). Cualquier idioma que no sea «en» es español (el de siempre, sin cambios).
/// <para>NO se usa para los encabezados que define el usuario (<c>ExportColumn.Header</c>, <c>OutputColumn.Header</c>): son contrato con terceros.</para>
/// </summary>
public static class LocalizedCsv
{
    /// <summary>El texto del idioma pedido: «en» → inglés; cualquier otro → español.</summary>
    public static string Pick(string? lang, string es, string en)
        => PreferredLanguageRules.Normalize(lang) == PreferredLanguageRules.English ? en : es;

    /// <summary>El texto de una columna en el idioma pedido.</summary>
    public static string Pick(string? lang, CsvColumn column) => Pick(lang, column.Es, column.En);

    /// <summary>La línea de encabezados (sin salto de línea) en el idioma pedido, con cada encabezado escapado como CSV.</summary>
    public static string HeaderLine(string? lang, IEnumerable<CsvColumn> columns, char delimiter = ',')
        => string.Join(delimiter, columns.Select(c => Escape(Pick(lang, c), delimiter)));

    /// <summary>
    /// Nombre del archivo en el idioma pedido: <c>{base}.{ext}</c> o, con <paramref name="stampUtc"/>, <c>{base}-yyyyMMdd-HHmm.{ext}</c>
    /// (la marca de tiempo no cambia con el idioma).
    /// </summary>
    public static string FileName(string? lang, string baseEs, string baseEn, DateTime? stampUtc = null, string extension = "csv")
    {
        var name = Pick(lang, baseEs, baseEn);
        return stampUtc is DateTime s ? $"{name}-{s:yyyyMMdd-HHmm}.{extension}" : $"{name}.{extension}";
    }

    /// <summary>Escapa un valor CSV: entre comillas (con las comillas dobladas) si trae el separador, comillas o saltos de línea; null → vacío.</summary>
    public static string Escape(string? value, char delimiter = ',')
    {
        if (string.IsNullOrEmpty(value)) return string.Empty;
        return value.Contains(delimiter) || value.Contains('"') || value.Contains('\n') || value.Contains('\r')
            ? "\"" + value.Replace("\"", "\"\"") + "\""
            : value;
    }

    /// <summary>Los bytes que se descargan: UTF-8 con BOM (Excel reconoce los acentos).</summary>
    public static byte[] Utf8WithBom(string csv)
        => System.Text.Encoding.UTF8.GetPreamble().Concat(System.Text.Encoding.UTF8.GetBytes(csv)).ToArray();
}

/// <summary>Un CSV listo para descargar: nombre en el idioma de la petición y contenido.</summary>
public sealed record CsvDownload(string FileName, string Content);
