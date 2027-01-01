// Operación → Órdenes de venta (Lote 60, módulo SALES_ORDERS, permiso sales.view): el documento que viaja de Ventas a Almacén. Dos pestañas: las ÓRDENES
// (lista con filtros y buscador; «Nueva orden» con sales.create) y los BACKORDERS (lo pendiente, el más antiguo primero; surtir una línea, surtir todo
// o cerrar con faltante con sales.backorder). Una orden se abre en su ventana (borrador editable, o solicitada con lo reservado y lo pendiente).
// 2026-11-09 (pedido de Luis): filtros de la pestaña Órdenes, en este orden: buscador libre, fechas (Solicitada o Requerida + rango con sugerencias y
// personalizado, `DateRangeFilter`), Cliente (`ClientSearchSelect`), Producto (`ProductSearchSelect`) y Estatus (`SearchSelect`), todos de varias opciones
// con búsqueda, y «Solo los asignados a mí»; botón Limpiar. Todo va al servidor (también el Exportar y el orden, que leen TODO lo filtrado con `exportRows`).
// Los filtros viven en la pantalla (no en la pestaña): se conservan al ir a Backorders y volver.
import { useContext, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SessionContext } from '../../app/session'
import { useEntryMode, useResolveEntryMode, wizardPath } from './entryMode'
import { Can, permAllowed, useAccess, useCan, useModule } from '../../kernel/access'
import { ModuleKeys } from '../../kernel/access/modules'
import { useChains } from '../chains/chainsApi'
import { useDispatchZones } from '../drivers/api'
import { useZoneGroupOptions } from '../fleet/api'
import { applyProblemDetails } from '../../kernel/api/problem'
import { fetchAllPages } from '../../kernel/api/fetchAllPages'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import {
  Chip,
  ClientSearchSelect,
  DataTable,
  DateRangeFilter,
  Filters,
  FilterScope,
  IconUserPlus,
  IconUsers,
  Panel,
  QBox,
  SearchSelect,
  SelectFilter,
  Spinner,
  Tabs,
  toast,
  type DataColumn,
  type RowAction,
} from '../../kernel/ui'
import { AssignDocumentModal } from '../warehouse/AssignDocumentModal'
import { ToggleFilter } from '../warehouse/filterControls'
import { ProductSearchSelect } from '../warehouse/pickers'
import { useSalesRoutes, useSellerCandidates } from '../salesAnalysis/salesAnalysisApi'
import { EMPTY_ORDERS_FILTERS, hasOrdersFilters, lockedSellerOption, ordersApiFilters, sellerFilterMode, type OrdersFilterState } from './ordersFilters'
import { IconCart } from '../../kernel/ui/screenIcons'
import { OrderBadges } from './OrderBadges'
import { DispatchZoneBadges } from './DispatchZoneBadges'
import { dispatchExportText, dispatchSortValue, NO_ZONE } from './dispatchZoneRules'
import { EditSignatureProvider } from './editSignature/EditSignatureProvider'
import { OrderModal } from './OrderModal'
import { PendingApprovalsTab } from './changes/PendingApprovalsTab'
import { AuthorizationsTab } from './authorizations/AuthorizationsTab'
import { QuickBooksTab } from './QuickBooksTab'
import { ReturnEditor, ReturnModal, ReturnsTab } from './ReturnsParts'
import { ORDER_STATUSES } from './salesRules'
import {
  salesOrderPageReader,
  useBackorders,
  useSalesMutations,
  useSalesOrders,
  type SalesBackorderLineDto,
  type SalesOrderListItemDto,
} from './salesApi'
import '../tax/tax.css'
import './sales.css'

type TabKey = 'orders' | 'backorders' | 'returns' | 'quickbooks' | 'approvals' | 'authorizations'
const TAB_KEYS: readonly TabKey[] = ['orders', 'backorders', 'returns', 'quickbooks', 'approvals', 'authorizations']
/** Lote 225: la pestaña QuickBooks la ven los tres permisos de QuickBooks (quien marca o exporta necesita ver la lista, como el API). */
const QUICKBOOKS_PERMS = 'sales.quickbooks.view|sales.quickbooks.mark|sales.quickbooks.export'

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(id)
  }, [value, ms])
  return v
}

