using System.Globalization;
using Teikem.Domain.Migration;

namespace Teikem.Domain.Sales;

/// <summary>
/// Lote 257 — constantes de «Cuentas por cobrar y morosidad»: tipos de fila del reporte de QuickBooks, origen de una fila, estado de cobro de una factura de Teikem,
/// modos del bloqueo por vencido (compañía y cliente), agrupaciones del informe y tramos de antigüedad. El EntityType AR_ITEM se siembra en la sección
/// «2026-12-08 — Lote 257» de logistica-db-update.sql.
/// </summary>
public static class ArCodes
{
    /// <summary>EntityType de los lotes importados y del historial de cobro de las facturas (bitácora de auditoría).</summary>
    public const string EntityType = "AR_ITEM";

    // tipo de fila (ArOpenItem.ItemType)
    public const string ItemInvoice = "INVOICE";
    public const string ItemPayment = "PAYMENT";
    public const string ItemCreditMemo = "CREDIT_MEMO";
    public const string ItemOther = "OTHER";
    public static readonly string[] ItemTypes = { ItemInvoice, ItemPayment, ItemCreditMemo, ItemOther };

    // origen de la fila (ArOpenItem.Origin)
    /// <summary>La factura del reporte es una factura de Teikem (mismo número).</summary>
    public const string OriginMatched = "MATCHED";
    /// <summary>No es de Teikem (hecha directo en QuickBooks o anterior a Teikem) y su cliente se emparejó.</summary>
    public const string OriginExternal = "EXTERNAL";
    /// <summary>No es de Teikem y su cliente no se pudo emparejar (se enlaza a mano).</summary>
    public const string OriginUnmatched = "UNMATCHED";
    public static readonly string[] Origins = { OriginMatched, OriginExternal, OriginUnmatched };

    // estado de cobro de una factura de Teikem (Invoice.CollectionState; NULL = sin conciliar)
    /// <summary>Abierta según el último reporte confirmado.</summary>
    public const string StateOpen = "OPEN";
    /// <summary>Cobrada según QuickBooks: no estaba en el reporte y una persona lo confirmó.</summary>
    public const string StatePaidQb = "PAID_QB";
    /// <summary>Por confirmar: ya estaba en QuickBooks antes del corte y no salió en el reporte (puede estar cobrada, anulada o nunca importada).</summary>
    public const string StateToConfirm = "TO_CONFIRM";
    public static readonly string[] States = { StateOpen, StatePaidQb, StateToConfirm };

    // modo del bloqueo de la compañía (Tenant.OverdueGuardMode)
    public const string GuardOff = "OFF";
    public const string GuardWarn = "WARN";
    public const string GuardBlock = "BLOCK";
    public static readonly string[] CompanyModes = { GuardOff, GuardWarn, GuardBlock };

    // excepción del cliente (Client.OverdueGuard)
    public const string ClientInherit = "INHERIT";
    public const string ClientNever = "NEVER";
    public static readonly string[] ClientModes = { ClientInherit, GuardWarn, GuardBlock, ClientNever };

    // decisión frente a una orden nueva
    public const string DecisionNone = "NONE";
    public const string DecisionWarn = "WARN";
    public const string DecisionBlock = "BLOCK";

    // agrupación del informe
    public const string GroupClient = "CLIENT";
    public const string GroupRoute = "ROUTE";
    public const string GroupChain = "CHAIN";
    public const string GroupRep = "REP";
    public static readonly string[] Groups = { GroupClient, GroupRoute, GroupChain, GroupRep };

    // lo que hizo la importación con lo ya importado
    public const string ActionNew = "NEW";
    public const string ActionReplaceSameFile = "REPLACE_SAME_FILE";

    // conflictos de la simulación
    /// <summary>Teikem la tiene pagada (pagos a mano que cubren el total) y QuickBooks abierta.</summary>
    public const string ConflictPaidInTeikem = "PAID_IN_TEIKEM";
    /// <summary>Un reporte anterior la dejó cobrada según QuickBooks y este la trae abierta.</summary>
    public const string ConflictConfirmedPaid = "CONFIRMED_PAID";
    /// <summary>Teikem la tiene anulada y QuickBooks abierta.</summary>
    public const string ConflictVoidInTeikem = "VOID_IN_TEIKEM";

