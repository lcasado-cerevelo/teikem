using System.Reflection;
using Microsoft.AspNetCore.Mvc.Routing;
using Teikem.Api.Auth;
using Teikem.Api.Controllers;
using Teikem.Domain.Constants;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 6 / P10: el módulo y el permiso de cada acción de los 13 controladores de Inventario y almacén quedan fijados por
/// reflexión (patrón de TripControllerSecurityTests). Quitar un [RequireModule] o un [RequirePermission], cambiar el permiso
/// de una acción o agregar una acción sin mapearla rompe CI aunque el smoke no pase por ella. Ninguna acción recibe un
/// 'tenantId' (sale del principal).
/// Nota: start/complete de la cola piden inventory.view en el controlador; el permiso del handler (D41) lo exige
/// WarehouseTaskService (lo fija WarehouseTaskServiceTests). Igual con orders.create/orders.cancel al empacar/eliminar una
/// recolección, purchasing.manage en REORDER y purchasing.receive al recibir contra una OC (WmsServicePermissionTests).
/// </summary>
public class WmsControllerSecurityTests
{
    private static readonly Dictionary<Type, string> ModuleOf = new()
    {
        [typeof(WarehousesController)] = ModuleKeys.WmsLotSerial,
        [typeof(ProductCategoriesController)] = ModuleKeys.WmsLotSerial,
        [typeof(ProductsController)] = ModuleKeys.WmsLotSerial,
        [typeof(AssembledKitsController)] = ModuleKeys.WmsLotSerial,   // Lote 232: kit armado
        [typeof(InventoryController)] = ModuleKeys.WmsLotSerial,
        [typeof(InventoryDiscrepanciesController)] = ModuleKeys.WmsLotSerial,   // Lote 14
        [typeof(ReceiptsController)] = ModuleKeys.WmsLotSerial,
        [typeof(AsnsController)] = ModuleKeys.WmsLotSerial,
        [typeof(WarehouseTasksController)] = ModuleKeys.WmsLotSerial,
        [typeof(CycleCountsController)] = ModuleKeys.WmsLotSerial,
        [typeof(PickBatchesController)] = ModuleKeys.WmsLotSerial,
        [typeof(ManualIssuesController)] = ModuleKeys.WmsLotSerial,   // 2026-10-11: despacho manual
        [typeof(SuppliersController)] = ModuleKeys.Purchasing,
        [typeof(PurchaseOrdersController)] = ModuleKeys.Purchasing,
        [typeof(DockAppointmentsController)] = ModuleKeys.CrossDock,
        [typeof(CrossDockPlansController)] = ModuleKeys.CrossDock,
        [typeof(RentalsController)] = ModuleKeys.RentalEquipment,   // Lote 27 (Rentas R1)
        [typeof(RentalReturnsController)] = ModuleKeys.RentalEquipment,     // Lote 28 (Rentas R2)
        [typeof(RentalProcessesController)] = ModuleKeys.RentalEquipment,   // Lote 28 (Rentas R2)
    };

