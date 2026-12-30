import { onlineManager } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import { storage } from './db';
import { fetchSalesMeta, fetchSalesPage, fetchSalesStockForOffline } from '@services/salesOfflineApi';
import type { StockInput } from '@utils/salesStockRules';
import {
  clientCatalog, clientForOrder, consigneeOptions, downloadDue, downloadPercent, estimateTotals, foldText, markReady, newLocalOrder, nextCursor, receivableFromSync,
  reviseLocalOrder, taxRatesOf, SALES_CATALOG_VERSION, type DownloadPhase, type LocalConfirmation, type LocalOrder, type LocalOrderDraft, type SalesDownloadInfo, type SyncClient, type SyncProduct,
} from '@utils/offlineSalesRules';
import { applyResolution, type ResolveAction } from '@utils/salesSyncRules';

// Lote 267 — VENTAS SIN CONEXIÓN en el teléfono del vendedor: la descarga por generación (meta → clientes → productos → precios → existencias) y los pedidos
// locales. Las reglas están en utils/offlineSalesRules.ts (puras); las tablas en salesSchema.ts (db.ts / db.web.ts).
//  - La descarga se baja a una generación nueva y SOLO al completarla reemplaza a la anterior (una descarga cortada nunca deja el teléfono sin datos).
//  - `salesCatchUp` la repite cuando toca (sin datos o con más de AUTO_REFRESH_HOURS) para las compañías donde la persona tiene sales.create y sales.offline:
//    al abrir la app, al volver la señal, al volver la app al frente (OfflineProvider) y cada 15 minutos en primer plano. No hay tarea en segundo plano.
//  - Los pedidos locales llevan su clave UUID y su revisión; quedan PENDING al «Guardar para enviar». Subirlos es del Lote 268 (offline/salesSync.ts); aquí
//    también se aplican las correcciones de «Pendientes de enviar» (resolveLocalOrder).

// ---------------------------------------------------------------- estado de la descarga (para la pantalla)

export interface DownloadStatus {
  running: boolean;
  phase: DownloadPhase | null;
  percent: number;
  done: number;
  /** El último error (sin señal, 403 sin sales.offline…) o null. */
  error: 'NETWORK' | 'FORBIDDEN' | 'SERVER' | null;
  info: SalesDownloadInfo | null;
}

interface SalesOfflineState {
  byTenant: Record<number, DownloadStatus>;
  /** Sube cada vez que cambia un pedido local (las pantallas vuelven a leer la lista). */
  ordersVersion: number;
}

const idle = (info: SalesDownloadInfo | null = null): DownloadStatus => ({ running: false, phase: null, percent: 0, done: 0, error: null, info });

export const useSalesOfflineStore = create<SalesOfflineState>(() => ({ byTenant: {}, ordersVersion: 0 }));

function patch(tenantId: number, p: Partial<DownloadStatus>): void {
  useSalesOfflineStore.setState((s) => ({ byTenant: { ...s.byTenant, [tenantId]: { ...(s.byTenant[tenantId] ?? idle()), ...p } } }));
}

export function bumpOrders(): void {
  useSalesOfflineStore.setState((s) => ({ ordersVersion: s.ordersVersion + 1 }));
}

// ---------------------------------------------------------------- la descarga

/** Lo que se sabe de la última descarga COMPLETA de la compañía (null = nunca). */
export async function readSalesInfo(tenantId: number): Promise<SalesDownloadInfo | null> {
  const raw = await storage.kvGet(`sales.info.${tenantId}`);
  if (!raw) return null;
  try {
    const info = JSON.parse(raw) as SalesDownloadInfo;
    return info && typeof info.downloadedAt === 'number' ? info : null;
  } catch {
    return null;
  }
}

/** Carga en el estado de la pantalla lo que ya hay en el teléfono (sin descargar). */
export async function loadSalesInfo(tenantId: number): Promise<SalesDownloadInfo | null> {
  const info = await readSalesInfo(tenantId);
  const cur = useSalesOfflineStore.getState().byTenant[tenantId];
  patch(tenantId, { info: info ?? cur?.info ?? null });
  return info;
}

