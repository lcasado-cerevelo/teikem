// Lote 257 — piezas de cuentas por cobrar que comparten la pestaña «Morosidad» y la ficha del cliente: la barra de antigüedad (con su tabla accesible), los chips
// de origen y de decisión, la marca de diferencia de vencimiento, la línea «Cobros al …» y las tablas de facturas y créditos de un cliente.
import { useMemo } from 'react'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n/useT'
import { Chip } from '../../kernel/ui/Chip'
import { DataTable, type DataColumn } from '../../kernel/ui/DataTable'
import {
  DECISION_TONE,
  agingParts,
  decisionKey,
  itemTypeKey,
  originKey,
  ORIGIN_TONE,
  snapshotState,
  type ArAging,
  type ArClientCredit,
  type ArClientInvoice,
  type ArSnapshot,
} from './receivablesRules'
import { useSaFormat } from './saFormat'
import './receivables.css'

const K = 'salesAnalysis.ar'

/** Barra apilada de antigüedad (al día, 1–30, 31–60, 61–90, +90) con su leyenda; `table` agrega la tabla con montos y porcentajes. */
export function AgingBar({ aging, label, table = false }: { aging: ArAging | null | undefined; label: string; table?: boolean }) {
  const t = useT()
  const fm = useSaFormat()
  const parts = agingParts(aging)
  const total = parts.reduce((s, p) => s + p.amount, 0)
  const summary = parts.map((p) => `${t(`${K}.aging.${p.key}`)} ${fm.money(p.amount)}`).join(' · ')
  return (
    <div className="arx-aging">
      <div className="arx-agebar" role="img" aria-label={`${label}: ${summary}`}>
        {total > 0 ? parts.filter((p) => p.share > 0).map((p) => <span key={p.key} className={`arx-seg arx-a-${p.key}`} style={{ width: `${(p.share * 100).toFixed(2)}%` }} />) : <span className="arx-seg arx-a-empty" />}
      </div>
      <ul className="arx-agelegend" aria-hidden={table ? true : undefined}>
        {parts.map((p) => (
          <li key={p.key}>
            <i className={`arx-sw arx-a-${p.key}`} aria-hidden="true" />
            <span>{t(`${K}.aging.${p.key}`)}</span> <b className="mono">{fm.money(p.amount)}</b>
          </li>
        ))}
      </ul>
      {table && (
        <div className="sa-scroll">
          <table className="sa-mini arx-agetable">
            <caption className="sr-only">{label}</caption>
            <thead>
              <tr>
                <th scope="col">{t(`${K}.aging.bucket`)}</th>
                <th scope="col">{t(`${K}.aging.amount`)}</th>
                <th scope="col">{t(`${K}.aging.share`)}</th>
              </tr>
            </thead>
            <tbody>
              {parts.map((p) => (
                <tr key={p.key}>
                  <th scope="row">
                    <i className={`arx-sw arx-a-${p.key}`} aria-hidden="true" />
                    {t(`${K}.aging.${p.key}`)}
                  </th>
                  <td>{fm.money(p.amount)}</td>
                  <td>{fm.pct(p.share)}</td>
                </tr>
              ))}
              <tr className="tot">
                <th scope="row">{t(`${K}.aging.total`)}</th>
                <td>{fm.money(total)}</td>
                <td>{fm.pct(total > 0 ? 1 : 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function OriginChip({ origin }: { origin: string | null | undefined }) {
  const t = useT()
  const k = originKey(origin)
  return k ? <Chip tone={ORIGIN_TONE[k]} title={t(`${K}.originHelp.${k}`)}>{t(`${K}.origin.${k}`)}</Chip> : <span>{origin ?? '—'}</span>
}

export function DecisionChip({ decision }: { decision: string | null | undefined }) {
  const t = useT()
  const k = decisionKey(decision)
  if (k === 'none') return <span className="sa-muted">{t(`${K}.decision.none`)}</span>
  return <Chip tone={DECISION_TONE[k]}>{t(`${K}.decision.${k}`)}</Chip>
}

/** Marca «vence distinto» con las dos fechas en el título y en el texto para lectores de pantalla. */
export function DueDiffMark({ teikem, quickBooks }: { teikem: string | null | undefined; quickBooks: string | null | undefined }) {
  const t = useT()
  const f = useFormat()
  const text = t(`${K}.dueDiffHelp`, { teikem: teikem ? f.date(teikem) : '—', qb: quickBooks ? f.date(quickBooks) : '—' })
  return (
    <span className="arx-diff" title={text}>
      {t(`${K}.dueDiff`)}
      <span className="sr-only"> {text}</span>
    </span>
  )
}

/** «Cobros al {fecha} · hace N días · importó …» o «sin reporte»; desactualizada con el aviso fuerte. */
export function SnapshotLine({ snapshot, compact = false }: { snapshot: ArSnapshot | null | undefined; compact?: boolean }) {
  const t = useT()
  const f = useFormat()
  const st = snapshotState(snapshot)
  if (st === 'none') return <p className="arx-snap arx-snap-none" role="status">{t(`${K}.snapshot.none`)}</p>
  const s = snapshot!
  return (
    <div className={`arx-snap${st === 'stale' ? ' arx-snap-stale' : ''}`} role={st === 'stale' ? 'alert' : 'status'}>
      <p className="arx-snap-main">
        <b>{t(`${K}.snapshot.cutoff`, { date: f.date(s.cutoffDate) })}</b>{' '}
        <span className="arx-snap-age">{(s.ageDays ?? 0) <= 0 ? t(`${K}.snapshot.ageToday`) : (s.ageDays ?? 0) === 1 ? t(`${K}.snapshot.ageOne`) : t(`${K}.snapshot.age`, { n: s.ageDays ?? 0 })}</span>
        {!compact && s.importedAtUtc && <span className="sa-muted"> · {t(`${K}.snapshot.imported`, { date: f.dateTime(s.importedAtUtc), who: s.importedByName ?? '—' })}</span>}
      </p>
      {st === 'stale' && <p className="arx-snap-warn">{t(`${K}.snapshot.stale`, { n: s.maxStaleDays ?? 0 })}</p>}
    </div>
  )
}

/** Facturas (y cargos) con saldo de un cliente: número, tipo, fecha, vencimiento (marca si difiere), días vencida, saldo, origen y términos. */
export function ArInvoicesTable({ rows, label }: { rows: readonly ArClientInvoice[]; label: string }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArClientInvoice>[]>(
    () => [
      { id: 'doc', header: t(`${K}.icol.doc`), cell: (r) => <span className="mono">{r.docNumber || '—'}</span>, sortValue: (r) => r.docNumber ?? '', exportValue: (r) => r.docNumber ?? '', card: 'title' },
      { id: 'type', header: t(`${K}.icol.type`), cell: (r) => (itemTypeKey(r.itemType) ? t(`${K}.itemType.${itemTypeKey(r.itemType)}`) : (r.itemType ?? '—')), sortValue: (r) => r.itemType ?? '' },
      { id: 'date', header: t(`${K}.icol.date`), cell: (r) => <span className="arx-nw">{f.date(r.docDate)}</span>, sortValue: (r) => r.docDate ?? '', exportValue: (r) => f.date(r.docDate) },
      {
        id: 'due',
        header: t(`${K}.icol.due`),
        cell: (r) => (
          <>
            <span className="arx-nw">{r.dueDate ? f.date(r.dueDate) : '—'}</span>
            {r.dueDateDiff && <DueDiffMark teikem={r.dueDateTeikem} quickBooks={r.dueDateQuickBooks} />}
          </>
        ),
        sortValue: (r) => r.dueDate ?? null,
        exportValue: (r) => (r.dueDate ? f.date(r.dueDate) : ''),
      },
      {
        id: 'days',
        header: t(`${K}.icol.days`),
        cell: (r) => ((r.daysOverdue ?? 0) > 0 ? <span className="arx-late arx-ui">{t(`${K}.daysLate`, { n: r.daysOverdue ?? 0 })}</span> : <span className="sa-muted arx-ui">{t(`${K}.notDue`)}</span>),
        sortValue: (r) => r.daysOverdue ?? 0,
        align: 'end',
        exportValue: (r) => r.daysOverdue ?? 0,
      },
      { id: 'balance', header: t(`${K}.icol.balance`), cell: (r) => fm.money(r.openBalance), sortValue: (r) => r.openBalance ?? 0, align: 'end', exportValue: (r) => r.openBalance ?? 0 },
      { id: 'origin', header: t(`${K}.icol.origin`), cell: (r) => <OriginChip origin={r.origin} />, sortValue: (r) => r.origin ?? '', exportValue: (r) => (originKey(r.origin) ? t(`${K}.origin.${originKey(r.origin)}`) : (r.origin ?? '')) },
      { id: 'terms', header: t(`${K}.icol.terms`), cell: (r) => r.terms || '—', sortValue: (r) => r.terms ?? '' },
    ],
    [t, f, fm],
  )
  return (
    <DataTable
      label={label}
      columns={columns}
      rows={rows}
      rowKey={(r) => `${r.itemType}|${r.docNumber}|${r.docDate}|${r.openBalance}`}
      defaultSort={{ id: 'days', desc: true }}
      pagination={rows.length > 25}
      empty={<p className="sa-muted arx-pad">{t(`${K}.noInvoices`)}</p>}
    />
  )
}

export function ArCreditsTable({ rows, label }: { rows: readonly ArClientCredit[]; label: string }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const columns = useMemo<DataColumn<ArClientCredit>[]>(
    () => [
      { id: 'type', header: t(`${K}.icol.type`), cell: (r) => (itemTypeKey(r.itemType) ? t(`${K}.itemType.${itemTypeKey(r.itemType)}`) : (r.itemType ?? '—')), sortValue: (r) => r.itemType ?? '', card: 'title' },
      { id: 'doc', header: t(`${K}.icol.doc`), cell: (r) => <span className="mono">{r.docNumber || '—'}</span>, sortValue: (r) => r.docNumber ?? '', exportValue: (r) => r.docNumber ?? '' },
      { id: 'date', header: t(`${K}.icol.date`), cell: (r) => f.date(r.docDate), sortValue: (r) => r.docDate ?? '' },
      { id: 'amount', header: t(`${K}.icol.credit`), cell: (r) => fm.money(r.amount), sortValue: (r) => r.amount ?? 0, align: 'end', exportValue: (r) => r.amount ?? 0 },
    ],
    [t, f, fm],
  )
  return <DataTable label={label} columns={columns} rows={rows} rowKey={(r) => `${r.itemType}|${r.docNumber}|${r.docDate}|${r.amount}`} pagination={rows.length > 25} empty={<p className="sa-muted arx-pad">{t(`${K}.noCredits`)}</p>} />
}
