using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Security;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Exceptions;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 261 — lo que la confirmación del envío del pedido (SalesDraftService) necesita de la autenticación, sin duplicar sus reglas: la contraseña con el MISMO bloqueo por
/// cuenta que /auth/reauth, la MISMA elegibilidad de la red de confianza que el inicio de sesión y saber si la persona tiene MFA confirmado.
/// </summary>
public sealed partial class AuthService
{
    /// <summary>
    /// La contraseña de la reautenticación: con la cuenta bloqueada o la contraseña equivocada, 401 «Contraseña incorrecta.» (sin oráculo); el fallo cuenta para el
    /// bloqueo (5 fallos → 15 minutos) y queda en la bitácora. La buena reinicia el contador. Lo usan ReauthAsync y el envío del pedido desde la red de confianza.
    /// </summary>
    private async Task CheckReauthPasswordAsync(ApplicationUser user, string? password, CancellationToken ct)
    {
        // Mismo bloqueo por cuenta que el login (5 fallos → 15 minutos): una sesión de aparato abierta solo con PIN llega aquí
        // y no debe poder adivinar la contraseña sin límite. Bloqueada → el mismo 401 (sin oráculo).
        if (await users.IsLockedOutAsync(user))
        {
            await security.WriteAsync(SecurityEventTypes.Lockout, SecurityOutcomes.Blocked, user.Id, tenant.TenantId, new { stage = "reauth" }, ct);
            throw new UnauthorizedException("Contraseña incorrecta.");
        }
        if (!await users.CheckPasswordAsync(user, password ?? ""))
        {
            var lockMinutes = await RegisterFailureAsync(user, ct);
            var locked = lockMinutes is not null;
            await security.WriteAsync(locked ? SecurityEventTypes.Lockout : SecurityEventTypes.Reauth, locked ? SecurityOutcomes.Blocked : SecurityOutcomes.Failure,
                user.Id, tenant.TenantId, locked ? new { stage = "reauth", locked = true, minutes = lockMinutes } : null, ct);
            throw new UnauthorizedException("Contraseña incorrecta.");
        }
        await users.ResetAccessFailedCountAsync(user);
    }

    /// <summary>
    /// Lote 261 (modo TRUSTED_NETWORK): solo la contraseña del propio usuario, con el mismo bloqueo y la misma bitácora que /auth/reauth. NO renueva la verificación AAL2
    /// de la sesión (no hubo código MFA): las acciones sensibles ([RequireAal2]) y la huella siguen pidiendo una verificación completa.
    /// </summary>
    public async Task ReauthPasswordOnlyAsync(string? password, CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
        await CheckReauthPasswordAsync(user, password, ct);
    }

    /// <summary>Lote 261: ¿está encendida en el servidor la red de confianza (Auth:TrustedNetworks:Enabled)? Sin el servicio registrado, false.</summary>
    public bool TrustedNetworkFeatureEnabled => trustedNetworks?.FeatureEnabled ?? false;

    /// <summary>¿Tiene la persona un TOTP confirmado y activo? (lo que decide si la reautenticación le pide el código).</summary>
    public async Task<bool> HasConfirmedMfaAsync(int userId, CancellationToken ct) => await ConfirmedTotpAsync(userId, ct) is not null;

    /// <summary>
    /// Lote 271 — ¿exige MFA la compañía activa (Tenant.MfaRequired) o la membresía de la persona en ella (UserTenant.MfaRequired; como en el inicio de sesión, la marca de
    /// la membresía no cuenta para el administrador de plataforma)? Con false, el envío del pedido con PASSWORD pide solo la contraseña.
    /// </summary>
    public async Task<bool> SalesSubmitMfaRequiredAsync(CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        if (await db.Tenants.AsNoTracking().IgnoreQueryFilters().AnyAsync(t => t.TenantId == tenantId && t.MfaRequired, ct)) return true;
        var platformAdmin = await db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.IsPlatformAdmin).FirstOrDefaultAsync(ct);
        return !platformAdmin && await db.UserTenants.AsNoTracking().IgnoreQueryFilters().AnyAsync(m => m.UserId == userId && m.TenantId == tenantId && m.MfaRequired, ct);
    }

    /// <summary>
    /// La red de confianza le salta el código MFA a esta persona en esta compañía, desde la IP de ESTA petición? La MISMA regla que el inicio de sesión
    /// (TrustedNetworkRules.MfaSkipEligible + TrustedNetworkService.MatchAsync, que devuelve null con la función apagada). Devuelve la entrada que coincidió o null.
    /// </summary>
    private async Task<TrustedNetworkMatch?> TrustedNetworkSkipAsync(ApplicationUser user, int tenantId, bool hasConfirmedMfa, bool membershipMfaRequired, bool driverAnyMfa,
        CancellationToken ct)
        => trustedNetworks is not null && TrustedNetworkRules.MfaSkipEligible(hasConfirmedMfa, user.IsPlatformAdmin, membershipMfaRequired, driverAnyMfa)
            ? await trustedNetworks.MatchAsync(tenantId, tenant.IpAddress, ct)
            : null;

    /// <summary>App móvil (Lote 213): ¿ALGUNA de las compañías de la app le exige el MFA a la persona (la compañía entera o su membresía)? Nunca para el administrador de plataforma.</summary>
    private async Task<bool> DriverAnyMfaAsync(ApplicationUser user, IReadOnlyCollection<int> driverTenants, CancellationToken ct)
        => user.IsPlatformAdmin == false
           && (await db.Tenants.AsNoTracking().IgnoreQueryFilters().AnyAsync(x => driverTenants.Contains(x.TenantId) && x.IsActive && x.MfaRequired, ct)
               || await db.UserTenants.AsNoTracking().IgnoreQueryFilters().AnyAsync(m => m.UserId == user.Id && driverTenants.Contains(m.TenantId) && m.MfaRequired, ct));

    /// <summary>
    /// Lote 261 — el envío del pedido en TRUSTED_NETWORK: ¿se salta el código MFA desde la IP de esta petición? Se evalúa como en el inicio de sesión: la persona de la
    /// sesión, su membresía en la compañía activa («siempre MFA»), si tiene MFA confirmado y, si la sesión es de la app móvil, si alguna de sus compañías le exige el MFA.
    /// </summary>
    public async Task<TrustedNetworkMatch?> SalesSubmitTrustedNetworkAsync(long sessionId, CancellationToken ct)
    {
        if (trustedNetworks is null || !trustedNetworks.FeatureEnabled) return null;
        var userId = ((TenantContext)tenant).RequireUserId();
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new UnauthorizedException();
        var hasTotp = await ConfirmedTotpAsync(userId, ct) is not null;
        var membershipMfaRequired = !user.IsPlatformAdmin && await db.UserTenants.AsNoTracking().IgnoreQueryFilters()
            .AnyAsync(m => m.UserId == userId && m.TenantId == tenantId && m.MfaRequired, ct);
        var driverAnyMfa = false;
        var isAppSession = sessionId > 0 && await db.RefreshTokens.AsNoTracking().IgnoreQueryFilters()
            .AnyAsync(t => t.RefreshTokenId == sessionId && t.UserId == userId && t.IsDriverApp, ct);
        if (isAppSession)
        {
            var driverTenants = (await MobileTenantsAsync(user, await ActiveMembershipsAsync(user, ct), ct)).Select(x => x.TenantId).ToList();
            driverAnyMfa = await DriverAnyMfaAsync(user, driverTenants, ct);
        }
        return await TrustedNetworkSkipAsync(user, tenantId, hasTotp, membershipMfaRequired, driverAnyMfa, ct);
    }
}
