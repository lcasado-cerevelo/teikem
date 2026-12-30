// Lote 268 — PENDIENTES DE ENVIAR, SINCRONIZACIÓN y RESOLUCIÓN de los pedidos de venta tomados sin conexión (diseño en docs/lote266-267-268-diseno.md §3-§5.4;
// contrato del servidor en POST /api/v1/sync/sales/orders, Lote 266). Reglas PURAS y el motor de subida con sus dependencias inyectadas (red, guardado, reloj,
// espera): scripts/test-sales-sync.mjs lo prueba con respuestas simuladas. El cableado con SQLite, axios y la pantalla está en offline/salesSync.ts.
//  - Qué se manda y en qué modo: CHECK (automático, sin confirmación: el servidor deja el BORRADOR y devuelve los problemas; no reserva, no solicita, no manda
//    correo) o SUBMIT (con UNA confirmación del Lote 261 para todos los pedidos listos de la compañía: solicita, reserva y el correo sale una sola vez).
//  - Lotes de 1 a 20 pedidos (el tope del servidor), en el orden en que se tomaron. La idempotencia es la del servidor (clave UUID + revisión): reintentar nunca
//    duplica, así que un envío cortado se repite tal cual.
//  - Un pedido rechazado por el lote (400 en orders[i].…) queda «Requiere atención» con el mensaje del servidor y los demás se vuelven a mandar; sin señal o con
//    error del servidor se reintenta dos veces en el momento y después con espera creciente (backoff); una respuesta parcial cierra bien (lo que no volvió se
//    queda como estaba para el próximo intento).
//  - El resultado por pedido: ACCEPTED → «Enviada · OV-#####»; AWAITING_AUTHORIZATION → «Esperando autorización»; CHECKED → «Falta confirmar»; NEEDS_ATTENTION →
//    «Requiere atención» con sus motivos y acciones; CANCELLED → requiere atención (se descarta); DISCARDED → «Descartado».
//  - Resolver: cada motivo dice QUÉ falló (título traducido + mensaje exacto del servidor) y QUÉ se puede hacer (acciones del servidor, filtradas por permiso).
//  - 2026-12-30 (pedido de Luis: que suban SOLOS): un pedido FIRMADO por el teléfono (utils/deviceKeyRules.ts) va en SUBMIT con su `deviceSignature` y SIN
//    confirmación, también en la sincronización automática y en segundo plano. Si el servidor no acepta la firma (device_signature_invalid, device_key_revoked,
//    device_key_not_registered, confirmation_required) el pedido queda «Falta confirmar» con el mensaje, sin la firma, y se confirma como siempre.
// Solo `import type`: el archivo se carga tal cual con node --experimental-strip-types (sin alias ni extensiones).

import type { StoredDeviceSignature } from './deviceKeyRules';
import type { LocalOrder, LocalOrderDraft, LocalOrderState, LocalProblem, LocalSync } from './offlineSalesRules';
import type { WizardStep } from './salesOrderRules';

/** El tope de pedidos por envío del servidor (SalesOfflineRules.MaxOrdersPerPush). */
export const MAX_ORDERS_PER_PUSH = 20;
/** Reintentos en el momento (sin señal o error del servidor) antes de dejarlo para después, y sus esperas. */
export const IN_RUN_RETRY_DELAYS_MS = [1_000, 3_000] as const;
/** Espera antes del siguiente intento automático según los intentos fallidos (30 s, 1, 2, 5, 15 y 30 min). «Sincronizar» a mano no espera. */
export const BACKOFF_MS = [30_000, 60_000, 120_000, 300_000, 900_000, 1_800_000] as const;
/** Cada cuánto se vuelve a preguntar (en automático) por un pedido que espera autorización. */
export const REFRESH_AWAITING_MINUTES = 15;
/** Los enviados y descartados se quedan en «Pendientes de enviar» estos días (para consultarlos) y después se borran del teléfono. */
export const KEEP_DONE_DAYS = 7;
/** Tiempo de espera de un envío (20 pedidos con su solicitud y reserva pueden tardar). */
export const PUSH_TIMEOUT_MS = 120_000;

export type SyncMode = 'CHECK' | 'SUBMIT';
export type SyncTrigger = 'auto' | 'manual';

/** La confirmación del envío (una por envío, Lote 261). La contraseña vive solo en memoria mientras dura el envío: nunca se guarda. */
export interface PushAuth {
  authMethod: 'SESSION' | 'BIOMETRIC' | 'PASSWORD';
  password?: string;
  mfaCode?: string;
}

// ---------------------------------------------------------------- lo que devuelve el servidor (SalesOfflinePushResultDto; el serializador omite los null)

export interface PushProblem {
  code?: string | null;
  message?: string | null;
  field?: string | null;
  lineNo?: number | null;
  productPublicId?: string | null;
  ordered?: number | null;
  available?: number | null;
  oldPrice?: number | null;
  newPrice?: number | null;
  actions?: string[] | null;
}

export interface PushOrderState {
  publicId?: string | null;
  number?: string | null;
  status?: string | null;
  statusLabel?: string | null;
  total?: number | null;
  hasBackorder?: boolean;
  awaitingClientApproval?: boolean;
  awaitingAuthorization?: boolean;
  updatedAtUtc?: string | null;
}

export interface PushResult {
  clientOrderKey?: string | null;
  revision?: number | null;
  outcome?: string | null;
  order?: PushOrderState | null;
  problems?: PushProblem[] | null;
}

export interface PushResponse {
  serverTimeUtc?: string | null;
  results?: PushResult[] | null;
}

/** Un error del envío tal como lo deja axios (`error.response`): sin `status` = no hubo respuesta (sin señal, tiempo agotado). */
export interface HttpErrorLike {
  status?: number;
  data?: unknown;
}

// ---------------------------------------------------------------- motivos

/** Códigos que el teléfono conoce (cada uno con su título y su sugerencia en SALES_SYNC.PROBLEM.* / SALES_SYNC.HINT.*); otro código = 'other'. */
export const KNOWN_PROBLEMS = [
  'insufficient_stock', 'credit_exceeded', 'overdue_blocked', 'overdue_warning', 'price_changed', 'price_lowered', 'product_unavailable', 'client_inactive',
  'client_suspended', 'payment_not_allowed', 'signature_required', 'order_locked', 'edited_elsewhere', 'order_cancelled', 'key_conflict', 'forbidden', 'not_found',
  'conflict', 'validation', 'too_large',
  // 2026-12-30: el servidor no aceptó la firma del teléfono
  'device_signature_invalid', 'device_key_revoked', 'device_key_not_registered', 'confirmation_required',
] as const;
export type KnownProblem = (typeof KNOWN_PROBLEMS)[number];

