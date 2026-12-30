using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Teikem.Domain.Billing;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Analytics;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Persistence.Scripts;
using Teikem.Infrastructure.Services;
using UglyToad.PdfPig;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// 2026-12-30 — parte 3 de docs/empaques-y-venta-por-paquete-diseno.md contra SQL Server REAL (los tres scripts de producción y el DI real, en una base propia porque quita y vuelve a
/// crear las columnas; se omite sin TEIKEM_TEST_SQLSERVER): el paso de los datos (O17), la ficha de la oferta y su aviso, el catálogo con y sin conexión, el pedido con el IVU sobre el
/// neto (O1, O3, O9, O14–O16), la factura parcial y la devolución con centavos exactos (O10–O13), que todos los totales coinciden (O18), el PDF (O19) y QuickBooks (O20). Las reglas puras
/// están en PackPriceRulesTests. Base del ejemplo: unidad $2.00, paquete de 3 por $5.00.
/// </summary>
public sealed class PackPriceSqlTests(RealOrdersFixture fx) : IClassFixture<RealOrdersFixture>
{
    // ---------------------------------------------------------------- ayudantes

    /// <summary>Una compañía con el IVU estatal 10.5 % + municipal 1 % y facturación al despachar.</summary>
    private async Task<RealWorld> WorldAsync(string name, int products = 2, decimal stock = 200m, bool tax = true)
    {
        var w = await fx.NewWorldAsync("Paquete en oferta: " + name, products, stock, tax);
        if (tax)
        {
            await using var s = w.Scope();
            await s.Get<TaxService>().CreateRateAsync(new TaxRateRequest("IVU", "IVU", new DateOnly(2020, 1, 1), null,
                new[] { new TaxComponentDto("STATE", "IVU estatal", 10.5m), new TaxComponentDto("CITY", "IVU municipal", 1m) }), default);
            await s.Get<TaxService>().UpdateSettingsAsync(new TaxSettingsRequest(DefaultRateCode: "IVU"), default);
        }
        await w.SetTriggerAsync(SalesBillingTriggers.OnDispatch);
        return w;
    }

    private static Task<OfferDto> OfferAsync(RealWorld w, params OfferItemRequest[] items) => w.ScopedAsync(async s =>
    {
        var offers = s.Get<OfferService>();
        var o = await offers.CreateAsync(new OfferRequest("Oferta", s.Get<ITenantClock>().Today, AppliesToAll: true), default);
        return await offers.UpsertItemsAsync(o.PublicId, new OfferItemsRequest(items), default);
    });

    private static OfferItemRequest Item(RealWorld w, int product, decimal price, decimal? qty = 3m, decimal? pack = 5m, bool? only = null)
        => new(w.Products[product].PublicId, price, PackQty: qty, PackPrice: pack, PackOnly: only);

    private static Task<OfferDto> EditAsync(RealWorld w, OfferDto o, OfferItemPriceRequest r) => w.ScopedAsync(s => s.Get<OfferService>().SetItemPriceAsync(o.PublicId, o.Items[0].Id, r, default));

    private static Task<PriceListDto> GeneralAsync(RealWorld w, int product, decimal price, decimal? pack = null) => w.ScopedAsync(async s =>
    {
        var lists = s.Get<PriceListService>();
        var l = await lists.CreateAsync(new PriceListRequest("General", s.Get<ITenantClock>().Today, AppliesToAll: true), default);
        await lists.UpsertItemsAsync(l.PublicId, new PriceListItemsRequest(new[] { new PriceListItemRequest(w.Products[product].PublicId, price, pack is null ? null : true, pack) }), default);
        return await lists.PublishAsync(l.PublicId, default);
    });

