import {
  addSerial,
  attachDamage,
  buildLine,
  buildReceiptBody,
  buildReceiptPartBody,
  newClientKey,
  partBlock,
  stagingOverflow,
  canAddLine,
  DAMAGE_CAUSE_OTHER,
  damageBlock,
  draftDamagedQty,
  draftExpiry,
  draftQuantity,
  docLotPrefill,
  type DocLotLine,
  type DraftLine,
  EXPIRY_WARNING_DAYS,
  expiryWarning,
  linesMissingTarget,
  lotBlock,
  newLineDraft,
  parseReceivingMode,
  removeSerial,
  requiresLot,
  requiresSerials,
  validateDamageBin,
  validateTargetBin,
} from './receiveLogic'
import { PR_FORMAT } from '../../kernel/format/settings'

const NONE_PRODUCT = { publicId: 'p1', sku: 'SKU-1', name: 'Producto 1', trackingTypeCode: 'NONE' as const }
const LOT_PRODUCT = { publicId: 'p2', sku: 'SKU-2', name: 'Producto 2', trackingTypeCode: 'LOT' as const }
const SERIAL_PRODUCT = { publicId: 'p3', sku: 'SKU-3', name: 'Producto 3', trackingTypeCode: 'SERIAL' as const }

describe('newLineDraft', () => {
  it('arranca con cantidad 1 y sin lote ni series', () => {
    const draft = newLineDraft(NONE_PRODUCT)
    expect(draft).toMatchObject({ qtyText: '1', lot: '', expiry: '', serials: [] })
  })
})

describe('requiresLot / requiresSerials', () => {
  it('solo LOT pide lote y solo SERIAL pide series', () => {
    expect(requiresLot(newLineDraft(LOT_PRODUCT))).toBe(true)
    expect(requiresSerials(newLineDraft(LOT_PRODUCT))).toBe(false)
    expect(requiresLot(newLineDraft(SERIAL_PRODUCT))).toBe(false)
    expect(requiresSerials(newLineDraft(SERIAL_PRODUCT))).toBe(true)
    expect(requiresLot(newLineDraft(NONE_PRODUCT))).toBe(false)
  })
})

describe('canAddLine', () => {
  it('NONE: necesita una cantidad mayor que 0', () => {
    expect(canAddLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '0' })).toBe(false)
    expect(canAddLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '' })).toBe(false)
    expect(canAddLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '3' })).toBe(true)
    expect(canAddLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '2,5' })).toBe(true)
  })

  it('LOT: necesita cantidad, el número de lote y su vencimiento (Lote 262: los dos obligatorios)', () => {
    const draft = newLineDraft(LOT_PRODUCT)
    expect(canAddLine(draft)).toBe(false)
    expect(canAddLine({ ...draft, lot: 'L-001' })).toBe(false)
    expect(canAddLine({ ...draft, lot: 'L-001', expiry: '01/31/2027' })).toBe(true)
    expect(canAddLine({ ...draft, lot: '   ', expiry: '01/31/2027' })).toBe(false)
    expect(canAddLine({ ...draft, lot: 'L-001', expiry: '01/31/2027', qtyText: '0' })).toBe(false)
  })

  it('SERIAL: necesita al menos un número de serie (la cantidad no importa)', () => {
    const draft = newLineDraft(SERIAL_PRODUCT)
    expect(canAddLine(draft)).toBe(false)
    expect(canAddLine(addSerial(draft, 'SN-1'))).toBe(true)
  })
})

describe('addSerial / removeSerial', () => {
  it('no agrega vacíos ni repetidos; quita por valor', () => {
    let draft = newLineDraft(SERIAL_PRODUCT)
    draft = addSerial(draft, ' SN-1 ')
    draft = addSerial(draft, 'SN-1')
    draft = addSerial(draft, '   ')
    draft = addSerial(draft, 'SN-2')
    expect(draft.serials).toEqual(['SN-1', 'SN-2'])
    draft = removeSerial(draft, 'SN-1')
    expect(draft.serials).toEqual(['SN-2'])
  })
})

