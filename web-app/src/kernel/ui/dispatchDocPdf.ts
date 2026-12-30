// Lote 264 — documento de despacho de una orden de venta (número DSP-#####) en PDF, armado 100 % en el navegador con jsPDF + jspdf-autotable (import dinámico,
// como reportPdf/binSheetPdf). El servidor da el contenido (`POST /api/v1/sales-dispatch/documents`: número, orden, cliente, dirección o «Recoge», zona y día,
// líneas con sus lotes, IVU por componente y totales); aquí solo se pinta:
// - carta vertical; banda de la marca de la compañía (logo o «TEIKEM», compañía y el título del documento);
// - número DSP-##### en grande, la orden, «URGENTE» y dos códigos Code 128 (el número de la ORDEN y el del DOCUMENTO) para que la pistola escanee la hoja (Lote 265);
// - recuadros Cliente / Entregar en (o «Recoge») / Despacho (zona, nivel, día de salida, almacén) y las fechas y notas;
// - tabla de líneas (SKU, producto con sus lotes y vencimiento, cantidad, precio, importe —con precio por paquete, también descuento y neto—, IVU) con encabezado que se repite;
// - totales en dinero de la compañía (dólares y centavos): subtotal, IVU por componente, IVU total, envío y total;
// - pie de cada página: «DSP-… · OV-… — Página X de Y» (contada por documento), cuándo se imprimió y cuántas veces.
// «Imprimir todas» arma UN solo PDF con un documento tras otro (cada uno empieza en hoja nueva). Todo lo que decide el contenido es puro (se prueba sin DOM).
// Las fuentes estándar de jsPDF solo cubren Latin-1: todo texto pasa por `pdfSafeText`.
import type { jsPDF } from 'jspdf'
import type { components } from '../api/schema'
import { formatDate, formatDateLong, formatDateTime, formatMoney, formatNumber } from '../format/format'
import { t as translate } from '../i18n'
import { PT_PER_MM } from './barcodeReportPdf'
import { sheetModuleWidth } from './binSheetPdf'
import { CODE128_QUIET_ZONE, encodeCode128, isCode128Encodable, type Code128Symbol } from './code128'
import { exportFileName, pdfSafeText } from './exportTable'
import { readPdfBrand, type Rgb } from './pdfBrand'
import { fitLogo, type PdfLogo } from './pdfLogo'

export type DispatchDocData = components['schemas']['SalesDispatchDocumentDto']
export type DispatchDocLot = components['schemas']['SalesDispatchDocumentLotDto']
type Translate = (key: string, params?: Record<string, string | number>) => string

export interface DispatchDocSpec {
  /** Los documentos en el orden en que se imprimen (el que devuelve el servidor). */
  docs: readonly DispatchDocData[]
  company?: string | null
  /** Idioma de los nombres de meses y días ('es' | 'en'). */
  locale: string
  /** Momento de la impresión (pie); por omisión ahora. */
  printedAt?: Date
}

export interface RenderDispatchDocOptions {
  /** Logo de la compañía para la banda oscura (`loadCompanyPdfLogo('dark')`); null/omitido = «TEIKEM» en texto. */
  logo?: PdfLogo | null
  /** false = sin comprimir (pruebas: el texto queda legible). Por defecto true. */
  compress?: boolean
}

// ---------------------------------------------------------------------------------------------------------------------
// Medidas (pt) — carta vertical
// ---------------------------------------------------------------------------------------------------------------------
export const DISPATCH_DOC_PAGE = { width: 612, height: 792 } as const
const M = 36
const BAND_H = 64
const THIN_BAND_H = 26
const FOOTER_H = 34
/** Ancho del recuadro de cada código de barras (zona de silencio incluida). */
export const DISPATCH_DOC_BARCODE_WIDTH_PT = 210
/** Alto de las barras (≈ 10 mm: lo lee cualquier pistola de mano). */
export const DISPATCH_DOC_BAR_HEIGHT_PT = 28
/** Módulo máximo (mm) de los códigos del documento. */
export const DISPATCH_DOC_MAX_MODULE_MM = 0.5

const INK: Rgb = [24, 33, 54]
const MUTED: Rgb = [91, 104, 128]
const LINE: Rgb = [221, 228, 240]
const PANEL_BG: Rgb = [247, 249, 252]
const URGENT: Rgb = [180, 35, 24]

// ---------------------------------------------------------------------------------------------------------------------
// Lógica pura
// ---------------------------------------------------------------------------------------------------------------------

