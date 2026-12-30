using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.Numbering;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Services;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 251 (Lote B del plan de numeración) — lo que el API de «Numeración» agrega al servicio del Lote A, contra SQL Server REAL (<see cref="RealOrdersFixture"/>;
/// se omite sin TEIKEM_TEST_SQLSERVER): la vista previa SIN guardar (mismo mensaje y campo que guardar, ejemplo de ahora con el contador que correspondería,
/// códigos de muestra con {client}/{consignee}, reinicio sugerido) y que una compañía no ve ni toca la numeración de otra (filtro de tenant).
/// </summary>
[Collection(RealOrdersCollection.Name)]
public sealed class TenantNumberingPreviewSqlTests(RealOrdersFixture fx)
{
    private static async Task<TenantNumberingPreviewDto> PreviewAsync(RealWorld w, string kind, string? pattern, string? reset = null, string lang = "es")
    {
        await using var s = w.Scope();
        s.Tenant.Lang = lang;
        return await s.Get<TenantNumberingService>().PreviewAsync(new TenantNumberingPreviewRequest(kind, pattern, reset), default);
    }

    private static string LocalYear() => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, LocalDay.DefaultZone).ToString("yyyy");

    [SqlServerFact]
    public async Task The_preview_draws_the_next_number_of_now_and_does_not_save_anything()
    {
        var w = await fx.NewWorldAsync("Numeración vista previa");
        await using (var s = w.Scope())
            await s.Get<TenantNumberingService>().SetNextAsync(NumberKinds.Purchase, new TenantNumberingNextRequest(23), default);

        var p = await PreviewAsync(w, NumberKinds.Purchase, " OC-{yyyy}-##### ", "never");
        Assert.True(p.IsValid);
        Assert.Null(p.Error);
        Assert.Null(p.ErrorField);
        Assert.Equal("OC-{yyyy}-#####", p.Pattern);
        Assert.Equal(NumberResetPeriods.Never, p.ResetPeriod);
        Assert.Equal(23, p.NextValue);
        Assert.Equal($"OC-{LocalYear()}-00023", p.Example);
        Assert.Equal(NumberResetPeriods.Year, p.SuggestedResetPeriod);
        Assert.False(p.UsesSampleCodes);

        // con reinicio anual el período de hoy aún no tiene fila: arrancaría en 1
        var yearly = await PreviewAsync(w, NumberKinds.Purchase, "OC-{yyyy}-#####", NumberResetPeriods.Year);
        Assert.True(yearly.IsValid);
        Assert.Equal(1, yearly.NextValue);
        Assert.Equal($"OC-{LocalYear()}-00001", yearly.Example);

        // nada se guardó: sigue la fábrica y el contador donde iba
        await using var s2 = w.Scope();
        var dto = await s2.Get<TenantNumberingService>().GetAsync(NumberKinds.Purchase, default);
        Assert.True(dto.IsFactory);
        Assert.Equal("PO-#####", dto.Pattern);
        Assert.Equal(23, dto.NextValue);
        Assert.Equal("PO-00023", dto.Example);
    }

    [SqlServerFact]
    public async Task The_preview_gives_the_same_message_and_field_as_saving()
    {
        var w = await fx.NewWorldAsync("Numeración vista previa errores");
        var unknown = await PreviewAsync(w, NumberKinds.Purchase, "PO-{aaaa}-#####");
        Assert.False(unknown.IsValid);
        Assert.Equal("pattern", unknown.ErrorField);
        Assert.Equal("El comodín {aaaa} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.", unknown.Error);
        Assert.Null(unknown.Example);

        var notCovered = await PreviewAsync(w, NumberKinds.Purchase, "PO-#####", NumberResetPeriods.Year);
        Assert.False(notCovered.IsValid);
        Assert.Equal("resetPeriod", notCovered.ErrorField);
        Assert.Equal("Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.", notCovered.Error);
        Assert.Equal("PO-00001", notCovered.Example);   // aun con el error se ve cómo saldría

        var unclosed = await PreviewAsync(w, NumberKinds.Purchase, "PO-{yyyy-#####");
        Assert.Equal(("pattern", NumberTemplate.UnclosedBraceMessage), (unclosed.ErrorField, unclosed.Error));

        var noClient = await PreviewAsync(w, NumberKinds.Purchase, "PO-{client}-#####");
        Assert.Equal("El documento «Orden de compra» no tiene cliente; no puede llevar {client}.", noClient.Error);

        var badReset = await PreviewAsync(w, NumberKinds.Purchase, "PO-#####", "WEEK");
        Assert.Equal(("resetPeriod", NumberResetPeriods.UnknownMessage), (badReset.ErrorField, badReset.Error));

        var empty = await PreviewAsync(w, NumberKinds.Purchase, "  ");
        Assert.Equal(("pattern", "El patrón es obligatorio."), (empty.ErrorField, empty.Error));

        // guardar da exactamente lo mismo (400 con el campo)
        await using var s = w.Scope();
        var ex = await Assert.ThrowsAsync<ValidationException>(() => s.Get<TenantNumberingService>().SaveAsync(NumberKinds.Purchase, new TenantNumberingSaveRequest("PO-{aaaa}-#####", null), default));
        Assert.Equal(unknown.Error, ex.Message);
        Assert.Equal(new[] { unknown.Error }, ex.Errors!["pattern"]);
        var ex2 = await Assert.ThrowsAsync<ValidationException>(() => s.Get<TenantNumberingService>().SaveAsync(NumberKinds.Purchase, new TenantNumberingSaveRequest("PO-#####", NumberResetPeriods.Year), default));
        Assert.Equal(new[] { notCovered.Error }, ex2.Errors!["resetPeriod"]);
    }

    [SqlServerFact]
    public async Task The_preview_error_comes_in_the_language_of_the_screen()
    {
        var w = await fx.NewWorldAsync("Numeración vista previa en inglés");
        async Task EnglishAsync(string kind, string pattern, string? reset, string field, string error)
        {
            var p = await PreviewAsync(w, kind, pattern, reset, "en");
            Assert.Equal((false, field, error), (p.IsValid, p.ErrorField, p.Error));   // el campo no depende del idioma
        }

        await EnglishAsync(NumberKinds.Purchase, "PO-{zz}-#####", null, "pattern",
            "The wildcard {zz} does not exist. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} or {consignee}.");
        await EnglishAsync(NumberKinds.Purchase, "PO-#####", NumberResetPeriods.Year, "resetPeriod", "To reset every year, the pattern must include {yyyy} or {yy}.");
        await EnglishAsync(NumberKinds.Purchase, "PO-#####", NumberResetPeriods.Month, "resetPeriod", "To reset every month, the pattern must include the year ({yyyy} or {yy}) and {MM}.");
        await EnglishAsync(NumberKinds.Purchase, "PO-#####", NumberResetPeriods.Day, "resetPeriod", "To reset every day, the pattern must include the year ({yyyy} or {yy}), {MM} and {dd}.");
        await EnglishAsync(NumberKinds.Purchase, "PO-{client}-#####", null, "pattern",
            $"The document \"{NumberDocumentCatalog.Find(NumberKinds.Purchase)!.NameEn}\" has no client; it cannot include {{client}}.");
        // los demás mensajes del patrón y del reinicio: ninguno se queda en español
        foreach (var (pattern, reset) in new[] { ("PO-{yyyy-#####", null), ("PO-#####", "WEEK"), ("  ", null), ("PO-2026", null), ("PO*###", null), (new string('A', 45) + "-###", null) })
        {
            var spanish = await PreviewAsync(w, NumberKinds.Purchase, pattern, reset);
            var english = await PreviewAsync(w, NumberKinds.Purchase, pattern, reset, "en");
            Assert.False(spanish.IsValid, pattern);
            Assert.Equal(spanish.ErrorField, english.ErrorField);
            Assert.NotEqual(spanish.Error, english.Error);
        }
        Assert.Null((await PreviewAsync(w, NumberKinds.Purchase, "PO-{yyyy}-#####", null, "en")).Error);
    }

    [SqlServerFact]
    public async Task The_preview_uses_sample_codes_for_client_and_consignee_and_an_unknown_document_is_404()
    {
        var w = await fx.NewWorldAsync("Numeración vista previa códigos");
        var p = await PreviewAsync(w, SalesCodes.NumberKind, "OV-{client}-{consignee}-###");
        Assert.True(p.IsValid);
        Assert.True(p.UsesClient);
        Assert.True(p.UsesConsignee);
        Assert.True(p.UsesSampleCodes);
        Assert.Equal(1, p.NextValue);   // con {client} cada cliente lleva su cuenta: la de un cliente nuevo
        Assert.Equal($"OV-{TenantNumberingService.SampleClientCode}-{TenantNumberingService.SampleConsigneeCode}-001", p.Example);
        Assert.Equal(NumberResetPeriods.Never, p.SuggestedResetPeriod);

        var daily = await PreviewAsync(w, SalesCodes.NumberKind, "OV-{yy}{MM}{dd}-###");
        Assert.Equal(NumberResetPeriods.Day, daily.SuggestedResetPeriod);

        await using var s = w.Scope();
        await Assert.ThrowsAsync<NotFoundException>(() => s.Get<TenantNumberingService>().PreviewAsync(new TenantNumberingPreviewRequest("NOPE", "X-#", null), default));
        await Assert.ThrowsAsync<NotFoundException>(() => s.Get<TenantNumberingService>().PreviewAsync(null, default));
    }

    [SqlServerFact]
    public async Task The_per_client_documents_say_so_in_the_dto()
    {
        var w = await fx.NewWorldAsync("Numeración por cliente en el DTO");
        await using var s = w.Scope();
        var svc = s.Get<TenantNumberingService>();
        Assert.True((await svc.GetAsync(NumberKinds.Order, default)).PerClient);     // número de envío (Lote 252)
        Assert.True((await svc.GetAsync(NumberKinds.Invoice, default)).PerClient);   // factura del cliente (FCL-)
        Assert.False((await svc.GetAsync(NumberKinds.Purchase, default)).PerClient);
        Assert.False((await svc.GetAsync(NumberDocumentCatalog.ClaimKind, default)).PerClient);
        // en la lista, exactamente los del catálogo marcados por cliente
        var list = await svc.ListAsync(default);
        Assert.Equal(NumberDocumentCatalog.All.Where(d => d.PerClient).Select(d => d.Kind).Intersect(list.Select(d => d.Kind)).OrderBy(k => k),
            list.Where(d => d.PerClient).Select(d => d.Kind).OrderBy(k => k));
    }

    [SqlServerFact]
    public async Task A_company_does_not_see_nor_touch_the_numbering_of_another()
    {
        var a = await fx.NewWorldAsync("Numeración compañía A");
        var b = await fx.NewWorldAsync("Numeración compañía B");
        await using (var s = a.Scope())
        {
            var svc = s.Get<TenantNumberingService>();
            await svc.SaveAsync(NumberKinds.Receipt, new TenantNumberingSaveRequest("RA-{yy}-#####", NumberResetPeriods.Year), default);
            await svc.SetNextAsync(NumberKinds.CycleCount, new TenantNumberingNextRequest(40), default);
        }
        await using (var s = b.Scope())
        {
            var svc = s.Get<TenantNumberingService>();
            var receipt = await svc.GetAsync(NumberKinds.Receipt, default);
            Assert.True(receipt.IsFactory);
            Assert.Equal("REC-#####", receipt.Pattern);
            Assert.Null(receipt.UpdatedAtUtc);
            Assert.Equal(1, (await svc.GetAsync(NumberKinds.CycleCount, default)).NextValue);
            // B cambia lo suyo y A no se entera
            await svc.SaveAsync(NumberKinds.Receipt, new TenantNumberingSaveRequest("RB-#####", null), default);
        }
        await using (var s = a.Scope())
        {
            var svc = s.Get<TenantNumberingService>();
            Assert.Equal("RA-{yy}-#####", (await svc.GetAsync(NumberKinds.Receipt, default)).Pattern);
            Assert.Equal(40, (await svc.GetAsync(NumberKinds.CycleCount, default)).NextValue);
        }
    }
}
