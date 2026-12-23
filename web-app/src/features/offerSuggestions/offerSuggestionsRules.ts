// 2026-12-23 — reglas puras de la pantalla «Sugerencias de ofertas»: la frase de cada motivo (el API manda los números), el filtro por departamento con sus
// subcategorías, el nombre propuesto, el público y el precio de cada renglón de la oferta a crear.
import type { Formatters } from '../../kernel/format'
import type { OfferSuggestionCategoryDto, OfferSuggestionDto, OfferSuggestionReasonDto } from './offerSuggestionsApi'

type TFn = (key: string, params?: Record<string, string | number>) => string

/** Los 12 tipos en el orden del API (OfferSuggestionTypes.All). */
export const SUGGESTION_TYPES = [
  'EXPIRING', 'NO_MOVEMENT', 'OVERSTOCK', 'SALES_DROP', 'HIGH_MARGIN_SLOW', 'NEW_NO_TRACTION', 'LAPSED_BUYERS', 'INACTIVE_CLIENTS', 'BOUGHT_TOGETHER', 'LOW_PENETRATION',
  'SEASONAL', 'REPEAT_OFFER',
] as const

/** Los criterios de la compañía por grupo (las llaves de OfferSuggestionSettingsDto). */
export const CRITERIA_GROUPS = [
  { key: 'stock', fields: ['expiringDays', 'noMovementDays', 'overstockMonths'] },
  { key: 'sales', fields: ['salesDropPercent', 'minVolumeUnits', 'highMarginPercent', 'slowMonthlyUnits', 'newProductDays', 'newProductMaxClients'] },
  { key: 'clients', fields: ['lapsedPercent', 'inactiveClientDays', 'pairMinOrders', 'pairConfidencePercent', 'penetrationPercent'] },
  { key: 'past', fields: ['seasonWeeks', 'seasonLiftPercent', 'repeatLiftPercent'] },
  { key: 'price', fields: ['discountLow', 'discountMedium', 'discountHigh', 'minMarginPercent'] },
  { key: 'use', fields: ['dismissDays', 'offerDays'] },
] as const
export type CriterionKey = (typeof CRITERIA_GROUPS)[number]['fields'][number]

/** Filtro «Sin categoría». */
export const NO_CATEGORY = 'none'

const P = 'offerSuggestions'

/** La frase de un motivo con sus números, en el idioma de la persona. */
export function reasonText(t: TFn, f: Formatters, r: OfferSuggestionReasonDto): string {
  const n = (v: number | null | undefined) => f.number(v ?? 0, { maximumFractionDigits: 1 })
  const d = (v: string | null | undefined) => (v ? f.date(v) : '')
  const params = {
    qty: n(r.quantity), days: n(r.days), months: n(r.months), units: n(r.units), previous: n(r.previousUnits), percent: n(r.percent), clients: n(r.clientCount), orders: n(r.orders),
    total: n(r.totalOrders), date: d(r.date), dateTo: d(r.dateTo), sku: r.partnerSku ?? '', name: r.partnerName ?? '', group: r.groupName ?? '', offer: r.offerName ?? '',
  }
  let key: string = r.type ?? ''
  if (r.type === 'NO_MOVEMENT' && r.days == null) key = 'NO_MOVEMENT_NEVER'
  else if (r.type === 'LOW_PENETRATION') key = r.groupKind === 'ROUTE' ? 'LOW_PENETRATION_ROUTE' : 'LOW_PENETRATION_CHAIN'
  // «+10,186 %» no dice nada: si lo normal es casi cero, se dice así
  else if (r.type === 'SEASONAL' && (r.percent == null || r.percent >= 1000)) key = 'SEASONAL_NEW'
  else if (r.type === 'REPEAT_OFFER' && r.percent == null) key = 'REPEAT_OFFER_NEW'
  return t(`${P}.reason.${key}`, params)
}

