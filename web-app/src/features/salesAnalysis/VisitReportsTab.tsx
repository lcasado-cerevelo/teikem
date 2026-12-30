// 2026-12-15 (requerimiento 1 del plan de ventas y rutas) — «Análisis de ventas › Informes de visitas» (`?tab=visits`; sales.visitreport.review + SALES_ORDERS).
// El supervisor ve los informes diarios de visitas que los vendedores llenan y someten desde la app móvil: filtros (período, vendedor, estado), buscador libre,
// tarjetas de totales y la tabla (exporta CSV, PDF y Excel con el menú de la tabla). Al abrir uno (`?seller=<userId>&day=<AAAA-MM-DD>`) sale el informe completo
// con las tres secciones de la plantilla del cliente («1. Resumen del día», «2. Órdenes del día», «3. Visitas y seguimiento», con la frecuencia de compra 3/6/12
// meses y la duración de cada visita), el texto narrativo, «Descargar PDF», «Exportar a Excel» y «Reabrir» (con motivo) si ya se sometió.
import { useEffect, useMemo, useRef, useState } from 'react'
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
import { Modal } from '../../kernel/ui/Modal'
import { Panel } from '../../kernel/ui/Panel'
import { QBox } from '../../kernel/ui/QBox'
import { Spinner } from '../../kernel/ui/Spinner'
import { toast } from '../../kernel/ui/toast'
import { DURATION_SOURCE_TONE, FIELD_PRESETS, durationSourceKey, formatMinutes } from './fieldRouteRules'
import { MonthsToggle } from './PurchaseFrequencyParts'
import { avgDaysLabel, daysSinceLabel, isDue, parseMonths, type FrequencyMonths } from './purchaseFrequencyRules'
import { buildWorkbook, downloadWorkbook } from './salesAnalysisExcel'
import { KpiTiles, QueryError } from './SaParts'
import { useSaFormat } from './saFormat'
import { downloadVisitReportPdf, useReopenVisitReport, useVisitReportDay, useVisitReports } from './visitReportsApi'
import {
  VISIT_REPORT_STATUSES,
  competitionText,
  contactText,
  defaultVisitPeriod,
  matchesReport,
  matchesVisit,
  missingText,
  orderOrReason,
  statusKey,
  statusTone,
  timeRange,
  visitPeriodIssue,
  visitReportFileName,
  visitReportSheets,
  type VisitReportDay,
  type VisitReportOrder,
  type VisitReportRow,
  type VisitReportVisit,
} from './visitReportsRules'
import './visitReports.css'

const NO_ROWS: never[] = []
const K = 'visitReports'

export function VisitReportsTab() {
  const t = useT()
  return (
    <Can perm="sales.visitreport.review" fallback={<p className="note vrp-noaccess" role="alert">{t(`${K}.noAccess`)}</p>}>
      <VisitReportsBody />
    </Can>
  )
}

function StatusChip({ status, label }: { status: string | null | undefined; label?: string | null }) {
  const t = useT()
  return <Chip tone={statusTone(status)}>{label || t(`${K}.status.${statusKey(status)}`)}</Chip>
}

