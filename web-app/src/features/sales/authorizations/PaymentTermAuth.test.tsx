// 2026-12-15 (requerimiento 2 del plan de ventas y rutas) — el cambio de término de pago en la web, con el API simulado: la cola muestra el tipo «Término de pago» con
// el término pedido y el del cliente (y el filtro por tipo manda kind); el detalle de esa clase (sin el vencido de la solicitud) con «Aprobar» para quien tiene
// sales.payment.approve y «Retirar solicitud» con kind=PAYMENT_TERM para el vendedor; la ficha de la orden pendiente, rechazada y aprobada; el chip de la lista; el
// aviso de la forma de pago sin el permiso de aprobar; y las reglas puras.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../../kernel/access'
import { setLang } from '../../../kernel/i18n/i18n'
import { OrderBadges } from '../OrderBadges'
import { AuthorizationsTab } from './AuthorizationsTab'
import { PaymentTermBanner } from './OrderAuthorizationBanner'
import { authKindKey, orderPaymentTermKind, paymentTermSubmitNotice, queueQuery, DEFAULT_QUEUE_FILTERS } from './salesAuthRules'

type Call = { method: string; path: string; query: string; body: Record<string, unknown> | undefined }
const mock = vi.hoisted(() => ({ calls: [] as Call[], queue: null as unknown, detail: null as unknown }))

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.clone().text()
    const body = text ? JSON.parse(text) : undefined
    const p = url.pathname
    mock.calls.push({ method: req.method, path: p, query: url.search, body })
    if (p.endsWith('/request-authorization/withdraw')) return json({ publicId: 't1', status: 'WITHDRAWN' })
    if (p === '/api/v1/sales-orders/authorizations') return json(mock.queue)
    if (p.endsWith('/approve')) return json({ request: { publicId: 't1', status: 'APPROVED' }, order: { publicId: 'o1', number: 'OV-00010', status: 'REQUESTED' } })
    if (p.endsWith('/reject')) return json({ publicId: 't1', status: 'REJECTED' })
    if (p.startsWith('/api/v1/sales-orders/authorizations/')) return json(mock.detail)
    return json({})
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

function wrap(node: React.ReactNode, perms: string[], path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={perms} modules={['SALES_ORDERS']}>
          {node}
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString().replace('Z', '')
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString().replace('Z', '')

const TERM_ITEM = {
  publicId: 't1', kind: 'PAYMENT_TERM', status: 'PENDING', orderPublicId: 'o1', orderNumber: 'OV-00010', orderStatus: 'REQUESTED', clientPublicId: 'c1', clientCode: 'CL-1',
  clientName: 'Farmacia Alfa', orderTotal: 420, overdueAmount: 0, oldestDaysOverdue: null, requestNote: 'Cliente de 10 años', requestedByUserId: 5, requestedByName: 'Vera Vendedora',
  requestedAtUtc: ago(1), expiresAtUtc: inHours(47), isMine: false, canAuthorize: true, requiresHigherLimit: false, canWithdraw: true,
  paymentMethod: 'CREDIT', paymentTerm: 'NET60', requestedPaymentLabel: 'Crédito (60 días)', clientPaymentTerm: 'NET30', clientPaymentLabel: '30 días',
}
const DETAIL = {
  request: TERM_ITEM, receivable: { overdue: 0, aging: [], invoices: [] }, creditLimit: 5000, currentOrderTotal: 420, activeAuthorization: null, myLimit: null,
}

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.calls.length = 0
  mock.queue = { items: [TERM_ITEM], total: 1, skip: 0, take: 25, myLimit: null, canAuthorize: true, canAuthorizeOverdue: false, canApprovePaymentTerm: true }
  mock.detail = DETAIL
})

