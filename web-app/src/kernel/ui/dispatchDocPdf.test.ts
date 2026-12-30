// Lote 264 — documento de despacho (DSP-#####) en PDF: dirección o «Recoge», zona y día de salida, filas con lotes (pieza del kit), IVU por componente y totales en
// dinero de la compañía, los dos códigos Code 128 (orden y documento) decodificables, nombre del archivo, pie por documento y el PDF en memoria (uno y varios).
import { beforeAll, describe, expect, it } from 'vitest'
import { setLang } from '../i18n/i18n'
import { BARCODE_MIN_MODULE_MM } from './barcodeReportPdf'
import { code128Values } from './code128'
import { pdfSafeText } from './exportTable'
import {
  DISPATCH_DOC_MAX_MODULE_MM,
  dispatchDocAddress,
  dispatchDocBarcodes,
  dispatchDocDay,
  dispatchDocDiscount,
  dispatchDocFileName,
  dispatchDocModuleMm,
  dispatchDocPackLines,
  dispatchDocPageText,
  dispatchDocRows,
  dispatchDocTotals,
  dispatchDocZone,
  isPickup,
  renderDispatchDocsPdf,
  type DispatchDocData,
} from './dispatchDocPdf'

beforeAll(() => setLang('es'))

/** Cómo queda un texto dentro del PDF sin comprimir (Latin-1 seguro y paréntesis escapados). */
const inPdf = (s: string) => pdfSafeText(s).replace(/([()\\])/g, '\\$1')

const DOC: DispatchDocData = {
  publicId: 'dddddddd-0000-0000-0000-000000000001',
  number: 'DSP-00007',
  printCount: 2,
  orderPublicId: 'oooooooo-0000-0000-0000-000000000001',
  orderNumber: 'OV-00012',
  orderStatus: 'REQUESTED',
  orderStatusLabel: 'Solicitada',
  requestedAtUtc: '2026-12-09T14:30:00',
  requiredDate: '2026-12-10',
  isUrgent: true,
  notes: 'Entregar por la puerta de atrás',
  clientName: 'Colmado La Isla',
  clientCode: 'C-0042',
  warehouseName: 'Principal',
  deliveryMode: 'DELIVERY',
  consigneeName: 'Almacén La Isla',
  addressLine1: 'Carr. 2 km 5',
  addressLine2: null,
  city: 'Ponce',
  state: 'PR',
  postalCode: '00716',
  dispatchZoneCode: 'Z-SUR',
  dispatchZoneName: 'Sur',
  zoneGroupCode: 'ISLA',
  dispatchDate: '2026-12-10',
  dispatchDay: 'LATER',
  lines: [
    {
      lineNo: 1,
      sku: 'GUANTE-M',
      productName: 'Guantes de nitrilo M',
      lots: [{ sku: 'GUANTE-M', lotNumber: 'L264-A', expiryDate: '2027-03-31', quantity: 3 }],
      quantity: 3,
      unitPrice: 9.5,
      amount: 28.5,
      taxAmount: 3.08,
      isTaxExempt: false,
    },
    {
      lineNo: 2,
      sku: 'KIT-1',
      productName: 'Kit de primeros auxilios',
      lots: [{ sku: 'VENDA-01', lotNumber: 'V-9', expiryDate: null, quantity: 1 }],
      quantity: 1,
      unitPrice: 1234.5,
      amount: 1234.5,
      taxAmount: 0,
      isTaxExempt: true,
    },
  ],
  taxes: [
    { kind: 'STATE', label: 'IVU estatal', percent: 10.5, amount: 2.99, isExempt: false },
    { kind: 'MUNICIPAL', label: 'IVU municipal', percent: 1, amount: 0.29, isExempt: false },
  ],
  subtotal: 1263,
  taxAmount: 3.28,
  shippingCharge: 10,
  shippingTaxAmount: 0.2,
  total: 1276.28,
}

