// Lote 265 — ítems de la orden en la pistola: el avance por ítem, el escaneo con la cantidad pendiente sugerida, la confirmación (sumada) y «Todo despachado» (sin serie ni kits que no
// cierran). Las confirmaciones son las mismas `SalesPick` del despacho guiado: el cuerpo que se encola no cambia.
import {
  addConfirmation,
  allConfirmed,
  applyAllDispatched,
  checkConfirmQty,
  confirmedQty,
  findItemForProduct,
  itemRows,
  orderProgress,
  pendingQty,
  planAllDispatched,
  undoItem,
} from './orderItems'
import { buildDispatchLines, buildTasks, type LocalSalesLine } from './salesDispatchLogic'

const line = (over: Partial<LocalSalesLine> & { id: number }): LocalSalesLine => ({
  productPublicId: 'p1',
  sku: 'MED',
  productName: 'Medicina',
  qtyOrdered: 0,
  qtyReserved: 0,
  qtyShipped: 0,
  qtyBackordered: 0,
  isKit: false,
  components: [],
  reservations: [],
  ...over,
})

const LINES: LocalSalesLine[] = [
  line({ id: 50, qtyReserved: 6, reservations: [{ binId: 1, binCode: 'A-01', lotId: 7, lotNumber: 'L-7', quantity: 4, productPublicId: null, sku: null, productName: null }, { binId: 2, binCode: 'A-02', lotId: null, lotNumber: null, quantity: 2, productPublicId: null, sku: null, productName: null }] }),
  line({ id: 60, productPublicId: 'p2', sku: 'GUA', productName: 'Guantes', qtyReserved: 3, reservations: [{ binId: 3, binCode: 'B-01', lotId: null, lotNumber: null, quantity: 3, productPublicId: null, sku: null, productName: null }] }),
  line({ id: 70, productPublicId: 'p3', sku: 'CAM', productName: 'Cámara', qtyReserved: 1, reservations: [{ binId: 4, binCode: 'C-01', lotId: null, lotNumber: null, quantity: 1, productPublicId: null, sku: null, productName: null }] }),
]
const kitLine = (perA: number, qtyA: number, perB: number, qtyB: number): LocalSalesLine =>
  line({
    id: 80,
    productPublicId: 'k1',
    sku: 'KIT',
    productName: 'Kit',
    isKit: true,
    qtyReserved: 2,
    components: [
      { productPublicId: 'ca', sku: 'CA', name: 'Pieza A', qtyPerKit: perA },
      { productPublicId: 'cb', sku: 'CB', name: 'Pieza B', qtyPerKit: perB },
    ],
    reservations: [
      { binId: 5, binCode: 'K-01', lotId: null, lotNumber: null, quantity: qtyA, productPublicId: 'ca', sku: 'CA', productName: 'Pieza A' },
      { binId: 6, binCode: 'K-02', lotId: null, lotNumber: null, quantity: qtyB, productPublicId: 'cb', sku: 'CB', productName: 'Pieza B' },
    ],
  })

