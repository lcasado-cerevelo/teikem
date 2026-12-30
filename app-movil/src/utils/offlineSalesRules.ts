// Lote 267 — PEDIDO DE VENTA SIN CONEXIÓN en la app del vendedor (descarga y pedido local). Reglas PURAS (sin React, sin red, sin SQLite): las prueba
// scripts/test-offline-sales.mjs con node. Diseño en docs/lote266-267-268-diseno.md; el servidor (Lote 266) en docs/manual/75-ventas-sin-conexion.md.
//  - El servidor es el único que decide (precios, inventario, crédito, vencido, forma de pago, firma). El teléfono baja RESULTADOS ya calculados y aquí solo se
//    arman: el catálogo de un cliente (precio general + su excepción), la ficha, sus consignatarios, el chip del vencido, el crédito y el total ESTIMADOS.
//  - Antigüedad de la descarga: aviso desde `warnAgeHours` (12) y no se toman pedidos nuevos desde `maxAgeHours` (72, ajustable por compañía) (D4).
//  - El pedido local: clave UUID propia, revisión que sube cuando cambia el contenido y su estado en el teléfono. El Lote 268 lo sube con `toPushOrder`
//    (la sincronización y la resolución de motivos están en salesSyncRules.ts).
// Solo `import type`: el archivo se carga tal cual con node --experimental-strip-types (sin alias ni extensiones).

import type { CartLine, WizardState, WizardStep } from './salesOrderRules';
import type { PaymentOption } from './paymentOptionsRules';
import type { ClientReceivableLike } from './overdueRules';
import type { StockWarehouse } from './salesStockRules';
import type { StoredDeviceSignature } from './deviceKeyRules';

export const DEFAULT_WARN_AGE_HOURS = 12;
export const DEFAULT_MAX_AGE_HOURS = 72;
/** Con señal, la descarga se repite sola cuando tiene más de estas horas (al abrir la app, al volver la señal y con el temporizador). */
export const AUTO_REFRESH_HOURS = 4;
/** Cada cuánto se revisa (en primer plano) si toca descargar otra vez. */
export const CATCH_UP_EVERY_MINUTES = 15;
/** Páginas de la descarga (el servidor acepta hasta 500). */
export const PAGE_SIZE = 500;
export const OFFLINE_PERMISSION = 'sales.offline';

// ---------------------------------------------------------------- lo que baja el teléfono (subconjunto de los DTO del Lote 266; ver web-app/openapi.json)

export interface SyncConsignee {
  publicId: string;
  name?: string | null;
  code?: string | null;
  line1?: string | null;
  city?: string | null;
  postalCode?: string | null;
}

export interface SyncCredit {
  limit?: number | null;
  exposure?: number;
  available?: number | null;
}

export interface SyncOverdue {
  decision?: string | null;
  overdue?: number;
  oldestDays?: number | null;
  message?: string | null;
  stale?: boolean;
  cutoffDate?: string | null;
  promiseValidUntil?: string | null;
  promiseRemaining?: number | null;
}

/** SyncSalesClientDto: un cliente de la cartera con crédito, vencido, consignatarios y formas de pago del Lote 260. */
export interface SyncClient {
  publicId: string;
  code?: string | null;
  name?: string | null;
  status?: string | null;
  statusLabel?: string | null;
  paymentTerm?: string | null;
  paymentTermLabel?: string | null;
  requireOrderSignature?: boolean;
  /** NONE | ALL | PARTIAL (exención de IVU vigente hoy; solo para el total estimado). */
  taxExempt?: string | null;
  chainPublicId?: string | null;
  chainName?: string | null;
  physicalAddress?: SyncConsignee | null;
  consignees?: SyncConsignee[] | null;
  credit?: SyncCredit | null;
  overdue?: SyncOverdue | null;
  allowedPaymentOptions?: PaymentOption[] | null;
  paymentOptions?: PaymentOption[] | null;
  canLoosenPayment?: boolean;
}

/** Campos de precio de un producto (iguales en el producto con el precio general y en la excepción de un cliente). */
export interface PriceFields {
  price?: number | null;
  priceSource?: string | null;
  isPromotion?: boolean;
  offerPublicId?: string | null;
  offerName?: string | null;
  offerValidFrom?: string | null;
  offerValidTo?: string | null;
  offerPrice?: number | null;
  /** 2026-12-15 (requerimiento 7): solo en el renglón de un cliente — el vendedor puede bajar el precio hasta `minPrice` (combinación producto + cliente). */
  priceAdjustable?: boolean;
  minPrice?: number | null;
}

/** SyncSalesProductDto: un producto vendible con el precio GENERAL ya resuelto. */
export interface SyncProduct extends PriceFields {
  publicId: string;
  sku?: string | null;
  name?: string | null;
  brand?: string | null;
  isKit?: boolean;
  kitAdjustable?: boolean;
  /** Kit de oferta: solo se ve en las ofertas (no en la lista de la marca). */
  isOfferKit?: boolean;
  /** Se le vende a todos con el precio general; false = solo a quien tiene su renglón en `prices` con available = true. */
  soldToAll?: boolean;
  salePrice?: number | null;
  imagePublicId?: string | null;
  taxRatePct?: number;
  barcode?: string | null;
  /** 2026-12-15 (requerimiento 6): unidades por paquete y si se vende SOLO por paquete (como el catálogo en línea). */
  packQty?: number | null;
  sellByPack?: boolean;
  /**
   * 2026-12-30 (venta por paquete en los precios): la regla del precio GENERAL ya resuelto. Con `sellByPack`, `salePackQty` = unidades del paquete de venta;
   * sin regla, null (se vende suelto) y `packQty` es solo el empaque de despacho.
   */
  salePackQty?: number | null;
  /**
   * 2026-12-30 (precio por paquete en la oferta): el paquete con precio de la OFERTA que dio el precio general — `packPrice` = el total de un paquete de `packQty`
   * unidades (null = no hay) y `packOnly` = solo se vende por paquete.
   */
  packPrice?: number | null;
  packOnly?: boolean;
}

