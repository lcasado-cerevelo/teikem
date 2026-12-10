namespace Teikem.Domain.Sales;

/// <summary>
/// Lote 261 — cómo confirma el vendedor el envío del pedido (Ajustes de la compañía, Tenant.SalesSubmitReauthMode; CHECK CK_Tenant_SalesSubmitReauthMode en el SQL):
/// ALWAYS (por omisión: contraseña y código MFA en cada envío, como desde el Lote 223) | WINDOW (el primer envío pide contraseña y MFA y renueva la verificación de la
/// sesión; los siguientes, dentro de la ventana de reautenticación de la compañía, se confirman con authMethod = SESSION sin pedir nada) | TRUSTED_NETWORK (desde la
/// red de confianza de la compañía el envío con contraseña NO pide el código MFA; fuera de ella, o con la función apagada en el servidor, como ALWAYS).
/// </summary>
public static class SalesSubmitReauthModes
{
    public const string Always = "ALWAYS";
    public const string Window = "WINDOW";
    public const string TrustedNetwork = "TRUSTED_NETWORK";
    public static readonly string[] All = { Always, Window, TrustedNetwork };
}

/// <summary>Lo que el servidor hace con UN envío según el modo, el método y la sesión (SalesSubmitReauthRules.Decide).</summary>
public enum SalesSubmitAuthOutcome
{
    /// <summary>PASSWORD: contraseña y, si la persona tiene MFA confirmado, el código (AuthService.ReauthAsync; renueva la verificación de la sesión).</summary>
    PasswordAndMfa,
    /// <summary>PASSWORD desde la red de confianza (TRUSTED_NETWORK), o con el MFA apagado en la compañía y la membresía (Lote 271): solo la contraseña; NO renueva la verificación de la sesión (no hubo MFA).</summary>
    PasswordOnly,
    /// <summary>BIOMETRIC o SESSION con una verificación reciente de la sesión: no se pide nada más.</summary>
    Accepted,
    /// <summary>BIOMETRIC o SESSION sin verificación reciente: 403 aal2_required (el cliente cae a la contraseña).</summary>
    StepUpRequired,
    /// <summary>SESSION con un modo distinto de WINDOW: 400 en authMethod.</summary>
    SessionNotAllowed,
}

/// <summary>Lo que web y app deben pedir para el próximo envío (GET /api/v1/sales-orders/submit-auth).</summary>
public sealed record SalesSubmitAuthPlan(bool RequiresPassword, bool RequiresMfaCode, bool TrustedNetworkSkipsMfa, bool BiometricAllowed, bool SessionAllowed);

/// <summary>Lote 261 — reglas puras y mensajes de la confirmación del envío del pedido. El manual y la FAQ los citan tal cual.</summary>
public static class SalesSubmitReauthRules
{
    public const string ModeInvalid = "El modo de confirmación del envío debe ser ALWAYS, WINDOW o TRUSTED_NETWORK.";
    public const string SessionNotAllowed = "La compañía no permite confirmar el envío con la verificación de la sesión.";

    /// <summary>ALWAYS | WINDOW | TRUSTED_NETWORK (sin distinguir mayúsculas ni espacios); cualquier otra cosa = null.</summary>
    public static string? ParseMode(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var v = value.Trim().ToUpperInvariant();
        return SalesSubmitReauthModes.All.Contains(v) ? v : null;
    }

    /// <summary>El modo guardado, o ALWAYS si no se reconoce (nunca se relaja la seguridad por un dato raro).</summary>
    public static string Normalize(string? stored) => ParseMode(stored) ?? SalesSubmitReauthModes.Always;

    /// <summary>
    /// ¿Se salta el código MFA en ESTE envío? Solo en TRUSTED_NETWORK, cuando la conexión viene de la red de confianza de la compañía con la función encendida y la persona
    /// es elegible igual que al iniciar sesión (<paramref name="trustedNetworkMatch"/> ya trae todo eso: TrustedNetworkRules.MfaSkipEligible + la IP), y solo si tiene MFA
    /// confirmado (sin MFA no hay código que saltar).
    /// </summary>
    public static bool SkipsMfa(string mode, bool hasConfirmedMfa, bool trustedNetworkMatch)
        => Normalize(mode) == SalesSubmitReauthModes.TrustedNetwork && hasConfirmedMfa && trustedNetworkMatch;

