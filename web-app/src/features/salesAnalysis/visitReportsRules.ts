// 2026-12-15 (requerimiento 1 del plan de ventas y rutas) — «Análisis de ventas › Informes de visitas»: reglas puras (sin React; se prueban en
// visitReportsRules.test.ts). El período por omisión (los últimos 7 días, como el servidor), el tono del estado, el buscador libre de la lista, los textos de una
// visita (horario, con quién habló, la orden o la razón) y el libro de Excel con las tres secciones de la plantilla.
import type { components } from '../../kernel/api/schema'
import type { DateRange } from '../../kernel/ui/dateRange'
import { FMT, num, type SheetSpec, type XRow } from './salesAnalysisExcel'

type S = components['schemas']
export type VisitReportList = S['SalesVisitReportListDto']
export type VisitReportRow = S['SalesVisitReportListRowDto']
export type VisitReportDay = S['SalesDailyVisitReportDto']
export type VisitReportVisit = S['SalesDailyVisitReportVisitDto']
export type VisitReportOrder = S['SalesDailyVisitReportOrderDto']
export type VisitReportSummary = S['SalesVisitDaySummary']

export type TFn = (key: string, params?: Record<string, string | number>) => string

export const VISIT_REPORT_STATUSES = ['DRAFT', 'SUBMITTED'] as const
export type VisitReportStatus = (typeof VISIT_REPORT_STATUSES)[number]

/** Lo que le puede faltar a una visita (SalesVisitReportRules.MissingCodes). */
export const MISSING_CODES = ['FORM', 'ACTIONS', 'CONTACT_ROLE', 'NO_ORDER_REASON'] as const

