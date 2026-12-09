// Lote 263 — modo de despacho de la compañía (`Tenant.SalesDispatchMode`): BATCH (por lotes, el de siempre) u ORDER (por orden). Lógica pura, espejo de
// SalesDispatchModeRules.Normalize del servidor para leer lo guardado; lo usan Ajustes y, más adelante, el tablero de despacho (Lote 264).
import type { TenantSettingsDto } from '../tenantSettingsApi'

export const SALES_DISPATCH_MODES = ['BATCH', 'ORDER'] as const
export type SalesDispatchMode = (typeof SALES_DISPATCH_MODES)[number]

/** El modo guardado (cualquier otro valor o vacío = BATCH, como el servidor). */
export function dispatchModeOf(settings: Pick<TenantSettingsDto, 'salesDispatchMode'> | undefined): SalesDispatchMode {
  return (settings?.salesDispatchMode ?? '').trim().toUpperCase() === 'ORDER' ? 'ORDER' : 'BATCH'
}
