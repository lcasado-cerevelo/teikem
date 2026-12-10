import { Platform } from 'react-native';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { BACKGROUND_MIN_INTERVAL_MINUTES } from '@utils/salesBackgroundRules';

// Lote 270 — alta y baja de la tarea en segundo plano de los pedidos de venta (la tarea se DEFINE en offline/salesBackground.ts, cargado por el layout raíz).
// expo-background-task usa WorkManager en Android (cada 15 min como mínimo, solo con red) y BGTaskScheduler en iOS (BGProcessingTask con red; el sistema decide
// cuándo, según batería, uso y señal: puede tardar horas o no correr). Se registra solo mientras hay algo que subir y se da de baja cuando ya no.

export const SALES_SYNC_TASK = 'teikem-sales-sync';

let last: boolean | null = null;

export async function syncBackgroundRegistration(want: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    const registered = await TaskManager.isTaskRegisteredAsync(SALES_SYNC_TASK);
    if (want && !registered) await BackgroundTask.registerTaskAsync(SALES_SYNC_TASK, { minimumInterval: BACKGROUND_MIN_INTERVAL_MINUTES });
    else if (!want && registered) await BackgroundTask.unregisterTaskAsync(SALES_SYNC_TASK);
    last = want;
  } catch {
    /* sin el módulo nativo (una versión instalada antes del Lote 270) o el sistema no lo permite: quedan el recordatorio y la sincronización al abrir */
  }
}

/** Para pruebas y diagnóstico: lo último que se pidió (true = registrada). */
export function lastBackgroundWanted(): boolean | null {
  return last;
}
