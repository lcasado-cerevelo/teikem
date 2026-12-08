// Lote 257 — reglas puras de «Análisis de ventas › Morosidad» (cuentas por cobrar del último reporte «Facturas abiertas» de QuickBooks confirmado): tipos del API
// generado, filtros y su consulta, antigüedad, claves de traducción de los códigos del servidor (origen, tipo, decisión, motivo), el formulario de la importación
// (simulación y confirmación) y la lectura del 409 large_change. Sin React: se prueban en receivablesRules.test.ts.
import type { ApiError } from '../../kernel/api/problem'
import type { components } from '../../kernel/api/schema'

type S = components['schemas']
export type ArReport = S['ArReportDto']
export type ArClientRow = S['ArReportClientRowDto']
export type ArGroup = S['ArReportGroupDto']
export type ArTotals = S['ArReportTotalsDto']
export type ArAging = S['ArAgingDto']
export type ArSnapshot = S['ArSnapshotDto']
export type ArGuard = S['ArGuardDto']
export type ClientReceivable = S['ClientReceivableDto']
export type ArClientInvoice = S['ArClientInvoiceDto']
export type ArClientCredit = S['ArClientCreditDto']
export type ArPending = S['ArPendingDto']
export type ArPendingInvoice = S['ArPendingInvoiceDto']
export type ArUnmatchedName = S['ArUnmatchedNameDto']
export type ArBatch = S['ArBatchDto']
export type ArImportReport = S['ArImportReportDto']
export type ArImportMatched = S['ArImportMatchedDto']
export type ArImportExternal = S['ArImportExternalDto']
export type ArImportCredit = S['ArImportCreditDto']
export type ArImportTeikemInvoice = S['ArImportTeikemInvoiceDto']
export type ArImportConflict = S['ArImportConflictDto']
export type ArImportDueDiff = S['ArImportDueDiffDto']
export type ArLinkResult = S['ArLinkResultDto']

export type TFn = (key: string, params?: Record<string, string | number>) => string

// ---------------------------------------------------------------- agrupación y filtros

/** Agrupaciones del informe (ArCodes.Groups del servidor). */
export const AR_GROUPS = ['CLIENT', 'ROUTE', 'CHAIN', 'REP'] as const
export type ArGroupBy = (typeof AR_GROUPS)[number]

export function isArGroup(v: string | null | undefined): v is ArGroupBy {
  return !!v && (AR_GROUPS as readonly string[]).includes(v)
}

/** Filtros de la pantalla: '' = todos; `routeId`/`repId` = '0' para «sin ruta» / «sin representante»; `minOverdue` es el texto escrito. */
export interface ArFilters {
  groupBy: ArGroupBy
  routeId: string
  repId: string
  chainPublicId: string
  clientPublicId: string
  onlyOverdue: boolean
  minOverdue: string
}

export const DEFAULT_AR_FILTERS: ArFilters = { groupBy: 'CLIENT', routeId: '', repId: '', chainPublicId: '', clientPublicId: '', onlyOverdue: false, minOverdue: '' }

/** ¿Algún filtro distinto del de por omisión (sin contar la agrupación)? */
export function arFiltersDirty(f: ArFilters): boolean {
  return f.routeId !== '' || f.repId !== '' || f.chainPublicId !== '' || f.clientPublicId !== '' || f.onlyOverdue || f.minOverdue.trim() !== ''
}

/**
 * Lee el vencido mínimo escrito con el separador decimal de la compañía (`decimal` = '.' o ','; los separadores de miles se quitan). '' = sin mínimo (null);
 * texto que no es un número = NaN.
 */
export function parseMinOverdue(text: string, decimal = '.'): number | null {
  const s = text.trim()
  if (!s) return null
  const thousands = decimal === ',' ? '.' : ','
  const clean = s.replace(/[$\s]/g, '').split(thousands).join('').replace(decimal, '.')
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return Number.NaN
  return Number(clean)
}

/** Problema del vencido mínimo: 'invalid' (no es un número) | 'negative' | null. */
export function minOverdueIssue(text: string, decimal = '.'): 'invalid' | 'negative' | null {
  const n = parseMinOverdue(text, decimal)
  if (n === null) return null
  if (Number.isNaN(n)) return 'invalid'
  return n < 0 ? 'negative' : null
}

export interface ArQuery {
  groupBy: ArGroupBy
  routeId?: number
  repId?: number
  chainPublicId?: string
  clientPublicId?: string
  onlyOverdue?: boolean
  minOverdue?: number
}

/** La consulta de GET /sales-analysis/receivables (sin los vacíos; un vencido mínimo inválido no viaja). */
export function arQuery(f: ArFilters, decimal = '.'): ArQuery {
  const q: ArQuery = { groupBy: f.groupBy }
  if (f.routeId !== '') q.routeId = Number(f.routeId)
  if (f.repId !== '') q.repId = Number(f.repId)
  if (f.chainPublicId) q.chainPublicId = f.chainPublicId
  if (f.clientPublicId) q.clientPublicId = f.clientPublicId
  if (f.onlyOverdue) q.onlyOverdue = true
  const min = parseMinOverdue(f.minOverdue, decimal)
  if (min !== null && Number.isFinite(min) && min >= 0) q.minOverdue = min
  return q
}