describe('buildLine', () => {
  it('NONE: cantidad numérica, sin lote ni series', () => {
    const line = buildLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '4' })
    expect(line).toEqual({
      productPublicId: 'p1',
      sku: 'SKU-1',
      productName: 'Producto 1',
      trackingTypeCode: 'NONE',
      receivedQty: 4,
      lotNumber: null,
      expiryDate: null,
      serialNumbers: null,
      targetBinCode: null,
      damagedQty: 0,
      damageCause: null,
      damageNote: null,
      damageBinCode: null,
      damageDiscard: false,
      damageDestination: null,
    })
  })

  it('LOT: incluye el lote y el vencimiento', () => {
    const line = buildLine({ ...newLineDraft(LOT_PRODUCT), qtyText: '10', lot: ' L-9 ', expiry: '2027-01-01' })
    expect(line.receivedQty).toBe(10)
    expect(line.lotNumber).toBe('L-9')
    expect(line.expiryDate).toBe('2027-01-01')
  })

  it('LOT: el vencimiento se escribe en el orden de fecha de la compañía (Puerto Rico: MM/DD/AAAA) y sale en ISO', () => {
    const line = buildLine({ ...newLineDraft(LOT_PRODUCT), qtyText: '10', lot: 'L-9', expiry: '01/31/2027' })
    expect(line.expiryDate).toBe('2027-01-31')
  })

  it('LOT: un vencimiento que no es una fecha real no deja agregar la línea (el servidor rechazaría el recibo)', () => {
    const draft = { ...newLineDraft(LOT_PRODUCT), qtyText: '10', lot: 'L-9', expiry: '31/01/2027' }
    expect(draftExpiry(draft, PR_FORMAT)).toBeNull()
    expect(canAddLine(draft)).toBe(false)
    expect(draftExpiry({ expiry: '31/01/2027' }, { ...PR_FORMAT, dateOrder: 'DMY' })).toBe('2027-01-31')
    // Lote 262: vacío tampoco (antes era opcional)
    expect(canAddLine({ ...draft, expiry: '' })).toBe(false)
    expect(canAddLine({ ...draft, expiry: '   ' })).toBe(false)
  })

  it('SERIAL: la cantidad es el número de series capturadas', () => {
    let draft = newLineDraft(SERIAL_PRODUCT)
    draft = addSerial(draft, 'A')
    draft = addSerial(draft, 'B')
    draft = addSerial(draft, 'C')
    const line = buildLine(draft)
    expect(line.receivedQty).toBe(3)
    expect(line.serialNumbers).toEqual(['A', 'B', 'C'])
    expect(line.lotNumber).toBeNull()
  })
})

describe('buildReceiptBody', () => {
  const LINE = buildLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '2' })

  it('recibo ciego: sin orden ni aviso', () => {
    const body = buildReceiptBody('wh-1', null, [LINE])
    expect(body).toMatchObject({ warehousePublicId: 'wh-1', purchaseOrderPublicId: null, asnId: null, confirm: true, receivingMode: null })
    expect(body.lines).toEqual([
      {
        productPublicId: 'p1',
        receivedQty: 2,
        lot: null,
        serialNumbers: null,
        targetBinCode: null,
        damagedQty: null,
        damageCause: null,
        damageNote: null,
        damageBinCode: null,
        damageDiscard: null,
        damageFinalDestination: null,
      },
    ])
  })

  it('contra una orden de compra: manda purchaseOrderPublicId', () => {
    const body = buildReceiptBody('wh-1', { purchaseOrderPublicId: 'po-1' }, [LINE])
    expect(body.purchaseOrderPublicId).toBe('po-1')
    expect(body.asnId).toBeNull()
  })

  it('contra un aviso: manda asnId', () => {
    const body = buildReceiptBody('wh-1', { asnId: 42 }, [LINE])
    expect(body.asnId).toBe(42)
    expect(body.purchaseOrderPublicId).toBeNull()
  })

  it('Lote 269: con la fecha de recepción manda receivedDate y capturedAtUtc (recibo y parte); sin ella no manda nada (app vieja)', () => {
    const stamp = { receivedDate: '2026-12-09', capturedAtUtc: '2026-12-10T15:00:00.000Z' }
    expect(buildReceiptBody('wh-1', null, [LINE], null, null, stamp)).toMatchObject(stamp)
    expect(buildReceiptPartBody('wh-1', { asnId: 42 }, [LINE], 'k-1', null, stamp)).toMatchObject({ ...stamp, clientKey: 'k-1', asnId: 42 })
    expect(buildReceiptBody('wh-1', null, [LINE])).not.toHaveProperty('receivedDate')
    expect(buildReceiptPartBody('wh-1', { asnId: 42 }, [LINE], 'k-1')).not.toHaveProperty('capturedAtUtc')
  })

  it('una línea con lote arma el LotInput anidado', () => {
    const lotLine = buildLine({ ...newLineDraft(LOT_PRODUCT), qtyText: '5', lot: 'L-1' })
    const body = buildReceiptBody('wh-1', null, [lotLine])
    expect(body.lines[0].lot).toEqual({ number: 'L-1', expiryDate: null })
  })
})