describe('la cola con el cambio de término de pago', () => {
  it('muestra el tipo, el término pedido y el del cliente; el vencido sale vacío; el filtro por tipo manda kind', async () => {
    const user = userEvent.setup()
    wrap(<AuthorizationsTab />, ['sales.view', 'sales.payment.approve'])
    const row = (await screen.findAllByText('OV-00010'))[0].closest('tr') ?? (await screen.findAllByText('OV-00010'))[0].parentElement!
    expect(within(row as HTMLElement).getByText('Término de pago')).toBeTruthy()
    expect(within(row as HTMLElement).getByText('Pide Crédito (60 días) · cliente: 30 días')).toBeTruthy()
    // quien aprueba el término (sin orders.overdue_override) no consulta solo las suyas
    expect(mock.calls.some((c) => c.path === '/api/v1/sales-orders/authorizations' && !c.query.includes('mine=true'))).toBe(true)
    await user.selectOptions(screen.getByLabelText('Tipo'), 'PAYMENT_TERM')
    await waitFor(() => expect(mock.calls.some((c) => c.query.includes('kind=PAYMENT_TERM'))).toBe(true))
  })

  it('el detalle de la clase término: pedido, del cliente, motivo y «Aprobar» manda solo la nota', async () => {
    const user = userEvent.setup()
    wrap(<AuthorizationsTab />, ['sales.view', 'sales.payment.approve'], '/?request=t1')
    const dlg = await screen.findByTestId('auth-detail')
    expect(await within(dlg).findByTestId('sau-term-requested')).toHaveProperty('textContent', 'Crédito (60 días)')
    expect(within(dlg).getByText('Cliente de 10 años')).toBeTruthy()
    expect(within(dlg).getByTestId('sau-term-help')).toBeTruthy()
    expect(within(dlg).queryByText('Su tope')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Autorizar' }))
    expect(await screen.findByText('La orden seguirá con Crédito (60 días) (el del cliente es 30 días) y ya se podrá despachar y facturar.')).toBeTruthy()
    const approveButtons = screen.getAllByRole('button', { name: 'Autorizar' })
    await user.click(approveButtons[approveButtons.length - 1])
    await waitFor(() => expect(mock.calls.some((c) => c.path.endsWith('/t1/approve'))).toBe(true))
    const call = mock.calls.find((c) => c.path.endsWith('/t1/approve'))!
    expect(call.body).toEqual({})
  })

  it('el vendedor sin el permiso de aprobar solo puede retirarla, con kind=PAYMENT_TERM', async () => {
    const user = userEvent.setup()
    mock.detail = { ...DETAIL, request: { ...TERM_ITEM, isMine: true, canAuthorize: false } }
    wrap(<AuthorizationsTab />, ['sales.view', 'sales.create'], '/?request=t1')
    await screen.findByTestId('sau-term-requested')
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Retirar solicitud' }))
    expect(await screen.findByText('La orden vuelve a la forma de pago del cliente y se podrá despachar y facturar con ella.')).toBeTruthy()
    const buttons = screen.getAllByRole('button', { name: 'Retirar solicitud' })
    await user.click(buttons[buttons.length - 1])
    await waitFor(() => expect(mock.calls.some((c) => c.path.endsWith('/o1/request-authorization/withdraw') && c.query.includes('kind=PAYMENT_TERM'))).toBe(true))
  })
})

describe('la ficha y la lista de la orden', () => {
  const pending = { kind: 'PAYMENT_TERM', publicId: 't1', status: 'PENDING', requestedAtUtc: ago(1), expiresAtUtc: inHours(47), requestedByUserId: 5, requestedByName: 'Vera', orderTotal: 420,
    requestNote: 'Cliente de 10 años', paymentMethod: 'CREDIT', paymentTerm: 'NET60', requestedPaymentLabel: 'Crédito (60 días)', clientPaymentLabel: '30 días' }

  it('pendiente: chip, el texto con el término pedido y el del cliente, y retirar / revisar según el permiso', () => {
    wrap(<PaymentTermBanner order={{ publicId: 'o1', number: 'OV-00010', awaitingPaymentTermAuthorization: true, paymentTermAuthorization: pending }} />, ['sales.payment.approve'])
    const b = screen.getByTestId('order-term-auth')
    expect(within(b).getByText('Pendiente de autorización del cambio de término')).toBeTruthy()
    expect(within(b).getByText('Se pidió cambiar el término de pago a Crédito (60 días) (el del cliente: 30 días). La orden sigue su curso, pero no se despacha ni se factura hasta que se apruebe.')).toBeTruthy()
    expect(within(b).getByText('Motivo: Cliente de 10 años')).toBeTruthy()
    expect(within(b).getByRole('link', { name: 'Revisar la solicitud' })).toBeTruthy()
  })

  it('rechazado: quién, el motivo y que volvió a la del cliente', () => {
    wrap(
      <PaymentTermBanner order={{ publicId: 'o1', number: 'OV-00010', paymentTermAuthorization: { ...pending, status: 'REJECTED', decidedByName: 'Sol', decidedAtUtc: ago(0), decisionNote: 'Sin crédito' } }} />,
      ['sales.create'],
    )
    const b = screen.getByTestId('order-term-auth')
    expect(within(b).getByText('Motivo: Sin crédito')).toBeTruthy()
    expect(within(b).getByText('La orden volvió a la forma de pago del cliente (30 días).')).toBeTruthy()
  })

  it('el chip de la lista', () => {
    wrap(<OrderBadges info={{ awaitingPaymentTermAuthorization: true }} />, [])
    expect(screen.getByText('Pendiente de autorización del cambio de término')).toBeTruthy()
  })
})

describe('reglas', () => {
  it('clase, estado de la orden, aviso al enviar y la consulta de la cola', () => {
    expect(authKindKey('payment_term')).toBe('PAYMENT_TERM')
    expect(authKindKey(undefined)).toBe('OVERDUE')
    expect(orderPaymentTermKind({ awaitingPaymentTermAuthorization: true })).toBe('pending')
    expect(orderPaymentTermKind({ paymentTermAuthorization: { status: 'APPROVED' } as never })).toBe('approved')
    expect(orderPaymentTermKind({})).toBe('none')
    expect(paymentTermSubmitNotice({ awaitingPaymentTermAuthorization: true, paymentTermAuthorization: { requestedPaymentLabel: 'Crédito (60 días)' } as never })).toBe('Crédito (60 días)')
    expect(paymentTermSubmitNotice({ awaitingPaymentTermAuthorization: false })).toBeNull()
    expect(queueQuery({ ...DEFAULT_QUEUE_FILTERS, kind: 'PAYMENT_TERM' }, true)).toEqual({ status: 'PENDING', mine: undefined, q: undefined, kind: 'PAYMENT_TERM' })
    expect(queueQuery(DEFAULT_QUEUE_FILTERS, false).kind).toBeUndefined()
  })
})
