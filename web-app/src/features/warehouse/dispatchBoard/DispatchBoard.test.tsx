// Lote 264 — tablero de despacho por orden sobre un fetch simulado: con el modo ORDER, «Recolección y empaque» muestra arriba la lista por documento / por movimiento
// (sin recolección libre, Maestras, «Recolectar juntos» ni Empacar) y debajo «Sale hoy» / «Sale después» y «Despachados»; el filtro único viaja al API; «Imprimir todas»
// imprime TODAS las de las dos columnas en el orden del tablero y en UN solo PDF (más de 100: aviso con confirmación y tandas de 100); el ícono de imprimir imprime una;
// «Recolectar» despacha la orden sin la pregunta de después y el tablero se vuelve a leer; «Despacho manual» solo con la exigencia FREE. En el modo BATCH la pantalla
// queda como siempre. Plegables (2026-12-11): la lista de arriba y «Despachados» salen cerrados (el tablero abierto), se abren y cierran con clic y con teclado,
// la lista de arriba no consulta hasta abrirse, el filtro único ya filtró «Despachados» aunque esté cerrado y un panel abierto no se cierra al refrescar.
// «Solo con pendiente por sacar» sale marcado en «Por documento» (solo en este modo) y, si se desmarca, sigue desmarcado al cerrar y abrir.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../../kernel/access'
import { setLang } from '../../../kernel/i18n/i18n'
import PickBatchListScreen from '../PickBatchListScreen'

interface Call {
  method: string
  url: URL
  body: unknown
}
const mock = vi.hoisted(() => ({
  calls: [] as Call[],
  mode: 'ORDER',
  requirement: 'FREE',
  dispatched: false,
  /** Órdenes de más en «Sale después» (para probar más de 100). */
  extraLater: 0,
  printed: [] as { pages: number; fileName: string }[],
}))

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = await req.clone().text()
    const body = text ? JSON.parse(text) : undefined
    mock.calls.push({ method: req.method, url, body })
    const [status, out] = route(req.method, url, body)
    return new Response(JSON.stringify(out), { status, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

// la impresión real abre el diálogo del navegador: aquí se arma el PDF (make) y se cuenta
vi.mock('../../printing/printActions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../printing/printActions')>()
  return {
    ...actual,
    printWith: async (_printer: unknown, make: (rotate: boolean) => Promise<{ getNumberOfPages: () => number }>, fileName: string) => {
      const doc = await make(true)
      mock.printed.push({ pages: doc.getNumberOfPages(), fileName })
      return { via: 'browser' }
    },
  }
})

const O1 = 'aaaaaaaa-0000-0000-0000-000000000001'
const O2 = 'aaaaaaaa-0000-0000-0000-000000000002'
const O3 = 'aaaaaaaa-0000-0000-0000-000000000003'
const O4 = 'aaaaaaaa-0000-0000-0000-000000000004'
const TODAY_ITEMS = [
  { publicId: O1, number: 'OV-00011', status: 'REQUESTED', statusLabel: 'Solicitada', clientName: 'Farmacia Central', clientCode: 'C-001', deliveryMode: 'DELIVERY', dispatchZoneCode: 'Z-SJ', zoneGroupCode: 'METRO', dispatchDay: 'TODAY', isUrgent: true, lineCount: 2, qtyReserved: 5, total: 120.5, dispatchDocumentNumber: 'DSP-00001', dispatchDocumentPrintCount: 1 },
  { publicId: O2, number: 'OV-00012', status: 'REQUESTED', statusLabel: 'Solicitada', clientName: 'Colmado Dos', deliveryMode: 'PICKUP', dispatchDay: 'TODAY', lineCount: 1, qtyReserved: 2, total: 10 },
]
const LATER_ITEMS = [{ publicId: O3, number: 'OV-00013', status: 'REQUESTED', statusLabel: 'Solicitada', clientName: 'Colmado La Isla', deliveryMode: 'DELIVERY', dispatchZoneCode: 'Z-SUR', zoneGroupCode: 'ISLA', dispatchDate: '2026-12-10', dispatchDay: 'LATER', afterCutoff: true, lineCount: 1, qtyReserved: 1, total: 9.5 }]
const DISPATCHED = [{ publicId: O4, number: 'OV-00009', status: 'SHIPPED', statusLabel: 'Despachada', clientName: 'Super Uno', deliveryMode: 'DELIVERY', dispatchZoneCode: null, lineCount: 1, qtyReserved: 0, qtyShipped: 4, total: 40, lastCollectedAtUtc: '2026-12-09T15:00:00', pickBatchNumbers: ['EMP-00004'], dispatchDocumentNumber: 'DSP-00002', dispatchDocumentPrintCount: 3 }]

