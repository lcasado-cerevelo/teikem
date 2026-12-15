using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Domain.Notifications;
using Teikem.Infrastructure.Persistence;
using NotificationChannels = Teikem.Domain.Notifications.NotificationChannels;

namespace Teikem.Infrastructure.Notifications;

/// <summary>
/// Lote 258 / 2026-12-15 — la regla de aviso que administra Teikem para un evento de la autorización de ventas (ScopeKey propio): campana (APP) y correo, con el
/// destinatario del evento. Se crea sola la primera vez (activa); si ya existe no se toca (el administrador la puede ajustar o apagar). La usan el servicio de
/// autorizaciones (vencido) y la orden de venta (cambio de término de pago, al solicitar), siempre FUERA de una transacción.
/// </summary>
public static class SalesAuthNoticeRules
{
    public const string RequestedScopeKey = "sales-auth:requested";
    public const string DecidedScopeKey = "sales-auth:decided";
    public const string PaymentTermRequestedScopeKey = "sales-auth:payterm-requested";
    public const string PaymentTermDecidedScopeKey = "sales-auth:payterm-decided";

    /// <summary>La clave de la regla administrada de cada evento.</summary>
    public static string ScopeKeyOf(string eventCode) => eventCode switch
    {
        SalesAuthEventCodes.Decided => DecidedScopeKey,
        SalesAuthEventCodes.PaymentTermRequested => PaymentTermRequestedScopeKey,
        SalesAuthEventCodes.PaymentTermDecided => PaymentTermDecidedScopeKey,
        _ => RequestedScopeKey,
    };

    /// <summary>El destinatario de cada evento.</summary>
    public static string ContextOf(string eventCode) => eventCode switch
    {
        SalesAuthEventCodes.Requested => SalesAuthContextRecipients.Authorizers,
        SalesAuthEventCodes.PaymentTermRequested => SalesAuthContextRecipients.PaymentTermApprovers,
        _ => SalesAuthContextRecipients.Requester,
    };

    /// <summary>El nombre visible de la regla en Sistema → Reglas de aviso.</summary>
    public static string NameOf(string eventCode) => eventCode switch
    {
        SalesAuthEventCodes.Requested => "Ventas: orden por autorizar (vencido)",
        SalesAuthEventCodes.PaymentTermRequested => "Ventas: cambio de término de pago por aprobar",
        SalesAuthEventCodes.PaymentTermDecided => "Ventas: cambio de término de pago resuelto",
        _ => "Ventas: autorización de vencido resuelta",
    };

    /// <summary>Crea la regla del evento si no existe (sin publicador o sin la definición no hace nada). Otra petición que la crea a la vez gana: se suelta la de aquí.</summary>
    public static async Task EnsureAsync(TeikemDbContext db, int tenantId, int? userId, NotificationEventDef? def, CancellationToken ct)
    {
        if (def is null) return;
        var scopeKey = ScopeKeyOf(def.Code);
        if (await db.NotificationRules.AsNoTracking().AnyAsync(r => r.ScopeKey == scopeKey && r.EventCode == def.Code, ct)) return;
        var name = NameOf(def.Code);
        if (await db.NotificationRules.AsNoTracking().AnyAsync(r => r.Name == name, ct)) name += " (Teikem)";
        var rule = new NotificationRule { TenantId = tenantId, EventCode = def.Code, Name = name, ScopeKey = scopeKey, IsActive = true, CreatedAtUtc = DateTime.UtcNow, CreatedBy = userId };
        foreach (var channel in new[] { NotificationChannels.App, NotificationChannels.Email })
            rule.Channels.Add(new NotificationRuleChannel
            {
                TenantId = tenantId, Channel = channel, IsEnabled = true,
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
