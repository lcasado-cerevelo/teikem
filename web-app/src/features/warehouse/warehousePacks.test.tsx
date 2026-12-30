// Empaques del producto en el almacén (2026-12-30; casos E19–E22 del diseño) sobre un fetch simulado: cada pantalla usa su empaque (recibo, almacenaje o despacho), sin él todo va
// por unidad, y lo que se guarda o se manda son SIEMPRE unidades.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { Modal } from '../../kernel/ui'
import type { ReceiptDetailDto } from './api'
import { CountQtyModal } from './CountLineModals'
import type { ExitNoticeDto } from './exitNoticeApi'
import { ExitNoticeDispatchModal } from './ExitNoticeDispatchModal'
import { ExitNoticeModal } from './ExitNoticeModal'
import { PackCapture } from './PackQuantity'
import { PickBatchDetailBody } from './PickBatchDetailBody'
import { ReceiptLinesEditor } from './ReceiptLinesEditor'
import { useReceiptLineRows } from './useReceiptLineRows'

interface Call {
  method: string
  url: URL
  body: unknown
}
type Json = Record<string, unknown>
const mock = vi.hoisted(() => ({ calls: [] as Call[], packs: {} as Record<string, unknown> }))
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.clone().text()
    const call = { method: req.method, url, body: text ? JSON.parse(text) : null }
    mock.calls.push(call)
    return new Response(JSON.stringify(route(call)), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const P = 'aaaaaaaa-0000-0000-0000-000000000001'
const R = 'bbbbbbbb-0000-0000-0000-000000000001'
const N = 'cccccccc-0000-0000-0000-000000000001'
const NOTICE = {
  publicId: N,
  number: 'SAL-00001',
  statusCode: 'REQUESTED',
  status: 'Solicitado',
  canModify: true,
  lines: [{ id: 5, productPublicId: P, sku: 'T-1', productName: 'Tornillo', qtyOrdered: 20, qtyReserved: 20, qtyBackordered: 0, qtyShipped: 0, isClosed: false }],
  dispatches: [],
} as ExitNoticeDto
const line = (receivedQty: number): Json => ({ id: 11, productPublicId: P, sku: 'T-1', productName: 'Tornillo', trackingTypeCode: 'NONE', expectedQty: 1440, receivedQty, asnLineId: 7, allocatedToCrossDock: 0 })
const receipt = (receivedQty: number): ReceiptDetailDto => ({ header: { publicId: R, number: 'REC-1', isOpen: true }, lines: [line(receivedQty)] }) as ReceiptDetailDto

function route({ method, url, body }: Call): unknown {
  const p = url.pathname
  const product = { publicId: P, sku: 'T-1', name: 'Tornillo', trackingTypeCode: 'NONE', ...mock.packs }
  if (p === '/api/v1/products') return { total: 1, skip: 0, take: 50, items: [product] }
  if (p === `/api/v1/products/${P}`) return { product }
  if (p === `/api/v1/exit-notices/${N}`) return NOTICE
  if (method === 'PUT' && p.startsWith(`/api/v1/receipts/${R}/lines/`)) return receipt((body as Json).receivedQty as number)
  if (method === 'POST' && p.endsWith('/dispatch')) return { pickBatchNumber: 'EMP-1', notice: NOTICE }
  return []
}

function wrap(node: ReactNode, permissions = ['inventory.view', 'warehouse.receive', 'warehouse.pick', 'exitnotice.create']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={permissions} modules={['WAREHOUSE']}>
          {node}
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}
const sent = (method: string) => mock.calls.filter((c) => c.method === method)

const RECEIVING = { packUomName: 'Tarima', packQty: 480 }
const STORAGE = { storagePackUomName: 'Caja', storagePackQty: 12 }
const DISPATCH = { dispatchPackUomName: 'Paquete', dispatchPackQty: 6 }

beforeEach(() => {
  setLang('es')
  mock.calls = []
  mock.packs = {}
})
afterEach(() => setLang('es'))

describe('Conteo: empaque de almacenaje', () => {
  const countLine = { id: 1, productPublicId: P, sku: 'T-1', productName: 'Tornillo', trackingTypeCode: 'NONE', binCode: 'A-01', countedQty: null }

  it('E19: recibo y despacho en Caja de 12 y almacenaje vacío: la calculadora solo ofrece unidades', async () => {
    mock.packs = { packUomName: 'Caja', packQty: 12, dispatchPackUomName: 'Caja', dispatchPackQty: 12 }
    wrap(<CountQtyModal line={countLine} startInCalculator onSave={async () => {}} onClose={() => {}} />)
    await waitFor(() => expect(mock.calls.some((c) => c.url.pathname === `/api/v1/products/${P}`)).toBe(true))
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByRole('combobox', { name: 'Unidad del bloque 1' })).toBeNull()
    expect(screen.queryByText(/Empaque:/)).toBeNull()
  })

  it('E20: almacenaje en Caja de 12: cuenta en unidades o cajas y guarda unidades', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async () => {})
    mock.packs = { ...RECEIVING, ...STORAGE, ...DISPATCH }
    wrap(<CountQtyModal line={countLine} startInCalculator onSave={onSave} onClose={() => {}} />)
    const unit = await screen.findByRole('combobox', { name: 'Unidad del bloque 1' })
    expect(within(unit).getAllByRole('option').map((o) => o.textContent)).toEqual(['Unidades', 'Caja (de 12)'])
    await user.selectOptions(unit, 'pack')
    await user.type(screen.getByRole('textbox', { name: 'Filas del bloque 1' }), '2')
    await user.type(screen.getByRole('textbox', { name: 'Columnas del bloque 1' }), '3')
    await user.type(screen.getByRole('textbox', { name: 'Sueltas' }), '5')
    expect(screen.getByTestId('quantity-calculator-total')).toHaveTextContent('Total: 77')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSave).toHaveBeenCalledWith({ countedQty: 77, serialNumbers: null })
  })
})