function OrdersTab({ onOpen, filters, onFilters }: { onOpen: (id: string, status?: string | null, awaitingAuthorization?: boolean) => void; filters: OrdersFilterState; onFilters: (next: OrdersFilterState) => void }) {
  const t = useT()
  const f = useFormat()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const search = useDebounced(filters.q.trim())
  const [toAssign, setToAssign] = useState<SalesOrderListItemDto | null>(null)
  const { assign, take } = useSalesMutations()
  const apiFilters = useMemo(() => ordersApiFilters(filters, search), [filters, search])
  const list = useSalesOrders(apiFilters, (page - 1) * pageSize, pageSize)
  // cambiar un filtro vuelve a la página 1
  const set = <K extends keyof OrdersFilterState>(key: K) => (v: OrdersFilterState[K]) => {
    setPage(1)
    onFilters({ ...filters, [key]: v })
  }
  const statusOptions = useMemo(() => ORDER_STATUSES.map((s) => ({ value: s, label: t(`sales.statuses.${s}`) })), [t])
  const requiredDate = filters.dateField === 'REQUIRED'
  // Lote 244: filtros por ruta y vendedor (sus listas son del análisis de ventas: sin ese permiso no se pintan)
  const canAnalysis = useCan('sales.analysis.view|sales.analysis.manage')
  const routes = useSalesRoutes(canAnalysis)
  // 2026-12-15: la lista de vendedores (GET sales-analysis/sellers/candidates) la leen sales.analysis.manage o sales.viewall; con solo sales.analysis.view
  // daba 403 y la pantalla se iba a «Sin permiso»
  const canViewAll = useCan('sales.viewall')
  const canListSellers = useCan('sales.analysis.manage|sales.viewall')
  const sellers = useSellerCandidates('', canListSellers)
  const routeOptions = useMemo(
    () => [{ value: '0', label: t('clients.sales.noRoute') }, ...(routes.data ?? []).map((r) => ({ value: String(r.id), label: r.name ?? '' }))],
    [routes.data, t],
  )
  // Lote 245: filtro y columna «Cadena» (las cadenas son del módulo Órdenes de venta)
  const salesModule = useModule(ModuleKeys.SalesOrders)
  const chains = useChains(true, '', salesModule)
  const chainOptions = useMemo(() => (chains.data ?? []).map((c) => ({ value: c.publicId ?? '', label: c.isActive ? (c.name ?? '') : `${c.name} (${t('chains.inactive')})` })), [chains.data, t])
  const sellerOptions = useMemo(() => (sellers.data ?? []).map((u) => ({ value: String(u.userId), label: u.name ?? '' })), [sellers.data])
  // 2026-12-15: sin sales.viewall la persona solo ve sus ventas (lo acota el servidor) y el filtro «Vendedor» sale fijo en su nombre
  const me = useContext(SessionContext)?.me
  const sellerMode = sellerFilterMode(canViewAll, canListSellers)
  const mySeller = useMemo(() => lockedSellerOption(me, t('sales.seller.me')), [me, t])
  // Lote 263: filtros «Nivel de zona» y «Zona de despacho» (con «Sin zona»). Las listas salen de Flota (fleet.view; niveles con CATALOG y zonas con LTL_GROUND):
  // sin acceso la consulta falla en silencio y ese filtro no se pinta (la columna «Zona y día» se ve igual).
  const canFleet = useCan('fleet.view')
  const levelsQ = useZoneGroupOptions(canFleet)
  const zonesQ = useDispatchZones(false, canFleet)
  const levelOptions = useMemo(() => (levelsQ.data ?? []).map((g) => ({ value: String(g.id), label: g.name ? `${g.code} · ${g.name}` : (g.code ?? '') })), [levelsQ.data])
  const zoneOptions = useMemo(
    () => [{ value: NO_ZONE, label: t('salesZone.filters.noZone') }, ...(zonesQ.data ?? []).map((z) => ({ value: String(z.id), label: z.name ? `${z.code} · ${z.name}` : (z.code ?? '') }))],
    [zonesQ.data, t],
  )
  const today = f.today()
  const dayLabels = useMemo(
    () => ({ today: t('salesZone.day.today'), later: (date: string) => t('salesZone.day.later', { date }), afterCutoff: t('salesZone.day.afterCutoff') }),
    [t],
  )

  const columns = useMemo<DataColumn<SalesOrderListItemDto>[]>(
    () => [
      { id: 'number', header: t('sales.col.number'), cell: (o) => <b>{o.number}</b>, exportValue: (o) => o.number ?? '', sortValue: (o) => o.number ?? '', card: 'title' },
      { id: 'client', header: t('sales.col.client'), cell: (o) => o.clientName, sortValue: (o) => o.clientName ?? '' },
      {
        id: 'status',
        header: t('sales.col.status'),
        cell: (o) => (
          <>
            <Chip color={o.statusColor ?? undefined}>{o.statusLabel}</Chip> {o.hasBackorder && <Chip tone="warn">{t('sales.withBackorder')}</Chip>}
            <OrderBadges info={o} />
          </>
        ),
        exportValue: (o) => `${o.statusLabel ?? ''}${o.hasBackorder ? ` (${t('sales.withBackorder')})` : ''}${o.awaitingAuthorization ? ` (${t('salesAuth.badge')})` : ''}`,
        sortValue: (o) => o.statusLabel ?? '',
      },
      // Lote 263: zona, nivel y día de despacho («Sale hoy» / «Sale {fecha}», «Entró después del corte»); ordena por el día y luego la zona
      {
        id: 'dispatch',
        header: t('salesZone.col'),
        cell: (o) => <DispatchZoneBadges info={o} />,
        exportValue: (o) => dispatchExportText(o, dayLabels, today, (d) => f.date(d)),
        sortValue: (o) => dispatchSortValue(o),
      },
      { id: 'date', header: t('sales.col.date'), cell: (o) => f.date(o.requestedDate), exportValue: (o) => o.requestedDate ?? '', sortValue: (o) => o.requestedDate ?? '' },
      { id: 'required', header: t('sales.col.required'), cell: (o) => (o.requiredDate ? f.date(o.requiredDate) : '—'), exportValue: (o) => o.requiredDate ?? '', sortValue: (o) => o.requiredDate ?? '' },
      { id: 'lines', header: t('sales.col.lines'), cell: (o) => o.lineCount, sortValue: (o) => o.lineCount ?? 0, align: 'end' },
      { id: 'total', header: t('sales.col.total'), cell: (o) => f.money(o.total ?? 0), exportValue: (o) => o.total ?? 0, sortValue: (o) => o.total ?? 0, align: 'end' },
      { id: 'route', header: t('sales.col.route'), cell: (o) => o.salesRouteName ?? '—', exportValue: (o) => o.salesRouteName ?? '', sortValue: (o) => o.salesRouteName ?? '' },
      ...(salesModule ? [{ id: 'chain', header: t('sales.col.chain'), cell: (o: SalesOrderListItemDto) => o.chainName ?? '—', exportValue: (o: SalesOrderListItemDto) => o.chainName ?? '', sortValue: (o: SalesOrderListItemDto) => o.chainName ?? '' }] : []),
      { id: 'seller', header: t('sales.col.seller'), cell: (o) => o.sellerName ?? '—', exportValue: (o) => o.sellerName ?? '', sortValue: (o) => o.sellerName ?? '' },
      { id: 'assignee', header: t('warehouse.assign.column'), cell: (o) => o.assignedToName ?? '—', exportValue: (o) => o.assignedToName ?? '', sortValue: (o) => o.assignedToName ?? '' },
      { id: 'by', header: t('sales.col.by'), cell: (o) => o.requestedByName ?? '—', sortValue: (o) => o.requestedByName ?? '' },
    ],
    [t, f, salesModule, dayLabels, today],
  )

  // Lote 195: iconos con su ayuda en la tabla (solo en una orden solicitada o despachada en parte)
  const open1 = (o: SalesOrderListItemDto) => o.status === 'REQUESTED' || o.status === 'PARTIAL'
  const rowActions = useMemo<RowAction<SalesOrderListItemDto>[]>(
    () => [
      {
        key: 'take',
        label: t('warehouse.assign.take'),
        perm: 'warehouse.pick',
        visible: (o) => open1(o) && o.assignedToUserId == null,
        onClick: (o) => {
          take.mutateAsync(o.publicId ?? '').then(
            () => toast.success(t('warehouse.assign.taken')),
            (e) => toast.error(applyProblemDetails(e).title),
          )
        },
        icon: <IconUserPlus />,
      },
      { key: 'assign', label: t('warehouse.assign.action'), perm: 'warehouse.manage', visible: open1, onClick: (o) => setToAssign(o), icon: <IconUsers /> },
    ],
    [t, take],
  )

  return (
    <Panel flush icon={<IconCart />} title={t('sales.orders.panel')} badge={list.isPending ? undefined : list.data?.total}>
      <div className="pb">
        <Filters
          label={t('sales.orders.filters.label')}
          onClear={() => {
            setPage(1)
            onFilters(EMPTY_ORDERS_FILTERS)
          }}
        >
          <QBox value={filters.q} onChange={set('q')} placeholder={t('sales.orders.search')} />
          {/* fechas: cuál (Solicitada por omisión, o Requerida) y el rango con sugerencias y «Personalizado»; la requerida puede ser futura. El
              selector no se anota en la línea de filtros de las exportaciones: ya lo dice la etiqueta del rango («Requerida del … al …») */}
          <FilterScope off>
            <SelectFilter
              label={t('sales.orders.filters.dateField')}
              value={requiredDate ? 'REQUIRED' : ''}
              onChange={(v) => set('dateField')(v === 'REQUIRED' ? 'REQUIRED' : 'REQUESTED')}
              allLabel={t('sales.orders.filters.requested')}
              options={[{ value: 'REQUIRED', label: t('sales.orders.filters.required') }]}
            />
          </FilterScope>
          <DateRangeFilter
            label={requiredDate ? t('sales.orders.filters.required') : t('sales.orders.filters.requested')}
            value={filters.range}
            onChange={set('range')}
            mode={requiredDate ? 'both' : 'past'}
          />
          <ClientSearchSelect label={t('sales.orders.filters.client')} value={filters.clients} onChange={set('clients')} includeInactive />
          <ProductSearchSelect label={t('sales.orders.filters.product')} value={filters.products} onChange={set('products')} includeInactive />
          <SearchSelect label={t('sales.orders.filters.status')} options={statusOptions} value={filters.statuses} onChange={set('statuses')} />
          {canAnalysis && (
            <SelectFilter label={t('sales.seller.filterRoute')} value={filters.route} onChange={set('route')} allLabel={t('sales.seller.anyRoute')} options={routeOptions} />
          )}
          {sellerMode === 'free' && (
            <SelectFilter label={t('sales.seller.filterSeller')} value={filters.seller} onChange={set('seller')} allLabel={t('sales.seller.anySeller')} options={sellerOptions} />
          )}
          {sellerMode === 'locked' && (
            <SelectFilter label={t('sales.seller.filterSeller')} value={mySeller.value} onChange={() => {}} allLabel={null} options={[mySeller]} disabled hint={t('sales.seller.onlyMine')} />
          )}
          {salesModule && <SearchSelect label={t('sales.orders.filters.chain')} options={chainOptions} value={filters.chains} onChange={set('chains')} />}
          {levelsQ.isSuccess && <SearchSelect label={t('salesZone.filters.level')} options={levelOptions} value={filters.levels} onChange={set('levels')} />}
          {zonesQ.isSuccess && <SearchSelect label={t('salesZone.filters.zone')} options={zoneOptions} value={filters.zones} onChange={set('zones')} />}
          <ToggleFilter label={t('warehouse.assign.mineOnly')} checked={filters.mine} onChange={set('mine')} />
          {/* requerimiento 9: las que el cliente todavía tiene que confirmar en parte */}
          <ToggleFilter label={t('salesPending.filter')} checked={filters.pendingConfirm === true} onChange={set('pendingConfirm')} />
        </Filters>
        {list.isError ? (
          <p className="ferr" role="alert">{applyProblemDetails(list.error).title}</p>
        ) : list.isPending ? (
          <Spinner block />
        ) : (
          <DataTable
            label={t('sales.orders.panel')}
            columns={columns}
            rows={list.data?.items ?? []}
            rowKey={(o) => o.publicId ?? ''}
            rowActions={rowActions}
            page={page}
            pageSize={pageSize}
            total={list.data?.total ?? 0}
            onPage={setPage}
            onPageSize={(s) => (setPageSize(s), setPage(1))}
            onRowClick={(o) => onOpen(o.publicId!, o.status, o.awaitingAuthorization)}
            empty={hasOrdersFilters(filters) ? t('sales.orders.emptyFiltered') : t('sales.orders.empty')}
            exportRows={() => fetchAllPages<SalesOrderListItemDto>(salesOrderPageReader(apiFilters))}
          />
        )}
      </div>
      {toAssign && (
        <AssignDocumentModal
          title={t('warehouse.assign.title', { number: toAssign.number ?? '' })}
          currentUserId={toAssign.assignedToUserId}
          onSave={(userId) => assign.mutateAsync({ id: toAssign.publicId ?? '', userId })}
          onClose={() => setToAssign(null)}
        />
      )}
    </Panel>
  )
}

