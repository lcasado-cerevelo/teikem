using System.Reflection;
using Microsoft.EntityFrameworkCore;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Billing;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 255 — «Mis pedidos»: las órdenes de venta del cliente en el portal de CUALQUIER compañía con el módulo SALES_ORDERS. Solo las de su cliente y su compañía, nunca borradores; una orden ajena (otro cliente u otra compañía), un
/// borrador o una inexistente responden 404 igual; sin el módulo no hay nada; el DTO no lleva nada interno; y el servicio es de solo lectura.
/// </summary>
public class PortalSalesOrderServiceTests
{
    private sealed record World(WmsFixture F, int C1, int C2, int Warehouse, int ProductA, int ProductB);

    private static async Task<World> WorldAsync(params string[] modules)
    {
        var f = await WmsFixture.CreateAsync();
        f.SetModules(modules);
        var c1 = await f.AddClientAsync("C1");
        var c2 = await f.AddClientAsync("C2");
        var w = await f.AddWarehouseAsync("W1");
        var a = await f.AddProductAsync("SKU-A");
        var b = await f.AddProductAsync("SKU-B");
        return new World(f, c1.ClientId, c2.ClientId, w.WarehouseId, a.ProductId, b.ProductId);
    }

    private static PortalSalesOrderService PortalOf(WmsFixture f, int clientId)
    {
        f.Tenant.IsPortal = true;
        f.Tenant.PortalClientId = clientId;
        f.Tenant.ScopedClientIds = new[] { clientId };   // lo que hace TenantContextMiddleware con el claim cid
        return new PortalSalesOrderService(f.Db, f.Tenant, f.Lookups, f.Get<ModuleService>());
    }

    private static async Task<SalesOrder> OrderAsync(World w, int clientId, string number, string status, DateOnly date, int? tenantId = null, int? parentId = null, params (int ProductId, decimal Qty, decimal Shipped, decimal Price)[] lines)
    {
        var f = w.F;
        var o = new SalesOrder
        {
            PublicId = Guid.NewGuid(), TenantId = tenantId ?? WmsFixture.TenantId, Number = number, WarehouseId = w.Warehouse, ClientId = clientId, RequestedDate = date, RequiredDate = date.AddDays(5),
            StatusCodeId = f.StatusId(SalesCodes.StatusDomain, status), Notes = "nota interna", IsUrgent = true, AwaitingClientApproval = true, ShippingCharge = 5m, ShippingTaxAmount = 0.5m, ParentSalesOrderId = parentId,
            RequestedAtUtc = new DateTime(2026, 11, 1, 12, 0, 0, DateTimeKind.Utc), CreatedAtUtc = DateTime.UtcNow,
        };
        var n = 1;
        foreach (var l in lines.Length == 0 ? new (int ProductId, decimal Qty, decimal Shipped, decimal Price)[] { (w.ProductA, 2m, 0m, 10m) } : lines)
        {
            o.Lines.Add(new SalesOrderLine { TenantId = o.TenantId, LineNo = n++, ProductId = l.ProductId, QtyOrdered = l.Qty, QtyShipped = l.Shipped, UnitPrice = l.Price, TaxAmount = Math.Round(l.Qty * l.Price * 0.1m, 2), PriceSource = "CLIENT_LIST" });
        }
        o.Subtotal = o.Lines.Sum(x => x.QtyOrdered * x.UnitPrice);
        o.TaxAmount = o.Lines.Sum(x => x.TaxAmount);
        f.Db.Set<SalesOrder>().Add(o);
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        return o;
    }

    private static async Task HistoryAsync(WmsFixture f, SalesOrder o, string? from, string to, DateTime at, string? comment = null)
    {
        f.Db.EntityStatusHistories.Add(new EntityStatusHistory
        {
            TenantId = o.TenantId, EntityTypeLookupId = f.LookupId(LookupDomains.EntityType, SalesCodes.EntityType), EntityId = o.SalesOrderId,
            FromStatusCodeId = from is null ? null : f.StatusId(SalesCodes.StatusDomain, from), ToStatusCodeId = f.StatusId(SalesCodes.StatusDomain, to), ChangedAtUtc = at, Comment = comment,
        });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
    }

