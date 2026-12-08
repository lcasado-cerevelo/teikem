// Lote 257 — «Morosidad › Importar reporte de QuickBooks» (sales.receivables.import): elegir el CSV «Facturas abiertas» (Open Invoices) y, si se quiere, la fecha de
// corte → «Simular» (POST /receivables/import con dryRun: no escribe nada) muestra el reporte completo: conteos, totales contra la línea TOTAL, conciliadas, externas,
// sin emparejar, créditos, por confirmar (con casillas para marcarlas «cobradas» y «Marcar todas»), conflictos con las dos versiones, diferencias de vencimiento y
// advertencias. «Confirmar» solo después de simular el MISMO archivo y la misma fecha; si el servidor pide confirmar un cambio grande (requiresConfirmLargeChange o 409
// large_change), un aviso fuerte con la casilla «Entiendo que muchas facturas dejarán de estar abiertas». Abajo, los lotes confirmados (el vigente marcado). Los
// mensajes del servidor salen tal cual.
import { useMemo, useState, type ReactNode } from 'react'
import { applyProblemDetails, toApiError } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n/useT'
import { Chip } from '../../kernel/ui/Chip'
import { ConfirmDialog } from '../../kernel/ui/ConfirmDialog'
import { DataTable, type DataColumn } from '../../kernel/ui/DataTable'
import { DateField } from '../../kernel/ui/DateField'
import { Panel } from '../../kernel/ui/Panel'
import { Spinner } from '../../kernel/ui/Spinner'
import { toast } from '../../kernel/ui/toast'
import { OriginChip } from './ArParts'
import { useArBatches, useArImport } from './receivablesApi'
import {
  canConfirm,
  collectionKey,
  conflictKey,
  itemTypeKey,
  largeChangeOf,
  pendingReasonKey,
  simulationKey,
  sortBatches,
  toConfirmNumbers,
  type ArBatch,
  type ArImportConflict,
  type ArImportCredit,
  type ArImportDueDiff,
  type ArImportExternal,
  type ArImportMatched,
  type ArImportReport,
  type ArImportTeikemInvoice,
  type ArUnmatchedName,
} from './receivablesRules'
import { QueryError, Warnings } from './SaParts'
import { useSaFormat } from './saFormat'

const K = 'salesAnalysis.ar.imp'
const NO_ROWS: never[] = []

