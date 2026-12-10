namespace Teikem.Domain.Sales;

/// <summary>Lote 222 — formas de pago de una orden de venta. Catálogo LookupCode «SalesPaymentMethod».</summary>
public static class SalesPaymentMethods
{
    public const string Domain = "SalesPaymentMethod";
    public const string CodCheck = "COD_CHECK";
    public const string CodCash = "COD_CASH";
    public const string CodAch = "COD_ACH";
    public const string Credit = "CREDIT";
    public const string Consignment = "CONSIGNMENT";
    public static readonly string[] All = { CodCheck, CodCash, CodAch, Credit, Consignment };
    public static bool IsCod(string? code) => code is CodCheck or CodCash or CodAch;
}

/// <summary>
/// Lote 222 — reglas puras de la forma de pago de la orden (plan §2: forma de pago prellenada con la del cliente y marca «cambió»; consignación solo con esa forma).
/// La «forma de pago» del cliente es su término de pago (catálogo PaymentTerm, ya migrado de QuickBooks): CHEQUE / CASH / ACH = contra entrega con cheque, efectivo o ACH;
/// NET15…NET60 y PK_BY_REP («cobra el representante») = crédito con ese término; CONSIGNMENT = consignación; COD = contra entrega sin decir cómo (el vendedor escoge).
/// La orden guarda la forma (SalesPaymentMethod) y, solo si es CRÉDITO, el término.
/// </summary>
public static class SalesPaymentRules
{
    public const string TermCod = "COD";
    public const string TermCheque = "CHEQUE";
    public const string TermCash = "CASH";
    public const string TermAch = "ACH";
    public const string TermConsignment = "CONSIGNMENT";
    public const string TermPaidByRep = "PK_BY_REP";

    public const string MethodUnknown = "La forma de pago debe ser COD_CHECK, COD_CASH, COD_ACH, CREDIT o CONSIGNMENT.";
    public const string CreditNeedsTerm = "Indique el término del crédito (15, 20, 30 o 45 días, o cobra el representante).";
    public const string TermOnlyWithCredit = "El término de pago solo se indica con la forma de pago Crédito.";
    public const string TermNotCredit = "El término de pago no es de crédito.";
    public const string ConsignmentNeedsMethod = "La venta en consignación exige la forma de pago Consignación.";

    /// <summary>¿El término es de crédito? (NET15, NET20, NET30, NET45, NET60… y «cobra el representante»).</summary>
    public static bool IsCreditTerm(string? term)
    {
        var t = (term ?? string.Empty).Trim().ToUpperInvariant();
        return t == TermPaidByRep || (t.StartsWith("NET", StringComparison.Ordinal) && t.Length > 3 && t[3..].All(char.IsDigit));
    }

    /// <summary>La forma de pago (y el término, si es crédito) que se prellena con el término de pago del cliente. (null, null) = el cliente no dice nada que sirva.</summary>
    public static (string? Method, string? Term) Prefill(string? clientTerm)
    {
        var t = (clientTerm ?? string.Empty).Trim().ToUpperInvariant();
        return t switch
        {
            TermCheque => (SalesPaymentMethods.CodCheck, null),
            TermCash => (SalesPaymentMethods.CodCash, null),
            TermAch => (SalesPaymentMethods.CodAch, null),
            TermConsignment => (SalesPaymentMethods.Consignment, null),
            _ when IsCreditTerm(t) => (SalesPaymentMethods.Credit, t),
            _ => (null, null),
        };
    }

    /// <summary>
    /// ¿La forma de pago de la orden cambió respecto a la del cliente? Nada escogido = no cambió; la prellenada = no cambió; un cliente «contra entrega» (COD) que paga
    /// contra entrega con cheque, efectivo o ACH = no cambió. Lo demás sí (la oficina lo ve marcado y decide si lo pasa al cliente).
    /// </summary>
    public static bool IsChange(string? clientTerm, string? method, string? term)
    {
        if (method is null && term is null) return false;
        var (pm, pt) = Prefill(clientTerm);
        if (string.Equals(method, pm, StringComparison.OrdinalIgnoreCase) && string.Equals(term, pt, StringComparison.OrdinalIgnoreCase)) return false;
        if (string.Equals((clientTerm ?? string.Empty).Trim(), TermCod, StringComparison.OrdinalIgnoreCase) && SalesPaymentMethods.IsCod(method) && term is null) return false;
        return true;
    }

