// 2026-12-30 (parte 3 de docs/empaques-y-venta-por-paquete-diseno.md, sección 5) — PRECIO POR PAQUETE de la oferta en el pedido: la cuenta de un renglón (importe, descuento
// por paquete, neto y paquetes completos) para la vista previa, antes de guardar. El descuento lo calcula `packDiscount` (warehouse/offerPackRules), la misma regla que el
// servidor (`PackPriceRules`); lo que se cobra siempre es lo que él devuelve. Sin React.
//   · Unidad a $2.00 y 3 por $5.00: 7 unidades = $14.00 − $2.00 (2 paquetes) = $12.00, en UN solo renglón al precio por unidad.
//   · Un precio escrito a mano no lleva descuento por paquete; tampoco un paquete que no rebaja nada.
import { packDiscount } from '../warehouse/offerPackRules'

/** El paquete de una oferta con el precio por unidad al que pertenece: solo vale para una línea que se cobra a ESE precio. */
export interface OfferPack {
  unitPrice: number
  /** Unidades del paquete. */
  qty: number
  /** Precio TOTAL del paquete. */
  price: number
}

/** Lo que dice el servidor de un precio y su paquete (`packPrice` null = `packQty` es solo ayuda de captura, no hay precio por paquete). */
export interface PackPriceInfo {
  packQty?: number | null
  packPrice?: number | null
}

/** El paquete con precio de un renglón (catálogo, `linePrices` o la copia de una línea guardada), o null si no lleva. */
export function pricedPackOf(unitPrice: number | null | undefined, info: PackPriceInfo | null | undefined): OfferPack | null {
  return unitPrice != null && info?.packPrice != null && (info.packQty ?? 0) > 0 ? { unitPrice, qty: info.packQty!, price: info.packPrice } : null
}

/**
 * El paquete de una línea que se cobra a `price` (espejo de `PackPriceRules.OfferPackFor`): si es el precio de hoy, el paquete de hoy (o ninguno); si es el que la línea ya
 * tenía, la copia que lleva guardada; con cualquier otro precio (escrito a mano), ninguno.
 */
export function agreedPack(price: number | null, today: { price: number | null; pack: OfferPack | null } | null, kept: OfferPack | null): OfferPack | null {
  if (price === null) return null
  if (today && today.price === price) return today.pack
  return kept?.unitPrice === price ? kept : null
}

const milli = (n: number) => Math.round(n * 1000)
const four = (n: number) => Math.round(n * 10_000) / 10_000

/** Paquetes completos que entran en la cantidad (con 3 decimales, como el servidor). */
export function fullPacks(quantity: number, packQty: number): number {
  const n = milli(packQty)
  return n <= 0 || quantity <= 0 ? 0 : Math.floor(milli(quantity) / n)
}

export interface LineMath {
  /** Cantidad × precio por unidad, a 4 decimales (el importe bruto). */
  amount: number
  /** Descuento por paquete del renglón completo (≥ 0). */
  discount: number
  /** Paquetes completos a los que se les dio el precio del paquete (0 si no hay descuento). */
  packs: number
  /** Importe − descuento: lo que entra al subtotal y sobre lo que va el impuesto. */
  net: number
}

/** La cuenta de un renglón. `pack` = el de `agreedPack` (null = sin precio por paquete). */
export function lineMath(quantity: number | null, unitPrice: number | null, pack: OfferPack | null): LineMath {
  if (quantity === null || unitPrice === null || quantity <= 0) return { amount: 0, discount: 0, packs: 0, net: 0 }
  const amount = four(quantity * unitPrice)
  const discount = pack ? packDiscount(quantity, unitPrice, pack.qty, pack.price) : 0
  return { amount, discount, packs: discount > 0 ? fullPacks(quantity, pack!.qty) : 0, net: four(amount - discount) }
}

/** ¿El paquete rebaja algo? (los que están a su precio normal no se anuncian). */
export function packSaves(pack: OfferPack | null): boolean {
  return pack !== null && packDiscount(pack.qty, pack.unitPrice, pack.qty, pack.price) > 0
}

/** El importe bruto de una línea que devolvió el servidor: `lineAmount`; una respuesta sin él (antes de la parte 3) es neto + descuento. */
export function grossOf(l: { lineAmount?: number; lineSubtotal?: number; discountAmount?: number }): number {
  return l.lineAmount ?? four((l.lineSubtotal ?? 0) + (l.discountAmount ?? 0))
}

/** ¿Alguna línea lleva descuento por paquete? (las columnas de descuento solo salen entonces: lo de siempre no cambia). */
export function anyDiscount(lines: readonly { discountAmount?: number }[] | null | undefined): boolean {
  return (lines ?? []).some((l) => (l.discountAmount ?? 0) > 0)
}

/** Paquetes completos de una línea GUARDADA con descuento (con la copia de su paquete); null si la línea no trae el paquete (facturas y notas). */
export function savedPacks(l: PackPriceInfo & { discountAmount?: number; qtyOrdered?: number }): number | null {
  if (!((l.discountAmount ?? 0) > 0) || l.packPrice == null || !l.packQty) return null
  return fullPacks(l.qtyOrdered ?? 0, l.packQty) || null
}