const clean = (v: string | null | undefined) => (v ?? '').trim()

/** ¿Recoge el cliente? (`deliveryMode` = PICKUP: no sale camión, sin dirección). */
export function isPickup(doc: Pick<DispatchDocData, 'deliveryMode'>): boolean {
  return clean(doc.deliveryMode).toUpperCase() === 'PICKUP'
}

/** «Entregar en»: consignatario, líneas 1 y 2, «pueblo, estado CP»; con recogida, solo «Recoge (no sale camión)». Sin datos, «—». */
export function dispatchDocAddress(doc: DispatchDocData, t: Translate = translate): string[] {
  if (isPickup(doc)) return [t('ui.dispatchDoc.pickup')]
  const cityLine = [clean(doc.city), [clean(doc.state), clean(doc.postalCode)].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const lines = [clean(doc.consigneeName), clean(doc.addressLine1), clean(doc.addressLine2), cityLine].filter(Boolean)
  return lines.length > 0 ? lines : ['—']
}

/** Zona: «Recoge (no sale camión)», «Sin zona» o «CÓDIGO · Nombre». */
export function dispatchDocZone(doc: DispatchDocData, t: Translate = translate): string {
  if (isPickup(doc)) return t('ui.dispatchDoc.pickup')
  const code = clean(doc.dispatchZoneCode)
  if (!code) return t('ui.dispatchDoc.noZone')
  const name = clean(doc.dispatchZoneName)
  return name && name !== code ? `${code} · ${name}` : code
}

/** Día de salida: «Sale hoy» / «Sale el {fecha larga}» en las abiertas; en una ya despachada, su día de despacho (o «—»). */
export function dispatchDocDay(doc: DispatchDocData, locale: string, t: Translate = translate): string {
  const day = clean(doc.dispatchDay).toUpperCase()
  const date = doc.dispatchDate ? doc.dispatchDate.slice(0, 10) : ''
  const long = date ? formatDateLong(date, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : ''
  if (day === 'TODAY') return t('ui.dispatchDoc.today')
  if (day === 'LATER') return long ? t('ui.dispatchDoc.later', { date: long }) : t('ui.dispatchDoc.laterNoDate')
  return long || '—'
}

/** Un lote de la línea: «Lote L-1 · vence 12/31/2026 · 3» (en un kit, con el SKU de la pieza delante si no es el de la línea). */
export function dispatchDocLotText(lot: DispatchDocLot, lineSku: string | null | undefined, t: Translate = translate): string {
  const parts: string[] = []
  const pieceSku = clean(lot.sku)
  if (pieceSku && pieceSku !== clean(lineSku)) parts.push(pieceSku)
  parts.push(t('ui.dispatchDoc.lot', { lot: clean(lot.lotNumber) || '—' }))
  if (lot.expiryDate) parts.push(t('ui.dispatchDoc.expires', { date: formatDate(lot.expiryDate.slice(0, 10)) }))
  parts.push(formatNumber(lot.quantity ?? 0))
  return parts.join(' · ')
}

export interface DispatchDocRow {
  no: string
  sku: string
  /** Nombre del producto y, debajo, un renglón por lote. */
  product: string[]
  qty: string
  /** 2026-12-30: debajo de la cantidad, su equivalente en el empaque de despacho («= 3 × Paquete de 6», «+ 2 sueltas»); vacío si no llega a un empaque completo. */
  pack: string[]
  price: string
  /** Importe bruto (cantidad × precio). */
  amount: string
  /** 2026-12-30: descuento por paquete del renglón («-$2.00», «—» si no lleva) y neto; la tabla solo saca estas columnas si algún renglón lleva descuento. */
  discount: string
  net: string
  tax: string
}

/** El descuento por paquete de todo el documento (0 = ninguno: el documento queda como siempre). */
export function dispatchDocDiscount(doc: Pick<DispatchDocData, 'lines'>): number {
  return Math.round((doc.lines ?? []).reduce((sum, l) => sum + (l.discountAmount ?? 0), 0) * 10_000) / 10_000
}

/**
 * 2026-12-30 — la cantidad en el empaque de DESPACHO del producto, un renglón por parte: «= 3 × Paquete de 6» y, si sobran, «+ 2 sueltas» (los mismos textos de la ayuda de
 * empaque de las pantallas del almacén). Sin empaque o si no llega a uno completo, nada: el documento queda como siempre.
 */
export function dispatchDocPackLines(quantity: number | null | undefined, packName: string | null | undefined, packQty: number | null | undefined, t: Translate = translate): string[] {
  const name = clean(packName)
  const milli = (n: number) => Math.round(n * 1000)
  const total = milli(quantity ?? 0)
  const pack = milli(packQty ?? 0)
  if (!name || pack <= 0 || total < pack) return []
  const packs = Math.floor(total / pack)
  const loose = (total - packs * pack) / 1000
  const whole = `= ${formatNumber(packs)} × ${t('warehousePacks.packOf', { name, qty: formatNumber(pack / 1000) })}`
  return loose > 0 ? [whole, `+ ${t('warehousePacks.looseCount', { n: formatNumber(loose) })}`] : [whole]
}

/** Filas de la tabla con los números ya formateados (cantidad con los separadores; precio, importe e IVU en dinero; exento = «Exento»). */
export function dispatchDocRows(doc: DispatchDocData, locale: string, t: Translate = translate): DispatchDocRow[] {
  return (doc.lines ?? []).map((l, i) => ({
    no: String(l.lineNo ?? i + 1),
    sku: clean(l.sku) || '—',
    product: [clean(l.productName) || '—', ...(l.lots ?? []).map((lot) => dispatchDocLotText(lot, l.sku, t))],
    qty: formatNumber(l.quantity ?? 0),
    pack: dispatchDocPackLines(l.quantity, l.dispatchPackUomName, l.dispatchPackQty, t),
    price: formatMoney(l.unitPrice ?? 0, locale, { unitPrice: true }),
    amount: formatMoney(l.lineAmount ?? (l.amount ?? 0) + (l.discountAmount ?? 0), locale),
    discount: (l.discountAmount ?? 0) > 0 ? formatMoney(-(l.discountAmount ?? 0), locale) : '—',
    net: formatMoney(l.amount ?? 0, locale),
    tax: l.isTaxExempt ? t('ui.dispatchDoc.exempt') : formatMoney(l.taxAmount ?? 0, locale),
  }))
}

export interface DispatchDocTotal {
  label: string
  value: string
  /** `total` = renglón final resaltado; `tax` = un componente del IVU (sangrado). */
  kind: 'plain' | 'tax' | 'total'
}

/** Totales: (con descuento por paquete, el importe y el descuento antes de) Subtotal, cada componente del IVU (con su %), IVU total, Envío (si hay) y Total, todo en dinero de la compañía. */
export function dispatchDocTotals(doc: DispatchDocData, locale: string, t: Translate = translate): DispatchDocTotal[] {
  const money = (n: number | null | undefined) => formatMoney(n ?? 0, locale)
  const discount = dispatchDocDiscount(doc)
  const rows: DispatchDocTotal[] = []
  if (discount > 0) {
    rows.push({ label: t('packDiscount.amount'), value: money((doc.subtotal ?? 0) + discount), kind: 'plain' })
    rows.push({ label: t('packDiscount.label'), value: money(-discount), kind: 'plain' })
  }
  rows.push({ label: t('ui.dispatchDoc.subtotal'), value: money(doc.subtotal), kind: 'plain' })
  for (const tax of doc.taxes ?? []) {
    const name = clean(tax.label) || clean(tax.kind) || t('ui.dispatchDoc.tax')
    const pct = tax.percent != null && !tax.isExempt ? ` (${formatNumber(tax.percent, { maximumFractionDigits: 3 })}%)` : ''
    rows.push({ label: `${name}${pct}`, value: tax.isExempt ? t('ui.dispatchDoc.exempt') : money(tax.amount), kind: 'tax' })
  }
  rows.push({ label: t('ui.dispatchDoc.taxTotal'), value: money(doc.taxAmount), kind: 'plain' })
  if ((doc.shippingCharge ?? 0) !== 0) rows.push({ label: t('ui.dispatchDoc.shipping'), value: money(doc.shippingCharge), kind: 'plain' })
  rows.push({ label: t('ui.dispatchDoc.total'), value: money(doc.total), kind: 'total' })
  return rows
}

export interface DispatchDocBarcode {
  /** «Orden OV-00012» / «Documento DSP-00001». */
  caption: string
  value: string
  /** null = el valor no se puede codificar (carácter fuera de ASCII 32–126) o no cabe: va solo el texto. */
  symbol: Code128Symbol | null
  modulePt: number | null
}

/** Los dos códigos del documento: el número de la ORDEN (lo que escanea la pistola para abrirla) y el del DOCUMENTO. */
export function dispatchDocBarcodes(doc: DispatchDocData, t: Translate = translate): DispatchDocBarcode[] {
  const make = (caption: string, raw: string | null | undefined): DispatchDocBarcode | null => {
    const value = clean(raw)
    if (!value) return null
    if (!isCode128Encodable(value)) return { caption, value, symbol: null, modulePt: null }
    const symbol = encodeCode128(value)
    const modulePt = sheetModuleWidth(symbol.width, DISPATCH_DOC_BARCODE_WIDTH_PT, DISPATCH_DOC_MAX_MODULE_MM)
    return { caption, value, symbol: modulePt === null ? null : symbol, modulePt }
  }
  return [make(t('ui.dispatchDoc.barcodeOrder', { number: clean(doc.orderNumber) }), doc.orderNumber), make(t('ui.dispatchDoc.barcodeDoc', { number: clean(doc.number) }), doc.number)].filter(
    (b): b is DispatchDocBarcode => b !== null,
  )
}

/** Nombre del archivo: «documento-de-despacho-dsp-00001-<día>.pdf» con uno; «documentos-de-despacho-3-<día>.pdf» con varios. */
export function dispatchDocFileName(docs: readonly Pick<DispatchDocData, 'number'>[], date: Date = new Date(), t: Translate = translate): string {
  const base = docs.length === 1 ? `${t('ui.dispatchDoc.fileOne')} ${clean(docs[0].number)}` : `${t('ui.dispatchDoc.fileMany')} ${docs.length}`
  return exportFileName(base, 'pdf', date)
}

/** Pie de una página: «DSP-00001 · OV-00012 — Página 1 de 2» (contada dentro del documento). */
export function dispatchDocPageText(doc: Pick<DispatchDocData, 'number' | 'orderNumber'>, page: number, pages: number, t: Translate = translate): string {
  return `${[clean(doc.number), clean(doc.orderNumber)].filter(Boolean).join(' · ')} — ${t('ui.dispatchDoc.page', { page, pages })}`
}

// ---------------------------------------------------------------------------------------------------------------------
// Dibujo
// ---------------------------------------------------------------------------------------------------------------------

type AutoTableDoc = jsPDF & { lastAutoTable?: { finalY?: number } | false }

const safe = (s: string) => pdfSafeText(s)

function drawBand(doc: jsPDF, company: string, logo: PdfLogo | null | undefined) {
  const B = readPdfBrand()
  const W = DISPATCH_DOC_PAGE.width
  doc.setFillColor(...B.navy)
  doc.rect(0, 0, W, BAND_H, 'F')
  doc.setFillColor(...B.flow)
  doc.rect(0, BAND_H, W, 3, 'F')
  doc.setFillColor(...B.money)
  doc.rect(0, BAND_H, 96, 3, 'F')
  let drawn = false
  if (logo) {
    try {
      const { w, h } = fitLogo(logo, 180, 40)
      const y = (BAND_H - h) / 2
      if (logo.plate) {
        doc.setFillColor(...(logo.plate === 'white' ? ([255, 255, 255] as Rgb) : B.navy))
        doc.roundedRect(M - 9, y - 4, w + 10, h + 8, 4, 4, 'F')
      }
      doc.addImage(logo.dataUrl, 'PNG', M - 4, y, w, h)
      drawn = true
    } catch {
      // un PNG ilegible no impide el documento: queda el texto
    }
  }
  if (!drawn) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(18)
    doc.setTextColor(...B.onNavy)
    doc.text('TEIKEM', M, 38)
  }
  doc.setTextColor(...B.onNavy)
  if (company) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text((doc.splitTextToSize(safe(company), 260) as string[])[0] ?? '', W - M, 30, { align: 'right' })
  }
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text(safe(translate('ui.dispatchDoc.title')).toUpperCase(), W - M, 45, { align: 'right' })
}

