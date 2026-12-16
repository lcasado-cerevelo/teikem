// 2026-12-15 (requerimientos 1, 12 y 14 del plan de ventas y rutas) — INFORME DIARIO DE VISITAS en el teléfono del vendedor: el CONTRATO con el servidor
// (`api/v1/sales-field/visit-report`, permiso sales.fieldtrack; ver docs/manual/78-informe-diario-de-visitas.md) y las REGLAS PURAS del formulario: qué se
// muestra, qué falta, el cuerpo del PUT (reemplaza todo), los mensajes del servidor por campo, el estado del guardado y el retraso del guardado automático.
// El vendedor TOCA, no escribe: todo lo que el servidor ya sabe (horas, duración, pedidos, frecuencia, lo de la última visita) llega lleno.
// Sin imports de valores (solo lógica pura): lo prueba scripts/test-visit-report.mjs con node (`npm run test:visitreport`).

// ---------------------------------------------------------------- códigos (los del servidor; las etiquetas llegan del catálogo en el idioma de la app)

export const VISIT_ACTIONS = ['ORDER', 'OFFER', 'FOLLOWUP', 'COLLECTION', 'INFO_SENT', 'PHONE_CLOSE', 'PROPOSAL_SENT'] as const;
export const CONTACT_ROLES = ['BUYER', 'PHARMACY_COUNTER', 'FLOOR', 'OWNER', 'MANAGER', 'NOBODY'] as const;
export const NO_ORDER_REASONS = ['HAS_STOCK', 'NO_SPACE', 'OTHER_SUPPLIER', 'INVENTORY_CLOSE', 'NO_AUTHORIZED', 'EVALUATING', 'COME_BACK'] as const;
/** Dónde se vio la competencia: en el recetario o en el piso. */
export const COMPETITOR_PLACES = ['PHARMACY_COUNTER', 'FLOOR'] as const;
export type CompetitorPlace = (typeof COMPETITOR_PLACES)[number];
/** Ventanas de la frecuencia de compra (meses). */
export const FREQUENCY_MONTHS = [3, 6, 12] as const;
export type FrequencyMonths = (typeof FREQUENCY_MONTHS)[number];
export const DEFAULT_FREQUENCY_MONTHS: FrequencyMonths = 6;

/** Topes del servidor (SalesVisitReportRules). */
export const VR_LIMITS = { contactName: 100, note: 1000, otherBrand: 60, quantity: 99999, collection: 1_000_000, routeNote: 300, conclusion: 1000, followUpDays: 366 } as const;

/** Lo que le falta a una visita (Missing del servidor). */
export type MissingCode = 'FORM' | 'ACTIONS' | 'CONTACT_ROLE' | 'NO_ORDER_REASON';
export const MISSING_CODES: readonly MissingCode[] = ['FORM', 'ACTIONS', 'CONTACT_ROLE', 'NO_ORDER_REASON'];

/** Retraso del guardado automático (ms) después del último toque. */
export const AUTOSAVE_MS = 800;

// ---------------------------------------------------------------- rutas

const enc = (s: string) => encodeURIComponent(s);
export const VR_API = {
  catalog: 'sales-field/visit-report/catalog',
  day: 'sales-field/visit-report',
  dayHeader: 'sales-field/visit-report/day',
  submit: 'sales-field/visit-report/submit',
  visit: (visitId: string) => `sales-field/visit-report/visits/${enc(visitId)}`,
  /** El PDF del día propio, en el idioma de la app. */
  pdf: (date: string, lng: string | null | undefined) => `sales-field/visit-report/pdf?date=${enc(date)}&lang=${(lng ?? '').toLowerCase().startsWith('en') ? 'en' : 'es'}`,
} as const;

// ---------------------------------------------------------------- tipos de la app

export interface CodeLabel { code: string; label: string }
export interface InventoryCategory { publicId: string; code: string; label: string; sortOrder: number }
export interface CompetitorBrand { publicId: string; name: string; sortOrder: number }

export interface VisitCatalog {
  actions: CodeLabel[];
  contactRoles: CodeLabel[];
  noOrderReasons: CodeLabel[];
  competitorPlaces: CodeLabel[];
  categories: InventoryCategory[];
  brands: CompetitorBrand[];
}

