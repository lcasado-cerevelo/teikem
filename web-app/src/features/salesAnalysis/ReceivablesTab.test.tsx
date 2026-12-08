// Lote 257 — pestaña «Morosidad» de Análisis de ventas sobre un API simulado: sin reporte, con datos («Cobros al …», tarjetas, antigüedad, clientes con su decisión),
// dato desactualizado, filtros que van al servidor (ruta, solo vencido, vencido mínimo inválido), agrupación por ruta con clic que filtra, detalle de un cliente
// (conciliada / externa, «vence distinto», créditos), pendientes con «Enlazar a un cliente», importar (simulación, casillas «cobrada», confirmación), cambio grande
// (aviso + casilla; también el 409 large_change), sin permiso de importar, error del servidor tal cual y Excel con sus hojas.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { WorkBook } from 'xlsx'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../app/session'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import SalesAnalysisScreen from './SalesAnalysisScreen'

const SNAP = { hasData: true, batchPublicId: 'b1', cutoffDate: '2026-12-01', importedAtUtc: '2026-12-01T15:00:00', importedByName: 'Luis Admin', fileName: 'Open Invoices.CSV', ageDays: 7, stale: false, maxStaleDays: 7 }
const AGING = { current: 100, days1To30: 50, days31To60: 0, days61To90: 300, over90: 0 }
const ROW_A = {
  clientId: 11, clientPublicId: 'ca', clientCode: 'CL-0011', clientName: 'Farmacia Alfa', routeId: 3, routeName: 'Norte', repId: 5, repName: 'Ana Rivera', chainPublicId: 'ch1', chainName: 'Farmacias Unidas',
  invoiceCount: 3, openTotal: 450, notYetDue: 100, overdue: 350, aging: AGING, credits: 20, netBalance: 430, oldestOverdueDays: 75, overdueCounted: 330, effectiveMode: 'BLOCK', decision: 'BLOCK',
}
const ROW_B = {
  clientId: 12, clientPublicId: 'cb', clientCode: 'CL-0012', clientName: 'Colmado Beta', routeId: null, routeName: null, repId: null, repName: null, invoiceCount: 1, openTotal: 80, notYetDue: 80, overdue: 0,
  aging: { current: 80, days1To30: 0, days31To60: 0, days61To90: 0, over90: 0 }, credits: 0, netBalance: 80, effectiveMode: 'OFF', decision: 'NONE',
}
const TOTALS = { clientCount: 2, overdueClientCount: 1, openTotal: 530, notYetDue: 180, overdue: 350, aging: { ...AGING, current: 180 }, credits: 20, netBalance: 510, unmatchedItems: 1, unmatchedOpen: 75.5, unmatchedCredits: 0, toConfirmCount: 1, notInQuickBooksCount: 1 }
const REPORT = { snapshot: SNAP, today: '2026-12-08', groupBy: 'CLIENT', companyMode: 'OFF', groups: [], clients: [ROW_A, ROW_B], totals: TOTALS }
const GROUPS = [
  { key: '3', label: 'Norte', clientCount: 1, overdueClientCount: 1, openTotal: 450, notYetDue: 100, overdue: 350, aging: AGING, credits: 20, netBalance: 430, oldestOverdueDays: 75 },
  { key: 'NONE', clientCount: 1, overdueClientCount: 0, openTotal: 80, notYetDue: 80, overdue: 0, aging: ROW_B.aging, credits: 0, netBalance: 80 },
]
const DETAIL = {
  clientPublicId: 'ca', clientCode: 'CL-0011', clientName: 'Farmacia Alfa', snapshot: SNAP, openTotal: 450, notYetDue: 100, overdue: 350, credits: 20, netBalance: 430, aging: AGING, oldestOverdueDays: 75,
  guard: { companyMode: 'OFF', clientMode: 'BLOCK', effectiveMode: 'BLOCK', graceDays: 5, graceDaysImmediate: 30, minAmount: 25, maxStaleDays: 7, overdueCounted: 330, oldestOverdueDays: 75, stale: false, decision: 'BLOCK', message: 'El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).', canOverride: true },
  invoices: [
    { docNumber: 'FAC-00031', itemType: 'INVOICE', docDate: '2026-11-20', dueDate: '2026-12-20', dueDateQuickBooks: '2026-12-15', dueDateTeikem: '2026-12-20', dueDateDiff: true, daysOverdue: 0, openBalance: 100, origin: 'MATCHED', terms: 'Net 30', immediate: false },
    { docNumber: '2025-9101', itemType: 'INVOICE', docDate: '2026-08-25', dueDate: '2026-09-24', dueDateDiff: false, daysOverdue: 75, openBalance: 300, origin: 'EXTERNAL', terms: 'Net 30', immediate: false },
    { docNumber: '2025-9102', itemType: 'INVOICE', docDate: '2026-11-01', dueDate: '2026-11-15', dueDateDiff: false, daysOverdue: 23, openBalance: 50, origin: 'EXTERNAL', terms: 'Net 15', immediate: false },
  ],
  creditItems: [{ itemType: 'CREDIT_MEMO', docNumber: '2025-9103', docDate: '2026-11-28', amount: 20 }],
  pending: [],
}
const PENDING = {
  snapshot: SNAP,
  toConfirm: [{ invoicePublicId: 'i9', invoiceNumber: 'FAC-00009', clientPublicId: 'cb', clientName: 'Colmado Beta', issueDate: '2026-10-01', dueDate: '2026-10-31', total: 99.5, quickBooksAt: '2026-10-02T12:00:00', collectionState: 'TO_CONFIRM', reason: 'TO_CONFIRM' }],
  unmatched: [{ nameRaw: 'FARMACIA FANTASMA', items: 1, amount: 75.5, oldestDate: '2026-08-30' }],
  notInQuickBooks: [{ invoicePublicId: 'i10', invoiceNumber: 'FAC-00010', clientPublicId: 'ca', clientName: 'Farmacia Alfa', issueDate: '2026-12-07', dueDate: '2027-01-06', total: 40, reason: 'NOT_EXPORTED' }],
}
const SIM = {
  dryRun: true, fileName: 'Open Invoices.CSV', sha256: 'abc', cutoffDate: '2026-12-08', suggestedCutoffDate: '2026-12-08', action: 'NEW',
  counts: { rows: 6, matched: 1, external: 2, unmatched: 1, credits: 1, toConfirm: 2, markedPaid: 0, autoPaid: 0, notInQuickBooks: 1, afterCutoff: 0, conflicts: 1, dueDateDiffs: 1, partial: 1 },
  totalOpen: 525.5, totalCredits: 20, totalOverdue: 425.5, reportTotal: 505.5, rowsTotal: 505.5, largeChange: false, previouslyOpen: 3, leavingOpen: 2, requiresConfirmLargeChange: false,
  matched: [{ docNumber: 'FAC-00031', invoicePublicId: 'i31', clientPublicId: 'ca', clientName: 'Farmacia Alfa', docDate: '2026-11-20', teikemTotal: 150, openBalance: 100, partial: true, dueDateQuickBooks: '2026-12-15', dueDateTeikem: '2026-12-20', dueDateDiff: true, previousState: 'OPEN' }],
  external: [{ line: 4, docNumber: '2025-9101', itemType: 'INVOICE', nameRaw: 'FARMACIA ALFA', clientPublicId: 'ca', clientName: 'Farmacia Alfa', docDate: '2026-08-25', dueDate: '2026-09-24', terms: 'Net 30', openBalance: 300, origin: 'EXTERNAL' }],
  unmatched: [{ nameRaw: 'FARMACIA FANTASMA', items: 1, amount: 75.5, oldestDate: '2026-08-30' }],
  credits: [{ line: 8, itemType: 'CREDIT_MEMO', qbType: 'Credit Memo', docNumber: '2025-9103', nameRaw: 'FARMACIA ALFA', clientPublicId: 'ca', clientName: 'Farmacia Alfa', docDate: '2026-11-28', amount: 20 }],
  toConfirm: [
    { invoicePublicId: 'i7', invoiceNumber: 'FAC-00007', clientPublicId: 'cb', clientName: 'Colmado Beta', issueDate: '2026-10-01', total: 70, quickBooksAt: '2026-10-02T12:00:00', previousState: 'OPEN', newState: 'TO_CONFIRM', markedPaid: false },
    { invoicePublicId: 'i8', invoiceNumber: 'FAC-00008', clientPublicId: 'cb', clientName: 'Colmado Beta', issueDate: '2026-10-05', total: 30, quickBooksAt: '2026-10-06T12:00:00', previousState: 'OPEN', newState: 'TO_CONFIRM', markedPaid: false },
  ],
  autoPaid: [],
  notInQuickBooks: [{ invoicePublicId: 'i10', invoiceNumber: 'FAC-00010', clientPublicId: 'ca', clientName: 'Farmacia Alfa', issueDate: '2026-12-07', total: 40, reason: 'NOT_EXPORTED' }],
  conflicts: [{ docNumber: 'FAC-00020', invoicePublicId: 'i20', clientName: 'Farmacia Alfa', kind: 'PAID_IN_TEIKEM', teikemStatus: 'PAID', teikemState: 'OPEN', teikemAtUtc: '2026-11-30T14:00:00', teikemByName: 'Marta Caja', teikemTotal: 55, openBalance: 55 }],
  dueDateDiffs: [{ docNumber: 'FAC-00031', invoicePublicId: 'i31', dueDateTeikem: '2026-12-20', dueDateQuickBooks: '2026-12-15', prevails: 'TEIKEM' }],
  warnings: ['Línea 12: transacción fuera de un cliente; se omite.'],
}
const BATCHES = [
  { publicId: 'b0', fileName: 'Open Invoices viejo.CSV', sha256: 'x', cutoffDate: '2026-11-01', importedAtUtc: '2026-11-01T15:00:00', importedByName: 'Luis Admin', itemCount: 5, matchedCount: 1, externalCount: 3, unmatchedCount: 1, toConfirmCount: 0, markedPaidCount: 0, creditCount: 1, totalOpen: 400, totalOverdue: 200, totalCredits: 10, isActive: false, isCurrent: false },
  { publicId: 'b1', fileName: 'Open Invoices.CSV', sha256: 'y', cutoffDate: '2026-12-01', importedAtUtc: '2026-12-01T15:00:00', importedByName: 'Luis Admin', itemCount: 6, matchedCount: 1, externalCount: 2, unmatchedCount: 1, toConfirmCount: 1, markedPaidCount: 0, creditCount: 1, totalOpen: 525.5, totalOverdue: 425.5, totalCredits: 20, isActive: true, isCurrent: true },
]

