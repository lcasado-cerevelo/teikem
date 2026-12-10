// Lote 271 — Completar una tarea de acomodo en la web: la posición sugerida por el servidor (la preferida del producto o la última usada) viene PRELLENADA con su
// etiqueta y Guardar la manda tal cual; sin sugerencia el campo queda vacío como antes.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { CompleteTaskModal } from './taskDialogs'

type Req = { method: string; url: URL; body: unknown }
const mock = vi.hoisted(() => ({ requests: [] as Req[] }))
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    mock.requests.push({ method: req.method, url, body: text ? JSON.parse(text) : null })
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } })
    if (url.pathname === '/api/v1/warehouse-tasks/putaway-suggestions') return json([])
    if (url.pathname === `/api/v1/warehouses/${WH}/zones`) return json([])
    if (url.pathname === `/api/v1/warehouses/${WH}/bins`) return json({ total: BINS.length, skip: 0, take: 50, items: BINS })
    if (req.method === 'POST' && url.pathname === '/api/v1/warehouse-tasks/1/complete') return json({ id: 1, statusCode: 'DONE' })
    return json({})
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const WH = '11111111-1111-1111-1111-111111111111'
const BINS = [
  { id: 10, code: 'A-01', zoneId: 1, zoneCode: 'A', zoneTypeCode: 'RESERVE', qtyOnHand: 0, productCount: 0, occupancy: 'EMPTY', isActive: true },
  { id: 12, code: 'A-03', zoneId: 1, zoneCode: 'A', zoneTypeCode: 'RESERVE', qtyOnHand: 0, productCount: 0, occupancy: 'EMPTY', isActive: true },
]
const TASK = { id: 1, typeCode: 'PUTAWAY', statusCode: 'PENDING', warehousePublicId: WH, quantity: 5, sku: 'SKU-1', completableFromQueue: true }

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.requests = []
})

function open(task: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <AccessProvider permissions={['inventory.view', 'warehouse.receive']} modules={['WMS_LOTSERIAL']}>
        <CompleteTaskModal task={task} open onClose={vi.fn()} />
      </AccessProvider>
    </QueryClientProvider>,
  )
}

const completes = () => mock.requests.filter((r) => r.method === 'POST' && r.url.pathname.endsWith('/complete')).map((r) => r.body as { toBinId: number | null })

describe('Completar acomodo — posición sugerida (Lote 271)', () => {
  it('la última usada viene prellenada con su etiqueta y Guardar la manda', async () => {
    const user = userEvent.setup()
    open({ ...TASK, suggestedBinId: 12, suggestedBinCode: 'A-03', suggestedBy: 'LAST' })
    expect(await screen.findByText('Sugerida: última usada (A-03). Puede cambiarla o escanear otra.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(completes()).toHaveLength(1))
    expect(completes()[0].toBinId).toBe(12)
  })

  it('la preferida dice «preferida»', async () => {
    open({ ...TASK, suggestedBinId: 10, suggestedBinCode: 'A-01', suggestedBy: 'PREFERRED' })
    expect(await screen.findByText('Sugerida: preferida (A-01). Puede cambiarla o escanear otra.')).toBeInTheDocument()
  })

  it('sin sugerencia: la ayuda de siempre y toBinId vacío', async () => {
    const user = userEvent.setup()
    open(TASK)
    expect(await screen.findByText('Vacío usa la posición sugerida.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(completes()).toHaveLength(1))
    expect(completes()[0].toBinId).toBeNull()
  })
})
