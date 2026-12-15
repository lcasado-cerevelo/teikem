// Lote 258 — reglas puras de la autorización de ventas a clientes con facturas vencidas (sin React; se prueban en salesAuthRules.test.ts): estados de la solicitud y
// su tono, la cuenta atrás «Vence en…», el estado de la autorización de una orden (pendiente, rechazada con su motivo, caducada…), qué puede hacer quien mira una fila
// de la cola («Puede autorizarla» / «Requiere un tope mayor»), el 422 overdue_authorization_limit_exceeded, la validación de la promesa de pago (fecha Y monto
// obligatorios, espejo de SalesAuthRules del servidor), del tope de una persona y de las horas de caducidad, y las facturas más viejas del cliente.
import { parseApiDate } from '../../../kernel/api/dates'
import type { ApiError } from '../../../kernel/api/problem'
import type { components } from '../../../kernel/api/schema'
import type { ChipTone } from '../../../kernel/ui/Chip'

type S = components['schemas']
export type SalesAuthItem = S['SalesAuthRequestListItemDto']
export type SalesAuthQueue = S['SalesAuthQueueDto']
export type SalesAuthDetail = S['SalesAuthRequestDto']
export type SalesAuthApproveResult = S['SalesAuthApproveResultDto']
export type SalesAuthApproveRequest = S['SalesAuthApproveRequest']
export type OrderAuthState = S['SalesOrderAuthStateDto']
export type ClientPromise = S['ClientOverdueAuthorizationDto']
export type ClientPromises = S['ClientOverdueAuthorizationsDto']
export type UserAuthLimit = S['UserOverdueAuthLimitDto']
type ArInvoice = S['ArClientInvoiceDto']

// ---------------------------------------------------------------- límites (los mismos del servidor)

/** Largo máximo de las notas (la del vendedor, la de quien decide y la de la promesa). */
export const MAX_NOTE = 500
/** Monto máximo de un tope o de una promesa de pago. */
export const MAX_AMOUNT = 100_000_000
/** Lo más lejos que puede llegar una promesa de pago (días desde hoy). */
export const MAX_PROMISE_DAYS = 365
/** Horas para que caduque una solicitud (Tenant.AuthRequestExpiryHours). */
export const EXPIRY_HOURS = { min: 1, max: 720, default: 48 } as const

// ---------------------------------------------------------------- estados

export const AUTH_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'WITHDRAWN'] as const
export type AuthStatus = (typeof AUTH_STATUSES)[number]

export function authStatusKey(s: string | null | undefined): AuthStatus | null {
  const v = (s ?? '').toUpperCase()
  return (AUTH_STATUSES as readonly string[]).includes(v) ? (v as AuthStatus) : null
}

export const AUTH_STATUS_TONE: Record<AuthStatus, ChipTone> = { PENDING: 'warn', APPROVED: 'deliv', REJECTED: 'fail', EXPIRED: 'neutral', WITHDRAWN: 'neutral' }

export const PROMISE_STATUSES = ['ACTIVE', 'EXPIRED', 'REVOKED'] as const
export type PromiseStatus = (typeof PROMISE_STATUSES)[number]

export function promiseStatusKey(s: string | null | undefined): PromiseStatus | null {
  const v = (s ?? '').toUpperCase()
  return (PROMISE_STATUSES as readonly string[]).includes(v) ? (v as PromiseStatus) : null
}

export const PROMISE_STATUS_TONE: Record<PromiseStatus, ChipTone> = { ACTIVE: 'deliv', EXPIRED: 'neutral', REVOKED: 'fail' }

// ---------------------------------------------------------------- cuenta atrás

export interface TimeLeft {
  expired: boolean
  days: number
  hours: number
  minutes: number
}

/** Lo que le queda a la solicitud hasta `expiresAtUtc` (marca UTC del API); null sin fecha. A la hora exacta ya cuenta como caducada (como el servidor). */
export function timeLeft(expiresAtUtc: string | null | undefined, nowMs: number): TimeLeft | null {
  if (!expiresAtUtc) return null
  const end = parseApiDate(expiresAtUtc).getTime()
  if (!Number.isFinite(end)) return null
  const ms = end - nowMs
  if (ms <= 0) return { expired: true, days: 0, hours: 0, minutes: 0 }
  // se redondea hacia arriba al minuto: «1 min» hasta el final, nunca «0 min»
  const totalMin = Math.ceil(ms / 60_000)
  return { expired: false, days: Math.floor(totalMin / 1440), hours: Math.floor((totalMin % 1440) / 60), minutes: totalMin % 60 }
}

