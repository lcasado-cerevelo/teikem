using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Notifications;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;
using NotificationChannels = Teikem.Domain.Notifications.NotificationChannels;

namespace Teikem.Infrastructure.Notifications;

/// <summary>
/// 2026-12-15 (requerimiento 1) — eventos del informe diario de visitas. Con el prefijo SALES_ caen en el grupo «Ventas» de Reglas de aviso. Hasta 60 caracteres.
/// </summary>
public static class SalesVisitReportEventCodes
{
    /// <summary>Un vendedor sometió su informe del día (lo reciben quienes tienen sales.visitreport.review, menos él).</summary>
    public const string Submitted = "SALES_VISITREPORT_SUBMITTED";
    /// <summary>El supervisor reabrió un informe sometido (lo recibe el vendedor, con el motivo).</summary>
    public const string Reopened = "SALES_VISITREPORT_REOPENED";
    public static readonly string[] All = { Submitted, Reopened };
}

/// <summary>Destinatarios del evento (Kind CONTEXT) de los avisos del informe diario de visitas. Nunca van al cliente.</summary>
public static class SalesVisitReportContextRecipients
{
    /// <summary>«Quienes revisan los informes de visitas»: los usuarios activos con sales.visitreport.review, sin repetir usuarios ni correos y sin el vendedor.</summary>
    public const string Reviewers = "VISIT_REPORT_REVIEWERS";
    /// <summary>«El vendedor del informe» (si es persona activa de la compañía).</summary>
    public const string Seller = "VISIT_REPORT_SELLER";
}

/// <summary>
/// Los eventos del informe diario de visitas. Se publican desde SalesVisitReportService en la misma transacción de someter o reabrir. Teikem administra UNA regla por
/// evento (ScopeKey propio) SOLO con la campana (APP): se crea sola la primera vez y el administrador la puede ajustar (p. ej. agregar el correo) en Sistema → Reglas
/// de aviso. Son avisos de trabajo: no se pueden silenciar.
/// </summary>
public sealed class SalesVisitReportEventProvider : INotificationEventProvider
{
    public const string LinkTemplate = "/analytics/sales?tab=visits&seller={userId}&day={date}";

    private static NotificationVariable[] Base(params NotificationVariable[] extra) => new[]
    {
        new NotificationVariable("seller", "Vendedor", "Sales rep", "Ana Pérez"),
        new NotificationVariable("date", "Día del informe (AAAA-MM-DD)", "Report day (YYYY-MM-DD)", "2026-12-15"),
        new NotificationVariable("dateText", "Día del informe (con el formato de la compañía)", "Report day (company format)", "12/15/2026"),
        new NotificationVariable("userId", "Identificador del vendedor", "Sales rep identifier", "42"),
        new NotificationVariable("reportPublicId", "Identificador del informe", "Report identifier", "6f9619ff8b86d011b42d00c04fc964ff"),
        new NotificationVariable("visits", "Visitas del día", "Visits of the day", "12"),
        new NotificationVariable("orders", "Pedidos del día", "Orders of the day", "5"),
        new NotificationVariable("total", "Total vendido", "Total sold", "$1,263.34"),
    }.Concat(extra).ToArray();

