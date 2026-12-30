// Lote 221 (P1) — pestaña «Precios y ofertas» sobre un fetch simulado: listas con su estado calculado, permisos (sales.view ve, sales.pricelist edita),
// validación antes de enviar, el cuerpo de crear y el mensaje del servidor tal cual al publicar. Las ofertas (lote 229) se prueban en OffersScreen.test.tsx.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { PriceListsTab } from './PriceListsTab'

interface Call {
  method: string
  url: URL
  body: unknown
}
const mock = vi.hoisted(() => ({ calls: [] as Call[], publish: null as null | (() => Response) }))
const SPECIAL_LIST = '2d2d2d2d-0000-0000-0000-000000000009'
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const text = req.method === 'GET' ? '' : await req.text()
    const call = { method: req.method, url: new URL(req.url), body: text ? JSON.parse(text) : undefined }
    mock.calls.push(call)
    const body = route(call)
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const L1 = 'cccccccc-0000-0000-0000-000000000001'
const L2 = 'cccccccc-0000-0000-0000-000000000002'
const LIST = (publicId: string, name: string, state: string, extra: object = {}) => ({
  publicId, name, validFrom: '2026-11-01', validTo: null, isPublished: state !== 'DRAFT', state, appliesToAll: true, itemCount: 2, clientCount: 0, isActive: true, createdAtUtc: '2026-11-01T00:00:00', ...extra,
})
const DETAIL = (publicId: string, name: string, state: string) => ({
  publicId, name, validFrom: '2026-11-01', validTo: null, isPublished: state !== 'DRAFT', state, appliesToAll: true, notes: null, isActive: true, clients: [], createdAtUtc: '2026-11-01T00:00:00',
  items: [{ id: 7, productPublicId: 'p1', sku: 'KIT-1', productName: 'Kit uno', isKit: true, isPromotion: false, price: 9.5, effectiveImagePublicId: null, productSalePrice: 12, productIsActive: true }],
})

function route({ method, url }: Call): unknown {
  const p = url.pathname
  if (method === 'GET' && p === '/api/v1/price-lists')
    return [LIST(L1, 'Base 2026', 'ACTIVE'), LIST(L2, 'Navidad', 'DRAFT'), ...(url.searchParams.get('includeSpecial') === 'true' ? [LIST(SPECIAL_LIST, 'Precio especial Walgreens', 'ACTIVE', { appliesToAll: false, chainCount: 1, specialOwnerKind: 'CHAIN', specialOwnerName: 'Walgreens' })] : [])]
  if (method === 'GET' && p === `/api/v1/price-lists/${SPECIAL_LIST}`)
    return { ...DETAIL(SPECIAL_LIST, 'Precio especial Walgreens', 'ACTIVE'), appliesToAll: false, chains: [], specialOwnerKind: 'CHAIN', specialOwnerPublicId: 'h1', specialOwnerName: 'Walgreens', warnings: [{ code: 'SPECIAL_ABOVE_GENERAL', message: 'El precio especial pone KIT-1 más caro que la lista general.', productPublicId: 'p1' }] }
  if (method === 'GET' && p === `/api/v1/price-lists/${L2}`) return DETAIL(L2, 'Navidad', 'DRAFT')
  if (p === `/api/v1/price-lists/${L2}/items` || p === `/api/v1/price-lists/${L2}/items/7`) return mock.publish ? mock.publish() : DETAIL(L2, 'Navidad', 'DRAFT')
  if (method === 'GET' && p === '/api/v1/products')
    return { total: 1, skip: 0, take: 50, items: [{ id: 1, publicId: 'p3', sku: 'GUA-6', name: 'Guantes', isOwn: true, isActive: true, salePrice: 12, sellByPack: true, salePackQty: 6 }] }
  if (method === 'POST' && p === '/api/v1/price-lists') return DETAIL(L2, 'Navidad', 'DRAFT')
  if (method === 'POST' && p === `/api/v1/price-lists/${L2}/publish`) return mock.publish ? mock.publish() : DETAIL(L2, 'Navidad', 'ACTIVE')
  return []
}

