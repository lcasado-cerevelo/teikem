namespace Teikem.Domain.Constants;



/// <summary>Definición de un permiso sembrado desde código (el tenant no edita el catálogo de permisos).</summary>

public sealed record PermissionDef(string Code, string Category, string LabelEs, string LabelEn);



/// <summary>

/// Vocabulario de permisos de la plataforma. Es la fuente de verdad: PermissionSeeder hace MERGE contra dbo.Permission

/// en cada arranque. Coincide con logistica-db-seed.sql (60 códigos): los 31 de negocio, los de las capas transversales A-I (Lote 1),

/// los de Clientes y contratos (Lote 2, categoría CLIENTS), orders.credit_override (Lote 3, ajuste C), fleet.view,

/// driverpay.view y driverpay.manage (Lote 4, categoría FLEET: flota separada de la compensación de choferes, R8) y

/// trips.view y trips.scan (Lote 5, categoría TRIPS: leer rutas y escanear la salida sin poder planificar) e inventory.view,

/// inventory.manage, inventory.adjust y warehouse.manage (Lote 6, categoría WAREHOUSE) y devices.manage (Lote 8A, categoría

/// SECURITY) y warehouse.count.capture (Lote 8A, categoría WAREHOUSE: contar a ciegas sin reconciliar) y los 5 del Pulso del día

/// (Lote F8a, categoría PULSE: pulse.indicators, pulse.charts, pulse.warehouse, pulse.activity, pulse.organize_company) y

/// pulse.attention (Lote 14, "Necesita tu atención"): 66 códigos. Lote 27 (Rentas R1): rental.extend y rental.return → 68.

/// 2026-10-08/10: warehouse.damage, warehouse.transfer y warehouse.adjust → 71; 2026-10-11: warehouse.issue (despacho manual) → 72; 2026-10-11: trips.close (cerrar ruta) → 73;

/// 2026-10-12 (Lote 39): orders.view_price (ver precios de las órdenes) → 74; 2026-10-12 (Lote 43, F-G1): printers.manage (impresoras y

/// plantillas de label, categoría ADMIN) → 75.

/// Convención: recurso.acción.

/// </summary>

public static class PermissionCatalog

{

    // Órdenes / Trips / Almacén / Facturación / Flota (del seed SQL)

    public const string OrdersView = "orders.view";

    public const string OrdersCreate = "orders.create";

    public const string OrdersEdit = "orders.edit";

    public const string OrdersCancel = "orders.cancel";

    /// <summary>Lote 106: reabrir una orden en estatus final (Entregada, Cancelada, En almacén…); exige razón y queda en el historial.</summary>

    public const string OrdersReopen = "orders.reopen";

    /// <summary>Lote 111: ver los faltantes («Por verificar», «Perdido») y las reclamaciones.</summary>

    public const string ClaimsView = "claims.view";

    /// <summary>Lote 111: marcar piezas como perdidas, reclamarlas y resolver las reclamaciones.</summary>

    public const string ClaimsManage = "claims.manage";

    public const string OrdersReturn = "orders.return";

    /// <summary>Lote 118: registrar la entrega de una orden desde la web (firma automática del usuario; la tiene quien Luis designe).</summary>

    public const string OrdersDeliver = "orders.deliver";

    /// <summary>Lote 3 (ajuste C): autorizar la confirmación de una orden que excede el límite de crédito del cliente (overrideCredit=true).</summary>

    public const string OrdersCreditOverride = "orders.credit_override";

    /// <summary>

    /// 2026-10-12 (Lote 39): ver los precios de las órdenes: monto cotizado (lista, ficha, respuestas de confirmar/reprecio, fuente

    /// de datos de Análisis), la cotización completa (GET /orders/{id}/quote) y las cifras del crédito (422 credit_exceeded, historial

    /// del override, errores de importación). Sin él se ocultan (null / sin cifras); el COD sigue visible. Lo traen TenantAdmin y Billing.

    /// La decisión vive en OrderPriceVisibility.

    /// </summary>

    public const string OrdersViewPrice = "orders.view_price";

    public const string TripsPlan = "trips.plan";

    public const string TripsDispatch = "trips.dispatch";

    /// <summary>2026-10-11: cerrar una ruta en curso (IN_PROGRESS → COMPLETED) cuando todas sus órdenes terminaron.</summary>

    public const string TripsClose = "trips.close";

    /// <summary>2026-10-23: usar la app del chofer (ver sus manifiestos, aceptarlos y registrar entregas y recogidas).</summary>
    public const string DriverAppUse = "driverapp.use";
    /// <summary>Lote 213: entrar a la app móvil (la del chofer, que ahora usa también el personal). Qué ve cada quien lo deciden sus otros permisos; el usuario «solo chofer» ve solo lo del chofer.</summary>
    public const string MobileUse = "mobile.use";
    /// <summary>Lote 215: asignar, mover o sacar órdenes de las rutas YA despachadas o en curso desde la app móvil (en la calle), y armar una ruta rápida. Distinto de trips.dispatch (despachar rutas desde el almacén).</summary>
    public const string TripsStreetAssign = "trips.streetassign";

    public const string TripsOptimize = "trips.optimize";

    /// <summary>Lote 5: ver rutas, sala de despacho (lectura), 'sin asignar' y monitoreo.</summary>

    public const string TripsView = "trips.view";

    /// <summary>Lote 5: estación de escaneo Outbound (asigna la orden a la ruta abierta de su zona).</summary>

    public const string TripsScan = "trips.scan";

    public const string WarehouseReceive = "warehouse.receive";

    public const string WarehousePick = "warehouse.pick";
    /// <summary>Lote 193: ver y despachar en el aparato CUALQUIER documento (también los que no están asignados a la persona); sin él, solo los asignados.</summary>
    public const string WarehousePickAny = "warehouse.pick.any";
    /// <summary>Lote 199: en el aparato, ver también lo asignado a OTRAS personas (además de lo mío y lo sin asignar) en Recibir, Acomodar, Despacho y Mis tareas. Para el supervisor del almacén.</summary>
    public const string WarehouseAppViewAll = "warehouse.app.viewall";
    /// <summary>Lote 199: en el aparato, reasignar un documento o acomodo a otra persona (o dejarlo sin asignar). Exige warehouse.app.viewall.</summary>
    public const string WarehouseAppReassign = "warehouse.app.reassign";

    public const string WarehouseCount = "warehouse.count";

    /// <summary>

    /// Lote 8A: capturar un conteo (alta, captura, lo encontrado y terminar) SIN ver lo esperado ni reconciliar: conteo a

    /// ciegas del almacenista en el aparato. warehouse.count (reconciliar, modo informado) lo implica (<see cref="Implied"/>).

    /// </summary>

    public const string WarehouseCountCapture = "warehouse.count.capture";

    /// <summary>2026-10-08: reportar daños (llegaron dañados o se dañaron en el almacén), mandarlos a cuarentena, desecharlos o recuperarlos.</summary>

    public const string WarehouseDamage = "warehouse.damage";

    public const string WarehouseCrossdock = "warehouse.crossdock";

    /// <summary>Lote 6: estructura del almacén (almacenes, zonas, posiciones, muelles) y asignar/cancelar tareas de la cola.</summary>

    public const string WarehouseManage = "warehouse.manage";

    /// <summary>Lote 6: ver inventario, productos, Kárdex, trazabilidad y documentos de almacén (incluye costos, D31).</summary>

    public const string InventoryView = "inventory.view";

    /// <summary>Lote 148: ver el valor del inventario (reporte de valuación, con costos). Lo traen TenantAdmin y Billing.</summary>

    public const string InventoryValue = "inventory.value";

    /// <summary>Lote 6: maestro de productos y categorías.</summary>

    public const string InventoryManage = "inventory.manage";

    /// <summary>Lote 6: ajustes manuales, transferencias, conciliación y resolución de faltantes de compras.</summary>

    public const string InventoryAdjust = "inventory.adjust";

    /// <summary>2026-10-12: «Ajuste múltiple» (poner al día el inventario por producto y posición, varias a la vez). NO lo trae ningún rol por defecto: el administrador lo da a un rol propio (docs/ajuste-multiple-diseno.md).</summary>

    public const string InventoryAdjustMulti = "inventory.adjust.multi";

    /// <summary>2026-10-10: transferir inventario entre posiciones del mismo almacén desde el aparato (el operario). inventory.adjust lo implica (<see cref="Implied"/>).</summary>

    public const string WarehouseTransfer = "warehouse.transfer";

    /// <summary>2026-10-10: ajustar la CANTIDAD de una posición desde el aparato (sube o baja; nunca mueve). NO lo trae ninguna plantilla de rol: el administrador lo da a un rol propio.</summary>

    public const string WarehouseAdjust = "warehouse.adjust";

    /// <summary>

    /// 2026-10-11: despacho manual (DMA-#####): sacar inventario SIN entrega (muestra, uso interno, retiro del cliente, venta…)

    /// con motivo obligatorio, desde la web y el aparato; y eliminarlo (con reversa). Lo traen WarehouseOperator y TenantAdmin.

