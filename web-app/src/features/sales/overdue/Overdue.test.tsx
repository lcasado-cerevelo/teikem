// Lote 257 — bloqueo por vencido en la orden de venta: reglas puras (422 overdue_blocked, la vista de disponibilidad, el aviso al escoger el cliente, el resultado de
// «Enviar pedido»), el aviso al escoger el cliente (BLOCK / WARN / informativo / desactualizado / nada) y el diálogo de solicitar (AvailabilityDialog, que usan la
// ventana de la orden y el asistente): WARN avisa y sigue; BLOCK no deja solicitar y, con orders.overdue_override, «Autorizar y solicitar» con confirmación reenvía con
// overrideOverdue; sin el permiso solo el mensaje; un 422 al solicitar muestra el mismo aviso.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../../kernel/access'
import { setLang } from '../../../kernel/i18n/i18n'
import { AvailabilityDialog } from '../OrderModal'
import type { SalesAvailabilityDto, SalesOrderDto } from '../salesApi'
import { submitOutcome } from '../wizard/wizardRules'
import { OverdueClientNotice } from './OverdueNotice'
import { overdueBlockFromCheck, overdueBlockOf, overdueNotice, overdueWarning, type ClientReceivableDto } from './overdueRules'

const SNAP = { hasData: true, cutoffDate: '2026-12-01', stale: false, maxStaleDays: 7, ageDays: 7 }
const RECEIVABLE = {
  clientPublicId: 'c1', clientCode: 'CL-1', clientName: 'Farmacia Alfa', snapshot: SNAP, openTotal: 450, notYetDue: 100, overdue: 350, credits: 20, netBalance: 430, oldestOverdueDays: 75,
  guard: { companyMode: 'BLOCK', clientMode: 'INHERIT', effectiveMode: 'BLOCK', overdueCounted: 330, oldestOverdueDays: 75, stale: false, decision: 'BLOCK', message: 'El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).', canOverride: false },
} as ClientReceivableDto

const mock = vi.hoisted(() => ({
  requests: [] as { method: string; path: string; body: string }[],
  receivable: null as unknown,
  requestFails: 0,
}))

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const body = req.method === 'GET' ? '' : await req.clone().text()
    mock.requests.push({ method: req.method, path: url.pathname, body })
    if (url.pathname.endsWith('/receivable')) return json(mock.receivable)
    if (url.pathname.endsWith('/request')) {
      if (mock.requestFails > 0) {
        mock.requestFails--
        return new Response(JSON.stringify({ title: 'El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).', status: 422, code: 'overdue_blocked', errors: { overdue: ['330.00'], oldestDays: ['75'] } }), { status: 422, headers: { 'Content-Type': 'application/problem+json' } })
      }
      return json({ publicId: 'o1', number: 'OV-00001', status: 'REQUESTED' })
    }
    return json({})
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

