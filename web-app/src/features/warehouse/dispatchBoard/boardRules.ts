// Lote 264 — reglas puras del tablero de despacho por orden: el ÚNICO filtro (buscador, nivel —con «Sin zona»—, zona, solo urgentes, Desde/Hasta de
// «Despachados» y almacén) que se aplica a las tres listas, qué manda «Imprimir todas» (todas, en tandas de 100), cómo se nombra a dónde va una orden y si se puede
// recolectar.
// 2026-12-11 (pedido de Luis): Desde/Hasta y un buscador PROPIO (`dq` → `dispatchedSearch`) pasan al panel «Despachados»: solo filtran esa lista; el resto del filtro
// (buscador, nivel, zona, urgentes, almacén) sigue aplicando a las tres. Cada parte tiene su «Limpiar» (`boardFiltersActive` / `dispatchedFiltersActive`).
// La clasificación hoy/después, el orden y el rango de «Despachados» los decide SIEMPRE el servidor (SalesDispatchBoardRules / DispatchDayRules).
import { NO_ZONE, zoneFilterQuery } from '../../sales/dispatchZoneRules'
import type { BoardItem, BoardQuery, SalesDispatchBoardDto } from './dispatchBoardApi'

export { NO_ZONE }

/** Documentos por llamada al servidor (su máximo: `SalesDispatchDocumentRules`). «Imprimir todas» pide de a tantos, en tandas, y arma UN solo PDF con todos. */
export const PRINT_BATCH = 100
/** Tamaño de página por omisión de «Despachados». */
export const DISPATCHED_PAGE_SIZE = 25

export interface BoardFilters {
  /** Buscador libre (número de la orden, nombre o número del cliente, consignatario); va al servidor. */
  q: string
  /** Niveles (ids) y, opcional, `NO_ZONE` = «Sin zona». */
  levels: string[]
  /** Zonas (ids). */
  zones: string[]
  urgentOnly: boolean
  /** Días locales de «Despachados» ('YYYY-MM-DD'). Vacíos = hoy (lo decide el servidor). Filtro del panel «Despachados». */
  from: string
  to: string
  /** Buscador propio de «Despachados» (número de la orden o cliente); solo filtra esa lista, además del buscador del tablero. */
  dq: string
  /** publicId del almacén ('' = todos). */
  warehouse: string
}

export function emptyBoardFilters(today: string): BoardFilters {
  return { q: '', levels: [], zones: [], urgentOnly: false, from: today, to: today, dq: '', warehouse: '' }
}

/** ¿El filtro del TABLERO cambia algo respecto del de por omisión? (para su botón Limpiar; Desde/Hasta y el buscador de «Despachados» van aparte). */
export function boardFiltersActive(f: BoardFilters): boolean {
  return Boolean(f.q.trim() || f.levels.length || f.zones.length || f.urgentOnly || f.warehouse)
}

/** ¿El filtro propio de «Despachados» (Desde/Hasta, buscador) cambia algo? (para su Limpiar: vuelve a hoy y sin búsqueda). */
export function dispatchedFiltersActive(f: BoardFilters, today: string): boolean {
  return Boolean(f.dq.trim() || f.from !== today || f.to !== today)
}

/**
 * Consulta del tablero: el mismo filtro para «Sale hoy», «Sale después» y «Despachados». «Sin zona» puede venir en Nivel o en Zona (va como `noZone=true`); niveles y
 * zonas son UN solo filtro en el servidor (entra la orden que cumpla cualquiera). `skip/take` solo paginan «Despachados».
 */
export function boardQuery(f: BoardFilters, page: number, pageSize: number, search = f.q.trim(), dispatchedSearch = f.dq.trim()): BoardQuery {
  const levels = f.levels.filter((l) => l !== NO_ZONE)
  const zones = f.levels.includes(NO_ZONE) && !f.zones.includes(NO_ZONE) ? [...f.zones, NO_ZONE] : f.zones
  const where = zoneFilterQuery(levels, zones)
  return {
    warehousePublicId: f.warehouse || undefined,
    search: search ? search.slice(0, 100) : undefined,
    ...where,
    urgentOnly: f.urgentOnly || undefined,
    from: f.from || undefined,
    to: f.to || undefined,
    skip: Math.max(0, (page - 1) * pageSize),
    take: pageSize,
    dispatchedSearch: dispatchedSearch ? dispatchedSearch.slice(0, 100) : undefined,
  }
}

/** Las órdenes de las dos columnas, en el orden del tablero (hoy y después), sin repetir. */
export function openOrders(board: Pick<SalesDispatchBoardDto, 'today' | 'later'> | undefined): BoardItem[] {
  const seen = new Set<string>()
  const out: BoardItem[] = []
  for (const it of [...(board?.today ?? []), ...(board?.later ?? [])]) {
    const id = it.publicId
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(it)
  }
  return out
}

/**
 * «Imprimir todas»: TODAS las órdenes de las dos columnas con el filtro actual, en el MISMO orden que se ven en el tablero y en la pistola (hoy y después), sin tope;
 * `batches` = en cuántas tandas de `PRINT_BATCH` se piden al servidor (más de una pide confirmación antes de imprimir).
 */
export function printAllIds(board: Pick<SalesDispatchBoardDto, 'today' | 'later'> | undefined, size = PRINT_BATCH): { ids: string[]; batches: number } {
  const ids = openOrders(board).map((o) => o.publicId!)
  return { ids, batches: Math.ceil(ids.length / size) }
}

/** Parte la lista en tandas de `size` sin cambiar el orden (cada tanda es una llamada a `POST /sales-dispatch/documents`). */
export function printBatches<T>(ids: readonly T[], size = PRINT_BATCH): T[][] {
  const out: T[][] = []
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size))
  return out
}

export type WhereKind = 'pickup' | 'none' | 'zone'

/** A dónde va: recogida, sin zona o una zona (con su nivel). */
export function whereOf(item: Pick<BoardItem, 'deliveryMode' | 'dispatchZoneCode'>): WhereKind {
  if ((item.deliveryMode ?? '').trim().toUpperCase() === 'PICKUP') return 'pickup'
  return (item.dispatchZoneCode ?? '').trim() ? 'zone' : 'none'
}

/** «ZONA · NIVEL» (solo códigos, como la lista de órdenes del Lote 263); sin zona, null. */
export function zoneLevelText(item: Pick<BoardItem, 'dispatchZoneCode' | 'zoneGroupCode'>): string | null {
  const zone = (item.dispatchZoneCode ?? '').trim()
  if (!zone) return null
  const level = (item.zoneGroupCode ?? '').trim()
  return level ? `${zone} · ${level}` : zone
}

/**
 * ¿Se puede recolectar desde la tarjeta? Solo con algo reservado. Las que esperan la aprobación del cliente nuevo (capítulo 18) ni siquiera llegan al tablero: el
 * servidor las deja fuera de «Sale hoy» y «Sale después».
 */
export function canCollectItem(item: Pick<BoardItem, 'qtyReserved'>): boolean {
  return (item.qtyReserved ?? 0) > 0
}

/** Texto plano de la columna «Despachado» para exportar y ordenar: las recolecciones de la orden. */
export function batchesText(item: Pick<BoardItem, 'pickBatchNumbers'>): string {
  return (item.pickBatchNumbers ?? []).join(', ')
}
