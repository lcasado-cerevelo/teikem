using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>Constantes del shopper (la circular) de una oferta: topes de sus textos, formatos y diseños (2026-12-23).</summary>
public static class OfferFlyerCodes
{
    public const int MaxFinePrintLength = 1000;
    public const int MaxTitleLength = 120;
    /// <summary>Las letras pequeñas de UN renglón (texto libre, con sus saltos de línea).</summary>
    public const int MaxItemFinePrintLength = 300;
    /// <summary>El texto adicional de precio de un renglón («3 x $6», «c/u»): una línea.</summary>
    public const int MaxPriceTextLength = 60;
    /// <summary>El dato especial de un renglón («Nuevo», «Límite 6»): una línea, sale como etiqueta.</summary>
    public const int MaxHighlightLength = 40;

    public const string Pdf = "pdf";
    public const string Xlsx = "xlsx";
    public const string Csv = "csv";
    public static readonly IReadOnlyList<string> Formats = new[] { Pdf, Xlsx, Csv };

    /// <summary>Tarjetas en tres columnas (por omisión).</summary>
    public const string Grid3 = "grid3";
    /// <summary>Tarjetas grandes en dos columnas.</summary>
    public const string Grid2 = "grid2";
    /// <summary>Lista compacta: un renglón por producto.</summary>
    public const string List = "list";
    public static readonly IReadOnlyList<string> Layouts = new[] { Grid3, Grid2, List };

    /// <summary>Cuántos renglones de letras pequeñas de un producto caben en cada diseño; lo que pase de ahí se corta con «…».</summary>
    public static int ItemFinePrintLines(string layout) => layout switch { Grid2 => 6, List => 3, _ => 4 };

    /// <summary>El «departamento» de los productos sin categoría («Otros»), en el filtro departments.</summary>
    public const int NoDepartment = 0;
    /// <summary>Entre los niveles de la categoría: «Carnicería › Res».</summary>
    public const string PathSeparator = " › ";
}

/// <summary>
/// 2026-12-23 — reglas puras del shopper de una oferta (sin EF; OfferService y OfferFlyerService las traducen a 400). El precio que sale grande es OfferItem.Price, el mismo
/// que cobra la orden. Los tres textos de cada renglón son libres: se imprime lo que la persona escribió y nada más; solo se revisa el largo (decidido por Luis).
/// Mensajes públicos: el manual y la FAQ los citan tal cual.
/// </summary>
public static class OfferFlyerRules
{
    public static readonly string FinePrintTooLong = $"Las letras pequeñas no pueden pasar de {OfferFlyerCodes.MaxFinePrintLength} caracteres.";
    public static readonly string TitleTooLong = $"El titular del shopper no puede pasar de {OfferFlyerCodes.MaxTitleLength} caracteres.";
    public static readonly string ItemFinePrintTooLong = $"Las letras pequeñas del renglón no pueden pasar de {OfferFlyerCodes.MaxItemFinePrintLength} caracteres.";
    public static readonly string PriceTextTooLong = $"El texto de precio no puede pasar de {OfferFlyerCodes.MaxPriceTextLength} caracteres.";
    public static readonly string HighlightTooLong = $"El dato especial no puede pasar de {OfferFlyerCodes.MaxHighlightLength} caracteres.";
    public const string FormatInvalid = "El formato del shopper debe ser pdf, xlsx o csv.";
    public const string DepartmentsEmpty = "La oferta no tiene productos en los departamentos escogidos.";
    public const string LayoutInvalid = "El diseño del shopper debe ser grid3 (tres columnas), grid2 (dos columnas) o list (lista).";

    /// <summary>Recorta un texto del shopper (los saltos de línea de adentro se respetan, como \n); vacío = null (sin él); más largo que el tope = el mensaje dado.</summary>
    public static (string? Value, string? Error) NormalizeText(string? text, int max, string tooLong)
    {
        var v = text?.Replace("\r\n", "\n").Replace('\r', '\n').Trim();
        if (string.IsNullOrEmpty(v)) return (null, null);
        return v.Length > max ? (null, tooLong) : (v, null);
    }

