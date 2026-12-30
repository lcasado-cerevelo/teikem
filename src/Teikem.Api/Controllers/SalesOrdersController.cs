using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Teikem.Api.Auth;
using Teikem.Domain.Constants;
using Teikem.Domain.Notifications;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Services;

namespace Teikem.Api.Controllers;

/// <summary>Cuerpo opcional de cancelar: el motivo queda en el historial de estatus.</summary>
public sealed record SalesOrderCancelRequest(string? Comment = null);

/// <summary>
/// Lote 57 (P4, S1) — órdenes de venta (módulo SALES_ORDERS). Lectura con sales.view; crear y editar con sales.create; cancelar con sales.cancel; el precio
/// distinto del de lista exige además sales.price (lo valida el servicio). Las órdenes se exponen por PublicId y nunca se borran: se cancelan.
/// </summary>
[ApiController]
[Route("api/v1/sales-orders")]
[Authorize]
[RequireModule(ModuleKeys.SalesOrders)]
public sealed class SalesOrdersController(SalesOrderService sales, SalesOrderChangeService changes) : ControllerBase
{
    /// <summary>
    /// Lista paginada (más reciente primero). Filtros: status (DRAFT, REQUESTED, PARTIAL, SHIPPED, CANCELLED), cliente, buscador q (número, cliente, producto),
    /// solo con backorder y fechas. 2026-11-09: status, clientPublicId y productPublicId se pueden REPETIR (varios valores = cualquiera de ellos; un solo valor
    /// funciona como antes) y dateField dice qué fecha filtran from/to: REQUESTED (solicitada, por omisión) o REQUIRED (requerida).
    /// Lote 263: zoneGroupIds (niveles), zoneIds (zonas de despacho) y noZone (sin zona) filtran por la zona de la orden; son un solo filtro «a dónde va»: entra la orden
    /// que cumpla cualquiera de los tres. Cada fila trae dispatchZoneCode, zoneGroupCode, dispatchDate, dispatchDay (TODAY | LATER) y afterCutoff.
    /// </summary>
    /// <remarks>2026-12-15: sin sales.viewall solo salen las órdenes de la persona (es el vendedor o la capturó); sellerUserId se aplica encima.</remarks>
    [HttpGet, RequirePermission(PermissionCatalog.SalesView)]
    public async Task<PagedResult<SalesOrderListItemDto>> List([FromQuery] string[]? status, [FromQuery] Guid[]? clientPublicId, [FromQuery] string? q, [FromQuery] bool backorderOnly,
        [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] int skip, [FromQuery] int take, CancellationToken ct,
        [FromQuery] bool assignedToMe = false, [FromQuery] int? assignedUserId = null, [FromQuery] bool urgent = false,
        [FromQuery] Guid[]? productPublicId = null, [FromQuery] string? dateField = null, [FromQuery] int? routeId = null, [FromQuery] int? sellerUserId = null,
        [FromQuery] Guid[]? chainPublicId = null, [FromQuery] int[]? zoneGroupIds = null, [FromQuery] int[]? zoneIds = null, [FromQuery] bool noZone = false,
        [FromQuery] bool pendingConfirm = false)
        => await sales.ListAsync(null, null, q, backorderOnly, from, to, skip, take, ct, assignedToMe, assignedUserId, urgent,   // Lote 222: urgent = solo urgentes
            statuses: status, clientPublicIds: clientPublicId, productPublicIds: productPublicId, dateField: dateField,
            routeId: routeId, sellerUserId: sellerUserId,   // Lote 244: por la ruta de venta y el vendedor guardados en la orden
            chainPublicIds: chainPublicId,   // Lote 245: por la cadena ACTUAL del cliente (repetible: cualquiera de ellas)
            zoneGroupIds: zoneGroupIds, zoneIds: zoneIds, noZone: noZone,   // Lote 263: por nivel, zona o «Sin zona» (repetibles; los tres juntos = cualquiera de ellos)
            ownerUserId: await sales.VisibleOwnerAsync(ct),   // 2026-12-15: el vendedor solo ve las suyas
            pendingConfirmOnly: pendingConfirm);   // 2026-12-15 (requerimiento 9): solo las que tienen líneas por confirmar

