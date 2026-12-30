// 2026-12-30 — «Precio por paquete» de un renglón de oferta (diseño §5.1, §5.2 y §5.4): las casillas (unidades, precio del paquete y % amarrados, «Solo por paquete») con el
// texto del resultado, su celda en la tabla de renglones y la ventana para cambiarlo junto con el precio por unidad. Un kit no lleva precio por paquete.
// Las casillas las usan la ventana del renglón, el alta de un producto y «Agregar varios productos». Las reglas están en `offerPackRules.ts`.
import { useState } from 'react'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Chip, Modal, toast } from '../../kernel/ui'
import { IconEdit } from '../../kernel/ui/actionIcons'
import { useOfferActions, type OfferItemDto } from './offerApi'
import {
  NO_OFFER_PACK,
  offerPackBody,
  offerPackOf,
  packIsEmpty,
  packResult,
  packServerErrors,
  relinkPack,
  setPackPercent,
  setPackPrice,
  setPackQty,
  settlePackPercent,
  type OfferPackDraft,
} from './offerPackRules'
import { useOfferPackCheck, useQty, type OfferPackErrors } from './offerPackText'
import { parsePrice } from './priceListRules'
import './offerPack.css'

export interface OfferPackFieldsProps {
  idPrefix: string
  value: OfferPackDraft
  /** Precio por unidad de la oferta (null = todavía no se escribió o no vale). */
  unitPrice: number | null
  onChange: (value: OfferPackDraft) => void
  errors?: OfferPackErrors | null
  /** SKU para nombrar las casillas cuando hay varias en pantalla («Agregar varios productos»). */
  sku?: string
}

