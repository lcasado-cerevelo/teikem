// Lote 264 — tablero de despacho por orden (Ajustes → Operación → Modo de despacho = «Por orden»), dentro de «Recolección y empaque» (`/warehouse/pick-batches`).
// De arriba abajo:
// 1. Lo que en el modo por lotes va a la derecha, a todo el ancho: la lista por documento (con sus filtros) y la de movimientos. En este modo NO hay recolección
//    libre, ni Maestras, ni «Recolectar juntos», ni Empacar (el empaque y el label se hacen en otro programa). «Despacho manual» queda en una ventana, solo si la
//    compañía no exige documento para despachar (`dispatchRequirement` = FREE) y con warehouse.issue.
// 2. El tablero (pickbatches.view + sales.view, SALES_ORDERS): UN solo filtro (buscador, nivel con «Sin zona», zona, solo urgentes, Desde/Hasta de «Despachados»
//    y almacén) para las tres listas; «Imprimir todas» (TODAS las de las dos columnas, en el orden del tablero, un solo PDF; con más de 100 avisa y pide confirmación
//    porque se piden en tandas de 100) y las columnas «Sale hoy» / «Sale después» con una tarjeta por orden (número, cliente, a dónde va, urgente, total, imprimir y
//    «Recolectar» = el despacho de la orden sin la pregunta de después). Las que esperan la aprobación del cliente no llegan: el servidor las deja fuera. Al
//    recolectar se vuelve a leer el tablero: la orden sale de su columna y entra en «Despachados».
// 3. «Despachados»: tabla paginada por el servidor (con `exportRows`: ordenar y exportar leen TODO el filtro) con la reimpresión del documento.
// Con `?order=<publicId>` (enlace del aviso al almacén) la tarjeta de esa orden se resalta y se trae a la vista.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Can, ModuleGate, useCan } from '../../../kernel/access'
import { useTenantSettings } from '../../../kernel/catalogs/api'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import {
  Chip,
  ConfirmDialog,
  DataTable,
  DateRangeFilter,
  Filters,
  IconBasket,
  IconDoc,
  IconPrint,
  Modal,
  Panel,
  QBox,
  SearchSelect,
  SelectFilter,
  Spinner,
  Tabs,
  type DataColumn,
  type RowAction,
} from '../../../kernel/ui'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useDispatchZones } from '../../drivers/api'
import { useZoneGroupOptions } from '../../fleet/api'
import { DispatchDayBadges } from '../../sales/DispatchZoneBadges'
import { dispatchDayOf } from '../../sales/dispatchZoneRules'
import { SalesDispatchFlow } from '../../sales/SalesDispatchFlow'
import { useWarehouses } from '../api'
import { CollectPanel } from '../CollectPanel'
import { ToggleFilter } from '../filterControls'
import { useDebounced } from '../lineRules'
import { PickBatchesPanel } from '../PickBatchesPanel'
import { PickDocumentsPanel } from '../PickDocumentsPanel'
import {
  DISPATCHED_PAGE_SIZE,
  NO_ZONE,
  batchesText,
  boardFiltersActive,
  boardQuery,
  canCollectItem,
  emptyBoardFilters,
  printAllIds,
  whereOf,
  zoneLevelText,
  type BoardFilters,
} from './boardRules'
import { exportDispatched, useDispatchBoard, type BoardItem } from './dispatchBoardApi'
import { OrderDispatchContext } from './orderDispatchContext'
import { useDispatchDocPrint } from './useDispatchDocPrint'
import './dispatchBoard.css'

const VIEWS = ['documents', 'moves'] as const
type ViewKey = (typeof VIEWS)[number]
const NO_ITEMS: BoardItem[] = []
/** Filas de la lista de arriba al abrir: corta, para que el tablero quede a la vista (el selector «Filas por página» sigue ahí). */
const TOP_PAGE_SIZE = 10
const DISPATCHED_PRESETS = ['today', 'yesterday', 'last7', 'thisWeek', 'lastWeek', 'last30', 'thisMonth', 'lastMonth', 'custom'] as const

