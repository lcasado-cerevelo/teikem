import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { Badge, Button, Choice, Field, Help, SectionTitle } from '@components/sales/ui';
import { useDebounced } from '@hooks/useDebounced';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { searchClientsForOrder, type ClientHit } from '@services/salesApi';
import { ARRIVED_AGO_MINUTES, durationParts, type ArrivedAgo, type FieldVisit } from '@/fieldroute/fieldTypes';

// Lote 256 — piezas de «Ruta de visitas»: la hoja de confirmación (aviso de privacidad y «Terminar jornada»), el buscador de clientes de «Llegué a un cliente»
// (el mismo GET /clients del pedido) y la tarjeta de una visita. Colores del tema (claro y oscuro); botones con texto; campos con etiqueta.

export const fmtTime = (iso: string | null | undefined, lang: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(lang === 'en' ? 'en-US' : 'es-PR', { hour: 'numeric', minute: '2-digit' });
};

/** Hoja modal con título, texto y dos botones (sirve también en la web, donde Alert no existe). */
export function ConfirmSheet({ visible, title, body, yes, no, onYes, onNo, testID }: {
  visible: boolean;
  title: string;
  body: string;
  yes: string;
  no: string;
  onYes: () => void;
  onNo: () => void;
  testID?: string;
}) {
  const styles = useStyles(createStyles);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onNo}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} testID={testID} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            <Text style={styles.sheetTitle} accessibilityRole="header">{title}</Text>
            <Text style={styles.sheetText}>{body}</Text>
          </ScrollView>
          <View style={styles.sheetButtons}>
            <Button kind="outline" label={no} onPress={onNo} flex={1} testID={testID ? `${testID}-no` : undefined} />
            <Button label={yes} onPress={onYes} flex={1} testID={testID ? `${testID}-yes` : undefined} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** «¿A qué cliente llegó?»: buscador por número, nombre o teléfono; al tocar uno se registra la visita. */
export function ClientPickerModal({ visible, tenantId, busy, error, onPick, onClose }: {
  visible: boolean;
  tenantId: number;
  busy: boolean;
  error: string | null;
  onPick: (c: ClientHit) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim(), 400);
  const results = useQuery({ queryKey: ['field-client-search', tenantId, search], queryFn: () => searchClientsForOrder(tenantId, search), enabled: visible && search.length > 0, staleTime: 30_000 });
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.page}>
        <ScrollView contentContainerStyle={styles.pickBody} keyboardShouldPersistTaps="handled">
          <Text style={styles.sheetTitle} accessibilityRole="header">{t('FIELD_ROUTE.PICK_TITLE')}</Text>
          <Field label={t('FIELD_ROUTE.PICK_SEARCH')} value={q} onChangeText={setQ} placeholder={t('FIELD_ROUTE.PICK_PLACEHOLDER')} autoCapitalize="none" autoCorrect={false} returnKeyType="search" help={t('FIELD_ROUTE.PICK_HELP')} testID="field-pick-search" />
          {busy ? <ActivityIndicator color={colors.primary} /> : null}
          {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}
          {search !== '' && results.isFetching && !results.data ? <ActivityIndicator color={colors.primary} /> : null}
          {results.isError ? <Text style={styles.err}>{t('FIELD_ROUTE.NO_SIGNAL')}</Text> : null}
          {search !== '' && results.data && results.data.length === 0 ? <Help>{t('FIELD_ROUTE.PICK_NONE')}</Help> : null}
          {(results.data ?? []).map((c) => (
            <Pressable
              key={c.publicId}
              style={({ pressed }) => [styles.pickRow, pressed && styles.pressed, busy && styles.disabled]}
              disabled={busy}
              onPress={() => onPick(c)}
              accessibilityRole="button"
              accessibilityLabel={`${c.name}, ${t('FIELD_ROUTE.CLIENT_NUMBER', { code: c.code })}`}
            >
              <Text style={styles.name}>{c.name}</Text>
              <Text style={styles.meta}>{t('FIELD_ROUTE.CLIENT_NUMBER', { code: c.code })}</Text>
            </Pressable>
          ))}
          <Button kind="outline" label={t('FIELD_ROUTE.CANCEL')} onPress={onClose} testID="field-pick-cancel" />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

/** 2026-12-15 (requerimiento 12) — «Duración: 25 min · Medida» (vacío si todavía no se puede calcular). */
export function durationText(visit: FieldVisit, t: (k: string, o?: Record<string, unknown>) => string): string {
  const p = durationParts(visit.durationMinutes);
  if (!p) return '';
  const length = p.h === 0 ? t('FIELD_ROUTE.DURATION_MIN', { m: p.m }) : t('FIELD_ROUTE.DURATION_HM', { h: p.h, m: String(p.m).padStart(2, '0') });
  const source = visit.durationSource ? t(`FIELD_ROUTE.DURATION_SOURCE.${visit.durationSource}`) : '';
  return [t('FIELD_ROUTE.DURATION', { length }), source].filter(Boolean).join(' · ');
}

/**
 * Una visita de hoy: cliente, llegada y salida, la duración con su origen, distintivos, «Marcar salida» si sigue abierta y «Corregir horas» (fecha, llegada y
 * salida; 2026-12-15).
 */
