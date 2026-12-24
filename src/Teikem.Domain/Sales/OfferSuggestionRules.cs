namespace Teikem.Domain.Sales;

/// <summary>
/// Una línea vendida: el día (de la compañía), el cliente (null = nombre del historial sin emparejar), el producto, el documento (la misma clave = el mismo pedido),
/// la cantidad (negativa en una nota de crédito) y el monto.
/// </summary>
public readonly record struct SuggestionSale(DateOnly Day, int? ClientId, int ProductId, long Document, decimal Quantity, decimal Amount);

/// <summary>Existencia disponible para vender de un producto en un lote (Expiry null = sin lote o sin fecha).</summary>
public readonly record struct SuggestionStock(int ProductId, decimal Quantity, DateOnly? Expiry);

/// <summary>
/// Un producto que se puede sugerir. CreatedOn = desde cuándo existe: el día en que se creó o, si es anterior, el de su primera venta conocida (la más vieja de las dos).
/// Solo se conoce para los creados hace poco; null = no es nuevo.
/// </summary>
public sealed record SuggestionProduct(int ProductId, decimal? Price, decimal? Cost, DateOnly? CreatedOn = null);

/// <summary>Un cliente activo con su cadena activa y su ruta de venta efectiva.</summary>
public sealed record SuggestionClient(int ClientId, int? ChainId = null, int? RouteId = null);

/// <summary>Una oferta ya vencida (publicada) con sus productos.</summary>
public sealed record SuggestionPastOffer(int OfferId, string Name, DateOnly From, DateOnly To, IReadOnlyList<int> ProductIds);

/// <summary>Todo lo que mira el cálculo. DataSince = la primera venta conocida de la compañía dentro de la ventana (null = no hay ventas).</summary>
public sealed record SuggestionInput(DateOnly Today, OfferSuggestionSetting Settings, IReadOnlyList<SuggestionProduct> Products, IReadOnlyList<SuggestionSale> Sales,
    IReadOnlyList<SuggestionStock> Stock, IReadOnlyList<SuggestionClient> Clients, IReadOnlyList<SuggestionPastOffer> PastOffers);

/// <summary>Grupo de clientes de LOW_PENETRATION.</summary>
public static class SuggestionGroups
{
    public const string Chain = "CHAIN";
    public const string Route = "ROUTE";
}

/// <summary>
/// Un motivo: el tipo, el producto, el escalón (1 a 3) y sus números. Qué campos trae cada tipo:
/// EXPIRING Quantity (por vencer), Date (la más cercana), Days (hasta ella) · NO_MOVEMENT Quantity (existencia), Date y Days (última venta; null = ninguna en 12 meses) ·
/// OVERSTOCK Quantity, Units (venta mensual), Months (cobertura) · SALES_DROP Units (últimos 30 días), PreviousUnits (promedio mensual anterior), Percent (caída) ·
/// HIGH_MARGIN_SLOW Percent (margen sobre costo), Units (venta mensual) · NEW_NO_TRACTION Date (creado), Days, Clients (que lo compraron) · LAPSED_BUYERS Clients, Days
/// (cada cuánto lo compraban, promedio) · INACTIVE_CLIENTS Clients, Days (promedio sin pedir) · BOUGHT_TOGETHER PartnerProductId, Orders (juntos), TotalOrders (con este
/// producto), Percent (confianza) · LOW_PENETRATION GroupKind y GroupId, Orders = clientes que lo compran, TotalOrders = clientes del grupo que compran, Percent,
/// Clients (los que faltan) · SEASONAL Date y DateTo (el período del año pasado), Units (en él), PreviousUnits (lo normal en ese tiempo), Percent (de más; null = solo se
/// vendió en la temporada) · REPEAT_OFFER OfferId, Date y DateTo (su vigencia), Units, PreviousUnits (el período igual anterior), Percent (de más; null = antes no se vendía).
/// ClientIds: los clientes de las dirigidas. Weight ordena dentro del tipo (más = primero).
/// </summary>
public sealed record SuggestionReason(string Type, int ProductId, int Severity, decimal Weight)
{
    public decimal? Quantity { get; init; }
    public DateOnly? Date { get; init; }
    public DateOnly? DateTo { get; init; }
    public int? Days { get; init; }
    public decimal? Months { get; init; }
    public decimal? Units { get; init; }
    public decimal? PreviousUnits { get; init; }
    public decimal? Percent { get; init; }
    public int? Clients { get; init; }
    public int? Orders { get; init; }
    public int? TotalOrders { get; init; }
    public int? PartnerProductId { get; init; }
    public string? GroupKind { get; init; }
    public int? GroupId { get; init; }
    public int? OfferId { get; init; }
    public IReadOnlyList<int> ClientIds { get; init; } = Array.Empty<int>();
}

