import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '@components/Text';
import { Badge, Button, Help } from '@components/sales/ui';
import { useIsOnline } from '@hooks/useIsOnline';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { PdfError, openPdfAt } from '@services/salesPdf';
import { pdfErrorKey } from '@utils/salesPdfRules';
import { money } from '@utils/salesOrderRules';
import { durationParts } from '@/fieldroute/fieldTypes';
import { VR_API, visitState, type DaySummary, type ReportVisit, type SaveState } from '@/fieldroute/visitReportTypes';
import { fmtTime } from './FieldRouteParts';

// 2026-12-15 (requerimiento 1) — piezas del INFORME DIARIO DE VISITAS en el teléfono: la píldora que se toca (≥ 44 px de alto, el texto nunca se parte), la fila
// de inventario con − / + (y teclear), el indicador del guardado automático, la fila de una visita del día (Completa / Pendiente y lo que le falta), los conteos
// del día, «Ver PDF» / «Compartir PDF» del informe y la hoja de las visitas pendientes. Colores del tema (claro y oscuro).

/** Una píldora que se toca. `multi` = casilla (varias; muestra la palomita), si no, opción única. Llena con el primario cuando está escogida. */
export function TapChip({ label, selected, onPress, disabled, multi, testID }: { label: string; selected: boolean; onPress: () => void; disabled?: boolean; multi?: boolean; testID?: string }) {
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      style={({ pressed }) => [styles.chip, selected ? { backgroundColor: colors.primary, borderColor: colors.primary } : null, pressed && !disabled ? styles.pressed : null, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected, disabled }}
      aria-checked={selected}
      accessibilityLabel={label}
    >
      {multi && selected ? <Ionicons name="checkmark" size={16} color={colors.primaryContrast} /> : null}
      <Text style={[styles.chipText, { color: selected ? colors.primaryContrast : colors.text }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** Una fila del inventario: la categoría, «−», la cantidad (se puede teclear) y «+». */
export function StepperRow({ label, code, value, onStep, onType, disabled, testID }: {
  label: string;
  code: string;
  value: string;
  onStep: (delta: number) => void;
  onType: (text: string) => void;
  disabled?: boolean;
  testID: string;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  return (
    <View style={styles.stepRow} testID={testID}>
      <View style={styles.flex}>
        <Text style={styles.stepLabel} numberOfLines={1}>{label}</Text>
        {code ? <Text style={styles.stepCode}>{code}</Text> : null}
      </View>
      <Pressable testID={`${testID}-less`} onPress={() => onStep(-1)} disabled={disabled} style={({ pressed }) => [styles.stepBtn, pressed && styles.pressed, disabled && styles.disabled]} accessibilityRole="button" accessibilityLabel={t('VISIT_REPORT.FORM.LESS', { name: label })}>
        <Ionicons name="remove" size={22} color={colors.primary} />
      </Pressable>
      <TextInput
        testID={`${testID}-input`}
        value={value}
        onChangeText={onType}
        editable={!disabled}
        keyboardType="number-pad"
        maxLength={5}
        placeholder="—"
        selectTextOnFocus
        accessibilityLabel={t('VISIT_REPORT.FORM.QUANTITY_OF', { name: label })}
        style={styles.stepInput}
      />
      <Pressable testID={`${testID}-more`} onPress={() => onStep(1)} disabled={disabled} style={({ pressed }) => [styles.stepBtn, pressed && styles.pressed, disabled && styles.disabled]} accessibilityRole="button" accessibilityLabel={t('VISIT_REPORT.FORM.MORE', { name: label })}>
        <Ionicons name="add" size={22} color={colors.primary} />
      </Pressable>
    </View>
  );
}

/** «Guardado» / «Guardando…» / «Sin conexión: se guardará al volver» / «No se guardó» (el porqué va bajo el campo). */
export function SaveIndicator({ state, readOnly }: { state: SaveState; readOnly: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  if (readOnly) return null;
  const icon = state === 'SAVED' ? 'checkmark-circle' : state === 'SAVING' ? 'sync' : state === 'OFFLINE' ? 'cloud-offline' : state === 'ERROR' ? 'alert-circle' : 'create-outline';
  const color = state === 'ERROR' ? colors.danger : state === 'OFFLINE' ? colors.warning : state === 'SAVED' ? colors.online : colors.muted;
  return (
    <View style={styles.saveBar} accessibilityLiveRegion="polite" testID="vr-save">
      <Ionicons name={icon} size={16} color={color} />
      <Text style={[styles.saveText, { color: state === 'ERROR' || state === 'OFFLINE' ? color : colors.muted }]} testID={`vr-save-${state}`}>{t(`VISIT_REPORT.SAVE.${state}`)}</Text>
    </View>
  );
}

export function durationLabel(minutes: number | null, t: (k: string, o?: Record<string, unknown>) => string): string {
  const p = durationParts(minutes);
  if (!p) return '';
  return p.h === 0 ? t('FIELD_ROUTE.DURATION_MIN', { m: p.m }) : t('FIELD_ROUTE.DURATION_HM', { h: p.h, m: String(p.m).padStart(2, '0') });
}

/** Una visita del día en el informe: número, cliente, pueblo, horario y duración, pedido, «Completa» / «Pendiente» y lo que le falta. Tocarla abre el formulario. */
export function ReportVisitRow({ v, lang, onPress, highlight }: { v: ReportVisit; lang: string; onPress: () => void; highlight?: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const state = visitState(v.form);
  const times = [fmtTime(v.day.arrivedAtUtc, lang), v.day.leftAtUtc ? fmtTime(v.day.leftAtUtc, lang) : ''].filter(Boolean).join(' – ');
  const dur = durationLabel(v.day.durationMinutes, t);
  const missing = state === 'PENDING' ? (v.form.missing.length > 0 ? v.form.missing : ['FORM']).map((m) => t(`VISIT_REPORT.MISSING.${m}`)).join(' · ') : '';
  const meta = [v.town, [times, dur].filter(Boolean).join(' · ')].filter(Boolean).join(' · ');
  const orderText = v.day.orderCount > 0 ? t('VISIT_REPORT.ROW_ORDER', { numbers: v.day.orderNumbers.join(', ') || String(v.day.orderCount), total: money(v.day.orderTotal) }) : '';
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, highlight ? { borderColor: colors.warning, borderWidth: 2 } : null, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={[v.day.clientName, meta, t(`VISIT_REPORT.STATE.${state}`), missing].filter(Boolean).join('. ')}
      testID="vr-visit"
    >
      <View style={styles.rowTop}>
        <Text style={styles.rowSeq}>{v.day.seq > 0 ? `${v.day.seq}.` : ''}</Text>
        <Text style={styles.rowName} numberOfLines={1}>{v.day.clientName || v.day.clientCode}</Text>
        <Badge label={t(`VISIT_REPORT.STATE.${state}`)} tone={state === 'COMPLETE' ? 'info' : 'caution'} testID={`vr-visit-${state}`} />
      </View>
      {meta ? <Text style={styles.rowMeta} numberOfLines={1}>{meta}</Text> : null}
      {orderText ? <Text style={styles.rowOrder} numberOfLines={1}>{orderText}</Text> : null}
      {missing ? <Text style={styles.rowMissing} numberOfLines={2}>{t('VISIT_REPORT.MISSING_PREFIX', { list: missing })}</Text> : null}
    </Pressable>
  );
}

/** Los conteos del día: visitas, completas / pendientes, pedidos y ventas; debajo cobros, cierres, propuestas y seguimientos. */
export function SummaryTiles({ s, complete, pending }: { s: DaySummary; complete: number; pending: number }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const tiles = [
    { k: 'VISITS', v: String(s.visitCount) },
    { k: 'PENDING', v: String(pending), warn: pending > 0 },
    { k: 'ORDERS', v: String(s.orderCount) },
    { k: 'SALES', v: money(s.orderTotal) },
  ];
  const extra = [
    t('VISIT_REPORT.SUMMARY.COMPLETE', { count: complete }),
    t('VISIT_REPORT.SUMMARY.COLLECTIONS', { count: s.collections, amount: money(s.collectionAmount) }),
    t('VISIT_REPORT.SUMMARY.PHONE', { count: s.phoneCloses }),
    t('VISIT_REPORT.SUMMARY.PROPOSALS', { count: s.proposalsSent }),
    t('VISIT_REPORT.SUMMARY.FOLLOWUPS', { count: s.followUps }),
  ];
  return (
    <View style={styles.tilesBox} testID="vr-summary">
      <View style={styles.tiles}>
        {tiles.map((x) => (
          <View key={x.k} style={styles.tile}>
            <Text style={[styles.tileValue, x.warn ? styles.tileWarn : null]} numberOfLines={1}>{x.v}</Text>
            <Text style={styles.tileLabel} numberOfLines={1}>{t(`VISIT_REPORT.SUMMARY.${x.k}`)}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.tileExtra}>{extra.join(' · ')}</Text>
      {s.towns.length > 0 ? <Text style={styles.tileExtra}>{t('VISIT_REPORT.SUMMARY.TOWNS', { list: s.towns.join(', ') })}</Text> : null}
    </View>
  );
}

/** «Ver PDF» / «Compartir PDF» del informe del día (lo arma el servidor: sin señal se apagan y lo dicen). */
export function ReportPdfActions({ tenantId, date }: { tenantId: number; date: string }) {
  const { t, i18n } = useTranslation();
  const styles = useStyles(createStyles);
  const online = useIsOnline();
  const [busy, setBusy] = useState<'VIEW' | 'SHARE' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (what: 'VIEW' | 'SHARE') => {
    setBusy(what);
    setError(null);
    try {
      await openPdfAt(what, tenantId, VR_API.pdf(date, i18n.language), `informe-visitas-${date}.pdf`, t('VISIT_REPORT.PDF.SHARE_TITLE', { date }));
    } catch (e) {
      const key = pdfErrorKey(e instanceof PdfError ? e : { status: 500 });
      setError(t(`VISIT_REPORT.PDF.${key.split('.')[1]}`));
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={styles.pdfBox} testID="vr-pdf">
      <View style={styles.pdfRow}>
        <Button kind="outline" flex={1} label={t('SALES_PDF.VIEW')} onPress={() => void run('VIEW')} busy={busy === 'VIEW'} disabled={!online || busy !== null} testID="vr-pdf-view" />
        <Button kind="outline" flex={1} label={t('SALES_PDF.SHARE')} onPress={() => void run('SHARE')} busy={busy === 'SHARE'} disabled={!online || busy !== null} testID="vr-pdf-share" />
      </View>
      {busy ? <Help>{t('SALES_PDF.LOADING')}</Help> : !online ? <Help>{t('SALES_PDF.NEEDS_SIGNAL')}</Help> : null}
      {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}

/** La hoja «Quedan visitas por completar»: el mensaje (el del servidor si lo dio), cuáles y «Ir a la primera». */
export function PendingSheet({ visible, message, visits, onGo, onClose }: { visible: boolean; message: string; visits: ReportVisit[]; onGo: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} testID="vr-pending" accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            <Text style={styles.sheetTitle} accessibilityRole="header">{t('VISIT_REPORT.PENDING_TITLE')}</Text>
            <Text style={styles.sheetText} testID="vr-pending-message">{message}</Text>
            {visits.map((v) => (
              <View key={v.day.visitPublicId} style={styles.pendingItem}>
                <Text style={styles.rowName} numberOfLines={1}>{v.day.clientName}</Text>
                <Text style={styles.rowMissing} numberOfLines={2}>{(v.form.missing.length > 0 ? v.form.missing : ['FORM']).map((m) => t(`VISIT_REPORT.MISSING.${m}`)).join(' · ')}</Text>
              </View>
            ))}
          </ScrollView>
          <View style={styles.sheetButtons}>
            <Button kind="outline" label={t('VISIT_REPORT.CLOSE')} onPress={onClose} flex={1} testID="vr-pending-close" />
            {visits.length > 0 ? <Button label={t('VISIT_REPORT.GO_FIRST')} onPress={onGo} flex={1} testID="vr-pending-go" /> : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.gray, borderRadius: 22, paddingHorizontal: 14, minHeight: 44, maxWidth: '100%', backgroundColor: colors.background },
  chipText: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.gray },
  stepLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
  stepCode: { fontSize: 12, color: colors.muted },
  stepBtn: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  stepInput: { width: 72, height: 44, borderWidth: 1, borderColor: colors.gray, borderRadius: 10, textAlign: 'center', fontSize: 17, fontWeight: '700', backgroundColor: colors.background },
  saveBar: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 20, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.gray },
  saveText: { fontSize: 13, fontWeight: '600' },
  row: { borderWidth: 1, borderColor: colors.gray, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 10, gap: 3, minHeight: 56, backgroundColor: colors.background },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowSeq: { fontSize: 14, fontWeight: '700', color: colors.muted },
  rowName: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '700', color: colors.text },
  rowMeta: { fontSize: 13, color: colors.muted },
  rowOrder: { fontSize: 13, fontWeight: '600', color: colors.text },
  rowMissing: { fontSize: 13, color: colors.warning, fontWeight: '600' },
  tilesBox: { borderWidth: 1, borderColor: colors.gray, borderRadius: 13, padding: 12, gap: 8, backgroundColor: colors.backgroundSecondary },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  tile: { width: '50%', paddingRight: 8 },
  tileValue: { fontSize: 20, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
  tileWarn: { color: colors.warning },
  tileLabel: { fontSize: 12, color: colors.muted },
  tileExtra: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  pdfBox: { gap: 6 },
  pdfRow: { flexDirection: 'row', gap: 10 },
  err: { fontSize: 13, color: colors.danger, fontWeight: '600' },
  backdrop: { flex: 1, backgroundColor: colors.backdrop, justifyContent: 'center', padding: 16 },
  sheet: { backgroundColor: colors.background, borderRadius: 16, borderWidth: 1, borderColor: colors.gray, maxHeight: '90%', width: '100%', maxWidth: 520, alignSelf: 'center', overflow: 'hidden' },
  sheetBody: { padding: 18, gap: 10 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  sheetText: { fontSize: 15, lineHeight: 22, color: colors.text },
  sheetButtons: { flexDirection: 'row', gap: 10, padding: 14, borderTopWidth: 1, borderTopColor: colors.gray },
  pendingItem: { borderLeftWidth: 3, borderLeftColor: colors.warning, paddingLeft: 10, paddingVertical: 2, gap: 2 },
});