const docOf = (id: string, i: number) => ({ publicId: `d${i}`, number: `DSP-0000${i + 1}`, printCount: 1, orderPublicId: id, orderNumber: `OV-${i}`, clientName: 'X', deliveryMode: 'PICKUP', lines: [], taxes: [], subtotal: 0, taxAmount: 0, shippingCharge: 0, total: 0 })
const extraId = (i: number) => `bbbbbbbb-0000-0000-0000-${String(i).padStart(12, '0')}`
const extraLater = () =>
  Array.from({ length: mock.extraLater }, (_, i) => ({ publicId: extraId(i), number: `OV-1${String(i).padStart(4, '0')}`, status: 'REQUESTED', clientName: 'Lote', deliveryMode: 'PICKUP', dispatchDate: '2026-12-10', dispatchDay: 'LATER', lineCount: 1, qtyReserved: 1, total: 1 }))

function route(method: string, url: URL, body: unknown): [number, unknown] {
  const p = url.pathname
  if (p === '/api/v1/tenant/settings') return [200, { salesDispatchMode: mock.mode, dispatchRequirement: mock.requirement }]
  if (p === '/api/v1/sales-dispatch/board')
    return [200, { today: mock.dispatched ? TODAY_ITEMS.slice(1) : TODAY_ITEMS, later: [...LATER_ITEMS, ...extraLater()], dispatched: { items: DISPATCHED, total: 1, skip: 0, take: 25 }, companyToday: '2026-12-09', from: '2026-12-09', to: '2026-12-09' }]
  if (p === '/api/v1/sales-dispatch/documents' && method === 'POST') return [200, ((body as { orderPublicIds: string[] }).orderPublicIds ?? []).map(docOf)]
  if (p === '/api/v1/pick-batches/documents') return [200, { total: 0, skip: 0, take: 25, items: [] }]
  if (p === '/api/v1/pick-batches') return [200, { total: 0, skip: 0, take: 25, items: [] }]
  if (p === `/api/v1/sales-orders/${O1}`) return [200, { publicId: O1, number: 'OV-00011', status: 'REQUESTED', clientPublicId: 'c1', lines: [{ id: 1, sku: 'GUANTE-M', productName: 'Guantes', qtyReserved: 5 }] }]
  if (p === `/api/v1/sales-orders/${O1}/dispatch` && method === 'POST') {
    mock.dispatched = true
    return [200, { pickBatchPublicId: 'b1', pickBatchNumber: 'EMP-00010' }]
  }
  if (p === '/api/v1/printing/station-options') return [200, { printers: [] }]
  return [200, []]
}

const PERMS = ['inventory.view', 'pickbatches.view', 'sales.view', 'warehouse.pick', 'warehouse.issue']

function wrap(permissions = PERMS) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter initialEntries={['/warehouse/pick-batches']}>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={permissions} modules={['WMS_LOTSERIAL', 'SALES_ORDERS']}>
          <Routes>
            <Route path="/warehouse/pick-batches" element={<PickBatchListScreen />} />
          </Routes>
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

const boardGets = () => mock.calls.filter((c) => c.method === 'GET' && c.url.pathname === '/api/v1/sales-dispatch/board')
const docGets = () => mock.calls.filter((c) => c.method === 'GET' && c.url.pathname === '/api/v1/pick-batches/documents')
const column = (name: string) => screen.getByRole('region', { name: new RegExp(`^${name}`) })
/** La sección del panel plegable con ese título y su flecha. */
const panelOf = (title: string) => screen.getByRole('heading', { name: title, level: 2 }).closest('section') as HTMLElement
const foldOf = (title: string) => within(panelOf(title)).getAllByRole('button', { name: /^(Abrir|Cerrar) el panel$/ })[0]
async function openPanel(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(foldOf(title))
  expect(foldOf(title)).toHaveAttribute('aria-expanded', 'true')
}

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.calls = []
  mock.mode = 'ORDER'
  mock.requirement = 'FREE'
  mock.dispatched = false
  mock.extraLater = 0
  mock.printed = []
  window.localStorage.clear()
})