export interface PurchaseFrequency {
  months: number;
  orderCount: number;
  avgDaysBetween: number | null;
  enoughData: boolean;
  lastPurchaseDate: string | null;
  daysSinceLast: number | null;
  totalAmount: number;
}

/** Una visita del día (SalesFieldDayVisitDto aplanado): horas, duración, pedidos ligados y la frecuencia de compra del cliente. */
export interface DayVisit {
  visitPublicId: string;
  seq: number;
  clientPublicId: string;
  clientCode: string;
  clientName: string;
  arrivedAtUtc: string;
  leftAtUtc: string | null;
  durationMinutes: number | null;
  durationSource: 'MEASURED' | 'ESTIMATED' | 'MANUAL' | null;
  timesEdited: boolean;
  untracked: boolean;
  orderCount: number;
  orderTotal: number;
  orderNumbers: string[];
  frequency: PurchaseFrequency | null;
}

export interface InventoryItem { categoryPublicId: string; code: string; label: string; quantity: number }
export interface Competitor { place: CompetitorPlace; brandPublicId: string | null; name: string; isOther: boolean }

/** Lo contestado de una visita (SalesVisitFormDto). saved=false: son los valores iniciales («igual que la última vez»). */
export interface VisitForm {
  visitPublicId: string;
  saved: boolean;
  actions: string[];
  contactRole: string | null;
  contactName: string | null;
  noOrderReason: string | null;
  followUpDate: string | null;
  collectionAmount: number | null;
  note: string | null;
  inventory: InventoryItem[];
  competitors: Competitor[];
  missing: MissingCode[];
  pending: boolean;
  updatedAtUtc: string | null;
}

export interface VisitContext {
  visit: DayVisit;
  date: string;
  reportStatus: 'DRAFT' | 'SUBMITTED';
  readOnly: boolean;
  form: VisitForm;
  previous: { date: string; sellerName: string | null } | null;
  contacts: { name: string; role: string | null }[];
  town: string | null;
  hasLinkedOrder: boolean;
}

export interface ReportVisit {
  day: DayVisit;
  town: string | null;
  form: VisitForm;
  actionLabels: string[];
  contactRoleLabel: string | null;
  noOrderReasonLabel: string | null;
  inventoryText: string;
  hasLinkedOrder: boolean;
}

export interface ReportOrder {
  orderPublicId: string;
  number: string;
  clientName: string;
  town: string | null;
  productsText: string;
  quantityText: string;
  paymentLabel: string | null;
  total: number;
  visitPublicId: string | null;
}

export interface DaySummary {
  visitCount: number;
  visitsWithOrder: number;
  orderCount: number;
  orderTotal: number;
  collections: number;
  collectionAmount: number;
  phoneCloses: number;
  proposalsSent: number;
  followUps: number;
  pendingVisits: number;
  visitMinutes: number;
  towns: string[];
}

export interface DailyReport {
  reportPublicId: string | null;
  date: string;
  userName: string;
  routeName: string | null;
  status: 'DRAFT' | 'SUBMITTED';
  statusLabel: string;
  canEdit: boolean;
  submittedAtUtc: string | null;
  reopenReason: string | null;
  routeNote: string | null;
  conclusion: string | null;
  months: number;
  summary: DaySummary;
  visits: ReportVisit[];
  orders: ReportOrder[];
  pendingVisitIds: string[];
  narrative: string[];
}

// ---------------------------------------------------------------- normalizadores

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strs = (v: unknown): string[] => arr(v).map(str).filter((s): s is string => s != null);
const isPlace = (v: unknown): v is CompetitorPlace => v === 'PHARMACY_COUNTER' || v === 'FLOOR';

function codeLabels(v: unknown, fallback: readonly string[]): CodeLabel[] {
  const list = arr(v).map((x) => ({ code: (str(obj(x).code) ?? '').toUpperCase(), label: str(obj(x).label) ?? '' })).filter((x) => x.code !== '');
  const src = list.length > 0 ? list : fallback.map((code) => ({ code, label: '' }));
  return src.map((x) => ({ code: x.code, label: x.label || x.code }));
}