/** Ancho (pt) que ocupa el código con sus zonas de silencio; sin código, el del recuadro. */
export function dispatchDocBarcodeWidth(b: Pick<DispatchDocBarcode, 'symbol' | 'modulePt'>): number {
  return b.symbol && b.modulePt !== null ? (b.symbol.width + 2 * CODE128_QUIET_ZONE) * b.modulePt : DISPATCH_DOC_BARCODE_WIDTH_PT
}

/** Código pegado al margen derecho (`right`), con el texto centrado debajo de las barras. */
function drawBarcode(doc: jsPDF, b: DispatchDocBarcode, right: number, top: number) {
  const width = dispatchDocBarcodeWidth(b)
  const left = right - width
  if (b.symbol && b.modulePt !== null) {
    const x0 = left + CODE128_QUIET_ZONE * b.modulePt
    doc.setFillColor(0, 0, 0)
    for (const bar of b.symbol.bars) doc.rect(x0 + bar.x * b.modulePt, top, bar.width * b.modulePt, DISPATCH_DOC_BAR_HEIGHT_PT, 'F')
  } else {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text(safe(translate('ui.dispatchDoc.noBarcode')), right, top + DISPATCH_DOC_BAR_HEIGHT_PT / 2, { align: 'right' })
  }
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...INK)
  doc.text(safe(b.caption), left + width / 2, top + DISPATCH_DOC_BAR_HEIGHT_PT + 10, { align: 'center' })
}

