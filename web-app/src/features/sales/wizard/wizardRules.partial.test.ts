// 2026-12-15 (requerimiento 9) — «Confirmar parcial» en el pedido guiado: por omisión todo va confirmado; con el interruptor, lo por confirmar de cada línea no
// suma al subtotal, viaja como pendingQuantity y se valida como en el servidor (≤ cantidad, decimales, paquete, kit entero; no todo por confirmar).
import { describe, expect, it } from 'vitest'
import {
  cartPendingSummary,
  cartSummary,
  cartToLines,
  emptyWizard,
  lineConfirmed,
  orderSummary,
  pendingIssue,
  setCartPending,
  stateFromDraft,
  stepError,
  stepRequest,
  withPartial,
  type CartLine,
  type WizardState,
} from './wizardRules'

const line = (over: Partial<CartLine> = {}): CartLine => ({
  productPublicId: 'p-1', sku: 'MED-1', name: 'Tirillas', price: 10, priceSource: 'GENERAL_LIST', isKit: false, kitAdjustable: false, isPromotion: false,
  imagePublicId: null, quantity: '10', components: null, ...over,
})

const ready = (cart: CartLine[], partial = true): WizardState => ({ ...emptyWizard(), clientPublicId: 'c-1', cart, ...(partial ? { partial: true } : {}) })

describe('Confirmar parcial (requerimiento 9)', () => {
  it('por omisión la orden va completa: lo escrito por confirmar no cuenta ni viaja', () => {
    const cart = [line({ pending: '4' })]
    expect(lineConfirmed(cart[0], false)).toBe(10)
    expect(cartSummary(cart).subtotal).toBe(100)
    expect(cartToLines(cart)[0]).not.toHaveProperty('pendingQuantity')
    expect(stepRequest('PRODUCTS', ready(cart, false)).lines?.[0]).not.toHaveProperty('pendingQuantity')
  })

  it('con el interruptor, el subtotal es de lo confirmado y lo por confirmar va aparte y al servidor', () => {
    const cart = [line({ pending: '4' }), line({ productPublicId: 'p-2', sku: 'MED-2', price: 20, quantity: '3', pending: '3' })]
    expect(cartSummary(cart, true)).toEqual({ lines: 2, units: 13, subtotal: 60 })
    expect(cartPendingSummary(cart, true)).toEqual({ lines: 2, units: 7, amount: 100 })
    expect(stepRequest('PRODUCTS', ready(cart)).lines).toEqual([
      expect.objectContaining({ productPublicId: 'p-1', quantity: 10, pendingQuantity: 4 }),
      expect.objectContaining({ productPublicId: 'p-2', quantity: 3, pendingQuantity: 3 }),
    ])
  })

  it('apagarlo borra lo por confirmar de todas las líneas', () => {
    const s = withPartial(ready([line({ pending: '4' })]), false)
    expect(s.partial).toBe(false)
    expect(s.cart[0].pending).toBeUndefined()
    expect(setCartPending(s.cart, 'p-1', '2')[0].pending).toBe('2')
  })

  it('valida lo por confirmar como el servidor', () => {
    expect(pendingIssue(line({ pending: '11' }), true)).toBe('pendingAbove')
    expect(pendingIssue(line({ pending: '1.2345' }), true)).toBe('pendingDecimals')
    expect(pendingIssue(line({ pending: '4', packQty: 6, quantity: '12' }), true)).toBe('pendingPack')
    expect(pendingIssue(line({ pending: '1.5', isKit: true }), true)).toBe('pendingKit')
    expect(pendingIssue(line({ pending: '' }), true)).toBeNull()
    expect(pendingIssue(line({ pending: '11' }), false)).toBeNull()
    expect(stepError('PRODUCTS', ready([line({ pending: '11' })]))).toBe('pendingAbove')
    // todo por confirmar: no hay nada que enviar
    expect(stepError('PRODUCTS', ready([line({ pending: '10' })]))).toBe('nothingConfirmed')
    expect(stepError('PRODUCTS', ready([line({ pending: '10' }), line({ productPublicId: 'p-2', sku: 'MED-2' })]))).toBeNull()
  })

  it('al retomar el borrador, la cantidad es confirmado + por confirmar y el interruptor queda encendido', () => {
    const s = stateFromDraft({ publicId: 'o-1', clientPublicId: 'c-1', lines: [{ productPublicId: 'p-1', sku: 'MED-1', qtyOrdered: 6, qtyPendingConfirm: 4, unitPrice: 10 }] })
    expect(s.partial).toBe(true)
    expect(s.cart[0]).toMatchObject({ quantity: '10', pending: '4' })
    expect(stateFromDraft({ publicId: 'o-1', lines: [{ productPublicId: 'p-1', qtyOrdered: 6, unitPrice: 10 }] }).partial).toBeUndefined()
  })

  it('el resumen del servidor trae lo por confirmar aparte del total', () => {
    expect(orderSummary({ subtotal: 60, total: 60, pendingConfirmAmount: 100 }).pendingConfirm).toBe(100)
  })
})
