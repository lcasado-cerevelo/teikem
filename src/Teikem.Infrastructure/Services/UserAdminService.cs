using System.Security.Cryptography;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Entities;
using Teikem.Domain.Constants;
using Teikem.Domain.Identity;
using Teikem.Domain.Security;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Localization;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>Pantalla "Roles y usuarios": usuarios del tenant, sus roles, permisos extra, membresía y alcance de datos; y /me.</summary>
public sealed class UserAdminService(TeikemDbContext db, UserManager<ApplicationUser> users, ITenantContext tenant, ILookupCache lookups, PermissionService permissions, ModuleService modules, ISecurityEventWriter security)
{
    /// <summary>Mensaje del 409 al dar de alta como interno un correo que ya es de portal (espejo del 409 de PortalUserService).</summary>
    public const string PortalAccountMessage = "Ese correo ya pertenece a un usuario de portal; un usuario de portal no puede ser a la vez usuario interno.";

    public async Task<IReadOnlyList<UserSummaryDto>> GetUsersAsync(CancellationToken ct)
    {
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        // Los usuarios de portal nunca son usuarios de la compañía (R39): aunque existiera una membresía espuria, no se listan.
        var memberships = await db.UserTenants.AsNoTracking().Include(m => m.User).ThenInclude(u => u!.UserKind).Include(m => m.Status)
            .Where(m => m.TenantId == tenantId && (m.User!.UserKind == null || m.User.UserKind.InternalCode != UserKinds.Portal)).ToListAsync(ct);
        var ids = memberships.Select(m => m.UserId).ToList();
        var roles = await db.AppUserRoles.AsNoTracking().Where(r => ids.Contains(r.UserId)).Select(r => new { r.UserId, r.Role!.Name }).ToListAsync(ct);
        var extras = await db.UserPermissions.AsNoTracking().Where(p => ids.Contains(p.UserId)).Select(p => new { p.UserId, p.Permission!.Code }).ToListAsync(ct);
        // Lote 8A: PIN de aparato definido en la compañía activa (UserPin lleva filtro de tenant).
        var withPin = (await db.Set<UserPin>().AsNoTracking().Where(p => ids.Contains(p.UserId)).Select(p => p.UserId).ToListAsync(ct)).ToHashSet();
        return memberships.OrderBy(m => m.User!.FullName).Select(m =>
        {
            var names = roles.Where(r => r.UserId == m.UserId).Select(r => r.Name).OrderBy(n => n).ToList();
            return new UserSummaryDto(m.UserId, m.User!.FullName, m.User.Email, m.User.UserKind?.InternalCode, m.User.IsActive,
                m.Status?.InternalCode ?? "", m.User.TwoFactorEnabled, m.User.LastLoginUtc, names,
                extras.Where(e => e.UserId == m.UserId).Select(e => e.Code).OrderBy(c => c).ToList(), m.User.IsPlatformAdmin,
                withPin.Contains(m.UserId), m.MfaRequired, m.CountSeeExpected,
                names.Select(n => TemplateNameText.Role(n, tenant.Lang)).ToList());   // F5 (K2): los chips muestran la plantilla traducida
        }).ToList();
    }

    public async Task<UserSummaryDto> GetUserAsync(int userId, CancellationToken ct)
        => (await GetUsersAsync(ct)).FirstOrDefault(u => u.Id == userId) ?? throw new NotFoundException("Usuario", userId);

    public const string CompanyNotAssignableMessage = "No puede agregar usuarios a esa compañía.";