const inFlight = new Map<number, Promise<SalesDownloadInfo>>();

function errorKind(e: unknown): DownloadStatus['error'] {
  const status = (e as { response?: { status?: number } }).response?.status;
  if (status == null) return 'NETWORK';
  return status === 403 ? 'FORBIDDEN' : 'SERVER';
}

/** Descarga completa de una compañía (una sola a la vez por compañía: una segunda llamada recibe la misma). Lanza si falla; lo anterior queda intacto. */
export function downloadSales(tenantId: number): Promise<SalesDownloadInfo> {
  const running = inFlight.get(tenantId);
  if (running) return running;
  const p = runDownload(tenantId).finally(() => inFlight.delete(tenantId));
  inFlight.set(tenantId, p);
  return p;
}

async function runDownload(tenantId: number): Promise<SalesDownloadInfo> {
  patch(tenantId, { running: true, phase: 'META', percent: 0, done: 0, error: null });
  let gen: number | null = null;
  try {
    const meta = await fetchSalesMeta(tenantId);
    gen = await storage.salesNewGeneration(tenantId);
    const g = gen;
    const counts = meta.counts ?? null;
    const step = (phase: DownloadPhase, done: number) => patch(tenantId, { phase, done, percent: downloadPercent(phase, done, counts) });

    let clients = 0;
    let cursor: string | null = null;
    step('CLIENTS', 0);
    for (let guard = 0; guard < 2000; guard++) {
      const page = await fetchSalesPage(tenantId, 'clients', cursor);
      await storage.salesInsertClients(tenantId, g, page.items);
      clients += page.items.length;
      step('CLIENTS', clients);
      cursor = nextCursor(page, cursor);
      if (!cursor) break;
    }

    let products = 0;
    cursor = null;
    step('PRODUCTS', 0);
    for (let guard = 0; guard < 2000; guard++) {
      const page = await fetchSalesPage(tenantId, 'products', cursor);
      await storage.salesInsertProducts(tenantId, g, page.items);
      products += page.items.length;
      step('PRODUCTS', products);
      cursor = nextCursor(page, cursor);
      if (!cursor) break;
    }

    let prices = 0;
    cursor = null;
    step('PRICES', 0);
    for (let guard = 0; guard < 5000; guard++) {
      const page = await fetchSalesPage(tenantId, 'prices', cursor);
      await storage.salesInsertPrices(tenantId, g, page.items);
      prices += page.items.length;
      step('PRICES', prices);
      cursor = nextCursor(page, cursor);
      if (!cursor) break;
    }

    step('STOCK', 0);
    const stock = await fetchSalesStockForOffline(tenantId);
    await storage.salesSetStock(tenantId, g, JSON.stringify(stock ?? {}));

    const info: SalesDownloadInfo = { meta, downloadedAt: Date.now(), catalogVersion: SALES_CATALOG_VERSION, clients, products, prices };
    await storage.salesCommit(tenantId, g, JSON.stringify(info));
    patch(tenantId, { ...idle(info), percent: 100 });
    return info;
  } catch (e) {
    if (gen != null) await storage.salesAbort(tenantId, gen).catch(() => undefined);
    patch(tenantId, { running: false, phase: null, error: errorKind(e) });
    throw e;
  }
}

// ---------------------------------------------------------------- quién descarga (la sesión) y cuándo

let session: { userId: number; tenantIds: number[] } | null = null;

/** La sesión que usa la descarga automática: la pone (auth)/_layout con las compañías donde hay sales.create y sales.offline (null = nadie). */
export function setSalesSession(s: { userId: number; tenantIds: number[] } | null): void {
  session = s;
  // Lote 270: la tarea en segundo plano arranca sin pantallas (sin (auth)/_layout): necesita saber de quién son los pedidos y de qué compañías. Se guarda
  // solo la sesión con alguien (un null pasajero mientras carga no la borra); se olvida al cerrar sesión (forgetSalesSession, desde clearOfflineData).
  if (s && s.tenantIds.length > 0) void storage.kvSet(SESSION_KEY, JSON.stringify(s)).catch(() => undefined);
}

