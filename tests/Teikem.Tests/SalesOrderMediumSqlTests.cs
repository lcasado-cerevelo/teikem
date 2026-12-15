using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 11) — medio del pedido contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>; se omite sin
/// TEIKEM_TEST_SQLSERVER): se guarda al crear, se cambia y se quita en el PATCH del borrador (null = sin cambio), un código desconocido es 400 en orderMedium, el
/// detalle lo devuelve con su etiqueta y la adición conserva el de la orden madre.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesOrderMediumSqlTests(RealOrdersFixture fx)
{
    private static SalesOrderRequest Draft(RealWorld w, string? medium) => new(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
        Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 2m) }, DeliveryMode: SalesDeliveryModes.Delivery, OrderMedium: medium);

    [SqlServerFact]
    public async Task The_medium_is_saved_changed_kept_and_cleared_on_the_draft()
    {
        var w = await fx.NewWorldAsync("Medio del pedido: borrador");
        var created = await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Draft(w, "phone"), default));
        Assert.Equal(("PHONE", "Llamada telefónica"), (created.Terms!.OrderMedium, created.Terms.OrderMediumLabel));
        Assert.Equal("PHONE", await w.ScalarAsync<string>($"SELECT l.InternalCode FROM dbo.SalesOrder o JOIN dbo.LookupCode l ON l.LookupCodeId = o.OrderMediumLookupId WHERE o.PublicId = '{created.PublicId}'"));

        // sin el campo no cambia; con otro código cambia; vacío lo quita
        var same = await w.ScopedAsync(s => s.Get<SalesOrderService>().UpdateAsync(created.PublicId, new SalesOrderRequest(Notes: "Otra nota"), default));
        Assert.Equal("PHONE", same.Terms!.OrderMedium);
        var changed = await w.ScopedAsync(s => s.Get<SalesOrderService>().UpdateAsync(created.PublicId, new SalesOrderRequest(OrderMedium: "MESSAGE"), default));
        Assert.Equal("MESSAGE", changed.Terms!.OrderMedium);
        var cleared = await w.ScopedAsync(s => s.Get<SalesOrderService>().UpdateAsync(created.PublicId, new SalesOrderRequest(OrderMedium: ""), default));
        Assert.Null(cleared.Terms!.OrderMedium);
        Assert.Equal(0, await w.CountAsync("SalesOrder", $"PublicId = '{created.PublicId}' AND OrderMediumLookupId IS NOT NULL"));

        // el cambio queda en la bitácora de la orden como los demás campos
        Assert.True(await w.CountAsync("AuditLog", $"EntityId = (SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{created.PublicId}') AND ChangesJson LIKE N'%OrderMediumLookupId%'") > 0);
    }

    [SqlServerFact]
    public async Task An_unknown_medium_is_a_400_on_orderMedium_and_nothing_is_written()
    {
        var w = await fx.NewWorldAsync("Medio del pedido: desconocido");
        var before = await w.CountAsync("SalesOrder");
        var ex = await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Draft(w, "FAX"), default)));
        Assert.Equal(SalesOrderMediums.Invalid, Assert.Single(ex.Errors!["orderMedium"]));
        Assert.Equal(before, await w.CountAsync("SalesOrder"));
    }

    [SqlServerFact]
    public async Task An_addition_keeps_the_medium_of_its_parent()
    {
        var w = await fx.NewWorldAsync("Medio del pedido: adición");
        var draft = await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Draft(w, SalesOrderMediums.Email), default));
        var parent = await w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default));
        var req = new SalesOrderAdditionRequest(new[] { new SalesOrderLineRequest(w.Products[1].PublicId, 1m) }, null, RealOrdersKit.AuthorizedBy, null, null,
            SalesChangeChannels.Phone, null, RealOrdersKit.Reason);
        await w.ScopedAsync(s => s.Get<SalesOrderChangeService>().CreateAdditionAsync(parent.PublicId, req, default));
        Assert.Equal("EMAIL", await w.ScalarAsync<string>(
            $"SELECT l.InternalCode FROM dbo.SalesOrder o JOIN dbo.LookupCode l ON l.LookupCodeId = o.OrderMediumLookupId WHERE o.ParentSalesOrderId = (SELECT SalesOrderId FROM dbo.SalesOrder WHERE PublicId = '{parent.PublicId}')"));
    }
}
