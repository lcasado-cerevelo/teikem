import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { t as translate } from 'i18next';
import { getAccessToken } from '@config/axios';
import { SALES_FIELD_TASK } from './fieldTask';
import { fieldStore, useFieldRouteStore } from './fieldStore';
import { uploadFieldPoints } from './fieldUpload';
import { endFieldSession } from './fieldApi';

// Lote 256 — encender y apagar la tarea del vendedor. El seguimiento del chofer (src/tracking) es otra tarea y no se toca aquí.

export type PermissionOutcome = 'background' | 'foreground' | 'denied';

/** Pide el permiso de ubicación (la pantalla ya mostró el aviso de privacidad). En «Persígueme» pide además «siempre» (para seguir con la pantalla apagada). */
export async function requestFieldPermission(mode: 'TRACK' | 'CHECKIN'): Promise<PermissionOutcome> {
  if (Platform.OS === 'web') return 'foreground';
  try {
    let fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) return 'denied';
    if (mode === 'CHECKIN') return 'foreground';
    let bg = await Location.getBackgroundPermissionsAsync();
    if (!bg.granted) bg = await Location.requestBackgroundPermissionsAsync().catch(() => bg);
    return bg.granted ? 'background' : 'foreground';
  } catch {
    return 'denied';
  }
}

/** Arranca la tarea si no está corriendo (solo con el permiso ya dado: aquí no se pregunta nada). Devuelve false si falta el permiso. */
export async function ensureFieldTask(): Promise<boolean> {
  if (Platform.OS === 'web') return true;
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) return false;
    if (await Location.hasStartedLocationUpdatesAsync(SALES_FIELD_TASK)) return true;
    await Location.startLocationUpdatesAsync(SALES_FIELD_TASK, {
      accuracy: Location.Accuracy.Balanced,
      // sin distancia mínima: parado también hacen falta muestras (para la parada y para el punto cada 5 min); el filtro está en fieldCore.shouldKeepPing
      distanceInterval: 0,
      timeInterval: 30_000,
      pausesUpdatesAutomatically: false,
      activityType: Location.LocationActivityType.Other,
      showsBackgroundLocationIndicator: true,
      foregroundService: { notificationTitle: translate('FIELD_ROUTE.NOTIFICATION_TITLE'), notificationBody: translate('FIELD_ROUTE.NOTIFICATION_BODY'), killServiceOnDestroy: false },
    });
    return true;
  } catch {
    return false; // sin servicio de ubicación: se reintenta al volver a la app
  }
}

export async function stopFieldTask(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(SALES_FIELD_TASK)) await Location.stopLocationUpdatesAsync(SALES_FIELD_TASK);
  } catch {
    /* no estaba corriendo */
  }
}

/** Al terminar la jornada (o si el servidor dice que ya no hay una abierta): apaga la tarea, olvida la jornada y sube lo pendiente. */
export async function finishLocalSession(): Promise<void> {
  await stopFieldTask();
  await useFieldRouteStore.getState().setSession(null);
  await uploadFieldPoints().catch(() => false);
}

/** Antes de cerrar sesión (con los tokens todavía en memoria): sube lo pendiente y cierra en el servidor la jornada abierta. Sin señal no bloquea. */
export async function closeFieldRouteForLogout(): Promise<void> {
  if (Platform.OS !== 'web') await stopFieldTask();
  await uploadFieldPoints().catch(() => false);
  const s = await fieldStore.getSession();
  if (s && getAccessToken(s.tenantId)) await endFieldSession(s.tenantId, s.sessionId, null).catch(() => undefined);
}

/** Al cerrar sesión el teléfono queda limpio: se detiene y se borra todo lo del vendedor (también el aviso aceptado). */
export async function resetFieldRoute(): Promise<void> {
  await stopFieldTask();
  await fieldStore.clearAll();
  useFieldRouteStore.setState({ session: null, pending: null, permissionLost: false, pendingPoints: 0 });
}