function VisitReportsBody() {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const [params, setParams] = useSearchParams()
  const defaultPeriod = defaultVisitPeriod(f.today())
  const [period, setPeriod] = useState<DateRange>(defaultPeriod)
  const [userId, setUserId] = useState('')
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const issue = visitPeriodIssue(period)
  const list = useVisitReports({ from: period.from, to: period.to, userId, status }, !issue)
  const sellerParam = params.get('seller')
  const dayParam = params.get('day')
  const selectedUser = sellerParam && /^\d+$/.test(sellerParam) ? Number(sellerParam) : null
  const selectedDay = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : null

  const select = (row: { userId?: number; date?: string } | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (row?.userId && row.date) {
          next.set('seller', String(row.userId))
          next.set('day', row.date)
        } else {
          next.delete('seller')
          next.delete('day')
        }
        return next
      },
      { replace: true },
    )

  const data = list.data
  const sellers = data?.sellers ?? NO_ROWS
  const sellerOptions = useMemo(() => sellers.map((s) => ({ value: String(s.userId ?? ''), label: s.name ?? '' })), [sellers])
  const statusOptions = useMemo(() => VISIT_REPORT_STATUSES.map((s) => ({ value: s, label: t(`${K}.status.${statusKey(s)}`) })), [t])
  const rows = useMemo(() => (data?.rows ?? NO_ROWS).filter((r) => matchesReport(q, r)), [data, q])
  const dirty = userId !== '' || status !== '' || q !== '' || period.from !== defaultPeriod.from || period.to !== defaultPeriod.to

  const columns = useMemo<DataColumn<VisitReportRow>[]>(
    () => [
      { id: 'date', header: t(`${K}.col.date`), cell: (r) => <span className="vrp-nw">{f.date(r.date)}</span>, sortValue: (r) => r.date ?? '', exportValue: (r) => f.date(r.date) },
      { id: 'seller', header: t(`${K}.col.seller`), cell: (r) => r.userName ?? '', sortValue: (r) => r.userName ?? '', card: 'title' },
      { id: 'route', header: t(`${K}.col.route`), cell: (r) => r.routeName || '—', sortValue: (r) => r.routeName ?? '' },
      {
        id: 'status',
        header: t(`${K}.col.status`),
        cell: (r) => (
          <span className="vrp-chips">
            <StatusChip status={r.status} label={r.statusLabel} />
            {r.reopened && <Chip tone="neutral" title={t(`${K}.reopenedHelp`)}>{t(`${K}.reopened`)}</Chip>}
          </span>
        ),
        sortValue: (r) => `${r.status ?? ''}|${r.reopened ? 1 : 0}`,
        exportValue: (r) => (r.statusLabel ?? '') + (r.reopened ? ` · ${t(`${K}.reopened`)}` : ''),
      },
      { id: 'submitted', header: t(`${K}.col.submittedAt`), cell: (r) => (r.submittedAtUtc ? <span className="vrp-nw">{f.dateTime(r.submittedAtUtc)}</span> : '—'), sortValue: (r) => r.submittedAtUtc ?? '', exportValue: (r) => (r.submittedAtUtc ? f.dateTime(r.submittedAtUtc) : '') },
      { id: 'visits', header: t(`${K}.col.visits`), cell: (r) => f.number(r.visitCount ?? 0), sortValue: (r) => r.visitCount ?? 0, align: 'end', exportValue: (r) => r.visitCount ?? 0 },
      { id: 'completed', header: t(`${K}.col.completed`), cell: (r) => f.number(r.completedCount ?? 0), sortValue: (r) => r.completedCount ?? 0, align: 'end', exportValue: (r) => r.completedCount ?? 0, card: 'hidden' },
      {
        id: 'pending',
        header: t(`${K}.col.pending`),
        cell: (r) => ((r.pendingCount ?? 0) > 0 ? <Chip tone="warn" title={t(`${K}.pendingHelp`)}>{f.number(r.pendingCount ?? 0)}</Chip> : <span className="sa-muted">0</span>),
        sortValue: (r) => r.pendingCount ?? 0,
        align: 'end',
        exportValue: (r) => r.pendingCount ?? 0,
      },
      { id: 'orders', header: t(`${K}.col.orders`), cell: (r) => f.number(r.orderCount ?? 0), sortValue: (r) => r.orderCount ?? 0, align: 'end', exportValue: (r) => r.orderCount ?? 0 },
      { id: 'total', header: t(`${K}.col.total`), cell: (r) => fm.money(r.orderTotal ?? 0), sortValue: (r) => r.orderTotal ?? 0, align: 'end', exportValue: (r) => r.orderTotal ?? 0 },
      { id: 'followUps', header: t(`${K}.col.followUps`), cell: (r) => f.number(r.followUps ?? 0), sortValue: (r) => r.followUps ?? 0, align: 'end', exportValue: (r) => r.followUps ?? 0, card: 'hidden' },
    ],
    [t, f, fm],
  )

  const tot = data?.totals
  return (
    <div className="sa-tab vrp">
      <div className="sa-toolbar sa-noprint">
        <Filters label={t(`${K}.filters`)} onClear={dirty ? () => (setPeriod(defaultPeriod), setUserId(''), setStatus(''), setQ('')) : undefined}>
          <DateRangeFilter label={t(`${K}.period`)} value={period} onChange={setPeriod} presets={FIELD_PRESETS} />
          <SelectFilter label={t(`${K}.col.seller`)} value={userId} onChange={setUserId} options={sellerOptions} allLabel={t(`${K}.allSellers`)} />
          <SelectFilter label={t(`${K}.col.status`)} value={status} onChange={setStatus} options={statusOptions} allLabel={t(`${K}.allStatuses`)} />
        </Filters>
      </div>
      {issue ? (
        <p className="ferr" role="alert">
          {t(`${K}.periodIssue.${issue}`)}
        </p>
      ) : list.isError ? (
        <QueryError error={list.error} />
      ) : !data ? (
        <Spinner block label={t('common.loading')} />
      ) : (
        <>
          <KpiTiles
            label={t(`${K}.kpis`)}
            loading={list.isFetching}
            items={[
              { key: 'reports', label: t(`${K}.kpi.reports`), value: f.number(tot?.reports ?? 0) },
              { key: 'submitted', label: t(`${K}.kpi.submitted`), value: f.number(tot?.submitted ?? 0) },
              { key: 'drafts', label: t(`${K}.kpi.drafts`), value: f.number(tot?.drafts ?? 0) },
              { key: 'visits', label: t(`${K}.kpi.visits`), value: f.number(tot?.visits ?? 0) },
              { key: 'pending', label: t(`${K}.kpi.pending`), value: f.number(tot?.pendingVisits ?? 0), tone: (tot?.pendingVisits ?? 0) > 0 ? 'below' : 'none' },
            ]}
          />
          <Panel title={t(`${K}.title`)} subtitle={t(`${K}.subtitle`)} badge={rows.length} flush>
            <div className="qrow vrp-qrow">
              <QBox value={q} onChange={setQ} placeholder={t(`${K}.search`)} />
            </div>
            <DataTable
              label={t(`${K}.title`)}
              columns={columns}
              rows={rows}
              rowKey={(r) => `${r.userId}|${r.date}`}
              onRowClick={(r) => select(r)}
              rowClassName={(r) => (r.userId === selectedUser && r.date === selectedDay ? 'vrp-sel' : undefined)}
              rowActions={[{ key: 'open', label: t(`${K}.open`), icon: <IconChevronRight />, onClick: (r) => select(r) }]}
              empty={<EmptyState title={t(`${K}.empty`)} body={t(`${K}.emptyBody`)} />}
            />
          </Panel>
          {selectedUser !== null && selectedDay && <ReportDetail key={`${selectedUser}|${selectedDay}`} userId={selectedUser} date={selectedDay} onClose={() => select(null)} />}
        </>
      )}
    </div>
  )
}

