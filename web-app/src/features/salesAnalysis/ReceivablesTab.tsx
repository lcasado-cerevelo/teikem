// Lote 257 — «Análisis de ventas › Morosidad» (`?tab=receivables`; sales.analysis.view|manage + SALES_ORDERS). Las cuentas por cobrar del último reporte «Facturas
// abiertas» de QuickBooks confirmado: arriba, siempre, «Cobros al {fecha}» con la antigüedad del dato y el aviso fuerte si está desactualizado. Tres sub-secciones en
// `?sec=`: Informe (filtros, tarjetas de totales, antigüedad, tabla agrupada por cliente / ruta / cadena / representante, detalle de un cliente en `?arClient=`,
// «Exportar a Excel» e «Imprimir»), Pendientes («Por confirmar», «Externas sin emparejar» con «Enlazar a un cliente» y «Sin pasar a QuickBooks») e Importar (solo con
// sales.receivables.import: simulación y confirmación del reporte, y los lotes confirmados).
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Can, useCan } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n/useT'
import { IconChevronRight } from '../../kernel/ui/actionIcons'
import { Chip } from '../../kernel/ui/Chip'
import { ClientPicker } from '../../kernel/ui/ClientPicker'
import { DataTable, type DataColumn } from '../../kernel/ui/DataTable'
import { EmptyState } from '../../kernel/ui/EmptyState'
import { Filters, SelectFilter } from '../../kernel/ui/Filters'
import { useExportHeading, useRegisterFilter } from '../../kernel/ui/filterScopeContext'
import { Modal } from '../../kernel/ui/Modal'
import { Panel } from '../../kernel/ui/Panel'
import { Spinner } from '../../kernel/ui/Spinner'
import { Tabs } from '../../kernel/ui/Tabs'
import { toast } from '../../kernel/ui/toast'
import { useChains } from '../chains/chainsApi'
import { AgingBar, ArCreditsTable, ArInvoicesTable, DecisionChip, SnapshotLine } from './ArParts'
import { ReceivablesImport } from './ReceivablesImport'
import { GrantPromiseDialog } from '../sales/authorizations/PromiseFields'
import { fetchArClients, fetchArPending, useArClient, useArLink, useArPending, useArReport } from './receivablesApi'
import { buildArWorkbook } from './receivablesExcel'
import {
  AR_GROUPS,
  DEFAULT_AR_FILTERS,
  arFiltersDirty,
  arQuery,
  collectionKey,
  decisionKey,
  groupFilter,
  groupLabel,
  guardModeKey,
  isArGroup,
  minOverdueIssue,
  oldestSortValue,
  pendingReasonKey,
  type ArClientRow,
  type ArFilters,
  type ArGroup,
  type ArGroupBy,
  type ArPendingInvoice,
  type ArReport,
  type ArUnmatchedName,
} from './receivablesRules'
import { downloadWorkbook, workbookFileName } from './salesAnalysisExcel'
import { useSalesClients, useSalesReps, useSalesRoutes } from './salesAnalysisApi'
import { KpiTiles, QueryError } from './SaParts'
import { useSaFormat } from './saFormat'
import './receivables.css'

const NO_ROWS: never[] = []
const K = 'salesAnalysis.ar'
const SECS = ['report', 'pending', 'import'] as const
type Sec = (typeof SECS)[number]

export function ReceivablesTab() {
  const t = useT()
  return (
    <Can perm="sales.analysis.view|sales.analysis.manage" fallback={<p className="note" role="alert">{t(`${K}.noAccess`)}</p>}>
      <ReceivablesBody />
    </Can>
  )
}

