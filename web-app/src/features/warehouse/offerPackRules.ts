// 2026-12-30 (Parte 3 de «Empaques y venta por paquete», docs/empaques-y-venta-por-paquete-diseno.md §5) — PRECIO POR PAQUETE de un renglón de oferta: reglas puras.
// Espejo de `PackPriceRules` del servidor (que repite todo). El precio que se guarda es el TOTAL del paquete, al centavo; el % es solo ayuda para escribirlo.
// La cuenta va en enteros (BigInt): con números de coma flotante, 3 × $1.99 o 1.005 × 100 no caen siempre en el centavo que da el servidor.
// `packDiscount` la usa también el pedido (features/sales) para el descuento del renglón.
import { parsePrice } from './priceListRules'
import { parseSalePackQty, salePackQtyProblem } from '../specialPrices/salePackRules'

/** Número → entero con esos decimales (redondeado mitad lejos de cero). */
const units = (n: number, decimals: number): bigint => BigInt(Number.isFinite(n) ? Math.round(Number(`${n.toFixed(decimals + 4)}e${decimals}`)) : 0)

/** n ÷ d (d > 0) redondeado al entero, mitad lejos de cero. */
function divRound(n: bigint, d: bigint): bigint {
  const half = n < 0n ? -d : d
  return (2n * n + half) / (2n * d)
}

// escalas: precio 4 decimales, cantidad 3 → importe 7
const E7_TO_CENTS = 100_000n
const E7_TO_FOUR = 1_000n

/** Unidades sueltas del paquete × precio por unidad, con 7 decimales. */
const looseE7 = (unitPrice: number, packQty: number): bigint => units(unitPrice, 4) * units(packQty, 3)

/** Lo que ahorra cada paquete completo, con 7 decimales. 0 si su precio llega a lo que cuestan sueltas sus unidades (a centavos o a 4 decimales, lo que dé menos). */
function savingE7(unitPrice: number, packQty: number, packPrice: number): bigint {
  const loose = looseE7(unitPrice, packQty)
  const price = units(packPrice, 4) * E7_TO_FOUR
  const cents = divRound(loose, E7_TO_CENTS) * E7_TO_CENTS
  const four = divRound(loose, E7_TO_FOUR) * E7_TO_FOUR
  return price >= (cents < four ? cents : four) ? 0n : loose - price
}

/**
 * Descuento por paquete del renglón completo, a centavos: paquetes completos × lo que ahorra cada uno (lo que sobra va a precio suelto). 0 sin paquete o si el paquete no
 * rebaja. Unidad a $2.00 y 3 por $5.00: 7 unidades → 2.
 */
export function packDiscount(qty: number, unitPrice: number, packQty: number | null | undefined, packPrice: number | null | undefined): number {
  if (packQty == null || packPrice == null || !(qty > 0) || !(packQty > 0)) return 0
  const n = units(packQty, 3)
  if (n <= 0n) return 0
  const packs = units(qty, 3) / n
  return Number(divRound(packs * savingE7(unitPrice, packQty, packPrice), E7_TO_CENTS)) / 100
}

/** Lo que costarían sueltas las unidades del paquete, al centavo (el precio «sin descuento»). */
export const packRegularPrice = (unitPrice: number, packQty: number): number => Number(divRound(looseE7(unitPrice, packQty), E7_TO_CENTS)) / 100

/** El % de descuento REAL de un precio de paquete, a 2 decimales (0 si no rebaja): $4.96 por 3 × $1.99 → 16.92. */
export function packPercent(unitPrice: number, packQty: number, packPrice: number): number {
  const loose = looseE7(unitPrice, packQty)
  return loose <= 0n ? 0 : Number(divRound(savingE7(unitPrice, packQty, packPrice) * 10_000n, loose)) / 100
}

/** El precio total del paquete que resulta de un %, al centavo (lo que se guarda): 15 % de 3 × $2.00 → 5.1. */
export function packPriceFromPercent(unitPrice: number, packQty: number, percent: number): number {
  return Number(divRound(looseE7(unitPrice, packQty) * (1_000_000n - units(percent, 4)), 1_000_000n * E7_TO_CENTS)) / 100
}

// ---- Lo que hay en pantalla ----

/** El paquete como se escribe. `by` = cuál de los dos amarrados mandó el usuario: al cambiar el precio por unidad o las unidades se recalcula el otro. */
export interface OfferPackDraft {
  qty: string
  price: string
  pct: string
  only: boolean
  by: 'price' | 'pct'
}

export const NO_OFFER_PACK: OfferPackDraft = { qty: '', price: '', pct: '', only: false, by: 'price' }

interface OfferPackLike {
  price?: number | null
  packQty?: number | null
  packPrice?: number | null
  packOnly?: boolean | null
}

/** Texto → % (acepta coma decimal, hasta 4 decimales, de 0 a menos de 100); null si no vale. */
export function parsePercent(text: string): number | null {
  const n = parsePrice(text)
  return n == null || n >= 100 ? null : n
}

const validQty = (text: string): number | null => {
  const n = parseSalePackQty(text)
  return salePackQtyProblem(n) ? null : n
}

/**
 * El paquete guardado de un renglón como borrador (precio a 2 decimales y su % real). Uno que no rebaja se abre como «0 %»: si cambia el precio por unidad, el del paquete
 * lo sigue, igual que en el servidor.
 */
export function offerPackOf(item: OfferPackLike | null | undefined): OfferPackDraft {
  if (item?.packQty == null || item.packPrice == null) return NO_OFFER_PACK
  const pct = packPercent(item.price ?? 0, item.packQty, item.packPrice)
  return { qty: String(item.packQty), price: item.packPrice.toFixed(2), pct: String(pct), only: item.packOnly === true, by: pct === 0 ? 'pct' : 'price' }
}

