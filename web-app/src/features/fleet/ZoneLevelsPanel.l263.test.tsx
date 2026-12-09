// Lote 263 — Niveles de zona sobre un fetch simulado: la columna «Corte» (11:00 / «Sin corte»), la hora de corte al editar (PATCH con cutoffTime o clearCutoff, nada si
// no cambió), la validación con el mensaje del servidor, el 400 del servidor bajo el campo y «Recalcular zonas» (con «todas») con el resultado de envíos y órdenes de venta.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../app/session'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { ZoneLevelsPanel } from './DispatchZonesTab'

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; search: string; body: unknown }[], patchError: false }))

const CUTOFF_MSG = 'La hora de corte debe tener el formato HH:mm (de 00:00 a 23:59).'

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = await req.clone().text()
    const body = text ? JSON.parse(text) : undefined
    mock.requests.push({ method: req.method, path: url.pathname, search: url.search, body })
    const p = url.pathname
    if (req.method === 'GET' && p === '/api/v1/zone-groups') return json(LEVELS)
    if (req.method === 'GET' && p === '/api/v1/drivers') return json([])
    if (req.method === 'PATCH' && p.startsWith('/api/v1/zone-groups/')) {
      if (mock.patchError) return new Response(JSON.stringify({ title: 'Datos inválidos.', status: 400, code: 'validation', errors: { cutoffTime: [CUTOFF_MSG] } }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
      return json({ ...LEVELS[0], ...body })
    }
    if (req.method === 'POST' && p === '/api/v1/dispatch-zones/assign-orders') return json({ examined: 5, assigned: 3, unresolved: 2, salesOrdersExamined: 4, salesOrdersAssigned: 4, salesOrdersUnresolved: 0 })
    return new Response(JSON.stringify({ title: 'no encontrado' }), { status: 404 })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const LEVELS = [
  { id: 3, code: 'ISLA', name: 'Isla', sortOrder: 2, cutoffTime: '11:00', zoneCount: 1, isActive: true },
  { id: 4, code: 'METRO', name: 'Metro', sortOrder: 1, cutoffTime: null, zoneCount: 2, isActive: true },
]

const PERMS = ['fleet.view', 'fleet.manage']
const SESSION = {
  me: { tenantName: 'Advance Logistics' },
  isAuthenticated: true,
  isLoading: false,
  error: null,
  tenantId: 7,
  lang: 'es',
  setLang: () => {},
  logout: async () => {},
  switchTenant: async () => {},
  permissions: new Set(PERMS),
  modules: new Set(['LTL_GROUND', 'CATALOG']),
  reloadMe: async () => {},
} as unknown as Session

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={SESSION}>
        <AccessProvider permissions={PERMS} modules={['LTL_GROUND', 'CATALOG']}>
          <ZoneLevelsPanel />
        </AccessProvider>
      </SessionContext.Provider>
    </QueryClientProvider>,
  )
}

const patches = () => mock.requests.filter((r) => r.method === 'PATCH')

async function openEdit(user: ReturnType<typeof userEvent.setup>, code: string) {
  const row = (await screen.findByText(code)).closest('tr') as HTMLElement
  await user.click(within(row).getByRole('button', { name: 'Editar' }))
  return screen.findByRole('dialog', { name: 'Editar nivel' })
}

describe('Niveles de zona — hora de corte y «Recalcular zonas» (Lote 263)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.patchError = false
  })

  it('la columna «Corte» muestra la hora del nivel o «Sin corte»', async () => {
    wrap()
    const isla = (await screen.findByText('ISLA')).closest('tr') as HTMLElement
    expect(within(isla).getByText(/^11:00/)).toBeInTheDocument()
    const metro = screen.getByText('METRO').closest('tr') as HTMLElement
    expect(within(metro).getByText('Sin corte')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /Corte/ })).toBeInTheDocument()
  })

  it('cambiar la hora manda cutoffTime; marcar «Sin corte» manda clearCutoff; sin cambios no manda ninguno', async () => {
    const user = userEvent.setup()
    wrap()
    let dialog = await openEdit(user, 'ISLA')
    const time = within(dialog).getByLabelText(/Hora de corte \(HH:mm\)/)
    expect(time).toHaveValue('11:00')
    fireEvent.change(time, { target: { value: '11:30' } })
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].body).toMatchObject({ name: 'Isla', cutoffTime: '11:30' })
    expect(patches()[0].body).not.toHaveProperty('clearCutoff')

    dialog = await openEdit(user, 'ISLA')
    await user.click(within(dialog).getByLabelText('Sin corte'))
    expect(within(dialog).queryByLabelText(/Hora de corte \(HH:mm\)/)).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(patches()).toHaveLength(2))
    expect(patches()[1].body).toMatchObject({ clearCutoff: true })
    expect(patches()[1].body).not.toHaveProperty('cutoffTime')

    dialog = await openEdit(user, 'METRO')
    expect(within(dialog).getByLabelText('Sin corte')).toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(patches()).toHaveLength(3))
    expect(patches()[2].body).not.toHaveProperty('cutoffTime')
    expect(patches()[2].body).not.toHaveProperty('clearCutoff')
  })

  it('sin «Sin corte» la hora es obligatoria; el 400 del servidor sale bajo el campo, tal cual', async () => {
    const user = userEvent.setup()
    wrap()
    const dialog = await openEdit(user, 'METRO')
    await user.click(within(dialog).getByLabelText('Sin corte'))
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByText('Escriba la hora de corte (HH:mm) o marque «Sin corte».')).toBeInTheDocument()
    expect(patches()).toHaveLength(0)
    mock.patchError = true
    fireEvent.change(within(dialog).getByLabelText(/Hora de corte \(HH:mm\)/), { target: { value: '10:15' } })
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByText(CUTOFF_MSG)).toBeInTheDocument()
    expect(patches()[0].body).toMatchObject({ cutoffTime: '10:15' })
  })

  it('«Recalcular zonas» con «todas» manda all=true y muestra lo de los envíos y lo de las órdenes de venta', async () => {
    const user = userEvent.setup()
    wrap()
    await screen.findByText('ISLA')
    await user.click(screen.getByRole('button', { name: 'Recalcular zonas' }))
    const dialog = await screen.findByRole('dialog', { name: 'Recalcular zonas' })
    expect(within(dialog).getByText(/El día de despacho de las órdenes no cambia/)).toBeInTheDocument()
    await user.click(within(dialog).getByLabelText('Recalcular también las que ya tienen zona (todas)'))
    await user.click(within(dialog).getByRole('button', { name: 'Recalcular' }))
    await waitFor(() => expect(mock.requests.some((r) => r.path === '/api/v1/dispatch-zones/assign-orders')).toBe(true))
    expect(mock.requests.find((r) => r.path === '/api/v1/dispatch-zones/assign-orders')?.search).toBe('?all=true')
    expect(await screen.findByText('Envíos revisados: 5; con zona: 3; sin zona: 2. Órdenes de venta revisadas: 4; con zona: 4; sin zona: 0.')).toHaveAttribute('role', 'status')
    expect(screen.queryByRole('dialog', { name: 'Recalcular zonas' })).toBeNull()
  })
})
