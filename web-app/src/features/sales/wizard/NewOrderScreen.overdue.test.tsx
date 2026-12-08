// Lote 257 — el pedido guiado con un cliente con facturas vencidas, sobre un API simulado: al escoger el cliente sale el aviso «Vencido $X» (y que no se podrá
// solicitar); al enviar, el 422 overdue_blocked abre el diálogo de siempre con el mensaje y, para quien tiene orders.overdue_override, «Autorizar y solicitar» reenvía
// con la misma contraseña y overrideOverdue; con WARN el pedido sale y la pantalla final lo avisa.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../../kernel/i18n/i18n'
import NewOrderScreen from './NewOrderScreen'
import { problem, recordingFormData, SELLER, type FakeApi, type FakeRequest } from './wizardTestApi'
import { WizardProviders } from './wizardTestKit'

const mock = vi.hoisted(() => ({ requests: [], route: null, forms: [] }) as FakeApi)

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const { fakeFetch } = await import('./wizardTestApi')
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch: fakeFetch(mock) }) }
})

const PASSWORD = 'Secreta1!'
const CLIENT = { id: 1, publicId: 'c-1', code: 'C0001', name: 'Farmacia Central', status: 'ACTIVE', isActive: true, paymentTerm: 'NET30', requireOrderSignature: false, physicalAddress: { publicId: 'l-phys', line1: 'Calle Sol 12', city: 'Bayamón', isActive: true } }
const CATALOG = { clientPublicId: 'c-1', brands: [{ brand: 'Ammex', offers: [], products: [{ productPublicId: 'p-1', sku: '52800', name: 'Guantes de nitrilo', price: 6.25, priceSource: 'CLIENT_LIST', isKit: false }] }] }
const MESSAGE = 'El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).'
const server = vi.hoisted(() => ({ order: null as Record<string, unknown> | null, decision: 'BLOCK' as 'BLOCK' | 'WARN', canOverride: true }))

function route(r: FakeRequest): Response | unknown | undefined {
  const { method: m, path: p } = r
  if (m === 'GET' && p === '/api/v1/clients') return [CLIENT, { ...CLIENT, publicId: 'c-2', code: 'C0002', name: 'Otra farmacia' }]
  if (m === 'GET' && p === '/api/v1/clients/c-1') return CLIENT
  if (m === 'GET' && p === '/api/v1/clients/c-1/receivable')
    return {
      clientPublicId: 'c-1', snapshot: { hasData: true, cutoffDate: '2026-12-01', stale: false }, overdue: 350, oldestOverdueDays: 75,
      guard: { decision: server.decision, overdueCounted: 330, oldestOverdueDays: 75, stale: false, message: MESSAGE, canOverride: server.canOverride },
    }
  if (m === 'GET' && p === '/api/v1/sales-orders/catalog') return CATALOG
  if ((m === 'POST' && p === '/api/v1/sales-orders') || (m === 'PATCH' && p === '/api/v1/sales-orders/o-1')) {
    const body = r.body as { lines?: { productPublicId: string; quantity: number }[] }
    const o = (server.order ??= { publicId: 'o-1', number: 'OV-00042', status: 'DRAFT', clientName: 'Farmacia Central', clientPublicId: 'c-1', lines: [], subtotal: 0, taxAmount: 0, total: 0, terms: { shippingCharge: 0 } })
    if (body.lines) o.lines = body.lines.map((l, i) => ({ id: i + 1, lineNo: i + 1, productPublicId: l.productPublicId, sku: '52800', productName: 'Guantes de nitrilo', qtyOrdered: l.quantity, unitPrice: 6.25 }))
    return o
  }
  if (m === 'GET' && p === '/api/v1/sales-orders/o-1/availability')
    return { lines: [{ lineNo: 1, sku: '52800', productName: 'Guantes de nitrilo', ordered: 2, available: 50, shortage: 0 }], hasShortage: false, credit: null, overdue: { decision: 'BLOCK', overdue: 330, oldestDays: 75, message: MESSAGE, stale: false, overridden: false } }
  if (m === 'POST' && p === '/api/v1/sales-orders/o-1/submit') {
    const b = r.body as { password: string; overrideOverdue?: boolean }
    if (b.password !== PASSWORD) return problem(400, 'Contraseña incorrecta.', 'validation', { password: ['Contraseña incorrecta.'] })
    if (server.decision === 'BLOCK' && !b.overrideOverdue) return problem(422, MESSAGE, 'overdue_blocked', { overdue: ['330.00'], oldestDays: ['75'] })
    return { ...server.order!, status: 'REQUESTED', overdue: { decision: server.decision, overdue: 330, oldestDays: 75, message: MESSAGE, stale: false, overridden: server.decision === 'BLOCK' } }
  }
  return undefined
}

