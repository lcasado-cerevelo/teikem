// 2026-12-30 (Parte 2 de «Empaques y venta por paquete») — la regla «Se vende solo por paquete» de un precio: la casilla y su cantidad propia. Vive donde vive el precio
// (ficha del producto, renglón de una lista, precio especial). Reglas puras, espejo de `SalesPackRules.FinalRule` del servidor (que repite todo).

/** Lo que hay en pantalla: la casilla y la cantidad como texto (vacía con la casilla apagada). */
export interface SalePackDraft {
  on: boolean
  qty: string
}

export const NO_SALE_PACK: SalePackDraft = { on: false, qty: '' }

interface SalePackLike {
  sellByPack?: boolean | null
  salePackQty?: number | null
}

/** La regla guardada (de un renglón o de la ficha del producto) como borrador. */
export const salePackOf = (x: SalePackLike | null | undefined): SalePackDraft => (x?.sellByPack ? { on: true, qty: x.salePackQty == null ? '' : String(x.salePackQty) } : NO_SALE_PACK)

export type SalePackProblem = 'qtyRequired' | 'qtyInvalid'

const MAX = 10_000_000_000

/** ¿Vale la cantidad? Obligatoria, mayor que 0 y con hasta 3 decimales. */
export function salePackQtyProblem(qty: number | null | undefined): SalePackProblem | null {
  if (qty == null) return 'qtyRequired'
  if (!(qty > 0) || qty >= MAX || Math.abs(qty * 1000 - Math.round(qty * 1000)) > 1e-6) return 'qtyInvalid'
  return null
}

/** Texto → número (acepta coma decimal); vacío = null; lo que no es un número = NaN. */
export function parseSalePackQty(text: string): number | null {
  const s = text.trim().replace(',', '.')
  if (s === '') return null
  return /^\d*\.?\d+$/.test(s) ? Number(s) : NaN
}

/** Problema del borrador (con la casilla apagada no se revisa la cantidad). */
export const salePackProblem = (d: SalePackDraft): SalePackProblem | null => (d.on ? salePackQtyProblem(parseSalePackQty(d.qty)) : null)

/** Lo que viaja: apagada, `sellByPack: false` (el servidor borra la cantidad). */
export const salePackBody = (d: SalePackDraft): { sellByPack: boolean; salePackQty?: number | null } =>
  d.on ? { sellByPack: true, salePackQty: parseSalePackQty(d.qty) } : { sellByPack: false }

/** El mensaje del servidor para la regla (400 en `salePackQty` o `sellByPack`, con o sin el prefijo `items[i].`); null si el error es de otra cosa. */
export function salePackServerError(errors: Record<string, string[]> | null | undefined): string | null {
  for (const [key, messages] of Object.entries(errors ?? {})) if (/(^|\.)(salePackQty|sellByPack)$/i.test(key) && messages.length > 0) return messages[0]
  return null
}