function Editor({ received, editable = true }: { received: number; editable?: boolean }) {
  const r = receiptStable[received]
  const state = useReceiptLineRows(r, { manual: false, editable })
  return <ReceiptLinesEditor receipt={r} state={state} />
}
const receiptStable: Record<number, ReceiptDetailDto> = {
  0: receipt(0),
  965: receipt(965),
  // esta línea ya trae su empaque de recibo
  966: { ...receipt(966), lines: receipt(966).lines!.map((l) => ({ ...l, ...RECEIVING })) },
}

describe('Recibo: empaque de recibo', () => {
  it('E21: 3 tarimas de 480 entran como 1440 unidades', async () => {
    const user = userEvent.setup()
    mock.packs = { ...RECEIVING, ...STORAGE, ...DISPATCH }
    wrap(<Editor received={0} />)
    await user.click(await screen.findByRole('button', { name: 'Por empaque: Recibido de la línea 1' }))
    const dialog = screen.getByRole('dialog', { name: 'Cantidad por empaque: Tarima de 480' })
    const packs = within(dialog).getByRole('textbox', { name: 'Cuántos empaques (Tarima de 480)' })
    expect(packs).toHaveFocus()
    expect(within(dialog).getByRole('button', { name: 'Usar el total' })).toBeDisabled()
    await user.type(packs, '3')
    await user.click(within(dialog).getByRole('button', { name: 'Usar el total (1440)' }))
    await waitFor(() => expect(sent('PUT')).toHaveLength(1))
    expect(sent('PUT')[0].body).toMatchObject({ receivedQty: 1440 })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByText('= 3 × Tarima de 480')).toBeInTheDocument()
  })

  it('en unidades se sigue pudiendo, y de solo lectura muestra el equivalente con lo suelto', async () => {
    mock.packs = RECEIVING
    const { unmount } = wrap(<Editor received={965} />)
    expect(await screen.findByText('= 2 × Tarima de 480 + 5 sueltas')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Recibido de la línea 1' })).toHaveValue('965')
    unmount()
    wrap(<Editor received={965} editable={false} />)
    expect(await screen.findByText('= 2 × Tarima de 480 + 5 sueltas')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Por empaque/ })).toBeNull()
  })

  it('sin empaque de recibo (aunque tenga los otros) no se ofrece; sin inventory.view tampoco se consulta', async () => {
    mock.packs = { ...STORAGE, ...DISPATCH }
    const { unmount } = wrap(<Editor received={0} />)
    await waitFor(() => expect(mock.calls.some((c) => c.url.pathname === '/api/v1/products')).toBe(true))
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByRole('button', { name: /Por empaque/ })).toBeNull()
    unmount()
    mock.calls = []
    wrap(<Editor received={0} />, ['warehouse.receive'])
    await screen.findByRole('textbox', { name: 'Recibido de la línea 1' })
    expect(mock.calls.some((c) => c.url.pathname === '/api/v1/products')).toBe(false)
  })
})

