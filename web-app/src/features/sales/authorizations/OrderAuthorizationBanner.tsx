// Lote 258 — la autorización por facturas vencidas en la ficha de la orden de venta (ventana de la orden: borrador y solo lectura), de la última solicitud de la orden
// (`SalesOrderDto.authorization` y la marca `awaitingAuthorization`):
//  · PENDIENTE: «Pendiente de autorización», la cuenta atrás «Vence en…», quién y cuándo la pidió, su nota, que la orden no se edita ni se solicita mientras tanto,
//    «Retirar solicitud» (quien la pidió con sales.create o quien autoriza; con confirmación) y, para quien autoriza, «Revisar la solicitud» (la cola).
//  · RECHAZADA: quién, cuándo y el MOTIVO (lo que el vendedor necesita para corregir y volver a pedir).
//  · CADUCADA / RETIRADA / AUTORIZADA: una línea con quién y cuándo (y la nota).
// 2026-12-15 (requerimiento 2): <PaymentTermBanner> hace lo mismo con el CAMBIO DE TÉRMINO DE PAGO (`paymentTermAuthorization` y `awaitingPaymentTermAuthorization`):
// pendiente = la orden ya está solicitada pero no se despacha ni se factura (retirar: vuelve a la forma de pago del cliente; revisar: sales.payment.approve).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Can } from '../../../kernel/access'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { Chip, ConfirmDialog, toast } from '../../../kernel/ui'
import { ExpiresIn } from './AuthParts'
import { useSalesAuthMutations } from './salesAuthApi'
import { orderAuthKind, orderPaymentTermKind, type OrderAuthState } from './salesAuthRules'
import './salesAuth.css'

export interface OrderAuthorizationBannerProps {
  order: { publicId?: string; number?: string | null; awaitingAuthorization?: boolean; authorization?: OrderAuthState | null }
}

export function OrderAuthorizationBanner({ order }: OrderAuthorizationBannerProps) {
  const t = useT()
  const f = useFormat()
  const { withdraw } = useSalesAuthMutations()
  const [withdrawing, setWithdrawing] = useState(false)
  const kind = orderAuthKind(order)
  const a = order.authorization
  if (kind === 'none' || !order.publicId) return null

  if (kind === 'pending')
    return (
      <div className="sau-banner sau-b-pending" role="status" data-testid="order-auth">
        <p className="sau-line">
          <Chip tone="warn">{t('salesAuth.badge')}</Chip> {a?.expiresAtUtc && <ExpiresIn expiresAtUtc={a.expiresAtUtc} />}
        </p>
        <p className="sau-line">{t('salesAuth.order.locked')}</p>
        {a && (
          <p className="sau-line sau-muted">
            {t('salesAuth.order.requestedBy', { name: a.requestedByName ?? '—', when: f.dateTime(a.requestedAtUtc) })}
            {a.orderTotal != null && ` · ${t('salesAuth.order.total', { amount: f.money(a.orderTotal) })}`}
          </p>
        )}
        {a?.requestNote && <p className="sau-line">{t('salesAuth.order.note', { note: a.requestNote })}</p>}
        <div className="sau-acts">
          <Can perm="sales.create|orders.overdue_override">
            <button type="button" className="btn sm" onClick={() => setWithdrawing(true)}>{t('salesAuth.withdraw.button')}</button>
          </Can>
          {a?.publicId && (
            <Can perm="orders.overdue_override">
              <Link className="btn sm flow" to={`/sales-orders?tab=authorizations&request=${encodeURIComponent(a.publicId)}`}>{t('salesAuth.notice.review')}</Link>
            </Can>
          )}
        </div>
        <ConfirmDialog
          open={withdrawing}
          title={t('salesAuth.withdraw.title', { number: order.number ?? '' })}
          message={t('salesAuth.withdraw.body')}
          confirmLabel={t('salesAuth.withdraw.button')}
          onConfirm={async () => {
            await withdraw.mutateAsync({ orderPublicId: order.publicId! })
            toast.success(t('salesAuth.withdraw.done', { number: order.number ?? '' }))
            setWithdrawing(false)
          }}
          onClose={() => setWithdrawing(false)}
        />
      </div>
    )

  if (kind === 'rejected')
    return (
      <div className="sau-banner sau-b-rejected" role="alert" data-testid="order-auth">
        <p className="sau-line">
          <b>{t('salesAuth.order.rejected', { name: a?.decidedByName ?? '—', when: f.dateTime(a?.decidedAtUtc) })}</b>
        </p>
        {a?.decisionNote && <p className="sau-line">{t('salesAuth.order.reason', { note: a.decisionNote })}</p>}
        <p className="sau-line sau-muted">{t('salesAuth.order.rejectedHelp')}</p>
      </div>
    )

  const line =
    kind === 'expired'
      ? t('salesAuth.order.expired', { when: f.dateTime(a?.expiresAtUtc) })
      : kind === 'withdrawn'
        ? t('salesAuth.order.withdrawn', { when: f.dateTime(a?.decidedAtUtc) })
        : t('salesAuth.order.approved', { name: a?.decidedByName ?? '—', when: f.dateTime(a?.decidedAtUtc) })
  return (
    <div className={`sau-banner ${kind === 'approved' ? 'sau-b-approved' : 'sau-b-info'}`} role="status" data-testid="order-auth">
      <p className="sau-line">{line}</p>
      {a?.decisionNote && <p className="sau-line sau-muted">{t('salesAuth.order.decisionNote', { note: a.decisionNote })}</p>}
      {kind === 'expired' && <p className="sau-line sau-muted">{t('salesAuth.order.expiredHelp')}</p>}
    </div>
  )
}

