using System.Globalization;
using SkiaSharp;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;

namespace Teikem.Infrastructure.Documents;

// ======================================================================================================================
// 2026-12-23 (pedido de Luis) — el «shopper» (la circular) de una oferta en PDF: encabezado con el logo y el nombre de la compañía, el titular, la vigencia en
// palabras y los renglones, por departamento, en tarjetas de tres columnas, de dos columnas grandes o en lista compacta. El precio grande es el de la oferta; el texto
// de precio, las letras pequeñas y el dato especial de cada producto salen tal como los escribieron (el sistema no agrega ni calcula textos). Al pie de CADA página, las
// letras pequeñas de la oferta y la vigencia.
// Lógica PURA: el modelo ya viene armado por OfferFlyerService (los mismos datos que la ficha de la oferta) y aquí solo se dibuja, con SkiaSharp y la fuente
// «Teikem Doc Sans», igual que el PDF de la orden de venta. Probado con xunit (OfferFlyerPdfTests), que lo lee de vuelta con PdfPig.
// ======================================================================================================================

/// <summary>
/// Un producto del shopper, ya resuelto en el idioma del documento. Price = el precio de oferta; PriceText = lo que va junto al precio («3 x $6», «c/u»); RegularPrice = el
/// de la lista general; FinePrint = sus letras pequeñas (varias líneas); Highlight = la etiqueta destacada. Photo = JPG o PNG (null = recuadro neutro). Department = el
/// encabezado bajo el que va (null = sin encabezado); los renglones vienen ya ordenados por departamento.
/// </summary>
public sealed record OfferFlyerPdfItem(string Name, string? Description, string? Presentation, decimal Price, string? PriceText = null, decimal? RegularPrice = null,
    string? FinePrint = null, string? Highlight = null, byte[]? Photo = null, string? Department = null);

public sealed record OfferFlyerPdfModel
{
    public string Lang { get; init; } = "es";
    public TenantFormat Format { get; init; } = TenantFormatRules.Defaults(TenantFormatRules.PuertoRico);
    /// <summary>OfferFlyerCodes.Grid3, Grid2 o List.</summary>
    public string Layout { get; init; } = OfferFlyerCodes.Grid3;
    public string CompanyName { get; init; } = string.Empty;
    public SalesOrderPdfLogo? Logo { get; init; }
    public string Title { get; init; } = string.Empty;
    public DateOnly ValidFrom { get; init; }
    public DateOnly? ValidTo { get; init; }
    public string? FinePrint { get; init; }
    /// <summary>false = la compañía no maneja fotos de productos: las tarjetas salen sin el hueco de la foto.</summary>
    public bool ShowPhotos { get; init; } = true;
    public IReadOnlyList<OfferFlyerPdfItem> Items { get; init; } = Array.Empty<OfferFlyerPdfItem>();
    public DateTime GeneratedAtUtc { get; init; }
}

/// <summary>Las etiquetas del shopper EN ESPAÑOL: son la llave del traductor (<c>Localization/en/shopper-de-la-oferta.json</c>).</summary>
public static class OfferFlyerPdfTexts
{
    public const string ValidRange = "Válido del {0} al {1}";
    public const string ValidOneDay = "Válido solo el {0}";
    public const string ValidFrom = "Válido desde el {0}";
    public const string Regular = "Reg. {0}";
    public const string Save = "Ahorre {0}";
    /// <summary>«Caja de 24 unidades».</summary>
    public const string PackOf = "{0} de {1} unidades";
    /// <summary>«Se vende por caja de 24 unidades» (producto con «Se vende solo por paquete»; 2026-12-30: la cantidad es la de la regla de venta).</summary>
    public const string SoldByPack = "Se vende por {0} de {1} unidades";
    /// <summary>El nombre del paquete de venta cuando ningún empaque del producto trae esas unidades.</summary>
    public const string GenericPack = "Paquete";
    public const string NoItems = "La oferta no tiene productos.";
    /// <summary>El encabezado de los productos sin categoría.</summary>
    public const string NoDepartment = "Otros";
    /// <summary>El encabezado del departamento que sigue en otra página.</summary>
    public const string Continued = "{0} (cont.)";
}

/// <summary>Los textos con huecos del shopper (la vigencia, la presentación).</summary>
public static class OfferFlyerText
{
    public static string Validity(DateOnly from, DateOnly? to, TenantFormat f, string lang, IMessageLocalizer? loc)
        => to is not DateOnly t ? F(OfferFlyerPdfTexts.ValidFrom, lang, loc, TenantFormatText.Date(from, f))
            : t == from ? F(OfferFlyerPdfTexts.ValidOneDay, lang, loc, TenantFormatText.Date(from, f))
            : F(OfferFlyerPdfTexts.ValidRange, lang, loc, TenantFormatText.Date(from, f), TenantFormatText.Date(t, f));

