// Lote 257 — reglas puras de la morosidad: filtros y su consulta, vencido mínimo con el separador de la compañía, clic en un grupo, estado de la foto, antigüedad,
// claves de los códigos del servidor, el formulario multipart de la importación, el 409 large_change, la huella de la simulación y el libro de Excel.
import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { buildArWorkbook } from './receivablesExcel'
import {
  DEFAULT_AR_FILTERS,
  agingParts,
  agingTotal,
  arFiltersDirty,
  arQuery,
  canConfirm,
  collectionKey,
  conflictKey,
  decisionKey,
  groupFilter,
  groupLabel,
  guardModeKey,
  importFormData,
  isArGroup,
  itemTypeKey,
  largeChangeOf,
  minOverdueIssue,
  originKey,
  parseMinOverdue,
  pendingReasonKey,
  simulationKey,
  snapshotState,
  sortBatches,
  toConfirmNumbers,
  type ArBatch,
  type ArImportReport,
  type ArReport,
  type ClientReceivable,
} from './receivablesRules'

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}${JSON.stringify(p)}` : k)

describe('filtros y consulta', () => {
  it('consulta sin vacíos; ruta/representante 0 = «sin»; mínimo con el separador de la compañía', () => {
    expect(arQuery(DEFAULT_AR_FILTERS)).toEqual({ groupBy: 'CLIENT' })
    expect(arQuery({ ...DEFAULT_AR_FILTERS, groupBy: 'ROUTE', routeId: '0', repId: '5', chainPublicId: 'ch', clientPublicId: 'c', onlyOverdue: true, minOverdue: '1,250.50' })).toEqual({
      groupBy: 'ROUTE', routeId: 0, repId: 5, chainPublicId: 'ch', clientPublicId: 'c', onlyOverdue: true, minOverdue: 1250.5,
    })
    expect(arQuery({ ...DEFAULT_AR_FILTERS, minOverdue: '1.250,50' }, ',').minOverdue).toBe(1250.5)
    expect(arQuery({ ...DEFAULT_AR_FILTERS, minOverdue: 'abc' }).minOverdue).toBeUndefined()
    expect(arQuery({ ...DEFAULT_AR_FILTERS, minOverdue: '-3' }).minOverdue).toBeUndefined()
  })

  it('vencido mínimo: vacío, inválido, negativo', () => {
    expect(parseMinOverdue('')).toBeNull()
    expect(parseMinOverdue(' $100 ')).toBe(100)
    expect(Number.isNaN(parseMinOverdue('1o0'))).toBe(true)
    expect(minOverdueIssue('')).toBeNull()
    expect(minOverdueIssue('x')).toBe('invalid')
    expect(minOverdueIssue('-1')).toBe('negative')
    expect(minOverdueIssue('25.5')).toBeNull()
  })

  it('filtros cambiados y agrupación válida', () => {
    expect(arFiltersDirty(DEFAULT_AR_FILTERS)).toBe(false)
    expect(arFiltersDirty({ ...DEFAULT_AR_FILTERS, groupBy: 'REP' })).toBe(false)
    expect(arFiltersDirty({ ...DEFAULT_AR_FILTERS, onlyOverdue: true })).toBe(true)
    expect(isArGroup('CHAIN')).toBe(true)
    expect(isArGroup('CITY')).toBe(false)
  })

  it('clic en un grupo: ruta/representante (NONE = 0), cadena por PublicId; sin cadena y por cliente no filtran', () => {
    expect(groupFilter('ROUTE', '3')).toEqual({ routeId: '3' })
    expect(groupFilter('ROUTE', 'NONE')).toEqual({ routeId: '0' })
    expect(groupFilter('REP', 'NONE')).toEqual({ repId: '0' })
    expect(groupFilter('CHAIN', 'abc')).toEqual({ chainPublicId: 'abc' })
    expect(groupFilter('CHAIN', 'NONE')).toBeNull()
    expect(groupFilter('CLIENT', 'x')).toBeNull()
    expect(groupLabel('ROUTE', { key: 'NONE' }, t)).toBe('salesAnalysis.ar.noGroup.ROUTE')
    expect(groupLabel('ROUTE', { key: '3', label: 'Norte' }, t)).toBe('Norte')
  })
})

describe('foto y antigüedad', () => {
  it('estado de la foto', () => {
    expect(snapshotState(undefined)).toBe('none')
    expect(snapshotState({ hasData: false })).toBe('none')
    expect(snapshotState({ hasData: true, stale: true })).toBe('stale')
    expect(snapshotState({ hasData: true, stale: false })).toBe('fresh')
  })

  it('franjas con su fracción; sin saldo todo en cero; los negativos no cuentan', () => {
    const parts = agingParts({ current: 100, days1To30: 100, days31To60: 0, days61To90: 200, over90: -5 })
    expect(parts.map((p) => p.key)).toEqual(['current', 'days1To30', 'days31To60', 'days61To90', 'over90'])
    expect(parts.map((p) => p.share)).toEqual([0.25, 0.25, 0, 0.5, 0])
    expect(agingTotal({ current: 100, days1To30: 100, days31To60: 0, days61To90: 200, over90: -5 })).toBe(400)
    expect(agingParts(null).every((p) => p.amount === 0 && p.share === 0)).toBe(true)
  })
})

describe('códigos del servidor', () => {
  it('decisión, modo, origen, tipo, motivo, estado y conflicto', () => {
    expect(decisionKey('BLOCK')).toBe('block')
    expect(decisionKey('warn')).toBe('warn')
    expect(decisionKey(undefined)).toBe('none')
    expect(['OFF', 'WARN', 'BLOCK', 'INHERIT', 'NEVER', 'X'].map(guardModeKey)).toEqual(['off', 'warn', 'block', 'inherit', 'never', null])
    expect(['MATCHED', 'EXTERNAL', 'UNMATCHED', ''].map(originKey)).toEqual(['matched', 'external', 'unmatched', null])
    expect(['INVOICE', 'PAYMENT', 'CREDIT_MEMO', 'OTHER', null].map(itemTypeKey)).toEqual(['invoice', 'payment', 'creditMemo', 'other', null])
    expect(['TO_CONFIRM', 'NOT_EXPORTED', 'AFTER_CUTOFF', 'Z'].map(pendingReasonKey)).toEqual(['toConfirm', 'notExported', 'afterCutoff', null])
    expect(['OPEN', 'PAID_QB', 'TO_CONFIRM', null].map(collectionKey)).toEqual(['open', 'paidQb', 'toConfirm', 'none'])
    expect(['PAID_IN_TEIKEM', 'CONFIRMED_PAID', 'VOID_IN_TEIKEM', ''].map(conflictKey)).toEqual(['paidInTeikem', 'confirmedPaid', 'voidInTeikem', null])
  })
})

describe('importar', () => {
  class Rec {
    entries: [string, unknown, string?][] = []
    append(k: string, v: unknown, name?: string) {
      this.entries.push(name ? [k, v, name] : [k, v])
    }
  }

  it('el formulario: archivo, corte, dryRun y un campo por número marcado; «todas» manda solo la bandera', () => {
    const orig = globalThis.FormData
    globalThis.FormData = Rec as unknown as typeof FormData
    try {
      const file = new Blob(['x'])
      const a = importFormData({ file, fileName: 'r.csv', cutoffDate: '2026-12-01', dryRun: false, confirmLargeChange: true, markToConfirmAsPaid: ['F-1', 'F-2'] }) as unknown as Rec
      expect(a.entries).toEqual([['file', file, 'r.csv'], ['cutoffDate', '2026-12-01'], ['dryRun', 'false'], ['confirmLargeChange', 'true'], ['markToConfirmAsPaid', 'F-1'], ['markToConfirmAsPaid', 'F-2']])
      const b = importFormData({ file, cutoffDate: '', dryRun: true, markAll: true, markToConfirmAsPaid: ['F-1'] }) as unknown as Rec
      expect(b.entries).toEqual([['file', file], ['dryRun', 'true'], ['markAllToConfirmAsPaid', 'true']])
    } finally {
      globalThis.FormData = orig
    }
  })

  it('409 large_change: conteos de errors; otro error = null', () => {
    expect(largeChangeOf({ status: 409, code: 'large_change', errors: { leavingOpen: ['25'], previouslyOpen: ['60'] } })).toEqual({ leavingOpen: 25, previouslyOpen: 60 })
    expect(largeChangeOf({ status: 409, code: 'large_change', errors: { LeavingOpen: ['3'] } })).toEqual({ leavingOpen: 3, previouslyOpen: 0 })
    expect(largeChangeOf({ status: 409, code: 'conflict', errors: {} })).toBeNull()
    expect(largeChangeOf(null)).toBeNull()
  })

  it('números por confirmar sin repetir; confirmar solo tras simular lo mismo', () => {
    const r = { dryRun: true, toConfirm: [{ invoiceNumber: 'A' }, { invoiceNumber: 'B' }, { invoiceNumber: 'A' }, {}] } as ArImportReport
    expect(toConfirmNumbers(r)).toEqual(['A', 'B'])
    const key = simulationKey({ name: 'r.csv', size: 10, lastModified: 1 }, '')
    expect(key).toBe('r.csv|10|1|')
    expect(simulationKey(null, '2026-12-01')).toBe('')
    expect(canConfirm(r, key, key)).toBe(true)
    expect(canConfirm(r, key, simulationKey({ name: 'r.csv', size: 10, lastModified: 1 }, '2026-12-01'))).toBe(false)
    expect(canConfirm({ ...r, dryRun: false }, key, key)).toBe(false)
  })

  it('lotes: el vigente primero y luego el más reciente', () => {
    const rows = [
      { publicId: 'a', isCurrent: false, importedAtUtc: '2026-11-01T00:00:00' },
      { publicId: 'b', isCurrent: false, importedAtUtc: '2026-11-20T00:00:00' },
      { publicId: 'c', isCurrent: true, importedAtUtc: '2026-11-10T00:00:00' },
    ] as ArBatch[]
    expect(sortBatches(rows).map((r) => r.publicId)).toEqual(['c', 'b', 'a'])
  })
})

describe('Excel de la morosidad', () => {
  const report = {
    snapshot: { hasData: true, cutoffDate: '2026-12-01', stale: true, maxStaleDays: 7 },
    today: '2026-12-08',
    groupBy: 'ROUTE',
    groups: [{ key: '3', label: 'Norte', clientCount: 1, overdueClientCount: 1, openTotal: 450, notYetDue: 100, overdue: 350, aging: { current: 100, days1To30: 50, days31To60: 0, days61To90: 300, over90: 0 }, credits: 20, netBalance: 430, oldestOverdueDays: 75 }],
    clients: [{ clientPublicId: 'ca', clientCode: 'CL-1', clientName: 'Farmacia Alfa', routeName: 'Norte', invoiceCount: 2, openTotal: 450, notYetDue: 100, overdue: 350, aging: { current: 100, days1To30: 50, days31To60: 0, days61To90: 300, over90: 0 }, credits: 20, netBalance: 430, oldestOverdueDays: 75, overdueCounted: 330, effectiveMode: 'BLOCK', decision: 'BLOCK' }],
    totals: { clientCount: 1, overdueClientCount: 1, openTotal: 450, notYetDue: 100, overdue: 350, aging: { current: 100, days1To30: 50, days31To60: 0, days61To90: 300, over90: 0 }, credits: 20, netBalance: 430, toConfirmCount: 0, notInQuickBooksCount: 0 },
  } as ArReport
  const detail = {
    clientPublicId: 'ca', clientCode: 'CL-1', clientName: 'Farmacia Alfa',
    invoices: [
      { docNumber: 'FAC-1', itemType: 'INVOICE', docDate: '2026-11-20', dueDate: '2026-12-20', dueDateQuickBooks: '2026-12-15', dueDateTeikem: '2026-12-20', dueDateDiff: true, daysOverdue: 0, openBalance: 100, origin: 'MATCHED' },
      { docNumber: '2025-9101', itemType: 'INVOICE', docDate: '2026-08-25', dueDate: '2026-09-24', dueDateDiff: false, daysOverdue: 75, openBalance: 350, origin: 'EXTERNAL', terms: 'Net 30' },
    ],
    creditItems: [{ itemType: 'CREDIT_MEMO', docNumber: 'CM-1', docDate: '2026-11-28', amount: 20 }],
  } as ClientReceivable

  it('hojas con encabezado, fórmulas con su valor y grupos cuando no es por cliente', () => {
    const wb = buildArWorkbook(XLSX, { report, details: [detail], pending: { toConfirm: [], unmatched: [{ nameRaw: 'FANTASMA', items: 1, amount: 75.5, oldestDate: '2026-08-30' }], notInQuickBooks: [] }, filters: 'Filtros: Ruta Norte', t, fmt: { date: (v) => v ?? '' } })
    expect(wb.SheetNames).toEqual(['salesAnalysis.ar.xlsx.sheetSummary', 'salesAnalysis.ar.xlsx.sheetGroups', 'salesAnalysis.ar.xlsx.sheetClients', 'salesAnalysis.ar.xlsx.sheetInvoices', 'salesAnalysis.ar.xlsx.sheetCredits', 'salesAnalysis.ar.xlsx.sheetPending'].map((s) => s.slice(0, 31)))
    const summary = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 })
    expect(summary[1]).toEqual(['salesAnalysis.ar.xlsx.cutoff{"date":"2026-12-01"}'])
    expect(summary[2]).toEqual(['Filtros: Ruta Norte'])
    expect(summary[3][0]).toContain('salesAnalysis.ar.snapshot.stale')
    const ws = wb.Sheets[wb.SheetNames[0]]
    const net = Object.values(ws).find((c) => typeof c === 'object' && c && 'f' in c && String((c as { f: string }).f).includes('-B')) as { f: string; v: number }
    expect(net.v).toBe(430)
    const clients = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[2]], { header: 1 })
    expect(clients.some((r) => r.includes('Farmacia Alfa') && r.includes(330))).toBe(true)
    const invoices = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[3]], { header: 1 })
    expect(invoices.some((r) => r.includes('FAC-1') && r.includes('salesAnalysis.ar.xlsx.yes') && r.includes('salesAnalysis.ar.origin.matched'))).toBe(true)
    expect(invoices.at(-1)).toContain(450)
    const pending = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[5]], { header: 1 })
    expect(pending.some((r) => r.includes('FANTASMA'))).toBe(true)
  })

  it('por cliente no hay hoja de grupos; sin filas lo dice', () => {
    const wb = buildArWorkbook(XLSX, { report: { ...report, groupBy: 'CLIENT', clients: [] }, details: [], pending: null, filters: '', t, fmt: { date: (v) => v ?? '' } })
    expect(wb.SheetNames).toHaveLength(5)
    const clients = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[1]], { header: 1 })
    expect(clients.at(-1)).toEqual(['salesAnalysis.ar.xlsx.noRows'])
    const summary = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 })
    expect(summary[2]).toEqual(['salesAnalysis.ar.xlsx.noFilters'])
  })
})
