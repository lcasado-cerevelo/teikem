using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-15 (requerimiento 1) — reglas PURAS del informe diario de visitas (sin base de datos; se prueban en SalesVisitReportRulesTests): normalizar y validar el
/// formulario de una visita, qué le falta (pendiente), qué estatus permite qué, someter y reabrir, el período de la lista, el texto del inventario («M4, T25»), el
/// resumen del día y el texto narrativo (sin IA) en español o inglés. Los mensajes de error son la llave del traductor (Localization/en/informe-diario-de-visitas.json).
/// </summary>
public static class SalesVisitReportRules
{
    // ---------------------------------------------------------------- límites
    public const int ContactNameMax = 100;
    public const int NoteMax = 1000;
    public const int OtherBrandMax = 60;
    public const int MaxCompetitors = 40;
    public const int MaxInventoryRows = 30;
    public const int MaxQuantity = 99999;
    public const decimal MaxCollection = 1_000_000m;
    public const int RouteNoteMax = 300;
    public const int ConclusionMax = 1000;
    public const int ReopenReasonMax = 500;
    public const int MaxListDays = 93;
    public const int DefaultListDays = 7;
    public const int FollowUpMaxDays = 366;
    public const int CategoryCodeMax = 6;
    public const int CategoryLabelMax = 60;
    public const int BrandNameMax = 60;

    // ---------------------------------------------------------------- qué le falta a una visita
    /// <summary>La visita no tiene formulario guardado (llegó con GPS, sin rastreo o con un pedido, y nadie lo llenó).</summary>
    public const string MissingForm = "FORM";
    /// <summary>No marcó ninguna acción («¿Qué se hizo?»).</summary>
    public const string MissingActions = "ACTIONS";
    /// <summary>No dijo con quién habló.</summary>
    public const string MissingContactRole = "CONTACT_ROLE";
    /// <summary>Sin orden y sin la razón.</summary>
    public const string MissingNoOrderReason = "NO_ORDER_REASON";
    public static readonly string[] MissingCodes = { MissingForm, MissingActions, MissingContactRole, MissingNoOrderReason };

