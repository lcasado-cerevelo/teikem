// Lote 270 — que los pedidos tomados sin conexión SUBAN SOLOS lo más posible sin que el vendedor abra la app (iPhone y Android), sabiendo que iOS no garantiza
// la ejecución en segundo plano. Reglas PURAS (sin React Native ni Expo): scripts/test-sales-background.mjs las prueba con el reloj fijo. El cableado está en
// offline/salesBackground.ts (tarea en segundo plano), offline/salesNotify.ts (avisos locales) y offline/OfflineProvider.tsx (al abrir, al frente, con señal).
//  - Sincronización en segundo plano de MEJOR ESFUERZO: la misma sincronización automática del Lote 268 pero SOLO en modo CHECK (borrador sin reservar ni
//    correo); nunca SUBMIT, que exige la confirmación del vendedor. El sistema decide cuándo corre (iOS puede no correrla nunca).
//  - Recordatorio LOCAL (confiable, sin señal): «Tienes N pedidos sin enviar» cada 2 h desde que hay pedidos sin enviar, solo de 8:00 a 20:00 (hora del teléfono),
//    programado de antemano para varios días; se cancela al quedar en cero; nunca más de uno cada 2 h.
//  - Aviso LOCAL cuando una sincronización deja un pedido «Requiere atención»: una vez por pedido y revisión (no se repite).
//  - Al volver la señal se reinicia el backoff del Lote 268 (los reintentos vuelven a empezar en 30 s).
//  - «Pendientes de enviar»: «Última sincronización: hace X» y el aviso de más de 6 h con pedidos esperando señal.
// Solo `import type`: el archivo se carga tal cual con node --experimental-strip-types (sin alias ni extensiones).

import type { LocalOrder, LocalOrderState } from './offlineSalesRules';

/** Cada cuánto se repite el recordatorio (y el mínimo entre dos). */
export const REMINDER_EVERY_HOURS = 2;
/** Ventana del día en la que se puede avisar (hora local del teléfono): de 8:00 a 20:00, las dos incluidas. */
export const REMINDER_FROM_HOUR = 8;
export const REMINDER_TO_HOUR = 20;
/** Lo mínimo que espera el primer recordatorio desde que se programa (para no sonar enseguida al abrir la app). */
export const REMINDER_MIN_LEAD_MINUTES = 30;
/** Cuántos recordatorios se dejan programados de antemano (7 por día ≈ 3 días; iOS admite 64 por app). */
export const REMINDER_MAX_SCHEDULED = 21;
/** Si quedan menos de estos programados a futuro, se vuelven a programar aunque nada haya cambiado. */
export const REMINDER_TOP_UP_BELOW = 7;
/** Más de estas horas sin sincronizar con pedidos esperando señal → aviso en «Pendientes de enviar». */
export const STALE_HOURS = 6;
/** Intervalo mínimo que se pide al sistema para la tarea en segundo plano (Android no acepta menos de 15 min; iOS lo trata como sugerencia). */
export const BACKGROUND_MIN_INTERVAL_MINUTES = 15;

const HOUR = 3_600_000;
const MINUTE = 60_000;

const syncOf = (o: LocalOrder) => o.sync ?? {};
/** El estado que cuenta (un pedido que se quedó «Enviando» vale como el que tenía antes; igual que effectiveState del Lote 268). */
const stateOf = (o: LocalOrder): LocalOrderState => (o.state === 'SENDING' ? syncOf(o).prevState ?? 'PENDING' : o.state);
/** Cuándo se tomó (al «Guardar para enviar»), o la última vez que cambió si no lo dice. */
const takenAt = (o: LocalOrder): number => {
  const t = o.capturedAt ? Date.parse(o.capturedAt) : NaN;
  return Number.isFinite(t) ? t : o.updatedAt;
};

// ---------------------------------------------------------------- qué cuenta para el recordatorio y para la tarea en segundo plano

