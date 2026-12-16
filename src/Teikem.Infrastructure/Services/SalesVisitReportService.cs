using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Documents;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Notifications;
using Teikem.Infrastructure.Persistence;
using R = Teikem.Domain.Sales.SalesVisitReportRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-15 (requerimientos 1, 12 y 14 del plan de ventas y rutas) — el INFORME DIARIO DE VISITAS.
/// <para>
/// VENDEDOR (api/v1/sales-field/visit-report, sales.fieldtrack; solo lo suyo: una visita o un día ajenos dan 404): el catálogo de lo que se toca, el formulario de
/// una visita con sus valores iniciales (la última visita a ese cliente), guardarlo como borrador (PUT idempotente: reemplaza todo), borrar el registro de una
/// visita (IsActive 0, nunca DELETE), el encabezado del día, el informe del día y SOMETERLO (400 con las visitas pendientes; avisa al supervisor). Sometido = solo
/// lectura para el vendedor (409), también para corregir las horas de sus visitas (SalesFieldService.EditVisitAsync).
/// </para>
/// <para>
/// SUPERVISOR (api/v1/sales-analysis/visit-reports, sales.visitreport.review): la lista por fecha, vendedor y estado con las pendientes, el detalle (el mismo
/// informe), el PDF y REABRIR un sometido con motivo (vuelve a borrador; avisa al vendedor). La configuración de los catálogos (categorías del inventario y marcas de
/// la competencia) va con sales.analysis.manage.
/// </para>
/// Lo que el sistema sabe se llena solo: las visitas, horas, duración y pedidos ligados salen de <see cref="SalesFieldReportService.DayVisitsAsync"/> (la misma regla
/// que la Ruta del vendedor), con la frecuencia de compra de cada cliente; el pueblo, de la ciudad de la dirección del cliente; los pedidos del día, de las órdenes de
/// venta solicitadas por el vendedor ese día o ligadas a sus visitas (sin borradores ni canceladas). Estatus con <see cref="StatusService"/> (DRAFT → SUBMITTED; reabrir
/// = un paso atrás con motivo). Todo filtrado por la compañía de la sesión.
/// </summary>
public sealed class SalesVisitReportService(TeikemDbContext db, ITenantContext tenant, ITenantClock clock, ILookupCache lookups, StatusService status,
    SalesFieldReportService fieldReport, NotificationEventCatalog? catalog = null, INotificationPublisher? notifications = null, IMessageLocalizer? localizer = null)
{
    public const string VisitWhat = "Visita";
    public const string ReportWhat = "Informe de visitas";
    public const string CategoryWhat = "Categoría del inventario";
    public const string BrandWhat = "Marca de la competencia";
    public const string ClientWhat = "Cliente";

    private TenantContext T => (TenantContext)tenant;
    private int TenantId => T.RequireTenantId();
    private int UserId => T.RequireUserId();
    private string Lang => string.Equals(tenant.Lang, "en", StringComparison.OrdinalIgnoreCase) ? "en" : "es";

    private IQueryable<SalesFieldVisit> Visits => db.Set<SalesFieldVisit>();
    private IQueryable<SalesFieldSession> Sessions => db.Set<SalesFieldSession>();

    // ================================================================ catálogos

    private sealed record Catalog(string Domain, Dictionary<string, (int Id, string Label)> ByCode, Dictionary<int, string> CodeById)
    {
        public string Label(string? code) => code is not null && ByCode.TryGetValue(code, out var v) ? v.Label : code ?? string.Empty;
        public string? CodeOf(int? id) => id is int i && CodeById.TryGetValue(i, out var c) ? c : null;
        public int IdOf(string code) => ByCode.TryGetValue(code, out var v) ? v.Id : throw new InvalidOperationException($"Falta el código {Domain}/{code} (sección «Informe diario de visitas» de logistica-db-update.sql).");
    }

    private async Task<Catalog> CatalogOfAsync(string domain, string[] order, CancellationToken ct)
    {
        var rows = await lookups.GetDomainAsync(domain, ct);
        var byCode = rows.Where(r => r.IsActive && order.Contains(r.InternalCode))
            .ToDictionary(r => r.InternalCode, r => (r.LookupCodeId, MultilingualText.Resolve(r.LabelJson, Lang)), StringComparer.Ordinal);
        return new Catalog(domain, byCode, rows.ToDictionary(r => r.LookupCodeId, r => r.InternalCode));
    }

    private sealed record Catalogs(Catalog Actions, Catalog Roles, Catalog Reasons, Catalog Places);

    private async Task<Catalogs> CatalogsAsync(CancellationToken ct) => new(
        await CatalogOfAsync(SalesVisitActions.Domain, SalesVisitActions.All, ct),
        await CatalogOfAsync(SalesVisitContactRoles.Domain, SalesVisitContactRoles.All, ct),
        await CatalogOfAsync(SalesVisitNoOrderReasons.Domain, SalesVisitNoOrderReasons.All, ct),
        await CatalogOfAsync(SalesVisitCompetitorPlaces.Domain, SalesVisitCompetitorPlaces.All, ct));

    private static IReadOnlyList<SalesVisitCodeLabelDto> Options(Catalog c, string[] order)
        => order.Where(c.ByCode.ContainsKey).Select(code => new SalesVisitCodeLabelDto(code, c.ByCode[code].Label)).ToList();

    /// <summary>
    /// Lo que el formulario ofrece para tocar. Una compañía que todavía no tiene categorías del inventario ni marcas de la competencia (una nueva, después de la
    /// sección SQL) recibe las de omisión aquí la primera vez. <paramref name="includeInactive"/> = también las dadas de baja (la configuración).
    /// </summary>
    public async Task<SalesVisitReportCatalogDto> CatalogAsync(bool includeInactive, CancellationToken ct)
    {
        await EnsureCatalogDefaultsAsync(ct);
        var c = await CatalogsAsync(ct);
        var cats = await db.Set<VisitInventoryCategory>().AsNoTracking().Where(x => includeInactive || x.IsActive)
            .OrderBy(x => x.SortOrder).ThenBy(x => x.Code).ToListAsync(ct);
        var brands = await db.Set<CompetitorBrand>().AsNoTracking().Where(x => includeInactive || x.IsActive)
            .OrderBy(x => x.SortOrder).ThenBy(x => x.Name).ToListAsync(ct);
        return new SalesVisitReportCatalogDto(Options(c.Actions, SalesVisitActions.All), Options(c.Roles, SalesVisitContactRoles.All),
            Options(c.Reasons, SalesVisitNoOrderReasons.All), Options(c.Places, SalesVisitCompetitorPlaces.All),
            cats.Select(CategoryDto).ToList(), brands.Select(BrandDto).ToList());
    }

    private SalesVisitInventoryCategoryDto CategoryDto(VisitInventoryCategory x)
        => new(x.PublicId, x.Code, MultilingualText.Resolve(x.LabelJson, Lang), MultilingualText.Parse(x.LabelJson), x.SortOrder, x.IsActive);

    private static SalesCompetitorBrandDto BrandDto(CompetitorBrand x) => new(x.PublicId, x.Name, x.SortOrder, x.IsActive);

    /// <summary>Las categorías y marcas por omisión de una compañía que no tiene ninguna (ni dadas de baja). Fuera de una transacción; una carrera se suelta.</summary>
    private async Task EnsureCatalogDefaultsAsync(CancellationToken ct)
    {
        var tid = TenantId;
        var noCats = !await db.Set<VisitInventoryCategory>().AsNoTracking().AnyAsync(ct);
        var noBrands = !await db.Set<CompetitorBrand>().AsNoTracking().AnyAsync(ct);
        if (!noCats && !noBrands) return;
        var now = clock.UtcNow;
        if (noCats)
            foreach (var (code, es, en, sort) in R.DefaultInventoryCategories)
                db.Set<VisitInventoryCategory>().Add(new VisitInventoryCategory
                {
                    PublicId = Guid.NewGuid(), TenantId = tid, Code = code, SortOrder = sort, IsActive = true, CreatedAtUtc = now,
                    LabelJson = MultilingualText.Serialize(new Dictionary<string, string> { ["es"] = es, ["en"] = en }),
                });
        if (noBrands)
        {
            var sort = 0;
            foreach (var name in R.DefaultCompetitorBrands)
                db.Set<CompetitorBrand>().Add(new CompetitorBrand { PublicId = Guid.NewGuid(), TenantId = tid, Name = name, SortOrder = sort += 10, IsActive = true, CreatedAtUtc = now });
        }
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (DbExtensions.IsUniqueViolation(ex))
        {
            foreach (var e in db.ChangeTracker.Entries().Where(e => e.Entity is VisitInventoryCategory or CompetitorBrand).ToList()) e.State = EntityState.Detached;
        }
    }

    // ---------------------------------------------------------------- configuración (sales.analysis.manage)

    public async Task<SalesVisitInventoryCategoryDto> CreateCategoryAsync(VisitInventoryCategoryCreateRequest? req, CancellationToken ct)
    {
        var (code, codeError) = R.CategoryCode(req?.Code);
        if (codeError is not null) throw new ValidationException("code", codeError);
        var labels = Labels(req?.LabelEs, req?.LabelEn, null);
        var sort = Sort(req?.SortOrder) ?? 100;
        await EnsureCatalogDefaultsAsync(ct);
        if (await db.Set<VisitInventoryCategory>().AnyAsync(x => x.Code == code, ct)) throw new ConflictException(R.CategoryCodeTakenMessage);
        var row = new VisitInventoryCategory { PublicId = Guid.NewGuid(), TenantId = TenantId, Code = code!, LabelJson = labels, SortOrder = sort, IsActive = true, CreatedAtUtc = clock.UtcNow };
        db.Set<VisitInventoryCategory>().Add(row);
        await db.SaveGuardedAsync(R.CategoryCodeTakenMessage, ct);
        return CategoryDto(row);
    }

    public async Task<SalesVisitInventoryCategoryDto> UpdateCategoryAsync(Guid publicId, VisitInventoryCategoryUpdateRequest? req, CancellationToken ct)
    {
        var row = await db.Set<VisitInventoryCategory>().FirstOrDefaultAsync(x => x.PublicId == publicId, ct) ?? throw new NotFoundException(CategoryWhat, publicId, true);
        if (req?.Code is not null)
        {
            var (code, codeError) = R.CategoryCode(req.Code);
            if (codeError is not null) throw new ValidationException("code", codeError);
            if (code != row.Code && await db.Set<VisitInventoryCategory>().AnyAsync(x => x.Code == code && x.VisitInventoryCategoryId != row.VisitInventoryCategoryId, ct))
                throw new ConflictException(R.CategoryCodeTakenMessage);
            row.Code = code!;
        }
        if (req?.LabelEs is not null || req?.LabelEn is not null) row.LabelJson = Labels(req.LabelEs, req.LabelEn, row.LabelJson);
        if (Sort(req?.SortOrder) is int s) row.SortOrder = s;
        if (req?.IsActive is bool active) row.IsActive = active;
        await db.SaveGuardedAsync(R.CategoryCodeTakenMessage, ct);
        return CategoryDto(row);
    }

    public async Task<SalesCompetitorBrandDto> CreateBrandAsync(CompetitorBrandCreateRequest? req, CancellationToken ct)
    {
        var name = BrandName(req?.Name);
        var sort = Sort(req?.SortOrder) ?? 100;
        await EnsureCatalogDefaultsAsync(ct);
        if (await db.Set<CompetitorBrand>().AnyAsync(x => x.Name == name, ct)) throw new ConflictException(R.BrandNameTakenMessage);
        var row = new CompetitorBrand { PublicId = Guid.NewGuid(), TenantId = TenantId, Name = name, SortOrder = sort, IsActive = true, CreatedAtUtc = clock.UtcNow };
        db.Set<CompetitorBrand>().Add(row);
        await db.SaveGuardedAsync(R.BrandNameTakenMessage, ct);
        return BrandDto(row);
    }

    public async Task<SalesCompetitorBrandDto> UpdateBrandAsync(Guid publicId, CompetitorBrandUpdateRequest? req, CancellationToken ct)
    {
        var row = await db.Set<CompetitorBrand>().FirstOrDefaultAsync(x => x.PublicId == publicId, ct) ?? throw new NotFoundException(BrandWhat, publicId, true);
        if (req?.Name is not null)
        {
            var name = BrandName(req.Name);
            if (!string.Equals(name, row.Name, StringComparison.Ordinal)
                && await db.Set<CompetitorBrand>().AnyAsync(x => x.Name == name && x.CompetitorBrandId != row.CompetitorBrandId, ct))
                throw new ConflictException(R.BrandNameTakenMessage);
            row.Name = name;
        }
        if (Sort(req?.SortOrder) is int s) row.SortOrder = s;
        if (req?.IsActive is bool active) row.IsActive = active;
        await db.SaveGuardedAsync(R.BrandNameTakenMessage, ct);
        return BrandDto(row);
    }

    private static string Labels(string? es, string? en, string? current)
    {
        var labels = MultilingualText.Parse(current);
        if (es is not null)
        {
            var e = es.Trim();
            if (e.Length == 0) throw new ValidationException("labelEs", R.CategoryLabelRequiredMessage);
            if (e.Length > R.CategoryLabelMax) throw new ValidationException("labelEs", R.CategoryLabelTooLongMessage);
            labels["es"] = e;
        }
        if (en is not null)
        {
            var n = en.Trim();
            if (n.Length > R.CategoryLabelMax) throw new ValidationException("labelEn", R.CategoryLabelTooLongMessage);
            if (n.Length == 0) labels.Remove("en"); else labels["en"] = n;
        }
        if (!labels.TryGetValue("es", out var spanish) || string.IsNullOrWhiteSpace(spanish)) throw new ValidationException("labelEs", R.CategoryLabelRequiredMessage);
        return MultilingualText.Serialize(labels);
    }

    private static int? Sort(int? sort) => sort is int s ? (s is >= 0 and <= 9999 ? s : throw new ValidationException("sortOrder", R.SortOrderInvalidMessage)) : null;

    private static string BrandName(string? raw)
    {
        var n = raw?.Trim() ?? string.Empty;
        if (n.Length == 0) throw new ValidationException("name", R.BrandNameRequiredMessage);
        if (n.Length > R.BrandNameMax) throw new ValidationException("name", R.BrandNameTooLongMessage);
        return n;
    }

    // ================================================================ formularios guardados

    private sealed record FormRow(SalesVisitReport Report, List<string> Actions, List<SalesVisitInventoryItemDto> Inventory, List<SalesVisitCompetitorDto> Competitors);

    /// <summary>Los formularios activos de unas visitas (por id de visita) con sus acciones, inventario (en el orden de las categorías) y competencia.</summary>
    private async Task<Dictionary<int, FormRow>> FormsAsync(IReadOnlyCollection<int> visitIds, Catalogs c, CancellationToken ct)
    {
        if (visitIds.Count == 0) return new();
        var ids = visitIds.Distinct().ToList();
        var reports = await db.Set<SalesVisitReport>().AsNoTracking().Where(r => r.IsActive && ids.Contains(r.SalesFieldVisitId)).ToListAsync(ct);
        var rids = reports.Select(r => r.SalesVisitReportId).ToList();
        if (rids.Count == 0) return new();
        var actions = await db.Set<SalesVisitReportAction>().AsNoTracking().Where(a => rids.Contains(a.SalesVisitReportId))
            .Select(a => new { a.SalesVisitReportId, a.ActionLookupId }).ToListAsync(ct);
        var inventory = await (from i in db.Set<SalesVisitReportInventory>().AsNoTracking()
                               join k in db.Set<VisitInventoryCategory>().AsNoTracking() on i.VisitInventoryCategoryId equals k.VisitInventoryCategoryId
                               where rids.Contains(i.SalesVisitReportId)
                               orderby k.SortOrder, k.Code
                               select new { i.SalesVisitReportId, k.PublicId, k.Code, k.LabelJson, i.Quantity }).ToListAsync(ct);
        var competitors = await (from x in db.Set<SalesVisitReportCompetitor>().AsNoTracking()
                                 join b in db.Set<CompetitorBrand>().AsNoTracking() on x.CompetitorBrandId equals (int?)b.CompetitorBrandId into bj
                                 from b in bj.DefaultIfEmpty()
                                 where rids.Contains(x.SalesVisitReportId)
                                 select new { x.SalesVisitReportCompetitorId, x.SalesVisitReportId, x.PlaceLookupId, BrandPublicId = (Guid?)b.PublicId, BrandName = b.Name,
                                     BrandSort = (int?)b.SortOrder, x.OtherName }).ToListAsync(ct);
        var result = new Dictionary<int, FormRow>();
        foreach (var r in reports)
        {
            var acts = actions.Where(a => a.SalesVisitReportId == r.SalesVisitReportId).Select(a => c.Actions.CodeOf(a.ActionLookupId)).OfType<string>().ToList();
            acts = SalesVisitActions.All.Where(acts.Contains).ToList();
            var inv = inventory.Where(i => i.SalesVisitReportId == r.SalesVisitReportId)
                .Select(i => new SalesVisitInventoryItemDto(i.PublicId, i.Code, MultilingualText.Resolve(i.LabelJson, Lang), i.Quantity)).ToList();
            var comp = competitors.Where(x => x.SalesVisitReportId == r.SalesVisitReportId)
                .Select(x => new { Place = c.Places.CodeOf(x.PlaceLookupId) ?? SalesVisitCompetitorPlaces.PharmacyCounter, x.BrandPublicId, Name = x.BrandName ?? x.OtherName ?? string.Empty,
                    Sort = x.BrandSort ?? 10000, x.SalesVisitReportCompetitorId })
                .OrderBy(x => Array.IndexOf(SalesVisitCompetitorPlaces.All, x.Place)).ThenBy(x => x.Sort).ThenBy(x => x.SalesVisitReportCompetitorId)
                .Select(x => new SalesVisitCompetitorDto(x.Place, x.BrandPublicId, x.Name, x.BrandPublicId is null)).ToList();
            result[r.SalesFieldVisitId] = new FormRow(r, acts, inv, comp);
        }
        return result;
    }

    private static SalesVisitFormDto FormDto(Guid visitPublicId, FormRow? f, bool hasOrder, Catalogs c)
    {
        if (f is null)
            return new SalesVisitFormDto(visitPublicId, false, Array.Empty<string>(), null, null, null, null, null, null, Array.Empty<SalesVisitInventoryItemDto>(),
                Array.Empty<SalesVisitCompetitorDto>(), R.Missing(false, Array.Empty<string>(), null, null, hasOrder), true, null);
        var role = c.Roles.CodeOf(f.Report.ContactRoleLookupId);
        var reason = c.Reasons.CodeOf(f.Report.NoOrderReasonLookupId);
        var missing = R.Missing(true, f.Actions, role, reason, hasOrder);
        return new SalesVisitFormDto(visitPublicId, true, f.Actions, role, f.Report.ContactName, reason, f.Report.FollowUpDate, f.Report.CollectionAmount, f.Report.Note,
            f.Inventory, f.Competitors, missing, missing.Count > 0, f.Report.UpdatedAtUtc ?? f.Report.CreatedAtUtc);
    }

    /// <summary>Las visitas (de las dadas) con un pedido ligado (SalesOrder.FieldVisitId) que no es borrador ni está cancelado: «hubo orden».</summary>
    private async Task<HashSet<int>> VisitsWithOrderAsync(IReadOnlyCollection<int> visitIds, CancellationToken ct)
    {
        if (visitIds.Count == 0) return new();
        var excluded = await ExcludedOrderStatusesAsync(ct);
        var ids = visitIds.Distinct().ToList();
        var rows = await db.SalesOrders.AsNoTracking().Where(o => o.FieldVisitId != null && ids.Contains(o.FieldVisitId.Value) && !excluded.Contains(o.StatusCodeId))
            .Select(o => o.FieldVisitId!.Value).Distinct().ToListAsync(ct);
        return rows.ToHashSet();
    }

    private Task<List<int>> ExcludedOrderStatusesAsync(CancellationToken ct)
        => db.StatusCodes.AsNoTracking()
            .Where(x => x.Entity == SalesCodes.StatusDomain && (x.InternalCode == SalesOrderStatuses.Draft || x.InternalCode == SalesOrderStatuses.Cancelled))
            .Select(x => x.StatusCodeId).ToListAsync(ct);

    // ================================================================ estatus del día

    private sealed record DayStatus(SalesDailyVisitReport? Row, string? Code);

    private async Task<Dictionary<int, (string Code, string Label)>> StatusesAsync(CancellationToken ct)
        => (await db.StatusCodes.AsNoTracking().Where(s => s.Entity == SalesVisitReportCodes.StatusDomain).ToListAsync(ct))
            .ToDictionary(s => s.StatusCodeId, s => (s.InternalCode, MultilingualText.Resolve(s.LabelJson, Lang)));

    private async Task<DayStatus> DayStatusAsync(int userId, DateOnly day, bool track, CancellationToken ct)
    {
        var q = db.Set<SalesDailyVisitReport>().Where(r => r.UserId == userId && r.ReportDate == day);
        var row = await (track ? q : q.AsNoTracking()).FirstOrDefaultAsync(ct);
        if (row is null) return new DayStatus(null, null);
        var code = await db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == row.StatusCodeId).Select(s => s.InternalCode).FirstOrDefaultAsync(ct);
        return new DayStatus(row, code);
    }

    /// <summary>409 si el informe de ese día del vendedor ya se sometió (no se cambia nada del día hasta que lo reabran).</summary>
    private async Task EnsureEditableAsync(int userId, DateOnly day, CancellationToken ct)
    {
        if (!R.CanEdit((await DayStatusAsync(userId, day, false, ct)).Code)) throw new ConflictException(R.SubmittedReadOnlyMessage);
    }

    /// <summary>
    /// 2026-12-15 — la guarda que usa SalesFieldService al corregir las horas de una visita: el día de la visita (y el día al que se mueve) no puede estar sometido.
    /// </summary>
    public static async Task EnsureDayOpenAsync(TeikemDbContext db, int userId, DateOnly day, CancellationToken ct)
    {
        var submitted = await (from r in db.Set<SalesDailyVisitReport>().AsNoTracking()
                               join s in db.StatusCodes.AsNoTracking() on r.StatusCodeId equals s.StatusCodeId
                               where r.UserId == userId && r.ReportDate == day && s.InternalCode == SalesVisitReportCodes.Submitted
                               select r.SalesDailyVisitReportId).AnyAsync(ct);
        if (submitted) throw new ConflictException(R.SubmittedReadOnlyMessage);
    }

    /// <summary>El informe del día del vendedor (lo crea en borrador si no existe, con su historial de estatus). Dentro de la transacción de quien llama.</summary>
    private async Task<SalesDailyVisitReport> EnsureDayRowAsync(int userId, DateOnly day, CancellationToken ct)
    {
        var row = await db.Set<SalesDailyVisitReport>().FirstOrDefaultAsync(r => r.UserId == userId && r.ReportDate == day, ct);
        if (row is not null) return row;
        var initial = await status.GetInitialAsync(SalesVisitReportCodes.StatusDomain, ct);
        row = new SalesDailyVisitReport { PublicId = Guid.NewGuid(), TenantId = TenantId, UserId = userId, ReportDate = day, StatusCodeId = initial.StatusCodeId };
        db.Set<SalesDailyVisitReport>().Add(row);
        await db.SaveChangesAsync(ct);
        await status.TransitionAsync(SalesVisitReportCodes.StatusDomain, SalesVisitReportCodes.EntityType, row.SalesDailyVisitReportId, null, initial.InternalCode, null, ct);
        await db.SaveChangesAsync(ct);
        return row;
    }

    /// <summary>Corre <paramref name="work"/> en una transacción; si choca con un índice único (dos guardados a la vez del mismo día o visita), lo repite una vez.</summary>
    private async Task<T> RetryOnceOnUniqueAsync<T>(Func<CancellationToken, Task<T>> work, CancellationToken ct)
    {
        try
        {
            return await db.RunInTransactionAsync(work, ct);
        }
        catch (DbUpdateException ex) when (DbExtensions.IsUniqueViolation(ex))
        {
            db.ChangeTracker.Clear();
            return await db.RunInTransactionAsync(work, ct);
        }
    }

    // ================================================================ una visita del vendedor

    private sealed record OwnVisit(int VisitId, Guid PublicId, int SessionId, int ClientId, DateTime ArrivedAtUtc, int UserId);

    private async Task<OwnVisit> OwnVisitAsync(Guid visitPublicId, CancellationToken ct)
    {
        var uid = UserId;
        return await (from v in Visits.AsNoTracking()
                      join s in Sessions.AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                      where v.PublicId == visitPublicId && v.IsActive && s.IsActive && s.UserId == uid
                      select new OwnVisit(v.SalesFieldVisitId, v.PublicId, s.SalesFieldSessionId, v.ClientId, v.ArrivedAtUtc, s.UserId)).FirstOrDefaultAsync(ct)
               ?? throw new NotFoundException(VisitWhat, visitPublicId, true);
    }

    /// <summary>
    /// Lo que se dijo en la última visita (de cualquier vendedor de la compañía) a ese cliente antes de <paramref name="beforeUtc"/> (o la más reciente), sin contar
    /// la visita <paramref name="exceptVisitId"/>: con quién habló, el inventario y la competencia. null = nunca se llenó un formulario de ese cliente.
    /// </summary>
    private async Task<SalesVisitPreviousDto?> PreviousAsync(int clientId, int? exceptVisitId, DateTime? beforeUtc, Catalogs c, CancellationToken ct)
    {
        var q = from r in db.Set<SalesVisitReport>().AsNoTracking()
                join v in Visits.AsNoTracking() on r.SalesFieldVisitId equals v.SalesFieldVisitId
                join s in Sessions.AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                where r.IsActive && v.IsActive && s.IsActive && v.ClientId == clientId
                select new { v.SalesFieldVisitId, v.PublicId, v.ArrivedAtUtc, s.UserId };
        if (exceptVisitId is int ex) q = q.Where(x => x.SalesFieldVisitId != ex);
        if (beforeUtc is DateTime b) q = q.Where(x => x.ArrivedAtUtc <= b);
        var last = await q.OrderByDescending(x => x.ArrivedAtUtc).ThenByDescending(x => x.SalesFieldVisitId).FirstOrDefaultAsync(ct);
        if (last is null) return null;
        var form = (await FormsAsync(new[] { last.SalesFieldVisitId }, c, ct)).GetValueOrDefault(last.SalesFieldVisitId);
        if (form is null) return null;
        var seller = (await SalesAuthQueries.UserNamesAsync(db, new[] { last.UserId }, ct)).GetValueOrDefault(last.UserId);
        return new SalesVisitPreviousDto(last.PublicId, clock.DayOf(last.ArrivedAtUtc), seller, c.Roles.CodeOf(form.Report.ContactRoleLookupId), form.Report.ContactName,
            form.Inventory, form.Competitors);
    }

    /// <summary>La última visita con formulario a un cliente de la compañía (los valores iniciales «igual que la última vez»). 404 si el cliente no es de la compañía.</summary>
    public async Task<SalesVisitLastDto> LastForClientAsync(Guid clientPublicId, CancellationToken ct)
    {
        var clientId = await db.Clients.AsNoTracking().Where(x => x.PublicId == clientPublicId).Select(x => (int?)x.ClientId).FirstOrDefaultAsync(ct)
                       ?? throw new NotFoundException(ClientWhat, clientPublicId);
        var previous = await PreviousAsync(clientId, null, null, await CatalogsAsync(ct), ct);
        return new SalesVisitLastDto(previous is not null, previous);
    }

    /// <summary>
    /// Todo para pintar el formulario de una visita propia: la visita del día (con duración, pedidos y frecuencia; ventana <paramref name="months"/>), el estado del
    /// día, el formulario guardado o los valores iniciales (ORDER si tiene pedido; con quién habló, inventario y competencia de la última visita), los contactos del
    /// cliente y su pueblo. 404 si la visita no es suya.
    /// </summary>
    public async Task<SalesVisitFormContextDto> VisitFormAsync(Guid visitPublicId, int? months, CancellationToken ct)
    {
        var own = await OwnVisitAsync(visitPublicId, ct);
        var day = clock.DayOf(own.ArrivedAtUtc);
        var dayVisits = await fieldReport.DayVisitsAsync(day, own.UserId, months, ct);
        var item = dayVisits.Visits.FirstOrDefault(v => v.Visit.VisitPublicId == visitPublicId) ?? throw new NotFoundException(VisitWhat, visitPublicId, true);
        var c = await CatalogsAsync(ct);
        var withOrder = (await VisitsWithOrderAsync(new[] { own.VisitId }, ct)).Contains(own.VisitId);
        var forms = await FormsAsync(new[] { own.VisitId }, c, ct);
        var form = FormDto(visitPublicId, forms.GetValueOrDefault(own.VisitId), withOrder, c);
        var previous = await PreviousAsync(own.ClientId, own.VisitId, own.ArrivedAtUtc, c, ct);
        if (!form.Saved)
            form = form with
            {
                Actions = withOrder ? new[] { SalesVisitActions.Order } : Array.Empty<string>(),
                ContactRole = previous?.ContactRole, ContactName = previous?.ContactName,
                Inventory = previous?.Inventory ?? Array.Empty<SalesVisitInventoryItemDto>(), Competitors = previous?.Competitors ?? Array.Empty<SalesVisitCompetitorDto>(),
            };
        var dayStatus = await DayStatusAsync(own.UserId, day, false, ct);
        // ClientContact no tiene TenantId: se lee A TRAVÉS del cliente de la compañía (filtro global de Client)
        var contacts = await (from x in db.ClientContacts.AsNoTracking()
                              join cl in db.Clients.AsNoTracking() on x.ClientId equals cl.ClientId
                              where x.ClientId == own.ClientId && x.IsActive
                              orderby x.IsPrimary descending, x.FullName
                              select new SalesVisitContactOptionDto(x.FullName, x.Role)).Take(50).ToListAsync(ct);
        var town = (await TownsAsync(new[] { own.ClientId }, ct)).GetValueOrDefault(own.ClientId);
        return new SalesVisitFormContextDto(item, day, dayStatus.Code ?? SalesVisitReportCodes.Draft, !R.CanEdit(dayStatus.Code), form, previous, contacts, town, withOrder);
    }

    /// <summary>
    /// Guarda (borrador) el formulario de una visita propia: REEMPLAZA todo lo contestado. Se puede guardar a medias (lo que falte sale en Missing). Si la visita tiene
    /// un pedido ligado se marca sola la acción ORDER. Crea el informe del día en borrador si no existía. 400 datos inválidos; 404 visita ajena; 409 día sometido.
    /// </summary>
    public async Task<SalesVisitFormContextDto> SaveVisitFormAsync(Guid visitPublicId, SalesVisitFormRequest? req, CancellationToken ct)
    {
        req ??= new SalesVisitFormRequest();
        var own = await OwnVisitAsync(visitPublicId, ct);
        var day = clock.DayOf(own.ArrivedAtUtc);
        await EnsureEditableAsync(own.UserId, day, ct);

        var (actions, actionsError) = R.NormalizeActions(req.Actions);
        if (actionsError is not null) throw new ValidationException("actions", actionsError);
        var (role, roleError) = R.NormalizeOne(req.ContactRole, SalesVisitContactRoles.All, R.ContactRoleInvalidMessage);
        if (roleError is not null) throw new ValidationException("contactRole", roleError);
        var (reason, reasonError) = R.NormalizeOne(req.NoOrderReason, SalesVisitNoOrderReasons.All, R.ReasonInvalidMessage);
        if (reasonError is not null) throw new ValidationException("noOrderReason", reasonError);
        var (contactName, nameError) = R.Text(req.ContactName, R.ContactNameMax, R.ContactNameTooLongMessage);
        if (nameError is not null) throw new ValidationException("contactName", nameError);
        var (note, noteError) = R.Text(req.Note, R.NoteMax, R.NoteTooLongMessage);
        if (noteError is not null) throw new ValidationException("note", noteError);
        var (competitors, competitorError) = R.NormalizeCompetitors(req.Competitors?.Select(x => new R.CompetitorInput(x.Place, x.BrandId, x.OtherName)));
        if (competitorError is not null) throw new ValidationException("competitors", competitorError);
        var inventory = (req.Inventory ?? Array.Empty<SalesVisitInventoryRequest>()).Select(i => new R.InventoryInput(i.CategoryId, i.Quantity)).ToList();

        var withOrder = (await VisitsWithOrderAsync(new[] { own.VisitId }, ct)).Contains(own.VisitId);
        if (withOrder && !actions.Contains(SalesVisitActions.Order)) actions = R.NormalizeActions(actions.Append(SalesVisitActions.Order)).Codes;
        if (R.Validate(actions, reason, day, req.FollowUpDate, req.CollectionAmount, inventory, competitors.Count, withOrder) is { } error)
            throw new ValidationException(error.Field, error.Message);

        await EnsureCatalogDefaultsAsync(ct);
        var categoryIds = inventory.Select(i => i.CategoryId).ToList();
        var categories = categoryIds.Count == 0 ? new Dictionary<Guid, int>()
            : await db.Set<VisitInventoryCategory>().AsNoTracking().Where(x => x.IsActive && categoryIds.Contains(x.PublicId)).ToDictionaryAsync(x => x.PublicId, x => x.VisitInventoryCategoryId, ct);
        if (categories.Count != categoryIds.Count) throw new ValidationException("inventory", R.InventoryCategoryUnknownMessage);
        var brandIds = competitors.Where(x => x.BrandId is not null).Select(x => x.BrandId!.Value).Distinct().ToList();
        var brands = brandIds.Count == 0 ? new Dictionary<Guid, int>()
            : await db.Set<CompetitorBrand>().AsNoTracking().Where(x => x.IsActive && brandIds.Contains(x.PublicId)).ToDictionaryAsync(x => x.PublicId, x => x.CompetitorBrandId, ct);
        if (brands.Count != brandIds.Count) throw new ValidationException("competitors", R.CompetitorBrandUnknownMessage);

        var c = await CatalogsAsync(ct);
        var (tid, uid) = (TenantId, UserId);
        await RetryOnceOnUniqueAsync(async x =>
        {
            var report = await db.Set<SalesVisitReport>().FirstOrDefaultAsync(r => r.SalesFieldVisitId == own.VisitId && r.IsActive, x);
            if (report is null)
            {
                report = new SalesVisitReport { PublicId = Guid.NewGuid(), TenantId = tid, SalesFieldVisitId = own.VisitId, IsActive = true };
                db.Set<SalesVisitReport>().Add(report);
            }
            report.ContactRoleLookupId = role is null ? null : c.Roles.IdOf(role);
            report.ContactName = contactName;
            report.NoOrderReasonLookupId = reason is null ? null : c.Reasons.IdOf(reason);
            report.FollowUpDate = req.FollowUpDate;
            report.CollectionAmount = req.CollectionAmount is decimal amount ? Math.Round(amount, 2, MidpointRounding.AwayFromZero) : null;
            report.Note = note;
            report.UpdatedAtUtc = clock.UtcNow;
            await db.SaveChangesAsync(x);
            var rid = report.SalesVisitReportId;
            // las listas hijas se reemplazan completas: primero se quitan (evita choques con los índices únicos) y luego se escriben
            db.Set<SalesVisitReportAction>().RemoveRange(await db.Set<SalesVisitReportAction>().Where(a => a.SalesVisitReportId == rid).ToListAsync(x));
            db.Set<SalesVisitReportInventory>().RemoveRange(await db.Set<SalesVisitReportInventory>().Where(a => a.SalesVisitReportId == rid).ToListAsync(x));
            db.Set<SalesVisitReportCompetitor>().RemoveRange(await db.Set<SalesVisitReportCompetitor>().Where(a => a.SalesVisitReportId == rid).ToListAsync(x));
            await db.SaveChangesAsync(x);
            foreach (var a in actions) db.Set<SalesVisitReportAction>().Add(new SalesVisitReportAction { TenantId = tid, SalesVisitReportId = rid, ActionLookupId = c.Actions.IdOf(a) });
            foreach (var i in inventory)
                db.Set<SalesVisitReportInventory>().Add(new SalesVisitReportInventory { TenantId = tid, SalesVisitReportId = rid, VisitInventoryCategoryId = categories[i.CategoryId], Quantity = i.Quantity });
            foreach (var k in competitors)
                db.Set<SalesVisitReportCompetitor>().Add(new SalesVisitReportCompetitor
                {
                    TenantId = tid, SalesVisitReportId = rid, PlaceLookupId = c.Places.IdOf(k.Place), CompetitorBrandId = k.BrandId is Guid g ? brands[g] : null, OtherName = k.OtherName,
                });
            await db.SaveChangesAsync(x);
            await EnsureDayRowAsync(uid, day, x);
            return rid;
        }, ct);
        db.ChangeTracker.Clear();
        return await VisitFormAsync(visitPublicId, null, ct);
    }

    /// <summary>
    /// Borra el registro de una visita propia en un día en borrador: la visita y su formulario quedan con IsActive 0 (nunca DELETE); una jornada «Sin rastreo» que se
    /// queda sin visitas se da de baja y, si le quedan, se ajusta a ellas. 404 ajena; 409 día sometido o con pedidos ligados.
    /// </summary>
    public async Task DeleteVisitAsync(Guid visitPublicId, CancellationToken ct)
    {
        var own = await OwnVisitAsync(visitPublicId, ct);
        await EnsureEditableAsync(own.UserId, clock.DayOf(own.ArrivedAtUtc), ct);
        var cancelled = await db.StatusCodes.AsNoTracking().Where(x => x.Entity == SalesCodes.StatusDomain && x.InternalCode == SalesOrderStatuses.Cancelled)
            .Select(x => x.StatusCodeId).ToListAsync(ct);
        if (await db.SalesOrders.AsNoTracking().AnyAsync(o => o.FieldVisitId == own.VisitId && !cancelled.Contains(o.StatusCodeId), ct))
            throw new ConflictException(R.DeleteWithOrdersMessage);
        await db.RunInTransactionAsync(async x =>
        {
            var visit = await db.Set<SalesFieldVisit>().FirstAsync(v => v.SalesFieldVisitId == own.VisitId, x);
            visit.IsActive = false;
            foreach (var f in await db.Set<SalesVisitReport>().Where(r => r.SalesFieldVisitId == own.VisitId && r.IsActive).ToListAsync(x))
            {
                f.IsActive = false;
                f.UpdatedAtUtc = clock.UtcNow;
            }
            await db.SaveChangesAsync(x);
            var session = await db.Set<SalesFieldSession>().FirstAsync(s => s.SalesFieldSessionId == own.SessionId, x);
            if (session.Mode == SalesFieldCodes.ModeNoTrack)
            {
                var times = await db.Set<SalesFieldVisit>().AsNoTracking().Where(v => v.SalesFieldSessionId == session.SalesFieldSessionId && v.IsActive)
                    .Select(v => new { v.ArrivedAtUtc, v.LeftAtUtc }).ToListAsync(x);
                if (times.Count == 0) session.IsActive = false;
                else
                {
                    session.StartedAtUtc = times.Min(t => t.ArrivedAtUtc);
                    session.EndedAtUtc = times.Max(t => t.LeftAtUtc is DateTime l && l > t.ArrivedAtUtc ? l : t.ArrivedAtUtc);
                }
                await db.SaveChangesAsync(x);
            }
            return 0;
        }, ct);
    }

    // ================================================================ el día

    private (string? RouteNote, string? Conclusion) HeaderTexts(string? routeNote, string? conclusion)
    {
        var (route, routeError) = R.Text(routeNote, R.RouteNoteMax, R.RouteNoteTooLongMessage);
        if (routeError is not null) throw new ValidationException("routeNote", routeError);
        var (concl, conclError) = R.Text(conclusion, R.ConclusionMax, R.ConclusionTooLongMessage);
        if (conclError is not null) throw new ValidationException("conclusion", conclError);
        return (route, concl);
    }

    /// <summary>El informe del día propio (por omisión hoy) con la frecuencia de compra en la ventana <paramref name="months"/> (3, 6 o 12; 6 por omisión).</summary>
    public Task<SalesDailyVisitReportDto> MyDayAsync(DateOnly? date, int? months, CancellationToken ct) => BuildDayAsync(UserId, date ?? clock.Today, months, true, ct);

    /// <summary>El informe del día de un vendedor (supervisor).</summary>
    public Task<SalesDailyVisitReportDto> DayAsync(int userId, DateOnly? date, int? months, CancellationToken ct) => BuildDayAsync(userId, date ?? clock.Today, months, false, ct);

    /// <summary>Guarda la ruta / pueblos y las acciones para mañana del día propio (borrador; crea el informe si no existe). 400 muy largos; 409 sometido.</summary>
    public async Task<SalesDailyVisitReportDto> SaveHeaderAsync(SalesDailyVisitReportHeaderRequest? req, CancellationToken ct)
    {
        var (uid, day) = (UserId, req?.Date ?? clock.Today);
        var (route, conclusion) = HeaderTexts(req?.RouteNote, req?.Conclusion);
        await EnsureEditableAsync(uid, day, ct);
        await RetryOnceOnUniqueAsync(async x =>
        {
            var row = await EnsureDayRowAsync(uid, day, x);
            row.RouteNote = route;
            row.Conclusion = conclusion;
            await db.SaveChangesAsync(x);
            return 0;
        }, ct);
        db.ChangeTracker.Clear();
        return await BuildDayAsync(uid, day, null, true, ct);
    }

    /// <summary>
    /// SOMETE el día propio (por omisión hoy): sin visitas pendientes (400 «Quedan visitas por completar (n): clientes.» con errors.visits = sus PublicId), con algo
    /// que someter (visitas o pedidos) y en un día que ya llegó. Pasa a SUBMITTED (StatusService) y avisa a quienes revisan los informes. 409 si ya estaba sometido.
    /// </summary>
    public async Task<SalesDailyVisitReportDto> SubmitAsync(SalesDailyVisitReportSubmitRequest? req, CancellationToken ct)
    {
        var (uid, day) = (UserId, req?.Date ?? clock.Today);
        var (route, conclusion) = HeaderTexts(req?.RouteNote, req?.Conclusion);
        var built = await BuildDayAsync(uid, day, null, true, ct);
        var current = built.ReportPublicId is null ? null : built.Status;
        if (R.CanSubmit(current, day, clock.Today, built.Visits.Count, built.Orders.Count, built.PendingVisitIds.Count) is { } error)
        {
            if (error.Status == 409) throw new ConflictException(error.Message);
            if (error.Message != R.PendingVisitsTemplate) throw new ValidationException("date", error.Message);
            var pending = built.Visits.Where(v => v.Form.Pending).ToList();
            var names = string.Join(", ", pending.Select(v => v.Day.Visit.ClientName).Distinct(StringComparer.CurrentCultureIgnoreCase));
            var count = pending.Count;
            // errors.pending = el mismo mensaje; errors.visits = los PublicId de las visitas pendientes (la app las marca)
            throw new ValidationException("pending", $"Quedan visitas por completar ({count}): {names}.")
            {
                Errors = new Dictionary<string, string[]>
                {
                    ["pending"] = new[] { string.Format(CultureInfo.InvariantCulture, R.PendingVisitsTemplate, count, names) },
                    ["visits"] = pending.Select(v => v.Day.Visit.VisitPublicId.ToString()).ToArray(),
                },
            };
        }
        await EnsureRuleAsync(SalesVisitReportEventCodes.Submitted, ct);
        await RetryOnceOnUniqueAsync(async x =>
        {
            var row = await EnsureDayRowAsync(uid, day, x);
            if (req?.RouteNote is not null) row.RouteNote = route;
            if (req?.Conclusion is not null) row.Conclusion = conclusion;
            var to = await status.TransitionAsync(SalesVisitReportCodes.StatusDomain, SalesVisitReportCodes.EntityType, row.SalesDailyVisitReportId, row.StatusCodeId,
                SalesVisitReportCodes.Submitted, null, x);
            row.StatusCodeId = to.StatusCodeId;
            row.SubmittedAtUtc = clock.UtcNow;
            row.SubmittedBy = uid;
            await db.SaveGuardedAsync(R.AlreadySubmittedMessage, x);
            if (notifications is not null)
                await notifications.PublishAsync(SalesVisitReportEventCodes.Submitted, new Dictionary<string, string?>
                {
                    ["seller"] = built.UserName, ["date"] = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), ["dateText"] = day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    ["userId"] = uid.ToString(CultureInfo.InvariantCulture), ["reportPublicId"] = row.PublicId.ToString("N"),
                    ["visits"] = built.Summary.VisitCount.ToString(CultureInfo.InvariantCulture), ["orders"] = built.Summary.OrderCount.ToString(CultureInfo.InvariantCulture),
                    ["total"] = SalesAuthQueries.Money(built.Summary.OrderTotal), ["scopeKey"] = SalesVisitReportNoticeRules.SubmittedScopeKey,
                }, $"VISITREP-SUB-{row.PublicId:N}-{clock.UtcNow.Ticks}", x);
            await db.SaveChangesAsync(x);
            return 0;
        }, ct);
        db.ChangeTracker.Clear();
        return await BuildDayAsync(uid, day, built.Months, true, ct);
    }

    /// <summary>
    /// REABRE (supervisor) el informe sometido de un vendedor en un día, con motivo: vuelve a BORRADOR (un paso atrás en el estatus, con el motivo en el historial) y
    /// le avisa al vendedor. 400 sin motivo o muy largo; 404 sin informe; 409 no está sometido.
    /// </summary>
    public async Task<SalesDailyVisitReportDto> ReopenAsync(SalesDailyVisitReportReopenRequest? req, CancellationToken ct)
    {
        if (req is null) throw new ValidationException("reason", R.ReopenReasonRequiredMessage);
        var current = await DayStatusAsync(req.UserId, req.Date, false, ct);
        if (current.Row is null) throw new NotFoundException(ReportWhat);
        var (error, reason) = R.CanReopen(current.Code, req.Reason);
        if (error is { } e)
        {
            if (e.Status == 409) throw new ConflictException(e.Message);
            throw new ValidationException("reason", e.Message);
        }
        await EnsureRuleAsync(SalesVisitReportEventCodes.Reopened, ct);
        var me = UserId;
        await db.RunInTransactionAsync(async x =>
        {
            var row = await db.Set<SalesDailyVisitReport>().FirstAsync(r => r.SalesDailyVisitReportId == current.Row.SalesDailyVisitReportId, x);
            var to = await status.StepBackAsync(SalesVisitReportCodes.StatusDomain, SalesVisitReportCodes.EntityType, row.SalesDailyVisitReportId, row.StatusCodeId,
                SalesVisitReportCodes.Draft, reason, x);
            row.StatusCodeId = to.StatusCodeId;
            row.ReopenedAtUtc = clock.UtcNow;
            row.ReopenedBy = me;
            row.ReopenReason = reason;
            await db.SaveGuardedAsync(R.ReopenNotSubmittedMessage, x);
            if (notifications is not null)
            {
                var names = await SalesAuthQueries.UserNamesAsync(db, new[] { row.UserId, me }, x);
                await notifications.PublishAsync(SalesVisitReportEventCodes.Reopened, new Dictionary<string, string?>
                {
                    ["seller"] = names.GetValueOrDefault(row.UserId) ?? string.Empty, ["date"] = row.ReportDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    ["dateText"] = row.ReportDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), ["userId"] = row.UserId.ToString(CultureInfo.InvariantCulture),
                    ["reportPublicId"] = row.PublicId.ToString("N"), ["visits"] = string.Empty, ["orders"] = string.Empty, ["total"] = string.Empty,
                    ["reopenedBy"] = names.GetValueOrDefault(me) ?? string.Empty, ["reason"] = reason, ["scopeKey"] = SalesVisitReportNoticeRules.ReopenedScopeKey,
                }, $"VISITREP-REO-{row.PublicId:N}-{clock.UtcNow.Ticks}", x);
                await db.SaveChangesAsync(x);
            }
            return 0;
        }, ct);
        db.ChangeTracker.Clear();
        return await BuildDayAsync(req.UserId, req.Date, null, false, ct);
    }

    private async Task EnsureRuleAsync(string eventCode, CancellationToken ct)
    {
        if (notifications is null || catalog is null) return;
        await SalesVisitReportNoticeRules.EnsureAsync(db, TenantId, tenant.UserId, catalog.Find(eventCode), ct);
    }

    // ================================================================ armar el informe

    private sealed record OrderInfo(int SalesOrderId, Guid PublicId, string Number, int ClientId, int? FieldVisitId, decimal Total, int? MethodId, int? TermId, int? MediumId,
        DateTime AtUtc);

    /// <summary>La ciudad (pueblo) de cada cliente: la de su dirección física (CORPORATE), si no la postal (BILLING), si no la de cualquier dirección activa.</summary>
    private async Task<Dictionary<int, string>> TownsAsync(IReadOnlyCollection<int> clientIds, CancellationToken ct)
    {
        if (clientIds.Count == 0) return new();
        var ids = clientIds.Distinct().ToList();
        var corporate = await lookups.TryGetIdAsync(LookupDomains.LocationType, LocationTypes.Corporate, ct);
        var billing = await lookups.TryGetIdAsync(LookupDomains.LocationType, LocationTypes.Billing, ct);
        var rows = await db.Locations.AsNoTracking().Where(l => l.ClientId != null && ids.Contains(l.ClientId.Value) && l.IsActive && l.City != null && l.City != "")
            .Select(l => new { ClientId = l.ClientId!.Value, l.City, l.LocationTypeLookupId, l.LocationId }).ToListAsync(ct);
        return rows.GroupBy(r => r.ClientId).ToDictionary(g => g.Key, g => g
            .OrderBy(r => r.LocationTypeLookupId == corporate ? 0 : r.LocationTypeLookupId == billing ? 1 : 2).ThenBy(r => r.LocationId).First().City!.Trim());
    }

    /// <summary>La ruta del vendedor: la de su representante activo; si no, la ruta donde es persona vigente (titular primero).</summary>
    private async Task<Dictionary<int, string>> RoutesOfAsync(IReadOnlyCollection<int> userIds, CancellationToken ct)
    {
        if (userIds.Count == 0) return new();
        var ids = userIds.Distinct().ToList();
        var reps = await db.Set<SalesRep>().AsNoTracking().Where(r => r.IsActive && r.UserId != null && ids.Contains(r.UserId.Value) && r.SalesRouteId != null)
            .OrderBy(r => r.SalesRepId).Select(r => new { UserId = r.UserId!.Value, RouteId = r.SalesRouteId!.Value }).ToListAsync(ct);
        var assignments = await db.Set<SalesRouteAssignment>().AsNoTracking().Where(a => a.IsActive && a.ValidTo == null && ids.Contains(a.UserId))
            .OrderByDescending(a => a.IsPrimary).ThenBy(a => a.SalesRouteAssignmentId).Select(a => new { a.UserId, RouteId = a.SalesRouteId }).ToListAsync(ct);
        var pick = ids.Select(u => (User: u, Route: reps.Where(r => r.UserId == u).Select(r => (int?)r.RouteId).FirstOrDefault()
                                                    ?? assignments.Where(a => a.UserId == u).Select(a => (int?)a.RouteId).FirstOrDefault()))
            .Where(x => x.Route is not null).ToList();
        var routeIds = pick.Select(p => p.Route!.Value).Distinct().ToList();
        var names = routeIds.Count == 0 ? new Dictionary<int, string>()
            : await db.Set<SalesRoute>().AsNoTracking().Where(r => routeIds.Contains(r.SalesRouteId)).ToDictionaryAsync(r => r.SalesRouteId, r => r.Name, ct);
        return pick.Where(p => names.ContainsKey(p.Route!.Value)).ToDictionary(p => p.User, p => names[p.Route!.Value]);
    }

    private async Task<Dictionary<int, string>> LabelsByIdAsync(IEnumerable<int?> ids, CancellationToken ct)
    {
        var list = ids.OfType<int>().Distinct().ToList();
        if (list.Count == 0) return new();
        return await db.LookupCodes.AsNoTracking().IgnoreQueryFilters().Where(l => list.Contains(l.LookupCodeId))
            .ToDictionaryAsync(l => l.LookupCodeId, l => MultilingualText.Resolve(l.LabelJson, Lang), ct);
    }

    private async Task<Dictionary<int, string>> CodesByIdAsync(IEnumerable<int?> ids, CancellationToken ct)
    {
        var list = ids.OfType<int>().Distinct().ToList();
        if (list.Count == 0) return new();
        return await db.LookupCodes.AsNoTracking().IgnoreQueryFilters().Where(l => list.Contains(l.LookupCodeId)).ToDictionaryAsync(l => l.LookupCodeId, l => l.InternalCode, ct);
    }

    private async Task<TenantFormat> FormatAsync(CancellationToken ct)
    {
        var company = await db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TenantId == TenantId, ct);
        return company is null ? TenantFormatRules.Defaults(TenantFormatRules.DefaultRegion) : TenantFormatRules.Read(company);
    }

    /// <summary>El informe del día de un vendedor: visitas (de la Ruta del vendedor) con lo contestado, pedidos del día, resumen, pendientes y el texto narrativo.</summary>
    private async Task<SalesDailyVisitReportDto> BuildDayAsync(int userId, DateOnly day, int? months, bool mine, CancellationToken ct)
    {
        var dayVisits = await fieldReport.DayVisitsAsync(day, userId, months, ct);
        var c = await CatalogsAsync(ct);
        var publicIds = dayVisits.Visits.Select(v => v.Visit.VisitPublicId).ToList();
        var visitRows = publicIds.Count == 0 ? new Dictionary<Guid, (int Id, int ClientId)>()
            : (await Visits.AsNoTracking().Where(v => publicIds.Contains(v.PublicId)).Select(v => new { v.PublicId, v.SalesFieldVisitId, v.ClientId }).ToListAsync(ct))
                .ToDictionary(v => v.PublicId, v => (Id: v.SalesFieldVisitId, ClientId: v.ClientId));
        var visitIds = visitRows.Values.Select(v => v.Id).ToList();
        var forms = await FormsAsync(visitIds, c, ct);
        var withOrder = await VisitsWithOrderAsync(visitIds, ct);

        // los pedidos del día: los solicitados por el vendedor ese día y los ligados a sus visitas (sin borradores ni canceladas)
        var excluded = await ExcludedOrderStatusesAsync(ct);
        var (from, to) = (clock.StartOfDayUtc(day), clock.StartOfDayUtc(day.AddDays(1)));
        var orders = (await db.SalesOrders.AsNoTracking()
                .Where(o => !excluded.Contains(o.StatusCodeId)
                            && ((o.FieldVisitId != null && visitIds.Contains(o.FieldVisitId.Value))
                                || (o.RequestedBy == userId && (o.RequestedAtUtc ?? o.CreatedAtUtc) >= from && (o.RequestedAtUtc ?? o.CreatedAtUtc) < to)))
                .Select(o => new { o.SalesOrderId, o.PublicId, o.Number, o.ClientId, o.FieldVisitId, Total = o.Subtotal + o.TaxAmount + o.ShippingCharge + o.ShippingTaxAmount,
                    o.PaymentMethodLookupId, o.PaymentTermLookupId, o.OrderMediumLookupId, At = o.RequestedAtUtc ?? o.CreatedAtUtc })
                .ToListAsync(ct))
            .Select(o => new OrderInfo(o.SalesOrderId, o.PublicId, o.Number, o.ClientId, o.FieldVisitId, o.Total, o.PaymentMethodLookupId, o.PaymentTermLookupId,
                o.OrderMediumLookupId, o.At))
            .OrderBy(o => o.AtUtc).ThenBy(o => o.Number).ToList();
        var orderIds = orders.Select(o => o.SalesOrderId).ToList();
        var lines = orderIds.Count == 0 ? new()
            : await (from l in db.SalesOrderLines.AsNoTracking()
                     join p in db.Products.AsNoTracking() on l.ProductId equals p.ProductId
                     where orderIds.Contains(l.SalesOrderId) && l.QtyOrdered > 0
                     orderby l.SalesOrderId, l.LineNo
                     select new { l.SalesOrderId, p.Sku, p.Name, l.QtyOrdered }).ToListAsync(ct);
        var labels = await LabelsByIdAsync(orders.SelectMany(o => new[] { o.MethodId, o.TermId, o.MediumId }), ct);
        var mediumCodes = await CodesByIdAsync(orders.Select(o => o.MediumId), ct);
        var orderClientIds = orders.Select(o => o.ClientId).Distinct().ToList();
        var allClientIds = visitRows.Values.Select(v => v.ClientId).Concat(orderClientIds).Distinct().ToList();
        var towns = await TownsAsync(allClientIds, ct);
        var clientInfo = orderClientIds.Count == 0 ? new Dictionary<int, (Guid PublicId, string Name)>()
            : (await db.Clients.AsNoTracking().Where(x => orderClientIds.Contains(x.ClientId)).Select(x => new { x.ClientId, x.PublicId, x.Name }).ToListAsync(ct))
                .ToDictionary(x => x.ClientId, x => (PublicId: x.PublicId, Name: x.Name));
        var visitPublicById = visitRows.ToDictionary(kv => kv.Value.Id, kv => kv.Key);
        var format = await FormatAsync(ct);

        string PaymentOf(OrderInfo o) => SalesPaymentTermAuthRules.PaymentLabel(o.MethodId is int m ? labels.GetValueOrDefault(m) : null, o.TermId is int t ? labels.GetValueOrDefault(t) : null);
        var orderDtos = orders.Select(o =>
        {
            var mine2 = lines.Where(l => l.SalesOrderId == o.SalesOrderId).ToList();
            var (cp, cn) = clientInfo.GetValueOrDefault(o.ClientId);
            var payment = PaymentOf(o);
            return new SalesDailyVisitReportOrderDto(o.PublicId, o.Number, cp, cn ?? string.Empty, towns.GetValueOrDefault(o.ClientId),
                mine2.Select(l => new SalesDailyVisitReportOrderLineDto(l.Sku, l.Name, l.QtyOrdered)).ToList(),
                string.Join(", ", mine2.Select(l => l.Name)), string.Join(", ", mine2.Select(l => TenantFormatText.Quantity(l.QtyOrdered, format))),
                payment.Length == 0 ? null : payment, o.MediumId is int md ? mediumCodes.GetValueOrDefault(md) : null, o.MediumId is int md2 ? labels.GetValueOrDefault(md2) : null,
                o.Total, o.FieldVisitId is int fv && visitPublicById.TryGetValue(fv, out var vp) ? vp : null);
        }).ToList();

        // las visitas con lo contestado
        var visits = new List<SalesDailyVisitReportVisitDto>();
        foreach (var dv in dayVisits.Visits)
        {
            var (vid, clientId) = visitRows.GetValueOrDefault(dv.Visit.VisitPublicId);
            var f = forms.GetValueOrDefault(vid);
            var hasOrder = withOrder.Contains(vid);
            var form = FormDto(dv.Visit.VisitPublicId, f, hasOrder, c);
            visits.Add(new SalesDailyVisitReportVisitDto(dv, towns.GetValueOrDefault(clientId), form,
                form.Actions.Select(a => c.Actions.Label(a)).ToList(), form.ContactRole is null ? null : c.Roles.Label(form.ContactRole),
                form.NoOrderReason is null || dv.Visit.OrderCount > 0 ? null : c.Reasons.Label(form.NoOrderReason),
                R.ShortInventory(form.Inventory.Select(i => new R.InventoryText(i.Code, i.Label, i.Quantity))),
                form.Competitors.Where(x => x.Place == SalesVisitCompetitorPlaces.PharmacyCounter).Select(x => x.Name).ToList(),
                form.Competitors.Where(x => x.Place == SalesVisitCompetitorPlaces.Floor).Select(x => x.Name).ToList(), hasOrder));
        }

        var summary = R.Summarize(
            visits.Select(v => new R.VisitFacts(v.Day.Visit.OrderCount > 0, v.Day.Visit.DurationMinutes, v.Form.Actions, v.Form.NoOrderReason, v.Form.FollowUpDate,
                v.Form.CollectionAmount, v.Town, v.Form.Pending)).ToList(),
            orderDtos.Select(o =>
            {
                var info = orders.First(x => x.PublicId == o.OrderPublicId);
                return new R.OrderFacts($"{info.MethodId}|{info.TermId}", o.PaymentLabel ?? (Lang == "en" ? "No payment term" : "Sin término de pago"), o.Total,
                    o.VisitPublicId is not null, o.MediumCode, o.Town);
            }).ToList(),
            code => c.Reasons.Label(code));

        var dayStatus = await DayStatusAsync(userId, day, false, ct);
        var statuses = await StatusesAsync(ct);
        var row = dayStatus.Row;
        var code = dayStatus.Code ?? SalesVisitReportCodes.Draft;
        var statusLabel = row is not null && statuses.TryGetValue(row.StatusCodeId, out var st) ? st.Label
            : statuses.Values.Where(s => s.Code == SalesVisitReportCodes.Draft).Select(s => s.Label).FirstOrDefault() ?? code;
        var names = await SalesAuthQueries.UserNamesAsync(db, new[] { userId }.Concat(new[] { row?.SubmittedBy, row?.ReopenedBy }.OfType<int>()), ct);
        var route = (await RoutesOfAsync(new[] { userId }, ct)).GetValueOrDefault(userId);
        var userName = names.GetValueOrDefault(userId) ?? dayVisits.UserName;

        var narrative = R.Narrative(NarrativeInput(userName, day, route, row, summary, visits, orderDtos, format), Lang);
        return new SalesDailyVisitReportDto(row?.PublicId, day, userId, userName, route, code, statusLabel, mine && R.CanEdit(dayStatus.Code), row?.SubmittedAtUtc,
            row?.SubmittedBy is int sb ? names.GetValueOrDefault(sb) : null, row?.ReopenedAtUtc, row?.ReopenedBy is int rb ? names.GetValueOrDefault(rb) : null, row?.ReopenReason,
            row?.RouteNote, row?.Conclusion, dayVisits.Months, summary, visits, orderDtos, visits.Where(v => v.Form.Pending).Select(v => v.Day.Visit.VisitPublicId).ToList(),
            narrative);
    }

    private R.NarrativeInput NarrativeInput(string seller, DateOnly day, string? route, SalesDailyVisitReport? row, SalesVisitDaySummary s,
        IReadOnlyList<SalesDailyVisitReportVisitDto> visits, IReadOnlyList<SalesDailyVisitReportOrderDto> orders, TenantFormat format)
    {
        string Money(decimal v) => TenantFormatText.Money(v, format);
        var culture = CultureInfo.GetCultureInfo(Lang == "en" ? "en-US" : "es-PR");
        var dateText = day.ToDateTime(TimeOnly.MinValue).ToString(Lang == "en" ? "dddd, MMMM d, yyyy" : "dddd, d 'de' MMMM 'de' yyyy", culture);
        var nv = visits.Select(v =>
        {
            var o = orders.Where(x => x.VisitPublicId == v.Day.Visit.VisitPublicId).ToList();
            var products = string.Join(", ", o.SelectMany(x => x.Lines).Select(l => l.Name).Distinct(StringComparer.CurrentCultureIgnoreCase));
            var payment = string.Join(", ", o.Select(x => x.PaymentLabel).Where(x => !string.IsNullOrWhiteSpace(x)).Distinct()!);
            var nobody = v.Form.ContactRole == SalesVisitContactRoles.Nobody;
            return new R.NarrativeVisit(v.Day.Visit.ClientName, v.Town, v.Form.ContactName, nobody ? null : v.ContactRoleLabel,
                v.ActionLabels.Where((_, i) => v.Form.Actions[i] != SalesVisitActions.Order).ToList(), products.Length == 0 ? null : products,
                o.Count == 0 ? null : Money(o.Sum(x => x.Total)), payment.Length == 0 ? null : payment,
                v.Form.Inventory.Count == 0 ? null : R.LongInventory(v.Form.Inventory.Select(i => new R.InventoryText(i.Code, i.Label, i.Quantity))),
                v.CompetitorsCounter, v.CompetitorsFloor, v.NoOrderReasonLabel, v.Form.FollowUpDate is DateOnly fu ? TenantFormatText.Date(fu, format) : null,
                v.Form.CollectionAmount is decimal ca && ca > 0 ? Money(ca) : null, v.Form.Note, nobody);
        }).ToList();
        var without = orders.Where(o => o.VisitPublicId is null)
            .Select(o => new R.NarrativeOrder(o.ClientName, o.Town, o.MediumLabel, o.ProductsText.Length == 0 ? null : o.ProductsText, Money(o.Total), o.PaymentLabel)).ToList();
        var linkedTotal = orders.Where(o => o.VisitPublicId is not null).Sum(o => o.Total);
        return new R.NarrativeInput(seller, dateText, string.IsNullOrWhiteSpace(row?.RouteNote) ? route : row!.RouteNote, s.Towns, s.VisitCount,
            orders.Count(o => o.VisitPublicId is not null), Money(linkedTotal),
            // el desglose del primer párrafo es el de las ventas EN visita (los pedidos sin visita van en su propio párrafo)
            orders.Where(o => o.VisitPublicId is not null).GroupBy(o => o.PaymentLabel ?? string.Empty).Where(g => g.Key.Length > 0)
                .Select(g => (g.Key, Money(g.Sum(o => o.Total)))).ToList(), s.Collections, s.CollectionAmount > 0 ? Money(s.CollectionAmount) : null, s.PhoneCloses,
            s.ProposalsSent, s.Barriers.Select(b => (b.Label, b.Count)).ToList(),
            visits.Where(v => v.Form.FollowUpDate is not null).Select(v => (v.Day.Visit.ClientName, TenantFormatText.Date(v.Form.FollowUpDate!.Value, format))).ToList(),
            nv, without, Money(s.OrdersWithoutVisitTotal), Money(s.OrderTotal), row?.Conclusion,
            s.VisitMinutes > 0 ? (Lang == "en" ? $"{s.VisitMinutes} min" : $"{s.VisitMinutes} min") : null);
    }

    // ================================================================ PDF

    /// <summary>El PDF del informe propio de un día.</summary>
    public async Task<SalesVisitReportPdfFile> MyPdfAsync(DateOnly? date, CancellationToken ct) => await PdfOfAsync(await MyDayAsync(date, null, ct), ct);

    /// <summary>El PDF del informe de un vendedor en un día (supervisor).</summary>
    public async Task<SalesVisitReportPdfFile> PdfAsync(int userId, DateOnly? date, CancellationToken ct) => await PdfOfAsync(await DayAsync(userId, date, null, ct), ct);

    private async Task<SalesVisitReportPdfFile> PdfOfAsync(SalesDailyVisitReportDto report, CancellationToken ct)
    {
        var company = await db.Tenants.AsNoTracking().IgnoreQueryFilters().Where(t => t.TenantId == TenantId).Select(t => t.Name).FirstOrDefaultAsync(ct);
        var model = new SalesVisitReportPdfModel(Lang, await FormatAsync(ct), company ?? string.Empty, clock.Zone, report, clock.UtcNow);
        return new SalesVisitReportPdfFile(SalesVisitReportPdfRenderer.Render(model, localizer), SalesVisitReportPdfRules.FileName(report.Date, report.UserName));
    }

    // ================================================================ lista del supervisor

    /// <summary>
    /// Los informes del período (por omisión los últimos 7 días; hasta 93): uno por vendedor y día con visitas o con informe guardado, con su estado (un día sin informe
    /// guardado sale en borrador), las visitas completas y pendientes, los pedidos del día y los seguimientos. userId y status (DRAFT o SUBMITTED) filtran.
    /// </summary>
    public async Task<SalesVisitReportListDto> ListAsync(DateOnly? from, DateOnly? to, int? userId, string? statusFilter, CancellationToken ct)
    {
        var (f, t, rangeError) = R.ListRange(from, to, clock.Today);
        if (rangeError is not null) throw new ValidationException("from", rangeError);
        var (wanted, wantedError) = R.NormalizeOne(statusFilter, SalesVisitReportCodes.Statuses, R.StatusFilterInvalidMessage);
        if (wantedError is not null) throw new ValidationException("status", wantedError);
        var (fu, tu) = (clock.StartOfDayUtc(f), clock.StartOfDayUtc(t.AddDays(1)));

        var vq = from v in Visits.AsNoTracking()
                 join s in Sessions.AsNoTracking() on v.SalesFieldSessionId equals s.SalesFieldSessionId
                 where v.IsActive && s.IsActive && v.ArrivedAtUtc >= fu && v.ArrivedAtUtc < tu
                 select new { v.SalesFieldVisitId, v.ArrivedAtUtc, s.UserId };
        if (userId is int u) vq = vq.Where(x => x.UserId == u);
        var visits = await vq.ToListAsync(ct);
        var rq = db.Set<SalesDailyVisitReport>().AsNoTracking().Where(r => r.ReportDate >= f && r.ReportDate <= t);
        if (userId is int u2) rq = rq.Where(r => r.UserId == u2);
        var reports = await rq.ToListAsync(ct);

        var c = await CatalogsAsync(ct);
        var visitIds = visits.Select(v => v.SalesFieldVisitId).ToList();
        var forms = await FormsAsync(visitIds, c, ct);
        var withOrder = await VisitsWithOrderAsync(visitIds, ct);
        var excluded = await ExcludedOrderStatusesAsync(ct);
        var sellerIds = visits.Select(v => v.UserId).Concat(reports.Select(r => r.UserId)).Distinct().ToList();
        var orders = sellerIds.Count == 0 ? new()
            : await db.SalesOrders.AsNoTracking()
                .Where(o => !excluded.Contains(o.StatusCodeId) && o.RequestedBy != null && sellerIds.Contains(o.RequestedBy.Value)
                            && (o.RequestedAtUtc ?? o.CreatedAtUtc) >= fu && (o.RequestedAtUtc ?? o.CreatedAtUtc) < tu)
                .Select(o => new { UserId = o.RequestedBy!.Value, At = o.RequestedAtUtc ?? o.CreatedAtUtc, Total = o.Subtotal + o.TaxAmount + o.ShippingCharge + o.ShippingTaxAmount })
                .ToListAsync(ct);
        var statuses = await StatusesAsync(ct);
        var draftLabel = statuses.Values.Where(s => s.Code == SalesVisitReportCodes.Draft).Select(s => s.Label).FirstOrDefault() ?? SalesVisitReportCodes.Draft;
        var names = await SalesAuthQueries.UserNamesAsync(db, sellerIds, ct);
        var routes = await RoutesOfAsync(sellerIds, ct);

        var keys = visits.Select(v => (v.UserId, Day: clock.DayOf(v.ArrivedAtUtc))).Concat(reports.Select(r => (r.UserId, Day: r.ReportDate))).Distinct().ToList();
        var rows = new List<SalesVisitReportListRowDto>();
        foreach (var (uid, day) in keys)
        {
            var mine = visits.Where(v => v.UserId == uid && clock.DayOf(v.ArrivedAtUtc) == day).ToList();
            var row = reports.FirstOrDefault(r => r.UserId == uid && r.ReportDate == day);
            var (code, label) = row is not null && statuses.TryGetValue(row.StatusCodeId, out var st) ? st : (SalesVisitReportCodes.Draft, draftLabel);
            if (wanted is not null && code != wanted) continue;
            var pending = 0;
            var followUps = 0;
            foreach (var v in mine)
            {
                var form = FormDto(Guid.Empty, forms.GetValueOrDefault(v.SalesFieldVisitId), withOrder.Contains(v.SalesFieldVisitId), c);
                if (form.Pending) pending++;
                if (form.FollowUpDate is not null || form.Actions.Contains(SalesVisitActions.FollowUp)) followUps++;
            }
            var dayOrders = orders.Where(o => o.UserId == uid && clock.DayOf(o.At) == day).ToList();
            rows.Add(new SalesVisitReportListRowDto(row?.PublicId, day, uid, names.GetValueOrDefault(uid) ?? string.Empty, routes.GetValueOrDefault(uid), code, label,
                row?.SubmittedAtUtc, mine.Count, mine.Count - pending, pending, dayOrders.Count, dayOrders.Sum(o => o.Total), followUps, row?.ReopenedAtUtc is not null));
        }
        rows = rows.OrderByDescending(r => r.Date).ThenBy(r => r.UserName, StringComparer.CurrentCultureIgnoreCase).ThenBy(r => r.UserId).ToList();
        var totals = new SalesVisitReportListTotalsDto(rows.Count, rows.Count(r => r.Status == SalesVisitReportCodes.Submitted), rows.Count(r => r.Status == SalesVisitReportCodes.Draft),
            rows.Sum(r => r.VisitCount), rows.Sum(r => r.PendingCount));

        // vendedores para el filtro: con jornadas en los últimos 366 días o con algún informe
        var since = clock.UtcNow.AddDays(-366);
        var withSessions = await Sessions.AsNoTracking().Where(s => s.IsActive && s.StartedAtUtc >= since).Select(s => s.UserId).Distinct().ToListAsync(ct);
        var withReports = await db.Set<SalesDailyVisitReport>().AsNoTracking().Select(r => r.UserId).Distinct().ToListAsync(ct);
        var all = withSessions.Concat(withReports).Concat(sellerIds).Distinct().ToList();
        var allNames = await SalesAuthQueries.UserNamesAsync(db, all, ct);
        var sellers = all.Select(id => new SalesFieldSellerDto(id, allNames.GetValueOrDefault(id) ?? string.Empty))
            .OrderBy(s => s.Name, StringComparer.CurrentCultureIgnoreCase).ThenBy(s => s.UserId).ToList();
        return new SalesVisitReportListDto(f, t, rows, totals, sellers);
    }
}