    // ---------------------------------------------------------------- mensajes (español exacto = llave del traductor)
    public const string ActionInvalidMessage = "La acción de la visita no es válida: use ORDER, OFFER, FOLLOWUP, COLLECTION, INFO_SENT, PHONE_CLOSE o PROPOSAL_SENT.";
    public const string ContactRoleInvalidMessage = "Con quién habló no es válido: use BUYER, PHARMACY_COUNTER, FLOOR, OWNER, MANAGER o NOBODY.";
    public const string ReasonInvalidMessage = "La razón de no orden no es válida: use HAS_STOCK, NO_SPACE, OTHER_SUPPLIER, INVENTORY_CLOSE, NO_AUTHORIZED, EVALUATING o COME_BACK.";
    public const string ReasonWithOrderMessage = "La razón de no orden solo va cuando no hubo orden.";
    public const string PlaceInvalidMessage = "El lugar de la competencia no es válido: use PHARMACY_COUNTER o FLOOR.";
    public const string CompetitorBrandRequiredMessage = "Indica la marca de la competencia: de la lista o escrita en «Otra».";
    public const string OtherBrandTooLongMessage = "El nombre de la otra marca admite como máximo 60 caracteres.";
    public const string TooManyCompetitorsMessage = "A lo sumo 40 marcas de la competencia por visita.";
    public const string CompetitorBrandUnknownMessage = "La marca de la competencia no existe o está inactiva.";
    public const string InventoryCategoryUnknownMessage = "La categoría del inventario no existe o está inactiva.";
    public const string InventoryQuantityMessage = "La cantidad del inventario debe ser un número entero entre 0 y 99999.";
    public const string InventoryDuplicateMessage = "Cada categoría del inventario va una sola vez.";
    public const string TooManyInventoryMessage = "A lo sumo 30 filas de inventario por visita.";
    public const string CollectionWithoutActionMessage = "El monto cobrado solo va si marcaste «Recogí cheque/cobro».";
    public const string CollectionInvalidMessage = "El monto cobrado debe ser mayor o igual a 0 y menor de 1,000,000.";
    public const string FollowUpBeforeVisitMessage = "La fecha de seguimiento no puede ser anterior al día de la visita.";
    public const string FollowUpTooFarMessage = "La fecha de seguimiento puede ser a lo sumo un año después de la visita.";
    public const string ContactNameTooLongMessage = "El nombre de la persona admite como máximo 100 caracteres.";
    public const string NoteTooLongMessage = "La nota admite como máximo 1000 caracteres.";
    public const string RouteNoteTooLongMessage = "La ruta admite como máximo 300 caracteres.";
    public const string ConclusionTooLongMessage = "Las acciones para mañana admiten como máximo 1000 caracteres.";
    public const string SubmittedReadOnlyMessage = "El informe de este día ya se sometió: pide al supervisor que lo reabra para cambiarlo.";
    public const string NothingToSubmitMessage = "Este día no tiene visitas ni pedidos: no hay nada que someter.";
    public const string FutureDayMessage = "No se puede someter un día que todavía no llega.";
    public const string AlreadySubmittedMessage = "El informe de este día ya está sometido.";
    public const string ReopenNotSubmittedMessage = "Solo se reabre un informe sometido.";
    public const string ReopenReasonRequiredMessage = "Escribe el motivo para reabrir el informe.";
    public const string ReopenReasonTooLongMessage = "El motivo admite como máximo 500 caracteres.";
    public const string DeleteWithOrdersMessage = "La visita tiene pedidos ligados: no se puede eliminar.";
    public const string ListRangeMessage = "El período no es válido: «Desde» debe ser anterior o igual a «Hasta» y abarcar a lo sumo 93 días.";
    public const string StatusFilterInvalidMessage = "El estado no es válido: use DRAFT o SUBMITTED.";
    public const string CategoryCodeInvalidMessage = "El código corto de la categoría admite de 1 a 6 letras o números.";
    public const string CategoryLabelRequiredMessage = "Escribe el nombre de la categoría.";
    public const string CategoryLabelTooLongMessage = "El nombre de la categoría admite como máximo 60 caracteres.";
    public const string CategoryCodeTakenMessage = "Ya hay una categoría con ese código corto.";
    public const string BrandNameRequiredMessage = "Escribe el nombre de la marca.";
    public const string BrandNameTooLongMessage = "El nombre de la marca admite como máximo 60 caracteres.";
    public const string BrandNameTakenMessage = "Ya hay una marca con ese nombre.";
    public const string SortOrderInvalidMessage = "El orden debe estar entre 0 y 9999.";
    /// <summary>400 al someter con visitas pendientes: {0} = cuántas, {1} = los clientes (separados por coma). Va también la lista de visitas en errors.visits.</summary>
    public const string PendingVisitsTemplate = "Quedan visitas por completar ({0}): {1}.";

    // ---------------------------------------------------------------- normalizar
    private static string? Code(string? raw) => string.IsNullOrWhiteSpace(raw) ? null : raw.Trim().ToUpperInvariant();

    /// <summary>Las acciones sin repetir y en el orden del catálogo; error si alguna no existe.</summary>
    public static (IReadOnlyList<string> Codes, string? Error) NormalizeActions(IEnumerable<string?>? raw)
    {
        var set = new HashSet<string>(StringComparer.Ordinal);
        foreach (var r in raw ?? Array.Empty<string?>())
        {
            var c = Code(r);
            if (c is null) continue;
            if (Array.IndexOf(SalesVisitActions.All, c) < 0) return (Array.Empty<string>(), ActionInvalidMessage);
            set.Add(c);
        }
        return (SalesVisitActions.All.Where(set.Contains).ToList(), null);
    }

    /// <summary>Un código de un catálogo cerrado: null/vacío = sin valor; inválido = el error dado.</summary>
    public static (string? Code, string? Error) NormalizeOne(string? raw, string[] allowed, string invalidMessage)
    {
        var c = Code(raw);
        if (c is null) return (null, null);
        return Array.IndexOf(allowed, c) >= 0 ? (c, null) : (null, invalidMessage);
    }

