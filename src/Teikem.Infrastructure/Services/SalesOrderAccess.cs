using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence;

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
    /// 2026-12-30 (pedido de Luis) — quién puede VER y quién puede EDITAR una orden de venta. Un solo lugar, que usan las entradas de Órdenes de venta (SalesOrderService),
    /// los endpoints genéricos que cuelgan cosas de una entidad (archivos, contactos y campos personalizados, por <see cref="SalesOrderOwnedEntityResolver"/>) y el historial
    /// de estatus.
    /// - Ver: la suya, o todas con sales.viewall (que sales.editothers trae consigo: PermissionCatalog.Implied). Si no, 404 «Orden de venta no encontrada.».
    /// - Editar: hay que verla. La suya, y la que no tiene persona dueña, sin más. La de otro vendedor, solo con sales.editothers y firmándola con la contraseña propia.
    /// Lo que hace legítimamente quien no es el dueño (aprobar modificaciones o autorizaciones, almacén, backorders, facturación, rechazar un prospecto) no pasa por aquí.
    /// </summary>
    public sealed class SalesOrderAccess(TeikemDbContext db, ITenantContext tenant, PermissionService permissions, ILookupCache lookups)
    {
        private static NotFoundException NotFound() => new("Orden de venta", feminine: true);

        /// <summary>La regla de edición no aplica: administrador de plataforma, llave de API (integración) o proceso sin persona.</summary>
        private bool EditExempt => tenant.IsPlatformAdmin || tenant.UserId is null || ((TenantContext)tenant).IsApiKey;

        /// <summary>null = la persona ve todas las órdenes; un id = solo las suyas.</summary>
        public Task<int?> VisibleOwnerAsync(CancellationToken ct) => SalesOrderVisibility.RestrictToAsync(permissions, tenant, ct);

        /// <summary>404 si la orden no es de quien solo ve las suyas (o no existe en la compañía).</summary>
        public Task EnsureVisibleAsync(Guid publicId, CancellationToken ct) => EnsureVisibleAsync(db.Set<SalesOrder>().Where(o => o.PublicId == publicId), ct);

        /// <inheritdoc cref="EnsureVisibleAsync(Guid, CancellationToken)"/>
        public Task EnsureVisibleAsync(int salesOrderId, CancellationToken ct) => EnsureVisibleAsync(db.Set<SalesOrder>().Where(o => o.SalesOrderId == salesOrderId), ct);

        private async Task EnsureVisibleAsync(IQueryable<SalesOrder> order, CancellationToken ct)
        {
            var owner = await VisibleOwnerAsync(ct);
            if (owner is null) return;
            if (!await order.AsNoTracking().OwnedBy(owner).AnyAsync(ct)) throw NotFound();
        }

        /// <summary>
        /// 404 si no la ve (también la que no tiene persona dueña); la de otro vendedor: 403 sales_edit_others_forbidden sin sales.editothers y 403 edit_signature_required sin
        /// una firma vigente de esta persona para esta orden. Con la firma pasa y la bitácora de la orden dirá que la cambió firmando.
        /// </summary>
        public Task EnsureCanEditAsync(Guid publicId, CancellationToken ct) => EnsureCanEditAsync(db.Set<SalesOrder>().Where(o => o.PublicId == publicId), ct);

        /// <inheritdoc cref="EnsureCanEditAsync(Guid, CancellationToken)"/>
        public Task EnsureCanEditAsync(int salesOrderId, CancellationToken ct) => EnsureCanEditAsync(db.Set<SalesOrder>().Where(o => o.SalesOrderId == salesOrderId), ct);

        private async Task EnsureCanEditAsync(IQueryable<SalesOrder> query, CancellationToken ct)
        {
            db.SignedEditNote = null;
            if (EditExempt) return;
            var me = tenant.UserId!.Value;
            var order = await query.AsNoTracking().FirstOrDefaultAsync(ct) ?? throw NotFound();
            if (await VisibleOwnerAsync(ct) is not null && !SalesOrderOwnershipRules.IsOwnedBy(order, me)) throw NotFound();
            if (!await IsAnotherSellersAsync(order, ct)) return;
            if (!await permissions.HasPermissionAsync(PermissionCatalog.SalesEditOthers, ct)) throw SalesOthersOrderException.Forbidden();
            if (await EditSignatureValidUntilAsync(order.SalesOrderId, ct) is null) throw SalesOthersOrderException.SignatureRequired();
            var name = await db.Users.AsNoTracking().Where(u => u.Id == me).Select(u => u.FullName ?? u.Email).FirstOrDefaultAsync(ct);
            db.SignedEditNote = SalesEditSignatureRules.AuditNote(string.IsNullOrWhiteSpace(name) ? $"usuario {me}" : name);
        }

        /// <summary>
        /// ¿Es de otro vendedor para quien pregunta? SalesOrderOwnershipRules, sin contar las cuentas de servicio: la orden que creó una llave de API o una integración no tiene
        /// persona dueña (hasta que al solicitarse se le fija un vendedor). false para quien está exento.
        /// </summary>
        public async Task<bool> IsAnotherSellersAsync(SalesOrder o, CancellationToken ct)
        {
            if (EditExempt || !SalesOrderOwnershipRules.IsAnotherSellers(o.SellerUserId, o.CreatedBy, o.RequestedBy, tenant.UserId!.Value)) return false;
            var owners = new[] { o.SellerUserId, o.CreatedBy, o.RequestedBy }.Where(u => u is not null).Select(u => u!.Value).Distinct().ToList();
            if (await lookups.TryGetIdAsync(LookupDomains.UserKind, UserKinds.Service, ct) is not int service) return true;
            var services = await db.Users.AsNoTracking().CountAsync(u => owners.Contains(u.Id) && u.UserKindLookupId == service, ct);
            return services < owners.Count;
        }

        /// <summary>Hasta cuándo vale la firma vigente de quien pregunta para esa orden; null = no hay firma o ya venció.</summary>
        public async Task<DateTime?> EditSignatureValidUntilAsync(int salesOrderId, CancellationToken ct)
        {
            if (tenant.UserId is not int me) return null;
            var now = DateTime.UtcNow;
            var until = await db.Set<SalesOrderEditSignature>().AsNoTracking().Where(s => s.SalesOrderId == salesOrderId && s.UserId == me && s.ExpiresAtUtc > now)
                .MaxAsync(s => (DateTime?)s.ExpiresAtUtc, ct);
            return until is DateTime u ? DateTime.SpecifyKind(u, DateTimeKind.Utc) : null;
        }
    }
}
