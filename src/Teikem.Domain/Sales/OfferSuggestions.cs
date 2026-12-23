using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-23 — SUGERENCIAS DE OFERTAS: constantes. El sistema sugiere con reglas sobre los datos de la compañía (sin IA) y una persona decide: nada se publica solo.
/// Los tipos se guardan en OfferSuggestionDismissal.SuggestionType (CK_OfferSuggestionDismissal_Type en la sección «2026-12-23 — Sugerencias de ofertas» de update.sql).
/// </summary>
public static class OfferSuggestionTypes
{
    /// <summary>Existencia disponible en lotes que vencen pronto.</summary>
    public const string Expiring = "EXPIRING";
    /// <summary>Hay existencia y no se vende hace días.</summary>
    public const string NoMovement = "NO_MOVEMENT";
    /// <summary>Demasiados meses de existencia para lo que se vende.</summary>
    public const string Overstock = "OVERSTOCK";
    /// <summary>Las ventas de los últimos 30 días cayeron contra los 3 meses anteriores.</summary>
    public const string SalesDrop = "SALES_DROP";
    /// <summary>Margen alto y poca venta: hay espacio para descontar.</summary>
    public const string HighMarginSlow = "HIGH_MARGIN_SLOW";
    /// <summary>Producto nuevo que compran pocos clientes.</summary>
    public const string NewNoTraction = "NEW_NO_TRACTION";
    /// <summary>Clientes a los que ya les tocaba comprar el producto y no lo pidieron (dirigida).</summary>
    public const string LapsedBuyers = "LAPSED_BUYERS";
    /// <summary>Lo que más compraban los clientes que dejaron de pedir (dirigida).</summary>
    public const string InactiveClients = "INACTIVE_CLIENTS";
    /// <summary>Dos productos que salen juntos en el mismo pedido.</summary>
    public const string BoughtTogether = "BOUGHT_TOGETHER";
    /// <summary>Casi toda la cadena o ruta lo compra y algunos clientes no (dirigida).</summary>
    public const string LowPenetration = "LOW_PENETRATION";
    /// <summary>El año pasado, en las próximas semanas del calendario, se vendió bastante más que su promedio.</summary>
    public const string Seasonal = "SEASONAL";
    /// <summary>Una oferta ya vencida que subió las ventas del producto.</summary>
    public const string RepeatOffer = "REPEAT_OFFER";

    /// <summary>Todos, en el orden en que se muestran.</summary>
    public static readonly IReadOnlyList<string> All = new[]
    {
        Expiring, NoMovement, Overstock, SalesDrop, HighMarginSlow, NewNoTraction, LapsedBuyers, InactiveClients, BoughtTogether, LowPenetration, Seasonal, RepeatOffer,
    };

    /// <summary>Las DIRIGIDAS: la oferta que sugieren es solo para los clientes que trae el motivo (público INCLUDE).</summary>
    public static readonly IReadOnlySet<string> Targeted = new HashSet<string> { LapsedBuyers, InactiveClients, LowPenetration };

    /// <summary>Recorta y pasa a mayúsculas; null si no es un tipo conocido.</summary>
    public static string? Normalize(string? type)
    {
        var v = type?.Trim().ToUpperInvariant();
        return v is not null && All.Contains(v) ? v : null;
    }
}

/// <summary>Por qué una sugerencia no trae precio (no se puede convertir en oferta).</summary>
public static class OfferSuggestionBlockers
{
    /// <summary>El producto no tiene precio en la lista general ni precio de venta.</summary>
    public const string NoPrice = "NO_PRICE";
    /// <summary>El producto no tiene costo: no se puede asegurar que la oferta no quede por debajo de él.</summary>
    public const string NoCost = "NO_COST";
    /// <summary>Sin espacio para descontar: el precio de hoy ya está en el piso (costo más el margen mínimo, o el precio mínimo).</summary>
    public const string NoRoom = "NO_ROOM";
}

/// <summary>2026-12-23 — códigos y topes de las sugerencias de ofertas.</summary>
public static class OfferSuggestionCodes
{
    /// <summary>EntityType de la bitácora (criterios y descartes), sembrado en update.sql.</summary>
    public const string EntityType = "OFFER_SUGGESTION";
    /// <summary>Máximo de sugerencias por tipo que se devuelven (las de más peso primero).</summary>
    public const int MaxPerType = 200;
    /// <summary>Máximo de productos por descarte y por oferta creada.</summary>
    public const int MaxSelection = OfferCodes.MaxItems;
    /// <summary>Filtro de categoría: 0 = los productos sin categoría.</summary>
    public const int NoCategory = 0;
    /// <summary>Entre los niveles de la categoría: «Carnicería › Res».</summary>
    public const string CategorySeparator = " › ";
    public const int MaxReasonLength = 300;
    public const int MaxDismissDays = 365;
}

