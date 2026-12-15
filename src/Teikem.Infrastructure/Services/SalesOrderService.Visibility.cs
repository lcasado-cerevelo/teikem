using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-15 — el vendedor solo ve SUS ventas (<see cref="SalesOrderVisibility"/>). Lo usan las entradas del controlador de Órdenes de venta: una orden ajena se responde
/// con 404 «Orden de venta no encontrada.», igual que una de otra compañía (no se revela que existe). Los servicios internos (despacho, entrega, modificaciones,
/// correo) siguen con <see cref="GetAsync"/> sin acotar.
/// </summary>
public sealed partial class SalesOrderService
{
    /// <summary>null = la persona ve todas las órdenes; un id = solo las suyas.</summary>
    public Task<int?> VisibleOwnerAsync(CancellationToken ct) => SalesOrderVisibility.RestrictToAsync(permissions, tenant, ct);

    /// <summary>404 si la orden no existe en la compañía o no es de quien solo ve las suyas.</summary>
    public async Task EnsureVisibleAsync(Guid publicId, CancellationToken ct)
    {
        var owner = await VisibleOwnerAsync(ct);
        if (owner is null) return;
        if (!await db.Set<SalesOrder>().AsNoTracking().Where(o => o.PublicId == publicId).OwnedBy(owner).AnyAsync(ct)) throw NotFound();
    }

    /// <summary>El detalle de la orden para el menú de Ventas: como <see cref="GetAsync"/>, pero 404 si es ajena para quien solo ve las suyas.</summary>
    public async Task<SalesOrderDto> GetVisibleAsync(Guid publicId, CancellationToken ct)
    {
        await EnsureVisibleAsync(publicId, ct);
        return await GetAsync(publicId, ct);
    }
}
