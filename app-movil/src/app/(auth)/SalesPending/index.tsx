import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Text } from '@components/Text';
import ScreenHeader from '@components/ScreenHeader';
import CompanyChips from '@components/CompanyChips';
import { Badge, Button, ErrorText, Field, Help, SumRow } from '@components/sales/ui';
import { PasswordSheet } from '@components/sales/SubmitSheets';
import { stamp } from '@components/sales/OfflineBar';
import { useAccess } from '@hooks/access';
import { useAuth } from '@hooks/AuthContext';
import { useIsOnline } from '@hooks/useIsOnline';
import { useLocalOrders, useSalesSync } from '@hooks/useSalesOffline';
import { useNoticePermission, usePendingScreenVisible } from '@hooks/useSalesNotices';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { resolveLocalOrder } from '@/offline/salesStore';
import { signLocalOrders } from '@/offline/salesSign';
import { RegisterDeviceSheet, useDeviceKey, useDeviceSigner } from '@components/sales/DeviceKey';
import { needsSignature } from '@utils/deviceKeyRules';
import { loadSyncInfo, salesSyncAuto, salesSyncManual } from '@/offline/salesSync';
import { askNoticePermission } from '@/offline/salesNotify';
import { authenticate, isBiometricAvailable } from '@services/auth/biometricAuth';
import { fetchMfaEnabled, fetchSubmitAuth } from '@services/salesApi';
import { money } from '@utils/salesOrderRules';
import { OFFLINE_PERMISSION, type LocalOrder, type LocalProblem } from '@utils/offlineSalesRules';
import { passwordPlan, planSubmit, type PasswordPlan, type PasswordReason, type SubmitAuthInfo } from '@utils/submitAuthRules';
import {
  canEditLocally, displayState, isDeviceProblemCode, isInfoProblem, isReady, pendingSections, signatureOf, problemKey, resolveActions, syncCounts, type BatchError, type DisplayState, type PushAuth, type ResolveAction,
  type TenantRunResult,
} from '@utils/salesSyncRules';
import { agoParts, staleInfo, STALE_HOURS, type SyncInfo } from '@utils/salesBackgroundRules';

// Lote 268 — PENDIENTES DE ENVIAR (app del vendedor, con sales.create y sales.offline): todos los pedidos tomados sin conexión que siguen en el teléfono, por
// estado (requieren atención, falta confirmar, pendientes, enviándose, borradores, esperando autorización, enviados y descartados de los últimos 7 días).
//  - «Sincronizar»: sube lo que toque. Si hay pedidos listos, pide UNA confirmación para todos los de la compañía (Lote 261: SESSION sin pedir nada, la huella o
//    la contraseña con el código; «Enviar 3 pedido(s) · $X») y los SOLICITA (SUBMIT). La contraseña solo vive en memoria durante el envío.
//  - La sincronización automática (al volver la señal, al abrir la app, al volver al frente) sube en CHECK: borrador sin reservar ni correo («Falta confirmar»).
//  - Cada pedido abre su hoja: QUÉ pasó (título traducido + el mensaje exacto del servidor + la sugerencia) y QUÉ se puede hacer (las acciones del servidor
//    según los permisos: dejar lo disponible, quitar el producto, backorder, aceptar los precios, pedir autorización, autorizar, usar la versión de la oficina,
//    corregir en el paso que toca, reintentar, ver la orden, descartar).
//  - Lote 270: «Última sincronización: hace X» (lo guardado en el teléfono: también la que hizo la tarea en segundo plano), el aviso de más de 6 h con pedidos
//    esperando señal («Abre la app con señal para enviarlos») y, si los avisos del teléfono están apagados, cómo activarlos (el recordatorio no llegaría).
//  - 2026-12-30 (pedido de Luis: que suban solos): los pedidos FIRMADOS con la llave del teléfono se solicitan solos (también desde aquí, sin confirmación:
//    «Sincronizar» solo pide la contraseña o la huella si hay alguno sin firmar). Con el teléfono registrado se pueden firmar aquí los que quedaron sin firma
//    («Firmar N pedido(s)»); sin registrar, se ofrece registrarlo. Si el servidor no aceptó una firma, el pedido dice por qué y ofrece «Confirmar y enviar» y,
//    si la llave ya no vale, «Registrar este teléfono».

type PwState = { reason: PasswordReason; error: string | null; field: 'password' | 'mfaCode' | null; mfa: boolean | null; trusted: boolean };

const SECTION_TONE: Record<string, 'info' | 'warn' | 'caution'> = { NEEDS_ATTENTION: 'warn', NEEDS_CONFIRM: 'caution', LOCAL_DRAFT: 'caution', DISCARDING: 'caution' };

