// Lote 13 — Recibo: lógica pura de la rejilla de líneas del detalle (`ReceiptLinesEditor`). Cada fila guarda lo que se
// teclea como texto (`expected`, `received`) junto con lo guardado (`original`), para saber qué mandar al API y qué falta
// por guardar. Reglas:
// - Con documento (aviso u orden de compra) lo esperado es de solo lectura y solo se captura lo recibido (decisión 6).
// - Sin documento (ciego o devolución): producto, esperado y recibido; siempre una fila vacía al final (hasta 200).
// - Copia recibido → esperado SOLO DE INTERFAZ mientras se teclea: `mirror` arranca en true si el esperado estaba vacío o
//   en 0 y se recalcula al teclear el esperado (`onExpectedInput`).
// - `linePayload` arma el POST (fila nueva) o el PUT con solo lo que cambió; `confirmBlockers` dice por qué no se puede
//   confirmar. Mensajes: claves i18n (`warehouse.lineRules.*` / `warehouse.receipts.*`) o el texto exacto del servidor.
// - Lote 16 (recibo directo a posición): cada fila lleva su posición destino (`targetBinId`, se guarda al elegirla: va en el
//   POST de una fila nueva o en el PUT con `targetBinId`/`clearTargetBin`); `missingTargets` cuenta las líneas que la
//   necesitan y no la tienen y `confirmBlockers(…, direct)` bloquea con 'noTarget'.
// - Lote 262: el vencimiento del lote es obligatorio en productos por lote (`lotExp`, mensaje exacto de ReceiptRules) y no se
//   confirma con una línea por lote que recibe algo sin lote o con un lote sin vencimiento (`missingLots`, bloqueo 'lotMissing');
//   cada fila trae lo esperado de su línea del documento (`documentExpected`) para agrupar las hermanas (receiptLineGroups.ts).
// Pruebas en receiptLineEdit.test.ts.
import type { components } from '../../kernel/api/schema'
import { decimalsOf, parseSerials, QTY_LIMIT, receiptLineIssues } from './lineRules'
import { needsTarget } from './receivingMode'

type Schemas = components['schemas']
type LineDto = Schemas['ReceiptLineDto']

/** Máximo de líneas de un recibo (ReceiptRules.MaxLines). */
export const MAX_RECEIPT_LINES = 200

export type RowField = 'product' | 'expected' | 'received' | 'target' | 'lot' | 'lotExp' | 'serials' | 'row'
/** Errores de una fila por campo: texto ya traducido (o el del servidor). */
export type RowErrors = Partial<Record<RowField, string>>

export interface LineRow {
  /** Clave local estable (no cambia al guardarse la fila: el foco no se pierde). */
  key: string
  /** Id de la línea guardada; null = fila nueva sin guardar. */
  lineId: number | null
  asnLineId: number | null
  productPublicId: string | null
  sku: string
  productName: string
  trackingTypeCode: string
  /** Lo tecleado ('' = vacío). */
  expected: string
  received: string
  /** Copiar lo recibido al esperado mientras se teclea. */
  mirror: boolean
  lotNumber: string | null
  /** Lote 262: vencimiento del lote ya guardado en la línea ('YYYY-MM-DD'; null = sin lote o lote sin vencimiento). */
  lotExpiry: string | null
  /** Lote 262: unidades ya asentadas en tandas (la parte 1 de un reparto no baja de aquí ni cambia de lote). */
  postedQty: number
  /** Lote 262: lo esperado de la línea del documento que comparten las hermanas (null = sin documento o línea extra). */
  documentExpected: number | null
  serialCount: number
  allocatedToCrossDock: number
  /** Lote 16: posición destino (recibo directo). `targetFreeQty` = espacio libre que informó el servidor (null = sin cupo o
   *  aún sin guardar). */
  targetBinId: number | null
  targetBinCode: string | null
  targetZoneTypeCode: string | null
  targetFreeQty: number | null
  /** 2026-10-20: lote y series capturados EN LA MISMA LÍNEA al escoger un producto por lote o por serie (solo filas nuevas; en una guardada se usa «Lote y series»). */
  lot: string
  lotMfg: string
  lotExp: string
  serialsText: string
  /** Lo guardado en el servidor (null = fila nueva). */
  original: { productPublicId: string | null; expected: number | null; received: number | null; targetBinId: number | null } | null
  errors: RowErrors
  saving: boolean
}

