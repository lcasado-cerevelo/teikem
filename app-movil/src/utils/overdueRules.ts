// Lote 257 — facturas VENCIDAS del cliente en «Nuevo pedido» (reglas puras, sin React; las prueba scripts/test-overdue.mjs con node).
// El servidor decide todo (ReceivableRules.Decide / SalesOrderService.RequestAsync): aquí solo se traduce su respuesta a lo que se pinta.
//  - Al escoger el cliente: GET /clients/{publicId}/receivable → guard.decision NONE | WARN | BLOCK (se acepta también «OK» como NONE). BLOCK = chip rojo,
//    WARN = chip ámbar (no detiene), NONE = nada. Si el último reporte de cobros está desactualizado (stale) nunca bloquea: el servidor responde WARN y se avisa.
//  - Al enviar: 422 overdue_blocked con title = el mensaje exacto («El cliente tiene {monto} vencido (la factura más vieja lleva {n} días).», traducido por el
//    servidor) y errors {overdue: ["1234.56"], oldestDays: ["45"]}. Con orders.overdue_override se ofrece «Autorizar y solicitar» (reenvía overrideOverdue = true);
//    sin él, el mensaje y, desde el Lote 258, «Pedir autorización» (utils/authRequestRules.ts).
//  - La respuesta de enviar trae overdue {decision WARN, o BLOCK con overridden} para la pantalla final.

export const OVERDUE_OVERRIDE_PERMISSION = 'orders.overdue_override';

export type OverdueDecision = 'NONE' | 'WARN' | 'BLOCK';

/** NONE | WARN | BLOCK desde el texto del servidor (mayúsculas o no); «OK», vacío o desconocido = NONE. */
export function normalizeDecision(d: string | null | undefined): OverdueDecision {
  const v = (d ?? '').trim().toUpperCase();
  return v === 'BLOCK' ? 'BLOCK' : v === 'WARN' ? 'WARN' : 'NONE';
}

/** Lo que el asistente usa de ClientReceivableDto (web-app/openapi.json). */
export interface ClientReceivableLike {
  snapshot?: { hasData?: boolean; cutoffDate?: string | null; ageDays?: number | null; stale?: boolean } | null;
  overdue?: number;
  oldestOverdueDays?: number | null;
  guard?: {
    effectiveMode?: string | null;
    overdueCounted?: number;
    oldestOverdueDays?: number | null;
    stale?: boolean;
    decision?: string | null;
    message?: string | null;
    canOverride?: boolean;
  } | null;
}

/** Explicación corta debajo del chip (clave de SALES_ORDER.OVERDUE.EXPLAIN_*). */
export type OverdueExplain = 'BLOCK_CAN_AUTHORIZE' | 'BLOCK' | 'WARN' | 'STALE';

export interface OverdueChipView {
  /** block = rojo (la orden se detendrá al enviarla), warn = ámbar (solo avisa). */
  tone: 'block' | 'warn';
  /** El vencido que cuenta para el bloqueo (con gracia, menos créditos). */
  amount: number;
  /** Días de la factura vencida más vieja (null si el servidor no los manda). */
  oldestDays: number | null;
  /** El último reporte de cobros es más viejo de lo permitido: no bloquea, solo avisa. */
  stale: boolean;
  /** «Cobros al …» (AAAA-MM-DD) del último reporte confirmado. */
  cutoffDate: string | null;
  explain: OverdueExplain;
}

/**
 * El chip del cliente escogido: null si no hay nada que mostrar (sin respuesta, sin reporte confirmado, decisión NONE o sin monto que cuente).
 * `canAuthorize` = la persona tiene orders.overdue_override en la compañía (el guard también lo trae: cualquiera de los dos basta).
 */
