namespace Teikem.Infrastructure.Abstractions;

/// <summary>¿Quién pidió el correo de autenticación? (regla 4 de §6.4 del plan de mensajes bilingües).</summary>
public enum AuthEmailRequester
{
    /// <summary>La persona lo pidió para sí misma (restablecer su contraseña, su código de verificación, confirmar su computadora): el idioma de su navegador.</summary>
    Self,
    /// <summary>Lo disparó otra persona (un administrador invita al portal, reinicia el MFA, desbloquea): el idioma del DESTINATARIO, nunca el de quien lo dispara.</summary>
    Other,
}

/// <summary>
/// Mensajes bilingües F2 (docs/plan-mensajes-bilingues.md §6.4) — la regla única «¿quién va a leer esto?» para escoger el idioma de lo que el servidor
/// escribe. Siempre devuelve «es» o «en» (nunca null ni vacío).
/// <list type="number">
/// <item>Lo lee quien hace la petición (errores, CSV que baja, lo que ve en pantalla) → <see cref="ForRequest"/>: el idioma de la petición.</item>
/// <item>Lo lee otra persona (correo, push, aviso) → <see cref="ForUserAsync"/>, <see cref="ForDriverAsync"/> o <see cref="ForClientAsync"/>: el idioma
/// guardado del destinatario; si es un cliente, el del cliente (Client.NoticeLang) aunque quien lo dispare tenga otro; si no hay, el de la compañía
/// (Tenant.DefaultLangCode); si no, «es».</item>
/// <item>Sin nadie conectado (jobs, procesador de avisos): igual que el punto 2 (estos métodos no dependen de la petición).</item>
/// <item>Correos de autenticación → <see cref="ForAuthEmailAsync"/>: si la persona los pide para sí misma, su navegador; si los dispara otra, el del
/// destinatario y, a falta, el del cliente o la compañía; NUNCA el de quien lo dispara.</item>
/// </list>
/// </summary>
public interface ILanguageResolver
{
    /// <summary>Regla 1: el idioma de la petición en curso (TenantContext.Lang: X-Lang, ?lang= o Accept-Language); «es» sin petición.</summary>
    string ForRequest();

    /// <summary>
    /// Reglas 2 y 3 para una persona con usuario (personal, usuario del portal, chofer con usuario): su PreferredLang; si no tiene, el del cliente
    /// (<paramref name="clientId"/>, para un usuario del portal: Client.NoticeLang); si no, el de la compañía (<paramref name="tenantId"/>, o la del
    /// cliente, o la compañía predeterminada del usuario); si no, «es». Un usuario que no existe cae a lo mismo sin su preferencia.
    /// </summary>
    Task<string> ForUserAsync(int userId, int? tenantId = null, int? clientId = null, CancellationToken ct = default);

    /// <summary>Reglas 2 y 3 cuando el destinatario es un cliente (avisos y resúmenes al cliente): Client.NoticeLang → idioma de su compañía → «es».</summary>
    Task<string> ForClientAsync(int clientId, CancellationToken ct = default);

    /// <summary>Reglas 2 y 3 para un chofer: el PreferredLang de su usuario (si tiene) → Driver.PreferredLang (el chofer sin usuario) → idioma de su compañía → «es».</summary>
    Task<string> ForDriverAsync(int driverId, CancellationToken ct = default);

    /// <summary>El idioma de la compañía (Tenant.DefaultLangCode); «es» si no hay compañía o no tiene uno válido.</summary>
    Task<string> ForTenantAsync(int? tenantId, CancellationToken ct = default);

    /// <summary>
    /// Regla 4, correos de autenticación. <see cref="AuthEmailRequester.Self"/> → el idioma de la petición. <see cref="AuthEmailRequester.Other"/> → el del
    /// destinatario (<see cref="ForUserAsync"/>; sin usuario todavía, el del cliente y luego el de la compañía); nunca el de la petición.
    /// </summary>
    Task<string> ForAuthEmailAsync(AuthEmailRequester requester, int? recipientUserId, int? tenantId = null, int? clientId = null, CancellationToken ct = default);
}
