// 2026-12-15 (requerimiento 9) — el bloque «Por confirmar» de la ficha sobre un fetch simulado: lista lo pendiente con su importe, «Confirmar» manda la cantidad
// (vacía = todo) y el backorder, «Descartar» exige el motivo, y sin sales.create ni sales.modify no hay botones.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { PendingConfirmSection } from './PendingConfirmSection'
import type { SalesOrderDto } from './salesApi'

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; body: unknown }[], status: 200 }))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = await req.clone().text()
    mock.requests.push({ method: req.method, path: url.pathname, body: text ? JSON.parse(text) : undefined })
    if (mock.status !== 200) return new Response(JSON.stringify({ title: 'No alcanza el inventario de MED-1 para subir la cantidad: se agregan 4, disponible 1, faltante 3.' }), { status: mock.status, headers: { 'Content-Type': 'application/problem+json' } })
    return new Response(JSON.stringify(ORDER), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const ID = '11111111-0000-0000-0000-000000000001'
const ORDER = {
  publicId: ID, number: 'OV-00009', status: 'REQUESTED', hasPendingConfirm: true, pendingConfirmAmount: 40, pendingConfirmRoute: 'IN_PLACE',
  lines: [
    { id: 10, lineNo: 1, sku: 'MED-1', productName: 'Tirillas', qtyOrdered: 6, qtyPendingConfirm: 4, pendingConfirmAmount: 40, unitPrice: 10 },
    { id: 11, lineNo: 2, sku: 'MED-2', productName: 'Lancetas', qtyOrdered: 3, qtyPendingConfirm: 0, pendingConfirmAmount: 0, unitPrice: 5 },
  ],
} as unknown as SalesOrderDto

function wrap(perms: string[], order: SalesOrderDto = ORDER) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AccessProvider permissions={new Set(perms)} modules={new Set(['SALES_ORDERS'])}>
        <PendingConfirmSection order={order} />
      </AccessProvider>
    </QueryClientProvider>,
  )
}

describe('PendingConfirmSection (requerimiento 9)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.status = 200
  })

  it('lista solo lo pendiente con su importe y confirma todo sin mandar la cantidad', async () => {
    const user = userEvent.setup()
    wrap(['sales.view', 'sales.create'])
    const block = screen.getByTestId('pending-confirm')
    expect(within(block).getByText('MED-1')).toBeInTheDocument()
    expect(within(block).queryByText('MED-2')).toBeNull()
    expect(within(block).getByText('4 por confirmar')).toBeInTheDocument()
    await user.click(within(block).getByRole('button', { name: 'Confirmar lo por confirmar de MED-1' }))
    const dialog = await screen.findByRole('dialog', { name: 'Confirmar MED-1' })
    expect(within(dialog).getByText('Lo confirmado se suma a esta orden y se reserva ahora.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: /dejar en backorder/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar' }))
    const sent = mock.requests.find((r) => r.method === 'POST' && r.path === `/api/v1/sales-orders/${ID}/lines/10/confirm-pending`)
    expect(sent?.body).toEqual({ allowBackorder: true })
  })

  it('una parte viaja como quantity y el faltante del servidor se muestra en el diálogo', async () => {
    mock.status = 409
    const user = userEvent.setup()
    wrap(['sales.view', 'sales.modify'])
    await user.click(screen.getByRole('button', { name: 'Confirmar lo por confirmar de MED-1' }))
    const dialog = await screen.findByRole('dialog')
    const qty = within(dialog).getByLabelText('Cantidad que confirmó el cliente')
    await user.clear(qty)
    await user.type(qty, '9')
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Solo quedan 4 por confirmar.')
    await user.clear(qty)
    await user.type(qty, '2')
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar' }))
    expect(await within(dialog).findByText(/No alcanza el inventario de MED-1/)).toBeInTheDocument()
    expect(mock.requests.find((r) => r.path.endsWith('/confirm-pending'))?.body).toEqual({ quantity: 2 })
  })

  it('descartar exige el motivo', async () => {
    const user = userEvent.setup()
    wrap(['sales.view', 'sales.create'])
    await user.click(screen.getByRole('button', { name: 'Descartar lo por confirmar de MED-1' }))
    const dialog = await screen.findByRole('dialog', { name: 'Descartar MED-1' })
    await user.click(within(dialog).getByRole('button', { name: 'Descartar' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Indique el motivo para descartar lo que estaba por confirmar.')
    expect(mock.requests).toHaveLength(0)
    await user.type(within(dialog).getByLabelText(/Motivo/), 'No le interesa')
    await user.click(within(dialog).getByRole('button', { name: 'Descartar' }))
    expect(mock.requests.find((r) => r.path.endsWith('/lines/10/discard-pending'))?.body).toEqual({ reason: 'No le interesa' })
  })

  it('sin sales.create ni sales.modify se ve, pero sin botones; sin nada por confirmar no se pinta', () => {
    const { unmount } = wrap(['sales.view'])
    expect(screen.getByTestId('pending-confirm')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Confirmar/ })).toBeNull()
    unmount()
    wrap(['sales.view', 'sales.create'], { ...ORDER, hasPendingConfirm: false, lines: [ORDER.lines![1]] } as SalesOrderDto)
    expect(screen.queryByTestId('pending-confirm')).toBeNull()
  })
})
