using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Domain.Files;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Documents;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>El shopper ya armado: los bytes, su tipo y el nombre del archivo.</summary>
public sealed record OfferFlyerFile(byte[] Content, string ContentType, string FileName);

/// <summary>Lo que se puede pedir: format = pdf, xlsx o csv; layout (PDF) = grid3, grid2 o list; departments = solo esos (0 = sin categoría); grouped = por departamento.</summary>
public sealed record OfferFlyerQuery(string? Format = null, string? Lang = null, string? Layout = null, IReadOnlyCollection<int>? Departments = null, bool Grouped = true);

/// <summary>
/// 2026-12-23 (pedido de Luis) — el shopper (la circular) de una oferta: GET /offers/{id}/flyer en PDF, Excel o CSV, y las letras pequeñas que la compañía propone al
/// crear una oferta.
/// <para>ACCESO: la oferta se lee con <see cref="OfferService.GetAsync"/>, el MISMO camino que la ficha (filtro de compañía; 404 «Oferta no encontrada.» fuera de ella). Las
/// fotos salen del almacén de archivos con su permiso; si una no se puede leer, sale el recuadro neutro.</para>
/// <para>CONTENIDO: el precio de la oferta (el que cobra la orden) y los textos libres del renglón tal como se escribieron. El precio regular es el de la lista general
/// vigente (el mismo de la ficha) y la presentación sale de la unidad base y el empaque del producto. El producto no tiene un campo de descripción larga: la descripción
/// corta es «marca · modelo» y, en un kit de oferta, sus piezas. El DEPARTAMENTO es la categoría raíz del producto; los departamentos van por nombre (como la lista de
/// categorías) y los productos sin categoría, al final, bajo «Otros». Solo lectura.</para>
/// </summary>
public sealed class OfferFlyerService(OfferService offers, StoredFileService files, TeikemDbContext db, ITenantContext tenant, ILookupCache lookups, IMessageLocalizer localizer)
{
    private const string XlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private const string UnitUom = "UN";

    /// <summary>Un renglón del shopper, ya en el idioma pedido.</summary>
    private sealed record Row(OfferItemDto Item, string Department, string? Barcode, string? Description, string Presentation, decimal? Saving, string? ImageFileName);

    // ---------------------------------------------------------------- letras pequeñas de la compañía

    public async Task<OfferFlyerSettingsDto> SettingsAsync(CancellationToken ct)
        => new(await db.Tenants.AsNoTracking().Where(t => t.TenantId == db.CurrentTenantId).Select(t => t.OfferFinePrintDefault).FirstOrDefaultAsync(ct));

    /// <summary>Cambia las letras pequeñas que se proponen al crear una oferta (vacías = ninguna). Las ofertas que ya existen no cambian.</summary>
    public async Task<OfferFlyerSettingsDto> UpdateSettingsAsync(OfferFlyerSettingsRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var (text, error) = OfferFlyerRules.NormalizeFinePrint(req.FinePrintDefault);
        if (error is not null) throw new ValidationException("finePrintDefault", error);
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        var row = await db.Tenants.AsTracking().FirstAsync(t => t.TenantId == tenantId, ct);
        row.OfferFinePrintDefault = text;
        await db.SaveGuardedAsync(DbExtensions.ConcurrencyMessage, ct);
        return new OfferFlyerSettingsDto(text);
    }

    // ---------------------------------------------------------------- el shopper

    /// <summary>
    /// format vacío = pdf; layout vacío = grid3; lang = es o en (otro o vacío = el de la petición). 400 con otro formato o diseño, o si ningún producto es de los
    /// departamentos escogidos; 404 si la oferta no es de la compañía.
    /// </summary>
    public async Task<OfferFlyerFile> BuildAsync(Guid publicId, OfferFlyerQuery q, CancellationToken ct)
    {
        var (format, formatError) = OfferFlyerRules.NormalizeFormat(q.Format);
        if (formatError is not null) throw new ValidationException("format", formatError);
        var (layout, layoutError) = OfferFlyerRules.NormalizeLayout(q.Layout);
        if (layoutError is not null) throw new ValidationException("layout", layoutError);
        var lang = PreferredLanguageRules.Normalize(q.Lang) ?? PreferredLanguageRules.Normalize(tenant.Lang) ?? PreferredLanguageRules.Spanish;

        var offer = await offers.GetAsync(publicId, ct);   // mismo acceso que la ficha
        var items = offer.Items;
        if (q.Departments is { Count: > 0 } wanted)
        {
            items = items.Where(i => wanted.Contains(i.DepartmentId ?? OfferFlyerCodes.NoDepartment)).ToList();
            if (items.Count == 0) throw new ValidationException("departments", OfferFlyerRules.DepartmentsEmpty);
        }
        // el orden de la ficha; agrupado, por departamento (los que no tienen categoría, al final) y dentro de cada uno el de la ficha
        if (q.Grouped)
            items = items.OrderBy(i => i.DepartmentId is null).ThenBy(i => i.DepartmentName, StringComparer.CurrentCultureIgnoreCase).ThenBy(i => i.DepartmentId).ToList();

        var tenantId = ((TenantContext)tenant).RequireTenantId();
        var company = await db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.TenantId == tenantId, ct);
        var tenantFormat = company is null ? TenantFormatRules.Defaults(TenantFormatRules.DefaultRegion) : TenantFormatRules.Read(company);
        var rows = await RowsAsync(items, tenantFormat, lang, ct);
        var name = OfferFlyerRules.FileName(offer.Name, offer.ValidFrom, format);

