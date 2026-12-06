import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { t as translate } from 'i18next';
import { getAccessToken } from '@config/axios';
import { getCurrentFix } from '@utils/location';
import { decline, detectStop, needsNearbyCheck, pickSuggestion, suggestionAlive } from './stopCore';
import { fetchNearbyClients, postFieldVisit } from './fieldApi';
import { fieldStore, type PendingSuggestion } from './fieldStore';
import type { FieldVisit } from './fieldTypes';

// Lote 256 — la sugerencia «Llegaste a {cliente}. ¿Registrar la visita?». La reglas están en stopCore.ts (puras); aquí se juntan con el almacén y la red.
// La corre la tarea en segundo plano (con cada ubicación nueva) y el layout cada 30 s con la app abierta. Con la app en segundo plano se avisa con una
// notificación local (al tocarla abre «Ruta de visitas»); con la app abierta pregunta el layout.

/** Tipo de los datos de la notificación local (lo reconoce usePushRegistration para abrir la pantalla). */
export const FIELD_SUGGESTION_KIND = 'SALES_FIELD_SUGGESTION';

let inFlight: Promise<PendingSuggestion | null> | null = null;

/** Revisa si está parado cerca de un cliente; si hay sugerencia NUEVA la guarda y la devuelve (null = nada nuevo). */
export function checkForSuggestion(opts: { notify: boolean }): Promise<PendingSuggestion | null> {
  if (!inFlight) inFlight = run(opts).catch(() => null).finally(() => (inFlight = null));
  return inFlight;
}

async function run({ notify }: { notify: boolean }): Promise<PendingSuggestion | null> {
  const session = await fieldStore.getSession();
  if (!session || session.mode !== 'TRACK') return null;
  const now = Date.now();
  if (suggestionAlive(await fieldStore.getPending(), session.sessionId, now)) return null; // ya hay una pregunta abierta
  const cfg = await fieldStore.getConfig();
  const stop = detectStop(await fieldStore.getSamples(), now, cfg.stopMinutes, cfg.stopRadiusMeters);
  if (!stop || !needsNearbyCheck(stop, await fieldStore.getLastCheck(), cfg.stopRadiusMeters)) return null;
  if (!getAccessToken(session.tenantId)) return null; // sin sesión en memoria: se revisa al abrir la app
  const nearby = await fetchNearbyClients(session.tenantId, stop.lat, stop.lng); // sin señal lanza: se reintenta en la próxima revisión
  await fieldStore.setLastCheck({ lat: stop.lat, lng: stop.lng, atMs: now });
  const client = pickSuggestion(nearby, { declined: await fieldStore.getDeclined(), visits: await fieldStore.getVisits(), nowMs: now, radiusM: cfg.nearbyRadiusMeters, stop, holdMs: cfg.suggestCooldownMinutes * 60_000 });
  if (!client) return null;
  const pending: PendingSuggestion = { tenantId: session.tenantId, sessionId: session.sessionId, client, lat: stop.lat, lng: stop.lng, arrivedAtMs: stop.sinceMs, createdAtMs: now };
  await fieldStore.setPending(pending);
  if (notify && Platform.OS !== 'web') {
    await Notifications.scheduleNotificationAsync({
      content: { title: translate('FIELD_ROUTE.SUGGEST_TITLE'), body: translate('FIELD_ROUTE.SUGGEST_BODY', { client: client.name }), data: { kind: FIELD_SUGGESTION_KIND } },
      trigger: Platform.OS === 'android' ? { channelId: 'avisos' } : null,
    }).catch(() => undefined);
  }
  return pending;
}

/** «Sí»: registra la visita con origen SUGGESTED (el servidor no cambia la ubicación del cliente) y llegada = cuando se paró ahí. */
export async function acceptSuggestion(p: PendingSuggestion): Promise<FieldVisit> {
  const fix = (await getCurrentFix(8_000)) ?? { lat: p.lat, lng: p.lng };
  const visit = await postFieldVisit(p.tenantId, p.sessionId, p.client.publicId, fix, 'SUGGESTED', new Date(p.arrivedAtMs).toISOString());
  await rememberVisit(p.client.publicId, visit.arrivedAtUtc || new Date(p.arrivedAtMs).toISOString());
  await fieldStore.setPending(null);
  return visit;
}

/** «No»: no se vuelve a preguntar por ese cliente durante `suggestCooldownMinutes` (2 horas). */
export async function declineSuggestion(p: PendingSuggestion): Promise<void> {
  const cfg = await fieldStore.getConfig();
  await fieldStore.setDeclined(decline(await fieldStore.getDeclined(), p.client.publicId, Date.now(), cfg.suggestCooldownMinutes * 60_000));
  await fieldStore.setPending(null);
}

export async function rememberVisit(clientPublicId: string, arrivedAtUtc: string): Promise<void> {
  const visits = await fieldStore.getVisits();
  await fieldStore.setVisits([...visits, { clientPublicId, arrivedAtUtc }].slice(-100));
}
