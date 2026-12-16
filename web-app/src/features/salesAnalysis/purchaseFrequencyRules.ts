// 2026-12-15 (requerimiento 14 del plan de ventas y rutas) — frecuencia de compra del cliente: reglas puras (sin React; se prueban en
// purchaseFrequencyRules.test.ts). Ventana de 3, 6 o 12 meses (6 por omisión, como el servidor), textos de los indicadores y si al cliente «ya le toca»
// comprar (lleva más días sin comprar que su promedio entre compras).
import type { components } from '../../kernel/api/schema'

type S = components['schemas']
export type PurchaseFrequency = S['ClientPurchaseFrequencyDto']
export type PurchaseFrequencyBatch = S['PurchaseFrequencyBatchDto']

type TFn = (key: string, params?: Record<string, string | number>) => string

/** Las ventanas que admite el servidor (PurchaseFrequencyRules.AllowedMonths). */
export const FREQUENCY_MONTHS = [3, 6, 12] as const
export type FrequencyMonths = (typeof FREQUENCY_MONTHS)[number]
export const DEFAULT_FREQUENCY_MONTHS: FrequencyMonths = 6

/** La ventana de un texto o número (de la URL o de un selector); cualquier otro valor = 6. */
export function parseMonths(v: string | number | null | undefined): FrequencyMonths {
  const n = typeof v === 'number' ? v : Number(v)
  return (FREQUENCY_MONTHS as readonly number[]).includes(n) ? (n as FrequencyMonths) : DEFAULT_FREQUENCY_MONTHS
}

/** «Cada 12.5 días» (con los separadores de la compañía) o «Sin datos suficientes» (menos de dos días con compra en la ventana). */
export function avgDaysLabel(f: Pick<PurchaseFrequency, 'avgDaysBetween' | 'enoughData'>, t: TFn, number: (n: number, o?: Intl.NumberFormatOptions) => string): string {
  if (!f.enoughData || f.avgDaysBetween == null) return t('purchaseFrequency.notEnough')
  return t('purchaseFrequency.avgDaysValue', { n: number(f.avgDaysBetween, { maximumFractionDigits: 1 }) })
}

/** «Hoy», «Hace 1 día», «Hace 15 días» o «Nunca». */
export function daysSinceLabel(f: Pick<PurchaseFrequency, 'daysSinceLast'>, t: TFn): string {
  const d = f.daysSinceLast
  if (d == null) return t('purchaseFrequency.never')
  if (d === 0) return t('purchaseFrequency.today')
  return d === 1 ? t('purchaseFrequency.oneDayAgo') : t('purchaseFrequency.daysAgo', { n: d })
}

/** ¿Ya le toca comprar? Tiene promedio y lleva más días sin comprar que ese promedio (redondeado hacia arriba). */
export function isDue(f: Pick<PurchaseFrequency, 'avgDaysBetween' | 'enoughData' | 'daysSinceLast'>): boolean {
  return !!f.enoughData && f.avgDaysBetween != null && f.daysSinceLast != null && f.daysSinceLast > Math.ceil(f.avgDaysBetween)
}

/** Valor de orden del promedio: sin datos al final. */
export function avgSortValue(f: Pick<PurchaseFrequency, 'avgDaysBetween' | 'enoughData'>): number | null {
  return f.enoughData && f.avgDaysBetween != null ? f.avgDaysBetween : null
}

/** Búsqueda libre por código o nombre del cliente (sin acentos ni mayúsculas). */
export function matchesClient(q: string, f: Pick<PurchaseFrequency, 'clientCode' | 'clientName'>): boolean {
  const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const needle = norm(q.trim())
  if (!needle) return true
  return norm(`${f.clientCode ?? ''} ${f.clientName ?? ''}`).includes(needle)
}
