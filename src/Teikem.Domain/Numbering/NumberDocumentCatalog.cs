using Teikem.Domain.Accounting;
using Teikem.Domain.Billing;
using Teikem.Domain.Cod;
using Teikem.Domain.Constants;
using Teikem.Domain.ExitNotices;
using Teikem.Domain.Fleet;
using Teikem.Domain.Orders;
using Teikem.Domain.Sales;
using Teikem.Domain.Wms;

namespace Teikem.Domain.Numbering;

/// <summary>
/// Lote 250 — un documento de la compañía que lleva número: su clave (= NumberSequence.Kind y TenantNumbering.Kind), nombre es/en, grupo
/// (como se agrupa en la pestaña «Numeración»), módulo (null = siempre visible; si el módulo está apagado no se muestra), patrón y reinicio
/// de fábrica (los de hoy, exactamente), si admite {client} y {consignee} (plan §2.2b) y el máximo de su columna.
/// </summary>
public sealed record NumberDocument(
    string Kind,
    string NameEs,
    string NameEn,
    string Group,
    string? ModuleKey,
    string DefaultPattern,
    string DefaultReset,
    bool AcceptsClient,
    bool AcceptsConsignee,
    int MaxLength = NumberTemplate.MaxResolvedLength)
{
    public string Name(string? lang) => !string.IsNullOrWhiteSpace(lang) && lang.Trim().StartsWith("en", StringComparison.OrdinalIgnoreCase) ? NameEn : NameEs;
}

/// <summary>
/// Lote 250 — catálogo ÚNICO de los documentos de la compañía con número configurable y de sus patrones de fábrica. Las constantes
/// <c>*.NumberPattern</c> de cada módulo quedan solo como el valor de fábrica que este catálogo referencia; ningún servicio las usa directo
/// (lo vigila <c>NumberingArchitectureTests</c>). Fuera del catálogo, a propósito: los números POR CLIENTE de la orden de envío
/// (ORDER/INVOICE/PACKAGE, se configuran en la ficha del cliente; lote C) y el conduce (WAYBILL: desde el Lote 110 se arma con los códigos
/// del cliente y del consignatario y un secuencial del día, sin contador; lote C).
/// </summary>
public static class NumberDocumentCatalog
{
    /// <summary>Lote 250: reclamación (antes 'RCL-' + id, sin contador): ahora su propio contador por compañía.</summary>
    public const string ClaimKind = "CLAIM";
    /// <summary>Patrón de fábrica de la reclamación: el mismo aspecto que tenía (RCL- y cinco dígitos).</summary>
    public const string ClaimDefaultPattern = "RCL-#####";
    /// <summary>Patrón de fábrica de la orden de trabajo (antes vivía como constante del servicio).</summary>
    public const string WorkOrderDefaultPattern = "OT-#####";
    /// <summary>Patrón de fábrica de la ruta: año + consecutivo de cuatro dígitos que NO se reinicia (el año sale de la fecha del plan de la ruta).</summary>
    public const string TripDefaultPattern = "{yyyy}-####";

    public static class Groups
    {
        public const string Purchasing = "PURCHASING";
        public const string Warehouse = "WAREHOUSE";
        public const string Rentals = "RENTALS";
        public const string Sales = "SALES";
        public const string Billing = "BILLING";
        public const string Transport = "TRANSPORT";
        public const string Accounting = "ACCOUNTING";
        public const string Claims = "CLAIMS";
    }

    private const string Never = NumberResetPeriods.Never;

