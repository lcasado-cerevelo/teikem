using System.Text;
using Teikem.Domain.Billing;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Tests.Fixtures;
using Xunit;
using F = Teikem.Tests.Fixtures.QuickBooksOpenInvoicesFixture;
using R = Teikem.Domain.Sales.ReceivableRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 257 — reglas puras de cuentas por cobrar: días del término y vencimiento de las facturas de Teikem, lector del reporte «Facturas abiertas» de QuickBooks
/// (encabezado, grupos, totales, fechas, signos, rechazos), tipo y origen de las filas, antigüedad, vencido con gracia (inmediatos y con días), créditos aplicados desde
/// lo más viejo, mínimo, modo efectivo del bloqueo, datos desactualizados y el umbral del cambio grande. Con el reporte sintético (nombres inventados).
/// </summary>
public class ReceivableRulesTests
{
    private static readonly DateOnly Today = new(2026, 12, 8);

    // ---------------------------------------------------------------- términos y vencimiento (decisión 6)

    [Theory]
    [InlineData("COD", 0)]
    [InlineData("CHEQUE", 0)]
    [InlineData("CASH", 0)]
    [InlineData("ACH", 0)]
    [InlineData("CONSIGNMENT", 90)]
    [InlineData("PK_BY_REP", 0)]
    [InlineData("NET15", 15)]
    [InlineData("NET20", 20)]
    [InlineData("net30", 30)]
    [InlineData("NET45", 45)]
    [InlineData("NET60", 60)]
    public void Term_days_follow_the_payment_term_catalog(string code, int days)
    {
        Assert.Equal(days, R.TermDays(code));
        Assert.Equal(Today.AddDays(days), R.InvoiceDueDate(Today, code, 30));
        Assert.Equal(days == 0, R.IsImmediateTerm(code));
    }

    [Fact]
    public void Without_a_term_the_invoice_uses_the_company_days()
    {
        Assert.Null(R.TermDays(null));
        Assert.Null(R.TermDays("RARO"));
        Assert.Equal(30, R.InvoiceDueDays(null, 30));
        Assert.Equal(Today.AddDays(30), R.InvoiceDueDate(Today, null, 30));
        Assert.Equal(Today.AddDays(10), R.InvoiceDueDate(Today, "RARO", 10));
        Assert.Equal(Today, R.InvoiceDueDate(Today, null, -4));   // nunca antes de la emisión
        // la facturación usa la misma regla con el tope de siempre
        Assert.Equal(Today.AddDays(45), BillingRules.DueDate(Today, R.InvoiceDueDays("NET45", 30)));
    }

    [Fact]
    public void QuickBooks_terms_map_to_teikem_codes_and_immediate_falls_back_to_the_dates()
    {
        Assert.Equal("NET30", R.QuickBooksTermCode("Net 30"));
        Assert.Equal("CHEQUE", R.QuickBooksTermCode("CHEQUE"));
        Assert.Equal("CONSIGNMENT", R.QuickBooksTermCode("Consignment"));
        Assert.Null(R.QuickBooksTermCode(""));
        Assert.True(R.IsImmediate("ACH", Today, Today.AddDays(30)));        // el término manda
        Assert.False(R.IsImmediate("NET30", Today, Today));
        Assert.True(R.IsImmediate(null, Today, Today));                      // sin término: vence el día que se emitió
        Assert.False(R.IsImmediate(null, Today, Today.AddDays(15)));
        Assert.True(R.IsImmediate(null, Today, null));
    }

    // ---------------------------------------------------------------- el lector del reporte

