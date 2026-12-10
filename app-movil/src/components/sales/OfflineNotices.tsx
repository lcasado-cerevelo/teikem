import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { money } from '@utils/salesOrderRules';
import { unsentNoticeKey, type CreditEstimate } from '@utils/offlineSalesRules';
import { Field, Help, SwitchRow } from './ui';

// Lote 267 — avisos del pedido SIN CONEXIÓN. Solo avisan: el servidor vuelve a decidir todo al recibir el pedido (D7, D6, D8).
//  - CreditEstimateNotice: el crédito disponible ESTIMADO (lo descargado menos los otros pedidos sin enviar del mismo cliente) y si este pedido lo pasaría.
//  - ShortageNotice: cuántos productos no alcanzan según las existencias descargadas y «Si falta, dejar en backorder».
//  - AskAuthorization: cliente bloqueado por vencido → «Pedir autorización al sincronizar» con su nota.
//  - UnsentBanner: «Tienes N pedidos sin enviar» (Inicio, «Mis pedidos», pantalla final); Lote 268: con qué falta y, si se toca, abre «Pendientes de enviar».
//  (La lista mínima «Guardados en el teléfono» del Lote 267 la reemplazó la pantalla «Pendientes de enviar» del Lote 268: app/(auth)/SalesPending.)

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

export function UnsentBanner({ count, onPress, hint = 'WAIT' }: { count: number; onPress?: () => void; hint?: 'ATTENTION' | 'CONFIRM' | 'WAIT' }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const key = unsentNoticeKey(count);
  if (key === 'NONE') return null;
  const text = t(`SALES_OFFLINE.UNSENT_${key}`, { count });
  // Lote 268: la segunda línea dice qué falta (resolver algo, confirmar el envío o esperar la señal)
  const second = hint === 'ATTENTION' ? t('SALES_SYNC.BANNER_ATTENTION') : hint === 'CONFIRM' ? t('SALES_SYNC.BANNER_CONFIRM') : t('SALES_OFFLINE.UNSENT_HELP');
  const body = (
    <>
      <Text style={styles.strong}>{text}</Text>
      <Text style={[styles.second, hint === 'ATTENTION' ? { color: colors.danger } : null]}>{second}</Text>
      {onPress ? <Text style={styles.link}>{t('SALES_SYNC.OPEN_PENDING')}</Text> : null}
    </>
  );
  return onPress ? (
    <Pressable style={[styles.box, styles.banner, hint === 'ATTENTION' ? { borderColor: colors.danger } : null]} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${text}. ${second}`} testID="unsent-banner">{body}</Pressable>
  ) : (
    <View style={[styles.box, styles.banner, hint === 'ATTENTION' ? { borderColor: colors.danger } : null]} testID="unsent-banner" accessibilityRole="alert">{body}</View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  box: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, gap: 4, backgroundColor: colors.backgroundSecondary },
  banner: { borderColor: colors.warning, borderLeftWidth: 4 },
  strong: { fontSize: 14, fontWeight: '700', color: colors.text },
  note: { fontSize: 13, fontWeight: '600' },
  second: { fontSize: 13, color: colors.text },
  link: { fontSize: 13, fontWeight: '700', color: colors.primary, marginTop: 2 },
});
