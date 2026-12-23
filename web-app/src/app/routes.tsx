// Rutas de la aplicación. Una ruta por pantalla, con carga diferida: `lazy(() => import('../features/<modulo>/<Pantalla>'))`
// (la pantalla exporta `default`). `perm` y `module` usan los códigos exactos del API; `nav` la pone en el menú lateral.
// Para agregar una pantalla: añade una entrada a `appRoutes` (internas, dentro del shell) o `publicRoutes` (sin sesión).
// El menú es el de la maqueta completo (7 grupos, 41 ítems + Rentas del Lote F17, `nav.order` = posición en la maqueta × 10). Un ítem cuya
// pantalla aún no existe se declara con `pending({...})` (pantalla `Placeholder` con su título y subtítulo): al llegar
// la pantalla real se cambia `pending({ ... })` por `{ ..., element: lazy(...) }` sin tocar ruta, permiso, módulo ni orden.
import { lazy, type ComponentType } from 'react'
import { Navigate, useLocation, useParams, type Params } from 'react-router-dom'
import { ForbiddenScreen, ModuleOffScreen } from '../kernel/access/AccessScreens'
import { ModuleKeys } from '../kernel/access/modules'
import { NAV_GROUPS, type NavEntry } from './navigation'
import Placeholder from './Placeholder'

export interface AppRoute {
  path: string
  element: ComponentType
  /** Permiso exigido (sin él: pantalla 'Sin permiso'). `a|b` = cualquiera de los dos, como el API. */
  perm?: string
  /** Módulo exigido (apagado: pantalla 'Módulo apagado'). */
  module?: string
  /** Entrada del menú lateral; sin `nav` la ruta existe pero no aparece en el menú. */
  nav?: NavEntry
  /** true = la pantalla todavía es `Placeholder` (llega en un lote posterior). */
  pending?: boolean
}

/** Ruta de un ítem del menú cuya pantalla llega en un lote posterior: `Placeholder` con el título y subtítulo del ítem. */
export function pending(route: Omit<AppRoute, 'element' | 'pending'> & { nav: NavEntry }): AppRoute {
  const { key, group } = route.nav
  const GroupIcon = NAV_GROUPS.find((g) => g.key === group)?.icon
  function PendingScreen() {
    return <Placeholder navKey={key} icon={GroupIcon ? <GroupIcon /> : undefined} />
  }
  return { ...route, element: PendingScreen, pending: true }
}

/** Ruta que ya no es pantalla propia: lleva (sin dejar historial) a donde vive ahora; la guarda es la del destino. */
export function redirectTo(to: string): ComponentType {
  function Redirect() {
    return <Navigate to={to} replace />
  }
  return Redirect
}

/**
 * Como `redirectTo`, pero conserva la consulta (`?…`) de la dirección anterior; `mapSearch` la ajusta (p. ej. renombrar la
 * pestaña). Para direcciones viejas que aún traen filtros en la URL (enlaces guardados o de otra pantalla).
 */
export function redirectKeepingQuery(pathname: string, mapSearch?: (params: URLSearchParams) => URLSearchParams): ComponentType {
  function Redirect() {
    const { search } = useLocation()
    const params = new URLSearchParams(search)
    const query = (mapSearch ? mapSearch(params) : params).toString()
    return <Navigate to={query ? `${pathname}?${query}` : pathname} replace />
  }
  return Redirect
}

/**
 * Como `redirectKeepingQuery`, pero la consulta nueva se arma también con los parámetros de la RUTA anterior
 * (`:publicId`…): `mapSearch(consulta, parámetros)` es lógica pura. Para fichas que dejaron de ser pantalla propia y
 * ahora se eligen en una lista con un parámetro (p. ej. `/warehouse/receipts/:publicId` → `/warehouse/receipts?receipt=`).
 * Conserva el `#hash`.
 */
