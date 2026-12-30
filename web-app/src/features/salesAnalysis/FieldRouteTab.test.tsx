// Lote 256 — pestaña «Ruta del vendedor» de Análisis de ventas sobre un API simulado: filtros (período con atajos, vendedor, ruta) que van al servidor,
// tarjetas de totales, tabla de jornadas con los chips de modo y «Abierta», km «aprox.» y tiempos «estimada», detalle con el plano y la tabla de visitas,
// cobertura con los no visitados, exportación a Excel (tres hojas, el detalle se pide por jornada), sin permiso, vacío y errores del servidor tal cual.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { WorkBook } from 'xlsx'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type Session } from '../../app/session'
import { AccessProvider } from '../../kernel/access'
import { todayIso } from '../../kernel/format'
import { setLang } from '../../kernel/i18n/i18n'
import { addDaysIso } from '../../kernel/ui/datePresets'
import SalesAnalysisScreen from './SalesAnalysisScreen'

const ROW_TRACK = {
  sessionPublicId: 's1',
  date: '2026-12-04',
  userId: 7,
  userName: 'Ana Rivera',
  salesRouteId: 3,
  salesRouteName: 'Norte',
  mode: 'TRACK',
  startedAtUtc: '2026-12-04T12:00:00',
  endedAtUtc: '2026-12-04T16:30:00',
  isOpen: false,
  endReason: 'USER',
  visitCount: 2,
  clientCount: 2,
  locationsUpdated: 1,
  km: 12.46,
  kmEstimated: false,
  fieldMinutes: 270,
  visitMinutes: 65,
  travelMinutes: 205,
  hasEstimatedVisits: true,
  orderCount: 1,
  orderTotal: 107.5,
}
const ROW_CHECKIN = {
  ...ROW_TRACK,
  sessionPublicId: 's2',
  date: '2026-12-05',
  userId: 8,
  userName: 'Beto Soto',
  salesRouteId: null,
  salesRouteName: null,
  mode: 'CHECKIN',
  startedAtUtc: '2026-12-05T13:00:00',
  endedAtUtc: null,
  isOpen: true,
  endReason: null,
  visitCount: 1,
  clientCount: 1,
  locationsUpdated: 0,
  km: 3.2,
  kmEstimated: true,
  fieldMinutes: 45,
  visitMinutes: 10,
  travelMinutes: 35,
  hasEstimatedVisits: false,
  orderCount: 0,
  orderTotal: 0,
}
const DAYS = {
  from: '2026-11-30',
  to: '2026-12-06',
  rows: [ROW_CHECKIN, ROW_TRACK],
  totals: { sessions: 2, sellers: 2, visitCount: 3, clientCount: 3, locationsUpdated: 1, km: 15.66, fieldMinutes: 315, visitMinutes: 75, travelMinutes: 240, orderCount: 1, orderTotal: 107.5 },
  sellers: [
    { userId: 7, name: 'Ana Rivera' },
    { userId: 8, name: 'Beto Soto' },
  ],
}
const SESSION = {
  header: ROW_TRACK,
  visits: [
    { seq: 1, visitPublicId: 'v1', clientPublicId: 'c1', clientCode: 'CL-0001', clientName: 'Farmacia Alfa', chainName: 'Cadena Uno', salesRouteName: 'Norte', arrivedAtUtc: '2026-12-04T12:10:00', leftAtUtc: '2026-12-04T12:55:00', leftEstimated: true, durationMinutes: 45, distanceToClientM: 35, source: 'MANUAL', clientLocationUpdated: true, latitude: 18.4655, longitude: -66.1057, prevClientLat: 18.4652, prevClientLng: -66.106, kmFromPrevious: 0.4, minutesFromPrevious: 10, orderCount: 1, orderTotal: 107.5, note: 'Pidió el catálogo nuevo' },
    { seq: 2, visitPublicId: 'v2', clientPublicId: 'c2', clientCode: 'CL-0002', clientName: 'Colmado Beta', chainName: null, salesRouteName: null, arrivedAtUtc: '2026-12-04T13:30:00', leftAtUtc: '2026-12-04T13:50:00', leftEstimated: false, durationMinutes: 20, distanceToClientM: null, source: 'SUGGESTED', clientLocationUpdated: false, latitude: 18.45, longitude: -66.08, kmFromPrevious: 3.1, minutesFromPrevious: 35, orderCount: 0, orderTotal: 0, note: null },
  ],
  path: [
    { lat: 18.466, lng: -66.106, capturedAtUtc: '2026-12-04T12:00:00' },
    { lat: 18.46, lng: -66.095, capturedAtUtc: '2026-12-04T13:00:00' },
    { lat: 18.45, lng: -66.08, capturedAtUtc: '2026-12-04T13:30:00' },
  ],
  pathPointCount: 3,
  pathReduced: false,
}
// 2026-12-15 — visita «sin rastreo» (registrada sin GPS): sin coordenadas ni km; la duración es la de la salida marcada
const UNTRACKED_VISIT = { seq: 3, visitPublicId: 'v3', clientPublicId: 'c5', clientCode: 'CL-0005', clientName: 'Farmacia Épsilon', chainName: null, salesRouteName: null, arrivedAtUtc: '2026-12-04T15:00:00', leftAtUtc: null, leftEstimated: false, durationMinutes: null, distanceToClientM: null, source: 'MANUAL', clientLocationUpdated: false, latitude: null, longitude: null, prevClientLat: null, prevClientLng: null, kmFromPrevious: null, minutesFromPrevious: 70, orderCount: 0, orderTotal: 0, note: 'Sin señal', untracked: true }
const ROW_NOTRACK = { ...ROW_TRACK, sessionPublicId: 's4', mode: 'NOTRACK', km: null, kmEstimated: false, visitCount: 1, clientCount: 1, locationsUpdated: 0, hasEstimatedVisits: false, untrackedVisits: 1 }
const COVERAGE = {
  from: '2026-11-30',
  to: '2026-12-06',
  sellers: [
    {
      userId: 7,
      userName: 'Ana Rivera',
      assignedClients: 4,
      visitedClients: 2,
      missingClients: 2,
      coveragePct: 50,
      otherClientsVisited: 0,
      notVisited: [
        { clientPublicId: 'c3', code: 'CL-0003', name: 'Farmacia Gama', lastVisitAtUtc: null, hasLocation: false },
        { clientPublicId: 'c4', code: 'CL-0004', name: 'Colmado Delta', lastVisitAtUtc: '2026-11-20T15:00:00', hasLocation: true },
      ],
    },
  ],
  totals: { assignedClients: 4, visitedClients: 2, missingClients: 2, coveragePct: 50 },
}

