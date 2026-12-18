// «Correos enviados» (2026-12-17) sobre un fetch simulado: solo el administrador de la plataforma entra; consumo con totales; crear un límite manda el
// cuerpo exacto y muestra el error del servidor bajo el campo; la cuenta de Brevo valida el nombre de la variable antes de enviar y nunca pide la llave.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../app/session'
import { AccessProvider } from '../../kernel/access'
import { FormatProvider } from '../../kernel/format'
import { setLang } from '../../kernel/i18n/i18n'
import EmailUsageScreen from './EmailUsageScreen'

type Req = { method: string; path: string; search: URLSearchParams; body: unknown }
const mock = vi.hoisted(() => ({
  requests: [] as Req[],
  limits: [] as Record<string, unknown>[],
  global: null as string | null,
}))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const p = url.pathname
    let body: unknown = null
    try {
      body = req.method === 'GET' || req.method === 'DELETE' ? null : await req.clone().json()
    } catch {
      body = null
    }
    mock.requests.push({ method: req.method, path: p, search: url.searchParams, body })
    const accounts = () => ({
      globalVariable: mock.global,
      fallbackAccount: 'Brevo:ApiKey',
      tenants: [{ tenantPublicId: 't-1', tenantName: 'Advance Depot', tenantIsActive: true, variable: null, effectiveAccount: mock.global ?? 'Brevo:ApiKey' }],
    })
    if (p === '/api/v1/platform/email-usage') {
      return json({
        from: '2026-12-01', to: '2026-12-17', groupBy: 'DAY',
        rows: [
          { period: '2026-12-17', tenantPublicId: 't-1', tenantName: 'Advance Depot', accountKey: 'Brevo:ApiKey', kind: 'NOTIFICATION', recipients: 120, messages: 40, failed: 2, uncounted: 0 },
          { period: '2026-12-17', tenantPublicId: null, tenantName: null, accountKey: 'Brevo:ApiKey', kind: 'AUTH', recipients: 5, messages: 5, failed: 0, uncounted: 0 },
        ],
        totals: { recipients: 125, messages: 45, failed: 2, uncounted: 0 },
      })
    }
    if (p === '/api/v1/platform/email-usage/limits' && req.method === 'GET') return json(mock.limits)
    if (p === '/api/v1/platform/email-usage/limits' && req.method === 'POST') {
      const b = body as { name: string; cap: number }
      if (b.name === 'Repetido') return problem(409, { title: 'Ya hay un límite con ese nombre.', code: 'conflict' })
      const dto = { publicId: 'l-1', name: b.name, scope: 'PLATFORM', tenantPublicId: null, tenantName: null, accountKey: null, period: 'DAY', cap: b.cap, isActive: true,
        consumed: 250, percent: 83.3, periodStart: '2026-12-17', resetsOn: '2026-12-18', alerted80AtUtc: '2026-12-17T15:00:00', alerted100AtUtc: null }
      mock.limits = [dto]
      return json(dto)
    }
    if (p === '/api/v1/platform/email-usage/alerts') return json([])
    if (p === '/api/v1/platform/email-accounts' && req.method === 'GET') return json(accounts())
    if (p === '/api/v1/platform/email-accounts/global' && req.method === 'PUT') {
      mock.global = (body as { variable: string | null }).variable
      return json(accounts())
    }
    return problem(404, { title: 'no encontrado' })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
function problem(status: number, body: object) {
  return new Response(JSON.stringify({ status, ...body }), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

function wrap(path: string, platformAdmin = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={{ me: { isPlatformAdmin: platformAdmin } } as unknown as Session}>
        <AccessProvider permissions={[]} modules={[]}>
          <FormatProvider enabled={false}>
            <MemoryRouter initialEntries={[path]}>
              <Routes>
                <Route path="/platform/email-usage" element={<EmailUsageScreen />} />
              </Routes>
            </MemoryRouter>
          </FormatProvider>
        </AccessProvider>
      </SessionContext.Provider>
    </QueryClientProvider>,
  )
}

describe('EmailUsageScreen', () => {
  beforeEach(() => {
    setLang('es')
    mock.requests = []
    mock.limits = []
    mock.global = null
  })
  afterEach(() => setLang('es'))

  it('quien no es administrador de la plataforma no ve nada ni llama al API', () => {
    wrap('/platform/email-usage', false)
    expect(screen.queryByRole('heading', { name: 'Correos enviados' })).toBeNull()
    expect(mock.requests).toHaveLength(0)
  })

  it('el consumo muestra las filas, «Sin compañía» y los totales, y pide el mes en curso por día', async () => {
    wrap('/platform/email-usage')
    expect(await screen.findByRole('heading', { name: 'Correos enviados' })).toBeTruthy()
    expect((await screen.findAllByText('Advance Depot')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Sin compañía').length).toBeGreaterThan(0)
    expect(screen.getByRole('group', { name: 'Totales del período' }).textContent).toContain('125')
    const usage = mock.requests.find((r) => r.path === '/api/v1/platform/email-usage')!
    expect(usage.search.get('groupBy')).toBe('DAY')
    expect(usage.search.get('from')).toMatch(/^\d{4}-\d{2}-01$/)
  })

  it('crear un límite manda el cuerpo y un 409 del servidor se muestra', async () => {
    const user = userEvent.setup()
    wrap('/platform/email-usage?tab=limits')
    await user.click(await screen.findByTestId('new-limit'))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Nombre/), 'Repetido')
    await user.type(within(dialog).getByLabelText(/Tope/), '300')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByText('Ya hay un límite con ese nombre.')).toBeTruthy()
    const post = mock.requests.find((r) => r.method === 'POST')!
    expect(post.body).toEqual({ name: 'Repetido', scope: 'PLATFORM', tenantPublicId: null, accountKey: null, period: 'DAY', cap: 300, isActive: true })

    await user.clear(within(dialog).getByLabelText(/Nombre/))
    await user.type(within(dialog).getByLabelText(/Nombre/), 'Brevo diario')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByRole('progressbar', { name: 'Consumo de Brevo diario' })).toBeTruthy()
    expect(screen.getAllByText('83.3 %').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Avisó 80 %').length).toBeGreaterThan(0)
  })

  it('la cuenta de Brevo rechaza un nombre ajeno sin llamar al API y guarda uno válido; nunca hay campo para la llave', async () => {
    const user = userEvent.setup()
    wrap('/platform/email-usage?tab=account')
    const input = await screen.findByLabelText('Nombre de la variable de entorno', { selector: '#eu-global-var' })
    await user.type(input, 'ConnectionStrings__Default')
    await user.click(screen.getByTestId('save-global-var'))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('debe empezar con Brevo__'))
    expect(mock.requests.some((r) => r.method === 'PUT')).toBe(false)
    await user.clear(input)
    await user.type(input, 'Brevo__ApiKey_Compania2')
    await user.click(screen.getByTestId('save-global-var'))
    await waitFor(() => expect(mock.requests.find((r) => r.method === 'PUT')?.body).toEqual({ variable: 'Brevo__ApiKey_Compania2' }))
    expect(await screen.findByText(/Todas las compañías sin variable propia usan Brevo__ApiKey_Compania2/)).toBeTruthy()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })
})
