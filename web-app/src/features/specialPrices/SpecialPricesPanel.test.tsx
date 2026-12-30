// Lote 247 — «Precios especiales» sobre un fetch simulado: la tabla (precio, estado, lista general, se cobra hoy con su origen), el aviso de «más caro que la lista
// general», los de la cadena y las listas en la ficha del cliente, alta con validación y cuerpo, quitar con confirmación, los permisos y el módulo apagado.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { SpecialPricesPanel } from './SpecialPricesPanel'

interface Call {
  method: string
  url: URL
  body: unknown
}
const mock = vi.hoisted(() => ({ calls: [] as Call[], fail: null as null | Response }))
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const text = req.method === 'GET' ? '' : await req.text()
    const call = { method: req.method, url: new URL(req.url), body: text ? JSON.parse(text) : undefined }
    mock.calls.push(call)
    if (mock.fail && call.method !== 'GET') return mock.fail
    const out = route(call)
    return out instanceof Response ? out : new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const CLIENT = 'aaaaaaaa-0000-0000-0000-0000000000c1'
const CHAIN = 'aaaaaaaa-0000-0000-0000-0000000000c2'
const PROD = 'aaaaaaaa-0000-0000-0000-0000000000a1'
const ROW = (itemId: number, sku: string, extra: object = {}) => ({
  itemId, priceListPublicId: 'l1', productPublicId: PROD, sku, productName: `Producto ${sku}`, brand: null, isKit: false, price: 8.5, validFrom: '2026-11-01', validTo: null,
  state: 'ACTIVE', daysToExpire: null, generalListPrice: 10, aboveGeneral: false, productSalePrice: 12, productIsActive: true, chargedPrice: 8.5, chargedSource: 'CLIENT_LIST', chargedSourceName: null, ...extra,
})
const DTO = (kind: string, extra: object = {}) => ({
  ownerKind: kind, ownerPublicId: kind === 'CLIENT' ? CLIENT : CHAIN, ownerName: 'Farmacia Central', ownerIsActive: true, chainPublicId: null, chainName: null, chainRowCount: 0,
  rows: [ROW(1, 'MED-1'), ROW(2, 'MED-2', { price: 11, aboveGeneral: true, chargedPrice: 10, chargedSource: 'GENERAL_LIST' })], chainRows: [], clientLists: [], warnings: [], ...extra,
})
let dto: unknown

function route({ method, url }: Call): unknown {
  const p = url.pathname
  if (p.startsWith('/api/v1/special-prices/')) return dto
  if (method === 'GET' && p === '/api/v1/products')
    return { total: 1, skip: 0, take: 50, items: [{ id: 1, publicId: PROD, sku: 'MED-3', name: 'Medidor', isOwn: true, isActive: true, salePrice: 12, sellByPack: true, salePackQty: 6 }] }
  return []
}