/** Los motivos que solo informan (bajó un precio, aviso de vencido): no detienen el pedido (SalesOfflineRules.IsBlocking). */
export function isInfoProblem(code: string | null | undefined): boolean {
  return code === 'price_lowered' || code === 'overdue_warning';
}

export function problemKey(code: string | null | undefined): KnownProblem | 'other' {
  return (KNOWN_PROBLEMS as readonly string[]).includes(code ?? '') ? (code as KnownProblem) : 'other';
}

/** Las acciones de un motivo cuando el servidor no las manda (las mismas de SalesOfflineRules.ActionsFor). */
export function defaultActions(code: string | null | undefined): string[] {
  switch (code) {
    case 'insufficient_stock': return ['CHANGE_QUANTITY', 'REMOVE_PRODUCT', 'BACKORDER', 'RETRY'];
    case 'credit_exceeded': return ['CHANGE_QUANTITY', 'OVERRIDE_CREDIT', 'RETRY'];
    case 'overdue_blocked': return ['REQUEST_AUTHORIZATION', 'OVERRIDE_OVERDUE', 'RETRY'];
    case 'price_changed': return ['ACCEPT_PRICES', 'EDIT', 'DISCARD'];
    case 'product_unavailable': return ['REMOVE_PRODUCT'];
    case 'client_inactive': case 'client_suspended': case 'order_cancelled': case 'key_conflict': return ['DISCARD'];
    case 'payment_not_allowed': return ['CHANGE_PAYMENT'];
    case 'signature_required': return ['SIGN'];
    case 'order_locked': return ['VIEW_ORDER'];
    case 'edited_elsewhere': return ['USE_SERVER_VERSION', 'DISCARD'];
    case 'price_lowered': case 'overdue_warning': return [];
    case 'conflict': return ['RETRY'];
    case 'device_signature_invalid': case 'confirmation_required': return ['CONFIRM'];
    case 'device_key_revoked': case 'device_key_not_registered': return ['REGISTER_DEVICE', 'CONFIRM'];
    default: return ['EDIT'];
  }
}

/** Un motivo del servidor como se guarda en el teléfono (sin nulos raros; el mensaje tal cual, ya en el idioma de la persona). */
export function toLocalProblem(p: PushProblem): LocalProblem {
  const code = (p.code ?? '').trim() || 'validation';
  return {
    code,
    message: (p.message ?? '').trim(),
    field: p.field ?? null,
    lineNo: p.lineNo ?? null,
    productPublicId: p.productPublicId ?? null,
    ordered: p.ordered ?? null,
    available: p.available ?? null,
    oldPrice: p.oldPrice ?? null,
    newPrice: p.newPrice ?? null,
    actions: Array.isArray(p.actions) ? p.actions : defaultActions(code),
  };
}

// ---------------------------------------------------------------- estado efectivo, contadores, grupos

const syncOf = (o: LocalOrder): LocalSync => o.sync ?? {};

/** 2026-12-30: los motivos con que el servidor no acepta la firma del teléfono (copia de DEVICE_PROBLEMS de deviceKeyRules: aquí solo `import type`). */
const DEVICE_CODES = new Set(['device_signature_invalid', 'device_key_revoked', 'device_key_not_registered', 'confirmation_required']);
export function isDeviceProblemCode(code: string | null | undefined): boolean {
  return DEVICE_CODES.has(code ?? '');
}

/** 2026-12-30: la firma del teléfono del pedido si vale para su revisión actual (copia de validSignature de deviceKeyRules). */
export function signatureOf(o: LocalOrder): StoredDeviceSignature | null {
  const s = syncOf(o).deviceSignature ?? null;
  return s && s.revision === o.revision && !!s.deviceId && !!s.signature && !!s.signedAtUtc ? s : null;
}

/** El estado que cuenta: un pedido que se quedó «Enviando» (la app se cerró a medio envío) vale como el que tenía antes. */
export function effectiveState(o: LocalOrder): LocalOrderState {
  return o.state === 'SENDING' ? syncOf(o).prevState ?? 'PENDING' : o.state;
}

/** ¿Salió alguna vez del teléfono? (aunque no volviera la respuesta: el servidor puede tener su borrador). */
export function wasAttempted(o: LocalOrder): boolean {
  return syncOf(o).attempted === true || o.lastSentRevision != null || !!o.serverPublicId;
}

/** Lo que ve la tarjeta: el estado, o «Descartando» mientras falta avisar al servidor, o «Versión de la oficina» (D12). */
export type DisplayState = LocalOrderState | 'DISCARDING' | 'SERVER_VERSION';

export function displayState(o: LocalOrder): DisplayState {
  const s = syncOf(o);
  if (o.state === 'DISCARDED' && s.resolution === 'SERVER_VERSION') return 'SERVER_VERSION';
  if (s.discardRequested && o.state !== 'DISCARDED') return 'DISCARDING';
  return o.state;
}

/** Listo para enviar (con la confirmación): pendiente o ya revisado en el servidor y sin confirmar. */
export function isReady(o: LocalOrder): boolean {
  const st = effectiveState(o);
  return (st === 'PENDING' || st === 'NEEDS_CONFIRM') && !syncOf(o).discardRequested;
}

export interface SyncCounts {
  /** Sin enviar (lo que se perdería al borrar el teléfono): borrador, pendiente, enviando, falta confirmar, requiere atención. */
  unsent: number;
  attention: number;
  confirm: number;
  pending: number;
  sending: number;
  awaiting: number;
  sent: number;
  drafts: number;
  /** Listos para «Sincronizar» con la confirmación (pendientes y por confirmar). */
  ready: number;
  readyTotal: number;
  /** 2026-12-30: de los listos, los FIRMADOS por el teléfono (suben solos, sin confirmación) y los que no (piden la confirmación al sincronizar). */
  readySigned: number;
  readyUnsigned: number;
  readyUnsignedTotal: number;
}