    public IEnumerable<NotificationEventDef> Events { get; } = new[]
    {
        new NotificationEventDef(
            SalesVisitReportEventCodes.Submitted, ModuleKeys.SalesOrders, "Informe de visitas sometido", "Visit report submitted",
            Base(), IsOptional: false, LinkTemplate: LinkTemplate,
            "{seller} sometió su informe de visitas del {dateText}", "{seller} submitted the visit report for {dateText}",
            "{seller} sometió su informe de visitas del {dateText}: {visits} visitas y {orders} pedidos por {total}. Ábrelo en Análisis de ventas › Informes de visitas.",
            "{seller} submitted the visit report for {dateText}: {visits} visits and {orders} orders for {total}. Open it in Sales analysis › Visit reports.",
            ContextRecipients: new[]
            {
                new NotificationContextRecipientDef(SalesVisitReportContextRecipients.Reviewers, "Quienes revisan los informes de visitas (sin el vendedor)",
                    "Visit report reviewers (without the sales rep)", IsDefault: true),
            }),
        new NotificationEventDef(
            SalesVisitReportEventCodes.Reopened, ModuleKeys.SalesOrders, "Informe de visitas reabierto", "Visit report reopened",
            Base(
                new NotificationVariable("reopenedBy", "Quién lo reabrió", "Who reopened it", "Luis Rivera"),
                new NotificationVariable("reason", "Motivo", "Reason", "Falta la nota de la Farmacia Central.")),
            IsOptional: false, LinkTemplate: LinkTemplate,
            "Tu informe de visitas del {dateText} se reabrió", "Your visit report for {dateText} was reopened",
            "{reopenedBy} reabrió tu informe de visitas del {dateText}. Motivo: {reason} Corrígelo en la app y vuelve a someterlo.",
            "{reopenedBy} reopened your visit report for {dateText}. Reason: {reason} Fix it in the app and submit it again.",
            ContextRecipients: new[]
            {
                new NotificationContextRecipientDef(SalesVisitReportContextRecipients.Seller, "El vendedor del informe", "The report's sales rep", IsDefault: true),
            }),
    };
}

/// <summary>La regla administrada de cada evento del informe (ScopeKey propio), solo con la campana. Se crea sola la primera vez; si ya existe no se toca.</summary>
public static class SalesVisitReportNoticeRules
{
    public const string SubmittedScopeKey = "visit-report:submitted";
    public const string ReopenedScopeKey = "visit-report:reopened";

    public static string ScopeKeyOf(string eventCode) => eventCode == SalesVisitReportEventCodes.Reopened ? ReopenedScopeKey : SubmittedScopeKey;

    private static string ContextOf(string eventCode)
        => eventCode == SalesVisitReportEventCodes.Reopened ? SalesVisitReportContextRecipients.Seller : SalesVisitReportContextRecipients.Reviewers;

    private static string NameOf(string eventCode)
        => eventCode == SalesVisitReportEventCodes.Reopened ? "Ventas: informe de visitas reabierto" : "Ventas: informe de visitas sometido";

    /// <summary>Crea la regla del evento si no existe (siempre FUERA de una transacción). Otra petición que la crea a la vez gana: se suelta la de aquí.</summary>
    public static async Task EnsureAsync(TeikemDbContext db, int tenantId, int? userId, NotificationEventDef? def, CancellationToken ct)
    {
        if (def is null) return;
        var scopeKey = ScopeKeyOf(def.Code);
        if (await db.NotificationRules.AsNoTracking().AnyAsync(r => r.ScopeKey == scopeKey && r.EventCode == def.Code, ct)) return;
        var name = NameOf(def.Code);
        if (await db.NotificationRules.AsNoTracking().AnyAsync(r => r.Name == name, ct)) name += " (Teikem)";
        var rule = new NotificationRule { TenantId = tenantId, EventCode = def.Code, Name = name, ScopeKey = scopeKey, IsActive = true, CreatedAtUtc = DateTime.UtcNow, CreatedBy = userId };
        rule.Channels.Add(new NotificationRuleChannel
        {
            TenantId = tenantId, Channel = NotificationChannels.App, IsEnabled = true,
            SubjectJson = MultilingualText.Serialize(new Dictionary<string, string> { ["es"] = def.DefaultSubjectEs, ["en"] = def.DefaultSubjectEn }),
            BodyJson = MultilingualText.Serialize(new Dictionary<string, string> { ["es"] = def.DefaultBodyEs, ["en"] = def.DefaultBodyEn }),
        });
        rule.Recipients.Add(new NotificationRuleRecipient { TenantId = tenantId, Kind = NotificationRecipientKinds.Context, Value = ContextOf(def.Code) });
        db.NotificationRules.Add(rule);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (DbExtensions.IsUniqueViolation(ex))
        {
            foreach (var e in db.ChangeTracker.Entries().Where(e => e.Entity is NotificationRule or NotificationRuleChannel or NotificationRuleRecipient).ToList())
                e.State = EntityState.Detached;
        }
    }
}

