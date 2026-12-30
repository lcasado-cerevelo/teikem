using System.Globalization;
using System.Text;
using SkiaSharp;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;

namespace Teikem.Infrastructure.Documents;

// ======================================================================================================================
// 2026-12-15 (requerimiento 13 del plan de ventas y rutas) — el PDF de la orden de venta que el vendedor le manda al cliente desde la app.
// Lógica PURA: el modelo ya viene armado por SalesOrderPdfService (que lee la base con el mismo acceso que GET /sales-orders/{id}); aquí
// solo se dibuja. Se escribe con SkiaSharp (la librería de imágenes que ya usa el servidor para las miniaturas) y la fuente «Teikem Doc Sans»
// incrustada en el ensamblado (subconjunto latino de Lato, SIL Open Font License 1.1: Documents/Fonts/LEEME.txt y OFL.txt; ~34 KB por estilo,
// porque el PDF de SkiaSharp incrusta la fuente entera), así el documento se ve igual en cualquier servidor y lleva acentos, ñ y símbolos. Probado con xunit (SalesOrderPdfTests), que lo lee de vuelta con PdfPig.
// SIN datos internos: ni costos, ni reservas, ni backorder, ni márgenes, ni listas de precios, ni autorizaciones.
// ======================================================================================================================

/// <summary>Un componente de un kit en la línea: SKU y nombre de la pieza, piezas por kit y total; SubstitutesSku = la pieza del kit que sustituye.</summary>
public sealed record SalesOrderPdfComponent(string Sku, string Name, decimal QtyPerKit, decimal TotalQty, string? SubstitutesSku = null);

/// <summary>
/// Una línea del documento. PriceSource = de dónde salió el precio (PriceSources: OFFER = oferta, CLIENT_LIST = precio especial del cliente, CHAIN_LIST = de su
/// cadena; cualquier otro = precio regular, sin etiqueta). Amount = el subtotal de la línea tal como lo guardó el sistema. 2026-12-30: Discount = el descuento por paquete del renglón
/// (0 = no lleva) y Amount = su neto; el importe (cantidad × precio) es la suma de los dos.
/// </summary>
public sealed record SalesOrderPdfLine(int LineNo, string Sku, string Description, decimal Quantity, decimal UnitPrice, decimal Amount,
    string? PriceSource = null, bool IsTaxExempt = false, IReadOnlyList<SalesOrderPdfComponent>? Components = null, decimal Discount = 0m);

/// <summary>Un renglón del impuesto ya con su etiqueta en el idioma del documento (p. ej. «IVU estatal», 10.5 %).</summary>
public sealed record SalesOrderPdfTax(string Label, decimal? Percent, decimal Amount, bool IsExempt = false);

/// <summary>El logo de la compañía (PNG, JPG o WebP; el SVG no se dibuja).</summary>
public sealed record SalesOrderPdfLogo(byte[] Content, string ContentType);

/// <summary>Todo lo que lleva el documento, ya resuelto (etiquetas de catálogo en el idioma del documento).</summary>
public sealed record SalesOrderPdfModel
{
    public string Lang { get; init; } = "es";
    public TenantFormat Format { get; init; } = TenantFormatRules.Defaults(TenantFormatRules.PuertoRico);
    public string CompanyName { get; init; } = string.Empty;
    public IReadOnlyList<string> CompanyAddress { get; init; } = Array.Empty<string>();
    public string? CompanyPhone { get; init; }
    public SalesOrderPdfLogo? Logo { get; init; }
    public string OrderNumber { get; init; } = string.Empty;
    /// <summary>Código del estatus (SalesOrderStatuses): DRAFT sale marcado «Borrador»; CANCELLED, «Cancelada».</summary>
    public string Status { get; init; } = SalesOrderStatuses.Requested;
    public DateOnly OrderDate { get; init; }
    public DateOnly? RequiredDate { get; init; }
    public string? SellerName { get; init; }
    public string ClientName { get; init; } = string.Empty;
    public string? ClientCode { get; init; }
    public IReadOnlyList<string> ClientAddress { get; init; } = Array.Empty<string>();
    public string? ClientPhone { get; init; }
    /// <summary>DELIVERY (entrega al consignatario) o PICKUP (recoge en el almacén).</summary>
    public string DeliveryMode { get; init; } = SalesDeliveryModes.Pickup;
    public string? ConsigneeName { get; init; }
    public IReadOnlyList<string> ConsigneeAddress { get; init; } = Array.Empty<string>();
    public string WarehouseName { get; init; } = string.Empty;
    public string? OrderMedium { get; init; }
    public string? PaymentMethod { get; init; }
    public string? PaymentTerm { get; init; }
    public bool IsConsignment { get; init; }
    public string? Notes { get; init; }
    public IReadOnlyList<SalesOrderPdfLine> Lines { get; init; } = Array.Empty<SalesOrderPdfLine>();
    public decimal Subtotal { get; init; }
    public decimal ShippingCharge { get; init; }
    /// <summary>Por qué lleva (o no) envío, ya en el idioma del documento; null = sin regla de envío.</summary>
    public string? ShippingReason { get; init; }
    public IReadOnlyList<SalesOrderPdfTax> Taxes { get; init; } = Array.Empty<SalesOrderPdfTax>();
    public decimal Total { get; init; }
    /// <summary>Cuándo se generó el documento (UTC); se muestra en la zona de la compañía al pie de cada página.</summary>
    public DateTime GeneratedAtUtc { get; init; }