/**
 * SyncSalesPriceDto: la EXCEPCIÓN de un cliente frente al precio general (available = false: ese producto no se le vende).
 * 2026-12-30: trae también la regla de paquete de ESE precio para ese cliente (`packQty`, `sellByPack`, `salePackQty`), que REEMPLAZA la del producto: la regla
 * sale de donde sale el precio. Un renglón descargado antes de esa fecha no trae `sellByPack` y vale la regla del producto.
 * `packPrice` / `packOnly` = el precio por paquete de la oferta que le ganó a ESE cliente (null / false = no hay); también reemplazan a los del producto.
 */
export interface SyncPrice extends PriceFields {
  clientPublicId: string;
  productPublicId: string;
  available?: boolean;
  packQty?: number | null;
  sellByPack?: boolean;
  salePackQty?: number | null;
  packPrice?: number | null;
  packOnly?: boolean;
}

/** La regla de paquete tal como se descarga (en el producto y en el renglón del cliente). */
export interface PackRuleFields {
  packQty?: number | null;
  sellByPack?: boolean;
  salePackQty?: number | null;
  /** Parte 3: el precio total del paquete de la oferta (con él, `packQty` son las unidades de ESE paquete) y si solo se vende así. */
  packPrice?: number | null;
  packOnly?: boolean;
}

/**
 * La regla de paquete de un producto PARA UN CLIENTE con lo descargado (igual que el servidor: la regla sale de donde sale el precio): la de su renglón de
 * `prices` si lo tiene, entera, sin mezclarla con la del producto; si no tiene renglón, la del producto. Un renglón de una descarga vieja (sin `sellByPack`)
 * no dice nada de la regla: vale la del producto.
 * Parte 3: el precio por paquete de la oferta (`packPrice`, `packOnly`) va con el PRECIO: sale del mismo sitio que la regla, y solo si de ahí sale también el
 * precio (un renglón viejo trae su precio pero no su paquete: queda sin precio por paquete, nunca con el del producto, que es de otro precio).
 */
export function packRuleFor(product: PackRuleFields, row: PackRuleFields | null | undefined): { packQty: number | null; sellByPack: boolean; salePackQty: number | null; packPrice: number | null; packOnly: boolean } {
  const src = row && typeof row.sellByPack === 'boolean' ? row : product;
  const priced = src === (row ?? product) && typeof src.packPrice === 'number' && typeof src.packQty === 'number' && src.packQty > 0;
  return {
    packQty: src.packQty ?? null, sellByPack: src.sellByPack === true, salePackQty: src.salePackQty ?? null,
    packPrice: priced ? (src.packPrice as number) : null, packOnly: priced && src.packOnly === true,
  };
}

export interface CodeLabel {
  code?: string | null;
  label?: string | null;
}

/** SalesOfflineMetaDto (lo que usa el teléfono). */
export interface SalesMeta {
  serverTimeUtc?: string;
  generatedAtUtc?: string;
  today?: string;
  maxAgeHours?: number;
  warnAgeHours?: number;
  photosEnabled?: boolean;
  submitMode?: string | null;
  submitWindowMinutes?: number;
  paymentMethods?: CodeLabel[] | null;
  paymentTerms?: CodeLabel[] | null;
  warehouses?: StockWarehouse[] | null;
  sharedConsignees?: SyncConsignee[] | null;
  permissions?: { canPrice?: boolean; canLoosenPayment?: boolean; canOverrideCredit?: boolean; canOverrideOverdue?: boolean } | null;
  portfolioMode?: string | null;
  counts?: { clients?: number; products?: number; offerPhotos?: number; clientsCapped?: boolean } | null;
  maxOrdersPerPush?: number;
  maxPageSize?: number;
}

/**
 * La versión de lo que se guarda de la descarga (productos y precios van como JSON, tal cual llegan). Se sube cuando el servidor agrega campos que el pedido sin
 * conexión necesita: una descarga guardada con una versión menor se vuelve a bajar COMPLETA en cuanto haya señal (`downloadDue`), aunque sea reciente.
 *  - 2 (2026-12-30): `salePackQty` en productos y la regla de paquete por cliente (`packQty`, `sellByPack`, `salePackQty`) en precios.
 *  - 3 (2026-12-30, parte 3): el precio por paquete de la oferta (`packPrice`, `packOnly`) en productos y en precios; con él, `packQty` son las unidades de ese paquete.
 */
export const SALES_CATALOG_VERSION = 3;

/** Lo que el teléfono recuerda de una descarga COMPLETA (se guarda al confirmar la generación). `downloadedAt` es la hora del teléfono (ms). */
export interface SalesDownloadInfo {
  meta: SalesMeta;
  downloadedAt: number;
  /** Con qué versión del catálogo local se guardó (ausente = 1: una descarga de antes del 2026-12-30). */
  catalogVersion?: number;
  clients: number;
  products: number;
  prices: number;
}

// ---------------------------------------------------------------- antigüedad de la descarga (D4)

export type AgeLevel = 'NONE' | 'FRESH' | 'WARN' | 'BLOCKED';

export interface CatalogAge {
  /** NONE = nunca se descargó; FRESH = vigente; WARN = avisar; BLOCKED = no se toman pedidos nuevos. */
  level: AgeLevel;
  /** Horas enteras desde la descarga (0 sin descarga). */
  hours: number;
  warnAt: number;
  maxAt: number;
  downloadedAt: number | null;
}

const validHours = (n: number | null | undefined, min: number, max: number): number | null =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? Math.floor(n) : null;

/**
 * La antigüedad de lo descargado según el reloj del TELÉFONO (descarga y ahora con el mismo reloj, así no importa la diferencia con el servidor). Un reloj que
 * va hacia atrás cuenta como 0 h. Las horas límite salen de `meta` (las de la compañía): sin dato o fuera de rango, 12 y 72.
 */
