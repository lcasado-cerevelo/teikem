// 2026-12-15 (requerimiento 14) — «Análisis de ventas › Frecuencia de compra» y el panel de la ficha del cliente sobre un API simulado: la ventana de 3, 6 o
// 12 meses va al servidor, la tabla con el promedio («Sin datos suficientes»), los días desde la última compra y «Ya le toca», la ruta, el buscador, el aviso
// sin sales.viewall; y el panel informativo de la ficha (con sales.view basta; sin permiso no pinta nada).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../app/session'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import type { ClientDetail } from '../clients/clientRules'
import { ClientPurchaseFrequencyPanel } from './ClientPurchaseFrequencyPanel'
import SalesAnalysisScreen from './SalesAnalysisScreen'

const ITEM = (over: Record<string, unknown>) => ({
  clientPublicId: 'c1', clientId: 1, clientCode: 'CL-0001', clientName: 'Farmacia Alfa', months: 6, from: '2026-06-16', to: '2026-12-15', orderCount: 5, purchaseDays: 5,
  avgDaysBetween: 12.5, enoughData: true, firstPurchaseDate: '2026-10-01', lastPurchaseDate: '2026-11-20', daysSinceLast: 25, totalAmount: 1250.5, teikemOrders: 4,
  historyOrders: 1, historyUntil: '2026-10-05', ...over,
})

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; query: URLSearchParams }[], restricted: false }))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    mock.requests.push({ method: req.method, path: url.pathname, query: url.searchParams })
    const p = url.pathname
    if (p === '/api/v1/sales-analysis/status') return json({ batches: [{ kind: 'SALES' }], activeClients: 1, clientsWithoutRep: 0, clientsWithoutRoute: 0, brandsWithoutLine: [], unmatchedClients: [], unmatchedItems: [], cutoffDate: '2026-11-01', overlap: false })
    if (p === '/api/v1/sales-analysis/routes') return json([{ id: 3, name: 'Norte', isActive: true }])
    if (p === '/api/v1/sales-analysis/purchase-frequency') {
      const months = Number(url.searchParams.get('months') ?? 6)
      return json({
        months, from: '2026-06-16', to: '2026-12-15', restricted: mock.restricted,
        items: [ITEM({ months }), ITEM({ clientPublicId: 'c2', clientId: 2, clientCode: 'CL-0002', clientName: 'Colmado Beta', orderCount: 1, purchaseDays: 1, avgDaysBetween: null, enoughData: false, daysSinceLast: 3, totalAmount: 80, historyOrders: 0, teikemOrders: 1 })],
      })
    }
    if (p === '/api/v1/clients/c1/purchase-frequency') return json(ITEM({ months: Number(url.searchParams.get('months') ?? 6) }))
    if (p === '/api/v1/tenant/settings') return json({ name: 'Advance Solutions' })
    return new Response(JSON.stringify({ title: 'no encontrado', status: 404 }), { status: 404, headers: { 'Content-Type': 'application/problem+json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

function wrap(perms: string[], ui: React.ReactNode) {
  const session = { me: { userId: 9, tenantName: 'Advance Solutions' }, isAuthenticated: true, isLoading: false, error: null, tenantId: 7, lang: 'es', permissions: new Set(perms), modules: new Set(['SALES_ORDERS']) } as unknown as Session
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={session}>
        <AccessProvider permissions={perms} modules={['SALES_ORDERS']}>
          <MemoryRouter initialEntries={['/analytics/sales?tab=frequency']}>{ui}</MemoryRouter>
        </AccessProvider>
      </SessionContext.Provider>
    </QueryClientProvider>,
  )
}

const listRequests = () => mock.requests.filter((r) => r.path === '/api/v1/sales-analysis/purchase-frequency')

describe('Frecuencia de compra', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.restricted = false
  })

  it('la pestaña pide 6 meses por omisión y pinta promedio, «Sin datos suficientes», días desde la última compra y «Ya le toca»', async () => {
    wrap(['sales.analysis.view'], <SalesAnalysisScreen />)
    expect(await screen.findByRole('tab', { name: 'Frecuencia de compra' })).toHaveAttribute('aria-selected', 'true')
    const table = await screen.findByRole('table', { name: 'Frecuencia de compra' })
    expect(listRequests().at(-1)!.query.get('months')).toBe('6')
    const alfa = within(table).getByText('Farmacia Alfa').closest('tr')!
    expect(alfa).toHaveTextContent('Cada 12.5 días')
    expect(alfa).toHaveTextContent('Hace 25 días')
    expect(within(alfa).getByText('Ya le toca')).toBeInTheDocument()
    expect(alfa).toHaveTextContent('4 en Teikem · 1 del historial')
    const beta = within(table).getByText('Colmado Beta').closest('tr')!
    expect(beta).toHaveTextContent('Sin datos suficientes')
    expect(within(beta).queryByText('Ya le toca')).toBeNull()
    const kpis = screen.getByRole('group', { name: 'Totales de la frecuencia de compra' })
    expect(within(kpis).getByRole('group', { name: 'Ya les toca comprar' })).toHaveTextContent('1')
  })

  it('la ventana de 3 o 12 meses y la ruta van al servidor; el buscador filtra lo cargado', async () => {
    const user = userEvent.setup()
    wrap(['sales.analysis.view'], <SalesAnalysisScreen />)
    await screen.findByRole('table', { name: 'Frecuencia de compra' })
    await user.click(screen.getByRole('button', { name: '12 meses' }))
    await waitFor(() => expect(listRequests().at(-1)!.query.get('months')).toBe('12'))
    expect(screen.getByRole('button', { name: '12 meses' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(screen.getByRole('option', { name: 'Norte' })).toBeInTheDocument())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ruta' }), '3')
    await waitFor(() => expect(listRequests().at(-1)!.query.get('salesRouteId')).toBe('3'))
    await user.type(screen.getByPlaceholderText('Buscar cliente por código o nombre'), 'beta')
    const table = screen.getByRole('table', { name: 'Frecuencia de compra' })
    await waitFor(() => expect(within(table).queryByText('Farmacia Alfa')).toBeNull())
    expect(within(table).getByText('Colmado Beta')).toBeInTheDocument()
  })

  it('sin sales.viewall avisa que solo ve sus clientes', async () => {
    mock.restricted = true
    wrap(['sales.analysis.view'], <SalesAnalysisScreen />)
    expect(await screen.findByText('Solo ves los clientes que tienes asignados o con pedidos tuyos.')).toBeInTheDocument()
  })

  it('la ficha del cliente lo muestra con sales.view (solo informativo) y cambia de ventana', async () => {
    const user = userEvent.setup()
    wrap(['sales.view'], <ClientPurchaseFrequencyPanel client={{ publicId: 'c1', id: 1 } as ClientDetail} />)
    expect(await screen.findByRole('heading', { name: 'Frecuencia de compra' })).toBeInTheDocument()
    const facts = await screen.findByTestId('pf-facts')
    expect(facts).toHaveTextContent('Cada 12.5 días')
    expect(facts).toHaveTextContent('Hace 25 días')
    expect(facts).toHaveTextContent('$1,250.50')
    await user.click(screen.getByRole('button', { name: '3 meses' }))
    await waitFor(() => expect(mock.requests.filter((r) => r.path === '/api/v1/clients/c1/purchase-frequency').at(-1)!.query.get('months')).toBe('3'))
  })

  it('sin permiso de ventas la ficha no lo pinta ni lo pide', async () => {
    wrap(['clients.read'], <ClientPurchaseFrequencyPanel client={{ publicId: 'c1', id: 1 } as ClientDetail} />)
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByText('Frecuencia de compra')).toBeNull()
    expect(mock.requests.filter((r) => r.path.includes('purchase-frequency'))).toHaveLength(0)
  })
})
