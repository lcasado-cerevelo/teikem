import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import ScreenHeader from '@components/ScreenHeader';
import CompanyChips from '@components/CompanyChips';
import DateField from '@components/DateField';
import { Badge, Button, ErrorText, Field, Help, SectionTitle } from '@components/sales/ui';
import { ClientPickerModal, ConfirmSheet, UntrackedVisitSheet } from '@components/fieldroute/FieldRouteParts';
import { PendingSheet, ReportPdfActions, ReportVisitRow, SummaryTiles } from '@components/fieldroute/VisitReportParts';
import { useAccess } from '@hooks/access';
import { useIsOnline } from '@hooks/useIsOnline';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import type { ClientHit } from '@services/salesApi';
import { money, toApiError } from '@utils/salesOrderRules';
import { todayIso, fromIsoDate } from '@utils/dateField';
import { FIELD_PERMISSION, type ArrivedAgo } from '@/fieldroute/fieldTypes';
import { rememberVisit } from '@/fieldroute/fieldSuggest';
import { addReportVisit, fetchDailyReport, saveDayHeader, submitDailyReport } from '@/fieldroute/visitReportApi';
import { addDays, dayCounts, firstPending, pendingVisits, submitProblem, VR_LIMITS, type DailyReport } from '@/fieldroute/visitReportTypes';