/**
 * ¿Cuenta para «Tienes N pedidos sin enviar» del recordatorio? Los que esperan algo del vendedor o de la señal: pendiente, enviándose, falta confirmar y
 * requiere atención. NO cuentan los borradores a medias (abrir la app con señal no los manda: falta terminarlos), los que esperan autorización (ya están en la
 * oficina), los enviados, los descartados ni los que se están descartando.
 */
export function isReminderOrder(o: LocalOrder): boolean {
  if (syncOf(o).discardRequested) return false;
  const st = stateOf(o);
  return st === 'PENDING' || st === 'NEEDS_CONFIRM' || st === 'NEEDS_ATTENTION';
}

export function reminderCount(orders: readonly LocalOrder[]): number {
  return orders.filter(isReminderOrder).length;
}

/** Desde cuándo hay pedidos sin enviar (el más viejo de los que cuentan), o null si no hay. */
export function reminderSince(orders: readonly LocalOrder[]): number | null {
  const list = orders.filter(isReminderOrder).map(takenAt);
  return list.length ? Math.min(...list) : null;
}

/**
 * Cuántos pedidos tiene trabajo la tarea en segundo plano (lo que la sincronización automática mandaría en CHECK, sin mirar el backoff): pendientes, los que
 * falta confirmar con una revisión que el servidor no tiene, los descartes que hay que avisar al servidor y los que esperan autorización (preguntar cómo van).
 */
export function backgroundWorkCount(orders: readonly LocalOrder[]): number {
  return orders.filter((o) => {
    const s = syncOf(o);
    const st = stateOf(o);
    if (st === 'SENT' || st === 'DISCARDED') return false;
    if (s.discardRequested) return s.attempted === true || o.lastSentRevision != null || !!o.serverPublicId;
    if (st === 'PENDING' || st === 'AWAITING_AUTH') return true;
    // 2026-12-30: un «Falta confirmar» FIRMADO por el teléfono también tiene trabajo: se solicita solo con su firma
    const sig = s.deviceSignature;
    return st === 'NEEDS_CONFIRM' && (o.lastSentRevision !== o.revision || (!!sig && sig.revision === o.revision));
  }).length;
}

/** ¿Se deja registrada la tarea en segundo plano? Solo con sesión de vendedor y algo que subir (sin trabajo no gasta batería). */
export function shouldRegisterBackground(o: { hasSession: boolean; work: number }): boolean {
  return o.hasSession && o.work > 0;
}

// ---------------------------------------------------------------- el recordatorio: horario y repetición

const minutesOfDay = (ms: number): number => {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 + d.getMilliseconds() / 60_000;
};

/** ¿Se puede avisar a esa hora? De 8:00 a 20:00 en punto (hora local del teléfono). */
export function inReminderWindow(ms: number): boolean {
  const m = minutesOfDay(ms);
  return m >= REMINDER_FROM_HOUR * 60 && m <= REMINDER_TO_HOUR * 60;
}

/** La primera hora permitida desde `ms`: la misma si cae en la ventana; antes de las 8:00, a las 8:00 de ese día; después de las 20:00, a las 8:00 del siguiente. */
export function alignToWindow(ms: number): number {
  if (inReminderWindow(ms)) return ms;
  const d = new Date(ms);
  const morning = new Date(d.getFullYear(), d.getMonth(), d.getDate(), REMINDER_FROM_HOUR, 0, 0, 0).getTime();
  if (ms < morning) return morning;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, REMINDER_FROM_HOUR, 0, 0, 0).getTime();
}

/** El último recordatorio que ya sonó (el más reciente de los programados que ya pasaron), o null. */
export function lastFired(slots: readonly number[] | null | undefined, now: number): number | null {
  const past = (slots ?? []).filter((s) => s <= now);
  return past.length ? Math.max(...past) : null;
}

