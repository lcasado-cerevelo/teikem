// Lote 256 — Ruta del vendedor en campo: el CONTRATO con el servidor (`api/v1/sales-field/*`, ver docs/lote256-diseno.md) en UN solo archivo.
// La app no usa tipos generados: aquí están las rutas, los nombres de los campos del JSON (camelCase de los DTO del servidor) y los normalizadores que
// convierten la respuesta en los tipos de la app. Si el servidor nombra distinto un campo, se ajusta SOLO aquí (los normalizadores ya aceptan las variantes
// probables: `publicId`/`id`, cliente plano o anidado, lista sola o `{ items }`).
// Sin imports de valores (solo lógica pura): lo prueba scripts/test-fieldroute.mjs con node.

export type FieldMode = 'TRACK' | 'CHECKIN';
export type VisitSource = 'MANUAL' | 'SUGGESTED';

/** GET /sales-field/config (SalesFieldConfigDto, de `SalesField` en appsettings). */
export interface FieldConfig {
  pingEverySeconds: number;
  minDistanceMeters: number;
  uploadEverySeconds: number;
  nearbyRadiusMeters: number;
  stopMinutes: number;
  stopRadiusMeters: number;
  /** A los cuántos minutos se vuelve a preguntar por un cliente al que dijo «No» (2 h). */
  suggestCooldownMinutes: number;
  /** Máximo de puntos por envío (200). */
  maxPointsPerBatch: number;
  /** Días que el servidor guarda los puntos del camino (60; se dice en el aviso de privacidad). */
  retentionDays: number;
}

export interface FieldVisit {
  publicId: string;
  clientPublicId: string;
  clientCode: string;
  clientName: string;
  arrivedAtUtc: string;
  leftAtUtc: string | null;
  source: VisitSource;
  /** Distancia (m) a la ubicación que tenía el cliente antes de la visita (null = no tenía). */
  distanceToClientM: number | null;
  /** El servidor actualizó la ubicación del cliente con el punto de la visita (solo en las llegadas manuales). */
  clientLocationUpdated: boolean;
  note: string | null;
  /** «Sin rastreo»: registrada con «Registrar visita», sin ubicación (2026-12-15). */
  untracked: boolean;
  /** 2026-12-15 (requerimiento 12): la duración en minutos (null = no se puede calcular todavía) y de dónde sale. */
  durationMinutes: number | null;
  durationSource: DurationSource | null;
  /** El vendedor corrigió la fecha o las horas (PATCH). */
  timesEdited: boolean;
}

/** MEASURED = llegada y salida marcadas; ESTIMATED = salida estimada con el camino; MANUAL = horas corregidas a mano. */
export type DurationSource = 'MEASURED' | 'ESTIMATED' | 'MANUAL';

export interface FieldSession {
  publicId: string;
  mode: FieldMode;
  startedAtUtc: string;
  endedAtUtc: string | null;
  /** Las visitas de hoy de la jornada. */
  visits: FieldVisit[];
}

/** GET /sales-field/sessions/current. */
export interface FieldCurrent {
  active: boolean;
  session: FieldSession | null;
}

/** GET /sales-field/nearby: hasta 5 clientes con ubicación conocida dentro del radio. */
export interface NearbyClient {
  publicId: string;
  code: string;
  name: string;
  distanceM: number;
}

/** Un punto del camino como lo manda la app (cuerpo de POST /sessions/{id}/pings). */
export interface PingDto {
  capturedAtUtc: string;
  lat: number;
  lng: number;
  accuracyM: number | null;
  speedMps: number | null;
}

// ---------------------------------------------------------------- rutas

