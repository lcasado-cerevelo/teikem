import { storage } from './db';
import { sqlitePersister } from './persister';
import { forgetSalesSession } from './salesStore';
import { clearSalesNotices } from './salesNotify';

// Wipe every piece of DURABLE local state belonging to the driver who is
// logging out: the outbox queue and the persisted react-query cache. Without
// this, the next driver to log in on the same phone inherits the previous
// driver's shipments/manifests from the restored cache (and the static
// ['me'] query key happily serves the old identity).
//
// In-memory state (the live QueryClient, the zustand bridge store) is the
// caller's responsibility — it lives in React land and is cleared in
// AuthContext.logout.
export async function clearOfflineData(): Promise<void> {
  await storage.clearOutbox();
  await storage.scanClear();   // Lote 216: la descarga del escaneo de quien cierra sesión
  // Lote 267: la cartera y los precios descargados (datos de clientes). Los PEDIDOS locales se quedan (van por usuario y compañía y se envían cuando la misma persona
  // vuelva a entrar); solo se borran si el vendedor lo confirma en Perfil (discardLocalOrders).
  await storage.salesClear();
  // Lote 270: la tarea en segundo plano ya no tiene de quién subir pedidos, y los recordatorios del que se fue no le salen al siguiente
  await forgetSalesSession();
  await clearSalesNotices().catch(() => undefined);
  await sqlitePersister.removeClient();
}
