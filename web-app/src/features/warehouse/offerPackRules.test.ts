// 2026-12-30 — precio por paquete de la oferta: amarre precio ↔ % (O5, O6, O7), descuento del renglón (O1, O2, O4) y lo que se avisa antes de guardar (O8).
import { describe, expect, it } from 'vitest'
import {
  NO_OFFER_PACK,
  offerPackBody,
  offerPackOf,
  offerPackProblem,
  packDiscount,
  packPercent,
  packPriceFromPercent,
  packRegularPrice,
  packResult,
  packServerErrors,
  relinkPack,
  setPackPercent,
  setPackPrice,
  setPackQty,
  settlePackPercent,
} from './offerPackRules'

const three = { ...NO_OFFER_PACK, qty: '3' }

describe('packDiscount', () => {
  it('O1: unidad $2.00 y 3 por $5.00: el sobrante va a precio suelto', () => {
    expect([1, 2, 3, 6, 7].map((q) => packDiscount(q, 2, 3, 5))).toEqual([0, 0, 1, 2, 2])
  })
  it('O2: 300 unidades son $500.00 exactos', () => expect(300 * 2 - packDiscount(300, 2, 3, 5)).toBe(500))
  it('O4: sin paquete no hay descuento', () => {
    expect(packDiscount(12, 2, null, null)).toBe(0)
    expect(packDiscount(12, 2, 3, undefined)).toBe(0)
  })
  it('un paquete que no rebaja al centavo no descuenta nada, ni en muchos', () => {
    expect(packDiscount(120, 0.8334, 12, 10)).toBe(0)
    expect(packDiscount(120, 0.8334, 12, 10.0008)).toBe(0)
    expect(packDiscount(120, 0.8334, 12, 9.99)).toBe(0.11)
  })
  it('cantidades con decimales: solo cuentan los paquetes completos', () => {
    expect(packDiscount(4.5, 2, 3, 5)).toBe(1)
    expect(packDiscount(1.25, 2, 0.5, 0.75)).toBe(0.5)
    expect(packDiscount(0.3, 10, 0.1, 0.5)).toBe(1.5) // 0.3 / 0.1 en coma flotante da 2.99
  })
  it('redondea la mitad lejos de cero: 1 × $1.005 menos $1.00 son 0.005 → 0.01', () => expect(packDiscount(1, 1.005, 1, 1)).toBe(0.01))
})

describe('amarre precio ↔ %', () => {
  it('O5: escribir $5.00 pone 16.67 %', () => expect(setPackPrice(three, '5', 2)).toMatchObject({ price: '5', pct: '16.67' }))
  it('O6: escribir 15 % pone $5.10', () => expect(setPackPercent(three, '15', 2)).toMatchObject({ price: '5.10', pct: '15' }))
  it('O7: $1.99 × 3 con 17 % queda en $4.96 y el % vuelve como 16.92', () => {
    const d = setPackPercent(three, '17', 1.99)
    expect(d).toMatchObject({ price: '4.96', pct: '17' }) // mientras se escribe, lo escrito no se toca
    expect(settlePackPercent(d, 1.99)).toMatchObject({ price: '4.96', pct: '16.92' })
  })
  it('al cambiar las unidades o el precio por unidad se recalcula el que no se escribió', () => {
    const byPct = setPackPercent(three, '50', 2)
    expect(setPackQty(byPct, '6', 2).price).toBe('6.00')
    expect(relinkPack(byPct, 4).price).toBe('6.00')
    const byPrice = setPackPrice(three, '5', 2)
    expect(setPackQty(byPrice, '4', 2)).toMatchObject({ price: '5', pct: '37.5' })
  })
  it('el orden no importa: el precio o el % escritos antes que las unidades se amarran al completarlas', () => {
    expect(setPackQty(setPackPercent(NO_OFFER_PACK, '15', 2), '3', 2).price).toBe('5.10')
    expect(setPackQty(setPackPrice(NO_OFFER_PACK, '5', null), '3', null).pct).toBe('')
  })
  it('sin rebaja o por encima de lo suelto no inventa un %', () => {
    expect(setPackPrice(three, '6', 2).pct).toBe('0')
    expect(setPackPrice(three, '7', 2).pct).toBe('')
    expect(packPercent(0, 3, 5)).toBe(0)
  })
  it('cuentas sueltas', () => {
    expect(packRegularPrice(1.99, 3)).toBe(5.97)
    expect(packPriceFromPercent(1.99, 3, 17)).toBe(4.96)
    expect(packPercent(2, 3, 5)).toBe(16.67)
  })
})