// ---------------------------------------------------------------------------------------------------------------------
// Texto ↔ número
// ---------------------------------------------------------------------------------------------------------------------

/** Texto de una cantidad: '' = null; coma o punto decimal; texto que no es número = NaN. */
export function parseQtyText(text: string): number | null {
  const s = text.trim().replace(',', '.')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : Number.NaN
}

export function qtyText(n: number | null | undefined): string {
  return n == null ? '' : String(n)
}

function blankOrZero(text: string): boolean {
  const n = parseQtyText(text)
  return n === null || n === 0
}

// ---------------------------------------------------------------------------------------------------------------------
// Filas
// ---------------------------------------------------------------------------------------------------------------------

export function emptyRow(key: string): LineRow {
  return {
    key,
    lineId: null,
    asnLineId: null,
    productPublicId: null,
    sku: '',
    productName: '',
    trackingTypeCode: '',
    expected: '',
    received: '',
    mirror: true,
    lotNumber: null,
    lotExpiry: null,
    postedQty: 0,
    documentExpected: null,
    serialCount: 0,
    allocatedToCrossDock: 0,
    targetBinId: null,
    targetBinCode: null,
    targetZoneTypeCode: null,
    targetFreeQty: null,
    lot: '',
    lotMfg: '',
    lotExp: '',
    serialsText: '',
    original: null,
    errors: {},
    saving: false,
  }
}

/** Fila a partir de una línea guardada. */
export function rowFromLine(line: LineDto, key = `line-${line.id ?? 0}`): LineRow {
  const expected = qtyText(line.expectedQty)
  return {
    key,
    lineId: line.id ?? null,
    asnLineId: line.asnLineId ?? null,
    productPublicId: line.productPublicId ?? null,
    sku: line.sku ?? '',
    productName: line.productName ?? '',
    trackingTypeCode: line.trackingTypeCode ?? 'NONE',
    expected,
    received: qtyText(line.receivedQty ?? 0),
    mirror: blankOrZero(expected),
    lotNumber: line.lotNumber ?? null,
    lotExpiry: line.expiryDate ?? null,
    postedQty: line.postedQty ?? 0,
    documentExpected: line.documentExpectedQty ?? null,
    serialCount: line.serialNumbers?.length ?? 0,
    allocatedToCrossDock: line.allocatedToCrossDock ?? 0,
    ...targetFromLine(line),
    lot: '',
    lotMfg: '',
    lotExp: '',
    serialsText: '',
    original: {
      productPublicId: line.productPublicId ?? null,
      expected: line.expectedQty ?? null,
      received: line.receivedQty ?? 0,
      targetBinId: line.targetBinId ?? null,
    },
    errors: {},
    saving: false,
  }
}

/** Campos de la posición destino tal como los devolvió el servidor. */
function targetFromLine(line: LineDto): Pick<LineRow, 'targetBinId' | 'targetBinCode' | 'targetZoneTypeCode' | 'targetFreeQty'> {
  return {
    targetBinId: line.targetBinId ?? null,
    targetBinCode: line.targetBinCode ?? null,
    targetZoneTypeCode: line.targetZoneTypeCode ?? null,
    targetFreeQty: line.targetFreeQty ?? null,
  }
}

/** Fila nueva sin nada capturado (la del final de un recibo sin documento). */
export function isEmptyRow(row: LineRow): boolean {
  return row.lineId === null && !row.productPublicId && row.expected.trim() === '' && row.received.trim() === ''
}

/**
 * Duplicar una línea (recibo directo a posición sin documento): ¿se puede? Solo con producto elegido, sin ser la fila vacía del final, sin series (la cantidad de un
 * producto por serie sale de las series capturadas) y sin pasar del tope de filas.
 */
export function canDuplicateRow(row: LineRow, rowCount: number): boolean {
  return Boolean(row.productPublicId) && !isEmptyRow(row) && row.trackingTypeCode !== 'SERIAL' && rowCount < MAX_RECEIPT_LINES
}

