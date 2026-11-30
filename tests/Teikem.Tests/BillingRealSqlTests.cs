using Teikem.Domain.Billing;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Tax;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 249 — BillingService contra SQL Server REAL (antes solo estaba probado con la base en memoria; se omite sin TEIKEM_TEST_SQLSERVER): la base ON_DISPATCH de siempre, la base
/// NUEVA ON_REQUEST (se factura lo pedido sin esperar el despacho; nunca un borrador, una orden cancelada ni una que espera la aprobación del cliente nuevo), la referencia de las
/// órdenes de adición en la descripción, el IVU manual de la línea que llega a la línea de la factura, y el bloqueo de deshacer una recolección ya facturada con ON_DISPATCH /
/// ON_DELIVERY (409) que con ON_REQUEST no aplica.
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class BillingRealSqlTests(RealOrdersFixture fx)
{
    private const decimal Stock = 100m;

    private static BillingRunRequest Period()
        => new(PeriodStart: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-2)), PeriodEnd: DateOnly.FromDateTime(DateTime.UtcNow.AddDays(2)));

    private static async Task<(BillingRunDto Run, InvoiceDto Invoice)> BillAsync(RealWorld w)
    {
        await using var s = w.Scope();
        var billing = s.Get<BillingService>();
        var run = await billing.GenerateAsync(Period(), default);
        return (run, await billing.GetInvoiceAsync(run.Invoices[0].PublicId, default));
    }

    private static IEnumerable<InvoiceLineDto> ProductLines(InvoiceDto i) => i.Lines.Where(l => l.ChargeType == BillingCodes.ProductSale);

    private static Task<decimal> InvoicedAsync(RealWorld w, int lineId)
        => w.ScalarAsync<decimal>($"SELECT QtyInvoiced FROM dbo.SalesOrderLine WHERE SalesOrderLineId = {lineId}");

    // ---------------------------------------------------------------- ON_DISPATCH

    [SqlServerFact]
    public async Task ON_DISPATCH_invoices_only_what_was_dispatched_once_and_the_second_run_finds_nothing()
    {
        var w = await fx.NewWorldAsync("Facturación: al despachar", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnDispatch);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;

        var nothing = await Assert.ThrowsAsync<StatusRuleException>(() => BillAsync(w));   // pedido pero sin despachar: nada
        Assert.Equal(BillingRules.NothingToBill, nothing.Message);

        await w.DispatchAsync(order.PublicId, lineId, 4m);
        var (_, invoice) = await BillAsync(w);
        var line = Assert.Single(ProductLines(invoice));
        Assert.Equal((4m, 10m, 40m), (line.Quantity, line.UnitAmount, line.LineSubtotal));
        Assert.Equal(4m, await InvoicedAsync(w, lineId));

        var again = await Assert.ThrowsAsync<StatusRuleException>(() => BillAsync(w));
        Assert.Equal(BillingRules.NothingToBill, again.Message);

        await w.DispatchAsync(order.PublicId, lineId, 6m);
        var (_, second) = await BillAsync(w);
        Assert.Equal(6m, Assert.Single(ProductLines(second)).Quantity);
        Assert.Equal(10m, await InvoicedAsync(w, lineId));
        await w.AssertInvariantsAsync(Stock);
    }

    // ---------------------------------------------------------------- ON_REQUEST

    [SqlServerFact]
    public async Task ON_REQUEST_invoices_what_was_ordered_without_waiting_for_the_dispatch_and_skips_drafts_cancelled_and_awaiting_approval_orders()
    {
        var w = await fx.NewWorldAsync("Facturación: al solicitar", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        var billable = await w.OrderAsync((0, 10m));
        var draft = await w.DraftAsync(0, 7m);
        var cancelled = await w.OrderAsync((0, 5m));
        await w.ScopedAsync(s => s.Get<SalesOrderService>().CancelAsync(cancelled.PublicId, "El cliente ya no lo quiere", default));
        var waiting = await w.OrderAsync((0, 3m));
        await w.ExecAsync($"UPDATE dbo.SalesOrder SET AwaitingClientApproval = 1 WHERE PublicId = '{waiting.PublicId}'");

        var (_, invoice) = await BillAsync(w);

        var line = Assert.Single(ProductLines(invoice));
        Assert.Equal((10m, 100m), (line.Quantity, line.LineSubtotal));
        Assert.Equal(billable.Number, line.SalesOrderNumber);
        Assert.Equal(10m, await InvoicedAsync(w, billable.Lines[0].Id));
        foreach (var other in new[] { draft, cancelled, waiting })
            Assert.Equal(0m, await InvoicedAsync(w, other.Lines[0].Id));
        Assert.Equal(0m, await w.ScalarAsync<decimal>($"SELECT QtyShipped FROM dbo.SalesOrderLine WHERE SalesOrderLineId = {billable.Lines[0].Id}"));   // nada se despachó
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task ON_REQUEST_invoices_the_modified_quantity_and_a_billed_order_no_longer_takes_quantity_changes()
    {
        var w = await fx.NewWorldAsync("Facturación: al solicitar con modificaciones", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;

        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 8m)));   // antes de facturar: se factura lo nuevo
        var (_, first) = await BillAsync(w);
        Assert.Equal(8m, Assert.Single(ProductLines(first)).Quantity);

        // una orden ya facturada solo admite adición: ni bajar ni subir una línea facturada (lo demás se hace con una adición o una nota de crédito)
        foreach (var qty in new[] { 6m, 12m })
        {
            var blocked = await Assert.ThrowsAsync<StatusRuleException>(() => w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, qty))));
            Assert.Equal(SalesChangeRules.Billed, blocked.Message);
        }
        Assert.Equal(8m, await InvoicedAsync(w, lineId));
        var none = await Assert.ThrowsAsync<StatusRuleException>(() => BillAsync(w));
        Assert.Equal(BillingRules.NothingToBill, none.Message);
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task ON_REQUEST_invoices_an_addition_with_the_reference_to_its_parent_and_the_parent_invoices()
    {
        var w = await fx.NewWorldAsync("Facturación: adición", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        var parent = await w.OrderAsync((0, 10m));
        var (_, parentInvoice) = await BillAsync(w);

        var addition = await w.ScopedAsync(s => s.Get<SalesOrderChangeService>().CreateAdditionAsync(parent.PublicId,
            new SalesOrderAdditionRequest(new[] { new SalesOrderLineRequest(w.Products[1].PublicId, 2m) }, null, RealOrdersKit.AuthorizedBy, null, null, SalesChangeChannels.Phone, null,
                RealOrdersKit.Reason), default));
        var additionNumber = (await w.GetAsync(addition.Item.AdditionPublicId!.Value)).Number;

        var (_, invoice) = await BillAsync(w);
        var line = Assert.Single(ProductLines(invoice));
        Assert.Equal(2m, line.Quantity);
        Assert.Equal(additionNumber, line.SalesOrderNumber);
        Assert.Equal(BillingRules.Describe(additionNumber, w.Products[1].Sku, "Producto " + w.Products[1].Sku, parent.Number, new[] { parentInvoice.Number }), line.Description);
        Assert.Contains(parent.Number, line.Description);
        Assert.Contains(parentInvoice.Number, line.Description);
        Assert.Equal(new[] { parentInvoice.Number }, invoice.Complements);
        await w.AssertInvariantsAsync(Stock);
    }

    // ---------------------------------------------------------------- IVU manual en la factura

    [SqlServerFact]
    public async Task A_manual_IVU_on_the_line_reaches_the_invoice_lines_and_the_partial_portions_add_up_to_it()
    {
        var w = await fx.NewWorldAsync("Facturación: IVU manual", stock: Stock, tax: true);
        await using (var s = w.Scope())
        {
            var tax = s.Get<TaxService>();
            await tax.CreateRateAsync(new TaxRateRequest("IVU", "IVU", new DateOnly(2020, 1, 1), null,
                new[] { new TaxComponentDto("STATE", "Estatal", 10.5m), new TaxComponentDto("CITY", "Municipal", 1m) }), default);
            await tax.UpdateSettingsAsync(new TaxSettingsRequest(DefaultRateCode: "IVU"), default);
        }
        await w.SetTriggerAsync(SalesBillingTriggers.OnDispatch);
        var order = await w.OrderAsync((1, 3m));   // 3 × 20.00 = 60.00: al 11.5 % serían 6.90
        var lineId = order.Lines[0].Id;
        Assert.Equal(6.90m, order.TaxAmount);

        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, new SalesOrderChangeLineOp(ChangeOpKinds.Tax, lineId, TaxPct: 1m, Note: "Acuerdo con el cliente")));
        var modified = await w.GetAsync(order.PublicId);
        Assert.Equal((TaxReasons.ManualOverride, 1m, 0.60m), (modified.Lines[0].TaxReason, modified.Lines[0].TaxRatePct, modified.TaxAmount));

        await w.DispatchAsync(order.PublicId, lineId, 1m);
        var (_, first) = await BillAsync(w);
        var l1 = Assert.Single(ProductLines(first));
        Assert.Equal((1m, 1m, 0.20m, false), (l1.Quantity, l1.TaxRatePct, l1.TaxAmount, l1.IsTaxExempt));   // la tercera parte del 1 %, no del 11.5 %

        await w.DispatchAsync(order.PublicId, lineId, 2m);
        var (_, second) = await BillAsync(w);
        var l2 = Assert.Single(ProductLines(second));
        Assert.Equal((2m, 1m, 0.40m), (l2.Quantity, l2.TaxRatePct, l2.TaxAmount));
        Assert.Equal(0.60m, l1.TaxAmount + l2.TaxAmount);   // las porciones suman el IVU manual de la línea, sin centavos perdidos
        Assert.Equal((0.20m, 0.40m), (first.TaxAmount, second.TaxAmount));
        await w.AssertInvariantsAsync(Stock);
    }

    // ---------------------------------------------------------------- deshacer una recolección ya facturada

    [SqlServerFact]
    public async Task Deleting_an_invoiced_pick_is_blocked_with_409_under_ON_DISPATCH_and_ON_DELIVERY_and_allowed_under_ON_REQUEST()
    {
        var w = await fx.NewWorldAsync("Facturación: deshacer lo facturado", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnDispatch);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        var batch = await w.DispatchAsync(order.PublicId, lineId, 4m);
        var (_, invoice) = await BillAsync(w);
        var before = await w.StateAsync();

        foreach (var trigger in new[] { SalesBillingTriggers.OnDispatch, SalesBillingTriggers.OnDelivery })
        {
            await w.SetTriggerAsync(trigger);
            var ex = await Assert.ThrowsAsync<ConflictException>(() => w.ScopedAsync(async s =>
            {
                await s.Get<PickBatchService>().DeleteAsync(batch.PickBatchPublicId, new PickBatchDeleteRequest("Lo pidió el cliente"), default);
                return 0;
            }));
            Assert.Equal(SalesChangeRules.BatchInvoiced(batch.PickBatchNumber, invoice.Number), ex.Message);
            Assert.Equal(before, await w.StateAsync());   // ni recolección deshecha ni inventario movido
        }

        // con ON_REQUEST lo facturado es lo pedido, no lo despachado: deshacer la recolección sí se puede
        await w.SetTriggerAsync(SalesBillingTriggers.OnRequest);
        await w.ScopedAsync(async s =>
        {
            await s.Get<PickBatchService>().DeleteAsync(batch.PickBatchPublicId, new PickBatchDeleteRequest("Lo pidió el cliente"), default);
            return 0;
        });
        var line = Assert.Single((await w.GetAsync(order.PublicId)).Lines);
        Assert.Equal((0m, 10m), (line.QtyShipped, line.QtyReserved));
        Assert.Equal(4m, await InvoicedAsync(w, lineId));   // lo facturado queda como estaba
        await w.AssertInvariantsAsync(Stock);
    }

    [SqlServerFact]
    public async Task A_modification_cannot_undo_an_invoiced_pick_under_ON_DISPATCH_it_is_blocked_as_billed()
    {
        var w = await fx.NewWorldAsync("Facturación: modificar lo facturado", stock: Stock);
        await w.SetTriggerAsync(SalesBillingTriggers.OnDispatch);
        var order = await w.OrderAsync((0, 10m));
        var lineId = order.Lines[0].Id;
        await w.DispatchAsync(order.PublicId, lineId, 4m);
        await BillAsync(w);
        var before = await w.StateAsync();

        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(lineId, 2m))));
        Assert.Equal(SalesChangeRules.Billed, ex.Message);
        Assert.Equal(before, await w.StateAsync());
    }
}
