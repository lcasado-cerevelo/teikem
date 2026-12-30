// 2026-12-30 — «Se vende solo por paquete» con su cantidad, para los formularios de precio que no usan react-hook-form (alta de un renglón de lista, precios especiales).
// La cantidad se habilita con la casilla; apagarla la vacía. El error (propio o del servidor) sale bajo la cantidad.
import { useLang, useT } from '../../kernel/i18n'
import { formatNumber } from '../warehouse/lineRules'
import { parseSalePackQty, salePackProblem, type SalePackDraft } from './salePackRules'
import './salePack.css'

export interface SalePackFieldsProps {
  idPrefix: string
  value: SalePackDraft
  onChange: (value: SalePackDraft) => void
  error?: string | null
  /** La regla puesta es la de la ficha del producto recién escogido: se dice de dónde salió. */
  fromProduct?: boolean
}

export function SalePackFields({ idPrefix, value, onChange, error, fromProduct }: SalePackFieldsProps) {
  const t = useT()
  const lang = useLang()
  const qtyId = `${idPrefix}-pack-qty`
  const noteId = `${idPrefix}-pack-note`
  const n = value.on && !salePackProblem(value) ? formatNumber(parseSalePackQty(value.qty) ?? 0, lang) : null
  const note = n ? `${t('salePack.multiples', { n })}${fromProduct ? ` ${t('salePack.fromProduct')}` : ''}` : null
  return (
    <div className="spk">
      <label className="sw spk-sw">
        <input id={`${idPrefix}-pack`} type="checkbox" role="switch" checked={value.on} onChange={(e) => onChange({ on: e.target.checked, qty: '' })} />
        <span className="tk" aria-hidden="true" />
        <span>{t('salePack.sellByPack')}</span>
      </label>
      <div className="f spk-qty">
        <label htmlFor={qtyId}>{t('salePack.qty')}</label>
        <input
          id={qtyId}
          inputMode="decimal"
          value={value.qty}
          disabled={!value.on}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || note ? noteId : undefined}
          onChange={(e) => onChange({ on: true, qty: e.target.value })}
        />
      </div>
      {error ? (
        <p id={noteId} className="ferr spk-note" role="alert">
          {error}
        </p>
      ) : (
        note && (
          <p id={noteId} className="help spk-note">
            {note}
          </p>
        )
      )}
    </div>
  )
}