    /// <summary>Texto libre opcional: recortado; vacío = null; más largo que <paramref name="max"/> = el error.</summary>
    public static (string? Text, string? Error) Text(string? raw, int max, string tooLong)
    {
        var t = string.IsNullOrWhiteSpace(raw) ? null : raw.Trim();
        return t is { Length: var n } && n > max ? (null, tooLong) : (t, null);
    }

    // ---------------------------------------------------------------- validar el formulario
    /// <summary>Un renglón del inventario ya resuelto (id de categoría de la compañía) para validar.</summary>
    public sealed record InventoryInput(Guid CategoryId, int Quantity);

    /// <summary>Una marca de la competencia como la manda la app (lugar, marca del catálogo u otra escrita).</summary>
    public sealed record CompetitorInput(string? Place, Guid? BrandId, string? OtherName);

    /// <summary>La marca ya normalizada: lugar válido y marca del catálogo O nombre de la otra (recortado).</summary>
    public sealed record CompetitorValue(string Place, Guid? BrandId, string? OtherName);

    /// <summary>
    /// Valida lo que no depende de la base: cantidades, filas repetidas, monto cobrado solo con COLLECTION, fecha de seguimiento entre el día de la visita y un
    /// año después, razón de no orden solo sin orden (<paramref name="hasOrder"/> o la acción ORDER). Devuelve el primer error (campo, mensaje) o null.
    /// </summary>
    public static (string Field, string Message)? Validate(IReadOnlyCollection<string> actions, string? reason, DateOnly visitDay, DateOnly? followUp,
        decimal? collection, IReadOnlyList<InventoryInput> inventory, int competitorCount, bool hasOrder)
    {
        if (reason is not null && (hasOrder || actions.Contains(SalesVisitActions.Order))) return ("noOrderReason", ReasonWithOrderMessage);
        if (collection is decimal amount)
        {
            if (!actions.Contains(SalesVisitActions.Collection)) return ("collectionAmount", CollectionWithoutActionMessage);
            if (amount < 0m || amount >= MaxCollection) return ("collectionAmount", CollectionInvalidMessage);
        }
        if (followUp is DateOnly fu)
        {
            if (fu < visitDay) return ("followUpDate", FollowUpBeforeVisitMessage);
            if (fu > visitDay.AddDays(FollowUpMaxDays)) return ("followUpDate", FollowUpTooFarMessage);
        }
        if (inventory.Count > MaxInventoryRows) return ("inventory", TooManyInventoryMessage);
        if (inventory.Any(i => i.Quantity < 0 || i.Quantity > MaxQuantity)) return ("inventory", InventoryQuantityMessage);
        if (inventory.Select(i => i.CategoryId).Distinct().Count() != inventory.Count) return ("inventory", InventoryDuplicateMessage);
        if (competitorCount > MaxCompetitors) return ("competitors", TooManyCompetitorsMessage);
        return null;
    }

    /// <summary>Normaliza las marcas de la competencia (lugar válido; marca o «otra»); quita las repetidas (mismo lugar y marca u otro nombre igual sin mayúsculas).</summary>
    public static (IReadOnlyList<CompetitorValue> Values, string? Error) NormalizeCompetitors(IEnumerable<CompetitorInput>? raw)
    {
        var list = new List<CompetitorValue>();
        foreach (var r in raw ?? Array.Empty<CompetitorInput>())
        {
            var (place, placeError) = NormalizeOne(r.Place, SalesVisitCompetitorPlaces.All, PlaceInvalidMessage);
            if (placeError is not null || place is null) return (Array.Empty<CompetitorValue>(), PlaceInvalidMessage);
            var other = string.IsNullOrWhiteSpace(r.OtherName) ? null : r.OtherName.Trim();
            if (r.BrandId is null && other is null) return (Array.Empty<CompetitorValue>(), CompetitorBrandRequiredMessage);
            if (other is { Length: > OtherBrandMax }) return (Array.Empty<CompetitorValue>(), OtherBrandTooLongMessage);
            var value = r.BrandId is Guid b ? new CompetitorValue(place, b, null) : new CompetitorValue(place, null, other);
            if (list.Any(x => x.Place == value.Place && x.BrandId == value.BrandId
                              && string.Equals(x.OtherName, value.OtherName, StringComparison.OrdinalIgnoreCase))) continue;
            list.Add(value);
        }
        return (list, null);
    }