    /// <summary>Un texto con sus huecos, en el idioma del documento.</summary>
    public static string F(string es, string lang, IMessageLocalizer? loc, params object[] args)
        => string.Format(CultureInfo.InvariantCulture, loc is null ? es : loc.Localize(es, lang), args);
}

/// <summary>Dibuja el shopper en tamaño carta vertical. Las medidas son puntos con el origen ARRIBA a la izquierda (como el lienzo de Skia).</summary>
public static class OfferFlyerPdfRenderer
{
    private const float PageWidth = 612, PageHeight = 792;
    private const double Margin = 32, ContentWidth = PageWidth - 2 * Margin, Right = PageWidth - Margin, Top = 28, BottomEdge = PageHeight - 24;

    private static readonly SKColor Ink = new(17, 24, 39), Muted = new(75, 85, 99), Line = new(209, 213, 219), PhotoFill = new(243, 244, 246), PhotoIcon = new(176, 182, 192),
        Accent = new(196, 18, 48), GroupFill = new(253, 236, 239), BadgeFill = new(255, 209, 26);

    public static byte[] Render(OfferFlyerPdfModel m, IMessageLocalizer? localizer)
    {
        using var output = new MemoryStream();
        using (var w = new Writer(m, localizer, output)) w.Run();
        return output.ToArray();
    }

    /// <summary>Medidas de una tarjeta según el diseño: letras, alto de línea y altos mínimo y máximo.</summary>
    private sealed record CardStyle(int Columns, double Gap, double Pad, double Name, double NameLine, double Small, double SmallLine, int DescriptionLines, double Price, double Sub,
        double PriceText, double Fine, double FineLine, double PhotoMin, double PhotoMax);

    private static readonly CardStyle Three = new(3, 10, 8, 9.5, 11.5, 7.5, 9.5, 1, 25, 8.5, 9.5, 7.5, 9, 64, 112);
    private static readonly CardStyle Two = new(2, 14, 11, 13, 15.5, 9, 11.5, 2, 38, 11.5, 13, 9.5, 11.5, 84, 170);

    private sealed class Writer : IDisposable
    {
        private readonly OfferFlyerPdfModel _m;
        private readonly IMessageLocalizer? _loc;
        private readonly SKDocument _doc;
        private readonly Dictionary<(float Size, bool Bold), SKFont> _fonts = new();
        private readonly Dictionary<byte[], SKImage?> _images = new(ReferenceEqualityComparer.Instance);
        private readonly SKPaint _paint = new() { IsAntialias = true };
        private readonly string _validity;
        private readonly List<string> _finePrint;
        private SKCanvas _c = null!;

        public Writer(OfferFlyerPdfModel m, IMessageLocalizer? loc, Stream output)
        {
            _m = m;
            _loc = loc;
            _validity = OfferFlyerText.Validity(m.ValidFrom, m.ValidTo, m.Format, m.Lang, loc);
            _finePrint = FinePrintLines(m.FinePrint);
            var at = DateTime.SpecifyKind(m.GeneratedAtUtc, DateTimeKind.Utc);
            _doc = SKDocument.CreatePdf(output, new SKDocumentPdfMetadata { Title = m.Title, Author = m.CompanyName, Producer = "Teikem", Creator = "Teikem", Creation = at, Modified = at })
                ?? throw new InvalidOperationException("No se pudo crear el PDF.");
        }

        public void Dispose()
        {
            foreach (var f in _fonts.Values) f.Dispose();
            _paint.Dispose();
            _doc.Dispose();
            foreach (var i in _images.Values) i?.Dispose();   // después del documento: el PDF las lee al cerrarse
        }

        private string L(string es) => _loc is null ? es : _loc.Localize(es, _m.Lang);
        private string F(string es, params object[] args) => OfferFlyerText.F(es, _m.Lang, _loc, args);
        private string Money(decimal v) => TenantFormatText.Money(v, _m.Format);

        // ---------------------------------------------------------------- páginas

        /// <summary>Un producto con sus textos ya partidos en líneas: el nombre, la descripción, el texto de precio que no cabe al lado del precio (va debajo) y sus letras pequeñas.</summary>
        private sealed record Cell(OfferFlyerPdfItem Item, IReadOnlyList<string> Name, IReadOnlyList<string> Description, IReadOnlyList<string> PriceBelow, IReadOnlyList<string> Fine);

