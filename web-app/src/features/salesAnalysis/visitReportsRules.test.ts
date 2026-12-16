// 2026-12-15 (requerimiento 1) — reglas puras de «Informes de visitas»: período por omisión y sus avisos, tono y clave del estado, buscadores, los textos de
// una visita (horario, encargado, orden o razón, competencia, lo que falta) y el libro de Excel con las tres hojas de la plantilla.
import { describe, expect, it } from 'vitest'
import {
  competitionText,
  contactText,
  defaultVisitPeriod,
  matchesReport,
  matchesVisit,
  missingText,
  orderOrReason,
  statusKey,
  statusTone,
  timeRange,
  visitPeriodIssue,
  visitReportFileName,
  visitReportSheets,
  type VisitReportDay,
  type VisitReportVisit,
} from './visitReportsRules'

const t = (key: string, p?: Record<string, string | number>) => (p ? `${key}:${JSON.stringify(p)}` : key)

const VISIT = (over: Partial<VisitReportVisit> = {}): VisitReportVisit => ({
  day: {
    sessionPublicId: 's1', sessionMode: 'NOTRACK',
    visit: { seq: 1, visitPublicId: 'v1', clientPublicId: 'c1', clientCode: 'CL-1', clientName: 'Farmacia Metrópolis', arrivedAtUtc: '2026-12-15T13:05:00Z', leftAtUtc: '2026-12-15T13:40:00Z',
      leftEstimated: false, durationMinutes: 35, durationSource: 'MEASURED', orderCount: 1, orderTotal: 227.5, orderNumbers: ['OV-00012'], untracked: true, source: 'MANUAL',
      clientLocationUpdated: false } as never,
    frequency: null,
  },
  town: 'Carolina',
  form: { visitPublicId: 'v1', saved: true, actions: ['ORDER', 'OFFER'], contactRole: 'PHARMACY_COUNTER', contactName: 'Edamirie', noOrderReason: null, followUpDate: '2027-01-05',
    collectionAmount: null, note: 'Hablé con la licenciada', inventory: [], competitors: [], missing: [], pending: false, updatedAtUtc: null },
  actionLabels: ['Tomé orden', 'Presenté la oferta'],
  contactRoleLabel: 'Recetario',
  noOrderReasonLabel: null,
  inventoryText: 'M4, T25',
  competitorsCounter: ['QC'],
  competitorsFloor: ['Leader', 'U'],
  hasLinkedOrder: true,
  ...over,
})

describe('Informes de visitas: reglas', () => {
  it('el período por omisión son los últimos 7 días y avisa si está al revés o pasa de 93', () => {
    expect(defaultVisitPeriod('2026-12-15')).toEqual({ from: '2026-12-09', to: '2026-12-15' })
    expect(visitPeriodIssue({ from: '2026-12-15', to: '2026-12-01' })).toBe('order')
    expect(visitPeriodIssue({ from: '2026-09-01', to: '2026-12-15' })).toBe('tooLong')
    expect(visitPeriodIssue({ from: '2026-09-14', to: '2026-12-15' })).toBeNull()
  })

  it('el estado: sometido en verde, borrador en ámbar', () => {
    expect([statusTone('SUBMITTED'), statusTone('DRAFT'), statusTone(null)]).toEqual(['deliv', 'warn', 'warn'])
    expect([statusKey('SUBMITTED'), statusKey('DRAFT')]).toEqual(['submitted', 'draft'])
  })

  it('los buscadores no distinguen acentos ni mayúsculas', () => {
    expect(matchesReport('ANA', { userName: 'Ána Pérez', routeName: 'Norte', date: '2026-12-15', statusLabel: 'Sometido' })).toBe(true)
    expect(matchesReport('sur', { userName: 'Ana', routeName: 'Norte', date: '2026-12-15', statusLabel: 'Sometido' })).toBe(false)
    expect(matchesVisit('metropolis', VISIT())).toBe(true)
    expect(matchesVisit('licenciada', VISIT())).toBe(true)
    expect(matchesVisit('caguas', VISIT())).toBe(false)
  })

  it('los textos de una visita como la plantilla del cliente', () => {
    const v = VISIT()
    expect(contactText(v)).toBe('Edamirie · Recetario')
    expect(orderOrReason(v, (n) => `$${n.toFixed(2)}`)).toBe('OV-00012 · $227.50')
    expect(orderOrReason(VISIT({ day: { ...v.day!, visit: { ...v.day!.visit!, orderCount: 0, orderNumbers: [] } }, noOrderReasonLabel: 'Tiene inventario' }), String)).toBe('Tiene inventario')
    expect(competitionText(v, t)).toBe('visitReports.counter: QC · visitReports.floor: Leader, U')
    expect(timeRange(v, { time: (x) => (x ?? '').slice(11, 16) })).toBe('13:05 – 13:40')
    expect(missingText(VISIT({ form: { ...v.form!, missing: ['FORM'], pending: true } }), t)).toBe('visitReports.missing.FORM')
  })

  it('el libro trae las tres hojas con los datos del informe', () => {
    const day = {
      date: '2026-12-15', userId: 7, userName: 'Ana Pérez', status: 'SUBMITTED', statusLabel: 'Sometido', routeName: 'Norte', months: 6,
      summary: { visitCount: 1, visitsWithOrder: 1, visitsWithoutOrder: 0, orderCount: 1, orderTotal: 227.5, ordersWithoutVisit: 0, ordersWithoutVisitTotal: 0,
        salesByPayment: [{ key: '1|', label: 'COD cheque', orderCount: 1, total: 227.5 }], collections: 0, collectionAmount: 0, phoneCloses: 0, proposalsSent: 0,
        offersPresented: 1, infoSent: 0, followUps: 1, towns: ['Carolina'], visitMinutes: 35, avgVisitMinutes: 35, barriers: [], pendingVisits: 0 },
      visits: [VISIT()],
      orders: [{ orderPublicId: 'o1', number: 'OV-00012', clientPublicId: 'c1', clientName: 'Farmacia Metrópolis', town: 'Carolina', lines: [], productsText: 'Tirillas Prodigy',
        quantityText: '40', paymentLabel: 'COD cheque', mediumCode: null, mediumLabel: null, total: 227.5, visitPublicId: 'v1' }],
      pendingVisitIds: [], narrative: ['El lunes visité 1 cliente.'],
    } as unknown as VisitReportDay
    const sheets = visitReportSheets(day, t, { date: (v) => v ?? '', time: (v) => (v ?? '').slice(11, 16), money: (n) => `$${n}` })
    expect(sheets.map((s) => s.name)).toEqual(['visitReports.xlsx.sheetSummary', 'visitReports.xlsx.sheetOrders', 'visitReports.xlsx.sheetVisits'])
    expect(sheets[1].rows[3]).toEqual(['Farmacia Metrópolis', 'Carolina', 'Tirillas Prodigy', '40', 'COD cheque', { t: 'n', v: 227.5, z: '\\$#,##0.00' }, 'OV-00012', ''])
    const visitRow = sheets[2].rows[3]
    expect(visitRow[1]).toBe('Farmacia Metrópolis')
    expect(visitRow[5]).toBe('M4, T25')
    expect(visitRow[6]).toBe('OV-00012 · $227.5')
    expect(sheets[0].rows.some((r) => r[0] === 'El lunes visité 1 cliente.')).toBe(true)
    expect(visitReportFileName('2026-12-15', 'Ána Pérez', 'xlsx')).toBe('informe-visitas-2026-12-15-ana-perez.xlsx')
  })
})
