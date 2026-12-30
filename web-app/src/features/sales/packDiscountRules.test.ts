// 2026-12-30 (parte 3, §9.3) — la cuenta del renglón con precio por paquete en el pedido: O1, O2, O4, O13, O14, O15 y O16 sobre la vista previa (carrito, borrador en línea) y
// de dónde sale el paquete de una línea (la oferta de hoy, la copia guardada o ninguno).
import { describe, expect, it } from 'vitest'
import { agreedPack, anyDiscount, fullPacks, grossOf, lineMath, packSaves, pricedPackOf, savedPacks, type OfferPack } from './packDiscountRules'
import { draftSavings, draftSubtotal, EXTRA_DEFAULTS, toRequest, withTodayPrices, type LineDraft, type OrderDraft } from './salesRules'
import {
  cartLineAmount,
  cartLineMath,
  cartLinePack,
  cartPendingAmount,
  cartSavings,
  cartSummary,
  cartToLines,
  orderSummary,
  packOf,
  setCartPending,
  setCartPrice,
  setCartQuantity,
  stateFromDraft,
  syncCart,
  withServerPrices,
  type CatalogItem,
} from './wizard/wizardRules'

const PACK: OfferPack = { unitPrice: 2, qty: 3, price: 5 }
const OFFER: CatalogItem = { productPublicId: 'p-1', sku: 'GUA', name: 'Guantes', price: 2, priceSource: 'OFFER', packQty: 3, packPrice: 5, packOnly: false, sellByPack: false, salePackQty: null }

describe('la cuenta del renglón', () => {
  it('O1: 1, 2, 3, 6 y 7 unidades', () => {
    expect([1, 2, 3, 6, 7].map((q) => lineMath(q, 2, PACK))).toEqual([
      { amount: 2, discount: 0, packs: 0, net: 2 },
      { amount: 4, discount: 0, packs: 0, net: 4 },
      { amount: 6, discount: 1, packs: 1, net: 5 },
      { amount: 12, discount: 2, packs: 2, net: 10 },
      { amount: 14, discount: 2, packs: 2, net: 12 },
    ])
  })

  it('O2 y O4: 300 unidades = $500.00 exacto; sin paquete no hay descuento; sin cantidad o precio, cero', () => {
    expect(lineMath(300, 2, PACK)).toMatchObject({ discount: 100, packs: 100, net: 500 })
    expect(lineMath(300, 2, null)).toEqual({ amount: 600, discount: 0, packs: 0, net: 600 })
    expect(lineMath(null, 2, PACK).net).toBe(0)
    expect(lineMath(3, null, PACK).net).toBe(0)
  })

  it('un paquete que no rebaja no se anuncia ni descuenta', () => {
    const same: OfferPack = { unitPrice: 0.8334, qty: 12, price: 10 }
    expect(packSaves(same)).toBe(false)
    expect(lineMath(120, 0.8334, same)).toMatchObject({ discount: 0, packs: 0 })
    expect(packSaves(PACK)).toBe(true)
    expect(packSaves(null)).toBe(false)
  })

  it('paquetes completos con 3 decimales', () => {
    expect(fullPacks(4.5, 3)).toBe(1)
    expect(fullPacks(0.3, 0.1)).toBe(3)
    expect(fullPacks(2, 0)).toBe(0)
  })

  it('de dónde sale el paquete: el de hoy, la copia guardada o ninguno (precio a mano, O16)', () => {
    const today = { price: 2, pack: PACK }
    expect(agreedPack(2, today, null)).toBe(PACK)
    expect(agreedPack(1.8, today, null)).toBeNull()
    const kept: OfferPack = { unitPrice: 1.8, qty: 4, price: 6 }
    expect(agreedPack(1.8, today, kept)).toBe(kept)
    expect(agreedPack(1.8, { price: 1.8, pack: null }, kept)).toBeNull()   // hoy ese precio sale de una lista: sin paquete
    expect(agreedPack(null, today, kept)).toBeNull()
  })

  it('packQty sin packPrice es solo ayuda de captura', () => {
    expect(pricedPackOf(2, { packQty: 6, packPrice: null })).toBeNull()
    expect(pricedPackOf(2, { packQty: 3, packPrice: 5 })).toEqual(PACK)
    expect(pricedPackOf(null, { packQty: 3, packPrice: 5 })).toBeNull()
  })

  it('lo que devuelve el servidor: importe bruto, paquetes y si hay algún descuento', () => {
    expect(grossOf({ lineAmount: 14, lineSubtotal: 12, discountAmount: 2 })).toBe(14)
    expect(grossOf({ lineSubtotal: 12, discountAmount: 2 })).toBe(14)
    expect(grossOf({ lineSubtotal: 50 })).toBe(50)
    expect(savedPacks({ qtyOrdered: 7, packQty: 3, packPrice: 5, discountAmount: 2 })).toBe(2)
    expect(savedPacks({ qtyOrdered: 7, packQty: 3, packPrice: null, discountAmount: 0 })).toBeNull()
    expect(anyDiscount([{ discountAmount: 0 }, { discountAmount: 2 }])).toBe(true)
    expect(anyDiscount([{}])).toBe(false)
    expect(anyDiscount(null)).toBe(false)
  })
})

