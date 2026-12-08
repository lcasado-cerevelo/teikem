// Lote 257 — ficha del cliente → «Cuentas por cobrar»: resumen plegado, foto «Cobros al …», cifras, regla efectiva con su mensaje, facturas y créditos, y el
// «Bloqueo por vencido» que se guarda con el PATCH del perfil (con rowVersion); sin clients.update queda en solo lectura; sin reporte lo dice; sin el módulo no se pinta.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { ClientReceivablePanel } from './ClientReceivablePanel'
import type { ClientDetail } from './clientRules'

const RECEIVABLE = {
  clientPublicId: 'c1', clientCode: 'CL-1', clientName: 'Farmacia Alfa', snapshot: { hasData: true, cutoffDate: '2026-12-01', ageDays: 7, stale: false, maxStaleDays: 7 },
  openTotal: 450, notYetDue: 100, overdue: 350, credits: 20, netBalance: 430, aging: { current: 100, days1To30: 50, days31To60: 0, days61To90: 300, over90: 0 }, oldestOverdueDays: 75,
  guard: { companyMode: 'WARN', clientMode: 'INHERIT', effectiveMode: 'WARN', graceDays: 5, graceDaysImmediate: 30, minAmount: 25, maxStaleDays: 7, overdueCounted: 330, oldestOverdueDays: 75, stale: false, decision: 'WARN', message: 'El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).', canOverride: false },
  invoices: [{ docNumber: '2025-9101', itemType: 'INVOICE', docDate: '2026-08-25', dueDate: '2026-09-24', dueDateDiff: false, daysOverdue: 75, openBalance: 300, origin: 'EXTERNAL', terms: 'Net 30' }],
  creditItems: [{ itemType: 'PAYMENT', docNumber: 'CASH', docDate: '2026-11-28', amount: 20 }],
  pending: [],
}

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; body: string }[], receivable: null as unknown }))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const body = req.method === 'GET' ? '' : await req.clone().text()
    mock.requests.push({ method: req.method, path: url.pathname, body })
    if (url.pathname.endsWith('/receivable')) return json(mock.receivable)
    if (url.pathname.endsWith('/profile')) return json({ ...CLIENT, ...JSON.parse(body), rowVersion: 'rv2' })
    return json({})
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const CLIENT = { id: 1, publicId: 'c1', code: 'CL-1', name: 'Farmacia Alfa', isActive: true, overdueGuard: 'INHERIT', rowVersion: 'rv1' } as ClientDetail

function wrap(perms: string[], modules = ['SALES_ORDERS']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={perms} modules={modules}>
          <ClientReceivablePanel client={CLIENT} />
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

async function open(user: ReturnType<typeof userEvent.setup>) {
  const head = await screen.findByRole('heading', { name: 'Cuentas por cobrar' })
  await user.click(head)
}

describe('Ficha del cliente › Cuentas por cobrar', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.receivable = RECEIVABLE
  })

  it('plegado muestra el resumen; abierto, la foto, las cifras, la regla con su mensaje, facturas y créditos', async () => {
    const user = userEvent.setup()
    wrap(['clients.read', 'clients.update', 'sales.analysis.view'])
    expect(await screen.findByText('Vencido $350.00 · saldo $450.00 · cobros al 12/01/2026')).toBeInTheDocument()
    await open(user)
    expect(screen.getByText('Cobros al 12/01/2026')).toBeInTheDocument()
    const facts = screen.getByLabelText('Saldo del cliente')
    expect(within(facts).getByText('$350.00')).toBeInTheDocument()
    expect(within(facts).getByText('75 días')).toBeInTheDocument()
    expect(screen.getByText(/compañía: Avisar; cliente: El de la compañía/)).toBeInTheDocument()
    expect(screen.getByText('El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Facturas con saldo' })).toHaveTextContent('2025-9101')
    expect(screen.getByRole('table', { name: 'Créditos a favor' })).toHaveTextContent('Pago sin aplicar')
    expect(screen.getByRole('link', { name: 'Ver en Análisis de ventas › Morosidad' })).toHaveAttribute('href', '/analytics/sales?tab=receivables&arClient=c1')
  })

  it('«Bloqueo por vencido» se guarda con el PATCH del perfil (overdueGuard y rowVersion)', async () => {
    const user = userEvent.setup()
    wrap(['clients.read', 'clients.update'])
    await open(user)
    const select = screen.getByLabelText('Bloqueo por vencido')
    expect(select).toHaveValue('INHERIT')
    const save = screen.getByRole('button', { name: 'Guardar' })
    expect(save).toBeDisabled()
    await user.selectOptions(select, 'BLOCK')
    expect(screen.getByText(/sus órdenes nuevas no se pueden solicitar sin autorización/)).toBeInTheDocument()
    await user.click(save)
    await waitFor(() => expect(mock.requests.some((r) => r.method === 'PATCH')).toBe(true))
    const patch = mock.requests.find((r) => r.method === 'PATCH')!
    expect(patch.path).toBe('/api/v1/clients/c1/profile')
    expect(JSON.parse(patch.body)).toEqual({ overdueGuard: 'BLOCK', rowVersion: 'rv1' })
  })

  it('sin clients.update es solo lectura (sin botón) y sin reporte lo dice', async () => {
    mock.receivable = { ...RECEIVABLE, snapshot: { hasData: false }, invoices: [], creditItems: [] }
    const user = userEvent.setup()
    wrap(['clients.read'])
    expect(await screen.findByText('Sin reporte de cobros de QuickBooks')).toBeInTheDocument()
    await open(user)
    expect(screen.getByText(/Todavía no se ha confirmado ningún reporte de cobros/)).toBeInTheDocument()
    expect(screen.getByLabelText('Bloqueo por vencido')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ver en Análisis de ventas › Morosidad' })).not.toBeInTheDocument()
  })

  it('sin el módulo de órdenes de venta no se pinta ni consulta', async () => {
    wrap(['clients.read'], ['CATALOG'])
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('heading', { name: 'Cuentas por cobrar' })).not.toBeInTheDocument()
    expect(mock.requests).toHaveLength(0)
  })
})
