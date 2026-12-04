// Qué ofrece la compañía de la sesión a este acceso (GET /portal/me → capabilities): decide qué pestañas se muestran. Una persona con un acceso en una compañía de almacén y otro en una de
// transporte ve, en cada sesión, solo lo que esa compañía ofrece. Mientras no se sabe (cargando o sin respuesta) se asume la app de siempre: transporte, sin almacén.
import { useSessionState } from '../kernel/auth/session'
import { useAsync } from '../kernel/ui/useAsync'
import { getMe, type PortalCapabilitiesDto } from './portalApi'

export interface Offer {
  /** Inicio y Órdenes (transporte). */
  transport: boolean
  /** Existencias, productos, movimientos y valor (almacén). */
  warehouse: boolean
  canSeeValue: boolean
  /** Lote 156: lo que este cliente puede crear desde su portal (lo enciende la compañía por cliente). */
  canCreateProducts: boolean
  canCreateArrivals: boolean
  canCreateExits: boolean
  /** Lote 255: la compañía tiene órdenes de venta: aparece «Mis pedidos». */
  salesOrders: boolean
  companyName: string
  known: boolean
}

export const DEFAULT_OFFER: Offer = { transport: true, warehouse: false, canSeeValue: false, canCreateProducts: false, canCreateArrivals: false, canCreateExits: false, salesOrders: false, companyName: '', known: false }

export function offerOf(caps: PortalCapabilitiesDto | null | undefined): Offer {
  if (!caps) return DEFAULT_OFFER
  return { transport: !!caps.transport, warehouse: !!caps.warehouse, canSeeValue: !!caps.canSeeValue, canCreateProducts: !!caps.canCreateProducts, canCreateArrivals: !!caps.canCreateArrivals, canCreateExits: !!caps.canCreateExits, salesOrders: !!caps.salesOrders, companyName: caps.companyName ?? '', known: true }
}

/** Qué pestañas lleva la barra: el consignatario solo Envíos/Avisos/Mensajes/Ajustes; el cliente, Inicio y Órdenes con transporte y Almacén con almacén y «Mis pedidos» con órdenes de venta (de cualquier compañía). */
export function visibleTabs(offer: Offer, consignee: boolean): { home: boolean; orders: boolean; warehouse: boolean; salesOrders: boolean } {
  if (consignee) return { home: false, orders: true, warehouse: false, salesOrders: false }
  return { home: offer.transport, orders: offer.transport, warehouse: offer.warehouse, salesOrders: offer.salesOrders }
}

/** La pestaña a la que se entra: Inicio con transporte; si no, Almacén; y sin ninguno de los dos, «Mis pedidos» si hay órdenes de venta. */
export function landingTab(offer: Offer): 'home' | 'warehouse' | 'sales-orders' {
  if (offer.transport) return 'home'
  if (offer.warehouse) return 'warehouse'
  return offer.salesOrders ? 'sales-orders' : 'home'
}

export function useOffer(): Offer {
  const { session } = useSessionState()
  // cambiar de acceso emite otro par de tokens: se vuelve a preguntar qué ofrece esa compañía
  const me = useAsync(getMe, [session?.refreshToken])
  return me.data ? offerOf(me.data.capabilities) : DEFAULT_OFFER
}