/// <summary>Una oferta pasada que no movió las ventas: se muestra como dato y no se sugiere repetirla.</summary>
public sealed record SuggestionFlop(int OfferId, decimal Units, decimal PreviousUnits);

/// <summary>Los números de venta y existencia de un producto que se muestran en su fila.</summary>
public sealed record SuggestionProductStats(decimal Stock, DateOnly? NearestExpiry, decimal Units30, decimal Units90, DateOnly? LastSale);

/// <summary>
/// La sugerencia de un producto: todos sus motivos (el de más escalón primero), el escalón mayor (de él sale el descuento) y el público: null = todos; si TODOS los
/// motivos son dirigidos, los clientes de todos ellos.
/// </summary>
public sealed record MergedSuggestion(int ProductId, int Severity, IReadOnlyList<SuggestionReason> Reasons, IReadOnlyList<int>? AudienceClientIds);

/// <summary>El precio que se sugiere: con Blocker (OfferSuggestionBlockers) no hay precio. DiscountPercent = el que queda de verdad (el piso puede recortar el del escalón).</summary>
public sealed record SuggestedPrice(decimal? Price, decimal? DiscountPercent, decimal? Floor, decimal? CurrentMargin, decimal? SuggestedMargin, bool LimitedByFloor, string? Blocker);

/// <summary>
/// 2026-12-23 — SUGERENCIAS DE OFERTAS: reglas puras (sin EF; OfferSuggestionService les da los datos). Aquí viven los criterios, los escalones de descuento, el piso del
/// precio y la fusión de motivos. Mensajes públicos: el manual y la FAQ los citan tal cual.
/// <para>
/// La ventana de ventas es de 12 meses hasta hoy. «Unidades» = lo pedido menos lo devuelto. Los criterios que venden lo que hay (todos menos SEASONAL y REPEAT_OFFER) piden
/// existencia disponible; lo vencido no cuenta como existencia.
/// </para>
/// </summary>
public static class OfferSuggestionRules
{
    public const string BodyRequired = "El cuerpo de la solicitud es obligatorio.";
    public static string CriterionRange(int min, int max) => $"Este criterio debe ser un número entero entre {min} y {max}.";
    public const string DiscountsOrder = "Los descuentos van de menor a mayor: el mediano no puede ser menor que el bajo ni el alto menor que el mediano.";
    public const string TypeInvalid = "Ese tipo de sugerencia no existe.";
    public const string ItemsRequired = "Escoja al menos una sugerencia.";
    public static readonly string TooManyItems = $"Se admiten como máximo {OfferSuggestionCodes.MaxSelection} productos a la vez.";
    public static readonly string ReasonTooLong = $"El motivo no puede pasar de {OfferSuggestionCodes.MaxReasonLength} caracteres.";
    public static readonly string DismissDaysRange = $"Los días para posponer deben ser un número entero entre 1 y {OfferSuggestionCodes.MaxDismissDays}.";
    public const string RestoreRequired = "Escoja al menos una sugerencia descartada para restaurarla.";
    public static string ItemWithoutPrice(string sku) => $"El producto {sku} no tiene precio en la lista general ni precio de venta: póngale uno antes de crear la oferta.";
    public static string ItemWithoutCost(string sku) => $"El producto {sku} no tiene costo: póngaselo antes de crear la oferta, para no vender por debajo de él.";
    public static string ItemNoRoom(string sku) => $"El producto {sku} no tiene espacio para descontar: su precio de hoy ya está en el mínimo permitido.";
    public static string PriceBelowFloor(string sku, decimal floor) => $"El precio de oferta de {sku} no puede ser menor que {OfferRules.Money(floor)} (el costo más el margen mínimo, o el precio mínimo).";
    public static string PriceNotLower(string sku, decimal current) => $"El precio de oferta de {sku} tiene que ser menor que el precio de hoy ({OfferRules.Money(current)}).";
    public static string AlreadyInOffer(string sku, string offer) => $"El producto {sku} ya está en la oferta vigente «{offer}».";
    public const string ItemIsKit = "Los kits no se sugieren: agréguelos en la ficha de la oferta.";
    public const string DefaultNotes = "Creada desde Sugerencias de ofertas.";

