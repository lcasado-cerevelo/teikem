using Teikem.Domain.Catalogs;
using Teikem.Domain.Common;

namespace Teikem.Domain.Wms;

/// <summary>Lote 170 (A5): contador y patrón del número del aviso de llegada (por compañía, ClientId NULL).</summary>
public static class AsnCodes
{
    public const string NumberKind = "ASN";
    public const string NumberPattern = "LLE-#####";
}

/// <summary>
/// Lote 6 — Aviso de llegada (ASN): de un cliente 3PL (ClientId) o nacido de una PO (PurchaseOrderId), nunca ambos
/// (CK_Asn_Origin). Un solo recibo activo por ASN (UX_Receipt_Asn, D6).
/// </summary>
[AuditEntity(Constants.EntityTypes.Asn)]
public class Asn : ITenantScoped, ISoftDeletable, IHasStatus
{
    public int AsnId { get; set; }
    public int TenantId { get; set; }
    /// <summary>Lote 170 (A5): número del aviso de llegada, LLE-##### por compañía (contador ASN). Único por compañía.</summary>
    public string Number { get; set; } = string.Empty;
    public int WarehouseId { get; set; }
    public int? ClientId { get; set; }
    public int? PurchaseOrderId { get; set; }
    public string? Reference { get; set; }
    public DateOnly? ExpectedDate { get; set; }
    public int StatusCodeId { get; set; }
    public bool IsActive { get; set; } = true;
    [NotAudited] public DateTime CreatedAtUtc { get; set; }
    public int? CreatedBy { get; set; }
    /// <summary>Lote 171 (B2): a quién se le asignó recibirlo (NULL = sin asignar; lo puede tomar cualquiera con permiso de recibir).</summary>
    public int? AssignedToUserId { get; set; }

    public ICollection<AsnLine> Lines { get; set; } = new List<AsnLine>();
}

/// <summary>Línea del ASN (con la línea de PO de origen si nació de una compra). Sin TenantId: por su ASN filtrado.</summary>
[AuditEntity(Constants.EntityTypes.Asn)]
public class AsnLine
{
    public int AsnLineId { get; set; }
    public int AsnId { get; set; }
    public int ProductId { get; set; }
    public decimal ExpectedQty { get; set; }
    public string? LotNumber { get; set; }
    public int? PurchaseOrderLineId { get; set; }
    /// <summary>Lote 147: precio unitario opcional del aviso (solo avisos de un cliente; en uno de una PO manda el costo de la orden). Alimenta la capa de costo al recibir.</summary>
    public decimal? UnitPrice { get; set; }
    /// <summary>Lote 157: vencimiento del lote que llega (solo con número de lote en un producto por lote). Al recibir, el lote nace con esta fecha.</summary>
    public DateOnly? ExpiryDate { get; set; }
}

/// <summary>
/// Recibo REC-#####: EXPECTED → RECEIVING ↔ DISCREPANCY → RECEIVED / RECEIVED_VARIANCE (confirmación completa, D5) → PUTAWAY
/// (Lote 13). ReceivedAtUtc = fecha EFECTIVA de recepción (Lote 269: la del documento; el momento real va en ConfirmedAtUtc), insumo
/// de Contabilización de compras (Lote 10), capas de costo y análisis. Un recibo confirmado
/// queda congelado: ya está en el ledger. Lote 13: posición de recepción por defecto (DefaultStagingBinId, del mismo almacén
/// por la FK compuesta), transporte (Carrier) y referencia (Reference) del encabezado.
/// </summary>
[AuditEntity(Constants.EntityTypes.Receipt)]
public class ReceiptHeader : ITenantScoped, ISoftDeletable, IHasStatus
{
    public int ReceiptHeaderId { get; set; }
    [NotAudited] public Guid PublicId { get; set; }
    public int TenantId { get; set; }
    public int WarehouseId { get; set; }
    public int? AsnId { get; set; }
    public int? DockId { get; set; }
    public int? DefaultStagingBinId { get; set; }
    public string? Carrier { get; set; }
    public string? Reference { get; set; }
    public int ReceiptTypeLookupId { get; set; }
    public string Number { get; set; } = string.Empty;
    public int StatusCodeId { get; set; }
    public DateTime? ReceivedAtUtc { get; set; }
    public int? ReceivedBy { get; set; }
    public bool IsActive { get; set; } = true;
    [NotAudited] public DateTime CreatedAtUtc { get; set; }
    public int? CreatedBy { get; set; }
    [NotAudited] public byte[]? RowVersion { get; set; }
    /// <summary>
    /// Lote 16: copia del modo de recepción con que se abrió el recibo (LookupCode 'ReceivingMode'); cambiar el del almacén
    /// no lo toca (D2). NULL = PUTAWAY.
    /// </summary>
    public int? ReceivingModeLookupId { get; set; }
    /// <summary>Lote 81: la devolución de venta que originó este recibo (tipo RETURN); NULL en los demás.</summary>
    public int? SalesReturnId { get; set; }
    /// <summary>Lote 182 (C4): la recepción maestra (varios documentos del mismo dueño que llegan juntos) a la que pertenece este recibo; NULL = recibo suelto.</summary>
    public int? ReceiptGroupId { get; set; }
    /// <summary>
    /// Lote 269: la FECHA DEL DOCUMENTO elegida (día de la compañía). NULL = «el día en que se confirme» (como antes del lote). Al confirmar queda fija (??= hoy) y
    /// ReceivedAtUtc pasa a ser el instante efectivo de esa fecha (ahora si es hoy; 23:59:59 locales si es anterior, ReceiptDateRules.EffectiveInstant).
    /// </summary>
    public DateOnly? ReceivedDate { get; set; }
    /// <summary>Lote 269: el momento REAL de la confirmación (ReceivedAtUtc es la fecha efectiva). En los recibos de antes del lote se respaldó con ReceivedAtUtc.</summary>
    public DateTime? ConfirmedAtUtc { get; set; }

