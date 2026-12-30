using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Catalogs;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Domain.Tax;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Teikem.Infrastructure.Tax;
using Xunit;

namespace Teikem.Tests;

// 2026-12-30 — parte 4 (casos I1–I17) por los servicios: TaxExemptionPeriodService (validaciones con su campo, edición, ya empezado), TaxService (simulador y pedido) y el IVU
// manual. IVU estatal (STATE) 10.5 % + municipal (CITY) 1 %.
public sealed class TaxPeriodComponentServiceTests
{
    private const int Root = 7101, Notebooks = 7102, Pencils = 7103, Ruled = 7104;

    private sealed class World : IAsyncDisposable
    {
        public PriceWorld X { get; private init; } = null!;
        public TaxService Tax => X.F.Get<TaxService>();
        public TaxExemptionPeriodService Periods => new(X.F.Db, X.F.Tenant, TenantClock.Default);
        public DateOnly Today => X.Today;

        public static async Task<World> CreateAsync(bool includedPrices = false, string rounding = TaxRoundingModes.Line)
        {
            var x = await PriceWorld.CreateAsync();
            x.F.SetModules(ModuleKeys.SalesOrders, ModuleKeys.Tax);
            var db = x.F.Db;
            db.LookupCodes.Add(new LookupCode { LookupCodeId = 8811, Entity = TaxCodes.CategoryDomain, InternalCode = TaxCategories.Exempt, LabelJson = "{\"es\":\"Exento\"}", IsActive = true });
            db.LookupCodes.Add(new LookupCode { LookupCodeId = 8812, Entity = TaxCodes.CategoryDomain, InternalCode = TaxCategories.ZeroRate, LabelJson = "{\"es\":\"Cero\"}", IsActive = true });
            db.Set<ProductCategory>().AddRange(
                new ProductCategory { ProductCategoryId = Root, TenantId = WmsFixture.TenantId, Name = "Escolar" },
                new ProductCategory { ProductCategoryId = Notebooks, TenantId = WmsFixture.TenantId, ParentId = Root, Name = "Libretas" },
                new ProductCategory { ProductCategoryId = Pencils, TenantId = WmsFixture.TenantId, ParentId = Root, Name = "Lápices" },
                new ProductCategory { ProductCategoryId = Ruled, TenantId = WmsFixture.TenantId, ParentId = Notebooks, Name = "Rayadas" });
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();
            x.F.Lookups.Load(await db.LookupCodes.AsNoTracking().ToListAsync());
            var w = new World { X = x };
            await w.Tax.CreateRateAsync(new TaxRateRequest("IVU", "IVU", new DateOnly(2020, 1, 1), null,
                new[] { new TaxComponentDto("STATE", "Estatal", 10.5m), new TaxComponentDto("CITY", "Municipal", 1m) }), default);
            await w.Tax.UpdateSettingsAsync(new TaxSettingsRequest(includedPrices, rounding, "IVU", null, new[] { new TaxChargeRuleRequest("FREIGHT", true) }), default);
            return w;
        }

        public async Task<Product> ProductAsync(string sku, int? categoryId = null, string taxCategory = TaxCategories.Taxable)
        {
            var p = await X.ProductAsync(sku, 100m);
            var row = await X.F.Db.Set<Product>().AsTracking().SingleAsync(r => r.ProductId == p.ProductId);
            row.ProductCategoryId = categoryId;
            row.TaxCategoryLookupId = taxCategory switch { TaxCategories.Exempt => 8811, TaxCategories.ZeroRate => 8812, _ => null };
            await X.F.Db.SaveChangesAsync();
            X.F.Db.ChangeTracker.Clear();
            return row;
        }

        public Task<TaxExemptionPeriodDto> PeriodAsync(string name, DateOnly from, DateOnly to, string[]? codes, Product[]? products = null, int[]? categories = null)
            => Periods.CreateAsync(new TaxExemptionPeriodRequest(name, "OA 2026-15", from, to, products is null && categories is null ? "ALL" : "SELECTED",
                products?.Select(p => p.PublicId).ToArray(), categories, codes is null ? null : "COMPONENTS", codes), default);