describe('lo guardado, lo que falta y lo que viaja', () => {
  it('un precio con 4 decimales se muestra a 2', () => expect(offerPackOf({ price: 0.8334, packQty: 12, packPrice: 10.0008, packOnly: true })).toMatchObject({ qty: '12', price: '10.00', pct: '0', only: true }))
  it('un paquete que no rebaja sigue al precio por unidad; uno con descuento se queda en su precio', () => {
    expect(relinkPack(offerPackOf({ price: 2, packQty: 3, packPrice: 6 }), 2.5)).toMatchObject({ price: '7.50', pct: '0' })
    expect(relinkPack(offerPackOf({ price: 2, packQty: 3, packPrice: 5 }), 2.5)).toMatchObject({ price: '5.00', pct: '33.33' })
  })
  it('sin paquete, el borrador vacío', () => expect(offerPackOf({ price: 2 })).toEqual(NO_OFFER_PACK))
  it('O8: cada problema en su casilla', () => {
    const p = (d: Partial<typeof three>, unit: number | null = 2) => offerPackProblem({ ...NO_OFFER_PACK, ...d }, unit)
    expect(p({})).toBeNull()
    expect(p({ only: true })).toEqual({ field: 'packOnly', code: 'onlyNeedsPack' })
    expect(p({ price: '5' })).toEqual({ field: 'packQty', code: 'qtyRequired' })
    expect(p({ qty: '0', price: '5' })).toEqual({ field: 'packQty', code: 'qtyInvalid' })
    expect(p({ qty: '3' })).toEqual({ field: 'packPrice', code: 'priceRequired' })
    expect(p({ qty: '3', price: '0' })).toEqual({ field: 'packPrice', code: 'priceInvalid' })
    expect(p({ qty: '3', price: '7' })).toEqual({ field: 'packPrice', code: 'tooHigh' })
    expect(p({ qty: '3', pct: '100', by: 'pct' })).toEqual({ field: 'packPct', code: 'pctInvalid' })
    expect(p({ qty: '3', price: '6' })).toBeNull()
  })
  it('viaja el precio al centavo, nunca el %; suelto no manda nada', () => {
    expect(offerPackBody({ ...setPackPercent(three, '17', 1.99), only: true })).toEqual({ packQty: 3, packPrice: 4.96, packOnly: true })
    expect(offerPackBody(NO_OFFER_PACK)).toEqual({})
  })
  it('el texto del resultado sale solo si está completo', () => {
    expect(packResult(setPackPrice(three, '5', 2), 2)).toEqual({ qty: 3, price: 5, regular: 6, pct: 16.67 })
    expect(packResult(setPackPrice(three, '7', 2), 2)).toBeNull()
  })
  it('reparte los errores del servidor por renglón y casilla', () => {
    const errors = { 'items[1].packPrice': ['Muy caro.'], 'items[0].packQty': ['Cantidad.'] }
    expect(packServerErrors(errors, 1)).toEqual({ packPrice: 'Muy caro.' })
    expect(packServerErrors(errors, 2)).toEqual({})
    expect(packServerErrors({ packOnly: ['Falta.'] })).toEqual({ packOnly: 'Falta.' })
  })
})
