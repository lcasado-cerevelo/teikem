import { createElement, useEffect, useState } from 'react';
import { Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import DateField from '@components/DateField';
import { Button, Help } from '@components/sales/ui';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { formatTypedTime, localParts, timeMinutes, visitTimesBody, type FieldVisit, type VisitTimesIssue } from '@/fieldroute/fieldTypes';

// 2026-12-15 (requerimiento 12) — «Corregir horas» de una visita: la fecha (DateField: calendario como ícono, tocar el campo vacío lo abre) y las horas de
// llegada y salida (TimeField: selector de hora nativo con el ícono de reloj; tocar el campo vacío lo abre; también se puede escribir «HH:MM»). Llegan llenas
// con lo registrado; por omisión no se cambia nada. Al guardar la visita queda «Ajustada a mano». La regla es la del servidor (salida ≥ llegada, ninguna
// futura, a lo sumo 24 horas); el servidor la revisa igual y su mensaje se muestra tal cual.

const toDateAt = (time: string) => {
  const mins = timeMinutes(time);
  const d = new Date();
  if (mins != null) d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
};
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Campo de HORA con selector nativo (ícono de reloj) que también se puede escribir. Valor «HH:MM» o vacío. */
export function TimeField({ label, value, onChange, help, error, testID }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  help?: string | null;
  error?: string | null;
  testID: string;
}) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const styles = useStyles(createStyles);
  const [iosOpen, setIosOpen] = useState(false);
  const open = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({ value: toDateAt(value), mode: 'time', is24Hour: false, onChange: (e: DateTimePickerEvent, d?: Date) => { if (e.type === 'set' && d) onChange(hhmm(d)); } });
    } else setIosOpen((o) => !o);
  };
  const input = Platform.OS === 'web'
    ? createElement('input', {
      type: 'time',
      value,
      'aria-label': label,
      'data-testid': `${testID}-input`,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      // campo vacío: tocarlo abre el selector del navegador (como en el teléfono)
      onClick: (e: { currentTarget: { value: string; showPicker?: () => void } }) => {
        if (e.currentTarget.value !== '' || typeof e.currentTarget.showPicker !== 'function') return;
        try { e.currentTarget.showPicker(); } catch { /* el navegador lo negó: queda el ícono */ }
      },
      style: {
        flex: 1, minWidth: 0, minHeight: 44, boxSizing: 'border-box', padding: '10px 12px', fontSize: 16, fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        border: `1px solid ${error ? colors.danger : colors.gray}`, borderRadius: 10, color: colors.text, backgroundColor: colors.background, colorScheme: scheme,
      },
    })
    : (
      <TextInput
        testID={`${testID}-input`}
        value={value}
        onChangeText={(v) => onChange(formatTypedTime(v))}
        placeholder={t('FIELD_ROUTE.TIMES.TIME_PLACEHOLDER')}
        placeholderTextColor={colors.muted}
        keyboardType="number-pad"
        maxLength={5}
        onFocus={() => { if (value === '') { Keyboard.dismiss(); open(); } }}
        accessibilityLabel={label}
        accessibilityHint={t('FIELD_ROUTE.TIMES.TIME_HINT')}
        style={[styles.input, styles.flex, error ? styles.inputError : null]}
      />
    );
  return (
    <View style={styles.field} testID={testID}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {input}
        {Platform.OS !== 'web' ? (
          <Pressable testID={`${testID}-open`} onPress={open} style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('FIELD_ROUTE.TIMES.OPEN_CLOCK', { label })}>
            <Ionicons name="time-outline" size={20} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
      {Platform.OS === 'ios' && iosOpen ? (
        <View style={styles.iosPanel}>
          <DateTimePicker value={toDateAt(value)} mode="time" display="spinner" themeVariant={scheme === 'dark' ? 'dark' : 'light'} onChange={(_e: DateTimePickerEvent, d?: Date) => { if (d) onChange(hhmm(d)); }} />
          <Pressable onPress={() => setIosOpen(false)} style={styles.done} accessibilityRole="button" accessibilityLabel={t('DATE_FIELD.DONE')}>
            <Text style={styles.doneText}>{t('DATE_FIELD.DONE')}</Text>
          </Pressable>
        </View>
      ) : null}
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : help ? <Text style={styles.help}>{help}</Text> : null}
    </View>
  );
}

