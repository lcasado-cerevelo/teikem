// Lote 262 — aviso de vencimiento de un lote al recibir: ya vencido (rojo) o a 30 días o menos (ámbar), contra el día de la
// compañía. Solo avisa (decisión 4 del diseño): no bloquea la captura ni la confirmación. Lo usan la captura en la línea, «Lote y
// series», el reparto, el aviso de llegada y la rejilla (líneas ya guardadas). Lógica pura en `lotExpiryWarning` (lineRules.ts).
import { tenantToday } from '../../kernel/api/tenantZone'
import { useT } from '../../kernel/i18n'
import { lotExpiryWarning } from './lineRules'

export interface LotExpiryNoticeProps {
  /** Vencimiento 'YYYY-MM-DD' ('' o null = sin aviso). */
  expiry: string | null | undefined
  /** id para `aria-describedby` del campo de la fecha. */
  id?: string
}

/** `<LotExpiryNotice expiry={row.lotExp} />` → «Este lote vence en 12 días.» (nada si vence después de 30 días). */
export function LotExpiryNotice({ expiry, id }: LotExpiryNoticeProps) {
  const t = useT()
  const warning = lotExpiryWarning(expiry, tenantToday())
  if (!warning) return null
  const expired = warning.code === 'lotExpired' || warning.code === 'lotExpiredOne'
  return (
    <span id={id} className={`chip rcp-over rlx-exp ${expired ? 's-fail' : 's-warn'}`} role="status">
      {t(`warehouse.lineRules.${warning.code}`, { days: warning.days })}
    </span>
  )
}