/** De la raíz (el departamento) a la categoría dada. */
export function categoryChain(id: number | null | undefined, categories: readonly OfferSuggestionCategoryDto[]): number[] {
  const parents = new Map(categories.map((c) => [c.id, c.parentId ?? null]))
  const chain: number[] = []
  for (let at = id ?? null; at != null && parents.has(at) && !chain.includes(at); at = parents.get(at) ?? null) chain.unshift(at)
  return chain
}

/** '' = todas; NO_CATEGORY = sin categoría; un id = esa categoría y todas sus subcategorías. */
export function inCategory(row: OfferSuggestionDto, wanted: string, categories: readonly OfferSuggestionCategoryDto[]): boolean {
  if (wanted === '') return true
  if (wanted === NO_CATEGORY) return row.categoryId == null
  return categoryChain(row.categoryId, categories).includes(Number(wanted))
}

/** Cuántas filas hay de cada tipo (una fila cuenta en cada uno de sus motivos). */
export function countByType(rows: readonly OfferSuggestionDto[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const row of rows) for (const r of row.reasons ?? []) out[r.type ?? ''] = (out[r.type ?? ''] ?? 0) + 1
  return out
}

/** ISO + días (sin hora: no depende de la zona). */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** «Ofertas de Carnicería — semana del 12/23/2026» si todas las escogidas son del mismo departamento; si no, «Ofertas sugeridas — semana del …». */
export function proposedName(t: TFn, f: Formatters, rows: readonly OfferSuggestionDto[], from: string): string {
  const departments = new Set(rows.map((r) => r.departmentId ?? null))
  const only = departments.size === 1 ? rows[0]?.department : null
  const date = from ? f.date(from) : ''
  return only ? t(`${P}.create.nameDepartment`, { department: only, date }) : t(`${P}.create.nameMixed`, { date })
}

export interface SuggestedAudience {
  /** Los clientes de las sugerencias dirigidas (unión). */
  clientIds: string[]
  /** INCLUDE solo si TODAS las escogidas son dirigidas. */
  mode: 'ALL' | 'INCLUDE'
  /** Hay de las dos clases. */
  mixed: boolean
}

export function suggestedAudience(rows: readonly OfferSuggestionDto[]): SuggestedAudience {
  const targeted = rows.filter((r) => r.targeted)
  const clientIds = [...new Set(targeted.flatMap((r) => r.clientPublicIds ?? []))]
  const all = rows.length > 0 && targeted.length === rows.length && clientIds.length > 0
  return { clientIds, mode: all ? 'INCLUDE' : 'ALL', mixed: targeted.length > 0 && targeted.length < rows.length }
}

/** Las parejas de «se compran juntos» que no están entre las escogidas y se pueden agregar. */
export function missingPartners(selected: readonly OfferSuggestionDto[], all: readonly OfferSuggestionDto[]): { row: OfferSuggestionDto; partner: OfferSuggestionDto }[] {
  const chosen = new Set(selected.map((r) => r.productPublicId))
  const byId = new Map(all.map((r) => [r.productPublicId, r]))
  const seen = new Set<string | undefined>()
  return selected.flatMap((row) => {
    const id = row.reasons?.find((r) => r.type === 'BOUGHT_TOGETHER')?.partnerProductPublicId
    const partner = id ? byId.get(id) : undefined
    if (!partner || chosen.has(partner.productPublicId) || partner.suggestedPrice == null || seen.has(partner.productPublicId)) return []
    seen.add(partner.productPublicId)
    return [{ row, partner }]
  })
}

/** El precio escrito contra el piso y el precio de hoy (los mismos límites del servidor). Null = vale. */
export function priceIssue(price: number | null, row: OfferSuggestionDto): 'required' | 'floor' | 'notLower' | null {
  if (price === null || !Number.isFinite(price) || price <= 0) return 'required'
  if (row.floorPrice != null && price < row.floorPrice) return 'floor'
  if (row.currentPrice != null && price >= row.currentPrice) return 'notLower'
  return null
}

/** Margen (%) sobre el costo, a 1 decimal. */
export function marginOf(price: number | null, cost: number | null | undefined): number | null {
  return price == null || !cost ? null : Math.round(((price - cost) / cost) * 1000) / 10
}
