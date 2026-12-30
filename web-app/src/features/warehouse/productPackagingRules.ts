// Empaques del producto (2026-12-30, Parte 1 de «Empaques y venta por paquete»): recibo, almacenaje y despacho. Reglas puras del bloque «Empaque»
// de Nuevo / Editar producto. Cada empaque es una unidad más cuántas unidades base trae; vacío = por unidad. La casilla «Mismo empaque para recibo,
// almacenaje y despacho» (`samePack`) NO se guarda: al abrir está marcada si los tres pares son iguales (incluidos los tres vacíos).
import type { components } from '../../kernel/api/schema'
import { salePackQtyProblem, type SalePackProblem } from '../specialPrices/salePackRules'

type ProductLike = Pick<
  components['schemas']['ProductListItemDto'],
  'packUomCode' | 'packQty' | 'storagePackUomCode' | 'storagePackQty' | 'dispatchPackUomCode' | 'dispatchPackQty'
>
type CreateBody = components['schemas']['ProductCreateRequest']
type PatchBody = components['schemas']['ProductPatchRequest']

export const PACK_KINDS = ['receiving', 'storage', 'dispatch'] as const
export type PackKind = (typeof PACK_KINDS)[number]

export interface PackValue {
  uom: string
  qty: number | null
}
export type ProductPacks = Record<PackKind, PackValue>

/** Campos del formulario (los mismos nombres que usa el API en sus errores 400: así cada error cae en SU renglón). */
export interface PackagingValues {
  samePack: boolean
  packUom: string
  packQty?: number | null
  storagePackUom: string
  storagePackQty?: number | null
  dispatchPackUom: string
  dispatchPackQty?: number | null
}

export const PACK_FIELDS = {
  receiving: { uom: 'packUom', qty: 'packQty' },
  storage: { uom: 'storagePackUom', qty: 'storagePackQty' },
  dispatch: { uom: 'dispatchPackUom', qty: 'dispatchPackQty' },
} as const satisfies Record<PackKind, { uom: keyof PackagingValues; qty: keyof PackagingValues }>

/** Campos cuyo «sucio» no dice si hay algo que guardar (la casilla no se guarda; los renglones ocultos no cuentan): se decide con `samePacks`. */
export const PACKAGING_ONLY_FIELDS: readonly string[] = ['samePack', 'storagePackUom', 'storagePackQty', 'dispatchPackUom', 'dispatchPackQty']

const samePack = (a: PackValue, b: PackValue) => a.uom === b.uom && (a.qty ?? null) === (b.qty ?? null)

/** Sin unidad ni cantidad: «Por unidad». */
export const isPerUnit = (p: PackValue) => !p.uom && p.qty == null

/** ¿Los tres renglones son iguales? (los tres vacíos también). */
export const allPacksEqual = (p: ProductPacks) => samePack(p.receiving, p.storage) && samePack(p.receiving, p.dispatch)

export const samePacks = (a: ProductPacks, b: ProductPacks) => PACK_KINDS.every((k) => samePack(a[k], b[k]))

export function packagingDefaults(product: ProductLike | null | undefined): PackagingValues {
  const values = {
    packUom: product?.packUomCode ?? '',
    packQty: product?.packQty ?? null,
    storagePackUom: product?.storagePackUomCode ?? '',
    storagePackQty: product?.storagePackQty ?? null,
    dispatchPackUom: product?.dispatchPackUomCode ?? '',
    dispatchPackQty: product?.dispatchPackQty ?? null,
  }
  return { ...values, samePack: allPacksEqual(writtenPacks(values)) }
}

/** Lo escrito en cada renglón, sin mirar la casilla. */
export function writtenPacks(v: Omit<PackagingValues, 'samePack'>): ProductPacks {
  return {
    receiving: { uom: v.packUom, qty: v.packQty ?? null },
    storage: { uom: v.storagePackUom, qty: v.storagePackQty ?? null },
    dispatch: { uom: v.dispatchPackUom, qty: v.dispatchPackQty ?? null },
  }
}

/** Los tres empaques como quedarán guardados: con la casilla marcada, los tres son el del renglón único. */
export function finalPacks(v: PackagingValues): ProductPacks {
  const packs = writtenPacks(v)
  return v.samePack ? { receiving: packs.receiving, storage: packs.receiving, dispatch: packs.receiving } : packs
}

