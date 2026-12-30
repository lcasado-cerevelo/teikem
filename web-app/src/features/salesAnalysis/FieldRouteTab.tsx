// Lote 256 — «Análisis de ventas › Ruta del vendedor» (`?tab=field`; sales.analysis.view|manage + SALES_ORDERS). Las jornadas que el vendedor abre en la
// app móvil («Ruta de visitas»): filtros (período con atajos, vendedor, ruta de venta), tarjetas de totales, tabla de jornadas, el detalle de una jornada
// (`?session=<publicId>`: plano con el camino y las visitas numeradas, y la tabla de visitas con todos sus datos), la cobertura de los clientes asignados y
// los que faltan por visitar. «Exportar a Excel» (Jornadas, Visitas del período y Cobertura) e «Imprimir». Solo lectura.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Can } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n/useT'
import { IconChevronRight } from '../../kernel/ui/actionIcons'
import { Chip } from '../../kernel/ui/Chip'
import { DataTable, type DataColumn } from '../../kernel/ui/DataTable'
import type { DateRange } from '../../kernel/ui/dateRange'
import { EmptyState } from '../../kernel/ui/EmptyState'
import { DateRangeFilter, Filters, SelectFilter } from '../../kernel/ui/Filters'
import { Panel } from '../../kernel/ui/Panel'
import { RouteMap } from '../../kernel/ui/RouteMap'
import { Spinner } from '../../kernel/ui/Spinner'
import { toast } from '../../kernel/ui/toast'
import { useElementWidth } from '../../kernel/ui/useElementWidth'
import { CARDS_QUERY, useMediaQuery } from '../../kernel/ui/useMediaQuery'
import { fetchFieldCoverage, fetchFieldSessions, useFieldCoverage, useFieldDays, useFieldSession, type FieldQuery } from './fieldRouteApi'
import { buildFieldWorkbook } from './fieldRouteExcel'
import {
  COVERAGE_LEVEL_TONE,
  FIELD_PRESETS,
  DURATION_SOURCE_TONE,
  coverageLevel,
  defaultFieldPeriod,
  durationSourceKey,
  endReasonKey,
  endSortValue,
  formatKm,
  formatMeters,
  formatMinutes,
  isUntracked,
  kmSortValue,
  leftSortValue,
  modeKey,
  notVisitedRows,
  pathPoints,
  periodIssue,
  sourceKey,
  visitStops,
  type FieldCoverage,
  type FieldCoverageSeller,
  type FieldDayRow,
  type FieldDays,
  type FieldVisit,
  type NotVisitedRow,
} from './fieldRouteRules'
import { downloadWorkbook, workbookFileName } from './salesAnalysisExcel'
import { useSalesRoutes } from './salesAnalysisApi'
import { KpiTiles, QueryError } from './SaParts'
import { useSaFormat } from './saFormat'
import './fieldRoute.css'

const NO_ROWS: never[] = []
const K = 'salesAnalysis.field'

/**
 * Las 18 columnas de «Jornadas» piden unos 1,320 px: en una laptop (1280 px con el menú abierto quedan ~990) la tabla se salía de la pantalla y «Con venta», «Sin venta» y
 * «Total» quedaban cortadas. Según el ancho del panel: completa; compacta (la hora va bajo la fecha y la ruta bajo el vendedor; clientes, ubicaciones y traslado se ven al abrir la jornada); o
 * tarjetas con todo. La exportación siempre lleva todas las columnas.
 */
const FULL_FROM_PX = 1400
const CARDS_BELOW_PX = 860
const COMPACT_HIDES = new Set(['start', 'end', 'route', 'clients', 'locations', 'travel'])
/** Las visitas de la jornada, igual: compacta, estos datos van en la segunda línea de otra columna (cadena y ruta bajo el cliente, el origen bajo la duración…). */
const COMPACT_VISIT_HIDES = new Set(['chain', 'route', 'durationSource', 'minPrev', 'orderNumbers'])
type PanelLayout = 'full' | 'compact' | 'cards'
/** Las mismas columnas con una segunda línea, más chica, bajo el valor de las que la traen. */
const withSecondLine = <T,>(columns: readonly DataColumn<T>[], second: Record<string, (row: T) => ReactNode>): DataColumn<T>[] =>
  columns.map((c) => {
    const line = second[c.id]
    return line
      ? {
          ...c,
          cell: (row: T) => (
            <>
              {c.cell(row)}
              <span className="frt-second">{line(row)}</span>
            </>
          ),
        }
      : c
  })
/** Cómo se pinta una de esas tablas según el ancho de su panel (0 = todavía sin medir: completa). */
const panelLayout = (width: number): PanelLayout => (width === 0 || width >= FULL_FROM_PX ? 'full' : width < CARDS_BELOW_PX ? 'cards' : 'compact')

export function FieldRouteTab() {
  const t = useT()
  return (
    <Can perm="sales.analysis.view|sales.analysis.manage" fallback={<p className="note frt-noaccess" role="alert">{t(`${K}.noAccess`)}</p>}>
      <FieldRouteBody />
    </Can>
  )
}