/**
 * Clic en una fila agrupada: el filtro que la abre (ruta / representante, «NONE» = sin; cadena por su PublicId, sin cadena no se puede filtrar). Por cliente no
 * hay filtro: se abre el detalle.
 */
export function groupFilter(groupBy: ArGroupBy, key: string | null | undefined): Partial<ArFilters> | null {
  if (!key) return null
  if (groupBy === 'ROUTE') return { routeId: key === 'NONE' ? '0' : key }
  if (groupBy === 'REP') return { repId: key === 'NONE' ? '0' : key }
  if (groupBy === 'CHAIN') return key === 'NONE' ? null : { chainPublicId: key }
  return null
}

// ---------------------------------------------------------------- foto vigente

export type SnapshotState = 'none' | 'stale' | 'fresh'

/** Estado de la foto: sin reporte confirmado, desactualizada (no bloquea: solo avisa) o al día. */
export function snapshotState(s: ArSnapshot | null | undefined): SnapshotState {
  if (!s?.hasData) return 'none'
  return s.stale ? 'stale' : 'fresh'
}

// ---------------------------------------------------------------- antigüedad

export const AGING_KEYS = ['current', 'days1To30', 'days31To60', 'days61To90', 'over90'] as const
export type AgingKey = (typeof AGING_KEYS)[number]

export interface AgingPart {
  key: AgingKey
  amount: number
  /** Fracción del total abierto (0–1); 0 sin saldo. */
  share: number
}

/** Las cinco franjas de antigüedad con su fracción del total (para la barra apilada y la tabla). */
export function agingParts(a: ArAging | null | undefined): AgingPart[] {
  const amounts = AGING_KEYS.map((k) => Math.max(0, a?.[k] ?? 0))
  const total = amounts.reduce((s, n) => s + n, 0)
  return AGING_KEYS.map((key, i) => ({ key, amount: amounts[i], share: total > 0 ? amounts[i] / total : 0 }))
}

export function agingTotal(a: ArAging | null | undefined): number {
  return AGING_KEYS.reduce((s, k) => s + Math.max(0, a?.[k] ?? 0), 0)
}

// ---------------------------------------------------------------- códigos del servidor → claves de traducción

export type DecisionKey = 'none' | 'warn' | 'block'
export function decisionKey(d: string | null | undefined): DecisionKey {
  const v = (d ?? '').toUpperCase()
  return v === 'BLOCK' ? 'block' : v === 'WARN' ? 'warn' : 'none'
}
export const DECISION_TONE: Record<DecisionKey, 'neutral' | 'warn' | 'fail'> = { none: 'neutral', warn: 'warn', block: 'fail' }

/** Modo del bloqueo (compañía OFF | WARN | BLOCK; cliente INHERIT | WARN | BLOCK | NEVER) → clave; desconocido = null. */
export type GuardModeKey = 'off' | 'warn' | 'block' | 'inherit' | 'never'
export function guardModeKey(m: string | null | undefined): GuardModeKey | null {
  const v = (m ?? '').toUpperCase()
  return v === 'OFF' ? 'off' : v === 'WARN' ? 'warn' : v === 'BLOCK' ? 'block' : v === 'INHERIT' ? 'inherit' : v === 'NEVER' ? 'never' : null
}

export type OriginKey = 'matched' | 'external' | 'unmatched'
export function originKey(o: string | null | undefined): OriginKey | null {
  const v = (o ?? '').toUpperCase()
  return v === 'MATCHED' ? 'matched' : v === 'EXTERNAL' ? 'external' : v === 'UNMATCHED' ? 'unmatched' : null
}
export const ORIGIN_TONE: Record<OriginKey, 'route' | 'cap' | 'warn'> = { matched: 'route', external: 'cap', unmatched: 'warn' }

export type ItemTypeKey = 'invoice' | 'payment' | 'creditMemo' | 'other'
export function itemTypeKey(t: string | null | undefined): ItemTypeKey | null {
  const v = (t ?? '').toUpperCase()
  return v === 'INVOICE' ? 'invoice' : v === 'PAYMENT' ? 'payment' : v === 'CREDIT_MEMO' ? 'creditMemo' : v === 'OTHER' ? 'other' : null
}

/** Motivo de una factura de Teikem fuera del reporte. */
export type PendingReasonKey = 'toConfirm' | 'notExported' | 'afterCutoff'
export function pendingReasonKey(r: string | null | undefined): PendingReasonKey | null {
  const v = (r ?? '').toUpperCase()
  return v === 'TO_CONFIRM' ? 'toConfirm' : v === 'NOT_EXPORTED' ? 'notExported' : v === 'AFTER_CUTOFF' ? 'afterCutoff' : null
}

