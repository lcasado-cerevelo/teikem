using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;
using K = Teikem.Domain.Sales.SalesDeviceKeyRules;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-30 (pedido de Luis: los pedidos tomados sin señal suben solos) — las llaves de los teléfonos del vendedor (<see cref="SalesDeviceKey"/>): registrar la del teléfono
/// con la contraseña de la persona (las mismas reglas que «Enviar pedido»), verlas y revocarlas (las propias, o las de un usuario con admin.users). La firma de cada pedido la
/// revisa <see cref="SalesOfflinePushService"/>. Al cambiar la contraseña o dejar de estar activa la persona se revocan solas (<see cref="SalesDeviceKeyRevocation"/>).
/// </summary>
public sealed class SalesDeviceKeyService(TeikemDbContext db, ITenantContext tenant, SalesDraftService drafts, PermissionService permissions, ISecurityEventWriter security)
{
    private TenantContext T => (TenantContext)tenant;

    /// <summary>
    /// Registra el teléfono: 400 por campo (deviceId, deviceName, publicKey, protection, password, mfaCode; la contraseña mala cuenta para el bloqueo). Si ese teléfono ya tenía
    /// una llave de la misma persona, la anterior queda revocada (REPLACED).
    /// </summary>
    public async Task<SalesDeviceKeyDto> RegisterAsync(SalesDeviceKeyRequest? req, long sessionId, CancellationToken ct)
    {
        var me = T.RequireUserId();
        var tenantId = T.RequireTenantId();
        // los datos del teléfono primero: no se gasta un intento de contraseña en un registro que no se puede hacer
        var deviceId = K.Text(req?.DeviceId, K.MaxDeviceId) ?? throw new ValidationException("deviceId", K.DeviceIdInvalid);
        var deviceName = K.Text(req!.DeviceName, K.MaxDeviceName) ?? throw new ValidationException("deviceName", K.DeviceNameInvalid);
        if (!K.IsPublicKey(req.PublicKey)) throw new ValidationException("publicKey", K.PublicKeyInvalid);
        var protection = K.ParseProtection(req.Protection) ?? throw new ValidationException("protection", K.ProtectionInvalid);
        await drafts.VerifyPasswordOfAsync(req.Password, req.MfaCode, K.PasswordRequired, sessionId, ct);

        var row = new SalesDeviceKey
        {
            PublicId = Guid.NewGuid(), TenantId = tenantId, UserId = me, DeviceId = deviceId, DeviceName = deviceName, PublicKey = req.PublicKey!, Protection = protection,
            CreatedAtUtc = DateTime.UtcNow,
        };
        await db.RunInTransactionAsync(async ct2 =>
        {
            foreach (var old in await db.Set<SalesDeviceKey>().AsTracking().Where(k => k.UserId == me && k.DeviceId == deviceId && k.RevokedAtUtc == null).ToListAsync(ct2))
                (old.RevokedAtUtc, old.RevokedReason) = (DateTime.UtcNow, SalesDeviceKeyRevokedReasons.Replaced);
            await db.SaveGuardedAsync(K.AlreadyRegistered, ct2);   // antes de agregar la nueva: UX_SalesDeviceKey_Active admite una sola activa
            db.Set<SalesDeviceKey>().Add(row);
            await db.SaveGuardedAsync(K.AlreadyRegistered, ct2);
        }, ct);
        await security.WriteAsync(SecurityEventTypes.Reauth, SecurityOutcomes.Success, me, tenantId,
            new { stage = "sales_device_key_registered", key = row.PublicId, device = deviceName, protection, session = sessionId }, ct);
        return ToDto(row);
    }

    /// <summary>Mis teléfonos registrados (los activos).</summary>
    public Task<IReadOnlyList<SalesDeviceKeyDto>> MineAsync(CancellationToken ct) => ListAsync(T.RequireUserId(), ct);