/**
 * Las horas de los recordatorios: el primero 2 h después de que hubo pedidos sin enviar (y nunca antes de 2 h después del último que sonó, ni antes de 30 min
 * desde ahora), los siguientes cada 2 h; cada uno se corre a la ventana de 8:00 a 20:00. Sin pedidos: ninguno.
 */
export function reminderSlots(o: { now: number; count: number; since: number | null; lastFiredAt: number | null; max?: number }): number[] {
  if (o.count <= 0) return [];
  const every = REMINDER_EVERY_HOURS * HOUR;
  const first = Math.max((o.since ?? o.now) + every, o.lastFiredAt != null ? o.lastFiredAt + every : 0, o.now + REMINDER_MIN_LEAD_MINUTES * MINUTE);
  const out: number[] = [];
  let next = alignToWindow(first);
  const max = o.max ?? REMINDER_MAX_SCHEDULED;
  while (out.length < max) {
    out.push(next);
    next = alignToWindow(next + every);
  }
  return out;
}

/** Lo que se recuerda de los recordatorios programados (en el teléfono, kv). */
export interface ReminderState {
  count: number;
  lang: string;
  slots: number[];
  lastFiredAt: number | null;
}

export type ReminderAction = 'NONE' | 'CANCEL' | 'KEEP' | 'SCHEDULE';

/**
 * Qué hacer con los recordatorios: NONE (no hay ni debe haber), CANCEL (se quedó en cero o no hay permiso), KEEP (los programados siguen valiendo) o SCHEDULE
 * (programar `state.slots` y cancelar los anteriores). KEEP solo si no cambió la cantidad ni el idioma, las horas que faltan son las mismas y quedan bastantes.
 */
export function reminderPlan(o: { now: number; orders: readonly LocalOrder[]; prev: ReminderState | null; lang: string; permitted: boolean }): { action: ReminderAction; state: ReminderState | null } {
  const count = reminderCount(o.orders);
  const hadAny = !!o.prev && o.prev.slots.some((s) => s > o.now);
  if (count === 0 || !o.permitted) return { action: hadAny ? 'CANCEL' : 'NONE', state: null };
  const lastFiredAt = Math.max(o.prev?.lastFiredAt ?? 0, lastFired(o.prev?.slots, o.now) ?? 0) || null;
  const slots = reminderSlots({ now: o.now, count, since: reminderSince(o.orders), lastFiredAt });
  const state: ReminderState = { count, lang: o.lang, slots, lastFiredAt };
  const future = (o.prev?.slots ?? []).filter((s) => s > o.now);
  const same = !!o.prev && o.prev.count === count && o.prev.lang === o.lang && future.length >= REMINDER_TOP_UP_BELOW && future.every((s, i) => s === slots[i]);
  return same ? { action: 'KEEP', state: { ...o.prev!, lastFiredAt } } : { action: 'SCHEDULE', state };
}

// ---------------------------------------------------------------- aviso de «requiere atención» (una vez por pedido y revisión)

/** Identidad del aviso: el pedido y su revisión (una revisión nueva que vuelve a fallar sí avisa). */
export function attentionId(o: Pick<LocalOrder, 'key' | 'revision'>): string {
  return `${o.key}#${o.revision}`;
}

/**
 * ¿Avisar «Un pedido necesita tu atención»? `notify` = los pedidos en atención que no se avisaron (vacío si `suppress`: el vendedor está mirando «Pendientes de
 * enviar» o la sincronización la pidió él). `remember` = lo que se guarda: los ya avisados que siguen sin enviarse más los de ahora (así el mismo pedido y la
 * misma revisión nunca avisan dos veces, aunque pase por «Reintentar» y vuelva a fallar igual).
 */
