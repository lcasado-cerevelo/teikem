// Lote 269 — «Hoy», «Ayer» o «Hace N días» de una fecha de recepción (la usan el selector y la pantalla Recibir).
import { useT } from '../../kernel/i18n/useT'
import { daysBack } from './receiptDate'

/** «Hoy», «Ayer» o «Hace N días». */
export function useDayLabel() {
  const { t } = useT()
  return (date: string, today: string) => {
    const n = daysBack(date, today)
    return n <= 0 ? t('receive.dateToday') : n === 1 ? t('receive.dateYesterday') : t('receive.dateDaysAgo', { n })
  }
}