    [Fact]
    public void The_reader_takes_groups_rows_signs_dates_and_the_total_from_the_synthetic_report()
    {
        var text = QuickBooksDetailReportParser.Decode(F.Bytes(Today));
        Assert.Contains(F.GroupFour, text);   // Windows-1252 con acento
        var r = QuickBooksOpenInvoicesParser.Parse(text);
        Assert.Equal(16, r.Rows.Count);
        Assert.Empty(r.Warnings);
        Assert.Equal(672.50m, r.ReportTotal);
        Assert.Equal(672.50m, r.Rows.Sum(x => x.OpenBalance));
        Assert.Equal(Today.AddDays(-3), r.MaxDate);
        var first = r.Rows[0];
        Assert.Equal(("Invoice", ArCodes.ItemInvoice, Today.AddDays(-60), "2025-9001", "PO-1", F.GroupOne, "Net 30", Today.AddDays(-30), 30, 100.00m),
            (first.QbType, first.ItemType, first.Date, first.Number, first.PoNumber, first.Name, first.Terms, first.DueDate, first.Aging, first.OpenBalance));
        var payment = r.Rows.Single(x => x.QbType == "Payment");
        Assert.Equal((ArCodes.ItemPayment, (DateOnly?)null, (int?)null, -5.00m, (string?)null), (payment.ItemType, payment.DueDate, payment.Aging, payment.OpenBalance, payment.Terms));
        Assert.Equal(ArCodes.ItemCreditMemo, r.Rows.Single(x => x.Number == "2025-9102").ItemType);
        Assert.Equal(ArCodes.ItemOther, r.Rows.Single(x => x.QbType == "General Journal").ItemType);
        Assert.Null(r.Rows.Single(x => x.Number == "2025-9003").Aging);   // no vence aún: Aging vacío
        Assert.Equal(3, r.Rows.Count(x => R.IsCredit(x.OpenBalance)));
        Assert.Equal(F.GroupFour, r.Rows.Single(x => x.Number == "2025-9301").Name);
    }

    [Fact]
    public void The_reader_warns_when_a_client_total_or_the_report_total_does_not_add_up()
    {
        var csv = F.Csv(Today, totalOverride: 700m).Replace("\"Total FARMACIA PRUEBA DOS\",,,,,,,,,,230.00", "\"Total FARMACIA PRUEBA DOS\",,,,,,,,,,231.00");
        var r = QuickBooksOpenInvoicesParser.Parse(csv);
        Assert.Equal(16, r.Rows.Count);
        Assert.Contains(r.Warnings, w => w.Contains("FARMACIA PRUEBA DOS", StringComparison.Ordinal) && w.Contains("231.00", StringComparison.Ordinal));
        Assert.Contains(R.TotalMismatchWarning(700m, 672.50m), r.Warnings);
    }

    [Fact]
    public void The_reader_rejects_a_file_without_the_header_without_rows_or_with_an_impossible_date()
    {
        var noHeader = Assert.Throws<FormatException>(() => QuickBooksOpenInvoicesParser.Parse("Type,Date,Num\r\nInvoice,01/01/2026,1\r\n"));
        Assert.Equal(R.NotOpenInvoicesMessage, noHeader.Message);
        var empty = Assert.Throws<FormatException>(() => QuickBooksOpenInvoicesParser.Parse(F.Header + "\r\n\"TOTAL\",,,,,,,,,,0.00\r\n"));
        Assert.Equal(R.NoRowsMessage, empty.Message);
        var bad = F.Csv(Today).Replace(F.D(Today, 45), "13/45/2026");
        var date = Assert.Throws<FormatException>(() => QuickBooksOpenInvoicesParser.Parse(bad));
        Assert.Equal(R.BadDateMessage(11, "13/45/2026"), date.Message);
        var old = Assert.Throws<FormatException>(() => QuickBooksOpenInvoicesParser.Parse(F.Csv(Today).Replace(F.D(Today, 45), "01/01/1899")));
        Assert.StartsWith("Línea 11: la fecha «01/01/1899»", old.Message);
        var amount = Assert.Throws<FormatException>(() => QuickBooksOpenInvoicesParser.Parse(F.Csv(Today).Replace(",250.00\r\n", ",abc\r\n")));
        Assert.Equal(R.BadAmountMessage(11, "abc"), amount.Message);
    }

