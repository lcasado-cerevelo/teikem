import { create } from 'zustand';
import { storage } from '@/offline';
import { DEFAULT_FIELD_CONFIG, toConfig, type FieldConfig, type FieldMode, type NearbyClient } from './fieldTypes';
import type { FieldPoint, FieldSample } from './fieldCore';
import type { Declined, StopCheck, VisitLite } from './stopCore';

// Lote 256 — lo que la ruta del VENDEDOR guarda en el teléfono (kv de SQLite, claves `salesfield.*`; el seguimiento del chofer usa `tracking.*` y no se mezcla):
// la jornada abierta (compañía, id y modo), los puntos que faltan por subir, las muestras recientes para detectar la parada, la configuración del servidor,
// los rechazos de sugerencias, la sugerencia pendiente y si ya aceptó el aviso de privacidad. Sobrevive a cerrar la app; se borra al cerrar sesión.

/** La jornada abierta tal como la conoce el teléfono (la verdad está en el servidor; la pantalla la reconcilia al abrir). */
export interface LocalSession {
  tenantId: number;
  sessionId: string;
  mode: FieldMode;
  startedAtUtc: string;
}

/** «Llegaste a {cliente}»: lo que se ofrece registrar. */
export interface PendingSuggestion {
  tenantId: number;
  sessionId: string;
  client: NearbyClient;
  lat: number;
  lng: number;
  /** Desde cuándo está parado ahí (será la hora de llegada de la visita). */
  arrivedAtMs: number;
  createdAtMs: number;
}

const K = {
  session: 'salesfield.session',
  buffer: 'salesfield.buffer',
  samples: 'salesfield.samples',
  config: 'salesfield.config',
  disclosed: 'salesfield.disclosed',
  declined: 'salesfield.declined',
  lastCheck: 'salesfield.lastCheck',
  pending: 'salesfield.pending',
  visits: 'salesfield.visits',
  last: 'salesfield.last',
};

async function getJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await storage.kvGet(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const setJson = (key: string, value: unknown) => storage.kvSet(key, JSON.stringify(value));

export const fieldStore = {
  getSession: () => getJson<LocalSession | null>(K.session, null),
  setSession: (v: LocalSession | null) => setJson(K.session, v),
  getBuffer: () => getJson<FieldPoint[]>(K.buffer, []),
  setBuffer: (v: FieldPoint[]) => setJson(K.buffer, v),
  /** El último punto guardado de la jornada (para decidir el siguiente aunque ya se haya subido). */
  getLast: () => getJson<FieldPoint | null>(K.last, null),
  setLast: (v: FieldPoint | null) => setJson(K.last, v),
  getSamples: () => getJson<FieldSample[]>(K.samples, []),
  setSamples: (v: FieldSample[]) => setJson(K.samples, v),
  getConfig: async () => toConfig(await getJson<unknown>(K.config, null), DEFAULT_FIELD_CONFIG),
  setConfig: (v: FieldConfig) => setJson(K.config, v),
  getDisclosed: () => getJson<boolean>(K.disclosed, false),
  setDisclosed: () => setJson(K.disclosed, true),
  getDeclined: () => getJson<Declined>(K.declined, {}),
  setDeclined: (v: Declined) => setJson(K.declined, v),
  getLastCheck: () => getJson<StopCheck | null>(K.lastCheck, null),
  setLastCheck: (v: StopCheck | null) => setJson(K.lastCheck, v),
  getPending: () => getJson<PendingSuggestion | null>(K.pending, null),
  setPending: (v: PendingSuggestion | null) => setJson(K.pending, v),
  /** Las visitas de la jornada (cliente y llegada), para no sugerir un cliente recién visitado. */
  getVisits: () => getJson<VisitLite[]>(K.visits, []),
  setVisits: (v: VisitLite[]) => setJson(K.visits, v),
  /** Al terminar la jornada: se olvida la jornada y lo de las sugerencias; los puntos pendientes se quedan hasta subirlos. */
  async clearSession(): Promise<void> {
    await Promise.all([fieldStore.setSession(null), fieldStore.setLast(null), fieldStore.setSamples([]), fieldStore.setLastCheck(null), fieldStore.setPending(null), fieldStore.setVisits([])]);
  },
  /** Al cerrar sesión: todo (era de la persona anterior), también el aviso aceptado. */
  async clearAll(): Promise<void> {
    await fieldStore.clearSession();
    await Promise.all([fieldStore.setBuffer([]), fieldStore.setDeclined({}), storage.kvDel(K.disclosed)]);
  },
};

// Estado en memoria compartido entre la pantalla y el layout (que mantiene viva la tarea y muestra la sugerencia en cualquier pantalla).
interface FieldRouteState {
  session: LocalSession | null;
  pending: PendingSuggestion | null;
  /** En «Persígueme» sin permiso de ubicación: el camino no se está registrando. */
  permissionLost: boolean;
  /** Puntos guardados en el teléfono sin subir. */
  pendingPoints: number;
  hydrated: boolean;
  /** Sube cuando se registra una visita fuera de la pantalla (la sugerencia): la pantalla vuelve a leer la jornada. */
  visitsVersion: number;
  setSession: (s: LocalSession | null) => Promise<void>;
  setPending: (p: PendingSuggestion | null) => Promise<void>;
  setPermissionLost: (v: boolean) => void;
  refresh: () => Promise<void>;
}

export const useFieldRouteStore = create<FieldRouteState>((set) => ({
  session: null,
  pending: null,
  permissionLost: false,
  pendingPoints: 0,
  hydrated: false,
  visitsVersion: 0,
  setSession: async (s) => {
    set({ session: s });
    if (s) await fieldStore.setSession(s);
    else await fieldStore.clearSession();
    if (!s) set({ pending: null, permissionLost: false });
  },
  setPending: async (p) => {
    set({ pending: p });
    await fieldStore.setPending(p);
  },
  setPermissionLost: (v) => set({ permissionLost: v }),
  refresh: async () => {
    const [session, pending, buffer] = await Promise.all([fieldStore.getSession(), fieldStore.getPending(), fieldStore.getBuffer()]);
    set({ session, pending, pendingPoints: buffer.length, hydrated: true });
  },
}));
