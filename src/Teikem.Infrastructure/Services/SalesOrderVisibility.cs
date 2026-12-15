using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-15 (pendiente del 2026-12-11, «ventas del vendedor» punto 2) — el vendedor solo ve SUS ventas. Quien no tiene sales.viewall («Ver las ventas de todos los
/// vendedores») ve, busca, exporta y suma solo las órdenes que son suyas (<see cref="SalesOrderOwnershipRules"/>). Se aplica en las ENTRADAS del menú de Ventas (lista,
/// detalle, backorders, vista previa del correo, búsqueda global, Pulso y las fuentes de datos de vistas, indicadores y gráficos), nunca dentro de los servicios que
/// Almacén, Despacho o Facturación usan por dentro (que siguen leyendo cualquier orden de la compañía con su propio permiso).
/// Sin persona (un proceso del sistema) o administrador de la plataforma: sin acotar.
/// </summary>
public static class SalesOrderVisibility
{
    /// <summary>null = ve todas; un id = solo las órdenes de esa persona.</summary>
    public static async Task<int?> RestrictToAsync(PermissionService? permissions, ITenantContext tenant, CancellationToken ct)
    {
        if (permissions is null || tenant.IsPlatformAdmin || tenant.UserId is not int me) return null;
        return SalesOrderOwnershipRules.RestrictTo(me, await permissions.HasPermissionAsync(PermissionCatalog.SalesViewAll, ct));
    }

    /// <summary>La consulta acotada a las órdenes de <paramref name="owner"/> (null = sin acotar).</summary>
    public static IQueryable<SalesOrder> OwnedBy(this IQueryable<SalesOrder> query, int? owner)
        => owner is int u ? query.Where(SalesOrderOwnershipRules.OwnedBy(u)) : query;

    /// <summary>Los ids de las órdenes de <paramref name="owner"/>, como subconsulta (para acotar líneas, modificaciones o facturas en la misma consulta).</summary>
    public static IQueryable<int> OwnedOrderIds(TeikemDbContext db, int owner)
        => db.Set<SalesOrder>().AsNoTracking().Where(SalesOrderOwnershipRules.OwnedBy(owner)).Select(o => o.SalesOrderId);
}