    // ---------------------------------------------------------------- pendiente
    /// <summary>
    /// Qué le falta a una visita para darla por completa: sin formulario = FORM; con formulario, alguna acción, con quién habló y, si no hubo orden (ni pedido
    /// ligado ni la acción ORDER), la razón. Vacío = completa.
    /// </summary>
    public static IReadOnlyList<string> Missing(bool hasForm, IReadOnlyCollection<string> actions, string? contactRole, string? noOrderReason, bool hasOrder)
    {
        if (!hasForm) return new[] { MissingForm };
        var missing = new List<string>();
        if (actions.Count == 0) missing.Add(MissingActions);
        if (contactRole is null) missing.Add(MissingContactRole);
        if (!hasOrder && !actions.Contains(SalesVisitActions.Order) && noOrderReason is null) missing.Add(MissingNoOrderReason);
        return missing;
    }

    // ---------------------------------------------------------------- estatus
    /// <summary>¿El vendedor puede cambiar el día? Sin informe todavía (null) o en borrador.</summary>
    public static bool CanEdit(string? status) => status is null || status == SalesVisitReportCodes.Draft;

    /// <summary>
    /// ¿Se puede someter? Día que ya llegó, en borrador (o sin informe), con algo que someter (visitas o pedidos) y sin visitas pendientes. Devuelve el error
    /// (código HTTP 400/409 y mensaje) o null. El de pendientes lo arma quien llama con <see cref="PendingVisitsTemplate"/>.
    /// </summary>
    public static (int Status, string Message)? CanSubmit(string? status, DateOnly day, DateOnly today, int visitCount, int orderCount, int pendingCount)
    {
        if (status == SalesVisitReportCodes.Submitted) return (409, AlreadySubmittedMessage);
        if (day > today) return (400, FutureDayMessage);
        if (visitCount == 0 && orderCount == 0) return (400, NothingToSubmitMessage);
        if (pendingCount > 0) return (400, PendingVisitsTemplate);
        return null;
    }

    /// <summary>¿Se puede reabrir? Solo un informe sometido, con motivo (hasta 500). Devuelve (código, mensaje) o null; y el motivo recortado.</summary>
    public static ((int Status, string Message)? Error, string? Reason) CanReopen(string? status, string? reason)
    {
        if (status != SalesVisitReportCodes.Submitted) return ((409, ReopenNotSubmittedMessage), null);
        var r = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim();
        if (r is null) return ((400, ReopenReasonRequiredMessage), null);
        if (r.Length > ReopenReasonMax) return ((400, ReopenReasonTooLongMessage), null);
        return (null, r);
    }

    /// <summary>El período de la lista del supervisor: por omisión los últimos 7 días hasta hoy; «Desde» ≤ «Hasta» y a lo sumo 93 días.</summary>
    public static (DateOnly From, DateOnly To, string? Error) ListRange(DateOnly? from, DateOnly? to, DateOnly today)
    {
        var t = to ?? today;
        var f = from ?? t.AddDays(-(DefaultListDays - 1));
        if (f > t || t.DayNumber - f.DayNumber + 1 > MaxListDays) return (f, t, ListRangeMessage);
        return (f, t, null);
    }

    // ---------------------------------------------------------------- catálogos de la compañía
    /// <summary>Código corto de la categoría: 1 a 6 letras o números, en mayúsculas.</summary>
    public static (string? Code, string? Error) CategoryCode(string? raw)
    {
        var c = Code(raw);
        if (c is null || c.Length > CategoryCodeMax || !c.All(char.IsLetterOrDigit)) return (null, CategoryCodeInvalidMessage);
        return (c, null);
    }

    /// <summary>Las categorías por omisión de una compañía nueva (código, español, inglés, orden): Monitores, Tirillas, Lancetas y Lanzadores.</summary>
    public static readonly IReadOnlyList<(string Code, string Es, string En, int Sort)> DefaultInventoryCategories = new[]
    {
        ("M", "Monitores", "Meters", 10), ("T", "Tirillas", "Test strips", 20), ("L", "Lancetas", "Lancets", 30), ("LD", "Lanzadores", "Lancing devices", 40),
    };