/// <summary>
/// 2026-12-23 — los criterios de las sugerencias por compañía (una fila; sin fila valen los valores por omisión de aquí). Los límites de cada uno están en
/// <see cref="OfferSuggestionCriteria.All"/> y los repite CK_OfferSuggestionSetting_Ranges.
/// </summary>
[AuditEntity(OfferSuggestionCodes.EntityType)]
public class OfferSuggestionSetting : ITenantScoped
{
    public int TenantId { get; set; }
    /// <summary>EXPIRING: días que faltan para vencer.</summary>
    public int ExpiringDays { get; set; } = 60;
    /// <summary>NO_MOVEMENT: días sin una venta.</summary>
    public int NoMovementDays { get; set; } = 60;
    /// <summary>OVERSTOCK: meses de cobertura (existencia ÷ venta mensual promedio de los últimos 3 meses).</summary>
    public int OverstockMonths { get; set; } = 6;
    /// <summary>SALES_DROP: % de caída de los últimos 30 días contra el promedio mensual de los 3 meses anteriores.</summary>
    public int SalesDropPercent { get; set; } = 40;
    /// <summary>SALES_DROP, SEASONAL y REPEAT_OFFER: unidades mínimas para que la comparación no sea ruido.</summary>
    public int MinVolumeUnits { get; set; } = 10;
    /// <summary>HIGH_MARGIN_SLOW: % de margen sobre costo.</summary>
    public int HighMarginPercent { get; set; } = 50;
    /// <summary>HIGH_MARGIN_SLOW: venta mensual (unidades) que se considera baja.</summary>
    public int SlowMonthlyUnits { get; set; } = 10;
    /// <summary>NEW_NO_TRACTION: días desde que se creó el producto.</summary>
    public int NewProductDays { get; set; } = 90;
    /// <summary>NEW_NO_TRACTION: lo compran como mucho estos clientes.</summary>
    public int NewProductMaxClients { get; set; } = 3;
    /// <summary>LAPSED_BUYERS: % de su frecuencia que tiene que haber pasado (150 = vez y media lo que suele tardar en volver a comprarlo).</summary>
    public int LapsedPercent { get; set; } = 150;
    /// <summary>INACTIVE_CLIENTS: días sin pedidos.</summary>
    public int InactiveClientDays { get; set; } = 60;
    /// <summary>BOUGHT_TOGETHER: pedidos en que salieron juntos, como mínimo (soporte).</summary>
    public int PairMinOrders { get; set; } = 5;
    /// <summary>BOUGHT_TOGETHER: % de los pedidos con el producto que también llevan el otro (confianza).</summary>
    public int PairConfidencePercent { get; set; } = 50;
    /// <summary>LOW_PENETRATION: % de los clientes de la cadena o ruta que ya lo compran.</summary>
    public int PenetrationPercent { get; set; } = 60;
    /// <summary>SEASONAL: semanas del calendario que se miran hacia adelante.</summary>
    public int SeasonWeeks { get; set; } = 6;
    /// <summary>SEASONAL: % por encima de su promedio.</summary>
    public int SeasonLiftPercent { get; set; } = 50;
    /// <summary>REPEAT_OFFER: % de más que vendió durante la oferta contra el período igual anterior.</summary>
    public int RepeatLiftPercent { get; set; } = 30;
    /// <summary>Descuentos (%) por escalón de severidad.</summary>
    public int DiscountLow { get; set; } = 10;
    public int DiscountMedium { get; set; } = 15;
    public int DiscountHigh { get; set; } = 25;
    /// <summary>Margen mínimo (% sobre costo) que siempre queda: ningún precio sugerido baja de ahí.</summary>
    public int MinMarginPercent { get; set; } = 5;
    /// <summary>Días que una sugerencia descartada deja de salir (se puede cambiar al descartar).</summary>
    public int DismissDays { get; set; } = 30;
    /// <summary>Días de vigencia que se proponen para la oferta nueva.</summary>
    public int OfferDays { get; set; } = 14;
    [NotAudited] public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
    public int? UpdatedBy { get; set; }
}

