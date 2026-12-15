// 2026-12-15 (requerimiento 10 del plan de ventas y rutas + pendiente del 2026-12-11) — «Mis pedidos»: el vendedor cambia y borra SUS pedidos mientras no se hayan
// recolectado. Reglas puras (sin React ni red; las prueba scripts/test-own-orders.mjs). El servidor decide de verdad (GET own-options, POST own-delete y
// POST own-changes: solo el dueño, no recolectado, 403 / 409 / 422 con el motivo exacto); aquí solo se decide qué botones pintar y se arma el cuerpo del cambio.
// Sin sincronización nueva: sin señal los botones se apagan y la pantalla lo dice.

export type OwnDeleteAction = 'DISCARD' | 'CANCEL';
export type OwnModifyAction = 'EDIT_DRAFT' | 'MODIFY';
export type OwnLock = 'COLLECTED' | 'CANCELLED';

/** Lo que la lista sabe de cada orden (SalesOrderListItemDto). */
export interface OwnRowLike {
  status?: string | null;
  awaitingAuthorization?: boolean;
  hasPendingChange?: boolean;
}

export interface OwnRowActions {
  edit: OwnModifyAction | null;
  del: OwnDeleteAction | null;
  /** Por qué no se puede nada (la fila lo dice): COLLECTED = ya se recolectó; CANCELLED = ya está cancelada (no se dice nada más). */
  locked: OwnLock | null;
  /** Solicitada con un cambio esperando aprobación: no se edita hasta la decisión (sí se puede borrar). */
  pendingChange: boolean;
}

/**
 * Los botones de una fila de «Mis pedidos» (la lista ya trae solo los míos). Borrador: Editar (sigue en el pedido; no si espera autorización por vencido) y Borrar.
 * Solicitada: Cambiar (no si tiene un cambio por aprobar) y Borrar (= cancelar). Parcial o despachada: nada, «ya se recolectó». Cancelada: nada.
 */
export function ownRowActions(row: OwnRowLike): OwnRowActions {
  const s = (row.status ?? '').trim().toUpperCase();
  if (s === 'DRAFT') return { edit: row.awaitingAuthorization ? null : 'EDIT_DRAFT', del: 'DISCARD', locked: null, pendingChange: false };
  if (s === 'REQUESTED') return { edit: row.hasPendingChange ? null : 'MODIFY', del: 'CANCEL', locked: null, pendingChange: !!row.hasPendingChange };
  if (s === 'CANCELLED') return { edit: null, del: null, locked: 'CANCELLED', pendingChange: false };
  return { edit: null, del: null, locked: 'COLLECTED', pendingChange: false };
}

/** Las claves del texto de confirmación de «Borrar» (SALES_OWN.CONFIRM.<acción>.TITLE / BODY / YES). */
export function deleteConfirmKeys(action: OwnDeleteAction): { title: string; body: string; yes: string } {
  return { title: `SALES_OWN.CONFIRM.${action}.TITLE`, body: `SALES_OWN.CONFIRM.${action}.BODY`, yes: `SALES_OWN.CONFIRM.${action}.YES` };
}

/** Lo que dice la pantalla después de borrar: DELETED (borrador vacío borrado), DISCARDED (borrador cancelado) o CANCELLED (solicitada cancelada). */
export function deleteDoneKey(result: string | null | undefined): string {
  const r = (result ?? '').toUpperCase();
  return r === 'DELETED' || r === 'DISCARDED' || r === 'CANCELLED' ? `SALES_OWN.DONE.${r}` : 'SALES_OWN.DONE.CANCELLED';
}

// ---------------------------------------------------------------- cambiar una orden solicitada

/** Cómo autorizó el cliente el cambio (los códigos de la modificación); en la calle casi siempre es en persona. */
export const OWN_CHANNELS = ['IN_PERSON', 'PHONE', 'MESSAGE', 'EMAIL'] as const;
export type OwnChannel = (typeof OWN_CHANNELS)[number];

/** Una línea de GET own-options (SalesOwnLineDto). */
export interface OwnLineDto {
  lineId: number;
  lineNo?: number;
  sku?: string;
  name?: string;
  qtyOrdered: number;
  unitPrice?: number;
  isKit?: boolean;
  packQty?: number | null;
}

export interface OwnEditLine {
  lineId: number;
  sku: string;
  name: string;
  original: number;
  /** Lo que escribe el vendedor (texto: se valida al guardar). */
  quantity: string;
  removed: boolean;
  packQty: number | null;
  isKit: boolean;
  unitPrice: number;
}

/** Entrega: PICKUP = recogido; DELIVERY con el consignatario escogido. */
export interface OwnDelivery {
  mode: 'DELIVERY' | 'PICKUP';
  consigneePublicId: string | null;
}

export interface OwnEditForm {
  lines: OwnEditLine[];
  delivery: OwnDelivery;
  originalDelivery: OwnDelivery;
  who: string;
  channel: OwnChannel;
  reason: string;
}

const milli = (n: number) => Math.round(n * 1000);