    /// <summary>Las marcas de la competencia por omisión (los informes del cliente).</summary>
    public static readonly IReadOnlyList<string> DefaultCompetitorBrands = new[] { "QC", "Leader", "Cardinal Health", "Good Neighbor", "Lucky", "McPrice", "Qyusi", "U" };

    // ---------------------------------------------------------------- textos del informe
    /// <summary>Un renglón del inventario para el texto: código corto, nombre y cantidad.</summary>
    public sealed record InventoryText(string Code, string Label, int Quantity);

    /// <summary>«M4, T25, LD3» como la plantilla (en el orden dado); vacío sin inventario.</summary>
    public static string ShortInventory(IEnumerable<InventoryText> rows)
        => string.Join(", ", rows.Select(r => r.Code + r.Quantity.ToString(CultureInfo.InvariantCulture)));

    /// <summary>«Monitores 4, Tirillas 25» para el texto narrativo.</summary>
    public static string LongInventory(IEnumerable<InventoryText> rows)
        => string.Join(", ", rows.Select(r => $"{r.Label} {r.Quantity.ToString(CultureInfo.InvariantCulture)}"));

    // ---------------------------------------------------------------- resumen del día
    /// <summary>Una visita para el resumen: si tuvo orden (pedido ligado), su duración, acciones, razón, seguimiento, cobro y pueblo.</summary>
    public sealed record VisitFacts(bool HasOrder, int? DurationMinutes, IReadOnlyCollection<string> Actions, string? NoOrderReason, DateOnly? FollowUpDate,
        decimal? CollectionAmount, string? Town, bool Pending);

    /// <summary>Un pedido del día para el resumen: la clave y etiqueta de su forma/término de pago, el total, si va ligado a una visita, su medio y su pueblo.</summary>
    public sealed record OrderFacts(string PaymentKey, string PaymentLabel, decimal Total, bool LinkedToVisit, string? Medium, string? Town);

    /// <summary>
    /// Cuenta lo que dice el resumen de la plantilla (visitas, órdenes, ventas por término, cobros, cierres telefónicos, propuestas, pueblos, tiempo en clientes,
    /// barreras y oportunidades). Cierres telefónicos = visitas con la acción PHONE_CLOSE + pedidos sin visita recibidos por teléfono.
    /// </summary>
    public static SalesVisitDaySummary Summarize(IReadOnlyList<VisitFacts> visits, IReadOnlyList<OrderFacts> orders, Func<string, string> reasonLabel)
    {
        var durations = visits.Where(v => v.DurationMinutes is not null).Select(v => v.DurationMinutes!.Value).ToList();
        var byTerm = orders.GroupBy(o => o.PaymentKey)
            .Select(g => new SalesVisitPaymentTotal(g.Key, g.First().PaymentLabel, g.Count(), g.Sum(o => o.Total)))
            .OrderByDescending(x => x.Total).ThenBy(x => x.Label, StringComparer.CurrentCultureIgnoreCase).ToList();
        var barriers = visits.Where(v => !v.HasOrder && v.NoOrderReason is not null).GroupBy(v => v.NoOrderReason!)
            .Select(g => new SalesVisitBarrier(g.Key, reasonLabel(g.Key), g.Count()))
            .OrderByDescending(b => b.Count).ThenBy(b => Array.IndexOf(SalesVisitNoOrderReasons.All, b.Code)).ToList();
        var towns = visits.Select(v => v.Town).Concat(orders.Select(o => o.Town)).Where(t => !string.IsNullOrWhiteSpace(t)).Select(t => t!.Trim())
            .Distinct(StringComparer.CurrentCultureIgnoreCase).OrderBy(t => t, StringComparer.CurrentCultureIgnoreCase).ToList();
        var collections = visits.Where(v => v.Actions.Contains(SalesVisitActions.Collection)).ToList();
        var withoutVisit = orders.Where(o => !o.LinkedToVisit).ToList();
        return new SalesVisitDaySummary(
            VisitCount: visits.Count,
            VisitsWithOrder: visits.Count(v => v.HasOrder),
            VisitsWithoutOrder: visits.Count(v => !v.HasOrder),
            OrderCount: orders.Count,
            OrderTotal: orders.Sum(o => o.Total),
            OrdersWithoutVisit: withoutVisit.Count,
            OrdersWithoutVisitTotal: withoutVisit.Sum(o => o.Total),
            SalesByPayment: byTerm,
            Collections: collections.Count,
            CollectionAmount: collections.Sum(v => v.CollectionAmount ?? 0m),
            PhoneCloses: visits.Count(v => v.Actions.Contains(SalesVisitActions.PhoneClose)) + withoutVisit.Count(o => o.Medium == SalesOrderMediums.Phone),
            ProposalsSent: visits.Count(v => v.Actions.Contains(SalesVisitActions.ProposalSent)),
            OffersPresented: visits.Count(v => v.Actions.Contains(SalesVisitActions.Offer)),
            InfoSent: visits.Count(v => v.Actions.Contains(SalesVisitActions.InfoSent)),
            FollowUps: visits.Count(v => v.Actions.Contains(SalesVisitActions.FollowUp) || v.FollowUpDate is not null),
            Towns: towns,
            VisitMinutes: durations.Sum(),
            AvgVisitMinutes: durations.Count == 0 ? null : (int)Math.Round(durations.Average(), MidpointRounding.AwayFromZero),
            Barriers: barriers,
            PendingVisits: visits.Count(v => v.Pending));
    }