        public Task<TaxCalcDto> CalcAsync(DateOnly date, int? clientId, params TaxCalcLineRequest[] lines) => Tax.CalculateAsync(new TaxCalcRequest(clientId, date, lines), default);
        public ValueTask DisposeAsync() => X.DisposeAsync();
    }

    private static TaxCalcLineRequest Line(string key, Product p, decimal amount = 100m) => new(key, p.ProductId, null, amount);

    [Fact]
    public async Task I1_I2_I4_I7_a_period_of_the_state_tax_for_everything_inside_its_dates()
    {
        await using var w = await World.CreateAsync();
        var p = await w.ProductAsync("P-1");
        var from = w.Today.AddDays(10);
        var to = w.Today.AddDays(20);
        var dto = await w.PeriodAsync("Sin estatal", from, to, new[] { "state" });
        Assert.Equal(("COMPONENTS", "ALL"), (dto.TaxScope, dto.Scope));
        Assert.Equal(new[] { "STATE" }, dto.ComponentCodes);

        foreach (var day in new[] { from, to })
        {
            var r = await w.CalcAsync(day, null, Line("p", p));
            var l = r.Lines[0];
            Assert.Equal((1m, 1m, TaxReasons.ExemptProductPeriodPartial, false, "Sin estatal", (string?)null), (l.TaxAmount, l.TaxRatePct, l.Reason, l.IsTaxExempt, l.ExemptionPeriod, l.ExemptionCertificate));
            foreach (var comps in new[] { l.Components, r.Components })
                Assert.Equal(new[] { ("STATE", 0m, TaxReasons.ExemptProductPeriodPartial), ("CITY", 1m, null) }, comps.Select(c => (c.Code, c.Amount, c.ExemptReason)).ToArray());
            Assert.Equal((11.5m, 1m, 101m), (r.RatePercent, r.TaxAmount, r.Total));
            Assert.Empty(r.Warnings);
        }
        foreach (var day in new[] { from.AddDays(-1), to.AddDays(1) })
        {
            var l = (await w.CalcAsync(day, null, Line("p", p))).Lines[0];
            Assert.Equal((11.5m, TaxReasons.Taxable, (string?)null), (l.TaxAmount, l.Reason, l.ExemptionPeriod));
        }

        // I2: se cambia a municipal mientras está programado; I4: a todo el IVU
        var city = await w.Periods.UpdateAsync(dto.PublicId, new TaxExemptionPeriodPatchRequest(ComponentCodes: new[] { "CITY" }), default);
        Assert.Equal(new[] { "CITY" }, city.ComponentCodes);
        Assert.Equal(10.5m, (await w.CalcAsync(from, null, Line("p", p))).TaxAmount);
        var whole = await w.Periods.UpdateAsync(dto.PublicId, new TaxExemptionPeriodPatchRequest(TaxScope: "ALL"), default);
        Assert.Equal(("ALL", 0), (whole.TaxScope, whole.ComponentCodes.Count));
        Assert.Null((await w.X.F.Db.Set<TaxExemptionPeriod>().AsNoTracking().SingleAsync()).ComponentCodes);
        var full = (await w.CalcAsync(from, null, Line("p", p))).Lines[0];
        Assert.Equal((0m, TaxReasons.ExemptProductPeriod, true), (full.TaxAmount, full.Reason, full.IsTaxExempt));
    }

