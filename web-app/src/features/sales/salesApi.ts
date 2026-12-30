// Datos de «Órdenes de venta» (Lote 60; módulo SALES_ORDERS): lista, ficha, borrador, solicitar (con la comprobación de disponibilidad y crédito), cancelar y los backorders (ver, surtir, cerrar con faltante).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../kernel/api/client'
import type { components, paths } from '../../kernel/api/schema'
import { signedEdit } from './editSignature/signedEdit'

type Schemas = components['schemas']
export type SalesOrderDto = Schemas['SalesOrderDto']
export type SalesOrderListItemDto = Schemas['SalesOrderListItemDto']
export type SalesOrderLineDto = Schemas['SalesOrderLineDto']
export type SalesOrderRequest = Schemas['SalesOrderRequest']
export type SalesOrderLineRequest = Schemas['SalesOrderLineRequest']
export type SalesAvailabilityDto = Schemas['SalesAvailabilityDto']
export type SalesBackorderLineDto = Schemas['SalesBackorderLineDto']
export type SalesFulfillResultDto = Schemas['SalesFulfillResultDto']
export type SalesDispatchInfoDto = Schemas['SalesDispatchInfoDto']
export type SalesDispatchRequest = Schemas['SalesDispatchRequest']
export type SalesDispatchResultDto = Schemas['SalesDispatchResultDto']

/** Consulta de GET /api/v1/sales-orders (sin skip/take). */
export type SalesOrderListQuery = Omit<NonNullable<paths['/api/v1/sales-orders']['get']['parameters']['query']>, 'skip' | 'take'>

/** Qué fecha filtra el rango: la de solicitud (por omisión) o la requerida. */
export type SalesDateField = 'REQUESTED' | 'REQUIRED'

/**
 * Filtros de la lista de órdenes de venta (2026-11-09): buscador libre, rango de fechas (solicitada o requerida), varios clientes, productos y estatus,
 * y «solo los asignados a mí». Vacío = sin ese filtro.
 */
export interface SalesOrderFilters {
  q?: string
  dateField?: SalesDateField
  from?: string
  to?: string
  clientPublicIds?: readonly string[]
  productPublicIds?: readonly string[]
  statuses?: readonly string[]
  mine?: boolean
  /** Lote 244: ruta de venta (0 = sin ruta) y vendedor guardados en la orden. */
  routeId?: number
  sellerUserId?: number
  /** Lote 245: cadena ACTUAL del cliente (repetible: cualquiera de ellas). */
  chainPublicIds?: readonly string[]
  /** Lote 263: «a dónde va» (nivel o zona o sin zona: un solo filtro en el servidor). */
  zoneGroupIds?: readonly number[]
  zoneIds?: readonly number[]
  noZone?: boolean
  /** 2026-12-15 (requerimiento 9): solo las órdenes con líneas por confirmar. */
  pendingConfirm?: boolean
}

const many = (v: readonly string[] | undefined) => (v && v.length > 0 ? [...v] : undefined)

/** Arma la consulta del API: los filtros repetibles van como `status=…&status=…`, `clientPublicId=…`, `productPublicId=…`. */
export function salesOrderListQuery(f: SalesOrderFilters): SalesOrderListQuery {
  const hasRange = Boolean(f.from || f.to)
  return {
    q: f.q || undefined,
    status: many(f.statuses),
    clientPublicId: many(f.clientPublicIds),
    productPublicId: many(f.productPublicIds),
    from: f.from || undefined,
    to: f.to || undefined,
    // la fecha requerida solo viaja si hay rango (sin rango no filtra nada)
    dateField: hasRange && f.dateField === 'REQUIRED' ? 'REQUIRED' : undefined,
    assignedToMe: f.mine || undefined,
    routeId: f.routeId,
    sellerUserId: f.sellerUserId,
    chainPublicId: many(f.chainPublicIds),
    zoneGroupIds: f.zoneGroupIds && f.zoneGroupIds.length > 0 ? [...f.zoneGroupIds] : undefined,
    zoneIds: f.zoneIds && f.zoneIds.length > 0 ? [...f.zoneIds] : undefined,
    noZone: f.noZone || undefined,
    pendingConfirm: f.pendingConfirm || undefined,
  }
}

export const salesKeys = {
  all: ['sales'] as const,
  list: (query: SalesOrderListQuery, skip: number, take: number) => ['sales', '/api/v1/sales-orders', query, skip, take] as const,
  one: (id: string) => ['sales', 'one', id] as const,
  backorders: (q: string) => ['sales', '/api/v1/sales-orders/backorders', q] as const,
  /** Bajo 'sales': guardar, solicitar o despachar una orden lo vuelve a pedir (cambia lo reservado). */
  stock: ['sales', '/api/v1/sales-orders/stock'] as const,
  sellerOptions: (client: string) => ['sales', '/api/v1/sales-orders/seller-options', client] as const,
}

