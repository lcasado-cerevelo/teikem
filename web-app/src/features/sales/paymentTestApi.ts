// Lote 260 — SOLO PARA PRUEBAS: las formas de pago que el catálogo del pedido devuelve para un cliente NET30 (como el humo del lote 260); no lo importa ninguna pantalla.
import type { PaymentCatalogInput } from './paymentChoice'

const opt = (method: string, methodLabel: string, term: string | null, termLabel: string | null, isLooser = false, isPrefill = false) => ({ method, methodLabel, term, termLabel, isLooser, isPrefill })

/** De más estricta a más flexible: la lista completa con `isLooser` (Lote 271: todas menos NET30 son DISTINTAS de la del cliente NET30 y exigen el permiso). */
export const NET30_OPTIONS = [
  opt('COD_CHECK', 'Contra entrega con cheque', null, null, true),
  opt('COD_CASH', 'Contra entrega en efectivo', null, null, true),
  opt('COD_ACH', 'Contra entrega por ACH', null, null, true),
  opt('CREDIT', 'Crédito', 'NET15', 'Neto 15', true),
  opt('CREDIT', 'Crédito', 'NET20', 'Neto 20', true),
  opt('CREDIT', 'Crédito', 'NET30', 'Neto 30', false, true),
  opt('CREDIT', 'Crédito', 'NET45', 'Neto 45', true),
  opt('CREDIT', 'Crédito', 'NET60', 'Neto 60', true),
  opt('CREDIT', 'Crédito', 'PK_BY_REP', 'Cobra el representante', true),
  opt('CONSIGNMENT', 'Consignación', null, null, true),
]

/** Lo que el catálogo dice de la forma de pago de un cliente NET30, con o sin `sales.payment.loosen`. */
export function net30Catalog(canLoosen: boolean, clientPublicId = 'c-1'): PaymentCatalogInput {
  return {
    clientPublicId,
    clientPaymentTerm: 'NET30',
    clientPaymentTermLabel: 'Neto 30',
    allowedPaymentOptions: NET30_OPTIONS.filter((o) => !o.isLooser),
    paymentOptions: NET30_OPTIONS,
    canLoosenPayment: canLoosen,
  }
}