/** GET catalog: las listas cerradas (si el servidor no las trae, los códigos conocidos) y las categorías y marcas ACTIVAS en su orden. */
export function toCatalog(raw: unknown): VisitCatalog {
  const r = obj(raw);
  const active = (x: unknown) => obj(x).isActive !== false;
  const categories = arr(r.inventoryCategories).filter(active).map((x) => {
    const c = obj(x);
    return { publicId: str(c.publicId) ?? '', code: str(c.code) ?? '', label: str(c.label) ?? str(c.code) ?? '', sortOrder: num(c.sortOrder) ?? 100 };
  }).filter((c) => c.publicId !== '').sort((a, b) => a.sortOrder - b.sortOrder);
  const brands = arr(r.competitorBrands).filter(active).map((x) => {
    const b = obj(x);
    return { publicId: str(b.publicId) ?? '', name: str(b.name) ?? '', sortOrder: num(b.sortOrder) ?? 100 };
  }).filter((b) => b.publicId !== '' && b.name !== '').sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    actions: codeLabels(r.actions, VISIT_ACTIONS),
    contactRoles: codeLabels(r.contactRoles, CONTACT_ROLES),
    noOrderReasons: codeLabels(r.noOrderReasons, NO_ORDER_REASONS),
    competitorPlaces: codeLabels(r.competitorPlaces, COMPETITOR_PLACES),
    categories,
    brands,
  };
}

export function toFrequency(raw: unknown): PurchaseFrequency | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = obj(raw);
  return {
    months: num(r.months) ?? DEFAULT_FREQUENCY_MONTHS,
    orderCount: num(r.orderCount) ?? 0,
    avgDaysBetween: num(r.avgDaysBetween),
    enoughData: r.enoughData === true,
    lastPurchaseDate: str(r.lastPurchaseDate),
    daysSinceLast: num(r.daysSinceLast),
    totalAmount: num(r.totalAmount) ?? 0,
  };
}

/** SalesFieldDayVisitDto {sessionPublicId, visit:{…}, frequency} → DayVisit (también acepta la visita sola). */
export function toDayVisit(raw: unknown): DayVisit {
  const r = obj(raw);
  const v = 'visit' in r ? obj(r.visit) : r;
  const src = String(v.durationSource ?? '').toUpperCase();
  return {
    visitPublicId: str(v.visitPublicId) ?? str(v.publicId) ?? '',
    seq: num(v.seq) ?? 0,
    clientPublicId: str(v.clientPublicId) ?? '',
    clientCode: str(v.clientCode) ?? '',
    clientName: str(v.clientName) ?? '',
    arrivedAtUtc: str(v.arrivedAtUtc) ?? '',
    leftAtUtc: str(v.leftAtUtc),
    durationMinutes: num(v.durationMinutes),
    durationSource: src === 'MEASURED' || src === 'ESTIMATED' || src === 'MANUAL' ? src : null,
    timesEdited: v.timesEdited === true,
    untracked: v.untracked === true,
    orderCount: num(v.orderCount) ?? 0,
    orderTotal: num(v.orderTotal) ?? 0,
    orderNumbers: strs(v.orderNumbers),
    frequency: toFrequency(r.frequency),
  };
}

function toInventory(v: unknown): InventoryItem[] {
  return arr(v).map((x) => {
    const i = obj(x);
    return { categoryPublicId: str(i.categoryPublicId) ?? str(i.categoryId) ?? '', code: str(i.code) ?? '', label: str(i.label) ?? '', quantity: num(i.quantity) ?? 0 };
  }).filter((i) => i.categoryPublicId !== '');
}

function toCompetitors(v: unknown): Competitor[] {
  return arr(v).map((x) => {
    const c = obj(x);
    const place = String(c.place ?? '').toUpperCase();
    const brand = str(c.brandPublicId) ?? str(c.brandId);
    return { place: (isPlace(place) ? place : 'PHARMACY_COUNTER') as CompetitorPlace, brandPublicId: brand, name: str(c.name) ?? str(c.otherName) ?? '', isOther: c.isOther === true || brand == null, ok: isPlace(place) };
  }).filter((c) => c.ok && (c.brandPublicId != null || c.name !== '')).map(({ ok: _ok, ...c }) => c);
}

