// Lote 257 — resumen de cuentas por cobrar de un cliente (`GET /api/v1/clients/{publicId}/receivable`, clients.read o sales.view, módulo SALES_ORDERS): lo usan el
// asistente de la orden de venta (aviso de vencido al escoger el cliente), la ventana de la orden y la ficha del cliente. Un 403/404 no saca de la pantalla.
import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../../kernel/api/client'

/** Raíz de la clave: importar o enlazar en Morosidad la invalida (la foto cambió). */
export const CLIENT_RECEIVABLE = '/api/v1/clients/receivable'
export const clientReceivableKey = (publicId: string) => [CLIENT_RECEIVABLE, publicId] as const

export function fetchClientReceivable(publicId: string) {
  return unwrap(api.GET('/api/v1/clients/{publicId}/receivable', { params: { path: { publicId } } }))
}

export function useClientReceivable(publicId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: clientReceivableKey(publicId ?? ''),
    queryFn: () => fetchClientReceivable(publicId ?? ''),
    enabled: enabled && !!publicId,
    meta: { handleAccessDenied: false },
    staleTime: 30_000,
  })
}
