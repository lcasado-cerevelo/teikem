// Lote 257 — reglas puras de «Ajustes → Operación → Ventas → Clientes con facturas vencidas»: el borrador del formulario a partir de los ajustes de la compañía,
// la validación (espejo de ReceivableRules del servidor: gracia 0–365 días enteros, monto mínimo 0–1,000,000 con dos decimales, edad del reporte 1–365) y el
// cuerpo del PUT /tenant/settings con solo esos cinco campos. Se prueban en overdueSettings.test.ts.
import type { TenantSettingsDto } from '../tenantSettingsApi'

export const OVERDUE_MODES = ['OFF', 'WARN', 'BLOCK'] as const
export type OverdueMode = (typeof OVERDUE_MODES)[number]

/** Valores por omisión del servidor (ReceivableRules.Default*). */
export const OVERDUE_DEFAULTS = { mode: 'OFF' as OverdueMode, graceDays: 5, graceDaysImmediate: 30, minAmount: 25, maxStaleDays: 7 }
export const MAX_GRACE_DAYS = 365
export const MIN_STALE_DAYS = 1
export const MAX_STALE_DAYS = 365
export const MAX_MIN_AMOUNT = 1_000_000

/** Borrador: los números como texto (lo que se escribe). */
export interface OverdueDraft {
  mode: OverdueMode
  graceDays: string
  graceDaysImmediate: string
  minAmount: string
  maxStaleDays: string
}

const asMode = (v: string | null | undefined): OverdueMode => ((OVERDUE_MODES as readonly string[]).includes((v ?? '').toUpperCase()) ? ((v ?? '').toUpperCase() as OverdueMode) : 'OFF')

export function overdueDraftOf(s: Partial<TenantSettingsDto> | null | undefined): OverdueDraft {
  return {
    mode: asMode(s?.overdueGuardMode),
    graceDays: String(s?.overdueGraceDays ?? OVERDUE_DEFAULTS.graceDays),
    graceDaysImmediate: String(s?.overdueGraceDaysImmediate ?? OVERDUE_DEFAULTS.graceDaysImmediate),
    minAmount: String(s?.overdueMinAmount ?? OVERDUE_DEFAULTS.minAmount),
    maxStaleDays: String(s?.overdueMaxStaleDays ?? OVERDUE_DEFAULTS.maxStaleDays),
  }
}

export function sameOverdueDraft(a: OverdueDraft, b: OverdueDraft): boolean {
  const n = (v: string) => (v.trim() === '' ? Number.NaN : Number(v.trim().replace(',', '.')))
  const eq = (x: string, y: string) => x.trim() === y.trim() || n(x) === n(y)
  return a.mode === b.mode && eq(a.graceDays, b.graceDays) && eq(a.graceDaysImmediate, b.graceDaysImmediate) && eq(a.minAmount, b.minAmount) && eq(a.maxStaleDays, b.maxStaleDays)
}

export type OverdueField = 'graceDays' | 'graceDaysImmediate' | 'minAmount' | 'maxStaleDays'
export type OverdueIssue = 'graceRange' | 'minAmountRange' | 'staleRange'

const intIn = (v: string, min: number, max: number) => /^\d+$/.test(v.trim()) && Number(v.trim()) >= min && Number(v.trim()) <= max

/** Problemas por campo (vacío = todo bien). El monto acepta coma o punto decimal y hasta dos decimales. */
export function overdueIssues(d: OverdueDraft): Partial<Record<OverdueField, OverdueIssue>> {
  const out: Partial<Record<OverdueField, OverdueIssue>> = {}
  if (!intIn(d.graceDays, 0, MAX_GRACE_DAYS)) out.graceDays = 'graceRange'
  if (!intIn(d.graceDaysImmediate, 0, MAX_GRACE_DAYS)) out.graceDaysImmediate = 'graceRange'
  const amount = d.minAmount.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) > MAX_MIN_AMOUNT) out.minAmount = 'minAmountRange'
  if (!intIn(d.maxStaleDays, MIN_STALE_DAYS, MAX_STALE_DAYS)) out.maxStaleDays = 'staleRange'
  return out
}

/** Cuerpo del PUT /tenant/settings (solo los cinco campos del bloqueo; el borrador ya validado). */
export function overdueRequest(d: OverdueDraft) {
  return {
    overdueGuardMode: d.mode,
    overdueGraceDays: Number(d.graceDays.trim()),
    overdueGraceDaysImmediate: Number(d.graceDaysImmediate.trim()),
    overdueMinAmount: Number(d.minAmount.trim().replace(',', '.')),
    overdueMaxStaleDays: Number(d.maxStaleDays.trim()),
  }
}
