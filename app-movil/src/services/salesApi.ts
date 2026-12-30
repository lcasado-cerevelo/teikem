import { Platform } from 'react-native';
import { api } from '@config/axios';
import type { StockInput } from '@utils/salesStockRules';
import type { PaymentCatalog } from '@utils/paymentOptionsRules';
import type { SubmitAuthInfo } from '@utils/submitAuthRules';

// Lote 226 (P4) — el PEDIDO desde el teléfono del vendedor: los mismos endpoints del pedido guiado de la web (Lotes 221-223). Cada llamada lleva la compañía
// (`tenantId`: decide con qué token se firma) y `silentForbidden`: un 403 lo muestra la pantalla (sin el aviso general que corta el trabajo).
// Permisos (los exige el servidor): catálogo y lista sales.view; borrador, firma, comprobar y enviar sales.create; alta mínima clients.create_basic (o clients.create).
// Sin modo sin señal (decisión del plan, §1.6): el borrador se guarda en el servidor en cada paso; sin señal la pantalla avisa y no avanza.

const opts = (tenantId: number) => ({ tenantId, silentForbidden: true });

// ---------------------------------------------------------------- tipos (subconjunto de los DTO del API; ver web-app/openapi.json)

export interface SalesCatalogItem {
  productPublicId: string;
  sku: string;
  name: string;
  brand?: string | null;
  isKit?: boolean;
  kitAdjustable?: boolean;
  isPromotion?: boolean;
  promoFrom?: string | null;
  promoTo?: string | null;
  price?: number | null;
  priceSource?: string | null;
  imagePublicId?: string | null;
  /** 2026-12-15 (requerimiento 6): unidades por paquete y si se vende SOLO por paquete (la cantidad va en múltiplos de packQty). */
  packQty?: number | null;
  sellByPack?: boolean;
  /**
   * 2026-12-30 (venta por paquete en los precios): la regla sale del PRECIO resuelto para el cliente. Con `sellByPack`, `salePackQty` = unidades del paquete de
   * venta (y `packQty` trae lo mismo); sin regla, `salePackQty` = null (se vende suelto) y `packQty` es solo el empaque de despacho (ayuda).
   */
  salePackQty?: number | null;
  /**
   * 2026-12-30 (precio por paquete en la oferta): si la oferta que dio el precio trae paquete con precio, `packPrice` = el precio TOTAL de un paquete de `packQty`
   * unidades (null = no hay) y `packOnly` = solo se vende por paquete. El renglón va al precio por unidad y cada paquete completo descuenta la diferencia.
   */
  packPrice?: number | null;
  packOnly?: boolean;
  /** 2026-12-15 (requerimiento 7): el vendedor puede bajar el precio de esta línea hasta `minPrice` (combinación producto + cliente con ajuste permitido). */
  priceAdjustable?: boolean;
  minPrice?: number | null;
}

export interface SalesCatalogBrand {
  brand: string | null;
  offers: SalesCatalogItem[];
  products: SalesCatalogItem[];
}

/** Lote 260: con cliente, también las formas de pago (lista corta, completa, la del perfil y si quien pregunta puede aflojar; ver paymentOptionsRules.ts). */
export interface SalesCatalog extends PaymentCatalog {
  clientPublicId?: string | null;
  date?: string;
  brands: SalesCatalogBrand[];
  /** Lote 240: la compañía maneja fotos de productos (false = no se pinta ningún recuadro de foto). */
  photosEnabled?: boolean;
}