/** Recuadro con título y renglones; devuelve su alto. */
function boxLines(doc: jsPDF, lines: { text: string; bold?: boolean }[], width: number): { text: string; bold: boolean }[] {
  const out: { text: string; bold: boolean }[] = []
  for (const l of lines) {
    doc.setFont('helvetica', l.bold ? 'bold' : 'normal')
    doc.setFontSize(9)
    for (const piece of doc.splitTextToSize(safe(l.text), width) as string[]) out.push({ text: piece, bold: Boolean(l.bold) })
  }
  return out
}

function drawBox(doc: jsPDF, x: number, y: number, w: number, h: number, title: string, lines: { text: string; bold: boolean }[]) {
  const B = readPdfBrand()
  doc.setFillColor(...PANEL_BG)
  doc.setDrawColor(...LINE)
  doc.setLineWidth(0.8)
  doc.roundedRect(x, y, w, h, 4, 4, 'FD')
  doc.setFillColor(...B.flow)
  doc.rect(x, y + 6, 2.5, h - 12, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(...B.navy)
  doc.text(safe(title).toUpperCase(), x + 10, y + 14)
  let ly = y + 27
  for (const l of lines) {
    doc.setFont('helvetica', l.bold ? 'bold' : 'normal')
    doc.setFontSize(9)
    doc.setTextColor(...INK)
    doc.text(l.text, x + 10, ly)
    ly += 11.5
  }
}

/** Columna de la cantidad y letra del equivalente en empaques que va debajo. */
const QTY_COL = 3
const PACK_FONT = 7
const PACK_LEADING = 8.5
/** Ancho máximo del equivalente: un nombre de empaque largo se parte en renglones en vez de robarle ancho al producto. */
const PACK_MAX_W = 92

/** El sitio que el equivalente en empaques necesita en su celda: alto debajo de la cantidad y ancho para el renglón más largo. Sin equivalente, nada cambia. */
function packRoom(doc: jsPDF, qty: string, lines: string[]): Record<string, unknown> {
  if (lines.length === 0) return {}
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(PACK_FONT)
  const text = Math.max(...lines.map((x) => doc.getTextWidth(x)))
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  const width = Math.max(text, doc.getTextWidth(safe(qty))) + 11
  return { cellWidth: width, cellPadding: { top: 4, bottom: 4 + lines.length * PACK_LEADING, left: 5, right: 5 } }
}

/** Encabezado del documento (página 1 de cada uno): número, orden, urgente, códigos y recuadros. Devuelve la `y` donde empieza la tabla. */
function drawDocHeader(doc: jsPDF, d: DispatchDocData, spec: DispatchDocSpec, logo: PdfLogo | null | undefined): number {
  const B = readPdfBrand()
  const W = DISPATCH_DOC_PAGE.width
  const inner = W - M * 2
  drawBand(doc, clean(spec.company), logo)

  // ---- número y orden (izquierda) ----
  let y = BAND_H + 26
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...B.flow)
  doc.text(safe(translate('ui.dispatchDoc.title')).toUpperCase(), M, y)
  y += 24
  doc.setFontSize(24)
  doc.setTextColor(...INK)
  doc.text(safe(clean(d.number) || '—'), M, y)
  y += 20
  doc.setFontSize(12)
  doc.text(safe(translate('ui.dispatchDoc.order', { number: clean(d.orderNumber) })), M, y)
  if (d.orderStatusLabel) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text(safe(clean(d.orderStatusLabel)), M, y + 14)
  }
  if (d.isUrgent) {
    const label = safe(translate('ui.dispatchDoc.urgent')).toUpperCase()
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    const w = doc.getTextWidth(label) + 14
    doc.setFillColor(...URGENT)
    doc.roundedRect(M, y + 22, w, 18, 3, 3, 'F')
    doc.setTextColor(255, 255, 255)
    doc.text(label, M + 7, y + 34.5)
  }

  // ---- códigos (derecha) ----
  const codes = dispatchDocBarcodes(d)
  codes.forEach((c, i) => drawBarcode(doc, c, W - M, BAND_H + 16 + i * (DISPATCH_DOC_BAR_HEIGHT_PT + 22)))
  const headerBottom = Math.max(y + 46, BAND_H + 16 + codes.length * (DISPATCH_DOC_BAR_HEIGHT_PT + 22))

  // ---- recuadros ----
  const gap = 8
  const boxW = (inner - gap * 2) / 3
  const textW = boxW - 18
  const client = boxLines(doc, [{ text: clean(d.clientName) || '—', bold: true }, ...(d.clientCode ? [{ text: translate('ui.dispatchDoc.clientCode', { code: clean(d.clientCode) }) }] : [])], textW)
  const address = boxLines(doc, dispatchDocAddress(d).map((text, i) => ({ text, bold: i === 0 })), textW)
  const level = clean(d.zoneGroupCode)
  const dispatch = boxLines(
    doc,
    [
      { text: dispatchDocZone(d), bold: true },
      ...(level ? [{ text: translate('ui.dispatchDoc.level', { level }) }] : []),
      { text: translate('ui.dispatchDoc.dayLine', { day: dispatchDocDay(d, spec.locale) }) },
      ...(d.warehouseName ? [{ text: translate('ui.dispatchDoc.warehouse', { name: clean(d.warehouseName) }) }] : []),
    ],
    textW,
  )
  const boxTop = headerBottom + 10
  const boxH = 27 + Math.max(client.length, address.length, dispatch.length) * 11.5 + 4
  drawBox(doc, M, boxTop, boxW, boxH, translate('ui.dispatchDoc.client'), client)
  drawBox(doc, M + boxW + gap, boxTop, boxW, boxH, isPickup(d) ? translate('ui.dispatchDoc.pickupTitle') : translate('ui.dispatchDoc.shipTo'), address)
  drawBox(doc, M + (boxW + gap) * 2, boxTop, boxW, boxH, translate('ui.dispatchDoc.dispatch'), dispatch)

  // ---- fechas y notas ----
  y = boxTop + boxH + 16
  const meta = [
    d.requestedAtUtc ? translate('ui.dispatchDoc.requested', { date: formatDateTime(d.requestedAtUtc, spec.locale) }) : '',
    d.requiredDate ? translate('ui.dispatchDoc.required', { date: formatDate(d.requiredDate.slice(0, 10)) }) : '',
  ]
    .filter(Boolean)
    .join('     ')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(...MUTED)
  if (meta) {
    doc.text(safe(meta), M, y)
    y += 13
  }
  const notes = clean(d.notes)
  if (notes) {
    doc.setTextColor(...INK)
    const lines = (doc.splitTextToSize(safe(translate('ui.dispatchDoc.notes', { notes })), inner) as string[]).slice(0, 4)
    doc.text(lines, M, y)
    y += lines.length * 11
  }
  return y + 6
}