/**
 * Fila nueva con lo mismo que `source` (producto y cantidades) y la POSICIÓN SIN ESCOGER (2026-10-12, pedido de Luis): sin id de línea ni de documento, sin lote ni
 * series, sin posición ni cupo y sin errores. Queda sin guardar hasta que se elija la posición (elegirla la guarda).
 */
export function duplicateRow(source: LineRow, key: string): LineRow {
  return {
    ...emptyRow(key),
    productPublicId: source.productPublicId,
    sku: source.sku,
    productName: source.productName,
    trackingTypeCode: source.trackingTypeCode,
    expected: source.expected,
    received: source.received,
    mirror: source.mirror,
  }
}

/** Inserta `row` justo debajo de la fila `afterKey` (al final si no existe). */
export function insertRowAfter(rows: readonly LineRow[], afterKey: string, row: LineRow): LineRow[] {
  const i = rows.findIndex((r) => r.key === afterKey)
  const out = [...rows]
  out.splice(i < 0 ? out.length : i + 1, 0, row)
  return out
}

/** Siempre una fila vacía al final (sin pasar de 200 filas). */
export function ensureTrailingEmpty(rows: readonly LineRow[], newKey: () => string): LineRow[] {
  const out = [...rows]
  const last = out[out.length - 1]
  if ((!last || !isEmptyRow(last)) && out.length < MAX_RECEIPT_LINES) out.push(emptyRow(newKey()))
  return out
}

export interface RowsMode {
  /** Sin documento (ciego o devolución): producto y esperado editables, fila vacía al final. */
  manual: boolean
  /** Abierto y con warehouse.receive. */
  editable: boolean
  /** Lote 16: el recibo entra directo a posición (columna "Posición destino"). */
  direct?: boolean
  /** Lote 262: recibo de devolución (RETURN): la pantalla no exige el vencimiento (el servidor lo pide solo si el lote es nuevo). */
  isReturn?: boolean
}

/** Filas iniciales de un recibo: sus líneas (por id) y, si se capturan a mano, una fila vacía al final. */
export function rowsFromDetail(lines: readonly LineDto[] | null | undefined, mode: RowsMode, newKey: () => string): LineRow[] {
  const rows = [...(lines ?? [])].sort((a, b) => (a.id ?? 0) - (b.id ?? 0)).map((l) => rowFromLine(l))
  return mode.manual && mode.editable ? ensureTrailingEmpty(rows, newKey) : rows
}

// ---------------------------------------------------------------------------------------------------------------------
// Captura
// ---------------------------------------------------------------------------------------------------------------------

function withoutErrors(errors: RowErrors, ...fields: RowField[]): RowErrors {
  const next = { ...errors }
  for (const f of fields) delete next[f]
  return next
}

/** Se teclea lo recibido: si la fila copia (`mirror`) y el recibo no tiene documento (`manual`), el esperado sigue a lo
 *  recibido mientras se teclea. */
export function onReceivedInput(row: LineRow, text: string, manual = true): LineRow {
  const copy = manual && row.mirror
  return {
    ...row,
    received: text,
    expected: copy ? text : row.expected,
    errors: withoutErrors(row.errors, 'received', 'row', ...(copy ? (['expected'] as RowField[]) : [])),
  }
}

/** Se teclea el esperado: vuelve a copiar solo si queda vacío o en 0. */
export function onExpectedInput(row: LineRow, text: string): LineRow {
  return { ...row, expected: text, mirror: blankOrZero(text), errors: withoutErrors(row.errors, 'expected', 'row') }
}

/** Se elige (o se quita) el producto de la fila. */
export function onProductPicked(
  row: LineRow,
  product: { publicId?: string | null; sku?: string | null; name?: string | null; trackingTypeCode?: string | null } | null,
): LineRow {
  return {
    ...row,
    productPublicId: product?.publicId ?? null,
    sku: product?.sku ?? '',
    productName: product?.name ?? '',
    trackingTypeCode: product?.trackingTypeCode ?? '',
    // otro producto = otro lote y otras series
    ...(product?.publicId === row.productPublicId ? {} : { lot: '', lotMfg: '', lotExp: '', serialsText: '' }),
    errors: withoutErrors(row.errors, 'product', 'row', 'lot', 'serials'),
  }
}

