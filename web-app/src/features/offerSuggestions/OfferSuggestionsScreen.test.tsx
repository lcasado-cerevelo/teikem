// 2026-12-23 — «Sugerencias de ofertas» sobre un fetch simulado: filas con sus motivos y departamento, filtros (departamento con subcategorías, tipo), lo que no se puede
// convertir, el cuerpo exacto de crear la oferta en borrador (precio editado, público dirigido), el error del servidor, descartar, restaurar y los criterios.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { FormatProvider } from '../../kernel/format'
import { setLang } from '../../kernel/i18n/i18n'
import OfferSuggestionsScreen from './OfferSuggestionsScreen'

type Req = { method: string; path: string; body: unknown }
const mock = vi.hoisted(() => ({ requests: [] as Req[], createError: null as null | { status: number; body: object }, dismissed: [] as object[] }))
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const path = new URL(req.url).pathname
    const text = req.method === 'GET' ? '' : await req.text()
    const body = text ? JSON.parse(text) : null
    mock.requests.push({ method: req.method, path, body })
    if (path === '/api/v1/offer-suggestions') return json(LIST)
    if (path === '/api/v1/offer-suggestions/settings') return json(req.method === 'PUT' ? { ...SETTINGS, ...body } : SETTINGS)
    if (path === '/api/v1/offer-suggestions/dismissed' || path === '/api/v1/offer-suggestions/dismiss' || path === '/api/v1/offer-suggestions/restore') return json(mock.dismissed)
    if (path === '/api/v1/offer-suggestions/create-offer') return mock.createError ? json(mock.createError.body, mock.createError.status) : json(OFFER)
    if (path === `/api/v1/offers/${OFFER.publicId}`) return json(OFFER)
    return json([])
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const ROW = (n: number, extra: object) => ({
  productPublicId: `p${n}`, sku: `SKU-${n}`, name: `Producto ${n}`, brand: null, departmentId: null, department: null, categoryId: null, categoryPath: null, severity: 1,
  reasons: [{ type: 'OVERSTOCK', severity: 1, quantity: 100, months: 10, units: 10 }], stock: 100, nearestExpiry: null, units30: 10, units90: 30, lastSale: '2026-12-20', currentPrice: 10, cost: 5,
  currentMarginPercent: 100, suggestedPrice: 9, discountPercent: 10, suggestedMarginPercent: 80, floorPrice: 5.25, limitedByFloor: false, blocker: null, targeted: false, clientPublicIds: [], otherOffers: [],
  ...extra,
})
const LIST = {
  today: '2026-12-23', windowFrom: '2025-12-23', inOfferCount: 2, dismissedCount: 0, truncatedTypes: [], maxPerType: 200,
  clients: [{ clientPublicId: 'c1', code: 'C1', name: 'Colmado Uno' }],
  categories: [{ id: 1, parentId: null, name: 'Carnicería', path: 'Carnicería' }, { id: 4, parentId: 1, name: 'Res', path: 'Carnicería › Res' }],
  notWorthRepeating: [{ offerPublicId: 'o9', name: 'Oferta floja', validFrom: '2026-10-01', validTo: '2026-10-10', units: 5, previousUnits: 8 }],
  items: [
    ROW(1, { departmentId: 1, department: 'Carnicería', categoryId: 4, categoryPath: 'Carnicería › Res', severity: 3, reasons: [
      { type: 'EXPIRING', severity: 3, quantity: 20, date: '2027-01-05', days: 13 }, { type: 'OVERSTOCK', severity: 1, quantity: 100, months: 10, units: 10 },
      { type: 'BOUGHT_TOGETHER', severity: 1, partnerProductPublicId: 'p2', partnerSku: 'SKU-2', partnerName: 'Producto 2', orders: 6, totalOrders: 8, percent: 75 }] }),
    ROW(2, { departmentId: 1, department: 'Carnicería', categoryId: 1, categoryPath: 'Carnicería' }),
    ROW(3, { targeted: true, clientPublicIds: ['c1'], reasons: [{ type: 'INACTIVE_CLIENTS', severity: 1, clientCount: 1, days: 80 }] }),
    ROW(4, { suggestedPrice: null, discountPercent: null, suggestedMarginPercent: null, blocker: 'NO_ROOM' }),
  ],
}
const KEYS = ['expiringDays', 'noMovementDays', 'overstockMonths', 'salesDropPercent', 'minVolumeUnits', 'highMarginPercent', 'slowMonthlyUnits', 'newProductDays', 'newProductMaxClients', 'lapsedPercent',
  'inactiveClientDays', 'pairMinOrders', 'pairConfidencePercent', 'penetrationPercent', 'seasonWeeks', 'seasonLiftPercent', 'repeatLiftPercent', 'discountLow', 'discountMedium', 'discountHigh',
  'minMarginPercent', 'dismissDays', 'offerDays']