        if (format == OfferFlyerCodes.Pdf)
            return new OfferFlyerFile(OfferFlyerPdfRenderer.Render(await ModelAsync(offer, rows, company, tenantFormat, lang, layout, q.Grouped, ct), localizer), "application/pdf", name);

        var header = Columns.Select(c => LocalizedCsv.Pick(lang, c)).ToList();
        var cells = rows.Select(r => Cells(offer, r)).ToList();
        return format == OfferFlyerCodes.Xlsx
            ? new OfferFlyerFile(SimpleXlsx.Write("Shopper", header, cells), XlsxType, name)
            : new OfferFlyerFile(LocalizedCsv.Utf8WithBom(Csv(lang, cells)), "text/csv; charset=utf-8", name);
    }

    /// <summary>El modelo del PDF, con las fotos ya reducidas (una foto repetida se lee una sola vez).</summary>
    private async Task<OfferFlyerPdfModel> ModelAsync(OfferDto offer, IReadOnlyList<Row> rows, Tenant? company, TenantFormat format, string lang, string layout, bool grouped, CancellationToken ct)
    {
        var showPhotos = company?.ProductPhotosEnabled ?? true;
        var side = layout switch { OfferFlyerCodes.Grid2 => 720, OfferFlyerCodes.List => 200, _ => 480 };
        var photos = new Dictionary<Guid, byte[]?>();
        if (showPhotos)
            foreach (var id in rows.Where(r => r.Item.EffectiveImagePublicId is not null).Select(r => r.Item.EffectiveImagePublicId!.Value).Distinct())
                photos[id] = await PhotoAsync(id, side, ct);
        var headings = grouped && rows.Any(r => r.Item.DepartmentId is not null);   // si nada tiene categoría, un único encabezado «Otros» no dice nada
        return new OfferFlyerPdfModel
        {
            Lang = lang, Format = format, Layout = layout, CompanyName = company?.Name ?? string.Empty, Logo = await SalesOrderPdfService.LogoAsync(db, ct),
            Title = offer.FlyerTitle ?? offer.Name, ValidFrom = offer.ValidFrom, ValidTo = offer.ValidTo, FinePrint = offer.FinePrint, ShowPhotos = showPhotos,
            GeneratedAtUtc = DateTime.UtcNow,
            Items = rows.Select(r => new OfferFlyerPdfItem(r.Item.ProductName, r.Description, r.Presentation, r.Item.Price, r.Item.PriceText, r.Item.GeneralListPrice, r.Item.FinePrint,
                r.Item.Highlight, r.Item.EffectiveImagePublicId is Guid g ? photos.GetValueOrDefault(g) : null, headings ? r.Department : null)).ToList(),
        };
    }

    /// <summary>La foto reducida para el papel; null si no se puede leer (falta el archivo o está dañado): el shopper sale igual, con el recuadro neutro.</summary>
    private async Task<byte[]?> PhotoAsync(Guid filePublicId, int maxSide, CancellationToken ct)
    {
        try { return ProductImageService.ForPrint((await files.GetContentAsync(filePublicId, ct)).Bytes, maxSide); }
        catch (Exception e) when (e is not OperationCanceledException) { return null; }
    }

    /// <summary>Los renglones con los datos del producto que la ficha no trae.</summary>
    private async Task<IReadOnlyList<Row>> RowsAsync(IReadOnlyList<OfferItemDto> items, TenantFormat format, string lang, CancellationToken ct)
    {
        var ids = items.Select(i => i.ProductPublicId).ToList();
        var products = await db.Set<Product>().AsNoTracking().Where(p => ids.Contains(p.PublicId))
            .Select(p => new { p.PublicId, p.Barcode, p.Model, p.BaseUomLookupId, p.DispatchPackUomLookupId, p.DispatchPackQty, p.PackUomLookupId, p.PackQty, p.SellByPack, p.SalePackQty }).ToDictionaryAsync(p => p.PublicId, ct);
        var imageIds = items.Where(i => i.EffectiveImagePublicId is not null).Select(i => i.EffectiveImagePublicId!.Value).Distinct().ToList();
        var imageNames = await db.Set<StoredFile>().AsNoTracking().Where(f => imageIds.Contains(f.PublicId)).ToDictionaryAsync(f => f.PublicId, f => f.FileName, ct);
        var other = localizer.Localize(OfferFlyerPdfTexts.NoDepartment, lang);

        var result = new List<Row>(items.Count);
        foreach (var i in items)
        {
            var p = products.GetValueOrDefault(i.ProductPublicId);
            var baseUom = p is null ? null : await lookups.GetAsync(p.BaseUomLookupId, ct);
            // 2026-12-30: con «Se vende solo por paquete», la cantidad de la regla de VENTA de la ficha (se nombra como el empaque del producto que trae esas mismas unidades; si
            // ninguno, «paquete»); sin la regla, el empaque de DESPACHO, solo informativo (como sale la mercancía hacia el cliente)
            var sale = p is { SellByPack: true, SalePackQty: > 0m } ? p.SalePackQty : null;
            var packUomId = sale is null || p!.DispatchPackQty == sale ? p?.DispatchPackUomLookupId : p.PackQty == sale ? p.PackUomLookupId : null;
            var packUom = packUomId is int pu ? await lookups.GetAsync(pu, ct) : null;
            var presentation = MultilingualText.Resolve(baseUom?.LabelJson, lang);
            var packName = packUom is not null ? MultilingualText.Resolve(packUom.LabelJson, lang) : sale is not null ? localizer.Localize(OfferFlyerPdfTexts.GenericPack, lang) : null;
            if (packName is { } pack && (sale ?? p?.DispatchPackQty) is decimal qty && qty > 0m)
            {
                var n = TenantFormatText.Quantity(qty, format);
                presentation = baseUom?.InternalCode != UnitUom ? $"{pack} {n} × {presentation}"
                    : sale is not null ? OfferFlyerText.F(OfferFlyerPdfTexts.SoldByPack, lang, localizer, pack.ToLowerInvariant(), n)
                    : OfferFlyerText.F(OfferFlyerPdfTexts.PackOf, lang, localizer, pack, n);
            }
            // un kit de oferta se describe con sus piezas; lo demás, con la marca y el modelo (el producto no tiene otra descripción)
            var description = i.Kit is { Components.Count: > 0 } kit
                ? string.Join(" + ", kit.Components.Select(c => c.Quantity == 1m ? c.Name : $"{TenantFormatText.Quantity(c.Quantity, format)} {c.Name}"))
                : string.Join(" · ", new[] { i.Brand, p?.Model }.Where(t => !string.IsNullOrWhiteSpace(t)));
            result.Add(new Row(i, i.DepartmentName ?? other, p?.Barcode, description.Length == 0 ? null : description, presentation, OfferFlyerRules.Saving(i.Price, i.GeneralListPrice),
                i.EffectiveImagePublicId is Guid g ? imageNames.GetValueOrDefault(g) : null));
        }
        return result;
    }

    // ---------------------------------------------------------------- Excel y CSV: una fila por renglón

    internal static readonly IReadOnlyList<CsvColumn> Columns = new CsvColumn[]
    {
        new("Departamento", "Department"), new("Categoría", "Category"), new("SKU", "SKU"), new("Código de barras", "Barcode"), new("Nombre", "Name"),
        new("Descripción", "Description"), new("Presentación", "Presentation"), new("Precio", "Price"), new("Texto de precio", "Price text"),
        new("Precio regular", "Regular price"), new("Ahorro", "Savings"), new("Letras pequeñas", "Fine print"), new("Dato especial", "Highlight"),
        new("Válido desde", "Valid from"), new("Válido hasta", "Valid to"), new("Titular", "Headline"), new("Letras pequeñas de la oferta", "Offer fine print"),
        new("Foto (archivo)", "Photo (file)"),
    };

    private static IReadOnlyList<object?> Cells(OfferDto o, Row r) => new object?[]
    {
        r.Department, r.Item.CategoryPath, r.Item.Sku, r.Barcode, r.Item.ProductName, r.Description, r.Presentation, r.Item.Price, r.Item.PriceText,
        r.Item.GeneralListPrice, r.Saving, r.Item.FinePrint, r.Item.Highlight, o.ValidFrom, o.ValidTo, o.FlyerTitle ?? o.Name, o.FinePrint, r.ImageFileName,
    };

    private static string Csv(string lang, IEnumerable<IReadOnlyList<object?>> rows)
        => string.Join("\r\n", rows.Select(r => string.Join(',', r.Select(v => LocalizedCsv.Escape(v switch
        {
            decimal d => d.ToString("0.00##", CultureInfo.InvariantCulture),
            DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            _ => v?.ToString(),
        })))).Prepend(LocalizedCsv.HeaderLine(lang, Columns))) + "\r\n";
}
