import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { fetchClientConsignees, fetchSalesOrder } from '@services/salesApi';
import { changeOwnOrder, deleteOwnOrder, fetchOwnOptions } from '@services/salesOwnApi';
import { errorMessage, money, packIssue, toApiError } from '@utils/salesOrderRules';
import {
  OWN_CHANNELS, deleteConfirmKeys, deleteDoneKey, ownChangeBody, ownFormFrom, ownIssues, ownLineMoney, ownLinesDiscount, ownLinesTotal, ownOutcome, parseQty, stepOwnQty,
  type OwnDeleteAction, type OwnEditForm, type OwnRowActions,
} from '@utils/ownOrderRules';
import PackQtyFields from './PackQtyFields';
import { Button, Choice, ChoiceChip, ErrorText, Field, Help, SectionTitle, SumRow } from './ui';
import { PackLineMoney, PackOfferHint, PackSavingsRows } from './PackPriceInfo';

// 2026-12-15 (requerimiento 10 del plan de ventas y rutas + pendiente del 2026-12-11) — «Mis pedidos»: Editar / Cambiar y Borrar en cada pedido propio mientras no
// se haya recolectado. Borrar pide confirmación con lo que va a pasar (borrador: se descarta; solicitado: se cancela y se libera el inventario). Cambiar una
// orden solicitada abre una hoja con las cantidades (de paquete en paquete si se vende solo por paquete), quitar productos, la entrega, quién lo pidió en el
// cliente, cómo y el motivo (POST own-changes: una modificación del Lote 249 registrada por su dueño). Sin señal los botones se apagan (no hay cola nueva).

