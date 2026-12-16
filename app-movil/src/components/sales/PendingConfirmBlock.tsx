import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { confirmPending, discardPending, type SalesOrder, type SalesOrderLine } from '@services/salesApi';
import { confirmPendingBody, errorMessage, money, packNumber, parseNumber, pendingLines, pendingQtyIssue, pendingRouteKey, toApiError } from '@utils/salesOrderRules';
import { Button, Help } from './ui';

// 2026-12-15 (requerimiento 9, pedidos parciales) — en el detalle de «Mis pedidos»: lo que el cliente todavía tiene que confirmar (producto, cantidad e importe) con
// «Confirmar» (todo o una parte; «dejar en backorder lo que falte» si no alcanza) y «Descartar» (con motivo). El servidor decide si va en la misma orden o en una
// adición (ya recolectada) y revisa que sea el dueño del pedido. Sin conexión no se puede (la respuesta dice «Sin señal»).

type Action = { kind: 'CONFIRM' | 'DISCARD'; line: SalesOrderLine };

function ActionSheet({ tenantId, order, action, onClose, onDone }: { tenantId: number; order: SalesOrder; action: Action; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const pending = action.line.qtyPendingConfirm ?? 0;
  const confirming = action.kind === 'CONFIRM';
  const [qty, setQty] = useState(packNumber(pending));
  const [backorder, setBackorder] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    const issue = pendingQtyIssue(qty, pending);
    if (issue) return setError(t(`SALES_PENDING.${issue}`, { n: packNumber(pending) }));
    if (!confirming && reason.trim() === '') return setError(t('SALES_PENDING.REASON_REQUIRED'));
    setBusy(true);
    try {
      if (confirming) await confirmPending(tenantId, order.publicId, action.line.id!, confirmPendingBody(qty, pending, backorder));
      else {
        const q = parseNumber(qty);
        await discardPending(tenantId, order.publicId, action.line.id!, { ...(q !== null && q !== pending ? { quantity: q } : {}), reason: reason.trim() });
      }
      onDone();
    } catch (e) {
      const api = toApiError(e);
      setError(api.network ? t('SALES_ORDER.NO_SIGNAL') : errorMessage(api) ?? t('SALES_ORDER.ERROR'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet}>
        <View style={styles.sheetBody}>
          <Text style={styles.sheetTitle} accessibilityRole="header">{t(confirming ? 'SALES_PENDING.CONFIRM_TITLE' : 'SALES_PENDING.DISCARD_TITLE', { sku: action.line.sku ?? '' })}</Text>
          <Text style={styles.sub}>{action.line.productName ?? ''}</Text>
          {confirming ? <Help>{t(pendingRouteKey(order.pendingConfirmRoute))}</Help> : null}
          <Text style={styles.label}>{t(confirming ? 'SALES_PENDING.QTY_CONFIRM' : 'SALES_PENDING.QTY_DISCARD')}</Text>
          <TextInput style={styles.input} value={qty} onChangeText={(v) => setQty(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" accessibilityLabel={t(confirming ? 'SALES_PENDING.QTY_CONFIRM' : 'SALES_PENDING.QTY_DISCARD')} testID="pending-qty" />
          <Help>{t('SALES_PENDING.QTY_HELP', { n: packNumber(pending) })}</Help>
          {confirming && order.pendingConfirmRoute !== 'DRAFT_IN_PLACE' ? (
            <Pressable style={styles.check} onPress={() => setBackorder((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: backorder }} testID="pending-backorder">
              <View style={[styles.box, backorder ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}>{backorder ? <Text style={styles.tick}>✓</Text> : null}</View>
              <Text style={styles.checkText}>{t('SALES_PENDING.ALLOW_BACKORDER')}</Text>
            </Pressable>
          ) : null}
          {!confirming ? (
            <>
              <Text style={styles.label}>{t('SALES_PENDING.REASON')}</Text>
              <TextInput style={[styles.input, styles.area]} value={reason} onChangeText={setReason} maxLength={300} multiline accessibilityLabel={t('SALES_PENDING.REASON')} testID="pending-reason" />
            </>
          ) : null}
          {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}
        </View>
        <View style={styles.sheetFoot}>
          <Button kind={confirming ? 'primary' : 'danger'} label={t(confirming ? 'SALES_PENDING.CONFIRM' : 'SALES_PENDING.DISCARD')} onPress={() => void save()} busy={busy} testID="pending-save" />
          <Button kind="outline" label={t('SALES_ORDER.CLOSE')} onPress={onClose} disabled={busy} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

/** El bloque «Por confirmar» del detalle (nada si no hay). `canAct` = la persona puede confirmar o descartar (tiene sales.create o sales.modify). */
export default function PendingConfirmBlock({ tenantId, order, canAct, onChanged }: { tenantId: number; order: SalesOrder; canAct: boolean; onChanged: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const [action, setAction] = useState<Action | null>(null);
  const lines = pendingLines(order.lines);
  if (lines.length === 0) return null;
  const actionable = canAct && order.pendingConfirmRoute != null && order.pendingConfirmRoute !== 'BLOCKED';
  return (
    <View style={[styles.block, { borderColor: colors.warning }]} testID="pending-confirm">
      <Text style={styles.title} accessibilityRole="header">{t('SALES_PENDING.TITLE')}</Text>
      <Text style={styles.amount}>{t('SALES_PENDING.AMOUNT', { amount: money(order.pendingConfirmAmount) })}</Text>
      <Help>{t('SALES_PENDING.HELP')}</Help>
      {lines.map((l) => (
        <View key={l.id} style={styles.line}>
          <View style={styles.flex}>
            <Text style={styles.sku}>{l.sku}</Text>
            <Text style={styles.sub}>{l.productName}</Text>
            <Text style={styles.sub}>{`${t('SALES_PENDING.LINE_QTY', { n: packNumber(l.qtyPendingConfirm ?? 0) })} · ${money(l.pendingConfirmAmount)}`}</Text>
          </View>
          {actionable ? (
            <View style={styles.actions}>
              <Button label={t('SALES_PENDING.CONFIRM')} onPress={() => setAction({ kind: 'CONFIRM', line: l })} testID={`pending-confirm-${l.sku}`} />
              <Button kind="outline" label={t('SALES_PENDING.DISCARD')} onPress={() => setAction({ kind: 'DISCARD', line: l })} testID={`pending-discard-${l.sku}`} />
            </View>
          ) : null}
        </View>
      ))}
      {action ? <ActionSheet tenantId={tenantId} order={order} action={action} onClose={() => setAction(null)} onDone={() => (setAction(null), onChanged())} /> : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  block: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 6, backgroundColor: colors.backgroundSecondary },
  title: { fontSize: 16, fontWeight: '700', color: colors.text },
  amount: { fontSize: 14, fontWeight: '600', color: colors.text },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: colors.gray, paddingTop: 8 },
  flex: { flex: 1, minWidth: 150, gap: 2 },
  sku: { fontSize: 14, fontWeight: '700', color: colors.text },
  sub: { fontSize: 13, color: colors.muted },
  actions: { flexDirection: 'row', gap: 8 },
  sheet: { flex: 1, backgroundColor: colors.background },
  sheetBody: { padding: 20, gap: 8, flex: 1 },
  sheetTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  sheetFoot: { padding: 16, gap: 10, borderTopWidth: 1, borderTopColor: colors.gray },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginTop: 6 },
  input: { borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, fontSize: 16 },
  area: { minHeight: 80, textAlignVertical: 'top' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.gray, alignItems: 'center', justifyContent: 'center' },
  tick: { color: colors.background, fontWeight: '700' },
  checkText: { flex: 1, fontSize: 14, color: colors.text },
  err: { color: colors.danger, fontSize: 14 },
});