    // ---- topes fijos (no son criterios de la compañía; el manual los dice)
    /// <summary>Días de compra distintos del mismo producto para saber cada cuánto lo compra un cliente.</summary>
    public const int MinPurchaseDays = 3;
    /// <summary>Un cliente que compra a diario no «dejó de comprar» por faltar un par de días.</summary>
    public const int MinLapsedDays = 7;
    /// <summary>Un producto recién creado tiene este tiempo antes de decir que no arranca, que sobra o que se mueve poco.</summary>
    public const int MinProductAgeDays = 14;
    /// <summary>Clientes que compran en la cadena o ruta para poder compararlos.</summary>
    public const int MinGroupClients = 4;
    /// <summary>Productos principales que se proponen por cada cliente inactivo.</summary>
    public const int TopProductsPerInactiveClient = 5;
    /// <summary>Un pedido con más productos distintos que esto no dice nada de lo que se compra junto (y encarece el cálculo).</summary>
    public const int MaxProductsPerDocument = 100;
    /// <summary>Tienen que salir juntos al menos este tanto más de lo que saldrían por casualidad (si no, lo que va en casi todos los pedidos haría pareja con todo).</summary>
    public const decimal MinPairLift = 1.2m;
    /// <summary>Una oferta pasada más larga que esto no se compara con un período anterior.</summary>
    public const int MaxPastOfferDays = 120;

    /// <summary>Primer día de la ventana de ventas (12 meses).</summary>
    public static DateOnly WindowStart(DateOnly today) => today.AddYears(-1);

    /// <summary>
    /// ¿El producto cae en la categoría pedida? <paramref name="chain"/> = sus categorías desde la raíz (el departamento) hasta la suya: escoger una de arriba trae todo lo de
    /// sus hijas. Null = sin filtro; 0 = solo los que no tienen categoría.
    /// </summary>
    public static bool InCategory(IReadOnlyList<int> chain, int? wanted)
        => wanted is not int id || (id == OfferSuggestionCodes.NoCategory ? chain.Count == 0 : chain.Contains(id));

    // ================================================================ criterios de la compañía

    /// <summary>Los errores de unos criterios, por clave del contrato (vacío = valen).</summary>
    public static IReadOnlyDictionary<string, string> Validate(OfferSuggestionSetting s)
    {
        var errors = new Dictionary<string, string>();
        foreach (var c in OfferSuggestionCriteria.All)
            if (c.Get(s) < c.Min || c.Get(s) > c.Max) errors[c.Key] = CriterionRange(c.Min, c.Max);
        if (errors.Count == 0 && (s.DiscountMedium < s.DiscountLow || s.DiscountHigh < s.DiscountMedium)) errors["discountHigh"] = DiscountsOrder;
        return errors;
    }

    // ================================================================ precio

    /// <summary>El descuento (%) del escalón: 1 = bajo, 2 = mediano, 3 = alto.</summary>
    public static int DiscountFor(int severity, OfferSuggestionSetting s) => severity >= 3 ? s.DiscountHigh : severity == 2 ? s.DiscountMedium : s.DiscountLow;

    /// <summary>Decimales de un precio sugerido: centavos; un precio de menos de un dólar conserva 4 (precio por unidad).</summary>
    private static int Decimals(decimal price) => price < 1m ? 4 : 2;

    /// <summary>Margen (%) sobre el costo, a 1 decimal; null sin precio o sin costo.</summary>
    public static decimal? MarginPercent(decimal? price, decimal? cost)
        => price is decimal p && cost is decimal c && c > 0m ? Math.Round((p - c) / c * 100m, 1, MidpointRounding.AwayFromZero) : null;

    /// <summary>
    /// El piso: el costo más el margen mínimo o, si es mayor, el precio mínimo configurado. Se redondea HACIA ARRIBA (nunca un centavo por debajo). Null sin costo.
    /// </summary>
    public static decimal? Floor(decimal? cost, decimal? minPrice, int minMarginPercent)
    {
        if (cost is not decimal c || c <= 0m) return null;
        var raw = c * (1m + minMarginPercent / 100m);
        if (minPrice is decimal m && m > raw) raw = m;
        var factor = Decimals(raw) == 4 ? 10_000m : 100m;
        return Math.Ceiling(raw * factor) / factor;
    }

    /// <summary>
    /// El precio sugerido: el de hoy menos el descuento del escalón, nunca por debajo del piso. Sin precio o sin costo no se sugiere nada; si el piso ya alcanza el precio
    /// de hoy, NO_ROOM («sin espacio para descontar»).
    /// </summary>
    public static SuggestedPrice Suggest(decimal? current, decimal? cost, decimal? minPrice, int discountPercent, int minMarginPercent)
    {
        var margin = MarginPercent(current, cost);
        var floor = Floor(cost, minPrice, minMarginPercent);
        if (current is not decimal now || now <= 0m) return new SuggestedPrice(null, null, floor, null, null, false, OfferSuggestionBlockers.NoPrice);
        if (floor is not decimal fl) return new SuggestedPrice(null, null, null, null, null, false, OfferSuggestionBlockers.NoCost);
        var target = Math.Round(now * (1m - discountPercent / 100m), Decimals(now), MidpointRounding.AwayFromZero);
        var limited = target < fl;
        var price = limited ? fl : target;
        if (price >= now) return new SuggestedPrice(null, null, fl, margin, null, false, OfferSuggestionBlockers.NoRoom);
        return new SuggestedPrice(price, Math.Round((now - price) / now * 100m, 1, MidpointRounding.AwayFromZero), fl, margin, MarginPercent(price, cost), limited, null);
    }