export function ReceivablesImport() {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const run = useArImport()
  const [file, setFile] = useState<File | null>(null)
  const [cutoff, setCutoff] = useState('')
  const [report, setReport] = useState<ArImportReport | null>(null)
  const [simKey, setSimKey] = useState<string | null>(null)
  const [marked, setMarked] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [large, setLarge] = useState<{ leavingOpen: number; previouslyOpen: number } | null>(null)
  const [largeOk, setLargeOk] = useState(false)
  const key = simulationKey(file, cutoff)
  const simulated = canConfirm(report, simKey, key)
  const needsLarge = !!large || (simulated && !!report?.requiresConfirmLargeChange)
  const largeInfo = large ?? (report?.requiresConfirmLargeChange ? { leavingOpen: report.leavingOpen ?? 0, previouslyOpen: report.previouslyOpen ?? 0 } : null)
  const allNumbers = useMemo(() => toConfirmNumbers(report), [report])

  const reset = () => {
    setReport(null)
    setSimKey(null)
    setMarked([])
    setLarge(null)
    setLargeOk(false)
    setError(null)
  }

  const simulate = async () => {
    if (!file) return
    reset()
    try {
      const r = await run.mutateAsync({ file, fileName: file.name, cutoffDate: cutoff, dryRun: true })
      setReport(r)
      setSimKey(key)
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }

  const confirm = async () => {
    if (!file) return
    setError(null)
    try {
      const r = await run.mutateAsync({
        file,
        fileName: file.name,
        cutoffDate: cutoff,
        dryRun: false,
        confirmLargeChange: needsLarge && largeOk,
        markToConfirmAsPaid: marked,
        markAll: allNumbers.length > 0 && marked.length === allNumbers.length,
      })
      setReport(r)
      setSimKey(null)
      setMarked([])
      setLarge(null)
      setLargeOk(false)
      setConfirming(false)
      toast.success(t(`${K}.confirmed`, { date: f.date(r.cutoffDate) }))
    } catch (e) {
      const err = toApiError(e)
      const lc = largeChangeOf(err)
      setConfirming(false)
      if (lc) {
        setLarge(lc)
        setLargeOk(false)
      }
      setError(err.title)
    }
  }

  return (
    <>
      <Panel title={t(`${K}.title`)} subtitle={t(`${K}.sub`)}>
        <ol className="arx-steps">
          <li>{t(`${K}.step1`)}</li>
          <li>{t(`${K}.step2`)}</li>
          <li>{t(`${K}.step3`)}</li>
          <li>{t(`${K}.step4`)}</li>
        </ol>
        <div className="arx-form">
          <div className="f">
            <label htmlFor="arx-imp-file">{t(`${K}.file`)}</label>
            <input
              id="arx-imp-file"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null)
                reset()
              }}
              aria-describedby="arx-imp-file-help"
            />
            <p className="help" id="arx-imp-file-help">{t(`${K}.fileHelp`)}</p>
          </div>
          <div className="f">
            <label htmlFor="arx-imp-cutoff">{t(`${K}.cutoff`)}</label>
            <DateField id="arx-imp-cutoff" value={cutoff} onChange={(v) => (setCutoff(v), reset())} max={f.today()} autoOpen={false} aria-describedby="arx-imp-cutoff-help" />
            <p className="help" id="arx-imp-cutoff-help">{t(`${K}.cutoffHelp`)}</p>
          </div>
        </div>
        {error && <p className="ferr" role="alert">{error}</p>}
        {largeInfo && needsLarge && (
          <div className="arx-large" role="alert">
            <p><b>{t(`${K}.largeTitle`)}</b></p>
            <p>{t(`${K}.largeBody`, { leaving: largeInfo.leavingOpen, open: largeInfo.previouslyOpen })}</p>
            <label className="arx-check">
              <input type="checkbox" checked={largeOk} onChange={(e) => setLargeOk(e.target.checked)} />
              <span>{t(`${K}.largeCheck`)}</span>
            </label>
          </div>
        )}
        <div className="arx-acts">
          <button type="button" className="btn flow" disabled={!file || run.isPending} onClick={() => void simulate()}>
            {run.isPending && !confirming ? t(`${K}.simulating`) : t(`${K}.simulate`)}
          </button>
          <button type="button" className="btn" disabled={!simulated || run.isPending || (needsLarge && !largeOk)} onClick={() => setConfirming(true)}>
            {t(`${K}.confirm`)}
          </button>
          {!simulated && <span className="help">{t(`${K}.simulateFirst`)}</span>}
        </div>
        {report && <ImportReport report={report} marked={marked} setMarked={setMarked} allNumbers={allNumbers} />}
        <ConfirmDialog
          open={confirming}
          title={t(`${K}.confirmTitle`)}
          message={t(`${K}.confirmBody`, {
            file: file?.name ?? '',
            date: f.date(report?.cutoffDate),
            matched: report?.counts?.matched ?? 0,
            external: report?.counts?.external ?? 0,
            toConfirm: report?.counts?.toConfirm ?? 0,
            paid: allNumbers.length > 0 && marked.length === allNumbers.length ? allNumbers.length : marked.length,
            total: fm.money(report?.totalOpen ?? 0),
          })}
          confirmLabel={t(`${K}.confirm`)}
          onConfirm={confirm}
          onClose={() => setConfirming(false)}
        />
      </Panel>
      <BatchesPanel />
    </>
  )
}