const VALUES: Record<string, number> = { ...Object.fromEntries(KEYS.map((k) => [k, 10])), discountMedium: 15, discountHigh: 25, dismissDays: 30, offerDays: 14 }
const SETTINGS = { ...VALUES, updatedAtUtc: null, updatedByName: null, criteria: KEYS.map((key) => ({ key, min: 1, max: 90, default: VALUES[key] })) }
const OFFER = { publicId: 'of-1', name: 'Creada', validFrom: '2026-12-23', validTo: '2027-01-05', isPublished: false, state: 'DRAFT', inEffect: false, appliesToAll: true, audienceMode: 'ALL', isActive: true,
  items: [], clients: [], chains: [], warnings: [], hasEndDate: true, validityText: '', createdAtUtc: '2026-12-23T00:00:00' }

function wrap(at = '/money/offer-suggestions') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AccessProvider permissions={['sales.pricelist', 'sales.view']} modules={['SALES_ORDERS']}>
          <FormatProvider enabled={false}>
            <OfferSuggestionsScreen />
          </FormatProvider>
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}
const posted = (path: string) => mock.requests.filter((r) => r.method !== 'GET' && r.path.endsWith(path)).map((r) => r.body)
const names = () => screen.getAllByRole('checkbox').map((c) => c.getAttribute('aria-label')?.replace('Escoger ', ''))

beforeEach(() => {
  setLang('es')
  mock.requests = []
  mock.createError = null
  mock.dismissed = []
})

