// Calculadora de cantidad (pedido del dueño 2026-10-05): para contar estibas sin sumar de cabeza. Cada BLOQUE es filas × columnas (enteros) y se
// suma lo SUELTO (admite decimales, como la cantidad normal): «5 filas de 3 columnas y 10 sueltas» = (5 × 3) + 10 = 25. Solo el total sale de aquí: lo
// que se guarda y se manda es la cantidad (no se guarda la fórmula). Lógica pura, sin React.
// 2026-10-07 (dueño): el bloque trae además el FONDO (cuántas hay una detrás de otra): filas × columnas × fondo. Es opcional: en blanco vale 1, así que lo
// de antes no cambia («5 filas de 3 columnas con fondo de 2 y 10 sueltas» = (5 × 3 × 2) + 10 = 40).

export interface CalcBlock {
  rows: string
  cols: string
  /** Fondo: cuántas hay una detrás de otra. En blanco = 1. */
  depth: string
  /** 'pack' = el bloque cuenta empaques (cajas, barriles…); omitido o 'base' = unidades. Solo cuenta si el producto tiene empaque. */
  unit?: 'pack' | 'base'
}

export interface CalcState {
  blocks: CalcBlock[]
  /** Unidades sueltas. */
  extra: string
  /** Empaques sueltos (enteros); solo con empaque del producto. */
  extraPacks?: string
}

/** Empaque del producto: cuántas unidades base trae y cómo se llama (Caja, Barril…). Inventario siempre en unidades base. */
export interface CalcPack {
  qty: number
  name: string
}

/** Tope de la cantidad calculada (misma idea que el máximo del servidor: nada absurdo por un dedo de más). */
export const CALC_MAX = 9_999_999

export const EMPTY_BLOCK: CalcBlock = { rows: '', cols: '', depth: '' }

export function emptyCalc(): CalcState {
  return { blocks: [{ ...EMPTY_BLOCK }], extra: '' }
}

/** Arranca la calculadora con lo que ya estaba escrito en la cantidad (queda como «sueltas»), para no perderlo al cambiar de modo. */
export function calcFromText(text: string): CalcState {
  const t = text.trim()
  return { blocks: [{ ...EMPTY_BLOCK }], extra: t }
}

function parseInteger(text: string): number | null {
  const t = text.trim()
  if (t === '') return null
  return /^\d+$/.test(t) ? Number(t) : Number.NaN
}

