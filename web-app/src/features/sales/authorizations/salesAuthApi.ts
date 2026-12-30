// Lote 258 — datos de la autorización de ventas a clientes con facturas vencidas (módulo SALES_ORDERS), todo por el cliente generado:
//  · pedir y retirar la autorización de una orden en borrador (`POST /sales-orders/{id}/request-authorization[/withdraw]`, sales.create);
//  · la cola «Pendientes de autorización» paginada por el servidor y su detalle (orders.overdue_override; el vendedor ve las suyas con sales.create y `mine=true`);
//  · autorizar (la orden se solicita sola) y rechazar (orders.overdue_override);
//  · las promesas de pago de un cliente (`/clients/{id}/overdue-authorizations`; verlas también con sales.analysis.view) y el tope de una persona (admin.users).
// Las claves de la cola y del detalle cuelgan de ['sales'] (lo que cambia una orden las vuelve a pedir); cualquier cambio invalida además el resumen de cuentas por
// cobrar del cliente (lleva la promesa vigente) y la pestaña Morosidad.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../../kernel/api/client'
import { arKeys } from '../../salesAnalysis/receivablesApi'
import { CLIENT_RECEIVABLE } from '../overdue/overdueApi'
import { signedEdit } from '../editSignature/signedEdit'
import { salesKeys } from '../salesApi'
import type { SalesAuthApproveRequest } from './salesAuthRules'

export type QueueQuery = { status?: string; mine?: boolean; q?: string; kind?: string }

export const authKeys = {
  all: ['sales', 'auth'] as const,
  queue: (q: QueueQuery, skip: number, take: number) => ['sales', 'auth', 'queue', q, skip, take] as const,
  one: (id: string) => ['sales', 'auth', 'one', id] as const,
  promisesAll: ['/api/v1/clients/overdue-authorizations'] as const,
  promises: (clientPublicId: string) => ['/api/v1/clients/overdue-authorizations', clientPublicId] as const,
  limit: (userId: number) => ['/api/v1/users/overdue-auth-limit', userId] as const,
}

/** Lo que cambia con cualquier decisión: órdenes y cola (todo 'sales'), promesas, el resumen del cliente y la Morosidad. */
function useInvalidateAuth() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: salesKeys.all }),
      qc.invalidateQueries({ queryKey: authKeys.promisesAll }),
      qc.invalidateQueries({ queryKey: [CLIENT_RECEIVABLE] }),
      qc.invalidateQueries({ queryKey: arKeys.all }),
    ])
}

// ---------------------------------------------------------------- la cola y el detalle

export function fetchAuthQueue(q: QueueQuery, skip: number, take: number) {
  return unwrap(api.GET('/api/v1/sales-orders/authorizations', { params: { query: { ...q, skip, take } } }))
}

export function useAuthQueue(q: QueueQuery, skip: number, take: number, enabled = true) {
  return useQuery({
    queryKey: authKeys.queue(q, skip, take),
    queryFn: () => fetchAuthQueue(q, skip, take),
    placeholderData: keepPreviousData,
    enabled,
    meta: { handleAccessDenied: false },
  })
}

/** Lector de páginas de la cola (exportar y ordenar TODO lo filtrado con `exportRows`). */
export function authQueuePageReader(q: QueueQuery) {
  return (skip: number, take: number) => fetchAuthQueue(q, skip, take)
}

export function useAuthRequest(requestId: string | null) {
  return useQuery({
    queryKey: authKeys.one(requestId ?? ''),
    queryFn: () => unwrap(api.GET('/api/v1/sales-orders/authorizations/{requestId}', { params: { path: { requestId: requestId ?? '' } } })),
    enabled: Boolean(requestId),
    meta: { handleAccessDenied: false },
  })
}

// ---------------------------------------------------------------- pedir, retirar, autorizar, rechazar