// ------------------------------------------------------------------ Lote 16: recibo directo a posición

describe('parseReceivingMode', () => {
  it('solo reconoce PUTAWAY y DIRECT (sin distinguir mayúsculas); lo demás es sin modo', () => {
    expect(parseReceivingMode('DIRECT')).toBe('DIRECT')
    expect(parseReceivingMode(' putaway ')).toBe('PUTAWAY')
    expect(parseReceivingMode('HALF')).toBeNull()
    expect(parseReceivingMode(null)).toBeNull()
    expect(parseReceivingMode(undefined)).toBeNull()
  })
})

describe('canAddLine en recibo directo', () => {
  it('sin posición destino no se puede agregar; con ella sí; con acomodo no la pide', () => {
    const draft = { ...newLineDraft(NONE_PRODUCT), qtyText: '3' }
    expect(canAddLine(draft, true)).toBe(false)
    expect(canAddLine({ ...draft, targetBinCode: 'RSV-A-01' }, true)).toBe(true)
    expect(canAddLine(draft, false)).toBe(true)
    expect(canAddLine(draft)).toBe(true)
  })

  it('la posición destino no suple una cantidad inválida ni el lote que falta', () => {
    expect(canAddLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '0', targetBinCode: 'R-01' }, true)).toBe(false)
    expect(canAddLine({ ...newLineDraft(LOT_PRODUCT), targetBinCode: 'R-01' }, true)).toBe(false)
    // ni el vencimiento que falta (Lote 262)
    expect(canAddLine({ ...newLineDraft(LOT_PRODUCT), lot: 'L-1', targetBinCode: 'R-01' }, true)).toBe(false)
    expect(canAddLine({ ...newLineDraft(LOT_PRODUCT), lot: 'L-1', expiry: '2027-01-31', targetBinCode: 'R-01' }, true)).toBe(true)
  })
})

describe('draftQuantity', () => {
  it('series = cuántas; si no, la cantidad escrita (0 si no es válida)', () => {
    expect(draftQuantity({ ...newLineDraft(NONE_PRODUCT), qtyText: '2,5' })).toBe(2.5)
    expect(draftQuantity({ ...newLineDraft(NONE_PRODUCT), qtyText: 'x' })).toBe(0)
    expect(draftQuantity(addSerial(addSerial(newLineDraft(SERIAL_PRODUCT), 'A'), 'B'))).toBe(2)
  })
})

describe('buildLine con posición destino', () => {
  it('copia la posición destino (recortada) en la línea, también con series', () => {
    expect(buildLine({ ...newLineDraft(NONE_PRODUCT), targetBinCode: ' R-01 ' }).targetBinCode).toBe('R-01')
    expect(buildLine({ ...addSerial(newLineDraft(SERIAL_PRODUCT), 'A'), targetBinCode: 'Q-01' }).targetBinCode).toBe('Q-01')
  })
})

