// Calculadora de cantidad del conteo cíclico (pedido del dueño 2026-10-05 en la app; 2026-10-07 también en la web): para contar estibas sin sumar de
// cabeza. Cada BLOQUE es filas × columnas × fondo (cuántas hay una detrás de otra; en blanco = 1) y se suma lo SUELTO. Solo el total sale de aquí:
// lo que se guarda es la cantidad, no la fórmula. Controlada: quien la usa guarda el CalcState y decide qué hacer con el total (`quantityCalc.ts`).
import { useId } from 'react'
import { useLang, useT } from '../../kernel/i18n'
import { formatNumber } from './lineRules'
import './packQuantity.css'
import { addBlock, calcTotal, removeBlock, setBlock, totalToText, type CalcPack, type CalcState } from './quantityCalc'

export interface QuantityCalculatorProps {
  state: CalcState
  /** Empaque del producto (Caja de 12…): habilita contar cada bloque en empaques o en unidades, y los empaques sueltos. */
  pack?: CalcPack | null
  /** Captura por empaque (recibo, despacho): primero cuántos empaques y cuántas sueltas; filas y columnas quedan plegadas y cuentan empaques. Solo con `pack`. */
  packsFirst?: boolean
  onChange: (next: CalcState) => void
  /** Se llama con Enter en cualquier campo (por ejemplo, para usar el total). */
  onEnter?: () => void
}

export function QuantityCalculator({ state, pack, packsFirst = false, onChange, onEnter }: QuantityCalculatorProps) {
  const t = useT()
  const lang = useLang()
  const id = useId()
  const first = packsFirst && pack != null
  const result = calcTotal(state, pack)
  const issueText =
    result.issue === 'incompleteBlock'
      ? t('warehouse.cycleCounts.calc.incompleteBlock')
      : result.issue === 'invalid'
        ? t(first ? 'warehousePacks.invalid' : 'warehouse.cycleCounts.calc.invalid')
        : result.issue === 'tooLarge'
          ? t('warehouse.cycleCounts.calc.tooLarge')
          : null
  const enter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && onEnter) {
      e.preventDefault()
      onEnter()
    }
  }
  const packsLabel = !pack
    ? ''
    : first
      ? t('warehousePacks.packCount', { pack: t('warehousePacks.packOf', { name: pack.name, qty: formatNumber(pack.qty, lang) }) })
      : t('warehouse.cycleCounts.calc.extraPacks', { name: pack.name })
  const looseLabel = t(first ? 'warehousePacks.looseUnits' : 'warehouse.cycleCounts.calc.extra')
  const blocks = (
    <>
      {state.blocks.map((b, i) => (
        <div key={i} className="qcalc-block">
          <label className="qcalc-cell">
            <span>{t('warehouse.cycleCounts.calc.rows')}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-label={t('warehouse.cycleCounts.calc.rowsAt', { n: i + 1 })}
              value={b.rows}
              autoFocus={i === 0 && !first}
              onChange={(e) => onChange(setBlock(state, i, { rows: e.target.value }))}
              onKeyDown={enter}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <span className="qcalc-times" aria-hidden="true">
            ×
          </span>
          <label className="qcalc-cell">
            <span>{t('warehouse.cycleCounts.calc.cols')}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-label={t('warehouse.cycleCounts.calc.colsAt', { n: i + 1 })}
              value={b.cols}
              onChange={(e) => onChange(setBlock(state, i, { cols: e.target.value }))}
              onKeyDown={enter}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <span className="qcalc-times" aria-hidden="true">
            ×
          </span>
          <label className="qcalc-cell">
            <span>{t('warehouse.cycleCounts.calc.depth')}</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="1"
              aria-label={t('warehouse.cycleCounts.calc.depthAt', { n: i + 1 })}
              aria-describedby={`${id}-depth`}
              value={b.depth}
              onChange={(e) => onChange(setBlock(state, i, { depth: e.target.value }))}
              onKeyDown={enter}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          {pack && (
            <label className="qcalc-cell qcalc-unit">
              <span>{t('warehouse.cycleCounts.calc.unit')}</span>
              <select
                aria-label={t('warehouse.cycleCounts.calc.unitAt', { n: i + 1 })}
                value={b.unit === 'pack' ? 'pack' : 'base'}
                onChange={(e) => onChange(setBlock(state, i, { unit: e.target.value === 'pack' ? 'pack' : 'base' }))}
              >
                <option value="base">{t('warehouse.cycleCounts.calc.units')}</option>
                <option value="pack">{t('warehouse.cycleCounts.calc.packsOf', { name: pack.name, qty: pack.qty })}</option>
              </select>
            </label>
          )}
          {state.blocks.length > 1 && (
            <button type="button" className="btn sm qcalc-remove" aria-label={t('warehouse.cycleCounts.calc.removeBlock', { n: i + 1 })} onClick={() => onChange(removeBlock(state, i))}>
              ✕
            </button>
          )}
        </div>
      ))}
      <p className="help" id={`${id}-depth`}>
        {t('warehouse.cycleCounts.calc.depthHelp')}
      </p>
      <button type="button" className="btn sm qcalc-add" onClick={() => onChange(first ? setBlock(addBlock(state), state.blocks.length, { unit: 'pack' }) : addBlock(state))}>
        {t('warehouse.cycleCounts.calc.addBlock')}
      </button>
    </>
  )
  const extras = (
    <>
      {pack && (
        <label className="qcalc-extra">
          <span>{packsLabel}</span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={packsLabel}
            value={state.extraPacks ?? ''}
            autoFocus={first}
            onChange={(e) => onChange({ ...state, extraPacks: e.target.value })}
            onKeyDown={enter}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
      )}
      <label className="qcalc-extra">
        <span>{looseLabel}</span>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={looseLabel}
          value={state.extra}
          onChange={(e) => onChange({ ...state, extra: e.target.value })}
          onKeyDown={enter}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
    </>
  )
  return (
    <div className="qcalc" data-testid="quantity-calculator">
      {first ? (
        <>
          {extras}
          <details className="wpk-more">
            <summary>{t('warehousePacks.byRows')}</summary>
            {blocks}
          </details>
        </>
      ) : (
        <>
          {blocks}
          {extras}
        </>
      )}
      <div className="qcalc-sum" role="status" aria-live="polite">
        {result.expression && <span className="qcalc-expr">{result.expression}</span>}
        {issueText ? (
          <span className="ferr">{issueText}</span>
        ) : result.total !== null ? (
          <strong className="qcalc-total" data-testid="quantity-calculator-total">
            {t('warehouse.cycleCounts.calc.total', { total: totalToText(result.total) })}
          </strong>
        ) : (
          <span className="help">{t(first ? 'warehousePacks.hint' : 'warehouse.cycleCounts.calc.hint')}</span>
        )}
      </div>
    </div>
  )
}