export function OfferPackFields({ idPrefix, value, unitPrice, onChange, errors, sku }: OfferPackFieldsProps) {
  const t = useT()
  const f = useFormat()
  const qtyText = useQty()
  const result = packResult(value, unitPrice)
  const name = (field: string) => (sku ? `${field}: ${sku}` : undefined)
  const field = (key: 'packQty' | 'packPrice' | 'packPct', label: string, text: string, change: (text: string) => void, leave?: () => void) => {
    const id = `${idPrefix}-${key}`
    const error = errors?.[key]
    return (
      <div className="f opk-f">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          aria-label={name(label)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          value={text}
          onChange={(e) => change(e.target.value)}
          onBlur={leave}
        />
        {error && (
          <p id={`${id}-err`} role="alert" className="ferr">
            {error}
          </p>
        )}
      </div>
    )
  }
  return (
    <div className="opk">
      <div className="opk-grid">
        {field('packQty', t('offerPack.qty'), value.qty, (x) => onChange(setPackQty(value, x, unitPrice)))}
        {field('packPrice', t('offerPack.price'), value.price, (x) => onChange(setPackPrice(value, x, unitPrice)))}
        {field('packPct', t('offerPack.pct'), value.pct, (x) => onChange(setPackPercent(value, x, unitPrice)), () => {
          const settled = settlePackPercent(value, unitPrice)
          if (settled.pct !== value.pct) onChange(settled)
        })}
        <label className="opk-only">
          <input type="checkbox" aria-label={name(t('offerPack.only'))} aria-describedby={errors?.packOnly ? `${idPrefix}-only-err` : undefined} checked={value.only} onChange={(e) => onChange({ ...value, only: e.target.checked })} />
          <span>{t('offerPack.only')}</span>
        </label>
      </div>
      {errors?.packOnly && (
        <p id={`${idPrefix}-only-err`} role="alert" className="ferr">
          {errors.packOnly}
        </p>
      )}
      <p className="opk-result" aria-live="polite">
        {result ? (
          <>
            <b>{result.pct > 0 ? t('offerPack.result', { n: qtyText(result.qty), price: f.money(result.price), regular: f.money(result.regular), pct: f.number(result.pct, { maximumFractionDigits: 2 }) }) : t('offerPack.resultSame', { n: qtyText(result.qty), price: f.money(result.price) })}</b>{' '}
            {value.only ? t('offerPack.sold.only', { n: qtyText(result.qty) }) : t('offerPack.sold.both', { price: f.money(unitPrice ?? 0, { unitPrice: true }) })}
          </>
        ) : packIsEmpty(value) ? (
          !value.only && t('offerPack.sold.loose')
        ) : (
          unitPrice == null && t('offerPack.needUnit')
        )}
      </p>
    </div>
  )
}

/** Celda del renglón: el paquete guardado con lo que rebaja y el botón para ponerlo o cambiarlo. Un kit solo dice que va por unidad. */
export function OfferPackCell({ item, editable, onEdit }: { item: OfferItemDto; editable: boolean; onEdit: (item: OfferItemDto) => void }) {
  const t = useT()
  const f = useFormat()
  const qtyText = useQty()
  if (item.isKit || item.isOfferKit) return <span className="opk-muted">{t('offerPack.kitOnlyUnit')}</span>
  const has = item.packQty != null && item.packPrice != null
  const pct = item.packDiscountPct ?? 0
  return (
    <div className="opk-cell">
      {has && (
        <div className="opk-written">
          <b>{t('offerPack.summary', { n: qtyText(item.packQty ?? 0), price: f.money(item.packPrice ?? 0) })}</b>
          <span className="opk-muted">{pct > 0 ? t('offerPack.off', { pct: f.number(pct, { maximumFractionDigits: 2 }), regular: f.money(item.packRegularPrice ?? 0) }) : t('offerPack.noDiscount')}</span>
          {item.packOnly && <Chip tone="cod">{t('offerPack.only')}</Chip>}
        </div>
      )}
      {editable ? (
        <button
          type="button"
          className="btn sm"
          title={has ? t('offerPack.editOf', { sku: item.sku ?? '' }) : undefined}
          aria-label={t(has ? 'offerPack.editOf' : 'offerPack.addOf', { sku: item.sku ?? '' })}
          onClick={() => onEdit(item)}
        >
          {has ? <IconEdit /> : t('offerPack.add')}
        </button>
      ) : (
        !has && '—'
      )}
    </div>
  )
}

/** El precio por unidad y el paquete de un renglón, juntos: así se pueden bajar los dos a la vez. En blanco, el renglón se vende suelto. */
export function OfferPackModal({ offerId, item, onClose }: { offerId: string; item: OfferItemDto; onClose: () => void }) {
  const t = useT()
  const { setItemPack } = useOfferActions()
  const check = useOfferPackCheck()
  const [saved] = useState(() => offerPackOf(item))
  const [unit, setUnit] = useState(String(item.price ?? ''))
  const [pack, setPack] = useState<OfferPackDraft>(saved)
  const [errors, setErrors] = useState<OfferPackErrors & { price?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const unitPrice = parsePrice(unit)
  const had = item.packQty != null
  const busy = setItemPack.isPending

  const send = async (body: Parameters<typeof setItemPack.mutateAsync>[0]['body'], done: string) => {
    setErrors({})
    setError(null)
    try {
      await setItemPack.mutateAsync({ publicId: offerId, itemId: item.id ?? 0, body })
      toast.success(t(done))
      onClose()
    } catch (e) {
      const p = applyProblemDetails(e)
      const mine = packServerErrors(p.errors)
      setErrors(mine)
      if (Object.keys(mine).length === 0) setError([p.title, ...Object.values(p.errors).flat().filter((m) => m !== p.title)].join(' '))
    }
  }

  const save = () => {
    setError(null)
    if (unitPrice == null) return setErrors({ price: t('warehouse.products.prices.offer.err.itemPrice') })
    const draft = settlePackPercent(pack, unitPrice)
    const problem = check(draft, unitPrice)
    if (problem) return setErrors(problem)
    const price = unitPrice === item.price ? {} : { price: unitPrice }
    if (packIsEmpty(draft)) return Object.keys(price).length === 0 && !had ? onClose() : void send({ ...price, ...(had ? { clearPack: true } : {}) }, had ? 'offerPack.removed' : 'offerPack.saved')
    // si el paquete no se tocó, no viaja: el servidor conserva el precio guardado tal cual
    const same = had && draft.qty === saved.qty && draft.price === saved.price
    if (same && draft.only === saved.only && !('price' in price)) return onClose()
    void send({ ...price, ...(same && !('price' in price) ? { packOnly: draft.only } : offerPackBody(draft)) }, 'offerPack.saved')
  }

  return (
    <Modal
      open
      title={t('offerPack.title', { sku: item.sku ?? '' })}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          {had && (
            <button type="button" className="btn opk-clear" disabled={busy} onClick={() => void send({ clearPack: true }, 'offerPack.removed')}>
              {t('offerPack.remove')}
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn flow" disabled={busy} onClick={save}>
            {busy ? t('common.loading') : t('offerPack.save')}
          </button>
        </>
      }
    >
      <p className="opk-name">{item.productName}</p>
      <p className="help">{t('offerPack.help')}</p>
      <div className="f opk-unit">
        <label htmlFor="opk-m-unit">{t('offerPack.unitPrice')}</label>
        <input
          id="opk-m-unit"
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={errors.price ? true : undefined}
          aria-describedby={errors.price ? 'opk-m-unit-err' : undefined}
          value={unit}
          onChange={(e) => {
            setUnit(e.target.value)
            setPack(relinkPack(pack, parsePrice(e.target.value)))
            setErrors({})
          }}
        />
        {errors.price && (
          <p id="opk-m-unit-err" role="alert" className="ferr">
            {errors.price}
          </p>
        )}
      </div>
      <OfferPackFields
        idPrefix="opk-m"
        value={pack}
        unitPrice={unitPrice}
        errors={errors}
        onChange={(v) => {
          setPack(v)
          setErrors({})
        }}
      />
      {error && (
        <p role="alert" className="err ferr">
          {error}
        </p>
      )}
    </Modal>
  )
}

/** Botón que abre las casillas del paquete en un alta (`null` = suelto). Quitarlo borra lo escrito: nada se manda sin verse. */
export function OfferPackToggle({ value, onChange, sku }: { value: OfferPackDraft | null; onChange: (value: OfferPackDraft | null) => void; sku?: string }) {
  const t = useT()
  return (
    <button
      type="button"
      className="btn sm"
      aria-expanded={value != null}
      aria-label={sku ? t(value ? 'offerPack.removeOf' : 'offerPack.addOf', { sku }) : undefined}
      onClick={() => onChange(value ? null : NO_OFFER_PACK)}
    >
      {t(value ? 'offerPack.remove' : 'offerPack.add')}
    </button>
  )
}
