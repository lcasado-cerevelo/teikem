// Lote 262 — hermanas en la rejilla del recibo: varias líneas del recibo de una misma línea del documento van juntas bajo una fila
// principal (lo esperado del documento y la suma de lo recibido); las demás filas quedan igual.
import { describe, expect, it } from 'vitest'
import type { components } from '../../kernel/api/schema'
import { emptyRow, onReceivedInput, rowFromLine } from './receiptLineEdit'
import { groupLineRows, groupVariance, siblingCount, type LineGridLine, type LineGroupHead } from './receiptLineGroups'

type LineDto = components['schemas']['ReceiptLineDto']
const line = (over: Partial<LineDto>): LineDto => ({
  id: 1,
  asnLineId: null,
  productPublicId: 'P1',
  sku: 'A-1',
  productName: 'Tornillo',
  trackingTypeCode: 'LOT',
  expectedQty: null,
  receivedQty: 0,
  allocatedToCrossDock: 0,
  ...over,
})

describe('groupLineRows', () => {
  it('sin hermanas: una fila por línea, sin fila principal', () => {
    const rows = [rowFromLine(line({ id: 1, asnLineId: 5 })), rowFromLine(line({ id: 2 })), emptyRow('n')]
    const items = groupLineRows(rows)
    expect(items.map((i) => i.kind)).toEqual(['line', 'line', 'line'])
    expect(items.every((i) => i.kind === 'line' && i.part === null && i.group === null)).toBe(true)
  })

  it('las hermanas suben debajo de la primera, con su fila principal (esperado del documento, suma de lo recibido, partes)', () => {
    const rows = [
      rowFromLine(line({ id: 1, asnLineId: 5, expectedQty: 60, receivedQty: 60, documentExpectedQty: 100, splitCount: 2 })),
      rowFromLine(line({ id: 2, asnLineId: 6, sku: 'B-2', productName: 'Tuerca', expectedQty: 10, receivedQty: 10, documentExpectedQty: 10 })),
      rowFromLine(line({ id: 3, asnLineId: 5, expectedQty: 40, receivedQty: 40, documentExpectedQty: 100, splitCount: 2 })),
      rowFromLine(line({ id: 4, sku: 'X-9', receivedQty: 1 })),
    ]
    const items = groupLineRows(rows)
    expect(items.map((i) => (i.kind === 'group' ? `G${i.asnLineId}` : `${i.row.lineId}${i.part ? `/p${i.part}` : ''}`))).toEqual(['G5', '1/p1', '3/p2', '2', '4'])
    const head = items[0] as LineGroupHead
    expect(head).toMatchObject({ key: 'doc-5', sku: 'A-1', productName: 'Tornillo', documentExpected: 100, received: 100, parts: 2 })
    expect(groupVariance(head)).toBe(0)
    expect((items[2] as LineGridLine).group).toBe(head)
  })

  it('la suma sigue lo que se teclea; de más o de menos sale en la fila principal', () => {
    const a = rowFromLine(line({ id: 1, asnLineId: 5, expectedQty: 60, receivedQty: 60, documentExpectedQty: 100 }))
    const b = onReceivedInput(rowFromLine(line({ id: 2, asnLineId: 5, expectedQty: 40, receivedQty: 40, documentExpectedQty: 100 })), '45', false)
    const head = groupLineRows([a, b])[0] as LineGroupHead
    expect(head.received).toBe(105)
    expect(groupVariance(head)).toBe(5)
    const empty = onReceivedInput(b, '', false)
    expect((groupLineRows([a, empty])[0] as LineGroupHead).received).toBe(60)
  })

  it('sin documentExpectedQty del servidor: la suma de lo esperado de las hermanas', () => {
    const rows = [rowFromLine(line({ id: 1, asnLineId: 5, expectedQty: 6 })), rowFromLine(line({ id: 2, asnLineId: 5, expectedQty: 4 }))]
    expect((groupLineRows(rows)[0] as LineGroupHead).documentExpected).toBe(10)
  })

  it('siblingCount', () => {
    const rows = [rowFromLine(line({ id: 1, asnLineId: 5 })), rowFromLine(line({ id: 2, asnLineId: 5 })), rowFromLine(line({ id: 3 }))]
    expect(siblingCount(rows, rows[0])).toBe(2)
    expect(siblingCount(rows, rows[2])).toBe(1)
  })
})