    public bool IsDraft => string.Equals(Status, SalesOrderStatuses.Draft, StringComparison.OrdinalIgnoreCase);
    public bool IsCancelled => string.Equals(Status, SalesOrderStatuses.Cancelled, StringComparison.OrdinalIgnoreCase);
    public bool IsDelivery => string.Equals(DeliveryMode, SalesDeliveryModes.Delivery, StringComparison.OrdinalIgnoreCase);
}

/// <summary>
/// Las etiquetas del documento EN ESPAÑOL: son la llave del traductor de mensajes (<see cref="IMessageLocalizer"/>); el inglés vive en
/// <c>Localization/en/orden-de-venta-pdf.json</c> (y las que ya existían, en sales.json y _semilla.json). La prueba de cobertura de traducciones lo exige.
/// </summary>
public static class SalesOrderPdfTexts
{
    public const string Title = "Orden de venta";
    public const string OrderDate = "Fecha de la orden";
    public const string RequiredDate = "Fecha requerida";
    public const string Client = "Cliente";
    public const string Delivery = "Entrega";
    public const string DeliverTo = "Entregar a";
    public const string PickupAt = "Recoge en el almacén";
    public const string Seller = "Vendedor";
    public const string OrderMedium = "Medio del pedido";
    public const string PaymentMethod = "Forma de pago";
    public const string PaymentTerm = "Término de pago";
    public const string Consignment = "Consignación";
    public const string Phone = "Tel.";
    public const string ColSku = "SKU";
    public const string ColProduct = "Producto";
    public const string ColPriceType = "Tipo de precio";
    public const string ColQty = "Cant.";
    public const string ColPrice = "Precio";
    public const string ColAmount = "Importe";
    public const string PriceOffer = "Oferta";
    public const string PriceSpecial = "Precio especial";
    public const string PriceChain = "Precio de cadena";
    public const string PerKit = "por kit";
    public const string InsteadOf = "en lugar de";
    public const string Exempt = "exento";
    /// <summary>2026-12-30: el descuento por paquete de un renglón (y el de toda la orden, en los totales) y el neto del renglón.</summary>
    public const string PackDiscount = "Descuento por paquete";
    public const string Net = "Neto";
    public const string Subtotal = "Subtotal";
    public const string Shipping = "Cargo de envío";
    public const string Total = "Total";
    public const string Notes = "Notas";
    public const string NoLines = "La orden no tiene productos.";
    public const string Draft = "Borrador";
    public const string DraftNote = "Esta orden es un borrador: todavía no se ha enviado.";
    public const string Cancelled = "Cancelada";
    public const string CancelledNote = "Esta orden se canceló.";
    /// <summary>Pie de cada página: «Página 1 de 2».</summary>
    public const string Page = "Página {0} de {1}";
    /// <summary>Pie de cada página: cuándo se generó.</summary>
    public const string Generated = "Generado el {0}";
}

/// <summary>Reglas puras del documento: la etiqueta del tipo de precio, el nombre del archivo, el texto que la fuente puede escribir y el tamaño del logo.</summary>
public static class SalesOrderPdfRules
{
    /// <summary>La etiqueta (en español) del tipo de precio de una línea, igual que el chip de la app y de la web; null = precio regular (sin etiqueta).</summary>
    public static string? PriceKind(string? source) => source switch
    {
        PriceSources.Offer => SalesOrderPdfTexts.PriceOffer,
        PriceSources.ClientList => SalesOrderPdfTexts.PriceSpecial,
        PriceSources.ChainList => SalesOrderPdfTexts.PriceChain,
        _ => null,
    };

    /// <summary>«OV-00012.pdf»: el número de la orden sin caracteres que no van en un nombre de archivo.</summary>
    public static string FileName(string orderNumber)
    {
        var clean = new string((orderNumber ?? string.Empty).Trim().Select(c => char.IsLetterOrDigit(c) || c is '-' or '_' ? c : '-').ToArray()).Trim('-');
        return (clean.Length == 0 ? "orden" : clean) + ".pdf";
    }