    /// </summary>

    public const string WarehouseIssue = "warehouse.issue";

    public const string BillingGenerate = "billing.generate";

    public const string BillingApprove = "billing.approve";

    public const string BillingExport = "billing.export";

    /// <summary>Lote 72 (P5): ver facturas y corridas de facturación (generar, aprobar y exportar siguen siendo sus propios permisos).</summary>

    public const string BillingView = "billing.view";

    /// <summary>Lote 79 (P6): crear, aprobar (con reautenticación), aplicar y anular notas de crédito.</summary>

    public const string BillingCredit = "billing.credit";

    /// <summary>Lote 224 (P6 del pedido de vendedores): registrar (y anular, con reautenticación) los pagos de las facturas en consignación; con él se entra a Facturación.</summary>

    public const string BillingConsignmentPay = "billing.consignment.pay";

    public const string FleetManage = "fleet.manage";

    public const string FleetMaintenance = "fleet.maintenance";

    /// <summary>Lote 4: lectura de flota, choferes, mantenimiento y combustible (sin tarifas ni viajes pagados).</summary>

    public const string FleetView = "fleet.view";

    /// <summary>Lote 4: ver tarifas, política de pago y viajes pagados a choferes (compensación, R8).</summary>

    public const string DriverPayView = "driverpay.view";

    /// <summary>Lote 4: gestionar tarifas, política de pago y viajes pagados a choferes.</summary>

    public const string DriverPayManage = "driverpay.manage";

    /// <summary>Lote 94 (P9): aprobar una liquidación a choferes (con reautenticación) y exportarla. Quien genera no aprueba: solo TenantAdmin los trae por omisión.</summary>

    public const string DriverPayApprove = "driverpay.approve";

    public const string DriverPayExport = "driverpay.export";

    // Administración

    public const string AdminUsers = "admin.users";

    public const string AdminRoles = "admin.roles";

    public const string AdminCatalogs = "admin.catalogs";

    public const string AdminTenant = "admin.tenant";

    public const string AdminAudit = "admin.audit";

    public const string AdminCustomFields = "admin.customfields";

    public const string AdminStatusConfig = "admin.statusconfig";

    // COD / Rental / Purchasing (del seed SQL)

    public const string CodCollect = "cod.collect";

    public const string CodReconcile = "cod.reconcile";

    public const string CodRemit = "cod.remit";

    public const string CodView = "cod.view";

    public const string RentalView = "rental.view";

    public const string RentalManage = "rental.manage";

    public const string RentalMaintenance = "rental.maintenance";

    public const string RentalBilling = "rental.billing";

    /// <summary>Lote 27 (Rentas, D4): extender la fecha de recogido de una renta (bitácora, sin aprobación de un segundo usuario).</summary>

    public const string RentalExtend = "rental.extend";

    /// <summary>Lote 27 (Rentas): registrar la devolución de los equipos rentados (bloque R2).</summary>

    public const string RentalReturn = "rental.return";

    public const string PurchasingView = "purchasing.view";

    public const string PurchasingManage = "purchasing.manage";
    /// <summary>2026-10-22 (Luis): crear y editar proveedores (antes lo daba purchasing.manage). Quien ya tenía purchasing.manage lo recibe.</summary>
    public const string SuppliersManage = "suppliers.manage";
    /// <summary>2026-10-22 (Luis): generar, aceptar, cancelar y exportar corridas de la contabilización de compras (antes lo daba purchasing.manage). Quien ya tenía purchasing.manage lo recibe.</summary>
    public const string PurchaseAccountingManage = "purchaseaccounting.manage";
    /// <summary>2026-10-22 (Luis): crear, editar y desactivar almacenes y sus muelles (antes warehouse.manage, que se sigue aceptando).</summary>
    public const string WarehousesManage = "warehouses.manage";
    /// <summary>2026-10-22 (Luis): crear, editar y eliminar posiciones y zonas (antes warehouse.manage, que se sigue aceptando).</summary>
    public const string BinsManage = "bins.manage";
    /// <summary>2026-10-22 (Luis): generar, aceptar, cancelar y exportar corridas de la contabilización de despachos (antes billing.generate / billing.export, que se siguen aceptando).</summary>
    public const string DispatchAccountingManage = "dispatchaccounting.manage";

    public const string PurchasingReceive = "purchasing.receive";
    /// <summary>Lote 246 (Lote F del plan de Solutions): pasar órdenes de compra a QuickBooks Desktop: exportar el archivo IIF (PURCHORD), confirmar lo importado, «No pasó», marcar y quitar la marca. Ver el estado en la lista y la ficha basta con purchasing.view.</summary>
    public const string PurchasingQuickBooks = "purchasing.quickbooks";

    // Análisis (módulos G, H, I)

    public const string AnalyticsView = "analytics.view";

    public const string AnalyticsManage = "analytics.manage";

    /// <summary>`analitica.fechas` del mock: cambiar el rango de fecha por defecto de un indicador/gráfico ajeno o de sistema.</summary>

    public const string AnalyticsDates = "analytics.dates";

    // Contactos

    public const string ContactsManage = "contacts.manage";

    // Clientes y contratos (Lote 2; categoría CLIENTS). portalusers.manage es distinto de admin.users (R40).

    public const string ClientsRead = "clients.read";

    public const string ClientsCreate = "clients.create";

    public const string ClientsUpdate = "clients.update";

    public const string LocationsRead = "locations.read";

    public const string LocationsCreate = "locations.create";

    public const string LocationsUpdate = "locations.update";

    public const string ContractsRead = "contracts.read";

    public const string ContractsCreate = "contracts.create";

    public const string ContractsUpdate = "contracts.update";

    public const string PortalUsersManage = "portalusers.manage";

    /// <summary>Lote 104: atender los mensajes que los clientes mandan desde su portal (leer y contestar las conversaciones de sus clientes).</summary>

    public const string ClientMessagesReply = "clientmessages.reply";

    /// <summary>Lote 104: designar el equipo de servicio al cliente de cada cliente y ver todas las conversaciones.</summary>

    public const string ClientMessagesManage = "clientmessages.manage";

    // Seguridad (Lote 8A, categoría SECURITY)

    /// <summary>

    /// Lote 8A: aparatos de confianza de la app de almacén (registrar, editar, desactivar, regenerar el código de registro) y

    /// asignar o restablecer el PIN de otros usuarios (también lo permite admin.users).

    /// </summary>

    public const string DevicesManage = "devices.manage";

    // Pulso del día (Lote F8a, categoría PULSE): un permiso por panel del registro PulsePanels + organizar el de la compañía.

    // Organizar MI Pulso no exige permiso (son preferencias propias); no existe pulse.view: el inicio siempre existe.

    /// <summary>Lote F8a: sección "Tus indicadores" del Pulso (cada indicador exige además leer su fuente de datos).</summary>

    public const string PulseIndicators = "pulse.indicators";

    /// <summary>Lote F8a: sección "Tus gráficos" del Pulso (cada gráfico exige además leer su fuente de datos).</summary>

    public const string PulseCharts = "pulse.charts";

    /// <summary>Lote F8a: panel Almacén del Pulso (datos: inventory.view; módulo WMS_LOTSERIAL).</summary>

    public const string PulseWarehouse = "pulse.warehouse";

    /// <summary>Lote F8a: panel Actividad reciente del Pulso (datos: analytics.view; módulo ANALYTICS).</summary>

    public const string PulseActivity = "pulse.activity";

    /// <summary>Lote F8a: organizar el Pulso de la compañía (PUT /api/v1/analytics/pulse/layout?scope=company).</summary>

    public const string PulseOrganizeCompany = "pulse.organize_company";

    /// <summary>Lote 88 (P12): el río «Paquetes en la calle» del Pulso (datos: orders.view; módulo LTL_GROUND).</summary>

    public const string PulseOrders = "pulse.orders";

    /// <summary>Lote 88 (P12): el río «Dinero COD» del Pulso (datos: cod.view; módulo COD).</summary>

    public const string PulseCod = "pulse.cod";

    /// <summary>

    /// Lote 14 (D6): panel "Necesita tu atención" del Pulso (GET /api/v1/analytics/attention). Sin permiso de datos ni módulo en

    /// el panel: cada fila decide el suyo (descuadres de inventario: inventory.view + WMS_LOTSERIAL). Lo ve quien ve inventario.

    /// </summary>

    public const string PulseAttention = "pulse.attention";

    /// <summary>

    /// 2026-10-12 (Lote 43, F-G1): administrar las impresoras de la compañía y las plantillas de label (Sistema → Impresoras y labels).

    /// Solo lo trae TenantAdmin (D-FG4). Las opciones de impresión de una estación (GET /printing/station-options) las lee también quien

    /// imprime (orders.view, trips.scan, trips.view, inventory.view).

    /// </summary>

    public const string PrintersManage = "printers.manage";

    public const string JobsManage = "jobs.manage";

    /// <summary>Lote 132 (P11): integraciones. Ver y su historial; crear (base) más un permiso por familia de alcances; administrar (editar, apagar, correr); y la bandeja de lo que no se pudo procesar.</summary>

