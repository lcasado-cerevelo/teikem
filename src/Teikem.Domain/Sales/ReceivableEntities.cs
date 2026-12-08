using Teikem.Domain.Common;

namespace Teikem.Domain.Sales;

/// <summary>
/// Lote 257 — un reporte «Facturas abiertas» de QuickBooks CONFIRMADO (la simulación no escribe nada). La foto vigente es el lote activo más reciente; al confirmar otro,
/// los anteriores quedan inactivos y se conservan (el mismo archivo otra vez —misma huella SHA-256— reemplaza su propio lote: sus filas se sustituyen). Guarda quién
/// confirmó, cuándo, la fecha de corte y los conteos y totales de ese momento. Nunca DELETE.
/// </summary>
[AuditEntity(ArCodes.EntityType)]
public class ArImportBatch : ITenantScoped, ISoftDeletable
{
    public int ArImportBatchId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string Sha256 { get; set; } = string.Empty;
    public DateOnly CutoffDate { get; set; }
    public DateTime ImportedAtUtc { get; set; }
    public int? ImportedBy { get; set; }
    public int ItemCount { get; set; }
    public int MatchedCount { get; set; }
    public int ExternalCount { get; set; }
    public int UnmatchedCount { get; set; }
    public int ToConfirmCount { get; set; }
    public int MarkedPaidCount { get; set; }
    public int CreditCount { get; set; }
    public decimal TotalOpen { get; set; }
    public decimal TotalOverdue { get; set; }
    public decimal TotalCredits { get; set; }
    public decimal? ReportTotal { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime? ReplacedAtUtc { get; set; }
}

/// <summary>
/// Lote 257 — una fila con saldo del reporte confirmado: factura (conciliada con una de Teikem, externa o sin emparejar) o crédito a favor del cliente (pago sin aplicar,
/// nota de crédito, asiento: saldo negativo). DueDate = el de QuickBooks; DueDateTeikem = el de la factura de Teikem conciliada (prevalece) y DueDateDiff si difieren.
/// Registro de alto volumen: sin bitácora propia (la llevan el lote y las facturas).
/// </summary>
public class ArOpenItem : ITenantScoped
{
    public int ArOpenItemId { get; set; }
    public int TenantId { get; set; }
    public int ArImportBatchId { get; set; }
    public int SourceLine { get; set; }
    public string ItemType { get; set; } = ArCodes.ItemInvoice;
    public string? DocNumber { get; set; }
    public DateOnly DocDate { get; set; }
    public DateOnly? DueDate { get; set; }
    public string NameRaw { get; set; } = string.Empty;
    public int? ClientId { get; set; }
    public string? TermsRaw { get; set; }
    public string? PoNumber { get; set; }
    public int? AgingDays { get; set; }
    public decimal OpenBalance { get; set; }
    public int? InvoiceId { get; set; }
    public string Origin { get; set; } = ArCodes.OriginUnmatched;
    public DateOnly? DueDateTeikem { get; set; }
    public bool DueDateDiff { get; set; }
}

/// <summary>
/// Lote 257 — historial de cobro de una factura de Teikem: cada cambio de Invoice.CollectionState (de → a) con el lote que lo causó, la nota, cuándo y quién. Un conflicto
/// (Teikem la tenía pagada y QuickBooks abierta) deja aquí las dos versiones. Nunca DELETE.
/// </summary>
[AuditEntity(ArCodes.EntityType)]
public class ArInvoiceEvent : ITenantScoped
{
    public int ArInvoiceEventId { get; set; }
    public int TenantId { get; set; }
    public int InvoiceId { get; set; }
    public string? FromState { get; set; }
    public string ToState { get; set; } = ArCodes.StateOpen;
    public int? ArImportBatchId { get; set; }
    public string? Note { get; set; }
    public DateTime AtUtc { get; set; }
    public int? By { get; set; }
}
