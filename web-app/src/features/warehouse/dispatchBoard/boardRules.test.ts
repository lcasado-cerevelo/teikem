// Lote 264 — reglas puras del tablero de despacho por orden: el único filtro arma la misma consulta para las tres listas («Sin zona» desde Nivel o Zona), Limpiar,
// «Imprimir todas» (todas las de las dos columnas, sin repetir y sin tope, en tandas de 100), a dónde va una orden y cuándo se puede recolectar desde la tarjeta.
import { describe, expect, it } from 'vitest'
import {
  NO_ZONE,
  PRINT_BATCH,
  batchesText,
  boardFiltersActive,
  dispatchedFiltersActive,
  boardQuery,
  canCollectItem,
  emptyBoardFilters,
  openOrders,
  printAllIds,
  printBatches,
  whereOf,
  zoneLevelText,
} from './boardRules'
import type { BoardItem } from './dispatchBoardApi'

const TODAY = '2026-12-09'
const item = (id: string, extra: Partial<BoardItem> = {}): BoardItem => ({ publicId: id, number: `OV-${id}`, qtyReserved: 2, ...extra })

describe('boardRules · filtro único', () => {
  it('por omisión: Despachados de hoy, sin más filtros, página 1', () => {
    expect(boardQuery(emptyBoardFilters(TODAY), 1, 25)).toEqual({
      warehousePublicId: undefined,
      search: undefined,
      zoneGroupIds: undefined,
      zoneIds: undefined,
      noZone: undefined,
      urgentOnly: undefined,
      from: TODAY,
      to: TODAY,
      skip: 0,
      take: 25,
      dispatchedSearch: undefined,
    })
  })

  it('buscador, nivel, zona, urgentes, almacén y página viajan juntos (la misma consulta para las tres listas)', () => {
    const f = { ...emptyBoardFilters(TODAY), q: '  OV-12 ', levels: ['3'], zones: ['7', '9'], urgentOnly: true, warehouse: 'w1', from: '2026-12-01', to: '2026-12-09', dq: ' Farmacia ' }
    expect(boardQuery(f, 3, 50)).toEqual({
      warehousePublicId: 'w1',
      search: 'OV-12',
      zoneGroupIds: [3],
      zoneIds: [7, 9],
      noZone: undefined,
      urgentOnly: true,
      from: '2026-12-01',
      to: '2026-12-09',
      skip: 100,
      take: 50,
      dispatchedSearch: 'Farmacia',
    })
  })

  it('«Sin zona» desde el filtro Nivel (o desde Zona) va como noZone=true', () => {
    expect(boardQuery({ ...emptyBoardFilters(TODAY), levels: [NO_ZONE, '2'] }, 1, 25)).toMatchObject({ zoneGroupIds: [2], noZone: true, zoneIds: undefined })
    expect(boardQuery({ ...emptyBoardFilters(TODAY), zones: [NO_ZONE] }, 1, 25)).toMatchObject({ noZone: true, zoneIds: undefined })
    expect(boardQuery({ ...emptyBoardFilters(TODAY), levels: [NO_ZONE], zones: [NO_ZONE, '4'] }, 1, 25)).toMatchObject({ noZone: true, zoneIds: [4] })
  })

  it('el buscador se corta a 100 caracteres (el límite del servidor) y el debounced manda', () => {
    const long = 'x'.repeat(130)
    expect(boardQuery({ ...emptyBoardFilters(TODAY), q: long }, 1, 25).search).toHaveLength(100)
    expect(boardQuery({ ...emptyBoardFilters(TODAY), q: 'OV-1' }, 1, 25, '').search).toBeUndefined()
  })

  it('Limpiar solo aparece con algo distinto de lo de por omisión; el del tablero no mira Desde/Hasta ni el buscador de «Despachados» (tienen el suyo)', () => {
    expect(boardFiltersActive(emptyBoardFilters(TODAY))).toBe(false)
    expect(boardFiltersActive({ ...emptyBoardFilters(TODAY), urgentOnly: true })).toBe(true)
    expect(boardFiltersActive({ ...emptyBoardFilters(TODAY), from: '2026-12-01', dq: 'x' })).toBe(false)
    expect(boardFiltersActive({ ...emptyBoardFilters(TODAY), q: '   ' })).toBe(false)
    expect(dispatchedFiltersActive(emptyBoardFilters(TODAY), TODAY)).toBe(false)
    expect(dispatchedFiltersActive({ ...emptyBoardFilters(TODAY), from: '2026-12-01' }, TODAY)).toBe(true)
    expect(dispatchedFiltersActive({ ...emptyBoardFilters(TODAY), dq: 'OV-9' }, TODAY)).toBe(true)
    expect(dispatchedFiltersActive({ ...emptyBoardFilters(TODAY), urgentOnly: true }, TODAY)).toBe(false)
  })
})

