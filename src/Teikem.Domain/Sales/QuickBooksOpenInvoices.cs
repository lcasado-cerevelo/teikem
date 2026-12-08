using System.Globalization;

namespace Teikem.Domain.Sales;

/// <summary>
/// Una fila con saldo del reporte «Facturas abiertas»: línea del archivo, Type de QuickBooks y su tipo (INVOICE, PAYMENT, CREDIT_MEMO, OTHER), fecha, número, P. O.,
/// nombre del cliente (el de la columna Name o, vacío, el del grupo), términos, vencimiento, días de vencida según QuickBooks (Aging) y saldo abierto (negativo = crédito).
/// </summary>
public sealed record QbOpenItemRow(int Line, string QbType, string ItemType, DateOnly Date, string? Number, string? PoNumber, string Name, string? Terms,
    DateOnly? DueDate, int? Aging, decimal OpenBalance);

/// <summary>El reporte leído: filas, avisos, la línea TOTAL (null si no la trae) y la fecha más reciente del archivo (fecha de corte por omisión).</summary>
public sealed record QbOpenInvoicesReport(IReadOnlyList<QbOpenItemRow> Rows, IReadOnlyList<string> Warnings, decimal? ReportTotal, DateOnly? MaxDate);

/// <summary>
/// Lote 257 — lector del reporte «Facturas abiertas» (Open Invoices) de QuickBooks Desktop exportado a CSV. Formato: primera columna vacía en las filas de datos;
/// encabezado <c>,"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"</c>; un renglón con el nombre del cliente solo abre su grupo
/// (encabezado), sus transacciones, «Total &lt;cliente&gt;» lo cierra y «TOTAL» termina el reporte. Fechas MM/DD/AAAA; Aging vacío si no vence aún; Open Balance negativo
/// en pagos sin aplicar, notas de crédito y asientos. Las columnas se buscan por nombre (el orden puede cambiar).
/// <para>Se rechaza el archivo (FormatException con el mensaje exacto de <see cref="ReceivableRules"/>) si no trae el encabezado, si no trae ninguna fila con saldo, si
/// trae más de <see cref="ReceivableRules.MaxRows"/> filas o si una fecha o un saldo es imposible. Las filas con saldo 0 se omiten. El archivo se decodifica con
/// <see cref="QuickBooksDetailReportParser.Decode"/> (Windows-1252 o UTF-8).</para>
/// </summary>
public static class QuickBooksOpenInvoicesParser
{
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;
    private static readonly string[] DateFormats = { "MM/dd/yyyy", "M/d/yyyy" };

