using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Exceptions;

namespace Teikem.Infrastructure.Exceptions
{
    /// <summary>
    /// 2026-12-30 — 403 al editar la orden de otro vendedor. El código dice cuál de los dos: sales_edit_others_forbidden (no tiene el permiso) o
    /// edit_signature_required (lo tiene, pero hay que firmar ESA orden con su contraseña: la pantalla abre el diálogo de la firma y repite la acción).
    /// </summary>
    public sealed class SalesOthersOrderException : TeikemException
    {
        private SalesOthersOrderException(string message, string code) : base(message, 403, code) { }

        public static SalesOthersOrderException Forbidden() => new(SalesEditSignatureRules.EditOthersForbidden, SalesEditSignatureRules.EditOthersForbiddenCode);
        public static SalesOthersOrderException SignatureRequired() => new(SalesEditSignatureRules.SignatureRequired, SalesEditSignatureRules.SignatureRequiredCode);
    }
}

namespace Teikem.Infrastructure.Services
{
    /// <summary>
    /// 2026-12-30 (pedido de Luis) — editar la orden de OTRO vendedor: solo con sales.editothers y firmando esa orden con la contraseña propia. Un solo punto,
    /// <see cref="EnsureCanEditAsync"/>, que llaman todas las acciones con que un vendedor o la oficina edita la orden (editar, solicitar, enviar, firma del cliente,
    /// borrar, cancelar, modificar, adiciones, adjuntos, pedir autorización, confirmar o descartar lo pendiente). Lo que hace legítimamente quien no es el dueño (aprobar
    /// modificaciones o autorizaciones, almacén, backorders, facturación, rechazar un prospecto) no pasa por aquí.
    /// </summary>
    public sealed partial class SalesOrderService
    {
        /// <summary>
        /// ¿Puede quien pregunta editar esta orden? La suya, y la que no tiene persona dueña, como siempre. La de otro vendedor: 404 si no la ve (sin sales.viewall, igual que el
        /// GET); 403 sales_edit_others_forbidden sin sales.editothers; 403 edit_signature_required sin una firma vigente de esta persona para esta orden. Con la firma pasa y la
        /// bitácora de la orden dirá que la cambió firmando. Exentos: administrador de plataforma (como en la visibilidad), procesos sin persona y llaves de API.
        /// </summary>
        public async Task EnsureCanEditAsync(Guid publicId, CancellationToken ct)
        {
            db.SignedEditNote = null;
            if (tenant.IsPlatformAdmin || T.IsApiKey || tenant.UserId is not int me) return;
            var order = await db.Set<SalesOrder>().AsNoTracking().FirstOrDefaultAsync(o => o.PublicId == publicId, ct) ?? throw NotFound();
            if (!await IsAnotherSellersAsync(order, me, ct)) return;
            if (await VisibleOwnerAsync(ct) is not null) throw NotFound();
            if (!await permissions.HasPermissionAsync(PermissionCatalog.SalesEditOthers, ct)) throw SalesOthersOrderException.Forbidden();
            if (await EditSignatureValidUntilAsync(order.SalesOrderId, me, ct) is null) throw SalesOthersOrderException.SignatureRequired();
            db.SignedEditNote = SalesEditSignatureRules.AuditNote(await CurrentUserNameAsync(ct));
        }

        /// <summary>
        /// ¿Es de otro vendedor para <paramref name="me"/>? SalesOrderOwnershipRules, sin contar las cuentas de servicio: la orden que creó una llave de API o una integración no
        /// tiene persona dueña (hasta que al solicitarse se le fija un vendedor).
        /// </summary>
        private async Task<bool> IsAnotherSellersAsync(SalesOrder o, int me, CancellationToken ct)
        {
            if (!SalesOrderOwnershipRules.IsAnotherSellers(o.SellerUserId, o.CreatedBy, o.RequestedBy, me)) return false;
            var owners = new[] { o.SellerUserId, o.CreatedBy, o.RequestedBy }.Where(u => u is not null).Select(u => u!.Value).Distinct().ToList();
            if (await lookups.TryGetIdAsync(LookupDomains.UserKind, UserKinds.Service, ct) is not int service) return true;
            var services = await db.Users.AsNoTracking().CountAsync(u => owners.Contains(u.Id) && u.UserKindLookupId == service, ct);
            return services < owners.Count;
        }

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

        /// <summary>Hasta cuándo vale la firma vigente de la persona para esa orden; null = no hay firma o ya venció.</summary>
        private async Task<DateTime?> EditSignatureValidUntilAsync(int orderId, int userId, CancellationToken ct)
        {
            var now = DateTime.UtcNow;
            var until = await db.Set<SalesOrderEditSignature>().AsNoTracking().Where(s => s.SalesOrderId == orderId && s.UserId == userId && s.ExpiresAtUtc > now)
                .MaxAsync(s => (DateTime?)s.ExpiresAtUtc, ct);
            return until is DateTime u ? DateTime.SpecifyKind(u, DateTimeKind.Utc) : null;
        }

        private sealed record OthersEditView(bool IsOther, DateTime? SignedUntilUtc);

        /// <summary>
        /// Para el detalle: cuáles de las órdenes son de otro vendedor para quien pregunta y hasta cuándo vale su firma. Vacío para el administrador de plataforma y los procesos
        /// (la regla no les aplica).
        /// </summary>
        private async Task<Dictionary<int, OthersEditView>> OthersEditViewsAsync(IReadOnlyList<SalesOrder> orders, bool canEditOthers, CancellationToken ct)
        {
            var result = new Dictionary<int, OthersEditView>();
            if (tenant.IsPlatformAdmin || T.IsApiKey || tenant.UserId is not int me) return result;
            foreach (var o in orders)
            {
                if (!await IsAnotherSellersAsync(o, me, ct)) continue;
                result[o.SalesOrderId] = new OthersEditView(true, canEditOthers ? await EditSignatureValidUntilAsync(o.SalesOrderId, me, ct) : null);
            }
            return result;
        }
    }
}