    // ---------------------------------------------------------------- texto narrativo (plantilla, sin IA)
    /// <summary>Una visita para el texto: todo ya en el idioma del texto (etiquetas resueltas, montos y fechas con el formato de la compañía).</summary>
    public sealed record NarrativeVisit(string Client, string? Town, string? ContactName, string? ContactRole, IReadOnlyList<string> Actions, string? Products,
        string? OrderTotal, string? Payment, string? Inventory, IReadOnlyList<string> CompetitorsCounter, IReadOnlyList<string> CompetitorsFloor, string? NoOrderReason,
        string? FollowUp, string? Collection, string? Note, bool NobodyAvailable = false);

    /// <summary>Un pedido sin visita (teléfono, mensaje…) para el texto.</summary>
    public sealed record NarrativeOrder(string Client, string? Town, string? Medium, string? Products, string Total, string? Payment);

    /// <summary>Lo que lleva el texto: quién, cuándo, el resumen ya formateado y las visitas y pedidos sin visita.</summary>
    public sealed record NarrativeInput(string Seller, string DateText, string? Route, IReadOnlyList<string> Towns, int VisitCount, int SalesCount, string SalesTotal,
        IReadOnlyList<(string Label, string Total)> ByPayment, int Collections, string? CollectionAmount, int PhoneCloses, int Proposals,
        IReadOnlyList<(string Label, int Count)> Barriers, IReadOnlyList<(string Client, string Date)> FollowUps, IReadOnlyList<NarrativeVisit> Visits,
        IReadOnlyList<NarrativeOrder> OrdersWithoutVisit, string OrdersWithoutVisitTotal, string GrandTotal, string? Conclusion, string? Minutes);

    private static string List(IReadOnlyList<string> items, bool en)
    {
        if (items.Count == 0) return string.Empty;
        if (items.Count == 1) return items[0];
        return string.Join(", ", items.Take(items.Count - 1)) + (en ? " and " : " y ") + items[^1];
    }