    [Fact]
    public async Task I3_I9_both_components_in_one_period_or_in_two_overlapping_ones_is_no_tax()
    {
        await using var w = await World.CreateAsync();
        var (a, b) = (await w.ProductAsync("A-1"), await w.ProductAsync("B-1"));
        var day = w.Today.AddDays(10);
        await w.PeriodAsync("Los dos", day, day, new[] { "CITY", "STATE" }, new[] { a });
        await w.PeriodAsync("Municipal", day.AddDays(-1), day, new[] { "CITY" }, new[] { b });
        await w.PeriodAsync("Estatal", day.AddDays(-3), day, new[] { "STATE" }, new[] { b });
        var r = await w.CalcAsync(day, null, Line("a", a), Line("b", b));
        Assert.Equal(new[] { (0m, TaxReasons.ExemptProductPeriod, "Los dos"), (0m, TaxReasons.ExemptProductPeriod, "Estatal") },
            r.Lines.Select(l => (l.TaxAmount, l.Reason, l.ExemptionPeriod!)).ToArray());
    }

    [Theory]
    [InlineData(TaxRoundingModes.Line)]
    [InlineData(TaxRoundingModes.Document)]
    public async Task I5_I6_I10_I12_I13_selected_products_and_categories_with_the_rest_paying_everything(string rounding)
    {
        await using var w = await World.CreateAsync(rounding: rounding);
        var inside = await w.ProductAsync("LIB-R", Ruled);          // subcategoría de la escogida
        var sibling = await w.ProductAsync("LAP-1", Pencils);       // hermana
        var exempt = await w.ProductAsync("E-1", Notebooks, TaxCategories.Exempt);
        var zero = await w.ProductAsync("Z-1", Notebooks, TaxCategories.ZeroRate);
        var day = w.Today.AddDays(2);
        await w.PeriodAsync("Escolar", day, day, new[] { "STATE" }, categories: new[] { Notebooks });

        var r = await w.CalcAsync(day, null, Line("in", inside, 0.33m), Line("out", sibling, 0.33m), Line("e", exempt), Line("z", zero),
            new TaxCalcLineRequest("flete", null, "FREIGHT", 50m), new TaxCalcLineRequest("envio", null, "PRODUCT_SALE", 10m));
        Assert.Equal(new[] { TaxReasons.ExemptProductPeriodPartial, TaxReasons.Taxable, TaxReasons.ExemptProduct, TaxReasons.ZeroRate, TaxReasons.Taxable, TaxReasons.Taxable },
            r.Lines.Select(l => l.Reason).ToArray());
        Assert.Equal(new[] { "Escolar", null, null, null, null, null }, r.Lines.Select(l => l.ExemptionPeriod).ToArray());
        Assert.Equal((1m, 11.5m), (r.Lines[0].TaxRatePct, r.Lines[1].TaxRatePct));
        Assert.Equal((5.75m, 1.15m), (r.Lines[4].TaxAmount, r.Lines[5].TaxAmount));   // el envío y el flete pagan completo
        Assert.Equal(6.94m, r.TaxAmount);                                             // 0.0033 + 0.03795 + 6.90
        Assert.Equal(r.TaxAmount, r.Components.Sum(c => c.Amount));
        Assert.All(r.Components, c => Assert.Null(c.ExemptReason));                   // en el documento ninguno está exento en todas
    }

