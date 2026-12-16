using System.Globalization;
using SkiaSharp;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;

namespace Teikem.Infrastructure.Documents;

// ======================================================================================================================
// 2026-12-15 (requerimiento 1 del plan de ventas y rutas) — el PDF del informe diario de visitas («PLANTILLA RESUMIDA – INFORME DIARIO DE VENTAS» del cliente):
// «1. Resumen del día», «2. Órdenes del día», «3. Visitas y seguimiento» y el texto narrativo (sin IA). Lógica PURA: el informe ya viene armado por
// SalesVisitReportService; aquí solo se dibuja, con SkiaSharp y la misma fuente incrustada del PDF de la orden de venta (SalesOrderPdf.cs), en carta apaisada.
// ======================================================================================================================

/// <summary>Todo lo que lleva el documento: idioma, formato de la compañía, su nombre y zona, el informe y cuándo se generó.</summary>
public sealed record SalesVisitReportPdfModel(string Lang, TenantFormat Format, string CompanyName, TimeZoneInfo Zone, SalesDailyVisitReportDto Report, DateTime GeneratedAtUtc);

/// <summary>El PDF ya armado: bytes y nombre del archivo («informe-visitas-2026-12-15-ana-perez.pdf»).</summary>
public sealed record SalesVisitReportPdfFile(byte[] Content, string FileName);

/// <summary>Etiquetas del documento EN ESPAÑOL (llave del traductor; el inglés en Localization/en/informe-diario-de-visitas.json).</summary>
public static class SalesVisitReportPdfTexts
{
    public const string Title = "Informe diario de visitas";
    public const string Seller = "Vendedor";
    public const string Date = "Fecha";
    public const string Route = "Ruta";
    public const string Draft = "Borrador";
    public const string Submitted = "Sometido";
    public const string SubmittedOn = "Sometido el {0}";
    public const string Summary = "1. Resumen del día";
    public const string Orders = "2. Órdenes del día";
    public const string Visits = "3. Visitas y seguimiento";
    public const string Narrative = "Resumen narrativo";
    public const string KVisits = "Visitas";
    public const string KOrders = "Órdenes";
    public const string KSales = "Ventas";
    public const string KCollections = "Cobros";
    public const string KPhoneCloses = "Cierres telefónicos";
    public const string KProposals = "Propuestas enviadas";
    public const string KTowns = "Pueblos recorridos";
    public const string KTime = "Tiempo en clientes";
    public const string KAvg = "Promedio por visita";
    public const string KWithOrder = "Visitas con orden";
    public const string KWithoutOrder = "Visitas sin orden";
    public const string KFollowUps = "Seguimientos";
    public const string ByPayment = "Ventas por término de pago";
    public const string Barriers = "Barreras";
    public const string Opportunities = "Oportunidades de seguimiento";
    public const string ColClient = "Cliente";
    public const string ColTown = "Pueblo";
    public const string ColProduct = "Producto / Oferta";
    public const string ColQty = "Cantidad";
    public const string ColPayment = "Pago";
    public const string ColTotal = "Total";
    public const string ColTime = "Horario";
    public const string ColInventory = "Inventario";
    public const string ColOrder = "Orden";
    public const string ColContact = "Encargado";
    public const string ColCompetition = "Competencia";
    public const string ColNote = "Nota breve";
    public const string NoOrders = "No hubo órdenes este día.";
    public const string NoVisits = "No hubo visitas este día.";
    public const string WithoutVisit = "sin visita";
    public const string Counter = "Recetario";
    public const string Floor = "Piso";
    public const string Pending = "Pendiente de completar";
    public const string Minutes = "{0} min";
    public const string Page = "Página {0} de {1}";
    public const string Generated = "Generado el {0}";
}

/// <summary>Reglas puras del documento: el nombre del archivo.</summary>
public static class SalesVisitReportPdfRules
{
    /// <summary>«informe-visitas-2026-12-15-ana-perez.pdf»: sin acentos ni caracteres que no van en un nombre de archivo.</summary>
    public static string FileName(DateOnly date, string seller)
    {
        var plain = new string((seller ?? string.Empty).Normalize(System.Text.NormalizationForm.FormD)
            .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray()).ToLowerInvariant();
        var slug = new string(plain.Select(c => char.IsLetterOrDigit(c) ? c : '-').ToArray());
        while (slug.Contains("--", StringComparison.Ordinal)) slug = slug.Replace("--", "-", StringComparison.Ordinal);
        slug = slug.Trim('-');
        return $"informe-visitas-{date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}" + (slug.Length == 0 ? string.Empty : "-" + slug) + ".pdf";
    }
}

