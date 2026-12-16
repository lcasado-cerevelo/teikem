// 2026-12-15 (requerimiento 14) — lecturas de la frecuencia de compra (cliente generado): por cliente (`/clients/{id}/purchase-frequency`, sales.view o el
// Análisis de ventas), el listado de Análisis de ventas (`GET /sales-analysis/purchase-frequency`) y por lote (`POST`, varios clientes a la vez). Las claves
// cuelgan de `[SA]`: toda escritura del análisis las invalida también.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../kernel/api/client'
import { SA } from './salesAnalysisApi'
import type { FrequencyMonths } from './purchaseFrequencyRules'

export const frequencyKeys = {
  client: (publicId: string, months: number) => [SA, 'purchase-frequency', 'client', publicId, months] as const,
  list: (months: number, routeId: string) => [SA, 'purchase-frequency', 'list', months, routeId] as const,
}

/** La frecuencia de un cliente en la ventana pedida. */
export function useClientPurchaseFrequency(publicId: string | null | undefined, months: FrequencyMonths, enabled = true) {
  return useQuery({
    queryKey: frequencyKeys.client(publicId ?? '', months),
    queryFn: () => unwrap(api.GET('/api/v1/clients/{publicId}/purchase-frequency', { params: { path: { publicId: publicId ?? '' }, query: { months } } })),
    enabled: enabled && !!publicId,
    placeholderData: keepPreviousData,
    retry: false,
    meta: { handleAccessDenied: false },
  })
}

/** El listado de Análisis de ventas (clientes con compras; `routeId` '' = todas las rutas). */
export function usePurchaseFrequencyList(months: FrequencyMonths, routeId: string) {
  return useQuery({
    queryKey: frequencyKeys.list(months, routeId),
    queryFn: () =>
      unwrap(api.GET('/api/v1/sales-analysis/purchase-frequency', { params: { query: { months, salesRouteId: routeId ? Number(routeId) : undefined } } })),
    placeholderData: keepPreviousData,
  })
}

/** Varios clientes a la vez por su PublicId (1 a 500): para el informe diario de visitas. */
export function fetchPurchaseFrequencyBatch(clientIds: readonly string[], months: FrequencyMonths) {
  return unwrap(api.POST('/api/v1/sales-analysis/purchase-frequency', { body: { clientIds: [...clientIds], months } }))
}
