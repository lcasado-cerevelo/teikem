using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>Lote 264 — constantes del documento de despacho de la orden de venta (DSP-#####).</summary>
public static class SalesDispatchDocumentCodes
{
    /// <summary>Contador de números (NumberSequence.Kind y TenantNumbering.Kind), por compañía.</summary>
    public const string NumberKind = "DISPATCHDOC";
    /// <summary>Patrón de fábrica: DSP- y cinco dígitos (el catálogo de documentos de la compañía lo referencia; ningún servicio lo usa directo).</summary>
    public const string NumberPattern = "DSP-#####";
}

/// <summary>
/// Lote 264 — documento de despacho de una orden de venta: la hoja que el almacén imprime para sacar la orden (número DSP-#####, cliente, a dónde va, zona y día
/// de salida, líneas con lote, precio e IVU). El número se asigna en la PRIMERA impresión y es uno solo por orden (únicos por (TenantId, SalesOrderId) y por
/// (TenantId, Number)); cada impresión sube PrintCount y anota quién y cuándo. El PDF lo arma el navegador con lo que devuelve el API. Nunca se borra.
/// </summary>
public class SalesDispatchDocument : ITenantScoped
{
    public int SalesDispatchDocumentId { get; set; }
    public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int SalesOrderId { get; set; }
    public string Number { get; set; } = string.Empty;
    public DateTime IssuedAtUtc { get; set; }
    public int? IssuedBy { get; set; }
    public int PrintCount { get; set; }
    public DateTime? LastPrintedAtUtc { get; set; }
    public int? LastPrintedBy { get; set; }
    public byte[]? RowVersion { get; set; }
}

/// <summary>Lote 264 — reglas puras del documento de despacho. El manual y la FAQ citan los mensajes tal cual.</summary>
public static class SalesDispatchDocumentRules
{
    /// <summary>Máximo de documentos por impresión («Imprimir todas» con el filtro del tablero).</summary>
    public const int MaxPerPrint = 100;

    /// <summary>400 (campo orderPublicIds): la lista vino vacía.</summary>
    public const string OrdersRequired = "Indique al menos una orden.";

    /// <summary>400 (campo orderPublicIds): más de 100 órdenes distintas.</summary>
    public const string TooMany = "Se pueden imprimir como máximo 100 documentos a la vez.";

    /// <summary>422: la orden está en borrador o cancelada.</summary>
    public static string NotRequested(string orderNumber) => $"La orden {orderNumber} no está solicitada: no tiene documento de despacho.";

    /// <summary>¿Una orden en este estatus tiene documento de despacho? Solo las solicitadas, despachadas en parte o despachadas (no borrador ni cancelada).</summary>
    public static bool Printable(string statusCode) => statusCode is SalesOrderStatuses.Requested or SalesOrderStatuses.Partial or SalesOrderStatuses.Shipped;

    /// <summary>Las órdenes pedidas, sin repetir y en el orden en que llegaron (sin Guid vacío). Lanza nada: quien llama valida vacío y tope.</summary>
    public static List<Guid> Distinct(IEnumerable<Guid>? ids)
        => (ids ?? Array.Empty<Guid>()).Where(g => g != Guid.Empty).Distinct().ToList();

    /// <summary>null si la lista sirve; si no, el mensaje del 400.</summary>
    public static string? Validate(IReadOnlyCollection<Guid> distinctIds)
        => distinctIds.Count == 0 ? OrdersRequired : distinctIds.Count > MaxPerPrint ? TooMany : null;

    /// <summary>
    /// La cantidad que sale en el documento por línea: lo que ya se recolectó (despachado) más lo que sigue reservado; lo que está en backorder no va (no sale
    /// con esta orden hasta que se surta). Nunca negativa.
    /// </summary>
    public static decimal LineQuantity(decimal qtyShipped, decimal qtyReserved) => Math.Max(0m, qtyShipped) + Math.Max(0m, qtyReserved);

    /// <summary>
    /// El IVU de la línea en el documento: el guardado en la línea en proporción a la cantidad del documento sobre lo pedido (igual al guardado si sale todo),
    /// redondeado a <paramref name="decimals"/>. Exenta o sin impuesto = 0.
    /// </summary>
    /// <remarks>2026-12-30: con descuento por paquete la proporción es por el neto (<paramref name="netShare"/> = neto del documento ÷ neto de la línea).</remarks>
    public static decimal LineTax(decimal storedTax, decimal qtyOrdered, decimal documentQty, bool isExempt, int decimals = 2, decimal? netShare = null)
    {
        if (isExempt || storedTax == 0m || documentQty <= 0m) return 0m;
        if (qtyOrdered <= 0m || documentQty >= qtyOrdered) return storedTax;
        return Math.Round(netShare is decimal share ? storedTax * share : storedTax * documentQty / qtyOrdered, Math.Clamp(decimals, 0, 4), MidpointRounding.AwayFromZero);
    }

    /// <summary>
    /// 2026-12-30 — el descuento por paquete de lo que sale en el documento: el guardado en la línea si sale todo lo pedido; si no, el de esa cantidad con la copia del paquete
    /// (lo mismo que costará al facturarla).
    /// </summary>
    public static decimal LineDiscount(SalesOrderLine line, decimal documentQty)
        => documentQty >= line.QtyOrdered ? line.DiscountAmount : PackPriceRules.InvoiceDiscount(line.UnitPrice, PackPrice.Of(line.PackQty, line.PackPrice), 0m, 0m, documentQty, line.QtyOrdered);

    /// <summary>Importe de la línea: cantidad × precio, redondeado a <paramref name="decimals"/>.</summary>
    public static decimal LineAmount(decimal quantity, decimal unitPrice, int decimals = 2)
        => Math.Round(quantity * unitPrice, Math.Clamp(decimals, 0, 4), MidpointRounding.AwayFromZero);
}

/// <summary>Lote 264 — filtros del tablero de despacho por orden (GET /sales-dispatch/board).</summary>
public static class SalesDispatchBoardQueryRules
{
    /// <summary>Página por omisión y máxima de «Despachados».</summary>
    public const int DefaultTake = 50;
    public const int MaxTake = 200;

    /// <summary>400 (campo from): el rango de días de «Despachados» al revés.</summary>
    public const string RangeInverted = "La fecha inicial de «Despachados» no puede ser posterior a la final.";

    /// <summary>Tope de días del rango de «Despachados» (un año).</summary>
    public const int MaxRangeDays = 366;

    /// <summary>400 (campo to): el rango pasa de un año.</summary>
    public const string RangeTooLong = "El rango de «Despachados» no puede pasar de 366 días.";

    public static (int Skip, int Take) Page(int skip, int take) => (Math.Max(0, skip), Math.Clamp(take <= 0 ? DefaultTake : take, 1, MaxTake));

    /// <summary>El rango de días locales de «Despachados»: sin fechas = hoy; con una sola, ese día hasta hoy (o desde hoy). Devuelve el error si no sirve.</summary>
    public static (DateOnly From, DateOnly To, string? Error, string? Field) Range(DateOnly? from, DateOnly? to, DateOnly today)
    {
        var f = from ?? (to is DateOnly t0 && t0 < today ? t0 : today);
        var t = to ?? (from is DateOnly f0 && f0 > today ? f0 : today);
        if (f > t) return (f, t, RangeInverted, "from");
        if (t.DayNumber - f.DayNumber + 1 > MaxRangeDays) return (f, t, RangeTooLong, "to");
        return (f, t, null, null);
    }

    /// <summary>El texto del buscador: sin espacios a la orilla, máximo 100 caracteres; vacío = null.</summary>
    public static string? Search(string? search)
    {
        var s = (search ?? string.Empty).Trim();
        if (s.Length == 0) return null;
        return s.Length > 100 ? s[..100] : s;
    }
}
