// Lote 265 — despacho POR ORDEN en la pistola: lógica pura del listado de órdenes (sin base ni red). Con la compañía en modo ORDER (Tenant.SalesDispatchMode, viaja en el registro y en
// cada latido del aparato) la pantalla de despacho muestra SOLO las órdenes de venta listas para despachar, en dos secciones —«Hoy» y «Más tarde»— con el orden del tablero de la web
// (el lugar `boardRank` que manda el servidor), y se buscan escaneando el número de la orden o del documento de despacho (DSP-#####) o escribiendo parte del número o del cliente.
import type { LocalSalesOrder } from './localSales'

export type SalesDispatchMode = 'BATCH' | 'ORDER'

/** BATCH | ORDER (sin distinguir mayúsculas); cualquier otra cosa, o nada (un aparato que todavía no recibió el latido), es BATCH: como siempre. */
export function parseSalesDispatchMode(value: string | null | undefined): SalesDispatchMode {
  return (value ?? '').trim().toUpperCase() === 'ORDER' ? 'ORDER' : 'BATCH'
}

/**
 * ¿La pantalla de despacho trabaja por orden? Solo con el modo ORDER y si la compañía no exige avisos de salida (con EXIT_NOTICE no se despachan órdenes de venta desde el aparato:
 * se queda la lista de siempre).
 */
export function orderModeActive(mode: SalesDispatchMode, dispatchRequirement: string | null | undefined): boolean {
  return mode === 'ORDER' && dispatchRequirement !== 'EXIT_NOTICE'
}

/** La fecha local del aparato como 'YYYY-MM-DD' (la que se compara con el día de despacho de la orden). */
export function localToday(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d}`
}

/** «Hoy» si la orden ya debe salir (su día llegó o pasó, o no tiene día: órdenes de antes del Lote 263); si no, «Más tarde». Lo no despachado pasa solo a «Hoy» al día siguiente. */
export function dispatchSection(dispatchDate: string | null | undefined, today: string): 'today' | 'later' {
  const d = (dispatchDate ?? '').slice(0, 10)
  return d === '' || d <= today ? 'today' : 'later'
}

export interface BoardSections {
  today: LocalSalesOrder[]
  later: LocalSalesOrder[]
  /** Las que esperan la aprobación del cliente nuevo: el servidor no deja despacharlas, así que no se listan (solo se cuentan). */
  awaiting: number
}

/** Reparte las órdenes (ya en el orden del tablero) en «Hoy» y «Más tarde», conservando el orden; aparta las que esperan aprobación del cliente. */
export function boardSections(orders: readonly LocalSalesOrder[], today: string): BoardSections {
  const out: BoardSections = { today: [], later: [], awaiting: 0 }
  for (const o of orders) {
    if (o.awaitingClientApproval) {
      out.awaiting += 1
      continue
    }
    out[dispatchSection(o.dispatchDate, today)].push(o)
  }
  return out
}

/** Texto sin mayúsculas ni tildes, para buscar «peña» con «pena» o «PEÑA». */
export function fold(text: string | null | undefined): string {
  return (text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

/** Filtra mientras se escribe: el número de la orden, el del documento de despacho, el cliente o el consignatario que contengan lo escrito. Vacío = todas. */
export function filterBoard(orders: readonly LocalSalesOrder[], query: string): LocalSalesOrder[] {
  const q = fold(query)
  if (!q) return [...orders]
  return orders.filter((o) => [o.number, o.dispatchDocNumber, o.clientName, o.consigneeName].some((v) => fold(v).includes(q)))
}

/**
 * La orden de la lista que corresponde a un código ESCANEADO (o escrito y aceptado): el número exacto de la orden o de su documento de despacho (sin distinguir mayúsculas) o, si
 * no, la única cuyo número termina en lo leído (p. ej. «00012»). null si no hay o si hay varias.
 */
export function matchScanned(orders: readonly LocalSalesOrder[], code: string): LocalSalesOrder | null {
  const c = fold(code)
  if (!c) return null
  const exact = orders.find((o) => fold(o.number) === c || (o.dispatchDocNumber != null && fold(o.dispatchDocNumber) === c))
  if (exact) return exact
  const tail = orders.filter((o) => fold(o.number).endsWith(c))
  return tail.length === 1 ? tail[0] : null
}
