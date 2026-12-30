// «Mis pedidos» del portal (Lote 255): la lista (solo lectura), el filtro por estatus, la búsqueda, la ficha con líneas, historial y facturas, y el error de un pedido ajeno. Es/en.
const mockRouter = { push: jest.fn() }
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({ id: 'p1' }), Stack: { Screen: () => null } }))
jest.mock('../portalApi', () => ({ listSalesOrders: jest.fn(), getSalesOrder: jest.fn(), PAGE_SIZE: 20 }))

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { ApiError } from '../../kernel/api/problem'
import { setLang } from '../../kernel/i18n/i18n'
import { getSalesOrder, listSalesOrders } from '../portalApi'
import { SalesOrderDetailScreen } from './SalesOrderDetailScreen'
import { SalesOrdersScreen } from './SalesOrdersScreen'
import { salesOrderTone } from './salesOrderRules'

const list = listSalesOrders as jest.Mock
const get = getSalesOrder as jest.Mock

const ITEM = (over: object = {}) => ({ publicId: 'p1', number: 'OV-00001', status: 'REQUESTED', statusLabel: 'Solicitada', requestedDate: '2026-11-01', requiredDate: null, lineCount: 2, subtotal: 100, taxAmount: 10, shippingCharge: 0, total: 110, currency: 'USD', hasBackorder: false, ...over })

beforeEach(() => {
  jest.clearAllMocks()
  list.mockReset()
  get.mockReset()
  setLang('es')
})

describe('salesOrderTone', () => {
  it('despachada = ok, parcial = atención, cancelada = peligro y lo demás informativa', () => {
    expect(salesOrderTone('SHIPPED')).toBe('ok')
    expect(salesOrderTone('PARTIAL')).toBe('warn')
    expect(salesOrderTone('CANCELLED')).toBe('danger')
    expect(salesOrderTone('REQUESTED')).toBe('info')
    expect(salesOrderTone(null)).toBe('info')
  })
})

describe('SalesOrdersScreen', () => {
  it('lista los pedidos con su total, avisa que es solo consulta y no ofrece crear ni cancelar', async () => {
    list.mockResolvedValue({ items: [ITEM(), ITEM({ publicId: 'p2', number: 'OV-00002', status: 'SHIPPED', statusLabel: 'Despachada', lineCount: 1 })], total: 2, skip: 0, take: 20 })
    await render(<SalesOrdersScreen />)
    expect(await screen.findByText('OV-00001')).toBeTruthy()
    expect(screen.getByText('OV-00002')).toBeTruthy()
    expect(screen.getByText(/Aquí solo puede consultarlos/)).toBeTruthy()
    expect(screen.getByText(/2 líneas/)).toBeTruthy()
    expect(screen.getByText(/1 línea(?!s)/)).toBeTruthy()
    expect(screen.queryByText(/Nuevo|Cancelar|Crear/i)).toBeNull()
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ search: '', status: '', skip: 0, take: 20 }))
  })

  it('el filtro pide solo ese estatus y tocar un pedido abre su ficha', async () => {
    list.mockResolvedValue({ items: [ITEM()], total: 1, skip: 0, take: 20 })
    await render(<SalesOrdersScreen />)
    await screen.findByText('OV-00001')
    await fireEvent.press(screen.getByTestId('salesorders-filter-SHIPPED'))
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'SHIPPED', skip: 0 })))
    await fireEvent.press(await screen.findByText('OV-00001'))
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/sales-order/[id]', params: { id: 'p1' } })
  })

  it('la búsqueda pide por el texto escrito (después de una pausa)', async () => {
    list.mockResolvedValue({ items: [ITEM()], total: 1, skip: 0, take: 20 })
    await render(<SalesOrdersScreen />)
    await screen.findByText('OV-00001')
    await fireEvent.changeText(screen.getByTestId('salesorders-search'), 'MED-1')
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'MED-1' })), { timeout: 3000 })
  })

  it('sin pedidos lo dice', async () => {
    list.mockResolvedValue({ items: [], total: 0, skip: 0, take: 20 })
    await render(<SalesOrdersScreen />)
    expect(await screen.findByText('Todavía no hay pedidos.')).toBeTruthy()
  })

  it('en inglés todo sale en inglés', async () => {
    setLang('en')
    list.mockResolvedValue({ items: [ITEM()], total: 1, skip: 0, take: 20 })
    await render(<SalesOrdersScreen />)
    expect(await screen.findByText('My orders')).toBeTruthy()
    expect(screen.getByText(/You can only view them here/)).toBeTruthy()
    expect(screen.getByText(/2 lines/)).toBeTruthy()
  })
})

describe('SalesOrdersScreen (error)', () => {
  it('un error del servidor se muestra con Reintentar', async () => {
    list.mockRejectedValue(new ApiError(403, { title: "El módulo 'SALES_ORDERS' no está habilitado para esta compañía." }))
    await render(<SalesOrdersScreen />)
    expect(await screen.findByText(/no está habilitado/)).toBeTruthy()
    expect(screen.getByText('Reintentar')).toBeTruthy()
  })
})

