// Lote 269 — «Fecha de recepción» en el encabezado del recibo (alta y edición), la ficha (fecha del documento, «Registrado el», «Con fecha anterior»)
// y la confirmación (no se bloquea por una fecha ya puesta); Ajustes → Operación (días hacia atrás); fecha de la orden de compra en el alta.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { tenantToday } from '../../kernel/api/tenantZone'
import { setLang } from '../../kernel/i18n/i18n'
import { shownDate, typeDate } from '../../kernel/ui/typeDate'
import { ReceiptDetailPanel } from './ReceiptDetailPanel'
import { ReceiptHeaderModal } from './ReceiptHeaderModal'
import { shiftIsoDay } from './receiptDate'
import { SettingsReceiptBackdateSection } from '../system/settings/SettingsReceiptBackdateSection'

interface Call {
  method: string
  url: URL
  body: unknown
}
const mock = vi.hoisted(() => ({ calls: [] as Call[], days: 3 as number, settingsPut: null as null | ((body: unknown) => [number, unknown]) }))
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.clone().text()
    const body = text ? JSON.parse(text) : null
    mock.calls.push({ method: req.method, url, body })
    const [status, out] = route(req.method, url, body)
    return new Response(JSON.stringify(out), { status, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const WH = '11111111-1111-1111-1111-111111111111'
const R1 = 'rrrrrrrr-0000-0000-0000-000000000001'
const R2 = 'rrrrrrrr-0000-0000-0000-000000000002'
const R3 = 'rrrrrrrr-0000-0000-0000-000000000003'
const TODAY = tenantToday()
const day = (n: number) => shiftIsoDay(TODAY, n)

const head = (over: Record<string, unknown>) => ({
  id: 1,
  publicId: R1,
  number: 'REC-0001',
  typeCode: 'BLIND',
  type: 'Ciego',
  origin: 'BLIND',
  warehousePublicId: WH,
  warehouseCode: 'ALM-01',
  statusCode: 'EXPECTED',
  status: 'Esperado',
  lineCount: 0,
  createdAtUtc: '2026-12-01T14:00:00',
  isOpen: true,
  ...over,
})
const detail = (h: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ header: h, lines: [], putawayTasks: [], rowVersion: 'AA==', canDelete: true, batches: [], ...extra })
const DETAILS: Record<string, unknown> = {
  [R1]: detail(head({ receivedDate: day(-1) })),
  // confirmado con fecha anterior: recibido ayer, registrado hoy
  [R2]: detail(head({ id: 2, publicId: R2, number: 'REC-0002', statusCode: 'RECEIVED', status: 'Completado', isOpen: false, receivedDate: day(-1), receivedAtUtc: `${day(0)}T03:59:59`, confirmedAtUtc: `${day(0)}T15:00:00`, isBackdated: true })),
  // abierto con una fecha que ya quedó antes del límite (pasaron días)
  [R3]: detail(head({ id: 3, publicId: R3, number: 'REC-0003', receivedDate: day(-10), lineCount: 1 }), { lines: [{ id: 30, productPublicId: 'p', sku: 'A-1', productName: 'Tornillo', trackingTypeCode: 'NONE', expectedQty: 1, receivedQty: 1, varianceQty: 0 }] }),
}

function route(method: string, url: URL, body: unknown): [number, unknown] {
  const p = url.pathname
  if (p === '/api/v1/tenant/settings' && method === 'PUT') return mock.settingsPut ? mock.settingsPut(body) : [200, { receiptBackdateDays: (body as { receiptBackdateDays: number }).receiptBackdateDays }]
  if (p === '/api/v1/tenant/settings') return [200, { receiptBackdateDays: mock.days, timeZoneId: 'America/Puerto_Rico' }]
  if (p === '/api/v1/receipts' && method === 'POST') return [200, detail(head({ publicId: R1, receivedDate: (body as { receivedDate?: string }).receivedDate ?? null }))]
  if (p.startsWith('/api/v1/receipts/') && method === 'PATCH') return [200, DETAILS[R1]]
  if (p.startsWith('/api/v1/receipts/')) {
    const id = p.split('/')[4]
    return DETAILS[id] ? [200, DETAILS[id]] : [404, { title: 'Recibo no encontrado.', code: 'not_found', status: 404 }]
  }
  if (p === '/api/v1/warehouses') return [200, [{ id: 1, publicId: WH, code: 'ALM-01', name: 'Almacén principal', isActive: true, receivingModeCode: 'PUTAWAY' }]]
  return [200, []]
}

function wrap(ui: React.ReactNode, permissions = ['inventory.view', 'warehouse.receive']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={permissions} modules={['WMS_LOTSERIAL']}>
          {ui}
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}
const posts = () => mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/receipts')

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.calls = []
  mock.days = 3
  mock.settingsPut = null
})