export interface SalesOrderTerms {
  isUrgent?: boolean;
  deliveryMode?: string;
  deliveryModeSet?: boolean;
  paymentMethod?: string | null;
  paymentMethodLabel?: string | null;
  paymentTerm?: string | null;
  paymentTermLabel?: string | null;
  paymentChanged?: boolean;
  /** Lote 260: la forma de pago se aflojó (más flexible que la del cliente) con sales.payment.loosen; el motivo en paymentChangeNote. */
  paymentLoosened?: boolean;
  paymentChangeNote?: string | null;
  shippingCharge?: number;
  shippingTaxAmount?: number;
  shippingReason?: string | null;
  shippingReasonLabel?: string | null;
  isConsignment?: boolean;
  authorizedByName?: string | null;
  signatureFilePublicId?: string | null;
  submittedWithAuth?: string | null;
  awaitingClientApproval?: boolean;
  clientIsProspect?: boolean;
  clientRequiresSignature?: boolean;
  /** 2026-12-15: por qué medio se recibió el pedido (IN_PERSON, PHONE, MESSAGE, EMAIL, OTHER) y su etiqueta; null = no se dijo. */
  orderMedium?: string | null;
  orderMediumLabel?: string | null;
}

export interface SalesOrderLine {
  id?: number;
  lineNo?: number;
  productPublicId?: string;
  sku?: string;
  productName?: string;
  qtyOrdered?: number;
  qtyBackordered?: number;
  unitPrice?: number;
  /** 2026-12-30 (parte 3): el NETO del renglón (importe − descuento por paquete); sin descuento es el importe de siempre. */
  lineSubtotal?: number;
  /** 2026-12-30 (parte 3): el importe (cantidad × precio), el descuento por paquete del renglón completo y la copia del paquete de la oferta con que se calculó. */
  lineAmount?: number;
  discountAmount?: number;
  packQty?: number | null;
  packPrice?: number | null;
  isKit?: boolean;
  /** 2026-12-15 (requerimiento 9): lo que el cliente todavía tiene que confirmar (qtyOrdered es solo lo confirmado) y su importe. */
  qtyPendingConfirm?: number;
  pendingConfirmAmount?: number;
  isRemoved?: boolean;
}

export interface SalesOrder {
  publicId: string;
  number: string;
  status: string;
  statusLabel?: string;
  clientPublicId?: string;
  clientName?: string;
  consigneePublicId?: string | null;
  consigneeName?: string | null;
  warehousePublicId?: string;
  requiredDate?: string | null;
  notes?: string | null;
  /** 2026-12-30 (parte 3): `subtotal` ya trae restado el descuento por paquete; `discountAmount` es ese descuento de toda la orden. */
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  total?: number;
  hasBackorder?: boolean;
  createdAtUtc?: string;
  lines?: SalesOrderLine[];
  terms?: SalesOrderTerms | null;
  /** Lote 257: solo en la respuesta de enviar: el aviso de vencido (WARN) o el vencido autorizado (overridden). */
  overdue?: SalesOverdue | null;
  /** Lote 258: la orden espera autorización por facturas vencidas (sigue en borrador, no se edita y no reserva). */
  awaitingAuthorization?: boolean;
  /** Lote 258: la solicitud de autorización más reciente de la orden (cualquier estado; null = nunca se pidió). */
  authorization?: SalesOrderAuthState | null;
  /** 2026-12-15: la orden espera la autorización del cambio de término de pago (está solicitada, pero no se despacha ni se factura). */
  awaitingPaymentTermAuthorization?: boolean;
  /** 2026-12-15: la solicitud del cambio de término de pago más reciente (cualquier estado). */
  paymentTermAuthorization?: SalesOrderAuthState | null;
  /** 2026-12-15 (requerimiento 9): líneas por confirmar, su importe (fuera del total) y cómo se confirmarían (DRAFT_IN_PLACE | IN_PLACE | ADDITION | BLOCKED). */
  hasPendingConfirm?: boolean;
  pendingConfirmAmount?: number;
  pendingConfirmRoute?: string | null;
}