export function DispatchBoard() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const view: ViewKey = params.get('view') === 'moves' ? 'moves' : 'documents'
  const setView = (v: ViewKey) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (v === 'moves') next.set('view', v)
        else next.delete('view')
        return next
      },
      { replace: true },
    )
  const canIssue = useCan('warehouse.issue')
  const settings = useTenantSettings()
  const requirement = settings.data?.dispatchRequirement ?? 'FREE'
  const [manualOpen, setManualOpen] = useState(false)
  const [highlight, setHighlight] = useState<string | null>(null)

  return (
    <OrderDispatchContext.Provider value>
      <div className="dspb">
        <section className="dspb-top" aria-label={t('dispatchBoard.topLabel')}>
          <div className="dspb-toolbar">
            <Tabs<ViewKey>
              label={t('warehouse.pickBatches.docs.viewLabel')}
              value={view}
              onChange={setView}
              tabs={[
                { key: 'documents', label: t('warehouse.pickBatches.docs.viewDocuments') },
                { key: 'moves', label: t('warehouse.pickBatches.docs.viewMoves') },
              ]}
            />
            {canIssue && requirement === 'FREE' && (
              <button type="button" className="btn sm" onClick={() => setManualOpen(true)}>
                {t('dispatchBoard.manual.button')}
              </button>
            )}
          </div>
          {view === 'documents' ? <PickDocumentsPanel highlight={highlight} initialPageSize={TOP_PAGE_SIZE} /> : <PickBatchesPanel highlight={highlight} />}
        </section>

        <ModuleGate module="SALES_ORDERS">
          <Can perm="sales.view">
            <BoardSection />
          </Can>
        </ModuleGate>

        {manualOpen && (
          <Modal
            open
            size="lg"
            title={t('dispatchBoard.manual.title')}
            onClose={() => setManualOpen(false)}
            footer={
              <button type="button" className="btn" onClick={() => setManualOpen(false)}>
                {t('common.close')}
              </button>
            }
          >
            <div className="pb dspb-manual">
              <CollectPanel
                manualOnly
                onCollected={(b) => {
                  setHighlight(b.publicId ?? null)
                  setManualOpen(false)
                  setView('moves')
                }}
              />
            </div>
          </Modal>
        )}
      </div>
    </OrderDispatchContext.Provider>
  )
}