export function syncCounts(orders: readonly LocalOrder[]): SyncCounts {
  const c: SyncCounts = { unsent: 0, attention: 0, confirm: 0, pending: 0, sending: 0, awaiting: 0, sent: 0, drafts: 0, ready: 0, readyTotal: 0, readySigned: 0, readyUnsigned: 0, readyUnsignedTotal: 0 };
  for (const o of orders) {
    const st = o.state;
    if (st === 'LOCAL_DRAFT' || st === 'PENDING' || st === 'SENDING' || st === 'NEEDS_CONFIRM' || st === 'NEEDS_ATTENTION') c.unsent++;
    if (st === 'NEEDS_ATTENTION') c.attention++;
    else if (st === 'NEEDS_CONFIRM') c.confirm++;
    else if (st === 'PENDING') c.pending++;
    else if (st === 'SENDING') c.sending++;
    else if (st === 'AWAITING_AUTH') c.awaiting++;
    else if (st === 'SENT') c.sent++;
    else if (st === 'LOCAL_DRAFT') c.drafts++;
    if (isReady(o)) {
      c.ready++;
      c.readyTotal += o.estimatedTotal;
      if (signatureOf(o)) c.readySigned++;
      else {
        c.readyUnsigned++;
        c.readyUnsignedTotal += o.estimatedTotal;
      }
    }
  }
  c.readyTotal = Math.round(c.readyTotal * 100) / 100;
  c.readyUnsignedTotal = Math.round(c.readyUnsignedTotal * 100) / 100;
  return c;
}

/** Secciones de «Pendientes de enviar», en este orden (las vacías no salen). */
export const PENDING_SECTIONS = ['NEEDS_ATTENTION', 'NEEDS_CONFIRM', 'PENDING', 'SENDING', 'LOCAL_DRAFT', 'AWAITING_AUTH', 'SENT', 'DISCARDED'] as const;
export type PendingSection = (typeof PENDING_SECTIONS)[number];

export function pendingSections(orders: readonly LocalOrder[]): { section: PendingSection; orders: LocalOrder[] }[] {
  const by = new Map<PendingSection, LocalOrder[]>();
  for (const o of orders) {
    const list = by.get(o.state) ?? [];
    list.push(o);
    by.set(o.state, list);
  }
  const when = (o: LocalOrder) => (o.capturedAt ? Date.parse(o.capturedAt) : o.createdAt) || o.createdAt;
  return PENDING_SECTIONS.filter((s) => (by.get(s) ?? []).length > 0).map((section) => ({
    section,
    // lo sin enviar en el orden en que se tomó (así se enviará); lo enviado y descartado, lo más reciente primero
    orders: [...(by.get(section) ?? [])].sort((a, b) => (section === 'SENT' || section === 'DISCARDED' ? b.updatedAt - a.updatedAt : when(a) - when(b))),
  }));
}

/** Enviados y descartados de hace más de KEEP_DONE_DAYS días: se borran del teléfono (las claves). */
export function prunable(orders: readonly LocalOrder[], now: number, days = KEEP_DONE_DAYS): string[] {
  return orders.filter((o) => (o.state === 'SENT' || o.state === 'DISCARDED') && now - o.updatedAt > days * 86_400_000).map((o) => o.key);
}

/** El aviso «Tienes N pedidos sin enviar» con su segunda línea: 'ATTENTION' (algunos requieren atención), 'CONFIRM' (confirma para enviarlos) o 'WAIT'. */
export function unsentHint(c: Pick<SyncCounts, 'attention' | 'confirm'>): 'ATTENTION' | 'CONFIRM' | 'WAIT' {
  return c.attention > 0 ? 'ATTENTION' : c.confirm > 0 ? 'CONFIRM' : 'WAIT';
}

// ---------------------------------------------------------------- qué se manda en una sincronización

export interface WorkItem {
  order: LocalOrder;
  discard: boolean;
}

export interface SyncWork {
  /** Van en modo CHECK (sin confirmación): descartes, pedidos por revisar y los que esperan autorización. */
  check: WorkItem[];
  /** Van en modo SUBMIT con la confirmación (solo si la hay). */
  submit: WorkItem[];
  /** 2026-12-30: van en modo SUBMIT con la firma del teléfono y SIN confirmación (solo cuando no hay confirmación: con ella van todos en `submit`). */
  signed: WorkItem[];
  /** Descartes que nunca salieron del teléfono: se cierran sin preguntar al servidor. */
  localDiscard: LocalOrder[];
}

const captureTime = (o: LocalOrder) => (o.capturedAt ? Date.parse(o.capturedAt) : NaN) || o.updatedAt;

/** ¿Ya toca otro intento automático? (los que no llegaron esperan su backoff). */
export function isDue(o: LocalOrder, now: number): boolean {
  return (syncOf(o).nextAttemptAt ?? 0) <= now;
}

/**
 * Qué se manda: los descartes pendientes; los listos (con confirmación → SUBMIT; sin ella → CHECK si el servidor no tiene esa revisión); los que esperan
 * autorización (CHECK: solo pregunta cómo van; en automático, cada 15 min). 2026-12-30: sin confirmación, los listos FIRMADOS por el teléfono van en SUBMIT
 * con su firma (`signed`). Los que requieren atención esperan al vendedor; los borradores locales no salen.
 * En automático se respeta el backoff; a mano («Sincronizar») no. Orden: como se tomaron (FIFO, como lo procesa el servidor).
 */
export function selectWork(orders: readonly LocalOrder[], o: { trigger: SyncTrigger; now: number; canSubmit: boolean }): SyncWork {
  const work: SyncWork = { check: [], submit: [], signed: [], localDiscard: [] };
  const sorted = [...orders].sort((a, b) => captureTime(a) - captureTime(b) || a.createdAt - b.createdAt);
  for (const order of sorted) {
    const s = syncOf(order);
    const st = effectiveState(order);
    if (st === 'SENT' || st === 'DISCARDED') continue;
    if (s.discardRequested) {
      if (!wasAttempted(order)) work.localDiscard.push(order);
      else if (o.trigger === 'manual' || isDue(order, o.now)) work.check.push({ order, discard: true });
      continue;
    }
    if (st === 'LOCAL_DRAFT' || st === 'NEEDS_ATTENTION') continue;
    if (o.trigger === 'auto' && !isDue(order, o.now)) continue;
    if (st === 'AWAITING_AUTH') {
      if (o.trigger === 'manual' || o.now - (s.checkedAt ?? 0) >= REFRESH_AWAITING_MINUTES * 60_000) work.check.push({ order, discard: false });
      continue;
    }
    if (o.canSubmit) work.submit.push({ order, discard: false });
    // 2026-12-30: firmado por el teléfono = se solicita sin pedir nada (aunque el servidor ya lo hubiera revisado en CHECK)
    else if (signatureOf(order)) work.signed.push({ order, discard: false });
    else if (st === 'PENDING' || order.lastSentRevision !== order.revision) work.check.push({ order, discard: false });
  }
  return work;
}

