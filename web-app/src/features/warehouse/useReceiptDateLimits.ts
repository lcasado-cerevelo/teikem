// Lote 269 — límites de la fecha de recepción para quien está dentro (los usan el encabezado y la ficha del recibo).
import { useCan } from '../../kernel/access'
import { tenantToday } from '../../kernel/api/tenantZone'
import { useTenantSettings } from '../../kernel/catalogs'
import { backdateDaysOf, minReceiptDate, RECEIVE_BACKDATE_PERM } from './receiptDate'

export interface ReceiptDateLimits {
  today: string
  backdateDays: number
  canBackdate: boolean
  /** Primer día elegible. */
  min: string
}

/** Límites de la fecha de recepción para quien está dentro: hoy de la compañía, días del ajuste y el permiso. */
export function useReceiptDateLimits(): ReceiptDateLimits {
  const { data: settings } = useTenantSettings()
  const canBackdate = useCan(RECEIVE_BACKDATE_PERM)
  const today = tenantToday()
  const backdateDays = backdateDaysOf(settings?.receiptBackdateDays)
  return { today, backdateDays, canBackdate, min: minReceiptDate(today, backdateDays, canBackdate) }
}
