// 2026-12-15 (requerimiento 9, pedidos parciales) — reglas puras de la ficha: qué líneas tienen algo por confirmar, la cantidad que se confirma o descarta
// (todo o una parte, como SalesPendingConfirmRules.Take del servidor) y el texto de cómo se confirma según la ruta que dice el servidor.
import { decimalsOf, parseNumber } from './salesRules'

export interface PendingLineInput {
  id?: number
  qtyPendingConfirm?: number
  isRemoved?: boolean
  lineNo?: number
}

/** Las líneas con algo por confirmar, en su orden. */
export function pendingLines<T extends PendingLineInput>(order: { lines?: readonly T[] | null } | null | undefined): T[] {
  return (order?.lines ?? []).filter((l) => (l.qtyPendingConfirm ?? 0) > 0 && !l.isRemoved)
}

export type PendingQtyIssue = 'qtyRequired' | 'qtyDecimals' | 'qtyAbove'

/** La cantidad escrita para confirmar o descartar: mayor que cero, hasta 3 decimales y no más de lo que queda por confirmar. null = vale. */
export function pendingQtyIssue(text: string, pending: number): PendingQtyIssue | null {
  const q = parseNumber(text.trim())
  if (q === null || q <= 0) return 'qtyRequired'
  if (decimalsOf(q) > 3) return 'qtyDecimals'
  if (q > pending) return 'qtyAbove'
  return null
}

/** La clave del texto que explica qué pasa al confirmar (ruta del servidor: DRAFT_IN_PLACE | IN_PLACE | ADDITION). */
export function routeHelpKey(route: string | null | undefined): string {
  if (route === 'DRAFT_IN_PLACE') return 'salesPending.route.draft'
  if (route === 'ADDITION') return 'salesPending.route.addition'
  return 'salesPending.route.inPlace'
}
