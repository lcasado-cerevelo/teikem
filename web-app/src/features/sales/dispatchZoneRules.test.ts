// Lote 263 — reglas puras de pantalla de la zona y el día de despacho: distintivo del día, filtro «a dónde va», texto de exportación, hora de corte (espejo de
// ZoneGroupRules.ParseCutoff con los mismos formatos que prueba Lote263DispatchRulesTests) y los números de «Recalcular zonas».
import { describe, expect, it } from 'vitest'
import { assignZonesCounts, cutoffRequest, dispatchDayOf, dispatchExportText, dispatchSortValue, NO_ZONE, parseCutoff, zoneFilterQuery, zoneLabel } from './dispatchZoneRules'

const TODAY = '2026-12-09'

describe('dispatchDayOf', () => {
  it('TODAY → «Sale hoy»; LATER → «Sale {fecha}»; sin dispatchDay (borrador, despachada, cancelada) → nada', () => {
    expect(dispatchDayOf({ dispatchDay: 'TODAY', dispatchDate: TODAY }, TODAY)).toEqual({ kind: 'today', date: TODAY, late: false })
    expect(dispatchDayOf({ dispatchDay: 'LATER', dispatchDate: '2026-12-10' }, TODAY)).toEqual({ kind: 'later', date: '2026-12-10', late: false })
    expect(dispatchDayOf({ dispatchDay: null, dispatchDate: TODAY }, TODAY)).toBeNull()
    expect(dispatchDayOf({ dispatchDay: 'OTRO' }, TODAY)).toBeNull()
  })

  it('una orden de un día que ya pasó y sin despachar va en «Sale hoy» marcada como atrasada; sin día (de antes del lote) también es hoy', () => {
    expect(dispatchDayOf({ dispatchDay: 'TODAY', dispatchDate: '2026-12-07' }, TODAY)).toEqual({ kind: 'today', date: '2026-12-07', late: true })
    expect(dispatchDayOf({ dispatchDay: 'today', dispatchDate: null }, TODAY)).toEqual({ kind: 'today', date: null, late: false })
    // la fecha puede venir con hora: se toma el día
    expect(dispatchDayOf({ dispatchDay: 'LATER', dispatchDate: '2026-12-11T00:00:00' }, TODAY)?.date).toBe('2026-12-11')
  })
})

describe('zoneFilterQuery', () => {
  it('niveles, zonas y «sin zona» van juntos (un solo filtro en el servidor); vacío = sin filtro', () => {
    expect(zoneFilterQuery([], [])).toEqual({ zoneGroupIds: undefined, zoneIds: undefined, noZone: undefined })
    expect(zoneFilterQuery(['3'], [])).toEqual({ zoneGroupIds: [3], zoneIds: undefined, noZone: undefined })
    expect(zoneFilterQuery(['3', '4'], ['7', NO_ZONE])).toEqual({ zoneGroupIds: [3, 4], zoneIds: [7], noZone: true })
    expect(zoneFilterQuery([], [NO_ZONE])).toEqual({ zoneGroupIds: undefined, zoneIds: undefined, noZone: true })
    // basura fuera
    expect(zoneFilterQuery(['x', '0'], ['-1'])).toEqual({ zoneGroupIds: undefined, zoneIds: undefined, noZone: undefined })
  })
})