/** 2026-10-20: ¿la fila NUEVA pide el lote o las series en la misma línea? (producto por lote o por serie ya escogido). */
export function needsInlineCapture(row: LineRow): boolean {
  return row.lineId === null && Boolean(row.productPublicId) && (row.trackingTypeCode === 'LOT' || row.trackingTypeCode === 'SERIAL')
}

/** Se teclea el lote, la fabricación o el vencimiento de la fila nueva. */
export function onLotInput(row: LineRow, field: 'lot' | 'lotMfg' | 'lotExp', text: string): LineRow {
  return { ...row, [field]: text, errors: withoutErrors(row.errors, 'lot', 'lotExp', 'row') }
}

/** Se teclean las series de la fila nueva (una por renglón): lo recibido es el número de series (como en «Lote y series»). */
export function onSerialsInput(row: LineRow, text: string): LineRow {
  const n = parseSerials(text).length
  const received = n > 0 ? String(n) : ''
  return {
    ...row,
    serialsText: text,
    received,
    expected: row.mirror ? received : row.expected,
    errors: withoutErrors(row.errors, 'serials', 'received', 'row'),
  }
}

/** Lote 16: se elige (o se quita) la posición destino de la fila. El espacio libre lo vuelve a informar el servidor al guardar. */
export function onTargetPicked(
  row: LineRow,
  bin: { id?: number | null; code?: string | null; zoneTypeCode?: string | null } | null,
): LineRow {
  return {
    ...row,
    targetBinId: bin?.id ?? null,
    targetBinCode: bin?.code ?? null,
    targetZoneTypeCode: bin?.zoneTypeCode ?? null,
    targetFreeQty: null,
    errors: withoutErrors(row.errors, 'target', 'row'),
  }
}

function sameQty(text: string, saved: number | null): boolean {
  const n = parseQtyText(text)
  if (Number.isNaN(n)) return false
  return n === saved
}

/** ¿La fila tiene algo tecleado que no está guardado? (la fila vacía del final no cuenta; con documento el esperado no se
 *  edita y no cuenta). */
export function isDirty(row: LineRow, manual = true): boolean {
  if (row.original === null) return !isEmptyRow(row)
  return (
    row.productPublicId !== row.original.productPublicId ||
    (manual && !sameQty(row.expected, row.original.expected)) ||
    !sameQty(row.received, row.original.received) ||
    row.targetBinId !== row.original.targetBinId
  )
}

/** Diferencia de la fila (recibido − esperado) como en el servidor: sin esperado, un ciego espera lo recibido y una línea
 *  extra de un recibo con documento espera 0. null = sin recibido que comparar. */
export function rowVariance(row: LineRow, manual: boolean): number | null {
  const rec = parseQtyText(row.received)
  if (rec === null || Number.isNaN(rec)) return null
  const exp = parseQtyText(row.expected)
  const expected = exp === null || Number.isNaN(exp) ? (manual ? rec : 0) : exp
  return Math.round((rec - expected) * 1000) / 1000
}

// ---------------------------------------------------------------------------------------------------------------------
// Guardado
// ---------------------------------------------------------------------------------------------------------------------

/** Error de captura: clave i18n y parámetros. */
export interface RowIssue {
  key: string
  params?: Record<string, string | number>
}

function qtyIssue(n: number | null, kind: 'received' | 'expected'): RowIssue | null {
  if (n === null) return kind === 'received' ? { key: 'warehouse.lineRules.receivedQtyRequired' } : null
  if (Number.isNaN(n)) return { key: 'warehouse.receipts.lines.invalidNumber' }
  if (n < 0) return { key: kind === 'received' ? 'warehouse.lineRules.receivedQtyNegative' : 'warehouse.receipts.errors.expectedQtyNegative' }
  if (n >= QTY_LIMIT) return { key: 'warehouse.lineRules.qtyTooLarge' }
  if (decimalsOf(n) > 3) return { key: 'warehouse.lineRules.qtyDecimals' }
  return null
}

