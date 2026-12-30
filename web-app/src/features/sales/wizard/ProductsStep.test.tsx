// Lote 223 (P3) — paso 2 del pedido guiado: pestañas por marca, ofertas como tarjetas con + / −, la lista completa con su casilla de cantidad (teclear agrega la
// línea) y el carrito fijo (conteo, subtotal, corregir o quitar), sobre el catálogo simulado de GET /sales-orders/catalog.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../../kernel/i18n/i18n'
import { CartBar, ProductsStep } from './ProductsStep'
import type { FakeApi } from './wizardTestApi'
import { StepHarness, WizardProviders } from './wizardTestKit'
import { cartToLines, type WizardState } from './wizardRules'

// «Todos» es la pestaña por omisión (requerimiento 4): estas pruebas miran una marca, así que la escogen
async function pickBrand(name: string) {
  await userEvent.click(await screen.findByRole('tab', { name }))
}


const mock = vi.hoisted(() => ({ requests: [], route: null }) as FakeApi)

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const { fakeFetch } = await import('./wizardTestApi')
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch: fakeFetch(mock) }) }
})

const item = (id: string, sku: string, name: string, price: number | null, extra: Record<string, unknown> = {}) => ({ productPublicId: id, sku, name, price, priceSource: 'GENERAL_LIST', isKit: false, kitAdjustable: false, isPromotion: false, imagePublicId: null, ...extra })

const CATALOG = {
  clientPublicId: 'c-1',
  date: '2026-11-07',
  brands: [
    {
      brand: 'Ammex',
      offers: [item('k-1', 'OFERTA1', 'Oferta guantes y cajas', 41.94, { isKit: true, isPromotion: true, imagePublicId: 'f-1' })],
      products: [item('p-1', '52800', 'Guantes de nitrilo', 6.25, { priceSource: 'CLIENT_LIST' }), item('p-2', '52810', 'Guantes de látex', null)],
    },
    { brand: 'Uline', offers: [], products: [item('p-3', '070120', 'Caja de cartón', 3.5)] },
    { brand: null, offers: [], products: [item('p-4', 'SUELTO', 'Producto sin marca', 1)] },
  ],
}

function Step({ initial, onState }: { initial?: Partial<WizardState>; onState?: (s: WizardState) => void }) {
  return (
    <StepHarness initial={{ clientPublicId: 'c-1', ...initial }} onState={onState}>
      {(state, change) => (
        <>
          <ProductsStep state={state} onChange={change} />
          <CartBar state={state} onChange={change} saved={null} />
        </>
      )}
    </StepHarness>
  )
}