describe('Lote 269 — fecha de recepción en el encabezado', () => {
  it('alta: hoy por omisión y no se manda (el día en que se confirme)', async () => {
    const user = userEvent.setup()
    wrap(<ReceiptHeaderModal publicId={null} preset={{ asnId: 0, warehousePublicId: WH, warehouseCode: 'ALM-01' }} onClose={() => {}} />)
    const field = await screen.findByLabelText('Fecha de recepción')
    expect(field).toHaveValue(shownDate(TODAY))
    await waitFor(() => expect(screen.getByText(/Puede elegir hasta 3 días atrás/)).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Crear recibo' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ receivedDate: null })
  })

  it('alta: antes del límite sin el permiso → el mensaje exacto del servidor y no se envía', async () => {
    const user = userEvent.setup()
    wrap(<ReceiptHeaderModal publicId={null} preset={{ asnId: 0, warehousePublicId: WH, warehouseCode: 'ALM-01' }} onClose={() => {}} />)
    const field = await screen.findByLabelText('Fecha de recepción')
    await waitFor(() => expect(screen.getByText(/Puede elegir hasta 3 días atrás/)).toBeInTheDocument())
    await typeDate(user, field, day(-5))
    await user.click(screen.getByRole('button', { name: 'Crear recibo' }))
    expect(
      await screen.findByText(`La compañía permite registrar recibos de hasta 3 días atrás (desde el ${day(-3)}). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite».`),
    ).toBeInTheDocument()
    expect(posts()).toHaveLength(0)
  })

  it('alta: futura → 400 exacto; ayer → se manda receivedDate', async () => {
    const user = userEvent.setup()
    wrap(<ReceiptHeaderModal publicId={null} preset={{ asnId: 0, warehousePublicId: WH, warehouseCode: 'ALM-01' }} onClose={() => {}} />)
    const field = await screen.findByLabelText('Fecha de recepción')
    await typeDate(user, field, day(1))
    await user.click(screen.getByRole('button', { name: 'Crear recibo' }))
    expect(await screen.findByText(`La fecha de recepción no puede ser posterior a hoy (${TODAY}).`)).toBeInTheDocument()
    await typeDate(user, field, day(-1))
    await user.click(screen.getByRole('button', { name: 'Crear recibo' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ receivedDate: day(-1) })
  })

  it('con el permiso warehouse.receive_backdate pasa el límite (hasta 365 días)', async () => {
    const user = userEvent.setup()
    wrap(<ReceiptHeaderModal publicId={null} preset={{ asnId: 0, warehousePublicId: WH, warehouseCode: 'ALM-01' }} onClose={() => {}} />, ['inventory.view', 'warehouse.receive', 'warehouse.receive_backdate'])
    const field = await screen.findByLabelText('Fecha de recepción')
    await typeDate(user, field, day(-30))
    await user.click(screen.getByRole('button', { name: 'Crear recibo' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ receivedDate: day(-30) })
  })

  it('edición: volver a hoy quita la fecha (clearReceivedDate)', async () => {
    const user = userEvent.setup()
    wrap(<ReceiptHeaderModal publicId={R1} onClose={() => {}} />)
    const field = await screen.findByLabelText('Fecha de recepción')
    expect(field).toHaveValue(shownDate(day(-1)))
    await typeDate(user, field, TODAY)
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ clearReceivedDate: true, rowVersion: 'AA==' })
  })

  it('con tandas confirmadas la fecha queda fija', async () => {
    DETAILS['rb'] = detail(head({ publicId: 'rb', receivedDate: day(-2), statusCode: 'RECEIVING' }), { batches: [{ id: 1, number: 1, unitCount: 2, lineCount: 1 }] })
    wrap(<ReceiptHeaderModal publicId="rb" onClose={() => {}} />)
    expect(await screen.findByText('El recibo ya tiene tandas confirmadas: la fecha de recepción quedó fija con la primera tanda.')).toBeInTheDocument()
    expect(screen.getByLabelText('Fecha de recepción')).toBeDisabled()
  })
})

describe('Lote 269 — ficha del recibo', () => {
  it('confirmado con fecha anterior: fecha del documento, «Registrado el» y «Con fecha anterior»', async () => {
    wrap(<ReceiptDetailPanel publicId={R2} onEditHeader={() => {}} />)
    expect(await screen.findByText('Con fecha anterior')).toBeInTheDocument()
    expect(screen.getByText('Fecha de recepción')).toBeInTheDocument()
    expect(screen.getByText('Registrado el')).toBeInTheDocument()
    expect(screen.getByText(shownDate(day(-1)))).toBeInTheDocument()
  })

  it('abierto con una fecha ya puesta que quedó antes del límite: Confirmar NO se bloquea (el servidor no la vuelve a revisar al confirmar)', async () => {
    wrap(<ReceiptDetailPanel publicId={R3} onEditHeader={() => {}} />)
    expect(await screen.findByText(shownDate(day(-10)))).toBeInTheDocument()
    expect(screen.getByText('Con fecha anterior')).toBeInTheDocument()
    expect(screen.queryByText(/La compañía permite registrar recibos/)).toBeNull()
    expect(screen.getByRole('button', { name: /Confirmar recibo/ })).toBeEnabled()
  })
})

describe('Lote 269 — Ajustes → Operación', () => {
  it('fuera de rango no se envía; el 400 del servidor queda bajo el campo', async () => {
    const user = userEvent.setup()
    const settings = { receiptBackdateDays: 7 }
    wrap(<SettingsReceiptBackdateSection settings={settings} canEdit />)
    const input = screen.getByLabelText('Días hacia atrás para registrar recibos')
    await user.clear(input)
    await user.type(input, '400')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Los días hacia atrás para registrar recibos deben estar entre 0 y 365.')).toBeInTheDocument()
    expect(mock.calls.some((c) => c.method === 'PUT')).toBe(false)
    mock.settingsPut = () => [400, { title: 'Error de validación', code: 'validation', status: 400, errors: { receiptBackdateDays: ['Mensaje del servidor.'] } }]
    await user.clear(input)
    await user.type(input, '10')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Mensaje del servidor.')).toBeInTheDocument()
    expect(mock.calls.find((c) => c.method === 'PUT')?.body).toEqual({ receiptBackdateDays: 10 })
  })
})
