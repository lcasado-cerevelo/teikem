using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Exceptions;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// 2026-12-30 (pedido de Luis) — editar la orden de OTRO vendedor: solo con sales.editothers y firmando esa orden con la contraseña propia. La regla está en
/// <see cref="SalesOrderAccess"/>; aquí la llaman todas las acciones con que un vendedor o la oficina edita la orden (editar, solicitar, enviar, firma del cliente, borrar,
/// cancelar, modificar, adiciones, adjuntos, pedir autorización, confirmar o descartar lo pendiente) y se guarda la firma.
/// </summary>
public sealed partial class SalesOrderService
{
    private SalesOrderAccess Access => new(db, tenant, permissions, lookups);

    /// <inheritdoc cref="SalesOrderAccess.EnsureCanEditAsync(Guid, CancellationToken)"/>
    public Task EnsureCanEditAsync(Guid publicId, CancellationToken ct) => Access.EnsureCanEditAsync(publicId, ct);

    /// <summary>Antes de pedir la contraseña de la firma: la orden existe y la persona la ve (404) y tiene sales.editothers (403). Devuelve su número.</summary>
    public async Task<string> EnsureCanSignAsync(Guid publicId, CancellationToken ct)
    {
        await EnsureVisibleAsync(publicId, ct);
        var number = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.PublicId == publicId).Select(o => o.Number).FirstOrDefaultAsync(ct) ?? throw NotFound();
        if (!await permissions.HasPermissionAsync(PermissionCatalog.SalesEditOthers, ct)) throw SalesOthersOrderException.Forbidden();
        return number;
    }

    /// <summary>Guarda la firma (la contraseña ya se verificó: SalesDraftService) y devuelve hasta cuándo vale.</summary>
    internal async Task<DateTime> RecordEditSignatureAsync(Guid publicId, CancellationToken ct)
    {
        var order = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.PublicId == publicId).Select(o => new { o.SalesOrderId, o.TenantId }).FirstOrDefaultAsync(ct)
                    ?? throw NotFound();
        var now = DateTime.UtcNow;
        var row = new SalesOrderEditSignature
        {
            TenantId = order.TenantId, SalesOrderId = order.SalesOrderId, UserId = T.RequireUserId(), SignedAtUtc = now, ExpiresAtUtc = SalesEditSignatureRules.ExpiresAt(now),
        };
        db.Set<SalesOrderEditSignature>().Add(row);
        await db.SaveChangesAsync(ct);
        return row.ExpiresAtUtc;
    }

    /// <summary>Para el detalle: las órdenes que son de otro vendedor para quien pregunta y hasta cuándo vale su firma (null = sin firma vigente).</summary>
    private async Task<Dictionary<int, DateTime?>> OthersEditViewsAsync(IReadOnlyList<SalesOrder> orders, bool canEditOthers, CancellationToken ct)
    {
        var result = new Dictionary<int, DateTime?>();
        foreach (var o in orders)
            if (await Access.IsAnotherSellersAsync(o, ct))
                result[o.SalesOrderId] = canEditOthers ? await Access.EditSignatureValidUntilAsync(o.SalesOrderId, ct) : null;
        return result;
    }
}