describe('dispatchDocPdf · contenido', () => {
  it('a dónde va: la dirección del consignatario o «Recoge» (sin dirección)', () => {
    expect(dispatchDocAddress(DOC)).toEqual(['Almacén La Isla', 'Carr. 2 km 5', 'Ponce, PR 00716'])
    const pickup = { ...DOC, deliveryMode: 'PICKUP' }
    expect(isPickup(pickup)).toBe(true)
    expect(dispatchDocAddress(pickup)).toEqual(['Recoge (no sale camión)'])
    expect(dispatchDocAddress({ ...DOC, consigneeName: null, addressLine1: null, city: null, state: null, postalCode: null })).toEqual(['—'])
  })

  it('zona: «CÓDIGO · Nombre», «Sin zona» o «Recoge»', () => {
    expect(dispatchDocZone(DOC)).toBe('Z-SUR · Sur')
    expect(dispatchDocZone({ ...DOC, dispatchZoneName: 'Z-SUR' })).toBe('Z-SUR')
    expect(dispatchDocZone({ ...DOC, dispatchZoneCode: null })).toBe('Sin zona')
    expect(dispatchDocZone({ ...DOC, deliveryMode: 'PICKUP' })).toBe('Recoge (no sale camión)')
  })

  it('día de salida: «Sale hoy», «Sale el {fecha larga}» y, ya despachada, su día', () => {
    expect(dispatchDocDay({ ...DOC, dispatchDay: 'TODAY' }, 'es')).toBe('Sale hoy')
    expect(dispatchDocDay(DOC, 'es')).toBe('Sale el jueves, 10 de diciembre de 2026')
    expect(dispatchDocDay({ ...DOC, dispatchDay: null }, 'es')).toBe('jueves, 10 de diciembre de 2026')
    expect(dispatchDocDay({ ...DOC, dispatchDay: null, dispatchDate: null }, 'es')).toBe('—')
  })

  it('filas: cantidad, precio, importe e IVU en dinero; lotes con vencimiento; la pieza del kit con su SKU; exento', () => {
    const rows = dispatchDocRows(DOC, 'es')
    expect(rows[0]).toMatchObject({ no: '1', sku: 'GUANTE-M', qty: '3', price: '$9.50', amount: '$28.50', tax: '$3.08' })
    expect(rows[0].product).toEqual(['Guantes de nitrilo M', 'Lote L264-A · vence 03/31/2027 · 3'])
    expect(rows[1].product[1]).toBe('VENDA-01 · Lote V-9 · 1')
    expect(rows[1]).toMatchObject({ amount: '$1,234.50', tax: 'Exento' })
  })

  it('2026-12-30: bajo la cantidad, su equivalente en el empaque de despacho; solo si llega a un empaque completo', () => {
    expect(dispatchDocPackLines(20, 'Paquete', 6)).toEqual(['= 3 × Paquete de 6', '+ 2 sueltas'])
    expect(dispatchDocPackLines(18, 'Paquete', 6)).toEqual(['= 3 × Paquete de 6'])
    expect(dispatchDocPackLines(1.5, 'Bolsa', 0.5)).toEqual(['= 3 × Bolsa de 0.5'])
    expect(dispatchDocPackLines(0.3, 'Bolsa', 0.1)).toEqual(['= 3 × Bolsa de 0.1'])   // sin errores de coma flotante
    expect(dispatchDocPackLines(5, 'Paquete', 6)).toEqual([])   // no llega a uno
    expect(dispatchDocPackLines(20, null, null)).toEqual([])   // sin empaque
    const rows = dispatchDocRows({ ...DOC, lines: [{ ...DOC.lines![0], quantity: 20, dispatchPackUomName: 'Paquete', dispatchPackQty: 6 }, DOC.lines![1]] }, 'es')
    expect(rows.map((r) => [r.qty, r.pack])).toEqual([['20', ['= 3 × Paquete de 6', '+ 2 sueltas']], ['1', []]])
  })

  it('totales: subtotal, cada componente del IVU con su %, IVU total, envío y total (dólares y centavos)', () => {
    expect(dispatchDocTotals(DOC, 'es')).toEqual([
      { label: 'Subtotal', value: '$1,263.00', kind: 'plain' },
      { label: 'IVU estatal (10.5%)', value: '$2.99', kind: 'tax' },
      { label: 'IVU municipal (1%)', value: '$0.29', kind: 'tax' },
      { label: 'IVU total', value: '$3.28', kind: 'plain' },
      { label: 'Envío', value: '$10.00', kind: 'plain' },
      { label: 'Total', value: '$1,276.28', kind: 'total' },
    ])
    // sin envío no hay renglón de envío
    expect(dispatchDocTotals({ ...DOC, shippingCharge: 0, taxes: [] }, 'es').map((r) => r.label)).toEqual(['Subtotal', 'IVU total', 'Total'])
  })

  it('O19: con precio por paquete, importe, descuento y neto por renglón y en los totales; sin descuento, lo de siempre', () => {
    const line = { lineNo: 1, sku: 'GUA', productName: 'Guantes', quantity: 7, unitPrice: 2, lineAmount: 14, discountAmount: 2, amount: 12, taxAmount: 0, isTaxExempt: true }
    const doc: DispatchDocData = { ...DOC, lines: [line, { ...line, lineNo: 2, quantity: 1, lineAmount: 2, discountAmount: 0, amount: 2 }], subtotal: 14, taxes: [], taxAmount: 0, shippingCharge: 0, total: 14 }
    expect(dispatchDocRows(doc, 'es').map((r) => [r.price, r.amount, r.discount, r.net])).toEqual([['$2.00', '$14.00', '-$2.00', '$12.00'], ['$2.00', '$2.00', '—', '$2.00']])
    expect(dispatchDocTotals(doc, 'es').map((r) => [r.label, r.value])).toEqual([['Importe', '$16.00'], ['Descuento por paquete', '-$2.00'], ['Subtotal', '$14.00'], ['IVU total', '$0.00'], ['Total', '$14.00']])
    expect(dispatchDocDiscount(DOC)).toBe(0)
    expect(dispatchDocTotals(DOC, 'es')[0].label).toBe('Subtotal')
  })

  it('códigos: el número de la orden y el del documento, decodificables y con módulo entre 0.25 y 0.5 mm', () => {
    const codes = dispatchDocBarcodes(DOC)
    expect(codes.map((c) => c.value)).toEqual(['OV-00012', 'DSP-00007'])
    expect(codes.map((c) => c.caption)).toEqual(['Orden OV-00012', 'Documento DSP-00007'])
    for (const c of codes) {
      expect(c.symbol?.text).toBe(c.value)
      expect(c.symbol?.values).toEqual([...code128Values(c.value), c.symbol!.checksum])
      const mm = dispatchDocModuleMm(c)!
      expect(mm).toBeGreaterThanOrEqual(BARCODE_MIN_MODULE_MM - 1e-9)
      expect(mm).toBeLessThanOrEqual(DISPATCH_DOC_MAX_MODULE_MM + 1e-9)
    }
    // un número con un carácter que Code 128 no admite queda solo como texto
    expect(dispatchDocBarcodes({ ...DOC, number: 'DSP-Ñ1' })[1]).toMatchObject({ value: 'DSP-Ñ1', symbol: null })
    // sin número de documento solo va el de la orden
    expect(dispatchDocBarcodes({ ...DOC, number: null })).toHaveLength(1)
  })

  it('archivo y pie de página', () => {
    const d = new Date('2026-12-09T16:00:00Z')
    expect(dispatchDocFileName([DOC], d)).toBe('documento-de-despacho-dsp-00007-2026-12-09.pdf')
    expect(dispatchDocFileName([DOC, DOC, DOC], d)).toBe('documentos-de-despacho-3-2026-12-09.pdf')
    expect(dispatchDocPageText(DOC, 1, 2)).toBe('DSP-00007 · OV-00012 — Página 1 de 2')
  })
})

