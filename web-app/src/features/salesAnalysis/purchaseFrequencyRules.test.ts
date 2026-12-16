// 2026-12-15 (requerimiento 14) — reglas puras de la frecuencia de compra: ventana (3, 6 o 12; 6 por omisión), textos del promedio y de los días desde la
// última compra en los dos idiomas, «ya le toca comprar», orden y búsqueda.
import { beforeAll, describe, expect, it } from 'vitest'
import { formatNumber } from '../../kernel/format'
import { t as translate, setLang } from '../../kernel/i18n/i18n'
import { DEFAULT_FREQUENCY_MONTHS, FREQUENCY_MONTHS, avgDaysLabel, avgSortValue, daysSinceLabel, isDue, matchesClient, parseMonths } from './purchaseFrequencyRules'

const t = (key: string, params?: Record<string, string | number>) => translate(key, params)
const num = (n: number, o?: Intl.NumberFormatOptions) => formatNumber(n, o)

beforeAll(() => setLang('es'))

describe('frecuencia de compra', () => {
  it('solo 3, 6 o 12 meses; cualquier otro valor es 6 (como el servidor)', () => {
    expect(FREQUENCY_MONTHS).toEqual([3, 6, 12])
    expect(DEFAULT_FREQUENCY_MONTHS).toBe(6)
    expect(parseMonths('3')).toBe(3)
    expect(parseMonths(12)).toBe(12)
    expect(parseMonths('5')).toBe(6)
    expect(parseMonths(null)).toBe(6)
  })

  it('el promedio entre compras o «Sin datos suficientes»', () => {
    expect(avgDaysLabel({ avgDaysBetween: 12.5, enoughData: true }, t, num)).toBe('Cada 12.5 días')
    expect(avgDaysLabel({ avgDaysBetween: null, enoughData: false }, t, num)).toBe('Sin datos suficientes')
    setLang('en')
    expect(avgDaysLabel({ avgDaysBetween: 30, enoughData: true }, t, num)).toBe('Every 30 days')
    expect(avgDaysLabel({ avgDaysBetween: null, enoughData: false }, t, num)).toBe('Not enough data')
    setLang('es')
  })

  it('los días desde la última compra', () => {
    expect(daysSinceLabel({ daysSinceLast: 0 }, t)).toBe('Hoy')
    expect(daysSinceLabel({ daysSinceLast: 1 }, t)).toBe('Hace 1 día')
    expect(daysSinceLabel({ daysSinceLast: 15 }, t)).toBe('Hace 15 días')
    expect(daysSinceLabel({ daysSinceLast: null }, t)).toBe('Nunca')
    setLang('en')
    expect(daysSinceLabel({ daysSinceLast: 15 }, t)).toBe('15 days ago')
    setLang('es')
  })

  it('ya le toca comprar cuando lleva más días sin comprar que su promedio', () => {
    expect(isDue({ avgDaysBetween: 12.5, enoughData: true, daysSinceLast: 14 })).toBe(true)
    expect(isDue({ avgDaysBetween: 12.5, enoughData: true, daysSinceLast: 13 })).toBe(false)
    expect(isDue({ avgDaysBetween: null, enoughData: false, daysSinceLast: 200 })).toBe(false)
    expect(avgSortValue({ avgDaysBetween: 9, enoughData: true })).toBe(9)
    expect(avgSortValue({ avgDaysBetween: null, enoughData: false })).toBeNull()
  })

  it('la búsqueda libre ignora acentos y mayúsculas', () => {
    expect(matchesClient('farmacia uno', { clientCode: 'C1', clientName: 'Farmacia Uño' })).toBe(true)
    expect(matchesClient('c1', { clientCode: 'C1', clientName: 'X' })).toBe(true)
    expect(matchesClient('zz', { clientCode: 'C1', clientName: 'X' })).toBe(false)
    expect(matchesClient('  ', { clientCode: 'C1', clientName: 'X' })).toBe(true)
  })
})