describe('ProductsStep — paso 2 del pedido guiado', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.route = (r) => (r.method === 'GET' && r.path === '/api/v1/sales-orders/catalog' ? CATALOG : undefined)
  })

  it('pide el catálogo con los precios del cliente y pinta una pestaña por marca (sin marca al final)', async () => {
    render(<WizardProviders><Step /></WizardProviders>)
    const tabs = await screen.findByRole('tablist', { name: 'Marcas' })
    expect(within(tabs).getAllByRole('tab').map((x) => x.textContent)).toEqual(['Todos', 'Ammex', 'Uline', 'Sin marca'])
    // «Todos» es la pestaña por omisión
    expect(within(tabs).getByRole('tab', { selected: true }).textContent).toBe('Todos')
    await pickBrand('Ammex')
    expect(mock.requests.find((r) => r.path === '/api/v1/sales-orders/catalog')?.url.searchParams.get('clientPublicId')).toBe('c-1')
    const offers = screen.getByRole('list', { name: 'Ofertas de Ammex' })
    expect(within(offers).getByText('Oferta guantes y cajas')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Productos de Ammex' })
    expect(within(list).getByText('Guantes de nitrilo')).toBeInTheDocument()
    // sin precio para este cliente: la casilla queda apagada
    expect(within(list).getByRole('textbox', { name: 'Cantidad de 52810' })).toBeDisabled()
    expect(within(list).getByText('Sin precio')).toBeInTheDocument()
  })

  it('cada renglón de la lista lleva su cuadrito de foto; sin foto queda vacío y sin botón de ampliar', async () => {
    render(<WizardProviders><Step /></WizardProviders>)
    await pickBrand('Ammex')
    const list = await screen.findByRole('list', { name: 'Productos de Ammex' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.querySelector('.wz-thumb')).not.toBeNull()
      expect(within(row).queryByRole('button', { name: /Ver la foto de/ })).toBeNull()
    }
    expect(document.querySelector('.wz-thumb-big')).toBeNull()
  })

  it('teclear una cantidad agrega la línea y el carrito muestra el conteo y el subtotal', async () => {
    const user = userEvent.setup()
    let last: WizardState | null = null
    render(<WizardProviders><Step onState={(s) => (last = s)} /></WizardProviders>)
    await pickBrand('Ammex')
    const list = await screen.findByRole('list', { name: 'Productos de Ammex' })
    await user.type(within(list).getByRole('textbox', { name: 'Cantidad de 52800' }), '4')
    expect(last!.cart).toMatchObject([{ productPublicId: 'p-1', sku: '52800', quantity: '4', price: 6.25 }])
    const cart = screen.getByRole('button', { name: /Carrito: 1 producto\(s\), 4 unidad\(es\)/ })
    expect(cart).toHaveTextContent('$25.00')
    expect(cart).toHaveAttribute('aria-expanded', 'false')
  })

  it('ofertas con + / − y otra marca en su pestaña; el carrito abierto corrige y quita', async () => {
    const user = userEvent.setup()
    let last: WizardState | null = null
    render(<WizardProviders><Step onState={(s) => (last = s)} /></WizardProviders>)
    await pickBrand('Ammex')
    const offers = await screen.findByRole('list', { name: 'Ofertas de Ammex' })
    const more = within(offers).getByRole('button', { name: 'Agregar uno de Oferta guantes y cajas' })
    await user.click(more)
    await user.click(more)
    expect(within(offers).getByRole('textbox', { name: 'Cantidad de OFERTA1' })).toHaveValue('2')
    await user.click(within(offers).getByRole('button', { name: 'Quitar uno de Oferta guantes y cajas' }))
    expect(within(offers).getByRole('textbox', { name: 'Cantidad de OFERTA1' })).toHaveValue('1')

    await user.click(screen.getByRole('tab', { name: 'Uline' }))
    expect(screen.queryByRole('list', { name: 'Ofertas de Uline' })).not.toBeInTheDocument()
    await user.type(within(screen.getByRole('list', { name: 'Productos de Uline' })).getByRole('textbox', { name: 'Cantidad de 070120' }), '3')
    expect(last!.cart.map((l) => l.sku)).toEqual(['OFERTA1', '070120'])

    await user.click(screen.getByRole('button', { name: /Carrito: 2 producto/ }))
    const region = screen.getByRole('region', { name: 'Carrito' })
    const qty = within(region).getByRole('textbox', { name: 'Cantidad de 070120' })
    await user.clear(qty)
    await user.type(qty, '5')
    expect(last!.cart.find((l) => l.sku === '070120')?.quantity).toBe('5')
    await user.click(within(region).getByRole('button', { name: 'Quitar OFERTA1 del carrito' }))
    await waitFor(() => expect(last!.cart.map((l) => l.sku)).toEqual(['070120']))
  })

  // 2026-12-15 (requerimiento 6): venta por paquete
  it('un producto que se vende solo por paquete lleva «Paquetes» y «Unidades» amarradas, el + / − va de a paquete y lo que no es múltiplo sale en rojo (V14 y V15)', async () => {
    const user = userEvent.setup()
    let last: WizardState | null = null
    mock.route = (r) =>
      r.method === 'GET' && r.path === '/api/v1/sales-orders/catalog'
        ? {
            ...CATALOG,
            brands: [
              {
                brand: 'Ammex',
                offers: [item('k-6', 'OFERTA6', 'Oferta de seis', 12, { isPromotion: true, packQty: 6, sellByPack: true, salePackQty: 6 })],
                products: [item('p-6', 'MED-1', 'Guantes x 6', 2, { packQty: 6, sellByPack: true, salePackQty: 6 }), item('p-7', 'MED-2', 'Cajas (empaque informativo)', 1, { packQty: 12, sellByPack: false, salePackQty: null })],
              },
            ],
          }
        : undefined
    render(<WizardProviders><Step onState={(s) => (last = s)} /></WizardProviders>)
    await pickBrand('Ammex')
    const list = await screen.findByRole('list', { name: 'Productos de Ammex' })
    const packs = within(list).getByRole('textbox', { name: 'Paquetes de MED-1' })
    const units = within(list).getByRole('textbox', { name: 'Unidades de MED-1' })
    const row = units.closest('li')!
    expect(within(row).getByText('Paquete de 6')).toBeInTheDocument()
    expect(within(row).getByText('Paquetes')).toBeInTheDocument()
    expect(within(row).getByText('Unidades')).toBeInTheDocument()
    // V15: el empaque informativo (de despacho) no se anuncia ni obliga: una sola casilla, como siempre
    const single = within(list).getByRole('textbox', { name: 'Cantidad de MED-2' })
    const info = single.closest('li')!
    expect(within(info).queryByText(/Paquete/)).toBeNull()
    expect(within(info).getAllByRole('textbox')).toHaveLength(1)

    // V14: al agregarlo, 1 paquete = 6 unidades; el + / − va de 6 en 6
    await user.click(within(row).getByRole('button', { name: 'Agregar un paquete de Guantes x 6' }))
    expect([packs, units].map((x) => (x as HTMLInputElement).value)).toEqual(['1', '6'])
    await user.click(within(row).getByRole('button', { name: 'Agregar un paquete de Guantes x 6' }))
    expect([packs, units].map((x) => (x as HTMLInputElement).value)).toEqual(['2', '12'])
    // escribir 3 en Paquetes pone 18; escribir 12 en Unidades pone 2
    await user.clear(packs)
    await user.type(packs, '3')
    expect(units).toHaveValue('18')
    expect(last!.cart.find((l) => l.sku === 'MED-1')).toMatchObject({ quantity: '18', packQty: 6, price: 2 })
    await user.clear(units)
    await user.type(units, '12')
    expect(packs).toHaveValue('2')
    expect(within(row).queryByRole('alert')).toBeNull()
    // 7 unidades: el mensaje de siempre y «Paquetes» en blanco
    await user.clear(units)
    await user.type(units, '7')
    expect(within(row).getByRole('alert')).toHaveTextContent('La cantidad de MED-1 debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.')
    expect(units).toHaveAttribute('aria-invalid', 'true')
    expect(packs).toHaveValue('')
    await user.click(within(row).getByRole('button', { name: 'Quitar un paquete de Guantes x 6' }))
    expect(units).toHaveValue('6')
    await user.type(single, '5')
    expect(within(info).queryByRole('alert')).toBeNull()

    // la oferta: las mismas dos casillas, de 6 en 6
    const offers = screen.getByRole('list', { name: 'Ofertas de Ammex' })
    const more = within(offers).getByRole('button', { name: 'Agregar un paquete de Oferta de seis' })
    await user.click(more)
    await user.click(more)
    expect(within(offers).getByRole('textbox', { name: 'Unidades de OFERTA6' })).toHaveValue('12')
    await user.click(within(offers).getByRole('button', { name: 'Quitar un paquete de Oferta de seis' }))
    expect(within(offers).getByRole('textbox', { name: 'Paquetes de OFERTA6' })).toHaveValue('1')

    // en el carrito: las dos casillas, el aviso al corregir mal y el − que no baja del primer paquete (para quitar está su botón)
    await user.click(screen.getByRole('button', { name: /Carrito: 3 producto/ }))
    const region = screen.getByRole('region', { name: 'Carrito' })
    const qty = within(region).getByRole('textbox', { name: 'Unidades de MED-1' })
    const cartLine = qty.closest('li')!
    expect(within(cartLine).getByText('Paquete de 6')).toBeInTheDocument()
    expect(within(cartLine).getByRole('button', { name: 'Quitar un paquete de Guantes x 6' })).toBeDisabled()
    await user.clear(qty)
    await user.type(qty, '7')
    expect(within(cartLine).getByRole('alert')).toHaveTextContent('La cantidad de MED-1 debe ser múltiplo de 6')
    expect(last!.cart.find((l) => l.sku === 'MED-1')).toMatchObject({ quantity: '7', packQty: 6 })
    expect(within(region).getByRole('textbox', { name: 'Cantidad de MED-2' })).toHaveValue('5')
  })

  it('requerimiento 7: el vendedor sin sales.price ajusta el precio de la combinación con mínimo (solo hacia abajo); por debajo del mínimo sale en rojo', async () => {
    const user = userEvent.setup()
    let last: WizardState | null = null
    mock.route = (r) =>
      r.method === 'GET' && r.path === '/api/v1/sales-orders/catalog'
        ? {
            ...CATALOG,
            brands: [
              {
                brand: 'Ammex',
                offers: [],
                products: [
                  item('p-8', 'MED-1', 'Tirillas', 9, { priceSource: 'CLIENT_LIST', priceAdjustable: true, minPrice: 7 }),
                  item('p-9', 'MED-2', 'Lancetas', 20),
                ],
              },
            ],
          }
        : undefined
    render(<WizardProviders><Step onState={(s) => (last = s)} /></WizardProviders>)
    await pickBrand('Ammex')
    const list = await screen.findByRole('list', { name: 'Productos de Ammex' })
    const row = within(list).getByRole('textbox', { name: 'Cantidad de MED-1' }).closest('li')!
    const other = within(list).getByRole('textbox', { name: 'Cantidad de MED-2' }).closest('li')!
    // solo la combinación con ajuste lleva el precio editable y su mínimo
    expect(within(row).getByText('Mínimo: $7.00')).toBeInTheDocument()
    expect(within(other).queryByRole('textbox', { name: 'Precio de MED-2' })).toBeNull()

    await user.type(within(row).getByRole('textbox', { name: 'Cantidad de MED-1' }), '2')
    const price = within(row).getByRole('textbox', { name: 'Precio de MED-1' })
    await user.type(price, '6.5')
    expect(within(row).getByRole('alert')).toHaveTextContent('El precio de MED-1 no puede ser menor que el mínimo permitido para este cliente ($7.00).')
    expect(price).toHaveAttribute('aria-invalid', 'true')
    // subir del de lista tampoco (el ajuste solo baja)
    await user.clear(price)
    await user.type(price, '9.5')
    expect(within(row).getByRole('alert')).toHaveTextContent('El precio de MED-1 solo se puede bajar: no puede pasar del precio de lista ($9.00).')
    // 8 sí: «Precio ajustado» y viaja como unitPrice
    await user.clear(price)
    await user.type(price, '8')
    expect(within(row).queryByRole('alert')).toBeNull()
    expect(within(row).getByText('Precio ajustado')).toBeInTheDocument()
    expect(last!.cart.find((l) => l.sku === 'MED-1')).toMatchObject({ typedPrice: '8', price: 9, minPrice: 7, priceAdjustable: true })
    expect(cartToLines(last!.cart)).toEqual([{ productPublicId: 'p-8', quantity: 2, unitPrice: 8, components: undefined }])
  })

  it('el buscador filtra la lista de la marca por SKU o nombre', async () => {
    const user = userEvent.setup()
    render(<WizardProviders><Step /></WizardProviders>)
    await pickBrand('Ammex')
    const list = await screen.findByRole('list', { name: 'Productos de Ammex' })
    await user.type(screen.getByRole('searchbox', { name: /Buscar por SKU o nombre/ }), 'nitrilo')
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    await user.clear(screen.getByRole('searchbox', { name: /Buscar por SKU o nombre/ }))
    await user.type(screen.getByRole('searchbox', { name: /Buscar por SKU o nombre/ }), 'zzz')
    expect(screen.getByText('Ningún producto ni oferta coincide con la búsqueda.')).toBeInTheDocument()
  })

  it('Lote 230: en el carrito, una pieza del kit con sustitutos lleva «Cambiar»; escoger deja «en lugar de» y la línea manda todas las piezas', async () => {
    const user = userEvent.setup()
    let last: WizardState | null = null
    mock.route = (r) => {
      if (r.method === 'GET' && r.path === '/api/v1/sales-orders/catalog') return CATALOG
      if (r.method === 'GET' && r.path === '/api/v1/sales-orders/kits/k-1/substitutes')
        return {
          kitPublicId: 'k-1', sku: 'OFERTA1', name: 'Oferta guantes y cajas', adjustable: false,
          components: [
            {
              productPublicId: 'p-1', sku: '52800', name: 'Guantes de nitrilo M', quantity: 2, notSubstitutable: false, categoryPath: 'Guantes / Nitrilo', salePrice: 6.25,
              substitutes: [{ productPublicId: 'p-9', sku: '52801', name: 'Guantes de nitrilo L', brand: 'Ammex', salePrice: 6.25 }],
            },
            { productPublicId: 'p-3', sku: '070120', name: 'Caja de cartón', quantity: 1, notSubstitutable: true, substitutes: [] },
          ],
        }
      return undefined
    }
    render(<WizardProviders><Step onState={(s) => (last = s)} /></WizardProviders>)
    await pickBrand('Ammex')
    const offers = await screen.findByRole('list', { name: 'Ofertas de Ammex' })
    await user.click(within(offers).getByRole('button', { name: 'Agregar uno de Oferta guantes y cajas' }))
    await user.click(screen.getByRole('button', { name: /Carrito: 1 producto/ }))
    const region = screen.getByRole('region', { name: 'Carrito' })
    // la pieza «no sustituible» no lleva el botón
    expect(await within(region).findByRole('button', { name: 'Cambiar 52800' })).toBeInTheDocument()
    expect(within(region).queryByRole('button', { name: 'Cambiar 070120' })).toBeNull()
    await user.click(within(region).getByRole('button', { name: 'Cambiar 52800' }))
    await user.click(within(region).getByRole('button', { name: 'Usar 52801 en lugar de 52800' }))
    expect(within(region).getByText('Guantes de nitrilo L')).toBeInTheDocument()
    expect(within(region).getByText('en lugar de 52800')).toBeInTheDocument()
    // el precio de la línea no cambia
    expect(within(region).getByText('$41.94')).toBeInTheDocument()
    expect(cartToLines(last!.cart)).toEqual([
      {
        productPublicId: 'k-1',
        quantity: 1,
        components: [
          { productPublicId: 'p-9', quantity: 2, substitutesProductPublicId: 'p-1' },
          { productPublicId: 'p-3', quantity: 1 },
        ],
      },
    ])
    // Deshacer vuelve la pieza del kit
    await user.click(within(region).getByRole('button', { name: 'Deshacer el cambio de 52800' }))
    expect(within(region).queryByText('en lugar de 52800')).toBeNull()
    expect(cartToLines(last!.cart)[0].components).toEqual([
      { productPublicId: 'p-1', quantity: 2 },
      { productPublicId: 'p-3', quantity: 1 },
    ])
  })

  it('2026-12-30 (O24): con precio por paquete anuncia el paquete, enseña la cuenta del renglón y el carrito dice el ahorro', async () => {
    const offer = item('p-9', 'GUA-3', 'Guantes de vinilo', 2, { priceSource: 'OFFER', offerName: 'Oferta de enero', packQty: 3, packPrice: 5, packOnly: false, sellByPack: false, salePackQty: null })
    const only = item('p-8', 'GAS-3', 'Gasas', 2, { priceSource: 'OFFER', packQty: 3, packPrice: 5, packOnly: true, sellByPack: true, salePackQty: 3 })
    mock.route = (r) => (r.method === 'GET' && r.path === '/api/v1/sales-orders/catalog' ? { ...CATALOG, brands: [{ brand: 'Ammex', offers: [], products: [offer, only] }] } : undefined)
    const user = userEvent.setup()
    render(<WizardProviders><Step /></WizardProviders>)
    const qty = await screen.findByRole('textbox', { name: 'Cantidad de GUA-3' })   // suelto o por paquete: una sola casilla
    const row = qty.closest('li')!
    expect(within(row).getByText('Paquete de 3 por $5.00')).toBeInTheDocument()
    await user.type(qty, '2')
    expect(within(row).getByText('Con 3 unidades se completa un paquete y baja el precio.')).toBeInTheDocument()
    await user.clear(qty)
    await user.type(qty, '7')
    expect(within(row).getByTestId('pack-math')).toHaveTextContent('7 × $2.00 = $14.00Descuento por paquete −$2.00 (2 paquetes)Neto $12.00')
    const cart = screen.getByRole('button', { name: /^Carrito/ })
    expect(cart).toHaveTextContent('$12.00')
    expect(cart).toHaveTextContent('Ahorra $2.00')
    // solo por paquete: las dos casillas, de 3 en 3
    const packs = screen.getByRole('textbox', { name: 'Paquetes de GAS-3' })
    expect(within(packs.closest('li')!).getByText('Solo por paquete: 3 por $5.00')).toBeInTheDocument()
    await user.type(packs, '1')
    expect(within(packs.closest('li')!).getByTestId('pack-math')).toHaveTextContent('−$1.00 (1 paquete)Neto $5.00')
    expect(cart).toHaveTextContent('Ahorra $3.00')
  })
})