function FieldRouteBody() {
  const t = useT()
  const f = useFormat()
  const [params, setParams] = useSearchParams()
  const [period, setPeriod] = useState<DateRange>(() => defaultFieldPeriod({ today: f.today(), weekStartDay: f.settings.weekStartDay }))
  const [userId, setUserId] = useState('')
  const [routeId, setRouteId] = useState('')
  const issue = periodIssue(period)
  const query: FieldQuery = useMemo(() => ({ from: period.from, to: period.to, userId, salesRouteId: routeId }), [period, userId, routeId])
  const days = useFieldDays(query, !issue)
  const coverage = useFieldCoverage(period.from, period.to, userId, !issue)
  const routes = useSalesRoutes()
  const selected = params.get('session')
  const [exporting, setExporting] = useState(false)

  const select = (id: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (id) next.set('session', id)
        else next.delete('session')
        return next
      },
      { replace: true },
    )

  const data = days.data
  const sellers = data?.sellers ?? NO_ROWS
  const sellerOptions = useMemo(() => {
    const opts = sellers.map((s) => ({ value: String(s.userId ?? ''), label: s.name ?? '' }))
    return userId && !opts.some((o) => o.value === userId) ? [{ value: userId, label: userId }, ...opts] : opts
  }, [sellers, userId])
  const routeOptions = useMemo(() => (routes.data ?? []).map((r) => ({ value: String(r.id ?? ''), label: r.name ?? '' })), [routes.data])
  const defaultPeriod = defaultFieldPeriod({ today: f.today(), weekStartDay: f.settings.weekStartDay })
  const dirty = userId !== '' || routeId !== '' || period.from !== defaultPeriod.from || period.to !== defaultPeriod.to

  const exportXlsx = async () => {
    if (!data) return
    setExporting(true)
    try {
      const ids = (data.rows ?? []).map((r) => r.sessionPublicId ?? '').filter(Boolean)
      const sessions = await fetchFieldSessions(ids)
      const cov = coverage.data ?? (await fetchFieldCoverage(period.from, period.to, userId))
      await downloadWorkbook(
        (XLSX) =>
          buildFieldWorkbook(XLSX, {
            days: data,
            sessions,
            coverage: cov,
            t,
            fmt: { date: (v) => (v ? f.date(v) : ''), time: (v) => (v ? f.time(v) : '') },
          }),
        workbookFileName(t(`${K}.xlsxFile`, { from: data.from ?? period.from, to: data.to ?? period.to })),
      )
    } catch (e) {
      toast.error(applyProblemDetails(e).title)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="sa-tab frt frt-print">
      <div className="sa-toolbar sa-noprint">
        <Filters label={t(`${K}.filters`)} onClear={dirty ? () => (setPeriod(defaultPeriod), setUserId(''), setRouteId('')) : undefined}>
          <DateRangeFilter label={t(`${K}.period`)} value={period} onChange={setPeriod} presets={FIELD_PRESETS} />
          <SelectFilter label={t(`${K}.seller`)} value={userId} onChange={setUserId} options={sellerOptions} allLabel={t(`${K}.allSellers`)} />
          <SelectFilter label={t(`${K}.route`)} value={routeId} onChange={setRouteId} options={routeOptions} allLabel={t(`${K}.allRoutes`)} />
        </Filters>
        <div className="sa-toolbar-act">
          <button type="button" className="btn" onClick={() => void exportXlsx()} disabled={!data || exporting || !!issue}>
            {exporting ? t('salesAnalysis.exporting') : t('salesAnalysis.exportXlsx')}
          </button>
          <button type="button" className="btn" onClick={() => window.print()} disabled={!data || !!issue}>
            {t(`${K}.print`)}
          </button>
        </div>
      </div>
      <p className="frt-printhead">
        <strong>{t(`${K}.printTitle`)}</strong> · {t(`${K}.xlsx.period`, { from: f.date(period.from), to: f.date(period.to) })}
      </p>
      {issue ? (
        <p className="ferr" role="alert">
          {t(`${K}.periodIssue.${issue}`)}
        </p>
      ) : days.isError ? (
        <QueryError error={days.error} />
      ) : !data ? (
        <Spinner block label={t('common.loading')} />
      ) : (
        <>
          <FieldKpis data={data} loading={days.isFetching} />
          <SessionsPanel rows={data.rows ?? NO_ROWS} selected={selected} onSelect={select} />
          {selected && <SessionDetail key={selected} publicId={selected} onClose={() => select(null)} />}
          <CoveragePanels query={coverage} />
        </>
      )}
      {days.isFetching && data && (
        <span className="sr-only" role="status">
          {t('common.loading')}
        </span>
      )}
    </div>
  )
}

