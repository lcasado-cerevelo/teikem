// 2026-12-23 (pedido de Luis) — lógica pura del SHOPPER (la circular) de una oferta: topes de sus textos (espejo de `OfferFlyerCodes`), los departamentos de los renglones
// (la categoría raíz de cada producto) y lo que se pide al servidor según lo escogido. Los textos son libres: se imprimen tal cual, sin cálculos ni propuestas.
import type { OfferItemDto } from './offerApi'

export const FLYER_TITLE_MAX = 120
export const FLYER_FINE_PRINT_MAX = 1000
export const ITEM_PRICE_TEXT_MAX = 60
export const ITEM_FINE_PRINT_MAX = 300
export const ITEM_HIGHLIGHT_MAX = 40

/** Diseños del PDF: tarjetas en tres columnas (por omisión), tarjetas grandes en dos o lista compacta. */
export const FLYER_LAYOUTS = ['grid3', 'grid2', 'list'] as const
export type FlyerLayout = (typeof FLYER_LAYOUTS)[number]
export type FlyerFormat = 'pdf' | 'xlsx' | 'csv'

/** El «departamento» de los productos sin categoría. */
export const NO_DEPARTMENT = 0

export interface FlyerDepartment {
  id: number
  /** null = sin categoría («Otros»). */
  name: string | null
  count: number
}

/** Los departamentos de los renglones, por nombre; los productos sin categoría, al final (el mismo orden del shopper). */
export function flyerDepartments(items: readonly Pick<OfferItemDto, 'departmentId' | 'departmentName'>[]): FlyerDepartment[] {
  const byId = new Map<number, FlyerDepartment>()
  for (const i of items) {
    const id = i.departmentId ?? NO_DEPARTMENT
    const row = byId.get(id) ?? { id, name: id === NO_DEPARTMENT ? null : (i.departmentName ?? ''), count: 0 }
    row.count++
    byId.set(id, row)
  }
  return [...byId.values()].sort((a, b) => Number(a.id === NO_DEPARTMENT) - Number(b.id === NO_DEPARTMENT) || (a.name ?? '').localeCompare(b.name ?? ''))
}

export interface FlyerOptions {
  layout: FlyerLayout
  lang: 'es' | 'en'
  grouped: boolean
  /** Departamentos que NO van en el shopper (vacío = todos). */
  excluded: readonly number[]
}

/** Lo que se manda al servidor; todos los departamentos = sin el filtro. `null` = no quedó ninguno escogido. */
export function flyerQuery(o: FlyerOptions, departments: readonly FlyerDepartment[]): { lang: 'es' | 'en'; layout: FlyerLayout; grouped: boolean; departments?: number[] } | null {
  const chosen = departments.filter((d) => !o.excluded.includes(d.id)).map((d) => d.id)
  if (departments.length > 0 && chosen.length === 0) return null
  return { lang: o.lang, layout: o.layout, grouped: o.grouped, ...(chosen.length < departments.length ? { departments: chosen } : {}) }
}