export type LinePayload =
  | { kind: 'none' }
  | { kind: 'incomplete' }
  | { kind: 'invalid'; issues: Partial<Record<RowField, RowIssue>> }
  | { kind: 'add'; body: Schemas['ReceiptLineRequest'] }
  | { kind: 'update'; lineId: number; body: Schemas['ReceiptLineUpdateRequest'] }

/**
 * Qué mandar al API por una fila. Nueva: POST cuando tiene producto y recibido (si falta alguno, `incomplete`: se espera).
 * Guardada: PUT solo con lo que cambió (`expectedQty`/`clearExpected` y `productPublicId` solo sin documento). Sin
 * cambios: `none`. Con lo tecleado inválido: `invalid` (no se manda).
 */
export function linePayload(row: LineRow, manual: boolean, isReturn = false): LinePayload {
  const received = parseQtyText(row.received)
  const expected = parseQtyText(row.expected)

  if (row.lineId === null || row.original === null) {
    if (isEmptyRow(row)) return { kind: 'none' }
    if (!row.productPublicId || received === null) return { kind: 'incomplete' }
    // producto por lote o por serie (2026-10-20): se espera a que el lote / las series estén en la misma línea
    const serials = parseSerials(row.serialsText)
    if (row.trackingTypeCode === 'LOT' && row.lot.trim() === '' && received > 0) return { kind: 'incomplete' }
    if (row.trackingTypeCode === 'SERIAL' && serials.length === 0) return { kind: 'incomplete' }
    const issues: Partial<Record<RowField, RowIssue>> = {}
    const ri = qtyIssue(received, 'received')
    if (ri) issues.received = ri
    const ei = manual ? qtyIssue(expected, 'expected') : null
    if (ei) issues.expected = ei
    if (!ri && (row.trackingTypeCode === 'LOT' || row.trackingTypeCode === 'SERIAL')) {
      for (const li of receiptLineIssues({
        sku: row.sku,
        trackingTypeCode: row.trackingTypeCode,
        receivedQty: received,
        lot: row.lot,
        lotManufactureDate: row.lotMfg,
        lotExpiryDate: row.lotExp,
        serials,
        isReturn,
      })) {
        const field: RowField | null =
          li.field === 'lot' ? 'lot' : li.field === 'lotExpiryDate' ? 'lotExp' : li.field === 'serialNumbers' ? 'serials' : null
        if (field) issues[field] = { key: `warehouse.lineRules.${li.code}`, params: li.params }
      }
    }
    if (Object.keys(issues).length > 0) return { kind: 'invalid', issues }
    const body: Schemas['ReceiptLineRequest'] = { productPublicId: row.productPublicId, receivedQty: received }
    if (row.trackingTypeCode === 'LOT' && row.lot.trim() !== '') body.lot = { number: row.lot.trim(), manufactureDate: row.lotMfg || null, expiryDate: row.lotExp || null }
    if (row.trackingTypeCode === 'SERIAL') body.serialNumbers = serials
    if (manual && expected !== null) body.expectedQty = expected
    if (row.targetBinId !== null) body.targetBinId = row.targetBinId
    return { kind: 'add', body }
  }

  const issues: Partial<Record<RowField, RowIssue>> = {}
  if (!row.productPublicId) issues.product = { key: 'warehouse.receipts.errors.productRequired' }
  const ri = qtyIssue(received, 'received')
  if (ri) issues.received = ri
  const ei = manual ? qtyIssue(expected, 'expected') : null
  if (ei) issues.expected = ei
  if (Object.keys(issues).length > 0) return { kind: 'invalid', issues }

  const body: Schemas['ReceiptLineUpdateRequest'] = {}
  if (received !== row.original.received) body.receivedQty = received
  if (manual && expected !== row.original.expected) {
    if (expected === null) body.clearExpected = true
    else body.expectedQty = expected
  }
  if (manual && row.asnLineId === null && row.productPublicId !== row.original.productPublicId) body.productPublicId = row.productPublicId
  if (row.targetBinId !== row.original.targetBinId) {
    if (row.targetBinId === null) body.clearTargetBin = true
    else body.targetBinId = row.targetBinId
  }
  return Object.keys(body).length === 0 ? { kind: 'none' } : { kind: 'update', lineId: row.lineId, body }
}