export function VisitCard({ visit, lang, leaving, onLeave, onEditTimes }: { visit: FieldVisit; lang: string; leaving: boolean; onLeave: () => void; onEditTimes?: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const times = [t('FIELD_ROUTE.ARRIVED_AT', { time: fmtTime(visit.arrivedAtUtc, lang) }), visit.leftAtUtc ? t('FIELD_ROUTE.LEFT_AT', { time: fmtTime(visit.leftAtUtc, lang) }) : ''].filter(Boolean).join(' · ');
  const duration = durationText(visit, t);
  return (
    <View style={styles.visit} testID="field-visit">
      <Text style={styles.name}>{visit.clientName || visit.clientCode}</Text>
      {visit.clientCode ? <Text style={styles.meta}>{t('FIELD_ROUTE.CLIENT_NUMBER', { code: visit.clientCode })}</Text> : null}
      <Text style={styles.times}>{times}</Text>
      {duration ? <Text style={styles.duration} testID="field-visit-duration">{duration}</Text> : null}
      {visit.source === 'SUGGESTED' || visit.clientLocationUpdated || visit.untracked ? (
        <View style={styles.badges}>
          {visit.untracked ? <Badge label={t('FIELD_ROUTE.UNTRACKED_BADGE')} tone="caution" testID="field-visit-untracked" /> : null}
          {visit.source === 'SUGGESTED' ? <Badge label={t('FIELD_ROUTE.SOURCE_SUGGESTED')} /> : null}
          {visit.clientLocationUpdated ? <Badge label={t('FIELD_ROUTE.LOCATION_UPDATED_BADGE')} /> : null}
        </View>
      ) : null}
      <View style={styles.actions}>
        {!visit.leftAtUtc ? <Button kind="outline" label={t('FIELD_ROUTE.LEAVE')} onPress={onLeave} busy={leaving} flex={1} testID="field-leave" /> : null}
        {onEditTimes ? <Button kind="outline" label={t('FIELD_ROUTE.TIMES.OPEN')} onPress={onEditTimes} disabled={leaving} flex={1} testID="field-edit-times" /> : null}
      </View>
    </View>
  );
}

/**
 * 2026-12-15 — «Registrar visita» sin rastreo: el cliente ya escogido, ¿cuándo llegó? (ahora o hace 15, 30 o 60 min) y ¿ya salió? Todo se toca (no hay horas
 * que escribir). No pide permiso de ubicación ni abre seguimiento.
 */
export function UntrackedVisitSheet({ client, busy, error, onSave, onClose }: {
  client: ClientHit | null;
  busy: boolean;
  error: string | null;
  onSave: (arrivedAgoMinutes: ArrivedAgo, alreadyLeft: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const [ago, setAgo] = useState<ArrivedAgo>(0);
  const [left, setLeft] = useState(false);
  const agoLabel = (m: ArrivedAgo) => (m === 0 ? t('FIELD_ROUTE.UNTRACKED_NOW') : t('FIELD_ROUTE.UNTRACKED_AGO', { minutes: m }));
  return (
    <Modal visible={client != null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} testID="field-untracked" accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            <Text style={styles.sheetTitle} accessibilityRole="header">{t('FIELD_ROUTE.UNTRACKED_TITLE')}</Text>
            {client ? <Text style={styles.name}>{client.name}</Text> : null}
            {client ? <Text style={styles.meta}>{t('FIELD_ROUTE.CLIENT_NUMBER', { code: client.code })}</Text> : null}
            <Help>{t('FIELD_ROUTE.UNTRACKED_HELP')}</Help>
            <SectionTitle>{t('FIELD_ROUTE.UNTRACKED_ARRIVED')}</SectionTitle>
            {ARRIVED_AGO_MINUTES.map((m) => (
              <Choice key={m} label={agoLabel(m)} selected={ago === m} onPress={() => setAgo(m)} disabled={busy} testID={`field-untracked-ago-${m}`} />
            ))}
            <SectionTitle>{t('FIELD_ROUTE.UNTRACKED_LEFT')}</SectionTitle>
            <Choice label={t('FIELD_ROUTE.UNTRACKED_STILL_HERE')} help={t('FIELD_ROUTE.UNTRACKED_STILL_HERE_HELP')} selected={!left} onPress={() => setLeft(false)} disabled={busy} testID="field-untracked-here" />
            <Choice label={t('FIELD_ROUTE.UNTRACKED_ALREADY_LEFT')} selected={left} onPress={() => setLeft(true)} disabled={busy || ago === 0} testID="field-untracked-left" />
            {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}
          </ScrollView>
          <View style={styles.sheetButtons}>
            <Button kind="outline" label={t('FIELD_ROUTE.CANCEL')} onPress={onClose} disabled={busy} flex={1} testID="field-untracked-cancel" />
            <Button label={t('FIELD_ROUTE.UNTRACKED_SAVE')} onPress={() => onSave(ago, left && ago > 0)} busy={busy} flex={1} testID="field-untracked-save" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  backdrop: { flex: 1, backgroundColor: colors.backdrop, justifyContent: 'center', padding: 16 },
  sheet: { backgroundColor: colors.background, borderRadius: 16, borderWidth: 1, borderColor: colors.gray, maxHeight: '90%', width: '100%', maxWidth: 520, alignSelf: 'center', overflow: 'hidden' },
  sheetBody: { padding: 18, gap: 10 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  sheetText: { fontSize: 15, lineHeight: 22, color: colors.text },
  sheetButtons: { flexDirection: 'row', gap: 10, padding: 14, borderTopWidth: 1, borderTopColor: colors.gray },
  pickBody: { padding: 20, gap: 10 },
  pickRow: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, gap: 2 },
  pressed: { backgroundColor: colors.backgroundSecondary },
  disabled: { opacity: 0.5 },
  name: { fontSize: 15, fontWeight: '700', color: colors.text },
  meta: { fontSize: 12, color: colors.muted },
  times: { fontSize: 13, color: colors.text },
  err: { color: colors.danger, fontWeight: '600' },
  visit: { borderWidth: 1, borderColor: colors.gray, borderRadius: 13, padding: 12, gap: 4 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  duration: { fontSize: 13, fontWeight: '600', color: colors.text },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
});