export function parseQty(text: string): number | null {
  const t = (text ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d{1,3})?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Múltiplo del paquete (a 3 decimales, como SalesPackRules); sin paquete todo vale. */
export function isPackMultipleOwn(q: number, pack: number | null | undefined): boolean {
  if (!pack || pack <= 0) return true;
  const p = milli(pack);
  return p <= 0 || milli(q) % p === 0;
}

/** El siguiente valor del − / + (de paquete en paquete si se vende solo por paquete; nunca menos de 0 ni de un paquete al bajar). */
export function stepOwnQty(current: number, pack: number | null | undefined, delta: number): number {
  const p = pack && pack > 0 ? pack : 1;
  const k = current / p;
  const next = (delta > 0 ? Math.floor(k + 1e-9) + delta : Math.ceil(k - 1e-9) + delta) * p;
  return Math.max(p, milli(next) / 1000);
}

/** El formulario inicial: las líneas tal como están, la entrega de la orden, quién autorizó el pedido (si lo dijo) y «en persona». */
export function ownFormFrom(lines: readonly OwnLineDto[], order: { deliveryMode?: string | null; consigneePublicId?: string | null } | null | undefined, authorizedByName?: string | null): OwnEditForm {
  const mode = (order?.deliveryMode ?? '').toUpperCase() === 'PICKUP' || !order?.consigneePublicId ? 'PICKUP' : 'DELIVERY';
  const delivery: OwnDelivery = { mode, consigneePublicId: mode === 'DELIVERY' ? order?.consigneePublicId ?? null : null };
  return {
    lines: lines.map((l) => ({
      lineId: l.lineId, sku: l.sku ?? '', name: l.name ?? '', original: l.qtyOrdered, quantity: String(milli(l.qtyOrdered) / 1000), removed: false,
      packQty: l.packQty && l.packQty > 0 ? l.packQty : null, isKit: !!l.isKit, unitPrice: l.unitPrice ?? 0,
    })),
    delivery,
    originalDelivery: delivery,
    who: (authorizedByName ?? '').trim(),
    channel: 'IN_PERSON',
    reason: '',
  };
}

export type OwnIssue = 'nothing' | 'quantity' | 'pack' | 'kitWhole' | 'allRemoved' | 'consignee' | 'who' | 'reason';

/** Lo que falta o está mal, en el orden en que se muestra (vacío = se puede guardar). */
export function ownIssues(f: OwnEditForm): OwnIssue[] {
  const out: OwnIssue[] = [];
  let changed = deliveryChanged(f);
  for (const l of f.lines) {
    if (l.removed) { changed = true; continue; }
    const q = parseQty(l.quantity);
    if (q === null || q <= 0) { out.push('quantity'); continue; }
    if (l.isKit && Math.trunc(q) !== q) out.push('kitWhole');
    else if (!isPackMultipleOwn(q, l.packQty)) out.push('pack');
    if (milli(q) !== milli(l.original)) changed = true;
  }
  if (f.lines.length > 0 && f.lines.every((l) => l.removed)) out.push('allRemoved');
  if (f.delivery.mode === 'DELIVERY' && !f.delivery.consigneePublicId) out.push('consignee');
  if (!changed && out.length === 0) out.push('nothing');
  if (!f.who.trim()) out.push('who');
  if (!f.reason.trim()) out.push('reason');
  return [...new Set(out)];
}

export function deliveryChanged(f: OwnEditForm): boolean {
  return f.delivery.mode !== f.originalDelivery.mode || (f.delivery.mode === 'DELIVERY' && f.delivery.consigneePublicId !== f.originalDelivery.consigneePublicId);
}

/** El cuerpo de POST own-changes (SalesOrderChangeRequest): REMOVE / QTY por línea, TERMS si cambió la entrega, quién, cómo y el motivo. */
export function ownChangeBody(f: OwnEditForm, opts: { rowVersion?: string | null; allowBackorder?: boolean } = {}) {
  const ops: { kind: string; lineId?: number; quantity?: number }[] = [];
  for (const l of f.lines) {
    if (l.removed) { ops.push({ kind: 'REMOVE', lineId: l.lineId }); continue; }
    const q = parseQty(l.quantity);
    if (q !== null && milli(q) !== milli(l.original)) ops.push({ kind: 'QTY', lineId: l.lineId, quantity: q });
  }
  const terms = deliveryChanged(f)
    ? f.delivery.mode === 'PICKUP' ? { deliveryMode: 'PICKUP' } : { deliveryMode: 'DELIVERY', consigneePublicId: f.delivery.consigneePublicId ?? undefined }
    : undefined;
  if (terms) ops.push({ kind: 'TERMS' });
  return {
    ops,
    authorizedByName: f.who.trim(),
    authorizationChannel: f.channel,
    reason: f.reason.trim(),
    terms,
    rowVersion: opts.rowVersion ?? undefined,
    allowBackorder: opts.allowBackorder || undefined,
  };
}

/** Cómo terminó el cambio: shortage = falta inventario (se puede repetir dejando lo que falte en backorder); network = sin señal; other = el mensaje del servidor. */
export function ownOutcome(err: { network?: boolean; status?: number; code?: string } | null | undefined): 'shortage' | 'network' | 'other' {
  if (!err) return 'other';
  if (err.network) return 'network';
  if (err.code === 'insufficient_stock') return 'shortage';
  return 'other';
}

/** El total proyectado de las líneas (sin IVU ni envío: es una guía; el servidor recalcula). */
export function ownLinesTotal(f: OwnEditForm): number {
  return f.lines.reduce((s, l) => {
    if (l.removed) return s;
    const q = parseQty(l.quantity) ?? 0;
    return s + Math.round(q * l.unitPrice * 100) / 100;
  }, 0);
}