    public const string IntegrationsView = "integrations.view";

    public const string IntegrationsCreate = "integrations.create";

    public const string IntegrationsCreateTransport = "integrations.create.transport";

    public const string IntegrationsCreateWarehouse = "integrations.create.warehouse";

    public const string IntegrationsCreateFiles = "integrations.create.files";

    public const string IntegrationsManage = "integrations.manage";

    public const string IntegrationsInbox = "integrations.inbox";

    /// <summary>Lote 227 (P7 del pedido de vendedores): compañías enlazadas (módulo INTERCOMPANY). Ver los enlaces y sus entregas; proponer, aceptar, rechazar y terminar enlaces y reintentar entregas.</summary>

    public const string IntercompanyView = "intercompany.view";

    public const string IntercompanyManage = "intercompany.manage";

    public const string NotificationsManage = "notifications.manage";

    /// <summary>Lote 54: enviar avisos a otras personas (a personas, roles o todos).</summary>

    public const string NotificationsSend = "notifications.send";

    /// <summary>Lote 53: mensajería interna (hilos entre personas de la compañía). La traen TODOS los roles.</summary>

    public const string MessagesUse = "messages.use";

    /// <summary>Lote 55 (P3): administrar impuestos (tasas, reglas, categorías de producto y exenciones de clientes).</summary>

    public const string TaxManage = "tax.manage";

    /// <summary>Lote 57 (P4): órdenes de venta. Ver / crear, editar y solicitar / cancelar / cambiar el precio / surtir y cerrar backorders.</summary>

    public const string SalesView = "sales.view";

    public const string SalesCreate = "sales.create";

    public const string SalesCancel = "sales.cancel";

    public const string SalesPrice = "sales.price";

    public const string SalesBackorder = "sales.backorder";

    /// <summary>Lote 81 (P6): pedir una devolución de venta.</summary>

    public const string SalesReturn = "sales.return";

    /// <summary>Lote 81 (P6): autorizar o rechazar una devolución de venta (también la que está fuera de la ventana).</summary>

    public const string SalesReturnAuthorize = "sales.return.authorize";

    /// <summary>Lote 221 (P1 del pedido de vendedores): crear, publicar y cambiar listas de precios y ofertas (kits en promoción con foto y vigencia). Verlas usa sales.view.</summary>

    public const string SalesPricelist = "sales.pricelist";

    /// <summary>Lote 222 (P2 del pedido de vendedores): aprobar (→ Activo, con límite de crédito y término) o rechazar (→ Suspendido, cancela sus órdenes abiertas) los clientes prospecto; recibe el aviso del cliente nuevo.</summary>
    public const string SalesApproveClient = "sales.approve_client";

    /// <summary>Lote 222: alta mínima de un cliente desde el pedido (nace Prospecto) y subir sus documentos mientras es prospecto. Sin contrato ni numeración.</summary>
    public const string ClientsCreateBasic = "clients.create_basic";

    /// <summary>Lote 222: panel Ventas del Pulso del día (pedidos de hoy, urgentes abiertos, clientes por aprobar…; datos: sales.view; módulo SALES_ORDERS).</summary>
    public const string PulseSales = "pulse.sales";

    /// <summary>Lote 225 (P5 del pedido de vendedores): ver «Facturas por pasar a QuickBooks» (lista, «Necesita tu atención», panel Ventas, aviso de la mañana) y los clientes y productos nuevos con sus datos.</summary>
    public const string SalesQuickBooksView = "sales.quickbooks.view";

    /// <summary>Lote 225: marcar a mano facturas como «en QuickBooks» (una, varias o todas) y quitarles la marca, con quién y cuándo.</summary>
    public const string SalesQuickBooksMark = "sales.quickbooks.mark";

    /// <summary>Lote 225: exportar el archivo IIF de QuickBooks Desktop (facturas y, si se pide, clientes y productos nuevos) y confirmar las que ya se importaron.</summary>
    public const string SalesQuickBooksExport = "sales.quickbooks.export";

    /// <summary>Lote 238: ver el «Análisis de ventas» (por representante, movimiento de productos, gráficos, estado del historial importado).</summary>
    public const string SalesAnalysisView = "sales.analysis.view";

    /// <summary>Lote 238: administrar el análisis de ventas: rutas, representantes, cuotas, líneas y marcas, representante de los clientes, fecha de corte, importar el historial de QuickBooks y enlazar nombres sin emparejar.</summary>
    public const string SalesAnalysisManage = "sales.analysis.manage";

    /// <summary>Lote 245 (Lote B del plan): administrar las cadenas de clientes: crear, editar, activar y desactivar, asignar y quitar clientes, cambiar la cadena desde la ficha del cliente y el alta masiva por nombre. Verlas usa sales.chain|clients.read|sales.view.</summary>
    public const string SalesChain = "sales.chain";

    /// <summary>Lote 249 (Lote E del plan): modificar una orden de venta ya solicitada (agregar, quitar, cantidad, precio, términos; o la adición a una orden que ya salió), registrando quién autorizó del cliente y cómo.</summary>
    public const string SalesModify = "sales.modify";

    /// <summary>Lote 249: poner a mano el IVU de una línea de venta (o devolverla al cálculo), con motivo. Solo afecta esa línea: la exención del cliente sigue intacta.</summary>
    public const string SalesTax = "sales.tax";

    /// <summary>Lote 249: dar la segunda aprobación (aprobar o rechazar) a las modificaciones de órdenes de venta que la exigen por el ajuste de la compañía o del cliente.</summary>
    public const string SalesModifyApprove = "sales.modify.approve";

    /// <summary>Lote 249: reabrir un empaque (PickBatch PACKED → COLLECTED): da de baja su envío mientras sigue en la etapa inicial. Lo trae TenantAdmin.</summary>
    public const string WarehouseReopenPack = "warehouse.reopen-pack";

    /// <summary>Lote 256: registrar la ruta de visitas desde la app móvil (abrir y cerrar la jornada, puntos del camino, «Llegué a un cliente», clientes cercanos). Solo sus jornadas; el informe usa sales.analysis.view.</summary>
    public const string SalesFieldTrack = "sales.fieldtrack";

    /// <summary>Lote 257: importar (simular y confirmar) el reporte «Facturas abiertas» de QuickBooks y enlazar a mano sus nombres sin emparejar. Ver el informe usa sales.analysis.view.</summary>
    public const string SalesReceivablesImport = "sales.receivables.import";

    /// <summary>Lote 257: autorizar una orden de venta a un cliente que el bloqueo por vencido detiene (overrideOverdue=true), como orders.credit_override con el crédito.</summary>
    public const string OrdersOverdueOverride = "orders.overdue_override";

    /// <summary>
    /// Lote 260: escoger para una orden de venta una forma de pago MÁS FLEXIBLE que la del perfil del cliente (SalesPaymentLoosenRules), con un motivo escrito. Sin él solo
    /// se escoge una igual o más estricta. Por ahora solo lo traen SalesSupervisor y TenantAdmin.
    /// </summary>
    public const string SalesPaymentLoosen = "sales.payment.loosen";

    /// <summary>
    /// 2026-12-15 (requerimiento 2 del plan de ventas y rutas): aprobar o rechazar el cambio de término de pago que pidió un vendedor (solicitud PAYMENT_TERM). Quien lo
    /// tiene y cambia el término él mismo no pide nada. Lo traen el supervisor de ventas, la oficina de ventas y el administrador.
    /// </summary>
    public const string SalesPaymentApprove = "sales.payment.approve";

    /// <summary>
    /// Lote 266: tomar pedidos de venta SIN CONEXIÓN en la app del vendedor (descargar la cartera, productos, precios y existencias en /sync/sales y subir los
    /// pedidos). Va junto con sales.create (los endpoints exigen los dos). Lo traen Ventas, Oficina de ventas, Supervisor de ventas y el administrador.
    /// </summary>
    public const string SalesOffline = "sales.offline";

    /// <summary>
    /// 2026-12-15 (pendiente del 2026-12-11, «ventas del vendedor» punto 2): ver las órdenes de venta de TODOS los vendedores. Sin él, quien tiene sales.view solo ve,
    /// busca, exporta y suma las suyas (SalesOrderOwnershipRules: es el vendedor de la orden o quien la capturó) y el filtro «Vendedor» sale fijo en su nombre. Lo traen
    /// todas las plantillas con sales.view MENOS «Sales» (el vendedor): Oficina de ventas, Supervisor de ventas, Operador de almacén y el administrador.
    /// </summary>
    public const string SalesViewAll = "sales.viewall";

    /// <summary>
    /// 2026-12-30 (pedido de Luis): editar la orden de venta de OTRO vendedor (cambiarla, enviarla, cancelarla, modificarla…). No basta con tenerlo: por cada orden hay que
    /// firmar con la contraseña (SalesEditSignatureRules, 15 minutos). Por omisión lo traen SOLO la oficina de ventas y el administrador (al
    /// supervisor se le da si la compañía lo quiere); sin él, 403 «Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.». Trae consigo sales.viewall (para editarla hay que verla).
    /// </summary>
    public const string SalesEditOthers = "sales.editothers";