function wrap(permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={permissions} modules={['WMS_LOTSERIAL']}>
          <PriceListsTab />
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

const problem = (status: number, title: string, code: string) =>
  new Response(JSON.stringify({ title, status, code }), { status, headers: { 'Content-Type': 'application/problem+json' } })

beforeAll(() => setLang('es'))
beforeEach(() => {
  window.localStorage.clear()
  mock.calls = []
  mock.publish = null
})

describe('Precios y ofertas', () => {
  it('muestra las listas con su estado', async () => {
    wrap(['sales.view'])
    const table = await screen.findByRole('table', { name: 'Listas de precios' })
    expect(await within(table).findByText('Base 2026')).toBeInTheDocument()
    expect(within(table).getByText('Vigente')).toBeInTheDocument()
    expect(within(table).getByText('Borrador')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Ofertas' })).toBeInTheDocument()
  })

  it('sin sales.pricelist no hay acciones de edición', async () => {
    wrap(['sales.view'])
    await screen.findByText('Base 2026')
    expect(screen.queryByRole('button', { name: 'Nueva lista de precios' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Nueva oferta' })).toBeNull()
  })

  it('con sales.pricelist: valida el nombre y manda el cuerpo de crear', async () => {
    const user = userEvent.setup()
    wrap(['sales.view', 'sales.pricelist'])
    await screen.findByText('Base 2026')
    await user.click(screen.getByRole('button', { name: 'Nueva lista de precios' }))
    await user.click(await screen.findByRole('button', { name: 'Crear lista' }))
    expect(await screen.findByText('Indique el nombre de la lista de precios.')).toBeInTheDocument()
    expect(mock.calls.some((c) => c.method === 'POST')).toBe(false)

    await user.type(screen.getByLabelText('Nombre'), '  Navidad ')
    await user.click(screen.getByRole('button', { name: 'Crear lista' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'POST')?.body).toMatchObject({ name: 'Navidad', clearValidTo: true, appliesToAll: true, validTo: null })
  })

  it('publicar: el mensaje del servidor se muestra tal cual', async () => {
    const user = userEvent.setup()
    mock.publish = () => problem(409, 'KIT-1 ya tiene precio en «Base 2026» en esas fechas.', 'conflict')
    wrap(['sales.view', 'sales.pricelist'])
    await user.click(await screen.findByText('Navidad'))
    await user.click(await screen.findByRole('button', { name: 'Publicar' }))
    expect(await screen.findByText(/KIT-1 ya tiene precio en «Base 2026» en esas fechas\./)).toBeInTheDocument()
  })

  it('lote 247: las listas dedicadas se ocultan; el interruptor las muestra con su chip y se recuerda', async () => {
    const user = userEvent.setup()
    wrap(['sales.view', 'sales.pricelist'])
    const table = await screen.findByRole('table', { name: 'Listas de precios' })
    await within(table).findByText('Base 2026')
    expect(within(table).queryByText('Precio especial Walgreens')).toBeNull()
    expect(mock.calls.filter((c) => c.url.pathname === '/api/v1/price-lists').every((c) => !c.url.searchParams.has('includeSpecial') || c.url.searchParams.get('includeSpecial') === 'false')).toBe(true)
    await user.click(screen.getByRole('switch', { name: 'Ver también los precios especiales' }))
    expect(await screen.findByText('Precio especial de Walgreens')).toBeInTheDocument()
    expect(window.localStorage.getItem('teikem.priceLists.includeSpecial')).toBe('1')
  })

  it('lote 247: una lista dedicada bloquea nombre y fechas, avisa y enlaza a la ficha de su dueño', async () => {
    window.localStorage.setItem('teikem.priceLists.includeSpecial', '1')
    const user = userEvent.setup()
    wrap(['sales.view', 'sales.pricelist'])
    const table = await screen.findByRole('table', { name: 'Listas de precios' })
    await user.click(await within(table).findByText('Precio especial de Walgreens'))
    const dialog = await screen.findByRole('dialog', { name: 'Precio especial — Walgreens (desde el 11/01/2026, sin fecha de fin)' })
    expect(await within(dialog).findByLabelText('Nombre')).toBeDisabled()
    expect(within(dialog).queryByRole('button', { name: 'Guardar datos' })).toBeNull()
    expect(within(dialog).getByRole('link', { name: 'Abrir la ficha' })).toHaveAttribute('href', '/catalog/chains?id=h1')
    expect(within(dialog).getByText('El precio especial pone KIT-1 más caro que la lista general.')).toBeInTheDocument()
    // precios y renglones siguen editables
    expect(within(dialog).getByRole('button', { name: 'Desactivar' })).toBeInTheDocument()
  })

  it('con la interfaz en inglés, el nombre de la lista dedicada y el aviso salen en inglés y con el formato de fecha de la compañía', async () => {
    setLang('en')
    try {
      window.localStorage.setItem('teikem.priceLists.includeSpecial', '1')
      const user = userEvent.setup()
      wrap(['sales.view', 'sales.pricelist'])
      const table = await screen.findByRole('table', { name: 'Price lists' })
      await user.click(await within(table).findByText(/Special price/))
      const dialog = await screen.findByRole('dialog', { name: 'Special price — Walgreens (from 11/01/2026, no end date)' })
      expect(await within(dialog).findByLabelText('Name')).toHaveValue('Special price — Walgreens (from 11/01/2026, no end date)')
      expect(dialog.textContent).not.toMatch(/Precio especial —|sin fecha de fin/)
    } finally {
      setLang('es')
    }
  })

  it('2026-12-30 (V13): la casilla del renglón habilita su cantidad y se guarda sola, sin precio; al agregar un producto propone la regla de su ficha', async () => {
    const user = userEvent.setup()
    wrap(['sales.view', 'sales.pricelist'])
    await user.click(await screen.findByText('Navidad'))
    const box = await screen.findByRole('switch', { name: 'Se vende solo por paquete: KIT-1' })
    const qty = screen.getByLabelText('Unidades del paquete de venta de KIT-1')
    const patches = () => mock.calls.filter((c) => c.method === 'PATCH')
    expect(box).not.toBeChecked()
    expect(qty).toBeDisabled()
    await user.click(box)
    expect(qty).toBeEnabled()
    await user.click(qty)
    await user.tab()
    expect(await screen.findByText('Indique cuántas unidades trae el paquete de venta.')).toBeInTheDocument()
    expect(patches()).toHaveLength(0)
    await user.type(qty, '12{Enter}')
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].body).toEqual({ sellByPack: true, salePackQty: 12 })

    await user.click(screen.getByRole('combobox', { name: 'Producto o kit' }))
    await user.click(await screen.findByRole('option', { name: /GUA-6/ }))
    expect(screen.getByRole('switch', { name: 'Se vende solo por paquete' })).toBeChecked()
    expect(screen.getByLabelText('Unidades del paquete de venta')).toHaveValue('6')
    await user.type(screen.getByLabelText('Precio'), '9')
    mock.publish = () => new Response(JSON.stringify({ title: 'Datos inválidos', status: 400, errors: { 'items[0].salePackQty': ['Mensaje del servidor.'] } }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
    await user.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(await screen.findByText('Mensaje del servidor.')).toBeInTheDocument()
    expect(screen.queryByText(/Datos inválidos/)).toBeNull()
    expect(mock.calls.find((c) => c.method === 'POST')?.body).toEqual({ items: [{ productPublicId: 'p3', price: 9, sellByPack: true, salePackQty: 6 }] })
  })
})