/** Lote 258 — SalesOrderAuthStateDto: la solicitud de autorización más reciente de la orden (con REJECTED, el motivo en decisionNote). */
export interface SalesOrderAuthState {
  publicId?: string;
  status?: string;
  requestedAtUtc?: string;
  expiresAtUtc?: string;
  requestedByName?: string | null;
  requestNote?: string | null;
  orderTotal?: number;
  decidedAtUtc?: string | null;
  decidedByName?: string | null;
  decisionNote?: string | null;
  /** 2026-12-15: OVERDUE | PAYMENT_TERM y, en la del término, la forma pedida y la del cliente. */
  kind?: string;
  paymentMethod?: string | null;
  paymentTerm?: string | null;
  requestedPaymentLabel?: string | null;
  clientPaymentLabel?: string | null;
}

/** Lote 258 — SalesAuthRequestListItemDto: una solicitud de autorización (las del vendedor: GET /sales-orders/authorizations?mine=true). */
export interface SalesAuthRequestItem {
  publicId: string;
  status: string;
  orderPublicId?: string;
  orderNumber?: string;
  orderStatus?: string;
  clientName?: string;
  orderTotal?: number;
  overdueAmount?: number;
  oldestDaysOverdue?: number | null;
  requestNote?: string | null;
  requestedByName?: string | null;
  requestedAtUtc?: string;
  expiresAtUtc?: string;
  decidedByName?: string | null;
  decidedAtUtc?: string | null;
  decisionNote?: string | null;
  isMine?: boolean;
  canWithdraw?: boolean;
  /** 2026-12-15: OVERDUE | PAYMENT_TERM y, en la del término, la forma pedida y la del cliente. */
  kind?: string;
  requestedPaymentLabel?: string | null;
  clientPaymentLabel?: string | null;
  paymentTerm?: string | null;
  paymentMethod?: string | null;
}

/** Lote 257 — SalesOverdueDto: el vencido del cliente frente a la orden (decision NONE | WARN | BLOCK). */
export interface SalesOverdue {
  decision?: string | null;
  overdue?: number;
  oldestDays?: number | null;
  message?: string | null;
  stale?: boolean;
  overridden?: boolean;
  cutoffDate?: string | null;
}

/** Lote 257 — lo que el pedido usa de ClientReceivableDto (GET /clients/{publicId}/receivable): la foto de cobros, el vencido y el bloqueo. */
export interface ClientReceivable {
  clientPublicId?: string;
  snapshot?: { hasData?: boolean; cutoffDate?: string | null; ageDays?: number | null; stale?: boolean; maxStaleDays?: number } | null;
  openTotal?: number;
  notYetDue?: number;
  overdue?: number;
  credits?: number;
  oldestOverdueDays?: number | null;
  guard?: {
    companyMode?: string | null;
    clientMode?: string | null;
    effectiveMode?: string | null;
    overdueCounted?: number;
    oldestOverdueDays?: number | null;
    stale?: boolean;
    decision?: string | null;
    message?: string | null;
    canOverride?: boolean;
  } | null;
}

export interface SalesOrderRow {
  publicId: string;
  number: string;
  status: string;
  statusLabel?: string;
  clientName?: string;
  requestedDate?: string;
  total?: number;
  lineCount?: number;
  hasBackorder?: boolean;
  requestedByName?: string | null;
  createdAtUtc?: string;
  isUrgent?: boolean;
  awaitingClientApproval?: boolean;
  isConsignment?: boolean;
  paymentChanged?: boolean;
  /** Lote 260: chip «Forma de pago más flexible» (el motivo solo viene en el detalle). */
  paymentLoosened?: boolean;
  deliveryMode?: string | null;
  /** Lote 258: chip «Pendiente de autorización». */
  awaitingAuthorization?: boolean;
  /** 2026-12-15: chip «Pendiente de autorización del cambio de término». */
  awaitingPaymentTermAuthorization?: boolean;
  /** 2026-12-15 (requerimiento 9): chip «Con líneas por confirmar». */
  hasPendingConfirm?: boolean;
}