    /// <summary>
    /// El texto del día por párrafos, como los informes de Marilyn y de Santa Vélez: el resumen (visitas, pueblos, ventas y su desglose por término, cobros,
    /// cierres telefónicos y propuestas), un párrafo por visita, los pedidos sin visita, las barreras, las oportunidades de seguimiento y la conclusión.
    /// </summary>
    public static IReadOnlyList<string> Narrative(NarrativeInput n, string lang)
    {
        var en = string.Equals(lang, "en", StringComparison.OrdinalIgnoreCase);
        var p = new List<string>();
        var where = n.Towns.Count == 0 ? string.Empty : (en ? " in " : " en ") + List(n.Towns, en);
        var first = en
            ? $"On {n.DateText} I visited {n.VisitCount} {(n.VisitCount == 1 ? "client" : "clients")}{where}."
            : $"El {n.DateText} visité {n.VisitCount} {(n.VisitCount == 1 ? "cliente" : "clientes")}{where}.";
        if (n.SalesCount > 0)
        {
            var parts = n.ByPayment.Count == 0 ? string.Empty : " (" + string.Join(", ", n.ByPayment.Select(b => $"{b.Label} {b.Total}")) + ")";
            first += en ? $" I closed {n.SalesCount} {(n.SalesCount == 1 ? "sale" : "sales")} for a total of {n.SalesTotal}{parts}."
                : $" Concreté {n.SalesCount} {(n.SalesCount == 1 ? "venta" : "ventas")} por un total de {n.SalesTotal}{parts}.";
        }
        else first += en ? " There were no sales." : " No hubo ventas.";
        if (n.Collections > 0)
            first += en ? $" I collected {n.Collections} {(n.Collections == 1 ? "payment" : "payments")}{(n.CollectionAmount is null ? string.Empty : $" for {n.CollectionAmount}")}."
                : $" Recogí {n.Collections} {(n.Collections == 1 ? "cobro" : "cobros")}{(n.CollectionAmount is null ? string.Empty : $" por {n.CollectionAmount}")}.";
        if (n.PhoneCloses > 0) first += en ? $" Phone closes: {n.PhoneCloses}." : $" Cierres telefónicos: {n.PhoneCloses}.";
        if (n.Proposals > 0) first += en ? $" Proposals sent: {n.Proposals}." : $" Propuestas enviadas: {n.Proposals}.";
        if (!string.IsNullOrWhiteSpace(n.Minutes)) first += en ? $" Time at clients: {n.Minutes}." : $" Tiempo en clientes: {n.Minutes}.";
        p.Add(first);

        foreach (var v in n.Visits)
        {
            var head = string.IsNullOrWhiteSpace(v.Town) ? v.Client : $"{v.Client} ({v.Town})";
            var bits = new List<string>();
            if (v.NobodyAvailable && string.IsNullOrWhiteSpace(v.ContactName)) bits.Add(en ? "nobody was available" : "no había nadie disponible");
            else if (!string.IsNullOrWhiteSpace(v.ContactName) || !string.IsNullOrWhiteSpace(v.ContactRole))
            {
                var who = string.IsNullOrWhiteSpace(v.ContactName) ? v.ContactRole! : string.IsNullOrWhiteSpace(v.ContactRole) ? v.ContactName! : $"{v.ContactName} ({v.ContactRole})";
                bits.Add((en ? "Spoke with " : "Hablé con ") + who);
            }
            if (!string.IsNullOrWhiteSpace(v.Products))
                bits.Add((en ? "sold " : "vendí ") + v.Products + (v.OrderTotal is null ? string.Empty : (en ? " for " : " por ") + v.OrderTotal)
                         + (string.IsNullOrWhiteSpace(v.Payment) ? string.Empty : (en ? ", term " : ", término ") + v.Payment));
            if (v.Actions.Count > 0) bits.Add((en ? "actions: " : "gestiones: ") + string.Join(", ", v.Actions).ToLower(en ? CultureInfo.InvariantCulture : CultureInfo.GetCultureInfo("es")));
            if (!string.IsNullOrWhiteSpace(v.Inventory)) bits.Add((en ? "inventory: " : "inventario: ") + v.Inventory);
            if (v.CompetitorsCounter.Count > 0 || v.CompetitorsFloor.Count > 0)
            {
                var none = en ? "none" : "ninguna";
                bits.Add((en ? "competition at the pharmacy counter: " : "competencia en recetario: ") + (v.CompetitorsCounter.Count == 0 ? none : string.Join(", ", v.CompetitorsCounter))
                         + (en ? "; on the floor: " : "; en piso: ") + (v.CompetitorsFloor.Count == 0 ? none : string.Join(", ", v.CompetitorsFloor)));
            }
            if (!string.IsNullOrWhiteSpace(v.NoOrderReason)) bits.Add((en ? "no order: " : "sin orden: ") + v.NoOrderReason);
            if (!string.IsNullOrWhiteSpace(v.Collection)) bits.Add((en ? "collected " : "cobré ") + v.Collection);
            if (!string.IsNullOrWhiteSpace(v.FollowUp)) bits.Add((en ? "follow-up on " : "seguimiento el ") + v.FollowUp);
            var text = head + ": " + (bits.Count == 0 ? (en ? "visit with no details" : "visita sin detalles") : Capitalize(string.Join("; ", bits))) + ".";
            if (!string.IsNullOrWhiteSpace(v.Note)) text += (en ? " Note: " : " Nota: ") + v.Note!.Trim().TrimEnd('.') + ".";
            p.Add(text);
        }

        if (n.OrdersWithoutVisit.Count > 0)
        {
            var c = n.OrdersWithoutVisit.Count;
            p.Add(en ? $"I also received {c} {(c == 1 ? "order" : "orders")} without a visit for {n.OrdersWithoutVisitTotal}. In total I sold {n.GrandTotal}."
                : $"Además, recibí {c} {(c == 1 ? "pedido" : "pedidos")} sin visita por {n.OrdersWithoutVisitTotal}. En total vendí {n.GrandTotal}.");
            foreach (var o in n.OrdersWithoutVisit)
            {
                var head = string.IsNullOrWhiteSpace(o.Town) ? o.Client : $"{o.Client} ({o.Town})";
                var by = string.IsNullOrWhiteSpace(o.Medium) ? string.Empty : (en ? ", by " : ", por ") + o.Medium!.ToLower(en ? CultureInfo.InvariantCulture : CultureInfo.GetCultureInfo("es"));
                p.Add($"{head}{by}: " + (en ? "ordered " : "pidió ") + (string.IsNullOrWhiteSpace(o.Products) ? "—" : o.Products) + (en ? " for " : " por ") + o.Total
                      + (string.IsNullOrWhiteSpace(o.Payment) ? string.Empty : (en ? ", term " : ", término ") + o.Payment) + ".");
            }
        }

        if (n.Barriers.Count > 0)
            p.Add((en ? "The main barriers to new orders were: " : "Las principales barreras para concretar nuevas órdenes fueron: ")
                  + string.Join(", ", n.Barriers.Select(b => $"{b.Label.ToLower(en ? CultureInfo.InvariantCulture : CultureInfo.GetCultureInfo("es"))} ({b.Count})")) + ".");
        if (n.FollowUps.Count > 0)
            p.Add((en ? "Follow-up opportunities: " : "Oportunidades de seguimiento: ") + string.Join("; ", n.FollowUps.Select(f => $"{f.Client} ({f.Date})")) + ".");
        if (!string.IsNullOrWhiteSpace(n.Conclusion)) p.Add((en ? "Actions for tomorrow: " : "Acciones para mañana: ") + n.Conclusion!.Trim());
        return p;
    }

