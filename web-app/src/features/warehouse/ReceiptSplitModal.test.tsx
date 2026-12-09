// Lote 262 — recibo contra orden de compra (con documento y con acomodo) sobre un fetch simulado: las hermanas de una línea del
// documento van juntas bajo su fila principal (esperado del documento, «↳ parte n», ✕ para quitar una); el lote guardado con su
// vencimiento y el aviso de vencimiento cercano; Confirmar bloqueado si falta el lote; «Repartir» se ofrece con documento y usa
// `POST …/split` con lote y vencimiento por parte (obligatorio, mensaje exacto del servidor); errores del servidor dentro del modal.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { tenantToday } from '../../kernel/api/tenantZone'
import { setLang } from '../../kernel/i18n/i18n'
import { typeDate } from '../../kernel/ui/typeDate'
import ReceiptListScreen from './ReceiptListScreen'

interface Call {
  method: string
  path: string
  body: unknown
}
const mock = vi.hoisted(() => ({ calls: [] as Call[], splitStatus: 200 as number }))
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.clone().text()
    const body = text ? JSON.parse(text) : null
    mock.calls.push({ method: req.method, path: url.pathname, body })
    const [status, out] = route(req.method, url.pathname)
    if (status === 204) return new Response(null, { status })
    return new Response(JSON.stringify(out), { status, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const WH = '11111111-1111-1111-1111-111111111111'
const R = 'rrrrrrrr-0000-0000-0000-000000000262'
const PL = 'aaaaaaaa-0000-0000-0000-0000000000a1'
const PN = 'aaaaaaaa-0000-0000-0000-0000000000a2'
const PS = 'aaaaaaaa-0000-0000-0000-0000000000a3'

/** 'YYYY-MM-DD' a `days` días del día de la compañía. */
function inDays(days: number): string {
  const [y, m, d] = tenantToday().split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

const HEADER = {
  id: 262,
  publicId: R,
  number: 'REC-0262',
  typeCode: 'ASN',
  type: 'Aviso',
  origin: 'PO',
  originRef: 'OC-0042',
  senderName: 'MedSupply',
  warehousePublicId: WH,
  warehouseCode: 'ALM-01',
  statusCode: 'RECEIVING',
  status: 'Recibiendo',
  lineCount: 5,
  expectedQty: 0,
  receivedQty: 0,
  varianceQty: 0,
  hasVariance: false,
  createdAtUtc: '2026-12-09T14:00:00',
  isOpen: true,
  pendingPutawayCount: 0,
  receivingModeCode: 'PUTAWAY',
}
const lot = { productPublicId: PL, sku: 'MPR-30212', productName: 'Jarabe', trackingTypeCode: 'LOT', allocatedToCrossDock: 0, postedQty: 0 }
const L20 = { ...lot, id: 20, asnLineId: 5, expectedQty: 60, receivedQty: 60, varianceQty: 0, lotNumber: 'SIM-A', expiryDate: '2027-11-03', documentExpectedQty: 100, splitCount: 2 }
const L21 = { ...lot, id: 21, asnLineId: 5, expectedQty: 40, receivedQty: 40, varianceQty: 0, lotNumber: 'SIM-B', expiryDate: inDays(12), documentExpectedQty: 100, splitCount: 2 }
const L22 = { id: 22, asnLineId: 6, productPublicId: PN, sku: 'A-1', productName: 'Tornillo', trackingTypeCode: 'NONE', expectedQty: 10, receivedQty: 10, varianceQty: 0, allocatedToCrossDock: 0, documentExpectedQty: 10, splitCount: 1 }
const L23 = { ...lot, id: 23, asnLineId: 7, expectedQty: 5, receivedQty: 5, varianceQty: 0, lotNumber: null, expiryDate: null, documentExpectedQty: 5, splitCount: 1 }
const L24 = { id: 24, asnLineId: 8, productPublicId: PS, sku: 'SER-1', productName: 'Monitor', trackingTypeCode: 'SERIAL', expectedQty: 1, receivedQty: 0, varianceQty: 0, allocatedToCrossDock: 0, serialNumbers: [], documentExpectedQty: 1, splitCount: 1 }
const detail = (lines: unknown[], rowVersion = 'AA==') => ({ header: HEADER, lines, putawayTasks: [], rowVersion, canDelete: true })

function route(method: string, p: string): [number, unknown] {
  if (p === `/api/v1/receipts/${R}/lines/20/split` && method === 'POST') {
    if (mock.splitStatus === 409)
      return [409, { title: 'El registro fue modificado por otro usuario; recargue e intente de nuevo.', code: 'conflict', status: 409 }]
    if (mock.splitStatus === 400)
      return [400, { title: 'Hay errores de validación.', code: 'validation', status: 400, errors: { 'parts[1].lot': ['El lote SIM-C ya existe con otras fechas; corrija las fechas o use otro número de lote.'] } }]
    const c = { ...L20, id: 25, expectedQty: 0, receivedQty: 20, lotNumber: 'SIM-C', expiryDate: '2028-06-01', splitCount: 3 }
    return [200, detail([{ ...L20, receivedQty: 40, expectedQty: 40, splitCount: 3 }, { ...L21, splitCount: 3 }, L22, L23, L24, { ...c, expectedQty: 20 }], 'AB==')]
  }
  if (p === `/api/v1/receipts/${R}/lines/21` && method === 'DELETE') return [200, detail([{ ...L20, expectedQty: 100, splitCount: 1 }, L22, L23, L24], 'AC==')]
  if (p === `/api/v1/receipts/${R}`) return [200, detail([L20, L21, L22, L23, L24])]
  if (p === '/api/v1/receipts') return [200, { total: 1, skip: 0, take: 25, items: [HEADER] }]
  if (p === '/api/v1/warehouses') return [200, [{ id: 1, publicId: WH, code: 'ALM-01', name: 'Almacén principal', isActive: true, receivingModeCode: 'PUTAWAY' }]]
  if (p === `/api/v1/warehouses/${WH}/bins`) return [200, { total: 0, skip: 0, take: 50, items: [] }]
  if (p === '/api/v1/status/ReceiptStatus')
    return [200, [{ code: 'RECEIVING', label: 'Recibiendo', color: '#3B82F6', stageKind: 'PIPELINE', isEnabled: true, sortOrder: 2 }]]
  return [200, []]
}

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter initialEntries={[`/warehouse/receipts?receipt=${R}`]}>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={['inventory.view', 'warehouse.receive']} modules={['WMS_LOTSERIAL']}>
          <Routes>
            <Route path="/warehouse/receipts" element={<ReceiptListScreen />} />
          </Routes>
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

const rowOf = (el: HTMLElement) => el.closest('tr, article') as HTMLElement
const splitCalls = () => mock.calls.filter((c) => c.method === 'POST' && c.path === `/api/v1/receipts/${R}/lines/20/split`)

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.calls = []
  mock.splitStatus = 200
})

describe('Lote 262: hermanas agrupadas en la rejilla', () => {
  it('fila principal con lo esperado del documento y «↳ parte n» debajo, con su lote, su vencimiento y el aviso', async () => {
    wrap()
    const head = rowOf(await screen.findByText('Línea del documento en 2 partes'))
    expect(head).toHaveTextContent('MPR-30212')
    expect(head).toHaveTextContent('100')
    const p1 = rowOf(screen.getByText('↳ parte 1'))
    const p2 = rowOf(screen.getByText('↳ parte 2'))
    expect(p1).toHaveTextContent(/Lote SIM-A · vence/)
    expect(p2).toHaveTextContent(/Lote SIM-B · vence/)
    expect(within(p2).getByText('Este lote vence en 12 días.')).toBeInTheDocument()
    expect(within(p1).queryByText(/Este lote vence/)).toBeNull()
    // en orden: la fila principal y luego sus partes, antes de las demás líneas
    const rows = screen.getAllByRole('row').map((r) => r.textContent ?? '')
    const iHead = rows.findIndex((t) => t.includes('Línea del documento en 2 partes'))
    expect(rows[iHead + 1]).toContain('↳ parte 1')
    expect(rows[iHead + 2]).toContain('↳ parte 2')
  })

  it('una línea por lote sin lote bloquea Confirmar y lo dice en su fila', async () => {
    wrap()
    const row = rowOf(await screen.findByText('Falta el lote: indíquelo con «Lote y series».'))
    expect(row).toHaveTextContent('MPR-30212')
    expect(screen.getByRole('button', { name: /Confirmar recibo/ })).toBeDisabled()
    expect(screen.getByText('Falta el lote o su vencimiento en 1 línea(s) por lote.')).toBeInTheDocument()
  })

  it('✕ quita una parte (con confirmación): DELETE de esa línea', async () => {
    const user = userEvent.setup()
    wrap()
    const p2 = rowOf(await screen.findByText('↳ parte 2'))
    // la línea con una sola parte no se quita (se captura 0); la parte sí
    expect(within(rowOf(screen.getByText('Tornillo'))).queryByRole('button', { name: /Quitar/ })).toBeNull()
    await user.click(within(p2).getByRole('button', { name: 'Quitar esta parte' }))
    const dialog = await screen.findByRole('dialog', { name: 'Quitar la parte' })
    expect(dialog).toHaveTextContent('Se quita la parte 2 de MPR-30212')
    await user.click(within(dialog).getByRole('button', { name: 'Quitar la parte' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.path === `/api/v1/receipts/${R}/lines/21`)).toBe(true))
    expect(await screen.findByText('Parte quitada.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('↳ parte 2')).toBeNull())
  })
})

describe('Lote 262: repartir con documento (POST …/split)', () => {
  it('se ofrece en un recibo con orden de compra y con acomodo; no en productos por serie', async () => {
    wrap()
    const tornillo = rowOf(await screen.findByText('Tornillo'))
    expect(within(tornillo).getByRole('button', { name: 'Repartir en varias posiciones o lotes' })).toBeInTheDocument()
    expect(within(rowOf(screen.getByText('↳ parte 1'))).getByRole('button', { name: 'Repartir en varias posiciones o lotes' })).toBeInTheDocument()
    expect(within(rowOf(screen.getByText('Monitor'))).queryByRole('button', { name: 'Repartir en varias posiciones o lotes' })).toBeNull()
  })

  it('lote nuevo en la parte 2: el vencimiento es obligatorio (asterisco, aria-invalid, mensaje exacto); con la fecha manda el POST', async () => {
    const user = userEvent.setup()
    wrap()
    const p1 = rowOf(await screen.findByText('↳ parte 1'))
    await user.click(within(p1).getByRole('button', { name: 'Repartir en varias posiciones o lotes' }))
    const dialog = await screen.findByRole('dialog', { name: 'Repartir MPR-30212' })
    expect(dialog).toHaveTextContent('La línea del documento espera 100 y ya está en 2 partes.')
    const part1 = within(dialog).getByRole('group', { name: /Parte 1/ })
    const part2 = within(dialog).getByRole('group', { name: /Parte 2/ })
    // la 2 trae el lote y la fecha de la línea; no falta nada para lo esperado (60 de 60): cantidad vacía
    expect(within(part2).getByLabelText(/^Lote/)).toHaveValue('SIM-A')
    expect(within(part2).getByLabelText(/^Cantidad/)).toHaveValue(null)
    // el vencimiento lleva asterisco
    expect(within(part2).getByText('Vencimiento').parentElement).toHaveTextContent('Vencimiento*')
    await user.clear(within(part1).getByLabelText(/^Cantidad/))
    await user.type(within(part1).getByLabelText(/^Cantidad/), '40')
    await user.type(within(part2).getByLabelText(/^Cantidad/), '20')
    await user.clear(within(part2).getByLabelText(/^Lote/))
    await user.type(within(part2).getByLabelText(/^Lote/), 'SIM-C')
    const expiry2 = within(part2).getByLabelText(/^Vencimiento/)
    await user.clear(expiry2)
    await user.click(within(dialog).getByRole('button', { name: 'Repartir' }))
    expect(await within(part2).findByText('El producto MPR-30212 se controla por lote: indique la fecha de vencimiento del lote.')).toBeInTheDocument()
    expect(within(part2).getByLabelText(/^Vencimiento/)).toHaveAttribute('aria-invalid', 'true')
    expect(splitCalls()).toHaveLength(0)

    await typeDate(user, within(part2).getByLabelText(/^Vencimiento/), '2028-06-01')
    expect(within(dialog).getByText(/Suma de las partes: 60/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Repartir' }))
    await waitFor(() => expect(splitCalls()).toHaveLength(1))
    expect(splitCalls()[0].body).toEqual({
      parts: [
        { receivedQty: 40, lot: { number: 'SIM-A', expiryDate: '2027-11-03' } },
        { receivedQty: 20, lot: { number: 'SIM-C', expiryDate: '2028-06-01' } },
      ],
      rowVersion: 'AA==',
    })
    expect(await screen.findByText('Línea repartida en 2 partes.')).toBeInTheDocument()
    expect(await screen.findByText('Línea del documento en 3 partes')).toBeInTheDocument()
    expect(screen.getByText('↳ parte 3')).toBeInTheDocument()
  })

  it('agregar y quitar partes (mínimo dos); vencimiento cercano solo avisa', async () => {
    const user = userEvent.setup()
    wrap()
    await user.click(within(rowOf(await screen.findByText('↳ parte 1'))).getByRole('button', { name: 'Repartir en varias posiciones o lotes' }))
    const dialog = await screen.findByRole('dialog', { name: 'Repartir MPR-30212' })
    expect(within(dialog).queryByRole('button', { name: /Quitar la parte/ })).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Agregar parte' }))
    expect(within(dialog).getByRole('group', { name: /Parte 3/ })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Quitar la parte 3' }))
    expect(within(dialog).queryByRole('group', { name: /Parte 3/ })).toBeNull()
    const part2 = within(dialog).getByRole('group', { name: /Parte 2/ })
    const expiry = within(part2).getByLabelText(/^Vencimiento/)
    await user.clear(expiry)
    await typeDate(user, expiry, inDays(-3))
    expect(within(part2).getByText('Este lote ya venció hace 3 días: revise la fecha o aparte la mercancía.')).toBeInTheDocument()
  })

  it('idioma sin reiniciar: el error de una parte se vuelve a escribir en inglés', async () => {
    const user = userEvent.setup()
    wrap()
    await user.click(within(rowOf(await screen.findByText('↳ parte 1'))).getByRole('button', { name: 'Repartir en varias posiciones o lotes' }))
    const dialog = await screen.findByRole('dialog', { name: 'Repartir MPR-30212' })
    const part2 = within(dialog).getByRole('group', { name: /Parte 2/ })
    await user.type(within(part2).getByLabelText(/^Cantidad/), '5')
    await user.clear(within(part2).getByLabelText(/^Vencimiento/))
    await user.click(within(dialog).getByRole('button', { name: 'Repartir' }))
    expect(await within(part2).findByText('El producto MPR-30212 se controla por lote: indique la fecha de vencimiento del lote.')).toBeInTheDocument()
    try {
      act(() => setLang('en'))
      expect(await screen.findByText("Product MPR-30212 is lot-tracked: specify the lot's expiration date.")).toBeInTheDocument()
    } finally {
      act(() => setLang('es'))
    }
    expect(splitCalls()).toHaveLength(0)
  })

  it('errores del servidor: el de una parte bajo su campo; el 409 arriba', async () => {
    const user = userEvent.setup()
    wrap()
    await user.click(within(rowOf(await screen.findByText('↳ parte 1'))).getByRole('button', { name: 'Repartir en varias posiciones o lotes' }))
    const dialog = await screen.findByRole('dialog', { name: 'Repartir MPR-30212' })
    const part2 = within(dialog).getByRole('group', { name: /Parte 2/ })
    await user.type(within(part2).getByLabelText(/^Cantidad/), '5')
    mock.splitStatus = 400
    await user.click(within(dialog).getByRole('button', { name: 'Repartir' }))
    expect(await within(part2).findByText('El lote SIM-C ya existe con otras fechas; corrija las fechas o use otro número de lote.')).toBeInTheDocument()
    mock.splitStatus = 409
    await user.click(within(dialog).getByRole('button', { name: 'Repartir' }))
    expect(await within(dialog).findByText('El registro fue modificado por otro usuario; recargue e intente de nuevo.')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Repartir MPR-30212' })).toBeInTheDocument()
  })
})