    /// <summary>
    /// Lote 244 — para el campo «Vendedor» del borrador: la ruta de venta efectiva del cliente, el vendedor propuesto y las opciones que se pueden escoger
    /// (el preferido del cliente y las personas vigentes y activas de su ruta; con nombre, sin correo; primero las de la ruta). 400 sin cliente; 404 si no existe.
    /// </summary>
    [HttpGet("seller-options"), RequirePermission(PermissionCatalog.SalesCreate)]
    [ProducesResponseType(typeof(SalesSellerOptionsDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status400BadRequest), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesSellerOptionsDto> SellerOptions([FromQuery] Guid? client, CancellationToken ct) => sales.SellerOptionsAsync(client, ct);

    /// <summary>Lote 195: asigna (o desasigna con userId null) una orden de venta solicitada o despachada en parte a quien la va a despachar. Supervisión.</summary>
    [HttpPost("{publicId:guid}/assign"), RequirePermission(PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehouseAppReassign)]
    public async Task<SalesOrderDto> Assign(Guid publicId, [FromBody] TaskAssignRequest req, [FromServices] PermissionService perms, CancellationToken ct)
    {
        await ReassignGuard.EnsureAsync(perms, ct);
        return await sales.AssignAsync(publicId, req, ct);
    }

    /// <summary>Lote 195: «tomar» una orden de venta sin asignar. Quien puede recolectar.</summary>
    [HttpPost("{publicId:guid}/take"), RequirePermission(PermissionCatalog.WarehousePick)]
    public Task<SalesOrderDto> Take(Guid publicId, [FromBody] TaskTakeRequest? req, CancellationToken ct) => sales.TakeAsync(publicId, req, ct);

    /// <summary>El detalle. 2026-12-15: 404 «Orden de venta no encontrada.» si es de otro vendedor y la persona no tiene sales.viewall.</summary>
    [HttpGet("{publicId:guid}"), RequirePermission(PermissionCatalog.SalesView)]
    public Task<SalesOrderDto> Get(Guid publicId, CancellationToken ct) => sales.GetVisibleAsync(publicId, ct);

    /// <summary>Crea la orden en borrador (OV-#####). Sin precio en una línea se usa el precio de venta del producto; otro precio exige sales.price.</summary>
    [HttpPost, RequirePermission(PermissionCatalog.SalesCreate)]
    public Task<SalesOrderDto> Create([FromBody] SalesOrderRequest req, CancellationToken ct) => sales.CreateAsync(req, ct);

    /// <summary>Edita una orden en borrador; las líneas, si vienen, reemplazan a las actuales.</summary>
    [HttpPatch("{publicId:guid}"), RequirePermission(PermissionCatalog.SalesCreate)]
    public Task<SalesOrderDto> Update(Guid publicId, [FromBody] SalesOrderRequest req, CancellationToken ct) => sales.UpdateAsync(publicId, req, ct);

    /// <summary>
    /// Lote 230 — las piezas de un kit (de su catálogo) y con qué productos se puede SUSTITUIR cada una en una orden de venta: misma categoría exacta, mismo precio de
    /// venta, propios, activos y que no sean kits ni otra pieza del kit; una pieza marcada «no sustituible» no trae sustitutos. Sirve antes de guardar la línea.
    /// 404 si el producto no existe; 422 si no es un kit.
    /// </summary>
    [HttpGet("kits/{kitPublicId:guid}/substitutes"), RequirePermission(PermissionCatalog.SalesCreate)]
    public Task<KitSubstitutesDto> KitSubstitutes(Guid kitPublicId, CancellationToken ct) => sales.SubstitutesAsync(kitPublicId, ct);

    /// <summary>
    /// Lote 243 — el correo de «Orden de venta solicitada» de esta orden tal como llegaría (asunto, HTML y adjuntos), con la plantilla de la
    /// regla activa del evento o, si no hay, la de omisión. No envía nada. audience = STAFF (por omisión) | CUSTOMER (la copia al cliente);
    /// lang = es | en (por omisión el de la compañía). 404 «Orden de venta no encontrada.» si no existe en la compañía.
    /// </summary>
    [HttpGet("{publicId:guid}/email-preview"), RequirePermission(PermissionCatalog.SalesView)]
    public async Task<NotificationPreviewDto> EmailPreview(Guid publicId, [FromQuery] string? audience, [FromQuery] string? lang, [FromServices] NotificationRuleService notifications, CancellationToken ct)
    {
        await sales.EnsureVisibleAsync(publicId, ct);   // 2026-12-15: la de otro vendedor = 404
        return await notifications.PreviewAsync(new NotificationPreviewRequest(SalesEventCodes.OrderRequested, NotificationChannels.Email, null, null, lang, publicId.ToString("N"), audience), ct);
    }

    /// <summary>
    /// 2026-12-15 (requerimiento 13) — el PDF de la orden para mandárselo al cliente (application/pdf, «OV-00012.pdf»): compañía y logo, número, fechas, cliente
    /// y entrega, vendedor, medio del pedido, forma y término de pago, líneas con su tipo de precio, subtotal, impuesto, envío y total tal como los guardó el
    /// sistema, y las notas. Sin datos internos. El mismo acceso que GET /sales-orders/{id} (404 «Orden de venta no encontrada.» fuera de él). Idioma: el de
    /// la petición (?lang=es|en, X-Lang o Accept-Language). Un borrador sale marcado «Borrador» y una cancelada, «Cancelada».
    /// </summary>
    [HttpGet("{publicId:guid}/pdf"), RequirePermission(PermissionCatalog.SalesView)]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK, "application/pdf"), ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Pdf(Guid publicId, [FromServices] SalesOrderPdfService pdf, CancellationToken ct)
    {
        var file = await pdf.BuildAsync(publicId, ct);
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Content, "application/pdf", file.FileName);
    }

