// 2026-12-23 (pedido de Luis) — reglas puras de «Agregar varios productos» a una oferta (`OfferAddProductsModal`): qué se ofrece, qué falta para agregar y el
// cuerpo del POST /offers/{id}/items. Lo escogido se guarda aparte de la lista en pantalla: cambiar la búsqueda o la categoría no pierde lo ya marcado.
import { offerPackBody, offerPackProblem, relinkPack, settlePackPercent, type OfferPackBody, type OfferPackDraft } from './offerPackRules'
import { parsePrice } from './priceListRules'

/** Un producto marcado con el precio de oferta tal como se escribió. */
export interface BulkChoice {
  publicId: string
  sku: string
  name: string
  salePrice: number | null
  price: string
  /** 2026-12-30: su precio por paquete; null = se vende suelto. */
  pack: OfferPackDraft | null
}

export type BulkChoices = Record<string, BulkChoice>

interface Listed {
  publicId?: string
  sku?: string | null
  name?: string | null
  salePrice?: number | null
  isKit?: boolean
}

/** Lo que se puede marcar de una página de productos: con identificador, que no sea kit y que no esté ya en la oferta. */
export function bulkCandidates<T extends Listed>(found: readonly T[], inOffer: ReadonlySet<string>): T[] {
  return found.filter((p) => p.publicId && !p.isKit && !inOffer.has(p.publicId))
}

/** Marca o desmarca un producto (al marcarlo conserva el precio que ya tuviera escrito). */
export function toggleChoice(chosen: BulkChoices, p: Listed, on: boolean): BulkChoices {
  const id = p.publicId ?? ''
  if (!id) return chosen
  if (!on) {
    const { [id]: _removed, ...rest } = chosen
    return rest
  }
  return { ...chosen, [id]: chosen[id] ?? { publicId: id, sku: p.sku ?? '', name: p.name ?? '', salePrice: p.salePrice ?? null, price: '', pack: null } }
}

/** Escribir un precio marca el producto; el precio se guarda tal cual (se valida al agregar) y su paquete se vuelve a calcular. */
export function setChoicePrice(chosen: BulkChoices, p: Listed, price: string): BulkChoices {
  const marked = toggleChoice(chosen, p, true)
  const id = p.publicId ?? ''
  const pack = marked[id]?.pack
  return id ? { ...marked, [id]: { ...marked[id], price, pack: pack ? relinkPack(pack, parsePrice(price)) : null } } : chosen
}

/** Poner, cambiar o quitar (null) el paquete de un producto; ponerlo lo marca. */
export function setChoicePack(chosen: BulkChoices, p: Listed, pack: OfferPackDraft | null): BulkChoices {
  const marked = toggleChoice(chosen, p, true)
  const id = p.publicId ?? ''
  return id ? { ...marked, [id]: { ...marked[id], pack } } : chosen
}

/** Los marcados cuyo paquete tiene algo que corregir. */
export const badPacks = (chosen: BulkChoices): BulkChoice[] => Object.values(chosen).filter((c) => c.pack && offerPackProblem(c.pack, parsePrice(c.price)))

/** Marca todos los de la lista en pantalla, o los desmarca. */
export function toggleAll(chosen: BulkChoices, shown: readonly Listed[], on: boolean): BulkChoices {
  return shown.reduce((acc, p) => toggleChoice(acc, p, on), chosen)
}

/** Los SKU marcados sin un precio válido (vacío = ninguno falta). */
export function missingPrices(chosen: BulkChoices): string[] {
  return Object.values(chosen)
    .filter((c) => parsePrice(c.price) == null)
    .map((c) => c.sku)
}

/** Cuerpo del POST: un renglón por producto marcado, con su paquete si lo lleva (en el mismo orden que `Object.values(chosen)`: los errores vienen por posición). */
export function toBulkItems(chosen: BulkChoices): ({ productPublicId: string; price: number } & OfferPackBody)[] {
  return Object.values(chosen).map((c) => ({ productPublicId: c.publicId, price: parsePrice(c.price) ?? 0, ...(c.pack ? offerPackBody(settlePackPercent(c.pack, parsePrice(c.price))) : {}) }))
}