/** El tablero: filtro único, «Imprimir todas», las dos columnas y «Despachados». */
function BoardSection() {
  const t = useT()
  const f = useFormat()
  const today = f.today()
  const [params] = useSearchParams()
  const focusOrder = params.get('order')
  const canFleet = useCan('fleet.view')
  const [filters, setFilters] = useState<BoardFilters>(() => emptyBoardFilters(today))
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DISPATCHED_PAGE_SIZE)
  const [collecting, setCollecting] = useState<BoardItem | null>(null)
  const search = useDebounced(filters.q.trim())
  const query = useMemo(() => boardQuery(filters, page, pageSize, search), [filters, page, pageSize, search])
  const board = useDispatchBoard(query)
  const printer = useDispatchDocPrint()

  const levelsQ = useZoneGroupOptions(canFleet)
  const zonesQ = useDispatchZones(false, canFleet)
  const warehouses = useWarehouses({ includeInactive: false }, { handleAccessDenied: false })
  const levelOptions = useMemo(
    () => [{ value: NO_ZONE, label: t('dispatchBoard.filters.noZone') }, ...(levelsQ.data ?? []).map((g) => ({ value: String(g.id), label: g.name ? `${g.code} · ${g.name}` : (g.code ?? '') }))],
    [levelsQ.data, t],
  )
  const zoneOptions = useMemo(() => (zonesQ.data ?? []).map((z) => ({ value: String(z.id), label: z.name ? `${z.code} · ${z.name}` : (z.code ?? '') })), [zonesQ.data])
  const warehouseOptions = useMemo(() => (warehouses.data ?? []).map((w) => ({ value: w.publicId ?? '', label: w.name ? `${w.code} · ${w.name}` : (w.code ?? '') })), [warehouses.data])

  const set =
    <K extends keyof BoardFilters>(key: K) =>
    (value: BoardFilters[K]) => {
      setPage(1)
      setFilters((prev) => ({ ...prev, [key]: value }))
    }

  const todayItems = board.data?.today ?? NO_ITEMS
  const laterItems = board.data?.later ?? NO_ITEMS
  const all = printAllIds(board.data)
  const dispatched = board.data?.dispatched
  const exportQuery = useMemo(() => ({ ...query, skip: undefined, take: undefined }), [query])

  const [confirmMany, setConfirmMany] = useState(false)
  // más de una tanda: primero el aviso con el total; si no, directo a imprimir
  const printAll = () => {
    if (all.ids.length === 0) return
    if (all.batches > 1) setConfirmMany(true)
    else void printer.print(all.ids)
  }

  const errorText = board.error ? applyProblemDetails(board.error).title : null

  return (
    <>
      <Panel
        icon={<IconBasket />}
        title={t('dispatchBoard.title')}
        subtitle={t('dispatchBoard.help')}
        badge={board.data ? todayItems.length + laterItems.length : undefined}
      >
        <div className="dspb-filters">
          <Filters
            onClear={
              boardFiltersActive(filters, today)
                ? () => {
                    setPage(1)
                    setFilters(emptyBoardFilters(today))
                  }
                : undefined
            }
          >
            <SearchSelect label={t('dispatchBoard.filters.level')} options={levelOptions} value={filters.levels} onChange={set('levels')} />
            {zonesQ.isSuccess && <SearchSelect label={t('dispatchBoard.filters.zone')} options={zoneOptions} value={filters.zones} onChange={set('zones')} />}
            <ToggleFilter label={t('dispatchBoard.filters.urgentOnly')} checked={filters.urgentOnly} onChange={set('urgentOnly')} />
            <DateRangeFilter
              label={t('dispatchBoard.filters.dispatched')}
              value={{ from: filters.from, to: filters.to }}
              presets={[...DISPATCHED_PRESETS]}
              onChange={(r) => {
                setPage(1)
                setFilters((prev) => ({ ...prev, from: r.from || today, to: r.to || r.from || today }))
              }}
            />
            {warehouseOptions.length > 1 && <SelectFilter label={t('dispatchBoard.filters.warehouse')} value={filters.warehouse} onChange={set('warehouse')} options={warehouseOptions} />}
          </Filters>
          <div className="dspb-q">
            <QBox value={filters.q} onChange={set('q')} placeholder={t('dispatchBoard.filters.searchPlaceholder')} />
          </div>
        </div>

        {errorText ? (
          <p className="ferr" role="alert">
            {errorText}
          </p>
        ) : (
          <>
            <div className="dspb-bar">
              <span className="dspb-counts" aria-live="polite">
                {t('dispatchBoard.counts', { today: todayItems.length, later: laterItems.length })}
              </span>
              <button type="button" className="btn sm" disabled={all.ids.length === 0 || printer.busy} onClick={printAll}>
                <IconPrint /> {printer.busy ? t('dispatchBoard.print.busy') : t('dispatchBoard.print.all', { n: all.ids.length })}
              </button>
            </div>
            <div className="dspb-cols">
              <BoardColumn
                kind="today"
                title={t('dispatchBoard.columns.today')}
                empty={t('dispatchBoard.columns.todayEmpty')}
                items={todayItems}
                loading={board.isPending}
                focus={focusOrder}
                today={today}
                busy={printer.busy}
                onPrint={(it) => void printer.print([it.publicId!])}
                onCollect={setCollecting}
              />
              <BoardColumn
                kind="later"
                title={t('dispatchBoard.columns.later')}
                empty={t('dispatchBoard.columns.laterEmpty')}
                items={laterItems}
                loading={board.isPending}
                focus={focusOrder}
                today={today}
                busy={printer.busy}
                onPrint={(it) => void printer.print([it.publicId!])}
                onCollect={setCollecting}
              />
            </div>
          </>
        )}
      </Panel>

      <DispatchedPanel
        items={dispatched?.items ?? NO_ITEMS}
        total={dispatched?.total ?? 0}
        loading={board.isPending}
        page={page}
        pageSize={pageSize}
        onPage={setPage}
        onPageSize={(n) => {
          setPageSize(n)
          setPage(1)
        }}
        exportRows={() => exportDispatched(exportQuery)}
        busy={printer.busy}
        onPrint={(it) => void printer.print([it.publicId!])}
      />

      <ConfirmDialog
        open={confirmMany}
        title={t('dispatchBoard.print.manyTitle', { n: all.ids.length })}
        message={t('dispatchBoard.print.manyMessage', { n: all.ids.length, batches: all.batches })}
        confirmLabel={t('dispatchBoard.print.manyConfirm', { n: all.ids.length })}
        onConfirm={() => {
          // se cierra enseguida; el botón queda en «Imprimiendo…» mientras llegan las tandas
          void printer.print(all.ids)
        }}
        onClose={() => setConfirmMany(false)}
      />

      {collecting && (
        <SalesDispatchFlow
          orderPublicId={collecting.publicId!}
          skipNext
          onClose={() => setCollecting(null)}
          onDone={() => {
            setCollecting(null)
            void board.refetch()
          }}
        />
      )}
    </>
  )
}