/// <summary>
/// Contenido de los avisos del informe diario de visitas: los destinatarios (quienes revisan, sin el vendedor; o el vendedor) y la fecha con el formato de la
/// compañía. Si al salir el aviso de «sometido» el informe ya se reabrió, no se manda (SKIPPED). SOLO LECTURA, en su propio scope como la compañía sin usuario.
/// </summary>
public sealed class SalesVisitReportNoticeContent(IServiceScopeFactory scopes) : INotificationContentProvider
{
    public const string NoReviewersReason = "Nadie tiene el permiso para revisar los informes de visitas.";
    public const string NoSellerReason = "El vendedor del informe ya no es una persona activa de la compañía.";
    public const string NotSubmittedReason = "El informe de visitas ya no está sometido: no se avisa.";
    public const string NotFoundWhat = "Informe de visitas";

    public IReadOnlyCollection<string> EventCodes { get; } = SalesVisitReportEventCodes.All;
    public string? ReferencePermission => PermissionCatalog.SalesVisitReportReview;
    public string? ReferenceModule => ModuleKeys.SalesOrders;

    private static bool Handles(string? eventCode) => eventCode is not null && SalesVisitReportEventCodes.All.Contains(eventCode, StringComparer.Ordinal);

    private async Task<T> InScopeAsync<T>(int tenantId, Func<TeikemDbContext, Task<T>> work)
    {
        await using var scope = scopes.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<TenantContext>();
        using var asTenant = context.AsAnonymous(tenantId);
        var db = scope.ServiceProvider.GetRequiredService<TeikemDbContext>();
        db.ChangeTracker.QueryTrackingBehavior = QueryTrackingBehavior.NoTracking;
        return await work(db);
    }

    private static async Task<SalesDailyVisitReport?> ReportAsync(TeikemDbContext db, int tenantId, string? publicId, CancellationToken ct)
        => Guid.TryParse((publicId ?? string.Empty).Trim(), out var g)
            ? await db.Set<SalesDailyVisitReport>().AsNoTracking().FirstOrDefaultAsync(r => r.PublicId == g && r.TenantId == tenantId, ct)
            : null;

