// 2026-12-30 — la regla «Se vende solo por paquete» de un precio: cantidad obligatoria, > 0 y hasta 3 decimales; qué viaja y en qué campo cae el error del servidor.
import { describe, expect, it } from 'vitest'
import { NO_SALE_PACK, parseSalePackQty, salePackBody, salePackOf, salePackProblem, salePackQtyProblem, salePackServerError } from './salePackRules'

describe('salePackRules', () => {
  it('con la casilla, la cantidad es obligatoria, mayor que 0 y con hasta 3 decimales; sin ella no se revisa', () => {
    expect(salePackProblem({ on: true, qty: ' ' })).toBe('qtyRequired')
    for (const qty of ['0', '-6', 'seis', '1.2345', '1,2,3']) expect(salePackProblem({ on: true, qty }), qty).toBe('qtyInvalid')
    for (const qty of ['6', '0.5', '0,125', '.5']) expect(salePackProblem({ on: true, qty }), qty).toBeNull()
    expect(salePackProblem({ on: false, qty: 'x' })).toBeNull()
    expect(salePackQtyProblem(10_000_000_000)).toBe('qtyInvalid')
    expect(parseSalePackQty('2,5')).toBe(2.5)
  })

  it('cuerpo: encendida viaja con su cantidad; apagada solo dice false', () => {
    expect(salePackBody({ on: true, qty: '6' })).toEqual({ sellByPack: true, salePackQty: 6 })
    expect(salePackBody(NO_SALE_PACK)).toEqual({ sellByPack: false })
  })

  it('la regla guardada como borrador: una cantidad sin la casilla no cuenta', () => {
    expect(salePackOf({ sellByPack: true, salePackQty: 6 })).toEqual({ on: true, qty: '6' })
    expect(salePackOf({ sellByPack: false, salePackQty: 6 })).toEqual(NO_SALE_PACK)
    expect(salePackOf(null)).toEqual(NO_SALE_PACK)
  })

  it('el 400 de la regla se reconoce con y sin el prefijo de la lista; los demás no', () => {
    expect(salePackServerError({ 'items[0].salePackQty': ['Falta'] })).toBe('Falta')
    expect(salePackServerError({ sellByPack: ['Marque'] })).toBe('Marque')
    expect(salePackServerError({ price: ['No'] })).toBeNull()
    expect(salePackServerError(undefined)).toBeNull()
  })
})