/**
 * Lote 235 — lo disponible al escoger productos: los almacenes activos (con el principal marcado) y lo disponible para vender por producto y almacén. Una sola
 * consulta para todo el catálogo (`stockRules.ts` saca de ahí «Disponible: N», el backorder y la nota de otros almacenes). Se refresca a los 30 s.
 */
export function useSalesStock(enabled = true) {
  return useQuery({
    queryKey: salesKeys.stock,
    queryFn: () => unwrap(api.GET('/api/v1/sales-orders/stock')),
    enabled,
    staleTime: 30_000,
    retry: false,
    meta: { handleAccessDenied: false },
  })
}

/** Lote 244 — para el campo «Vendedor» del borrador: la ruta de venta del cliente, el vendedor propuesto y las opciones (preferido y personas de la ruta). */
export function useSellerOptions(clientPublicId: string | null | undefined) {
  return useQuery({
    queryKey: salesKeys.sellerOptions(clientPublicId ?? ''),
    queryFn: () => unwrap(api.GET('/api/v1/sales-orders/seller-options', { params: { query: { client: clientPublicId ?? undefined } } })),
    enabled: Boolean(clientPublicId),
    retry: false,
    meta: { handleAccessDenied: false },
  })
}

export function useSalesOrders(filters: SalesOrderFilters, skip: number, take: number) {
  const query = salesOrderListQuery(filters)
  return useQuery({
    queryKey: salesKeys.list(query, skip, take),
    queryFn: () => unwrap(api.GET('/api/v1/sales-orders', { params: { query: { ...query, skip, take } } })),
    placeholderData: keepPreviousData,
  })
}

/** Todas las páginas del filtro actual (la exportación de la tabla y el orden de TODO lo filtrado). */
export function salesOrderPageReader(filters: SalesOrderFilters) {
  const query = salesOrderListQuery(filters)
  return (skip: number, take: number) => unwrap(api.GET('/api/v1/sales-orders', { params: { query: { ...query, skip, take } } }))
}

export function useSalesOrder(publicId: string | null) {
  return useQuery({
    queryKey: salesKeys.one(publicId ?? ''),
    queryFn: () => unwrap(api.GET('/api/v1/sales-orders/{publicId}', { params: { path: { publicId: publicId! } } })),
    enabled: publicId !== null,
  })
}

/**
 * Lote 230 — `GET /sales-orders/kits/{kitPublicId}/substitutes` (`sales.create`, módulo SALES_ORDERS): cada pieza del catálogo del kit con «no
 * sustituible» y sus sustitutos válidos (misma categoría y mismo precio). Sirve antes de guardar la línea; un 403 no saca de la pantalla.
 */
export function useKitSubstitutes(kitPublicId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ['/api/v1/sales-orders/kits/{kitPublicId}/substitutes', kitPublicId ?? ''] as const,
    queryFn: () => unwrap(api.GET('/api/v1/sales-orders/kits/{kitPublicId}/substitutes', { params: { path: { kitPublicId: kitPublicId ?? '' } } })),
    enabled: Boolean(kitPublicId) && enabled,
    staleTime: 60 * 1000,
    meta: { handleAccessDenied: false },
  })
}

export function useBackorders(q: string) {
  return useQuery({ queryKey: salesKeys.backorders(q), queryFn: () => unwrap(api.GET('/api/v1/sales-orders/backorders', { params: { query: { q: q || undefined } } })) })
}

