// Lote 262 — líneas HERMANAS en la rejilla del recibo: varias líneas del recibo que comparten la misma línea del documento
// (`asnLineId`: orden de compra o aviso de llegada) porque llegaron en varios lotes o se guardan en varias posiciones. La rejilla las
// agrupa: primero una fila PRINCIPAL (no es una línea: SKU, producto, lo esperado de la línea del documento —`documentExpectedQty`—,
// la suma de lo recibido y su diferencia) y debajo cada hermana como «↳ parte n» con su parte de lo esperado, su lote y su posición.
// Una línea del documento con una sola línea del recibo se pinta como siempre. Lógica pura (sin React); pruebas en
// receiptLineGroups.test.ts.
import { parseQtyText, type LineRow } from './receiptLineEdit'

/** Fila principal de un grupo de hermanas. */
export interface LineGroupHead {
  kind: 'group'
  key: string
  asnLineId: number
  sku: string
  productName: string
  trackingTypeCode: string
  /** Lo esperado de la línea del documento (el del servidor; si falta, la suma de lo esperado de las hermanas). */
  documentExpected: number | null
  /** Suma de lo recibido (lo tecleado) de las hermanas; null si ninguna tiene un número. */
  received: number | null
  /** Cuántas hermanas tiene. */
  parts: number
}

/** Una línea del recibo en la rejilla; dentro de un grupo, `part` (1…n) y `group` (su fila principal). */
export interface LineGridLine {
  kind: 'line'
  key: string
  row: LineRow
  part: number | null
  group: LineGroupHead | null
}

export type LineGridItem = LineGroupHead | LineGridLine

function sum(values: readonly (number | null)[]): number | null {
  const nums = values.filter((v): v is number => v !== null && !Number.isNaN(v))
  if (nums.length === 0) return null
  return Math.round(nums.reduce((a, b) => a + b, 0) * 1000) / 1000
}

/**
 * Filas de la rejilla con las hermanas juntas: el grupo queda donde aparece su primera hermana (las filas ya vienen por id) y las
 * demás se suben debajo de ella, en su orden. Las filas sin documento, las extra y las que no tienen hermanas quedan igual.
 */
export function groupLineRows(rows: readonly LineRow[]): LineGridItem[] {
  const byDoc = new Map<number, LineRow[]>()
  for (const r of rows) {
    if (r.asnLineId === null) continue
    const list = byDoc.get(r.asnLineId)
    if (list) list.push(r)
    else byDoc.set(r.asnLineId, [r])
  }
  const out: LineGridItem[] = []
  const done = new Set<number>()
  for (const r of rows) {
    const siblings = r.asnLineId === null ? undefined : byDoc.get(r.asnLineId)
    if (!siblings || siblings.length < 2) {
      out.push({ kind: 'line', key: r.key, row: r, part: null, group: null })
      continue
    }
    const docLine = r.asnLineId as number
    if (done.has(docLine)) continue
    done.add(docLine)
    const known = siblings.find((s) => s.documentExpected !== null)?.documentExpected ?? null
    const head: LineGroupHead = {
      kind: 'group',
      key: `doc-${docLine}`,
      asnLineId: docLine,
      sku: r.sku,
      productName: r.productName,
      trackingTypeCode: r.trackingTypeCode,
      documentExpected: known ?? sum(siblings.map((s) => parseQtyText(s.expected))),
      received: sum(siblings.map((s) => parseQtyText(s.received))),
      parts: siblings.length,
    }
    out.push(head)
    siblings.forEach((s, i) => out.push({ kind: 'line', key: s.key, row: s, part: i + 1, group: head }))
  }
  return out
}

/** Diferencia de la fila principal (recibido − esperado del documento); null sin números que comparar. */
export function groupVariance(head: LineGroupHead): number | null {
  if (head.received === null || head.documentExpected === null) return null
  return Math.round((head.received - head.documentExpected) * 1000) / 1000
}

/** Cuántas hermanas tiene la línea de la fila (1 = ninguna otra). */
export function siblingCount(rows: readonly LineRow[], row: LineRow): number {
  if (row.asnLineId === null) return 1
  return rows.filter((r) => r.asnLineId === row.asnLineId).length
}