describe('Tablero de despacho por orden (modo ORDER)', () => {
  it('arriba la lista por documento / por movimiento; sin recolección libre, Maestras ni «Recolectar juntos»; debajo las dos columnas y Despachados', async () => {
    const user = userEvent.setup()
    wrap()
    expect(await screen.findByText('OV-00011')).toBeInTheDocument()
    await openPanel(user, 'Documentos y movimientos')
    expect(screen.getByRole('tab', { name: 'Por documento' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Por movimiento' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Cargas' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Recolectar juntos' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Recolectar (bajar de inventario)' })).toBeNull()
    // «Despacho manual» en una ventana (la exigencia es FREE y hay warehouse.issue)
    expect(screen.getByRole('button', { name: 'Despacho manual' })).toBeInTheDocument()

    const today = column('Sale hoy')
    expect(within(today).getByText('OV-00011')).toBeInTheDocument()
    expect(within(today).getByText('Urgente')).toBeInTheDocument()
    expect(within(today).getByText('Z-SJ · METRO')).toBeInTheDocument()
    expect(within(today).getByText('$120.50')).toBeInTheDocument()
    expect(within(today).getByText('DSP-00001 · impreso 1')).toBeInTheDocument()
    expect(within(today).getByText('Recoge')).toBeInTheDocument()
    expect(within(today).getByRole('button', { name: 'Recolectar la orden OV-00011' })).toBeInTheDocument()
    expect(within(today).getByRole('button', { name: 'Recolectar la orden OV-00012' })).toBeInTheDocument()
    expect(within(today).getByRole('button', { name: 'Imprimir el documento de despacho de OV-00012' })).toBeInTheDocument()
    // las que esperan la aprobación del cliente ya no llegan del servidor: no hay distintivo que mostrar
    expect(screen.queryByText('Cliente nuevo pendiente de aprobación')).toBeNull()

    const later = column('Sale después')
    expect(within(later).getByText('OV-00013')).toBeInTheDocument()
    expect(within(later).getByText('Entró después del corte')).toBeInTheDocument()

    // Despachados: tabla paginada por el servidor con la reimpresión
    await openPanel(user, 'Despachados')
    const table = screen.getByRole('table', { name: 'Despachados' })
    expect(within(table).getByText('OV-00009')).toBeInTheDocument()
    expect(within(table).getByText('EMP-00004')).toBeInTheDocument()
    expect(within(table).getByText('Sin zona')).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'Reimprimir el documento de despacho' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Imprimir todas (3)' })).toBeEnabled()
  })

  it('UN solo filtro para las tres listas: urgentes, «Sin zona» del Nivel y el buscador viajan en la misma consulta', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    const first = boardGets()[0].url.searchParams
    expect(first.get('from')).toBe(first.get('to'))
    await user.click(screen.getByRole('switch', { name: 'Solo urgentes' }))
    await waitFor(() => expect(boardGets().at(-1)!.url.searchParams.get('urgentOnly')).toBe('true'))
    await user.click(screen.getByRole('button', { name: /^Nivel/ }))
    await user.click(await screen.findByRole('option', { name: 'Sin zona' }))
    await waitFor(() => expect(boardGets().at(-1)!.url.searchParams.get('noZone')).toBe('true'))
    await user.keyboard('{Escape}')
    await user.type(screen.getByPlaceholderText('Buscar por número de orden o cliente…'), 'Farmacia')
    await waitFor(() => expect(boardGets().at(-1)!.url.searchParams.get('search')).toBe('Farmacia'))
    // el mismo filtro sigue puesto (urgentes) y la página de Despachados vuelve a la 1
    const last = boardGets().at(-1)!.url.searchParams
    expect(last.get('urgentOnly')).toBe('true')
    expect(last.get('skip')).toBe('0')
  })

  it('«Imprimir todas» pide los documentos de las dos columnas en el orden del tablero y arma UN solo PDF, sin aviso; el ícono imprime una sola', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    await user.click(screen.getByRole('button', { name: 'Imprimir todas (3)' }))
    await waitFor(() => expect(mock.printed).toHaveLength(1))
    expect(screen.queryByRole('dialog')).toBeNull()
    const post = mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/sales-dispatch/documents')
    expect(post[0].body).toEqual({ orderPublicIds: [O1, O2, O3] })
    expect(mock.printed[0].pages).toBe(3)
    expect(mock.printed[0].fileName).toMatch(/^documentos-de-despacho-3-\d{4}-\d{2}-\d{2}\.pdf$/)

    await user.click(within(column('Sale después')).getByRole('button', { name: 'Imprimir el documento de despacho de OV-00013' }))
    await waitFor(() => expect(mock.printed).toHaveLength(2))
    const again = mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/sales-dispatch/documents')
    expect(again.at(-1)!.body).toEqual({ orderPublicIds: [O3] })
    expect(mock.printed[1].fileName).toMatch(/^documento-de-despacho-dsp-00001-/)
  })

  it('más de 100: avisa con el total y las tandas, «Cancelar» no imprime y «Imprimir las N» pide TODAS en tandas de 100 en orden y arma UN solo PDF', async () => {
    mock.extraLater = 230
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    const posts = () => mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/api/v1/sales-dispatch/documents')
    await user.click(screen.getByRole('button', { name: 'Imprimir todas (233)' }))
    let dlg = await screen.findByRole('dialog', { name: '¿Imprimir las 233 órdenes?' })
    expect(within(dlg).getByText(/Son 233 órdenes: se imprimen todas en 3 tandas de hasta 100/)).toBeInTheDocument()
    await user.click(within(dlg).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(posts()).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Imprimir todas (233)' }))
    dlg = await screen.findByRole('dialog', { name: '¿Imprimir las 233 órdenes?' })
    await user.click(within(dlg).getByRole('button', { name: 'Imprimir las 233' }))
    await waitFor(() => expect(mock.printed).toHaveLength(1), { timeout: 15000 })
    const sent = posts().map((c) => (c.body as { orderPublicIds: string[] }).orderPublicIds)
    expect(sent.map((b) => b.length)).toEqual([100, 100, 33])
    const expected = [O1, O2, O3, ...Array.from({ length: 230 }, (_, i) => extraId(i))]
    expect(sent.flat()).toEqual(expected)
    expect(mock.printed[0].pages).toBe(233)
    expect(mock.printed[0].fileName).toMatch(/^documentos-de-despacho-233-/)
  }, 30000)

  it('«Recolectar» abre el despacho de la orden, despacha SIN la pregunta de después y la orden sale de «Sale hoy»', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    const before = boardGets().length
    await user.click(within(column('Sale hoy')).getByRole('button', { name: 'Recolectar la orden OV-00011' }))
    const dlg = await screen.findByRole('dialog', { name: /Despachar la orden OV-00011/ })
    expect(within(dlg).getByLabelText('Cantidad a despachar de GUANTE-M')).toHaveValue('5')
    await user.click(within(dlg).getByRole('button', { name: 'Despachar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByText('¿Qué sigue con lo despachado?')).toBeNull()
    await waitFor(() => expect(boardGets().length).toBeGreaterThan(before))
    await waitFor(() => expect(within(column('Sale hoy')).queryByText('OV-00011')).toBeNull())
  })

  it('con la exigencia de documento no hay «Despacho manual»', async () => {
    mock.requirement = 'SALES_ORDER'
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    await openPanel(user, 'Documentos y movimientos')
    expect(await screen.findByRole('tab', { name: 'Por documento' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Despacho manual' })).toBeNull()
  })

  it('«Despacho manual» abre la ventana solo en modo manual (sin recolección libre)', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    await openPanel(user, 'Documentos y movimientos')
    await user.click(screen.getByRole('button', { name: 'Despacho manual' }))
    const dlg = await screen.findByRole('dialog', { name: 'Despacho manual (sin documento)' })
    expect(within(dlg).queryByRole('button', { name: 'Recolectar (bajar de inventario)' })).toBeNull()
    expect(within(dlg).queryByRole('switch')).toBeNull()
    expect(within(dlg).getByLabelText(/Motivo/)).toBeInTheDocument()
  })

  it('al entrar: la lista de arriba y «Despachados» CERRADOS con su resumen, el tablero abierto, y la lista de arriba sin consultar hasta abrirla', async () => {
    wrap()
    expect(await screen.findByText('OV-00011')).toBeVisible()
    expect(foldOf('Documentos y movimientos')).toHaveAttribute('aria-expanded', 'false')
    expect(foldOf('Despachados')).toHaveAttribute('aria-expanded', 'false')
    expect(panelOf('Documentos y movimientos')).toHaveClass('kit-collapsed')
    expect(panelOf('Despachados')).toHaveClass('kit-collapsed')
    // el tablero no se pliega: filtro, «Imprimir todas» y las columnas a la vista
    expect(within(panelOf('Tablero de despacho')).queryByRole('button', { name: /^(Abrir|Cerrar) el panel$/ })).toBeNull()
    expect(screen.getByRole('switch', { name: 'Solo urgentes' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Imprimir todas (3)' })).toBeVisible()
    // resúmenes de una línea: arriba sin datos todavía (no se pidió nada), «Despachados» con lo que ya trajo el tablero
    expect(screen.getByText('Las recolecciones por documento y por movimiento. Ábralo para ver la lista.')).toBeInTheDocument()
    expect(await screen.findByText('Órdenes despachadas hoy: 1')).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Por documento' })).toBeNull()
    expect(docGets()).toHaveLength(0)
    // la flecha nombra su panel (aria-describedby = título) y controla el cuerpo
    const fold = foldOf('Despachados')
    expect(fold).toHaveAccessibleDescription('Despachados')
    expect(document.getElementById(fold.getAttribute('aria-controls')!)).toHaveClass('kit-body-off')
  })

  it('se abren y se cierran con clic (flecha o título) y con el teclado (Intro y Espacio)', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    // clic en el título de «Despachados»
    await user.click(screen.getByRole('heading', { name: 'Despachados', level: 2 }))
    expect(foldOf('Despachados')).toHaveAttribute('aria-expanded', 'true')
    expect(within(screen.getByRole('table', { name: 'Despachados' })).getByText('OV-00009')).toBeVisible()
    expect(screen.queryByText('Órdenes despachadas hoy: 1')).toBeNull()
    await user.click(foldOf('Despachados'))
    expect(foldOf('Despachados')).toHaveAttribute('aria-expanded', 'false')
    // teclado: foco en la flecha de arriba, Intro abre (y monta la lista), Espacio cierra
    foldOf('Documentos y movimientos').focus()
    await user.keyboard('{Enter}')
    expect(foldOf('Documentos y movimientos')).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByRole('tab', { name: 'Por documento' })).toBeVisible()
    await waitFor(() => expect(docGets().length).toBeGreaterThan(0))
    expect(foldOf('Documentos y movimientos')).toHaveFocus()
    await user.keyboard(' ')
    expect(foldOf('Documentos y movimientos')).toHaveAttribute('aria-expanded', 'false')
    // ya cargada, el resumen dice cuántos documentos hay
    expect(screen.getByText('Documentos: 0')).toBeInTheDocument()
  })

  it('el filtro único filtra «Despachados» aunque esté cerrado (al abrirlo ya viene filtrado) y un panel abierto no se cierra al refrescar el tablero', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    await user.click(screen.getByRole('switch', { name: 'Solo urgentes' }))
    await waitFor(() => expect(boardGets().at(-1)!.url.searchParams.get('urgentOnly')).toBe('true'))
    // «Despachados» sale de la misma consulta: al abrirlo no se pide nada de más
    const before = boardGets().length
    await openPanel(user, 'Despachados')
    expect(boardGets()).toHaveLength(before)
    expect(within(screen.getByRole('table', { name: 'Despachados' })).getByText('OV-00009')).toBeVisible()
    // «Recolectar» vuelve a leer el tablero: «Despachados» sigue abierto
    await user.click(within(column('Sale hoy')).getByRole('button', { name: 'Recolectar la orden OV-00011' }))
    const dlg = await screen.findByRole('dialog', { name: /Despachar la orden OV-00011/ })
    await user.click(within(dlg).getByRole('button', { name: 'Despachar' }))
    await waitFor(() => expect(boardGets().length).toBeGreaterThan(before))
    await waitFor(() => expect(within(column('Sale hoy')).queryByText('OV-00011')).toBeNull())
    expect(foldOf('Despachados')).toHaveAttribute('aria-expanded', 'true')
    // al volver de la pestaña Reabasto sigue abierto (no se recuerda entre visitas, pero sí mientras sigue en la pantalla)
    await user.click(screen.getByRole('tab', { name: 'Reabasto' }))
    await user.click(screen.getByRole('tab', { name: 'Recolecciones' }))
    await screen.findByRole('switch', { name: 'Solo urgentes' })
    expect(foldOf('Despachados')).toHaveAttribute('aria-expanded', 'true')
    expect(foldOf('Documentos y movimientos')).toHaveAttribute('aria-expanded', 'false')
  })

  it('«Solo con pendiente por sacar» sale MARCADO en «Por documento» y, si se desmarca, sigue desmarcado al cerrar y abrir y al cambiar de vista', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    await openPanel(user, 'Documentos y movimientos')
    const pending = await screen.findByRole('switch', { name: 'Solo con pendiente por sacar' })
    expect(pending).toBeChecked()
    await waitFor(() => expect(docGets().at(-1)!.url.searchParams.get('pendingOnly')).toBe('true'))
    await user.click(pending)
    await waitFor(() => expect(docGets().at(-1)!.url.searchParams.get('pendingOnly')).toBeNull())
    await user.click(foldOf('Documentos y movimientos'))
    await user.click(foldOf('Documentos y movimientos'))
    expect(screen.getByRole('switch', { name: 'Solo con pendiente por sacar' })).not.toBeChecked()
    await user.click(screen.getByRole('tab', { name: 'Por movimiento' }))
    await user.click(screen.getByRole('tab', { name: 'Por documento' }))
    expect(await screen.findByRole('switch', { name: 'Solo con pendiente por sacar' })).not.toBeChecked()
  })

  it('«Despachados» tiene SU filtro (Desde/Hasta y buscador): viaja como from/to y dispatchedSearch, no cambia las columnas, y el tablero ya no tiene Desde/Hasta', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('OV-00011')
    const board = panelOf('Tablero de despacho')
    // el filtro del tablero: nivel, zona, solo urgentes, buscador (sin Desde/Hasta)
    expect(within(board).queryByText('Recolectadas')).toBeNull()
    expect(within(board).getByRole('switch', { name: 'Solo urgentes' })).toBeInTheDocument()
    expect(within(board).getByPlaceholderText('Buscar por número de orden o cliente…')).toBeInTheDocument()
    await user.type(within(board).getByPlaceholderText('Buscar por número de orden o cliente…'), 'Colmado')
    await waitFor(() => expect(boardGets().at(-1)!.url.searchParams.get('search')).toBe('Colmado'))
    await openPanel(user, 'Despachados')
    const done = panelOf('Despachados')
    expect(within(done).getByText('Recolectadas')).toBeInTheDocument()
    await user.type(within(done).getByPlaceholderText('Buscar orden o cliente…'), 'OV-00009')
    await waitFor(() => expect(boardGets().at(-1)!.url.searchParams.get('dispatchedSearch')).toBe('OV-00009'))
    // el del tablero sigue puesto (se suman) y las columnas no cambian
    expect(boardGets().at(-1)!.url.searchParams.get('search')).toBe('Colmado')
    expect(within(column('Sale hoy')).getByText('OV-00011')).toBeInTheDocument()
    // su Limpiar solo limpia lo suyo
    await user.click(within(done).getByRole('button', { name: 'Limpiar' }))
    await waitFor(() => expect(boardGets().at(-1)!.url.searchParams.get('dispatchedSearch')).toBeNull())
    expect(boardGets().at(-1)!.url.searchParams.get('search')).toBe('Colmado')
  })

  it('sin sales.view no se ve el tablero (solo la lista de arriba)', async () => {
    const user = userEvent.setup()
    wrap(['inventory.view', 'pickbatches.view', 'warehouse.pick'])
    await screen.findByRole('heading', { name: 'Documentos y movimientos', level: 2 })
    await openPanel(user, 'Documentos y movimientos')
    expect(await screen.findByRole('tab', { name: 'Por documento' })).toBeInTheDocument()
    expect(screen.queryByText('Tablero de despacho')).toBeNull()
    expect(boardGets()).toHaveLength(0)
  })
})

describe('Modo por lotes (BATCH): la pantalla de siempre', () => {
  it('recolección libre a la izquierda, Cargas y «Recolectar juntos»; sin tablero', async () => {
    mock.mode = 'BATCH'
    wrap()
    expect(await screen.findByRole('button', { name: 'Recolectar (bajar de inventario)' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Cargas' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recolectar juntos' })).toBeInTheDocument()
    expect(screen.queryByText('Tablero de despacho')).toBeNull()
    expect(boardGets()).toHaveLength(0)
    // sin plegables: la lista de la derecha abierta como siempre y «Solo con pendiente por sacar» sin marcar
    expect(screen.queryByRole('button', { name: /^(Abrir|Cerrar) el panel$/ })).toBeNull()
    expect(screen.queryByText('Documentos y movimientos')).toBeNull()
    expect(await screen.findByRole('switch', { name: 'Solo con pendiente por sacar' })).not.toBeChecked()
    await waitFor(() => expect(docGets().length).toBeGreaterThan(0))
    expect(docGets().at(-1)!.url.searchParams.get('pendingOnly')).toBeNull()
  })
})