    // por qué una factura de Teikem no se espera en el reporte
    public const string NotExpectedNotExported = "NOT_EXPORTED";
    public const string NotExpectedAfterCutoff = "AFTER_CUTOFF";
}

/// <summary>Una fila con saldo a favor del negocio (factura u otro cargo) para el cálculo del vencido.</summary>
public readonly record struct ArDebit(decimal Balance, DateOnly DocDate, DateOnly? DueDate, bool Immediate);

/// <summary>Antigüedad (sin gracia): al día (no vence aún), 1–30, 31–60, 61–90 y más de 90 días vencida.</summary>
public sealed record ArAging(decimal Current, decimal Days1To30, decimal Days31To60, decimal Days61To90, decimal Over90)
{
    public static readonly ArAging Zero = new(0m, 0m, 0m, 0m, 0m);
    public decimal Overdue => Days1To30 + Days31To60 + Days61To90 + Over90;
    public decimal Total => Current + Overdue;
    public ArAging Plus(ArAging o) => new(Current + o.Current, Days1To30 + o.Days1To30, Days31To60 + o.Days31To60, Days61To90 + o.Days61To90, Over90 + o.Over90);
}

/// <summary>
/// Vencido que cuenta para el bloqueo: Gross = saldo de lo vencido con la gracia; Credits = créditos a favor del cliente (positivo); Net = Gross − Credits aplicados
/// desde lo más viejo (nunca negativo); OldestDays = días de vencida (sin gracia) de la factura más vieja que sigue vencida después de aplicar los créditos;
/// Counts = Net &gt; 0 y Net ≥ el mínimo de la compañía.
/// </summary>
public sealed record ArOverdue(decimal Gross, decimal Credits, decimal Net, int? OldestDays, bool Counts);

/// <summary>
/// Lote 257 — reglas puras de cuentas por cobrar (probadas con xunit): días del término y vencimiento de las facturas de Teikem, tipo y clasificación de las filas del
/// reporte de QuickBooks, antigüedad, vencido con gracia y créditos, modo efectivo del bloqueo y su decisión, umbral del cambio grande. Mensajes exactos en español;
/// su versión en inglés vive en Localization/en/cuentas-por-cobrar.json.
/// </summary>
public static class ReceivableRules
{
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    // ---------------------------------------------------------------- valores por omisión y límites (los mismos CHECK de dbo.Tenant)

    public const int DefaultGraceDays = 5;
    public const int DefaultGraceDaysImmediate = 30;
    public const decimal DefaultMinAmount = 25m;
    public const int DefaultMaxStaleDays = 7;
    public const int MaxGraceDays = 365;
    public const int MinStaleDays = 1;
    public const int MaxStaleDays = 365;
    public const decimal MaxMinAmount = 1_000_000m;

    /// <summary>Cambio grande: más de estas facturas dejarían de estar abiertas…</summary>
    public const int LargeChangeMinInvoices = 20;
    /// <summary>…y además más de este porcentaje de las que Teikem tenía abiertas y conciliadas.</summary>
    public const int LargeChangeMinPercent = 30;

    /// <summary>Tamaño máximo del archivo del reporte.</summary>
    public const long MaxFileBytes = 10L * 1024 * 1024;
    /// <summary>Máximo de filas del reporte.</summary>
    public const int MaxRows = 50_000;
    /// <summary>Fechas posibles del reporte.</summary>
    public static readonly DateOnly MinDate = new(2000, 1, 1);
    public static readonly DateOnly MaxDate = new(2099, 12, 31);

    // ---------------------------------------------------------------- mensajes