/** 2026-12-30: las que editan la orden pasan por `signedEdit` (la de otro vendedor se firma con la contraseña y se repite la acción). */
export function useSalesMutations() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: salesKeys.all })
  return {
    create: useMutation({ mutationFn: (body: SalesOrderRequest) => unwrap(api.POST('/api/v1/sales-orders', { body })), onSettled: refresh }),
    update: useMutation({
      mutationFn: (v: { id: string; body: SalesOrderRequest }) => signedEdit(v.id, () => unwrap(api.PATCH('/api/v1/sales-orders/{publicId}', { params: { path: { publicId: v.id } }, body: v.body }))),
      onSettled: refresh,
    }),
    check: useMutation({ mutationFn: (id: string) => unwrap(api.GET('/api/v1/sales-orders/{publicId}/availability', { params: { path: { publicId: id } } })) }),
    request: useMutation({
      // Lote 257: overrideOverdue = autorizar el vencido del cliente (orders.overdue_override)
      mutationFn: (v: { id: string; allowBackorder?: boolean; overrideCredit?: boolean; overrideOverdue?: boolean }) =>
        signedEdit(v.id, () => unwrap(api.POST('/api/v1/sales-orders/{publicId}/request', { params: { path: { publicId: v.id } }, body: { allowBackorder: v.allowBackorder, overrideCredit: v.overrideCredit, overrideOverdue: v.overrideOverdue } }))),
      onSettled: refresh,
    }),
    cancel: useMutation({
      mutationFn: (v: { id: string; comment?: string }) => signedEdit(v.id, () => unwrap(api.POST('/api/v1/sales-orders/{publicId}/cancel', { params: { path: { publicId: v.id } }, body: { comment: v.comment } }))),
      onSettled: refresh,
    }),
    // Lote 239: borrar un borrador SIN productos (fue un error; no queda como «cancelada»). 409 si ya tiene productos o fue solicitada.
    remove: useMutation({
      mutationFn: (v: { id: string }) => signedEdit(v.id, () => unwrap(api.DELETE('/api/v1/sales-orders/{publicId}', { params: { path: { publicId: v.id } } }))),
      onSettled: refresh,
    }),
    fulfillLine: useMutation({
      mutationFn: (v: { id: string; lineId: number }) => unwrap(api.POST('/api/v1/sales-orders/{publicId}/lines/{lineId}/fulfill', { params: { path: { publicId: v.id, lineId: v.lineId } } })),
      onSettled: refresh,
    }),
    dispatch: useMutation({
      mutationFn: (v: { id: string; body: SalesDispatchRequest }) => unwrap(api.POST('/api/v1/sales-orders/{publicId}/dispatch', { params: { path: { publicId: v.id } }, body: v.body })),
      onSettled: refresh,
    }),
    deliver: useMutation({
      mutationFn: (v: { id: string; pickBatchPublicId: string; order: NonNullable<Schemas['SalesDeliveryRequest']['order']> }) =>
        unwrap(api.POST('/api/v1/sales-orders/{publicId}/delivery', { params: { path: { publicId: v.id } }, body: { pickBatchPublicId: v.pickBatchPublicId, order: v.order } })),
      onSettled: refresh,
    }),
    // Lote 195: asignar la orden de venta a quien la va a despachar (warehouse.manage) o tomarla (warehouse.pick)
    assign: useMutation({
      mutationFn: (v: { id: string; userId: number | null }) => unwrap(api.POST('/api/v1/sales-orders/{publicId}/assign', { params: { path: { publicId: v.id } }, body: { userId: v.userId } })),
      onSettled: refresh,
    }),
    take: useMutation({ mutationFn: (id: string) => unwrap(api.POST('/api/v1/sales-orders/{publicId}/take', { params: { path: { publicId: id } } })), onSettled: refresh }),
    fulfillAll: useMutation({ mutationFn: () => unwrap(api.POST('/api/v1/sales-orders/backorders/fulfill')), onSettled: refresh }),
    closeLine: useMutation({
      mutationFn: (v: { id: string; lineId: number; comment?: string }) =>
        unwrap(api.POST('/api/v1/sales-orders/{publicId}/lines/{lineId}/close', { params: { path: { publicId: v.id, lineId: v.lineId } }, body: { comment: v.comment } })),
      onSettled: refresh,
    }),
    // 2026-12-15 (requerimiento 9): confirmar o descartar lo «por confirmar» de una línea (quantity vacía = todo)
    confirmPending: useMutation({
      mutationFn: (v: { id: string; lineId: number; quantity?: number; allowBackorder?: boolean; overrideCredit?: boolean }) =>
        signedEdit(v.id, () => unwrap(api.POST('/api/v1/sales-orders/{publicId}/lines/{lineId}/confirm-pending', {
          params: { path: { publicId: v.id, lineId: v.lineId } },
          body: { quantity: v.quantity, allowBackorder: v.allowBackorder, overrideCredit: v.overrideCredit },
        }))),
      onSettled: refresh,
    }),
    discardPending: useMutation({
      mutationFn: (v: { id: string; lineId: number; quantity?: number; reason: string }) =>
        signedEdit(v.id, () => unwrap(api.POST('/api/v1/sales-orders/{publicId}/lines/{lineId}/discard-pending', { params: { path: { publicId: v.id, lineId: v.lineId } }, body: { quantity: v.quantity, reason: v.reason } }))),
      onSettled: refresh,
    }),
  }
}