    /// <summary>(controlador, acción) → permiso esperado. Exactamente uno por acción.</summary>
    private static readonly Dictionary<(Type Controller, string Action), string> Expected = new()
    {
        [(typeof(WarehousesController), nameof(WarehousesController.List))] = PermissionCatalog.InventoryView,
        [(typeof(WarehousesController), nameof(WarehousesController.Create))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehousesManage,
        [(typeof(WarehousesController), nameof(WarehousesController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(WarehousesController), nameof(WarehousesController.Update))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehousesManage,
        [(typeof(WarehousesController), nameof(WarehousesController.Deactivate))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehousesManage,
        [(typeof(WarehousesController), nameof(WarehousesController.Zones))] = PermissionCatalog.InventoryView,
        [(typeof(WarehousesController), nameof(WarehousesController.CreateZone))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.UpdateZone))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.DeactivateZone))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.ReactivateZone))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.Bins))] = PermissionCatalog.InventoryView,
        [(typeof(WarehousesController), nameof(WarehousesController.SearchBins))] = PermissionCatalog.InventoryView,   // Lote 14
        [(typeof(WarehousesController), nameof(WarehousesController.CreateBin))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.UpdateBin))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.SetBinsCapacity))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,   // Lote 11: cupo en bloque
        [(typeof(WarehousesController), nameof(WarehousesController.DeactivateBin))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.DeleteBin))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,   // 2026-10-12: eliminar posiciones
        [(typeof(WarehousesController), nameof(WarehousesController.DeleteBins))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.ConfirmProvisionalBin))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,   // Lote 21
        [(typeof(WarehousesController), nameof(WarehousesController.ReactivateBin))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage,
        [(typeof(WarehousesController), nameof(WarehousesController.BinProducts))] = PermissionCatalog.InventoryView,   // informe "Productos por posición"
        [(typeof(WarehousesController), nameof(WarehousesController.Docks))] = PermissionCatalog.InventoryView,
        [(typeof(WarehousesController), nameof(WarehousesController.CreateDock))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehousesManage,
        [(typeof(WarehousesController), nameof(WarehousesController.UpdateDock))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehousesManage,
        [(typeof(WarehousesController), nameof(WarehousesController.SetDockStatus))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehousesManage,
        [(typeof(WarehousesController), nameof(WarehousesController.DeactivateDock))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehousesManage,
        [(typeof(WarehousesController), nameof(WarehousesController.ReactivateDock))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehousesManage,

        [(typeof(ProductCategoriesController), nameof(ProductCategoriesController.List))] = PermissionCatalog.InventoryView,
        [(typeof(ProductCategoriesController), nameof(ProductCategoriesController.Create))] = PermissionCatalog.InventoryManage,
        [(typeof(ProductCategoriesController), nameof(ProductCategoriesController.Update))] = PermissionCatalog.InventoryManage,
        [(typeof(ProductCategoriesController), nameof(ProductCategoriesController.Deactivate))] = PermissionCatalog.InventoryManage,
        [(typeof(ProductCategoriesController), nameof(ProductCategoriesController.Reactivate))] = PermissionCatalog.InventoryManage,

        [(typeof(ProductsController), nameof(ProductsController.List))] = PermissionCatalog.InventoryView,
        [(typeof(ProductsController), nameof(ProductsController.Brands))] = PermissionCatalog.InventoryView,   // Lote 12
        [(typeof(ProductsController), nameof(ProductsController.UnitsSuggestion))] = PermissionCatalog.InventoryView,   // Lote 230
        [(typeof(ProductsController), nameof(ProductsController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(ProductsController), nameof(ProductsController.ByBarcode))] = PermissionCatalog.InventoryView,   // Lote 8A
        [(typeof(ProductsController), nameof(ProductsController.Lots))] = PermissionCatalog.InventoryView,
        [(typeof(ProductsController), nameof(ProductsController.Serials))] = PermissionCatalog.InventoryView,
        [(typeof(ProductsController), nameof(ProductsController.GetKit))] = PermissionCatalog.InventoryView,   // Lote 68
        [(typeof(ProductsController), nameof(ProductsController.SetKit))] = PermissionCatalog.InventoryManage,
        [(typeof(ProductsController), nameof(ProductsController.Create))] = PermissionCatalog.InventoryManage,
        [(typeof(ProductsController), nameof(ProductsController.Update))] = PermissionCatalog.InventoryManage,
        [(typeof(ProductsController), nameof(ProductsController.Deactivate))] = PermissionCatalog.InventoryManage,
        [(typeof(ProductsController), nameof(ProductsController.Reactivate))] = PermissionCatalog.InventoryManage,
        [(typeof(ProductsController), nameof(ProductsController.ConvertToSerial))] = PermissionCatalog.InventoryManage,   // Lote 26: + inventory.adjust en el servicio
        [(typeof(AssembledKitsController), nameof(AssembledKitsController.Get))] = PermissionCatalog.InventoryView,   // Lote 232: kit armado
        [(typeof(AssembledKitsController), nameof(AssembledKitsController.SetComposition))] = PermissionCatalog.InventoryManage,
        [(typeof(AssembledKitsController), nameof(AssembledKitsController.Assemblies))] = PermissionCatalog.InventoryView,
        [(typeof(AssembledKitsController), nameof(AssembledKitsController.Assemble))] = PermissionCatalog.InventoryAdjust,
        [(typeof(AssembledKitsController), nameof(AssembledKitsController.Disassemble))] = PermissionCatalog.InventoryAdjust,

        [(typeof(InventoryController), nameof(InventoryController.Balances))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryController), nameof(InventoryController.Transactions))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryController), nameof(InventoryController.Adjust))] = PermissionCatalog.InventoryAdjust,
        [(typeof(InventoryController), nameof(InventoryController.Transfer))] = PermissionCatalog.InventoryAdjust,
        [(typeof(InventoryController), nameof(InventoryController.TransferInWarehouse))] = PermissionCatalog.WarehouseTransfer,
        [(typeof(InventoryController), nameof(InventoryController.AdjustQuantity))] = PermissionCatalog.WarehouseAdjust,
        [(typeof(InventoryController), nameof(InventoryController.Genealogy))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryController), nameof(InventoryController.SerialTrace))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryController), nameof(InventoryController.Reconciliation))] = PermissionCatalog.InventoryAdjust,
        // Lote 14 (P0/P1): resumen y detalle del Kárdex y dueños con inventory.view; conciliación que guarda descuadres con inventory.adjust.
        [(typeof(InventoryController), nameof(InventoryController.TransactionsSummary))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryController), nameof(InventoryController.Transaction))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryController), nameof(InventoryController.Owners))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryController), nameof(InventoryController.TransactionUsers))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryController), nameof(InventoryController.RunReconciliation))] = PermissionCatalog.InventoryAdjust,
        // Lote 14 (P2, D14): estado de la revisión en segundo plano, con inventory.adjust como la conciliación.
        [(typeof(InventoryController), nameof(InventoryController.ReconciliationStatus))] = PermissionCatalog.InventoryAdjust,
        // Lote 15: franja "Almacén hoy" del Pulso con inventory.view (son datos del Kárdex; el panel pide además pulse.warehouse).
        [(typeof(InventoryController), nameof(InventoryController.PulseDays))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryDiscrepanciesController), nameof(InventoryDiscrepanciesController.List))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryDiscrepanciesController), nameof(InventoryDiscrepanciesController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(InventoryDiscrepanciesController), nameof(InventoryDiscrepanciesController.Resolve))] = PermissionCatalog.InventoryAdjust,

        [(typeof(ReceiptsController), nameof(ReceiptsController.List))] = PermissionCatalog.InventoryView,
        [(typeof(ReceiptsController), nameof(ReceiptsController.SummaryByWarehouse))] = PermissionCatalog.InventoryView,   // 2026-10-11
        [(typeof(ReceiptsController), nameof(ReceiptsController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(ReceiptsController), nameof(ReceiptsController.Create))] = PermissionCatalog.WarehouseReceive,
        [(typeof(ReceiptsController), nameof(ReceiptsController.UpdateHeader))] = PermissionCatalog.WarehouseReceive,   // Lote 13
        [(typeof(ReceiptsController), nameof(ReceiptsController.UpdateLine))] = PermissionCatalog.WarehouseReceive,
        [(typeof(ReceiptsController), nameof(ReceiptsController.AddLine))] = PermissionCatalog.WarehouseReceive,
        [(typeof(ReceiptsController), nameof(ReceiptsController.RemoveLine))] = PermissionCatalog.WarehouseReceive,
        [(typeof(ReceiptsController), nameof(ReceiptsController.SplitLine))] = PermissionCatalog.WarehouseReceive,   // Lote 262
        [(typeof(ReceiptsController), nameof(ReceiptsController.Confirm))] = PermissionCatalog.WarehouseReceive,
        [(typeof(ReceiptsController), nameof(ReceiptsController.ConfirmBatch))] = PermissionCatalog.WarehouseReceive,   // Lote 174
        [(typeof(ReceiptsController), nameof(ReceiptsController.ReceivePart))] = PermissionCatalog.WarehouseReceive,   // Lote 175
        [(typeof(ReceiptsController), nameof(ReceiptsController.Delete))] = PermissionCatalog.WarehouseReceive,
        [(typeof(ReceiptsController), nameof(ReceiptsController.TargetSuggestions))] = PermissionCatalog.InventoryView,   // Lote 16
        [(typeof(ReceiptsController), nameof(ReceiptsController.ApplySuggestedTargets))] = PermissionCatalog.WarehouseReceive,   // Lote 16

        [(typeof(AsnsController), nameof(AsnsController.List))] = PermissionCatalog.InventoryView,
        [(typeof(AsnsController), nameof(AsnsController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(AsnsController), nameof(AsnsController.Create))] = PermissionCatalog.WarehouseReceive,
        [(typeof(AsnsController), nameof(AsnsController.Update))] = PermissionCatalog.WarehouseReceive,
        [(typeof(AsnsController), nameof(AsnsController.Cancel))] = PermissionCatalog.WarehouseReceive,
        [(typeof(AsnsController), nameof(AsnsController.Assign))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehouseAppReassign,   // Lote 171
        [(typeof(AsnsController), nameof(AsnsController.Take))] = PermissionCatalog.WarehouseReceive,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Assign))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehouseAppReassign,   // Lote 195
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Take))] = PermissionCatalog.PurchasingReceive,

        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.List))] = PermissionCatalog.InventoryView,
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.PutawaySuggestions))] = PermissionCatalog.InventoryView,
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.Assign))] = PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.WarehouseAppReassign,
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.Assignees))] = PermissionCatalog.WarehouseAppViewAll + "|" + PermissionCatalog.WarehouseAppReassign + "|" + PermissionCatalog.WarehouseManage,   // Lote 199
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.Start))] = PermissionCatalog.InventoryView,
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.Complete))] = PermissionCatalog.InventoryView,
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.Distribute))] = PermissionCatalog.InventoryView,   // reparto por posición
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.Cancel))] = PermissionCatalog.WarehouseManage,
        [(typeof(WarehouseTasksController), nameof(WarehouseTasksController.RunReplenishment))] = PermissionCatalog.WarehousePick,

        [(typeof(CycleCountsController), nameof(CycleCountsController.List))] = PermissionCatalog.InventoryView,
        [(typeof(CycleCountsController), nameof(CycleCountsController.Get))] = PermissionCatalog.InventoryView,   // Lote 8A: a ciegas sin warehouse.count
        [(typeof(CycleCountsController), nameof(CycleCountsController.Create))] = PermissionCatalog.WarehouseCountCapture,   // Lote 8A: a ciegas
        [(typeof(CycleCountsController), nameof(CycleCountsController.Capture))] = PermissionCatalog.WarehouseCountCapture,   // Lote 8A: a ciegas
        [(typeof(CycleCountsController), nameof(CycleCountsController.CaptureBatch))] = PermissionCatalog.WarehouseCountCapture,   // Lote 8A
        [(typeof(CycleCountsController), nameof(CycleCountsController.CaptureOffline))] = PermissionCatalog.WarehouseCountCapture,   // 2026-10-11 (conteo sin señal)
        [(typeof(CycleCountsController), nameof(CycleCountsController.AddLine))] = PermissionCatalog.WarehouseCountCapture,   // Lote 8A: a ciegas
        [(typeof(CycleCountsController), nameof(CycleCountsController.Finish))] = PermissionCatalog.WarehouseCountCapture,   // Lote 8A: a ciegas
        [(typeof(CycleCountsController), nameof(CycleCountsController.Refresh))] = PermissionCatalog.WarehouseCount,
        [(typeof(CycleCountsController), nameof(CycleCountsController.Reconcile))] = PermissionCatalog.WarehouseCount,
        [(typeof(CycleCountsController), nameof(CycleCountsController.Delete))] = PermissionCatalog.WarehouseCountCapture,   // 2026-10-08: quien solo captura cancela los suyos
        [(typeof(CycleCountsController), nameof(CycleCountsController.Page))] = PermissionCatalog.InventoryView,   // Lote 14: a ciegas sin warehouse.count
        [(typeof(CycleCountsController), nameof(CycleCountsController.ChangesPreview))] = PermissionCatalog.WarehouseCount,   // Lote 14 (D3)
        [(typeof(CycleCountsController), nameof(CycleCountsController.FromChanges))] = PermissionCatalog.WarehouseCount,   // Lote 14 (D3)
        [(typeof(CycleCountsController), nameof(CycleCountsController.ReconcilePreview))] = PermissionCatalog.WarehouseCount,   // Lote 21
        [(typeof(CycleCountsController), nameof(CycleCountsController.Review))] = PermissionCatalog.WarehouseCount,   // Lote 21
        [(typeof(CycleCountsController), nameof(CycleCountsController.ReconcileMatching))] = PermissionCatalog.WarehouseCount,   // Lote 21
        [(typeof(CycleCountsController), nameof(CycleCountsController.CreateProvisionalBin))] = PermissionCatalog.WarehouseCountCapture,   // Lote 21
        [(typeof(CycleCountsController), nameof(CycleCountsController.CheckLine))] = PermissionCatalog.WarehouseCountCapture,   // tarea 25 (conteo informado al capturar)
        [(typeof(CycleCountsController), nameof(CycleCountsController.ProductBins))] = PermissionCatalog.WarehouseCountCapture,   // Lote 24
        [(typeof(InventoryController), nameof(InventoryController.ExitOptions))] = PermissionCatalog.InventoryView,   // orden de salida
        [(typeof(InventoryController), nameof(InventoryController.Valuation))] = PermissionCatalog.InventoryValue,   // Lote 148: valor del inventario

        [(typeof(PickBatchesController), nameof(PickBatchesController.List))] = PermissionCatalog.InventoryView,
        [(typeof(PickBatchesController), nameof(PickBatchesController.Documents))] = PermissionCatalog.InventoryView,   // Lote 173
        [(typeof(PickBatchesController), nameof(PickBatchesController.Groups))] = PermissionCatalog.InventoryView,   // Lote 176
        [(typeof(PickBatchesController), nameof(PickBatchesController.GetGroup))] = PermissionCatalog.InventoryView,   // Lote 176
        [(typeof(ReceiptsController), nameof(ReceiptsController.Groups))] = PermissionCatalog.InventoryView,   // Lote 182
        [(typeof(ReceiptsController), nameof(ReceiptsController.GetGroup))] = PermissionCatalog.InventoryView,
        [(typeof(ReceiptsController), nameof(ReceiptsController.CreateGroup))] = PermissionCatalog.WarehouseReceive,
        [(typeof(ReceiptsController), nameof(ReceiptsController.ConfirmGroup))] = PermissionCatalog.WarehouseReceive,
        [(typeof(ReceiptsController), nameof(ReceiptsController.DeleteGroup))] = PermissionCatalog.WarehouseReceive,
        [(typeof(PickBatchesController), nameof(PickBatchesController.CollectGroup))] = PermissionCatalog.WarehousePick,   // Lote 176
        [(typeof(PickBatchesController), nameof(PickBatchesController.PackGroup))] = PermissionCatalog.WarehousePick,   // Lote 176
        [(typeof(PickBatchesController), nameof(PickBatchesController.DeleteGroup))] = PermissionCatalog.WarehousePick,   // Lote 176
        [(typeof(PickBatchesController), nameof(PickBatchesController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(PickBatchesController), nameof(PickBatchesController.Collect))] = PermissionCatalog.WarehousePick,
        [(typeof(PickBatchesController), nameof(PickBatchesController.CollectAndPack))] = PermissionCatalog.WarehousePick,   // Lote 8A
        [(typeof(PickBatchesController), nameof(PickBatchesController.Pack))] = PermissionCatalog.WarehousePick,
        [(typeof(PickBatchesController), nameof(PickBatchesController.Delete))] = PermissionCatalog.WarehousePick,
        [(typeof(PickBatchesController), nameof(PickBatchesController.ReopenPack))] = PermissionCatalog.WarehouseReopenPack,   // Lote 249
        [(typeof(PickBatchesController), nameof(PickBatchesController.ReopenGroupPack))] = PermissionCatalog.WarehouseReopenPack,   // Lote 249
        [(typeof(PickBatchesController), nameof(PickBatchesController.JoinOrderShipment))] = PermissionCatalog.WarehousePick,   // Lote 249
        // 2026-10-11 — despacho manual (DMA-#####): lee quien ve inventario; crea, elimina y lee los motivos quien tiene warehouse.issue.
        [(typeof(ManualIssuesController), nameof(ManualIssuesController.List))] = PermissionCatalog.InventoryView,
        [(typeof(ManualIssuesController), nameof(ManualIssuesController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(ManualIssuesController), nameof(ManualIssuesController.Reasons))] = PermissionCatalog.WarehouseIssue,
        [(typeof(ManualIssuesController), nameof(ManualIssuesController.Create))] = PermissionCatalog.WarehouseIssue,
        [(typeof(ManualIssuesController), nameof(ManualIssuesController.Delete))] = PermissionCatalog.WarehouseIssue,

        [(typeof(SuppliersController), nameof(SuppliersController.List))] = PermissionCatalog.PurchasingView,
        [(typeof(SuppliersController), nameof(SuppliersController.Create))] = PermissionCatalog.PurchasingManage + "|" + PermissionCatalog.SuppliersManage,
        [(typeof(SuppliersController), nameof(SuppliersController.Update))] = PermissionCatalog.PurchasingManage + "|" + PermissionCatalog.SuppliersManage,
        [(typeof(SuppliersController), nameof(SuppliersController.Deactivate))] = PermissionCatalog.PurchasingManage + "|" + PermissionCatalog.SuppliersManage,
        [(typeof(SuppliersController), nameof(SuppliersController.Reactivate))] = PermissionCatalog.PurchasingManage + "|" + PermissionCatalog.SuppliersManage,

        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.List))] = PermissionCatalog.PurchasingView,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Shortages))] = PermissionCatalog.PurchasingView,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Get))] = PermissionCatalog.PurchasingView,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.ShortageLines))] = PermissionCatalog.PurchasingView,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Create))] = PermissionCatalog.PurchasingManage,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Update))] = PermissionCatalog.PurchasingManage,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Send))] = PermissionCatalog.PurchasingManage,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Cancel))] = PermissionCatalog.PurchasingManage,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Delete))] = PermissionCatalog.PurchasingManage,
        [(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Resolve))] = PermissionCatalog.InventoryAdjust,

        [(typeof(DockAppointmentsController), nameof(DockAppointmentsController.List))] = PermissionCatalog.InventoryView,
        [(typeof(DockAppointmentsController), nameof(DockAppointmentsController.Create))] = PermissionCatalog.WarehouseCrossdock,
        [(typeof(DockAppointmentsController), nameof(DockAppointmentsController.Reschedule))] = PermissionCatalog.WarehouseCrossdock,
        [(typeof(DockAppointmentsController), nameof(DockAppointmentsController.SetStatus))] = PermissionCatalog.WarehouseCrossdock,

        [(typeof(CrossDockPlansController), nameof(CrossDockPlansController.List))] = PermissionCatalog.InventoryView,
        [(typeof(CrossDockPlansController), nameof(CrossDockPlansController.Get))] = PermissionCatalog.InventoryView,
        [(typeof(CrossDockPlansController), nameof(CrossDockPlansController.Candidates))] = PermissionCatalog.InventoryView,
        [(typeof(CrossDockPlansController), nameof(CrossDockPlansController.Create))] = PermissionCatalog.WarehouseCrossdock,
        [(typeof(CrossDockPlansController), nameof(CrossDockPlansController.Allocate))] = PermissionCatalog.WarehouseCrossdock,
        [(typeof(CrossDockPlansController), nameof(CrossDockPlansController.CancelAllocation))] = PermissionCatalog.WarehouseCrossdock,
        [(typeof(CrossDockPlansController), nameof(CrossDockPlansController.Move))] = PermissionCatalog.WarehouseCrossdock,
        [(typeof(CrossDockPlansController), nameof(CrossDockPlansController.Complete))] = PermissionCatalog.WarehouseCrossdock,

        // Lote 27 (Rentas R1): rental.view lee, rental.manage escribe y rental.extend extiende (D4).
        [(typeof(RentalsController), nameof(RentalsController.List))] = PermissionCatalog.RentalView,
        [(typeof(RentalsController), nameof(RentalsController.Get))] = PermissionCatalog.RentalView,
        [(typeof(RentalsController), nameof(RentalsController.Extensions))] = PermissionCatalog.RentalView,
        [(typeof(RentalsController), nameof(RentalsController.Create))] = PermissionCatalog.RentalManage,
        [(typeof(RentalsController), nameof(RentalsController.Update))] = PermissionCatalog.RentalManage,
        [(typeof(RentalsController), nameof(RentalsController.AddLines))] = PermissionCatalog.RentalManage,
        [(typeof(RentalsController), nameof(RentalsController.RemoveLine))] = PermissionCatalog.RentalManage,
        [(typeof(RentalsController), nameof(RentalsController.SetLineRate))] = PermissionCatalog.RentalManage,
        [(typeof(RentalsController), nameof(RentalsController.Schedule))] = PermissionCatalog.RentalManage,
        [(typeof(RentalsController), nameof(RentalsController.Dispatch))] = PermissionCatalog.RentalManage,
        [(typeof(RentalsController), nameof(RentalsController.Cancel))] = PermissionCatalog.RentalManage,
        [(typeof(RentalsController), nameof(RentalsController.Extend))] = PermissionCatalog.RentalExtend,
        // Lote 28 (Rentas R2): devoluciones (rental.return) y proceso (rental.maintenance; dar de baja pide además inventory.adjust
        // en el servicio: RentalProcessEffectTests).
        [(typeof(RentalReturnsController), nameof(RentalReturnsController.Create))] = PermissionCatalog.RentalReturn,
        [(typeof(RentalReturnsController), nameof(RentalReturnsController.List))] = PermissionCatalog.RentalView,
        [(typeof(RentalReturnsController), nameof(RentalReturnsController.Get))] = PermissionCatalog.RentalView,
        [(typeof(RentalProcessesController), nameof(RentalProcessesController.List))] = PermissionCatalog.RentalView,
        [(typeof(RentalProcessesController), nameof(RentalProcessesController.Advance))] = PermissionCatalog.RentalMaintenance,
        [(typeof(RentalProcessesController), nameof(RentalProcessesController.Complete))] = PermissionCatalog.RentalMaintenance,
        [(typeof(RentalProcessesController), nameof(RentalProcessesController.Scrap))] = PermissionCatalog.RentalMaintenance,
    };

    public static IEnumerable<object[]> ActionMap() => Expected.Select(kv => new object[] { kv.Key.Controller, kv.Key.Action, kv.Value });

    private static List<MethodInfo> Actions(Type controller)
        => controller.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .Where(m => m.GetCustomAttributes<HttpMethodAttribute>().Any())
            .ToList();

    [Theory]
    [MemberData(nameof(ActionMap))]
    public void Each_wms_action_requires_exactly_its_permission(Type controller, string action, string permission)
    {
        var methods = Actions(controller).Where(m => m.Name == action).ToList();
        Assert.True(methods.Count == 1, $"{controller.Name}.{action} no existe, no es una acción HTTP o está sobrecargada.");
        var policies = methods[0].GetCustomAttributes<RequirePermissionAttribute>().Select(a => a.Policy).ToList();
        Assert.True(policies.Count == 1, $"{controller.Name}.{action} debe llevar exactamente un [RequirePermission] (tiene {policies.Count}).");
        Assert.True(RequirePermissionAttribute.Prefix + permission == policies[0],
            $"{controller.Name}.{action}: se esperaba '{permission}' y tiene '{policies[0]}'.");
    }

    [Fact]
    public void The_map_covers_every_public_action_of_the_wms_controllers()
    {
        var unmapped = ModuleOf.Keys
            .SelectMany(c => Actions(c).Select(m => (c, m.Name)))
            .Where(k => !Expected.ContainsKey(k))
            .Select(k => $"{k.c.Name}.{k.Name}")
            .ToList();
        Assert.True(unmapped.Count == 0, "Acciones sin permiso esperado en el mapa: " + string.Join(", ", unmapped));
        Assert.All(Expected.Keys, k => Assert.True(ModuleOf.ContainsKey(k.Controller), $"{k.Controller.Name} no está en la lista de módulos."));
    }

    [Fact]
    public void Every_wms_controller_requires_exactly_its_module()
    {
        foreach (var (controller, module) in ModuleOf)
        {
            var modules = controller.GetCustomAttributes<RequireModuleAttribute>(inherit: true).Select(a => a.ModuleKey).ToList();
            Assert.True(modules.SequenceEqual(new[] { module }),
                $"{controller.Name} debe llevar exactamente [RequireModule({module})] (tiene: {string.Join(", ", modules)}).");
        }
    }

    [Fact]
    public void Key_decisions_are_pinned()
    {
        // D22: reconciliar un conteo lo hace quien tiene warehouse.count (el Operador de almacén ya lo tiene).
        Assert.Equal(PermissionCatalog.WarehouseCount, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.Reconcile))]);
        // D41: la cola pide inventory.view; el permiso del handler lo exige el servicio.
        Assert.Equal(PermissionCatalog.InventoryView, Expected[(typeof(WarehouseTasksController), nameof(WarehouseTasksController.Complete))]);
        // R14: resolver faltantes es un ajuste de inventario.
        Assert.Equal(PermissionCatalog.InventoryAdjust, Expected[(typeof(PurchaseOrdersController), nameof(PurchaseOrdersController.Resolve))]);
        // D28: citas y planes de cruce de muelle en el módulo CROSSDOCK.
        Assert.Equal(ModuleKeys.CrossDock, ModuleOf[typeof(DockAppointmentsController)]);
        // Lote 8A: la ficha del conteo se lee con inventory.view (a ciegas sin warehouse.count); alta, captura y terminar piden
        // warehouse.count.capture (implícito en warehouse.count); refrescar y reconciliar siguen con warehouse.count; la baja (cancelar) la hace quien captura, solo de sus conteos.
        Assert.Equal(PermissionCatalog.InventoryView, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.Get))]);
        foreach (var a in new[] { nameof(CycleCountsController.Create), nameof(CycleCountsController.Capture), nameof(CycleCountsController.CaptureBatch),
                     nameof(CycleCountsController.AddLine), nameof(CycleCountsController.Finish), nameof(CycleCountsController.Delete) })
            Assert.Equal(PermissionCatalog.WarehouseCountCapture, Expected[(typeof(CycleCountsController), a)]);
        foreach (var a in new[] { nameof(CycleCountsController.Refresh), nameof(CycleCountsController.Reconcile) })
            Assert.Equal(PermissionCatalog.WarehouseCount, Expected[(typeof(CycleCountsController), a)]);
        Assert.Contains(PermissionCatalog.WarehouseCountCapture, PermissionCatalog.Implied[PermissionCatalog.WarehouseCount]);
        // Lote 8A: recolectar y empacar en una llamada tiene su propia ruta y su propio tipo de respuesta.
        Assert.Equal(PermissionCatalog.WarehousePick, Expected[(typeof(PickBatchesController), nameof(PickBatchesController.CollectAndPack))]);
        // Lote 12: + GET /products/brands (inventory.view).
        Assert.Equal(PermissionCatalog.InventoryView, Expected[(typeof(ProductsController), nameof(ProductsController.Brands))]);
        // Lote 11 (cupo de posiciones): + POST /warehouses/{id}/bins/capacity (warehouse.manage, como editar una posición).
        Assert.Equal(PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage, Expected[(typeof(WarehousesController), nameof(WarehousesController.SetBinsCapacity))]);
        // Lote 13: + PATCH /receipts/{publicId} (warehouse.receive, como el resto de la captura del recibo).
        Assert.Equal(PermissionCatalog.WarehouseReceive, Expected[(typeof(ReceiptsController), nameof(ReceiptsController.UpdateHeader))]);
        // Lote 14 (D5): los descuadres los ve quien ve inventario y los resuelve quien puede ajustar; + búsqueda de posiciones.
        Assert.Equal(PermissionCatalog.InventoryView, Expected[(typeof(InventoryDiscrepanciesController), nameof(InventoryDiscrepanciesController.Get))]);
        Assert.Equal(PermissionCatalog.InventoryAdjust, Expected[(typeof(InventoryDiscrepanciesController), nameof(InventoryDiscrepanciesController.Resolve))]);
        Assert.Equal(PermissionCatalog.InventoryAdjust, Expected[(typeof(InventoryController), nameof(InventoryController.ReconciliationStatus))]);
        // Lote 14 (P4): lista paginada con inventory.view (a ciegas sin warehouse.count); "lo cambiado" crea muchos conteos de una
        // vez: vista previa y alta con warehouse.count (D3), no con warehouse.count.capture.
        Assert.Equal(PermissionCatalog.InventoryView, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.Page))]);
        Assert.Equal(PermissionCatalog.WarehouseCount, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.ChangesPreview))]);
        Assert.Equal(PermissionCatalog.WarehouseCount, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.FromChanges))]);
        // Lote 15: + GET /inventory/pulse/days (franja "Almacén hoy") con inventory.view.
        Assert.Equal(PermissionCatalog.InventoryView, Expected[(typeof(InventoryController), nameof(InventoryController.PulseDays))]);
        // Lote 16: + sugerencias de posición destino (inventory.view) y "Usar posiciones sugeridas" (warehouse.receive).
        Assert.Equal(PermissionCatalog.InventoryView, Expected[(typeof(ReceiptsController), nameof(ReceiptsController.TargetSuggestions))]);
        Assert.Equal(PermissionCatalog.WarehouseReceive, Expected[(typeof(ReceiptsController), nameof(ReceiptsController.ApplySuggestedTargets))]);
        // Lote 21 (conteo por producto): vista previa, "Por revisar" y cierre en bloque con warehouse.count; la posición provisional
        // la crea quien captura (warehouse.count.capture) y la confirma el supervisor (warehouse.manage).
        Assert.Equal(PermissionCatalog.WarehouseCount, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.ReconcilePreview))]);
        Assert.Equal(PermissionCatalog.WarehouseCount, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.Review))]);
        Assert.Equal(PermissionCatalog.WarehouseCount, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.ReconcileMatching))]);
        Assert.Equal(PermissionCatalog.WarehouseCountCapture, Expected[(typeof(CycleCountsController), nameof(CycleCountsController.CreateProvisionalBin))]);
        Assert.Equal(PermissionCatalog.WarehouseManage + "|" + PermissionCatalog.BinsManage, Expected[(typeof(WarehousesController), nameof(WarehousesController.ConfirmProvisionalBin))]);
        // Informe "Productos por posición": se ve con inventory.view (sin permiso nuevo).
        Assert.Equal(PermissionCatalog.InventoryView, Expected[(typeof(WarehousesController), nameof(WarehousesController.BinProducts))]);
        // Lote 26 (Rentas R0): convertir a serie cambia el maestro (inventory.manage en el controlador) y mueve inventario
        // (inventory.adjust lo exige ProductSerialConversionService: ProductSerialConversionTests).
        Assert.Equal(PermissionCatalog.InventoryManage, Expected[(typeof(ProductsController), nameof(ProductsController.ConvertToSerial))]);
        // Lote 27 (Rentas R1): extender es su propio permiso (D4: sin aprobación de un segundo usuario) y cancelar es rental.manage;
        // todo el controlador en el módulo RENTAL_EQUIPMENT ("Rentas").
        Assert.Equal(PermissionCatalog.RentalExtend, Expected[(typeof(RentalsController), nameof(RentalsController.Extend))]);
        Assert.Equal(PermissionCatalog.RentalManage, Expected[(typeof(RentalsController), nameof(RentalsController.Cancel))]);
        Assert.Equal(ModuleKeys.RentalEquipment, ModuleOf[typeof(RentalsController)]);
        // Lote 28 (Rentas R2): devolver es su propio permiso (rental.return); el proceso es rental.maintenance y dar de baja no lleva
        // un segundo [RequirePermission] (inventory.adjust lo exige RentalProcessService); los dos controladores en RENTAL_EQUIPMENT.
        Assert.Equal(PermissionCatalog.RentalReturn, Expected[(typeof(RentalReturnsController), nameof(RentalReturnsController.Create))]);
        Assert.Equal(PermissionCatalog.RentalMaintenance, Expected[(typeof(RentalProcessesController), nameof(RentalProcessesController.Scrap))]);
        Assert.Equal(ModuleKeys.RentalEquipment, ModuleOf[typeof(RentalReturnsController)]);
        Assert.Equal(ModuleKeys.RentalEquipment, ModuleOf[typeof(RentalProcessesController)]);
        // 2026-10-11 — despacho manual: crear y eliminar con warehouse.issue (no warehouse.pick), en WMS_LOTSERIAL como /pick-batches.
        Assert.Equal(PermissionCatalog.WarehouseIssue, Expected[(typeof(ManualIssuesController), nameof(ManualIssuesController.Create))]);
        Assert.Equal(PermissionCatalog.WarehouseIssue, Expected[(typeof(ManualIssuesController), nameof(ManualIssuesController.Delete))]);
        Assert.Equal(ModuleOf[typeof(PickBatchesController)], ModuleOf[typeof(ManualIssuesController)]);
        Assert.Equal(197, Expected.Count); // Lote 262: + 1 (ReceiptsController.SplitLine) = 197; Lote 249: + 3 (PickBatchesController.ReopenPack/ReopenGroupPack/JoinOrderShipment) = 196; Lote 232: + 5 (AssembledKitsController.Get/SetComposition/Assemblies/Assemble/Disassemble) = 193; Lote 230: + 1 (ProductsController.UnitsSuggestion) = 188; Lote 199: + 1 (WarehouseTasksController.Assignees) = 187; Lote 195: + 2 (PurchaseOrdersController.Assign/Take) = 186; Lote 182: + 5 (ReceiptsController.Groups/GetGroup/CreateGroup/ConfirmGroup/DeleteGroup) = 184; Lote 176: + 5 (PickBatchesController.Groups/GetGroup/CollectGroup/PackGroup/DeleteGroup) = 179; Lote 174/175: + 2 (ReceiptsController.ConfirmBatch/ReceivePart) = 174; Lote 173: + 1 (PickBatchesController.Documents) = 172; Lote 171: + 2 (AsnsController.Assign/Take) = 171; Lote 157: + 1 (AsnsController.Update) = 169; Lote 148: + 1 (InventoryController.Valuation) = 168; 2026-10-16: + 2 (ProductsController.GetKit/SetKit, Lote 68) = 167; 2026-10-12: + 2 (WarehousesController.DeleteBin/DeleteBins, eliminar posiciones) = 165; + 1 (InventoryController.TransactionUsers, filtro Usuario del Kárdex) = 163; 2026-10-11: + 1 (CaptureOffline, conteo sin señal) = 161; + 1 (ReceiptsController.SummaryByWarehouse) = 162; // 132 de master + 1 de reparto por posición (Distribute) + 1 de verificación de línea (CheckLine) + 12 de RentalsController + 3 de RentalReturnsController + 4 de RentalProcessesController + 5 de ManualIssuesController
        Assert.Equal(PermissionCatalog.WarehouseReceive, Expected[(typeof(ReceiptsController), nameof(ReceiptsController.SplitLine))]);   // Lote 262: repartir una línea es recibir
    }

    [Fact]
    public void No_wms_action_receives_a_tenant_id()
    {
        foreach (var controller in ModuleOf.Keys)
        foreach (var action in Actions(controller))
        foreach (var p in action.GetParameters())
        {
            Assert.False(string.Equals(p.Name, "tenantId", StringComparison.OrdinalIgnoreCase),
                $"{controller.Name}.{action.Name} recibe un parámetro tenantId: el tenant sale del principal.");
            var props = p.ParameterType.GetProperties(BindingFlags.Public | BindingFlags.Instance);
            Assert.DoesNotContain(props, pr => string.Equals(pr.Name, "TenantId", StringComparison.OrdinalIgnoreCase));
        }
    }
}
