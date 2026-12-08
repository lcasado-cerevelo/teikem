// Lote 258 — pantallas de la autorización de ventas con vencido, con el API simulado: «Pedir autorización» dentro del bloqueo (AvailabilityDialog) con nota, «Ya hay
// una solicitud pendiente» y la promesa que no alcanza; la orden pendiente (cuenta atrás y «Retirar solicitud»), rechazada (motivo) y caducada; la cola «Pendientes de
// autorización» (tope propio, «Puede autorizarla» / «Requiere un tope mayor», filtro Todas, el vendedor con mine=true); el detalle (vencido por antigüedad, facturas
// más viejas) con Autorizar (casilla de promesa con fecha y monto obligatorios, confirmación, 422 del tope tal cual) y Rechazar (motivo obligatorio); la promesa de
// pago en la ficha del cliente (vigente, revocar, dar otra con fecha y monto); el tope en la ficha del usuario; el aviso de una orden cubierta por la promesa.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../../kernel/access'
import { setLang } from '../../../kernel/i18n/i18n'
import { typeDate } from '../../../kernel/ui/typeDate'
import { ClientPromisePanel } from '../../clients/ClientPromisePanel'
import type { ClientDetail } from '../../clients/clientRules'
import { UserAuthLimitSection } from '../../system/UserAuthLimitSection'
import { AvailabilityDialog } from '../OrderModal'
import { OverdueWarnNotice } from '../overdue/OverdueNotice'
import type { SalesAvailabilityDto, SalesOrderDto } from '../salesApi'
import { AuthorizationsTab } from './AuthorizationsTab'
import { OrderAuthorizationBanner } from './OrderAuthorizationBanner'

type Call = { method: string; path: string; query: string; body: Record<string, unknown> | undefined }
const mock = vi.hoisted(() => ({
  calls: [] as Call[],
  queue: null as unknown,
  detail: null as unknown,
  approveFail: null as null | { status: number; body: unknown },
  promises: null as unknown,
  grantFail: null as null | { status: number; body: unknown },
  limit: null as unknown,
}))

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.clone().text()
    const body = text ? JSON.parse(text) : undefined
    const p = url.pathname
    mock.calls.push({ method: req.method, path: p, query: url.search, body })
    if (p.endsWith('/request-authorization')) return json({ publicId: 'r9', status: 'PENDING', orderNumber: 'OV-00001' })
    if (p.endsWith('/request-authorization/withdraw')) return json({ publicId: 'r9', status: 'WITHDRAWN' })
    if (p === '/api/v1/sales-orders/authorizations') return json(mock.queue)
    if (p.endsWith('/approve')) {
      if (mock.approveFail) return problem(mock.approveFail.status, mock.approveFail.body)
      return json({ request: { publicId: 'r1', status: 'APPROVED' }, order: { publicId: 'o1', number: 'OV-00001', status: 'REQUESTED' } })
    }
    if (p.endsWith('/reject')) return json({ publicId: 'r1', status: 'REJECTED' })
    if (p.startsWith('/api/v1/sales-orders/authorizations/')) return json(mock.detail)
    if (p.endsWith('/revoke')) return json({ publicId: 'p1', status: 'REVOKED' })
    if (p.endsWith('/overdue-authorizations')) {
      if (req.method === 'POST') {
        if (mock.grantFail) return problem(mock.grantFail.status, mock.grantFail.body)
        return json({ publicId: 'p2', status: 'ACTIVE' })
      }
      return json(mock.promises)
    }
    if (p.endsWith('/overdue-auth-limit')) {
      if (req.method === 'DELETE') return new Response(null, { status: 204 })
      if (req.method === 'PUT') return json({ userId: 7, hasLimit: true, maxAmount: body?.maxAmount })
      return json(mock.limit)
    }
    return json({})
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
function problem(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } })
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

