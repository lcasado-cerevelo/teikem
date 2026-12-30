// 2026-12-30 — textos del precio por paquete de la oferta en el idioma activo: qué falta o no vale, con los mismos mensajes del servidor.
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { offerPackProblem, packRegularPrice, type OfferPackDraft, type OfferPackField } from './offerPackRules'
import { parsePrice } from './priceListRules'

export type OfferPackErrors = Partial<Record<OfferPackField, string>>

/** Unidades del paquete con los separadores de la compañía. */
export const useQty = () => {
  const f = useFormat()
  return (n: number) => f.number(n, { maximumFractionDigits: 3 })
}

/** Revisa el borrador y da el error de su casilla en el idioma activo (los mismos textos del servidor); null = se puede guardar. */
export function useOfferPackCheck() {
  const t = useT()
  const f = useFormat()
  const qtyText = useQty()
  return (d: OfferPackDraft, unitPrice: number | null): OfferPackErrors | null => {
    const problem = offerPackProblem(d, unitPrice)
    if (!problem) return null
    const n = parsePrice(d.qty) ?? 0
    const params = problem.code === 'tooHigh' ? { price: f.money(parsePrice(d.price) ?? 0), n: qtyText(n), regular: f.money(packRegularPrice(unitPrice ?? 0, n)) } : undefined
    return { [problem.field]: t(`offerPack.err.${problem.code}`, params) }
  }
}