const daysAgoIso = (n: number) => {
  const d = new Date(Date.now() - n * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** La hoja «Corregir horas» de una visita (visit null = cerrada). */
export function VisitTimesSheet({ visit, busy, error, onSave, onClose }: {
  visit: FieldVisit | null;
  busy: boolean;
  error: string | null;
  onSave: (body: { arrivedAtUtc: string; leftAtUtc: string | null }) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const [date, setDate] = useState('');
  const [arrived, setArrived] = useState('');
  const [left, setLeft] = useState('');
  const [issue, setIssue] = useState<VisitTimesIssue | null>(null);
  useEffect(() => {
    if (!visit) return;
    const a = localParts(visit.arrivedAtUtc);
    setDate(a.date);
    setArrived(a.time);
    setLeft(localParts(visit.leftAtUtc).time);
    setIssue(null);
  }, [visit]);
  const save = () => {
    const r = visitTimesBody(date, arrived, left, Date.now());
    setIssue(r.issue);
    if (r.body) onSave(r.body);
  };
  const issueText = issue ? t(`FIELD_ROUTE.TIMES.ISSUE_${issue}`) : null;
  return (
    <Modal visible={visit != null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} testID="field-times" accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.sheetTitle} accessibilityRole="header">{t('FIELD_ROUTE.TIMES.TITLE')}</Text>
            {visit ? <Text style={styles.name}>{visit.clientName || visit.clientCode}</Text> : null}
            <Help>{t('FIELD_ROUTE.TIMES.HELP')}</Help>
            {/* el calendario abre hasta 60 días atrás (la visita ya pasó: no se le pone «hoy» como mínimo) */}
            <DateField label={t('FIELD_ROUTE.TIMES.DATE')} value={date} onChange={setDate} minimumDate={daysAgoIso(60)} error={issue === 'DATE' ? issueText : null} testID="field-times-date" />
            <TimeField label={t('FIELD_ROUTE.TIMES.ARRIVED')} value={arrived} onChange={setArrived} error={issue === 'ARRIVED' ? issueText : null} testID="field-times-arrived" />
            <TimeField label={t('FIELD_ROUTE.TIMES.LEFT')} value={left} onChange={setLeft} help={t('FIELD_ROUTE.TIMES.LEFT_HELP')} error={issue === 'LEFT' || issue === 'LEFT_BEFORE' ? issueText : null} testID="field-times-left" />
            {issue === 'FUTURE' || issue === 'TOO_LONG' ? <Text style={styles.error} accessibilityRole="alert">{issueText}</Text> : null}
            {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
          <View style={styles.sheetButtons}>
            <Button kind="outline" label={t('FIELD_ROUTE.CANCEL')} onPress={onClose} disabled={busy} flex={1} testID="field-times-cancel" />
            <Button label={t('FIELD_ROUTE.TIMES.SAVE')} onPress={save} busy={busy} flex={1} testID="field-times-save" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop, justifyContent: 'center', padding: 16 },
  sheet: { backgroundColor: colors.background, borderRadius: 16, borderWidth: 1, borderColor: colors.gray, maxHeight: '90%', width: '100%', maxWidth: 520, alignSelf: 'center', overflow: 'hidden' },
  sheetBody: { padding: 18, gap: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  sheetButtons: { flexDirection: 'row', gap: 10, padding: 14, borderTopWidth: 1, borderTopColor: colors.gray },
  name: { fontSize: 15, fontWeight: '700', color: colors.text },
  field: { gap: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  flex: { flex: 1 },
  input: { borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text, backgroundColor: colors.background },
  inputError: { borderColor: colors.danger },
  iconBtn: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.primary, borderRadius: 10, width: 44, minHeight: 44 },
  pressed: { opacity: 0.7 },
  iosPanel: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 8, backgroundColor: colors.backgroundSecondary },
  done: { alignSelf: 'flex-end', paddingHorizontal: 12, paddingVertical: 8 },
  doneText: { fontSize: 15, fontWeight: '600', color: colors.primary },
  help: { fontSize: 12, color: colors.muted },
  error: { fontSize: 13, color: colors.danger, fontWeight: '600' },
});
