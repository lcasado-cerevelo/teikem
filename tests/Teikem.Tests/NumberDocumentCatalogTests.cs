using System.Reflection;
using System.Text.RegularExpressions;
using Teikem.Domain.Accounting;
using Teikem.Domain.Billing;
using Teikem.Domain.Clients;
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
using Teikem.Infrastructure.Persistence.Scripts;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 250 — el catálogo de documentos de la compañía: toda clave tiene un patrón de fábrica válido cuyo ejemplo es EXACTAMENTE el número de
/// hoy, el reinicio de fábrica es «nunca», los que admiten {client}/{consignee} son los de la tabla 2.2b del plan, y la sección SQL del lote
/// (estática: marca, guardas de idempotencia, CHECK con todas las claves).
/// </summary>
public class NumberDocumentCatalogTests
{
    private static readonly DateTime Moment = new(2026, 12, 2, 14, 5, 9);

    /// <summary>El número de HOY con el consecutivo 7 (lo que dibujaban los servicios antes del lote).</summary>
    public static readonly Dictionary<string, string> TodayNumberFor7 = new()
    {
        [NumberKinds.Purchase] = "PO-00007",
        [AsnCodes.NumberKind] = "LLE-00007",
        [NumberKinds.Receipt] = "REC-00007",
        [ReceiptGroupCodes.NumberKind] = "RCM-00007",
        [ExitNoticeCodes.NumberKind] = "SAL-00007",
        [NumberKinds.PackBatch] = "EMP-00007",
        [NumberKinds.ManualIssue] = "DMA-00007",
        [NumberKinds.CycleCount] = "CC-00007",
        [NumberKinds.CrossDock] = "XD-00007",
        [NumberKinds.MultiAdjust] = "AJM-000007",
        [AssembledKitCodes.AssemblyNumberKind] = "ARM-00007",
        [AssembledKitCodes.DisassemblyNumberKind] = "DES-00007",
        [NumberKinds.WorkOrder] = "OT-00007",
        [NumberKinds.Rental] = "REN-00007",
        [NumberKinds.RentalReturn] = "DRN-00007",
        [SalesCodes.NumberKind] = "OV-00007",
        [ReturnCodes.NumberKind] = "DV-00007",
        [BillingCodes.NumberKind] = "FAC-00007",
        [CreditCodes.NumberKind] = "NC-00007",
        [NumberKinds.Trip] = "2026-0007",
        [SettlementCodes.NumberKind] = "LIQ-00007",
        [RemittanceCodes.NumberKind] = "REM-00007",
        [AccountingCodes.NumberKindPurchases] = "CMP-00007",
        [AccountingCodes.NumberKindDispatches] = "DSP-00007",
        [NumberDocumentCatalog.ClaimKind] = "RCL-00007",
        [SalesDispatchDocumentCodes.NumberKind] = "DSP-00007",   // Lote 264: documento de despacho (mismo aspecto que la corrida de despachos; contador propio)
        // Lote 252: los números por cliente de la orden de envío (el de la factura del cliente pasa a FCL-, decisión 2)
        [NumberKinds.Order] = "ORD-00007",
        [NumberKinds.Invoice] = "FCL-00007",
    };

    [Fact]
    public void Every_document_has_a_valid_factory_pattern_that_draws_todays_number()
    {
        Assert.Equal(TodayNumberFor7.Keys.OrderBy(k => k), NumberDocumentCatalog.All.Select(d => d.Kind).OrderBy(k => k));
        foreach (var d in NumberDocumentCatalog.All)
        {
            Assert.Null(NumberTemplate.Validate(d.DefaultPattern, d.DefaultReset, d.NameEs, d.AcceptsClient, d.AcceptsConsignee, Moment, d.MaxLength));
            Assert.Equal(NumberResetPeriods.Never, d.DefaultReset);
            Assert.Equal(40, d.MaxLength);
            Assert.True(NumberingRules.IsKnownKind(d.Kind), d.Kind);
            Assert.False(string.IsNullOrWhiteSpace(d.NameEs) || string.IsNullOrWhiteSpace(d.NameEn), d.Kind);
            Assert.Equal(TodayNumberFor7[d.Kind], NumberTemplate.Render(d.DefaultPattern, 7, new NumberTemplate.Values(Moment)));
        }
    }

