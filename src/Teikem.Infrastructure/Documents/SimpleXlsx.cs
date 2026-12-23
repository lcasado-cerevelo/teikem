using System.Globalization;
using System.IO.Compression;
using System.Text;

namespace Teikem.Infrastructure.Documents;

/// <summary>
/// 2026-12-23 — un libro de Excel (.xlsx) de UNA hoja con encabezado, sin librerías (el servidor solo sabía LEER .xlsx: ImportFileReader). Celdas: texto, número
/// (int o decimal, que Excel puede sumar), fecha (DateOnly) o vacía. El encabezado va en negritas, fijo al bajar y con filtro.
/// </summary>
public static class SimpleXlsx
{
    private const string Main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    private const string Rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    private const string Head = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";

    // estilos (posición en cellXfs)
    private const int HeaderStyle = 1, MoneyStyle = 2, DateStyle = 3, WrapStyle = 4;

    public static byte[] Write(string sheetName, IReadOnlyList<string> header, IReadOnlyList<IReadOnlyList<object?>> rows)
    {
        using var output = new MemoryStream();
        using (var zip = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            Add(zip, "[Content_Types].xml", $"{Head}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/></Types>");
            Add(zip, "_rels/.rels", $"{Head}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{Rel}/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>");
            Add(zip, "xl/workbook.xml", $"{Head}<workbook xmlns=\"{Main}\" xmlns:r=\"{Rel}\"><sheets><sheet name=\"{Escape(SheetName(sheetName))}\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>");
            Add(zip, "xl/_rels/workbook.xml.rels", $"{Head}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{Rel}/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Type=\"{Rel}/styles\" Target=\"styles.xml\"/></Relationships>");
            Add(zip, "xl/styles.xml", $"{Head}<styleSheet xmlns=\"{Main}\"><fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts><fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills><borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs><cellXfs count=\"5\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/><xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/><xf numFmtId=\"4\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyNumberFormat=\"1\"/><xf numFmtId=\"14\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyNumberFormat=\"1\"/><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyAlignment=\"1\"><alignment vertical=\"top\" wrapText=\"1\"/></xf></cellXfs><cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles></styleSheet>");
            Add(zip, "xl/worksheets/sheet1.xml", Sheet(header, rows));
        }
        return output.ToArray();
    }

    private static string Sheet(IReadOnlyList<string> header, IReadOnlyList<IReadOnlyList<object?>> rows)
    {
        var sb = new StringBuilder(Head).Append($"<worksheet xmlns=\"{Main}\"><sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"1\" topLeftCell=\"A2\" activePane=\"bottomLeft\" state=\"frozen\"/></sheetView></sheetViews><cols>");
        for (var c = 0; c < header.Count; c++)
        {
            var widest = Math.Max(header[c].Length, rows.Count == 0 ? 0 : rows.Max(r => r[c] is string s ? s.Split('\n').Max(l => l.Length) : 11));
            sb.Append(CultureInfo.InvariantCulture, $"<col min=\"{c + 1}\" max=\"{c + 1}\" width=\"{Math.Clamp(widest + 2, 9, 48)}\" customWidth=\"1\"/>");
        }
        sb.Append("</cols><sheetData><row r=\"1\">");
        for (var c = 0; c < header.Count; c++) Cell(sb, c, 1, header[c], HeaderStyle);
        sb.Append("</row>");
        for (var r = 0; r < rows.Count; r++)
        {
            sb.Append(CultureInfo.InvariantCulture, $"<row r=\"{r + 2}\">");
            for (var c = 0; c < rows[r].Count; c++) Cell(sb, c, r + 2, rows[r][c], 0);
            sb.Append("</row>");
        }
        sb.Append("</sheetData>");
        if (header.Count > 0) sb.Append(CultureInfo.InvariantCulture, $"<autoFilter ref=\"A1:{Column(header.Count - 1)}{rows.Count + 1}\"/>");
        return sb.Append("</worksheet>").ToString();
    }

    private static void Cell(StringBuilder sb, int column, int row, object? value, int style)
    {
        var at = $"{Column(column)}{row.ToString(CultureInfo.InvariantCulture)}";
        switch (value)
        {
            case null or "": break;
            case int n: sb.Append(CultureInfo.InvariantCulture, $"<c r=\"{at}\"><v>{n}</v></c>"); break;
            case decimal d: sb.Append(CultureInfo.InvariantCulture, $"<c r=\"{at}\" s=\"{MoneyStyle}\"><v>{d}</v></c>"); break;
            case DateOnly day: sb.Append(CultureInfo.InvariantCulture, $"<c r=\"{at}\" s=\"{DateStyle}\"><v>{(int)day.ToDateTime(TimeOnly.MinValue).ToOADate()}</v></c>"); break;
            case string s when s.Contains('\n'):   // varias líneas: la celda las respeta («ajustar texto»)
                sb.Append(CultureInfo.InvariantCulture, $"<c r=\"{at}\" s=\"{WrapStyle}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">{Escape(s)}</t></is></c>"); break;
            default: sb.Append(CultureInfo.InvariantCulture, $"<c r=\"{at}\" s=\"{style}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">{Escape(value.ToString()!)}</t></is></c>"); break;
        }
    }

    /// <summary>0 → A, 25 → Z, 26 → AA.</summary>
    internal static string Column(int index)
    {
        var s = string.Empty;
        for (var n = index + 1; n > 0; n = (n - 1) / 26) s = (char)('A' + (n - 1) % 26) + s;
        return s;
    }

    /// <summary>Nombre de hoja válido: sin []:*?/\ ni comilla al borde, y hasta 31 caracteres.</summary>
    private static string SheetName(string name)
    {
        var clean = new string(name.Where(c => !"[]:*?/\\".Contains(c) && !char.IsControl(c)).ToArray()).Trim('\'', ' ');
        if (clean.Length > 31) clean = clean[..31].Trim();
        return clean.Length == 0 ? "Hoja1" : clean;
    }

    /// <summary>Texto para XML: escapa los signos y quita los caracteres que XML no admite (Excel no abriría el libro).</summary>
    private static string Escape(string s)
    {
        var sb = new StringBuilder(s.Length);
        for (var i = 0; i < s.Length; i++)
        {
            var c = s[i];
            if (char.IsHighSurrogate(c) && i + 1 < s.Length && char.IsLowSurrogate(s[i + 1])) { sb.Append(c).Append(s[++i]); continue; }
            sb.Append(c switch
            {
                '&' => "&amp;", '<' => "&lt;", '>' => "&gt;", '"' => "&quot;",
                '\t' or '\n' or '\r' => c.ToString(),
                _ => c < ' ' || char.IsSurrogate(c) || c >= '\uFFFE' ? string.Empty : c.ToString(),
            });
        }
        return sb.ToString();
    }

    private static void Add(ZipArchive zip, string path, string xml)
    {
        using var w = new StreamWriter(zip.CreateEntry(path, CompressionLevel.Optimal).Open(), new UTF8Encoding(false));
        w.Write(xml);
    }
}