function FieldKpis({ data, loading }: { data: FieldDays; loading: boolean }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const tot = data.totals ?? {}
  return (
    <KpiTiles
      label={t(`${K}.kpis`)}
      loading={loading}
      items={[
        { key: 'sessions', label: t(`${K}.kpi.sessions`), value: f.number(tot.sessions ?? 0) },
        { key: 'sellers', label: t(`${K}.kpi.sellers`), value: f.number(tot.sellers ?? 0) },
        { key: 'visits', label: t(`${K}.kpi.visits`), value: f.number(tot.visitCount ?? 0) },
        { key: 'clients', label: t(`${K}.kpi.clients`), value: f.number(tot.clientCount ?? 0) },
        { key: 'locations', label: t(`${K}.kpi.locations`), value: f.number(tot.locationsUpdated ?? 0) },
        { key: 'km', label: t(`${K}.kpi.km`), value: formatKm(tot.km ?? 0, f.number, t) },
        { key: 'field', label: t(`${K}.kpi.field`), value: formatMinutes(tot.fieldMinutes ?? 0, t) },
        { key: 'visitTime', label: t(`${K}.kpi.visitTime`), value: formatMinutes(tot.visitMinutes ?? 0, t) },
        { key: 'travel', label: t(`${K}.kpi.travel`), value: formatMinutes(tot.travelMinutes ?? 0, t) },
        // 2026-12-15 (requerimiento 12): promedio por visita y visitas con y sin venta
        { key: 'avgVisit', label: t(`${K}.kpi.avgVisit`), value: formatMinutes(tot.avgVisitMinutes, t) },
        { key: 'withOrder', label: t(`${K}.kpi.withOrder`), value: f.number(tot.visitsWithOrder ?? 0) },
        { key: 'withoutOrder', label: t(`${K}.kpi.withoutOrder`), value: f.number(tot.visitsWithoutOrder ?? 0) },
        { key: 'orders', label: t(`${K}.kpi.orders`), value: f.number(tot.orderCount ?? 0) },
        { key: 'total', label: t(`${K}.kpi.total`), value: fm.money(tot.orderTotal ?? 0) },
      ]}
    />
  )
}

/** 2026-12-15 (requerimiento 12) — la etiqueta del origen de la duración de una visita (Medida, Estimada, Ajustada a mano); sin duración, «—». */
function DurationSourceChip({ minutes, source }: { minutes: number | null | undefined; source: string | null | undefined }) {
  const t = useT()
  const key = durationSourceKey(source)
  if (!key || minutes == null) return <span className="sa-muted">—</span>
  return (
    <Chip tone={DURATION_SOURCE_TONE[key]} title={t(`${K}.durationSourceHelp.${key}`)}>
      {t(`${K}.durationSource.${key}`)}
    </Chip>
  )
}

/** Chips del modo, «Abierta» y «Se cerró sola» de una jornada. */
function SessionChips({ row }: { row: Pick<FieldDayRow, 'mode' | 'isOpen' | 'endReason'> }) {
  const t = useT()
  const mode = modeKey(row.mode)
  return (
    <span className="frt-chips">
      <Chip tone={mode === 'track' ? 'route' : mode === 'notrack' ? 'neutral' : 'cap'} title={mode ? t(`${K}.modeHelp.${mode}`) : undefined}>
        {mode ? t(`${K}.mode.${mode}`) : (row.mode ?? '—')}
      </Chip>
      {row.isOpen && <Chip tone="warn">{t(`${K}.open`)}</Chip>}
      {!row.isOpen && endReasonKey(row.endReason) === 'autoClosed' && <Chip tone="neutral" title={t(`${K}.endReasonHelp.autoClosed`)}>{t(`${K}.endReason.autoClosed`)}</Chip>}
    </span>
  )
}

