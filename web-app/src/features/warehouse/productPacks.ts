// Empaques del producto (2026-12-30): cuál de los tres (recibo, almacenaje, despacho) usa cada pantalla. Son independientes y opcionales: vacío = por unidad, sin caer
// en otro. El inventario y lo que se manda al API van SIEMPRE en unidades base; el empaque solo ayuda a capturar y a mostrar el equivalente. Lógica pura, sin React.
//   receiving = Recibo · storage = Conteo cíclico · dispatch = Recolección, despacho y aviso de salida
import type { CalcPack, CalcState } from './quantityCalc'
import { EMPTY_BLOCK, splitByPack, totalToText } from './quantityCalc'

export type PackUse = 'receiving' | 'storage' | 'dispatch'

/** Campos de empaque de `ProductListItemDto` (los tres pares). */
export interface ProductPackFields {
  packUomName?: string | null
  packQty?: number | null
  storagePackUomName?: string | null
  storagePackQty?: number | null
  dispatchPackUomName?: string | null
  dispatchPackQty?: number | null
}

/** El empaque del producto para ese uso; null = por unidad (sin herencia entre los tres). */
export function packFor(product: ProductPackFields | null | undefined, use: PackUse): CalcPack | null {
  if (!product) return null
  const [name, qty] =
    use === 'receiving'
      ? [product.packUomName, product.packQty]
      : use === 'storage'
        ? [product.storagePackUomName, product.storagePackQty]
        : [product.dispatchPackUomName, product.dispatchPackQty]
  return name && qty != null && qty > 0 ? { name, qty } : null
}

/**
 * Calculadora para capturar POR EMPAQUE: lo que ya había se reparte en empaques completos y sueltas (960 con tarima de 480 = 2 tarimas) y los bloques cuentan empaques.
 * Vacío, 0 o algo que no es un número: arranca en blanco.
 */
export function calcInPacks(quantity: number | null | undefined, pack: CalcPack): CalcState {
  const blocks = [{ ...EMPTY_BLOCK, unit: 'pack' as const }]
  if (quantity == null || !Number.isFinite(quantity) || quantity <= 0) return { blocks, extra: '', extraPacks: '' }
  const split = splitByPack(quantity, pack)
  if (!split) return { blocks, extra: totalToText(quantity), extraPacks: '' }
  return { blocks, extra: split.loose > 0 ? totalToText(split.loose) : '', extraPacks: String(split.packs) }
}

/** Ids de producto sin vacíos ni repetidos, en orden estable (la clave de la consulta no cambia al reordenar las líneas). */
export function uniqueProductIds(ids: readonly (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))].sort()
}