const mock = vi.hoisted(() => ({
  requests: [] as { method: string; path: string; query: URLSearchParams }[],
  workbooks: [] as { wb: WorkBook; fileName: string }[],
  days: null as unknown,
  daysError: null as null | { status: number; title: string },
  sessionError: false,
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
    mock.requests.push({ method: req.method, path: url.pathname, query: url.searchParams })
    const p = url.pathname.replace('/api/v1/sales-analysis', '§')
    if (p === '§/status') return json({ batches: [{ kind: 'SALES' }], activeClients: 1, clientsWithoutRep: 0, clientsWithoutRoute: 0, brandsWithoutLine: [], unmatchedClients: [], unmatchedItems: [], cutoffDate: '2026-11-01', overlap: false })
    if (p === '§/routes') return json([{ id: 3, name: 'Norte', isActive: true }, { id: 4, name: 'Sur', isActive: true }])
    if (p === '§/field/days') {
      if (mock.daysError) return problem(mock.daysError.status, mock.daysError.title)
      return json(mock.days)
    }
    if (p === '§/field/coverage') return json(COVERAGE)
    if (p.startsWith('§/field/sessions/')) {
      const id = p.slice('§/field/sessions/'.length)
      if (mock.sessionError) return problem(404, 'No se encontró la jornada.')
      if (id === 's3') return json({ ...SESSION, visits: [...SESSION.visits, UNTRACKED_VISIT] })
      // 2026-12-15 (requerimiento 12): duración con su origen y los pedidos de la visita
      if (id === 's5')
        return json({
          ...SESSION,
          header: { ...ROW_TRACK, visitsWithOrder: 1, visitsWithoutOrder: 1, avgVisitMinutes: 33 },
          visits: [
            { ...SESSION.visits[0], durationSource: 'MANUAL', timesEdited: true, orderNumbers: ['OV-00012'] },
            { ...SESSION.visits[1], durationSource: 'MEASURED', orderNumbers: [] },
          ],
        })
      if (id === 's4') return json({ header: ROW_NOTRACK, visits: [{ ...UNTRACKED_VISIT, seq: 1 }], path: [], pathPointCount: 0, pathReduced: false })
      return json(id === 's2' ? { ...SESSION, header: ROW_CHECKIN, visits: [], path: [], pathPointCount: 0 } : SESSION)
    }
    if (url.pathname === '/api/v1/tenant/settings') return json({ name: 'Advance Solutions' })
    return problem(404, 'no encontrado')
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
function problem(status: number, title: string) {
  return new Response(JSON.stringify({ title, status, code: status === 404 ? 'not_found' : 'validation' }), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

const VIEW = ['sales.view', 'sales.analysis.view']

function wrap(perms: string[], initial = '/analytics/sales?tab=field') {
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

const daysRequests = () => mock.requests.filter((r) => r.path === '/api/v1/sales-analysis/field/days')
const lastDays = () => daysRequests().at(-1)!.query

describe('Análisis de ventas › Ruta del vendedor', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.workbooks.length = 0
    mock.days = DAYS
    mock.daysError = null
    mock.sessionError = false
  })
  afterEach(() => vi.unstubAllGlobals())

  it('la pestaña existe, pide los últimos 7 días y pinta tarjetas y la tabla de jornadas con modo, «Abierta», km «aprox.» y «estimada»', async () => {
    wrap(VIEW)
    expect(await screen.findByRole('tab', { name: 'Ruta del vendedor' })).toHaveAttribute('aria-selected', 'true')
    const table = await screen.findByRole('table', { name: 'Jornadas' })
    const today = todayIso()
    expect(lastDays().get('from')).toBe(addDaysIso(today, -6))
    expect(lastDays().get('to')).toBe(today)
    expect(lastDays().get('userId')).toBeNull()
    const kpis = screen.getByRole('group', { name: 'Totales del período' })
    expect(within(kpis).getByRole('group', { name: 'Jornadas' })).toHaveTextContent('2')
    expect(within(kpis).getByRole('group', { name: 'Km recorridos' })).toHaveTextContent('15.7 km')
    expect(within(kpis).getByRole('group', { name: 'Tiempo en campo' })).toHaveTextContent('5 h 15 min')
    expect(within(kpis).getByRole('group', { name: 'Total vendido' })).toHaveTextContent('$107.50')
    const ana = within(table).getByText('Ana Rivera').closest('tr')!
    expect(within(ana).getByText('Persígueme')).toBeInTheDocument()
    expect(within(ana).getByText('12.5 km')).toBeInTheDocument()
    expect(within(ana).getByText('4 h 30 min')).toBeInTheDocument()
    expect(within(ana).getByText('estimada')).toBeInTheDocument()
    expect(within(ana).getByText('Norte')).toBeInTheDocument()
    const beto = within(table).getByText('Beto Soto').closest('tr')!
    expect(within(beto).getByText('Solo llegadas')).toBeInTheDocument()
    expect(within(beto).getAllByText('Abierta').length).toBeGreaterThanOrEqual(1)
    expect(within(beto).getByText('aprox.')).toBeInTheDocument()
  })

  it('con el panel de una laptop (990 px) la tabla va compacta: hora bajo la fecha, ruta bajo el vendedor y sin clientes, ubicaciones ni traslado; angosta, tarjetas', async () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 990, height: 0, top: 0, left: 0, right: 990, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
    try {
      const { unmount } = wrap(VIEW)
      const table = await screen.findByRole('table', { name: 'Jornadas' })
      const heads = within(table).getAllByRole('columnheader').map((h) => h.textContent)
      for (const h of ['Inicio', 'Fin', 'Ruta', 'Clientes', 'Ubicaciones', 'Traslado']) expect(heads).not.toContain(h)
      expect(heads).toEqual(expect.arrayContaining(['Fecha', 'Vendedor', 'Visitas', 'Con venta', 'Sin venta', 'Total vendido']))
      expect(within(table).getByText('Ana Rivera').closest('td')).toHaveTextContent('Norte')
      unmount()
      rect.mockReturnValue({ width: 700, height: 0, top: 0, left: 0, right: 700, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
      wrap(VIEW)
      expect(await screen.findByRole('list', { name: 'Jornadas' })).toBeInTheDocument()
      expect(screen.queryByRole('table', { name: 'Jornadas' })).toBeNull()
    } finally {
      rect.mockRestore()
    }
  })

  it('ordena por columna (km descendente deja primero la jornada de 12.5 km)', async () => {
    const user = userEvent.setup()
    wrap(VIEW)
    const table = await screen.findByRole('table', { name: 'Jornadas' })
    const firstSeller = () => within(table).getAllByRole('row')[1]
    expect(firstSeller()).toHaveTextContent('Beto Soto')
    const km = within(table).getByRole('columnheader', { name: /^Km/ })
    await user.click(within(km).getByRole('button'))
    expect(firstSeller()).toHaveTextContent('Beto Soto') // ascendente: 3.2 primero
    await user.click(within(km).getByRole('button'))
    expect(firstSeller()).toHaveTextContent('Ana Rivera')
  })

  it('los filtros van al servidor: vendedor (userId), ruta (salesRouteId) y el atajo «Ayer»; la cobertura sigue al vendedor', async () => {
    const user = userEvent.setup()
    wrap(VIEW)
    await screen.findByRole('table', { name: 'Jornadas' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Vendedor' }), '7')
    await waitFor(() => expect(lastDays().get('userId')).toBe('7'))
    await waitFor(() => expect(mock.requests.filter((r) => r.path.endsWith('/field/coverage')).at(-1)!.query.get('userId')).toBe('7'))
    await waitFor(() => expect(screen.getByRole('option', { name: 'Sur' })).toBeInTheDocument())
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ruta de venta' }), '4')
    await waitFor(() => expect(lastDays().get('salesRouteId')).toBe('4'))
    const period = screen.getByRole('combobox', { name: 'Período' })
    expect(within(period).getAllByRole('option').map((o) => o.textContent)).toEqual(['Hoy', 'Ayer', 'Últimos 7 días', 'Esta semana', 'Este mes', 'Mes pasado', 'Personalizado'])
    await user.selectOptions(period, 'yesterday')
    const y = addDaysIso(todayIso(), -1)
    await waitFor(() => expect(lastDays().get('from')).toBe(y))
    expect(lastDays().get('to')).toBe(y)
    await user.click(screen.getByRole('button', { name: 'Limpiar' }))
    await waitFor(() => expect(lastDays().get('userId')).toBeNull())
  })

  it('al abrir una jornada muestra el resumen, el plano con el camino y las visitas numeradas, y la tabla de visitas con todos sus datos; «Cerrar» la quita', async () => {
    const user = userEvent.setup()
    wrap(VIEW)
    const table = await screen.findByRole('table', { name: 'Jornadas' })
    await user.click(within(table).getByText('Ana Rivera'))
    expect(await screen.findByRole('heading', { name: /Jornada de Ana Rivera/ })).toBeInTheDocument()
    const map = await screen.findByRole('group', { name: /Mapa de la jornada de Ana Rivera/ })
    expect(within(map).getByRole('button', { name: /Visita 1 · CL-0001 · Farmacia Alfa/ })).toHaveTextContent('1')
    expect(within(map).getByRole('button', { name: /Visita 2 · CL-0002 · Colmado Beta/ })).toBeInTheDocument()
    expect(document.querySelector('path.rmap-track')).not.toBeNull()
    expect(screen.getByText('Puntos del camino: 3.')).toBeInTheDocument()
    expect(screen.getByText('Camino recorrido')).toBeInTheDocument()
    expect(screen.queryByText('Pin exacto')).toBeNull()
    const visits = screen.getByRole('table', { name: 'Visitas de la jornada' })
    const v1 = within(visits).getByText('Farmacia Alfa').closest('tr')!
    expect(v1).toHaveTextContent('CL-0001')
    expect(within(v1).getByText('Cadena Uno')).toBeInTheDocument()
    expect(within(v1).getByText('Manual')).toBeInTheDocument()
    expect(within(v1).getByText('Sí')).toBeInTheDocument()
    expect(within(v1).getByText('35 m')).toBeInTheDocument()
    expect(within(v1).getByText('45 min')).toBeInTheDocument()
    expect(within(v1).getByText('estimada')).toBeInTheDocument()
    expect(within(v1).getByText('0.4 km')).toBeInTheDocument()
    expect(within(v1).getByText('$107.50')).toBeInTheDocument()
    expect(within(v1).getByText('Pidió el catálogo nuevo')).toBeInTheDocument()
    const v2 = within(visits).getByText('Colmado Beta').closest('tr')!
    expect(within(v2).getByText('Sugerida')).toBeInTheDocument()
    expect(within(v2).getByText('35 min')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('table', { name: 'Visitas de la jornada' })).toBeNull()
  })

  it('una jornada «Solo llegadas» sin camino lo explica; un 404 del detalle se muestra tal cual', async () => {
    wrap(VIEW, '/analytics/sales?tab=field&session=s2')
    expect(await screen.findByText('Jornada «Solo llegadas»: no se registra el camino, solo la ubicación de cada visita.')).toBeInTheDocument()
    expect(screen.getByText('Esta jornada no tiene visitas.')).toBeInTheDocument()
  })

  it('una visita sin rastreo no va al mapa, se lista con «Sin rastreo» y sin duración (no hubo salida); el aviso dice cuántas faltan en el mapa', async () => {
    wrap(VIEW, '/analytics/sales?tab=field&session=s3')
    const map = await screen.findByRole('group', { name: /Mapa de la jornada de Ana Rivera/ })
    expect(within(map).getByRole('button', { name: /Visita 1 · CL-0001/ })).toBeInTheDocument()
    expect(within(map).queryByRole('button', { name: /CL-0005/ })).toBeNull()
    expect(within(map).queryByText(/Sin ubicación/)).toBeNull()
    expect(screen.getByTestId('frt-offmap')).toHaveTextContent('Visitas sin rastreo que no salen en el mapa: 1.')
    const visits = screen.getByRole('table', { name: 'Visitas de la jornada' })
    const v3 = within(visits).getByText('Farmacia Épsilon').closest('tr')!
    expect(within(v3).getByText('Sin rastreo')).toBeInTheDocument()
    expect(within(v3).queryByText('estimada')).toBeNull()
    expect(within(v3).getAllByText('—').length).toBeGreaterThanOrEqual(2) // salida, duración, distancia y km vacíos
  })

  it('una jornada «Sin rastreo» lo explica y no pinta pines', async () => {
    mock.days = { ...DAYS, rows: [ROW_NOTRACK, ...DAYS.rows] }
    wrap(VIEW, '/analytics/sales?tab=field&session=s4')
    expect(await screen.findByText('Jornada «Sin rastreo»: las visitas se registraron sin GPS; no hay camino ni ubicaciones que pintar.')).toBeInTheDocument()
    expect(screen.queryByTestId('frt-offmap')).toBeNull()
    const table = screen.getByRole('table', { name: 'Jornadas' })
    expect(within(table).getAllByText('Sin rastreo').length).toBeGreaterThanOrEqual(1)
    const visits = screen.getByRole('table', { name: 'Visitas de la jornada' })
    expect(within(visits).getByText('Sin rastreo')).toBeInTheDocument()
  })

  it('el error del detalle (404) sale con el texto del servidor', async () => {
    mock.sessionError = true
    wrap(VIEW, '/analytics/sales?tab=field&session=zz')
    expect(await screen.findByText('No se encontró la jornada.')).toBeInTheDocument()
  })

  it('cobertura: por vendedor asignados / visitados / faltan / % y la lista de clientes sin visita con su última visita', async () => {
    wrap(VIEW)
    const cov = await screen.findByRole('table', { name: 'Cobertura de clientes' })
    const ana = within(cov).getByText('Ana Rivera').closest('tr')!
    expect(ana).toHaveTextContent('4')
    expect(within(ana).getByText('50.0%')).toBeInTheDocument()
    const missing = screen.getByRole('table', { name: 'Clientes sin visita' })
    const gama = within(missing).getByText('Farmacia Gama').closest('tr')!
    expect(within(gama).getByText('Nunca')).toBeInTheDocument()
    expect(within(missing).getByText('Colmado Delta')).toBeInTheDocument()
    expect(screen.getByText(/Total: 4 asignados · 2 visitados · 2 faltan/)).toBeInTheDocument()
  })

  it('«Exportar a Excel» pide el detalle de cada jornada y arma Jornadas, Visitas del período y Cobertura', async () => {
    const user = userEvent.setup()
    wrap(VIEW)
    await screen.findByRole('table', { name: 'Jornadas' })
    await waitFor(() => expect(screen.getByRole('table', { name: 'Cobertura de clientes' })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Exportar a Excel' }))
    await waitFor(() => expect(mock.workbooks).toHaveLength(1))
    const { wb, fileName } = mock.workbooks[0]
    expect(wb.SheetNames).toEqual(['Jornadas', 'Visitas del período', 'Cobertura'])
    expect(fileName).toMatch(/\.xlsx$/)
    expect(mock.requests.filter((r) => r.path.startsWith('/api/v1/sales-analysis/field/sessions/')).map((r) => r.path.split('/').at(-1)).sort()).toEqual(['s1', 's2'])
    const visits = wb.Sheets['Visitas del período']
    expect(Object.values(visits).some((c) => (c as { v?: unknown }).v === 'Farmacia Alfa')).toBe(true)
  })

  it('«Imprimir» abre el diálogo de impresión del navegador', async () => {
    const user = userEvent.setup()
    const print = vi.fn()
    vi.stubGlobal('print', print)
    wrap(VIEW)
    await screen.findByRole('table', { name: 'Jornadas' })
    await user.click(screen.getByRole('button', { name: 'Imprimir' }))
    expect(print).toHaveBeenCalledTimes(1)
  })

  it('sin jornadas en el período muestra el estado vacío con la explicación', async () => {
    mock.days = { ...DAYS, rows: [], totals: { sessions: 0, sellers: 0, visitCount: 0, clientCount: 0, locationsUpdated: 0, km: 0, fieldMinutes: 0, visitMinutes: 0, travelMinutes: 0, orderCount: 0, orderTotal: 0 } }
    wrap(VIEW)
    expect(await screen.findByText('No hay jornadas en el período')).toBeInTheDocument()
    expect(screen.getByText(/Las jornadas las abre el vendedor desde la app móvil/)).toBeInTheDocument()
  })

  it('el error del servidor sale tal cual (ya viene traducido)', async () => {
    mock.daysError = { status: 400, title: 'El período del informe puede ser de hasta 366 días.' }
    wrap(VIEW)
    expect(await screen.findByRole('alert')).toHaveTextContent('El período del informe puede ser de hasta 366 días.')
  })

  it('sin sales.analysis.view ni .manage no consulta el informe y lo explica', async () => {
    wrap(['sales.view'])
    expect(await screen.findByText(/Su usuario no tiene acceso al informe de la ruta del vendedor/)).toBeInTheDocument()
    expect(daysRequests()).toHaveLength(0)
  })

  it('con sales.analysis.manage (sin .view) también lo ve', async () => {
    wrap(['sales.analysis.manage'])
    expect(await screen.findByRole('table', { name: 'Jornadas' })).toBeInTheDocument()
  })

  it('la duración de cada visita lleva su origen (medida, estimada o ajustada a mano), los pedidos ligados, y las tarjetas y la jornada dicen las visitas con y sin venta', async () => {
    mock.days = { ...DAYS, totals: { ...DAYS.totals, visitsWithOrder: 1, visitsWithoutOrder: 2, avgVisitMinutes: 25 } }
    wrap(VIEW, '/analytics/sales?tab=field&session=s5')
    const kpis = await screen.findByRole('group', { name: 'Totales del período' })
    expect(within(kpis).getByRole('group', { name: 'Promedio por visita' })).toHaveTextContent('25 min')
    expect(within(kpis).getByRole('group', { name: 'Visitas con venta' })).toHaveTextContent('1')
    expect(within(kpis).getByRole('group', { name: 'Visitas sin venta' })).toHaveTextContent('2')
    const visits = await screen.findByRole('table', { name: 'Visitas de la jornada' })
    const v1 = within(visits).getByText('Farmacia Alfa').closest('tr')!
    expect(within(v1).getAllByText('Ajustada a mano').length).toBeGreaterThanOrEqual(1)
    expect(within(v1).getByText('OV-00012')).toBeInTheDocument()
    const v2 = within(visits).getByText('Colmado Beta').closest('tr')!
    expect(within(v2).getAllByText('Medida').length).toBeGreaterThanOrEqual(1)
    expect(within(v2).getAllByText('Sin venta').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('1 con venta · 1 sin venta')).toBeInTheDocument()
  })
})