export function catalogAge(info: SalesDownloadInfo | null | undefined, now: number): CatalogAge {
  const maxAt = validHours(info?.meta?.maxAgeHours, 1, 720) ?? DEFAULT_MAX_AGE_HOURS;
  const warnAt = Math.min(validHours(info?.meta?.warnAgeHours, 1, 720) ?? DEFAULT_WARN_AGE_HOURS, maxAt);
  if (!info || !Number.isFinite(info.downloadedAt)) return { level: 'NONE', hours: 0, warnAt, maxAt, downloadedAt: null };
  const exact = Math.max(0, now - info.downloadedAt) / 3_600_000;
  const level: AgeLevel = exact >= maxAt ? 'BLOCKED' : exact >= warnAt ? 'WARN' : 'FRESH';
  return { level, hours: Math.floor(exact), warnAt, maxAt, downloadedAt: info.downloadedAt };
}

/** ¿Se puede EMPEZAR un pedido nuevo sin conexión con esta descarga? (editar uno ya guardado sí se puede aunque esté vieja: el servidor revisa todo). */
export function canStartLocalOrder(age: CatalogAge): boolean {
  return age.level === 'FRESH' || age.level === 'WARN';
}

/** ¿Lo descargado se guardó con una versión anterior del catálogo local? (le faltan campos: hay que bajarlo otra vez completo). */
export function catalogOutdated(info: SalesDownloadInfo | null | undefined): boolean {
  return !!info && (info.catalogVersion ?? 1) < SALES_CATALOG_VERSION;
}

/**
 * ¿Toca descargar otra vez? Solo con señal: nunca se descargó, lo descargado tiene `everyHours` o más, o se guardó con una versión anterior del catálogo local
 * (2026-12-30). Mientras no se pueda bajar, lo que hay se sigue usando: sin los campos nuevos vale la regla del producto, como antes.
 */
export function downloadDue(info: SalesDownloadInfo | null | undefined, now: number, online: boolean, everyHours = AUTO_REFRESH_HOURS): boolean {
  if (!online) return false;
  if (!info || !Number.isFinite(info.downloadedAt)) return true;
  if (catalogOutdated(info)) return true;
  return Math.max(0, now - info.downloadedAt) >= everyHours * 3_600_000;
}

/** ¿Se usa el modo sin conexión para un pedido NUEVO? Con el permiso, sin señal o si el vendedor lo pidió (con señal, el envío inmediato de siempre). */
export function localModeFor(o: { hasPermission: boolean; online: boolean; preferLocal: boolean; resumingLocal: boolean; hasServerDraft: boolean }): boolean {
  if (o.resumingLocal) return true;
  if (o.hasServerDraft || !o.hasPermission) return false;
  return !o.online || o.preferLocal;
}

// ---------------------------------------------------------------- estados del pedido en el teléfono (§5.4 del diseño)

export const LOCAL_STATES = ['LOCAL_DRAFT', 'PENDING', 'SENDING', 'SENT', 'AWAITING_AUTH', 'NEEDS_CONFIRM', 'NEEDS_ATTENTION', 'DISCARDED'] as const;
export type LocalOrderState = (typeof LOCAL_STATES)[number];

/**
 * LOCAL_DRAFT = borrador local (a medias; solo «Guardar para enviar» lo pasa a PENDING). PENDING = listo, «Pendiente de enviar». SENDING, SENT, AWAITING_AUTH,
 * NEEDS_CONFIRM y NEEDS_ATTENTION los pone la sincronización (Lote 268). DISCARDED = descartado.
 */
const TRANSITIONS: Record<LocalOrderState, readonly LocalOrderState[]> = {
  LOCAL_DRAFT: ['PENDING', 'DISCARDED'],
  PENDING: ['SENDING', 'DISCARDED'],
  // Lote 268: lo que devuelve el servidor por pedido (o la vuelta al estado anterior si el envío no llegó: sin señal, error del servidor, respuesta parcial)
  SENDING: ['SENT', 'AWAITING_AUTH', 'NEEDS_CONFIRM', 'NEEDS_ATTENTION', 'PENDING', 'DISCARDED'],
  NEEDS_CONFIRM: ['SENDING', 'PENDING', 'DISCARDED'],
  NEEDS_ATTENTION: ['SENDING', 'PENDING', 'DISCARDED'],
  // Lote 268: la sincronización vuelve a preguntar por él (autorizada → enviada; rechazada → falta confirmar o requiere atención)
  AWAITING_AUTH: ['SENDING', 'SENT', 'NEEDS_CONFIRM', 'NEEDS_ATTENTION', 'DISCARDED'],
  SENT: [],
  DISCARDED: [],
};

export function isLocalState(v: unknown): v is LocalOrderState {
  return typeof v === 'string' && (LOCAL_STATES as readonly string[]).includes(v);
}

/** ¿Se puede pasar de un estado a otro? Quedarse igual siempre se puede (repetir una escritura). */
export function canTransition(from: LocalOrderState, to: LocalOrderState): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

/** Sin enviar: lo que se perdería si se borra el teléfono (cuenta para «Tienes N pedidos sin enviar» y bloquea el cierre de sesión). */
export function isUnsent(state: LocalOrderState): boolean {
  return state === 'LOCAL_DRAFT' || state === 'PENDING' || state === 'SENDING' || state === 'NEEDS_CONFIRM' || state === 'NEEDS_ATTENTION';
}

/** ¿Se abre en el asistente para corregirlo? (no mientras se envía, ni lo ya enviado, esperando autorización o descartado). */
export function isEditable(state: LocalOrderState): boolean {
  return state === 'LOCAL_DRAFT' || state === 'PENDING' || state === 'NEEDS_CONFIRM' || state === 'NEEDS_ATTENTION';
}

/** Clave de i18n del aviso: 'NONE' (nada), 'ONE' («Tienes 1 pedido sin enviar») o 'MANY' («Tienes N pedidos sin enviar»). */
export function unsentNoticeKey(count: number): 'NONE' | 'ONE' | 'MANY' {
  return count <= 0 ? 'NONE' : count === 1 ? 'ONE' : 'MANY';
}

// ---------------------------------------------------------------- el pedido local

/** Un motivo que devolvió el servidor (Lote 268 lo llena con SalesOfflineProblemDto). */
export interface LocalProblem {
  code: string;
  message: string;
  field?: string | null;
  lineNo?: number | null;
  productPublicId?: string | null;
  ordered?: number | null;
  available?: number | null;
  oldPrice?: number | null;
  newPrice?: number | null;
  actions?: string[] | null;
}