/** Clave y valores del texto corto de la cuenta atrás: «2 d 3 h», «5 h 20 min», «12 min» o «Caducó». */
export function timeLeftParts(left: TimeLeft): { key: 'days' | 'hours' | 'minutes' | 'expired'; values: Record<string, number> } {
  if (left.expired) return { key: 'expired', values: {} }
  if (left.days > 0) return { key: 'days', values: { d: left.days, h: left.hours } }
  if (left.hours > 0) return { key: 'hours', values: { h: left.hours, m: left.minutes } }
  return { key: 'minutes', values: { m: left.minutes } }
}

/** Para ordenar por «Vence en»: milisegundos que faltan (las ya decididas al final). */
export function expirySortValue(item: Pick<SalesAuthItem, 'status' | 'expiresAtUtc'>, nowMs: number): number {
  if (authStatusKey(item.status) !== 'PENDING' || !item.expiresAtUtc) return Number.MAX_SAFE_INTEGER
  return parseApiDate(item.expiresAtUtc).getTime() - nowMs
}

// ---------------------------------------------------------------- la autorización de una orden

export type OrderAuthKind = 'none' | 'pending' | 'rejected' | 'expired' | 'approved' | 'withdrawn'

/**
 * Qué se muestra en la orden: pendiente (espera autorización: bloqueada para editar), rechazada (con el motivo), caducada, autorizada o retirada; nada si nunca se
 * pidió. `awaitingAuthorization` manda sobre el estado de la última solicitud (la lista solo trae la marca).
 */
export function orderAuthKind(order: { awaitingAuthorization?: boolean; authorization?: OrderAuthState | null } | null | undefined): OrderAuthKind {
  if (!order) return 'none'
  if (order.awaitingAuthorization) return 'pending'
  switch (authStatusKey(order.authorization?.status)) {
    case 'PENDING':
      return 'pending'
    case 'REJECTED':
      return 'rejected'
    case 'EXPIRED':
      return 'expired'
    case 'APPROVED':
      return 'approved'
    case 'WITHDRAWN':
      return 'withdrawn'
    default:
      return 'none'
  }
}

// ---------------------------------------------------------------- 2026-12-15: el cambio de término de pago (clase PAYMENT_TERM)

/** Las dos clases de solicitud de la cola: por facturas vencidas (la orden sigue en borrador) y por el cambio de término de pago (la orden ya está solicitada). */
export const AUTH_KINDS = ['OVERDUE', 'PAYMENT_TERM'] as const
export type AuthKind = (typeof AUTH_KINDS)[number]

/** La clase de una solicitud (sin clase = la del vencido, la de siempre). */
export function authKindKey(k: string | null | undefined): AuthKind {
  return (k ?? '').toUpperCase() === 'PAYMENT_TERM' ? 'PAYMENT_TERM' : 'OVERDUE'
}

export const isPaymentTermItem = (item: { kind?: string | null } | null | undefined) => authKindKey(item?.kind) === 'PAYMENT_TERM'

/** El permiso que decide cada clase (aprobar, rechazar y ver todas). */
export const DECIDE_PERM: Record<AuthKind, string> = { OVERDUE: 'orders.overdue_override', PAYMENT_TERM: 'sales.payment.approve' }

/**
 * Qué se muestra del cambio de término de pago en la orden: pendiente (la orden está solicitada pero no se despacha ni se factura), rechazado (volvió a la forma de pago
 * del cliente, con el motivo), caducado, aprobado o retirado; nada si nunca se pidió. `awaitingPaymentTermAuthorization` manda (la lista solo trae la marca).
 */
export function orderPaymentTermKind(
  order: { awaitingPaymentTermAuthorization?: boolean; paymentTermAuthorization?: OrderAuthState | null } | null | undefined,
): OrderAuthKind {
  if (!order) return 'none'
  if (order.awaitingPaymentTermAuthorization) return 'pending'
  return orderAuthKind({ authorization: order.paymentTermAuthorization ?? null })
}

