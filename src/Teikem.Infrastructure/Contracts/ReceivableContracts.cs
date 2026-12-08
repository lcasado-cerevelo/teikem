namespace Teikem.Infrastructure.Contracts;

// Lote 257 — cuentas por cobrar y morosidad. Importar el reporte «Facturas abiertas» de QuickBooks (api/v1/receivables/*, sales.receivables.import; los lotes con
// sales.analysis.view), el informe de morosidad (api/v1/sales-analysis/receivables*, sales.analysis.view) y el resumen del cliente para la orden y la ficha
// (api/v1/clients/{publicId}/receivable, clients.read o sales.view). Montos con dos decimales; fechas «AAAA-MM-DD» en días de la compañía. Estados y códigos en
// Teikem.Domain.Sales.ArCodes.

// ---------------------------------------------------------------- importar (simulación y confirmación)

/// <summary>Una factura del reporte que es de Teikem (mismo número): su saldo en QuickBooks (Partial = abono parcial), los dos vencimientos y el estado de cobro anterior.</summary>
public sealed record ArImportMatchedDto(string DocNumber, Guid InvoicePublicId, Guid ClientPublicId, string ClientName, DateOnly DocDate, decimal TeikemTotal,
    decimal OpenBalance, bool Partial, DateOnly? DueDateQuickBooks, DateOnly? DueDateTeikem, bool DueDateDiff, string? PreviousState);

/// <summary>Una factura (o cargo) del reporte que NO es de Teikem: EXTERNAL (cliente emparejado) o UNMATCHED (sin cliente; se enlaza con POST /receivables/link).</summary>
public sealed record ArImportExternalDto(int Line, string? DocNumber, string ItemType, string NameRaw, Guid? ClientPublicId, string? ClientName, DateOnly DocDate,
    DateOnly? DueDate, string? Terms, decimal OpenBalance, string Origin);

/// <summary>Un nombre de QuickBooks sin cliente de Teikem: cuántas filas, su saldo y la fecha más vieja.</summary>
public sealed record ArUnmatchedNameDto(string NameRaw, int Items, decimal Amount, DateOnly OldestDate);

/// <summary>Un crédito a favor del cliente (pago sin aplicar, nota de crédito, asiento): Amount positivo.</summary>
public sealed record ArImportCreditDto(int Line, string ItemType, string QbType, string? DocNumber, string NameRaw, Guid? ClientPublicId, string? ClientName,
    DateOnly DocDate, decimal Amount);

/// <summary>
/// Una factura de Teikem que no salió en el reporte: por confirmar (NewState TO_CONFIRM, o PAID_QB si se marcó cobrada), pagada en Teikem (cierra sola) o que no se
/// esperaba en el reporte (Reason NOT_EXPORTED = sin pasar a QuickBooks; AFTER_CUTOFF = pasada después del corte).
/// </summary>
public sealed record ArImportTeikemInvoiceDto(Guid InvoicePublicId, string InvoiceNumber, Guid ClientPublicId, string ClientName, DateOnly? IssueDate, DateOnly? DueDate,
    decimal Total, DateTime? QuickBooksAt, string? PreviousState, string? NewState, bool MarkedPaid, string? Reason);

/// <summary>
/// Conflicto: Teikem la tiene pagada (Kind PAID_IN_TEIKEM: el último pago, quién y cuándo), confirmada cobrada por un reporte anterior (CONFIRMED_PAID) o anulada
/// (VOID_IN_TEIKEM) y QuickBooks la trae abierta. Al confirmar gana QuickBooks (vuelve a abierta) y queda en el historial de cobro.
/// </summary>
public sealed record ArImportConflictDto(string DocNumber, Guid InvoicePublicId, string ClientName, string Kind, string TeikemStatus, string? TeikemState,
    DateTime? TeikemAtUtc, string? TeikemByName, decimal TeikemTotal, decimal OpenBalance);

/// <summary>Diferencia de vencimiento entre Teikem y QuickBooks (para las de Teikem prevalece Teikem: Prevails = TEIKEM).</summary>
public sealed record ArImportDueDiffDto(string DocNumber, Guid InvoicePublicId, DateOnly? DueDateTeikem, DateOnly? DueDateQuickBooks, string Prevails);