function wrap(node: React.ReactNode, perms: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={perms} modules={['SALES_ORDERS']}>
          {node}
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

const ORDER = { publicId: 'o1', number: 'OV-00001' } as SalesOrderDto
const CHECK = (overdue: SalesAvailabilityDto['overdue']) => ({ lines: [{ lineNo: 1, sku: 'A', productName: 'Tiras', ordered: 2, available: 10, shortage: 0 }], hasShortage: false, credit: { exceeded: false }, overdue }) as SalesAvailabilityDto

describe('reglas del vencido', () => {
  it('422 overdue_blocked a datos; otros errores no', () => {
    expect(overdueBlockOf({ code: 'overdue_blocked', title: 'msg', errors: { overdue: ['330.00'], oldestDays: ['75'] } })).toEqual({ overdue: 330, oldestDays: 75, message: 'msg' })
    expect(overdueBlockOf({ code: 'credit_exceeded', title: 'x', errors: {} })).toBeNull()
    expect(submitOutcome({ status: 422, code: 'overdue_blocked' })).toBe('overdue')
    expect(submitOutcome({ status: 422, code: 'credit_exceeded' })).toBe('credit')
  })

  it('disponibilidad: BLOCK sin autorizar bloquea; WARN o BLOCK autorizado avisan', () => {
    expect(overdueBlockFromCheck({ decision: 'BLOCK', overdue: 330, oldestDays: 75, message: 'm' })).toEqual({ overdue: 330, oldestDays: 75, message: 'm' })
    expect(overdueBlockFromCheck({ decision: 'BLOCK', overridden: true })).toBeNull()
    expect(overdueBlockFromCheck({ decision: 'WARN' })).toBeNull()
    expect(overdueWarning({ decision: 'WARN', overdue: 10 })?.overdue).toBe(10)
    expect(overdueWarning({ decision: 'BLOCK', overridden: true })).not.toBeNull()
    expect(overdueWarning({ decision: 'NONE' })).toBeNull()
    expect(overdueWarning(undefined)).toBeNull()
  })

  it('aviso al escoger el cliente: nivel, monto que cuenta y desactualizado', () => {
    expect(overdueNotice(RECEIVABLE)).toMatchObject({ level: 'block', amount: 330, oldestDays: 75, canOverride: false })
    expect(overdueNotice({ ...RECEIVABLE, guard: { ...RECEIVABLE.guard, decision: 'WARN' } }).level).toBe('warn')
    expect(overdueNotice({ ...RECEIVABLE, guard: { ...RECEIVABLE.guard, decision: 'NONE' } })).toMatchObject({ level: 'info', amount: 350 })
    expect(overdueNotice({ ...RECEIVABLE, overdue: 0, guard: { ...RECEIVABLE.guard, decision: 'NONE' } }).level).toBe('none')
    expect(overdueNotice({ ...RECEIVABLE, snapshot: { hasData: false } }).level).toBe('none')
    expect(overdueNotice({ ...RECEIVABLE, guard: { ...RECEIVABLE.guard, decision: 'WARN', stale: true } }).stale).toBe(true)
  })
})

describe('aviso de vencido al escoger el cliente', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.requestFails = 0
  })

  it('BLOCK: chip «Vencido $330.00», días y que no se podrá solicitar (sin permiso de autorizar)', async () => {
    mock.receivable = RECEIVABLE
    wrap(<OverdueClientNotice clientPublicId="c1" />, ['sales.view'])
    const notice = await screen.findByTestId('overdue-notice')
    expect(notice).toHaveTextContent('Vencido $330.00')
    expect(notice).toHaveTextContent('(la más vieja lleva 75 días)')
    expect(notice).toHaveTextContent('Con este vencido no se podrá solicitar la orden.')
    expect(notice).toHaveTextContent('Solo quien tiene el permiso para autorizar ventas con vencido puede solicitarla.')
    expect(notice).toHaveAttribute('role', 'alert')
  })

  it('BLOCK con permiso de autorizar lo dice; WARN avisa que sigue; desactualizado lo marca', async () => {
    mock.receivable = { ...RECEIVABLE, guard: { ...RECEIVABLE.guard, canOverride: true } }
    const { unmount } = wrap(<OverdueClientNotice clientPublicId="c1" />, ['sales.view'])
    expect(await screen.findByTestId('overdue-notice')).toHaveTextContent('Usted puede autorizarlo al solicitar.')
    unmount()
    mock.receivable = { ...RECEIVABLE, snapshot: { ...SNAP, stale: true }, guard: { ...RECEIVABLE.guard, decision: 'WARN', stale: true } }
    wrap(<OverdueClientNotice clientPublicId="c2" />, ['sales.view'])
    const warn = await screen.findByTestId('overdue-notice')
    expect(warn).toHaveTextContent('Se avisa, pero la orden se puede solicitar.')
    expect(warn).toHaveTextContent('Los datos de cobros son del 12/01/2026 y están desactualizados')
  })

  it('sin vencido o sin permiso de ver clientes no pinta nada', async () => {
    mock.receivable = { ...RECEIVABLE, overdue: 0, guard: { ...RECEIVABLE.guard, decision: 'NONE' } }
    wrap(<OverdueClientNotice clientPublicId="c3" />, ['sales.view'])
    await waitFor(() => expect(mock.requests.some((r) => r.path.endsWith('/receivable'))).toBe(true))
    expect(screen.queryByTestId('overdue-notice')).not.toBeInTheDocument()
    mock.requests.length = 0
    wrap(<OverdueClientNotice clientPublicId="c4" />, ['warehouse.view'])
    await new Promise((r) => setTimeout(r, 20))
    expect(mock.requests).toHaveLength(0)
  })
})