function SessionsPanel({ rows, selected, onSelect }: { rows: readonly FieldDayRow[]; selected: string | null; onSelect: (id: string) => void }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const boxRef = useRef<HTMLDivElement>(null)
  const width = useElementWidth(boxRef)
  const allColumns = useMemo<DataColumn<FieldDayRow>[]>(
    () => [
      { id: 'date', header: t(`${K}.col.date`), cell: (r) => f.date(r.date), sortValue: (r) => `${r.date ?? ''}|${r.startedAtUtc ?? ''}`, exportValue: (r) => f.date(r.date) },
      { id: 'seller', header: t(`${K}.col.seller`), cell: (r) => r.userName ?? '', sortValue: (r) => r.userName ?? '', card: 'title' },
      { id: 'route', header: t(`${K}.col.route`), cell: (r) => r.salesRouteName || '—', sortValue: (r) => r.salesRouteName ?? '' },
      { id: 'mode', header: t(`${K}.col.mode`), cell: (r) => <SessionChips row={r} />, sortValue: (r) => `${r.mode ?? ''}|${r.isOpen ? 1 : 0}`, exportValue: (r) => (modeKey(r.mode) ? t(`${K}.mode.${modeKey(r.mode)}`) : (r.mode ?? '')) + (r.isOpen ? ` · ${t(`${K}.open`)}` : '') },
      { id: 'start', header: t(`${K}.col.start`), cell: (r) => <span className="frt-nw">{f.time(r.startedAtUtc)}</span>, sortValue: (r) => r.startedAtUtc ?? '' },
      { id: 'end', header: t(`${K}.col.end`), cell: (r) => (r.isOpen ? <span className="frt-open">{t(`${K}.open`)}</span> : <span className="frt-nw">{f.time(r.endedAtUtc)}</span>), sortValue: endSortValue, exportValue: (r) => (r.isOpen ? t(`${K}.open`) : f.time(r.endedAtUtc)) },
      { id: 'visits', header: t(`${K}.col.visits`), cell: (r) => f.number(r.visitCount ?? 0), sortValue: (r) => r.visitCount ?? 0, align: 'end', exportValue: (r) => r.visitCount ?? 0 },
      { id: 'clients', header: t(`${K}.col.clients`), cell: (r) => f.number(r.clientCount ?? 0), sortValue: (r) => r.clientCount ?? 0, align: 'end', exportValue: (r) => r.clientCount ?? 0 },
      { id: 'locations', header: t(`${K}.col.locationsShort`), cell: (r) => f.number(r.locationsUpdated ?? 0), sortValue: (r) => r.locationsUpdated ?? 0, align: 'end', exportValue: (r) => r.locationsUpdated ?? 0 },
      {
        id: 'km',
        header: t(`${K}.col.km`),
        cell: (r) => (
          <>
            {formatKm(r.km, f.number, t)}
            {r.kmEstimated && r.km != null && (
              <span className="frt-est" title={t(`${K}.kmEstimatedHelp`)}>
                {t(`${K}.approx`)}
              </span>
            )}
          </>
        ),
        sortValue: kmSortValue,
        align: 'end',
        exportValue: (r) => r.km ?? null,
      },
      { id: 'field', header: t(`${K}.col.field`), cell: (r) => formatMinutes(r.fieldMinutes, t), sortValue: (r) => r.fieldMinutes ?? 0, align: 'end', exportValue: (r) => r.fieldMinutes ?? 0 },
      {
        id: 'visitTime',
        header: t(`${K}.col.visitTime`),
        cell: (r) => (
          <>
            {formatMinutes(r.visitMinutes, t)}
            {r.hasEstimatedVisits && (r.visitMinutes ?? 0) > 0 && (
              <span className="frt-est" title={t(`${K}.estimatedHelp`)}>
                {t(`${K}.estimated`)}
              </span>
            )}
          </>
        ),
        sortValue: (r) => r.visitMinutes ?? 0,
        align: 'end',
        exportValue: (r) => r.visitMinutes ?? 0,
      },
      { id: 'travel', header: t(`${K}.col.travel`), cell: (r) => formatMinutes(r.travelMinutes, t), sortValue: (r) => r.travelMinutes ?? 0, align: 'end', exportValue: (r) => r.travelMinutes ?? 0 },
      { id: 'avgVisit', header: t(`${K}.col.avgVisit`), cell: (r) => formatMinutes(r.avgVisitMinutes, t), sortValue: (r) => r.avgVisitMinutes ?? null, align: 'end', exportValue: (r) => r.avgVisitMinutes ?? null },
      { id: 'withOrder', header: t(`${K}.col.withOrder`), cell: (r) => f.number(r.visitsWithOrder ?? 0), sortValue: (r) => r.visitsWithOrder ?? 0, align: 'end', exportValue: (r) => r.visitsWithOrder ?? 0 },
      { id: 'withoutOrder', header: t(`${K}.col.withoutOrder`), cell: (r) => f.number(r.visitsWithoutOrder ?? 0), sortValue: (r) => r.visitsWithoutOrder ?? 0, align: 'end', exportValue: (r) => r.visitsWithoutOrder ?? 0 },
      { id: 'orders', header: t(`${K}.col.orders`), cell: (r) => f.number(r.orderCount ?? 0), sortValue: (r) => r.orderCount ?? 0, align: 'end', exportValue: (r) => r.orderCount ?? 0 },
      { id: 'total', header: t(`${K}.col.total`), cell: (r) => fm.money(r.orderTotal ?? 0), sortValue: (r) => r.orderTotal ?? 0, align: 'end', exportValue: (r) => r.orderTotal ?? 0 },
    ],
    [t, f, fm],
  )
  const layout = panelLayout(width)
  const compact = layout === 'compact'
  const columns = useMemo(() => {
    if (!compact) return allColumns
    const second: Record<string, (r: FieldDayRow) => ReactNode> = {
      // la hora no se parte por la mitad; si no cabe el rango en una línea, baja la de salida
      date: (r) => (
        <>
          <span className="frt-nw">
            {f.time(r.startedAtUtc)}
            {!r.isOpen && r.endedAtUtc && ' –'}
          </span>
          {!r.isOpen && r.endedAtUtc && (
            <>
              {' '}
              <span className="frt-nw">{f.time(r.endedAtUtc)}</span>
            </>
          )}
        </>
      ),
      seller: (r) => r.salesRouteName,
    }
    return withSecondLine(
      allColumns.filter((c) => !COMPACT_HIDES.has(c.id)),
      second,
    )
  }, [allColumns, compact, f])
  return (
    <div ref={boxRef} className={compact ? 'frt-compact' : undefined}>
      <Panel title={t(`${K}.sessions`)} subtitle={t(`${K}.sessionsSub`)} badge={rows.length} flush>
        <DataTable
          label={t(`${K}.sessions`)}
          columns={columns}
          exportColumns={allColumns}
          forceCards={layout === 'cards'}
          rows={rows}
          rowKey={(r) => r.sessionPublicId ?? ''}
          onRowClick={(r) => r.sessionPublicId && onSelect(r.sessionPublicId)}
          rowClassName={(r) => (r.sessionPublicId === selected ? 'frt-sel' : undefined)}
          rowActions={[{ key: 'open', label: t(`${K}.openDetail`), icon: <IconChevronRight />, onClick: (r) => r.sessionPublicId && onSelect(r.sessionPublicId) }]}
          empty={<EmptyState title={t(`${K}.empty`)} body={t(`${K}.emptyBody`)} />}
        />
      </Panel>
    </div>
  )
}