describe('SalesOrderDetailScreen', () => {
  const DTO = {
    publicId: 'p1', number: 'OV-00001', status: 'PARTIAL', statusLabel: 'Despacho parcial', requestedDate: '2026-11-01', requiredDate: '2026-11-06', consigneeName: 'Farmacia Uno', currency: 'USD',
    subtotal: 100, taxAmount: 10, shippingCharge: 5, shippingTaxAmount: 0.5, total: 115.5, hasBackorder: true, parentNumber: null,
    lines: [{ lineNo: 1, sku: 'MED-1', productName: 'Producto MED-1', qtyOrdered: 10, qtyShipped: 4, qtyPending: 6, isClosed: false, unitPrice: 10, lineSubtotal: 100, taxAmount: 10 }],
    timeline: [{ status: 'REQUESTED', statusLabel: 'Solicitada', changedAtUtc: '2026-11-01T12:00:00Z' }, { status: 'PARTIAL', statusLabel: 'Despacho parcial', changedAtUtc: '2026-11-02T12:00:00Z' }],
    invoices: [{ publicId: 'f1', number: 'FAC-00001', status: 'ISSUED', statusLabel: 'Emitida' }],
  }

  it('muestra las líneas con lo despachado y lo que falta, los totales, el historial y la factura', async () => {
    get.mockResolvedValue(DTO)
    await render(<SalesOrderDetailScreen />)
    await waitFor(() => expect(get).toHaveBeenCalledWith('p1'))
    expect(await screen.findByText('Producto MED-1', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.getByText(/Despachado 4/)).toBeTruthy()
    expect(screen.getByText(/Por despachar 6/)).toBeTruthy()
    expect(screen.getByText('Con faltante por surtir')).toBeTruthy()
    expect(screen.getByText('Historial del pedido')).toBeTruthy()
    expect(screen.getByText('Solicitada')).toBeTruthy()
    expect(screen.getByText('Farmacia Uno')).toBeTruthy()
    expect(screen.getByText('FAC-00001')).toBeTruthy()
    expect(screen.queryByText(/Cancelar|Editar|Modificar/i)).toBeNull()        // ninguna acción: solo lectura
  })

  it('O26: con precio por paquete, el renglón muestra precio por unidad, importe, descuento por paquete y neto, y el resumen el total del descuento', async () => {
    // unidad $2.00, 3 por $5.00, 7 unidades: importe $14.00, descuento $2.00, neto $12.00 (lineSubtotal es el NETO y subtotal ya lo trae restado)
    get.mockResolvedValue({
      ...DTO, subtotal: 22, discountAmount: 2, taxAmount: 0, shippingCharge: 0, shippingTaxAmount: 0, total: 22,
      lines: [
        { lineNo: 1, sku: 'OF-1', productName: 'Jeringuilla 3 ml', qtyOrdered: 7, qtyShipped: 0, qtyPending: 7, isClosed: false, unitPrice: 2, lineAmount: 14, discountAmount: 2, lineSubtotal: 12, taxAmount: 0 },
        { lineNo: 2, sku: 'MED-1', productName: 'Producto MED-1', qtyOrdered: 1, qtyShipped: 0, qtyPending: 1, isClosed: false, unitPrice: 10, lineAmount: 10, discountAmount: 0, lineSubtotal: 10, taxAmount: 0 },
      ],
    })
    await render(<SalesOrderDetailScreen />)
    expect(await screen.findByText('Jeringuilla 3 ml', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.getByText('7 × $2.00 = $14.00')).toBeTruthy()                                  // el importe, no el neto
    expect(screen.getByText('Descuento por paquete −$2.00 · Neto $12.00')).toBeTruthy()
    expect(screen.getByText('1 × $10.00 = $10.00')).toBeTruthy()                                 // la línea sin descuento, como siempre
    expect(screen.getAllByText(/Descuento por paquete/).length).toBe(2)                          // el del renglón y el del resumen (la línea sin descuento no lo lleva)
    expect(screen.getByText('Importe')).toBeTruthy()
    expect(screen.getByText('$24.00')).toBeTruthy()                                              // importe del pedido = subtotal + descuento
    expect(screen.getByText('−$2.00')).toBeTruthy()
    expect(screen.getAllByText('$22.00').length).toBe(2)                                         // subtotal (neto) y total
  })

  it('sin descuento el pedido se ve como siempre (también con un servidor que no manda lineAmount)', async () => {
    get.mockResolvedValue(DTO)
    await render(<SalesOrderDetailScreen />)
    expect(await screen.findByText('10 × $10.00 = $100.00', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.queryByText(/Descuento por paquete/)).toBeNull()
    expect(screen.queryByText('Importe')).toBeNull()
  })

  it('en inglés: «Pack discount» y «Net»', async () => {
    setLang('en')
    get.mockResolvedValue({ ...DTO, subtotal: 12, discountAmount: 2, total: 12, lines: [{ lineNo: 1, sku: 'OF-1', productName: 'Syringe', qtyOrdered: 7, qtyShipped: 0, qtyPending: 7, isClosed: false, unitPrice: 2, lineAmount: 14, discountAmount: 2, lineSubtotal: 12, taxAmount: 0 }] })
    await render(<SalesOrderDetailScreen />)
    expect(await screen.findByText('Pack discount −$2.00 · Net $12.00', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.getByText('Amount')).toBeTruthy()
    expect(screen.getByText('Pack discount')).toBeTruthy()
  })

  it('tocar la factura abre su ficha', async () => {
    get.mockResolvedValue(DTO)
    await render(<SalesOrderDetailScreen />)
    await fireEvent.press(await screen.findByTestId('salesorder-invoice-FAC-00001', {}, { timeout: 3000 }))
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/invoice/[id]', params: { id: 'f1' } })
  })

  it('un pedido que no existe (o de otro cliente) muestra el error', async () => {
    get.mockRejectedValue(new ApiError(404, { title: 'Orden de venta no encontrada.' }))
    await render(<SalesOrderDetailScreen />)
    expect(await screen.findByText('Orden de venta no encontrada.', {}, { timeout: 3000 })).toBeTruthy()
  })
})