describe('validateTargetBin', () => {
  const BINS = [
    { code: 'RSV-A-01', zoneTypeCode: 'RESERVE', isActive: true },
    { code: 'QUA-01', zoneTypeCode: 'QUARANTINE', isActive: true },
    { code: 'STG-01', zoneTypeCode: 'STAGING', isActive: true },
    { code: 'XD-01', zoneTypeCode: 'CROSSDOCK', isActive: true },
    { code: 'OLD-01', zoneTypeCode: 'RESERVE', isActive: false },
    { code: 'SIN-ZONA', zoneTypeCode: null, isActive: true },
  ]

  it('acepta una posición de guardado activa y devuelve su código como está en la lista', () => {
    expect(validateTargetBin('rsv-a-01 ', BINS)).toEqual({ ok: true, code: 'RSV-A-01' })
    expect(validateTargetBin('SIN-ZONA', BINS)).toEqual({ ok: true, code: 'SIN-ZONA' })
  })

  it('la cuarentena sí puede ser destino (D5-A)', () => {
    expect(validateTargetBin('QUA-01', BINS)).toEqual({ ok: true, code: 'QUA-01' })
  })

  it('rechaza recepción (STAGING) y cruce de plataforma (CROSSDOCK)', () => {
    expect(validateTargetBin('STG-01', BINS)).toEqual({ ok: false, reason: 'notStorage' })
    expect(validateTargetBin('XD-01', BINS)).toEqual({ ok: false, reason: 'notStorage' })
  })

  it('una posición desactivada no sirve; una que no está, tampoco', () => {
    expect(validateTargetBin('OLD-01', BINS)).toEqual({ ok: false, reason: 'inactive' })
    expect(validateTargetBin('ZZ', BINS)).toEqual({ ok: false, reason: 'notFound' })
    expect(validateTargetBin('   ', BINS)).toEqual({ ok: false, reason: 'notFound' })
    expect(validateTargetBin('RSV-A-01', [])).toEqual({ ok: false, reason: 'notFound' })
  })
})

describe('linesMissingTarget', () => {
  it('cuenta las líneas sin posición destino', () => {
    const a = buildLine({ ...newLineDraft(NONE_PRODUCT), targetBinCode: 'R-01' })
    const b = buildLine(newLineDraft(NONE_PRODUCT))
    expect(linesMissingTarget([a, b, b])).toBe(2)
    expect(linesMissingTarget([a])).toBe(0)
  })
})

describe('lotBlock (Lote 262: lote y vencimiento obligatorios)', () => {
  const lot = newLineDraft(LOT_PRODUCT)

  it('dice qué falta, en orden: número de lote, vencimiento, vencimiento válido', () => {
    expect(lotBlock({ ...lot, lot: '', expiry: '' }, PR_FORMAT)).toBe('lot')
    expect(lotBlock({ ...lot, lot: ' ', expiry: '01/31/2027' }, PR_FORMAT)).toBe('lot')
    expect(lotBlock({ ...lot, lot: 'L-1', expiry: '' }, PR_FORMAT)).toBe('expiryRequired')
    expect(lotBlock({ ...lot, lot: 'L-1', expiry: '  ' }, PR_FORMAT)).toBe('expiryRequired')
    expect(lotBlock({ ...lot, lot: 'L-1', expiry: '31/01/2027' }, PR_FORMAT)).toBe('expiryInvalid')
    expect(lotBlock({ ...lot, lot: 'L-1', expiry: '02/30/2027' }, PR_FORMAT)).toBe('expiryInvalid')
    expect(lotBlock({ ...lot, lot: 'L-1', expiry: '01/31/2027' }, PR_FORMAT)).toBeNull()
    expect(lotBlock({ ...lot, lot: 'L-1', expiry: '2027-01-31' }, PR_FORMAT)).toBeNull()
  })

  it('productos sin lote o con serie: nada que pedir', () => {
    expect(lotBlock(newLineDraft(NONE_PRODUCT), PR_FORMAT)).toBeNull()
    expect(lotBlock(newLineDraft(SERIAL_PRODUCT), PR_FORMAT)).toBeNull()
  })
})