function ReceivablesBody() {
  const t = useT()
  const f = useFormat()
  const canImport = useCan('sales.receivables.import')
  const [params, setParams] = useSearchParams()
  const rawSec = params.get('sec') as Sec | null
  const sec: Sec = rawSec && SECS.includes(rawSec) && (rawSec !== 'import' || canImport) ? rawSec : 'report'
  const selected = params.get('arClient')
  const [filters, setFilters] = useState<ArFilters>(DEFAULT_AR_FILTERS)
  const decimal = f.settings.decimalSeparator === ',' ? ',' : '.'
  const minIssue = minOverdueIssue(filters.minOverdue, decimal)
  const query = useMemo(() => arQuery(filters, decimal), [filters, decimal])
  const report = useArReport(query, !minIssue)

  const setParam = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set(key, value)
        else next.delete(key)
        if (key === 'sec') next.delete('arClient')
        return next
      },
      { replace: true },
    )

  const secTabs = SECS.filter((s) => s !== 'import' || canImport).map((s) => ({ key: s, label: t(`${K}.sec.${s}`) }))

  return (
    <div className="sa-tab arx arx-print">
      <SnapshotLine snapshot={report.data?.snapshot} />
      <div className="sa-noprint arx-sub">
        <Tabs<Sec> label={t(`${K}.sec.label`)} value={sec} onChange={(s) => setParam('sec', s === 'report' ? null : s)} tabs={secTabs} />
      </div>
      {sec === 'report' && (
        <ReportSection
          filters={filters}
          setFilters={setFilters}
          minIssue={minIssue}
          report={report}
          selected={selected}
          onSelect={(id) => setParam('arClient', id)}
          onImport={canImport ? () => setParam('sec', 'import') : undefined}
        />
      )}
      {sec === 'pending' && <PendingSection canLink={canImport} />}
      {sec === 'import' && canImport && <ReceivablesImport />}
    </div>
  )
}

// ---------------------------------------------------------------- informe

interface ReportSectionProps {
  filters: ArFilters
  setFilters: (f: ArFilters | ((p: ArFilters) => ArFilters)) => void
  minIssue: 'invalid' | 'negative' | null
  report: ReturnType<typeof useArReport>
  selected: string | null
  onSelect: (publicId: string | null) => void
  onImport?: () => void
}

