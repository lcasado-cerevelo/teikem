// Lote 260 — «la forma de pago de una orden no puede ser más flexible que la del perfil del cliente»: reglas PURAS del selector de forma de pago del asistente
// «Nuevo pedido» en la app del personal. El catálogo del pedido (GET sales-orders/catalog?clientPublicId=) trae, con cliente: la lista corta
// (`allowedPaymentOptions`: iguales o más estrictas que la del perfil, de más estricta a más flexible), la completa (`paymentOptions`, con `isLooser`) y si quien
// pregunta puede aflojar (`canLoosenPayment`, permiso sales.payment.loosen). Aquí se decide qué lista se ve, si es de solo lectura, cuándo se pide el «Motivo»
// (`paymentChangeNote`, hasta 300) y qué viaja al servidor. El servidor repite todo (SalesPaymentLoosenRules): aquí solo se evita mandar lo que va a fallar.
// Sin cliente, sin los campos nuevos (servidor viejo) o si el catálogo falla: el selector de siempre (LEGACY, campos opcionales).
// Sin React ni red: se prueba con node (npm run test:paymentoptions).

export const PAYMENT_NOTE_MAX = 300;
export const LOOSEN_PERMISSION = 'sales.payment.loosen';

/** Una forma de pago del catálogo (SalesPaymentOptionDto). */
export interface PaymentOption {
  method?: string | null;
  methodLabel?: string | null;
  term?: string | null;
  termLabel?: string | null;
  isPrefill?: boolean;
  isLooser?: boolean;
}

/** Lo que el selector usa del catálogo del pedido (SalesCatalogDto, Lote 260). */
export interface PaymentCatalog {
  clientPaymentTerm?: string | null;
  clientPaymentTermLabel?: string | null;
  allowedPaymentOptions?: PaymentOption[] | null;
  paymentOptions?: PaymentOption[] | null;
  canLoosenPayment?: boolean;
}

/** Forma y término escogidos ('' = nada). */
export interface PaymentChoice {
  method: string;
  term: string;
}

/**
 * LEGACY: el selector de siempre (sin cliente o sin catálogo nuevo). SHORT: solo la lista corta (sin el permiso). FIXED: sin el permiso y con una sola opción
 * (de solo lectura). FULL: todas, marcando las más flexibles (con el permiso).
 */
export type PaymentMode = 'LEGACY' | 'SHORT' | 'FIXED' | 'FULL';

/** El «Motivo»: no se pide (NONE), se escribe (EDIT: forma más flexible escogida ahora) o ya se guardó con la orden (KEPT: la forma no cambió). */
export type NoteMode = 'NONE' | 'EDIT' | 'KEPT';

export interface OptionView {
  key: string;
  method: string;
  term: string;
  /** «Crédito · 30 días» (etiquetas del servidor, en el idioma de la sesión). */
  label: string;
  isLooser: boolean;
  isPrefill: boolean;
  /** La forma ya guardada en el borrador (más flexible): se conserva aunque no esté en la lista corta. */
  isKept: boolean;
}

export interface PaymentView {
  mode: PaymentMode;
  options: OptionView[];
  /** La opción escogida (null = ninguna de la lista). */
  selected: OptionView | null;
  canLoosen: boolean;
  /** La forma de pago del perfil del cliente (etiqueta) o null si no tiene término (se trata como contra entrega). */
  clientTermLabel: string | null;
  noteMode: NoteMode;
}

const up = (v: string | null | undefined) => (v ?? '').trim().toUpperCase();

/** Clave estable de una forma (forma|término, en mayúsculas). */
export function optionKey(method: string | null | undefined, term: string | null | undefined): string {
  return `${up(method)}|${up(term)}`;
}

/** ¿Dos formas son la misma? (sin distinguir mayúsculas; vacío = nada). Espejo de `SalesPaymentLoosenRules.Same`. */
export function sameChoice(a: PaymentChoice | null | undefined, b: PaymentChoice | null | undefined): boolean {
  if (!a || !b) return false;
  return optionKey(a.method, a.term) === optionKey(b.method, b.term);
}