/** El término pedido de la orden que acaba de enviarse y quedó pendiente (para el aviso «Se pidió autorización…»); null si no quedó pendiente. */
export function paymentTermSubmitNotice(order: { awaitingPaymentTermAuthorization?: boolean; paymentTermAuthorization?: OrderAuthState | null } | null | undefined): string | null {
  if (!order?.awaitingPaymentTermAuthorization) return null
  const a = order.paymentTermAuthorization
  return a?.requestedPaymentLabel || a?.paymentTerm || a?.paymentMethod || ''
}

// ---------------------------------------------------------------- la cola

export type RowAbility = 'can' | 'higherLimit' | 'mine' | 'decided' | 'none'

/**
 * Lo que puede hacer quien mira la fila: autorizarla, «Requiere un tope mayor» (tiene el permiso pero el total pasa de su tope), es suya (la pidió y no autoriza) o ya
 * se decidió.
 */
export function rowAbility(item: Pick<SalesAuthItem, 'status' | 'canAuthorize' | 'requiresHigherLimit' | 'isMine'>): RowAbility {
  if (authStatusKey(item.status) !== 'PENDING') return 'decided'
  if (item.canAuthorize) return 'can'
  if (item.requiresHigherLimit) return 'higherLimit'
  return item.isMine ? 'mine' : 'none'
}

export const ROW_ABILITY_TONE: Record<RowAbility, ChipTone> = { can: 'deliv', higherLimit: 'fail', mine: 'cap', decided: 'neutral', none: 'neutral' }

/** Filtro de estado de la cola: solo pendientes (por omisión) o todas. */
export type QueueStatusFilter = 'PENDING' | 'ALL'

/** 2026-12-15: filtro de clase (las dos por omisión). */
export type QueueKindFilter = 'ALL' | AuthKind

export interface QueueFilters {
  status: QueueStatusFilter
  mine: boolean
  q: string
  kind?: QueueKindFilter
}

export const DEFAULT_QUEUE_FILTERS: QueueFilters = { status: 'PENDING', mine: false, q: '', kind: 'ALL' }

/**
 * La consulta del API de la cola (sin paginar). Sin ningún permiso de decidir (vencido o término de pago), siempre `mine = true` (el servidor de todos modos solo da
 * las propias; con uno de los dos, de la otra clase solo da las propias).
 */
export function queueQuery(f: QueueFilters, canAuthorize: boolean): { status?: string; mine?: boolean; q?: string; kind?: string } {
  return {
    status: f.status === 'PENDING' ? 'PENDING' : undefined,
    mine: f.mine || !canAuthorize ? true : undefined,
    q: f.q.trim() || undefined,
    kind: f.kind && f.kind !== 'ALL' ? f.kind : undefined,
  }
}

// ---------------------------------------------------------------- 422 del tope

export interface LimitExceeded {
  kind: 'ORDER' | 'PROMISE'
  amount: number | null
  limit: number | null
  message: string
}

function firstOf(errors: Record<string, string[]> | undefined, key: string): string | null {
  const e = errors ?? {}
  const raw = e[key] ?? e[key.charAt(0).toUpperCase() + key.slice(1)]
  return raw && raw.length > 0 ? raw[0] : null
}

/** El 422 `overdue_authorization_limit_exceeded` como datos (el mensaje exacto del servidor en `message`); null si el error es otro. */
export function limitExceededOf(err: Pick<ApiError, 'code' | 'title' | 'errors'> | null | undefined): LimitExceeded | null {
  if (!err || err.code !== 'overdue_authorization_limit_exceeded') return null
  const num = (k: string) => {
    const v = firstOf(err.errors, k)
    const n = v === null ? Number.NaN : Number(v)
    return Number.isFinite(n) ? n : null
  }
  return { kind: (firstOf(err.errors, 'kind') ?? '').toUpperCase() === 'PROMISE' ? 'PROMISE' : 'ORDER', amount: num('amount'), limit: num('limit'), message: err.title }
}

/** ¿El monto pasa del tope? Sin tope (null/undefined) = nunca. Es POR autorización (una orden o una promesa), no un acumulado. */
export function exceedsLimit(amount: number | null | undefined, limit: number | null | undefined): boolean {
  return amount != null && limit != null && amount > limit
}

// ---------------------------------------------------------------- montos y fechas

/**
 * Lee un monto escrito: acepta el separador decimal de la compañía (o el punto) y los separadores de miles del otro tipo; hasta dos decimales. null si no es un número
 * válido. '' = null.
 */
