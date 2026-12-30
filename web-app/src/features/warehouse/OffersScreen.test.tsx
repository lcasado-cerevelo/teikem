// Lote 229 — sección «Ofertas» de Precios y ofertas sobre un fetch simulado de `/api/v1/offers`: tarjetas con estado y vigencia («Sin fecha de fin» bien visible),
// crear una oferta (validación, aviso sin «hasta», cuerpo), agregar un renglón con un producto existente, crear un kit para la oferta (piezas con «No
// sustituible», suma a precio normal y ahorro), los avisos del servidor como avisos (no errores), la foto del renglón y los permisos.
// Lote 231: biblioteca de kits de oferta — «Usar un kit anterior» (buscador, último precio sugerido y editable, composición en solo lectura con su nota, el
// kit que ya está en la oferta no se escoge), «Crear un kit nuevo con estas piezas» con el mensaje del servidor tal cual, y cambiar el kit de un renglón
// (composición bloqueada: solo el nombre, por el PATCH de la biblioteca).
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
const mock = vi.hoisted(() => ({ calls: [] as Call[], kitCreate: null as null | (() => Response), itemPatch: null as null | (() => Response), o1: {} as Record<string, unknown> }))
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const text = req.method === 'GET' ? '' : await req.text()
    let body: unknown
    try {
      body = text ? JSON.parse(text) : undefined
    } catch {
      body = text
    }
    const call = { method: req.method, url: new URL(req.url), body }
    mock.calls.push(call)
    const out = route(call)
    return out instanceof Response ? out : new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const O1 = 'dddddddd-0000-0000-0000-000000000001'
const O2 = 'dddddddd-0000-0000-0000-000000000002'
const NEW = 'dddddddd-0000-0000-0000-000000000003'
const OLD = 'dddddddd-0000-0000-0000-000000000004'
const GUA = 'eeeeeeee-0000-0000-0000-000000000001'
const MON = 'eeeeeeee-0000-0000-0000-000000000002'
const TIR = 'eeeeeeee-0000-0000-0000-000000000003'
const KIT = 'eeeeeeee-0000-0000-0000-000000000004'
const CHAIN = 'ffffffff-0000-0000-0000-000000000001'
const KENE = 'eeeeeeee-0000-0000-0000-000000000005'

const LIST_ITEM = (publicId: string, name: string, state: string, extra: object = {}) => ({
  publicId, name, validFrom: '2026-11-01', validTo: null, hasEndDate: false, validityText: 'desde el 01/11/2026, sin fecha de fin', isPublished: state !== 'DRAFT', state,
  inEffect: state === 'ACTIVE', appliesToAll: true, itemCount: 2, clientCount: 0, imagePublicId: null, isActive: true, createdAtUtc: '2026-11-01T00:00:00', ...extra,
})
const WARNING = 'El producto GUA-1 también está en la oferta «Verano» (del 01/11/2026 al 31/12/2026) a $8.00, igual o más barata que aquí ($9.00): mientras las dos estén vigentes se aplica el precio más bajo.'
const DETAIL = (publicId: string, name: string, state: string, extra: object = {}) => ({
  publicId, name, validFrom: '2026-11-01', validTo: null, hasEndDate: false, validityText: 'desde el 01/11/2026, sin fecha de fin', isPublished: state !== 'DRAFT', state,
  inEffect: state === 'ACTIVE', appliesToAll: true, notes: null, imagePublicId: null, isActive: true, clients: [], warnings: [], createdAtUtc: '2026-11-01T00:00:00',
  items: [],
  ...extra,
})
const ITEMS = [
  { id: 11, productPublicId: GUA, sku: 'GUA-1', productName: 'Guantes', isKit: false, isOfferKit: false, price: 9, productSalePrice: 12, generalListPrice: 10, imagePublicId: null, effectiveImagePublicId: 'f-prod', productIsActive: true },
  {
    id: 12, productPublicId: KIT, sku: 'KIT-OF', productName: 'Monitor y tirillas', isKit: true, isOfferKit: true, price: 30, productSalePrice: 30, generalListPrice: null, imagePublicId: 'f-own', effectiveImagePublicId: 'f-own', productIsActive: true,
    kit: { productPublicId: KIT, sku: 'KIT-OF', name: 'Monitor y tirillas', isKit: true, adjustable: false, components: [{ productPublicId: MON, sku: 'MON-1', name: 'Monitor', quantity: 1, sortOrder: 1, isActive: true, notSubstitutable: false }] },
  },
]

