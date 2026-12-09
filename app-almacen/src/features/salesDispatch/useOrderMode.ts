// Lote 265 — ¿la pantalla de despacho trabaja por orden? El modo de la compañía llega en el registro y en cada latido del aparato (DeviceIdentity.salesDispatchMode); la exigencia de
// documento sale de la copia de GET /inventory/exit-options (stockExit). Sin señal se usa lo último guardado.
import { useSession } from '../../kernel/auth/useSession'
import { readDispatchRequirement } from '../dispatch/stockExit'
import { orderModeActive, parseSalesDispatchMode } from './orderBoard'

export function useOrderMode(): boolean {
  const { device } = useSession()
  return orderModeActive(parseSalesDispatchMode(device?.salesDispatchMode), readDispatchRequirement())
}
