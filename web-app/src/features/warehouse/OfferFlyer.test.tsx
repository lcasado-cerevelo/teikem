// 2026-12-23 — shopper de una oferta: los departamentos de los renglones, lo que se pide al servidor, los textos libres (se mandan tal cual, con sus saltos de línea y sin
// propuestas), las letras pequeñas de la compañía al crear, la ventana con opciones, vista previa y descargas, y el buscador de productos por categoría.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { OfferEditorModal } from './OfferEditorModal'
import { flyerDepartments, flyerQuery } from './offerFlyerRules'

interface Call {
  method: string
  url: URL
  body: unknown
}
const mock = vi.hoisted(() => ({ calls: [] as Call[], flyerError: false }))
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const text = req.method === 'GET' ? '' : await req.text()
    const call = { method: req.method, url: new URL(req.url), body: text ? JSON.parse(text) : undefined }
    mock.calls.push(call)
    const out = route(call)
    return out instanceof Response ? out : new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})
// jsdom no dibuja: aquí la vista previa entrega dos páginas
vi.mock('./flyerPdf', () => ({
  renderPdfPages: async (_pdf: Blob, onPage: (c: HTMLCanvasElement, p: number, n: number) => void) => {
    onPage(document.createElement('canvas'), 1, 2)
    onPage(document.createElement('canvas'), 2, 2)
  },
}))

const O1 = 'dddddddd-0000-0000-0000-000000000001'
const NEW = 'dddddddd-0000-0000-0000-000000000003'
const ITEM = (id: number, sku: string, departmentId: number | null, departmentName: string | null, extra: object = {}) => ({
  id, productPublicId: `eeeeeeee-0000-0000-0000-00000000000${id}`, sku, productName: `Producto ${sku}`, isKit: false, isOfferKit: false, price: 2, productIsActive: true, departmentId, departmentName,
  categoryPath: departmentName, ...extra,
})
const OFFER = (extra: object = {}) => ({
  publicId: O1, name: 'Navidad', validFrom: '2026-12-23', validTo: '2026-12-31', hasEndDate: true, isPublished: true, state: 'ACTIVE', inEffect: true, appliesToAll: true, audienceMode: 'ALL',
  notes: null, isActive: true, clients: [], chains: [], warnings: [], flyerTitle: 'Gran especial', finePrint: 'Uno\nDos',
  items: [
    ITEM(1, 'BOL-1', null, null),
    ITEM(2, 'LEC-1', 7, 'Dairy', { priceText: '3 x $6', finePrint: '$2.00 c/u\nLímite 6', highlight: 'Nuevo' }),
    ITEM(3, 'RES-1', 3, 'Carnicería', { categoryPath: 'Carnicería › Res' }),
  ],
  ...extra,
})