    [Fact]
    public async Task I8_the_state_period_with_a_client_exempt_from_the_city_tax()
    {
        await using var w = await World.CreateAsync();
        var client = await w.X.F.AddClientAsync("CX");
        await TaxTestData.SeedDocumentExemptionAsync(w.Tax, w.X.F.Db, WmsFixture.TenantId, client.ClientId, "MUN-9", w.Today.AddDays(-30), w.Today.AddDays(300), "COMPONENTS", "CITY");
        var (season, normal) = (await w.ProductAsync("S-1"), await w.ProductAsync("N-1"));
        var day = w.Today.AddDays(2);
        await w.PeriodAsync("Temporada", day, day, new[] { "STATE" }, new[] { season });
        var r = await w.CalcAsync(day, client.ClientId, Line("s", season), Line("n", normal));
        Assert.Equal((0m, TaxReasons.ExemptProductPeriod, "Temporada", "MUN-9"), (r.Lines[0].TaxAmount, r.Lines[0].Reason, r.Lines[0].ExemptionPeriod, r.Lines[0].ExemptionCertificate));
        Assert.Equal((10.5m, TaxReasons.ExemptClientPartial, (string?)null, "MUN-9"), (r.Lines[1].TaxAmount, r.Lines[1].Reason, r.Lines[1].ExemptionPeriod, r.Lines[1].ExemptionCertificate));
        Assert.Equal(new[] { ("STATE", (string?)null), ("CITY", TaxReasons.ExemptClientPartial) }, r.Components.Select(c => (c.Code, c.ExemptReason)).ToArray());

        // el cliente exento del todo sigue saliendo con su certificado
        var total = await w.X.F.AddClientAsync("CT");
        await TaxTestData.SeedDocumentExemptionAsync(w.Tax, w.X.F.Db, WmsFixture.TenantId, total.ClientId, "TOT-1", w.Today.AddDays(-30), w.Today.AddDays(300));
        var t = (await w.CalcAsync(day, total.ClientId, Line("s", season))).Lines[0];
        Assert.Equal((0m, TaxReasons.ExemptClient, (string?)null, "TOT-1"), (t.TaxAmount, t.Reason, t.ExemptionPeriod, t.ExemptionCertificate));
    }

    [Fact]
    public async Task I14_prices_with_tax_included()
    {
        await using var w = await World.CreateAsync(includedPrices: true);
        var p = await w.ProductAsync("P-1");
        await w.PeriodAsync("Sin estatal", w.Today, w.Today, new[] { "STATE" });
        var l = (await w.CalcAsync(w.Today, null, Line("p", p, 101m))).Lines[0];
        Assert.Equal((100m, 1m, 101m), (l.Net, l.TaxAmount, l.Total));
    }

    [Fact]
    public async Task I15_the_validations_with_their_exact_message_and_field()
    {
        await using var w = await World.CreateAsync();
        // otra tasa de la compañía (no la que se cobra) con un componente propio
        await w.Tax.CreateRateAsync(new TaxRateRequest("ALTA", "Otra", new DateOnly(2020, 1, 1), null, new[] { new TaxComponentDto("SPECIAL", "Especial", 4m) }), default);
        async Task Bad(string field, string message, string? scope, params string[] codes)
        {
            var ex = await Assert.ThrowsAsync<ValidationException>(() => w.Periods.CreateAsync(new TaxExemptionPeriodRequest("N", "R", w.Today, w.Today, "ALL", null, null, scope, codes), default));
            Assert.Equal(message, ex.Message);
            Assert.True(ex.Errors!.ContainsKey(field), field);
        }
        await Bad("taxScope", TaxRules.ExemptionScopeInvalid, "ESTATAL", "STATE");
        await Bad("componentCodes", "Marque al menos un componente del impuesto que la exención cubre.", "COMPONENTS");
        await Bad("componentCodes", TaxRules.ExemptionComponentInvalid, "COMPONENTS", "ES TATAL");
        await Bad("componentCodes", "Una exención puede nombrar hasta 10 componentes.", "COMPONENTS", Enumerable.Range(1, 11).Select(i => "C" + i).ToArray());
        await Bad("componentCodes", "Ninguna tasa de la compañía tiene el componente «COUNTY».", "COMPONENTS", "STATE", "COUNTY");
        await Bad("componentCodes", "La tasa por omisión (IVU) no tiene el componente «SPECIAL».", "COMPONENTS", "STATE", "SPECIAL");
        Assert.Empty(await w.X.F.Db.Set<TaxExemptionPeriod>().AsNoTracking().ToListAsync());
        // repetidos y en minúsculas: se normalizan; con ALL los códigos se ignoran
        var ok = await w.PeriodAsync("Ok", w.Today.AddDays(1), w.Today.AddDays(1), new[] { "state", "CITY", "STATE" });
        Assert.Equal("CITY,STATE", (await w.X.F.Db.Set<TaxExemptionPeriod>().AsNoTracking().SingleAsync()).ComponentCodes);
        var bad = await Assert.ThrowsAsync<ValidationException>(() => w.Periods.UpdateAsync(ok.PublicId, new TaxExemptionPeriodPatchRequest(ComponentCodes: Array.Empty<string>()), default));
        Assert.Equal(TaxRules.ExemptionComponentsRequired, bad.Message);
        w.X.F.Db.ChangeTracker.Clear();
        var all = await w.Periods.CreateAsync(new TaxExemptionPeriodRequest("Todo", "R", w.Today, w.Today, "ALL", ComponentCodes: new[] { "STATE" }), default);
        Assert.Equal(("ALL", 0), (all.TaxScope, all.ComponentCodes.Count));
    }

