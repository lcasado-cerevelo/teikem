import { describe, expect, it } from 'vitest'
import { calcInPacks, packFor, uniqueProductIds } from './productPacks'
import { calcTotal } from './quantityCalc'

const PALLET = { name: 'Tarima', qty: 480 }
const THREE = { packUomName: 'Tarima', packQty: 480, storagePackUomName: 'Caja', storagePackQty: 12, dispatchPackUomName: 'Paquete', dispatchPackQty: 6 }

describe('empaque de cada uso', () => {
  it('cada pantalla toma el suyo', () => {
    expect(packFor(THREE, 'receiving')).toEqual(PALLET)
    expect(packFor(THREE, 'storage')).toEqual({ name: 'Caja', qty: 12 })
    expect(packFor(THREE, 'dispatch')).toEqual({ name: 'Paquete', qty: 6 })
  })

  it('vacío = por unidad, sin heredar de otro (E19: recibo y despacho en Caja de 12, almacenaje vacío)', () => {
    const p = { packUomName: 'Caja', packQty: 12, storagePackUomName: null, storagePackQty: null, dispatchPackUomName: 'Caja', dispatchPackQty: 12 }
    expect(packFor(p, 'storage')).toBeNull()
    expect(packFor(p, 'receiving')).toEqual({ name: 'Caja', qty: 12 })
    expect(packFor({ dispatchPackUomName: 'Tarima', dispatchPackQty: 480 }, 'receiving')).toBeNull()
    expect(packFor(null, 'dispatch')).toBeNull()
    expect(packFor({ packUomName: 'Caja', packQty: 0 }, 'receiving')).toBeNull()
  })
})

describe('calcInPacks', () => {
  it('reparte lo que ya había en empaques y sueltas, y el total es el mismo', () => {
    expect(calcInPacks(965, PALLET)).toMatchObject({ extraPacks: '2', extra: '5' })
    for (const q of [965, 960, 480, 5, 0.5]) expect(calcTotal(calcInPacks(q, PALLET), PALLET).total).toBe(q)
  })

  it('vacío, 0 o inválido arranca en blanco, con los bloques contando empaques', () => {
    for (const q of [null, undefined, 0, Number.NaN]) expect(calcInPacks(q, PALLET)).toEqual({ blocks: [{ rows: '', cols: '', depth: '', unit: 'pack' }], extra: '', extraPacks: '' })
  })
})

it('uniqueProductIds: sin vacíos ni repetidos y en orden estable', () => {
  expect(uniqueProductIds(['b', null, 'a', undefined, 'b', ''])).toEqual(['a', 'b'])
})
