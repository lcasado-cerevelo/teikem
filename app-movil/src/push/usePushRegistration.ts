import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { t as translate } from 'i18next';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { api, getCompanyTenantIds } from '@config/axios';
import { useAuth } from '@hooks/AuthContext';
import { FIELD_SUGGESTION_KIND } from '@/fieldroute/fieldSuggest';
import { isSalesNoticeKind, SALES_REMINDER_KIND } from '@/offline/salesNotify';

// Avisos emergentes (Firebase). Con la app abierta el aviso se muestra igual; al tocarlo abre la pestaña de avisos (o la conversación, si es un mensaje del chat).
// Lote 270: el recordatorio local de pedidos sin enviar NO se muestra con la app al frente (la app ya enseña el aviso «Tienes N pedidos sin enviar»).
Notifications.setNotificationHandler({
  handleNotification: async (n) =>
    n.request.content.data?.kind === SALES_REMINDER_KIND
      ? { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }
      : { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false },
});

/**
 * Registra el teléfono para recibir avisos: pide el permiso de notificaciones, crea el canal «avisos» y manda el token de FCM a TODAS las compañías del chofer
 * (cada una lo guarda para sus avisos). Se repite cuando cambian las compañías con sesión. Sin permiso o sin Firebase en esta marca, la app sigue: los avisos quedan en la bandeja.
 */
export function usePushRegistration() {
  const { companies, isLoggedIn } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const key = companies.filter((c) => !c.blocked).map((c) => c.tenantId).join(',');
  const done = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web' || !isLoggedIn || !key || done.current === key) return;
    let cancelled = false;
    void (async () => {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('avisos', { name: translate('NOTICES.CHANNEL'), importance: Notifications.AndroidImportance.HIGH });
        }
        let perm = await Notifications.getPermissionsAsync();
        if (!perm.granted) perm = await Notifications.requestPermissionsAsync();
        if (!perm.granted || cancelled) return;
        const token = await Notifications.getDevicePushTokenAsync();
        if (cancelled || typeof token.data !== 'string') return;
        const body = { platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID', pushToken: token.data, appVersion: Constants.expoConfig?.version ?? null };
        await Promise.allSettled(getCompanyTenantIds().map((tenantId) => api.post('mobile/device', body, { tenantId })));
        done.current = key;
      } catch {
        /* sin Firebase en esta marca o sin permiso: queda la bandeja */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, key]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const received = Notifications.addNotificationReceivedListener(() => {
      void qc.invalidateQueries({ queryKey: ['notices'] });
      void qc.invalidateQueries({ queryKey: ['threads'] });
      // Lote 258: el aviso de autorizada / rechazada / caducada cambia «Mis pedidos» (chip y motivo)
      void qc.invalidateQueries({ queryKey: ['my-sales-orders'] });
      void qc.invalidateQueries({ queryKey: ['my-sales-auth'] });
    });
    const tapped = Notifications.addNotificationResponseReceivedListener((response) => {
      void qc.invalidateQueries({ queryKey: ['notices'] });
      void qc.invalidateQueries({ queryKey: ['threads'] });
      // un mensaje del chat abre su conversación; la sugerencia de visita (Lote 256), «Ruta de visitas»; cualquier otro aviso, la bandeja de avisos
      const data = response.notification.request.content.data as { kind?: string; thread?: string; tenant?: string } | undefined;
      // Lote 270: los avisos locales de pedidos sin enviar los abre useSalesNoticeTaps (espera a que la app esté desbloqueada)
      if (isSalesNoticeKind(data?.kind)) return;
      if (data?.kind === FIELD_SUGGESTION_KIND) router.push('/(auth)/FieldRoute');
      else if (data?.kind === 'MESSAGE' && data.thread && data.tenant) router.push({ pathname: '/(auth)/Chat', params: { tenantId: data.tenant, threadId: data.thread } });
      else if (data?.kind === 'MESSAGE') router.push('/(auth)/(tabs)/messages');
      else router.push('/(auth)/(tabs)/notices');
    });
    return () => {
      received.remove();
      tapped.remove();
    };
  }, [qc, router]);
}
