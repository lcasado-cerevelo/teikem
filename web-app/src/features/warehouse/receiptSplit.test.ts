// Lote 262 — reparto de una línea del recibo (`POST …/split`): partes iniciales, validación (mensajes exactos), cuerpo y errores del servidor.
import { describe, expect, it } from 'vitest'
import type { components } from '../../kernel/api/schema'
import { rowFromLine } from './receiptLineEdit'
import {
  canAddPart,
  canSplitRow,
  initialSplitParts,
  partFromLine,
  splitContextOf,
  splitFieldFor,
  splitPartIssues,
  splitRequestBody,
  splitTotal,
  SPLIT_MAX_PARTS,
} from './receiptSplit'

type LineDto = components['schemas']['ReceiptLineDto']
const line = (over: Partial<LineDto> = {}): LineDto => ({
  id: 7,
  asnLineId: 9,
  productPublicId: 'P1',
  sku: 'MPR-30212',
  productName: 'Jarabe',
  trackingTypeCode: 'LOT',
  expectedQty: 100,
  receivedQty: 60,
  lotNumber: 'SIM-A',
  expiryDate: '2027-01-03',
  targetBinId: 70,
  allocatedToCrossDock: 0,
  postedQty: 0,
  ...over,
})

describe('canSplitRow: todo recibo abierto, sin serie ni cruce de plataforma', () => {
  it('con documento o sin él, por lote o sin seguimiento', () => {
    expect(canSplitRow(rowFromLine(line()))).toBe(true)
    expect(canSplitRow(rowFromLine(line({ asnLineId: null, trackingTypeCode: 'NONE' })))).toBe(true)
    expect(canSplitRow(rowFromLine(line({ trackingTypeCode: 'SERIAL' })))).toBe(false)
    expect(canSplitRow(rowFromLine(line({ allocatedToCrossDock: 2 })))).toBe(false)
    expect(canSplitRow({ ...rowFromLine(line()), lineId: null })).toBe(false)
  })
})

describe('partes iniciales', () => {
  it('la 1 con lo recibido; la 2 con lo que falta; las dos con el lote, el vencimiento y la posición de la línea', () => {
    expect(initialSplitParts(line())).toEqual([
      { receivedQty: 60, targetBinId: '70', lot: 'SIM-A', expiryDate: '2027-01-03' },
      { receivedQty: 40, targetBinId: '70', lot: 'SIM-A', expiryDate: '2027-01-03' },
    ])
    expect(initialSplitParts(line({ receivedQty: 0, expectedQty: null, lotNumber: null, expiryDate: null, targetBinId: null }))).toEqual([
      { receivedQty: null, targetBinId: '', lot: '', expiryDate: '' },
      { receivedQty: null, targetBinId: '', lot: '', expiryDate: '' },
    ])
    expect(partFromLine(line(), 5).receivedQty).toBe(5)
  })
  it('hasta 20 partes y 200 líneas en el recibo', () => {
    expect(canAddPart(2, 10)).toBe(true)
    expect(canAddPart(SPLIT_MAX_PARTS, 10)).toBe(false)
    expect(canAddPart(3, 198)).toBe(false)
    expect(canAddPart(2, 197)).toBe(true)
  })
})

describe('splitPartIssues', () => {
  const ctx = splitContextOf(line(), false)
  const ok = initialSplitParts(line())
  it('partes válidas: sin errores; suma', () => {
    expect(splitPartIssues(ok, ctx)).toEqual([])
    expect(splitTotal(ok)).toBe(100)
    expect(splitTotal([{ ...ok[0], receivedQty: null }, ok[1]])).toBe(40)
  })
  it('cantidad obligatoria; lote obligatorio si recibe; vencimiento obligatorio con lote (mensajes exactos)', () => {
    const parts = [
      { ...ok[0], receivedQty: null },
      { ...ok[1], lot: '' },
      { ...ok[1], expiryDate: '' },
    ]
    expect(splitPartIssues(parts, ctx)).toEqual([
      { index: 0, field: 'receivedQty', key: 'warehouse.lineRules.receivedQtyRequired', params: undefined },
      { index: 1, field: 'lot', key: 'warehouse.lineRules.lotRequired', params: { sku: 'MPR-30212' } },
      { index: 2, field: 'expiryDate', key: 'warehouse.lineRules.lotExpiryRequired', params: { sku: 'MPR-30212' } },
    ])
  })
  it('devolución: no exige el vencimiento en la pantalla', () => {
    expect(splitPartIssues([ok[0], { ...ok[1], expiryDate: '' }], splitContextOf(line(), true))).toEqual([])
  })
  it('producto sin lote: ni lote ni vencimiento (se ignoran)', () => {
    const none = splitContextOf(line({ trackingTypeCode: 'NONE' }), false)
    expect(splitPartIssues([{ ...ok[0], lot: 'X', expiryDate: '' }, ok[1]], none)).toEqual([])
  })
  it('con tandas, la parte 1 no baja de lo asentado', () => {
    const posted = splitContextOf(line({ postedQty: 50 }), false)
    expect(splitPartIssues([{ ...ok[0], receivedQty: 30 }, ok[1]], posted)).toEqual([
      { index: 0, field: 'receivedQty', key: 'warehouse.receipts.split.errors.belowPosted', params: { n: 50 } },
    ])
  })
})

describe('splitRequestBody', () => {
  it('cantidad, posición elegida y lote con vencimiento (solo productos por lote)', () => {
    const ctx = splitContextOf(line(), false)
    expect(
      splitRequestBody(
        [
          { receivedQty: 60, targetBinId: '70', lot: ' SIM-A ', expiryDate: '2027-01-03' },
          { receivedQty: 40, targetBinId: '', lot: 'SIM-B', expiryDate: '2027-09-01' },
        ],
        ctx,
        'AA==',
      ),
    ).toEqual({
      parts: [
        { receivedQty: 60, targetBinId: 70, lot: { number: 'SIM-A', expiryDate: '2027-01-03' } },
        { receivedQty: 40, lot: { number: 'SIM-B', expiryDate: '2027-09-01' } },
      ],
      rowVersion: 'AA==',
    })
    const none = splitContextOf(line({ trackingTypeCode: 'NONE' }), false)
    expect(splitRequestBody([{ receivedQty: 3, targetBinId: '', lot: 'X', expiryDate: '' }], none, null)).toEqual({ parts: [{ receivedQty: 3 }], rowVersion: null })
  })
})

describe('splitFieldFor: errores del servidor bajo el campo de su parte', () => {
  it('parts[i].… → parts.i.…; lo demás se queda como venía', () => {
    expect(splitFieldFor('parts[1].receivedQty')).toBe('parts.1.receivedQty')
    expect(splitFieldFor('parts[0]')).toBe('parts.0.receivedQty')
    expect(splitFieldFor('parts[2].lot')).toBe('parts.2.lot')
    expect(splitFieldFor('parts[2].lot.number')).toBe('parts.2.lot')
    expect(splitFieldFor('parts[2].lot.expiryDate')).toBe('parts.2.expiryDate')
    expect(splitFieldFor('parts[3].targetBinCode')).toBe('parts.3.targetBinId')
    expect(splitFieldFor('parts[3].targetBinId')).toBe('parts.3.targetBinId')
    expect(splitFieldFor('parts')).toBeNull()
    expect(splitFieldFor('rowVersion')).toBeNull()
  })
})
