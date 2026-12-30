using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Orders;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Clients;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;
using Teikem.Domain.Numbering;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 2 — Clientes: alta compuesta (cliente + contrato inicial DRAFT por servicio), ficha (perfil, direcciones,
/// numeración, contactos, contratos), estatus vía StatusService y baja lógica.
/// El TenantId sale siempre del principal; las hijas sin TenantId (ClientContact) se alcanzan solo a través del cliente.
/// </summary>
public sealed class ClientService(TeikemDbContext db, ITenantContext tenant, ILookupCache lookups, StatusService statuses, ContactPointService contacts, ITenantClock? clock = null,
    PermissionService? permissions = null, INumberPatternProvider? numberPatterns = null, NumberSequenceService? counters = null)
{
    private readonly ITenantClock _clock = clock ?? TenantClock.Default;

    private const string DefaultContractTitle = "Contrato marco";

    // ---------------- Lista ----------------

    /// <param name="chainPublicId">Lote 245: solo los clientes de esa cadena; si no existe o es de otra compañía, lista vacía (sin 404, sin revelar nada).</param>
    /// <param name="noChain">Lote 245: solo los clientes «Sin cadena». Con <paramref name="chainPublicId"/> a la vez → 400.</param>
    public async Task<IReadOnlyList<ClientListItemDto>> GetListAsync(string? search, bool includeInactive, CancellationToken ct, IReadOnlyList<CustomFieldFilter>? customFields = null,
        Guid? chainPublicId = null, bool noChain = false)
    {
        if (chainPublicId is not null && noChain) throw new ValidationException("chainPublicId", ClientChainRules.ChainOrNoChain);
        var q = db.Clients.AsNoTracking();
        if (chainPublicId is Guid chainPid)
        {
            var chainId = await ClientChainQueries.ChainIdByPublicIdAsync(db, chainPid, ct);
            if (chainId is null) return Array.Empty<ClientListItemDto>();
            var cid = chainId.Value;
            q = q.Where(c => c.ChainId == cid);
        }
        else if (noChain) q = q.Where(c => c.ChainId == null);
        if (!includeInactive) q = q.Where(c => c.IsActive);
        q = await q.ApplyCustomFieldsAsync(db, EntityTypes.Client, customFields, c => c.ClientId, ct);   // Lote 130
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim();
            q = q.Where(c => c.Code.Contains(s) || c.Name.Contains(s) || (c.LegalName != null && c.LegalName.Contains(s)));
        }
        var list = await q.OrderBy(c => c.Name).ThenBy(c => c.Code).ToListAsync(ct);
        if (list.Count == 0) return Array.Empty<ClientListItemDto>();

        var ids = list.Select(c => c.ClientId).ToList();
        var contracts = await db.Contracts.AsNoTracking().Where(c => ids.Contains(c.ClientId) && c.IsActive).ToListAsync(ct);
        var clientStatus = await StatusMapAsync(StatusDomains.ClientStatus, ct);
        var contractStatus = await StatusMapAsync(StatusDomains.ContractStatus, ct);
        var byClient = contracts.GroupBy(c => c.ClientId).ToDictionary(g => g.Key, g => g.ToList());
        var today = Today();
        // Lote 245: los nombres de las cadenas en UNA consulta
        var chains = await ClientChainQueries.ChainsByIdAsync(db, list.Where(c => c.ChainId != null).Select(c => c.ChainId!.Value), ct);

        return list.Select(c =>
        {
            var own = byClient.GetValueOrDefault(c.ClientId) ?? new List<Contract>();
            var current = PickCurrent(own, contractStatus, today);
            var status = clientStatus.GetValueOrDefault(c.StatusCodeId);
            var chain = c.ChainId is int chId ? chains.GetValueOrDefault(chId) : null;
            return new ClientListItemDto(c.ClientId, c.PublicId, c.Code, c.Name, status?.InternalCode ?? "", Label(status),
                c.IsActive, current is null ? "" : Summary(current), own.Count, chain?.PublicId, chain?.Name);
        }).ToList();
    }

    // ---------------- Alta compuesta ----------------

    /// <param name="bornAtStatus">Lote 222: el estatus con que nace (el alta mínima del pedido nace PROSPECT, antes de la etapa inicial); null = la etapa inicial de la compañía.</param>
    public async Task<ClientDetailDto> CreateAsync(ClientCreateRequest req, CancellationToken ct, string? bornAtStatus = null)
    {
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        var name = RequireText(req.Name, "name", "El nombre es obligatorio.", 200);
        var legalName = OptionalText(req.LegalName, "legalName", 250);
        var taxId = OptionalText(req.TaxId, "taxId", 50);
        var noticeLang = PreferredLanguageService.Optional(req.NoticeLang, "noticeLang");   // 2026-12-02: sin él, el de la compañía
        if (req.CreditLimit is < 0) throw new ValidationException("creditLimit", "El límite de crédito no puede ser negativo.");
        var paymentTermId = await OptionalLookupAsync(LookupDomains.PaymentTerm, req.PaymentTerm, ct);
        var currencyId = await OptionalLookupAsync(LookupDomains.Currency, req.Currency, ct);
        string? explicitCode = null;
        if (!string.IsNullOrWhiteSpace(req.Code))
        {
            explicitCode = req.Code.Trim().ToUpperInvariant();
            if (explicitCode.Length > PieceNumbering.CodeMax) throw new ValidationException("code", "El código no puede exceder 10 caracteres.");   // Lote 109: un código, no un título
        }

        // Contrato inicial: validaciones puras antes de abrir la transacción
        var contractReq = req.Contract;
        List<(int ServiceTypeId, ServiceLevelUpsert Level)>? levels = null;
        if (contractReq is not null)
        {
            ContractRules.ValidateDates(contractReq.StartDate, contractReq.EndDate, "contract.endDate");
            if (contractReq.Title is { Length: > 200 }) throw new ValidationException("contract.title", "El título no puede exceder 200 caracteres.");
            levels = await ValidateServiceLevelsAsync(contractReq.ServiceLevels, ct);
        }

        var initialClientStatus = bornAtStatus is null ? await statuses.GetInitialAsync(StatusDomains.ClientStatus, ct) : await statuses.GetByCodeAsync(StatusDomains.ClientStatus, bornAtStatus, ct);
        var initialContractStatus = contractReq is null ? null : await statuses.GetInitialAsync(StatusDomains.ContractStatus, ct);

        // Un código autogenerado puede chocar con otro alta simultánea (los códigos son cortos): se reintenta con el siguiente libre
        Guid publicId = default;
        for (var attempt = 1; ; attempt++)
        {
            try
            {
        publicId = await db.RunInTransactionAsync(async ct2 =>
        {
            var code = await ResolveCodeAsync(explicitCode, name, ct2);
            // 2026-10-22 (Luis): el ajuste de la compañía «Imprimir los labels automáticamente en los clientes nuevos» (Tenant.PrintLabelsDirect) es el valor por omisión de cada cliente que se crea;
            // luego se apaga o enciende en la ficha del cliente.
            var labelsDefault = await db.Tenants.AsNoTracking().Where(t => t.TenantId == tenantId).Select(t => t.PrintLabelsDirect).FirstOrDefaultAsync(ct2);
            var client = new Client
            {
                TenantId = tenantId, Code = code, Name = name, LegalName = legalName, TaxId = taxId, CreditLimit = req.CreditLimit,
                PaymentTermLookupId = paymentTermId, CurrencyLookupId = currencyId, StatusCodeId = initialClientStatus.StatusCodeId, IsActive = true,
                AutoPrintLabels = labelsDefault,
                // 2026-12-02 (Luis): todo cliente tiene idioma; sin uno explícito, el de la compañía
                NoticeLang = noticeLang ?? await PreferredLanguageService.OfTenantAsync(db, tenantId, ct2),
            };
            db.Clients.Add(client);
            await db.SaveGuardedAsync("Ya existe un cliente con ese código.", ct2);
            // Historial de estatus desde el inicio (etapa inicial habilitada del tenant: ACTIVE en el seed)
            if (bornAtStatus is null) await statuses.TransitionAsync(StatusDomains.ClientStatus, EntityTypes.Client, client.ClientId, null, initialClientStatus.InternalCode, null, ct2);
            else await statuses.StartAtAsync(StatusDomains.ClientStatus, EntityTypes.Client, client.ClientId, initialClientStatus.InternalCode, null, ct2);   // Lote 222

            if (contractReq is not null)
            {
                var contract = new Contract
                {
                    TenantId = tenantId, ClientId = client.ClientId,
                    ContractNumber = ContractRules.NextContractNumber(code, Array.Empty<string>()),
                    Title = string.IsNullOrWhiteSpace(contractReq.Title) ? DefaultContractTitle : contractReq.Title.Trim(),
                    StartDate = contractReq.StartDate, EndDate = contractReq.EndDate, AutoRenew = contractReq.AutoRenew ?? false,
                    BillPerService = true, BillExtraPiece = false, BillDispatchFee = false, BillCodFee = false, BillSpecialServices = false,
                    CurrencyLookupId = currencyId, StatusCodeId = initialContractStatus!.StatusCodeId, IsActive = true,
                };
                db.Contracts.Add(contract);
                await db.SaveGuardedAsync("Ya existe un contrato con ese número.", ct2);
                await statuses.TransitionAsync(StatusDomains.ContractStatus, EntityTypes.Contract, contract.ContractId, null, initialContractStatus.InternalCode, null, ct2);
                foreach (var (serviceTypeId, lv) in levels!)
                    db.ContractServiceLevels.Add(new ContractServiceLevel
                    {
                        ContractId = contract.ContractId, ServiceTypeLookupId = serviceTypeId, MaxTransitHours = lv.MaxTransitHours,
                        PickupWindowMin = lv.PickupWindowMin, OnTimeTargetPct = lv.OnTimeTargetPct, PenaltyAmount = lv.PenaltyAmount, IsActive = true,
                    });
            }
            await db.SaveGuardedAsync("Ya existe un nivel de servicio para ese tipo de servicio en el contrato.", ct2);
            return client.PublicId;
        }, ct);
                break;
            }
            catch (ConflictException ex) when (explicitCode is null && attempt < 5 && ex.Message == "Ya existe un cliente con ese código.")
            {
                db.ChangeTracker.Clear();
                db.PendingAudits.Clear();
            }
        }

        return await GetAsync(publicId, ct);
    }

    /// <summary>Código explícito (409 si existe) o generado desde el nombre con sufijo -2, -3… si choca.</summary>
    private async Task<string> ResolveCodeAsync(string? explicitCode, string name, CancellationToken ct)
    {
        if (explicitCode is not null)
        {
            if (await db.Clients.AnyAsync(c => c.Code == explicitCode, ct)) throw new ConflictException("Ya existe un cliente con ese código.");
            return explicitCode;
        }
        string baseCode;
        try { baseCode = ClientCode.FromName(name); }
        catch (ArgumentException ex) { throw new ValidationException("name", ex.Message); }
        if (!await db.Clients.AnyAsync(c => c.Code == baseCode, ct)) return baseCode;
        // Cada candidato se verifica contra la BD: WithSuffix recorta la base cuando no cabe el sufijo ('FARMACIA-LAS-MARIAS'
        // + '-2' → 'FARMACIA-LAS-MARIA-2'), así que un prefijo '{base}-' no vería los códigos ya tomados. Una consulta extra
        // solo cuando hay colisión; UQ_Client_Tenant_Code sigue siendo la última línea de defensa (409).
        for (var n = 2; ; n++)
        {
            var candidate = ClientCode.WithSuffix(baseCode, n);
            if (!await db.Clients.AnyAsync(c => c.Code == candidate, ct)) return candidate;
        }
    }

    // ---------------- Ficha ----------------

    public async Task<ClientDetailDto> GetAsync(Guid publicId, CancellationToken ct)
    {
        var client = await db.Clients.AsNoTracking().FirstOrDefaultAsync(c => c.PublicId == publicId, ct) ?? throw new NotFoundException("Cliente");
        var clientStatus = await StatusMapAsync(StatusDomains.ClientStatus, ct);
        var contractStatus = await StatusMapAsync(StatusDomains.ContractStatus, ct);
        var today = Today();

        // Direcciones: CORPORATE = física, BILLING = postal, PICKUP/BOTH = almacenes (puntos de recogido)
        var corporateId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Corporate, ct);
        var billingId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Billing, ct);
        var pickupId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Pickup, ct);
        var bothId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Both, ct);
        var locations = await db.Locations.AsNoTracking().Where(l => l.ClientId == client.ClientId && l.IsActive).OrderBy(l => l.Name).ToListAsync(ct);
        var corporate = locations.FirstOrDefault(l => l.LocationTypeLookupId == corporateId);
        var postal = locations.FirstOrDefault(l => l.LocationTypeLookupId == billingId);
        var warehouses = locations.Where(l => l.LocationTypeLookupId == pickupId || l.LocationTypeLookupId == bothId).ToList();
        // el punto de recogido por defecto puede ser la física, la postal o cualquier punto de recogida (Lote 48)
        var pickupCandidates = locations.Where(l => l.LocationTypeLookupId == corporateId || l.LocationTypeLookupId == billingId || l.LocationTypeLookupId == pickupId || l.LocationTypeLookupId == bothId);
        var defaultPickup = client.DefaultPickupLocationId.HasValue ? pickupCandidates.FirstOrDefault(l => l.LocationId == client.DefaultPickupLocationId.Value) : null;
        ClientPickupAddressDto? pickup = null;
        if (defaultPickup is not null) pickup = await ToPickupAsync(defaultPickup, false, ct);
        else if (corporate is not null) pickup = await ToPickupAsync(corporate, true, ct);

        // Contratos
        var contractRows = await db.Contracts.AsNoTracking().Where(c => c.ClientId == client.ClientId)
            .OrderByDescending(c => c.StartDate).ThenByDescending(c => c.ContractId).ToListAsync(ct);
        var current = await db.CurrentContractAsync(client.ClientId, today, ct);
        var contractDtos = contractRows.Select(c => ToContractSummary(c, contractStatus, c.ContractId == current?.ContractId)).ToList();
        var currentDto = contractDtos.FirstOrDefault(c => c.IsCurrent);

        // Contactos (personas) con sus ContactPoints y ContactPoints del propio cliente
        var contactRows = await db.ClientContacts.AsNoTracking().Where(c => c.ClientId == client.ClientId && c.IsActive)
            .OrderByDescending(c => c.IsPrimary).ThenBy(c => c.FullName).ToListAsync(ct);
        var contactDtos = new List<ClientContactDto>(contactRows.Count);
        foreach (var c in contactRows) contactDtos.Add(await ToContactDtoAsync(c, ct));
        var clientPoints = await contacts.GetForOwnerAsync(EntityTypes.Client, client.ClientId, false, ct);

        var paymentTerm = client.PaymentTermLookupId.HasValue ? await lookups.GetAsync(client.PaymentTermLookupId.Value, ct) : null;
        var currency = client.CurrencyLookupId.HasValue ? await lookups.GetAsync(client.CurrencyLookupId.Value, ct) : null;
        var status = clientStatus.GetValueOrDefault(client.StatusCodeId);
        var pickupLocations = new List<ClientAddressDto>(warehouses.Count);
        foreach (var w in warehouses) pickupLocations.Add(await ToAddressAsync(w, ct));

        // Lote 238: el representante de ventas. Lote 244: la ruta EFECTIVA (la directa o, si no tiene, la del representante) y el vendedor preferido
        var rep = client.SalesRepId is int repId
            ? await db.Set<Teikem.Domain.Sales.SalesRep>().AsNoTracking().Where(r => r.SalesRepId == repId).Select(r => new { r.Name, r.SalesRouteId }).FirstOrDefaultAsync(ct)
            : null;
        var salesRouteFromRep = client.SalesRouteId is null && rep?.SalesRouteId is not null;
        var salesRouteId = client.SalesRouteId ?? rep?.SalesRouteId;
        var salesRouteName = salesRouteId is int srId
            ? await db.Set<Teikem.Domain.Sales.SalesRoute>().AsNoTracking().Where(x => x.SalesRouteId == srId).Select(x => x.Name).FirstOrDefaultAsync(ct)
            : null;
        var preferredName = client.PreferredSalesUserId is int prefId
            ? await db.Users.AsNoTracking().Where(u => u.Id == prefId).Select(u => u.FullName ?? u.Email).FirstOrDefaultAsync(ct)
            : null;
        // Lote 245: la cadena del cliente (activa o no; la ficha dice si está desactivada)
        var chain = client.ChainId is int chainId
            ? (await ClientChainQueries.ChainsByIdAsync(db, new[] { chainId }, ct)).GetValueOrDefault(chainId)
            : null;
        // Lote 263: la zona de despacho forzada (activa o no; una inactiva no se usa al calcular la zona de las órdenes)
        var forcedZone = client.ForcedDispatchZoneId is int fzId
            ? await db.DispatchZones.AsNoTracking().Where(z => z.DispatchZoneId == fzId).Select(z => new { z.Code, z.Name, z.IsActive }).FirstOrDefaultAsync(ct)
            : null;
        return new ClientDetailDto(
            client.ClientId, client.PublicId, client.Code, client.Name, client.LegalName, client.TaxId, client.CreditLimit,
            paymentTerm?.InternalCode, Label(paymentTerm), currency?.InternalCode, Label(currency),
            status?.InternalCode ?? "", Label(status), client.IsActive,
            corporate is null ? null : await ToAddressAsync(corporate, ct),
            postal is null ? null : await ToAddressAsync(postal, ct),
            pickup, pickupLocations,
            await ToNumberSettingsAsync(client, ct),
            contactDtos, clientPoints,
            contractDtos, currentDto, currentDto?.BillingSummary ?? "",
            client.CreatedAtUtc, client.UpdatedAtUtc, RowVersionOf(client.RowVersion), client.AutoPrintInvoice, client.AutoPrintLabels,
            client.PortalCanCreateProducts, client.PortalCanCreateArrivals, client.PortalCanCreateExits,
            client.DefaultServiceTypeLookupId is int dsId ? (await lookups.GetAsync(dsId, ct))?.InternalCode : null,
            client.DefaultPackageTypeLookupId is int dpId ? (await lookups.GetAsync(dpId, ct))?.InternalCode : null,
            client.RequireDeliverySignature, client.RequireDeliveryPhoto,
            client.MerchantRegistration, client.ShippingMode, client.ShippingCharge, client.ShippingFreeFrom, client.RequireOrderSignature,   // Lote 222
            client.SalesRepId, rep?.Name, salesRouteName,   // Lote 238
            client.SalesRouteId, salesRouteFromRep, client.PreferredSalesUserId, preferredName,   // Lote 244
            chain?.PublicId, chain?.Name, chain?.IsActive ?? false,   // Lote 245
            PreferredLanguageRules.Pick(client.NoticeLang),   // 2026-12-02: idioma de los avisos al cliente
            Teikem.Domain.Sales.ReceivableRules.ParseClientMode(client.OverdueGuard) ?? Teikem.Domain.Sales.ArCodes.ClientInherit)   // Lote 257
        {
            ForcedDispatchZoneCode = forcedZone?.Code, ForcedDispatchZoneName = forcedZone is null ? null : forcedZone.Name ?? forcedZone.Code,   // Lote 263
            ForcedDispatchZoneIsActive = forcedZone?.IsActive ?? false,
            PricePolicy = Teikem.Domain.Sales.PricePolicyCodes.Parse(client.PricePolicy) ?? Teikem.Domain.Sales.PricePolicyCodes.Lowest,   // 2026-12-30
        };
    }

    // ---------------- Perfil ----------------

    public async Task<ClientDetailDto> UpdateProfileAsync(Guid publicId, ClientProfileUpdateRequest req, CancellationToken ct)
    {
        var client = await LoadForUpdateAsync(publicId, ct);
        db.ApplyRowVersion(client, req.RowVersion);

        if (req.LegalName is not null) client.LegalName = OptionalText(req.LegalName, "legalName", 250);
        if (req.TaxId is not null) client.TaxId = OptionalText(req.TaxId, "taxId", 50);
        if (req.CreditLimit.HasValue)
        {
            if (req.CreditLimit.Value < 0) throw new ValidationException("creditLimit", "El límite de crédito no puede ser negativo.");
            client.CreditLimit = req.CreditLimit.Value;
        }
        if (req.PaymentTerm is not null) client.PaymentTermLookupId = await OptionalLookupAsync(LookupDomains.PaymentTerm, req.PaymentTerm, ct);
        if (req.Currency is not null) client.CurrencyLookupId = await OptionalLookupAsync(LookupDomains.Currency, req.Currency, ct);
        if (req.AutoPrintInvoice is { } autoPrint) client.AutoPrintInvoice = autoPrint;   // Lote 43: solo la bandera
        if (req.AutoPrintLabels is { } autoLabels) client.AutoPrintLabels = autoLabels;    // Lote 48: labels automáticos de sus órdenes
        if (req.PortalCanCreateProducts is { } canProducts) client.PortalCanCreateProducts = canProducts;   // Lote 156: lo que crea solo desde el portal
        if (req.PortalCanCreateArrivals is { } canArrivals) client.PortalCanCreateArrivals = canArrivals;
        if (req.PortalCanCreateExits is { } canExits) client.PortalCanCreateExits = canExits;
        if (req.RequireDeliverySignature is { } reqSig) client.RequireDeliverySignature = reqSig;   // app del chofer: firma / foto obligatorias al entregar
        if (req.RequireDeliveryPhoto is { } reqPhoto) client.RequireDeliveryPhoto = reqPhoto;
        // 2026-12-02 (Luis): el personal con clients.update cambia el idioma de los avisos del cliente (el cliente también lo cambia en su portal); con bitácora
        if (PreferredLanguageService.Optional(req.NoticeLang, "noticeLang") is string noticeLang) client.NoticeLang = noticeLang;
        // Lote 257: excepción del cliente al bloqueo por vencido (queda en la bitácora del cliente)
        if (req.OverdueGuard is not null)
            client.OverdueGuard = Teikem.Domain.Sales.ReceivableRules.ParseClientMode(req.OverdueGuard)
                ?? throw new ValidationException("overdueGuard", Teikem.Domain.Sales.ReceivableRules.ClientModeInvalidMessage);
        // 2026-12-30: qué precio se le da (el más bajo o el de su lista); queda en la bitácora del cliente
        if (req.PricePolicy is not null)
            client.PricePolicy = Teikem.Domain.Sales.PricePolicyCodes.Parse(req.PricePolicy) ?? throw new ValidationException("pricePolicy", Teikem.Domain.Sales.PricePolicyCodes.ClientInvalid);
        ApplySalesProfile(client, req);   // Lote 222: SURI, regla de envío y firma de quien autoriza el pedido
        await ApplyForcedDispatchZoneAsync(client, req, ct);   // Lote 263: zona de despacho forzada (queda en la bitácora del cliente)
        // servicio y paquete que la entrada rápida trae puestos (el código tiene que ser de ese catálogo; vacío = los de la compañía)
        if (req.DefaultServiceType is not null) client.DefaultServiceTypeLookupId = await OptionalLookupAsync(LookupDomains.ServiceType, req.DefaultServiceType, ct);
        if (req.DefaultPackageType is not null) client.DefaultPackageTypeLookupId = await OptionalLookupAsync(LookupDomains.PackageType, req.DefaultPackageType, ct);

        if (req.ClearDefaultPickup) client.DefaultPickupLocationId = null; // vuelve a 'se recoge en la corporativa'
        else if (req.DefaultPickupLocationPublicId.HasValue)
        {
            var pickupId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Pickup, ct);
            var bothId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Both, ct);
            var corporateId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Corporate, ct);
            var billingId = await lookups.GetIdAsync(LookupDomains.LocationType, LocationTypes.Billing, ct);
            var loc = await db.Locations.AsNoTracking().FirstOrDefaultAsync(l => l.PublicId == req.DefaultPickupLocationPublicId.Value, ct);
            // la física, la postal o un punto de recogida del propio cliente, activos (Lote 48; antes solo PICKUP o BOTH)
            if (loc is null || loc.ClientId != client.ClientId || !loc.IsActive
                || (loc.LocationTypeLookupId != pickupId && loc.LocationTypeLookupId != bothId && loc.LocationTypeLookupId != corporateId && loc.LocationTypeLookupId != billingId))
                throw new ValidationException("defaultPickupLocationPublicId", "El punto de recogido debe ser una dirección activa del cliente: la física, la postal o un punto de recogida.");
            client.DefaultPickupLocationId = loc.LocationId;
        }

        await db.SaveGuardedAsync("Ya existe un cliente con ese código.", ct);
        return await GetAsync(publicId, ct);
    }

    /// <summary>
    /// Lote 263: «Zona de despacho forzada» del cliente. ClearForcedDispatchZone = true o un código vacío la quitan; un código debe ser de una zona ACTIVA de la compañía
    /// (400 en forcedDispatchZoneCode «La zona de despacho «X» no existe o está inactiva.»). Volver a mandar la que ya tiene no se revalida (guardar el resto del perfil
    /// nunca falla por una zona que se inactivó después). Las órdenes ya solicitadas conservan su zona hasta «Asignar zona».
    /// </summary>
    private async Task ApplyForcedDispatchZoneAsync(Client client, ClientProfileUpdateRequest req, CancellationToken ct)
    {
        if (req.ClearForcedDispatchZone == true) { client.ForcedDispatchZoneId = null; return; }
        if (req.ForcedDispatchZoneCode is null) return;
        var code = req.ForcedDispatchZoneCode.Trim();
        if (code.Length == 0) { client.ForcedDispatchZoneId = null; return; }
        if (client.ForcedDispatchZoneId is int current
            && await db.DispatchZones.AsNoTracking().AnyAsync(z => z.DispatchZoneId == current && z.Code == code, ct)) return;
        client.ForcedDispatchZoneId = await db.DispatchZones.AsNoTracking().Where(z => z.Code == code && z.IsActive).Select(z => (int?)z.DispatchZoneId).FirstOrDefaultAsync(ct)
            ?? throw new ValidationException("forcedDispatchZoneCode", SalesDispatchZoneRules.ForcedZoneNotFound(code));
    }

    // ---------------- Numeración ----------------

    public async Task<ClientDetailDto> UpdateNumberSettingsAsync(Guid publicId, ClientNumberSettingsRequest req, CancellationToken ct)
    {
        var client = await LoadForUpdateAsync(publicId, ct);
        var errors = new Dictionary<string, string[]>();
        var order = NormalizePattern(req.OrderNumberFormat, "orderNumberFormat", NumberKinds.Order, client.OrderNumberFormat, errors);
        var invoice = NormalizePattern(req.InvoiceNumberFormat, "invoiceNumberFormat", NumberKinds.Invoice, client.InvoiceNumberFormat, errors);
        var package = NormalizePattern(req.PackageNumberFormat, "packageNumberFormat", NumberKinds.Package, client.PackageNumberFormat, errors);
        if (errors.Count > 0) throw new ValidationException(errors);

        if (req.ClientAssignsOrderNumber.HasValue) client.ClientAssignsOrderNumber = req.ClientAssignsOrderNumber.Value;
        if (req.ClientAssignsInvoiceNumber.HasValue) client.ClientAssignsInvoiceNumber = req.ClientAssignsInvoiceNumber.Value;
        if (req.OrderNumberFormat is not null) client.OrderNumberFormat = order;
        if (req.InvoiceNumberFormat is not null) client.InvoiceNumberFormat = invoice;
        if (req.PackageNumberFormat is not null) client.PackageNumberFormat = package;
        await db.SaveGuardedAsync("Ya existe un cliente con ese código.", ct);
        return await GetAsync(publicId, ct);
    }

    /// <summary>
    /// Vista previa en vivo del patrón (sin BD). 400 si el patrón es inválido. Lote 252: valida como formato propio del cliente (comodines de
    /// fecha y {consignee}; {client} no) y dibuja con el momento de la compañía (sin consignatario: {consignee} queda vacío).
    /// </summary>
    public NumberPreviewDto PreviewNumber(string? pattern, long seq)
    {
        var local = LocalNow();
        var error = NumberTemplate.ValidateClientPattern(pattern, local);
        if (error is not null) throw new ValidationException("pattern", error);
        if (seq < 0) throw new ValidationException("seq", "El consecutivo no puede ser negativo.");
        return new NumberPreviewDto(pattern!, seq, NumberTemplate.Render(pattern!, seq, new NumberTemplate.Values(local)));
    }

    public const string PreviewKindMessage = "El tipo debe ser ORDER, INVOICE o PACKAGE.";

    /// <summary>
    /// Lote 252 — ejemplo del SIGUIENTE número de un cliente para la ficha (sin consumir el contador): con el formato escrito (validado como
    /// formato propio: 400 con el mensaje exacto) o, vacío, con el que usa hoy (el suyo guardado o, si no tiene, el de la compañía). Dice cuál
    /// es el patrón de la compañía, el reinicio efectivo, el siguiente consecutivo del cliente y, si el patrón lleva {consignee}, con qué código
    /// de consignatario del cliente se armó el ejemplo. El paquete sin formato propio lleva el número del sistema (SystemNumber).
    /// </summary>
    public async Task<ClientNumberPreviewDto> PreviewClientNumberAsync(Guid publicId, string? kind, string? pattern, CancellationToken ct)
    {
        var k = kind?.Trim().ToUpperInvariant();
        var doc = NumberDocumentCatalog.PerClientDocuments.FirstOrDefault(d => d.Kind == k) ?? throw new ValidationException("kind", PreviewKindMessage);
        var client = await db.Clients.AsNoTracking().FirstOrDefaultAsync(c => c.PublicId == publicId, ct) ?? throw new NotFoundException("Cliente");
        var local = LocalNow();
        var typed = pattern?.Trim();
        if (!string.IsNullOrEmpty(typed) && NumberTemplate.ValidateClientPattern(typed, local, doc.Kind) is string error) throw new ValidationException("pattern", error);
        var saved = doc.Kind switch { NumberKinds.Order => client.OrderNumberFormat, NumberKinds.Invoice => client.InvoiceNumberFormat, _ => client.PackageNumberFormat };
        var own = string.IsNullOrEmpty(typed) ? (string.IsNullOrWhiteSpace(saved) ? null : saved.Trim()) : typed;
        var companyPattern = NumberDocumentCatalog.Contains(doc.Kind) ? await CompanyPatternAsync(doc, ct) : null;

        // ejemplo del consignatario: el primer consignatario activo del cliente con código (el ejemplo de {consignee})
        var deliveryId = await lookups.TryGetIdAsync(LookupDomains.LocationType, LocationTypes.Delivery, ct);
        var bothId = await lookups.TryGetIdAsync(LookupDomains.LocationType, LocationTypes.Both, ct);
        var consigneeCode = await db.Locations.AsNoTracking()
            .Where(l => l.ClientId == client.ClientId && l.IsActive && l.Code != null && l.Code != "" && (l.LocationTypeLookupId == deliveryId || l.LocationTypeLookupId == bothId))
            .OrderBy(l => l.Code).Select(l => l.Code).FirstOrDefaultAsync(ct);

        if (own is null && companyPattern is null)
        {
            // paquete sin formato propio: el número del sistema del Lote 109 (cliente, consignatario, fecha y hora de la compañía, número de la pieza)
            var system = PieceNumbering.ForSystem(PieceNumbering.Part(client.Code, client.ClientId), PieceNumbering.Part(consigneeCode, 0), local, 1);
            return new ClientNumberPreviewDto(doc.Kind, null, false, null, NumberResetPeriods.Never, 1, system, consigneeCode, true);
        }
        var context = NumberContext.ForClientNumber(client.ClientId, client.Code, own, consigneeCode ?? string.Empty);
        if (counters is null)
        {
            // sin contador (pruebas que construyen el servicio a mano): el plan puro con el consecutivo 1 y el reinicio de fábrica
            var plan0 = CompanyNumbering.Plan(doc, companyPattern ?? doc.DefaultPattern, doc.DefaultReset, context, local);
            var value0 = NumberTemplate.Render(plan0.Parsed.Tokens, 1, new NumberTemplate.Values(local, plan0.UsesClientCode ? client.Code : null, plan0.UsesConsigneeCode ? consigneeCode : null));
            return new ClientNumberPreviewDto(doc.Kind, own, plan0.IsOwnPattern, companyPattern, plan0.ResetPeriod, 1, value0, plan0.UsesConsigneeCode ? consigneeCode : null, false);
        }
        var (plan, next, number) = await counters.PreviewNumberAsync(doc.Kind, context, ct);
        return new ClientNumberPreviewDto(doc.Kind, own, plan.IsOwnPattern, companyPattern, plan.ResetPeriod, next, number, plan.UsesConsigneeCode ? consigneeCode : null, false);
    }

    /// <summary>null = sin cambio; "" = NULL (patrón de la compañía); otro = validado como formato propio del cliente (Lote 252: comodines de fecha y {consignee}; {client} no).</summary>
    private string? NormalizePattern(string? value, string field, string kind, string? current, IDictionary<string, string[]> errors)
    {
        if (value is null) return null;
        var v = value.Trim();
        if (v.Length == 0) return null;
        // Lote 254: un formato de paquete que el cliente ya tenía guardado sin {client} no se rechaza si no se toca (se respeta como estaba;
        // la ficha avisa que conviene agregarlo). Solo el que se escribe o cambia tiene que llevarlo.
        if (NumberTemplate.IsPackageKind(kind) && string.Equals(v, current?.Trim(), StringComparison.Ordinal) && NumberTemplate.ValidateClientPattern(v, LocalNow()) is null) return v;
        var error = NumberTemplate.ValidateClientPattern(v, LocalNow(), kind);
        if (error is not null) errors[field] = new[] { error };
        return v;
    }

    private DateTime LocalNow() => LocalDay.ToLocal(_clock.UtcNow, _clock.Zone);

    /// <summary>Lote 252: el patrón vigente de la compañía para un número por cliente (sin proveedor = la fábrica).</summary>
    private async Task<string> CompanyPatternAsync(NumberDocument doc, CancellationToken ct)
        => numberPatterns is null ? doc.DefaultPattern : (await numberPatterns.GetAsync(doc.Kind, ct)).Pattern;

    // ---------------- Contactos (personas) ----------------

    public async Task<IReadOnlyList<ClientContactDto>> GetContactsAsync(Guid publicId, bool includeInactive, CancellationToken ct)
    {
        var client = await db.Clients.AsNoTracking().FirstOrDefaultAsync(c => c.PublicId == publicId, ct) ?? throw new NotFoundException("Cliente");
        var q = db.ClientContacts.AsNoTracking().Where(c => c.ClientId == client.ClientId);
        if (!includeInactive) q = q.Where(c => c.IsActive);
        var rows = await q.OrderByDescending(c => c.IsPrimary).ThenBy(c => c.FullName).ToListAsync(ct);
        var list = new List<ClientContactDto>(rows.Count);
        foreach (var r in rows) list.Add(await ToContactDtoAsync(r, ct));
        return list;
    }

    public async Task<ClientContactDto> AddContactAsync(Guid publicId, ClientContactCreateRequest req, CancellationToken ct)
    {
        var fullName = RequireText(req.FullName, "fullName", "El nombre del contacto es obligatorio.", 150);
        var role = OptionalText(req.Role, "role", 80);
        var points = req.ContactPoints ?? new List<ContactPointUpsertRequest>();
        foreach (var p in points)
        {
            if (string.IsNullOrWhiteSpace(p.ContactType)) throw new ValidationException("contactPoints", "Cada medio de contacto necesita contactType.");
            ContactPointService.ValidateValue(p.ContactType, p.Value);
        }

        var contactId = await db.RunInTransactionAsync(async ct2 =>
        {
            var client = await db.Clients.AsNoTracking().FirstOrDefaultAsync(c => c.PublicId == publicId, ct2) ?? throw new NotFoundException("Cliente");
            if (req.IsPrimary) await ClearPrimaryContactAsync(client.ClientId, null, ct2); // respeta UX_ClientContact_Primary
            var contact = new ClientContact
            {
                ClientId = client.ClientId, FullName = fullName, Role = role, IsPrimary = req.IsPrimary, IsActive = true,
                // Lote 243: no se exige correo para marcarlo (la web lo señala)
                ReceivesEmailNotifications = req.ReceivesEmailNotifications ?? false,
            };
            db.ClientContacts.Add(contact);
            await db.SaveGuardedAsync("Ya existe un contacto principal activo para este cliente.", ct2);
            foreach (var p in points) await contacts.AddAsync(EntityTypes.ClientContact, contact.ClientContactId, p, ct2);
            return contact.ClientContactId;
        }, ct);

        var saved = await db.ClientContacts.AsNoTracking().FirstAsync(c => c.ClientContactId == contactId, ct);
        return await ToContactDtoAsync(saved, ct);
    }

    public async Task<ClientContactDto> UpdateContactAsync(Guid publicId, int id, ClientContactUpdateRequest req, CancellationToken ct)
    {
        var fullName = req.FullName is null ? null : RequireText(req.FullName, "fullName", "El nombre del contacto es obligatorio.", 150);
        var role = req.Role is null ? null : OptionalText(req.Role, "role", 80);

        await db.RunInTransactionAsync(async ct2 =>
        {
            var client = await db.Clients.AsNoTracking().FirstOrDefaultAsync(c => c.PublicId == publicId, ct2) ?? throw new NotFoundException("Cliente");
            // Siempre a través del cliente del tenant, nunca por id suelto (ClientContact no lleva TenantId)
            var contact = await db.ClientContacts.FirstOrDefaultAsync(c => c.ClientContactId == id && c.ClientId == client.ClientId, ct2)
                          ?? throw new NotFoundException("Contacto", id);
            if (fullName is not null) contact.FullName = fullName;
            if (req.Role is not null) contact.Role = role;
            if (req.IsActive.HasValue) contact.IsActive = req.IsActive.Value;
            if (req.ReceivesEmailNotifications.HasValue) contact.ReceivesEmailNotifications = req.ReceivesEmailNotifications.Value;
            if (req.IsPrimary.HasValue)
            {
                if (req.IsPrimary.Value && !contact.IsPrimary) await ClearPrimaryContactAsync(client.ClientId, contact.ClientContactId, ct2);
                contact.IsPrimary = req.IsPrimary.Value;
            }
            if (!contact.IsActive) contact.IsPrimary = false; // un inactivo nunca es el principal
            await db.SaveGuardedAsync("Ya existe un contacto principal activo para este cliente.", ct2);
        }, ct);

        var saved = await db.ClientContacts.AsNoTracking().FirstAsync(c => c.ClientContactId == id, ct);
        return await ToContactDtoAsync(saved, ct);
    }

    /// <summary>Quita IsPrimary del principal actual y guarda antes de insertar/marcar el nuevo (índice único filtrado).</summary>
    private async Task ClearPrimaryContactAsync(int clientId, int? keepId, CancellationToken ct)
    {
        var q = db.ClientContacts.Where(c => c.ClientId == clientId && c.IsPrimary);
        if (keepId.HasValue) { var keep = keepId.Value; q = q.Where(c => c.ClientContactId != keep); }
        var current = await q.ToListAsync(ct);
        if (current.Count == 0) return;
        foreach (var c in current) c.IsPrimary = false;
        await db.SaveChangesAsync(ct);
    }

    // ---------------- Estatus y baja ----------------

    public async Task<ClientDetailDto> TransitionStatusAsync(Guid publicId, StatusChangeRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.ToCode)) throw new ValidationException("toCode", "El estatus destino es obligatorio.");
        var client = await LoadForUpdateAsync(publicId, ct);
        // Lote 222: un prospecto sale de Prospecto solo por Aprobar / Rechazar (dejan constancia y aplican sus efectos) o con el permiso de aprobar clientes
        var current = await db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == client.StatusCodeId).Select(s => s.InternalCode).FirstOrDefaultAsync(ct);
        if (current == ClientStatuses.Prospect && permissions is not null && !await permissions.HasPermissionAsync(PermissionCatalog.SalesApproveClient, ct))
            throw new ForbiddenException(Teikem.Domain.Clients.ClientProspectRules.ProspectLeavesByApproval);
        var to = await statuses.TransitionAsync(StatusDomains.ClientStatus, EntityTypes.Client, client.ClientId, client.StatusCodeId, req.ToCode.Trim(), req.Comment, ct);
        client.StatusCodeId = to.StatusCodeId;
        await db.SaveGuardedAsync("Ya existe un cliente con ese código.", ct);
        return await GetAsync(publicId, ct);
    }

    /// <summary>Baja lógica (IsActive = 0) o reactivación. Nunca DELETE: el cliente tiene historial.</summary>
    public async Task SetActiveAsync(Guid publicId, bool active, CancellationToken ct)
    {
        var client = await LoadForUpdateAsync(publicId, ct);
        if (client.IsActive == active) return;
        client.IsActive = active;
        await db.SaveGuardedAsync("Ya existe un cliente con ese código.", ct);
    }

    // ---------------- Helpers ----------------

    /// <summary>
    /// Lote 222 — lo de ventas del perfil: SURI ("" = quitarlo), la regla de envío (""/COMPANY = la de la compañía, FREE = no se le cobra, OWN = regla propia con cargo
    /// mayor que cero y mínimo opcional; al dejar la regla propia se borran su cargo y su mínimo) y «Exige la firma de quien autoriza el pedido».
    /// </summary>
    private static void ApplySalesProfile(Client client, ClientProfileUpdateRequest req)
    {
        if (req.MerchantRegistration is not null)
        {
            var (suri, e) = ClientProspectRules.NormalizeMerchantRegistration(req.MerchantRegistration);
            if (e is not null) throw new ValidationException("merchantRegistration", e);
            client.MerchantRegistration = suri;
        }
        if (req.RequireOrderSignature is { } reqOrderSig) client.RequireOrderSignature = reqOrderSig;
        if (req.ShippingMode is null && req.ShippingCharge is null && req.ShippingFreeFrom is null) return;
        var mode = client.ShippingMode;
        if (req.ShippingMode is not null)
        {
            var (m, e) = ShippingRules.ParseClientMode(req.ShippingMode);
            if (e is not null) throw new ValidationException("shippingMode", e);
            mode = m;
        }
        if (mode != ClientShippingModes.Own)
        {
            client.ShippingMode = mode;
            client.ShippingCharge = null;
            client.ShippingFreeFrom = null;
            return;
        }
        var charge = req.ShippingCharge ?? client.ShippingCharge;
        if (charge is not decimal c) throw new ValidationException("shippingCharge", ShippingRules.OwnNeedsCharge);
        if (!ShippingRules.IsValidCharge(c)) throw new ValidationException("shippingCharge", ShippingRules.ChargeInvalid);
        var freeFrom = req.ShippingFreeFrom is decimal f ? (f == 0m ? null : f) : client.ShippingFreeFrom;
        if (freeFrom is decimal ff && !ShippingRules.IsValidFreeFrom(ff)) throw new ValidationException("shippingFreeFrom", ShippingRules.FreeFromInvalid);
        client.ShippingMode = ClientShippingModes.Own;
        client.ShippingCharge = c;
        client.ShippingFreeFrom = freeFrom;
    }

    private async Task<Client> LoadForUpdateAsync(Guid publicId, CancellationToken ct)
        => await db.Clients.FirstOrDefaultAsync(c => c.PublicId == publicId, ct) ?? throw new NotFoundException("Cliente");

    /// <summary>
    /// Mismas reglas y mensajes que PUT /contracts/{id}/service-levels (ContractRules.ValidateServiceLevels, probado con xunit),
    /// con el campo anidado bajo 'contract.'. Un tipo de servicio desconocido es 400 (no 404), como en ContractService.
    /// </summary>
    private async Task<List<(int ServiceTypeId, ServiceLevelUpsert Level)>> ValidateServiceLevelsAsync(IList<ServiceLevelUpsert>? items, CancellationToken ct)
    {
        var result = new List<(int, ServiceLevelUpsert)>();
        if (items is null) return result;
        ContractRules.ValidateServiceLevels(items, "contract.serviceLevels");
        var i = 0;
        foreach (var lv in items)
        {
            var code = lv.ServiceType.Trim().ToUpperInvariant();
            var id = await lookups.TryGetIdAsync(LookupDomains.ServiceType, code, ct)
                     ?? throw new ValidationException($"contract.serviceLevels[{i}].serviceType", $"Tipo de servicio desconocido: '{lv.ServiceType}'.");
            result.Add((id, lv));
            i++;
        }
        return result;
    }

    private async Task<int?> OptionalLookupAsync(string domain, string? code, CancellationToken ct)
        => string.IsNullOrWhiteSpace(code) ? null : await lookups.GetIdAsync(domain, code.Trim(), ct);

    private static string RequireText(string? value, string field, string message, int max)
    {
        if (string.IsNullOrWhiteSpace(value)) throw new ValidationException(field, message);
        var v = value.Trim();
        if (v.Length > max) throw new ValidationException(field, $"No puede exceder {max} caracteres.");
        return v;
    }

    private static string? OptionalText(string? value, string field, int max)
    {
        if (value is null) return null;
        var v = value.Trim();
        if (v.Length == 0) return null;
        if (v.Length > max) throw new ValidationException(field, $"No puede exceder {max} caracteres.");
        return v;
    }

    private Task<Dictionary<int, StatusCode>> StatusMapAsync(string domain, CancellationToken ct)
        => db.StatusCodes.AsNoTracking().Where(s => s.Entity == domain).ToDictionaryAsync(s => s.StatusCodeId, ct);

    /// <summary>Misma regla que ClientQueries.CurrentContractAsync, evaluada en memoria para la lista (evita N+1): CurrentContractRule.</summary>
    private static Contract? PickCurrent(IEnumerable<Contract> own, IReadOnlyDictionary<int, StatusCode> statusMap, DateOnly asOf)
        => CurrentContractRule.Pick(own, c => statusMap.GetValueOrDefault(c.StatusCodeId)?.InternalCode, asOf);

    private string Summary(Contract c)
        => BillingModelSummary.Build(c.BillPerService, c.BillExtraPiece, c.BillDispatchFee, c.BillCodFee, c.BillSpecialServices, tenant.Lang);

    private ClientContractSummaryDto ToContractSummary(Contract c, IReadOnlyDictionary<int, StatusCode> statusMap, bool isCurrent)
    {
        var status = statusMap.GetValueOrDefault(c.StatusCodeId);
        var summary = Summary(c);
        return new ClientContractSummaryDto(c.ContractId, c.PublicId, c.ContractNumber, c.Title, c.StartDate, c.EndDate,
            status?.InternalCode ?? "", Label(status), c.AutoRenew,
            new ClientContractBillingDto(c.BillPerService, c.BillExtraPiece, c.BillDispatchFee, c.BillCodFee, c.BillSpecialServices, summary),
            summary, c.IsActive, isCurrent);
    }

    private async Task<ClientContactDto> ToContactDtoAsync(ClientContact c, CancellationToken ct)
    {
        // Solo los medios activos (includeInactive: false); HasEmail = tiene al menos un correo activo (Lote 243)
        var points = await contacts.GetForOwnerAsync(EntityTypes.ClientContact, c.ClientContactId, false, ct);
        var hasEmail = points.Any(p => p.IsActive && p.ContactType == ContactEmailType && !string.IsNullOrWhiteSpace(p.Value));
        return new(c.ClientContactId, c.FullName, c.Role, c.IsPrimary, c.IsActive, points, c.ReceivesEmailNotifications, hasEmail);
    }

    /// <summary>Código InternalCode del LookupCode CONTACT_TYPE de un correo electrónico.</summary>
    private const string ContactEmailType = "EMAIL";

    private async Task<ClientAddressDto> ToAddressAsync(Location l, CancellationToken ct)
    {
        var type = await lookups.GetAsync(l.LocationTypeLookupId, ct);
        var country = await lookups.GetAsync(l.CountryLookupId, ct);
        return new ClientAddressDto(l.LocationId, l.PublicId, l.Code, l.Name, type?.InternalCode ?? "", Label(type),
            l.Line1, l.Line2, l.City, l.State, l.PostalCode, country?.InternalCode ?? "", Label(country), l.IsActive);
    }

    private async Task<ClientPickupAddressDto> ToPickupAsync(Location l, bool fromCorporate, CancellationToken ct)
    {
        var a = await ToAddressAsync(l, ct);
        return new ClientPickupAddressDto(a.Id, a.PublicId, a.Code, a.Name, a.LocationType, a.LocationTypeLabel, a.Line1, a.Line2, a.City, a.State,
            a.PostalCode, a.Country, a.CountryLabel, a.IsActive, fromCorporate);
    }

    /// <summary>
    /// Lote 252: el patrón efectivo es el formato propio del cliente o, si no tiene, el de la COMPAÑÍA para ese tipo (envío y factura del cliente;
    /// FCL-##### de fábrica). El paquete no tiene patrón de la compañía (sin formato propio la pieza lleva el número del sistema): se informa la
    /// fábrica de siempre, PQT-#####. Los ejemplos se dibujan con el consecutivo 1, el momento de la compañía y {consignee} vacío.
    /// </summary>
    private async Task<ClientNumberSettingsDto> ToNumberSettingsAsync(Client c, CancellationToken ct)
    {
        var settings = NumberingSettings.FromClient(c);
        var order = NumberingRules.EffectivePattern(NumberKinds.Order, settings, await CompanyPatternAsync(NumberDocumentCatalog.Order, ct));
        var invoice = NumberingRules.EffectivePattern(NumberKinds.Invoice, settings, await CompanyPatternAsync(NumberDocumentCatalog.Invoice, ct));
        var package = NumberingRules.EffectivePattern(NumberKinds.Package, settings);
        var local = LocalNow();
        return new ClientNumberSettingsDto(c.ClientAssignsOrderNumber, c.ClientAssignsInvoiceNumber,
            c.OrderNumberFormat, c.InvoiceNumberFormat, c.PackageNumberFormat, order, invoice, package,
            Example(order, local), Example(invoice, local), Example(package, local));
    }

    /// <summary>El patrón dibujado con el consecutivo 1 (un patrón guardado que ya no valga se muestra tal cual).</summary>
    private static string Example(string pattern, DateTime local)
    {
        var parsed = NumberTemplate.Parse(pattern);
        return parsed.Ok ? NumberTemplate.Render(parsed.Tokens, 1, new NumberTemplate.Values(local)) : pattern;
    }

    private string Label(LookupCode? l) => l is null ? "" : MultilingualText.Resolve(l.LabelJson, tenant.Lang);
    private string Label(StatusCode? s) => s is null ? "" : MultilingualText.Resolve(s.LabelJson, tenant.Lang);
    private static string? RowVersionOf(byte[]? rv) => rv is null ? null : Convert.ToBase64String(rv);
    private DateOnly Today() => _clock.Today;
}