/** «Forma · término» con las etiquetas del servidor (sin etiqueta, el código). */
export function optionLabel(o: PaymentOption): string {
  const m = (o.methodLabel ?? '').trim() || (o.method ?? '').trim();
  const t = (o.termLabel ?? '').trim() || (o.term ?? '').trim();
  return t ? `${m} · ${t}` : m;
}

function toView(o: PaymentOption, kept: PaymentChoice | null): OptionView {
  const method = up(o.method);
  const term = up(o.term);
  return {
    key: optionKey(method, term),
    method,
    term,
    label: optionLabel(o),
    isLooser: o.isLooser === true,
    isPrefill: o.isPrefill === true,
    isKept: !!kept && o.isLooser === true && sameChoice({ method, term }, kept),
  };
}

/** ¿El catálogo trae las formas de pago del Lote 260? (con cliente y servidor nuevo). */
export function hasPaymentOptions(catalog: PaymentCatalog | null | undefined): boolean {
  return !!catalog && Array.isArray(catalog.paymentOptions) && catalog.paymentOptions.length > 0 && Array.isArray(catalog.allowedPaymentOptions);
}

/**
 * Qué ve el selector. `current` = lo escogido; `kept` = la forma guardada en el borrador para ESTE mismo cliente (null si no hay borrador o cambió el cliente):
 * el servidor no revisa una forma que no cambia (decisión 4 del Lote 260), así que una forma más flexible ya guardada se conserva visible, sin pedir motivo otra vez.
 */
export function paymentView(catalog: PaymentCatalog | null | undefined, current: PaymentChoice, kept: PaymentChoice | null = null): PaymentView {
  if (!hasPaymentOptions(catalog)) {
    return { mode: 'LEGACY', options: [], selected: null, canLoosen: false, clientTermLabel: null, noteMode: 'NONE' };
  }
  const c = catalog as PaymentCatalog;
  const canLoosen = c.canLoosenPayment === true;
  const keptReal = kept && (kept.method.trim() !== '' || kept.term.trim() !== '') ? kept : null;
  let options = (canLoosen ? c.paymentOptions ?? [] : c.allowedPaymentOptions ?? []).map((o) => toView(o, keptReal));
  if (!canLoosen && keptReal) {
    // sin el permiso, una forma más flexible ya guardada (por un supervisor o de antes del lote) se sigue viendo y se puede conservar
    const keptOpt = (c.paymentOptions ?? []).find((o) => sameChoice({ method: up(o.method), term: up(o.term) }, keptReal));
    if (keptOpt && !options.some((o) => sameChoice(o, keptReal))) options = [...options, toView(keptOpt, keptReal)];
  }
  const selected = options.find((o) => sameChoice(o, current)) ?? null;
  const mode: PaymentMode = canLoosen ? 'FULL' : options.length <= 1 ? 'FIXED' : 'SHORT';
  let noteMode: NoteMode = 'NONE';
  if (selected?.isLooser) noteMode = sameChoice(selected, keptReal) ? 'KEPT' : canLoosen ? 'EDIT' : 'NONE';
  return { mode, options, selected, canLoosen, clientTermLabel: (c.clientPaymentTermLabel ?? '').trim() || null, noteMode };
}

/** Con una sola opción (FIXED) y nada escogido, esa es la forma del pedido (se escoge sola; no se puede cambiar). null = no hay que tocar nada. */
export function fixedChoice(view: PaymentView, current: PaymentChoice): PaymentChoice | null {
  if (view.mode !== 'FIXED' || view.options.length !== 1) return null;
  if (current.method.trim() !== '') return null;
  const o = view.options[0];
  return { method: o.method, term: o.term };
}

/** Escoger una opción: forma y término juntos; la consignación solo sobrevive con su forma (como withPaymentMethod). */
export function withOption<S extends { paymentMethod: string; paymentTerm: string; isConsignment: boolean }>(s: S, o: { method: string; term: string }): S {
  return { ...s, paymentMethod: o.method, paymentTerm: o.method === 'CREDIT' ? o.term : '', isConsignment: o.method === 'CONSIGNMENT' ? s.isConsignment : false };
}

/** El motivo después de escoger otra opción: si la nueva ya no lo pide (volvió a una permitida o a la guardada), se limpia. */
export function noteAfterPick(note: string, viewAfter: PaymentView): string {
  return viewAfter.noteMode === 'EDIT' ? note : '';
}

