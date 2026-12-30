// Lote 247 (Lote C) — reglas puras de «Precios especiales»: validación del borrador, cuerpo que se envía, cuerpo de cambio y el texto del origen del precio
// que se cobra hoy. Espejo corto de lo que repite el servidor (400 al crear con «hasta» pasado, precio > 0); aquí solo para avisar antes de enviar.
import { parsePrice } from '../warehouse/priceListRules'
import { salePackBody, salePackOf, type SalePackDraft } from './salePackRules'
import type { SpecialPricePatchRequest, SpecialPriceRequest, SpecialPriceRowDto } from './specialPricesApi'

export interface SpecialPriceDraft {
  productPublicId: string | null
  price: string
  validFrom: string
  /** '' = sin fecha final. */
  validTo: string
  /** 2026-12-15 (requerimiento 7): «Permitir ajuste del vendedor» (solo en el precio especial de un cliente); undefined = no se tocó (en un cambio no viaja). */
  allowAdjust?: boolean
  /** Su «Precio mínimo» (obligatorio y > 0 con el ajuste; no mayor que el precio especial). */
  minPrice?: string
  /** 2026-12-30: «Se vende solo por paquete» y su cantidad; undefined = no se tocó (en un cambio no viaja). */
  pack?: SalePackDraft
}

export const emptySpecialDraft = (today: string): SpecialPriceDraft => ({ productPublicId: null, price: '', validFrom: today, validTo: '' })

export type SpecialDraftProblem = 'productRequired' | 'priceInvalid' | 'fromRequired' | 'range' | 'toPast' | 'minRequired' | 'minAbovePrice'

/** `creating` = alta: un «hasta» ya pasado no se permite (al editar sí, para cerrar un precio que ya corre). */
export function specialDraftError(d: SpecialPriceDraft, today: string, creating: boolean): SpecialDraftProblem | null {
  if (creating && !d.productPublicId) return 'productRequired'
  const price = parsePrice(d.price)
  if (price == null || price <= 0) return 'priceInvalid'
  if (!d.validFrom) return 'fromRequired'
  if (d.validTo && d.validTo < d.validFrom) return 'range'
  if (creating && d.validTo && d.validTo < today) return 'toPast'
  // requerimiento 7 (espejo de SpecialPriceRules.AdjustError): con el ajuste, el mínimo es obligatorio, > 0 y no mayor que el precio especial
  if (d.allowAdjust === true) {
    const min = parsePrice(d.minPrice ?? '')
    if (min == null || min <= 0) return 'minRequired'
    if (min > price) return 'minAbovePrice'
  }
  return null
}

/** El ajuste del vendedor en el cuerpo: solo si se tocó; sin ajuste, el mínimo viaja vacío (el servidor lo borra). */
function adjustOf(d: SpecialPriceDraft): { allowSellerAdjust?: boolean; minPrice?: number | null } {
  if (d.allowAdjust === undefined) return {}
  return { allowSellerAdjust: d.allowAdjust, minPrice: d.allowAdjust ? parsePrice(d.minPrice ?? '') : null }
}

const packOf = (d: SpecialPriceDraft) => (d.pack ? salePackBody(d.pack) : {})

export function toSpecialRequest(d: SpecialPriceDraft): SpecialPriceRequest {
  return { productPublicId: d.productPublicId, price: parsePrice(d.price), validFrom: d.validFrom, validTo: d.validTo || null, ...(d.allowAdjust ? adjustOf(d) : {}), ...packOf(d) }
}

/** Cambio de un renglón: sin «hasta» se manda `clearValidTo` para quitar el que hubiera. */
export function toSpecialPatch(d: SpecialPriceDraft): SpecialPricePatchRequest {
  return { price: parsePrice(d.price), validFrom: d.validFrom, validTo: d.validTo || null, clearValidTo: d.validTo ? false : true, ...adjustOf(d), ...packOf(d) }
}

export function draftOfRow(r: SpecialPriceRowDto): SpecialPriceDraft {
  const base: SpecialPriceDraft = {
    productPublicId: r.productPublicId ?? null, price: String(r.price ?? ''), validFrom: r.validFrom ?? '', validTo: r.validTo ?? '',
    ...(r.sellByPack ? { pack: salePackOf(r) } : {}),
  }
  // requerimiento 7: un renglón con ajuste trae su mínimo (los de antes, sin ajuste, no cambian de forma)
  return r.allowSellerAdjust ? { ...base, allowAdjust: true, minPrice: r.minPrice == null ? '' : String(r.minPrice) } : base
}

export type ChargedSource = 'CLIENT_LIST' | 'CHAIN_LIST' | 'OFFER' | 'GENERAL_LIST' | 'PRODUCT' | 'NONE'

/** Clave de texto del origen que se cobra hoy (desconocido o vacío = NONE). */
export function chargedSourceKey(source: string | null | undefined): ChargedSource {
  switch (source) {
    case 'CLIENT_LIST':
    case 'CHAIN_LIST':
    case 'OFFER':
    case 'GENERAL_LIST':
    case 'PRODUCT':
      return source
    default:
      return 'NONE'
  }
}

/** Texto de «Hasta» según los días que faltan: null = sin fecha final. */
export function expiresSoon(r: Pick<SpecialPriceRowDto, 'daysToExpire' | 'state'>, within = 14): boolean {
  return r.state === 'ACTIVE' && r.daysToExpire != null && r.daysToExpire <= within
}