const sent = (method: string, path: string) => mock.requests.filter((r) => r.method === method && r.path === path)

async function toSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole('searchbox', { name: 'Buscar cliente' }), 'farm')
  await user.click(await screen.findByRole('button', { name: /Farmacia Central/ }))
  const notice = await screen.findByTestId('overdue-notice')
  await user.click(screen.getByRole('button', { name: 'Siguiente' }))
  await user.type(await screen.findByRole('textbox', { name: 'Cantidad de 52800' }), '2')
  await user.click(screen.getByRole('button', { name: 'Siguiente' }))
  await screen.findByRole('heading', { level: 2, name: 'Entrega' })
  await user.click(screen.getByRole('button', { name: 'Siguiente' }))
  await screen.findByRole('heading', { level: 2, name: 'Autorización y envío' })
  await user.type(screen.getByRole('textbox', { name: 'Nombre de quien autoriza' }), 'Ana Ruiz')
  await user.click(screen.getByRole('button', { name: 'Enviar pedido' }))
  const dialog = await screen.findByRole('dialog', { name: 'Confirme con su contraseña' })
  await user.type(within(dialog).getByLabelText('Contraseña'), `${PASSWORD}{Enter}`)
  return notice
}

describe('NewOrderScreen — cliente con facturas vencidas', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    vi.stubGlobal('FormData', recordingFormData(mock))
    mock.requests.length = 0
    mock.forms = []
    mock.route = route
    server.order = null
    server.decision = 'BLOCK'
    server.canOverride = true
  })
  afterEach(() => vi.unstubAllGlobals())

  it('BLOCK: aviso al escoger el cliente; al enviar, el 422 abre el diálogo y «Autorizar y solicitar» reenvía con overrideOverdue', async () => {
    const user = userEvent.setup()
    render(
      <WizardProviders permissions={[...SELLER, 'orders.overdue_override']}>
        <NewOrderScreen />
      </WizardProviders>,
    )
    const notice = await toSubmit(user)
    expect(notice).toHaveTextContent('Vencido $330.00')
    expect(notice).toHaveTextContent('Con este vencido no se podrá solicitar la orden.')
    const check = await screen.findByRole('dialog', { name: 'Solicitar la orden OV-00042' })
    expect(within(check).getByTestId('overdue-blocked')).toHaveTextContent(MESSAGE)
    expect(within(check).getByRole('button', { name: 'Solicitar y reservar' })).toBeDisabled()
    await user.click(within(check).getByRole('button', { name: 'Autorizar y solicitar' }))
    await user.click(within(await screen.findByRole('dialog', { name: '¿Autorizar el vencido y solicitar la orden?' })).getByRole('button', { name: 'Autorizar y solicitar' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    expect(sent('POST', '/api/v1/sales-orders/o-1/submit').map((s) => s.body)).toEqual([
      { authMethod: 'PASSWORD', password: PASSWORD },
      { authMethod: 'PASSWORD', password: PASSWORD, overrideOverdue: true },
    ])
    expect(screen.getByTestId('overdue-warn')).toHaveTextContent('La orden se solicitó con la autorización del vencido.')
  })

  it('BLOCK sin el permiso: solo el mensaje, sin «Autorizar»', async () => {
    server.canOverride = false
    const user = userEvent.setup()
    render(
      <WizardProviders>
        <NewOrderScreen />
      </WizardProviders>,
    )
    const notice = await toSubmit(user)
    expect(notice).toHaveTextContent('Solo quien tiene el permiso')
    const check = await screen.findByRole('dialog', { name: 'Solicitar la orden OV-00042' })
    expect(within(check).getByTestId('overdue-blocked')).toHaveTextContent('La orden no se puede solicitar.')
    expect(within(check).queryByRole('button', { name: 'Autorizar y solicitar' })).not.toBeInTheDocument()
  })

  it('WARN: el pedido sale y la pantalla final avisa el vencido', async () => {
    server.decision = 'WARN'
    const user = userEvent.setup()
    render(
      <WizardProviders>
        <NewOrderScreen />
      </WizardProviders>,
    )
    const notice = await toSubmit(user)
    expect(notice).toHaveTextContent('Se avisa, pero la orden se puede solicitar.')
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('overdue-warn')).toHaveTextContent('Es solo un aviso: la orden sigue.'))
    expect(sent('POST', '/api/v1/sales-orders/o-1/submit')).toHaveLength(1)
  })
})
