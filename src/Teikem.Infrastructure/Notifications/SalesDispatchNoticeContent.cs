using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Teikem.Domain.Clients;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;

namespace Teikem.Infrastructure.Notifications;

/// <summary>
/// Lote 264 — contenido del aviso «Orden de venta por despachar (almacén)» (SALES_ORDER_TO_DISPATCH): el destinatario del evento WAREHOUSE_STAFF («Personal del
/// almacén»: personas activas con warehouse.pick, sin repetir usuarios ni correos) y las variables en el idioma de cada destinatario (zona, nivel, día de salida, total
/// con el formato de la compañía, urgente y el enlace a la orden). Si al enviar la orden ya se canceló o volvió a borrador, no se manda (SKIPPED con su motivo). Nunca
/// va al cliente.
/// <para>
/// SOLO LECTURA: cada llamada abre su PROPIO scope como la compañía SIN usuario (TenantContext.AsAnonymous), lee con AsNoTracking y filtra TenantId == tenantId además
/// del filtro global.
/// </para>
/// </summary>
public sealed class SalesDispatchNoticeContent(IServiceScopeFactory scopes, IConfiguration config) : INotificationContentProvider
{
    public const string NotFoundWhat = "Orden de venta";
    public const string NoStaffReason = "Nadie en la compañía tiene el permiso para recolectar (warehouse.pick).";

    public IReadOnlyCollection<string> EventCodes { get; } = new[] { SalesEventCodes.OrderToDispatch };
    public string? ReferencePermission => PermissionCatalog.SalesView;
    public string? ReferenceModule => ModuleKeys.SalesOrders;

    private static bool Handles(string? eventCode) => string.Equals(eventCode, SalesEventCodes.OrderToDispatch, StringComparison.Ordinal);

    private static string LangOf(string? lang) => string.Equals(lang?.Trim(), "en", StringComparison.OrdinalIgnoreCase) ? "en" : "es";

    // ---------------------------------------------------------------- scope propio de solo lectura

    private async Task<T> InScopeAsync<T>(int tenantId, Func<IServiceProvider, TeikemDbContext, Task<T>> work)
    {
        await using var scope = scopes.CreateAsyncScope();
        var sp = scope.ServiceProvider;
        var context = sp.GetRequiredService<TenantContext>();
        using var asTenant = context.AsAnonymous(tenantId);
        var db = sp.GetRequiredService<TeikemDbContext>();
        var previousTracking = db.ChangeTracker.QueryTrackingBehavior;
        db.ChangeTracker.QueryTrackingBehavior = QueryTrackingBehavior.NoTracking;
        try
        {
            return await work(sp, db);
        }
        finally
        {
            db.ChangeTracker.QueryTrackingBehavior = previousTracking;
        }
    }

    private static async Task<SalesOrder?> FindOrderAsync(TeikemDbContext db, int tenantId, string? reference, CancellationToken ct)
    {
        var r = (reference ?? string.Empty).Trim();
        if (r.Length == 0) return null;
        if (Guid.TryParse(r, out var g)) return await db.Set<SalesOrder>().AsNoTracking().FirstOrDefaultAsync(o => o.PublicId == g && o.TenantId == tenantId, ct);
        var number = r.ToUpperInvariant();
        return await db.Set<SalesOrder>().AsNoTracking().FirstOrDefaultAsync(o => o.Number == number && o.TenantId == tenantId, ct);
    }

