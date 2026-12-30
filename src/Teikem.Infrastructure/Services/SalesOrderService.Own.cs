using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-15 (requerimiento 10 del plan de ventas y rutas) — «Mis pedidos» de la app del vendedor: el DUEÑO de la orden (quien la capturó, RequestedBy) la
/// cambia y la borra mientras no se haya recolectado, sin sales.modify ni sales.cancel (regla de propiedad; ver <see cref="SalesOwnOrderRules"/>).
/// - Borrar un borrador sin productos lo borra (como DELETE del Lote 239); con productos (o con historial de autorización) queda «Cancelada» con el comentario de
///   descarte. Borrar una solicitada la CANCELA con la regla de siempre (<see cref="CancelAsync"/>: libera la reserva, retira la modificación y la autorización
///   pendientes; 422 si se despachó algo entre medio).
/// - Cambiar una solicitada es una modificación del Lote 249 (SalesOrderChangeService.CreateOwnAsync); cambiar un borrador es su PATCH de siempre.
/// </summary>
public sealed partial class SalesOrderService
{
    /// <summary>Los hechos de la orden frente a quien pregunta y la decisión; 404 si la orden no es de la compañía.</summary>
    private async Task<(SalesOrder Order, SalesOwnOrderFacts Facts, SalesOwnOrderDecision Decision)> OwnDecisionAsync(Guid publicId, CancellationToken ct)
    {
        var order = await db.Set<SalesOrder>().AsNoTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct) ?? throw NotFound();
        var code = (await StatusMapAsync(ct))[order.StatusCodeId].Code;
        var batchStatuses = await db.Set<PickBatch>().AsNoTracking().Where(b => b.SalesOrderId == order.SalesOrderId && b.IsActive)
            .Select(b => db.StatusCodes.Where(s => s.StatusCodeId == b.StatusCodeId).Select(s => s.InternalCode).FirstOrDefault() ?? string.Empty)
            .ToListAsync(ct);
        // la del vencido (borrador bloqueado); la del cambio de término de pago no bloquea cambiar ni borrar la orden solicitada (2026-12-15)
        var awaiting = await db.Set<SalesOrderAuthRequest>().AsNoTracking()
            .AnyAsync(r => r.SalesOrderId == order.SalesOrderId && r.Kind == SalesAuthCodes.KindOverdue && r.Status == SalesAuthCodes.Pending, ct);
        var pendingChange = await db.Set<SalesOrderChange>().AsNoTracking().AnyAsync(c => c.SalesOrderId == order.SalesOrderId && c.IsPending, ct);
        var facts = new SalesOwnOrderFacts(code,
            IsOwner: tenant.UserId is int me && (order.RequestedBy == me || order.CreatedBy == me),   // quien la capturó (en la app, en la web o sin conexión)
            Collected: SalesOwnOrderRules.IsCollected(code, order.Lines.Select(l => l.QtyShipped), batchStatuses),
            Billed: order.ShippingInvoiced || order.Lines.Any(l => l.QtyInvoiced > 0m),
            AwaitingAuthorization: awaiting,
            HasPendingChange: pendingChange);
        return (order, facts, SalesOwnOrderRules.Evaluate(facts));
    }

    /// <summary>El motivo como excepción: «no es suyo» = 403; cambio esperando aprobación o autorización pendiente = 409; lo demás (recolectado, facturado, cancelado) = 422.</summary>
    private static TeikemException OwnBlocked(string? reason) => reason switch
    {
        SalesOwnOrderRules.NotOwner => new ForbiddenException(SalesOwnOrderRules.NotOwner),
        SalesOwnOrderRules.PendingChange or SalesAuthRules.LockedMessage => new ConflictException(reason),
        _ => new StatusRuleException(reason ?? SalesOwnOrderRules.Collected),
    };

    /// <summary>
    /// GET own-options: si es el dueño, qué hace «Borrar» y «Editar» (o por qué no), quien autorizó el pedido en el cliente, las líneas vivas con su paquete y el
    /// RowVersion (para que el cambio responda 409 si la orden cambió mientras se editaba).
    /// </summary>
    public async Task<SalesOwnOrderOptionsDto> OwnOptionsAsync(Guid publicId, CancellationToken ct)
    {
        await EnsureVisibleAsync(publicId, ct);   // 2026-12-30: 404 si es de otro vendedor y no la puede ver (como el GET)
        var (order, facts, d) = await OwnDecisionAsync(publicId, ct);
        // sin las quitadas (pedido 0, cerradas) ni, 2026-12-15 (requerimiento 9), las que están TODAS por confirmar: esas se confirman o descartan aparte
        var live = order.Lines.Where(l => l.QtyOrdered > 0m).OrderBy(l => l.LineNo).ToList();
        var productIds = live.Select(l => l.ProductId).Distinct().ToList();
        var products = await db.Set<Product>().AsNoTracking().Where(p => productIds.Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, ct);
        var resolved = await PriceListQueries.ResolveAsync(db, products.Values, order.ClientId, clock.Today, ct);   // 2026-12-30: la regla de paquete va con el precio de hoy
        var liveIds = live.Select(l => l.SalesOrderLineId).ToList();
        var kitLines = await db.Set<SalesOrderLineComponent>().AsNoTracking().Where(c => liveIds.Contains(c.SalesOrderLineId))
            .Select(c => c.SalesOrderLineId).Distinct().ToListAsync(ct);
        var lines = live.Select(l =>
        {
            var p = products.GetValueOrDefault(l.ProductId);
            return new SalesOwnLineDto(l.SalesOrderLineId, l.LineNo, p?.Sku ?? string.Empty, p?.Name ?? string.Empty, l.QtyOrdered, l.UnitPrice, kitLines.Contains(l.SalesOrderLineId),
                PackPriceRules.LineSalePackQty(l.PackOnly, l.PackQty, resolved.GetValueOrDefault(l.ProductId)), l.DiscountAmount, l.PackQty, l.PackPrice);
        }).ToList();
        return new SalesOwnOrderOptionsDto(order.PublicId, order.Number, facts.StatusCode, facts.IsOwner, d.Delete, d.Modify, d.DeleteBlockedReason, d.ModifyBlockedReason,
            order.AuthorizedByName, lines, order.RowVersion is { Length: > 0 } rv ? Convert.ToBase64String(rv) : null);
    }

    /// <summary>
    /// POST own-delete: borrador sin productos ni historial de autorización → se BORRA (DELETED); borrador con productos → «Cancelada» con el comentario de descarte
    /// (DISCARDED); solicitada sin recolectar → se CANCELA liberando la reserva (CANCELLED). 403 si no es suyo; 422 recolectado, facturado o cancelado.
    /// </summary>
    public async Task<SalesOwnDeleteResultDto> DeleteOwnAsync(Guid publicId, CancellationToken ct)
    {
        var (order, facts, d) = await OwnDecisionAsync(publicId, ct);
        if (d.Delete is null) throw OwnBlocked(d.DeleteBlockedReason);
        if (facts.StatusCode == SalesOrderStatuses.Draft)
        {
            var hasAuthHistory = await db.Set<SalesOrderAuthRequest>().AsNoTracking().AnyAsync(r => r.SalesOrderId == order.SalesOrderId, ct);
            if (order.Lines.Count == 0 && !hasAuthHistory)
            {
                await DeleteDraftAsync(publicId, ct);
                return new SalesOwnDeleteResultDto(SalesOwnDeleteResults.Deleted, null);
            }
            return new SalesOwnDeleteResultDto(SalesOwnDeleteResults.Discarded, await CancelAsync(publicId, SalesOwnOrderRules.DiscardComment, ct));
        }
        return new SalesOwnDeleteResultDto(SalesOwnDeleteResults.Cancelled, await CancelAsync(publicId, SalesOwnOrderRules.CancelComment, ct));
    }

    /// <summary>
    /// Para SalesOrderChangeService.CreateOwnAsync: la orden es del que pregunta y admite una modificación de su dueño (solicitada, sin recolectar ni facturar ni un
    /// cambio esperando aprobación). Si no: 403 / 409 / 422 con el motivo exacto (un borrador: 422 «siga editándolo en el pedido»).
    /// </summary>
    public async Task EnsureOwnModifiableAsync(Guid publicId, CancellationToken ct)
    {
        var (_, _, d) = await OwnDecisionAsync(publicId, ct);
        if (d.Modify == SalesOwnOrderActions.Modify) return;
        if (d.Modify == SalesOwnOrderActions.EditDraft) throw new StatusRuleException(SalesOwnOrderRules.DraftUsesWizard);
        throw OwnBlocked(d.ModifyBlockedReason);
    }
}
