using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Wms;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 58 (P4, S1) — solicitar la orden de venta: VALIDAR Y RESERVAR en la misma transacción, con el candado del ledger (dos vendedores no pueden
/// vender lo mismo a la vez); disponibilidad, faltante y backorder; crédito del cliente; cancelar libera EXACTAMENTE lo reservado; modificar una línea
/// de una orden solicitada reajusta su reserva.
/// - «Disponible para vender» = en mano − reservado en posiciones activas SIN cuarentena, cross-dock ni renta, del almacén de la orden (y del lote, si
///   la línea pide uno); el mismo orden de rotación (FEFO/FIFO) que la recolección.
/// - Falta inventario: 409 insufficient_stock con «pedido / disponible / faltante» por línea y NO se reserva nada. Con AllowBackorder se reserva lo
///   disponible y lo demás queda en QtyBackordered.
/// - Una carrera entre vendedores la resuelve el ledger al reservar (vuelve a verificar con el saldo bloqueado): se reintenta con la foto nueva.
/// </summary>
public sealed partial class SalesOrderService
{
    private const int MaxReserveAttempts = 3;

    private sealed record Want(int LineId, int ProductId, int? LotId, decimal Quantity);
    /// <summary>Lote 69: de qué producto sale cada porción (el de la línea o, en una línea de kit, un componente).</summary>
    private sealed record LineAllocation(int ProductId, int BinId, int? LotId, decimal Quantity);
    private sealed record Availability(IReadOnlyList<LineAllocation> Allocations, decimal Allocated, decimal Available, decimal Shortage);

    // ---------------------------------------------------------------- comprobación (no guarda)

    /// <summary>Qué pasaría si la orden en borrador se solicitara hoy: pedido / disponible / faltante por línea y el estado del crédito.</summary>
    public async Task<SalesAvailabilityDto> CheckAsync(Guid publicId, CancellationToken ct)
    {
        var order = await db.Set<SalesOrder>().AsNoTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct) ?? throw NotFound();
        var code = (await StatusMapAsync(ct))[order.StatusCodeId].Code;
        if (code != SalesOrderStatuses.Draft) throw new StatusRuleException(SalesRules.OnlyDraftRequestable);
        var wants = order.Lines.OrderBy(l => l.LineNo).Select(l => new Want(l.SalesOrderLineId, l.ProductId, l.LotId, l.QtyOrdered)).ToList();
        var plan = await PlanAsync(order.WarehouseId, wants, ct);
        var products = await db.Set<Product>().AsNoTracking().Where(p => wants.Select(w => w.ProductId).Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, ct);
        var lines = order.Lines.OrderBy(l => l.LineNo).Select(l =>
        {
            var a = plan[l.SalesOrderLineId];
            var p = products[l.ProductId];
            return new SalesAvailabilityLineDto(l.LineNo, p.PublicId, p.Sku, p.Name, l.QtyOrdered, a.Available, a.Shortage);
        }).ToList();
        var (_, credit) = await EvaluateCreditAsync(order, ct);
        var overdue = order.ParentSalesOrderId is null
            ? await DecorateOverdueAsync(order, (await ReceivableQueries.EvaluateAsync(db, clock.Today, order.TenantId, order.ClientId, full: false, ct)).ToSalesDto(), ct)
            : null;   // Lote 257: el vencido del cliente (la adición de una orden ya solicitada no se detiene); Lote 258: la promesa de pago y la solicitud pendiente
        return new SalesAvailabilityDto(lines, lines.Any(l => l.Shortage > 0m), credit, overdue);
    }

    // ---------------------------------------------------------------- solicitar

    /// <param name="submittedWithAuth">Lote 223: cómo se reautenticó el vendedor (BIOMETRIC / PASSWORD) cuando la solicitud viene de «Enviar pedido»; null = solicitar de siempre.</param>
    /// <param name="approval">
    /// Lote 258: la orden se solicita porque alguien AUTORIZÓ su solicitud de autorización por vencido: el bloqueo no la detiene (el permiso y el tope ya los revisó
    /// el servicio de autorizaciones), el historial dice «Vencido autorizado por … (solicitado por …)» y la marca de la solicitud (APPROVED), la promesa de pago y el
    /// aviso al vendedor se escriben DENTRO de la transacción de solicitar: si falta inventario o el crédito no alcanza, no se escribe nada y la solicitud sigue pendiente.
    /// </param>
    /// <remarks>
    /// 2026-12-30: la orden de otro vendedor solo la solicita quien tiene sales.editothers y la firmó (<see cref="EnsureCanEditAsync"/>). No se revisa al autorizarse una
    /// solicitud (approval) ni dentro de la transacción de quien llama (la adición: la orden madre ya se revisó y la hija es de quien la crea).
    /// </remarks>
    public async Task<SalesOrderDto> RequestAsync(Guid publicId, SalesOrderRequestRequest? req, CancellationToken ct, string? submittedWithAuth = null, SalesAuthApproval? approval = null)
    {
        if (approval is null && db.Database.CurrentTransaction is null) await EnsureCanEditAsync(publicId, ct);
        req ??= new SalesOrderRequestRequest();
        var allowBackorder = req.AllowBackorder == true;
        var peek = await db.Set<SalesOrder>().AsNoTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct) ?? throw NotFound();
        if ((await StatusMapAsync(ct))[peek.StatusCodeId].Code != SalesOrderStatuses.Draft) throw new StatusRuleException(SalesRules.OnlyDraftRequestable);
        if (peek.Lines.Count == 0) throw new Exceptions.ValidationException("lines", SalesRules.LinesRequired);   // Lote 223: un borrador del pedido guiado puede no tener productos aún
        // 2026-12-15 (requerimiento 9): se procesa lo confirmado; si todo está por confirmar no hay nada que enviar
        if (peek.Lines.All(l => l.QtyOrdered <= 0m)) throw new Exceptions.ValidationException("lines", SalesPendingConfirmRules.NothingConfirmed);
        var client = await db.Set<Client>().AsNoTracking().FirstAsync(c => c.ClientId == peek.ClientId, ct);
        if (!client.IsActive) throw new StatusRuleException(SalesRules.ClientInactive);
        var warehouse = await db.Set<Warehouse>().AsNoTracking().FirstAsync(w => w.WarehouseId == peek.WarehouseId, ct);
        if (!warehouse.IsActive) throw new StatusRuleException(SalesRules.WarehouseInactive);
        // Lote 222: un cliente suspendido (p. ej. un prospecto rechazado) no compra; un prospecto sí (la orden queda esperando su aprobación); la firma que exige el cliente
        var clientStatus = await db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == client.StatusCodeId).Select(s => s.InternalCode).FirstOrDefaultAsync(ct);
        if (clientStatus == ClientStatuses.Suspended) throw new StatusRuleException(SalesOrderExtraRules.ClientSuspended);
        // Lote 249: la orden interna de adición no lleva firma del cliente (la autorización queda en la modificación de la orden madre)
        if (peek.ParentSalesOrderId is null && SalesOrderExtraRules.MissingRequiredSignature(client.RequireOrderSignature, peek.AuthorizedByName, peek.SignatureFileId))
            throw new Exceptions.ValidationException("signature", SalesOrderExtraRules.SignatureRequired);

        // Lote 258: con una solicitud de autorización pendiente la orden no se solicita por aquí (la solicita sola quien la autorice): si el cliente sigue bloqueado,
        // el 422 de siempre con la solicitud pendiente (pendingRequestId); si no, 409 (hay que retirar la solicitud)
        var pendingAuth = approval is null && peek.ParentSalesOrderId is null ? await SalesAuthQueries.PendingAsync(db, peek.SalesOrderId, ct) : null;
        if (pendingAuth is not null)
        {
            var e = await ReceivableQueries.EvaluateAsync(db, clock.Today, peek.TenantId, peek.ClientId, full: false, ct);
            if (e.Decision == ArCodes.DecisionBlock && req.OverrideOverdue != true)
                throw new OverdueBlockedException(e.OverdueCounted, e.OldestDays ?? 0, new OverdueBlockExtras(false, pendingAuth.PublicId));
            throw new ConflictException(SalesAuthRules.LockedMessage);
        }

        // crédito: excedido = 409 con el aviso; con OverrideCredit y el permiso se autoriza y queda en el historial y en la bitácora de seguridad
        var (check, _) = await EvaluateCreditAsync(peek, ct);
        string? comment = string.IsNullOrWhiteSpace(req.Comment) ? null : req.Comment.Trim();
        var overridden = false;
        if (!CreditRules.Evaluate(check).Ok)
        {
            if (req.OverrideCredit != true)
            {
                await NotifyCreditNeededAsync(peek, check, ct);   // lote 66: quien autoriza se entera
                throw new CreditExceededException(check, CreditRules.Evaluate(check).Available);
            }
            await permissions.EnsureAsync(OrderStatusService.CreditOverridePermission, ct);
            overridden = true;
        }

        // Lote 257: facturas vencidas del cliente (foto del último reporte de QuickBooks confirmado). BLOCK = 422 overdue_blocked salvo OverrideOverdue con
        // orders.overdue_override (comentario en el historial y evento de seguridad, como el crédito); WARN = la respuesta trae el aviso y la orden sigue. La orden interna
        // de adición (Lote 249) no se detiene: es parte de una orden ya solicitada.
        // Lote 258: una promesa de pago vigente que cubre la orden hace que el bloqueo no aplique (no se compara con ningún tope: consume la promesa); autorizar con
        // overrideOverdue compara el TOTAL de la orden con el tope de quien autoriza; sin autorizar, el 422 dice si se puede pedir autorización y la promesa que no alcanza.
        ArGuardEvaluation? overdueEval = null;
        var overdueOverridden = false;
        var overdueApproved = false;
        ClientOverdueAuthorization? coveringPromise = null;
        var orderTotal = TotalForAuthorization(peek);
        if (peek.ParentSalesOrderId is null)
        {
            overdueEval = await ReceivableQueries.EvaluateAsync(db, clock.Today, peek.TenantId, peek.ClientId, full: false, ct);
            if (overdueEval.Decision == ArCodes.DecisionBlock)
            {
                if (approval is not null) overdueApproved = true;
                else
                {
                    var promise = await SalesAuthQueries.CurrentPromiseAsync(db, peek.ClientId, clock.Today, ct);
                    if (promise is not null && SalesAuthRules.Covers(promise.IsActive, promise.RevokedAtUtc, promise.ValidUntil, promise.MaxAmount, promise.UsedAmount, clock.Today, orderTotal))
                        coveringPromise = promise;
                    else
                    {
                        if (req.OverrideOverdue != true)
                            throw new OverdueBlockedException(overdueEval.OverdueCounted, overdueEval.OldestDays ?? 0, new OverdueBlockExtras(true, null, promise?.PublicId,
                                promise?.ValidUntil, promise is null ? null : SalesAuthRules.Remaining(promise.MaxAmount, promise.UsedAmount)));
                        await permissions.EnsureAsync(PermissionCatalog.OrdersOverdueOverride, ct);
                        await SalesAuthQueries.EnsureWithinLimitAsync(db, tenant.UserId, OverdueLimitExceededException.KindOrder, orderTotal, ct);
                        overdueOverridden = true;
                    }
                }
            }
        }
        if (overridden || overdueOverridden || overdueApproved || coveringPromise is not null)
        {
            // F4 (H2): plantillas estables (el historial las traduce al mostrarlas); con los dos, el del vencido va como nota del de crédito
            var approver = await CurrentUserNameAsync(ct);
            if (overdueOverridden || overdueApproved)
            {
                var (due, days) = (ReceivableRules.Money(overdueEval!.OverdueCounted), (overdueEval.OldestDays ?? 0).ToString(CultureInfo.InvariantCulture));
                if (overdueApproved)
                {
                    var requester = approval!.RequesterName;
                    comment = comment is null
                        ? string.Format(CultureInfo.InvariantCulture, SalesAuthRules.ApprovedCommentFormat, approver, requester, due, days)
                        : string.Format(CultureInfo.InvariantCulture, SalesAuthRules.ApprovedCommentWithNoteFormat, approver, requester, due, days, comment);
                }
                else
                    comment = comment is null
                        ? string.Format(CultureInfo.InvariantCulture, ReceivableRules.OverrideCommentFormat, approver, due, days)
                        : string.Format(CultureInfo.InvariantCulture, ReceivableRules.OverrideCommentWithNoteFormat, approver, due, days, comment);
            }
            else if (coveringPromise is not null)
            {
                var granter = (await SalesAuthQueries.UserNamesAsync(db, new[] { coveringPromise.GrantedBy }, ct)).GetValueOrDefault(coveringPromise.GrantedBy) ?? string.Empty;
                var (until, used, max) = (SalesAuthRules.IsoDate(coveringPromise.ValidUntil), SalesAuthRules.Money(coveringPromise.UsedAmount + orderTotal),
                    SalesAuthRules.Money(coveringPromise.MaxAmount));
                comment = comment is null
                    ? string.Format(CultureInfo.InvariantCulture, SalesAuthRules.PromiseCommentFormat, granter, until, used, max)
                    : string.Format(CultureInfo.InvariantCulture, SalesAuthRules.PromiseCommentWithNoteFormat, granter, until, used, max, comment);
            }
            if (overridden)
            {
                var (limit, exposure, amount) = (CreditRules.Format(check.Limit ?? 0m), CreditRules.Format(CreditRules.Exposure(check)), CreditRules.Format(check.NewAmount));
                comment = comment is null
                    ? string.Format(CultureInfo.InvariantCulture, OrderStatusService.CreditOverrideCommentFormat, approver, limit, exposure, amount)
                    : string.Format(CultureInfo.InvariantCulture, OrderStatusService.CreditOverrideCommentWithNoteFormat, approver, limit, exposure, amount, comment);
            }
        }

        await EnsureWarehouseDispatchRulesAsync(ct);   // Lote 264: las reglas del aviso al almacén (campana activa, correo al grupo apagado), una vez por compañía
        await EnsurePaymentTermRulesAsync(ct);   // 2026-12-15: las reglas de los avisos del cambio de término de pago, una vez por compañía
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await db.RunInTransactionAsync(async ct2 =>
                {
                    var order = await db.Set<SalesOrder>().AsTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
                    if ((await StatusMapAsync(ct2))[order.StatusCodeId].Code != SalesOrderStatuses.Draft) throw new StatusRuleException(SalesRules.OnlyDraftRequestable);
                    var lines = order.Lines.OrderBy(l => l.LineNo).ToList();
                    var plan = await PlanAsync(order.WarehouseId, lines.Select(l => new Want(l.SalesOrderLineId, l.ProductId, l.LotId, l.QtyOrdered)).ToList(), ct2);
                    await EnsureNoShortageUnlessAllowedAsync(lines, plan, allowBackorder, ct2);

                    var reservations = new List<StockReservation>();
                    foreach (var l in lines)
                    {
                        var a = plan[l.SalesOrderLineId];
                        l.QtyReserved = a.Allocated;
                        l.QtyBackordered = a.Shortage;
                        foreach (var al in a.Allocations)
                        {
                            reservations.Add(new StockReservation(al.ProductId, order.WarehouseId, al.BinId, al.LotId, al.Quantity));
                            db.Set<SalesOrderReservation>().Add(new SalesOrderReservation
                            {
                                TenantId = order.TenantId, SalesOrderLineId = l.SalesOrderLineId, WarehouseId = order.WarehouseId, WarehouseBinId = al.BinId, LotId = al.LotId, Quantity = al.Quantity,
                                ProductId = al.ProductId,
                            });
                        }
                    }
                    await ledger.ReserveAsync(reservations, ct2);   // el saldo se bloquea y se vuelve a verificar: una carrera lanza insufficient_stock
                    await RecalculateShippingAsync(order, ct2);   // Lote 222: el envío final, con la regla de hoy
                    order.AwaitingClientApproval = clientStatus == ClientStatuses.Prospect;   // Lote 222: se reserva, pero no se despacha hasta aprobar al cliente
                    if (submittedWithAuth is not null) order.SubmittedWithAuth = submittedWithAuth;   // Lote 223: la «firma» del vendedor al enviar el pedido
                    if (coveringPromise is not null) await ConsumePromiseAsync(order, coveringPromise, orderTotal, overdueEval!, ct2);   // Lote 258
                    await FreezeSellerAsync(order, ct2);   // Lote 244: copia congelada de la ruta y el vendedor, antes de la transición y del aviso (que la lee)
                    // Lote 263: la zona con las zonas de hoy y el día de despacho contra ESTE momento (solicitar, o autorizar la orden detenida por vencido)
                    var requestedAt = DateTime.UtcNow;
                    order.DispatchZoneId = await Teikem.Infrastructure.Orders.SalesOrderZoneResolver.ResolveAsync(db, order.ClientId, order.ConsigneeId, order.DeliveryMode, ct2);
                    order.DispatchDate = (await Teikem.Infrastructure.Orders.SalesOrderZoneResolver.ComputeDispatchDayAsync(db, clock.Zone, order.TenantId, order.DispatchZoneId, requestedAt, ct2)).DispatchDate;
                    var to = await statuses.TransitionAsync(SalesCodes.StatusDomain, SalesCodes.EntityType, order.SalesOrderId, order.StatusCodeId, SalesOrderStatuses.Requested, comment, ct2);
                    order.StatusCodeId = to.StatusCodeId;
                    order.RequestedAtUtc = requestedAt;
                    await LinkFieldVisitOnRequestAsync(order, requestedAt, ct2);   // 2026-12-15 (requerimiento 12): la visita del vendedor a ese cliente
                    await NotifyRequestedAsync(order, ct2);
                    await NotifyToDispatchAsync(order, ct2);   // Lote 264: el almacén se entera (campana; correo al grupo si lo encienden), una vez por orden
                    if (order.IsUrgent) await NotifyUrgentAsync(order, ct2);   // Lote 222: el almacén se entera del pedido urgente
                    // 2026-12-15 (requerimiento 2): forma de pago distinta de la del cliente sin poder aprobarla = la orden se solicita igual y queda pendiente del cambio
                    await OpenPaymentTermOnRequestAsync(order, approval, ct2);
                    if (approval is not null) await approval.OnRequestedAsync(order, ct2);   // Lote 258: la solicitud queda APPROVED en la misma transacción
                    await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
                }, ct);
                break;
            }
            catch (InsufficientStockException) when (attempt < MaxReserveAttempts && db.Database.CurrentTransaction is null)
            {
                // otro vendedor reservó entre la foto y el candado: se vuelve a calcular con lo que quedó.
                // Lote 249: dentro de una transacción ajena (la adición) no se reintenta ni se limpia el contexto: se relanza y reintenta el dueño de la transacción.
                db.ChangeTracker.Clear();
            }
        }

        if (overridden)
            await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, tenant.TenantId,
                new { action = "credit_override", salesOrder = publicId, limit = check.Limit, exposure = CreditRules.Exposure(check), amount = check.NewAmount }, ct);
        if (overdueOverridden)
            await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, tenant.TenantId,
                new { action = "overdue_override", salesOrder = publicId, overdue = overdueEval!.OverdueCounted, oldestDays = overdueEval.OldestDays }, ct);
        if (coveringPromise is not null)
            await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, tenant.TenantId,
                new { action = "overdue_promise", salesOrder = publicId, authorization = coveringPromise.PublicId, amount = orderTotal }, ct);
        var result = await GetAsync(publicId, ct);
        // Lote 257: el aviso de vencido (WARN, o BLOCK autorizado) viaja en la respuesta. Lote 258: la orden que pasó por una promesa de pago va como WARN cubierta
        if (overdueEval is not { Decision: not ArCodes.DecisionNone }) return result;
        var overdueDto = overdueEval.ToSalesDto(overdueOverridden || overdueApproved);
        if (coveringPromise is not null)
            overdueDto = overdueDto with { Decision = ArCodes.DecisionWarn, CoveredByAuthorization = true, AuthorizationPublicId = coveringPromise.PublicId };
        return result with { Overdue = overdueDto };
    }

    // ---------------------------------------------------------------- cancelar (borrador o solicitada sin despachar)

    /// <summary>
    /// Cancela la orden. Una solicitada libera EXACTAMENTE lo que tenía reservado y borra su backorder; una con algo ya despachado no se cancela.
    /// Lote 249: toma el candado de la cabecera; una orden con adiciones abiertas (ni canceladas ni despachadas) no se cancela (422) y la modificación pendiente
    /// de aprobar, si hay, queda RETIRADA.
    /// </summary>
    public async Task<SalesOrderDto> CancelAsync(Guid publicId, string? comment, CancellationToken ct)
    {
        await EnsureCanEditAsync(publicId, ct);   // 2026-12-30: la de otro vendedor, solo con sales.editothers y firmando
        return await CoreCancelAsync(publicId, comment, ct);
    }

    /// <summary>Cancelar sin la regla de la orden de otro vendedor: solo para flujos de quien no es el dueño (rechazar un prospecto cancela sus órdenes abiertas).</summary>
    internal async Task<SalesOrderDto> CoreCancelAsync(Guid publicId, string? comment, CancellationToken ct)
    {
        await db.RunInTransactionAsync(async ct2 =>
        {
            await LockOrderAsync(publicId, ct2);   // Lote 249: cabecera → líneas, como todo escritor de la orden
            var order = await db.Set<SalesOrder>().AsTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
            var map = await StatusMapAsync(ct2);
            var code = map[order.StatusCodeId].Code;
            if (code == SalesOrderStatuses.Cancelled) throw new ConflictException(SalesRules.AlreadyCancelled);
            var anyShipped = order.Lines.Any(l => l.QtyShipped > 0m);
            if (code is SalesOrderStatuses.Shipped or SalesOrderStatuses.Partial || anyShipped)
                throw new StatusRuleException(SalesRules.OnlyDraftOrRequestedCancellable);
            var closedIds = map.Where(kv => kv.Value.Code is SalesOrderStatuses.Cancelled or SalesOrderStatuses.Shipped).Select(kv => kv.Key).ToList();
            var openAdditions = await db.Set<SalesOrder>().AsNoTracking()
                .Where(o => o.ParentSalesOrderId == order.SalesOrderId && !closedIds.Contains(o.StatusCodeId)).OrderBy(o => o.Number).Select(o => o.Number).ToListAsync(ct2);
            if (openAdditions.Count > 0) throw new StatusRuleException(CancelWithOpenAdditions(string.Join(", ", openAdditions)));

            if (code == SalesOrderStatuses.Requested) await ReleaseAllAsync(order, ct2);
            var to = await statuses.TransitionAsync(SalesCodes.StatusDomain, SalesCodes.EntityType, order.SalesOrderId, order.StatusCodeId, SalesOrderStatuses.Cancelled, comment, ct2);
            order.StatusCodeId = to.StatusCodeId;
            await WithdrawPendingOnCancelAsync(order, ct2);   // Lote 249
            await WithdrawAuthOnCancelAsync(order, ct2);   // Lote 258: la solicitud de autorización pendiente queda RETIRADA
            await NotifyOrderAsync(SalesEventCodes.OrderCancelled, order, new Dictionary<string, string?> { ["reason"] = string.IsNullOrWhiteSpace(comment) ? string.Empty : comment.Trim() }, null, ct2);
            await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
        }, ct);
        return await GetAsync(publicId, ct);
    }

    // ---------------------------------------------------------------- borrar (borrador sin productos)

    /// <summary>
    /// Lote 239 (pedido de Luis, 2026-11-12): una orden en borrador SIN productos fue un error, no una venta que se canceló: se BORRA (con su historial de
    /// estatus), no queda como «cancelada». Con productos, o ya solicitada, no se borra (se cancela). El borrador no tiene reservas, recolecciones, entregas
    /// ni facturas, así que no hay nada más que limpiar; la bitácora de auditoría conserva quién la borró.
    /// </summary>
    public async Task DeleteDraftAsync(Guid publicId, CancellationToken ct)
    {
        await EnsureCanEditAsync(publicId, ct);   // 2026-12-30
        await db.RunInTransactionAsync(async ct2 =>
        {
            var order = await db.Set<SalesOrder>().AsTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
            var code = (await StatusMapAsync(ct2))[order.StatusCodeId].Code;
            if (code != SalesOrderStatuses.Draft || order.Lines.Count > 0) throw new ConflictException(SalesRules.OnlyEmptyDraftDeletable);
            // Lote 258: una orden con historial de autorización por vencido no se borra (se cancela): la solicitud la referencia
            if (await db.Set<SalesOrderAuthRequest>().AsNoTracking().AnyAsync(r => r.SalesOrderId == order.SalesOrderId, ct2))
                throw new ConflictException(SalesAuthRules.HasAuthHistoryMessage);
            var history = await db.EntityStatusHistories.Where(h => h.EntityId == order.SalesOrderId && h.EntityType!.InternalCode == SalesCodes.EntityType).ToListAsync(ct2);
            db.EntityStatusHistories.RemoveRange(history);
            // 2026-12-30: y las firmas de edición (la bitácora y los eventos de seguridad conservan quién firmó)
            db.Set<SalesOrderEditSignature>().RemoveRange(await db.Set<SalesOrderEditSignature>().Where(s => s.SalesOrderId == order.SalesOrderId).ToListAsync(ct2));
            db.Set<SalesOrder>().Remove(order);
            await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
        }, ct);
    }

    /// <summary>Libera en el ledger lo reservado por cada línea (según SalesOrderReservation), borra esas filas y deja las líneas sin reserva ni backorder.</summary>
    private async Task ReleaseAllAsync(SalesOrder order, CancellationToken ct)
    {
        var lineIds = order.Lines.Select(l => l.SalesOrderLineId).ToList();
        var rows = await db.Set<SalesOrderReservation>().AsTracking().Where(r => lineIds.Contains(r.SalesOrderLineId)).ToListAsync(ct);
        var productOf = order.Lines.ToDictionary(l => l.SalesOrderLineId, l => l.ProductId);
        await ledger.ReleaseAsync(rows.Select(r => new StockReservation(r.ProductId ?? productOf[r.SalesOrderLineId], r.WarehouseId, r.WarehouseBinId, r.LotId, r.Quantity)).ToList(), ct);
        db.Set<SalesOrderReservation>().RemoveRange(rows);
        foreach (var l in order.Lines) (l.QtyReserved, l.QtyBackordered) = (0m, 0m);
    }

    // ---------------------------------------------------------------- modificar una línea solicitada

    /// <summary>
    /// Cambia la cantidad y/o el precio de una línea de una orden SOLICITADA que no se haya despachado nada de ella. Subir la cantidad reserva lo que
    /// haya (y el resto 409, o backorder con AllowBackorder); bajarla libera primero el backorder y luego la reserva. Recalcula el impuesto.
    /// </summary>
    public async Task<SalesOrderDto> ModifyLineAsync(Guid publicId, int lineId, SalesOrderLineModifyRequest req, CancellationToken ct)
    {
        if (req is null) throw new Exceptions.ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        if (req.Quantity is not null)
        {
            var qe = SalesRules.QuantityError(req.Quantity);
            if (qe is not null) throw new Exceptions.ValidationException("quantity", qe);
        }
        var pe = SalesRules.PriceError(req.UnitPrice);
        if (pe is not null) throw new Exceptions.ValidationException("unitPrice", pe);
        var allowBackorder = req.AllowBackorder == true;

        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await db.RunInTransactionAsync(async ct2 =>
                {
                    await LockOrderAsync(publicId, ct2);   // Lote 249: cabecera → líneas
                    var order = await db.Set<SalesOrder>().AsTracking().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
                    if ((await StatusMapAsync(ct2))[order.StatusCodeId].Code != SalesOrderStatuses.Requested) throw new StatusRuleException(SalesRules.OnlyRequestedModifiable);
                    var line = order.Lines.FirstOrDefault(l => l.SalesOrderLineId == lineId) ?? throw new NotFoundException("Línea", feminine: true);
                    if (line.IsClosed) throw new StatusRuleException(SalesRules.LineClosed);
                    if (line.QtyShipped > 0m) throw new StatusRuleException(SalesRules.LineAlreadyShipped);

                    var newPrice = req.UnitPrice is decimal wanted && wanted != line.UnitPrice;
                    var newQuantity = req.Quantity is decimal wantedQty && wantedQty != line.QtyOrdered;
                    // el precio de hoy para el cliente de la orden (con su cadena activa): lo usan el cambio de precio y (2026-12-30) la regla de paquete del de cantidad
                    var lineProduct = newPrice || newQuantity ? await db.Set<Product>().AsNoTracking().FirstAsync(p => p.ProductId == line.ProductId, ct2) : null;
                    var chainId = lineProduct is null ? null : await Teikem.Infrastructure.Clients.ClientChainQueries.ActiveChainOfClientAsync(db, order.ClientId, ct2);
                    var resolvedToday = lineProduct is null ? null
                        : (await PriceListQueries.ResolveAsync(db, new[] { lineProduct }, order.ClientId, chainId, clock.Today, ct2))[lineProduct.ProductId];
                    if (req.UnitPrice is decimal price && price != line.UnitPrice)
                    {
                        // Lote 221: «de lista» = el precio resuelto hoy para el cliente de la orden (lista del cliente > lista general > precio de venta del producto)
                        // Lote 247: con la cadena activa del cliente; la copia del origen se actualiza con la resolución de hoy (ResolvedUnitPrice = el de lista)
                        var listPrice = resolvedToday!.Price;
                        // 2026-12-15 (requerimiento 7): el ajuste del vendedor hasta el mínimo de la combinación no pide sales.price; por debajo del mínimo, 400
                        var floor = (await PriceListQueries.FloorsAsync(db, order.ClientId, clock.Today, new[] { lineProduct!.ProductId }, ct2)).TryGetValue(lineProduct.ProductId, out var fl) ? fl : (decimal?)null;
                        var decision = SalesPriceFloorRules.Decide(price, listPrice, null, floor);
                        if (decision == SalesPriceDecision.BelowMinimum) throw new Exceptions.ValidationException("unitPrice", SalesPriceFloorRules.BelowMinimum(lineProduct.Sku, floor!.Value));
                        if (decision == SalesPriceDecision.NeedsPermission && !await permissions.HasPermissionAsync(PermissionCatalog.SalesPrice, ct2)) throw new ForbiddenException(SalesRules.PriceNeedsPermission);
                        line.UnitPrice = price;
                        SetPriceOrigin(line, PriceOriginRules.Copy(resolvedToday, chainId));
                        var (pack, packOnly) = PackPriceRules.OfferPackFor(price, resolvedToday, null);
                        PackPriceRules.Apply(line, pack, packOnly);   // 2026-12-30: un precio escrito a mano no lleva precio por paquete
                    }
                    if (req.Quantity is decimal newQty && newQty != line.QtyOrdered)
                    {
                        // 2026-12-15 (requerimiento 6): «Se vende solo por paquete» = múltiplos de su paquete de venta (2026-12-30: el de su copia «solo por paquete» o, sin ella, el del precio de hoy)
                        var salePack = PackPriceRules.LineSalePackQty(line.PackOnly, line.PackQty, resolvedToday);
                        if (SalesPackRules.ValidateMultiple(newQty, salePack > 0m, salePack, lineProduct!.Sku) is string packError) throw new Exceptions.ValidationException("quantity", packError);
                        if (newQty > line.QtyOrdered) await IncreaseAsync(order, line, newQty - line.QtyOrdered, allowBackorder, ct2);
                        else await DecreaseAsync(order, line, line.QtyOrdered - newQty, ct2);
                        line.QtyOrdered = newQty;
                    }
                    await RecalculateTaxAsync(order, ct2);
                    await RecalculateShippingAsync(order, ct2);   // Lote 222: el total cambió (el mínimo para envío gratis)
                    await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
                }, ct);
                break;
            }
            catch (InsufficientStockException) when (attempt < MaxReserveAttempts)
            {
                db.ChangeTracker.Clear();
            }
        }
        return await GetAsync(publicId, ct);
    }

    private async Task IncreaseAsync(SalesOrder order, SalesOrderLine line, decimal extra, bool allowBackorder, CancellationToken ct)
    {
        var want = new Want(line.SalesOrderLineId, line.ProductId, line.LotId, extra);
        var a = (await PlanAsync(order.WarehouseId, new[] { want }, ct))[line.SalesOrderLineId];
        if (a.Shortage > 0m && !allowBackorder)
        {
            var sku = await db.Set<Product>().AsNoTracking().Where(p => p.ProductId == line.ProductId).Select(p => p.Sku).FirstAsync(ct);
            var msg = SalesRules.IncreaseShortageMessage(sku, extra, a.Available);
            throw new InsufficientStockException(msg, new Dictionary<string, string[]> { ["quantity"] = new[] { msg } });
        }
        var reservations = new List<StockReservation>();
        foreach (var al in a.Allocations)
        {
            reservations.Add(new StockReservation(al.ProductId, order.WarehouseId, al.BinId, al.LotId, al.Quantity));
            db.Set<SalesOrderReservation>().Add(new SalesOrderReservation { TenantId = order.TenantId, SalesOrderLineId = line.SalesOrderLineId, WarehouseId = order.WarehouseId, WarehouseBinId = al.BinId, LotId = al.LotId, Quantity = al.Quantity, ProductId = al.ProductId });
        }
        await ledger.ReserveAsync(reservations, ct);
        line.QtyReserved += a.Allocated;
        line.QtyBackordered += a.Shortage;
    }

    private async Task DecreaseAsync(SalesOrder order, SalesOrderLine line, decimal less, CancellationToken ct)
    {
        var fromBackorder = Math.Min(less, line.QtyBackordered);
        line.QtyBackordered -= fromBackorder;
        var toRelease = less - fromBackorder;
        if (toRelease <= 0m) return;
        var factors = await LineFactorsAsync(line, ct);
        var rows = await db.Set<SalesOrderReservation>().AsTracking().Where(r => r.SalesOrderLineId == line.SalesOrderLineId).OrderByDescending(r => r.SalesOrderReservationId).ToListAsync(ct);
        var release = new List<StockReservation>();
        foreach (var (productId, perUnit) in factors)
        {
            var left = toRelease * perUnit;
            foreach (var r in rows.Where(r => (r.ProductId ?? line.ProductId) == productId))
            {
                if (left <= 0m) break;
                var take = Math.Min(r.Quantity, left);
                release.Add(new StockReservation(productId, r.WarehouseId, r.WarehouseBinId, r.LotId, take));
                r.Quantity -= take;
                left -= take;
                if (r.Quantity <= 0m) db.Set<SalesOrderReservation>().Remove(r);
            }
        }
        await ledger.ReleaseAsync(release, ct);
        line.QtyReserved -= factors.Count == 1 && factors.ContainsKey(line.ProductId) && factors[line.ProductId] == 1m ? release.Sum(x => x.Quantity) : toRelease;
    }

    /// <summary>
    /// Lote 69 — cuántas piezas de cada producto lleva una unidad de la línea: un producto normal = {su producto: 1}; un kit = la foto de sus componentes. Las reservas y los
    /// despachos de una línea se hacen sobre estos productos.
    /// </summary>
    private async Task<Dictionary<int, decimal>> LineFactorsAsync(SalesOrderLine line, CancellationToken ct)
    {
        var comps = await db.Set<SalesOrderLineComponent>().AsNoTracking().Where(c => c.SalesOrderLineId == line.SalesOrderLineId).ToListAsync(ct);
        return comps.Count == 0 ? new Dictionary<int, decimal> { [line.ProductId] = 1m } : comps.ToDictionary(c => c.ComponentProductId, c => c.Quantity);
    }

    /// <summary>
    /// Recalcula el impuesto de todas las líneas EN SU LUGAR (las reservas cuelgan de los ids de línea) y los totales del encabezado.
    /// Lote 249: una línea con IVU MANUAL (TaxReason = MANUAL_OVERRIDE) conserva su porcentaje y recalcula el importe con la cantidad y el precio
    /// (SalesChangeRules.ManualTax), queda exenta solo si el porcentaje es 0 y guarda lo que daría el cálculo de hoy (TaxComputedRatePct / TaxComputedAmount).
    /// Las demás toman el cálculo normal (con la exención del cliente) y su razón.
    /// 2026-12-30: antes, el descuento por paquete de cada línea con su cantidad de ahora y la COPIA del paquete que lleva (la oferta puede haber cambiado o vencido); el
    /// impuesto y el subtotal salen del neto.
    /// </summary>
    private async Task RecalculateTaxAsync(SalesOrder order, CancellationToken ct)
    {
        var ordered = order.Lines.OrderBy(l => l.LineNo).ToList();
        foreach (var l in ordered) PackPriceRules.Recalculate(l);
        var products = await db.Set<Product>().AsNoTracking().Where(p => ordered.Select(l => l.ProductId).Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, ct);
        var priced = await PriceAsync(ordered.Select(l => new PlannedLine(products[l.ProductId], l.QtyOrdered, l.UnitPrice, l.LotId, Pack: PackPrice.Of(l.PackQty, l.PackPrice))).ToList(), order.ClientId, order.RequestedDate, ct);
        var tax = 0m;
        for (var i = 0; i < ordered.Count; i++)
        {
            var l = ordered[i];
            if (l.TaxReason == Teikem.Domain.Tax.TaxReasons.ManualOverride)
            {
                (l.TaxComputedRatePct, l.TaxComputedAmount) = (priced[i].TaxRatePct, priced[i].TaxAmount);
                l.TaxRateId = priced[i].TaxRateId;
                l.TaxAmount = SalesChangeRules.ManualTax(l.QtyOrdered, l.UnitPrice, l.TaxRatePct, l.DiscountAmount);
                l.IsTaxExempt = l.TaxRatePct == 0m;
            }
            else
            {
                (l.TaxRateId, l.TaxRatePct, l.TaxAmount, l.IsTaxExempt) = (priced[i].TaxRateId, priced[i].TaxRatePct, priced[i].TaxAmount, priced[i].IsExempt);
                l.TaxReason = priced[i].Reason;
            }
            tax += l.TaxAmount;
        }
        order.Subtotal = priced.Sum(p => p.Subtotal);
        order.TaxAmount = tax;
        order.PendingConfirmQty = order.Lines.Sum(l => l.QtyPendingConfirm);   // 2026-12-15 (requerimiento 9): la copia de la cabecera
    }

    // ---------------------------------------------------------------- disponibilidad

    /// <summary>
    /// Foto SIN bloqueo del disponible para vender y la asignación de cada pedido (FEFO/FIFO según el producto y la compañía). El ledger vuelve a verificar con
    /// los saldos bloqueados al reservar.
    /// </summary>
    private async Task<Dictionary<int, Availability>> PlanAsync(int warehouseId, IReadOnlyList<Want> wants, CancellationToken ct)
    {
        // Lote 69: una línea de KIT se planea sobre la foto de sus componentes (todo-o-nada por kit entero); el resto, sobre su propio producto
        var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
        var wantProducts = wants.Select(w => w.ProductId).Distinct().ToList();
        var kitProducts = kitTypeId is null ? new HashSet<int>()
            : (await db.Set<Product>().AsNoTracking().Where(p => wantProducts.Contains(p.ProductId) && p.ProductTypeLookupId == kitTypeId).Select(p => p.ProductId).ToListAsync(ct)).ToHashSet();
        var kitLineIds = wants.Where(w => kitProducts.Contains(w.ProductId)).Select(w => w.LineId).ToList();
        var snapshots = kitLineIds.Count == 0 ? new Dictionary<int, List<(int ProductId, decimal Quantity)>>()
            : (await db.Set<SalesOrderLineComponent>().AsNoTracking().Where(c => kitLineIds.Contains(c.SalesOrderLineId)).ToListAsync(ct))
                .GroupBy(c => c.SalesOrderLineId).ToDictionary(g => g.Key, g => g.Select(c => (ProductId: c.ComponentProductId, Quantity: c.Quantity)).ToList());
        var productIds = wantProducts.Where(id => !kitProducts.Contains(id)).Concat(snapshots.Values.SelectMany(v => v.Select(c => c.ProductId))).Distinct().ToList();

        var bins = await (from b in db.Set<WarehouseBin>().AsNoTracking()
                          join z in db.Set<WarehouseZone>().AsNoTracking() on b.WarehouseZoneId equals z.WarehouseZoneId
                          join w in db.Set<Warehouse>().AsNoTracking() on b.WarehouseId equals w.WarehouseId
                          where b.WarehouseId == warehouseId
                          select new { b.WarehouseBinId, b.Code, BinActive = b.IsActive, ZoneActive = z.IsActive, z.ZoneTypeLookupId }).ToListAsync(ct);
        var zoneTypes = new Dictionary<int, string?>();
        foreach (var b in bins)
            zoneTypes[b.WarehouseBinId] = b.ZoneTypeLookupId is int zt ? (await lookups.GetAsync(zt, ct))?.InternalCode : null;
        var binInfo = bins.ToDictionary(b => b.WarehouseBinId, b => (b.Code, Active: b.BinActive && b.ZoneActive, Zone: zoneTypes[b.WarehouseBinId]));

        var balances = await (from b in db.Set<StockBalance>().AsNoTracking()
                              join lot in db.Set<InventoryLot>().AsNoTracking() on b.LotId equals (int?)lot.LotId into lj
                              from lot in lj.DefaultIfEmpty()
                              where b.WarehouseId == warehouseId && productIds.Contains(b.ProductId) && b.WarehouseBinId != null && b.QtyOnHand > 0
                              select new { b.ProductId, BinId = b.WarehouseBinId!.Value, b.LotId, b.QtyOnHand, b.QtyReserved, b.FirstReceivedAtUtc, Expiry = lot == null ? (DateOnly?)null : lot.ExpiryDate })
            .ToListAsync(ct);
        var company = await RotationQueries.CompanyAsync(db, ct);   // 2026-10-20: rotación con lote / sin lote
        var lotTracked = await RotationQueries.LotTrackedAsync(db, productIds, ct);
        var rotations = await db.Set<Product>().AsNoTracking().Where(p => productIds.Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, p => p.RotationMethod, ct);

        List<PickCandidate> CandidatesOf(int productId)
            => balances.Where(b => b.ProductId == productId && binInfo.ContainsKey(b.BinId))
                .Select(b => new PickCandidate(b.BinId, binInfo[b.BinId].Code, binInfo[b.BinId].Zone, binInfo[b.BinId].Active, b.LotId, b.Expiry,
                    Math.Max(0m, b.QtyOnHand - b.QtyReserved), b.FirstReceivedAtUtc)).ToList();
        decimal SellableOf(List<PickCandidate> candidates, int? lotId)
            => candidates.Where(c => c.BinActive && PickBatchRules.IsPickableZone(c.ZoneTypeCode) && (lotId is null || c.LotId == lotId)).Sum(c => c.Available);

        var result = new Dictionary<int, Availability>();
        foreach (var w in wants)
        {
            if (kitProducts.Contains(w.ProductId))
            {
                result[w.LineId] = PlanKit(w, snapshots.GetValueOrDefault(w.LineId), CandidatesOf, SellableOf, rotations, company, lotTracked);
                continue;
            }
            var candidates = CandidatesOf(w.ProductId);
            var allocation = PickBatchRules.Allocate(w.Quantity, candidates, null, w.LotId, RotationRules.Resolve(rotations.GetValueOrDefault(w.ProductId), company, lotTracked.Contains(w.ProductId)));
            result[w.LineId] = new Availability(allocation.Allocations.Select(a => new LineAllocation(w.ProductId, a.BinId, a.LotId, a.Quantity)).ToList(), allocation.Allocated,
                SellableOf(candidates, w.LotId), Math.Max(0m, w.Quantity - allocation.Allocated));
        }
        return result;
    }

    /// <summary>
    /// Lote 69 — disponibilidad y asignación de una línea de kit: se pueden armar tantos kits ENTEROS como alcance el componente que menos da (disponible ÷ cantidad por kit);
    /// cada componente se asigna por su rotación (FEFO/FIFO). Available = kits que se podrían armar; Allocated = kits que se reservan; Shortage = kits que faltan.
    /// </summary>
    private static Availability PlanKit(Want w, List<(int ProductId, decimal Quantity)>? comps, Func<int, List<PickCandidate>> candidatesOf, Func<List<PickCandidate>, int?, decimal> sellableOf,
        Dictionary<int, string?> rotations, CompanyRotation company, HashSet<int> lotTracked)
    {
        if (comps is null || comps.Count == 0) return new Availability(Array.Empty<LineAllocation>(), 0m, 0m, w.Quantity);
        var byProduct = comps.ToDictionary(c => c.ProductId, c => candidatesOf(c.ProductId));
        var canBuild = KitRules.CanBuild(comps.Select(c => (sellableOf(byProduct[c.ProductId], null), c.Quantity)));
        var kits = Math.Min(Math.Floor(w.Quantity), canBuild);
        var allocations = new List<LineAllocation>();
        for (var pass = 0; pass < 3 && kits > 0m; pass++)
        {
            allocations = new List<LineAllocation>();
            var achievable = kits;
            foreach (var c in comps)
            {
                var r = PickBatchRules.Allocate(kits * c.Quantity, byProduct[c.ProductId], null, null, RotationRules.Resolve(rotations.GetValueOrDefault(c.ProductId), company, lotTracked.Contains(c.ProductId)));
                allocations.AddRange(r.Allocations.Select(a => new LineAllocation(c.ProductId, a.BinId, a.LotId, a.Quantity)));
                achievable = Math.Min(achievable, Math.Floor(r.Allocated / c.Quantity));
            }
            if (achievable == kits) break;
            kits = achievable;
            allocations = new List<LineAllocation>();
        }
        if (kits <= 0m) allocations = new List<LineAllocation>();
        return new Availability(allocations, kits, canBuild, Math.Max(0m, w.Quantity - kits));
    }

    /// <summary>
    /// Lote 68 — lo disponible para vender de cada producto en el almacén (misma cuenta que usa Solicitar: sin cuarentena, cruce de plataforma ni renta, en posiciones
    /// activas). Lo usan los kits para decir «se pueden armar N». Foto sin bloqueo.
    /// </summary>
    public async Task<IReadOnlyDictionary<int, decimal>> SellableAsync(int warehouseId, IReadOnlyCollection<int> productIds, CancellationToken ct)
    {
        if (productIds.Count == 0) return new Dictionary<int, decimal>();
        var plan = await PlanAsync(warehouseId, productIds.Select(id => new Want(id, id, null, 0m)).ToList(), ct);
        return plan.ToDictionary(kv => kv.Key, kv => kv.Value.Available);
    }

    private async Task EnsureNoShortageUnlessAllowedAsync(IReadOnlyList<SalesOrderLine> lines, Dictionary<int, Availability> plan, bool allowBackorder, CancellationToken ct)
    {
        var short1 = lines.Where(l => plan[l.SalesOrderLineId].Shortage > 0m).Select(l => (l, plan[l.SalesOrderLineId], l.QtyOrdered)).ToList();
        if (short1.Count > 0 && !allowBackorder) throw await ShortageAsync(short1, ct);
    }

    private async Task<InsufficientStockException> ShortageAsync(IReadOnlyList<(SalesOrderLine Line, Availability A, decimal Ordered)> short1, CancellationToken ct)
    {
        var ids = short1.Select(s => s.Line.ProductId).ToList();
        var skus = await db.Set<Product>().AsNoTracking().Where(p => ids.Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, p => p.Sku, ct);
        var errors = new Dictionary<string, string[]>();
        string? first = null;
        foreach (var (line, a, ordered) in short1)
        {
            var msg = SalesRules.ShortageMessage(skus[line.ProductId], ordered, a.Available);
            errors[$"lines[{line.LineNo - 1}]"] = new[] { msg };
            first ??= msg;
        }
        return new InsufficientStockException(first!, errors);
    }

    // ---------------------------------------------------------------- crédito

    private async Task<(CreditCheck Check, SalesCreditDto Dto)> EvaluateCreditAsync(SalesOrder order, CancellationToken ct)
    {
        var client = await db.Set<Client>().AsNoTracking().FirstAsync(c => c.ClientId == order.ClientId, ct);
        var statusMap = await StatusMapAsync(ct);
        var openIds = statusMap.Where(kv => kv.Value.Code is SalesOrderStatuses.Requested or SalesOrderStatuses.Partial).Select(kv => kv.Key).ToList();
        // en curso = lo pendiente de las órdenes de transporte del cliente + lo vendido y aún sin despachar de sus otras órdenes de venta
        var pendingTransport = await balance.PendingBalanceAsync(client.ClientId, null, ct);
        var openSales = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.ClientId == client.ClientId && o.SalesOrderId != order.SalesOrderId && openIds.Contains(o.StatusCodeId))
            .SumAsync(o => (decimal?)(o.Subtotal + o.TaxAmount + o.ShippingCharge + o.ShippingTaxAmount), ct) ?? 0m;   // Lote 222: con el envío
        var check = new CreditCheck(client.CreditLimit, pendingTransport + openSales, TotalOf(order));
        var (ok, available) = CreditRules.Evaluate(check);
        return (check, new SalesCreditDto(client.CreditLimit, CreditRules.Exposure(check), check.NewAmount, available, !ok, ok ? null : CreditRules.Message(check)));
    }

    private async Task<string> CurrentUserNameAsync(CancellationToken ct)
    {
        if (tenant.UserId is not int userId) return "sistema";
        var name = await db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.FullName ?? u.Email).FirstOrDefaultAsync(ct);
        return string.IsNullOrWhiteSpace(name) ? $"usuario {userId}" : name;
    }
}