export default function SalesPending() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const router = useRouter();
  const access = useAccess();
  const { user } = useAuth();
  const online = useIsOnline();
  const params = useLocalSearchParams<{ tenantId?: string }>();
  const companies = useMemo(() => access.companiesWith('sales.create').filter((c) => (c.permissions ?? []).includes(OFFLINE_PERMISSION)), [access]);
  const [tenantPick, setTenantPick] = useState<number | null>(params.tenantId ? Number(params.tenantId) : null);
  const company = companies.find((c) => c.tenantId === tenantPick) ?? companies[0] ?? null;
  const tenantId = company?.tenantId ?? 0;
  const perms = company?.permissions ?? [];
  const local = useLocalOrders(company ? user?.userId : null, tenantId || undefined);
  const sync = useSalesSync(tenantId);
  const counts = syncCounts(local.orders);
  const sections = pendingSections(local.orders);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = local.orders.find((o) => o.key === openKey) ?? null;
  const [password, setPassword] = useState<PwState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const lastInfo = useRef<SubmitAuthInfo | null>(null);
  // 2026-12-30: la llave del teléfono
  const deviceKey = useDeviceKey();
  const signer = useDeviceSigner();
  const [registerOpen, setRegisterOpen] = useState(false);
  const registeredHere = deviceKey.registered(tenantId);
  const unsignedKeys = local.orders.filter(needsSignature).map((o) => o.key);
  // si submit-auth no dice si va el código MFA, vale lo que diga la cuenta (como en «Enviar pedido»)
  const mfa = useQuery({ queryKey: ['sales-mfa', tenantId], queryFn: () => fetchMfaEnabled(tenantId), enabled: !!tenantId && online, staleTime: 600_000 });
  // Lote 270: mientras se ve esta pantalla no se avisa «requiere atención»; la última sincronización guardada; el reloj para «hace X» (cada 30 s)
  usePendingScreenVisible();
  const notices = useNoticePermission();
  useEffect(() => {
    if (tenantId) void loadSyncInfo(tenantId);
  }, [tenantId]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const stale = staleInfo({ now, lastOkAt: sync.info?.lastOkAt ?? null, orders: local.orders });

  const summary = t('SALES_SYNC.CONFIRM_SUMMARY', { count: counts.ready, total: money(counts.readyTotal) });

  /** Manda con la confirmación y decide qué sigue: contraseña mala → en su hoja; la verificación venció → la contraseña; si no, el resultado. */
  const send = async (auth: PushAuth | null) => {
    setBusy(true);
    try {
      const r = await salesSyncManual(tenantId, auth);
      const kind = r.error?.kind;
      if (auth && (kind === 'AUTH_PASSWORD' || kind === 'AUTH_MFA')) {
        setPassword((p) => (p ? { ...p, error: r.error?.message ?? t('SALES_SYNC.ERROR.BATCH', { message: '' }), field: kind === 'AUTH_MFA' ? 'mfaCode' : 'password' } : p));
        return;
      }
      if (auth && kind === 'REAUTH') {
        // la sesión o la huella ya no valen (403 aal2_required) o la compañía cambió de modo: se pide la contraseña («la verificación venció»)
        const fresh = (await fetchSubmitAuth(tenantId)) ?? lastInfo.current;
        lastInfo.current = fresh;
        const plan = passwordPlan(fresh, false, 'EXPIRED');
        setPassword({ reason: 'EXPIRED', error: null, field: null, mfa: plan.mfa, trusted: plan.trustedNetwork });
        return;
      }
      setPassword(null);
      setMessage(null);
    } finally {
      setBusy(false);
    }
  };

  const openPassword = (plan: PasswordPlan) => setPassword({ reason: plan.reason, error: null, field: null, mfa: plan.mfa, trusted: plan.trustedNetwork });

  /** «Sincronizar»: sin pedidos listos solo revisa (CHECK); con listos, una confirmación para todos (planSubmit del Lote 261). */
  const onSync = async () => {
    setMessage(null);
    if (!online) return setMessage(t('SALES_SYNC.NO_SIGNAL'));
    // 2026-12-30: los firmados con el teléfono no piden confirmación (van con su firma); solo se confirma si hay alguno listo SIN firmar
    if (counts.readyUnsigned === 0) return send(null);
    setBusy(true);
    const info = await fetchSubmitAuth(tenantId);
    lastInfo.current = info;
    const bio = await isBiometricAvailable();
    setBusy(false);
    const plan = planSubmit(info, { biometricAvailable: bio });
    if (plan.kind === 'SESSION') return send({ authMethod: 'SESSION' });
    if (plan.kind === 'BIOMETRIC') {
      const ok = await authenticate(t('SALES_SYNC.CONFIRM_PROMPT', { count: counts.ready, total: money(counts.readyTotal) }), t('LOCK.CANCEL'));
      if (ok) return send({ authMethod: 'BIOMETRIC' });
      return openPassword(plan.fallback);
    }
    openPassword(plan);
  };

  /** 2026-12-30: «Firmar N pedido(s)»: la huella o el PIN de la app una vez y quedan firmados; con señal suben enseguida. */
  const onSign = async () => {
    setMessage(null);
    const u = await signer.unlock(tenantId, t('DEVICE_KEY.PENDING.SIGN_PROMPT', { count: unsignedKeys.length }));
    if (u.kind === 'WIPED') return setMessage(t('DEVICE_KEY.SIGN.WIPED'));
    if (u.kind !== 'SIGNER') return;
    setBusy(true);
    try {
      // quedan «firmado(s) con este teléfono: suben solos» en el panel y en cada tarjeta
      await signLocalOrders(unsignedKeys, u.signer);
      if (online) void salesSyncAuto();
    } finally {
      setBusy(false);
    }
  };

  if (!company) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('SALES_SYNC.TITLE')} />
        <Text style={styles.empty}>{t('SALES_OFFLINE.NO_PERMISSION')}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('SALES_SYNC.TITLE')} />
      {companies.length > 1 ? <CompanyChips companies={companies} activeId={tenantId} onPick={(id) => { setTenantPick(id); setOpenKey(null); }} /> : null}
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.panel} testID="sync-panel">
          <View style={styles.panelTop}>
            <View style={[styles.chip, { backgroundColor: online ? colors.online : colors.offline }]} testID="sync-connection">
              <Text style={styles.chipText}>{t(online ? 'SALES_OFFLINE.ONLINE' : 'SALES_OFFLINE.OFFLINE')}</Text>
            </View>
          </View>
          <Help>{t(!online ? 'SALES_SYNC.OFFLINE_HELP' : registeredHere ? 'DEVICE_KEY.PENDING.ONLINE_HELP_SIGNED' : 'SALES_SYNC.ONLINE_HELP')}</Help>
          <Text style={styles.ready} testID="sync-ready">
            {counts.ready > 0 ? t('SALES_SYNC.READY', { count: counts.ready, total: money(counts.readyTotal) }) : t('SALES_SYNC.READY_NONE')}
          </Text>
          {sync.running ? (
            <View style={styles.running} testID="sync-running" accessibilityLiveRegion="polite">
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.runningText}>{sync.total > 0 ? t('SALES_SYNC.SYNCING', { done: sync.done, total: sync.total }) : t('SALES_SYNC.SYNCING_SHORT')}</Text>
            </View>
          ) : null}
          <SyncAgo info={sync.info} now={now} />
          {!sync.running && sync.last && sync.lastRunAt ? <LastRun result={sync.last} at={sync.lastRunAt} /> : null}
          {counts.readySigned > 0 ? <Text style={styles.lastBody} testID="sync-signed">{t('DEVICE_KEY.PENDING.SIGNED_READY', { count: counts.readySigned })}</Text> : null}
          {message ? <ErrorText>{message}</ErrorText> : null}
          <Button label={t('SALES_SYNC.SYNC')} onPress={() => void onSync()} busy={busy || sync.running} disabled={!online} testID="sync-now" />
          {registeredHere && unsignedKeys.length > 0 ? (
            <Button kind="outline" label={t('DEVICE_KEY.PENDING.SIGN_BUTTON', { count: unsignedKeys.length })} onPress={() => void onSign()} disabled={busy || sync.running} testID="sync-sign" />
          ) : null}
          {!registeredHere && deviceKey.loaded && counts.unsent > 0 ? (
            <View style={styles.last} testID="sync-register-hint">
              <Help>{t(online ? 'DEVICE_KEY.PENDING.REGISTER_HINT' : 'DEVICE_KEY.SIGN.NOT_REGISTERED_OFFLINE')}</Help>
              {online ? <Button kind="outline" label={t('DEVICE_KEY.PANEL.REGISTER')} onPress={() => setRegisterOpen(true)} testID="sync-register" /> : null}
            </View>
          ) : null}
        </View>

        {stale.stale ? (
          <View style={styles.stale} testID="sync-stale" accessibilityRole="alert">
            <Text style={styles.staleTitle}>{t('SALES_SYNC.STALE_TITLE', { hours: STALE_HOURS })}</Text>
            <Text style={styles.staleBody}>{t('SALES_SYNC.STALE_BODY')}</Text>
          </View>
        ) : null}
        {Platform.OS !== 'web' && notices.status !== 'granted' && counts.unsent > 0 ? (
          <View style={styles.noticeOff} testID="notice-off">
            <Text style={styles.staleBody}>{t('SALES_SYNC.NOTICES_OFF')}</Text>
            {notices.canAskAgain ? (
              <Button kind="outline" label={t('SALES_SYNC.NOTICES_ENABLE')} onPress={() => void askNoticePermission(true).then(notices.reload)} />
            ) : (
              <Button kind="outline" label={t('SALES_SYNC.NOTICES_SETTINGS')} onPress={() => void Linking.openSettings()} />
            )}
          </View>
        ) : null}

        {sections.length === 0 ? <Text style={styles.empty} testID="pending-empty">{t('SALES_SYNC.EMPTY')}</Text> : null}
        {sections.map(({ section, orders }) => (
          <View key={section} style={styles.section} testID={`pending-section-${section}`}>
            <Text style={styles.sectionTitle} accessibilityRole="header">{`${t(`SALES_SYNC.SECTION.${section}`)} (${orders.length})`}</Text>
            {orders.map((o) => <OrderCard key={o.key} order={o} onPress={() => setOpenKey(o.key)} />)}
          </View>
        ))}
        <Help>{t('SALES_SYNC.FOOT_HELP')}</Help>
      </ScrollView>

      {open ? (
        <ResolveSheet
          order={open}
          online={online}
          canOverrideCredit={perms.includes('orders.credit_override')}
          canOverrideOverdue={perms.includes('orders.overdue_override')}
          onClose={() => setOpenKey(null)}
          onEdit={(step) => { setOpenKey(null); router.push({ pathname: '/(auth)/NewSalesOrder', params: { tenantId: String(open.tenantId), local: open.key, ...(step ? { step } : {}) } }); }}
          onViewOrder={() => { setOpenKey(null); router.push({ pathname: '/(auth)/SalesOrders', params: { tenantId: String(open.tenantId), open: open.serverPublicId ?? '' } }); }}
          onOpenServer={() => { setOpenKey(null); router.push({ pathname: '/(auth)/NewSalesOrder', params: { tenantId: String(open.tenantId), order: open.serverPublicId ?? '' } }); }}
          registered={registeredHere}
          onConfirmSend={() => { setOpenKey(null); setTimeout(() => void onSync(), 400); }}
          onRegister={() => { setOpenKey(null); setTimeout(() => setRegisterOpen(true), 400); }}
        />
      ) : null}
      {signer.sheet}
      <RegisterDeviceSheet visible={registerOpen} onClose={() => setRegisterOpen(false)} />
      <PasswordSheet
        key={password ? `open-${password.reason}` : 'closed'}
        visible={!!password}
        reason={password?.reason ?? 'NO_BIOMETRIC'}
        mfa={password?.mfa ?? !!mfa.data}
        trustedNetwork={password?.trusted ?? false}
        busy={busy}
        error={password?.error ?? null}
        field={password?.field ?? null}
        summary={summary}
        onCancel={() => setPassword(null)}
        onConfirm={(pw, code) => void send({ authMethod: 'PASSWORD', password: pw, mfaCode: code || undefined })}
      />
    </SafeAreaView>
  );
}