interface BoardColumnProps {
  kind: 'today' | 'later'
  title: string
  empty: string
  items: BoardItem[]
  loading: boolean
  focus: string | null
  today: string
  busy: boolean
  onPrint: (item: BoardItem) => void
  onCollect: (item: BoardItem) => void
}

function BoardColumn({ kind, title, empty, items, loading, focus, today, busy, onPrint, onCollect }: BoardColumnProps) {
  const headId = `dspb-col-${kind}`
  return (
    <section className={`dspb-col dspb-col-${kind}`} aria-labelledby={headId}>
      <h3 id={headId} className="dspb-colhead">
        <span>{title}</span>
        <span className="dspb-colcount">{items.length}</span>
      </h3>
      {loading ? (
        <Spinner block />
      ) : items.length === 0 ? (
        <p className="dspb-colempty">{empty}</p>
      ) : (
        <ul className="dspb-list">
          {items.map((it) => (
            <BoardCard key={it.publicId} item={it} kind={kind} focused={focus === it.publicId} today={today} busy={busy} onPrint={onPrint} onCollect={onCollect} />
          ))}
        </ul>
      )}
    </section>
  )
}

function WhereChip({ item }: { item: BoardItem }) {
  const t = useT()
  const where = whereOf(item)
  if (where === 'pickup') return <Chip tone="cap">{t('dispatchBoard.card.pickup')}</Chip>
  if (where === 'none') return <Chip tone="cap">{t('dispatchBoard.card.noZone')}</Chip>
  return (
    <Chip tone="neutral" title={item.dispatchZoneName ?? undefined}>
      {zoneLevelText(item)}
    </Chip>
  )
}

interface BoardCardProps {
  item: BoardItem
  kind: 'today' | 'later'
  focused: boolean
  today: string
  busy: boolean
  onPrint: (item: BoardItem) => void
  onCollect: (item: BoardItem) => void
}

function BoardCard({ item, kind, focused, today, busy, onPrint, onCollect }: BoardCardProps) {
  const t = useT()
  const f = useFormat()
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: 'center' })
  }, [focused])
  const number = item.number ?? ''
  const day = dispatchDayOf(item, today)
  const cls = ['dspb-card', item.isUrgent ? 'dspb-card-urgent' : '', focused ? 'dspb-card-focus' : ''].filter(Boolean).join(' ')
  return (
    <li ref={ref} className={cls} data-order={number}>
      <div className="dspb-card-main">
        <div className="dspb-card-head">
          <Link className="ref dspb-num" to={`/sales-orders?order=${item.publicId}`}>
            {number}
          </Link>
          {item.isUrgent && <Chip tone="fail">{t('dispatchBoard.card.urgent')}</Chip>}
          <span className="dspb-total">{f.money(item.total ?? 0)}</span>
        </div>
        {/* un solo renglón con puntos suspensivos: el nombre resaltado y, en texto tenue, el número y el pueblo */}
        <div className="dspb-client" title={[item.clientName, item.clientCode, item.consigneeCity].filter(Boolean).join(' · ')}>
          <b>{item.clientName ?? '—'}</b>
          {[item.clientCode, item.consigneeCity].filter(Boolean).map((x) => ` · ${x}`).join('')}
        </div>
        <div className="dspb-meta">
          <WhereChip item={item} />
          {kind === 'later' && <DispatchDayBadges info={item} />}
          {kind === 'today' && day?.late && day.date && (
            <Chip tone="warn" title={t('salesZone.day.lateHelp', { date: f.date(day.date) })}>
              {t('dispatchBoard.card.late', { date: f.date(day.date) })}
            </Chip>
          )}
          <span className="dspb-dim">{t('dispatchBoard.card.lines', { n: item.lineCount ?? 0 })}</span>
          {item.dispatchDocumentNumber && (
            <span className="dspb-dim" title={t('dispatchBoard.card.printedHelp', { n: item.dispatchDocumentPrintCount ?? 0 })}>
              {t('dispatchBoard.card.doc', { number: item.dispatchDocumentNumber, n: item.dispatchDocumentPrintCount ?? 0 })}
            </span>
          )}
        </div>
      </div>
      <div className="dspb-card-acts">
        <button
          type="button"
          className="btn sm dspb-iconbtn"
          disabled={busy}
          aria-label={t('dispatchBoard.card.print', { number })}
          title={t('dispatchBoard.card.print', { number })}
          onClick={() => onPrint(item)}
        >
          <IconPrint />
        </button>
        <Can perm="warehouse.pick">
          {canCollectItem(item) && (
            <button type="button" className="btn sm flow" aria-label={t('dispatchBoard.card.collectOf', { number })} onClick={() => onCollect(item)}>
              {t('dispatchBoard.card.collect')}
            </button>
          )}
        </Can>
      </div>
    </li>
  )
}

