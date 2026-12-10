import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useFocusEffect, useRouter } from 'expo-router';
import { isSalesNoticeKind, noticePermission, setPendingScreenVisible, type NoticePermission } from '@/offline/salesNotify';

// Lote 270 — lo que las pantallas usan de los avisos locales de pedidos sin enviar.

/**
 * Tocar «Tienes N pedidos sin enviar» o «Un pedido necesita tu atención» abre «Pendientes de enviar» (de la compañía del aviso). También si la app estaba
 * cerrada y la abrió el aviso (getLastNotificationResponse). Espera a que la app esté lista (`ready`: sesión, sin bloqueo de huella ni documento legal).
 */
export function useSalesNoticeTaps(ready: boolean): void {
  const router = useRouter();
  const pending = useRef<{ tenant?: string } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const take = (r: Notifications.NotificationResponse | null) => {
      const data = r?.notification.request.content.data as { kind?: string; tenant?: string } | undefined;
      if (!r || !isSalesNoticeKind(data?.kind)) return false;
      pending.current = { tenant: data?.tenant };
      setTick((n) => n + 1);
      return true;
    };
    if (take(Notifications.getLastNotificationResponse())) Notifications.clearLastNotificationResponse();
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      take(r);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!ready || !pending.current) return;
    const p = pending.current;
    pending.current = null;
    router.push({ pathname: '/(auth)/SalesPending', params: p.tenant ? { tenantId: p.tenant } : {} });
  }, [ready, tick, router]);
}

/** «Pendientes de enviar» a la vista: mientras se ve, no se avisa «requiere atención» (el vendedor ya lo está viendo) y se quita el aviso de la bandeja. */
export function usePendingScreenVisible(): void {
  useFocusEffect(
    useCallback(() => {
      setPendingScreenVisible(true);
      return () => setPendingScreenVisible(false);
    }, []),
  );
}

/** El permiso de avisos (para decir en «Pendientes de enviar» si están apagados); se vuelve a leer al volver a la pantalla y al volver la app al frente. */
export function useNoticePermission(): { status: NoticePermission; canAskAgain: boolean; reload: () => void } {
  const [state, setState] = useState<{ status: NoticePermission; canAskAgain: boolean }>({ status: 'granted', canAskAgain: false });
  const reload = useCallback(() => {
    void noticePermission().then(setState);
  }, []);
  useFocusEffect(reload);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') reload();
    });
    return () => sub.remove();
  }, [reload]);
  return { ...state, reload };
}
