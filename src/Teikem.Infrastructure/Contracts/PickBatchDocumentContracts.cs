namespace Teikem.Infrastructure.Contracts;

/// <summary>
/// Lote 173 (C1) — «Recolección y empaque» agrupada por DOCUMENTO: Kind = EXIT_NOTICE (aviso de salida), SALES_ORDER (orden de venta) u ORDER (envío ya empacado). Un despacho manual no
/// tiene documento y no sale aquí (se ve en la lista de movimientos). Ordered/Reserved son null en un envío (no tiene «pedido»: solo lo recolectado).
/// </summary>
public sealed record PickDocumentQuery(string? Kind = null, string[]? Status = null, string? Search = null, bool PendingOnly = false, int Skip = 0, int Take = 50);

/// <summary>Un movimiento (una recolección) del documento; GroupNumber = el número de la recolección maestra a la que pertenece (Lote 186), null si es suelta. Se abre con GET /pick-batches/{publicId}.</summary>
public sealed record PickBatchSummaryDto(Guid PublicId, string Number, string StatusCode, string Status, DateTime CollectedAtUtc, string? CollectedBy, decimal TotalQty, string? GroupNumber = null);

/// <summary>
/// Un documento con su avance: Ordered = pedido, Reserved = reservado todavía por sacar, Shipped = sacado; Pending = lo que falta por reservar o sacar (Ordered − Shipped − Reserved, solo si hay pedido).
/// BatchCount y LastCollectedAtUtc cuentan las recolecciones activas (no eliminadas); Batches las trae (la más reciente primero).
/// </summary>
public sealed record PickDocumentDto(string Kind, Guid PublicId, string Number, string? ClientName, string StatusCode, string Status, decimal? Ordered, decimal? Reserved, decimal Shipped,
    int BatchCount, DateTime? LastCollectedAtUtc, IReadOnlyList<PickBatchSummaryDto> Batches,
    Guid? WarehousePublicId = null, IReadOnlyList<PickDocumentLineDto>? Lines = null);

/// <summary>2026-11-11: de dónde sale lo reservado para un renglón: la posición (y el lote, si lo tiene) con su cantidad. Es lo que el documento YA reservó, o sea lo que se debe recolectar.</summary>
public sealed record PickDocumentLocationDto(int BinId, string BinCode, int? LotId, string? LotNumber, DateOnly? ExpiryDate, decimal Quantity);

/// <summary>
/// 2026-11-11: un renglón de lo que hay que recolectar de un documento (aviso de salida u orden de venta). Ordered = pedido (null en la pieza de un kit), Reserved = reservado por sacar, Shipped = sacado;
/// KitSku = el kit al que pertenece la pieza (null si no es de un kit). Locations = dónde está lo reservado.
/// </summary>
public sealed record PickDocumentLineDto(Guid ProductPublicId, string Sku, string ProductName, decimal? Ordered, decimal Reserved, decimal Shipped, string? KitSku, IReadOnlyList<PickDocumentLocationDto> Locations,
    string? TrackingTypeCode = null, Guid? OwnerClientPublicId = null, string? DispatchPackUomName = null, decimal? DispatchPackQty = null);   // 2026-12-30: el empaque de DESPACHO del producto (null = por unidad)

public sealed record PickDocumentPageDto(int Total, int Skip, int Take, IReadOnlyList<PickDocumentDto> Items);
