using Teikem.Domain.Trips;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Teikem.Domain.Constants;
using Teikem.Domain.Entities;
using Teikem.Domain.Identity;
using Teikem.Domain.Security;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>Verificación contra brechas conocidas (HIBP k-anonimato). Por defecto no-op; se conecta cuando haya salida a Internet.</summary>
public interface IPasswordBreachChecker
{
    Task<bool> IsBreachedAsync(string password, CancellationToken ct);
}

public sealed class NoOpPasswordBreachChecker : IPasswordBreachChecker
{
    public Task<bool> IsBreachedAsync(string password, CancellationToken ct) => Task.FromResult(false);
}

/// <summary>Claims propios de las sesiones de aparato (Lote 8A).</summary>
public static class DeviceClaims
{
    /// <summary>PublicId del aparato (UserDevice) que emitió la sesión; solo en tokens de aparato.</summary>
    public const string DeviceId = "did";

    /// <summary>
    /// Clave de caché (IMemoryCache, 60 s) del estado del aparato (<see cref="DeviceTokenState"/>) que valida cada access
    /// token con `did` en OnTokenValidated; DeviceService la borra al desactivar, reactivar y registrar para que el corte sea
    /// inmediato en esa instancia (en otras, el retraso máximo es ese TTL).
    /// </summary>
    public static string ActiveCacheKey(Guid devicePublicId) => $"dev:{devicePublicId}";

    /// <summary>
    /// Regla del sello de sesiones del aparato (UserDevice.SessionsNotBeforeUtc): true = el access token se emitió antes del
    /// sello y se rechaza. Sin sello → se acepta; con sello y sin `iat` → se rechaza. El `iat` va en segundos enteros, así que
    /// se compara contra el sello truncado al segundo: un token emitido en el mismo segundo que el sello (o después) se
    /// acepta; uno emitido en un segundo anterior, no.
    /// </summary>
    public static bool IssuedBeforeSessionsCutoff(long? issuedAtUnixSeconds, DateTime? sessionsNotBeforeUtc)
    {
        if (sessionsNotBeforeUtc is not DateTime cutoff) return false;
        if (issuedAtUnixSeconds is not long iat) return true;
        var cutoffSeconds = new DateTimeOffset(DateTime.SpecifyKind(cutoff, DateTimeKind.Utc)).ToUnixTimeSeconds();
        return iat < cutoffSeconds;
    }
}

/// <summary>Estado del aparato que OnTokenValidated guarda en caché bajo <see cref="DeviceClaims.ActiveCacheKey"/>.</summary>
public sealed record DeviceTokenState(bool IsActive, DateTime? SessionsNotBeforeUtc);