export function overdueChip(r: ClientReceivableLike | null | undefined, canAuthorize = false): OverdueChipView | null {
  if (!r || !r.guard) return null;
  if (r.snapshot && r.snapshot.hasData === false) return null;
  const decision = normalizeDecision(r.guard.decision);
  if (decision === 'NONE') return null;
  const amount = round2(r.guard.overdueCounted ?? r.overdue ?? 0);
  if (!(amount > 0)) return null;
  const stale = !!(r.guard.stale ?? r.snapshot?.stale);
  const oldest = r.guard.oldestOverdueDays ?? r.oldestOverdueDays ?? null;
  // con el dato desactualizado el servidor nunca bloquea; si llegara BLOCK igual, se respeta lo que dice
  const tone = decision === 'BLOCK' ? 'block' : 'warn';
  const explain: OverdueExplain =
    tone === 'block' ? (canAuthorize || !!r.guard.canOverride ? 'BLOCK_CAN_AUTHORIZE' : 'BLOCK') : stale ? 'STALE' : 'WARN';
  return { tone, amount, oldestDays: typeof oldest === 'number' && oldest >= 0 ? oldest : null, stale, cutoffDate: r.snapshot?.cutoffDate ?? null, explain };
}

/** Lo que trae el error del API ya simplificado (toApiError de salesOrderRules). */
export interface OverdueErrorLike {
  status?: number;
  code?: string;
  title?: string;
  errors?: Record<string, string[]>;
}

export interface OverdueBlock {
  /** El mensaje exacto del servidor (ya en el idioma de la sesión); null si no vino (la pantalla lo arma con monto y días). */
  message: string | null;
  amount: number | null;
  oldestDays: number | null;
}

/** ¿Es el 422 overdue_blocked? Devuelve el mensaje, el monto y los días; null si es otro error. */
export function overdueBlockFrom(err: OverdueErrorLike | null | undefined): OverdueBlock | null {
  if (!err || err.code !== 'overdue_blocked') return null;
  const first = (k: string) => {
    const hit = Object.entries(err.errors ?? {}).find(([name]) => name.replace(/^\$\./, '').toLowerCase() === k.toLowerCase());
    return hit?.[1]?.find((v) => typeof v === 'string' && v.trim() !== '') ?? null;
  };
  const amount = parseAmount(first('overdue'));
  const days = parseAmount(first('oldestDays'));
  const message = typeof err.title === 'string' && err.title.trim() ? err.title.trim() : null;
  return { message, amount, oldestDays: days === null ? null : Math.max(0, Math.round(days)) };
}

/**
 * Qué ofrece el aviso del bloqueo:
 *  - AUTHORIZE: la persona tiene orders.overdue_override y todavía no autorizó en este envío → botón «Autorizar y solicitar» (con confirmación).
 *  - NONE: sin el permiso (o ya autorizó y el servidor lo volvió a detener) → solo el mensaje; el Lote 258 agrega «Pedir autorización» en el mismo lugar.
 */
export function overdueBlockedAction(perms: readonly string[] | null | undefined, alreadyAuthorized: boolean): 'AUTHORIZE' | 'NONE' {
  if (alreadyAuthorized) return 'NONE';
  return (perms ?? []).includes(OVERDUE_OVERRIDE_PERMISSION) ? 'AUTHORIZE' : 'NONE';
}

/** La respuesta de enviar: overdue WARN (salió con el aviso) u OVERRIDDEN (se autorizó el vencido); null = nada que decir. */
export function doneOverdueNote(o: { decision?: string | null; overridden?: boolean } | null | undefined): 'WARN' | 'OVERRIDDEN' | null {
  if (!o) return null;
  if (o.overridden) return 'OVERRIDDEN';
  return normalizeDecision(o.decision) === 'WARN' ? 'WARN' : null;
}

/** «1234.56», «1,234.56» o «$1,234.56» → 1234.56; vacío o no numérico → null. */
export function parseAmount(text: string | null | undefined): number | null {
  if (text == null) return null;
  const v = String(text).replace(/[$,\s]/g, '');
  if (v === '' || !/^-?\d+(\.\d+)?$/.test(v)) return null;
  return round2(Number(v));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