        /// <summary>Una fila: hasta tres tarjetas (o un renglón de la lista) del mismo departamento, con su alto mínimo.</summary>
        private sealed record Row(string? Department, bool StartsDepartment, IReadOnlyList<Cell> Cells, double Height)
        {
            public int FineLines => Cells.Max(c => c.Fine.Count);
            public int PriceLines => Cells.Max(c => c.PriceBelow.Count);
            public int NameLines => Cells.Max(c => c.Name.Count);
            public int DescriptionLines => Cells.Max(c => c.Description.Count);
            public bool HasPresentation => Cells.Any(c => !string.IsNullOrWhiteSpace(c.Item.Presentation));
            public bool HasSaving => Cells.Any(c => SavingOf(c.Item) is not null);
            public bool HasHighlight => Cells.Any(c => !string.IsNullOrWhiteSpace(c.Item.Highlight));
        }

        private sealed record Page(List<Row> Rows) { public double Used { get; set; } }

        private const double DepartmentHeight = 21, DepartmentGap = 7, DepartmentSpace = 12;

        private bool IsList => _m.Layout == OfferFlyerCodes.List;
        private CardStyle Style => _m.Layout == OfferFlyerCodes.Grid2 ? Two : Three;
        private static decimal? SavingOf(OfferFlyerPdfItem i) => OfferFlyerRules.Saving(i.Price, i.RegularPrice);

        public void Run()
        {
            var (bandTitle, bandSize) = FitTitle();
            var firstTop = HeaderHeight(bandTitle, bandSize) + Top + 12;
            const double nextTop = Top + 32;
            var bottom = BottomEdge - FooterHeight - 10;

            // primero se reparten las filas en páginas (así se sabe el total para «Página 1 de 3») y después se dibuja
            var pages = new List<Page> { new(new List<Row>()) };
            foreach (var row in BuildRows())
            {
                var page = pages[^1];
                var need = Space(row, page.Rows.Count == 0) + row.Height;
                if (page.Rows.Count > 0 && page.Used + need > bottom - (pages.Count == 1 ? firstTop : nextTop))
                {
                    pages.Add(page = new Page(new List<Row>()));
                    need = Space(row, true) + row.Height;
                }
                page.Rows.Add(row);
                page.Used += need;
            }

            var stretch = 0d;
            for (var p = 0; p < pages.Count; p++)
            {
                _c = _doc.BeginPage(PageWidth, PageHeight);
                if (p == 0) Header(bandTitle, bandSize); else SmallHeader();
                if (_m.Items.Count == 0) TextCenter(L(OfferFlyerPdfTexts.NoItems), Margin, ContentWidth, firstTop + 40, 12, color: Muted);
                var y = p == 0 ? firstTop : nextTop;
                // lo que sobra de la página se reparte en las fotos, hasta su máximo; la última no se estira más que la anterior
                var left = _m.ShowPhotos && !IsList && pages[p].Rows.Count > 0
                    ? Math.Clamp((bottom - y - pages[p].Used) / pages[p].Rows.Count, 0, Style.PhotoMax - Style.PhotoMin) : 0;
                stretch = p > 0 && p == pages.Count - 1 ? Math.Min(left, stretch) : left;
                for (var r = 0; r < pages[p].Rows.Count; r++)
                {
                    var row = pages[p].Rows[r];
                    if (row.Department is not null && (r == 0 || row.StartsDepartment))
                    {
                        if (r > 0) y += DepartmentSpace;
                        DepartmentHeader(row.StartsDepartment ? row.Department : F(OfferFlyerPdfTexts.Continued, row.Department), y);
                        y += DepartmentHeight + DepartmentGap;
                    }
                    else if (r > 0 && !IsList) y += Style.Gap;
                    var height = row.Height + stretch;
                    if (IsList) ListRow(row, y, height);
                    else
                        for (var i = 0; i < row.Cells.Count; i++) Card(row, row.Cells[i], Style, Margin + i * (CardWidth + Style.Gap), y, CardWidth, height);
                    y += height;
                }
                Footer(p + 1, pages.Count);
                _doc.EndPage();
            }
            _doc.Close();
        }

        private double CardWidth => (ContentWidth - Style.Gap * (Style.Columns - 1)) / Style.Columns;

        /// <summary>Lo que va antes de la fila: el encabezado del departamento (también al seguir en otra página) o la separación entre filas.</summary>
        private double Space(Row row, bool firstOfPage)
        {
            if (row.Department is not null && (firstOfPage || row.StartsDepartment)) return (firstOfPage ? 0 : DepartmentSpace) + DepartmentHeight + DepartmentGap;
            return firstOfPage || IsList ? 0 : Style.Gap;
        }