const SESSION_KEY = 'sales.session';

/**
 * Lote 270: la sesión de ventas guardada (para la tarea en segundo plano y los avisos). `adopt` = además la pone en memoria si no había (solo la tarea en
 * segundo plano, y solo después de comprobar que la sesión de la app sigue valiendo: así una app sin sesión no intenta sincronizar). null = nadie.
 */
export async function restoreSalesSession(adopt = false): Promise<{ userId: number; tenantIds: number[] } | null> {
  if (session && session.tenantIds.length > 0) return session;
  const raw = await storage.kvGet(SESSION_KEY).catch(() => null);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { userId?: unknown; tenantIds?: unknown };
    if (typeof s.userId !== 'number' || !Array.isArray(s.tenantIds) || s.tenantIds.length === 0) return null;
    const found = { userId: s.userId, tenantIds: s.tenantIds.map(Number).filter((n) => Number.isFinite(n)) };
    if (adopt && !session) session = found;
    return found;
  } catch {
    return null;
  }
}

/** Lote 270: al cerrar sesión (explícito o automático) la tarea en segundo plano ya no tiene de quién subir pedidos. */
export async function forgetSalesSession(): Promise<void> {
  session = null;
  await storage.kvDel(SESSION_KEY).catch(() => undefined);
}

export function salesSessionUserId(): number | null {
  return session?.userId ?? null;
}

/** Lote 268: las compañías de la sesión donde se toman pedidos sin conexión (la sincronización automática es para ellas). */
export function salesSessionTenants(): number[] {
  return session?.tenantIds ?? [];
}

let catching: Promise<void> | null = null;

/** Descarga lo que toque en cada compañía de la sesión (solo con señal). Nunca lanza: los errores quedan en el estado de la pantalla. */
export function salesCatchUp(force = false): Promise<void> {
  if (catching) return catching;
  catching = (async () => {
    const s = session;
    if (!s || s.tenantIds.length === 0) return;
    for (const tenantId of s.tenantIds) {
      const info = await loadSalesInfo(tenantId);
      if (!(force || downloadDue(info, Date.now(), onlineManager.isOnline()))) continue;
      if (!onlineManager.isOnline()) continue;
      await downloadSales(tenantId).catch(() => undefined);
    }
  })().finally(() => {
    catching = null;
  });
  return catching;
}

// ---------------------------------------------------------------- consultas sobre lo descargado (la fuente LOCAL del asistente)

export async function localSearchClients(tenantId: number, q: string) {
  const hits = await storage.salesSearchClients(tenantId, foldText(q), 30);
  return hits.map((c) => ({ publicId: c.publicId, code: c.code ?? '', name: c.name ?? '', status: c.status ?? '', statusLabel: c.statusLabel ?? undefined }));
}

export async function localClient(tenantId: number, publicId: string): Promise<SyncClient | null> {
  return storage.salesGetClient(tenantId, publicId);
}

export async function localClientForOrder(tenantId: number, publicId: string) {
  const c = await storage.salesGetClient(tenantId, publicId);
  if (!c) throw new Error('local-client-missing');
  return clientForOrder(c);
}

export async function localReceivable(tenantId: number, publicId: string) {
  const c = await storage.salesGetClient(tenantId, publicId);
  return receivableFromSync(c?.overdue);
}

let productsCache: { tenantId: number; gen: number; products: SyncProduct[] } | null = null;

async function products(tenantId: number): Promise<SyncProduct[]> {
  const info = await readSalesInfo(tenantId);
  const gen = info?.downloadedAt ?? 0;
  if (productsCache && productsCache.tenantId === tenantId && productsCache.gen === gen) return productsCache.products;
  const list = await storage.salesProducts(tenantId);
  productsCache = { tenantId, gen, products: list };
  return list;
}

