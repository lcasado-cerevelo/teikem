import { AppState, Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import { makePoint, pushBounded, pushSample, shouldKeepPing } from './fieldCore';
import { fieldStore } from './fieldStore';
import { uploadFieldPoints } from './fieldUpload';
import { checkForSuggestion } from './fieldSuggest';

// Lote 256 — tarea de ubicación en segundo plano del VENDEDOR (otra tarea, otro nombre y otro almacén que el seguimiento del chofer, `teikem-route-tracking`).
// Se DEFINE al cargar la app (la importa el layout raíz) para que el sistema pueda despertarla con la pantalla apagada. Solo corre con una jornada
// «Persígueme» abierta: si llega una ubicación sin jornada, la tarea se apaga sola (fuera de la jornada no se registra nada).
// Aquí se guarda en el teléfono (un punto cada `pingEverySeconds` o `minDistanceMeters`), se juntan muestras para detectar la parada y se sube cada `uploadEverySeconds`.
export const SALES_FIELD_TASK = 'teikem-sales-field-route';

let lastUploadAttempt = 0;

if (Platform.OS !== 'web') {
  TaskManager.defineTask(SALES_FIELD_TASK, async ({ data, error }: TaskManager.TaskManagerTaskBody<{ locations?: Location.LocationObject[] }>) => {
    if (error || !data?.locations?.length) return;
    const session = await fieldStore.getSession();
    if (!session || session.mode !== 'TRACK') {
      await Location.stopLocationUpdatesAsync(SALES_FIELD_TASK).catch(() => undefined);
      return;
    }
    const cfg = await fieldStore.getConfig();
    let buffer = await fieldStore.getBuffer();
    let samples = await fieldStore.getSamples();
    const stored = await fieldStore.getLast();
    let last = stored && stored.sessionId === session.sessionId ? stored : null;
    let changed = false;
    for (const loc of data.locations) {
      const at = loc.timestamp || Date.now();
      const { latitude, longitude, accuracy, speed } = loc.coords;
      samples = pushSample(samples, { lat: latitude, lng: longitude, atMs: at, accuracyM: accuracy ?? null }, Date.now());
      if (!shouldKeepPing(last, latitude, longitude, at, accuracy ?? null, cfg)) continue;
      const point = makePoint(session.tenantId, session.sessionId, latitude, longitude, at, accuracy, speed);
      buffer = pushBounded(buffer, point);
      last = point;
      changed = true;
    }
    await fieldStore.setSamples(samples);
    if (changed) {
      await fieldStore.setBuffer(buffer);
      await fieldStore.setLast(last);
    }
    if (Date.now() - lastUploadAttempt >= cfg.uploadEverySeconds * 1000) {
      lastUploadAttempt = Date.now();
      await uploadFieldPoints().catch(() => false);
    }
    await checkForSuggestion({ notify: AppState.currentState !== 'active' });
  });
}
