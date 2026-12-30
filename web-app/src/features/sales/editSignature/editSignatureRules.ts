// 2026-12-30 — la orden de otro vendedor: reglas puras. La orden dice si es de otro vendedor para quien la mira (`isOtherSellersOrder`), si esa persona puede
// editarla (`canEditOthers`, permiso sales.editothers) y hasta cuándo vale su firma (`editSignatureValidUntilUtc`). El servidor manda: esto solo decide qué pintar.
import { parseApiDate } from '../../../kernel/api/dates'

/** 403: tiene el permiso, pero falta firmar ESA orden con su contraseña (se abre la firma y se repite la acción). */
export const EDIT_SIGNATURE_REQUIRED = 'edit_signature_required'

export interface OtherSellerOrder {
  publicId?: string
  number?: string | null
  sellerName?: string | null
  /** El vendedor es la propuesta de la ruta del cliente, no el de la orden. */
  sellerProposed?: boolean
  /** Quien la solicitó; en un borrador, quien lo creó. */
  requestedByName?: string | null
  isOtherSellersOrder?: boolean
  canEditOthers?: boolean
  editSignatureValidUntilUtc?: string | null
}

/** OWN = la suya (o de nadie): como siempre. BLOCKED = de otro y no puede editarla. SIGN = de otro, y la edita firmando con su contraseña. */
export type EditAccess = 'OWN' | 'BLOCKED' | 'SIGN'

export function editAccess(order: OtherSellerOrder | null | undefined): EditAccess {
  if (!order?.isOtherSellersOrder) return 'OWN'
  return order.canEditOthers ? 'SIGN' : 'BLOCKED'
}

const ms = (v: string | null | undefined) => (v ? (parseApiDate(v)?.getTime() ?? 0) : 0)

/** La firma vigente a esta hora: la de la orden o la que se acaba de hacer en esta pantalla (la que venza más tarde); null = no hay o ya venció. */
export function validSignature(fromOrder: string | null | undefined, justSigned: string | null | undefined, nowMs: number): string | null {
  const latest = ms(justSigned) > ms(fromOrder) ? justSigned : fromOrder
  return latest && ms(latest) > nowMs ? latest : null
}

/** De quién es, si la orden lo dice: su vendedor o, sin vendedor asignado, quien la solicitó o creó. */
export function ownerName(order: OtherSellerOrder): string | null {
  return (order.sellerProposed ? null : order.sellerName) || order.requestedByName || null
}
