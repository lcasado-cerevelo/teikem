using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.CustomFields;
using Teikem.Domain.Migration;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Persistence;
using R = Teikem.Domain.Sales.SalesAnalysisRules;
using C = Teikem.Domain.Sales.SalesAnalysisCodes;

namespace Teikem.Infrastructure.Migration;

/// <summary>
/// Lote 241 (extraído en el Lote 257 para compartirlo) — el emparejador de CLIENTES de los reportes de QuickBooks, en este orden: el enlace a mano
/// (SalesHistoryAlias CLIENT, por nombre normalizado), el campo personalizado «Código QuickBooks» (qb_code, el nombre de QuickBooks que dejó la migración), el nombre
/// normalizado del cliente y su razón social normalizada. Un nombre que normaliza igual a dos clientes no empareja. Lo usan el historial de ventas
/// (<see cref="SalesHistoryImportService"/>) y el reporte de facturas abiertas (cuentas por cobrar). Todo de la compañía de la sesión (filtro de tenant).
/// </summary>
public sealed class QuickBooksClientMatcher
{
    private readonly Dictionary<string, int> _qbCode = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, int?> _names = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int?> _legalNames = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _alias = new(StringComparer.Ordinal);

    /// <summary>El cliente del nombre crudo de QuickBooks; null si no empareja.</summary>
    public int? Match(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var key = R.NameKey(raw);
        if (_alias.TryGetValue(key, out var a)) return a;
        if (_qbCode.TryGetValue(raw.Trim(), out var q)) return q;
        if (_names.TryGetValue(key, out var n)) return n;
        return _legalNames.TryGetValue(key, out var l) ? l : null;
    }

    private static void AddUnique(Dictionary<string, int?> map, string key, int id)
    {
        if (key.Length == 0) return;
        if (map.TryGetValue(key, out var existing)) { if (existing != id) map[key] = null; }   // dos clientes con el mismo nombre normalizado: no empareja
        else map[key] = id;
    }

    /// <summary>Arma el emparejador con los clientes, el campo «Código QuickBooks» y los enlaces a mano de la compañía de la sesión.</summary>
    public static async Task<QuickBooksClientMatcher> LoadAsync(TeikemDbContext db, ILookupCache lookups, CancellationToken ct)
    {
        var m = new QuickBooksClientMatcher();
        foreach (var c in await db.Clients.AsNoTracking().Select(c => new { c.ClientId, c.Name, c.LegalName, c.IsActive }).OrderByDescending(c => c.IsActive).ToListAsync(ct))
        {
            AddUnique(m._names, R.NameKey(c.Name), c.ClientId);
            if (!string.IsNullOrWhiteSpace(c.LegalName)) AddUnique(m._legalNames, R.NameKey(c.LegalName), c.ClientId);
        }
        var clientEntity = await lookups.TryGetIdAsync(LookupDomains.EntityType, EntityTypes.Client, ct);
        if (clientEntity is int ce)
        {
            var defIds = await db.Set<CustomFieldDefinition>().AsNoTracking().Where(d => d.EntityTypeLookupId == ce && d.FieldKey == LegacyImportPlanner.QbCodeFieldKey)
                .Select(d => d.CustomFieldDefinitionId).ToListAsync(ct);
            if (defIds.Count > 0)
                foreach (var v in await db.Set<CustomFieldValue>().AsNoTracking().Where(v => defIds.Contains(v.CustomFieldDefinitionId) && v.ValueText != null)
                             .Select(v => new { v.EntityId, v.ValueText }).ToListAsync(ct))
                    m._qbCode.TryAdd(v.ValueText!.Trim(), v.EntityId);
        }
        foreach (var a in await db.Set<SalesHistoryAlias>().AsNoTracking().Where(a => a.Kind == C.AliasClient && a.ClientId != null).ToListAsync(ct))
            m._alias[a.RawKey] = a.ClientId!.Value;
        return m;
    }
}