// 2026-12-15 (requerimiento 1 del plan de ventas y rutas) — «Informe del día» del vendedor (Ruta de visitas › Informe del día, o Inicio › Informe de visitas; con
// sales.fieldtrack). El día (hoy por omisión; el calendario como ícono para otro), su estado (Borrador / Sometido), los conteos, las visitas del día con
// «Completa» / «Pendiente» y lo que les falta (tocar una abre su formulario), los pedidos del día, «Agregar visita» (el mismo registro sin GPS de Ruta de visitas;
// busca cualquier cliente de la compañía), la ruta y las acciones para mañana, el PDF y «Someter informe del día» (confirma; con pendientes dice cuáles y deja
// saltar a la primera). Sometido = solo lectura. Sin señal no hay informe (lo arma el servidor): se dice y se puede reintentar.
export default function VisitReport() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const router = useRouter();
  const qc = useQueryClient();
  const online = useIsOnline();
  const params = useLocalSearchParams<{ tenantId?: string; date?: string }>();
  const access = useAccess();
  const companies = useMemo(() => access.companiesWith(FIELD_PERMISSION), [access]);
  const [picked, setPicked] = useState<number | null>(params.tenantId ? Number(params.tenantId) : null);
  const company = companies.find((c) => c.tenantId === picked) ?? companies[0] ?? null;
  const tenantId = company?.tenantId ?? 0;
  const today = todayIso();
  const [date, setDate] = useState(() => (typeof params.date === 'string' && fromIsoDate(params.date) ? params.date : today));
  const validDate = fromIsoDate(date) != null;
  const lang = i18n.language;

  const key = ['visit-report-day', tenantId, date, lang];
  const report = useQuery({ queryKey: key, queryFn: () => fetchDailyReport(tenantId, lang, date), enabled: !!company && validDate, staleTime: 5_000 });
  const data = report.data ?? null;

  const [routeNote, setRouteNote] = useState('');
  const [conclusion, setConclusion] = useState('');
  const [headerFor, setHeaderFor] = useState<string | null>(null);
  // la ruta y las acciones para mañana llegan del servidor una vez por día (lo que se teclea después no se pisa)
  const headerKey = data ? `${tenantId}|${data.date}` : null;
  if (data && headerKey !== headerFor) {
    setHeaderFor(headerKey);
    setRouteNote(data.routeNote ?? '');
    setConclusion(data.conclusion ?? '');
  }

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pendingSheet, setPendingSheet] = useState<{ message: string; ids: string[] } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [untrackedClient, setUntrackedClient] = useState<ClientHit | null>(null);
  const [untrackedError, setUntrackedError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useFocusEffect(useCallback(() => { if (company && validDate) void report.refetch(); }, [company?.tenantId, date])); // eslint-disable-line react-hooks/exhaustive-deps

  const explain = useCallback((e: unknown) => {
    const err = toApiError(e);
    if (err.network) return t('VISIT_REPORT.NO_SIGNAL');
    if (err.status === 403) return t('FIELD_ROUTE.FORBIDDEN');
    const p = submitProblem(err);
    return p.kind === 'NETWORK' ? t('VISIT_REPORT.NO_SIGNAL') : p.kind === 'OTHER' ? p.message ?? t('VISIT_REPORT.ERROR') : p.message || t('VISIT_REPORT.ERROR');
  }, [t]);

  const setReport = (r: DailyReport) => qc.setQueryData(key, r);
  const openVisit = (visitId: string) => router.push({ pathname: '/(auth)/VisitReport/Visit', params: { tenantId: String(tenantId), visit: visitId } } as unknown as Href);

  const saveHeader = async () => {
    if (!data?.canEdit || !company) return;
    if ((routeNote.trim() || null) === (data.routeNote ?? null) && (conclusion.trim() || null) === (data.conclusion ?? null)) return;
    try {
      setReport(await saveDayHeader(tenantId, lang, date, routeNote, conclusion));
    } catch (e) {
      setError(explain(e));
    }
  };

  const onSubmitPress = () => {
    if (!data) return;
    setError(null);
    setNotice(null);
    const pend = pendingVisits(data);
    if (pend.length > 0) {
      setPendingSheet({ message: t('VISIT_REPORT.PENDING_LOCAL', { count: pend.length, list: pend.map((v) => v.day.clientName).join(', ') }), ids: [] });
      return;
    }
    setConfirm(true);
  };

  const onSubmit = async () => {
    setConfirm(false);
    if (!company) return;
    setSubmitting(true);
    try {
      const r = await submitDailyReport(tenantId, lang, date, routeNote, conclusion);
      setReport(r);
      setNotice(t('VISIT_REPORT.SUBMITTED_NOTICE'));
    } catch (e) {
      const p = submitProblem(toApiError(e));
      if (p.kind === 'PENDING') {
        setPendingSheet({ message: p.message, ids: p.visitIds });
        void report.refetch();
      } else {
        setError(explain(e));
        if (p.kind === 'CONFLICT') void report.refetch();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const goFirstPending = () => {
    const id = data ? firstPending(data, pendingSheet?.ids ?? []) : null;
    setPendingSheet(null);
    if (id) openVisit(id);
  };

  const onPick = (c: ClientHit) => {
    setPicking(false);
    setUntrackedError(null);
    setUntrackedClient(c);
  };

  const onSaveUntracked = async (ago: ArrivedAgo, left: boolean) => {
    const c = untrackedClient;
    if (!company || !c) return;
    setAdding(true);
    setUntrackedError(null);
    try {
      const v = await addReportVisit(tenantId, c.publicId, ago, left);
      await rememberVisit(c.publicId, v.arrivedAtUtc || new Date().toISOString());
      setUntrackedClient(null);
      void report.refetch();
      if (v.visitPublicId) openVisit(v.visitPublicId);
    } catch (e) {
      setUntrackedError(explain(e));
    } finally {
      setAdding(false);
    }
  };

  const counts = data ? dayCounts(data) : { complete: 0, pending: 0 };
  const submitted = data?.status === 'SUBMITTED';
  const canEdit = !!data?.canEdit;
  const pendingList = data && pendingSheet ? pendingVisits(data, pendingSheet.ids) : [];
  const fmtLong = (iso: string) => {
    const d = fromIsoDate(iso);
    return d ? d.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-PR', { weekday: 'long', day: 'numeric', month: 'long' }) : iso;
  };
  const fmtWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang === 'en' ? 'en-US' : 'es-PR', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }) : '');

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('VISIT_REPORT.TITLE')} />
      {companies.length > 1 ? <CompanyChips companies={companies} activeId={company?.tenantId} onPick={setPicked} /> : null}
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={report.isRefetching} onRefresh={() => void report.refetch()} />}
      >
        {!company ? (
          <Help>{t('FIELD_ROUTE.FORBIDDEN')}</Help>
        ) : (
          <>
            <DateField
              testID="vr-date"
              label={t('VISIT_REPORT.DATE')}
              value={date}
              onChange={(v) => { setDate(v === '' ? today : v); setNotice(null); setError(null); }}
              minimumDate={addDays(today, -93)}
              help={validDate ? fmtLong(date) : null}
              error={!validDate && date !== '' ? t('VISIT_REPORT.DATE_INVALID') : null}
            />

            {!validDate ? null : report.isPending ? (
              <ActivityIndicator color={colors.primary} />
            ) : report.isError && !data ? (
              <View style={styles.block}>
                <ErrorText>{explain(report.error)}</ErrorText>
                <Button kind="outline" label={t('FIELD_ROUTE.RETRY')} onPress={() => void report.refetch()} />
              </View>
            ) : data ? (
              <>
                <View style={styles.statusRow} testID="vr-status">
                  <Badge label={data.statusLabel} tone={submitted ? 'info' : 'caution'} testID={`vr-status-${data.status}`} />
                  {data.routeName ? <Text style={styles.route} numberOfLines={1}>{data.routeName}</Text> : null}
                </View>
                {submitted ? (
                  <View style={styles.submittedBox} accessibilityRole="alert" testID="vr-submitted">
                    <Text style={styles.submittedTitle}>{t('VISIT_REPORT.SUBMITTED_TITLE')}</Text>
                    <Text style={styles.submittedText}>{t('VISIT_REPORT.SUBMITTED_BODY', { when: fmtWhen(data.submittedAtUtc) })}</Text>
                  </View>
                ) : data.reopenReason ? (
                  <Help>{t('VISIT_REPORT.REOPENED', { reason: data.reopenReason })}</Help>
                ) : null}
                {!online ? <Help>{t('VISIT_REPORT.OFFLINE_HINT')}</Help> : null}
                {notice ? <Text style={styles.notice} accessibilityLiveRegion="polite" testID="vr-notice">{notice}</Text> : null}
                {error ? <ErrorText>{error}</ErrorText> : null}

                <SummaryTiles s={data.summary} complete={counts.complete} pending={counts.pending} />

                <SectionTitle>{t('VISIT_REPORT.VISITS_TITLE')}</SectionTitle>
                {data.visits.length === 0 ? (
                  <View style={styles.emptyBox} testID="vr-empty">
                    <Text style={styles.emptyTitle}>{t('VISIT_REPORT.EMPTY_TITLE')}</Text>
                    <Help>{date === today ? t('VISIT_REPORT.EMPTY_HELP') : t('VISIT_REPORT.EMPTY_HELP_OTHER')}</Help>
                  </View>
                ) : (
                  data.visits.map((v) => (
                    <ReportVisitRow key={v.day.visitPublicId} v={v} lang={lang} onPress={() => openVisit(v.day.visitPublicId)} highlight={pendingSheet?.ids.includes(v.day.visitPublicId)} />
                  ))
                )}
                {date === today ? (
                  <Button kind="outline" label={t('VISIT_REPORT.ADD_VISIT')} onPress={() => { setError(null); setPicking(true); }} disabled={!online || adding} testID="vr-add" />
                ) : null}

                {data.orders.length > 0 ? (
                  <>
                    <SectionTitle>{t('VISIT_REPORT.ORDERS_TITLE')}</SectionTitle>
                    {data.orders.map((o) => (
                      <View key={o.orderPublicId || o.number} style={styles.orderRow} testID="vr-order">
                        <View style={styles.flex}>
                          <Text style={styles.orderName} numberOfLines={1}>{`${o.number} · ${o.clientName}`}</Text>
                          <Text style={styles.orderMeta} numberOfLines={1}>{[o.paymentLabel, o.visitPublicId ? null : t('VISIT_REPORT.ORDER_NO_VISIT')].filter(Boolean).join(' · ')}</Text>
                        </View>
                        <Text style={styles.orderTotal}>{money(o.total)}</Text>
                      </View>
                    ))}
                  </>
                ) : null}

                {data.visits.length > 0 || data.orders.length > 0 || data.routeNote || data.conclusion ? (
                <>
                <SectionTitle>{t('VISIT_REPORT.CLOSING_TITLE')}</SectionTitle>
                <Field
                  label={t('VISIT_REPORT.ROUTE_NOTE')}
                  value={routeNote}
                  onChangeText={setRouteNote}
                  onBlur={() => void saveHeader()}
                  editable={canEdit}
                  maxLength={VR_LIMITS.routeNote}
                  placeholder={t('VISIT_REPORT.ROUTE_NOTE_PLACEHOLDER')}
                  testID="vr-route-note"
                />
                <Field
                  label={t('VISIT_REPORT.CONCLUSION')}
                  value={conclusion}
                  onChangeText={setConclusion}
                  onBlur={() => void saveHeader()}
                  editable={canEdit}
                  multiline
                  maxLength={VR_LIMITS.conclusion}
                  help={t('VISIT_REPORT.OPTIONAL')}
                  testID="vr-conclusion"
                />
                </>
                ) : null}

                {data.visits.length > 0 || data.orders.length > 0 ? <ReportPdfActions tenantId={tenantId} date={date} /> : null}

                {canEdit && (data.visits.length > 0 || data.orders.length > 0) ? (
                  <View style={styles.submitWrap}>
                    <Button label={t('VISIT_REPORT.SUBMIT')} onPress={onSubmitPress} busy={submitting} disabled={!online} testID="vr-submit" />
                    <Help>{counts.pending > 0 ? t('VISIT_REPORT.SUBMIT_HELP_PENDING', { count: counts.pending }) : t('VISIT_REPORT.SUBMIT_HELP')}</Help>
                  </View>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      <ConfirmSheet
        visible={confirm}
        title={t('VISIT_REPORT.CONFIRM_TITLE')}
        body={t('VISIT_REPORT.CONFIRM_BODY', { date: fmtLong(date), count: data?.visits.length ?? 0 })}
        yes={t('VISIT_REPORT.CONFIRM_YES')}
        no={t('FIELD_ROUTE.CANCEL')}
        onYes={() => void onSubmit()}
        onNo={() => setConfirm(false)}
        testID="vr-confirm"
      />
      <PendingSheet visible={pendingSheet != null} message={pendingSheet?.message ?? ''} visits={pendingList} onGo={goFirstPending} onClose={() => setPendingSheet(null)} />
      {company ? <ClientPickerModal visible={picking} tenantId={tenantId} busy={false} error={null} onPick={onPick} onClose={() => setPicking(false)} /> : null}
      <UntrackedVisitSheet
        key={untrackedClient?.publicId ?? 'none'}
        client={untrackedClient}
        busy={adding}
        error={untrackedError}
        onSave={(ago, left) => void onSaveUntracked(ago, left)}
        onClose={() => setUntrackedClient(null)}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: { paddingHorizontal: 20, paddingBottom: 40, gap: 12 },
  block: { gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  route: { flex: 1, minWidth: 0, fontSize: 14, color: colors.muted },
  submittedBox: { borderWidth: 1, borderColor: colors.primary, borderRadius: 13, padding: 12, gap: 4, backgroundColor: colors.backgroundSecondary },
  submittedTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  submittedText: { fontSize: 14, color: colors.text },
  notice: { fontSize: 14, color: colors.text, borderLeftWidth: 4, borderLeftColor: colors.primary, paddingLeft: 10, paddingVertical: 4 },
  emptyBox: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.gray, borderRadius: 13, padding: 16, gap: 4 },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  orderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: colors.gray, paddingVertical: 8 },
  orderName: { fontSize: 14, fontWeight: '600', color: colors.text },
  orderMeta: { fontSize: 12, color: colors.muted },
  orderTotal: { fontSize: 14, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
  submitWrap: { gap: 6, marginTop: 6 },
});