function parseExtra(text: string): number | null {
  const t = text.trim()
  if (t === '') return null
  const n = Number(t.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : Number.NaN
}

export type CalcIssue = 'incompleteBlock' | 'invalid' | 'tooLarge' | 'empty'

export interface CalcResult {
  /** Total; null mientras no se pueda calcular (algo incompleto, inválido o todo en blanco). */
  total: number | null
  /** «(5 × 3) + (4 × 3) + 10»; vacío si no hay nada que mostrar. */
  expression: string
  issue: CalcIssue | null
}

/**
 * Suma los bloques con filas y columnas escritas (por su fondo; 1 si está en blanco) y lo suelto. Un bloque con solo una de las dos medidas es un error (`incompleteBlock`); un bloque en
 * blanco se ignora; algo que no es un número, `invalid`; todo en blanco, `empty` (sin total todavía, no es error).
 */
export function calcTotal(state: CalcState, pack?: CalcPack | null): CalcResult {
  const parts: string[] = []
  let total = 0
  let any = false
  for (const b of state.blocks) {
    const r = parseInteger(b.rows)
    const c = parseInteger(b.cols)
    const d = parseInteger(b.depth ?? '')
    if (r === null && c === null) {
      // solo el fondo, sin filas ni columnas: bloque incompleto (en blanco del todo se ignora)
      if (d !== null) return { total: null, expression: parts.join(' + '), issue: Number.isNaN(d) || d < 1 ? 'invalid' : 'incompleteBlock' }
      continue
    }
    if (Number.isNaN(r) || Number.isNaN(c) || Number.isNaN(d) || (d !== null && d < 1)) return { total: null, expression: parts.join(' + '), issue: 'invalid' }
    if (r === null || c === null) return { total: null, expression: parts.join(' + '), issue: 'incompleteBlock' }
    const depth = d ?? 1
    const asPack = pack != null && b.unit === 'pack'
    const base = d === null ? `(${r} × ${c})` : `(${r} × ${c} × ${depth})`
    parts.push(asPack ? `${base} × ${formatPart(pack.qty)}` : base)
    total += (r as number) * (c as number) * depth * (asPack ? pack.qty : 1)
    any = true
  }
  if (pack != null) {
    const packs = parseInteger(state.extraPacks ?? '')
    if (Number.isNaN(packs)) return { total: null, expression: parts.join(' + '), issue: 'invalid' }
    if (packs !== null) {
      parts.push(`${packs} × ${formatPart(pack.qty)}`)
      total += packs * pack.qty
      any = true
    }
  }
  const extra = parseExtra(state.extra)
  if (Number.isNaN(extra)) return { total: null, expression: parts.join(' + '), issue: 'invalid' }
  if (extra !== null) {
    parts.push(formatPart(extra))
    total += extra
    any = true
  }
  if (!any) return { total: null, expression: '', issue: 'empty' }
  if (total > CALC_MAX) return { total: null, expression: parts.join(' + '), issue: 'tooLarge' }
  return { total: roundQty(total), expression: parts.join(' + '), issue: null }
}

/** La cantidad como texto del campo (sin ceros de más ni notación científica; hasta 3 decimales como el servidor). */
export function totalToText(total: number | null): string {
  return total === null ? '' : String(roundQty(total))
}

function roundQty(n: number): number {
  return Math.round(n * 1000) / 1000
}

function formatPart(n: number): string {
  return String(roundQty(n))
}

export function addBlock(state: CalcState): CalcState {
  return { ...state, blocks: [...state.blocks, { ...EMPTY_BLOCK }] }
}

export function removeBlock(state: CalcState, index: number): CalcState {
  if (state.blocks.length <= 1) return { ...state, blocks: [{ ...EMPTY_BLOCK }] }
  return { ...state, blocks: state.blocks.filter((_, i) => i !== index) }
}

export function setBlock(state: CalcState, index: number, patch: Partial<CalcBlock>): CalcState {
  return { ...state, blocks: state.blocks.map((b, i) => (i === index ? { ...b, ...patch } : b)) }
}

/** «= 7 Caja + 4»: cuántos empaques completos y cuántas unidades sueltas son `total` unidades. null si no hay empaque o no alcanza uno. */
export function splitByPack(total: number, pack: CalcPack | null | undefined): { packs: number; loose: number } | null {
  if (!pack || !(pack.qty > 0) || !(total >= pack.qty)) return null
  const packs = Math.floor(roundQty(total) / pack.qty)
  return { packs, loose: roundQty(total - packs * pack.qty) }
}

/** Texto corto del empaque: «Caja de 12». */
export function packLabel(pack: CalcPack, of = 'de'): string {
  return `${pack.name} ${of} ${formatPart(pack.qty)}`
}

/**
 * Equivalente en empaque de una cantidad escrita (en unidades base), para mostrarlo bajo el campo: `split` = «= 2 Paquete + 3 sueltas» cuando alcanza al
 * menos un empaque; `info` = solo recordar el empaque («Empaque: Paquete de 6») cuando no alcanza o la cantidad no es un número; null si el producto va por unidad.
 */
export type PackHint = { kind: 'split'; packs: number; loose: number } | { kind: 'info' }

export function packHint(qtyText: string, pack: CalcPack | null | undefined): PackHint | null {
  if (!pack || !(pack.qty > 0)) return null
  const n = Number(qtyText.trim().replace(',', '.'))
  const split = Number.isFinite(n) ? splitByPack(n, pack) : null
  return split ? { kind: 'split', ...split } : { kind: 'info' }
}
