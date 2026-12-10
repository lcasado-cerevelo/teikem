using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Constants;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 269 — fecha del documento de la orden de compra (InMemory con WmsFixture y PurchaseOrderService real): alta con fecha pasada; futura 400; PATCH de orderDate en
/// DRAFT (ya no es inmutable); fuera de DRAFT 422 (capacidad EDIT_PURCHASE_ORDER); esperada menor que la nueva fecha 400; «Quitar fecha esperada»; orden marcada «en
/// QuickBooks» 409. Importación sin cambio de reglas: conserva la fecha del archivo, sin fecha usa hoy y, el hueco arreglado, un archivo sin fecha y con fecha esperada
/// pasada sale en la vista previa con el aviso EXPECTED_IGNORED (como la confirmación, que ya no falla).
/// </summary>
public sealed class PurchaseOrderDateTests
{
    private static DateOnly Today => TenantClock.Default.Today;

    private static Task<WmsFixture> CreateAsync() => WmsFixture.CreateAsync(s =>
    {
        s.AddSingleton<PurchaseOrderService>();
        s.AddSingleton<ImportTemplateService>();
        s.AddSingleton<PurchaseOrderImportService>();
    });

    private static async Task<(PurchaseOrderService Orders, int SupplierId, Guid Warehouse, Guid Product)> WorldAsync(WmsFixture f)
    {
        var w = await f.AddWarehouseAsync("W1");
        var supplier = new Supplier { TenantId = WmsFixture.TenantId, Name = "ACME", IsActive = true };
        f.Db.Set<Supplier>().Add(supplier);
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var p = await f.AddProductAsync("A-1", purchaseCost: 2m);
        return (f.Get<PurchaseOrderService>(), supplier.SupplierId, w.PublicId, p.PublicId);
    }

    private static PurchaseOrderCreateRequest Create(int supplier, Guid wh, Guid product, DateOnly? orderDate = null, DateOnly? expected = null)
        => new(supplier, wh, orderDate, expected, Lines: new[] { new PurchaseOrderLineRequest(product, 3m, 2m) });

    [Fact]
    public async Task Creation_accepts_a_past_date_and_rejects_a_future_one()
    {
        await using var f = await CreateAsync();
        var (orders, supplier, wh, product) = await WorldAsync(f);
        var past = await orders.CreateAsync(Create(supplier, wh, product, Today.AddDays(-3)), default);
        Assert.Equal(Today.AddDays(-3), past.OrderDate);
        var byDefault = await orders.CreateAsync(Create(supplier, wh, product), default);
        Assert.Equal(Today, byDefault.OrderDate);

        var future = await Assert.ThrowsAsync<ValidationException>(() => orders.CreateAsync(Create(supplier, wh, product, Today.AddDays(1)), default));
        Assert.Equal(new[] { "La fecha de la orden no puede ser posterior a hoy." }, future.Errors!["orderDate"]);
    }

    [Fact]
    public async Task Patch_changes_the_order_date_in_draft_validates_the_expected_and_clears_it()
    {
        await using var f = await CreateAsync();
        var (orders, supplier, wh, product) = await WorldAsync(f);
        var po = await orders.CreateAsync(Create(supplier, wh, product, Today, Today.AddDays(5)), default);

        var edited = await orders.UpdateAsync(po.PublicId, new PurchaseOrderPatchRequest(OrderDate: Today.AddDays(-2)), default);
        Assert.Equal((Today.AddDays(-2), (DateOnly?)Today.AddDays(5)), (edited.OrderDate, edited.ExpectedDate));

        var future = await Assert.ThrowsAsync<ValidationException>(() => orders.UpdateAsync(po.PublicId, new PurchaseOrderPatchRequest(OrderDate: Today.AddDays(1)), default));
        Assert.Equal(new[] { PurchaseOrderRules.OrderDateInFuture }, future.Errors!["orderDate"]);

        // la esperada se valida contra los valores resultantes (esperada nueva menor que la fecha nueva → 400)
        var before = await Assert.ThrowsAsync<ValidationException>(() => orders.UpdateAsync(po.PublicId,
            new PurchaseOrderPatchRequest(ExpectedDate: Today.AddDays(-3), OrderDate: Today.AddDays(-1)), default));
        Assert.Equal(new[] { PurchaseOrderRules.ExpectedBeforeOrder }, before.Errors!["expectedDate"]);

        var cleared = await orders.UpdateAsync(po.PublicId, new PurchaseOrderPatchRequest(ClearExpectedDate: true), default);
        Assert.Null(cleared.ExpectedDate);
        Assert.Equal(Today.AddDays(-2), cleared.OrderDate);
    }

