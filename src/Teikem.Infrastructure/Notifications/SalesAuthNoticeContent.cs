using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using Teikem.Infrastructure.Services;

namespace Teikem.Infrastructure.Notifications;

/// <summary>
/// Lote 258 — contenido de los avisos de la autorización de ventas con vencido (SALES_AUTH_REQUESTED / SALES_AUTH_DECIDED): los destinatarios del evento (calculados
/// en código, sin repetir usuarios ni correos) y las variables en el idioma de cada destinatario (montos y fechas con el formato de la compañía; el resultado y el
/// detalle en español o inglés). Si la solicitud ya no está pendiente cuando sale el aviso de «orden por autorizar», no se manda (SKIPPED con su motivo). Nunca va al
/// cliente.
/// <para>
/// SOLO LECTURA: cada llamada abre su PROPIO scope como la compañía SIN usuario (TenantContext.AsAnonymous), lee con AsNoTracking y filtra TenantId == tenantId
/// además del filtro global.
/// </para>
/// </summary>
public sealed class SalesAuthNoticeContent(IServiceScopeFactory scopes) : INotificationContentProvider
{
    public const string NoRecipientsReason = "Nadie tiene el permiso para autorizar el vencido y el cliente no tiene personas de ruta con usuario activo.";
    public const string NoRequesterReason = "Quien pidió la autorización ya no es una persona activa de la compañía.";
    public const string NotPendingReason = "La solicitud de autorización ya no está pendiente: no se avisa.";
    public const string NoPaymentApproversReason = "Nadie tiene el permiso para aprobar los cambios de término de pago.";
    public const string NotFoundWhat = "Solicitud de autorización";

    public IReadOnlyCollection<string> EventCodes { get; } = SalesAuthEventCodes.All;
    public string? ReferencePermission => PermissionCatalog.SalesView;
    public string? ReferenceModule => ModuleKeys.SalesOrders;

    private static bool Handles(string? eventCode) => eventCode is not null && SalesAuthEventCodes.All.Contains(eventCode, StringComparer.Ordinal);

    // ---------------------------------------------------------------- textos por idioma (no son mensajes de error: van dentro del aviso)

    private static string ResultText(string status, bool en) => status switch
    {
        SalesAuthCodes.Approved => en ? "approved" : "aprobada",
        SalesAuthCodes.Rejected => en ? "rejected" : "rechazada",
        SalesAuthCodes.Expired => en ? "expired" : "caducada",
        SalesAuthCodes.Withdrawn => en ? "withdrawn" : "retirada",
        _ => en ? "pending" : "pendiente",
    };

    /// <summary>2026-12-15: el resultado del cambio de término de pago (en masculino: «el cambio quedó aprobado»).</summary>
    private static string PaymentResultText(string status, bool en) => status switch
    {
        SalesAuthCodes.Approved => en ? "approved" : "aprobado",
        SalesAuthCodes.Rejected => en ? "rejected" : "rechazado",
        SalesAuthCodes.Expired => en ? "expired" : "caducado",
        SalesAuthCodes.Withdrawn => en ? "withdrawn" : "retirado",
        _ => en ? "pending" : "pendiente",
    };

    /// <summary>2026-12-15: qué sigue tras el cambio de término de pago (aprobado: sigue con el pedido; rechazado o caducado: vuelve al del cliente).</summary>
    private static string PaymentDetailText(string status, string? note, string clientTerm, bool en)
    {
        var n = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        return status switch
        {
            SalesAuthCodes.Approved => (en ? "The order keeps the requested term and can be dispatched." : "La orden sigue con el término pedido y ya se puede despachar.")
                + (n is null ? string.Empty : (en ? " Note: " : " Nota: ") + n),
            SalesAuthCodes.Rejected => (en ? "Reason: " : "Motivo: ") + (n ?? "—") + (en ? $". The order goes back to the client's payment term ({clientTerm})." : $". La orden vuelve a la forma de pago del cliente ({clientTerm})."),
            SalesAuthCodes.Expired => en ? $"Nobody resolved it in time. The order goes back to the client's payment term ({clientTerm})."
                : $"Nadie lo resolvió a tiempo. La orden vuelve a la forma de pago del cliente ({clientTerm}).",
            _ => string.Empty,
        };
    }