const enc = (s: string) => encodeURIComponent(s);
export const FIELD_API = {
  config: 'sales-field/config',
  current: 'sales-field/sessions/current',
  sessions: 'sales-field/sessions',
  pings: (sessionId: string) => `sales-field/sessions/${enc(sessionId)}/pings`,
  visits: (sessionId: string) => `sales-field/sessions/${enc(sessionId)}/visits`,
  leave: (sessionId: string, visitId: string) => `sales-field/sessions/${enc(sessionId)}/visits/${enc(visitId)}/leave`,
  end: (sessionId: string) => `sales-field/sessions/${enc(sessionId)}/end`,
  nearby: 'sales-field/nearby',
  /** «Registrar visita» sin rastreo (sin GPS ni jornada abierta). */
  untrackedVisit: 'sales-field/visits',
  /** Las visitas sin rastreo de hoy. */
  untrackedToday: 'sales-field/visits/untracked',
  /** Salida de una visita propia sin decir la jornada. */
  leaveVisit: (visitId: string) => `sales-field/visits/${enc(visitId)}/leave`,
  /** 2026-12-15 (requerimiento 12): corregir la fecha y las horas de una visita propia (PATCH). */
  editVisit: (visitId: string) => `sales-field/visits/${enc(visitId)}`,
} as const;

/** Máximo de puntos por envío (lo exige el servidor). */
export const MAX_PINGS_PER_POST = 200;

/** Permiso del servidor para registrar la ruta desde la app. */
export const FIELD_PERMISSION = 'sales.fieldtrack';

// ---------------------------------------------------------------- normalizadores (respuesta -> tipos de la app)

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : Array.isArray(obj(v).items) ? (obj(v).items as unknown[]) : []);

export const DEFAULT_FIELD_CONFIG: FieldConfig = {
  pingEverySeconds: 300, minDistanceMeters: 100, uploadEverySeconds: 300, nearbyRadiusMeters: 75, stopMinutes: 3, stopRadiusMeters: 50,
  suggestCooldownMinutes: 120, maxPointsPerBatch: MAX_PINGS_PER_POST, retentionDays: 60,
};

/** La configuración del servidor; un valor que falte o no sea positivo toma el de antes (o el de omisión). */
export function toConfig(raw: unknown, previous: FieldConfig = DEFAULT_FIELD_CONFIG): FieldConfig {
  const r = obj(raw);
  const pick = (k: keyof FieldConfig) => {
    const n = num(r[k]);
    return n != null && n > 0 ? n : previous[k];
  };
  return {
    pingEverySeconds: pick('pingEverySeconds'),
    minDistanceMeters: pick('minDistanceMeters'),
    uploadEverySeconds: pick('uploadEverySeconds'),
    nearbyRadiusMeters: pick('nearbyRadiusMeters'),
    stopMinutes: pick('stopMinutes'),
    stopRadiusMeters: pick('stopRadiusMeters'),
    suggestCooldownMinutes: pick('suggestCooldownMinutes'),
    maxPointsPerBatch: Math.min(pick('maxPointsPerBatch'), MAX_PINGS_PER_POST),
    retentionDays: pick('retentionDays'),
  };
}

export function toMode(v: unknown): FieldMode {
  return String(v ?? '').toUpperCase() === 'CHECKIN' ? 'CHECKIN' : 'TRACK';
}

export function toVisit(raw: unknown): FieldVisit {
  const r = obj(raw);
  const c = obj(r.client);
  return {
    publicId: str(r.publicId) ?? str(r.visitPublicId) ?? str(r.id) ?? '',
    clientPublicId: str(r.clientPublicId) ?? str(c.publicId) ?? str(r.clientId) ?? '',
    clientCode: str(r.clientCode) ?? str(c.code) ?? '',
    clientName: str(r.clientName) ?? str(c.name) ?? '',
    arrivedAtUtc: str(r.arrivedAtUtc) ?? '',
    leftAtUtc: str(r.leftAtUtc),
    source: String(r.source ?? '').toUpperCase() === 'SUGGESTED' ? 'SUGGESTED' : 'MANUAL',
    distanceToClientM: num(r.distanceToClientM),
    clientLocationUpdated: r.clientLocationUpdated === true,
    note: str(r.note),
    untracked: r.untracked === true || (r.untracked === undefined && 'latitude' in r && num(r.latitude) == null),
    durationMinutes: num(r.durationMinutes),
    durationSource: toDurationSource(r.durationSource),
    timesEdited: r.timesEdited === true,
  };
}

export function toDurationSource(v: unknown): DurationSource | null {
  const s = String(v ?? '').toUpperCase();
  return s === 'MEASURED' || s === 'ESTIMATED' || s === 'MANUAL' ? s : null;
}