    /// <summary>Qué pasaría si se solicitara hoy: pedido / disponible / faltante por línea y el crédito del cliente. No guarda nada.</summary>
    [HttpGet("{publicId:guid}/availability"), RequirePermission(PermissionCatalog.SalesCreate)]
    public async Task<SalesAvailabilityDto> Availability(Guid publicId, CancellationToken ct)
    {
        await sales.EnsureVisibleAsync(publicId, ct);   // 2026-12-15: la de otro vendedor = 404
        return await sales.CheckAsync(publicId, ct);
    }

    /// <summary>Solicita la orden (DRAFT → REQUESTED): valida y reserva en la misma transacción. Faltante = 409; allowBackorder reserva lo disponible; crédito excedido = 422 (overrideCredit con orders.credit_override).</summary>
    [HttpPost("{publicId:guid}/request"), RequirePermission(PermissionCatalog.SalesCreate)]
    public Task<SalesOrderDto> Request(Guid publicId, [FromBody] SalesOrderRequestRequest? req, CancellationToken ct) => sales.RequestAsync(publicId, req, ct);

    /// <summary>
    /// Cambia la cantidad y/o el precio de una línea de una orden solicitada. Lote 249: es un ADAPTADOR de la «Modificación de la orden» (sales.modify): exige quién
    /// autorizó en el cliente, cómo y el motivo (sin ellos, 400 con los mensajes de la modificación) y sigue sus reglas (reversa mínima, empaques, facturada, crédito,
    /// segunda aprobación). El precio distinto del de lista exige además sales.price.
    /// </summary>
    [HttpPatch("{publicId:guid}/lines/{lineId:int}"), RequirePermission(PermissionCatalog.SalesModify)]
    public Task<SalesOrderDto> ModifyLine(Guid publicId, int lineId, [FromBody] SalesOrderLineModifyRequest req, CancellationToken ct) => changes.ModifyLineAsync(publicId, lineId, req, ct);

