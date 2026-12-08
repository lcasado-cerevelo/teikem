import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import type { OverdueBlock } from '@utils/overdueRules';
import { money } from '@utils/salesOrderRules';
import { Button, ErrorText, Help } from './ui';

// Lote 257 — el pedido se detuvo al enviarlo: 422 overdue_blocked (el cliente tiene facturas vencidas y su compañía, o su excepción, está en BLOCK).
// Se muestra el mensaje EXACTO del servidor (ya traducido) y:
//  - con orders.overdue_override (`canAuthorize`): «Autorizar y solicitar», con un paso de confirmación, que reenvía con overrideOverdue = true;
//  - sin el permiso: solo el mensaje claro. PUNTO DE EXTENSIÓN del Lote 258: `requestSlot` se pinta en ese mismo lugar («Pedir autorización» con su nota, o «Ya hay
//    una solicitud pendiente») y REEMPLAZA el texto de «hace falta la autorización» (el slot trae su propia explicación).
//  - Lote 258: `promiseNote` = la promesa de pago vigente del cliente que no alcanza para este pedido (para todos, debajo del mensaje).
// Con WARN no se llega aquí: el pedido sale y la pantalla final lo dice.
export default function OverdueBlockedNotice({ visible, block, number, canAuthorize, busy, error, onCancel, onAuthorize, requestSlot, promiseNote }: {
  visible: boolean;
  block: OverdueBlock | null;
  /** Número del borrador (OV-#####) para la confirmación. */
  number: string;
  /** La persona tiene orders.overdue_override y aún no autorizó en este envío (overdueBlockedAction = AUTHORIZE). */
  canAuthorize: boolean;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  /** Reenviar con overrideOverdue = true (la reautenticación de este envío ya se verificó). */
  onAuthorize: () => void;
  /** Lote 258: lo que se ofrece a quien NO puede autorizar (p. ej. «Pedir autorización»). Sin él, solo el mensaje. */
  requestSlot?: ReactNode;
  /** Lote 258: «El cliente tiene una promesa de pago vigente hasta …» (ya traducido), o null. */
  promiseNote?: string | null;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const [confirming, setConfirming] = useState(false);
  const amount = block?.amount != null ? money(block.amount) : null;
  const message =
    block?.message ??
    (amount === null
      ? null
      : block?.oldestDays != null
        ? t('SALES_ORDER.OVERDUE.BLOCKED_FALLBACK', { amount, days: block.oldestDays })
        : t('SALES_ORDER.OVERDUE.BLOCKED_FALLBACK_NO_DAYS', { amount }));
  const close = () => {
    setConfirming(false);
    onCancel();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.card} testID="overdue-blocked">
          <View style={styles.head}>
            <MaterialIcons name="block" size={22} color={colors.danger} />
            <Text style={styles.title} accessibilityRole="header">{t('SALES_ORDER.OVERDUE.BLOCKED_TITLE')}</Text>
          </View>
          <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
            {message ? (
              <Text style={styles.message} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="overdue-blocked-message">{message}</Text>
            ) : null}
            {promiseNote ? <Text style={styles.promise} testID="overdue-promise">{promiseNote}</Text> : null}
            {confirming ? (
              <View style={styles.confirm} testID="overdue-confirm">
                <Text style={styles.confirmTitle} accessibilityRole="header">{t('SALES_ORDER.OVERDUE.CONFIRM_TITLE')}</Text>
                <Text style={styles.body}>{t('SALES_ORDER.OVERDUE.CONFIRM_BODY', { number, amount: amount ?? '' })}</Text>
              </View>
            ) : canAuthorize ? (
              <Help>{t('SALES_ORDER.OVERDUE.CAN_AUTHORIZE')}</Help>
            ) : requestSlot ? (
              <View style={styles.list}>{requestSlot}</View>
            ) : (
              <Text style={styles.body}>{t('SALES_ORDER.OVERDUE.NO_PERMISSION')}</Text>
            )}
          </ScrollView>
          {error ? <ErrorText>{error}</ErrorText> : null}
          {confirming ? (
            <View style={styles.actions}>
              <Button kind="outline" flex={1} label={t('COMMON.CANCEL')} onPress={() => setConfirming(false)} disabled={busy} />
              <Button kind="danger" flex={1.4} label={t('SALES_ORDER.OVERDUE.CONFIRM_YES')} onPress={onAuthorize} busy={busy} testID="overdue-confirm-yes" />
            </View>
          ) : (
            <View style={styles.actions}>
              <Button kind="outline" flex={1} label={t('SALES_ORDER.OVERDUE.BACK')} onPress={close} disabled={busy} testID="overdue-back" />
              {canAuthorize ? <Button flex={1.4} label={t('SALES_ORDER.OVERDUE.AUTHORIZE')} onPress={() => setConfirming(true)} disabled={busy} testID="overdue-authorize" /> : null}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop, justifyContent: 'center', padding: 16 },
  card: { backgroundColor: colors.background, borderRadius: 16, padding: 18, gap: 12, maxWidth: 520, width: '100%', alignSelf: 'center', maxHeight: '85%', borderTopWidth: 4, borderTopColor: colors.danger },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 18, fontWeight: '700', color: colors.text, flex: 1, minWidth: 0 },
  list: { gap: 10 },
  message: { fontSize: 15, fontWeight: '600', color: colors.danger },
  body: { fontSize: 14, color: colors.text },
  promise: { fontSize: 14, color: colors.warning, fontWeight: '600' },
  confirm: { borderWidth: 1, borderColor: colors.danger, borderRadius: 10, padding: 10, gap: 4, backgroundColor: colors.backgroundSecondary },
  confirmTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  actions: { flexDirection: 'row', gap: 10 },
});