describe('ítems de la orden', () => {
  const tasks = buildTasks(LINES)

  it('cada parte reservada es un ítem con su avance', () => {
    const rows = itemRows(tasks, [{ taskKey: tasks[0].key, binId: 1, binCode: 'A-01', qty: 4 }, { taskKey: tasks[1].key, binId: 2, binCode: 'A-02', qty: 1 }])
    expect(rows.map((r) => [r.task.sku, r.task.binCode, r.task.lotNumber, r.task.qty, r.confirmed, r.pending, r.state])).toEqual([
      ['MED', 'A-01', 'L-7', 4, 4, 0, 'done'],
      ['MED', 'A-02', null, 2, 1, 1, 'partial'],
      ['GUA', 'B-01', null, 3, 0, 3, 'pending'],
      ['CAM', 'C-01', null, 1, 0, 1, 'pending'],
    ])
    expect(orderProgress(tasks, [{ taskKey: tasks[0].key, binId: 1, binCode: 'A-01', qty: 4 }])).toEqual({ doneItems: 1, items: 4, confirmed: 4, total: 10 })
  })

  it('escanear un producto busca el primer ítem con algo pendiente; fuera de la orden o completo es un error, sin sumar', () => {
    expect(findItemForProduct(tasks, [], 'p1', '7501')).toEqual({ task: tasks[0] })
    const afterFirst = [{ taskKey: tasks[0].key, binId: 1, binCode: 'A-01', qty: 4 }]
    expect(findItemForProduct(tasks, afterFirst, 'p1', '7501')).toEqual({ task: tasks[1] })   // la segunda posición del mismo producto
    expect(findItemForProduct(tasks, [], null, 'gua')).toEqual({ task: tasks[2] })   // por SKU escrito
    expect(findItemForProduct(tasks, [], 'p9', 'OTRO')).toEqual({ error: 'notInOrder' })
    const allMed = [...afterFirst, { taskKey: tasks[1].key, binId: 2, binCode: 'A-02', qty: 2 }]
    expect(findItemForProduct(tasks, allMed, 'p1', 'MED')).toEqual({ error: 'complete', sku: 'MED' })
  })

  it('la cantidad sugerida es lo pendiente; se confirma menos o igual, nunca más', () => {
    const t = tasks[2]
    expect(pendingQty(t, [])).toBe(3)
    expect(checkConfirmQty(t, [], '3')).toBeNull()
    expect(checkConfirmQty(t, [], '2,5')).toBeNull()
    expect(checkConfirmQty(t, [], '4')).toBe('qtyTooMuch')
    expect(checkConfirmQty(t, [], '0')).toBe('qtyInvalid')
    expect(checkConfirmQty(t, [], 'x')).toBe('qtyInvalid')
    const one = addConfirmation([], t, { id: 3, code: 'B-01' }, 1)
    expect(pendingQty(t, one)).toBe(2)
    expect(checkConfirmQty(t, one, '3')).toBe('qtyTooMuch')
  })

  it('confirmar dos veces en la misma posición se suma en una sola línea; otra posición va aparte; deshacer lo quita todo', () => {
    const t = tasks[2]
    let picks = addConfirmation([], t, { id: 3, code: 'B-01' }, 1)
    picks = addConfirmation(picks, t, { id: 3, code: 'B-01' }, 1)
    expect(picks).toEqual([{ taskKey: t.key, binId: 3, binCode: 'B-01', qty: 2 }])
    picks = addConfirmation(picks, t, { id: 9, code: 'Z-09' }, 1)
    expect(confirmedQty(t, picks)).toBe(3)
    expect(buildDispatchLines(tasks, picks)).toEqual([
      { lineId: 60, quantity: 2, binId: 3 },
      { lineId: 60, quantity: 1, binId: 9 },
    ])
    expect(undoItem(picks, t.key)).toEqual([])
  })

  it('«Todo despachado» confirma lo pendiente con la posición y el lote reservados, sin los productos por serie', () => {
    const partial = [{ taskKey: tasks[1].key, binId: 2, binCode: 'A-02', qty: 1 }]
    const plan = planAllDispatched(tasks, partial, new Set(['p3']))
    expect(plan.items).toBe(3)
    expect(plan.serial).toBe(1)
    expect(plan.kits).toEqual([])
    const picks = applyAllDispatched(tasks, partial, plan)
    expect(allConfirmed(tasks, picks)).toBe(false)   // la cámara (serie) sigue pendiente
    expect(buildDispatchLines(tasks, picks)).toEqual([
      { lineId: 50, quantity: 2, binId: 2 },
      { lineId: 50, quantity: 4, binId: 1, lotId: 7 },
      { lineId: 60, quantity: 3, binId: 3 },
    ])
    const rest = addConfirmation(picks, tasks[3], { id: 4, code: 'C-01' }, 1)
    expect(allConfirmed(tasks, rest)).toBe(true)
    expect(planAllDispatched(tasks, rest, new Set()).items).toBe(0)
  })

  it('un kit que cierra en kits completos entra; uno que no, se queda fuera y se nombra', () => {
    const full = buildTasks([kitLine(1, 2, 2, 4)])   // 2 kits exactos
    const ok = planAllDispatched(full, [], new Set())
    expect(ok.kits).toEqual([])
    expect(ok.items).toBe(2)
    expect(buildDispatchLines(full, applyAllDispatched(full, [], ok))).toEqual([{ lineId: 80, quantity: 2 }])

    const odd = buildTasks([kitLine(1, 2, 2, 3)])   // a la pieza B le falta una para el segundo kit
    const bad = planAllDispatched(odd, [], new Set())
    expect(bad.items).toBe(0)
    expect(bad.kits).toEqual(['KIT'])

    const serialKit = planAllDispatched(full, [], new Set(['cb']))   // una pieza por serie: el kit va aparte
    expect(serialKit.items).toBe(0)
    expect(serialKit.kits).toEqual(['KIT'])
  })
})