    /// <summary>
    /// 2026-12-15 (requerimiento 9, pedidos parciales) — confirma lo «por confirmar» de la línea (quantity vacía = todo). El dueño del pedido (sales.create) o quien tenga
    /// sales.modify (otra persona: 403). Borrador: pasa a confirmado sin reservar; solicitada sin recolectar: la línea reserva lo confirmado (faltante 409 salvo
    /// allowBackorder; crédito excedido 422 salvo overrideCredit con orders.credit_override); con algo ya recolectado o facturado: nace una orden interna de adición.
    /// 409 si la línea ya no tiene nada por confirmar; 422 si la orden está cancelada.
    /// </summary>
    [HttpPost("{publicId:guid}/lines/{lineId:int}/confirm-pending"), RequirePermission(PermissionCatalog.SalesCreate + "|" + PermissionCatalog.SalesModify)]
    [ProducesResponseType(typeof(SalesOrderDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status403Forbidden), ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesOrderDto> ConfirmPending(Guid publicId, int lineId, [FromBody] SalesPendingConfirmRequest? req, CancellationToken ct)
        => sales.ConfirmPendingAsync(publicId, lineId, req, ct);

    /// <summary>
    /// 2026-12-15 (requerimiento 9) — descarta lo «por confirmar» de la línea (el cliente no lo quiso): quantity vacía = todo; reason obligatorio (≤ 300). No toca inventario.
    /// Mismos permisos que confirmar. 409 si no queda nada por confirmar; 422 si la orden está cancelada.
    /// </summary>
    [HttpPost("{publicId:guid}/lines/{lineId:int}/discard-pending"), RequirePermission(PermissionCatalog.SalesCreate + "|" + PermissionCatalog.SalesModify)]
    [ProducesResponseType(typeof(SalesOrderDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status403Forbidden), ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<SalesOrderDto> DiscardPending(Guid publicId, int lineId, [FromBody] SalesPendingDiscardRequest? req, CancellationToken ct)
        => sales.DiscardPendingAsync(publicId, lineId, req, ct);

    /// <summary>Líneas con backorder de las órdenes solicitadas, la más antigua primero, con lo disponible hoy y lo que se podría surtir ahora.</summary>
    [HttpGet("backorders"), RequirePermission(PermissionCatalog.SalesView)]
    public async Task<IReadOnlyList<SalesBackorderLineDto>> Backorders([FromQuery] string? q, CancellationToken ct)
        => await sales.BackordersAsync(q, ct, await sales.VisibleOwnerAsync(ct));   // 2026-12-15: el vendedor solo ve los de sus órdenes

    /// <summary>Surte todas las líneas con backorder que se puedan, de la más antigua a la más reciente.</summary>
    [HttpPost("backorders/fulfill"), RequirePermission(PermissionCatalog.SalesBackorder)]
    public Task<SalesFulfillResultDto> FulfillAll(CancellationToken ct) => sales.FulfillAllAsync(ct);

    /// <summary>Reserva para la línea lo que haya (todo o parte de su backorder).</summary>
    [HttpPost("{publicId:guid}/lines/{lineId:int}/fulfill"), RequirePermission(PermissionCatalog.SalesBackorder)]
    public Task<SalesOrderDto> FulfillLine(Guid publicId, int lineId, CancellationToken ct) => sales.FulfillLineAsync(publicId, lineId, ct);

    /// <summary>Cierra la línea con faltante: no espera más inventario (lo reservado sigue para despacharse).</summary>
    [HttpPost("{publicId:guid}/lines/{lineId:int}/close"), RequirePermission(PermissionCatalog.SalesBackorder)]
    public Task<SalesOrderDto> CloseLine(Guid publicId, int lineId, [FromBody] SalesOrderCancelRequest? req, CancellationToken ct) => sales.CloseLineAsync(publicId, lineId, req?.Comment, ct);

    /// <summary>Despacha contra la orden: consume la reserva, saca el inventario y crea la recolección (por partes; nunca más de lo reservado). Con `delivery` también crea la entrega, todo en una transacción.</summary>
    [HttpPost("{publicId:guid}/dispatch"), RequirePermission(PermissionCatalog.WarehousePick)]
    public Task<SalesDispatchResultDto> Dispatch(Guid publicId, [FromBody] SalesDispatchRequest? req, [FromServices] SalesDeliveryService delivery, CancellationToken ct)
        => req?.Delivery is null ? sales.DispatchAsync(publicId, req, ct) : delivery.DispatchAndDeliverAsync(publicId, req, ct);

    /// <summary>Crea la entrega (orden de transporte) de un despacho de la orden de venta. Cliente y consignatario salen de la orden si no se mandan.</summary>
    [HttpPost("{publicId:guid}/delivery"), RequirePermission(PermissionCatalog.WarehousePick)]
    public Task<SalesOrderDto> Delivery(Guid publicId, [FromBody] SalesDeliveryRequest? req, [FromServices] SalesDeliveryService delivery, CancellationToken ct) => delivery.CreateAsync(publicId, req, ct);

    /// <summary>
    /// Borra (204) una orden en borrador SIN productos: fue un error, no una venta cancelada. Con productos o ya solicitada → 409 (se cancela). Quien puede crear órdenes
    /// puede borrar sus borradores vacíos.
    /// </summary>
    [HttpDelete("{publicId:guid}"), RequirePermission(PermissionCatalog.SalesCreate)]
    public async Task<IActionResult> DeleteDraft(Guid publicId, CancellationToken ct)
    {
        await sales.DeleteDraftAsync(publicId, ct);
        return NoContent();
    }

    [HttpPost("{publicId:guid}/cancel"), RequirePermission(PermissionCatalog.SalesCancel)]
    public Task<SalesOrderDto> Cancel(Guid publicId, [FromBody] SalesOrderCancelRequest? req, CancellationToken ct) => sales.CancelAsync(publicId, req?.Comment, ct);

    // ---------------------------------------------------------------- Lote 222 (pedido de vendedores)

    /// <summary>Ajustes → Operación → Ventas: cargo de envío de la compañía, mínimo para envío gratis (medido después del IVU) y si el cargo lleva IVU.</summary>
    [HttpGet("settings"), RequirePermission(PermissionCatalog.SalesView + "|" + PermissionCatalog.AdminTenant)]
    public Task<SalesShippingSettingsDto> ShippingSettings(CancellationToken ct) => sales.GetShippingSettingsAsync(ct);

    /// <summary>Cambia los ajustes de envío (null = sin cambio; cargo 0 = sin cargo; mínimo 0 = sin mínimo). 400 con el mensaje exacto si un monto no es válido.</summary>
    [HttpPatch("settings"), RequirePermission(PermissionCatalog.AdminTenant)]
    public Task<SalesShippingSettingsDto> UpdateShippingSettings([FromBody] SalesShippingSettingsRequest? req, CancellationToken ct) => sales.UpdateShippingSettingsAsync(req, ct);

    /// <summary>Panel Ventas del Pulso del día: pedidos de hoy, urgentes abiertos, clientes por aprobar y órdenes que esperan aprobación (exige además sales.view).</summary>
    [HttpGet("pulse"), RequirePermission(PermissionCatalog.PulseSales)]
    public Task<PulseSalesPanelDto> Pulse([FromServices] SalesPulseService pulse, CancellationToken ct) => pulse.GetAsync(ct);

    // ---------------------------------------------------------------- Lote 223 (pedido guiado)

    /// <summary>
    /// Firma dibujada de quien autoriza el pedido (PNG o JPG, hasta Files:MaxMegabytes), con su nombre (authorizedByName; "" lo quita, ausente no lo cambia). Solo en borrador (422).
    /// Queda como StoredFile SIGNATURE de la orden; se ve por GET /files/{terms.signatureFilePublicId}. Subir otra reemplaza la anterior.
    /// </summary>
    [HttpPost("{publicId:guid}/signature"), Consumes("multipart/form-data"), RequirePermission(PermissionCatalog.SalesCreate)]
    [RequestSizeLimit(32 * 1024 * 1024)]
    public async Task<SalesOrderDto> SetSignature(Guid publicId, IFormFile? file, [FromForm] string? authorizedByName, [FromServices] SalesDraftService drafts,
        [FromServices] StoredFileService files, CancellationToken ct)
    {
        if (file is null || file.Length == 0) throw new Teikem.Infrastructure.Exceptions.ValidationException("file", Teikem.Domain.Sales.SalesDraftStepRules.SignatureRequiredFile);
        if (file.Length > files.MaxBytes) throw new Teikem.Infrastructure.Exceptions.ValidationException("file", Teikem.Domain.Files.StoredFileRules.TooLarge(files.MaxBytes / 1024 / 1024));
        using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, ct);
        return await drafts.SetSignatureAsync(publicId, authorizedByName, file.FileName, file.ContentType, buffer.ToArray(), ct);
    }

    /// <summary>Quita la firma de la orden en borrador (el archivo se queda, desligado). POST y no DELETE: en las órdenes de venta no se borra nada.</summary>
    [HttpPost("{publicId:guid}/signature/remove"), RequirePermission(PermissionCatalog.SalesCreate)]
    public Task<SalesOrderDto> ClearSignature(Guid publicId, [FromServices] SalesDraftService drafts, CancellationToken ct) => drafts.ClearSignatureAsync(publicId, ct);

    /// <summary>
    /// «Enviar pedido» del pedido guiado: reautentica al vendedor (authMethod PASSWORD con su contraseña y su código MFA si lo tiene; BIOMETRIC desde la app, válido solo con una
    /// verificación reciente de la sesión: si no, 403 aal2_required) y solicita la orden como POST /request (faltante 409 → repetir con allowBackorder; crédito excedido 422).
    /// Contraseña o código incorrectos = 400 (cuentan para el bloqueo de la cuenta). Queda en terms.submittedWithAuth. 2026-12-30: authMethod WEB no confirma nada (como /request).
    /// </summary>
    [HttpPost("{publicId:guid}/submit"), RequirePermission(PermissionCatalog.SalesCreate)]
    public Task<SalesOrderDto> Submit(Guid publicId, [FromBody] SalesOrderSubmitRequest? req, [FromServices] SalesDraftService drafts, CancellationToken ct)
        => drafts.SubmitAsync(publicId, req, long.TryParse(User.FindFirst(TeikemClaims.SessionId)?.Value, out var s) ? s : 0, ct);

    /// <summary>
    /// 2026-12-30 — firma para editar la orden de otro vendedor (sales.editothers): la contraseña de quien firma (y mfaCode solo si submit-auth lo pide). Vale 15
    /// minutos, solo para esta orden y esta persona; devuelve expiresAtUtc. 400 en password o mfaCode si son incorrectos (cuentan para el bloqueo de la cuenta); 404
    /// «Orden de venta no encontrada.» si no la puede ver. Sin firma vigente, editarla responde 403 edit_signature_required.
    /// </summary>
    [HttpPost("{publicId:guid}/edit-signature"), RequirePermission(PermissionCatalog.SalesEditOthers)]
    [ProducesResponseType(typeof(SalesEditSignatureDto), StatusCodes.Status200OK), ProducesResponseType(StatusCodes.Status400BadRequest),
     ProducesResponseType(StatusCodes.Status403Forbidden), ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<SalesEditSignatureDto> EditSignature(Guid publicId, [FromBody] SalesEditSignatureRequest? req, [FromServices] SalesDraftService drafts, CancellationToken ct)
        => drafts.SignEditAsync(publicId, req, long.TryParse(User.FindFirst(TeikemClaims.SessionId)?.Value, out var s) ? s : 0, ct);

    /// <summary>
    /// Lote 261 — qué pedir para confirmar el próximo «Enviar pedido» de esta sesión, calculado para esta petición (su IP y su verificación): el modo de la compañía
    /// (ALWAYS | WINDOW | TRUSTED_NETWORK), la ventana, si la sesión está verificada y hasta cuándo, si hacen falta la contraseña y el código MFA, si la red de confianza salta
    /// el código, si se acepta BIOMETRIC o SESSION ahora y si la red de confianza está encendida en el servidor. No cambia nada.
    /// </summary>
    [HttpGet("submit-auth"), RequirePermission(PermissionCatalog.SalesCreate)]
    [ProducesResponseType(typeof(SalesSubmitAuthDto), StatusCodes.Status200OK)]
    public Task<SalesSubmitAuthDto> SubmitAuth([FromServices] SalesDraftService drafts, CancellationToken ct)
        => drafts.GetSubmitAuthAsync(long.TryParse(User.FindFirst(TeikemClaims.SessionId)?.Value, out var s) ? s : 0, ct);
}
