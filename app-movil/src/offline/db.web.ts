import type { OfflineStorage, OutboxRecord, OutboxStatus, ScanOrderRecord } from './types';
import { clientSearchText, type LocalOrder, type SyncClient, type SyncPrice, type SyncProduct } from '@utils/offlineSalesRules';

// Web storage. expo-sqlite doesn't run in the browser, so on web we keep the
// outbox in memory (web is not the production target — drivers use Android) and
// persist the react-query cache in localStorage. This keeps web from crashing
// and lets you preview screens in Chrome.

const outbox: OutboxRecord[] = [];
// Lote 216: la descarga del escaneo, en memoria (la web no es el destino de producción). Por compañía: generación vigente + las que se están bajando.
const scanGens = new Map<number, Map<number, ScanOrderRecord[]>>();
const scanCommitted = new Map<number, number>();
const currentGen = (tenantId: number): number | null => scanCommitted.get(tenantId) ?? null;

// Lote 267: ventas sin conexión. En la web (vista previa y recorrido visual) el catálogo y los pedidos locales viven en memoria y se copian a localStorage para
// sobrevivir a recargar la página (si no caben, se quedan solo en memoria). El teléfono usa SQLite (db.ts).
interface SalesGen { clients: SyncClient[]; products: SyncProduct[]; prices: SyncPrice[]; stock: string | null }
const salesGens = new Map<number, Map<number, SalesGen>>();
const salesCommitted = new Map<number, number>();
const SALES_KEY = (tenantId: number) => `teikem.sales.catalog.${tenantId}`;
const ORDERS_KEY = 'teikem.sales.orders';
/** Solo si localStorage no existe o se llenó: los pedidos quedan en memoria. */
let memOrders: LocalOrder[] | null = null;

function salesCurrent(tenantId: number): SalesGen | null {
  const gen = salesCommitted.get(tenantId);
  if (gen != null) return salesGens.get(tenantId)?.get(gen) ?? null;
  const raw = safeLocalStorage()?.getItem(SALES_KEY(tenantId));
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as SalesGen & { gen: number };
    salesGens.set(tenantId, new Map([[saved.gen, { clients: saved.clients, products: saved.products, prices: saved.prices, stock: saved.stock }]]));
    salesCommitted.set(tenantId, saved.gen);
    return salesGens.get(tenantId)!.get(saved.gen)!;
  } catch {
    return null;
  }
}

function ordersAll(): LocalOrder[] {
  const ls = safeLocalStorage();
  if (ls && memOrders === null) {
    try {
      return JSON.parse(ls.getItem(ORDERS_KEY) ?? '[]') as LocalOrder[];
    } catch {
      return [];
    }
  }
  return memOrders ?? (memOrders = []);
}

