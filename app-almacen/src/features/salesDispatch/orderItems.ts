// Lote 265 — despacho POR ORDEN en la pistola: lógica pura de la vista «ítems de la orden» (sin base ni red). Al abrir una orden salen sus ítems —cada parte reservada: SKU, nombre,
// cantidad a sacar, lote y posición— con su avance (confirmado / pendiente), y se despachan de tres maneras mezclables:
//   1. escanear el producto: se busca entre los ítems pendientes y se SUGIERE lo pendiente (lo reservado menos lo ya confirmado); el operario confirma o cambia la cantidad;
//   2. tocar el ítem: la misma confirmación;
//   3. «Todo despachado»: confirma de una vez todo lo pendiente con la cantidad, la posición y el lote reservados (sin los productos por serie ni los kits que no cierran en kits
//      completos: esos se confirman aparte).
// Las confirmaciones son `SalesPick` (las mismas del despacho guiado), así que el cuerpo que se encola es el de siempre y el servidor valida al sincronizar que no se saque más de lo
// reservado. A diferencia del despacho guiado, un ítem admite varias confirmaciones (se suman) hasta completar lo reservado.
import { parseQty, type SalesPick, type SalesTask } from './salesDispatchLogic'

const EPS = 1e-9
const round3 = (n: number) => Math.round(n * 1000) / 1000

/** Lo ya confirmado de un ítem (todas sus confirmaciones, de la posición que sea). */
export function confirmedQty(task: SalesTask, picks: readonly SalesPick[]): number {
  return round3(picks.filter((p) => p.taskKey === task.key).reduce((s, p) => s + p.qty, 0))
}

/** Lo que falta de un ítem: lo reservado menos lo confirmado (nunca negativo). */
export function pendingQty(task: SalesTask, picks: readonly SalesPick[]): number {
  return Math.max(0, round3(task.qty - confirmedQty(task, picks)))
}

export type ItemState = 'pending' | 'partial' | 'done'

export interface OrderItemRow {
  task: SalesTask
  confirmed: number
  pending: number
  state: ItemState
}

/** Las filas de la vista, en el orden de las tareas (el de las líneas y las reservas que dejó el servidor). */
export function itemRows(tasks: readonly SalesTask[], picks: readonly SalesPick[]): OrderItemRow[] {
  return tasks.map((task) => {
    const confirmed = confirmedQty(task, picks)
    const pending = pendingQty(task, picks)
    return { task, confirmed, pending, state: pending <= EPS ? 'done' : confirmed > EPS ? 'partial' : 'pending' }
  })
}

/** Avance de la orden: ítems completos de cuántos, y piezas confirmadas de cuántas. */
export function orderProgress(tasks: readonly SalesTask[], picks: readonly SalesPick[]): { doneItems: number; items: number; confirmed: number; total: number } {
  const rows = itemRows(tasks, picks)
  return {
    doneItems: rows.filter((r) => r.state === 'done').length,
    items: rows.length,
    confirmed: round3(rows.reduce((s, r) => s + r.confirmed, 0)),
    total: round3(rows.reduce((s, r) => s + r.task.qty, 0)),
  }
}

/** ¿Ya está todo confirmado? (sin ítems, no). */
export function allConfirmed(tasks: readonly SalesTask[], picks: readonly SalesPick[]): boolean {
  return tasks.length > 0 && tasks.every((t) => pendingQty(t, picks) <= EPS)
}

export type ItemLookup = { task: SalesTask } | { error: 'notInOrder' | 'complete'; sku?: string }

/**
 * El ítem del producto ESCANEADO (por el id del catálogo local o por el SKU escrito): el primero con algo pendiente. Si el producto es de la orden pero ya está completo →
 * `complete`; si no es de la orden → `notInOrder`. Nunca suma nada por su cuenta.
 */
export function findItemForProduct(tasks: readonly SalesTask[], picks: readonly SalesPick[], productPublicId: string | null, code: string): ItemLookup {
  const wanted = code.trim().toLowerCase()
  const mine = tasks.filter((t) => (productPublicId !== null && t.productPublicId === productPublicId) || (wanted !== '' && t.sku.toLowerCase() === wanted))
  if (mine.length === 0) return { error: 'notInOrder' }
  const open = mine.find((t) => pendingQty(t, picks) > EPS)
  return open ? { task: open } : { error: 'complete', sku: mine[0].sku }
}

