// 2026-12-30 — datos de la firma: qué pide (`submit-auth`: ¿también el código MFA?) y firmar la orden (`POST /{id}/edit-signature`, sales.editothers).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../../kernel/api/client'
import { salesKeys } from '../salesApi'

/** Siempre fresca al abrir la ventana; un error no la bloquea (si hacía falta el código, el servidor lo dice en `errors.mfaCode` y el campo sale). */
export function useSubmitAuth(enabled: boolean) {
  return useQuery({
    queryKey: ['/api/v1/sales-orders/submit-auth'] as const,
    queryFn: () => unwrap(api.GET('/api/v1/sales-orders/submit-auth')),
    enabled,
    gcTime: 0,
    retry: false,
    meta: { handleAccessDenied: false },
  })
}

export function useSignEdit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { orderPublicId: string; password: string; mfaCode?: string }) =>
      unwrap(api.POST('/api/v1/sales-orders/{publicId}/edit-signature', { params: { path: { publicId: v.orderPublicId } }, body: { password: v.password, mfaCode: v.mfaCode } })),
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: salesKeys.one(v.orderPublicId) }),
  })
}