// biblioteca: KIT-OF (ya en «Navidad») y KIT-ENE (usado en «Enero» a 41.94, con TIR-1 × 2 no sustituible)
const LIB = (id: string, sku: string, name: string, extra: object = {}) => ({
  productPublicId: id, sku, name, brand: null, categoryId: 1, adjustable: false, isActive: true, salePrice: 45, effectiveImagePublicId: null,
  components: [{ productPublicId: MON, sku: 'MON-1', name: 'Monitor', quantity: 1, sortOrder: 1, isActive: true, notSubstitutable: false }],
  lastPrice: null, lastOfferPublicId: null, lastOfferName: null, offerCount: 0, compositionLocked: false, ...extra,
})
const LIB_OF = LIB(KIT, 'KIT-OF', 'Monitor y tirillas', { lastPrice: 30, lastOfferPublicId: O1, lastOfferName: 'Navidad', offerCount: 1, compositionLocked: true })
const LIB_ENE = LIB(KENE, 'KIT-ENE', 'Kit de enero', {
  adjustable: true, lastPrice: 41.94, lastOfferPublicId: O2, lastOfferName: 'Enero', offerCount: 1, compositionLocked: true,
  components: [
    { productPublicId: MON, sku: 'MON-1', name: 'Monitor', quantity: 1, sortOrder: 1, isActive: true, notSubstitutable: false },
    { productPublicId: TIR, sku: 'TIR-1', name: 'Tirillas', quantity: 2, sortOrder: 2, isActive: true, notSubstitutable: true },
  ],
})
const problem = (status: number, title: string) => new Response(JSON.stringify({ status, title }), { status, headers: { 'Content-Type': 'application/problem+json' } })

function route({ method, url }: Call): unknown {
  const p = url.pathname
  if (method === 'GET' && p === '/api/v1/offers/kits') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    return [LIB_OF, LIB_ENE].filter((k) => !q || k.sku.toLowerCase().includes(q) || k.name.toLowerCase().includes(q))
  }
  if (method === 'GET' && p === `/api/v1/offers/kits/${KIT}`) return LIB_OF
  if (method === 'PATCH' && p === `/api/v1/offers/kits/${KIT}`) return LIB_OF
  if (method === 'GET' && p === '/api/v1/price-lists') return []
  if (method === 'GET' && p === '/api/v1/client-chains') return [{ publicId: CHAIN, name: 'Walgreens', isActive: true, clientCount: 3 }]
  if (method === 'PATCH' && p === `/api/v1/offers/${O1}`) return DETAIL(O1, 'Navidad', 'ACTIVE', { items: ITEMS, ...mock.o1 })
  if (method === 'POST' && p === `/api/v1/offers/${O1}/chains`) return DETAIL(O1, 'Navidad', 'ACTIVE', { items: ITEMS, ...mock.o1 })
  if (method === 'DELETE' && p.startsWith(`/api/v1/offers/${O1}/chains/`)) return DETAIL(O1, 'Navidad', 'ACTIVE', { items: ITEMS, ...mock.o1 })
  if (method === 'GET' && p === '/api/v1/offers')
    return [LIST_ITEM(O1, 'Navidad', 'ACTIVE'), LIST_ITEM(O2, 'Verano', 'SCHEDULED', { validTo: '2026-12-31', hasEndDate: true, validityText: 'del 01/11/2026 al 31/12/2026', itemCount: 1 }), LIST_ITEM(OLD, 'Vieja', 'DRAFT', { itemCount: 1 })]
  if (method === 'GET' && p === `/api/v1/offers/${OLD}`) return DETAIL(OLD, 'Vieja', 'DRAFT', { items: ITEMS })
  if (method === 'POST' && p === `/api/v1/offers/${OLD}/publish`) return DETAIL(OLD, 'Vieja', 'ACTIVE', { items: ITEMS })
  if (method === 'GET' && p === `/api/v1/offers/${O1}`) return DETAIL(O1, 'Navidad', 'ACTIVE', { items: ITEMS, warnings: [{ code: 'CHEAPER_OFFER', message: WARNING, productPublicId: GUA, sku: 'GUA-1', otherOfferName: 'Verano', otherPrice: 8 }], ...mock.o1 })
  if (method === 'POST' && p === '/api/v1/offers') return DETAIL(NEW, 'Black Friday', 'ACTIVE')
  if (method === 'GET' && p === `/api/v1/offers/${NEW}`) return DETAIL(NEW, 'Black Friday', 'ACTIVE')
  if (method === 'PATCH' && p === `/api/v1/offers/${O1}/items/11`) return mock.itemPatch ? mock.itemPatch() : DETAIL(O1, 'Navidad', 'ACTIVE', { items: ITEMS, ...mock.o1 })
  if (method === 'POST' && p === `/api/v1/offers/${O1}/items`) return DETAIL(O1, 'Navidad', 'ACTIVE', { items: ITEMS })
  if (method === 'POST' && p === `/api/v1/offers/${O1}/kits` && mock.kitCreate) return mock.kitCreate()
  if (method === 'POST' && p === `/api/v1/offers/${O1}/kits`) return { productPublicId: KIT, sku: 'KIT-NEW', offer: DETAIL(O1, 'Navidad', 'ACTIVE', { items: ITEMS }) }
  if (method === 'DELETE' && p === `/api/v1/offers/${O1}/items/12/image`) return DETAIL(O1, 'Navidad', 'ACTIVE', { items: ITEMS })
  if (method === 'GET' && p === '/api/v1/products')
    return {
      total: 3, skip: 0, take: 50,
      items: [
        { id: 1, publicId: GUA, sku: 'GUA-1', name: 'Guantes', isOwn: true, isActive: true, salePrice: 12 },
        { id: 2, publicId: MON, sku: 'MON-1', name: 'Monitor', isOwn: true, isActive: true, salePrice: 30 },
        { id: 3, publicId: TIR, sku: 'TIR-1', name: 'Tirillas', isOwn: true, isActive: true, salePrice: 10 },
        { id: 4, publicId: KENE, sku: 'KIT-VIEJO', name: 'Kit de antes', isOwn: true, isActive: true, isKit: true, salePrice: 20 },
      ],
    }
  if (method === 'GET' && p.startsWith('/api/v1/files/')) return new Response('', { status: 404 })
  return []
}

