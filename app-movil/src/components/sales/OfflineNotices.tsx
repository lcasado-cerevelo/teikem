import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { money } from '@utils/salesOrderRules';
import { isEditable, unsentNoticeKey, type CreditEstimate, type LocalOrder } from '@utils/offlineSalesRules';
import { stamp } from './OfflineBar';
import { Badge, Field, Help, SwitchRow } from './ui';

// Lote 267 — avisos del pedido SIN CONEXIÓN. Solo avisan: el servidor vuelve a decidir todo al recibir el pedido (D7, D6, D8).
//  - CreditEstimateNotice: el crédito disponible ESTIMADO (lo descargado menos los otros pedidos sin enviar del mismo cliente) y si este pedido lo pasaría.
//  - ShortageNotice: cuántos productos no alcanzan según las existencias descargadas y «Si falta, dejar en backorder».
//  - AskAuthorization: cliente bloqueado por vencido → «Pedir autorización al sincronizar» con su nota.
//  - UnsentBanner: «Tienes N pedidos sin enviar» (Inicio, «Mis pedidos», pantalla final).
//  - LocalOrdersList: los pedidos guardados en el teléfono (abrir para corregir). «Pendientes de enviar» con el envío y los motivos es del Lote 268.

export function CreditEstimateNotice({ estimate }: { estimate: CreditEstimate | null }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  if (!estimate) return null;
  return (
    <View style={[styles.box, estimate.exceeded ? { borderColor: colors.warning } : null]} testID="credit-estimate">
      <Text style={styles.strong}>{t('SALES_OFFLINE.CREDIT_AVAILABLE', { amount: money(estimate.available), limit: money(estimate.limit) })}</Text>
      {estimate.pendingOthers > 0 ? <Help>{t('SALES_OFFLINE.CREDIT_PENDING', { amount: money(estimate.pendingOthers) })}</Help> : null}
      {estimate.exceeded ? <Text style={[styles.note, { color: colors.warning }]} testID="credit-exceeded">{t('SALES_OFFLINE.CREDIT_EXCEEDED', { amount: money(-estimate.afterOrder) })}</Text> : null}
      <Help>{t('SALES_OFFLINE.ESTIMATE_HELP')}</Help>
    </View>
  );
}

export function ShortageNotice({ count, allowBackorder, onChange }: { count: number; allowBackorder: boolean; onChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  return (
    <View style={[styles.box, count > 0 ? { borderColor: colors.warning } : null]} testID="shortage-notice">
      {count > 0 ? <Text style={[styles.note, { color: colors.warning }]}>{t('SALES_OFFLINE.SHORTAGE', { count })}</Text> : null}
      <SwitchRow label={t('SALES_OFFLINE.ALLOW_BACKORDER')} help={t('SALES_OFFLINE.ALLOW_BACKORDER_HELP')} value={allowBackorder} onChange={onChange} />
    </View>
  );
}

export function AskAuthorization({ value, onChange }: { value: { note: string } | null; onChange: (v: { note: string } | null) => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  return (
    <View style={styles.box} testID="ask-authorization">
      <SwitchRow label={t('SALES_OFFLINE.ASK_AUTH')} help={t('SALES_OFFLINE.ASK_AUTH_HELP')} value={!!value} onChange={(v) => onChange(v ? { note: value?.note ?? '' } : null)} />
      {value ? <Field label={t('SALES_OFFLINE.ASK_AUTH_NOTE')} value={value.note} onChangeText={(note) => onChange({ note })} maxLength={500} multiline /> : null}
    </View>
  );
}

export function UnsentBanner({ count, onPress }: { count: number; onPress?: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const key = unsentNoticeKey(count);
  if (key === 'NONE') return null;
  const text = t(`SALES_OFFLINE.UNSENT_${key}`, { count });
  const body = (
    <>
      <Text style={styles.strong}>{text}</Text>
      <Help>{t('SALES_OFFLINE.UNSENT_HELP')}</Help>
    </>
  );
  return onPress ? (
    <Pressable style={[styles.box, styles.banner]} onPress={onPress} accessibilityRole="button" accessibilityLabel={text} testID="unsent-banner">{body}</Pressable>
  ) : (
    <View style={[styles.box, styles.banner]} testID="unsent-banner" accessibilityRole="alert">{body}</View>
  );
}

export function LocalOrdersList({ orders, onOpen }: { orders: readonly LocalOrder[]; onOpen: (o: LocalOrder) => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  if (orders.length === 0) return null;
  return (
    <View style={styles.list} testID="local-orders">
      <Text style={styles.title} accessibilityRole="header">{t('SALES_OFFLINE.LOCAL_TITLE')}</Text>
      {orders.map((o, i) => {
        const editable = isEditable(o.state);
        const when = o.capturedAt ? Date.parse(o.capturedAt) : o.updatedAt;
        const state = t(`SALES_OFFLINE.STATE.${o.state}`);
        return (
          <Pressable
            key={o.key}
            style={styles.row}
            onPress={() => onOpen(o)}
            disabled={!editable}
            accessibilityRole="button"
            accessibilityState={{ disabled: !editable }}
            accessibilityLabel={[o.clientName, state, money(o.estimatedTotal)].join(', ')}
            testID={`local-row-${i}`}
          >
            <View style={styles.rowTop}>
              <Text style={styles.client} numberOfLines={2}>{o.clientName || t('SALES_OFFLINE.NO_CLIENT')}</Text>
              <Badge label={state} tone={o.state === 'NEEDS_ATTENTION' ? 'warn' : o.state === 'LOCAL_DRAFT' ? 'caution' : 'info'} />
            </View>
            <Text style={styles.sub}>{[stamp(when), t('SALES_ORDER.LINES', { n: o.draft.wizard.cart.length }), `${t('SALES_OFFLINE.TOTAL_ESTIMATED')} ${money(o.estimatedTotal)}`].join(' · ')}</Text>
            {editable ? <Text style={styles.link}>{t(o.state === 'LOCAL_DRAFT' ? 'SALES_ORDER.CONTINUE' : 'SALES_OFFLINE.EDIT')}</Text> : null}
          </Pressable>
        );
      })}
      <Help>{t('SALES_OFFLINE.LOCAL_HELP')}</Help>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  box: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, gap: 4, backgroundColor: colors.backgroundSecondary },
  banner: { borderColor: colors.warning, borderLeftWidth: 4 },
  strong: { fontSize: 14, fontWeight: '700', color: colors.text },
  note: { fontSize: 13, fontWeight: '600' },
  list: { gap: 8 },
  title: { fontSize: 16, fontWeight: '700', color: colors.text },
  row: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, gap: 4, backgroundColor: colors.background },
  rowTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  client: { flex: 1, minWidth: 140, fontSize: 15, fontWeight: '700', color: colors.text },
  sub: { fontSize: 12, color: colors.muted },
  link: { fontSize: 13, fontWeight: '600', color: colors.primary },
});