    [Fact]
    public void The_factory_patterns_are_the_old_constants()
    {
        Assert.Equal(PurchaseOrderRules.NumberPattern, NumberDocumentCatalog.Get(NumberKinds.Purchase).DefaultPattern);
        Assert.Equal(NumberingRules.PackBatchPattern, NumberDocumentCatalog.Get(NumberKinds.PackBatch).DefaultPattern);
        Assert.Equal(WmsNumbering.ManualIssuePattern, NumberDocumentCatalog.Get(NumberKinds.ManualIssue).DefaultPattern);
        Assert.Equal(SalesCodes.NumberPattern, NumberDocumentCatalog.Get(SalesCodes.NumberKind).DefaultPattern);
        Assert.Equal(BillingCodes.NumberPattern, NumberDocumentCatalog.Get(BillingCodes.NumberKind).DefaultPattern);
        // los de WmsNumbering y los de cada módulo dibujan igual que el catálogo con cualquier consecutivo (incluido el desborde)
        foreach (var n in new long[] { 1, 99999, 123456 })
        {
            foreach (var k in new[] { NumberKinds.Receipt, NumberKinds.CycleCount, NumberKinds.CrossDock, NumberKinds.Purchase, NumberKinds.Rental, NumberKinds.RentalReturn, NumberKinds.ManualIssue, NumberKinds.MultiAdjust })
                Assert.Equal(WmsNumbering.Format(k, n), NumberTemplate.Render(NumberDocumentCatalog.Get(k).DefaultPattern, n, new NumberTemplate.Values(Moment)));
            Assert.Equal(NumberFormat.Resolve(AccountingCodes.NumberPatternOf(AccountingCodes.KindPurchases), n),
                NumberTemplate.Render(NumberDocumentCatalog.Get(AccountingCodes.NumberKindPurchases).DefaultPattern, n, new NumberTemplate.Values(Moment)));
            Assert.Equal(NumberFormat.Resolve(AccountingCodes.NumberPatternOf(AccountingCodes.KindDispatches), n),
                NumberTemplate.Render(NumberDocumentCatalog.Get(AccountingCodes.NumberKindDispatches).DefaultPattern, n, new NumberTemplate.Values(Moment)));
        }
    }

    [Fact]
    public void The_route_keeps_the_plan_year_as_before()
    {
        foreach (var (date, seq) in new[] { (new DateOnly(2026, 3, 15), 7L), (new DateOnly(2027, 1, 1), 12345L), (new DateOnly(2026, 12, 31), 1L) })
        {
            var local = CompanyNumbering.LocalMoment(new DateTime(2026, 12, 31, 23, 59, 59), date);
            Assert.Equal(TripPlanningRules.FormatCode(date, seq), NumberTemplate.Render(NumberDocumentCatalog.TripDefaultPattern, seq, new NumberTemplate.Values(local)));
        }
    }

    [Fact]
    public void Client_and_consignee_wildcards_follow_the_plan_table()
    {
        string[] withClient = [AsnCodes.NumberKind, ReceiptGroupCodes.NumberKind, ExitNoticeCodes.NumberKind, NumberKinds.PackBatch, NumberKinds.Rental, NumberKinds.RentalReturn,
            SalesCodes.NumberKind, ReturnCodes.NumberKind, BillingCodes.NumberKind, CreditCodes.NumberKind, RemittanceCodes.NumberKind, NumberDocumentCatalog.ClaimKind,
            SalesDispatchDocumentCodes.NumberKind];   // Lote 264
        string[] withConsignee = [SalesCodes.NumberKind, NumberDocumentCatalog.ClaimKind, NumberKinds.Order, NumberKinds.Invoice];   // Lote 252: el envío y la factura del cliente (decisión 8)
        Assert.Equal(withClient.OrderBy(k => k), NumberDocumentCatalog.All.Where(d => d.AcceptsClient).Select(d => d.Kind).OrderBy(k => k));
        Assert.Equal(withConsignee.OrderBy(k => k), NumberDocumentCatalog.All.Where(d => d.AcceptsConsignee).Select(d => d.Kind).OrderBy(k => k));
        // y el validador lo hace cumplir con el nombre del documento
        var po = NumberDocumentCatalog.Get(NumberKinds.Purchase);
        Assert.Equal("El documento «Orden de compra» no tiene cliente; no puede llevar {client}.",
            NumberTemplate.Validate("PO-{client}-#####", NumberResetPeriods.Never, po.NameEs, po.AcceptsClient, po.AcceptsConsignee, Moment));
    }

    [Fact]
    public void The_package_and_the_waybill_stay_out_of_the_company_catalog_and_order_and_invoice_are_per_client()
    {
        // Lote 252: el envío y la factura del cliente entran como documentos POR CLIENTE; el paquete (número del sistema sin formato propio) y el
        // conduce (secuencial del día por consignatario) se quedan fuera
        foreach (var k in new[] { NumberKinds.Package, WaybillCodes.NumberKind })
            Assert.False(NumberDocumentCatalog.Contains(k), k);
        Assert.Equal(new[] { NumberKinds.Order, NumberKinds.Invoice }, NumberDocumentCatalog.All.Where(d => d.PerClient).Select(d => d.Kind));
        Assert.Equal(new[] { NumberKinds.Order, NumberKinds.Invoice, NumberKinds.Package }, NumberDocumentCatalog.PerClientDocuments.Select(d => d.Kind));
        Assert.Same(NumberDocumentCatalog.Package, NumberDocumentCatalog.FindAny(NumberKinds.Package));
        Assert.Null(NumberDocumentCatalog.FindAny(WaybillCodes.NumberKind));
        Assert.Null(NumberDocumentCatalog.Find("NOPE"));
        Assert.Throws<ArgumentOutOfRangeException>(() => NumberDocumentCatalog.Get("NOPE"));
    }

