using System.Globalization;
using System.Text.RegularExpressions;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Services;

namespace Teikem.Infrastructure.Localization;

/// <summary>
/// Mensajes bilingües F4 (H3, plan §6.2-9, §6.4 y §6.5): el resultado de una importación (errores y avisos por fila de <c>ImportBatch.RowsJson</c>, el
/// error de crear cada fila, el resultado de las importaciones que no guardan lote y el motivo de la bandeja de integraciones) se sigue GUARDANDO en
/// español y se traduce al MOSTRARLO con <see cref="IMessageLocalizer"/> en el idioma de quien lo lee (el de la petición). Así sirve también para los
/// lotes viejos. Sin plantilla, el texto tal cual (nunca vacío ni error).
/// <para>Los textos compuestos se traducen por partes: el motivo de la bandeja junta tramos con « | », y cada tramo puede ser
/// «Fila N · campo: mensaje» (una línea del archivo), «campo: mensaje» (un campo de la orden) o «Archivo X: mensaje» (el archivo no se pudo leer).
/// El prefijo sale de su plantilla (<see cref="RowFieldReasonMessage"/>, <see cref="FileReasonMessage"/>) y el mensaje de la suya; el nombre del
/// campo (código: <c>pieceNumber</c>) y el del archivo no se traducen.</para>
/// </summary>
public static class ImportResultText
{
    /// <summary>Tramo del motivo de la bandeja con el error de una línea del archivo: fila, campo y mensaje.</summary>
    public const string RowFieldReasonMessage = "Fila {0} · {1}: {2}";

    /// <summary>Motivo de la bandeja cuando el archivo en sí no se pudo leer: nombre del archivo y mensaje.</summary>
    public const string FileReasonMessage = "Archivo {0}: {1}";

    /// <summary>Nombre por omisión de una variante de mapeo sin nombre (<c>ConsigneeImportVariants.DisplayName</c>).</summary>
    public const string VariantNameMessage = "Variante {0}";

    /// <summary>Separador de los tramos del motivo de la bandeja (<c>IntegrationRunner.ReasonOf</c>).</summary>
    public const string PartSeparator = " | ";

    private static readonly TimeSpan Timeout = TimeSpan.FromMilliseconds(200);
    private static readonly Regex RowFieldPart = new(@"\AFila (?<row>\d+) · (?<field>[^\s:]+): (?<msg>.+)\z", RegexOptions.Singleline | RegexOptions.CultureInvariant, Timeout);
    private static readonly Regex FilePart = new(@"\AArchivo (?<file>.+?): (?<msg>.+)\z", RegexOptions.Singleline | RegexOptions.CultureInvariant, Timeout);
    private static readonly Regex FieldPart = new(@"\A(?<field>[A-Za-z][A-Za-z0-9_.\[\]]*): (?<msg>.+)\z", RegexOptions.Singleline | RegexOptions.CultureInvariant, Timeout);
    private static readonly Regex DefaultVariant = new(@"\AVariante (?<n>\d+)\z", RegexOptions.CultureInvariant, Timeout);

    /// <summary>
    /// Etiqueta legible de cada campo de importación de envíos (las mismas palabras que «Mapeo» en la pantalla de importar; web-app <c>orders.import.fields</c>).
    /// En el motivo guardado va la llave («pieceNumber»); al mostrarlo sale la etiqueta en el idioma de quien lo lee. Una llave desconocida sale como está.
    /// </summary>
    private static readonly Dictionary<string, (string Es, string En)> FieldLabels = new(StringComparer.Ordinal)
    {
        ["orderNumber"] = ("N.º de envío", "Shipment no."),
        ["waybillNumber"] = ("Conduce (número de envío)", "Waybill (shipment number)"),
        ["clientInvoiceNumber"] = ("N.º de factura", "Invoice no."),
        ["serviceType"] = ("Servicio", "Service"),
        ["consigneeName"] = ("Consignatario (nombre)", "Consignee (name)"),
        ["consigneeCode"] = ("Consignatario (número)", "Consignee (number)"),
        ["line1"] = ("Dirección", "Address"),
        ["line2"] = ("Dirección (línea 2)", "Address (line 2)"),
        ["city"] = ("Pueblo", "Town"),
        ["state"] = ("Estado o región", "State or region"),
        ["postalCode"] = ("ZIP", "ZIP"),
        ["country"] = ("País", "Country"),
        ["contactPhone"] = ("Teléfono de contacto", "Contact phone"),
        ["packageType"] = ("Tipo de paquete", "Package type"),
        ["pieces"] = ("Piezas", "Pieces"),
        ["weightKg"] = ("Peso (kg)", "Weight (kg)"),
        ["volumeM3"] = ("Volumen (m³)", "Volume (m³)"),
        ["description"] = ("Descripción", "Description"),
        ["codAmount"] = ("Monto COD", "COD amount"),
        ["requestedDate"] = ("Fecha solicitada", "Requested date"),
        ["notes"] = ("Notas", "Notes"),
        ["reference"] = ("Referencia", "Reference"),
        ["pieceNumber"] = ("N.º de pieza (label)", "Piece no. (label)"),
        ["pickupName"] = ("Recogida (nombre)", "Pickup (name)"),
        ["pickupLine1"] = ("Recogida (dirección)", "Pickup (address)"),
        ["pickupLine2"] = ("Recogida (línea 2)", "Pickup (line 2)"),
        ["pickupCity"] = ("Recogida (pueblo)", "Pickup (city)"),
        ["pickupState"] = ("Recogida (estado o región)", "Pickup (state or region)"),
        ["pickupPostalCode"] = ("Recogida (ZIP)", "Pickup (ZIP)"),
        ["zone"] = ("Zona o ruta", "Zone or route"),
        ["lines"] = ("Líneas", "Lines")
    };

