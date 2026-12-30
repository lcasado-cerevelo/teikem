// Ayudas de empaque junto a una cantidad (2026-12-30), las mismas en recibo, conteo, recolección, despacho y avisos de salida:
// - `PackEquivalent`: «= 2 × Tarima de 480 + 5 sueltas» (nada si el producto va por unidad o no llega a un empaque).
// - `PackCapture`: el equivalente y el botón «Por empaque», que abre la calculadora de siempre (`QuantityCalculator`) empezando por los empaques; «Usar el total»
//   devuelve UNIDADES. Sin empaque no pinta nada: se escribe en unidades como siempre.
import { useEffect, useRef, useState } from 'react'
import { useLang, useT } from '../../kernel/i18n'
import { Modal } from '../../kernel/ui'
import { formatNumber } from './lineRules'
import { calcInPacks } from './productPacks'
import { QuantityCalculator } from './QuantityCalculator'
import { calcTotal, splitByPack, totalToText, type CalcPack, type CalcState } from './quantityCalc'
import './packQuantity.css'

/** «Tarima de 480» en el idioma de la pantalla. */
function usePackText() {
  const t = useT()
  const lang = useLang()
  return (pack: CalcPack) => t('warehousePacks.packOf', { name: pack.name, qty: formatNumber(pack.qty, lang) })
}

export function PackEquivalent({ quantity, pack }: { quantity: number | null | undefined; pack: CalcPack | null }) {
  const t = useT()
  const lang = useLang()
  const packText = usePackText()
  const split = quantity != null && pack ? splitByPack(quantity, pack) : null
  if (!split || !pack) return null
  // cada parte va entera (espacios duros): si no cabe, el renglón se parte solo antes de «+ 2 sueltas»
  const whole = `= ${formatNumber(split.packs, lang)} × ${packText(pack)}`
  const loose = split.loose > 0 ? `+ ${t('warehousePacks.looseCount', { n: formatNumber(split.loose, lang) })}` : ''
  return (
    <span className="wpk-eq" data-testid="pack-equivalent">
      {[whole, loose].filter(Boolean).map((x) => x.replaceAll(' ', '\u00a0')).join(' ')}
    </span>
  )
}

export interface PackCaptureProps {
  pack: CalcPack | null
  /** Cantidad actual en unidades (null, NaN o vacío = nada capturado). */
  quantity: number | null | undefined
  /** De qué es la cantidad, para el nombre accesible del botón («Recibido de la línea 1»). */
  label: string
  /** El total calculado, en UNIDADES. */
  onUse: (units: number) => void
}

export function PackCapture({ pack, quantity, label, onUse }: PackCaptureProps) {
  const t = useT()
  const packText = usePackText()
  const [open, setOpen] = useState(false)
  if (!pack) return null
  return (
    <span className="wpk-cap">
      <button type="button" className="btn sm wpk-btn" title={packText(pack)} aria-label={t('warehousePacks.captureFor', { what: label })} onClick={() => setOpen(true)}>
        {t('warehousePacks.capture')}
      </button>
      <PackEquivalent quantity={quantity} pack={pack} />
      {open && (
        <PackCaptureModal
          pack={pack}
          quantity={quantity}
          onClose={() => setOpen(false)}
          onUse={(units) => {
            setOpen(false)
            onUse(units)
          }}
        />
      )}
    </span>
  )
}

function PackCaptureModal({ pack, quantity, onClose, onUse }: { pack: CalcPack; quantity: number | null | undefined; onClose: () => void; onUse: (units: number) => void }) {
  const t = useT()
  const packText = usePackText()
  const [calc, setCalc] = useState<CalcState>(() => calcInPacks(quantity, pack))
  const { total } = calcTotal(calc, pack)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  // se abre también encima de otra ventana: Escape cierra solo esta (se atiende antes de que le llegue a la de abajo)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      closeRef.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])
  const use = () => {
    if (total !== null) onUse(total)
  }
  return (
    <Modal
      open
      size="sm"
      title={t('warehousePacks.captureTitle', { pack: packText(pack) })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn flow" disabled={total === null} onClick={use}>
            {total === null ? t('warehousePacks.use') : t('warehouse.cycleCounts.calc.useTotal', { total: totalToText(total) })}
          </button>
        </>
      }
    >
      <QuantityCalculator state={calc} pack={pack} packsFirst onChange={setCalc} onEnter={use} />
      <p className="help">
        {t('warehousePacks.unitsHelp')}
      </p>
    </Modal>
  )
}
