namespace Teikem.Infrastructure.Contracts;

// ============================================================================================================================================================
// 2026-12-15 (requerimiento 10) — «Mis pedidos» de la app del vendedor: qué puede hacer el dueño con su pedido (editar, borrar y por qué no), borrar y el
// resultado. Cambiar una orden solicitada usa el mismo SalesOrderChangeRequest de la modificación (Lote 249).
// ============================================================================================================================================================

/// <summary>Una línea viva de la orden para la pantalla de cambio: su paquete de venta si se vende SOLO por paquete: el de la oferta con que se vendió (su copia) o el del precio de hoy de ese cliente (null = cualquier cantidad).</summary>
public sealed record SalesOwnLineDto(int LineId, int LineNo, string Sku, string Name, decimal QtyOrdered, decimal UnitPrice, bool IsKit, decimal? PackQty,
    // 2026-12-30: el descuento por paquete que lleva la línea y la copia del paquete de la oferta con que se recalcula al cambiar la cantidad (null = sin precio por paquete)
    decimal DiscountAmount = 0m, decimal? OfferPackQty = null, decimal? OfferPackPrice = null);

/// <summary>
/// GET /sales-orders/{id}/own-options. IsOwner = la capturó quien pregunta; DeleteAction = DISCARD | CANCEL | null; ModifyAction = EDIT_DRAFT | MODIFY | null; los
/// motivos exactos cuando no procede; AuthorizedByName = quien autorizó el pedido en el cliente (para prellenar «¿Quién lo pidió?»); las líneas vivas con su paquete.
/// </summary>
public sealed record SalesOwnOrderOptionsDto(Guid OrderPublicId, string Number, string Status, bool IsOwner, string? DeleteAction, string? ModifyAction,
    string? DeleteBlockedReason, string? ModifyBlockedReason, string? AuthorizedByName, IReadOnlyList<SalesOwnLineDto> Lines, string? RowVersion);

/// <summary>POST /sales-orders/{id}/own-delete: Result = DELETED (borrador vacío borrado; Order null) | DISCARDED (borrador cancelado) | CANCELLED (solicitada cancelada).</summary>
public sealed record SalesOwnDeleteResultDto(string Result, SalesOrderDto? Order);