export function useSalesAuthMutations() {
  const invalidate = useInvalidateAuth()
  return {
    request: useMutation({
      mutationFn: (v: { orderPublicId: string; note?: string }) =>
        signedEdit(v.orderPublicId, () => unwrap(api.POST('/api/v1/sales-orders/{publicId}/request-authorization', { params: { path: { publicId: v.orderPublicId } }, body: { note: v.note || undefined } }))),
      onSettled: () => void invalidate(),
    }),
    // 2026-12-15: kind = PAYMENT_TERM retira la del cambio de término de pago (la orden vuelve a la forma de pago del cliente); sin kind, la del vencido
    withdraw: useMutation({
      mutationFn: (v: { orderPublicId: string; note?: string; kind?: 'OVERDUE' | 'PAYMENT_TERM' }) =>
        unwrap(
          api.POST('/api/v1/sales-orders/{publicId}/request-authorization/withdraw', {
            params: { path: { publicId: v.orderPublicId }, query: v.kind ? { kind: v.kind } : {} },
            body: { note: v.note || undefined },
          }),
        ),
      onSettled: () => void invalidate(),
    }),
    approve: useMutation({
      mutationFn: (v: { requestId: string; body: SalesAuthApproveRequest }) =>
        unwrap(api.POST('/api/v1/sales-orders/authorizations/{requestId}/approve', { params: { path: { requestId: v.requestId } }, body: v.body })),
      onSettled: () => void invalidate(),
    }),
    reject: useMutation({
      mutationFn: (v: { requestId: string; note: string }) =>
        unwrap(api.POST('/api/v1/sales-orders/authorizations/{requestId}/reject', { params: { path: { requestId: v.requestId } }, body: { note: v.note } })),
      onSettled: () => void invalidate(),
    }),
  }
}

// ---------------------------------------------------------------- promesas de pago

export function useClientPromises(clientPublicId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: authKeys.promises(clientPublicId ?? ''),
    queryFn: () => unwrap(api.GET('/api/v1/clients/{publicId}/overdue-authorizations', { params: { path: { publicId: clientPublicId ?? '' } } })),
    enabled: enabled && Boolean(clientPublicId),
    meta: { handleAccessDenied: false },
  })
}

export function usePromiseMutations() {
  const invalidate = useInvalidateAuth()
  return {
    grant: useMutation({
      mutationFn: (v: { clientPublicId: string; body: { validUntil: string; maxAmount: number; note?: string } }) =>
        unwrap(api.POST('/api/v1/clients/{publicId}/overdue-authorizations', { params: { path: { publicId: v.clientPublicId } }, body: v.body })),
      onSettled: () => void invalidate(),
    }),
    revoke: useMutation({
      mutationFn: (v: { clientPublicId: string; authorizationId: string; note?: string }) =>
        unwrap(
          api.POST('/api/v1/clients/{publicId}/overdue-authorizations/{authorizationId}/revoke', {
            params: { path: { publicId: v.clientPublicId, authorizationId: v.authorizationId } },
            body: { note: v.note || undefined },
          }),
        ),
      onSettled: () => void invalidate(),
    }),
  }
}

// ---------------------------------------------------------------- tope de una persona

export function useUserAuthLimit(userId: number | null | undefined, enabled = true) {
  return useQuery({
    queryKey: authKeys.limit(userId ?? 0),
    queryFn: () => unwrap(api.GET('/api/v1/users/{userId}/overdue-auth-limit', { params: { path: { userId: userId ?? 0 } } })),
    enabled: enabled && Boolean(userId),
    meta: { handleAccessDenied: false },
  })
}

export function useUserAuthLimitMutations() {
  const qc = useQueryClient()
  const refresh = (userId: number) => Promise.all([qc.invalidateQueries({ queryKey: authKeys.limit(userId) }), qc.invalidateQueries({ queryKey: authKeys.all })])
  return {
    set: useMutation({
      mutationFn: (v: { userId: number; maxAmount: number }) =>
        unwrap(api.PUT('/api/v1/users/{userId}/overdue-auth-limit', { params: { path: { userId: v.userId } }, body: { maxAmount: v.maxAmount } })),
      onSettled: (_d, _e, v) => void refresh(v.userId),
    }),
    remove: useMutation({
      mutationFn: (v: { userId: number }) => unwrap(api.DELETE('/api/v1/users/{userId}/overdue-auth-limit', { params: { path: { userId: v.userId } } })),
      onSettled: (_d, _e, v) => void refresh(v.userId),
    }),
  }
}