/** Recalcula el que no se escribió. Si falta algo para la cuenta, lo escrito se queda y lo calculado se vacía. */
export function relinkPack(d: OfferPackDraft, unitPrice: number | null): OfferPackDraft {
  const qty = validQty(d.qty)
  const ready = unitPrice != null && unitPrice > 0 && qty != null
  if (d.by === 'pct') {
    const pct = parsePercent(d.pct)
    return { ...d, price: ready && pct != null ? packPriceFromPercent(unitPrice, qty, pct).toFixed(2) : '' }
  }
  const price = parsePrice(d.price)
  return { ...d, pct: ready && price != null && price > 0 && price <= packRegularPrice(unitPrice, qty) ? String(packPercent(unitPrice, qty, price)) : '' }
}

export const setPackQty = (d: OfferPackDraft, qty: string, unitPrice: number | null): OfferPackDraft => relinkPack({ ...d, qty }, unitPrice)
export const setPackPrice = (d: OfferPackDraft, price: string, unitPrice: number | null): OfferPackDraft => relinkPack({ ...d, price, by: 'price' }, unitPrice)
export const setPackPercent = (d: OfferPackDraft, pct: string, unitPrice: number | null): OfferPackDraft => relinkPack({ ...d, pct, by: 'pct' }, unitPrice)

/** Al salir de la casilla del %: se vuelve a mostrar con el valor real del precio que quedó al centavo (17 → 16.92). */
export function settlePackPercent(d: OfferPackDraft, unitPrice: number | null): OfferPackDraft {
  const [qty, price] = [validQty(d.qty), parsePrice(d.price)]
  return d.by !== 'pct' || unitPrice == null || qty == null || price == null ? d : { ...d, pct: String(packPercent(unitPrice, qty, price)) }
}

/** ¿No hay paquete escrito? (sin unidades, precio ni %). */
export const packIsEmpty = (d: OfferPackDraft): boolean => !d.qty.trim() && !d.price.trim() && !d.pct.trim()

export type OfferPackField = 'packQty' | 'packPrice' | 'packPct' | 'packOnly'
export type OfferPackProblem = 'qtyRequired' | 'qtyInvalid' | 'priceRequired' | 'priceInvalid' | 'pctInvalid' | 'tooHigh' | 'onlyNeedsPack'

/** Qué falta o no vale, con su casilla (mismos casos y orden que el servidor); null = sin paquete o completo. Los textos están en `offerPack.err.*`. */
export function offerPackProblem(d: OfferPackDraft, unitPrice: number | null): { field: OfferPackField; code: OfferPackProblem } | null {
  if (packIsEmpty(d)) return d.only ? { field: 'packOnly', code: 'onlyNeedsPack' } : null
  const qtyProblem = salePackQtyProblem(parseSalePackQty(d.qty))
  if (qtyProblem) return { field: 'packQty', code: qtyProblem }
  if (d.by === 'pct' && d.pct.trim() && parsePercent(d.pct) == null) return { field: 'packPct', code: 'pctInvalid' }
  if (!d.price.trim()) return unitPrice == null && d.pct.trim() ? null : { field: 'packPrice', code: 'priceRequired' } // sin precio por unidad, el que falta es ese
  const price = parsePrice(d.price)
  if (price == null || packCents(price) <= 0) return { field: 'packPrice', code: 'priceInvalid' }
  if (unitPrice != null && packCents(price) > packRegularPrice(unitPrice, validQty(d.qty) ?? 0)) return { field: 'packPrice', code: 'tooHigh' }
  return null
}

/** Un importe al centavo (mitad lejos de cero), como lo guarda el servidor. */
export const packCents = (n: number): number => Number(divRound(units(n, 4), 100n)) / 100

/** El paquete ya válido, para el texto del resultado; null si falta algo. */
export function packResult(d: OfferPackDraft, unitPrice: number | null): { qty: number; price: number; regular: number; pct: number } | null {
  const [qty, price] = [validQty(d.qty), parsePrice(d.price)]
  if (unitPrice == null || unitPrice <= 0 || qty == null || price == null || offerPackProblem(d, unitPrice)) return null
  const total = packCents(price)
  return { qty, price: total, regular: packRegularPrice(unitPrice, qty), pct: packPercent(unitPrice, qty, total) }
}

export interface OfferPackBody {
  packQty?: number
  packPrice?: number
  packOnly?: boolean
}

/** Lo que viaja al agregar un renglón: nada si se vende suelto. El % no se manda. */
export function offerPackBody(d: OfferPackDraft): OfferPackBody {
  const [qty, price] = [validQty(d.qty), parsePrice(d.price)]
  return qty == null || price == null ? {} : { packQty: qty, packPrice: packCents(price), packOnly: d.only }
}

/** Los mensajes 400 del servidor de un renglón, por casilla (`packQty`, `items[2].packPrice`…); `index` = solo los de ese renglón del envío. */
export function packServerErrors(errors: Record<string, string[]> | null | undefined, index?: number): Partial<Record<OfferPackField | 'price', string>> {
  const out: Partial<Record<OfferPackField | 'price', string>> = {}
  for (const [key, messages] of Object.entries(errors ?? {})) {
    const m = /^(?:items\[(\d+)\]\.)?(packQty|packPrice|packOnly|price)$/i.exec(key)
    if (!m || !messages.length || (index != null && Number(m[1]) !== index)) continue
    const field = (['packQty', 'packPrice', 'packOnly', 'price'] as const).find((x) => x.toLowerCase() === m[2].toLowerCase())
    if (field) out[field] = messages[0]
  }
  return out
}