function ImportReport({ report, marked, setMarked, allNumbers }: { report: ArImportReport; marked: string[]; setMarked: (v: string[]) => void; allNumbers: string[] }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const c = report.counts ?? {}
  const totalsMatch = report.reportTotal == null || Math.abs((report.reportTotal ?? 0) - (report.rowsTotal ?? 0)) < 0.005
  const counts: { key: string; value: number }[] = [
    { key: 'rows', value: c.rows ?? 0 },
    { key: 'matched', value: c.matched ?? 0 },
    { key: 'partial', value: c.partial ?? 0 },
    { key: 'external', value: c.external ?? 0 },
    { key: 'unmatched', value: c.unmatched ?? 0 },
    { key: 'credits', value: c.credits ?? 0 },
    { key: 'toConfirm', value: c.toConfirm ?? 0 },
    { key: 'markedPaid', value: c.markedPaid ?? 0 },
    { key: 'autoPaid', value: c.autoPaid ?? 0 },
    { key: 'notInQuickBooks', value: c.notInQuickBooks ?? 0 },
    { key: 'afterCutoff', value: c.afterCutoff ?? 0 },
    { key: 'conflicts', value: c.conflicts ?? 0 },
    { key: 'dueDateDiffs', value: c.dueDateDiffs ?? 0 },
  ]
  const notIn = [...(report.notInQuickBooks ?? [])]
  return (
    <section className="arx-report" aria-label={t(`${K}.result`)}>
      <h3>
        {report.dryRun ? t(`${K}.dryRunResult`) : t(`${K}.realResult`)} <Chip tone={report.dryRun ? 'disp' : 'deliv'}>{report.dryRun ? t(`${K}.nothingSaved`) : t(`${K}.saved`)}</Chip>
      </h3>
      {report.action === 'REPLACE_SAME_FILE' && <p className="note arx-replace" role="status">{t(`${K}.replaceSame`)}</p>}
      <dl className="arx-facts">
        <div><dt>{t(`${K}.fFile`)}</dt><dd className="arx-txt">{report.fileName}</dd></div>
        <div><dt>{t(`${K}.fCutoff`)}</dt><dd className="arx-txt">{f.date(report.cutoffDate)}{report.suggestedCutoffDate && report.suggestedCutoffDate !== report.cutoffDate ? ` (${t(`${K}.suggested`, { date: f.date(report.suggestedCutoffDate) })})` : ''}</dd></div>
        <div><dt>{t(`${K}.fOpen`)}</dt><dd>{fm.money(report.totalOpen ?? 0)}</dd></div>
        <div><dt>{t(`${K}.fCredits`)}</dt><dd>{fm.money(report.totalCredits ?? 0)}</dd></div>
        <div><dt>{t(`${K}.fOverdue`)}</dt><dd className={(report.totalOverdue ?? 0) > 0 ? 'arx-late' : undefined}>{fm.money(report.totalOverdue ?? 0)}</dd></div>
        <div>
          <dt>{t(`${K}.fReportTotal`)}</dt>
          <dd className="arx-txt">
            {report.reportTotal != null ? fm.money(report.reportTotal) : '—'} <Chip tone={totalsMatch ? 'deliv' : 'fail'}>{totalsMatch ? t(`${K}.totalsMatch`) : t(`${K}.totalsDiffer`, { sum: fm.money(report.rowsTotal ?? 0) })}</Chip>
          </dd>
        </div>
      </dl>
      <dl className="arx-counts" aria-label={t(`${K}.counts`)}>
        {counts.map((x) => (
          <div key={x.key}>
            <dt>{t(`${K}.count.${x.key}`)}</dt>
            <dd>{fm.units(x.value)}</dd>
          </div>
        ))}
      </dl>
      <Warnings items={report.warnings} />
      <ToConfirmList rows={report.toConfirm ?? NO_ROWS} dryRun={!!report.dryRun} marked={marked} setMarked={setMarked} allNumbers={allNumbers} />
      <Section title={t(`${K}.list.conflicts`, { n: report.conflicts?.length ?? 0 })} open={(report.conflicts?.length ?? 0) > 0} help={t(`${K}.help.conflicts`)}>
        <ConflictsTable rows={report.conflicts ?? NO_ROWS} />
      </Section>
      <Section title={t(`${K}.list.matched`, { n: report.matched?.length ?? 0 })} help={t(`${K}.help.matched`)}>
        <MatchedTable rows={report.matched ?? NO_ROWS} />
      </Section>
      <Section title={t(`${K}.list.dueDiffs`, { n: report.dueDateDiffs?.length ?? 0 })} help={t(`${K}.help.dueDiffs`)}>
        <DueDiffTable rows={report.dueDateDiffs ?? NO_ROWS} />
      </Section>
      <Section title={t(`${K}.list.external`, { n: report.external?.length ?? 0 })} help={t(`${K}.help.external`)}>
        <ExternalTable rows={report.external ?? NO_ROWS} />
      </Section>
      <Section title={t(`${K}.list.unmatched`, { n: report.unmatched?.length ?? 0 })} open={(report.unmatched?.length ?? 0) > 0} help={t(`${K}.help.unmatched`)}>
        <UnmatchedTable rows={report.unmatched ?? NO_ROWS} />
      </Section>
      <Section title={t(`${K}.list.credits`, { n: report.credits?.length ?? 0 })} help={t(`${K}.help.credits`)}>
        <CreditsTable rows={report.credits ?? NO_ROWS} />
      </Section>
      <Section title={t(`${K}.list.autoPaid`, { n: report.autoPaid?.length ?? 0 })} help={t(`${K}.help.autoPaid`)}>
        <TeikemInvoicesTable rows={report.autoPaid ?? NO_ROWS} label={t(`${K}.list.autoPaidTable`)} />
      </Section>
      <Section title={t(`${K}.list.notInQuickBooks`, { n: notIn.length })} help={t(`${K}.help.notInQuickBooks`)}>
        <TeikemInvoicesTable rows={notIn} label={t(`${K}.list.notInQuickBooksTable`)} showReason />
      </Section>
    </section>
  )
}