/// <summary>
/// 2026-12-23 — un tipo de sugerencia descartado (pospuesto) para un producto hasta DismissedUntil inclusive. Uno activo por compañía, producto y tipo
/// (UX_OfferSuggestionDismissal_Active); descartar otra vez cambia el mismo renglón (la bitácora guarda los anteriores). Restaurar = IsActive 0. Nunca DELETE.
/// </summary>
[AuditEntity(OfferSuggestionCodes.EntityType)]
public class OfferSuggestionDismissal : ITenantScoped, ISoftDeletable
{
    public int OfferSuggestionDismissalId { get; set; }
    public int TenantId { get; set; }
    public int ProductId { get; set; }
    public string SuggestionType { get; set; } = string.Empty;
    public string? Reason { get; set; }
    public DateOnly DismissedUntil { get; set; }
    [NotAudited] public DateTime DismissedAtUtc { get; set; }
    public int? DismissedBy { get; set; }
    public bool IsActive { get; set; } = true;
    [NotAudited] public DateTime? RestoredAtUtc { get; set; }
    public int? RestoredBy { get; set; }
}

/// <summary>Un criterio editable: su clave (la del contrato), sus límites y cómo se lee y se escribe en la fila de la compañía.</summary>
public sealed record OfferSuggestionCriterion(string Key, int Min, int Max, Func<OfferSuggestionSetting, int> Get, Action<OfferSuggestionSetting, int> Set);

/// <summary>2026-12-23 — los criterios editables con sus límites (los valores por omisión son los de <see cref="OfferSuggestionSetting"/>).</summary>
public static class OfferSuggestionCriteria
{
    public static readonly IReadOnlyList<OfferSuggestionCriterion> All = new OfferSuggestionCriterion[]
    {
        new("expiringDays", 1, 365, s => s.ExpiringDays, (s, v) => s.ExpiringDays = v),
        new("noMovementDays", 7, 365, s => s.NoMovementDays, (s, v) => s.NoMovementDays = v),
        new("overstockMonths", 1, 60, s => s.OverstockMonths, (s, v) => s.OverstockMonths = v),
        new("salesDropPercent", 5, 100, s => s.SalesDropPercent, (s, v) => s.SalesDropPercent = v),
        new("minVolumeUnits", 1, 1_000_000, s => s.MinVolumeUnits, (s, v) => s.MinVolumeUnits = v),
        new("highMarginPercent", 1, 1000, s => s.HighMarginPercent, (s, v) => s.HighMarginPercent = v),
        new("slowMonthlyUnits", 1, 1_000_000, s => s.SlowMonthlyUnits, (s, v) => s.SlowMonthlyUnits = v),
        new("newProductDays", 15, 365, s => s.NewProductDays, (s, v) => s.NewProductDays = v),
        new("newProductMaxClients", 0, 1000, s => s.NewProductMaxClients, (s, v) => s.NewProductMaxClients = v),
        new("lapsedPercent", 100, 1000, s => s.LapsedPercent, (s, v) => s.LapsedPercent = v),
        new("inactiveClientDays", 7, 365, s => s.InactiveClientDays, (s, v) => s.InactiveClientDays = v),
        new("pairMinOrders", 2, 10_000, s => s.PairMinOrders, (s, v) => s.PairMinOrders = v),
        new("pairConfidencePercent", 1, 100, s => s.PairConfidencePercent, (s, v) => s.PairConfidencePercent = v),
        new("penetrationPercent", 1, 99, s => s.PenetrationPercent, (s, v) => s.PenetrationPercent = v),
        new("seasonWeeks", 1, 12, s => s.SeasonWeeks, (s, v) => s.SeasonWeeks = v),
        new("seasonLiftPercent", 5, 1000, s => s.SeasonLiftPercent, (s, v) => s.SeasonLiftPercent = v),
        new("repeatLiftPercent", 5, 1000, s => s.RepeatLiftPercent, (s, v) => s.RepeatLiftPercent = v),
        new("discountLow", 1, 90, s => s.DiscountLow, (s, v) => s.DiscountLow = v),
        new("discountMedium", 1, 90, s => s.DiscountMedium, (s, v) => s.DiscountMedium = v),
        new("discountHigh", 1, 90, s => s.DiscountHigh, (s, v) => s.DiscountHigh = v),
        new("minMarginPercent", 0, 500, s => s.MinMarginPercent, (s, v) => s.MinMarginPercent = v),
        new("dismissDays", 1, OfferSuggestionCodes.MaxDismissDays, s => s.DismissDays, (s, v) => s.DismissDays = v),
        new("offerDays", 1, 365, s => s.OfferDays, (s, v) => s.OfferDays = v),
    };
}