/** ¿Se puede confirmar esa cantidad para el ítem? Mayor que 0 y nunca más de lo pendiente. */
export function checkConfirmQty(task: SalesTask, picks: readonly SalesPick[], text: string): 'qtyInvalid' | 'qtyTooMuch' | null {
  const n = parseQty(text)
  if (n === null) return 'qtyInvalid'
  return n > pendingQty(task, picks) + EPS ? 'qtyTooMuch' : null
}

/** Suma una confirmación: si ya había una del mismo ítem y la misma posición se acumula ahí (una sola línea en el cuerpo); si no, va aparte. */
export function addConfirmation(picks: readonly SalesPick[], task: SalesTask, bin: { id: number; code: string }, qty: number): SalesPick[] {
  const at = picks.findIndex((p) => p.taskKey === task.key && p.binId === bin.id)
  if (at < 0) return [...picks, { taskKey: task.key, binId: bin.id, binCode: bin.code, qty: round3(qty) }]
  return picks.map((p, i) => (i === at ? { ...p, qty: round3(p.qty + qty) } : p))
}

/** Quita todas las confirmaciones de un ítem (vuelve a quedar pendiente completo). */
export function undoItem(picks: readonly SalesPick[], taskKey: string): SalesPick[] {
  return picks.filter((p) => p.taskKey !== taskKey)
}

export interface AllDispatchedPlan {
  /** Las confirmaciones nuevas (lo pendiente de cada ítem que entra, en su posición y lote reservados). */
  add: SalesPick[]
  /** Ítems que se confirman. */
  items: number
  /** Ítems pendientes por serie que se quedan fuera (se confirman aparte). */
  serial: number
  /** SKU de los kits que no cierran en kits completos con lo reservado (se confirman aparte). */
  kits: string[]
}

/**
 * «Todo despachado»: lo pendiente de cada ítem con la posición y el lote que el sistema reservó. Fuera quedan los productos por SERIE (`serialIds`) y las líneas de KIT cuyo total
 * (confirmado + pendiente) de cada pieza no da el MISMO número de kits completos sin piezas sueltas: esas se confirman una por una.
 */
export function planAllDispatched(tasks: readonly SalesTask[], picks: readonly SalesPick[], serialIds: ReadonlySet<string>): AllDispatchedPlan {
  const plan: AllDispatchedPlan = { add: [], items: 0, serial: 0, kits: [] }
  const kitOk = new Map<number, boolean>()
  for (const lineId of new Set(tasks.filter((t) => t.kitSku !== null).map((t) => t.lineId))) {
    const parts = tasks.filter((t) => t.lineId === lineId)
    const byProduct = new Map<string, { qty: number; per: number }>()
    for (const t of parts) {
      const cur = byProduct.get(t.productPublicId) ?? { qty: 0, per: t.perKit ?? 1 }
      cur.qty = round3(cur.qty + t.qty)
      byProduct.set(t.productPublicId, cur)
    }
    const kits = [...byProduct.values()].map((v) => v.qty / v.per)
    const ok = kits.length > 0 && kits.every((k) => Math.abs(k - Math.round(k)) <= 1e-6 && Math.round(k) >= 1 && Math.abs(k - kits[0]) <= 1e-6)
    const hasSerial = parts.some((t) => serialIds.has(t.productPublicId))
    kitOk.set(lineId, ok && !hasSerial)
    if (!(ok && !hasSerial) && parts.some((t) => pendingQty(t, picks) > EPS)) plan.kits.push(parts[0].kitSku ?? '')
  }
  for (const t of tasks) {
    const left = pendingQty(t, picks)
    if (left <= EPS) continue
    if (t.kitSku !== null) {
      if (!kitOk.get(t.lineId)) continue
    } else if (serialIds.has(t.productPublicId)) {
      plan.serial += 1
      continue
    }
    plan.add.push({ taskKey: t.key, binId: t.binId, binCode: t.binCode, qty: left })
    plan.items += 1
  }
  return plan
}

/** Aplica el plan de «Todo despachado» sobre las confirmaciones (acumulando donde ya había una del mismo ítem y posición). */
export function applyAllDispatched(tasks: readonly SalesTask[], picks: readonly SalesPick[], plan: AllDispatchedPlan): SalesPick[] {
  let out = [...picks]
  for (const a of plan.add) {
    const task = tasks.find((t) => t.key === a.taskKey)
    if (task) out = addConfirmation(out, task, { id: a.binId, code: a.binCode }, a.qty)
  }
  return out
}