export type PaymentNoteError = 'paymentNoteRequired' | 'paymentNoteMax';

/** Problema del motivo antes de guardar (la clave se traduce en SALES_ORDER.ERRORS.*) o null. Espejo de los 400 del servidor. */
export function paymentNoteError(view: PaymentView, note: string): PaymentNoteError | null {
  if (view.noteMode !== 'EDIT') return null;
  const n = note.trim();
  if (n === '') return 'paymentNoteRequired';
  if (n.length > PAYMENT_NOTE_MAX) return 'paymentNoteMax';
  return null;
}

/** Lo que viaja en `paymentChangeNote`: el motivo recortado solo cuando se escoge AHORA una forma más flexible; si no, nada (el servidor conserva o quita el suyo). */
export function noteToSend(view: PaymentView, note: string): string | undefined {
  if (view.noteMode !== 'EDIT') return undefined;
  const n = note.trim();
  return n === '' ? undefined : n;
}

/** El cuerpo del borrador (POST/PATCH) con el motivo, si hace falta. */
export function withPaymentNote<B extends object>(body: B, view: PaymentView, note: string): B & { paymentChangeNote?: string } {
  const n = noteToSend(view, note);
  return n === undefined ? body : { ...body, paymentChangeNote: n };
}

/** Las formas guardadas de un borrador (para `kept`), solo si es del mismo cliente que se tiene escogido. */
export function keptChoice(saved: { clientPublicId?: string | null; terms?: { paymentMethod?: string | null; paymentTerm?: string | null } | null } | null | undefined, clientPublicId: string | null): PaymentChoice | null {
  if (!saved || !clientPublicId || saved.clientPublicId !== clientPublicId) return null;
  return { method: up(saved.terms?.paymentMethod), term: up(saved.terms?.paymentTerm) };
}

// ---------------------------------------------------------------- errores del servidor

export interface PaymentProblem {
  /** forbidden = 403 (falta sales.payment.loosen); note = 400 en paymentChangeNote (falta el motivo o es muy largo). */
  kind: 'forbidden' | 'note';
  /** El mensaje del servidor tal cual (en el 403: el título y la explicación de errors.paymentMethod). */
  message: string;
}

const fieldMessages = (errors: Record<string, string[]> | undefined, field: string): string[] => {
  if (!errors) return [];
  const key = Object.keys(errors).find((k) => k.replace(/^\$\./, '').toLowerCase() === field.toLowerCase());
  return key ? (errors[key] ?? []).filter((m) => typeof m === 'string' && m.trim() !== '') : [];
};

/** ¿El error es del Lote 260? 403 con explicación en paymentMethod (o con el permiso en el título) o 400 en paymentChangeNote. null = otro error. */
export function paymentProblem(err: { status?: number; title?: string; errors?: Record<string, string[]> } | null | undefined): PaymentProblem | null {
  if (!err) return null;
  if (err.status === 403) {
    const explain = fieldMessages(err.errors, 'paymentMethod');
    const title = (err.title ?? '').trim();
    if (explain.length === 0 && !title.includes(LOOSEN_PERMISSION)) return null;
    return { kind: 'forbidden', message: [title, ...explain].filter(Boolean).join('\n') };
  }
  if (err.status === 400) {
    const note = fieldMessages(err.errors, 'paymentChangeNote');
    if (note.length > 0) return { kind: 'note', message: note[0] };
  }
  return null;
}

// ---------------------------------------------------------------- la orden ya guardada (lista y detalle)

/** El chip «Forma de pago más flexible» y su motivo (la orden trae terms.paymentLoosened y terms.paymentChangeNote; la lista solo paymentLoosened). */
export function loosenedChip(o: { paymentLoosened?: boolean; terms?: { paymentLoosened?: boolean; paymentChangeNote?: string | null } | null } | null | undefined): { note: string | null } | null {
  if (!o) return null;
  const loosened = o.terms?.paymentLoosened === true || o.paymentLoosened === true;
  if (!loosened) return null;
  const note = (o.terms?.paymentChangeNote ?? '').trim();
  return { note: note === '' ? null : note };
}
