using Teikem.Domain.Sales;

namespace Teikem.Infrastructure.Tax;

/// <summary>
/// Lote 259 — una línea de la factura tal como se guardó, para repartir su IVU: su tasa (copia), el porcentaje realmente cobrado, el IVU guardado, si es el cargo de envío
/// (que no guarda tasa) y si su IVU es MANUAL (TaxReason MANUAL_OVERRIDE de la línea de la orden de venta). IsPeriodPartial (2026-12-30) = un período de exención de
/// producto le quitó parte de la tasa (EXEMPT_PRODUCT_PERIOD_PARTIAL): la línea se reparte igual, pero el envío no sigue su porcentaje.
/// </summary>
public sealed record QuickBooksTaxSource(int? TaxRateId, decimal TaxRatePct, decimal TaxAmount, bool IsShipping = false, bool IsManual = false, bool IsPeriodPartial = false);

/// <summary>
/// Lote 259 — el IVU de una factura repartido por ítem de impuesto de QuickBooks. Lines suma EXACTAMENTE el IVU de la factura (a centavos); HasUnsplit = una parte del IVU
/// no se pudo repartir por componente (IVU manual, línea sin tasa o tasa sin componentes, exención parcial que no se deduce, envío con varias tasas, o el IVU de las líneas
/// no suma el de la factura) y salió con el ítem de IVU de siempre. Un componente SIN ítem en el mapa también sale con el ítem de siempre, pero eso no es «sin desglose».
/// </summary>
public sealed record QuickBooksTaxSplit(IReadOnlyList<QuickBooksTaxLine> Lines, bool HasUnsplit);