    private static Task<Tenant?> TenantAsync(TeikemDbContext db, int tenantId, CancellationToken ct)
        => db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TenantId == tenantId, ct);

    /// <summary>Enlace a la orden en la web: Notifications:WebBaseUrl o, si falta, Auth:PasswordReset:WebBaseUrl. Sin ninguna (o no http/https) = vacío.</summary>
    public string OrderLink(Guid orderPublicId)
    {
        var baseUrl = config["Notifications:WebBaseUrl"];
        if (string.IsNullOrWhiteSpace(baseUrl)) baseUrl = config["Auth:PasswordReset:WebBaseUrl"];
        if (string.IsNullOrWhiteSpace(baseUrl)) return string.Empty;
        var link = $"{baseUrl.Trim().TrimEnd('/')}/warehouse/pick-batches?order={orderPublicId:N}";
        return SalesOrderEmailHtml.IsSafeLink(link) ? link : string.Empty;
    }

    /// <summary>Las variables del aviso para una orden real en el idioma dado (montos y fechas con el formato de la compañía).</summary>
    private async Task<Dictionary<string, string>> ValuesAsync(TeikemDbContext db, int tenantId, SalesOrder o, string lang, CancellationToken ct)
    {
        var tenant = await TenantAsync(db, tenantId, ct);
        var format = tenant is null ? TenantFormatRules.Defaults(TenantFormatRules.DefaultRegion) : TenantFormatRules.Read(tenant);
        var zoneId = LocalDay.ResolveZone(tenant?.TimeZoneId);
        var today = LocalDay.Today(DateTime.UtcNow, zoneId);
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == o.ClientId && c.TenantId == tenantId).Select(c => c.Name).FirstOrDefaultAsync(ct) ?? string.Empty;
        var warehouse = await db.Set<Warehouse>().AsNoTracking().Where(w => w.WarehouseId == o.WarehouseId && w.TenantId == tenantId).Select(w => w.Name).FirstOrDefaultAsync(ct) ?? string.Empty;
        var zones = await SalesOrderZoneResolver.ViewsAsync(db, o.DispatchZoneId is int z ? new[] { z } : Array.Empty<int>(), ct);
        var view = o.DispatchZoneId is int zid ? zones.GetValueOrDefault(zid) : null;
        var isPickup = ShippingRules.EffectiveMode(o.DeliveryMode, o.ConsigneeId is not null) == SalesDeliveryModes.Pickup;
        var total = SalesOrderExtraRules.Total(o.Subtotal, o.TaxAmount, o.ShippingCharge, o.ShippingTaxAmount);
        return new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["orderNumber"] = o.Number,
            ["client"] = client,
            ["warehouse"] = warehouse,
            ["orderPublicId"] = o.PublicId.ToString("N"),
            ["zone"] = SalesDispatchNotice.Zone(view?.Code, view?.Name, isPickup, lang),
            ["zoneGroup"] = SalesDispatchNotice.ZoneGroup(view?.ZoneGroupCode),
            ["dispatchDay"] = SalesDispatchNotice.DispatchDay(o.DispatchDate, today, o.DispatchDate is DateOnly d ? TenantFormatText.Date(d, format) : string.Empty, lang),
            ["total"] = TenantFormatText.Money(total, format),
            ["urgent"] = SalesDispatchNotice.Urgent(o.IsUrgent, lang),
            ["orderLink"] = OrderLink(o.PublicId),
        };
    }

    // ---------------------------------------------------------------- variables con una orden real

    public async Task<IReadOnlyDictionary<string, string>> ValuesForReferenceAsync(int tenantId, string eventCode, string reference, CancellationToken ct)
    {
        if (!Handles(eventCode)) throw new InvalidOperationException($"El contenido del aviso al almacén no atiende el evento '{eventCode}'.");
        return await InScopeAsync(tenantId, async (_, db) =>
        {
            var o = await FindOrderAsync(db, tenantId, reference, ct) ?? throw new NotFoundException(NotFoundWhat, feminine: true);
            var lang = (await TenantAsync(db, tenantId, ct))?.DefaultLangCode ?? "es";
            return (IReadOnlyDictionary<string, string>)await ValuesAsync(db, tenantId, o, LangOf(lang), ct);
        });
    }

    // ---------------------------------------------------------------- destinatarios del evento

    public async Task<NotificationContextResolution> RecipientsAsync(int tenantId, string eventCode, string contextKey, IReadOnlyDictionary<string, string> values, CancellationToken ct)
    {
        if (!Handles(eventCode)) return NotificationContextResolution.Empty(null);
        var key = (contextKey ?? string.Empty).Trim().ToUpperInvariant();
        if (key != SalesDispatchContextRecipients.WarehouseStaff) return NotificationContextResolution.Empty(null);
        return await InScopeAsync(tenantId, async (_, db) =>
        {
            var people = await WarehouseStaffAsync(db, tenantId, ct);
            return people.Count == 0 ? NotificationContextResolution.Empty(NoStaffReason) : new NotificationContextResolution(people, null);
        });
    }

    /// <summary>
    /// «Personal del almacén»: las personas ACTIVAS de la compañía (usuario activo y membresía ACTIVE) con warehouse.pick por un rol activo de la compañía o directo,
    /// ordenadas por id, sin repetir usuarios ni correos (sin distinguir mayúsculas; gana el primero). Lang null: el procesador usa el idioma de cada persona.
    /// </summary>
    public static async Task<IReadOnlyList<NotificationContextPerson>> WarehouseStaffAsync(TeikemDbContext db, int tenantId, CancellationToken ct)
    {
        const string code = PermissionCatalog.WarehousePick;
        var viaRoles = await db.AppUserRoles.AsNoTracking().IgnoreQueryFilters()
            .Where(ur => ur.TenantId == tenantId && ur.Role!.IsActive && ur.Role.Permissions.Any(rp => rp.Permission!.Code == code))
            .Select(ur => ur.UserId).ToListAsync(ct);
        var direct = await db.UserPermissions.AsNoTracking().IgnoreQueryFilters().Where(up => up.TenantId == tenantId && up.Permission!.Code == code)
            .Select(up => up.UserId).ToListAsync(ct);
        var ids = viaRoles.Concat(direct).Distinct().ToList();
        if (ids.Count == 0) return Array.Empty<NotificationContextPerson>();
        var active = await SalesSellerQueries.ActiveMemberIdsAsync(db, tenantId, ids, ct);
        var wanted = ids.Where(active.Contains).ToList();
        if (wanted.Count == 0) return Array.Empty<NotificationContextPerson>();
        var users = await db.Users.AsNoTracking().Where(u => wanted.Contains(u.Id) && u.IsActive).Select(u => new { u.Id, u.FullName, u.Email, u.PhoneNumber })
            .ToListAsync(ct);
        var seenEmails = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var people = new List<NotificationContextPerson>();
        foreach (var u in users.OrderBy(u => u.Id))
        {
            if (!string.IsNullOrWhiteSpace(u.Email) && !seenEmails.Add(u.Email.Trim())) continue;
            people.Add(new NotificationContextPerson(u.Id, string.IsNullOrWhiteSpace(u.FullName) ? u.Email : u.FullName.Trim(), u.Email, u.PhoneNumber, NotificationAudience.Staff, null));
        }
        return people;
    }

    // ---------------------------------------------------------------- el contenido al enviar

    public async Task<NotificationContent?> BuildAsync(NotificationContentRequest req, CancellationToken ct)
    {
        if (!Handles(req.EventCode)) return null;
        return await InScopeAsync(req.TenantId, async (_, db) =>
        {
            var o = await FindOrderAsync(db, req.TenantId, req.Values.GetValueOrDefault("orderPublicId") ?? req.Values.GetValueOrDefault("orderNumber"), ct);
            if (o is null) return null;
            var status = await db.StatusCodes.AsNoTracking().Where(s => s.StatusCodeId == o.StatusCodeId).Select(s => s.InternalCode).FirstOrDefaultAsync(ct);
            if (status == SalesOrderStatuses.Cancelled) return NotificationContent.Skip(SalesOrderEmailContent.CancelledReason(o.Number));
            if (status == SalesOrderStatuses.Draft) return NotificationContent.Skip(SalesOrderEmailContent.DraftReason(o.Number));
            var values = new Dictionary<string, string>(req.Values, StringComparer.Ordinal);
            foreach (var (k, v) in await ValuesAsync(db, req.TenantId, o, LangOf(req.Lang), ct)) values[k] = v;   // gana el contenido (en el idioma del destinatario)
            return new NotificationContent(values, new Dictionary<string, NotificationBlock>(), Array.Empty<EmailAttachment>());
        });
    }

    // ---------------------------------------------------------------- ejemplo (sin base de datos)

    public NotificationContent Sample(string eventCode, NotificationAudience audience, string lang)
    {
        var l = LangOf(lang);
        var values = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["orderNumber"] = "OV-00012",
            ["client"] = "Farmacia Central",
            ["warehouse"] = l == "en" ? "Main warehouse" : "Almacén principal",
            ["orderPublicId"] = "0f8fad5bd9cb469fa16570867728950e",
            ["zone"] = SalesDispatchNotice.Zone("PONCE", "Ponce", false, l),
            ["zoneGroup"] = SalesDispatchNotice.ZoneGroup("ISLA"),
            ["dispatchDay"] = SalesDispatchNotice.DispatchDay(null, new DateOnly(2026, 12, 9), string.Empty, l),
            ["total"] = "$123.45",
            ["urgent"] = SalesDispatchNotice.Urgent(true, l),
            ["orderLink"] = "https://teikem.example/sales-orders?order=0f8fad5bd9cb469fa16570867728950e",
        };
        return new NotificationContent(values, new Dictionary<string, NotificationBlock>(), Array.Empty<EmailAttachment>());
    }
}
