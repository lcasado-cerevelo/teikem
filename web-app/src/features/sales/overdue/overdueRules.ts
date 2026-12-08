// Lote 257 — reglas puras del bloqueo por vencido en la orden de venta: leer el 422 `overdue_blocked` (errors { overdue, oldestDays }), el nivel del aviso al
// escoger el cliente y los datos del chip «Vencido $X (la más vieja lleva N días)». Sin React; se prueban en overdueRules.test.ts.
import type { ApiError } from '../../../kernel/api/problem'
import type { components } from '../../../kernel/api/schema'

type S = components['schemas']
export type SalesOverdue = S['SalesOverdueDto']
export type ClientReceivableDto = S['ClientReceivableDto']

/** El bloqueo que devolvió el servidor al solicitar (422 overdue_blocked): monto, días de la más vieja y el mensaje exacto. */
export interface OverdueBlock {
  overdue: number
  oldestDays: number | null
  message: string
}

function firstNumber(errors: Record<string, string[]> | undefined, key: string): number | null {
  const e = errors ?? {}
  const raw = e[key] ?? e[key.charAt(0).toUpperCase() + key.slice(1)] ?? e[`$.${key}`]
  const n = Number(raw?.[0])
  return raw && raw.length > 0 && Number.isFinite(n) ? n : null
}

/** El 422 `overdue_blocked` como datos; null si el error es otro. */
export function overdueBlockOf(err: Pick<ApiError, 'code' | 'title' | 'errors'> | null | undefined): OverdueBlock | null {
  if (!err || err.code !== 'overdue_blocked') return null
  return { overdue: firstNumber(err.errors, 'overdue') ?? 0, oldestDays: firstNumber(err.errors, 'oldestDays'), message: err.title }
}

/** El bloqueo que anuncia la vista de disponibilidad (decision BLOCK); null si no bloquea. */
export function overdueBlockFromCheck(o: SalesOverdue | null | undefined): OverdueBlock | null {
  if (!o || (o.decision ?? '').toUpperCase() !== 'BLOCK' || o.overridden) return null
  return { overdue: o.overdue ?? 0, oldestDays: o.oldestDays ?? null, message: o.message ?? '' }
}

/** ¿La vista de disponibilidad (o la respuesta) trae un aviso de vencido que deja seguir (WARN, o BLOCK ya autorizado)? */
export function overdueWarning(o: SalesOverdue | null | undefined): SalesOverdue | null {
  if (!o) return null
  const d = (o.decision ?? '').toUpperCase()
  return d === 'WARN' || (d === 'BLOCK' && o.overridden) ? o : null
}

export type OverdueNoticeLevel = 'none' | 'info' | 'warn' | 'block'

export interface OverdueNotice {
  level: OverdueNoticeLevel
  /** Monto del chip: el que cuenta para el bloqueo si hay decisión; si no, el vencido sin gracia. */
  amount: number
  oldestDays: number | null
  stale: boolean
  cutoffDate: string | null
  canOverride: boolean
  /** Mensaje exacto del servidor (decisión WARN o BLOCK). */
  message: string | null
}

/**
 * Lo que se muestra al escoger el cliente: sin foto o sin vencido = nada; con decisión BLOCK / WARN su nivel; sin decisión pero con vencido, un chip informativo.
 * Un dato desactualizado se marca (no bloquea: el servidor ya lo deja en WARN o NONE).
 */
export function overdueNotice(r: ClientReceivableDto | null | undefined): OverdueNotice {
  const none: OverdueNotice = { level: 'none', amount: 0, oldestDays: null, stale: false, cutoffDate: null, canOverride: false, message: null }
  if (!r || !r.snapshot?.hasData) return none
  const g = r.guard
  const decision = (g?.decision ?? '').toUpperCase()
  const stale = !!(g?.stale ?? r.snapshot?.stale)
  const base = { stale, cutoffDate: r.snapshot?.cutoffDate ?? null, canOverride: !!g?.canOverride, message: g?.message ?? null }
  if (decision === 'BLOCK' || decision === 'WARN')
    return { ...base, level: decision === 'BLOCK' ? 'block' : 'warn', amount: g?.overdueCounted ?? r.overdue ?? 0, oldestDays: g?.oldestOverdueDays ?? r.oldestOverdueDays ?? null }
  if ((r.overdue ?? 0) > 0) return { ...base, level: 'info', amount: r.overdue ?? 0, oldestDays: r.oldestOverdueDays ?? null, message: null }
  return { ...none, stale, cutoffDate: base.cutoffDate }
}
