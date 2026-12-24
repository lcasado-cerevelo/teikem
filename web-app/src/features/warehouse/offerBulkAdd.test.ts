// 2026-12-23 — reglas de «Agregar varios productos» a una oferta.
import { describe, expect, it } from 'vitest'
import { bulkCandidates, missingPrices, setChoicePrice, toBulkItems, toggleAll, toggleChoice } from './offerBulkAdd'

const A = { publicId: 'a', sku: 'A-1', name: 'Arroz', salePrice: 2.5 }
const B = { publicId: 'b', sku: 'B-1', name: 'Bacalao', salePrice: null }
const KIT = { publicId: 'k', sku: 'K-1', name: 'Kit', isKit: true }

describe('offerBulkAdd', () => {
  it('no ofrece kits, productos sin identificador ni los que ya están en la oferta', () => {
    expect(bulkCandidates([A, B, KIT, { sku: 'X' }], new Set(['b']))).toEqual([A])
  })

  it('marcar conserva el precio ya escrito y desmarcar lo quita', () => {
    const priced = setChoicePrice({}, A, '1.99')
    expect(toggleChoice(priced, A, true).a.price).toBe('1.99')
    expect(toggleChoice(priced, A, false)).toEqual({})
  })

  it('escribir un precio marca el producto', () => {
    expect(Object.keys(setChoicePrice({}, B, '3'))).toEqual(['b'])
  })

  it('marcar todos agrega los de la lista sin perder los de otra búsqueda', () => {
    const other = setChoicePrice({}, A, '2')
    const all = toggleAll(other, [B], true)
    expect(Object.keys(all).sort()).toEqual(['a', 'b'])
    expect(Object.keys(toggleAll(all, [B], false))).toEqual(['a'])
  })

  it('dice a cuáles les falta un precio válido y arma el cuerpo del POST', () => {
    let chosen = setChoicePrice({}, A, '1,75')
    chosen = toggleChoice(chosen, B, true)
    expect(missingPrices(chosen)).toEqual(['B-1'])
    chosen = setChoicePrice(chosen, B, 'abc')
    expect(missingPrices(chosen)).toEqual(['B-1'])
    chosen = setChoicePrice(chosen, B, '4')
    expect(missingPrices(chosen)).toEqual([])
    expect(toBulkItems(chosen)).toEqual([
      { productPublicId: 'a', price: 1.75 },
      { productPublicId: 'b', price: 4 },
    ])
  })
})
