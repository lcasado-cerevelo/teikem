// Lote 264 — API del tablero de despacho por orden: `GET /api/v1/sales-dispatch/board` (Sale hoy / Sale después / Despachados con UN mismo filtro) y
// `POST /api/v1/sales-dispatch/documents` (contenido de los documentos DSP-##### para el PDF). Permisos: pickbatches.view + sales.view; módulos SALES_ORDERS + WMS_LOTSERIAL.
// La clave del tablero cuelga de la de recolecciones (`warehouseKeys.pickBatches`): toda escritura que refresca las recolecciones (despachar una orden, una
// recolección, deshacerla) refresca también el tablero, así las columnas se vacían a medida que se recolecta.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../../kernel/api/client'
import { fetchAllPages } from '../../../kernel/api/fetchAllPages'
import type { components, paths } from '../../../kernel/api/schema'
import { warehouseKeys } from '../api'

type Schemas = components['schemas']
export type SalesDispatchBoardDto = Schemas['SalesDispatchBoardDto']
export type BoardItem = Schemas['SalesDispatchBoardItemDto']
export type SalesDispatchDocumentDto = Schemas['SalesDispatchDocumentDto']
export type BoardQuery = NonNullable<paths['/api/v1/sales-dispatch/board']['get']['parameters']['query']>

/** Clave del tablero (colgada de la de recolecciones). */
export const dispatchBoardKey = (query: BoardQuery) => [warehouseKeys.pickBatches[0], 'dispatch-board', query] as const
/** Prefijo para refrescar el tablero completo. */
export const DISPATCH_BOARD_PREFIX = [warehouseKeys.pickBatches[0], 'dispatch-board'] as const

export function fetchDispatchBoard(query: BoardQuery): Promise<SalesDispatchBoardDto> {
  return unwrap(api.GET('/api/v1/sales-dispatch/board', { params: { query } }))
}

export function useDispatchBoard(query: BoardQuery, enabled = true) {
  return useQuery({
    queryKey: dispatchBoardKey(query),
    queryFn: () => fetchDispatchBoard(query),
    enabled,
    placeholderData: keepPreviousData,
    // sin permiso o sin módulo el tablero avisa en su lugar; no saca al usuario de «Recolección y empaque»
    meta: { handleAccessDenied: false },
  })
}

/** «Despachados» completos con el filtro (para ordenar y exportar TODO, no solo la página): de 200 en 200 (el máximo del servidor). */
export function exportDispatched(query: BoardQuery) {
  return fetchAllPages(async (skip, take) => {
    const b = await fetchDispatchBoard({ ...query, skip, take })
    return { items: b.dispatched?.items ?? [], total: b.dispatched?.total ?? 0 }
  })
}

/** Contenido de los documentos de despacho (asigna el número DSP-##### en la primera impresión y sube `printCount`). 1 a 100 órdenes por llamada (más: en tandas, `printBatches`). */
export function fetchDispatchDocuments(orderPublicIds: readonly string[]): Promise<SalesDispatchDocumentDto[]> {
  return unwrap(api.POST('/api/v1/sales-dispatch/documents', { body: { orderPublicIds: [...orderPublicIds] } }))
}