    /// <summary>
    /// 2026-10-01: compañías, distintas de la activa, a las que quien está creando un usuario puede agregarlo: aquellas donde es
    /// miembro activo con admin.users (el administrador de plataforma: todas las activas). Ordenadas por nombre.
    /// </summary>
    public async Task<IReadOnlyList<AssignableCompanyDto>> GetAssignableCompaniesAsync(CancellationToken ct)
    {
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        var actorId = ((TenantContext)tenant).RequireUserId();
        var active = await db.Tenants.AsNoTracking().IgnoreQueryFilters().Where(t => t.IsActive && t.TenantId != tenantId).OrderBy(t => t.Name)
            .Select(t => new AssignableCompanyDto(t.TenantId, t.Name)).ToListAsync(ct);
        if (tenant.IsPlatformAdmin) return active;
        var activeStatusId = await ActiveMembershipStatusIdAsync(ct);
        var memberOf = await db.UserTenants.AsNoTracking().IgnoreQueryFilters()
            .Where(m => m.UserId == actorId && m.StatusCodeId == activeStatusId).Select(m => m.TenantId).ToListAsync(ct);
        var result = new List<AssignableCompanyDto>();
        foreach (var c in active.Where(c => memberOf.Contains(c.TenantId)))
            if ((await permissions.GetEffectivePermissionsAsync(actorId, c.TenantId, ct)).Contains(PermissionCatalog.AdminUsers)) result.Add(c);
        return result;
    }

    private async Task<int> ActiveMembershipStatusIdAsync(CancellationToken ct)
        => await db.StatusCodes.AsNoTracking().Where(s => s.Entity == StatusDomains.MembershipStatus && s.InternalCode == MembershipStatuses.Active).Select(s => (int?)s.StatusCodeId).FirstOrDefaultAsync(ct)
           ?? throw new NotFoundException($"Estatus {StatusDomains.MembershipStatus}", MembershipStatuses.Active);

    /// <summary>Alta por invitación: sin contraseña se genera una temporal (el flujo real manda un enlace de un solo uso).</summary>
    public async Task<(UserSummaryDto User, string? TemporaryPassword)> CreateUserAsync(UserCreateRequest req, CancellationToken ct)
    {
        var r = await CreateUserCoreAsync(req, ct);
        return (r.User, r.TemporaryPassword);
    }

    /// <summary>Alta con el detalle de las compañías extra (AlsoTenantIds): todo se valida antes de crear nada.</summary>
    public async Task<UserCreateResponseDto> CreateUserCoreAsync(UserCreateRequest req, CancellationToken ct)
    {
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        if (string.IsNullOrWhiteSpace(req.Email)) throw new ValidationException("email", "El correo es obligatorio.");
        var kindCode = (req.UserKind ?? UserKinds.Internal).ToUpperInvariant();
        if (kindCode == UserKinds.Portal) throw new ValidationException("userKind", "Los usuarios de portal se administran desde el expediente del cliente (Lote 2).");
        var explicitLang = PreferredLanguageService.Optional(req.PreferredLang, "preferredLang");   // 2026-12-02: sin él, el de la compañía activa
        var kindId = await lookups.GetIdAsync(LookupDomains.UserKind, kindCode, ct);
        var activeId = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == StatusDomains.MembershipStatus && s.InternalCode == MembershipStatuses.Active).Select(s => (int?)s.StatusCodeId).FirstOrDefaultAsync(ct) ?? throw new NotFoundException($"Estatus {StatusDomains.MembershipStatus}", MembershipStatuses.Active);

        // Compañías extra: se validan TODAS (acceso de quien crea y existencia de los roles por nombre) antes de crear nada.
        var extraIds = (req.AlsoTenantIds ?? new List<int>()).Where(id => id != tenantId).Distinct().ToList();
        var extras = new List<(int TenantId, string Name, List<Role> Roles)>();
        if (extraIds.Count > 0)
        {
            var allowed = (await GetAssignableCompaniesAsync(ct)).ToDictionary(c => c.TenantId);
            var wanted = new HashSet<string>(req.Roles ?? new List<string>(), StringComparer.OrdinalIgnoreCase);
            foreach (var id in extraIds)
            {
                if (!allowed.TryGetValue(id, out var company)) throw new ForbiddenException(CompanyNotAssignableMessage);
                var roles = wanted.Count == 0 ? new List<Role>()
                    : await db.AppRoles.IgnoreQueryFilters().Where(r => r.TenantId == id && r.IsActive && wanted.Contains(r.Name)).ToListAsync(ct);
                var missing = wanted.Except(roles.Select(r => r.Name), StringComparer.OrdinalIgnoreCase).ToList();
                if (missing.Count > 0) throw new ValidationException("alsoTenantIds", $"En {company.Name} no existen los roles: {string.Join(", ", missing)}.");
                extras.Add((id, company.Name, roles));
            }
        }