    /// <summary>
    /// El texto que la fuente puede escribir: los saltos y tabuladores se vuelven espacio, los caracteres de control se quitan y un carácter que la fuente no
    /// tiene (<paramref name="has"/> = false) se cambia por su letra base si la tiene (ș → s) o, si no, por «?». Nunca lanza (un nombre raro no tumba el documento).
    /// </summary>
    public static string Writable(string? text, Func<int, bool> has)
    {
        if (string.IsNullOrEmpty(text)) return string.Empty;
        var sb = new StringBuilder(text.Length);
        var normalized = text.Normalize(NormalizationForm.FormC);
        for (var i = 0; i < normalized.Length; i++)
        {
            var c = normalized[i];
            if (c is '\r' or '\n' or '\t') { sb.Append(' '); continue; }
            if (char.IsControl(c)) continue;
            // un par sustituto (emoji y otros fuera del plano básico) cuenta como UN carácter
            var cp = char.IsHighSurrogate(c) && i + 1 < normalized.Length && char.IsLowSurrogate(normalized[i + 1]) ? char.ConvertToUtf32(c, normalized[++i]) : c;
            if (cp <= 0xFFFF && char.IsSurrogate((char)cp)) { sb.Append('?'); continue; }
            if (has(cp)) { sb.Append(char.ConvertFromUtf32(cp)); continue; }
            var decomposed = char.ConvertFromUtf32(cp).Normalize(NormalizationForm.FormD);
            var baseChar = decomposed.Length > 1 && !char.IsSurrogate(decomposed[0]) && has(decomposed[0]) ? decomposed[0] : '?';
            sb.Append(baseChar);
        }
        return sb.ToString();
    }

    /// <summary>Ancho y alto (píxeles) de un PNG o JPG leyendo su encabezado; null si no se reconoce (el renderizador lo pregunta también a Skia).</summary>
    public static (int Width, int Height)? ImageSize(byte[] data)
    {
        if (data is null || data.Length < 24) return null;
        // PNG: firma de 8 bytes y el bloque IHDR (ancho y alto big-endian en 16..23)
        if (data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47)
        {
            int w = (data[16] << 24) | (data[17] << 16) | (data[18] << 8) | data[19], h = (data[20] << 24) | (data[21] << 16) | (data[22] << 8) | data[23];
            return w > 0 && h > 0 ? (w, h) : null;
        }
        // JPG: se recorren los marcadores hasta el SOFn (C0..CF salvo C4, C8 y CC)
        if (data[0] == 0xFF && data[1] == 0xD8)
        {
            var i = 2;
            while (i + 9 < data.Length)
            {
                if (data[i] != 0xFF) { i++; continue; }
                var marker = data[i + 1];
                if (marker == 0xFF) { i++; continue; }
                if (marker is 0xD8 or 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue; }
                var len = (data[i + 2] << 8) | data[i + 3];
                if (marker >= 0xC0 && marker <= 0xCF && marker is not (0xC4 or 0xC8 or 0xCC))
                {
                    int h = (data[i + 5] << 8) | data[i + 6], w = (data[i + 7] << 8) | data[i + 8];
                    return w > 0 && h > 0 ? (w, h) : null;
                }
                if (len < 2) return null;
                i += 2 + len;
            }
        }
        return null;
    }

    /// <summary>El logo cabe en una caja de <paramref name="maxWidth"/> × <paramref name="maxHeight"/> puntos sin deformarse.</summary>
    public static (double Width, double Height) Fit(int width, int height, double maxWidth, double maxHeight)
    {
        if (width <= 0 || height <= 0) return (0, 0);
        var scale = Math.Min(maxWidth / width, maxHeight / height);
        return (width * scale, height * scale);
    }
}

/// <summary>
/// Dibuja el PDF de la orden de venta en tamaño carta: encabezado con el logo y los datos de la compañía, el número, las fechas y la marca de borrador o
/// cancelada; el cliente y la entrega; vendedor, medio del pedido, forma y término de pago; la tabla de líneas (con los componentes de los kits) que se parte
/// en páginas repitiendo el encabezado; los totales tal como los guardó el sistema; las notas, y al pie de cada página «Página X de Y» y cuándo se generó.
/// Las medidas son puntos con el origen ABAJO a la izquierda (como el PDF); Skia dibuja con el origen arriba, y la conversión vive en las primitivas.
/// </summary>
public static class SalesOrderPdfRenderer
{
    private const float PageWidth = 612, PageHeight = 792;
    private const double Margin = 40, ContentWidth = PageWidth - 2 * Margin, Right = PageWidth - Margin;
    private const double FooterTop = 56, Bottom = FooterTop + 12;

    private static readonly SKColor Ink = new(17, 24, 39), Muted = new(75, 85, 99), Rule = new(209, 213, 219), HeadFill = new(229, 231, 235),
        Stripe = new(246, 247, 249), DraftFill = new(254, 243, 199), DraftInk = new(146, 64, 14), CancelFill = new(254, 226, 226), CancelInk = new(185, 28, 28);

    // columnas de la tabla: #, SKU, producto (lo que sobra), tipo de precio, cantidad, precio, importe
    private const double ColNo = 22, ColSku = 74, ColKind = 74, ColQty = 46, ColPrice = 64, ColAmount = 74;
    private const double ColProduct = ContentWidth - ColNo - ColSku - ColKind - ColQty - ColPrice - ColAmount;
    private const double Pad = 4;

    private static readonly Lazy<SKTypeface> RegularFace = new(() => LoadFace("TeikemDocSans-Regular.ttf"));
    private static readonly Lazy<SKTypeface> BoldFace = new(() => LoadFace("TeikemDocSans-Bold.ttf"));

