using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Teikem.Domain.Accounting;
using Teikem.Domain.Billing;
using Teikem.Domain.Clients;
using Teikem.Domain.Cod;
using Teikem.Domain.Constants;
using Teikem.Domain.ExitNotices;
using Teikem.Domain.Fleet;
using Teikem.Domain.Numbering;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;
using Teikem.Infrastructure.Persistence;

namespace Teikem.Infrastructure.Orders;

/// <summary>
/// Lote 254 — ¿ya existe un documento con ese número? Lo usa <see cref="NumberSequenceService.NextNumberAsync"/> para SALTARSE un número que ya está
/// en uso (tecleado a mano, importado, contador movido hacia atrás) y tomar el siguiente, en vez de chocar con el índice único y fallar el alta.
/// El índice único sigue siendo la red de seguridad final (dos altas simultáneas).
/// </summary>
public interface INumberExistence
{
    /// <summary>true si en la compañía <paramref name="tenantId"/> ya hay un documento activo de ese tipo con ese número (la orden de envío se mira solo dentro del cliente).</summary>
    Task<bool> ExistsAsync(int tenantId, string kind, string number, int? clientId, CancellationToken ct);
}

/// <summary>
/// Tabla y columna del número de cada documento que tiene índice único. El SQL se arma con el modelo de EF (nombres de tabla y columna reales);
/// los tipos que no figuran aquí (sin índice único: despacho manual, ruta) no se revisan. <c>ActiveOnly</c> = el único cubre solo lo activo
/// (soft delete); <c>PerClient</c> = el único incluye el cliente.
/// </summary>
public sealed class NumberExistence(TeikemDbContext db) : INumberExistence
{
    private sealed record Source(Type Entity, string Property, bool ActiveOnly = false, bool PerClient = false);

    private static readonly Dictionary<string, Source> Sources = new(StringComparer.Ordinal)
    {
        [NumberKinds.Order] = new(typeof(TransportOrder), nameof(TransportOrder.OrderNumber), ActiveOnly: true, PerClient: true),
        [NumberKinds.PackBatch] = new(typeof(TransportOrder), nameof(TransportOrder.PackBatchNumber), ActiveOnly: true),
        [NumberKinds.Package] = new(typeof(OrderPiece), nameof(OrderPiece.PackageNumber), ActiveOnly: true),
        [NumberDocumentCatalog.ClaimKind] = new(typeof(Claim), nameof(Claim.Number)),
        [NumberKinds.Purchase] = new(typeof(PurchaseOrder), nameof(PurchaseOrder.Number)),
        [AsnCodes.NumberKind] = new(typeof(Asn), nameof(Asn.Number)),
        [NumberKinds.Receipt] = new(typeof(ReceiptHeader), nameof(ReceiptHeader.Number)),
        [ReceiptGroupCodes.NumberKind] = new(typeof(ReceiptGroup), nameof(ReceiptGroup.Number)),
        [ExitNoticeCodes.NumberKind] = new(typeof(ExitNotice), nameof(ExitNotice.Number)),
        [NumberKinds.CycleCount] = new(typeof(CycleCount), nameof(CycleCount.Number)),
        [NumberKinds.CrossDock] = new(typeof(CrossDockPlan), nameof(CrossDockPlan.Number)),
        [NumberKinds.MultiAdjust] = new(typeof(MultiAdjustment), nameof(MultiAdjustment.Number)),
        [AssembledKitCodes.AssemblyNumberKind] = new(typeof(KitAssembly), nameof(KitAssembly.Number)),
        [AssembledKitCodes.DisassemblyNumberKind] = new(typeof(KitDisassembly), nameof(KitDisassembly.Number)),
        [NumberKinds.WorkOrder] = new(typeof(MaintenanceWorkOrder), nameof(MaintenanceWorkOrder.Number)),
        [NumberKinds.Rental] = new(typeof(Rental), nameof(Rental.Number)),
        [NumberKinds.RentalReturn] = new(typeof(RentalReturn), nameof(RentalReturn.Number)),
        [SalesCodes.NumberKind] = new(typeof(SalesOrder), nameof(SalesOrder.Number)),
        [ReturnCodes.NumberKind] = new(typeof(SalesReturn), nameof(SalesReturn.Number)),
        [SalesDispatchDocumentCodes.NumberKind] = new(typeof(SalesDispatchDocument), nameof(SalesDispatchDocument.Number)),   // Lote 264
        [BillingCodes.NumberKind] = new(typeof(Invoice), nameof(Invoice.InvoiceNumber)),
        [CreditCodes.NumberKind] = new(typeof(CreditNote), nameof(CreditNote.CreditNumber)),
        [RemittanceCodes.NumberKind] = new(typeof(CodRemittanceBatch), nameof(CodRemittanceBatch.Number)),
        [SettlementCodes.NumberKind] = new(typeof(DriverSettlementRun), nameof(DriverSettlementRun.Number)),
        [AccountingCodes.NumberKindPurchases] = new(typeof(AccountingRun), nameof(AccountingRun.Number)),
        [AccountingCodes.NumberKindDispatches] = new(typeof(AccountingRun), nameof(AccountingRun.Number)),
    };

    /// <summary>Los tipos que se revisan (lo usa la prueba que comprueba que cada uno se pueda consultar).</summary>
    public static IReadOnlyCollection<string> CheckedKinds => Sources.Keys;

    public async Task<bool> ExistsAsync(int tenantId, string kind, string number, int? clientId, CancellationToken ct)
    {
        if (!Sources.TryGetValue(kind, out var src)) return false;
        var entity = db.Model.FindEntityType(src.Entity);
        var table = entity?.GetTableName();
        if (entity is null || table is null) return false;
        var schema = entity.GetSchema() ?? "dbo";
        var store = StoreObjectIdentifier.Table(table, schema);
        var numberCol = entity.FindProperty(src.Property)?.GetColumnName(store);
        var tenantCol = entity.FindProperty("TenantId")?.GetColumnName(store);
        if (numberCol is null || tenantCol is null) return false;

        var sql = $"SELECT TOP (1) 1 AS [Value] FROM [{schema}].[{table}] WHERE [{tenantCol}] = @t AND [{numberCol}] = @n";
        var args = new List<object> { new SqlParameter("@t", tenantId), new SqlParameter("@n", number) };
        if (src.ActiveOnly && entity.FindProperty("IsActive")?.GetColumnName(store) is string activeCol) sql += $" AND [{activeCol}] = 1";
        if (src.PerClient && clientId.HasValue && entity.FindProperty("ClientId")?.GetColumnName(store) is string clientCol)
        {
            sql += $" AND [{clientCol}] = @c";
            args.Add(new SqlParameter("@c", clientId.Value));
        }
        var rows = await db.Database.SqlQueryRaw<int>(sql, args.ToArray()).ToListAsync(ct);
        return rows.Count > 0;
    }
}
