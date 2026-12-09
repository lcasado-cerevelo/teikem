// Lote 263 — «Zona de despacho forzada» en el perfil del cliente, sobre un fetch simulado: escoger una zona manda forcedDispatchZoneCode; dejarla vacía manda
// clearForcedDispatchZone; sin cambios no manda ninguno; la zona guardada inactiva sale marcada con su aviso; el 400 del servidor sale bajo el campo tal cual;
// sin fleet.view se escribe el código. Más las reglas puras de buildProfileRequest.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { ClientProfilePanel } from './ClientProfilePanel'
import { buildProfileRequest, profileValuesOf, type ClientDetail } from './clientRules'

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; body: unknown }[], fail: false }))

const ZONE_MSG = 'La zona de despacho «Z-NADA» no existe o está inactiva.'

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = await req.clone().text()
    const body = text ? JSON.parse(text) : undefined
    mock.requests.push({ method: req.method, path: url.pathname, body })
    const p = url.pathname
    if (req.method === 'PATCH' && p === `/api/v1/clients/${ID}/profile`) {
      if (mock.fail) return new Response(JSON.stringify({ title: 'Datos inválidos.', status: 400, code: 'validation', errors: { forcedDispatchZoneCode: [ZONE_MSG] } }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
      return json({ ...CLIENT, forcedDispatchZoneCode: body?.forcedDispatchZoneCode ?? null, forcedDispatchZoneIsActive: true })
    }
    if (req.method === 'GET' && p === '/api/v1/dispatch-zones') return json([{ id: 7, code: 'Z-SUR', name: 'Sur', isActive: true, driverCount: 0 }, { id: 8, code: 'Z-SJ', name: 'San Juan', isActive: true, driverCount: 0 }])
    if (p.startsWith('/api/v1/catalogs/')) return json([])
    return new Response('{}', { status: 404 })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const ID = 'c0000000-0000-0000-0000-000000000001'
const CLIENT = { id: 1, publicId: ID, code: 'FARM', name: 'Farmacia Central', status: 'ACTIVE', isActive: true, rowVersion: 'AAA=', requireOrderSignature: false, forcedDispatchZoneCode: null, forcedDispatchZoneName: null, forcedDispatchZoneIsActive: false } as unknown as ClientDetail

function wrap(client: ClientDetail, perms: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AccessProvider permissions={perms} modules={['SALES_ORDERS', 'CATALOG', 'LTL_GROUND']}>
        <MemoryRouter>
          <ClientProfilePanel client={client} />
        </MemoryRouter>
      </AccessProvider>
    </QueryClientProvider>,
  )
}

const patches = () => mock.requests.filter((r) => r.method === 'PATCH')

describe('perfil del cliente — zona forzada (reglas)', () => {
  it('solo viaja si cambió; vacía = clearForcedDispatchZone; mayúsculas/minúsculas no cuentan como cambio', () => {
    const none = profileValuesOf(CLIENT)
    expect(none.forcedDispatchZoneCode).toBe('')
    expect(buildProfileRequest(none, none, 'AAA=')).not.toHaveProperty('forcedDispatchZoneCode')
    expect(buildProfileRequest(none, none, 'AAA=')).not.toHaveProperty('clearForcedDispatchZone')
    expect(buildProfileRequest({ ...none, forcedDispatchZoneCode: ' Z-SUR ' }, none, 'AAA=')).toMatchObject({ forcedDispatchZoneCode: 'Z-SUR' })
    const withZone = profileValuesOf({ ...CLIENT, forcedDispatchZoneCode: 'Z-SUR' } as ClientDetail)
    expect(buildProfileRequest({ ...withZone, forcedDispatchZoneCode: '' }, withZone, 'AAA=')).toMatchObject({ clearForcedDispatchZone: true })
    expect(buildProfileRequest({ ...withZone, forcedDispatchZoneCode: 'z-sur' }, withZone, 'AAA=')).not.toHaveProperty('forcedDispatchZoneCode')
  })
})

describe('ClientProfilePanel — zona de despacho forzada (Lote 263)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.fail = false
  })

  it('escoger una zona activa manda su código; sin zona se ve «Sin zona forzada (la del consignatario)»', async () => {
    const user = userEvent.setup()
    wrap(CLIENT, ['clients.update', 'fleet.view'])
    await user.click(screen.getByRole('button', { name: 'Abrir el panel' }))
    const select = await screen.findByLabelText('Zona de despacho forzada')
    expect(select).toHaveValue('')
    expect(screen.getByRole('option', { name: 'Sin zona forzada (la del consignatario)' })).toBeInTheDocument()
    await screen.findByRole('option', { name: 'Z-SUR · Sur' })
    await user.selectOptions(select, 'Z-SUR')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].body).toMatchObject({ forcedDispatchZoneCode: 'Z-SUR' })
  })

  it('quitarla manda clearForcedDispatchZone; la zona inactiva sale marcada con su aviso', async () => {
    const user = userEvent.setup()
    wrap({ ...CLIENT, forcedDispatchZoneCode: 'Z-OLD', forcedDispatchZoneName: 'Vieja', forcedDispatchZoneIsActive: false } as ClientDetail, ['clients.update', 'fleet.view'])
    await user.click(screen.getByRole('button', { name: 'Abrir el panel' }))
    expect(await screen.findByRole('option', { name: 'Z-OLD · Vieja (inactiva)' })).toBeInTheDocument()
    expect(screen.getByText(/La zona forzada «Z-OLD» está inactiva: no se usa/)).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Zona de despacho forzada'), '')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(patches()[0].body).toMatchObject({ clearForcedDispatchZone: true })
    expect(patches()[0].body).not.toHaveProperty('forcedDispatchZoneCode')
  })

  it('sin fleet.view se escribe el código; el 400 del servidor sale bajo el campo tal cual', async () => {
    mock.fail = true
    const user = userEvent.setup()
    wrap(CLIENT, ['clients.update'])
    await user.click(screen.getByRole('button', { name: 'Abrir el panel' }))
    const input = await screen.findByLabelText('Zona de despacho forzada')
    expect(input.tagName).toBe('INPUT')
    await user.type(input, 'Z-NADA')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText(ZONE_MSG)).toBeInTheDocument()
    expect(patches()[0].body).toMatchObject({ forcedDispatchZoneCode: 'Z-NADA' })
    expect(mock.requests.some((r) => r.path === '/api/v1/dispatch-zones')).toBe(false)
  })
})
