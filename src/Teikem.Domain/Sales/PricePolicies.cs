namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-30 (4.5 de docs/empaques-y-venta-por-paquete-diseno.md) — qué precio se le da al cliente (Client.PricePolicy) y a la cadena (ClientChain.PricePolicy):
/// LOWEST (por omisión) = el más bajo entre su lista, la de la cadena, la oferta y la lista general; OWN = si el producto está en SU lista vigente se cobra ese precio (y su
/// regla de paquete), aunque haya otro más bajo o una oferta.
/// </summary>
public static class PricePolicyCodes
{
    public const string Lowest = "LOWEST";
    public const string Own = "OWN";

    /// <summary>400 en pricePolicy (cliente).</summary>
    public const string ClientInvalid = "El precio que se le da al cliente debe ser LOWEST (precio más bajo) u OWN (precio del cliente).";
    /// <summary>400 en pricePolicy (cadena).</summary>
    public const string ChainInvalid = "El precio que se le da a la cadena debe ser LOWEST (precio más bajo) u OWN (precio de la cadena).";

    /// <summary>El código en mayúsculas; null si no es uno de los dos.</summary>
    public static string? Parse(string? value) => value?.Trim().ToUpperInvariant() is Lowest or Own ? value.Trim().ToUpperInvariant() : null;

    public static bool IsOwn(string? value) => Parse(value) == Own;
}

/// <summary>Los ajustes que cuentan al resolver el precio de un cliente: el suyo y el de su cadena ACTIVA (sin cliente o sin cadena = el más bajo).</summary>
public readonly record struct PricePolicies(bool ClientOwn, bool ChainOwn)
{
    public static PricePolicies Of(string? client, string? chain) => new(PricePolicyCodes.IsOwn(client), PricePolicyCodes.IsOwn(chain));
}