describe('el carrito del pedido guiado', () => {
  it('O24: 7 × $2.00, descuento $2.00, neto $12.00; el subtotal es el neto y dice el ahorro', () => {
    const cart = setCartQuantity([], OFFER, '7')
    expect(cartLineMath(cart[0])).toEqual({ amount: 14, discount: 2, packs: 2, net: 12 })
    expect(cartLineAmount(cart[0])).toBe(12)
    expect(cartSummary(cart).subtotal).toBe(12)
    expect(cartSavings(cart)).toBe(2)
    expect(packOf(OFFER)).toBeNull()   // suelto o por paquete: cualquier cantidad
    expect(packOf({ ...OFFER, sellByPack: true, salePackQty: 3 })).toBe(3)
    // un solo renglón y sin precio en el cuerpo: lo resuelve el servidor
    expect(cartToLines(cart)).toEqual([{ productPublicId: 'p-1', quantity: 7, components: undefined }])
  })

  it('O16: con un precio escrito a mano no hay descuento; escrito igual al de la oferta, sí', () => {
    const cart = setCartQuantity([], OFFER, '7')
    expect(cartLineMath(setCartPrice(cart, 'p-1', '1.90')[0])).toMatchObject({ discount: 0, net: 13.3 })
    expect(cartLineMath(setCartPrice(cart, 'p-1', '2')[0])).toMatchObject({ discount: 2, net: 12 })
  })

  it('al cambiar de cliente el paquete cambia con el precio (O16b: gana la lista a $1.90, sin descuento)', () => {
    const cart = setCartQuantity([], OFFER, '7')
    const list: CatalogItem = { ...OFFER, price: 1.9, priceSource: 'CLIENT_LIST', packQty: null, packPrice: null }
    const other = syncCart(cart, () => list)
    expect(cartLinePack(other[0])).toBeNull()
    expect('offerPack' in other[0]).toBe(false)
    expect(cartLineMath(other[0])).toMatchObject({ discount: 0, net: 13.3 })
    expect(cartLineMath(syncCart(other, () => OFFER)[0]).net).toBe(12)
    expect(syncCart(cart, () => OFFER)).toBe(cart)
  })

  it('O15: un borrador retomado usa la copia de su línea aunque la oferta haya cambiado', () => {
    const cart = stateFromDraft({ publicId: 'o-1', clientPublicId: 'c-1', lines: [{ productPublicId: 'p-1', sku: 'GUA', qtyOrdered: 7, unitPrice: 2, packQty: 3, packPrice: 5 }] }).cart
    expect(cartLineMath(cart[0])).toMatchObject({ discount: 2, net: 12 })
    const changed: CatalogItem = { ...OFFER, price: 2.5, packPrice: 7 }
    expect(cartLineMath(syncCart(cart, () => changed)[0])).toMatchObject({ discount: 2, net: 12 })
    // hoy ese mismo precio lleva otro paquete: manda el de hoy
    expect(cartLineMath(syncCart(cart, () => ({ ...OFFER, packPrice: 4 }))[0])).toMatchObject({ discount: 4, net: 10 })
    expect(cartLineMath(syncCart(cart, () => ({ ...OFFER, packQty: null, packPrice: null }))[0]).discount).toBe(0)
  })

  it('tras guardar, el paquete es el que devolvió el servidor', () => {
    const cart = setCartQuantity([], { ...OFFER, packQty: null, packPrice: null }, '7')
    const saved = withServerPrices(cart, [{ productPublicId: 'p-1', unitPrice: 2, packQty: 3, packPrice: 5 }], [{ productPublicId: 'p-1', resolvedPrice: 2, sellByPack: false, packQty: 3, packPrice: 5 }])
    expect(cartLineMath(saved[0]).net).toBe(12)
    const gone = withServerPrices(saved, [{ productPublicId: 'p-1', unitPrice: 1.9 }], [{ productPublicId: 'p-1', resolvedPrice: 1.9, sellByPack: false }])
    expect(cartLineMath(gone[0])).toMatchObject({ discount: 0, net: 13.3 })
  })

  it('confirmar parcial: el descuento es de lo confirmado y lo pendiente vale lo que subiría el neto (5 + 1 completan un paquete)', () => {
    const cart = setCartPending(setCartQuantity([], OFFER, '6'), 'p-1', '1')
    expect(cartLineMath(cart[0], true)).toMatchObject({ amount: 10, discount: 1, net: 9 })
    expect(cartPendingAmount(cart[0], true)).toBe(1)
    expect(cartSavings(cart, true)).toBe(1)
  })

  it('el resumen del servidor trae el ahorro', () => {
    expect(orderSummary({ subtotal: 12, discountAmount: 2, total: 12 })).toMatchObject({ subtotal: 12, savings: 2, total: 12 })
    expect(orderSummary(null).savings).toBe(0)
  })
})