/** Lista de visitas (las sin rastreo de hoy): lista sola o `{ items }`; descarta las que no traen id. */
export function toVisits(raw: unknown): FieldVisit[] {
  return list(raw).map(toVisit).filter((v) => v.publicId !== '');
}

export function toSession(raw: unknown): FieldSession | null {
  const r = obj(raw);
  const publicId = str(r.publicId) ?? str(r.sessionPublicId) ?? str(r.id);
  if (!publicId) return null;
  return {
    publicId,
    mode: toMode(r.mode),
    startedAtUtc: str(r.startedAtUtc) ?? '',
    endedAtUtc: str(r.endedAtUtc),
    visits: list(r.visits).map(toVisit).filter((v) => v.publicId !== ''),
  };
}

/** `{active, session}`; también acepta la jornada sola (sin el sobre) o una respuesta vacía (= sin jornada). */
export function toCurrent(raw: unknown): FieldCurrent {
  const r = obj(raw);
  const session = 'session' in r ? toSession(r.session) : toSession(r);
  const open = session != null && !session.endedAtUtc;
  const active = typeof r.active === 'boolean' ? r.active && session != null : open;
  return { active, session: active ? session : null };
}

export function toNearby(raw: unknown): NearbyClient[] {
  return list(raw)
    .map((x) => {
      const r = obj(x);
      return { publicId: str(r.publicId) ?? str(r.clientPublicId) ?? '', code: str(r.code) ?? str(r.clientCode) ?? '', name: str(r.name) ?? str(r.clientName) ?? '', distanceM: num(r.distanceM) ?? num(r.distanceMeters) ?? Number.POSITIVE_INFINITY };
    })
    .filter((c) => c.publicId !== '');
}

// ---------------------------------------------------------------- cuerpos de las llamadas

export interface Fix {
  lat: number;
  lng: number;
  accuracyM?: number | null;
}

export const startBody = (mode: FieldMode, fix: Fix | null) => ({ mode, lat: fix?.lat ?? null, lng: fix?.lng ?? null });
export const endBody = (fix: Fix | null) => ({ lat: fix?.lat ?? null, lng: fix?.lng ?? null });
export const pingsBody = (points: PingDto[]) => ({ points: points.map((p) => ({ capturedAtUtc: p.capturedAtUtc, lat: p.lat, lng: p.lng, accuracyM: p.accuracyM, speedMps: p.speedMps })) });
export const visitBody = (clientPublicId: string, fix: Fix, source: VisitSource, arrivedAtUtc?: string | null, note?: string | null) => ({
  clientId: clientPublicId,
  lat: fix.lat,
  lng: fix.lng,
  accuracyM: fix.accuracyM ?? null,
  source,
  arrivedAtUtc: arrivedAtUtc ?? null,
  note: note?.trim() ? note.trim() : null,
});
export const leaveBody = (leftAtUtc?: string | null) => ({ leftAtUtc: leftAtUtc ?? null });

// ---------------------------------------------------------------- visita sin rastreo (2026-12-15)

/** ¿Cuándo llegó? (se toca, no se escribe): ahora o hace 15, 30 o 60 minutos. */
export const ARRIVED_AGO_MINUTES = [0, 15, 30, 60] as const;
export type ArrivedAgo = (typeof ARRIVED_AGO_MINUTES)[number];

/**
 * Cuerpo de POST /sales-field/visits: el cliente, la llegada (ahora menos los minutos escogidos), la salida (ahora si ya salió; si no, null y luego «Marcar
 * salida») y la nota opcional. Sin ubicación: no se pide permiso de GPS.
 */
export const untrackedVisitBody = (clientPublicId: string, arrivedAgoMinutes: number, alreadyLeft: boolean, nowMs: number, note?: string | null) => ({
  clientId: clientPublicId,
  arrivedAtUtc: new Date(nowMs - Math.max(0, arrivedAgoMinutes) * 60_000).toISOString(),
  leftAtUtc: alreadyLeft ? new Date(nowMs).toISOString() : null,
  note: note?.trim() ? note.trim() : null,
});
export const nearbyParams = (lat: number, lng: number) => ({ lat, lng });