    /// <summary>¿El precio que escribió la persona vale? Entre el piso (incluido) y el precio de hoy (excluido). Null = vale.</summary>
    public static string? PriceProblem(string sku, decimal price, decimal current, decimal floor)
        => price < floor ? PriceBelowFloor(sku, floor) : price >= current ? PriceNotLower(sku, current) : null;

    // ================================================================ fusión de motivos

    /// <summary>
    /// Una fila por producto con todos sus motivos. Un tipo no se repite (queda el de más escalón y, a igual escalón, el de más peso). El escalón de la fila es el mayor.
    /// El público es dirigido solo si TODOS los motivos lo son (con un motivo para todos, la oferta es para todos).
    /// </summary>
    public static IReadOnlyList<MergedSuggestion> Merge(IEnumerable<SuggestionReason> reasons)
        => reasons.GroupBy(r => r.ProductId).Select(g =>
        {
            var list = g.GroupBy(r => r.Type).Select(t => t.OrderByDescending(r => r.Severity).ThenByDescending(r => r.Weight).First())
                .OrderByDescending(r => r.Severity).ThenBy(r => TypeOrder(r.Type)).ToList();
            IReadOnlyList<int>? audience = list.All(r => OfferSuggestionTypes.Targeted.Contains(r.Type)) ? list.SelectMany(r => r.ClientIds).Distinct().OrderBy(id => id).ToList() : null;
            return new MergedSuggestion(g.Key, list.Max(r => r.Severity), list, audience);
        }).OrderByDescending(m => m.Severity).ThenByDescending(m => m.Reasons.Count).ThenBy(m => m.ProductId).ToList();

    private static int TypeOrder(string type)
    {
        for (var i = 0; i < OfferSuggestionTypes.All.Count; i++) if (OfferSuggestionTypes.All[i] == type) return i;
        return int.MaxValue;
    }

    /// <summary>Los de más peso de cada tipo hasta el tope; los tipos que se cortaron salen en Truncated.</summary>
    public static (IReadOnlyList<SuggestionReason> Kept, IReadOnlyList<string> Truncated) Cap(IEnumerable<SuggestionReason> reasons, int maxPerType)
    {
        var kept = new List<SuggestionReason>();
        var truncated = new List<string>();
        foreach (var g in reasons.GroupBy(r => r.Type).OrderBy(g => TypeOrder(g.Key)))
        {
            var ordered = g.OrderByDescending(r => r.Severity).ThenByDescending(r => r.Weight).ThenBy(r => r.ProductId).ToList();
            if (ordered.Count > maxPerType) truncated.Add(g.Key);
            kept.AddRange(ordered.Take(maxPerType));
        }
        return (kept, truncated);
    }

    // ================================================================ cálculo

    /// <summary>El resultado: los motivos (sin fusionar), las ofertas pasadas que no movieron nada y los números de cada producto.</summary>
    public sealed record Computed(IReadOnlyList<SuggestionReason> Reasons, IReadOnlyList<SuggestionFlop> Flops, IReadOnlyDictionary<int, SuggestionProductStats> Stats);

    private sealed class ProductSales
    {
        public decimal Units30, Units90, UnitsPrev90, UnitsSeason, UnitsYear;
        public DateOnly? LastSale, FirstSale;
        public readonly HashSet<int> Buyers = new();
        public decimal Stock;
        public DateOnly? NearestExpiry;
        public decimal ExpiringQty;
    }