    /// <summary>Forma y término juntos: devuelve el mensaje de error (o null). El término solo va con crédito, y el crédito lo exige.</summary>
    public static string? ValidateMethodAndTerm(string? method, string? term)
    {
        if (method is not null && !SalesPaymentMethods.All.Contains(method)) return MethodUnknown;
        if (method == SalesPaymentMethods.Credit && term is null) return CreditNeedsTerm;
        if (term is not null && method != SalesPaymentMethods.Credit) return TermOnlyWithCredit;
        if (term is not null && !IsCreditTerm(term)) return TermNotCredit;
        return null;
    }

    /// <summary>La consignación solo se marca con la forma de pago Consignación (devuelve el mensaje de error o null).</summary>
    public static string? ValidateConsignment(bool isConsignment, string? method)
        => isConsignment && method != SalesPaymentMethods.Consignment ? ConsignmentNeedsMethod : null;
}

/// <summary>Lote 260 — una forma de pago que se puede escoger para una orden: la forma (SalesPaymentMethod) y, solo con CRÉDITO, el término (catálogo PaymentTerm).</summary>
public sealed record SalesPaymentChoice(string Method, string? Term);

/// <summary>
/// Lote 260 — «la forma de pago de una orden de venta no puede ser más flexible que la del perfil del cliente» (decidido por Luis, 2026-12-09). Reglas PURAS:
/// - Orden de estrictez: contra entrega (COD_CHECK, COD_CASH, COD_ACH; equivalentes entre sí) es lo MÁS estricto; el crédito a N días es más flexible mientras más días
///   (15 &lt; 20 &lt; 30 &lt; 45 &lt; 60). «Cobra el representante» (CREDIT + PK_BY_REP) y CONSIGNACIÓN son ESPECIALES: solo se permiten sin el permiso si el perfil del cliente
///   ya es ese mismo término; contra entrega, por ser lo más estricto, se permite siempre (también a un cliente de consignación o de «cobra el representante»).
/// - El perfil del cliente es su término de pago (catálogo PaymentTerm): CHEQUE / CASH / ACH / COD = contra entrega; NETn = crédito a n días; PK_BY_REP y CONSIGNMENT los
///   especiales. Un cliente SIN término (o con uno que no se reconoce) se trata como contra entrega: darle crédito exige el permiso.
/// - Mismo término = permitido (parámetro de recibo). Nada escogido (sin forma de pago) no afloja nada.
/// - Escoger una forma MÁS FLEXIBLE exige el permiso sales.payment.loosen y un motivo escrito (máx. 300).
/// </summary>
public static class SalesPaymentLoosenRules
{
    public const int MaxNoteLength = 300;

    /// <summary>403: el mismo texto que PermissionService.EnsureAsync da para cualquier permiso que falta.</summary>
    public const string PermissionMissing = "Falta el permiso 'sales.payment.loosen'.";
    /// <summary>400 en paymentChangeNote: con el permiso, pero sin motivo. Lote 271: cualquier forma distinta de la del cliente pide el motivo.</summary>
    public const string NoteRequired = "Indique el motivo de la forma de pago distinta de la del cliente.";
    /// <summary>400 en paymentChangeNote: el motivo pasa de 300 caracteres.</summary>
    public const string NoteTooLong = "El motivo de la forma de pago puede tener hasta 300 caracteres.";
    /// <summary>La explicación del 403 (en errors.paymentMethod): {0} = la forma escogida, {1} = la del cliente.</summary>
    public const string ExplanationFormat = "La forma de pago {0} es distinta de la del cliente ({1}): solo quien tiene el permiso «Cambiar términos de pago» (sales.payment.loosen) puede cambiarla, con un motivo.";
    /// <summary>La explicación del 403 cuando el cliente no tiene término de pago (se trata como contra entrega): {0} = la forma escogida.</summary>
    public const string ExplanationNoTermFormat = "La forma de pago {0} es distinta de la del cliente (sin término de pago: contra entrega): solo quien tiene el permiso «Cambiar términos de pago» (sales.payment.loosen) puede cambiarla, con un motivo.";
    /// <summary>El comentario de la bitácora de la orden ($reason): {0} = quien la autorizó, {1} = el motivo.</summary>
    public const string HistoryCommentFormat = "Forma de pago distinta de la del cliente autorizada por {0}: {1}";

    /// <summary>Tipos de nivel: sin forma, contra entrega, crédito a n días, «cobra el representante», consignación.</summary>
    public const string KindNone = "NONE";
    public const string KindCod = "COD";
    public const string KindCredit = "CREDIT";
    public const string KindPaidByRep = "PK_BY_REP";
    public const string KindConsignment = "CONSIGNMENT";

