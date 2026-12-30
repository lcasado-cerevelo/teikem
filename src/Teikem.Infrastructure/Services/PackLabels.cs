using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Common;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-30 — el nombre del empaque que le toca a cada línea de almacén (recibo, conteo, aviso de salida, recolección y documento de despacho), en el idioma de la persona. Va en
/// la línea para que la pantalla muestre el equivalente sin pedir la ficha del producto (que exige inventory.view). Una sola consulta por respuesta; ninguna si nada tiene empaque.
/// </summary>
internal static class PackLabels
{
    public static async Task<IReadOnlyDictionary<int, string>> LoadAsync(TeikemDbContext db, string lang, IEnumerable<int?> uomLookupIds, CancellationToken ct)
    {
        var ids = uomLookupIds.OfType<int>().Distinct().ToList();
        if (ids.Count == 0) return new Dictionary<int, string>();
        return (await db.LookupCodes.AsNoTracking().Where(l => ids.Contains(l.LookupCodeId)).Select(l => new { l.LookupCodeId, l.LabelJson, l.InternalCode }).ToListAsync(ct))
            .ToDictionary(l => l.LookupCodeId, l => MultilingualText.Resolve(l.LabelJson, lang) ?? l.InternalCode);
    }

    public static string? Of(this IReadOnlyDictionary<int, string> labels, int? uomLookupId) => uomLookupId is int id ? labels.GetValueOrDefault(id) : null;
}