/** «11:57 a. m. – 12:32 p. m.»: cada hora entera; si el rango no cabe en una línea, baja la de salida. */
function TimeRangeText({ text }: { text: string }) {
  const [from, to] = text.split(' – ')
  if (!from) return <span>—</span>
  return (
    <span>
      <span className="vrp-nw">{to ? `${from} –` : from}</span>
      {to && (
        <>
          {' '}
          <span className="vrp-nw">{to}</span>
        </>
      )}
    </span>
  )
}

function DurationCell({ v }: { v: VisitReportVisit }) {
  const t = useT()
  const visit = v.day?.visit
  const key = durationSourceKey(visit?.durationSource)
  return (
    <span className="vrp-dur">
      <span className="vrp-nw">{formatMinutes(visit?.durationMinutes, t)}</span>
      {key && visit?.durationMinutes != null && (
        <Chip tone={DURATION_SOURCE_TONE[key]} title={t(`salesAnalysis.field.durationSourceHelp.${key}`)}>
          {t(`salesAnalysis.field.durationSource.${key}`)}
        </Chip>
      )}
    </span>
  )
}

function FrequencyCell({ v }: { v: VisitReportVisit }) {
  const t = useT()
  const f = useFormat()
  const fr = v.day?.frequency
  if (!fr) return <span className="sa-muted">—</span>
  return (
    <span className="vrp-freq">
      <span>{fr.enoughData ? avgDaysLabel(fr, t, f.number) : t('purchaseFrequency.notEnough')}</span>
      <span className="vrp-sub">
        {daysSinceLabel(fr, t)}
        {isDue(fr) && (
          <Chip tone="warn" title={t('purchaseFrequency.dueHelp')}>
            {t('purchaseFrequency.due')}
          </Chip>
        )}
      </span>
    </span>
  )
}

