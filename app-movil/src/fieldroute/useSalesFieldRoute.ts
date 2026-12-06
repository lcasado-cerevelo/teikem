import { useCallback, useEffect, useRef } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { fieldStore, useFieldRouteStore } from './fieldStore';
import { ensureFieldTask, stopFieldTask } from './fieldControl';
import { refreshFieldConfig, uploadFieldPoints } from './fieldUpload';
import { acceptSuggestion, checkForSuggestion, declineSuggestion } from './fieldSuggest';
import { suggestionAlive } from './stopCore';

/** Cada cuánto se revisa la parada con la app abierta. */
const CHECK_EVERY_MS = 30_000;

// Lote 256 — vive en el layout del personal (como useRouteTracking del chofer, que no se toca): con una jornada «Persígueme» abierta mantiene viva la tarea de
// ubicación del vendedor, sube por lotes cada `uploadEverySeconds`, revisa la parada y pregunta «Llegaste a {cliente}. ¿Registrar la visita?» en cualquier pantalla.
// Sin jornada (o en «Solo llegadas») la tarea queda apagada: fuera de la jornada la app no registra nada.
export function useSalesFieldRoute() {
  const { t } = useTranslation();
  const session = useFieldRouteStore((s) => s.session);
  const pending = useFieldRouteStore((s) => s.pending);
  const refresh = useFieldRouteStore((s) => s.refresh);
  const hydrated = useFieldRouteStore((s) => s.hydrated);
  const track = session?.mode === 'TRACK';
  const asking = useRef<string | null>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // La tarea: encendida solo con jornada «Persígueme».
  useEffect(() => {
    if (Platform.OS === 'web' || !hydrated) return;
    if (track) void ensureFieldTask().then((ok) => useFieldRouteStore.getState().setPermissionLost(!ok));
    else void stopFieldTask();
  }, [hydrated, track, session?.sessionId]);

  const tick = useCallback(async () => {
    const s = useFieldRouteStore.getState().session;
    if (!s) return;
    if (s.mode === 'TRACK' && AppState.currentState === 'active') await checkForSuggestion({ notify: false });
    const p = await fieldStore.getPending();
    const alive = suggestionAlive(p, s.sessionId, Date.now());
    useFieldRouteStore.setState({ pending: alive ? p : null });
    if (p && !alive) await fieldStore.setPending(null);
  }, []);

  // Subida por lotes y revisión de la parada mientras haya jornada; al volver a la app se revisa el permiso y se sube lo pendiente.
  useEffect(() => {
    if (!session) return;
    let upTimer: ReturnType<typeof setInterval> | undefined;
    void refreshFieldConfig(session.tenantId)
      .then(() => fieldStore.getConfig())
      .then((cfg) => {
        upTimer = setInterval(() => void uploadFieldPoints().catch(() => false), cfg.uploadEverySeconds * 1000);
      });
    void uploadFieldPoints().catch(() => false);
    const checkTimer = setInterval(() => void tick(), CHECK_EVERY_MS);
    void tick();
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      void (async () => {
        if (useFieldRouteStore.getState().session?.mode === 'TRACK' && Platform.OS !== 'web') useFieldRouteStore.getState().setPermissionLost(!(await ensureFieldTask()));
        await uploadFieldPoints().catch(() => false);
        await tick();
      })();
    });
    return () => {
      if (upTimer) clearInterval(upTimer);
      clearInterval(checkTimer);
      sub.remove();
    };
  }, [session, tick]);

  // La pregunta (en el teléfono; la pantalla «Ruta de visitas» además la muestra como tarjeta).
  useEffect(() => {
    if (Platform.OS === 'web' || !pending || asking.current === pending.client.publicId + pending.createdAtMs) return;
    asking.current = pending.client.publicId + pending.createdAtMs;
    const p = pending;
    Alert.alert(t('FIELD_ROUTE.SUGGEST_TITLE'), t('FIELD_ROUTE.SUGGEST_BODY', { client: p.client.name }), [
      {
        text: t('FIELD_ROUTE.SUGGEST_NO'),
        style: 'cancel',
        onPress: () => void declineSuggestion(p).then(() => useFieldRouteStore.setState({ pending: null })),
      },
      {
        text: t('FIELD_ROUTE.SUGGEST_YES'),
        onPress: () =>
          void acceptSuggestion(p)
            .then(() => {
              useFieldRouteStore.setState({ pending: null, visitsVersion: useFieldRouteStore.getState().visitsVersion + 1 });
            })
            .catch(() => Alert.alert(t('FIELD_ROUTE.ERROR_TITLE'), t('FIELD_ROUTE.SUGGEST_FAILED'))),
      },
    ]);
  }, [pending, t]);
}