        var user = await users.FindByEmailAsync(req.Email.Trim());
        string? temp = null;
        if (user is null)
        {
            user = new ApplicationUser { UserName = req.Email.Trim(), Email = req.Email.Trim(), FullName = req.FullName?.Trim(), UserKindLookupId = kindId, DefaultTenantId = tenantId, IsActive = true, EmailConfirmed = false,
                PreferredLang = await PreferredLanguageService.ForNewPersonAsync(db, explicitLang, tenantId, null, ct) };
            temp = string.IsNullOrEmpty(req.Password) ? GenerateTemporaryPassword() : null;
            var result = await users.CreateAsync(user, req.Password ?? temp!);
            if (!result.Succeeded) throw new ValidationException("password", string.Join(" ", result.Errors.Select(e => e.Description)));
        }
        else
        {
            // Un correo no puede ser a la vez usuario interno y de portal (decisión ratificada, bidireccional): la cuenta de portal
            // de un cliente (de esta compañía o de otra) no se adjunta como usuario interno ni se toca desde aquí.
            var existingKind = user.UserKindLookupId is null ? null : (await lookups.GetAsync(user.UserKindLookupId.Value, ct))?.InternalCode;
            if (string.Equals(existingKind, UserKinds.Portal, StringComparison.OrdinalIgnoreCase))
                throw new ConflictException(PortalAccountMessage);
            if (await db.UserTenants.IgnoreQueryFilters().AnyAsync(m => m.UserId == user.Id && m.TenantId == tenantId, ct))
                throw new ConflictException("El usuario ya pertenece a esta compañía.");
        }

