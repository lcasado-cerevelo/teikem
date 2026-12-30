using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;
using Teikem.Domain.Numbering;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 57 (P4, S1) — órdenes de venta: el documento que viaja de Ventas a Almacén (OV-#####). Esta parte arma y mantiene la orden en BORRADOR:
/// crear, editar (reemplaza las líneas), consultar y cancelar. Solicitar (validar y reservar), backorders y despacho vienen en los lotes siguientes.
/// - Solo se venden productos propios de la compañía y activos; el precio sale del precio de venta del producto y cambiarlo exige sales.price.
/// - El impuesto de cada línea se calcula con las reglas de impuestos (TaxService) si el módulo TAX está encendido y queda COPIADO en la línea
///   (tasa, porcentaje, monto, exento); el encabezado guarda el subtotal y el impuesto. Sin el módulo TAX el impuesto es cero.
/// - El número OV-##### se toma al final de la transacción (el contador es el último bloqueo). Nunca DELETE de órdenes: se cancelan.
/// </summary>
public sealed partial class SalesOrderService(TeikemDbContext db, ITenantContext tenant, StatusService statuses, INumberSequenceService numbers, PermissionService permissions,
    ModuleService modules, TaxService tax, ITenantClock clock, Teikem.Infrastructure.Wms.InventoryLedger ledger, ILookupCache lookups, IClientBalanceProvider balance,
    ISecurityEventWriter security, Teikem.Infrastructure.Notifications.INotificationPublisher? notifications = null, ValuationService? valuation = null) : ISalesDispatchReversal
{
    public const int MaxPageSize = 200;
    private TenantContext T => (TenantContext)tenant;

    /// <remarks>
    /// Lote 230: Substituted = pieza real → pieza original del kit que sustituye. Lote 247: Resolved = el precio que dio la resolución para el cliente (y su cadena
    /// ChainId) al escribir la línea; ApplyLines copia su origen en la línea (null = no se escribe el origen).
    /// </remarks>
    /// <remarks>2026-12-15 (requerimiento 9): Quantity = lo CONFIRMADO de la línea (lo que reserva, se factura y suma); Pending = lo que queda «por confirmar».</remarks>
    internal sealed record PlannedLine(Product Product, decimal Quantity, decimal UnitPrice, int? LotId, IReadOnlyList<(int ProductId, decimal Quantity)>? Components = null, bool CustomComponents = false,
        IReadOnlyDictionary<int, int>? Substituted = null, ResolvedPrice? Resolved = null, int? ChainId = null, decimal Pending = 0m, PackPrice? Pack = null, bool PackOnly = false)
    {
        /// <summary>2026-12-30: el descuento por paquete de la línea (Pack = la copia del paquete de la oferta con que se calcula; null = sin precio por paquete).</summary>
        public decimal Discount => PackPriceRules.Discount(Quantity, UnitPrice, Pack);
        /// <summary>El neto (importe − descuento): lo que entra al impuesto y al subtotal.</summary>
        public decimal Net => PackPriceRules.NetAmount(Quantity, UnitPrice, Discount);
    }

    // ---------------------------------------------------------------- consulta

    /// <summary>Campo de fecha que filtran from/to: la fecha de solicitud (por omisión) o la requerida.</summary>
    public const string DateFieldRequested = "REQUESTED";
    public const string DateFieldRequired = "REQUIRED";

    /// <summary>
    /// Lista paginada. 2026-11-09 (filtros de la pantalla Órdenes de venta): además del estatus y el cliente únicos de siempre, admite VARIOS estatus
    /// (<paramref name="statuses"/>), clientes (<paramref name="clientPublicIds"/>) y productos (<paramref name="productPublicIds"/>: órdenes con alguna
    /// línea de esos productos); dentro de cada filtro es «o», entre filtros es «y». <paramref name="dateField"/> dice qué fecha filtran from/to:
    /// REQUESTED (solicitada, por omisión) o REQUIRED (requerida; una orden sin fecha requerida no entra si hay rango).
    /// </summary>
    public async Task<PagedResult<SalesOrderListItemDto>> ListAsync(string? status, Guid? clientPublicId, string? q, bool backorderOnly, DateOnly? from, DateOnly? to,
        int skip, int take, CancellationToken ct, bool assignedToMe = false, int? assignedUserId = null, bool urgentOnly = false,
        IReadOnlyCollection<string>? statuses = null, IReadOnlyCollection<Guid>? clientPublicIds = null, IReadOnlyCollection<Guid>? productPublicIds = null,
        string? dateField = null, int? routeId = null, int? sellerUserId = null, IReadOnlyCollection<Guid>? chainPublicIds = null,
        IReadOnlyCollection<int>? zoneGroupIds = null, IReadOnlyCollection<int>? zoneIds = null, bool noZone = false, int? ownerUserId = null, bool pendingConfirmOnly = false)
    {
        skip = Math.Max(0, skip);
        take = Math.Clamp(take <= 0 ? 50 : take, 1, MaxPageSize);
        var byRequired = ParseDateField(dateField);
        var map = await StatusMapAsync(ct);
        // 2026-12-15: quien no tiene sales.viewall solo ve sus órdenes (ownerUserId = VisibleOwnerAsync; null = todas). Los demás filtros se aplican encima.
        var query = db.Set<SalesOrder>().AsQueryable().OwnedBy(ownerUserId);
        var codes = (statuses ?? Array.Empty<string>()).Select(c => (string?)c).Append(status)
            .Where(c => !string.IsNullOrWhiteSpace(c)).Select(c => c!.Trim().ToUpperInvariant()).Distinct().ToList();
        if (codes.Count > 0)
        {
            var ids = map.Where(kv => codes.Contains(kv.Value.Code)).Select(kv => kv.Key).ToList();
            query = query.Where(o => ids.Contains(o.StatusCodeId));
        }
        var clients = (clientPublicIds ?? Array.Empty<Guid>()).Concat(clientPublicId is Guid one ? new[] { one } : Array.Empty<Guid>()).Distinct().ToList();
        if (clients.Count > 0)
            query = query.Where(o => db.Set<Client>().Any(c => c.ClientId == o.ClientId && clients.Contains(c.PublicId)));
        var products = (productPublicIds ?? Array.Empty<Guid>()).Distinct().ToList();
        if (products.Count > 0)
            query = query.Where(o => db.Set<SalesOrderLine>().Any(l => l.SalesOrderId == o.SalesOrderId
                && db.Set<Product>().Any(p => p.ProductId == l.ProductId && products.Contains(p.PublicId))));
        // Lote 195: solo las asignadas a mí (o a una persona dada)
        if (assignedToMe && tenant.UserId is int me) query = query.Where(o => o.AssignedToUserId == me);
        else if (assignedUserId is int assignedUser) query = query.Where(o => o.AssignedToUserId == assignedUser);
        if (urgentOnly) query = query.Where(o => o.IsUrgent);   // Lote 222
        // Lote 244: por la ruta de venta y el vendedor GUARDADOS en la orden (la copia de las solicitadas; en un borrador, la elección explícita del vendedor)
        if (routeId is int rid) query = query.Where(o => o.SalesRouteId == rid);
        if (sellerUserId is int sid) query = query.Where(o => o.SellerUserId == sid);
        // Lote 245: por la cadena ACTUAL del cliente (en vivo, la orden no guarda copia); varias = cualquiera. Si ninguna es de la compañía, resultado vacío
        if (chainPublicIds is { Count: > 0 })
        {
            var chainIds = await Teikem.Infrastructure.Clients.ClientChainQueries.ChainIdsByPublicIdsAsync(db, chainPublicIds, ct);
            if (chainIds.Count == 0) return new PagedResult<SalesOrderListItemDto>(Array.Empty<SalesOrderListItemDto>(), 0, skip, take);
            query = query.Where(o => db.Set<Client>().Any(c => c.ClientId == o.ClientId && c.ChainId != null && chainIds.Contains(c.ChainId.Value)));
        }
        // Lote 263: a dónde va la orden. Niveles (zoneGroupIds), zonas (zoneIds) y «Sin zona» (noZone) son UN filtro: entra la orden que cumpla cualquiera de ellos
        var groupFilter = (zoneGroupIds ?? Array.Empty<int>()).Distinct().ToList();
        var zoneFilter = (zoneIds ?? Array.Empty<int>()).Distinct().ToList();
        if (groupFilter.Count > 0 || zoneFilter.Count > 0 || noZone)
            query = query.Where(o => (noZone && o.DispatchZoneId == null)
                || (o.DispatchZoneId != null && zoneFilter.Contains(o.DispatchZoneId.Value))
                || (o.DispatchZoneId != null && db.DispatchZones.Any(z => z.DispatchZoneId == o.DispatchZoneId && z.ZoneGroupId != null && groupFilter.Contains(z.ZoneGroupId.Value))));
        if (byRequired)
        {
            if (from is DateOnly f) query = query.Where(o => o.RequiredDate != null && o.RequiredDate >= f);
            if (to is DateOnly t2) query = query.Where(o => o.RequiredDate != null && o.RequiredDate <= t2);
        }
        else
        {
            if (from is DateOnly f) query = query.Where(o => o.RequestedDate >= f);
            if (to is DateOnly t2) query = query.Where(o => o.RequestedDate <= t2);
        }
        if (backorderOnly) query = query.Where(o => db.Set<SalesOrderLine>().Any(l => l.SalesOrderId == o.SalesOrderId && l.QtyBackordered > 0 && !l.IsClosed));
        if (pendingConfirmOnly)
        {
            // 2026-12-15 (requerimiento 9): solo las que tienen algo por confirmar (las canceladas no cuentan)
            var cancelledIds = map.Where(kv => kv.Value.Code == SalesOrderStatuses.Cancelled).Select(kv => kv.Key).ToList();
            query = query.Where(o => o.PendingConfirmQty > 0 && !cancelledIds.Contains(o.StatusCodeId));
        }
        if (!string.IsNullOrWhiteSpace(q))
        {
            var s = q.Trim();
            query = query.Where(o => o.Number.Contains(s)
                || db.Set<Client>().Any(c => c.ClientId == o.ClientId && (c.Name.Contains(s) || c.Code.Contains(s)))
                || db.Set<SalesOrderLine>().Any(l => l.SalesOrderId == o.SalesOrderId && db.Set<Product>().Any(p => p.ProductId == l.ProductId && (p.Sku.Contains(s) || p.Name.Contains(s)))));
        }
        var total = await query.CountAsync(ct);
        var orders = await query.OrderByDescending(o => o.SalesOrderId).Skip(skip).Take(take).ToListAsync(ct);
        var items = await ToListItemsAsync(orders, map, ct);
        return new PagedResult<SalesOrderListItemDto>(items, total, skip, take);
    }

    /// <summary>true = filtrar por la fecha requerida; vacío o REQUESTED = la de solicitud; otro valor = 400.</summary>
    public static bool ParseDateField(string? dateField)
    {
        if (string.IsNullOrWhiteSpace(dateField)) return false;
        var v = dateField.Trim().ToUpperInvariant();
        if (v == DateFieldRequested) return false;
        if (v == DateFieldRequired) return true;
        throw new ValidationException("dateField", "La fecha a filtrar debe ser REQUESTED (solicitada) o REQUIRED (requerida).");
    }

    public async Task<SalesOrderDto> GetAsync(Guid publicId, CancellationToken ct)
    {
        var order = await db.Set<SalesOrder>().Include(o => o.Lines).FirstOrDefaultAsync(o => o.PublicId == publicId, ct) ?? throw NotFound();
        return (await ToDtosAsync(new[] { order }, ct))[0];
    }

    // ---------------------------------------------------------------- alta

    public async Task<SalesOrderDto> CreateAsync(SalesOrderRequest req, CancellationToken ct)
    {
        var (id, planned, clientId, today) = await CreateCoreAsync(req, null, ct);
        return await WithLinePricesAsync(await GetAsync(id, ct), planned, clientId, today, ct);   // Lote 229: de dónde salió cada precio y los avisos
    }

    /// <summary>
    /// Lote 249 — opciones internas del alta que el API no expone: ParentSalesOrderId = la orden de la que esta es la ADICIÓN (la pone solo
    /// <see cref="CreateAdditionCoreAsync"/>; POST /sales-orders no la acepta).
    /// </summary>
    /// <remarks>Lote 260: PaymentBaseline = la orden de la que se hereda la forma de pago (la madre de la adición): si es la misma, no se revisa contra el perfil.</remarks>
    /// <remarks>Lote 266: Offline = la clave, la revisión y la fecha de captura del pedido tomado sin conexión (se guardan en el mismo INSERT: el índice único corta un duplicado).</remarks>
    /// <remarks>
    /// 2026-12-15 (requerimiento 9): KeptPrices = producto → precio que ya estaba acordado (la adición que nace al confirmar lo «por confirmar» conserva el precio de la
    /// línea de la madre: no se vuelve a pedir sales.price por él; el mínimo del cliente sí se revisa). 2026-12-30: con la copia de su paquete.
    /// </remarks>
    internal sealed record SalesOrderCreateOptions(int? ParentSalesOrderId = null, SalesOrder? PaymentBaseline = null, OfflineStamp? Offline = null,
        IReadOnlyDictionary<int, KeptPrice>? KeptPrices = null);

    /// <summary>Lote 266 — lo que el pedido sin conexión deja en la orden: su clave del teléfono, la revisión aplicada y cuándo se tomó.</summary>
    internal sealed record OfflineStamp(Guid ClientOrderKey, int Revision, DateTime CapturedAtUtc);

    /// <summary>
    /// El alta de siempre (borrador). Lote 249: con <paramref name="options"/> la orden nace con ParentSalesOrderId. Dentro de una transacción ajena (la de la
    /// adición) el contador OV ya lo aseguró quien la abrió: aquí no se vuelve a asegurar.
    /// </summary>
    internal async Task<(Guid Id, List<PlannedLine> Planned, int ClientId, DateOnly Today)> CreateCoreAsync(SalesOrderRequest req, SalesOrderCreateOptions? options, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var tenantId = T.RequireTenantId();
        var client = await ResolveClientAsync(req.ClientPublicId, ct);
        var warehouse = await ResolveWarehouseAsync(req.WarehousePublicId, ct);
        var consigneeId = await ResolveConsigneeAsync(req.ConsigneePublicId, ct);
        var (notes, notesError) = SalesRules.NormalizeNotes(req.Notes);
        if (notesError is not null) throw new ValidationException("notes", notesError);
        var step = ParseStep(req.Step);   // Lote 223: el pedido guiado guarda el borrador por pasos
        var today = clock.Today;
        var planned = await PlanLinesAsync(req.Lines, client.ClientId, today, options?.KeptPrices, ct, SalesDraftStepRules.LinesOptional(step));   // Lote 221: el precio sale de la lista vigente del cliente
        var priced = await PriceAsync(planned, client.ClientId, today, ct);
        // Lote 222: urgente, entrega, forma de pago (prellenada con la del cliente), consignación. Lote 260: una forma más flexible que la del cliente exige el permiso y motivo
        var terms = await PlanTermsAsync(req, client, null, false, ct, options?.PaymentBaseline);
        EnsureStep(step, planned.Count, terms.DeliveryMode, consigneeId is not null);
        // Lote 244: el vendedor escogido (si no viene, NULL = vale la propuesta)
        if (req.SellerUserId is int chosenSeller && req.ClearSeller != true) await ValidateSellerChoiceAsync(client.ClientId, chosenSeller, ct);
        var sellerUserId = req.ClearSeller == true ? null : req.SellerUserId;
        var fieldVisitId = await ResolveFieldVisitAsync(req.FieldVisitId, client.ClientId, ct);   // 2026-12-15 (requerimiento 12): la visita en que se tomó

        if (db.Database.CurrentTransaction is null) await numbers.EnsureAsync(SalesCodes.NumberKind, null, ct);
        var id = await db.RunInTransactionAsync(async ct2 =>
        {
            var initial = await statuses.GetInitialAsync(SalesCodes.StatusDomain, ct2);
            // Lote 250: patrón de la compañía (OV-##### de fábrica); {consignee} solo con «Entrega»
            var number = await numbers.NextNumberAsync(SalesCodes.NumberKind, new NumberContext(ClientId: client.ClientId, ClientCode: client.Code,
                ConsigneeLocationId: ShippingRules.EffectiveMode(terms.DeliveryMode, consigneeId is not null) == SalesDeliveryModes.Delivery ? consigneeId : null), ct2);
            var order = new SalesOrder
            {
                PublicId = Guid.NewGuid(), TenantId = tenantId, Number = number, WarehouseId = warehouse.WarehouseId,
                ClientId = client.ClientId, ConsigneeId = consigneeId, RequestedBy = tenant.UserId, RequestedDate = today, RequiredDate = req.RequiredDate, Notes = notes,
                StatusCodeId = initial.StatusCodeId, SellerUserId = sellerUserId, FieldVisitId = fieldVisitId,
                ParentSalesOrderId = options?.ParentSalesOrderId,   // Lote 249: la adición cuelga de su orden raíz
                // Lote 266: el pedido tomado sin conexión (UX_SalesOrder_ClientOrderKey corta la segunda subida con la misma clave)
                ClientOrderKey = options?.Offline?.ClientOrderKey, ClientRevision = options?.Offline?.Revision, CapturedOfflineAtUtc = options?.Offline?.CapturedAtUtc,
            };
            ApplyLines(order, priced);
            ApplyTerms(order, terms);   // Lote 222
            await RecalculateShippingAsync(order, ct2);
            await NoteLoosenForAuditAsync(terms, ct2);   // Lote 260: el motivo va a la bitácora de la orden
            order.DispatchZoneId = await SalesOrderZoneResolver.ResolveAsync(db, order.ClientId, order.ConsigneeId, order.DeliveryMode, ct2);   // Lote 263
            db.Set<SalesOrder>().Add(order);
            await db.SaveGuardedAsync(SalesRules.NumberTaken, ct2);
            var born = await statuses.TransitionAsync(SalesCodes.StatusDomain, SalesCodes.EntityType, order.SalesOrderId, null, initial.InternalCode, null, ct2);
            order.StatusCodeId = born.StatusCodeId;
            await db.SaveGuardedAsync(SalesRules.NumberTaken, ct2);
            return order.PublicId;
        }, ct);
        return (id, planned, client.ClientId, today);
    }

    // ---------------------------------------------------------------- edición (solo borrador)

    /// <summary>PATCH: lo que no viene no cambia; las líneas, si vienen, REEMPLAZAN a las actuales. Solo en borrador (422 si no).</summary>
    public async Task<SalesOrderDto> UpdateAsync(Guid publicId, SalesOrderRequest req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        await EnsureCanEditAsync(publicId, ct);   // 2026-12-30: la de otro vendedor, solo con sales.editothers y firmando
        var (notes, notesError) = SalesRules.NormalizeNotes(req.Notes);
        if (notesError is not null) throw new ValidationException("notes", notesError);
        var step = ParseStep(req.Step);   // Lote 223
        var peek = await db.Set<SalesOrder>().Where(o => o.PublicId == publicId).Select(o => new { o.SalesOrderId, o.StatusCodeId, o.ClientId, o.RequestedDate }).FirstOrDefaultAsync(ct) ?? throw NotFound();
        await EnsureDraftAsync(peek.StatusCodeId, ct);
        await SalesAuthQueries.EnsureNotAwaitingAsync(db, peek.SalesOrderId, ct);   // Lote 258: esperando autorización por vencido no se edita (409)

        var clientId = peek.ClientId;
        if (req.ClientPublicId is not null) clientId = (await ResolveClientAsync(req.ClientPublicId, ct)).ClientId;
        // Lote 222: los datos nuevos (si cambió el cliente y no mandan la forma de pago, se vuelve a prellenar con la del cliente nuevo)
        var currentOrder = await db.Set<SalesOrder>().AsNoTracking().FirstAsync(o => o.PublicId == publicId, ct);
        var termsClient = await db.Set<Client>().AsNoTracking().FirstAsync(c => c.ClientId == clientId, ct);
        var terms = await PlanTermsAsync(req, termsClient, currentOrder, clientId != peek.ClientId, ct);
        Warehouse? warehouse = req.WarehousePublicId is null ? null : await ResolveWarehouseAsync(req.WarehousePublicId, ct);
        int? consigneeId = req.ConsigneePublicId is null ? null : await ResolveConsigneeAsync(req.ConsigneePublicId, ct);
        // Lote 221: el precio de cada línea se resuelve hoy para el cliente (lista del cliente > lista general > producto); el que la línea ya tenía no se vuelve a autorizar
        var previousPrices = req.Lines is null ? null : (await db.Set<SalesOrderLine>().AsNoTracking().Where(l => l.SalesOrderId == peek.SalesOrderId)
            .ToListAsync(ct)).GroupBy(l => l.ProductId).ToDictionary(g => g.Key, g => clientId == peek.ClientId ? KeptPrice.Of(g.First()) : new KeptPrice(g.First().UnitPrice));   // 2026-12-30: con la copia de su paquete (la oferta del cliente anterior no es del nuevo)
        var planned = req.Lines is null ? null : await PlanLinesAsync(req.Lines, clientId, clock.Today, previousPrices, ct, SalesDraftStepRules.LinesOptional(step));
        var priced = planned is null ? null : await PriceAsync(planned, clientId, peek.RequestedDate, ct);
        if (step is not null)
        {
            // Lote 223: lo que el paso exige, con la orden como va a quedar (las líneas que mandan o las que ya tiene; el consignatario y la entrega igual)
            var lineCount = planned?.Count ?? await db.Set<SalesOrderLine>().CountAsync(l => l.SalesOrderId == peek.SalesOrderId, ct);
            var finalConsignee = req.ClearConsignee == true ? null : consigneeId ?? currentOrder.ConsigneeId;
            EnsureStep(step, lineCount, terms.DeliveryModeGiven ? terms.DeliveryMode : currentOrder.DeliveryMode, finalConsignee is not null);
        }
        // Lote 244: el vendedor del borrador. ClearSeller = volver a la propuesta; uno nuevo se valida contra el cliente final; si cambió el cliente y la
        // elección que había ya no vale, vuelve a la propuesta sin error (la respuesta lo refleja).
        var sellerUserId = currentOrder.SellerUserId;
        if (req.ClearSeller == true) sellerUserId = null;
        else if (req.SellerUserId is int chosenSeller)
        {
            await ValidateSellerChoiceAsync(clientId, chosenSeller, ct);
            sellerUserId = chosenSeller;
        }
        else if (clientId != peek.ClientId && !await SellerChoiceStillValidAsync(clientId, sellerUserId, ct)) sellerUserId = null;

        await db.RunInTransactionAsync(async ct2 =>
        {
            var order = await db.Set<SalesOrder>().AsTracking().Include(o => o.Lines).ThenInclude(l => l.Components).FirstOrDefaultAsync(o => o.PublicId == publicId, ct2) ?? throw NotFound();
            await EnsureDraftAsync(order.StatusCodeId, ct2);
            await SalesAuthQueries.EnsureNotAwaitingAsync(db, order.SalesOrderId, ct2);   // Lote 258
            order.ClientId = clientId;
            order.SellerUserId = sellerUserId;   // Lote 244: solo en borrador (la copia de una solicitada no se toca: arriba ya dio 422)
            if (warehouse is not null) order.WarehouseId = warehouse.WarehouseId;
            if (req.ClearConsignee == true) order.ConsigneeId = null;
            else if (consigneeId is int c) order.ConsigneeId = c;
            if (req.ClearRequiredDate == true) order.RequiredDate = null;
            else if (req.RequiredDate is DateOnly rd) order.RequiredDate = rd;
            if (req.Notes is not null) order.Notes = notes;
            if (priced is not null)
            {
                // Lote 69: la foto de componentes de un kit se conserva al guardar de nuevo el borrador (incluidas las piezas ajustadas) salvo que el vendedor mande otras
                // Lote 230: con sus sustituciones
                var kept = order.Lines.Where(l => l.Components.Count > 0).GroupBy(l => l.ProductId).ToDictionary(g => g.Key, g => g.First().Components);
                priced = priced.Select(p => p.Line.Components is not null && !p.Line.CustomComponents && kept.TryGetValue(p.Line.Product.ProductId, out var old)
                    ? p with { Line = p.Line with { Components = SnapshotOf(old), Substituted = SubstitutedOf(old) } } : p).ToList();
                db.Set<SalesOrderLineComponent>().RemoveRange(order.Lines.SelectMany(l => l.Components));   // la foto de cada línea se va con ella
                db.Set<SalesOrderLine>().RemoveRange(order.Lines);
                order.Lines.Clear();
                ApplyLines(order, priced);
            }
            else if (req.ClientPublicId is not null)
            {
                // cambió el cliente: el impuesto depende de su exención, se recalcula con las mismas líneas
                // Lote 221: y el precio de lista también (la línea con el precio resuelto del cliente anterior toma el del nuevo; una excepción con sales.price se queda)
                // Lote 247: cada cliente con su cadena activa; la copia del origen se recalcula con la resolución del cliente nuevo (también en la excepción)
                var lineProductIds = order.Lines.Select(l => l.ProductId).Distinct().ToList();
                var lineProducts = await db.Set<Product>().AsNoTracking().Where(p => lineProductIds.Contains(p.ProductId)).ToListAsync(ct2);
                var oldChain = await Teikem.Infrastructure.Clients.ClientChainQueries.ActiveChainOfClientAsync(db, peek.ClientId, ct2);
                var newChain = clientId == peek.ClientId ? oldChain : await Teikem.Infrastructure.Clients.ClientChainQueries.ActiveChainOfClientAsync(db, clientId, ct2);
                var oldPrices = await PriceListQueries.ResolveAsync(db, lineProducts, peek.ClientId, oldChain, clock.Today, ct2);
                var newPrices = clientId == peek.ClientId ? oldPrices : await PriceListQueries.ResolveAsync(db, lineProducts, clientId, newChain, clock.Today, ct2);
                // 2026-12-15 (requerimiento 7): con OTRO cliente, el precio que se conserva se vuelve a revisar para él: por debajo de su mínimo toma el precio del
                // cliente nuevo; un AJUSTE del vendedor (permitido para el cliente anterior) que el nuevo no permite, también, salvo que quien guarda tenga sales.price
                // (no falla: el borrador cambia de cliente y queda con un precio válido). La excepción de siempre con sales.price se conserva como antes.
                var changed = clientId != peek.ClientId;
                var oldFloors = changed ? await PriceListQueries.FloorsAsync(db, peek.ClientId, clock.Today, lineProductIds, ct2) : new Dictionary<int, decimal>();
                var newFloors = changed ? await PriceListQueries.FloorsAsync(db, clientId, clock.Today, lineProductIds, ct2) : new Dictionary<int, decimal>();
                bool? canPriceNew = null;
                var kept = new Dictionary<int, decimal>();
                var packs = new Dictionary<int, OfferPack>();   // 2026-12-30: el paquete de la oferta de cada línea (el del cliente nuevo; con el mismo cliente, la copia que tenía)
                foreach (var l in order.Lines)
                {
                    var keep = PriceListRules.RepriceOnClientChange(l.UnitPrice, oldPrices[l.ProductId].Price, newPrices[l.ProductId].Price);
                    if (changed && newPrices[l.ProductId].Price is decimal np)
                    {
                        var d = SalesPriceFloorRules.Decide(keep, np, null, newFloors.TryGetValue(l.ProductId, out var nf) ? nf : null);
                        var wasAdjusted = SalesPriceFloorRules.Decide(keep, oldPrices[l.ProductId].Price, null, oldFloors.TryGetValue(l.ProductId, out var of) ? of : null)
                            == SalesPriceDecision.Adjusted;
                        if (d == SalesPriceDecision.NeedsPermission && wasAdjusted) canPriceNew ??= await permissions.HasPermissionAsync(PermissionCatalog.SalesPrice, ct2);
                        if (d == SalesPriceDecision.BelowMinimum || (d == SalesPriceDecision.NeedsPermission && wasAdjusted && canPriceNew != true)) keep = np;
                    }
                    kept[l.SalesOrderLineId] = keep;
                    packs[l.SalesOrderLineId] = PackPriceRules.OfferPackFor(keep, newPrices[l.ProductId], changed ? null : KeptPrice.Of(l));
                }
                var again = await PriceAsync(order.Lines.OrderBy(l => l.LineNo).Select(l => new PlannedLine(lineProducts.First(p => p.ProductId == l.ProductId), l.QtyOrdered,
                        kept[l.SalesOrderLineId], l.LotId,
                        l.Components.Count == 0 ? null : SnapshotOf(l.Components), Substituted: SubstitutedOf(l.Components),
                        Resolved: newPrices[l.ProductId], ChainId: newChain, Pending: l.QtyPendingConfirm, Pack: packs[l.SalesOrderLineId].Pack, PackOnly: packs[l.SalesOrderLineId].PackOnly)).ToList(),   // 2026-12-15: lo por confirmar se conserva
                    clientId, order.RequestedDate, ct2);
                db.Set<SalesOrderLineComponent>().RemoveRange(order.Lines.SelectMany(l => l.Components));
                db.Set<SalesOrderLine>().RemoveRange(order.Lines);
                order.Lines.Clear();
                ApplyLines(order, again);
            }
            ApplyTerms(order, terms);   // Lote 222
            await RecalculateShippingAsync(order, ct2);
            await NoteLoosenForAuditAsync(terms, ct2);   // Lote 260
            // Lote 263: la zona del borrador con el cliente, el consignatario y la entrega como quedan (el día de despacho se fija al solicitar)
            order.DispatchZoneId = await SalesOrderZoneResolver.ResolveAsync(db, order.ClientId, order.ConsigneeId, order.DeliveryMode, ct2);
            if (db.SignedEditNote is not null) db.Entry(order).Property(o => o.UpdatedAtUtc).IsModified = true;   // 2026-12-30: firmada, siempre deja su registro en la bitácora
            await db.SaveGuardedAsync(SalesRules.Concurrency, ct2);
        }, ct);
        return await WithLinePricesAsync(await GetAsync(publicId, ct), planned, clientId, clock.Today, ct);   // Lote 229
    }

    // ---------------------------------------------------------------- piezas

    private static NotFoundException NotFound() => new("Orden de venta", feminine: true);

    private async Task EnsureDraftAsync(int statusCodeId, CancellationToken ct)
    {
        if ((await StatusMapAsync(ct))[statusCodeId].Code != SalesOrderStatuses.Draft) throw new StatusRuleException(SalesRules.OnlyDraftEditable);
    }

    /// <summary>Lote 223: el paso del pedido guiado (vacío = guardado normal). 400 si no es uno de los cuatro.</summary>
    private static string? ParseStep(string? value)
    {
        var (step, error) = SalesDraftStepRules.ParseStep(value);
        if (error is not null) throw new ValidationException("step", error);
        return step;
    }

    /// <summary>Lote 223: lo que exige cada paso del pedido guiado: productos desde PRODUCTS; a dónde se entrega (si es entrega) desde DELIVERY.</summary>
    private static void EnsureStep(string? step, int lineCount, string? deliveryMode, bool hasConsignee)
    {
        if (step is null) return;
        if (SalesDraftStepRules.NeedsLines(step) && lineCount == 0) throw new ValidationException("lines", SalesRules.LinesRequired);
        if (SalesDraftStepRules.ChecksDelivery(step) && SalesDraftStepRules.MissingConsignee(deliveryMode, hasConsignee))
            throw new ValidationException("consigneePublicId", SalesDraftStepRules.ConsigneeRequired);
    }

    private async Task<Client> ResolveClientAsync(Guid? publicId, CancellationToken ct)
    {
        if (publicId is null) throw new ValidationException("clientPublicId", SalesRules.ClientRequired);
        var client = await db.Set<Client>().AsNoTracking().FirstOrDefaultAsync(c => c.PublicId == publicId, ct) ?? throw new NotFoundException("Cliente");
        if (!client.IsActive) throw new StatusRuleException(SalesRules.ClientInactive);
        return client;
    }

    private async Task<int?> ResolveConsigneeAsync(Guid? publicId, CancellationToken ct)
    {
        if (publicId is null) return null;
        var id = await db.Set<Location>().AsNoTracking().Where(l => l.PublicId == publicId && l.IsActive).Select(l => (int?)l.LocationId).FirstOrDefaultAsync(ct);
        return id ?? throw new NotFoundException("Consignatario");
    }

    private async Task<Warehouse> ResolveWarehouseAsync(Guid? publicId, CancellationToken ct)
    {
        if (publicId is Guid id)
        {
            var w = await db.Set<Warehouse>().AsNoTracking().FirstOrDefaultAsync(x => x.PublicId == id, ct) ?? throw new NotFoundException("Almacén");
            if (!w.IsActive) throw new StatusRuleException(SalesRules.WarehouseInactive);
            return w;
        }
        // Lote 235 (Luis): sin almacén indicado se toma el ALMACÉN PRINCIPAL de la compañía (el marcado en Almacenes o, si ninguno lo está, el activo más
        // antiguo). Las pantallas de venta lo muestran ya escogido cuando hay varios; quien necesite otro lo manda en warehousePublicId.
        var mainId = await WarehouseService.MainWarehouseIdAsync(db, ct) ?? throw new StatusRuleException(SalesRules.NoActiveWarehouse);
        return await db.Set<Warehouse>().AsNoTracking().FirstAsync(w => w.WarehouseId == mainId, ct);
    }

    /// <summary>
    /// Valida las líneas (producto propio y activo, sin repetir, cantidad, precio) y resuelve el precio por omisión; el cambio de precio exige sales.price.
    /// Lote 221: el precio por omisión sale de la lista vigente del cliente, si no de la general y si no del precio de venta del producto (PriceListRules.Resolve); un
    /// precio distinto exige sales.price salvo que sea el que la línea ya tenía en el borrador (previousPrices). Una oferta fuera de vigencia no se vende.
    /// 2026-12-30: si el precio es el de la oferta que ganó, la línea lleva su paquete (PackPriceRules.OfferPackFor); con un precio escrito a mano, no. Lo que se CONFIRMA
    /// (KeptPrice.Confirmed) ya se vendió: lleva la copia de su línea y su regla de paquete la revisó ConfirmPendingAsync.
    /// </summary>
    private async Task<List<PlannedLine>> PlanLinesAsync(IReadOnlyList<SalesOrderLineRequest>? lines, int clientId, DateOnly date, IReadOnlyDictionary<int, KeptPrice>? previousPrices,
        CancellationToken ct, bool allowEmpty = false)
    {
        if (lines is null || lines.Count == 0)
        {
            if (allowEmpty) return new List<PlannedLine>();   // Lote 223: el paso del cliente del pedido guiado guarda el borrador sin productos
            throw new ValidationException("lines", SalesRules.LinesRequired);
        }
        if (lines.Count > SalesRules.MaxLines) throw new ValidationException("lines", SalesRules.TooManyLines);
        var ids = lines.Where(l => l.ProductPublicId is not null).Select(l => l.ProductPublicId!.Value).Distinct().ToList();
        var products = await db.Set<Product>().AsNoTracking().Where(p => ids.Contains(p.PublicId)).ToDictionaryAsync(p => p.PublicId, ct);
        var serialId = await lookups.GetIdAsync(LookupDomains.TrackingType, TrackingTypes.Serial, ct);
        var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);   // Lote 69
        var chainId = await Teikem.Infrastructure.Clients.ClientChainQueries.ActiveChainOfClientAsync(db, clientId, ct);   // Lote 247: la cadena activa, una vez
        var resolved = await PriceListQueries.ResolveAsync(db, products.Values, clientId, chainId, date, ct);   // Lote 221 (y 229: ofertas; 247: cadena)
        var floors = await PriceListQueries.FloorsAsync(db, clientId, date, products.Values.Select(p => p.ProductId).ToList(), ct);   // 2026-12-15 (requerimiento 7)
        var offerKits = products.Values.Where(x => x.IsOfferKit).Select(x => x.ProductId).ToList();   // Lote 231: kits de oferta (de la biblioteca)
        var offersForKits = offerKits.Count == 0 ? Array.Empty<OfferView>() : await PriceListQueries.OffersInEffectAsync(db, clientId, date, offerKits, ct, chainId);
        var seen = new HashSet<int>();
        var result = new List<PlannedLine>();
        var canPrice = false;
        var checkedPrice = false;
        for (var i = 0; i < lines.Count; i++)
        {
            var l = lines[i];
            if (l.ProductPublicId is null) throw new ValidationException($"lines[{i}].productPublicId", SalesRules.ProductRequired);
            var product = products.GetValueOrDefault(l.ProductPublicId.Value) ?? throw new NotFoundException("Producto");
            if (!product.IsActive) throw new StatusRuleException(SalesRules.ProductInactive);
            if (product.ClientId is not null) throw new StatusRuleException(SalesRules.ProductNotOwn);
            if (product.TrackingTypeLookupId == serialId) throw new StatusRuleException(SalesRules.SerialNotSupported);
            if (!seen.Add(product.ProductId)) throw new ValidationException($"lines[{i}].productPublicId", SalesRules.ProductRepeated);
            if (product.IsOfferKit && !OfferKitRules.IsOnSale(product.ProductId, clientId, date, offersForKits, chainId))   // Lote 231: solo en una oferta publicada y vigente para el cliente (247: o su cadena)
                throw new StatusRuleException(OfferKitRules.NotOnSale(product.Sku));
            var qtyError = SalesRules.QuantityError(l.Quantity);
            if (qtyError is not null) throw new ValidationException($"lines[{i}].quantity", qtyError);
            // 2026-12-15 (requerimiento 6): «Se vende solo por paquete» = múltiplos de su paquete de venta (también el kit que la tenga; sus piezas no). 2026-12-30: la regla
            // sale de donde sale el precio para ESE cliente (lista que ganó o ficha; con un precio a mano, la del que se habría cobrado)
            var rule = resolved[product.ProductId];
            var keptPrice = previousPrices?.GetValueOrDefault(product.ProductId);
            if (keptPrice?.Confirmed != true && SalesPackRules.ValidateMultiple(l.Quantity!.Value, rule.SellByPack, rule.SalePackQty, product.Sku) is string packError)
                throw new ValidationException($"lines[{i}].quantity", packError);
            // 2026-12-15 (requerimiento 9): lo que queda «por confirmar» (por omisión nada); también en múltiplos del paquete, así lo confirmado también lo es
            var pending = l.PendingQuantity ?? 0m;
            if (SalesPendingConfirmRules.PendingError(l.PendingQuantity, l.Quantity.Value) is string pendingError)
                throw new ValidationException($"lines[{i}].pendingQuantity", pendingError);
            if (pending > 0m && SalesPackRules.ValidateMultiple(pending, rule.SellByPack, rule.SalePackQty, product.Sku) is string pendingPack)
                throw new ValidationException($"lines[{i}].pendingQuantity", pendingPack);
            var priceError = SalesRules.PriceError(l.UnitPrice);
            if (priceError is not null) throw new ValidationException($"lines[{i}].unitPrice", priceError);

            decimal price;
            var listPrice = resolved[product.ProductId].Price;   // Lote 221: lista del cliente > lista general > precio de venta del producto
            if (l.UnitPrice is decimal given)
            {
                // escribir un precio distinto del de lista exige el permiso; 2026-12-15 (requerimiento 7): salvo el ajuste del vendedor (hacia abajo, hasta el
                // mínimo de la combinación producto + cliente), y nunca por debajo del mínimo (tampoco con sales.price)
                var floor = floors.TryGetValue(product.ProductId, out var fl) ? fl : (decimal?)null;
                var decision = SalesPriceFloorRules.Decide(given, listPrice, keptPrice?.UnitPrice, floor);
                if (decision == SalesPriceDecision.BelowMinimum)
                    throw new ValidationException($"lines[{i}].unitPrice", SalesPriceFloorRules.BelowMinimum(product.Sku, floor!.Value));
                if (decision == SalesPriceDecision.NeedsPermission)
                {
                    if (!checkedPrice) { canPrice = await permissions.HasPermissionAsync(PermissionCatalog.SalesPrice, ct); checkedPrice = true; }
                    if (!canPrice) throw new ForbiddenException(SalesRules.PriceNeedsPermission);
                }
                price = given;
            }
            else price = listPrice ?? throw new ValidationException($"lines[{i}].unitPrice", SalesRules.NoPrice(product.Sku));

            if (l.LotId is int lotId
                && !await db.Set<InventoryLot>().AsNoTracking().AnyAsync(x => x.LotId == lotId && x.ProductId == product.ProductId, ct))
                throw new NotFoundException("Lote");
            IReadOnlyList<(int ProductId, decimal Quantity)>? components = null;
            IReadOnlyDictionary<int, int>? substituted = null;   // Lote 230
            if (kitTypeId is not null && product.ProductTypeLookupId == kitTypeId)
            {
                if (l.Quantity!.Value != Math.Floor(l.Quantity.Value)) throw new ValidationException($"lines[{i}].quantity", SalesRules.KitQuantityWhole(product.Sku));
                if (pending != Math.Floor(pending)) throw new ValidationException($"lines[{i}].pendingQuantity", SalesRules.KitQuantityWhole(product.Sku));
                (components, substituted) = await KitSnapshotAsync(product, l.Components, i, ct);
            }
            else if (l.Components is { Count: > 0 }) throw new ValidationException($"lines[{i}].components", KitRules.NotAKit(product.Sku));
            var pack = PackPriceRules.OfferPackFor(price, rule, keptPrice);
            result.Add(new PlannedLine(product, SalesPendingConfirmRules.Confirmed(l.Quantity!.Value, pending), price, l.LotId, components, l.Components is { Count: > 0 }, substituted,
                resolved[product.ProductId], chainId, pending, pack.Pack, pack.PackOnly));
        }
        return result;
    }

    /// <summary>
    /// Lote 69 — los componentes que lleva una línea de kit: los del catálogo o, si el kit es «ajustable al pedir» y el vendedor los mandó, los suyos (activos, normales,
    /// propios, sin repetir). Un kit sin componentes no se vende.
    /// Lote 230: las piezas que mandan pueden traer sustituciones (substitutesProductPublicId), también en un kit fijo (ValidateSubstitutionsAsync); devuelve además
    /// pieza real → pieza original.
    /// Lote 231: sustituir o ajustar piezas solo en un kit de OFERTA (Product.IsOfferKit); cualquier otro kit (el kit armado, un kit viejo) va con sus piezas (400).
    /// </summary>
    private async Task<(IReadOnlyList<(int ProductId, decimal Quantity)> Components, IReadOnlyDictionary<int, int>? Substituted)> KitSnapshotAsync(Product kit,
        IReadOnlyList<KitComponentRequest>? custom, int lineIndex, CancellationToken ct)
    {
        if (custom is { Count: > 0 })
        {
            if (!kit.IsOfferKit) throw new ValidationException($"lines[{lineIndex}].components", OfferKitRules.PiecesFixed(kit.Sku));   // Lote 231: solo el kit de oferta cambia piezas
            if (!kit.KitAdjustable && !HasSubstitutions(custom)) throw new ValidationException($"lines[{lineIndex}].components", SalesRules.KitNotAdjustable(kit.Sku));
            if (custom.Count > KitCodes.MaxComponents) throw new ValidationException($"lines[{lineIndex}].components", KitRules.TooManyComponents());
            var ids = custom.Where(c => c.ProductPublicId is not null).Select(c => c.ProductPublicId!.Value).ToList();
            var products = await db.Set<Product>().AsNoTracking().Where(p => ids.Contains(p.PublicId)).ToDictionaryAsync(p => p.PublicId, ct);
            var kitTypeId = await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct);
            var seen = new HashSet<Guid>();
            var result = new List<(int, decimal)>();
            for (var j = 0; j < custom.Count; j++)
            {
                var field = $"lines[{lineIndex}].components[{j}]";
                if (custom[j].ProductPublicId is not Guid pid) throw new ValidationException(field, "Indique el producto del componente.");
                if (custom[j].Quantity is not decimal q || q <= 0m) throw new ValidationException(field, KitRules.ComponentQuantity);
                var p = products.GetValueOrDefault(pid) ?? throw new NotFoundException(KitRules.ComponentNotFound);
                if (!seen.Add(pid)) throw new ValidationException(field, KitRules.DuplicateComponent(p.Sku));
                if (p.ProductId == kit.ProductId) throw new ValidationException(field, KitRules.SelfComponent(p.Sku));
                if (p.ProductTypeLookupId == kitTypeId) throw new ValidationException(field, KitRules.ComponentIsKit(p.Sku));
                if (!p.IsActive) throw new ValidationException(field, KitRules.ComponentInactive(p.Sku));
                if (p.ClientId != kit.ClientId) throw new ValidationException(field, KitRules.ComponentOtherOwner(p.Sku));
                result.Add((p.ProductId, q));
            }
            var substituted = HasSubstitutions(custom) ? await ValidateSubstitutionsAsync(kit, custom, result, lineIndex, ct) : null;   // Lote 230
            return (result, substituted);
        }
        var catalog = await db.Set<ProductKitComponent>().AsNoTracking().Where(c => c.KitProductId == kit.ProductId).OrderBy(c => c.SortOrder).Select(c => new { c.ComponentProductId, c.Quantity }).ToListAsync(ct);
        if (catalog.Count == 0) throw new ValidationException($"lines[{lineIndex}].productPublicId", SalesRules.KitWithoutComponents(kit.Sku));
        return (catalog.Select(c => (c.ComponentProductId, c.Quantity)).ToList(), null);
    }

    /// <summary>Lote 230: la foto guardada de una línea como piezas (real, cantidad) y como pieza real → original de las sustituidas.</summary>
    private static IReadOnlyList<(int ProductId, decimal Quantity)> SnapshotOf(IEnumerable<SalesOrderLineComponent> components)
        => components.OrderBy(c => c.SalesOrderLineComponentId).Select(c => (c.ComponentProductId, c.Quantity)).ToList();

    private static IReadOnlyDictionary<int, int>? SubstitutedOf(IEnumerable<SalesOrderLineComponent> components)
    {
        var map = components.Where(c => c.SubstitutedProductId is not null).ToDictionary(c => c.ComponentProductId, c => c.SubstitutedProductId!.Value);
        return map.Count == 0 ? null : map;
    }

    /// <remarks>Lote 249: Reason = la razón del impuesto que dio el cálculo (TaxReasons; null sin el módulo TAX): se copia en SalesOrderLine.TaxReason.</remarks>
    private sealed record PricedLine(PlannedLine Line, decimal Subtotal, decimal TaxAmount, decimal TaxRatePct, int? TaxRateId, bool IsExempt, string? Reason = null);

    /// <summary>Calcula el impuesto de cada línea (si el módulo TAX está encendido) y devuelve las líneas con su copia. 2026-12-30: sobre el NETO (importe − descuento por paquete).</summary>
    private async Task<List<PricedLine>> PriceAsync(IReadOnlyList<PlannedLine> lines, int clientId, DateOnly date, CancellationToken ct)
    {
        if (lines.Count == 0) return new List<PricedLine>();   // Lote 223: borrador sin productos (paso del cliente)
        var amounts = lines.Select(l => l.Net).ToList();
        if (!await modules.IsEnabledAsync(ModuleKeys.Tax, ct))
            return lines.Select((l, i) => new PricedLine(l, amounts[i], 0m, 0m, null, false)).ToList();
        var calc = await tax.CalculateAsync(new TaxCalcRequest(clientId, date,
            lines.Select((l, i) => new TaxCalcLineRequest(i.ToString(), l.Product.ProductId, null, amounts[i])).ToList()), ct);
        return lines.Select((l, i) =>
        {
            var r = calc.Lines[i];
            return new PricedLine(l, r.Net, r.TaxAmount, r.TaxRatePct, r.TaxRateId, r.IsTaxExempt, r.Reason);
        }).ToList();
    }

    private void ApplyLines(SalesOrder order, IReadOnlyList<PricedLine> lines)
    {
        var no = 0;
        foreach (var p in lines)
        {
            var line = new SalesOrderLine
            {
                TenantId = order.TenantId, LineNo = ++no, ProductId = p.Line.Product.ProductId, LotId = p.Line.LotId, QtyOrdered = p.Line.Quantity, UnitPrice = p.Line.UnitPrice,
                TaxRateId = p.TaxRateId, TaxRatePct = p.TaxRatePct, TaxAmount = p.TaxAmount, IsTaxExempt = p.IsExempt, TaxReason = p.Reason,
                QtyPendingConfirm = p.Line.Pending,   // 2026-12-15 (requerimiento 9)
            };
            PackPriceRules.Apply(line, p.Line.Pack, p.Line.PackOnly);   // 2026-12-30: la copia del paquete de la oferta y el descuento del renglón
            // Lote 247: la copia del origen del precio (UnitPrice sigue siendo el que dio el usuario; distinto de ResolvedUnitPrice = precio manual con sales.price)
            if (p.Line.Resolved is { } resolved) SetPriceOrigin(line, PriceOriginRules.Copy(resolved, p.Line.ChainId));
            foreach (var c in p.Line.Components ?? Array.Empty<(int ProductId, decimal Quantity)>())
                line.Components.Add(new SalesOrderLineComponent { TenantId = order.TenantId, ComponentProductId = c.ProductId, Quantity = c.Quantity,
                    SubstitutedProductId = p.Line.Substituted is not null && p.Line.Substituted.TryGetValue(c.ProductId, out var original) ? original : null });   // Lote 230
            order.Lines.Add(line);
        }
        order.Subtotal = lines.Sum(l => l.Subtotal);
        order.TaxAmount = lines.Sum(l => l.TaxAmount);
        order.PendingConfirmQty = order.Lines.Sum(l => l.QtyPendingConfirm);   // 2026-12-15 (requerimiento 9)
    }

    /// <summary>Lote 247: escribe en la línea la copia del origen de su precio (DECISIÓN 12).</summary>
    private static void SetPriceOrigin(SalesOrderLine line, PriceOrigin origin)
        => (line.PriceSource, line.PriceListId, line.OfferId, line.PriceChainId, line.ResolvedUnitPrice)
            = (origin.Source, origin.PriceListId, origin.OfferId, origin.PriceChainId, origin.ResolvedUnitPrice);

    // ---------------------------------------------------------------- DTOs

    private sealed record StatusInfo(string Code, string Label, string Color);

    private async Task<Dictionary<int, StatusInfo>> StatusMapAsync(CancellationToken ct)
        => (await db.StatusCodes.AsNoTracking().Where(s => s.Entity == SalesCodes.StatusDomain).ToListAsync(ct))
            .ToDictionary(s => s.StatusCodeId, s => new StatusInfo(s.InternalCode, MultilingualText.Resolve(s.LabelJson, T.Lang) ?? s.InternalCode, s.ColorHex ?? "#9CA3AF"));

    private async Task<List<SalesOrderListItemDto>> ToListItemsAsync(IReadOnlyList<SalesOrder> orders, Dictionary<int, StatusInfo> map, CancellationToken ct)
    {
        var ids = orders.Select(o => o.SalesOrderId).ToList();
        var lineStats = await db.Set<SalesOrderLine>().Where(l => ids.Contains(l.SalesOrderId)).GroupBy(l => l.SalesOrderId)
            .Select(g => new { Id = g.Key, Count = g.Count(l => !(l.QtyOrdered == 0 && l.IsClosed)), Back = g.Any(l => l.QtyBackordered > 0 && !l.IsClosed) }).ToDictionaryAsync(x => x.Id, ct);   // Lote 249: sin las quitadas
        // 2026-12-15: lo por confirmar en dinero (2026-12-30: con el precio por paquete de su línea; se calcula aquí, no en SQL)
        var pendingAmounts = !orders.Any(o => o.PendingConfirmQty > 0m) ? new Dictionary<int, decimal>()
            : (await db.Set<SalesOrderLine>().AsNoTracking().Where(l => ids.Contains(l.SalesOrderId) && l.QtyPendingConfirm > 0).ToListAsync(ct))
                .GroupBy(l => l.SalesOrderId).ToDictionary(g => g.Key, g => g.Sum(PendingAmountOf));
        var pendingIds = (await db.Set<SalesOrderChange>().AsNoTracking().Where(c => ids.Contains(c.SalesOrderId) && c.IsPending).Select(c => c.SalesOrderId).ToListAsync(ct)).ToHashSet();
        var clients = await db.Set<Client>().Where(c => orders.Select(o => o.ClientId).Contains(c.ClientId)).ToDictionaryAsync(c => c.ClientId, ct);
        var warehouses = await db.Set<Warehouse>().Where(w => orders.Select(o => o.WarehouseId).Contains(w.WarehouseId)).ToDictionaryAsync(w => w.WarehouseId, ct);
        var users = await UserNamesAsync(orders.Where(o => o.RequestedBy is not null).Select(o => o.RequestedBy!.Value), ct);
        var assignees = await UserNamesAsync(orders.Where(o => o.AssignedToUserId is not null).Select(o => o.AssignedToUserId!.Value), ct);
        var sellers = await UserNamesAsync(orders.Where(o => o.SellerUserId is not null).Select(o => o.SellerUserId!.Value), ct);   // Lote 244: solo de las columnas
        var routes = await RouteNamesAsync(orders.Where(o => o.SalesRouteId is not null).Select(o => o.SalesRouteId!.Value), ct);
        // Lote 245: la cadena ACTUAL de cada cliente (en vivo), con los nombres en una consulta
        var chains = await Teikem.Infrastructure.Clients.ClientChainQueries.ChainsByIdAsync(db, clients.Values.Where(c => c.ChainId != null).Select(c => c.ChainId!.Value), ct);
        var awaiting = await AwaitingAuthorizationAsync(ids, ct);   // Lote 258: chip «Pendiente de autorización»
        var awaitingTerm = await AwaitingPaymentTermAsync(ids, ct);   // 2026-12-15: chip «Pendiente de autorización del cambio de término»
        var zones = await SalesOrderZoneResolver.ViewsAsync(db, orders.Where(o => o.DispatchZoneId != null).Select(o => o.DispatchZoneId!.Value), ct);   // Lote 263
        var today = clock.Today;
        return orders.Select(o =>
        {
            var s = map[o.StatusCodeId];
            var c = clients[o.ClientId];
            var w = warehouses[o.WarehouseId];
            var st = lineStats.GetValueOrDefault(o.SalesOrderId);
            var chain = c.ChainId is int chId ? chains.GetValueOrDefault(chId) : null;
            var z = o.DispatchZoneId is int zid ? zones.GetValueOrDefault(zid) : null;
            return new SalesOrderListItemDto(o.PublicId, o.Number, s.Code, s.Label, s.Color, c.PublicId, c.Name, w.PublicId, w.Name, o.RequestedDate, o.RequiredDate,
                o.Subtotal, o.TaxAmount, TotalOf(o), st?.Count ?? 0, st?.Back ?? false, o.RequestedBy is int u ? users.GetValueOrDefault(u) : null, o.CreatedAtUtc,
                o.AssignedToUserId, o.AssignedToUserId is int au ? assignees.GetValueOrDefault(au) : null,
                o.IsUrgent, o.AwaitingClientApproval, o.IsConsignment, o.PaymentChanged, ShippingRules.EffectiveMode(o.DeliveryMode, o.ConsigneeId is not null), o.ShippingCharge,   // Lote 222
                o.SalesRouteId is int sr ? routes.GetValueOrDefault(sr) : null, o.SellerUserId is int su ? sellers.GetValueOrDefault(su) : null,   // Lote 244
                chain?.Name, chain?.PublicId,   // Lote 245
                o.ParentSalesOrderId is not null, pendingIds.Contains(o.SalesOrderId))   // Lote 249
            {
                AwaitingAuthorization = awaiting.Contains(o.SalesOrderId),   // Lote 258
                AwaitingPaymentTermAuthorization = awaitingTerm.Contains(o.SalesOrderId),   // 2026-12-15
                PaymentLoosened = o.PaymentChangeNote is not null,   // Lote 260
                // Lote 263: zona, nivel y día de despacho
                DispatchZoneCode = z?.Code, ZoneGroupCode = z?.ZoneGroupCode, DispatchDate = o.DispatchDate,
                DispatchDay = IsOpenForDispatch(s.Code) ? DispatchDayRules.Classify(o.DispatchDate, today) : null,
                AfterCutoff = DispatchDayRules.MovedPastRequestDay(o.DispatchDate, o.RequestedAtUtc, clock.Zone),
                // 2026-12-15 (requerimiento 9): distintivo «Con líneas por confirmar» y cuánto es (fuera del total)
                HasPendingConfirm = o.PendingConfirmQty > 0m && s.Code != SalesOrderStatuses.Cancelled,
                PendingConfirmAmount = decimal.Round(pendingAmounts.GetValueOrDefault(o.SalesOrderId), 4, MidpointRounding.AwayFromZero),
            };
        }).ToList();
    }

    /// <summary>Lo por confirmar de una línea en dinero, con la copia de su paquete (2026-12-30).</summary>
    private static decimal PendingAmountOf(SalesOrderLine l) => SalesPendingConfirmRules.PendingAmount(l.QtyPendingConfirm, l.UnitPrice, l.QtyOrdered, PackPrice.Of(l.PackQty, l.PackPrice));

    /// <summary>Lote 263: una orden que el almacén todavía tiene que despachar (solicitada o despachada en parte).</summary>
    private static bool IsOpenForDispatch(string statusCode) => statusCode is SalesOrderStatuses.Requested or SalesOrderStatuses.Partial;

    private async Task<IReadOnlyList<SalesOrderDto>> ToDtosAsync(IReadOnlyList<SalesOrder> orders, CancellationToken ct)
    {
        var map = await StatusMapAsync(ct);
        var productIds = orders.SelectMany(o => o.Lines.Select(l => l.ProductId)).Distinct().ToList();
        var products = await db.Set<Product>().Where(p => productIds.Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, ct);
        var clientIds = orders.Select(o => o.ClientId).ToList();
        var clients = await db.Set<Client>().Where(c => clientIds.Contains(c.ClientId)).ToDictionaryAsync(c => c.ClientId, ct);
        var whIds = orders.Select(o => o.WarehouseId).ToList();
        var warehouses = await db.Set<Warehouse>().Where(w => whIds.Contains(w.WarehouseId)).ToDictionaryAsync(w => w.WarehouseId, ct);
        var consIds = orders.Where(o => o.ConsigneeId is not null).Select(o => o.ConsigneeId!.Value).ToList();
        var consignees = await db.Set<Location>().Where(l => consIds.Contains(l.LocationId)).ToDictionaryAsync(l => l.LocationId, ct);
        var users = await UserNamesAsync(orders.Where(o => o.RequestedBy is not null).Select(o => o.RequestedBy!.Value)
            .Concat(orders.Where(o => o.AssignedToUserId is not null).Select(o => o.AssignedToUserId!.Value)), ct);
        var dispatchInfo = await DispatchesOfAsync(orders.Select(o => o.SalesOrderId).ToList(), ct);
        var terms = await TermsOfAsync(orders, clients, ct);   // Lote 222
        var draftIds = orders.Where(o => map[o.StatusCodeId].Code == SalesOrderStatuses.Draft).Select(o => o.SalesOrderId).ToHashSet();
        var sellerViews = await SellerViewsAsync(orders, draftIds, ct);   // Lote 244: la copia o, en borrador, la elección / la propuesta
        var origins = await PriceOriginNamesAsync(orders.SelectMany(o => o.Lines).ToList(), ct);   // Lote 247: nombres ACTUALES de lista, oferta y cadena
        var family = await ChangeFamilyOfAsync(orders, map, ct);   // Lote 249: madre, adiciones y modificaciones
        var authStates = await AuthorizationStatesAsync(orders.Select(o => o.SalesOrderId).ToList(), ct);   // Lote 258: la autorización por vencido
        var termStates = await PaymentTermStatesAsync(orders.Select(o => o.SalesOrderId).ToList(), ct);   // 2026-12-15: la del cambio de término de pago
        var zones = await SalesOrderZoneResolver.ViewsAsync(db, orders.Where(o => o.DispatchZoneId != null).Select(o => o.DispatchZoneId!.Value), ct);   // Lote 263
        var today = clock.Today;
        var canEditOthers = await permissions.HasPermissionAsync(PermissionCatalog.SalesEditOthers, ct);   // 2026-12-30: la orden de otro vendedor y la firma de edición
        var others = await OthersEditViewsAsync(orders, canEditOthers, ct);
        // Lote 69: kits — la foto de componentes de cada línea y lo reservado de cada componente
        var allLineIds = orders.SelectMany(o => o.Lines.Select(l => l.SalesOrderLineId)).ToList();
        var snapshots = (await db.Set<SalesOrderLineComponent>().AsNoTracking().Where(c => allLineIds.Contains(c.SalesOrderLineId)).ToListAsync(ct))
            .GroupBy(c => c.SalesOrderLineId).ToDictionary(g => g.Key, g => g.ToList());
        var componentProducts = new Dictionary<int, Product>();
        var reservedBy = new Dictionary<(int LineId, int ProductId), decimal>();
        if (snapshots.Count > 0)
        {
            var cids = snapshots.Values.SelectMany(v => v.Select(c => c.ComponentProductId).Concat(v.Where(c => c.SubstitutedProductId != null).Select(c => c.SubstitutedProductId!.Value))).Distinct().ToList();   // Lote 230: y las piezas sustituidas
            componentProducts = await db.Set<Product>().Where(p => cids.Contains(p.ProductId)).ToDictionaryAsync(p => p.ProductId, ct);
            var kitLineIds = snapshots.Keys.ToList();
            reservedBy = (await db.Set<SalesOrderReservation>().AsNoTracking().Where(r => kitLineIds.Contains(r.SalesOrderLineId) && r.ProductId != null).ToListAsync(ct))
                .GroupBy(r => (r.SalesOrderLineId, r.ProductId!.Value)).ToDictionary(g => g.Key, g => g.Sum(r => r.Quantity));
        }
        return orders.Select(o =>
        {
            var s = map[o.StatusCodeId];
            var c = clients[o.ClientId];
            var w = warehouses[o.WarehouseId];
            var cons = o.ConsigneeId is int ci ? consignees.GetValueOrDefault(ci) : null;
            var sv = sellerViews.GetValueOrDefault(o.SalesOrderId);
            var fam = family.GetValueOrDefault(o.SalesOrderId);
            var z = o.DispatchZoneId is int zid ? zones.GetValueOrDefault(zid) : null;
            var lines = o.Lines.OrderBy(l => l.LineNo).Select(l =>
            {
                var p = products[l.ProductId];
                var snap = snapshots.GetValueOrDefault(l.SalesOrderLineId);
                var comps = snap?.Select(c =>
                {
                    var cp = componentProducts[c.ComponentProductId];
                    var orig = c.SubstitutedProductId is int so ? componentProducts.GetValueOrDefault(so) : null;   // Lote 230
                    return new SalesOrderLineComponentDto(cp.PublicId, cp.Sku, cp.Name, c.Quantity, c.Quantity * l.QtyOrdered, reservedBy.GetValueOrDefault((l.SalesOrderLineId, c.ComponentProductId)),
                        c.Quantity * l.QtyBackordered, c.Quantity * l.QtyShipped, orig?.PublicId, orig?.Sku, orig?.Name);
                }).ToList();
                var pl = l.PriceListId is int plid ? origins.Lists.GetValueOrDefault(plid) : null;
                var of = l.OfferId is int ofid ? origins.Offers.GetValueOrDefault(ofid) : null;
                var ch = l.PriceChainId is int chid ? origins.Chains.GetValueOrDefault(chid) : null;
                return new SalesOrderLineDto(l.SalesOrderLineId, l.LineNo, p.PublicId, p.Sku, p.Name, l.LotId, l.QtyOrdered, l.QtyReserved, l.QtyBackordered, l.QtyShipped, l.IsClosed,
                    l.UnitPrice, PackPriceRules.NetAmount(l.QtyOrdered, l.UnitPrice, l.DiscountAmount), l.TaxRatePct, l.TaxAmount, l.IsTaxExempt, comps is { Count: > 0 }, comps,
                    l.PriceSource, pl?.PublicId, pl?.Name, of?.PublicId, of?.Name, ch?.PublicId, ch?.Name, l.ResolvedUnitPrice, IsManualPrice(l),   // Lote 247
                    l.QtyOrdered == 0m && l.IsClosed, l.TaxReason, l.TaxOverrideNote,   // Lote 249
                    l.TaxReason == Teikem.Domain.Tax.TaxReasons.ManualOverride ? l.TaxComputedRatePct : null,
                    l.TaxReason == Teikem.Domain.Tax.TaxReasons.ManualOverride ? l.TaxComputedAmount : null,
                    l.QtyPendingConfirm, PendingAmountOf(l),   // 2026-12-15 (requerimiento 9)
                    SalesRules.LineAmount(l.QtyOrdered, l.UnitPrice), l.DiscountAmount, l.PackQty, l.PackPrice);   // 2026-12-30: importe, descuento por paquete y su copia
            }).ToList();
            var hasPending = s.Code != SalesOrderStatuses.Cancelled && o.Lines.Any(l => l.QtyPendingConfirm > 0m);
            return new SalesOrderDto(o.PublicId, o.Number, s.Code, s.Label, s.Color, c.PublicId, c.Name, cons?.PublicId, cons?.Name, w.PublicId, w.Name, o.RequestedDate, o.RequiredDate,
                o.Notes, o.Subtotal, o.TaxAmount, TotalOf(o), o.Lines.Any(l => SalesRules.IsBackordered(l.QtyBackordered, l.IsClosed)),
                o.RequestedBy is int u ? users.GetValueOrDefault(u) : null, o.RequestedAtUtc, o.CreatedAtUtc, lines, dispatchInfo.GetValueOrDefault(o.SalesOrderId) ?? new List<SalesDispatchInfoDto>(),
                o.AssignedToUserId, o.AssignedToUserId is int au ? users.GetValueOrDefault(au) : null, terms.GetValueOrDefault(o.SalesOrderId))   // Lote 222
            {
                // Lote 244: ruta de venta y vendedor
                SalesRouteId = sv?.RouteId, SalesRouteName = sv?.RouteName, SellerUserId = sv?.SellerUserId, SellerName = sv?.SellerName,
                SellerProposed = sv?.Proposed ?? false, SalesCopyAtUtc = o.SalesCopyAtUtc,
                // Lote 249: la familia de la orden (madre y adiciones) y sus modificaciones
                ParentPublicId = fam?.ParentPublicId, ParentNumber = fam?.ParentNumber, Additions = fam?.Additions ?? new List<SalesOrderAdditionRefDto>(),
                PendingChangePublicId = fam?.PendingPublicId, PendingChangeNo = fam?.PendingNo, ChangeCount = fam?.ChangeCount ?? 0,
                DiscountAmount = o.Lines.Sum(l => l.DiscountAmount),   // 2026-12-30: el ahorro por paquete de toda la orden (ya restado del subtotal)
                RowVersion = o.RowVersion is { Length: > 0 } rv ? Convert.ToBase64String(rv) : null,
                // Lote 258: la solicitud de autorización más reciente y si está pendiente
                Authorization = authStates.GetValueOrDefault(o.SalesOrderId),
                AwaitingAuthorization = authStates.GetValueOrDefault(o.SalesOrderId)?.Status == SalesAuthCodes.Pending,
                PaymentTermAuthorization = termStates.GetValueOrDefault(o.SalesOrderId),   // 2026-12-15
                AwaitingPaymentTermAuthorization = termStates.GetValueOrDefault(o.SalesOrderId)?.Status == SalesAuthCodes.Pending,
                // Lote 263: zona (forzada o por dirección), nivel con su hora de corte y día de despacho
                DispatchZoneCode = z?.Code, DispatchZoneName = z is null ? null : z.Name ?? z.Code, ZoneGroupCode = z?.ZoneGroupCode,
                ZoneGroupCutoffTime = Teikem.Domain.Fleet.ZoneGroupRules.FormatCutoff(z?.CutoffTime),
                DispatchZoneForced = z is not null && c.ForcedDispatchZoneId == z.ZoneId,
                DispatchDate = o.DispatchDate,
                DispatchDay = IsOpenForDispatch(s.Code) ? DispatchDayRules.Classify(o.DispatchDate, today) : null,
                AfterCutoff = DispatchDayRules.MovedPastRequestDay(o.DispatchDate, o.RequestedAtUtc, clock.Zone),
                // 2026-12-15 (requerimiento 9): lo por confirmar (fuera del total) y cómo se confirmaría hoy
                HasPendingConfirm = hasPending,
                PendingConfirmAmount = o.Lines.Sum(PendingAmountOf),
                PendingConfirmRoute = o.Lines.Any(l => l.QtyPendingConfirm > 0m)
                    ? SalesPendingConfirmRules.RouteCode(SalesPendingConfirmRules.RouteOf(s.Code, o.Lines.Any(l => l.QtyShipped > 0m),
                        o.ShippingInvoiced || o.Lines.Any(l => l.QtyInvoiced > 0m)))
                    : null,
                // 2026-12-30: ¿es de otro vendedor?, ¿puede editarla (firmando)? y hasta cuándo vale su firma
                IsOtherSellersOrder = others.ContainsKey(o.SalesOrderId), CanEditOthers = canEditOthers,
                EditSignatureValidUntilUtc = others.GetValueOrDefault(o.SalesOrderId)?.SignedUntilUtc,
            };
        }).ToList();
    }

    private sealed record ChangeFamilyView(Guid? ParentPublicId, string? ParentNumber, List<SalesOrderAdditionRefDto> Additions, Guid? PendingPublicId, int? PendingNo, int ChangeCount);

    /// <summary>Lote 249 — para el detalle: la madre (si es adición), las adiciones (con estatus y total) y las modificaciones (cuántas y la pendiente), en tres consultas.</summary>
    private async Task<Dictionary<int, ChangeFamilyView>> ChangeFamilyOfAsync(IReadOnlyList<SalesOrder> orders, Dictionary<int, StatusInfo> map, CancellationToken ct)
    {
        var ids = orders.Select(o => o.SalesOrderId).ToList();
        var parentIds = orders.Where(o => o.ParentSalesOrderId is not null).Select(o => o.ParentSalesOrderId!.Value).Distinct().ToList();
        var parents = parentIds.Count == 0 ? new Dictionary<int, (Guid PublicId, string Number)>()
            : (await db.Set<SalesOrder>().AsNoTracking().Where(o => parentIds.Contains(o.SalesOrderId)).Select(o => new { o.SalesOrderId, o.PublicId, o.Number }).ToListAsync(ct))
                .ToDictionary(o => o.SalesOrderId, o => (o.PublicId, o.Number));
        var children = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.ParentSalesOrderId != null && ids.Contains(o.ParentSalesOrderId.Value))
            .OrderBy(o => o.SalesOrderId).ToListAsync(ct);
        var changes = await db.Set<SalesOrderChange>().AsNoTracking().Where(c => ids.Contains(c.SalesOrderId))
            .Select(c => new { c.SalesOrderId, c.PublicId, c.ChangeNo, c.IsPending }).ToListAsync(ct);
        var result = new Dictionary<int, ChangeFamilyView>();
        foreach (var o in orders)
        {
            var parent = o.ParentSalesOrderId is int pid && parents.TryGetValue(pid, out var pr) ? pr : ((Guid, string)?)null;
            var adds = children.Where(c => c.ParentSalesOrderId == o.SalesOrderId).Select(c =>
            {
                var st = map.GetValueOrDefault(c.StatusCodeId);
                return new SalesOrderAdditionRefDto(c.PublicId, c.Number, st?.Code ?? string.Empty, st?.Label ?? string.Empty, TotalOf(c));
            }).ToList();
            var mine = changes.Where(c => c.SalesOrderId == o.SalesOrderId).ToList();
            var pending = mine.FirstOrDefault(c => c.IsPending);
            result[o.SalesOrderId] = new ChangeFamilyView(parent?.Item1, parent?.Item2, adds, pending?.PublicId, pending?.ChangeNo, mine.Count);
        }
        return result;
    }

    /// <summary>Lote 247: ¿el precio de la línea se escribió a mano? Solo con origen guardado (las líneas de antes del lote no lo tienen) y distinto del resuelto.</summary>
    private static bool IsManualPrice(SalesOrderLine l) => l.PriceSource is not null && l.ResolvedUnitPrice != l.UnitPrice;

    private sealed record OriginRef(Guid PublicId, string Name);
    private sealed record OriginNames(Dictionary<int, OriginRef> Lists, Dictionary<int, OriginRef> Offers, Dictionary<int, OriginRef> Chains);

    /// <summary>Lote 247: los nombres ACTUALES de las listas, ofertas y cadenas guardadas como origen del precio de las líneas (en lote: tres consultas como mucho).</summary>
    private async Task<OriginNames> PriceOriginNamesAsync(IReadOnlyList<SalesOrderLine> lines, CancellationToken ct)
    {
        var listIds = lines.Where(l => l.PriceListId is not null).Select(l => l.PriceListId!.Value).Distinct().ToList();
        var offerIds = lines.Where(l => l.OfferId is not null).Select(l => l.OfferId!.Value).Distinct().ToList();
        var chainIds = lines.Where(l => l.PriceChainId is not null).Select(l => l.PriceChainId!.Value).Distinct().ToList();
        var lists = listIds.Count == 0 ? new Dictionary<int, OriginRef>()
            : (await db.Set<PriceList>().AsNoTracking().Where(x => listIds.Contains(x.PriceListId)).Select(x => new { x.PriceListId, x.PublicId, x.Name }).ToListAsync(ct))
                .ToDictionary(x => x.PriceListId, x => new OriginRef(x.PublicId, x.Name));
        var offers = offerIds.Count == 0 ? new Dictionary<int, OriginRef>()
            : (await db.Set<Offer>().AsNoTracking().Where(x => offerIds.Contains(x.OfferId)).Select(x => new { x.OfferId, x.PublicId, x.Name }).ToListAsync(ct))
                .ToDictionary(x => x.OfferId, x => new OriginRef(x.PublicId, x.Name));
        var chains = (await Teikem.Infrastructure.Clients.ClientChainQueries.ChainsByIdAsync(db, chainIds, ct))
            .ToDictionary(kv => kv.Key, kv => new OriginRef(kv.Value.PublicId, kv.Value.Name));
        return new OriginNames(lists, offers, chains);
    }

    private async Task<Dictionary<int, string>> UserNamesAsync(IEnumerable<int> ids, CancellationToken ct)
    {
        var list = ids.Distinct().ToList();
        if (list.Count == 0) return new();
        return await db.Users.AsNoTracking().Where(u => list.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName ?? u.Email ?? string.Empty, ct);
    }
}