export function redirectWithParams(
  pathname: string,
  mapSearch: (search: URLSearchParams, params: Readonly<Params<string>>) => URLSearchParams,
): ComponentType {
  function Redirect() {
    const params = useParams()
    const { search, hash } = useLocation()
    const query = mapSearch(new URLSearchParams(search), params).toString()
    return <Navigate to={`${pathname}${query ? `?${query}` : ''}${hash}`} replace />
  }
  return Redirect
}

/**
 * Lote 13: `/warehouse/receipts/:publicId` (ficha propia del recibo) → `/warehouse/receipts?receipt=<publicId>` (el recibo
 * elegido en el maestro-detalle de la lista). `receipt` va primero; los demás parámetros se conservan (un `receipt`
 * anterior lo reemplaza el de la ruta). Sin `publicId`, la consulta queda igual.
 */
export function legacyReceiptSearch(search: URLSearchParams, params: Readonly<Params<string>>): URLSearchParams {
  const publicId = params.publicId
  if (!publicId) return new URLSearchParams(search)
  const next = new URLSearchParams({ receipt: publicId })
  search.forEach((value, key) => {
    if (key !== 'receipt') next.append(key, value)
  })
  return next
}

/**
 * Lote 14 (P8): `/warehouse/cycle-counts/:id` (ficha propia del conteo, borrada) → `/warehouse/cycle-counts?count=<id>` (el
 * conteo elegido en el panel derecho de la lista). `count` va primero; los demás parámetros se conservan (un `count` anterior
 * lo reemplaza el de la ruta). Sin `id`, la consulta queda igual.
 */
export function legacyCountSearch(search: URLSearchParams, params: Readonly<Params<string>>): URLSearchParams {
  const id = params.id
  if (!id) return new URLSearchParams(search)
  const next = new URLSearchParams({ count: id })
  search.forEach((value, key) => {
    if (key !== 'count') next.append(key, value)
  })
  return next
}

/**
 * `/warehouse/inventory` (antes 'Inventario', con Saldos como primera pestaña) → `/warehouse/kardex` (Kárdex primero):
 * sin `tab` era Saldos (`tab=balances`); `tab=kardex` pasa a no llevar parámetro. Los filtros se conservan.
 */
export function legacyInventorySearch(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params)
  const tab = next.get('tab')
  if (!tab) next.set('tab', 'balances')
  else if (tab === 'kardex') next.delete('tab')
  return next
}

/** Pantallas sin sesión (fuera del shell). */
export const publicRoutes: readonly AppRoute[] = [
  { path: '/login', element: lazy(() => import('../features/auth/LoginPage')) },
  { path: '/forgot-password', element: lazy(() => import('../features/auth/ForgotPasswordPage')) },
  { path: '/reset-password', element: lazy(() => import('../features/auth/ResetPasswordPage')) },
  { path: '/mfa', element: lazy(() => import('../features/auth/MfaPage')) },
  { path: '/onboarding', element: lazy(() => import('../features/auth/OnboardingPage')) },
  { path: '/confirm-browser', element: lazy(() => import('../features/auth/ConfirmBrowserPage')) },   // Lote 100: enlace del correo que confirma la computadora
  { path: '/legal', element: lazy(() => import('../features/legal/LegalPage')) },   // Lote 99: el documento legal vigente, sin sesión
]