export interface SalesAvailability {
  lines: { lineNo: number; sku: string; productName: string; ordered: number; available: number; shortage: number }[];
  hasShortage: boolean;
  credit?: { limit?: number | null; exposure?: number; newAmount?: number; available?: number | null; exceeded?: boolean; message?: string | null } | null;
  /** Lote 257: el vencido del cliente frente a esta orden (null en la orden interna de adición). */
  overdue?: SalesOverdue | null;
}

export interface ClientHit {
  publicId: string;
  code: string;
  name: string;
  status: string;
  statusLabel?: string;
}

export interface ClientAddress {
  publicId?: string;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  postalCode?: string | null;
  isActive?: boolean;
}

/** Lo que el pedido usa de la ficha del cliente: estatus (prospecto), forma de pago, dirección física y si exige la firma de quien autoriza. */
export interface ClientForOrder {
  publicId: string;
  code: string;
  name: string;
  status: string;
  paymentTerm?: string | null;
  physicalAddress?: ClientAddress | null;
  requireOrderSignature?: boolean;
}

export interface LookupOption {
  code: string;
  label: string;
}

export interface ConsigneeOption {
  publicId: string;
  name: string;
  address: string;
}

// ---------------------------------------------------------------- consultas

export async function fetchCatalog(tenantId: number, clientPublicId: string): Promise<SalesCatalog> {
  const { data } = await api.get<SalesCatalog>('sales-orders/catalog', { ...opts(tenantId), params: { clientPublicId } });
  return { ...data, brands: (data.brands ?? []).map((b) => ({ brand: b.brand ?? null, offers: b.offers ?? [], products: b.products ?? [] })) };
}

export async function searchClientsForOrder(tenantId: number, search: string): Promise<ClientHit[]> {
  const { data } = await api.get<ClientHit[]>('clients', { ...opts(tenantId), params: { search: search.trim(), includeInactive: false } });
  return (data ?? []).slice(0, 30);
}

export async function fetchClientForOrder(tenantId: number, publicId: string): Promise<ClientForOrder> {
  const { data } = await api.get<ClientForOrder>(`clients/${publicId}`, opts(tenantId));
  return {
    publicId: data.publicId, code: data.code, name: data.name, status: data.status, paymentTerm: data.paymentTerm ?? null,
    physicalAddress: data.physicalAddress ?? null, requireOrderSignature: !!data.requireOrderSignature,
  };
}

/**
 * Lote 257 — cuentas por cobrar del cliente para el chip «Vencido» al escogerlo (clients.read o sales.view; módulo Órdenes de venta). Es solo informativo (el
 * servidor vuelve a decidir al enviar): sin permiso, sin el módulo, cliente de otra compañía o sin señal responde null y el pedido sigue sin el chip.
 */
export async function fetchClientReceivable(tenantId: number, clientPublicId: string): Promise<ClientReceivable | null> {
  try {
    const { data } = await api.get<ClientReceivable>(`clients/${clientPublicId}/receivable`, opts(tenantId));
    return data ?? null;
  } catch {
    return null;
  }
}

/** Un catálogo (LookupCode) con sus etiquetas en el idioma de la sesión: SalesPaymentMethod, PaymentTerm. */
export async function fetchLookups(tenantId: number, entity: string): Promise<LookupOption[]> {
  const { data } = await api.get<{ code?: string; label?: string; sortOrder?: number; isEnabled?: boolean }[]>(`catalogs/${entity}`, { ...opts(tenantId), params: { includeDisabled: false } });
  return (data ?? [])
    .filter((o) => o.code && o.isEnabled !== false)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((o) => ({ code: o.code ?? '', label: o.label || o.code || '' }));
}

/** Almacenes activos (para saber si hay que escoger uno). Sin permiso de verlos responde vacío: el servidor usa el único que haya. */
export async function fetchWarehouses(tenantId: number): Promise<LookupOption[]> {
  try {
    const { data } = await api.get<{ publicId: string; code: string; name: string }[]>('warehouses', { ...opts(tenantId), params: { includeInactive: false } });
    return (data ?? []).map((w) => ({ code: w.publicId, label: `${w.code} · ${w.name}` }));
  } catch {
    return [];
  }
}