    /// <summary>Todos los criterios de una pasada.</summary>
    public static Computed Compute(SuggestionInput input)
    {
        var (today, s) = (input.Today, input.Settings);
        var from = WindowStart(today);
        var products = input.Products.GroupBy(p => p.ProductId).ToDictionary(g => g.Key, g => g.First());
        var sales = input.Sales.Where(x => x.Day >= from && x.Day <= today).ToList();
        DateOnly? dataSince = sales.Count == 0 ? null : sales.Min(x => x.Day);
        var seasonTo = from.AddDays(s.SeasonWeeks * 7 - 1);
        var (d30, d90, d120) = (today.AddDays(-29), today.AddDays(-89), today.AddDays(-119));

        // ---- por producto
        var by = products.Keys.ToDictionary(id => id, _ => new ProductSales());
        foreach (var x in sales)
        {
            if (!by.TryGetValue(x.ProductId, out var p)) continue;
            if (x.Day >= d30) p.Units30 += x.Quantity;
            else if (x.Day >= d120) p.UnitsPrev90 += x.Quantity;   // los 3 meses anteriores a los últimos 30 días
            if (x.Day >= d90) p.Units90 += x.Quantity;
            if (x.Day <= seasonTo) p.UnitsSeason += x.Quantity;
            p.UnitsYear += x.Quantity;
            if (x.Quantity <= 0m) continue;   // una nota de crédito no es una compra
            if (p.LastSale is null || x.Day > p.LastSale) p.LastSale = x.Day;
            if (p.FirstSale is null || x.Day < p.FirstSale) p.FirstSale = x.Day;
            if (x.ClientId is int c) p.Buyers.Add(c);
        }
        var expiryLimit = today.AddDays(s.ExpiringDays);
        foreach (var l in input.Stock)
        {
            if (l.Quantity <= 0m || (l.Expiry is DateOnly gone && gone < today) || !by.TryGetValue(l.ProductId, out var p)) continue;   // lo vencido no se vende
            p.Stock += l.Quantity;
            if (l.Expiry is not DateOnly e) continue;
            if (p.NearestExpiry is null || e < p.NearestExpiry) p.NearestExpiry = e;
            if (e <= expiryLimit) p.ExpiringQty += l.Quantity;
        }

        var reasons = new List<SuggestionReason>();
        foreach (var (id, p) in by)
        {
            var product = products[id];
            // desde cuándo existe el producto: la fecha MÁS VIEJA entre el alta y su primera venta (un producto migrado se vendía antes de crearse aquí) — Luis, 2026-12-23
            var knownSince = product.CreatedOn is DateOnly created ? (p.FirstSale is DateOnly sold && sold < created ? sold : created) : (DateOnly?)null;
            var ageDays = knownSince is DateOnly known ? today.DayNumber - known.DayNumber : (int?)null;
            var settled = ageDays is null || ageDays >= MinProductAgeDays;
            var dataDays = dataSince is DateOnly since ? today.DayNumber - since.DayNumber + 1 : 0;
            // venta mensual de los últimos 3 meses; con menos historia (compañía o producto recientes), sobre los días que hay (mínimo 30)
            var spanDays = Math.Clamp(Math.Min(dataDays, ageDays is int a ? a + 1 : int.MaxValue), 30, 90);
            var monthly = Math.Max(0m, p.Units90) * 30m / spanDays;

            if (p.ExpiringQty > 0m && p.NearestExpiry is DateOnly exp)
            {
                var left = exp.DayNumber - today.DayNumber;
                reasons.Add(new SuggestionReason(OfferSuggestionTypes.Expiring, id, left * 3 <= s.ExpiringDays ? 3 : left * 3 <= s.ExpiringDays * 2 ? 2 : 1, p.ExpiringQty)
                    { Quantity = p.ExpiringQty, Date = exp, Days = left });
            }
            if (p.Stock > 0m && dataDays > s.NoMovementDays && (ageDays is null || ageDays >= s.NoMovementDays))
            {
                var idle = p.LastSale is DateOnly last ? today.DayNumber - last.DayNumber : (int?)null;
                if (idle is null || idle >= s.NoMovementDays)
                {
                    var days = idle ?? ageDays ?? 365;
                    reasons.Add(new SuggestionReason(OfferSuggestionTypes.NoMovement, id, Step(days, s.NoMovementDays * 2, s.NoMovementDays * 3), p.Stock * (product.Cost ?? 1m))
                        { Quantity = p.Stock, Date = p.LastSale, Days = idle });
                }
            }
            if (p.Stock > 0m && monthly > 0m && settled && dataDays >= 30)
            {
                var months = p.Stock / monthly;
                if (months > s.OverstockMonths)
                    reasons.Add(new SuggestionReason(OfferSuggestionTypes.Overstock, id, Step(months, s.OverstockMonths * 2, s.OverstockMonths * 3), p.Stock * (product.Cost ?? 1m))
                        { Quantity = p.Stock, Units = Math.Round(monthly, 1), Months = Math.Round(months, 1) });
            }
            var before = Math.Round(p.UnitsPrev90 / 3m, 1);
            if (p.Stock > 0m && before >= s.MinVolumeUnits && dataDays >= 120)
            {
                var now = Math.Max(0m, p.Units30);
                var drop = (before - now) / before * 100m;
                if (drop > s.SalesDropPercent)
                {
                    var third = (100m - s.SalesDropPercent) / 3m;
                    reasons.Add(new SuggestionReason(OfferSuggestionTypes.SalesDrop, id, Step(drop, s.SalesDropPercent + third, s.SalesDropPercent + third * 2m), before - now)
                        { Units = now, PreviousUnits = before, Percent = Math.Round(drop, 0) });
                }
            }
            if (p.Stock > 0m && settled && dataDays >= 30 && MarginPercent(product.Price, product.Cost) is decimal margin && margin > s.HighMarginPercent && monthly <= s.SlowMonthlyUnits)
                reasons.Add(new SuggestionReason(OfferSuggestionTypes.HighMarginSlow, id, Step(margin, s.HighMarginPercent * 2, s.HighMarginPercent * 3), margin)
                    { Percent = margin, Units = Math.Round(monthly, 1) });
            // nuevo: existe (alta o primera venta, la más vieja) desde hace N días o menos; la compañía tiene que venir vendiendo de antes (si no, todo sería «nuevo»)
            if (p.Stock > 0m && ageDays is int age && age >= MinProductAgeDays && age <= s.NewProductDays && dataDays > s.NewProductDays
                && p.Buyers.Count <= s.NewProductMaxClients)
                reasons.Add(new SuggestionReason(OfferSuggestionTypes.NewNoTraction, id, p.Buyers.Count == 0 ? 2 : 1, p.Stock * (product.Price ?? 1m))
                    { Date = knownSince, Days = age, Clients = p.Buyers.Count });
            // temporada: el mismo pedazo del calendario, el año pasado, contra lo normal del resto del año
            if (p.UnitsSeason >= s.MinVolumeUnits && dataSince is DateOnly ds && ds <= from.AddDays(7))
            {
                var seasonDays = s.SeasonWeeks * 7;
                var rest = Math.Max(0m, p.UnitsYear - p.UnitsSeason) / Math.Max(1, today.DayNumber - seasonTo.DayNumber) * seasonDays;
                var lift = rest > 0m ? (p.UnitsSeason - rest) / rest * 100m : (decimal?)null;
                if (lift is null || lift >= s.SeasonLiftPercent)
                    reasons.Add(new SuggestionReason(OfferSuggestionTypes.Seasonal, id, 1, p.UnitsSeason - rest)
                        { Date = from, DateTo = seasonTo, Units = p.UnitsSeason, PreviousUnits = Math.Round(rest, 1), Percent = lift is decimal lf ? Math.Round(lf, 0) : null });
            }
        }

        AddClientReasons(reasons, input, by, sales, today);
        AddPairs(reasons, by, sales, s);
        var flops = AddPastOffers(reasons, input, by, sales, from, dataSince);

        var stats = by.ToDictionary(x => x.Key, x => new SuggestionProductStats(x.Value.Stock, x.Value.NearestExpiry, x.Value.Units30, x.Value.Units90, x.Value.LastSale));
        return new Computed(reasons, flops, stats);
    }

