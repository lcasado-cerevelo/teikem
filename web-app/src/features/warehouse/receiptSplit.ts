// Lote 262 — repartir una línea del recibo en varias partes (`POST /receipts/{publicId}/lines/{lineId}/split`, warehouse.receive):
// cada parte con su cantidad, su posición destino y, en productos por lote, su lote y su vencimiento. La parte 1 reescribe la línea y
// las demás nacen como hermanas (con documento, de la misma línea del documento; sin documento, como líneas nuevas). Se ofrece en todo
// recibo abierto —con o sin documento, directo o con acomodo— salvo productos por serie y líneas con cruce de plataforma. Espejo de
// ReceiptSplitRules (2..20 partes) y de las reglas de captura de cada parte (receiptLineIssues). Lógica pura; pruebas en
// receiptSplit.test.ts. Lo que una parte deja vacío (posición) lo toma de la línea en el servidor.
import type { components } from '../../kernel/api/schema'
import { receiptLineIssues, type LineIssue } from './lineRules'
import { MAX_RECEIPT_LINES, type LineRow } from './receiptLineEdit'

type Schemas = components['schemas']
type LineDto = Schemas['ReceiptLineDto']

/** ReceiptSplitRules.MaxParts. */
export const SPLIT_MAX_PARTS = 20
/** ReceiptSplitRules: al menos dos partes. */
export const SPLIT_MIN_PARTS = 2

/** Una parte en el formulario (posición como texto: el id del `BinPickerInput`, '' = la de la línea). */
export interface SplitPartForm {
  receivedQty?: number | null
  targetBinId: string
  lot: string
  expiryDate: string
}

export interface SplitContext {
  sku: string
  trackingTypeCode: string
  /** Lo ya asentado en tandas: la parte 1 no baja de aquí y conserva el lote de la línea. */
  postedQty: number
  /** Recibo de devolución: el vencimiento no se exige en la pantalla. */
  isReturn: boolean
}

/** ¿Se ofrece «Repartir» en esta fila? Guardada, sin serie y sin cruce de plataforma (en cualquier recibo abierto). */
export function canSplitRow(row: LineRow): boolean {
  return row.lineId !== null && row.trackingTypeCode !== 'SERIAL' && row.allocatedToCrossDock <= 0
}

/** Contexto del reparto de una línea guardada. */
export function splitContextOf(line: LineDto, isReturn: boolean): SplitContext {
  return { sku: line.sku ?? '', trackingTypeCode: line.trackingTypeCode ?? 'NONE', postedQty: line.postedQty ?? 0, isReturn }
}

/** Parte nueva con lo de la línea (lote, vencimiento y posición: lo más común es cambiar solo uno de ellos). */
export function partFromLine(line: LineDto, qty: number | null): SplitPartForm {
  return {
    receivedQty: qty,
    targetBinId: line.targetBinId != null ? String(line.targetBinId) : '',
    lot: line.lotNumber ?? '',
    expiryDate: line.expiryDate ?? '',
  }
}

/**
 * Partes iniciales: la 1 con lo recibido de la línea y la 2 con lo que falta para lo esperado de la línea (vacía si no falta nada);
 * las dos con el lote, el vencimiento y la posición de la línea.
 */
export function initialSplitParts(line: LineDto): SplitPartForm[] {
  const received = line.receivedQty ?? 0
  const expected = line.expectedQty ?? 0
  const pending = Math.round((expected - received) * 1000) / 1000
  return [partFromLine(line, received > 0 ? received : null), partFromLine(line, pending > 0 ? pending : null)]
}

/** ¿Se puede agregar otra parte? (hasta 20 partes y sin pasar de 200 líneas en el recibo). */
export function canAddPart(partCount: number, receiptLineCount: number): boolean {
  return partCount < SPLIT_MAX_PARTS && receiptLineCount + partCount < MAX_RECEIPT_LINES
}

/** Error de una parte: campo del formulario (`receivedQty`, `lot`, `expiryDate`) y código bajo `warehouse.lineRules` o
 *  `warehouse.receipts.split.errors`. */
