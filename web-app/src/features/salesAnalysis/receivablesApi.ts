// Lote 257 — cuentas por cobrar con el cliente generado: el informe de morosidad (`/sales-analysis/receivables*`, sales.analysis.view|manage), los lotes
// confirmados (`/receivables/batches`), importar el reporte de QuickBooks (`POST /receivables/import`, multipart, simulación por omisión) y enlazar a mano un nombre
// de QuickBooks a un cliente (`POST /receivables/link`); los dos últimos con sales.receivables.import. Las claves cuelgan de `[SA, 'ar']`: una confirmación o un
// enlace invalidan todo el análisis (la foto cambió) y el resumen del cliente de la orden y de la ficha.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../kernel/api/client'
import { CLIENT_RECEIVABLE } from '../sales/overdue/overdueApi'
import { SA } from './salesAnalysisApi'
import { importFormData, type ArImportInput, type ArQuery } from './receivablesRules'

export const arKeys = {
  all: [SA, 'ar'] as const,
  report: (q: ArQuery) => [SA, 'ar', 'report', q] as const,
  client: (publicId: string) => [SA, 'ar', 'client', publicId] as const,
  pending: [SA, 'ar', 'pending'] as const,
  batches: [SA, 'ar', 'batches'] as const,
}

export function fetchArReport(q: ArQuery) {
  return unwrap(api.GET('/api/v1/sales-analysis/receivables', { params: { query: q } }))
}

export function fetchArClient(publicId: string) {
  return unwrap(api.GET('/api/v1/sales-analysis/receivables/clients/{clientPublicId}', { params: { path: { clientPublicId: publicId } } }))
}

export function fetchArPending() {
  return unwrap(api.GET('/api/v1/sales-analysis/receivables/pending'))
}

/** Informe con la foto vigente, agrupado y filtrado. `enabled` = los filtros son válidos. */
export function useArReport(q: ArQuery, enabled = true) {
  return useQuery({ queryKey: arKeys.report(q), queryFn: () => fetchArReport(q), placeholderData: keepPreviousData, enabled })
}

/** Detalle de un cliente (null = ninguno abierto); un 404 se muestra en el panel sin sacar de la pantalla. */
export function useArClient(publicId: string | null) {
  return useQuery({ queryKey: arKeys.client(publicId ?? ''), queryFn: () => fetchArClient(publicId ?? ''), enabled: !!publicId, meta: { handleAccessDenied: false } })
}

/** Listas «Por confirmar», «Externas sin emparejar» y «Sin pasar a QuickBooks». */
export function useArPending(enabled = true) {
  return useQuery({ queryKey: arKeys.pending, queryFn: fetchArPending, enabled })
}

/** Reportes confirmados (el vigente marcado). */
export function useArBatches(enabled = true) {
  return useQuery({ queryKey: arKeys.batches, queryFn: () => unwrap(api.GET('/api/v1/receivables/batches')), enabled, meta: { handleAccessDenied: false } })
}

function useInvalidateAr() {
  const qc = useQueryClient()
  return () => Promise.all([qc.invalidateQueries({ queryKey: [SA] }), qc.invalidateQueries({ queryKey: [CLIENT_RECEIVABLE] })])
}

/** Simular (`dryRun`) o confirmar el reporte. La simulación no escribe nada; la confirmación invalida el análisis y los resúmenes de clientes. */
export function useArImport() {
  const invalidate = useInvalidateAr()
  return useMutation({
    mutationFn: (v: ArImportInput) => {
      const form = importFormData(v)
      return unwrap(api.POST('/api/v1/receivables/import', { body: {}, bodySerializer: () => form }))
    },
    onSuccess: (_r, v) => {
      if (!v.dryRun) void invalidate()
    },
  })
}

/** Enlazar a mano un nombre de QuickBooks (tal como sale en el reporte) a un cliente de Teikem (su id). */
export function useArLink() {
  const invalidate = useInvalidateAr()
  return useMutation({
    mutationFn: (v: { name: string; clientId: number }) => unwrap(api.POST('/api/v1/receivables/link', { body: v })),
    onSuccess: () => void invalidate(),
  })
}

/**
 * Detalle de varios clientes para exportar (hoja «Facturas»): de a `batch` a la vez, en el orden recibido. Si uno falla, falla la exportación (el error del
 * servidor sale en el aviso).
 */
export async function fetchArClients(ids: readonly string[], batch = 4) {
  const out: Awaited<ReturnType<typeof fetchArClient>>[] = []
  for (let i = 0; i < ids.length; i += batch) out.push(...(await Promise.all(ids.slice(i, i + batch).map((id) => fetchArClient(id)))))
  return out
}
