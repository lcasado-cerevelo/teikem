import type { AxiosError } from 'axios';
import { getCompanyTenantIds } from '@config/axios';
import { isPermanentFailure, uploadBatches, withoutSent } from './fieldCore';
import { fetchFieldConfig, postFieldPings } from './fieldApi';
import { fieldStore, useFieldRouteStore } from './fieldStore';

// Lote 256 — sube por lotes los puntos del camino del vendedor (cada `uploadEverySeconds`, al volver a la app y al terminar la jornada). Cada punto va a SU
// jornada y SU compañía (el servidor acepta lotes tardíos de una jornada cerrada hace ≤ 24 h). Sin señal quedan guardados; sin sesión en memoria (el proceso
// se reinició en segundo plano) se suben al abrir la app. El servidor descarta repetidos, así que reintentar un lote que llegó a medias no duplica.
let inFlight: Promise<boolean> | null = null;

export function uploadFieldPoints(): Promise<boolean> {
  if (!inFlight) inFlight = run().finally(() => (inFlight = null));
  return inFlight;
}

async function run(): Promise<boolean> {
  const points = await fieldStore.getBuffer();
  if (points.length === 0) return true;
  const tenants = new Set(getCompanyTenantIds());
  const { maxPointsPerBatch } = await fieldStore.getConfig();
  let allOk = true;
  for (const batch of uploadBatches(points, maxPointsPerBatch)) {
    if (!tenants.has(batch.tenantId)) {
      allOk = false; // sin token de esa compañía ahora: se queda para después
      continue;
    }
    let drop = false;
    try {
      await postFieldPings(batch.tenantId, batch.sessionId, batch.points);
      drop = true;
    } catch (err) {
      if (isPermanentFailure((err as AxiosError).response?.status)) drop = true;
      else allOk = false;
    }
    if (drop) await fieldStore.setBuffer(withoutSent(await fieldStore.getBuffer(), batch.points));
  }
  useFieldRouteStore.setState({ pendingPoints: (await fieldStore.getBuffer()).length });
  return allOk;
}

/** Trae los valores del servidor (cada cuánto, distancia, parada) y los deja guardados. Sin señal quedan los últimos. */
export async function refreshFieldConfig(tenantId: number): Promise<void> {
  try {
    await fieldStore.setConfig(await fetchFieldConfig(tenantId, await fieldStore.getConfig()));
  } catch {
    /* quedan los últimos valores */
  }
}