const mock = vi.hoisted(() => ({
  requests: [] as { method: string; path: string; query: URLSearchParams; body: string }[],
  uploads: [] as { field: string; value: unknown }[],
  workbooks: [] as { wb: WorkBook; fileName: string }[],
  report: null as unknown,
  reportError: null as null | { status: number; title: string },
  importResult: null as unknown,
  importError: null as null | { status: number; title: string; code: string; errors?: Record<string, string[]> },
}))

vi.mock('./salesAnalysisExcel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./salesAnalysisExcel')>()
  const XLSX = await import('xlsx')
  return {
    ...actual,
    downloadWorkbook: vi.fn(async (make: (x: typeof XLSX) => WorkBook, fileName: string) => {
      mock.workbooks.push({ wb: make(XLSX), fileName })
    }),
  }
})

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const body = req.method === 'GET' ? '' : await req.clone().text().catch(() => '')
    mock.requests.push({ method: req.method, path: url.pathname, query: url.searchParams, body })
    const p = url.pathname.replace('/api/v1/sales-analysis', '§')
    if (p === '§/status') return json({ batches: [{ kind: 'SALES' }], activeClients: 1, clientsWithoutRep: 0, clientsWithoutRoute: 0, brandsWithoutLine: [], unmatchedClients: [], unmatchedItems: [], cutoffDate: '2026-11-01', overlap: false })
    if (p === '§/routes') return json([{ id: 3, name: 'Norte', isActive: true }, { id: 4, name: 'Sur', isActive: true }])
    if (p === '§/reps') return json([{ id: 5, name: 'Ana Rivera', isActive: true }])
    if (p === '§/receivables') {
      if (mock.reportError) return problem(mock.reportError.status, mock.reportError.title, 'validation')
      const groupBy = url.searchParams.get('groupBy')
      const base = mock.report as typeof REPORT
      return json(groupBy === 'ROUTE' ? { ...base, groupBy: 'ROUTE', groups: GROUPS } : base)
    }
    if (p === '§/receivables/pending') return json(PENDING)
    if (p.startsWith('§/receivables/clients/')) return json(DETAIL)
    if (p === '§/clients') return json({ items: [{ clientId: 13, clientPublicId: 'cc', code: 'CL-0013', name: 'Farmacia Fantasmita' }], total: 1 })
    if (url.pathname === '/api/v1/receivables/batches') return json(BATCHES)
    if (url.pathname === '/api/v1/receivables/link') return json({ name: 'FARMACIA FANTASMA', clientId: 13, clientPublicId: 'cc', clientName: 'Farmacia Fantasmita', itemsRelinked: 1, historyRelinked: 0 })
    if (url.pathname === '/api/v1/receivables/import') {
      const dry = mock.uploads.filter((u) => u.field === 'dryRun').at(-1)?.value === 'true'
      if (!dry && mock.importError) return problem(mock.importError.status, mock.importError.title, mock.importError.code, mock.importError.errors)
      return json(dry ? mock.importResult : { ...(mock.importResult as object), dryRun: false, batchPublicId: 'b2' })
    }
    if (url.pathname === '/api/v1/client-chains') return json([{ publicId: 'ch1', name: 'Farmacias Unidas', isActive: true }])
    if (url.pathname === '/api/v1/tenant/settings') return json({ name: 'Advance Solutions' })
    return problem(404, 'no encontrado', 'not_found')
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
function problem(status: number, title: string, code: string, errors?: Record<string, string[]>) {
  return new Response(JSON.stringify({ title, status, code, errors }), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

class RecordingFormData {
  append(field: string, value: unknown) {
    mock.uploads.push({ field, value })
  }
}

const VIEW = ['sales.view', 'sales.analysis.view', 'clients.read']
const IMPORT = [...VIEW, 'sales.receivables.import']

function wrap(perms: string[], initial = '/analytics/sales?tab=receivables') {
  const session = { me: { userId: 9, tenantName: 'Advance Solutions' }, isAuthenticated: true, isLoading: false, error: null, tenantId: 7, lang: 'es', permissions: new Set(perms), modules: new Set(['SALES_ORDERS']) } as unknown as Session
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={session}>
        <AccessProvider permissions={perms} modules={['SALES_ORDERS']}>
          <MemoryRouter initialEntries={[initial]}>
            <SalesAnalysisScreen />
          </MemoryRouter>
        </AccessProvider>
      </SessionContext.Provider>
    </QueryClientProvider>,
  )
}

const reportRequests = () => mock.requests.filter((r) => r.path === '/api/v1/sales-analysis/receivables')
const lastReport = () => reportRequests().at(-1)!.query

describe('Análisis de ventas › Morosidad', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.uploads.length = 0
    mock.workbooks.length = 0
    mock.report = REPORT
    mock.reportError = null
    mock.importResult = SIM
    mock.importError = null
    vi.stubGlobal('FormData', RecordingFormData)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('sin reporte confirmado: lo dice arriba y ofrece importar a quien puede', async () => {
    mock.report = { ...REPORT, snapshot: { hasData: false, stale: false, maxStaleDays: 7 }, clients: [], totals: { ...TOTALS, clientCount: 0 } }
    const user = userEvent.setup()
    wrap(IMPORT)
    expect(await screen.findByRole('tab', { name: 'Morosidad' })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByText(/Todavía no se ha confirmado ningún reporte de cobros de QuickBooks/)).toBeInTheDocument()
    expect(screen.getByText('Sin reporte de cobros')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Importar el reporte' }))
    expect(await screen.findByRole('heading', { name: 'Importar reporte de QuickBooks' })).toBeInTheDocument()
  })

  it('con datos: «Cobros al …» con su antigüedad, tarjetas, antigüedad y clientes con su decisión', async () => {
    wrap(VIEW)
    expect(await screen.findByText('Cobros al 12/01/2026')).toBeInTheDocument()
    expect(screen.getByText('hace 7 días')).toBeInTheDocument()
    expect(lastReport().get('groupBy')).toBe('CLIENT')
    const kpis = screen.getByRole('group', { name: 'Totales de la morosidad' })
    expect(within(kpis).getByRole('group', { name: 'Saldo abierto' })).toHaveTextContent('$530.00')
    expect(within(kpis).getByRole('group', { name: 'Vencido' })).toHaveTextContent('$350.00')
    expect(within(kpis).getByRole('group', { name: 'Clientes con vencido' })).toHaveTextContent('1 de 2')
    expect(screen.getByRole('img', { name: /Antigüedad del saldo: Al día \$180\.00 · 1–30 días \$50\.00/ })).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Clientes con saldo' })
    const alfa = within(table).getByText('Farmacia Alfa').closest('tr')!
    expect(within(alfa).getByText('Bloquea')).toBeInTheDocument()
    expect(within(alfa).getByText('75 días')).toBeInTheDocument()
    expect(within(alfa).getByText('Farmacias Unidas')).toBeInTheDocument()
    const beta = within(table).getByText('Colmado Beta').closest('tr')!
    expect(within(beta).getByText('Sigue')).toBeInTheDocument()
    // sin permiso de importar no hay sub-sección de importar
    expect(screen.queryByRole('tab', { name: 'Importar reporte de QuickBooks' })).not.toBeInTheDocument()
  })

  it('dato desactualizado: aviso fuerte arriba', async () => {
    mock.report = { ...REPORT, snapshot: { ...SNAP, ageDays: 12, stale: true } }
    wrap(VIEW)
    const alert = await screen.findByText(/Los datos de cobros están desactualizados \(más de 7 días\)/)
    expect(alert.closest('[role="alert"]')).not.toBeNull()
    expect(screen.getByText('hace 12 días')).toBeInTheDocument()
  })

  it('filtros: ruta, solo vencido y vencido mínimo van al servidor; un mínimo inválido no consulta', async () => {
    const user = userEvent.setup()
    wrap(VIEW)
    await screen.findByRole('table', { name: 'Clientes con saldo' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ruta' }), '3')
    await waitFor(() => expect(lastReport().get('routeId')).toBe('3'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ruta' }), '0')
    await waitFor(() => expect(lastReport().get('routeId')).toBe('0'))
    await user.click(screen.getByRole('switch', { name: 'Solo con vencido' }))
    await waitFor(() => expect(lastReport().get('onlyOverdue')).toBe('true'))
    const before = reportRequests().length
    await user.type(screen.getByLabelText('Vencido mínimo'), 'abc')
    expect(await screen.findByText('Escriba un monto (solo números).')).toBeInTheDocument()
    expect(reportRequests().length).toBe(before)
    await user.clear(screen.getByLabelText('Vencido mínimo'))
    await user.type(screen.getByLabelText('Vencido mínimo'), '100')
    await waitFor(() => expect(lastReport().get('minOverdue')).toBe('100'))
    await user.click(screen.getByRole('button', { name: 'Limpiar' }))
    await waitFor(() => expect(lastReport().get('routeId')).toBeNull())
    expect(lastReport().get('onlyOverdue')).toBeNull()
  })

  it('agrupar por ruta: tabla de grupos («Sin ruta») y un clic filtra esa ruta por cliente', async () => {
    const user = userEvent.setup()
    wrap(VIEW)
    await screen.findByRole('table', { name: 'Clientes con saldo' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Agrupar por' }), 'ROUTE')
    const groups = await screen.findByRole('table', { name: 'Morosidad agrupada' })
    expect(lastReport().get('groupBy')).toBe('ROUTE')
    expect(within(groups).getByText('Sin ruta')).toBeInTheDocument()
    await user.click(within(groups).getByText('Norte'))
    await waitFor(() => expect(lastReport().get('routeId')).toBe('3'))
    expect(lastReport().get('groupBy')).toBe('CLIENT')
  })

  it('detalle de un cliente: facturas conciliadas y externas, «vence distinto», días vencida y créditos', async () => {
    const user = userEvent.setup()
    wrap(VIEW)
    const table = await screen.findByRole('table', { name: 'Clientes con saldo' })
    await user.click(within(table).getByText('Farmacia Alfa'))
    const detail = await screen.findByRole('heading', { name: 'CL-0011 · Farmacia Alfa' })
    const panel = detail.closest('section')!
    const inv = within(panel).getByRole('table', { name: 'Facturas con saldo del cliente' })
    const matched = within(inv).getByText('FAC-00031').closest('tr')!
    expect(within(matched).getByText('Conciliada')).toBeInTheDocument()
    expect(within(matched).getByText('vence distinto')).toBeInTheDocument()
    expect(within(matched).getByText('No vence aún')).toBeInTheDocument()
    const ext = within(inv).getByText('2025-9101').closest('tr')!
    expect(within(ext).getByText('Externa')).toBeInTheDocument()
    expect(within(ext).getByText('75 días')).toBeInTheDocument()
    expect(within(panel).getByRole('table', { name: 'Créditos a favor del cliente' })).toHaveTextContent('Nota de crédito')
    expect(within(panel).getByText('El cliente tiene 330.00 vencido (la factura más vieja lleva 75 días).')).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Cerrar el detalle' }))
    expect(screen.queryByRole('heading', { name: 'CL-0011 · Farmacia Alfa' })).not.toBeInTheDocument()
  })

  it('pendientes y «Enlazar a un cliente» (POST /receivables/link con el nombre y el id del cliente)', async () => {
    const user = userEvent.setup()
    wrap(IMPORT, '/analytics/sales?tab=receivables&sec=pending')
    expect(await screen.findByRole('table', { name: 'Por confirmar' })).toHaveTextContent('FAC-00009')
    expect(screen.getByRole('table', { name: 'Sin pasar a QuickBooks' })).toHaveTextContent('Sin pasar a QuickBooks')
    const unmatched = screen.getByRole('table', { name: 'Externas sin emparejar' })
    await user.click(within(unmatched).getByRole('button', { name: 'Enlazar a un cliente' }))
    const dialog = await screen.findByRole('dialog', { name: 'Enlazar a un cliente de Teikem' })
    expect(within(dialog).getByText('FARMACIA FANTASMA')).toBeInTheDocument()
    await user.click(await within(dialog).findByRole('option', { name: /Farmacia Fantasmita/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Enlazar' }))
    await waitFor(() => expect(mock.requests.some((r) => r.path === '/api/v1/receivables/link')).toBe(true))
    expect(JSON.parse(mock.requests.find((r) => r.path === '/api/v1/receivables/link')!.body)).toEqual({ name: 'FARMACIA FANTASMA', clientId: 13 })
  })

  it('sin permiso de importar: pendientes sin «Enlazar» y sin la sub-sección de importar', async () => {
    wrap(VIEW, '/analytics/sales?tab=receivables&sec=import')
    // ?sec=import sin permiso cae en el informe
    expect(await screen.findByRole('table', { name: 'Clientes con saldo' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Pendientes' }))
    const unmatched = await screen.findByRole('table', { name: 'Externas sin emparejar' })
    expect(within(unmatched).queryByRole('button', { name: 'Enlazar a un cliente' })).not.toBeInTheDocument()
  })

  it('importar: simular (nada guardado), marcar «cobrada» y confirmar con los números marcados', async () => {
    const user = userEvent.setup()
    wrap(IMPORT, '/analytics/sales?tab=receivables&sec=import')
    const confirm = await screen.findByRole('button', { name: 'Confirmar' })
    expect(confirm).toBeDisabled()
    expect(await screen.findByRole('table', { name: 'Reportes confirmados' })).toHaveTextContent('Vigente')
    await user.upload(screen.getByLabelText('Reporte «Facturas abiertas» (CSV)'), new File([',"Type","Date"'], 'Open Invoices.CSV', { type: 'text/csv' }))
    await user.click(screen.getByRole('button', { name: 'Simular' }))
    const result = await screen.findByRole('region', { name: 'Resultado de la importación' })
    expect(within(result).getByText('No se guardó nada')).toBeInTheDocument()
    expect(within(result).getByText('Cuadra con las filas')).toBeInTheDocument()
    expect(within(result).getByLabelText('Conteos de la importación')).toHaveTextContent('Conciliadas1')
    expect(within(result).getByText('Línea 12: transacción fuera de un cliente; se omite.')).toBeInTheDocument()
    expect(within(result).getByRole('table', { name: 'Conflictos entre Teikem y QuickBooks' })).toHaveTextContent('Pagada en Teikem')
    expect(mock.uploads).toEqual(expect.arrayContaining([{ field: 'dryRun', value: 'true' }, expect.objectContaining({ field: 'file' })]))
    await user.click(within(result).getByRole('checkbox', { name: 'Marcar la factura FAC-00008 como cobrada' }))
    expect(within(result).getByText('1 de 2 marcadas como cobradas')).toBeInTheDocument()
    await user.click(confirm)
    const dialog = await screen.findByRole('dialog', { name: '¿Confirmar el reporte de cobros?' })
    expect(dialog).toHaveTextContent('1 marcadas como cobradas')
    mock.uploads.length = 0
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(screen.getByRole('region', { name: 'Resultado de la importación' })).toHaveTextContent('Reporte confirmado'))
    expect(mock.uploads).toEqual(expect.arrayContaining([{ field: 'dryRun', value: 'false' }, { field: 'markToConfirmAsPaid', value: 'FAC-00008' }]))
    expect(mock.uploads.some((u) => u.field === 'markAllToConfirmAsPaid')).toBe(false)
  })

  it('«Marcar todas» manda markAllToConfirmAsPaid', async () => {
    const user = userEvent.setup()
    wrap(IMPORT, '/analytics/sales?tab=receivables&sec=import')
    await user.upload(await screen.findByLabelText('Reporte «Facturas abiertas» (CSV)'), new File(['x'], 'Open Invoices.CSV', { type: 'text/csv' }))
    await user.click(screen.getByRole('button', { name: 'Simular' }))
    await user.click(await screen.findByRole('button', { name: 'Marcar todas' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    mock.uploads.length = 0
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(mock.uploads).toEqual(expect.arrayContaining([{ field: 'markAllToConfirmAsPaid', value: 'true' }])))
  })

  it('cambio grande: aviso fuerte y casilla antes de confirmar; un 409 large_change también lo pide', async () => {
    mock.importResult = { ...SIM, largeChange: true, requiresConfirmLargeChange: true, leavingOpen: 25, previouslyOpen: 60 }
    const user = userEvent.setup()
    wrap(IMPORT, '/analytics/sales?tab=receivables&sec=import')
    await user.upload(await screen.findByLabelText('Reporte «Facturas abiertas» (CSV)'), new File(['x'], 'Open Invoices.CSV', { type: 'text/csv' }))
    await user.click(screen.getByRole('button', { name: 'Simular' }))
    expect(await screen.findByText(/25 facturas que estaban abiertas \(de 60 abiertas y conciliadas\)/)).toBeInTheDocument()
    const confirm = screen.getByRole('button', { name: 'Confirmar' })
    expect(confirm).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Entiendo que muchas facturas dejarán de estar abiertas' }))
    expect(confirm).toBeEnabled()
    await user.click(confirm)
    mock.uploads.length = 0
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(mock.uploads).toEqual(expect.arrayContaining([{ field: 'confirmLargeChange', value: 'true' }])))
  })

  it('409 large_change al confirmar: el mensaje del servidor tal cual, el aviso y la casilla', async () => {
    mock.importError = { status: 409, code: 'large_change', title: 'El reporte dejaría 30 facturas que estaban abiertas como cobradas o por confirmar (de 50 abiertas y conciliadas). Revise que el reporte esté completo y confirme el cambio grande.', errors: { leavingOpen: ['30'], previouslyOpen: ['50'] } }
    const user = userEvent.setup()
    wrap(IMPORT, '/analytics/sales?tab=receivables&sec=import')
    await user.upload(await screen.findByLabelText('Reporte «Facturas abiertas» (CSV)'), new File(['x'], 'Open Invoices.CSV', { type: 'text/csv' }))
    await user.click(screen.getByRole('button', { name: 'Simular' }))
    await user.click(await screen.findByRole('button', { name: 'Confirmar' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByText(/El reporte dejaría 30 facturas/)).toBeInTheDocument()
    expect(screen.getByText(/Al confirmar, 30 facturas que estaban abiertas \(de 50 abiertas y conciliadas\)/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Entiendo que muchas facturas dejarán de estar abiertas' })).not.toBeChecked()
  })

  it('error del servidor del informe tal cual', async () => {
    mock.reportError = { status: 400, title: 'Agrupe por CLIENT, ROUTE, CHAIN o REP.' }
    wrap(VIEW)
    expect(await screen.findByText('Agrupe por CLIENT, ROUTE, CHAIN o REP.')).toBeInTheDocument()
  })

  it('Excel: Resumen, Clientes, Facturas, Créditos y Pendientes (el detalle se pide por cliente)', async () => {
    const user = userEvent.setup()
    wrap(VIEW)
    await screen.findByRole('table', { name: 'Clientes con saldo' })
    await user.click(screen.getByRole('button', { name: 'Exportar a Excel' }))
    await waitFor(() => expect(mock.workbooks).toHaveLength(1))
    const { wb, fileName } = mock.workbooks[0]
    expect(fileName).toMatch(/^morosidad-2026-12-01/i)
    expect(wb.SheetNames).toEqual(['Resumen', 'Clientes', 'Facturas', 'Créditos', 'Pendientes'])
    expect(mock.requests.filter((r) => r.path.startsWith('/api/v1/sales-analysis/receivables/clients/')).map((r) => r.path.split('/').pop())).toEqual(['ca', 'cb'])
  })
})