/// <summary>Conteos de la importación.</summary>
public sealed record ArImportCountsDto(int Rows, int Matched, int External, int Unmatched, int Credits, int ToConfirm, int MarkedPaid, int AutoPaid, int NotInQuickBooks,
    int AfterCutoff, int Conflicts, int DueDateDiffs, int Partial);

/// <summary>
/// Resultado de POST /receivables/import. DryRun = simulación (no escribió nada). CutoffDate = la fecha de corte usada (la escrita o, si no, SuggestedCutoffDate = la más
/// reciente del archivo). Action = NEW | REPLACE_SAME_FILE (el mismo archivo ya se había confirmado: se reemplaza su lote, ReplacesBatchPublicId). BatchPublicId = el lote
/// confirmado (null en simulación). TotalOpen = saldo de facturas y cargos; TotalCredits = créditos (positivo); TotalOverdue = vencido a hoy sin gracia; ReportTotal = la
/// línea TOTAL del archivo; RowsTotal = la suma de sus filas (cargos − créditos). LargeChange = más de 20 facturas abiertas y conciliadas pasarían a por confirmar o
/// cobradas y son más del 30 % (PreviouslyOpen / LeavingOpen): al confirmar exige confirmLargeChange (RequiresConfirmLargeChange).
/// </summary>
public sealed record ArImportReportDto(bool DryRun, string FileName, string Sha256, DateOnly CutoffDate, DateOnly? SuggestedCutoffDate, string Action, Guid? BatchPublicId,
    Guid? ReplacesBatchPublicId, ArImportCountsDto Counts, decimal TotalOpen, decimal TotalCredits, decimal TotalOverdue, decimal? ReportTotal, decimal RowsTotal,
    bool LargeChange, int PreviouslyOpen, int LeavingOpen, bool RequiresConfirmLargeChange,
    IReadOnlyList<ArImportMatchedDto> Matched, IReadOnlyList<ArImportExternalDto> External, IReadOnlyList<ArUnmatchedNameDto> Unmatched,
    IReadOnlyList<ArImportCreditDto> Credits, IReadOnlyList<ArImportTeikemInvoiceDto> ToConfirm, IReadOnlyList<ArImportTeikemInvoiceDto> AutoPaid,
    IReadOnlyList<ArImportTeikemInvoiceDto> NotInQuickBooks, IReadOnlyList<ArImportConflictDto> Conflicts, IReadOnlyList<ArImportDueDiffDto> DueDateDiffs,
    IReadOnlyList<string> Warnings);

// ---------------------------------------------------------------- lotes y enlace a mano

/// <summary>Un reporte confirmado. IsCurrent = la foto vigente (el último confirmado); ReplacedAtUtc = se reemplazó al confirmar el mismo archivo otra vez.</summary>
public sealed record ArBatchDto(Guid PublicId, string FileName, string Sha256, DateOnly CutoffDate, DateTime ImportedAtUtc, int? ImportedBy, string? ImportedByName,
    int ItemCount, int MatchedCount, int ExternalCount, int UnmatchedCount, int ToConfirmCount, int MarkedPaidCount, int CreditCount, decimal TotalOpen,
    decimal TotalOverdue, decimal TotalCredits, decimal? ReportTotal, bool IsActive, bool IsCurrent, DateTime? ReplacedAtUtc);

/// <summary>Enlazar a mano un nombre de QuickBooks (Name, tal como sale en el reporte) a un cliente de Teikem (ClientId).</summary>
public sealed record ArLinkRequest(string? Name, int? ClientId);

/// <summary>Resultado del enlace: filas del reporte vigente re-enlazadas (ItemsRelinked) y líneas del historial de ventas re-enlazadas (HistoryRelinked).</summary>
public sealed record ArLinkResultDto(string Name, int ClientId, Guid ClientPublicId, string ClientName, int ItemsRelinked, int HistoryRelinked);

// ---------------------------------------------------------------- informe de morosidad

/// <summary>Antigüedad sin gracia: al día (no vence aún), 1–30, 31–60, 61–90 y más de 90 días vencida.</summary>
public sealed record ArAgingDto(decimal Current, decimal Days1To30, decimal Days31To60, decimal Days61To90, decimal Over90);