/** Lo que el asistente deja guardado (se vuelve a abrir tal cual y de aquí se arma lo que viaja). */
export interface LocalOrderDraft {
  wizard: WizardState;
  /** El «Motivo» tal cual se escribió (Lote 260) y lo que viaja en paymentChangeNote (solo con una forma más flexible escogida ahora). */
  payNote: string;
  paymentChangeNote: string | null;
  /** La firma dibujada (data URL PNG) o null. */
  signature: string | null;
  /** D6: «Si falta, dejar en backorder». */
  allowBackorder: boolean;
  /** D8: «Pedir autorización al sincronizar» si el cliente está bloqueado por vencido (con su nota). */
  requestAuthorization: { note: string } | null;
  /** El último paso que se guardó (para retomar ahí). */
  lastStep: WizardStep;
  /** Lote 268 (resolver un motivo): autorizar el crédito excedido (con orders.credit_override). */
  overrideCredit?: boolean;
  /** Lote 268: autorizar el vencido y solicitar (con orders.overdue_override). */
  overrideOverdue?: boolean;
  /** Lote 268: el vendedor aceptó los precios que subieron desde la descarga (D5). */
  acceptNewPrices?: boolean;
}

/**
 * Lote 268 — lo que la sincronización recuerda de un pedido (columna sync_json). Nada de esto viaja al servidor.
 *  - attempts / nextAttemptAt: reintentos sin señal o con error del servidor (backoff; «Sincronizar» a mano no espera).
 *  - prevState: el estado antes de «Enviando» (si el envío no llega, vuelve a ese).
 *  - attempted: alguna vez salió del teléfono (aunque no llegara la respuesta): descartarlo pasa por el servidor.
 *  - discardRequested: el vendedor lo descartó y falta avisar al servidor (cancela el borrador propio).
 *  - resolution: SERVER_VERSION = se dejó la versión de la oficina (D12) y el pedido del teléfono se cerró.
 *  - lastError: NETWORK | SERVER (el último intento que no llegó), para el texto de la tarjeta.
 *  - serverTotal: el total que calculó el servidor (con envío), si lo devolvió.
 *  - checkedAt: la última vez que el servidor lo revisó (para no volver a preguntar a cada rato por uno que espera autorización).
 *  - deviceSignature (2026-12-30): la firma del teléfono para UNA revisión del pedido (utils/deviceKeyRules.ts). Es lo único de aquí que viaja: con ella la
 *    sincronización automática lo manda en SUBMIT sin pedir nada. Si el pedido se edita (la revisión sube) deja de valer y se borra.
 *  - deviceRejected: el motivo con que el servidor no aceptó la firma (device_signature_invalid, device_key_revoked…): se confirma con la contraseña o la huella.
 */
export interface LocalSync {
  attempts?: number;
  nextAttemptAt?: number;
  prevState?: LocalOrderState | null;
  attempted?: boolean;
  discardRequested?: boolean;
  resolution?: 'SERVER_VERSION' | null;
  lastError?: 'NETWORK' | 'SERVER' | null;
  serverTotal?: number | null;
  checkedAt?: number;
  deviceSignature?: StoredDeviceSignature | null;
  deviceRejected?: string | null;
}

export type LocalConfirmation = 'BIOMETRIC' | 'NONE';

export interface LocalOrder {
  key: string;
  tenantId: number;
  userId: number;
  revision: number;
  state: LocalOrderState;
  draft: LocalOrderDraft;
  problems: LocalProblem[];
  serverPublicId: string | null;
  number: string | null;
  serverUpdatedAtUtc: string | null;
  /** Cuándo se tomó (al «Guardar para enviar» la primera vez), ISO UTC. */
  capturedAt: string | null;
  createdAt: number;
  updatedAt: number;
  catalogGeneratedAtUtc: string | null;
  localConfirmation: LocalConfirmation;
  clientPublicId: string | null;
  clientName: string;
  estimatedTotal: number;
  /** La última revisión que llegó al servidor (Lote 268). */
  lastSentRevision: number | null;
  /** Lote 268: lo que recuerda la sincronización (opcional: los pedidos del Lote 267 no lo traen). */
  sync?: LocalSync;
}

/** El contenido que cuenta para la revisión (lo que cambiaría la orden en el servidor). */
function contentOf(d: LocalOrderDraft): string {
  const w = d.wizard;
  return JSON.stringify([
    w.clientPublicId, w.warehousePublicId, w.isUrgent, w.notes, w.paymentMethod, w.paymentTerm, w.isConsignment, w.deliveryMode,
    w.deliveryMode === 'DELIVERY' ? w.consigneePublicId : null, w.requiredDate, w.authorizedByName.trim(),
    // requerimiento 9: lo por confirmar también cuenta
    w.cart.map((l) => [l.productPublicId, l.quantity.trim(), l.price, (l.pending ?? '').trim()]), d.paymentChangeNote, d.signature, d.allowBackorder, d.requestAuthorization?.note ?? null,
    d.overrideCredit === true, d.overrideOverdue === true, d.acceptNewPrices === true,
    w.orderMedium ?? '',   // 2026-12-15: el medio del pedido
  ]);
}

export function sameContent(a: LocalOrderDraft, b: LocalOrderDraft): boolean {
  return contentOf(a) === contentOf(b);
}

export interface LocalOrderInput {
  key: string;
  tenantId: number;
  userId: number;
  draft: LocalOrderDraft;
  now: number;
  catalogGeneratedAtUtc: string | null;
  estimatedTotal: number;
}

/** Un pedido nuevo en el teléfono: revisión 1, borrador local. */
export function newLocalOrder(i: LocalOrderInput): LocalOrder {
  return {
    key: i.key, tenantId: i.tenantId, userId: i.userId, revision: 1, state: 'LOCAL_DRAFT', draft: i.draft, problems: [], serverPublicId: null, number: null,
    serverUpdatedAtUtc: null, capturedAt: null, createdAt: i.now, updatedAt: i.now, catalogGeneratedAtUtc: i.catalogGeneratedAtUtc, localConfirmation: 'NONE',
    clientPublicId: i.draft.wizard.clientPublicId, clientName: clientNameOf(i.draft.wizard), estimatedTotal: round2(i.estimatedTotal), lastSentRevision: null,
  };
}