    private static string Capitalize(string s) => s.Length == 0 ? s : char.ToUpper(s[0], CultureInfo.InvariantCulture) + s[1..];
}

/// <summary>Ventas de un término de pago (COD cheque, Crédito 30…): cuántas órdenes y su total.</summary>
public sealed record SalesVisitPaymentTotal(string Key, string Label, int OrderCount, decimal Total);

/// <summary>Una barrera: la razón de no orden, su etiqueta y en cuántas visitas sin orden se dijo.</summary>
public sealed record SalesVisitBarrier(string Code, string Label, int Count);

/// <summary>
/// «1. Resumen del día» de la plantilla, calculado (sin teclear): visitas (con y sin orden), órdenes y su total (y las que no van ligadas a una visita), ventas por
/// término de pago, cobros (cantidad y monto), cierres telefónicos, propuestas enviadas, ofertas presentadas, información enviada, seguimientos, pueblos recorridos,
/// minutos en clientes y promedio por visita, barreras y visitas pendientes de completar.
/// </summary>
public sealed record SalesVisitDaySummary(int VisitCount, int VisitsWithOrder, int VisitsWithoutOrder, int OrderCount, decimal OrderTotal, int OrdersWithoutVisit,
    decimal OrdersWithoutVisitTotal, IReadOnlyList<SalesVisitPaymentTotal> SalesByPayment, int Collections, decimal CollectionAmount, int PhoneCloses,
    int ProposalsSent, int OffersPresented, int InfoSent, int FollowUps, IReadOnlyList<string> Towns, int VisitMinutes, int? AvgVisitMinutes,
    IReadOnlyList<SalesVisitBarrier> Barriers, int PendingVisits);
