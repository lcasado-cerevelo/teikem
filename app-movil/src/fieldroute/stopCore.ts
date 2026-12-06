// Lote 256 — detección de PARADA y sugerencia de visita (lógica pura, sin Expo ni red; la prueba scripts/test-fieldroute.mjs).
// Con la jornada en «Persígueme», si el vendedor estuvo ≥ `stopMinutes` dentro de `stopRadiusMeters`, la app pregunta al servidor qué clientes con ubicación
// conocida hay cerca (GET /sales-field/nearby) y, si hay uno, pregunta «Llegaste a {cliente}. ¿Registrar la visita?». Si dice que no, no se vuelve a preguntar
// por ese cliente durante 2 horas. Una misma parada se consulta una sola vez.
import type { FieldSample } from './fieldCore';

export interface Stop {
  /** Centro de la parada. */
  lat: number;
  lng: number;
  /** Primera y última muestra dentro del radio. */
  sinceMs: number;
  untilMs: number;
}

/** No se vuelve a preguntar por un cliente rechazado durante 2 h. */
export const DECLINE_HOLD_MS = 2 * 60 * 60_000;
/** Tampoco por un cliente con una visita registrada en las últimas 2 h. */
export const RECENT_VISIT_MS = 2 * 60 * 60_000;
/** Muestras con más error que esto no cuentan para la parada. */
export const STOP_MAX_ACCURACY_M = 100;

export function distanceMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/**
 * ¿Está parado? Desde la muestra más nueva hacia atrás se juntan las que caen dentro de `radiusM` del centro de las ya juntadas; está parado si esas abarcan
 * al menos `stopMinutes`. La muestra más nueva debe ser reciente (si el teléfono dejó de dar ubicación hace rato, no se sabe dónde está).
 */
export function detectStop(samples: FieldSample[], nowMs: number, stopMinutes: number, radiusM: number): Stop | null {
  const ok = samples
    .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng) && (s.accuracyM == null || s.accuracyM <= STOP_MAX_ACCURACY_M) && s.atMs <= nowMs + 60_000)
    .sort((a, b) => a.atMs - b.atMs);
  if (ok.length < 2) return null;
  const latest = ok[ok.length - 1];
  const freshMs = Math.max(stopMinutes * 60_000, 5 * 60_000);
  if (nowMs - latest.atMs > freshMs) return null;
  let sumLat = latest.lat;
  let sumLng = latest.lng;
  let n = 1;
  let since = latest.atMs;
  for (let i = ok.length - 2; i >= 0; i--) {
    const s = ok[i];
    if (distanceMeters(sumLat / n, sumLng / n, s.lat, s.lng) > radiusM) break;
    sumLat += s.lat;
    sumLng += s.lng;
    n++;
    since = s.atMs;
  }
  if (n < 2 || latest.atMs - since < stopMinutes * 60_000) return null;
  return { lat: sumLat / n, lng: sumLng / n, sinceMs: since, untilMs: latest.atMs };
}

/** La última parada que ya se consultó al servidor. */
export interface StopCheck {
  lat: number;
  lng: number;
  atMs: number;
}

/** ¿Hay que consultar los clientes cercanos? No, si es la MISMA parada ya consultada (mismo lugar y empezó antes de esa consulta). */
export function needsNearbyCheck(stop: Stop, last: StopCheck | null, radiusM: number): boolean {
  if (!last) return true;
  const sameSpot = distanceMeters(stop.lat, stop.lng, last.lat, last.lng) <= radiusM;
  return !(sameSpot && stop.sinceMs <= last.atMs);
}

/** Rechazos vigentes: cliente -> cuándo dijo que no (ms). */
export type Declined = Record<string, number>;

// `holdMs` = la espera tras un «No» (suggestCooldownMinutes del servidor; 2 h por omisión).
export function isDeclined(declined: Declined, clientPublicId: string, nowMs: number, holdMs = DECLINE_HOLD_MS): boolean {
  const at = declined[clientPublicId];
  return at != null && nowMs - at < holdMs;
}

export function decline(declined: Declined, clientPublicId: string, nowMs: number, holdMs = DECLINE_HOLD_MS): Declined {
  return { ...pruneDeclined(declined, nowMs, holdMs), [clientPublicId]: nowMs };
}

export function pruneDeclined(declined: Declined, nowMs: number, holdMs = DECLINE_HOLD_MS): Declined {
  return Object.fromEntries(Object.entries(declined).filter(([, at]) => nowMs - at < holdMs));
}

export interface VisitLite {
  clientPublicId: string;
  arrivedAtUtc: string;
}

/**
 * El cliente que se sugiere (el más cercano dentro del radio) o null. Se excluyen: los rechazados hace menos de `holdMs` (2 h), los visitados hace menos de 2 h y, si
 * durante esta parada ya registró una visita (a cualquier cliente), no se sugiere nada: ya dijo dónde está.
 */
export function pickSuggestion<C extends { publicId: string; distanceM: number }>(
  nearby: C[],
  opts: { declined: Declined; visits: VisitLite[]; nowMs: number; radiusM: number; stop: Stop; holdMs?: number },
): C | null {
  const { declined, visits, nowMs, radiusM, stop, holdMs = DECLINE_HOLD_MS } = opts;
  if (visits.some((v) => Date.parse(v.arrivedAtUtc) >= stop.sinceMs - 60_000)) return null;
  const recent = new Set(visits.filter((v) => nowMs - Date.parse(v.arrivedAtUtc) < RECENT_VISIT_MS).map((v) => v.clientPublicId));
  const eligible = nearby
    .filter((c) => Number.isFinite(c.distanceM) && c.distanceM <= radiusM && !isDeclined(declined, c.publicId, nowMs, holdMs) && !recent.has(c.publicId))
    .sort((a, b) => a.distanceM - b.distanceM);
  return eligible[0] ?? null;
}

/** Una sugerencia pendiente caduca a los 30 min (o si cambió la jornada): ya no tiene sentido preguntar. */
export const SUGGESTION_TTL_MS = 30 * 60_000;
export function suggestionAlive(s: { createdAtMs: number; sessionId: string } | null, sessionId: string | null, nowMs: number): boolean {
  return !!s && s.sessionId === sessionId && nowMs - s.createdAtMs < SUGGESTION_TTL_MS;
}
