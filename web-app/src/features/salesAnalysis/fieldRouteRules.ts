// Lote 256 — «Análisis de ventas › Ruta del vendedor»: reglas puras de la pestaña (sin React; se prueban en fieldRouteRules.test.ts). Período del informe
// (atajos y el mismo límite que el servidor: desde ≤ hasta y a lo sumo 366 días), formato de minutos y kilómetros, valores de orden de las columnas,
// cobertura (nivel del porcentaje y la lista plana de no visitados) y lo que se le pasa al plano (visitas numeradas y el camino).
import type { components } from '../../kernel/api/schema'
import { addDaysIso, presetRange, type DatePresetContext, type DatePresetId } from '../../kernel/ui/datePresets'
import type { DateRange } from '../../kernel/ui/dateRange'
import type { RouteMapStop } from '../../kernel/ui/RouteMap'

type S = components['schemas']
export type FieldDays = S['SalesFieldDaysDto']
export type FieldDayRow = S['SalesFieldDayRowDto']
export type FieldTotals = S['SalesFieldDaysTotalsDto']
export type FieldSeller = S['SalesFieldSellerDto']
export type FieldSessionReport = S['SalesFieldSessionReportDto']
export type FieldVisit = S['SalesFieldReportVisitDto']
export type FieldPathPoint = S['SalesFieldPathPointDto']
export type FieldCoverage = S['SalesFieldCoverageDto']
export type FieldCoverageSeller = S['SalesFieldCoverageSellerDto']
export type FieldNotVisited = S['SalesFieldNotVisitedDto']

export type TFn = (key: string, params?: Record<string, string | number>) => string

// ---------------------------------------------------------------- período

/** Atajos del período (el informe siempre tiene período: no hay «Todas las fechas»). «Personalizado» abre Desde y Hasta. */
export const FIELD_PRESETS: readonly DatePresetId[] = ['today', 'yesterday', 'last7', 'thisWeek', 'thisMonth', 'lastMonth', 'custom']

/** Máximo de días del período (espejo de SalesFieldRules.MaxReportDays). */
export const FIELD_MAX_DAYS = 366

/** Período por omisión: los últimos 7 días hasta hoy (lo mismo que el servidor sin fechas). */
export function defaultFieldPeriod(ctx: DatePresetContext): DateRange {
  return presetRange('last7', ctx) ?? { from: addDaysIso(ctx.today, -6), to: ctx.today }
}

/** Días de calendario entre dos 'YYYY-MM-DD', contando los dos extremos (mismo día = 1). */
export function periodDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000) + 1
}

export type PeriodIssue = 'missing' | 'order' | 'tooLong'

/**
 * Qué impide pedir el informe con estas fechas (null = se puede): falta una fecha, «desde» después de «hasta» o más de 366 días (los dos últimos con el
 * mismo mensaje que el servidor; así no se hace una petición que va a fallar).
 */
export function periodIssue(range: DateRange): PeriodIssue | null {
  if (!range.from || !range.to) return 'missing'
  if (range.from > range.to) return 'order'
  if (periodDays(range.from, range.to) > FIELD_MAX_DAYS) return 'tooLong'
  return null
}

// ---------------------------------------------------------------- formatos

/** Minutos como «45 min» o «4 h 05 min» (null → «—»). */
export function formatMinutes(minutes: number | null | undefined, t: TFn): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—'
  const total = Math.max(0, Math.round(minutes))
  if (total < 60) return t('salesAnalysis.field.fmt.min', { n: total })
  const h = Math.floor(total / 60)
  const m = total % 60
  return t('salesAnalysis.field.fmt.hm', { h, m: String(m).padStart(2, '0') })
}

/** Horas con un decimal para las tarjetas y el Excel (125 min → 2.1). */
export function minutesToHours(minutes: number | null | undefined): number {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return 0
  return Math.round((minutes / 60) * 10) / 10
}