        db.UserTenants.Add(new UserTenant { UserId = user.Id, TenantId = tenantId, StatusCodeId = activeId, IsDefault = user.DefaultTenantId == tenantId, InvitedBy = tenant.UserId, JoinedAtUtc = DateTime.UtcNow });
        await db.SaveChangesAsync(ct);
        if (req.Roles is { Count: > 0 }) await SetRolesAsync(user.Id, new UserRolesRequest(req.Roles), ct);
        await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, tenantId, new { action = "user_created", user = user.Id }, ct);

        // Compañías extra: misma persona, una membresía (y los mismos roles por nombre) en cada una. Si ya es miembro no se toca.
        var added = new List<string>();
        var already = new List<string>();
        foreach (var (extraId, extraName, extraRoles) in extras)
        {
            if (await db.UserTenants.IgnoreQueryFilters().AnyAsync(m => m.UserId == user.Id && m.TenantId == extraId, ct)) { already.Add(extraName); continue; }
            db.UserTenants.Add(new UserTenant { UserId = user.Id, TenantId = extraId, StatusCodeId = activeId, IsDefault = false, InvitedBy = tenant.UserId, JoinedAtUtc = DateTime.UtcNow });
            foreach (var r in extraRoles) db.AppUserRoles.Add(new UserRole { UserId = user.Id, RoleId = r.RoleId, TenantId = extraId, GrantedBy = tenant.UserId });
            await db.SaveChangesAsync(ct);
            permissions.Invalidate(user.Id, extraId);
            await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, extraId, new { action = "user_created", user = user.Id, from = tenantId, roles = extraRoles.Select(r => r.Name) }, ct);
            added.Add(extraName);
        }
        return new UserCreateResponseDto(await GetUserAsync(user.Id, ct), temp, added, already);
    }

    /// <summary>
    /// `fullName`/`isActive` son de la cuenta (ApplicationUser), no de la membresía por compañía: editarlos afecta al
    /// usuario en TODAS sus compañías. Un usuario que pertenece a más de una compañía solo lo edita el administrador
    /// de plataforma; el admin de una compañía no puede tocar de refilón la cuenta de alguien que también está en otra.
    /// </summary>
    public async Task<UserSummaryDto> UpdateUserAsync(int userId, UserUpdateRequest req, CancellationToken ct)
    {
        await EnsureMemberAsync(userId, ct);
        if (!tenant.IsPlatformAdmin && await db.UserTenants.IgnoreQueryFilters().CountAsync(m => m.UserId == userId, ct) > 1)
            throw new ForbiddenException("Este usuario pertenece a más de una compañía; solo el administrador de plataforma puede editar su cuenta.");
        var user = await users.FindByIdAsync(userId.ToString()) ?? throw new NotFoundException("Usuario", userId);
        if (req.FullName is not null) user.FullName = req.FullName.Trim();
        if (req.IsActive.HasValue)
        {
            if (userId == tenant.UserId && !req.IsActive.Value) throw new ConflictException("No puede desactivarse a sí mismo.");
            user.IsActive = req.IsActive.Value;
            if (!user.IsActive) await users.UpdateSecurityStampAsync(user);
        }
        await users.UpdateAsync(user);
        if (!user.IsActive) await SalesDeviceKeyRevocation.RevokeAllAsync(db, security, userId, null, SalesDeviceKeyRevokedReasons.UserDisabled, tenant.UserId, ct);   // 2026-12-30
        return await GetUserAsync(userId, ct);
    }

    public async Task<UserSummaryDto> SetRolesAsync(int userId, UserRolesRequest req, CancellationToken ct)
    {
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        await EnsureMemberAsync(userId, ct);
        var wanted = new HashSet<string>(req.Roles ?? new List<string>(), StringComparer.OrdinalIgnoreCase);
        var roles = await db.AppRoles.Where(r => r.TenantId == tenantId && r.IsActive && wanted.Contains(r.Name)).ToListAsync(ct);
        var missing = wanted.Except(roles.Select(r => r.Name), StringComparer.OrdinalIgnoreCase).ToList();
        if (missing.Count > 0) throw new ValidationException("roles", $"Roles desconocidos: {string.Join(", ", missing)}.");
        var current = await db.AppUserRoles.Where(ur => ur.UserId == userId && ur.TenantId == tenantId).ToListAsync(ct);
        db.AppUserRoles.RemoveRange(current.Where(c => !roles.Any(r => r.RoleId == c.RoleId)));
        foreach (var r in roles.Where(r => !current.Any(c => c.RoleId == r.RoleId)))
            db.AppUserRoles.Add(new UserRole { UserId = userId, RoleId = r.RoleId, TenantId = tenantId, GrantedBy = tenant.UserId });
        await db.SaveChangesAsync(ct);
        permissions.Invalidate(userId, tenantId);
        await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, tenantId, new { user = userId, roles = wanted }, ct);
        return await GetUserAsync(userId, ct);
    }

    public async Task<UserSummaryDto> SetExtraPermissionsAsync(int userId, UserExtraPermissionsRequest req, CancellationToken ct)
    {
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        await EnsureMemberAsync(userId, ct);
        var wanted = new HashSet<string>(req.Permissions ?? new List<string>(), StringComparer.OrdinalIgnoreCase);
        var perms = await db.Permissions.Where(p => wanted.Contains(p.Code)).ToListAsync(ct);
        var missing = wanted.Except(perms.Select(p => p.Code), StringComparer.OrdinalIgnoreCase).ToList();
        if (missing.Count > 0) throw new ValidationException("permissions", $"Permisos desconocidos: {string.Join(", ", missing)}.");
        var current = await db.UserPermissions.Where(up => up.UserId == userId && up.TenantId == tenantId).ToListAsync(ct);
        db.UserPermissions.RemoveRange(current.Where(c => !perms.Any(p => p.PermissionId == c.PermissionId)));
        foreach (var p in perms.Where(p => !current.Any(c => c.PermissionId == p.PermissionId)))
            db.UserPermissions.Add(new UserPermission { UserId = userId, TenantId = tenantId, PermissionId = p.PermissionId, GrantedBy = tenant.UserId });
        await db.SaveChangesAsync(ct);
        permissions.Invalidate(userId, tenantId);
        await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, tenantId, new { user = userId, extraPermissions = wanted }, ct);
        return await GetUserAsync(userId, ct);
    }

    /// <summary>Estado de membresía separado del estado global del usuario (activo globalmente, suspendido en un tenant).</summary>
    public async Task<UserSummaryDto> SetMembershipStatusAsync(int userId, MembershipStatusRequest req, CancellationToken ct)
    {
        var m = await db.UserTenants.FirstOrDefaultAsync(x => x.UserId == userId, ct) ?? throw new NotFoundException("Usuario", userId);
        if (userId == tenant.UserId) throw new ConflictException("No puede cambiar su propia membresía.");
        m.StatusCodeId = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == StatusDomains.MembershipStatus && s.InternalCode == req.Status).Select(s => (int?)s.StatusCodeId).FirstOrDefaultAsync(ct) ?? throw new NotFoundException($"Estatus {StatusDomains.MembershipStatus}", req.Status);
        await db.SaveChangesAsync(ct);
        permissions.Invalidate(userId, m.TenantId);
        if (!req.Status.Equals(MembershipStatuses.Active, StringComparison.OrdinalIgnoreCase))
        {
            var tokens = await db.RefreshTokens.IgnoreQueryFilters().Where(t => t.UserId == userId && t.TenantId == m.TenantId && t.RevokedAtUtc == null).ToListAsync(ct);
            foreach (var t in tokens) t.RevokedAtUtc = DateTime.UtcNow;
            db.SuppressAudit = true; await db.SaveChangesAsync(ct); db.SuppressAudit = false;
            await SalesDeviceKeyRevocation.RevokeAllAsync(db, security, userId, m.TenantId, SalesDeviceKeyRevokedReasons.Membership, tenant.UserId, ct);   // 2026-12-30
        }
        await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, m.TenantId, new { user = userId, membership = req.Status }, ct);
        return await GetUserAsync(userId, ct);
    }

    /// <summary>
    /// Lote F8a: exige (o deja de exigir) MFA a esta persona en la compañía activa, aparte de la política de la
    /// compañía entera (Tenant.MfaRequired, "Ajustes de la compañía"). No confirma ni enrola nada por su cuenta: si
    /// la persona todavía no tiene TOTP confirmado, su próximo login le pide enrolarlo antes de entrar.
    /// </summary>
    public async Task<UserSummaryDto> SetMfaRequiredAsync(int userId, bool required, CancellationToken ct)
    {
        var m = await db.UserTenants.FirstOrDefaultAsync(x => x.UserId == userId, ct) ?? throw new NotFoundException("Usuario", userId);
        m.MfaRequired = required;
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, m.TenantId, new { user = userId, mfaRequired = required }, ct);
        return await GetUserAsync(userId, ct);
    }

    /// <summary>
    /// Tarea 25 (conteo informado al capturar): marca si esta persona ve lo esperado al contar, después de capturar cada línea (true = sí, false = no,
    /// null = sin marcar: vale el ajuste de la compañía). No cambia sus permisos; quien tiene warehouse.count ve todo y no depende de esto.
    /// </summary>
    public async Task<UserSummaryDto> SetCountSeeExpectedAsync(int userId, bool? value, CancellationToken ct)
    {
        var m = await db.UserTenants.FirstOrDefaultAsync(x => x.UserId == userId, ct) ?? throw new NotFoundException("Usuario", userId);
        m.CountSeeExpected = value;
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.RoleChange, SecurityOutcomes.Success, tenant.UserId, m.TenantId, new { user = userId, countSeeExpected = value }, ct);
        return await GetUserAsync(userId, ct);
    }

    public async Task<IReadOnlyList<DataScopeDto>> GetDataScopesAsync(int userId, CancellationToken ct)
    {
        var rows = await db.UserDataScopes.AsNoTracking().Include(s => s.ScopeEntity).Where(s => s.UserId == userId).ToListAsync(ct);
        return rows.Select(r => new DataScopeDto(r.ScopeEntity!.InternalCode, r.ScopeId)).ToList();
    }

    public async Task<IReadOnlyList<DataScopeDto>> SetDataScopesAsync(int userId, DataScopesRequest req, CancellationToken ct)
    {
        var tenantId = ((TenantContext)tenant).RequireTenantId();
        await EnsureMemberAsync(userId, ct);
        var current = await db.UserDataScopes.Where(s => s.UserId == userId).ToListAsync(ct);
        db.UserDataScopes.RemoveRange(current);
        foreach (var s in req.Scopes ?? new List<DataScopeDto>())
            db.UserDataScopes.Add(new UserDataScope { UserId = userId, TenantId = tenantId, ScopeEntityLookupId = await lookups.GetIdAsync(LookupDomains.EntityType, s.ScopeEntity, ct), ScopeId = s.ScopeId });
        await db.SaveChangesAsync(ct);
        return await GetDataScopesAsync(userId, ct);
    }

    public async Task<MeDto> GetMeAsync(CancellationToken ct)
    {
        var userId = ((TenantContext)tenant).RequireUserId();
        var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId, ct) ?? throw new UnauthorizedException();
        var memberships = await db.UserTenants.AsNoTracking().IgnoreQueryFilters().Include(m => m.Tenant).Include(m => m.Status)
            .Where(m => m.UserId == userId).Select(m => new MembershipDto(m.TenantId, m.Tenant!.Name, m.Status!.InternalCode, m.IsDefault)).ToListAsync(ct);
        // Admin de plataforma: además de sus membresías, todas las demás compañías (2026-10-01: el de la siembra es miembro
        // de la demo y antes solo veía esa; el selector de la cabecera debe dejarle entrar a cualquiera). 2026-10-26: también las desactivadas, marcadas PLATFORM_INACTIVE, para poder volver a activarlas.
        if (user.IsPlatformAdmin)
        {
            var mine = memberships.Select(m => m.TenantId).ToHashSet();
            var others = await db.Tenants.AsNoTracking().IgnoreQueryFilters().Where(t => !mine.Contains(t.TenantId))
                .Select(t => new MembershipDto(t.TenantId, t.Name, t.IsActive ? "PLATFORM" : "PLATFORM_INACTIVE", false)).ToListAsync(ct);
            memberships = memberships.Concat(others).OrderBy(m => m.TenantName).ToList();
        }
        var perms = tenant.TenantId is null ? new List<string>() : (await permissions.GetEffectivePermissionsAsync(userId, tenant.TenantId.Value, ct)).OrderBy(p => p).ToList();
        if (user.IsPlatformAdmin) perms = PermissionCatalog.All.Select(p => p.Code).OrderBy(p => p).ToList();
        var enabled = tenant.TenantId is null ? new List<string>() : (await modules.GetEnabledKeysAsync(tenant.TenantId.Value, ct)).OrderBy(k => k).ToList();
        var tenantName = tenant.TenantId is null ? null : await db.Tenants.AsNoTracking().IgnoreQueryFilters().Where(t => t.TenantId == tenant.TenantId).Select(t => t.Name).FirstOrDefaultAsync(ct);
        var tenantPublicId = tenant.TenantId is null ? (Guid?)null : await db.Tenants.AsNoTracking().IgnoreQueryFilters().Where(t => t.TenantId == tenant.TenantId).Select(t => (Guid?)t.PublicId).FirstOrDefaultAsync(ct);
        return new MeDto(user.Id, user.FullName, user.Email, user.IsPlatformAdmin, tenant.TenantId, tenantName, tenant.Lang, memberships, perms, enabled,
            await GetDataScopesAsync(userId, ct), user.TwoFactorEnabled, tenant.Aal2VerifiedAtUtc, tenantPublicId, Teikem.Domain.Common.PreferredLanguageRules.Pick(user.PreferredLang));
    }

    /// <summary>Miembro del tenant activo y cuenta interna: una cuenta de portal (aunque tuviera una membresía espuria) responde 404 desde estas pantallas.</summary>
    private async Task EnsureMemberAsync(int userId, CancellationToken ct)
    {
        if (!await db.UserTenants.AnyAsync(m => m.UserId == userId && (m.User!.UserKind == null || m.User.UserKind.InternalCode != UserKinds.Portal), ct))
            throw new NotFoundException("Usuario", userId);
    }

    public static string GenerateTemporaryPassword()
    {
        const string alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var bytes = RandomNumberGenerator.GetBytes(16);
        return new string(bytes.Select(b => alphabet[b % alphabet.Length]).ToArray());
    }
}