function wrap(kind: 'client' | 'chain', permissions: string[], modules = ['SALES_ORDERS'], ownerActive = true, policy: { pricePolicy?: string; rowVersion?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={permissions} modules={modules}>
          <SpecialPricesPanel ownerKind={kind} ownerPublicId={kind === 'client' ? CLIENT : CHAIN} ownerActive={ownerActive} {...policy} />
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}
const EDIT = ['sales.view', 'sales.pricelist']
const sent = (method: string) => mock.calls.filter((c) => c.method === method && c.url.pathname.startsWith('/api/v1/special-prices/'))

beforeAll(() => setLang('es'))
beforeEach(() => {
  window.localStorage.clear()
  mock.calls = []
  mock.fail = null
  dto = DTO('CLIENT')
})

describe('SpecialPricesPanel', () => {
  it('la tabla muestra precio, lista general, se cobra hoy con su origen y el aviso de «más caro que la lista general»', async () => {
    dto = DTO('CLIENT', { warnings: [{ code: 'SPECIAL_ABOVE_GENERAL', message: 'Precio especial más caro que la lista general: MED-2 a $11.00.', productPublicId: PROD }] })
    wrap('client', EDIT)
    const table = await screen.findByRole('table', { name: 'Precios especiales' })
    for (const h of ['Producto', 'Precio', 'Desde', 'Hasta', 'Estado', 'Lista general', 'Se cobra hoy']) expect(within(table).getByRole('button', { name: h })).toBeInTheDocument()
    expect(within(table).getByText('MED-1')).toBeInTheDocument()
    expect(within(table).getAllByText('Sin fecha final').length).toBe(2)
    expect(within(table).getByText('Precio especial')).toBeInTheDocument() // origen CLIENT_LIST
    expect(within(table).getAllByText('Lista general').length).toBeGreaterThan(1) // el encabezado y el origen GENERAL_LIST
    expect(within(table).getByText('Más caro que la lista general')).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Avisos de precios especiales' })).toHaveTextContent('MED-2 a $11.00')
  })

  it('en la ficha del cliente salen los de su cadena (solo lectura, con enlace) y las listas que lo incluyen', async () => {
    dto = DTO('CLIENT', {
      chainPublicId: CHAIN, chainName: 'Walgreens', chainRowCount: 1, chainRows: [ROW(9, 'CAD-1', { chargedSource: 'CHAIN_LIST' })],
      clientLists: [{ priceListPublicId: 'l9', name: 'Lista de farmacias', state: 'ACTIVE', itemCount: 4, matchedBy: 'CHAIN' }],
    })
    wrap('client', EDIT)
    const section = await screen.findByRole('region', { name: 'De su cadena «Walgreens»' })
    expect(within(section).getByText('CAD-1')).toBeInTheDocument()
    expect(within(section).getByRole('link', { name: 'Abrir la cadena' })).toHaveAttribute('href', `/catalog/chains?id=${CHAIN}`)
    // solo lectura: sin acciones en las filas de la cadena
    expect(within(section).queryByRole('button', { name: 'Quitar' })).toBeNull()
    expect(screen.getByText('Lista de farmacias · por su cadena')).toBeInTheDocument()
  })

  it('alta: valida antes de enviar y manda el cuerpo; el error del servidor sale tal cual', async () => {
    const user = userEvent.setup()
    wrap('chain', EDIT)
    dto = DTO('CHAIN')
    await screen.findByRole('table', { name: 'Precios especiales' })
    await user.click(screen.getByRole('button', { name: 'Agregar precio especial' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escoja el producto o kit.')
    expect(sent('POST')).toHaveLength(0)
    await user.click(screen.getByRole('combobox', { name: 'Producto o kit' }))
    await user.click(await screen.findByRole('option', { name: /MED-3/ }))
    await user.type(screen.getByLabelText('Precio'), '9.25')
    mock.fail = new Response(JSON.stringify({ title: 'La cadena está inactiva.', status: 422 }), { status: 422, headers: { 'Content-Type': 'application/problem+json' } })
    await user.click(screen.getByRole('button', { name: 'Agregar precio especial' }))
    await waitFor(() => expect(sent('POST')).toHaveLength(1))
    expect(sent('POST')[0].body).toMatchObject({ productPublicId: PROD, price: 9.25, validTo: null })
    expect(await screen.findByText('La cadena está inactiva.')).toBeInTheDocument()
  })

  it('requerimiento 7: en el cliente, «Permitir ajuste del vendedor» pide el precio mínimo (no mayor que el precio) y lo manda; la tabla dice el mínimo', async () => {
    const user = userEvent.setup()
    dto = DTO('CLIENT', { rows: [ROW(1, 'MED-1', { price: 9, allowSellerAdjust: true, minPrice: 7 })] })
    wrap('client', EDIT)
    const table = await screen.findByRole('table', { name: 'Precios especiales' })
    expect(within(table).getByText('Mín. $7.00')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Producto o kit' }))
    await user.click(await screen.findByRole('option', { name: /MED-3/ }))
    await user.type(screen.getByLabelText('Precio'), '9')
    expect(screen.queryByLabelText('Precio mínimo')).toBeNull()
    await user.click(screen.getByRole('switch', { name: 'Permitir ajuste del vendedor' }))
    await user.type(screen.getByLabelText('Precio mínimo'), '9.5')
    await user.click(screen.getByRole('button', { name: 'Agregar precio especial' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('El precio mínimo no puede ser mayor que el precio especial.')
    expect(sent('POST')).toHaveLength(0)
    await user.clear(screen.getByLabelText('Precio mínimo'))
    await user.type(screen.getByLabelText('Precio mínimo'), '7')
    await user.click(screen.getByRole('button', { name: 'Agregar precio especial' }))
    await waitFor(() => expect(sent('POST')).toHaveLength(1))
    expect(sent('POST')[0].body).toMatchObject({ productPublicId: PROD, price: 9, allowSellerAdjust: true, minPrice: 7 })
  })

  it('requerimiento 7: en la cadena no hay ajuste del vendedor (es por producto y cliente)', async () => {
    dto = DTO('CHAIN')
    wrap('chain', EDIT)
    await screen.findByRole('table', { name: 'Precios especiales' })
    expect(screen.queryByRole('switch', { name: 'Permitir ajuste del vendedor' })).toBeNull()
  })

  it('quitar pide confirmación y borra el renglón', async () => {
    const user = userEvent.setup()
    wrap('client', EDIT)
    const table = await screen.findByRole('table', { name: 'Precios especiales' })
    const row = within(table).getByText('MED-1').closest('tr') as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'Quitar' }))
    const dialog = await screen.findByRole('dialog', { name: '¿Quitar el precio especial?' })
    expect(sent('DELETE')).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Quitar' }))
    await waitFor(() => expect(sent('DELETE')).toHaveLength(1))
    expect(sent('DELETE')[0].url.pathname).toBe(`/api/v1/special-prices/clients/${CLIENT}/1`)
  })

  it('con solo sales.view no hay alta ni acciones; sin el módulo o sin permiso no se pinta; con dueño inactivo no admite precios', async () => {
    const view = wrap('client', ['sales.view'])
    await screen.findByRole('table', { name: 'Precios especiales' })
    expect(screen.queryByRole('button', { name: 'Agregar precio especial' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cambiar precio' })).toBeNull()
    view.unmount()
    const off = wrap('client', EDIT, [])
    expect(off.container).toBeEmptyDOMElement()
    off.unmount()
    const noPerm = wrap('client', ['clients.read'])
    expect(noPerm.container).toBeEmptyDOMElement()
    noPerm.unmount()
    wrap('client', EDIT, ['SALES_ORDERS'], false)
    expect(await screen.findByText('Está inactivo: no admite precios nuevos.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Agregar precio especial' })).toBeNull()
  })

  it('2026-12-30: al escoger el producto propone la regla de paquete de su ficha; la cantidad es obligatoria y el 400 del servidor sale en su campo', async () => {
    const user = userEvent.setup()
    dto = DTO('CLIENT', { rows: [ROW(1, 'MED-1', { sellByPack: true, salePackQty: 12 }), ROW(2, 'MED-2')] })
    wrap('client', EDIT)
    const table = await screen.findByRole('table', { name: 'Precios especiales' })
    expect(within(table).getByText('Paquete de 12')).toBeInTheDocument()
    const qty = () => screen.getByLabelText('Unidades del paquete de venta')
    expect(qty()).toBeDisabled()
    await user.click(screen.getByRole('combobox', { name: 'Producto o kit' }))
    await user.click(await screen.findByRole('option', { name: /MED-3/ }))
    expect(screen.getByRole('switch', { name: 'Se vende solo por paquete' })).toBeChecked()
    expect(qty()).toHaveValue('6')
    expect(screen.getByText('En los pedidos se pide de 6 en 6. Es la regla de la ficha del producto; puede cambiarla.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Precio'), '9')
    await user.clear(qty())
    await user.click(screen.getByRole('button', { name: 'Agregar precio especial' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indique cuántas unidades trae el paquete de venta.')
    expect(sent('POST')).toHaveLength(0)
    await user.type(qty(), '24')
    mock.fail = new Response(JSON.stringify({ title: 'Datos inválidos', status: 400, errors: { salePackQty: ['Mensaje del servidor.'] } }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
    await user.click(screen.getByRole('button', { name: 'Agregar precio especial' }))
    expect(await screen.findByText('Mensaje del servidor.')).toBeInTheDocument()
    expect(qty()).toHaveAttribute('aria-invalid', 'true')
    expect(sent('POST')[0].body).toMatchObject({ price: 9, sellByPack: true, salePackQty: 24 })
  })

  it('2026-12-30 (P9): «Precio más bajo» o el propio: se guarda en la ficha del cliente o de la cadena; sin permiso de esa ficha solo se lee', async () => {
    const user = userEvent.setup()
    const patches = () => mock.calls.filter((c) => c.method === 'PATCH')
    const view = wrap('client', [...EDIT, 'clients.update'])
    const select = await screen.findByLabelText('Precio que se le da al cliente')
    expect(select).toHaveValue('LOWEST')
    expect(within(select).getByRole('option', { name: 'Precio más bajo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    await user.selectOptions(select, 'Precio del cliente')
    expect(screen.getByText(/se cobra ese precio aunque haya otro más bajo o una oferta/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].url.pathname).toBe(`/api/v1/clients/${CLIENT}/profile`)
    expect(patches()[0].body).toEqual({ pricePolicy: 'OWN' })
    view.unmount()

    mock.calls = []
    dto = DTO('CHAIN')
    const chain = wrap('chain', [...EDIT, 'sales.chain'], ['SALES_ORDERS'], true, { pricePolicy: 'OWN', rowVersion: 'rv1' })
    const chainSelect = await screen.findByLabelText('Precio que se les da a los clientes de la cadena')
    expect(chainSelect).toHaveValue('OWN')
    expect(within(chainSelect).getByRole('option', { name: 'Precio de la cadena' })).toBeInTheDocument()
    await user.selectOptions(chainSelect, 'LOWEST')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].url.pathname).toBe(`/api/v1/client-chains/${CHAIN}`)
    expect(patches()[0].body).toEqual({ pricePolicy: 'LOWEST', rowVersion: 'rv1' })
    chain.unmount()

    wrap('client', EDIT, ['SALES_ORDERS'], true, { pricePolicy: 'OWN' })
    await screen.findByRole('table', { name: 'Precios especiales' })
    expect(screen.queryByLabelText('Precio que se le da al cliente')).toBeNull()
    expect(screen.getByText('Precio del cliente')).toBeInTheDocument()
  })

  it('2026-12-30: el aviso OWN_ABOVE_GENERAL dice que se cobra el precio propio', async () => {
    dto = DTO('CLIENT', { warnings: [{ code: 'OWN_ABOVE_GENERAL', message: 'texto del servidor', productPublicId: PROD, sku: 'MED-2', price: 11, generalListPrice: 10 }] })
    wrap('client', EDIT)
    expect(await screen.findByRole('status', { name: 'Avisos de precios especiales' })).toHaveTextContent(
      'Precio propio más caro que la lista general: MED-2 a $11.00 y en la lista general a $10.00. Se cobra el precio propio, como dice la ficha.',
    )
  })
})