/// <summary>
/// Lote 259 — reparte el IVU YA GUARDADO de una factura entre los ítems de impuesto de QuickBooks según el mapa «Ítem de impuesto por componente» (código del componente
/// de la tasa → nombre del ítem). Lógica pura, sobre las mismas piezas del desglose del Lote 243 (<see cref="TaxBreakdownRules"/>, <see cref="TaxRules.Allocate"/>):
/// - Las líneas con IVU se agrupan por (TaxRateId, TaxRatePct). TaxRatePct = Percent de la tasa: el IVU del grupo se reparte entre todos sus componentes;
///   TaxRatePct &lt; Percent: exención parcial, se deduce el subconjunto ÚNICO de componentes exentos (<see cref="TaxBreakdownRules.UniqueExemptSubset"/>); ambiguo,
///   inexistente o mayor que la tasa → sin desglose.
/// - IVU manual de la línea, línea sin tasa o tasa sin componentes → sin desglose (todo con el ítem de siempre).
/// - El IVU del envío (la línea del envío no guarda tasa) se suma al grupo SOLO si las líneas de producto con IVU usan un único (tasa, porcentaje) repartible; si no, sin desglose.
///   2026-12-30 — tampoco si ese porcentaje es el que dejó un período de exención de producto (el envío paga su IVU completo).
/// - Cada componente va a SU ítem (componentes con el mismo ítem se suman); un componente sin ítem en el mapa va al ítem de siempre.
/// - Se reparte a 6 decimales y se redondea a centavos con RESIDUO MAYOR sobre el IVU de la factura: no se pierde ni se inventa un centavo (los centavos que sobran van a
///   los ítems de mayor residuo).
/// - Si el IVU de las líneas no suma el IVU de la factura (factura armada a mano o vieja), TODO va con el ítem de siempre, como antes del lote.
/// - Mapa vacío = una sola línea con el ítem de siempre (idéntico a antes del lote). IVU 0 = ninguna línea.
/// </summary>
public static class QuickBooksTaxSplitRules
{
    public static QuickBooksTaxSplit Split(decimal invoiceTax, IReadOnlyList<QuickBooksTaxSource> lines, IReadOnlyDictionary<int, TaxRateInfo> rates,
        IReadOnlyDictionary<string, string> itemByComponent, string fallbackItem)
    {
        var target = Math.Round(invoiceTax, 2, MidpointRounding.AwayFromZero);
        if (target == 0m) return new QuickBooksTaxSplit(Array.Empty<QuickBooksTaxLine>(), false);
        var whole = new QuickBooksTaxSplit(new[] { new QuickBooksTaxLine(fallbackItem, target) }, false);
        if (itemByComponent.Count == 0) return whole;
        var taxed = lines.Where(l => l.TaxAmount != 0m).ToList();
        if (Math.Round(taxed.Sum(l => l.TaxAmount), 2, MidpointRounding.AwayFromZero) != target) return whole with { HasUnsplit = true };

        // acumuladores por ítem en orden de aparición (el de siempre al final); a 6 decimales
        var buckets = new List<(string Item, decimal Raw)>();
        decimal fallback = 0m;
        var unsplit = false;
        void Add(string item, decimal amount)
        {
            if (string.Equals(item.Trim(), fallbackItem.Trim(), StringComparison.OrdinalIgnoreCase)) { fallback += amount; return; }
            var i = buckets.FindIndex(b => string.Equals(b.Item, item, StringComparison.OrdinalIgnoreCase));
            if (i < 0) buckets.Add((item, amount));
            else buckets[i] = (buckets[i].Item, buckets[i].Raw + amount);
        }
        void Unsplit(decimal amount) { fallback += amount; unsplit = true; }

        TaxRateInfo? Splittable(int? rateId) => rateId is int id && rates.TryGetValue(id, out var r) && r.Components.Count > 0 && r.Percent > 0m ? r : null;

        var groups = taxed.Where(l => !l.IsShipping && !l.IsManual && Splittable(l.TaxRateId) is not null)
            .GroupBy(l => (l.TaxRateId, l.TaxRatePct))
            .Select(g => (Key: g.Key, Tax: g.Sum(l => l.TaxAmount)))
            .ToList();
        foreach (var l in taxed.Where(l => !l.IsShipping && (l.IsManual || Splittable(l.TaxRateId) is null))) Unsplit(l.TaxAmount);
        var shippingTax = taxed.Where(l => l.IsShipping).Sum(l => l.TaxAmount);
        var productGroups = taxed.Where(l => !l.IsShipping && !l.IsManual).Select(l => (l.TaxRateId, l.TaxRatePct)).Distinct().Count();
        if (shippingTax != 0m)
        {
            var periodPartial = taxed.Any(l => !l.IsShipping && !l.IsManual && l.IsPeriodPartial);
            if (groups.Count == 1 && productGroups == 1 && !periodPartial) groups[0] = (groups[0].Key, groups[0].Tax + shippingTax);
            else Unsplit(shippingTax);
        }

        foreach (var (key, tax) in groups)
        {
            var rate = Splittable(key.TaxRateId)!;
            IReadOnlySet<string>? exempt = null;
            if (key.TaxRatePct != rate.Percent)
            {
                exempt = key.TaxRatePct < rate.Percent ? TaxBreakdownRules.UniqueExemptSubset(rate, rate.Percent - key.TaxRatePct) : null;
                if (exempt is null) { Unsplit(tax); continue; }
            }
            foreach (var part in TaxRules.Allocate(tax, rate, TaxBreakdownRules.AllocationDecimals, exempt))
            {
                if (part.IsExempt || part.Amount == 0m) continue;
                Add(itemByComponent.TryGetValue(part.Code, out var item) && !string.IsNullOrWhiteSpace(item) ? item.Trim() : fallbackItem, part.Amount);
            }
        }

        var raw = buckets.Select(b => b.Raw).Append(fallback).ToList();
        var amounts = TaxBreakdownRules.LargestRemainder(raw, target, 2);
        var result = new List<QuickBooksTaxLine>();
        for (var i = 0; i < buckets.Count; i++)
            if (amounts[i] != 0m) result.Add(new QuickBooksTaxLine(buckets[i].Item, amounts[i]));
        if (amounts[^1] != 0m) result.Add(new QuickBooksTaxLine(fallbackItem, amounts[^1]));
        return new QuickBooksTaxSplit(result, unsplit);
    }
}