export function attentionDecision(o: { orders: readonly LocalOrder[]; notified: readonly string[]; suppress: boolean }): { notify: LocalOrder[]; remember: string[] } {
  const seen = new Set(o.notified);
  // 2026-12-30: también el pedido firmado que el servidor no aceptó (queda «Falta confirmar» con su motivo: el vendedor creía que subía solo)
  const attention = o.orders.filter((x) => (x.state === 'NEEDS_ATTENTION' || (x.state === 'NEEDS_CONFIRM' && !!syncOf(x).deviceRejected)) && !syncOf(x).discardRequested);
  const fresh = attention.filter((x) => !seen.has(attentionId(x)));
  const alive = new Set(o.orders.filter((x) => x.state !== 'SENT' && x.state !== 'DISCARDED').map(attentionId));
  const remember = [...new Set([...o.notified.filter((id) => alive.has(id)), ...attention.map(attentionId)])];
  return { notify: o.suppress ? [] : fresh, remember };
}

// ---------------------------------------------------------------- «Última sincronización: hace X» y el aviso de más de 6 h

/** Lo que se recuerda de la última sincronización de la compañía (kv; lo escribe la app al frente y la tarea en segundo plano). */
export interface SyncInfo {
  /** Último intento (terminara bien o no). */
  lastRunAt: number | null;
  /** La última vez que el servidor respondió (hubo envío y respuesta). */
  lastOkAt: number | null;
  /** Quién hizo la última buena (lastOkAt): la app al frente, a mano («Sincronizar») o la tarea en segundo plano. */
  source: 'foreground' | 'manual' | 'background' | null;
}

/** Tras una sincronización: el servidor respondió si salió algún pedido o llegó su hora. Sin nada que mandar, la última buena se queda como estaba. */
export function nextSyncInfo(prev: SyncInfo | null, r: { pushed: number; serverTimeUtc: string | null; attempted: boolean }, now: number, source: NonNullable<SyncInfo['source']>): SyncInfo {
  const answered = r.pushed > 0 || !!r.serverTimeUtc;
  return {
    lastRunAt: r.attempted || answered ? now : prev?.lastRunAt ?? null,
    lastOkAt: answered ? now : prev?.lastOkAt ?? null,
    source: answered ? source : prev?.source ?? null,
  };
}

/** «hace un momento», «hace 5 min», «hace 3 h», «hace 2 d» (para la pantalla). */
export function agoParts(then: number, now: number): { unit: 'NOW' | 'MIN' | 'HOUR' | 'DAY'; count: number } {
  const ms = Math.max(0, now - then);
  if (ms < MINUTE) return { unit: 'NOW', count: 0 };
  if (ms < HOUR) return { unit: 'MIN', count: Math.floor(ms / MINUTE) };
  if (ms < 48 * HOUR) return { unit: 'HOUR', count: Math.floor(ms / HOUR) };
  return { unit: 'DAY', count: Math.floor(ms / (24 * HOUR)) };
}

/**
 * ¿Avisar «Abre la app con señal para enviarlos»? Si hay pedidos que esperan señal (pendientes o falta confirmar) y pasaron más de 6 h desde la última
 * sincronización buena o, si fue antes de tomarlos, desde que se tomó el más viejo. Los que requieren atención no cuentan: esperan al vendedor, no a la señal.
 */
export function staleInfo(o: { now: number; lastOkAt: number | null; orders: readonly LocalOrder[]; hours?: number }): { stale: boolean; waiting: number; since: number | null } {
  const waiting = o.orders.filter((x) => !syncOf(x).discardRequested && (stateOf(x) === 'PENDING' || stateOf(x) === 'NEEDS_CONFIRM'));
  if (waiting.length === 0) return { stale: false, waiting: 0, since: null };
  const oldest = Math.min(...waiting.map(takenAt));
  const since = Math.max(o.lastOkAt ?? 0, oldest);
  return { stale: o.now - since > (o.hours ?? STALE_HOURS) * HOUR, waiting: waiting.length, since };
}

// ---------------------------------------------------------------- backoff: se reinicia al volver la señal

