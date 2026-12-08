// Lote 257 — avisos del bloqueo por vencido en la orden de venta:
//  · `OverdueClientNotice`: al escoger el cliente (asistente y ventana de la orden) consulta GET /clients/{id}/receivable y pinta el chip «Vencido $X (la más vieja
//    lleva N días)» y, si la decisión es BLOCK, que no se podrá solicitar (y si quien vende puede autorizarlo). Sin foto, sin vencido, sin permiso o con error no pinta nada.
//  · `OverdueBlockedNotice`: el bloqueo al solicitar (422 overdue_blocked o la vista de disponibilidad con BLOCK): el mensaje del servidor tal cual y, con
//    orders.overdue_override, «Autorizar y solicitar» con confirmación. PUNTO DE EXTENSIÓN del Lote 258 (pedir la autorización): `children` se pinta debajo del mensaje
//    para quien no puede autorizar. Lote 258: con una solicitud de autorización pendiente lo dice (y a quien autoriza le da el enlace a la cola, sin «Autorizar y
//    solicitar»: la orden pendiente se autoriza desde la solicitud) y, si el cliente tiene una promesa de pago vigente que no alcanza, su fecha y su saldo.
//  · `OverdueWarnNotice`: el aviso que deja seguir (WARN, o BLOCK ya autorizado) de la disponibilidad o de la respuesta.
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Can, ModuleKeys, useCanAny, useModule } from '../../../kernel/access'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { Chip } from '../../../kernel/ui/Chip'
import { ConfirmDialog } from '../../../kernel/ui/ConfirmDialog'
import { useClientReceivable } from './overdueApi'
import { overdueNotice, type OverdueBlock, type SalesOverdue } from './overdueRules'
import './overdue.css'

/** «Vencido $X (la más vieja lleva N días)» con el formato de la compañía. */
function useOverdueText() {
  const t = useT()
  const f = useFormat()
  return (amount: number, days: number | null | undefined) =>
    days != null && days > 0 ? t('sales.overdue.chipDays', { amount: f.money(amount), days }) : t('sales.overdue.chip', { amount: f.money(amount) })
}

/** Chip corto «Vencido $X» (no envuelve) y, al lado, «(la más vieja lleva N días)» como texto que sí parte a 360 px. */
export function OverdueAmount({ amount, days, tone }: { amount: number; days: number | null | undefined; tone: 'fail' | 'warn' | 'cap' }) {
  const t = useT()
  const f = useFormat()
  return (
    <>
      <Chip tone={tone}>{t('sales.overdue.chip', { amount: f.money(amount) })}</Chip>
      {days != null && days > 0 && <span className="odu-days"> {t('sales.overdue.days', { days })}</span>}
    </>
  )
}

export function OverdueClientNotice({ clientPublicId }: { clientPublicId: string | null | undefined }) {
  const sales = useModule(ModuleKeys.SalesOrders)
  const canRead = useCanAny('clients.read', 'sales.view')
  const q = useClientReceivable(clientPublicId, sales && canRead)
  const t = useT()
  const f = useFormat()
  if (!clientPublicId || !q.data) return null
  const n = overdueNotice(q.data)
  if (n.level === 'none') return null
  const tone = n.level === 'block' ? 'fail' : n.level === 'warn' ? 'warn' : 'cap'
  return (
    <div className={`odu-banner odu-${n.level}`} role={n.level === 'block' ? 'alert' : 'status'} data-testid="overdue-notice">
      <p className="odu-line">
        <span className="odu-label">{t('sales.overdue.label')}</span> <OverdueAmount amount={n.amount} days={n.oldestDays} tone={tone} />
      </p>
      {n.level === 'block' && (
        <p className="odu-line">
          <b>{t('sales.overdue.willBlock')}</b> {n.canOverride ? t('sales.overdue.youCanAuthorize') : t('sales.overdue.needAuthorizer')}
        </p>
      )}
      {n.level === 'warn' && <p className="odu-line">{t('sales.overdue.willWarn')}</p>}
      {n.stale && n.cutoffDate && <p className="odu-line odu-muted">{t('sales.overdue.stale', { date: f.date(n.cutoffDate) })}</p>}
    </div>
  )
}

