// Lote 269 — campo «Fecha de recepción» del encabezado del recibo (alta y edición; las líneas no llevan fecha). Hoy (día de la compañía) por omisión,
// sin fechas futuras; el primer día que se puede elegir es el límite de la compañía (`receiptBackdateDays` de Ajustes → Operación) o, con el permiso
// `warehouse.receive_backdate`, 365 días atrás. Con tandas confirmadas la fecha queda fija (solo lectura). Va dentro de un `<Form>` (campo `receivedDate`).
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { DateInput, Field } from '../../kernel/ui'
import { ReadOnlyField } from './BinModal'
import { earliestAllowed } from './receiptDate'
import type { ReceiptDateLimits } from './useReceiptDateLimits'

export function ReceiptDateField({ limits, locked, lockedValue }: { limits: ReceiptDateLimits; locked?: boolean; lockedValue?: string | null }) {
  const t = useT()
  const f = useFormat()
  if (locked) {
    return (
      <div className="rdt-field">
        <ReadOnlyField label={t('docDate.receipt.field')} value={lockedValue ? f.date(lockedValue) : t('docDate.receipt.today')} />
        <p className="help">{t('docDate.receipt.lockedHelp')}</p>
      </div>
    )
  }
  const limitText = limits.canBackdate
    ? t('docDate.receipt.helpBackdate', { days: limits.backdateDays })
    : limits.backdateDays === 0
      ? t('docDate.receipt.helpLimitToday')
      : t('docDate.receipt.helpLimit', { days: limits.backdateDays, date: f.date(earliestAllowed(limits.today, limits.backdateDays)) })
  return (
    <Field name="receivedDate" label={t('docDate.receipt.field')} help={`${t('docDate.receipt.help')} ${limitText}`} className="rdt-field">
      <DateInput min={limits.min} max={limits.today} />
    </Field>
  )
}
