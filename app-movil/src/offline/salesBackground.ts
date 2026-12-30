import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import { storage } from './db';
import { restoreSalesSession } from './salesStore';
import { salesResetBackoff, salesSyncAuto } from './salesSync';
import { refreshSalesReminders } from './salesNotify';
import { SALES_SYNC_TASK } from './salesBackgroundRegistration';
import { ensureBackgroundSession } from '@services/auth/sessionRenewal';
import { BACKGROUND_AUTO, backgroundWorkCount } from '@utils/salesBackgroundRules';

// Lote 270 — SINCRONIZACIÓN EN SEGUNDO PLANO de los pedidos de venta tomados sin conexión (MEJOR ESFUERZO).
// Se DEFINE al cargar la app (la importa el layout raíz, como las tareas de ubicación) para que el sistema pueda despertarla con la app cerrada. Hace lo MISMO
// que la sincronización automática del Lote 268 pero SOLO en modo CHECK: sube los pedidos como BORRADOR (sin reservar inventario ni mandar correo), revisa
// descartes y pregunta por los que esperan autorización. NUNCA solicita (SUBMIT): eso exige la confirmación del vendedor (Lote 261).
// 2026-12-30 (pedido de Luis): la EXCEPCIÓN son los pedidos FIRMADOS por el teléfono al guardarlos (services/deviceKey.ts): esos sí se solicitan aquí, con su
// firma y sin pedir nada (la firma ES la confirmación del vendedor); al solicitarse sale el aviso «Pedido enviado».
//  - Android (WorkManager): corre cada 15 min o más, solo con red; algunos fabricantes la frenan con el ahorro de batería; si el vendedor «fuerza la detención»
//    de la app, no vuelve a correr hasta abrirla.
//  - iOS (BGTaskScheduler): el sistema decide si y cuándo (batería, red, cuánto usa la persona la app); si el vendedor cierra la app deslizándola en el
//    selector, no corre hasta abrirla otra vez. NO hay garantía: por eso existe el recordatorio local (salesNotify.ts).
// Sin pantallas: la sesión de ventas sale del teléfono (restoreSalesSession) y los tokens se renuevan con la sesión guardada (ensureBackgroundSession), sin
// cerrar nunca la sesión. Si algo falta (sin sesión, el servidor la rechazó, sin señal) no hace nada: queda para la próxima o para cuando se abra la app.

export type BackgroundOutcome = 'NO_SESSION' | 'NOTHING' | 'NO_AUTH' | 'DONE';

/** Lo que hace la tarea cada vez que el sistema la despierta. Nunca lanza. */
export async function runSalesBackgroundSync(): Promise<BackgroundOutcome> {
  try {
    await storage.init();
    const session = await restoreSalesSession();
    if (!session) return 'NO_SESSION';
    const orders = await storage.salesOrderList(session.userId);
    if (backgroundWorkCount(orders) === 0) {
      await refreshSalesReminders({ manageBackground: false });
      return 'NOTHING';
    }
    if (!(await ensureBackgroundSession())) {
      await refreshSalesReminders({ manageBackground: false });
      return 'NO_AUTH';
    }
    // la sesión de la app vale: la sincronización automática usa la sesión de ventas en memoria (sin pantallas no la puso nadie)
    await restoreSalesSession(true);
    // el sistema solo la lanza con red: los que esperaban su próximo intento por falta de señal se intentan ya (el backoff empieza de nuevo)
    await salesResetBackoff();
    await salesSyncAuto(BACKGROUND_AUTO); // al terminar avisa lo que requiere atención y recalcula el recordatorio (afterSalesSync)
    return 'DONE';
  } catch {
    return 'NOTHING';
  }
}

if (Platform.OS !== 'web') {
  TaskManager.defineTask(SALES_SYNC_TASK, async () => {
    const r = await runSalesBackgroundSync();
    await storage.kvSet('sales.background.last', JSON.stringify({ at: Date.now(), outcome: r })).catch(() => undefined);
    return BackgroundTask.BackgroundTaskResult.Success;
  });
}