function drawTotals(doc: jsPDF, d: DispatchDocData, spec: DispatchDocSpec, startY: number, continueHeader: () => void): number {
  const B = readPdfBrand()
  const W = DISPATCH_DOC_PAGE.width
  const H = DISPATCH_DOC_PAGE.height
  const rows = dispatchDocTotals(d, spec.locale)
  const rowH = 15
  const need = rows.length * rowH + 12
  let y = startY + 10
  if (y + need > H - FOOTER_H - 10) {
    doc.addPage('letter', 'portrait')
    continueHeader()
    y = THIN_BAND_H + 24
  }
  const boxW = 240
  const x = W - M - boxW
  for (const r of rows) {
    if (r.kind === 'total') {
      doc.setFillColor(...B.navy)
      doc.rect(x, y - 1, boxW, rowH + 4, 'F')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(10.5)
      doc.setTextColor(...B.onNavy)
      doc.text(safe(r.label), x + 8, y + 11)
      doc.text(safe(r.value), W - M - 8, y + 11, { align: 'right' })
      y += rowH + 4
    } else {
      doc.setFont('helvetica', r.kind === 'tax' ? 'normal' : 'bold')
      doc.setFontSize(r.kind === 'tax' ? 8.5 : 9)
      doc.setTextColor(...(r.kind === 'tax' ? MUTED : INK))
      doc.text(safe(r.label), x + (r.kind === 'tax' ? 18 : 8), y + 10)
      doc.text(safe(r.value), W - M - 8, y + 10, { align: 'right' })
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.5)
      doc.line(x, y + rowH - 1, W - M, y + rowH - 1)
      y += rowH
    }
  }
  return y
}