describe('expiryWarning (Lote 262, decisión 4: solo aviso)', () => {
  it('vencido, por vencer a 30 días o menos (contando hoy), o nada', () => {
    expect(EXPIRY_WARNING_DAYS).toBe(30)
    expect(expiryWarning('2026-12-08', '2026-12-09')).toEqual({ kind: 'expired' })
    expect(expiryWarning('2026-12-09', '2026-12-09')).toEqual({ kind: 'soon', days: 0 })
    expect(expiryWarning('2027-01-08', '2026-12-09')).toEqual({ kind: 'soon', days: 30 })
    expect(expiryWarning('2027-01-09', '2026-12-09')).toBeNull()
    expect(expiryWarning(null, '2026-12-09')).toBeNull()
  })
})

describe('docLotPrefill (Lote 262: lote y vencimiento que trae el aviso)', () => {
  const doc = (productPublicId: string, lotNumber: string | null, expiryDate: string | null, expectedQty: number, postedQty = 0): DocLotLine => ({
    productPublicId,
    lotNumber,
    expiryDate,
    expectedQty,
    postedQty,
  })
  const got = (productPublicId: string, lotNumber: string | null, receivedQty: number) => ({ productPublicId, lotNumber, receivedQty })

  it('propone el lote y el vencimiento de la línea del aviso de ese producto', () => {
    expect(docLotPrefill([doc('p1', null, null, 5), doc('p2', 'L-1', '2027-03-31', 10)], 'p2', [])).toEqual({ lot: 'L-1', expiryDate: '2027-03-31' })
  })

  it('un aviso viejo con lote y sin fecha propone solo el lote; sin lote en el documento no propone nada', () => {
    expect(docLotPrefill([doc('p2', 'L-1', null, 10)], 'p2', [])).toEqual({ lot: 'L-1', expiryDate: null })
    expect(docLotPrefill([doc('p2', null, null, 10)], 'p2', [])).toBeNull()
    expect(docLotPrefill([doc('p2', 'L-1', '2027-03-31', 10)], 'p9', [])).toBeNull()
    expect(docLotPrefill([], 'p2', [])).toBeNull()
  })

  it('dos lotes en el aviso: el primero con algo pendiente (descuenta lo ya recibido por partes y lo capturado de ese lote)', () => {
    const lines = [doc('p2', 'L-A', '2027-01-31', 6, 2), doc('p2', 'L-B', '2027-09-30', 4)]
    expect(docLotPrefill(lines, 'p2', [])?.lot).toBe('L-A')
    expect(docLotPrefill(lines, 'p2', [got('p2', 'l-a', 3)])?.lot).toBe('L-A')
    expect(docLotPrefill(lines, 'p2', [got('p2', 'l-a', 3), got('p2', 'L-A', 1)])).toEqual({ lot: 'L-B', expiryDate: '2027-09-30' })
    expect(docLotPrefill(lines, 'p2', [got('p2', 'L-A', 4), got('p2', 'L-B', 4)])).toBeNull()
  })
})

describe('buildReceiptBody con modo de recepción', () => {
  const direct = buildLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '8', targetBinCode: 'R-01' })

  it('directo: manda receivingMode DIRECT y la posición destino de cada línea', () => {
    const body = buildReceiptBody('wh-1', { asnId: 7 }, [direct], 'DIRECT')
    expect(body.receivingMode).toBe('DIRECT')
    expect(body.lines[0]).toMatchObject({ productPublicId: 'p1', receivedQty: 8, targetBinCode: 'R-01' })
  })

  it('con acomodo: manda PUTAWAY y ninguna posición destino', () => {
    const body = buildReceiptBody('wh-1', null, [direct], 'PUTAWAY')
    expect(body.receivingMode).toBe('PUTAWAY')
    expect(body.lines[0].targetBinCode).toBeNull()
  })

  it('recibo abierto antes de actualizar la app (sin modo): sin modo ni posiciones, el servidor lo trata con acomodo (D9-A)', () => {
    const body = buildReceiptBody('wh-1', null, [direct])
    expect(body.receivingMode).toBeNull()
    expect(body.lines[0].targetBinCode).toBeNull()
  })
})