    private static SalesOrderRequest Order(RealWorld w, decimal qty, decimal? price = null, decimal? pending = null) => new(w.WarehousePublicId, w.ClientPublicId, ConsigneePublicId: w.ConsigneePublicId,
        DeliveryMode: SalesDeliveryModes.Delivery, Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, qty, price, PendingQuantity: pending) });

    private static Task<SalesOrderDto> DraftAsync(RealWorld w, decimal qty, decimal? price = null, decimal? pending = null)
        => w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(Order(w, qty, price, pending), default));

    private static Task<SalesOrderDto> RequestAsync(RealWorld w, Guid order, bool backorder = false)
        => w.ScopedAsync(s => s.Get<SalesOrderService>().RequestAsync(order, new SalesOrderRequestRequest(backorder), default));

    /// <summary>Factura lo despachado, revisa y aprueba (queda emitida).</summary>
    private static async Task<InvoiceDto> BillAsync(RealWorld w)
    {
        await using var s = w.Scope();
        var billing = s.Get<BillingService>();
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var run = await billing.GenerateAsync(new BillingRunRequest(PeriodStart: today.AddDays(-2), PeriodEnd: today.AddDays(2)), default);
        await billing.ReviewAsync(run.Id, default);
        await billing.ApproveAsync(run.Id, default);
        return await billing.GetInvoiceAsync(Assert.Single(run.Invoices).PublicId, default);
    }

    /// <summary>Devuelve unidades de la primera línea y crea su nota de crédito (en borrador; con approve, la aprueba).</summary>
    private static async Task<List<CreditNoteDto>> ReturnAsync(RealWorld w, SalesOrderDto order, decimal qty, bool approve = false)
    {
        await using var s = w.Scope();
        var returns = s.Get<SalesReturnService>();
        var r = await returns.CreateAsync(new SalesReturnRequest(order.PublicId, "NOT_NEEDED", null, new[] { new SalesReturnLineRequest(order.Lines[0].Id, qty) }), default);
        await returns.AuthorizeAsync(r.PublicId, null, default);
        await returns.ReceiveAsync(r.PublicId, new SalesReturnReceiveRequest(new[] { new SalesReturnReceiveLineRequest(r.Lines[0].Id, qty, 0m, TargetBinId: w.BinId) }), default);
        var done = await returns.CreditAsync(r.PublicId, default);
        var notes = new List<CreditNoteDto>();
        foreach (var n in done.CreditNotes)
        {
            if (approve) await s.Get<CreditNoteService>().ApproveAsync(n.PublicId, default);
            notes.Add(await s.Get<CreditNoteService>().GetAsync(n.PublicId, default));
        }
        return notes;
    }

    private static Task ReceivingAsync(RealWorld w) => w.ExecAsync($"""
        INSERT dbo.WarehouseZone (WarehouseId, Code, Name, ZoneTypeLookupId, IsActive)
        SELECT {w.WarehouseId}, N'REC', N'Recepción', LookupCodeId, 1 FROM dbo.LookupCode WHERE Entity = N'{LookupDomains.ZoneType}' AND InternalCode = N'{ZoneTypes.Staging}';
        INSERT dbo.WarehouseBin (WarehouseZoneId, WarehouseId, Code, IsActive) VALUES (SCOPE_IDENTITY(), {w.WarehouseId}, N'REC-01', 1);
        """);

    private static (decimal Amount, decimal Discount, decimal Net) Money(SalesOrderLineDto l) => (l.LineAmount, l.DiscountAmount, l.LineSubtotal);

    // ---------------------------------------------------------------- O17: el paso de los datos

    private static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf("2026-12-30 — Precio por paquete en la oferta", StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección «Precio por paquete en la oferta» en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    private static async Task RunSectionAsync(RealWorld w)
    {
        foreach (var batch in Regex.Split(Section(), @"^\s*GO\s*$", RegexOptions.Multiline).Where(b => b.Trim().Length > 0)) await w.ExecAsync(batch);
    }

    private static Task<string> ItemsAsync(RealWorld w) => w.ScalarAsync<string>($"""
        SELECT STRING_AGG(CONCAT(p.Sku, '=', CAST(i.Price AS FLOAT), '/', CAST(i.PackQty AS FLOAT), '/', CAST(i.PackPrice AS FLOAT), '/', i.PackOnly), ' ') WITHIN GROUP (ORDER BY i.OfferItemId)
        FROM dbo.OfferItem i JOIN dbo.Product p ON p.ProductId = i.ProductId WHERE i.TenantId = {w.TenantId}
        """);

    private static Task<string> TotalsAsync(RealWorld w) => w.ScalarAsync<string>($"""
        SELECT CONCAT((SELECT STRING_AGG(CONCAT(Number, ':', Subtotal, '+', TaxAmount), ' ') WITHIN GROUP (ORDER BY SalesOrderId) FROM dbo.SalesOrder WHERE TenantId = {w.TenantId}), ' | ',
            (SELECT STRING_AGG(CONCAT(InvoiceNumber, ':', Subtotal, '+', TaxAmount, '=', Total), ' ') WITHIN GROUP (ORDER BY InvoiceId) FROM dbo.Invoice WHERE TenantId = {w.TenantId}), ' | ',
            (SELECT STRING_AGG(CONCAT(CreditNumber, ':', Subtotal, '+', TaxAmount), ' ') WITHIN GROUP (ORDER BY CreditNoteId) FROM dbo.CreditNote WHERE TenantId = {w.TenantId}), ' | ',
            (SELECT STRING_AGG(CAST(l.LineTotal AS NVARCHAR(40)), ' ') WITHIN GROUP (ORDER BY l.InvoiceLineId) FROM dbo.InvoiceLine l JOIN dbo.Invoice i ON i.InvoiceId = l.InvoiceId WHERE i.TenantId = {w.TenantId}))
        """);

    [SqlServerFact]
    public async Task O17_what_was_there_keeps_its_totals_and_the_offers_of_products_sold_by_pack_keep_their_multiples_and_price()
    {
        var w = await WorldAsync("actualización", products: 5);
        await ReceivingAsync(w);
        // documentos de antes: pedido, factura y nota de crédito sin descuento
        var order = await RequestAsync(w, (await DraftAsync(w, 7m)).PublicId);
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 7m);
        await BillAsync(w);
        await ReturnAsync(w, order, 2m, approve: true);
        var totals = await TotalsAsync(w);

        // MED-1 y MED-2 se venden solo por paquete de 6 en su ficha; MED-3, suelto. Oferta vigente (1, 3 y, quitado, 2), futura (2), desactivada (1) y vencida (1: se puede extender);
        // MED-4 a $0 y MED-5 de 12 en 12 a $0.8334 (12 × $0.8334 = $10.0008)
        await w.ExecAsync($"UPDATE dbo.Product SET SellByPack = 1, SalePackQty = 6 WHERE ProductId IN ({w.Products[0].Id}, {w.Products[1].Id}, {w.Products[3].Id}); UPDATE dbo.Product SET SellByPack = 1, SalePackQty = 12 WHERE ProductId = {w.Products[4].Id}");
        await OfferAsync(w, Item(w, 0, 1.9999m, null, null), Item(w, 2, 3m, null, null), Item(w, 1, 4m, null, null), Item(w, 3, 0m, null, null), Item(w, 4, 0.8334m, null, null));
        await OfferAsync(w, Item(w, 1, 1.50m, null, null));
        await OfferAsync(w, Item(w, 0, 1.75m, null, null));
        await OfferAsync(w, Item(w, 0, 1.25m, null, null));
        await w.ExecAsync($"""
            DECLARE @o TABLE (n INT IDENTITY, id INT); INSERT @o (id) SELECT OfferId FROM dbo.Offer WHERE TenantId = {w.TenantId} ORDER BY OfferId;
            UPDATE i SET IsActive = 0 FROM dbo.OfferItem i JOIN @o o ON o.id = i.OfferId AND o.n = 1 WHERE i.ProductId = {w.Products[1].Id};
            UPDATE x SET ValidFrom = '2099-01-01' FROM dbo.Offer x JOIN @o o ON o.id = x.OfferId AND o.n = 2;
            UPDATE x SET IsActive = 0 FROM dbo.Offer x JOIN @o o ON o.id = x.OfferId AND o.n = 3;
            UPDATE x SET ValidFrom = '2026-01-01', ValidTo = '2026-01-31' FROM dbo.Offer x JOIN @o o ON o.id = x.OfferId AND o.n = 4;
            """);

        // la base «de antes»: sin las columnas y con LineTotal como era
        await w.ExecAsync("""
            ALTER TABLE dbo.OfferItem DROP CONSTRAINT CK_OfferItem_Pack, CK_OfferItem_PackOnly, DF_OfferItem_PackOnly;
            ALTER TABLE dbo.OfferItem DROP COLUMN PackQty, PackPrice, PackOnly;
            ALTER TABLE dbo.SalesOrderLine DROP CONSTRAINT CK_SalesOrderLine_Discount, CK_SalesOrderLine_Pack, DF_SalesOrderLine_DiscountAmount, DF_SalesOrderLine_PackOnly;
            ALTER TABLE dbo.SalesOrderLine DROP COLUMN DiscountAmount, PackQty, PackPrice, PackOnly;
            ALTER TABLE dbo.InvoiceLine DROP COLUMN LineTotal;
            ALTER TABLE dbo.InvoiceLine DROP CONSTRAINT CK_InvoiceLine_Discount, DF_InvoiceLine_DiscountAmount;
            ALTER TABLE dbo.InvoiceLine DROP COLUMN DiscountAmount, OriginalDiscountAmount;
            ALTER TABLE dbo.Invoice DROP COLUMN QuickBooksDiscountItem;
            ALTER TABLE dbo.CreditNoteLine DROP CONSTRAINT CK_CreditNoteLine_Discount, DF_CreditNoteLine_DiscountAmount;
            ALTER TABLE dbo.CreditNoteLine DROP COLUMN DiscountAmount;
            ALTER TABLE dbo.Tenant DROP COLUMN QuickBooksDiscountItem, QuickBooksDiscountAccount;
            """);
        await w.ExecAsync("ALTER TABLE dbo.InvoiceLine ADD LineTotal AS (Quantity * UnitAmount) PERSISTED;");

        await RunSectionAsync(w);
        const string migrated = "MED-1=1.9999/6/11.9994/1 MED-3=3///0 MED-2=4///0 MED-4=0///0 MED-5=0.8334/12/10.0008/1 MED-2=1.5/6/9/1 MED-1=1.75/6/10.5/1 MED-1=1.25/6/7.5/1";
        Assert.Equal(migrated, await ItemsAsync(w));
        Assert.Equal(totals, await TotalsAsync(w));   // ningún total cambió
        Assert.Equal(0m, await w.ScalarAsync<decimal>("SELECT (SELECT SUM(DiscountAmount) FROM dbo.SalesOrderLine) + (SELECT SUM(DiscountAmount) FROM dbo.InvoiceLine) + (SELECT SUM(DiscountAmount) FROM dbo.CreditNoteLine)"));

        // se siguen pidiendo en los mismos múltiplos y al mismo precio (paquete sin descuento: el importe es el de siempre, también en 10 paquetes de $10.0008)
        var ex = await Assert.ThrowsAsync<ValidationException>(() => DraftAsync(w, 7m));
        Assert.Equal(SalesPackRules.NotMultiple("MED-1", 6m), Assert.Single(ex.Errors!["lines[0].quantity"]));
        Assert.Equal((11.9994m, 0m, 11.9994m), Money((await DraftAsync(w, 6m)).Lines[0]));
        var ten = Order(w, 1m) with { Lines = new[] { new SalesOrderLineRequest(w.Products[4].PublicId, 120m) } };
        Assert.Equal((100.008m, 0m, 100.008m), Money((await w.ScopedAsync(s => s.Get<SalesOrderService>().CreateAsync(ten, default))).Lines[0]));
        // la vencida se puede extender: sigue siendo solo por paquete
        await w.ExecAsync($"UPDATE dbo.Offer SET ValidTo = NULL WHERE TenantId = {w.TenantId} AND ValidTo = '2026-01-31'");
        Assert.Equal((7.50m, true), (await DraftAsync(w, 6m)) is var ext ? (ext.Subtotal, ext.LinePrices![0].PackOnly) : default);

        // correrla otra vez no pisa lo que alguien haya cambiado después
        await w.ExecAsync($"UPDATE dbo.OfferItem SET PackQty = NULL, PackPrice = NULL, PackOnly = 0 WHERE TenantId = {w.TenantId} AND Price = 1.5");
        await RunSectionAsync(w);
        await RunSectionAsync(w);
        Assert.Equal(migrated.Replace("1.5/6/9/1", "1.5///0"), await ItemsAsync(w));
        Assert.Contains("DiscountAmount", await w.ScalarAsync<string>("SELECT definition FROM sys.computed_columns WHERE object_id = OBJECT_ID('dbo.InvoiceLine') AND name = 'LineTotal'"));

        // la base defiende cada regla
        foreach (var (sql, constraint) in new[]
                 {
                     ("UPDATE dbo.OfferItem SET PackQty = 3", "CK_OfferItem_Pack"), ("UPDATE dbo.OfferItem SET PackQty = 3, PackPrice = 0", "CK_OfferItem_Pack"),
                     ("UPDATE dbo.OfferItem SET PackQty = 0, PackPrice = 5", "CK_OfferItem_Pack"), ("UPDATE dbo.OfferItem SET PackQty = NULL, PackPrice = NULL, PackOnly = 1", "CK_OfferItem_PackOnly"),
                     ("UPDATE dbo.SalesOrderLine SET PackQty = 3, PackPrice = 5, DiscountAmount = -1", "CK_SalesOrderLine_Discount"), ("UPDATE dbo.SalesOrderLine SET DiscountAmount = 1, PackQty = NULL, PackPrice = NULL", "CK_SalesOrderLine_Pack"),
                     ("UPDATE dbo.InvoiceLine SET DiscountAmount = -1", "CK_InvoiceLine_Discount"), ("UPDATE dbo.CreditNoteLine SET DiscountAmount = -1", "CK_CreditNoteLine_Discount"),
                 })
            Assert.Contains(constraint, (await Assert.ThrowsAsync<SqlException>(() => w.ExecAsync(sql))).Message);
    }

    [SqlServerFact]
    public async Task A_base_that_ran_the_first_version_of_the_section_gets_the_four_decimals_without_losing_anything()
    {
        var w = await WorldAsync("primera versión");
        await ReceivingAsync(w);
        await OfferAsync(w, Item(w, 0, 2m));
        var order = await RequestAsync(w, (await DraftAsync(w, 7m)).PublicId);
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 7m);
        await BillAsync(w);
        foreach (var _ in new[] { 1, 2 }) await ReturnAsync(w, order, 1m, approve: true);
        Task<string> Discounts() => w.ScalarAsync<string>($"""
            SELECT CONCAT((SELECT STRING_AGG(CAST(l.DiscountAmount AS FLOAT), ' ') FROM dbo.InvoiceLine l JOIN dbo.Invoice i ON i.InvoiceId = l.InvoiceId WHERE i.TenantId = {w.TenantId}), ' | ',
                (SELECT STRING_AGG(CAST(l.DiscountAmount AS FLOAT), ' ') WITHIN GROUP (ORDER BY l.CreditNoteLineId) FROM dbo.CreditNoteLine l JOIN dbo.CreditNote n ON n.CreditNoteId = l.CreditNoteId WHERE n.TenantId = {w.TenantId}))
            """);
        Task<string> Shape() => w.ScalarAsync<string>("""
            SELECT STRING_AGG(CONCAT(OBJECT_NAME(c.object_id), ' ', c.precision, ',', c.scale, ' ', c.is_nullable, ' ', d.name, ' ', k.name), ' | ') WITHIN GROUP (ORDER BY OBJECT_NAME(c.object_id))
            FROM sys.columns c LEFT JOIN sys.default_constraints d ON d.object_id = c.default_object_id LEFT JOIN sys.check_constraints k ON k.parent_object_id = c.object_id AND k.name LIKE '%Line_Discount'
            WHERE c.name = 'DiscountAmount' AND OBJECT_NAME(c.object_id) IN ('InvoiceLine', 'CreditNoteLine')
            """);
        var (totals, discounts, shape) = (await TotalsAsync(w), await Discounts(), await Shape());
        Assert.Equal(("2 | 0 1", "CreditNoteLine 18,4 0 DF_CreditNoteLine_DiscountAmount CK_CreditNoteLine_Discount | InvoiceLine 18,4 0 DF_InvoiceLine_DiscountAmount CK_InvoiceLine_Discount"), (discounts, shape));

        // como la dejó la primera versión: las dos columnas en DECIMAL(18,2)
        await w.ExecAsync("""
            ALTER TABLE dbo.InvoiceLine DROP COLUMN LineTotal;
            ALTER TABLE dbo.InvoiceLine DROP CONSTRAINT CK_InvoiceLine_Discount;
            ALTER TABLE dbo.InvoiceLine ALTER COLUMN DiscountAmount DECIMAL(18,2) NOT NULL;
            ALTER TABLE dbo.InvoiceLine ADD CONSTRAINT CK_InvoiceLine_Discount CHECK (DiscountAmount >= 0);
            ALTER TABLE dbo.CreditNoteLine DROP CONSTRAINT CK_CreditNoteLine_Discount;
            ALTER TABLE dbo.CreditNoteLine ALTER COLUMN DiscountAmount DECIMAL(18,2) NOT NULL;
            ALTER TABLE dbo.CreditNoteLine ADD CONSTRAINT CK_CreditNoteLine_Discount CHECK (DiscountAmount >= 0);
            """);
        await w.ExecAsync("ALTER TABLE dbo.InvoiceLine ADD LineTotal AS (Quantity * UnitAmount - DiscountAmount) PERSISTED;");
        Assert.Contains("18,2", await Shape());

        foreach (var _ in new[] { 1, 2 })
        {
            await RunSectionAsync(w);
            Assert.Equal((totals, discounts, shape), (await TotalsAsync(w), await Discounts(), await Shape()));
        }
    }

    // ---------------------------------------------------------------- la ficha de la oferta

    [SqlServerFact]
    public async Task The_offer_saves_the_three_ways_of_selling_rejects_what_is_not_valid_and_warns_when_the_unit_price_loses()
    {
        var w = await WorldAsync("ficha", products: 3, tax: false);
        var offer = await OfferAsync(w, Item(w, 0, 2m), Item(w, 1, 1.99m, pack: 4.9551m, only: true), Item(w, 2, 3m, null, null));
        (decimal?, decimal?, bool, decimal?, decimal?) Of(OfferDto o, int product) => o.Items.Single(i => i.ProductPublicId == w.Products[product].PublicId) is var i
            ? (i.PackQty, i.PackPrice, i.PackOnly, i.PackRegularPrice, i.PackDiscountPct) : default;
        Assert.Equal((3m, 5m, false, 6m, 16.67m), Of(offer, 0));       // O5
        Assert.Equal((3m, 4.96m, true, 5.97m, 16.92m), Of(offer, 1));  // O7: al centavo y el % real
        Assert.Equal((null, null, false, null, null), Of(offer, 2));
        Assert.Empty(offer.Warnings);

        // O8 y O16d, con el campo de cada renglón
        async Task Bad(string field, string message, Func<Task> call) => Assert.Equal(message, Assert.Single((await Assert.ThrowsAsync<ValidationException>(call)).Errors![field]));
        Task Upsert(OfferItemRequest r) => w.ScopedAsync(s => s.Get<OfferService>().UpsertItemsAsync(offer.PublicId, new OfferItemsRequest(new[] { r }), default));
        await Bad("items[0].packPrice", PackPriceRules.PackPriceTooHigh(7m, 3m, 6m), () => Upsert(Item(w, 0, 2m, pack: 7m)));
        await Bad("items[0].packQty", PackPriceRules.PackQtyInvalid, () => Upsert(Item(w, 0, 2m, 0m)));
        await Bad("items[0].packOnly", PackPriceRules.PackOnlyNeedsPack, () => Upsert(Item(w, 2, 3m, null, null, true)));
        await Bad("packPrice", PackPriceRules.PackPriceRequired, () => EditAsync(w, offer, new OfferItemPriceRequest(PackQty: 6m)));
        var kit = await w.ScopedAsync(s => s.Get<OfferService>().CreateKitAsync(offer.PublicId, new OfferKitRequest("KIT-1", "Combo", 9m, new[] { new KitComponentRequest(w.Products[0].PublicId, 1m) }), default));
        await Bad("items[0].packQty", PackPriceRules.KitWithoutPack("KIT-1"), () => Upsert(new(kit.ProductPublicId, 9m, PackQty: 2m, PackPrice: 15m)));
        await Bad("packQty", PackPriceRules.KitWithoutPack("KIT-1"), () => w.ScopedAsync(s => s.Get<OfferService>().SetItemPriceAsync(offer.PublicId,
            kit.Offer.Items.Single(i => i.IsOfferKit).Id, new OfferItemPriceRequest(PackQty: 2m, PackPrice: 15m), default)));

        // PATCH: lo que no viene no cambia; clearPack lo quita; un renglón que ya estaba conserva su paquete si solo cambia el precio
        var id = offer.Items.Single(i => i.ProductPublicId == w.Products[0].PublicId).Id;
        Task<OfferDto> Patch(OfferItemPriceRequest r) => w.ScopedAsync(s => s.Get<OfferService>().SetItemPriceAsync(offer.PublicId, id, r, default));
        Assert.Equal((3m, 5m, true, 6m, 16.67m), Of(await Patch(new(PackOnly: true)), 0));
        Assert.Equal((3m, 4.50m, true, 6m, 25m), Of(await Patch(new(PackPrice: 4.50m)), 0));
        Assert.Equal((null, null, false, null, null), Of(await Patch(new(ClearPack: true)), 0));
        await Patch(new(PackQty: 3m, PackPrice: 5m));
        await Upsert(new(w.Products[0].PublicId, 2.10m));
        Assert.Equal((3m, 5m, false, 6.30m, 20.63m), Of(await w.ScopedAsync(s => s.Get<OfferService>().GetAsync(offer.PublicId, default)), 0));
        await Patch(new(2m));

        // 5.5.1: la unidad a $2.00 pierde contra $1.90 aunque por paquete salga a $1.67
        var list = await GeneralAsync(w, 0, 1.90m);
        var warnings = (await w.ScopedAsync(s => s.Get<OfferService>().GetAsync(offer.PublicId, default))).Warnings;
        var lost = Assert.Single(warnings, x => x.Code == PriceNoticeCodes.OfferPackLosesToList);
        Assert.Equal(("El precio por unidad de MED-1 en la oferta ($2.00) no le gana al de: General ($1.90). Con esas listas se cobra el de la lista y el paquete de 3 por $5.00 no se aplica, aunque salga a $1.6667 la unidad.",
            1.90m), (lost.Message, lost.OtherPrice!.Value));
        Assert.Equal((list.PublicId, "General", true, 1.90m), Assert.Single(lost.Lists!) is var l ? (l.PriceListPublicId, l.Name, l.IsGeneral, l.Price) : default);
        Assert.Contains(warnings, x => x.Code == PriceNoticeCodes.OfferAboveGeneral);
        // O16b: se cobra la lista, sin descuento
        Assert.Equal((13.30m, 0m, 13.30m), Money((await DraftAsync(w, 7m)).Lines[0]));
        // más barata aun por paquete: no hay nada que avisar
        await EditAsync(w, await w.ScopedAsync(s => s.Get<OfferService>().GetAsync(offer.PublicId, default)) with { Items = new[] { offer.Items.Single(i => i.Id == id) } }, new OfferItemPriceRequest(PackPrice: 5.80m));
        Assert.DoesNotContain((await w.ScopedAsync(s => s.Get<OfferService>().GetAsync(offer.PublicId, default))).Warnings, x => x.Code == PriceNoticeCodes.OfferPackLosesToList);
    }

    // ---------------------------------------------------------------- el pedido

    [SqlServerFact]
    public async Task O1_O3_O9_O14_O15_O16_the_order_keeps_one_line_with_its_discount_its_copy_and_the_tax_on_the_net()
    {
        var w = await WorldAsync("pedido");
        var offer = await OfferAsync(w, Item(w, 0, 2m), Item(w, 1, 4m, null, null));

        // el catálogo (web y app en línea) entrega el paquete ya resuelto
        async Task<SalesCatalogItemDto> Catalog() => (await w.ScopedAsync(s => s.Get<SalesCatalogService>().CatalogAsync(w.ClientPublicId, default))).Brands.SelectMany(b => b.Products).Single(i => i.Sku == "MED-1");
        Assert.Equal((2m, "OFFER", 3m, 5m, false, false, null), await Catalog() is var c ? (c.Price!.Value, c.PriceSource, c.PackQty!.Value, c.PackPrice!.Value, c.PackOnly, c.SellByPack, c.SalePackQty) : default);

        var draft = await DraftAsync(w, 7m);
        var line = Assert.Single(draft.Lines);
        Assert.Equal((14m, 2m, 12m), Money(line));
        Assert.Equal((2m, 3m, 5m, 1.38m, false), (line.UnitPrice, line.PackQty!.Value, line.PackPrice!.Value, line.TaxAmount, line.IsManualPrice));   // O9: 11.5 % de $12.00, no de $14.00
        Assert.Equal((12m, 1.38m, 13.38m, 2m), (draft.Subtotal, draft.TaxAmount, draft.Total, draft.DiscountAmount));
        Assert.Equal((3m, 5m, false), Assert.Single(draft.LinePrices!) is var lp ? (lp.PackQty!.Value, lp.PackPrice!.Value, lp.PackOnly) : default);
        // mandar el mismo precio es lo mismo; O16: otro, escrito a mano, no lleva paquete
        Assert.Equal(12m, (await DraftAsync(w, 7m, 2m)).Subtotal);
        var manual = await DraftAsync(w, 7m, 1.95m);
        Assert.Equal(((13.65m, 0m, 13.65m), (decimal?)null), (Money(manual.Lines[0]), manual.Lines[0].PackQty));

        // O15: la oferta cambia su paquete y su precio; el borrador se vuelve a guardar con el precio que tenía y conserva lo suyo
        await EditAsync(w, offer, new OfferItemPriceRequest(2.40m, PackQty: 6m, PackPrice: 12m));
        var resaved = await w.ScopedAsync(s => s.Get<SalesOrderService>().UpdateAsync(draft.PublicId, new SalesOrderRequest(Lines: new[] { new SalesOrderLineRequest(w.Products[0].PublicId, 7m, 2m) }), default));
        Assert.Equal(((14m, 2m, 12m), 3m), (Money(resaved.Lines[0]), resaved.Lines[0].PackQty!.Value));
        var order = await RequestAsync(w, draft.PublicId);
        await w.ScopedAsync(s => s.Get<OfferService>().DeactivateAsync(offer.PublicId, default));   // y termina
        Assert.Equal(12m, order.Subtotal);

        // O14: de 7 a 9, con la copia (vista previa y registro)
        var change = RealOrdersKit.Req(false, RealOrdersKit.Qty(order.Lines[0].Id, 9m));
        var preview = await w.ScopedAsync(s => s.Get<SalesOrderChangeService>().PreviewAsync(order.PublicId, change, default));
        Assert.Empty(preview.Blockers);
        Assert.Equal((15m, 3m), (preview.After!.Subtotal, preview.After.Lines[0].DiscountAmount));
        await w.ModifyAsync(order.PublicId, change);
        var after = await w.GetAsync(order.PublicId);
        Assert.Equal(((18m, 3m, 15m), 1.73m, 15m), (Money(after.Lines[0]), after.TaxAmount, after.Subtotal));   // 15 × 11.5 % = 1.725
        // IVU manual: también sobre el neto
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, new SalesOrderChangeLineOp(ChangeOpKinds.Tax, order.Lines[0].Id, TaxPct: 10m, Note: "Certificado")));
        Assert.Equal(1.50m, (await w.GetAsync(order.PublicId)).TaxAmount);
        // un precio a mano en la modificación quita el paquete
        await w.ModifyAsync(order.PublicId, RealOrdersKit.Req(false, new SalesOrderChangeLineOp(ChangeOpKinds.Price, order.Lines[0].Id, UnitPrice: 1.90m)));
        after = await w.GetAsync(order.PublicId);
        Assert.Equal(((17.10m, 0m, 17.10m), (decimal?)null), (Money(after.Lines[0]), after.Lines[0].PackPrice));

        // O3 y O16c: solo por paquete; y una oferta que vende suelto le gana a una lista que exige paquete de 6
        await GeneralAsync(w, 0, 2.50m, 6m);
        var only = await OfferAsync(w, Item(w, 0, 2m, only: true));
        Assert.Equal((true, true, 3m, 3m), await Catalog() is var c2 ? (c2.PackOnly, c2.SellByPack, c2.SalePackQty!.Value, c2.PackQty!.Value) : default);
        Assert.Equal(SalesPackRules.NotMultiple("MED-1", 3m), Assert.Single((await Assert.ThrowsAsync<ValidationException>(() => DraftAsync(w, 7m))).Errors!["lines[0].quantity"]));
        Assert.Equal((12m, 2m, 10m), Money((await DraftAsync(w, 6m)).Lines[0]));
        await EditAsync(w, only, new OfferItemPriceRequest(ClearPack: true));
        Assert.Equal((14m, 0m, 14m), Money((await DraftAsync(w, 7m)).Lines[0]));

        // O16e: precio propio con el producto en su lista
        await EditAsync(w, only, new OfferItemPriceRequest(PackQty: 3m, PackPrice: 5m));
        await w.ScopedAsync(s => s.Get<PriceListService>().AddClientSpecialPriceAsync(w.ClientPublicId, new SpecialPriceRequest(w.Products[0].PublicId, 2.20m, s.Get<ITenantClock>().Today), default));
        await w.ExecAsync($"UPDATE dbo.Client SET PricePolicy = 'OWN' WHERE ClientId = {w.ClientId}");
        Assert.Equal((15.40m, 0m, 15.40m), Money((await DraftAsync(w, 7m)).Lines[0]));
        Assert.Null((await Catalog()).PackPrice);
    }

    [SqlServerFact]
    public async Task What_is_pending_costs_what_it_adds_and_the_addition_keeps_the_pack_of_the_line()
    {
        var w = await WorldAsync("por confirmar", tax: false);
        var offer = await OfferAsync(w, Item(w, 0, 2m));
        var draft = await DraftAsync(w, 9m, pending: 4m);   // 5 confirmadas ($9.00) y 4 por confirmar: 9 cuestan $15.00
        Assert.Equal((9m, 6m, 6m), (draft.Subtotal, draft.Lines[0].PendingConfirmAmount, draft.PendingConfirmAmount));
        var order = await RequestAsync(w, draft.PublicId);
        var listed = await w.ScopedAsync(s => s.Get<SalesOrderService>().ListAsync(null, null, null, false, null, null, 0, 50, default));
        Assert.Equal((9m, 6m), listed.Items.Single(i => i.PublicId == order.PublicId) is var row ? (row.Subtotal, row.PendingConfirmAmount) : default);
        await w.ScopedAsync(s => s.Get<OfferService>().DeactivateAsync(offer.PublicId, default));   // la oferta termina: vale la copia

        Task<SalesOrderDto> Confirm(decimal qty) => w.ScopedAsync(s => s.Get<SalesOrderService>().ConfirmPendingAsync(order.PublicId, order.Lines[0].Id, new SalesPendingConfirmRequest(qty), default));
        Assert.Equal((12m, 2m, 10m), Money((await Confirm(1m)).Lines[0]));
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 1m);
        var parent = await Confirm(3m);   // ya se recolectó: viaja en una adición con el precio y el paquete de la línea
        var addition = await w.GetAsync(Assert.Single(parent.Additions!).PublicId);
        Assert.Equal(((6m, 1m, 5m), 3m), (Money(addition.Lines[0]), addition.Lines[0].PackQty!.Value));
    }

    // ---------------------------------------------------------------- factura, devolución, totales, documentos y QuickBooks

    [SqlServerFact]
    public async Task O10_O11_O12_O18_O19_O20_from_the_order_to_the_last_return_every_total_agrees_to_the_cent()
    {
        var w = await WorldAsync("factura y devolución");
        await ReceivingAsync(w);
        var offer = await OfferAsync(w, Item(w, 0, 2m));
        var order = await RequestAsync(w, (await DraftAsync(w, 7m)).PublicId);
        await EditAsync(w, offer, new OfferItemPriceRequest(PackPrice: 3m));   // O15: el cambio posterior no toca nada de lo que sigue

        // O19: el PDF, el correo y el documento de despacho llevan precio por unidad, descuento y neto, y sus totales son los de la orden
        var model = await w.ScopedAsync(s => s.Get<SalesOrderPdfService>().ModelAsync(order.PublicId, default));
        Assert.Equal((7m, 2m, 12m, 2m, 12m, 13.38m), Assert.Single(model.Lines) is var pl ? (pl.Quantity, pl.UnitPrice, pl.Amount, pl.Discount, model.Subtotal, model.Total) : default);
        using (var pdf = PdfDocument.Open((await w.ScopedAsync(s => s.Get<SalesOrderPdfService>().BuildAsync(order.PublicId, default))).Content))
        {
            var text = string.Join(" ", pdf.GetPages().SelectMany(p => p.GetWords()).Select(x => x.Text));
            foreach (var expected in new[] { "$14.00", "Descuento por paquete", "-$2.00", "Neto", "$12.00", "$13.38" }) Assert.Contains(expected, text);
        }
        var doc = Assert.Single(await w.ScopedAsync(s => s.Get<SalesDispatchService>().PrintAsync(new SalesDispatchDocumentsRequest(new[] { order.PublicId }), default)));
        Assert.Equal((14m, 2m, 12m, 1.38m, 12m, 13.38m), Assert.Single(doc.Lines) is var dl ? (dl.LineAmount, dl.DiscountAmount, dl.Amount, dl.TaxAmount, doc.Subtotal, doc.Total) : default);

        // O10: se despachan 4 y luego 3
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 4m);
        var first = await BillAsync(w);
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 3m);
        var second = await BillAsync(w);
        (decimal, decimal, decimal, decimal, decimal) Of(InvoiceDto i) => Assert.Single(i.Lines) is var l ? (l.LineAmount, l.DiscountAmount, l.LineSubtotal, i.Subtotal, i.DiscountAmount) : default;
        Assert.Equal((8m, 1m, 7m, 7m, 1m), Of(first));
        Assert.Equal((6m, 1m, 5m, 5m, 1m), Of(second));
        Assert.Equal((order.TaxAmount, order.Total), (first.TaxAmount + second.TaxAmount, first.Total + second.Total));

        // O18: factura, saldo, corrida, exportación, análisis de ventas, vista de líneas, portal y QuickBooks dicen lo mismo
        Assert.Equal(first.Total, first.Balance);
        Assert.Equal(13.38m, await w.ScalarAsync<decimal>($"SELECT SUM(Total) FROM dbo.Invoice WHERE TenantId = {w.TenantId}"));
        Assert.Equal(12m, await w.ScalarAsync<decimal>($"SELECT SUM(l.LineTotal) FROM dbo.InvoiceLine l JOIN dbo.Invoice i ON i.InvoiceId = l.InvoiceId WHERE i.TenantId = {w.TenantId}"));
        await using (var s = w.Scope())
        {
            var today = s.Get<ITenantClock>().Today;
            Task<List<SalesAnalysisLine>> Sales() => s.Get<SalesAnalysisLineReader>().LoadSalesAsync(today.AddDays(-5), today.AddDays(5), default);
            Assert.Equal((12m, 7m), await Sales() is var sales ? (sales.Sum(x => x.Amount), sales.Sum(x => x.Quantity)) : default);
            var rows = await new SalesOrderLineDataSource(s.Db, s.Tenant, s.Get<PermissionService>()).LoadAsync(new DataQuery(), default);
            Assert.Equal((12m, 2m), Assert.Single(rows) is var r ? ((decimal)r["LineTotal"]!, (decimal)r["DiscountAmount"]!) : default);
            var runId = first.RunId!.Value;
            var export = await s.Get<BillingExportService>().ExportAsync(runId, null, default);
            Assert.Contains("7.00", export.Text);

            // O20: el renglón de descuento con el ítem configurado; el total del archivo es el de las facturas
            await s.Get<QuickBooksService>().UpdateSettingsAsync(new QuickBooksSettingsRequest(DiscountItem: "Dto. paquete"), default);
            var settings = await s.Get<QuickBooksService>().GetSettingsAsync(default);
            Assert.Equal(("Dto. paquete", settings.SalesAccount), (settings.DiscountItem, settings.DiscountAccount));
            var tooLong = await Assert.ThrowsAsync<ValidationException>(() => s.Get<QuickBooksService>().UpdateSettingsAsync(new QuickBooksSettingsRequest(DiscountItem: new string('x', 32)), default));
            Assert.Equal(QuickBooksRules.ItemTooLong, Assert.Single(tooLong.Errors!["discountItem"]));
            var file = await s.Get<QuickBooksService>().ExportAsync(new QuickBooksExportRequest(), default);
            var iif = Encoding.Latin1.GetString(Convert.FromBase64String(file.ContentBase64)).Split("\r\n").Select(x => x.Split('\t')).ToList();
            Assert.Equal(13.38m, file.Total);
            Assert.Equal(13.38m, iif.Where(x => x[0] == "TRNS").Sum(x => decimal.Parse(x[6], System.Globalization.CultureInfo.InvariantCulture)));
            Assert.Equal(0m, iif.Where(x => x[0] is "TRNS" or "SPL").Sum(x => decimal.Parse(x[6], System.Globalization.CultureInfo.InvariantCulture)));
            Assert.Equal(new[] { ("1.00", "", "-1.00", "Dto. paquete", "Y"), ("1.00", "", "-1.00", "Dto. paquete", "Y") },
                iif.Where(x => x[0] == "SPL" && x[12] == "Dto. paquete").Select(x => (x[6], x[10], x[11], x[12], x[13])).ToArray());
            Assert.Single(iif, x => x[0] == "INVITEM" && x[1] == "Dto. paquete" && x[2] == "DISC");
            await s.Get<QuickBooksService>().ConfirmAsync(new QuickBooksConfirmRequest(new[] { first.PublicId }), default);
            file = await s.Get<QuickBooksService>().ExportAsync(new QuickBooksExportRequest(), default);
            Assert.DoesNotContain("DISC\t", Encoding.Latin1.GetString(Convert.FromBase64String(file.ContentBase64)));   // ya está en QuickBooks: no se vuelve a crear
        }

        // O11: devuelve 1 y luego otra (la primera nota sigue en borrador): $2.00 y $1.00
        var n1 = Assert.Single(await ReturnAsync(w, order, 1m));
        var n2 = Assert.Single(await ReturnAsync(w, order, 1m));
        Assert.Equal(((2m, 0m, 2m), (2m, 1m, 1m)), ((n1.Lines[0].LineAmount, n1.Lines[0].DiscountAmount, n1.Subtotal), (n2.Lines[0].LineAmount, n2.Lines[0].DiscountAmount, n2.Subtotal)));
        // O12: el resto; se acredita exactamente lo pagado, con su IVU, y las notas se aprueban
        var rest = await ReturnAsync(w, order, 5m, approve: true);
        await w.ScopedAsync(async s => { foreach (var n in new[] { n1, n2 }) await s.Get<CreditNoteService>().ApproveAsync(n.PublicId, default); return 0; });
        Assert.Equal((12m, 1.38m), (n1.Subtotal + n2.Subtotal + rest.Sum(n => n.Subtotal), n1.TaxAmount + n2.TaxAmount + rest.Sum(n => n.TaxAmount)));
        foreach (var i in new[] { first, second })
            Assert.Equal((i.Subtotal, i.TaxAmount), (await w.ScalarAsync<decimal>($"SELECT SUM(n.Subtotal) FROM dbo.CreditNote n JOIN dbo.Invoice i ON i.InvoiceId = n.InvoiceId WHERE i.PublicId = '{i.PublicId}'"),
                await w.ScalarAsync<decimal>($"SELECT SUM(n.TaxAmount) FROM dbo.CreditNote n JOIN dbo.Invoice i ON i.InvoiceId = n.InvoiceId WHERE i.PublicId = '{i.PublicId}'")));
        await using (var s = w.Scope())
        {
            var today = s.Get<ITenantClock>().Today;
            Assert.Equal(0m, (await s.Get<SalesAnalysisLineReader>().LoadSalesAsync(today.AddDays(-5), today.AddDays(5), default)).Sum(x => x.Amount));   // vendido − devuelto
        }
    }

    [SqlServerFact]
    public async Task O13_a_line_closed_short_is_billed_for_what_was_shipped_and_a_voided_invoice_is_billed_again_the_same()
    {
        var w = await WorldAsync("faltante", stock: 5m);
        await OfferAsync(w, Item(w, 0, 2m));
        var order = await RequestAsync(w, (await DraftAsync(w, 7m)).PublicId, backorder: true);
        await w.ScopedAsync(s => s.Get<SalesOrderService>().CloseLineAsync(order.PublicId, order.Lines[0].Id, null, default));
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 2m);
        var first = await BillAsync(w);
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 3m);
        var second = await BillAsync(w);
        Assert.Equal((4m, 5m), (first.Subtotal, second.Subtotal));   // 5 unidades = $9.00
        Assert.Equal(1.04m, first.TaxAmount + second.TaxAmount, 2);   // 9 × 11.5 % = 1.035

        // se anula la primera y se vuelve a facturar: las cinco siguen costando $9.00
        await w.ScopedAsync(s => s.Get<BillingService>().VoidAsync(first.PublicId, "Se hizo por error", default));
        Assert.Equal(9m, second.Subtotal + (await BillAsync(w)).Subtotal);
    }

    [SqlServerFact]
    public async Task Adjusting_the_unit_amount_of_an_invoice_line_keeps_its_discount_and_a_manual_credit_follows_the_same_rule()
    {
        var w = await WorldAsync("ajuste y nota a mano", tax: false);
        await OfferAsync(w, Item(w, 0, 2m));
        var order = await RequestAsync(w, (await DraftAsync(w, 7m)).PublicId);
        await w.DispatchAsync(order.PublicId, order.Lines[0].Id, 7m);
        InvoiceDto invoice;
        await using (var s = w.Scope())
        {
            var billing = s.Get<BillingService>();
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var run = await billing.GenerateAsync(new BillingRunRequest(PeriodStart: today.AddDays(-2), PeriodEnd: today.AddDays(2)), default);
            invoice = await billing.GetInvoiceAsync(run.Invoices[0].PublicId, default);
            var line = invoice.Lines[0].Id;
            var adjusted = await billing.AdjustLineAsync(invoice.PublicId, line, new InvoiceLineAdjustRequest(1.80m, "Acuerdo"), default);
            Assert.Equal((12.60m, 2m, 10.60m), (adjusted.Lines[0].LineAmount, adjusted.Lines[0].DiscountAmount, adjusted.Subtotal));
            adjusted = await billing.AdjustLineAsync(invoice.PublicId, line, new InvoiceLineAdjustRequest(0.10m, "Casi regalo"), default);
            Assert.Equal((0.70m, 0.70m, 0m), (adjusted.Lines[0].LineAmount, adjusted.Lines[0].DiscountAmount, adjusted.Subtotal));   // nunca negativo
            await billing.CancelAsync(run.Id, "Se rehace", default);
        }
        invoice = await BillAsync(w);
        await using (var s = w.Scope())
        {
            var credits = s.Get<CreditNoteService>();
            var line = invoice.Lines[0].Id;
            Task<CreditNoteDto> Note(string reason, decimal? qty, decimal? unit) => credits.CreateAsync(new CreditNoteRequest(InvoicePublicId: invoice.PublicId, Reason: reason,
                Lines: new[] { new CreditNoteLineRequest(line, Quantity: qty, UnitAmount: unit) }), default);
            var one = await Note("RETURN", 1m, 2m);                                        // con el monto de la línea: unidades devueltas
            Assert.Equal((2m, 0m), (one.Subtotal, one.Lines[0].DiscountAmount));
            var two = await Note("RETURN", 1m, null);
            Assert.Equal((1m, 1m), (two.Subtotal, two.Lines[0].DiscountAmount));
            var price = await Note("PRICE_ADJUSTMENT", 5m, 0.10m);                         // con otro monto: ajuste de precio, sin descuento
            Assert.Equal((0.50m, 0m), (price.Subtotal, price.Lines[0].DiscountAmount));
            await credits.VoidAsync(price.PublicId, "No procede", default);
            var all = await Note("RETURN", 5m, null);
            Assert.Equal(12m, one.Subtotal + two.Subtotal + all.Subtotal);
            var over = await Assert.ThrowsAsync<StatusRuleException>(() => Note("PRICE_ADJUSTMENT", 7m, 1.99m));   // el tope es el neto de la línea ($12.00), no su importe
            Assert.Equal(CreditNoteRules.ExceedsCreditable(invoice.Lines[0].Description, 12m), over.Message);
        }
    }
}