function Section({ title, help, open = false, children }: { title: string; help?: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined}>
      <summary>{title}</summary>
      {help && <p className="help">{help}</p>}
      {children}
    </details>
  )
}

function ToConfirmList({ rows, dryRun, marked, setMarked, allNumbers }: { rows: readonly ArImportTeikemInvoice[]; dryRun: boolean; marked: string[]; setMarked: (v: string[]) => void; allNumbers: string[] }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const toggle = (n: string, on: boolean) => setMarked(on ? [...marked.filter((x) => x !== n), n] : marked.filter((x) => x !== n))
  // sin useMemo: las casillas dependen de lo marcado en cada pintada
  const columns = (() => {
    const cols: DataColumn<ArImportTeikemInvoice>[] = []
    if (dryRun)
      cols.push({
        id: 'mark',
        header: t(`${K}.markPaid`),
        cell: (r) => (
          <label className="arx-check">
            <input type="checkbox" checked={marked.includes(r.invoiceNumber ?? '')} onChange={(e) => toggle(r.invoiceNumber ?? '', e.target.checked)} aria-label={t(`${K}.markPaidOf`, { number: r.invoiceNumber ?? '' })} />
          </label>
        ),
        exportable: false,
      })
    cols.push(
      { id: 'number', header: t(`${K}.col.invoice`), cell: (r) => <span className="mono">{r.invoiceNumber}</span>, sortValue: (r) => r.invoiceNumber ?? '', exportValue: (r) => r.invoiceNumber ?? '', card: 'title' },
      { id: 'client', header: t(`${K}.col.client`), cell: (r) => r.clientName ?? '—', sortValue: (r) => r.clientName ?? '' },
      { id: 'issue', header: t(`${K}.col.issue`), cell: (r) => (r.issueDate ? f.date(r.issueDate) : '—'), sortValue: (r) => r.issueDate ?? '' },
      { id: 'total', header: t(`${K}.col.total`), cell: (r) => fm.money(r.total ?? 0), sortValue: (r) => r.total ?? 0, align: 'end', exportValue: (r) => r.total ?? 0 },
      { id: 'qb', header: t(`${K}.col.inQuickBooks`), cell: (r) => (r.quickBooksAt ? f.date(r.quickBooksAt) : '—'), sortValue: (r) => r.quickBooksAt ?? '' },
      {
        id: 'state',
        header: t(`${K}.col.newState`),
        cell: (r) => (r.markedPaid || collectionKey(r.newState) === 'paidQb' ? <Chip tone="deliv">{t('salesAnalysis.ar.collection.paidQb')}</Chip> : <Chip tone="warn">{t('salesAnalysis.ar.collection.toConfirm')}</Chip>),
        sortValue: (r) => r.newState ?? '',
        exportValue: (r) => t(`salesAnalysis.ar.collection.${r.markedPaid ? 'paidQb' : collectionKey(r.newState)}`),
      },
    )
    return cols
  })()
  return (
    <details open={rows.length > 0 || undefined}>
      <summary>{t(`${K}.list.toConfirm`, { n: rows.length })}</summary>
      <p className="help">{t(`${K}.help.toConfirm`)}</p>
      {dryRun && rows.length > 0 && (
        <div className="arx-mark">
          <button type="button" className="btn sm" onClick={() => setMarked(allNumbers)} disabled={marked.length === allNumbers.length}>{t(`${K}.markAll`)}</button>
          <button type="button" className="btn sm" onClick={() => setMarked([])} disabled={marked.length === 0}>{t(`${K}.markNone`)}</button>
          <span className="help" role="status">{t(`${K}.markedCount`, { n: marked.length, total: allNumbers.length })}</span>
        </div>
      )}
      <DataTable label={t(`${K}.list.toConfirmTable`)} columns={columns} rows={rows} rowKey={(r) => r.invoicePublicId ?? r.invoiceNumber ?? ''} pagination={rows.length > 25} exportable={false} empty={<p className="sa-muted arx-pad">{t(`${K}.none`)}</p>} />
    </details>
  )
}