function wrap(permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={permissions} modules={['SALES_ORDERS']}>
          <PriceListsTab />
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

const EDIT = ['sales.view', 'sales.pricelist']
const posts = (path: string) => mock.calls.filter((c) => c.method === 'POST' && c.url.pathname === path)

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.calls = []
  mock.kitCreate = null
  mock.itemPatch = null
  mock.o1 = {}
})

async function openOffer(user: ReturnType<typeof userEvent.setup>, name: string) {
  const card = await screen.findByRole('article', { name })
  await user.click(within(card).getByRole('button', { name: /Abrir oferta|Ver oferta/ }))
  return screen.findByRole('dialog', { name })
}

describe('Precios y ofertas — Ofertas (lote 229)', () => {
  it('tarjetas con estado, vigencia, a quién aplica y renglones; sin «hasta» lo dice bien visible', async () => {
    wrap(['sales.view'])
    const navidad = await screen.findByRole('article', { name: 'Navidad' })
    expect(within(navidad).getByText('Vigente')).toBeInTheDocument()
    expect(within(navidad).getByText('Se aplica hoy')).toBeInTheDocument()
    expect(within(navidad).getByText('Sin fecha de fin: vale hasta que la desactive')).toHaveClass('of-open')
    expect(within(navidad).getByText('Todos los clientes')).toBeInTheDocument()
    expect(within(navidad).getByText(/2 renglón\(es\)/)).toBeInTheDocument()
    const verano = screen.getByRole('article', { name: 'Verano' })
    expect(within(verano).getByText('Programada (todavía no empieza)')).toBeInTheDocument()
    expect(within(verano).getByText('Del 11/01/2026 al 12/31/2026')).toBeInTheDocument()
    expect(within(verano).queryByText(/Sin fecha de fin/)).toBeNull()
    // solo sales.view: se ve, no se edita
    expect(within(navidad).getByRole('button', { name: 'Ver oferta' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nueva oferta' })).toBeNull()
    // el flujo viejo (kit marcado «Es promoción») ya no se consulta
    expect(mock.calls.some((c) => c.url.pathname === '/api/v1/price-lists/offers')).toBe(false)
  })

  it('con la interfaz en inglés la vigencia de la oferta se arma con las fechas, no con el texto en español del servidor', async () => {
    setLang('en')
    try {
      const user = userEvent.setup()
      wrap(EDIT)
      const card = await screen.findByRole('article', { name: 'Navidad' })
      await user.click(within(card).getByRole('button', { name: /Open offer|View offer/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Navidad' })
      expect(await within(dialog).findByText('from 11/01/2026, no end date')).toBeInTheDocument()
      expect(dialog.textContent).not.toMatch(/desde el|sin fecha de fin/)
    } finally {
      setLang('es')
    }
  })

  it('Nueva oferta: valida el nombre, avisa que sin «hasta» no vence y manda el cuerpo de crear', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    await screen.findByRole('article', { name: 'Navidad' })
    await user.click(screen.getByRole('button', { name: 'Nueva oferta' }))
    const dialog = await screen.findByRole('dialog', { name: 'Nueva oferta' })
    expect(within(dialog).getByRole('note')).toHaveTextContent('«Hasta» está en blanco: la oferta no tiene fecha de fin y vale hasta que la desactive.')
    await user.click(within(dialog).getByRole('button', { name: 'Crear oferta' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Indique el nombre de la oferta.')
    expect(posts('/api/v1/offers')).toHaveLength(0)

    await user.type(within(dialog).getByLabelText('Nombre de la oferta'), '  Black Friday ')
    await user.click(within(dialog).getByRole('button', { name: 'Crear oferta' }))
    await waitFor(() => expect(posts('/api/v1/offers')).toHaveLength(1))
    expect(posts('/api/v1/offers')[0].body).toMatchObject({ name: 'Black Friday', validFrom: expect.any(String), validTo: null, clearValidTo: true, audienceMode: 'ALL', notes: null })
    // creada: ya se agregan renglones de las dos maneras
    const created = await screen.findByRole('dialog', { name: 'Black Friday' })
    expect(await within(created).findByRole('combobox', { name: 'Escoger un producto' })).toBeInTheDocument()
    expect(within(created).getByRole('button', { name: 'Usar un kit anterior' })).toBeInTheDocument()
    expect(within(created).getByRole('button', { name: 'Crear un kit nuevo' })).toBeInTheDocument()
    // Lote 234: la oferta nace publicada: sin «Borrador», sin «Publicar» y sin «Volver a borrador»
    expect(within(created).getByText('Vigente')).toBeInTheDocument()
    expect(within(created).queryByText('Borrador')).toBeNull()
    expect(within(created).queryByRole('button', { name: 'Publicar' })).toBeNull()
    expect(within(created).queryByRole('button', { name: 'Volver a borrador' })).toBeNull()
    expect(within(created).getByRole('button', { name: 'Desactivar' })).toBeInTheDocument()
  })

  it('lote 234: una oferta vigente no ofrece «Volver a borrador»; una que quedó en borrador de antes solo ofrece «Publicar»', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    expect(await within(dialog).findByRole('button', { name: 'Desactivar' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Volver a borrador' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Publicar' })).toBeNull()
    await user.click(within(dialog).getAllByRole('button', { name: 'Cerrar' })[0])
    const old = await openOffer(user, 'Vieja')
    await user.click(await within(old).findByRole('button', { name: 'Publicar' }))
    await waitFor(() => expect(posts(`/api/v1/offers/${OLD}/publish`)).toHaveLength(1))
    expect(within(old).queryByRole('button', { name: 'Volver a borrador' })).toBeNull()
  })

  it('renglón con un producto existente y su precio de oferta', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    await user.click(await within(dialog).findByRole('button', { name: 'Agregar' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Escoja el producto de cada renglón.')
    await user.click(within(dialog).getByRole('combobox', { name: 'Escoger un producto' }))
    await user.click(await within(dialog).findByRole('option', { name: /GUA-1/ }))
    await user.type(within(dialog).getByLabelText('Precio de oferta'), '8.75')
    await user.click(within(dialog).getByRole('button', { name: 'Agregar' }))
    await waitFor(() => expect(posts(`/api/v1/offers/${O1}/items`)).toHaveLength(1))
    expect(posts(`/api/v1/offers/${O1}/items`)[0].body).toEqual({ items: [{ productPublicId: GUA, price: 8.75 }] })
    // el buscador de productos de la oferta no pide los kits de oferta (van por su propio camino)
    const productQueries = mock.calls.filter((c) => c.method === 'GET' && c.url.pathname === '/api/v1/products')
    expect(productQueries.length).toBeGreaterThan(0)
    expect(productQueries.every((c) => !c.url.searchParams.has('includeOfferKits'))).toBe(true)
  })

  it('crear un kit nuevo: piezas con «No sustituible», «Ajustable al pedir», suma a precio normal, ahorro y el cuerpo', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const offer = await openOffer(user, 'Navidad')
    await user.click(await within(offer).findByRole('button', { name: 'Crear un kit nuevo' }))
    const dialog = await screen.findByRole('dialog', { name: 'Agregar un kit a la oferta «Navidad»' })
    expect(within(dialog).getByRole('tab', { name: 'Crear un kit nuevo' })).toHaveAttribute('aria-selected', 'true')
    expect(within(dialog).getByText(/queda guardado en la biblioteca de kits de oferta/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Crear kit' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Indique el SKU del kit.')

    await user.type(within(dialog).getByLabelText('SKU del kit'), 'KIT-NEW')
    await user.type(within(dialog).getByLabelText('Nombre del kit'), 'Monitor con tirillas')
    await user.type(within(dialog).getByLabelText('Precio de oferta del kit'), '30')
    await user.click(within(dialog).getByRole('combobox', { name: 'Pieza 1' }))
    await user.click(await within(dialog).findByRole('option', { name: /MON-1/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Agregar pieza' }))
    await user.click(within(dialog).getByRole('combobox', { name: 'Pieza 2' }))
    await user.click(await within(dialog).findByRole('option', { name: /TIR-1/ }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Pieza 2: no sustituible' }))
    expect(within(dialog).getByText('Suma de las piezas a su precio de venta: $40.00')).toBeInTheDocument()
    expect(within(dialog).getByText('Ahorro para el cliente: $10.00')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: /Ajustable al pedir/ }))

    await user.click(within(dialog).getByRole('button', { name: 'Crear kit' }))
    await waitFor(() => expect(posts(`/api/v1/offers/${O1}/kits`)).toHaveLength(1))
    expect(posts(`/api/v1/offers/${O1}/kits`)[0].body).toEqual({
      sku: 'KIT-NEW',
      name: 'Monitor con tirillas',
      price: 30,
      components: [
        { productPublicId: MON, quantity: 1, notSubstitutable: false },
        { productPublicId: TIR, quantity: 1, notSubstitutable: true },
      ],
      adjustable: true,
    })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Agregar un kit a la oferta «Navidad»' })).toBeNull())
  })

  it('usar un kit anterior: busca en la biblioteca, sugiere el último precio (editable) y la composición queda en solo lectura', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const offer = await openOffer(user, 'Navidad')
    await user.click(await within(offer).findByRole('button', { name: 'Usar un kit anterior' }))
    const dialog = await screen.findByRole('dialog', { name: 'Agregar un kit a la oferta «Navidad»' })
    const library = await within(dialog).findByRole('list', { name: 'Biblioteca de kits de oferta' })
    // KIT-OF ya está en esta oferta: no se escoge otra vez; KIT-ENE dice sus piezas y su último uso
    expect(within(library).getByRole('button', { name: 'Usar el kit KIT-OF' })).toBeDisabled()
    expect(within(library).getByText('Ya está en esta oferta')).toBeInTheDocument()
    expect(within(library).getByText('MON-1 × 1 · TIR-1 × 2')).toBeInTheDocument()
    expect(within(library).getByText('Última oferta: «Enero» a $41.94')).toBeInTheDocument()
    // el buscador lo hace el servidor (SKU o nombre)
    await user.type(within(dialog).getByLabelText('Buscar en la biblioteca (SKU o nombre)'), 'ene')
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Usar el kit KIT-OF' })).toBeNull())
    expect(mock.calls.some((c) => c.url.pathname === '/api/v1/offers/kits' && c.url.searchParams.get('q') === 'ene')).toBe(true)

    await user.click(await within(dialog).findByRole('button', { name: 'Usar el kit KIT-ENE' }))
    const price = within(dialog).getByLabelText('Precio de oferta del kit')
    expect(price).toHaveValue('41.94')
    expect(within(dialog).getByText('Último precio: $41.94 (oferta «Enero»). Puede poner otro.')).toBeInTheDocument()
    // composición: lista de solo lectura con «No sustituible», sin buscadores ni casillas, y la nota
    const pieces = within(dialog).getByRole('region', { name: 'Piezas del kit' })
    expect(within(pieces).getByText('Tirillas')).toBeInTheDocument()
    expect(within(pieces).getByText('No sustituible')).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox', { name: 'Pieza 1' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Agregar pieza' })).toBeNull()
    expect(within(dialog).getByRole('note')).toHaveTextContent('La composición de un kit anterior no se cambia; para otra composición, cree un kit nuevo.')
    expect(within(dialog).getByText('Ajustable al pedir')).toBeInTheDocument()

    // el precio es obligatorio y se puede cambiar
    await user.clear(price)
    await user.click(within(dialog).getByRole('button', { name: 'Agregar a la oferta' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Indique el precio de oferta del kit.')
    await user.type(price, '39.5')
    await user.click(within(dialog).getByRole('button', { name: 'Agregar a la oferta' }))
    await waitFor(() => expect(posts(`/api/v1/offers/${O1}/items`)).toHaveLength(1))
    expect(posts(`/api/v1/offers/${O1}/items`)[0].body).toEqual({ items: [{ productPublicId: KENE, price: 39.5 }] })
    expect(posts(`/api/v1/offers/${O1}/kits`)).toHaveLength(0)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Agregar un kit a la oferta «Navidad»' })).toBeNull())
  })

  it('crear un kit nuevo con las piezas de uno anterior; el mensaje del servidor sale tal cual', async () => {
    const user = userEvent.setup()
    mock.kitCreate = () => problem(409, 'Ya existe un producto con el SKU KIT-ENE.')
    wrap(EDIT)
    const offer = await openOffer(user, 'Navidad')
    await user.click(await within(offer).findByRole('button', { name: 'Usar un kit anterior' }))
    const dialog = await screen.findByRole('dialog', { name: 'Agregar un kit a la oferta «Navidad»' })
    await user.click(await within(dialog).findByRole('button', { name: 'Usar el kit KIT-ENE' }))
    await user.click(within(dialog).getByRole('button', { name: 'Crear un kit nuevo con estas piezas' }))
    expect(within(dialog).getByRole('tab', { name: 'Crear un kit nuevo' })).toHaveAttribute('aria-selected', 'true')
    // las piezas llegan editables, con su cantidad y su «No sustituible»; el precio sugerido también
    expect(within(dialog).getByRole('combobox', { name: 'Pieza 2' })).toBeInTheDocument()
    expect(within(dialog).getAllByLabelText('Cantidad')[1]).toHaveValue('2')
    expect(within(dialog).getByRole('checkbox', { name: 'Pieza 2: no sustituible' })).toBeChecked()
    expect(within(dialog).getByLabelText('Precio de oferta del kit')).toHaveValue('41.94')
    expect(within(dialog).getByRole('checkbox', { name: /Ajustable al pedir/ })).toBeChecked()
    await user.type(within(dialog).getByLabelText('SKU del kit'), 'KIT-ENE')
    await user.click(within(dialog).getByRole('button', { name: 'Crear kit' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Ya existe un producto con el SKU KIT-ENE.')
    expect(posts(`/api/v1/offers/${O1}/kits`)[0].body).toEqual({
      sku: 'KIT-ENE',
      name: 'Kit de enero',
      price: 41.94,
      components: [
        { productPublicId: MON, quantity: 1, notSubstitutable: false },
        { productPublicId: TIR, quantity: 2, notSubstitutable: true },
      ],
      adjustable: true,
    })
  })

  it('cambiar el kit de un renglón: composición bloqueada (solo lectura y nota), el nombre sí, por el PATCH de la biblioteca', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const offer = await openOffer(user, 'Navidad')
    await user.click(await within(offer).findByRole('button', { name: 'Cambiar el kit KIT-OF' }))
    const dialog = await screen.findByRole('dialog', { name: 'Kit de oferta KIT-OF' })
    const name = await within(dialog).findByLabelText('Nombre del kit')
    expect(within(dialog).getByLabelText('SKU del kit')).toBeDisabled()
    expect(within(dialog).getByRole('note')).toHaveTextContent('La composición de un kit anterior no se cambia')
    expect(within(dialog).queryByRole('combobox', { name: 'Pieza 1' })).toBeNull()
    expect(within(dialog).queryByRole('tab')).toBeNull()
    await user.clear(name)
    await user.type(name, 'Monitor con tirillas 2026')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar kit' }))
    await waitFor(() => expect(mock.calls.filter((c) => c.method === 'PATCH' && c.url.pathname === `/api/v1/offers/kits/${KIT}`)).toHaveLength(1))
    expect(mock.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'Monitor con tirillas 2026' })
    expect(mock.calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('2026-12-30 (P10): OWN_PRICE_POLICY nombra a todos los clientes y cadenas a los que la oferta no les aplica, con el precio que se les cobra', async () => {
    const user = userEvent.setup()
    const owners = [
      { ownerKind: 'CLIENT', ownerPublicId: 'c1', ownerName: 'Farmacia Central', price: 9.5 },
      { ownerKind: 'CHAIN', ownerPublicId: 'h1', ownerName: 'Walgreens', price: 10 },
    ]
    mock.o1 = { warnings: [{ code: 'OWN_PRICE_POLICY', message: 'texto del servidor', productPublicId: GUA, sku: 'GUA-1', ownPriceOwners: owners }] }
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    const warns = await within(dialog).findByRole('status', { name: 'Avisos (no impiden guardar)' })
    expect(warns).toHaveTextContent('La oferta no les aplica en GUA-1 a estos clientes o cadenas: se les cobra el precio de su lista, como dice su ficha.')
    expect(within(warns).getByText('Cliente Farmacia Central · $9.50')).toBeInTheDocument()
    expect(within(warns).getByText('Cadena Walgreens · $10.00')).toBeInTheDocument()
    expect(warns).not.toHaveTextContent('texto del servidor')
  })

  it('los avisos del servidor salen como avisos (no como error) y el renglón muestra de dónde sale su foto', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    const warns = await within(dialog).findByRole('status', { name: 'Avisos (no impiden guardar)' })
    expect(warns).toHaveTextContent(WARNING)
    expect(within(dialog).queryByRole('alert')).toBeNull()
    // sin «hasta»: el aviso también en el editor de una oferta ya creada
    expect(within(dialog).getByRole('note')).toHaveTextContent(/no tiene fecha de fin/)
    // GUA-1 sin foto propia: la del producto; KIT-OF con foto propia: se puede volver a la del producto
    const table = within(dialog).getByRole('table', { name: 'Renglones (producto o kit y precio de oferta)' })
    expect(within(table).getByText('Foto del producto')).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'Poner otra foto' })).toBeInTheDocument()
    expect(within(table).getByText('Kit de oferta')).toBeInTheDocument()
    await user.click(within(table).getByRole('button', { name: 'Volver a la del producto' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === `/api/v1/offers/${O1}/items/12/image`)).toBe(true))
  })

  it('con solo sales.view el editor es de lectura', async () => {
    const user = userEvent.setup()
    wrap(['sales.view'])
    const dialog = await openOffer(user, 'Navidad')
    expect(await within(dialog).findByText('GUA-1')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Crear un kit nuevo' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Usar un kit anterior' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Guardar datos' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Desactivar' })).toBeNull()
    expect(within(dialog).getByLabelText('Nombre de la oferta')).toBeDisabled()
  })

  it('lote 247: «Incluir» y «Excluir»; al agregar a una caja vacía primero pasa el público (PATCH) y luego agrega la cadena', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    const include = await within(dialog).findByRole('region', { name: 'Incluir' })
    await user.selectOptions(within(include).getByLabelText('Agregar una cadena'), 'Walgreens')
    await waitFor(() => expect(posts(`/api/v1/offers/${O1}/chains`)).toHaveLength(1))
    const patch = mock.calls.find((c) => c.method === 'PATCH' && c.url.pathname === `/api/v1/offers/${O1}`)
    expect(patch?.body).toEqual({ audienceMode: 'INCLUDE' })
    expect(posts(`/api/v1/offers/${O1}/chains`)[0].body).toEqual({ chainPublicIds: [CHAIN] })
    // el PATCH va antes del POST
    expect(mock.calls.indexOf(patch as Call)).toBeLessThan(mock.calls.indexOf(posts(`/api/v1/offers/${O1}/chains`)[0]))
  })

  it('lote 247: con escogidos en «Excluir», «Incluir» queda deshabilitada; quitar el último confirma y deja la oferta para todos', async () => {
    mock.o1 = { audienceMode: 'EXCLUDE', appliesToAll: false, chains: [{ chainPublicId: CHAIN, name: 'Walgreens', isActive: true, clientCount: 3 }] }
    const user = userEvent.setup()
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    const include = await within(dialog).findByRole('region', { name: 'Incluir' })
    expect(within(include).queryByLabelText('Agregar una cadena')).toBeNull()
    expect(within(include).getByText('Quite lo escogido en la otra caja para usar esta.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Quitar la cadena Walgreens' }))
    const confirm = await screen.findByRole('dialog', { name: '¿Quitar el último?' })
    expect(within(confirm).getByText('La oferta quedará para todos los clientes.')).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Dejarla para todos' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === `/api/v1/offers/${O1}/chains/${CHAIN}`)).toBe(true))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH' && JSON.stringify(c.body) === '{"audienceMode":"ALL"}')).toBe(true))
  })

  it('lote 247: el último de «Incluir» no tiene botón de quitar y se dice por qué; con dos, se quita uno sin pasar a todos', async () => {
    const WALG = { chainPublicId: CHAIN, name: 'Walgreens', isActive: true, clientCount: 3 }
    mock.o1 = { audienceMode: 'INCLUDE', appliesToAll: false, chains: [WALG] }
    const user = userEvent.setup()
    const view = wrap(EDIT)
    let dialog = await openOffer(user, 'Navidad')
    const include = await within(dialog).findByRole('region', { name: 'Incluir' })
    expect(within(include).queryByRole('button', { name: 'Quitar la cadena Walgreens' })).toBeNull()
    expect(within(include).getByText('Una oferta «solo para» los escogidos necesita al menos un cliente o una cadena: agregue otro antes de quitar el último, o desactive la oferta.')).toBeInTheDocument()
    // «Excluir» queda deshabilitada y no dice «quite lo escogido» (no se puede quitar el último)
    const exclude = within(dialog).getByRole('region', { name: 'Excluir' })
    expect(within(exclude).getByText(/desactívela y cree otra/)).toBeInTheDocument()
    expect(within(exclude).queryByText('Quite lo escogido en la otra caja para usar esta.')).toBeNull()
    view.unmount()

    // con un cliente y la cadena: los dos se pueden quitar y no se pide confirmar ni se pasa a «para todos»
    mock.calls.length = 0
    mock.o1 = { audienceMode: 'INCLUDE', appliesToAll: false, chains: [WALG], clients: [{ clientPublicId: 'c-1', code: 'FARM', name: 'Farmacia Central' }] }
    wrap(EDIT)
    dialog = await openOffer(user, 'Navidad')
    await user.click(await within(dialog).findByRole('button', { name: 'Quitar la cadena Walgreens' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.pathname === `/api/v1/offers/${O1}/chains/${CHAIN}`)).toBe(true))
    expect(screen.queryByRole('dialog', { name: '¿Quitar el último?' })).toBeNull()
    expect(mock.calls.some((c) => c.method === 'PATCH' && JSON.stringify(c.body) === '{"audienceMode":"ALL"}')).toBe(false)
  })
})

describe('Precio por paquete en la oferta (2026-12-30)', () => {
  const PACKED = [{ ...ITEMS[0], price: 2, packQty: 3, packPrice: 5, packOnly: true, packRegularPrice: 6, packDiscountPct: 16.67 }, ITEMS[1]]

  it('O22: poner el paquete manda solo unidades, precio al centavo y «solo por paquete»; el error del servidor sale en su casilla', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    await user.click(await within(dialog).findByRole('button', { name: 'Poner paquete a GUA-1' }))
    const pack = await screen.findByRole('dialog', { name: 'Precio por paquete: GUA-1' })
    await user.type(within(pack).getByLabelText('Paquete de'), '3')
    await user.type(within(pack).getByLabelText('% de descuento'), '10')
    expect(within(pack).getByLabelText('Precio del paquete')).toHaveValue('24.30')
    await user.click(within(pack).getByLabelText('Solo por paquete'))
    mock.itemPatch = () => new Response(JSON.stringify({ title: 'Datos inválidos', status: 400, errors: { packQty: ['Mensaje del servidor.'] } }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
    await user.click(within(pack).getByRole('button', { name: 'Guardar' }))
    expect(await within(pack).findByText('Mensaje del servidor.')).toBeInTheDocument()
    expect(within(pack).getByLabelText('Paquete de')).toHaveAttribute('aria-invalid', 'true')
    mock.itemPatch = null
    await user.click(within(pack).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Precio por paquete: GUA-1' })).toBeNull())
    expect(mock.calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ packQty: 3, packPrice: 24.3, packOnly: true })
  })

  it('cambiar solo la casilla no toca el precio guardado; quitar el paquete manda clearPack', async () => {
    mock.o1 = { items: PACKED }
    const user = userEvent.setup()
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    expect(await within(dialog).findByText('Paquete de 3 = $5.00')).toBeInTheDocument()
    const open = async () => {
      await user.click(within(dialog).getByRole('button', { name: 'Cambiar el precio por paquete de GUA-1' }))
      return screen.findByRole('dialog', { name: 'Precio por paquete: GUA-1' })
    }
    let pack = await open()
    await user.click(within(pack).getByLabelText('Solo por paquete'))
    await user.click(within(pack).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ packOnly: false }))
    pack = await open()
    await user.click(within(pack).getByRole('button', { name: 'Quitar paquete' }))
    await waitFor(() => expect(mock.calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ clearPack: true }))
  })

  it('O16d: un kit no ofrece precio por paquete, ni en su renglón ni al escogerlo para agregar', async () => {
    const user = userEvent.setup()
    wrap(EDIT)
    const dialog = await openOffer(user, 'Navidad')
    expect(await within(dialog).findByText('Kit: solo por unidad')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Poner paquete a KIT-OF' })).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Poner paquete' })).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Escoger un producto'), 'KIT-VIEJO')
    await user.click(await screen.findByRole('option', { name: /KIT-VIEJO/ }))
    expect(within(dialog).getByText('Un kit se vende solo por unidad: no lleva precio por paquete.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Poner paquete' })).toBeNull()
  })

  it('el aviso de las listas que le ganan al precio por unidad, con el nombre y el precio de cada una', async () => {
    mock.o1 = {
      items: PACKED,
      warnings: [{ code: 'OFFER_PACK_LOSES_TO_LIST', message: 'Texto del servidor.', productPublicId: GUA, sku: 'GUA-1', lists: [{ priceListPublicId: 'l1', name: 'Mayoristas', isGeneral: false, price: 1.8 }, { priceListPublicId: 'l2', name: 'Base', isGeneral: true, price: 1.9 }] }],
    }
    const user = userEvent.setup()
    wrap(['sales.view'])
    const dialog = await openOffer(user, 'Navidad')
    expect(await within(dialog).findByText('Lista Mayoristas · $1.80')).toBeInTheDocument()
    expect(within(dialog).getByText('Lista general Base · $1.90')).toBeInTheDocument()
    expect(within(dialog).queryByText('Texto del servidor.')).toBeNull()
    // solo lectura: se ve el paquete, sin botones
    expect(within(dialog).getByText('Paquete de 3 = $5.00')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /Poner paquete|Cambiar el precio por paquete/ })).toBeNull()
  })
})