describe('solicitar con vencido (AvailabilityDialog)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.requestFails = 0
  })

  it('WARN: aviso y la orden se solicita sin overrideOverdue', async () => {
    const user = userEvent.setup()
    const done = vi.fn()
    wrap(<AvailabilityDialog order={ORDER} check={CHECK({ decision: 'WARN', overdue: 130, oldestDays: 60, message: 'm' })} onClose={vi.fn()} onDone={done} />, ['sales.create'])
    expect(screen.getByTestId('overdue-warn')).toHaveTextContent('Es solo un aviso: la orden sigue.')
    await user.click(screen.getByRole('button', { name: 'Solicitar y reservar' }))
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(JSON.parse(mock.requests.find((r) => r.path.endsWith('/request'))!.body).overrideOverdue).toBeUndefined()
  })

  it('BLOCK sin permiso: el mensaje del servidor, «Solicitar» deshabilitado y sin «Autorizar»', () => {
    wrap(<AvailabilityDialog order={ORDER} check={CHECK({ decision: 'BLOCK', overdue: 330, oldestDays: 75, message: 'El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).' })} onClose={vi.fn()} onDone={vi.fn()} />, ['sales.create'])
    const notice = screen.getByTestId('overdue-blocked')
    expect(notice).toHaveTextContent('El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).')
    expect(notice).toHaveTextContent('La orden no se puede solicitar.')
    expect(screen.getByRole('button', { name: 'Solicitar y reservar' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Autorizar y solicitar' })).not.toBeInTheDocument()
  })

  it('BLOCK con orders.overdue_override: «Autorizar y solicitar» con confirmación reenvía con overrideOverdue', async () => {
    const user = userEvent.setup()
    const done = vi.fn()
    wrap(<AvailabilityDialog order={ORDER} check={CHECK({ decision: 'BLOCK', overdue: 330, oldestDays: 75, message: 'El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).' })} onClose={vi.fn()} onDone={done} />, ['sales.create', 'orders.overdue_override'])
    await user.click(screen.getByRole('button', { name: 'Autorizar y solicitar' }))
    const confirm = await screen.findByRole('dialog', { name: '¿Autorizar el vencido y solicitar la orden?' })
    expect(confirm).toHaveTextContent('aunque el cliente tenga $330.00 vencido')
    await user.click(within(confirm).getByRole('button', { name: 'Autorizar y solicitar' }))
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(JSON.parse(mock.requests.find((r) => r.path.endsWith('/request'))!.body)).toMatchObject({ overrideOverdue: true })
  })

  it('un 422 overdue_blocked al solicitar (la foto cambió) muestra el aviso; el asistente recibe overrideOverdue al autorizar', async () => {
    mock.requestFails = 1
    const user = userEvent.setup()
    const onRequest = vi.fn(async () => {
      throw Object.assign(new Error('x'), { name: 'ApiError' })
    })
    const done = vi.fn()
    const { unmount } = wrap(<AvailabilityDialog order={ORDER} check={CHECK(undefined)} onClose={vi.fn()} onDone={done} />, ['sales.create', 'orders.overdue_override'])
    await user.click(screen.getByRole('button', { name: 'Solicitar y reservar' }))
    expect(await screen.findByTestId('overdue-blocked')).toHaveTextContent('El cliente tiene 330.00 vencido')
    expect(screen.getByRole('button', { name: 'Solicitar y reservar' })).toBeDisabled()
    unmount()
    // el asistente («Enviar pedido» con contraseña) recibe el tercer argumento al autorizar
    const send = vi.fn(async () => undefined)
    wrap(<AvailabilityDialog order={ORDER} check={CHECK({ decision: 'BLOCK', overdue: 330, oldestDays: 75 })} onClose={vi.fn()} onDone={done} onRequest={send} />, ['sales.create', 'orders.overdue_override'])
    await user.click(screen.getByRole('button', { name: 'Autorizar y solicitar' }))
    await user.click(within(await screen.findByRole('dialog', { name: '¿Autorizar el vencido y solicitar la orden?' })).getByRole('button', { name: 'Autorizar y solicitar' }))
    await waitFor(() => expect(send).toHaveBeenCalledWith(false, false, true))
    expect(onRequest).not.toHaveBeenCalled()
  })
})
