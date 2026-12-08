// Lote 257 — Excel de «Morosidad»: Resumen (fecha de corte, filtros, totales y antigüedad con porcentajes por fórmula), Grupos (si se agrupa por ruta, cadena o
// representante), Clientes (todos los filtrados, con fórmulas de totales), Facturas y Créditos (de cada cliente con saldo, pedidos al exportar) y Pendientes (por
// confirmar, externas sin emparejar y sin pasar a QuickBooks). Mismo patrón que salesAnalysisExcel.ts / fieldRouteExcel.ts (celdas con tipo y formato, fórmulas con
// su valor ya calculado). Funciones puras: reciben los datos, `t` y los formatos de fecha de la compañía; se prueban sin descargar nada.
import type { WorkBook } from 'xlsx'
import { FMT, buildWorkbook, col, fx, num, type SheetSpec, type XRow } from './salesAnalysisExcel'
import {
  AGING_KEYS,
  agingTotal,
  decisionKey,
  groupLabel,
  guardModeKey,
  itemTypeKey,
  originKey,
  pendingReasonKey,
  type ArPending,
  type ArReport,
  type ClientReceivable,
  type TFn,
} from './receivablesRules'

type XlsxModule = typeof import('xlsx')

export interface ArExcelFormat {
  /** Día con el formato de la compañía ('YYYY-MM-DD' o un instante del API). */
  date: (v: string | null | undefined) => string
}

export interface ArWorkbookInput {
  report: ArReport
  /** Detalle de los clientes del informe (en cualquier orden); los que falten no aportan facturas. */
  details: readonly ClientReceivable[]
  pending: ArPending | null
  /** La oración de filtros de la pantalla («Filtros: Ruta Norte · Solo vencido», de useExportHeading) o '' (= «Sin filtros»). */
  filters: string
  t: TFn
  fmt: ArExcelFormat
}

const K = 'salesAnalysis.ar'

