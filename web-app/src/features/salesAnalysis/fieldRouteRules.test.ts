// Lote 256 — reglas puras de «Ruta del vendedor» y su libro de Excel: período (atajos y límites del servidor), formato de minutos, km y metros, valores
// de orden, cobertura, pines del plano y las tres hojas del Excel con sus fórmulas.
import * as XLSX from 'xlsx'
import { beforeAll, describe, expect, it } from 'vitest'
import { formatNumber } from '../../kernel/format'
import { t as translate, setLang } from '../../kernel/i18n/i18n'
import { presetRange } from '../../kernel/ui/datePresets'
import { buildFieldWorkbook, fieldSheets } from './fieldRouteExcel'
import {
  FIELD_PRESETS,
  coverageLevel,
  defaultFieldPeriod,
  durationSourceKey,
  endReasonKey,
  endSortValue,
  formatKm,
  formatMeters,
  formatMinutes,
  kmSortValue,
  minutesToHours,
  isUntracked,
  modeKey,
  notVisitedRows,
  pathPoints,
  periodDays,
  periodIssue,
  sortDayRows,
  sourceKey,
  visitStops,
  type FieldCoverage,
  type FieldDayRow,
  type FieldDays,
  type FieldSessionReport,
} from './fieldRouteRules'

const t = (key: string, params?: Record<string, string | number>) => translate(key, params)
const num = (n: number, o?: Intl.NumberFormatOptions) => formatNumber(n, o)
const CTX = { today: '2026-12-06', weekStartDay: 0 as const } // domingo

beforeAll(() => setLang('es'))

