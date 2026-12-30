namespace Teikem.Infrastructure.Contracts;

// ============================================================================================================================================================
// 2026-12-15 (requerimiento 10) — «Mis pedidos» de la app del vendedor: qué puede hacer el dueño con su pedido (editar, borrar y por qué no), borrar y el
// resultado. Cambiar una orden solicitada usa el mismo SalesOrderChangeRequest de la modificación (Lote 249).
// ============================================================================================================================================================

/// <summary>Una línea viva de la orden para la pantalla de cambio: su paquete de venta si al precio de hoy de ese cliente se vende SOLO por paquete (null = cualquier cantidad).</summary>
public sealed record SalesOwnLineDto(int LineId, int LineNo, string Sku, string Name, decimal QtyOrdered, decimal UnitPrice, bool IsKit, decimal? PackQty);

/// <summary>
/// GET /sales-orders/{id}/own-options. IsOwner = la capturó quien pregunta; DeleteAction = DISCARD | CANCEL | null; ModifyAction = EDIT_DRAFT | MODIFY | null; los
/// motivos exactos cuando no procede; AuthorizedByName = quien autorizó el pedido en el cliente (para prellenar «¿Quién lo pidió?»); las líneas vivas con su paquete.
/// </summary>
public sealed record SalesOwnOrderOptionsDto(Guid OrderPublicId, string Number, string Status, bool IsOwner, string? DeleteAction, string? ModifyAction,
    string? DeleteBlockedReason, string? ModifyBlockedReason, string? AuthorizedByName, IReadOnlyList<SalesOwnLineDto> Lines, string? RowVersion);

/// <summary>POST /sales-orders/{id}/own-delete: Result = DELETED (borrador vacío borrado; Order null) | DISCARDED (borrador cancelado) | CANCELLED (solicitada cancelada).</summary>
public sealed record SalesOwnDeleteResultDto(string Result, SalesOrderDto? Order);