/** Partir en lotes de 1 a 20. */
export function chunk<T>(items: readonly T[], size = MAX_ORDERS_PER_PUSH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * La fecha de captura que viaja: nunca después de «ahora» en el reloj del SERVIDOR (estimado con la diferencia que se vio en la última respuesta), para que un
 * teléfono con el reloj adelantado no reciba «La fecha en que se tomó el pedido no puede ser futura.».
 */
export function clampCaptured(iso: string, now: number, serverOffsetMs: number): string {
  const t = Date.parse(iso);
  const limit = now + (Number.isFinite(serverOffsetMs) ? serverOffsetMs : 0);
  return Number.isFinite(t) && t > limit ? new Date(limit).toISOString() : iso;
}

/** La diferencia entre el reloj del servidor y el del teléfono (ms; 0 sin dato). */
export function serverOffset(serverTimeUtc: string | null | undefined, phoneNow: number): number {
  const t = Date.parse(serverTimeUtc ?? '');
  return Number.isFinite(t) ? t - phoneNow : 0;
}

export function backoffMs(attempts: number): number {
  const i = Math.max(0, Math.min(BACKOFF_MS.length - 1, attempts - 1));
  return BACKOFF_MS[i];
}

// ---------------------------------------------------------------- cambios de estado por el envío

/** «Enviando»: recuerda el estado anterior (si el envío no llega, vuelve a ese) y que ya salió del teléfono. */
export function markSending(o: LocalOrder): LocalOrder {
  return { ...o, state: 'SENDING', sync: { ...syncOf(o), prevState: effectiveState(o), attempted: true } };
}

/**
 * El envío no llegó (sin señal, error del servidor, respuesta sin ese pedido): vuelve a como estaba. `count` = cuenta como intento fallido (backoff); una
 * confirmación rechazada no es culpa del pedido y no cuenta.
 */
export function revertSending(o: LocalOrder, now: number, kind: 'NETWORK' | 'SERVER', count = true): LocalOrder {
  const s = syncOf(o);
  const attempts = count ? (s.attempts ?? 0) + 1 : s.attempts ?? 0;
  return {
    ...o,
    state: s.prevState ?? (o.state === 'SENDING' ? 'PENDING' : o.state),
    sync: { ...s, prevState: null, attempts, nextAttemptAt: count ? now + backoffMs(attempts) : s.nextAttemptAt ?? 0, lastError: count ? kind : s.lastError ?? null },
  };
}

/** El servidor rechazó ESTE pedido al validar el envío (400 en orders[i].…): «Requiere atención» con su mensaje; los demás se vuelven a mandar. */
export function rejectInBatch(o: LocalOrder, now: number, problem: LocalProblem): LocalOrder {
  return { ...o, state: 'NEEDS_ATTENTION', problems: [problem], updatedAt: now, sync: { ...syncOf(o), prevState: null, attempts: 0, nextAttemptAt: 0, lastError: null, discardRequested: false } };
}

/**
 * El resultado del servidor para un pedido. Lo que ya pasó en el servidor (solicitada, esperando autorización, descartada, cancelada) manda siempre; si el
 * vendedor editó el pedido mientras se enviaba (revisión mayor en el teléfono), un CHECKED o NEEDS_ATTENTION de la revisión vieja no cuenta: vuelve a pendiente
 * para mandar la nueva.
 */
export function mergeResult(o: LocalOrder, r: PushResult, now: number): LocalOrder {
  const s = syncOf(o);
  const ord = r.order ?? null;
  const rev = typeof r.revision === 'number' ? r.revision : o.revision;
  const problems = (r.problems ?? []).map(toLocalProblem);
  const base: LocalOrder = {
    ...o,
    serverPublicId: ord?.publicId ?? o.serverPublicId,
    number: ord?.number ?? o.number,
    serverUpdatedAtUtc: ord?.updatedAtUtc ?? o.serverUpdatedAtUtc,
    lastSentRevision: Math.max(rev, o.lastSentRevision ?? 0),
    updatedAt: now,
    sync: { ...s, prevState: null, attempts: 0, nextAttemptAt: 0, lastError: null, attempted: true, checkedAt: now, serverTotal: typeof ord?.total === 'number' ? ord.total : s.serverTotal ?? null },
  };
  // lo que ya quedó cerrado en el servidor no necesita la firma del teléfono
  const done = (state: LocalOrderState, list: LocalProblem[]): LocalOrder => ({ ...base, state, problems: list, sync: { ...base.sync, discardRequested: false, deviceSignature: null, deviceRejected: null } });
  const outcome = (r.outcome ?? '').trim().toUpperCase();
  const status = (ord?.status ?? '').toUpperCase();
  switch (outcome) {
    case 'ACCEPTED':
      return done('SENT', problems);
    case 'DISCARDED':
      return done('DISCARDED', []);
    case 'AWAITING_AUTHORIZATION':
      return { ...base, state: 'AWAITING_AUTH', problems };
    case 'CANCELLED':
      return s.discardRequested ? done('DISCARDED', []) : { ...base, state: 'NEEDS_ATTENTION', problems };
    default:
      break;
  }
  if (s.discardRequested && outcome === 'NEEDS_ATTENTION') {
    // no se pudo descartar: ya estaba solicitada (queda como enviada, con el porqué), era de otra persona o nunca se creó (se cierra en el teléfono)
    if (ord && status !== '' && status !== 'DRAFT' && status !== 'CANCELLED') return done('SENT', problems.map((p) => ({ ...p, actions: [] })));
    if (!ord || problems.some((p) => p.code === 'key_conflict')) return done('DISCARDED', []);
    return done('NEEDS_ATTENTION', problems);
  }
  if (rev < o.revision) return { ...base, state: 'PENDING', problems: [] };
  if (outcome === 'CHECKED') return { ...base, state: 'NEEDS_CONFIRM', problems };
  if (outcome === 'NEEDS_ATTENTION') {
    // 2026-12-30: el servidor no aceptó la firma del teléfono. La firma se borra (no se vuelve a mandar) y, si ese es el único motivo, el pedido queda «Falta
    // confirmar» con el mensaje: se envía con la confirmación de siempre (contraseña o huella) o se firma otra vez tras registrar el teléfono.
    const device = problems.find((p) => isDeviceProblemCode(p.code));
    if (device) {
      const sync: LocalSync = { ...base.sync, deviceSignature: null, deviceRejected: device.code };
      const onlyDevice = problems.every((p) => isDeviceProblemCode(p.code) || isInfoProblem(p.code));
      return { ...base, state: onlyDevice ? 'NEEDS_CONFIRM' : 'NEEDS_ATTENTION', problems, sync };
    }
    return { ...base, state: 'NEEDS_ATTENTION', problems: problems.length ? problems : [toLocalProblem({ code: 'validation' })] };
  }
  // un resultado que el teléfono no conoce: se queda como estaba y se vuelve a intentar
  return revertSending(o, now, 'SERVER');
}

// ---------------------------------------------------------------- errores del envío completo

export type BatchErrorKind =
  | 'NETWORK' | 'SERVER' | 'TOO_LARGE' | 'SESSION' | 'REAUTH' | 'FORBIDDEN' | 'AUTH_PASSWORD' | 'AUTH_MFA' | 'ORDER' | 'BATCH';

export interface BatchError {
  kind: BatchErrorKind;
  /** El mensaje exacto del servidor (ya en el idioma de la persona) o null. */
  message: string | null;
  /** ORDER: el pedido del envío que se rechazó y su campo. */
  index?: number;
  field?: string | null;
}

/** Clasifica el error de POST /sync/sales/orders (ProblemDetails: title, code, errors por campo). */
export function classifyPushError(err: HttpErrorLike | null | undefined): BatchError {
  const status = err?.status;
  if (typeof status !== 'number') return { kind: 'NETWORK', message: null };
  const data = (err?.data ?? {}) as { title?: unknown; detail?: unknown; code?: unknown; errors?: unknown };
  const errors = data.errors && typeof data.errors === 'object' ? (data.errors as Record<string, unknown>) : {};
  const entries = Object.entries(errors).map(([k, v]) => [k.replace(/^\$\./, ''), Array.isArray(v) ? (v.find((m) => typeof m === 'string' && m.trim() !== '') as string | undefined) : undefined] as const);
  const first = entries.find(([, m]) => !!m);
  const title = typeof data.title === 'string' && data.title.trim() ? data.title : typeof data.detail === 'string' ? data.detail : null;
  const message = first?.[1] ?? title ?? null;
  const code = typeof data.code === 'string' ? data.code : '';
  if (status >= 500 || status === 408 || status === 429) return { kind: 'SERVER', message };
  if (status === 413) return { kind: 'TOO_LARGE', message };
  if (status === 401) return { kind: 'SESSION', message };
  if (status === 403) return code === 'aal2_required' ? { kind: 'REAUTH', message: title ?? message } : { kind: 'FORBIDDEN', message: title ?? message };
  if (status === 400) {
    for (const [k, m] of entries) {
      const f = k.toLowerCase();
      if (f === 'password') return { kind: 'AUTH_PASSWORD', message: m ?? message, field: 'password' };
      if (f === 'mfacode') return { kind: 'AUTH_MFA', message: m ?? message, field: 'mfaCode' };
      if (f === 'authmethod') return { kind: 'REAUTH', message: m ?? message, field: 'authMethod' };
    }
    for (const [k, m] of entries) {
      const hit = /^orders\[(\d+)\]\.?(.*)$/i.exec(k);
      if (hit) return { kind: 'ORDER', message: m ?? message, index: Number(hit[1]), field: hit[2] || null };
    }
  }
  return { kind: 'BATCH', message };
}

/** Errores que no son culpa de un pedido: se detiene el envío de la compañía y los pedidos vuelven a como estaban (sin contar intento). */
export function isStopError(kind: BatchErrorKind): boolean {
  return kind === 'SESSION' || kind === 'REAUTH' || kind === 'FORBIDDEN' || kind === 'AUTH_PASSWORD' || kind === 'AUTH_MFA';
}

// ---------------------------------------------------------------- el motor de subida (dependencias inyectadas)

export interface SyncDeps {
  now(): number;
  sleep(ms: number): Promise<void>;
  /** POST /sync/sales/orders de la compañía (lanza el error de axios: se lee `response`). */
  push(tenantId: number, body: unknown): Promise<PushResponse>;
  /** Guarda el pedido en el teléfono. */
  save(order: LocalOrder): Promise<void>;
  /** SalesOfflineOrderRequest de un pedido (toPushOrder de offlineSalesRules). */
  toPush(order: LocalOrder): Record<string, unknown>;
  /** Avance: cuántos pedidos van de los que se mandan en este envío. */
  onProgress?(p: { mode: SyncMode; done: number; total: number }): void;
}

export interface TenantRunInput {
  tenantId: number;
  /** Los pedidos de la persona en esa compañía (todos; aquí se escogen los que se mandan). */
  orders: LocalOrder[];
  trigger: SyncTrigger;
  /** La confirmación para SUBMIT (null = solo CHECK). */
  auth: PushAuth | null;
  /** Diferencia del reloj del servidor con el del teléfono (ms). */
  serverOffsetMs?: number;
}

export interface TenantRunResult {
  /** Cuántos pedidos salieron (con respuesta del servidor). */
  pushed: number;
  sent: number;
  awaiting: number;
  confirm: number;
  attention: number;
  discarded: number;
  /** Cuántos se quedaron sin respuesta (volverán a intentarse). */
  notSent: number;
  /** Cuántos iban para SUBMIT (con la confirmación). */
  submitTried: number;
  /** El error que detuvo el envío (o el último que dejó pedidos sin mandar), o null. */
  error: BatchError | null;
  /** La hora del servidor de la última respuesta (para el desfase del reloj). */
  serverTimeUtc: string | null;
  /** 2026-12-30: los que se solicitaron SOLOS con la firma del teléfono en esta sincronización (para avisar «Pedido … enviado»). */
  signedSent?: { key: string; number: string | null; clientName: string }[];
  /** 2026-12-30: el servidor dijo que la llave de este teléfono ya no existe (revocada o sin registrar): el teléfono deja de firmar en esa compañía. */
  deviceKeyGone?: boolean;
}

/**
 * Sincroniza los pedidos de UNA compañía: cierra los descartes locales, manda los de CHECK y después los de SUBMIT (con la confirmación), en lotes de 1 a 20.
 * Cada lote: marca «Enviando», manda, y con la respuesta deja cada pedido en su estado. Nunca lanza: el error queda en el resultado.
 */
export async function runTenantSync(deps: SyncDeps, input: TenantRunInput): Promise<TenantRunResult> {
  const res: TenantRunResult = { pushed: 0, sent: 0, awaiting: 0, confirm: 0, attention: 0, discarded: 0, notSent: 0, submitTried: 0, error: null, serverTimeUtc: null };
  const work = selectWork(input.orders, { trigger: input.trigger, now: deps.now(), canSubmit: !!input.auth });
  const signedSent: NonNullable<TenantRunResult['signedSent']> = [];
  for (const o of work.localDiscard) {
    await deps.save({ ...o, state: 'DISCARDED', problems: [], updatedAt: deps.now(), sync: { ...syncOf(o), discardRequested: false } });
    res.discarded++;
  }
  res.submitTried = work.submit.length + work.signed.length;
  const total = work.check.length + work.submit.length + work.signed.length;
  let done = 0;
  const offset = input.serverOffsetMs ?? 0;

  const tally = (o: LocalOrder) => {
    if (o.state === 'SENT') res.sent++;
    else if (o.state === 'AWAITING_AUTH') res.awaiting++;
    else if (o.state === 'NEEDS_CONFIRM') res.confirm++;
    else if (o.state === 'NEEDS_ATTENTION') res.attention++;
    else if (o.state === 'DISCARDED') res.discarded++;
  };

  /** Manda un lote (ya marcado «Enviando»). Devuelve el error que obliga a parar (o null). */
  const sendList = async (mode: SyncMode, list: WorkItem[], bySignature = false): Promise<BatchError | null> => {
    let items = [...list];
    let retry = 0;
    while (items.length > 0) {
      const now = deps.now();
      const body = {
        mode,
        // con la firma del teléfono no viaja la confirmación (y con la confirmación no viaja la firma)
        ...(mode === 'SUBMIT' && input.auth && !bySignature ? { auth: input.auth } : {}),
        orders: items.map((w) => {
          const p = deps.toPush(w.order);
          const captured = typeof p.capturedAtUtc === 'string' ? clampCaptured(p.capturedAtUtc, now, offset) : p.capturedAtUtc;
          const sig = bySignature ? signatureOf(w.order) : null;
          return {
            ...p, capturedAtUtc: captured, ...(w.discard ? { discard: true } : {}),
            ...(sig ? { deviceSignature: { deviceId: sig.deviceId, signedAtUtc: sig.signedAtUtc, signature: sig.signature } } : {}),
          };
        }),
      };
      let resp: PushResponse;
      try {
        resp = await deps.push(input.tenantId, body);
      } catch (e) {
        const err = classifyPushError((e as { response?: HttpErrorLike } | null)?.response ?? null);
        if ((err.kind === 'NETWORK' || err.kind === 'SERVER') && retry < IN_RUN_RETRY_DELAYS_MS.length) {
          await deps.sleep(IN_RUN_RETRY_DELAYS_MS[retry]);
          retry++;
          continue;
        }
        if (err.kind === 'ORDER' && err.index != null && err.index >= 0 && err.index < items.length) {
          const bad = items[err.index];
          const rejected = rejectInBatch(bad.order, deps.now(), { code: 'validation', message: err.message ?? '', field: err.field ?? null, actions: ['EDIT'] });
          await deps.save(rejected);
          tally(rejected);
          res.pushed++;
          done++;
          items = items.filter((_, i) => i !== err.index);
          continue;
        }
        if (err.kind === 'TOO_LARGE') {
          if (items.length > 1) {
            const half = Math.ceil(items.length / 2);
            const a = await sendList(mode, items.slice(0, half), bySignature);
            if (a && (isStopError(a.kind) || a.kind === 'NETWORK')) {
              for (const w of items.slice(half)) await revert(w, a);
              return a;
            }
            return (await sendList(mode, items.slice(half), bySignature)) ?? a;
          }
          const rejected = rejectInBatch(items[0].order, deps.now(), { code: 'too_large', message: err.message ?? '', actions: ['EDIT'] });
          await deps.save(rejected);
          tally(rejected);
          res.pushed++;
          done++;
          return null;
        }
        if (err.kind === 'BATCH') {
          // el servidor rechazó el envío entero por algo que no es de un pedido: cada uno queda con el mensaje (y «Reintentar»)
          for (const w of items) {
            const rejected = rejectInBatch(w.order, deps.now(), { code: 'validation', message: err.message ?? '', actions: ['RETRY'] });
            await deps.save(rejected);
            tally(rejected);
          }
          done += items.length;
          return err;
        }
        for (const w of items) await revert(w, err);
        return err;
      }
      res.serverTimeUtc = resp?.serverTimeUtc ?? res.serverTimeUtc;
      const byKey = new Map<string, PushResult>();
      for (const r of resp?.results ?? []) if (r?.clientOrderKey) byKey.set(String(r.clientOrderKey).toLowerCase(), r);
      let missing = 0;
      for (const w of items) {
        const r = byKey.get(w.order.key.toLowerCase());
        if (!r) {
          missing++;
          await revert(w, { kind: 'SERVER', message: null });
          continue;
        }
        const merged = mergeResult(markSending(w.order), r, deps.now());
        await deps.save(merged);
        tally(merged);
        if (bySignature && (merged.state === 'SENT' || merged.state === 'AWAITING_AUTH')) signedSent.push({ key: merged.key, number: merged.number, clientName: merged.clientName });
        if (merged.sync?.deviceRejected === 'device_key_revoked' || merged.sync?.deviceRejected === 'device_key_not_registered') res.deviceKeyGone = true;
        res.pushed++;
      }
      done += items.length;
      deps.onProgress?.({ mode, done, total });
      return missing > 0 ? { kind: 'SERVER', message: null } : null;
    }
    return null;
  };

  const revert = async (w: WorkItem, err: BatchError) => {
    const kind = err.kind === 'NETWORK' ? 'NETWORK' : 'SERVER';
    const back = revertSending(markSending(w.order), deps.now(), kind, !isStopError(err.kind));
    await deps.save(back);
    res.notSent++;
  };

  const phase = async (mode: SyncMode, items: WorkItem[], bySignature = false): Promise<BatchError | null> => {
    let last: BatchError | null = null;
    const chunks = chunk(items);
    for (let i = 0; i < chunks.length; i++) {
      const list = chunks[i];
      for (const w of list) await deps.save(markSending(w.order));
      deps.onProgress?.({ mode, done, total });
      const err = await sendList(mode, list, bySignature);
      if (err) last = err;
      if (err && (err.kind === 'NETWORK' || err.kind === 'SERVER' || isStopError(err.kind))) {
        // sin señal / servidor caído / confirmación rechazada: los lotes que faltan ni se tocan (se quedan como estaban para el próximo intento)
        res.notSent += chunks.slice(i + 1).reduce((n, c) => n + c.length, 0);
        return err;
      }
    }
    return last;
  };

  const checkErr = await phase('CHECK', work.check);
  if (checkErr && (checkErr.kind === 'NETWORK' || isStopError(checkErr.kind))) {
    // sin señal o sin permiso no tiene caso seguir con SUBMIT (los listos ni se tocan: se quedan como estaban)
    res.notSent += work.submit.length + work.signed.length;
    res.error = checkErr;
    return res;
  }
  // 2026-12-30: los firmados por el teléfono, en SUBMIT sin confirmación (con confirmación `signed` viene vacío: van todos juntos en `submit`)
  const signedErr = work.signed.length > 0 ? await phase('SUBMIT', work.signed, true) : null;
  if (signedSent.length > 0) res.signedSent = signedSent;
  const submitErr = work.submit.length > 0 ? await phase('SUBMIT', work.submit) : null;
  res.error = submitErr ?? signedErr ?? checkErr;
  return res;
}

// ---------------------------------------------------------------- resolver un pedido en el teléfono

/** Lo que la hoja de resolución ofrece (con lo que necesita cada acción). */
export type ResolveAction =
  | { kind: 'RETRY' }
  | { kind: 'BACKORDER' }
  | { kind: 'ACCEPT_PRICES' }
  | { kind: 'OVERRIDE_CREDIT' }
  | { kind: 'OVERRIDE_OVERDUE' }
  | { kind: 'REQUEST_AUTHORIZATION'; note?: string }
  | { kind: 'REMOVE_PRODUCT'; productPublicId: string; sku: string }
  | { kind: 'SET_QUANTITY'; productPublicId: string; sku: string; quantity: number }
  | { kind: 'EDIT'; step: WizardStep }
  | { kind: 'DISCARD' }
  | { kind: 'USE_SERVER_VERSION' }
  | { kind: 'VIEW_ORDER' };

/** El paso del asistente donde se corrige un campo del servidor (lines[i]… → Productos, consignatario → Entrega, forma de pago → Cliente, firma → Autorización). */
export function stepForField(field: string | null | undefined): WizardStep {
  const f = (field ?? '').toLowerCase();
  if (f.startsWith('lines') || f.includes('product') || f.includes('quantity')) return 'PRODUCTS';
  if (f.includes('consignee') || f.includes('delivery') || f.includes('requireddate')) return 'DELIVERY';
  if (f.includes('payment') || f.includes('client') || f.includes('warehouse')) return 'CLIENT';
  return 'AUTHORIZATION';
}

/** Sin campo, el paso según el motivo (un precio o un producto se corrige en Productos; lo demás, en Autorización). */
export function stepForCode(code: string | null | undefined): WizardStep {
  switch (code) {
    case 'price_changed': case 'product_unavailable': case 'insufficient_stock': case 'credit_exceeded': return 'PRODUCTS';
    case 'payment_not_allowed': case 'client_inactive': case 'client_suspended': return 'CLIENT';
    default: return 'AUTHORIZATION';
  }
}

/** Motivos que NO se resuelven corrigiendo el pedido en el teléfono (la oficina lo cambió o lo canceló, es de otra persona o espera autorización): sin «Corregir». */
const NO_EDIT = new Set(['edited_elsewhere', 'order_cancelled', 'key_conflict', 'order_locked']);

/** ¿Se ofrece «Corregir el pedido» (abrir el asistente)? Solo si se puede editar y ningún motivo lo impide. */
export function canEditLocally(o: LocalOrder): boolean {
  const editable = o.state === 'NEEDS_ATTENTION' || o.state === 'NEEDS_CONFIRM' || o.state === 'PENDING' || o.state === 'LOCAL_DRAFT';
  return editable && !syncOf(o).discardRequested && !o.problems.some((p) => NO_EDIT.has(p.code));
}

const ACTION_ORDER: ResolveAction['kind'][] = [
  'SET_QUANTITY', 'REMOVE_PRODUCT', 'BACKORDER', 'ACCEPT_PRICES', 'REQUEST_AUTHORIZATION', 'OVERRIDE_CREDIT', 'OVERRIDE_OVERDUE', 'USE_SERVER_VERSION', 'EDIT', 'RETRY',
  'VIEW_ORDER', 'DISCARD',
];

const actionId = (a: ResolveAction) => `${a.kind}:${'productPublicId' in a ? a.productPublicId : ''}:${'step' in a ? a.step : ''}`;

/**
 * Las acciones que se ofrecen para los motivos de un pedido, según lo que manda el servidor (`actions`) y los permisos de la persona: «Dejar solo lo disponible»
 * y «Quitar» por producto, backorder, aceptar precios, pedir autorización, autorizar crédito o vencido (solo con el permiso), traer la versión de la oficina,
 * corregir en el paso que toca, reintentar, ver la orden y descartar. Sin repetir y en un orden fijo.
 */
export function resolveActions(o: LocalOrder, perms: { canOverrideCredit: boolean; canOverrideOverdue: boolean }): ResolveAction[] {
  const out: ResolveAction[] = [];
  const seen = new Set<string>();
  const add = (a: ResolveAction) => {
    const id = actionId(a);
    if (seen.has(id)) return;
    seen.add(id);
    out.push(a);
  };
  const cart = o.draft.wizard.cart;
  const skuOf = (id: string | null | undefined) => cart.find((l) => l.productPublicId === id)?.sku ?? '';
  for (const p of o.problems) {
    if (isInfoProblem(p.code)) continue;
    for (const raw of p.actions ?? defaultActions(p.code)) {
      switch (raw) {
        case 'CHANGE_QUANTITY': {
          const id = p.productPublicId ?? null;
          const inCart = !!id && cart.some((l) => l.productPublicId === id);
          if (inCart && typeof p.available === 'number' && p.available > 0 && (p.ordered == null || p.available < p.ordered)) {
            add({ kind: 'SET_QUANTITY', productPublicId: id as string, sku: skuOf(id), quantity: p.available });
          }
          add({ kind: 'EDIT', step: 'PRODUCTS' });
          break;
        }
        case 'REMOVE_PRODUCT': {
          const id = p.productPublicId ?? null;
          if (id && cart.length > 1 && cart.some((l) => l.productPublicId === id)) add({ kind: 'REMOVE_PRODUCT', productPublicId: id, sku: skuOf(id) });
          else add({ kind: 'EDIT', step: 'PRODUCTS' });
          break;
        }
        case 'BACKORDER': if (!o.draft.allowBackorder) add({ kind: 'BACKORDER' }); break;
        case 'ACCEPT_PRICES': add({ kind: 'ACCEPT_PRICES' }); break;
        case 'REQUEST_AUTHORIZATION': add({ kind: 'REQUEST_AUTHORIZATION' }); break;
        case 'OVERRIDE_CREDIT': if (perms.canOverrideCredit) add({ kind: 'OVERRIDE_CREDIT' }); break;
        case 'OVERRIDE_OVERDUE': if (perms.canOverrideOverdue) add({ kind: 'OVERRIDE_OVERDUE' }); break;
        case 'USE_SERVER_VERSION': if (o.serverPublicId) add({ kind: 'USE_SERVER_VERSION' }); break;
        case 'SIGN': add({ kind: 'EDIT', step: 'AUTHORIZATION' }); break;
        case 'CHANGE_PAYMENT': add({ kind: 'EDIT', step: 'CLIENT' }); break;
        case 'EDIT': add({ kind: 'EDIT', step: p.field ? stepForField(p.field) : stepForCode(p.code) }); break;
        case 'RETRY': add({ kind: 'RETRY' }); break;
        case 'VIEW_ORDER': if (o.serverPublicId) add({ kind: 'VIEW_ORDER' }); break;
        case 'DISCARD': add({ kind: 'DISCARD' }); break;
        default: break;
      }
    }
  }
  return out.sort((a, b) => ACTION_ORDER.indexOf(a.kind) - ACTION_ORDER.indexOf(b.kind));
}

/** El borrador con la corrección aplicada (null = la acción no cambia el contenido del pedido). */
export function resolvedDraft(o: LocalOrder, a: ResolveAction): LocalOrderDraft | null {
  const d = o.draft;
  const w = d.wizard;
  switch (a.kind) {
    case 'BACKORDER': return { ...d, allowBackorder: true };
    case 'ACCEPT_PRICES': return { ...d, acceptNewPrices: true };
    case 'OVERRIDE_CREDIT': return { ...d, overrideCredit: true };
    case 'OVERRIDE_OVERDUE': return { ...d, overrideOverdue: true };
    case 'REQUEST_AUTHORIZATION': return { ...d, requestAuthorization: { note: (a.note ?? '').trim().slice(0, 500) } };
    case 'REMOVE_PRODUCT': {
      const cart = w.cart.filter((l) => l.productPublicId !== a.productPublicId);
      return cart.length === 0 || cart.length === w.cart.length ? null : { ...d, wizard: { ...w, cart } };
    }
    case 'SET_QUANTITY': {
      if (!(a.quantity > 0)) return null;
      const cart = w.cart.map((l) => (l.productPublicId === a.productPublicId ? { ...l, quantity: String(a.quantity) } : l));
      return { ...d, wizard: { ...w, cart } };
    }
    default: return null;
  }
}

/**
 * Aplica una corrección que no necesita el asistente. `revise` = reviseLocalOrder con el total estimado recalculado (lo pone quien llama). Corregido o
 * «Reintentar» = «Pendiente de enviar» sin motivos y sin esperar el backoff (la sincronización lo vuelve a mandar). Descartar: si nunca salió del teléfono se
 * cierra aquí; si salió, queda «Descartando» hasta avisar al servidor (cancela el borrador propio, D15). «Usar la versión de la oficina» (D12): el pedido del
 * teléfono se cierra y se sigue con la orden del servidor.
 */
export function applyResolution(o: LocalOrder, a: ResolveAction, now: number, revise: (prev: LocalOrder, draft: LocalOrderDraft) => LocalOrder): LocalOrder | null {
  const s = syncOf(o);
  const fresh: LocalSync = { ...s, attempts: 0, nextAttemptAt: 0, lastError: null };
  if (a.kind === 'DISCARD') {
    if (o.state === 'SENT' || o.state === 'DISCARDED' || o.state === 'AWAITING_AUTH') return null;
    if (!wasAttempted(o)) return { ...o, state: 'DISCARDED', problems: [], updatedAt: now, sync: { ...fresh, discardRequested: false } };
    return { ...o, updatedAt: now, sync: { ...fresh, discardRequested: true } };
  }
  if (a.kind === 'USE_SERVER_VERSION') {
    if (!o.serverPublicId) return null;
    return { ...o, state: 'DISCARDED', updatedAt: now, sync: { ...fresh, discardRequested: false, resolution: 'SERVER_VERSION' } };
  }
  if (a.kind === 'EDIT' || a.kind === 'VIEW_ORDER') return null;
  if (o.state !== 'NEEDS_ATTENTION' && o.state !== 'NEEDS_CONFIRM' && o.state !== 'PENDING') return null;
  const draft = a.kind === 'RETRY' ? null : resolvedDraft(o, a);
  const next = draft ? revise(o, draft) : o;
  return { ...next, state: 'PENDING', problems: [], updatedAt: now, sync: { ...(next.sync ?? s), attempts: 0, nextAttemptAt: 0, lastError: null } };
}
