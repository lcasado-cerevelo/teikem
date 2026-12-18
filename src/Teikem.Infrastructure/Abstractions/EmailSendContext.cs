namespace Teikem.Infrastructure.Abstractions;

/// <summary>
/// 2026-12-17 — lo que acompaña a un envío de correo sin cambiar la firma de <see cref="ITransactionalEmailSender"/> (AsyncLocal: fluye por los await y
/// no se escapa al que llamó). Lo usa el contador central (<c>CountingEmailSender</c>):
/// <list type="bullet">
/// <item><see cref="EmailSendScope.Kind"/>: el tipo del correo cuando el servicio lo quiere decir (si no, el contador lo deduce de quién llamó).</item>
/// <item><see cref="EmailSendScope.TenantId"/>: la compañía que manda cuando el servicio la sabe y no está en la sesión.</item>
/// <item><see cref="EmailSendScope.SuppressAlerts"/>: el correo se cuenta pero NO evalúa los límites (el aviso de los límites lo pone: así nunca entra en bucle).</item>
/// <item><see cref="EmailSendScope.ApiKeyVariable"/>: el nombre de la variable de entorno con la llave de Brevo que el contador resolvió para este envío
/// (null = la configuración Brevo:ApiKey). Lo lee <see cref="BrevoEmailSender"/>.</item>
/// </list>
/// </summary>
public static class EmailSendContext
{
    private static readonly AsyncLocal<EmailSendScope?> CurrentScope = new();

    public static EmailSendScope? Current => CurrentScope.Value;

    /// <summary>Pone un contexto (lo que no se indica se hereda del actual) hasta el Dispose.</summary>
    public static IDisposable Use(string? kind = null, int? tenantId = null, bool suppressAlerts = false)
    {
        var prev = CurrentScope.Value;
        CurrentScope.Value = new EmailSendScope(kind ?? prev?.Kind, tenantId ?? prev?.TenantId, suppressAlerts || prev?.SuppressAlerts == true, prev?.ApiKeyVariable);
        return new Restore(prev);
    }

    /// <summary>La variable de la llave de este envío (null = la configuración), hasta el Dispose. Solo el contador la pone.</summary>
    public static IDisposable UseApiKeyVariable(string? variable)
    {
        var prev = CurrentScope.Value;
        CurrentScope.Value = (prev ?? new EmailSendScope(null, null, false, null)) with { ApiKeyVariable = variable };
        return new Restore(prev);
    }

    private sealed class Restore(EmailSendScope? prev) : IDisposable
    {
        public void Dispose() => CurrentScope.Value = prev;
    }
}

/// <summary>El contexto de un envío (ver <see cref="EmailSendContext"/>).</summary>
public sealed record EmailSendScope(string? Kind, int? TenantId, bool SuppressAlerts, string? ApiKeyVariable);