/** Los botones de una fila de «Mis pedidos», o por qué no hay (ya se recolectó). */
export function OwnRowButtons({ actions, online, number, onEdit, onDelete }: {
  actions: OwnRowActions;
  online: boolean;
  number: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  if (actions.locked === 'CANCELLED') return null;
  if (actions.locked === 'COLLECTED') {
    return (
      <View style={styles.lockedRow} testID={`own-locked-${number}`}>
        <Text style={styles.lockedText}>{t('SALES_OWN.LOCKED_COLLECTED')}</Text>
      </View>
    );
  }
  return (
    <View style={styles.rowButtons}>
      {actions.pendingChange ? <Text style={styles.note}>{t('SALES_OWN.PENDING_CHANGE')}</Text> : null}
      <View style={styles.buttonsLine}>
        {actions.edit ? (
          <SmallButton label={t(actions.edit === 'MODIFY' ? 'SALES_OWN.CHANGE' : 'SALES_OWN.EDIT')} icon="edit" onPress={onEdit} disabled={!online} testID={`own-edit-${number}`} />
        ) : null}
        {actions.del ? <SmallButton label={t('SALES_OWN.DELETE')} icon="delete-outline" danger onPress={onDelete} disabled={!online} testID={`own-delete-${number}`} /> : null}
      </View>
    </View>
  );
}

function SmallButton({ label, icon, onPress, disabled, danger, testID }: {
  label: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  testID?: string;
}) {
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const color = danger ? colors.danger : colors.primary;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={[styles.small, { borderColor: color }, disabled ? styles.disabled : null]}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={label}
    >
      <MaterialIcons name={icon} size={18} color={color} />
      <Text style={[styles.smallText, { color }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** El aviso de arriba de la lista después de borrar o cambiar (se cierra con «Entendido»). */
export function OwnNotice({ text, onClose }: { text: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  return (
    <View style={styles.notice} testID="own-notice" accessibilityRole="alert" accessibilityLiveRegion="polite">
      <View style={styles.noticeHead}>
        <MaterialIcons name="check-circle" size={20} color={colors.primary} />
        <Text style={styles.noticeText}>{text}</Text>
      </View>
      <Button kind="outline" label={t('SALES_AUTH.SENT_OK')} onPress={onClose} />
    </View>
  );
}

/** «¿Borrar …?» con lo que va a pasar; al confirmar, POST own-delete. onDone recibe el texto del aviso. */
export function OwnDeleteDialog({ tenantId, publicId, number, action, onClose, onDone }: {
  tenantId: number;
  publicId: string;
  number: string;
  action: OwnDeleteAction;
  onClose: () => void;
  onDone: (notice: string) => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keys = deleteConfirmKeys(action);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await deleteOwnOrder(tenantId, publicId);
      onDone(t(deleteDoneKey(r?.result), { number }));
    } catch (e) {
      const api = toApiError(e);
      setError(api.network ? t('SALES_OWN.OFFLINE') : errorMessage(api) ?? t('SALES_OWN.ERROR'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.dialog} testID="own-delete-dialog" accessibilityViewIsModal>
          <Text style={styles.dialogTitle} accessibilityRole="header">{t(keys.title, { number })}</Text>
          <Text style={styles.dialogBody}>{t(keys.body)}</Text>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button kind="danger" label={t(keys.yes)} onPress={() => void confirm()} busy={busy} testID="own-delete-yes" />
          <Button kind="outline" label={t('SALES_OWN.CONFIRM.NO')} onPress={onClose} disabled={busy} testID="own-delete-no" />
        </View>
      </View>
    </Modal>
  );
}

/** La hoja «Cambiar el pedido»: cantidades, quitar, entrega, quién, cómo y el motivo. onDone recibe el texto del aviso. */
export function OwnModifySheet({ tenantId, publicId, onClose, onDone }: {
  tenantId: number;
  publicId: string;
  onClose: () => void;
  onDone: (notice: string) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const options = useQuery({ queryKey: ['own-options', tenantId, publicId], queryFn: () => fetchOwnOptions(tenantId, publicId), staleTime: 0 });
  const order = useQuery({ queryKey: ['sales-order', tenantId, publicId], queryFn: () => fetchSalesOrder(tenantId, publicId) });
  const clientId = order.data?.clientPublicId ?? null;
  // los consignatarios exigen locations.read: si no se pueden leer queda el de la orden y «Recogido»
  const consignees = useQuery({
    queryKey: ['own-consignees', tenantId, clientId],
    queryFn: () => fetchClientConsignees(tenantId, clientId!).catch(() => []),
    enabled: !!clientId,
    staleTime: 60_000,
  });
  const [form, setForm] = useState<OwnEditForm | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shortage, setShortage] = useState(false);

  useEffect(() => {
    if (!form && options.data && order.data) {
      setForm(ownFormFrom(options.data.lines ?? [], { deliveryMode: order.data.terms?.deliveryMode, consigneePublicId: order.data.consigneePublicId }, options.data.authorizedByName));
    }
  }, [form, options.data, order.data]);

  const places = useMemo(() => {
    const list = [...(consignees.data ?? [])];
    const current = order.data?.consigneePublicId;
    if (current && !list.some((c) => c.publicId === current)) list.unshift({ publicId: current, name: order.data?.consigneeName ?? '', address: '' });
    return list;
  }, [consignees.data, order.data]);

  const issues = form ? ownIssues(form) : [];
  const blocked = options.data && options.data.modifyAction !== 'MODIFY';
  const number = options.data?.number ?? order.data?.number ?? '';

  const patchLine = (lineId: number, patch: Partial<OwnEditForm['lines'][number]>) =>
    setForm((f) => (f ? { ...f, lines: f.lines.map((l) => (l.lineId === lineId ? { ...l, ...patch } : l)) } : f));

  const save = async (allowBackorder = false) => {
    if (!form) return;
    setTried(true);
    if (ownIssues(form).length > 0) return;
    setBusy(true);
    setError(null);
    setShortage(false);
    try {
      const r = await changeOwnOrder(tenantId, publicId, ownChangeBody(form, { rowVersion: options.data?.rowVersion, allowBackorder }));
      onDone(t(r?.item?.isPending ? 'SALES_OWN.CHANGE_PENDING' : 'SALES_OWN.CHANGE_DONE', { number }));
    } catch (e) {
      const api = toApiError(e);
      const kind = ownOutcome(api);
      if (kind === 'shortage') setShortage(true);
      setError(kind === 'network' ? t('SALES_OWN.OFFLINE') : errorMessage(api) ?? t('SALES_OWN.ERROR'));
    } finally {
      setBusy(false);
    }
  };

  const loading = options.isPending || order.isPending;
  const failed = options.isError || order.isError;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          <Text style={styles.sheetTitle} accessibilityRole="header">{t('SALES_OWN.SHEET.TITLE', { number })}</Text>
          {order.data?.clientName ? <Text style={styles.client}>{order.data.clientName}</Text> : null}
          {loading ? <ActivityIndicator color={colors.primary} /> : failed ? (
            <ErrorText>{(() => { const api = toApiError(options.error ?? order.error); return api.network ? t('SALES_OWN.OFFLINE') : errorMessage(api) ?? t('SALES_OWN.ERROR'); })()}</ErrorText>
          ) : blocked ? (
            <View style={styles.blockedBox} testID="own-blocked">
              <Text style={styles.blockedTitle}>{t('SALES_OWN.SHEET.BLOCKED')}</Text>
              {options.data?.modifyBlockedReason ? <Text style={styles.dialogBody}>{options.data.modifyBlockedReason}</Text> : null}
            </View>
          ) : form ? (
            <>
              <Help>{t('SALES_OWN.SHEET.HELP')}</Help>
              <SectionTitle>{t('SALES_OWN.SHEET.LINES')}</SectionTitle>
              {form.lines.map((l) => {
                const q = parseQty(l.quantity) ?? 0;
                const m = ownLineMoney(l);   // 2026-12-30 (parte 3): importe, descuento por paquete y neto con la cantidad que se está escribiendo
                return (
                  <View key={l.lineId} style={[styles.line, l.removed ? styles.lineRemoved : null]} testID={`own-line-${l.sku}`}>
                    <View style={styles.lineInfo}>
                      <Text style={[styles.sku, l.removed ? styles.struck : null]}>{l.sku}</Text>
                      <Text style={styles.sub} numberOfLines={2}>{l.name}</Text>
                      {l.packQty ? <Text style={styles.sub}>{t('SALES_OWN.SHEET.PACK', { n: l.packQty })}</Text> : null}
                      {l.removed ? null : <PackOfferHint pack={l.offerPackQty !== null && l.offerPackPrice !== null ? { qty: l.offerPackQty, price: l.offerPackPrice } : null} unitPrice={l.unitPrice} />}
                      {l.removed ? <Text style={styles.removedText}>{t('SALES_OWN.SHEET.REMOVED')}</Text> : <Text style={styles.sub}>{money(m.net)}</Text>}
                    </View>
                    <View style={styles.lineControls}>
                    {l.removed ? <View /> : l.packQty ? (
                      // 2026-12-30 (V14): se vende solo por paquete → Paquetes y Unidades amarradas; el − no baja de un paquete (quitar es «Quitar»)
                      <View style={styles.packBox}>
                        <PackQtyFields sku={l.sku} name={l.sku} pack={l.packQty} units={l.quantity} testID={`own-pack-${l.sku}`}
                          onUnits={(text) => patchLine(l.lineId, { quantity: text })}
                          onStep={(d) => patchLine(l.lineId, { quantity: String(stepOwnQty(q, l.packQty, d)) })} />
                        {packIssue(l.quantity, l.packQty) !== null ? <ErrorText>{t('SALES_OWN.ISSUE.pack')}</ErrorText> : null}
                      </View>
                    ) : (
                      <View style={styles.qtyRow}>
                        <StepButton icon="remove" label={t('SALES_OWN.SHEET.LESS', { sku: l.sku })} onPress={() => patchLine(l.lineId, { quantity: String(stepOwnQty(q, l.packQty, -1)) })} />
                        <TextInput style={styles.qty} value={l.quantity} onChangeText={(text) => patchLine(l.lineId, { quantity: text })} keyboardType="decimal-pad"
                          accessibilityLabel={t('SALES_OWN.SHEET.QTY', { sku: l.sku })} testID={`own-qty-${l.sku}`} />
                        <StepButton icon="add" label={t('SALES_OWN.SHEET.MORE', { sku: l.sku })} onPress={() => patchLine(l.lineId, { quantity: String(stepOwnQty(q, l.packQty, 1)) })} />
                      </View>
                    )}
                    <Pressable onPress={() => patchLine(l.lineId, { removed: !l.removed })} style={styles.linkBtn} accessibilityRole="button"
                      accessibilityLabel={`${t(l.removed ? 'SALES_OWN.SHEET.RESTORE' : 'SALES_OWN.SHEET.REMOVE')} ${l.sku}`}>
                      <Text style={[styles.linkText, { color: l.removed ? colors.primary : colors.danger }]}>{t(l.removed ? 'SALES_OWN.SHEET.RESTORE' : 'SALES_OWN.SHEET.REMOVE')}</Text>
                    </Pressable>
                    </View>
                    {l.removed ? null : <PackLineMoney quantity={q} unitPrice={l.unitPrice} amount={m.amount} discount={m.discount} net={m.net} packs={m.packs} testID={`own-pack-money-${l.sku}`} />}
                  </View>
                );
              })}
              {ownLinesDiscount(form) > 0 ? <PackSavingsRows subtotal={ownLinesTotal(form)} discount={ownLinesDiscount(form)} /> : null}
              <SumRow label={t('SALES_OWN.SHEET.LINES_TOTAL')} value={money(ownLinesTotal(form))} />

              <SectionTitle>{t('SALES_OWN.SHEET.DELIVERY')}</SectionTitle>
              <Choice label={t('SALES_OWN.SHEET.PICKUP')} selected={form.delivery.mode === 'PICKUP'} onPress={() => setForm({ ...form, delivery: { mode: 'PICKUP', consigneePublicId: null } })} />
              {places.map((c) => (
                <Choice key={c.publicId} label={c.name} help={c.address || null} selected={form.delivery.mode === 'DELIVERY' && form.delivery.consigneePublicId === c.publicId}
                  onPress={() => setForm({ ...form, delivery: { mode: 'DELIVERY', consigneePublicId: c.publicId } })} />
              ))}

              <Field label={t('SALES_OWN.SHEET.WHO')} required value={form.who} onChangeText={(who) => setForm({ ...form, who })} maxLength={150}
                error={tried && issues.includes('who') ? t('SALES_OWN.ISSUE.who') : null} testID="own-who" />
              <Text style={styles.label}>{t('SALES_OWN.SHEET.HOW')}</Text>
              <View style={styles.chips}>
                {OWN_CHANNELS.map((c) => <ChoiceChip key={c} label={t(`SALES_OWN.CHANNEL.${c}`)} selected={form.channel === c} onPress={() => setForm({ ...form, channel: c })} />)}
              </View>
              <Field label={t('SALES_OWN.SHEET.REASON')} required value={form.reason} onChangeText={(reason) => setForm({ ...form, reason })} multiline maxLength={500}
                help={t('SALES_OWN.SHEET.REASON_HELP')} error={tried && issues.includes('reason') ? t('SALES_OWN.ISSUE.reason') : null} testID="own-reason" />
              {tried ? issues.filter((i) => i !== 'who' && i !== 'reason').map((i) => <ErrorText key={i}>{t(`SALES_OWN.ISSUE.${i}`)}</ErrorText>) : null}
              {error ? <ErrorText>{error}</ErrorText> : null}
              {shortage ? <Button kind="outline" label={t('SALES_OWN.SHEET.BACKORDER')} onPress={() => void save(true)} busy={busy} testID="own-backorder" /> : null}
            </>
          ) : null}
        </ScrollView>
        <View style={styles.sheetFoot}>
          {form && !blocked && !failed ? <Button label={t('SALES_OWN.SHEET.SAVE')} onPress={() => void save(false)} busy={busy} testID="own-save" /> : null}
          <Button kind="outline" label={t(form && !blocked && !failed ? 'SALES_OWN.SHEET.CANCEL' : 'SALES_OWN.SHEET.CLOSE')} onPress={onClose} disabled={busy} testID="own-close" />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function StepButton({ icon, label, onPress }: { icon: 'add' | 'remove'; label: string; onPress: () => void }) {
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={styles.step} accessibilityRole="button" accessibilityLabel={label}>
      <MaterialIcons name={icon} size={22} color={colors.primary} />
    </Pressable>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  rowButtons: { gap: 6, marginTop: 6 },
  buttonsLine: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  small: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 6, minHeight: 36 },
  smallText: { fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  note: { fontSize: 12, color: colors.text },
  lockedRow: { marginTop: 4, borderTopWidth: 1, borderTopColor: colors.gray, paddingTop: 6 },
  lockedText: { fontSize: 12, color: colors.muted },
  notice: { borderWidth: 1, borderColor: colors.primary, borderRadius: 12, padding: 12, gap: 8, backgroundColor: colors.backgroundSecondary },
  noticeHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  noticeText: { fontSize: 14, fontWeight: '600', color: colors.text, flex: 1, minWidth: 0 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  dialog: { width: '100%', maxWidth: 440, borderRadius: 16, padding: 18, gap: 12, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.gray },
  dialogTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  dialogBody: { fontSize: 14, color: colors.text, lineHeight: 20 },
  sheetBody: { padding: 20, gap: 10 },
  sheetTitle: { fontSize: 22, fontWeight: '700', color: colors.text },
  client: { fontWeight: '600', fontSize: 14, color: colors.text },
  sheetFoot: { padding: 16, gap: 10, borderTopWidth: 1, borderTopColor: colors.gray },
  blockedBox: { borderWidth: 1, borderColor: colors.warning, borderRadius: 12, padding: 12, gap: 6, backgroundColor: colors.backgroundSecondary },
  blockedTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  line: { gap: 8, borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 10 },
  lineInfo: { gap: 2 },
  lineControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  packBox: { flexGrow: 1, flexBasis: 250, gap: 4 },
  lineRemoved: { backgroundColor: colors.backgroundSecondary },
  sku: { fontWeight: '700', fontSize: 15, color: colors.text },
  struck: { textDecorationLine: 'line-through' },
  sub: { fontSize: 12, color: colors.muted },
  removedText: { fontSize: 12, fontWeight: '700', color: colors.danger },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  step: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  qty: { width: 72, borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 8, fontSize: 16, textAlign: 'center' },
  linkBtn: { paddingVertical: 6, paddingHorizontal: 4, minHeight: 36, justifyContent: 'center' },
  linkText: { fontSize: 13, fontWeight: '700' },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