    private static string DetailText(string status, string? note, bool en)
    {
        var n = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        return status switch
        {
            SalesAuthCodes.Approved => (en ? "The order is now requested." : "La orden ya quedó solicitada.") + (n is null ? string.Empty : (en ? " Note: " : " Nota: ") + n),
            SalesAuthCodes.Rejected => (en ? "Reason: " : "Motivo: ") + (n ?? "—") + (en ? ". The order is back to draft: you can edit it." : ". La orden volvió a borrador: puede editarla."),
            SalesAuthCodes.Expired => en ? "Nobody resolved it in time. The order is back to draft: you can edit it or ask for the authorization again."
                : "Nadie la resolvió a tiempo. La orden volvió a borrador: puede editarla o volver a pedir la autorización.",
            _ => string.Empty,
        };
    }

    private static string SystemName(bool en) => en ? "the system" : "el sistema";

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

    private static async Task<SalesOrderAuthRequest?> RequestAsync(TeikemDbContext db, int tenantId, string? publicId, CancellationToken ct)
        => Guid.TryParse((publicId ?? string.Empty).Trim(), out var g)
            ? await db.Set<SalesOrderAuthRequest>().AsNoTracking().FirstOrDefaultAsync(r => r.PublicId == g && r.TenantId == tenantId, ct)
            : null;

