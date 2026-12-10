import { useEffect } from 'react';
import { AppState } from 'react-native';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { sqlitePersister } from './persister';
import { initOnlineManager } from './netStatus';
import { drainOutbox } from './syncEngine';
import { storage } from './db';
import { salesCatchUp } from './salesStore';
import { salesResetBackoff, salesSyncAuto } from './salesSync';
import { refreshSalesReminders } from './salesNotify';
import { CATCH_UP_EVERY_MINUTES } from '@utils/offlineSalesRules';
import { wireCatchUp, type CatchUpReason } from '@utils/salesBackgroundRules';

const ONE_DAY = 1000 * 60 * 60 * 24;

// Persisted react-query cache (offline reads) + NetInfo wiring + outbox drain
// on startup, connectivity restored, and app foreground.
export function OfflineProvider({
  client,
  children,
}: {
  client: QueryClient;
  children: React.ReactNode;
}) {
  useEffect(() => {
    void storage.init();

    // The ONLY place that reacts to "connectivity/foreground came back": send
    // whatever's queued FIRST, and only THEN ask the server for fresh data.
    // Automatic per-query refetching (react-query's refetchOnReconnect) is
    // disabled globally (see _layout.tsx) specifically so this is the sole
    // path — two independent "reconnect" handlers racing each other is what
    // let a stale server response overwrite a just-completed local delivery.
    const catchUp = async (reason: CatchUpReason) => {
      if (reason === 'timer') {
        // Lotes 267-268: con la app al frente, cada 15 minutos se suben los pedidos pendientes y se revisa si toca descargar otra vez
        void salesSyncAuto().finally(() => void salesCatchUp());
        return;
      }
      await drainOutbox();
      void client.invalidateQueries();
      // Lote 270: al volver la señal los pedidos que esperaban su backoff se intentan ya (el backoff empieza de nuevo)
      if (reason === 'reconnect') await salesResetBackoff();
      // Lote 268: primero se suben los pedidos de venta tomados sin conexión (CHECK, o SUBMIT con SESSION) y después
      // Lote 267: la descarga de ventas sin conexión, si toca (sin datos o vieja); sin sesión de vendedor no hace nada
      void salesSyncAuto().finally(() => void salesCatchUp());
      // Lote 270: el recordatorio local se recalcula al abrir y al volver al frente (aunque no haya señal)
      if (reason !== 'reconnect') void refreshSalesReminders();
    };

    const stopNetInfo = initOnlineManager();
    // Lote 270: el cableado (al abrir, al volver al frente, al volver la señal y cada 15 min al frente) es puro y tiene prueba (scripts/test-sales-background.mjs)
    const stop = wireCatchUp(
      {
        isOnline: () => onlineManager.isOnline(),
        isActive: () => AppState.currentState === 'active',
        onOnlineChange: (cb) => onlineManager.subscribe(cb),
        onAppStateChange: (cb) => {
          const sub = AppState.addEventListener('change', cb);
          return () => sub.remove();
        },
        every: (ms, cb) => {
          const id = setInterval(cb, ms);
          return () => clearInterval(id);
        },
        run: (reason) => void catchUp(reason),
      },
      CATCH_UP_EVERY_MINUTES * 60_000,
    );

    return () => {
      stopNetInfo?.();
      stop();
    };
  }, [client]);

  return (
    <PersistQueryClientProvider
      client={client}
      persistOptions={{ persister: sqlitePersister, maxAge: ONE_DAY }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
