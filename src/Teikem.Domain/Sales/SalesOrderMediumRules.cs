namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-15 (requerimiento 11 del plan de ventas y rutas) — por qué medio se recibió el pedido: catálogo LookupCode «SalesOrderMedium». Opcional en la orden
/// (SalesOrder.OrderMediumLookupId; NULL = no se dijo). Lo deja el vendedor; las adiciones y las modificaciones conservan el de la orden.
/// </summary>
public static class SalesOrderMediums
{
    public const string Domain = "SalesOrderMedium";
    /// <summary>Visita presencial (por omisión en la app del vendedor).</summary>
    public const string InPerson = "IN_PERSON";
    /// <summary>Llamada telefónica.</summary>
    public const string Phone = "PHONE";
    /// <summary>Mensaje de texto o WhatsApp.</summary>
    public const string Message = "MESSAGE";
    /// <summary>Correo electrónico.</summary>
    public const string Email = "EMAIL";
    public const string Other = "OTHER";
    public static readonly string[] All = { InPerson, Phone, Message, Email, Other };

    public const string Invalid = "El medio del pedido no es válido: use IN_PERSON, PHONE, MESSAGE, EMAIL u OTHER.";

    /// <summary>
    /// Normaliza el medio que manda el pedido: null = no viene (sin cambio); "" o solo espacios = quitarlo (Given true, Code null); un código válido (sin distinguir
    /// mayúsculas ni espacios) = ese código; cualquier otro = el error <see cref="Invalid"/>.
    /// </summary>
    public static (bool Given, string? Code, string? Error) Normalize(string? raw)
    {
        if (raw is null) return (false, null, null);
        var v = raw.Trim().ToUpperInvariant();
        if (v.Length == 0) return (true, null, null);
        return Array.IndexOf(All, v) >= 0 ? (true, v, null) : (true, null, Invalid);
    }
}
