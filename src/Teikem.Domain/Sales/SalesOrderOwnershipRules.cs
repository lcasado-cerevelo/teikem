using System.Linq.Expressions;

namespace Teikem.Domain.Sales;

/// <summary>
/// 2026-12-15 (pendiente del 2026-12-11, «ventas del vendedor» punto 2) — de quién es una orden de venta para quien NO tiene sales.viewall («Ver las ventas de todos
/// los vendedores»). Lógica pura, probada con xunit; la misma expresión la traduce EF a SQL.
/// Una orden es «de» la persona si es su VENDEDOR (SellerUserId: en borrador, la elección explícita; en las solicitadas, la copia congelada al solicitar) o si ELLA LA
/// CAPTURÓ (CreatedBy, o RequestedBy: quien la creó en la web, en la app o sin conexión). Cuando el vendedor es otra persona distinta de quien la capturó, la ven LOS
/// DOS: el vendedor porque es su venta y quien la capturó porque la tiene que seguir (decisión a confirmar con Luis). Un borrador sin vendedor escogido (vale la
/// propuesta de la ruta) es solo de quien lo capturó hasta que se solicita; una orden «Sin vendedor» capturada por la oficina no es de ningún vendedor.
/// </summary>
public static class SalesOrderOwnershipRules
{
    /// <summary>La condición «la orden es de <paramref name="userId"/>» (para Where de EF).</summary>
    public static Expression<Func<SalesOrder, bool>> OwnedBy(int userId)
        => o => o.SellerUserId == userId || o.CreatedBy == userId || o.RequestedBy == userId;

    /// <summary>La misma regla sobre una orden ya cargada.</summary>
    public static bool IsOwnedBy(SalesOrder order, int userId)
        => order.SellerUserId == userId || order.CreatedBy == userId || order.RequestedBy == userId;

    /// <summary>
    /// 2026-12-30: ¿la orden es de OTRO vendedor para <paramref name="userId"/>? Tiene al menos una persona dueña y no es ninguna de ellas. Una orden sin persona dueña
    /// (la creó un proceso) no es «de otro vendedor».
    /// </summary>
    public static bool IsAnotherSellers(int? sellerUserId, int? createdBy, int? requestedBy, int userId)
        => (sellerUserId ?? createdBy ?? requestedBy) is not null && sellerUserId != userId && createdBy != userId && requestedBy != userId;

    /// <summary>
    /// A quién se acota la vista: null = ve todas (tiene sales.viewall, es administrador de la plataforma o no hay persona: un proceso del sistema); un id = solo
    /// las órdenes de esa persona.
    /// </summary>
    public static int? RestrictTo(int? userId, bool canViewAll, bool isPlatformAdmin = false)
        => canViewAll || isPlatformAdmin || userId is null ? null : userId;
}
