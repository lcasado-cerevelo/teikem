import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import ScreenHeader from '@components/ScreenHeader';
import CompanyChips from '@components/CompanyChips';
import Card from '@components/Card';
import { Badge, Button, Choice, ErrorText, Help, SectionTitle } from '@components/sales/ui';
import { ClientPickerModal, ConfirmSheet, fmtTime, UntrackedVisitSheet, VisitCard } from '@components/fieldroute/FieldRouteParts';
import { VisitTimesSheet } from '@components/fieldroute/VisitTimesSheet';
import { useAccess } from '@hooks/access';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import type { ClientHit } from '@services/salesApi';
import { errorMessage, toApiError } from '@utils/salesOrderRules';
import { getCurrentFix } from '@utils/location';
import { DEFAULT_FIELD_CONFIG, FIELD_PERMISSION, type ArrivedAgo, type FieldMode, type FieldVisit } from '@/fieldroute/fieldTypes';
import {
  editVisitTimes, endFieldSession, fetchCurrentSession, fetchFieldConfig, fetchUntrackedToday, leaveFieldVisit, leaveVisitById, postFieldVisit, postUntrackedVisit, startFieldSession,
} from '@/fieldroute/fieldApi';
import { fieldStore, useFieldRouteStore } from '@/fieldroute/fieldStore';
import { ensureFieldTask, finishLocalSession, requestFieldPermission } from '@/fieldroute/fieldControl';
import { refreshFieldConfig, uploadFieldPoints } from '@/fieldroute/fieldUpload';
import { acceptSuggestion, declineSuggestion, rememberVisit } from '@/fieldroute/fieldSuggest';