/** El período por omisión: los últimos 7 días hasta hoy (el servidor acepta hasta 93). */
export function defaultVisitPeriod(today: string): DateRange {
  const d = new Date(`${today}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 6)
  return { from: d.toISOString().slice(0, 10), to: today }
}

/** «Desde» después de «Hasta» o más de 93 días: la clave del aviso; null si está bien. */
export function visitPeriodIssue(p: DateRange): 'order' | 'tooLong' | null {
  if (!p.from || !p.to) return null
  if (p.from > p.to) return 'order'
  const days = (Date.parse(`${p.to}T00:00:00Z`) - Date.parse(`${p.from}T00:00:00Z`)) / 86_400_000 + 1
  return days > 93 ? 'tooLong' : null
}

/** El tono del chip del estado: sometido = verde, borrador = ámbar. */
export function statusTone(status: string | null | undefined): 'deliv' | 'warn' {
  return status === 'SUBMITTED' ? 'deliv' : 'warn'
}

/** Clave i18n del estado ('draft' | 'submitted'). */
export function statusKey(status: string | null | undefined): 'draft' | 'submitted' {
  return status === 'SUBMITTED' ? 'submitted' : 'draft'
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Buscador libre de la lista: vendedor, ruta o fecha (sin acentos ni mayúsculas). */
export function matchesReport(q: string, r: Pick<VisitReportRow, 'userName' | 'routeName' | 'date' | 'statusLabel'>): boolean {
  const needle = norm(q.trim())
  if (!needle) return true
  return norm(`${r.userName ?? ''} ${r.routeName ?? ''} ${r.date ?? ''} ${r.statusLabel ?? ''}`).includes(needle)
}

/** Buscador del detalle: cliente, pueblo o nota de una visita. */
export function matchesVisit(q: string, v: VisitReportVisit): boolean {
  const needle = norm(q.trim())
  if (!needle) return true
  return norm(`${v.day?.visit?.clientName ?? ''} ${v.day?.visit?.clientCode ?? ''} ${v.town ?? ''} ${v.form?.note ?? ''} ${v.form?.contactName ?? ''}`).includes(needle)
}

/** «Edamirie · Recetario» (lo que haya). */
export function contactText(v: VisitReportVisit): string {
  return [v.form?.contactName, v.contactRoleLabel].filter((x) => !!x && x.trim()).join(' · ')
}

/** «OV-00012, OV-00013» o la razón de no orden (o vacío). */
export function orderOrReason(v: VisitReportVisit, money: (n: number) => string): string {
  const visit = v.day?.visit
  if ((visit?.orderCount ?? 0) > 0) return `${(visit?.orderNumbers ?? []).join(', ')} · ${money(visit?.orderTotal ?? 0)}`
  return v.noOrderReasonLabel ?? ''
}

/** Competencia como en el informe del cliente: «Recetario: QC · Piso: Leader, U». */
export function competitionText(v: VisitReportVisit, t: TFn): string {
  const parts: string[] = []
  if ((v.competitorsCounter ?? []).length > 0) parts.push(`${t('visitReports.counter')}: ${(v.competitorsCounter ?? []).join(', ')}`)
  if ((v.competitorsFloor ?? []).length > 0) parts.push(`${t('visitReports.floor')}: ${(v.competitorsFloor ?? []).join(', ')}`)
  return parts.join(' · ')
}

/** Lo que le falta a una visita en palabras («Sin formulario», «Con quién habló»…). */
export function missingText(v: VisitReportVisit, t: TFn): string {
  return (v.form?.missing ?? []).map((m) => t(`visitReports.missing.${m}`)).join(', ')
}

export interface VisitFmt {
  date: (v: string | null | undefined) => string
  time: (v: string | null | undefined) => string
  money: (n: number) => string
}

/** Horario de una visita: «9:05 AM – 9:40 AM». */
export function timeRange(v: VisitReportVisit, f: Pick<VisitFmt, 'time'>): string {
  const visit = v.day?.visit
  const a = visit?.arrivedAtUtc ? f.time(visit.arrivedAtUtc) : ''
  const l = visit?.leftAtUtc ? f.time(visit.leftAtUtc) : ''
  return l ? `${a} – ${l}` : a
}

/** Las tres hojas del libro (Resumen, Órdenes del día, Visitas y seguimiento) más el texto narrativo, como la plantilla del cliente. */
export function visitReportSheets(r: VisitReportDay, t: TFn, f: VisitFmt): SheetSpec[] {
  const k = (key: string, p?: Record<string, string | number>) => t(`visitReports.xlsx.${key}`, p)
  const s = r.summary
  const title = k('title', { seller: r.userName ?? '', date: f.date(r.date) })
  const summary: XRow[] = [[title], [k('status'), r.statusLabel ?? ''], [k('route'), r.routeNote || r.routeName || ''], []]
  summary.push([k('summary')])
  const kv: [string, XRow[number]][] = [
    [k('visits'), num(s?.visitCount ?? 0, FMT.units)],
    [k('withOrder'), num(s?.visitsWithOrder ?? 0, FMT.units)],
    [k('withoutOrder'), num(s?.visitsWithoutOrder ?? 0, FMT.units)],
    [k('orders'), num(s?.orderCount ?? 0, FMT.units)],
    [k('sales'), num(s?.orderTotal ?? 0, FMT.moneyPlain)],
    [k('collections'), num(s?.collections ?? 0, FMT.units)],
    [k('collectionAmount'), num(s?.collectionAmount ?? 0, FMT.moneyPlain)],
    [k('phoneCloses'), num(s?.phoneCloses ?? 0, FMT.units)],
    [k('proposals'), num(s?.proposalsSent ?? 0, FMT.units)],
    [k('followUps'), num(s?.followUps ?? 0, FMT.units)],
    [k('towns'), (s?.towns ?? []).join(', ')],
    [k('visitMinutes'), num(s?.visitMinutes ?? 0, FMT.units)],
    [k('avgMinutes'), num(s?.avgVisitMinutes ?? null, FMT.units)],
  ]
  for (const [label, value] of kv) summary.push([label, value])
  if ((s?.salesByPayment ?? []).length > 0) {
    summary.push([], [k('byPayment'), k('orders'), k('sales')])
    for (const p of s?.salesByPayment ?? []) summary.push([p.label ?? '', num(p.orderCount ?? 0, FMT.units), num(p.total ?? 0, FMT.moneyPlain)])
  }
  if ((s?.barriers ?? []).length > 0) {
    summary.push([], [k('barriers'), k('count')])
    for (const b of s?.barriers ?? []) summary.push([b.label ?? '', num(b.count ?? 0, FMT.units)])
  }
  if ((r.narrative ?? []).length > 0) {
    summary.push([], [k('narrative')])
    for (const p of r.narrative ?? []) summary.push([p])
  }

  const orders: XRow[] = [[title], [], [k('client'), k('town'), k('products'), k('quantity'), k('payment'), k('total'), k('number'), k('withoutVisit')]]
  for (const o of r.orders ?? [])
    orders.push([o.clientName ?? '', o.town ?? '', o.productsText ?? '', o.quantityText ?? '', o.paymentLabel ?? '', num(o.total ?? 0, FMT.moneyPlain), o.number ?? '',
      o.visitPublicId ? '' : o.mediumLabel || k('yes')])

  const visits: XRow[] = [[title], [], [k('seq'), k('client'), k('town'), k('time'), k('minutes'), k('inventory'), k('order'), k('contact'), k('actions'),
    k('competition'), k('followUp'), k('collectionAmount'), k('note'), k('pending')]]
  for (const v of r.visits ?? []) {
    const visit = v.day?.visit
    visits.push([num(visit?.seq ?? 0), visit?.clientName ?? '', v.town ?? '', timeRange(v, f), num(visit?.durationMinutes ?? null, FMT.units), v.inventoryText ?? '',
      orderOrReason(v, f.money), contactText(v), (v.actionLabels ?? []).join(', '), competitionText(v, t), v.form?.followUpDate ? f.date(v.form.followUpDate) : '',
      num(v.form?.collectionAmount ?? null, FMT.moneyPlain), v.form?.note ?? '', v.form?.pending ? missingText(v, t) : ''])
  }
  return [
    { name: k('sheetSummary'), rows: summary, widths: [34, 18, 18] },
    { name: k('sheetOrders'), rows: orders, widths: [30, 16, 40, 14, 18, 12, 12, 16], headerRow: 3, filterLastRow: orders.length },
    { name: k('sheetVisits'), rows: visits, widths: [5, 30, 16, 20, 9, 16, 22, 24, 30, 30, 14, 12, 40, 24], headerRow: 3, filterLastRow: visits.length },
  ]
}

/** «informe-visitas-2026-12-15-ana-perez.xlsx» (sin acentos). */
export function visitReportFileName(date: string, seller: string, ext: 'xlsx' | 'pdf'): string {
  const slug = seller.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `informe-visitas-${date}${slug ? `-${slug}` : ''}.${ext}`
}