describe('período del informe', () => {
  it('los atajos son Hoy, Ayer, Últimos 7 días, Esta semana, Este mes, Mes pasado y Personalizado (sin «Todas las fechas»)', () => {
    expect(FIELD_PRESETS).toEqual(['today', 'yesterday', 'last7', 'thisWeek', 'thisMonth', 'lastMonth', 'custom'])
    expect(FIELD_PRESETS).not.toContain('all')
    expect(presetRange('yesterday', CTX)).toEqual({ from: '2026-12-05', to: '2026-12-05' })
    expect(presetRange('thisWeek', CTX)).toEqual({ from: '2026-12-06', to: '2026-12-12' })
    expect(presetRange('thisMonth', CTX)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('por omisión son los últimos 7 días hasta hoy (lo mismo que el servidor sin fechas)', () => {
    expect(defaultFieldPeriod(CTX)).toEqual({ from: '2026-11-30', to: '2026-12-06' })
  })

  it('días contando los dos extremos y los mismos límites que el servidor: falta fecha, desde > hasta, más de 366 días', () => {
    expect(periodDays('2026-12-06', '2026-12-06')).toBe(1)
    expect(periodDays('2026-01-01', '2026-12-31')).toBe(365)
    expect(periodIssue({ from: '2026-12-01', to: '2026-12-06' })).toBeNull()
    expect(periodIssue({ from: '', to: '2026-12-06' })).toBe('missing')
    expect(periodIssue({ from: '2026-12-07', to: '2026-12-06' })).toBe('order')
    expect(periodIssue({ from: '2025-12-06', to: '2026-12-06' })).toBeNull() // 366 días
    expect(periodIssue({ from: '2025-12-05', to: '2026-12-06' })).toBe('tooLong')
    // los textos son los del servidor (SalesFieldRules)
    expect(t('salesAnalysis.field.periodIssue.order')).toBe('La fecha «desde» no puede ser posterior a «hasta».')
    expect(t('salesAnalysis.field.periodIssue.tooLong')).toBe('El período del informe puede ser de hasta 366 días.')
  })
})

describe('formatos', () => {
  it('minutos: «45 min», «1 h 05 min», «12 h 00 min»; null = «—»; negativos a 0', () => {
    expect(formatMinutes(0, t)).toBe('0 min')
    expect(formatMinutes(45, t)).toBe('45 min')
    expect(formatMinutes(65, t)).toBe('1 h 05 min')
    expect(formatMinutes(720, t)).toBe('12 h 00 min')
    expect(formatMinutes(59.6, t)).toBe('1 h 00 min')
    expect(formatMinutes(null, t)).toBe('—')
    expect(formatMinutes(-3, t)).toBe('0 min')
    expect(minutesToHours(125)).toBe(2.1)
    setLang('en')
    expect(formatMinutes(65, t)).toBe('1h 05m')
    setLang('es')
  })

  it('km con un decimal y separadores de la compañía; metros hasta 999 y luego km', () => {
    expect(formatKm(12.345, num, t)).toBe('12.3 km')
    expect(formatKm(1234.5, num, t)).toBe('1,234.5 km')
    expect(formatKm(0, num, t)).toBe('0.0 km')
    expect(formatKm(null, num, t)).toBe('—')
    expect(formatMeters(35, num, t)).toBe('35 m')
    expect(formatMeters(999.4, num, t)).toBe('999 m')
    expect(formatMeters(1250, num, t)).toBe('1.3 km')
    expect(formatMeters(undefined, num, t)).toBe('—')
  })

  it('modo, origen y motivo de cierre a su clave (sin distinguir mayúsculas)', () => {
    expect(modeKey('TRACK')).toBe('track')
    expect(modeKey('checkin')).toBe('checkin')
    expect(modeKey('X')).toBeNull()
    expect(sourceKey('MANUAL')).toBe('manual')
    expect(sourceKey('suggested')).toBe('suggested')
    expect(sourceKey(null)).toBeNull()
    expect(endReasonKey('AUTO_CLOSED')).toBe('autoClosed')
    expect(endReasonKey('USER')).toBe('user')
    expect(endReasonKey(null)).toBeNull()
    expect(t('salesAnalysis.field.mode.track')).toBe('Persígueme')
    expect(t('salesAnalysis.field.mode.checkin')).toBe('Solo llegadas')
  })
})

const ROW = (over: Partial<FieldDayRow>): FieldDayRow => ({
  sessionPublicId: 's1',
  date: '2026-12-06',
  userId: 7,
  userName: 'Ana',
  mode: 'TRACK',
  startedAtUtc: '2026-12-06T12:00:00',
  endedAtUtc: '2026-12-06T16:00:00',
  isOpen: false,
  visitCount: 3,
  clientCount: 3,
  locationsUpdated: 1,
  km: 12.5,
  kmEstimated: false,
  fieldMinutes: 240,
  visitMinutes: 90,
  travelMinutes: 150,
  hasEstimatedVisits: true,
  orderCount: 1,
  orderTotal: 107.5,
  ...over,
})

describe('orden', () => {
  it('«Fin»: una jornada abierta va después de las cerradas; km vacíos son null (la tabla los deja al final)', () => {
    const open = ROW({ isOpen: true, endedAtUtc: null })
    const closed = ROW({})
    expect(endSortValue(open) > endSortValue(closed)).toBe(true)
    expect(endSortValue(closed)).toBe('2026-12-06T16:00:00')
    expect(kmSortValue(ROW({ km: null }))).toBeNull()
    expect(kmSortValue(ROW({ km: 3 }))).toBe(3)
  })

  it('las jornadas como el servidor: más nuevas primero, empate por vendedor', () => {
    const rows = [ROW({ sessionPublicId: 'a', startedAtUtc: '2026-12-05T12:00:00' }), ROW({ sessionPublicId: 'b', userName: 'Zoe' }), ROW({ sessionPublicId: 'c', userName: 'Beto' })]
    expect(sortDayRows(rows).map((r) => r.sessionPublicId)).toEqual(['c', 'b', 'a'])
  })
})

const COVERAGE: FieldCoverage = {
  from: '2026-11-30',
  to: '2026-12-06',
  sellers: [
    { userId: 8, userName: 'Zoe', assignedClients: 2, visitedClients: 1, missingClients: 1, coveragePct: 50, otherClientsVisited: 0, notVisited: [{ clientPublicId: 'z1', code: 'C-9', name: 'Colmado Zeta', lastVisitAtUtc: null, hasLocation: false }] },
    {
      userId: 7,
      userName: 'Ana',
      assignedClients: 4,
      visitedClients: 2,
      missingClients: 2,
      coveragePct: 50,
      otherClientsVisited: 1,
      notVisited: [
        { clientPublicId: 'b', code: 'C-2', name: 'Farmacia Beta', lastVisitAtUtc: '2026-11-20T15:00:00', hasLocation: true },
        { clientPublicId: 'a', code: 'C-1', name: 'Farmacia Alfa', lastVisitAtUtc: null, hasLocation: false },
      ],
    },
  ],
  totals: { assignedClients: 6, visitedClients: 3, missingClients: 3, coveragePct: 50 },
}

describe('cobertura', () => {
  it('nivel del porcentaje del servidor (0–100): ≥ 80 verde, ≥ 50 ámbar, menos rojo; sin asignados = none', () => {
    expect(coverageLevel(100)).toBe('good')
    expect(coverageLevel(80)).toBe('good')
    expect(coverageLevel(79.9)).toBe('mid')
    expect(coverageLevel(50)).toBe('mid')
    expect(coverageLevel(10)).toBe('low')
    expect(coverageLevel(null)).toBe('none')
  })

  it('lista plana de no visitados: por vendedor, los nunca visitados primero', () => {
    expect(notVisitedRows(COVERAGE).map((r) => `${r.userName}:${r.code}`)).toEqual(['Ana:C-1', 'Ana:C-2', 'Zoe:C-9'])
    expect(notVisitedRows(null)).toEqual([])
  })
})

const SESSION: FieldSessionReport = {
  header: ROW({}),
  visits: [
    { seq: 2, visitPublicId: 'v2', clientCode: 'C-2', clientName: 'Farmacia Beta', arrivedAtUtc: '2026-12-06T13:00:00', leftAtUtc: '2026-12-06T13:20:00', leftEstimated: true, durationMinutes: 20, distanceToClientM: null, source: 'SUGGESTED', clientLocationUpdated: false, latitude: 18.45, longitude: -66.08, kmFromPrevious: 1.2, minutesFromPrevious: 12, orderCount: 0, orderTotal: 0, note: null },
    { seq: 1, visitPublicId: 'v1', clientCode: 'C-1', clientName: 'Farmacia Alfa', chainName: 'Cadena Uno', salesRouteName: 'Norte', arrivedAtUtc: '2026-12-06T12:10:00', leftAtUtc: null, leftEstimated: false, durationMinutes: null, distanceToClientM: 35, source: 'MANUAL', clientLocationUpdated: true, latitude: 18.46, longitude: -66.1, kmFromPrevious: 0.4, minutesFromPrevious: 10, orderCount: 1, orderTotal: 107.5, note: 'Pidió catálogo' },
  ],
  path: [{ lat: 18.46, lng: -66.1, capturedAtUtc: '2026-12-06T12:00:00' }, { lat: 18.45, lng: -66.08, capturedAtUtc: '2026-12-06T12:50:00' }],
  pathPointCount: 2,
  pathReduced: false,
}

describe('plano', () => {
  it('las visitas son pines numerados en orden de llegada con su nombre accesible; el camino en puntos', () => {
    const stops = visitStops(SESSION.visits ?? [], (v) => `Visita ${v.seq} · ${v.clientName}`)
    expect(stops.map((s) => s.seq)).toEqual([1, 2])
    expect(stops[0]).toMatchObject({ id: 'v1', label: 'Visita 1 · Farmacia Alfa', short: 'C-1', point: { lat: 18.46, lng: -66.1 } })
    expect(pathPoints(SESSION.path)).toEqual([{ lat: 18.46, lng: -66.1 }, { lat: 18.45, lng: -66.08 }])
    expect(pathPoints(null)).toEqual([])
  })

  it('las visitas sin rastreo (sin coordenadas) no van al plano; el modo NOTRACK tiene su clave', () => {
    const untracked = { ...(SESSION.visits ?? [])[0], seq: 3, visitPublicId: 'v3', latitude: null, longitude: null, untracked: true }
    expect(isUntracked(untracked)).toBe(true)
    expect(isUntracked((SESSION.visits ?? [])[0])).toBe(false)
    expect(isUntracked({ latitude: 18.4, longitude: null })).toBe(true)
    const stops = visitStops([...(SESSION.visits ?? []), untracked], (v) => `Visita ${v.seq}`)
    expect(stops.map((s) => s.id)).toEqual(['v1', 'v2'])
    expect(modeKey('NOTRACK')).toBe('notrack')
  })
})

describe('Excel de la ruta del vendedor', () => {
  const DAYS: FieldDays = {
    from: '2026-11-30',
    to: '2026-12-06',
    rows: [ROW({}), ROW({ sessionPublicId: 's2', mode: 'CHECKIN', isOpen: true, endedAtUtc: null, km: null, visitCount: 0, clientCount: 0, locationsUpdated: 0, fieldMinutes: 30, visitMinutes: 0, travelMinutes: 30, hasEstimatedVisits: false, orderCount: 0, orderTotal: 0 })],
    totals: { sessions: 2, sellers: 1, visitCount: 3, clientCount: 3, locationsUpdated: 1, km: 12.5, fieldMinutes: 270, visitMinutes: 90, travelMinutes: 180, orderCount: 1, orderTotal: 107.5 },
    sellers: [{ userId: 7, name: 'Ana' }],
  }
  const fmt = { date: (v: string | null | undefined) => (v ?? '').slice(0, 10), time: (v: string | null | undefined) => (v ?? '').slice(11, 16) }

  it('tres hojas: Jornadas (con fórmulas de totales), Visitas del período y Cobertura (con los no visitados)', () => {
    const sheets = fieldSheets({ days: DAYS, sessions: [SESSION], coverage: COVERAGE, t, fmt })
    expect(sheets.map((s) => s.name)).toEqual(['Jornadas', 'Visitas del período', 'Cobertura'])
    const [days, visits, cov] = sheets
    expect(days.rows[3]).toContain('Km recorridos')
    expect(days.rows[4]).toEqual(expect.arrayContaining(['2026-12-06', 'Ana', 'Persígueme', 'Cerrada']))
    expect(days.rows[5]).toEqual(expect.arrayContaining(['Solo llegadas', 'Abierta']))
    const total = days.rows[6]
    expect(total[0]).toBe('Total')
    expect(total[7]).toMatchObject({ f: 'SUM(H5:H6)', v: 3 })
    expect(total[17]).toMatchObject({ f: 'SUM(R5:R6)', v: 107.5 })
    // visitas: solo las de la jornada con detalle, en el orden del servidor, con sus datos
    expect(visits.rows.length).toBe(4 + 2)
    expect(visits.rows[4]).toEqual(expect.arrayContaining(['Farmacia Beta', 'Sugerida', 'No']))
    expect(visits.rows[5]).toEqual(expect.arrayContaining(['C-1', 'Farmacia Alfa', 'Cadena Uno', 'Norte', 'Manual', 'Sí', 'Pidió catálogo']))
    // cobertura: porcentaje como fracción con fórmula; no visitados con «Nunca»
    const ana = cov.rows[4]
    expect(ana[0]).toBe('Zoe')
    expect(ana[4]).toMatchObject({ f: 'IF(B5>0,C5/B5,"")', v: 0.5 })
    expect(cov.rows.some((r) => r[0] === 'Ana' && r[2] === 'Farmacia Alfa' && r[3] === 'Nunca')).toBe(true)
  })

  it('arma el libro de SheetJS con las tres hojas', () => {
    const wb = buildFieldWorkbook(XLSX, { days: DAYS, sessions: [SESSION], coverage: COVERAGE, t, fmt })
    expect(wb.SheetNames).toEqual(['Jornadas', 'Visitas del período', 'Cobertura'])
    expect(wb.Sheets['Jornadas'].H7).toMatchObject({ f: 'SUM(H5:H6)' })
  })

  it('sin jornadas ni cobertura deja avisos en vez de hojas vacías', () => {
    const sheets = fieldSheets({ days: { ...DAYS, rows: [], totals: {} }, sessions: [], coverage: null, t, fmt })
    expect(sheets[1].rows.flat()).toContain('No hay visitas en el período.')
    expect(sheets[2].rows.flat()).toContain('Ningún vendedor tiene clientes asignados ni visitas en el período.')
  })
})

describe('duración de la visita y visitas con y sin venta (2026-12-15, requerimiento 12)', () => {
  it('el origen de la duración tiene su clave y su etiqueta en los dos idiomas', () => {
    expect(durationSourceKey('MEASURED')).toBe('measured')
    expect(durationSourceKey('estimated')).toBe('estimated')
    expect(durationSourceKey('MANUAL')).toBe('manual')
    expect(durationSourceKey('GPS')).toBeNull()
    expect(durationSourceKey(null)).toBeNull()
    expect(t('salesAnalysis.field.durationSource.manual')).toBe('Ajustada a mano')
    setLang('en')
    expect(t('salesAnalysis.field.durationSource.manual')).toBe('Adjusted by hand')
    setLang('es')
  })

  it('el Excel lleva el origen de la duración y los pedidos de cada visita, y las visitas con y sin venta de cada jornada', () => {
    const fmt = { date: (v: string | null | undefined) => (v ?? '').slice(0, 10), time: (v: string | null | undefined) => (v ?? '').slice(11, 16) }
    const row = ROW({ visitsWithOrder: 1, visitsWithoutOrder: 1, avgVisitMinutes: 20 })
    const days: FieldDays = { from: '2026-12-06', to: '2026-12-06', rows: [row], totals: { visitCount: 2, visitsWithOrder: 1, visitsWithoutOrder: 1, avgVisitMinutes: 20 }, sellers: [] }
    const session: FieldSessionReport = {
      ...SESSION,
      header: row,
      visits: [{ ...(SESSION.visits ?? [])[1], seq: 1, durationMinutes: 30, durationSource: 'MANUAL', orderNumbers: ['OV-00012'] }],
    }
    const [j, v] = fieldSheets({ days, sessions: [session], coverage: null, t, fmt })
    expect(j.rows[3].slice(-3)).toEqual(['Visitas con venta', 'Visitas sin venta', 'Min promedio por visita'])
    expect(j.rows[4].slice(-3).map((c) => (typeof c === 'object' && c ? (c as { v: unknown }).v : c))).toEqual([1, 1, 20])
    expect(j.rows[5][18]).toMatchObject({ f: 'SUM(S5:S5)', v: 1 })
    expect(v.rows[3]).toEqual(expect.arrayContaining(['Origen de la duración', 'Pedidos']))
    expect(v.rows[4]).toEqual(expect.arrayContaining(['Ajustada a mano', 'OV-00012']))
  })
})