function MatchedTable({ rows }: { rows: readonly ArImportMatched[] }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArImportMatched>[]>(
    () => [
      { id: 'doc', header: t(`${K}.col.invoice`), cell: (r) => <span className="mono">{r.docNumber}</span>, sortValue: (r) => r.docNumber ?? '', exportValue: (r) => r.docNumber ?? '', card: 'title' },
      { id: 'client', header: t(`${K}.col.client`), cell: (r) => r.clientName ?? '—', sortValue: (r) => r.clientName ?? '' },
      { id: 'date', header: t(`${K}.col.issue`), cell: (r) => f.date(r.docDate), sortValue: (r) => r.docDate ?? '' },
      { id: 'teikem', header: t(`${K}.col.teikemTotal`), cell: (r) => fm.money(r.teikemTotal ?? 0), sortValue: (r) => r.teikemTotal ?? 0, align: 'end', exportValue: (r) => r.teikemTotal ?? 0 },
      {
        id: 'balance',
        header: t(`${K}.col.openBalance`),
        cell: (r) => (
          <>
            {fm.money(r.openBalance ?? 0)}
            {r.partial && <span className="arx-diff">{t(`${K}.partial`)}</span>}
          </>
        ),
        sortValue: (r) => r.openBalance ?? 0,
        align: 'end',
        exportValue: (r) => r.openBalance ?? 0,
      },
      { id: 'due', header: t(`${K}.col.dueTeikem`), cell: (r) => (r.dueDateTeikem ? f.date(r.dueDateTeikem) : '—'), sortValue: (r) => r.dueDateTeikem ?? '' },
      { id: 'dueQb', header: t(`${K}.col.dueQb`), cell: (r) => (r.dueDateQuickBooks ? f.date(r.dueDateQuickBooks) : '—'), sortValue: (r) => r.dueDateQuickBooks ?? '' },
      { id: 'prev', header: t(`${K}.col.previous`), cell: (r) => t(`salesAnalysis.ar.collection.${collectionKey(r.previousState)}`), sortValue: (r) => r.previousState ?? '' },
    ],
    [t, f, fm],
  )
  return <DataTable label={t(`${K}.list.matchedTable`)} columns={columns} rows={rows} rowKey={(r) => r.docNumber ?? ''} pagination={rows.length > 25} exportable={false} empty={<p className="sa-muted arx-pad">{t(`${K}.none`)}</p>} />
}

function ExternalTable({ rows }: { rows: readonly ArImportExternal[] }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArImportExternal>[]>(
    () => [
      { id: 'doc', header: t(`${K}.col.doc`), cell: (r) => <span className="mono">{r.docNumber || '—'}</span>, sortValue: (r) => r.docNumber ?? '', exportValue: (r) => r.docNumber ?? '', card: 'title' },
      { id: 'name', header: t(`${K}.col.qbName`), cell: (r) => r.nameRaw ?? '', sortValue: (r) => r.nameRaw ?? '' },
      { id: 'client', header: t(`${K}.col.client`), cell: (r) => r.clientName ?? <span className="sa-muted">{t(`${K}.noClient`)}</span>, sortValue: (r) => r.clientName ?? '', exportValue: (r) => r.clientName ?? '' },
      { id: 'date', header: t(`${K}.col.issue`), cell: (r) => f.date(r.docDate), sortValue: (r) => r.docDate ?? '' },
      { id: 'due', header: t(`${K}.col.due`), cell: (r) => (r.dueDate ? f.date(r.dueDate) : '—'), sortValue: (r) => r.dueDate ?? '' },
      { id: 'terms', header: t(`${K}.col.terms`), cell: (r) => r.terms || '—', sortValue: (r) => r.terms ?? '' },
      { id: 'balance', header: t(`${K}.col.openBalance`), cell: (r) => fm.money(r.openBalance ?? 0), sortValue: (r) => r.openBalance ?? 0, align: 'end', exportValue: (r) => r.openBalance ?? 0 },
      { id: 'origin', header: t(`${K}.col.origin`), cell: (r) => <OriginChip origin={r.origin} />, sortValue: (r) => r.origin ?? '' },
    ],
    [t, f, fm],
  )
  return <DataTable label={t(`${K}.list.externalTable`)} columns={columns} rows={rows} rowKey={(r) => `${r.line}`} pagination={rows.length > 25} exportable={false} empty={<p className="sa-muted arx-pad">{t(`${K}.none`)}</p>} />
}