/** Estado de cobro de una factura de Teikem (OPEN | PAID_QB | TO_CONFIRM; null = sin conciliar). */
export type CollectionKey = 'open' | 'paidQb' | 'toConfirm' | 'none'
export function collectionKey(s: string | null | undefined): CollectionKey {
  const v = (s ?? '').toUpperCase()
  return v === 'OPEN' ? 'open' : v === 'PAID_QB' ? 'paidQb' : v === 'TO_CONFIRM' ? 'toConfirm' : 'none'
}

export type ConflictKey = 'paidInTeikem' | 'confirmedPaid' | 'voidInTeikem'
export function conflictKey(k: string | null | undefined): ConflictKey | null {
  const v = (k ?? '').toUpperCase()
  return v === 'PAID_IN_TEIKEM' ? 'paidInTeikem' : v === 'CONFIRMED_PAID' ? 'confirmedPaid' : v === 'VOID_IN_TEIKEM' ? 'voidInTeikem' : null
}

/** Etiqueta de una fila agrupada: la del servidor o, sin ella («NONE»), la de «sin ruta / sin cadena / sin representante». */
export function groupLabel(groupBy: ArGroupBy, g: Pick<ArGroup, 'key' | 'label'>, t: TFn): string {
  if (g.label) return g.label
  return t(`salesAnalysis.ar.noGroup.${groupBy}`)
}

// ---------------------------------------------------------------- importar

export interface ArImportInput {
  file: File | Blob
  fileName?: string
  /** 'YYYY-MM-DD' o '' (la más reciente del archivo). */
  cutoffDate: string
  dryRun: boolean
  confirmLargeChange?: boolean
  /** Números de las facturas por confirmar que la persona marcó como cobradas. */
  markToConfirmAsPaid?: readonly string[]
  markAll?: boolean
}

/** El cuerpo multipart de POST /receivables/import (un campo `markToConfirmAsPaid` por número). */
export function importFormData(v: ArImportInput): FormData {
  const form = new FormData()
  if (v.fileName) form.append('file', v.file, v.fileName)
  else form.append('file', v.file)
  if (v.cutoffDate) form.append('cutoffDate', v.cutoffDate)
  form.append('dryRun', String(v.dryRun))
  if (v.confirmLargeChange) form.append('confirmLargeChange', 'true')
  if (v.markAll) form.append('markAllToConfirmAsPaid', 'true')
  else for (const n of v.markToConfirmAsPaid ?? []) form.append('markToConfirmAsPaid', n)
  return form
}

/** 409 large_change: cuántas facturas dejarían de estar abiertas y de cuántas abiertas y conciliadas; null si el error es otro. */
export function largeChangeOf(err: Pick<ApiError, 'status' | 'code' | 'errors'> | null | undefined): { leavingOpen: number; previouslyOpen: number } | null {
  if (!err || err.code !== 'large_change') return null
  const pick = (k: string) => {
    const e = err.errors ?? {}
    const raw = e[k] ?? e[k.charAt(0).toUpperCase() + k.slice(1)]
    const n = Number(raw?.[0])
    return Number.isFinite(n) ? n : 0
  }
  return { leavingOpen: pick('leavingOpen'), previouslyOpen: pick('previouslyOpen') }
}

/** Números de factura (sin repetir, en orden) de la lista «por confirmar» de una simulación. */
export function toConfirmNumbers(report: ArImportReport | null | undefined): string[] {
  const out: string[] = []
  for (const r of report?.toConfirm ?? []) if (r.invoiceNumber && !out.includes(r.invoiceNumber)) out.push(r.invoiceNumber)
  return out
}

/** La confirmación se ofrece solo después de una simulación del MISMO archivo y la misma fecha de corte. */
export function canConfirm(report: ArImportReport | null | undefined, simulatedKey: string | null, currentKey: string): boolean {
  return !!report?.dryRun && simulatedKey === currentKey
}

/** Huella de lo que se simuló (archivo + tamaño + fecha + fecha de corte): si cambia algo, hay que volver a simular. */
export function simulationKey(file: { name: string; size: number; lastModified?: number } | null, cutoffDate: string): string {
  return file ? `${file.name}|${file.size}|${file.lastModified ?? 0}|${cutoffDate}` : ''
}

// ---------------------------------------------------------------- ordenar

/** Días vencida para ordenar: sin vencido al final (null). */
export const oldestSortValue = (r: { oldestOverdueDays?: number | null }) => r.oldestOverdueDays ?? null

/** Lote actual primero, luego por fecha de importación (más reciente primero). */
export function sortBatches(rows: readonly ArBatch[]): ArBatch[] {
  return [...rows].sort((a, b) => (a.isCurrent === b.isCurrent ? (b.importedAtUtc ?? '').localeCompare(a.importedAtUtc ?? '') : a.isCurrent ? -1 : 1))
}