function ordersSave(list: LocalOrder[]): void {
  try {
    const ls = safeLocalStorage();
    if (!ls) throw new Error('no-storage');
    ls.setItem(ORDERS_KEY, JSON.stringify(list));
    memOrders = null;
  } catch {
    memOrders = list; // sin espacio: queda en memoria
  }
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export const storage: OfflineStorage = {
  async init() {
    /* no-op on web */
  },

  async insertOutbox(rec) {
    outbox.push({ ...rec });
  },

  async getById(id) {
    const item = outbox.find((o) => o.id === id);
    return item ? { ...item } : null;
  },

  async listPending(limit) {
    return outbox
      .filter((o) => o.status === 'pending')
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, limit)
      .map((o) => ({ ...o }));
  },

  async countByStatus(status: OutboxStatus) {
    return outbox.filter((o) => o.status === status).length;
  },

  async updateOutbox(id, fields) {
    const item = outbox.find((o) => o.id === id);
    if (!item) return;
    if (fields.status !== undefined) item.status = fields.status;
    if (fields.retryCount !== undefined) item.retryCount = fields.retryCount;
    if (fields.lastError !== undefined) item.lastError = fields.lastError;
    item.updatedAt = fields.updatedAt ?? Date.now();
  },

  async clearOutbox() {
    outbox.length = 0;
  },

  async scanNewGeneration(tenantId) {
    const gens = scanGens.get(tenantId) ?? new Map<number, ScanOrderRecord[]>();
    scanGens.set(tenantId, gens);
    const gen = Date.now();
    gens.set(gen, []);
    return gen;
  },

  async scanInsertOrders(tenantId, gen, orders) {
    scanGens.get(tenantId)?.get(gen)?.push(...orders.map((o) => ({ ...o, pieces: o.pieces.map((p) => ({ ...p, actions: [...p.actions] })) })));
  },

  async scanCommit(tenantId, gen) {
    const gens = scanGens.get(tenantId);
    if (!gens) return;
    scanCommitted.set(tenantId, gen);
    for (const g of [...gens.keys()]) if (g !== gen) gens.delete(g);
  },

  async scanAbort(tenantId, gen) {
    scanGens.get(tenantId)?.delete(gen);
  },

  async scanFindPiece(tenantId, number) {
    const gen = currentGen(tenantId);
    if (gen == null) return [];
    const orders = scanGens.get(tenantId)?.get(gen) ?? [];
    return orders.filter((o) => o.pieces.some((p) => p.number === number)).map((order) => ({ order: { ...order, pieces: order.pieces.map((p) => ({ ...p, actions: [...p.actions] })) } }));
  },

  async scanRecord(tenantId, orderPublicId, pieceNumber, action, newStatus, effects) {
    const gen = currentGen(tenantId);
    if (gen == null) return;
    const order = scanGens.get(tenantId)?.get(gen)?.find((o) => o.publicId === orderPublicId);
    if (!order) return;
    const piece = order.pieces.find((p) => p.number === pieceNumber);
    if (piece && !piece.actions.includes(action)) piece.actions.push(action);
    if (piece) piece.missing = null;
    if (newStatus) order.statusCode = newStatus;
    if (effects?.removeActions?.length) for (const p of order.pieces) p.actions = p.actions.filter((a) => !effects.removeActions!.includes(a));
    if (effects?.clearTrip) { order.tripCode = null; order.tripPublicId = null; order.driverPublicId = null; }
  },

  async scanOrderCount(tenantId) {
    const gen = currentGen(tenantId);
    return gen == null ? 0 : (scanGens.get(tenantId)?.get(gen)?.length ?? 0);
  },

  async scanClear(tenantId) {
    if (tenantId == null) { scanGens.clear(); scanCommitted.clear(); }
    else { scanGens.delete(tenantId); scanCommitted.delete(tenantId); }
  },

  // ---------------------------------------------------------------- Lote 267: ventas sin conexión

  async salesNewGeneration(tenantId) {
    salesCurrent(tenantId);
    const gens = salesGens.get(tenantId) ?? new Map<number, SalesGen>();
    salesGens.set(tenantId, gens);
    const gen = Date.now();
    gens.set(gen, { clients: [], products: [], prices: [], stock: null });
    return gen;
  },

  async salesInsertClients(tenantId, gen, clients) {
    salesGens.get(tenantId)?.get(gen)?.clients.push(...clone(clients));
  },

  async salesInsertProducts(tenantId, gen, products) {
    salesGens.get(tenantId)?.get(gen)?.products.push(...clone(products));
  },

  async salesInsertPrices(tenantId, gen, prices) {
    salesGens.get(tenantId)?.get(gen)?.prices.push(...clone(prices));
  },

  async salesSetStock(tenantId, gen, stockJson) {
    const g = salesGens.get(tenantId)?.get(gen);
    if (g) g.stock = stockJson;
  },

  async salesCommit(tenantId, gen, infoJson) {
    const gens = salesGens.get(tenantId);
    const g = gens?.get(gen);
    if (!gens || !g) return;
    salesCommitted.set(tenantId, gen);
    for (const k of [...gens.keys()]) if (k !== gen) gens.delete(k);
    const ls = safeLocalStorage();
    ls?.setItem(`sales.gen.${tenantId}`, String(gen));
    ls?.setItem(`sales.info.${tenantId}`, infoJson);
    try {
      ls?.setItem(SALES_KEY(tenantId), JSON.stringify({ gen, ...g }));
    } catch {
      ls?.removeItem(SALES_KEY(tenantId));
    }
  },

  async salesAbort(tenantId, gen) {
    if (salesCommitted.get(tenantId) !== gen) salesGens.get(tenantId)?.delete(gen);
  },

  async salesSearchClients(tenantId, foldedQuery, limit) {
    const g = salesCurrent(tenantId);
    if (!g) return [];
    return g.clients.filter((c) => clientSearchText(c).includes(foldedQuery)).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')).slice(0, limit).map(clone);
  },

  async salesGetClient(tenantId, publicId) {
    const c = salesCurrent(tenantId)?.clients.find((x) => x.publicId === publicId);
    return c ? clone(c) : null;
  },

  async salesProducts(tenantId) {
    return clone(salesCurrent(tenantId)?.products ?? []);
  },

  async salesPricesFor(tenantId, clientPublicId) {
    return clone((salesCurrent(tenantId)?.prices ?? []).filter((r) => r.clientPublicId === clientPublicId));
  },

  async salesStock(tenantId) {
    return salesCurrent(tenantId)?.stock ?? null;
  },

  async salesClear(tenantId) {
    const ls = safeLocalStorage();
    const ids = tenantId == null ? [...new Set([...salesGens.keys(), ...salesCommitted.keys()])] : [tenantId];
    if (tenantId == null && ls) {
      for (let i = ls.length - 1; i >= 0; i--) {
        const k = ls.key(i);
        if (k && (k.startsWith('teikem.sales.catalog.') || k.startsWith('sales.gen.') || k.startsWith('sales.info.'))) ls.removeItem(k);
      }
    }
    for (const id of ids) {
      salesGens.delete(id);
      salesCommitted.delete(id);
      ls?.removeItem(SALES_KEY(id));
      ls?.removeItem(`sales.gen.${id}`);
      ls?.removeItem(`sales.info.${id}`);
    }
  },

  async salesOrderPut(order) {
    const all = ordersAll();
    const i = all.findIndex((o) => o.key === order.key);
    if (i >= 0) all[i] = clone(order);
    else all.push(clone(order));
    ordersSave(all);
  },

  async salesOrderGet(key) {
    const o = ordersAll().find((x) => x.key === key);
    return o ? clone(o) : null;
  },

  async salesOrderList(userId, tenantId) {
    return ordersAll().filter((o) => o.userId === userId && (tenantId == null || o.tenantId === tenantId)).sort((a, b) => b.updatedAt - a.updatedAt).map(clone);
  },

  async salesOrderClear(userId) {
    ordersSave(ordersAll().filter((o) => o.userId !== userId));
  },

  async salesOrderDelete(key) {
    ordersSave(ordersAll().filter((o) => o.key !== key));
  },

  async kvGet(key) {
    return safeLocalStorage()?.getItem(key) ?? null;
  },

  async kvSet(key, value) {
    safeLocalStorage()?.setItem(key, value);
  },

  async kvDel(key) {
    safeLocalStorage()?.removeItem(key);
  },
};