    public const string FileRequiredMessage = "Suba el reporte «Facturas abiertas» (Open Invoices) de QuickBooks en CSV.";
    public const string FileTooLargeMessage = "El reporte puede pesar hasta 10 MB.";
    public const string NotOpenInvoicesMessage = "El archivo no es el reporte «Facturas abiertas» de QuickBooks: falta el encabezado Type, Date, Num, Name, Due Date y Open Balance.";
    public const string NoRowsMessage = "El reporte no trae ninguna factura ni crédito abierto.";
    public const string TooManyRowsMessage = "El reporte trae más de 50,000 filas.";
    public const string CutoffInFutureMessage = "La fecha de corte no puede ser futura.";
    public const string CutoffTooOldMessage = "La fecha de corte no puede ser anterior al año 2000.";
    public const string NameRequiredMessage = "Indique el nombre de QuickBooks que se enlaza.";
    public const string LinkClientRequiredMessage = "Escoja el cliente de Teikem al que se enlaza el nombre.";
    public const string NoSnapshotMessage = "Todavía no se ha confirmado ningún reporte de cobros.";
    public const string GroupByInvalidMessage = "Agrupe por CLIENT, ROUTE, CHAIN o REP.";
    public const string MinOverdueInvalidMessage = "El vencido mínimo no puede ser negativo.";
    public const string CompanyModeInvalidMessage = "El bloqueo por vencido de la compañía debe ser OFF, WARN o BLOCK.";
    public const string ClientModeInvalidMessage = "El bloqueo por vencido del cliente debe ser INHERIT, WARN, BLOCK o NEVER.";
    public const string GraceDaysRangeMessage = "Los días de gracia van de 0 a 365.";
    public const string MinAmountRangeMessage = "El monto vencido mínimo va de 0 a 1,000,000 con dos decimales.";
    public const string StaleDaysRangeMessage = "La edad máxima del reporte va de 1 a 365 días.";
    public const string StaleDataMessage = "Los datos de cobros están desactualizados: no se bloquea hasta importar un reporte nuevo.";

    /// <summary>Línea del archivo con una fecha imposible: se rechaza el archivo completo.</summary>
    public static string BadDateMessage(int line, string raw) => $"Línea {line}: la fecha «{raw}» no es válida.";

    /// <summary>Línea del archivo con un saldo que no es un número: se rechaza el archivo completo.</summary>
    public static string BadAmountMessage(int line, string raw) => $"Línea {line}: el saldo «{raw}» no es un número.";

    /// <summary>422 overdue_blocked y aviso de WARN (monto con dos decimales y punto decimal).</summary>
    public static string OverdueMessage(decimal amount, int days) => $"El cliente tiene {Money(amount)} vencido (la factura más vieja lleva {days} días).";

    /// <summary>409 large_change: el servidor exige confirmLargeChange.</summary>
    public static string LargeChangeMessage(int leaving, int previouslyOpen)
        => $"El reporte dejaría {leaving} facturas que estaban abiertas como cobradas o por confirmar (de {previouslyOpen} abiertas y conciliadas). Revise que el reporte esté completo y confirme el cambio grande.";

    /// <summary>Aviso de la importación: la suma de las filas no cuadra con la línea TOTAL del reporte.</summary>
    public static string TotalMismatchWarning(decimal reportTotal, decimal sum)
        => $"El TOTAL del reporte dice {Money(reportTotal)} y la suma de sus filas da {Money(sum)}.";

    /// <summary>Aviso de la importación: una fila de transacción fuera de un cliente.</summary>
    public static string RowOutsideClientWarning(int line) => $"Línea {line}: transacción fuera de un cliente; se omite.";

    /// <summary>Aviso de la importación: un total de cliente que no cuadra con la suma de sus filas.</summary>
    public static string GroupTotalWarning(int line, string name, decimal total, decimal sum)
        => $"Línea {line}: el total de «{name}» dice {Money(total)} y la suma de sus filas da {Money(sum)}.";

    /// <summary>Comentario del historial cuando se autoriza el vencido ({0} quién, {1} vencido, {2} días de la más vieja; {3} lo que escribió quien pidió).</summary>
    public const string OverrideCommentPrefix = "Vencido autorizado por ";
    public const string OverrideCommentFormat = OverrideCommentPrefix + "{0} (vencido {1}, la factura más vieja lleva {2} días)";
    public const string OverrideCommentWithNoteFormat = OverrideCommentPrefix + "{0} (vencido {1}, la factura más vieja lleva {2} días) — {3}";

