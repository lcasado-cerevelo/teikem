// Reglas puras de «Mis pedidos» (Lote 255): las órdenes de venta del cliente en su portal.
import type { Tone } from '../../kernel/ui/ui'

/** Los estatus por los que se puede filtrar (el borrador nunca llega al portal). */
export const SALES_ORDER_FILTERS = ['', 'REQUESTED', 'PARTIAL', 'SHIPPED', 'CANCELLED'] as const

/** El color del chip de estatus: despachada = bien, parcial = atención, cancelada = alerta, solicitada = informativa. */
export function salesOrderTone(status: string | null | undefined): Tone {
  switch ((status ?? '').toUpperCase()) {
    case 'SHIPPED':
      return 'ok'
    case 'PARTIAL':
      return 'warn'
    case 'CANCELLED':
      return 'danger'
    default:
      return 'info'
  }
}
