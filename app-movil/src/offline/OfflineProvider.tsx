import { useEffect } from 'react';
import { AppState } from 'react-native';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { sqlitePersister } from './persister';
import { initOnlineManager } from './netStatus';
import { drainOutbox } from './syncEngine';
import { storage } from './db';
import { salesCatchUp } from './salesStore';
import { salesSyncAuto } from './salesSync';
import { CATCH_UP_EVERY_MINUTES } from '@utils/offlineSalesRules';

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
    const catchUp = async () => {
      await drainOutbox();
      void client.invalidateQueries();
      // Lote 268: primero se suben los pedidos de venta tomados sin conexión (CHECK, o SUBMIT con SESSION) y después
      // Lote 267: la descarga de ventas sin conexión, si toca (sin datos o vieja); sin sesión de vendedor no hace nada
      void salesSyncAuto().finally(() => void salesCatchUp());
    };

    const stopNetInfo = initOnlineManager();
    const stopOnline = onlineManager.subscribe((online) => {
      if (online) void catchUp();
    });
    const appStateSub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void catchUp();
    });

    void catchUp();
    // Lotes 267-268: con la app al frente, cada 15 minutos se suben los pedidos pendientes y se revisa si toca descargar otra vez (no hay tarea en segundo plano)
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void salesSyncAuto().finally(() => void salesCatchUp());
    }, CATCH_UP_EVERY_MINUTES * 60_000);

    return () => {
      stopNetInfo?.();
      stopOnline();
      appStateSub.remove();
      clearInterval(timer);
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