/// <summary>
/// Capa D: identidad y sesiones. Login con Identity (hash, lockout), tenant activo al login → JWT; refresh tokens hasheados
/// con rotación; revocación por dispositivo o global (SecurityStamp invalida access tokens vivos); MFA TOTP + códigos de
/// recuperación; step-up AAL2 (reauth). Todo evento entra a SecurityEvent.
/// Lote 8A (P1): login por aparato de confianza + PIN (sin contraseña ni MFA): la sesión queda ligada al aparato
/// (RefreshToken.UserDeviceId), dura Tenant.DeviceSessionDays días y se renueva en cada refresh; el access token lleva el
/// claim `did` con el PublicId del aparato y los mismos `tid`/permisos del usuario. Si el aparato se desactiva, el refresh
/// se rechaza con 401.
/// </summary>
public sealed partial class AuthService(
    TeikemDbContext db, UserManager<ApplicationUser> users, ITenantContext tenant, JwtTokenService jwt, ILookupCache lookups,
    ISecurityEventWriter security, IDataProtectionProvider dataProtection, IPasswordBreachChecker breachChecker, PermissionService permissions,
    DeviceService devices, PinService pins, Microsoft.Extensions.Options.IOptions<OnboardingOptions> onboarding, ITransactionalEmailSender email,
    Microsoft.Extensions.Caching.Memory.IMemoryCache cache,
    Microsoft.Extensions.Options.IOptions<PasswordResetOptions>? passwordReset = null, TrustedNetworkService? trustedNetworks = null, TrustedBrowserService? trustedBrowsers = null,
    ITurnstileVerifier? turnstile = null, Microsoft.Extensions.Options.IOptions<SessionOptions>? sessionOptions = null,
    Microsoft.Extensions.Hosting.IHostEnvironment? hostEnvironment = null, Microsoft.Extensions.Options.IOptions<DriverAppOptions>? driverAppOptions = null,
    ILanguageResolver? languages = null)
{
    /// <summary>Mensajes bilingües F2: el idioma de los correos de autenticación (§6.4 regla 4). Sin registro (pruebas antiguas) se arma con el mismo contexto.</summary>
    private ILanguageResolver Languages => languages ?? new Localization.LanguageResolver(db, tenant);

    private const string InvalidCredentials = "Credenciales inválidas.";

    /// <summary>403 de enroll/confirm de TOTP con la sesión de un aparato (claim `did`, abierta solo con PIN).</summary>
    public const string DeviceSessionMfaMessage = "La sesión de un aparato no administra el segundo factor.";
    private readonly IDataProtector _protector = dataProtection.CreateProtector("Teikem.Mfa.Totp");

    // ---------------- Login ----------------

    public async Task<AuthResultDto> LoginAsync(LoginRequest req, CancellationToken ct, bool driverApp = false)
    {
        var user = string.IsNullOrWhiteSpace(req.Email) ? null : await users.FindByEmailAsync(req.Email.Trim());
        if (user is null || !user.IsActive)
        {
            BurnPasswordCheck(req.Password);   // mismo costo que un intento real: el tiempo no delata si el usuario existe
            await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Failure, null, null, new { email = req.Email }, ct);
            throw new UnauthorizedException(InvalidCredentials); // sin enumeración de usuarios
        }
        if (await users.IsLockedOutAsync(user))
        {
            BurnPasswordCheck(req.Password);
            await security.WriteAsync(SecurityEventTypes.Lockout, SecurityOutcomes.Blocked, user.Id, null, null, ct);
            throw new UnauthorizedException(InvalidCredentials);
        }
        // 2026-10-07: si la contraseña temporal de un administrador venció sin usarse, vuelve la anterior antes de comparar.
        await ExpireTempPasswordIfDueAsync(user);
        if (!await users.CheckPasswordAsync(user, req.Password ?? string.Empty))
        {
            var lockMinutes = await RegisterFailureAsync(user, ct);
            var locked = lockMinutes is not null;
            await security.WriteAsync(locked ? SecurityEventTypes.Lockout : SecurityEventTypes.Login, locked ? SecurityOutcomes.Blocked : SecurityOutcomes.Failure, user.Id, null,
                locked ? new { stage = "login", locked = true, minutes = lockMinutes } : null, ct);
            throw new UnauthorizedException(InvalidCredentials);
        }
        await users.ResetAccessFailedCountAsync(user);
        var kind = user.UserKindLookupId is null ? UserKinds.Internal : (await lookups.GetAsync(user.UserKindLookupId.Value, ct))?.InternalCode ?? UserKinds.Internal;
        if (kind == UserKinds.Portal) throw new UnauthorizedException("Los usuarios de portal se autentican en el portal de clientes.");
        if (kind == UserKinds.Service) throw new UnauthorizedException(InvalidCredentials);   // Lote 132: la cuenta de servicio de una integración nunca inicia sesión
        if (kind == UserKinds.Driver && !driverApp) throw new UnauthorizedException(DriverAuthMessages.UseTheAppMessage);   // 2026-10-23: el chofer «solo app» no entra a la web

        // Tenant activo: pedido → predeterminado del usuario → membresía marcada como predeterminada → la primera por nombre.
        // Nunca se pregunta (pedido de Luis, 2026-09-30): se entra directo y la compañía se cambia desde el selector de la cabecera.
        var memberships = await ActiveMembershipsAsync(user, ct);
        var driverAnyMfa = false;   // app del chofer: ¿ALGUNA de sus compañías exige MFA? (entonces se pide en el ingreso aunque la compañía de entrada no lo exija)
        if (driverApp)
        {
            // App móvil (Lote 213): cuentan las compañías donde la persona tiene mobile.use o es chofer activo (sin ninguna, no entra).
            var driverTenants = (await MobileTenantsAsync(user, memberships, ct)).Select(x => x.TenantId).ToList();
            if (driverTenants.Count == 0) { await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Blocked, user.Id, null, new { reason = "no_mobile_access" }, ct); throw new ForbiddenException(DriverAuthMessages.NoMobileAccessMessage); }
            memberships = memberships.Where(m => driverTenants.Contains(m.TenantId)).ToList();
            // Una sola sesión da acceso a TODAS sus compañías: si alguna exige MFA (la compañía entera o esta persona), el ingreso lo pide (y lo inscribe si falta); si no, esa compañía
            // quedaría bloqueada sin que la persona pudiera hacer nada para desbloquearla.
            driverAnyMfa = user.IsPlatformAdmin == false
                           && (await db.Tenants.AsNoTracking().IgnoreQueryFilters().AnyAsync(x => driverTenants.Contains(x.TenantId) && x.IsActive && x.MfaRequired, ct)
                               || await db.UserTenants.AsNoTracking().IgnoreQueryFilters().AnyAsync(m => m.UserId == user.Id && driverTenants.Contains(m.TenantId) && m.MfaRequired, ct));
        }
        int tenantId;
        if (req.TenantId.HasValue)
        {
            if (!memberships.Any(m => m.TenantId == req.TenantId.Value)) throw new ForbiddenException("No pertenece a esa compañía.");
            tenantId = req.TenantId.Value;
        }
        else if (memberships.Count == 0) { await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Blocked, user.Id, null, new { reason = "no_membership" }, ct); throw new ForbiddenException("El usuario no tiene ninguna compañía activa."); }
        else tenantId = LoginTenantRules.Pick(user.DefaultTenantId, memberships);

        var t = await db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstAsync(x => x.TenantId == tenantId, ct);
        if (!t.IsActive) throw new ForbiddenException("La compañía está inactiva.");

        // MFA: exigido por la compañía entera (Tenant.MfaRequired) o solo por esta membresía (UserTenant.MfaRequired,
        // Lote F8a: un administrador se lo asignó puntualmente a esta persona).
        var totp = await ConfirmedTotpAsync(user.Id, ct);

        // Primer ingreso pendiente (2026-09-30): sin tokens; el challenge sirve para /auth/onboarding/* y para enrolar el MFA.
        if (OnboardingPending(user, totp is not null))
        {
            var (onbChallenge, _) = OnboardingChallenge(user, tenantId, req.DeviceInfo, driverApp);
            await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Success, user.Id, tenantId, new { stage = "password", onboarding = "required" }, ct);
            return new AuthResultDto("onboarding_required", null, onbChallenge, totp is null, null, OnboardingState(user, totp is not null));
        }

        // Computadora de confianza (Lote 100): una computadora que no se reconoce primero se confirma por correo (después de la contraseña, antes del segundo paso).
        if (trustedBrowsers is { Enabled: true })
        {
            var check = await trustedBrowsers.CheckAsync(user, req.TrustedBrowserToken, await CompanyNameForEmailAsync(user, tenantId, ct), ct);
            if (!check.Trusted)
                return new AuthResultDto("browser_confirmation_required", null, null, false, null, null, new BrowserConfirmationDto(MaskEmail(user.Email ?? string.Empty), check.Sent, check.Reason, check.DevLink));
        }

        var membershipMfaRequired = !user.IsPlatformAdmin && await db.UserTenants.AsNoTracking().IgnoreQueryFilters()
            .AnyAsync(m => m.UserId == user.Id && m.TenantId == tenantId && m.MfaRequired, ct);
        if (totp is not null || t.MfaRequired || membershipMfaRequired || driverAnyMfa)
        {
            // IP preferida (2026-10-12; docs/ip-preferida-mfa-diseno.md §3): desde la red de confianza de la compañía NO se pide el CÓDIGO (la contraseña ya se
            // verificó arriba). Nunca se salta si: es administrador de plataforma, la membresía tiene la marca individual «siempre MFA», o la persona aún no
            // inscribió su MFA (se le exige inscribirlo: la IP salta el código, no la inscripción). La sesión nace SIN verificación AAL2 (aal2At = null), así que
            // las acciones sensibles ([RequireAal2]) siguen pidiendo MFA. Con el interruptor global apagado (por defecto) esto no hace nada.
            TrustedNetworkMatch? trusted = null;
            if (trustedNetworks is not null && totp is not null && !user.IsPlatformAdmin && !membershipMfaRequired && !driverAnyMfa)
                trusted = await trustedNetworks.MatchAsync(tenantId, tenant.IpAddress, ct);
            if (trusted is null)
            {
                var (challenge, _) = jwt.CreateMfaChallengeToken(user, tenantId, req.DeviceInfo, driverApp: driverApp);
                await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Success, user.Id, tenantId, new { stage = "password", mfa = totp is not null ? "required" : "enrollment_required" }, ct);
                return new AuthResultDto("mfa_required", null, challenge, totp is null, null, DevMfaCode: DevMfaCodeOf(totp));
            }
            // se anota la decisión ANTES de emitir la sesión (igual que el evento de «mfa_required»): quedó claro por qué no se pidió el código
            await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Success, user.Id, tenantId,
                new { stage = "password", mfa = "skipped_trusted_network", network = trusted.Name, cidr = trusted.Cidr, device = req.DeviceInfo }, ct);
            var trustedPair = await IssueAsync(user, tenantId, kind, req.DeviceInfo, aal2At: null, ct, driverApp: driverApp);
            return new AuthResultDto("ok", trustedPair, null, false, null);
        }

        var pair = await IssueAsync(user, tenantId, kind, req.DeviceInfo, aal2At: null, ct, driverApp: driverApp);
        await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Success, user.Id, tenantId, new { device = req.DeviceInfo }, ct);
        return new AuthResultDto("ok", pair, null, false, null);
    }

    /// <summary>Segundo paso del login: código TOTP o código de recuperación, con el challenge token del paso 1.</summary>
    public async Task<AuthResultDto> VerifyMfaAsync(int userId, int tenantId, string? deviceInfo, MfaVerifyRequest req, CancellationToken ct, bool driverApp = false)
    {
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
        // Primer ingreso: el MFA es el último paso; antes van el correo y la contraseña propia.
        if (onboarding.Value.Enabled && user.OnboardingRequired && (user.EmailVerifiedUtc is null || user.MustChangePassword))
            throw new ForbiddenException(OnboardingIncompleteMessage);
        if (!await VerifyCodeAsync(user, req.Code, ct))
        {
            await security.WriteAsync(SecurityEventTypes.Mfa, SecurityOutcomes.Failure, user.Id, tenantId, null, ct);
            var mfaLock = await RegisterFailureAsync(user, ct);
            if (mfaLock is not null) await security.WriteAsync(SecurityEventTypes.Lockout, SecurityOutcomes.Blocked, user.Id, tenantId, new { stage = "mfa", locked = true, minutes = mfaLock }, ct);
            throw new UnauthorizedException("Código MFA inválido.");
        }
        await users.ResetAccessFailedCountAsync(user);
        if (user.OnboardingRequired)
        {
            // Correo verificado, contraseña propia y MFA confirmado: primer ingreso completo.
            user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
            user.OnboardingRequired = false;
            await users.UpdateAsync(user);
            await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Success, user.Id, tenantId, new { stage = "onboarding_completed" }, ct);
        }
        var kind = user.UserKindLookupId is null ? UserKinds.Internal : (await lookups.GetAsync(user.UserKindLookupId.Value, ct))?.InternalCode;
        // Portal (Lote 101): la sesión nace ligada a un cliente (el predeterminado de la cuenta) y la computadora recuerda el segundo paso 30 días.
        int? portalClientId = null;
        if (kind == UserKinds.Portal)
        {
            var access = (await PortalAccessAsync(user.Id, ct)).Where(a => a.TenantId == tenantId).ToList();
            var pick = PickPortalAccess(user, access, null) ?? throw new ForbiddenException(PortalNoAccessMessage);
            portalClientId = pick.ClientId;
            if (trustedBrowsers is not null) await trustedBrowsers.MarkMfaVerifiedAsync(user.Id, req.TrustedBrowserToken, ct);
        }
        var pair = await IssueAsync(user, tenantId, kind, req.DeviceInfo ?? deviceInfo, aal2At: DateTime.UtcNow, ct, portalClientId: portalClientId, driverApp: driverApp);
        if (kind == UserKinds.Portal && trustedBrowsers is not null) await trustedBrowsers.ConsumeIfSingleUseAsync(user.Id, req.TrustedBrowserToken, ct);   // «No confiar en esta computadora»
        await security.WriteAsync(SecurityEventTypes.Mfa, SecurityOutcomes.Success, user.Id, tenantId, null, ct);
        await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Success, user.Id, tenantId, new { stage = "mfa" }, ct);
        return new AuthResultDto("ok", pair, null, false, null);
    }

    /// <summary>
    /// Compañía que se muestra como remitente del correo (nombre de la compañía, 2026-10-08): la indicada, o si no se indica (por ejemplo «olvidé mi contraseña», sin
    /// compañía elegida), la ÚNICA compañía activa del usuario. Con varias (o un administrador de plataforma) o ninguna: null y sale el remitente general «Teikem».
    /// </summary>
    private async Task<string?> CompanyNameForEmailAsync(ApplicationUser user, int? tenantId, CancellationToken ct)
    {
        if (tenantId is int tid)
            return await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.TenantId == tid).Select(t => t.Name).FirstOrDefaultAsync(ct);
        if (user.IsPlatformAdmin) return null;
        var memberships = await ActiveMembershipsAsync(user, ct);
        return memberships.Count == 1 ? memberships[0].Name : null;
    }

    private async Task<List<TenantOptionDto>> ActiveMembershipsAsync(ApplicationUser user, CancellationToken ct, bool platformSeesInactive = false)
    {
        var active = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == StatusDomains.MembershipStatus && s.InternalCode == MembershipStatuses.Active).Select(s => (int?)s.StatusCodeId).FirstOrDefaultAsync(ct) ?? throw new NotFoundException($"Estatus {StatusDomains.MembershipStatus}", MembershipStatuses.Active);
        if (user.IsPlatformAdmin)
        {
            var all = await db.Tenants.AsNoTracking().IgnoreQueryFilters().Where(t => t.IsActive || platformSeesInactive).OrderBy(t => t.Name).ToListAsync(ct);
            return all.Select(t => new TenantOptionDto(t.TenantId, t.Name, t.TenantId == user.DefaultTenantId)).ToList();
        }
        return await db.UserTenants.AsNoTracking().IgnoreQueryFilters()
            .Where(m => m.UserId == user.Id && m.StatusCodeId == active && m.Tenant!.IsActive)
            .OrderBy(m => m.Tenant!.Name)
            .Select(m => new TenantOptionDto(m.TenantId, m.Tenant!.Name, m.IsDefault)).ToListAsync(ct);
    }

    /// <summary>Aparato al que queda ligada una sesión (Lote 8A): Id para RefreshToken.UserDeviceId, PublicId para `did`.</summary>
    private sealed record DeviceBinding(int UserDeviceId, Guid PublicId, int SessionMinutes);

    private async Task<TokenPairDto> IssueAsync(ApplicationUser user, int tenantId, string? kind, string? deviceInfo, DateTime? aal2At, CancellationToken ct, DeviceBinding? device = null, int? portalClientId = null, bool driverApp = false)
    {
        var t = await db.Tenants.AsNoTracking().IgnoreQueryFilters().FirstAsync(x => x.TenantId == tenantId, ct);
        var raw = JwtTokenService.NewRefreshToken();
        var rt = new RefreshToken
        {
            UserId = user.Id, TenantId = tenantId, TokenHash = JwtTokenService.HashToken(raw), DeviceInfo = deviceInfo is { Length: > 200 } d ? d[..200] : deviceInfo,
            IssuedAtUtc = DateTime.UtcNow, ExpiresAtUtc = DateTime.UtcNow.AddMinutes(device?.SessionMinutes ?? (driverApp ? await DriverSessionMinutesAsync(user.Id, ct) : SessionRules.Minutes(t.SessionMinutes))), Aal2VerifiedAtUtc = aal2At,   // 2026-10-12: la duración es en minutos
            IpAddress = RequestIp(), PortalClientId = portalClientId, IsDriverApp = driverApp,
        };
        // Si UserManager dejó al usuario marcado como modificado (ResetAccessFailedCount que perdió la carrera con un intento
        // fallido concurrente: Identity no lanza, devuelve un IdentityResult fallido), se recarga para no arrastrar ese
        // ConcurrencyStamp viejo al guardar la sesión.
        var userEntry = db.Entry(user);
        if (userEntry.State == EntityState.Modified) await userEntry.ReloadAsync(ct);
        db.SuppressAudit = true;
        db.RefreshTokens.Add(rt);
        if (device is not null) SetTokenDevice(rt, device.UserDeviceId);
        await db.SaveChangesAsync(ct);
        db.SuppressAudit = false;
        await RevokeSupersededSessionsAsync(rt, ct);
        // LastLoginUtc se escribe con un UPDATE dirigido a la columna, sin pasar por el ConcurrencyStamp de Identity: guardar
        // el usuario completo fallaba con 500 (DbUpdateConcurrencyException) cuando otra petición cambiaba la fila en el mismo
        // instante (un intento con contraseña incorrecta del mismo usuario, activar MFA, cambiar la contraseña), y además
        // pisaba ese cambio con los valores leídos antes.
        var now = DateTime.UtcNow;
        await db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.LastLoginUtc, now), ct);
        user.LastLoginUtc = now;
        // Mensajes bilingües (2026-12-02): la persona siempre tiene idioma; si un dato inconsistente la dejara sin él, se repara (compañía → petición → «es»).
        var preferredLang = await PreferredLanguageService.EnsureAsync(db, tenant, user, tenantId, ct);
        var (access, exp) = CreateAccess(user, tenantId, rt.RefreshTokenId, kind, aal2At, device?.PublicId, portalClientId, await PortalLocationOfAsync(user.Id, portalClientId, ct));
        return new TokenPairDto(access, exp, raw, rt.ExpiresAtUtc, tenantId, preferredLang);
    }

    /// <summary>
    /// 2026-10-12 — una sola sesión por persona y navegador: al iniciar sesión se cierran las sesiones anteriores de la MISMA persona, en la misma compañía, con el mismo navegador/sistema
    /// (<c>DeviceInfo</c>), la misma IP y el mismo aparato (o ninguno). Antes cada inicio de sesión dejaba la anterior viva hasta que vencía (y «Sesiones activas» se llenaba). No toca las
    /// sesiones de otras personas, de otro navegador, de otra IP ni las de aparato de otro aparato; la renovación (refresh) no pasa por aquí.
    /// </summary>
    private async Task RevokeSupersededSessionsAsync(RefreshToken current, CancellationToken ct)
    {
        if (sessionOptions?.Value.SingleSessionPerBrowser == false) return;   // Auth:Sessions:SingleSessionPerBrowser=false (solo recorridos de prueba en paralelo con la misma persona)
        if (string.IsNullOrWhiteSpace(current.DeviceInfo)) return;   // sin navegador identificado no se adivina cuál es «la misma»
        var now = DateTime.UtcNow;
        var old = await db.RefreshTokens.IgnoreQueryFilters()
            .Where(x => x.UserId == current.UserId && x.TenantId == current.TenantId && x.RefreshTokenId != current.RefreshTokenId
                        && x.RevokedAtUtc == null && x.ExpiresAtUtc > now && x.DeviceInfo == current.DeviceInfo
                        && x.IpAddress == current.IpAddress && x.UserDeviceId == current.UserDeviceId)
            .ToListAsync(ct);
        if (old.Count == 0) return;
        foreach (var t in old) t.RevokedAtUtc = now;
        db.SuppressAudit = true;
        await db.SaveChangesAsync(ct);
        db.SuppressAudit = false;
        await security.WriteAsync(SecurityEventTypes.TokenRevoked, SecurityOutcomes.Success, current.UserId, current.TenantId, new { reason = "session_replaced", count = old.Count }, ct);
    }

    // ---------------- Login por aparato (Lote 8A) ----------------

    /// <summary>
    /// Aparato registrado + secreto + usuario + PIN → par de tokens de sesión de aparato. El usuario debe ser interno,
    /// activo, con membresía ACTIVE en la compañía del aparato y con inventory.view (los mismos de /auth/device/users).
    /// Aparato inválido → 401 'El aparato no está registrado o fue desactivado.'; PIN incorrecto → 401 'PIN incorrecto.'
    /// (cuenta el intento); bloqueado → 423 'PIN bloqueado por 15 minutos.'. Escribe SecurityEvent LOGIN (stage = device).
    /// </summary>
    public async Task<TokenPairDto> DeviceLoginAsync(DeviceLoginRequest req, CancellationToken ct)
    {
        var device = await devices.AuthenticateAsync(req.DevicePublicId, req.DeviceSecret, "login", ct);
        var tenantId = device.TenantId;
        // Sin el usuario de un bearer ajeno que venga en la petición (flujo anónimo del aparato).
        using var scope = ((TenantContext)tenant).AsAnonymous(tenantId);

        var user = req.UserId > 0 ? await users.FindByIdAsync(req.UserId.ToString()) : null;
        var kind = user?.UserKindLookupId is null ? UserKinds.Internal : (await lookups.GetAsync(user.UserKindLookupId.Value, ct))?.InternalCode ?? UserKinds.Internal;
        // El admin de plataforma nunca entra por aparato (sin contraseña ni MFA abriría todas las compañías).
        if (user is null || !user.IsActive || user.IsPlatformAdmin || kind == UserKinds.Portal || kind == UserKinds.Service || !(await ActiveMembershipsAsync(user, ct)).Any(m => m.TenantId == tenantId))
        {
            // Sin enumeración de usuarios: el mismo 401 que un PIN incorrecto. El evento va a la bitácora de la compañía del
            // aparato: solo se liga al usuario si es (o fue) miembro de ella; si no, userId null (como el login con
            // contraseña) para que esa bitácora no revele el nombre o el correo de usuarios de otras compañías.
            var attributable = user is not null && !user.IsPlatformAdmin && await db.UserTenants.AsNoTracking().IgnoreQueryFilters()
                .AnyAsync(m => m.UserId == user.Id && m.TenantId == tenantId, ct);
            await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Failure, attributable ? user!.Id : null, tenantId,
                new { stage = "device", device = device.Code, reason = "user", requestedUserId = req.UserId }, ct);
            throw new UnauthorizedException(PinService.WrongPinMessage);
        }

        await pins.VerifyForLoginAsync(user, tenantId, req.Pin, device.Code, ct);

        // Primer ingreso pendiente: primero en la web (correo, contraseña y MFA); el PIN no lo salta.
        if (OnboardingPending(user, await ConfirmedTotpAsync(user.Id, ct) is not null))
        {
            await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Blocked, user.Id, tenantId, new { stage = "device", device = device.Code, onboarding = "required" }, ct);
            throw new ForbiddenException(OnboardingDeviceMessage);
        }

        if (!user.IsPlatformAdmin && !(await permissions.GetEffectivePermissionsAsync(user.Id, tenantId, ct)).Contains(PermissionCatalog.InventoryView))
        {
            await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Blocked, user.Id, tenantId, new { stage = "device", device = device.Code, permission = PermissionCatalog.InventoryView }, ct);
            throw new ForbiddenException($"Falta el permiso '{PermissionCatalog.InventoryView}'.");
        }

        // El aparato se toca ANTES de emitir: si el touch fallara no quedaría un refresh token emitido que nadie recibió.
        await devices.TouchAsync(device, user.Id, null, ct);
        var binding = new DeviceBinding(device.UserDeviceId, device.PublicId, await devices.SessionMinutesAsync(tenantId, ct));
        var pair = await IssueAsync(user, tenantId, kind, DeviceInfoOf(device), aal2At: null, ct, binding);
        await security.WriteAsync(SecurityEventTypes.Login, SecurityOutcomes.Success, user.Id, tenantId, new { stage = "device", device = device.Code }, ct);
        return pair;
    }

    private static string DeviceInfoOf(UserDevice device)
        => string.IsNullOrWhiteSpace(device.Model) ? $"Aparato {device.Code}" : $"Aparato {device.Code} · {device.Model}";

    /// <summary>RefreshToken.UserDeviceId: la sesión queda ligada al aparato (desactivarlo la revoca).</summary>
    private static void SetTokenDevice(RefreshToken rt, int? userDeviceId) => rt.UserDeviceId = userDeviceId;

    /// <summary>Lote F10: IP de la petición para la sesión (Seguridad y auditoría → Sesiones), recortada a la columna (45).</summary>
    private string? RequestIp() => tenant.IpAddress is { Length: > 45 } ip ? ip[..45] : tenant.IpAddress;

    private static int? TokenDevice(RefreshToken rt) => rt.UserDeviceId;

    /// <summary>
    /// Aparato de una sesión: null si no es de aparato; 401 (y revoca la sesión) si el aparato ya no sirve: inactivo, de
    /// otra compañía, o su compañía inactiva o sin el módulo WMS_LOTSERIAL (la misma condición que device/login).
    /// </summary>
    private async Task<UserDevice?> SessionDeviceAsync(RefreshToken rt, CancellationToken ct)
    {
        if (TokenDevice(rt) is not int deviceId) return null;
        var device = await devices.FindByIdAsync(deviceId, ct);
        var deviceOk = device is not null && device.IsActive && device.TenantId == rt.TenantId;
        if (deviceOk && await devices.TenantUsableAsync(rt.TenantId, ct)) return device;
        await RevokeAsync(rt, null, ct);
        await security.WriteAsync(SecurityEventTypes.TokenRevoked, SecurityOutcomes.Blocked, rt.UserId, rt.TenantId,
            new { reason = deviceOk ? "tenant_unusable" : "device_inactive", device = device?.Code }, ct);
        throw new UnauthorizedException(DeviceService.InvalidDeviceMessage);
    }

    /// <summary>
    /// Access token del usuario; en sesiones de aparato agrega el claim `did`. Se firma con la misma llave, emisor,
    /// audiencia y vigencia que JwtTokenService (se re-firma su token con el claim extra para no duplicar la lista de claims).
    /// </summary>
    private (string Token, DateTime ExpiresAtUtc) CreateAccess(ApplicationUser user, int tenantId, long sessionId, string? kind, DateTime? aal2At, Guid? devicePublicId, int? portalClientId = null, int? portalLocationId = null)
    {
        var (token, exp) = jwt.CreateAccessToken(user, tenantId, sessionId, kind, aal2At, portalClientId, portalLocationId);
        if (devicePublicId is not Guid did) return (token, exp);
        var handler = new JwtSecurityTokenHandler();
        var parsed = handler.ReadJwtToken(token);
        var registered = new HashSet<string>(StringComparer.Ordinal)
            { JwtRegisteredClaimNames.Iss, JwtRegisteredClaimNames.Aud, JwtRegisteredClaimNames.Exp, JwtRegisteredClaimNames.Nbf, JwtRegisteredClaimNames.Iat };
        var claims = parsed.Claims.Where(c => !registered.Contains(c.Type)).Select(c => new Claim(c.Type, c.Value)).ToList();
        claims.Add(new Claim(DeviceClaims.DeviceId, did.ToString()));
        // Se conserva el `iat` del token original (numérico): OnTokenValidated lo compara con el sello de sesiones del aparato.
        claims.Add(JwtTokenService.IssuedAtClaim(parsed.IssuedAt));
        var signed = new JwtSecurityToken(parsed.Issuer, parsed.Audiences.FirstOrDefault(), claims, parsed.ValidFrom, parsed.ValidTo,
            new SigningCredentials(jwt.SigningKey, SecurityAlgorithms.HmacSha256));
        return (handler.WriteToken(signed), exp);
    }

    // ---------------- Refresh / logout / switch ----------------

    public async Task<TokenPairDto> RefreshAsync(string refreshToken, string? deviceInfo, CancellationToken ct)
    {
        var rt = await FindActiveAsync(refreshToken, ct);
        var user = await users.FindByIdAsync(rt.UserId.ToString());
        // Sesión de aparato (Lote 8A): se revalida lo mismo que exige device/login (usuario activo, membresía ACTIVE en la
        // compañía y inventory.view); si ya no se cumple, la sesión se revoca y el refresh da 401 como un token inválido.
        if (TokenDevice(rt) is not null) await EnsureDeviceUserStillValidAsync(rt, user, ct);
        if (user is null || !user.IsActive) throw new UnauthorizedException();
        // Usuario de PORTAL (Lote 101): no tiene membresías; la sesión vale mientras siga teniendo acceso ACTIVO al cliente con el que entró.
        if (rt.PortalClientId is not null) await EnsurePortalSessionStillValidAsync(rt, ct);
        else
        {
            var memberships = await ActiveMembershipsAsync(user, ct);
            if (!memberships.Any(m => m.TenantId == rt.TenantId)) { await RevokeAsync(rt, null, ct); throw new ForbiddenException("La membresía ya no está activa."); }
        }
        // Sesión de aparato (Lote 8A): el aparato debe seguir activo; la vigencia se renueva (DeviceSessionDays desde hoy).
        var device = await SessionDeviceAsync(rt, ct);
        // PIN impuesto por otro (Lote 8A): si quien lo asignó ya no cubre los permisos actuales del usuario, la sesión de
        // aparato no se renueva con esos permisos: se revoca (401) y el usuario debe definir su propio PIN en Mi cuenta.
        if (device is not null && !await pins.AssignerStillCoversAsync(rt.UserId, rt.TenantId, ct))
        {
            await RevokeAsync(rt, null, ct);
            await security.WriteAsync(SecurityEventTypes.TokenRevoked, SecurityOutcomes.Blocked, rt.UserId, rt.TenantId,
                new { reason = "pin_assigner_lower_privileges", device = device.Code }, ct);
            throw new UnauthorizedException(PinService.AssignerLowerPrivilegesMessage);
        }
        var expires = device is null ? rt.ExpiresAtUtc : DateTime.UtcNow.AddMinutes(await devices.SessionMinutesAsync(rt.TenantId, ct));

        // Rotación: el token usado se revoca y apunta al nuevo
        var raw = JwtTokenService.NewRefreshToken();
        var next = new RefreshToken
        {
            UserId = rt.UserId, TenantId = rt.TenantId, TokenHash = JwtTokenService.HashToken(raw),
            DeviceInfo = device is null ? deviceInfo ?? rt.DeviceInfo : rt.DeviceInfo,
            IssuedAtUtc = DateTime.UtcNow, ExpiresAtUtc = expires, Aal2VerifiedAtUtc = rt.Aal2VerifiedAtUtc,
            IpAddress = RequestIp() ?? rt.IpAddress, PortalClientId = rt.PortalClientId, IsDriverApp = rt.IsDriverApp,
        };
        db.SuppressAudit = true;
        db.RefreshTokens.Add(next);
        if (device is not null) SetTokenDevice(next, device.UserDeviceId);
        rt.RevokedAtUtc = DateTime.UtcNow;
        rt.ReplacedByTokenHash = next.TokenHash;
        await db.SaveChangesAsync(ct);
        db.SuppressAudit = false;
        var kind = user.UserKindLookupId is null ? UserKinds.Internal : (await lookups.GetAsync(user.UserKindLookupId.Value, ct))?.InternalCode;
        var (access, exp) = CreateAccess(user, rt.TenantId, next.RefreshTokenId, kind, next.Aal2VerifiedAtUtc, device?.PublicId, rt.PortalClientId, await PortalLocationOfAsync(user.Id, rt.PortalClientId, ct));
        // Mensajes bilingües (2026-12-02): el idioma guardado (se repara igual que al iniciar sesión si un dato inconsistente lo dejara vacío).
        var preferredLang = await PreferredLanguageService.EnsureAsync(db, tenant, user, rt.TenantId, ct);
        return new TokenPairDto(access, exp, raw, next.ExpiresAtUtc, rt.TenantId, preferredLang);
    }

    /// <summary>
    /// Refresh de una sesión de aparato: el usuario sigue activo, con membresía activa en la compañía de la sesión y con
    /// inventory.view (la misma condición que device/login). Si no: revoca, TOKEN_REVOKED y 401 'Refresh token inválido.'.
    /// </summary>
    private async Task EnsureDeviceUserStillValidAsync(RefreshToken rt, ApplicationUser? user, CancellationToken ct)
    {
        string? reason = null;
        if (user is null || !user.IsActive) reason = "user_inactive";
        else if (!(await ActiveMembershipsAsync(user, ct)).Any(m => m.TenantId == rt.TenantId)) reason = "membership_inactive";
        else if (!user.IsPlatformAdmin && !(await permissions.GetEffectivePermissionsAsync(user.Id, rt.TenantId, ct)).Contains(PermissionCatalog.InventoryView))
            reason = "missing_inventory_view";
        if (reason is null) return;
        await RevokeAsync(rt, null, ct);
        await security.WriteAsync(SecurityEventTypes.TokenRevoked, SecurityOutcomes.Blocked, rt.UserId, rt.TenantId, new { reason }, ct);
        throw new UnauthorizedException("Refresh token inválido.");
    }

    public async Task LogoutAsync(string refreshToken, CancellationToken ct)
    {
        var rt = await db.RefreshTokens.IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TokenHash == JwtTokenService.HashToken(refreshToken), ct);
        if (rt is null) return;
        await RevokeAsync(rt, null, ct);
        await security.WriteAsync(SecurityEventTypes.Logout, SecurityOutcomes.Success, rt.UserId, rt.TenantId, null, ct);
    }

    /// <summary>Cierra todas las sesiones del usuario (todos los dispositivos y compañías) e invalida access tokens vivos.</summary>
    public async Task LogoutAllAsync(CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        var tokens = await db.RefreshTokens.IgnoreQueryFilters().Where(t => t.UserId == userId && t.RevokedAtUtc == null).ToListAsync(ct);
        foreach (var t in tokens) t.RevokedAtUtc = DateTime.UtcNow;
        var user = await users.FindByIdAsync(userId.ToString());
        if (user is not null) await users.UpdateSecurityStampAsync(user);
        db.SuppressAudit = true;
        await db.SaveChangesAsync(ct);
        db.SuppressAudit = false;
        await security.WriteAsync(SecurityEventTypes.TokenRevoked, SecurityOutcomes.Success, userId, tenant.TenantId, new { scope = "all", count = tokens.Count }, ct);
    }

    public async Task<TokenPairDto> SwitchTenantAsync(SwitchTenantRequest req, CancellationToken ct)
    {
        var rt = await FindActiveAsync(req.RefreshToken, ct);
        if (TokenDevice(rt) is not null) throw new ForbiddenException("La sesión de un aparato no cambia de compañía.");
        var user = await users.FindByIdAsync(rt.UserId.ToString()) ?? throw new UnauthorizedException();
        // el administrador de la plataforma puede entrar también a una compañía desactivada (para volver a activarla)
        var memberships = await ActiveMembershipsAsync(user, ct, platformSeesInactive: true);
        if (!memberships.Any(m => m.TenantId == req.TenantId)) throw new ForbiddenException("No pertenece a esa compañía.");
        await RevokeAsync(rt, null, ct);
        var kind = user.UserKindLookupId is null ? UserKinds.Internal : (await lookups.GetAsync(user.UserKindLookupId.Value, ct))?.InternalCode;
        var pair = await IssueAsync(user, req.TenantId, kind, rt.DeviceInfo, rt.Aal2VerifiedAtUtc, ct);
        // 2026-11-11 (pedido de Luis): la última compañía en la que trabajó es la que se abre al volver a entrar (LoginTenantRules.Pick usa DefaultTenantId).
        // UPDATE dirigido, sin pasar por el ConcurrencyStamp de Identity (igual que LastLoginUtc).
        if (user.DefaultTenantId != req.TenantId)
        {
            var userId = user.Id;
            await db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(x => x.SetProperty(u => u.DefaultTenantId, req.TenantId), ct);
            user.DefaultTenantId = req.TenantId;
        }
        // El token viejo queda reemplazado por el nuevo: su reuso sí es señal de robo (igual que una rotación).
        rt.ReplacedByTokenHash = JwtTokenService.HashToken(pair.RefreshToken);
        db.SuppressAudit = true; await db.SaveChangesAsync(ct); db.SuppressAudit = false;
        await security.WriteAsync(SecurityEventTypes.TenantSwitch, SecurityOutcomes.Success, user.Id, req.TenantId, new { from = rt.TenantId }, ct);
        return pair;
    }

    private async Task<RefreshToken> FindActiveAsync(string refreshToken, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(refreshToken)) throw new UnauthorizedException("Refresh token inválido.");
        var hash = JwtTokenService.HashToken(refreshToken);
        var rt = await db.RefreshTokens.IgnoreQueryFilters().FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
        if (rt is null) throw new UnauthorizedException("Refresh token inválido.");
        if (rt.RevokedAtUtc is not null && rt.ReplacedByTokenHash is null)
        {
            // Revocado explícitamente (administrador, la persona, "cerrar las demás", logout, aparato desactivado): solo esa
            // sesión falla con 401; NO es señal de robo y las demás sesiones de la persona siguen vivas.
            throw new UnauthorizedException("Refresh token inválido.");
        }
        if (rt.RevokedAtUtc is not null)
        {
            // Reutilización de un token ya rotado (ReplacedByTokenHash lleno) = posible robo: se revoca toda la cadena del usuario.
            await security.WriteAsync(SecurityEventTypes.TokenRevoked, SecurityOutcomes.Blocked, rt.UserId, rt.TenantId, new { reason = "refresh_reuse" }, ct);
            var chain = await db.RefreshTokens.IgnoreQueryFilters().Where(t => t.UserId == rt.UserId && t.RevokedAtUtc == null).ToListAsync(ct);
            foreach (var t in chain) t.RevokedAtUtc = DateTime.UtcNow;
            db.SuppressAudit = true; await db.SaveChangesAsync(ct); db.SuppressAudit = false;
            throw new UnauthorizedException("Refresh token inválido.");
        }
        if (rt.ExpiresAtUtc <= DateTime.UtcNow) throw new UnauthorizedException("Sesión expirada.");
        return rt;
    }

    private async Task RevokeAsync(RefreshToken rt, string? replacedBy, CancellationToken ct)
    {
        rt.RevokedAtUtc = DateTime.UtcNow;
        rt.ReplacedByTokenHash = replacedBy;
        db.SuppressAudit = true;
        await db.SaveChangesAsync(ct);
        db.SuppressAudit = false;
    }

    // ---------------- Sesiones ----------------

    public async Task<IReadOnlyList<SessionDto>> GetSessionsAsync(long currentSessionId, CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        var list = await db.RefreshTokens.AsNoTracking().IgnoreQueryFilters()
            .Where(t => t.UserId == userId && t.RevokedAtUtc == null && t.ExpiresAtUtc > DateTime.UtcNow)
            .OrderByDescending(t => t.IssuedAtUtc).ToListAsync(ct);
        return list.Select(t => new SessionDto(t.RefreshTokenId, t.DeviceInfo, t.IssuedAtUtc, t.ExpiresAtUtc, t.Aal2VerifiedAtUtc, t.RefreshTokenId == currentSessionId)).ToList();
    }

    public async Task RevokeSessionAsync(long sessionId, long currentSessionId, CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        if (sessionId == currentSessionId) throw new ConflictException("La sesión actual no se revoca desde la lista; use logout.");
        var rt = await db.RefreshTokens.IgnoreQueryFilters().FirstOrDefaultAsync(t => t.RefreshTokenId == sessionId && t.UserId == userId, ct) ?? throw new NotFoundException("Sesión", sessionId);
        await RevokeAsync(rt, null, ct);
        await security.WriteAsync(SecurityEventTypes.TokenRevoked, SecurityOutcomes.Success, userId, tenant.TenantId, new { session = sessionId }, ct);
    }

    /// <summary>Admin: revocar todas las sesiones de otro usuario del tenant (requiere admin.users).</summary>
    public async Task RevokeUserSessionsAsync(int userId, CancellationToken ct)
    {
        await permissions.EnsureAsync(PermissionCatalog.AdminUsers, ct);
        var tokens = await db.RefreshTokens.IgnoreQueryFilters().Where(t => t.UserId == userId && t.TenantId == tenant.TenantId && t.RevokedAtUtc == null).ToListAsync(ct);
        foreach (var t in tokens) t.RevokedAtUtc = DateTime.UtcNow;
        var user = await users.FindByIdAsync(userId.ToString());
        if (user is not null) await users.UpdateSecurityStampAsync(user);
        db.SuppressAudit = true; await db.SaveChangesAsync(ct); db.SuppressAudit = false;
        await security.WriteAsync(SecurityEventTypes.TokenRevoked, SecurityOutcomes.Success, userId, tenant.TenantId, new { by = tenant.UserId, count = tokens.Count }, ct);
    }

    // ---------------- Step-up AAL2 ----------------

    public async Task<ReauthResultDto> ReauthAsync(long sessionId, ReauthRequest req, CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
        // Mismo bloqueo por cuenta que el login (5 fallos → 15 minutos): una sesión de aparato abierta solo con PIN llega aquí
        // y no debe poder adivinar la contraseña sin límite. Bloqueada → el mismo 401 (sin oráculo).
        if (await users.IsLockedOutAsync(user))
        {
            await security.WriteAsync(SecurityEventTypes.Lockout, SecurityOutcomes.Blocked, userId, tenant.TenantId, new { stage = "reauth" }, ct);
            throw new UnauthorizedException("Contraseña incorrecta.");
        }
        if (!await users.CheckPasswordAsync(user, req.Password ?? ""))
        {
            var lockMinutes = await RegisterFailureAsync(user, ct);
            var locked = lockMinutes is not null;
            await security.WriteAsync(locked ? SecurityEventTypes.Lockout : SecurityEventTypes.Reauth, locked ? SecurityOutcomes.Blocked : SecurityOutcomes.Failure,
                userId, tenant.TenantId, locked ? new { stage = "reauth", locked = true, minutes = lockMinutes } : null, ct);
            throw new UnauthorizedException("Contraseña incorrecta.");
        }
        await users.ResetAccessFailedCountAsync(user);
        if (await ConfirmedTotpAsync(userId, ct) is not null && !await VerifyCodeAsync(user, req.MfaCode, ct))
        {
            await security.WriteAsync(SecurityEventTypes.Reauth, SecurityOutcomes.Failure, userId, tenant.TenantId, new { reason = "mfa" }, ct);
            throw new UnauthorizedException("Código MFA inválido.");
        }
        var rt = await db.RefreshTokens.IgnoreQueryFilters().FirstOrDefaultAsync(t => t.RefreshTokenId == sessionId && t.UserId == userId && t.RevokedAtUtc == null, ct)
                 ?? throw new UnauthorizedException("Sesión inválida.");
        var device = await SessionDeviceAsync(rt, ct);
        rt.Aal2VerifiedAtUtc = DateTime.UtcNow;
        db.SuppressAudit = true; await db.SaveChangesAsync(ct); db.SuppressAudit = false;
        var kind = user.UserKindLookupId is null ? UserKinds.Internal : (await lookups.GetAsync(user.UserKindLookupId.Value, ct))?.InternalCode;
        var (access, exp) = CreateAccess(user, rt.TenantId, rt.RefreshTokenId, kind, rt.Aal2VerifiedAtUtc, device?.PublicId, rt.PortalClientId, await PortalLocationOfAsync(userId, rt.PortalClientId, ct));   // Lote 117: la sesión del portal conserva su cliente y su consignatario
        await security.WriteAsync(SecurityEventTypes.Reauth, SecurityOutcomes.Success, userId, tenant.TenantId, null, ct);
        return new ReauthResultDto(access, exp, rt.Aal2VerifiedAtUtc.Value);
    }

    // ---------------- Contraseña ----------------

    public async Task ChangePasswordAsync(ChangePasswordRequest req, long currentSessionId, CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
        if (await breachChecker.IsBreachedAsync(req.NewPassword ?? "", ct)) throw new ValidationException("newPassword", "Esta contraseña aparece en brechas conocidas; elija otra.");
        // Mismo bloqueo por cuenta que el login: con la cuenta bloqueada responde igual que una contraseña actual incorrecta
        // (sin oráculo) y la contraseña actual equivocada cuenta un intento (una sesión de aparato abierta con PIN llega aquí).
        if (await users.IsLockedOutAsync(user))
        {
            await security.WriteAsync(SecurityEventTypes.Lockout, SecurityOutcomes.Blocked, userId, tenant.TenantId, new { stage = "password_change" }, ct);
            throw new ValidationException("newPassword", users.ErrorDescriber.PasswordMismatch().Description);
        }
        var result = await users.ChangePasswordAsync(user, req.CurrentPassword ?? "", req.NewPassword ?? "");
        if (!result.Succeeded)
        {
            if (result.Errors.Any(e => e.Code == nameof(IdentityErrorDescriber.PasswordMismatch)))
            {
                var pwLock = await RegisterFailureAsync(user, ct);
                if (pwLock is not null)
                    await security.WriteAsync(SecurityEventTypes.Lockout, SecurityOutcomes.Blocked, userId, tenant.TenantId, new { stage = "password_change", locked = true, minutes = pwLock }, ct);
            }
            await security.WriteAsync(SecurityEventTypes.PasswordChange, SecurityOutcomes.Failure, userId, tenant.TenantId, new { errors = result.Errors.Select(e => e.Code) }, ct);
            throw new ValidationException("newPassword", string.Join(" ", result.Errors.Select(e => e.Description)));
        }
        await users.ResetAccessFailedCountAsync(user);
        // Cambio de contraseña: se cierran las demás sesiones (Identity ya rotó el SecurityStamp).
        var others = await db.RefreshTokens.IgnoreQueryFilters().Where(t => t.UserId == userId && t.RevokedAtUtc == null && t.RefreshTokenId != currentSessionId).ToListAsync(ct);
        foreach (var t in others) t.RevokedAtUtc = DateTime.UtcNow;
        db.SuppressAudit = true; await db.SaveChangesAsync(ct); db.SuppressAudit = false;
        await security.WriteAsync(SecurityEventTypes.PasswordChange, SecurityOutcomes.Success, userId, tenant.TenantId, null, ct);
        if (trustedBrowsers is not null) await trustedBrowsers.RevokeAllAsync(userId, ct);   // Lote 100: con otra contraseña, las computadoras de confianza vuelven a confirmarse
    }

    // ---------------- MFA (TOTP + recuperación) ----------------

    public async Task<MfaEnrollResultDto> EnrollTotpAsync(int userId, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
        var typeId = await lookups.GetIdAsync(LookupDomains.MfaFactorType, MfaFactorTypes.Totp, ct);
        var secret = TotpService.GenerateSecret();
        var factor = await db.UserMfaFactors.FirstOrDefaultAsync(f => f.UserId == userId && f.FactorTypeLookupId == typeId, ct);
        if (factor is null) { factor = new UserMfaFactor { UserId = userId, FactorTypeLookupId = typeId }; db.UserMfaFactors.Add(factor); }
        else if (factor.IsConfirmed && factor.IsActive) throw new ConflictException("TOTP ya está enrolado y confirmado; desactívelo primero (requiere AAL2).");
        factor.SecretEnc = _protector.Protect(secret);
        factor.IsConfirmed = false; factor.ConfirmedAtUtc = null; factor.IsActive = true;
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.Mfa, SecurityOutcomes.Success, userId, tenant.TenantId, new { action = "enroll_started" }, ct);
        return new MfaEnrollResultDto(TotpService.Base32Encode(secret), TotpService.BuildOtpAuthUri("Teikem", user.Email ?? user.UserName ?? userId.ToString(), secret), DevMfaCodeOf(secret));
    }

    public async Task<MfaConfirmResultDto> ConfirmTotpAsync(int userId, MfaConfirmRequest req, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
        var typeId = await lookups.GetIdAsync(LookupDomains.MfaFactorType, MfaFactorTypes.Totp, ct);
        var factor = await db.UserMfaFactors.FirstOrDefaultAsync(f => f.UserId == userId && f.FactorTypeLookupId == typeId && f.IsActive, ct)
                     ?? throw new ConflictException("Primero inicie el enrolamiento TOTP.");
        var secret = _protector.Unprotect(factor.SecretEnc!);
        if (!TotpService.Verify(secret, req.Code))
        {
            await security.WriteAsync(SecurityEventTypes.Mfa, SecurityOutcomes.Failure, userId, tenant.TenantId, new { action = "confirm" }, ct);
            throw new ValidationException("code", "Código inválido.");
        }
        factor.IsConfirmed = true; factor.ConfirmedAtUtc = DateTime.UtcNow;
        user.TwoFactorEnabled = true;
        await users.UpdateAsync(user);
        var codes = TotpService.GenerateRecoveryCodes();
        db.MfaRecoveryCodes.RemoveRange(db.MfaRecoveryCodes.Where(c => c.UserId == userId));
        foreach (var c in codes) db.MfaRecoveryCodes.Add(new MfaRecoveryCode { UserId = userId, CodeHash = TotpService.Hash(c) });
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.Mfa, SecurityOutcomes.Success, userId, tenant.TenantId, new { action = "enrolled" }, ct);
        return new MfaConfirmResultDto(codes);
    }

    public const string NoMfaForRecoveryCodesMessage = "Active primero la verificación en dos pasos.";

    /// <summary>
    /// 2026-10-01: el usuario genera códigos de recuperación nuevos (perdió los anteriores o sospecha que alguien los vio). Exige
    /// MFA confirmado; los anteriores dejan de servir (también los no usados).
    /// </summary>
    public async Task<MfaConfirmResultDto> RegenerateRecoveryCodesAsync(CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        if (await ConfirmedTotpAsync(userId, ct) is null) throw new ConflictException(NoMfaForRecoveryCodesMessage);
        var codes = TotpService.GenerateRecoveryCodes();
        db.MfaRecoveryCodes.RemoveRange(db.MfaRecoveryCodes.Where(c => c.UserId == userId));
        foreach (var c in codes) db.MfaRecoveryCodes.Add(new MfaRecoveryCode { UserId = userId, CodeHash = TotpService.Hash(c) });
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.Mfa, SecurityOutcomes.Success, userId, tenant.TenantId, new { action = "recovery_codes_regenerated" }, ct);
        return new MfaConfirmResultDto(codes);
    }

    public async Task DisableTotpAsync(CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
        await DisableTotpCoreAsync(user, ct);
    }

    /// <summary>
    /// Lote F8a: un administrador (admin.users) resetea el MFA de otro usuario de la compañía activa que perdió su
    /// dispositivo — le quita el TOTP confirmado y sus códigos de recuperación; en su próximo login (si sigue exigido,
    /// por la compañía o por su propia membresía) vuelve a enrolar uno nuevo desde cero.
    /// </summary>
    public async Task AdminResetMfaAsync(int userId, CancellationToken ct)
    {
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        if (!await db.UserTenants.AnyAsync(m => m.UserId == userId && m.TenantId == tenantId, ct)) throw new NotFoundException("Usuario", userId);
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new NotFoundException("Usuario", userId);
        await DisableTotpCoreAsync(user, ct);
        // 2026-10-01: aviso al usuario (no da acceso; si no lo pidió él, se entera). Un fallo del correo no deshace el reinicio.
        if (!string.IsNullOrWhiteSpace(user.Email))
        {
            var company = await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.TenantId == tenantId).Select(t => t.Name).FirstOrDefaultAsync(ct);
            // Mensajes bilingües F2 (§6.4 regla 4): lo dispara un administrador → el idioma del DESTINATARIO (su preferencia o la de la compañía), nunca el de quien lo reinicia.
            var lang = await Languages.ForAuthEmailAsync(AuthEmailRequester.Other, user.Id, tenantId, ct: ct);
            var (subject, html) = AuthEmails.MfaReset(AuthEmails.IsEnglish(lang), company);
            try { await email.SendAsync(user.Email, user.FullName, subject, html, ct, company); }
            catch (Exception ex) when (ex is not OperationCanceledException) { /* el reinicio ya quedó; el log del proveedor registra el fallo */ }
        }
    }

    private async Task DisableTotpCoreAsync(ApplicationUser user, CancellationToken ct)
    {
        var factors = await db.UserMfaFactors.Where(f => f.UserId == user.Id).ToListAsync(ct);
        foreach (var f in factors) { f.IsActive = false; f.IsConfirmed = false; }
        db.MfaRecoveryCodes.RemoveRange(db.MfaRecoveryCodes.Where(c => c.UserId == user.Id));
        user.TwoFactorEnabled = false;
        await users.UpdateAsync(user);
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.Mfa, SecurityOutcomes.Success, user.Id, tenant.TenantId, new { action = "disabled" }, ct);
    }

    /// <summary>
    /// 2026-10-22 (Luis): SOLO en Development, el código TOTP vigente se devuelve junto con el paso del MFA para mostrarlo en pantalla y no abrir el autenticador al desarrollar.
    /// En cualquier otro ambiente (staging, producción) siempre es null, y sin ambiente conocido también.
    /// </summary>
    private string? DevMfaCodeOf(UserMfaFactor? factor)
        => hostEnvironment?.EnvironmentName == Microsoft.Extensions.Hosting.Environments.Development && factor?.SecretEnc is not null && TryUnprotectSecret(factor.SecretEnc, out var secret) ? DevMfaCodeOf(secret) : null;

    private string? DevMfaCodeOf(byte[] secret)
        => hostEnvironment?.EnvironmentName == Microsoft.Extensions.Hosting.Environments.Development ? TotpService.ComputeCode(secret, DateTimeOffset.UtcNow.ToUnixTimeSeconds()) : null;

    private async Task<UserMfaFactor?> ConfirmedTotpAsync(int userId, CancellationToken ct)
    {
        var typeId = await lookups.GetIdAsync(LookupDomains.MfaFactorType, MfaFactorTypes.Totp, ct);
        return await db.UserMfaFactors.AsNoTracking().FirstOrDefaultAsync(f => f.UserId == userId && f.FactorTypeLookupId == typeId && f.IsActive && f.IsConfirmed, ct);
    }

    /// <summary>
    /// Descifra el secreto TOTP. Si la llave que lo cifró ya no existe (p. ej. se perdió al reiniciar el servidor), devuelve false en vez de
    /// lanzar: el código de la app no sirve, pero un código de recuperación sí, y un administrador puede reiniciar el MFA.
    /// </summary>
    private bool TryUnprotectSecret(byte[] encrypted, out byte[] secret)
    {
        try { secret = _protector.Unprotect(encrypted); return true; }
        catch (System.Security.Cryptography.CryptographicException) { secret = []; return false; }
    }

    private async Task<bool> VerifyCodeAsync(ApplicationUser user, string? code, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(code)) return false;
        var factor = await ConfirmedTotpAsync(user.Id, ct);
        if (factor?.SecretEnc is not null && TryUnprotectSecret(factor.SecretEnc, out var secret) && TotpService.Verify(secret, code)) return true;
        // Código de recuperación (un solo uso)
        var hash = TotpService.Hash(code.Trim().ToLowerInvariant());
        var rc = await db.MfaRecoveryCodes.FirstOrDefaultAsync(c => c.UserId == user.Id && c.CodeHash == hash && c.UsedAtUtc == null, ct);
        if (rc is null) return false;
        rc.UsedAtUtc = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.Mfa, SecurityOutcomes.Success, user.Id, tenant.TenantId, new { action = "recovery_code_used" }, ct);
        return true;
    }
}

/// <summary>Opciones de sesión (<c>Auth:Sessions</c>). Por omisión una sola sesión por persona y navegador; apagarlo es solo para recorridos de prueba que entran en paralelo con la misma persona.</summary>
public sealed class SessionOptions
{
    public bool SingleSessionPerBrowser { get; set; } = true;
}