export function toVisitForm(raw: unknown): VisitForm {
  const r = obj(raw);
  const missing = strs(r.missing).map((m) => m.toUpperCase()).filter((m): m is MissingCode => (MISSING_CODES as readonly string[]).includes(m));
  return {
    visitPublicId: str(r.visitPublicId) ?? '',
    saved: r.saved === true,
    actions: strs(r.actions).map((a) => a.toUpperCase()),
    contactRole: str(r.contactRole),
    contactName: str(r.contactName),
    noOrderReason: str(r.noOrderReason),
    followUpDate: str(r.followUpDate),
    collectionAmount: num(r.collectionAmount),
    note: str(r.note),
    inventory: toInventory(r.inventory),
    competitors: toCompetitors(r.competitors),
    missing,
    pending: typeof r.pending === 'boolean' ? r.pending : missing.length > 0,
    updatedAtUtc: str(r.updatedAtUtc),
  };
}

const status = (v: unknown): 'DRAFT' | 'SUBMITTED' => (String(v ?? '').toUpperCase() === 'SUBMITTED' ? 'SUBMITTED' : 'DRAFT');

/** GET/PUT visits/{id} → el contexto del formulario. */
export function toVisitContext(raw: unknown): VisitContext {
  const r = obj(raw);
  const p = r.previous && typeof r.previous === 'object' ? obj(r.previous) : null;
  const reportStatus = status(r.reportStatus);
  return {
    visit: toDayVisit(r.visit),
    date: str(r.date) ?? '',
    reportStatus,
    readOnly: r.readOnly === true || reportStatus === 'SUBMITTED',
    form: toVisitForm(r.form),
    previous: p ? { date: str(p.date) ?? '', sellerName: str(p.sellerName) } : null,
    contacts: arr(r.contacts).map((x) => ({ name: str(obj(x).name) ?? '', role: str(obj(x).role) })).filter((c) => c.name.trim() !== ''),
    town: str(r.town),
    hasLinkedOrder: r.hasLinkedOrder === true,
  };
}

function toSummary(raw: unknown): DaySummary {
  const s = obj(raw);
  const n = (k: string) => num(s[k]) ?? 0;
  return {
    visitCount: n('visitCount'), visitsWithOrder: n('visitsWithOrder'), orderCount: n('orderCount'), orderTotal: n('orderTotal'), collections: n('collections'),
    collectionAmount: n('collectionAmount'), phoneCloses: n('phoneCloses'), proposalsSent: n('proposalsSent'), followUps: n('followUps'), pendingVisits: n('pendingVisits'),
    visitMinutes: n('visitMinutes'), towns: strs(s.towns),
  };
}

/** GET visit-report?date= (y la respuesta de PUT day y POST submit) → DailyReport. */
export function toDailyReport(raw: unknown): DailyReport {
  const r = obj(raw);
  const st = status(r.status);
  const visits = arr(r.visits).map((x) => {
    const v = obj(x);
    return {
      day: toDayVisit(v.day), town: str(v.town), form: toVisitForm(v.form), actionLabels: strs(v.actionLabels), contactRoleLabel: str(v.contactRoleLabel),
      noOrderReasonLabel: str(v.noOrderReasonLabel), inventoryText: str(v.inventoryText) ?? '', hasLinkedOrder: v.hasLinkedOrder === true,
    };
  }).filter((v) => v.day.visitPublicId !== '');
  const orders = arr(r.orders).map((x) => {
    const o = obj(x);
    return {
      orderPublicId: str(o.orderPublicId) ?? '', number: str(o.number) ?? '', clientName: str(o.clientName) ?? '', town: str(o.town), productsText: str(o.productsText) ?? '',
      quantityText: str(o.quantityText) ?? '', paymentLabel: str(o.paymentLabel), total: num(o.total) ?? 0, visitPublicId: str(o.visitPublicId),
    };
  });
  return {
    reportPublicId: str(r.reportPublicId),
    date: str(r.date) ?? '',
    userName: str(r.userName) ?? '',
    routeName: str(r.routeName),
    status: st,
    statusLabel: str(r.statusLabel) ?? st,
    canEdit: typeof r.canEdit === 'boolean' ? r.canEdit : st === 'DRAFT',
    submittedAtUtc: str(r.submittedAtUtc),
    reopenReason: str(r.reopenReason),
    routeNote: str(r.routeNote),
    conclusion: str(r.conclusion),
    months: num(r.months) ?? DEFAULT_FREQUENCY_MONTHS,
    summary: toSummary(r.summary),
    visits,
    orders,
    pendingVisitIds: strs(r.pendingVisitIds),
    narrative: strs(r.narrative),
  };
}

