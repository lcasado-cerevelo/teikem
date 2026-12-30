// 2026-12-30 — lo que la ventana de firma ofrece a las piezas de la orden (ver EditSignatureProvider).
import { createContext, useContext } from 'react'
import type { OtherSellerOrder } from './editSignatureRules'

export interface EditSignatureApi {
  /** Antes de editar: true si es la suya o ya está firmada; si falta la firma abre la ventana y resuelve true al firmar, false al cancelar. */
  ensure: (order: OtherSellerOrder | null | undefined) => Promise<boolean>
  /** Hasta cuándo vale la firma hecha en esta pantalla para esa orden (la orden trae la suya en `editSignatureValidUntilUtc`). */
  signedUntil: (orderPublicId: string | undefined) => string | null
}

/** Sin proveedor no se pide por adelantado: queda el 403 del servidor. */
export const EditSignatureContext = createContext<EditSignatureApi>({ ensure: async () => true, signedUntil: () => null })

export function useEditSignature(): EditSignatureApi {
  return useContext(EditSignatureContext)
}
