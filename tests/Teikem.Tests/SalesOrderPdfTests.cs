using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Documents;
using Teikem.Infrastructure.Localization;
using UglyToad.PdfPig;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 13 del plan de ventas y rutas) — el PDF de la orden de venta: se lee de vuelta con PdfPig y se revisa el contenido (compañía, número,
/// cliente, entrega, vendedor, medio, forma y término de pago, líneas con su tipo de precio, totales tal cual vienen, notas), el idioma (español / inglés con
/// el traductor de mensajes), la marca de borrador y de cancelada, que se parte en páginas con «Página X de Y» y que no lleva datos internos.
/// Con TEIKEM_PDF_OUT = una carpeta, deja ahí los PDF para mirarlos.
/// </summary>
public sealed class SalesOrderPdfTests
{
    private static readonly MessageLocalizer Localizer = new();
    private static readonly TenantFormat Format = TenantFormatRules.Defaults(TenantFormatRules.PuertoRico);

    /// <summary>PNG de 4 × 2 (logo de prueba).</summary>
    private static readonly byte[] Png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGOQc1gPRwzIHABo2ghpiaaJgAAAAABJRU5ErkJggg==");

    private static SalesOrderPdfModel Sample(string lang = "es", string status = SalesOrderStatuses.Requested, int extraLines = 0)
    {
        var lines = new List<SalesOrderPdfLine>
        {
            new(1, "MED-500", "Acetaminofén 500 mg (caja de 100)", 3m, 12.50m, 37.50m, PriceSources.Offer),
            new(2, "VIT-C", "Vitamina C 1000 mg", 2m, 8.75m, 17.50m, PriceSources.ClientList),
            new(3, "KIT-BOT", "Botiquín básico", 1m, 25.00m, 25.00m, PriceSources.GeneralList, Components: new[]
            {
                new SalesOrderPdfComponent("VEN-01", "Vendas elásticas", 2m, 2m),
                new SalesOrderPdfComponent("ALC-70", "Alcohol isopropílico 70 %", 1m, 1m, "ALC-60"),
            }),
            new(4, "GUA-L", "Guantes de nitrilo talla L, caja de 100 unidades, sin polvo, color azul, para uso médico y de laboratorio", 10m, 9.99m, 99.90m, PriceSources.ChainList, IsTaxExempt: true),
        };
        for (var i = 0; i < extraLines; i++) lines.Add(new(5 + i, $"SKU-{i:000}", $"Producto de relleno número {i}", 1m, 1m, 1m));
        return new SalesOrderPdfModel
        {
            Lang = lang, Format = Format, GeneratedAtUtc = new DateTime(2026, 12, 15, 18, 30, 0, DateTimeKind.Utc),
            CompanyName = "Advance Depot", CompanyAddress = new[] { "Calle Comercio 25", "Bayamón PR 00961" }, CompanyPhone = "(787) 555-0100", Logo = new SalesOrderPdfLogo(Png, "image/png"),
            OrderNumber = "OV-00012", Status = status, OrderDate = new DateOnly(2026, 12, 15), RequiredDate = new DateOnly(2026, 12, 17),
            SellerName = "Ana Pérez", ClientName = "Farmacia Central", ClientCode = "FARM-CE", ClientAddress = new[] { "Calle Sol 10", "Ponce PR 00716" }, ClientPhone = "(787) 555-1234",
            DeliveryMode = SalesDeliveryModes.Delivery, ConsigneeName = "Farmacia Central — Sucursal Ponce", ConsigneeAddress = new[] { "Calle Comercio 25", "Ponce PR 00730" },
            WarehouseName = "Almacén principal", OrderMedium = "Llamada telefónica", PaymentMethod = "Crédito", PaymentTerm = "30 días",
            Notes = "Entregar antes del mediodía.\nLlamar al llegar.",
            Lines = lines, Subtotal = 179.90m, ShippingCharge = 5m, ShippingReason = "Pedido menor al mínimo",
            Taxes = new[] { new SalesOrderPdfTax("IVU estatal", 10.5m, 8.40m), new SalesOrderPdfTax("IVU municipal", 1m, 0.80m) },
            Total = 194.10m,
        };
    }

    private static (int Pages, List<string> Text) Read(byte[] pdf, string name)
    {
        Save(pdf, name);
        using var doc = PdfDocument.Open(pdf);
        var pages = doc.GetPages().Select(p => string.Join(" ", p.GetWords().Select(w => w.Text))).ToList();
        return (doc.NumberOfPages, pages);
    }

    private static void Save(byte[] pdf, string name)
    {
        var dir = Environment.GetEnvironmentVariable("TEIKEM_PDF_OUT");
        if (string.IsNullOrWhiteSpace(dir)) return;
        Directory.CreateDirectory(dir);
        File.WriteAllBytes(Path.Combine(dir, name), pdf);
    }

    private static string Money(decimal v) => TenantFormatText.Money(v, Format);

    [Fact]
    public void The_spanish_document_has_the_header_the_parties_the_lines_and_the_totals_as_given()
    {
        var pdf = SalesOrderPdfRenderer.Render(Sample(), Localizer);
        Assert.Equal("%PDF", System.Text.Encoding.ASCII.GetString(pdf, 0, 4));
        var (pages, text) = Read(pdf, "orden-es.pdf");
        Assert.Equal(1, pages);
        var t = text[0];
        foreach (var expected in new[]
        {
            "Advance Depot", "Bayamón PR 00961", "ORDEN DE VENTA", "OV-00012", "Fecha de la orden:", "Fecha requerida:",
            "CLIENTE", "Farmacia Central (FARM-CE)", "Calle Sol 10", "ENTREGA", "Entregar a:", "Sucursal Ponce", "Ponce PR 00730",
            "VENDEDOR", "Ana Pérez", "MEDIO DEL PEDIDO", "Llamada telefónica", "FORMA DE PAGO", "Crédito", "TÉRMINO DE PAGO", "30 días",
            "SKU", "Producto", "Tipo de precio", "Cant.", "Precio", "Importe",
            "Acetaminofén", "Oferta", "Precio especial", "Precio de cadena", "(exento)", "VEN-01 Vendas elásticas:", "en lugar de ALC-60",
            "Subtotal", "Cargo de envío (Pedido menor al mínimo)", "IVU estatal (10.5 %)", "IVU municipal (1 %)", "Total",
            "NOTAS", "Entregar antes del mediodía.", "Llamar al llegar.", "Página 1 de 1", "Generado el",
        })
            Assert.Contains(expected, t);
        // los importes salen tal como vienen (no se recalculan): subtotal, envío, impuesto y total
        foreach (var amount in new[] { 179.90m, 5m, 8.40m, 0.80m, 194.10m, 37.50m, 99.90m, 12.50m })
            Assert.Contains(Money(amount), t);
        Assert.DoesNotContain("BORRADOR", t);
        Assert.DoesNotContain("CANCELADA", t);
    }

    [Fact]
    public void The_english_document_uses_the_server_translations()
    {
        var (_, text) = Read(SalesOrderPdfRenderer.Render(Sample("en"), Localizer), "orden-en.pdf");
        var t = text[0];
        foreach (var expected in new[]
        {
            "SALES ORDER", "Order date:", "Required date:", "CLIENT", "DELIVERY", "Deliver to:", "SALES REP", "ORDER MEDIUM", "PAYMENT METHOD", "PAYMENT TERM",
            "Product", "Price type", "Qty", "Price", "Amount", "Offer", "Special price", "Chain price", "(exempt)", "per kit", "instead of ALC-60",
            "Shipping (Pedido menor al mínimo)", "Total", "NOTES", "Page 1 of 1", "Generated on",
        })
            Assert.Contains(expected, t);
        foreach (var spanish in new[] { "Fecha de la orden", "Tipo de precio", "Importe", "Página", "Generado el", "Entregar a:" })
            Assert.DoesNotContain(spanish, t);
    }

    [Fact]
    public void Every_label_of_the_document_has_its_english_version()
    {
        var labels = typeof(SalesOrderPdfTexts).GetFields().Where(f => f.IsLiteral).Select(f => (string)f.GetRawConstantValue()!).ToList();
        Assert.NotEmpty(labels);
        // las que se escriben igual en los dos idiomas no necesitan entrada
        var same = new HashSet<string>(StringComparer.Ordinal) { "SKU", "Subtotal", "Total" };
        var missing = labels.Where(l => !same.Contains(l) && !Localizer.HasTranslation(l)).ToList();
        Assert.True(missing.Count == 0, "Sin inglés: " + string.Join(" | ", missing));
    }

    [Fact]
    public void A_draft_is_marked_draft_and_a_cancelled_order_is_marked_cancelled()
    {
        var (_, draft) = Read(SalesOrderPdfRenderer.Render(Sample(status: SalesOrderStatuses.Draft), Localizer), "orden-borrador.pdf");
        Assert.Contains("BORRADOR", draft[0]);
        Assert.Contains("Esta orden es un borrador: todavía no se ha enviado.", draft[0]);
        var (_, draftEn) = Read(SalesOrderPdfRenderer.Render(Sample("en", SalesOrderStatuses.Draft), Localizer), "orden-borrador-en.pdf");
        Assert.Contains("DRAFT", draftEn[0]);
        var (_, cancelled) = Read(SalesOrderPdfRenderer.Render(Sample(status: SalesOrderStatuses.Cancelled), Localizer), "orden-cancelada.pdf");
        Assert.Contains("CANCELADA", cancelled[0]);
        Assert.Contains("Esta orden se canceló.", cancelled[0]);
    }

    [Fact]
    public void A_long_order_breaks_into_pages_repeating_the_table_header_and_the_totals_go_at_the_end()
    {
        var (pages, text) = Read(SalesOrderPdfRenderer.Render(Sample(extraLines: 60), Localizer), "orden-larga.pdf");
        Assert.True(pages >= 2, $"Se esperaban 2 páginas o más; salieron {pages}.");
        for (var i = 0; i < pages; i++)
        {
            Assert.Contains($"Página {i + 1} de {pages}", text[i]);
            Assert.Contains("Tipo de precio", text[i]);   // el encabezado de la tabla se repite
        }
        Assert.Contains("SKU-059", string.Join(" ", text));
        Assert.Contains(Money(194.10m), text[^1]);
        Assert.Contains("Total", text[^1]);
    }

    [Fact]
    public void Pickup_shows_the_warehouse_and_missing_data_does_not_break_the_document()
    {
        var m = Sample() with
        {
            DeliveryMode = SalesDeliveryModes.Pickup, Logo = null, CompanyAddress = Array.Empty<string>(), CompanyPhone = null, SellerName = null, OrderMedium = null,
            PaymentMethod = null, PaymentTerm = null, ClientAddress = Array.Empty<string>(), ClientPhone = null, Notes = null, RequiredDate = null, Taxes = Array.Empty<SalesOrderPdfTax>(),
            ShippingCharge = 0m, ShippingReason = null, Lines = Array.Empty<SalesOrderPdfLine>(),
        };
        var (_, text) = Read(SalesOrderPdfRenderer.Render(m, Localizer), "orden-recoge.pdf");
        Assert.Contains("Recoge en el almacén:", text[0]);
        Assert.Contains("Almacén principal", text[0]);
        Assert.Contains("La orden no tiene productos.", text[0]);
        Assert.DoesNotContain("Cargo de envío", text[0]);
        Assert.DoesNotContain("NOTAS", text[0]);
    }

    [Fact]
    public void Characters_the_font_cannot_write_are_replaced_and_never_break_the_document()
    {
        static bool Latin(int c) => c < 0x250 || c is '—' or '·' or '€';
        Assert.Equal("a b", SalesOrderPdfRules.Writable("a\nb", Latin));
        Assert.Equal("Ñandú — 10 € «ok»", SalesOrderPdfRules.Writable("Ñandú — 10 € «ok»", Latin));
        Assert.Equal("Ẽ", SalesOrderPdfRules.Writable("Ẽ", c => true));
        Assert.Equal("E", SalesOrderPdfRules.Writable("Ẽ", Latin));   // letra base
        Assert.Equal("? kit ?", SalesOrderPdfRules.Writable("↳ kit 😀", Latin));   // el emoji (par sustituto) es UN carácter
        // con la fuente real del documento: acentos, ñ y ç sí; CJK y emoji no
        Assert.Equal("Peña Çé", SalesOrderPdfRules.Writable("Peña Çé", SalesOrderPdfRenderer.HasGlyph));
        Assert.Equal("??", SalesOrderPdfRules.Writable("東京", SalesOrderPdfRenderer.HasGlyph));
        var m = Sample() with { ClientName = "Farmacia Peña 東京 😀", Notes = "Emoji 😀" };
        var (_, text) = Read(SalesOrderPdfRenderer.Render(m, Localizer), "orden-caracteres.pdf");
        Assert.Contains("Farmacia Peña ?? ?", text[0]);
    }

    /// <summary>2026-12-30: en Linux cada letra se colocaba en un punto entero y las palabras salían con huecos; cada letra empieza donde termina la anterior.</summary>
    [Fact]
    public void Every_letter_starts_where_the_previous_one_ends()
    {
        using var doc = PdfDocument.Open(SalesOrderPdfRenderer.Render(Sample(), Localizer));
        var letters = doc.GetPage(1).Letters;
        foreach (var word in new[] { "VENDEDOR", "Importe", "Acetaminofén" })
        {
            var at = string.Concat(letters.Select(l => l.Value)).IndexOf(word, StringComparison.Ordinal);
            Assert.True(at >= 0, $"Falta «{word}».");
            for (var i = at + 1; i < at + word.Length; i++)
                Assert.InRange(letters[i].StartBaseLine.X - letters[i - 1].EndBaseLine.X, -0.05, 0.05);
        }
    }

    [Fact]
    public void Nothing_internal_reaches_the_document()
    {
        var t = string.Join(" ", Read(SalesOrderPdfRenderer.Render(Sample(), Localizer), "orden-interno.pdf").Text);
        foreach (var word in new[] { "Reservad", "Backorder", "faltante", "Costo", "Margen", "Lista general", "Autoriz", "firma" })
            Assert.DoesNotContain(word, t, StringComparison.OrdinalIgnoreCase);
        // el modelo tampoco tiene dónde ponerlos
        var props = typeof(SalesOrderPdfModel).GetProperties().Select(p => p.Name).Concat(typeof(SalesOrderPdfLine).GetProperties().Select(p => p.Name)).ToList();
        foreach (var name in new[] { "Cost", "Reserved", "Backordered", "Margin", "PriceListName", "AuthorizedByName", "PaymentChangeNote" })
            Assert.DoesNotContain(props, p => p.Contains(name, StringComparison.OrdinalIgnoreCase));
    }

    [Theory]
    [InlineData(PriceSources.Offer, "Oferta")]
    [InlineData(PriceSources.ClientList, "Precio especial")]
    [InlineData(PriceSources.ChainList, "Precio de cadena")]
    [InlineData(PriceSources.GeneralList, null)]
    [InlineData(PriceSources.Product, null)]
    [InlineData(null, null)]
    public void The_price_type_label_matches_the_chips_of_the_app(string? source, string? expected) => Assert.Equal(expected, SalesOrderPdfRules.PriceKind(source));

    [Theory]
    [InlineData("OV-00012", "OV-00012.pdf")]
    [InlineData(" OV/00012 ", "OV-00012.pdf")]
    [InlineData("", "orden.pdf")]
    public void The_file_name_is_the_order_number(string number, string expected) => Assert.Equal(expected, SalesOrderPdfRules.FileName(number));

    [Fact]
    public void The_logo_size_is_read_from_png_and_jpeg_headers()
    {
        Assert.Equal((4, 2), SalesOrderPdfRules.ImageSize(Png));
        // JPG mínimo: SOI, APP0 de 16 bytes y SOF0 con alto 3 y ancho 5
        var jpg = new byte[] { 0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
            0xFF, 0xC0, 0x00, 0x11, 0x08, 0x00, 0x03, 0x00, 0x05, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01 };
        Assert.Equal((5, 3), SalesOrderPdfRules.ImageSize(jpg));
        Assert.Null(SalesOrderPdfRules.ImageSize(new byte[30]));
        Assert.Equal((170d, 85d), SalesOrderPdfRules.Fit(400, 200, 170, 48 * 2));
        Assert.Equal((96d, 48d), SalesOrderPdfRules.Fit(400, 200, 170, 48));
    }
}
