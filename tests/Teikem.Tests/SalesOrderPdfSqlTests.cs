using Teikem.Domain.Sales;
using Teikem.Domain.Tenancy;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using UglyToad.PdfPig;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-15 (requerimiento 13) — el PDF de la orden de venta contra SQL Server REAL (los tres scripts de producción y el DI real; <see cref="RealOrdersFixture"/>;
/// se omite sin TEIKEM_TEST_SQLSERVER): las consultas del servicio se traducen, el documento lleva los datos y los totales GUARDADOS de la orden, el borrador
/// sale marcado, el idioma es el de la petición y una orden que no existe es 404 (el mismo camino que GET /sales-orders/{id}).
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class SalesOrderPdfSqlTests(RealOrdersFixture fx)
{
    private static SalesOrderRequest Draft(RealWorld w) => new(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
        Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 2m), new SalesOrderLineRequest(w.Products[1].PublicId, 1m) },
        DeliveryMode: SalesDeliveryModes.Delivery, OrderMedium: SalesOrderMediums.Phone, Notes: "Entregar por la puerta de atrás.");

    private static string Text(byte[] pdf)
    {
        using var doc = PdfDocument.Open(pdf);
        return string.Join(" ", doc.GetPages().Select(p => string.Join(" ", p.GetWords().Select(x => x.Text))));
    }

    [SqlServerFact]
    public async Task The_pdf_of_a_real_order_carries_its_data_and_the_saved_totals()
    {
        var w = await fx.NewWorldAsync("PDF de la orden");
        var draft = await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Draft(w), default));

        // el borrador también se imprime, marcado
        var draftModel = await w.ScopedAsync(s => s.Get<SalesOrderPdfService>().ModelAsync(draft.PublicId, default));
        Assert.True(draftModel.IsDraft);
        var draftFile = await w.ScopedAsync(s => s.Get<SalesOrderPdfService>().BuildAsync(draft.PublicId, default));
        Assert.Contains("BORRADOR", Text(draftFile.Content));

        var order = await w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, null, default));
        var model = await w.ScopedAsync(s => s.Get<SalesOrderPdfService>().ModelAsync(order.PublicId, default));
        Assert.False(model.IsDraft);
        Assert.Equal((order.Number, "Farmacia Uno", "C1"), (model.OrderNumber, model.ClientName, model.ClientCode));
        Assert.Equal(SalesDeliveryModes.Delivery, model.DeliveryMode);
        Assert.Contains("Calle 1", model.ConsigneeAddress);
        Assert.Equal("Llamada telefónica", model.OrderMedium);
        Assert.Equal("Entregar por la puerta de atrás.", model.Notes);
        // los totales son los guardados (no se recalculan) y la suma del impuesto mostrado es el impuesto de la orden
        Assert.Equal((order.Subtotal, order.Total), (model.Subtotal, model.Total));
        Assert.Equal(order.TaxAmount + (order.Terms?.ShippingTaxAmount ?? 0m), model.Taxes.Sum(t => t.Amount));
        Assert.Equal(order.Lines.Select(l => (l.Sku, l.QtyOrdered, l.UnitPrice, l.LineSubtotal)), model.Lines.Select(l => (l.Sku, l.Quantity, l.UnitPrice, l.Amount)));

        var file = await w.ScopedAsync(s => s.Get<SalesOrderPdfService>().BuildAsync(order.PublicId, default));
        Assert.Equal($"{order.Number}.pdf", file.FileName);
        var text = Text(file.Content);
        foreach (var expected in new[] { "ORDEN DE VENTA", order.Number, "Farmacia Uno (C1)", "Llamada telefónica", w.Products[0].Sku, w.Products[1].Sku,
                     TenantFormatText.Money(order.Total, model.Format), "Entregar por la puerta de atrás." })
            Assert.Contains(expected, text);
        Assert.DoesNotContain("BORRADOR", text);
    }

    [SqlServerFact]
    public async Task The_language_is_the_one_of_the_request()
    {
        var w = await fx.NewWorldAsync("PDF de la orden: inglés");
        var order = await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Draft(w), default));
        await using var s = w.Scope();
        s.Tenant.Lang = "en";
        var file = await s.Get<SalesOrderPdfService>().BuildAsync(order.PublicId, default);
        var text = Text(file.Content);
        Assert.Contains("SALES ORDER", text);
        Assert.Contains("DRAFT", text);
        Assert.DoesNotContain("ORDEN DE VENTA", text);
    }

    [SqlServerFact]
    public async Task An_order_that_does_not_exist_is_a_404()
    {
        var w = await fx.NewWorldAsync("PDF de la orden: 404");
        await Assert.ThrowsAsync<NotFoundException>(() => w.ScopedAsync(s => s.Get<SalesOrderPdfService>().BuildAsync(Guid.NewGuid(), default)));
    }
}