function UnmatchedTable({ rows }: { rows: readonly ArUnmatchedName[] }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArUnmatchedName>[]>(
    () => [
      { id: 'name', header: t(`${K}.col.qbName`), cell: (r) => r.nameRaw ?? '', sortValue: (r) => r.nameRaw ?? '', card: 'title' },
      { id: 'items', header: t(`${K}.col.items`), cell: (r) => fm.units(r.items ?? 0), sortValue: (r) => r.items ?? 0, align: 'end', exportValue: (r) => r.items ?? 0 },
      { id: 'amount', header: t(`${K}.col.amount`), cell: (r) => fm.money(r.amount ?? 0), sortValue: (r) => r.amount ?? 0, align: 'end', exportValue: (r) => r.amount ?? 0 },
      { id: 'oldest', header: t(`${K}.col.oldest`), cell: (r) => f.date(r.oldestDate), sortValue: (r) => r.oldestDate ?? '' },
    ],
    [t, f, fm],
  )
  return <DataTable label={t(`${K}.list.unmatchedTable`)} columns={columns} rows={rows} rowKey={(r) => r.nameRaw ?? ''} pagination={rows.length > 25} exportable={false} empty={<p className="sa-muted arx-pad">{t(`${K}.allMatched`)}</p>} />
}

function CreditsTable({ rows }: { rows: readonly ArImportCredit[] }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArImportCredit>[]>(
    () => [
      { id: 'type', header: t(`${K}.col.type`), cell: (r) => (itemTypeKey(r.itemType) ? t(`salesAnalysis.ar.itemType.${itemTypeKey(r.itemType)}`) : (r.qbType ?? '—')), sortValue: (r) => r.itemType ?? '', card: 'title' },
      { id: 'doc', header: t(`${K}.col.doc`), cell: (r) => <span className="mono">{r.docNumber || '—'}</span>, sortValue: (r) => r.docNumber ?? '', exportValue: (r) => r.docNumber ?? '' },
      { id: 'name', header: t(`${K}.col.qbName`), cell: (r) => r.nameRaw ?? '', sortValue: (r) => r.nameRaw ?? '' },
      { id: 'client', header: t(`${K}.col.client`), cell: (r) => r.clientName ?? <span className="sa-muted">{t(`${K}.noClient`)}</span>, sortValue: (r) => r.clientName ?? '', exportValue: (r) => r.clientName ?? '' },
      { id: 'date', header: t(`${K}.col.issue`), cell: (r) => f.date(r.docDate), sortValue: (r) => r.docDate ?? '' },
      { id: 'amount', header: t(`${K}.col.credit`), cell: (r) => fm.money(r.amount ?? 0), sortValue: (r) => r.amount ?? 0, align: 'end', exportValue: (r) => r.amount ?? 0 },
    ],
    [t, f, fm],
  )
  return <DataTable label={t(`${K}.list.creditsTable`)} columns={columns} rows={rows} rowKey={(r) => `${r.line}`} pagination={rows.length > 25} exportable={false} empty={<p className="sa-muted arx-pad">{t(`${K}.none`)}</p>} />
}