/** Lote 270: «Última sincronización: hace 2 h (10:42)» (la última vez que el servidor respondió, guardada en el teléfono) y si la hizo la tarea en segundo plano. */
function SyncAgo({ info, now }: { info: SyncInfo | null; now: number }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  if (!info?.lastOkAt) return <Text style={styles.lastTitle} testID="sync-ago">{t('SALES_SYNC.LAST_NEVER')}</Text>;
  const a = agoParts(info.lastOkAt, now);
  return (
    <View style={styles.last} testID="sync-ago">
      <Text style={styles.lastTitle}>{t('SALES_SYNC.LAST_AGO', { ago: t(`SALES_SYNC.AGO.${a.unit}`, { count: a.count }), time: stamp(info.lastOkAt) })}</Text>
      {info.source === 'background' ? <Text style={styles.lastBody} testID="sync-ago-background">{t('SALES_SYNC.LAST_BACKGROUND')}</Text> : null}
    </View>
  );
}

/** El resultado de la última sincronización de esta sesión: «2 enviado(s) · 1 requiere(n) atención» o por qué no se pudo (con la hora del intento). */
function LastRun({ result, at }: { result: TenantRunResult; at: number }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const parts = [
    result.sent ? t('SALES_SYNC.RESULT.SENT', { count: result.sent }) : '',
    result.awaiting ? t('SALES_SYNC.RESULT.AWAITING', { count: result.awaiting }) : '',
    result.confirm ? t('SALES_SYNC.RESULT.CONFIRM', { count: result.confirm }) : '',
    result.attention ? t('SALES_SYNC.RESULT.ATTENTION', { count: result.attention }) : '',
    result.discarded ? t('SALES_SYNC.RESULT.DISCARDED', { count: result.discarded }) : '',
    result.notSent ? t('SALES_SYNC.RESULT.NOT_SENT', { count: result.notSent }) : '',
  ].filter(Boolean);
  const err = errorText(t, result.error);
  return (
    <View style={styles.last} testID="sync-last" accessibilityLiveRegion="polite">
      {err ? <Text style={styles.lastTitle}>{t('SALES_SYNC.LAST_TRY', { time: stamp(at) })}</Text> : null}
      <Text style={styles.lastBody}>{parts.length ? parts.join(' · ') : t('SALES_SYNC.RESULT.NOTHING')}</Text>
      {err ? <Text style={styles.lastError} testID="sync-error">{err}</Text> : null}
    </View>
  );
}