    public StatusCode? Status { get; set; }
    public ICollection<ReceiptLine> Lines { get; set; } = new List<ReceiptLine>();
}

/// <summary>
/// Línea del recibo. ReceivedQty arranca igual a ExpectedQty (R8). AdjustmentTxnId enlaza el ADJUSTMENT RECEIPT_VARIANCE de
/// la diferencia (D4). Sin TenantId: por su recibo filtrado.
/// </summary>
[AuditEntity(Constants.EntityTypes.Receipt)]
public class ReceiptLine
{
    public int ReceiptLineId { get; set; }
    public int ReceiptHeaderId { get; set; }
    public int? AsnLineId { get; set; }
    public int ProductId { get; set; }
    public int? LotId { get; set; }
    public int? SerialId { get; set; }
    public decimal ReceivedQty { get; set; }
    public decimal? ExpectedQty { get; set; }
    public string? SerialNumbersJson { get; set; }
    public int? StagingBinId { get; set; }
    public long? AdjustmentTxnId { get; set; }
    /// <summary>
    /// Lote 16: posición destino de la línea (de guardado: nunca STAGING ni CROSSDOCK; mismo almacén, lo garantiza el
    /// servicio). En un recibo directo la línea entra ahí al confirmar; en uno con acomodo es el destino de su tarea.
    /// </summary>
    public int? TargetBinId { get; set; }
    /// <summary>
    /// 2026-10-08 — de lo recibido (ReceivedQty), las unidades que vinieron dañadas. Causa (catálogo DamageCause), comentario y posición donde se dejan
    /// (null = cuarentena si existe; si no, donde aterrizó la línea) o DamageDiscard = se desechan de una vez. Al confirmar se crea el reporte
    /// (DamageReportId) y las unidades salen de lo "bueno": la tarea de acomodo y el inventario disponible no las cuentan.
    /// </summary>
    public decimal DamagedQty { get; set; }
    public int? DamageCauseLookupId { get; set; }
    public string? DamageNote { get; set; }
    public int? DamageBinId { get; set; }
    public bool DamageDiscard { get; set; }
    /// <summary>A dónde va lo dañado si se le da salida de una vez (LookupCode 'DamageFinalDestination'); null = tirado.</summary>
    public int? DamageFinalDestinationLookupId { get; set; }
    public int? DamageReportId { get; set; }
    /// <summary>Lote 147: capa de costo — costo unitario congelado al confirmar el recibo (null = sin costo) y su origen (<see cref="CostSources"/>).</summary>
    public decimal? UnitCost { get; set; }
    public string? CostSource { get; set; }
    /// <summary>Lote 174 (C2): lo ya asentado en el inventario por tandas (confirmaciones parciales); lo que queda por asentar es ReceivedQty - PostedQty.</summary>
    public decimal PostedQty { get; set; }
    /// <summary>Lote 187: de DamagedQty, las unidades que ya tienen su reporte DAN (el daño se reporta en la tanda que recibe las unidades dañadas); el resto se reporta en la siguiente tanda o al cerrar.</summary>
    public decimal DamageReportedQty { get; set; }
}

/// <summary>
/// Lote 174 (C2) — una tanda de un recibo: confirmación parcial de lo recibido hasta ese momento (el camión que llega por partes).
/// Asienta en el inventario lo recibido y aún no asentado, crea su acomodo y deja el recibo abierto; la confirmación final cierra el resto.
/// Sin TenantId propio en la consulta: se filtra por su recibo (que sí es del tenant).
/// </summary>
public class ReceiptBatch
{
    public int ReceiptBatchId { get; set; }
    public int ReceiptHeaderId { get; set; }
    /// <summary>Consecutivo dentro del recibo (1, 2, 3…).</summary>
    public int BatchNumber { get; set; }
    public DateTime ConfirmedAtUtc { get; set; }
    public int? ConfirmedBy { get; set; }
    public string? Comment { get; set; }
    /// <summary>Líneas distintas y unidades que entraron en la tanda.</summary>
    public int LineCount { get; set; }
    public decimal UnitCount { get; set; }
    /// <summary>Lote 175: id del envío del aparato (cola) que originó la tanda; hace el reintento idempotente. NULL = tanda de la web.</summary>
    public Guid? ClientKey { get; set; }
}
