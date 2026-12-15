// Lote 258 — piezas pequeñas de la autorización de ventas con vencido que comparten la cola, el detalle, la orden y la ficha del cliente: el chip de estado de la
// solicitud, el chip de lo que puede hacer quien mira («Puede autorizarla» / «Requiere un tope mayor»), la cuenta atrás «Vence en…», el tope propio («Su tope: $X» /
// «Sin tope») y el chip de estado de una promesa de pago.
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { Chip } from '../../../kernel/ui'
import {
  AUTH_STATUS_TONE,
  PROMISE_STATUS_TONE,
  authKindKey,
  ROW_ABILITY_TONE,
  authStatusKey,
  promiseStatusKey,
  timeLeft,
  timeLeftParts,
  type RowAbility,
} from './salesAuthRules'
import { useNow } from './useNow'
import './salesAuth.css'

export function AuthStatusChip({ status }: { status: string | null | undefined }) {
  const t = useT()
  const k = authStatusKey(status)
  return <Chip tone={k ? AUTH_STATUS_TONE[k] : 'neutral'}>{k ? t(`salesAuth.status.${k}`) : (status ?? '—')}</Chip>
}

/** 2026-12-15: la clase de la solicitud: «Vencido» o «Término de pago». */
export function AuthKindChip({ kind }: { kind: string | null | undefined }) {
  const t = useT()
  const k = authKindKey(kind)
  return (
    <Chip tone={k === 'PAYMENT_TERM' ? 'cap' : 'fail'} title={t(`salesAuth.kind.${k}Help`)}>
      {t(`salesAuth.kind.${k}`)}
    </Chip>
  )
}

export function AbilityChip({ ability }: { ability: RowAbility }) {
  const t = useT()
  // «Pedida por usted» no se pinta: su estado ya dice «Pendiente» (solo quien autoriza ve si puede o si requiere un tope mayor)
  if (ability === 'decided' || ability === 'none' || ability === 'mine') return null
  return (
    <Chip tone={ROW_ABILITY_TONE[ability]} title={t(`salesAuth.ability.${ability}Help`)}>
      {t(`salesAuth.ability.${ability}`)}
    </Chip>
  )
}

/** «Vence en 1 d 3 h» (o «Caducó») que se refresca sola. */
export function ExpiresIn({ expiresAtUtc, prefix = true }: { expiresAtUtc: string | null | undefined; prefix?: boolean }) {
  const t = useT()
  const now = useNow()
  const left = timeLeft(expiresAtUtc, now)
  if (!left) return <>—</>
  const { key, values } = timeLeftParts(left)
  const text = t(`salesAuth.left.${key}`, values)
  return <span className={left.expired ? 'sau-left sau-late' : left.days === 0 && left.hours < 6 ? 'sau-left sau-soon' : 'sau-left'}>{prefix && !left.expired ? t('salesAuth.expiresIn', { time: text }) : text}</span>
}

/** «Su tope de autorización: $500.00» o «Sin tope». */
export function MyLimitText({ limit }: { limit: number | null | undefined }) {
  const t = useT()
  const f = useFormat()
  return <span className="sau-limit">{limit != null ? t('salesAuth.myLimit', { amount: f.money(limit) }) : t('salesAuth.noLimit')}</span>
}

export function PromiseStatusChip({ status }: { status: string | null | undefined }) {
  const t = useT()
  const k = promiseStatusKey(status)
  return <Chip tone={k ? PROMISE_STATUS_TONE[k] : 'neutral'}>{k ? t(`salesAuth.promise.status.${k}`) : (status ?? '—')}</Chip>
}