function errorText(t: TFunction, e: BatchError | null): string | null {
  if (!e) return null;
  switch (e.kind) {
    case 'NETWORK': return t('SALES_SYNC.ERROR.NETWORK');
    case 'SERVER': return t('SALES_SYNC.ERROR.SERVER');
    case 'SESSION': return t('SALES_SYNC.ERROR.SESSION');
    case 'FORBIDDEN': return t('SALES_SYNC.ERROR.FORBIDDEN', { message: e.message ?? '' });
    case 'REAUTH': return t('SALES_SYNC.ERROR.REAUTH');
    case 'AUTH_PASSWORD': case 'AUTH_MFA': return e.message ?? t('SALES_SYNC.ERROR.REAUTH');
    case 'BATCH': return t('SALES_SYNC.ERROR.BATCH', { message: e.message ?? '' });
    default: return null;
  }
}

function stateTone(s: DisplayState): 'info' | 'warn' | 'caution' {
  return SECTION_TONE[s] ?? 'info';
}

function stateLabel(t: TFunction, o: LocalOrder): string {
  const s = displayState(o);
  if (s === 'DISCARDING' || s === 'SERVER_VERSION') return t(`SALES_SYNC.STATE_EXTRA.${s}`);
  if (s === 'SENT' && o.number) return t('SALES_SYNC.SENT_NUMBER', { number: o.number });
  return t(`SALES_OFFLINE.STATE.${s}`);
}