    /// <summary>La etiqueta del campo en el idioma pedido; si no es un campo conocido, la llave tal cual.</summary>
    public static string FieldLabel(string field, string lang)
        => FieldLabels.TryGetValue(field, out var l) ? (string.Equals(lang, "en", StringComparison.OrdinalIgnoreCase) ? l.En : l.Es) : field;

    // ---------------------------------------------------------------- armar (en español, como se guarda)

    /// <summary>«Fila N · campo: mensaje» (en español: así se guarda).</summary>
    public static string RowFieldReason(int row, string field, string message)
        => string.Format(CultureInfo.InvariantCulture, RowFieldReasonMessage, row, field, message);

    /// <summary>«Archivo X: mensaje» (en español: así se guarda).</summary>
    public static string FileReason(string fileName, string message)
        => string.Format(CultureInfo.InvariantCulture, FileReasonMessage, fileName, message);

    // ---------------------------------------------------------------- mostrar (en el idioma de quien lo lee)

    /// <summary>Un mensaje de fila (error de un campo, aviso o error al crear) en el idioma pedido; sin traductor o sin plantilla, tal cual.</summary>
    public static string? Message(IMessageLocalizer? localizer, string? stored, string? lang)
        => localizer is null || string.IsNullOrEmpty(stored) || string.IsNullOrEmpty(lang) ? stored : localizer.Localize(stored, lang);

    /// <summary>
    /// Un motivo compuesto (el de la bandeja de integraciones), tramo por tramo (separados por « | »): «Fila N · campo: mensaje» y «Archivo X: mensaje»
    /// se traducen por partes; si no, el tramo completo por su plantilla; si no, «campo: mensaje» por partes. Lo que no se reconoce, tal cual.
    /// <para>Nunca se prueba primero el texto completo: una plantilla que termina en un valor («Tipo de paquete desconocido: {0}.») se tragaría los
    /// tramos siguientes, y las de los prefijos («Fila {0} · {1}: {2}») dejarían el mensaje en español.</para>
    /// </summary>
    public static string? Reason(IMessageLocalizer? localizer, string? stored, string? lang)
    {
        if (localizer is null || string.IsNullOrEmpty(stored) || string.IsNullOrEmpty(lang)) return stored;
        // sin separador colgado al final (un motivo cortado por el tope de largo, o con un tramo vacío, dejaba « |» sobrando en la pantalla)
        var clean = stored.TrimEnd().TrimEnd('|').TrimEnd();
        return string.Join(PartSeparator, clean.Split(PartSeparator).Where(part => !string.IsNullOrWhiteSpace(part)).Select(part => Part(localizer, part, lang)));
    }

    private static string Part(IMessageLocalizer localizer, string part, string lang)
    {
        try
        {
            if (RowFieldPart.Match(part) is { Success: true } row)
                return Format(localizer.Localize(RowFieldReasonMessage, lang), row.Groups["row"].Value, FieldLabel(row.Groups["field"].Value, lang), localizer.Localize(row.Groups["msg"].Value, lang)) ?? part;
            if (FilePart.Match(part) is { Success: true } file)
                return Format(localizer.Localize(FileReasonMessage, lang), file.Groups["file"].Value, localizer.Localize(file.Groups["msg"].Value, lang)) ?? part;
            var whole = localizer.Localize(part, lang);
            if (!string.Equals(whole, part, StringComparison.Ordinal)) return whole;
            if (FieldPart.Match(part) is { Success: true } field)
                return FieldLabel(field.Groups["field"].Value, lang) + ": " + localizer.Localize(field.Groups["msg"].Value, lang);
        }
        catch (RegexMatchTimeoutException) { }
        return part;
    }