    /// <summary>Escalón: 1, 2 desde <paramref name="second"/> y 3 desde <paramref name="third"/>.</summary>
    private static int Step(decimal value, decimal second, decimal third) => value >= third ? 3 : value >= second ? 2 : 1;

    /// <summary>LAPSED_BUYERS, INACTIVE_CLIENTS y LOW_PENETRATION: los tres miran a cada cliente activo.</summary>
    private static void AddClientReasons(List<SuggestionReason> reasons, SuggestionInput input, Dictionary<int, ProductSales> by, List<SuggestionSale> sales, DateOnly today)
    {
        var s = input.Settings;
        var clients = input.Clients.GroupBy(c => c.ClientId).ToDictionary(g => g.Key, g => g.First());
        // las compras de cada cliente activo (también las de productos que no se sugieren: dicen si el cliente sigue activo)
        var buys = sales.Where(x => x.Quantity > 0m && x.ClientId is int c && clients.ContainsKey(c)).GroupBy(x => x.ClientId!.Value).ToList();
        var active = new HashSet<int>();
        var lapsed = new Dictionary<int, List<(int Client, decimal Every, decimal Ratio)>>();
        var inactive = new Dictionary<int, List<(int Client, int Days, decimal Amount)>>();
        foreach (var g in buys)
        {
            var since = today.DayNumber - g.Max(x => x.Day).DayNumber;
            if (since < s.InactiveClientDays)
            {
                active.Add(g.Key);
                foreach (var pg in g.GroupBy(x => x.ProductId))
                {
                    if (!by.TryGetValue(pg.Key, out var p) || p.Stock <= 0m) continue;
                    var days = pg.Select(x => x.Day.DayNumber).Distinct().OrderBy(d => d).ToList();
                    if (days.Count < MinPurchaseDays) continue;
                    var every = (decimal)(days[^1] - days[0]) / (days.Count - 1);
                    var waited = today.DayNumber - days[^1];
                    if (waited < MinLapsedDays || waited * 100m <= every * s.LapsedPercent) continue;
                    if (!lapsed.TryGetValue(pg.Key, out var list)) lapsed[pg.Key] = list = new();
                    list.Add((g.Key, every, waited / every));
                }
            }
            else if (g.Select(x => x.Day).Distinct().Count() >= 2)   // «antes compraba»: más de una compra
            {
                foreach (var top in g.GroupBy(x => x.ProductId).Where(x => by.TryGetValue(x.Key, out var p) && p.Stock > 0m)
                             .Select(x => (Id: x.Key, Amount: x.Sum(l => l.Amount), Units: x.Sum(l => l.Quantity)))
                             .OrderByDescending(x => x.Amount).ThenByDescending(x => x.Units).ThenBy(x => x.Id).Take(TopProductsPerInactiveClient))
                {
                    if (!inactive.TryGetValue(top.Id, out var list)) inactive[top.Id] = list = new();
                    list.Add((g.Key, since, top.Amount));
                }
            }
        }
        foreach (var (id, list) in lapsed)
        {
            var ratio = list.Average(x => x.Ratio);
            var threshold = s.LapsedPercent / 100m;
            reasons.Add(new SuggestionReason(OfferSuggestionTypes.LapsedBuyers, id, Step(ratio, threshold * 2m, threshold * 3m), list.Count)
                { Clients = list.Count, Days = (int)Math.Round(list.Average(x => x.Every), MidpointRounding.AwayFromZero), ClientIds = list.Select(x => x.Client).OrderBy(c => c).ToList() });
        }
        foreach (var (id, list) in inactive)
        {
            var days = (int)Math.Round(list.Average(x => (decimal)x.Days), MidpointRounding.AwayFromZero);
            reasons.Add(new SuggestionReason(OfferSuggestionTypes.InactiveClients, id, Step(days, s.InactiveClientDays * 2, s.InactiveClientDays * 3), list.Sum(x => x.Amount))
                { Clients = list.Count, Days = days, ClientIds = list.Select(x => x.Client).OrderBy(c => c).ToList() });
        }

        // baja penetración: solo clientes que siguen comprando, agrupados por cadena y por ruta; por producto queda el grupo con más clientes por ganar
        var groups = clients.Values.Where(c => active.Contains(c.ClientId))
            .SelectMany(c => new[] { (Kind: SuggestionGroups.Chain, Id: c.ChainId, c.ClientId), (Kind: SuggestionGroups.Route, Id: c.RouteId, c.ClientId) })
            .Where(x => x.Id is not null).GroupBy(x => (x.Kind, Id: x.Id!.Value))
            .Select(g => (g.Key, Members: g.Select(x => x.ClientId).ToList())).Where(g => g.Members.Count >= MinGroupClients).ToList();
        foreach (var (id, p) in by)
        {
            if (p.Stock <= 0m || p.Buyers.Count == 0) continue;
            SuggestionReason? best = null;
            foreach (var (key, members) in groups)
            {
                var missing = members.Where(c => !p.Buyers.Contains(c)).OrderBy(c => c).ToList();
                var buyers = members.Count - missing.Count;
                var percent = buyers * 100m / members.Count;
                if (missing.Count == 0 || percent < s.PenetrationPercent || (best is not null && missing.Count <= best.Clients)) continue;
                best = new SuggestionReason(OfferSuggestionTypes.LowPenetration, id, 1, missing.Count * percent)
                    { GroupKind = key.Kind, GroupId = key.Id, Orders = buyers, TotalOrders = members.Count, Percent = Math.Round(percent, 0), Clients = missing.Count, ClientIds = missing };
            }
            if (best is not null) reasons.Add(best);
        }
    }