    [Fact]
    public async Task Patch_of_the_order_date_needs_the_edit_capability_and_is_409_when_marked_in_quickbooks()
    {
        await using var f = await CreateAsync();
        var (orders, supplier, wh, product) = await WorldAsync(f);
        var po = await orders.CreateAsync(Create(supplier, wh, product, Today), default);

        // marcada «en QuickBooks» (en DRAFT para aislar la regla) → 409; la misma fecha no es un cambio
        var stored = await f.Db.Set<PurchaseOrder>().SingleAsync(p => p.PublicId == po.PublicId);
        stored.QuickBooksAt = DateTime.UtcNow;
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        var qb = await Assert.ThrowsAsync<ConflictException>(() => orders.UpdateAsync(po.PublicId, new PurchaseOrderPatchRequest(OrderDate: Today.AddDays(-1)), default));
        Assert.Equal(PurchaseOrderRules.OrderDateInQuickBooks(po.Number), qb.Message);
        await orders.UpdateAsync(po.PublicId, new PurchaseOrderPatchRequest(OrderDate: Today, Notes: "misma fecha"), default);

        // fuera de DRAFT la capacidad EDIT_PURCHASE_ORDER lo niega (422), como la siembra
        var sent = await orders.CreateAsync(Create(supplier, wh, product, Today), default);
        await orders.SendAsync(sent.PublicId, null, default);
        f.Db.StatusCapabilities.Add(new StatusCapability
        {
            StatusCapabilityId = 1, TenantId = null, EntityTypeLookupId = f.LookupId(LookupDomains.EntityType, EntityTypes.PurchaseOrder),
            StatusCodeId = f.StatusId(StatusDomains.PurchaseOrderStatus, PurchaseOrderStatuses.Sent),
            CapabilityLookupId = f.LookupId(LookupDomains.Capability, Capabilities.EditPurchaseOrder), IsAllowed = false,
        });
        await f.Db.SaveChangesAsync();
        f.Db.ChangeTracker.Clear();
        await Assert.ThrowsAsync<StatusRuleException>(() => orders.UpdateAsync(sent.PublicId, new PurchaseOrderPatchRequest(OrderDate: Today.AddDays(-1)), default));
    }

    [Fact]
    public async Task Import_keeps_the_file_date_uses_today_without_one_and_warns_in_the_preview_about_a_past_expected_date()
    {
        await using var f = await CreateAsync();
        await WorldAsync(f);
        var import = f.Get<PurchaseOrderImportService>();
        var past = Today.AddDays(-10).ToString("yyyy-MM-dd");
        var older = Today.AddDays(-20).ToString("yyyy-MM-dd");
        var csv = "Supplier,Number,Date,Expected,SKU,Qty,Cost\r\n"
                  + $"ACME,CON-FECHA,{past},,A-1,4,2\r\n"
                  + $"ACME,SIN-FECHA,,{older},A-1,5,2\r\n";
        static byte[] B(string s) => Encoding.UTF8.GetBytes(s);

        var preview = await import.ImportAsync("GENERIC", B(csv), "o.csv", commit: false, "DRAFT", null, default);
        var noDate = Assert.Single(preview.Documents, d => d.Number == "SIN-FECHA");
        Assert.Equal(PurchaseOrderImportRules.DocReady, noDate.Status);
        var warn = Assert.Single(noDate.Issues, i => i.Code == PurchaseOrderImportRules.IssueExpectedIgnored);
        Assert.False(warn.Blocking);
        Assert.Equal(PurchaseOrderImportRules.ExpectedIgnored(Today.AddDays(-20), Today), warn.Message);

        var done = await import.ImportAsync("GENERIC", B(csv), "o.csv", commit: true, "DRAFT", null, default);
        Assert.Equal(2, done.Created);
        var rows = await f.Db.Set<PurchaseOrder>().AsNoTracking().ToListAsync();
        Assert.Contains(rows, r => r.OrderDate == Today.AddDays(-10));   // conserva la del archivo (aunque sea pasada: la importada no cambia de reglas)
        Assert.Contains(rows, r => r.OrderDate == Today && r.ExpectedDate == null);   // sin fecha: hoy, y la esperada pasada se dejó fuera
    }
}
