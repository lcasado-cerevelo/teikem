// Lote 263 — zona y día de despacho de una orden de venta (reglas puras de pantalla; las reglas de verdad viven en el servidor:
// `SalesDispatchZoneRules`, `DispatchDayRules`, `ZoneGroupRules`). Aquí solo se decide qué distintivo se pinta, cómo se arman los filtros
// «a dónde va» y se repite la validación de la hora de corte con el mismo mensaje del servidor.

/** Lo que la lista (`SalesOrderListItemDto`) y la ficha (`SalesOrderDto`) traen de la zona y el día. La ficha trae además nombre, corte y «forzada». */
export interface DispatchZoneInfo {
  dispatchZoneCode?: string | null
  dispatchZoneName?: string | null
  zoneGroupCode?: string | null
  zoneGroupCutoffTime?: string | null
  dispatchZoneForced?: boolean
  dispatchDate?: string | null
  dispatchDay?: string | null
  afterCutoff?: boolean
}

export type DispatchDayKind = 'today' | 'later'

/**
 * El distintivo del día: solo en órdenes solicitadas o despachadas en parte (el servidor manda `dispatchDay` = TODAY | LATER; en las demás viene vacío).
 * `late` = salía un día que ya pasó y sigue sin despacharse (va en «Sale hoy», con la fecha original como ayuda).
 */
export function dispatchDayOf(info: DispatchZoneInfo, today: string): { kind: DispatchDayKind; date: string | null; late: boolean } | null {
  const day = (info.dispatchDay ?? '').toUpperCase()
  if (day !== 'TODAY' && day !== 'LATER') return null
  const date = info.dispatchDate ? info.dispatchDate.slice(0, 10) : null
  if (day === 'LATER') return { kind: 'later', date, late: false }
  return { kind: 'today', date, late: Boolean(date && date < today) }
}

/** «ZONA · Nombre» (sin nombre, solo el código; sin zona, null). */
export function zoneLabel(info: DispatchZoneInfo): string | null {
  const code = info.dispatchZoneCode?.trim()
  if (!code) return null
  const name = info.dispatchZoneName?.trim()
  return name ? `${code} · ${name}` : code
}

/** Valor del filtro de zonas que significa «sin zona» (va como `noZone=true`). */
export const NO_ZONE = 'none'

/**
 * Filtro «a dónde va»: niveles, zonas y «sin zona» son UN solo filtro en el servidor (entra la orden que cumpla cualquiera). Vacío = sin filtro.
 * Los ids van como números repetidos (`zoneGroupIds=1&zoneGroupIds=2`).
 */
export function zoneFilterQuery(levels: readonly string[], zones: readonly string[]): { zoneGroupIds?: number[]; zoneIds?: number[]; noZone?: boolean } {
  const groupIds = levels.map(Number).filter((n) => Number.isInteger(n) && n > 0)
  const zoneIds = zones.filter((z) => z !== NO_ZONE).map(Number).filter((n) => Number.isInteger(n) && n > 0)
  return {
    zoneGroupIds: groupIds.length > 0 ? groupIds : undefined,
    zoneIds: zoneIds.length > 0 ? zoneIds : undefined,
    noZone: zones.includes(NO_ZONE) || undefined,
  }
}

/** Texto para exportar la columna «Zona y día» (sin colores): «ZONA · NIVEL · Sale hoy · Entró después del corte». */
export function dispatchExportText(info: DispatchZoneInfo, labels: { today: string; later: (date: string) => string; afterCutoff: string }, today: string, fmtDate: (d: string) => string): string {
  const day = dispatchDayOf(info, today)
  return [
    info.dispatchZoneCode ?? '',
    info.zoneGroupCode ?? '',
    day ? (day.kind === 'today' ? labels.today : labels.later(day.date ? fmtDate(day.date) : '')) : '',
    day && info.afterCutoff ? labels.afterCutoff : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Valor para ordenar la columna: el día de despacho (sin día al principio, como el tablero) y luego la zona. */
export function dispatchSortValue(info: DispatchZoneInfo): string {
  return `${info.dispatchDate ?? ''}|${info.dispatchZoneCode ?? ''}`
}

// ---------------------------------------------------------------- hora de corte del nivel (espejo de ZoneGroupRules.ParseCutoff)

/** «HH:mm» o «H:mm», de 00:00 a 23:59, sin segundos. Devuelve la hora normalizada «HH:mm» o null si no es válida. */
export function parseCutoff(raw: string | null | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((raw ?? '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${m[2]}`
}

/**
 * Lo que el PATCH/POST de un nivel lleva de la hora de corte: `clearCutoff` si se marcó «Sin corte» y el nivel tenía una; `cutoffTime` si cambió; nada si
 * quedó igual (sin los dos campos el servidor no la toca). `error` = la hora escrita no es válida o falta.
 */
export function cutoffRequest(noCutoff: boolean, text: string, current: string | null | undefined): { body: { cutoffTime?: string; clearCutoff?: boolean }; error: 'invalid' | 'required' | null } {
  const had = parseCutoff(current ?? '')
  if (noCutoff) return { body: had ? { clearCutoff: true } : {}, error: null }
  if (!text.trim()) return { body: {}, error: 'required' }
  const value = parseCutoff(text)
  if (!value) return { body: {}, error: 'invalid' }
  return { body: value === had ? {} : { cutoffTime: value }, error: null }
}

// ---------------------------------------------------------------- resultado de «Recalcular zonas» (AssignOrderZonesResultDto)

export interface AssignZonesResult {
  examined?: number
  assigned?: number
  unresolved?: number
  salesOrdersExamined?: number
  salesOrdersAssigned?: number
  salesOrdersUnresolved?: number
}

/** Los números del resultado (envíos y órdenes de venta) con 0 cuando faltan (un API anterior al Lote 263 no manda los de las órdenes). */
export function assignZonesCounts(r: AssignZonesResult) {
  return {
    examined: r.examined ?? 0,
    assigned: r.assigned ?? 0,
    unresolved: r.unresolved ?? 0,
    salesExamined: r.salesOrdersExamined ?? 0,
    salesAssigned: r.salesOrdersAssigned ?? 0,
    salesUnresolved: r.salesOrdersUnresolved ?? 0,
  }
}