    /// <summary>
    /// 2026-12-15 (requerimiento 1 del plan de ventas y rutas): revisar los informes diarios de visitas de los vendedores (lista por fecha, vendedor y estado, el
    /// detalle con las tres secciones de la plantilla, el PDF) y reabrir uno sometido con motivo. El vendedor llena y somete el suyo con sales.fieldtrack. Lo traen el
    /// supervisor de ventas, la oficina de ventas y el administrador; a quien lo tiene le llega el aviso «informe de visitas sometido».
    /// </summary>
    public const string SalesVisitReportReview = "sales.visitreport.review";

    /// <summary>
    /// Lote 269: registrar un recibo con una fecha del documento ANTERIOR al límite de la compañía (Tenant.ReceiptBackdateDays, por omisión 7 días); sin él, el
    /// servidor responde 422. El tope duro de 365 días aplica aunque se tenga. Lo revisa ReceiptService (PermissionService.HasPermissionAsync, sin escribir
    /// PERMISSION_DENIED). Lo traen el administrador y quien administra almacenes (warehouse.manage).
    /// </summary>
    public const string WarehouseReceiveBackdate = "warehouse.receive_backdate";

    /// <summary>Lote 143 (2026-10-20): crear, modificar y cancelar avisos de salida y atender su pendiente (ver usa inventory.view y despachar warehouse.pick).</summary>

    public const string ExitNoticeCreate = "exitnotice.create";



    private static readonly IReadOnlyList<PermissionDef> AllByResource = new List<PermissionDef>