/**
 * Al volver la señal (o cuando corre la tarea en segundo plano, que el sistema solo lanza con red), los pedidos que esperaban su próximo intento por falta de
 * señal vuelven a intentarse YA y su backoff empieza de nuevo (30 s, 1, 2, 5, 15, 30 min). Un error del servidor no se reinicia (la señal no lo arregla).
 * Devuelve el pedido cambiado o null si no hay nada que cambiar.
 */
export function resetBackoff(o: LocalOrder, now: number): LocalOrder | null {
  const s = syncOf(o);
  const st = stateOf(o);
  if (st === 'SENT' || st === 'DISCARDED' || s.lastError === 'SERVER') return null;
  if ((s.nextAttemptAt ?? 0) <= now && (s.attempts ?? 0) === 0) return null;
  return { ...o, sync: { ...s, attempts: 0, nextAttemptAt: 0 } };
}

// ---------------------------------------------------------------- opciones de la sincronización automática (al frente o en segundo plano)

export interface AutoOptions {
  /** ¿Puede SOLICITAR con la sesión (modo WINDOW con la sesión verificada, Lote 261)? En segundo plano NUNCA: solo CHECK. */
  allowSession: boolean;
  source: 'foreground' | 'background';
}

export const FOREGROUND_AUTO: AutoOptions = { allowSession: true, source: 'foreground' };
export const BACKGROUND_AUTO: AutoOptions = { allowSession: false, source: 'background' };

/**
 * ¿Con qué confirmación sube la sincronización automática? SESSION (solicita sin pedir nada) solo si se permite (al frente), hay pedidos listos y el plan del
 * Lote 261 dice SESSION (modo WINDOW con la sesión verificada); si no, null = CHECK. En segundo plano siempre null: nunca solicita.
 */
export function autoAuthMethod(o: { allowSession: boolean; ready: number; planKind: string | null }): 'SESSION' | null {
  return o.allowSession && o.ready > 0 && o.planKind === 'SESSION' ? 'SESSION' : null;
}

/** Dos pedidos de sincronización que se juntan en una: gana lo más prudente (si alguno no deja solicitar, no se solicita). */
export function mergeAutoOptions(a: AutoOptions | null, b: AutoOptions): AutoOptions {
  if (!a) return b;
  return { allowSession: a.allowSession && b.allowSession, source: a.source === 'background' || b.source === 'background' ? 'background' : 'foreground' };
}

// ---------------------------------------------------------------- cuándo se sincroniza con la app abierta (cableado con dependencias inyectadas)

export type CatchUpReason = 'open' | 'foreground' | 'reconnect' | 'timer';

export interface CatchUpDeps {
  /** ¿Hay señal ahora? */
  isOnline(): boolean;
  /** ¿La app está al frente? */
  isActive(): boolean;
  onOnlineChange(cb: (online: boolean) => void): () => void;
  onAppStateChange(cb: (state: string) => void): () => void;
  every(ms: number, cb: () => void): () => void;
  run(reason: CatchUpReason): void;
}

/**
 * Lote 268 (y 270, con prueba): al abrir ('open'), al volver al frente ('foreground', de segundo plano a activa), al volver la señal ('reconnect', de sin señal a
 * con señal; ahí se reinicia el backoff) y cada `everyMs` con la app al frente ('timer'). Devuelve cómo desconectarlo.
 */
export function wireCatchUp(deps: CatchUpDeps, everyMs: number): () => void {
  let online = deps.isOnline();
  let appState = deps.isActive() ? 'active' : 'background';
  const stopOnline = deps.onOnlineChange((now) => {
    const back = now && !online;
    online = now;
    if (back) deps.run('reconnect');
  });
  const stopApp = deps.onAppStateChange((s) => {
    const back = s === 'active' && appState !== 'active';
    appState = s;
    if (back) deps.run('foreground');
  });
  const stopTimer = deps.every(everyMs, () => {
    if (deps.isActive()) deps.run('timer');
  });
  deps.run('open');
  return () => {
    stopOnline();
    stopApp();
    stopTimer();
  };
}
