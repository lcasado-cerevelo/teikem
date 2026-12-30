// 2026-12-30 — la firma DIBUJADA de quien autoriza el pedido, igual en el pedido guiado y en el formulario clásico: los trazos en pantalla, si la orden ya tiene una
// guardada y subirla (PNG, con el nombre) o quitarla al guardar. Solo viaja si se tocó.
import { useState } from 'react'
import { hasInk, signatureToPng, type SignatureStroke } from '../../../kernel/ui'
import type { SalesOrderDto } from '../salesApi'
import { useWizardMutations } from './wizardApi'

export function useDrawnSignature(saved: SalesOrderDto | null) {
  const { signature, removeSignature } = useWizardMutations()
  const [strokes, setStrokes] = useState<SignatureStroke[]>([])
  const [dirty, setDirty] = useState(false)
  const stored = Boolean(saved?.terms?.signatureFilePublicId)
  const drawn = hasInk(strokes)
  return {
    strokes,
    draw: (next: SignatureStroke[]) => {
      setStrokes(next)
      setDirty(true)
    },
    /** La orden ya tiene una firma subida (y no se ha vuelto a dibujar). */
    hasSaved: stored && !dirty,
    /** Hay firma: dibujada ahora o ya guardada. */
    present: drawn || (stored && !dirty),
    busy: signature.isPending || removeSignature.isPending,
    /** Deja en el servidor lo que se ve; null si no había nada que cambiar. */
    sync: async (orderPublicId: string, authorizedByName: string): Promise<SalesOrderDto | null> => {
      if (!dirty) return null
      let dto: SalesOrderDto | null = null
      if (drawn) dto = await signature.mutateAsync({ id: orderPublicId, file: await signatureToPng(strokes), authorizedByName: authorizedByName.trim() })
      else if (stored) dto = await removeSignature.mutateAsync(orderPublicId)
      setDirty(false)
      return dto
    },
    reset: () => {
      setStrokes([])
      setDirty(false)
    },
  }
}