    {

        new(OrdersView, "ORDERS", "Ver envíos", "View shipments"),

        new(OrdersCreate, "ORDERS", "Crear envíos", "Create shipments"),

        new(OrdersEdit, "ORDERS", "Editar envíos", "Edit shipments"),

        new(OrdersCancel, "ORDERS", "Cancelar envíos", "Cancel shipments"),

        new(TripsPlan, "ORDERS", "Planificar rutas", "Plan routes"),

        new(TripsDispatch, "ORDERS", "Despachar rutas", "Dispatch routes"),

        new(TripsClose, "ORDERS", "Cerrar rutas", "Close routes"),
        new(DriverAppUse, "ORDERS", "App del chofer: usarla", "Driver app: use it"),
        new(MobileUse, "ORDERS", "App móvil: usarla", "Mobile app: use it"),
        new(TripsStreetAssign, "ORDERS", "Asignar órdenes a rutas desde la calle (app móvil)", "Assign orders to routes from the street (mobile app)"),

        new(TripsOptimize, "ORDERS", "Optimizar rutas", "Optimize routes"),

        new(WarehouseReceive, "WAREHOUSE", "Recibir", "Receive"),

        new(WarehousePick, "WAREHOUSE", "Pickear", "Pick"),

        new(WarehouseCount, "WAREHOUSE", "Contar", "Count"),

        new(WarehouseCrossdock, "WAREHOUSE", "Cross-dock", "Cross-dock"),

        new(BillingView, "BILLING", "Ver facturación", "View billing"),

        new(BillingCredit, "BILLING", "Notas de crédito", "Credit notes"),

        new(BillingConsignmentPay, "BILLING", "Consignación: registrar pagos", "Consignment: record payments"),   // Lote 224

        new(BillingGenerate, "BILLING", "Generar facturación", "Generate billing"),

        new(BillingApprove, "BILLING", "Aprobar facturación", "Approve billing"),

        new(BillingExport, "BILLING", "Exportar facturación", "Export billing"),

        new(FleetManage, "FLEET", "Gestionar flota", "Manage fleet"),

        new(FleetMaintenance, "FLEET", "Mantenimiento", "Maintenance"),

        new(AdminUsers, "ADMIN", "Gestionar usuarios", "Manage users"),

        new(AdminRoles, "ADMIN", "Gestionar roles", "Manage roles"),

        new(AdminCatalogs, "ADMIN", "Gestionar listas", "Manage catalogs"),

        new(AdminTenant, "ADMIN", "Configurar compañía", "Configure tenant"),

        new(AdminAudit, "ADMIN", "Ver seguridad y auditoría", "View security & audit"),

        new(AdminCustomFields, "ADMIN", "Gestionar campos personalizados", "Manage custom fields"),

        new(AdminStatusConfig, "ADMIN", "Configurar pipeline de estatus", "Configure status pipeline"),

        new(CodCollect, "BILLING", "Cobrar COD en entrega", "Collect COD on delivery"),

        new(CodReconcile, "BILLING", "Reconciliar COD", "Reconcile COD"),

        new(CodRemit, "BILLING", "Generar remesas COD", "Generate COD remittances"),

        new(CodView, "BILLING", "Ver COD", "View COD"),

        new(RentalView, "RENTAL", "Ver equipos en alquiler", "View rental equipment"),

        new(RentalManage, "RENTAL", "Gestionar contratos de alquiler", "Manage rental contracts"),

        new(RentalMaintenance, "RENTAL", "Registrar mantenimiento de equipo", "Log equipment maintenance"),

        new(RentalBilling, "RENTAL", "Generar cargos de alquiler", "Generate rental charges"),

        new(PurchasingView, "BILLING", "Ver órdenes de compra", "View purchase orders"),

        new(PurchasingManage, "BILLING", "Crear y editar órdenes de compra", "Create and edit purchase orders"),

        new(WarehousesManage, "WAREHOUSE", "Almacenes: crear y editar (incluye muelles)", "Warehouses: create and edit (includes docks)"),

        new(BinsManage, "WAREHOUSE", "Posiciones: crear, editar y eliminar (incluye zonas)", "Bins: create, edit and remove (includes zones)"),

        new(DispatchAccountingManage, "BILLING", "Contabilización de despachos: generar, aceptar, cancelar y exportar", "Dispatch accounting: generate, accept, cancel and export"),

        new(SuppliersManage, "BILLING", "Proveedores: crear y editar", "Suppliers: create and edit"),

        new(PurchaseAccountingManage, "BILLING", "Contabilización de compras: generar, aceptar, cancelar y exportar", "Purchase accounting: generate, accept, cancel and export"),

        new(PurchasingReceive, "BILLING", "Recibir contra orden de compra", "Receive against purchase order"),

        new(PurchasingQuickBooks, "BILLING", "Compras: pasar órdenes de compra a QuickBooks", "Purchases: pass purchase orders to QuickBooks"),

        new(AnalyticsView, "ANALYTICS", "Ver vistas, indicadores y gráficos", "View reports, indicators & charts"),

        new(AnalyticsManage, "ANALYTICS", "Crear y editar vistas, indicadores y gráficos", "Create and edit reports, indicators & charts"),

        new(AnalyticsDates, "ANALYTICS", "Cambiar rango de fecha de indicadores/gráficos ajenos", "Change date range of others' indicators/charts"),

        new(ContactsManage, "ADMIN", "Gestionar contactos", "Manage contacts"),

        // Lote 2 — Clientes y contratos

        new(ClientsRead, "CLIENTS", "Ver clientes", "View clients"),

        new(ClientsCreate, "CLIENTS", "Crear clientes", "Create clients"),

        new(ClientsUpdate, "CLIENTS", "Editar clientes", "Edit clients"),

        new(LocationsRead, "CLIENTS", "Ver consignatarios", "View locations"),

        new(LocationsCreate, "CLIENTS", "Crear consignatarios", "Create locations"),

        new(LocationsUpdate, "CLIENTS", "Editar consignatarios", "Edit locations"),

        new(ContractsRead, "CLIENTS", "Ver contratos y tarifas", "View contracts & rates"),

        new(ContractsCreate, "CLIENTS", "Crear contratos", "Create contracts"),

        new(ContractsUpdate, "CLIENTS", "Editar contratos y tarifas", "Edit contracts & rates"),

        new(PortalUsersManage, "CLIENTS", "Administrar usuarios de portal del cliente", "Manage client portal users"),

        new(ClientMessagesReply, "CLIENTS", "Atender los mensajes de los clientes", "Handle client messages"),

        new(ClientMessagesManage, "CLIENTS", "Designar el equipo de servicio al cliente", "Manage the customer service team"),

        // Lote 3 — Órdenes de transporte (ajuste C: crédito excedido = aviso + autorización con permiso)

        new(OrdersCreditOverride, "ORDERS", "Autorizar envíos sobre el límite de crédito", "Authorize shipments over credit limit"),

        new(OrdersReopen, "ORDERS", "Reabrir envíos en estatus final", "Reopen shipments in a final status"),

        new(ClaimsView, "ORDERS", "Ver los faltantes y las reclamaciones", "View missing pieces and claims"),

        new(ClaimsManage, "ORDERS", "Marcar piezas como perdidas, reclamar y resolver reclamaciones", "Mark pieces as lost, claim and resolve claims"),

        new(OrdersReturn, "ORDERS", "Devolver envíos (crear el envío de vuelta)", "Return shipments (create the return shipment)"),

        new(OrdersDeliver, "ORDERS", "Registrar la entrega de un envío desde la web", "Register a shipment delivery from the web"),

        // Lote 4 — Flota, choferes y mantenimiento (flota separada de la compensación, R8)

        new(FleetView, "FLEET", "Ver flota y choferes", "View fleet & drivers"),

        new(DriverPayView, "BILLING", "Ver tarifas y viajes de choferes", "View driver rates & trips"),

        new(DriverPayManage, "BILLING", "Gestionar tarifas y viajes de choferes", "Manage driver rates & trips"),

        new(DriverPayApprove, "BILLING", "Aprobar liquidaciones a choferes", "Approve driver settlements"),

        new(DriverPayExport, "BILLING", "Exportar liquidaciones a choferes", "Export driver settlements"),

        // Lote 5 — Trips y rutas

        new(TripsView, "ORDERS", "Ver rutas y despacho", "View routes & dispatch"),

        new(TripsScan, "ORDERS", "Escanear salida (Outbound)", "Scan outbound"),

        // Lote 6 — Inventario y almacén

        new(InventoryView, "WAREHOUSE", "Ver inventario y almacén", "View inventory & warehouse"),

        new(InventoryManage, "WAREHOUSE", "Gestionar productos", "Manage products"),

        new(InventoryValue, "WAREHOUSE", "Ver el valor del inventario", "View inventory value"),

        new(InventoryAdjust, "WAREHOUSE", "Ajustar y transferir inventario", "Adjust & transfer inventory"),

        new(InventoryAdjustMulti, "WAREHOUSE", "Ajuste múltiple de inventario", "Multi-position inventory adjustment"),

        new(WarehouseManage, "WAREHOUSE", "Gestionar almacenes y tareas", "Manage warehouses & tasks"),

        // Lote 8A — App de almacén: aparatos de confianza y PIN

        new(DevicesManage, "SECURITY", "Gestionar aparatos y PIN", "Manage devices & PINs"),

        new(WarehouseCountCapture, "WAREHOUSE", "Capturar conteo (a ciegas)", "Capture count (blind)"),

        new(WarehouseDamage, "WAREHOUSE", "Reportar y resolver daños", "Report & resolve damage"),

        new(WarehouseTransfer, "WAREHOUSE", "Transferir inventario entre posiciones (aparato)", "Transfer stock between bins (device)"),

        new(WarehouseAdjust, "WAREHOUSE", "Ajustar la cantidad de una posición (aparato)", "Adjust a bin's quantity (device)"),

        new(WarehouseIssue, "WAREHOUSE", "Despacho manual (salida sin entrega)", "Manual issue (stock out without delivery)"),

        new(WarehousePickAny, "WAREHOUSE", "Despachar cualquier documento en el aparato (no solo los asignados)", "Dispatch any document on the device (not only assigned ones)"),

        new(WarehouseAppViewAll, "WAREHOUSE", "Ver todo en el aparato (también lo asignado a otras personas)", "See everything on the device (also what is assigned to others)"),

        new(WarehouseAppReassign, "WAREHOUSE", "Reasignar desde el aparato (exige ver todo)", "Reassign from the device (requires see-everything)"),

        // Lote F8a — Pulso del día (categoría PULSE)

        new(PulseIndicators, "PULSE", "Ver indicadores en el Pulso", "See indicators on the Pulse"),

        new(PulseCharts, "PULSE", "Ver gráficos en el Pulso", "See charts on the Pulse"),

        new(PulseWarehouse, "PULSE", "Ver el panel Almacén del Pulso", "See the Warehouse panel"),

        new(PulseActivity, "PULSE", "Ver Actividad reciente en el Pulso", "See Recent activity"),

        new(PulseOrganizeCompany, "PULSE", "Organizar el Pulso de la compañía", "Organize the company Pulse"),

        // Lote 88 (P12) — los dos ríos del Pulso

        new(PulseOrders, "PULSE", "Ver el río Paquetes en la calle del Pulso", "See the Packages on the street river"),

        new(PulseCod, "PULSE", "Ver el río Dinero COD del Pulso", "See the COD money river"),

        // Lote 14 — "Necesita tu atención" (D6)

        new(PulseAttention, "PULSE", "Ver la sección Necesita tu atención del Pulso", "See the Needs your attention section"),

        // Lote 27 — Rentas (R1)

        new(RentalExtend, "RENTAL", "Extender rentas", "Extend rentals"),

        new(RentalReturn, "RENTAL", "Registrar devoluciones de renta", "Register rental returns"),

        // Lote 39 — ver precios de las órdenes (2026-10-12)

        new(OrdersViewPrice, "ORDERS", "Ver precios de los envíos", "View shipment prices"),

        // Lote 43 — impresoras y plantillas de label (2026-10-12, F-G1)

        new(PrintersManage, "ADMIN", "Gestionar impresoras y plantillas de label", "Manage printers & label templates"),

        new(JobsManage, "ADMIN", "Gestionar los trabajos programados", "Manage scheduled jobs"),

        new(IntegrationsView, "ADMIN", "Ver las integraciones y su historial", "View integrations and their history"),

        new(IntegrationsCreate, "ADMIN", "Crear integraciones (base; además el permiso de cada familia)", "Create integrations (base; plus each family's permission)"),

        new(IntegrationsCreateTransport, "ADMIN", "Crear integraciones de transporte (envíos, tracking, facturas, consignatarios, perfil)", "Create transport integrations (shipments, tracking, invoices, consignees, profile)"),

        new(IntegrationsCreateWarehouse, "ADMIN", "Crear integraciones de almacén (inventario, productos, recibo, despacho, ajustes, transferencias, órdenes de compra y venta)", "Create warehouse integrations (inventory, products, receiving, dispatch, adjustments, transfers, purchase and sales orders)"),

        new(IntegrationsCreateFiles, "ADMIN", "Crear integraciones por archivo (carpeta, SFTP, correo)", "Create file integrations (folder, SFTP, email)"),

        new(IntegrationsManage, "ADMIN", "Administrar integraciones (editar, apagar, correr ahora)", "Manage integrations (edit, turn off, run now)"),

        new(IntegrationsInbox, "ADMIN", "Trabajar la bandeja de las integraciones (corregir, reprocesar, descartar)", "Work the integrations inbox (fix, reprocess, discard)"),

        // Lote 227 — pedido de vendedores: compañías enlazadas
        new(IntercompanyView, "ADMIN", "Compañías enlazadas: ver los enlaces y sus entregas", "Linked companies: see the links and their deliveries"),

        new(IntercompanyManage, "ADMIN", "Compañías enlazadas: proponer, aceptar, rechazar y terminar enlaces", "Linked companies: propose, accept, reject and end links"),

        new(NotificationsManage, "ADMIN", "Gestionar las reglas de aviso", "Manage notification rules"),

        new(NotificationsSend, "ADMIN", "Enviar avisos a otras personas", "Send notices to other people"),

        new(MessagesUse, "ADMIN", "Usar la mensajería interna", "Use internal messaging"),

        new(TaxManage, "BILLING", "Administrar impuestos (tasas, exenciones)", "Manage taxes (rates, exemptions)"),

        new(SalesView, "BILLING", "Ver órdenes de venta", "View sales orders"),

        new(SalesCreate, "BILLING", "Crear, editar y solicitar órdenes de venta", "Create, edit and request sales orders"),

        new(SalesCancel, "BILLING", "Cancelar órdenes de venta", "Cancel sales orders"),

        new(SalesPrice, "BILLING", "Cambiar el precio en las órdenes de venta", "Change the price on sales orders"),

        new(SalesBackorder, "BILLING", "Surtir y cerrar backorders", "Fulfill and close backorders"),

        new(SalesReturn, "BILLING", "Pedir devoluciones de venta", "Request sales returns"),

        new(SalesReturnAuthorize, "BILLING", "Autorizar devoluciones de venta", "Authorize sales returns"),

        new(SalesPricelist, "BILLING", "Listas de precios y ofertas: crearlas y cambiarlas", "Price lists and offers: create and change them"),

        // Lote 222 — pedido de vendedores: cliente prospecto y panel Ventas del Pulso
        new(SalesApproveClient, "BILLING", "Aprobar o rechazar clientes nuevos (prospectos)", "Approve or reject new clients (prospects)"),

        new(ClientsCreateBasic, "CLIENTS", "Alta mínima de clientes desde el pedido (nacen prospecto)", "Quick client sign-up from an order (born as prospect)"),

        new(PulseSales, "PULSE", "Ver el panel Ventas del Pulso", "See the Sales panel"),

        // Lote 225 — pedido de vendedores: QuickBooks
        new(SalesQuickBooksView, "BILLING", "QuickBooks: ver las facturas por pasar", "QuickBooks: see the invoices to pass"),

        new(SalesQuickBooksMark, "BILLING", "QuickBooks: marcar facturas como ya pasadas", "QuickBooks: mark invoices as passed"),

        new(SalesQuickBooksExport, "BILLING", "QuickBooks: exportar el archivo y confirmar lo importado", "QuickBooks: export the file and confirm what was imported"),

        // Lote 238 — análisis de ventas
        new(SalesAnalysisView, "BILLING", "Análisis de ventas: ver", "Sales analysis: view"),

        new(SalesAnalysisManage, "BILLING", "Análisis de ventas: rutas, representantes, cuotas, líneas e importar el historial", "Sales analysis: routes, reps, quotas, lines and history import"),

        // Lote 245 — cadenas de clientes
        new(SalesChain, "BILLING", "Cadenas de clientes: crear, editar, asignar clientes y alta masiva", "Client chains: create, edit, assign clients and bulk assign"),

        // Lote 249 — modificaciones de órdenes de venta
        new(SalesModify, "BILLING", "Modificar órdenes de venta ya solicitadas (con quién autorizó y cómo)", "Modify requested sales orders (with who authorized and how)"),

        new(SalesTax, "BILLING", "Cambiar el impuesto de una línea de venta (con motivo)", "Change the tax of a sales line (with a reason)"),

        new(SalesModifyApprove, "BILLING", "Dar la segunda aprobación a modificaciones de órdenes de venta", "Give the second approval to sales order changes"),

        new(WarehouseReopenPack, "WAREHOUSE", "Reabrir un empaque (anula su envío en la etapa inicial)", "Reopen a pack (voids its shipment in the initial stage)"),

        // Lote 256 — ruta del vendedor en campo
        new(SalesFieldTrack, "BILLING", "Registrar la ruta de visitas desde la app", "Record the visit route from the app"),

        // Lote 257 — cuentas por cobrar y morosidad
        new(SalesReceivablesImport, "BILLING", "Importar el reporte de cobros de QuickBooks y enlazar sus nombres", "Import the QuickBooks collections report and link its names"),
        new(OrdersOverdueOverride, "BILLING", "Autorizar órdenes de venta a clientes con facturas vencidas", "Authorize sales orders for clients with overdue invoices"),

        // Lote 260 — forma de pago más flexible que la del cliente
        new(SalesPaymentLoosen, "BILLING", "Cambiar términos de pago", "Change payment terms"),   // Lote 271: solo cambia la etiqueta visible (el código sigue igual)
        new(SalesPaymentApprove, "BILLING", "Aprobar cambios de término de pago", "Approve payment term changes"),   // 2026-12-15: la solicitud PAYMENT_TERM

        // Lote 266 — pedido de venta sin conexión
        new(SalesOffline, "BILLING", "Tomar pedidos sin conexión", "Take orders offline"),

        // 2026-12-15 — el vendedor solo ve sus ventas; con esto se ven las de todos
        new(SalesViewAll, "BILLING", "Ver las ventas de todos los vendedores", "View the sales of all sellers"),

        // 2026-12-30 — la orden de otro vendedor solo la edita quien tiene esto, firmando con su contraseña
        new(SalesEditOthers, "BILLING", "Editar órdenes de otro vendedor", "Edit other sellers' orders"),

        // 2026-12-15 — informe diario de visitas: el supervisor revisa y reabre
        new(SalesVisitReportReview, "BILLING", "Revisar informes de visitas", "Review visit reports"),

        // Lote 269 — fecha del documento en el recibo
        new(WarehouseReceiveBackdate, "WAREHOUSE", "Recibir con fecha anterior al límite", "Receive with a date before the limit"),

        new(ExitNoticeCreate, "WAREHOUSE", "Crear, modificar y cancelar avisos de salida y atender su pendiente", "Create, edit and cancel exit notices and handle their backorder"),

    };



