using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Wms;
using P = Teikem.Domain.Sales.SalesOfflineProblemCodes;
using R = Teikem.Domain.Sales.SalesOfflineRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 266 (pedido de venta sin conexión, docs/lote266-267-268-diseno.md §3) — la SUBIDA de los pedidos que el vendedor tomó en el teléfono (POST /sync/sales/orders).
/// <list type="number">
/// <item>Valida el lote (400: modo, 1 a 20 pedidos, clave única por pedido, revisión ≥ 1, fecha de captura no futura). Con SUBMIT confirma al vendedor UNA vez para
/// todo el envío con la lógica del Lote 261 (SalesDraftService.ParseSubmitMethodAsync / VerifySubmitterAsync: mismos 400 y 403 aal2_required, mismo bloqueo).</item>
/// <item>Cada pedido, en orden de captura y aislado (su error no detiene a los demás; el contexto se limpia entre pedidos), se busca por (compañía, ClientOrderKey):
/// de otra persona = key_conflict; revisión menor = envío viejo (no toca nada); igual = repetición (no reaplica); mayor = reaplica si sigue en borrador, sin solicitud
/// pendiente y sin cambios de la oficina (edited_elsewhere, DECISIÓN D12).</item>
/// <item>Crea o reemplaza el borrador con SalesOrderService (las mismas reglas de siempre: forma de pago del Lote 260, precio resuelto por el servidor, envío, zona) y la
/// firma con SalesDraftService.SetSignatureAsync; compara los precios (DECISIÓN D5).</item>
/// <item>CHECK: SalesOrderService.CheckAsync para avisar faltante, crédito y vencido SIN reservar ni solicitar ni mandar correo. SUBMIT: SalesOrderService.RequestAsync
/// (reserva y deja el aviso de la orden solicitada, que manda el correo una sola vez); con «Pedir autorización» y bloqueo por vencido, la solicitud del Lote 258.</item>
/// <item>Traduce las excepciones a motivos por pedido (código, mensaje exacto en el idioma de la persona, acciones) y escribe el evento REAUTH sales_submit por pedido
/// aceptado con offline = true, la fecha de captura, la clave y la confirmación del teléfono.</item>
/// </list>
/// 2026-12-30 (pedido de Luis: que suban solos): el pedido que trae la firma de un teléfono registrado (deviceSignature, SalesDeviceKeyRules) se solicita sin la confirmación
/// del envío; la firma se revisa contra lo que quedó GUARDADO en la orden. Si no vale, ese pedido se queda en borrador con su motivo y los demás siguen.
/// La idempotencia es por pedido (clave + revisión), no por el middleware de Idempotency-Key: el teléfono no manda esa cabecera a este endpoint.
/// </summary>
public sealed class SalesOfflinePushService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, SalesOrderService sales, SalesDraftService drafts,
    SalesCatalogService catalog, SalesAuthorizationService authorizations, IMessageLocalizer? localizer = null)
{
    private TenantContext T => (TenantContext)tenant;

    private sealed record Existing(int Id, Guid PublicId, string Number, string Status, int? Owner, int? Revision, int? UpdatedBy, DateTime? UpdatedAtUtc);

    private sealed record Item(int Index, SalesOfflineOrderRequest Order, Guid Key, int Revision, DateTime CapturedAtUtc, string LocalConfirmation);

    public async Task<SalesOfflinePushResultDto> PushAsync(SalesOfflinePushRequest? req, long sessionId, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var now = DateTime.UtcNow;
        var (mode, modeError) = R.ParseMode(req.Mode);
        if (modeError is not null) throw new ValidationException("mode", modeError);
        var orders = req.Orders ?? Array.Empty<SalesOfflineOrderRequest>();
        if (R.CountError(orders.Count) is { } countError) throw new ValidationException("orders", countError);
        if (R.FirstBadKey(orders.Select(o => o?.ClientOrderKey).ToList()) is int badKey) throw new ValidationException($"orders[{badKey}].clientOrderKey", R.KeyRequired);
        var items = new List<Item>(orders.Count);
        for (var i = 0; i < orders.Count; i++)
        {
            var o = orders[i];
            if (R.RevisionError(o.Revision) is { } revError) throw new ValidationException($"orders[{i}].revision", revError);
            if (R.CaptureError(o.CapturedAtUtc, now) is { } capError) throw new ValidationException($"orders[{i}].capturedAtUtc", capError);
            var (local, localError) = R.ParseLocalConfirmation(o.LocalConfirmation);
            if (localError is not null) throw new ValidationException($"orders[{i}].localConfirmation", localError);
            items.Add(new Item(i, o, o.ClientOrderKey!.Value, o.Revision!.Value, R.CapturedAt(o.CapturedAtUtc, now), local!));
        }
        var me = T.RequireUserId();
        T.RequireTenantId();

        // SUBMIT: una sola confirmación para todo el envío (Lote 261), antes de tocar cualquier pedido
        // 2026-12-30: los pedidos firmados por el teléfono no la necesitan; si los hay y el envío no trae confirmación, los que vienen sin firma la piden uno por uno
        SalesDraftService.SubmitConfirmation? confirmation = null;
        var signed = orders.Count(o => o.DeviceSignature is not null);
        if (mode == SalesOfflineModes.Submit && signed < orders.Count && (signed == 0 || !string.IsNullOrWhiteSpace(req.Auth?.AuthMethod)))
        {
            var auth = new SalesOrderSubmitRequest(req.Auth?.AuthMethod, req.Auth?.Password, req.Auth?.MfaCode);
            var (method, policy) = await drafts.ParseSubmitMethodAsync(auth, ct);
            confirmation = await drafts.VerifySubmitterAsync(method, policy, auth, sessionId, ct);
        }

        var results = new SalesOfflineOrderResultDto[items.Count];
        foreach (var item in items.OrderBy(x => x.CapturedAtUtc).ThenBy(x => x.Index))
        {
            try
            {
                results[item.Index] = await ProcessAsync(item, mode!, confirmation, me, sessionId, ct);
            }
            catch (TeikemException ex)
            {
                results[item.Index] = await ResultAsync(item, SalesOfflineOutcomes.NeedsAttention, await FindAsync(item.Key, ct), new List<SalesOfflineProblemDto> { ProblemOf(ex) }, ct);
            }
            finally
            {
                db.ChangeTracker.Clear();
            }
        }
        return new SalesOfflinePushResultDto(DateTime.UtcNow, results);
    }

    // ---------------------------------------------------------------- un pedido

    private async Task<SalesOfflineOrderResultDto> ProcessAsync(Item item, string mode, SalesDraftService.SubmitConfirmation? confirmation, int me, long sessionId, CancellationToken ct)
    {
        var o = item.Order;
        var existing = await FindAsync(item.Key, ct);
        if (existing is not null && existing.Owner != me)
            return Result(item, SalesOfflineOutcomes.NeedsAttention, null, new List<SalesOfflineProblemDto> { Problem(P.KeyConflict, R.KeyConflict) });

        // descartar (DECISIÓN D15): el borrador propio se cancela; uno ya solicitado no
        if (o.Discard == true)
        {
            if (existing is null) return Result(item, SalesOfflineOutcomes.Discarded, null, new List<SalesOfflineProblemDto>());
            if (existing.Status == SalesOrderStatuses.Cancelled) return await ResultAsync(item, SalesOfflineOutcomes.Discarded, existing, new List<SalesOfflineProblemDto>(), ct);
            if (existing.Status != SalesOrderStatuses.Draft)
                return await ResultAsync(item, SalesOfflineOutcomes.NeedsAttention, existing, new List<SalesOfflineProblemDto> { Problem(P.Validation, R.CannotDiscard(existing.Number)) }, ct);
            await sales.CancelAsync(existing.PublicId, R.DiscardComment, ct);
            return await ResultAsync(item, SalesOfflineOutcomes.Discarded, await FindAsync(item.Key, ct), new List<SalesOfflineProblemDto>(), ct);
        }

        var problems = new List<SalesOfflineProblemDto>();
        var applied = false;
        if (existing is not null)
        {
            if (existing.Status == SalesOrderStatuses.Cancelled)
                return await ResultAsync(item, SalesOfflineOutcomes.Cancelled, existing, new List<SalesOfflineProblemDto> { Problem(P.OrderCancelled, R.OrderCancelled(existing.Number)) }, ct);
            if (existing.Status != SalesOrderStatuses.Draft) return await ResultAsync(item, SalesOfflineOutcomes.Accepted, existing, problems, ct);   // ya solicitada: misma orden, sin duplicar
            var awaiting = await SalesAuthQueries.PendingAsync(db, existing.Id, ct) is not null;
            var decision = R.DecideRevision(existing.Revision, item.Revision);
            if (awaiting)
                return decision == SalesOfflineRevisionDecision.Newer
                    ? await ResultAsync(item, SalesOfflineOutcomes.NeedsAttention, existing, new List<SalesOfflineProblemDto> { Problem(P.OrderLocked, SalesAuthRules.LockedMessage) }, ct)
                    : await ResultAsync(item, SalesOfflineOutcomes.AwaitingAuthorization, existing, problems, ct);
            if (decision == SalesOfflineRevisionDecision.Old) return await ResultAsync(item, SalesOfflineOutcomes.Checked, existing, problems, ct);
            if (decision == SalesOfflineRevisionDecision.Newer)
            {
                if (R.EditedElsewhere(existing.UpdatedBy, me, existing.UpdatedAtUtc, o.ServerUpdatedAtUtc))
                    return await ResultAsync(item, SalesOfflineOutcomes.NeedsAttention, existing,
                        new List<SalesOfflineProblemDto> { Problem(P.EditedElsewhere, R.EditedElsewhere(existing.Number)) }, ct);
                if (await UnavailableProductsAsync(o, ct) is { Count: > 0 } gone) return await ResultAsync(item, SalesOfflineOutcomes.NeedsAttention, existing, gone, ct);
                await sales.UpdateAsync(existing.PublicId, ToRequest(o, update: true), ct);
                await StampRevisionAsync(existing.PublicId, item, ct);
                applied = true;
            }
        }
        else
        {
            if (await UnavailableProductsAsync(o, ct) is { Count: > 0 } gone) return Result(item, SalesOfflineOutcomes.NeedsAttention, null, gone);
            (existing, applied) = await CreateAsync(item, ct);
            if (existing.Status != SalesOrderStatuses.Draft) return await ResultAsync(item, SalesOfflineOutcomes.Accepted, existing, problems, ct);   // la otra subida ya la solicitó
        }
        if (applied && !string.IsNullOrWhiteSpace(o.SignaturePngBase64)) await SetSignatureAsync(existing.PublicId, o, ct);

        // DECISIÓN D5: precios que cambiaron desde la descarga (el borrador ya tiene los del servidor)
        var drift = await PriceDriftAsync(existing.Id, o, ct);
        if (drift.Raised > 0 && R.PriceNeedsAttention(drift, o.AcceptNewPrices == true))
            problems.Add(Problem(P.PriceChanged, R.PriceChanged(drift.Raised, drift.OldTotal, drift.NewTotal), oldPrice: drift.OldTotal, newPrice: drift.NewTotal));
        else if (drift.Lowered > 0)
            problems.Add(Problem(P.PriceLowered, R.PriceLowered(drift.Lowered, drift.OldTotal, drift.NewTotal), oldPrice: drift.OldTotal, newPrice: drift.NewTotal));

        // 2026-12-30: con qué se confirma ESTE pedido (la firma del teléfono manda si viene; si no, la confirmación del envío)
        SalesDeviceKey? key = null;
        if (mode == SalesOfflineModes.Submit)
        {
            if (o.DeviceSignature is not null)
            {
                (key, var problem) = await VerifyDeviceSignatureAsync(existing.Id, item, o.DeviceSignature, me, ct);
                if (problem is not null) problems.Add(problem);
                confirmation = new SalesDraftService.SubmitConfirmation(SalesSubmitAuth.DeviceKey, SalesSubmitAuth.DeviceKey, null, null);
            }
            else if (confirmation is null) problems.Add(Problem(P.ConfirmationRequired, Localize(SalesDeviceKeyRules.ConfirmationRequired)));
        }

        problems.AddRange(await PreSubmitProblemsAsync(existing.Id, ct));
        if (problems.Any(p => R.IsBlocking(p.Code)))
        {
            if (mode == SalesOfflineModes.Check) problems.AddRange(await CheckProblemsAsync(existing.PublicId, o, ct));
            return await ResultAsync(item, SalesOfflineOutcomes.NeedsAttention, existing, problems, ct);
        }

        if (mode == SalesOfflineModes.Check)
        {
            problems.AddRange(await CheckProblemsAsync(existing.PublicId, o, ct));
            return await ResultAsync(item, problems.Any(p => R.IsBlocking(p.Code)) ? SalesOfflineOutcomes.NeedsAttention : SalesOfflineOutcomes.Checked, existing, problems, ct);
        }

        // SUBMIT: solicitar (reserva y aviso de la orden solicitada, una sola vez por orden)
        var trace = new Dictionary<string, object?>
        {
            ["offline"] = true, ["capturedAtUtc"] = item.CapturedAtUtc, ["clientOrderKey"] = item.Key, ["localConfirmation"] = item.LocalConfirmation,
        };
        if (key is not null) (trace["deviceKey"], trace["device"], trace["deviceSignedAtUtc"]) = (key.PublicId, key.DeviceName, o.DeviceSignature!.SignedAtUtc);
        try
        {
            var result = await sales.RequestAsync(existing.PublicId, new SalesOrderRequestRequest(o.AllowBackorder, o.OverrideCredit,
                key is null ? null : SalesDeviceKeyRules.RequestedComment(key.DeviceName), o.OverrideOverdue), ct, confirmation!.Method);
            await drafts.WriteSubmitEventAsync(confirmation, existing.PublicId, result.Number, sessionId, trace, ct);
            if (result.Overdue is { Decision: ArCodes.DecisionWarn } warn && warn.Message is not null) problems.Add(Problem(P.OverdueWarning, Localize(warn.Message)));
            return await ResultAsync(item, SalesOfflineOutcomes.Accepted, await FindAsync(item.Key, ct), problems, ct, result.Overdue);
        }
        catch (OverdueBlockedException ex) when (o.RequestAuthorization is not null && ex.Extras?.CanRequestAuthorization == true)
        {
            // DECISIÓN D8: «Pedir autorización al sincronizar» — la solicitud del Lote 258 (avisa a quienes autorizan; el correo de la orden sale al autorizar)
            db.ChangeTracker.Clear();
            await authorizations.RequestAsync(existing.PublicId, new SalesAuthRequestCreateRequest(o.RequestAuthorization.Note), ct);
            if (key is not null)   // la solicitará quien la autorice: aquí queda con qué teléfono se confirmó
            {
                trace["awaitingAuthorization"] = true;
                await drafts.WriteSubmitEventAsync(confirmation!, existing.PublicId, existing.Number, sessionId, trace, ct);
            }
            return await ResultAsync(item, SalesOfflineOutcomes.AwaitingAuthorization, await FindAsync(item.Key, ct), problems, ct);
        }
        catch (InsufficientStockException)
        {
            // el detalle por línea (pedido / disponible) sale de la misma comprobación de siempre, sin reservar
            db.ChangeTracker.Clear();
            problems.AddRange((await CheckProblemsAsync(existing.PublicId, o, ct)).Where(p => p.Code == P.InsufficientStock));
            if (problems.All(p => p.Code != P.InsufficientStock)) throw;
            return await ResultAsync(item, SalesOfflineOutcomes.NeedsAttention, existing, problems, ct);
        }
    }

    /// <summary>Crea el borrador con la clave del teléfono; si otra subida con la misma clave ganó la carrera (índice único), devuelve esa orden.</summary>
    private async Task<(Existing Order, bool Created)> CreateAsync(Item item, CancellationToken ct)
    {
        var created = true;
        try
        {
            await sales.CreateCoreAsync(ToRequest(item.Order, update: false), new SalesOrderService.SalesOrderCreateOptions(
                Offline: new SalesOrderService.OfflineStamp(item.Key, item.Revision, item.CapturedAtUtc)), ct);
        }
        catch (ConflictException)
        {
            db.ChangeTracker.Clear();
            if (await FindAsync(item.Key, ct) is null) throw;   // fue otra cosa (el número), no la clave
            created = false;
        }
        return (await FindAsync(item.Key, ct) ?? throw new NotFoundException("Orden de venta", feminine: true), created);
    }

    private async Task StampRevisionAsync(Guid publicId, Item item, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        var order = await db.Set<SalesOrder>().AsTracking().FirstAsync(x => x.PublicId == publicId, ct);
        order.ClientRevision = item.Revision;
        order.CapturedOfflineAtUtc = item.CapturedAtUtc;
        await db.SaveGuardedAsync(SalesRules.Concurrency, ct);
    }

    private async Task SetSignatureAsync(Guid publicId, SalesOfflineOrderRequest o, CancellationToken ct)
    {
        byte[] bytes;
        try { bytes = Convert.FromBase64String(o.SignaturePngBase64!.Trim()); }
        catch (FormatException) { throw new ValidationException("signaturePngBase64", SalesDraftStepRules.SignatureNotImage); }
        db.ChangeTracker.Clear();
        await drafts.SetSignatureAsync(publicId, o.AuthorizedByName, "firma.png", "image/png", bytes, ct);
    }

    private static SalesOrderRequest ToRequest(SalesOfflineOrderRequest o, bool update) => new(
        WarehousePublicId: o.WarehousePublicId, ClientPublicId: o.ClientPublicId, ConsigneePublicId: o.ConsigneePublicId,
        ClearConsignee: update && o.ConsigneePublicId is null ? true : null, RequiredDate: o.RequiredDate, ClearRequiredDate: update && o.RequiredDate is null ? true : null,
        Notes: update ? o.Notes ?? string.Empty : o.Notes,
        Lines: (o.Lines ?? Array.Empty<SalesOfflineLineRequest>()).Select(l => new SalesOrderLineRequest(l.ProductPublicId, l.Quantity, l.UnitPrice, PendingQuantity: l.PendingQuantity)).ToList(),   // 2026-12-15: lo por confirmar
        IsUrgent: o.IsUrgent ?? false, DeliveryMode: o.DeliveryMode ?? string.Empty, PaymentMethod: o.PaymentMethod, PaymentTerm: o.PaymentTerm,
        IsConsignment: o.IsConsignment, AuthorizedByName: o.AuthorizedByName ?? (update ? string.Empty : null), PaymentChangeNote: o.PaymentChangeNote,
        OrderMedium: o.OrderMedium ?? (update ? string.Empty : null),   // 2026-12-15: el medio del pedido (al reemplazar, sin medio = quitarlo)
        FieldVisitId: update ? null : o.FieldVisitId);   // 2026-12-15 (requerimiento 12): la visita, solo al crear

    /// <summary>
    /// 2026-12-30 — la firma del teléfono sobre el pedido: la llave activa de ESTA persona para ese teléfono y la cadena canónica armada con lo que quedó guardado en la orden
    /// (cliente, líneas con su cantidad y lo por confirmar, revisión). Devuelve la llave si vale; si no, el motivo del pedido.
    /// </summary>
    private async Task<(SalesDeviceKey? Key, SalesOfflineProblemDto? Problem)> VerifyDeviceSignatureAsync(int orderId, Item item, SalesOfflineDeviceSignature signature, int me,
        CancellationToken ct)
    {
        SalesOfflineProblemDto Bad(string code, string message) => Problem(code, Localize(message), field: "deviceSignature");
        var deviceId = signature.DeviceId?.Trim() ?? string.Empty;
        var keys = await db.Set<SalesDeviceKey>().AsNoTracking().Where(k => k.UserId == me && k.DeviceId == deviceId).OrderByDescending(k => k.SalesDeviceKeyId).ToListAsync(ct);
        if (keys.FirstOrDefault(k => k.RevokedAtUtc is null) is not { } key)
            return (null, keys.Count > 0 ? Bad(P.DeviceKeyRevoked, SalesDeviceKeyRules.KeyRevoked) : Bad(P.DeviceKeyNotRegistered, SalesDeviceKeyRules.KeyNotRegistered));
        var order = await (from x in db.Set<SalesOrder>().AsNoTracking()
                           join c in db.Set<Client>().AsNoTracking() on x.ClientId equals c.ClientId
                           where x.SalesOrderId == orderId
                           select new { c.PublicId, x.ClientRevision }).FirstAsync(ct);
        var lines = await (from l in db.Set<SalesOrderLine>().AsNoTracking()
                           join p in db.Set<Product>().AsNoTracking() on l.ProductId equals p.ProductId
                           where l.SalesOrderId == orderId
                           orderby l.LineNo
                           select new { p.PublicId, l.QtyOrdered, l.QtyPendingConfirm }).ToListAsync(ct);
        var ok = SalesDeviceKeyRules.IsSignedAt(signature.SignedAtUtc) && SalesDeviceKeyRules.Verify(key.PublicKey,
            SalesDeviceKeyRules.Canonical(T.RequireTenantId(), me, item.Key, order.ClientRevision ?? 0, order.PublicId,
                lines.Select(l => (l.PublicId, l.QtyOrdered + l.QtyPendingConfirm, l.QtyPendingConfirm)), signature.SignedAtUtc!), signature.Signature);
        return ok ? (key, null) : (null, Bad(P.DeviceSignatureInvalid, SalesDeviceKeyRules.SignatureInvalid));
    }

    // ---------------------------------------------------------------- motivos

    /// <summary>Los productos del pedido que ya no se venden a ese cliente (dados de baja, de otro dueño, con serie o kit de oferta fuera de oferta): product_unavailable.</summary>
    private async Task<List<SalesOfflineProblemDto>> UnavailableProductsAsync(SalesOfflineOrderRequest o, CancellationToken ct)
    {
        var problems = new List<SalesOfflineProblemDto>();
        var lines = o.Lines ?? Array.Empty<SalesOfflineLineRequest>();
        if (lines.Count == 0 || o.ClientPublicId is not Guid clientPublicId) return problems;   // lo valida el alta de siempre (400)
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.PublicId == clientPublicId).Select(c => new { c.ClientId, c.IsActive }).FirstOrDefaultAsync(ct);
        if (client is null || !client.IsActive) return problems;   // 404 / 422 del alta de siempre
        var ids = lines.Where(l => l.ProductPublicId is not null).Select(l => l.ProductPublicId!.Value).Distinct().ToList();
        var found = await db.Set<Product>().AsNoTracking().Where(p => ids.Contains(p.PublicId)).Select(p => new { p.PublicId, p.ProductId, p.Sku }).ToListAsync(ct);
        var pricing = await catalog.PricingAsync(client.ClientId, clock.Today, await catalog.SellableProductsAsync(ct), ct);
        for (var i = 0; i < lines.Count; i++)
        {
            if (lines[i].ProductPublicId is not Guid pid) continue;
            var p = found.FirstOrDefault(x => x.PublicId == pid);
            if (p is not null && pricing.Resolved.ContainsKey(p.ProductId)) continue;
            problems.Add(Problem(P.ProductUnavailable, Localize(R.ProductUnavailable(p?.Sku ?? pid.ToString())), field: $"lines[{i}].productPublicId", lineNo: i + 1, productPublicId: pid));
        }
        return problems;
    }

    /// <summary>Lo que «Enviar pedido» exige antes de solicitar: cliente no suspendido, a dónde entregar si es entrega y la firma que pide el cliente.</summary>
    private async Task<List<SalesOfflineProblemDto>> PreSubmitProblemsAsync(int orderId, CancellationToken ct)
    {
        var problems = new List<SalesOfflineProblemDto>();
        var order = await db.Set<SalesOrder>().AsNoTracking().Where(x => x.SalesOrderId == orderId)
            .Select(x => new { x.ClientId, x.DeliveryMode, x.ConsigneeId, x.AuthorizedByName, x.SignatureFileId }).FirstAsync(ct);
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == order.ClientId).Select(c => new { c.StatusCodeId, c.RequireOrderSignature, c.IsActive }).FirstAsync(ct);
        var status = await db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == client.StatusCodeId).Select(s => s.InternalCode).FirstOrDefaultAsync(ct);
        if (!client.IsActive) problems.Add(Problem(P.ClientInactive, Localize(SalesRules.ClientInactive)));
        else if (status == ClientStatuses.Suspended) problems.Add(Problem(P.ClientSuspended, Localize(SalesOrderExtraRules.ClientSuspended)));
        if (SalesDraftStepRules.MissingConsignee(order.DeliveryMode, order.ConsigneeId is not null))
            problems.Add(Problem(P.Validation, Localize(SalesDraftStepRules.ConsigneeRequired), field: "consigneePublicId"));
        if (SalesOrderExtraRules.MissingRequiredSignature(client.RequireOrderSignature, order.AuthorizedByName, order.SignatureFileId))
            problems.Add(Problem(P.SignatureRequired, Localize(SalesOrderExtraRules.SignatureRequired), field: "signature"));
        return problems;
    }

    /// <summary>CHECK: lo que pasaría al solicitar hoy (SalesOrderService.CheckAsync, sin reservar): faltante por línea, crédito y vencido, según lo que el pedido ya autoriza.</summary>
    private async Task<List<SalesOfflineProblemDto>> CheckProblemsAsync(Guid publicId, SalesOfflineOrderRequest o, CancellationToken ct)
    {
        var problems = new List<SalesOfflineProblemDto>();
        var check = await sales.CheckAsync(publicId, ct);
        if (o.AllowBackorder != true)
            foreach (var l in check.Lines.Where(l => l.Shortage > 0m))
                problems.Add(Problem(P.InsufficientStock, Localize(SalesRules.ShortageMessage(l.Sku, l.Ordered, l.Available)), field: $"lines[{l.LineNo - 1}]", lineNo: l.LineNo,
                    productPublicId: l.ProductPublicId, ordered: l.Ordered, available: l.Available));
        if (check.Credit.Exceeded && o.OverrideCredit != true && check.Credit.Message is not null)
            problems.Add(Problem(P.CreditExceeded, Localize(check.Credit.Message)));
        if (check.Overdue is { } od && od.Message is not null)
        {
            if (od.Decision == ArCodes.DecisionBlock && !od.CoveredByAuthorization)
                problems.Add(o.OverrideOverdue == true || o.RequestAuthorization is not null
                    ? Problem(P.OverdueWarning, Localize(od.Message))   // ya lo resuelve el pedido (autorizar o pedir autorización al enviar)
                    : Problem(P.OverdueBlocked, Localize(od.Message)));
            else if (od.Decision != ArCodes.DecisionNone) problems.Add(Problem(P.OverdueWarning, Localize(od.Message)));
        }
        return problems;
    }

    /// <summary>Precio del teléfono vs el del borrador en el servidor, por producto.</summary>
    private async Task<SalesOfflinePriceDrift> PriceDriftAsync(int orderId, SalesOfflineOrderRequest o, CancellationToken ct)
    {
        var expected = (o.Lines ?? Array.Empty<SalesOfflineLineRequest>()).Where(l => l.ProductPublicId is not null && l.UnitPrice is null && l.ExpectedUnitPrice is not null)
            .GroupBy(l => l.ProductPublicId!.Value).ToDictionary(g => g.Key, g => (Price: g.First().ExpectedUnitPrice, Pack: PackPrice.Of(g.First().ExpectedPackQty, g.First().ExpectedPackPrice)));
        if (expected.Count == 0) return new SalesOfflinePriceDrift(0, 0, 0m, 0m);
        var lines = await (from l in db.Set<SalesOrderLine>().AsNoTracking()
                           join p in db.Set<Product>().AsNoTracking() on l.ProductId equals p.ProductId
                           where l.SalesOrderId == orderId
                           select new { p.PublicId, l.QtyOrdered, l.UnitPrice, l.PackQty, l.PackPrice }).ToListAsync(ct);
        return R.PriceDrift(lines.Where(l => expected.ContainsKey(l.PublicId))
            .Select(l => (l.QtyOrdered, expected[l.PublicId].Price, l.UnitPrice, expected[l.PublicId].Pack, PackPrice.Of(l.PackQty, l.PackPrice))));   // 2026-12-30: con el paquete de la oferta
    }

    /// <summary>Una excepción de dominio como motivo del pedido (el mensaje exacto, traducido al idioma de la persona).</summary>
    private SalesOfflineProblemDto ProblemOf(TeikemException ex)
    {
        var message = localizer is null ? ex.Message : localizer.Localize(ex, T.Lang);
        var field = ex.Errors?.Keys.FirstOrDefault();
        var code = ex switch
        {
            InsufficientStockException => P.InsufficientStock,
            CreditExceededException => P.CreditExceeded,
            OverdueBlockedException => P.OverdueBlocked,
            ForbiddenException when ex.Errors?.ContainsKey("paymentMethod") == true => P.PaymentNotAllowed,
            ForbiddenException => P.Forbidden,
            StatusRuleException when ex.Message == SalesRules.ClientInactive => P.ClientInactive,
            StatusRuleException when ex.Message == SalesOrderExtraRules.ClientSuspended => P.ClientSuspended,
            StatusRuleException when ex.Message == SalesRules.ProductInactive => P.ProductUnavailable,
            ConflictException when ex.Message == SalesAuthRules.LockedMessage => P.OrderLocked,
            ConflictException => P.Conflict,
            ValidationException when field == "signature" => P.SignatureRequired,
            NotFoundException => P.NotFound,
            _ => P.Validation,
        };
        // Lote 260: el 403 trae la explicación de la forma de pago en errors.paymentMethod; esa es la que se le muestra al vendedor
        if (code == P.PaymentNotAllowed && ex.Errors!["paymentMethod"] is { Length: > 0 } why) message = Localize(why[0]);
        return Problem(code, message, field: ex is ValidationException or ForbiddenException ? field : null);
    }

    private static SalesOfflineProblemDto Problem(string code, string message, string? field = null, int? lineNo = null, Guid? productPublicId = null, decimal? ordered = null,
        decimal? available = null, decimal? oldPrice = null, decimal? newPrice = null)
        => new(code, message, field, lineNo, productPublicId, ordered, available, oldPrice, newPrice, R.ActionsFor(code));

    private string Localize(string message) => localizer is null ? message : localizer.Localize(message, T.Lang);

    // ---------------------------------------------------------------- resultado

    private async Task<Existing?> FindAsync(Guid key, CancellationToken ct)
    {
        var row = await db.Set<SalesOrder>().AsNoTracking().Where(x => x.ClientOrderKey == key)
            .Select(x => new { x.SalesOrderId, x.PublicId, x.Number, x.StatusCodeId, x.CreatedBy, x.RequestedBy, x.ClientRevision, x.UpdatedBy, x.UpdatedAtUtc }).FirstOrDefaultAsync(ct);
        if (row is null) return null;
        var status = await db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == row.StatusCodeId && s.Entity == SalesCodes.StatusDomain).Select(s => s.InternalCode).FirstAsync(ct);
        return new Existing(row.SalesOrderId, row.PublicId, row.Number, status, row.CreatedBy ?? row.RequestedBy, row.ClientRevision, row.UpdatedBy, row.UpdatedAtUtc);
    }

    private static SalesOfflineOrderResultDto Result(Item item, string outcome, SalesOfflineOrderStateDto? state, List<SalesOfflineProblemDto> problems)
        => new(item.Key, item.Revision, outcome, state, problems);

    private async Task<SalesOfflineOrderResultDto> ResultAsync(Item item, string outcome, Existing? existing, List<SalesOfflineProblemDto> problems, CancellationToken ct,
        SalesOverdueDto? overdue = null)
    {
        if (existing is null) return Result(item, outcome, null, problems);
        db.ChangeTracker.Clear();
        var dto = await sales.GetAsync(existing.PublicId, ct);
        var updatedAt = await db.Set<SalesOrder>().AsNoTracking().Where(x => x.SalesOrderId == existing.Id).Select(x => x.UpdatedAtUtc).FirstOrDefaultAsync(ct);
        var state = new SalesOfflineOrderStateDto(dto.PublicId, dto.Number, dto.Status, dto.StatusLabel, dto.Total, dto.HasBackorder, dto.Terms?.AwaitingClientApproval ?? false,
            dto.AwaitingAuthorization, overdue, updatedAt is DateTime u ? DateTime.SpecifyKind(u, DateTimeKind.Utc) : null);
        return Result(item, outcome, state, problems);
    }
}