describe('Sugerencias de ofertas', () => {
  it('muestra motivos, departamento y por qué no se puede; los filtros incluyen las subcategorías', async () => {
    const user = userEvent.setup()
    wrap()
    expect(await screen.findByText('Producto 1')).toBeInTheDocument()
    expect(screen.getByText(/Vencen 20; la fecha más cercana es/)).toBeInTheDocument()
    expect(screen.queryByText(/Va con Producto 2/)).toBeNull()   // el tercer motivo se pliega
    await user.click(screen.getByRole('button', { name: 'Ver 1 más' }))
    expect(screen.getByText('Va con Producto 2 (SKU-2) en 6 de sus 8 pedidos (75 %).')).toBeInTheDocument()
    expect(screen.getByText('Carnicería › Res', { selector: '.osg-path' })).toBeInTheDocument()
    expect(screen.getByText('Sin espacio para descontar')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Escoger Producto 4' })).toBeDisabled()
    expect(screen.getByText('Productos que no salen porque ya están en una oferta vigente: 2.')).toBeInTheDocument()
    expect(screen.getByText('Oferta floja')).toBeInTheDocument()

    const category = screen.getByLabelText('Departamento o categoría')
    await user.selectOptions(category, 'Carnicería')
    expect(names()).toEqual(['Producto 1', 'Producto 2'])
    await user.selectOptions(category, 'Carnicería › Res')
    expect(names()).toEqual(['Producto 1'])
    await user.selectOptions(category, 'Sin categoría')
    expect(names()).toEqual(['Producto 3', 'Producto 4'])
    await user.selectOptions(category, '')
    await user.click(screen.getByRole('button', { name: /Clientes inactivos/ }))
    expect(names()).toEqual(['Producto 3'])
  })

  it('ordena por departamento', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('Producto 1')
    await user.click(screen.getByRole('button', { name: 'Departamento' }))
    expect(names()).toEqual(['Producto 1', 'Producto 2', 'Producto 3', 'Producto 4'])
    await user.click(screen.getByRole('button', { name: /^Departamento/ }))
    expect(names().slice(2)).toEqual(['Producto 1', 'Producto 2'])
  })

  it('crea la oferta en borrador con el nombre del departamento, la pareja y el precio editado, y abre su ficha', async () => {
    const user = userEvent.setup()
    wrap()
    await user.click(await screen.findByRole('checkbox', { name: 'Escoger Producto 1' }))
    await user.click(screen.getByRole('button', { name: 'Crear oferta en borrador' }))
    const dialog = await screen.findByRole('dialog', { name: 'Crear oferta en borrador' })
    expect((within(dialog).getByLabelText(/^Nombre/) as HTMLInputElement).value).toMatch(/^Ofertas de Carnicería — semana del /)
    expect(within(dialog).getByText('Producto 1 se compra junto con Producto 2.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Agregarlo también' }))
    const price = within(dialog).getByLabelText('Precio de oferta de Producto 1')
    await user.clear(price)
    await user.type(price, '5')
    expect(within(dialog).getByText(/No puede ser menor que \$5\.25/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Crear borrador' }))
    expect(posted('create-offer')).toHaveLength(0)
    await user.clear(price)
    await user.type(price, '8.5')
    await user.click(within(dialog).getByRole('button', { name: 'Crear borrador' }))
    await waitFor(() => expect(posted('create-offer')).toHaveLength(1))
    expect(posted('create-offer')[0]).toMatchObject({
      validFrom: '2026-12-23', validTo: '2027-01-05', audienceMode: 'ALL', clientPublicIds: null,
      items: [{ productPublicId: 'p1', price: 8.5 }, { productPublicId: 'p2', price: 9 }],
    })
    expect(await screen.findByRole('dialog', { name: 'Creada' })).toBeInTheDocument()
  })

  it('una sugerencia dirigida propone solo a sus clientes y el error del servidor se ve en la ventana', async () => {
    const user = userEvent.setup()
    mock.createError = { status: 422, body: { title: 'El producto SKU-3 ya está en la oferta vigente «Otra».', status: 422, code: 'status_rule' } }
    wrap()
    await user.click(await screen.findByRole('checkbox', { name: 'Escoger Producto 3' }))
    await user.click(screen.getByRole('button', { name: 'Crear oferta en borrador' }))
    const dialog = await screen.findByRole('dialog', { name: 'Crear oferta en borrador' })
    expect(within(dialog).getByRole('radio', { name: 'Solo los clientes de las sugerencias (1)' })).toBeChecked()
    expect(within(dialog).getByText('Colmado Uno')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Crear borrador' }))
    expect(await within(dialog).findByText('El producto SKU-3 ya está en la oferta vigente «Otra».')).toBeInTheDocument()
    expect(posted('create-offer')[0]).toMatchObject({ audienceMode: 'INCLUDE', clientPublicIds: ['c1'] })
  })

  it('descartar manda los motivos que se ven, con los días del criterio', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('Producto 1')
    await user.click(screen.getAllByRole('button', { name: 'Descartar' }).find((b) => b.className.includes('rowbtn'))!)
    const dialog = await screen.findByRole('dialog', { name: 'Descartar: Producto 1' })
    expect(within(dialog).getByLabelText(/Días sin mostrarla/)).toHaveValue(30)
    await user.type(within(dialog).getByLabelText(/Motivo/), 'Se acaba solo')
    await user.click(within(dialog).getByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(posted('dismiss')).toEqual([{ items: [{ productPublicId: 'p1', types: ['EXPIRING', 'OVERSTOCK', 'BOUGHT_TOGETHER'] }], days: 30, reason: 'Se acaba solo' }]))
  })

  it('la pestaña de descartadas restaura', async () => {
    const user = userEvent.setup()
    mock.dismissed = [{ ids: [7, 8], productPublicId: 'p1', sku: 'SKU-1', name: 'Producto 1', types: ['EXPIRING'], reason: 'Porque sí', dismissedUntil: '2027-01-22', dismissedAtUtc: '2026-12-23T12:00:00', dismissedByName: 'Ana' }]
    wrap('/money/offer-suggestions?tab=dismissed')
    expect(await screen.findByText('Porque sí')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Restaurar' }))
    await waitFor(() => expect(posted('restore')).toEqual([{ ids: [7, 8] }]))
  })

  it('los criterios se revisan antes de mandarlos y se mandan todos', async () => {
    const user = userEvent.setup()
    wrap('/money/offer-suggestions?tab=criteria')
    const days = await screen.findByLabelText('Por vencer: días')
    await user.clear(days)
    await user.type(days, '99')
    await user.click(screen.getByRole('button', { name: 'Guardar criterios' }))
    expect(await screen.findByText('Este criterio debe ser un número entero entre 1 y 90.')).toBeInTheDocument()
    await user.clear(days)
    await user.type(days, '45')
    const low = screen.getByLabelText('Descuento bajo (%)')
    await user.clear(low)
    await user.type(low, '20')
    await user.click(screen.getByRole('button', { name: 'Guardar criterios' }))
    expect(await screen.findByText(/Los descuentos van de menor a mayor/)).toBeInTheDocument()
    expect(posted('settings')).toHaveLength(0)
    await user.clear(low)
    await user.type(low, '5')
    await user.click(screen.getByRole('button', { name: 'Guardar criterios' }))
    await waitFor(() => expect(posted('settings')).toEqual([{ ...VALUES, expiringDays: 45, discountLow: 5 }]))
  })
})