// ---------------------------------------------------------------- corregir las horas de una visita (2026-12-15, requerimiento 12)

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Un instante UTC del servidor → día «AAAA-MM-DD» y hora «HH:MM» en la hora LOCAL del teléfono (lo que ve y corrige el vendedor). Vacío si no es válido. */
export function localParts(iso: string | null | undefined): { date: string; time: string } {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return { date: '', time: '' };
  return { date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`, time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
}

/** Lo escrito a mano como «HH:MM»: solo números, los dos puntos se ponen solos («930» → «9:30», «0930» → «09:30»); máximo 4 dígitos. */
export function formatTypedTime(text: string): string {
  const digits = (text ?? '').replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, digits.length - 2)}:${digits.slice(-2)}`;
}

/** «H:MM» o «HH:MM» de una hora que existe (0–23, 0–59) → minutos desde la medianoche; cualquier otra cosa → null. */
export function timeMinutes(text: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((text ?? '').trim());
  if (!m) return null;
  const [h, mi] = [Number(m[1]), Number(m[2])];
  return h <= 23 && mi <= 59 ? h * 60 + mi : null;
}

/** Día «AAAA-MM-DD» + hora «HH:MM» locales → instante ISO (UTC). null si alguno no es válido. */
export function localToIso(date: string, time: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((date ?? '').trim());
  const mins = timeMinutes(time);
  if (!m || mins == null) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Math.floor(mins / 60), mins % 60, 0, 0);
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d.toISOString() : null;
}

/** Qué impide guardar las horas corregidas (la misma regla que el servidor); null = se puede. */
export type VisitTimesIssue = 'DATE' | 'ARRIVED' | 'LEFT' | 'FUTURE' | 'LEFT_BEFORE' | 'TOO_LONG';

/**
 * Valida y arma el cuerpo de PATCH /sales-field/visits/{id}: la fecha (calendario), la hora de llegada y la de salida (vacía = sin salida; si la visita ya
 * tenía salida no se puede quitar: se manda la de antes). Una salida que en el reloj queda ANTES de la llegada se toma del día siguiente solo si la visita
 * cruzó la medianoche (salida 00:10 de una llegada 23:50); el servidor revisa igual (no futura, salida ≥ llegada, a lo sumo 24 horas).
 */
export function visitTimesBody(date: string, arrived: string, left: string, nowMs: number): { body: { arrivedAtUtc: string; leftAtUtc: string | null } | null; issue: VisitTimesIssue | null } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test((date ?? '').trim())) return { body: null, issue: 'DATE' };
  const arrivedIso = localToIso(date, arrived);
  if (!arrivedIso) return { body: null, issue: 'ARRIVED' };
  let leftIso: string | null = null;
  if ((left ?? '').trim() !== '') {
    leftIso = localToIso(date, left);
    if (!leftIso) return { body: null, issue: 'LEFT' };
    if (Date.parse(leftIso) < Date.parse(arrivedIso)) {
      const nextDay = new Date(Date.parse(leftIso) + 24 * 3_600_000).toISOString();
      if ((timeMinutes(arrived) ?? 0) >= 20 * 60 && (timeMinutes(left) ?? 0) < 4 * 60) leftIso = nextDay;
      else return { body: null, issue: 'LEFT_BEFORE' };
    }
  }
  const tolerance = 5 * 60_000;
  if (Date.parse(arrivedIso) > nowMs + tolerance || (leftIso && Date.parse(leftIso) > nowMs + tolerance)) return { body: null, issue: 'FUTURE' };
  if (leftIso && Date.parse(leftIso) - Date.parse(arrivedIso) > 24 * 3_600_000) return { body: null, issue: 'TOO_LONG' };
  return { body: { arrivedAtUtc: arrivedIso, leftAtUtc: leftIso }, issue: null };
}

/** Minutos como «45 min» o «1 h 05 min» (con las claves de la app); null → ''. */
export function durationParts(minutes: number | null | undefined): { h: number; m: number } | null {
  if (minutes == null || !Number.isFinite(minutes)) return null;
  const total = Math.max(0, Math.round(minutes));
  return { h: Math.floor(total / 60), m: total % 60 };
}
