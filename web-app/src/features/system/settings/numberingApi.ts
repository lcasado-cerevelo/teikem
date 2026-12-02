// Lote 251 — Ajustes → Numeración sobre el cliente generado. Leer: `GET /tenant/numbering` (settings.view o admin.tenant). Escribir (admin.tenant +
// confirmar la identidad: ante el 403 `aal2_required` el cliente abre el diálogo de reautenticación del kit y reintenta solo): guardar el patrón,
// subir el siguiente número y «Restablecer»; cada una deja el documento devuelto en la lista. La vista previa (`POST /tenant/numbering/preview`) no guarda.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../../kernel/api/client'
import type { TenantNumberingDto } from './numbering'

export const numberingKeys = {
  list: ['/api/v1/tenant/numbering'] as const,
  preview: (kind: string, pattern: string, resetPeriod: string) => ['/api/v1/tenant/numbering/preview', { kind, pattern, resetPeriod }] as const,
}

const NO_DOCS: TenantNumberingDto[] = []

export function useTenantNumbering() {
  return useQuery({
    queryKey: numberingKeys.list,
    queryFn: () => unwrap(api.GET('/api/v1/tenant/numbering')),
    meta: { handleAccessDenied: false },
  })
}

/** Vista previa del borrador (ya con el retraso aplicado por la pantalla). `enabled` = solo mientras la fila tiene cambios. */
export function useNumberingPreview(kind: string, pattern: string, resetPeriod: string, enabled: boolean) {
  return useQuery({
    queryKey: numberingKeys.preview(kind, pattern, resetPeriod),
    queryFn: () => unwrap(api.POST('/api/v1/tenant/numbering/preview', { body: { kind, pattern, resetPeriod } })),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    meta: { handleAccessDenied: false },
  })
}

function useReplaceInList() {
  const qc = useQueryClient()
  return (dto: TenantNumberingDto) => {
    qc.setQueryData<TenantNumberingDto[]>(numberingKeys.list, (old) => (old ?? NO_DOCS).map((d) => (d.kind === dto.kind ? dto : d)))
    // los ejemplos en vivo de esa fila dependen del contador: se vuelven a pedir
    void qc.invalidateQueries({ queryKey: ['/api/v1/tenant/numbering/preview'] })
  }
}

/** `PUT /tenant/numbering/{kind}`: patrón y reinicio (400 con el campo pattern/resetPeriod; 409 si el siguiente número ya existe). */
export function useSaveNumbering() {
  const replace = useReplaceInList()
  return useMutation({
    mutationFn: ({ kind, pattern, resetPeriod }: { kind: string; pattern: string; resetPeriod: string }) =>
      unwrap(api.PUT('/api/v1/tenant/numbering/{kind}', { params: { path: { kind } }, body: { pattern, resetPeriod } })),
    onSuccess: replace,
  })
}

/** `PUT /tenant/numbering/{kind}/next-number`: solo hacia arriba (409 «El siguiente número no puede ser menor que el último emitido (…).»). */
export function useSetNextNumber() {
  const replace = useReplaceInList()
  return useMutation({
    mutationFn: ({ kind, nextValue }: { kind: string; nextValue: number }) =>
      unwrap(api.PUT('/api/v1/tenant/numbering/{kind}/next-number', { params: { path: { kind } }, body: { nextValue } })),
    onSuccess: replace,
  })
}

/** `POST /tenant/numbering/{kind}/reset`: patrón y reinicio de fábrica (no toca el contador). */
export function useResetNumbering() {
  const replace = useReplaceInList()
  return useMutation({
    mutationFn: (kind: string) => unwrap(api.POST('/api/v1/tenant/numbering/{kind}/reset', { params: { path: { kind } } })),
    onSuccess: replace,
  })
}
