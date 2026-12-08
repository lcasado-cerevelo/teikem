// Lote 257 — Ajustes → Operación → Ventas → «Clientes con facturas vencidas»: modo con su ayuda, días de gracia, monto mínimo y edad del reporte; validación en la
// pantalla (mensajes propios), guardado por PUT /tenant/settings con solo los cinco campos, error del servidor tal cual y solo lectura sin admin.tenant. También las
// reglas puras (overdueSettings.ts).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../../kernel/access'
import { setLang } from '../../../kernel/i18n/i18n'
import type { TenantSettingsDto } from '../tenantSettingsApi'
import { overdueDraftOf, overdueIssues, overdueRequest, sameOverdueDraft } from './overdueSettings'
import { SettingsOverdueSection } from './SettingsOverdueSection'

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; body: Record<string, unknown> | undefined }[], fail: false }))

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const text = await req.clone().text()
    const body = text ? JSON.parse(text) : undefined
    mock.requests.push({ method: req.method, path: new URL(req.url).pathname, body })
    if (mock.fail) return new Response(JSON.stringify({ title: 'Los días de gracia van de 0 a 365.', status: 400, errors: { overdueGraceDays: ['Los días de gracia van de 0 a 365.'] } }), { status: 400, headers: { 'Content-Type': 'application/problem+json' } })
    return new Response(JSON.stringify({ ...SETTINGS, ...body }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const SETTINGS = { overdueGuardMode: 'OFF', overdueGraceDays: 5, overdueGraceDaysImmediate: 30, overdueMinAmount: 25, overdueMaxStaleDays: 7 } as TenantSettingsDto

function wrap(canEdit = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={new Set(['admin.tenant'])} modules={new Set(['SALES_ORDERS'])}>
          <SettingsOverdueSection settings={SETTINGS} canEdit={canEdit} />
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

describe('reglas de «Clientes con facturas vencidas»', () => {
  it('borrador con los valores por omisión del servidor y validación espejo', () => {
    const d = overdueDraftOf({})
    expect(d).toEqual({ mode: 'OFF', graceDays: '5', graceDaysImmediate: '30', minAmount: '25', maxStaleDays: '7', expiryHours: '48' })
    expect(overdueIssues(d)).toEqual({})
    expect(overdueIssues({ ...d, graceDays: '366', graceDaysImmediate: '-1', minAmount: '10.555', maxStaleDays: '0' })).toEqual({
      graceDays: 'graceRange',
      graceDaysImmediate: 'graceRange',
      minAmount: 'minAmountRange',
      maxStaleDays: 'staleRange',
    })
    expect(overdueIssues({ ...d, minAmount: '1000000.01' }).minAmount).toBe('minAmountRange')
    expect(overdueIssues({ ...d, minAmount: '12,50' })).toEqual({})
    expect(overdueRequest({ ...d, mode: 'BLOCK', minAmount: '12,50' })).toEqual({ overdueGuardMode: 'BLOCK', overdueGraceDays: 5, overdueGraceDaysImmediate: 30, overdueMinAmount: 12.5, overdueMaxStaleDays: 7, authRequestExpiryHours: 48 })
    // Lote 258: horas de caducidad de 1 a 720 (enteras)
    expect(overdueIssues({ ...d, expiryHours: '0' }).expiryHours).toBe('expiryRange')
    expect(overdueIssues({ ...d, expiryHours: '721' }).expiryHours).toBe('expiryRange')
    expect(overdueIssues({ ...d, expiryHours: '1.5' }).expiryHours).toBe('expiryRange')
    expect(overdueIssues({ ...d, expiryHours: '720' })).toEqual({})
    expect(overdueDraftOf({ authRequestExpiryHours: 24 }).expiryHours).toBe('24')
    expect(sameOverdueDraft(d, { ...d, minAmount: '25.00' })).toBe(true)
    expect(sameOverdueDraft(d, { ...d, mode: 'WARN' })).toBe(false)
    expect(overdueDraftOf({ overdueGuardMode: 'raro' }).mode).toBe('OFF')
  })
})

describe('Ajustes → Clientes con facturas vencidas', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.fail = false
  })

  it('muestra el modo con su ayuda en lenguaje de negocio y los cuatro números', async () => {
    const user = userEvent.setup()
    wrap()
    expect(screen.getByRole('heading', { name: 'Clientes con facturas vencidas' })).toBeInTheDocument()
    const mode = screen.getByLabelText('Al hacer una orden nueva')
    expect(mode).toHaveValue('OFF')
    expect(screen.getByText(/No se revisa el vencido de nadie/)).toBeInTheDocument()
    await user.selectOptions(mode, 'BLOCK')
    expect(screen.getByText(/no se puede solicitar hasta que el cliente se ponga al día/)).toBeInTheDocument()
    expect(screen.getByLabelText('Días de gracia (términos con días de crédito)')).toHaveValue('5')
    expect(screen.getByLabelText('Días de gracia (pago inmediato: cheque, ACH, efectivo)')).toHaveValue('30')
    expect(screen.getByLabelText('Monto vencido mínimo')).toHaveValue('25')
    expect(screen.getByLabelText('Edad máxima del reporte de cobros (días)')).toHaveValue('7')
    expect(screen.getByLabelText('Horas para que caduque una solicitud de autorización')).toHaveValue('48')
    expect(screen.getByRole('link', { name: 'Análisis de ventas › Morosidad' })).toHaveAttribute('href', '/analytics/sales?tab=receivables')
  })

  it('valida en la pantalla y guarda solo los cinco campos', async () => {
    const user = userEvent.setup()
    wrap()
    const grace = screen.getByLabelText('Días de gracia (términos con días de crédito)')
    await user.clear(grace)
    await user.type(grace, '400')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Escriba un número entero de días entre 0 y 365.')).toBeInTheDocument()
    expect(grace).toHaveAttribute('aria-invalid', 'true')
    expect(mock.requests).toHaveLength(0)
    await user.clear(grace)
    await user.type(grace, '10')
    await user.selectOptions(screen.getByLabelText('Al hacer una orden nueva'), 'WARN')
    const min = screen.getByLabelText('Monto vencido mínimo')
    await user.clear(min)
    await user.type(min, '50.75')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(mock.requests.filter((r) => r.method === 'PUT')).toHaveLength(1))
    expect(mock.requests[0]).toMatchObject({ path: '/api/v1/tenant/settings', body: { overdueGuardMode: 'WARN', overdueGraceDays: 10, overdueGraceDaysImmediate: 30, overdueMinAmount: 50.75, overdueMaxStaleDays: 7, authRequestExpiryHours: 48 } })
    expect(Object.keys(mock.requests[0].body ?? {})).toHaveLength(6)
  })

  it('Lote 258: horas para que caduque una solicitud de autorización (1 a 720)', async () => {
    const user = userEvent.setup()
    wrap()
    const hours = screen.getByLabelText('Horas para que caduque una solicitud de autorización')
    expect(hours).toHaveValue('48')
    await user.clear(hours)
    await user.type(hours, '800')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByText('Escriba un número entero de horas entre 1 y 720.')).toBeInTheDocument()
    expect(mock.requests).toHaveLength(0)
    await user.clear(hours)
    await user.type(hours, '24')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(mock.requests.filter((r) => r.method === 'PUT')).toHaveLength(1))
    expect(mock.requests[0].body).toMatchObject({ authRequestExpiryHours: 24 })
  })

  it('el error del servidor sale tal cual', async () => {
    mock.fail = true
    const user = userEvent.setup()
    wrap()
    await user.selectOptions(screen.getByLabelText('Al hacer una orden nueva'), 'BLOCK')
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Los días de gracia van de 0 a 365.')
  })

  it('sin admin.tenant es solo lectura (sin botones)', () => {
    wrap(false)
    expect(screen.getByLabelText('Al hacer una orden nueva')).toBeDisabled()
    expect(screen.getByLabelText('Monto vencido mínimo')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  })
})