function OrderCard({ order: o, onPress }: { order: LocalOrder; onPress: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const ds = displayState(o);
  const blocking = o.problems.filter((p) => !isInfoProblem(p.code));
  const first = blocking[0] ?? null;
  const when = o.capturedAt ? Date.parse(o.capturedAt) : o.updatedAt;
  const total = o.sync?.serverTotal != null && (o.state === 'SENT' || o.state === 'AWAITING_AUTH') ? money(o.sync.serverTotal) : `${t('SALES_OFFLINE.TOTAL_ESTIMATED')} ${money(o.estimatedTotal)}`;
  const label = stateLabel(t, o);
  const link = o.state === 'NEEDS_ATTENTION' ? 'SALES_SYNC.CARD.RESOLVE' : o.state === 'LOCAL_DRAFT' ? 'SALES_ORDER.CONTINUE' : 'SALES_SYNC.CARD.DETAIL';
  return (
    <Pressable
      style={[styles.card, o.state === 'NEEDS_ATTENTION' ? { borderColor: colors.danger, borderLeftWidth: 4 } : null]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[o.clientName || t('SALES_OFFLINE.NO_CLIENT'), label, total, first ? t(`SALES_SYNC.PROBLEM.${problemKey(first.code)}`) : ''].filter(Boolean).join(', ')}
      testID={`pending-row-${o.key}`}
    >
      <View style={styles.cardTop}>
        <Text style={styles.client} numberOfLines={2}>{o.clientName || t('SALES_OFFLINE.NO_CLIENT')}</Text>
        <Badge label={label} tone={stateTone(ds)} testID={`pending-state-${o.key}`} />
      </View>
      <Text style={styles.sub}>{[t('SALES_SYNC.CARD.CAPTURED', { date: stamp(when) }), t('SALES_ORDER.LINES', { n: o.draft.wizard.cart.length }), total].join(' · ')}</Text>
      {o.number && o.state !== 'SENT' && o.state !== 'DISCARDED' ? <Text style={styles.sub}>{t('SALES_SYNC.CARD.SERVER_DRAFT', { number: o.number })}</Text> : null}
      {first ? (
        <View style={styles.cardProblem}>
          <Text style={[styles.problemTitle, { color: colors.danger }]}>{t(`SALES_SYNC.PROBLEM.${problemKey(first.code)}`)}</Text>
          {first.message ? <Text style={styles.problemMsg} numberOfLines={3}>{first.message}</Text> : null}
          {blocking.length > 1 ? <Text style={styles.sub}>{t('SALES_SYNC.CARD.MORE', { count: blocking.length - 1 })}</Text> : null}
        </View>
      ) : null}
      {(o.state === 'PENDING' || o.state === 'NEEDS_CONFIRM') && o.sync?.lastError ? (
        <Text style={[styles.sub, { color: colors.warning }]}>{t(o.sync.lastError === 'NETWORK' ? 'SALES_SYNC.CARD.LAST_NETWORK' : 'SALES_SYNC.CARD.LAST_SERVER')}</Text>
      ) : null}
      {isReady(o) && signatureOf(o) ? <Text style={[styles.sub, { color: colors.text, fontWeight: '700' }]} testID={`pending-signed-${o.key}`}>{t('DEVICE_KEY.PENDING.CARD_SIGNED')}</Text> : null}
      <Text style={styles.link}>{t(link)}</Text>
    </Pressable>
  );
}

/** Un motivo: qué pasó (título), el mensaje exacto del servidor, los datos del producto o del precio y qué se puede hacer (sugerencia). */
function ProblemBlock({ p, order }: { p: LocalProblem; order: LocalOrder }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const info = isInfoProblem(p.code);
  const key = problemKey(p.code);
  const sku = order.draft.wizard.cart.find((l) => l.productPublicId === p.productPublicId)?.sku ?? null;
  return (
    <View style={[styles.problem, { borderColor: info ? colors.gray : colors.danger }]} testID={`problem-${p.code}`}>
      <Text style={[styles.problemTitle, { color: info ? colors.text : colors.danger }]}>{t(`SALES_SYNC.PROBLEM.${key}`)}</Text>
      {p.message ? <Text style={styles.problemMsg}>{p.message}</Text> : null}
      {typeof p.ordered === 'number' && typeof p.available === 'number' ? (
        <Text style={styles.sub}>{[sku, t('SALES_SYNC.SHEET.LINE_STOCK', { ordered: p.ordered, available: p.available })].filter(Boolean).join(' · ')}</Text>
      ) : null}
      {typeof p.oldPrice === 'number' && typeof p.newPrice === 'number' ? <Text style={styles.sub}>{t('SALES_SYNC.SHEET.PRICES', { old: money(p.oldPrice), new: money(p.newPrice) })}</Text> : null}
      <Text style={styles.hint}>{t(`SALES_SYNC.HINT.${key}`)}</Text>
    </View>
  );
}

function actionLabel(t: TFunction, a: ResolveAction): string {
  switch (a.kind) {
    case 'SET_QUANTITY': return t('SALES_SYNC.ACTION.SET_QUANTITY', { quantity: a.quantity, sku: a.sku });
    case 'REMOVE_PRODUCT': return t('SALES_SYNC.ACTION.REMOVE_PRODUCT', { sku: a.sku });
    case 'EDIT': return t(`SALES_SYNC.ACTION.EDIT_${a.step}`);
    default: return t(`SALES_SYNC.ACTION.${a.kind}`);
  }
}

function ResolveSheet({ order: o, online, canOverrideCredit, canOverrideOverdue, onClose, onEdit, onViewOrder, onOpenServer, registered, onConfirmSend, onRegister }: {
  order: LocalOrder;
  online: boolean;
  canOverrideCredit: boolean;
  canOverrideOverdue: boolean;
  onClose: () => void;
  onEdit: (step: string | null) => void;
  onViewOrder: () => void;
  onOpenServer: () => void;
  /** 2026-12-30: el teléfono firma en esta compañía; «Confirmar y enviar» (la confirmación de siempre) y «Registrar este teléfono» cuando el servidor no aceptó la firma. */
  registered: boolean;
  onConfirmSend: () => void;
  onRegister: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const ds = displayState(o);
  const [askNote, setAskNote] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const editable = o.state === 'NEEDS_ATTENTION' || o.state === 'NEEDS_CONFIRM' || o.state === 'PENDING' || o.state === 'LOCAL_DRAFT';
  const actions = o.state === 'NEEDS_ATTENTION' ? resolveActions(o, { canOverrideCredit, canOverrideOverdue }) : [];
  const canDiscard = editable && ds !== 'DISCARDING';
  const hasEdit = actions.some((a) => a.kind === 'EDIT');
  const informative = o.problems.filter((p) => isInfoProblem(p.code));
  const blocking = o.problems.filter((p) => !isInfoProblem(p.code));
  // 2026-12-30: el servidor no aceptó la firma del teléfono: se confirma como siempre y, si la llave ya no vale, se registra el teléfono otra vez
  const deviceProblems = o.problems.filter((p) => isDeviceProblemCode(p.code));
  const offerConfirm = deviceProblems.length > 0 && isReady(o);
  const offerRegister = offerConfirm && !registered && deviceProblems.some((p) => (p.actions ?? []).includes('REGISTER_DEVICE'));

  const apply = async (a: ResolveAction) => {
    setErr(null);
    setBusy(true);
    try {
      const next = await resolveLocalOrder(o.key, a);
      if (!next) return setErr(t('SALES_SYNC.RESOLVE_ERROR'));
      if (a.kind === 'USE_SERVER_VERSION') return onOpenServer();
      setDone(t(a.kind === 'DISCARD' ? (next.state === 'DISCARDED' ? 'SALES_SYNC.SHEET.DISCARDED' : 'SALES_SYNC.SHEET.DISCARD_PENDING') : 'SALES_SYNC.SHEET.READY_AGAIN'));
      // con señal, el servidor lo revisa enseguida (CHECK; el descarte cancela el borrador) y la lista se pone al día sola
      if (online) void salesSyncAuto();
      setAskNote(null);
      setConfirmDiscard(false);
    } catch {
      setErr(t('SALES_SYNC.RESOLVE_ERROR'));
    } finally {
      setBusy(false);
    }
  };

  const press = (a: ResolveAction) => {
    if (a.kind === 'EDIT') return onEdit(a.step);
    if (a.kind === 'VIEW_ORDER') return online ? onViewOrder() : setErr(t('SALES_SYNC.SHEET.NEEDS_SIGNAL'));
    if (a.kind === 'REQUEST_AUTHORIZATION') return setAskNote(o.draft.requestAuthorization?.note ?? '');
    if (a.kind === 'DISCARD') return setConfirmDiscard(true);
    if (a.kind === 'USE_SERVER_VERSION' && !online) return setErr(t('SALES_SYNC.OPEN_SERVER_NEEDS_SIGNAL'));
    void apply(a);
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.sheetBody} testID="resolve-sheet">
          <Text style={styles.sheetTitle} accessibilityRole="header">{o.clientName || t('SALES_OFFLINE.NO_CLIENT')}</Text>
          <View style={styles.badges}>
            <Badge label={stateLabel(t, o)} tone={stateTone(ds)} />
          </View>
          <Text style={styles.stateHelp}>{offerConfirm ? t('DEVICE_KEY.PENDING.REJECTED_HELP') : t(`SALES_SYNC.STATE_HELP.${ds}`)}</Text>
          <View style={styles.sumBox}>
            <SumRow label={t('SALES_SYNC.CARD.CAPTURED_LABEL')} value={stamp(o.capturedAt ? Date.parse(o.capturedAt) : o.updatedAt)} />
            <SumRow label={t('SALES_ORDER.AUTH.LINES')} value={String(o.draft.wizard.cart.length)} />
            {o.number ? <SumRow label={t('SALES_SYNC.SHEET.NUMBER')} value={o.number} /> : null}
            {o.sync?.serverTotal != null ? <SumRow label={t('SALES_ORDER.SUMMARY.TOTAL')} value={money(o.sync.serverTotal)} strong /> : <SumRow label={t('SALES_OFFLINE.TOTAL_ESTIMATED')} value={money(o.estimatedTotal)} strong />}
          </View>

          {blocking.length > 0 ? <Text style={styles.sectionTitle} accessibilityRole="header">{t('SALES_SYNC.SHEET.WHAT_FAILED')}</Text> : null}
          {blocking.map((p, i) => <ProblemBlock key={`${p.code}-${i}`} p={p} order={o} />)}
          {informative.length > 0 ? <Text style={styles.sectionTitle} accessibilityRole="header">{t('SALES_SYNC.SHEET.NOTES')}</Text> : null}
          {informative.map((p, i) => <ProblemBlock key={`i-${p.code}-${i}`} p={p} order={o} />)}

          {done ? <Text style={styles.okText} accessibilityRole="alert" testID="resolve-done">{done}</Text> : null}
          {err ? <ErrorText>{err}</ErrorText> : null}

          {!done && askNote !== null ? (
            <View style={styles.inline} testID="ask-note">
              <Field label={t('SALES_OFFLINE.ASK_AUTH_NOTE')} value={askNote} onChangeText={setAskNote} maxLength={500} multiline />
              <Button label={t('SALES_SYNC.ACTION.REQUEST_AUTHORIZATION')} onPress={() => void apply({ kind: 'REQUEST_AUTHORIZATION', note: askNote })} busy={busy} testID="ask-note-send" />
              <Button kind="outline" label={t('COMMON.CANCEL')} onPress={() => setAskNote(null)} disabled={busy} />
            </View>
          ) : null}
          {!done && confirmDiscard ? (
            <View style={styles.inline} testID="discard-confirm">
              <Text style={styles.problemMsg}>{t('SALES_SYNC.SHEET.DISCARD_CONFIRM')}</Text>
              <Button kind="danger" label={t('SALES_SYNC.SHEET.DISCARD_YES')} onPress={() => void apply({ kind: 'DISCARD' })} busy={busy} testID="discard-yes" />
              <Button kind="outline" label={t('SALES_SYNC.SHEET.DISCARD_NO')} onPress={() => setConfirmDiscard(false)} disabled={busy} />
            </View>
          ) : null}

          {!done && askNote === null && !confirmDiscard ? (
            <View style={styles.actions}>
              {actions.length > 0 || editable || o.serverPublicId ? <Text style={styles.sectionTitle} accessibilityRole="header">{t('SALES_SYNC.SHEET.WHAT_TO_DO')}</Text> : null}
              {offerConfirm ? <Button label={t('DEVICE_KEY.PENDING.CONFIRM_SEND')} onPress={() => (online ? onConfirmSend() : setErr(t('SALES_SYNC.SHEET.NEEDS_SIGNAL')))} disabled={busy} testID="action-CONFIRM" /> : null}
              {offerRegister ? <Button kind="outline" label={t('DEVICE_KEY.PANEL.REGISTER')} onPress={() => (online ? onRegister() : setErr(t('SALES_SYNC.SHEET.NEEDS_SIGNAL')))} disabled={busy} testID="action-REGISTER_DEVICE" /> : null}
              {actions.filter((a) => a.kind !== 'DISCARD').map((a, i) => (
                <Button key={`${a.kind}-${i}`} kind={i === 0 ? 'primary' : 'outline'} label={actionLabel(t, a)} onPress={() => press(a)} busy={busy && i === 0} disabled={busy} testID={`action-${a.kind}`} />
              ))}
              {canEditLocally(o) && !hasEdit ? (
                <Button kind={actions.length === 0 && !offerConfirm ? 'primary' : 'outline'} label={t(o.state === 'LOCAL_DRAFT' ? 'SALES_SYNC.ACTION.CONTINUE' : 'SALES_SYNC.ACTION.EDIT')} onPress={() => onEdit(null)} disabled={busy} testID="action-EDIT-ANY" />
              ) : null}
              {(o.state === 'SENT' || o.state === 'AWAITING_AUTH') && o.serverPublicId ? (
                <Button label={t('SALES_SYNC.ACTION.VIEW_ORDER')} onPress={() => press({ kind: 'VIEW_ORDER' })} testID="action-VIEW_ORDER" />
              ) : null}
              {ds === 'SERVER_VERSION' && o.serverPublicId ? <Button label={t('SALES_SYNC.ACTION.OPEN_SERVER')} onPress={() => (online ? onOpenServer() : setErr(t('SALES_SYNC.OPEN_SERVER_NEEDS_SIGNAL')))} /> : null}
              {canDiscard ? <Button kind="danger" label={t('SALES_SYNC.ACTION.DISCARD')} onPress={() => setConfirmDiscard(true)} disabled={busy} testID="action-DISCARD" /> : null}
            </View>
          ) : null}
          <Text style={styles.keyText} selectable>{t('SALES_SYNC.SHEET.KEY', { key: o.key, revision: o.revision })}</Text>
        </ScrollView>
        <View style={styles.sheetFoot}>
          <Button kind="outline" label={t('SALES_ORDER.CLOSE')} onPress={onClose} testID="resolve-close" />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: { paddingHorizontal: 20, paddingBottom: 28, gap: 14 },
  empty: { textAlign: 'center', marginTop: 16, color: colors.muted, paddingHorizontal: 20 },
  panel: { borderWidth: 1, borderColor: colors.gray, borderRadius: 13, padding: 14, gap: 8, backgroundColor: colors.backgroundSecondary },
  panelTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // pastilla de conexión: blanco sobre online/offline (contraste AA comprobado en check-theme-contrast.mjs)
  chip: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  ready: { fontSize: 15, fontWeight: '700', color: colors.text },
  running: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  runningText: { fontSize: 14, color: colors.text, flex: 1, minWidth: 0 },
  last: { gap: 2 },
  lastTitle: { fontSize: 13, fontWeight: '700', color: colors.text },
  lastBody: { fontSize: 13, color: colors.text },
  lastError: { fontSize: 13, fontWeight: '600', color: colors.danger },
  // Lote 270: el aviso de más de 6 h (ámbar del tema sobre el fondo secundario; contraste AA en check-theme-contrast.mjs) y el de avisos apagados
  stale: { borderWidth: 1, borderLeftWidth: 4, borderColor: colors.warning, borderRadius: 12, padding: 12, gap: 4, backgroundColor: colors.backgroundSecondary },
  staleTitle: { fontSize: 15, fontWeight: '700', color: colors.warning },
  staleBody: { fontSize: 14, color: colors.text },
  noticeOff: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, gap: 8, backgroundColor: colors.backgroundSecondary },
  section: { gap: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 4 },
  card: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, gap: 4, backgroundColor: colors.background },
  cardTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  client: { flex: 1, minWidth: 140, fontSize: 15, fontWeight: '700', color: colors.text },
  sub: { fontSize: 12, color: colors.muted },
  cardProblem: { gap: 2, marginTop: 2 },
  problem: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 4, backgroundColor: colors.backgroundSecondary },
  problemTitle: { fontSize: 14, fontWeight: '700' },
  problemMsg: { fontSize: 14, color: colors.text },
  hint: { fontSize: 13, color: colors.text, fontStyle: 'italic' },
  link: { fontSize: 13, fontWeight: '700', color: colors.primary, marginTop: 2 },
  sheetBody: { padding: 20, gap: 10 },
  sheetTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  stateHelp: { fontSize: 14, color: colors.text },
  sumBox: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, backgroundColor: colors.backgroundSecondary },
  actions: { gap: 10 },
  inline: { gap: 10 },
  okText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  keyText: { fontSize: 11, color: colors.muted, marginTop: 8 },
  sheetFoot: { padding: 16, gap: 10, borderTopWidth: 1, borderTopColor: colors.gray },
});