// ---------------------------------------------------------------- estado del formulario en la pantalla

/** Lo que el vendedor edita. Las cantidades van como texto (vacío = no contestó esa categoría). */
export interface FormState {
  actions: string[];
  contactRole: string | null;
  contactName: string;
  noOrderReason: string | null;
  followUpDate: string;
  collectionText: string;
  note: string;
  quantities: Record<string, string>;
  competitors: Competitor[];
}

/** El formulario que llegó (guardado o valores iniciales) → lo que se edita. */
export function stateFromForm(form: VisitForm): FormState {
  const quantities: Record<string, string> = {};
  for (const i of form.inventory) quantities[i.categoryPublicId] = String(Math.max(0, Math.round(i.quantity)));
  return {
    actions: orderActions(form.actions),
    contactRole: form.contactRole,
    contactName: form.contactName ?? '',
    noOrderReason: form.noOrderReason,
    followUpDate: form.followUpDate ?? '',
    collectionText: form.collectionAmount != null ? String(form.collectionAmount) : '',
    note: form.note ?? '',
    quantities,
    competitors: form.competitors.map((c) => ({ ...c })),
  };
}

/** Las acciones sin repetir y en el orden del catálogo (como las guarda el servidor). */
export function orderActions(actions: readonly string[]): string[] {
  const set = new Set(actions.map((a) => a.toUpperCase()));
  return [...VISIT_ACTIONS.filter((a) => set.has(a)), ...[...set].filter((a) => !(VISIT_ACTIONS as readonly string[]).includes(a))];
}

/** Toca una acción (varias). Marcar «Tomé orden» quita la razón de no orden (el servidor no la acepta con orden). */
export function toggleAction(s: FormState, code: string): FormState {
  const on = s.actions.includes(code);
  const actions = orderActions(on ? s.actions.filter((a) => a !== code) : [...s.actions, code]);
  return { ...s, actions, noOrderReason: actions.includes('ORDER') ? null : s.noOrderReason };
}

/** Una sola opción: tocar la escogida la quita. */
export const pickOne = (current: string | null, code: string): string | null => (current === code ? null : code);

/** ¿Se pregunta por qué no hubo orden? Solo sin pedido ligado y sin «Tomé orden». */
export const showReason = (s: Pick<FormState, 'actions'>, hasLinkedOrder: boolean) => !hasLinkedOrder && !s.actions.includes('ORDER');
export const showFollowUp = (s: Pick<FormState, 'actions'>) => s.actions.includes('FOLLOWUP');
export const showCollection = (s: Pick<FormState, 'actions'>) => s.actions.includes('COLLECTION');

/** Lo tecleado en una cantidad: solo dígitos, a lo sumo 5 (0 a 99999), sin ceros a la izquierda. */
export function typedQuantity(text: string): string {
  const d = (text ?? '').replace(/\D/g, '').slice(0, 5);
  return d === '' ? '' : String(Number(d));
}

/** − / + de una cantidad: vacío con «−» queda en 0; con «+» en 1; nunca menos de 0 ni más de 99999. */
export function stepQuantity(text: string, delta: number): string {
  const cur = (text ?? '').trim() === '' ? null : Number(text);
  const base = cur == null || !Number.isFinite(cur) ? (delta > 0 ? 0 : 1) : cur;
  return String(Math.min(VR_LIMITS.quantity, Math.max(0, Math.round(base + delta))));
}

/** El monto cobrado escrito («1,250.50», «$300») → número; vacío = null; inválido o fuera de rango = bad. */
export function parseAmount(text: string): { value: number | null; bad: boolean } {
  const t = (text ?? '').replace(/[$\s,]/g, '');
  if (t === '') return { value: null, bad: false };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { value: null, bad: true };
  const n = Number(t);
  return n >= 0 && n < VR_LIMITS.collection ? { value: n, bad: false } : { value: null, bad: true };
}

/** Lo tecleado en el monto: dígitos y un punto con a lo sumo dos decimales. */
export function typedAmount(text: string): string {
  const clean = (text ?? '').replace(/[^\d.]/g, '');
  const [int, ...rest] = clean.split('.');
  return rest.length === 0 ? int.slice(0, 7) : `${int.slice(0, 7)}.${rest.join('').slice(0, 2)}`;
}