        private IEnumerable<Row> BuildRows()
        {
            var columns = IsList ? 1 : Style.Columns;
            for (var start = 0; start < _m.Items.Count;)
            {
                var department = _m.Items[start].Department;
                var end = start;
                while (end < _m.Items.Count && _m.Items[end].Department == department) end++;
                for (var i = start; i < end; i += columns)
                {
                    var row = new Row(department, i == start, _m.Items.Skip(i).Take(Math.Min(columns, end - i)).Select(ToCell).ToList(), 0);
                    yield return row with { Height = IsList ? ListHeight(row) : TextHeight(row, Style) + (_m.ShowPhotos ? Style.PhotoMin : 0) };
                }
                start = end;
            }
        }

        private Cell ToCell(OfferFlyerPdfItem i)
        {
            var (width, price, text, fine) = IsList ? (ListPriceWidth - 2, ListPriceSize, ListPriceText, ListFine) : (CardWidth - 2 * Style.Pad, Style.Price, Style.PriceText, Style.Fine);
            var below = string.IsNullOrWhiteSpace(i.PriceText) || FitsBeside(i, width, price, text) ? new List<string>() : Wrap(i.PriceText, width, text, bold: true, maxLines: 2);
            var name = IsList ? new List<string>() : Wrap(i.Name, width, Style.Name, bold: true, maxLines: 2);
            var description = IsList || string.IsNullOrWhiteSpace(i.Description) ? new List<string>() : Wrap(i.Description, width, Style.Small, maxLines: Style.DescriptionLines);
            return new Cell(i, name, description, below, FineLines(i.FinePrint, width, fine, OfferFlyerCodes.ItemFinePrintLines(_m.Layout)));
        }

        /// <summary>El alto de una fila de tarjetas sin la foto: el mismo en toda la fila para que nombres y precios queden alineados.</summary>
        private double TextHeight(Row r, CardStyle s)
            => 2 * s.Pad + 6 + r.NameLines * s.NameLine + r.DescriptionLines * s.SmallLine + (r.HasPresentation ? s.SmallLine : 0)
               + s.Price + 5 + (r.PriceLines > 0 ? r.PriceLines * (s.PriceText + 2.5) + s.Price * PriceDrop : 0) + (r.HasSaving ? s.Sub + 5 : 0) + (r.FineLines > 0 ? r.FineLines * s.FineLine + 3 : 0)
               + (r.HasHighlight && !_m.ShowPhotos ? BadgeHeight(s.Small) + 2 : 0);

        private void DepartmentHeader(string name, double y)
        {
            Fill(Margin, y, ContentWidth, DepartmentHeight, GroupFill, 5);
            Fill(Margin, y, 5, DepartmentHeight, Accent, 2);
            Text(Ellipsis(name, ContentWidth - 24, 12.5, bold: true), Margin + 13, y + DepartmentHeight / 2 + 4.4, 12.5, bold: true, color: Accent);
        }

        // ---------------------------------------------------------------- primitivas

        private SKFont Font(double size, bool bold)
        {
            var key = ((float)size, bold);
            if (!_fonts.TryGetValue(key, out var f))
                _fonts[key] = f = new SKFont(SalesOrderPdfRenderer.Face(bold), (float)size) { Subpixel = true, Edging = SKFontEdging.SubpixelAntialias };
            return f;
        }

        private static string Clean(string? text) => SalesOrderPdfRules.Writable(text, SalesOrderPdfRenderer.HasGlyph).Trim();

        private double Width(string text, double size, bool bold = false)
        {
            var t = Clean(text);
            return t.Length == 0 ? 0 : Font(size, bold).MeasureText(t);
        }

        private void Text(string text, double x, double baseline, double size, bool bold = false, SKColor? color = null)
        {
            var t = Clean(text);
            if (t.Length == 0) return;
            _paint.Style = SKPaintStyle.Fill;
            _paint.Color = color ?? Ink;
            _c.DrawText(t, (float)x, (float)baseline, SKTextAlign.Left, Font(size, bold), _paint);
        }

        private void TextRight(string text, double right, double baseline, double size, bool bold = false, SKColor? color = null)
            => Text(text, right - Width(text, size, bold), baseline, size, bold, color);

        private void TextCenter(string text, double x, double width, double baseline, double size, bool bold = false, SKColor? color = null)
            => Text(text, x + (width - Width(text, size, bold)) / 2, baseline, size, bold, color);

        private void Fill(double x, double y, double w, double h, SKColor color, double radius = 0)
        {
            _paint.Style = SKPaintStyle.Fill;
            _paint.Color = color;
            _c.DrawRoundRect(new SKRect((float)x, (float)y, (float)(x + w), (float)(y + h)), (float)radius, (float)radius, _paint);
        }

