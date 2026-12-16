// Lote 256 — Excel de «Ruta del vendedor» con tres hojas: Jornadas (una fila por jornada con fórmulas de totales), Visitas del período (todas las
// visitas de las jornadas, pedidas por jornada al exportar) y Cobertura (por vendedor y la lista de clientes sin visita). Mismo patrón que
// salesAnalysisExcel.ts (celdas con tipo y formato, fórmulas con su valor calculado). Funciones puras: reciben los datos, `t` y los formatos de fecha y
// hora de la compañía; se prueban sin descargar nada.
import type { WorkBook } from 'xlsx'
import { FMT, buildWorkbook, col, fx, num, type SheetSpec, type XRow } from './salesAnalysisExcel'
import { durationSourceKey, endReasonKey, isUntracked, modeKey, notVisitedRows, sourceKey, type FieldCoverage, type FieldDays, type FieldSessionReport, type TFn } from './fieldRouteRules'

type XlsxModule = typeof import('xlsx')

export interface FieldFormat {
  /** Día con el formato de la compañía (un 'YYYY-MM-DD' o un instante del API). */
  date: (v: string | null | undefined) => string
  /** Hora en la zona de la compañía. */
  time: (v: string | null | undefined) => string
}

export interface FieldWorkbookInput {
  days: FieldDays
  /** Detalle de las jornadas de `days.rows` (en cualquier orden); las que falten no aportan visitas. */
  sessions: readonly FieldSessionReport[]
  coverage: FieldCoverage | null
  t: TFn
  fmt: FieldFormat
}

const yesNo = (v: boolean | null | undefined, t: TFn) => (v ? t('salesAnalysis.field.yes') : t('salesAnalysis.field.no'))