export interface PaymentTermBannerProps {
  order: { publicId?: string; number?: string | null; awaitingPaymentTermAuthorization?: boolean; paymentTermAuthorization?: OrderAuthState | null }
}

/** 2026-12-15 — el cambio de término de pago en la ficha de la orden: pendiente (con retirar y revisar), rechazado (con el motivo), caducado, retirado o aprobado. */
export function PaymentTermBanner({ order }: PaymentTermBannerProps) {
  const t = useT()
  const f = useFormat()
  const { withdraw } = useSalesAuthMutations()
  const [withdrawing, setWithdrawing] = useState(false)
  const kind = orderPaymentTermKind(order)
  const a = order.paymentTermAuthorization
  if (kind === 'none' || !order.publicId) return null
  const term = a?.requestedPaymentLabel || a?.paymentTerm || a?.paymentMethod || '—'
  const client = a?.clientPaymentLabel || '—'

  if (kind === 'pending')
    return (
      <div className="sau-banner sau-b-pending" role="status" data-testid="order-term-auth">
        <p className="sau-line">
          <Chip tone="warn">{t('salesAuth.term.badge')}</Chip> {a?.expiresAtUtc && <ExpiresIn expiresAtUtc={a.expiresAtUtc} />}
        </p>
        <p className="sau-line">{t('salesAuth.term.pending', { term, client })}</p>
        {a && <p className="sau-line sau-muted">{t('salesAuth.order.requestedBy', { name: a.requestedByName ?? '—', when: f.dateTime(a.requestedAtUtc) })}</p>}
        {a?.requestNote && <p className="sau-line">{t('salesAuth.term.reasonLine', { note: a.requestNote })}</p>}
        <div className="sau-acts">
          <Can perm="sales.create|sales.payment.approve">
            <button type="button" className="btn sm" onClick={() => setWithdrawing(true)}>{t('salesAuth.withdraw.button')}</button>
          </Can>
          {a?.publicId && (
            <Can perm="sales.payment.approve">
              <Link className="btn sm flow" to={`/sales-orders?tab=authorizations&request=${encodeURIComponent(a.publicId)}`}>{t('salesAuth.notice.review')}</Link>
            </Can>
          )}
        </div>
        <ConfirmDialog
          open={withdrawing}
          title={t('salesAuth.withdraw.title', { number: order.number ?? '' })}
          message={t('salesAuth.term.withdrawBody')}
          confirmLabel={t('salesAuth.withdraw.button')}
          onConfirm={async () => {
            await withdraw.mutateAsync({ orderPublicId: order.publicId!, kind: 'PAYMENT_TERM' })
            toast.success(t('salesAuth.withdraw.done', { number: order.number ?? '' }))
            setWithdrawing(false)
          }}
          onClose={() => setWithdrawing(false)}
        />
      </div>
    )

  if (kind === 'rejected')
    return (
      <div className="sau-banner sau-b-rejected" role="alert" data-testid="order-term-auth">
        <p className="sau-line">
          <b>{t('salesAuth.term.rejected', { term, name: a?.decidedByName ?? '—', when: f.dateTime(a?.decidedAtUtc) })}</b>
        </p>
        {a?.decisionNote && <p className="sau-line">{t('salesAuth.order.reason', { note: a.decisionNote })}</p>}
        <p className="sau-line sau-muted">{t('salesAuth.term.backToClient', { client })}</p>
      </div>
    )

  const line =
    kind === 'expired'
      ? t('salesAuth.term.expired', { term, when: f.dateTime(a?.expiresAtUtc) })
      : kind === 'withdrawn'
        ? t('salesAuth.term.withdrawn', { term, when: f.dateTime(a?.decidedAtUtc) })
        : t('salesAuth.term.approvedLine', { term, name: a?.decidedByName ?? '—', when: f.dateTime(a?.decidedAtUtc) })
  return (
    <div className={`sau-banner ${kind === 'approved' ? 'sau-b-approved' : 'sau-b-info'}`} role="status" data-testid="order-term-auth">
      <p className="sau-line">{line}</p>
      {a?.decisionNote && <p className="sau-line sau-muted">{t('salesAuth.order.decisionNote', { note: a.decisionNote })}</p>}
      {(kind === 'expired' || kind === 'withdrawn') && <p className="sau-line sau-muted">{t('salesAuth.term.backToClient', { client })}</p>}
    </div>
  )
}
