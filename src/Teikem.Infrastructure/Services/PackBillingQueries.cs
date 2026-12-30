using Microsoft.EntityFrameworkCore;
using Teikem.Domain.Billing;
using Teikem.Domain.Constants;
using Teikem.Domain.Sales;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Una línea de factura de un renglón de orden de venta con lo que ya se le acreditó al devolver unidades: cantidad, descuento por paquete y neto (de notas en borrador, aprobadas o
/// aplicadas; las anuladas no cuentan). Calculated = el descuento como se calculó al facturar (mayor que Discount si el monto se bajó a mano y no cupo entero).
/// </summary>
internal sealed record PackBilledLine(int InvoiceLineId, int InvoiceId, string InvoiceNumber, bool IsDraft, decimal Quantity, decimal UnitAmount, decimal Discount, decimal Calculated,
    decimal CreditedQty, decimal CreditedDiscount, decimal CreditedNet)
{
    public PackReturnLine ToReturnLine() => new(InvoiceLineId, UnitAmount, Quantity - CreditedQty, Discount - CreditedDiscount,
        BillingRules.LineNet(Quantity, UnitAmount, Discount) - CreditedNet, Quantity > 0m ? (Calculated - Discount) / Quantity : 0m);
}

/// <summary>Lo facturado de un renglón de orden de venta (facturas no anuladas) menos lo acreditado: las unidades que el cliente tiene pagadas y el descuento por paquete que llevan.</summary>
internal sealed record PackBilled(IReadOnlyList<PackBilledLine> Lines)
{
    public static readonly PackBilled None = new(Array.Empty<PackBilledLine>());
    public decimal KeptQty => Lines.Sum(l => l.Quantity - l.CreditedQty);
    /// <summary>El descuento CALCULADO que les toca a esas unidades (PackReturnLine.AgreedLeft).</summary>
    public decimal AgreedLeft => Lines.Sum(l => l.ToReturnLine().AgreedLeft);
    public bool HasDiscount => Lines.Any(l => l.Calculated > 0m);
    /// <summary>La factura en borrador que lleva parte del renglón (con descuento, mientras exista no se puede saber cuánto acreditar), o null.</summary>
    public string? DraftWithDiscount => HasDiscount ? Lines.FirstOrDefault(l => l.IsDraft)?.InvoiceNumber : null;
}

/// <summary>
/// 2026-12-30 (parte 3 de docs/empaques-y-venta-por-paquete-diseno.md, 5.2) — la cuenta acumulada del precio por paquete: la usan la factura parcial (BillingService) y las notas
/// de crédito y devoluciones (CreditNoteService, SalesReturnService). Se guía por el descuento REAL de las líneas (no por el orden en que se facturó), así también cuadra
/// si una factura de en medio se anula. Una línea de nota cuenta como unidades devueltas solo si acredita al mismo monto unitario de la factura; con otro monto es un ajuste de precio.
/// </summary>
internal static class PackBillingQueries
{
    public static async Task<Dictionary<int, PackBilled>> LoadAsync(TeikemDbContext db, IReadOnlyCollection<int> salesOrderLineIds, int voidInvoiceStatusId, CancellationToken ct, int? exceptNoteId = null)
    {
        if (salesOrderLineIds.Count == 0) return new Dictionary<int, PackBilled>();
        var ids = salesOrderLineIds.Distinct().ToList();
        var draftId = await db.StatusCodes.AsNoTracking().Where(s => s.Entity == BillingCodes.InvoiceStatusDomain && s.InternalCode == InvoiceStatuses.Draft).Select(s => s.StatusCodeId).FirstAsync(ct);
        var lines = await (from il in db.Set<InvoiceLine>().AsNoTracking()
                           join i in db.Set<Invoice>().AsNoTracking() on il.InvoiceId equals i.InvoiceId
                           where il.SalesOrderLineId != null && ids.Contains(il.SalesOrderLineId.Value) && i.StatusCodeId != voidInvoiceStatusId
                           orderby il.InvoiceLineId
                           select new { il.InvoiceLineId, il.InvoiceId, i.InvoiceNumber, IsDraft = i.StatusCodeId == draftId, SalesOrderLineId = il.SalesOrderLineId!.Value, il.Quantity, il.UnitAmount,
                               il.DiscountAmount, il.OriginalDiscountAmount }).ToListAsync(ct);
        if (lines.Count == 0) return new Dictionary<int, PackBilled>();
        var lineIds = lines.Select(l => l.InvoiceLineId).ToList();
        var units = lines.ToDictionary(l => l.InvoiceLineId, l => l.UnitAmount);
        var credits = (await (from cl in db.CreditNoteLines.AsNoTracking()
                              join n in db.CreditNotes.AsNoTracking() on cl.CreditNoteId equals n.CreditNoteId
                              join s in db.StatusCodes.AsNoTracking() on n.StatusCodeId equals s.StatusCodeId
                              where cl.InvoiceLineId != null && lineIds.Contains(cl.InvoiceLineId.Value) && s.InternalCode != CreditNoteStatuses.Void && n.CreditNoteId != exceptNoteId
                              select new { InvoiceLineId = cl.InvoiceLineId!.Value, cl.Quantity, cl.UnitAmount, cl.DiscountAmount }).ToListAsync(ct))
            .Where(c => c.UnitAmount == units[c.InvoiceLineId]).ToLookup(c => c.InvoiceLineId);
        return lines.GroupBy(l => l.SalesOrderLineId).ToDictionary(g => g.Key, g => new PackBilled(g.Select(l =>
            new PackBilledLine(l.InvoiceLineId, l.InvoiceId, l.InvoiceNumber, l.IsDraft, l.Quantity, l.UnitAmount, l.DiscountAmount, l.OriginalDiscountAmount ?? l.DiscountAmount,
                credits[l.InvoiceLineId].Sum(c => c.Quantity), credits[l.InvoiceLineId].Sum(c => c.DiscountAmount),
                credits[l.InvoiceLineId].Sum(c => CreditNoteRules.LineSubtotal(c.Quantity, c.UnitAmount, c.DiscountAmount)))).ToList()));
    }
}