    /// <summary>Quita uno de mis teléfonos: 404 si no es mío o ya estaba revocado.</summary>
    public Task RevokeMineAsync(Guid publicId, CancellationToken ct) => RevokeAsync(T.RequireUserId(), publicId, SalesDeviceKeyRevokedReasons.User, ct);

    /// <summary>Los teléfonos registrados de un usuario de la compañía (admin.users).</summary>
    public async Task<IReadOnlyList<SalesDeviceKeyDto>> OfUserAsync(int userId, CancellationToken ct)
    {
        await EnsureAdminOfAsync(userId, ct);
        return await ListAsync(userId, ct);
    }

    /// <summary>Quita un teléfono de un usuario de la compañía (admin.users).</summary>
    public async Task RevokeOfUserAsync(int userId, Guid publicId, CancellationToken ct)
    {
        await EnsureAdminOfAsync(userId, ct);
        await RevokeAsync(userId, publicId, SalesDeviceKeyRevokedReasons.Admin, ct);
    }

    private async Task EnsureAdminOfAsync(int userId, CancellationToken ct)
    {
        await permissions.EnsureAsync(PermissionCatalog.AdminUsers, ct);
        if (!await db.UserTenants.AsNoTracking().AnyAsync(m => m.UserId == userId, ct)) throw new NotFoundException("Usuario", userId);
    }

    private async Task<IReadOnlyList<SalesDeviceKeyDto>> ListAsync(int userId, CancellationToken ct)
        => (await db.Set<SalesDeviceKey>().AsNoTracking().Where(k => k.UserId == userId && k.RevokedAtUtc == null).OrderByDescending(k => k.SalesDeviceKeyId).ToListAsync(ct))
            .Select(ToDto).ToList();

    private async Task RevokeAsync(int userId, Guid publicId, string reason, CancellationToken ct)
    {
        var row = await db.Set<SalesDeviceKey>().AsTracking().FirstOrDefaultAsync(k => k.PublicId == publicId && k.UserId == userId && k.RevokedAtUtc == null, ct)
                  ?? throw new NotFoundException(K.NotFoundWhat, feminine: true);
        (row.RevokedAtUtc, row.RevokedReason) = (DateTime.UtcNow, reason);
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.Reauth, SecurityOutcomes.Success, userId, tenant.TenantId,
            new { stage = "sales_device_key_revoked", key = publicId, device = row.DeviceName, reason, by = tenant.UserId }, ct);
    }

    private static SalesDeviceKeyDto ToDto(SalesDeviceKey k)
        => new(k.PublicId, k.DeviceId, k.DeviceName, k.Protection, DateTime.SpecifyKind(k.CreatedAtUtc, DateTimeKind.Utc));
}

/// <summary>
/// 2026-12-30 — revoca TODAS las llaves de teléfono de una persona: al cambiar o restablecer su contraseña y al desactivar su cuenta (en todas sus compañías) o al dejar de ser
/// miembro activo de una (solo en esa). La llama quien hace ese cambio (AuthService, UserAdminService), después de guardarlo.
/// </summary>
public static class SalesDeviceKeyRevocation
{
    public static async Task RevokeAllAsync(TeikemDbContext db, ISecurityEventWriter security, int userId, int? tenantId, string reason, int? by, CancellationToken ct)
    {
        var rows = await db.Set<SalesDeviceKey>().IgnoreQueryFilters().AsTracking()
            .Where(k => k.UserId == userId && k.RevokedAtUtc == null && (tenantId == null || k.TenantId == tenantId)).ToListAsync(ct);
        if (rows.Count == 0) return;
        foreach (var k in rows) (k.RevokedAtUtc, k.RevokedReason) = (DateTime.UtcNow, reason);
        await db.SaveChangesAsync(ct);
        await security.WriteAsync(SecurityEventTypes.Reauth, SecurityOutcomes.Success, userId, tenantId, new { stage = "sales_device_keys_revoked_all", count = rows.Count, reason, by }, ct);
    }
}