function route({ method, url }: Call): unknown {
  const p = url.pathname
  if (p === '/api/v1/offers/flyer-settings') return { finePrintDefault: method === 'PUT' ? 'Nuevas' : 'De la compañía\nDos' }
  if (p === `/api/v1/offers/${O1}/flyer`) {
    if (mock.flyerError) return new Response(JSON.stringify({ title: 'No se pudo.', status: 400 }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
    return new Response('%PDF', { status: 200, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename=shopper-navidad.${url.searchParams.get('format')}` } })
  }
  if (method === 'POST' && p === '/api/v1/offers') return OFFER({ publicId: NEW, items: [] })
  if (p.startsWith('/api/v1/offers/')) return OFFER()
  if (p === '/api/v1/product-categories') return [{ id: 3, name: 'Carnicería', path: 'Carnicería', isActive: true }, { id: 4, name: 'Res', path: 'Carnicería / Res', parentId: 3, isActive: true }]
  if (p === '/api/v1/products') return { total: 1, skip: 0, take: 50, items: [{ id: 3, publicId: 'eeeeeeee-0000-0000-0000-000000000003', sku: 'RES-1', name: 'Carne molida', isOwn: true, isActive: true }] }
  return []
}

function open(publicId: string | null = O1, permissions = ['sales.view', 'sales.pricelist']) {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AccessProvider permissions={permissions} modules={['SALES_ORDERS']}>
          <OfferEditorModal publicId={publicId} onClose={() => {}} />
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}
const sent = (method: string, path: string) => mock.calls.filter((c) => c.method === method && c.url.pathname === path)

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.calls = []
  mock.flyerError = false
})
afterEach(() => vi.restoreAllMocks())

describe('shopper: reglas', () => {
  it('los departamentos van por nombre y «sin categoría» al final', () => {
    const d = flyerDepartments([{ departmentId: null }, { departmentId: 7, departmentName: 'Dairy' }, { departmentId: 3, departmentName: 'Carnicería' }, { departmentId: 7, departmentName: 'Dairy' }])
    expect(d).toEqual([{ id: 3, name: 'Carnicería', count: 1 }, { id: 7, name: 'Dairy', count: 2 }, { id: 0, name: null, count: 1 }])
    const all = { layout: 'grid3', lang: 'es', grouped: true, excluded: [] } as const
    expect(flyerQuery(all, d)).toEqual({ layout: 'grid3', lang: 'es', grouped: true })
    expect(flyerQuery({ ...all, excluded: [7] }, d)).toMatchObject({ departments: [3, 0] })
    expect(flyerQuery({ ...all, excluded: [0, 3, 7] }, d)).toBeNull()
    expect(flyerQuery(all, [])).not.toBeNull()
  })
})

describe('shopper: ficha de la oferta', () => {
  it('muestra los textos del renglón y los manda tal como se escriben, sin proponer ni calcular nada', async () => {
    const user = userEvent.setup()
    open()
    await waitFor(() => expect(screen.getByText('3 x $6')).toBeInTheDocument())
    expect(screen.getByText('Nuevo')).toBeInTheDocument()
    expect(screen.getByText('Carnicería › Res')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Textos del shopper de RES-1' }))
    const dialog = await screen.findByRole('dialog', { name: 'Textos del shopper: Producto RES-1' })
    const price = within(dialog).getByLabelText('Texto de precio (junto al precio)')
    const fine = within(dialog).getByLabelText('Letras pequeñas del producto (puede usar varias líneas)')
    const highlight = within(dialog).getByLabelText('Dato especial (sale como etiqueta)')
    await user.type(price, '3 x $6')
    expect(fine).toHaveValue('') // escribir el precio no llena nada
    expect(highlight).toHaveValue('')
    await user.type(fine, '$2.00 c/u{Enter}Límite 6')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(sent('PATCH', `/api/v1/offers/${O1}/items/3`)).toHaveLength(1))
    expect(sent('PATCH', `/api/v1/offers/${O1}/items/3`)[0].body).toEqual({ priceText: '3 x $6', finePrint: '$2.00 c/u\nLímite 6', highlight: '' })
  })

  it('guardar los datos manda el titular y las letras pequeñas; vacíos los quitan', async () => {
    const user = userEvent.setup()
    open()
    const title = await screen.findByLabelText('Titular (en blanco = el nombre de la oferta)')
    await waitFor(() => expect(title).toHaveValue('Gran especial'))
    await user.clear(title)
    await user.clear(screen.getByLabelText('Letras pequeñas (salen al pie de cada página)'))
    await user.click(screen.getByRole('button', { name: 'Guardar datos' }))
    await waitFor(() => expect(sent('PATCH', `/api/v1/offers/${O1}`)).toHaveLength(1))
    expect(sent('PATCH', `/api/v1/offers/${O1}`)[0].body).toMatchObject({ flyerTitle: '', finePrint: '' })
  })

  it('una oferta nueva empieza con las letras pequeñas de la compañía, que se cambian ahí mismo', async () => {
    const user = userEvent.setup()
    open(null)
    const fine = await screen.findByLabelText('Letras pequeñas (salen al pie de cada página)')
    await waitFor(() => expect(fine).toHaveValue('De la compañía\nDos'))
    await user.click(screen.getByRole('button', { name: 'Letras pequeñas de la compañía…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Letras pequeñas de la compañía' })
    const text = within(dialog).getByRole('textbox')
    await user.clear(text)
    await user.type(text, 'Nuevas')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(sent('PUT', '/api/v1/offers/flyer-settings')[0]?.body).toEqual({ finePrintDefault: 'Nuevas' }))
    await waitFor(() => expect(fine).toHaveValue('Nuevas'))
    // sin tocarlas no se mandan: las pone el servidor
    await user.type(screen.getByLabelText('Nombre de la oferta'), 'Reyes')
    await user.click(screen.getByRole('button', { name: 'Crear oferta' }))
    await waitFor(() => expect(sent('POST', '/api/v1/offers')).toHaveLength(1))
    expect(sent('POST', '/api/v1/offers')[0].body).not.toHaveProperty('finePrint')
  })

  it('al agregar, el producto se busca por categoría', async () => {
    const user = userEvent.setup()
    open()
    const category = await screen.findByLabelText('Categoría')
    await within(category).findByRole('option', { name: 'Carnicería' })
    await user.selectOptions(category, 'Carnicería')
    await user.click(screen.getByRole('combobox', { name: 'Escoger un producto' }))
    await screen.findByRole('option', { name: /RES-1/ })
    expect(sent('GET', '/api/v1/products').at(-1)?.url.searchParams.getAll('categoryIds')).toEqual(['3'])
  })
})

describe('shopper: la ventana', () => {
  it('se ve antes de bajarlo, se escogen diseño, idioma y departamentos, y se baja en PDF, Excel o CSV', async () => {
    const user = userEvent.setup()
    const saved: string[] = []
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download)
    })
    open(O1, ['sales.view']) // basta con ver las ofertas
    await user.click(await screen.findByRole('button', { name: 'Shopper' }))
    const dialog = await screen.findByRole('dialog', { name: 'Shopper de Navidad' })
    expect(await within(dialog).findByRole('img', { name: 'Página 2 de 2' })).toBeInTheDocument()
    const last = () => sent('GET', `/api/v1/offers/${O1}/flyer`).at(-1)!.url.searchParams
    expect(last().toString()).toBe('lang=es&layout=grid3&grouped=true&format=pdf')

    await user.selectOptions(within(dialog).getByLabelText('Diseño'), 'Lista compacta')
    await user.selectOptions(within(dialog).getByLabelText('Idioma'), 'Inglés')
    await user.click(within(dialog).getByLabelText('Separar por departamento'))
    await user.click(within(dialog).getByLabelText('Dairy (1)'))
    await waitFor(() => expect(last().getAll('departments')).toEqual(['3', '0']))
    expect([last().get('layout'), last().get('lang'), last().get('grouped')]).toEqual(['list', 'en', 'false'])

    for (const name of ['Bajar PDF', 'Bajar Excel', 'Bajar CSV']) {
      await user.click(within(dialog).getByRole('button', { name }))
      await waitFor(() => expect(within(dialog).getByRole('button', { name })).toBeEnabled())
    }
    expect(saved).toEqual(['shopper-navidad.pdf', 'shopper-navidad.xlsx', 'shopper-navidad.csv'])

    await user.click(within(dialog).getByLabelText('Carnicería (1)'))
    await user.click(within(dialog).getByLabelText('Otros (1)'))
    expect(within(dialog).getByText('Escoja al menos un departamento.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Bajar PDF' })).toBeDisabled()
  })

  it('avisa si hay datos sin guardar y muestra el mensaje del servidor si falla', async () => {
    const user = userEvent.setup()
    mock.flyerError = true
    open()
    await user.type(await screen.findByLabelText('Titular (en blanco = el nombre de la oferta)'), '!')
    await user.click(screen.getByRole('button', { name: 'Shopper' }))
    const dialog = await screen.findByRole('dialog', { name: 'Shopper de Navidad' })
    expect(within(dialog).getByText(/Hay datos de la oferta sin guardar/)).toBeInTheDocument()
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No se pudo.')
  })
})