    [Fact]
    public void The_tenant_numbering_entity_is_audited_and_tenant_scoped()
    {
        Assert.Equal(TenantNumberingCodes.EntityType, typeof(TenantNumbering).GetCustomAttribute<AuditEntityAttribute>()!.EntityTypeCode);
        Assert.True(typeof(ITenantScoped).IsAssignableFrom(typeof(TenantNumbering)));
        Assert.NotNull(typeof(TenantNumbering).GetProperty(nameof(TenantNumbering.UpdatedAtUtc))!.GetCustomAttribute<NotAuditedAttribute>());
        Assert.Equal("Con ese patrón el siguiente número (OV-00023) ya existe; suba el siguiente número.", TenantNumberingCodes.NextExistsMessage("OV-00023"));
        Assert.Equal("El siguiente número no puede ser menor que el último emitido (OV-00031).", TenantNumberingCodes.BelowLastIssuedMessage("OV-00031"));
    }

    // ---------------------------------------------------------------- sección SQL (estática)

    internal const string Marker = "2026-12-02 — Lote 250: Numeración de los documentos de la compañía";

    internal static string Section()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        var at = sql.IndexOf(Marker, StringComparison.Ordinal);
        Assert.True(at > 0, "Falta la sección del Lote 250 en logistica-db-update.sql.");
        return SqlSections.From(sql, sql.LastIndexOf("/* ----", at, StringComparison.Ordinal));
    }

    [Fact]
    public void The_sql_section_is_idempotent_and_never_deletes_data()
    {
        var section = Section();
        var code = Lote248SqlTests.Statements(section);
        Assert.DoesNotContain("DELETE", code, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("DROP TABLE", code, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("DROP COLUMN", code, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("IF COL_LENGTH('dbo.NumberSequence', 'PeriodKey') IS NULL", code);
        Assert.Contains("ADD CONSTRAINT UQ_NumberSequence UNIQUE (TenantId, Kind, ClientId, PeriodKey)", code);
        Assert.Contains("IF OBJECT_ID(N'dbo.TenantNumbering', N'U') IS NULL CREATE TABLE dbo.TenantNumbering", code);
        Assert.Contains("CONSTRAINT UQ_TenantNumbering UNIQUE (TenantId, Kind)", code);
        Assert.Contains("N'TENANT_NUMBERING'", code);
        foreach (var col in new[] { "ExitNotice ALTER COLUMN Number NVARCHAR(40)", "SalesReturn ALTER COLUMN Number NVARCHAR(40)", "Claim ALTER COLUMN Number NVARCHAR(40)", "CreditNote ALTER COLUMN CreditNumber NVARCHAR(40)" })
            Assert.Contains(col, code);
        // cada DROP va guardado por un IF (EXISTS) en su mismo lote
        foreach (var batch in Lote248SqlTests.Batches(section).Where(b => Regex.IsMatch(Lote248SqlTests.Statements(b), @"\bDROP\b")))
            Assert.Contains("IF EXISTS", Lote248SqlTests.Statements(batch));
    }

    /// <summary>
    /// El CHECK vigente es el ÚLTIMO que define el archivo (las secciones publicadas no se reescriben: cada lote que agrega un tipo de contador lo vuelve a crear
    /// al final, p. ej. DISPATCHDOC en el Lote 264); la sección del Lote 250 tiene el suyo.
    /// </summary>
    [Fact]
    public void The_kind_check_admits_every_catalog_kind_and_the_per_client_ones()
    {
        var sql = File.ReadAllText(Path.Combine(DatabaseInitializer.ResolveRepoRoot(null), "Diseño", "logistica-db-update.sql")).Replace("\r\n", "\n");
        Assert.Matches(@"CK_NumberSequence_Kind CHECK \(Kind IN \(", Section());
        var check = Regex.Matches(sql, @"CK_NumberSequence_Kind CHECK \(Kind IN \(([^)]*)\)\)").Last().Groups[1].Value;
        var kinds = Regex.Matches(check, "'([A-Z]+)'").Select(m => m.Groups[1].Value).ToHashSet();
        foreach (var d in NumberDocumentCatalog.All) Assert.Contains(d.Kind, kinds);
        foreach (var k in new[] { NumberKinds.Order, NumberKinds.Invoice, NumberKinds.Package, WaybillCodes.NumberKind }) Assert.Contains(k, kinds);
        foreach (var k in kinds) Assert.True(NumberingRules.IsKnownKind(k), k);
    }
}