export interface OverdueBlockedNoticeProps {
  block: OverdueBlock
  /** Quien solicita tiene orders.overdue_override. */
  canOverride: boolean
  /** Reenvía la solicitud con overrideOverdue = true (si lanza, el error sale en la confirmación). Sin él no hay botón. */
  onAuthorize?: () => Promise<unknown>
  disabled?: boolean
  /** Lote 258: lo que se ofrece a quien NO puede autorizar (p. ej. «Pedir autorización»). */
  children?: ReactNode
}

export function OverdueBlockedNotice({ block, canOverride, onAuthorize, disabled, children }: OverdueBlockedNoticeProps) {
  const t = useT()
  const f = useFormat()
  const text = useOverdueText()
  const [confirming, setConfirming] = useState(false)
  const pending = block.pendingRequestId
  return (
    <div className="odu-banner odu-block" role="alert" data-testid="overdue-blocked">
      <p className="odu-line">
        <span className="odu-label">{t('sales.overdue.blockedTitle')}</span> <OverdueAmount amount={block.overdue} days={block.oldestDays} tone="fail" />
      </p>
      <p className="odu-line">
        <b>{block.message || text(block.overdue, block.oldestDays)}</b>
      </p>
      {block.promise && (
        <p className="odu-line" data-testid="overdue-promise">
          {block.promise.validUntil && block.promise.remaining != null
            ? t('salesAuth.notice.promise', { date: f.date(block.promise.validUntil), amount: f.money(block.promise.remaining) })
            : t('salesAuth.notice.promiseShort')}
        </p>
      )}
      {pending && canOverride ? (
        <>
          <p className="odu-line" role="status">{t('salesAuth.notice.pending')}</p>
          <Can perm="orders.overdue_override">
            <p className="odu-line">
              <Link to={`/sales-orders?tab=authorizations&request=${encodeURIComponent(pending)}`}>{t('salesAuth.notice.review')}</Link>
            </p>
          </Can>
        </>
      ) : canOverride && onAuthorize ? (
        <>
          <p className="odu-line odu-muted">{t('sales.overdue.authorizeHelp')}</p>
          <div className="odu-acts">
            <button type="button" className="btn danger" disabled={disabled} onClick={() => setConfirming(true)}>
              {t('sales.overdue.authorize')}
            </button>
          </div>
          <ConfirmDialog
            open={confirming}
            tone="danger"
            title={t('sales.overdue.authorizeTitle')}
            message={t('sales.overdue.authorizeBody', { amount: f.money(block.overdue) })}
            confirmLabel={t('sales.overdue.authorize')}
            onConfirm={async () => {
              await onAuthorize()
              setConfirming(false)
            }}
            onClose={() => setConfirming(false)}
          />
        </>
      ) : (
        <>
          <p className="odu-line odu-muted">{block.canRequestAuthorization || pending ? t('salesAuth.notice.needAuthorizer') : t('sales.overdue.needPermission')}</p>
          {children}
        </>
      )}
    </div>
  )
}

export function OverdueWarnNotice({ overdue }: { overdue: SalesOverdue }) {
  const t = useT()
  // Lote 258: una promesa de pago vigente cubre la orden (el bloqueo no aplica; la orden consume la promesa)
  if (overdue.coveredByAuthorization)
    return (
      <p className="odu-banner odu-warn" role="status" data-testid="overdue-warn">
        <span className="odu-label">{t('salesAuth.notice.coveredLabel')}</span> <OverdueAmount amount={overdue.overdue ?? 0} days={overdue.oldestDays} tone="warn" /> {t('salesAuth.notice.covered')}
      </p>
    )
  return (
    <p className={`odu-banner ${overdue.overridden ? 'odu-block' : 'odu-warn'}`} role="status" data-testid="overdue-warn">
      <span className="odu-label">{overdue.overridden ? t('sales.overdue.overriddenLabel') : t('sales.overdue.label')}</span>{' '}
      <OverdueAmount amount={overdue.overdue ?? 0} days={overdue.oldestDays} tone={overdue.overridden ? 'fail' : 'warn'} /> {overdue.overridden ? t('sales.overdue.overridden') : t('sales.overdue.warnGoesOn')}
    </p>
  )
}