export interface SplitIssue {
  index: number
  field: 'receivedQty' | 'lot' | 'expiryDate'
  /** Clave i18n completa. */
  key: string
  params?: Record<string, string | number>
}

function fieldOf(issue: LineIssue): SplitIssue['field'] | null {
  if (issue.field === 'receivedQty') return 'receivedQty'
  if (issue.field === 'lot') return 'lot'
  if (issue.field === 'lotExpiryDate') return 'expiryDate'
  return null
}

/** Validación de las partes antes de enviar (el servidor vuelve a validar todo con las claves `parts[i].…`). */
export function splitPartIssues(parts: readonly SplitPartForm[], ctx: SplitContext): SplitIssue[] {
  const out: SplitIssue[] = []
  const lotTracked = ctx.trackingTypeCode === 'LOT'
  parts.forEach((p, index) => {
    for (const issue of receiptLineIssues({
      sku: ctx.sku,
      trackingTypeCode: ctx.trackingTypeCode,
      receivedQty: p.receivedQty,
      lot: lotTracked ? p.lot : '',
      lotExpiryDate: lotTracked ? p.expiryDate : '',
      serials: [],
      isReturn: ctx.isReturn,
    })) {
      const field = fieldOf(issue)
      if (field) out.push({ index, field, key: `warehouse.lineRules.${issue.code}`, params: issue.params })
    }
    if (index === 0 && ctx.postedQty > 0 && p.receivedQty != null && !Number.isNaN(p.receivedQty) && p.receivedQty >= 0 && p.receivedQty < ctx.postedQty)
      out.push({ index, field: 'receivedQty', key: 'warehouse.receipts.split.errors.belowPosted', params: { n: ctx.postedQty } })
  })
  return out
}

/** Suma de las cantidades de las partes (las vacías no cuentan). */
export function splitTotal(parts: readonly SplitPartForm[]): number {
  const total = parts.reduce((acc, p) => acc + (p.receivedQty != null && !Number.isNaN(p.receivedQty) ? p.receivedQty : 0), 0)
  return Math.round(total * 1000) / 1000
}

/** Cuerpo del POST: cantidad, posición (si se eligió) y, en productos por lote, el lote con su vencimiento. */
export function splitRequestBody(parts: readonly SplitPartForm[], ctx: SplitContext, rowVersion: string | null): Schemas['ReceiptLineSplitRequest'] {
  return {
    parts: parts.map((p) => {
      const part: Schemas['ReceiptLineSplitPart'] = { receivedQty: p.receivedQty ?? null }
      const bin = p.targetBinId === '' ? null : Number(p.targetBinId)
      if (bin !== null && !Number.isNaN(bin)) part.targetBinId = bin
      const lot = p.lot.trim()
      if (ctx.trackingTypeCode === 'LOT' && lot) part.lot = { number: lot, expiryDate: p.expiryDate || null }
      return part
    }),
    rowVersion,
  }
}

/**
 * Campo del formulario para un error del servidor: `parts[1].receivedQty` → `parts.1.receivedQty`, `parts[1].lot` y
 * `parts[1].lot.number` → `parts.1.lot`, `parts[1].lot.expiryDate` → `parts.1.expiryDate`, `parts[1].targetBinCode` →
 * `parts.1.targetBinId`. Lo demás (`parts`, sin campo) se queda como venía: el formulario lo muestra arriba.
 */
export function splitFieldFor(serverKey: string): string | null {
  const m = /^(?:\$\.)?parts\[(\d+)\](?:\.(.+))?$/i.exec(serverKey)
  if (!m) return null
  const i = m[1]
  const rest = (m[2] ?? '').toLowerCase()
  if (rest === '' || rest === 'receivedqty') return `parts.${i}.receivedQty`
  if (rest === 'lot.expirydate') return `parts.${i}.expiryDate`
  if (rest === 'lot' || rest.startsWith('lot.')) return `parts.${i}.lot`
  if (rest === 'targetbinid' || rest === 'targetbincode') return `parts.${i}.targetBinId`
  return null
}