    /// <summary>Notas del historial de cobro de una factura (ArInvoiceEvent.Note).</summary>
    public const string EventReportedOpen = "Abierta en el reporte de QuickBooks.";
    public const string EventReopenedByQuickBooks = "QuickBooks la trae abierta: vuelve a abierta (gana QuickBooks).";
    public const string EventToConfirm = "No salió en el reporte de QuickBooks: queda por confirmar.";
    public const string EventConfirmedPaid = "Confirmada como cobrada según QuickBooks.";
    public const string EventPaidInTeikem = "Pagada en Teikem y ya no está abierta en QuickBooks.";

    /// <summary>Formato monetario de los mensajes: «0.00» invariante.</summary>
    public static string Money(decimal amount) => amount.ToString("0.00", Inv);

    // ---------------------------------------------------------------- términos y vencimiento (decisión 6)

    private static readonly Dictionary<string, int> TermDaysMap = new(StringComparer.Ordinal)
    {
        ["COD"] = 0, ["CHEQUE"] = 0, ["CASH"] = 0, ["ACH"] = 0, ["CONSIGNMENT"] = 90, ["PK_BY_REP"] = 0,
        ["NET15"] = 15, ["NET20"] = 20, ["NET30"] = 30, ["NET45"] = 45, ["NET60"] = 60,
    };

    /// <summary>Días del término de pago (código del catálogo PaymentTerm); null = sin término o desconocido.</summary>
    public static int? TermDays(string? termCode)
        => termCode is not null && TermDaysMap.TryGetValue(termCode.Trim().ToUpperInvariant(), out var d) ? d : null;

    /// <summary>Días con que vence una factura de Teikem: los del término del cliente o, sin término, los de la compañía (Tenant.InvoiceDueDays).</summary>
    public static int InvoiceDueDays(string? termCode, int companyDays) => TermDays(termCode) ?? companyDays;

    /// <summary>Vencimiento de una factura de Teikem: emisión + días del término del cliente (sin término: los de la compañía). Nunca antes de la emisión.</summary>
    public static DateOnly InvoiceDueDate(DateOnly issued, string? termCode, int companyDays)
        => issued.AddDays(Math.Clamp(InvoiceDueDays(termCode, companyDays), 0, 3650));

    /// <summary>Término «inmediato» (vence el día de emisión): se le da la gracia de términos inmediatos.</summary>
    public static bool IsImmediateTerm(string? termCode) => TermDays(termCode) == 0;

    /// <summary>
    /// ¿Se trata como término inmediato? Con un término conocido, el término manda; sin él (o desconocido), vence el mismo día que se emitió (o antes).
    /// </summary>
    public static bool IsImmediate(string? termCode, DateOnly docDate, DateOnly? dueDate)
        => TermDays(termCode) is int d ? d == 0 : (dueDate ?? docDate) <= docDate;

    /// <summary>Término de QuickBooks («Net 30», «CHEQUE», «Consignment»…) → código de Teikem; vacío o desconocido = null.</summary>
    public static string? QuickBooksTermCode(string? raw) => LegacyImportRules.MapPaymentTerm(raw);

    // ---------------------------------------------------------------- filas del reporte

    /// <summary>Type de QuickBooks → tipo de fila: Invoice, Payment, Credit Memo; lo demás (General Journal, Statement Charge, Check…) = OTHER.</summary>
    public static string ItemTypeOf(string? qbType)
    {
        var t = (qbType ?? string.Empty).Trim().ToUpperInvariant().Replace(" ", string.Empty, StringComparison.Ordinal);
        return t switch
        {
            "INVOICE" => ArCodes.ItemInvoice,
            "PAYMENT" => ArCodes.ItemPayment,
            "CREDITMEMO" => ArCodes.ItemCreditMemo,
            _ => ArCodes.ItemOther,
        };
    }