/** Banda delgada de las páginas siguientes de un documento. */
function drawThinBand(doc: jsPDF, d: DispatchDocData, company: string) {
  const B = readPdfBrand()
  const W = DISPATCH_DOC_PAGE.width
  doc.setFillColor(...B.navy)
  doc.rect(0, 0, W, THIN_BAND_H, 'F')
  doc.setFillColor(...B.flow)
  doc.rect(0, THIN_BAND_H, W, 2, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(...B.onNavy)
  doc.text(safe([clean(d.number), clean(d.orderNumber)].filter(Boolean).join(' · ')), M, 17)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  const right = [clean(d.clientName), company].filter(Boolean).join(' · ')
  doc.text((doc.splitTextToSize(safe(right), W - M * 2 - 160) as string[])[0] ?? '', W - M, 17, { align: 'right' })
}

function drawFooter(doc: jsPDF, d: DispatchDocData, spec: DispatchDocSpec, page: number, pages: number, printedAt: Date) {
  const W = DISPATCH_DOC_PAGE.width
  const H = DISPATCH_DOC_PAGE.height
  doc.setDrawColor(...LINE)
  doc.setLineWidth(0.6)
  doc.line(M, H - FOOTER_H, W - M, H - FOOTER_H)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...MUTED)
  const printed = translate('ui.dispatchDoc.printed', { date: formatDateTime(printedAt, spec.locale), n: Math.max(1, d.printCount ?? 1) })
  const left = [printed, [translate('ui.report.footer'), clean(spec.company)].filter(Boolean).join(' · ')].join('  ·  ')
  doc.text((doc.splitTextToSize(safe(left), W - M * 2 - 190) as string[])[0] ?? '', M, H - FOOTER_H + 13)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(...INK)
  doc.text(safe(dispatchDocPageText(d, page, pages)), W - M, H - FOOTER_H + 13, { align: 'right' })
}

