// Qué pestañas ve el cliente según lo que ofrece la compañía de la sesión.
jest.mock('../kernel/auth/session', () => ({ useSessionState: () => ({ session: null }) }))
jest.mock('./portalApi', () => ({ getMe: jest.fn() }))

import { DEFAULT_OFFER, landingTab, offerOf, visibleTabs } from './capabilities'

const caps = (o: Partial<{ warehouse: boolean; transport: boolean; canSeeValue: boolean; salesOrders: boolean }>) =>
  offerOf({ companyName: 'Cía', warehouse: false, transport: false, canSeeValue: false, ...o })

describe('capabilities', () => {
  it('sin respuesta asume la app de siempre: transporte, sin almacén', () => {
    expect(offerOf(null)).toEqual(DEFAULT_OFFER)
    expect(visibleTabs(DEFAULT_OFFER, false)).toEqual({ home: true, orders: true, warehouse: false, salesOrders: false })
  })
  it('compañía solo de almacén: solo la pestaña Almacén y se entra por ahí', () => {
    const o = caps({ warehouse: true })
    expect(visibleTabs(o, false)).toEqual({ home: false, orders: false, warehouse: true, salesOrders: false })
    expect(landingTab(o)).toBe('warehouse')
  })
  it('compañía con ambos: todo y se entra por Inicio', () => {
    const o = caps({ warehouse: true, transport: true })
    expect(visibleTabs(o, false)).toEqual({ home: true, orders: true, warehouse: true, salesOrders: false })
    expect(landingTab(o)).toBe('home')
  })
  it('«Mis pedidos» sale con órdenes de venta, sea cual sea la compañía; el consignatario nunca lo ve', () => {
    const solo = caps({ salesOrders: true })
    expect(visibleTabs(solo, false)).toEqual({ home: false, orders: false, warehouse: false, salesOrders: true })
    expect(landingTab(solo)).toBe('sales-orders')
    expect(visibleTabs(caps({ transport: true, warehouse: true, salesOrders: true }), false).salesOrders).toBe(true)
    expect(landingTab(caps({ transport: true, salesOrders: true }))).toBe('home')
    expect(visibleTabs(caps({ salesOrders: true }), true).salesOrders).toBe(false)
    expect(visibleTabs(caps({ transport: true }), false).salesOrders).toBe(false)   // sin el módulo no hay pestaña
  })
  it('el consignatario solo ve Envíos', () => {
    expect(visibleTabs(caps({ warehouse: true, transport: true }), true)).toEqual({ home: false, orders: true, warehouse: false, salesOrders: false })
  })
  it('el valor depende del rol', () => {
    expect(caps({ warehouse: true, canSeeValue: true }).canSeeValue).toBe(true)
    expect(caps({ warehouse: true }).canSeeValue).toBe(false)
  })
})