/** Línea nueva que devolvió el POST: la de id más alto que aún no está en la rejilla. */
export function newLineFrom(lines: readonly LineDto[] | null | undefined, knownIds: ReadonlySet<number>): LineDto | null {
  let found: LineDto | null = null
  for (const l of lines ?? []) {
    if (l.id == null || knownIds.has(l.id)) continue
    if (!found || (found.id ?? 0) < l.id) found = l
  }
  return found
}

/**
 * Fila tras guardarse: si no se tecleó nada más mientras viajaba, queda como la devolvió el servidor (vuelve a decidir si
 * copia); si se siguió tecleando, se conserva lo tecleado y solo se actualiza lo guardado (quedará sin guardar).
 */
export function mergeSaved(current: LineRow, sent: LineRow, line: LineDto): LineRow {
  const fresh = rowFromLine(line, current.key)
  const untouched =
    current.expected === sent.expected &&
    current.received === sent.received &&
    current.productPublicId === sent.productPublicId &&
    current.lot === sent.lot &&
    current.lotMfg === sent.lotMfg &&
    current.lotExp === sent.lotExp &&
    current.serialsText === sent.serialsText &&
    current.targetBinId === sent.targetBinId
  if (untouched) return fresh
  return { ...current, lineId: fresh.lineId, asnLineId: fresh.asnLineId, original: fresh.original, saving: false, errors: {} }
}

/**
 * Pone al día la rejilla con el recibo del servidor (otra consulta, otra pantalla, la app): las filas sin cambios toman lo
 * guardado; las que tienen algo tecleado o se están guardando se conservan; las líneas que ya no existen se quitan; las
 * nuevas se agregan antes de las filas sin guardar (salvo mientras viaja un alta: `holdNew`, para no duplicarla).
 */
export function reconcileRows(
  rows: readonly LineRow[],
  lines: readonly LineDto[] | null | undefined,
  mode: RowsMode,
  newKey: () => string,
): LineRow[] {
  const byId = new Map<number, LineDto>()
  for (const l of lines ?? []) if (l.id != null) byId.set(l.id, l)
  const holdNew = rows.some((r) => r.lineId === null && r.saving)

  const saved: LineRow[] = []
  const pending: LineRow[] = []
  const seen = new Set<number>()
  for (const r of rows) {
    if (r.lineId === null) {
      pending.push(r)
      continue
    }
    const line = byId.get(r.lineId)
    if (!line) continue
    seen.add(r.lineId)
    if (r.saving || isDirty(r, mode.manual)) {
      // Lote 16: si el destino no se tocó en la fila, manda el del servidor ("Usar posiciones sugeridas", otra pantalla)
      const targetKept = r.saving || r.original === null || r.targetBinId !== r.original.targetBinId
      saved.push({
        ...r,
        asnLineId: line.asnLineId ?? null,
        lotNumber: line.lotNumber ?? null,
        lotExpiry: line.expiryDate ?? null,
        postedQty: line.postedQty ?? 0,
        documentExpected: line.documentExpectedQty ?? null,
        serialCount: line.serialNumbers?.length ?? 0,
        allocatedToCrossDock: line.allocatedToCrossDock ?? 0,
        // Lote 262: con documento lo esperado no se teclea y lo vuelve a repartir el servidor entre las hermanas: va el del servidor
        ...(mode.manual || !r.original ? {} : { expected: qtyText(line.expectedQty) }),
        ...(targetKept || !r.original ? {} : { ...targetFromLine(line), original: { ...r.original, targetBinId: line.targetBinId ?? null } }),
      })
    } else {
      saved.push({ ...rowFromLine(line, r.key), errors: r.errors })
    }
  }
  if (!holdNew) {
    const added = [...byId.values()].filter((l) => !seen.has(l.id ?? 0)).sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    for (const l of added) saved.push(rowFromLine(l))
  }
  const keep = mode.manual && mode.editable ? pending : pending.filter((r) => !isEmptyRow(r))
  const out = [...saved, ...(mode.editable ? keep : [])]
  return mode.manual && mode.editable ? ensureTrailingEmpty(out, newKey) : out
}

