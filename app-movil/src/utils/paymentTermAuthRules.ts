// 2026-12-15 (requerimiento 2 del plan de ventas y rutas, «Cambio de término de pago y autorización») — reglas puras de la app del vendedor (sin React; las prueba
// scripts/test-paymentterm.mjs con node). El servidor decide todo: si el vendedor (con «Cambiar términos de pago») envía un pedido con un término distinto del cliente
// y no puede aprobarlo él mismo, la orden queda SOLICITADA (sigue su curso) pero con una solicitud PAYMENT_TERM pendiente: no se despacha ni se factura hasta que se
// apruebe. Aquí solo se traduce su respuesta a lo que se pinta:
//  - la orden (SalesOrderDto) trae awaitingPaymentTermAuthorization y paymentTermAuthorization {status, requestedPaymentLabel, clientPaymentLabel, …};
//  - la lista trae awaitingPaymentTermAuthorization y GET /sales-orders/authorizations?mine=true da la solicitud (kind PAYMENT_TERM) con el término pedido;
//  - PENDING = chip ámbar «Pendiente de autorización del cambio de término»; REJECTED = rojo, con el motivo y que volvió al término del cliente; APPROVED = verde;
//    EXPIRED = ámbar «sin respuesta» (también volvió al del cliente); WITHDRAWN no dice nada.

import type { ExpiryView } from './authRequestRules';

// (copias mínimas de authRequestRules: los scripts de node solo admiten imports de tipos entre estos archivos)
function normalizeAuthStatus(s: string | null | undefined): 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'WITHDRAWN' | null {
  const v = (s ?? '').trim().toUpperCase();
  return v === 'PENDING' || v === 'APPROVED' || v === 'REJECTED' || v === 'EXPIRED' || v === 'WITHDRAWN' ? v : null;
}

function parseUtc(s: string | null | undefined): number | null {
  if (!s || typeof s !== 'string') return null;
  const v = s.trim();
  const ms = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`);
  return Number.isNaN(ms) ? null : ms;
}

function expiryView(expiresAtUtc: string | null | undefined, nowMs: number): ExpiryView | null {
  const at = parseUtc(expiresAtUtc);
  if (at === null) return null;
  const ms = at - nowMs;
  if (ms <= 0) return { kind: 'ANY_MOMENT' };
  if (ms < 3_600_000) return { kind: 'UNDER_HOUR' };
  return { kind: 'HOURS', hours: Math.ceil(ms / 3_600_000) };
}

export const KIND_PAYMENT_TERM = 'PAYMENT_TERM';

/** ¿La solicitud es la del cambio de término de pago? (sin clase = la del vencido, la de siempre). */
export function isPaymentTermKind(kind: string | null | undefined): boolean {
  return (kind ?? '').trim().toUpperCase() === KIND_PAYMENT_TERM;
}

/** Lo que se usa de una solicitud del cambio de término (la de la orden o la de GET …/authorizations?mine=true). */
export interface TermStateLike {
  kind?: string | null;
  status?: string | null;
  expiresAtUtc?: string | null;
  requestedAtUtc?: string | null;
  requestNote?: string | null;
  decisionNote?: string | null;
  decidedByName?: string | null;
  requestedPaymentLabel?: string | null;
  clientPaymentLabel?: string | null;
  paymentTerm?: string | null;
  paymentMethod?: string | null;
}

export interface OrderTermLike {
  awaitingPaymentTermAuthorization?: boolean;
  paymentTermAuthorization?: TermStateLike | null;
}

export type TermView =
  | { status: 'PENDING'; term: string; client: string; note: string | null; expiry: ExpiryView | null }
  | { status: 'REJECTED'; term: string; client: string; reason: string | null; decidedBy: string | null }
  | { status: 'APPROVED'; term: string; decidedBy: string | null }
  | { status: 'EXPIRED'; term: string; client: string };

const clean = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * El estado del cambio de término de una orden (la orden y, si la hay, la solicitud más reciente de esa clase): PENDING si la orden lo dice o la solicitud está
 * pendiente; REJECTED / APPROVED / EXPIRED según la última solicitud; null sin solicitud o retirada. La solicitud de la orden (recién leída) manda sobre la de la lista.
 */
export function paymentTermView(order: OrderTermLike | null | undefined, nowMs: number, req?: TermStateLike | null): TermView | null {
  if (!order) return null;
  const a = order.paymentTermAuthorization ?? req ?? null;
  const st = normalizeAuthStatus(a?.status);
  const term = clean(a?.requestedPaymentLabel) ?? clean(a?.paymentTerm) ?? clean(a?.paymentMethod) ?? '—';
  const client = clean(a?.clientPaymentLabel) ?? '—';
  if (order.awaitingPaymentTermAuthorization || st === 'PENDING')
    return { status: 'PENDING', term, client, note: clean(a?.requestNote), expiry: st === 'PENDING' ? expiryView(a?.expiresAtUtc, nowMs) : null };
  if (st === 'REJECTED') return { status: 'REJECTED', term, client, reason: clean(a?.decisionNote), decidedBy: clean(a?.decidedByName) };
  if (st === 'APPROVED') return { status: 'APPROVED', term, decidedBy: clean(a?.decidedByName) };
  if (st === 'EXPIRED') return { status: 'EXPIRED', term, client };
  return null;
}

/** Las solicitudes del cambio de término de la persona por orden: la más reciente de cada orden (por requestedAtUtc); las del vencido no entran. */
export function latestTermByOrder<T extends TermStateLike & { orderPublicId?: string | null }>(items: readonly T[] | null | undefined): Map<string, T> {
  const out = new Map<string, T>();
  for (const it of items ?? []) {
    const id = it.orderPublicId;
    if (!id || !isPaymentTermKind(it.kind)) continue;
    const prev = out.get(id);
    if (!prev || (parseUtc(it.requestedAtUtc) ?? 0) > (parseUtc(prev.requestedAtUtc) ?? 0)) out.set(id, it);
  }
  return out;
}

/** El término pedido del pedido recién enviado que quedó pendiente (para «Se pidió autorización para cambiar el término de pago a …»); null si no quedó pendiente. */
export function submittedTermNotice(order: OrderTermLike | null | undefined): string | null {
  if (!order?.awaitingPaymentTermAuthorization) return null;
  const a = order.paymentTermAuthorization;
  return clean(a?.requestedPaymentLabel) ?? clean(a?.paymentTerm) ?? clean(a?.paymentMethod) ?? '—';
}

/** Al escoger una forma distinta de la del cliente sin poder aprobarla, se avisa que al enviar quedará pendiente de aprobación. */
export function needsApprovalNotice(looserSelected: boolean, canApprove: boolean): boolean {
  return looserSelected && !canApprove;
}