/** Las hojas del libro. */
export function arSheets({ report, details, pending, filters, t, fmt }: ArWorkbookInput): SheetSpec[] {
  const k = (key: string, p?: Record<string, string | number>) => t(`${K}.xlsx.${key}`, p)
  const snap = report.snapshot
  const cutoff = snap?.hasData ? k('cutoff', { date: fmt.date(snap.cutoffDate) }) : t(`${K}.snapshot.none`)
  const head: XRow[] = [[cutoff], [filters || k('noFilters')]]
  if (snap?.stale) head.push([t(`${K}.snapshot.stale`, { n: snap.maxStaleDays ?? 0 })])
  const tot = report.totals ?? {}
  const groupBy = (report.groupBy ?? 'CLIENT') as 'CLIENT' | 'ROUTE' | 'CHAIN' | 'REP'
  const agingHeads = AGING_KEYS.map((a) => t(`${K}.aging.${a}`))

  // ---- Resumen ----
  const r: XRow[] = [[k('summaryTitle')], ...head, []]
  r.push([k('concept'), k('value')])
  const rFirst = r.length + 1
  r.push(
    [t(`${K}.kpi.open`), num(tot.openTotal ?? 0, FMT.moneyPlain)],
    [t(`${K}.kpi.notYetDue`), num(tot.notYetDue ?? 0, FMT.moneyPlain)],
    [t(`${K}.kpi.overdue`), num(tot.overdue ?? 0, FMT.moneyPlain)],
    [t(`${K}.kpi.credits`), num(tot.credits ?? 0, FMT.moneyPlain)],
    [t(`${K}.kpi.net`), fx(`B${rFirst}-B${rFirst + 3}`, tot.netBalance ?? 0, FMT.moneyPlain)],
    [t(`${K}.kpi.clients`), num(tot.clientCount ?? 0, FMT.units)],
    [t(`${K}.kpi.overdueClients`), num(tot.overdueClientCount ?? 0, FMT.units)],
    [k('unmatchedOpen'), num(tot.unmatchedOpen ?? 0, FMT.moneyPlain)],
    [k('toConfirm'), num(tot.toConfirmCount ?? 0, FMT.units)],
    [k('notInQuickBooks'), num(tot.notInQuickBooksCount ?? 0, FMT.units)],
  )
  const rLast = r.length
  r.push([], [k('agingTitle')], [t(`${K}.aging.bucket`), t(`${K}.aging.amount`), t(`${K}.aging.share`)])
  const aFirst = r.length + 1
  const aTotal = agingTotal(tot.aging)
  const aTotRow = aFirst + AGING_KEYS.length
  AGING_KEYS.forEach((a, i) => {
    const v = Math.max(0, tot.aging?.[a] ?? 0)
    r.push([agingHeads[i], num(v, FMT.moneyPlain), fx(`IF(B${aTotRow}>0,B${aFirst + i}/B${aTotRow},0)`, aTotal > 0 ? v / aTotal : 0, FMT.pct1)])
  })
  r.push([t(`${K}.aging.total`), fx(`SUM(B${aFirst}:B${aTotRow - 1})`, aTotal, FMT.moneyPlain), fx(`IF(B${aTotRow}>0,1,0)`, aTotal > 0 ? 1 : 0, FMT.pct1)])

  const sheets: SheetSpec[] = [{ name: k('sheetSummary'), rows: r, widths: [40, 18, 12], headerRow: rFirst - 1, filterLastRow: rLast }]

  // ---- Grupos ----
  if (groupBy !== 'CLIENT') {
    const g: XRow[] = [[k('groupsTitle', { by: t(`${K}.groupByLower.${groupBy}`) })], ...head, []]
    g.push([t(`${K}.groupBy.${groupBy}`), k('clients'), k('overdueClients'), k('open'), k('notYetDue'), k('overdue'), ...agingHeads.slice(1), k('credits'), k('net'), k('oldest')])
    const gFirst = g.length + 1
    for (const x of report.groups ?? []) {
      g.push([
        groupLabel(groupBy, x, t),
        num(x.clientCount ?? 0, FMT.units),
        num(x.overdueClientCount ?? 0, FMT.units),
        num(x.openTotal ?? 0, FMT.moneyPlain),
        num(x.notYetDue ?? 0, FMT.moneyPlain),
        num(x.overdue ?? 0, FMT.moneyPlain),
        num(x.aging?.days1To30 ?? 0, FMT.moneyPlain),
        num(x.aging?.days31To60 ?? 0, FMT.moneyPlain),
        num(x.aging?.days61To90 ?? 0, FMT.moneyPlain),
        num(x.aging?.over90 ?? 0, FMT.moneyPlain),
        num(x.credits ?? 0, FMT.moneyPlain),
        num(x.netBalance ?? 0, FMT.moneyPlain),
        num(x.oldestOverdueDays ?? null, FMT.units),
      ])
    }
    const gLast = g.length
    if (gLast >= gFirst) {
      const sum = (c: number, v: number | undefined, z: string) => fx(`SUM(${col(c)}${gFirst}:${col(c)}${gLast})`, v ?? 0, z)
      g.push([
        k('total'), sum(1, tot.clientCount, FMT.units), sum(2, tot.overdueClientCount, FMT.units), sum(3, tot.openTotal, FMT.moneyPlain), sum(4, tot.notYetDue, FMT.moneyPlain),
        sum(5, tot.overdue, FMT.moneyPlain), sum(6, tot.aging?.days1To30, FMT.moneyPlain), sum(7, tot.aging?.days31To60, FMT.moneyPlain), sum(8, tot.aging?.days61To90, FMT.moneyPlain),
        sum(9, tot.aging?.over90, FMT.moneyPlain), sum(10, tot.credits, FMT.moneyPlain), sum(11, tot.netBalance, FMT.moneyPlain), '',
      ])
    } else g.push([k('noRows')])
    sheets.push({ name: k('sheetGroups'), rows: g, widths: [30, 9, 11, 14, 14, 14, 13, 13, 13, 13, 13, 14, 10], headerRow: gFirst - 1, filterLastRow: gLast })
  }

  // ---- Clientes ----
  const c: XRow[] = [[k('clientsTitle')], ...head, []]
  c.push([
    k('code'), k('client'), k('route'), k('rep'), k('chain'), k('invoices'), k('open'), k('notYetDue'), k('overdue'), ...agingHeads.slice(1), k('credits'), k('net'), k('oldest'),
    k('counted'), k('mode'), k('decision'),
  ])
  const cFirst = c.length + 1
  for (const x of report.clients ?? []) {
    const mode = guardModeKey(x.effectiveMode)
    c.push([
      x.clientCode ?? '',
      x.clientName ?? '',
      x.routeName ?? '',
      x.repName ?? '',
      x.chainName ?? '',
      num(x.invoiceCount ?? 0, FMT.units),
      num(x.openTotal ?? 0, FMT.moneyPlain),
      num(x.notYetDue ?? 0, FMT.moneyPlain),
      num(x.overdue ?? 0, FMT.moneyPlain),
      num(x.aging?.days1To30 ?? 0, FMT.moneyPlain),
      num(x.aging?.days31To60 ?? 0, FMT.moneyPlain),
      num(x.aging?.days61To90 ?? 0, FMT.moneyPlain),
      num(x.aging?.over90 ?? 0, FMT.moneyPlain),
      num(x.credits ?? 0, FMT.moneyPlain),
      num(x.netBalance ?? 0, FMT.moneyPlain),
      num(x.oldestOverdueDays ?? null, FMT.units),
      num(x.overdueCounted ?? 0, FMT.moneyPlain),
      mode ? t(`clients.receivable.mode.${mode}`) : (x.effectiveMode ?? ''),
      t(`${K}.decision.${decisionKey(x.decision)}`),
    ])
  }
  const cLast = c.length
  if (cLast >= cFirst) {
    const sum = (ci: number, v: number | undefined, z: string) => fx(`SUM(${col(ci)}${cFirst}:${col(ci)}${cLast})`, v ?? 0, z)
    c.push([
      k('total'), k('clientsCount', { n: tot.clientCount ?? 0 }), '', '', '', '', sum(6, tot.openTotal, FMT.moneyPlain), sum(7, tot.notYetDue, FMT.moneyPlain), sum(8, tot.overdue, FMT.moneyPlain),
      sum(9, tot.aging?.days1To30, FMT.moneyPlain), sum(10, tot.aging?.days31To60, FMT.moneyPlain), sum(11, tot.aging?.days61To90, FMT.moneyPlain), sum(12, tot.aging?.over90, FMT.moneyPlain),
      sum(13, tot.credits, FMT.moneyPlain), sum(14, tot.netBalance, FMT.moneyPlain), '', '', '', '',
    ])
  } else c.push([k('noRows')])
  sheets.push({ name: k('sheetClients'), rows: c, widths: [12, 30, 16, 18, 18, 9, 13, 13, 13, 12, 12, 12, 12, 12, 13, 9, 13, 16, 12], headerRow: cFirst - 1, filterLastRow: cLast })

  // ---- Facturas y créditos ----
  const order = new Map((report.clients ?? []).map((x, i) => [x.clientPublicId ?? '', i]))
  const sorted = [...details].sort((a, b) => (order.get(a.clientPublicId ?? '') ?? 1e9) - (order.get(b.clientPublicId ?? '') ?? 1e9))
  const yes = t(`${K}.xlsx.yes`)
  const f: XRow[] = [[k('invoicesTitle')], ...head, []]
  f.push([k('code'), k('client'), k('doc'), k('type'), k('date'), k('due'), k('dueQb'), k('dueTeikem'), k('dueDiff'), k('days'), k('balance'), k('origin'), k('terms'), k('po')])
  const fFirst = f.length + 1
  for (const d of sorted)
    for (const x of d.invoices ?? []) {
      const it = itemTypeKey(x.itemType)
      const og = originKey(x.origin)
      f.push([
        d.clientCode ?? '', d.clientName ?? '', x.docNumber ?? '', it ? t(`${K}.itemType.${it}`) : (x.itemType ?? ''), fmt.date(x.docDate), fmt.date(x.dueDate), fmt.date(x.dueDateQuickBooks),
        fmt.date(x.dueDateTeikem), x.dueDateDiff ? yes : '', num(x.daysOverdue ?? 0, FMT.units), num(x.openBalance ?? 0, FMT.moneyPlain), og ? t(`${K}.origin.${og}`) : (x.origin ?? ''),
        x.terms ?? '', x.poNumber ?? '',
      ])
    }
  const fLast = f.length
  if (fLast >= fFirst) f.push([k('total'), '', '', '', '', '', '', '', '', '', fx(`SUM(K${fFirst}:K${fLast})`, sorted.reduce((s, d) => s + (d.invoices ?? []).reduce((a, x) => a + (x.openBalance ?? 0), 0), 0), FMT.moneyPlain)])
  else f.push([k('noRows')])
  sheets.push({ name: k('sheetInvoices'), rows: f, widths: [12, 28, 14, 14, 11, 11, 11, 11, 9, 8, 13, 13, 14, 12], headerRow: fFirst - 1, filterLastRow: fLast })

  const cr: XRow[] = [[k('creditsTitle')], ...head, []]
  cr.push([k('code'), k('client'), k('type'), k('doc'), k('date'), k('credit')])
  const crFirst = cr.length + 1
  for (const d of sorted)
    for (const x of d.creditItems ?? []) {
      const it = itemTypeKey(x.itemType)
      cr.push([d.clientCode ?? '', d.clientName ?? '', it ? t(`${K}.itemType.${it}`) : (x.itemType ?? ''), x.docNumber ?? '', fmt.date(x.docDate), num(x.amount ?? 0, FMT.moneyPlain)])
    }
  const crLast = cr.length
  if (crLast >= crFirst) cr.push([k('total'), '', '', '', '', fx(`SUM(F${crFirst}:F${crLast})`, sorted.reduce((s, d) => s + (d.creditItems ?? []).reduce((a, x) => a + (x.amount ?? 0), 0), 0), FMT.moneyPlain)])
  else cr.push([k('noRows')])
  sheets.push({ name: k('sheetCredits'), rows: cr, widths: [12, 28, 16, 14, 11, 13], headerRow: crFirst - 1, filterLastRow: crLast })

  // ---- Pendientes ----
  const p: XRow[] = [[k('pendingTitle')], [cutoff], []]
  p.push([t(`${K}.pending.toConfirm`)], [k('invoice'), k('client'), k('issue'), k('due'), k('total'), k('inQuickBooks')])
  for (const x of pending?.toConfirm ?? []) p.push([x.invoiceNumber ?? '', x.clientName ?? '', fmt.date(x.issueDate), fmt.date(x.dueDate), num(x.total ?? 0, FMT.moneyPlain), fmt.date(x.quickBooksAt)])
  if ((pending?.toConfirm ?? []).length === 0) p.push([k('none')])
  p.push([], [t(`${K}.pending.unmatched`)], [k('qbName'), k('items'), k('amount'), k('oldestDate')])
  for (const x of pending?.unmatched ?? []) p.push([x.nameRaw ?? '', num(x.items ?? 0, FMT.units), num(x.amount ?? 0, FMT.moneyPlain), fmt.date(x.oldestDate)])
  if ((pending?.unmatched ?? []).length === 0) p.push([k('none')])
  p.push([], [t(`${K}.pending.notInQuickBooks`)], [k('invoice'), k('client'), k('issue'), k('due'), k('total'), k('reason')])
  for (const x of pending?.notInQuickBooks ?? []) {
    const rk = pendingReasonKey(x.reason)
    p.push([x.invoiceNumber ?? '', x.clientName ?? '', fmt.date(x.issueDate), fmt.date(x.dueDate), num(x.total ?? 0, FMT.moneyPlain), rk ? t(`${K}.reason.${rk}`) : (x.reason ?? '')])
  }
  if ((pending?.notInQuickBooks ?? []).length === 0) p.push([k('none')])
  sheets.push({ name: k('sheetPending'), rows: p, widths: [28, 28, 12, 12, 13, 22] })

  return sheets
}

export function buildArWorkbook(XLSX: XlsxModule, input: ArWorkbookInput): WorkBook {
  return buildWorkbook(XLSX, arSheets(input))
}
