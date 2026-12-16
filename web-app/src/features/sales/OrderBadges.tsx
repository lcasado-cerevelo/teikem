// Lote 222: distintivos de una orden de venta (urgente, entrega/recogido, forma de pago que cambió, consignación, espera aprobación). Los usan la lista y la ficha.
// Lote 260: «Pago más flexible» (paymentLoosened) junto a «Cambió la forma de pago», con el motivo en el título si se conoce.
import { useT } from '../../kernel/i18n'
import { Chip } from '../../kernel/ui'

export interface OrderBadgeInfo {
  isUrgent?: boolean
  deliveryMode?: string | null
  paymentChanged?: boolean
  isConsignment?: boolean
  awaitingClientApproval?: boolean
  /** Lote 249: orden interna de adición (cuelga de otra) y modificación pendiente de segunda aprobación. */
  isAddition?: boolean
  hasPendingChange?: boolean
  /** Lote 258: la orden espera autorización por facturas vencidas (borrador bloqueado para editar). */
  awaitingAuthorization?: boolean
  /** 2026-12-15: la orden espera la autorización del cambio de término de pago (solicitada, pero no se despacha ni se factura). */
  awaitingPaymentTermAuthorization?: boolean
  /** Lote 260: la forma de pago se aflojó (más flexible que la del cliente, con el permiso y un motivo) y el motivo, si se conoce (la ficha lo trae; la lista no). */
  paymentLoosened?: boolean
  paymentChangeNote?: string | null
  /** 2026-12-15 (requerimiento 9): la orden tiene líneas por confirmar (el cliente todavía tiene que confirmar parte del pedido). */
  hasPendingConfirm?: boolean
}

/** `showDelivery`: la lista solo pinta Entrega/Recogido cuando el servidor lo fijó (deliveryMode no nulo). */
export function OrderBadges({ info }: { info: OrderBadgeInfo }) {
  const t = useT()
  const mode = info.deliveryMode === 'PICKUP' || info.deliveryMode === 'DELIVERY' ? info.deliveryMode : null
  if (!info.isUrgent && !mode && !info.paymentChanged && !info.paymentLoosened && !info.isConsignment && !info.awaitingClientApproval && !info.isAddition && !info.hasPendingChange && !info.awaitingAuthorization && !info.awaitingPaymentTermAuthorization && !info.hasPendingConfirm) return null
  return (
    <span className="sales-badges">
      {info.isUrgent && <Chip tone="fail">{t('sales.badge.urgent')}</Chip>}
      {info.hasPendingConfirm && <Chip tone="warn" title={t('salesPending.badgeHelp')}>{t('salesPending.badge')}</Chip>}
      {info.awaitingAuthorization && <Chip tone="warn" title={t('salesAuth.badgeHelp')}>{t('salesAuth.badge')}</Chip>}
      {info.awaitingPaymentTermAuthorization && <Chip tone="warn" title={t('salesAuth.term.badgeHelp')}>{t('salesAuth.term.badge')}</Chip>}
      {info.isAddition && <Chip tone="cap" title={t('salesChanges.badge.additionHelp')}>{t('salesChanges.badge.addition')}</Chip>}
      {info.hasPendingChange && <Chip tone="warn" title={t('salesChanges.badge.pendingHelp')}>{t('salesChanges.badge.pending')}</Chip>}
      {info.awaitingClientApproval && <Chip tone="warn" title={t('sales.badge.awaitingHelp')}>{t('sales.badge.awaiting')}</Chip>}
      {mode && <Chip tone={mode === 'PICKUP' ? 'cap' : 'route'}>{t(mode === 'PICKUP' ? 'sales.badge.pickup' : 'sales.badge.delivery')}</Chip>}
      {info.isConsignment && <Chip tone="cod">{t('sales.badge.consignment')}</Chip>}
      {info.paymentChanged && <Chip tone="warn" title={t('sales.badge.paymentChangedHelp')}>{t('sales.badge.paymentChanged')}</Chip>}
      {info.paymentLoosened && (
        <Chip tone="fail" title={info.paymentChangeNote ? t('salesPayment.badgeHelpNote', { note: info.paymentChangeNote }) : t('salesPayment.badgeHelp')}>{t('salesPayment.badge')}</Chip>
      )}
    </span>
  )
}