const sameCompetitor = (a: Competitor, b: Competitor) =>
  a.place === b.place && (a.brandPublicId != null || b.brandPublicId != null ? a.brandPublicId === b.brandPublicId : a.name.trim().toLowerCase() === b.name.trim().toLowerCase());

/** Toca una marca del catálogo en un lugar (recetario o piso): la pone o la quita. */
export function toggleBrand(list: Competitor[], place: CompetitorPlace, brand: CompetitorBrand): Competitor[] {
  const c: Competitor = { place, brandPublicId: brand.publicId, name: brand.name, isOther: false };
  return list.some((x) => sameCompetitor(x, c)) ? list.filter((x) => !sameCompetitor(x, c)) : [...list, c];
}

export const hasBrand = (list: Competitor[], place: CompetitorPlace, brandPublicId: string) => list.some((x) => x.place === place && x.brandPublicId === brandPublicId);

/** «+ otra»: agrega una marca escrita (recortada, hasta 60). Vacía o repetida no cambia nada; si ya está en el catálogo, se marca esa. */
export function addOther(list: Competitor[], place: CompetitorPlace, name: string, brands: CompetitorBrand[] = []): Competitor[] {
  const n = (name ?? '').trim().slice(0, VR_LIMITS.otherBrand);
  if (n === '') return list;
  const known = brands.find((b) => b.name.trim().toLowerCase() === n.toLowerCase());
  if (known) return hasBrand(list, place, known.publicId) ? list : toggleBrand(list, place, known);
  const c: Competitor = { place, brandPublicId: null, name: n, isOther: true };
  return list.some((x) => sameCompetitor(x, c)) ? list : [...list, c];
}

export function removeCompetitor(list: Competitor[], c: Competitor): Competitor[] {
  return list.filter((x) => !sameCompetitor(x, c));
}

/** Las marcas escritas («otra») de un lugar, para pintarlas como chips que se quitan. */
export const othersAt = (list: Competitor[], place: CompetitorPlace) => list.filter((x) => x.place === place && x.brandPublicId == null);

export interface VisitFormBody {
  actions: string[];
  contactRole: string | null;
  contactName: string | null;
  noOrderReason: string | null;
  followUpDate: string | null;
  inventory: { categoryId: string; quantity: number }[];
  competitors: { place: CompetitorPlace; brandId?: string; otherName?: string }[];
  collectionAmount: number | null;
  note: string | null;
}

/**
 * El cuerpo de PUT visits/{id} (REEMPLAZA todo). Se manda solo lo que vale según lo marcado: la razón solo sin orden, la fecha de seguimiento solo con
 * «Seguimiento», el monto solo con «Recogí cheque/cobro» (y si se entiende), las cantidades contestadas de las categorías activas y las marcas del catálogo
 * activas (o escritas). Así un toque nunca provoca un 400 que el vendedor no puede ver venir.
 */
export function formBody(s: FormState, hasLinkedOrder: boolean, catalog?: Pick<VisitCatalog, 'categories' | 'brands'> | null): VisitFormBody {
  const catIds = catalog ? new Set(catalog.categories.map((c) => c.publicId)) : null;
  const brandIds = catalog ? new Set(catalog.brands.map((b) => b.publicId)) : null;
  const inventory = Object.entries(s.quantities)
    .filter(([id, q]) => (q ?? '').trim() !== '' && (!catIds || catIds.has(id)))
    .map(([id, q]) => ({ categoryId: id, quantity: Math.min(VR_LIMITS.quantity, Math.max(0, Math.round(Number(q) || 0))) }));
  const competitors = s.competitors
    .filter((c) => (c.brandPublicId != null ? !brandIds || brandIds.has(c.brandPublicId) : c.name.trim() !== ''))
    .map((c) => (c.brandPublicId != null ? { place: c.place, brandId: c.brandPublicId } : { place: c.place, otherName: c.name.trim().slice(0, VR_LIMITS.otherBrand) }));
  const amount = showCollection(s) ? parseAmount(s.collectionText) : { value: null, bad: false };
  const text = (v: string, max: number) => (v.trim() === '' ? null : v.trim().slice(0, max));
  return {
    actions: orderActions(s.actions),
    contactRole: s.contactRole,
    contactName: text(s.contactName, VR_LIMITS.contactName),
    noOrderReason: showReason(s, hasLinkedOrder) ? s.noOrderReason : null,
    followUpDate: showFollowUp(s) && /^\d{4}-\d{2}-\d{2}$/.test(s.followUpDate.trim()) ? s.followUpDate.trim() : null,
    inventory,
    competitors,
    collectionAmount: amount.bad ? null : amount.value,
    note: text(s.note, VR_LIMITS.note),
  };
}