function ConflictsTable({ rows }: { rows: readonly ArImportConflict[] }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArImportConflict>[]>(
    () => [
      { id: 'doc', header: t(`${K}.col.invoice`), cell: (r) => <span className="mono">{r.docNumber}</span>, sortValue: (r) => r.docNumber ?? '', exportValue: (r) => r.docNumber ?? '', card: 'title' },
      { id: 'client', header: t(`${K}.col.client`), cell: (r) => r.clientName ?? '—', sortValue: (r) => r.clientName ?? '' },
      {
        id: 'teikem',
        header: t(`${K}.col.teikemVersion`),
        cell: (r) => {
          const k = conflictKey(r.kind)
          return (
            <span className="arx-twov">
              <b>{k ? t(`${K}.conflict.${k}`) : (r.kind ?? '')}</b>
              <span>{t(`${K}.conflictWho`, { total: fm.money(r.teikemTotal ?? 0), who: r.teikemByName ?? '—', when: r.teikemAtUtc ? f.dateTime(r.teikemAtUtc) : '—' })}</span>
            </span>
          )
        },
        sortValue: (r) => r.kind ?? '',
        exportValue: (r) => (conflictKey(r.kind) ? t(`${K}.conflict.${conflictKey(r.kind)}`) : (r.kind ?? '')),
      },
      {
        id: 'qb',
        header: t(`${K}.col.qbVersion`),
        cell: (r) => (
          <span className="arx-twov">
            <b>{t(`${K}.qbOpen`)}</b>
            <span>{fm.money(r.openBalance ?? 0)}</span>
          </span>
        ),
        sortValue: (r) => r.openBalance ?? 0,
        exportValue: (r) => r.openBalance ?? 0,
      },
    ],
    [t, f, fm],
  )
  return <DataTable label={t(`${K}.list.conflictsTable`)} columns={columns} rows={rows} rowKey={(r) => r.docNumber ?? ''} pagination={rows.length > 25} exportable={false} empty={<p className="sa-muted arx-pad">{t(`${K}.none`)}</p>} />
}

function DueDiffTable({ rows }: { rows: readonly ArImportDueDiff[] }) {
  const t = useT()
  const f = useFormat()
  const columns = useMemo<DataColumn<ArImportDueDiff>[]>(
    () => [
      { id: 'doc', header: t(`${K}.col.invoice`), cell: (r) => <span className="mono">{r.docNumber}</span>, sortValue: (r) => r.docNumber ?? '', exportValue: (r) => r.docNumber ?? '', card: 'title' },
      { id: 'teikem', header: t(`${K}.col.dueTeikem`), cell: (r) => (r.dueDateTeikem ? f.date(r.dueDateTeikem) : '—'), sortValue: (r) => r.dueDateTeikem ?? '' },
      { id: 'qb', header: t(`${K}.col.dueQb`), cell: (r) => (r.dueDateQuickBooks ? f.date(r.dueDateQuickBooks) : '—'), sortValue: (r) => r.dueDateQuickBooks ?? '' },
      { id: 'prevails', header: t(`${K}.col.prevails`), cell: (r) => ((r.prevails ?? '').toUpperCase() === 'TEIKEM' ? t(`${K}.prevails.teikem`) : t(`${K}.prevails.quickBooks`)), sortValue: (r) => r.prevails ?? '' },
    ],
    [t, f],
  )
  return <DataTable label={t(`${K}.list.dueDiffsTable`)} columns={columns} rows={rows} rowKey={(r) => r.docNumber ?? ''} pagination={rows.length > 25} exportable={false} empty={<p className="sa-muted arx-pad">{t(`${K}.none`)}</p>} />
}

function TeikemInvoicesTable({ rows, label, showReason = false }: { rows: readonly ArImportTeikemInvoice[]; label: string; showReason?: boolean }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArImportTeikemInvoice>[]>(() => {
    const cols: DataColumn<ArImportTeikemInvoice>[] = [
      { id: 'number', header: t(`${K}.col.invoice`), cell: (r) => <span className="mono">{r.invoiceNumber}</span>, sortValue: (r) => r.invoiceNumber ?? '', exportValue: (r) => r.invoiceNumber ?? '', card: 'title' },
      { id: 'client', header: t(`${K}.col.client`), cell: (r) => r.clientName ?? '—', sortValue: (r) => r.clientName ?? '' },
      { id: 'issue', header: t(`${K}.col.issue`), cell: (r) => (r.issueDate ? f.date(r.issueDate) : '—'), sortValue: (r) => r.issueDate ?? '' },
      { id: 'total', header: t(`${K}.col.total`), cell: (r) => fm.money(r.total ?? 0), sortValue: (r) => r.total ?? 0, align: 'end', exportValue: (r) => r.total ?? 0 },
    ]
    if (showReason)
      cols.push({
        id: 'reason',
        header: t(`${K}.col.reason`),
        cell: (r) => {
          const k = pendingReasonKey(r.reason)
          return <Chip tone={k === 'afterCutoff' ? 'cap' : 'neutral'}>{k ? t(`salesAnalysis.ar.reason.${k}`) : (r.reason ?? '—')}</Chip>
        },
        sortValue: (r) => r.reason ?? '',
      })
    return cols
  }, [t, f, fm, showReason])
  return <DataTable label={label} columns={columns} rows={rows} rowKey={(r) => r.invoicePublicId ?? r.invoiceNumber ?? ''} pagination={rows.length > 25} exportable={false} empty={<p className="sa-muted arx-pad">{t(`${K}.none`)}</p>} />
}