describe('daño declarado en la captura', () => {
  const base = { ...newLineDraft(NONE_PRODUCT), qtyText: '10', damaged: true }

  it('sin marcar, no hay daño ni bloquea', () => {
    expect(damageBlock(newLineDraft(NONE_PRODUCT))).toBeNull()
    expect(draftDamagedQty(newLineDraft(NONE_PRODUCT))).toBe(0)
  })

  it('pide una cantidad mayor que 0 y no mayor que lo recibido, la razón y, con Otra, escribirla', () => {
    expect(damageBlock({ ...base, damagedQtyText: '0', damageCause: 'ARRIVED_DAMAGED' })).toBe('qty')
    expect(damageBlock({ ...base, damagedQtyText: '11', damageCause: 'ARRIVED_DAMAGED' })).toBe('qty')
    expect(damageBlock({ ...base, damagedQtyText: '3', damageCause: '' })).toBe('cause')
    expect(damageBlock({ ...base, damagedQtyText: '3', damageCause: DAMAGE_CAUSE_OTHER, damageNote: '  ' })).toBe('note')
    expect(damageBlock({ ...base, damagedQtyText: '3', damageCause: DAMAGE_CAUSE_OTHER, damageNote: 'se mojó' })).toBeNull()
    expect(damageBlock({ ...base, damagedQtyText: '3,5', damageCause: 'TRANSIT_ACCIDENT' })).toBeNull()
  })

  it('un daño incompleto no deja agregar la línea; completo sí', () => {
    expect(canAddLine({ ...base, damagedQtyText: '3', damageCause: '' })).toBe(false)
    expect(canAddLine({ ...base, damagedQtyText: '3', damageCause: 'TRANSIT_ACCIDENT' })).toBe(true)
  })

  it('los productos con serie no declaran daño aquí', () => {
    const serial = { ...addSerial(newLineDraft(SERIAL_PRODUCT), 'A'), damaged: true, damagedQtyText: '9' }
    expect(draftDamagedQty(serial)).toBe(0)
    expect(damageBlock(serial)).toBeNull()
  })

  it('attachDamage reparte lo dañado en orden sin pasar de lo que trae cada línea y devuelve lo que sobra', () => {
    const draft = { ...base, qtyText: '10', damagedQtyText: '7', damageCause: DAMAGE_CAUSE_OTHER, damageNote: ' se mojó ' }
    const lines = [buildLine({ ...draft, qtyText: '4', targetBinCode: 'R-01' }), buildLine({ ...draft, qtyText: '4', targetBinCode: 'R-02' })]
    const placed = attachDamage(draft, lines, { binCode: 'Q-01', discard: false })
    expect(placed.lines.map((l) => l.damagedQty)).toEqual([4, 3])
    expect(placed.leftover).toBe(0)
    expect(placed.lines[0]).toMatchObject({ damageCause: DAMAGE_CAUSE_OTHER, damageNote: 'se mojó', damageBinCode: 'Q-01', damageDiscard: false })
    expect(attachDamage(draft, [lines[0]], { binCode: null, discard: true, destination: 'DONATED' })).toMatchObject({ leftover: 3, lines: [{ damagedQty: 4, damageBinCode: null, damageDiscard: true, damageDestination: 'DONATED' }] })
  })

  it('la nota solo viaja con la causa Otra', () => {
    const draft = { ...base, damagedQtyText: '2', damageCause: 'ARRIVED_DAMAGED', damageNote: 'ruido' }
    expect(attachDamage(draft, [buildLine(draft)], { binCode: 'Q-01', discard: false }).lines[0].damageNote).toBeNull()
  })

  it('el cuerpo del envío lleva el daño de la línea (y nada si no hay)', () => {
    const draft = { ...base, damagedQtyText: '2', damageCause: 'TRANSIT_ACCIDENT' }
    const [damaged] = attachDamage(draft, [buildLine(draft)], { binCode: 'Q-01', discard: false }).lines
    const [discarded] = attachDamage(draft, [buildLine(draft)], { binCode: null, discard: true, destination: 'DONATED' }).lines
    const body = buildReceiptBody('wh-1', null, [damaged, discarded, buildLine({ ...newLineDraft(NONE_PRODUCT), qtyText: '1' })])
    expect(body.lines[0]).toMatchObject({ damagedQty: 2, damageCause: 'TRANSIT_ACCIDENT', damageBinCode: 'Q-01', damageDiscard: null })
    expect(body.lines[1]).toMatchObject({ damagedQty: 2, damageBinCode: null, damageDiscard: true, damageFinalDestination: 'DONATED' })
    expect(body.lines[2]).toMatchObject({ damagedQty: null, damageCause: null, damageBinCode: null, damageDiscard: null })
  })

  it('la posición de lo dañado puede ser de cualquier zona pero activa y existente', () => {
    const bins = [
      { code: 'Q-01', zoneTypeCode: 'QUARANTINE', isActive: true },
      { code: 'STG-01', zoneTypeCode: 'STAGING', isActive: true },
      { code: 'OLD', zoneTypeCode: 'STORAGE', isActive: false },
    ]
    expect(validateDamageBin('stg-01', bins)).toEqual({ ok: true, code: 'STG-01' })
    expect(validateDamageBin('OLD', bins)).toEqual({ ok: false, reason: 'inactive' })
    expect(validateDamageBin('NOPE', bins)).toEqual({ ok: false, reason: 'notFound' })
  })
})