describe('Despacho y aviso de salida: empaque de despacho', () => {
  beforeEach(() => {
    mock.packs = { ...RECEIVING, ...STORAGE, ...DISPATCH }
  })

  it('E22: el despacho muestra el equivalente en paquetes, deja capturar por paquete y manda unidades', async () => {
    const user = userEvent.setup()
    wrap(<ExitNoticeDispatchModal notice={NOTICE} onClose={() => {}} />)
    expect((await screen.findAllByText('= 3 × Paquete de 6 + 2 sueltas')).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Ajustar cantidades' }))
    await user.click(screen.getByRole('button', { name: 'Por empaque: Cantidad a despachar de T-1' }))
    const dialog = screen.getByRole('dialog', { name: 'Cantidad por empaque: Paquete de 6' })
    // arranca con lo que había: 20 = 3 paquetes y 2 sueltas
    const packs = within(dialog).getByRole('textbox', { name: 'Cuántos empaques (Paquete de 6)' })
    expect(packs).toHaveValue('3')
    const loose = within(dialog).getByRole('textbox', { name: 'Unidades sueltas' })
    expect(loose).toHaveValue('2')
    await user.clear(loose)
    await user.click(within(dialog).getByRole('button', { name: 'Usar el total (18)' }))
    expect(screen.getByRole('spinbutton', { name: 'Cantidad a despachar de T-1' })).toHaveValue(18)
    await user.click(screen.getByRole('button', { name: 'Despachar' }))
    await waitFor(() => expect(sent('POST')).toHaveLength(1))
    expect(sent('POST')[0].body).toMatchObject({ lines: [{ lineId: 5, quantity: 18 }] })
  })

  it('la ficha del aviso y la de la recolección muestran el equivalente bajo la cantidad (también en inglés)', async () => {
    setLang('en')
    const { unmount } = wrap(<ExitNoticeModal publicId={N} onClose={() => {}} />)
    expect((await screen.findAllByText('= 3 × Paquete of 6 + 2 loose')).length).toBeGreaterThan(0)
    unmount()
    wrap(<PickBatchDetailBody batch={{ publicId: 'x', lines: [{ id: 1, productPublicId: P, sku: 'T-1', productName: 'Tornillo', quantity: 12, binCode: 'A-01' }] }} />)
    expect(await screen.findByText('= 2 × Paquete of 6')).toBeInTheDocument()
  })

  it('2026-12-30: con el empaque en la LÍNEA se ve sin inventory.view y sin leer el producto (despacho, conteo y recibo)', async () => {
    const lines = NOTICE.lines!.map((l) => ({ ...l, ...DISPATCH }))
    const { unmount } = wrap(<ExitNoticeDispatchModal notice={{ ...NOTICE, lines }} onClose={() => {}} />, ['warehouse.pick'])
    expect(screen.getAllByText('= 3 × Paquete de 6 + 2 sueltas').length).toBeGreaterThan(0)
    unmount()
    const count = { id: 1, productPublicId: P, sku: 'T-1', productName: 'Tornillo', trackingTypeCode: 'NONE', binCode: 'A-01', countedQty: null, ...STORAGE }
    const second = wrap(<CountQtyModal line={count} startInCalculator onSave={async () => {}} onClose={() => {}} />, ['warehouse.pick'])
    expect(within(screen.getByRole('combobox', { name: 'Unidad del bloque 1' })).getAllByRole('option').map((o) => o.textContent)).toEqual(['Unidades', 'Caja (de 12)'])
    second.unmount()
    wrap(<Editor received={966} />, ['warehouse.receive'])
    expect(screen.getByText('= 2 × Tarima de 480 + 6 sueltas')).toBeInTheDocument()
    expect(mock.calls.filter((c) => c.url.pathname.startsWith('/api/v1/products'))).toEqual([])
  })

  it('Escape cierra solo la captura por empaque, no la ventana de abajo', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(
      <Modal open title="De abajo" onClose={onClose}>
        <PackCapture pack={{ name: 'Caja', qty: 12 }} quantity={null} label="Cantidad" onUse={() => {}} />
      </Modal>,
    )
    await user.click(screen.getByRole('button', { name: 'Por empaque: Cantidad' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    await user.keyboard('{Escape}')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(onClose).not.toHaveBeenCalled()
  })
})
