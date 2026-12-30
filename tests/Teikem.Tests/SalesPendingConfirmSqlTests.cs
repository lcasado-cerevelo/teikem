using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Teikem.Infrastructure.Wms;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 9) — PEDIDOS PARCIALES contra SQL Server REAL (los tres scripts de producción con la sección «Pedidos parciales» y el DI real;
/// <see cref="RealOrdersFixture"/>: base desechable que se borra al terminar; se omite sin TEIKEM_TEST_SQLSERVER). Lo por confirmar no reserva ni suma al total;
/// confirmar reserva (con backorder y múltiplo), descartar exige motivo y no toca inventario, con algo recolectado lo confirmado nace como adición, la orden no
/// queda despachada con algo por confirmar, cerrar con faltante se niega y otra persona sin sales.modify recibe 403. Cada paso deja su nota en la bitácora.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesPendingConfirmSqlTests(RealOrdersFixture fx)
{
    private static SalesOrderRequest Req(RealWorld w, params (int Product, decimal Qty, decimal? Pending)[] lines)
        => new(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId, DeliveryMode: SalesDeliveryModes.Delivery,
            Lines: lines.Select(l => new SalesOrderLineRequest(w.Products[l.Product].PublicId, l.Qty, PendingQuantity: l.Pending)).ToList());

    private static async Task<SalesOrderDto> DraftAsync(RealWorld w, params (int Product, decimal Qty, decimal? Pending)[] lines)
        => await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Req(w, lines), default));

    private static async Task<SalesOrderDto> RequestedAsync(RealWorld w, params (int Product, decimal Qty, decimal? Pending)[] lines)
    {
        var draft = await DraftAsync(w, lines);
        return await w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default));
    }

    /// <summary>Como el administrador (null) o como otra persona de la compañía, sin ser administrador de la plataforma.</summary>
    private static async Task<T> As<T>(RealWorld w, int? user, Func<RealScope, Task<T>> f)
    {
        await using var s = w.Scope(user, platformAdmin: user is null);
        return await f(s);
    }

    private static Task<SalesOrderDto> ConfirmAsync(RealWorld w, Guid order, int line, decimal? qty = null, bool backorder = false, int? user = null)
        => As(w, user, s => s.Get<SalesOrderService>().ConfirmPendingAsync(order, line, new SalesPendingConfirmRequest(qty, backorder ? true : null), default));

    private static Task<SalesOrderDto> DiscardAsync(RealWorld w, Guid order, int line, decimal? qty, string? reason, int? user = null)
        => As(w, user, s => s.Get<SalesOrderService>().DiscardPendingAsync(order, line, new SalesPendingDiscardRequest(qty, reason), default));

    private static Task<decimal> ReservedAsync(RealWorld w, int productIndex = 0)
        => w.ScalarAsync<decimal>($"SELECT ISNULL(SUM(QtyReserved), 0) FROM dbo.StockBalance WHERE TenantId = {w.TenantId} AND ProductId = {w.Products[productIndex].Id}");

    /// <summary>Notas en la bitácora de la orden (el JSON escapa los acentos: buscar solo texto sin ellos).</summary>
    private static Task<int> AuditNotesAsync(RealWorld w, string like)
        => w.ScalarAsync<int>($"SELECT COUNT(*) FROM dbo.AuditLog WHERE TenantId = {w.TenantId} AND ChangesJson LIKE N'%{like.Replace("'", "''")}%'");

    [SqlServerFact]
    public async Task What_is_pending_neither_reserves_nor_adds_to_the_total_and_the_list_marks_it()
    {
        var w = await fx.NewWorldAsync("Parcial: reserva y total");
        // MED-1 a $10: 10 pedidas, 4 por confirmar; MED-2 a $20: 3 todas por confirmar (pedido 0 sin cerrar: el CHECK relajado lo acepta)
        var draft = await DraftAsync(w, (0, 10m, 4m), (1, 3m, 3m));
        Assert.Equal((6m, 4m, 40m), (draft.Lines[0].QtyOrdered, draft.Lines[0].QtyPendingConfirm, draft.Lines[0].PendingConfirmAmount));
        Assert.Equal((0m, 3m, 60m, false), (draft.Lines[1].QtyOrdered, draft.Lines[1].QtyPendingConfirm, draft.Lines[1].PendingConfirmAmount, draft.Lines[1].IsRemoved));
        Assert.Equal(60m, draft.Subtotal);   // solo lo confirmado
        Assert.True(draft.HasPendingConfirm);
        Assert.Equal(100m, draft.PendingConfirmAmount);
        Assert.Equal("DRAFT_IN_PLACE", draft.PendingConfirmRoute);

        var order = await w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default));
        Assert.Equal(SalesOrderStatuses.Requested, order.Status);
        Assert.Equal((6m, 0m), (order.Lines[0].QtyReserved, order.Lines[1].QtyReserved));
        Assert.Equal(6m, await ReservedAsync(w, 0));
        Assert.Equal(0m, await ReservedAsync(w, 1));
        Assert.Equal(60m, order.Total);
        Assert.Equal("IN_PLACE", order.PendingConfirmRoute);
        Assert.Equal(7m, await w.ScalarAsync<decimal>($"SELECT PendingConfirmQty FROM dbo.SalesOrder WHERE PublicId = '{order.PublicId}'"));

        // la lista: el distintivo, lo por confirmar aparte y el filtro «Con líneas por confirmar»
        await using (var s = w.Scope())
        {
            var svc = s.Get<SalesOrderService>();
            var all = await svc.ListAsync(null, null, null, false, null, null, 0, 50, default);
            var row = Assert.Single(all.Items);
            Assert.True(row.HasPendingConfirm);
            Assert.Equal(100m, row.PendingConfirmAmount);
            Assert.Equal(60m, row.Total);
            Assert.Single((await svc.ListAsync(null, null, null, false, null, null, 0, 50, default, pendingConfirmOnly: true)).Items);
        }
        await w.AssertInvariantsAsync(50m);
    }

    [SqlServerFact]
    public async Task An_order_that_is_all_pending_cannot_be_sent_and_the_pending_quantity_is_validated()
    {
        var w = await fx.NewWorldAsync("Parcial: todo por confirmar");
        var draft = await DraftAsync(w, (0, 5m, 5m));
        var ex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default)));
        Assert.Equal(SalesPendingConfirmRules.NothingConfirmed, Assert.Single(ex.Errors!["lines"]));
        Assert.Equal(0m, await ReservedAsync(w));

        var above = await Assert.ThrowsAsync<ValidationException>(() => DraftAsync(w, (0, 5m, 6m)));
        Assert.Equal(SalesPendingConfirmRules.PendingAboveQuantity, Assert.Single(above.Errors!["lines[0].pendingQuantity"]));
        await w.ExecAsync($"UPDATE dbo.Product SET SellByPack = 1, SalePackQty = 6 WHERE ProductId = {w.Products[0].Id}");
        var pack = await Assert.ThrowsAsync<ValidationException>(() => DraftAsync(w, (0, 12m, 4m)));   // 12 vale, pero 4 por confirmar no es múltiplo de 6
        Assert.Equal(SalesPackRules.NotMultiple(w.Products[0].Sku, 6m), Assert.Single(pack.Errors!["lines[0].pendingQuantity"]));
    }

    [SqlServerFact]
    public async Task Confirming_later_reserves_with_the_backorder_rules_and_leaves_its_note()
    {
        var w = await fx.NewWorldAsync("Parcial: confirmar");
        var order = await RequestedAsync(w, (0, 45m, 35m));   // 10 confirmadas y reservadas; 35 por confirmar; hay 50 en el almacén
        var line = order.Lines[0].Id;
        Assert.Equal(10m, await ReservedAsync(w));

        var part = await ConfirmAsync(w, order.PublicId, line, 5m);
        Assert.Equal((15m, 15m, 30m), (part.Lines[0].QtyOrdered, part.Lines[0].QtyReserved, part.Lines[0].QtyPendingConfirm));
        Assert.Equal(150m, part.Subtotal);
        Assert.Equal(15m, await ReservedAsync(w));
        Assert.Equal(1, await AuditNotesAsync(w, $" 5 de {w.Products[0].Sku} que estaba por confirmar."));

        // otra venta se lleva 30 del inventario: quedan 5 disponibles para las 30 por confirmar → 409 sin tocar nada; con backorder, 5 reservadas y 25 en backorder
        await w.OrderAsync((0, 30m));
        var before = await w.StateAsync();
        var shortage = await Assert.ThrowsAsync<InsufficientStockException>(() => ConfirmAsync(w, order.PublicId, line));
        Assert.Equal(SalesRules.IncreaseShortageMessage(w.Products[0].Sku, 30m, 5m), shortage.Message);
        Assert.Equal(before, await w.StateAsync());
        var rest = await ConfirmAsync(w, order.PublicId, line, backorder: true);
        Assert.Equal((45m, 20m, 25m, 0m), (rest.Lines[0].QtyOrdered, rest.Lines[0].QtyReserved, rest.Lines[0].QtyBackordered, rest.Lines[0].QtyPendingConfirm));
        Assert.False(rest.HasPendingConfirm);
        Assert.Null(rest.PendingConfirmRoute);
        Assert.Equal(450m, rest.Subtotal);

        // ya no queda nada: 409 con el mensaje exacto
        var nothing = await Assert.ThrowsAsync<ConflictException>(() => ConfirmAsync(w, order.PublicId, line));
        Assert.Equal(SalesPendingConfirmRules.NothingPending(1, w.Products[0].Sku), nothing.Message);
        await w.AssertInvariantsAsync(50m);
    }

    [SqlServerFact]
    public async Task Confirming_respects_the_pack_multiple_and_the_quantity_left()
    {
        var w = await fx.NewWorldAsync("Parcial: múltiplos");
        await w.ExecAsync($"UPDATE dbo.Product SET SellByPack = 1, SalePackQty = 6 WHERE ProductId = {w.Products[0].Id}");
        var order = await RequestedAsync(w, (0, 24m, 12m));
        var line = order.Lines[0].Id;
        var pack = await Assert.ThrowsAsync<ValidationException>(() => ConfirmAsync(w, order.PublicId, line, 4m));
        Assert.Equal(SalesPackRules.NotMultiple(w.Products[0].Sku, 6m), Assert.Single(pack.Errors!["quantity"]));
        var above = await Assert.ThrowsAsync<ValidationException>(() => ConfirmAsync(w, order.PublicId, line, 18m));
        Assert.Equal(SalesPendingConfirmRules.AbovePending(w.Products[0].Sku, 12m), Assert.Single(above.Errors!["quantity"]));
        var ok = await ConfirmAsync(w, order.PublicId, line, 6m);
        Assert.Equal((18m, 6m), (ok.Lines[0].QtyOrdered, ok.Lines[0].QtyPendingConfirm));
        await w.AssertInvariantsAsync(50m);
    }

    [SqlServerFact]
    public async Task Discarding_needs_a_reason_and_does_not_touch_the_inventory()
    {
        var w = await fx.NewWorldAsync("Parcial: descartar");
        var order = await RequestedAsync(w, (0, 8m, 3m), (1, 2m, 2m));
        var reason = await Assert.ThrowsAsync<ValidationException>(() => DiscardAsync(w, order.PublicId, order.Lines[0].Id, null, "  "));
        Assert.Equal(SalesPendingConfirmRules.DiscardReasonRequired, Assert.Single(reason.Errors!["reason"]));
        var reservedBefore = await ReservedAsync(w);

        var one = await DiscardAsync(w, order.PublicId, order.Lines[0].Id, 1m, "El cliente solo quiere 7.");
        Assert.Equal((5m, 2m), (one.Lines[0].QtyOrdered, one.Lines[0].QtyPendingConfirm));
        var all = await DiscardAsync(w, order.PublicId, order.Lines[1].Id, null, "No le interesa.");
        Assert.True(all.Lines[1].IsRemoved);   // era todo por confirmar: queda quitada (pedido 0 y cerrada), nunca se borra
        Assert.Equal(reservedBefore, await ReservedAsync(w));
        Assert.Equal(1, await AuditNotesAsync(w, "Motivo: No le interesa."));
        Assert.True(all.HasPendingConfirm);   // quedan 2 de MED-1
        await w.AssertInvariantsAsync(50m);
    }

    [SqlServerFact]
    public async Task With_something_picked_the_confirmed_part_becomes_an_addition_and_the_order_waits_until_it_is_resolved()
    {
        var w = await fx.NewWorldAsync("Parcial: adición");
        var order = await RequestedAsync(w, (0, 6m, 2m), (1, 3m, 1m));   // MED-1: 4 + 2 por confirmar; MED-2: 2 + 1 por confirmar
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 4m);
        await w.DispatchAsync(order.PublicId, order.Lines[1].Id, 2m);
        // todo lo confirmado salió, pero queda algo por confirmar: la orden NO queda despachada (completa)
        var picked = await w.GetAsync(order.PublicId);
        Assert.Equal(SalesOrderStatuses.Partial, picked.Status);
        Assert.Equal("ADDITION", picked.PendingConfirmRoute);

        var confirmed = await ConfirmAsync(w, order.PublicId, order.Lines[0].Id);
        var addition = Assert.Single(confirmed.Additions!);
        Assert.Equal(SalesOrderStatuses.Requested, addition.Status);
        var add = await w.GetAsync(addition.PublicId);
        Assert.Equal(order.PublicId, add.ParentPublicId);
        Assert.Equal((2m, 2m, 10m), (add.Lines[0].QtyOrdered, add.Lines[0].QtyReserved, add.Lines[0].UnitPrice));   // el precio acordado
        Assert.Equal(0m, confirmed.Lines[0].QtyPendingConfirm);
        Assert.Equal(4m, confirmed.Lines[0].QtyOrdered);   // la madre no se toca
        Assert.Equal(SalesOrderStatuses.Partial, confirmed.Status);   // MED-2 sigue por confirmar
        Assert.Equal(1, await AuditNotesAsync(w, $"va en la adici\\u00F3n {addition.Number}."));

        var resolved = await DiscardAsync(w, order.PublicId, order.Lines[1].Id, null, "No lo quiso.");
        Assert.Equal(SalesOrderStatuses.Shipped, resolved.Status);   // resuelto todo, queda despachada
        Assert.False(resolved.HasPendingConfirm);
        Assert.Equal(1, await w.CountAsync("EntityStatusHistory", $"Comment = N'{SalesPendingConfirmRules.ResolvedComment}'"));
        await w.AssertInvariantsAsync(50m);
    }

    [SqlServerFact]
    public async Task Closing_with_shortage_is_refused_while_something_is_pending()
    {
        var w = await fx.NewWorldAsync("Parcial: cerrar con faltante");
        var other = await w.OrderAsync((0, 48m));   // quedan 2 en el almacén
        var order = await w.ScopedAsync(async s =>
        {
            var svc = s.Get<SalesOrderService>();
            var d = await svc.CreateAsync(Req(w, (0, 7m, 2m)), default);
            return await svc.RequestAsync(d.PublicId, new SalesOrderRequestRequest(AllowBackorder: true), default);   // 5 confirmadas: 2 reservadas, 3 en backorder
        });
        Assert.Equal(3m, order.Lines[0].QtyBackordered);
        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().CloseLineAsync(order.PublicId, order.Lines[0].Id, null, default)));
        Assert.Equal(SalesPendingConfirmRules.CloseWithPending(w.Products[0].Sku, 2m), ex.Message);
        Assert.NotEqual(Guid.Empty, other.PublicId);
    }

    [SqlServerFact]
    public async Task In_a_draft_confirming_only_moves_the_quantity_and_somebody_else_gets_a_403()
    {
        var w = await fx.NewWorldAsync("Parcial: borrador y dueño");
        var seller = await w.AddUserAsync("vendedor");
        await w.ExecAsync($"""
            INSERT dbo.UserTenant (UserId, TenantId, IsDefault, StatusCodeId, MfaRequired)
            SELECT {seller}, {w.TenantId}, 1, s.StatusCodeId, 0 FROM dbo.StatusCode s WHERE s.Entity = N'{StatusDomains.MembershipStatus}' AND s.InternalCode = N'{MembershipStatuses.Active}';
            DECLARE @role INT;
            INSERT dbo.Role (TenantId, Name, IsActive, IsSystem) VALUES ({w.TenantId}, N'Rol vendedor', 1, 0);
            SET @role = SCOPE_IDENTITY();
            INSERT dbo.RolePermission (RoleId, PermissionId) SELECT @role, PermissionId FROM dbo.Permission WHERE Code IN (N'{PermissionCatalog.SalesView}', N'{PermissionCatalog.SalesCreate}', N'{PermissionCatalog.SalesViewAll}');
            INSERT dbo.UserRole (UserId, RoleId, TenantId) VALUES ({seller}, @role, {w.TenantId});
            """);
        var draft = await DraftAsync(w, (0, 9m, 4m));   // la capturó el administrador
        // ve todas las ventas (sales.viewall) pero no tiene sales.editothers ni es la dueña: 403 (2026-12-30; sin sales.viewall sería 404, como cualquier orden ajena)
        var forbidden = await Assert.ThrowsAsync<SalesOthersOrderException>(() => ConfirmAsync(w, draft.PublicId, draft.Lines[0].Id, user: seller));
        Assert.Equal(SalesEditSignatureRules.EditOthersForbidden, forbidden.Message);
        // la que creó un proceso no es de otro vendedor: manda la regla de siempre (el dueño o sales.modify)
        await w.ExecAsync($"UPDATE dbo.SalesOrder SET CreatedBy = NULL, RequestedBy = NULL WHERE PublicId = '{draft.PublicId}'");
        var notOwner = await Assert.ThrowsAsync<ForbiddenException>(() => ConfirmAsync(w, draft.PublicId, draft.Lines[0].Id, user: seller));
        Assert.Equal(SalesPendingConfirmRules.NotOwner, notOwner.Message);

        var confirmed = await ConfirmAsync(w, draft.PublicId, draft.Lines[0].Id, 4m);
        Assert.Equal((SalesOrderStatuses.Draft, 9m, 0m, 0m, 90m), (confirmed.Status, confirmed.Lines[0].QtyOrdered, confirmed.Lines[0].QtyPendingConfirm, confirmed.Lines[0].QtyReserved, confirmed.Subtotal));
        Assert.Equal(0m, await ReservedAsync(w));   // en borrador no se reserva nada
    }
}