// ------------------------------------------------------------------ Lote 175: recibir por partes
describe('recibir por partes (Lote 175)', () => {
  const line = (o: Partial<DraftLine> = {}): DraftLine => ({
    productPublicId: 'p1', sku: 'A', productName: 'A', trackingTypeCode: 'NONE', receivedQty: 3, lotNumber: null, expiryDate: null, serialNumbers: null,
    targetBinCode: null, damagedQty: 0, damageCause: null, damageNote: null, damageBinCode: null, damageDiscard: false, damageDestination: null, ...o,
  })
  it('una parte exige documento y acomodo; puede traer series y daño (Lote 187)', () => {
    expect(partBlock(null, [line()], null)).toBe('noDoc')
    expect(partBlock({ asnId: 5 }, [line()], 'DIRECT')).toBe('direct')
    expect(partBlock({ asnId: 5 }, [line({ serialNumbers: ['S1'] })], null)).toBeNull()
    expect(partBlock({ purchaseOrderPublicId: 'po' }, [line({ damagedQty: 1 })], 'PUTAWAY')).toBeNull()
    expect(partBlock({ asnId: 5 }, [line()], 'PUTAWAY')).toBeNull()
  })
  it('arma el cuerpo con la clave del envío, con series y daño', () => {
    const body = buildReceiptPartBody('wh', { asnId: 5 }, [line({ lotNumber: 'L1', expiryDate: '2027-01-01' })], 'k-1')
    expect(body).toMatchObject({ warehousePublicId: 'wh', asnId: 5, purchaseOrderPublicId: null, clientKey: 'k-1' })
    expect(body.lines).toEqual([{
      productPublicId: 'p1', receivedQty: 3, lot: { number: 'L1', expiryDate: '2027-01-01' }, serialNumbers: null,
      damagedQty: null, damageCause: null, damageNote: null, damageBinCode: null, damageDiscard: null, damageFinalDestination: null,
    }])
    const damaged = buildReceiptPartBody('wh', { asnId: 5 }, [line({ serialNumbers: ['S1', 'S2'], receivedQty: 2 }), line({ damagedQty: 1, damageCause: 'TRANSIT_ACCIDENT', damageNote: 'mojada', damageDiscard: true, damageDestination: 'SCRAP' })], 'k')
    expect(damaged.lines[0].serialNumbers).toEqual(['S1', 'S2'])
    expect(damaged.lines[1]).toMatchObject({ damagedQty: 1, damageCause: 'TRANSIT_ACCIDENT', damageDiscard: true, damageFinalDestination: 'SCRAP', damageBinCode: null })
    expect(buildReceiptPartBody('wh', { purchaseOrderPublicId: 'po' }, [line()], 'k').purchaseOrderPublicId).toBe('po')
  })
  it('genera claves v4 distintas', () => {
    const a = newClientKey()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(newClientKey()).not.toBe(a)
  })
  it('avisa que el staging se llena solo si tiene cupo y lo capturado no cabe', () => {
    expect(stagingOverflow(null, 100)).toBe(false)
    expect(stagingOverflow(10, 10)).toBe(false)
    expect(stagingOverflow(10, 11)).toBe(true)
  })
})
