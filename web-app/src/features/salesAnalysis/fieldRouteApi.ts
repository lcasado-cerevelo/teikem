// Lote 256 — lecturas del informe «Ruta del vendedor» (`/api/v1/sales-analysis/field/*`, sales.analysis.view|manage, módulo SALES_ORDERS) con el
// cliente generado. Las claves cuelgan de `[SA]`, así que toda escritura del análisis las invalida también. Solo lectura: la app móvil escribe.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api, unwrap } from '../../kernel/api/client'
import { SA } from './salesAnalysisApi'

export interface FieldQuery {
  from: string
  to: string
  /** '' = todos. */
  userId: string
  /** '' = todas. */
  salesRouteId: string
}

export const fieldKeys = {
  days: (q: FieldQuery) => [SA, 'field', 'days', q] as const,
  session: (id: string) => [SA, 'field', 'session', id] as const,
  coverage: (from: string, to: string, userId: string) => [SA, 'field', 'coverage', from, to, userId] as const,
}

const num = (v: string) => (v ? Number(v) : undefined)

export function fetchFieldDays(q: FieldQuery) {
  return unwrap(
    api.GET('/api/v1/sales-analysis/field/days', {
      params: { query: { from: q.from || undefined, to: q.to || undefined, userId: num(q.userId), salesRouteId: num(q.salesRouteId) } },
    }),
  )
}

export function fetchFieldSession(publicId: string) {
  return unwrap(api.GET('/api/v1/sales-analysis/field/sessions/{publicId}', { params: { path: { publicId } } }))
}

export function fetchFieldCoverage(from: string, to: string, userId: string) {
  return unwrap(api.GET('/api/v1/sales-analysis/field/coverage', { params: { query: { from: from || undefined, to: to || undefined, userId: num(userId) } } }))
}

/** Jornadas del período con sus totales y los vendedores del filtro. `enabled` = el período es válido. */
export function useFieldDays(q: FieldQuery, enabled = true) {
  return useQuery({ queryKey: fieldKeys.days(q), queryFn: () => fetchFieldDays(q), placeholderData: keepPreviousData, enabled })
}

/** Detalle de una jornada (null = ninguna abierta). Un 404 se muestra en el panel sin sacar de la pantalla. */
export function useFieldSession(publicId: string | null) {
  return useQuery({
    queryKey: fieldKeys.session(publicId ?? ''),
    queryFn: () => fetchFieldSession(publicId ?? ''),
    enabled: !!publicId,
    meta: { handleAccessDenied: false },
  })
}

/** Cobertura de clientes del período (por vendedor). */
export function useFieldCoverage(from: string, to: string, userId: string, enabled = true) {
  return useQuery({ queryKey: fieldKeys.coverage(from, to, userId), queryFn: () => fetchFieldCoverage(from, to, userId), placeholderData: keepPreviousData, enabled })
}

/**
 * Detalle de varias jornadas para exportar (hoja «Visitas del período»): se piden de a `batch` a la vez, en el orden recibido. Si una falla, falla la
 * exportación (el error del servidor sale en el aviso).
 */
export async function fetchFieldSessions(ids: readonly string[], batch = 4) {
  const out: Awaited<ReturnType<typeof fetchFieldSession>>[] = []
  for (let i = 0; i < ids.length; i += batch) {
    const part = await Promise.all(ids.slice(i, i + batch).map((id) => fetchFieldSession(id)))
    out.push(...part)
  }
  return out
}