        private void Box(double x, double y, double w, double h, double radius)
        {
            _paint.Style = SKPaintStyle.Stroke;
            _paint.StrokeWidth = 0.75f;
            _paint.Color = Line;
            _c.DrawRoundRect(new SKRect((float)x, (float)y, (float)(x + w), (float)(y + h)), (float)radius, (float)radius, _paint);
        }

        private void HLine(double x1, double x2, double y, double width, SKColor color)
        {
            _paint.Style = SKPaintStyle.Stroke;
            _paint.StrokeWidth = (float)width;
            _paint.Color = color;
            _c.DrawLine((float)x1, (float)y, (float)x2, (float)y, _paint);
        }

        /// <summary>El texto en una sola línea de <paramref name="maxWidth"/>: si no cabe, se corta y termina en «…».</summary>
        private string Ellipsis(string? text, double maxWidth, double size, bool bold = false)
        {
            var t = Clean(text);
            if (Width(t, size, bold) <= maxWidth) return t;
            var cut = t.Length;
            while (cut > 0 && Width(t[..cut].TrimEnd() + "…", size, bold) > maxWidth) cut--;
            return t[..cut].TrimEnd() + "…";
        }

        /// <summary>El texto en renglones de <paramref name="maxWidth"/> (por palabras; una palabra que no cabe se corta por letras). Con tope, el último termina en «…».</summary>
        private List<string> Wrap(string? text, double maxWidth, double size, bool bold = false, int maxLines = int.MaxValue)
        {
            var lines = new List<string>();
            var words = new Queue<string>(Clean(text).Split(' ', StringSplitOptions.RemoveEmptyEntries));
            var current = string.Empty;
            while (words.Count > 0)
            {
                if (lines.Count == maxLines - 1)
                {
                    lines.Add(Ellipsis(string.Join(' ', words.Prepend(current).Where(w => w.Length > 0)), maxWidth, size, bold));
                    return lines;
                }
                var word = words.Dequeue();
                var candidate = current.Length == 0 ? word : current + " " + word;
                if (Width(candidate, size, bold) <= maxWidth) { current = candidate; continue; }
                if (current.Length > 0)
                {
                    lines.Add(current);
                    current = string.Empty;
                    words = new Queue<string>(words.Prepend(word));
                    continue;
                }
                var cut = word.Length - 1;
                while (cut > 1 && Width(word[..cut], size, bold) > maxWidth) cut--;
                lines.Add(word[..cut]);
                words = new Queue<string>(words.Prepend(word[cut..]));
            }
            if (current.Length > 0) lines.Add(current);
            return lines;
        }

        /// <summary>
        /// Un texto libre de varias líneas tal como se escribió: cada Enter empieza renglón (uno en blanco se respeta) y lo largo se parte por palabras. Si pasa de
        /// <paramref name="maxLines"/>, se corta y el último termina en «…».
        /// </summary>
        private List<string> FineLines(string? text, double maxWidth, double size, int maxLines)
        {
            if (string.IsNullOrWhiteSpace(text)) return new List<string>();
            var lines = text.Replace("\r\n", "\n").Split('\n').SelectMany(p => Wrap(p, maxWidth, size) is { Count: > 0 } w ? w : new List<string> { string.Empty }).ToList();
            if (lines.Count <= maxLines) return lines;
            var last = lines[maxLines - 1];
            while (last.Length > 0 && Width(last.TrimEnd() + "…", size) > maxWidth) last = last[..^1];
            return lines.Take(maxLines - 1).Append(last.TrimEnd() + "…").ToList();
        }

        /// <summary>El tamaño de letra más grande, hasta <paramref name="size"/>, con que el texto cabe en el ancho (nunca menos de <paramref name="min"/>).</summary>
        private double Shrink(string text, double maxWidth, double size, bool bold, double min)
        {
            while (size > min && Width(text, size, bold) > maxWidth) size -= 0.5;
            return size;
        }

        private SKImage? Image(byte[] data)
        {
            if (_images.TryGetValue(data, out var img)) return img;
            try { img = SKImage.FromEncodedData(data); }
            catch (Exception) { img = null; }   // una foto que no se puede leer no tumba el documento: sale el recuadro neutro
            return _images[data] = img;
        }