    public static readonly IReadOnlyList<NumberDocument> All =
    [
        // Compras
        new(NumberKinds.Purchase, "Orden de compra", "Purchase order", Groups.Purchasing, ModuleKeys.Purchasing, PurchaseOrderRules.NumberPattern, Never, false, false),
        new(AsnCodes.NumberKind, "Aviso de llegada", "Arrival notice", Groups.Purchasing, ModuleKeys.WmsLotSerial, AsnCodes.NumberPattern, Never, true, false),
        // Almacén
        new(NumberKinds.Receipt, "Recibo", "Receipt", Groups.Warehouse, ModuleKeys.WmsLotSerial, WmsNumbering.ReceiptPattern, Never, false, false),
        new(ReceiptGroupCodes.NumberKind, "Carga recibida", "Received load", Groups.Warehouse, ModuleKeys.WmsLotSerial, ReceiptGroupCodes.NumberPattern, Never, true, false),
        new(ExitNoticeCodes.NumberKind, "Aviso de salida", "Exit notice", Groups.Warehouse, ModuleKeys.WmsLotSerial, ExitNoticeCodes.NumberPattern, Never, true, false),
        new(NumberKinds.PackBatch, "Recolección y empaque", "Pick and pack", Groups.Warehouse, null, NumberingRules.PackBatchPattern, Never, true, false),
        new(NumberKinds.ManualIssue, "Despacho manual", "Manual issue", Groups.Warehouse, ModuleKeys.WmsLotSerial, WmsNumbering.ManualIssuePattern, Never, false, false),
        new(NumberKinds.CycleCount, "Conteo cíclico", "Cycle count", Groups.Warehouse, ModuleKeys.WmsLotSerial, WmsNumbering.CycleCountPattern, Never, false, false),
        new(NumberKinds.CrossDock, "Cruce de muelle", "Cross-dock", Groups.Warehouse, ModuleKeys.CrossDock, WmsNumbering.CrossDockPattern, Never, false, false),
        new(NumberKinds.MultiAdjust, "Ajuste múltiple", "Multi-adjustment", Groups.Warehouse, ModuleKeys.WmsLotSerial, WmsNumbering.MultiAdjustPattern, Never, false, false),
        new(AssembledKitCodes.AssemblyNumberKind, "Armado de kits", "Kit assembly", Groups.Warehouse, ModuleKeys.WmsLotSerial, AssembledKitCodes.AssemblyPattern, Never, false, false),
        new(AssembledKitCodes.DisassemblyNumberKind, "Desarmado de kits", "Kit disassembly", Groups.Warehouse, ModuleKeys.WmsLotSerial, AssembledKitCodes.DisassemblyPattern, Never, false, false),
        new(NumberKinds.WorkOrder, "Orden de trabajo (mantenimiento)", "Work order (maintenance)", Groups.Warehouse, ModuleKeys.Catalog, WorkOrderDefaultPattern, Never, false, false),
        // Rentas
        new(NumberKinds.Rental, "Renta", "Rental", Groups.Rentals, ModuleKeys.RentalEquipment, WmsNumbering.RentalPattern, Never, true, false),
        new(NumberKinds.RentalReturn, "Devolución de renta", "Rental return", Groups.Rentals, ModuleKeys.RentalEquipment, WmsNumbering.RentalReturnPattern, Never, true, false),
        // Ventas
        new(SalesCodes.NumberKind, "Orden de venta", "Sales order", Groups.Sales, ModuleKeys.SalesOrders, SalesCodes.NumberPattern, Never, true, true),
        new(ReturnCodes.NumberKind, "Devolución de venta", "Sales return", Groups.Sales, ModuleKeys.SalesOrders, ReturnCodes.NumberPattern, Never, true, false),
        // Facturación
        new(BillingCodes.NumberKind, "Factura", "Invoice", Groups.Billing, ModuleKeys.Billing, BillingCodes.NumberPattern, Never, true, false),
        new(CreditCodes.NumberKind, "Nota de crédito", "Credit note", Groups.Billing, ModuleKeys.Billing, CreditCodes.NumberPattern, Never, true, false),
        // Transporte
        new(NumberKinds.Trip, "Ruta", "Route", Groups.Transport, ModuleKeys.LtlGround, TripDefaultPattern, Never, false, false),
        new(SettlementCodes.NumberKind, "Liquidación de chofer", "Driver settlement", Groups.Transport, ModuleKeys.LtlGround, SettlementCodes.NumberPattern, Never, false, false),
        new(RemittanceCodes.NumberKind, "Remesa de COD", "COD remittance", Groups.Transport, ModuleKeys.Cod, RemittanceCodes.NumberPattern, Never, true, false),
        // Contabilidad
        new(AccountingCodes.NumberKindPurchases, "Corrida contable de compras", "Purchases accounting run", Groups.Accounting, ModuleKeys.Purchasing, AccountingCodes.NumberPatternPurchases, Never, false, false),
        new(AccountingCodes.NumberKindDispatches, "Corrida contable de despachos", "Dispatches accounting run", Groups.Accounting, ModuleKeys.WmsLotSerial, AccountingCodes.NumberPatternDispatches, Never, false, false),
        // Reclamaciones
        new(ClaimKind, "Reclamación", "Claim", Groups.Claims, ModuleKeys.LtlGround, ClaimDefaultPattern, Never, true, true),
    ];

    private static readonly Dictionary<string, NumberDocument> ByKind = All.ToDictionary(d => d.Kind, StringComparer.Ordinal);

    public static bool Contains(string? kind) => kind is not null && ByKind.ContainsKey(kind);

    public static NumberDocument? Find(string? kind) => kind is not null && ByKind.TryGetValue(kind, out var d) ? d : null;

    /// <summary>El documento de esa clave; desconocida → ArgumentOutOfRangeException (error de programación).</summary>
    public static NumberDocument Get(string kind)
        => Find(kind) ?? throw new ArgumentOutOfRangeException(nameof(kind), kind, $"El tipo de número «{kind}» no está en el catálogo de documentos de la compañía.");

    /// <summary>Mensaje (404 en el API) de una clave que no está en el catálogo.</summary>
    public static string UnknownKindMessage(string? kind) => $"No hay un documento con número «{kind}».";
}
