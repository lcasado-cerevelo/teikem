// 2026-12-15 (el vendedor solo ve SUS ventas): el filtro «Vendedor» de Órdenes de venta. Sin sales.viewall sale FIJO en el nombre de la persona y la pantalla no
// manda sellerUserId (el servidor ya acota); con el permiso se escoge cualquier vendedor y viaja sellerUserId. Sobre un fetch simulado.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../app/session'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { lockedSellerOption, sellerFilterMode } from './ordersFilters'
import SalesOrdersScreen from './SalesOrdersScreen'

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; search: string }[] }))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    mock.requests.push({ method: req.method, path: url.pathname, search: url.search })
    const p = url.pathname
    if (p === '/api/v1/sales-orders') return json({ items: [ITEM], total: 1, skip: 0, take: 25 })
    if (p === '/api/v1/sales-analysis/sellers/candidates') return json([{ userId: 41, name: 'Ana Vendedora' }, { userId: 42, name: 'Beto Vendedor' }])
    if (p === '/api/v1/sales-analysis/routes') return json([])
    if (p.startsWith('/api/v1/catalogs/') || p.startsWith('/api/v1/status/')) return json([])
    return new Response(JSON.stringify({ title: 'no encontrado' }), { status: 404 })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const ITEM = { publicId: '11111111-0000-0000-0000-000000000001', number: 'OV-00001', status: 'REQUESTED', statusLabel: 'Solicitada', statusColor: '#3B82F6', clientName: 'Farmacia Central', requestedDate: '2026-12-15', total: 10, lineCount: 1, hasBackorder: false, sellerName: 'Ana Vendedora' }

function session(perms: string[]): Session {
  return {
    me: { userId: 41, fullName: 'Ana Vendedora', email: 'ana@pruebas.invalid', tenantName: 'Advance' },
    isAuthenticated: true, isLoading: false, error: null, tenantId: 7, lang: 'es',
    setLang: () => {}, logout: async () => {}, switchTenant: async () => {}, reloadMe: async () => {},
    permissions: new Set(perms), modules: new Set(['SALES_ORDERS']),
  } as unknown as Session
}

function wrap(perms: string[]) {
  const s = session(perms)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={s}>
        <AccessProvider permissions={s.permissions} modules={s.modules}>
          <MemoryRouter>
            <SalesOrdersScreen />
          </MemoryRouter>
        </AccessProvider>
      </SessionContext.Provider>
    </QueryClientProvider>,
  )
}

const lastList = () => new URLSearchParams(mock.requests.filter((r) => r.path === '/api/v1/sales-orders').at(-1)!.search)

describe('filtro «Vendedor» según sales.viewall', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => { mock.requests.length = 0 })

  it('reglas: sin el permiso, fijo; con él, libre si hay lista de vendedores; la opción fija es la persona', () => {
    expect(sellerFilterMode(false, false)).toBe('locked')
    expect(sellerFilterMode(false, true)).toBe('locked')
    expect(sellerFilterMode(true, true)).toBe('free')
    expect(sellerFilterMode(true, false)).toBe('hidden')
    expect(lockedSellerOption({ userId: 41, fullName: ' Ana ' }, 'Yo')).toEqual({ value: '41', label: 'Ana' })
    expect(lockedSellerOption({ userId: 41, fullName: null, email: 'ana@x.com' }, 'Yo').label).toBe('ana@x.com')
    expect(lockedSellerOption(undefined, 'Yo')).toEqual({ value: '', label: 'Yo' })
  })

  it('el vendedor sin sales.viewall ve el filtro fijo en su nombre y la lista no manda sellerUserId', async () => {
    wrap(['sales.view', 'sales.create'])
    await screen.findByText('OV-00001')
    const bar = screen.getByRole('group', { name: 'Filtros de las órdenes de venta' })
    const seller = within(bar).getByRole('combobox', { name: 'Vendedor' })
    expect(seller).toBeDisabled()
    expect(seller).toHaveAttribute('title', 'Solo ves tus ventas: las que tú capturaste o de las que eres el vendedor.')
    expect(within(seller).getAllByRole('option').map((o) => o.textContent)).toEqual(['Ana Vendedora'])
    expect(lastList().get('sellerUserId')).toBeNull()
    expect(mock.requests.some((r) => r.path === '/api/v1/sales-analysis/sellers/candidates')).toBe(false)
  })

  it('la oficina con sales.viewall (y el análisis) escoge cualquier vendedor y viaja sellerUserId', async () => {
    const user = userEvent.setup()
    wrap(['sales.view', 'sales.viewall', 'sales.analysis.view'])
    await screen.findByText('OV-00001')
    const bar = screen.getByRole('group', { name: 'Filtros de las órdenes de venta' })
    const seller = within(bar).getByRole('combobox', { name: 'Vendedor' })
    expect(seller).toBeEnabled()
    await waitFor(() => expect(within(seller).getAllByRole('option').map((o) => o.textContent)).toEqual(['Todos los vendedores', 'Ana Vendedora', 'Beto Vendedor']))
    await user.selectOptions(seller, '42')
    await waitFor(() => expect(lastList().get('sellerUserId')).toBe('42'))
  })

  it('con sales.viewall (sin el análisis de ventas) también escoge el vendedor: la lista de vendedores se lee con sales.viewall', async () => {
    wrap(['sales.view', 'sales.viewall'])
    await screen.findByText('OV-00001')
    const bar = screen.getByRole('group', { name: 'Filtros de las órdenes de venta' })
    const seller = within(bar).getByRole('combobox', { name: 'Vendedor' })
    expect(seller).toBeEnabled()
    await waitFor(() => expect(within(seller).getAllByRole('option')).toHaveLength(3))
  })
})
