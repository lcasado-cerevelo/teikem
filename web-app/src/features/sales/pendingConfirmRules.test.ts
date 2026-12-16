import { describe, expect, it } from 'vitest'
import { pendingLines, pendingQtyIssue, routeHelpKey } from './pendingConfirmRules'

describe('pedidos parciales (requerimiento 9): reglas de la ficha', () => {
  it('solo las líneas con algo por confirmar y no quitadas', () => {
    const order = { lines: [{ id: 1, qtyPendingConfirm: 0 }, { id: 2, qtyPendingConfirm: 3 }, { id: 3, qtyPendingConfirm: 2, isRemoved: true }, { id: 4 }] }
    expect(pendingLines(order).map((l) => l.id)).toEqual([2])
    expect(pendingLines(null)).toEqual([])
  })

  it('la cantidad a confirmar o descartar: mayor que cero, 3 decimales y no más de lo que queda', () => {
    expect(pendingQtyIssue('4', 4)).toBeNull()
    expect(pendingQtyIssue('1.5', 4)).toBeNull()
    expect(pendingQtyIssue('', 4)).toBe('qtyRequired')
    expect(pendingQtyIssue('0', 4)).toBe('qtyRequired')
    expect(pendingQtyIssue('1.2345', 4)).toBe('qtyDecimals')
    expect(pendingQtyIssue('5', 4)).toBe('qtyAbove')
  })

  it('el texto de la ruta sale de lo que dice el servidor', () => {
    expect(routeHelpKey('DRAFT_IN_PLACE')).toBe('salesPending.route.draft')
    expect(routeHelpKey('IN_PLACE')).toBe('salesPending.route.inPlace')
    expect(routeHelpKey('ADDITION')).toBe('salesPending.route.addition')
    expect(routeHelpKey(null)).toBe('salesPending.route.inPlace')
  })
})