    [Fact]
    public void Zero_balances_are_skipped_and_columns_are_found_by_name()
    {
        // columnas en otro orden y una fila con saldo 0
        var csv = "\"Open Balance\",\"Name\",\"Due Date\",\"Num\",\"Date\",\"Type\"\r\n"
                  + "\"CLIENTE X\",,,,,\r\n"
                  + "12.00,\"CLIENTE X\",\"12/01/2026\",\"A-1\",\"11/01/2026\",\"Invoice\"\r\n"
                  + "0.00,\"CLIENTE X\",\"12/01/2026\",\"A-2\",\"11/01/2026\",\"Invoice\"\r\n";
        // el encabezado de grupo es la fila con solo la primera celda; la de datos trae Type
        var r = QuickBooksOpenInvoicesParser.Parse(csv);
        var row = Assert.Single(r.Rows);
        Assert.Equal(("A-1", 12.00m, "CLIENTE X", new DateOnly(2026, 12, 1)), (row.Number, row.OpenBalance, row.Name, row.DueDate!.Value));
    }

    // ---------------------------------------------------------------- clasificación

    [Fact]
    public void Origin_and_due_date_follow_the_decisions()
    {
        Assert.Equal(ArCodes.OriginMatched, R.OriginOf(true, true));
        Assert.Equal(ArCodes.OriginExternal, R.OriginOf(false, true));
        Assert.Equal(ArCodes.OriginUnmatched, R.OriginOf(false, false));
        // para las de Teikem prevalece Teikem; para las externas QuickBooks; sin vencimiento, la fecha + su término
        Assert.Equal(Today.AddDays(5), R.EffectiveDueDate(ArCodes.OriginMatched, Today.AddDays(5), Today.AddDays(10), Today, "Net 30"));
        Assert.Equal(Today.AddDays(10), R.EffectiveDueDate(ArCodes.OriginExternal, Today.AddDays(5), Today.AddDays(10), Today, "Net 30"));
        Assert.Equal(Today.AddDays(30), R.EffectiveDueDate(ArCodes.OriginExternal, null, null, Today, "Net 30"));
        Assert.Equal(Today, R.EffectiveDueDate(ArCodes.OriginUnmatched, null, null, Today, null));
        Assert.Equal(ArCodes.ItemInvoice, R.ItemTypeOf(" invoice "));
        Assert.Equal(ArCodes.ItemCreditMemo, R.ItemTypeOf("Credit Memo"));
        Assert.Equal(ArCodes.ItemOther, R.ItemTypeOf("Statement Charge"));
        Assert.Equal("2025-9001", R.DocKey(" 2025-9001 "));
        // por confirmar: solo si se marcó en QuickBooks un día ANTERIOR al corte
        Assert.True(R.ExpectedInReport(Today.AddDays(-1), Today));
        Assert.False(R.ExpectedInReport(Today, Today));
        Assert.False(R.ExpectedInReport(null, Today));
    }

    // ---------------------------------------------------------------- antigüedad y vencido

    [Fact]
    public void Aging_buckets_have_no_grace()
    {
        var a = R.Aging(new[]
        {
            new ArDebit(10m, Today, Today.AddDays(3), false),    // al día
            new ArDebit(20m, Today, Today, false),               // vence hoy: al día
            new ArDebit(30m, Today, Today.AddDays(-1), false),   // 1
            new ArDebit(40m, Today, Today.AddDays(-30), false),  // 30
            new ArDebit(50m, Today, Today.AddDays(-31), false),  // 31
            new ArDebit(60m, Today, Today.AddDays(-90), false),  // 90
            new ArDebit(70m, Today, Today.AddDays(-91), false),  // 91
            new ArDebit(-5m, Today, Today.AddDays(-91), false),  // un crédito no entra
        }, Today);
        Assert.Equal(new ArAging(30m, 70m, 50m, 60m, 70m), a);
        Assert.Equal(250m, a.Overdue);
        Assert.Equal(280m, a.Total);
    }