/** Las tres hojas del libro. */
export function fieldSheets({ days, sessions, coverage, t, fmt }: FieldWorkbookInput): SheetSpec[] {
  const k = (key: string, p?: Record<string, string | number>) => t(`salesAnalysis.field.xlsx.${key}`, p)
  const period = k('period', { from: fmt.date(days.from), to: fmt.date(days.to) })
  const mode = (m: string | null | undefined) => {
    const key = modeKey(m)
    return key ? t(`salesAnalysis.field.mode.${key}`) : (m ?? '')
  }
  const state = (isOpen: boolean | undefined, reason: string | null | undefined) => {
    if (isOpen) return t('salesAnalysis.field.open')
    const r = endReasonKey(reason)
    return r ? t(`salesAnalysis.field.endReason.${r}`) : t('salesAnalysis.field.closed')
  }

  // ---- Jornadas ----
  const rows = days.rows ?? []
  const j: XRow[] = [[k('daysTitle')], [period], []]
  j.push([
    k('date'), k('seller'), k('route'), k('mode'), k('state'), k('start'), k('end'), k('visits'), k('clients'), k('locations'), k('km'), k('kmEstimated'),
    k('fieldMin'), k('visitMin'), k('visitEstimated'), k('travelMin'), k('orders'), k('orderTotal'),
    // 2026-12-15 (requerimiento 12): al final, para no mover las columnas de las fórmulas
    k('withOrder'), k('withoutOrder'), k('avgVisitMin'),
  ])
  const first = j.length + 1
  for (const r of rows) {
    j.push([
      fmt.date(r.date),
      r.userName ?? '',
      r.salesRouteName ?? '',
      mode(r.mode),
      modeKey(r.mode) === 'notrack' ? t('salesAnalysis.field.closed') : state(r.isOpen, r.endReason),
      fmt.time(r.startedAtUtc),
      r.isOpen ? t('salesAnalysis.field.open') : fmt.time(r.endedAtUtc),
      num(r.visitCount ?? 0, FMT.units),
      num(r.clientCount ?? 0, FMT.units),
      num(r.locationsUpdated ?? 0, FMT.units),
      num(r.km, FMT.dec2),
      yesNo(r.kmEstimated, t),
      num(r.fieldMinutes ?? 0, FMT.units),
      num(r.visitMinutes ?? 0, FMT.units),
      yesNo(r.hasEstimatedVisits, t),
      num(r.travelMinutes ?? 0, FMT.units),
      num(r.orderCount ?? 0, FMT.units),
      num(r.orderTotal ?? 0, FMT.moneyPlain),
      num(r.visitsWithOrder ?? 0, FMT.units),
      num(r.visitsWithoutOrder ?? 0, FMT.units),
      num(r.avgVisitMinutes, FMT.units),
    ])
  }
  const last = j.length
  const tot = days.totals ?? {}
  const sum = (c: number, v: number | undefined, z: string) => (rows.length > 0 ? fx(`SUM(${col(c)}${first}:${col(c)}${last})`, v ?? 0, z) : num(v ?? 0, z))
  j.push([
    k('total'), k('sellersCount', { n: tot.sellers ?? 0 }), '', '', '', '', '',
    sum(7, tot.visitCount, FMT.units),
    num(tot.clientCount ?? 0, FMT.units),
    sum(9, tot.locationsUpdated, FMT.units),
    sum(10, tot.km, FMT.dec2),
    '',
    sum(12, tot.fieldMinutes, FMT.units),
    sum(13, tot.visitMinutes, FMT.units),
    '',
    sum(15, tot.travelMinutes, FMT.units),
    sum(16, tot.orderCount, FMT.units),
    sum(17, tot.orderTotal, FMT.moneyPlain),
    sum(18, tot.visitsWithOrder, FMT.units),
    sum(19, tot.visitsWithoutOrder, FMT.units),
    num(tot.avgVisitMinutes, FMT.units),
  ])
  j.push([], [k('clientsNote')])

  // ---- Visitas del período ----
  const byId = new Map(sessions.map((s) => [s.header?.sessionPublicId ?? '', s]))
  const v: XRow[] = [[k('visitsTitle')], [period], []]
  v.push([
    k('date'), k('seller'), k('mode'), k('seq'), k('code'), k('client'), k('chain'), k('route'), k('arrived'), k('left'), k('leftEstimated'), k('duration'),
    k('durationSource'), k('distance'), k('source'), k('locationUpdated'), k('kmPrev'), k('minPrev'), k('orders'), k('orderTotal'), k('orderNumbers'), k('note'),
    k('lat'), k('lng'),
  ])
  const vFirst = v.length + 1
  for (const r of rows) {
    const s = byId.get(r.sessionPublicId ?? '')
    for (const x of s?.visits ?? []) {
      const src = sourceKey(x.source)
      v.push([
        fmt.date(r.date),
        r.userName ?? '',
        mode(r.mode),
        num(x.seq ?? 0, FMT.units),
        x.clientCode ?? '',
        x.clientName ?? '',
        x.chainName ?? '',
        x.salesRouteName ?? '',
        fmt.time(x.arrivedAtUtc),
        x.leftAtUtc ? fmt.time(x.leftAtUtc) : '',
        x.leftAtUtc ? yesNo(x.leftEstimated, t) : '',
        num(x.durationMinutes, FMT.units),
        durationSourceKey(x.durationSource) ? t(`salesAnalysis.field.durationSource.${durationSourceKey(x.durationSource)}`) : '',
        num(x.distanceToClientM, FMT.units),
        isUntracked(x) ? t('salesAnalysis.field.untracked') : src ? t(`salesAnalysis.field.source.${src}`) : (x.source ?? ''),
        yesNo(x.clientLocationUpdated, t),
        num(x.kmFromPrevious, FMT.dec2),
        num(x.minutesFromPrevious, FMT.units),
        num(x.orderCount ?? 0, FMT.units),
        num(x.orderTotal ?? 0, FMT.moneyPlain),
        (x.orderNumbers ?? []).join(', '),
        x.note ?? '',
        num(x.latitude, '0.000000'),
        num(x.longitude, '0.000000'),
      ])
    }
  }
  const vLast = v.length
  if (vLast < vFirst) v.push([k('noVisits')])

  // ---- Cobertura ----
  const sellers = coverage?.sellers ?? []
  const c: XRow[] = [[k('coverageTitle')], [coverage ? k('period', { from: fmt.date(coverage.from), to: fmt.date(coverage.to) }) : period], []]
  c.push([k('seller'), k('assigned'), k('visited'), k('missing'), k('coverage'), k('others')])
  const cFirst = c.length + 1
  for (const s of sellers) {
    const R = c.length + 1
    c.push([
      s.userName ?? '',
      num(s.assignedClients ?? 0, FMT.units),
      num(s.visitedClients ?? 0, FMT.units),
      fx(`B${R}-C${R}`, s.missingClients ?? 0, FMT.units),
      fx(`IF(B${R}>0,C${R}/B${R},"")`, s.coveragePct == null ? '' : s.coveragePct / 100, FMT.pct1),
      num(s.otherClientsVisited ?? 0, FMT.units),
    ])
  }
  const cLast = c.length
  const ct = coverage?.totals ?? {}
  if (sellers.length > 0) {
    const R = c.length + 1
    c.push([
      k('total'),
      fx(`SUM(B${cFirst}:B${cLast})`, ct.assignedClients ?? 0, FMT.units),
      fx(`SUM(C${cFirst}:C${cLast})`, ct.visitedClients ?? 0, FMT.units),
      fx(`B${R}-C${R}`, ct.missingClients ?? 0, FMT.units),
      fx(`IF(B${R}>0,C${R}/B${R},"")`, ct.coveragePct == null ? '' : ct.coveragePct / 100, FMT.pct1),
      '',
    ])
  } else c.push([k('noSellers')])
  c.push([], [k('notVisitedTitle')], [k('seller'), k('code'), k('client'), k('lastVisit'), k('hasLocation')])
  const nv = notVisitedRows(coverage)
  for (const n of nv) c.push([n.userName, n.code ?? '', n.name ?? '', n.lastVisitAtUtc ? `${fmt.date(n.lastVisitAtUtc)} ${fmt.time(n.lastVisitAtUtc)}` : k('never'), yesNo(n.hasLocation, t)])
  if (nv.length === 0) c.push([k('allVisited')])

  return [
    { name: k('sheetDays'), rows: j, widths: [12, 26, 18, 16, 16, 11, 11, 9, 9, 13, 9, 9, 11, 11, 11, 11, 9, 14, 11, 11, 12], headerRow: 4, filterLastRow: last },
    { name: k('sheetVisits'), rows: v, widths: [12, 24, 16, 5, 12, 30, 18, 16, 11, 11, 10, 10, 14, 12, 12, 12, 10, 10, 9, 13, 18, 30, 11, 11], headerRow: 4, filterLastRow: vLast },
    { name: k('sheetCoverage'), rows: c, widths: [26, 12, 30, 22, 14, 14], headerRow: 4, filterLastRow: cLast },
  ]
}

export function buildFieldWorkbook(XLSX: XlsxModule, input: FieldWorkbookInput): WorkBook {
  return buildWorkbook(XLSX, fieldSheets(input))
}