    private static SKTypeface LoadFace(string file)
    {
        var name = $"Teikem.Infrastructure.Documents.Fonts.{file}";
        using var stream = typeof(SalesOrderPdfRenderer).Assembly.GetManifestResourceStream(name)
            ?? throw new InvalidOperationException($"Falta la fuente incrustada {name}.");
        using var copy = new MemoryStream();
        stream.CopyTo(copy);
        return SKTypeface.FromData(SKData.CreateCopy(copy.ToArray())) ?? throw new InvalidOperationException($"No se pudo leer la fuente {name}.");
    }

    /// <summary>La fuente de los documentos (la usa también el shopper de la oferta: OfferFlyerPdfRenderer).</summary>
    internal static SKTypeface Face(bool bold) => bold ? BoldFace.Value : RegularFace.Value;

    /// <summary>
    /// La fuente lista para medir y escribir en un PDF (la usan todos los documentos dibujados con Skia). Sin «hinting» y con medidas lineales: con el valor por
    /// omisión, en Linux (FreeType) el avance de cada letra se redondeaba al píxel entero y el PDF salía con huecos dentro de las palabras («Pre c io»). Así el
    /// avance es el de la fuente, igual en cualquier sistema.
    /// </summary>
    internal static SKFont DocumentFont(SKTypeface face, double size)
        => new(face, (float)size) { Subpixel = true, LinearMetrics = true, Hinting = SKFontHinting.None, Edging = SKFontEdging.SubpixelAntialias };

    /// <summary>¿La fuente del documento tiene la letra? (para <see cref="SalesOrderPdfRules.Writable"/>).</summary>
    public static bool HasGlyph(int codepoint) => RegularFace.Value.ContainsGlyph(codepoint);

    /// <summary>Los bytes del PDF. <paramref name="localizer"/> traduce las etiquetas al inglés (null = español tal cual).</summary>
    public static byte[] Render(SalesOrderPdfModel m, IMessageLocalizer? localizer)
    {
        using var output = new MemoryStream();
        using (var w = new Writer(m, localizer, output)) w.Run();
        return output.ToArray();
    }

    private sealed class Writer : IDisposable
    {
        private readonly SalesOrderPdfModel _m;
        private readonly IMessageLocalizer? _loc;
        private readonly SKDocument _doc;
        private readonly Dictionary<(float Size, bool Bold), SKFont> _fonts = new();
        private readonly SKPaint _paint = new() { IsAntialias = true };
        /// <summary>Lo que se dibuja en cada página; se guarda para escribir el pie con el total de páginas al final.</summary>
        private readonly List<List<Action<SKCanvas>>> _pages = new();
        private List<Action<SKCanvas>> _page = null!;
        private double _y;

        public Writer(SalesOrderPdfModel m, IMessageLocalizer? loc, Stream output)
        {
            _m = m;
            _loc = loc;
            var meta = new SKDocumentPdfMetadata
            {
                Title = $"{L(SalesOrderPdfTexts.Title)} {m.OrderNumber}", Producer = "Teikem", Creator = "Teikem",
                Creation = DateTime.SpecifyKind(m.GeneratedAtUtc, DateTimeKind.Utc), Modified = DateTime.SpecifyKind(m.GeneratedAtUtc, DateTimeKind.Utc),
            };
            _doc = SKDocument.CreatePdf(output, meta) ?? throw new InvalidOperationException("No se pudo crear el PDF.");
        }

        public void Dispose()
        {
            foreach (var f in _fonts.Values) f.Dispose();
            _paint.Dispose();
            _doc.Dispose();
        }

        private string L(string es) => _loc is null ? es : _loc.Localize(es, _m.Lang);
        private string Money(decimal v) => TenantFormatText.Money(v, _m.Format);
        private string Qty(decimal v) => TenantFormatText.Quantity(v, _m.Format);

        public void Run()
        {
            NewPage();
            Header();
            Parties();
            Details();
            Table();
            Totals();
            NotesBlock();
            Footers();
            foreach (var page in _pages)
            {
                var canvas = _doc.BeginPage(PageWidth, PageHeight);
                foreach (var draw in page) draw(canvas);
                _doc.EndPage();
            }
            _doc.Close();
        }

        // ---------------------------------------------------------------- primitivas

        private void NewPage()
        {
            _page = new List<Action<SKCanvas>>();
            _pages.Add(_page);
            _y = PageHeight - Margin;
        }

        /// <summary>Si no caben <paramref name="height"/> puntos antes del pie, página nueva. Devuelve true si cambió de página.</summary>
        private bool Ensure(double height)
        {
            if (_y - height >= Bottom) return false;
            NewPage();
            return true;
        }

        private SKFont Font(double size, bool bold)
        {
            var key = ((float)size, bold);
            if (!_fonts.TryGetValue(key, out var f))
                _fonts[key] = f = DocumentFont(Face(bold), size);
            return f;
        }

        private static string Clean(string? text) => SalesOrderPdfRules.Writable(text, HasGlyph);