/** Arma el PDF en memoria (no imprime ni descarga). Sin documentos: una página con el texto de vacío. */
export async function renderDispatchDocsPdf(spec: DispatchDocSpec, options: RenderDispatchDocOptions = {}): Promise<jsPDF> {
  const [{ jsPDF: JsPdf }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new JsPdf({ orientation: 'portrait', unit: 'pt', format: 'letter', compress: options.compress ?? true })
  const title = spec.docs.length === 1 ? `${translate('ui.dispatchDoc.title')} ${clean(spec.docs[0].number)}` : translate('ui.dispatchDoc.titleMany', { n: spec.docs.length })
  doc.setProperties({ title: safe(title), subject: safe(title), creator: 'Teikem' })
  const printedAt = spec.printedAt ?? new Date()
  const company = clean(spec.company)
  const B = readPdfBrand()
  const ranges: { d: DispatchDocData; start: number; end: number }[] = []

  spec.docs.forEach((d, index) => {
    if (index > 0) doc.addPage('letter', 'portrait')
    const start = doc.getNumberOfPages()
    const y = drawDocHeader(doc, d, spec, options.logo)
    const rows = dispatchDocRows(d, spec.locale)
    // el equivalente en empaques va en chico bajo la cantidad: la tabla reserva sus renglones y aquí se pintan aparte (una celda de la tabla solo admite un tipo de letra)
    const packText = (index: number) => {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(PACK_FONT)
      return (rows[index]?.pack ?? []).flatMap((x) => doc.splitTextToSize(safe(x), PACK_MAX_W) as string[])
    }
    const discounted = dispatchDocDiscount(d) > 0
    const numeric = { halign: 'right' as const, cellWidth: 'wrap' as const }
    autoTable(doc, {
      head: [
        [
          { content: '#', styles: { halign: 'right' as const } },
          safe(translate('ui.dispatchDoc.colSku')),
          safe(translate('ui.dispatchDoc.colProduct')),
          { content: safe(translate('ui.dispatchDoc.colQty')), styles: { halign: 'right' as const } },
          { content: safe(translate('ui.dispatchDoc.colPrice')), styles: { halign: 'right' as const } },
          { content: safe(translate('ui.dispatchDoc.colAmount')), styles: { halign: 'right' as const } },
          ...(discounted
            ? [
                { content: safe(translate('packDiscount.column')), styles: { halign: 'right' as const } },
                { content: safe(translate('packDiscount.net')), styles: { halign: 'right' as const } },
              ]
            : []),
          { content: safe(translate('ui.dispatchDoc.colTax')), styles: { halign: 'right' as const } },
        ],
      ],
      body:
        rows.length > 0
          ? rows.map((r, i) => {
              const fill = i % 2 === 1 ? B.zebra : ([255, 255, 255] as Rgb)
              const cell = (content: string, extra: Record<string, unknown> = {}) => ({ content: safe(content), styles: { fillColor: fill, ...extra } })
              return [
                cell(r.no, { halign: 'right' }),
                cell(r.sku, { fontStyle: 'bold' }),
                cell(r.product.join('\n')),
                cell(r.qty, { halign: 'right', fontStyle: 'bold', ...packRoom(doc, r.qty, packText(i)) }),
                cell(r.price, { halign: 'right' }),
                cell(r.amount, { halign: 'right' }),
                ...(discounted ? [cell(r.discount, { halign: 'right' }), cell(r.net, { halign: 'right', fontStyle: 'bold' })] : []),
                cell(r.tax, { halign: 'right' }),
              ]
            })
          : [[{ content: safe(translate('ui.dispatchDoc.noLines')), colSpan: discounted ? 9 : 7, styles: { halign: 'center' as const, textColor: MUTED, fontStyle: 'italic' as const } }]],
      startY: y,
      theme: 'plain',
      margin: { left: M, right: M, top: THIN_BAND_H + 18, bottom: FOOTER_H + 12 },
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 4, bottom: 4, left: 5, right: 5 }, textColor: INK, overflow: 'linebreak', valign: 'top', lineWidth: { top: 0, bottom: 0.5, left: 0, right: 0 }, lineColor: LINE },
      headStyles: { fillColor: B.navy, textColor: B.onNavy, fontStyle: 'bold', fontSize: 8 },
      columnStyles: { 0: { halign: 'right', cellWidth: 22 }, 1: { cellWidth: 78 }, 3: numeric, 4: numeric, 5: numeric, 6: numeric, ...(discounted ? { 7: numeric, 8: numeric } : {}) },
      rowPageBreak: 'avoid',
      showHead: 'everyPage',
      didDrawCell: (c) => {
        if (c.section !== 'body' || c.column.index !== QTY_COL || rows.length === 0) return
        const lines = packText(c.row.index)
        doc.setTextColor(...MUTED)
        lines.forEach((x, i) => doc.text(x, c.cell.x + c.cell.width - 5, c.cell.y + 4 + 8.5 * 1.15 + PACK_LEADING * (i + 1) - 2, { align: 'right' }))
      },
      didDrawPage: () => {
        if (doc.getNumberOfPages() > start) drawThinBand(doc, d, company)
      },
    })
    const last = (doc as AutoTableDoc).lastAutoTable
    const afterTable = last && typeof last.finalY === 'number' ? last.finalY : y
    drawTotals(doc, d, spec, afterTable, () => drawThinBand(doc, d, company))
    ranges.push({ d, start, end: doc.getNumberOfPages() })
  })

  if (spec.docs.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(11)
    doc.setTextColor(...MUTED)
    doc.text(safe(translate('ui.dispatchDoc.nothing')), DISPATCH_DOC_PAGE.width / 2, 120, { align: 'center' })
  }

  for (const r of ranges) {
    const pages = r.end - r.start + 1
    for (let p = r.start; p <= r.end; p++) {
      doc.setPage(p)
      drawFooter(doc, r.d, spec, p - r.start + 1, pages, printedAt)
    }
  }
  return doc
}

/** Módulo usado por un código del documento, en mm (pruebas y avisos). */
export function dispatchDocModuleMm(b: Pick<DispatchDocBarcode, 'modulePt'>): number | null {
  return b.modulePt === null ? null : b.modulePt / PT_PER_MM
}