export function parseAmount(text: string, decimal: '.' | ',' = '.'): number | null {
  let s = text.trim().replace(/\s+/g, '').replace(/^\$/, '')
  if (s === '') return null
  if (decimal === ',') s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export type AmountIssue = 'amountRequired' | 'amountInvalid'

/** Monto obligatorio, mayor que 0, hasta 100,000,000 y con dos decimales como mucho. */
export function amountIssue(text: string, decimal: '.' | ',' = '.'): AmountIssue | null {
  if (text.trim() === '') return 'amountRequired'
  const n = parseAmount(text, decimal)
  return n === null || n <= 0 || n > MAX_AMOUNT ? 'amountInvalid' : null
}

export type DateIssue = 'dateRequired' | 'datePast' | 'dateTooFar'

function dayNumber(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const ms = Date.parse(`${iso}T00:00:00Z`)
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : null
}

/** Fecha «hasta» de la promesa: obligatoria, hoy o después y hasta 365 días después de hoy (`today` = hoy de la compañía, 'YYYY-MM-DD'). */
export function promiseDateIssue(validUntil: string, today: string): DateIssue | null {
  const d = dayNumber(validUntil.trim())
  if (d === null) return 'dateRequired'
  const t = dayNumber(today)
  if (t === null) return null
  if (d < t) return 'datePast'
  return d - t > MAX_PROMISE_DAYS ? 'dateTooFar' : null
}

/** Último día que se puede escoger para una promesa ('YYYY-MM-DD'). */
export function maxPromiseDate(today: string): string {
  const t = dayNumber(today)
  if (t === null) return ''
  return new Date((t + MAX_PROMISE_DAYS) * 86_400_000).toISOString().slice(0, 10)
}

export interface PromiseDraft {
  validUntil: string
  maxAmount: string
  note: string
}

export const EMPTY_PROMISE: PromiseDraft = { validUntil: '', maxAmount: '', note: '' }

export interface PromiseIssues {
  validUntil?: DateIssue
  maxAmount?: AmountIssue
  note?: 'noteTooLong'
}

/** Problemas de la promesa por campo (vacío = se puede mandar). La fecha Y el monto son obligatorios. */
export function promiseIssues(d: PromiseDraft, today: string, decimal: '.' | ',' = '.'): PromiseIssues {
  const out: PromiseIssues = {}
  const di = promiseDateIssue(d.validUntil, today)
  if (di) out.validUntil = di
  const ai = amountIssue(d.maxAmount, decimal)
  if (ai) out.maxAmount = ai
  if (d.note.trim().length > MAX_NOTE) out.note = 'noteTooLong'
  return out
}

export const hasIssues = (o: object) => Object.keys(o).length > 0

/** Cuerpo del POST de la promesa (el borrador ya validado). */
export function promiseRequest(d: PromiseDraft, decimal: '.' | ',' = '.'): { validUntil: string; maxAmount: number; note?: string } {
  return { validUntil: d.validUntil.trim(), maxAmount: parseAmount(d.maxAmount, decimal) ?? 0, note: d.note.trim() || undefined }
}

/** El tope de una persona (obligatorio al guardarlo; quitarlo es otra acción). */
export function limitIssue(text: string, decimal: '.' | ',' = '.'): AmountIssue | null {
  return amountIssue(text, decimal)
}

/** Horas de caducidad: entero de 1 a 720. */
export function expiryHoursValid(text: string): boolean {
  const s = text.trim()
  return /^\d+$/.test(s) && Number(s) >= EXPIRY_HOURS.min && Number(s) <= EXPIRY_HOURS.max
}

/** Nota obligatoria (rechazar): con texto y hasta 500 caracteres. */
export function requiredNoteIssue(note: string): 'noteRequired' | 'noteTooLong' | null {
  const n = note.trim()
  if (n === '') return 'noteRequired'
  return n.length > MAX_NOTE ? 'noteTooLong' : null
}

// ---------------------------------------------------------------- facturas más viejas

/** Las facturas vencidas del cliente, la más vieja primero (y a igual antigüedad, la de más saldo), hasta `n`. */
export function oldestInvoices(invoices: readonly ArInvoice[] | null | undefined, n = 5): ArInvoice[] {
  return [...(invoices ?? [])]
    .filter((i) => (i.daysOverdue ?? 0) > 0 && (i.openBalance ?? 0) > 0)
    .sort((a, b) => (b.daysOverdue ?? 0) - (a.daysOverdue ?? 0) || (b.openBalance ?? 0) - (a.openBalance ?? 0))
    .slice(0, n)
}