/**
 * Guardar otra vez un pedido que ya existe. Si el contenido cambió, la revisión sube (el servidor reemplaza el borrador con la mayor); si no, se queda igual.
 * Un pedido listo o con motivos que se edita vuelve a PENDING (los motivos viejos se borran: el servidor lo vuelve a revisar); un borrador local sigue borrador.
 */
export function reviseLocalOrder(prev: LocalOrder, draft: LocalOrderDraft, now: number, estimatedTotal: number, catalogGeneratedAtUtc: string | null): LocalOrder {
  const changed = !sameContent(prev.draft, draft);
  const reopen = changed && (prev.state === 'NEEDS_ATTENTION' || prev.state === 'NEEDS_CONFIRM');
  return {
    ...prev,
    // Lote 268: corregido = se vuelve a intentar enseguida (sin esperar el backoff de los envíos que no llegaron)
    // 2026-12-30: editado = la firma del teléfono ya no vale (era de la revisión anterior): se borra y se vuelve a pedir al guardar
    ...(changed && prev.sync ? { sync: { ...prev.sync, attempts: 0, nextAttemptAt: 0, lastError: null, deviceSignature: null, deviceRejected: null } } : {}),
    draft,
    revision: changed ? prev.revision + 1 : prev.revision,
    state: reopen ? 'PENDING' : prev.state,
    problems: changed ? [] : prev.problems,
    updatedAt: now,
    catalogGeneratedAtUtc: changed ? catalogGeneratedAtUtc ?? prev.catalogGeneratedAtUtc : prev.catalogGeneratedAtUtc,
    clientPublicId: draft.wizard.clientPublicId,
    clientName: clientNameOf(draft.wizard) || prev.clientName,
    estimatedTotal: round2(estimatedTotal),
  };
}

/** «Guardar para enviar»: el pedido queda listo (PENDING) con la confirmación del teléfono; la fecha de captura es la primera vez que se dejó listo. */
export function markReady(order: LocalOrder, now: number, confirmation: LocalConfirmation): LocalOrder {
  const state: LocalOrderState = canTransition(order.state, 'PENDING') ? 'PENDING' : order.state;
  return { ...order, state, localConfirmation: confirmation, capturedAt: order.capturedAt ?? new Date(now).toISOString(), updatedAt: now };
}

function clientNameOf(w: WizardState): string {
  const label = (w.clientLabel ?? '').trim();
  const i = label.indexOf(' · ');
  return i >= 0 ? label.slice(i + 3).trim() : label;
}

/** Lo que se retoma de un pedido local: el estado del asistente, el motivo, la firma y en qué paso. */
export function resumeLocal(order: LocalOrder): { wizard: WizardState; payNote: string; signature: string | null; step: WizardStep } {
  const w = order.draft.wizard;
  const steps: WizardStep[] = ['CLIENT', 'PRODUCTS', 'DELIVERY', 'AUTHORIZATION'];
  let step: WizardStep;
  if (order.state !== 'LOCAL_DRAFT') step = 'AUTHORIZATION';
  else if (!w.clientPublicId) step = 'CLIENT';
  else if (w.cart.length === 0) step = 'PRODUCTS';
  else step = steps[Math.min(steps.indexOf(order.draft.lastStep) + 1, steps.length - 1)] ?? 'AUTHORIZATION';
  return { wizard: { ...w, orderPublicId: null, number: null }, payNote: order.draft.payNote, signature: order.draft.signature, step };
}

/** Suma estimada de los pedidos SIN ENVIAR del mismo cliente (sin contar `exceptKey`): el teléfono la resta del crédito disponible (riesgo de contarlo dos veces). */
export function pendingTotalFor(orders: readonly LocalOrder[], clientPublicId: string | null, exceptKey: string | null): number {
  if (!clientPublicId) return 0;
  return round2(orders.filter((o) => o.key !== exceptKey && o.clientPublicId === clientPublicId && isUnsent(o.state)).reduce((a, o) => a + o.estimatedTotal, 0));
}

export function unsentCount(orders: readonly LocalOrder[]): number {
  return orders.filter((o) => isUnsent(o.state)).length;
}

/** Los pedidos de la lista, los más recientes primero (los sin enviar arriba). */
export function sortLocalOrders(orders: readonly LocalOrder[]): LocalOrder[] {
  return [...orders].sort((a, b) => Number(isUnsent(b.state)) - Number(isUnsent(a.state)) || b.updatedAt - a.updatedAt);
}

// ---------------------------------------------------------------- lo que viaja al servidor (POST /sync/sales/orders, Lote 268)

const num = (text: string): number | null => {
  const clean = (text ?? '').trim().replace(',', '.');
  if (clean === '' || !/^\d+(\.\d+)?$/.test(clean)) return null;
  return Number(clean);
};

/** Requerimiento 7: el precio ajustado escrito en la línea (null = no hay; el de lista manda). Copia de effectivePrice de salesOrderRules (aquí solo `import type`). */
const typedPriceOf = (l: Pick<CartLine, 'typedPrice'>): number | null => {
  const n = num(l.typedPrice ?? '');
  return n !== null && n >= 0 ? n : null;
};

/** El base64 de la firma (sin «data:image/png;base64,»). */
export function signatureData(dataUrl: string | null | undefined): string {
  return (dataUrl ?? '').replace(/^data:image\/\w+;base64,/, '').trim();
}

/**
 * Parte 3: el paquete de la oferta con que el teléfono calculó el descuento de la línea (el servidor compara el NETO y avisa con `price_lowered` si hoy da otro).
 * Solo si la línea lo trae: las de siempre viajan igual que antes.
 */
function expectedPackPart(l: Pick<CartLine, 'offerPackQty' | 'offerPackPrice'>): { expectedPackQty?: number; expectedPackPrice?: number } {
  const pack = offerPack(l.offerPackQty, l.offerPackPrice);
  return pack ? { expectedPackQty: pack.qty, expectedPackPrice: pack.price } : {};
}