    [Fact]
    public async Task The_list_has_only_my_clients_orders_without_drafts_and_with_totals_filters_search_and_sort()
    {
        var w = await WorldAsync(ModuleKeys.ClientPortal, ModuleKeys.SalesOrders);
        await using var _ = w.F;
        await OrderAsync(w, w.C1, "OV-1", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 1));
        await OrderAsync(w, w.C1, "OV-2", SalesOrderStatuses.Draft, new DateOnly(2026, 11, 2));
        await OrderAsync(w, w.C1, "OV-3", SalesOrderStatuses.Shipped, new DateOnly(2026, 11, 3), lines: (w.ProductB, 3m, 3m, 20m));
        await OrderAsync(w, w.C2, "OV-9", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 4));

        var portal = PortalOf(w.F, w.C1);
        var page = await portal.ListAsync(null, null, null, null, null, true, 0, 50, default);
        Assert.Equal(new[] { "OV-3", "OV-1" }, page.Items.Select(i => i.Number));                                   // sin borrador, sin el otro cliente; la más nueva primero
        Assert.Equal(2, page.Total);
        var one = page.Items.Single(i => i.Number == "OV-1");
        Assert.Equal((20m, 2m, 5m, 27.5m, 1), (one.Subtotal, one.TaxAmount, one.ShippingCharge, one.Total, one.LineCount));   // 20 + 2 + 5 + 0.5 de IVU del envío

        Assert.Equal(new[] { "OV-3" }, (await portal.ListAsync(null, SalesOrderStatuses.Shipped, null, null, null, true, 0, 50, default)).Items.Select(i => i.Number));
        Assert.Equal(new[] { "OV-1" }, (await portal.ListAsync(null, null, null, new DateOnly(2026, 11, 2), null, true, 0, 50, default)).Items.Select(i => i.Number));
        Assert.Equal(new[] { "OV-3" }, (await portal.ListAsync(null, null, new DateOnly(2026, 11, 2), null, null, true, 0, 50, default)).Items.Select(i => i.Number));
        Assert.Equal(new[] { "OV-3" }, (await portal.ListAsync("SKU-B", null, null, null, null, true, 0, 50, default)).Items.Select(i => i.Number));   // por lo que lleva
        Assert.Equal(new[] { "OV-1" }, (await portal.ListAsync("OV-1", null, null, null, null, true, 0, 50, default)).Items.Select(i => i.Number));
        Assert.Equal(new[] { "OV-1", "OV-3" }, (await portal.ListAsync(null, null, null, null, "number", false, 0, 50, default)).Items.Select(i => i.Number));
        Assert.Equal(new[] { "OV-3", "OV-1" }, (await portal.ListAsync(null, null, null, null, "total", true, 0, 50, default)).Items.Select(i => i.Number));   // 66 y 27.5 con el envío
        Assert.Single((await portal.ListAsync(null, null, null, null, null, true, 1, 1, default)).Items);

        Assert.Equal(new[] { "OV-9" }, (await PortalOf(w.F, w.C2).ListAsync(null, null, null, null, null, true, 0, 50, default)).Items.Select(i => i.Number));
    }

    [Fact]
    public async Task The_list_never_shows_another_company_even_with_my_client_id()
    {
        var w = await WorldAsync(ModuleKeys.ClientPortal, ModuleKeys.SalesOrders);
        await using var _ = w.F;
        var foreignClient = await w.F.AddClientAsync("X1", WmsFixture.OtherTenantId);
        var foreignWarehouse = await w.F.AddWarehouseAsync("WX", WmsFixture.OtherTenantId);
        var foreignProduct = await w.F.AddProductAsync("SKU-X", tenantId: WmsFixture.OtherTenantId);
        await OrderAsync(w, w.C1, "OV-1", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 1));
        // una orden de OTRA compañía que (por un error de datos) trae el mismo ClientId numérico: el filtro de compañía la esconde
        var foreign = await OrderAsync(w with { Warehouse = foreignWarehouse.WarehouseId, ProductA = foreignProduct.ProductId }, foreignClient.ClientId, "OV-X", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 2), WmsFixture.OtherTenantId);

        var portal = PortalOf(w.F, w.C1);
        Assert.Equal(new[] { "OV-1" }, (await portal.ListAsync(null, null, null, null, null, true, 0, 50, default)).Items.Select(i => i.Number));
        await Assert.ThrowsAsync<NotFoundException>(() => portal.GetAsync(foreign.PublicId, default));
        w.F.Tenant.PortalClientId = foreignClient.ClientId;   // aunque la sesión dijera otro cliente, la compañía de la sesión no tiene esa orden
        w.F.Tenant.ScopedClientIds = new[] { foreignClient.ClientId };
        await Assert.ThrowsAsync<NotFoundException>(() => portal.GetAsync(foreign.PublicId, default));
    }

    [Fact]
    public async Task One_order_carries_lines_pending_timeline_without_draft_and_totals_and_hides_other_clients_and_drafts()
    {
        var w = await WorldAsync(ModuleKeys.ClientPortal, ModuleKeys.SalesOrders);
        await using var _ = w.F;
        var mine = await OrderAsync(w, w.C1, "OV-1", SalesOrderStatuses.Partial, new DateOnly(2026, 11, 1), lines: new[] { (w.ProductA, 10m, 4m, 10m), (w.ProductB, 5m, 5m, 20m) });
        var draft = await OrderAsync(w, w.C1, "OV-2", SalesOrderStatuses.Draft, new DateOnly(2026, 11, 2));
        var foreign = await OrderAsync(w, w.C2, "OV-9", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 3));
        await HistoryAsync(w.F, mine, null, SalesOrderStatuses.Draft, new DateTime(2026, 11, 1, 10, 0, 0, DateTimeKind.Utc));
        await HistoryAsync(w.F, mine, SalesOrderStatuses.Draft, SalesOrderStatuses.Requested, new DateTime(2026, 11, 1, 12, 0, 0, DateTimeKind.Utc), "comentario interno");
        await HistoryAsync(w.F, mine, SalesOrderStatuses.Requested, SalesOrderStatuses.Partial, new DateTime(2026, 11, 2, 12, 0, 0, DateTimeKind.Utc));
        var portal = PortalOf(w.F, w.C1);

        var dto = await portal.GetAsync(mine.PublicId, default);
        Assert.Equal(("OV-1", SalesOrderStatuses.Partial), (dto.Number, dto.Status));
        Assert.Equal(2, dto.Lines.Count);
        var l1 = dto.Lines[0];
        Assert.Equal(("SKU-A", 10m, 4m, 6m), (l1.Sku, l1.QtyOrdered, l1.QtyShipped, l1.QtyPending));
        Assert.Equal((100m, 10m), (l1.LineSubtotal, l1.TaxAmount));
        Assert.Equal(0m, dto.Lines[1].QtyPending);
        Assert.Equal((200m, 20m, 5m, 0.5m, 225.5m), (dto.Subtotal, dto.TaxAmount, dto.ShippingCharge, dto.ShippingTaxAmount, dto.Total));
        Assert.Equal(new[] { SalesOrderStatuses.Requested, SalesOrderStatuses.Partial }, dto.Timeline.Select(e => e.Status));   // el borrador no sale
        Assert.Empty(dto.Invoices);

        var a = await Assert.ThrowsAsync<NotFoundException>(() => portal.GetAsync(foreign.PublicId, default));
        var b = await Assert.ThrowsAsync<NotFoundException>(() => portal.GetAsync(draft.PublicId, default));
        var c = await Assert.ThrowsAsync<NotFoundException>(() => portal.GetAsync(Guid.NewGuid(), default));
        Assert.All(new[] { a, b, c }, e => Assert.Equal(404, e.StatusCode));
        Assert.Equal(a.Message, c.Message);                                                                      // sin oráculo
        Assert.Equal(b.Message, c.Message);
    }

    [Fact]
    public async Task Removed_lines_do_not_show_and_closed_lines_have_nothing_pending_and_additions_name_their_parent()
    {
        var w = await WorldAsync(ModuleKeys.ClientPortal, ModuleKeys.SalesOrders);
        await using var _ = w.F;
        var parent = await OrderAsync(w, w.C1, "OV-1", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 1), lines: new[] { (w.ProductA, 10m, 4m, 10m), (w.ProductB, 5m, 0m, 20m) });
        var line = await w.F.Db.Set<SalesOrderLine>().AsTracking().Where(l => l.SalesOrderId == parent.SalesOrderId).OrderBy(l => l.LineNo).ToListAsync();
        line[0].IsClosed = true;                       // cerrada con faltante: lo que faltaba ya no se espera
        line[1].QtyOrdered = 0m; line[1].IsClosed = true;   // quitada por una modificación
        await w.F.Db.SaveChangesAsync();
        w.F.Db.ChangeTracker.Clear();
        var addition = await OrderAsync(w, w.C1, "OV-1A", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 2), parentId: parent.SalesOrderId);
        var portal = PortalOf(w.F, w.C1);

        var dto = await portal.GetAsync(parent.PublicId, default);
        var only = Assert.Single(dto.Lines);
        Assert.Equal((0m, true), (only.QtyPending, only.IsClosed));
        Assert.Equal(1, (await portal.ListAsync("OV-1", null, null, null, "number", false, 0, 10, default)).Items[0].LineCount);   // la quitada no se cuenta
        Assert.Equal("OV-1", (await portal.GetAsync(addition.PublicId, default)).ParentNumber);
        Assert.Null(dto.ParentNumber);
    }

    [Fact]
    public async Task The_order_lists_its_issued_invoices_but_never_drafts_other_clients_or_without_billing()
    {
        var w = await WorldAsync(ModuleKeys.ClientPortal, ModuleKeys.SalesOrders, ModuleKeys.Billing);
        await using var _ = w.F;
        var order = await OrderAsync(w, w.C1, "OV-1", SalesOrderStatuses.Shipped, new DateOnly(2026, 11, 1));
        var lineId = (await w.F.Db.Set<SalesOrderLine>().AsNoTracking().SingleAsync(l => l.SalesOrderId == order.SalesOrderId)).SalesOrderLineId;
        async Task InvoiceAsync(int clientId, string number, string status)
        {
            var inv = new Invoice
            {
                PublicId = Guid.NewGuid(), TenantId = WmsFixture.TenantId, ClientId = clientId, InvoiceNumber = number, StatusCodeId = w.F.StatusId(BillingCodes.InvoiceStatusDomain, status),
                IssueDate = new DateOnly(2026, 11, 5), DueDate = new DateOnly(2026, 12, 5), CurrencyLookupId = 1, Subtotal = 20m, TaxAmount = 2m, IsActive = true,
            };
            inv.Lines.Add(new InvoiceLine { ChargeTypeLookupId = 1, Description = "Venta", Quantity = 2m, UnitAmount = 10m, SalesOrderLineId = lineId });
            w.F.Db.Set<Invoice>().Add(inv);
            await w.F.Db.SaveChangesAsync();
            w.F.Db.ChangeTracker.Clear();
        }
        await InvoiceAsync(w.C1, "FAC-1", InvoiceStatuses.Issued);
        await InvoiceAsync(w.C1, "FAC-2", InvoiceStatuses.Draft);
        await InvoiceAsync(w.C2, "FAC-9", InvoiceStatuses.Issued);   // (dato raro) de otro cliente: nunca se le muestra al dueño de la orden

        var dto = await PortalOf(w.F, w.C1).GetAsync(order.PublicId, default);
        Assert.Equal(new[] { "FAC-1" }, dto.Invoices.Select(i => i.Number));

        w.F.SetModules(ModuleKeys.ClientPortal, ModuleKeys.SalesOrders);   // sin Facturación el cliente no podría abrirlas
        Assert.Empty((await PortalOf(w.F, w.C1).GetAsync(order.PublicId, default)).Invoices);
    }

    [Fact]
    public async Task Without_the_sales_orders_module_the_portal_has_no_orders()
    {
        var w = await WorldAsync(ModuleKeys.ClientPortal);
        await using var _ = w.F;
        var mine = await OrderAsync(w, w.C1, "OV-1", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 1));
        var portal = PortalOf(w.F, w.C1);
        await Assert.ThrowsAnyAsync<TeikemException>(() => portal.ListAsync(null, null, null, null, null, true, 0, 50, default));
        await Assert.ThrowsAnyAsync<TeikemException>(() => portal.GetAsync(mine.PublicId, default));
    }

    [Fact]
    public async Task Without_a_portal_client_in_the_session_nothing_is_read()
    {
        var w = await WorldAsync(ModuleKeys.ClientPortal, ModuleKeys.SalesOrders);
        await using var _ = w.F;
        var mine = await OrderAsync(w, w.C1, "OV-1", SalesOrderStatuses.Requested, new DateOnly(2026, 11, 1));
        var portal = PortalOf(w.F, w.C1);
        w.F.Tenant.PortalClientId = null;   // el cliente nunca sale del request: sin el de la sesión, nada
        await Assert.ThrowsAsync<ForbiddenException>(() => portal.ListAsync(null, null, null, null, null, true, 0, 50, default));
        await Assert.ThrowsAsync<ForbiddenException>(() => portal.GetAsync(mine.PublicId, default));
    }

    [Fact]
    public void The_dtos_carry_nothing_internal()
    {
        var names = new[] { typeof(PortalSalesOrderListItemDto), typeof(PortalSalesOrderDto), typeof(PortalSalesOrderLineDto), typeof(PortalSalesOrderEventDto), typeof(PortalSalesOrderInvoiceRefDto) }
            .SelectMany(t => t.GetProperties().Select(p => p.Name)).ToList();
        Assert.DoesNotContain(names, n => n is "Notes" or "SellerName" or "SellerUserId" or "SalesRouteName" or "WarehouseName" or "RequestedByName" or "AssignedToName" or "IsUrgent" or "AwaitingClientApproval"
            or "PriceSource" or "PriceListName" or "OfferName" or "LotId" or "Components" or "ResolvedUnitPrice" or "IsManualPrice" or "TaxOverrideNote" or "Comment" or "ChangedBy" or "PaymentChanged" or "IsConsignment");
    }

    [Fact]
    public void The_service_is_read_only() => Assert.Equal(new[] { "GetAsync", "ListAsync" }, typeof(PortalSalesOrderService).GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly).Select(m => m.Name).OrderBy(n => n));

    [Fact]
    public void The_controller_needs_the_portal_and_the_sales_orders_module_and_only_reads()
    {
        var t = typeof(PortalSalesOrdersController);
        Assert.NotNull(t.GetCustomAttribute<RequireModuleAttribute>());
        foreach (var m in t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
        {
            Assert.NotNull(m.GetCustomAttribute<RequireModuleAttribute>());
            Assert.NotNull(m.GetCustomAttribute<Microsoft.AspNetCore.Mvc.HttpGetAttribute>());
        }
    }
}