    [Fact]
    public void Overdue_uses_the_grace_of_each_kind_of_term_and_credits_from_the_oldest()
    {
        var debits = new[]
        {
            new ArDebit(100m, Today.AddDays(-60), Today.AddDays(-30), false),   // con días: 30 > 5 → cuenta
            new ArDebit(40m, Today.AddDays(-40), Today.AddDays(-10), false),    // 10 > 5 → cuenta
            new ArDebit(33m, Today.AddDays(-50), Today.AddDays(-5), false),     // 5 + 5 = hoy: todavía no
            new ArDebit(60m, Today.AddDays(-3), Today.AddDays(-3), true),       // inmediato: 3 < 30 → no
            new ArDebit(250m, Today.AddDays(-45), Today.AddDays(-45), true),    // inmediato: 45 > 30 → cuenta
        };
        var o = R.Overdue(debits, 5m, Today, 5, 30, 25m);
        Assert.Equal(new ArOverdue(390m, 5m, 385m, 45, true), o);
        // los créditos cubren la más vieja entera: la más vieja que sigue vencida es la siguiente
        var covered = R.Overdue(debits, 260m, Today, 5, 30, 25m);
        Assert.Equal((390m, 130m, 30, true), (covered.Gross, covered.Net, covered.OldestDays, covered.Counts));
        // por debajo del mínimo no cuenta; los créditos nunca dejan el vencido en negativo
        Assert.False(R.Overdue(debits, 380m, Today, 5, 30, 25m).Counts);
        var none = R.Overdue(debits, 1000m, Today, 5, 30, 25m);
        Assert.Equal((0m, (int?)null, false), (none.Net, none.OldestDays, none.Counts));
        // la gracia de términos inmediatos: con 50 días ya no cuenta la de 45
        Assert.Equal(140m, R.Overdue(debits, 0m, Today, 5, 50, 0m).Gross);
        Assert.Equal(0m, R.DaysOverdue(Today.AddDays(3), Today, Today));
        Assert.Equal(7, R.DaysOverdue(null, Today.AddDays(-7), Today));
    }

    // ---------------------------------------------------------------- el bloqueo

    [Theory]
    [InlineData("OFF", "INHERIT", "OFF")]
    [InlineData("WARN", "INHERIT", "WARN")]
    [InlineData("BLOCK", null, "BLOCK")]
    [InlineData("BLOCK", "NEVER", "OFF")]
    [InlineData("BLOCK", "WARN", "WARN")]
    [InlineData("OFF", "BLOCK", "BLOCK")]
    [InlineData("OFF", "WARN", "WARN")]
    [InlineData("raro", "INHERIT", "OFF")]
    public void The_client_rules_over_the_company(string company, string? client, string effective)
        => Assert.Equal(effective, R.EffectiveMode(company, client));

    [Fact]
    public void The_decision_never_blocks_with_stale_data_and_only_with_overdue_that_counts()
    {
        Assert.Equal(ArCodes.DecisionBlock, R.Decide(ArCodes.GuardBlock, true, false, true));
        Assert.Equal(ArCodes.DecisionWarn, R.Decide(ArCodes.GuardBlock, true, true, true));   // desactualizado: solo avisa
        Assert.Equal(ArCodes.DecisionWarn, R.Decide(ArCodes.GuardWarn, true, false, true));
        Assert.Equal(ArCodes.DecisionNone, R.Decide(ArCodes.GuardBlock, true, false, false));
        Assert.Equal(ArCodes.DecisionNone, R.Decide(ArCodes.GuardBlock, false, false, true));   // sin reporte confirmado
        Assert.Equal(ArCodes.DecisionNone, R.Decide(ArCodes.GuardOff, true, false, true));
        Assert.True(R.IsStale(Today.AddDays(-8), Today, 7));
        Assert.False(R.IsStale(Today.AddDays(-7), Today, 7));
        Assert.Equal("El cliente tiene 1234.50 vencido (la factura más vieja lleva 45 días).", R.OverdueMessage(1234.5m, 45));
    }

