// 2026-12-30 (parte 3): cómo se VE el precio por paquete de una oferta en el pedido, la factura y la nota de crédito. `PackOfferHint` lo anuncia junto al producto («Paquete
// de 3 por $5.00»); `LinePackMath` enseña la cuenta del renglón mientras se escribe («7 × $2.00 = $14.00 · Descuento por paquete −$2.00 (2 paquetes) · Neto $12.00»);
// `PackDiscountValue` es la celda del descuento en las tablas. El descuento va siempre como dinero del renglón completo, nunca por unidad.
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { lineMath, packSaves, type OfferPack } from './packDiscountRules'
import './packDiscount.css'

/** «1 paquete» / «2 paquetes». */
function usePacksText(): (packs: number) => string {
  const t = useT()
  const f = useFormat()
  return (packs) => (packs === 1 ? t('packDiscount.onePack') : t('packDiscount.packs', { n: f.number(packs) }))
}

/** La celda del descuento en una tabla: «−$2.00» y, si se sabe, «2 paquetes» debajo (dos renglones cortos: la tabla cabe en su ventana). Sin descuento, «—». */
export function PackDiscountValue({ amount, packs }: { amount: number | null | undefined; packs?: number | null }) {
  const f = useFormat()
  const packsText = usePacksText()
  if (!((amount ?? 0) > 0)) return <>—</>
  return (
    <span className="pkd-cell">
      <span className="pkd-minus">−{f.money(amount ?? 0)}</span>
      {packs ? <span className="pkd-packs">{packsText(packs)}</span> : null}
    </span>
  )
}

/** «Paquete de 3 por $5.00» (con `packOnly`, «Solo por paquete: 3 por $5.00»). Nada si no hay paquete o no rebaja. */
export function PackOfferHint({ pack, packOnly = false, className = '' }: { pack: OfferPack | null; packOnly?: boolean; className?: string }) {
  const t = useT()
  const f = useFormat()
  if (!pack || !packSaves(pack)) return null
  return <span className={`pkd-hint ${className}`.trim()}>{t(packOnly ? 'packDiscount.offerOnly' : 'packDiscount.offer', { n: f.number(pack.qty), price: f.money(pack.price) })}</span>
}

/** La cuenta del renglón con precio por paquete. Nada si no hay paquete, si no rebaja o sin una cantidad válida; con menos de un paquete dice cuántas unidades lo completan. */
export function LinePackMath({ quantity, unitPrice, pack, className = '' }: { quantity: number | null; unitPrice: number | null; pack: OfferPack | null; className?: string }) {
  const t = useT()
  const f = useFormat()
  const packsText = usePacksText()
  if (!pack || !packSaves(pack) || quantity === null || quantity <= 0 || unitPrice === null) return null
  const m = lineMath(quantity, unitPrice, pack)
  if (m.discount <= 0) return <p className={`pkd-math ${className}`.trim()}>{t('packDiscount.notYet', { n: f.number(pack.qty) })}</p>
  return (
    <p className={`pkd-math ${className}`.trim()} data-testid="pack-math">
      <span>{t('packDiscount.lineAmount', { qty: f.number(quantity), price: f.money(unitPrice), amount: f.money(m.amount) })}</span>
      <span>
        {t('packDiscount.label')} <b className="pkd-minus">{`−${f.money(m.discount)} (${packsText(m.packs)})`}</b>
      </span>
      <span>
        {t('packDiscount.net')} <b>{f.money(m.net)}</b>
      </span>
    </p>
  )
}