/// <summary>Dibuja el informe en carta apaisada, con los encabezados de tabla repetidos al cambiar de página y «Página X de Y» al pie.</summary>
public static class SalesVisitReportPdfRenderer
{
    private const float PageWidth = 792, PageHeight = 612;
    private const double Margin = 36, ContentWidth = PageWidth - 2 * Margin, Right = PageWidth - Margin;
    private const double FooterTop = 44, Bottom = FooterTop + 12, Pad = 4;

    private static readonly SKColor Ink = new(17, 24, 39), Muted = new(75, 85, 99), Rule = new(209, 213, 219), HeadFill = new(229, 231, 235),
        Stripe = new(246, 247, 249), DraftFill = new(254, 243, 199), DraftInk = new(146, 64, 14), OkFill = new(209, 250, 229), OkInk = new(6, 95, 70);

    private static readonly Lazy<SKTypeface> RegularFace = new(() => LoadFace("TeikemDocSans-Regular.ttf"));
    private static readonly Lazy<SKTypeface> BoldFace = new(() => LoadFace("TeikemDocSans-Bold.ttf"));

    private static SKTypeface LoadFace(string file)
    {
        var name = $"Teikem.Infrastructure.Documents.Fonts.{file}";
        using var stream = typeof(SalesVisitReportPdfRenderer).Assembly.GetManifestResourceStream(name)
            ?? throw new InvalidOperationException($"Falta la fuente incrustada {name}.");
        using var copy = new MemoryStream();
        stream.CopyTo(copy);
        return SKTypeface.FromData(SKData.CreateCopy(copy.ToArray())) ?? throw new InvalidOperationException($"No se pudo leer la fuente {name}.");
    }

    private static bool HasGlyph(int codepoint) => RegularFace.Value.ContainsGlyph(codepoint);

    public static byte[] Render(SalesVisitReportPdfModel m, IMessageLocalizer? localizer)
    {
        using var output = new MemoryStream();
        using (var w = new Writer(m, localizer, output)) w.Run();
        return output.ToArray();
    }

    private sealed class Writer : IDisposable
    {
        private readonly SalesVisitReportPdfModel _m;
        private readonly SalesDailyVisitReportDto _r;
        private readonly IMessageLocalizer? _loc;
        private readonly SKDocument _doc;
        private readonly Dictionary<(float, bool), SKFont> _fonts = new();
        private readonly SKPaint _paint = new() { IsAntialias = true };
        private readonly List<List<Action<SKCanvas>>> _pages = new();
        private List<Action<SKCanvas>> _page = null!;
        private double _y;

        public Writer(SalesVisitReportPdfModel m, IMessageLocalizer? loc, Stream output)
        {
            _m = m;
            _r = m.Report;
            _loc = loc;
            var meta = new SKDocumentPdfMetadata
            {
                Title = $"{L(SalesVisitReportPdfTexts.Title)} {_r.UserName} {_r.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}", Producer = "Teikem", Creator = "Teikem",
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
        private string Num(decimal v) => TenantFormatText.Quantity(v, _m.Format);
        private string Time(DateTime utc) => TenantFormatText.Time(TimeOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), _m.Zone)), _m.Format);
        private string Minutes(int? v) => v is int n ? string.Format(CultureInfo.InvariantCulture, L(SalesVisitReportPdfTexts.Minutes), n) : "—";

        public void Run()
        {
            NewPage();
            Header();
            SummarySection();
            OrdersSection();
            VisitsSection();
            NarrativeSection();
            Footers();
            foreach (var page in _pages)
            {
                var canvas = _doc.BeginPage(PageWidth, PageHeight);
                foreach (var draw in page) draw(canvas);
                _doc.EndPage();
            }
            _doc.Close();
        }

        // ---------------------------------------------------------------- primitivas (mismas que el PDF de la orden de venta)

