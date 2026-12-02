using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Teikem.Domain.Numbering;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Orders;

/// <summary>Patrón y reinicio vigentes de un documento de la compañía (IsFactory = no hay fila en TenantNumbering o es igual a la fábrica).</summary>
public sealed record NumberPatternSetting(string Kind, string Pattern, string ResetPeriod, bool IsFactory);

/// <summary>
/// Lote 250 — patrón y reinicio vigentes de cada documento de la compañía del contexto: la fila de dbo.TenantNumbering o, sin fila, el de
/// fábrica (<see cref="NumberDocumentCatalog"/>). Caché corta por compañía (<see cref="NumberPatternCache.Lifetime"/>) que se invalida al
/// guardar (TenantNumberingService); en otras instancias del API el cambio se ve a más tardar al caducar.
/// </summary>
public interface INumberPatternProvider
{
    Task<NumberPatternSetting> GetAsync(string kind, CancellationToken ct);

    /// <summary>Olvida lo leído de esa compañía (la próxima lectura vuelve a la base).</summary>
    void Invalidate(int tenantId);
}

/// <summary>Claves y vida de la caché de patrones (sobre el IMemoryCache de la aplicación).</summary>
public static class NumberPatternCache
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(60);
    public static string Key(int tenantId) => $"tenant-numbering:{tenantId}";
}

public sealed class NumberPatternProvider(TeikemDbContext db, ITenantContext tenant, IMemoryCache cache) : INumberPatternProvider
{
    public async Task<NumberPatternSetting> GetAsync(string kind, CancellationToken ct)
    {
        var doc = NumberDocumentCatalog.Get(kind);
        if (tenant.TenantId is not int tenantId) return Factory(doc);
        if (!cache.TryGetValue(NumberPatternCache.Key(tenantId), out Dictionary<string, (string Pattern, string Reset)>? rows) || rows is null)
        {
            // la compañía SIEMPRE es la del principal: se filtra explícito además del filtro global (un job con el filtro apagado no mezcla compañías)
            rows = (await db.TenantNumberings.AsNoTracking().Where(n => n.TenantId == tenantId)
                    .Select(n => new { n.Kind, n.Pattern, n.ResetPeriod }).ToListAsync(ct))
                .ToDictionary(n => n.Kind, n => (n.Pattern, n.ResetPeriod), StringComparer.Ordinal);
            cache.Set(NumberPatternCache.Key(tenantId), rows, NumberPatternCache.Lifetime);
        }
        if (!rows.TryGetValue(kind, out var row)) return Factory(doc);
        var reset = NumberResetPeriods.Normalize(row.Reset) ?? NumberResetPeriods.Never;
        return new NumberPatternSetting(kind, row.Pattern, reset,
            string.Equals(row.Pattern, doc.DefaultPattern, StringComparison.Ordinal) && reset == doc.DefaultReset);
    }

    public void Invalidate(int tenantId) => cache.Remove(NumberPatternCache.Key(tenantId));

    public static NumberPatternSetting Factory(NumberDocument doc) => new(doc.Kind, doc.DefaultPattern, doc.DefaultReset, true);
}