/** SalesOfflineOrderRequest de un pedido local (sin la confirmación del servidor, que va una vez por envío). El precio esperado es el que se mostró. */
export function toPushOrder(o: LocalOrder) {
  const d = o.draft;
  const w = d.wizard;
  const sig = signatureData(d.signature);
  return {
    clientOrderKey: o.key,
    revision: o.revision,
    capturedAtUtc: o.capturedAt ?? new Date(o.updatedAt).toISOString(),
    catalogGeneratedAtUtc: o.catalogGeneratedAtUtc ?? undefined,
    serverUpdatedAtUtc: o.serverUpdatedAtUtc ?? undefined,
    clientPublicId: w.clientPublicId ?? undefined,
    warehousePublicId: w.warehousePublicId ?? undefined,
    isUrgent: w.isUrgent,
    notes: w.notes,
    paymentMethod: w.paymentMethod || undefined,
    paymentTerm: w.paymentTerm || undefined,
    paymentChangeNote: d.paymentChangeNote ?? undefined,
    isConsignment: w.isConsignment,
    deliveryMode: w.deliveryMode,
    consigneePublicId: w.deliveryMode === 'DELIVERY' ? w.consigneePublicId ?? undefined : undefined,
    requiredDate: w.requiredDate.trim() || undefined,
    authorizedByName: w.authorizedByName.trim() || undefined,
    // 2026-12-15: el medio del pedido (vacío = sin medio; al reemplazar un borrador ya subido, el servidor lo quita)
    orderMedium: w.orderMedium || undefined,
    signaturePngBase64: sig || undefined,
    // requerimiento 7: el precio AJUSTADO viaja como unitPrice (el servidor lo revisa con el mínimo); si no, el esperado es el que se mostró
    lines: w.cart.map((l) => {
      const adjusted = typedPriceOf(l);
      // requerimiento 9: lo por confirmar viaja con la línea (el servidor reserva y cobra solo lo confirmado)
      const pending = num(l.pending ?? '');
      const pendingPart = pending !== null && pending > 0 ? { pendingQuantity: pending } : {};
      return adjusted !== null
        ? { productPublicId: l.productPublicId, quantity: num(l.quantity) ?? undefined, unitPrice: adjusted, ...pendingPart }
        : { productPublicId: l.productPublicId, quantity: num(l.quantity) ?? undefined, expectedUnitPrice: l.price ?? undefined, ...pendingPart, ...expectedPackPart(l) };
    }),
    expectedTotal: o.estimatedTotal,
    allowBackorder: d.allowBackorder,
    overrideCredit: d.overrideCredit === true,
    overrideOverdue: d.overrideOverdue === true,
    acceptNewPrices: d.acceptNewPrices === true,
    requestAuthorization: d.requestAuthorization ? { note: d.requestAuthorization.note.trim() } : undefined,
    localConfirmation: o.localConfirmation,
  };
}

// ---------------------------------------------------------------- la cartera descargada

/** Sin tildes ni mayúsculas (para buscar en la cartera sin conexión). */
export function foldText(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** El texto de búsqueda de un cliente: código, nombre y cadena. */
export function clientSearchText(c: SyncClient): string {
  return foldText([c.code, c.name, c.chainName].filter(Boolean).join(' '));
}

/** Buscar en la cartera (código, nombre o cadena; sin tildes); vacío = los primeros por nombre. */
export function searchClients(clients: readonly SyncClient[], q: string, limit = 30): SyncClient[] {
  const n = foldText(q);
  const hits = n === '' ? [...clients] : clients.filter((c) => clientSearchText(c).includes(n));
  return hits.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '') || (a.code ?? '').localeCompare(b.code ?? '')).slice(0, limit);
}

/** La ficha del cliente para el asistente (la misma forma que GET /clients/{id}). */
export function clientForOrder(c: SyncClient) {
  const a = c.physicalAddress;
  return {
    publicId: c.publicId,
    code: c.code ?? '',
    name: c.name ?? '',
    status: c.status ?? '',
    paymentTerm: c.paymentTerm ?? null,
    physicalAddress: a ? { publicId: a.publicId, line1: a.line1 ?? null, line2: null, city: a.city ?? null, postalCode: a.postalCode ?? null, isActive: true } : null,
    requireOrderSignature: c.requireOrderSignature === true,
  };
}

