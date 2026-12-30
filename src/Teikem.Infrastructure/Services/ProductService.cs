using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Clients;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Wms;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 6 (P2) — maestro de productos (R23, R24, R26, R31, R32): SKU propio o de un cliente 3PL (dueño = Product.ClientId,
/// nunca el TenantId), unidad base y seguimiento por catálogo, costo/precio, mínimos, posición preferida, lotes y series.
/// - El TenantId sale del principal; todo se lee bajo el filtro global de tenant. Las hijas sin TenantId (lote, serie,
///   posición, zona, línea de recibo) se alcanzan SIEMPRE uniendo con su padre filtrado (Product, Warehouse, ReceiptHeader).
/// - Todas las lecturas reciben InventoryScope (D44): con OwnerClientId solo se ven los productos de ese dueño y los demás
///   dan 404 'Producto no encontrado.' (sin oráculo). Los controladores internos pasan InventoryScope.Any.
/// - Seguimiento, unidad base y dueño son inmutables desde el primer movimiento del ledger (D25): la verificación corre
///   dentro de la transacción con el producto bloqueado y el rango de saldos del producto bloqueado (HOLDLOCK), así que
///   ningún movimiento concurrente se cuela entre la verificación y la escritura.
/// - Desactivar sigue el orden obligatorio del lote: encabezado Product (U) → rango de saldos HOLDLOCK → verificación →
///   escritura. Nunca DELETE.
/// - QtyAvailable (columna computada) nunca se lee: el disponible se calcula en código (en mano − reservado).
/// </summary>
public sealed class ProductService(TeikemDbContext db, ITenantContext tenant, ILookupCache lookups, ITenantClock? clock = null, OutputEntityRecorder? outputs = null)
{
    /// <summary>2026-10-21: avisa a las integraciones de salida de productos que este cambió (sale en su siguiente envío).</summary>
    private async Task RecordOutputAsync(Guid publicId, CancellationToken ct)
    {
        if (outputs is null) return;
        var id = await db.Set<Product>().AsNoTracking().Where(p => p.PublicId == publicId).Select(p => (int?)p.ProductId).FirstOrDefaultAsync(ct);
        if (id is int productId) await outputs.RecordAsync(Teikem.Domain.Orders.ImportKinds.Product, new[] { productId }, ct);
    }

    private readonly ITenantClock _clock = clock ?? TenantClock.Default;

    /// <summary>Tope de series por consulta (use el buscador para acotar).</summary>
    public const int MaxSerialRows = 1000;
    /// <summary>Unidad base por defecto cuando el alta no la indica.</summary>
    public const string DefaultBaseUom = "UN";

    public static string UnknownUomMessage(string code) => $"Unidad de medida desconocida: '{code}'.";
    public static string UnknownTrackingMessage(string code) => $"Tipo de seguimiento desconocido: '{code}'.";
    public static string UnknownSerialStatusMessage(string code) => $"Estatus de serie desconocido: '{code}'.";

    /// <summary>Campos que el PATCH rechaza aunque lleguen en el cuerpo (van a Extra por no estar en el contrato).</summary>
    private static readonly string[] ImmutableOnPatch = { "sku" };

    /// <summary>Zonas cuyo inventario no cuenta para 'solo con disponible' (selector de recolección, R37; D14; Lote 27: En renta).</summary>
    private static readonly string[] NonPickableZoneTypes = { ZoneTypes.Quarantine, ZoneTypes.CrossDock, ZoneTypes.Rental };

    private sealed record Totals(decimal OnHand, decimal Reserved);
    private sealed record OwnerInfo(Guid PublicId, string Name);
    private sealed record PreferredLocation(int? WarehouseId, int? BinId, bool BinIsPicking);

    // ================================================================ lista

    public async Task<ProductPageDto> ListAsync(ProductListQuery q, InventoryScope scope, CancellationToken ct)
    {
        q ??= new ProductListQuery();
        scope ??= InventoryScope.Any;
        var skip = Math.Max(0, q.Skip);
        var take = q.Take <= 0 ? 100 : Math.Min(q.Take, ProductRules.MaxPageSize);

        var query = Scoped(scope).AsNoTracking();
        if (!q.IncludeOfferKits) query = query.Where(p => !p.IsOfferKit);   // Lote 231: los kits de oferta no aparecen en Productos e inventario
        if (q.ActiveOnly) query = query.Where(p => p.IsActive);
        if (q.OwnOnly == true) query = query.Where(p => p.ClientId == null);
        if (q.OwnerClientPublicId is Guid ownerPublicId)
        {
            var owner = await db.ResolveClientAsync(ownerPublicId, ct);
            query = query.Where(p => p.ClientId == owner.ClientId);
        }
        if (q.OwnerClientPublicIds is { Length: > 0 } || q.IncludeOwn)
        {
            // Filtro «Dueño» (varios): clientes elegidos y/o "Propio" (sin cliente). Un cliente inexistente → 404, como en el Kárdex.
            var pubs = (q.OwnerClientPublicIds ?? Array.Empty<Guid>()).Distinct().ToList();
            var ownerIds = new List<int?>();
            if (pubs.Count > 0)
            {
                ownerIds = await db.Set<Client>().AsNoTracking().Where(c => pubs.Contains(c.PublicId)).Select(c => (int?)c.ClientId).ToListAsync(ct);
                if (ownerIds.Count != pubs.Count) throw new NotFoundException("Cliente");
            }
            var includeOwn = q.IncludeOwn;
            query = query.Where(p => (includeOwn && p.ClientId == null) || ownerIds.Contains(p.ClientId));
        }
        if (q.CategoryIds is { Length: > 0 })
        {
            // Categoría con sus subcategorías.
            var parents = await CategoryParentsAsync(ct);
            var wanted = ProductRules.WithDescendants(q.CategoryIds, parents).ToList();
            query = query.Where(p => p.ProductCategoryId != null && wanted.Contains(p.ProductCategoryId.Value));
        }
        if (!string.IsNullOrWhiteSpace(q.Search))
        {
            var s = q.Search.Trim();
            var clients = db.Set<Client>().AsNoTracking();
            query = query.Where(p => p.Sku.Contains(s) || p.Name.Contains(s) || (p.Barcode != null && p.Barcode.Contains(s))
                                     || clients.Any(c => c.ClientId == p.ClientId && c.Name.Contains(s)));
        }
        // Lote 12: selección de SKU, nombre (contiene) y marcas (igualdad), estos dos sin distinguir mayúsculas.
        if (q.ProductPublicIds is { Length: > 0 })
        {
            var pubs = q.ProductPublicIds.Distinct().ToList();
            query = query.Where(p => pubs.Contains(p.PublicId));
        }
        if (!string.IsNullOrWhiteSpace(q.Name))
        {
            var n = q.Name.Trim().ToLowerInvariant();
            query = query.Where(p => p.Name.ToLower().Contains(n));
        }
        if (ProductRules.NormalizeTextFilter(q.Brands) is { } brands)
            query = query.Where(p => p.Brand != null && brands.Contains(p.Brand.ToLower()));

        // Almacenes: el singular (compatibilidad) y la lista se combinan; acotan totales y cálculos, no la lista.
        var warehouseIds = await ResolveWarehouseIdsAsync(q.WarehousePublicId, q.WarehousePublicIds, ct);

        if (q.SerialOnly || q.SerialMissing)
        {
            var serialTrackingId = await lookups.TryGetIdAsync(LookupDomains.TrackingType, TrackingTypes.Serial, ct);
            var serials = db.Set<InventorySerial>().AsNoTracking();
            if (q.SerialOnly)
            {
                // Lote 12: rastreo SERIAL o con números de serie registrados (la serie se alcanza por su producto filtrado).
                query = serialTrackingId is int sid
                    ? query.Where(p => p.TrackingTypeLookupId == sid || serials.Any(s => s.ProductId == p.ProductId))
                    : query.Where(p => serials.Any(s => s.ProductId == p.ProductId));
            }
            if (q.SerialMissing)
            {
                // Lote 12 (KPI 'series por capturar'): activos SERIAL con existencia en mano mayor que sus series en stock
                // (AVAILABLE, RESERVED y, Lote 27, ON_RENT e IN_PROCESS: SerialStatuses.InStock; en los almacenes indicados si
                // los hay). Misma regla que ProductRules.IsSerialMissing. Un estatus que no esté sembrado no cuenta.
                if (serialTrackingId is not int sid) query = query.Where(p => false);
                else
                {
                    var inStockCodes = SerialStatuses.InStock.ToList();
                    var inStock = await db.StatusCodes.AsNoTracking()
                        .Where(s => s.Entity == StatusDomains.SerialStatus && inStockCodes.Contains(s.InternalCode))
                        .Select(s => (int?)s.StatusCodeId).ToListAsync(ct);
                    var serialsInStock = serials.Where(s => inStock.Contains(s.StatusCodeId));
                    if (warehouseIds is not null)
                        serialsInStock = serialsInStock.Where(s => s.CurrentWarehouseId != null && warehouseIds.Contains(s.CurrentWarehouseId.Value));
                    var onHand = StockIn(warehouseIds);
                    query = query.Where(p => p.IsActive && p.TrackingTypeLookupId == sid
                                             && (onHand.Where(b => b.ProductId == p.ProductId).Sum(b => (decimal?)b.QtyOnHand) ?? 0m)
                                                > serialsInStock.Count(s => s.ProductId == p.ProductId));
                }
            }
        }

        if (q.OnlyAvailable)
        {
            // Solo productos con disponible recolectable > 0 (sin cuarentena ni cross-dock), en el almacén si se indicó.
            var excludedTypeIds = new List<int>();
            foreach (var code in NonPickableZoneTypes)
                if (await lookups.TryGetIdAsync(LookupDomains.ZoneType, code, ct) is int id) excludedTypeIds.Add(id);
            var excludedBins = from b in db.Set<WarehouseBin>().AsNoTracking()
                               join w in db.Set<Warehouse>().AsNoTracking() on b.WarehouseId equals w.WarehouseId
                               join z in db.Set<WarehouseZone>().AsNoTracking() on b.WarehouseZoneId equals z.WarehouseZoneId
                               where z.ZoneTypeLookupId != null && excludedTypeIds.Contains(z.ZoneTypeLookupId.Value)
                               select b.WarehouseBinId;
            var balances = StockIn(warehouseIds)
                .Where(b => b.WarehouseBinId == null || !excludedBins.Contains(b.WarehouseBinId.Value));
            query = query.Where(p => balances.Where(b => b.ProductId == p.ProductId).Sum(b => b.QtyOnHand - b.QtyReserved) > 0);
        }

        if (q.OnlyOnHand)
        {
            // Ajuste del 2026-09-30 (KPI 'Unidades totales'): existencia en mano > 0 en todas las posiciones (sin excluir zonas:
            // la cifra del indicador suma todos los saldos), en los almacenes indicados si los hay. Mismo patrón que OnlyAvailable.
            var onHand = StockIn(warehouseIds);
            query = query.Where(p => onHand.Where(b => b.ProductId == p.ProductId).Sum(b => b.QtyOnHand) > 0);
        }

        if (q.BelowMin)
        {
            // Lote 7A: bajo mínimo con el mismo cálculo que ProductRules.IsBelowMin de la lista (activo, con mínimo y disponible
            // = en mano − reservado de todas las posiciones, o de los almacenes indicados, menor que el mínimo; sin saldo = 0).
            var stock = StockIn(warehouseIds);
            query = query.Where(p => p.IsActive && p.MinQty != null
                                     && (stock.Where(b => b.ProductId == p.ProductId).Sum(b => (decimal?)(b.QtyOnHand - b.QtyReserved)) ?? 0m) < p.MinQty);
        }

        if (q.Unavailable)
        {
            // 2026-10-05 (tableta 'No disponibles'): activos cuyo disponible (en mano − reservado de todas las posiciones, o de los
            // almacenes indicados; sin saldo = 0) no es mayor que cero. Es el complemento de la columna "Disponible" de la tabla.
            var stockU = StockIn(warehouseIds);
            query = query.Where(p => p.IsActive
                                     && (stockU.Where(b => b.ProductId == p.ProductId).Sum(b => (decimal?)(b.QtyOnHand - b.QtyReserved)) ?? 0m) <= 0m);
        }

        if (q.HasAvailable)
        {
            // 2026-10-09 (switch «Con disponible»): disponible (en mano − reservado de todas las posiciones, o de los almacenes indicados) > 0:
            // la misma suma de la columna «Disponible» de la tabla.
            var stockH = StockIn(warehouseIds);
            query = query.Where(p => (stockH.Where(b => b.ProductId == p.ProductId).Sum(b => (decimal?)(b.QtyOnHand - b.QtyReserved)) ?? 0m) > 0m);
        }

        var binFilter = MatchingBins(q);
        if (binFilter is not null)
        {
            // 2026-10-10 (filtro «Posición» de Productos e inventario): productos con existencia en una posición cuyo código CONTIENE el texto,
            // en los almacenes indicados si los hay. Las cantidades de la lista son las de ESAS posiciones (ver ToItemsAsync).
            // 2026-10-12: también por las posiciones elegidas (BinIds, filtro desplegable con búsqueda); con ambos, deben cumplir los dos.
            var matchingBins = binFilter;
            var inBins = StockIn(warehouseIds).Where(b => b.QtyOnHand > 0 && b.WarehouseBinId != null);
            query = query.Where(p => inBins.Any(b => b.ProductId == p.ProductId && matchingBins.Any(x => x.WarehouseBinId == b.WarehouseBinId)));
        }

        var total = await query.CountAsync(ct);
        IOrderedQueryable<Product> ordered;
        if (q.SelectorOrder)
        {
            // Orden de los selectores de producto (maestro L1207): primero la mercancía de clientes 3PL, el cliente que más
            // inventario en mano almacena antes (Σ QtyOnHand de todos sus productos en el tenant), cada cliente como bloque
            // contiguo; al final los suministros propios (ClientId NULL). Dentro de cada bloque, por SKU. Sin nombres fijos.
            var stock = db.Set<StockBalance>().AsNoTracking();
            var owned = db.Set<Product>().AsNoTracking();
            ordered = query
                .OrderBy(p => p.ClientId == null ? 1 : 0)
                .ThenByDescending(p => p.ClientId == null
                    ? 0m
                    : (from b in stock
                       join o in owned on b.ProductId equals o.ProductId
                       where o.ClientId == p.ClientId
                       select (decimal?)b.QtyOnHand).Sum() ?? 0m)
                .ThenBy(p => p.ClientId)
                .ThenBy(p => p.Sku);
        }
        else
        {
            // Pantalla Productos e inventario: por SKU.
            ordered = query.OrderBy(p => p.Sku);
        }
        var page = await ordered.ThenBy(p => p.ProductId).Skip(skip).Take(take).ToListAsync(ct);

        var items = await ToItemsAsync(page, warehouseIds, ct, binFilter);
        return new ProductPageDto(total, skip, take, items);
    }

    /// <summary>
    /// Lote 12 — marcas distintas de los productos del tenant (activos e inactivos, dentro del scope) para el filtro Marca:
    /// search = la marca contiene el texto (sin distinguir mayúsculas). Sin repetir sin distinguir mayúsculas, ordenadas y
    /// acotadas a ProductRules.MaxBrandRows.
    /// </summary>
    public async Task<IReadOnlyList<string>> ListBrandsAsync(string? search, InventoryScope scope, CancellationToken ct)
    {
        var query = Scoped(scope ?? InventoryScope.Any).AsNoTracking().Where(p => p.Brand != null && p.Brand != "" && !p.IsOfferKit);   // Lote 231: sin kits de oferta
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLowerInvariant();
            query = query.Where(p => p.Brand!.ToLower().Contains(s));
        }
        var brands = await query.Select(p => p.Brand).Distinct().ToListAsync(ct);
        return ProductRules.DistinctBrands(brands);
    }

    // ================================================================ ficha, lotes y series

    public async Task<ProductDetailDto> GetAsync(Guid publicId, InventoryScope scope, CancellationToken ct)
    {
        var p = await ResolveProductAsync(publicId, scope ?? InventoryScope.Any, ct);
        return await ToDetailAsync(p, ct);
    }

    /// <summary>Lote 8A — 404 de la búsqueda por código escaneado.</summary>
    public const string BarcodeNotFound = "No hay un producto con ese código.";

    /// <summary>404 con el mensaje exacto de la búsqueda por código (NotFoundException arma '{qué} no encontrado.').</summary>
    public sealed class BarcodeNotFoundException() : TeikemException(BarcodeNotFound, 404, "not_found");

    /// <summary>
    /// Lote 8A — producto por código escaneado (aparato de almacén): primero por código de barras exacto y, si no hay, por
    /// SKU exacto; solo productos activos dentro del scope. Un mismo SKU puede existir para varios dueños (propio y clientes
    /// 3PL): gana el propio y, entre clientes, el de menor ProductId (el dado de alta primero; orden estable). Sin coincidencia → 404 'No hay un producto con
    /// ese código.'.
    /// </summary>
    public async Task<ProductDetailDto> GetByBarcodeAsync(string? code, InventoryScope scope, CancellationToken ct)
    {
        var c = code?.Trim();
        if (string.IsNullOrEmpty(c)) throw new BarcodeNotFoundException();
        var active = Scoped(scope ?? InventoryScope.Any).AsNoTracking().Where(p => p.IsActive);
        var p = await active.Where(x => x.Barcode == c).OrderBy(x => x.ClientId != null).ThenBy(x => x.ProductId).FirstOrDefaultAsync(ct)
                ?? await active.Where(x => x.Sku == c).OrderBy(x => x.ClientId != null).ThenBy(x => x.ProductId).FirstOrDefaultAsync(ct)
                ?? throw new BarcodeNotFoundException();
        return await ToDetailAsync(p, ct);
    }

    /// <summary>Lotes del producto con su existencia en mano (todas las ubicaciones). Orden FEFO: vencimiento ascendente, sin fecha al final.</summary>
    public async Task<IReadOnlyList<LotDto>> ListLotsAsync(Guid publicId, InventoryScope scope, CancellationToken ct)
    {
        var p = await ResolveProductAsync(publicId, scope ?? InventoryScope.Any, ct);
        // InventoryLot no lleva TenantId: se alcanza por su producto filtrado.
        var lots = await (from l in db.Set<InventoryLot>().AsNoTracking()
                          join pr in db.Set<Product>().AsNoTracking() on l.ProductId equals pr.ProductId
                          where pr.ProductId == p.ProductId
                          select l).ToListAsync(ct);
        if (lots.Count == 0) return Array.Empty<LotDto>();

        var onHand = await db.Set<StockBalance>().AsNoTracking()
            .Where(b => b.ProductId == p.ProductId && b.LotId != null)
            .GroupBy(b => b.LotId!.Value)
            .Select(g => new { LotId = g.Key, Qty = g.Sum(b => b.QtyOnHand) })
            .ToDictionaryAsync(x => x.LotId, x => x.Qty, ct);

        var today = _clock.Today;
        return lots
            .OrderBy(l => l.ExpiryDate is null).ThenBy(l => l.ExpiryDate).ThenBy(l => l.LotNumber, StringComparer.OrdinalIgnoreCase)
            .Select(l => new LotDto(l.LotId, l.LotNumber, l.ManufactureDate, l.ExpiryDate, ProductRules.DaysToExpiry(l.ExpiryDate, today),
                onHand.GetValueOrDefault(l.LotId), l.IsActive))
            .ToList();
    }

    /// <summary>
    /// Series del producto con estatus (SerialStatus) y ubicación actual. status acepta 'A,B' (códigos); search busca dentro
    /// del número de serie. Tope MaxSerialRows por número de serie ascendente.
    /// </summary>
    public async Task<IReadOnlyList<SerialDto>> ListSerialsAsync(Guid publicId, string? status, string? search, InventoryScope scope, CancellationToken ct)
    {
        var p = await ResolveProductAsync(publicId, scope ?? InventoryScope.Any, ct);
        var statusMap = await SerialStatusMapAsync(ct);

        // InventorySerial no lleva TenantId: se alcanza por su producto filtrado.
        var query = from s in db.Set<InventorySerial>().AsNoTracking()
                    join pr in db.Set<Product>().AsNoTracking() on s.ProductId equals pr.ProductId
                    where pr.ProductId == p.ProductId
                    select s;

        var codes = (status ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(c => c.ToUpperInvariant()).Distinct().ToList();
        if (codes.Count > 0)
        {
            var ids = new List<int>();
            foreach (var code in codes)
            {
                var hit = statusMap.FirstOrDefault(kv => string.Equals(kv.Value.Code, code, StringComparison.OrdinalIgnoreCase));
                if (hit.Value is null) throw new ValidationException("status", UnknownSerialStatusMessage(code));
                ids.Add(hit.Key);
            }
            query = query.Where(s => s.StatusCodeId != null && ids.Contains(s.StatusCodeId.Value));
        }
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(s => s.SerialNumber.Contains(term));
        }

        var serials = await query.OrderBy(s => s.SerialNumber).ThenBy(s => s.SerialId).Take(MaxSerialRows).ToListAsync(ct);
        if (serials.Count == 0) return Array.Empty<SerialDto>();

        var lotIds = serials.Where(s => s.LotId.HasValue).Select(s => s.LotId!.Value).Distinct().ToList();
        var lotNumbers = lotIds.Count == 0
            ? new Dictionary<int, string>()
            : await (from l in db.Set<InventoryLot>().AsNoTracking()
                     join pr in db.Set<Product>().AsNoTracking() on l.ProductId equals pr.ProductId
                     where pr.ProductId == p.ProductId && lotIds.Contains(l.LotId)
                     select new { l.LotId, l.LotNumber }).ToDictionaryAsync(x => x.LotId, x => x.LotNumber, ct);

        var whIds = serials.Where(s => s.CurrentWarehouseId.HasValue).Select(s => s.CurrentWarehouseId!.Value).Distinct().ToList();
        var warehouses = whIds.Count == 0
            ? new Dictionary<int, (Guid PublicId, string Code)>()
            : (await db.Set<Warehouse>().AsNoTracking().Where(w => whIds.Contains(w.WarehouseId))
                .Select(w => new { w.WarehouseId, w.PublicId, w.Code }).ToListAsync(ct))
                .ToDictionary(w => w.WarehouseId, w => (w.PublicId, w.Code));
        var binCodes = await BinCodesAsync(serials.Where(s => s.CurrentBinId.HasValue).Select(s => s.CurrentBinId!.Value), ct);

        return serials.Select(s =>
        {
            var st = s.StatusCodeId is int sid ? statusMap.GetValueOrDefault(sid) : null;
            (Guid PublicId, string Code)? wh = s.CurrentWarehouseId is int wid && warehouses.TryGetValue(wid, out var w) ? w : null;
            return new SerialDto(s.SerialId, s.SerialNumber, s.LotId, s.LotId is int lid ? lotNumbers.GetValueOrDefault(lid) : null,
                st?.Code, st?.Label, wh?.PublicId, wh?.Code, s.CurrentBinId, s.CurrentBinId is int bid ? binCodes.GetValueOrDefault(bid) : null);
        }).ToList();
    }

    // ================================================================ alta

    /// <summary>
    /// Lote 232: el rastreo de un kit armado lo deciden sus piezas; al cambiar su composición (sin movimientos ni existencia) AssembledKitService lo fija aquí, para que la
    /// escritura del seguimiento siga viviendo solo en ProductService (y la conversión a serie).
    /// </summary>
    internal static void ApplyAssembledKitTracking(Product product, int trackingId) => product.TrackingTypeLookupId = trackingId;

    public async Task<ProductDetailDto> CreateAsync(ProductCreateRequest req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        var errors = new Dictionary<string, string[]>();

        var (sku, skuError) = ProductRules.NormalizeSku(req.Sku);
        if (skuError is not null) errors["sku"] = new[] { skuError };
        var (name, nameError) = ProductRules.NormalizeName(req.Name);
        if (nameError is not null) errors["name"] = new[] { nameError };
        var (barcode, barcodeError) = ProductRules.NormalizeBarcode(req.Barcode);
        if (barcodeError is not null) errors["barcode"] = new[] { barcodeError };
        var (brand, brandError) = ProductRules.NormalizeBrand(req.Brand);
        if (brandError is not null) errors["brand"] = new[] { brandError };
        var (model, modelError) = ProductRules.NormalizeModel(req.Model);
        if (modelError is not null) errors["model"] = new[] { modelError };
        if (ProductRules.Money(req.PurchaseCost, "costo") is string costError) errors["purchaseCost"] = new[] { costError };
        if (ProductRules.Money(req.SalePrice, "precio") is string priceError) errors["salePrice"] = new[] { priceError };
        foreach (var (field, message) in ProductRules.ValidateMeasures(req.WeightKg, req.VolumeM3)) errors[field] = new[] { message };
        var (dimensionUnit, weightUnit) = ValidateDimensions(errors, req.Length, req.Width, req.Height, req.DimensionUnit, req.Weight, req.WeightUnit);   // Lote 230

        var uomCode = string.IsNullOrWhiteSpace(req.BaseUom) ? DefaultBaseUom : req.BaseUom.Trim().ToUpperInvariant();
        var uomId = await lookups.TryGetIdAsync(LookupDomains.UnitOfMeasure, uomCode, ct);
        if (uomId is null) errors["baseUom"] = new[] { UnknownUomMessage(uomCode) };
        var trackingCode = string.IsNullOrWhiteSpace(req.TrackingType) ? TrackingTypes.None : req.TrackingType.Trim().ToUpperInvariant();
        var trackingId = await lookups.TryGetIdAsync(LookupDomains.TrackingType, trackingCode, ct);
        if (trackingId is null) errors["trackingType"] = new[] { UnknownTrackingMessage(trackingCode) };
        // empaques (2026-10-09; de recibo, almacenaje y despacho desde 2026-12-30): cada uno ambos o ninguno; sin campos de almacenaje ni despacho, el mismo para los tres
        var separatePacks = req.SeparatePacks;
        var receivingChange = await PackChangeAsync(errors, ProductPackKind.Receiving, req.PackUom, req.PackQty, false, ct);
        var storageChange = await PackChangeAsync(errors, ProductPackKind.Storage, req.StoragePackUom, req.StoragePackQty, req.ClearStoragePack == true, ct);
        var dispatchChange = await PackChangeAsync(errors, ProductPackKind.Dispatch, req.DispatchPackUom, req.DispatchPackQty, req.ClearDispatchPack == true, ct);
        var packs = ProductRules.FinalPacks(ProductPacks.None, receivingChange, storageChange, dispatchChange, separatePacks);
        AddPackErrors(errors, packs, uomId, separatePacks);
        // 2026-12-15 (requerimiento 6): «Se vende solo por paquete». 2026-12-30: con SU cantidad (salePackQty), que no depende de los empaques; un cliente del API anterior que
        // solo manda sellByPack usa las unidades del empaque de recibo
        var (salePackQty, saleRuleError) = SalesPackRules.FinalRule(null, req.SellByPack, req.SalePackQty, packs.Receiving.UomId is null ? null : packs.Receiving.Qty);
        if (saleRuleError is { } saleError) errors[saleError.Field] = new[] { saleError.Message };
        if (errors.Count > 0) throw new ValidationException(errors);

        // Dueño (cliente 3PL) activo del tenant; NULL = propio. Categoría activa del tenant. Preferidos del tenant.
        int? ownerId = null;
        if (req.OwnerClientPublicId is Guid ownerPublicId)
            ownerId = ClientQueries.EnsureClientActive(await db.ResolveClientAsync(ownerPublicId, ct)).ClientId;
        int? categoryId = req.CategoryId is int cid ? (await ResolveActiveCategoryAsync(cid, ct)).ProductCategoryId : null;
        var preferred = await ResolvePreferredAsync(req.PreferredWarehousePublicId, req.PreferredBinId, ct);

        // Lote 34: excepción de rotación del producto (vacío o ausente = la de la compañía).
        var rotation = string.IsNullOrWhiteSpace(req.RotationMethod) ? null
            : RotationRules.Parse(req.RotationMethod) ?? throw new ValidationException("rotationMethod", RotationRules.InvalidMethod);
        // 2026-10-20: la excepción debe aplicar al tipo del producto (con lote: FEFO o FIFO; sin lote ni series: FIFO o por posición)
        if (rotation is not null && !RotationRules.AppliesTo(rotation, trackingCode == TrackingTypes.Lot))
            throw new ValidationException("rotationMethod", trackingCode == TrackingTypes.Lot ? RotationRules.InvalidProductMethodForLot : RotationRules.InvalidProductMethodForNoLot);

        var minQty = ZeroAsNull(req.MinQty);
        var minPick = ZeroAsNull(req.MinPickQty);
        var maxPick = ZeroAsNull(req.MaxPickQty);
        var minErrors = ProductRules.ValidateMinimums(minQty, minPick, maxPick, preferred.BinIsPicking);
        if (minErrors.Count > 0) throw new ValidationException(minErrors.ToDictionary(e => e.Field, e => new[] { e.Message }));

        // SKU único por dueño (UQ_Product_Sku sin filtro: también entre inactivos); código de barras único entre activos.
        if (await db.Set<Product>().AnyAsync(p => p.ClientId == ownerId && p.Sku == sku, ct)) throw new ConflictException(ProductRules.SkuTaken);
        if (barcode is not null && await db.Set<Product>().AnyAsync(p => p.IsActive && p.Barcode == barcode, ct))
            throw new ConflictException(ProductRules.BarcodeTaken);

        var product = new Product
        {
            PublicId = Guid.NewGuid(),
            TenantId = tenantId,
            ClientId = ownerId,
            Sku = sku!,
            Name = name!,
            ProductCategoryId = categoryId,
            BaseUomLookupId = uomId!.Value,
            SellByPack = salePackQty is not null,
            SalePackQty = salePackQty,
            TrackingTypeLookupId = trackingId!.Value,
            WeightKg = req.WeightKg,
            VolumeM3 = req.VolumeM3,
            Barcode = barcode,
            PurchaseCost = req.PurchaseCost,
            SalePrice = req.SalePrice,
            PreferredWarehouseId = preferred.WarehouseId,
            PreferredBinId = preferred.BinId,
            MinQty = minQty,
            MinPickQty = minPick,
            MaxPickQty = maxPick,
            RotationMethod = rotation,
            Brand = brand,
            Model = model,
            IsActive = true,
        };
        packs.WriteTo(product);
        await ApplyDimensionsAsync(product, req.Length, req.Width, req.Height, dimensionUnit, req.VolumeM3, req.Weight, weightUnit, req.WeightKg, ct);   // Lote 230
        db.Set<Product>().Add(product);
        await SaveProductAsync(ct);
        await RecordOutputAsync(product.PublicId, ct);
        return await GetAsync(product.PublicId, InventoryScope.Any, ct);
    }

    /// <summary>Lo que la petición dice de un empaque, con su unidad resuelta; una unidad desconocida deja el error en el campo de ESE empaque.</summary>
    private async Task<PackChange> PackChangeAsync(Dictionary<string, string[]> errors, ProductPackKind kind, string? uom, decimal? qty, bool clear, CancellationToken ct)
    {
        if (clear) return new PackChange(null, null, true);
        int? uomId = null;
        if (!string.IsNullOrWhiteSpace(uom))
        {
            var code = uom.Trim().ToUpperInvariant();
            uomId = await lookups.TryGetIdAsync(LookupDomains.UnitOfMeasure, code, ct);
            if (uomId is null) errors[ProductRules.PackUomField(kind)] = new[] { ProductRules.UnknownPackUom(kind, code) };
        }
        return new PackChange(uomId, qty, false);
    }

    /// <summary>Agrega los errores de los tres empaques; el que ya tiene su unidad desconocida no repite (sin unidad, lo demás no se puede revisar).</summary>
    private static void AddPackErrors(Dictionary<string, string[]> errors, ProductPacks packs, int? baseUomId, bool independent)
    {
        var unknown = Enum.GetValues<ProductPackKind>().Where(k => errors.ContainsKey(ProductRules.PackUomField(k)))
            .SelectMany(k => new[] { ProductRules.PackUomField(k), ProductRules.PackQtyField(k) }).ToHashSet();
        foreach (var (field, message) in ProductRules.ValidatePacks(packs, baseUomId, independent))
            if (!unknown.Contains(field)) errors[field] = new[] { message };
    }

    // ================================================================ edición en línea

    /// <summary>
    /// PATCH: null = sin cambio. 'sku' en el cuerpo → 400 (el SKU se fija al crear). Seguimiento, unidad base o dueño con
    /// movimientos → 409 Immutable. Barcode "" o clearBarcode quitan el código; clearOwner = propio; clearCategory y
    /// clearPreferred quitan categoría y preferidos. En los mínimos, 0 = sin mínimo. rowVersion opcional (409 si cambió).
    /// </summary>
    public async Task<ProductDetailDto> UpdateAsync(Guid publicId, ProductPatchRequest req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("body", "El cuerpo de la solicitud es obligatorio.");
        if (req.Extra is not null)
            foreach (var key in req.Extra.Keys)
            {
                var hit = ImmutableOnPatch.FirstOrDefault(f => string.Equals(f, key, StringComparison.OrdinalIgnoreCase));
                if (hit is not null) throw new ValidationException(hit, ProductRules.SkuImmutable);
            }

        var errors = new Dictionary<string, string[]>();
        string? name = null;
        if (req.Name is not null)
        {
            var (n, nameError) = ProductRules.NormalizeName(req.Name);
            if (nameError is not null) errors["name"] = new[] { nameError };
            name = n;
        }
        string? barcode = null;
        if (req.Barcode is not null)
        {
            var (b, barcodeError) = ProductRules.NormalizeBarcode(req.Barcode);
            if (barcodeError is not null) errors["barcode"] = new[] { barcodeError };
            barcode = b;
        }
        // Lote 12: marca y modelo; null = sin cambio, "" = quitarlos.
        string? brand = null;
        if (req.Brand is not null)
        {
            var (normalizedBrand, brandError) = ProductRules.NormalizeBrand(req.Brand);
            if (brandError is not null) errors["brand"] = new[] { brandError };
            brand = normalizedBrand;
        }
        string? model = null;
        if (req.Model is not null)
        {
            var (normalizedModel, modelError) = ProductRules.NormalizeModel(req.Model);
            if (modelError is not null) errors["model"] = new[] { modelError };
            model = normalizedModel;
        }
        if (ProductRules.Money(req.PurchaseCost, "costo") is string costError) errors["purchaseCost"] = new[] { costError };
        if (ProductRules.Money(req.SalePrice, "precio") is string priceError) errors["salePrice"] = new[] { priceError };
        foreach (var (field, message) in ProductRules.ValidateMeasures(req.WeightKg, req.VolumeM3)) errors[field] = new[] { message };
        var (dimensionUnit, weightUnit) = ValidateDimensions(errors, req.Length, req.Width, req.Height, req.DimensionUnit, req.Weight, req.WeightUnit);   // Lote 230

        int? uomId = null;
        if (!string.IsNullOrWhiteSpace(req.BaseUom))
        {
            var code = req.BaseUom.Trim().ToUpperInvariant();
            uomId = await lookups.TryGetIdAsync(LookupDomains.UnitOfMeasure, code, ct);
            if (uomId is null) errors["baseUom"] = new[] { UnknownUomMessage(code) };
        }
        int? trackingId = null;
        if (!string.IsNullOrWhiteSpace(req.TrackingType))
        {
            var code = req.TrackingType.Trim().ToUpperInvariant();
            trackingId = await lookups.TryGetIdAsync(LookupDomains.TrackingType, code, ct);
            if (trackingId is null) errors["trackingType"] = new[] { UnknownTrackingMessage(code) };
        }
        var separatePacks = req.SeparatePacks;   // 2026-12-30: sin campos de almacenaje ni despacho, lo que se diga del empaque vale para los tres
        var receivingChange = await PackChangeAsync(errors, ProductPackKind.Receiving, req.PackUom, req.PackQty, req.ClearPack == true, ct);
        var storageChange = await PackChangeAsync(errors, ProductPackKind.Storage, req.StoragePackUom, req.StoragePackQty, req.ClearStoragePack == true, ct);
        var dispatchChange = await PackChangeAsync(errors, ProductPackKind.Dispatch, req.DispatchPackUom, req.DispatchPackQty, req.ClearDispatchPack == true, ct);
        if (errors.Count > 0) throw new ValidationException(errors);

        // Referencias del tenant resueltas antes de la transacción (lecturas bajo el filtro de tenant).
        int? newOwnerId = null;
        if (req.ClearOwner != true && req.OwnerClientPublicId is Guid ownerPublicId)
            newOwnerId = ClientQueries.EnsureClientActive(await db.ResolveClientAsync(ownerPublicId, ct)).ClientId;
        int? newCategoryId = null;
        if (req.ClearCategory != true && req.CategoryId is int cid) newCategoryId = (await ResolveActiveCategoryAsync(cid, ct)).ProductCategoryId;

        var current = await ResolveProductAsync(publicId, InventoryScope.Any, ct);
        await db.RunInTransactionAsync(async ct2 =>
        {
            // 1. Encabezado Product bloqueado (U) y tracked.
            var product = await LockProductAsync(current.ProductId, ct2);
            db.ApplyRowVersion(product, req.RowVersion);

            // 2. Inmutables tras el primer movimiento (D25): con el rango de saldos del producto bloqueado (HOLDLOCK),
            //    ningún movimiento nuevo del producto puede entrar entre la verificación y la escritura.
            var ownerTarget = req.ClearOwner == true ? null : newOwnerId ?? product.ClientId;
            var trackingChanges = trackingId is int t && t != product.TrackingTypeLookupId;
            var uomChanges = uomId is int u && u != product.BaseUomLookupId;
            var ownerChanges = ownerTarget != product.ClientId;
            // Lote 232: el rastreo y el dueño de un kit armado los fijan sus piezas (se cambian con la composición, o creando un kit nuevo)
            if ((trackingChanges || ownerChanges) && product.ProductTypeLookupId is int typeId
                && typeId == await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.AssembledKit, ct2))
                throw new StatusRuleException(trackingChanges ? AssembledKitRules.TrackingFixed : AssembledKitRules.OwnerFixed);
            if (trackingChanges || uomChanges || ownerChanges)
            {
                await LockProductBalancesAsync(product.ProductId, ct2);
                var hasMovements = await HasMovementsAsync(product.ProductId, ct2);
                if (ProductRules.ImmutableChange(hasMovements, trackingChanges, uomChanges, ownerChanges) is string field)
                    throw new ConflictException(ProductRules.Immutable(field));
            }

            // 3. Preferidos: clearPreferred quita ambos; almacén sin posición conserva la posición solo si es del nuevo
            //    almacén; posición sin almacén toma el almacén de la posición.
            int? prefWh = product.PreferredWarehouseId, prefBin = product.PreferredBinId;
            if (req.ClearPreferred == true) { prefWh = null; prefBin = null; }
            if (req.PreferredWarehousePublicId is not null || req.PreferredBinId is not null)
            {
                var keepBin = req.PreferredBinId is null && req.PreferredWarehousePublicId is not null ? prefBin : req.PreferredBinId;
                var resolved = await ResolvePreferredAsync(req.PreferredWarehousePublicId, req.PreferredBinId, ct2);
                prefWh = resolved.WarehouseId;
                prefBin = resolved.BinId;
                if (req.PreferredBinId is null && keepBin is int kb && await BinBelongsToAsync(kb, prefWh, ct2)) prefBin = kb;
            }
            var binIsPicking = prefBin is int pb && await IsPickingBinAsync(pb, ct2);

            // 3b. Lote 34: excepción de rotación (null = sin cambio; vacío = quitarla).
            string? rotationTarget = product.RotationMethod;
            if (req.RotationMethod is not null)
                rotationTarget = string.IsNullOrWhiteSpace(req.RotationMethod) ? null
                    : RotationRules.Parse(req.RotationMethod) ?? throw new ValidationException("rotationMethod", RotationRules.InvalidMethod);
            if (req.RotationMethod is not null && rotationTarget is not null)
            {
                // 2026-10-20: debe aplicar al tipo FINAL del producto (el que pide este cambio o el que ya tiene)
                var finalTracking = (await lookups.GetAsync(trackingId is int newTracking ? newTracking : product.TrackingTypeLookupId, ct2))?.InternalCode;
                var lotTracked = string.Equals(finalTracking, TrackingTypes.Lot, StringComparison.OrdinalIgnoreCase);
                if (!RotationRules.AppliesTo(rotationTarget, lotTracked))
                    throw new ValidationException("rotationMethod", lotTracked ? RotationRules.InvalidProductMethodForLot : RotationRules.InvalidProductMethodForNoLot);
            }

            // 4. Mínimos sobre el estado final (lo actual combinado con lo pedido; 0 = sin mínimo).
            var minQty = req.MinQty.HasValue ? ZeroAsNull(req.MinQty) : product.MinQty;
            var minPick = req.MinPickQty.HasValue ? ZeroAsNull(req.MinPickQty) : product.MinPickQty;
            var maxPick = req.MaxPickQty.HasValue ? ZeroAsNull(req.MaxPickQty) : product.MaxPickQty;
            var minErrors = ProductRules.ValidateMinimums(minQty, minPick, maxPick, binIsPicking);
            if (minErrors.Count > 0) throw new ValidationException(minErrors.ToDictionary(e => e.Field, e => new[] { e.Message }));

            // 5. Unicidad: SKU por dueño (si cambia el dueño) y código de barras entre activos.
            if (ownerChanges && await db.Set<Product>().AnyAsync(p => p.ProductId != product.ProductId && p.ClientId == ownerTarget && p.Sku == product.Sku, ct2))
                throw new ConflictException(ProductRules.SkuTaken);
            var barcodeTarget = req.ClearBarcode == true ? null : req.Barcode is not null ? barcode : product.Barcode;
            if (barcodeTarget is not null && barcodeTarget != product.Barcode && product.IsActive
                && await db.Set<Product>().AnyAsync(p => p.ProductId != product.ProductId && p.IsActive && p.Barcode == barcodeTarget, ct2))
                throw new ConflictException(ProductRules.BarcodeTaken);

            // 4b. Empaques (2026-10-09; los tres desde 2026-12-30), sobre el estado final: Clear… quita el suyo; unidad y/o cantidad nuevas se combinan con lo actual. No son
            //     inmutables: el inventario siempre está en unidad base, así que cambiarlos no mueve nada.
            var packs = ProductRules.FinalPacks(ProductPacks.Of(product), receivingChange, storageChange, dispatchChange, separatePacks);
            var packErrors = new Dictionary<string, string[]>();
            AddPackErrors(packErrors, packs, uomId ?? product.BaseUomLookupId, separatePacks);
            if (packErrors.Count > 0) throw new ValidationException(packErrors);
            // 2026-12-15 (requerimiento 6): «Se vende solo por paquete» sobre el estado final. 2026-12-30: con su propia cantidad: cambiar o quitar un empaque no la toca; un
            // cliente del API anterior que la enciende sin salePackQty usa la que ya tenía o, si no, las unidades del empaque de recibo
            var (salePackQty, saleRuleError) = SalesPackRules.FinalRule(product.SellByPack ? product.SalePackQty : null, req.SellByPack, req.SalePackQty, packs.Receiving.Qty);
            if (saleRuleError is { } saleError) throw new ValidationException(saleError.Field, saleError.Message);

            // 6. Escritura.
            if (name is not null) product.Name = name;
            packs.WriteTo(product);
            (product.SellByPack, product.SalePackQty) = (salePackQty is not null, salePackQty);
            if (trackingId is int tid) product.TrackingTypeLookupId = tid;
            if (uomId is int uid) product.BaseUomLookupId = uid;
            product.ClientId = ownerTarget;
            if (req.ClearCategory == true) product.ProductCategoryId = null;
            else if (newCategoryId is int nc) product.ProductCategoryId = nc;
            // Lote 230: peso (en kg, con la unidad en que se escribió) y dimensiones; con las tres medidas el volumen se calcula
            await ApplyDimensionsAsync(product, req.Length, req.Width, req.Height, dimensionUnit, req.VolumeM3, req.Weight, weightUnit, req.WeightKg, ct2);
            product.Barcode = barcodeTarget;
            if (req.PurchaseCost.HasValue) product.PurchaseCost = req.PurchaseCost;
            if (req.SalePrice.HasValue) product.SalePrice = req.SalePrice;
            if (req.Brand is not null) product.Brand = brand;
            if (req.Model is not null) product.Model = model;
            product.PreferredWarehouseId = prefWh;
            product.PreferredBinId = prefBin;
            product.MinQty = minQty;
            product.MinPickQty = minPick;
            product.MaxPickQty = maxPick;
            product.RotationMethod = rotationTarget;
            await SaveProductAsync(ct2);
        }, ct);

        await RecordOutputAsync(publicId, ct);
        return await GetAsync(publicId, InventoryScope.Any, ct);
    }

    // ================================================================ baja y reactivación

    /// <summary>
    /// Desactivar (IsActive = 0), en el orden obligatorio del lote: 1) encabezado Product bloqueado; 2) rango de saldos del
    /// producto HOLDLOCK (ningún movimiento entra mientras se decide); 3) Σ|en mano| &gt; 0 → 409 DeactivateWithStock;
    /// 4) recibos OPEN, tareas abiertas, recolecciones que aún se pueden eliminar (COLLECTED, o PACKED con la orden activa en
    /// etapa inicial) o conteos OPEN/COUNTED con el producto → 409 DeactivateOpenDocs (maestro L326 y L780: su reversa o su
    /// reconciliación son entradas, que el ledger rechaza con el producto inactivo); 5) IsActive = 0. Ya inactivo: sin cambio.
    /// </summary>
    public async Task<ProductDetailDto> DeactivateAsync(Guid publicId, CancellationToken ct)
    {
        var current = await ResolveProductAsync(publicId, InventoryScope.Any, ct);

        await db.RunInTransactionAsync(async ct2 =>
        {
            var product = await LockProductAsync(current.ProductId, ct2);
            if (!product.IsActive) return;

            var balances = await LockProductBalancesAsync(product.ProductId, ct2);
            var onHand = balances.Sum(b => Math.Abs(b.QtyOnHand));
            if (onHand > 0) throw new ConflictException(ProductRules.DeactivateWithStock(product.Sku, onHand));

            // Recibos abiertos, tareas abiertas, recolecciones que aún se pueden eliminar (su reversa es una ENTRADA, que el
            // ledger rechaza con el producto inactivo) y conteos abiertos: criterio común con la conversión a serie (Lote 26).
            if (await ProductOpenDocuments.AnyAsync(db, product.ProductId, ct2)) throw new ConflictException(ProductRules.DeactivateOpenDocs(product.Sku));

            product.IsActive = false;
            await SaveProductAsync(ct2);
        }, ct);

        await RecordOutputAsync(publicId, ct);
        return await GetAsync(publicId, InventoryScope.Any, ct);
    }

    /// <summary>Reactivar (IsActive = 1). 409 BarcodeTaken si otro producto activo tomó su código de barras. Ya activo: sin cambio.</summary>
    public async Task<ProductDetailDto> ReactivateAsync(Guid publicId, CancellationToken ct)
    {
        var current = await ResolveProductAsync(publicId, InventoryScope.Any, ct);
        await db.RunInTransactionAsync(async ct2 =>
        {
            var product = await LockProductAsync(current.ProductId, ct2);
            if (product.IsActive) return;
            if (product.Barcode is not null
                && await db.Set<Product>().AnyAsync(p => p.ProductId != product.ProductId && p.IsActive && p.Barcode == product.Barcode, ct2))
                throw new ConflictException(ProductRules.BarcodeTaken);
            product.IsActive = true;
            await SaveProductAsync(ct2);
        }, ct);
        await RecordOutputAsync(publicId, ct);
        return await GetAsync(publicId, InventoryScope.Any, ct);
    }

    // ================================================================ proyección a DTOs

    private async Task<ProductDetailDto> ToDetailAsync(Product p, CancellationToken ct)
    {
        var item = (await ToItemsAsync(new[] { p }, null, ct))[0];

        Guid? whPublicId = null;
        string? whCode = null;
        if (p.PreferredWarehouseId is int whId)
        {
            var wh = await db.Set<Warehouse>().AsNoTracking().Where(w => w.WarehouseId == whId)
                .Select(w => new { w.PublicId, w.Code }).FirstOrDefaultAsync(ct);
            whPublicId = wh?.PublicId;
            whCode = wh?.Code;
        }
        string? binCode = null;
        if (p.PreferredBinId is int binId) binCode = (await BinCodesAsync(new[] { binId }, ct)).GetValueOrDefault(binId);

        var hasMovements = await HasMovementsAsync(p.ProductId, ct);
        // Lote 230: medidas como se escribieron y la ruta de la categoría (con su padre)
        string? categoryPath = null;
        int? parentId = null;
        string? parentName = null;
        if (p.ProductCategoryId is int categoryId)
        {
            var cats = await db.Set<ProductCategory>().AsNoTracking().Select(c => new { c.ProductCategoryId, c.ParentId, c.Name }).ToListAsync(ct);
            var parents = cats.ToDictionary(c => c.ProductCategoryId, c => c.ParentId);
            var names = cats.ToDictionary(c => c.ProductCategoryId, c => c.Name);
            categoryPath = ProductRules.CategoryPath(categoryId, parents, names);
            parentId = parents.GetValueOrDefault(categoryId);
            parentName = parentId is int pid ? names.GetValueOrDefault(pid) : null;
        }
        return new ProductDetailDto(item, p.WeightKg, p.VolumeM3, whPublicId, whCode, p.PreferredBinId, binCode,
            p.MinPickQty, p.MaxPickQty, hasMovements, Convert.ToBase64String(p.RowVersion ?? Array.Empty<byte>()), p.RotationMethod,
            MeasuresOf(p), categoryPath, parentId, parentName,
            KitPieces: item.IsAssembledKit ? await AssembledKitService.PiecesForDetailAsync(db, lookups, p.ProductId, ct) : null,
            // Lote 237: la categoría de impuesto, para el campo «Impuesto» del editor (sin categoría = gravable)
            TaxCategory: p.TaxCategoryLookupId is int taxCat ? (await lookups.GetAsync(taxCat, ct))?.InternalCode ?? Teikem.Domain.Tax.TaxCategories.Taxable : Teikem.Domain.Tax.TaxCategories.Taxable);
    }

    // ================================================================ Lote 230: dimensiones y peso con unidad

    /// <summary>Las unidades que se sugieren por la región de la compañía (PR y US: IN / FT / LB; el resto: CM / M / KG).</summary>
    public async Task<ProductUnitsSuggestionDto> UnitsSuggestionAsync(CancellationToken ct)
    {
        var s = await UnitsSuggestionOfTenantAsync(ct);
        return new ProductUnitsSuggestionDto(s.RegionCode, s.System, s.DimensionUnit, s.LargeDimensionUnit, s.WeightUnit, DimensionUnits.All, WeightUnits.All);
    }

    private async Task<UnitsSuggestion> UnitsSuggestionOfTenantAsync(CancellationToken ct)
    {
        var tenantId = tenant.TenantId;
        var region = await db.Set<Teikem.Domain.Tenancy.Tenant>().AsNoTracking().Where(x => x.TenantId == tenantId).Select(x => x.RegionCode).FirstOrDefaultAsync(ct);
        return ProductDimensionRules.Suggest(region);
    }

    /// <summary>Valida las medidas y las unidades pedidas (400 por campo) y devuelve las unidades normalizadas (null = no vinieron).</summary>
    private static (string? DimensionUnit, string? WeightUnit) ValidateDimensions(Dictionary<string, string[]> errors, decimal? length, decimal? width, decimal? height,
        string? dimensionUnit, decimal? weight, string? weightUnit)
    {
        foreach (var (field, message) in ProductDimensionRules.ValidateDimensions(length, width, height)) errors[field] = new[] { message };
        var (dim, dimError) = ProductDimensionRules.NormalizeDimensionUnit(dimensionUnit);
        if (dimError is not null) errors["dimensionUnit"] = new[] { dimError };
        var (wu, wuError) = ProductDimensionRules.NormalizeWeightUnit(weightUnit);
        if (wuError is not null) errors["weightUnit"] = new[] { wuError };
        else if (ProductDimensionRules.ValidateWeight(weight, wu ?? WeightUnits.Kilogram) is string weightError) errors["weight"] = new[] { weightError };
        return (dim, wu);
    }

    /// <summary>
    /// Aplica peso y dimensiones sobre el producto (ProductDimensionRules.Apply / ApplyWeight). La unidad que falte se toma de la que ya tenía el producto o, si no,
    /// de la sugerida por la región (solo se consulta si hace falta).
    /// </summary>
    private async Task ApplyDimensionsAsync(Product product, decimal? length, decimal? width, decimal? height, string? dimensionUnit, decimal? volumeM3,
        decimal? weight, string? weightUnit, decimal? weightKg, CancellationToken ct)
    {
        var needsDimensionDefault = dimensionUnit is null && product.DimensionUnit is null && (length is > 0m || width is > 0m || height is > 0m);
        var needsWeightDefault = weight is not null && weightUnit is null && product.WeightUnit is null;
        var suggestion = needsDimensionDefault || needsWeightDefault ? await UnitsSuggestionOfTenantAsync(ct) : null;
        var (state, error) = ProductDimensionRules.Apply(new DimensionState(product.Length, product.Width, product.Height, product.DimensionUnit, product.VolumeM3),
            length, width, height, dimensionUnit, volumeM3, suggestion?.DimensionUnit ?? DimensionUnits.Centimeter);
        if (error is not null) throw new ValidationException("volumeM3", error);
        (product.Length, product.Width, product.Height, product.DimensionUnit, product.VolumeM3) = (state.Length, state.Width, state.Height, state.DimensionUnit, state.VolumeM3);
        var w = ProductDimensionRules.ApplyWeight(new WeightState(product.WeightKg, product.WeightUnit), weight, weightUnit, weightKg, suggestion?.WeightUnit ?? WeightUnits.Kilogram);
        (product.WeightKg, product.WeightUnit) = (w.WeightKg, w.WeightUnit);
    }

    /// <summary>Las medidas del producto como se escribieron (para el detalle).</summary>
    private static ProductMeasuresDto MeasuresOf(Product p)
    {
        var volume = ProductDimensionRules.DisplayVolume(new DimensionState(p.Length, p.Width, p.Height, p.DimensionUnit, p.VolumeM3));
        return new ProductMeasuresDto(p.Length, p.Width, p.Height, p.DimensionUnit, volume.Volume, volume.VolumeUnit, volume.Calculated,
            p.WeightKg is decimal kg ? ProductDimensionRules.FromKg(kg, p.WeightUnit ?? WeightUnits.Kilogram) : null, p.WeightUnit);
    }

    /// <summary>Posiciones que cumplen el filtro Posición (texto contenido en el código y/o ids elegidos); null = sin filtro de posición.</summary>
    private IQueryable<WarehouseBin>? MatchingBins(ProductListQuery q)
    {
        var text = string.IsNullOrWhiteSpace(q.BinSearch) ? null : q.BinSearch.Trim().ToLowerInvariant();
        var ids = q.BinIds is { Length: > 0 } ? q.BinIds : null;
        if (text is null && ids is null) return null;
        var bins = db.Set<WarehouseBin>().AsNoTracking().AsQueryable();
        if (text is not null) bins = bins.Where(b => b.Code.ToLower().Contains(text));
        if (ids is not null) bins = bins.Where(b => ids.Contains(b.WarehouseBinId));
        return bins;
    }

    /// <summary>Filas de la lista con totales agrupados en UNA consulta (sin N+1); en esos almacenes si warehouseIds.</summary>
    /// <param name="binFilter">Con filtro de posición, las cantidades son SOLO las de esas posiciones.</param>
    private async Task<IReadOnlyList<ProductListItemDto>> ToItemsAsync(IReadOnlyList<Product> products, IReadOnlyList<int>? warehouseIds, CancellationToken ct, IQueryable<WarehouseBin>? binFilter = null)
    {
        if (products.Count == 0) return Array.Empty<ProductListItemDto>();
        var ids = products.Select(p => p.ProductId).ToList();

        var stockForTotals = StockIn(warehouseIds);
        if (binFilter is not null)
        {
            var matchingBins = binFilter;
            stockForTotals = stockForTotals.Where(b => b.WarehouseBinId != null && matchingBins.Any(x => x.WarehouseBinId == b.WarehouseBinId));
        }
        var totals = (await stockForTotals
                .Where(b => ids.Contains(b.ProductId))
                .GroupBy(b => b.ProductId)
                .Select(g => new { ProductId = g.Key, OnHand = g.Sum(b => b.QtyOnHand), Reserved = g.Sum(b => b.QtyReserved) })
                .ToListAsync(ct))
            .ToDictionary(x => x.ProductId, x => new Totals(x.OnHand, x.Reserved));

        var ownerIds = products.Where(p => p.ClientId.HasValue).Select(p => p.ClientId!.Value).Distinct().ToList();
        var owners = ownerIds.Count == 0
            ? new Dictionary<int, OwnerInfo>()
            : (await db.Set<Client>().AsNoTracking().Where(c => ownerIds.Contains(c.ClientId))
                .Select(c => new { c.ClientId, c.PublicId, c.Name }).ToListAsync(ct))
                .ToDictionary(c => c.ClientId, c => new OwnerInfo(c.PublicId, c.Name));

        var categoryIds = products.Where(p => p.ProductCategoryId.HasValue).Select(p => p.ProductCategoryId!.Value).Distinct().ToList();
        var categoryNames = categoryIds.Count == 0
            ? new Dictionary<int, string>()
            : await db.Set<ProductCategory>().AsNoTracking().Where(c => categoryIds.Contains(c.ProductCategoryId))
                .ToDictionaryAsync(c => c.ProductCategoryId, c => c.Name, ct);

        var kitTypeId = products.Any(x => x.ProductTypeLookupId != null) ? await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.Kit, ct) : null;   // Lote 68
        var assembledTypeId = products.Any(x => x.ProductTypeLookupId != null) ? await lookups.TryGetIdAsync(KitCodes.ProductTypeDomain, ProductTypes.AssembledKit, ct) : null;   // Lote 232
        // Lote 240: la miniatura de la lista (con las fotos apagadas FilePublicIdsAsync no devuelve ninguna)
        var effectiveImages = await PriceListQueries.ProductImagesAsync(db, products, kitTypeId, ct);
        var imagePublic = await PriceListQueries.FilePublicIdsAsync(db, effectiveImages.Values, ct);
        var items = new List<ProductListItemDto>(products.Count);
        foreach (var p in products)
        {
            var t = totals.GetValueOrDefault(p.ProductId) ?? new Totals(0m, 0m);
            var available = ProductRules.Available(t.OnHand, t.Reserved);
            var owner = p.ClientId is int oid ? owners.GetValueOrDefault(oid) : null;
            items.Add(new ProductListItemDto(p.ProductId, p.PublicId, p.Sku, p.Name,
                p.ProductCategoryId, p.ProductCategoryId is int cid ? categoryNames.GetValueOrDefault(cid) : null,
                owner?.PublicId, ProductRules.OwnerLabel(owner?.Name), p.ClientId is null,
                await CodeAsync(p.BaseUomLookupId, ct), await CodeAsync(p.TrackingTypeLookupId, ct),
                p.Barcode, p.PurchaseCost, p.SalePrice,
                t.OnHand, t.Reserved, available, p.MinQty, ProductRules.IsBelowMin(p.MinQty, available, p.IsActive), p.IsActive,
                p.Brand, p.Model, p.PackUomLookupId is int pu ? await CodeAsync(pu, ct) : null, p.PackUomLookupId is int pn ? await LabelAsync(pn, ct) : null, p.PackQty,
                kitTypeId is not null && p.ProductTypeLookupId == kitTypeId,
                IsAssembledKit: assembledTypeId is not null && p.ProductTypeLookupId == assembledTypeId,
                ImagePublicId: effectiveImages.GetValueOrDefault(p.ProductId) is int imgId && imagePublic.TryGetValue(imgId, out var imgGuid) ? imgGuid : null,
                SellByPack: p.SellByPack,
                StoragePackUomCode: p.StoragePackUomLookupId is int su ? await CodeAsync(su, ct) : null, StoragePackUomName: p.StoragePackUomLookupId is int sn ? await LabelAsync(sn, ct) : null,
                StoragePackQty: p.StoragePackQty,
                DispatchPackUomCode: p.DispatchPackUomLookupId is int du ? await CodeAsync(du, ct) : null, DispatchPackUomName: p.DispatchPackUomLookupId is int dn ? await LabelAsync(dn, ct) : null,
                DispatchPackQty: p.DispatchPackQty, SalePackQty: p.SellByPack ? p.SalePackQty : null));
        }
        return items;
    }

    // ================================================================ resolución (bajo el filtro de tenant)

    /// <summary>Productos del tenant, acotados al dueño del scope si lo trae (D44).</summary>
    private IQueryable<Product> Scoped(InventoryScope scope)
    {
        var q = db.Set<Product>().AsQueryable();
        if (scope.OwnerClientId is int ownerId) q = q.Where(p => p.ClientId == ownerId);
        return q;
    }

    /// <summary>Producto por PublicId dentro del scope (lectura) o 404 'Producto no encontrado.' (otro tenant u otro dueño: igual).</summary>
    private async Task<Product> ResolveProductAsync(Guid publicId, InventoryScope scope, CancellationToken ct)
        => await Scoped(scope).AsNoTracking().FirstOrDefaultAsync(p => p.PublicId == publicId, ct)
           ?? throw new NotFoundException("Producto");

    private async Task<Warehouse> ResolveWarehouseAsync(Guid publicId, CancellationToken ct)
        => await db.Set<Warehouse>().AsNoTracking().FirstOrDefaultAsync(w => w.PublicId == publicId, ct)
           ?? throw new NotFoundException("Almacén");

    /// <summary>
    /// Lote 12 — almacenes del filtro de la lista: el singular (compatibilidad) y la lista combinados, sin repetir. Null = sin
    /// filtro. Cualquiera que no sea del tenant → 404 'Almacén no encontrado.' (igual que el singular).
    /// </summary>
    private async Task<List<int>?> ResolveWarehouseIdsAsync(Guid? single, Guid[]? many, CancellationToken ct)
    {
        var pubs = (many ?? Array.Empty<Guid>()).Concat(single is Guid g ? new[] { g } : Array.Empty<Guid>()).Distinct().ToList();
        if (pubs.Count == 0) return null;
        var ids = await db.Set<Warehouse>().AsNoTracking().Where(w => pubs.Contains(w.PublicId)).Select(w => w.WarehouseId).ToListAsync(ct);
        if (ids.Count != pubs.Count) throw new NotFoundException("Almacén");
        return ids;
    }

    /// <summary>Saldos del tenant, acotados a los almacenes indicados (null = todos).</summary>
    private IQueryable<StockBalance> StockIn(IReadOnlyList<int>? warehouseIds)
    {
        var stock = db.Set<StockBalance>().AsNoTracking();
        if (warehouseIds is null) return stock;
        var ids = warehouseIds.ToList();
        return stock.Where(b => ids.Contains(b.WarehouseId));
    }

    /// <summary>Categoría activa del tenant o 404 'Categoría no encontrada.' / 400 'La categoría está inactiva.'</summary>
    private async Task<ProductCategory> ResolveActiveCategoryAsync(int categoryId, CancellationToken ct)
    {
        var c = await db.Set<ProductCategory>().AsNoTracking().FirstOrDefaultAsync(x => x.ProductCategoryId == categoryId, ct)
                ?? throw new NotFoundException("Categoría", feminine: true);
        if (!c.IsActive) throw new ValidationException("categoryId", ProductRules.CategoryInactive);
        return c;
    }

    /// <summary>
    /// Almacén y posición preferidos. La posición (hija sin TenantId) se resuelve SIEMPRE uniendo con su almacén filtrado:
    /// de otro tenant → 404 'Posición no encontrada.'. Con almacén indicado, una posición de otro almacén → 400
    /// PreferredBinMismatch; sin almacén, se toma el de la posición. Almacén o posición inactivos → 400.
    /// </summary>
    private async Task<PreferredLocation> ResolvePreferredAsync(Guid? warehousePublicId, int? binId, CancellationToken ct)
    {
        int? warehouseId = null;
        if (warehousePublicId is Guid whPublicId)
        {
            var wh = await ResolveWarehouseAsync(whPublicId, ct);
            if (!wh.IsActive) throw new ValidationException("preferredWarehousePublicId", ProductRules.PreferredWarehouseInactive);
            warehouseId = wh.WarehouseId;
        }
        if (binId is not int bid) return new PreferredLocation(warehouseId, null, false);

        var bin = await (from b in db.Set<WarehouseBin>().AsNoTracking()
                         join w in db.Set<Warehouse>().AsNoTracking() on b.WarehouseId equals w.WarehouseId
                         join z in db.Set<WarehouseZone>().AsNoTracking() on b.WarehouseZoneId equals z.WarehouseZoneId
                         where b.WarehouseBinId == bid
                         select new { b.WarehouseBinId, b.WarehouseId, b.IsActive, WarehouseActive = w.IsActive, z.ZoneTypeLookupId })
                     .FirstOrDefaultAsync(ct)
                  ?? throw new NotFoundException("Posición", feminine: true);
        if (warehouseId is int expected && bin.WarehouseId != expected)
            throw new ValidationException("preferredBinId", ProductRules.PreferredBinMismatch);
        if (!bin.WarehouseActive) throw new ValidationException("preferredWarehousePublicId", ProductRules.PreferredWarehouseInactive);
        if (!bin.IsActive) throw new ValidationException("preferredBinId", ProductRules.PreferredBinInactive);
        return new PreferredLocation(bin.WarehouseId, bin.WarehouseBinId, await IsPickingZoneTypeAsync(bin.ZoneTypeLookupId, ct));
    }

    private async Task<bool> BinBelongsToAsync(int binId, int? warehouseId, CancellationToken ct)
        => warehouseId is int wid
           && await (from b in db.Set<WarehouseBin>().AsNoTracking()
                     join w in db.Set<Warehouse>().AsNoTracking() on b.WarehouseId equals w.WarehouseId
                     where b.WarehouseBinId == binId && b.WarehouseId == wid
                     select b.WarehouseBinId).AnyAsync(ct);

    private async Task<bool> IsPickingBinAsync(int binId, CancellationToken ct)
    {
        var zoneType = await (from b in db.Set<WarehouseBin>().AsNoTracking()
                              join w in db.Set<Warehouse>().AsNoTracking() on b.WarehouseId equals w.WarehouseId
                              join z in db.Set<WarehouseZone>().AsNoTracking() on b.WarehouseZoneId equals z.WarehouseZoneId
                              where b.WarehouseBinId == binId
                              select z.ZoneTypeLookupId).FirstOrDefaultAsync(ct);
        return await IsPickingZoneTypeAsync(zoneType, ct);
    }

    private async Task<bool> IsPickingZoneTypeAsync(int? zoneTypeLookupId, CancellationToken ct)
        => zoneTypeLookupId is int id && (await lookups.GetAsync(id, ct))?.InternalCode == ZoneTypes.Picking;

    /// <summary>Códigos de posición por id (posición unida a su almacén filtrado).</summary>
    private async Task<Dictionary<int, string>> BinCodesAsync(IEnumerable<int> binIds, CancellationToken ct)
    {
        var ids = binIds.Distinct().ToList();
        if (ids.Count == 0) return new Dictionary<int, string>();
        return await (from b in db.Set<WarehouseBin>().AsNoTracking()
                      join w in db.Set<Warehouse>().AsNoTracking() on b.WarehouseId equals w.WarehouseId
                      where ids.Contains(b.WarehouseBinId)
                      select new { b.WarehouseBinId, b.Code }).ToDictionaryAsync(x => x.WarehouseBinId, x => x.Code, ct);
    }

    /// <summary>¿El producto tiene al menos un movimiento en el ledger? (Base de los inmutables, D25.)</summary>
    private Task<bool> HasMovementsAsync(int productId, CancellationToken ct)
        => db.Set<InventoryTransaction>().AsNoTracking().AnyAsync(t => t.ProductId == productId, ct);

    private async Task<Dictionary<int, int?>> CategoryParentsAsync(CancellationToken ct)
        => await db.Set<ProductCategory>().AsNoTracking()
            .Select(c => new { c.ProductCategoryId, c.ParentId })
            .ToDictionaryAsync(c => c.ProductCategoryId, c => c.ParentId, ct);

    private sealed record StatusInfo(string Code, string Label);

    /// <summary>Estatus de SerialStatus con la etiqueta personalizada del tenant si existe.</summary>
    private async Task<Dictionary<int, StatusInfo>> SerialStatusMapAsync(CancellationToken ct)
    {
        var codes = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == StatusDomains.SerialStatus).ToListAsync(ct);
        var ids = codes.Select(c => c.StatusCodeId).ToList();
        var overrides = tenant.TenantId is null
            ? new Dictionary<int, StatusCodeOverride>()
            : await db.StatusCodeOverrides.AsNoTracking().Where(o => ids.Contains(o.StatusCodeId)).ToDictionaryAsync(o => o.StatusCodeId, ct);
        return codes.ToDictionary(c => c.StatusCodeId, c => new StatusInfo(c.InternalCode,
            MultilingualText.Resolve(MultilingualText.Merge(c.LabelJson, overrides.GetValueOrDefault(c.StatusCodeId)?.CustomLabelJson), tenant.Lang)));
    }

    /// <summary>Nombre del catálogo en el idioma de la compañía (Caja, Barril…).</summary>
    private async Task<string> LabelAsync(int lookupCodeId, CancellationToken ct)
        => (await lookups.GetAsync(lookupCodeId, ct)) is { } l ? MultilingualText.Resolve(l.LabelJson, tenant.Lang) : string.Empty;

    private async Task<string> CodeAsync(int lookupCodeId, CancellationToken ct)
        => (await lookups.GetAsync(lookupCodeId, ct))?.InternalCode ?? lookupCodeId.ToString(System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>En los mínimos, 0 = sin mínimo (el contrato no trae banderas para quitarlos).</summary>
    private static decimal? ZeroAsNull(decimal? value) => value is 0m ? null : value;

    /// <summary>
    /// SaveChanges con traducción a 409: concurrencia (RowVersion) → ConcurrencyMessage; UX_Product_Barcode → BarcodeTaken;
    /// cualquier otro índice único (UQ_Product_Sku) → SkuTaken.
    /// </summary>
    private async Task SaveProductAsync(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new ConflictException(DbExtensions.ConcurrencyMessage);
        }
        catch (DbUpdateException ex) when (DbExtensions.IsUniqueViolation(ex))
        {
            var barcode = false;
            for (Exception? e = ex; e is not null; e = e.InnerException)
                if (e.Message.Contains("UX_Product_Barcode", StringComparison.OrdinalIgnoreCase)) barcode = true;
            throw new ConflictException(barcode ? ProductRules.BarcodeTaken : ProductRules.SkuTaken);
        }
    }

    // ================================================================ adaptadores a las costuras de P0 (InventoryQueries)
    // Toda dependencia de las firmas de InventoryQueries vive aquí (mismo patrón que WarehouseService de P1).

    /// <summary>Encabezado Product bloqueado (UPDLOCK) y tracked; paso 1 del orden de bloqueo del lote.</summary>
    private Task<Product> LockProductAsync(int productId, CancellationToken ct)
        => db.LockProductAsync(productId, ct);

    /// <summary>Rango de saldos del producto con HOLDLOCK (paso 3 del orden de bloqueo): bloquea también las filas por nacer.</summary>
    private async Task<IReadOnlyList<StockBalance>> LockProductBalancesAsync(int productId, CancellationToken ct)
        => await db.LockBalancesByProductAsync(productId, ct);
}