describe('zoneLabel, exportación y orden', () => {
  it('«ZONA · Nombre», solo el código o nada', () => {
    expect(zoneLabel({ dispatchZoneCode: 'Z-SUR', dispatchZoneName: 'Sur' })).toBe('Z-SUR · Sur')
    expect(zoneLabel({ dispatchZoneCode: 'Z-SUR' })).toBe('Z-SUR')
    expect(zoneLabel({ dispatchZoneCode: '  ' })).toBeNull()
  })

  it('el texto exportado junta zona, nivel, día y «después del corte» (sin colores)', () => {
    const labels = { today: 'Sale hoy', later: (d: string) => `Sale ${d}`, afterCutoff: 'Entró después del corte' }
    const fmt = (d: string) => d.split('-').reverse().join('/')
    expect(dispatchExportText({ dispatchZoneCode: 'Z-SUR', zoneGroupCode: 'ISLA', dispatchDay: 'LATER', dispatchDate: '2026-12-10', afterCutoff: true }, labels, TODAY, fmt)).toBe('Z-SUR · ISLA · Sale 10/12/2026 · Entró después del corte')
    expect(dispatchExportText({ dispatchZoneCode: 'Z-SJ', zoneGroupCode: 'METRO', dispatchDay: 'TODAY', dispatchDate: TODAY }, labels, TODAY, fmt)).toBe('Z-SJ · METRO · Sale hoy')
    // despachada: sin día (aunque tenga fecha y «después del corte»)
    expect(dispatchExportText({ dispatchZoneCode: 'Z-SJ', dispatchDay: null, dispatchDate: TODAY, afterCutoff: true }, labels, TODAY, fmt)).toBe('Z-SJ')
    expect(dispatchExportText({}, labels, TODAY, fmt)).toBe('')
  })

  it('ordena por día (sin día primero, como el tablero) y luego por zona', () => {
    const rows = [
      { dispatchDate: '2026-12-10', dispatchZoneCode: 'B' },
      { dispatchDate: null, dispatchZoneCode: 'Z' },
      { dispatchDate: '2026-12-09', dispatchZoneCode: 'C' },
      { dispatchDate: '2026-12-09', dispatchZoneCode: 'A' },
    ]
    expect([...rows].sort((a, b) => dispatchSortValue(a).localeCompare(dispatchSortValue(b))).map((r) => r.dispatchZoneCode)).toEqual(['Z', 'A', 'C', 'B'])
  })
})

describe('parseCutoff (espejo de ZoneGroupRules.ParseCutoff)', () => {
  it('acepta HH:mm y H:mm de 00:00 a 23:59 y la deja como HH:mm', () => {
    expect(parseCutoff('11:00')).toBe('11:00')
    expect(parseCutoff('9:30')).toBe('09:30')
    expect(parseCutoff(' 00:00 ')).toBe('00:00')
    expect(parseCutoff('23:59')).toBe('23:59')
  })

  it('rechaza los mismos formatos que el servidor', () => {
    for (const bad of ['', '24:00', '23:60', '11', '11:0', '11:000', '111:00', '11:00:00', 'a1:00', '11.00', '-1:00', ' : ']) expect(parseCutoff(bad)).toBeNull()
    expect(parseCutoff(null)).toBeNull()
  })
})

describe('cutoffRequest', () => {
  it('«Sin corte» quita la que tenía (clearCutoff) y no manda nada si no tenía', () => {
    expect(cutoffRequest(true, '', '11:00')).toEqual({ body: { clearCutoff: true }, error: null })
    expect(cutoffRequest(true, '11:00', null)).toEqual({ body: {}, error: null })
  })

  it('una hora nueva se manda normalizada; la misma no se manda (el servidor no la toca)', () => {
    expect(cutoffRequest(false, '9:45', null)).toEqual({ body: { cutoffTime: '09:45' }, error: null })
    expect(cutoffRequest(false, '11:30', '11:00')).toEqual({ body: { cutoffTime: '11:30' }, error: null })
    expect(cutoffRequest(false, '11:00', '11:00')).toEqual({ body: {}, error: null })
  })

  it('sin «Sin corte» la hora es obligatoria y válida', () => {
    expect(cutoffRequest(false, '  ', null).error).toBe('required')
    expect(cutoffRequest(false, '25:00', null).error).toBe('invalid')
  })
})

describe('assignZonesCounts', () => {
  it('envíos y órdenes de venta con 0 cuando faltan (API anterior al Lote 263)', () => {
    expect(assignZonesCounts({ examined: 5, assigned: 3, unresolved: 2, salesOrdersExamined: 4, salesOrdersAssigned: 1, salesOrdersUnresolved: 3 })).toEqual({ examined: 5, assigned: 3, unresolved: 2, salesExamined: 4, salesAssigned: 1, salesUnresolved: 3 })
    expect(assignZonesCounts({ examined: 1 })).toEqual({ examined: 1, assigned: 0, unresolved: 0, salesExamined: 0, salesAssigned: 0, salesUnresolved: 0 })
  })
})
