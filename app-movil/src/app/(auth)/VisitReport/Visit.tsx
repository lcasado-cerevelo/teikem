import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { keepPreviousData, onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@components/Text';
import ScreenHeader from '@components/ScreenHeader';
import DateField from '@components/DateField';
import { Badge, Button, ErrorText, Field, Help, SectionTitle } from '@components/sales/ui';
import { ConfirmSheet, durationText, fmtTime } from '@components/fieldroute/FieldRouteParts';
import { VisitTimesSheet } from '@components/fieldroute/VisitTimesSheet';
import { SaveIndicator, StepperRow, TapChip } from '@components/fieldroute/VisitReportParts';
import { useIsOnline } from '@hooks/useIsOnline';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { money, toApiError } from '@utils/salesOrderRules';
import { fromIsoDate } from '@utils/dateField';
import { editVisitTimes } from '@/fieldroute/fieldApi';
import type { FieldVisit } from '@/fieldroute/fieldTypes';
import { deleteReportVisit, fetchVisitCatalog, fetchVisitContext, saveVisitForm } from '@/fieldroute/visitReportApi';
import {
  addOther, COMPETITOR_PLACES, createDebouncer, DEFAULT_FREQUENCY_MONTHS, fieldErrors, formBody, FREQUENCY_MONTHS, frequencyLine, hasBrand, localMissing, othersAt,
  parseAmount, pickOne, removeCompetitor, saveIndicator, showCollection, showFollowUp, showReason, stateFromForm, stepQuantity, toggleAction, toggleBrand, typedAmount,
  typedQuantity, VR_LIMITS, type CompetitorPlace, type FormField, type FormState, type FrequencyMonths, type VisitContext,
} from '@/fieldroute/visitReportTypes';

// 2026-12-15 (requerimientos 1, 12 y 14 del plan de ventas y rutas) — el FORMULARIO de una visita del informe diario (Informe del día › una visita). Arriba lo que
// el sistema ya sabe: cliente, pueblo, llegada–salida y duración («Corregir horas» con la hoja de Ruta de visitas), la frecuencia de compra en 3/6/12 meses y los
// pedidos ligados. Después las preguntas, TODO CON TOQUES: qué se hizo (varias), con quién habló (una, con el nombre opcional y los contactos del cliente para
// escoger), por qué no hubo orden (una; solo sin pedido), la fecha de seguimiento (calendario), el inventario (− / + por categoría), la competencia en recetario y
// en piso (marcas del catálogo y «+ otra»), el cobro (solo con «Recogí cheque/cobro») y una nota. Se GUARDA SOLO como borrador 0.8 s después del último toque y al
// salir (PUT idempotente: reemplaza todo); un 400 se muestra bajo su pregunta con el mensaje exacto del servidor. Sin señal no hay cola: los cambios se quedan en
// la pantalla, el indicador lo dice, se guardan al volver la señal y, si el vendedor intenta salir antes, se le avisa que se perderían. Sometido = solo lectura.
/** Reintento del guardado cuando el envío falló por la red. */
const RETRY_MS = 10_000;

export default function VisitReportVisit() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const online = useIsOnline();
  const params = useLocalSearchParams<{ tenantId?: string; visit?: string }>();
  const tenantId = Number(params.tenantId ?? 0);
  const visitId = typeof params.visit === 'string' ? params.visit : '';
  const lang = i18n.language;
  const [months, setMonths] = useState<FrequencyMonths>(DEFAULT_FREQUENCY_MONTHS);

  const catalog = useQuery({ queryKey: ['visit-report-catalog', tenantId, lang], queryFn: () => fetchVisitCatalog(tenantId, lang), enabled: tenantId > 0, staleTime: 10 * 60_000 });
  const ctxKey = ['visit-report-visit', tenantId, visitId, months, lang];
  const ctxQ = useQuery({ queryKey: ctxKey, queryFn: () => fetchVisitContext(tenantId, lang, visitId, months), enabled: tenantId > 0 && visitId !== '', placeholderData: keepPreviousData, staleTime: 5_000 });
  // lo guardado reemplaza al contexto en la caché (misma clave): el formulario en pantalla no se vuelve a llenar con él
  const ctx = ctxQ.data ?? null;

  // ------------------------------------------------ estado del formulario y guardado automático
  const [state, setState] = useState<FormState | null>(null);
  const stateRef = useRef<FormState | null>(null);
  const version = useRef(0);
  const savedVersion = useRef(0);
  const inflight = useRef(false);
  const again = useRef(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [failed, setFailed] = useState(false);
  const [netFailed, setNetFailed] = useState(false);
  const netFailedRef = useRef(false);
  const [everSaved, setEverSaved] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<FormField, string>>>({});
  const [lockedMsg, setLockedMsg] = useState<string | null>(null);
  const ctxRef = useRef<VisitContext | null>(null);
  const catalogRef = useRef(catalog.data ?? null);
  const readOnly = !!ctx?.readOnly || lockedMsg != null;
  const readOnlyRef = useRef(readOnly);

  useEffect(() => {
    if (ctxQ.data && stateRef.current == null) {
      const s = stateFromForm(ctxQ.data.form);
      stateRef.current = s;
      setState(s);
    }
  }, [ctxQ.data]);

  const saveRef = useRef<() => Promise<void>>(async () => {});
  const save = async () => {
    const c = ctxRef.current;
    const s = stateRef.current;
    if (!c || !s || readOnlyRef.current) return;
    if (inflight.current) {
      again.current = true;
      return;
    }
    const v = version.current;
    if (v === savedVersion.current) return;
    if (!onlineManager.isOnline()) {
      setNetFailed(true);
      return;
    }
    inflight.current = true;
    setSaving(true);
    try {
      const res = await saveVisitForm(tenantId, lang, visitId, formBody(s, c.hasLinkedOrder, catalogRef.current), months);
      savedVersion.current = v;
      qc.setQueryData(ctxKey, res);
      void qc.invalidateQueries({ queryKey: ['visit-report-day', tenantId] });
      setErrors({});
      setFailed(false);
      setNetFailed(false);
      setEverSaved(true);
    } catch (e) {
      const err = toApiError(e);
      if (err.network) setNetFailed(true);
      else if (err.status === 409) {
        setLockedMsg(err.title ?? t('VISIT_REPORT.FORM.LOCKED'));
        savedVersion.current = version.current;
      } else {
        setFailed(true);
        setErrors(fieldErrors(err));
      }
    } finally {
      inflight.current = false;
      setSaving(false);
      setDirty(version.current !== savedVersion.current);
      if (again.current) {
        again.current = false;
        void saveRef.current();
      }
    }
  };
  // lo último de cada render queda en las referencias que usan el guardado, el retraso y la salida
  useEffect(() => {
    netFailedRef.current = netFailed;
    ctxRef.current = ctx;
    catalogRef.current = catalog.data ?? null;
    readOnlyRef.current = readOnly;
    saveRef.current = save;
  });
  const debouncerRef = useRef<ReturnType<typeof createDebouncer> | null>(null);
  useEffect(() => {
    const d = createDebouncer(() => void saveRef.current());
    debouncerRef.current = d;
    return () => d.cancel();
  }, []);
  // al volver la señal se guarda lo pendiente; si el teléfono cree tener señal pero el envío falló, se reintenta cada 10 s mientras haya cambios
  useEffect(() => {
    if (online && version.current !== savedVersion.current) void saveRef.current();
  }, [online]);
  useEffect(() => {
    if (!netFailed || !dirty) return;
    const id = setInterval(() => { if (onlineManager.isOnline()) void saveRef.current(); }, RETRY_MS);
    return () => clearInterval(id);
  }, [netFailed, dirty]);
  // al perder el foco (otra pantalla encima, la app en segundo plano) se guarda ya
  useFocusEffect(useCallback(() => () => { if (!debouncerRef.current?.flush() && version.current !== savedVersion.current) void saveRef.current(); }, []));

  const update = (fn: (s: FormState) => FormState) => {
    const cur = stateRef.current;
    if (!cur || readOnlyRef.current) return;
    const next = fn(cur);
    stateRef.current = next;
    setState(next);
    version.current += 1;
    setDirty(true);
    debouncerRef.current?.schedule();
  };

  // salir con cambios sin guardar y sin señal: se avisa (no hay cola sin conexión para el formulario)
  const [leaveAction, setLeaveAction] = useState<unknown>(null);
  const allowLeave = useRef(false);
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', (e) => {
      if (allowLeave.current || readOnlyRef.current || version.current === savedVersion.current) return;
      if (onlineManager.isOnline() && !netFailedRef.current) {
        debouncerRef.current?.cancel();
        void saveRef.current();
        return;
      }
      e.preventDefault();
      setLeaveAction(e.data.action);
    });
    return unsub;
  }, [navigation]);
  const leaveAnyway = () => {
    const a = leaveAction;
    setLeaveAction(null);
    allowLeave.current = true;
    if (a) navigation.dispatch(a as Parameters<typeof navigation.dispatch>[0]);
  };

  // ------------------------------------------------ horas y borrar
  const [timesOpen, setTimesOpen] = useState(false);
  const [timesBusy, setTimesBusy] = useState(false);
  const [timesError, setTimesError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const explain = (e: unknown) => {
    const err = toApiError(e);
    if (err.network) return t('VISIT_REPORT.NO_SIGNAL');
    return err.title ?? Object.values(err.errors ?? {}).flat()[0] ?? t('VISIT_REPORT.ERROR');
  };
  const fieldVisit: FieldVisit | null = ctx
    ? {
      publicId: ctx.visit.visitPublicId, clientPublicId: ctx.visit.clientPublicId, clientCode: ctx.visit.clientCode, clientName: ctx.visit.clientName,
      arrivedAtUtc: ctx.visit.arrivedAtUtc, leftAtUtc: ctx.visit.leftAtUtc, source: 'MANUAL', distanceToClientM: null, clientLocationUpdated: false, note: null,
      untracked: ctx.visit.untracked, durationMinutes: ctx.visit.durationMinutes, durationSource: ctx.visit.durationSource, timesEdited: ctx.visit.timesEdited,
    }
    : null;
  const onSaveTimes = async (body: { arrivedAtUtc: string; leftAtUtc: string | null }) => {
    setTimesBusy(true);
    setTimesError(null);
    try {
      await editVisitTimes(tenantId, visitId, body);
      setTimesOpen(false);
      await ctxQ.refetch();
    } catch (e) {
      setTimesError(explain(e));
    } finally {
      setTimesBusy(false);
    }
  };
  const onDelete = async () => {
    setConfirmDelete(false);
    setDeleting(true);
    setActionError(null);
    try {
      await deleteReportVisit(tenantId, lang, visitId);
      allowLeave.current = true;
      debouncerRef.current?.cancel();
      void qc.invalidateQueries({ queryKey: ['visit-report-day', tenantId] });
      router.back();
    } catch (e) {
      setActionError(explain(e));
    } finally {
      setDeleting(false);
    }
  };

  // ------------------------------------------------ «+ otra» marca
  const [otherFor, setOtherFor] = useState<CompetitorPlace | null>(null);
  const [otherText, setOtherText] = useState('');
  const addOtherBrand = (place: CompetitorPlace) => {
    const name = otherText.trim();
    if (name !== '') update((s) => ({ ...s, competitors: addOther(s.competitors, place, name, catalog.data?.brands ?? []) }));
    setOtherText('');
    setOtherFor(null);
  };

  const indicator = saveIndicator({ online: online && !netFailed, saving, dirty, failed, everSaved });
  const fmtDay = (iso: string) => {
    const d = fromIsoDate(iso);
    return d ? d.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-PR', { day: 'numeric', month: 'short', year: 'numeric' }) : iso;
  };
  const cat = catalog.data;

  const err = (f: FormField) => (errors[f] ? <Text style={styles.fieldError} accessibilityLiveRegion="polite" testID={`vr-err-${f}`}>{errors[f]}</Text> : null);

  let content: ReactNode;
  if (!tenantId || !visitId) content = <Help>{t('VISIT_REPORT.NOT_FOUND')}</Help>;
  else if (ctxQ.isPending || catalog.isPending) content = <ActivityIndicator color={colors.primary} />;
  else if (!ctx || !state || !cat) {
    const failure = ctxQ.error ?? catalog.error;
    content = (
      <View style={styles.block}>
        <ErrorText>{toApiError(failure).status === 404 ? t('VISIT_REPORT.NOT_FOUND') : explain(failure)}</ErrorText>
        <Button kind="outline" label={t('FIELD_ROUTE.RETRY')} onPress={() => { void ctxQ.refetch(); void catalog.refetch(); }} />
      </View>
    );
  } else {
    const v = ctx.visit;
    const freq = frequencyLine(v.frequency);
    const times = [t('FIELD_ROUTE.ARRIVED_AT', { time: fmtTime(v.arrivedAtUtc, lang) }), v.leftAtUtc ? t('FIELD_ROUTE.LEFT_AT', { time: fmtTime(v.leftAtUtc, lang) }) : ''].filter(Boolean).join(' · ');
    const dur = fieldVisit ? durationText(fieldVisit, t) : '';
    const missing = localMissing(state, ctx.hasLinkedOrder);
    const amount = parseAmount(state.collectionText);
    const reasonShown = showReason(state, ctx.hasLinkedOrder);
    const placeLabel = (p: CompetitorPlace) => t(`VISIT_REPORT.FORM.PLACE_${p}`);
    content = (
      <>
        <View style={styles.head} testID="vr-head">
          <Text style={styles.client} accessibilityRole="header">{v.clientName || v.clientCode}</Text>
          <Text style={styles.meta}>{[v.clientCode ? t('FIELD_ROUTE.CLIENT_NUMBER', { code: v.clientCode }) : '', ctx.town ?? ''].filter(Boolean).join(' · ')}</Text>
          <Text style={styles.times}>{`${fmtDay(ctx.date)} · ${times}`}</Text>
          {dur ? <Text style={styles.duration} testID="vr-duration">{dur}</Text> : null}
          {v.untracked ? <Badge label={t('FIELD_ROUTE.UNTRACKED_BADGE')} tone="caution" /> : null}
          {!readOnly ? <Button kind="outline" label={t('FIELD_ROUTE.TIMES.OPEN')} onPress={() => { setTimesError(null); setTimesOpen(true); }} disabled={!online} testID="vr-times" /> : null}
        </View>

        <View style={styles.box} testID="vr-frequency">
          <Text style={styles.boxTitle}>{t('VISIT_REPORT.FREQ.TITLE')}</Text>
          <View style={styles.chips}>
            {FREQUENCY_MONTHS.map((m) => (
              <TapChip key={m} label={t('VISIT_REPORT.FREQ.MONTHS', { count: m })} selected={months === m} onPress={() => setMonths(m)} testID={`vr-freq-${m}`} />
            ))}
          </View>
          <Text style={styles.freqText} testID="vr-freq-text">
            {freq.kind === 'EVERY'
              ? [t('VISIT_REPORT.FREQ.EVERY', { count: freq.days }), freq.sinceDays != null ? t('VISIT_REPORT.FREQ.SINCE', { count: freq.sinceDays }) : null].filter(Boolean).join(' · ')
              : freq.kind === 'NEVER'
                ? t('VISIT_REPORT.FREQ.NEVER')
                : [t('VISIT_REPORT.FREQ.NOT_ENOUGH'), freq.sinceDays != null ? t('VISIT_REPORT.FREQ.SINCE', { count: freq.sinceDays }) : null].filter(Boolean).join(' · ')}
          </Text>
          {ctxQ.isFetching && ctxQ.isPlaceholderData ? <ActivityIndicator color={colors.primary} /> : null}
          {v.orderCount > 0 ? (
            <Text style={styles.orders} testID="vr-orders">{t('VISIT_REPORT.FORM.LINKED_ORDERS', { numbers: v.orderNumbers.join(', ') || String(v.orderCount), total: money(v.orderTotal) })}</Text>
          ) : ctx.hasLinkedOrder ? <Text style={styles.orders}>{t('VISIT_REPORT.FORM.HAS_ORDER')}</Text> : null}
        </View>

        {readOnly ? (
          <View style={styles.lockBox} accessibilityRole="alert" testID="vr-readonly">
            <Ionicons name="lock-closed" size={18} color={colors.primary} />
            <Text style={styles.lockText}>{lockedMsg ?? t('VISIT_REPORT.FORM.READ_ONLY')}</Text>
          </View>
        ) : null}
        {!readOnly && !ctx.form.saved && ctx.previous ? (
          <Help>{t('VISIT_REPORT.FORM.PREFILLED', { date: fmtDay(ctx.previous.date) })}</Help>
        ) : null}
        {err('general')}

        <SectionTitle>{t('VISIT_REPORT.FORM.ACTIONS')}</SectionTitle>
        {!readOnly ? <Help>{t('VISIT_REPORT.FORM.ACTIONS_HELP')}</Help> : null}
        <View style={styles.chips} testID="vr-actions">
          {(cat?.actions ?? []).map((a) => (
            <TapChip key={a.code} multi label={a.label} selected={state.actions.includes(a.code)} onPress={() => update((s) => toggleAction(s, a.code))} disabled={readOnly} testID={`vr-action-${a.code}`} />
          ))}
        </View>
        {err('actions')}

        <SectionTitle>{t('VISIT_REPORT.FORM.CONTACT')}</SectionTitle>
        <View style={styles.chips} testID="vr-roles">
          {(cat?.contactRoles ?? []).map((r) => (
            <TapChip key={r.code} label={r.label} selected={state.contactRole === r.code} onPress={() => update((s) => ({ ...s, contactRole: pickOne(s.contactRole, r.code) }))} disabled={readOnly} testID={`vr-role-${r.code}`} />
          ))}
        </View>
        {err('contactRole')}
        {state.contactRole !== 'NOBODY' ? (
          <>
            <Field
              label={t('VISIT_REPORT.FORM.CONTACT_NAME')}
              value={state.contactName}
              onChangeText={(x) => update((s) => ({ ...s, contactName: x }))}
              editable={!readOnly}
              maxLength={VR_LIMITS.contactName}
              autoCapitalize="words"
              help={t('VISIT_REPORT.OPTIONAL')}
              error={errors.contactName ?? null}
              testID="vr-contact-name"
            />
            {ctx.contacts.length > 0 && !readOnly ? (
              <View style={styles.chips} testID="vr-contacts">
                {ctx.contacts.slice(0, 8).map((c) => (
                  <TapChip key={c.name} label={c.role ? `${c.name} · ${c.role}` : c.name} selected={state.contactName.trim() === c.name} onPress={() => update((s) => ({ ...s, contactName: s.contactName.trim() === c.name ? '' : c.name }))} />
                ))}
              </View>
            ) : null}
          </>
        ) : null}

        {reasonShown ? (
          <>
            <SectionTitle>{t('VISIT_REPORT.FORM.REASON')}</SectionTitle>
            <View style={styles.chips} testID="vr-reasons">
              {(cat?.noOrderReasons ?? []).map((r) => (
                <TapChip key={r.code} label={r.label} selected={state.noOrderReason === r.code} onPress={() => update((s) => ({ ...s, noOrderReason: pickOne(s.noOrderReason, r.code) }))} disabled={readOnly} testID={`vr-reason-${r.code}`} />
              ))}
            </View>
            {err('noOrderReason')}
          </>
        ) : ctx.hasLinkedOrder ? <Help>{t('VISIT_REPORT.FORM.REASON_NOT_NEEDED')}</Help> : null}

        {showFollowUp(state) ? (
          <DateField
            testID="vr-followup"
            label={t('VISIT_REPORT.FORM.FOLLOW_UP')}
            value={state.followUpDate}
            onChange={(x) => update((s) => ({ ...s, followUpDate: x }))}
            minimumDate={ctx.date || null}
            help={t('VISIT_REPORT.FORM.FOLLOW_UP_HELP')}
            error={errors.followUpDate ?? null}
          />
        ) : null}

        <SectionTitle>{t('VISIT_REPORT.FORM.INVENTORY')}</SectionTitle>
        <View testID="vr-inventory">
          {(cat?.categories ?? []).map((c) => (
            <StepperRow
              key={c.publicId}
              label={c.label}
              code={c.code}
              value={state.quantities[c.publicId] ?? ''}
              onStep={(d) => update((s) => ({ ...s, quantities: { ...s.quantities, [c.publicId]: stepQuantity(s.quantities[c.publicId] ?? '', d) } }))}
              onType={(x) => update((s) => ({ ...s, quantities: { ...s.quantities, [c.publicId]: typedQuantity(x) } }))}
              disabled={readOnly}
              testID={`vr-inv-${c.code}`}
            />
          ))}
          {(cat?.categories ?? []).length === 0 ? <Help>{t('VISIT_REPORT.FORM.NO_CATEGORIES')}</Help> : null}
        </View>
        {err('inventory')}

        <SectionTitle>{t('VISIT_REPORT.FORM.COMPETITION')}</SectionTitle>
        {COMPETITOR_PLACES.map((p) => (
          <View key={p} style={styles.place} testID={`vr-comp-${p}`}>
            <Text style={styles.placeTitle}>{placeLabel(p)}</Text>
            <View style={styles.chips}>
              {(cat?.brands ?? []).map((b) => (
                <TapChip key={b.publicId} multi label={b.name} selected={hasBrand(state.competitors, p, b.publicId)} onPress={() => update((s) => ({ ...s, competitors: toggleBrand(s.competitors, p, b) }))} disabled={readOnly} testID={`vr-brand-${p}-${b.name}`} />
              ))}
              {othersAt(state.competitors, p).map((o) => (
                <Pressable
                  key={`o-${o.name}`}
                  onPress={() => update((s) => ({ ...s, competitors: removeCompetitor(s.competitors, o) }))}
                  disabled={readOnly}
                  style={({ pressed }) => [styles.otherChip, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={t('VISIT_REPORT.FORM.REMOVE_OTHER', { name: o.name })}
                >
                  <Text style={styles.otherChipText} numberOfLines={1}>{o.name}</Text>
                  {!readOnly ? <Ionicons name="close" size={16} color={colors.primaryContrast} /> : null}
                </Pressable>
              ))}
              {!readOnly && otherFor !== p ? (
                <TapChip label={t('VISIT_REPORT.FORM.OTHER')} selected={false} onPress={() => { setOtherFor(p); setOtherText(''); }} testID={`vr-other-${p}`} />
              ) : null}
            </View>
            {otherFor === p ? (
              <View style={styles.otherRow}>
                <View style={styles.flex}>
                  <Field
                    label={t('VISIT_REPORT.FORM.OTHER_NAME', { place: placeLabel(p) })}
                    value={otherText}
                    onChangeText={setOtherText}
                    maxLength={VR_LIMITS.otherBrand}
                    autoFocus
                    returnKeyType="done"
                    onSubmitEditing={() => addOtherBrand(p)}
                    testID={`vr-other-${p}-input`}
                  />
                </View>
                <View style={styles.otherBtn}>
                  <Button label={t('VISIT_REPORT.FORM.ADD')} onPress={() => addOtherBrand(p)} testID={`vr-other-${p}-add`} />
                </View>
              </View>
            ) : null}
          </View>
        ))}
        {(cat?.brands ?? []).length === 0 ? <Help>{t('VISIT_REPORT.FORM.NO_BRANDS')}</Help> : null}
        {err('competitors')}

        {showCollection(state) ? (
          <Field
            label={t('VISIT_REPORT.FORM.COLLECTION')}
            value={state.collectionText}
            onChangeText={(x) => update((s) => ({ ...s, collectionText: typedAmount(x) }))}
            editable={!readOnly}
            keyboardType="decimal-pad"
            placeholder="0.00"
            help={t('VISIT_REPORT.OPTIONAL')}
            error={amount.bad ? t('VISIT_REPORT.FORM.AMOUNT_BAD') : errors.collectionAmount ?? null}
            testID="vr-collection"
          />
        ) : null}

        <Field
          label={t('VISIT_REPORT.FORM.NOTE')}
          value={state.note}
          onChangeText={(x) => update((s) => ({ ...s, note: x }))}
          editable={!readOnly}
          multiline
          maxLength={VR_LIMITS.note}
          help={t('VISIT_REPORT.FORM.NOTE_HELP')}
          error={errors.note ?? null}
          testID="vr-note"
        />

        <View style={[styles.doneBox, missing.length > 0 ? { borderColor: colors.warning } : { borderColor: colors.primary }]} testID={missing.length > 0 ? 'vr-missing' : 'vr-complete'}>
          <Ionicons name={missing.length > 0 ? 'alert-circle-outline' : 'checkmark-circle'} size={18} color={missing.length > 0 ? colors.warning : colors.primary} />
          <Text style={styles.doneText}>
            {missing.length > 0 ? t('VISIT_REPORT.MISSING_PREFIX', { list: missing.map((m) => t(`VISIT_REPORT.MISSING.${m}`)).join(' · ') }) : t('VISIT_REPORT.FORM.COMPLETE')}
          </Text>
        </View>

        {!readOnly ? (
          <View style={styles.deleteWrap}>
            <Button kind="danger" label={t('VISIT_REPORT.FORM.DELETE')} onPress={() => { setActionError(null); setConfirmDelete(true); }} busy={deleting} disabled={!online} testID="vr-delete" />
          </View>
        ) : null}
        {actionError ? <ErrorText>{actionError}</ErrorText> : null}
      </>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('VISIT_REPORT.VISIT_TITLE')} />
      <SaveIndicator state={indicator} readOnly={readOnly || !state} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {content}
      </ScrollView>
      <VisitTimesSheet visit={timesOpen ? fieldVisit : null} busy={timesBusy} error={timesError} onSave={(b) => void onSaveTimes(b)} onClose={() => setTimesOpen(false)} />
      <ConfirmSheet
        visible={confirmDelete}
        title={t('VISIT_REPORT.FORM.DELETE_TITLE')}
        body={t('VISIT_REPORT.FORM.DELETE_BODY', { client: ctx?.visit.clientName ?? '' })}
        yes={t('VISIT_REPORT.FORM.DELETE_YES')}
        no={t('FIELD_ROUTE.CANCEL')}
        onYes={() => void onDelete()}
        onNo={() => setConfirmDelete(false)}
        testID="vr-delete-confirm"
      />
      <ConfirmSheet
        visible={leaveAction != null}
        title={t('VISIT_REPORT.FORM.LEAVE_TITLE')}
        body={t('VISIT_REPORT.FORM.LEAVE_BODY')}
        yes={t('VISIT_REPORT.FORM.LEAVE_YES')}
        no={t('VISIT_REPORT.FORM.LEAVE_STAY')}
        onYes={leaveAnyway}
        onNo={() => setLeaveAction(null)}
        testID="vr-leave"
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  body: { paddingHorizontal: 20, paddingBottom: 48, gap: 10 },
  block: { gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  head: { gap: 4 },
  client: { fontSize: 19, fontWeight: '700', color: colors.text },
  meta: { fontSize: 13, color: colors.muted },
  times: { fontSize: 14, color: colors.text },
  duration: { fontSize: 14, fontWeight: '600', color: colors.text },
  box: { borderWidth: 1, borderColor: colors.gray, borderRadius: 13, padding: 12, gap: 8, backgroundColor: colors.backgroundSecondary },
  boxTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  freqText: { fontSize: 14, color: colors.text },
  orders: { fontSize: 14, fontWeight: '600', color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  lockBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.primary, borderRadius: 12, padding: 10 },
  lockText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  fieldError: { fontSize: 13, color: colors.danger, fontWeight: '600' },
  place: { gap: 6 },
  placeTitle: { fontSize: 14, fontWeight: '600', color: colors.muted },
  otherChip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 22, paddingHorizontal: 14, minHeight: 44, maxWidth: '100%', backgroundColor: colors.primary },
  otherChipText: { fontSize: 14, fontWeight: '600', color: colors.primaryContrast, flexShrink: 1 },
  otherRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  otherBtn: { width: 110 },
  doneBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 6 },
  doneText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  deleteWrap: { marginTop: 10 },
});