describe('boardRules · imprimir todas', () => {
  it('las dos columnas en orden (hoy y después), sin repetir', () => {
    const board = { today: [item('1'), item('2')], later: [item('3'), item('1')] }
    expect(openOrders(board).map((o) => o.publicId)).toEqual(['1', '2', '3'])
    expect(printAllIds(board)).toEqual({ ids: ['1', '2', '3'], batches: 1 })
    expect(printAllIds(undefined)).toEqual({ ids: [], batches: 0 })
  })

  it('«Imprimir todas» sigue el orden del tablero: urgentes y hoy primero tal como vienen, luego después', () => {
    const board = { today: [item('a', { isUrgent: true }), item('b'), item('c')], later: [item('d'), item('e')] }
    expect(printAllIds(board).ids).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('más de 100: TODAS, sin cortar, en tandas de 100 en el mismo orden', () => {
    const today = Array.from({ length: 170 }, (_, i) => item(`t${i}`))
    const later = Array.from({ length: 45 }, (_, i) => item(`l${i}`))
    const r = printAllIds({ today, later })
    expect(PRINT_BATCH).toBe(100)
    expect(r.ids).toHaveLength(215)
    expect(r.batches).toBe(3)
    const batches = printBatches(r.ids)
    expect(batches.map((b) => b.length)).toEqual([100, 100, 15])
    expect(batches[0][0]).toBe('t0')
    expect(batches[1][0]).toBe('t100')
    expect(batches[2][0]).toBe('l30')
    expect(batches.flat()).toEqual(r.ids)
    expect(printAllIds({ today: today.slice(0, 100), later: [] }).batches).toBe(1)
    expect(printBatches([])).toEqual([])
  })
})

describe('boardRules · tarjeta', () => {
  it('a dónde va: recogida, sin zona o zona con su nivel', () => {
    expect(whereOf({ deliveryMode: 'PICKUP', dispatchZoneCode: 'Z1' })).toBe('pickup')
    expect(whereOf({ deliveryMode: 'DELIVERY', dispatchZoneCode: null })).toBe('none')
    expect(whereOf({ deliveryMode: 'DELIVERY', dispatchZoneCode: 'Z-SUR' })).toBe('zone')
    expect(zoneLevelText({ dispatchZoneCode: 'Z-SUR', zoneGroupCode: 'ISLA' })).toBe('Z-SUR · ISLA')
    expect(zoneLevelText({ dispatchZoneCode: 'Z-SUR', zoneGroupCode: null })).toBe('Z-SUR')
    expect(zoneLevelText({ dispatchZoneCode: '', zoneGroupCode: 'ISLA' })).toBeNull()
  })

  it('«Recolectar» solo con algo reservado', () => {
    expect(canCollectItem({ qtyReserved: 3 })).toBe(true)
    expect(canCollectItem({ qtyReserved: 0 })).toBe(false)
    expect(canCollectItem({ qtyReserved: null })).toBe(false)
  })

  it('recolecciones de una orden despachada como texto', () => {
    expect(batchesText({ pickBatchNumbers: ['EMP-00001', 'EMP-00004'] })).toBe('EMP-00001, EMP-00004')
    expect(batchesText({ pickBatchNumbers: null })).toBe('')
  })
})
