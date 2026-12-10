import { api } from '@config/axios';
import type { StockInput } from '@utils/salesStockRules';
import { PAGE_SIZE, type SalesMeta, type SyncClient, type SyncPrice, type SyncProduct } from '@utils/offlineSalesRules';
import { PUSH_TIMEOUT_MS, type PushResponse } from '@utils/salesSyncRules';

// Lote 267 — la DESCARGA de ventas sin conexión (contrato del Lote 266: /api/v1/sync/sales/*, módulo SALES_ORDERS, permisos sales.create y sales.offline).
// Cada llamada lleva la compañía (`tenantId`) y `silentForbidden`: un 403 (sin sales.offline) lo maneja quien descarga, sin el aviso general.
// Lote 268: la subida de los pedidos (POST /sync/sales/orders) SIN Idempotency-Key: la idempotencia es por pedido (clave + revisión) en el servidor.

const opts = (tenantId: number) => ({ tenantId, silentForbidden: true, timeout: 60_000 });

export interface SyncPage<T> {
  items: T[];
  nextCursor: string | null;
  serverTimeUtc?: string;
}

export type SalesPageKind = 'clients' | 'products' | 'prices';

export async function fetchSalesMeta(tenantId: number): Promise<SalesMeta> {
  const { data } = await api.get<SalesMeta>('sync/sales/meta', opts(tenantId));
  return data ?? {};
}

export async function fetchSalesPage(tenantId: number, kind: 'clients', cursor: string | null): Promise<SyncPage<SyncClient>>;
export async function fetchSalesPage(tenantId: number, kind: 'products', cursor: string | null): Promise<SyncPage<SyncProduct>>;
export async function fetchSalesPage(tenantId: number, kind: 'prices', cursor: string | null): Promise<SyncPage<SyncPrice>>;
export async function fetchSalesPage(tenantId: number, kind: SalesPageKind, cursor: string | null): Promise<SyncPage<unknown>> {
  const { data } = await api.get<{ items?: unknown[] | null; nextCursor?: string | null; serverTimeUtc?: string }>(`sync/sales/${kind}`, {
    ...opts(tenantId),
    params: { take: PAGE_SIZE, cursor: cursor ?? undefined },
  });
  return { items: data?.items ?? [], nextCursor: data?.nextCursor ?? null, serverTimeUtc: data?.serverTimeUtc };
}

/** Lo disponible por producto y almacén (GET /sync/sales/stock = lo mismo que GET /sales-orders/stock; si el primero no existe, el segundo). */
export async function fetchSalesStockForOffline(tenantId: number): Promise<StockInput> {
  try {
    const { data } = await api.get<StockInput>('sync/sales/stock', opts(tenantId));
    return data ?? {};
  } catch (e) {
    if ((e as { response?: { status?: number } }).response?.status !== 404) throw e;
    const { data } = await api.get<StockInput>('sales-orders/stock', opts(tenantId));
    return data ?? {};
  }
}

/**
 * Lote 268 — POST /sync/sales/orders: de 1 a 20 pedidos en modo CHECK o SUBMIT (con la confirmación una vez). 200 con un resultado por pedido; un error del envío
 * completo (400 de validación o de la confirmación, 403, sin señal) lo lanza axios y lo clasifica el motor (salesSyncRules.classifyPushError).
 */
export async function pushSalesOrders(tenantId: number, body: unknown): Promise<PushResponse> {
  const { data } = await api.post<PushResponse>('sync/sales/orders', body, { tenantId, silentForbidden: true, timeout: PUSH_TIMEOUT_MS });
  return data ?? {};
}
