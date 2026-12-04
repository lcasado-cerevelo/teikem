using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Clients;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 255 — «Mis pedidos» contra SQL Server REAL (estructura, seed y update de producción; las órdenes nacen con el servicio de verdad: borrador, solicitada, historial real): las consultas se traducen, el buscador no distingue
/// mayúsculas, el historial no trae el borrador, y el aislamiento entre clientes de una compañía y entre compañías se sostiene con la base de verdad.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class PortalSalesOrderSqlTests(RealOrdersFixture fx)
{
    private static void AsPortal(RealScope s, int clientId)
    {
        s.Tenant.IsPortal = true;
        s.Tenant.PortalClientId = clientId;
        s.Tenant.ScopedClientIds = new[] { clientId };   // lo que hace TenantContextMiddleware con el claim cid
    }

    private static async Task<SalesOrderDto> RequestedAsync(RealWorld w, Guid clientPublicId, int product, decimal qty, bool request = true)
    {
        await using var s = w.Scope();
        var svc = s.Get<SalesOrderService>();
        var draft = await svc.CreateAsync(new SalesOrderRequest(w.WarehousePublicId, clientPublicId, ConsigneePublicId: clientPublicId == w.ClientPublicId ? w.ConsigneePublicId : null,
            Lines: new[] { new SalesOrderLineRequest(w.Products[product].PublicId, qty) }, DeliveryMode: clientPublicId == w.ClientPublicId ? SalesDeliveryModes.Delivery : SalesDeliveryModes.Pickup), default);
        return request ? await svc.RequestAsync(draft.PublicId, null, default) : draft;
    }

    private static async Task<(int Id, Guid PublicId)> SecondClientAsync(RealWorld w)
    {
        await using var s = w.Scope();
        var db = s.Db;
        var c = new Client
        {
            PublicId = Guid.NewGuid(), TenantId = w.TenantId, Code = "C2", Name = "Farmacia Dos", IsActive = true, CreatedAtUtc = DateTime.UtcNow,
            StatusCodeId = db.StatusCodes.AsNoTracking().Single(x => x.Entity == StatusDomains.ClientStatus && x.InternalCode == ClientStatuses.Active).StatusCodeId,
        };
        db.Clients.Add(c);
        await db.SaveChangesAsync();
        return (c.ClientId, c.PublicId);
    }

    [SqlServerFact]
    public async Task Real_orders_show_only_to_their_client_and_company_and_never_as_drafts()
    {
        var a = await fx.NewWorldAsync("PedidosA");
        var b = await fx.NewWorldAsync("PedidosB");
        var (c2Id, c2Public) = await SecondClientAsync(a);
        var mine = await RequestedAsync(a, a.ClientPublicId, 0, 3m);
        var draft = await RequestedAsync(a, a.ClientPublicId, 1, 1m, request: false);
        var other = await RequestedAsync(a, c2Public, 0, 2m);
        var foreign = await RequestedAsync(b, b.ClientPublicId, 0, 4m);

        await using var s = a.Scope();
        AsPortal(s, a.ClientId);
        var portal = s.Get<PortalSalesOrderService>();

        var page = await portal.ListAsync(null, null, null, null, null, true, 0, 50, default);
        Assert.Equal(new[] { mine.Number }, page.Items.Select(i => i.Number));                                  // sin el borrador, sin el otro cliente, sin la otra compañía
        Assert.Equal(SalesOrderStatuses.Requested, page.Items[0].Status);
        Assert.Equal(mine.Total, page.Items[0].Total);
        Assert.Single((await portal.ListAsync(mine.Number.ToLowerInvariant(), null, null, null, null, true, 0, 50, default)).Items);   // el buscador no distingue mayúsculas
        Assert.Single((await portal.ListAsync("med-1", null, null, null, null, true, 0, 50, default)).Items);                        // por el SKU de lo que lleva
        Assert.Empty((await portal.ListAsync("med-2", null, null, null, null, true, 0, 50, default)).Items);                         // (esa línea solo está en el borrador)
        foreach (var sort in SalesSort) Assert.Single((await portal.ListAsync(null, null, null, null, sort, false, 0, 50, default)).Items);

        var dto = await portal.GetAsync(mine.PublicId, default);
        Assert.Equal(mine.Number, dto.Number);
        Assert.Equal("Farmacia Uno", dto.ConsigneeName);
        var line = Assert.Single(dto.Lines);
        Assert.Equal(("MED-1", 3m, 0m, 3m), (line.Sku, line.QtyOrdered, line.QtyShipped, line.QtyPending));
        Assert.Equal(new[] { SalesOrderStatuses.Requested }, dto.Timeline.Select(e => e.Status));              // el historial real: el nacimiento en borrador no sale

        foreach (var hidden in new[] { draft.PublicId, other.PublicId, foreign.PublicId, Guid.NewGuid() })
            Assert.Equal(404, (await Assert.ThrowsAsync<NotFoundException>(() => portal.GetAsync(hidden, default))).StatusCode);

        // el otro cliente de la misma compañía ve lo suyo y nada más
        await using var s2 = a.Scope();
        AsPortal(s2, c2Id);
        var p2 = s2.Get<PortalSalesOrderService>();
        Assert.Equal(new[] { other.Number }, (await p2.ListAsync(null, null, null, null, null, true, 0, 50, default)).Items.Select(i => i.Number));
        await Assert.ThrowsAsync<NotFoundException>(() => p2.GetAsync(mine.PublicId, default));
    }

    private static readonly string[] SalesSort = PortalSalesOrderService.SortKeys.ToArray();

    [SqlServerFact]
    public async Task A_company_without_the_sales_orders_module_has_no_portal_orders()
    {
        var w = await fx.NewWorldAsync("SinOrdenes");
        var mine = await RequestedAsync(w, w.ClientPublicId, 0, 1m);
        await using (var raw = new Microsoft.Data.SqlClient.SqlConnection(w.ConnectionString))
        {
            await raw.OpenAsync();
            await using var cmd = raw.CreateCommand();
            cmd.CommandText = $"UPDATE dbo.TenantModule SET IsEnabled = 0 WHERE TenantId = {w.TenantId} AND ModuleKey = N'{ModuleKeys.SalesOrders}'";
            await cmd.ExecuteNonQueryAsync();
        }
        await using var s = w.Scope();
        AsPortal(s, w.ClientId);
        s.Get<ModuleService>().Invalidate(w.TenantId);
        var portal = s.Get<PortalSalesOrderService>();
        await Assert.ThrowsAnyAsync<TeikemException>(() => portal.ListAsync(null, null, null, null, null, true, 0, 50, default));
        await Assert.ThrowsAnyAsync<TeikemException>(() => portal.GetAsync(mine.PublicId, default));
        var caps = await s.Get<PortalWarehouseService>().CapabilitiesAsync(default);
        Assert.False(caps.SalesOrders);                                                                         // el menú no ofrece «Mis pedidos»
    }
}