    /// <summary>El nivel de estrictez: el tipo y, con crédito, los días.</summary>
    public readonly record struct Level(string Kind, int Days);

    /// <summary>El nivel del perfil del cliente (su término de pago). Sin término o desconocido = contra entrega (lo más estricto).</summary>
    public static Level OfProfile(string? clientTerm)
    {
        var t = (clientTerm ?? string.Empty).Trim().ToUpperInvariant();
        if (t == SalesPaymentRules.TermPaidByRep) return new(KindPaidByRep, 0);
        if (t == SalesPaymentRules.TermConsignment) return new(KindConsignment, 0);
        if (SalesPaymentRules.IsCreditTerm(t) && CreditDays(t) is int days) return new(KindCredit, days);
        return new(KindCod, 0);
    }

    /// <summary>El nivel de una forma escogida para la orden (forma y término). Sin forma = NONE (no afloja nada).</summary>
    public static Level OfChoice(string? method, string? term)
    {
        var m = (method ?? string.Empty).Trim().ToUpperInvariant();
        if (m.Length == 0) return new(KindNone, 0);
        if (SalesPaymentMethods.IsCod(m)) return new(KindCod, 0);
        if (m == SalesPaymentMethods.Consignment) return new(KindConsignment, 0);
        if (m == SalesPaymentMethods.Credit)
        {
            var t = (term ?? string.Empty).Trim().ToUpperInvariant();
            if (t == SalesPaymentRules.TermPaidByRep) return new(KindPaidByRep, 0);
            return new(KindCredit, CreditDays(t) ?? int.MaxValue);   // un crédito sin días legibles se trata como el más flexible
        }
        return new(KindCod, 0);   // una forma desconocida la rechaza antes ValidateMethodAndTerm
    }

    /// <summary>Los días de un término NETn (null si no es NETn).</summary>
    public static int? CreditDays(string? term)
    {
        var t = (term ?? string.Empty).Trim().ToUpperInvariant();
        return t.StartsWith("NET", StringComparison.Ordinal) && t.Length > 3 && t.Length <= 7 && t[3..].All(char.IsDigit) ? int.Parse(t[3..], System.Globalization.CultureInfo.InvariantCulture) : null;
    }

    /// <summary>
    /// ¿La forma escogida es MÁS FLEXIBLE que la del perfil del cliente? (true = exige sales.payment.loosen y motivo). Contra entrega o nada escogido: nunca. Mismo
    /// término: nunca. Crédito: más días que el del cliente, o el cliente no da crédito a días. Especiales: solo si el cliente no es ese mismo especial.
    /// </summary>
    public static bool IsLooser(string? clientTerm, string? method, string? term)
    {
        var choice = OfChoice(method, term);
        if (choice.Kind is KindNone or KindCod) return false;
        var profile = OfProfile(clientTerm);
        return choice.Kind switch
        {
            KindCredit => profile.Kind != KindCredit || choice.Days > profile.Days,
            KindPaidByRep => profile.Kind != KindPaidByRep,
            KindConsignment => profile.Kind != KindConsignment,
            _ => true,
        };
    }

    /// <summary>
    /// Lote 271 (pedido de Luis) — ¿la forma escogida es DISTINTA de la del cliente? (true = exige sales.payment.loosen, «Cambiar términos de pago», y un motivo). Sin el
    /// permiso la forma y el término quedan BLOQUEADOS a los del perfil del cliente: ya no se puede escoger una más estricta (antes sí). La del cliente es la prellenada
    /// (SalesPaymentRules.Prefill): CHEQUE → COD_CHECK, CASH → COD_CASH, ACH → COD_ACH, NETn y PK_BY_REP → CREDIT con ese término, CONSIGNMENT → CONSIGNMENT. Un cliente
    /// «contra entrega» sin decir cómo (COD), sin término o con uno desconocido acepta cualquiera de las tres formas de contra entrega (como hoy). Nada escogido = no cambia.
    /// </summary>
    public static bool DiffersFromClient(string? clientTerm, string? method, string? term)
    {
        if (Norm(method) is null) return false;
        var (pm, pt) = SalesPaymentRules.Prefill(clientTerm);
        if (pm is null) return !(SalesPaymentMethods.IsCod(Norm(method)) && Norm(term) is null);
        return !Same(method, term, pm, pt);
    }

    /// <summary>¿Se puede escoger sin el permiso? Lote 271: solo la del cliente (lo contrario de <see cref="DiffersFromClient"/>).</summary>
    public static bool IsAllowedWithoutPermission(string? clientTerm, string? method, string? term) => !DiffersFromClient(clientTerm, method, term);

