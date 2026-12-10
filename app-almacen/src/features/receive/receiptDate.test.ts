// Lote 269 — fecha de recepción en la pistola: días que se ofrecen (límite de la compañía o, con el permiso, 365), la fecha guardada que ya no vale vuelve
// a hoy y el sello que viaja en el recibo y la parte (receivedDate + capturedAtUtc).
jest.mock('../../kernel/db/kv', () => ({ getKv: jest.fn(), setKv: jest.fn() }))
import { backdateDaysOf, canBackdateFrom, daysBack, normalizeReceiptDate, offeredDays, receiptDateOptions, receiptDateStamp, shiftIsoDay } from './receiptDate'

const TODAY = '2026-12-10'

describe('receiptDate (pistola)', () => {
  it('días que se ofrecen: hoy y hasta N atrás; con el permiso hasta 365; N = 0 solo hoy', () => {
    expect(receiptDateOptions(TODAY, 3, false)).toEqual(['2026-12-10', '2026-12-09', '2026-12-08', '2026-12-07'])
    expect(receiptDateOptions(TODAY, 0, false)).toEqual([TODAY])
    expect(receiptDateOptions(TODAY, 3, true)).toHaveLength(366)
    expect(receiptDateOptions(TODAY, 3, true).at(-1)).toBe('2025-12-10')
    expect(offeredDays(7, false)).toBe(7)
  })

  it('el permiso solo cuenta si /me lo trajo', () => {
    expect(canBackdateFrom(['warehouse.receive', 'warehouse.receive_backdate'])).toBe(true)
    expect(canBackdateFrom(['warehouse.receive'])).toBe(false)
    expect(canBackdateFrom(null)).toBe(false)
  })

  it('días del ajuste: sin dato 7, negativo 0, tope 365', () => {
    expect(backdateDaysOf(undefined)).toBe(7)
    expect(backdateDaysOf(null)).toBe(7)
    expect(backdateDaysOf(-1)).toBe(0)
    expect(backdateDaysOf(0)).toBe(0)
    expect(backdateDaysOf(999)).toBe(365)
  })

  it('una fecha guardada futura, mal escrita o fuera de lo que se ofrece vuelve a hoy', () => {
    expect(normalizeReceiptDate('2026-12-09', TODAY, 7, false)).toBe('2026-12-09')
    expect(normalizeReceiptDate('2026-12-11', TODAY, 7, false)).toBe(TODAY)
    expect(normalizeReceiptDate('2026-11-01', TODAY, 7, false)).toBe(TODAY)
    expect(normalizeReceiptDate('2026-11-01', TODAY, 7, true)).toBe('2026-11-01')
    expect(normalizeReceiptDate('ayer', TODAY, 7, false)).toBe(TODAY)
    expect(normalizeReceiptDate(null, TODAY, 7, false)).toBe(TODAY)
  })

  it('sello del recibo: la fecha elegida (o hoy) y el instante de la captura', () => {
    const now = new Date('2026-12-10T15:00:00.000Z')
    expect(receiptDateStamp('2026-12-09', TODAY, now)).toEqual({ receivedDate: '2026-12-09', capturedAtUtc: '2026-12-10T15:00:00.000Z' })
    expect(receiptDateStamp(null, TODAY, now).receivedDate).toBe(TODAY)
  })

  it('cuenta de días y suma de días', () => {
    expect(daysBack('2026-12-08', TODAY)).toBe(2)
    expect(daysBack(TODAY, TODAY)).toBe(0)
    expect(shiftIsoDay('2026-03-01', -1)).toBe('2026-02-28')
  })
})