    /// <summary>
    /// La decisión para un envío. <paramref name="method"/> = BIOMETRIC | PASSWORD | SESSION (ya validado); <paramref name="sessionVerified"/> = la sesión tiene una
    /// verificación AAL2 dentro de la ventana de la compañía. BIOMETRIC exige la verificación reciente en cualquier modo (como desde el Lote 223); SESSION solo con WINDOW.
    /// </summary>
    /// <remarks>
    /// Lote 271 (pedido de Luis) — <paramref name="mfaRequired"/> = la compañía exige MFA (Tenant.MfaRequired) o la membresía de la persona lo exige (UserTenant.MfaRequired).
    /// Con el MFA apagado en ambas, PASSWORD pide SOLO la contraseña aunque la persona tenga un TOTP confirmado (PasswordOnly: no se verifica ningún código y no se renueva
    /// la verificación de la sesión). Sin TOTP confirmado no hay código que saltar: como siempre (PasswordAndMfa, que renueva la verificación).
    /// </remarks>
    public static SalesSubmitAuthOutcome Decide(string mode, string method, bool sessionVerified, bool hasConfirmedMfa, bool trustedNetworkMatch, bool mfaRequired = true)
    {
        var m = Normalize(mode);
        return method switch
        {
            SalesSubmitAuth.Session when m != SalesSubmitReauthModes.Window => SalesSubmitAuthOutcome.SessionNotAllowed,
            SalesSubmitAuth.Session or SalesSubmitAuth.Biometric => sessionVerified ? SalesSubmitAuthOutcome.Accepted : SalesSubmitAuthOutcome.StepUpRequired,
            _ => SkipsMfa(m, hasConfirmedMfa, trustedNetworkMatch) || SkipsMfaByPolicy(hasConfirmedMfa, mfaRequired)
                ? SalesSubmitAuthOutcome.PasswordOnly : SalesSubmitAuthOutcome.PasswordAndMfa,
        };
    }

    /// <summary>Lote 271 — ¿se salta el código porque ni la compañía ni la membresía exigen MFA? Solo si la persona tiene un TOTP confirmado (si no, no hay código).</summary>
    public static bool SkipsMfaByPolicy(bool hasConfirmedMfa, bool mfaRequired) => hasConfirmedMfa && !mfaRequired;

    /// <summary>
    /// Qué pedir para el próximo envío: con WINDOW y la sesión verificada no se pide nada (SESSION); si no, la contraseña, y el código MFA si la persona lo tiene y no se
    /// salta por la red de confianza. La huella (app) vale cuando la sesión está verificada.
    /// </summary>
    /// <remarks>Lote 271: el código solo se pide si la compañía o la membresía exigen MFA (<paramref name="mfaRequired"/>; ver <see cref="Decide"/>).</remarks>
    public static SalesSubmitAuthPlan Plan(string mode, bool sessionVerified, bool hasConfirmedMfa, bool trustedNetworkMatch, bool mfaRequired = true)
    {
        var m = Normalize(mode);
        var sessionAllowed = m == SalesSubmitReauthModes.Window && sessionVerified;
        var skips = SkipsMfa(m, hasConfirmedMfa, trustedNetworkMatch);
        var requiresPassword = !sessionAllowed;
        return new SalesSubmitAuthPlan(requiresPassword, requiresPassword && hasConfirmedMfa && mfaRequired && !skips, skips, sessionVerified, sessionAllowed);
    }

    /// <summary>Hasta cuándo vale la verificación de la sesión (null si no hay verificación). Ventana 0 o menos = 30 minutos, como SalesDraftStepRules.RecentAuth.</summary>
    public static DateTime? VerifiedUntil(DateTime? aal2VerifiedAtUtc, int windowMinutes)
        => aal2VerifiedAtUtc?.AddMinutes(windowMinutes <= 0 ? 30 : windowMinutes);

    /// <summary>La verificación más reciente entre la del token (claim aal2) y la guardada en la sesión (RefreshToken.Aal2VerifiedAtUtc, que renueva el envío con contraseña).</summary>
    public static DateTime? Latest(DateTime? a, DateTime? b) => a is null ? b : b is null ? a : (a > b ? a : b);
}