/// <summary>
/// La foto vigente: HasData = hay un reporte confirmado; CutoffDate = «Cobros al …»; AgeDays = días entre la fecha de corte y hoy; Stale = más viejo que la edad máxima
/// de la compañía (MaxStaleDays): no se bloquea, solo se avisa.
/// </summary>
public sealed record ArSnapshotDto(bool HasData, Guid? BatchPublicId, DateOnly? CutoffDate, DateTime? ImportedAtUtc, string? ImportedByName, string? FileName,
    int? AgeDays, bool Stale, int MaxStaleDays);

/// <summary>
/// Un cliente del informe: su ruta efectiva (la directa o la de su representante), representante y cadena; facturas con saldo, saldo abierto, por vencer, vencido (sin
/// gracia), antigüedad, créditos, saldo neto, días de la más vieja vencida; OverdueCounted = el vencido que cuenta para el bloqueo (con gracia, menos créditos, sobre el
/// mínimo; 0 si no cuenta); EffectiveMode y Decision (NONE | WARN | BLOCK) frente a una orden nueva hoy.
/// </summary>
public sealed record ArReportClientRowDto(int ClientId, Guid ClientPublicId, string ClientCode, string ClientName, int? RouteId, string? RouteName, int? RepId,
    string? RepName, Guid? ChainPublicId, string? ChainName, int InvoiceCount, decimal OpenTotal, decimal NotYetDue, decimal Overdue, ArAgingDto Aging, decimal Credits,
    decimal NetBalance, int? OldestOverdueDays, decimal OverdueCounted, string EffectiveMode, string Decision);

/// <summary>Una fila agrupada (por cliente, ruta, cadena o representante). Key = PublicId del cliente o de la cadena, id de la ruta o del representante, o «NONE» (sin).</summary>
public sealed record ArReportGroupDto(string Key, string? Label, int ClientCount, int OverdueClientCount, decimal OpenTotal, decimal NotYetDue, decimal Overdue,
    ArAgingDto Aging, decimal Credits, decimal NetBalance, int? OldestOverdueDays);

/// <summary>Totales de los clientes filtrados, más lo que no tiene cliente (sin emparejar) y las listas pendientes de toda la compañía.</summary>
public sealed record ArReportTotalsDto(int ClientCount, int OverdueClientCount, decimal OpenTotal, decimal NotYetDue, decimal Overdue, ArAgingDto Aging, decimal Credits,
    decimal NetBalance, int UnmatchedItems, decimal UnmatchedOpen, decimal UnmatchedCredits, int ToConfirmCount, int NotInQuickBooksCount);

/// <summary>Informe de morosidad: la foto, hoy, la agrupación, las filas agrupadas, TODOS los clientes filtrados (para exportar) y los totales.</summary>
public sealed record ArReportDto(ArSnapshotDto Snapshot, DateOnly Today, string GroupBy, string CompanyMode, IReadOnlyList<ArReportGroupDto> Groups,
    IReadOnlyList<ArReportClientRowDto> Clients, ArReportTotalsDto Totals);

// ---------------------------------------------------------------- detalle del cliente y resumen para la orden

/// <summary>
/// Una factura (o cargo) con saldo del cliente en la foto: DueDate = el que vale (Teikem para las conciliadas; QuickBooks para las externas), los dos vencimientos y si
/// difieren, días de vencida (sin gracia), saldo, origen (MATCHED | EXTERNAL), la factura de Teikem, términos de QuickBooks, P. O. e Immediate (término inmediato).
/// </summary>
public sealed record ArClientInvoiceDto(string? DocNumber, string ItemType, DateOnly DocDate, DateOnly? DueDate, DateOnly? DueDateQuickBooks, DateOnly? DueDateTeikem,
    bool DueDateDiff, int DaysOverdue, decimal OpenBalance, string Origin, Guid? InvoicePublicId, string? Terms, string? PoNumber, bool Immediate);

/// <summary>Un crédito a favor del cliente en la foto (Amount positivo).</summary>
public sealed record ArClientCreditDto(string ItemType, string? DocNumber, DateOnly DocDate, decimal Amount);

