using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Teikem.Domain.Notifications;
using Teikem.Domain.Platform;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.EmailUsage;

/// <summary>
/// 2026-12-17 — revisa los límites de correo y avisa al administrador de la plataforma al cruzar el 80 % y el 100 % del período, UNA sola vez por umbral y
/// período (fila única en dbo.EmailUsageAlert: si dos envíos cruzan a la vez, solo uno la escribe y solo ese avisa). Se llama después de cada correo que sale
/// por el proveedor real y al crear, cambiar o encender un límite (así bajar el tope por debajo de lo ya consumido avisa sin esperar otro correo).
/// <para>Entrega por las dos vías a la vez, a cada administrador de la plataforma activo: (a) la campana (UserNotification con EventCode
/// <see cref="EmailUsageRules.BellEventCode"/>, guardada en su compañía predeterminada y visible desde cualquier compañía: ver
/// NotificationInboxService) y (b) un correo, al mejor esfuerzo: si Brevo ya no tiene cupo y falla, queda anotado y la campana igual sale. Ese correo se
/// cuenta como USAGE_ALERT pero nunca vuelve a revisar los límites (EmailSendContext.SuppressAlerts): nunca hay bucle.</para>
/// </summary>
public sealed class EmailUsageAlertService(TeikemDbContext db, ITransactionalEmailSender email, ILanguageResolver languages, IConfiguration config,
    ILogger<EmailUsageAlertService> logger)
{
    /// <summary>Destinatarios del período de un límite (solo el canal del proveedor real).</summary>
    public async Task<long> ConsumedAsync(EmailUsageLimit limit, DateOnly start, DateOnly end, CancellationToken ct)
        => await InPeriod(limit, start, end).SumAsync(d => (long)d.Recipients, ct);

    private IQueryable<EmailUsageDay> InPeriod(EmailUsageLimit limit, DateOnly start, DateOnly end)
    {
        var q = db.Set<EmailUsageDay>().AsNoTracking().Where(d => d.Channel == EmailUsageChannels.Provider && d.UsageDate >= start && d.UsageDate < end);
        if (limit.Scope == EmailUsageScopes.Tenant) q = q.Where(d => d.SenderTenantId == limit.ScopeTenantId);
        else if (limit.Scope == EmailUsageScopes.BrevoAccount) q = q.Where(d => d.AccountKey == limit.ScopeAccountKey);
        return q;
    }

    /// <summary>Revisa los límites activos (o solo <paramref name="onlyLimitId"/>) con la fecha de <paramref name="nowUtc"/>. Devuelve cuántos avisos mandó.</summary>
    public async Task<int> EvaluateAsync(DateTime nowUtc, int? onlyLimitId, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(nowUtc);
        var limits = await db.Set<EmailUsageLimit>().AsNoTracking()
            .Where(l => l.IsActive && l.DeletedAtUtc == null && (onlyLimitId == null || l.EmailUsageLimitId == onlyLimitId)).ToListAsync(ct);
        var fired = 0;
        foreach (var limit in limits)
        {
            var start = EmailUsageRules.PeriodStart(limit.Period, today);
            var end = EmailUsageRules.PeriodEndExclusive(limit.Period, start);
            var consumed = await ConsumedAsync(limit, start, end, ct);
            var sent = await db.Set<EmailUsageAlert>().AsNoTracking()
                .Where(a => a.EmailUsageLimitId == limit.EmailUsageLimitId && a.Period == limit.Period && a.PeriodStart == start).Select(a => a.Threshold).ToListAsync(ct);
            var (send, superseded) = EmailUsageRules.Pick(EmailUsageRules.ToFire(consumed, limit.Cap, sent));
            if (send is not int threshold) continue;

            foreach (var lower in superseded)
                await TryInsertAsync(NewAlert(limit, start, lower, consumed, nowUtc, EmailUsageAlertEmailStatuses.Superseded), ct);
            var alert = await TryInsertAsync(NewAlert(limit, start, threshold, consumed, nowUtc, EmailUsageAlertEmailStatuses.Skipped), ct);
            if (alert is null) continue;   // otro envío ya lo anotó (y lo avisa él)
            await DeliverAsync(limit, alert, start, end, consumed, ct);
            fired++;
        }
        return fired;
    }

    private static EmailUsageAlert NewAlert(EmailUsageLimit l, DateOnly start, int threshold, long consumed, DateTime now, string status) => new()
    {
        EmailUsageLimitId = l.EmailUsageLimitId, Period = l.Period, PeriodStart = start, Threshold = threshold,
        Consumed = (int)Math.Min(int.MaxValue, consumed), Cap = l.Cap, CreatedAtUtc = now, EmailStatus = status,
    };

    /// <summary>Escribe la fila del aviso; null si ya existía (índice único UX_EmailUsageAlert_Once).</summary>
    private async Task<EmailUsageAlert?> TryInsertAsync(EmailUsageAlert alert, CancellationToken ct)
    {
        db.Set<EmailUsageAlert>().Add(alert);
        try
        {
            await db.SaveChangesAsync(ct);
            return alert;
        }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
        {
            db.Entry(alert).State = EntityState.Detached;
            return null;
        }
    }

    private async Task DeliverAsync(EmailUsageLimit limit, EmailUsageAlert alert, DateOnly start, DateOnly end, long consumed, CancellationToken ct)
    {
        string? tenantName = limit.ScopeTenantId is int tid
            ? await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.TenantId == tid).Select(t => t.Name).FirstOrDefaultAsync(ct)
            : null;
        IReadOnlyList<(string Name, long Recipients)> top = Array.Empty<(string, long)>();
        if (limit.Scope != EmailUsageScopes.Tenant)
        {
            var byTenant = await InPeriod(limit, start, end).Where(d => d.SenderTenantId != null)
                .GroupBy(d => d.SenderTenantId!.Value).Select(g => new { TenantId = g.Key, N = g.Sum(x => (long)x.Recipients) })
                .OrderByDescending(x => x.N).Take(10).ToListAsync(ct);
            var ids = byTenant.Select(x => x.TenantId).ToList();
            var names = await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => ids.Contains(t.TenantId)).ToDictionaryAsync(t => t.TenantId, t => t.Name, ct);
            top = EmailUsageRules.TopTenants(byTenant.Select(x => (names.GetValueOrDefault(x.TenantId), x.N)), 3);
        }
        var facts = new EmailUsageAlertFacts(limit.Name, limit.Scope, tenantName, limit.ScopeAccountKey, limit.Period, start, end, alert.Threshold, consumed, limit.Cap, top);

        var admins = await db.Users.AsNoTracking().Where(u => u.IsPlatformAdmin && u.IsActive)
            .Select(u => new { u.Id, u.Email, u.FullName, u.DefaultTenantId }).ToListAsync(ct);
        var tenantIds = await db.Tenants.IgnoreQueryFilters().AsNoTracking().OrderBy(t => t.TenantId).Select(t => t.TenantId).ToListAsync(ct);
        var texts = new List<(string? Email, string? Name, string Lang, string Title, string Body)>();
        foreach (var a in admins)
        {
            var lang = await languages.ForUserAsync(a.Id, null, null, ct);
            var (title, body) = EmailUsageAlertText.Build(facts, lang);
            texts.Add((a.Email, a.FullName, lang, title, body));
            // la campana vive en una compañía (UserNotification.TenantId es obligatorio): la predeterminada del administrador, o la primera que exista
            var home = a.DefaultTenantId is int d && tenantIds.Contains(d) ? d : tenantIds.Count > 0 ? tenantIds[0] : (int?)null;
            if (home is null) continue;
            db.UserNotifications.Add(new UserNotification
            {
                TenantId = home.Value, UserId = a.Id, EventCode = EmailUsageRules.BellEventCode, Title = title, Body = body,
                LinkUrl = EmailUsageRules.BellLinkUrl, CreatedAtUtc = DateTime.UtcNow,
            });
            alert.BellCount++;
        }
        await db.SaveChangesAsync(ct);

        // el correo, al mejor esfuerzo (cuenta como USAGE_ALERT y no vuelve a revisar los límites)
        var webBaseUrl = config["Notifications:WebBaseUrl"] ?? config["Auth:PasswordReset:WebBaseUrl"];
        string? lastError = null;
        using (EmailSendContext.Use(kind: EmailUsageKinds.UsageAlert, suppressAlerts: true))
        {
            if (email.IsConfigured)
            {
                foreach (var x in texts.Where(x => !string.IsNullOrWhiteSpace(x.Email)))
                {
                    try
                    {
                        await email.SendAsync(new EmailMessage(x.Email!.Trim(), x.Name, x.Title, EmailUsageAlertText.Html(x.Body, x.Lang, webBaseUrl)), ct);
                        alert.EmailsSent++;
                    }
                    catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                    catch (Exception ex)
                    {
                        alert.EmailsFailed++;
                        lastError = ex.Message;
                        logger.LogWarning(ex, "El correo del aviso del límite '{Limit}' ({Threshold} %) no salió; la campana sí.", limit.Name, alert.Threshold);
                    }
                }
            }
        }
        alert.EmailStatus = alert.EmailsFailed > 0 ? EmailUsageAlertEmailStatuses.Failed
            : alert.EmailsSent > 0 ? EmailUsageAlertEmailStatuses.Sent : EmailUsageAlertEmailStatuses.Skipped;
        alert.EmailError = lastError is null ? null : lastError.Length <= 400 ? lastError : lastError[..400];
        await db.SaveChangesAsync(ct);
    }
}
