// Lote 251 — Ajustes → Numeración: lógica pura de la pestaña (sin React ni API). El analizador y el validador de patrones viven SOLO en el servidor
// (`POST /tenant/numbering/preview`): aquí no se duplican; solo se agrupa, se comparan borradores y se arman los ejemplos de la ayuda.
import type { components } from '../../../kernel/api/schema'

export type TenantNumberingDto = components['schemas']['TenantNumberingDto']
export type TenantNumberingPreviewDto = components['schemas']['TenantNumberingPreviewDto']

/** Reinicios del consecutivo, en el orden del selector (los códigos del API: NumberResetPeriods). */
export const RESET_PERIODS = ['NEVER', 'YEAR', 'MONTH', 'DAY'] as const
export type ResetPeriod = (typeof RESET_PERIODS)[number]

export function isResetPeriod(v: string | null | undefined): v is ResetPeriod {
  return (RESET_PERIODS as readonly string[]).includes(v ?? '')
}

/** Grupos del catálogo que tienen nombre traducido (NumberDocumentCatalog.Groups). Uno nuevo del servidor se muestra con su código. */
export const KNOWN_GROUPS = ['PURCHASING', 'WAREHOUSE', 'RENTALS', 'SALES', 'BILLING', 'TRANSPORT', 'ACCOUNTING', 'CLAIMS'] as const

/** Los documentos agrupados por su grupo, en el orden en que llegan (el del catálogo del servidor). */
export function groupDocuments(docs: readonly TenantNumberingDto[]): { group: string; items: TenantNumberingDto[] }[] {
  const out: { group: string; items: TenantNumberingDto[] }[] = []
  for (const d of docs) {
    const g = d.group ?? ''
    let bucket = out.find((b) => b.group === g)
    if (!bucket) {
      bucket = { group: g, items: [] }
      out.push(bucket)
    }
    bucket.items.push(d)
  }
  return out
}

/** Borrador de una fila: patrón y reinicio tal como se escriben. */
export interface NumberingDraft {
  pattern: string
  resetPeriod: string
}

export function draftOf(d: TenantNumberingDto): NumberingDraft {
  return { pattern: d.pattern ?? '', resetPeriod: d.resetPeriod ?? 'NEVER' }
}

/** ¿El borrador cambió respecto de lo guardado? (el patrón se compara sin espacios de los extremos, como lo guarda el servidor). */
export function isDirty(draft: NumberingDraft | undefined, d: TenantNumberingDto): boolean {
  if (!draft) return false
  return draft.pattern.trim() !== (d.pattern ?? '') || draft.resetPeriod !== (d.resetPeriod ?? 'NEVER')
}

/** El patrón vigente lleva {client}: cada cliente lleva su propia cuenta y el «Siguiente número» de la compañía no aplica. */
/**
 * El «Siguiente número» de la compañía no aplica: el documento es por cliente (número de envío y factura del cliente, `perClient` del servidor) o
 * su patrón vigente lleva {client}. En los dos casos cada cliente lleva su propia cuenta.
 */
export function countsPerClient(d: Pick<TenantNumberingDto, 'perClient' | 'pattern'>): boolean {
  return d.perClient === true || usesClientWildcard(d.pattern)
}

export function usesClientWildcard(pattern: string | null | undefined): boolean {
  return (pattern ?? '').includes('{client}')
}

/**
 * Validación de pantalla del «Siguiente número» (el servidor repite todo y responde 409 si quedó por debajo del último emitido):
 * 'required' vacío o no entero, 'min' menor que 1, 'below' menor que el actual, 'same' igual al actual (no hay nada que subir); null = se puede subir.
 */
export function nextValueProblem(text: string, current: number): 'required' | 'min' | 'below' | 'same' | null {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return 'required'
  const n = Number(t)
  if (!Number.isSafeInteger(n)) return 'required'
  if (n < 1) return 'min'
  if (n < current) return 'below'
  if (n === current) return 'same'
  return null
}

/** Un comodín de la ayuda: su texto, la clave de su explicación y su ejemplo de ahora. */
export interface WildcardHelp {
  token: string
  key: string
  example: string
}

/**
 * Los comodines de la ayuda con un ejemplo de AHORA en la zona de la compañía. `local` = 'YYYY-MM-DDTHH:mm' (de `zonedInputFromUtc`), `seconds` = segundos.
 * {client} y {consignee} solo si el documento los admite (con los códigos de muestra de la vista previa).
 */
export function wildcardHelp(local: string, seconds: number, opts: { client?: boolean; consignee?: boolean; clientSample?: string; consigneeSample?: string } = {}): WildcardHelp[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local)
  const [yyyy, MM, dd, HH, mm] = m ? [m[1], m[2], m[3], m[4], m[5]] : ['2026', '01', '01', '00', '00']
  const ss = String(Math.max(0, Math.min(59, Math.trunc(seconds)))).padStart(2, '0')
  const list: WildcardHelp[] = [
    { token: '{yyyy}', key: 'yyyy', example: yyyy },
    { token: '{yy}', key: 'yy', example: yyyy.slice(2) },
    { token: '{MM}', key: 'MM', example: MM },
    { token: '{dd}', key: 'dd', example: dd },
    { token: '{HH}', key: 'HH', example: HH },
    { token: '{mm}', key: 'mm', example: mm },
    { token: '{ss}', key: 'ss', example: ss },
  ]
  if (opts.client) list.push({ token: '{client}', key: 'client', example: opts.clientSample ?? 'CLIENTE1' })
  if (opts.consignee) list.push({ token: '{consignee}', key: 'consignee', example: opts.consigneeSample ?? 'C0457' })
  return list
}
