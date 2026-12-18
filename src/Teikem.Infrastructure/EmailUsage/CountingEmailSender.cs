using Microsoft.Extensions.Logging;
using Teikem.Domain.Platform;
using Teikem.Infrastructure.Abstractions;

namespace Teikem.Infrastructure.EmailUsage;

/// <summary>Un envío ya hecho, para el contador: solo números y nombres (nunca contenido, direcciones ni la llave).</summary>
public sealed record EmailUsageEntry(DateTime AtUtc, int? SenderTenantId, string AccountKey, string Kind, string Channel, int Recipients, bool Succeeded, bool SuppressAlerts);

/// <summary>Anota un envío en los totales del día y, si salió por el proveedor real, revisa los límites.</summary>
public interface IEmailUsageRecorder
{
    Task RecordAsync(EmailUsageEntry entry, CancellationToken ct);
}

/// <summary>
/// 2026-12-17 — el contador central: envuelve al emisor de siempre (Brevo o el buzón local) y es lo que reciben TODOS los servicios que mandan correo
/// (código de verificación, invitaciones, avisos, avisos a clientes y consignatarios, informes, computadoras de confianza…) sin cambiarles nada.
/// <list type="bullet">
/// <item>Cuenta por DESTINATARIO (<see cref="EmailMessage.Recipients"/>: un correo a 5 personas = 5) y por correo.</item>
/// <item>La compañía que manda: la del contexto de envío, si no la de la sesión (o del aviso que procesa la cola), si no la del nombre del remitente
/// (companyName) cuando ese nombre es de una sola compañía; si no, «sin compañía».</item>
/// <item>La cuenta de Brevo: el nombre de la variable de entorno de esa compañía (o la global); el emisor de Brevo lee la llave de ahí al enviar.</item>
/// <item>Canal: PROVIDER (Brevo con llave: el único que cuenta contra los límites), LOCAL (Mailpit) o NONE (sin llave: el emisor solo deja una línea en el log).</item>
/// <item>Un envío que lanza una excepción se anota como fallido (no suma al tope) y la excepción sigue su camino, igual que antes.</item>
/// <item>Transparente: si contar falla, se anota en el log y el correo ya salió igual (el contador nunca rompe un envío). Una cancelación no se cuenta.</item>
/// </list>
/// </summary>
public sealed class CountingEmailSender(ITransactionalEmailSender inner, IEmailUsageRecorder recorder, IBrevoAccountDirectory accounts, Func<int?> sessionTenant,
    ILogger<CountingEmailSender> logger) : ITransactionalEmailSender
{
    /// <summary>El emisor de verdad (Brevo o el buzón local).</summary>
    public ITransactionalEmailSender Inner { get; } = inner;

    public bool IsConfigured
    {
        get
        {
            if (Inner is not BrevoEmailSender brevo) return Inner.IsConfigured;
            try { return brevo.IsConfiguredWith(accounts.CachedVariableFor(EmailSendContext.Current?.TenantId ?? SafeSessionTenant())); }
            catch { return Inner.IsConfigured; }
        }
    }

    public bool IsLocalSink => Inner.IsLocalSink;

    public Task SendAsync(string toEmail, string? toName, string subject, string htmlContent, CancellationToken ct, string? companyName = null)
        => SendCoreAsync(new EmailMessage(toEmail, toName, subject, htmlContent, companyName), legacy: true, KindNow(), ct);

    public Task SendAsync(EmailMessage message, CancellationToken ct) => SendCoreAsync(message, legacy: false, KindNow(), ct);

    /// <summary>Se llama SIN await de por medio: el servicio que mandó el correo todavía está en la pila.</summary>
    private static string KindNow() => EmailSendContext.Current?.Kind ?? EmailUsageKindResolver.FromCurrentStack();

    private async Task SendCoreAsync(EmailMessage message, bool legacy, string kind, CancellationToken ct)
    {
        int? tenantId = null;
        string? variable = null;
        try
        {
            tenantId = EmailSendContext.Current?.TenantId ?? SafeSessionTenant() ?? await accounts.TenantByNameAsync(message.CompanyName, ct);
            variable = await accounts.VariableForAsync(tenantId, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "No se pudo saber la compañía o la cuenta de Brevo del correo '{Subject}'; sale con Brevo:ApiKey.", message.Subject);
        }
        var (channel, account) = Classify(variable);
        var recipients = message.Recipients.Count;
        var suppress = EmailSendContext.Current?.SuppressAlerts == true;
        try
        {
            using (EmailSendContext.UseApiKeyVariable(variable))
            {
                if (legacy) await Inner.SendAsync(message.ToEmail, message.ToName, message.Subject, message.HtmlContent, ct, message.CompanyName);
                else await Inner.SendAsync(message, ct);
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch
        {
            await RecordSafelyAsync(new EmailUsageEntry(DateTime.UtcNow, tenantId, account, kind, channel, recipients, Succeeded: false, suppress));
            throw;
        }
        await RecordSafelyAsync(new EmailUsageEntry(DateTime.UtcNow, tenantId, account, kind, channel, recipients, Succeeded: true, suppress));
    }

    /// <summary>Canal y cuenta del envío según el emisor de verdad y la variable de la compañía.</summary>
    private (string Channel, string Account) Classify(string? variable)
    {
        if (Inner is BrevoEmailSender brevo)
        {
            var (_, account) = brevo.ResolveKey(variable);
            return (brevo.IsConfiguredWith(variable) ? EmailUsageChannels.Provider : EmailUsageChannels.None, account);
        }
        if (Inner.IsLocalSink) return (Inner.IsConfigured ? EmailUsageChannels.Local : EmailUsageChannels.None, BrevoAccountRules.LocalAccountKey);
        // cualquier otro emisor (los correos falsos de las pruebas) cuenta como el proveedor real
        return (Inner.IsConfigured ? EmailUsageChannels.Provider : EmailUsageChannels.None, BrevoAccountRules.ConfigAccountKey);
    }

    private int? SafeSessionTenant()
    {
        try { return sessionTenant(); }
        catch { return null; }
    }

    private async Task RecordSafelyAsync(EmailUsageEntry entry)
    {
        try
        {
            await recorder.RecordAsync(entry, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudo contar un correo ({Kind}, {Recipients} destinatarios); el envío no se afectó.", entry.Kind, entry.Recipients);
        }
    }
}
