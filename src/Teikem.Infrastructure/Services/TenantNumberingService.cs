using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Accounting;
using Teikem.Domain.Billing;
using Teikem.Domain.Cod;
using Teikem.Domain.Common;
using Teikem.Domain.Constants;
using Teikem.Domain.ExitNotices;
using Teikem.Domain.Fleet;
using Teikem.Domain.Numbering;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Domain.Trips;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Abstractions;
using Teikem.Infrastructure.Contracts;
using Teikem.Infrastructure.Exceptions;
using Teikem.Infrastructure.Orders;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Lote 250 (Lote A del plan de numeración) — configuración de la numeración de los documentos de la compañía: leer, cambiar el patrón y el
/// reinicio, subir el «Siguiente número» (solo hacia arriba) y «Restablecer» (patrón y reinicio de fábrica). El API, el permiso (el mismo que
/// edita los ajustes de la compañía, con confirmación de identidad) y la pantalla son del lote B: este servicio no revisa permisos.
/// Reglas: cambiar el patrón NO toca el contador (el consecutivo sigue donde iba); los documentos ya creados conservan su número; el
/// siguiente número nunca baja del último emitido (409); un patrón cuyo siguiente número ya existe no se guarda (409).
/// TenantId sale del principal; todo pasa por el filtro de tenant.
/// </summary>
public sealed class TenantNumberingService(
    TeikemDbContext db, ITenantContext tenant, NumberSequenceService counters, INumberPatternProvider patterns, ITenantClock clock,
    ModuleService? modules = null, IMessageLocalizer? localizer = null)
{
    /// <summary>Los documentos de la compañía con su numeración vigente (sin los de módulos apagados), en el orden del catálogo.</summary>
    public async Task<IReadOnlyList<TenantNumberingDto>> ListAsync(CancellationToken ct)
    {
        var result = new List<TenantNumberingDto>();
        foreach (var doc in NumberDocumentCatalog.All)
        {
            if (doc.ModuleKey is not null && modules is not null && !await modules.IsEnabledAsync(doc.ModuleKey, ct)) continue;
            result.Add(await ToDtoAsync(doc, ct));
        }
        return result;
    }

    public async Task<TenantNumberingDto> GetAsync(string kind, CancellationToken ct) => await ToDtoAsync(Document(kind), ct);

    /// <summary>
    /// Cambia el patrón y el reinicio. 400 con el mensaje exacto de NumberTemplate/NumberResetPeriods; 409 si el siguiente número que daría
    /// (contador de la compañía, período de hoy) ya existe. No toca el contador.
    /// </summary>
    public async Task<TenantNumberingDto> SaveAsync(string kind, TenantNumberingSaveRequest? req, CancellationToken ct)
    {
        var doc = Document(kind);
        var pattern = req?.Pattern?.Trim();
        var reset = NumberResetPeriods.Normalize(req?.ResetPeriod) ?? throw new ValidationException("resetPeriod", NumberResetPeriods.UnknownMessage);
        var error = NumberTemplate.Validate(doc, pattern, reset, LocalNow());   // Lote 252: el documento por cliente explica su {client}
        if (error is not null) throw new ValidationException(error.Contains("reiniciar", StringComparison.Ordinal) ? "resetPeriod" : "pattern", error);
        await EnsureNextIsFreeAsync(doc, pattern!, reset, ct);
        await UpsertAsync(doc, pattern!, reset, ct);
        return await ToDtoAsync(doc, ct);
    }

    /// <summary>«Restablecer»: vuelve al patrón y al reinicio de fábrica (409 si con la fábrica el siguiente número ya existe). No toca el contador.</summary>
    public async Task<TenantNumberingDto> ResetAsync(string kind, CancellationToken ct)
    {
        var doc = Document(kind);
        await EnsureNextIsFreeAsync(doc, doc.DefaultPattern, doc.DefaultReset, ct);
        await UpsertAsync(doc, doc.DefaultPattern, doc.DefaultReset, ct);
        return await ToDtoAsync(doc, ct);
    }

    /// <summary>
    /// «Siguiente número» del contador (de la compañía, o del cliente si se indica y el patrón es por cliente), en el período de hoy: solo hacia
    /// arriba. 400 si falta o es menor que 1; 409 «El siguiente número no puede ser menor que el último emitido (…).».
    /// </summary>
    public async Task<TenantNumberingDto> SetNextAsync(string kind, TenantNumberingNextRequest? req, CancellationToken ct, int? clientId = null)
    {
        var doc = Document(kind);
        if (doc.PerClient) throw new ValidationException("nextValue", TenantNumberingCodes.NextValuePerClientMessage);   // envío y factura del cliente: el contador es de cada cliente
        if (req?.NextValue is not long next || next < 1) throw new ValidationException("nextValue", TenantNumberingCodes.NextValueInvalidMessage);
        var setting = await patterns.GetAsync(doc.Kind, ct);
        var parsed = NumberTemplate.Parse(setting.Pattern);
        var local = LocalNow();
        var scope = CompanyNumbering.Scope(parsed, setting.ResetPeriod, local, doc.AcceptsClient ? clientId : null);
        var current = await counters.PeekAsync(doc.Kind, scope.ClientId, scope.PeriodKey, ct);
        if (next < current || !await counters.RaiseNextAsync(doc.Kind, scope.ClientId, scope.PeriodKey, next, ct))
        {
            var last = await counters.PeekAsync(doc.Kind, scope.ClientId, scope.PeriodKey, ct) - 1;
            throw new ConflictException(TenantNumberingCodes.BelowLastIssuedMessage(NumberTemplate.Render(parsed.Tokens, Math.Max(last, 0), new NumberTemplate.Values(local))));
        }
        return await ToDtoAsync(doc, ct);
    }

    /// <summary>Lote 251 — códigos de muestra con los que la vista previa dibuja {client} y {consignee} (el ejemplo del plan: C0457).</summary>
    public const string SampleClientCode = "CLIENTE1";
    public const string SampleConsigneeCode = "C0457";

    /// <summary>
    /// Lote 251 — vista previa SIN guardar (el «ejemplo en vivo» de la pestaña «Numeración»): la misma validación que guardar (mensaje y campo, sin
    /// lanzar) y cómo saldría el siguiente número ahora mismo con ese patrón y ese reinicio (contador de la compañía del período que correspondería;
    /// con {client}, el 1 de un cliente nuevo y el código de muestra). 404 solo si el documento no existe. No escribe nada.
    /// </summary>
    public async Task<TenantNumberingPreviewDto> PreviewAsync(TenantNumberingPreviewRequest? req, CancellationToken ct)
    {
        var doc = Document(req?.Kind);
        var pattern = req?.Pattern?.Trim() ?? string.Empty;
        var reset = NumberResetPeriods.Normalize(req?.ResetPeriod);
        var local = LocalNow();
        var parsed = NumberTemplate.Parse(pattern);
        string? error;
        string? field;
        if (reset is null)
        {
            error = NumberResetPeriods.UnknownMessage;
            field = "resetPeriod";
        }
        else
        {
            error = NumberTemplate.Validate(doc, pattern, reset, local);   // Lote 252: el documento por cliente explica su {client}
            field = error is null ? null : error.Contains("reiniciar", StringComparison.Ordinal) ? "resetPeriod" : "pattern";
        }
        var suggested = parsed.Ok ? NumberResetPeriods.Suggest(parsed) : NumberResetPeriods.Never;
        string? example = null;
        long next = 0;
        if (parsed.Ok)
        {
            if (parsed.UsesClient) next = 1;
            else
            {
                var scope = CompanyNumbering.Scope(parsed, reset ?? NumberResetPeriods.Never, local, null);
                next = await counters.PeekAsync(doc.Kind, scope.ClientId, scope.PeriodKey, ct);
            }
            example = NumberTemplate.Render(parsed.Tokens, next, new NumberTemplate.Values(local,
                parsed.UsesClient ? SampleClientCode : null, parsed.UsesConsignee ? SampleConsigneeCode : null));
        }
        var usesCodes = parsed.Ok && (parsed.UsesClient || parsed.UsesConsignee);
        return new TenantNumberingPreviewDto(doc.Kind, pattern, reset ?? (req?.ResetPeriod ?? string.Empty), error is null, error is null ? null : Shown(doc, error), field,
            example, next, suggested, parsed.Ok && parsed.UsesClient, parsed.Ok && parsed.UsesConsignee, usesCodes, SampleClientCode, SampleConsigneeCode);
    }

    // ---------------------------------------------------------------- internos

    /// <summary>
    /// El mensaje de validación en el idioma de la pantalla. La vista previa lo devuelve dentro de una respuesta correcta, así que el middleware de errores no lo traduce;
    /// el nombre del documento que cita el mensaje también va en ese idioma.
    /// </summary>
    private string Shown(NumberDocument doc, string error)
        => localizer is null ? error : localizer.Localize(error.Replace($"«{doc.NameEs}»", $"«{doc.Name(tenant.Lang)}»", StringComparison.Ordinal), tenant.Lang);

    private static NumberDocument Document(string? kind)
        => NumberDocumentCatalog.Find(kind?.Trim()) ?? throw new NotFoundException("Documento con número", kind);

    private DateTime LocalNow() => LocalDay.ToLocal(clock.UtcNow, clock.Zone);

    private async Task<TenantNumberingDto> ToDtoAsync(NumberDocument doc, CancellationToken ct)
    {
        var setting = await patterns.GetAsync(doc.Kind, ct);
        var parsed = NumberTemplate.Parse(setting.Pattern);
        var local = LocalNow();
        var scope = CompanyNumbering.Scope(parsed, setting.ResetPeriod, local, null);
        var next = await counters.PeekAsync(doc.Kind, scope.ClientId, scope.PeriodKey, ct);
        var example = parsed.Ok ? NumberTemplate.Render(parsed.Tokens, next, new NumberTemplate.Values(local)) : setting.Pattern;
        var updated = await db.TenantNumberings.AsNoTracking().Where(n => n.Kind == doc.Kind).Select(n => (DateTime?)n.UpdatedAtUtc).FirstOrDefaultAsync(ct);
        return new TenantNumberingDto(doc.Kind, doc.Name(tenant.Lang), doc.Group, doc.ModuleKey, setting.Pattern, setting.ResetPeriod, setting.IsFactory,
            doc.DefaultPattern, doc.DefaultReset, doc.AcceptsClient, doc.AcceptsConsignee, doc.MaxLength, next, example, updated, doc.PerClient);
    }

    /// <summary>409 si el siguiente número de la compañía (período de hoy, sin cliente ni consignatario) con ese patrón ya existe. Un patrón por cliente no se comprueba aquí: cada cliente lleva su cuenta y su código va en el número.</summary>
    private async Task EnsureNextIsFreeAsync(NumberDocument doc, string pattern, string reset, CancellationToken ct)
    {
        var parsed = NumberTemplate.Parse(pattern);
        if (!parsed.Ok || parsed.UsesClient) return;
        var local = LocalNow();
        var scope = CompanyNumbering.Scope(parsed, reset, local, null);
        var next = await counters.PeekAsync(doc.Kind, null, scope.PeriodKey, ct);
        var number = NumberTemplate.Render(parsed.Tokens, next, new NumberTemplate.Values(local));
        if (await NumberExistsAsync(doc.Kind, number, ct)) throw new ConflictException(TenantNumberingCodes.NextExistsMessage(number));
    }

    private async Task UpsertAsync(NumberDocument doc, string pattern, string reset, CancellationToken ct)
    {
        var tenantId = tenant.TenantId ?? throw new ForbiddenException("No hay tenant activo en la sesión.");
        var row = await db.TenantNumberings.FirstOrDefaultAsync(n => n.Kind == doc.Kind, ct);
        if (row is null)
        {
            row = new TenantNumbering { TenantId = tenantId, Kind = doc.Kind };
            db.TenantNumberings.Add(row);
        }
        row.Pattern = pattern;
        row.ResetPeriod = reset;
        row.UpdatedAtUtc = DateTime.UtcNow;
        row.UpdatedBy = tenant.UserId;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) when (row.TenantNumberingId == 0)
        {
            // otro guardado simultáneo creó la fila (UQ_TenantNumbering): se vuelve a leer y se aplica encima
            db.ChangeTracker.Clear();
            var existing = await db.TenantNumberings.FirstAsync(n => n.Kind == doc.Kind, ct);
            existing.Pattern = pattern;
            existing.ResetPeriod = reset;
            existing.UpdatedAtUtc = DateTime.UtcNow;
            existing.UpdatedBy = tenant.UserId;
            await db.SaveChangesAsync(ct);
        }
        patterns.Invalidate(tenantId);
    }

    /// <summary>¿Ya hay un documento de ese tipo con ese número en la compañía? (todas las consultas pasan por el filtro de tenant).</summary>
    internal async Task<bool> NumberExistsAsync(string kind, string number, CancellationToken ct) => kind switch
    {
        NumberKinds.Purchase => await db.Set<PurchaseOrder>().AnyAsync(x => x.Number == number, ct),
        AsnCodes.NumberKind => await db.Set<Asn>().AnyAsync(x => x.Number == number, ct),
        NumberKinds.Receipt => await db.Set<ReceiptHeader>().AnyAsync(x => x.Number == number, ct),
        ReceiptGroupCodes.NumberKind => await db.Set<ReceiptGroup>().AnyAsync(x => x.Number == number, ct),
        ExitNoticeCodes.NumberKind => await db.Set<ExitNotice>().AnyAsync(x => x.Number == number, ct),
        NumberKinds.PackBatch => await db.Set<PickBatch>().AnyAsync(x => x.Number == number, ct)
                                 || await db.Set<PickGroup>().AnyAsync(x => x.Number == number, ct)
                                 || await db.TransportOrders.AnyAsync(x => x.PackBatchNumber == number, ct),
        NumberKinds.ManualIssue => await db.Set<PickBatch>().AnyAsync(x => x.Number == number, ct),
        NumberKinds.CycleCount => await db.Set<CycleCount>().AnyAsync(x => x.Number == number, ct),
        NumberKinds.CrossDock => await db.Set<CrossDockPlan>().AnyAsync(x => x.Number == number, ct),
        NumberKinds.MultiAdjust => await db.Set<MultiAdjustment>().AnyAsync(x => x.Number == number, ct),
        AssembledKitCodes.AssemblyNumberKind => await db.Set<KitAssembly>().AnyAsync(x => x.Number == number, ct),
        AssembledKitCodes.DisassemblyNumberKind => await db.Set<KitDisassembly>().AnyAsync(x => x.Number == number, ct),
        NumberKinds.WorkOrder => await db.Set<MaintenanceWorkOrder>().AnyAsync(x => x.Number == number, ct),
        NumberKinds.Rental => await db.Set<Rental>().AnyAsync(x => x.Number == number, ct),
        NumberKinds.RentalReturn => await db.Set<RentalReturn>().AnyAsync(x => x.Number == number, ct),
        SalesCodes.NumberKind => await db.Set<SalesOrder>().AnyAsync(x => x.Number == number, ct),
        ReturnCodes.NumberKind => await db.Set<SalesReturn>().AnyAsync(x => x.Number == number, ct),
        SalesDispatchDocumentCodes.NumberKind => await db.Set<SalesDispatchDocument>().AnyAsync(x => x.Number == number, ct),   // Lote 264
        BillingCodes.NumberKind => await db.Set<Invoice>().AnyAsync(x => x.InvoiceNumber == number, ct),
        CreditCodes.NumberKind => await db.Set<CreditNote>().AnyAsync(x => x.CreditNumber == number, ct),
        NumberKinds.Trip => await db.Set<Trip>().AnyAsync(x => x.Code == number, ct),
        SettlementCodes.NumberKind => await db.Set<DriverSettlementRun>().AnyAsync(x => x.Number == number, ct),
        RemittanceCodes.NumberKind => await db.Set<CodRemittanceBatch>().AnyAsync(x => x.Number == number, ct),
        AccountingCodes.NumberKindPurchases or AccountingCodes.NumberKindDispatches => await db.Set<AccountingRun>().AnyAsync(x => x.Number == number, ct),
        NumberDocumentCatalog.ClaimKind => await db.Claims.AnyAsync(x => x.Number == number, ct),
        _ => false,
    };
}