        private double Width(string text, double size, bool bold = false)
        {
            var t = Clean(text);
            return t.Length == 0 ? 0 : Font(size, bold).MeasureText(t);
        }

        private static float Y(double pdfY) => (float)(PageHeight - pdfY);

        private void Text(string text, double x, double baseline, double size, bool bold = false, SKColor? color = null)
        {
            var t = Clean(text);
            if (t.Length == 0) return;
            var font = Font(size, bold);
            var c = color ?? Ink;
            _page.Add(canvas =>
            {
                _paint.Style = SKPaintStyle.Fill;
                _paint.Color = c;
                canvas.DrawText(t, (float)x, Y(baseline), SKTextAlign.Left, font, _paint);
            });
        }

        private void TextRight(string text, double right, double baseline, double size, bool bold = false, SKColor? color = null)
            => Text(text, right - Width(text, size, bold), baseline, size, bold, color);

        private static SKRect Rect(double x, double y, double width, double height) => new((float)x, Y(y + height), (float)(x + width), Y(y));

        private void Fill(double x, double y, double width, double height, SKColor color, double radius = 0)
        {
            var r = Rect(x, y, width, height);
            _page.Add(canvas =>
            {
                _paint.Style = SKPaintStyle.Fill;
                _paint.Color = color;
                if (radius > 0) canvas.DrawRoundRect(r, (float)radius, (float)radius, _paint);
                else canvas.DrawRect(r, _paint);
            });
        }

        private void Box(double x, double y, double width, double height, double radius = 4)
        {
            var r = Rect(x, y, width, height);
            _page.Add(canvas =>
            {
                _paint.Style = SKPaintStyle.Stroke;
                _paint.StrokeWidth = 0.75f;
                _paint.Color = Rule;
                canvas.DrawRoundRect(r, (float)radius, (float)radius, _paint);
            });
        }

        private void HLine(double x1, double x2, double y, double width = 0.75, SKColor? color = null)
        {
            var c = color ?? Rule;
            _page.Add(canvas =>
            {
                _paint.Style = SKPaintStyle.Stroke;
                _paint.StrokeWidth = (float)width;
                _paint.Color = c;
                canvas.DrawLine((float)x1, Y(y), (float)x2, Y(y), _paint);
            });
        }

        /// <summary>Parte el texto en renglones que caben en <paramref name="maxWidth"/> (por palabras; una palabra que no cabe se corta por letras).</summary>
        private List<string> Wrap(string? text, double maxWidth, double size, bool bold = false)
        {
            var lines = new List<string>();
            var clean = Clean(text).Trim();
            if (clean.Length == 0) return lines;
            var current = string.Empty;
            foreach (var word in clean.Split(' ', StringSplitOptions.RemoveEmptyEntries))
            {
                var candidate = current.Length == 0 ? word : current + " " + word;
                if (Width(candidate, size, bold) <= maxWidth) { current = candidate; continue; }
                if (current.Length > 0) lines.Add(current);
                current = word;
                while (Width(current, size, bold) > maxWidth && current.Length > 1)
                {
                    var cut = current.Length - 1;
                    while (cut > 1 && Width(current[..cut], size, bold) > maxWidth) cut--;
                    lines.Add(current[..cut]);
                    current = current[cut..];
                }
            }
            if (current.Length > 0) lines.Add(current);
            return lines;
        }

        // ---------------------------------------------------------------- encabezado

