using System.Text;
using Teikem.Domain.Billing;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — arreglos de la revisión del precio por paquete (parte 3), contra SQL Server REAL: cada prueba reproduce un defecto encontrado al revisar. La cuenta pura está en
/// PackPriceRulesTests y el paso de los datos en PackPriceSqlTests (O17). Base del ejemplo: unidad $2.00, paquete de 3 por $5.00.
/// </summary>
public sealed class PackPriceReviewSqlTests(RealOrdersFixture fx) : IClassFixture<RealOrdersFixture>
{
    // ---------------------------------------------------------------- ayudantes

    private async Task<RealWorld> WorldAsync(string name, decimal stock = 200m)
    {
        var w = await fx.NewWorldAsync("Revisión: " + name, 1, stock, false);
        await w.SetTriggerAsync(SalesBillingTriggers.OnDispatch);
        await w.ExecAsync($"""
            INSERT dbo.WarehouseZone (WarehouseId, Code, Name, ZoneTypeLookupId, IsActive)
            SELECT {w.WarehouseId}, N'REC', N'Recepción', LookupCodeId, 1 FROM dbo.LookupCode WHERE Entity = N'{LookupDomains.ZoneType}' AND InternalCode = N'{ZoneTypes.Staging}';
            INSERT dbo.WarehouseBin (WarehouseZoneId, WarehouseId, Code, IsActive) VALUES (SCOPE_IDENTITY(), {w.WarehouseId}, N'REC-01', 1);
            """);
        return w;
    }

    private static Task<OfferDto> OfferAsync(RealWorld w, decimal price = 2m, decimal? qty = 3m, decimal? pack = 5m, bool? only = null, Guid? client = null) => w.ScopedAsync(async s =>
    {
        var offers = s.Get<OfferService>();
        var o = await offers.CreateAsync(new OfferRequest("Oferta", s.Get<ITenantClock>().Today, AppliesToAll: client is null), default);
        if (client is Guid c) await offers.AddClientsAsync(o.PublicId, new OfferClientsRequest(new[] { c }), default);
        return await offers.UpsertItemsAsync(o.PublicId, new OfferItemsRequest(new[] { new OfferItemRequest(w.Products[0].PublicId, price, PackQty: qty, PackPrice: pack, PackOnly: only) }), default);
    });

    private static Task EndAsync(RealWorld w, OfferDto o) => w.ScopedAsync(s => s.Get<OfferService>().DeactivateAsync(o.PublicId, default));

    private static Task<PriceListDto> GeneralAsync(RealWorld w, decimal price, decimal? pack = null) => w.ScopedAsync(async s =>
    {
        var lists = s.Get<PriceListService>();
        var l = await lists.CreateAsync(new PriceListRequest("General", s.Get<ITenantClock>().Today, AppliesToAll: true), default);
        await lists.UpsertItemsAsync(l.PublicId, new PriceListItemsRequest(new[] { new PriceListItemRequest(w.Products[0].PublicId, price, pack is null ? null : true, pack) }), default);
        return await lists.PublishAsync(l.PublicId, default);
    });