    /// <summary>Un saldo negativo (pago sin aplicar, nota de crédito, asiento) es un crédito a favor del cliente.</summary>
    public static bool IsCredit(decimal openBalance) => openBalance < 0m;

    /// <summary>Número de documento normalizado para conciliar (sin espacios a los lados, en mayúsculas).</summary>
    public static string DocKey(string? number) => (number ?? string.Empty).Trim().ToUpperInvariant();

    /// <summary>
    /// Origen de una fila de factura: con factura de Teikem = MATCHED; sin ella y con cliente emparejado = EXTERNAL; sin cliente = UNMATCHED.
    /// </summary>
    public static string OriginOf(bool teikemInvoice, bool clientMatched)
        => teikemInvoice ? ArCodes.OriginMatched : clientMatched ? ArCodes.OriginExternal : ArCodes.OriginUnmatched;

    /// <summary>Vencimiento que vale: el de Teikem para sus facturas; para las externas, el de QuickBooks (sin él, el de la fecha + su término, o la fecha).</summary>
    public static DateOnly? EffectiveDueDate(string origin, DateOnly? dueTeikem, DateOnly? dueQb, DateOnly docDate, string? qbTerms)
    {
        if (origin == ArCodes.OriginMatched && dueTeikem is DateOnly t) return t;
        if (dueQb is DateOnly q) return q;
        return docDate.AddDays(TermDays(QuickBooksTermCode(qbTerms)) ?? 0);
    }

    /// <summary>¿Estaba la factura en QuickBooks antes del corte? (marcada en un día de la compañía anterior a la fecha de corte).</summary>
    public static bool ExpectedInReport(DateOnly? markedDay, DateOnly cutoff) => markedDay is DateOnly d && d < cutoff;

    // ---------------------------------------------------------------- antigüedad y vencido

    /// <summary>Días de vencida a la fecha <paramref name="today"/> (0 si no vence aún).</summary>
    public static int DaysOverdue(DateOnly? dueDate, DateOnly docDate, DateOnly today)
        => Math.Max(0, today.DayNumber - (dueDate ?? docDate).DayNumber);

    /// <summary>Antigüedad sin gracia de las filas con saldo (los créditos van aparte).</summary>
    public static ArAging Aging(IEnumerable<ArDebit> debits, DateOnly today)
    {
        decimal cur = 0m, a = 0m, b = 0m, c = 0m, d = 0m;
        foreach (var x in debits)
        {
            if (x.Balance <= 0m) continue;
            var days = DaysOverdue(x.DueDate, x.DocDate, today);
            if (days <= 0) cur += x.Balance;
            else if (days <= 30) a += x.Balance;
            else if (days <= 60) b += x.Balance;
            else if (days <= 90) c += x.Balance;
            else d += x.Balance;
        }
        return new ArAging(cur, a, b, c, d);
    }

    /// <summary>
    /// Vencido que cuenta para el bloqueo: suma de las facturas con (vencimiento + gracia) &lt; hoy (gracia de términos inmediatos o con días), menos los créditos aplicados
    /// desde la más vieja, sin bajar de 0; si queda por debajo del mínimo no cuenta.
    /// </summary>
    public static ArOverdue Overdue(IEnumerable<ArDebit> debits, decimal credits, DateOnly today, int graceDays, int graceDaysImmediate, decimal minAmount)
    {
        var overdue = debits.Where(x => x.Balance > 0m)
            .Where(x => (x.DueDate ?? x.DocDate).AddDays(Math.Max(0, x.Immediate ? graceDaysImmediate : graceDays)) < today)
            .OrderBy(x => x.DueDate ?? x.DocDate).ThenBy(x => x.DocDate).ToList();
        var gross = overdue.Sum(x => x.Balance);
        var available = Math.Max(0m, credits);
        int? oldest = null;
        foreach (var x in overdue)
        {
            var applied = Math.Min(available, x.Balance);
            available -= applied;
            if (x.Balance - applied > 0m) { oldest = DaysOverdue(x.DueDate, x.DocDate, today); break; }
        }
        var net = Math.Max(0m, gross - Math.Max(0m, credits));
        return new ArOverdue(gross, Math.Max(0m, credits), net, net > 0m ? oldest : null, net > 0m && net >= Math.Max(0m, minAmount));
    }