    public static QbOpenInvoicesReport Parse(string text)
    {
        var records = QuickBooksDetailReportParser.ParseRecords(text ?? string.Empty).ToList();
        var headerIdx = -1;
        Dictionary<string, int>? col = null;
        for (var i = 0; i < records.Count && headerIdx < 0; i++)
        {
            var map = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            for (var c = 0; c < records[i].Cells.Count; c++)
            {
                var h = records[i].Cells[c].Trim();
                if (h.Length > 0) map.TryAdd(h, c);
            }
            if (map.ContainsKey("Type") && map.ContainsKey("Date") && map.ContainsKey("Num") && map.ContainsKey("Name") && map.ContainsKey("Due Date")
                && map.ContainsKey("Open Balance"))
            {
                headerIdx = i;
                col = map;
            }
        }
        if (col is null) throw new FormatException(ReceivableRules.NotOpenInvoicesMessage);

        int Col(string name) => col.TryGetValue(name, out var i) ? i : -1;
        var (iType, iDate, iNum, iPo, iName, iTerms, iDue, iAging, iBal) =
            (Col("Type"), Col("Date"), Col("Num"), Col("P. O. #"), Col("Name"), Col("Terms"), Col("Due Date"), Col("Aging"), Col("Open Balance"));
        var dataCols = new[] { iType, iDate, iNum, iPo, iName, iTerms, iDue, iAging }.Where(i => i > 0).ToArray();
        string Cell(IReadOnlyList<string> cells, int i) => i >= 0 && i < cells.Count ? cells[i].Trim() : string.Empty;

        var rows = new List<QbOpenItemRow>();
        var warnings = new List<string>();
        var stack = new List<string>();
        var sums = new Dictionary<string, decimal>(StringComparer.Ordinal);
        decimal? reportTotal = null;
        DateOnly? maxDate = null;

        DateOnly? ParseDate(string raw, int line, bool required)
        {
            if (raw.Length == 0)
            {
                if (required) throw new FormatException(ReceivableRules.BadDateMessage(line, raw));
                return null;
            }
            if (!DateOnly.TryParseExact(raw, DateFormats, Inv, DateTimeStyles.None, out var d) || d < ReceivableRules.MinDate || d > ReceivableRules.MaxDate)
                throw new FormatException(ReceivableRules.BadDateMessage(line, raw));
            return d;
        }

        for (var r = headerIdx + 1; r < records.Count; r++)
        {
            var (cells, line) = records[r];
            if (cells.All(string.IsNullOrWhiteSpace)) continue;
            var first = Cell(cells, 0);
            if (first.Length > 0)
            {
                if (string.Equals(first, "TOTAL", StringComparison.Ordinal))
                {
                    reportTotal = QuickBooksDetailReportParser.ParseNumber(Cell(cells, iBal));
                    break;
                }
                if (first.StartsWith("Total ", StringComparison.Ordinal))
                {
                    var name = first[6..].Trim();
                    var idx = stack.LastIndexOf(name);
                    if (idx >= 0)
                    {
                        if (sums.TryGetValue(name, out var sum) && QuickBooksDetailReportParser.ParseNumber(Cell(cells, iBal)) is decimal total && Math.Abs(total - sum) > 0.005m)
                            warnings.Add(ReceivableRules.GroupTotalWarning(line, name, total, sum));
                        stack.RemoveRange(idx, stack.Count - idx);
                    }
                    continue;
                }
                if (dataCols.All(i => Cell(cells, i).Length == 0)) { stack.Add(first); continue; }
            }
            var qbType = Cell(cells, iType);
            if (qbType.Length == 0) continue;
            var rawBalance = Cell(cells, iBal);
            var balance = QuickBooksDetailReportParser.ParseNumber(rawBalance);
            if (balance is null)
            {
                if (rawBalance.Length == 0) continue;   // sin saldo: no es una fila abierta
                throw new FormatException(ReceivableRules.BadAmountMessage(line, rawBalance));
            }
            var date = ParseDate(Cell(cells, iDate), line, required: true)!.Value;
            var due = ParseDate(Cell(cells, iDue), line, required: false);
            var name0 = Cell(cells, iName);
            var groupName = stack.Count > 0 ? stack[^1] : null;
            var clientName = name0.Length > 0 ? name0 : groupName;
            if (clientName is null) { warnings.Add(ReceivableRules.RowOutsideClientWarning(line)); continue; }
            if (maxDate is null || date > maxDate) maxDate = date;
            if (balance.Value == 0m) continue;
            if (rows.Count >= ReceivableRules.MaxRows) throw new FormatException(ReceivableRules.TooManyRowsMessage);
            int? aging = int.TryParse(Cell(cells, iAging), NumberStyles.Integer, Inv, out var ag) ? ag : null;
            rows.Add(new QbOpenItemRow(line, qbType, ReceivableRules.ItemTypeOf(qbType), date, NullIfEmpty(Cell(cells, iNum)), NullIfEmpty(Cell(cells, iPo)), clientName,
                NullIfEmpty(Cell(cells, iTerms)), due, aging, Math.Round(balance.Value, 2)));
            foreach (var g in stack) sums[g] = sums.GetValueOrDefault(g) + balance.Value;
        }
        if (rows.Count == 0) throw new FormatException(ReceivableRules.NoRowsMessage);
        var rowsSum = rows.Sum(x => x.OpenBalance);
        if (reportTotal is decimal t && Math.Abs(t - rowsSum) > 0.005m) warnings.Add(ReceivableRules.TotalMismatchWarning(t, rowsSum));
        return new QbOpenInvoicesReport(rows, warnings, reportTotal, maxDate);
    }

    private static string? NullIfEmpty(string s) => s.Length == 0 ? null : s;
}
