// Lote 256 — reglas puras de la ruta del VENDEDOR (sin Expo ni red, para probarlas con node): qué punto se guarda, el tope del teléfono, cómo se arma la subida
// por lotes y la ventana de muestras recientes para detectar una parada. Hermano de src/tracking/trackingCore.ts (el del chofer, que no se toca).
// A diferencia del chofer, aquí también se guarda un punto por RELOJ aunque el vendedor esté quieto (cada `pingEverySeconds`): el informe estima cuánto duró
// una visita con «el último punto consecutivo dentro de 150 m», así que parado en un cliente también hacen falta puntos.
import type { FieldConfig, PingDto } from './fieldTypes';

/** Un punto del camino guardado en el teléfono, con la jornada y la compañía a la que pertenece (una jornada cerrada aún puede subir lo pendiente). */
export interface FieldPoint extends PingDto {
  tenantId: number;
  sessionId: string;
}

/** Una muestra cruda reciente (para detectar la parada; no se sube). */
export interface FieldSample {
  lat: number;
  lng: number;
  atMs: number;
  accuracyM: number | null;
}

/** Máximo de puntos guardados sin poder enviarlos (horas sin señal); se descartan los más viejos. */
export const MAX_FIELD_BUFFER = 3000;
/** Un punto con más error que esto no se guarda (GPS sin fijar o solo por antenas). */
export const MAX_ACCURACY_M = 200;
/** Muestras recientes: cada 20 s como mínimo, de los últimos 30 min, hasta 120. */
export const SAMPLE_MIN_GAP_MS = 20_000;
export const SAMPLE_MAX_AGE_MS = 30 * 60_000;
export const SAMPLE_MAX = 120;

function haversineM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  // misma fórmula que stopCore.distanceMeters (se repite para que cada archivo puro cargue solo en node)
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function validCoords(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}

/** ¿Se guarda este punto? Sí: el primero; o si se movió `minDistanceMeters`; o si pasaron `pingEverySeconds` (aunque esté quieto). Nunca uno impreciso. */
export function shouldKeepPing(last: Pick<PingDto, 'lat' | 'lng' | 'capturedAtUtc'> | null, lat: number, lng: number, atMs: number, accuracyM: number | null, cfg: FieldConfig): boolean {
  if (!validCoords(lat, lng)) return false;
  if (accuracyM != null && accuracyM > MAX_ACCURACY_M) return false;
  if (!last) return true;
  const elapsedS = (atMs - Date.parse(last.capturedAtUtc)) / 1000;
  if (elapsedS <= 0) return false; // repetido o fuera de orden
  return haversineM(last.lat, last.lng, lat, lng) >= cfg.minDistanceMeters || elapsedS >= cfg.pingEverySeconds;
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** El punto como se guarda: 6 decimales (DECIMAL(9,6) del servidor), precisión con 1 decimal, velocidad con 2 (negativa = desconocida). */
export function makePoint(tenantId: number, sessionId: string, lat: number, lng: number, atMs: number, accuracyM: number | null | undefined, speedMps: number | null | undefined): FieldPoint {
  return {
    tenantId,
    sessionId,
    capturedAtUtc: new Date(atMs).toISOString(),
    lat: round6(lat),
    lng: round6(lng),
    accuracyM: accuracyM != null && accuracyM >= 0 ? Math.round(accuracyM * 10) / 10 : null,
    speedMps: speedMps != null && speedMps >= 0 ? Math.round(speedMps * 100) / 100 : null,
  };
}

export function pushBounded<T>(buffer: T[], item: T, max = MAX_FIELD_BUFFER): T[] {
  const next = [...buffer, item];
  return next.length > max ? next.slice(next.length - max) : next;
}

/** Clave única de un punto (la hora de captura no se repite dentro de una jornada; el servidor descarta repetidos). */
export const pointKey = (p: Pick<FieldPoint, 'sessionId' | 'capturedAtUtc'>) => `${p.sessionId}|${p.capturedAtUtc}`;

export interface UploadBatch {
  tenantId: number;
  sessionId: string;
  points: FieldPoint[];
}

/** Agrupa lo pendiente por compañía y jornada, en el orden en que se capturó, en trozos de `size` (200 = el máximo del servidor). */
export function uploadBatches(points: FieldPoint[], size = 200): UploadBatch[] {
  const groups = new Map<string, UploadBatch>();
  for (const p of points) {
    const k = `${p.tenantId}|${p.sessionId}`;
    const g = groups.get(k) ?? { tenantId: p.tenantId, sessionId: p.sessionId, points: [] };
    g.points.push(p);
    groups.set(k, g);
  }
  const out: UploadBatch[] = [];
  for (const g of groups.values()) {
    for (let i = 0; i < g.points.length; i += size) out.push({ tenantId: g.tenantId, sessionId: g.sessionId, points: g.points.slice(i, i + size) });
  }
  return out;
}

/** Quita del buffer ACTUAL los puntos ya enviados (pudieron llegar nuevos mientras se enviaba). */
export function withoutSent(current: FieldPoint[], sent: FieldPoint[]): FieldPoint[] {
  if (sent.length === 0) return current;
  const keys = new Set(sent.map(pointKey));
  return current.filter((p) => !keys.has(pointKey(p)));
}

/** 4xx salvo 401/408/429: el servidor no lo va a aceptar nunca (p. ej. la jornada cerró hace más de 24 h o ya no tiene el permiso): se descarta, no se reintenta. */
export function isPermanentFailure(status: number | undefined): boolean {
  return typeof status === 'number' && status >= 400 && status < 500 && ![401, 408, 429].includes(status);
}

/** Agrega una muestra reciente: no más de una cada 20 s (la que llega antes se ignora), solo los últimos 30 min y como máximo 120. */
export function pushSample(samples: FieldSample[], s: FieldSample, nowMs = s.atMs): FieldSample[] {
  if (!validCoords(s.lat, s.lng)) return samples;
  const last = samples[samples.length - 1];
  if (last && s.atMs - last.atMs < SAMPLE_MIN_GAP_MS) return samples; // fuera de orden o a menos de 20 s de la anterior: no aporta
  const next = [...samples, s].filter((x) => nowMs - x.atMs <= SAMPLE_MAX_AGE_MS);
  return next.length > SAMPLE_MAX ? next.slice(next.length - SAMPLE_MAX) : next;
}