    [Fact]
    public void Settings_and_modes_are_validated()
    {
        Assert.Equal("BLOCK", R.ParseCompanyMode(" block "));
        Assert.Null(R.ParseCompanyMode("NEVER"));
        Assert.Equal("INHERIT", R.ParseClientMode(""));
        Assert.Equal("NEVER", R.ParseClientMode("never"));
        Assert.Null(R.ParseClientMode("OFF"));
        Assert.True(R.ValidGraceDays(0) && R.ValidGraceDays(365) && !R.ValidGraceDays(-1) && !R.ValidGraceDays(366));
        Assert.True(R.ValidStaleDays(1) && !R.ValidStaleDays(0) && !R.ValidStaleDays(366));
        Assert.True(R.ValidMinAmount(0m) && R.ValidMinAmount(25.5m) && !R.ValidMinAmount(-1m) && !R.ValidMinAmount(1.005m) && !R.ValidMinAmount(1_000_001m));
        Assert.Equal("CLIENT", R.ParseGroup(null));
        Assert.Equal("CHAIN", R.ParseGroup("chain"));
        Assert.Null(R.ParseGroup("CITY"));
    }

    [Fact]
    public void A_large_change_needs_more_than_20_invoices_and_more_than_30_percent()
    {
        Assert.False(R.IsLargeChange(100, 20));    // 20 no es más de 20
        Assert.False(R.IsLargeChange(100, 30));    // 30 % no es más del 30 %
        Assert.True(R.IsLargeChange(100, 31));
        Assert.True(R.IsLargeChange(25, 24));
        Assert.False(R.IsLargeChange(1000, 250));
        Assert.True(R.IsLargeChange(0, 21));
    }

    // ---------------------------------------------------------------- permisos

    [Fact]
    public void The_two_new_permissions_are_in_the_catalog_the_templates_and_the_display_order()
    {
        var import = Assert.Single(PermissionCatalog.All, p => p.Code == "sales.receivables.import");
        Assert.Equal(("BILLING", "Importar el reporte de cobros de QuickBooks y enlazar sus nombres", "Import the QuickBooks collections report and link its names"),
            (import.Category, import.LabelEs, import.LabelEn));
        var overdue = Assert.Single(PermissionCatalog.All, p => p.Code == "orders.overdue_override");
        Assert.Equal(("BILLING", "Autorizar órdenes de venta a clientes con facturas vencidas", "Authorize sales orders for clients with overdue invoices"),
            (overdue.Category, overdue.LabelEs, overdue.LabelEn));
        Assert.Contains(PermissionCatalog.SalesReceivablesImport, PermissionCatalog.RoleTemplates["SalesSupervisor"]);
        Assert.Contains(PermissionCatalog.OrdersOverdueOverride, PermissionCatalog.RoleTemplates["Billing"]);
        Assert.Contains(PermissionCatalog.SalesReceivablesImport, PermissionCatalog.RoleTemplates["TenantAdmin"]);
        Assert.Contains(PermissionCatalog.OrdersOverdueOverride, PermissionCatalog.RoleTemplates["TenantAdmin"]);
        // las plantillas que traen sales.analysis.manage traen importar; las que traen orders.credit_override traen autorizar el vencido
        foreach (var (role, codes) in PermissionCatalog.RoleTemplates)
        {
            if (codes.Contains(PermissionCatalog.SalesAnalysisManage)) Assert.Contains(PermissionCatalog.SalesReceivablesImport, codes);
            if (codes.Contains(PermissionCatalog.OrdersCreditOverride)) Assert.Contains(PermissionCatalog.OrdersOverdueOverride, codes);
        }
        Assert.Contains(PermissionCatalog.SalesReceivablesImport, PermissionDisplayOrder.Codes);
        Assert.Contains(PermissionCatalog.OrdersOverdueOverride, PermissionDisplayOrder.Codes);
        Assert.Equal(new[] { PermissionCatalog.SalesView }, MenuPermissions.EditImplies[PermissionCatalog.SalesReceivablesImport]);
        var fresh = new HashSet<string> { PermissionCatalog.SalesReceivablesImport, PermissionCatalog.OrdersOverdueOverride };
        Assert.Equal(new[] { PermissionCatalog.OrdersOverdueOverride }, PermissionCatalog.CodesToPropagate("Billing", fresh, new HashSet<string>()));
        Assert.Equal(new[] { PermissionCatalog.SalesReceivablesImport }, PermissionCatalog.CodesToPropagate("SalesSupervisor", fresh, new HashSet<string>()));
        Assert.Empty(PermissionCatalog.CodesToPropagate("Sales", fresh, new HashSet<string>()));
    }
}