function ReportSection({ filters, setFilters, minIssue, report, selected, onSelect, onImport }: ReportSectionProps) {
  const t = useT()
  const f = useFormat()
  const routes = useSalesRoutes()
  const reps = useSalesReps()
  const chains = useChains(true)
  const heading = useExportHeading()
  const [exporting, setExporting] = useState(false)
  const onlyRef = useRef<HTMLLabelElement>(null)
  const minRef = useRef<HTMLDivElement>(null)
  useRegisterFilter(t(`${K}.onlyOverdue`), filters.onlyOverdue ? '' : null, onlyRef)
  useRegisterFilter(t(`${K}.minOverdue`), filters.minOverdue.trim() && !minIssue ? filters.minOverdue.trim() : null, minRef)
  const set = (patch: Partial<ArFilters>) => setFilters((p) => ({ ...p, ...patch }))

  const routeOptions = useMemo(() => [{ value: '0', label: t(`${K}.noGroup.ROUTE`) }, ...(routes.data ?? []).map((r) => ({ value: String(r.id ?? ''), label: r.name ?? '' }))], [routes.data, t])
  const repOptions = useMemo(() => [{ value: '0', label: t(`${K}.noGroup.REP`) }, ...(reps.data ?? []).map((r) => ({ value: String(r.id ?? ''), label: r.name ?? '' }))], [reps.data, t])
  const chainOptions = useMemo(() => (chains.data ?? []).map((c) => ({ value: c.publicId ?? '', label: c.name ?? '' })), [chains.data])
  const data = report.data

  const exportXlsx = async () => {
    if (!data) return
    setExporting(true)
    try {
      const ids = (data.clients ?? []).filter((c) => (c.openTotal ?? 0) > 0 || (c.credits ?? 0) > 0).map((c) => c.clientPublicId ?? '').filter(Boolean)
      const [details, pending] = await Promise.all([fetchArClients(ids), fetchArPending()])
      await downloadWorkbook(
        (XLSX) => buildArWorkbook(XLSX, { report: data, details, pending, filters: heading().filters ?? '', t, fmt: { date: (v) => (v ? f.date(v) : '') } }),
        workbookFileName(t(`${K}.xlsxFile`, { date: data.snapshot?.cutoffDate ?? data.today ?? '' })),
      )
    } catch (e) {
      toast.error(applyProblemDetails(e).title)
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <div className="sa-toolbar sa-noprint">
        <Filters label={t(`${K}.filters`)} onClear={arFiltersDirty(filters) ? () => setFilters((p) => ({ ...DEFAULT_AR_FILTERS, groupBy: p.groupBy })) : undefined}>
          <SelectFilter label={t(`${K}.groupByLabel`)} value={filters.groupBy} onChange={(v) => set({ groupBy: isArGroup(v) ? v : 'CLIENT' })} options={AR_GROUPS.map((g) => ({ value: g, label: t(`${K}.groupBy.${g}`) }))} allLabel={null} />
          <SelectFilter label={t(`${K}.route`)} value={filters.routeId} onChange={(v) => set({ routeId: v })} options={routeOptions} allLabel={t(`${K}.allRoutes`)} />
          <SelectFilter label={t(`${K}.rep`)} value={filters.repId} onChange={(v) => set({ repId: v })} options={repOptions} allLabel={t(`${K}.allReps`)} />
          <SelectFilter label={t(`${K}.chain`)} value={filters.chainPublicId} onChange={(v) => set({ chainPublicId: v })} options={chainOptions} allLabel={t(`${K}.allChains`)} />
          <div className="f">
            <label htmlFor="arx-client">{t(`${K}.client`)}</label>
            <ClientPicker id="arx-client" value={filters.clientPublicId || null} onChange={(id) => set({ clientPublicId: id ?? '' })} includeInactive filterLabel={t(`${K}.client`)} placeholder={t(`${K}.allClients`)} />
          </div>
          <div className="f" ref={minRef}>
            <label htmlFor="arx-min">{t(`${K}.minOverdue`)}</label>
            <input id="arx-min" inputMode="decimal" value={filters.minOverdue} onChange={(e) => set({ minOverdue: e.target.value })} aria-invalid={minIssue ? true : undefined} aria-describedby={minIssue ? 'arx-min-err' : undefined} placeholder={t(`${K}.minOverduePlaceholder`)} />
            {minIssue && <p className="ferr" id="arx-min-err" role="alert">{t(`${K}.minIssue.${minIssue}`)}</p>}
          </div>
          <div className="f sa-check">
            <label className="sw" ref={onlyRef}>
              <input type="checkbox" role="switch" checked={filters.onlyOverdue} onChange={(e) => set({ onlyOverdue: e.target.checked })} />
              <span className="tk" aria-hidden="true" />
              <span>{t(`${K}.onlyOverdue`)}</span>
            </label>
          </div>
        </Filters>
        <div className="sa-toolbar-act">
          <button type="button" className="btn" onClick={() => void exportXlsx()} disabled={!data?.snapshot?.hasData || exporting}>
            {exporting ? t('salesAnalysis.exporting') : t('salesAnalysis.exportXlsx')}
          </button>
          <button type="button" className="btn" onClick={() => window.print()} disabled={!data?.snapshot?.hasData}>
            {t(`${K}.print`)}
          </button>
        </div>
      </div>
      <p className="arx-printhead">
        <strong>{t(`${K}.printTitle`)}</strong>
        {data?.snapshot?.cutoffDate ? ` · ${t(`${K}.snapshot.cutoff`, { date: f.date(data.snapshot.cutoffDate) })}` : ''}
      </p>
      {report.isError ? (
        <QueryError error={report.error} />
      ) : !data ? (
        minIssue ? null : <Spinner block label={t('common.loading')} />
      ) : !data.snapshot?.hasData ? (
        <EmptyState
          title={t(`${K}.emptyTitle`)}
          body={t(onImport ? `${K}.emptyBodyImport` : `${K}.emptyBody`)}
          action={onImport ? <button type="button" className="btn flow" onClick={onImport}>{t(`${K}.goImport`)}</button> : undefined}
        />
      ) : (
        <>
          <ArKpis report={data} loading={report.isFetching} />
          <Panel title={t(`${K}.agingTitle`)} subtitle={t(`${K}.agingSub`)}>
            <AgingBar aging={data.totals?.aging} label={t(`${K}.agingTitle`)} table />
          </Panel>
          {filters.groupBy !== 'CLIENT' && <GroupsPanel report={data} groupBy={filters.groupBy} onPick={(patch) => set({ ...patch, groupBy: 'CLIENT' })} />}
          <ClientsPanel rows={data.clients ?? NO_ROWS} selected={selected} onSelect={onSelect} />
          {selected && <ClientDetail key={selected} publicId={selected} onClose={() => onSelect(null)} />}
        </>
      )}
      {report.isFetching && data && (
        <span className="sr-only" role="status">
          {t('common.loading')}
        </span>
      )}
    </>
  )
}

function ArKpis({ report, loading }: { report: ArReport; loading: boolean }) {
  const t = useT()
  const fm = useSaFormat()
  const tot = report.totals ?? {}
  return (
    <KpiTiles
      label={t(`${K}.kpis`)}
      loading={loading}
      items={[
        { key: 'open', label: t(`${K}.kpi.open`), value: fm.money(tot.openTotal ?? 0) },
        { key: 'notYetDue', label: t(`${K}.kpi.notYetDue`), value: fm.money(tot.notYetDue ?? 0) },
        { key: 'overdue', label: t(`${K}.kpi.overdue`), value: fm.money(tot.overdue ?? 0), tone: (tot.overdue ?? 0) > 0 ? 'down' : undefined },
        { key: 'credits', label: t(`${K}.kpi.credits`), value: fm.money(tot.credits ?? 0) },
        { key: 'net', label: t(`${K}.kpi.net`), value: fm.money(tot.netBalance ?? 0) },
        { key: 'overdueClients', label: t(`${K}.kpi.overdueClients`), value: t(`${K}.kpi.ofClients`, { n: tot.overdueClientCount ?? 0, total: tot.clientCount ?? 0 }) },
      ]}
    />
  )
}

function GroupsPanel({ report, groupBy, onPick }: { report: ArReport; groupBy: ArGroupBy; onPick: (patch: Partial<ArFilters>) => void }) {
  const t = useT()
  const fm = useSaFormat()
  const rows = report.groups ?? NO_ROWS
  const columns = useMemo<DataColumn<ArGroup>[]>(
    () => [
      { id: 'label', header: t(`${K}.groupBy.${groupBy}`), cell: (g) => groupLabel(groupBy, g, t), sortValue: (g) => groupLabel(groupBy, g, t), card: 'title' },
      { id: 'clients', header: t(`${K}.col.clients`), cell: (g) => fm.units(g.clientCount ?? 0), sortValue: (g) => g.clientCount ?? 0, align: 'end', exportValue: (g) => g.clientCount ?? 0 },
      { id: 'overdueClients', header: t(`${K}.col.overdueClients`), cell: (g) => fm.units(g.overdueClientCount ?? 0), sortValue: (g) => g.overdueClientCount ?? 0, align: 'end', exportValue: (g) => g.overdueClientCount ?? 0 },
      { id: 'open', header: t(`${K}.col.open`), cell: (g) => fm.money(g.openTotal ?? 0), sortValue: (g) => g.openTotal ?? 0, align: 'end', exportValue: (g) => g.openTotal ?? 0 },
      { id: 'overdue', header: t(`${K}.col.overdue`), cell: (g) => <span className={(g.overdue ?? 0) > 0 ? 'arx-late' : undefined}>{fm.money(g.overdue ?? 0)}</span>, sortValue: (g) => g.overdue ?? 0, align: 'end', exportValue: (g) => g.overdue ?? 0 },
      { id: 'a90', header: t(`${K}.aging.over90`), cell: (g) => fm.money(g.aging?.over90 ?? 0), sortValue: (g) => g.aging?.over90 ?? 0, align: 'end', exportValue: (g) => g.aging?.over90 ?? 0 },
      { id: 'credits', header: t(`${K}.col.credits`), cell: (g) => fm.money(g.credits ?? 0), sortValue: (g) => g.credits ?? 0, align: 'end', exportValue: (g) => g.credits ?? 0 },
      { id: 'net', header: t(`${K}.col.net`), cell: (g) => fm.money(g.netBalance ?? 0), sortValue: (g) => g.netBalance ?? 0, align: 'end', exportValue: (g) => g.netBalance ?? 0 },
      { id: 'oldest', header: t(`${K}.col.oldest`), cell: (g) => (g.oldestOverdueDays != null ? <span className="arx-ui">{t(`${K}.daysLate`, { n: g.oldestOverdueDays })}</span> : '—'), sortValue: oldestSortValue, align: 'end', exportValue: (g) => g.oldestOverdueDays ?? null },
    ],
    [t, fm, groupBy],
  )
  const pick = (g: ArGroup) => {
    const patch = groupFilter(groupBy, g.key)
    if (patch) onPick(patch)
  }
  return (
    <Panel title={t(`${K}.groupsTitle`, { by: t(`${K}.groupByLower.${groupBy}`) })} subtitle={t(`${K}.groupsSub`)} badge={rows.length} flush>
      <DataTable
        label={t(`${K}.groupsTable`)}
        columns={columns}
        rows={rows}
        rowKey={(g) => g.key ?? ''}
        onRowClick={pick}
        rowActions={[{ key: 'open', label: t(`${K}.openGroup`), icon: <IconChevronRight />, onClick: pick, visible: (g) => groupFilter(groupBy, g.key) !== null }]}
        empty={<p className="sa-muted arx-pad">{t(`${K}.noRows`)}</p>}
      />
    </Panel>
  )
}

function ClientsPanel({ rows, selected, onSelect }: { rows: readonly ArClientRow[]; selected: string | null; onSelect: (id: string) => void }) {
  const t = useT()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArClientRow>[]>(
    () => [
      {
        id: 'client',
        header: t(`${K}.col.client`),
        cell: (c) => (
          <span className="arx-client">
            <span className="mono arx-code">{c.clientCode}</span>
            {c.clientName}
          </span>
        ),
        sortValue: (c) => c.clientName ?? '',
        exportValue: (c) => `${c.clientCode ?? ''} · ${c.clientName ?? ''}`,
        card: 'title',
      },
      { id: 'route', header: t(`${K}.col.route`), cell: (c) => c.routeName || '—', sortValue: (c) => c.routeName ?? '' },
      { id: 'rep', header: t(`${K}.col.rep`), cell: (c) => c.repName || '—', sortValue: (c) => c.repName ?? '' },
      { id: 'chain', header: t(`${K}.col.chain`), cell: (c) => c.chainName || '—', sortValue: (c) => c.chainName ?? '' },
      { id: 'open', header: t(`${K}.col.open`), cell: (c) => fm.money(c.openTotal ?? 0), sortValue: (c) => c.openTotal ?? 0, align: 'end', exportValue: (c) => c.openTotal ?? 0 },
      { id: 'overdue', header: t(`${K}.col.overdue`), cell: (c) => <span className={(c.overdue ?? 0) > 0 ? 'arx-late' : undefined}>{fm.money(c.overdue ?? 0)}</span>, sortValue: (c) => c.overdue ?? 0, align: 'end', exportValue: (c) => c.overdue ?? 0 },
      { id: 'oldest', header: t(`${K}.col.oldest`), cell: (c) => (c.oldestOverdueDays != null ? <span className="arx-ui">{t(`${K}.daysLate`, { n: c.oldestOverdueDays })}</span> : '—'), sortValue: oldestSortValue, align: 'end', exportValue: (c) => c.oldestOverdueDays ?? null },
      { id: 'credits', header: t(`${K}.col.credits`), cell: (c) => fm.money(c.credits ?? 0), sortValue: (c) => c.credits ?? 0, align: 'end', exportValue: (c) => c.credits ?? 0 },
      { id: 'net', header: t(`${K}.col.net`), cell: (c) => fm.money(c.netBalance ?? 0), sortValue: (c) => c.netBalance ?? 0, align: 'end', exportValue: (c) => c.netBalance ?? 0 },
      { id: 'decision', header: t(`${K}.col.decision`), cell: (c) => <DecisionChip decision={c.decision} />, sortValue: (c) => c.decision ?? '', exportValue: (c) => t(`${K}.decision.${decisionKey(c.decision)}`) },
    ],
    [t, fm],
  )
  return (
    <Panel title={t(`${K}.clientsTitle`)} subtitle={t(`${K}.clientsSub`)} badge={rows.length} flush>
      <DataTable
        label={t(`${K}.clientsTable`)}
        columns={columns}
        rows={rows}
        rowKey={(c) => c.clientPublicId ?? String(c.clientId)}
        onRowClick={(c) => c.clientPublicId && onSelect(c.clientPublicId)}
        rowClassName={(c) => (c.clientPublicId === selected ? 'arx-sel' : undefined)}
        rowActions={[{ key: 'open', label: t(`${K}.openDetail`), icon: <IconChevronRight />, onClick: (c) => c.clientPublicId && onSelect(c.clientPublicId) }]}
        empty={<EmptyState title={t(`${K}.noClients`)} body={t(`${K}.noClientsBody`)} />}
      />
    </Panel>
  )
}

function ClientDetail({ publicId, onClose }: { publicId: string; onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const q = useArClient(publicId)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [publicId])
  const d = q.data
  const g = d?.guard
  const mode = guardModeKey(g?.effectiveMode)
  const pending = d?.pending ?? NO_ROWS
  // Lote 258: «Autorizar a vender» (promesa de pago hasta una fecha y un monto) con orders.overdue_override
  const [granting, setGranting] = useState(false)
  const promise = d?.activeAuthorization?.isCurrent ? d.activeAuthorization : null
  return (
    <div ref={ref} className="arx-detail">
      <Panel
        title={d ? t(`${K}.detailTitle`, { code: d.clientCode ?? '', name: d.clientName ?? '' }) : t(`${K}.detail`)}
        actions={
          <>
            {d && (
              <Can perm="orders.overdue_override">
                <button type="button" className="btn sm flow sa-noprint" onClick={() => setGranting(true)}>
                  {t('salesAuth.promise.grantButtonShort')}
                </button>
              </Can>
            )}
            <button type="button" className="btn sm sa-noprint" onClick={onClose}>
              {t(`${K}.closeDetail`)}
            </button>
          </>
        }
      >
        {q.isError ? (
          <QueryError error={q.error} />
        ) : !d ? (
          <Spinner block label={t('common.loading')} />
        ) : (
          <>
            <dl className="arx-facts" aria-label={t(`${K}.detailFacts`)}>
              <div><dt>{t(`${K}.kpi.open`)}</dt><dd>{fm.money(d.openTotal ?? 0)}</dd></div>
              <div><dt>{t(`${K}.kpi.notYetDue`)}</dt><dd>{fm.money(d.notYetDue ?? 0)}</dd></div>
              <div><dt>{t(`${K}.kpi.overdue`)}</dt><dd className={(d.overdue ?? 0) > 0 ? 'arx-late' : undefined}>{fm.money(d.overdue ?? 0)}</dd></div>
              <div><dt>{t(`${K}.kpi.credits`)}</dt><dd>{fm.money(d.credits ?? 0)}</dd></div>
              <div><dt>{t(`${K}.kpi.net`)}</dt><dd>{fm.money(d.netBalance ?? 0)}</dd></div>
              <div><dt>{t(`${K}.col.oldest`)}</dt><dd className="arx-txt">{d.oldestOverdueDays != null ? t(`${K}.daysLate`, { n: d.oldestOverdueDays }) : t(`${K}.notDue`)}</dd></div>
            </dl>
            <AgingBar aging={d.aging} label={t(`${K}.agingOf`, { name: d.clientName ?? '' })} />
            {g && (
              <div className="arx-rule" role="status">
                <p>
                  <b>{t('clients.receivable.rule')}</b> {mode ? t(`clients.receivable.mode.${mode}`) : (g.effectiveMode ?? '—')} · {t('clients.receivable.decisionNow')} <DecisionChip decision={g.decision} />
                </p>
                {g.message && <p>{g.message}</p>}
              </div>
            )}
            {promise && (
              <p className="note" role="status" data-testid="ar-promise">
                {t('salesAuth.promise.reportLine', { date: f.date(promise.validUntil), amount: f.money(promise.maxAmount ?? 0), remaining: f.money(promise.remaining ?? 0) })}
              </p>
            )}
            <h3 className="arx-h3">{t(`${K}.invoicesTitle`, { n: d.invoices?.length ?? 0 })}</h3>
            <div className="arx-flush">
              <ArInvoicesTable rows={d.invoices ?? NO_ROWS} label={t(`${K}.invoicesTable`)} />
            </div>
            <h3 className="arx-h3">{t(`${K}.creditsTitle`, { n: d.creditItems?.length ?? 0 })}</h3>
            <div className="arx-flush">
              <ArCreditsTable rows={d.creditItems ?? NO_ROWS} label={t(`${K}.creditsTable`)} />
            </div>
            {pending.length > 0 && (
              <>
                <h3 className="arx-h3">{t(`${K}.pendingOfClient`, { n: pending.length })}</h3>
                <div className="arx-flush">
                  <PendingInvoicesTable rows={pending} label={t(`${K}.pendingOfClientTable`)} showReason />
                </div>
              </>
            )}
            <p className="sa-muted arx-note">{t(`${K}.detailNote`, { date: f.date(d.snapshot?.cutoffDate) })}</p>
          </>
        )}
      </Panel>
      {granting && d && (
        <GrantPromiseDialog open clientPublicId={publicId} clientName={d.clientName ?? ''} myLimit={d.myLimit} current={d.activeAuthorization} onClose={() => setGranting(false)} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------- pendientes

function PendingInvoicesTable({ rows, label, showReason = false, empty }: { rows: readonly ArPendingInvoice[]; label: string; showReason?: boolean; empty?: string }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArPendingInvoice>[]>(() => {
    const cols: DataColumn<ArPendingInvoice>[] = [
      { id: 'number', header: t(`${K}.pcol.number`), cell: (r) => <span className="mono">{r.invoiceNumber}</span>, sortValue: (r) => r.invoiceNumber ?? '', exportValue: (r) => r.invoiceNumber ?? '', card: 'title' },
      { id: 'client', header: t(`${K}.pcol.client`), cell: (r) => r.clientName ?? '—', sortValue: (r) => r.clientName ?? '' },
      { id: 'issue', header: t(`${K}.pcol.issue`), cell: (r) => (r.issueDate ? f.date(r.issueDate) : '—'), sortValue: (r) => r.issueDate ?? '' },
      { id: 'due', header: t(`${K}.pcol.due`), cell: (r) => (r.dueDate ? f.date(r.dueDate) : '—'), sortValue: (r) => r.dueDate ?? '' },
      { id: 'total', header: t(`${K}.pcol.total`), cell: (r) => fm.money(r.total ?? 0), sortValue: (r) => r.total ?? 0, align: 'end', exportValue: (r) => r.total ?? 0 },
      { id: 'qb', header: t(`${K}.pcol.quickBooks`), cell: (r) => (r.quickBooksAt ? f.date(r.quickBooksAt) : <span className="sa-muted">{t(`${K}.notExportedYet`)}</span>), sortValue: (r) => r.quickBooksAt ?? '', exportValue: (r) => (r.quickBooksAt ? f.date(r.quickBooksAt) : t(`${K}.notExportedYet`)) },
    ]
    if (showReason)
      cols.push({
        id: 'reason',
        header: t(`${K}.pcol.reason`),
        cell: (r) => {
          const k = pendingReasonKey(r.reason)
          return <Chip tone={k === 'toConfirm' ? 'warn' : k === 'afterCutoff' ? 'cap' : 'neutral'} title={k ? t(`${K}.reasonHelp.${k}`) : undefined}>{k ? t(`${K}.reason.${k}`) : (r.reason ?? '—')}</Chip>
        },
        sortValue: (r) => r.reason ?? '',
        exportValue: (r) => (pendingReasonKey(r.reason) ? t(`${K}.reason.${pendingReasonKey(r.reason)}`) : (r.reason ?? '')),
      })
    else
      cols.push({
        id: 'state',
        header: t(`${K}.pcol.state`),
        cell: (r) => t(`${K}.collection.${collectionKey(r.collectionState)}`),
        sortValue: (r) => r.collectionState ?? '',
      })
    return cols
  }, [t, f, fm, showReason])
  return <DataTable label={label} columns={columns} rows={rows} rowKey={(r) => r.invoicePublicId ?? r.invoiceNumber ?? ''} empty={<p className="sa-muted arx-pad">{empty ?? t(`${K}.noRows`)}</p>} />
}

function PendingSection({ canLink }: { canLink: boolean }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const q = useArPending()
  const [linking, setLinking] = useState<string | null>(null)
  const d = q.data
  const unmatched = d?.unmatched ?? NO_ROWS
  const unmatchedCols = useMemo<DataColumn<ArUnmatchedName>[]>(
    () => [
      { id: 'name', header: t(`${K}.ucol.name`), cell: (r) => r.nameRaw ?? '', sortValue: (r) => r.nameRaw ?? '', card: 'title' },
      { id: 'items', header: t(`${K}.ucol.items`), cell: (r) => fm.units(r.items ?? 0), sortValue: (r) => r.items ?? 0, align: 'end', exportValue: (r) => r.items ?? 0 },
      { id: 'amount', header: t(`${K}.ucol.amount`), cell: (r) => fm.money(r.amount ?? 0), sortValue: (r) => r.amount ?? 0, align: 'end', exportValue: (r) => r.amount ?? 0 },
      { id: 'oldest', header: t(`${K}.ucol.oldest`), cell: (r) => f.date(r.oldestDate), sortValue: (r) => r.oldestDate ?? '' },
    ],
    [t, f, fm],
  )
  if (q.isError) return <QueryError error={q.error} />
  if (!d) return <Spinner block label={t('common.loading')} />
  return (
    <>
      <Panel title={t(`${K}.pending.toConfirm`)} subtitle={t(`${K}.pending.toConfirmSub`)} badge={d.toConfirm?.length ?? 0} flush>
        <PendingInvoicesTable rows={d.toConfirm ?? NO_ROWS} label={t(`${K}.pending.toConfirm`)} empty={t(`${K}.pending.toConfirmEmpty`)} />
      </Panel>
      <Panel title={t(`${K}.pending.unmatched`)} subtitle={t(canLink ? `${K}.pending.unmatchedSub` : `${K}.pending.unmatchedSubRead`)} badge={unmatched.length} flush>
        <DataTable
          label={t(`${K}.pending.unmatched`)}
          columns={unmatchedCols}
          rows={unmatched}
          rowKey={(r) => r.nameRaw ?? ''}
          rowActions={canLink ? [{ key: 'link', label: t(`${K}.link.action`), onClick: (r) => setLinking(r.nameRaw ?? null) }] : undefined}
          empty={<p className="sa-muted arx-pad">{t(`${K}.pending.unmatchedEmpty`)}</p>}
        />
      </Panel>
      <Panel title={t(`${K}.pending.notInQuickBooks`)} subtitle={t(`${K}.pending.notInQuickBooksSub`)} badge={d.notInQuickBooks?.length ?? 0} flush>
        <PendingInvoicesTable rows={d.notInQuickBooks ?? NO_ROWS} label={t(`${K}.pending.notInQuickBooks`)} showReason empty={t(`${K}.pending.notInQuickBooksEmpty`)} />
      </Panel>
      {canLink && <LinkModal key={linking ?? ''} name={linking} onClose={() => setLinking(null)} />}
    </>
  )
}

/** «Enlazar a un cliente»: el buscador de clientes del análisis (como Configuración → Emparejar) y POST /receivables/link. */
function LinkModal({ name, onClose }: { name: string | null; onClose: () => void }) {
  const t = useT()
  // se monta de nuevo con cada nombre (key): el buscador arranca con el nombre de QuickBooks
  const [text, setText] = useState(name ?? '')
  const [q, setQ] = useState(name ?? '')
  const [picked, setPicked] = useState<{ id: number; label: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const link = useArLink()
  useEffect(() => {
    const id = setTimeout(() => setQ(text), 300)
    return () => clearTimeout(id)
  }, [text])
  const clients = useSalesClients({ unassigned: false, repId: null, q }, 1, 20, !!name && q.trim().length > 0)
  const options = (clients.data?.items ?? []).map((c) => ({ id: c.clientId ?? 0, label: c.name ?? '', hint: c.code ?? undefined }))
  const submit = async () => {
    if (!name || !picked) return
    setError(null)
    try {
      const r = await link.mutateAsync({ name, clientId: picked.id })
      toast.success(t(`${K}.link.done`, { name, client: r.clientName ?? picked.label, n: r.itemsRelinked ?? 0 }))
      onClose()
    } catch (err) {
      setError(applyProblemDetails(err).title)
    }
  }
  return (
    <Modal
      open={name !== null}
      title={t(`${K}.link.title`)}
      onClose={onClose}
      size="md"
      dismissible={!link.isPending}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={link.isPending}>{t('common.cancel')}</button>
          <button type="button" className="btn flow" disabled={!picked || link.isPending} onClick={() => void submit()}>{t(`${K}.link.confirm`)}</button>
        </>
      }
    >
      <p>
        {t(`${K}.link.name`)}: <strong>{name}</strong>
      </p>
      <p className="help">{t(`${K}.link.help`)}</p>
      {error && <p className="ferr" role="alert">{error}</p>}
      <div className="f">
        <label htmlFor="arx-link-q">{t(`${K}.link.search`)}</label>
        <input id="arx-link-q" type="search" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
      </div>
      <div className="sa-picklist" role="listbox" aria-label={t(`${K}.link.results`)}>
        {clients.isFetching && options.length === 0 ? (
          <Spinner />
        ) : options.length === 0 ? (
          <p className="sa-muted">{t(`${K}.link.noResults`)}</p>
        ) : (
          options.map((o) => (
            <button key={o.id} type="button" role="option" aria-selected={picked?.id === o.id} className={`unrow${picked?.id === o.id ? ' on' : ''}`} onClick={() => setPicked({ id: o.id, label: o.label })}>
              <span>{o.label}</span>
              {o.hint && <span className="meta mono"> · {o.hint}</span>}
            </button>
          ))
        )}
      </div>
    </Modal>
  )
}