/** Consignatarios a donde se puede entregar: los propios del cliente y los compartidos de la compañía (sin repetir), como GET /locations?includeShared. */
export function consigneeOptions(c: SyncClient | null | undefined, shared: readonly SyncConsignee[] | null | undefined): { publicId: string; name: string; address: string }[] {
  const seen = new Set<string>();
  const out: { publicId: string; name: string; address: string }[] = [];
  for (const l of [...(c?.consignees ?? []), ...(shared ?? [])]) {
    if (!l?.publicId || seen.has(l.publicId)) continue;
    seen.add(l.publicId);
    out.push({ publicId: l.publicId, name: l.name ?? '', address: [l.line1, [l.city, l.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ') });
  }
  return out;
}

/** El vencido descargado en la forma de GET /clients/{id}/receivable (para el mismo chip del Lote 257). */
export function receivableFromSync(o: SyncOverdue | null | undefined): ClientReceivableLike | null {
  if (!o) return null;
  return {
    snapshot: o.cutoffDate ? { hasData: true, cutoffDate: o.cutoffDate, stale: o.stale === true } : null,
    overdue: o.overdue ?? 0,
    oldestOverdueDays: o.oldestDays ?? null,
    guard: { decision: o.decision ?? 'NONE', overdueCounted: o.overdue ?? 0, oldestOverdueDays: o.oldestDays ?? null, stale: o.stale === true, message: o.message ?? null },
  };
}

// ---------------------------------------------------------------- el catálogo de un cliente (precio general + su excepción)

export interface LocalCatalogItem {
  productPublicId: string;
  sku: string;
  name: string;
  brand: string | null;
  isKit: boolean;
  kitAdjustable: boolean;
  isPromotion: boolean;
  promoFrom: string | null;
  promoTo: string | null;
  price: number | null;
  priceSource: string | null;
  imagePublicId: string | null;
  /** 2026-12-15 (requerimiento 6): el paquete y si se vende solo por paquete (lo descargado; un catálogo de antes no lo trae = de a uno). */
  packQty: number | null;
  sellByPack: boolean;
  /** 2026-12-30: unidades del paquete de venta de la regla que va con el precio de ESTE cliente (null = se vende suelto, o descarga de antes). */
  salePackQty: number | null;
  /** 2026-12-30 (parte 3): el precio total del paquete de la oferta que dio el precio de ESTE cliente (null = sin precio por paquete) y si solo se vende así. */
  packPrice: number | null;
  packOnly: boolean;
  /** 2026-12-15 (requerimiento 7): el ajuste del vendedor y su mínimo (lo descargado en el renglón del cliente; un catálogo de antes no lo trae = sin ajuste). */
  priceAdjustable: boolean;
  minPrice: number | null;
}

export interface LocalCatalog {
  clientPublicId: string | null;
  brands: { brand: string | null; offers: LocalCatalogItem[]; products: LocalCatalogItem[] }[];
  photosEnabled: boolean;
  clientPaymentTerm?: string | null;
  clientPaymentTermLabel?: string | null;
  allowedPaymentOptions?: PaymentOption[] | null;
  paymentOptions?: PaymentOption[] | null;
  canLoosenPayment?: boolean;
}

const ordinalUpper = (a: string, b: string) => {
  const x = a.toUpperCase();
  const y = b.toUpperCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * El catálogo del pedido de UN cliente con lo descargado, igual que GET sales-orders/catalog?clientPublicId= (SalesCatalogService.CatalogAsync): el precio es su
 * renglón en `prices` o, si no tiene, el general; un renglón con available = false lo quita; un producto con soldToAll = false solo sale con su renglón. La regla
 * de paquete sale de donde sale el precio (`packRuleFor`, 2026-12-30). Marcas
 * por nombre sin mayúsculas (las sin marca al final), cada una con sus ofertas (lo que se presenta en oferta) y su lista (sin los kits de oferta), por SKU.
 */
export function clientCatalog(products: readonly SyncProduct[], rows: readonly SyncPrice[], client: SyncClient | null, photosEnabled: boolean): LocalCatalog {
  const own = new Map<string, SyncPrice>();
  for (const r of rows) if (!client || r.clientPublicId === client.publicId) own.set(r.productPublicId, r);
  const items: { p: SyncProduct; f: PriceFields & PackRuleFields }[] = [];
  for (const p of products) {
    const r = own.get(p.publicId);
    if (r) {
      if (r.available === false) continue;
      items.push({ p, f: r });
    } else if (p.soldToAll !== false) items.push({ p, f: p });
  }
  const groups = new Map<string | null, { p: SyncProduct; f: PriceFields & PackRuleFields }[]>();
  for (const it of items) {
    const key = (it.p.brand ?? '').trim() === '' ? null : (it.p.brand as string).trim().toUpperCase();
    const g = groups.get(key) ?? [];
    g.push(it);
    groups.set(key, g);
  }
  const item = (p: SyncProduct, f: PriceFields & PackRuleFields): LocalCatalogItem => ({
    productPublicId: p.publicId, sku: p.sku ?? '', name: p.name ?? '', brand: p.brand ?? null, isKit: p.isKit === true, kitAdjustable: p.kitAdjustable === true,
    isPromotion: f.isPromotion === true, promoFrom: f.offerValidFrom ?? null, promoTo: f.offerValidTo ?? null, price: f.price ?? null, priceSource: f.priceSource ?? null,
    imagePublicId: p.imagePublicId ?? null,
    ...packRuleFor(p, f === p ? null : f),
    priceAdjustable: f.priceAdjustable === true, minPrice: f.minPrice ?? null,
  });
  const keys = [...groups.keys()].sort((a, b) => (a === null ? 1 : 0) - (b === null ? 1 : 0) || (a !== null && b !== null ? ordinalUpper(a, b) : 0));
  const brands = keys.map((key) => {
    const all = [...(groups.get(key) ?? [])].sort((a, b) => ordinalUpper(a.p.sku ?? '', b.p.sku ?? ''));
    let label: string | null = null;
    if (key !== null) {
      const counts = new Map<string, number>();
      for (const it of all) { const b = (it.p.brand ?? '').trim(); counts.set(b, (counts.get(b) ?? 0) + 1); }
      label = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0][0];
    }
    return {
      brand: label,
      offers: all.filter((x) => x.f.isPromotion === true).map((x) => item(x.p, x.f)),
      products: all.filter((x) => x.p.isOfferKit !== true).map((x) => item(x.p, x.f)),
    };
  }).filter((b) => b.offers.length + b.products.length > 0);
  return {
    clientPublicId: client?.publicId ?? null,
    brands,
    photosEnabled,
    clientPaymentTerm: client?.paymentTerm ?? null,
    clientPaymentTermLabel: client?.paymentTermLabel ?? null,
    allowedPaymentOptions: client?.allowedPaymentOptions ?? null,
    paymentOptions: client?.paymentOptions ?? null,
    canLoosenPayment: client?.canLoosenPayment === true,
  };
}

// ---------------------------------------------------------------- total, crédito (D7, D14)

export interface EstimatedTotals {
  /** El NETO: importe − descuento por paquete (parte 3). */
  subtotal: number;
  /** 2026-12-30 (parte 3): el ahorro por paquete del pedido, ya restado del subtotal (0 = no hay). */
  discount: number;
  tax: number;
  total: number;
  /** El cliente tiene una exención PARCIAL: el IVU real puede ser menor que el estimado. */
  taxPartial: boolean;
  /** El cliente está exento de todo el IVU. */
  taxExempt: boolean;
}

/**
 * «Total estimado» sin conexión (D14): subtotal (cantidad × precio descargado) + IVU por producto (tasa descargada, redondeo por línea) según la exención del
 * cliente. El envío NO se estima: lo calcula el servidor al enviar.
 * Parte 3 (O25): con el precio por paquete de la oferta, cada renglón resta su descuento (la misma cuenta del servidor, `packDiscount`) y el IVU va sobre el NETO.
 * Un precio escrito a mano (distinto del de lista) no lleva descuento por paquete.
 */
export function estimateTotals(cart: readonly CartLine[], taxRates: Readonly<Record<string, number>>, taxExempt: string | null | undefined): EstimatedTotals {
  const exempt = (taxExempt ?? '').trim().toUpperCase();
  let subtotal = 0;
  let discount = 0;
  let tax = 0;
  for (const l of cart) {
    const total = num(l.quantity);
    const pending = num(l.pending ?? '');
    // requerimiento 9: solo lo confirmado suma (lo por confirmar no se cobra hasta confirmarse)
    const q = total === null ? null : Math.max(0, total - (pending !== null && pending > 0 ? pending : 0));
    const price = typedPriceOf(l) ?? l.price;   // requerimiento 7: con el precio ajustado
    if (q === null || price === null) continue;
    const typed = typedPriceOf(l);
    const off = typed !== null && typed !== l.price ? 0 : packDiscount(q, price, offerPack(l.offerPackQty, l.offerPackPrice));
    const amount = Math.round((Math.round(q * price * 10_000) / 10_000 - off) * 10_000) / 10_000;   // el neto del renglón
    subtotal += amount;
    discount += off;
    const rate = taxRates[l.productPublicId] ?? 0;
    if (exempt !== 'ALL' && rate > 0) tax += round2((amount * rate) / 100);
  }
  subtotal = round2(subtotal);
  discount = round2(discount);
  tax = round2(tax);
  return { subtotal, discount, tax, total: round2(subtotal + tax), taxPartial: exempt === 'PARTIAL', taxExempt: exempt === 'ALL' };
}

export interface CreditEstimate {
  limit: number;
  /** Disponible según la descarga menos los otros pedidos sin enviar del mismo cliente. */
  available: number;
  /** Lo que quedaría después de este pedido (negativo = se pasa). */
  afterOrder: number;
  exceeded: boolean;
  pendingOthers: number;
}

/** El crédito ESTIMADO (D7: solo avisa; el servidor decide al enviar). null si el cliente no tiene límite. */
export function creditEstimate(credit: SyncCredit | null | undefined, pendingOthers: number, orderTotal: number): CreditEstimate | null {
  if (!credit || typeof credit.limit !== 'number') return null;
  const base = typeof credit.available === 'number' ? credit.available : credit.limit - (credit.exposure ?? 0);
  const available = round2(base - pendingOthers);
  const afterOrder = round2(available - orderTotal);
  return { limit: credit.limit, available, afterOrder, exceeded: afterOrder < 0, pendingOthers: round2(pendingOthers) };
}

/** Las tasas de IVU por producto (para el total estimado). */
export function taxRatesOf(products: readonly SyncProduct[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of products) if (typeof p.taxRatePct === 'number' && p.taxRatePct > 0) out[p.publicId] = p.taxRatePct;
  return out;
}

/** Formas de pago y términos de la compañía (la lista de siempre, para el selector LEGACY). */
export function lookupOptions(list: readonly CodeLabel[] | null | undefined): { code: string; label: string }[] {
  return (list ?? []).filter((o) => (o.code ?? '').trim() !== '').map((o) => ({ code: o.code as string, label: (o.label ?? '').trim() || (o.code as string) }));
}

// ---------------------------------------------------------------- la descarga por páginas

/** El siguiente cursor de una página (null = se terminó). Un cursor repetido corta el ciclo (el servidor nunca debería mandarlo). */
export function nextCursor(page: { nextCursor?: string | null } | null | undefined, previous: string | null): string | null {
  const c = page?.nextCursor ?? null;
  if (!c || c === previous) return null;
  return c;
}

export type DownloadPhase = 'META' | 'CLIENTS' | 'PRODUCTS' | 'PRICES' | 'STOCK';

/** Porcentaje aproximado de la descarga (clientes y productos con los conteos de meta; precios y existencias al final). */
export function downloadPercent(phase: DownloadPhase, done: number, counts: { clients?: number; products?: number } | null | undefined): number {
  const share: Record<DownloadPhase, [number, number]> = { META: [0, 5], CLIENTS: [5, 35], PRODUCTS: [35, 65], PRICES: [65, 92], STOCK: [92, 100] };
  const [from, to] = share[phase];
  const total = phase === 'CLIENTS' ? counts?.clients ?? 0 : phase === 'PRODUCTS' ? counts?.products ?? 0 : 0;
  const frac = total > 0 ? Math.min(1, done / total) : 0;
  return Math.round(from + (to - from) * frac);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------- precio por paquete en la oferta (parte 3)
// COPIA de `offerPack` y `packDiscount` de salesOrderRules.ts (este archivo solo puede importar tipos de allí): la misma cuenta del servidor (PackPriceRules), con
// enteros. scripts/test-sales-order.mjs comprueba que las copias den lo mismo. Si cambia la regla, cambia en los tres sitios.

function offerPack(qty: number | null | undefined, price: number | null | undefined): { qty: number; price: number } | null {
  return typeof qty === 'number' && qty > 0 && typeof price === 'number' && price >= 0 ? { qty, price } : null;
}

/** El descuento por paquete de un renglón, a centavos: paquetes completos × (N × precio por unidad − precio del paquete); 0 si el paquete no rebaja. */
export function packDiscount(quantity: number, unitPrice: number, pack: { qty: number; price: number } | null): number {
  if (!pack || !(quantity > 0)) return 0;
  const roundDiv = (n: number, d: number) => Math.floor((n + d / 2) / d);
  const n = Math.round(pack.qty * 1000);
  if (n <= 0) return 0;
  const packs = Math.floor(Math.round(quantity * 1000) / n);
  if (packs <= 0) return 0;
  const loose = n * Math.round(unitPrice * 10_000);
  const price = Math.round(pack.price * 10_000) * 1000;
  if (price >= Math.min(roundDiv(loose, 100_000) * 100_000, roundDiv(loose, 1000) * 1000)) return 0;
  const saving = loose - price;
  const whole = Math.floor(saving / 100_000);
  return (packs * whole + roundDiv(packs * (saving - whole * 100_000), 100_000)) / 100;
}
