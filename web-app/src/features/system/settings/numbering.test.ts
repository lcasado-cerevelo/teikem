// Lote 251 — lógica pura de Ajustes → Numeración: agrupar por módulo, borradores, «Siguiente número» solo hacia arriba y la ayuda de los comodines.
import { describe, expect, it } from 'vitest'
import { countsPerClient, draftOf, groupDocuments, isDirty, isResetPeriod, nextValueProblem, usesClientWildcard, wildcardHelp, type TenantNumberingDto } from './numbering'
import { settingsTabFromParam } from './settingsTabs'

const doc = (kind: string, group: string, pattern = 'X-#####', resetPeriod = 'NEVER'): TenantNumberingDto => ({ kind, group, pattern, resetPeriod, name: kind })

describe('Numeración (lógica pura)', () => {
  it('agrupa en el orden en que llegan del servidor', () => {
    const groups = groupDocuments([doc('PURCHASE', 'PURCHASING'), doc('RECEIPT', 'WAREHOUSE'), doc('ASN', 'PURCHASING'), doc('CYCLECOUNT', 'WAREHOUSE'), doc('X', 'NUEVO')])
    expect(groups.map((g) => g.group)).toEqual(['PURCHASING', 'WAREHOUSE', 'NUEVO'])
    expect(groups[0].items.map((d) => d.kind)).toEqual(['PURCHASE', 'ASN'])
    expect(groupDocuments([])).toEqual([])
  })

  it('un borrador cambia si el patrón (sin espacios de los extremos) o el reinicio cambian', () => {
    const d = doc('PURCHASE', 'PURCHASING', 'PO-#####')
    expect(draftOf(d)).toEqual({ pattern: 'PO-#####', resetPeriod: 'NEVER' })
    expect(isDirty(undefined, d)).toBe(false)
    expect(isDirty({ pattern: ' PO-##### ', resetPeriod: 'NEVER' }, d)).toBe(false)
    expect(isDirty({ pattern: 'PO-{yyyy}-#####', resetPeriod: 'NEVER' }, d)).toBe(true)
    expect(isDirty({ pattern: 'PO-#####', resetPeriod: 'YEAR' }, d)).toBe(true)
  })

  it('el siguiente número solo sube y debe ser un entero de 1 o más', () => {
    expect(nextValueProblem('', 5)).toBe('required')
    expect(nextValueProblem('3.5', 5)).toBe('required')
    expect(nextValueProblem('99999999999999999999', 5)).toBe('required')
    expect(nextValueProblem('0', 1)).toBe('min')
    expect(nextValueProblem('4', 5)).toBe('below')
    expect(nextValueProblem('5', 5)).toBe('same')
    expect(nextValueProblem(' 6 ', 5)).toBeNull()
  })

  it('{client} hace la cuenta por cliente; reinicios conocidos', () => {
    expect(usesClientWildcard('SAL-{client}-###')).toBe(true)
    expect(usesClientWildcard('SAL-CLIENT-###')).toBe(false)
    expect(usesClientWildcard(null)).toBe(false)
    expect(['NEVER', 'YEAR', 'MONTH', 'DAY'].every(isResetPeriod)).toBe(true)
    expect(isResetPeriod('WEEK')).toBe(false)
  })

  it('la ayuda trae los comodines de fecha con el ejemplo de ahora y {client}/{consignee} solo si el documento los admite', () => {
    const base = wildcardHelp('2026-12-02T14:05', 9)
    expect(base.map((w) => `${w.token}=${w.example}`)).toEqual(['{yyyy}=2026', '{yy}=26', '{MM}=12', '{dd}=02', '{HH}=14', '{mm}=05', '{ss}=09'])
    const both = wildcardHelp('2026-12-02T14:05', 9, { client: true, consignee: true })
    expect(both.slice(-2).map((w) => w.token)).toEqual(['{client}', '{consignee}'])
    expect(wildcardHelp('', 70).find((w) => w.token === '{ss}')?.example).toBe('59')
  })

  it('por cliente: el documento marcado perClient o el patrón con {client}', () => {
    expect(countsPerClient({ perClient: true, pattern: 'ORD-#####' })).toBe(true)
    expect(countsPerClient({ perClient: false, pattern: 'SAL-{client}-###' })).toBe(true)
    expect(countsPerClient({ perClient: false, pattern: 'PO-#####' })).toBe(false)
    expect(countsPerClient({ pattern: 'PO-#####' })).toBe(false)
  })

  it('la pestaña ?tab=numbering existe', () => {
    expect(settingsTabFromParam('numbering')).toBe('numbering')
  })
})