    [Fact]
    public async Task I16_what_a_started_period_exempts_cannot_change()
    {
        await using var w = await World.CreateAsync();
        var p = await w.PeriodAsync("Hoy", w.Today, w.Today.AddDays(5), new[] { "STATE" });
        foreach (var patch in new[]
                 {
                     new TaxExemptionPeriodPatchRequest(TaxScope: "ALL"), new TaxExemptionPeriodPatchRequest(ComponentCodes: new[] { "CITY" }),
                     new TaxExemptionPeriodPatchRequest(ComponentCodes: new[] { "CITY", "STATE" }), new TaxExemptionPeriodPatchRequest(ComponentCodes: Array.Empty<string>()),
                 })
        {
            Assert.Equal("El período ya empezó: solo se le puede cambiar la fecha final o darlo de baja.",
                (await Assert.ThrowsAsync<ConflictException>(() => w.Periods.UpdateAsync(p.PublicId, patch, default))).Message);
            w.X.F.Db.ChangeTracker.Clear();
        }
        // el formulario completo con lo mismo y otra fecha final sí pasa
        var moved = await w.Periods.UpdateAsync(p.PublicId, new TaxExemptionPeriodPatchRequest(p.Name, p.Reason, p.ValidFrom, w.Today.AddDays(9), p.Scope, TaxScope: "components", ComponentCodes: new[] { "state" }), default);
        Assert.Equal((w.Today.AddDays(9), "COMPONENTS", "STATE"), (moved.ValidTo, moved.TaxScope, Assert.Single(moved.ComponentCodes)));
        // y uno de todo el IVU tampoco pasa a componentes
        var whole = await w.PeriodAsync("Todo", w.Today, w.Today, null);
        await Assert.ThrowsAsync<ConflictException>(() => w.Periods.UpdateAsync(whole.PublicId, new TaxExemptionPeriodPatchRequest(TaxScope: "COMPONENTS", ComponentCodes: new[] { "CITY" }), default));
    }

    [Fact]
    public async Task A_component_the_rate_in_effect_no_longer_has_changes_nothing_and_warns()
    {
        await using var w = await World.CreateAsync();
        var p = await w.ProductAsync("P-1");
        var day = w.Today.AddDays(3);
        await w.PeriodAsync("Sin estatal", day, day, new[] { "STATE" });
        // la tasa cambia antes de que empiece el período: la nueva no tiene el componente STATE
        await w.Tax.CloseRateAsync((await w.Tax.ListRatesAsync(true, default)).Single().Id, new TaxRateCloseRequest(w.Today), default);
        await w.Tax.CreateRateAsync(new TaxRateRequest("IVU", "IVU", w.Today.AddDays(1), null, new[] { new TaxComponentDto("SOLO", "Único", 11.5m) }), default);
        var r = await w.CalcAsync(day, null, Line("p", p));
        Assert.Equal((11.5m, TaxReasons.Taxable, (string?)null), (r.TaxAmount, r.Lines[0].Reason, r.Lines[0].ExemptionPeriod));
        Assert.Equal("El período de exención «Sin estatal» nombra el componente STATE, que la tasa vigente no tiene: no cambió el impuesto.", Assert.Single(r.Warnings));
    }