    public static (string? Value, string? Error) NormalizeFinePrint(string? text) => NormalizeText(text, OfferFlyerCodes.MaxFinePrintLength, FinePrintTooLong);
    // el titular, el texto de precio y el dato especial van en una línea: un salto de línea se vuelve espacio
    public static (string? Value, string? Error) NormalizeTitle(string? text) => NormalizeText(text?.ReplaceLineEndings(" "), OfferFlyerCodes.MaxTitleLength, TitleTooLong);
    public static (string? Value, string? Error) NormalizePriceText(string? text) => NormalizeText(text?.ReplaceLineEndings(" "), OfferFlyerCodes.MaxPriceTextLength, PriceTextTooLong);
    public static (string? Value, string? Error) NormalizeHighlight(string? text) => NormalizeText(text?.ReplaceLineEndings(" "), OfferFlyerCodes.MaxHighlightLength, HighlightTooLong);
    public static (string? Value, string? Error) NormalizeItemFinePrint(string? text) => NormalizeText(text, OfferFlyerCodes.MaxItemFinePrintLength, ItemFinePrintTooLong);

    /// <summary>
    /// De la categoría raíz (el DEPARTAMENTO: Carnicería, Dairy, Produce…) a la del producto; vacía si no tiene categoría o ya no existe. No se queda dando vueltas si los
    /// datos trajeran un ciclo.
    /// </summary>
    public static IReadOnlyList<int> CategoryChain(int? categoryId, IReadOnlyDictionary<int, int?> parents)
    {
        var chain = new List<int>();
        for (var id = categoryId; id is int c && parents.ContainsKey(c) && !chain.Contains(c); id = parents[c]) chain.Insert(0, c);
        return chain;
    }

    /// <summary>El formato pedido, en minúsculas (vacío = pdf); desconocido = error.</summary>
    public static (string Value, string? Error) NormalizeFormat(string? format) => Pick(format, OfferFlyerCodes.Formats, OfferFlyerCodes.Pdf, FormatInvalid);

    /// <summary>El diseño pedido, en minúsculas (vacío = grid3); desconocido = error.</summary>
    public static (string Value, string? Error) NormalizeLayout(string? layout) => Pick(layout, OfferFlyerCodes.Layouts, OfferFlyerCodes.Grid3, LayoutInvalid);

    private static (string Value, string? Error) Pick(string? value, IReadOnlyList<string> valid, string fallback, string error)
    {
        var v = value?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(v)) return (fallback, null);
        return valid.Contains(v) ? (v, null) : (fallback, error);
    }

    /// <summary>Lo que se ahorra por unidad contra el precio regular (lista general); null si no hay precio regular o no es más alto que el de oferta.</summary>
    public static decimal? Saving(decimal price, decimal? regularPrice) => regularPrice is decimal r && r > price ? r - price : null;

    /// <summary>El nombre del archivo: «shopper-<c>nombre de la oferta</c>-20261223.pdf» sin acentos ni caracteres que no van en un nombre de archivo.</summary>
    public static string FileName(string offerName, DateOnly validFrom, string extension)
    {
        var plain = (offerName ?? string.Empty).Normalize(System.Text.NormalizationForm.FormD)
            .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)
            .Select(c => char.IsAsciiLetterOrDigit(c) ? char.ToLowerInvariant(c) : '-');
        var slug = string.Join('-', new string(plain.ToArray()).Split('-', StringSplitOptions.RemoveEmptyEntries));
        if (slug.Length > 60) slug = slug[..60].Trim('-');
        return $"shopper-{(slug.Length == 0 ? "oferta" : slug)}-{validFrom.ToString("yyyyMMdd", CultureInfo.InvariantCulture)}.{extension}";
    }
}