    private static async Task<Dictionary<string, string>> ValuesAsync(TeikemDbContext db, int tenantId, SalesDailyVisitReport r, CancellationToken ct)
    {
        var company = await db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TenantId == tenantId, ct);
        var format = company is null ? TenantFormatRules.Defaults(TenantFormatRules.DefaultRegion) : TenantFormatRules.Read(company);
        var ids = new[] { r.UserId }.Concat(r.ReopenedBy is int rb ? new[] { rb } : Array.Empty<int>()).ToList();
        var names = await SalesAuthQueries.UserNamesAsync(db, ids, ct);
        return new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["seller"] = names.GetValueOrDefault(r.UserId) ?? string.Empty,
            ["date"] = r.ReportDate.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
            ["dateText"] = TenantFormatText.Date(r.ReportDate, format),
            ["userId"] = r.UserId.ToString(System.Globalization.CultureInfo.InvariantCulture),
            ["reportPublicId"] = r.PublicId.ToString("N"),
            ["reopenedBy"] = r.ReopenedBy is int by ? names.GetValueOrDefault(by) ?? string.Empty : string.Empty,
            ["reason"] = r.ReopenReason ?? string.Empty,
        };
    }

    public async Task<IReadOnlyDictionary<string, string>> ValuesForReferenceAsync(int tenantId, string eventCode, string reference, CancellationToken ct)
    {
        if (!Handles(eventCode)) throw new InvalidOperationException($"El contenido del informe de visitas no atiende el evento '{eventCode}'.");
        return await InScopeAsync(tenantId, async db =>
        {
            var r = await ReportAsync(db, tenantId, reference, ct) ?? throw new Exceptions.NotFoundException(NotFoundWhat);
            return (IReadOnlyDictionary<string, string>)await ValuesAsync(db, tenantId, r, ct);
        });
    }

    public async Task<NotificationContextResolution> RecipientsAsync(int tenantId, string eventCode, string contextKey, IReadOnlyDictionary<string, string> values, CancellationToken ct)
    {
        if (!Handles(eventCode)) return NotificationContextResolution.Empty(null);
        var key = (contextKey ?? string.Empty).Trim().ToUpperInvariant();
        if (key is not (SalesVisitReportContextRecipients.Reviewers or SalesVisitReportContextRecipients.Seller)) return NotificationContextResolution.Empty(null);
        return await InScopeAsync(tenantId, async db =>
        {
            var r = await ReportAsync(db, tenantId, values.GetValueOrDefault("reportPublicId"), ct);
            if (r is null) return NotificationContextResolution.Empty(null);
            List<int> ids;
            if (key == SalesVisitReportContextRecipients.Reviewers)
            {
                ids = (await SalesAuthQueries.HoldersOfAsync(db, tenantId, PermissionCatalog.SalesVisitReportReview, ct)).Where(id => id != r.UserId).ToList();
                if (ids.Count == 0) return NotificationContextResolution.Empty(NoReviewersReason);
            }
            else
            {
                var active = await SalesSellerQueries.ActiveMemberIdsAsync(db, tenantId, new[] { r.UserId }, ct);
                if (!active.Contains(r.UserId)) return NotificationContextResolution.Empty(NoSellerReason);
                ids = new List<int> { r.UserId };
            }
            var users = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).Select(u => new { u.Id, u.FullName, u.Email, u.PhoneNumber }).ToDictionaryAsync(u => u.Id, ct);
            var people = SalesAuthRules.DistinctRecipients(ids.Where(users.ContainsKey).Select(id => new SalesAuthRecipient(id, users[id].Email)))
                .Select(p => users[p.UserId])
                .Select(u => new NotificationContextPerson(u.Id, string.IsNullOrWhiteSpace(u.FullName) ? u.Email : u.FullName.Trim(), u.Email, u.PhoneNumber, NotificationAudience.Staff, null))
                .ToList();
            return people.Count == 0 ? NotificationContextResolution.Empty(key == SalesVisitReportContextRecipients.Seller ? NoSellerReason : NoReviewersReason)
                : new NotificationContextResolution(people, null);
        });
    }

    public async Task<NotificationContent?> BuildAsync(NotificationContentRequest req, CancellationToken ct)
    {
        if (!Handles(req.EventCode)) return null;
        return await InScopeAsync(req.TenantId, async db =>
        {
            var r = await ReportAsync(db, req.TenantId, req.Values.GetValueOrDefault("reportPublicId"), ct);
            if (r is null) return null;
            if (req.EventCode == SalesVisitReportEventCodes.Submitted && r.SubmittedAtUtc is null) return NotificationContent.Skip(NotSubmittedReason);
            if (req.EventCode == SalesVisitReportEventCodes.Submitted)
            {
                var submitted = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == SalesVisitReportCodes.StatusDomain && s.InternalCode == SalesVisitReportCodes.Submitted)
                    .Select(s => (int?)s.StatusCodeId).FirstOrDefaultAsync(ct);
                if (submitted != r.StatusCodeId) return NotificationContent.Skip(NotSubmittedReason);
            }
            var values = new Dictionary<string, string>(req.Values, StringComparer.Ordinal);
            foreach (var (k, v) in await ValuesAsync(db, req.TenantId, r, ct)) values[k] = v;
            return new NotificationContent(values, new Dictionary<string, NotificationBlock>(), Array.Empty<EmailAttachment>());
        });
    }

    public NotificationContent Sample(string eventCode, NotificationAudience audience, string lang)
    {
        var en = string.Equals(lang?.Trim(), "en", StringComparison.OrdinalIgnoreCase);
        var values = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["seller"] = "Ana Pérez", ["date"] = "2026-12-15", ["dateText"] = "12/15/2026", ["userId"] = "42", ["reportPublicId"] = "6f9619ff8b86d011b42d00c04fc964ff",
            ["visits"] = "12", ["orders"] = "5", ["total"] = "$1,263.34", ["reopenedBy"] = "Luis Rivera",
            ["reason"] = en ? "The note for Farmacia Central is missing." : "Falta la nota de la Farmacia Central.",
        };
        return new NotificationContent(values, new Dictionary<string, NotificationBlock>(), Array.Empty<EmailAttachment>());
    }
}