    private static Task<SalesOrderDto> DraftAsync(RealWorld w, decimal qty, decimal? pending = null) => w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(new SalesOrderRequest(
        w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId, DeliveryMode: SalesDeliveryModes.Delivery,
        Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, qty, null, PendingQuantity: pending) }), default));

    private static async Task<SalesOrderDto> OrderAsync(RealWorld w, decimal qty, decimal? pending = null)
    {
        var draft = await DraftAsync(w, qty, pending);
        return await w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(draft.PublicId, new SalesOrderRequestRequest(false), default));
    }

    /// <summary>Despacha y factura; con issue la deja emitida (si no, en borrador, con su corrida abierta).</summary>
    private static async Task<InvoiceDto> BillAsync(RealWorld w, SalesOrderDto order, decimal qty, bool issue = true)
    {
        if (qty > 0m) await w.DispatchAsync(order.PublicId, order.Lines[0].Id, qty);
        await using var s = w.Scope();
        var billing = s.Get<BillingService>();
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var run = await billing.GenerateAsync(new BillingRunRequest(PeriodStart: today.AddDays(-2), PeriodEnd: today.AddDays(2)), default);
        if (issue) await IssueAsync(w, run.Id);
        return await billing.GetInvoiceAsync(Assert.Single(run.Invoices).PublicId, default);
    }

    private static Task<BillingRunDto> IssueAsync(RealWorld w, int run) => w.ScopedAsync(async s =>
    {
        await s.Get<BillingService>().ReviewAsync(run, default);
        return await s.Get<BillingService>().ApproveAsync(run, default);
    });

    private static async Task<Guid> ReceivedAsync(RealWorld w, SalesOrderDto order, decimal qty)
    {
        await using var s = w.Scope();
        var returns = s.Get<SalesReturnService>();
        var r = await returns.CreateAsync(new SalesReturnRequest(order.PublicId, "NOT_NEEDED", null, new[] { new SalesReturnLineRequest(order.Lines[0].Id, qty) }), default);
        await returns.AuthorizeAsync(r.PublicId, null, default);
        await returns.ReceiveAsync(r.PublicId, new SalesReturnReceiveRequest(new[] { new SalesReturnReceiveLineRequest(r.Lines[0].Id, qty, 0m, TargetBinId: w.BinId) }), default);
        return r.PublicId;
    }

    private static async Task<List<CreditNoteDto>> CreditAsync(RealWorld w, Guid ret)
    {
        await using var s = w.Scope();
        var done = await s.Get<SalesReturnService>().CreditAsync(ret, default);
        var notes = new List<CreditNoteDto>();
        foreach (var n in done.CreditNotes) notes.Add(await s.Get<CreditNoteService>().GetAsync(n.PublicId, default));
        return notes;
    }

    private static async Task<List<CreditNoteDto>> ReturnAsync(RealWorld w, SalesOrderDto order, decimal qty) => await CreditAsync(w, await ReceivedAsync(w, order, qty));

    private static Task<CreditNoteDto> NoteAsync(RealWorld w, InvoiceDto i, decimal? qty, decimal? unit = null, string reason = "RETURN") => w.ScopedAsync(s => s.Get<CreditNoteService>().CreateAsync(
        new CreditNoteRequest(InvoicePublicId: i.PublicId, Reason: reason, Lines: new[] { new CreditNoteLineRequest(i.Lines[0].Id, Quantity: qty, UnitAmount: unit) }), default));

    private static Task<CreditNoteDto> ApproveAsync(RealWorld w, CreditNoteDto n) => w.ScopedAsync(s => s.Get<CreditNoteService>().ApproveAsync(n.PublicId, default));
    private static Task<CreditNoteDto> VoidAsync(RealWorld w, CreditNoteDto n) => w.ScopedAsync(s => s.Get<CreditNoteService>().VoidAsync(n.PublicId, "Error", default));

    private static (decimal Amount, decimal Discount, decimal Net) Money(SalesOrderLineDto l) => (l.LineAmount, l.DiscountAmount, l.LineSubtotal);
    private static (decimal Amount, decimal Discount, decimal Net) Money(InvoiceDto i) => Assert.Single(i.Lines) is var l ? (l.LineAmount, l.DiscountAmount, l.LineSubtotal) : default;

    // ---------------------------------------------------------------- 1: factura en borrador y nota a mano

    [SqlServerFact]
    public async Task R1_a_return_waits_for_the_draft_invoice_that_holds_part_of_the_pack()
    {
        var w = await WorldAsync("factura en borrador");
        await OfferAsync(w);
        var order = await OrderAsync(w, 3m);
        var first = await BillAsync(w, order, 2m);
        var second = await BillAsync(w, order, 1m, issue: false);
        Assert.Equal(((4m, 0m, 4m), (2m, 1m, 1m)), (Money(first), Money(second)));

        var ret = await ReceivedAsync(w, order, 1m);
        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => CreditAsync(w, ret));
        Assert.Equal(CreditNoteRules.DraftInvoiceFirst("MED-1", second.Number), ex.Message);
        ex = await Assert.ThrowsAsync<StatusRuleException>(() => NoteAsync(w, first, 1m));   // la nota a mano, igual
        Assert.Equal(CreditNoteRules.DraftInvoiceFirst(first.Lines[0].Description, second.Number), ex.Message);
        Assert.Equal(0.50m, (await NoteAsync(w, first, 1m, 0.50m, "PRICE_ADJUSTMENT")).Subtotal);   // un ajuste de precio no devuelve unidades: no espera

        // emitida, el crédito es el de lo que se queda: $5.00 − $4.00 = $1.00, sobre la segunda
        await IssueAsync(w, second.RunId!.Value);
        var note = Assert.Single(await CreditAsync(w, ret));
        Assert.Equal((1m, second.PublicId), (note.Subtotal, note.InvoicePublicId!.Value));
    }

    [SqlServerFact]
    public async Task R1_cancelling_the_draft_also_lets_the_return_go_with_what_is_really_billed()
    {
        var w = await WorldAsync("borrador cancelado");
        await OfferAsync(w);
        var order = await OrderAsync(w, 3m);
        var first = await BillAsync(w, order, 2m);
        var second = await BillAsync(w, order, 1m, issue: false);
        var ret = await ReceivedAsync(w, order, 1m);
        await Assert.ThrowsAsync<StatusRuleException>(() => CreditAsync(w, ret));
        await w.ScopedAsync(s => s.Get<BillingService>().CancelAsync(second.RunId!.Value, "Se rehace", default));
        var note = Assert.Single(await CreditAsync(w, ret));
        Assert.Equal((2m, first.PublicId), (note.Subtotal, note.InvoicePublicId!.Value));   // solo estaban facturadas 2 sueltas ($4.00): se queda con 1 ($2.00)
    }

    [SqlServerFact]
    public async Task R1_a_manual_note_on_the_invoice_without_the_discount_says_which_one_goes_first()
    {
        var w = await WorldAsync("nota a mano");
        await OfferAsync(w);
        var order = await OrderAsync(w, 3m);
        var first = await BillAsync(w, order, 2m);
        var second = await BillAsync(w, order, 1m);
        var ex = await Assert.ThrowsAsync<StatusRuleException>(() => NoteAsync(w, first, 1m));
        Assert.Equal(CreditNoteRules.CreditOtherInvoiceFirst(first.Lines[0].Description, second.Number), ex.Message);
        // en su orden, cada una su monto y todo cuadra: $1.00 + $2.00 + $2.00 = $5.00
        var amounts = new List<decimal>();
        foreach (var i in new[] { second, first, first }) amounts.Add((await ApproveAsync(w, await NoteAsync(w, i, 1m))).Subtotal);
        Assert.Equal(new[] { 1m, 2m, 2m }, amounts);
        await Assert.ThrowsAsync<StatusRuleException>(() => NoteAsync(w, first, 1m));   // ya no queda nada
    }

    [SqlServerFact]
    public async Task A_voided_and_rebilled_invoice_does_not_move_the_discount_out_of_the_return()
    {
        var w = await WorldAsync("anulada y rehecha");
        await OfferAsync(w);
        var order = await OrderAsync(w, 3m);
        var first = await BillAsync(w, order, 2m);
        var second = await BillAsync(w, order, 1m);
        await w.ScopedAsync(s => s.Get<BillingService>().VoidAsync(first.PublicId, "Error", default));
        var again = await BillAsync(w, order, 0m);
        Assert.Equal((4m, 0m, 4m), Money(again));
        var one = Assert.Single(await ReturnAsync(w, order, 1m));
        Assert.Equal((1m, second.PublicId), (one.Subtotal, one.InvoicePublicId!.Value));   // la última factura no tiene el descuento que se pierde
        Assert.Equal(4m, (await ReturnAsync(w, order, 2m)).Sum(n => n.Subtotal));
    }

    // ---------------------------------------------------------------- 2 y 11: confirmar lo pendiente

    [SqlServerFact]
    public async Task R2_confirming_in_an_addition_keeps_the_pack_even_if_the_same_price_comes_from_somewhere_else()
    {
        var w = await WorldAsync("adición");
        await w.ExecAsync($"UPDATE dbo.Product SET SalePrice = 2 WHERE ProductId = {w.Products[0].Id}");
        var offer = await OfferAsync(w);
        var order = await OrderAsync(w, 6m, 3m);
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 1m);
        await EndAsync(w, offer);
        var parent = await w.ScopedAsync(s => s.Get<SalesOrderService>().ConfirmPendingAsync(order.PublicId, order.Lines[0].Id, new SalesPendingConfirmRequest(3m), default));
        var addition = await w.GetAsync(Assert.Single(parent.Additions!).PublicId);
        Assert.Equal(((6m, 1m, 5m), 3m), (Money(addition.Lines[0]), addition.Lines[0].PackQty!.Value));
    }

    [SqlServerFact]
    public async Task R11_all_that_is_pending_can_always_be_confirmed_and_a_part_follows_the_rule_of_today()
    {
        foreach (var collected in new[] { false, true })   // en la misma línea y en una adición
        {
            var w = await WorldAsync("todo lo pendiente " + collected);
            var offer = await OfferAsync(w, 2m, null, null);
            await GeneralAsync(w, 2.50m, 6m);
            var order = await OrderAsync(w, 5m, 2m);
            if (collected) await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 1m);
            await EndAsync(w, offer);
            Task<SalesOrderDto> Confirm(decimal? qty) => w.ScopedAsync(s => s.Get<SalesOrderService>().ConfirmPendingAsync(order.PublicId, order.Lines[0].Id, new SalesPendingConfirmRequest(qty), default));
            Assert.Equal(SalesPackRules.NotMultiple("MED-1", 6m), Assert.Single((await Assert.ThrowsAsync<ValidationException>(() => Confirm(1m))).Errors!["quantity"]));
            var after = await Confirm(collected ? null : 2m);
            Assert.Equal(0m, after.Lines[0].QtyPendingConfirm);
            Assert.Equal(collected ? 4m : 10m, collected ? (await w.GetAsync(Assert.Single(after.Additions!).PublicId)).Subtotal : after.Subtotal);
        }
    }

    // ---------------------------------------------------------------- 3: otro cliente

    [SqlServerFact]
    public async Task R3_another_client_does_not_inherit_the_pack_of_an_offer_that_is_not_for_them()
    {
        var w = await WorldAsync("otro cliente");
        await OfferAsync(w, client: w.ClientPublicId);
        var other = await w.ScalarAsync<Guid>($"""
            INSERT dbo.Client (TenantId, Code, Name, StatusCodeId) SELECT TenantId, N'C2', N'Farmacia Dos', StatusCodeId FROM dbo.Client WHERE ClientId = {w.ClientId};
            SELECT PublicId FROM dbo.Client WHERE ClientId = SCOPE_IDENTITY();
            """);
        Task<SalesOrderDto> Save(Guid order, Guid? client) => w.ScopedAsync(s => s.Get<SalesOrderService>().UpdateAsync(order, new SalesOrderRequest(ClientPublicId: client, ClearConsignee: true,
            Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 7m, 2m) }), default));
        var draft = await DraftAsync(w, 7m);
        Assert.Equal((14m, 2m, 12m), Money(draft.Lines[0]));
        Assert.Equal((14m, 2m, 12m), Money((await Save(draft.PublicId, w.ClientPublicId)).Lines[0]));
        var moved = await Save(draft.PublicId, other);
        Assert.Equal(((14m, 0m, 14m), (decimal?)null), (Money(moved.Lines[0]), moved.Lines[0].PackQty));
    }

    // ---------------------------------------------------------------- 4: ajuste a mano de la factura

    [SqlServerFact]
    public async Task R4_a_manual_amount_and_back_leaves_the_line_as_it_was_and_the_next_invoice_is_not_touched()
    {
        var w = await WorldAsync("ajuste");
        await OfferAsync(w);
        var order = await OrderAsync(w, 7m);
        var invoice = await BillAsync(w, order, 4m, issue: false);
        Assert.Equal((8m, 1m, 7m), Money(invoice));
        Task<InvoiceDto> Adjust(decimal unit) => w.ScopedAsync(s => s.Get<BillingService>().AdjustLineAsync(invoice.PublicId, invoice.Lines[0].Id, new InvoiceLineAdjustRequest(unit, "Ajuste"), default));
        Assert.Equal((0.80m, 0.80m, 0m), Money(await Adjust(0.20m)));
        Assert.Equal((0.20m, 0.20m, 0m), Money(await Adjust(0.05m)));
        Assert.Equal((8m, 1m, 7m), Money(await Adjust(2m)));
        Assert.Equal((0m, 0m, 0m), Money(await Adjust(0m)));   // cortesía
        await IssueAsync(w, invoice.RunId!.Value);
        var next = await BillAsync(w, order, 3m);
        Assert.Equal((6m, 1m, 5m), Money(next));   // 7 cuestan $12.00 y 4, $7.00: las 3 siguientes, $5.00
        // y la devolución sigue la misma cuenta: de 7 a 6, $2.00; de 6 a 5, $1.00
        Assert.Equal((2m, 1m), (Assert.Single(await ReturnAsync(w, order, 1m)).Subtotal, Assert.Single(await ReturnAsync(w, order, 1m)).Subtotal));
    }

    // ---------------------------------------------------------------- 5: precios de 3 y 4 decimales

    [SqlServerFact]
    public async Task R5_prices_with_fractions_of_a_cent_add_up_and_do_not_block_the_return()
    {
        var w = await WorldAsync("fracciones de centavo");
        await OfferAsync(w, 1.125m, 50m, 53.44m);
        var order = await OrderAsync(w, 50m);
        Assert.Equal(53.44m, order.Subtotal);
        var (first, second) = (await BillAsync(w, order, 48m), await BillAsync(w, order, 2m));
        Assert.Equal((53.44m, 0m), (first.Subtotal, second.Subtotal));
        var note = Assert.Single(await ReturnAsync(w, order, 1m));   // se queda con 49, que sueltas habrían costado más
        Assert.Equal(0m, note.Subtotal);
        Assert.Equal("APPROVED", (await ApproveAsync(w, note)).Status);
        Assert.Equal(53.44m, (await ReturnAsync(w, order, 49m)).Sum(n => n.Subtotal));

        w = await WorldAsync("diezmilésimas");
        await OfferAsync(w, 0.0875m, 100m, 7.88m);
        order = await OrderAsync(w, 100m);
        (first, second) = (await BillAsync(w, order, 91m), await BillAsync(w, order, 9m));
        Assert.Equal((7.88m, 7.88m, 0m), (order.Subtotal, first.Subtotal, second.Subtotal));
        await using var s = w.Scope();
        var file = await s.Get<QuickBooksService>().ExportAsync(new QuickBooksExportRequest(), default);
        var iif = Encoding.Latin1.GetString(Convert.FromBase64String(file.ContentBase64)).Split("\r\n").Select(x => x.Split('\t')).ToList();
        foreach (var x in new[] { "TRNS", "SPL" })
            Assert.Equal(x == "TRNS" ? 7.88m : -7.88m, iif.Where(r => r[0] == x).Sum(r => decimal.Parse(r[6], System.Globalization.CultureInfo.InvariantCulture)));
    }

    // ---------------------------------------------------------------- 6: notas en borrador

    [SqlServerFact]
    public async Task R6_a_draft_note_is_approved_for_what_it_is_worth_at_that_moment()
    {
        var w = await WorldAsync("nota en borrador");
        await OfferAsync(w);
        var order = await OrderAsync(w, 7m);
        var invoice = await BillAsync(w, order, 7m);
        var (n1, n2) = (await NoteAsync(w, invoice, 1m), await NoteAsync(w, invoice, 1m));
        Assert.Equal((2m, 1m), (n1.Subtotal, n2.Subtotal));
        await VoidAsync(w, n1);
        n2 = await ApproveAsync(w, n2);   // de 7 a 6
        Assert.Equal((2m, 0m, 2m), (n2.Subtotal, n2.Lines[0].DiscountAmount, n2.Total));
        // sin cambios de por medio, aprobar en cualquier orden no mueve nada
        var (n3, n4) = (await NoteAsync(w, invoice, 1m), await NoteAsync(w, invoice, 1m));
        Assert.Equal((1m, 2m), (n3.Subtotal, n4.Subtotal));   // de 6 a 5 y de 5 a 4
        Assert.Equal((2m, 1m), ((await ApproveAsync(w, n4)).Subtotal, (await ApproveAsync(w, n3)).Subtotal));
    }

    [SqlServerFact]
    public async Task R6_two_notes_or_two_returns_at_once_do_not_use_the_same_picture()
    {
        var w = await WorldAsync("a la vez");
        await OfferAsync(w);
        var order = await OrderAsync(w, 12m);
        var invoice = await BillAsync(w, order, 12m);   // $20.00
        var notes = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Task.Run(() => NoteAsync(w, invoice, 1m))));
        Assert.Equal(new[] { 1m, 1m, 2m, 2m }, notes.Select(n => n.Subtotal).OrderBy(x => x));   // de 12 a 8: $20.00 − $14.00 = $6.00
        var (a, b) = (await ReceivedAsync(w, order, 1m), await ReceivedAsync(w, order, 1m));
        var credits = await Task.WhenAll(Task.Run(() => CreditAsync(w, a)), Task.Run(() => CreditAsync(w, b)));
        Assert.Equal(14m - 10m, credits.SelectMany(c => c).Sum(n => n.Subtotal));
        Assert.Equal(2m, await w.ScalarAsync<decimal>($"SELECT QtyCredited FROM dbo.SalesOrderLine WHERE SalesOrderLineId = {order.Lines[0].Id}"));
    }

    // ---------------------------------------------------------------- 10: la copia «solo por paquete»

    [SqlServerFact]
    public async Task R10_a_line_sold_by_pack_only_is_changed_in_its_multiples_after_the_offer_ends()
    {
        var w = await WorldAsync("solo por paquete");
        var offer = await OfferAsync(w, only: true);
        var order = await OrderAsync(w, 6m);
        await EndAsync(w, offer);
        var line = order.Lines[0].Id;
        var bad = SalesPackRules.NotMultiple("MED-1", 3m);
        Assert.Equal(bad, Assert.Single((await Assert.ThrowsAsync<ValidationException>(() => w.ScopedAsync(s => s.Get<SalesOrderService>().ModifyLineAsync(order.PublicId, line, new SalesOrderLineModifyRequest(7m), default)))).Errors!["quantity"]));
        var preview = await Assert.ThrowsAnyAsync<Exception>(async () =>
        {
            var p = await w.ScopedAsync(s => s.Get<SalesOrderChangeService>().PreviewAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line, 7m)), default));
            if (p.Blockers.Count > 0) throw new InvalidOperationException(string.Join(" ", p.Blockers.Select(b => b.ToString())));
        });
        Assert.Contains(bad, preview is ValidationException v ? v.Errors!["quantity"].Single() : preview.Message);
        Assert.Contains(bad, (await Assert.ThrowsAsync<ValidationException>(() => w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line, 7m))))).Errors!["quantity"]);
        Assert.Equal(3m, (await w.ScopedAsync(s => s.Get<SalesOrderService>().OwnOptionsAsync(order.PublicId, default))).Lines[0].PackQty);

        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line, 9m)));
        Assert.Equal((18m, 3m, 15m), Money((await w.GetAsync(order.PublicId)).Lines[0]));
        // con otro precio deja de ser la de la oferta: vale la regla de hoy (suelto)
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, RealOrdersKit.Qty(line, 7m), new SalesOrderChangeLineOp(ChangeOpKinds.Price, line, UnitPrice: 2.10m)));
        Assert.Equal((14.70m, 0m, 14.70m), Money((await w.GetAsync(order.PublicId)).Lines[0]));
    }

    // ---------------------------------------------------------------- 12: el ítem de QuickBooks

    [SqlServerFact]
    public async Task R12_a_renamed_discount_item_is_created_again_in_the_file()
    {
        var w = await WorldAsync("QuickBooks");
        await OfferAsync(w);
        var order = await OrderAsync(w, 12m);
        async Task<(string New, string Used)> Export()
        {
            var file = await w.ScopedAsync(s => s.Get<QuickBooksService>().ExportAsync(new QuickBooksExportRequest(), default));
            var rows = Encoding.Latin1.GetString(Convert.FromBase64String(file.ContentBase64)).Split("\r\n").Select(x => x.Split('\t')).ToList();
            var names = new[] { "Discount", "Dto. paquete" };
            return (string.Join(",", rows.Where(r => r[0] == "INVITEM" && r[2] == "DISC").Select(r => r[1])), string.Join(",", rows.Where(r => r[0] == "SPL" && names.Contains(r[12])).Select(r => r[12]).Distinct()));
        }
        Task Name(string item) => w.ScopedAsync(s => s.Get<QuickBooksService>().UpdateSettingsAsync(new QuickBooksSettingsRequest(DiscountItem: item), default));
        Task Confirm(InvoiceDto i) => w.ScopedAsync(s => s.Get<QuickBooksService>().ConfirmAsync(new QuickBooksConfirmRequest(new[] { i.PublicId }), default));

        var first = await BillAsync(w, order, 3m);
        Assert.Equal(("Discount", "Discount"), await Export());
        await Name("Dto. paquete");   // lo cambian entre el archivo y la confirmación: allá existe «Discount»
        await Confirm(first);
        var second = await BillAsync(w, order, 3m);
        Assert.Equal(("Dto. paquete", "Dto. paquete"), await Export());
        await Confirm(second);
        var third = await BillAsync(w, order, 3m);
        Assert.Equal(("", "Dto. paquete"), await Export());
        await Name("Discount");   // de vuelta al primero, que ya existe
        Assert.Equal(("", "Discount"), await Export());
        await Confirm(third);
    }
}