function SessionDetail({ publicId, onClose }: { publicId: string; onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const q = useFieldSession(publicId)
  const ref = useRef<HTMLDivElement>(null)
  const layout = panelLayout(useElementWidth(ref))
  const cards = useMediaQuery(CARDS_QUERY)
  const [picked, setPicked] = useState<string | number | null>(null)

  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [publicId])

  const d = q.data
  const h = d?.header
  const visits = d?.visits ?? NO_ROWS
  const stops = useMemo(
    () => visitStops(visits, (v) => t(`${K}.pinLabel`, { n: v.seq ?? 0, code: v.clientCode ?? '', name: v.clientName ?? '', time: f.time(v.arrivedAtUtc) })),
    [visits, t, f],
  )
  const track = useMemo(() => pathPoints(d?.path), [d?.path])

  const allColumns = useMemo<DataColumn<FieldVisit>[]>(
    () => [
      { id: 'seq', header: t(`${K}.vcol.seq`), cell: (v) => <span className="frt-seq">{v.seq}</span>, sortValue: (v) => v.seq ?? 0, exportValue: (v) => v.seq ?? 0 },
      {
        id: 'client',
        header: t(`${K}.vcol.client`),
        cell: (v) => (
          <span className="frt-client">
            <span className="mono frt-code">{v.clientCode}</span>
            {v.clientName}
          </span>
        ),
        sortValue: (v) => v.clientName ?? '',
        exportValue: (v) => `${v.clientCode ?? ''} · ${v.clientName ?? ''}`,
        card: 'title',
      },
      { id: 'chain', header: t(`${K}.vcol.chain`), cell: (v) => v.chainName || '—', sortValue: (v) => v.chainName ?? '' },
      { id: 'route', header: t(`${K}.vcol.route`), cell: (v) => v.salesRouteName || '—', sortValue: (v) => v.salesRouteName ?? '' },
      { id: 'arrived', header: t(`${K}.vcol.arrived`), cell: (v) => <span className="frt-nw">{f.time(v.arrivedAtUtc)}</span>, sortValue: (v) => v.arrivedAtUtc ?? '' },
      {
        id: 'left',
        header: t(`${K}.vcol.left`),
        cell: (v) =>
          v.leftAtUtc ? (
            <>
              <span className="frt-nw">{f.time(v.leftAtUtc)}</span>
              {v.leftEstimated && (
                <span className="frt-est" title={t(`${K}.estimatedHelp`)}>
                  {t(`${K}.estimated`)}
                </span>
              )}
            </>
          ) : (
            '—'
          ),
        sortValue: leftSortValue,
        exportValue: (v) => (v.leftAtUtc ? `${f.time(v.leftAtUtc)}${v.leftEstimated ? ` (${t(`${K}.estimated`)})` : ''}` : ''),
      },
      {
        id: 'duration',
        header: t(`${K}.vcol.duration`),
        cell: (v) => <span className="frt-nw">{formatMinutes(v.durationMinutes, t)}</span>,
        sortValue: (v) => v.durationMinutes ?? null,
        align: 'end',
        exportValue: (v) => v.durationMinutes ?? null,
      },
      {
        id: 'durationSource',
        header: t(`${K}.vcol.durationSource`),
        // 2026-12-15 (requerimiento 12): la etiqueta del origen de la duración (medida, estimada o ajustada a mano)
        cell: (v) => <DurationSourceChip minutes={v.durationMinutes} source={v.durationSource} />,
        sortValue: (v) => v.durationSource ?? '',
        exportValue: (v) => (durationSourceKey(v.durationSource) ? t(`${K}.durationSource.${durationSourceKey(v.durationSource)}`) : ''),
      },
      {
        id: 'distance',
        header: t(`${K}.vcol.distance`),
        cell: (v) => <span title={v.distanceToClientM == null ? t(isUntracked(v) ? `${K}.untrackedHelp` : `${K}.noPrevLocation`) : undefined}>{formatMeters(v.distanceToClientM, f.number, t)}</span>,
        sortValue: (v) => v.distanceToClientM ?? null,
        align: 'end',
        exportValue: (v) => v.distanceToClientM ?? null,
      },
      {
        id: 'source',
        header: t(`${K}.vcol.source`),
        cell: (v) => {
          // sin rastreo (sin GPS): no tiene ubicación; se marca aquí porque no sale en el mapa
          if (isUntracked(v)) return <Chip tone="neutral" title={t(`${K}.untrackedHelp`)}>{t(`${K}.untracked`)}</Chip>
          const s = sourceKey(v.source)
          return <Chip tone={s === 'suggested' ? 'cap' : 'route'} title={s ? t(`${K}.sourceHelp.${s}`) : undefined}>{s ? t(`${K}.source.${s}`) : (v.source ?? '—')}</Chip>
        },
        sortValue: (v) => (isUntracked(v) ? 'ZZ' : (v.source ?? '')),
        exportValue: (v) => (isUntracked(v) ? t(`${K}.untracked`) : sourceKey(v.source) ? t(`${K}.source.${sourceKey(v.source)}`) : (v.source ?? '')),
      },
      {
        id: 'located',
        header: t(`${K}.vcol.located`),
        cell: (v) => (v.clientLocationUpdated ? <Chip tone="deliv">{t(`${K}.yes`)}</Chip> : <span className="sa-muted">{t(`${K}.no`)}</span>),
        sortValue: (v) => (v.clientLocationUpdated ? 1 : 0),
        exportValue: (v) => (v.clientLocationUpdated ? t(`${K}.yes`) : t(`${K}.no`)),
      },
      { id: 'kmPrev', header: t(`${K}.vcol.kmPrev`), cell: (v) => formatKm(v.kmFromPrevious, f.number, t), sortValue: (v) => v.kmFromPrevious ?? null, align: 'end', exportValue: (v) => v.kmFromPrevious ?? null },
      { id: 'minPrev', header: t(`${K}.vcol.minPrev`), cell: (v) => formatMinutes(v.minutesFromPrevious, t), sortValue: (v) => v.minutesFromPrevious ?? null, align: 'end', exportValue: (v) => v.minutesFromPrevious ?? null },
      {
        id: 'orders',
        header: t(`${K}.vcol.orders`),
        cell: (v) =>
          (v.orderCount ?? 0) > 0 ? (
            <span title={(v.orderNumbers ?? []).join(', ')}>{f.number(v.orderCount ?? 0)}</span>
          ) : (
            <span className="sa-muted">{t(`${K}.noSale`)}</span>
          ),
        sortValue: (v) => v.orderCount ?? 0,
        align: 'end',
        exportValue: (v) => v.orderCount ?? 0,
      },
      { id: 'orderNumbers', header: t(`${K}.vcol.orderNumbers`), cell: (v) => ((v.orderNumbers ?? []).length > 0 ? <span className="mono frt-nums">{(v.orderNumbers ?? []).join(', ')}</span> : '—'), sortValue: (v) => (v.orderNumbers ?? []).join(',') },
      { id: 'total', header: t(`${K}.vcol.total`), cell: (v) => fm.money(v.orderTotal ?? 0), sortValue: (v) => v.orderTotal ?? 0, align: 'end', exportValue: (v) => v.orderTotal ?? 0 },
      { id: 'note', header: t(`${K}.vcol.note`), cell: (v) => (v.note ? <span className="frt-note">{v.note}</span> : '—'), sortValue: (v) => v.note ?? '' },
    ],
    [t, f, fm],
  )
  const columns = useMemo(() => {
    if (layout !== 'compact') return allColumns
    const second: Record<string, (v: FieldVisit) => ReactNode> = {
      client: (v) => [v.chainName, v.salesRouteName].filter(Boolean).join(' · '),
      duration: (v) => <DurationSourceChip minutes={v.durationMinutes} source={v.durationSource} />,
      kmPrev: (v) => formatMinutes(v.minutesFromPrevious, t),
      orders: (v) => (v.orderNumbers ?? []).map((n) => <span key={n} className="mono frt-nums frt-line">{n}</span>),
    }
    return withSecondLine(
      allColumns.filter((c) => !COMPACT_VISIT_HIDES.has(c.id)),
      second,
    )
  }, [allColumns, layout, t])

  const mode = modeKey(h?.mode)
  const offMap = visits.filter(isUntracked).length
  const pathNote = !d
    ? null
    : (d.pathPointCount ?? 0) === 0
      ? mode === 'checkin' || mode === 'notrack'
        ? t(`${K}.pathNone.${mode}`)
        : t(`${K}.pathNone.track`)
      : d.pathReduced
        ? t(`${K}.pathReduced`, { shown: track.length, total: d.pathPointCount ?? 0 })
        : t(`${K}.pathPoints`, { n: d.pathPointCount ?? 0 })

  return (
    <div ref={ref} className={layout === 'compact' ? 'frt-detail frt-compact' : 'frt-detail'}>
      <Panel
        title={h ? t(`${K}.detailTitle`, { seller: h.userName ?? '', date: f.date(h.date) }) : t(`${K}.detail`)}
        actions={
          <button type="button" className="btn sm sa-noprint" onClick={onClose}>
            {t(`${K}.closeDetail`)}
          </button>
        }
      >
        {q.isError ? (
          <QueryError error={q.error} />
        ) : !d || !h ? (
          <Spinner block label={t('common.loading')} />
        ) : (
          <>
            <dl className="frt-facts" aria-label={t(`${K}.detailFacts`)}>
              <div>
                <dt>{t(`${K}.col.mode`)}</dt>
                <dd>
                  <SessionChips row={h} />
                </dd>
              </div>
              <div>
                <dt>{t(`${K}.col.route`)}</dt>
                <dd>{h.salesRouteName || '—'}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.start`)}</dt>
                <dd>{f.time(h.startedAtUtc)}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.end`)}</dt>
                <dd>{h.isOpen ? t(`${K}.open`) : `${f.time(h.endedAtUtc)}${endReasonKey(h.endReason) && mode !== 'notrack' ? ` · ${t(`${K}.endReason.${endReasonKey(h.endReason)}`)}` : ''}`}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.visits`)}</dt>
                <dd>{t(`${K}.visitsOfClients`, { visits: h.visitCount ?? 0, clients: h.clientCount ?? 0 })}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.locations`)}</dt>
                <dd>{f.number(h.locationsUpdated ?? 0)}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.km`)}</dt>
                <dd>
                  {formatKm(h.km, f.number, t)}
                  {h.kmEstimated && h.km != null && <span className="frt-est">{t(`${K}.approx`)}</span>}
                </dd>
              </div>
              <div>
                <dt>{t(`${K}.col.field`)}</dt>
                <dd>{formatMinutes(h.fieldMinutes, t)}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.visitTime`)}</dt>
                <dd>
                  {formatMinutes(h.visitMinutes, t)}
                  {h.hasEstimatedVisits && (h.visitMinutes ?? 0) > 0 && <span className="frt-est">{t(`${K}.estimated`)}</span>}
                </dd>
              </div>
              <div>
                <dt>{t(`${K}.col.travel`)}</dt>
                <dd>{formatMinutes(h.travelMinutes, t)}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.avgVisit`)}</dt>
                <dd>{formatMinutes(h.avgVisitMinutes, t)}</dd>
              </div>
              <div>
                <dt>{t(`${K}.visitsSale`)}</dt>
                <dd>{t(`${K}.visitsSaleValue`, { with: h.visitsWithOrder ?? 0, without: h.visitsWithoutOrder ?? 0 })}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.orders`)}</dt>
                <dd>{t(`${K}.ordersOf`, { n: h.orderCount ?? 0, total: fm.money(h.orderTotal ?? 0) })}</dd>
              </div>
            </dl>
            {/* una jornada «Sin rastreo» no tiene nada que pintar: sin mapa, solo la nota */}
            {mode !== 'notrack' && (
              <RouteMap
                className="frt-map"
                label={t(`${K}.mapLabel`, { seller: h.userName ?? '', date: f.date(h.date) })}
                stops={stops}
                track={track}
                selectedId={picked}
                onSelect={(id) => setPicked((p) => (p === id ? null : id))}
                height={cards ? 260 : 360}
                plainPins
                emptyHint={t(`${K}.mapEmptyHint`)}
                legendExtra={
                  <>
                    <span className="lp">
                      <i className="frt-lg-visit" aria-hidden="true" />
                      {t(`${K}.legendVisit`)}
                    </span>
                    {track.length > 1 && (
                      <span className="lp">
                        <i className="frt-lg-path" aria-hidden="true" />
                        {t(`${K}.legendPath`)}
                      </span>
                    )}
                  </>
                }
              />
            )}
            {pathNote && <p className="frt-pathnote">{pathNote}</p>}
            {offMap > 0 && mode !== 'notrack' && (
              <p className="frt-pathnote" data-testid="frt-offmap">
                {t(`${K}.untrackedOffMap`, { n: offMap })}
              </p>
            )}
            <h3 className="frt-h3">{t(`${K}.visitsTitle`, { n: visits.length })}</h3>
            <div className="frt-flush">
              <DataTable
                label={t(`${K}.visitsTable`)}
                columns={columns}
                exportColumns={allColumns}
                forceCards={layout === 'cards'}
                rows={visits}
                rowKey={(v) => v.visitPublicId ?? String(v.seq)}
                rowClassName={(v) => (picked != null && String(v.visitPublicId) === String(picked) ? 'frt-sel' : undefined)}
                onRowClick={(v) => setPicked((p) => (p === v.visitPublicId ? null : (v.visitPublicId ?? null)))}
                pagination={visits.length > 25}
                empty={<p className="sa-muted frt-novisits">{t(`${K}.noVisits`)}</p>}
              />
            </div>
          </>
        )}
      </Panel>
    </div>
  )
}

