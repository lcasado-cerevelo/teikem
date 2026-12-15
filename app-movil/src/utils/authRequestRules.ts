// Lote 258 — «Pedir autorización» de un pedido cuyo cliente tiene facturas VENCIDAS (reglas puras, sin React; las prueba scripts/test-authrequest.mjs con node).
// El servidor decide todo (SalesAuthorizationService / SalesOrderService.RequestAsync): aquí solo se traduce su respuesta a lo que se pinta.
//  - Al enviar: el 422 overdue_blocked agrega en `errors` canRequestAuthorization («true» | «false»), pendingRequestId (la solicitud pendiente de la orden),
//    activeAuthorization (la promesa de pago vigente del cliente que no alcanza para este pedido) con activeAuthorizationValidUntil (AAAA-MM-DD) y
//    activeAuthorizationRemaining (lo que le queda). Quien NO tiene orders.overdue_override ve «Pedir autorización» (con nota opcional); si ya hay una pendiente,
//    «Ya hay una solicitud pendiente para esta orden». Autorizar desde la app queda fuera (lo hace la web).
//  - La orden (SalesOrderDto) trae awaitingAuthorization y authorization {status, expiresAtUtc, decisionNote, decidedByName}; la lista trae awaitingAuthorization y
//    GET /sales-orders/authorizations?mine=true da la caducidad y el motivo por orden. PENDING = chip «Pendiente de autorización» con «Vence en N h» y la orden no se
//    edita (se puede retirar la solicitud); REJECTED = el motivo; EXPIRED = «Venció»; las dos vuelven a borrador editable. APPROVED / WITHDRAWN no dicen nada.

import type { OverdueErrorLike } from './overdueRules';

export const AUTH_NOTE_MAX = 500;

export type AuthStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'WITHDRAWN';

/** El estado de la solicitud desde el texto del servidor (mayúsculas o no); vacío o desconocido = null. */
export function normalizeAuthStatus(s: string | null | undefined): AuthStatus | null {
  const v = (s ?? '').trim().toUpperCase();
  return v === 'PENDING' || v === 'APPROVED' || v === 'REJECTED' || v === 'EXPIRED' || v === 'WITHDRAWN' ? v : null;
}

// ---------------------------------------------------------------- el 422 overdue_blocked

export interface ActivePromise {
  /** PublicId de la promesa de pago vigente. */
  id: string;
  /** Hasta qué fecha (AAAA-MM-DD); null si no vino. */
  validUntil: string | null;
  /** Lo que le queda (null si no vino: otra orden la consumió mientras tanto). */
  remaining: number | null;
}

export interface AuthBlockExtras {
  /** El servidor permite pedir autorización para esta orden. */
  canRequest: boolean;
  /** La orden ya tiene una solicitud pendiente. */
  pendingRequestId: string | null;
  /** La promesa de pago vigente del cliente que no alcanza para este pedido. */
  activePromise: ActivePromise | null;
}

/** Lo que agrega el Lote 258 al 422 overdue_blocked; null si es otro error. Sin los campos nuevos (servidor anterior) = no se puede pedir. */
export function authBlockExtras(err: OverdueErrorLike | null | undefined): AuthBlockExtras | null {
  if (!err || err.code !== 'overdue_blocked') return null;
  const first = (k: string) => {
    const hit = Object.entries(err.errors ?? {}).find(([name]) => name.replace(/^\$\./, '').toLowerCase() === k.toLowerCase());
    const v = hit?.[1]?.find((x) => typeof x === 'string' && x.trim() !== '');
    return v ? v.trim() : null;
  };
  const pending = first('pendingRequestId');
  const promiseId = first('activeAuthorization');
  const until = first('activeAuthorizationValidUntil');
  return {
    canRequest: (first('canRequestAuthorization') ?? '').toLowerCase() === 'true' && !pending,
    pendingRequestId: pending,
    activePromise: promiseId
      ? { id: promiseId, validUntil: until && /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : null, remaining: amountOf(first('activeAuthorizationRemaining')) }
      : null,
  };
}

/**
 * Qué se ofrece en el aviso del bloqueo a quien NO va a autorizar:
 *  - PENDING: la orden ya tiene una solicitud pendiente → solo el aviso (nadie, ni quien autoriza, la solicita por aquí: se decide en la cola de la web).
 *  - AUTHORIZE: la persona tiene orders.overdue_override (se autoriza a sí misma, Lote 257) → no se ofrece pedir.
 *  - REQUEST: «Pedir autorización».
 *  - NONE: el servidor no lo permite (o es un servidor anterior al Lote 258) → solo el mensaje.
 */
export function blockedOffer(extras: AuthBlockExtras | null | undefined, canAuthorize: boolean): 'PENDING' | 'AUTHORIZE' | 'REQUEST' | 'NONE' {
  if (extras?.pendingRequestId) return 'PENDING';
  if (canAuthorize) return 'AUTHORIZE';
  return extras?.canRequest ? 'REQUEST' : 'NONE';
}

/** La nota para quien autoriza: opcional, hasta 500 caracteres (los mismos del servidor). */
export function authNoteError(note: string): 'TOO_LONG' | null {
  return note.trim().length > AUTH_NOTE_MAX ? 'TOO_LONG' : null;
}

/** El cuerpo de POST /sales-orders/{id}/request-authorization: la nota recortada, o nada si va vacía. */
export function authRequestBody(note: string): { note?: string } {
  const v = note.trim();
  return v ? { note: v } : {};
}

// ---------------------------------------------------------------- caducidad

export type ExpiryView = { kind: 'HOURS'; hours: number } | { kind: 'UNDER_HOUR' } | { kind: 'ANY_MOMENT' };

