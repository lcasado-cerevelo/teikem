using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Platform;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.EmailUsage;

/// <summary>
/// 2026-12-17 — la cuenta de Brevo del administrador de la plataforma: SOLO el nombre de la variable de entorno que tiene la llave (global y, si se quiere,
/// por compañía). La llave nunca se guarda, nunca se lee aquí y nunca se devuelve ninguna parte de ella (ni si la variable existe). El nombre se valida
/// (^Brevo__[A-Za-z0-9_]{1,60}$) para que no se pueda apuntar a variables ajenas (ConnectionStrings__…, PATH…). Un cambio vale al instante en este proceso
/// (se refresca la caché); una variable NUEVA puesta en el servidor solo la ve el sitio después de reiniciarlo. La bitácora guarda el nombre (AuditEntity).
/// </summary>
public sealed class BrevoAccountService(TeikemDbContext db, ITenantContext tenant, IBrevoAccountDirectory accounts)
{
    public async Task<BrevoAccountsDto> GetAsync(CancellationToken ct)
    {
        var rows = await db.Set<BrevoAccountSetting>().IgnoreQueryFilters().AsNoTracking().Select(x => new { x.TenantId, x.ApiKeyVariable }).ToListAsync(ct);
        var global = BrevoAccountRules.Normalize(rows.FirstOrDefault(r => r.TenantId == null)?.ApiKeyVariable);
        var own = rows.Where(r => r.TenantId != null && r.ApiKeyVariable != null).ToDictionary(r => r.TenantId!.Value, r => r.ApiKeyVariable!);
        var tenants = await db.Tenants.IgnoreQueryFilters().AsNoTracking().OrderBy(t => t.Name).Select(t => new { t.TenantId, t.PublicId, t.Name, t.IsActive }).ToListAsync(ct);
        var list = tenants.Select(t =>
        {
            var v = own.GetValueOrDefault(t.TenantId);
            return new BrevoTenantAccountDto(t.PublicId, t.Name, t.IsActive, v, BrevoAccountRules.Effective(v, global) ?? BrevoAccountRules.ConfigAccountKey);
        }).ToList();
        return new BrevoAccountsDto(global, BrevoAccountRules.ConfigAccountKey, list);
    }

    /// <summary>La variable de todas las compañías (vacío = quitar: se usa Brevo:ApiKey de la configuración).</summary>
    public Task<BrevoAccountsDto> SetGlobalAsync(BrevoAccountVariableRequest req, CancellationToken ct) => SetAsync(null, req.Variable, ct);

    /// <summary>La variable de una compañía (vacío = quitar: hereda la global).</summary>
    public async Task<BrevoAccountsDto> SetTenantAsync(Guid tenantPublicId, BrevoAccountVariableRequest req, CancellationToken ct)
        => await SetAsync(await TenantIdAsync(tenantPublicId, ct), req.Variable, ct);

    /// <summary>Quita la variable propia de la compañía (la fila queda, sin nombre: nunca DELETE).</summary>
    public async Task<BrevoAccountsDto> RemoveTenantAsync(Guid tenantPublicId, CancellationToken ct)
        => await SetAsync(await TenantIdAsync(tenantPublicId, ct), null, ct);

    private async Task<BrevoAccountsDto> SetAsync(int? tenantId, string? variable, CancellationToken ct)
    {
        var name = BrevoAccountRules.Normalize(variable);
        if (name is not null && !BrevoAccountRules.IsValidVariable(name)) throw new ValidationException("variable", BrevoAccountRules.VariableInvalidMessage);
        var row = await db.Set<BrevoAccountSetting>().IgnoreQueryFilters().FirstOrDefaultAsync(x => x.TenantId == tenantId, ct);
        if (row is null)
        {
            if (name is not null)
                db.Set<BrevoAccountSetting>().Add(new BrevoAccountSetting { TenantId = tenantId, ApiKeyVariable = name, UpdatedAtUtc = DateTime.UtcNow, UpdatedBy = tenant.UserId });
        }
        else if (row.ApiKeyVariable != name)
        {
            (row.ApiKeyVariable, row.UpdatedAtUtc, row.UpdatedBy) = (name, DateTime.UtcNow, tenant.UserId);
        }
        await db.SaveChangesAsync(ct);
        await accounts.RefreshAsync(ct);   // vale al instante en este proceso
        return await GetAsync(ct);
    }

    private async Task<int> TenantIdAsync(Guid publicId, CancellationToken ct)
        => await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.PublicId == publicId).Select(t => (int?)t.TenantId).FirstOrDefaultAsync(ct)
           ?? throw new NotFoundException("Compañía", publicId, feminine: true);
}
