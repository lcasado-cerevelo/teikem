using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Wms;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-15 (requerimiento 9 del plan de ventas y rutas) — PEDIDOS PARCIALES: confirmar o descartar lo que quedó «por confirmar» en una línea (ver
/// <see cref="SalesPendingConfirmRules"/>). Lo hace el DUEÑO del pedido (quien lo capturó; el controlador pide sales.create) o quien tenga sales.modify; otra persona
/// recibe 403. La ruta de la confirmación la decide <see cref="SalesPendingConfirmRules.RouteOf"/>:
/// <list type="bullet">
/// <item>Borrador: la cantidad pasa a confirmada en la misma línea (sin reservar; se reserva al enviar el pedido).</item>
/// <item>Solicitada sin nada recolectado ni facturado: la misma línea sube y RESERVA lo confirmado (IncreaseAsync, la ruta de modificar línea): faltante = 409 salvo
/// AllowBackorder; crédito excedido = 422 salvo OverrideCredit con orders.credit_override.</item>
/// <item>Con algo recolectado o facturado (o despachada completa): lo confirmado viaja en una orden interna de ADICIÓN (Lote 249, CreateAdditionCoreAsync) que nace
/// solicitada con el precio que ya tenía la línea; la madre no se toca (nada del almacén se reabre).</item>
/// </list>
/// Descartar (con motivo) quita lo por confirmar sin más. Cada confirmación y cada descarte dejan su nota en la bitácora de la orden (cambia PendingConfirmQty).
/// </summary>
public sealed partial class SalesOrderService
{
    /// <summary>403 si quien actúa no es el dueño del pedido (quien lo capturó) y no tiene sales.modify.</summary>
    private async Task EnsurePendingActorAsync(SalesOrder order, CancellationToken ct)
    {
        if (tenant.UserId is int me && (order.RequestedBy == me || order.CreatedBy == me)) return;
        if (await permissions.HasPermissionAsync(PermissionCatalog.SalesModify, ct)) return;
        throw new ForbiddenException(SalesPendingConfirmRules.NotOwner);
    }

    /// <summary>
    /// Confirma lo «por confirmar» de una línea (todo, o la cantidad que diga <paramref name="req"/>). Devuelve la orden (la madre, si fue por adición: la adición sale en
    /// su lista de adiciones). 404 la orden o la línea; 403 sin ser el dueño ni tener sales.modify; 409 si la línea ya no tiene nada por confirmar o falta inventario;
    /// 400 la cantidad; 422 cancelada o crédito excedido.
    /// </summary>
    public async Task<SalesOrderDto> ConfirmPendingAsync(Guid publicId, int lineId, SalesPendingConfirmRequest? req, CancellationToken ct)
    {
        req ??= new SalesPendingConfirmRequest();
        await EnsureVisibleAsync(publicId, ct);
        await EnsureCanEditAsync(publicId, ct);   // 2026-12-30: la de otro vendedor, solo con sales.editothers y firmando
        var peek = await db.Set<SalesOrder>().AsNoTracking().FirstOrDefaultAsync(o => o.PublicId == publicId, ct) ?? throw NotFound();
        await EnsurePendingActorAsync(peek, ct);
        if ((await StatusMapAsync(ct))[peek.StatusCodeId].Code == SalesOrderStatuses.Draft)
            await SalesAuthQueries.EnsureNotAwaitingAsync(db, peek.SalesOrderId, ct);   // Lote 258: el borrador esperando autorización no se edita (409)
        var allowBackorder = req.AllowBackorder == true;
        var overrideCredit = req.OverrideCredit == true;
        await numbers.EnsureAsync(SalesCodes.NumberKind, null, ct);   // por si va en una adición (el contador se asegura fuera de la transacción)
        var creditOverridden = false;
        CreditCheck? overriddenCheck = null;

        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await db.RunInTransactionAsync(async ct2 =>
                {
                    creditOverridden = false;
                    await LockOrderAsync(publicId, ct2);   // cabecera → líneas, como todo escritor de la orden
                    var order = await db.Set<SalesOrder>().AsTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
                    var code = (await StatusMapAsync(ct2))[order.StatusCodeId].Code;
                    var line = order.Lines.FirstOrDefault(l => l.SalesOrderLineId == lineId) ?? throw new NotFoundException("Línea", feminine: true);
                    var product = await db.Set<Product>().AsNoTracking().FirstAsync(p => p.ProductId == line.ProductId, ct2);
                    var route = SalesPendingConfirmRules.RouteOf(code, order.Lines.Any(l => l.QtyShipped > 0m), order.ShippingInvoiced || order.Lines.Any(l => l.QtyInvoiced > 0m));
                    if (route == SalesPendingConfirmRoute.Blocked) throw new StatusRuleException(SalesPendingConfirmRules.OrderCancelled);
                    if (line.QtyPendingConfirm <= 0m) throw new ConflictException(SalesPendingConfirmRules.NothingPending(line.LineNo, product.Sku));
                    var (qty, error) = SalesPendingConfirmRules.Take(req.Quantity, line.QtyPendingConfirm, product.Sku);
                    if (error is not null) throw new ValidationException("quantity", error);
                    // 2026-12-30: confirmar TODO lo pendiente siempre se puede (ya se vendió así); una parte va en múltiplos: los de la copia «solo por paquete» de la línea o, sin
                    // ella, los del precio de hoy para el cliente de la orden
                    if (qty != line.QtyPendingConfirm)
                    {
                        var today = (await PriceListQueries.ResolveAsync(db, new[] { product }, order.ClientId, clock.Today, ct2))[product.ProductId];
                        var salePack = PackPriceRules.LineSalePackQty(line.PackOnly, line.PackQty, today);
                        if (SalesPackRules.ValidateMultiple(qty, salePack > 0m, salePack, product.Sku) is string packError) throw new ValidationException("quantity", packError);
                    }
                    if (qty != decimal.Truncate(qty) && await db.Set<SalesOrderLineComponent>().AsNoTracking().AnyAsync(c => c.SalesOrderLineId == line.SalesOrderLineId, ct2))
                        throw new ValidationException("quantity", SalesRules.KitQuantityWhole(product.Sku));
                    var user = await CurrentUserNameAsync(ct2);

                    if (route == SalesPendingConfirmRoute.Addition)
                    {
                        // ya se recolectó o facturó algo: lo confirmado va en una orden interna de adición (nace solicitada: reserva, backorder y crédito con sus reglas)
                        var additionId = await CreateAdditionCoreAsync(order, new[] { new SalesOrderLineRequest(product.PublicId, qty, line.UnitPrice, line.LotId) },
                            SalesPendingConfirmRules.AdditionNotes(line.LineNo, product.Sku), allowBackorder, overrideCredit, ct2,
                            keptPrices: new Dictionary<int, KeptPrice> { [line.ProductId] = KeptPrice.Of(line) with { Confirmed = true } });   // 2026-12-30: con la copia de su paquete
                        var number = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.PublicId == additionId).Select(o => o.Number).FirstAsync(ct2);
                        line.QtyPendingConfirm -= qty;
                        order.PendingConfirmQty = order.Lines.Sum(l => l.QtyPendingConfirm);
                        db.AuditNote = SalesPendingConfirmRules.ConfirmedAsAdditionNote(user, product.Sku, qty, number);
                        await RefreshStatusAsync(order, SalesPendingConfirmRules.ResolvedComment, ct2);   // ya no queda nada por confirmar: la madre puede quedar despachada
                        await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
                        return;
                    }

                    if (route == SalesPendingConfirmRoute.InPlace)
                        await IncreaseAsync(order, line, qty, allowBackorder, ct2);   // reserva lo confirmado (faltante: 409 o backorder)
                    line.QtyOrdered += qty;
                    line.QtyPendingConfirm -= qty;
                    await RecalculateTaxAsync(order, ct2);   // el total y el impuesto suben con lo confirmado (y la copia de la cabecera)
                    await RecalculateShippingAsync(order, ct2);
                    if (route == SalesPendingConfirmRoute.InPlace)
                    {
                        var (check, _) = await EvaluateCreditAsync(order, ct2);
                        if (!CreditRules.Evaluate(check).Ok)
                        {
                            if (!overrideCredit) throw new CreditExceededException(check, CreditRules.Evaluate(check).Available);
                            await permissions.EnsureAsync(OrderStatusService.CreditOverridePermission, ct2);
                            (creditOverridden, overriddenCheck) = (true, check);
                        }
                    }
                    db.AuditNote = SalesPendingConfirmRules.ConfirmedNote(user, product.Sku, qty);
                    await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
                }, ct);
                break;
            }
            catch (InsufficientStockException) when (attempt < MaxReserveAttempts && db.Database.CurrentTransaction is null)
            {
                db.ChangeTracker.Clear();   // otra venta tomó el saldo: se vuelve a calcular con la foto nueva
            }
        }

        if (creditOverridden && overriddenCheck is not null)
            await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, tenant.TenantId,
                new { action = "credit_override", salesOrder = publicId, limit = overriddenCheck.Limit, exposure = CreditRules.Exposure(overriddenCheck), amount = overriddenCheck.NewAmount }, ct);
        return await GetAsync(publicId, ct);
    }

    /// <summary>
    /// Descarta lo «por confirmar» de una línea (el cliente no lo quiso): todo o la cantidad que diga <paramref name="req"/>, con motivo obligatorio. No toca inventario
    /// (lo por confirmar nunca reservó). Vale en cualquier estatus menos cancelada (también en una despachada: es como se resuelve lo que quedó pendiente).
    /// </summary>
    public async Task<SalesOrderDto> DiscardPendingAsync(Guid publicId, int lineId, SalesPendingDiscardRequest? req, CancellationToken ct)
    {
        req ??= new SalesPendingDiscardRequest();
        var (reason, reasonError) = SalesPendingConfirmRules.NormalizeReason(req.Reason);
        if (reasonError is not null) throw new ValidationException("reason", reasonError);
        await EnsureVisibleAsync(publicId, ct);
        await EnsureCanEditAsync(publicId, ct);   // 2026-12-30: la de otro vendedor, solo con sales.editothers y firmando
        var peek = await db.Set<SalesOrder>().AsNoTracking().FirstOrDefaultAsync(o => o.PublicId == publicId, ct) ?? throw NotFound();
        await EnsurePendingActorAsync(peek, ct);
        if ((await StatusMapAsync(ct))[peek.StatusCodeId].Code == SalesOrderStatuses.Draft)
            await SalesAuthQueries.EnsureNotAwaitingAsync(db, peek.SalesOrderId, ct);

        await db.RunInTransactionAsync(async ct2 =>
        {
            await LockOrderAsync(publicId, ct2);
            var order = await db.Set<SalesOrder>().AsTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
            var code = (await StatusMapAsync(ct2))[order.StatusCodeId].Code;
            if (code == SalesOrderStatuses.Cancelled) throw new StatusRuleException(SalesPendingConfirmRules.OrderCancelled);
            var line = order.Lines.FirstOrDefault(l => l.SalesOrderLineId == lineId) ?? throw new NotFoundException("Línea", feminine: true);
            var sku = await db.Set<Product>().AsNoTracking().Where(p => p.ProductId == line.ProductId).Select(p => p.Sku).FirstAsync(ct2);
            if (line.QtyPendingConfirm <= 0m) throw new ConflictException(SalesPendingConfirmRules.NothingPending(line.LineNo, sku));
            var (qty, error) = SalesPendingConfirmRules.Take(req.Quantity, line.QtyPendingConfirm, sku);
            if (error is not null) throw new ValidationException("quantity", error);
            line.QtyPendingConfirm -= qty;
            if (line.QtyOrdered == 0m && line.QtyPendingConfirm == 0m)
            {
                if (code == SalesOrderStatuses.Draft)
                {
                    // en borrador la línea que quedó en nada se va (el borrador se reemplaza entero al guardar; no tiene reservas ni historial propio)
                    db.Set<SalesOrderLineComponent>().RemoveRange(await db.Set<SalesOrderLineComponent>().AsTracking().Where(c => c.SalesOrderLineId == line.SalesOrderLineId).ToListAsync(ct2));
                    order.Lines.Remove(line);
                    db.Set<SalesOrderLine>().Remove(line);
                }
                else line.IsClosed = true;   // ya solicitada: queda como quitada (pedido 0 y cerrada, nunca DELETE); no sale en el pedido ni en el almacén
            }
            order.PendingConfirmQty = order.Lines.Sum(l => l.QtyPendingConfirm);
            db.AuditNote = SalesPendingConfirmRules.DiscardedNote(await CurrentUserNameAsync(ct2), sku, qty, reason!);
            await RefreshStatusAsync(order, SalesPendingConfirmRules.ResolvedComment, ct2);   // sin nada pendiente, la orden puede quedar despachada (solo solicitada o parcial)
            await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
        }, ct);
        return await GetAsync(publicId, ct);
    }
}