describe('el borrador en línea', () => {
  const line = (over: Partial<LineDraft> = {}): LineDraft => ({ key: 1, productPublicId: 'p-1', sku: 'GUA', name: 'Guantes', listPrice: 3, quantity: '7', price: '', isKit: false, components: null, ...over })
  const draft = (lines: LineDraft[]): OrderDraft => ({ clientPublicId: 'c-1', warehousePublicId: null, requiredDate: '', notes: '', ...EXTRA_DEFAULTS, lines })

  it('usa el precio de hoy del cliente (no el de la ficha) y su paquete', () => {
    const d = withTodayPrices(draft([line()]), () => 2)
    expect(d.lines[0].listPrice).toBe(2)
    expect(draftSubtotal(d, () => PACK)).toBe(12)
    expect(draftSavings(d, () => PACK)).toBe(2)
    expect(draftSubtotal(d)).toBe(14)
    expect(toRequest(d).lines[0].unitPrice).toBeUndefined()
    // el precio de la ficha escrito a mano ya no se confunde con «el de lista»: viaja
    expect(toRequest(withTodayPrices(draft([line({ price: '3' })]), () => 2)).lines[0].unitPrice).toBe(3)
  })

  it('una línea ya guardada (precio escrito, sin precio de lista) no cambia; sin catálogo, tampoco nada', () => {
    const saved = draft([line({ listPrice: null, price: '1.8' })])
    expect(withTodayPrices(saved, () => 2)).toBe(saved)
    const d = draft([line()])
    expect(withTodayPrices(d, () => null)).toBe(d)
  })
})