/** Lo que le falta (la misma regla que el servidor) mientras se llena: qué se hizo, con quién habló y, sin orden, por qué. */
export function localMissing(s: Pick<FormState, 'actions' | 'contactRole' | 'noOrderReason'>, hasLinkedOrder: boolean): MissingCode[] {
  const m: MissingCode[] = [];
  if (s.actions.length === 0) m.push('ACTIONS');
  if (!s.contactRole) m.push('CONTACT_ROLE');
  if (showReason(s, hasLinkedOrder) && !s.noOrderReason) m.push('NO_ORDER_REASON');
  return m;
}

/** «Completa» o «Pendiente» de una visita en la lista del día. */
export const visitState = (form: Pick<VisitForm, 'pending' | 'missing'>): 'COMPLETE' | 'PENDING' => (form.pending || form.missing.length > 0 ? 'PENDING' : 'COMPLETE');

/** Fecha de seguimiento: del día de la visita a un año (366 días) después. */
export function followUpIssue(date: string, visitDay: string): 'BEFORE' | 'TOO_FAR' | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(visitDay)) return null;
  if (date < visitDay) return 'BEFORE';
  return date > addDays(visitDay, VR_LIMITS.followUpDays) ? 'TOO_FAR' : null;
}

/** «AAAA-MM-DD» + n días (en calendario, sin zonas horarias). */
export function addDays(iso: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- frecuencia de compra

/** Qué decir de la frecuencia: «Compra cada N días · última hace N días», «Sin datos suficientes» (con la última si la hay) o «Nunca ha comprado». */
export type FrequencyLine =
  | { kind: 'EVERY'; days: number; sinceDays: number | null }
  | { kind: 'NOT_ENOUGH'; sinceDays: number | null }
  | { kind: 'NEVER' };

export function frequencyLine(f: PurchaseFrequency | null): FrequencyLine {
  if (!f) return { kind: 'NOT_ENOUGH', sinceDays: null };
  const since = f.daysSinceLast != null ? Math.max(0, Math.round(f.daysSinceLast)) : null;
  if (f.enoughData && f.avgDaysBetween != null) return { kind: 'EVERY', days: Math.max(1, Math.round(f.avgDaysBetween)), sinceDays: since };
  if (f.lastPurchaseDate == null && f.orderCount === 0) return { kind: 'NEVER' };
  return { kind: 'NOT_ENOUGH', sinceDays: since };
}

// ---------------------------------------------------------------- errores del servidor

export interface ApiErrorShape {
  network?: boolean;
  status?: number;
  title?: string;
  errors?: Record<string, string[]>;
}

/** Los campos del formulario donde se muestra un 400 (la clave del servidor, sin «$.», índices ni mayúsculas). */
export type FormField = 'actions' | 'contactRole' | 'contactName' | 'noOrderReason' | 'followUpDate' | 'inventory' | 'competitors' | 'collectionAmount' | 'note' | 'general';
const FIELD_KEYS: Record<string, FormField> = {
  actions: 'actions', contactrole: 'contactRole', contactname: 'contactName', noorderreason: 'noOrderReason', followupdate: 'followUpDate', inventory: 'inventory',
  competitors: 'competitors', collectionamount: 'collectionAmount', note: 'note',
};

/** El 400 del servidor → mensaje EXACTO por campo (lo que no es de un campo conocido va a «general»). */
export function fieldErrors(err: ApiErrorShape | null | undefined): Partial<Record<FormField, string>> {
  const out: Partial<Record<FormField, string>> = {};
  if (!err || err.network) return out;
  for (const [k, msgs] of Object.entries(err.errors ?? {})) {
    const msg = (Array.isArray(msgs) ? msgs : []).find((m) => typeof m === 'string' && m.trim() !== '');
    if (!msg) continue;
    const base = k.replace(/^\$\./, '').split(/[.[]/)[0].toLowerCase();
    const f = FIELD_KEYS[base] ?? 'general';
    if (!out[f]) out[f] = msg;
  }
  if (Object.keys(out).length === 0 && err.title) out.general = err.title;
  return out;
}

/** El resultado de «Someter»: pendientes (400 con errors.visits), ya sometido o solo lectura (409), sin señal u otro error. */
export type SubmitProblem =
  | { kind: 'PENDING'; message: string; visitIds: string[] }
  | { kind: 'CONFLICT'; message: string }
  | { kind: 'NETWORK' }
  | { kind: 'OTHER'; message: string | null };

export function submitProblem(err: ApiErrorShape | null | undefined): SubmitProblem {
  if (!err || err.network) return { kind: 'NETWORK' };
  const visits = (err.errors?.visits ?? []).filter((x) => typeof x === 'string' && x !== '');
  const pendingMsg = (err.errors?.pending ?? []).find((m) => typeof m === 'string' && m.trim() !== '');
  if (err.status === 400 && (visits.length > 0 || pendingMsg)) return { kind: 'PENDING', message: pendingMsg ?? err.title ?? '', visitIds: visits };
  const first = Object.values(err.errors ?? {}).flat().find((m) => typeof m === 'string' && m.trim() !== '');
  if (err.status === 409) return { kind: 'CONFLICT', message: err.title ?? first ?? '' };
  return { kind: 'OTHER', message: first ?? err.title ?? null };
}

/** Las visitas pendientes del informe en su orden (las que dice el servidor o, si no lo dice, las marcadas pendientes). */
export function pendingVisits(report: Pick<DailyReport, 'visits' | 'pendingVisitIds'>, extraIds: string[] = []): ReportVisit[] {
  const ids = new Set([...report.pendingVisitIds, ...extraIds]);
  return report.visits.filter((v) => ids.has(v.day.visitPublicId) || visitState(v.form) === 'PENDING');
}

/** La primera visita pendiente (para «Ir a la primera»); null si no hay. */
export function firstPending(report: Pick<DailyReport, 'visits' | 'pendingVisitIds'>, extraIds: string[] = []): string | null {
  return pendingVisits(report, extraIds)[0]?.day.visitPublicId ?? null;
}

/** Conteo de completas y pendientes del día. */
export function dayCounts(report: Pick<DailyReport, 'visits' | 'pendingVisitIds'>): { complete: number; pending: number } {
  const pending = pendingVisits(report).length;
  return { complete: report.visits.length - pending, pending };
}

// ---------------------------------------------------------------- guardado automático

/** Lo que dice el indicador: guardando, guardado, sin conexión (se guarda al volver), error (el mensaje va en el campo) o nada todavía. */
export type SaveState = 'IDLE' | 'SAVING' | 'SAVED' | 'OFFLINE' | 'ERROR';

export function saveIndicator(x: { online: boolean; saving: boolean; dirty: boolean; failed: boolean; everSaved: boolean }): SaveState {
  if (x.saving) return 'SAVING';
  if (x.dirty && !x.online) return 'OFFLINE';
  if (x.failed) return 'ERROR';
  if (x.dirty) return 'SAVING';
  return x.everSaved ? 'SAVED' : 'IDLE';
}

export interface Timers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (id: unknown) => void;
}

/**
 * Retraso del guardado: `schedule()` lo programa (cada toque lo vuelve a empezar), `flush()` lo corre ya si estaba programado (al salir de la pantalla),
 * `cancel()` lo olvida. Los relojes se inyectan para probarlo sin esperar.
 */
export function createDebouncer(fn: () => void, ms: number = AUTOSAVE_MS, timers: Timers = { set: (f, m) => setTimeout(f, m), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) }) {
  let id: unknown = null;
  const run = () => {
    id = null;
    fn();
  };
  return {
    schedule() {
      if (id != null) timers.clear(id);
      id = timers.set(run, ms);
    },
    flush() {
      if (id == null) return false;
      timers.clear(id);
      run();
      return true;
    },
    cancel() {
      if (id != null) timers.clear(id);
      id = null;
    },
    pending: () => id != null,
  };
}