export async function localCatalog(tenantId: number, clientPublicId: string) {
  const [client, list, rows, info] = await Promise.all([storage.salesGetClient(tenantId, clientPublicId), products(tenantId), storage.salesPricesFor(tenantId, clientPublicId), readSalesInfo(tenantId)]);
  return clientCatalog(list, rows, client, info?.meta?.photosEnabled !== false);
}

export async function localTaxRates(tenantId: number): Promise<Record<string, number>> {
  return taxRatesOf(await products(tenantId));
}

export async function localConsignees(tenantId: number, clientPublicId: string) {
  const [client, info] = await Promise.all([storage.salesGetClient(tenantId, clientPublicId), readSalesInfo(tenantId)]);
  return consigneeOptions(client, info?.meta?.sharedConsignees);
}

export async function localStock(tenantId: number): Promise<StockInput | null> {
  const raw = await storage.salesStock(tenantId);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StockInput;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- pedidos locales

export async function listLocalOrders(userId: number, tenantId?: number): Promise<LocalOrder[]> {
  return storage.salesOrderList(userId, tenantId);
}

export async function getLocalOrder(key: string): Promise<LocalOrder | null> {
  return storage.salesOrderGet(key);
}

/**
 * Guarda el pedido en el teléfono: la primera vez con una clave UUID nueva (revisión 1, borrador local); después revisa (la revisión sube si cambió el contenido).
 * `ready` = «Guardar para enviar»: queda PENDING con la confirmación del teléfono.
 */
export async function saveLocalOrder(input: {
  key: string | null;
  tenantId: number;
  userId: number;
  draft: LocalOrderDraft;
  estimatedTotal: number;
  catalogGeneratedAtUtc: string | null;
  ready?: { confirmation: LocalConfirmation } | null;
}): Promise<LocalOrder> {
  const now = Date.now();
  const prev = input.key ? await storage.salesOrderGet(input.key) : null;
  let order = prev
    ? reviseLocalOrder(prev, input.draft, now, input.estimatedTotal, input.catalogGeneratedAtUtc)
    : newLocalOrder({ key: input.key ?? Crypto.randomUUID(), tenantId: input.tenantId, userId: input.userId, draft: input.draft, now, catalogGeneratedAtUtc: input.catalogGeneratedAtUtc, estimatedTotal: input.estimatedTotal });
  if (input.ready) order = markReady(order, now, input.ready.confirmation);
  await storage.salesOrderPut(order);
  bumpOrders();
  return order;
}

/** Al cerrar sesión con la confirmación del vendedor: se borran sus pedidos del teléfono. */
export async function discardLocalOrders(userId: number): Promise<void> {
  await storage.salesOrderClear(userId);
  bumpOrders();
}

/**
 * Lote 268 — aplica una corrección de «Pendientes de enviar» que no necesita el asistente (reintentar, backorder, aceptar precios, autorizar crédito o vencido,
 * pedir autorización, quitar un producto, dejar lo disponible, descartar, usar la versión de la oficina). El total estimado se recalcula con lo descargado si
 * cambió el carrito (si ya no hay descarga, se queda el anterior). Devuelve el pedido guardado o null si la acción no aplica.
 */
export async function resolveLocalOrder(key: string, action: ResolveAction): Promise<LocalOrder | null> {
  const prev = await storage.salesOrderGet(key);
  if (!prev) return null;
  const now = Date.now();
  const [rates, client] = await Promise.all([
    localTaxRates(prev.tenantId).catch(() => ({} as Record<string, number>)),
    prev.clientPublicId ? storage.salesGetClient(prev.tenantId, prev.clientPublicId).catch(() => null) : Promise.resolve(null),
  ]);
  const sameCart = (d: LocalOrderDraft) => JSON.stringify(d.wizard.cart) === JSON.stringify(prev.draft.wizard.cart);
  const next = applyResolution(prev, action, now, (p, d) =>
    reviseLocalOrder(p, d, now, sameCart(d) || Object.keys(rates).length === 0 ? p.estimatedTotal : estimateTotals(d.wizard.cart, rates, client?.taxExempt).total, p.catalogGeneratedAtUtc));
  if (!next) return null;
  await storage.salesOrderPut(next);
  bumpOrders();
  return next;
}