// Lote 256 — «Ruta de visitas» del vendedor (Inicio → Ruta de visitas, con sales.fieldtrack). Estado de la jornada, «Iniciar jornada» (Persígueme o Solo llegadas),
// «Llegué a un cliente» (buscador de clientes; registra la visita con la ubicación de ese momento y el servidor actualiza la ubicación del cliente), las visitas de
// hoy con «Marcar salida» y «Terminar jornada». La primera vez, antes de iniciar, el aviso de privacidad (qué se recoge, para qué, cuándo y cada cuánto).
// La jornada vive en el servidor; el teléfono guarda una copia (fieldStore) para que la tarea en segundo plano sepa a dónde subir los puntos.
// 2026-12-15 — «Registrar visita» (sin rastreo): con o sin jornada abierta, anota una visita SIN ubicación: no pide permiso de GPS ni abre seguimiento
// (cliente, cuándo llegó y si ya salió). Sin jornada abierta se listan aquí las visitas sin rastreo de hoy, con su «Marcar salida».
export default function FieldRoute() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const router = useRouter();
  const access = useAccess();
  const companies = useMemo(() => access.companiesWith(FIELD_PERMISSION), [access]);
  const local = useFieldRouteStore((s) => s.session);
  const pending = useFieldRouteStore((s) => s.pending);
  const permissionLost = useFieldRouteStore((s) => s.permissionLost);
  const pendingPoints = useFieldRouteStore((s) => s.pendingPoints);
  const visitsVersion = useFieldRouteStore((s) => s.visitsVersion);
  const [picked, setPicked] = useState<number | null>(null);
  // con una jornada abierta, la compañía es la de la jornada
  const company = companies.find((c) => c.tenantId === (local?.tenantId ?? picked)) ?? companies[0] ?? null;
  const tenantId = company?.tenantId ?? 0;

  const current = useQuery({ queryKey: ['field-current', tenantId], queryFn: () => fetchCurrentSession(tenantId), enabled: !!company, staleTime: 10_000 });
  const config = useQuery({ queryKey: ['field-config', tenantId], queryFn: () => fetchFieldConfig(tenantId), enabled: !!company, staleTime: 5 * 60_000 });
  const cfg = config.data ?? DEFAULT_FIELD_CONFIG;
  const session = current.data?.active ? current.data.session : null;

  const untracked = useQuery({ queryKey: ['field-untracked', tenantId], queryFn: () => fetchUntrackedToday(tenantId), enabled: !!company && current.isSuccess && !session, staleTime: 10_000 });

  const [mode, setMode] = useState<FieldMode>('TRACK');
  const [busy, setBusy] = useState<null | 'start' | 'end' | 'visit' | 'suggest' | 'perm' | 'untracked'>(null);
  /** Para qué se abrió el buscador de clientes: «Llegué a un cliente» (con GPS) o «Registrar visita» (sin rastreo). */
  const [pickFor, setPickFor] = useState<'arrived' | 'untracked'>('arrived');
  const [untrackedClient, setUntrackedClient] = useState<ClientHit | null>(null);
  const [untrackedError, setUntrackedError] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  // 2026-12-15 (requerimiento 12): «Corregir horas» de una visita
  const [timesFor, setTimesFor] = useState<FieldVisit | null>(null);
  const [timesBusy, setTimesBusy] = useState(false);
  const [timesError, setTimesError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [privacyFor, setPrivacyFor] = useState<FieldMode | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  /** Cuándo se abrió una jornada desde esta pantalla: una respuesta «sin jornada» anterior a eso no la apaga. */
  const startedHereAt = useRef(0);

  const explain = useCallback(
    (e: unknown) => {
      const err = toApiError(e);
      if (err.network) return t('FIELD_ROUTE.NO_SIGNAL');
      if (err.status === 403) return t('FIELD_ROUTE.FORBIDDEN');
      return errorMessage(err) ?? t('FIELD_ROUTE.ERROR_TITLE');
    },
    [t],
  );

  useFocusEffect(useCallback(() => { if (company) void current.refetch(); }, [company?.tenantId])); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (visitsVersion > 0 && company) void current.refetch(); }, [visitsVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // El servidor manda: si hay jornada abierta allá y el teléfono no la tiene, se adopta; si allá ya no hay, se apaga la de aquí (y se sube lo pendiente).
  useEffect(() => {
    if (!current.data || !company) return;
    const s = current.data.active ? current.data.session : null;
    const mine = useFieldRouteStore.getState().session;
    if (s && (!mine || mine.sessionId !== s.publicId)) {
      void useFieldRouteStore.getState().setSession({ tenantId: company.tenantId, sessionId: s.publicId, mode: s.mode, startedAtUtc: s.startedAtUtc });
    } else if (!s && mine && mine.tenantId === company.tenantId && current.dataUpdatedAt > startedHereAt.current) {
      void finishLocalSession();
    }
    if (s) void fieldStore.setVisits(s.visits.map((v) => ({ clientPublicId: v.clientPublicId, arrivedAtUtc: v.arrivedAtUtc })));
  }, [current.data, current.dataUpdatedAt, company]);

  const begin = async (m: FieldMode) => {
    if (!company) return;
    setError(null);
    setNotice(null);
    setBusy('start');
    try {
      const perm = await requestFieldPermission(m);
      if (perm === 'denied') {
        setError(t('FIELD_ROUTE.NO_PERMISSION'));
        return;
      }
      const fix = await getCurrentFix(8_000);
      const s = await startFieldSession(company.tenantId, m, fix ? { lat: fix.lat, lng: fix.lng } : null);
      startedHereAt.current = Date.now();
      await useFieldRouteStore.getState().setSession({ tenantId: company.tenantId, sessionId: s.publicId, mode: s.mode, startedAtUtc: s.startedAtUtc });
      await fieldStore.setVisits([]);
      if (s.mode === 'TRACK') {
        await refreshFieldConfig(company.tenantId);
        useFieldRouteStore.getState().setPermissionLost(!(await ensureFieldTask()));
        if (perm === 'foreground') setNotice(t('FIELD_ROUTE.FOREGROUND_ONLY'));
      }
      await current.refetch();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  };

  const onStart = async () => {
    if (!(await fieldStore.getDisclosed())) setPrivacyFor(mode);
    else void begin(mode);
  };

  const onPrivacy = async (accepted: boolean) => {
    const m = privacyFor;
    setPrivacyFor(null);
    if (!accepted || !m) {
      setNotice(t('FIELD_ROUTE.PRIVACY_DECLINED'));
      return;
    }
    await fieldStore.setDisclosed();
    void begin(m);
  };

  const onPickClient = async (c: ClientHit) => {
    if (!company || !session) return;
    setPickError(null);
    setBusy('visit');
    try {
      const fix = await getCurrentFix(10_000);
      if (!fix) {
        setPickError(t('FIELD_ROUTE.NO_FIX'));
        return;
      }
      const v = await postFieldVisit(company.tenantId, session.publicId, c.publicId, { lat: fix.lat, lng: fix.lng }, 'MANUAL');
      await rememberVisit(c.publicId, v.arrivedAtUtc || new Date().toISOString());
      const name = v.clientName || c.name;
      const msgs = [v.clientLocationUpdated ? t('FIELD_ROUTE.LOCATION_UPDATED', { client: name }) : t('FIELD_ROUTE.VISIT_SAVED', { client: name })];
      if (v.distanceToClientM != null) msgs.push(t('FIELD_ROUTE.DISTANCE_BEFORE', { meters: Math.round(v.distanceToClientM) }));
      setNotice(msgs.join(' '));
      setPicking(false);
      await current.refetch();
    } catch (e) {
      setPickError(explain(e));
    } finally {
      setBusy(null);
    }
  };

  const openUntracked = () => {
    setError(null);
    setNotice(null);
    setPickError(null);
    setPickFor('untracked');
    setPicking(true);
  };

  const onPick = (c: ClientHit) => {
    if (pickFor === 'arrived') {
      void onPickClient(c);
      return;
    }
    // «Registrar visita»: primero el cliente, después cuándo llegó y si ya salió
    setPicking(false);
    setUntrackedError(null);
    setUntrackedClient(c);
  };

  const onSaveUntracked = async (ago: ArrivedAgo, alreadyLeft: boolean) => {
    const c = untrackedClient;
    if (!company || !c) return;
    setUntrackedError(null);
    setBusy('untracked');
    try {
      const v = await postUntrackedVisit(company.tenantId, c.publicId, ago, alreadyLeft);
      await rememberVisit(c.publicId, v.arrivedAtUtc || new Date().toISOString());
      setUntrackedClient(null);
      setNotice(t('FIELD_ROUTE.UNTRACKED_SAVED', { client: v.clientName || c.name }));
      await Promise.all([current.refetch(), untracked.refetch()]);
    } catch (e) {
      setUntrackedError(explain(e));
    } finally {
      setBusy(null);
    }
  };

  const onLeave = async (v: FieldVisit) => {
    if (!company) return;
    setError(null);
    setLeavingId(v.publicId);
    try {
      // sin jornada abierta solo se ven las visitas sin rastreo de hoy: su salida va sin decir la jornada
      if (session) await leaveFieldVisit(company.tenantId, session.publicId, v.publicId);
      else await leaveVisitById(company.tenantId, v.publicId);
      await Promise.all([current.refetch(), session ? Promise.resolve() : untracked.refetch()]);
    } catch (e) {
      setError(explain(e));
    } finally {
      setLeavingId(null);
    }
  };

  const onSaveTimes = async (body: { arrivedAtUtc: string; leftAtUtc: string | null }) => {
    if (!company || !timesFor) return;
    setTimesError(null);
    setTimesBusy(true);
    try {
      await editVisitTimes(company.tenantId, timesFor.publicId, body);
      setTimesFor(null);
      setNotice(t('FIELD_ROUTE.TIMES.SAVED'));
      await Promise.all([current.refetch(), session ? Promise.resolve() : untracked.refetch()]);
    } catch (e) {
      setTimesError(explain(e));
    } finally {
      setTimesBusy(false);
    }
  };
  const openTimes = (v: FieldVisit) => { setTimesError(null); setTimesFor(v); };

  const onEnd = async () => {
    setConfirmEnd(false);
    if (!company || !session) return;
    setError(null);
    setNotice(null);
    setBusy('end');
    try {
      await uploadFieldPoints().catch(() => false);
      const fix = await getCurrentFix(5_000);
      await endFieldSession(company.tenantId, session.publicId, fix ? { lat: fix.lat, lng: fix.lng } : null);
      await finishLocalSession();
      setNotice(t('FIELD_ROUTE.ENDED'));
      await current.refetch();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  };

  const onGivePermission = async () => {
    setBusy('perm');
    try {
      const perm = await requestFieldPermission('TRACK');
      if (perm === 'denied') setError(t('FIELD_ROUTE.NO_PERMISSION'));
      else useFieldRouteStore.getState().setPermissionLost(!(await ensureFieldTask()));
    } finally {
      setBusy(null);
    }
  };

  // la vigencia (30 min) la revisa el layout cada 30 s; aquí basta con que sea de esta jornada
  const suggestion = session && pending && pending.sessionId === session.publicId ? pending : null;
  const answerSuggestion = async (yes: boolean) => {
    if (!suggestion) return;
    setBusy('suggest');
    setError(null);
    try {
      if (yes) {
        const v = await acceptSuggestion(suggestion);
        setNotice(t('FIELD_ROUTE.VISIT_SAVED', { client: v.clientName || suggestion.client.name }));
      } else await declineSuggestion(suggestion);
      useFieldRouteStore.setState({ pending: null });
      await current.refetch();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  };

  const minutes = Math.max(1, Math.round(cfg.pingEverySeconds / 60));
  const visits = [...(session?.visits ?? [])].sort((a, b) => Date.parse(b.arrivedAtUtc) - Date.parse(a.arrivedAtUtc));
  const untrackedToday = session ? [] : [...(untracked.data ?? [])].sort((a, b) => Date.parse(b.arrivedAtUtc) - Date.parse(a.arrivedAtUtc));

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('FIELD_ROUTE.TITLE')} />
      {companies.length > 1 && !session ? <CompanyChips companies={companies} activeId={company?.tenantId} onPick={setPicked} /> : null}
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={current.isRefetching} onRefresh={() => void current.refetch()} />}
      >
        {!company ? (
          <Help>{t('FIELD_ROUTE.FORBIDDEN')}</Help>
        ) : current.isPending ? (
          <ActivityIndicator color={colors.primary} />
        ) : current.isError && !current.data ? (
          <View style={styles.block}>
            <ErrorText>{explain(current.error)}</ErrorText>
            <Button kind="outline" label={t('FIELD_ROUTE.RETRY')} onPress={() => void current.refetch()} />
          </View>
        ) : (
          <>
            <Card style={styles.status} testID="field-status">
              <View style={styles.statusTop}>
                <Text style={styles.statusTitle} accessibilityRole="header">{session ? t('FIELD_ROUTE.STATUS_OPEN') : t('FIELD_ROUTE.STATUS_CLOSED')}</Text>
                {session ? <Badge label={t(`FIELD_ROUTE.MODE.${session.mode}`)} /> : null}
              </View>
              {session ? (
                <>
                  <Text style={styles.statusLine}>{t('FIELD_ROUTE.SINCE', { time: fmtTime(session.startedAtUtc, i18n.language) })}</Text>
                  <Help>{session.mode === 'TRACK' ? t('FIELD_ROUTE.TRACK_INFO', { minutes, meters: cfg.minDistanceMeters }) : t('FIELD_ROUTE.CHECKIN_INFO')}</Help>
                  {pendingPoints > 0 ? <Help>{t('FIELD_ROUTE.PENDING_POINTS', { count: pendingPoints })}</Help> : null}
                </>
              ) : (
                <Help>{t('FIELD_ROUTE.STATUS_CLOSED_HELP')}</Help>
              )}
            </Card>

            {session?.mode === 'TRACK' && permissionLost ? (
              <View style={styles.warn} accessibilityRole="alert">
                <Text style={styles.warnText}>{t('FIELD_ROUTE.PERMISSION_LOST')}</Text>
                <Button kind="outline" label={t('FIELD_ROUTE.PERMISSION_GIVE')} onPress={() => void onGivePermission()} busy={busy === 'perm'} />
              </View>
            ) : null}

            {suggestion ? (
              <View style={styles.suggest} accessibilityLiveRegion="polite" testID="field-suggestion">
                <Text style={styles.suggestText}>{t('FIELD_ROUTE.SUGGEST_BODY', { client: suggestion.client.name })}</Text>
                <View style={styles.row}>
                  <Button kind="outline" label={t('FIELD_ROUTE.SUGGEST_NO')} onPress={() => void answerSuggestion(false)} disabled={busy === 'suggest'} flex={1} />
                  <Button label={t('FIELD_ROUTE.SUGGEST_YES')} onPress={() => void answerSuggestion(true)} busy={busy === 'suggest'} flex={1} />
                </View>
              </View>
            ) : null}

            {/* 2026-12-15 (requerimiento 1): el informe diario de visitas (las preguntas de cada visita y someter el día) */}
            <Button kind="outline" label={t('VISIT_REPORT.OPEN')} onPress={() => router.push({ pathname: '/(auth)/VisitReport', params: { tenantId: String(tenantId) } } as unknown as Href)} testID="field-visit-report" />
            {notice ? <Text style={styles.notice} accessibilityLiveRegion="polite" testID="field-notice">{notice}</Text> : null}
            {error ? <ErrorText>{error}</ErrorText> : null}

            {session ? (
              <View style={styles.block}>
                <Button label={t('FIELD_ROUTE.ARRIVED')} onPress={() => { setPickError(null); setPickFor('arrived'); setPicking(true); }} disabled={busy != null} testID="field-arrived" />
                <Button kind="outline" label={t('FIELD_ROUTE.UNTRACKED_BUTTON')} onPress={openUntracked} disabled={busy != null} testID="field-untracked-open" />
                <SectionTitle>{t('FIELD_ROUTE.VISITS_TITLE')}</SectionTitle>
                {visits.length === 0 ? <Help>{t('FIELD_ROUTE.VISITS_NONE')}</Help> : null}
                {visits.map((v) => (
                  <VisitCard key={v.publicId} visit={v} lang={i18n.language} leaving={leavingId === v.publicId} onLeave={() => void onLeave(v)} onEditTimes={() => openTimes(v)} />
                ))}
                <View style={styles.endWrap}>
                  <Button kind="danger" label={t('FIELD_ROUTE.END')} onPress={() => setConfirmEnd(true)} busy={busy === 'end'} disabled={busy != null && busy !== 'end'} testID="field-end" />
                </View>
              </View>
            ) : (
              <View style={styles.block}>
                <SectionTitle>{t('FIELD_ROUTE.MODE_TITLE')}</SectionTitle>
                <Choice label={t('FIELD_ROUTE.MODE.TRACK')} help={t('FIELD_ROUTE.MODE.TRACK_HELP', { minutes, meters: cfg.minDistanceMeters })} selected={mode === 'TRACK'} onPress={() => setMode('TRACK')} />
                <Choice label={t('FIELD_ROUTE.MODE.CHECKIN')} help={t('FIELD_ROUTE.MODE.CHECKIN_HELP')} selected={mode === 'CHECKIN'} onPress={() => setMode('CHECKIN')} />
                <Button label={t('FIELD_ROUTE.START')} onPress={() => void onStart()} busy={busy === 'start'} testID="field-start" />
                <SectionTitle>{t('FIELD_ROUTE.UNTRACKED_SECTION')}</SectionTitle>
                <Help>{t('FIELD_ROUTE.UNTRACKED_SECTION_HELP')}</Help>
                <Button kind="outline" label={t('FIELD_ROUTE.UNTRACKED_BUTTON')} onPress={openUntracked} disabled={busy != null} testID="field-untracked-open" />
                {untrackedToday.map((v) => (
                  <VisitCard key={v.publicId} visit={v} lang={i18n.language} leaving={leavingId === v.publicId} onLeave={() => void onLeave(v)} onEditTimes={() => openTimes(v)} />
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>

      <VisitTimesSheet visit={timesFor} busy={timesBusy} error={timesError} onSave={(b) => void onSaveTimes(b)} onClose={() => setTimesFor(null)} />

      <ConfirmSheet
        visible={privacyFor != null}
        title={t('FIELD_ROUTE.PRIVACY_TITLE')}
        body={t('FIELD_ROUTE.PRIVACY_BODY', { minutes, meters: cfg.minDistanceMeters, days: cfg.retentionDays })}
        yes={t('FIELD_ROUTE.PRIVACY_ACCEPT')}
        no={t('FIELD_ROUTE.PRIVACY_DECLINE')}
        onYes={() => void onPrivacy(true)}
        onNo={() => void onPrivacy(false)}
        testID="field-privacy"
      />
      <ConfirmSheet
        visible={confirmEnd}
        title={t('FIELD_ROUTE.END_TITLE')}
        body={t('FIELD_ROUTE.END_BODY')}
        yes={t('FIELD_ROUTE.END_YES')}
        no={t('FIELD_ROUTE.CANCEL')}
        onYes={() => void onEnd()}
        onNo={() => setConfirmEnd(false)}
        testID="field-end-confirm"
      />
      {company ? (
        <ClientPickerModal visible={picking} tenantId={company.tenantId} busy={busy === 'visit'} error={pickError} onPick={onPick} onClose={() => setPicking(false)} />
      ) : null}
      <UntrackedVisitSheet
        key={untrackedClient?.publicId ?? 'none'}
        client={untrackedClient}
        busy={busy === 'untracked'}
        error={untrackedError}
        onSave={(ago, left) => void onSaveUntracked(ago, left)}
        onClose={() => setUntrackedClient(null)}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: { paddingHorizontal: 20, paddingBottom: 40, gap: 14 },
  block: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  status: { padding: 14, gap: 6 },
  statusTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  statusTitle: { fontSize: 18, fontWeight: '700', color: colors.text, flexShrink: 1 },
  statusLine: { fontSize: 14, color: colors.text },
  warn: { borderWidth: 1, borderColor: colors.danger, borderRadius: 13, padding: 12, gap: 8 },
  warnText: { color: colors.danger, fontWeight: '600', fontSize: 14 },
  suggest: { borderWidth: 2, borderColor: colors.primary, borderRadius: 13, padding: 12, gap: 10, backgroundColor: colors.backgroundSecondary },
  suggestText: { fontSize: 16, fontWeight: '700', color: colors.text },
  notice: { fontSize: 14, color: colors.text, borderLeftWidth: 4, borderLeftColor: colors.primary, paddingLeft: 10, paddingVertical: 4 },
  endWrap: { marginTop: 10 },
});