const MESSAGE = 'El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).'
const ORDER = { publicId: 'o1', number: 'OV-00001' } as SalesOrderDto
const CHECK = (overdue: SalesAvailabilityDto['overdue']) => ({ lines: [{ lineNo: 1, sku: 'A', productName: 'Tiras', ordered: 2, available: 10, shortage: 0 }], hasShortage: false, credit: { exceeded: false }, overdue }) as SalesAvailabilityDto
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString().replace('Z', '')
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString().replace('Z', '')
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Puerto_Rico', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const dayPlus = (n: number) => {
  const d = new Date(`${today()}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const ITEM = {
  publicId: 'r1', kind: 'OVERDUE', status: 'PENDING', orderPublicId: 'o1', orderNumber: 'OV-00001', orderStatus: 'DRAFT', clientPublicId: 'c1', clientCode: 'CL-1', clientName: 'Farmacia Alfa',
  orderTotal: 250, overdueAmount: 330, oldestDaysOverdue: 75, requestNote: 'El cliente paga el viernes', requestedByUserId: 5, requestedByName: 'Vera Vendedora', requestedAtUtc: ago(2),
  expiresAtUtc: inHours(46), isMine: false, canAuthorize: true, requiresHigherLimit: false, canWithdraw: true,
}
const BIG = { ...ITEM, publicId: 'r2', orderPublicId: 'o2', orderNumber: 'OV-00002', orderTotal: 812.5, canAuthorize: false, requiresHigherLimit: true }

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.calls.length = 0
  mock.approveFail = null
  mock.grantFail = null
})
afterEach(() => vi.useRealTimers())

describe('pedir autorización dentro del bloqueo', () => {
  it('quien no puede autorizar ve «Pedir autorización»: nota opcional → POST request-authorization y la orden queda pendiente', async () => {
    const user = userEvent.setup()
    const requested = vi.fn()
    wrap(<AvailabilityDialog order={ORDER} check={CHECK({ decision: 'BLOCK', overdue: 330, oldestDays: 75, message: MESSAGE, canRequestAuthorization: true })} onClose={vi.fn()} onDone={vi.fn()} onAuthorizationRequested={requested} />, ['sales.create'])
    const notice = screen.getByTestId('overdue-blocked')
    expect(notice).toHaveTextContent(MESSAGE)
    expect(notice).toHaveTextContent('Puede pedir autorización')
    expect(screen.queryByRole('button', { name: 'Autorizar y solicitar' })).not.toBeInTheDocument()
    await user.click(within(notice).getByRole('button', { name: 'Pedir autorización' }))
    const dlg = await screen.findByRole('dialog', { name: 'Pedir autorización para la orden OV-00001' })
    await user.type(within(dlg).getByLabelText('Nota para quien autoriza (opcional)'), 'El cliente paga el viernes')
    await user.click(within(dlg).getByRole('button', { name: 'Pedir autorización' }))
    await waitFor(() => expect(requested).toHaveBeenCalled())
    const call = mock.calls.find((c) => c.path.endsWith('/request-authorization'))!
    expect(call.path).toBe('/api/v1/sales-orders/o1/request-authorization')
    expect(call.body).toEqual({ note: 'El cliente paga el viernes' })
  })

  it('con una solicitud pendiente lo dice (sin botón); con una promesa que no alcanza, su fecha y su saldo', () => {
    wrap(
      <AvailabilityDialog order={ORDER} check={CHECK({ decision: 'BLOCK', overdue: 330, oldestDays: 75, message: MESSAGE, canRequestAuthorization: false, pendingRequestId: 'r1' })} onClose={vi.fn()} onDone={vi.fn()} />,
      ['sales.create'],
    )
    expect(screen.getByTestId('overdue-blocked')).toHaveTextContent('Ya hay una solicitud de autorización pendiente para esta orden.')
    expect(screen.queryByRole('button', { name: 'Pedir autorización' })).not.toBeInTheDocument()
  })

  it('quien autoriza, con una solicitud pendiente, va a la cola (sin «Autorizar y solicitar»)', () => {
    wrap(
      <AvailabilityDialog order={ORDER} check={CHECK({ decision: 'BLOCK', overdue: 330, oldestDays: 75, message: MESSAGE, pendingRequestId: 'r1' })} onClose={vi.fn()} onDone={vi.fn()} />,
      ['sales.create', 'orders.overdue_override'],
    )
    expect(screen.queryByRole('button', { name: 'Autorizar y solicitar' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Revisar la solicitud' })).toHaveAttribute('href', '/sales-orders?tab=authorizations&request=r1')
  })

  it('la promesa de pago vigente que no alcanza (del 422) y la orden cubierta por la promesa (WARN)', () => {
    const { unmount } = wrap(
      <AvailabilityDialog order={ORDER} check={CHECK({ decision: 'BLOCK', overdue: 330, oldestDays: 75, message: MESSAGE, canRequestAuthorization: true, authorizationPublicId: 'p1' })} onClose={vi.fn()} onDone={vi.fn()} />,
      ['sales.create'],
    )
    expect(screen.getByTestId('overdue-promise')).toHaveTextContent('promesa de pago vigente, pero no alcanza')
    unmount()
    wrap(<OverdueWarnNotice overdue={{ decision: 'WARN', overdue: 330, oldestDays: 75, coveredByAuthorization: true }} />, ['sales.create'])
    expect(screen.getByTestId('overdue-warn')).toHaveTextContent('una promesa de pago vigente cubre esta orden')
  })
})

describe('la orden y su autorización', () => {
  it('PENDIENTE: chip, cuenta atrás, nota, bloqueo y «Retirar solicitud» con confirmación', async () => {
    const user = userEvent.setup()
    wrap(
      <OrderAuthorizationBanner order={{ publicId: 'o1', number: 'OV-00001', awaitingAuthorization: true, authorization: { publicId: 'r1', status: 'PENDING', requestedAtUtc: ago(2), expiresAtUtc: inHours(5.5), requestedByName: 'Vera Vendedora', requestNote: 'Paga el viernes', orderTotal: 250 } }} />,
      ['sales.create'],
    )
    const b = screen.getByTestId('order-auth')
    expect(b).toHaveTextContent('Pendiente de autorización')
    expect(b).toHaveTextContent(/Vence en 5 h (29|30) min/)
    expect(b).toHaveTextContent('no se puede editar ni solicitar')
    expect(b).toHaveTextContent('Nota: Paga el viernes')
    expect(within(b).queryByRole('link', { name: 'Revisar la solicitud' })).not.toBeInTheDocument()
    await user.click(within(b).getByRole('button', { name: 'Retirar solicitud' }))
    const dlg = await screen.findByRole('dialog', { name: '¿Retirar la solicitud de autorización de la orden OV-00001?' })
    await user.click(within(dlg).getByRole('button', { name: 'Retirar solicitud' }))
    await waitFor(() => expect(mock.calls.some((c) => c.path === '/api/v1/sales-orders/o1/request-authorization/withdraw' && c.method === 'POST')).toBe(true))
  })

  it('RECHAZADA con el motivo; CADUCADA; AUTORIZADA', () => {
    const { unmount } = wrap(<OrderAuthorizationBanner order={{ publicId: 'o1', authorization: { status: 'REJECTED', decidedByName: 'Sergio Supervisor', decidedAtUtc: ago(1), decisionNote: 'Que pague la factura de agosto primero' } }} />, ['sales.create'])
    expect(screen.getByTestId('order-auth')).toHaveTextContent('Autorización rechazada por Sergio Supervisor')
    expect(screen.getByTestId('order-auth')).toHaveTextContent('Motivo: Que pague la factura de agosto primero')
    unmount()
    const { unmount: u2 } = wrap(<OrderAuthorizationBanner order={{ publicId: 'o1', authorization: { status: 'EXPIRED', expiresAtUtc: ago(1) } }} />, ['sales.create'])
    expect(screen.getByTestId('order-auth')).toHaveTextContent('caducó')
    expect(screen.getByTestId('order-auth')).toHaveTextContent('puede volver a pedir autorización')
    u2()
    wrap(<OrderAuthorizationBanner order={{ publicId: 'o1', authorization: { status: 'APPROVED', decidedByName: 'Sergio Supervisor', decidedAtUtc: ago(1) } }} />, ['sales.create'])
    expect(screen.getByTestId('order-auth')).toHaveTextContent('Vencido autorizado por Sergio Supervisor')
  })
})

describe('Pendientes de autorización', () => {
  it('quien autoriza: tope propio, «Puede autorizarla» y «Requiere un tope mayor», filtro Todas', async () => {
    mock.queue = { items: [ITEM, BIG], total: 2, skip: 0, take: 25, myLimit: 500, canAuthorize: true }
    const user = userEvent.setup()
    wrap(<AuthorizationsTab />, ['sales.create', 'orders.overdue_override'])
    expect(await screen.findByText('Su tope de autorización: $500.00')).toBeInTheDocument()
    const rows = screen.getAllByRole('row')
    const r1 = rows.find((r) => r.textContent?.includes('OV-00001'))!
    const r2 = rows.find((r) => r.textContent?.includes('OV-00002'))!
    expect(r1).toHaveTextContent('Puede autorizarla')
    expect(r1).toHaveTextContent('Farmacia Alfa')
    expect(r1).toHaveTextContent('$330.00')
    expect(r1).toHaveTextContent('75 días')
    expect(r1).toHaveTextContent('El cliente paga el viernes')
    expect(r1).toHaveTextContent('Vera Vendedora')
    expect(r1).toHaveTextContent(/1 d 2[12] h/)
    expect(r2).toHaveTextContent('Requiere un tope mayor')
    expect(mock.calls.find((c) => c.path === '/api/v1/sales-orders/authorizations')!.query).toContain('status=PENDING')
    await user.selectOptions(screen.getByLabelText('Estado'), 'ALL')
    await waitFor(() => expect(mock.calls.some((c) => c.path === '/api/v1/sales-orders/authorizations' && !c.query.includes('status='))).toBe(true))
  })

  it('el vendedor ve las suyas (mine=true) sin tope ni «Solo las que pedí»', async () => {
    mock.queue = { items: [{ ...ITEM, isMine: true, canAuthorize: false }], total: 1, skip: 0, take: 25, canAuthorize: false }
    wrap(<AuthorizationsTab />, ['sales.create'])
    expect(await screen.findByText('OV-00001')).toBeInTheDocument()
    expect(screen.getByText('Pendiente')).toBeInTheDocument()
    expect(screen.queryByText('Esperando autorización')).not.toBeInTheDocument()
    expect(mock.calls.find((c) => c.path === '/api/v1/sales-orders/authorizations')!.query).toContain('mine=true')
    expect(screen.queryByText(/Su tope de autorización/)).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Solo las que pedí' })).not.toBeInTheDocument()
  })

  const DETAIL = (item = ITEM) => ({
    request: item,
    receivable: {
      clientPublicId: 'c1', clientCode: 'CL-1', clientName: 'Farmacia Alfa', snapshot: { hasData: true, cutoffDate: today() }, overdue: 345, aging: { current: 80, days1To30: 45, days31To60: 0, days61To90: 300, over90: 0 },
      invoices: [
        { docNumber: '2025-9001', docDate: '2026-08-01', dueDate: '2026-09-01', daysOverdue: 90, openBalance: 300, origin: 'EXTERNAL' },
        { docNumber: '2025-9002', docDate: '2026-10-01', dueDate: '2026-11-01', daysOverdue: 15, openBalance: 45, origin: 'EXTERNAL' },
        { docNumber: '2025-9003', docDate: '2026-11-20', dueDate: '2026-12-20', daysOverdue: 0, openBalance: 80, origin: 'EXTERNAL' },
      ],
      guard: { decision: 'BLOCK' },
    },
    creditLimit: 5000,
    currentOrderTotal: item.orderTotal,
    myLimit: 500,
  })

  it('detalle (?request=): vencido por antigüedad y facturas más viejas; Autorizar con promesa (fecha y monto obligatorios), confirmación y el 422 del tope tal cual', async () => {
    mock.queue = { items: [ITEM], total: 1, skip: 0, take: 25, myLimit: 500, canAuthorize: true }
    mock.detail = DETAIL()
    const user = userEvent.setup()
    const open = vi.fn()
    wrap(<AuthorizationsTab onOpenOrder={open} />, ['sales.create', 'orders.overdue_override'], '/sales-orders?tab=authorizations&request=r1')
    const dlg = await screen.findByRole('dialog', { name: 'Solicitud de autorización · orden OV-00001' })
    const detail = await within(dlg).findByTestId('auth-detail')
    await within(detail).findByText('Límite de crédito')
    expect(detail).toHaveTextContent('Vencido del cliente hoy por antigüedad: $345.00')
    expect(detail).toHaveTextContent('Facturas vencidas más viejas (2)')
    expect(detail).toHaveTextContent('2025-9001')
    expect(detail).not.toHaveTextContent('2025-9003')
    expect(detail).toHaveTextContent('$5,000.00')
    await user.click(within(dlg).getByRole('button', { name: 'Autorizar' }))
    const appr = await screen.findByRole('dialog', { name: 'Autorizar la orden OV-00001' })
    await user.type(within(appr).getByLabelText('Comentario (opcional)'), 'Paga el viernes')
    await user.click(within(appr).getByRole('switch', { name: /Autorizar también a Farmacia Alfa/ }))
    await user.click(within(appr).getByRole('button', { name: 'Continuar' }))
    expect(within(appr).getByText('Indique hasta qué fecha se autoriza al cliente.')).toBeInTheDocument()
    expect(within(appr).getByText('Indique hasta qué monto se autoriza al cliente.')).toBeInTheDocument()
    await typeDate(user, within(appr).getByLabelText('Hasta la fecha (inclusive)'), dayPlus(10))
    await user.type(within(appr).getByLabelText('Hasta el monto'), '900')
    expect(appr).toHaveTextContent('pasa de su tope de $500.00')
    await user.click(within(appr).getByRole('button', { name: 'Continuar' }))
    expect(within(appr).getByRole('status')).toHaveTextContent('¿Autorizar y solicitar la orden OV-00001?')
    expect(within(appr).getByRole('status')).toHaveTextContent('el cliente quedará autorizado a vender')
    const limitMsg = 'El total de la promesa (900.00) pasa de su tope de autorización (500.00). Pídale a alguien con un tope mayor.'
    mock.approveFail = { status: 422, body: { title: limitMsg, status: 422, code: 'overdue_authorization_limit_exceeded', errors: { kind: ['PROMISE'], amount: ['900.00'], limit: ['500.00'] } } }
    await user.click(within(appr).getByRole('button', { name: 'Sí, autorizar y solicitar' }))
    expect(await within(appr).findByText(limitMsg)).toBeInTheDocument()
    const body = mock.calls.find((c) => c.path.endsWith('/approve'))!.body
    expect(body).toEqual({ note: 'Paga el viernes', grantClient: { validUntil: dayPlus(10), maxAmount: 900 } })
    // con un monto dentro del tope pasa y se abre la orden ya solicitada
    mock.approveFail = null
    await user.clear(within(appr).getByLabelText('Hasta el monto'))
    await user.type(within(appr).getByLabelText('Hasta el monto'), '400')
    await user.click(within(appr).getByRole('button', { name: 'Continuar' }))
    await user.click(within(appr).getByRole('button', { name: 'Sí, autorizar y solicitar' }))
    await waitFor(() => expect(open).toHaveBeenCalledWith('o1'))
  })

  it('«Requiere un tope mayor»: Autorizar apagado con la explicación; Rechazar exige el motivo', async () => {
    mock.queue = { items: [BIG], total: 1, skip: 0, take: 25, myLimit: 500, canAuthorize: true }
    mock.detail = DETAIL(BIG)
    const user = userEvent.setup()
    wrap(<AuthorizationsTab />, ['sales.create', 'orders.overdue_override'], '/sales-orders?tab=authorizations&request=r2')
    const dlg = await screen.findByRole('dialog', { name: 'Solicitud de autorización · orden OV-00002' })
    expect(await within(dlg).findByText(/El total de la orden \(\$812.50\) pasa de su tope de autorización \(\$500.00\)/)).toBeInTheDocument()
    expect(within(dlg).getByRole('button', { name: 'Autorizar' })).toBeDisabled()
    await user.click(within(dlg).getByRole('button', { name: 'Rechazar' }))
    const rej = await screen.findByRole('dialog', { name: 'Rechazar la autorización de la orden OV-00002' })
    await user.click(within(rej).getByRole('button', { name: 'Rechazar' }))
    expect(within(rej).getByText('Escriba el motivo del rechazo.')).toBeInTheDocument()
    expect(mock.calls.some((c) => c.path.endsWith('/reject'))).toBe(false)
    await user.type(within(rej).getByLabelText('Motivo del rechazo'), 'Que pague la factura de agosto primero')
    await user.click(within(rej).getByRole('button', { name: 'Rechazar' }))
    await waitFor(() => expect(mock.calls.find((c) => c.path.endsWith('/reject'))?.body).toEqual({ note: 'Que pague la factura de agosto primero' }))
  })
})

describe('promesa de pago en la ficha del cliente', () => {
  const CLIENT = { publicId: 'c1', name: 'Farmacia Alfa' } as ClientDetail
  const CUR = { publicId: 'p1', clientPublicId: 'c1', validUntil: dayPlus(10), maxAmount: 1000, usedAmount: 250, remaining: 750, status: 'ACTIVE', isCurrent: true, grantedByName: 'Sergio Supervisor', grantedAtUtc: ago(3), note: 'Paga el 15' }

  it('vigente (fecha, monto, usado, saldo), historial y revocar con nota', async () => {
    mock.promises = { current: CUR, items: [CUR, { ...CUR, publicId: 'p0', status: 'REVOKED', isCurrent: false, revokedAtUtc: ago(30), revokedByName: 'Ana', revokeNote: 'No pagó' }], myLimit: 2000, canGrant: true }
    const user = userEvent.setup()
    wrap(<ClientPromisePanel client={CLIENT} />, ['orders.overdue_override'])
    await user.click(await screen.findByRole('heading', { name: 'Promesa de pago' }))
    const panel = await screen.findByTestId('client-promise')
    expect(panel).toHaveTextContent('Monto $1,000.00 · usado $250.00 · le quedan $750.00')
    expect(panel).toHaveTextContent('Historial de promesas (2)')
    expect(panel).toHaveTextContent('Revocada')
    expect(panel).toHaveTextContent('Su tope de autorización: $2,000.00')
    await user.click(within(panel).getByRole('button', { name: 'Revocar' }))
    const dlg = await screen.findByRole('dialog', { name: '¿Revocar la promesa de pago?' })
    await user.type(within(dlg).getByLabelText('Motivo (opcional)'), 'No cumplió')
    await user.click(within(dlg).getByRole('button', { name: 'Revocar' }))
    await waitFor(() => expect(mock.calls.find((c) => c.path.endsWith('/revoke'))).toMatchObject({ path: '/api/v1/clients/c1/overdue-authorizations/p1/revoke', body: { note: 'No cumplió' } }))
  })

  it('«Autorizar a vender hasta…»: fecha y monto obligatorios; el 422 del tope sale tal cual', async () => {
    mock.promises = { items: [], myLimit: 500, canGrant: true }
    const user = userEvent.setup()
    wrap(<ClientPromisePanel client={CLIENT} />, ['orders.overdue_override'])
    await user.click(await screen.findByRole('heading', { name: 'Promesa de pago' }))
    await user.click(await screen.findByRole('button', { name: 'Autorizar a vender hasta…' }))
    const dlg = await screen.findByRole('dialog', { name: 'Autorizar a vender a Farmacia Alfa' })
    await user.click(within(dlg).getByRole('button', { name: 'Autorizar' }))
    expect(within(dlg).getByText('Indique hasta qué fecha se autoriza al cliente.')).toBeInTheDocument()
    expect(within(dlg).getByText('Indique hasta qué monto se autoriza al cliente.')).toBeInTheDocument()
    await typeDate(user, within(dlg).getByLabelText('Hasta la fecha (inclusive)'), dayPlus(5))
    await user.type(within(dlg).getByLabelText('Hasta el monto'), '900')
    const msg = 'El total de la promesa (900.00) pasa de su tope de autorización (500.00). Pídale a alguien con un tope mayor.'
    mock.grantFail = { status: 422, body: { title: msg, status: 422, code: 'overdue_authorization_limit_exceeded', errors: { kind: ['PROMISE'], amount: ['900.00'], limit: ['500.00'] } } }
    await user.click(within(dlg).getByRole('button', { name: 'Autorizar' }))
    expect(await within(dlg).findByText(msg)).toBeInTheDocument()
    expect(mock.calls.find((c) => c.method === 'POST' && c.path.endsWith('/overdue-authorizations'))?.body).toEqual({ validUntil: dayPlus(5), maxAmount: 900 })
  })

  it('sin permiso para verla no se pinta', () => {
    mock.promises = { items: [], canGrant: false }
    wrap(<ClientPromisePanel client={CLIENT} />, ['clients.read'])
    expect(screen.queryByRole('heading', { name: 'Promesa de pago' })).not.toBeInTheDocument()
  })
})

describe('tope de autorización en la ficha del usuario', () => {
  it('«Sin tope», guardar (PUT con el monto) y quitarlo (DELETE)', async () => {
    mock.limit = { userId: 7, hasLimit: false }
    const user = userEvent.setup()
    const { unmount } = wrap(<UserAuthLimitSection userId={7} />, ['admin.users'])
    const sec = await screen.findByTestId('user-auth-limit')
    expect(await within(sec).findByText('Sin tope')).toBeInTheDocument()
    await user.click(within(sec).getByRole('button', { name: 'Guardar tope' }))
    expect(within(sec).getByText('Indique el tope de autorización.')).toBeInTheDocument()
    await user.type(within(sec).getByLabelText('Nuevo tope'), '1,500.00')
    await user.click(within(sec).getByRole('button', { name: 'Guardar tope' }))
    await waitFor(() => expect(mock.calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/v1/users/7/overdue-auth-limit', body: { maxAmount: 1500 } }))
    unmount()
    mock.limit = { userId: 7, hasLimit: true, maxAmount: 500, updatedByName: 'Admin', updatedAtUtc: ago(1) }
    wrap(<UserAuthLimitSection userId={7} />, ['admin.users'])
    expect(await screen.findByText('Tope actual: $500.00')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Quitar el tope' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.path === '/api/v1/users/7/overdue-auth-limit')).toBe(true))
  })

  it('sin admin.users no se pinta', () => {
    wrap(<UserAuthLimitSection userId={7} />, ['sales.view'])
    expect(screen.queryByTestId('user-auth-limit')).not.toBeInTheDocument()
  })
})