/** «Vence en N h» (horas redondeadas hacia arriba), «menos de 1 h» o, si ya pasó la hora y el trabajo programado aún no la marcó, «en cualquier momento». */
export function expiryView(expiresAtUtc: string | null | undefined, nowMs: number): ExpiryView | null {
  const at = parseUtc(expiresAtUtc);
  if (at === null) return null;
  const ms = at - nowMs;
  if (ms <= 0) return { kind: 'ANY_MOMENT' };
  if (ms < 3_600_000) return { kind: 'UNDER_HOUR' };
  return { kind: 'HOURS', hours: Math.ceil(ms / 3_600_000) };
}

/** Fecha del servidor en UTC (con o sin «Z»: el API manda DateTime UTC) → milisegundos; inválida = null. */
export function parseUtc(s: string | null | undefined): number | null {
  if (!s || typeof s !== 'string') return null;
  const v = s.trim();
  const withZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`;
  const ms = Date.parse(withZone);
  return Number.isNaN(ms) ? null : ms;
}

// ---------------------------------------------------------------- lo que se pinta en la lista, en el detalle y al retomar

export type AuthView =
  | { status: 'PENDING'; expiry: ExpiryView | null; note: string | null; canWithdraw: boolean }
  | { status: 'REJECTED'; reason: string | null; decidedBy: string | null }
  | { status: 'EXPIRED' };

/** Lo que se usa de una solicitud (la de la orden o la de GET …/authorizations?mine=true). */
export interface AuthStateLike {
  status?: string | null;
  expiresAtUtc?: string | null;
  requestedAtUtc?: string | null;
  requestNote?: string | null;
  decisionNote?: string | null;
  decidedByName?: string | null;
  canWithdraw?: boolean;
  /** 2026-12-15: OVERDUE (por omisión) | PAYMENT_TERM (el cambio de término: lo pinta paymentTermAuthRules, no esto). */
  kind?: string | null;
}

export interface OrderAuthLike {
  status?: string | null;
  awaitingAuthorization?: boolean;
  authorization?: AuthStateLike | null;
}

const isDraft = (status: string | null | undefined) => (status ?? '').trim().toUpperCase() === 'DRAFT';
const clean = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * El estado de la autorización de una orden (la orden y, si la hay, su solicitud más reciente):
 *  - PENDING si awaitingAuthorization (o la solicitud está PENDING) y la orden sigue en borrador;
 *  - REJECTED / EXPIRED solo mientras la orden siga en borrador (si ya se solicitó o canceló, no importa);
 *  - null en lo demás (APPROVED, WITHDRAWN, sin solicitud).
 * `canWithdraw` sale de la solicitud si la trae; si no, quien ve su propia orden pendiente puede retirarla (el servidor lo vuelve a revisar).
 */
export function orderAuthView(order: OrderAuthLike | null | undefined, nowMs: number, req?: AuthStateLike | null): AuthView | null {
  if (!order || !isDraft(order.status)) return null;
  const a = req ?? order.authorization ?? null;
  const st = normalizeAuthStatus(a?.status);
  if (order.awaitingAuthorization || st === 'PENDING') {
    const live = st === 'PENDING' ? a : null;
    return { status: 'PENDING', expiry: expiryView(live?.expiresAtUtc, nowMs), note: clean(live?.requestNote), canWithdraw: live?.canWithdraw ?? true };
  }
  if (st === 'REJECTED') return { status: 'REJECTED', reason: clean(a?.decisionNote), decidedBy: clean(a?.decidedByName) };
  if (st === 'EXPIRED') return { status: 'EXPIRED' };
  return null;
}

/** Las solicitudes de la persona por orden: la más reciente de cada orden (por requestedAtUtc). 2026-12-15: solo las del vencido (las del término van aparte). */
export function latestByOrder<T extends AuthStateLike & { orderPublicId?: string | null }>(items: readonly T[] | null | undefined): Map<string, T> {
  const out = new Map<string, T>();
  for (const it of items ?? []) {
    const id = it.orderPublicId;
    if (!id || (it.kind ?? '').trim().toUpperCase() === 'PAYMENT_TERM') continue;
    const prev = out.get(id);
    if (!prev || (parseUtc(it.requestedAtUtc) ?? 0) > (parseUtc(prev.requestedAtUtc) ?? 0)) out.set(id, it);
  }
  return out;
}

/**
 * Un renglón de «Mis pedidos»: con la solicitud pendiente se abre el DETALLE (no el pedido: no se edita); un borrador sin solicitud pendiente (también uno
 * rechazado o vencido) se sigue en el pedido; lo demás solo se mira.
 */
export function rowOpens(row: { status?: string | null; awaitingAuthorization?: boolean }): 'WIZARD' | 'DETAIL' {
  return isDraft(row.status) && !row.awaitingAuthorization ? 'WIZARD' : 'DETAIL';
}

/** «Hasta el 2026-12-15; le quedan $X»: la promesa de pago vigente del cliente que no alcanza para el pedido (claves de SALES_AUTH.PROMISE_*). */
export function promiseKey(p: ActivePromise): 'PROMISE_FULL' | 'PROMISE_NO_REMAINING' | 'PROMISE_NO_DATE' {
  if (!p.validUntil) return 'PROMISE_NO_DATE';
  return p.remaining === null ? 'PROMISE_NO_REMAINING' : 'PROMISE_FULL';
}

/** «1234.56», «1,234.56» o «$1,234.56» → 1234.56; vacío o no numérico → null. */
function amountOf(text: string | null): number | null {
  if (text == null) return null;
  const v = text.replace(/[$,\s]/g, '');
  if (v === '' || !/^-?\d+(\.\d+)?$/.test(v)) return null;
  return Math.round(Number(v) * 100) / 100;
}