export type PackProblem = 'unitWithoutQty' | 'qtyWithoutUnit' | 'qtyInvalid' | 'sameAsBase'
export interface PackIssue {
  kind: PackKind
  path: string
  problem: PackProblem
}

const hasMoreThan3Decimals = (n: number) => Math.abs(n * 1000 - Math.round(n * 1000)) > 1e-6

/** Las mismas reglas del servidor, por renglón visible (con la casilla marcada solo hay uno). */
export function packagingIssues(v: PackagingValues, baseUom: string): PackIssue[] {
  const packs = writtenPacks(v)
  const issues: PackIssue[] = []
  for (const kind of v.samePack ? (['receiving'] as const) : PACK_KINDS) {
    const { uom, qty } = packs[kind]
    const f = PACK_FIELDS[kind]
    if (uom && qty == null) issues.push({ kind, path: f.qty, problem: 'unitWithoutQty' })
    if (!uom && qty != null) issues.push({ kind, path: f.uom, problem: 'qtyWithoutUnit' })
    if (qty != null && (!(qty > 0) || hasMoreThan3Decimals(qty))) issues.push({ kind, path: f.qty, problem: 'qtyInvalid' })
    if (uom && uom === baseUom) issues.push({ kind, path: f.uom, problem: 'sameAsBase' })
  }
  return issues
}

/** Almacenaje y despacho, solo con la casilla desmarcada: un renglón vacío viaja como su `clear…` (el API no distingue null de ausente). */
function separateBody(p: ProductPacks) {
  return {
    ...(p.storage.uom ? { storagePackUom: p.storage.uom, storagePackQty: p.storage.qty } : { clearStoragePack: true }),
    ...(p.dispatch.uom ? { dispatchPackUom: p.dispatch.uom, dispatchPackQty: p.dispatch.qty } : { clearDispatchPack: true }),
  }
}

/** Alta. Casilla marcada: solo `packUom`/`packQty` (el servidor escribe los tres iguales). */
export function packagingCreateBody(v: PackagingValues): Partial<CreateBody> {
  const p = writtenPacks(v)
  return {
    packUom: p.receiving.uom || null,
    packQty: p.receiving.uom ? p.receiving.qty : null,
    ...(v.samePack ? {} : separateBody(p)),
  }
}

/**
 * Edición: nada si los tres quedan como estaban guardados. Casilla marcada: solo el renglón único (o `clearPack`, que vacía los tres). Desmarcada: los
 * tres renglones, así vaciar el de recibo no toca los otros dos.
 */
export function packagingPatchBody(v: PackagingValues, saved: ProductPacks): Partial<PatchBody> {
  if (samePacks(finalPacks(v), saved)) return { packUom: null, packQty: null, clearPack: null }
  const p = writtenPacks(v)
  return {
    packUom: p.receiving.uom || null,
    packQty: p.receiving.uom ? p.receiving.qty : null,
    clearPack: p.receiving.uom ? null : true,
    ...(v.samePack ? {} : separateBody(p)),
  }
}

// ---- Venta por paquete (Parte 2): la regla del precio de la ficha, con su propia cantidad. No depende de ningún empaque.

export interface SaleRuleValues {
  sellByPack: boolean
  salePackQty?: number | null
}

export const saleRuleDefaults = (p: SaleRuleSaved | null | undefined): Required<SaleRuleValues> => ({ sellByPack: p?.sellByPack === true, salePackQty: p?.sellByPack ? p.salePackQty ?? null : null })
type SaleRuleSaved = Pick<components['schemas']['ProductListItemDto'], 'sellByPack' | 'salePackQty'>

/** La casilla marcada exige su cantidad (> 0, hasta 3 decimales). */
export const saleRuleProblem = (v: SaleRuleValues): SalePackProblem | null => (v.sellByPack ? salePackQtyProblem(v.salePackQty) : null)

/** Alta: vacío = se vende suelto. */
export const saleRuleCreateBody = (v: SaleRuleValues): Partial<CreateBody> => (v.sellByPack ? { sellByPack: true, salePackQty: v.salePackQty } : { sellByPack: null, salePackQty: null })

/** Edición: null = sin cambio; apagarla (`false`) borra la cantidad en el servidor. */
export const saleRulePatchBody = (v: SaleRuleValues, changed: boolean): Partial<PatchBody> =>
  changed ? { sellByPack: v.sellByPack, salePackQty: v.sellByPack ? v.salePackQty : null } : { sellByPack: null, salePackQty: null }