function BackordersTab({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT()
  const f = useFormat()
  const [q, setQ] = useState('')
  const search = useDebounced(q.trim())
  const list = useBackorders(search)
  const { fulfillLine, fulfillAll, closeLine } = useSalesMutations()

  const run = async (p: Promise<unknown>, ok: string) => {
    try {
      await p
      toast.success(ok)
    } catch (e) {
      toast.error(applyProblemDetails(e).title)
    }
  }

  const columns = useMemo<DataColumn<SalesBackorderLineDto>[]>(
    () => [
      { id: 'order', header: t('sales.col.number'), cell: (b) => <b>{b.orderNumber}</b>, exportValue: (b) => b.orderNumber ?? '', sortValue: (b) => b.orderNumber ?? '', card: 'title' },
      { id: 'client', header: t('sales.col.client'), cell: (b) => b.clientName, sortValue: (b) => b.clientName ?? '' },
      { id: 'product', header: t('sales.col.product'), cell: (b) => (<><b>{b.sku}</b><div className="help">{b.productName}</div></>), exportValue: (b) => `${b.sku} ${b.productName}`, sortValue: (b) => b.sku ?? '' },
      { id: 'ordered', header: t('sales.col.ordered'), cell: (b) => f.number(b.ordered ?? 0), sortValue: (b) => b.ordered ?? 0, align: 'end' },
      { id: 'reserved', header: t('sales.col.reserved'), cell: (b) => f.number(b.reserved ?? 0), sortValue: (b) => b.reserved ?? 0, align: 'end' },
      { id: 'pending', header: t('sales.col.pending'), cell: (b) => <Chip tone="warn">{f.number(b.pending ?? 0)}</Chip>, exportValue: (b) => b.pending ?? 0, sortValue: (b) => b.pending ?? 0, align: 'end' },
      { id: 'available', header: t('sales.col.available'), cell: (b) => f.number(b.available ?? 0), sortValue: (b) => b.available ?? 0, align: 'end' },
      {
        id: 'fulfillable',
        header: t('sales.col.fulfillable'),
        cell: (b) => ((b.fulfillable ?? 0) > 0 ? <Chip tone="deliv">{f.number(b.fulfillable ?? 0)}</Chip> : '—'),
        exportValue: (b) => b.fulfillable ?? 0,
        sortValue: (b) => b.fulfillable ?? 0,
        align: 'end',
      },
      { id: 'waiting', header: t('sales.col.waiting'), cell: (b) => t('sales.days', { n: b.daysWaiting ?? 0 }), exportValue: (b) => b.daysWaiting ?? 0, sortValue: (b) => b.daysWaiting ?? 0, align: 'end' },
    ],
    [t, f],
  )

  const fulfillEverything = async () => {
    try {
      const r = await fulfillAll.mutateAsync()
      toast.success((r.lines ?? []).length === 0 ? t('sales.backorders.nothing') : t('sales.backorders.fulfilledAll', { units: r.totalReserved ?? 0, lines: (r.lines ?? []).length }))
    } catch (e) {
      toast.error(applyProblemDetails(e).title)
    }
  }

  return (
    <Panel
      flush
      icon={<IconCart />}
      title={t('sales.backorders.panel')}
      badge={list.isPending ? undefined : (list.data ?? []).length}
      actions={
        <Can perm="sales.backorder">
          <button type="button" className="btn flow" disabled={fulfillAll.isPending} onClick={() => void fulfillEverything()}>{t('sales.backorders.fulfillAll')}</button>
        </Can>
      }
    >
      <div className="pb">
        <div className="qrow tax-filters">
          <QBox value={q} onChange={setQ} placeholder={t('sales.backorders.search')} />
        </div>
        {list.isError ? (
          <p className="ferr" role="alert">{applyProblemDetails(list.error).title}</p>
        ) : list.isPending ? (
          <Spinner block />
        ) : (
          <DataTable
            label={t('sales.backorders.panel')}
            columns={columns}
            rows={list.data}
            rowKey={(b) => `${b.orderPublicId}-${b.lineId}`}
            defaultSort={{ id: 'waiting', desc: true }}
            onRowClick={(b) => onOpen(b.orderPublicId!)}
            empty={t('sales.backorders.empty')}
            rowActions={[
              {
                key: 'fulfill',
                label: t('sales.fulfill'),
                perm: 'sales.backorder',
                visible: (b) => (b.fulfillable ?? 0) > 0,
                onClick: (b) => void run(fulfillLine.mutateAsync({ id: b.orderPublicId!, lineId: b.lineId! }), t('sales.fulfilled', { sku: b.sku ?? '' })),
              },
              {
                key: 'close',
                label: t('sales.closeLine'),
                perm: 'sales.backorder',
                onClick: (b) => void run(closeLine.mutateAsync({ id: b.orderPublicId!, lineId: b.lineId! }), t('sales.lineClosed', { sku: b.sku ?? '' })),
              },
            ]}
          />
        )}
        <p className="help">{t('sales.backorders.help')}</p>
      </div>
    </Panel>
  )
}

export default function SalesOrdersScreen() {
  const t = useT()
  // Lote 225: la pestaña va en ?tab= (orders = sin parámetro) para que el Pulso y «Necesita tu atención» abran QuickBooks directo (?tab=quickbooks)
  const [params, setParams] = useSearchParams()
  const { permissions } = useAccess()
  const canQuickBooks = permAllowed(QUICKBOOKS_PERMS, permissions)
  // Lote 249: la bandeja «Por aprobar» (segunda aprobación de las modificaciones) es de quien tiene sales.modify.approve
  const canApprove = permAllowed('sales.modify.approve', permissions)
  // Lote 258: «Pendientes de autorización» (ventas a clientes con vencido): quien autoriza (orders.overdue_override) ve la cola; el vendedor (sales.create), las suyas
  const canAuthQueue = permAllowed('orders.overdue_override|sales.create', permissions)
  const raw = params.get('tab') as TabKey | null
  const tab: TabKey =
    raw && TAB_KEYS.includes(raw) && (raw !== 'quickbooks' || canQuickBooks) && (raw !== 'approvals' || canApprove) && (raw !== 'authorizations' || canAuthQueue) ? raw : 'orders'
  const setTab = (k: TabKey) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('qb')
        next.delete('request')
        if (k === 'orders') next.delete('tab')
        else next.set('tab', k)
        return next
      },
      { replace: true },
    )
  // Lote 67: el aviso del Pulso «Necesita tu atención» abre la orden directo (?order=<publicId>)
  const [openId, setOpenId] = useState<string | null | 'new'>(() => params.get('order') ?? (params.get('new') ? 'new' : null))
  const navigate = useNavigate()
  const [entryMode, setEntryMode] = useEntryMode()
  const resolveEntryMode = useResolveEntryMode()   // dentro de un clic se espera la preferencia del servidor (la copia del navegador puede estar vieja)
  const canCreate = useCan('sales.create')
  // un borrador se retoma en el modo de esta persona: con el asistente, en el paso donde iba; si no, en la ventana
  // Lote 258: un borrador que espera autorización no se retoma en el asistente (no se edita): se abre en la ventana, en solo lectura
  const openOrder = async (id: string, status?: string | null, awaiting?: boolean) => {
    if (status === 'DRAFT' && canCreate && !awaiting && (await resolveEntryMode()) === 'wizard') navigate(wizardPath(id))
    else setOpenId(id)
  }
  // Lote 82: devoluciones (la ficha por su id y el editor, opcionalmente sobre una orden)
  const [returnId, setReturnId] = useState<string | null>(null)
  const [newReturn, setNewReturn] = useState<{ orderId: string | null } | null>(null)
  // 2026-11-09: los filtros de la pestaña Órdenes viven aquí para que sobrevivan al cambio de pestaña
  const [orderFilters, setOrderFilters] = useState<OrdersFilterState>(EMPTY_ORDERS_FILTERS)
  return (
    <EditSignatureProvider>
    <div className="sales-screen">
      <div className="head">
        <div>
          <h1>{t('sales.title')}</h1>
          <p>{t('sales.subtitle')}</p>
        </div>
        <Can perm="sales.create">
          <div className="act">
            {/* 2026-11-11: UNA sola forma de crear la orden con dos modos (asistente por pasos o formulario completo); se abre el último modo de esta persona
                y dentro del borrador se puede cambiar al otro */}
            <button type="button" className="btn flow" onClick={async () => ((await resolveEntryMode()) === 'wizard' ? navigate(wizardPath()) : setOpenId('new'))}>{t('sales.new')}</button>
            <button type="button" className="btn" onClick={async () => { const m = (await resolveEntryMode()) === 'wizard' ? 'full' : 'wizard'; setEntryMode(m); if (m === 'wizard') navigate(wizardPath()); else setOpenId('new') }}>
              {t(entryMode === 'wizard' ? 'sales.modeFull' : 'sales.modeWizard')}
            </button>
          </div>
        </Can>
      </div>
      <Tabs<TabKey>
        label={t('sales.tabs.label')}
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'orders', label: t('sales.tabs.orders') },
          { key: 'backorders', label: t('sales.tabs.backorders') },
          { key: 'returns', label: t('sales.tabs.returns') },
          ...(canApprove ? [{ key: 'approvals' as const, label: t('salesChanges.tabs.approvals') }] : []),
          ...(canAuthQueue ? [{ key: 'authorizations' as const, label: t('salesAuth.tab') }] : []),
          ...(canQuickBooks ? [{ key: 'quickbooks' as const, label: t('sales.tabs.quickbooks') }] : []),
        ]}
      />
      {tab === 'orders' ? (
        <OrdersTab onOpen={openOrder} filters={orderFilters} onFilters={setOrderFilters} />
      ) : tab === 'backorders' ? (
        <BackordersTab onOpen={setOpenId} />
      ) : tab === 'approvals' ? (
        <PendingApprovalsTab />
      ) : tab === 'authorizations' ? (
        <AuthorizationsTab onOpenOrder={setOpenId} />
      ) : tab === 'quickbooks' ? (
        <QuickBooksTab />
      ) : (
        <ReturnsTab onOpen={setReturnId} onNew={() => setNewReturn({ orderId: null })} />
      )}
      {openId !== null && (
        <OrderModal
          key={openId}
          publicId={openId === 'new' ? null : openId}
          onClose={() => setOpenId(null)}
          onOpenOrder={setOpenId}
          onReturn={(orderId) => {
            setOpenId(null)
            setNewReturn({ orderId })
          }}
        />
      )}
      {newReturn && (
        <ReturnEditor
          orderPublicId={newReturn.orderId}
          onClose={() => setNewReturn(null)}
          onSaved={(id) => {
            setNewReturn(null)
            setTab('returns')
            setReturnId(id)
          }}
        />
      )}
      {returnId !== null && <ReturnModal key={returnId} id={returnId} onClose={() => setReturnId(null)} />}
    </div>
    </EditSignatureProvider>
  )
}