        private void DrawImage(SKImage img, double x, double y, double w, double h, double alignX = 0.5)
        {
            var (iw, ih) = SalesOrderPdfRules.Fit(img.Width, img.Height, w, h);
            var (left, top) = (x + (w - iw) * alignX, y + (h - ih) / 2);
            _c.DrawImage(img, new SKRect((float)left, (float)top, (float)(left + iw), (float)(top + ih)), new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        }

        /// <summary>La foto dentro de su hueco sin deformarse; sin foto, un recuadro neutro con el dibujo de una imagen.</summary>
        private void Photo(byte[]? data, double x, double y, double w, double h)
        {
            if (data is not null && Image(data) is { } img) { DrawImage(img, x, y, w, h); return; }
            Fill(x, y, w, h, PhotoFill, 5);
            var s = Math.Min(Math.Min(w, h) * 0.42, 34);
            var (cx, cy) = (x + w / 2, y + h / 2);
            var (l, t, r, b) = ((float)(cx - s * 0.6), (float)(cy - s * 0.45), (float)(cx + s * 0.6), (float)(cy + s * 0.45));
            _paint.Style = SKPaintStyle.Stroke;
            _paint.StrokeWidth = (float)Math.Max(0.8, s / 18);
            _paint.Color = PhotoIcon;
            _c.DrawRoundRect(new SKRect(l, t, r, b), (float)(s * 0.08), (float)(s * 0.08), _paint);
            _c.DrawCircle((float)(cx - s * 0.28), (float)(cy - s * 0.16), (float)(s * 0.09), _paint);
            using var path = new SKPath();
            path.MoveTo((float)(cx - s * 0.5), (float)(cy + s * 0.34));
            path.LineTo((float)(cx - s * 0.12), (float)(cy + s * 0.02));
            path.LineTo((float)(cx + s * 0.08), (float)(cy + s * 0.2));
            path.LineTo((float)(cx + s * 0.26), (float)(cy - s * 0.02));
            path.LineTo((float)(cx + s * 0.5), (float)(cy + s * 0.24));
            _c.DrawPath(path, _paint);
        }

        // ---------------------------------------------------------------- encabezado

        private const double LogoHeight = 46, BandPad = 12, ValiditySize = 13;

        private (List<string> Lines, double Size) FitTitle()
        {
            const double room = ContentWidth - 2 * BandPad;
            for (var size = 30.0; size > 17; size -= 1)
                if (Wrap(_m.Title, room, size, bold: true) is { Count: <= 1 } one) return (one, size);
            for (var size = 22.0; size > 14; size -= 1)
                if (Wrap(_m.Title, room, size, bold: true) is { Count: <= 2 } two) return (two, size);
            return (Wrap(_m.Title, room, 14, bold: true, maxLines: 2), 14);
        }

        private SKImage? LogoImage => _m.Logo is { } logo ? Image(logo.Content) : null;

        private double CompanyHeight => LogoImage is not null ? LogoHeight : 24;

        private static double BandHeight(List<string> title, double size) => BandPad + title.Count * size * 1.12 + ValiditySize + 8 + BandPad - 2;

        private double HeaderHeight(List<string> title, double size) => CompanyHeight + 10 + BandHeight(title, size);

        private void Header(List<string> title, double size)
        {
            var h = CompanyHeight;
            if (LogoImage is { } logo)
            {
                DrawImage(logo, Margin, Top, 190, LogoHeight, alignX: 0);
                TextRight(Ellipsis(_m.CompanyName, ContentWidth - 210, 14, bold: true), Right, Top + LogoHeight / 2 + 5, 14, bold: true);
            }
            else Text(Ellipsis(_m.CompanyName, ContentWidth, 19, bold: true), Margin, Top + 18, 19, bold: true);

            var y = Top + h + 10;
            Fill(Margin, y, ContentWidth, BandHeight(title, size), Accent, 9);
            y += BandPad - size * 0.14;
            foreach (var line in title) { y += size * 1.12; TextCenter(line, Margin, ContentWidth, y - size * 0.1, size, bold: true, color: SKColors.White); }
            TextCenter(_validity, Margin, ContentWidth, y + ValiditySize + 6, ValiditySize, color: SKColors.White);
        }

        /// <summary>De la segunda página en adelante: el titular y la vigencia en una línea.</summary>
        private void SmallHeader()
        {
            var room = Width(_validity, 9.5);
            Text(Ellipsis(_m.Title, ContentWidth - room - 16, 14, bold: true), Margin, Top + 14, 14, bold: true, color: Accent);
            TextRight(_validity, Right, Top + 14, 9.5, color: Muted);
            HLine(Margin, Right, Top + 22, 1.2, Accent);
        }

        // ---------------------------------------------------------------- precio

        private const double PriceTextGap = 4;
        /// <summary>Lo que baja el «$» de la línea del precio (parte del tamaño): el texto de debajo se separa eso para no tocarlo.</summary>
        private const double PriceDrop = 0.12;

        /// <summary>¿El texto de precio («c/u», «3 x $6») cabe al lado del precio grande? Si no, va debajo.</summary>
        private bool FitsBeside(OfferFlyerPdfItem i, double width, double size, double textSize)
            => Width(Money(i.Price), size, bold: true) + PriceTextGap + Width(i.PriceText ?? string.Empty, textSize, bold: true) <= width;

        /// <summary>El precio grande con su texto al lado o debajo; align 0.5 = al centro, 1 = a la derecha. Devuelve la línea base de lo último que escribió.</summary>
        private double PriceBlock(Cell c, double x, double width, double baseline, double size, double textSize, double align)
        {
            var price = Money(c.Item.Price);
            var beside = c.PriceBelow.Count == 0 && !string.IsNullOrWhiteSpace(c.Item.PriceText) ? c.Item.PriceText : null;
            var extra = beside is null ? 0 : PriceTextGap + Width(beside, textSize, bold: true);
            size = Shrink(price, width - extra, size, bold: true, min: 7);
            var pw = Width(price, size, bold: true);
            var left = x + (width - pw - extra) * align;
            Text(price, left, baseline, size, bold: true, color: Accent);
            if (beside is not null) Text(beside, left + pw + PriceTextGap, baseline, textSize, bold: true);
            if (c.PriceBelow.Count > 0) baseline += size * PriceDrop;
            foreach (var line in c.PriceBelow)
            {
                baseline += textSize + 2.5;
                Text(line, x + (width - Width(line, textSize, bold: true)) * align, baseline, textSize, bold: true);
            }
            return baseline;
        }

        /// <summary>El precio regular tachado y el ahorro, cuando el regular (lista general) es más alto que el de la oferta.</summary>
        private void SavingLine(OfferFlyerPdfItem i, double x, double width, double baseline, double size, double align)
        {
            if (SavingOf(i) is not decimal saving) return;
            var regular = F(OfferFlyerPdfTexts.Regular, Money(i.RegularPrice!.Value));
            var save = F(OfferFlyerPdfTexts.Save, Money(saving));
            double Total(double s) => Width(regular, s) + s * 0.7 + Width(save, s, bold: true);
            while (size > 5 && Total(size) > width) size -= 0.5;
            var left = x + (width - Total(size)) * align;
            var rw = Width(regular, size);
            Text(regular, left, baseline, size, color: Muted);
            HLine(left - 0.5, left + rw + 0.5, baseline - size * 0.3, 0.7, Muted);
            Text(save, left + rw + size * 0.7, baseline, size, bold: true);
        }

        private static double BadgeHeight(double size) => size + 6.5;

        /// <summary>El dato especial como etiqueta amarilla, con su esquina de arriba a la izquierda en (x, y).</summary>
        private void Badge(string text, double x, double y, double maxWidth, double size)
        {
            var h = BadgeHeight(size);
            size = Shrink(text, maxWidth - 12, size, bold: true, min: 6);
            var t = Ellipsis(text, maxWidth - 12, size, bold: true);
            Fill(x, y, Width(t, size, bold: true) + 12, h, BadgeFill, 3);
            Text(t, x + 6, y + h / 2 + size * 0.35, size, bold: true);
        }

        // ---------------------------------------------------------------- tarjeta

        private void Card(Row row, Cell cell, CardStyle s, double x, double y, double w, double h)
        {
            var i = cell.Item;
            Box(x, y, w, h, 7);
            var (ix, iw) = (x + s.Pad, w - 2 * s.Pad);
            var ty = y + s.Pad;
            if (_m.ShowPhotos)
            {
                var photo = h - TextHeight(row, s);
                Photo(i.Photo, ix, ty, iw, photo);
                ty += photo;
            }
            if (!string.IsNullOrWhiteSpace(i.Highlight)) Badge(i.Highlight, x + 5, y + 5, w - 10, s.Small);
            if (row.HasHighlight && !_m.ShowPhotos) ty += BadgeHeight(s.Small) + 2;
            ty += 6;
            for (var k = 0; k < cell.Name.Count; k++) TextCenter(cell.Name[k], ix, iw, ty + k * s.NameLine + s.Name * 0.85, s.Name, bold: true);
            // la descripción y la presentación siguen al nombre; el precio va a la misma altura en toda la fila
            ty += cell.Name.Count * s.NameLine;
            foreach (var line in cell.Description) { TextCenter(line, ix, iw, ty + s.Small * 0.9, s.Small, color: Muted); ty += s.SmallLine; }
            if (!string.IsNullOrWhiteSpace(i.Presentation)) TextCenter(Ellipsis(i.Presentation, iw, s.Small), ix, iw, ty + s.Small * 0.9, s.Small, color: Muted);

            var baseline = y + h - s.Pad - (row.FineLines > 0 ? row.FineLines * s.FineLine + 3 : 0) - (row.HasSaving ? s.Sub + 5 : 0) - (row.PriceLines > 0 ? row.PriceLines * (s.PriceText + 2.5) + s.Price * PriceDrop : 0) - 3;
            baseline = PriceBlock(cell, ix, iw, baseline, s.Price, s.PriceText, 0.5);
            if (SavingOf(i) is not null) { baseline += s.Sub + 5; SavingLine(i, ix, iw, baseline, s.Sub, 0.5); }
            baseline += 3;
            foreach (var line in cell.Fine) { baseline += s.FineLine; TextCenter(line, ix, iw, baseline, s.Fine); }
        }

        // ---------------------------------------------------------------- lista compacta

        private const double ListPriceWidth = 180, ListPriceSize = 18, ListPriceText = 9, ListFine = 7.5;

        private static string ListDetail(OfferFlyerPdfItem i) => string.Join(" · ", new[] { i.Description, i.Presentation }.Where(t => !string.IsNullOrWhiteSpace(t)));

        private static double ListPriceHeight(Cell c)
            => 18 + (c.PriceBelow.Count > 0 ? c.PriceBelow.Count * (ListPriceText + 2.5) + ListPriceSize * PriceDrop : 0) + (SavingOf(c.Item) is not null ? 12 : 0) + (c.Fine.Count > 0 ? c.Fine.Count * 9 + 2 : 0);

        private static double ListTextHeight(OfferFlyerPdfItem i) => 12 + (ListDetail(i).Length > 0 ? 11 : 0) + (string.IsNullOrWhiteSpace(i.Highlight) ? 0 : 17);

        private double ListHeight(Row row)
            => Math.Max(Math.Max(ListTextHeight(row.Cells[0].Item), ListPriceHeight(row.Cells[0])) + 11, _m.ShowPhotos ? 47 : 30);

        private void ListRow(Row row, double y, double h)
        {
            var cell = row.Cells[0];
            var i = cell.Item;
            HLine(Margin, Right, y + h, 0.6, Line);
            var x = Margin + 2;
            if (_m.ShowPhotos) { Photo(i.Photo, x, y + (h - 39) / 2, 39, 39); x += 48; }
            var room = Right - ListPriceWidth - 10 - x;
            var detail = ListDetail(i);
            var ty = y + (h - ListTextHeight(i)) / 2 + 9.5;
            Text(Ellipsis(i.Name, room, 10.5, bold: true), x, ty, 10.5, bold: true);
            if (detail.Length > 0) { ty += 11.5; Text(Ellipsis(detail, room, 8), x, ty, 8, color: Muted); }
            if (!string.IsNullOrWhiteSpace(i.Highlight)) Badge(i.Highlight, x, ty + 4, room, 7.5);

            var baseline = PriceBlock(cell, Right - ListPriceWidth, ListPriceWidth - 2, y + (h - ListPriceHeight(cell)) / 2 + 14.5, ListPriceSize, ListPriceText, 1);
            if (SavingOf(i) is not null) { baseline += 12; SavingLine(i, Right - ListPriceWidth, ListPriceWidth - 2, baseline, 8.5, 1); }
            baseline += 2;
            foreach (var line in cell.Fine) { baseline += 9; TextRight(line, Right - 2, baseline, ListFine); }
        }

        // ---------------------------------------------------------------- pie

        private const double FineSize = 7, FineLine = 8.8;

        /// <summary>
        /// Las letras pequeñas de la oferta, completas (nunca se cortan: son sus condiciones) y con sus saltos de línea. Si con ellos pasan de 14 renglones, van corridas
        /// para no comerse la página.
        /// </summary>
        private List<string> FinePrintLines(string? text)
        {
            var lines = FineLines(text, ContentWidth, FineSize, int.MaxValue);
            return lines.Count <= 14 ? lines : Wrap(text, ContentWidth, FineSize);
        }

        private double FooterHeight => 6 + _finePrint.Count * FineLine + 12;

        private void Footer(int page, int total)
        {
            var y = BottomEdge - FooterHeight;
            HLine(Margin, Right, y, 0.6, Line);
            y += 5;
            foreach (var line in _finePrint) { y += FineLine; Text(line, Margin, y, FineSize, color: Muted); }
            var baseline = BottomEdge;
            var number = string.Format(CultureInfo.InvariantCulture, L(SalesOrderPdfTexts.Page), page, total);
            var left = string.IsNullOrWhiteSpace(_m.CompanyName) ? _validity : $"{_validity} · {_m.CompanyName}";
            Text(Ellipsis(left, ContentWidth - Width(number, 8) - 16, 8, bold: true), Margin, baseline, 8, bold: true);
            TextRight(number, Right, baseline, 8, color: Muted);
        }
    }
}