/** Errores del API de una fila (`line.receivedQty`, `expectedQty`, `productPublicId`, `line`…) por campo; sin campo, el título. */
export function rowErrorsFromProblem(problem: { title: string; errors: Record<string, string[]> }): RowErrors {
  const out: RowErrors = {}
  for (const [raw, msgs] of Object.entries(problem.errors)) {
    const msg = msgs[0]
    if (!msg) continue
    const k = raw.replace(/^\$\./, '').replace(/^line\./i, '').toLowerCase()
    const field: RowField =
      k === 'receivedqty'
        ? 'received'
        : k === 'expectedqty'
          ? 'expected'
          : k === 'productpublicid'
            ? 'product'
            : k === 'targetbinid' || k === 'targetbincode' || k === 'cleartargetbin'
              ? 'target'
              : k === 'lot.expirydate'
                ? 'lotExp'
                : k === 'lot' || k.startsWith('lot.')
                ? 'lot'
                : k === 'serialnumbers'
                  ? 'serials'
                  : 'row'
    out[field] = out[field] ? `${out[field]} ${msg}` : msg
  }
  if (Object.keys(out).length === 0) out.row = problem.title
  return out
}

/** Lote 16: ¿la fila (guardada) necesita posición destino para confirmar un recibo directo? Ver `needsTarget`. */
export function rowNeedsTarget(row: LineRow): boolean {
  if (row.lineId === null) return false
  const received = parseQtyText(row.received)
  return needsTarget({
    received: received === null || Number.isNaN(received) ? null : received,
    trackingTypeCode: row.trackingTypeCode,
    lotNumber: row.lotNumber,
    allocatedToCrossDock: row.allocatedToCrossDock,
  })
}

/** Lote 16: líneas guardadas que necesitan posición destino y no la tienen ("Falta la posición destino en {n} línea(s)."). */
export function missingTargets(rows: readonly LineRow[]): number {
  return rows.filter((r) => rowNeedsTarget(r) && r.targetBinId === null).length
}

/**
 * Lote 262 (ReceiptRules.ValidateTracking al confirmar): ¿la fila guardada de un producto por lote recibe algo nuevo (más de lo
 * asentado en tandas) sin lote o con un lote sin vencimiento? En una devolución solo cuenta la falta del lote (el servidor no
 * revisa ahí el vencimiento al confirmar).
 */
export function rowMissingLot(row: LineRow, isReturn = false): boolean {
  if (row.lineId === null || row.trackingTypeCode !== 'LOT') return false
  const received = parseQtyText(row.received)
  if (received === null || Number.isNaN(received) || received - row.postedQty <= 0) return false
  if (!row.lotNumber) return true
  return !isReturn && !row.lotExpiry
}

/** Lote 262: líneas por lote que no se pueden confirmar así ("Falta el lote o su vencimiento en {n} línea(s)…"). */
export function missingLots(rows: readonly LineRow[], isReturn = false): number {
  return rows.filter((r) => rowMissingLot(r, isReturn)).length
}

export type ConfirmBlocker = 'confirmed' | 'noLines' | 'saving' | 'unsaved' | 'errors' | 'lotMissing' | 'noTarget'

/** Por qué no se puede confirmar todavía (null = se puede): confirmado, sin líneas guardadas, guardando, filas sin guardar
 *  o con error, líneas por lote sin lote o sin vencimiento (Lote 262) y, en un recibo directo (Lote 16), líneas sin posición destino. */
export function confirmBlockers(rows: readonly LineRow[], isOpen: boolean, manual = true, direct = false, isReturn = false): ConfirmBlocker | null {
  if (!isOpen) return 'confirmed'
  if (rows.some((r) => r.saving)) return 'saving'
  if (rows.some((r) => isDirty(r, manual))) return 'unsaved'
  if (!rows.some((r) => r.lineId !== null)) return 'noLines'
  if (rows.some((r) => Object.keys(r.errors).length > 0)) return 'errors'
  if (missingLots(rows, isReturn) > 0) return 'lotMissing'
  if (direct && missingTargets(rows) > 0) return 'noTarget'
  return null
}