describe('dispatchDocPdf · documento en memoria', () => {
  it('uno: carta vertical con número, orden, urgente, cliente, dirección, zona, líneas, totales y pie', async () => {
    const doc = await renderDispatchDocsPdf({ docs: [DOC], company: 'Advance Depot', locale: 'es', printedAt: new Date('2026-12-09T16:00:00Z') }, { compress: false })
    expect(doc.getNumberOfPages()).toBe(1)
    expect(Math.round(doc.internal.pageSize.getWidth())).toBe(612)
    expect(Math.round(doc.internal.pageSize.getHeight())).toBe(792)
    const text = doc.output()
    for (const s of ['DSP-00007', 'Orden de venta OV-00012', 'URGENTE', 'Colmado La Isla', 'Carr. 2 km 5', 'Z-SUR · Sur', 'Nivel: ISLA', 'L264-A', '$1,276.28', 'IVU estatal (10.5%)', 'Advance Depot', 'Página 1 de 1', 'impresión n.º 2'])
      expect(text).toContain(inPdf(s))
  })

  it('2026-12-30: el equivalente en empaques sale impreso, en español y en inglés; sin él el documento no cambia', async () => {
    const packed = { ...DOC, lines: [{ ...DOC.lines![0], quantity: 20, dispatchPackUomName: 'Paquete', dispatchPackQty: 6 }, DOC.lines![1]] }
    const es = (await renderDispatchDocsPdf({ docs: [packed], locale: 'es' }, { compress: false })).output()
    expect(es).toContain(inPdf('= 3 × Paquete de 6'))
    expect(es).toContain(inPdf('+ 2 sueltas'))
    setLang('en')
    try {
      const en = (await renderDispatchDocsPdf({ docs: [packed], locale: 'en' }, { compress: false })).output()
      expect(en).toContain(inPdf('= 3 × Paquete of 6'))
      expect(en).toContain(inPdf('+ 2 loose'))
    } finally {
      setLang('es')
    }
    expect((await renderDispatchDocsPdf({ docs: [DOC], locale: 'es' }, { compress: false })).output()).not.toContain(inPdf('×'))
  })

  it('O19: las columnas «Descuento» y «Neto» salen impresas solo si hay descuento', async () => {
    const discounted: DispatchDocData = { ...DOC, lines: [{ lineNo: 1, sku: 'GUA', productName: 'Guantes', quantity: 7, unitPrice: 2, lineAmount: 14, discountAmount: 2, amount: 12, taxAmount: 0 }], subtotal: 12, taxes: [], taxAmount: 0, total: 12 }
    const raw = async (d: DispatchDocData) => (await renderDispatchDocsPdf({ docs: [d], locale: 'es', company: 'Advance' }, { compress: false })).output()
    const out = await raw(discounted)
    for (const text of ['(Descuento)', '(Neto)', '(-$2.00)', '($12.00)', '($14.00)', '(Descuento por paquete)']) expect(out).toContain(text)
    expect(await raw(DOC)).not.toContain('(Descuento)')
  })

  it('recogida: «Recoge» en lugar de la dirección', async () => {
    const doc = await renderDispatchDocsPdf({ docs: [{ ...DOC, deliveryMode: 'PICKUP', isUrgent: false }], locale: 'es' }, { compress: false })
    const text = doc.output()
    expect(text).toContain(inPdf('Recoge (no sale camión)'))
    expect(text).not.toContain('Carr. 2 km 5')
    expect(text).not.toContain('URGENTE')
  })

  it('«Imprimir todas»: un solo PDF, cada documento en hoja nueva con su propio «Página X de Y»', async () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ lineNo: i + 1, sku: `SKU-${i}`, productName: `Producto ${i}`, lots: [], quantity: 1, unitPrice: 1, amount: 1, taxAmount: 0, isTaxExempt: false }))
    const long = { ...DOC, number: 'DSP-00008', orderNumber: 'OV-00013', lines: many }
    const doc = await renderDispatchDocsPdf({ docs: [DOC, long], locale: 'es' }, { compress: false })
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(3)
    const text = doc.output()
    expect(text).toContain(inPdf('DSP-00007 · OV-00012 — Página 1 de 1'))
    expect(text).toContain(inPdf('DSP-00008 · OV-00013 — Página 1 de 2'))
    expect(text).toContain(inPdf('DSP-00008 · OV-00013 — Página 2 de 2'))
  })

  it('en inglés: textos del documento en inglés', async () => {
    setLang('en')
    try {
      const doc = await renderDispatchDocsPdf({ docs: [{ ...DOC, deliveryMode: 'PICKUP' }], locale: 'en' }, { compress: false })
      const text = doc.output()
      expect(text).toContain('Sales order OV-00012')
      expect(text).toContain(inPdf('Pickup (no truck)'))
      expect(text).toContain('Page 1 of 1')
    } finally {
      setLang('es')
    }
  })
})