interface DispatchedPanelProps {
  items: BoardItem[]
  total: number
  loading: boolean
  page: number
  pageSize: number
  onPage: (p: number) => void
  onPageSize: (n: number) => void
  exportRows: () => ReturnType<typeof exportDispatched>
  busy: boolean
  onPrint: (item: BoardItem) => void
}

function DispatchedPanel({ items, total, loading, page, pageSize, onPage, onPageSize, exportRows, busy, onPrint }: DispatchedPanelProps) {
  const t = useT()
  const f = useFormat()
  const columns = useMemo<DataColumn<BoardItem>[]>(
    () => [
      {
        id: 'number',
        header: t('dispatchBoard.dispatched.order'),
        cell: (r) => (
          <span className="dspb-numcell">
            <Link className="ref" to={`/sales-orders?order=${r.publicId}`}>
              {r.number}
            </Link>
            {r.statusLabel && <Chip color={r.statusColor ?? undefined}>{r.statusLabel}</Chip>}
          </span>
        ),
        sortValue: (r) => r.number ?? '',
        exportValue: (r) => `${r.number ?? ''}${r.statusLabel ? ` · ${r.statusLabel}` : ''}`,
        card: 'title',
      },
      {
        id: 'client',
        header: t('dispatchBoard.dispatched.client'),
        cell: (r) => (r.clientCode ? `${r.clientName ?? ''} · ${r.clientCode}` : (r.clientName ?? '—')),
        sortValue: (r) => r.clientName ?? '',
      },
      {
        id: 'where',
        header: t('dispatchBoard.dispatched.where'),
        cell: (r) => <WhereChip item={r} />,
        sortValue: (r) => zoneLevelText(r) ?? '',
        exportValue: (r) => (whereOf(r) === 'pickup' ? t('dispatchBoard.card.pickup') : (zoneLevelText(r) ?? t('dispatchBoard.card.noZone'))),
      },
      {
        id: 'collected',
        header: t('dispatchBoard.dispatched.collectedAt'),
        cell: (r) => (r.lastCollectedAtUtc ? f.dateTime(r.lastCollectedAtUtc) : '—'),
        sortValue: (r) => r.lastCollectedAtUtc ?? '',
      },
      { id: 'batches', header: t('dispatchBoard.dispatched.batches'), cell: (r) => batchesText(r) || '—', sortValue: (r) => batchesText(r) },
      {
        id: 'doc',
        header: t('dispatchBoard.dispatched.document'),
        cell: (r) => (r.dispatchDocumentNumber ? t('dispatchBoard.card.doc', { number: r.dispatchDocumentNumber, n: r.dispatchDocumentPrintCount ?? 0 }) : t('dispatchBoard.dispatched.notPrinted')),
        sortValue: (r) => r.dispatchDocumentNumber ?? '',
      },
      { id: 'total', header: t('dispatchBoard.dispatched.total'), cell: (r) => f.money(r.total ?? 0), sortValue: (r) => r.total ?? 0, align: 'end' },
    ],
    [t, f],
  )
  const rowActions = useMemo<RowAction<BoardItem>[]>(
    () => [{ key: 'reprint', label: t('dispatchBoard.dispatched.reprint'), icon: <IconPrint />, disabled: () => busy, onClick: (r) => onPrint(r) }],
    [t, busy, onPrint],
  )
  return (
    <Panel flush icon={<IconDoc />} title={t('dispatchBoard.dispatched.title')} badge={total}>
      <DataTable
        label={t('dispatchBoard.dispatched.title')}
        columns={columns}
        rows={items}
        rowKey={(r) => r.publicId ?? r.number ?? ''}
        loading={loading}
        page={page}
        pageSize={pageSize}
        total={total}
        onPage={onPage}
        onPageSize={onPageSize}
        exportRows={exportRows}
        rowActions={rowActions}
        empty={t('dispatchBoard.dispatched.empty')}
      />
    </Panel>
  )
}