        private void NewPage()
        {
            _page = new List<Action<SKCanvas>>();
            _pages.Add(_page);
            _y = PageHeight - Margin;
        }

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
                _fonts[key] = f = new SKFont(bold ? BoldFace.Value : RegularFace.Value, (float)size) { Subpixel = true, Edging = SKFontEdging.SubpixelAntialias };
            return f;
        }

        private static string Clean(string? text) => SalesOrderPdfRules.Writable(text, HasGlyph);
        private double Width(string text, double size, bool bold = false) { var t = Clean(text); return t.Length == 0 ? 0 : Font(size, bold).MeasureText(t); }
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

        private void SectionTitle(string title)
        {
            Ensure(28);
            _y -= 16;
            Text(L(title).ToUpper(CultureInfo.CurrentCulture), Margin, _y, 10, bold: true);
            _y -= 5;
            HLine(Margin, Right, _y, 1, Ink);
            _y -= 6;
        }

        // ---------------------------------------------------------------- encabezado

        private void Header()
        {
            var top = _y;
            Text(_m.CompanyName, Margin, top - 12, 12, bold: true);
            TextRight(L(SalesVisitReportPdfTexts.Title).ToUpper(CultureInfo.CurrentCulture), Right, top - 14, 15, bold: true);
            var line = $"{L(SalesVisitReportPdfTexts.Seller)}: {_r.UserName}   ·   {L(SalesVisitReportPdfTexts.Date)}: {TenantFormatText.Date(_r.Date, _m.Format)}";
            var route = string.IsNullOrWhiteSpace(_r.RouteNote) ? _r.RouteName : _r.RouteNote;
            if (!string.IsNullOrWhiteSpace(route)) line += $"   ·   {L(SalesVisitReportPdfTexts.Route)}: {route}";
            Text(line, Margin, top - 30, 9, color: Muted);
            var submitted = _r.Status == SalesVisitReportCodes.Submitted;
            var label = L(submitted ? SalesVisitReportPdfTexts.Submitted : SalesVisitReportPdfTexts.Draft).ToUpper(CultureInfo.CurrentCulture);
            var bw = Width(label, 9, bold: true) + 14;
            Fill(Right - bw, top - 36, bw, 15, submitted ? OkFill : DraftFill, 3);
            TextRight(label, Right - 7, top - 32, 9, bold: true, color: submitted ? OkInk : DraftInk);
            if (submitted && _r.SubmittedAtUtc is DateTime at)
                TextRight(string.Format(CultureInfo.InvariantCulture, L(SalesVisitReportPdfTexts.SubmittedOn), TenantFormatText.DateTimeFromUtc(at, _m.Format)), Right - bw - 8, top - 32, 8, color: Muted);
            _y = top - 42;
        }

        // ---------------------------------------------------------------- 1. resumen

        private void SummarySection()
        {
            var s = _r.Summary;
            SectionTitle(SalesVisitReportPdfTexts.Summary);
            var cells = new (string Label, string Value)[]
            {
                (L(SalesVisitReportPdfTexts.KVisits), Num(s.VisitCount)),
                (L(SalesVisitReportPdfTexts.KOrders), Num(s.OrderCount)),
                (L(SalesVisitReportPdfTexts.KSales), Money(s.OrderTotal)),
                (L(SalesVisitReportPdfTexts.KCollections), s.Collections == 0 ? "0" : $"{Num(s.Collections)} · {Money(s.CollectionAmount)}"),
                (L(SalesVisitReportPdfTexts.KPhoneCloses), Num(s.PhoneCloses)),
                (L(SalesVisitReportPdfTexts.KProposals), Num(s.ProposalsSent)),
                (L(SalesVisitReportPdfTexts.KWithOrder), Num(s.VisitsWithOrder)),
                (L(SalesVisitReportPdfTexts.KWithoutOrder), Num(s.VisitsWithoutOrder)),
                (L(SalesVisitReportPdfTexts.KTime), Minutes(s.VisitMinutes)),
                (L(SalesVisitReportPdfTexts.KAvg), Minutes(s.AvgVisitMinutes)),
                (L(SalesVisitReportPdfTexts.KFollowUps), Num(s.FollowUps)),
                (L(SalesVisitReportPdfTexts.KTowns), s.Towns.Count == 0 ? "—" : string.Join(", ", s.Towns)),
            };
            const int perRow = 6;
            var cellW = ContentWidth / perRow;
            for (var i = 0; i < cells.Length; i += perRow)
            {
                var row = cells.Skip(i).Take(perRow).ToList();
                var wrapped = row.Select(c => Wrap(c.Value, cellW - 8, 10, bold: true)).ToList();
                var height = 12 + Math.Max(1, wrapped.Max(w => w.Count)) * 12 + 4;
                Ensure(height);
                var top = _y;
                for (var j = 0; j < row.Count; j++)
                {
                    var x = Margin + j * cellW;
                    Text(row[j].Label.ToUpper(CultureInfo.CurrentCulture), x, top - 8, 7, bold: true, color: Muted);
                    var y = top - 20;
                    foreach (var w in wrapped[j]) { Text(w, x, y, 10, bold: true); y -= 12; }
                }
                _y = top - height;
            }
            if (s.SalesByPayment.Count > 0)
                Paragraph($"{L(SalesVisitReportPdfTexts.ByPayment)}: " + string.Join(" · ", s.SalesByPayment.Select(p => $"{p.Label} {Money(p.Total)} ({Num(p.OrderCount)})")), 9);
            if (s.Barriers.Count > 0)
                Paragraph($"{L(SalesVisitReportPdfTexts.Barriers)}: " + string.Join(" · ", s.Barriers.Select(b => $"{b.Label} ({Num(b.Count)})")), 9);
            var follow = _r.Visits.Where(v => v.Form.FollowUpDate is not null)
                .Select(v => $"{v.Day.Visit.ClientName} ({TenantFormatText.Date(v.Form.FollowUpDate!.Value, _m.Format)})").ToList();
            if (follow.Count > 0) Paragraph($"{L(SalesVisitReportPdfTexts.Opportunities)}: " + string.Join(" · ", follow), 9);
        }

        private void Paragraph(string text, double size, SKColor? color = null)
        {
            const double lh = 12;
            foreach (var line in Wrap(text, ContentWidth, size))
            {
                Ensure(lh + 2);
                _y -= lh;
                Text(line, Margin, _y, size, color: color);
            }
            _y -= 3;
        }

        // ---------------------------------------------------------------- tablas

        private void Table(double[] fractions, bool[] alignRight, string[] headers, IReadOnlyList<string[]> rows, string? emptyText, string[]? totalRow = null)
        {
            var widths = fractions.Select(f => f * ContentWidth).ToArray();
            double X(int i) => Margin + widths.Take(i).Sum();
            void Head()
            {
                const double h = 16;
                Fill(Margin, _y - h, ContentWidth, h, HeadFill);
                for (var i = 0; i < headers.Length; i++)
                {
                    if (alignRight[i]) TextRight(headers[i], X(i) + widths[i] - Pad, _y - 11, 7.5, bold: true);
                    else Text(headers[i], X(i) + Pad, _y - 11, 7.5, bold: true);
                }
                _y -= h;
            }
            Ensure(16 + 18);
            Head();
            if (rows.Count == 0)
            {
                _y -= 14;
                if (emptyText is not null) Text(emptyText, Margin + Pad, _y, 8.5, color: Muted);
                _y -= 6;
                HLine(Margin, Right, _y);
                return;
            }
            const double size = 8, lh = 10, padV = 4;
            var stripe = false;
            foreach (var row in rows.Concat(totalRow is null ? Array.Empty<string[]>() : new[] { totalRow }))
            {
                var isTotal = ReferenceEquals(row, totalRow);
                var cells = row.Select((c, i) => Wrap(c, widths[i] - 2 * Pad, size, bold: isTotal)).ToList();
                var height = Math.Max(1, cells.Max(c => c.Count)) * lh + 2 * padV;
                if (Ensure(height)) Head();
                stripe = !stripe;
                if (stripe && !isTotal) Fill(Margin, _y - height, ContentWidth, height, Stripe);
                var first = _y - padV - 7.5;
                for (var i = 0; i < cells.Count; i++)
                    for (var k = 0; k < cells[i].Count; k++)
                    {
                        if (alignRight[i]) TextRight(cells[i][k], X(i) + widths[i] - Pad, first - k * lh, size, bold: isTotal);
                        else Text(cells[i][k], X(i) + Pad, first - k * lh, size, bold: isTotal);
                    }
                _y -= height;
                HLine(Margin, Right, _y, isTotal ? 1 : 0.5, isTotal ? Ink : null);
            }
        }

        // ---------------------------------------------------------------- 2. órdenes

        private void OrdersSection()
        {
            SectionTitle(SalesVisitReportPdfTexts.Orders);
            var rows = _r.Orders.Select(o => new[]
            {
                o.ClientName + (o.VisitPublicId is null ? $" ({L(SalesVisitReportPdfTexts.WithoutVisit)}{(string.IsNullOrWhiteSpace(o.MediumLabel) ? string.Empty : ": " + o.MediumLabel)})" : string.Empty),
                o.Town ?? "—", o.ProductsText, o.QuantityText, o.PaymentLabel ?? "—", Money(o.Total),
            }).ToList();
            var total = _r.Orders.Count == 0 ? null : new[] { string.Empty, string.Empty, string.Empty, string.Empty, L(SalesVisitReportPdfTexts.ColTotal), Money(_r.Orders.Sum(o => o.Total)) };
            Table(new[] { 0.24, 0.13, 0.27, 0.11, 0.13, 0.12 }, new[] { false, false, false, true, false, true },
                new[] { L(SalesVisitReportPdfTexts.ColClient), L(SalesVisitReportPdfTexts.ColTown), L(SalesVisitReportPdfTexts.ColProduct), L(SalesVisitReportPdfTexts.ColQty),
                    L(SalesVisitReportPdfTexts.ColPayment), L(SalesVisitReportPdfTexts.ColTotal) },
                rows, L(SalesVisitReportPdfTexts.NoOrders), total);
        }

        // ---------------------------------------------------------------- 3. visitas

        private void VisitsSection()
        {
            SectionTitle(SalesVisitReportPdfTexts.Visits);
            var rows = _r.Visits.Select(v =>
            {
                var d = v.Day.Visit;
                var time = Time(d.ArrivedAtUtc) + (d.LeftAtUtc is DateTime l ? "–" + Time(l) : string.Empty) + (d.DurationMinutes is int m ? $" · {Minutes(m)}" : string.Empty);
                var order = d.OrderCount > 0 ? $"{string.Join(", ", d.OrderNumbers ?? Array.Empty<string>())} · {Money(d.OrderTotal)}" : (v.NoOrderReasonLabel ?? "—");
                var contact = string.Join(" · ", new[] { v.Form.ContactName, v.ContactRoleLabel }.Where(x => !string.IsNullOrWhiteSpace(x)));
                var comp = new List<string>();
                if (v.CompetitorsCounter.Count > 0) comp.Add($"{L(SalesVisitReportPdfTexts.Counter)}: {string.Join(", ", v.CompetitorsCounter)}");
                if (v.CompetitorsFloor.Count > 0) comp.Add($"{L(SalesVisitReportPdfTexts.Floor)}: {string.Join(", ", v.CompetitorsFloor)}");
                var note = v.Form.Pending ? $"[{L(SalesVisitReportPdfTexts.Pending)}] {v.Form.Note}" : v.Form.Note;
                return new[]
                {
                    d.Seq.ToString(CultureInfo.InvariantCulture), d.ClientName, v.Town ?? "—", time, string.IsNullOrWhiteSpace(v.InventoryText) ? "—" : v.InventoryText, order,
                    contact.Length == 0 ? "—" : contact, comp.Count == 0 ? "—" : string.Join("; ", comp), string.IsNullOrWhiteSpace(note) ? "—" : note!,
                };
            }).ToList();
            Table(new[] { 0.03, 0.15, 0.09, 0.11, 0.09, 0.14, 0.11, 0.13, 0.15 }, new[] { false, false, false, false, false, false, false, false, false },
                new[] { "#", L(SalesVisitReportPdfTexts.ColClient), L(SalesVisitReportPdfTexts.ColTown), L(SalesVisitReportPdfTexts.ColTime), L(SalesVisitReportPdfTexts.ColInventory),
                    L(SalesVisitReportPdfTexts.ColOrder), L(SalesVisitReportPdfTexts.ColContact), L(SalesVisitReportPdfTexts.ColCompetition), L(SalesVisitReportPdfTexts.ColNote) },
                rows, L(SalesVisitReportPdfTexts.NoVisits));
        }

        // ---------------------------------------------------------------- texto narrativo

        private void NarrativeSection()
        {
            if (_r.Narrative.Count == 0) return;
            SectionTitle(SalesVisitReportPdfTexts.Narrative);
            foreach (var p in _r.Narrative) { Paragraph(p, 9); _y -= 2; }
        }

        // ---------------------------------------------------------------- pie

        private void Footers()
        {
            var generated = string.Format(CultureInfo.InvariantCulture, L(SalesVisitReportPdfTexts.Generated), TenantFormatText.DateTimeFromUtc(_m.GeneratedAtUtc, _m.Format));
            var left = $"{_m.CompanyName} · {_r.UserName} · {TenantFormatText.Date(_r.Date, _m.Format)} · {generated}";
            var total = _pages.Count;
            for (var i = 0; i < total; i++)
            {
                _page = _pages[i];
                HLine(Margin, Right, FooterTop - 10, 0.5);
                var page = string.Format(CultureInfo.InvariantCulture, L(SalesVisitReportPdfTexts.Page), i + 1, total);
                var room = ContentWidth - Width(page, 8) - 16;
                Text(Wrap(left, room, 8).FirstOrDefault() ?? string.Empty, Margin, FooterTop - 22, 8, color: Muted);
                TextRight(page, Right, FooterTop - 22, 8, color: Muted);
            }
        }
    }
}
