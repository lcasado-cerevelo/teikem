// Lote 263 — Órdenes de venta sobre un fetch simulado: la columna «Zona y día» (zona, nivel, «Sale hoy» / «Sale {fecha}», «Entró después del corte»), los filtros
// «Nivel de zona» y «Zona de despacho» (con «Sin zona») que van al servidor (zoneGroupIds, zoneIds, noZone) y la ficha con la zona, el nivel con su corte, «Forzada
// por el cliente» y el día de despacho. Sin fleet.view los filtros no se pintan (la columna sí).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../app/session'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import SalesOrdersScreen from './SalesOrdersScreen'

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; search: string }[] }))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    mock.requests.push({ method: req.method, path: url.pathname, search: url.search })
    const p = url.pathname
    if (req.method === 'GET' && p === '/api/v1/sales-orders') return json({ items: [TODAY_ITEM, LATER_ITEM, DRAFT_ITEM], total: 3, skip: 0, take: 25 })
    if (req.method === 'GET' && p === `/api/v1/sales-orders/${LATER}`) return json(LATER_ORDER)
    if (req.method === 'GET' && p === '/api/v1/zone-groups') return json([{ id: 3, code: 'ISLA', name: 'Isla', cutoffTime: '11:00', isActive: true, zoneCount: 1 }, { id: 4, code: 'METRO', name: 'Metro', cutoffTime: null, isActive: true, zoneCount: 1 }])
    if (req.method === 'GET' && p === '/api/v1/dispatch-zones') return json([{ id: 7, code: 'Z-SUR', name: 'Sur', isActive: true, driverCount: 0 }])
    if (p.startsWith('/api/v1/catalogs/') || p.startsWith('/api/v1/status/')) return json([])
    return new Response(JSON.stringify({ title: 'no encontrado' }), { status: 404 })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const TODAY = '11111111-0000-0000-0000-000000000001'
const LATER = '22222222-0000-0000-0000-000000000002'
const BASE = { clientName: 'Farmacia Central', warehouseName: 'Principal', requestedDate: '2026-12-09', requiredDate: null, subtotal: 10, taxAmount: 0, total: 10, lineCount: 1, hasBackorder: false, requestedByName: 'Ana' }
const TODAY_ITEM = { ...BASE, publicId: TODAY, number: 'OV-00010', status: 'REQUESTED', statusLabel: 'Solicitada', dispatchZoneCode: 'Z-SJ', zoneGroupCode: 'METRO', dispatchDate: '2026-12-09', dispatchDay: 'TODAY', afterCutoff: false }
const LATER_ITEM = { ...BASE, publicId: LATER, number: 'OV-00011', status: 'REQUESTED', statusLabel: 'Solicitada', dispatchZoneCode: 'Z-SUR', zoneGroupCode: 'ISLA', dispatchDate: '2026-12-10', dispatchDay: 'LATER', afterCutoff: true }
const DRAFT_ITEM = { ...BASE, publicId: '33333333-0000-0000-0000-000000000003', number: 'OV-00012', status: 'DRAFT', statusLabel: 'Borrador', dispatchZoneCode: null, zoneGroupCode: null, dispatchDate: null, dispatchDay: null, afterCutoff: false }
const LATER_ORDER = {
  ...LATER_ITEM,
  clientPublicId: '44444444-0000-0000-0000-000000000004',
  warehousePublicId: '55555555-0000-0000-0000-000000000005',
  dispatchZoneName: 'Sur',
  zoneGroupCutoffTime: '11:00',
  dispatchZoneForced: true,
  requestedAtUtc: '2026-12-09T16:30:00',
  lines: [],
  dispatches: [],
}

function session(perms: string[]): Session {
  return {
    me: { userId: 99, tenantName: 'Advance Logistics' },
    isAuthenticated: true,
    isLoading: false,
    error: null,
    tenantId: 7,
    lang: 'es',
    setLang: () => {},
    logout: async () => {},
    switchTenant: async () => {},
    permissions: new Set(perms),
    modules: new Set(['SALES_ORDERS', 'CATALOG', 'LTL_GROUND']),
    reloadMe: async () => {},
  } as unknown as Session
}

function wrap(perms: string[], initial = '/') {
  const s = session(perms)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={s}>
        <AccessProvider permissions={s.permissions} modules={s.modules}>
          <MemoryRouter initialEntries={[initial]}>
            <SalesOrdersScreen />
          </MemoryRouter>
        </AccessProvider>
      </SessionContext.Provider>
    </QueryClientProvider>,
  )
}

