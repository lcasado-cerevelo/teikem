// 2026-12-30 (parte 2 de docs/empaques-y-venta-por-paquete-diseno.md, 4.1) — cantidad de un producto que se vende SOLO por paquete para ese cliente: dos casillas
// amarradas, «Paquetes» y «Unidades», y + / − de a paquete. Lo que se guarda son siempre UNIDADES (`quantity`, el texto tal cual); los paquetes se calculan de ahí. Una
// cantidad de unidades que no es múltiplo deja «Paquetes» en blanco y `PackError` dice por qué. Lo usan el pedido guiado (lista, ofertas y carrito), el borrador en línea,
// «Modificar la orden», la adición y «Confirmar» lo pendiente. Sin regla (`pack` = null) quien lo usa pinta su casilla de siempre.
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { packExamples, packIssue, packStep, packsToUnits, unitsToPacks } from './wizard/wizardRules'
import { parseNumber } from './salesRules'
import './packFields.css'

export interface PackQtyFieldsProps {
  sku: string
  name: string
  /** Unidades del paquete de venta (`packOf` del renglón del catálogo). */
  pack: number
  /** Texto de la cantidad en UNIDADES ('' = nada). */
  quantity: string
  /** La cantidad nueva, en unidades ('' = nada). */
  onSet: (units: string) => void
  disabled?: boolean
  /** Línea que ya está (carrito): el − no baja del primer paquete; para quitarla está su botón. */
  keepOne?: boolean
  /** Dentro de un formulario: sin + / − y a lo ancho de la celda. */
  fill?: boolean
}

export function PackQtyFields({ sku, name, pack, quantity, onSet, disabled = false, keepOne = false, fill = false }: PackQtyFieldsProps) {
  const t = useT()
  const units = parseNumber(quantity) ?? 0
  const step = (delta: number) => {
    const next = packStep(units, pack, delta)
    onSet(next === 0 ? '' : String(next))
  }
  return (
    <div className={fill ? 'opq fill' : 'opq'} role="group" aria-label={t('salesWizard.products.qtyOf', { sku })}>
      {!fill && <button type="button" className="btn sm" aria-label={t('salesWizard.products.lessPack', { name })} disabled={disabled || units <= (keepOne ? pack : 0)} onClick={() => step(-1)}>−</button>}
      <label className="opq-f">
        <span>{t('orderPacks.packs')}</span>
        <input aria-label={t('orderPacks.packsOf', { sku })} inputMode="numeric" autoComplete="off" value={unitsToPacks(quantity, pack)} disabled={disabled} onChange={(e) => onSet(packsToUnits(e.target.value, pack))} />
      </label>
      <label className="opq-f units">
        <span>{t('orderPacks.units')}</span>
        <input
          aria-label={t('orderPacks.unitsOf', { sku })}
          inputMode="decimal"
          autoComplete="off"
          value={quantity}
          disabled={disabled}
          aria-invalid={packIssue(quantity, pack) !== null ? true : undefined}
          onChange={(e) => onSet(e.target.value.replace(/[^\d.]/g, ''))}
        />
      </label>
      {!fill && <button type="button" className="btn sm" aria-label={t('salesWizard.products.morePack', { name })} disabled={disabled} onClick={() => step(1)}>+</button>}
    </div>
  )
}

/** El mensaje de una cantidad que no es múltiplo del paquete (el mismo texto del servidor) o null si vale. */
export function usePackErrorText(): (sku: string, pack: number | null | undefined, quantity: string) => string | null {
  const t = useT()
  const f = useFormat()
  return (sku, pack, quantity) => {
    const bad = packIssue(quantity, pack)
    if (bad === null) return null
    const [a, b, c] = packExamples(bad)
    return t('salesWizard.products.packError', { sku, n: f.number(bad), a: f.number(a), b: f.number(b), c: f.number(c) })
  }
}

/** 2026-12-15 (requerimiento 6): la cantidad escrita no es múltiplo del paquete — el aviso en rojo bajo la fila (bloquea avanzar, guardar y someter). */
export function PackError({ sku, pack, quantity, className = '' }: { sku: string; pack: number | null; quantity: string; className?: string }) {
  const text = usePackErrorText()(sku, pack, quantity)
  if (text === null) return null
  return (
    <p className={`ferr opq-err ${className}`.trim()} role="alert">
      {text}
    </p>
  )
}