    /// <summary>BOUGHT_TOGETHER: pares en el mismo pedido con soporte y confianza; cada producto del par lleva su motivo con su mejor pareja (la de más confianza).</summary>
    private static void AddPairs(List<SuggestionReason> reasons, Dictionary<int, ProductSales> by, List<SuggestionSale> sales, OfferSuggestionSetting s)
    {
        var documents = sales.Where(x => x.Quantity > 0m && by.TryGetValue(x.ProductId, out var p) && p.Stock > 0m).GroupBy(x => x.Document)
            .Select(g => g.Select(x => x.ProductId).Distinct().ToList()).ToList();
        var orders = new Dictionary<int, int>();
        foreach (var id in documents.SelectMany(d => d)) orders[id] = orders.GetValueOrDefault(id) + 1;
        var together = new Dictionary<(int A, int B), int>();
        foreach (var d in documents)
        {
            if (d.Count > MaxProductsPerDocument) continue;
            var items = d.Where(id => orders[id] >= s.PairMinOrders).OrderBy(id => id).ToList();   // sin soporte propio no hay soporte del par
            for (var i = 0; i < items.Count; i++)
                for (var j = i + 1; j < items.Count; j++)
                    together[(items[i], items[j])] = together.GetValueOrDefault((items[i], items[j])) + 1;
        }
        var best = new Dictionary<int, (int Partner, int Orders)>();
        void Offer(int id, int partner, int count)
        {
            if (!best.TryGetValue(id, out var b) || count > b.Orders || (count == b.Orders && partner < b.Partner)) best[id] = (partner, count);
        }
        foreach (var ((a, b), count) in together)
        {
            // la confianza se mide en el sentido más fuerte: basta con que quien compra uno de los dos suela llevarse el otro
            if (count < s.PairMinOrders || count * 100m < Math.Min(orders[a], orders[b]) * (decimal)s.PairConfidencePercent) continue;
            if ((decimal)count * documents.Count < MinPairLift * orders[a] * orders[b]) continue;
            Offer(a, b, count);
            Offer(b, a, count);
        }
        foreach (var (id, b) in best)
            reasons.Add(new SuggestionReason(OfferSuggestionTypes.BoughtTogether, id, 1, b.Orders)
                { PartnerProductId = b.Partner, Orders = b.Orders, TotalOrders = orders[id], Percent = Math.Round(b.Orders * 100m / orders[id], 0) });
    }

