import {
  fetchCatalog, fetchClientConsignees, fetchClientForOrder, fetchClientReceivable, fetchLookups, fetchSalesStock, searchClientsForOrder, type ClientForOrder, type ClientHit,
  type ClientReceivable, type ConsigneeOption, type LookupOption, type SalesCatalog,
} from './salesApi';
import { localCatalog, localClientForOrder, localConsignees, localReceivable, localSearchClients, localStock, readSalesInfo } from '@/offline/salesStore';
import { lookupOptions } from '@utils/offlineSalesRules';
import type { StockInput } from '@utils/salesStockRules';

// Lote 267 — DE DÓNDE saca sus datos el asistente «Nuevo pedido»: en línea (LIVE = el API, como siempre) o sin conexión (LOCAL = lo descargado en el teléfono).
// Las dos fuentes devuelven la MISMA forma, así ClientStep, ProductsStep y DeliveryStep no cambian; la clave de cada consulta lleva el modo para no mezclar cachés.

export type SalesMode = 'LIVE' | 'LOCAL';

export interface SalesSource {
  mode: SalesMode;
  catalog(tenantId: number, clientPublicId: string): Promise<SalesCatalog>;
  searchClients(tenantId: number, q: string): Promise<ClientHit[]>;
  client(tenantId: number, publicId: string): Promise<ClientForOrder>;
  consignees(tenantId: number, clientPublicId: string): Promise<ConsigneeOption[]>;
  receivable(tenantId: number, clientPublicId: string): Promise<ClientReceivable | null>;
  stock(tenantId: number): Promise<StockInput | null>;
  lookups(tenantId: number, entity: 'SalesPaymentMethod' | 'PaymentTerm'): Promise<LookupOption[]>;
}

export const LIVE_SOURCE: SalesSource = {
  mode: 'LIVE',
  catalog: fetchCatalog,
  searchClients: searchClientsForOrder,
  client: fetchClientForOrder,
  consignees: fetchClientConsignees,
  receivable: fetchClientReceivable,
  stock: fetchSalesStock,
  lookups: fetchLookups,
};

export const LOCAL_SOURCE: SalesSource = {
  mode: 'LOCAL',
  catalog: async (tenantId, clientPublicId) => (await localCatalog(tenantId, clientPublicId)) as SalesCatalog,
  searchClients: localSearchClients,
  client: localClientForOrder,
  consignees: localConsignees,
  receivable: async (tenantId, clientPublicId) => (await localReceivable(tenantId, clientPublicId)) as ClientReceivable | null,
  stock: localStock,
  lookups: async (tenantId, entity) => {
    const meta = (await readSalesInfo(tenantId))?.meta;
    return lookupOptions(entity === 'SalesPaymentMethod' ? meta?.paymentMethods : meta?.paymentTerms);
  },
};

export const sourceFor = (mode: SalesMode): SalesSource => (mode === 'LOCAL' ? LOCAL_SOURCE : LIVE_SOURCE);