function BatchesPanel() {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const q = useArBatches()
  const rows = useMemo(() => sortBatches(q.data ?? []), [q.data])
  const columns = useMemo<DataColumn<ArBatch>[]>(
    () => [
      {
        id: 'cutoff',
        header: t(`${K}.bcol.cutoff`),
        cell: (b) => (
          <span className="arx-nw">
            {f.date(b.cutoffDate)} {b.isCurrent && <Chip tone="deliv">{t(`${K}.current`)}</Chip>}
            {!b.isCurrent && b.replacedAtUtc && <Chip tone="neutral">{t(`${K}.replaced`)}</Chip>}
          </span>
        ),
        sortValue: (b) => b.cutoffDate ?? '',
        exportValue: (b) => f.date(b.cutoffDate),
        card: 'title',
      },
      { id: 'file', header: t(`${K}.bcol.file`), cell: (b) => <span className="arx-client">{b.fileName}</span>, sortValue: (b) => b.fileName ?? '' },
      { id: 'imported', header: t(`${K}.bcol.imported`), cell: (b) => `${f.dateTime(b.importedAtUtc)}${b.importedByName ? ` · ${b.importedByName}` : ''}`, sortValue: (b) => b.importedAtUtc ?? '' },
      { id: 'items', header: t(`${K}.bcol.items`), cell: (b) => fm.units(b.itemCount ?? 0), sortValue: (b) => b.itemCount ?? 0, align: 'end', exportValue: (b) => b.itemCount ?? 0 },
      { id: 'matched', header: t(`${K}.bcol.matched`), cell: (b) => fm.units(b.matchedCount ?? 0), sortValue: (b) => b.matchedCount ?? 0, align: 'end', exportValue: (b) => b.matchedCount ?? 0 },
      { id: 'external', header: t(`${K}.bcol.external`), cell: (b) => fm.units(b.externalCount ?? 0), sortValue: (b) => b.externalCount ?? 0, align: 'end', exportValue: (b) => b.externalCount ?? 0 },
      { id: 'toConfirm', header: t(`${K}.bcol.toConfirm`), cell: (b) => fm.units(b.toConfirmCount ?? 0), sortValue: (b) => b.toConfirmCount ?? 0, align: 'end', exportValue: (b) => b.toConfirmCount ?? 0 },
      { id: 'open', header: t(`${K}.bcol.open`), cell: (b) => fm.money(b.totalOpen ?? 0), sortValue: (b) => b.totalOpen ?? 0, align: 'end', exportValue: (b) => b.totalOpen ?? 0 },
      { id: 'overdue', header: t(`${K}.bcol.overdue`), cell: (b) => fm.money(b.totalOverdue ?? 0), sortValue: (b) => b.totalOverdue ?? 0, align: 'end', exportValue: (b) => b.totalOverdue ?? 0 },
    ],
    [t, f, fm],
  )
  return (
    <Panel title={t(`${K}.batches`)} subtitle={t(`${K}.batchesSub`)} badge={rows.length} flush>
      {q.isError ? (
        <div className="arx-pad"><QueryError error={q.error} /></div>
      ) : !q.data ? (
        <Spinner block label={t('common.loading')} />
      ) : (
        <DataTable label={t(`${K}.batches`)} columns={columns} rows={rows} rowKey={(b) => b.publicId ?? ''} rowClassName={(b) => (b.isCurrent ? undefined : 'dim')} empty={<p className="sa-muted arx-pad">{t(`${K}.noBatches`)}</p>} />
      )}
    </Panel>
  )
}
