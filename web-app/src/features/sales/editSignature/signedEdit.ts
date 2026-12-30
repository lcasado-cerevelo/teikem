// 2026-12-30 — repite una edición de la orden de otro vendedor después de firmarla, con el mismo patrón del 403 `aal2_required` del cliente del API: la pantalla
// registra su ventana de firma (`EditSignatureProvider`) y toda escritura de una orden de venta pasa por `signedEdit(id, llamada)`.
import { ApiError } from '../../../kernel/api/client'
import { EDIT_SIGNATURE_REQUIRED } from './editSignatureRules'

type SignHandler = (orderPublicId: string) => Promise<boolean>
let handler: SignHandler | null = null

/** Registra la ventana de firma; devuelve cómo quitarla. */
export function registerSignHandler(h: SignHandler): () => void {
  handler = h
  return () => {
    if (handler === h) handler = null
  }
}

/** Hace la llamada; si el servidor pide la firma, la pide y repite UNA vez. Si la persona cancela, sale el error del servidor. */
export async function signedEdit<T>(orderPublicId: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== EDIT_SIGNATURE_REQUIRED || !handler || !(await handler(orderPublicId))) throw e
    return call()
  }
}
