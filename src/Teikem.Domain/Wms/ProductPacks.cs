namespace Teikem.Domain.Wms;

/// <summary>2026-12-30 — Para qué es un empaque del producto (docs/empaques-y-venta-por-paquete-diseno.md, parte 1).</summary>
public enum ProductPackKind { Receiving, Storage, Dispatch }

/// <summary>Un empaque: su unidad (UnitOfMeasure) y cuántas unidades base trae. Los dos vacíos = por unidad base.</summary>
public readonly record struct ProductPack(int? UomId, decimal? Qty);

/// <summary>Los tres empaques del producto. Son independientes: ninguno hereda de otro.</summary>
public sealed record ProductPacks(ProductPack Receiving, ProductPack Storage, ProductPack Dispatch)
{
    public static readonly ProductPacks None = new(default, default, default);

    /// <summary>La casilla «Mismo empaque para recibo, almacenaje y despacho» no se guarda: está marcada si los tres son iguales (también los tres vacíos).</summary>
    public bool AllEqual => Receiving == Storage && Receiving == Dispatch;

    public static ProductPacks Of(Product p) => new(new(p.PackUomLookupId, p.PackQty), new(p.StoragePackUomLookupId, p.StoragePackQty), new(p.DispatchPackUomLookupId, p.DispatchPackQty));

    /// <summary>
    /// Las unidades por paquete que ve el catálogo del pedido (con y sin conexión): con «Se vende solo por paquete», las de la regla de venta (PackQty); sin ella es solo ayuda
    /// de captura y van las del empaque de DESPACHO.
    /// </summary>
    public static decimal? OrderPackQty(Product p) => p.SellByPack && p.PackQty > 0m ? p.PackQty : p.DispatchPackQty;

    public void WriteTo(Product p)
    {
        (p.PackUomLookupId, p.PackQty) = (Receiving.UomId, Receiving.Qty);
        (p.StoragePackUomLookupId, p.StoragePackQty) = (Storage.UomId, Storage.Qty);
        (p.DispatchPackUomLookupId, p.DispatchPackQty) = (Dispatch.UomId, Dispatch.Qty);
    }
}

/// <summary>Lo que una petición dice de un empaque: null = sin cambio; Clear lo vacía (y manda sobre lo demás).</summary>
public readonly record struct PackChange(int? UomId, decimal? Qty, bool Clear)
{
    public bool IsNone => !Clear && UomId is null && Qty is null;

    /// <summary>Unidad y/o cantidad nuevas se combinan con lo actual (cambiar solo la cantidad conserva la unidad y al revés).</summary>
    public ProductPack ApplyTo(ProductPack current) => Clear ? default : new ProductPack(UomId ?? current.UomId, Qty ?? current.Qty);
}