    /// <summary>¿Dos formas son la misma? (forma y término, sin distinguir mayúsculas; vacío = null).</summary>
    public static bool Same(string? method1, string? term1, string? method2, string? term2)
        => string.Equals(Norm(method1), Norm(method2), StringComparison.Ordinal) && string.Equals(Norm(term1), Norm(term2), StringComparison.Ordinal);

    private static string? Norm(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim().ToUpperInvariant();

    /// <summary>Posición en el orden de estrictez para listar (de más estricta a más flexible): contra entrega (cheque, efectivo, ACH), crédito por días, «cobra el representante», consignación.</summary>
    public static int SortKey(SalesPaymentChoice c)
    {
        var level = OfChoice(c.Method, c.Term);
        return level.Kind switch
        {
            KindCod => Array.IndexOf(new[] { SalesPaymentMethods.CodCheck, SalesPaymentMethods.CodCash, SalesPaymentMethods.CodAch }, c.Method.Trim().ToUpperInvariant()),
            KindCredit => 1_000 + Math.Min(level.Days, 1_000_000),
            KindPaidByRep => 2_000_000,
            KindConsignment => 3_000_000,
            _ => int.MaxValue,
        };
    }

    /// <summary>
    /// Todas las formas que se pueden escoger, ordenadas de más estricta a más flexible: las tres de contra entrega, un crédito por cada término de crédito del catálogo
    /// (<paramref name="creditTerms"/>: NETn y PK_BY_REP) y consignación.
    /// </summary>
    public static IReadOnlyList<SalesPaymentChoice> AllChoices(IEnumerable<string> creditTerms)
    {
        var list = new List<SalesPaymentChoice>
        {
            new(SalesPaymentMethods.CodCheck, null), new(SalesPaymentMethods.CodCash, null), new(SalesPaymentMethods.CodAch, null),
            new(SalesPaymentMethods.Consignment, null),
        };
        foreach (var t in creditTerms.Select(x => x.Trim().ToUpperInvariant()).Where(SalesPaymentRules.IsCreditTerm).Distinct(StringComparer.Ordinal))
            list.Add(new(SalesPaymentMethods.Credit, t));
        return list.OrderBy(SortKey).ThenBy(c => c.Term, StringComparer.Ordinal).ToList();
    }

    /// <summary>Las que se pueden escoger SIN el permiso para un cliente con ese término de pago (mismo orden). Lote 271: solo la del cliente (o las tres de contra entrega).</summary>
    public static IReadOnlyList<SalesPaymentChoice> AllowedChoices(string? clientTerm, IEnumerable<string> creditTerms)
        => AllChoices(creditTerms).Where(c => !DiffersFromClient(clientTerm, c.Method, c.Term)).ToList();

    /// <summary>El motivo normalizado (recortado; vacío = null) y su error (más de 300 caracteres).</summary>
    public static (string? Note, string? Error) NormalizeNote(string? note)
    {
        var n = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        return n is { Length: > MaxNoteLength } ? (null, NoteTooLong) : (n, null);
    }

    /// <summary>Lo que pasa al guardar: se permite; 403 (falta sales.payment.loosen); 400 (con el permiso, sin motivo).</summary>
    public enum Outcome { Allowed, Forbidden, NoteRequired }

    /// <summary>
    /// La decisión completa (pura): <paramref name="loosened"/> = la forma CAMBIA a una más flexible que la del cliente. Sin aflojar se permite siempre (con o sin permiso);
    /// aflojando: sin el permiso, 403; con el permiso y sin motivo (vacío o solo espacios), 400; con los dos, se permite.
    /// </summary>
    public static Outcome Decide(bool loosened, bool hasPermission, string? note)
        => !loosened ? Outcome.Allowed : !hasPermission ? Outcome.Forbidden : string.IsNullOrWhiteSpace(note) ? Outcome.NoteRequired : Outcome.Allowed;

    /// <summary>La decisión partiendo del perfil del cliente y la forma escogida (para la matriz de pruebas y las pantallas). Lote 271: cuenta cualquier forma distinta.</summary>
    public static Outcome Decide(string? clientTerm, string? method, string? term, bool hasPermission, string? note)
        => Decide(DiffersFromClient(clientTerm, method, term), hasPermission, note);

    /// <summary>El comentario de la bitácora: «Forma de pago más flexible que la del cliente autorizada por {quién}: {motivo}».</summary>
    public static string HistoryComment(string? who, string note)
        => string.Format(System.Globalization.CultureInfo.InvariantCulture, HistoryCommentFormat, who ?? string.Empty, note);
}