    /// <summary>

    /// El catálogo en orden de aparición (la pantalla de roles agrupa por categoría en este orden): primero «Acceso al menú» (<see cref="MenuPermissions.Items"/>, 44 permisos en el orden del menú) y

    /// después los demás por recurso. Los 16 permisos de acceso que ya existían se mueven a la categoría MENU (conservan su código).

    /// </summary>

    public static readonly IReadOnlyList<PermissionDef> All = MenuPermissions.Items

        .Concat(AllByResource.Where(p => !MenuPermissions.Items.Any(m => string.Equals(m.Code, p.Code, StringComparison.OrdinalIgnoreCase))))

        .ToList();



    /// <summary>

    /// Permisos implícitos (Lote 8A): tener la llave de la izquierda da también las de la derecha en los permisos efectivos

    /// (PermissionService). warehouse.count (contar en modo informado y reconciliar) incluye capturar a ciegas, para que los

    /// roles propios que ya cuentan con warehouse.count no pierdan la captura al separarse el permiso.

    /// </summary>

    public static readonly IReadOnlyDictionary<string, string[]> Implied = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)

    {

        [WarehouseCount] = new[] { WarehouseCountCapture },

        [InventoryAdjust] = new[] { WarehouseTransfer },   // 2026-10-10: quien ya ajusta inventario puede transferir

        [IntercompanyManage] = new[] { IntercompanyView },   // Lote 227: quien administra los enlaces los ve

        [SalesEditOthers] = new[] { SalesViewAll },   // 2026-12-30: para editar la orden de otro vendedor hay que verla

    };



    /// <summary>Agrega al conjunto los permisos implícitos de los que ya contiene (lógica pura, probada con xunit).</summary>

    public static void ExpandImplied(ISet<string> codes)

    {

        // hasta que no se agregue nada: editar ⇒ ver (acceso al menú) ⇒ leer los datos (Lote 152)

        bool grew;

        do

        {

            grew = false;

            foreach (var rules in new[] { Implied, MenuPermissions.EditImplies, MenuPermissions.ViewImplies })

                foreach (var (code, implied) in rules)

                    if (codes.Contains(code))

                        foreach (var i in implied)

                            grew |= codes.Add(i);

        } while (grew);

    }



    /// <summary>

    /// Permiso de lectura de la entidad dueña en las rutas polimórficas (contactos, historial de estatus, valores de campos

    /// personalizados). Sin entrada (hoy USER) se conserva "cualquier autenticado" hasta que su lote la registre.

    /// </summary>

    public static readonly IReadOnlyDictionary<string, string> OwnerReadPermission = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)

    {

        [EntityTypes.Client] = ClientsRead,

        [EntityTypes.ClientContact] = ClientsRead,

        [EntityTypes.Location] = LocationsRead,

        [EntityTypes.Contract] = ContractsRead,

        [EntityTypes.PortalUser] = PortalUsersManage,

        // Lote 3

        [EntityTypes.TransportOrder] = OrdersView,

        [EntityTypes.OrderCod] = OrdersView,

        [EntityTypes.OrderStop] = OrdersView,

        [EntityTypes.ImportBatch] = OrdersView,

        [EntityTypes.ImportTemplate] = OrdersEdit,

        // Lote 4 — flota con fleet.view; compensación con driverpay.view

        [EntityTypes.Vehicle] = FleetView,

        [EntityTypes.Driver] = FleetView,

        [EntityTypes.DispatchZone] = FleetView,

        [EntityTypes.MaintenanceSchedule] = FleetView,

        [EntityTypes.WorkOrder] = FleetView,

        [EntityTypes.FuelLog] = FleetView,

        [EntityTypes.FleetDocument] = FleetView,

        [EntityTypes.DriverRate] = DriverPayView,

        [EntityTypes.DriverTrip] = DriverPayView,

        // Lote 5 — rutas

        [EntityTypes.Trip] = TripsView,

        [EntityTypes.Route] = TripsView,

        [EntityTypes.RouteStop] = TripsView,

        [EntityTypes.OptimizationRun] = TripsView,

        // Lote 6 — inventario y almacén con inventory.view; compras con purchasing.view

        [EntityTypes.Warehouse] = InventoryView,

        [EntityTypes.WarehouseDock] = InventoryView,
        [EntityTypes.WarehouseZone] = InventoryView,
        [EntityTypes.WarehouseBin] = InventoryView,

        [EntityTypes.Product] = InventoryView,

        [EntityTypes.InventorySerial] = InventoryView,

        [EntityTypes.Receipt] = InventoryView,

        [EntityTypes.Asn] = InventoryView,

        [EntityTypes.WarehouseTask] = InventoryView,

        [EntityTypes.CycleCount] = InventoryView,

        [EntityTypes.MultiAdjustment] = InventoryView,

        [EntityTypes.PickBatch] = InventoryView,

        [EntityTypes.DockAppointment] = InventoryView,

        [EntityTypes.CrossDockPlan] = InventoryView,

        [EntityTypes.CrossDockAllocation] = InventoryView,

        // Sin escritura de dueño (resolver cerrado): la lectura polimórfica (campos personalizados, contactos) exige inventory.view.

        [EntityTypes.StockBalance] = InventoryView,

        [EntityTypes.InventoryTransaction] = InventoryView,

        [EntityTypes.ReceiptLine] = InventoryView,

        // Lote 7A: la categoría de producto tiene EntityType propio (auditoría); sin campos personalizados (resolver cerrado).

        [EntityTypes.ProductCategory] = InventoryView,

        // Lote 8A: aparato de almacén (solo auditoría; resolver cerrado): sin devices.manage → 403, con él → 404.

        [EntityTypes.UserDevice] = DevicesManage,

        [EntityTypes.PurchaseOrder] = PurchasingView,

        [EntityTypes.Supplier] = PurchasingView,

        // Lote 14: descuadre Kárdex ↔ saldo (lo ve quien ve inventario, D5); sin escritura de dueño (resolver cerrado).

        [EntityTypes.InventoryDiscrepancy] = InventoryView,

        // Lote 27 (Rentas): renta, devolución de renta y proceso del equipo devuelto con rental.view.

        [EntityTypes.Rental] = RentalView,

        [EntityTypes.RentalReturn] = RentalView,

        [EntityTypes.RentalProcess] = RentalView,

    };



    /// <summary>

    /// Lote F8a (§2.2 del plan): permiso de lectura de las fuentes de datos de Análisis que no son dueñas de rutas polimórficas

    /// (no están en <see cref="OwnerReadPermission"/>): la bitácora y los eventos de seguridad exigen admin.audit (como la

    /// auditoría) y el directorio de usuarios admin.users. Solo lo usa Análisis (indicadores, gráficos y Pulso).

    /// </summary>

    public static readonly IReadOnlyDictionary<string, string> DataSourceExtraReadPermission = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)

    {

        [EntityTypes.AuditLog] = AdminAudit,

        [EntityTypes.SecurityEvent] = AdminAudit,

        [EntityTypes.User] = AdminUsers,

        // Lote 67 (P4 S4): análisis de órdenes de venta con sales.view

        [Sales.SalesCodes.EntityType] = SalesView,

        [EntityTypes.SalesOrderLine] = SalesView,
        // menores 2026-10-21: análisis de avisos de salida con inventory.view (como su lectura en el API)
        [ExitNotices.ExitNoticeCodes.EntityType] = InventoryView,

        // Lote 90 (P12): el historial diario de indicadores se lee con analytics.view

        [Analytics.KpiCodes.DataSource] = AnalyticsView,

        // Lote 91 (P12): cobros COD y facturas

        [Analytics.FinanceAnalyticsRules.CodSource] = CodView,

        [Analytics.FinanceAnalyticsRules.InvoiceSource] = BillingView,

        // Lote 224: lo vendido (órdenes y pagos de consignación) con sales.view, como las órdenes de venta

        [Analytics.FinanceAnalyticsRules.SalesRevenueSource] = SalesView,

        // Lote 238: líneas de venta para análisis (historial importado + facturas) con sales.analysis.view

        [Sales.SalesAnalysisCodes.DataSourceKey] = SalesAnalysisView,

        // Lote 244: rutas de venta y personas de la ruta (titular y apoyo) con sales.analysis.view

        [Sales.SalesRouteCodes.RouteDataSourceKey] = SalesAnalysisView,

        [Sales.SalesRouteCodes.AssignmentDataSourceKey] = SalesAnalysisView,

        // Lote 245: cadenas de clientes con clients.read (como sus clientes)

        [Clients.ClientChainCodes.DataSourceKey] = ClientsRead,

        // Lote 247: precios especiales (listas dedicadas de cliente o cadena) con sales.view, como las órdenes de venta

        [Sales.SpecialPriceCodes.DataSourceKey] = SalesView,

        // Lote 248: documentos del cliente con su vigencia con clients.read (como la lista «Documentos por vencer»)

        [Clients.ClientDocumentCodes.EntityType] = ClientsRead,

        // Lote 249: modificaciones de órdenes de venta con sales.view, como las órdenes de venta (= SalesChangeCodes.EntityType)
        ["SALES_ORDER_CHANGE"] = SalesView,

    };



    /// <summary>

    /// Permiso de lectura de una fuente de datos por su EntityType (Lote F8a, §2.2 regla 3): el de <see cref="OwnerReadPermission"/>

    /// o, si no está, el de <see cref="DataSourceExtraReadPermission"/>; null = sin requisito (la fuente se trata como visible).

    /// </summary>

    public static string? DataSourceReadPermission(string? entityTypeCode)

    {

        if (string.IsNullOrWhiteSpace(entityTypeCode)) return null;

        if (OwnerReadPermission.TryGetValue(entityTypeCode, out var owner)) return owner;

        return DataSourceExtraReadPermission.TryGetValue(entityTypeCode, out var extra) ? extra : null;

    }



    /// <summary>Permiso de escritura del módulo dueño para poner valores de campos personalizados en un registro.</summary>

    public static readonly IReadOnlyDictionary<string, string> OwnerWritePermission = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)

    {

        [EntityTypes.Client] = ClientsUpdate,

        [EntityTypes.ClientContact] = ClientsUpdate,

        [EntityTypes.Location] = LocationsUpdate,

        [EntityTypes.Contract] = ContractsUpdate,

        [EntityTypes.PortalUser] = PortalUsersManage,

        // Lote 3

        [EntityTypes.TransportOrder] = OrdersEdit,

        [EntityTypes.OrderCod] = OrdersEdit,

        [EntityTypes.OrderStop] = OrdersEdit,

        [EntityTypes.ImportBatch] = OrdersEdit,

        [EntityTypes.ImportTemplate] = OrdersEdit,

        // Lote 4

        [EntityTypes.Vehicle] = FleetManage,

        [EntityTypes.Driver] = FleetManage,

        [EntityTypes.DispatchZone] = FleetManage,

        [EntityTypes.FleetDocument] = FleetManage,

        [EntityTypes.MaintenanceSchedule] = FleetMaintenance,

        [EntityTypes.WorkOrder] = FleetMaintenance,

        [EntityTypes.FuelLog] = FleetMaintenance,

        [EntityTypes.DriverRate] = DriverPayManage,

        [EntityTypes.DriverTrip] = DriverPayManage,

        // Lote 5 — rutas (OPTIMIZATION_RUN es bitácora: solo lectura)

        [EntityTypes.Trip] = TripsPlan,

        [EntityTypes.Route] = TripsPlan,

        [EntityTypes.RouteStop] = TripsPlan,

        // Lote 6 — INVENTORY_SERIAL, WAREHOUSE_TASK y CROSSDOCK_ALLOCATION sin escritura de dueño (resolver cerrado)

        [EntityTypes.Warehouse] = WarehouseManage,

        [EntityTypes.WarehouseDock] = WarehouseManage,
        [EntityTypes.WarehouseZone] = WarehouseManage,
        [EntityTypes.WarehouseBin] = WarehouseManage,

        [EntityTypes.Product] = InventoryManage,

        [EntityTypes.ProductCategory] = InventoryManage,

        [EntityTypes.UserDevice] = DevicesManage,

        [EntityTypes.Receipt] = WarehouseReceive,

        [EntityTypes.Asn] = WarehouseReceive,

        [EntityTypes.CycleCount] = WarehouseCount,

        [EntityTypes.PickBatch] = WarehousePick,

        [EntityTypes.DockAppointment] = WarehouseCrossdock,

        [EntityTypes.CrossDockPlan] = WarehouseCrossdock,

        [EntityTypes.PurchaseOrder] = PurchasingManage,

        [EntityTypes.Supplier] = PurchasingManage,

        // Lote 27 (Rentas): la renta con rental.manage, la devolución con rental.return y el proceso con rental.maintenance.

        [EntityTypes.Rental] = RentalManage,

        [EntityTypes.RentalReturn] = RentalReturn,

        [EntityTypes.RentalProcess] = RentalMaintenance,

    };



    /// <summary>Plantillas de rol de sistema (TenantId NULL) y sus permisos por defecto — clonables al aprovisionar.</summary>

    /// <summary>Lote 53: a cada plantilla se le suma <see cref="MessagesUse"/> (todos los roles se pueden escribir).</summary>

    private static IReadOnlyDictionary<string, string[]> WithMessaging(Dictionary<string, string[]> templates)

        => templates.ToDictionary(kv => kv.Key, kv => WithMenuAccess(kv.Value.Contains(MessagesUse) ? kv.Value : kv.Value.Append(MessagesUse).ToArray()));



    /// <summary>Lote 152: a cada plantilla se le suman los permisos de acceso al menú que reemplazan a los que ya tenía (<see cref="MenuPermissions.Grants"/>) y pulse.view (todos los roles).</summary>

    private static string[] WithMenuAccess(string[] codes)

    {

        var set = new HashSet<string>(codes, StringComparer.OrdinalIgnoreCase) { MenuPermissions.PulseView };

        foreach (var (old, news) in MenuPermissions.Grants)

            if (codes.Contains(old, StringComparer.OrdinalIgnoreCase))

                foreach (var n in news) set.Add(n);

        return set.ToArray();

    }



    public static readonly IReadOnlyDictionary<string, string[]> RoleTemplates = WithMessaging(new Dictionary<string, string[]>

    {

        ["TenantAdmin"] = All.Select(p => p.Code).ToArray(),

        ["Dispatcher"] = new[] { OrdersView, OrdersCreate, MobileUse, OrdersEdit, OrdersCancel, TripsPlan, TripsDispatch, TripsClose, TripsOptimize, AnalyticsView, ClientsRead, LocationsRead, LocationsCreate, FleetView, TripsView, TripsScan,

            PulseIndicators, PulseCharts, PulseActivity,   // Lote F8a

            PulseOrders },   // Lote 88: el río Paquetes en la calle

        ["Billing"] = new[] { OrdersView, BillingView, BillingCredit, BillingGenerate, BillingApprove, BillingExport, CodView, CodReconcile, CodRemit, RentalBilling, RentalView, PurchasingView, PurchasingManage, SuppliersManage, PurchaseAccountingManage, DispatchAccountingManage,
            PurchasingQuickBooks,   // Lote 246: Facturación pasa las órdenes de compra a QuickBooks
            AnalyticsView, ClientsRead, ContractsRead, OrdersCreditOverride, DriverPayView, InventoryView, InventoryValue,
            OrdersOverdueOverride,   // Lote 257: quien autoriza el crédito también autoriza el vencido

            PulseIndicators, PulseCharts, PulseActivity,   // Lote F8a

            PulseAttention,   // Lote 14 (D6): la ve quien ve inventario

            PulseOrders, PulseCod,   // Lote 88: los dos ríos

            OrdersViewPrice },   // Lote 39: Facturación ve los precios de las órdenes

        // 2026-10-01 (Luis), como lo dejó en Advance Logistics: sin cod.reconcile, sin rutas (trips.*) ni compras (purchasing.*;

        // no recibe contra órdenes de compra) y con ajustar/administrar inventario y administrar almacenes.

        ["WarehouseOperator"] = new[] { MobileUse, WarehouseReceive, WarehousePick, WarehousePickAny, WarehouseCount, WarehouseCountCapture, WarehouseDamage, WarehouseTransfer, WarehouseIssue, WarehouseCrossdock, RentalView, RentalManage, RentalMaintenance, InventoryView,

            InventoryAdjust, InventoryManage, WarehouseManage,
            WarehouseReceiveBackdate,   // Lote 269: administra almacenes, así que puede fechar un recibo antes del límite de la compañía

            // AnalyticsView: decisión de Luis (Lote F8a) — sin él, la política de /analytics/activity bloquea a este

            // rol antes de llegar al servicio, y no vería "Actividad reciente" en su Pulso pese a tener pulse.activity.

            // El filtro por fuente de datos (§2.2) y el de módulo del servicio lo siguen acotando a WAREHOUSE.

            AnalyticsView, PulseWarehouse, PulseIndicators, PulseCharts, PulseActivity,   // Lote F8a

            PulseAttention,   // Lote 14 (D6)

            RentalExtend, RentalReturn,   // Lote 27 (Rentas R1)

            SalesView, SalesBackorder,   // Lote 57: ve las órdenes de venta y surte los backorders
            SalesViewAll,   // 2026-12-15: el almacén despacha las órdenes de todos los vendedores

            ExitNoticeCreate },   // Lote 143: avisos de salida

        // Lote 57: quien arma las ventas (sin precio ni backorder: eso lo da el administrador)

        ["Sales"] = new[] { MobileUse, SalesView, SalesCreate, SalesCancel, SalesReturn, InventoryView, ClientsRead,
            ClientsCreateBasic, PulseSales,   // Lote 222: el vendedor da de alta al cliente nuevo desde el pedido (nace prospecto) y ve el panel Ventas
            SalesFieldTrack,   // Lote 256: registra su ruta de visitas desde la app
            SalesOffline,   // Lote 266: toma pedidos sin conexión en la app
            LocationsRead },   // Lote 273: ve los consignatarios del cliente para escoger a dónde se entrega el pedido (sin esto solo podía marcarlo «recogido»)

        // Lote 222 (pedido de vendedores): el supervisor de ventas fija las listas de precios y aprueba o rechaza los clientes nuevos;
        // la oficina de ventas captura pedidos (los permisos de QuickBooks y de consignación los suma su propio lote).
        ["SalesSupervisor"] = new[] { MobileUse, SalesPricelist, SalesApproveClient, SalesView, ClientsRead, ClientsUpdate, PulseSales,
            SalesCreate,   // Lote 271 (pedido de Luis): todos los vendedores crean pedidos y los toman sin conexión (sales.create + sales.offline)
            LocationsRead,   // Lote 273: consignatarios del cliente (a dónde se entrega el pedido)
            SalesAnalysisView, SalesAnalysisManage,   // Lote 238: ve y administra el análisis de ventas (rutas, representantes, cuotas)
            SalesChain,   // Lote 245: administra las cadenas de clientes
            SalesModify, SalesTax, SalesModifyApprove,   // Lote 249: modifica órdenes ya solicitadas, cambia el IVU de una línea y da la segunda aprobación
            SalesFieldTrack,   // Lote 256: también sale a campo con la ruta de visitas
            SalesReceivablesImport,   // Lote 257: importa el reporte de cobros de QuickBooks (administra el análisis de ventas)
            SalesPaymentLoosen,   // Lote 260: autoriza una forma de pago más flexible que la del cliente (con motivo)
            SalesPaymentApprove,   // 2026-12-15: aprueba el cambio de término de pago que pide un vendedor
            SalesViewAll,   // 2026-12-15: ve las ventas de todos los vendedores
            SalesVisitReportReview,   // 2026-12-15: revisa los informes diarios de visitas (y le llega el aviso al someter)
            SalesOffline },   // Lote 266: pedidos sin conexión (DECISIÓN D3; sirve junto con sales.create)

        ["SalesOffice"] = new[] { MobileUse, SalesView, SalesCreate, PulseSales, LocationsRead,   // Lote 273: consignatarios del cliente
            SalesQuickBooksView, SalesQuickBooksMark, SalesQuickBooksExport,   // Lote 225: la oficina pasa las facturas a QuickBooks
            BillingConsignmentPay,   // Lote 224: y registra los pagos de consignación
            SalesAnalysisView,   // Lote 238: ve el análisis de ventas
            SalesModify,   // Lote 249: modifica órdenes ya solicitadas (con quién autorizó y cómo)
            SalesPaymentApprove,   // 2026-12-15: aprueba el cambio de término de pago que pide un vendedor
            SalesFieldTrack,   // Lote 256: captura ventas (sales.create), así que también puede registrar su ruta de visitas
            SalesViewAll,   // 2026-12-15: ve las ventas de todos los vendedores
            SalesEditOthers,   // 2026-12-30: edita la orden de otro vendedor firmando con su contraseña (el supervisor no lo trae por omisión)
            SalesVisitReportReview,   // 2026-12-15: revisa los informes diarios de visitas
            SalesOffline },   // Lote 266: toma pedidos sin conexión en la app

        // Lote 104: el rol «Servicio al cliente» atiende los mensajes de los clientes (si un cliente no tiene equipo designado, lo atiende quien tenga ClientMessagesReply)

        ["CustomerService"] = new[] { ClientMessagesReply, ClientsRead, OrdersView, LocationsRead, ContractsRead },

        ["Driver"] = new[] { OrdersView, CodCollect, DriverAppUse, MobileUse },

        ["ReadOnly"] = new[] { OrdersView, CodView, AnalyticsView, ClientsRead, LocationsRead, ContractsRead, FleetView, TripsView, InventoryView,

            PulseIndicators, PulseCharts, PulseActivity,   // Lote F8a

            PulseAttention,   // Lote 14 (D6)

            PulseOrders, PulseCod },   // Lote 88: los dos ríos

    });



    /// <summary>

    /// Códigos que un rol clonado de un tenant debe recibir al actualizar la plataforma (Lote 2, PermissionSeeder):

    /// los de la plantilla del mismo nombre que sean nuevos en esta corrida y que el rol todavía no tenga.

    /// Lista vacía si el nombre no es una plantilla. Solo agrega, nunca quita (lógica pura, probada con xunit).

    /// </summary>

    public static IReadOnlyList<string> CodesToPropagate(string roleName, IReadOnlySet<string> newCodes, IReadOnlySet<string> assignedCodes)

    {

        if (string.IsNullOrEmpty(roleName) || !RoleTemplates.TryGetValue(roleName, out var template)) return Array.Empty<string>();

        return template.Where(c => newCodes.Contains(c) && !assignedCodes.Contains(c)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();

    }



    public static readonly IReadOnlyDictionary<string, (string Es, string En)> RoleTemplateLabels = new Dictionary<string, (string, string)>

    {

        ["TenantAdmin"] = ("Admin de compañía", "Tenant admin"),

        ["Dispatcher"] = ("Despachador", "Dispatcher"),

        ["Billing"] = ("Facturación", "Billing"),

        ["Sales"] = ("Ventas", "Sales"),

        ["SalesSupervisor"] = ("Supervisor de ventas", "Sales supervisor"),   // Lote 222

        ["SalesOffice"] = ("Oficina de ventas", "Sales office"),   // Lote 222

        ["WarehouseOperator"] = ("Operador de almacén", "Warehouse operator"),

        ["CustomerService"] = ("Servicio al cliente", "Customer service"),

        ["Driver"] = ("Chofer", "Driver"),

        ["ReadOnly"] = ("Solo lectura", "Read only"),

    };

}