    // ---------------------------------------------------------------- el bloqueo

    /// <summary>Modo de la compañía normalizado (OFF/WARN/BLOCK); null si no es válido.</summary>
    public static string? ParseCompanyMode(string? raw)
    {
        var m = raw?.Trim().ToUpperInvariant();
        return m is not null && ArCodes.CompanyModes.Contains(m) ? m : null;
    }

    /// <summary>Excepción del cliente normalizada (INHERIT/WARN/BLOCK/NEVER; vacío = INHERIT); null si no es válida.</summary>
    public static string? ParseClientMode(string? raw)
    {
        var m = raw?.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(m)) return ArCodes.ClientInherit;
        return ArCodes.ClientModes.Contains(m) ? m : null;
    }

    /// <summary>
    /// Modo efectivo para un cliente: INHERIT = el de la compañía; WARN y BLOCK mandan sobre la compañía (aunque esté en OFF); NEVER = nunca bloquear ni avisar (OFF).
    /// </summary>
    public static string EffectiveMode(string? companyMode, string? clientMode)
        => (ParseClientMode(clientMode) ?? ArCodes.ClientInherit) switch
        {
            ArCodes.ClientNever => ArCodes.GuardOff,
            ArCodes.GuardWarn => ArCodes.GuardWarn,
            ArCodes.GuardBlock => ArCodes.GuardBlock,
            _ => ParseCompanyMode(companyMode) ?? ArCodes.GuardOff,
        };

    /// <summary>¿El último reporte confirmado es más viejo de lo permitido? (días entre su fecha de corte y hoy).</summary>
    public static bool IsStale(DateOnly cutoff, DateOnly today, int maxStaleDays) => today.DayNumber - cutoff.DayNumber > maxStaleDays;

    /// <summary>
    /// Decisión frente a una orden nueva: OFF o sin vencido que cuente = NONE; con vencido y datos desactualizados = WARN (nunca bloquea); WARN = WARN; BLOCK = BLOCK.
    /// </summary>
    public static string Decide(string effectiveMode, bool hasSnapshot, bool stale, bool overdueCounts)
    {
        if (effectiveMode == ArCodes.GuardOff || !hasSnapshot || !overdueCounts) return ArCodes.DecisionNone;
        if (stale) return ArCodes.DecisionWarn;
        return effectiveMode == ArCodes.GuardBlock ? ArCodes.DecisionBlock : ArCodes.DecisionWarn;
    }

    // ---------------------------------------------------------------- protección contra un reporte incompleto

    /// <summary>
    /// ¿Cambio grande? Más de <see cref="LargeChangeMinInvoices"/> facturas que Teikem tenía abiertas y conciliadas pasarían a por confirmar o cobradas Y son más del
    /// <see cref="LargeChangeMinPercent"/> % de ellas.
    /// </summary>
    public static bool IsLargeChange(int previouslyOpen, int leaving)
        => leaving > LargeChangeMinInvoices && (long)leaving * 100 > (long)previouslyOpen * LargeChangeMinPercent;

    // ---------------------------------------------------------------- ajustes

    public static bool ValidGraceDays(int days) => days is >= 0 and <= MaxGraceDays;
    public static bool ValidStaleDays(int days) => days is >= MinStaleDays and <= MaxStaleDays;
    public static bool ValidMinAmount(decimal amount) => amount >= 0m && amount <= MaxMinAmount && decimal.Round(amount, 2) == amount;

    /// <summary>Agrupación del informe normalizada (vacío = CLIENT); null si no es válida.</summary>
    public static string? ParseGroup(string? raw)
    {
        var g = raw?.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(g)) return ArCodes.GroupClient;
        return ArCodes.Groups.Contains(g) ? g : null;
    }
}