function ReportDetail({ userId, date, onClose }: { userId: number; date: string; onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const [params, setParams] = useSearchParams()
  const months = parseMonths(params.get('months'))
  const setMonths = (m: FrequencyMonths) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('months', String(m))
        return next
      },
      { replace: true },
    )
  const q = useVisitReportDay(userId, date, months)
  const ref = useRef<HTMLDivElement>(null)
  const [vq, setVq] = useState('')
  const [reopen, setReopen] = useState(false)
  const [busy, setBusy] = useState<'pdf' | 'xlsx' | null>(null)

  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [userId, date])

  const r = q.data
  const visits = useMemo(() => (r?.visits ?? NO_ROWS).filter((v) => matchesVisit(vq, v)), [r, vq])
  const fmt = useMemo(() => ({ date: (v: string | null | undefined) => (v ? f.date(v) : ''), time: (v: string | null | undefined) => (v ? f.time(v) : ''), money: (n: number) => fm.money(n) }), [f, fm])

  const orderColumns = useMemo<DataColumn<VisitReportOrder>[]>(
    () => [
      {
        id: 'client',
        header: t(`${K}.ocol.client`),
        cell: (o) => (
          <span className="vrp-client">
            {o.clientName}
            {!o.visitPublicId && <Chip tone="neutral" title={t(`${K}.withoutVisitHelp`)}>{o.mediumLabel || t(`${K}.withoutVisit`)}</Chip>}
          </span>
        ),
        sortValue: (o) => o.clientName ?? '',
        exportValue: (o) => o.clientName ?? '',
        card: 'title',
      },
      { id: 'town', header: t(`${K}.ocol.town`), cell: (o) => o.town || '—', sortValue: (o) => o.town ?? '' },
      { id: 'products', header: t(`${K}.ocol.products`), cell: (o) => <span className="vrp-wrap">{o.productsText || '—'}</span>, sortValue: (o) => o.productsText ?? '', exportValue: (o) => o.productsText ?? '' },
      { id: 'qty', header: t(`${K}.ocol.quantity`), cell: (o) => <span className="vrp-wrap">{o.quantityText || '—'}</span>, sortValue: (o) => o.quantityText ?? '', exportValue: (o) => o.quantityText ?? '' },
      { id: 'payment', header: t(`${K}.ocol.payment`), cell: (o) => o.paymentLabel || '—', sortValue: (o) => o.paymentLabel ?? '' },
      { id: 'number', header: t(`${K}.ocol.number`), cell: (o) => <span className="mono">{o.number}</span>, sortValue: (o) => o.number ?? '', exportValue: (o) => o.number ?? '' },
      { id: 'total', header: t(`${K}.ocol.total`), cell: (o) => fm.money(o.total ?? 0), sortValue: (o) => o.total ?? 0, align: 'end', exportValue: (o) => o.total ?? 0 },
    ],
    [t, fm],
  )

  // como la sección 3 de la plantilla (Cliente · Inventario · Orden · Encargado · Nota breve), más el horario con la duración y la frecuencia de compra; las
  // gestiones, la competencia y el seguimiento van debajo de la nota (el Excel los trae en columnas aparte)
  const visitColumns = useMemo<DataColumn<VisitReportVisit>[]>(
    () => [
      { id: 'seq', header: t(`${K}.vcol.seq`), cell: (v) => <span className="vrp-seq">{v.day?.visit?.seq}</span>, sortValue: (v) => v.day?.visit?.seq ?? 0, exportValue: (v) => v.day?.visit?.seq ?? 0, card: 'hidden' },
      {
        id: 'client',
        header: t(`${K}.vcol.client`),
        cell: (v) => (
          <span className="vrp-cell">
            <span className="vrp-strong">{v.day?.visit?.clientName}</span>
            {v.town && <span className="vrp-sub">{v.town}</span>}
          </span>
        ),
        sortValue: (v) => v.day?.visit?.clientName ?? '',
        exportValue: (v) => [v.day?.visit?.clientName, v.town].filter(Boolean).join(' · '),
        card: 'title',
      },
      {
        id: 'time',
        header: t(`${K}.vcol.time`),
        cell: (v) => (
          <span className="vrp-cell">
            <TimeRangeText text={timeRange(v, fmt)} />
            <DurationCell v={v} />
          </span>
        ),
        sortValue: (v) => v.day?.visit?.arrivedAtUtc ?? '',
        exportValue: (v) => `${timeRange(v, fmt)}${v.day?.visit?.durationMinutes != null ? ` · ${formatMinutes(v.day.visit.durationMinutes, t)}` : ''}`,
      },
      {
        id: 'frequency',
        header: t(`${K}.vcol.frequency`),
        cell: (v) => <FrequencyCell v={v} />,
        sortValue: (v) => v.day?.frequency?.daysSinceLast ?? null,
        exportValue: (v) => (v.day?.frequency ? `${v.day.frequency.enoughData ? avgDaysLabel(v.day.frequency, t, f.number) : t('purchaseFrequency.notEnough')} · ${daysSinceLabel(v.day.frequency, t)}` : ''),
      },
      { id: 'inventory', header: t(`${K}.vcol.inventory`), cell: (v) => <span className="mono vrp-nw">{v.inventoryText || '—'}</span>, sortValue: (v) => v.inventoryText ?? '', exportValue: (v) => v.inventoryText ?? '' },
      { id: 'order', header: t(`${K}.vcol.order`), cell: (v) => <span className="vrp-wrap">{orderOrReason(v, fm.money) || '—'}</span>, sortValue: (v) => v.day?.visit?.orderTotal ?? 0, exportValue: (v) => orderOrReason(v, fm.money) },
      { id: 'contact', header: t(`${K}.vcol.contact`), cell: (v) => <span className="vrp-wrap">{contactText(v) || '—'}</span>, sortValue: (v) => contactText(v), exportValue: (v) => contactText(v) },
      {
        id: 'note',
        header: t(`${K}.vcol.note`),
        cell: (v) => (
          <span className="vrp-cell vrp-note">
            {v.form?.note && <span>{v.form.note}</span>}
            {(v.actionLabels ?? []).length > 0 && <span className="vrp-sub">{t(`${K}.vcol.actions`)}: {(v.actionLabels ?? []).join(', ')}</span>}
            {competitionText(v, t) && <span className="vrp-sub">{t(`${K}.vcol.competition`)}: {competitionText(v, t)}</span>}
            {v.form?.followUpDate && <span className="vrp-sub">{t(`${K}.vcol.followUp`)}: {f.date(v.form.followUpDate)}</span>}
            {!v.form?.note && (v.actionLabels ?? []).length === 0 && !competitionText(v, t) && !v.form?.followUpDate && '—'}
          </span>
        ),
        sortValue: (v) => v.form?.note ?? '',
        exportValue: (v) =>
          [v.form?.note, (v.actionLabels ?? []).join(', '), competitionText(v, t), v.form?.followUpDate ? `${t(`${K}.vcol.followUp`)}: ${f.date(v.form.followUpDate)}` : '']
            .filter((x) => !!x)
            .join(' · '),
      },
      {
        id: 'state',
        header: t(`${K}.vcol.state`),
        cell: (v) => (v.form?.pending ? <Chip tone="warn" title={missingText(v, t)}>{t(`${K}.pending`)}</Chip> : <Chip tone="deliv">{t(`${K}.complete`)}</Chip>),
        sortValue: (v) => (v.form?.pending ? 0 : 1),
        exportValue: (v) => (v.form?.pending ? `${t(`${K}.pending`)}: ${missingText(v, t)}` : t(`${K}.complete`)),
      },
    ],
    [t, f, fm, fmt],
  )

  const exportXlsx = async (d: VisitReportDay) => {
    setBusy('xlsx')
    try {
      await downloadWorkbook((XLSX) => buildWorkbook(XLSX, visitReportSheets(d, t, fmt)), visitReportFileName(d.date ?? date, d.userName ?? '', 'xlsx'))
    } catch (e) {
      toast.error(applyProblemDetails(e).title)
    } finally {
      setBusy(null)
    }
  }
  const exportPdf = async (d: VisitReportDay) => {
    setBusy('pdf')
    try {
      await downloadVisitReportPdf(userId, date, visitReportFileName(d.date ?? date, d.userName ?? '', 'pdf'))
    } catch {
      toast.error(t(`${K}.pdfError`))
    } finally {
      setBusy(null)
    }
  }

  const s = r?.summary
  return (
    <div ref={ref} className="vrp-detail">
      <Panel
        title={r ? t(`${K}.detailTitle`, { seller: r.userName ?? '', date: f.date(r.date) }) : t(`${K}.detail`)}
        actions={
          <div className="vrp-acts sa-noprint">
            {r && (
              <>
                <button type="button" className="btn sm" onClick={() => void exportPdf(r)} disabled={busy !== null}>
                  {busy === 'pdf' ? t('common.loading') : t(`${K}.downloadPdf`)}
                </button>
                <button type="button" className="btn sm" onClick={() => void exportXlsx(r)} disabled={busy !== null}>
                  {busy === 'xlsx' ? t('salesAnalysis.exporting') : t('salesAnalysis.exportXlsx')}
                </button>
                {r.status === 'SUBMITTED' && (
                  <button type="button" className="btn sm" onClick={() => setReopen(true)}>
                    {t(`${K}.reopen.button`)}
                  </button>
                )}
              </>
            )}
            <button type="button" className="btn sm" onClick={onClose}>
              {t(`${K}.close`)}
            </button>
          </div>
        }
      >
        {q.isError ? (
          <QueryError error={q.error} />
        ) : !r || !s ? (
          <Spinner block label={t('common.loading')} />
        ) : (
          <>
            <dl className="vrp-facts" aria-label={t(`${K}.facts`)}>
              <div>
                <dt>{t(`${K}.col.status`)}</dt>
                <dd>
                  <StatusChip status={r.status} label={r.statusLabel} />
                </dd>
              </div>
              <div>
                <dt>{t(`${K}.col.submittedAt`)}</dt>
                <dd>{r.submittedAtUtc ? f.dateTime(r.submittedAtUtc) : '—'}</dd>
              </div>
              <div>
                <dt>{t(`${K}.col.route`)}</dt>
                <dd>{r.routeNote || r.routeName || '—'}</dd>
              </div>
              <div>
                <dt>{t(`${K}.towns`)}</dt>
                <dd>{(s.towns ?? []).join(', ') || '—'}</dd>
              </div>
              {r.reopenedAtUtc && (
                <div className="vrp-wide">
                  <dt>{t(`${K}.reopened`)}</dt>
                  <dd>{t(`${K}.reopenedBy`, { who: r.reopenedByName ?? '', when: f.dateTime(r.reopenedAtUtc), reason: r.reopenReason ?? '' })}</dd>
                </div>
              )}
            </dl>
            {(r.pendingVisitIds ?? []).length > 0 && (
              <p className="note warn vrp-pending" role="status">
                {t(`${K}.pendingNote`, { n: (r.pendingVisitIds ?? []).length })}
              </p>
            )}

            <h3 className="vrp-h">{t(`${K}.section.summary`)}</h3>
            <KpiTiles
              label={t(`${K}.section.summary`)}
              items={[
                { key: 'visits', label: t(`${K}.sum.visits`), value: f.number(s.visitCount ?? 0), sub: t(`${K}.sum.withWithout`, { with: s.visitsWithOrder ?? 0, without: s.visitsWithoutOrder ?? 0 }) },
                { key: 'orders', label: t(`${K}.sum.orders`), value: f.number(s.orderCount ?? 0), sub: (s.ordersWithoutVisit ?? 0) > 0 ? t(`${K}.sum.withoutVisit`, { n: s.ordersWithoutVisit ?? 0 }) : undefined },
                { key: 'sales', label: t(`${K}.sum.sales`), value: fm.money(s.orderTotal ?? 0) },
                { key: 'collections', label: t(`${K}.sum.collections`), value: f.number(s.collections ?? 0), sub: (s.collections ?? 0) > 0 ? fm.money(s.collectionAmount ?? 0) : undefined },
                { key: 'phone', label: t(`${K}.sum.phoneCloses`), value: f.number(s.phoneCloses ?? 0) },
                { key: 'proposals', label: t(`${K}.sum.proposals`), value: f.number(s.proposalsSent ?? 0) },
                { key: 'time', label: t(`${K}.sum.time`), value: formatMinutes(s.visitMinutes, t), sub: t(`${K}.sum.avg`, { avg: formatMinutes(s.avgVisitMinutes, t) }) },
                { key: 'followUps', label: t(`${K}.sum.followUps`), value: f.number(s.followUps ?? 0) },
              ]}
            />
            <div className="vrp-lists">
              <section aria-labelledby="vrp-pay">
                <h4 id="vrp-pay">{t(`${K}.byPayment`)}</h4>
                {(s.salesByPayment ?? []).length === 0 ? (
                  <p className="sa-muted">{t(`${K}.none`)}</p>
                ) : (
                  <ul>
                    {(s.salesByPayment ?? []).map((p) => (
                      <li key={p.key}>
                        <span>{p.label}</span>
                        <strong>{fm.money(p.total ?? 0)}</strong>
                        <span className="vrp-sub">{t(`${K}.ordersCount`, { n: p.orderCount ?? 0 })}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section aria-labelledby="vrp-bar">
                <h4 id="vrp-bar">{t(`${K}.barriers`)}</h4>
                {(s.barriers ?? []).length === 0 ? (
                  <p className="sa-muted">{t(`${K}.none`)}</p>
                ) : (
                  <ul>
                    {(s.barriers ?? []).map((b) => (
                      <li key={b.code}>
                        <span>{b.label}</span>
                        <strong>{f.number(b.count ?? 0)}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section aria-labelledby="vrp-opp">
                <h4 id="vrp-opp">{t(`${K}.opportunities`)}</h4>
                {(r.visits ?? []).filter((v) => v.form?.followUpDate).length === 0 ? (
                  <p className="sa-muted">{t(`${K}.none`)}</p>
                ) : (
                  <ul>
                    {(r.visits ?? [])
                      .filter((v) => v.form?.followUpDate)
                      .map((v) => (
                        <li key={v.day?.visit?.visitPublicId}>
                          <span>{v.day?.visit?.clientName}</span>
                          <strong>{f.date(v.form?.followUpDate)}</strong>
                        </li>
                      ))}
                  </ul>
                )}
              </section>
            </div>

            <h3 className="vrp-h">{t(`${K}.section.orders`)}</h3>
            <DataTable
              label={t(`${K}.section.orders`)}
              columns={orderColumns}
              rows={r.orders ?? NO_ROWS}
              rowKey={(o) => o.orderPublicId ?? o.number ?? ''}
              empty={<EmptyState title={t(`${K}.noOrders`)} />}
            />

            <div className="vrp-visits-head">
              <h3 className="vrp-h">{t(`${K}.section.visits`)}</h3>
              <MonthsToggle value={months} onChange={setMonths} idPrefix="vrp" />
            </div>
            <div className="qrow vrp-qrow">
              <QBox value={vq} onChange={setVq} placeholder={t(`${K}.searchVisits`)} />
            </div>
            <DataTable
              label={t(`${K}.section.visits`)}
              columns={visitColumns}
              rows={visits}
              rowKey={(v) => v.day?.visit?.visitPublicId ?? String(v.day?.visit?.seq)}
              rowClassName={(v) => (v.form?.pending ? 'vrp-pend' : undefined)}
              empty={<EmptyState title={t(`${K}.noVisits`)} />}
            />

            <h3 className="vrp-h">{t(`${K}.section.narrative`)}</h3>
            <div className="vrp-narr">
              {(r.narrative ?? []).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </>
        )}
      </Panel>
      {reopen && r && <ReopenDialog userId={userId} date={date} seller={r.userName ?? ''} onClose={() => setReopen(false)} />}
    </div>
  )
}

function ReopenDialog({ userId, date, seller, onClose }: { userId: number; date: string; seller: string; onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const reopen = useReopenVisitReport()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = reopen.isPending
  const send = async () => {
    setError(null)
    if (!reason.trim()) return setError(t(`${K}.reopen.required`))
    try {
      await reopen.mutateAsync({ userId, date, reason: reason.trim() })
      toast.success(t(`${K}.reopen.done`, { seller }))
      onClose()
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }
  return (
    <Modal
      open
      size="sm"
      title={t(`${K}.reopen.title`, { seller, date: f.date(date) })}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={() => void send()} disabled={busy}>
            {busy ? t('common.loading') : t(`${K}.reopen.confirm`)}
          </button>
        </>
      }
    >
      <div className="pb vrp-form">
        <div className="f">
          <label htmlFor="vrp-reason">{t(`${K}.reopen.reason`)}</label>
          <textarea id="vrp-reason" rows={3} maxLength={500} value={reason} aria-required onChange={(e) => (setReason(e.target.value), setError(null))} aria-describedby="vrp-reason-help" />
          <p className="help" id="vrp-reason-help">
            {t(`${K}.reopen.help`)}
          </p>
        </div>
        {error && (
          <p className="ferr" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