    /// <summary>El nombre de la variante: solo el que puso el sistema («Variante 2») se traduce; el que escribió el usuario, tal cual.</summary>
    public static string? VariantName(IMessageLocalizer? localizer, string? stored, string? lang)
    {
        if (localizer is null || string.IsNullOrEmpty(stored) || string.IsNullOrEmpty(lang)) return stored;
        try
        {
            if (DefaultVariant.Match(stored) is { Success: true } m)
                return Format(localizer.Localize(VariantNameMessage, lang), m.Groups["n"].Value) ?? stored;
        }
        catch (RegexMatchTimeoutException) { }
        return stored;
    }

    private static string? Format(string template, params object[] args)
    {
        try { return string.Format(CultureInfo.InvariantCulture, template, args); }
        catch (FormatException) { return null; }
    }

    private static IReadOnlyDictionary<string, string> Errors(IMessageLocalizer localizer, IReadOnlyDictionary<string, string> errors, string lang)
    {
        if (errors.Count == 0) return errors;
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (field, message) in errors) result[field] = Message(localizer, message, lang) ?? message;
        return result;
    }

    private static IReadOnlyList<string> List(IMessageLocalizer localizer, IReadOnlyList<string> messages, string lang)
        => messages.Count == 0 ? messages : messages.Select(m => Message(localizer, m, lang) ?? m).ToList();

    private static bool Skip(IMessageLocalizer? localizer, string? lang) => localizer is null || string.IsNullOrEmpty(lang);

    // ---------------------------------------------------------------- órdenes (ImportBatch ORDER)

    public static ImportRowDto ShowImport(this IMessageLocalizer? localizer, ImportRowDto row, string? lang)
    {
        if (Skip(localizer, lang)) return row;
        return row with
        {
            Errors = Errors(localizer!, row.Errors, lang!),
            Warnings = List(localizer!, row.Warnings, lang!),
            Error = Message(localizer, row.Error, lang),
            Lines = row.Lines?.Select(l => l with { Errors = Errors(localizer!, l.Errors, lang!) }).ToList(),
        };
    }

    public static ImportPreviewDto ShowImport(this IMessageLocalizer? localizer, ImportPreviewDto preview, string? lang)
        => Skip(localizer, lang) ? preview : preview with { Rows = preview.Rows.Select(r => localizer.ShowImport(r, lang)).ToList() };

    public static ImportResultDto ShowImport(this IMessageLocalizer? localizer, ImportResultDto result, string? lang)
        => Skip(localizer, lang) ? result : result with { Rows = result.Rows.Select(r => localizer.ShowImport(r, lang)).ToList() };

    // ---------------------------------------------------------------- consignatarios (ImportBatch CONSIGNEE)

    public static ConsigneeImportRowDto ShowImport(this IMessageLocalizer? localizer, ConsigneeImportRowDto row, string? lang)
    {
        if (Skip(localizer, lang)) return row;
        return row with
        {
            Errors = Errors(localizer!, row.Errors, lang!),
            Warnings = List(localizer!, row.Warnings, lang!),
            Error = Message(localizer, row.Error, lang),
            VariantName = VariantName(localizer, row.VariantName, lang),
        };
    }

    public static ConsigneeImportPreviewDto ShowImport(this IMessageLocalizer? localizer, ConsigneeImportPreviewDto preview, string? lang)
        => Skip(localizer, lang) ? preview : preview with { Rows = preview.Rows.Select(r => localizer.ShowImport(r, lang)).ToList() };

    public static ConsigneeImportResultDto ShowImport(this IMessageLocalizer? localizer, ConsigneeImportResultDto result, string? lang)
        => Skip(localizer, lang) ? result : result with { Rows = result.Rows.Select(r => localizer.ShowImport(r, lang)).ToList() };

    // ---------------------------------------------------------------- importaciones sin lote (productos, proveedores, almacenes, posiciones, órdenes de compra)

    public static EntityImportResultDto ShowImport(this IMessageLocalizer? localizer, EntityImportResultDto result, string? lang)
        => Skip(localizer, lang) ? result : result with { Rows = result.Rows.Select(r => r with { Errors = Errors(localizer!, r.Errors, lang!) }).ToList() };

    public static PurchaseOrderImportResultDto ShowImport(this IMessageLocalizer? localizer, PurchaseOrderImportResultDto result, string? lang)
        => Skip(localizer, lang)
            ? result
            : result with
            {
                Documents = result.Documents.Select(d => d.Issues.Count == 0 ? d : d with { Issues = d.Issues.Select(i => i with { Message = Message(localizer, i.Message, lang) ?? i.Message }).ToList() }).ToList(),
            };
}
