// Lote 263 — Ajustes → Operación → «Modo de despacho» sobre un fetch simulado: lee el modo (BATCH por omisión), guarda ORDER con PUT /tenant/settings, el 400 del
// servidor sale bajo el selector tal cual y sin admin.tenant es de solo lectura (sin botones).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../../kernel/i18n/i18n'
import { SettingsDispatchModeSection } from './SettingsDispatchModeSection'
import { dispatchModeOf } from './dispatchMode'
import type { TenantSettingsDto } from '../tenantSettingsApi'

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; body: unknown }[], fail: false }))
const MODE_MSG = 'El modo de despacho debe ser BATCH (por lotes) u ORDER (por orden).'

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = await req.clone().text()
    const body = text ? JSON.parse(text) : undefined
    mock.requests.push({ method: req.method, path: url.pathname, body })
    if (req.method === 'PUT' && url.pathname === '/api/v1/tenant/settings') {
      if (mock.fail) return new Response(JSON.stringify({ title: 'Datos inválidos.', status: 400, code: 'validation', errors: { SalesDispatchMode: [MODE_MSG] } }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
      return new Response(JSON.stringify({ salesDispatchMode: body.salesDispatchMode }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return new Response('{}', { status: 404 })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function wrap(settings: TenantSettingsDto, canEdit = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <SettingsDispatchModeSection settings={settings} canEdit={canEdit} />
    </QueryClientProvider>,
  )
}

const puts = () => mock.requests.filter((r) => r.method === 'PUT')

describe('Modo de despacho (Lote 263)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.fail = false
  })

  it('cualquier valor que no sea ORDER se lee como BATCH (como el servidor)', () => {
    expect(dispatchModeOf({ salesDispatchMode: ' order ' })).toBe('ORDER')
    expect(dispatchModeOf({ salesDispatchMode: 'BATCH' })).toBe('BATCH')
    expect(dispatchModeOf({ salesDispatchMode: null })).toBe('BATCH')
    expect(dispatchModeOf(undefined)).toBe('BATCH')
  })

  it('muestra «Por lotes» con su ayuda y guarda «Por orden» con PUT /tenant/settings', async () => {
    const user = userEvent.setup()
    wrap({ salesDispatchMode: 'BATCH' } as TenantSettingsDto)
    const select = screen.getByLabelText('Modo de despacho')
    expect(select).toHaveValue('BATCH')
    expect(screen.getByText('Como hasta hoy: el almacén recolecta varias órdenes juntas.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()
    await user.selectOptions(select, 'ORDER')
    expect(screen.getByText(/El almacén trabaja cada orden por separado/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0].body).toEqual({ salesDispatchMode: 'ORDER' })
  })

  it('el 400 del servidor sale bajo el selector, tal cual', async () => {
    mock.fail = true
    const user = userEvent.setup()
    wrap({ salesDispatchMode: 'BATCH' } as TenantSettingsDto)
    await user.selectOptions(screen.getByLabelText('Modo de despacho'), 'ORDER')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(MODE_MSG)
    expect(screen.getByLabelText('Modo de despacho')).toHaveAttribute('aria-invalid', 'true')
  })

  it('sin admin.tenant se ve el modo pero no se puede cambiar', () => {
    wrap({ salesDispatchMode: 'ORDER' } as TenantSettingsDto, false)
    expect(screen.getByLabelText('Modo de despacho')).toHaveValue('ORDER')
    expect(screen.getByLabelText('Modo de despacho')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull()
  })
})