const listGets = () => mock.requests.filter((r) => r.method === 'GET' && r.path === '/api/v1/sales-orders').map((r) => new URLSearchParams(r.search))
const msearch = () => screen.getByRole('searchbox', { name: 'Buscar…' })

describe('Órdenes de venta — zona y día de despacho (Lote 263)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-09T15:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  it('la columna «Zona y día» pinta zona, nivel, «Sale hoy» / «Sale {fecha}» y «Entró después del corte»; el borrador sin zona solo la raya', async () => {
    wrap(['sales.view', 'fleet.view'])
    const today = (await screen.findByText('OV-00010')).closest('tr') as HTMLElement
    expect(within(today).getByText('Z-SJ · METRO')).toBeInTheDocument()
    expect(within(today).getByText('Sale hoy')).toBeInTheDocument()
    expect(within(today).queryByText('Entró después del corte')).toBeNull()
    const later = screen.getByText('OV-00011').closest('tr') as HTMLElement
    expect(within(later).getByText('Z-SUR · ISLA')).toBeInTheDocument()
    expect(within(later).getByText(/^Sale jue/)).toBeInTheDocument()
    expect(within(later).getByText('Entró después del corte')).toHaveAttribute('title', expect.stringContaining('pasó la hora de corte'))
    const draft = screen.getByText('OV-00012').closest('tr') as HTMLElement
    expect(within(draft).queryByText('Sin zona')).toBeNull()
    expect(screen.getByRole('columnheader', { name: /Zona y día/ })).toBeInTheDocument()
  })

  it('«Nivel de zona» y «Zona de despacho» (con «Sin zona») van al servidor como zoneGroupIds, zoneIds y noZone', async () => {
    const user = userEvent.setup({ advanceTimers: () => {} })
    wrap(['sales.view', 'fleet.view'])
    await screen.findByText('OV-00010')
    await user.click(await screen.findByLabelText('Nivel de zona'))
    await user.click(within(screen.getByRole('listbox')).getByLabelText('ISLA · Isla'))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(listGets().at(-1)!.getAll('zoneGroupIds')).toEqual(['3']))
    await user.click(screen.getByLabelText('Zona de despacho'))
    await user.type(msearch(), 'sin')
    await user.click(within(screen.getByRole('listbox')).getByLabelText('Sin zona'))
    await user.keyboard('{Escape}')
    await waitFor(() => {
      const q = listGets().at(-1)!
      expect(q.getAll('zoneGroupIds')).toEqual(['3'])
      expect(q.get('noZone')).toBe('true')
      expect(q.getAll('zoneIds')).toEqual([])
    })
  })

  it('sin fleet.view no se piden las listas de Flota y los filtros de zona no se pintan; la columna sí', async () => {
    wrap(['sales.view'])
    expect(await screen.findByText('OV-00010')).toBeInTheDocument()
    expect(screen.getByText('Sale hoy')).toBeInTheDocument()
    expect(screen.queryByLabelText('Nivel de zona')).toBeNull()
    expect(screen.queryByLabelText('Zona de despacho')).toBeNull()
    expect(mock.requests.some((r) => r.path === '/api/v1/zone-groups' || r.path === '/api/v1/dispatch-zones')).toBe(false)
  })

  it('la ficha muestra la zona con su nombre, el nivel con su corte, «Forzada por el cliente» y el día de despacho', async () => {
    wrap(['sales.view'], `/?order=${LATER}`)
    const dialog = await screen.findByRole('dialog', { name: 'Orden OV-00011' })
    const fact = (await within(dialog).findByText('Despacho')).closest('div') as HTMLElement
    expect(within(fact).getByText('Z-SUR · Sur')).toBeInTheDocument()
    expect(within(fact).getByText(/^ISLA · corte 11:00/)).toBeInTheDocument()
    expect(within(fact).getByText('Forzada por el cliente')).toBeInTheDocument()
    expect(within(fact).getByText(/^Sale jue/)).toBeInTheDocument()
    expect(within(fact).getByText('Entró después del corte')).toBeInTheDocument()
    const day = within(dialog).getByText('Día de despacho').closest('div') as HTMLElement
    expect(day).toHaveTextContent(/jueves, 10 de diciembre/)
  })
})