/** Pantallas internas (dentro del shell, con sesión). */
export const appRoutes: readonly AppRoute[] = [
  // ===== Operación =====
  { path: '/', perm: 'pulse.view', element: lazy(() => import('../features/analytics/Pulse')), nav: { group: 'ops', key: 'pulse', order: 0, top: true } },
  { path: '/messages', element: lazy(() => import('../features/messages/MessagesScreen')), perm: 'messages.use', module: ModuleKeys.System },   // Lote 53 (sin ítem de menú: va en la cabecera y en Kemi)
  { path: '/account', element: lazy(() => import('../features/account/AccountPage')) },

  // Lote F6 — consulta de órdenes (solo lectura).
  {
    path: '/orders',
    element: lazy(() => import('../features/orders/OrderListScreen')),
    perm: 'orders.view',
    module: ModuleKeys.LtlGround,
    nav: { group: 'ops', key: 'orders', order: 10 },
  },
  // Lote 60 (P4, S1): órdenes de venta y backorders
  {
    path: '/orders/:publicId',
    element: lazy(() => import('../features/orders/OrderDetailScreen')),
    perm: 'orders.view',
    module: ModuleKeys.LtlGround,
  },
  // F5
  // Lote F-E1 — Estación de escaneo (salida).
  {
    path: '/ops/scan',
    element: lazy(() => import('../features/scan/ScanScreen')),
    perm: 'trips.scan',
    module: ModuleKeys.LtlGround,
    nav: { group: 'ops', key: 'scan', order: 20 },
  },
  // Lote F-E2a — Sala de despacho (sin mapa: el mapa esquemático y el arrastre llegan en F-E2b).
  {
    path: '/ops/dispatch',
    element: lazy(() => import('../features/dispatch/DispatchScreen')),
    perm: 'dispatch.view',
    module: ModuleKeys.LtlGround,
    nav: { group: 'ops', key: 'dispatch', order: 30 },
  },
  // Lote F-E3 — Monitoreo de ruta (solo lectura; reutiliza el plano `RouteMap` de F-E2b).
  {
    path: '/ops/monitor',
    element: lazy(() => import('../features/monitor/MonitorScreen')),
    perm: 'trips.view',
    module: ModuleKeys.LtlGround,
    nav: { group: 'ops', key: 'monitor', order: 40 },
  },
  // Lote 111 — Reclamaciones: piezas faltantes (Por verificar → Perdido → Reclamada → Resuelta).
  {
    path: '/ops/claims',
    element: lazy(() => import('../features/claims/ClaimsScreen')),
    perm: 'claims.view',
    module: ModuleKeys.LtlGround,
    nav: { group: 'ops', key: 'claims', order: 50 },
  },

  // ===== Almacén =====
  // Lote F6 — Almacén e inventario (manual 06). Lecturas con inventory.view + WMS_LOTSERIAL; compras con
  // purchasing.view + PURCHASING; citas y planes de cruce de muelle con inventory.view + CROSSDOCK (las acciones exigen
  // warehouse.crossdock dentro de la pantalla). Orden de la maqueta: Almacenes, Ubicaciones, Productos e inventario,
  // Compras (y Proveedores), Recibo, Recolección y empaque, Transferencias y ajustes (Lote 14: en el lugar de la vieja
  // 'Ajustes de inventario', que salió del menú), Conteo cíclico, Cruce de muelle, Kárdex de movimientos. Las tareas de almacén viven en la pantalla de su tipo (features/warehouse/taskQueue.tsx).
  {
    path: '/warehouse/warehouses',
    element: lazy(() => import('../features/warehouse/WarehouseListScreen')),
    perm: 'warehouses.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'warehouses', order: 10 },
  },
  {
    path: '/warehouse/warehouses/:publicId',
    element: lazy(() => import('../features/warehouse/WarehouseDetailScreen')),
    perm: 'warehouses.view',
    module: ModuleKeys.WmsLotSerial,
  },
  {
    // Ubicaciones (maqueta ubicaciones()): ocupación por zona y posiciones de un almacén; mismo acceso que Almacenes.
    path: '/warehouse/locations',
    element: lazy(() => import('../features/warehouse/LocationsScreen')),
    perm: 'bins.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'locations', order: 20 },
  },
  {
    // Productos e inventario (maqueta inventario(), Fase 8): catálogo con disponible/reservado/total por producto y KPIs;
    // pestaña Categorías (?tab=categories). Alta y edición en ProductEditorModal.
    path: '/warehouse/products',
    element: lazy(() => import('../features/warehouse/ProductListScreen')),
    perm: 'products.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'products', order: 30 },
  },
  {
    path: '/warehouse/products/:publicId',
    element: lazy(() => import('../features/warehouse/ProductDetailScreen')),
    perm: 'products.view',
    module: ModuleKeys.WmsLotSerial,
  },
  // Proveedores no está en la maqueta: va antes de Compras (Lote 2).
  {
    path: '/warehouse/suppliers',
    element: lazy(() => import('../features/warehouse/SupplierListScreen')),
    perm: 'suppliers.view',
    module: ModuleKeys.Purchasing,
    nav: { group: 'warehouse', key: 'suppliers', order: 40 },
  },
  // Compras (maqueta: 'Compras').
  {
    path: '/warehouse/purchase-orders',
    element: lazy(() => import('../features/warehouse/PurchaseOrderListScreen')),
    perm: 'purchasing.view',
    module: ModuleKeys.Purchasing,
    nav: { group: 'money', key: 'purchaseOrders', order: 10 },
  },
  {
    path: '/warehouse/purchase-orders/:publicId',
    element: lazy(() => import('../features/warehouse/PurchaseOrderDetailScreen')),
    perm: 'purchasing.view',
    module: ModuleKeys.Purchasing,
  },
  // 2026-10-20: «Llegadas y salidas» — los avisos de llegada y de salida, con su propio ítem de menú (antes pestañas de Recibo).
  {
    path: '/warehouse/notices',
    element: lazy(() => import('../features/warehouse/NoticesScreen')),
    perm: 'notices.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'notices', order: 50 },
  },
  // Recibo: incluye la pestaña 'Acomodo pendiente' (tareas PUTAWAY; antes 'Tareas de almacén', que no está en la maqueta).
  {
    path: '/warehouse/receipts',
    element: lazy(() => import('../features/warehouse/ReceiptListScreen')),
    perm: 'receipts.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'receipts', order: 60 },
  },
  // Lote 13: la ficha propia del recibo ya no existe; su dirección lleva al recibo elegido en la lista (?receipt=).
  { path: '/warehouse/receipts/:publicId', element: redirectWithParams('/warehouse/receipts', legacyReceiptSearch) },
  // Recolección y empaque: incluye la pestaña 'Reabasto' (tareas REPLENISH y 'Correr reabasto'). Lote 13: va justo
  // después de Recibo (antes de Ajustes de inventario).
  {
    path: '/warehouse/pick-batches',
    element: lazy(() => import('../features/warehouse/PickBatchListScreen')),
    perm: 'pickbatches.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'pickBatches', order: 70 },
  },
  {
    path: '/warehouse/pick-batches/:publicId',
    element: lazy(() => import('../features/warehouse/PickBatchDetailScreen')),
    perm: 'pickbatches.view',
    module: ModuleKeys.WmsLotSerial,
  },
  // Lote 14 (D1): 'Transferencias y ajustes' ocupa el lugar de la vieja 'Ajustes de inventario' (faltantes de compra), justo
  // después de Recolección y empaque. Pestañas Ajustes (sin parámetro) y Transferencias (?tab=transfers); ajustar y
  // transferir exigen inventory.adjust dentro de la pantalla.
  {
    path: '/warehouse/transfers-adjustments',
    element: lazy(() => import('../features/warehouse/TransfersAdjustmentsScreen')),
    perm: 'adjustments.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'transfersAdjustments', order: 80 },
  },
  // 2026-10-12: Ajuste múltiple (poner al día el inventario por producto y posición, varias a la vez). Sin entrada de menú: se abre con el botón «Ajuste múltiple» de
  // Transferencias y ajustes. `inventory.adjust.multi` no viene en ningún rol; el administrador lo da desde Roles.
  {
    path: '/warehouse/multi-adjustment',
    element: lazy(() => import('../features/warehouse/MultiAdjustScreen')),
    perm: 'inventory.adjust.multi',
    module: ModuleKeys.WmsLotSerial,
  },
  // Lote 14 (D1-C): la pantalla de faltantes de compra salió del menú; los faltantes se resuelven desde la ficha de cada orden
  // de compra (pestaña Faltantes). Su dirección lleva a Compras.
  { path: '/warehouse/inventory-adjustments', element: redirectTo('/warehouse/purchase-orders') },
  // Conteo cíclico (Lote 14, D9/D10): dos paneles, la lista de conteos y el conteo elegido (?count=<id>); la asignación va
  // con un ícono en la lista (ya no hay pestaña 'Tareas de conteo').
  {
    path: '/warehouse/cycle-counts',
    element: lazy(() => import('../features/warehouse/CycleCountListScreen')),
    perm: 'counts.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'cycleCounts', order: 90 },
  },
  // Lote 14: la ficha propia del conteo ya no existe; su dirección lleva al conteo elegido en la lista (?count=).
  { path: '/warehouse/cycle-counts/:id', element: redirectWithParams('/warehouse/cycle-counts', legacyCountSearch) },
  // Cruce de muelle: incluye las pestañas 'Citas de muelle' y 'Tareas de cruce' (tareas CROSSDOCK).
  {
    path: '/warehouse/cross-dock-plans',
    element: lazy(() => import('../features/warehouse/CrossDockPlanListScreen')),
    perm: 'crossdock.view',
    module: ModuleKeys.CrossDock,
    nav: { group: 'warehouse', key: 'crossDockPlans', order: 100 },
  },
  {
    path: '/warehouse/cross-dock-plans/:id',
    element: lazy(() => import('../features/warehouse/CrossDockPlanDetailScreen')),
    perm: 'crossdock.view',
    module: ModuleKeys.CrossDock,
  },
  // Lote F17 (Rentas F-R1): Rentas (submódulo de Almacén, manual 11), justo antes del Kárdex (que sigue siendo el último de
  // Almacén). Lista con filtros (?status=, ?clientPublicId=, ?dueWithinDays=, ?overdue=true, ?search=) y `?rental=<publicId>`
  // ("Revisar" del aviso RENTAL_DUE) que abre la ficha; la ficha es /warehouse/rentals/:publicId.
  {
    path: '/warehouse/rentals',
    element: lazy(() => import('../features/rentals/RentalListScreen')),
    perm: 'rental.view',
    module: ModuleKeys.RentalEquipment,
    nav: { group: 'warehouse', key: 'rentals', order: 110, alsoActive: ['/warehouse/rental-returns', '/warehouse/rental-processes', '/warehouse/rental-reports'] },
  },
  {
    path: '/warehouse/rentals/:publicId',
    element: lazy(() => import('../features/rentals/RentalDetailScreen')),
    perm: 'rental.view',
    module: ModuleKeys.RentalEquipment,
  },
  // Lote F18 (Rentas F-R2): Devoluciones de renta (lista con ?reason=, ?clientPublicId=, ?rentalPublicId=, ?from=, ?to=, ?early=,
  // ?search=; ficha /warehouse/rental-returns/:publicId) y Proceso de equipos (cola con ?status=, ?open=true|false|all,
  // ?warehousePublicId=, ?search=) y Reportes de rentas (/warehouse/rental-reports): SIN ítem propio en el menú (decisión del dueño: un solo
  // ítem "Rentas"); son pestañas de Rentas (`RentalTabs`) y dejan marcado el ítem Rentas (`nav.alsoActive`). Reportes pide además
  // analytics.view + ANALYTICS dentro de la pantalla.
  {
    path: '/warehouse/rental-returns',
    element: lazy(() => import('../features/rentals/RentalReturnListScreen')),
    perm: 'rental.view',
    module: ModuleKeys.RentalEquipment,
  },
  {
    path: '/warehouse/rental-returns/:publicId',
    element: lazy(() => import('../features/rentals/RentalReturnDetailScreen')),
    perm: 'rental.view',
    module: ModuleKeys.RentalEquipment,
  },
  {
    path: '/warehouse/rental-processes',
    element: lazy(() => import('../features/rentals/RentalProcessListScreen')),
    perm: 'rental.view',
    module: ModuleKeys.RentalEquipment,
  },
  {
    path: '/warehouse/rental-reports',
    element: lazy(() => import('../features/rentals/RentalReportsScreen')),
    perm: 'rental.view',
    module: ModuleKeys.RentalEquipment,
  },
  // Kárdex de movimientos (maqueta ledger()): pestañas Kárdex, Saldos (?tab=balances) y Conciliación (?tab=reconciliation).
  {
    path: '/warehouse/kardex',
    element: lazy(() => import('../features/warehouse/InventoryScreen')),
    perm: 'kardex.view',
    module: ModuleKeys.WmsLotSerial,
    nav: { group: 'warehouse', key: 'kardex', order: 120 },
  },
  // 2026-10-08 — Daños ya no es ítem del menú: es la pestaña «Daños» de Productos e inventario (?tab=damage); la dirección anterior redirige.
  { path: '/warehouse/damage', element: redirectTo('/warehouse/products?tab=damage') },

  // Direcciones anteriores (sin ítem de menú): 'Tareas de almacén', 'Citas de muelle' e 'Inventario' ya no son pantallas propias.
  { path: '/warehouse/tasks', element: redirectTo('/warehouse/receipts?tab=putaway') },
  { path: '/warehouse/dock-appointments', element: redirectTo('/warehouse/cross-dock-plans?tab=appointments') },
  { path: '/warehouse/inventory', element: redirectKeepingQuery('/warehouse/kardex', legacyInventorySearch) },

  // ===== Contabilidad (7C) =====
  { path: '/money/purchases', element: lazy(() => import('../features/accounting/PurchaseAccountingScreen')), perm: 'purchaseaccounting.view', module: ModuleKeys.Purchasing, nav: { group: 'money', key: 'purchaseAccounting', order: 20 } },   // Lote 181
  { path: '/money/prices', element: lazy(() => import('../features/warehouse/PriceListsScreen')), perm: 'sales.pricelist', module: ModuleKeys.SalesOrders, nav: { group: 'money', key: 'priceLists', order: 30 } },   // Lote 221 (P1): antes pestaña de Productos
  { path: '/money/offer-suggestions', element: lazy(() => import('../features/offerSuggestions/OfferSuggestionsScreen')), perm: 'sales.pricelist', module: ModuleKeys.SalesOrders },   // 2026-12-23: se llega desde Precios y ofertas y desde Análisis de ventas
  { path: '/sales-orders', element: lazy(() => import('../features/sales/SalesOrdersScreen')), perm: 'sales.view', module: ModuleKeys.SalesOrders, nav: { group: 'money', key: 'salesOrders', order: 40 } },
  { path: '/sales-orders/new-order', element: lazy(() => import('../features/sales/wizard/NewOrderScreen')), perm: 'sales.create', module: ModuleKeys.SalesOrders },   // Lote 223 (P3): pedido guiado; sin ítem de menú (botón «Nuevo pedido» de Órdenes de venta)
  { path: '/money/dispatch', element: lazy(() => import('../features/accounting/DispatchAccountingScreen')), perm: 'dispatchaccounting.view', module: ModuleKeys.WmsLotSerial, nav: { group: 'money', key: 'dispatchAccounting', order: 50 } },   // Lote 181 (el costo de lo que sale del almacén: módulo de almacén)
  { path: '/money/billing', element: lazy(() => import('../features/billing/BillingScreen')), perm: 'billing.view|billing.consignment.pay', module: ModuleKeys.Billing, nav: { group: 'money', key: 'billing', order: 60 } },   // Lote 73
  { path: '/money/cod', element: lazy(() => import('../features/cod/CodScreen')), perm: 'cod.view', module: ModuleKeys.Cod, nav: { group: 'money', key: 'cod', order: 70 } },   // Lote 85
  { path: '/money/driver-pay', element: lazy(() => import('../features/driverpay/DriverPayScreen')), perm: 'driverpay.view', module: ModuleKeys.LtlGround, nav: { group: 'money', key: 'driverPay', order: 80 } },   // Lote 96
  { path: '/money/tax', element: lazy(() => import('../features/tax/TaxScreen')), perm: 'tax.view', module: ModuleKeys.Tax, nav: { group: 'money', key: 'tax', order: 90 } },   // Lote 56

  // ===== Catálogo (F2, F4) =====
  { path: '/catalog/clients', element: lazy(() => import('../features/clients/ClientListScreen')), perm: 'clients.read', module: ModuleKeys.Catalog, nav: { group: 'catalog', key: 'clients', order: 10 } },
  { path: '/catalog/chains', element: lazy(() => import('../features/chains/ChainsScreen')), perm: 'sales.chain|clients.read', module: ModuleKeys.SalesOrders, nav: { group: 'catalog', key: 'chains', order: 20 } },
  { path: '/catalog/expiring-documents', element: lazy(() => import('../features/clients/ExpiringDocumentsScreen')), perm: 'clients.read', module: ModuleKeys.Catalog, nav: { group: 'catalog', key: 'expiringDocuments', order: 30 } },   // Lote 248
  { path: '/catalog/consignees', element: lazy(() => import('../features/consignees/ConsigneeListScreen')), perm: 'locations.read', module: ModuleKeys.Catalog, nav: { group: 'catalog', key: 'consignees', order: 40 } },
  { path: '/catalog/drivers', element: lazy(() => import('../features/drivers/DriverListScreen')), perm: 'drivers.view', module: ModuleKeys.LtlGround, nav: { group: 'catalog', key: 'drivers', order: 50 } },
  { path: '/catalog/fleet', element: lazy(() => import('../features/fleet/FleetScreen')), perm: 'fleet.view', module: ModuleKeys.LtlGround, nav: { group: 'catalog', key: 'fleet', order: 60 } },

  // ===== Análisis (F8b; Indicadores y Gráficos: F8a P3) =====
  { path: '/analytics/reports', element: lazy(() => import('../features/analytics/ReportsScreen')), perm: 'reports.view', module: ModuleKeys.Analytics, nav: { group: 'analytics', key: 'reports', order: 10 } },
  { path: '/analytics/custom-fields', element: lazy(() => import('../features/customfields/CustomFieldsAdminScreen')), perm: 'customfields.view', module: ModuleKeys.CustomFields, nav: { group: 'analytics', key: 'customFields', order: 20 } },
  { path: '/analytics/indicators', element: lazy(() => import('../features/analytics/IndicatorsPage')), perm: 'indicators.view', module: ModuleKeys.Analytics, nav: { group: 'analytics', key: 'indicators', order: 30 } },
  { path: '/analytics/charts', element: lazy(() => import('../features/analytics/ChartsPage')), perm: 'charts.view', module: ModuleKeys.Analytics, nav: { group: 'analytics', key: 'charts', order: 40 } },
  { path: '/analytics/sales', element: lazy(() => import('../features/salesAnalysis/SalesAnalysisScreen')), perm: 'sales.analysis.view|sales.analysis.manage', module: ModuleKeys.SalesOrders, nav: { group: 'analytics', key: 'salesAnalysis', order: 50 } },   // Lote 241: Análisis de ventas

  // ===== Sistema (Impresoras y labels: F-G1; Roles y usuarios: F8a P4; Aparatos móviles: P5; Catálogos de valores: P6; Seguridad y auditoría: F10; el resto F8b o sin backend) =====
  { path: '/system/printers', element: lazy(() => import('../features/system/PrintersScreen')), perm: 'printers.view', module: ModuleKeys.System, nav: { group: 'system', key: 'printers', order: 10 } },   // Lote F-G1
  { path: '/system/users', element: lazy(() => import('../features/system/UsersPage')), perm: 'users.view', module: ModuleKeys.System, nav: { group: 'system', key: 'users', order: 20 } },
  { path: '/system/devices', element: lazy(() => import('../features/system/DevicesPage')), perm: 'devices.view', module: ModuleKeys.WmsLotSerial, nav: { group: 'system', key: 'devices', order: 30 } },
  { path: '/system/statuses', element: lazy(() => import('../features/system/StatusConfigScreen')), perm: 'catalogs.view', module: ModuleKeys.System },   // Estatus de cada dominio (2026-10-21): sin ítem de menú, se abre desde Catálogos
  { path: '/system/catalogs', element: lazy(() => import('../features/system/CatalogsPage')), perm: 'catalogs.view', module: ModuleKeys.System, nav: { group: 'system', key: 'catalogs', order: 40 } },
  { path: '/system/integrations', element: lazy(() => import('../features/integrations/IntegrationsScreen')), perm: 'integrations.view|integrations.inbox', module: ModuleKeys.Integrations, nav: { group: 'system', key: 'integrations', order: 50 } },   // Lote 132 (P11)
  { path: '/system/templates', element: lazy(() => import('../features/system/TemplatesScreen')), perm: 'integrations.view', module: ModuleKeys.Integrations },   // Plantillas de importación (dictado 2026-10-19): sin ítem de menú (el menú es el de la maqueta); se abre desde Integraciones
  { path: '/system/notifications', element: lazy(() => import('../features/notifications/NotificationRulesScreen')), perm: 'notifications.view', module: ModuleKeys.System, nav: { group: 'system', key: 'notifications', order: 60 } },   // Lote 52
  { path: '/system/announcements', element: lazy(() => import('../features/notifications/AnnouncementsScreen')), perm: 'notifications.send', module: ModuleKeys.System, nav: { group: 'system', key: 'announcements', order: 70 } },   // Lote 54
  { path: '/system/jobs', element: lazy(() => import('../features/system/JobsScreen')), perm: 'jobs.view', module: ModuleKeys.System, nav: { group: 'system', key: 'jobs', order: 80 } },   // Lote 50
  { path: '/system/audit', element: lazy(() => import('../features/system/AuditScreen')), perm: 'admin.audit', module: ModuleKeys.System, nav: { group: 'system', key: 'audit', order: 90 } },
  {
    path: '/system/settings',
    element: lazy(() => import('../features/system/TenantSettingsPage')),
    perm: 'settings.view',
    module: ModuleKeys.System,
    nav: { group: 'system', key: 'settings', order: 100 },
  },
  // 2026-12-17: Correos enviados (solo el administrador de la plataforma; la pantalla y el API lo exigen). Sin ítem de menú: se abre desde Ajustes y desde la campana.
  { path: '/platform/email-usage', element: lazy(() => import('../features/platform/EmailUsageScreen')) },

  // Mensajes de clientes (Lote 104): la bandeja del personal para atender los mensajes del portal. SIN ítem de menú (2026-10-20, Luis): el portal del cliente tiene su propia aplicación
  // (app-cliente) y no va en el menú del personal; la pantalla sigue en su dirección.
  {
    path: '/portal/messages',
    element: lazy(() => import('../features/clientMessages/ClientMessagesScreen')),
    perm: 'clientmessages.reply',
    module: ModuleKeys.ClientPortal,
  },

  { path: '/forbidden', element: ForbiddenScreen },
  { path: '/module-off', element: ModuleOffScreen },
]