/// <summary>Factura de Teikem fuera del reporte: Reason TO_CONFIRM (por confirmar), NOT_EXPORTED (sin pasar a QuickBooks) o AFTER_CUTOFF (pasada después del corte).</summary>
public sealed record ArPendingInvoiceDto(Guid InvoicePublicId, string InvoiceNumber, Guid ClientPublicId, string ClientName, DateOnly? IssueDate, DateOnly? DueDate,
    decimal Total, DateTime? QuickBooksAt, string? CollectionState, DateTime? CollectionAtUtc, string Reason);

/// <summary>
/// El bloqueo por vencido para este cliente: modo de la compañía, del cliente (INHERIT | WARN | BLOCK | NEVER) y el efectivo; los ajustes; el vencido que cuenta (con
/// gracia, menos créditos; 0 si no llega al mínimo), días de la más vieja, si el dato está desactualizado, la decisión frente a una orden nueva (NONE | WARN | BLOCK), el
/// mensaje exacto y si quien pregunta puede autorizarlo (orders.overdue_override).
/// </summary>
public sealed record ArGuardDto(string CompanyMode, string ClientMode, string EffectiveMode, int GraceDays, int GraceDaysImmediate, decimal MinAmount, int MaxStaleDays,
    decimal OverdueCounted, int? OldestOverdueDays, bool Stale, string Decision, string? Message, bool CanOverride);

/// <summary>
/// Cuentas por cobrar de un cliente (ficha, asistente de la orden y detalle del informe): la foto, saldo abierto, por vencer, vencido (sin gracia), créditos, neto,
/// antigüedad, días de la más vieja, el bloqueo, sus facturas con saldo, sus créditos y sus facturas de Teikem fuera del reporte (Pending).
/// </summary>
public sealed record ClientReceivableDto(Guid ClientPublicId, string ClientCode, string ClientName, ArSnapshotDto Snapshot, decimal OpenTotal, decimal NotYetDue,
    decimal Overdue, decimal Credits, decimal NetBalance, ArAgingDto Aging, int? OldestOverdueDays, ArGuardDto Guard, IReadOnlyList<ArClientInvoiceDto> Invoices,
    IReadOnlyList<ArClientCreditDto> CreditItems, IReadOnlyList<ArPendingInvoiceDto> Pending)
{
    /// <summary>Lote 258: la promesa de pago vigente del cliente (null = no tiene): mientras cubra la orden, el bloqueo no aplica.</summary>
    public ClientOverdueAuthorizationDto? ActiveAuthorization { get; init; }

    /// <summary>Lote 258: el tope de autorización del usuario conectado (null = sin tope).</summary>
    public decimal? MyLimit { get; init; }
}

/// <summary>Listas pendientes de la compañía: por confirmar, nombres externos sin emparejar (de la foto vigente) y facturas sin pasar a QuickBooks o posteriores al corte.</summary>
public sealed record ArPendingDto(ArSnapshotDto Snapshot, IReadOnlyList<ArPendingInvoiceDto> ToConfirm, IReadOnlyList<ArUnmatchedNameDto> Unmatched,
    IReadOnlyList<ArPendingInvoiceDto> NotInQuickBooks);

/// <summary>
/// Lote 257 — el vencido frente a una orden de venta (availability y la respuesta de solicitar): Decision NONE | WARN | BLOCK, el vencido que cuenta, días de la más
/// vieja, el mensaje exacto, si el dato de cobros está desactualizado (Stale), si se autorizó (Overridden, con orders.overdue_override) y la fecha de corte.
/// </summary>
public sealed record SalesOverdueDto(string Decision, decimal Overdue, int? OldestDays, string? Message, bool Stale, bool Overridden, DateOnly? CutoffDate)
{
    /// <summary>
    /// Lote 258: una promesa de pago vigente del cliente cubre esta orden: el bloqueo no aplica (Decision pasa a WARN) y, al solicitar, la orden consume la promesa.
    /// </summary>
    public bool CoveredByAuthorization { get; init; }

    /// <summary>Lote 258: la promesa de pago vigente del cliente (la cubra o no).</summary>
    public Guid? AuthorizationPublicId { get; init; }

    /// <summary>Lote 258: con Decision BLOCK, si se puede pedir autorización (orden en borrador, no es adición y sin solicitud pendiente).</summary>
    public bool CanRequestAuthorization { get; init; }

    /// <summary>Lote 258: la solicitud de autorización pendiente de la orden (si hay).</summary>
    public Guid? PendingRequestId { get; init; }
}