/**
 * Lote 235 — lo disponible al escoger productos: los almacenes activos (con el principal marcado) y lo disponible para vender por producto y almacén, en una sola
 * consulta (`salesStockRules.ts` saca de ahí el almacén por omisión, «Disponible: N», el backorder y la nota de otros almacenes). Si falla responde null: el pedido
 * sigue sin esos datos (el servidor pone el almacén principal y valida al enviar).
 */
export async function fetchSalesStock(tenantId: number): Promise<StockInput | null> {
  try {
    const { data } = await api.get<StockInput>('sales-orders/stock', opts(tenantId));
    return data ?? null;
  } catch {
    return null;
  }
}

/** Consignatarios de entrega del cliente (propios y compartidos); solo con locations.read. */
export async function fetchClientConsignees(tenantId: number, clientPublicId: string): Promise<ConsigneeOption[]> {
  const { data } = await api.get<{ publicId: string; name: string; line1?: string | null; city?: string | null; postalCode?: string | null }[]>('locations', {
    ...opts(tenantId),
    params: { locationType: 'DELIVERY', includeInactive: false, clientId: clientPublicId, includeShared: true },
  });
  return (data ?? []).map((l) => ({ publicId: l.publicId, name: l.name, address: [l.line1, [l.city, l.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ') }));
}

/** ¿La cuenta tiene MFA? (para pedir el código junto a la contraseña al enviar). */
export async function fetchMfaEnabled(tenantId: number): Promise<boolean> {
  try {
    const { data } = await api.get<{ mfaEnabled?: boolean }>('me', opts(tenantId));
    return !!data.mfaEnabled;
  } catch {
    return false;
  }
}

/** «Mis pedidos»: las órdenes de la compañía por estatus y buscador (las más nuevas primero); la pantalla se queda con las que capturó la persona. */
export async function listSalesOrders(tenantId: number, status: string, q: string): Promise<SalesOrderRow[]> {
  const { data } = await api.get<{ items: SalesOrderRow[]; total: number }>('sales-orders', {
    ...opts(tenantId),
    params: { status: status || undefined, q: q.trim() || undefined, skip: 0, take: 200 },
  });
  return data.items ?? [];
}

export async function fetchSalesOrder(tenantId: number, publicId: string): Promise<SalesOrder> {
  const { data } = await api.get<SalesOrder>(`sales-orders/${publicId}`, opts(tenantId));
  return data;
}

// ---------------------------------------------------------------- el borrador por pasos, la firma y enviar

export async function createDraft(tenantId: number, body: object): Promise<SalesOrder> {
  const { data } = await api.post<SalesOrder>('sales-orders', body, opts(tenantId));
  return data;
}

export async function updateDraft(tenantId: number, publicId: string, body: object): Promise<SalesOrder> {
  const { data } = await api.patch<SalesOrder>(`sales-orders/${publicId}`, body, opts(tenantId));
  return data;
}

/** Un archivo para un multipart: en el teléfono basta { uri, name, type } (también con un data: URI); en la web hace falta un Blob. */
async function filePart(uri: string, name: string, type: string): Promise<Blob | { uri: string; name: string; type: string }> {
  if (Platform.OS === 'web') return (await fetch(uri)).blob();
  return { uri, name, type };
}

async function postMultipart<T>(tenantId: number, url: string, form: FormData): Promise<T> {
  const { data } = await api.post<T>(url, form, { ...opts(tenantId), headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 });
  return data;
}

/** La firma dibujada (PNG del lienzo, en base64) y el nombre de quien autoriza. */
export async function uploadSignature(tenantId: number, publicId: string, pngBase64: string, authorizedByName: string): Promise<SalesOrder> {
  const form = new FormData();
  form.append('file', (await filePart(`data:image/png;base64,${pngBase64}`, 'firma.png', 'image/png')) as unknown as Blob, 'firma.png');
  form.append('authorizedByName', authorizedByName);
  return postMultipart<SalesOrder>(tenantId, `sales-orders/${publicId}/signature`, form);
}

export async function removeSignature(tenantId: number, publicId: string): Promise<SalesOrder> {
  const { data } = await api.post<SalesOrder>(`sales-orders/${publicId}/signature/remove`, undefined, opts(tenantId));
  return data;
}

export async function checkAvailability(tenantId: number, publicId: string): Promise<SalesAvailability> {
  const { data } = await api.get<SalesAvailability>(`sales-orders/${publicId}/availability`, opts(tenantId));
  return data;
}

/** «Enviar pedido»: reautenticación (BIOMETRIC o PASSWORD) y solicitar en la misma llamada. */
/**
 * Lote 261: qué pedir para confirmar el próximo «Enviar pedido» (GET sales-orders/submit-auth, sales.create). Nunca falla: sin respuesta (sin señal, un API
 * anterior al Lote 261 o un error) devuelve null y la pantalla sigue como antes (huella o contraseña); el servidor vuelve a decidir al enviar.
 */
export async function fetchSubmitAuth(tenantId: number): Promise<SubmitAuthInfo | null> {
  try {
    const { data } = await api.get<SubmitAuthInfo>('sales-orders/submit-auth', opts(tenantId));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

export async function submitOrder(tenantId: number, publicId: string, body: object): Promise<SalesOrder> {
  const { data } = await api.post<SalesOrder>(`sales-orders/${publicId}/submit`, body, opts(tenantId));
  return data;
}

// ---------------------------------------------------------------- Lote 258: pedir autorización por facturas vencidas (sales.create)

/**
 * «Pedir autorización» tras el 422 overdue_blocked (canRequestAuthorization = true): la orden sigue en borrador, queda bloqueada para editar y no reserva. La nota es
 * opcional (hasta 500 caracteres). 409 si ya hay una pendiente, si el cliente ya no está bloqueado o si la orden no es borrador (el mensaje lo trae el servidor).
 */
export async function requestAuthorization(tenantId: number, orderPublicId: string, body: { note?: string }): Promise<SalesAuthRequestItem> {
  const { data } = await api.post<SalesAuthRequestItem>(`sales-orders/${orderPublicId}/request-authorization`, body, opts(tenantId));
  return data;
}

/** «Retirar solicitud»: la orden vuelve a ser editable (409 si ya no estaba pendiente). */
/** 2026-12-15 (requerimiento 9): confirma lo por confirmar de una línea (sin quantity = todo). El dueño del pedido o quien tenga sales.modify. */
export async function confirmPending(tenantId: number, orderPublicId: string, lineId: number, body: { quantity?: number; allowBackorder?: boolean }): Promise<SalesOrder> {
  const { data } = await api.post<SalesOrder>(`sales-orders/${orderPublicId}/lines/${lineId}/confirm-pending`, body, opts(tenantId));
  return data;
}

/** 2026-12-15 (requerimiento 9): descarta lo por confirmar de una línea con su motivo (sin quantity = todo). */
export async function discardPending(tenantId: number, orderPublicId: string, lineId: number, body: { quantity?: number; reason: string }): Promise<SalesOrder> {
  const { data } = await api.post<SalesOrder>(`sales-orders/${orderPublicId}/lines/${lineId}/discard-pending`, body, opts(tenantId));
  return data;
}

export async function withdrawAuthorization(tenantId: number, orderPublicId: string): Promise<SalesAuthRequestItem> {
  const { data } = await api.post<SalesAuthRequestItem>(`sales-orders/${orderPublicId}/request-authorization/withdraw`, {}, opts(tenantId));
  return data;
}

/**
 * Las solicitudes de autorización que pidió la persona (pendientes primero, la más reciente primero): de ahí salen «Vence en N h», el motivo del rechazo y «Venció»
 * en «Mis pedidos». Es un complemento de la lista: si falla (sin señal, sin el módulo) responde vacío y la lista sigue con el chip de awaitingAuthorization.
 */
export async function listMyAuthRequests(tenantId: number): Promise<SalesAuthRequestItem[]> {
  try {
    const { data } = await api.get<{ items?: SalesAuthRequestItem[] }>('sales-orders/authorizations', { ...opts(tenantId), params: { mine: true, skip: 0, take: 200 } });
    return data?.items ?? [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- cliente nuevo

export async function createBasicClient(tenantId: number, body: object): Promise<ClientForOrder> {
  const { data } = await api.post<ClientForOrder>('clients/basic', body, opts(tenantId));
  return {
    publicId: data.publicId, code: data.code, name: data.name, status: data.status, paymentTerm: data.paymentTerm ?? null,
    physicalAddress: data.physicalAddress ?? null, requireOrderSignature: !!data.requireOrderSignature,
  };
}

/** Foto de un documento del cliente (registro de comerciante, certificado de revendedor), tomada con la cámara o escogida de la galería. */
export async function uploadClientDocument(tenantId: number, clientPublicId: string, documentType: string, photoUri: string): Promise<void> {
  const form = new FormData();
  const name = `${documentType.toLowerCase()}.jpg`;
  form.append('file', (await filePart(photoUri, name, 'image/jpeg')) as unknown as Blob, name);
  form.append('documentType', documentType);
  await postMultipart(tenantId, `clients/${clientPublicId}/documents`, form);
}

/** Foto de una oferta (StoredFile): se pide con la firma de la compañía. */
export function fileSource(tenantId: number, filePublicId: string, token: string | null): { uri: string; headers: Record<string, string> } {
  const base = (api.defaults.baseURL ?? '').endsWith('/') ? api.defaults.baseURL ?? '' : `${api.defaults.baseURL ?? ''}/`;
  return { uri: `${base}files/${filePublicId}`, headers: { Authorization: `Bearer ${token ?? ''}` } };
}

// ---------------------------------------------------------------- 2026-12-30: la llave del teléfono (los pedidos sin conexión que suben solos)

/** SalesDeviceKeyDto: un teléfono registrado para firmar pedidos (por compañía). */
export interface SalesDeviceKey {
  publicId: string;
  deviceId: string;
  deviceName: string;
  protection: string;
  createdAtUtc: string;
}

/** SalesDeviceKeyRequest. `publicKey` = ECDSA P-256 en SPKI base64; `protection` = BIOMETRIC | PIN; `mfaCode` solo si submit-auth dice requiresMfaCode. */
export interface SalesDeviceKeyRequest {
  password: string;
  mfaCode?: string;
  deviceId: string;
  deviceName: string;
  publicKey: string;
  protection: 'BIOMETRIC' | 'PIN';
}

/** POST /sales-orders/device-keys (sales.create + sales.offline). 400 por campo (password, mfaCode, deviceId, deviceName, publicKey, protection). */
export async function registerDeviceKey(tenantId: number, body: SalesDeviceKeyRequest): Promise<SalesDeviceKey> {
  const { data } = await api.post<SalesDeviceKey>('sales-orders/device-keys', body, opts(tenantId));
  return data;
}

/** GET /sales-orders/device-keys: mis teléfonos activos en la compañía. */
export async function listDeviceKeys(tenantId: number): Promise<SalesDeviceKey[]> {
  const { data } = await api.get<SalesDeviceKey[]>('sales-orders/device-keys', opts(tenantId));
  return Array.isArray(data) ? data : [];
}

/** DELETE /sales-orders/device-keys/{publicId}: 204, o 404 «Llave del teléfono no encontrada.» (ya estaba revocada). */
export async function revokeDeviceKey(tenantId: number, publicId: string): Promise<void> {
  await api.delete(`sales-orders/device-keys/${publicId}`, opts(tenantId));
}