function CoverageBar({ pct }: { pct: number | null | undefined }) {
  const t = useT()
  const fm = useSaFormat()
  const level = coverageLevel(pct)
  if (level === 'none') return <span className="sa-muted">{t(`${K}.noAssigned`)}</span>
  return (
    <span className={`frt-cov l-${level}`}>
      <span className="frt-cov-track" aria-hidden="true">
        <span className="frt-cov-fill" style={{ width: `${Math.max(0, Math.min(100, pct ?? 0))}%` }} />
      </span>
      <Chip tone={COVERAGE_LEVEL_TONE[level]}>{fm.pct((pct ?? 0) / 100)}</Chip>
    </span>
  )
}

function CoveragePanels({ query }: { query: ReturnType<typeof useFieldCoverage> }) {
  const t = useT()
  const f = useFormat()
  const data: FieldCoverage | undefined = query.data
  const sellers = data?.sellers ?? NO_ROWS
  const missing = useMemo(() => notVisitedRows(data), [data])
  const tot = data?.totals ?? {}
  const sellerCols = useMemo<DataColumn<FieldCoverageSeller>[]>(
    () => [
      { id: 'seller', header: t(`${K}.ccol.seller`), cell: (s) => s.userName ?? '', sortValue: (s) => s.userName ?? '', card: 'title' },
      { id: 'assigned', header: t(`${K}.ccol.assigned`), cell: (s) => f.number(s.assignedClients ?? 0), sortValue: (s) => s.assignedClients ?? 0, align: 'end', exportValue: (s) => s.assignedClients ?? 0 },
      { id: 'visited', header: t(`${K}.ccol.visited`), cell: (s) => f.number(s.visitedClients ?? 0), sortValue: (s) => s.visitedClients ?? 0, align: 'end', exportValue: (s) => s.visitedClients ?? 0 },
      { id: 'missing', header: t(`${K}.ccol.missing`), cell: (s) => f.number(s.missingClients ?? 0), sortValue: (s) => s.missingClients ?? 0, align: 'end', exportValue: (s) => s.missingClients ?? 0 },
      { id: 'pct', header: t(`${K}.ccol.pct`), cell: (s) => <CoverageBar pct={s.coveragePct} />, sortValue: (s) => s.coveragePct ?? null, exportValue: (s) => (s.coveragePct == null ? null : s.coveragePct / 100) },
      { id: 'others', header: t(`${K}.ccol.others`), cell: (s) => f.number(s.otherClientsVisited ?? 0), sortValue: (s) => s.otherClientsVisited ?? 0, align: 'end', exportValue: (s) => s.otherClientsVisited ?? 0 },
    ],
    [t, f],
  )
  const missingCols = useMemo<DataColumn<NotVisitedRow>[]>(
    () => [
      { id: 'seller', header: t(`${K}.ccol.seller`), cell: (c) => c.userName, sortValue: (c) => c.userName },
      { id: 'code', header: t(`${K}.ccol.code`), cell: (c) => <span className="mono">{c.code}</span>, sortValue: (c) => c.code ?? '', exportValue: (c) => c.code ?? '' },
      { id: 'client', header: t(`${K}.ccol.client`), cell: (c) => c.name ?? '', sortValue: (c) => c.name ?? '', card: 'title' },
      {
        id: 'last',
        header: t(`${K}.ccol.lastVisit`),
        cell: (c) => (c.lastVisitAtUtc ? `${f.date(c.lastVisitAtUtc)} ${f.time(c.lastVisitAtUtc)}` : <span className="sa-muted">{t(`${K}.never`)}</span>),
        sortValue: (c) => c.lastVisitAtUtc ?? null,
        exportValue: (c) => (c.lastVisitAtUtc ? `${f.date(c.lastVisitAtUtc)} ${f.time(c.lastVisitAtUtc)}` : t(`${K}.never`)),
      },
      {
        id: 'location',
        header: t(`${K}.ccol.hasLocation`),
        cell: (c) => (c.hasLocation ? t(`${K}.yes`) : <span className="sa-muted">{t(`${K}.no`)}</span>),
        sortValue: (c) => (c.hasLocation ? 1 : 0),
        exportValue: (c) => (c.hasLocation ? t(`${K}.yes`) : t(`${K}.no`)),
      },
    ],
    [t, f],
  )
  if (query.isError)
    return (
      <Panel title={t(`${K}.coverage`)}>
        <QueryError error={query.error} />
      </Panel>
    )
  if (!data) return <Spinner block label={t('common.loading')} />
  return (
    <>
      <Panel
        title={t(`${K}.coverage`)}
        subtitle={t(`${K}.coverageSub`)}
        badge={sellers.length}
        flush
        footer={
          sellers.length > 0 ? (
            <span className="frt-covtot">
              {t(`${K}.coverageTotals`, { assigned: tot.assignedClients ?? 0, visited: tot.visitedClients ?? 0, missing: tot.missingClients ?? 0 })} <CoverageBar pct={tot.coveragePct} />
            </span>
          ) : undefined
        }
      >
        <DataTable
          label={t(`${K}.coverage`)}
          columns={sellerCols}
          rows={sellers}
          rowKey={(s) => s.userId ?? 0}
          pagination={false}
          empty={<p className="sa-muted frt-novisits">{t(`${K}.coverageEmpty`)}</p>}
        />
      </Panel>
      <Panel title={t(`${K}.notVisited`)} subtitle={t(`${K}.notVisitedSub`)} badge={missing.length} flush>
        <DataTable
          label={t(`${K}.notVisited`)}
          columns={missingCols}
          rows={missing}
          rowKey={(c) => `${c.userId}|${c.clientPublicId}`}
          empty={<p className="sa-muted frt-novisits">{t(`${K}.allVisited`)}</p>}
        />
      </Panel>
    </>
  )
}
