using System.Globalization;
using System.Text;

namespace Teikem.Tests.Fixtures;

/// <summary>
/// Lote 257 — reporte «Facturas abiertas» (Open Invoices) de QuickBooks SINTÉTICO, con el mismo formato que el real (primera columna vacía, encabezado
/// ,"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance", grupos por cliente, filas «Total …» y «TOTAL»), nombres INVENTADOS y
/// números 2025-9001…; los datos reales de clientes NO se copian al repositorio. Las fechas van relativas a <c>today</c> (el vencido depende del día).
/// <para>Casos: FARMACIA PRUEBA UNO (facturas de Teikem: 9001 completa, 9002 abono parcial, 9003 vencimiento distinto, 9004 pagada en Teikem, 9005 anulada en Teikem, y un
/// pago sin aplicar CASH), FARMACIA PRUEBA DOS (externa CHEQUE de 45 días y nota de crédito), FARMACIA PRUEBA TRES (sin cliente en Teikem: Net 45 y un asiento),
/// ESTÉTICA PRUEBA CUATRO (acento, ACH de 3 días, términos vacíos, Net 45 vencida 5 días) y FARMACIA PRUEBA CINCO (sin cliente: Net 15, Net 20, Consignment).</para>
/// </summary>
public static class QuickBooksOpenInvoicesFixture
{
    public const string GroupOne = "FARMACIA PRUEBA UNO";
    public const string GroupTwo = "FARMACIA PRUEBA DOS";
    public const string GroupThree = "FARMACIA PRUEBA TRES";
    public const string GroupFour = "ESTÉTICA PRUEBA CUATRO";
    public const string GroupFive = "FARMACIA PRUEBA CINCO";

    public const string Header = ",\"Type\",\"Date\",\"Num\",\"P. O. #\",\"Name\",\"Terms\",\"Due Date\",\"Class\",\"Aging\",\"Open Balance\"";

    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    /// <summary>Una fila de transacción: tipo, días antes de hoy de la fecha, número, P. O., términos, días antes de hoy del vencimiento (null = vacío) y saldo.</summary>
    public sealed record Row(string Type, int DateAgo, string? Num, string? Po, string? Terms, int? DueAgo, decimal Balance);

    public static string D(DateOnly today, int ago) => today.AddDays(-ago).ToString("MM/dd/yyyy", Inv);

    /// <summary>Los grupos del reporte de siempre.</summary>
    public static IReadOnlyList<(string Name, IReadOnlyList<Row> Rows)> Groups() => new List<(string, IReadOnlyList<Row>)>
    {
        (GroupOne, new[]
        {
            new Row("Invoice", 60, "2025-9001", "PO-1", "Net 30", 30, 100.00m),
            new Row("Invoice", 40, "2025-9002", null, "Net 30", 10, 40.00m),
            new Row("Invoice", 20, "2025-9003", null, "Net 30", -10, 55.00m),
            new Row("Invoice", 25, "2025-9004", null, "Net 30", -5, 30.00m),
            new Row("Invoice", 15, "2025-9005", null, "Net 30", -15, 7.00m),
            new Row("Payment", 5, "CASH", null, null, null, -5.00m),
        }),
        (GroupTwo, new[]
        {
            new Row("Invoice", 45, "2025-9101", null, "CHEQUE", 45, 250.00m),
            new Row("Credit Memo", 10, "2025-9102", null, null, 10, -20.00m),
        }),
        (GroupThree, new[]
        {
            new Row("Invoice", 100, "2025-9201", null, "Net 45", 55, 75.50m),
            new Row("General Journal", 30, "GL", null, null, null, -10.00m),
        }),
        (GroupFour, new[]
        {
            new Row("Invoice", 3, "2025-9301", null, "ACH", 3, 60.00m),
            new Row("Invoice", 10, "2025-9302", null, null, 10, 12.00m),
            new Row("Invoice", 50, "2025-9303", null, "Net 45", 5, 33.00m),
        }),
        (GroupFive, new[]
        {
            new Row("Invoice", 30, "2025-9401", null, "Net 15", 15, 10.00m),
            new Row("Invoice", 10, "2025-9402", null, "Net 20", -10, 20.00m),
            new Row("Invoice", 100, "2025-9403", null, "Consignment", 10, 15.00m),
        }),
    };

    /// <summary>El CSV (texto) con los grupos dados (por omisión los de siempre), sus «Total …» y el TOTAL final.</summary>
    public static string Csv(DateOnly today, IReadOnlyList<(string Name, IReadOnlyList<Row> Rows)>? groups = null, decimal? totalOverride = null)
    {
        groups ??= Groups();
        var sb = new StringBuilder();
        sb.Append(Header).Append("\r\n");
        decimal total = 0m;
        foreach (var (name, rows) in groups)
        {
            sb.Append('"').Append(name).Append("\",,,,,,,,,,\r\n");
            foreach (var r in rows)
            {
                var aging = r.DueAgo is int due && due > 0 ? $"\"{due}\"" : string.Empty;
                sb.Append(",\"").Append(r.Type).Append("\",\"").Append(D(today, r.DateAgo)).Append("\",")
                    .Append(Q(r.Num)).Append(',').Append(Q(r.Po)).Append(",\"").Append(name).Append("\",").Append(Q(r.Terms)).Append(',')
                    .Append(r.DueAgo is int d ? $"\"{D(today, d)}\"" : string.Empty).Append(",,").Append(aging).Append(',')
                    .Append(r.Balance.ToString("0.00", Inv)).Append("\r\n");
            }
            var sum = rows.Sum(r => r.Balance);
            total += sum;
            sb.Append("\"Total ").Append(name).Append("\",,,,,,,,,,").Append(sum.ToString("0.00", Inv)).Append("\r\n");
        }
        sb.Append("\"TOTAL\",,,,,,,,,,").Append((totalOverride ?? total).ToString("0.00", Inv)).Append("\r\n");
        return sb.ToString();
    }

    /// <summary>El archivo como lo exporta QuickBooks Desktop: Windows-1252.</summary>
    public static byte[] Bytes(DateOnly today, IReadOnlyList<(string Name, IReadOnlyList<Row> Rows)>? groups = null, decimal? totalOverride = null)
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        return Encoding.GetEncoding(1252).GetBytes(Csv(today, groups, totalOverride));
    }

    private static string Q(string? s) => s is null ? string.Empty : $"\"{s}\"";
}
