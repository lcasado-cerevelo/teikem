using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Teikem.Domain.Platform;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.EmailUsage;

/// <summary>
/// 2026-12-17 — qué variable de entorno tiene la llave de Brevo de cada compañía (la suya, si la tiene; si no, la global; si no, null = Brevo:ApiKey) y a qué
/// compañía corresponde un nombre de remitente. Solo NOMBRES: la llave nunca pasa por aquí.
/// </summary>
public interface IBrevoAccountDirectory
{
    /// <summary>Lo que ya está en memoria (no consulta la base): para <c>IsConfigured</c>, que es síncrono. null si no se ha cargado.</summary>
    string? CachedVariableFor(int? tenantId);

    /// <summary>La variable de la compañía (carga o refresca si hace falta).</summary>
    Task<string?> VariableForAsync(int? tenantId, CancellationToken ct);

    /// <summary>La compañía con ese nombre exacto (sin distinguir mayúsculas) si es una sola; si no, null.</summary>
    Task<int?> TenantByNameAsync(string? companyName, CancellationToken ct);

    /// <summary>Vuelve a leer la base ya (después de cambiar un nombre: el cambio vale al instante).</summary>
    Task RefreshAsync(CancellationToken ct);
}

/// <summary>Caché de 60 s en memoria de la configuración de las cuentas (una sola fila por compañía, pocas compañías). Un fallo de la base deja la caché vacía y se anota en el log.</summary>
public sealed class BrevoAccountDirectory(IServiceScopeFactory scopes, ILogger<BrevoAccountDirectory> logger) : IBrevoAccountDirectory
{
    public static readonly TimeSpan Ttl = TimeSpan.FromSeconds(60);

    private sealed record Snapshot(string? Global, IReadOnlyDictionary<int, string> ByTenant, IReadOnlyDictionary<string, int> TenantsByName, DateTime LoadedAtUtc);

    private volatile Snapshot? _snapshot;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public string? CachedVariableFor(int? tenantId) => _snapshot is { } s ? Pick(s, tenantId) : null;

    public async Task<string?> VariableForAsync(int? tenantId, CancellationToken ct) => await GetAsync(ct) is { } s ? Pick(s, tenantId) : null;

    public async Task<int?> TenantByNameAsync(string? companyName, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(companyName)) return null;
        return await GetAsync(ct) is { } s && s.TenantsByName.TryGetValue(companyName.Trim(), out var id) ? id : null;
    }

    public async Task RefreshAsync(CancellationToken ct)
    {
        _snapshot = null;
        await GetAsync(ct);
    }

    private static string? Pick(Snapshot s, int? tenantId)
        => BrevoAccountRules.Effective(tenantId is int t && s.ByTenant.TryGetValue(t, out var v) ? v : null, s.Global);

    private async Task<Snapshot?> GetAsync(CancellationToken ct)
    {
        var s = _snapshot;
        if (s is not null && DateTime.UtcNow - s.LoadedAtUtc < Ttl) return s;
        await _gate.WaitAsync(ct);
        try
        {
            s = _snapshot;
            if (s is not null && DateTime.UtcNow - s.LoadedAtUtc < Ttl) return s;
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<TeikemDbContext>();
                var rows = await db.Set<BrevoAccountSetting>().IgnoreQueryFilters().AsNoTracking()
                    .Where(x => x.ApiKeyVariable != null).Select(x => new { x.TenantId, x.ApiKeyVariable }).ToListAsync(ct);
                var tenants = await db.Tenants.IgnoreQueryFilters().AsNoTracking().Select(t => new { t.TenantId, t.Name }).ToListAsync(ct);
                var byName = tenants.Where(t => !string.IsNullOrWhiteSpace(t.Name)).GroupBy(t => t.Name.Trim(), StringComparer.OrdinalIgnoreCase)
                    .Where(g => g.Count() == 1).ToDictionary(g => g.Key, g => g.Single().TenantId, StringComparer.OrdinalIgnoreCase);
                s = new Snapshot(
                    rows.Where(r => r.TenantId is null).Select(r => r.ApiKeyVariable).FirstOrDefault(),
                    rows.Where(r => r.TenantId is not null).ToDictionary(r => r.TenantId!.Value, r => r.ApiKeyVariable!),
                    byName, DateTime.UtcNow);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // sin la tabla (falta db-update) o sin base: se manda con Brevo:ApiKey como siempre; se reintenta al vencer la caché
                logger.LogWarning(ex, "No se pudo leer la cuenta de Brevo (nombre de la variable); se usa Brevo:ApiKey.");
                s = new Snapshot(null, new Dictionary<int, string>(), new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase), DateTime.UtcNow);
            }
            _snapshot = s;
            return s;
        }
        finally
        {
            _gate.Release();
        }
    }
}

/// <summary>Carga la caché de las cuentas al arrancar el API, sin detener el arranque (así <c>IsConfigured</c> ya conoce la variable de cada compañía).</summary>
public sealed class BrevoAccountWarmup(IBrevoAccountDirectory accounts) : IHostedService
{
    public Task StartAsync(CancellationToken cancellationToken)
    {
        _ = Task.Run(async () =>
        {
            try { await accounts.RefreshAsync(CancellationToken.None); }
            catch { /* el directorio ya anota el problema; no se detiene el arranque */ }
        }, CancellationToken.None);
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
