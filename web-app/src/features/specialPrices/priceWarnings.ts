// 2026-12-30 — avisos de precio cuando el cliente o la cadena está en «precio propio» (pricePolicy OWN), armados en el idioma activo con los datos del servidor; sin
// datos, su texto. Los demás avisos siguen en `sales/priceText.ts`.
import type { useT } from '../../kernel/i18n'
import type { components } from '../../kernel/api/schema'
import { priceListWarningText, type PriceFormat, type PriceListWarning } from '../sales/priceText'

type TFn = ReturnType<typeof useT>
export type OfferOwnPriceOwner = components['schemas']['OfferOwnPriceOwnerDto']

/** Aviso de una lista de precios o de los precios especiales: OWN_ABOVE_GENERAL aquí; lo demás, el texto de siempre. */
export function listWarningText(t: TFn, f: PriceFormat, w: Partial<PriceListWarning>): string {
  if (w.code !== 'OWN_ABOVE_GENERAL') return priceListWarningText(t, f, w)
  if (!w.sku || w.price == null || w.generalListPrice == null) return w.message ?? ''
  return t('pricePolicy.warning.OWN_ABOVE_GENERAL', { sku: w.sku, price: f.money(w.price), general: f.money(w.generalListPrice) })
}

/** Un cliente o una cadena a los que la oferta no les aplica, con el precio que se les cobra. */
export function ownPriceOwnerText(t: TFn, f: PriceFormat, o: OfferOwnPriceOwner): string {
  return t(`pricePolicy.owner.${o.ownerKind === 'CHAIN' ? 'CHAIN' : 'CLIENT'}`, { name: o.ownerName ?? '', price: f.money(o.price ?? 0) })
}