/** Kilómetros con un decimal: «12.3 km» con los separadores de la compañía (`number` = `useFormat().number`); null → «—». */
export function formatKm(km: number | null | undefined, number: (n: number, opts?: Intl.NumberFormatOptions) => string, t: TFn): string {
  if (km === null || km === undefined || !Number.isFinite(km)) return '—'
  return t('salesAnalysis.field.fmt.km', { n: number(km, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
}

/** Metros como «35 m» o, desde 1000, «1.2 km»; null → «—». */
export function formatMeters(m: number | null | undefined, number: (n: number, opts?: Intl.NumberFormatOptions) => string, t: TFn): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return '—'
  if (Math.abs(m) >= 1000) return formatKm(m / 1000, number, t)
  return t('salesAnalysis.field.fmt.m', { n: number(Math.round(m), { maximumFractionDigits: 0 }) })
}

/**
 * Clave i18n del modo de la jornada (TRACK = «Persígueme», CHECKIN = «Solo llegadas», NOTRACK = «Sin rastreo»: la jornada del día con las visitas registradas
 * sin GPS ni jornada abierta); otro valor → null.
 */
export function modeKey(mode: string | null | undefined): 'track' | 'checkin' | 'notrack' | null {
  const m = (mode ?? '').toUpperCase()
  return m === 'TRACK' ? 'track' : m === 'CHECKIN' ? 'checkin' : m === 'NOTRACK' ? 'notrack' : null
}

/** ¿Visita «sin rastreo»? (registrada sin GPS: sin coordenadas; el servidor la marca con `untracked`). */
export function isUntracked(v: Pick<FieldVisit, 'untracked' | 'latitude' | 'longitude'>): boolean {
  return v.untracked === true || v.latitude == null || v.longitude == null || !Number.isFinite(v.latitude) || !Number.isFinite(v.longitude)
}

/** Clave i18n del origen de la visita (MANUAL = «Manual», SUGGESTED = «Sugerida»); otro valor → null. */
export function sourceKey(source: string | null | undefined): 'manual' | 'suggested' | null {
  const s = (source ?? '').toUpperCase()
  return s === 'MANUAL' ? 'manual' : s === 'SUGGESTED' ? 'suggested' : null
}

/**
 * 2026-12-15 (requerimiento 12) — clave i18n del origen de la duración de una visita: MEASURED = «Medida» (llegada y salida marcadas), ESTIMATED = «Estimada»
 * (salida estimada con el camino, la siguiente llegada o el cierre), MANUAL = «Ajustada a mano» (el vendedor corrigió las horas); otro valor → null.
 */
export function durationSourceKey(source: string | null | undefined): 'measured' | 'estimated' | 'manual' | null {
  const s = (source ?? '').toUpperCase()
  return s === 'MEASURED' ? 'measured' : s === 'ESTIMATED' ? 'estimated' : s === 'MANUAL' ? 'manual' : null
}

/** Tono de chip del kit para cada origen de la duración. */
export const DURATION_SOURCE_TONE: Record<'measured' | 'estimated' | 'manual', 'deliv' | 'neutral' | 'warn'> = { measured: 'deliv', estimated: 'neutral', manual: 'warn' }

/** Clave i18n del motivo de cierre (USER = la cerró el vendedor, AUTO_CLOSED = se cerró sola al abrir otra); otro valor o abierta → null. */
export function endReasonKey(reason: string | null | undefined): 'user' | 'autoClosed' | null {
  const r = (reason ?? '').toUpperCase()
  return r === 'USER' ? 'user' : r === 'AUTO_CLOSED' ? 'autoClosed' : null
}

// ---------------------------------------------------------------- orden de las columnas

/** Valor de orden de «Fin»: una jornada abierta va después de todas las cerradas (orden ascendente). */
export function endSortValue(row: Pick<FieldDayRow, 'isOpen' | 'endedAtUtc'>): string {
  return row.isOpen || !row.endedAtUtc ? '9999-12-31T23:59:59' : row.endedAtUtc
}

/** Valor de orden de los km: sin km (null) al final, como hace la tabla con los vacíos. */
export function kmSortValue(row: Pick<FieldDayRow, 'km'>): number | null {
  return row.km === null || row.km === undefined ? null : row.km
}

/** Valor de orden de la salida de una visita: sin salida al final. */
export function leftSortValue(v: Pick<FieldVisit, 'leftAtUtc'>): string | null {
  return v.leftAtUtc ?? null
}

/** Ordena las jornadas con el mismo criterio que el servidor (más nuevas primero; empate por vendedor). */
export function sortDayRows(rows: readonly FieldDayRow[]): FieldDayRow[] {
  return [...rows].sort((a, b) => (b.startedAtUtc ?? '').localeCompare(a.startedAtUtc ?? '') || (a.userName ?? '').localeCompare(b.userName ?? ''))
}

// ---------------------------------------------------------------- cobertura

export type CoverageLevel = 'good' | 'mid' | 'low' | 'none'

/** Nivel de la cobertura (porcentaje 0–100 del servidor): verde ≥ 80, ámbar ≥ 50, rojo debajo; sin clientes asignados = «none». */
export function coverageLevel(pct: number | null | undefined): CoverageLevel {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return 'none'
  return pct >= 80 ? 'good' : pct >= 50 ? 'mid' : 'low'
}

/** Tono de chip del kit para cada nivel. */
export const COVERAGE_LEVEL_TONE: Record<CoverageLevel, 'deliv' | 'warn' | 'fail' | 'neutral'> = { good: 'deliv', mid: 'warn', low: 'fail', none: 'neutral' }

export interface NotVisitedRow extends FieldNotVisited {
  userId: number
  userName: string
}

/** Lista plana de los clientes asignados sin visita (vendedor, luego nunca visitados primero y la visita más vieja primero, luego el nombre). */
export function notVisitedRows(coverage: FieldCoverage | null | undefined): NotVisitedRow[] {
  const out: NotVisitedRow[] = []
  for (const s of coverage?.sellers ?? []) {
    for (const c of s.notVisited ?? []) out.push({ ...c, userId: s.userId ?? 0, userName: s.userName ?? '' })
  }
  return out.sort(
    (a, b) =>
      a.userName.localeCompare(b.userName) ||
      (a.lastVisitAtUtc ?? '').localeCompare(b.lastVisitAtUtc ?? '') ||
      (a.name ?? '').localeCompare(b.name ?? ''),
  )
}

// ---------------------------------------------------------------- plano

/**
 * Las visitas como pines numerados del plano (en orden de llegada; `label` = nombre accesible ya armado). Las visitas sin rastreo (sin coordenadas) no van
 * al plano: se listan en la tabla con la etiqueta «Sin rastreo». El número del pin sigue siendo el de la visita.
 */
export function visitStops(visits: readonly FieldVisit[], label: (v: FieldVisit) => string): RouteMapStop[] {
  return [...visits]
    .filter((v) => !isUntracked(v))
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    .map((v) => ({
      id: v.visitPublicId ?? String(v.seq),
      seq: v.seq ?? 0,
      label: label(v),
      short: v.clientCode || `#${v.seq}`,
      point: { lat: v.latitude, lng: v.longitude },
      accuracy: 'exact' as const,
      state: 'pending' as const,
    }))
}

/** El camino como puntos del plano (descarta los que no traen coordenadas). */
export function pathPoints(path: readonly FieldPathPoint[] | null | undefined): { lat: number; lng: number }[] {
  return (path ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).map((p) => ({ lat: p.lat as number, lng: p.lng as number }))
}
