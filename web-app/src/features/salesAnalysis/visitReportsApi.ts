// 2026-12-15 (requerimiento 1) — «Análisis de ventas › Informes de visitas» con el cliente generado: la lista (`GET /sales-analysis/visit-reports`,
// sales.visitreport.review), el informe de un vendedor y día (`/visit-reports/day`), su PDF (`/visit-reports/pdf`) y reabrir (`POST /visit-reports/reopen`). Las
// claves cuelgan de `[SA]`: toda escritura del análisis las invalida también. El vendedor llena y somete desde la app móvil.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../kernel/api/client'
import { SA } from './salesAnalysisApi'
import type { FrequencyMonths } from './purchaseFrequencyRules'

export interface VisitReportQuery {
  from: string
  to: string
  /** '' = todos. */
  userId: string
  /** '' = todos. */
  status: string
}

export const visitReportKeys = {
  all: [SA, 'visit-reports'] as const,
  list: (q: VisitReportQuery) => [SA, 'visit-reports', 'list', q] as const,
  day: (userId: number, date: string, months: number) => [SA, 'visit-reports', 'day', userId, date, months] as const,
}

export function fetchVisitReports(q: VisitReportQuery) {
  return unwrap(
    api.GET('/api/v1/sales-analysis/visit-reports', {
      params: { query: { from: q.from || undefined, to: q.to || undefined, userId: q.userId ? Number(q.userId) : undefined, status: q.status || undefined } },
    }),
  )
}

/** Los informes del período (con su estado y pendientes) y los vendedores del filtro. `enabled` = el período es válido. */
export function useVisitReports(q: VisitReportQuery, enabled = true) {
  return useQuery({ queryKey: visitReportKeys.list(q), queryFn: () => fetchVisitReports(q), placeholderData: keepPreviousData, enabled })
}

/** El informe completo de un vendedor en un día (null = ninguno abierto). */
export function useVisitReportDay(userId: number | null, date: string | null, months: FrequencyMonths) {
  return useQuery({
    queryKey: visitReportKeys.day(userId ?? 0, date ?? '', months),
    queryFn: () => unwrap(api.GET('/api/v1/sales-analysis/visit-reports/day', { params: { query: { userId: userId ?? 0, date: date ?? undefined, months } } })),
    enabled: userId !== null && !!date,
    placeholderData: keepPreviousData,
    meta: { handleAccessDenied: false },
  })
}

/** Reabre un informe sometido con su motivo (vuelve a borrador y le avisa al vendedor). */
export function useReopenVisitReport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { userId: number; date: string; reason: string }) => unwrap(api.POST('/api/v1/sales-analysis/visit-reports/reopen', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: visitReportKeys.all }),
  })
}

/** Baja el PDF del informe (lo pide al API con la sesión, en el idioma de la pantalla, y lo descarga con un enlace temporal). */
export async function downloadVisitReportPdf(userId: number, date: string, fileName: string): Promise<void> {
  const res = await api.GET('/api/v1/sales-analysis/visit-reports/pdf', { params: { query: { userId, date } }, parseAs: 'blob' })
  if (res.error !== undefined || !res.response.ok) throw new Error('pdf')
  const url = URL.createObjectURL(res.data as Blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}