    [Fact]
    public async Task I5_I21_the_sales_order_copies_the_charged_percent_and_the_reason()
    {
        await using var w = await World.CreateAsync();
        var (season, normal) = (await w.ProductAsync("S-1"), await w.ProductAsync("N-1"));
        await w.PeriodAsync("Hoy", w.Today, w.Today.AddDays(5), new[] { "STATE" }, new[] { season });
        var o = await w.X.DraftAsync(w.X.C1, new SalesOrderLineRequest(season.PublicId, 1m), new SalesOrderLineRequest(normal.PublicId, 1m));
        Assert.Equal(12.5m, o.TaxAmount);
        Assert.Equal(new[] { (1m, 1m, TaxReasons.ExemptProductPeriodPartial, false), (11.5m, 11.5m, TaxReasons.Taxable, false) },
            o.Lines.OrderBy(l => l.LineNo).Select(l => (l.TaxRatePct, l.TaxAmount, l.TaxReason!, l.IsTaxExempt)).ToArray());
        Assert.All(await w.X.F.Db.Set<SalesOrderLine>().AsNoTracking().ToListAsync(), l => Assert.NotNull(l.TaxRateId));
    }

    [Fact]
    public async Task I11_the_manual_tax_wins_inside_the_period_and_clearing_it_brings_the_period_back()
    {
        await using var x = await SalesChangeWorld.CreateAsync(tax: true);
        var tax = x.F.Get<TaxService>();
        await tax.CreateRateAsync(new TaxRateRequest("IVU", "IVU", new DateOnly(2020, 1, 1), null,
            new[] { new TaxComponentDto("STATE", "Estatal", 10.5m), new TaxComponentDto("CITY", "Municipal", 1m) }), default);
        await tax.UpdateSettingsAsync(new TaxSettingsRequest(DefaultRateCode: "IVU"), default);
        var today = TenantClock.Default.Today;
        await new TaxExemptionPeriodService(x.F.Db, x.F.Tenant, TenantClock.Default)
            .CreateAsync(new TaxExemptionPeriodRequest("Hoy", "OA", today, today.AddDays(5), "ALL", TaxScope: "COMPONENTS", ComponentCodes: new[] { "STATE" }), default);
        x.F.Db.ChangeTracker.Clear();
        var o = await x.RequestedAsync((x.P2, 3m));   // 3 × 8.00 = 24.00 al 1 %
        Assert.Equal((0.24m, TaxReasons.ExemptProductPeriodPartial), (o.TaxAmount, o.Lines[0].TaxReason));
        var lineId = o.Lines[0].Id;

        await x.ApplyAsync(o.PublicId, new[] { new ChangeOp(ChangeOpKinds.Tax, LineId: lineId, TaxPct: 5m, Note: "Acuerdo") });
        var manual = await x.F.Db.Set<SalesOrderLine>().AsNoTracking().SingleAsync(l => l.SalesOrderLineId == lineId);
        Assert.Equal((TaxReasons.ManualOverride, 5m, 1.20m, (decimal?)1m, (decimal?)0.24m), (manual.TaxReason, manual.TaxRatePct, manual.TaxAmount, manual.TaxComputedRatePct, manual.TaxComputedAmount));
        await x.ApplyAsync(o.PublicId, new[] { new ChangeOp(ChangeOpKinds.ClearTax, LineId: lineId) }, changeNo: 2);
        var back = await x.F.Db.Set<SalesOrderLine>().AsNoTracking().SingleAsync(l => l.SalesOrderLineId == lineId);
        Assert.Equal((TaxReasons.ExemptProductPeriodPartial, 1m, 0.24m), (back.TaxReason, back.TaxRatePct, back.TaxAmount));
        await x.AssertCoherentAsync(o.PublicId);
    }
}
