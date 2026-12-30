import { useEffect } from 'react';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@hooks/AuthContext';
import { useAuthSync, useAutoSync } from '@hooks/queries';
import { useAppStore } from '@/stores';
import { usePushRegistration } from '@/push/usePushRegistration';
import { useSalesNoticeTaps } from '@hooks/useSalesNotices';
import { useRouteTracking } from '@/tracking/useRouteTracking';
import { useSalesFieldRoute } from '@/fieldroute/useSalesFieldRoute';
import LockScreen from '@components/LockScreen';
import { DeviceRegisterOffer } from '@components/sales/DeviceKey';
import { useAccess } from '@hooks/access';
import { salesCatchUp, setSalesSession } from '@/offline/salesStore';
import { salesSyncAuto } from '@/offline/salesSync';
import { refreshSalesReminders } from '@/offline/salesNotify';
import { OFFLINE_PERMISSION } from '@utils/offlineSalesRules';
import Legal from './Legal';

export default function AuthLayout() {
  const { isLoggedIn, locked, legalRequired, user } = useAuth();
  // Lote 267: las compañías donde la persona toma pedidos sin conexión (sales.create y sales.offline): la descarga automática es para ellas
  const access = useAccess();
  const offlineTenants = access.companiesWith('sales.create').filter((c) => (c.permissions ?? []).includes(OFFLINE_PERMISSION)).map((c) => c.tenantId).join(',');
  const userId = user?.userId ?? null;
  useEffect(() => {
    setSalesSession(isLoggedIn && userId ? { userId, tenantIds: offlineTenants ? offlineTenants.split(',').map(Number) : [] } : null);
    // Lote 268: al entrar (o al cambiar las compañías) se suben los pedidos pendientes y después se descarga lo que toque
    if (isLoggedIn && userId && offlineTenants) void salesSyncAuto().finally(() => void salesCatchUp());
    // Lote 270: el recordatorio local de pedidos sin enviar se calcula al entrar (y la tarea en segundo plano se registra si hay algo que subir)
    if (isLoggedIn && userId && offlineTenants) void refreshSalesReminders();
  }, [isLoggedIn, userId, offlineTenants]);
  // Sincroniza las entregas del chofer apenas autentica (no-op si no hay sesión).
  useAuthSync();

  // Y después, cada N minutos (configurable en Perfil; 20 por defecto). El
  // valor vive en el store (compartido con Perfil) para que cambiarlo ahí
  // mueva de inmediato el timer que ya está corriendo aquí.
  const syncIntervalMinutes = useAppStore((s) => s.syncIntervalMinutes);
  const hydrateSyncIntervalMinutes = useAppStore((s) => s.hydrateSyncIntervalMinutes);
  useEffect(() => {
    void hydrateSyncIntervalMinutes();
  }, [hydrateSyncIntervalMinutes]);
  useAutoSync(syncIntervalMinutes);
  // Seguimiento de la ruta mientras haya una ruta en curso (la tarea en segundo plano se define en el layout raíz).
  const hydrateTrackingEnabled = useAppStore((s) => s.hydrateTrackingEnabled);
  useEffect(() => {
    void hydrateTrackingEnabled();
  }, [hydrateTrackingEnabled]);
  useRouteTracking();
  // Lote 256: la ruta del vendedor (solo con una jornada abierta; sin ella no hace nada)
  useSalesFieldRoute();
  usePushRegistration();
  // Lote 270: tocar el recordatorio de pedidos sin enviar o «Un pedido necesita tu atención» abre «Pendientes de enviar» (ya desbloqueada la app)
  useSalesNoticeTaps(isLoggedIn && !locked && legalRequired !== true);

  if (!isLoggedIn) return <Redirect href="/(no-auth)/Login" />;
  // con «Abrir con huella» activo, la app arranca y vuelve de segundo plano bloqueada
  if (locked) return <LockScreen />;

  // primer ingreso o documento nuevo: primero se acepta la política de privacidad y los términos de uso (sin aceptarlos no se ve nada más)
  if (legalRequired === true) return <Legal />;

  return (
    <>
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="OrdersList/index" />
      <Stack.Screen name="Orders/index" />
      <Stack.Screen name="Trips/index" />
      <Stack.Screen name="Scan/index" />
      <Stack.Screen name="TripDetails/index" />
      <Stack.Screen name="StreetAssign/index" />
      <Stack.Screen name="Clients/index" />
      <Stack.Screen name="Consignees/index" />
      <Stack.Screen name="Stock/index" />
      <Stack.Screen name="SalesOrders/index" />
      <Stack.Screen name="NewSalesOrder/index" />
      <Stack.Screen name="SalesPending/index" />
      <Stack.Screen name="FieldRoute/index" />
      <Stack.Screen name="VisitReport/index" />
      <Stack.Screen name="VisitReport/Visit" />
      <Stack.Screen name="AcceptManifest/index" />
      <Stack.Screen name="ShipmentDetails/index" options={{ presentation: 'modal' }} />
      <Stack.Screen name="Chat/index" />
      <Stack.Screen name="NewChat/index" />
    </Stack>
    {/* 2026-12-30: después de entrar, con señal, se ofrece «Registrar este teléfono para firmar pedidos» (a quien toma pedidos sin conexión y no lo tiene) */}
    <DeviceRegisterOffer />
    </>
  );
}
