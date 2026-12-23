using System.IO.Compression;
using System.Text;
using System.Xml.Linq;
using SkiaSharp;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Documents;
using Teikem.Infrastructure.Localization;
using UglyToad.PdfPig;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-23 (pedido de Luis) — el shopper de una oferta: las reglas de sus textos (solo el largo; se respetan los saltos de línea), el PDF leído de vuelta con PdfPig (precio
/// y textos tal como se escribieron, departamentos, páginas, pie en cada página, español e inglés, sin fotos ni letras pequeñas) y el escritor de Excel. Con TEIKEM_PDF_OUT =
/// una carpeta, deja ahí los PDF para mirarlos.
/// </summary>
public sealed class OfferFlyerPdfTests
{
    private static readonly MessageLocalizer Localizer = new();
    private static readonly TenantFormat Format = TenantFormatRules.Defaults(TenantFormatRules.PuertoRico);
    private const string FinePrint = "Precios válidos hasta agotar existencias.\nNo se combina con otras ofertas.\nLas fotos son ilustrativas.";

    // ---------------------------------------------------------------- reglas

    [Fact]
    public void The_texts_are_free_and_only_their_length_is_checked()
    {
        Assert.Equal(("3 x $6", null), OfferFlyerRules.NormalizePriceText("  3 x $6 "));
        Assert.Equal(("c/u", null), OfferFlyerRules.NormalizePriceText("c/u"));
        Assert.Equal((null, null), OfferFlyerRules.NormalizePriceText("   "));
        Assert.Equal(("Solo esta semana", null), OfferFlyerRules.NormalizeHighlight("Solo esta\r\nsemana"));   // una línea
        Assert.Equal(("$2.00 c/u\n\nLímite 6", null), OfferFlyerRules.NormalizeItemFinePrint("$2.00 c/u\r\n\r\nLímite 6\r\n"));   // varias, tal cual
        Assert.Equal((new string('a', 300), null), OfferFlyerRules.NormalizeItemFinePrint(new string('a', 300)));

        Assert.Equal("El texto de precio no puede pasar de 60 caracteres.", OfferFlyerRules.NormalizePriceText(new string('a', 61)).Error);
        Assert.Equal("Las letras pequeñas del renglón no pueden pasar de 300 caracteres.", OfferFlyerRules.NormalizeItemFinePrint(new string('a', 301)).Error);
        Assert.Equal("El dato especial no puede pasar de 40 caracteres.", OfferFlyerRules.NormalizeHighlight(new string('a', 41)).Error);
        Assert.Equal("Las letras pequeñas no pueden pasar de 1000 caracteres.", OfferFlyerRules.NormalizeFinePrint(new string('a', 1001)).Error);
        Assert.Equal("El titular del shopper no puede pasar de 120 caracteres.", OfferFlyerRules.NormalizeTitle(new string('a', 121)).Error);
    }

    [Fact]
    public void Format_layout_saving_file_name_and_department_chain()
    {
        Assert.Equal(("pdf", null), OfferFlyerRules.NormalizeFormat(null));
        Assert.Equal(("xlsx", null), OfferFlyerRules.NormalizeFormat(" XLSX "));
        Assert.Equal(OfferFlyerRules.FormatInvalid, OfferFlyerRules.NormalizeFormat("doc").Error);
        Assert.Equal(("grid3", null), OfferFlyerRules.NormalizeLayout(""));
        Assert.Equal(OfferFlyerRules.LayoutInvalid, OfferFlyerRules.NormalizeLayout("grid9").Error);

        Assert.Equal(0.50m, OfferFlyerRules.Saving(1.50m, 2m));
        Assert.Null(OfferFlyerRules.Saving(2m, 2m));
        Assert.Null(OfferFlyerRules.Saving(2m, null));
        Assert.Equal("shopper-especial-de-navidad-20261223.pdf", OfferFlyerRules.FileName("Especial de Navidad / ¡Ñ!", new DateOnly(2026, 12, 23), "pdf").Replace("-n-", "-"));

        var parents = new Dictionary<int, int?> { [1] = null, [2] = 1, [3] = 2, [8] = 9, [9] = 8 };
        Assert.Equal(new[] { 1, 2, 3 }, OfferFlyerRules.CategoryChain(3, parents));
        Assert.Equal(new[] { 1 }, OfferFlyerRules.CategoryChain(1, parents));
        Assert.Empty(OfferFlyerRules.CategoryChain(null, parents));
        Assert.Empty(OfferFlyerRules.CategoryChain(77, parents));
        Assert.Equal(2, OfferFlyerRules.CategoryChain(8, parents).Count);   // un ciclo no la deja dando vueltas
    }

    // ---------------------------------------------------------------- PDF

    private static byte[] Picture(SKColor color, int w, int h)
    {
        using var s = SKSurface.Create(new SKImageInfo(w, h));
        s.Canvas.Clear(SKColors.White);
        using var p = new SKPaint { Color = color, IsAntialias = true };
        s.Canvas.DrawRoundRect(new SKRect(w * 0.1f, h * 0.1f, w * 0.9f, h * 0.9f), 30, 30, p);
        using var i = s.Snapshot();
        using var d = i.Encode(SKEncodedImageFormat.Jpeg, 85);
        return d.ToArray();
    }

    private static List<OfferFlyerPdfItem> Items(bool photos)
    {
        byte[]? P(SKColor c, int w, int h) => photos ? Picture(c, w, h) : null;
        return new()
        {
            new("Carne molida 80/20", "La Finca", "Libra", 3.99m, "lb", 5.49m, "Límite 4 por cliente", "Solo esta semana", P(SKColors.Firebrick, 500, 400), "Carnicería"),
            new("Pechuga de pollo sin hueso, empaque familiar, corte grueso, sin piel y sin congelar", "To-Ricos · Familiar", "Caja de 24 unidades", 12.99m, null, 15.99m, null, null, P(SKColors.Orange, 300, 500), "Carnicería"),
            new("Leche fresca entera", "Suiza · 1 gal", "Galón", 2.00m, "3 x $6", 2.75m, "$2.00 c/u\nLímite 6 por cliente\nNo aplica a mayoristas", "Límite 6", P(SKColors.SteelBlue, 400, 600), "Dairy"),
            new("Queso de papa", "Indulac", "Unidad", 4.25m, "c/u", null, null, "Nuevo", null, "Dairy"),
            new("Ñame de Barranquitas", null, "Libra", 1.29m, "la libra, o 5 libras por $6.00 en la góndola", 1.79m, "Uno\n\nTres\nCuatro\nCinco\nSeis", null, P(SKColors.SaddleBrown, 500, 300), "Produce"),
            new("Bolsas para basura", "Glad", "Paquete de 40 unidades", 1234.56m, null, 1500m, null, null, null, "Otros"),
        };
    }

    private static OfferFlyerPdfModel Sample(string lang = "es", string layout = OfferFlyerCodes.Grid3, bool photos = true, int extra = 0) => new()
    {
        Lang = lang, Format = Format, Layout = layout, CompanyName = "Supermercado de Prueba", Title = "Especiales de Navidad", ValidFrom = new DateOnly(2026, 12, 23),
        ValidTo = new DateOnly(2026, 12, 31), FinePrint = FinePrint, ShowPhotos = photos, GeneratedAtUtc = new DateTime(2026, 12, 23, 15, 0, 0, DateTimeKind.Utc),
        Items = Items(photos).Concat(Enumerable.Range(1, extra).Select(i => new OfferFlyerPdfItem($"Relleno número {i:00}", "Marca", "Unidad", 1m + i, Department: "Otros"))).ToList(),
    };

    private static List<string> Read(byte[] pdf, string name)
    {
        Assert.Equal("%PDF", Encoding.ASCII.GetString(pdf, 0, 4));
        var dir = Environment.GetEnvironmentVariable("TEIKEM_PDF_OUT");
        if (!string.IsNullOrWhiteSpace(dir))
        {
            Directory.CreateDirectory(dir);
            File.WriteAllBytes(Path.Combine(dir, name), pdf);
        }
        using var doc = PdfDocument.Open(pdf);
        return doc.GetPages().Select(p => string.Join(" ", p.GetWords().Select(w => w.Text))).ToList();
    }

    private static string Money(decimal v) => TenantFormatText.Money(v, Format);

    [Theory]
    [InlineData(OfferFlyerCodes.Grid3), InlineData(OfferFlyerCodes.Grid2), InlineData(OfferFlyerCodes.List)]
    public void It_prints_the_price_and_the_texts_exactly_as_written(string layout)
    {
        var t = string.Join(" ", Read(OfferFlyerPdfRenderer.Render(Sample(layout: layout), Localizer), $"shopper-es-{layout}.pdf"));
        foreach (var expected in new[]
        {
            "Supermercado de Prueba", "Especiales de Navidad", "Válido del", "Carnicería", "Dairy", "Produce", "Otros", "Carne molida 80/20", "Límite 4 por cliente", "Solo esta semana",
            "3 x $6", "$2.00 c/u", "Límite 6 por cliente", "No aplica a mayoristas", "Nuevo", "Ñame de Barranquitas", "Paquete de 40 unidades",
            Money(3.99m), Money(2m), Money(1234.56m), "Reg. " + Money(5.49m), "Ahorre " + Money(1.50m), "Precios válidos hasta agotar existencias.", "Página 1 de",
        })
            Assert.Contains(expected, t);
        // el sistema no agrega ni calcula textos: «c/u» solo sale donde se escribió (la leche y el queso)
        Assert.Equal(2, t.Split("c/u").Length - 1);
        if (layout == OfferFlyerCodes.Grid2) Assert.Contains("Seis", t); else Assert.DoesNotContain("Seis", t);   // 6, 4 o 3 renglones; lo que pase se corta
        Assert.Contains("…", t);
    }

    [Fact]
    public void In_english_the_labels_change_and_what_was_written_does_not()
    {
        var t = string.Join(" ", Read(OfferFlyerPdfRenderer.Render(Sample("en"), Localizer), "shopper-en-grid3.pdf"));
        foreach (var expected in new[] { "Valid from", "Reg. " + Money(5.49m), "Save " + Money(1.50m), "Page 1 of", "Límite 4 por cliente", "3 x $6" }) Assert.Contains(expected, t);
        foreach (var spanish in new[] { "Válido del", "Ahorre", "Página" }) Assert.DoesNotContain(spanish, t);
    }

    [Theory]
    [InlineData(OfferFlyerCodes.Grid3, 4, 7), InlineData(OfferFlyerCodes.Grid2, 9, 13), InlineData(OfferFlyerCodes.List, 3, 6)]
    public void Sixty_lines_are_paginated_with_the_fine_print_on_every_page_and_none_is_lost(string layout, int min, int max)
    {
        var pages = Read(OfferFlyerPdfRenderer.Render(Sample(layout: layout, extra: 54), Localizer), $"shopper-60-{layout}.pdf");
        Assert.InRange(pages.Count, min, max);
        for (var p = 0; p < pages.Count; p++)
        {
            Assert.Contains($"Página {p + 1} de {pages.Count}", pages[p]);
            Assert.Contains("No se combina con otras ofertas.", pages[p]);
            Assert.Contains("Válido del", pages[p]);
        }
        var all = string.Join(" ", pages);
        for (var i = 1; i <= 54; i++) Assert.Contains($"Relleno número {i:00}", all);
        Assert.Contains("Otros (cont.)", pages[^1]);   // el departamento que sigue se vuelve a nombrar
    }

    [Fact]
    public void Without_photos_fine_print_departments_or_items_it_still_prints()
    {
        var bare = Sample(photos: false) with { FinePrint = null, ValidTo = null, Items = Items(false).Select(i => i with { Department = null, FinePrint = null, PriceText = null, Highlight = null }).ToList() };
        var t = Assert.Single(Read(OfferFlyerPdfRenderer.Render(bare, Localizer), "shopper-sin-nada.pdf"));
        Assert.Contains("Válido desde el", t);
        Assert.DoesNotContain("Otros", t);
        Assert.DoesNotContain("c/u", t);
        Assert.Contains("La oferta no tiene productos.", Assert.Single(Read(OfferFlyerPdfRenderer.Render(bare with { Items = Array.Empty<OfferFlyerPdfItem>() }, Localizer), "shopper-vacio.pdf")));
        // una foto dañada no tumba el documento
        Assert.NotEmpty(OfferFlyerPdfRenderer.Render(Sample() with { Items = Items(true).Select(i => i with { Photo = new byte[] { 1, 2, 3 } }).ToList() }, Localizer));
        Read(OfferFlyerPdfRenderer.Render(Sample(photos: false), Localizer), "shopper-sin-fotos.pdf");
    }

    // ---------------------------------------------------------------- Excel

    [Fact]
    public void The_excel_keeps_line_breaks_numbers_dates_and_special_characters()
    {
        var bytes = SimpleXlsx.Write("Shopper", new[] { "A", "B", "C", "D" }, new[] { new object?[] { "uno\ndos <&> \"ñ\"", 2.5m, new DateOnly(2026, 12, 23), null } });
        using var zip = new ZipArchive(new MemoryStream(bytes), ZipArchiveMode.Read);
        foreach (var e in zip.Entries.Where(e => e.Name.EndsWith(".xml") || e.Name.EndsWith(".rels"))) { using var x = e.Open(); XDocument.Load(x); }   // todo es XML válido
        using var s = zip.GetEntry("xl/worksheets/sheet1.xml")!.Open();
        var sheet = XDocument.Load(s);
        XNamespace ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        var cells = sheet.Descendants(ns + "c").ToDictionary(c => c.Attribute("r")!.Value, c => c);
        Assert.Equal("uno\ndos <&> \"ñ\"", cells["A2"].Value);
        Assert.Equal("4", cells["A2"].Attribute("s")!.Value);   // «ajustar texto»
        Assert.Equal("2.5", cells["B2"].Value);
        Assert.Equal("46379", cells["C2"].Value);   // 2026-12-23 como fecha de Excel
    }
}
