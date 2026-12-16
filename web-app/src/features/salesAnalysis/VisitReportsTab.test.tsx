// 2026-12-15 (requerimiento 1) — «Análisis de ventas › Informes de visitas» sobre un API simulado: la pestaña solo sale con sales.visitreport.review; la lista
// con su estado, pendientes y el buscador; los filtros van al servidor; el detalle con las tres secciones de la plantilla (resumen, órdenes, visitas con la
// frecuencia de compra y la duración) y el texto; la ventana de 3/6/12 meses va al servidor; reabrir pide el motivo y lo manda.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../app/session'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import SalesAnalysisScreen from './SalesAnalysisScreen'

const ROW = (over: Record<string, unknown>) => ({
  reportPublicId: 'r1', date: '2026-12-14', userId: 7, userName: 'Ana Pérez', routeName: 'Norte', status: 'SUBMITTED', statusLabel: 'Sometido', submittedAtUtc: '2026-12-14T22:00:00Z',
  visitCount: 3, completedCount: 3, pendingCount: 0, orderCount: 2, orderTotal: 365, followUps: 1, reopened: false, ...over,
})

const DAY = {
  reportPublicId: 'r1', date: '2026-12-14', userId: 7, userName: 'Ana Pérez', routeName: 'Norte', status: 'SUBMITTED', statusLabel: 'Sometido', canEdit: false,
  submittedAtUtc: '2026-12-14T22:00:00Z', submittedByName: 'Ana Pérez', reopenedAtUtc: null, reopenedByName: null, reopenReason: null, routeNote: null, conclusion: null, months: 6,
  summary: { visitCount: 2, visitsWithOrder: 1, visitsWithoutOrder: 1, orderCount: 2, orderTotal: 311.38, ordersWithoutVisit: 1, ordersWithoutVisitTotal: 83.88,
    salesByPayment: [{ key: '1|', label: 'COD cheque', orderCount: 2, total: 311.38 }], collections: 1, collectionAmount: 150, phoneCloses: 1, proposalsSent: 0, offersPresented: 1,
    infoSent: 0, followUps: 1, towns: ['Carolina'], visitMinutes: 50, avgVisitMinutes: 25, barriers: [{ code: 'HAS_STOCK', label: 'Tiene inventario', count: 1 }], pendingVisits: 0 },
  visits: [
    {
      day: { sessionPublicId: 's1', sessionMode: 'CHECKIN', visit: { seq: 1, visitPublicId: 'v1', clientPublicId: 'c1', clientCode: 'CL-1', clientName: 'Farmacia Metrópolis', arrivedAtUtc: '2026-12-14T13:05:00Z',
        leftAtUtc: '2026-12-14T13:40:00Z', leftEstimated: false, durationMinutes: 35, durationSource: 'MEASURED', orderCount: 1, orderTotal: 227.5, orderNumbers: ['OV-00012'], untracked: false,
        source: 'MANUAL', clientLocationUpdated: false },
        frequency: { clientPublicId: 'c1', clientId: 1, clientCode: 'CL-1', clientName: 'Farmacia Metrópolis', months: 6, from: '2026-06-15', to: '2026-12-14', orderCount: 5, purchaseDays: 5,
          avgDaysBetween: 12.5, enoughData: true, firstPurchaseDate: '2026-07-01', lastPurchaseDate: '2026-11-20', daysSinceLast: 24, totalAmount: 900, teikemOrders: 5, historyOrders: 0, historyUntil: null } },
      town: 'Carolina',
      form: { visitPublicId: 'v1', saved: true, actions: ['ORDER', 'COLLECTION'], contactRole: 'PHARMACY_COUNTER', contactName: 'Edamirie', noOrderReason: null, followUpDate: null,
        collectionAmount: 150, note: 'Hablé con la licenciada', inventory: [], competitors: [], missing: [], pending: false, updatedAtUtc: null },
      actionLabels: ['Tomé orden', 'Recogí cheque/cobro'], contactRoleLabel: 'Recetario', noOrderReasonLabel: null, inventoryText: 'M4, T25', competitorsCounter: [], competitorsFloor: ['QC'], hasLinkedOrder: true,
    },
    {
      day: { sessionPublicId: 's2', sessionMode: 'NOTRACK', visit: { seq: 2, visitPublicId: 'v2', clientPublicId: 'c2', clientCode: 'CL-2', clientName: 'Farmacia Kirie', arrivedAtUtc: '2026-12-14T15:00:00Z',
        leftAtUtc: null, leftEstimated: false, durationMinutes: null, durationSource: null, orderCount: 0, orderTotal: 0, orderNumbers: [], untracked: true, source: 'MANUAL', clientLocationUpdated: false },
        frequency: null },
      town: null,
      form: { visitPublicId: 'v2', saved: true, actions: ['FOLLOWUP'], contactRole: 'NOBODY', contactName: null, noOrderReason: 'HAS_STOCK', followUpDate: '2027-01-05', collectionAmount: null,
        note: null, inventory: [], competitors: [], missing: [], pending: false, updatedAtUtc: null },
      actionLabels: ['Seguimiento'], contactRoleLabel: 'Nadie disponible', noOrderReasonLabel: 'Tiene inventario', inventoryText: '', competitorsCounter: [], competitorsFloor: [], hasLinkedOrder: false,
    },
  ],
  orders: [
    { orderPublicId: 'o1', number: 'OV-00012', clientPublicId: 'c1', clientName: 'Farmacia Metrópolis', town: 'Carolina', lines: [{ sku: 'T1', name: 'Tirillas Prodigy', quantity: 40 }],
      productsText: 'Tirillas Prodigy', quantityText: '40', paymentLabel: 'COD cheque', mediumCode: 'IN_PERSON', mediumLabel: 'Visita presencial', total: 227.5, visitPublicId: 'v1' },
    { orderPublicId: 'o2', number: 'OV-00013', clientPublicId: 'c3', clientName: 'Farma Expresso', town: 'Cidra', lines: [{ sku: 'K1', name: 'Oferta 6 en 1', quantity: 1 }],
      productsText: 'Oferta 6 en 1', quantityText: '1', paymentLabel: 'COD cheque', mediumCode: 'PHONE', mediumLabel: 'Llamada telefónica', total: 83.88, visitPublicId: null },
  ],
  pendingVisitIds: [],
  narrative: ['El lunes, 14 de diciembre de 2026 visité 2 clientes en Carolina.', 'Farmacia Metrópolis (Carolina): Hablé con Edamirie (Recetario).'],
}

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; query: URLSearchParams; body: unknown }[] }))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const body = req.method === 'POST' ? await req.clone().json().catch(() => null) : null
    mock.requests.push({ method: req.method, path: url.pathname, query: url.searchParams, body })
    const p = url.pathname
    if (p === '/api/v1/sales-analysis/status') return json({ batches: [{ kind: 'SALES' }], activeClients: 1, clientsWithoutRep: 0, clientsWithoutRoute: 0, brandsWithoutLine: [], unmatchedClients: [], unmatchedItems: [], cutoffDate: '2026-11-01', overlap: false })
    if (p === '/api/v1/sales-analysis/visit-reports')
      return json({ from: '2026-12-09', to: '2026-12-15', rows: [ROW({}), ROW({ reportPublicId: null, date: '2026-12-15', userId: 8, userName: 'Beto Ruiz', status: 'DRAFT', statusLabel: 'Borrador', submittedAtUtc: null, pendingCount: 2, completedCount: 1 })],
        totals: { reports: 2, submitted: 1, drafts: 1, visits: 6, pendingVisits: 2 }, sellers: [{ userId: 7, name: 'Ana Pérez' }, { userId: 8, name: 'Beto Ruiz' }] })
    if (p === '/api/v1/sales-analysis/visit-reports/day') return json({ ...DAY, months: Number(url.searchParams.get('months') ?? 6) })
    if (p === '/api/v1/sales-analysis/visit-reports/reopen') return json({ ...DAY, status: 'DRAFT', statusLabel: 'Borrador' })
    if (p === '/api/v1/tenant/settings') return json({ name: 'Advance Solutions' })
    return new Response(JSON.stringify({ title: 'no encontrado', status: 404 }), { status: 404, headers: { 'Content-Type': 'application/problem+json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

function wrap(perms: string[], url = '/analytics/sales?tab=visits') {
  const session = { me: { userId: 9, tenantName: 'Advance Solutions' }, isAuthenticated: true, isLoading: false, error: null, tenantId: 7, lang: 'es', permissions: new Set(perms), modules: new Set(['SALES_ORDERS']) } as unknown as Session
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={session}>
        <AccessProvider permissions={perms} modules={['SALES_ORDERS']}>
          <MemoryRouter initialEntries={[url]}>
            <SalesAnalysisScreen />
          </MemoryRouter>
        </AccessProvider>
      </SessionContext.Provider>
    </QueryClientProvider>,
  )
}

const listRequests = () => mock.requests.filter((r) => r.path === '/api/v1/sales-analysis/visit-reports')
const dayRequests = () => mock.requests.filter((r) => r.path === '/api/v1/sales-analysis/visit-reports/day')

describe('Informes de visitas', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
  })

  it('sin «Revisar informes de visitas» la pestaña no sale', async () => {
    wrap(['sales.analysis.view'])
    expect(await screen.findByRole('tab', { name: 'Por ruta' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Informes de visitas' })).toBeNull()
    expect(listRequests()).toHaveLength(0)
  })

  it('la lista trae estado, pendientes y totales; los filtros van al servidor y el buscador filtra lo cargado', async () => {
    const user = userEvent.setup()
    wrap(['sales.analysis.view', 'sales.visitreport.review'])
    expect(await screen.findByRole('tab', { name: 'Informes de visitas' })).toHaveAttribute('aria-selected', 'true')
    const table = await screen.findByRole('table', { name: 'Informes de visitas' })
    const ana = within(table).getByText('Ana Pérez').closest('tr')!
    expect(within(ana).getByText('Sometido')).toBeInTheDocument()
    const beto = within(table).getByText('Beto Ruiz').closest('tr')!
    expect(within(beto).getByText('Borrador')).toBeInTheDocument()
    expect(within(beto).getByTitle('Visitas a las que les falta contestar algo: el vendedor no puede someter el día hasta completarlas.')).toHaveTextContent('2')
    const kpis = screen.getByRole('group', { name: 'Totales de los informes de visitas' })
    expect(within(kpis).getByRole('group', { name: 'Visitas pendientes' })).toHaveTextContent('2')
    await waitFor(() => expect(screen.getByRole('option', { name: 'Beto Ruiz' })).toBeInTheDocument())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Estado' }), 'SUBMITTED')
    await waitFor(() => expect(listRequests().at(-1)!.query.get('status')).toBe('SUBMITTED'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Vendedor' }), '8')
    await waitFor(() => expect(listRequests().at(-1)!.query.get('userId')).toBe('8'))
    await user.type(screen.getByPlaceholderText('Buscar por vendedor, ruta o fecha'), 'beto')
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Informes de visitas' })).queryByText('Ana Pérez')).toBeNull())
  })

  it('el detalle trae las tres secciones de la plantilla, la frecuencia y la duración; la ventana va al servidor', async () => {
    const user = userEvent.setup()
    wrap(['sales.analysis.view', 'sales.visitreport.review'], '/analytics/sales?tab=visits&seller=7&day=2026-12-14')
    expect(await screen.findByRole('heading', { name: '1. Resumen del día' })).toBeInTheDocument()
    expect(dayRequests().at(-1)!.query.get('userId')).toBe('7')
    expect(dayRequests().at(-1)!.query.get('date')).toBe('2026-12-14')
    const summary = screen.getByRole('group', { name: '1. Resumen del día' })
    expect(within(summary).getByRole('group', { name: 'Cobros' })).toHaveTextContent('$150.00')
    expect(screen.getByText('Tiene inventario', { selector: '.vrp-lists span' })).toBeInTheDocument()
    const orders = screen.getByRole('table', { name: '2. Órdenes del día' })
    expect(within(orders).getByText('Farma Expresso').closest('tr')).toHaveTextContent('Llamada telefónica')
    const visits = screen.getByRole('table', { name: '3. Visitas y seguimiento' })
    const first = within(visits).getByText('Farmacia Metrópolis').closest('tr')!
    expect(first).toHaveTextContent('Cada 12.5 días')
    expect(first).toHaveTextContent('Medida')
    expect(first).toHaveTextContent('M4, T25')
    expect(first).toHaveTextContent('Edamirie · Recetario')
    expect(within(visits).getByText('Farmacia Kirie').closest('tr')).toHaveTextContent('Tiene inventario')
    expect(screen.getByText('El lunes, 14 de diciembre de 2026 visité 2 clientes en Carolina.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '12 meses' }))
    await waitFor(() => expect(dayRequests().at(-1)!.query.get('months')).toBe('12'))
  })

  it('reabrir pide el motivo y lo manda al servidor', async () => {
    const user = userEvent.setup()
    wrap(['sales.analysis.view', 'sales.visitreport.review'], '/analytics/sales?tab=visits&seller=7&day=2026-12-14')
    await user.click(await screen.findByRole('button', { name: 'Reabrir' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir el informe' }))
    expect(await within(dialog).findByText('Escribe el motivo para reabrir el informe.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Motivo'), 'Falta la nota de Kirie')
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir el informe' }))
    await waitFor(() => expect(mock.requests.find((r) => r.path === '/api/v1/sales-analysis/visit-reports/reopen')?.body).toEqual({ userId: 7, date: '2026-12-14', reason: 'Falta la nota de Kirie' }))
  })
})