        /// <summary>El logo (alto máximo 48 pt, ancho máximo 170 pt, sin deformarse). Devuelve su alto (0 si no hay o no se puede leer).</summary>
        private double Logo(double top)
        {
            if (_m.Logo is not { } logo) return 0;
            SKImage? image;
            try { image = SKImage.FromEncodedData(logo.Content); }
            catch (Exception) { image = null; }
            if (image is null) return 0;   // un logo que no se puede leer no tumba el documento
            var (lw, lh) = SalesOrderPdfRules.Fit(image.Width, image.Height, 170, 48);
            if (lw <= 0) { image.Dispose(); return 0; }
            var dest = Rect(Margin, top - lh, lw, lh);
            _page.Add(canvas =>
            {
                canvas.DrawImage(image, dest, new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
                image.Dispose();
            });
            return lh;
        }

        private void Header()
        {
            var top = _y;
            var left = top;
            var logoHeight = Logo(top);
            if (logoHeight > 0) left = top - logoHeight - 8;
            // compañía: nombre, dirección y teléfono
            const double companyWidth = 270;
            foreach (var line in Wrap(_m.CompanyName, companyWidth, 12, bold: true)) { left -= 13; Text(line, Margin, left, 12, bold: true); }
            foreach (var line in _m.CompanyAddress.Where(a => !string.IsNullOrWhiteSpace(a)))
                foreach (var part in Wrap(line, companyWidth, 8.5)) { left -= 10.5; Text(part, Margin, left, 8.5, color: Muted); }
            if (!string.IsNullOrWhiteSpace(_m.CompanyPhone)) { left -= 10.5; Text($"{L(SalesOrderPdfTexts.Phone)} {_m.CompanyPhone}", Margin, left, 8.5, color: Muted); }

            // título, número y fechas a la derecha
            var r = top - 16;
            TextRight(L(SalesOrderPdfTexts.Title).ToUpper(CultureInfo.InvariantCulture), Right, r, 16, bold: true);
            r -= 17;
            TextRight(_m.OrderNumber, Right, r, 13, bold: true);
            r -= 14;
            TextRight($"{L(SalesOrderPdfTexts.OrderDate)}: {TenantFormatText.Date(_m.OrderDate, _m.Format)}", Right, r, 9, color: Muted);
            if (_m.RequiredDate is DateOnly req) { r -= 12; TextRight($"{L(SalesOrderPdfTexts.RequiredDate)}: {TenantFormatText.Date(req, _m.Format)}", Right, r, 9, color: Muted); }
            if (_m.IsDraft || _m.IsCancelled)
            {
                var label = L(_m.IsDraft ? SalesOrderPdfTexts.Draft : SalesOrderPdfTexts.Cancelled).ToUpper(CultureInfo.InvariantCulture);
                var (fill, ink) = _m.IsDraft ? (DraftFill, DraftInk) : (CancelFill, CancelInk);
                var bw = Width(label, 10, bold: true) + 16;
                r -= 22;
                Fill(Right - bw, r - 5, bw, 18, fill, radius: 3);
                TextRight(label, Right - 8, r, 10, bold: true, color: ink);
                r -= 13;
                TextRight(L(_m.IsDraft ? SalesOrderPdfTexts.DraftNote : SalesOrderPdfTexts.CancelledNote), Right, r, 8, color: ink);
            }
            _y = Math.Min(left, r) - 12;
            HLine(Margin, Right, _y, 1.2, Ink);
            _y -= 12;
        }

        // ---------------------------------------------------------------- cliente y entrega

        private void Parties()
        {
            const double gap = 12, size = 9, lh = 11.5;
            var colW = (ContentWidth - gap) / 2;
            var inner = colW - 2 * 8;

            var client = new List<(string Text, bool Bold)>();
            var clientName = string.IsNullOrWhiteSpace(_m.ClientCode) ? _m.ClientName : $"{_m.ClientName} ({_m.ClientCode})";
            client.AddRange(Wrap(clientName, inner, size, bold: true).Select(t => (t, true)));
            foreach (var a in _m.ClientAddress.Where(a => !string.IsNullOrWhiteSpace(a))) client.AddRange(Wrap(a, inner, size).Select(t => (t, false)));
            if (!string.IsNullOrWhiteSpace(_m.ClientPhone)) client.AddRange(Wrap($"{L(SalesOrderPdfTexts.Phone)} {_m.ClientPhone}", inner, size).Select(t => (t, false)));

            var delivery = new List<(string Text, bool Bold)>();
            if (_m.IsDelivery)
            {
                delivery.AddRange(Wrap(L(SalesOrderPdfTexts.DeliverTo) + ":", inner, size).Select(t => (t, false)));
                delivery.AddRange(Wrap(string.IsNullOrWhiteSpace(_m.ConsigneeName) ? _m.ClientName : _m.ConsigneeName, inner, size, bold: true).Select(t => (t, true)));
                foreach (var a in _m.ConsigneeAddress.Where(a => !string.IsNullOrWhiteSpace(a))) delivery.AddRange(Wrap(a, inner, size).Select(t => (t, false)));
            }
            else
            {
                delivery.AddRange(Wrap(L(SalesOrderPdfTexts.PickupAt) + ":", inner, size).Select(t => (t, false)));
                delivery.AddRange(Wrap(_m.WarehouseName, inner, size, bold: true).Select(t => (t, true)));
            }

            var rows = Math.Max(client.Count, delivery.Count);
            var height = 8 + 10 + 4 + rows * lh + 6;
            Ensure(height);
            var top = _y;
            void Column(double x, string title, List<(string Text, bool Bold)> lines)
            {
                Box(x, top - height, colW, height);
                var y = top - 8 - 8;
                Text(title.ToUpper(CultureInfo.InvariantCulture), x + 8, y, 7.5, bold: true, color: Muted);
                y -= 4;
                foreach (var (t, b) in lines) { y -= lh; Text(t, x + 8, y + 2, size, bold: b); }
            }
            Column(Margin, L(SalesOrderPdfTexts.Client), client);
            Column(Margin + colW + gap, L(SalesOrderPdfTexts.Delivery), delivery);
            _y = top - height - 12;
        }

        // ---------------------------------------------------------------- vendedor, medio, forma y término de pago

        private void Details()
        {
            var payment = _m.PaymentMethod;
            if (_m.IsConsignment) payment = string.IsNullOrWhiteSpace(payment) ? L(SalesOrderPdfTexts.Consignment) : $"{payment} · {L(SalesOrderPdfTexts.Consignment)}";
            var cells = new (string Label, string? Value)[]
            {
                (L(SalesOrderPdfTexts.Seller), _m.SellerName),
                (L(SalesOrderPdfTexts.OrderMedium), _m.OrderMedium),
                (L(SalesOrderPdfTexts.PaymentMethod), payment),
                (L(SalesOrderPdfTexts.PaymentTerm), _m.PaymentTerm),
            };
            const double size = 9, lh = 11;
            var cellW = ContentWidth / cells.Length;
            var wrapped = cells.Select(c => (c.Label, Lines: Wrap(string.IsNullOrWhiteSpace(c.Value) ? "—" : c.Value, cellW - 10, size))).ToList();
            var height = 10 + wrapped.Max(c => c.Lines.Count) * lh + 4;
            Ensure(height);
            var top = _y;
            for (var i = 0; i < wrapped.Count; i++)
            {
                var x = Margin + i * cellW;
                Text(wrapped[i].Label.ToUpper(CultureInfo.InvariantCulture), x, top - 7.5, 7.5, bold: true, color: Muted);
                var y = top - 10;
                foreach (var line in wrapped[i].Lines) { y -= lh; Text(line, x, y + 2, size); }
            }
            _y = top - height - 10;
        }

        // ---------------------------------------------------------------- líneas

        private static readonly double[] Cols = { ColNo, ColSku, ColProduct, ColKind, ColQty, ColPrice, ColAmount };

        private static double ColX(int i) => Margin + Cols.Take(i).Sum();

        private void TableHeader()
        {
            const double h = 18;
            Fill(Margin, _y - h, ContentWidth, h, HeadFill);
            var baseline = _y - 12.5;
            var labels = new[] { "#", L(SalesOrderPdfTexts.ColSku), L(SalesOrderPdfTexts.ColProduct), L(SalesOrderPdfTexts.ColPriceType), L(SalesOrderPdfTexts.ColQty), L(SalesOrderPdfTexts.ColPrice), L(SalesOrderPdfTexts.ColAmount) };
            for (var i = 0; i < labels.Length; i++)
            {
                if (i >= 4) TextRight(labels[i], ColX(i) + Cols[i] - Pad, baseline, 8, bold: true);
                else Text(labels[i], ColX(i) + Pad, baseline, 8, bold: true);
            }
            _y -= h;
        }

        private void Table()
        {
            Ensure(18 + 20);
            TableHeader();
            if (_m.Lines.Count == 0)
            {
                _y -= 16;
                Text(L(SalesOrderPdfTexts.NoLines), Margin + Pad, _y, 9, color: Muted);
                _y -= 8;
                HLine(Margin, Right, _y);
                return;
            }
            const double size = 9, sub = 7.5, lh = 11, subLh = 9.5, padV = 5;
            var stripe = false;
            foreach (var l in _m.Lines.OrderBy(l => l.LineNo))
            {
                var desc = Wrap(l.Description, ColProduct - 2 * Pad, size);
                var subs = new List<string>();
                if (l.IsTaxExempt) subs.Add($"({L(SalesOrderPdfTexts.Exempt)})");
                foreach (var c in l.Components ?? Array.Empty<SalesOrderPdfComponent>())
                {
                    var t = $"- {c.Sku} {c.Name}: {Qty(c.QtyPerKit)} {L(SalesOrderPdfTexts.PerKit)} ({Qty(c.TotalQty)})";
                    if (!string.IsNullOrWhiteSpace(c.SubstitutesSku)) t += $" · {L(SalesOrderPdfTexts.InsteadOf)} {c.SubstitutesSku}";
                    subs.AddRange(Wrap(t, ColProduct - 2 * Pad, sub));
                }
                // 2026-12-30: con descuento por paquete, bajo el importe van el descuento y el neto (en la misma columna de dinero, con su etiqueta a la izquierda)
                var money = l.Discount == 0m ? new List<(string Label, string Value)>()
                    : new List<(string Label, string Value)> { (L(SalesOrderPdfTexts.PackDiscount), Money(-l.Discount)), (L(SalesOrderPdfTexts.Net), Money(l.Amount)) };
                var sku = Wrap(l.Sku, ColSku - 2 * Pad, size);
                var kindEs = SalesOrderPdfRules.PriceKind(l.PriceSource);
                var kind = kindEs is null ? new List<string>() : Wrap(L(kindEs), ColKind - 2 * Pad, 8, bold: true);
                var height = Math.Max(Math.Max(desc.Count * lh + subs.Count * subLh, sku.Count * lh), Math.Max(kind.Count * 10, lh)) + money.Count * lh + 2 * padV;
                if (Ensure(height)) TableHeader();
                stripe = !stripe;
                if (stripe) Fill(Margin, _y - height, ContentWidth, height, Stripe);
                var first = _y - padV - 8.5;
                Text(l.LineNo.ToString(CultureInfo.InvariantCulture), ColX(0) + Pad, first, size, color: Muted);
                for (var i = 0; i < sku.Count; i++) Text(sku[i], ColX(1) + Pad, first - i * lh, size);
                var y = first;
                foreach (var d in desc) { Text(d, ColX(2) + Pad, y, size); y -= lh; }
                foreach (var s in subs) { Text(s, ColX(2) + Pad, y + 1.5, sub, color: Muted); y -= subLh; }
                for (var i = 0; i < kind.Count; i++) Text(kind[i], ColX(3) + Pad, first - i * 10, 8, bold: true, color: DraftInk);
                TextRight(Qty(l.Quantity), ColX(4) + ColQty - Pad, first, size);
                TextRight(Money(l.UnitPrice), ColX(5) + ColPrice - Pad, first, size);
                TextRight(Money(l.Amount + l.Discount), ColX(6) + ColAmount - Pad, first, size);
                for (var i = 0; i < money.Count; i++)
                {
                    var at = _y - height + padV + 2.5 + (money.Count - 1 - i) * lh;   // al pie del renglón: nunca pisa la descripción ni los componentes
                    TextRight(money[i].Label, ColX(6) - Pad, at, 8, color: Muted);
                    TextRight(money[i].Value, ColX(6) + ColAmount - Pad, at, size, bold: i == money.Count - 1);
                }
                _y -= height;
                HLine(Margin, Right, _y, 0.5);
            }
        }

        // ---------------------------------------------------------------- totales

        private void Totals()
        {
            var rows = new List<(string Label, string Value)>();
            if (_m.Lines.Sum(l => l.Discount) is var saved && saved != 0m)   // 2026-12-30: importe y ahorro por paquete, antes del subtotal (que ya es el neto)
            {
                rows.Add((L(SalesOrderPdfTexts.ColAmount), Money(_m.Subtotal + saved)));
                rows.Add((L(SalesOrderPdfTexts.PackDiscount), Money(-saved)));
            }
            rows.Add((L(SalesOrderPdfTexts.Subtotal), Money(_m.Subtotal)));
            if (_m.ShippingCharge != 0m || !string.IsNullOrWhiteSpace(_m.ShippingReason))
                rows.Add((string.IsNullOrWhiteSpace(_m.ShippingReason) ? L(SalesOrderPdfTexts.Shipping) : $"{L(SalesOrderPdfTexts.Shipping)} ({_m.ShippingReason!.Trim()})", Money(_m.ShippingCharge)));
            foreach (var t in _m.Taxes)
            {
                var label = t.Percent is decimal pct ? $"{t.Label} ({Qty(pct)} %)" : t.Label;
                rows.Add((label, t.IsExempt ? L(SalesOrderPdfTexts.Exempt) : Money(t.Amount)));
            }
            const double lh = 14, totalLh = 20;
            var height = 8 + rows.Count * lh + totalLh + 4;
            Ensure(height);
            _y -= 8;
            var valueRight = Right - Pad;
            var labelRight = Right - 100;
            foreach (var (label, value) in rows)
            {
                _y -= lh;
                foreach (var part in Wrap(label, 260, 9).Take(1)) TextRight(part, labelRight, _y + 3, 9, color: Muted);
                TextRight(value, valueRight, _y + 3, 9);
            }
            HLine(labelRight - 140, Right, _y - 2, 1, Ink);
            _y -= totalLh;
            TextRight(L(SalesOrderPdfTexts.Total), labelRight, _y + 4, 11, bold: true);
            TextRight(Money(_m.Total), valueRight, _y + 4, 11, bold: true);
            _y -= 10;
        }

        // ---------------------------------------------------------------- notas

        private void NotesBlock()
        {
            if (string.IsNullOrWhiteSpace(_m.Notes)) return;
            const double size = 9, lh = 12;
            var paragraphs = _m.Notes.Replace("\r\n", "\n").Split('\n');
            Ensure(14 + lh);
            _y -= 10;
            Text(L(SalesOrderPdfTexts.Notes).ToUpper(CultureInfo.InvariantCulture), Margin, _y, 7.5, bold: true, color: Muted);
            _y -= 4;
            foreach (var p in paragraphs)
            {
                var lines = Wrap(p, ContentWidth, size);
                if (lines.Count == 0) { _y -= lh / 2; continue; }
                foreach (var line in lines)
                {
                    Ensure(lh);
                    _y -= lh;
                    Text(line, Margin, _y, size);
                }
            }
        }

        // ---------------------------------------------------------------- pie de cada página

        private void Footers()
        {
            var generated = string.Format(CultureInfo.InvariantCulture, L(SalesOrderPdfTexts.Generated), TenantFormatText.DateTimeFromUtc(_m.GeneratedAtUtc, _m.Format));
            var left = string.IsNullOrWhiteSpace(_m.CompanyName) ? $"{_m.OrderNumber} · {generated}" : $"{_m.CompanyName} · {_m.OrderNumber} · {generated}";
            var total = _pages.Count;
            for (var i = 0; i < total; i++)
            {
                _page = _pages[i];
                HLine(Margin, Right, FooterTop - 10, 0.5);
                var page = string.Format(CultureInfo.InvariantCulture, L(SalesOrderPdfTexts.Page), i + 1, total);
                var room = ContentWidth - Width(page, 8) - 16;
                Text(Wrap(left, room, 8).FirstOrDefault() ?? string.Empty, Margin, FooterTop - 22, 8, color: Muted);
                TextRight(page, Right, FooterTop - 22, 8, color: Muted);
            }
        }
    }
}
