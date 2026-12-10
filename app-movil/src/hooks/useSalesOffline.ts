import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { downloadSales, listLocalOrders, loadSalesInfo, useSalesOfflineStore, type DownloadStatus } from '@/offline/salesStore';
import { useSalesSyncStore, type TenantSyncStatus } from '@/offline/salesSync';
import { catalogAge, type CatalogAge, type LocalOrder, type SalesDownloadInfo } from '@utils/offlineSalesRules';

// Lote 267 — lo que las pantallas ven de las ventas sin conexión: la descarga de la compañía (antigüedad, avance, error, «Actualizar») y los pedidos locales.
// Lote 268: el estado de la sincronización de la compañía (corriendo, avance, la última y qué pasó).

const NONE: LocalOrder[] = [];
const IDLE: DownloadStatus = { running: false, phase: null, percent: 0, done: 0, error: null, info: null };

export function useSalesOffline(tenantId: number): { status: DownloadStatus; info: SalesDownloadInfo | null; age: CatalogAge; refresh: () => void } {
  const status = useSalesOfflineStore((s) => (tenantId ? s.byTenant[tenantId] : undefined)) ?? IDLE;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (tenantId) void loadSalesInfo(tenantId);
  }, [tenantId]);
  // la antigüedad se vuelve a calcular cada minuto (y cuando termina una descarga)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  // justo después de una descarga `now` puede ser anterior a ella: catalogAge lo cuenta como 0 h (correcto)
  const refresh = useCallback(() => {
    if (tenantId) void downloadSales(tenantId).catch(() => undefined);
  }, [tenantId]);
  return { status, info: status.info, age: catalogAge(status.info, now), refresh };
}

/** Los pedidos guardados en el teléfono de la persona (de una compañía o de todas); se vuelven a leer al cambiar uno y al volver a la pantalla. */
export function useLocalOrders(userId: number | null | undefined, tenantId?: number): { orders: LocalOrder[]; loaded: boolean; reload: () => void } {
  const version = useSalesOfflineStore((s) => s.ordersVersion);
  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let alive = true;
    if (!userId) return;
    void listLocalOrders(userId, tenantId).then((list) => {
      if (!alive) return;
      setOrders(list);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [userId, tenantId, version, tick]);
  useFocusEffect(reload);
  return userId ? { orders, loaded, reload } : { orders: NONE, loaded: true, reload };
}

const SYNC_IDLE: TenantSyncStatus = { running: false, mode: null, done: 0, total: 0, lastRunAt: null, last: null, lastTrigger: null, info: null };

/** Lote 268: la sincronización de los pedidos de la compañía (para «Pendientes de enviar»). */
export function useSalesSync(tenantId: number): TenantSyncStatus {
  return useSalesSyncStore((s) => (tenantId ? s.byTenant[tenantId] : undefined)) ?? SYNC_IDLE;
}
