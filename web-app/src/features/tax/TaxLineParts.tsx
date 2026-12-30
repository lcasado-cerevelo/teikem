// Cómo se pinta el IVU de un renglón de un documento (orden, factura): el monto con el porcentaje cobrado debajo, y la etiqueta del motivo cuando el renglón
// no paga la tasa completa por un período de exención o por la exención parcial del cliente.
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Chip } from '../../kernel/ui'
import { showsTaxReason } from './taxRules'
import './taxLineParts.css'

export interface TaxAmountProps {
  amount: number | null | undefined
  pct: number | null | undefined
}

export function TaxAmount({ amount, pct }: TaxAmountProps) {
  const t = useT()
  const f = useFormat()
  return (
    <span className="taxl-amount">
      {f.money(amount ?? 0)}
      {(pct ?? 0) > 0 && <small>{t('tax.linePct', { pct: f.number(pct ?? 0, { maximumFractionDigits: 4 }) })}</small>}
    </span>
  )
}

export function TaxReasonChip({ reason }: { reason: string | null | undefined }) {
  const t = useT()
  return showsTaxReason(reason) ? <Chip tone="warn">{t(`tax.reasons.${reason}`)}</Chip> : null
}