    /// <summary>
    /// REPEAT_OFFER: lo vendido durante la vigencia contra el período igual anterior. Las que no subieron nada (en conjunto) salen como dato y no se sugieren.
    /// </summary>
    private static List<SuggestionFlop> AddPastOffers(List<SuggestionReason> reasons, SuggestionInput input, Dictionary<int, ProductSales> by, List<SuggestionSale> sales, DateOnly from,
        DateOnly? dataSince)
    {
        var flops = new List<SuggestionFlop>();
        if (dataSince is not DateOnly known || input.PastOffers.Count == 0) return flops;
        var s = input.Settings;
        var wanted = input.PastOffers.SelectMany(o => o.ProductIds).ToHashSet();
        var perProduct = sales.Where(x => wanted.Contains(x.ProductId)).GroupBy(x => x.ProductId).ToDictionary(g => g.Key, g => g.ToList());
        var best = new Dictionary<int, SuggestionReason>();
        foreach (var o in input.PastOffers)
        {
            var length = o.To.DayNumber - o.From.DayNumber + 1;
            var before = o.From.AddDays(-length);
            if (o.To >= input.Today || length < 1 || length > MaxPastOfferDays || before < from || before < known) continue;   // sin período anterior completo no hay comparación
            var rows = o.ProductIds.Distinct().Select(id =>
            {
                var lines = perProduct.GetValueOrDefault(id);
                return (Id: id, During: lines?.Where(x => x.Day >= o.From && x.Day <= o.To).Sum(x => x.Quantity) ?? 0m,
                    Before: lines?.Where(x => x.Day >= before && x.Day < o.From).Sum(x => x.Quantity) ?? 0m);
            }).ToList();
            var (during, prior) = (rows.Sum(r => r.During), rows.Sum(r => r.Before));
            if (during <= prior)
            {
                flops.Add(new SuggestionFlop(o.OfferId, during, prior));
                continue;
            }
            foreach (var r in rows)
            {
                if (!by.ContainsKey(r.Id) || r.During < s.MinVolumeUnits) continue;
                var lift = r.Before > 0m ? (r.During - r.Before) / r.Before * 100m : (decimal?)null;
                if (lift is decimal l && l < s.RepeatLiftPercent) continue;
                var reason = new SuggestionReason(OfferSuggestionTypes.RepeatOffer, r.Id, 1, r.During - r.Before)
                    { OfferId = o.OfferId, Date = o.From, DateTo = o.To, Units = r.During, PreviousUnits = Math.Max(0m, r.Before), Percent = lift is decimal lf ? Math.Round(lf, 0) : null };
                if (!best.TryGetValue(r.Id, out var b) || reason.Weight > b.Weight) best[r.Id] = reason;
            }
        }
        reasons.AddRange(best.Values);
        return flops;
    }
}
