// Filtros de la pestaña «Órdenes» de Órdenes de venta (2026-11-09, pedido de Luis): estado de la pantalla y traducción a la consulta del API (puro).
import type { ClientFilterItem } from '../../kernel/ui/ClientSearchSelect'
import { EMPTY_RANGE, type DateRange } from '../../kernel/ui/dateRange'
import type { ProductFilterItem } from '../warehouse/pickers'
import { zoneFilterQuery } from './dispatchZoneRules'
import type { SalesDateField, SalesOrderFilters } from './salesApi'

/** Estado de los filtros de la pestaña Órdenes (lo elegido guarda su etiqueta para mostrarla sin volver a pedirla). */
export interface OrdersFilterState {
  q: string
  dateField: SalesDateField
  range: DateRange
  clients: ClientFilterItem[]
  products: ProductFilterItem[]
  statuses: string[]
  mine: boolean
  /** Lote 244: ruta de venta guardada en la orden ('' = todas, '0' = sin ruta) y vendedor ('' = todos). */
  route: string
  seller: string
  /** Lote 245: cadenas (publicId) de los clientes; vacío = todas. */
  chains: string[]
  /** Lote 263: niveles de zona (id) y zonas de despacho (id, o 'none' = sin zona); vacío = todas. */
  levels: string[]
  zones: string[]
}

export const EMPTY_ORDERS_FILTERS: OrdersFilterState = { q: '', dateField: 'REQUESTED', range: EMPTY_RANGE, clients: [], products: [], statuses: [], mine: false, route: '', seller: '', chains: [], levels: [], zones: [] }

/** ¿Hay algún filtro puesto? (para el texto de «sin resultados»). */
export function hasOrdersFilters(f: OrdersFilterState): boolean {
  return Boolean(f.q.trim() || f.range.from || f.range.to || f.clients.length || f.products.length || f.statuses.length || f.mine || f.route || f.seller || f.chains.length || f.levels.length || f.zones.length)
}

/** Lo que va al API (el texto libre ya con su pausa entre teclas). */
export function ordersApiFilters(f: OrdersFilterState, search: string): SalesOrderFilters {
  return {
    q: search,
    dateField: f.dateField,
    from: f.range.from,
    to: f.range.to,
    clientPublicIds: f.clients.map((c) => c.publicId),
    productPublicIds: f.products.map((p) => p.publicId),
    statuses: f.statuses,
    mine: f.mine,
    routeId: f.route === '' ? undefined : Number(f.route),
    sellerUserId: f.seller === '' ? undefined : Number(f.seller),
    chainPublicIds: f.chains,
    ...zoneFilterQuery(f.levels, f.zones),
  }
}
