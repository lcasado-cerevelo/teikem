// Ficha de una factura del portal (Lote 119): encabezado con lo pagado y el saldo, líneas y pagos recibidos; ninguna acción (solo lectura); una factura ajena o inexistente muestra el error.
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), useLocalSearchParams: () => ({ id: 'f1' }), Stack: { Screen: () => null } }))
jest.mock('../portalApi', () => ({ getInvoice: jest.fn() }))

import { render, screen, waitFor } from '@testing-library/react-native'

import { ApiError } from '../../kernel/api/problem'
import { setLang } from '../../kernel/i18n/i18n'
import { getInvoice } from '../portalApi'
import { InvoiceDetailScreen } from './InvoiceDetailScreen'

const get = getInvoice as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  setLang('es')
})

describe('InvoiceDetailScreen', () => {
  it('muestra el encabezado con lo pagado y el saldo, las líneas y los pagos recibidos', async () => {
    get.mockResolvedValue({
      publicId: 'f1', number: 'FAC-00001', status: 'ISSUED', statusLabel: 'Emitida', issueDate: '2026-10-01', dueDate: '2026-10-31', currency: 'USD', subtotal: 100, taxAmount: 10, total: 110, paid: 30, credited: 0, balance: 80,
      lines: [{ description: 'Entregas de octubre', quantity: 2, unitAmount: 50, lineSubtotal: 100, taxAmount: 10, orderNumber: 'ORD-00007' }],
      payments: [{ date: '2026-10-05', amount: 30, methodLabel: 'Efectivo', reference: 'R-1' }],
    })
    await render(<InvoiceDetailScreen />)
    await waitFor(() => expect(get).toHaveBeenCalledWith('f1'))
    expect(await screen.findByText('Entregas de octubre', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.getByText('Pagos recibidos')).toBeTruthy()
    expect(screen.getByText(/Efectivo/)).toBeTruthy()
    expect(screen.getByText(/envío ORD-00007/)).toBeTruthy()
    expect(screen.queryByText(/Pagar|Marcar/i)).toBeNull()                // ninguna acción: solo lectura
    expect(get).toHaveBeenCalledWith('f1')
  })

  it('O26: con descuento por paquete, el renglón muestra precio por unidad, importe, descuento y neto, y el encabezado el total del descuento (a 2 decimales)', async () => {
    get.mockResolvedValue({
      publicId: 'f1', number: 'FAC-00002', status: 'ISSUED', statusLabel: 'Emitida', issueDate: '2026-12-30', dueDate: null, currency: 'USD', subtotal: 12, discountAmount: 2, taxAmount: 1.38, total: 13.38, paid: 0, credited: 0, balance: 13.38,
      // lineSubtotal es el NETO; el descuento de la línea de factura trae 4 decimales
      lines: [{ description: 'Jeringuilla 3 ml', quantity: 7, unitAmount: 2, lineAmount: 14, discountAmount: 2.0004, lineSubtotal: 11.9996, taxAmount: 1.38, orderNumber: null }],
      payments: [],
    })
    await render(<InvoiceDetailScreen />)
    expect(await screen.findByText('Jeringuilla 3 ml', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.getByText('7 × $2.00 = $14.00')).toBeTruthy()                                  // importe, no el neto
    expect(screen.getByText('Descuento por paquete −$2.00 · Neto $12.00')).toBeTruthy()
    expect(screen.getByText('Importe')).toBeTruthy()
    expect(screen.getByText('$14.00')).toBeTruthy()
    expect(screen.getByText('Descuento por paquete')).toBeTruthy()
    expect(screen.getByText('−$2.00')).toBeTruthy()
    expect(screen.getByText('$12.00')).toBeTruthy()                                              // el subtotal ya es el neto
  })

  it('sin descuento se ve como siempre (también con un servidor que no manda lineAmount): ni «Importe» ni «Descuento por paquete»', async () => {
    get.mockResolvedValue({
      publicId: 'f1', number: 'FAC-00001', status: 'ISSUED', statusLabel: 'Emitida', issueDate: '2026-10-01', dueDate: null, currency: 'USD', subtotal: 100, discountAmount: 0, taxAmount: 10, total: 110, paid: 0, credited: 0, balance: 110,
      lines: [{ description: 'Entregas', quantity: 2, unitAmount: 50, lineSubtotal: 100, discountAmount: 0, taxAmount: 10, orderNumber: null }, { description: 'Con importe', quantity: 1, unitAmount: 5, lineAmount: 5, lineSubtotal: 5, discountAmount: 0.0004, taxAmount: 0, orderNumber: null }],
      payments: [],
    })
    await render(<InvoiceDetailScreen />)
    expect(await screen.findByText('Entregas', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.getByText('2 × $50.00 = $100.00')).toBeTruthy()
    expect(screen.getByText('1 × $5.00 = $5.00')).toBeTruthy()
    expect(screen.queryByText('Importe')).toBeNull()
    expect(screen.queryByText(/Descuento por paquete/)).toBeNull()                               // una fracción de centavo no es un descuento que mostrar
  })

  it('una factura que no existe (o de otro cliente) muestra el error', async () => {
    get.mockRejectedValue(new ApiError(404, { title: 'Factura no encontrada.' }))
    await render(<InvoiceDetailScreen />)
    await waitFor(() => expect(get).toHaveBeenCalledWith('f1'))
    expect(await screen.findByText('Factura no encontrada.', {}, { timeout: 3000 })).toBeTruthy()
  })
})