    private static Task<Tenant?> TenantAsync(TeikemDbContext db, int tenantId, CancellationToken ct)
        => db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TenantId == tenantId, ct);

    /// <summary>Las variables del aviso para una solicitud real, en el idioma dado (montos y fechas con el formato de la compañía).</summary>
    private static async Task<Dictionary<string, string>> ValuesAsync(TeikemDbContext db, int tenantId, SalesOrderAuthRequest r, string lang, CancellationToken ct)
    {
        var en = string.Equals(lang, "en", StringComparison.OrdinalIgnoreCase);
        var tenant = await TenantAsync(db, tenantId, ct);
        var format = tenant is null ? TenantFormatRules.Defaults(TenantFormatRules.DefaultRegion) : TenantFormatRules.Read(tenant);
        var order = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.SalesOrderId == r.SalesOrderId && o.TenantId == tenantId)
            .Select(o => new { o.Number, o.PublicId }).FirstOrDefaultAsync(ct);
        var client = await db.Set<Client>().AsNoTracking().Where(c => c.ClientId == r.ClientId && c.TenantId == tenantId).Select(c => c.Name).FirstOrDefaultAsync(ct);
        var names = await SalesAuthQueries.UserNamesAsync(db, new[] { r.RequestedBy }.Concat(r.DecidedBy is int d ? new[] { d } : Array.Empty<int>()), ct);
        var payment = r.Kind == SalesAuthCodes.KindPaymentTerm;   // 2026-12-15
        var requestedTerm = payment ? await SalesAuthQueries.PaymentLabelAsync(db, r.PaymentMethodLookupId, r.PaymentTermLookupId, lang, ct) : string.Empty;
        var clientTerm = payment ? await SalesAuthQueries.PaymentLabelAsync(db, null, r.ClientPaymentTermLookupId, lang, ct) : string.Empty;
        if (payment && clientTerm.Length == 0) clientTerm = en ? "no payment term" : SalesPaymentTermAuthRules.NoClientTermLabel;
        return new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["requestedTerm"] = requestedTerm,
            ["clientTerm"] = clientTerm,
            ["orderNumber"] = order?.Number ?? string.Empty,
            ["client"] = client ?? string.Empty,
            ["total"] = TenantFormatText.Money(r.OrderTotal, format),
            ["requestPublicId"] = r.PublicId.ToString("N"),
            ["orderPublicId"] = order?.PublicId.ToString("N") ?? string.Empty,
            ["overdue"] = TenantFormatText.Money(r.OverdueAmount, format),
            ["oldestDays"] = (r.OldestDaysOverdue ?? 0).ToString(CultureInfo.InvariantCulture),
            ["seller"] = names.GetValueOrDefault(r.RequestedBy) ?? string.Empty,
            ["note"] = r.RequestNote ?? string.Empty,
            ["expiresAt"] = TenantFormatText.DateTimeFromUtc(r.ExpiresAtUtc, format),
            ["result"] = payment ? PaymentResultText(r.Status, en) : ResultText(r.Status, en),
            ["resultCode"] = r.Status,
            ["decidedBy"] = r.DecidedBy is int by ? names.GetValueOrDefault(by) ?? string.Empty : SystemName(en),
            ["detail"] = payment ? PaymentDetailText(r.Status, r.DecisionNote, clientTerm, en) : DetailText(r.Status, r.DecisionNote, en),
        };
    }

    // ---------------------------------------------------------------- variables con una solicitud real

    public async Task<IReadOnlyDictionary<string, string>> ValuesForReferenceAsync(int tenantId, string eventCode, string reference, CancellationToken ct)
    {
        if (!Handles(eventCode)) throw new InvalidOperationException($"El contenido de la autorización de ventas no atiende el evento '{eventCode}'.");
        return await InScopeAsync(tenantId, async (_, db) =>
        {
            var r = await RequestAsync(db, tenantId, reference, ct) ?? throw new NotFoundException(NotFoundWhat, feminine: true);
            var lang = (await TenantAsync(db, tenantId, ct))?.DefaultLangCode ?? "es";
            return (IReadOnlyDictionary<string, string>)await ValuesAsync(db, tenantId, r, lang, ct);
        });
    }

    // ---------------------------------------------------------------- destinatarios del evento

    public async Task<NotificationContextResolution> RecipientsAsync(int tenantId, string eventCode, string contextKey, IReadOnlyDictionary<string, string> values, CancellationToken ct)
    {
        if (!Handles(eventCode)) return NotificationContextResolution.Empty(null);
        var key = (contextKey ?? string.Empty).Trim().ToUpperInvariant();
        if (key is not (SalesAuthContextRecipients.Authorizers or SalesAuthContextRecipients.Requester or SalesAuthContextRecipients.PaymentTermApprovers))
            return NotificationContextResolution.Empty(null);
        return await InScopeAsync(tenantId, async (_, db) =>
        {
            var r = await RequestAsync(db, tenantId, values.GetValueOrDefault("requestPublicId"), ct);
            if (r is null) return NotificationContextResolution.Empty(null);
            if (key == SalesAuthContextRecipients.PaymentTermApprovers)   // 2026-12-15
            {
                var approvers = await SalesAuthQueries.PaymentTermApproversAsync(db, tenantId, ct);
                return approvers.Count == 0 ? NotificationContextResolution.Empty(NoPaymentApproversReason)
                    : new NotificationContextResolution(approvers.Select(Person).ToList(), null);
            }
            if (key == SalesAuthContextRecipients.Authorizers)
            {
                var people = await SalesAuthQueries.NoticeRecipientsAsync(db, tenantId, r.ClientId, ct);
                return people.Count == 0 ? NotificationContextResolution.Empty(NoRecipientsReason)
                    : new NotificationContextResolution(people.Select(Person).ToList(), null);
            }
            var active = await SalesSellerQueries.ActiveMemberIdsAsync(db, tenantId, new[] { r.RequestedBy }, ct);
            if (!active.Contains(r.RequestedBy)) return NotificationContextResolution.Empty(NoRequesterReason);
            var u = await db.Users.AsNoTracking().Where(x => x.Id == r.RequestedBy).Select(x => new { x.Id, x.FullName, x.Email, x.PhoneNumber }).FirstOrDefaultAsync(ct);
            return u is null ? NotificationContextResolution.Empty(NoRequesterReason)
                : new NotificationContextResolution(new[] { Person(new SalesAuthNoticePerson(u.Id, string.IsNullOrWhiteSpace(u.FullName) ? u.Email : u.FullName.Trim(), u.Email, u.PhoneNumber)) }, null);
        });
    }

    /// <summary>Lang null: el procesador usa el idioma preferido de cada persona (ILanguageResolver).</summary>
    private static NotificationContextPerson Person(SalesAuthNoticePerson p) => new(p.UserId, p.Name, p.Email, p.Phone, NotificationAudience.Staff, null);

    // ---------------------------------------------------------------- el contenido al enviar

    public async Task<NotificationContent?> BuildAsync(NotificationContentRequest req, CancellationToken ct)
    {
        if (!Handles(req.EventCode)) return null;
        return await InScopeAsync(req.TenantId, async (_, db) =>
        {
            var r = await RequestAsync(db, req.TenantId, req.Values.GetValueOrDefault("requestPublicId"), ct);
            if (r is null) return null;
            if ((req.EventCode is SalesAuthEventCodes.Requested or SalesAuthEventCodes.PaymentTermRequested) && r.Status != SalesAuthCodes.Pending)
                return NotificationContent.Skip(NotPendingReason);
            var values = new Dictionary<string, string>(req.Values, StringComparer.Ordinal);
            foreach (var (k, v) in await ValuesAsync(db, req.TenantId, r, req.Lang, ct)) values[k] = v;   // gana el contenido (en el idioma del destinatario)
            return new NotificationContent(values, new Dictionary<string, NotificationBlock>(), Array.Empty<EmailAttachment>());
        });
    }

    // ---------------------------------------------------------------- ejemplo (sin base de datos)

    public NotificationContent Sample(string eventCode, NotificationAudience audience, string lang)
    {
        var en = string.Equals(lang?.Trim(), "en", StringComparison.OrdinalIgnoreCase);
        var payment = eventCode is SalesAuthEventCodes.PaymentTermRequested or SalesAuthEventCodes.PaymentTermDecided;   // 2026-12-15
        var values = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["requestedTerm"] = en ? "Credit (30 days)" : "Crédito (30 días)",
            ["clientTerm"] = en ? "Cash on delivery: check" : "Contra entrega: cheque",
            ["orderNumber"] = "OV-00040",
            ["client"] = "Farmacia Central",
            ["total"] = "$1,250.00",
            ["requestPublicId"] = "6f9619ff8b86d011b42d00c04fc964ff",
            ["orderPublicId"] = "0f8fad5bd9cb469fa16570867728950e",
            ["overdue"] = "$830.00",
            ["oldestDays"] = "45",
            ["seller"] = "Ana Pérez",
            ["note"] = en ? "The client pays on Friday." : "El cliente paga el viernes.",
            ["expiresAt"] = "12/10/2026 3:30 PM",
            ["result"] = payment ? PaymentResultText(SalesAuthCodes.Rejected, en) : ResultText(SalesAuthCodes.Rejected, en),
            ["resultCode"] = SalesAuthCodes.Rejected,
            ["decidedBy"] = "Luis Rivera",
            ["detail"] = payment
                ? PaymentDetailText(SalesAuthCodes.Rejected, en ? "the client has no credit" : "el cliente no tiene crédito", en ? "Cash on delivery: check" : "Contra entrega: cheque", en)
                : DetailText(SalesAuthCodes.Rejected, en ? "the client must pay first" : "el cliente debe pagar antes", en),
        };
        return new NotificationContent(values, new Dictionary<string, NotificationBlock>(), Array.Empty<EmailAttachment>());
    }
}
