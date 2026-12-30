import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '@components/Text';
import ScreenHeader from '@components/ScreenHeader';
import CompanyChips from '@components/CompanyChips';
import { Badge, Button, Help, SumRow } from '@components/sales/ui';
import { PackLineMoney, PackSavingsRows } from '@components/sales/PackPriceInfo';
import { AuthChip, AuthPanel, authChipText } from '@components/sales/AuthStatus';
import { TermChip, TermPanel, termChipText } from '@components/sales/PaymentTermStatus';   // 2026-12-15: el cambio de término de pago
import { useAccess } from '@hooks/access';
import { useAuth } from '@hooks/AuthContext';
import { useDebounced } from '@hooks/useDebounced';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { fetchSalesOrder, listMyAuthRequests, listSalesOrders, withdrawAuthorization, type SalesAuthRequestItem, type SalesOrderRow } from '@services/salesApi';
import { MY_ORDER_STATUSES, ORDER_MEDIUMS, errorMessage, fullPacks, money, myOrders, orderBadges, orderSummary, toApiError, type MyOrderStatus } from '@utils/salesOrderRules';
import { latestByOrder, orderAuthView, rowOpens } from '@utils/authRequestRules';
import { latestTermByOrder, paymentTermView } from '@utils/paymentTermAuthRules';
import { loosenedChip } from '@utils/paymentOptionsRules';
import { submittedWith } from '@utils/submitAuthRules';
import OfflineBar from '@components/sales/OfflineBar';
import OrderPdfActions from '@components/sales/OrderPdfActions';
import PendingConfirmBlock from '@components/sales/PendingConfirmBlock';   // 2026-12-15 (requerimiento 9)
import { UnsentBanner } from '@components/sales/OfflineNotices';
import { useIsOnline } from '@hooks/useIsOnline';
import { useLocalOrders } from '@hooks/useSalesOffline';
import { OFFLINE_PERMISSION } from '@utils/offlineSalesRules';
import { syncCounts, unsentHint } from '@utils/salesSyncRules';
import { OwnDeleteDialog, OwnModifySheet, OwnNotice, OwnRowButtons } from '@components/sales/OwnOrderActions';
import { ownRowActions, type OwnDeleteAction } from '@utils/ownOrderRules';

// Lote 226 (P4 del pedido de vendedores) — PEDIDOS en la app del personal (Home → Pedidos, con sales.create): «Mis pedidos» (los que capturé yo, por estatus y
// con buscador por número, cliente o producto) y «Nuevo pedido». Un borrador se abre en el pedido donde se quedó; lo demás se mira en una hoja (líneas y totales).
// La lista es en vivo (sin señal no hay resultados). Ver la lista exige además sales.view (lo trae el rol Ventas).
// Lote 258: chip «Pendiente de autorización · Vence en N h» (la orden pendiente abre su detalle, no el pedido: no se edita; ahí se retira la solicitud), y en los
// borradores rechazados o vencidos el motivo o «Venció» (se siguen en el pedido). La caducidad y el motivo salen de GET /sales-orders/authorizations?mine=true.
// Al volver de «Pedir autorización» (params.requested = número) se ve «Solicitud enviada; le avisaremos cuando la autoricen».
// Lote 260: chip ámbar «Forma de pago más flexible» en la lista (paymentLoosened) y en el detalle, con el motivo (terms.paymentChangeNote).
// Lote 261: en el detalle, cómo se confirmó el envío (terms.submittedWithAuth): «Confirmado con contraseña», «con huella» o «con la verificación de la sesión».
// Lote 267: con sales.offline, arriba el estado de la descarga (de cuándo son los datos, «Actualizar datos»), el aviso «Tienes N pedidos sin enviar» y los pedidos
// guardados en el teléfono. Lote 268: la lista mínima se cambió por el acceso a «Pendientes de enviar» (estado, envío y resolución de cada pedido); el aviso dice
// qué falta (resolver, confirmar o esperar la señal) y lo abre. Con params.open se abre el detalle de una orden («Ver la orden» desde Pendientes).
export default function SalesOrders() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const router = useRouter();
  const access = useAccess();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ tenantId?: string; requested?: string; open?: string }>();
  const [sentNumber, setSentNumber] = useState<string | null>(typeof params.requested === 'string' && params.requested ? params.requested : null);
  const companies = useMemo(() => access.companiesWith('sales.create'), [access]);
  const [tenantId, setTenantId] = useState<number | null>(params.tenantId ? Number(params.tenantId) : null);
  const company = companies.find((c) => c.tenantId === tenantId) ?? companies[0] ?? null;
  const canList = !!company && (company.permissions ?? []).includes('sales.view');
  const [status, setStatus] = useState<MyOrderStatus>('');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 500);
  // Lote 268: desde «Pendientes de enviar» («Ver la orden») se abre directo el detalle de la orden enviada
  const [openId, setOpenId] = useState<string | null>(typeof params.open === 'string' && params.open ? params.open : null);
  const online = useIsOnline();
  const offlinePerm = !!company && (company.permissions ?? []).includes(OFFLINE_PERMISSION);
  const localOrders = useLocalOrders(offlinePerm ? user?.userId : null, company?.tenantId);
  const counts = syncCounts(localOrders.orders);
  const openPending = () => router.push({ pathname: '/(auth)/SalesPending', params: { tenantId: String(company?.tenantId ?? '') } });

  const list = useQuery({
    queryKey: ['my-sales-orders', company?.tenantId ?? 0, status, q],
    queryFn: () => listSalesOrders(company!.tenantId, status, q),
    enabled: canList,
    staleTime: 15_000,
  });
  // Lote 258: las solicitudes de autorización de la persona (caducidad, motivo del rechazo); si fallan, queda el chip de awaitingAuthorization
  const myAuth = useQuery({
    queryKey: ['my-sales-auth', company?.tenantId ?? 0],
    queryFn: () => listMyAuthRequests(company!.tenantId),
    enabled: canList,
    staleTime: 15_000,
  });
  // al volver del pedido, la lista se actualiza
  useFocusEffect(useCallback(() => { if (canList) { void list.refetch(); void myAuth.refetch(); } }, [canList])); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = useMemo(() => myOrders(list.data ?? [], user), [list.data, user]);
  const authByOrder = useMemo(() => latestByOrder(myAuth.data ?? []), [myAuth.data]);
  const termByOrder = useMemo(() => latestTermByOrder(myAuth.data ?? []), [myAuth.data]);   // 2026-12-15
  // «Vence en N h» se cuenta desde que llegaron los datos (se vuelven a pedir al volver a la pantalla y al jalar para actualizar)
  const now = myAuth.dataUpdatedAt || list.dataUpdatedAt;

  const edit = (publicId: string) => router.push({ pathname: '/(auth)/NewSalesOrder', params: { tenantId: String(company!.tenantId), order: publicId } });
  const open = (row: SalesOrderRow) => {
    if (rowOpens(row) === 'WIZARD') edit(row.publicId);
    else setOpenId(row.publicId);
  };
  // 2026-12-15 (requerimiento 10): cambiar y borrar mis pedidos mientras no se recolecten
  const qc = useQueryClient();
  const [ownDelete, setOwnDelete] = useState<{ publicId: string; number: string; action: OwnDeleteAction } | null>(null);
  const [ownModify, setOwnModify] = useState<string | null>(null);
  const [ownNotice, setOwnNotice] = useState<string | null>(null);
  const ownDone = (notice: string) => {
    setOwnDelete(null);
    setOwnModify(null);
    setOwnNotice(notice);
    void qc.invalidateQueries({ queryKey: ['my-sales-orders'] });
    void qc.invalidateQueries({ queryKey: ['sales-order'] });
    void qc.invalidateQueries({ queryKey: ['my-sales-auth'] });
  };

  const header = (
    <View style={styles.head}>
      {ownNotice ? <OwnNotice text={ownNotice} onClose={() => setOwnNotice(null)} /> : null}
      {canList && !online ? <Help>{t('SALES_OWN.OFFLINE')}</Help> : null}
      {sentNumber !== null ? (
        <View style={styles.sent} testID="auth-sent" accessibilityRole="alert" accessibilityLiveRegion="polite">
          <View style={styles.sentHead}>
            <MaterialIcons name="check-circle" size={20} color={colors.primary} />
            <Text style={styles.sentTitle}>{t('SALES_AUTH.SENT_TITLE')}</Text>
          </View>
          {sentNumber ? <Text style={styles.sentBody}>{t('SALES_AUTH.SENT_BODY', { number: sentNumber })}</Text> : null}
          <Button kind="outline" label={t('SALES_AUTH.SENT_OK')} onPress={() => setSentNumber(null)} />
        </View>
      ) : null}
      {offlinePerm && company ? <OfflineBar tenantId={company.tenantId} online={online} local={false} hasPermission /> : null}
      <UnsentBanner count={counts.unsent} hint={unsentHint(counts)} onPress={openPending} />
      <Button label={t('SALES_ORDER.NEW')} onPress={() => router.push({ pathname: '/(auth)/NewSalesOrder', params: { tenantId: String(company?.tenantId ?? '') } })} disabled={!company} testID="sales-new" />
      {offlinePerm && localOrders.orders.length > 0 ? (
        <Pressable style={styles.pendingLink} onPress={openPending} accessibilityRole="button" accessibilityLabel={t('SALES_SYNC.LINK', { count: counts.unsent })} testID="pending-link">
          <View style={styles.flex}>
            <Text style={styles.pendingTitle}>{t('SALES_SYNC.LINK', { count: counts.unsent })}</Text>
            <Text style={styles.sub}>{t('SALES_SYNC.LINK_HELP')}</Text>
          </View>
          <MaterialIcons name="chevron-right" size={24} color={colors.primary} />
        </Pressable>
      ) : null}
      {canList ? (
        <>
          <Text style={styles.title} accessibilityRole="header">{t('SALES_ORDER.MINE')}</Text>
          <View style={styles.statuses} accessibilityRole="tablist">
            {MY_ORDER_STATUSES.map((s) => {
              const on = s === status;
              return (
                <Pressable
                  key={s || 'ALL'}
                  onPress={() => setStatus(s)}
                  style={[styles.status, on ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.statusText, { color: on ? colors.primaryContrast : colors.text }]}>{t(`SALES_ORDER.STATUS.${s || 'ALL'}`)}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.searchWrap}>
            <MaterialIcons name="search" size={20} color={colors.muted} />
            <TextInput style={styles.search} value={text} onChangeText={setText} placeholder={t('SALES_ORDER.SEARCH')} accessibilityLabel={t('SALES_ORDER.SEARCH')} autoCapitalize="none" autoCorrect={false} returnKeyType="search" />
          </View>
          <Help>{t('SALES_ORDER.MINE_HELP')}</Help>
        </>
      ) : (
        <Help>{t('SALES_ORDER.NO_LIST')}</Help>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('SALES_ORDER.TITLE')} />
      {companies.length > 1 ? <CompanyChips companies={companies} activeId={company?.tenantId} onPick={setTenantId} /> : null}
      <FlatList
        data={canList ? mine : []}
        keyExtractor={(r) => r.publicId}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listBody}
        refreshControl={canList ? <RefreshControl refreshing={list.isRefetching} onRefresh={() => { void list.refetch(); void myAuth.refetch(); }} /> : undefined}
        ListEmptyComponent={
          !canList ? null : list.isPending ? (
            <ActivityIndicator color={colors.primary} />
          ) : list.isError ? (
            <Text style={styles.empty}>{t(offlinePerm ? 'SALES_OFFLINE.LIST_NEEDS_SIGNAL' : 'SALES_ORDER.NO_SIGNAL')}</Text>
          ) : (
            <Text style={styles.empty}>{t('SALES_ORDER.NONE')}</Text>
          )
        }
        renderItem={({ item }) => {
          const authView = orderAuthView(item, now, authByOrder.get(item.publicId));
          const termView = paymentTermView(item, now, termByOrder.get(item.publicId));   // 2026-12-15
          const opens = rowOpens(item);
          const loosened = loosenedChip(item);
          const badges = orderBadges(item);
          const ownActions = ownRowActions(item);
          return (
          <Pressable
            style={[styles.row, authView?.status === 'PENDING' ? { borderColor: colors.warning } : null]}
            onPress={() => open(item)}
            accessibilityRole="button"
            accessibilityLabel={[item.number, item.clientName ?? '', item.statusLabel ?? item.status, money(item.total), loosened ? t('SALES_ORDER.BADGE.LOOSENED') : '', authView ? authChipText(t, authView) : '', termView ? termChipText(t, termView) : ''].filter(Boolean).join(', ')}
            testID={`sales-row-${item.number}`}
          >
            <View style={styles.rowTop}>
              <Text style={styles.number}>{item.number}</Text>
              <Text style={styles.statusLabel}>{item.statusLabel ?? item.status}</Text>
            </View>
            <Text style={styles.client}>{item.clientName ?? ''}</Text>
            <Text style={styles.sub}>{[item.requestedDate ?? '', t('SALES_ORDER.LINES', { n: item.lineCount ?? 0 }), money(item.total)].filter(Boolean).join(' · ')}</Text>
            {badges.length > 0 || loosened ? (
              <View style={styles.badges}>
                {badges.map((b) => <Badge key={b} tone={b === 'URGENT' || b === 'AWAITING' ? 'warn' : b === 'PENDING_CONFIRM' ? 'caution' : 'info'} label={t(`SALES_ORDER.BADGE.${b}`)} testID={b === 'PENDING_CONFIRM' ? `pending-chip-${item.number}` : undefined} />)}
                {loosened ? <Badge tone="caution" label={t('SALES_ORDER.BADGE.LOOSENED')} testID={`loosened-chip-${item.number}`} /> : null}
              </View>
            ) : null}
            {authView ? <AuthChip view={authView} /> : null}
            {termView ? <TermChip view={termView} /> : null}
            {authView?.status === 'REJECTED' ? (
              <Text style={styles.authNote} numberOfLines={3}>{authView.reason ? t('SALES_AUTH.REJECTED_REASON', { reason: authView.reason }) : t('SALES_AUTH.REJECTED_NO_REASON')}</Text>
            ) : null}
            {authView?.status === 'EXPIRED' ? <Text style={styles.authNote}>{t('SALES_AUTH.EXPIRED_TEXT')}</Text> : null}
            {authView?.status === 'PENDING' ? (
              <Text style={styles.continue}>{t('SALES_AUTH.VIEW_REQUEST')}</Text>
            ) : opens === 'WIZARD' ? (
              <Text style={styles.continue}>{t('SALES_ORDER.CONTINUE')}</Text>
            ) : null}
            <OwnRowButtons
              actions={ownActions}
              online={online}
              number={item.number}
              onEdit={() => (ownActions.edit === 'MODIFY' ? setOwnModify(item.publicId) : edit(item.publicId))}
              onDelete={() => ownActions.del && setOwnDelete({ publicId: item.publicId, number: item.number, action: ownActions.del })}
            />
          </Pressable>
          );
        }}
      />
      {company && openId ? (
        <OrderSheet
          tenantId={company.tenantId}
          publicId={openId}
          authReq={authByOrder.get(openId) ?? null}
          termReq={termByOrder.get(openId) ?? null}
          onClose={() => setOpenId(null)}
          onEdit={(id) => { setOpenId(null); edit(id); }}
        />
      ) : null}
      {company && ownDelete ? (
        <OwnDeleteDialog tenantId={company.tenantId} publicId={ownDelete.publicId} number={ownDelete.number} action={ownDelete.action} onClose={() => setOwnDelete(null)} onDone={ownDone} />
      ) : null}
      {company && ownModify ? <OwnModifySheet tenantId={company.tenantId} publicId={ownModify} onClose={() => setOwnModify(null)} onDone={ownDone} /> : null}
    </SafeAreaView>
  );
}

/**
 * Una orden ya enviada, para mirarla: estatus, distintivos, líneas y totales (cambiarla se hace en la web). Lote 258: también la orden que espera autorización
 * (borrador que no se edita): el chip con «Vence en N h», por qué no se edita, la nota y «Retirar solicitud» (con confirmación); al retirarla, «Editar pedido».
 */
function OrderSheet({ tenantId, publicId, authReq, termReq, onClose, onEdit }: {
  tenantId: number;
  publicId: string;
  authReq: SalesAuthRequestItem | null;
  /** 2026-12-15: la solicitud del cambio de término de la lista (la de la orden manda). */
  termReq?: SalesAuthRequestItem | null;
  onClose: () => void;
  onEdit: (publicId: string) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const qc = useQueryClient();
  const order = useQuery({ queryKey: ['sales-order', tenantId, publicId], queryFn: () => fetchSalesOrder(tenantId, publicId) });
  const o = order.data;
  const sum = orderSummary(o);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawErr, setWithdrawErr] = useState<string | null>(null);
  const [withdrawn, setWithdrawn] = useState(false);
  // la solicitud de la orden manda sobre la de la lista si es más nueva (la orden se acaba de leer)
  const authView = o ? orderAuthView(o, order.dataUpdatedAt, o.authorization ?? authReq) : null;
  const pendingReq = authView?.status === 'PENDING' && authReq && (authReq.status ?? '').toUpperCase() === 'PENDING' ? authReq : null;
  const shownView = authView?.status === 'PENDING' && pendingReq ? { ...authView, canWithdraw: pendingReq.canWithdraw ?? authView.canWithdraw } : authView;
  const termView = o ? paymentTermView(o, order.dataUpdatedAt, termReq) : null;   // 2026-12-15

  const withdraw = async () => {
    setWithdrawing(true);
    setWithdrawErr(null);
    try {
      await withdrawAuthorization(tenantId, publicId);
      setWithdrawn(true);
      void qc.invalidateQueries({ queryKey: ['my-sales-orders'] });
      void qc.invalidateQueries({ queryKey: ['my-sales-auth'] });
      await order.refetch();
    } catch (e) {
      const api = toApiError(e);
      setWithdrawErr(api.network ? t('SALES_ORDER.NO_SIGNAL') : errorMessage(api) ?? t('SALES_ORDER.ERROR'));
    } finally {
      setWithdrawing(false);
    }
  };
  const canEdit = !!o && (o.status ?? '').toUpperCase() === 'DRAFT' && !o.awaitingAuthorization;
  const loosened = loosenedChip(o);
  // Lote 261: cómo se confirmó el envío (contraseña, huella o la verificación de la sesión); las órdenes de antes o las de la web sin dato no dicen nada
  const confirmedWith = submittedWith(o?.terms?.submittedWithAuth);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.sheetBody}>
          {order.isPending ? <ActivityIndicator color={colors.primary} /> : order.isError || !o ? <Text style={styles.empty}>{t('SALES_ORDER.NO_SIGNAL')}</Text> : (
            <>
              <Text style={styles.sheetTitle} accessibilityRole="header">{o.number}</Text>
              <Text style={styles.client}>{o.clientName}</Text>
              <Text style={styles.statusLabel}>{o.statusLabel ?? o.status}</Text>
              {confirmedWith ? <Text style={styles.confirmedWith} testID="submitted-with">{t(`SALES_ORDER.SUBMITTED_WITH.${confirmedWith}`)}</Text> : null}
              {withdrawn ? <Text style={styles.okText} accessibilityRole="alert" testID="auth-withdrawn">{t('SALES_AUTH.WITHDRAWN')}</Text> : null}
              {shownView ? <AuthPanel view={shownView} number={o.number} busy={withdrawing} error={withdrawErr} onWithdraw={() => void withdraw()} /> : null}
              {termView ? <TermPanel view={termView} /> : null}
              <View style={styles.badges}>
                {o.terms?.isUrgent ? <Badge tone="warn" label={t('SALES_ORDER.BADGE.URGENT')} /> : null}
                {o.terms?.awaitingClientApproval ? <Badge tone="warn" label={t('SALES_ORDER.BADGE.AWAITING')} /> : null}
                {o.terms?.isConsignment ? <Badge label={t('SALES_ORDER.BADGE.CONSIGNMENT')} /> : null}
                {(o.terms?.deliveryMode ?? '').toUpperCase() === 'PICKUP' ? <Badge label={t('SALES_ORDER.BADGE.PICKUP')} /> : null}
                {loosened ? <Badge tone="caution" label={t('SALES_ORDER.BADGE.LOOSENED')} testID="loosened-chip-detail" /> : null}
                {o.hasPendingConfirm ? <Badge tone="caution" label={t('SALES_ORDER.BADGE.PENDING_CONFIRM')} /> : null}
              </View>
              {o.terms?.paymentMethodLabel ? <SumRow label={t('SALES_ORDER.CLIENT.PAYMENT')} value={[o.terms.paymentMethodLabel, o.terms.paymentTermLabel].filter(Boolean).join(' · ')} /> : null}
              {loosened?.note ? (
                <View style={[styles.loosenedBox, { borderColor: colors.warning }]} testID="loosened-note">
                  <Text style={styles.loosenedNote}>{t('SALES_ORDER.PAYMENT_OPTIONS.CHIP_NOTE', { note: loosened.note })}</Text>
                </View>
              ) : null}
              {o.consigneeName ? <SumRow label={t('SALES_ORDER.DELIVERY.WHERE')} value={o.consigneeName} /> : null}
              {/* 2026-12-15: por qué medio se recibió el pedido */}
              {o.terms?.orderMedium ? (
                <SumRow
                  label={t('SALES_ORDER.DELIVERY.ORDER_MEDIUM')}
                  value={(ORDER_MEDIUMS as readonly string[]).includes(o.terms.orderMedium) ? t(`SALES_ORDER.ORDER_MEDIUM.${o.terms.orderMedium}`) : o.terms.orderMediumLabel ?? o.terms.orderMedium}
                />
              ) : null}
              {(o.lines ?? []).filter((l) => !l.isRemoved && (l.qtyOrdered ?? 0) > 0).map((l) => (
                <View key={l.id ?? l.lineNo} style={styles.line}>
                  <View style={styles.flex}>
                    <Text style={styles.number}>{l.sku}</Text>
                    <Text style={styles.sub}>{l.productName}</Text>
                    {(l.qtyBackordered ?? 0) > 0 ? <Text style={styles.sub}>{t('SALES_ORDER.BACKORDERED', { n: l.qtyBackordered })}</Text> : null}
                  </View>
                  <Text style={styles.sub}>{`${l.qtyOrdered ?? 0} × ${money(l.unitPrice)}`}</Text>
                  {/* 2026-12-30 (parte 3): con descuento por paquete, importe, descuento y neto del renglón (lineSubtotal es el NETO) */}
                  <PackLineMoney
                    quantity={l.qtyOrdered ?? 0} unitPrice={l.unitPrice} amount={l.lineAmount ?? (l.lineSubtotal ?? 0) + (l.discountAmount ?? 0)} discount={l.discountAmount ?? 0}
                    net={l.lineSubtotal ?? 0} packs={fullPacks(l.qtyOrdered ?? 0, l.packPrice != null ? l.packQty : null)} testID={`order-pack-money-${l.sku}`}
                  />
                </View>
              ))}
              <View style={styles.sumBox}>
                {sum.discount > 0 ? <PackSavingsRows subtotal={sum.subtotal} discount={sum.discount} /> : null}
                <SumRow label={t('SALES_ORDER.SUMMARY.SUBTOTAL')} value={money(sum.subtotal)} />
                <SumRow label={t('SALES_ORDER.SUMMARY.TAX')} value={money(sum.tax)} />
                <SumRow label={t('SALES_ORDER.SUMMARY.SHIPPING')} value={sum.shipping > 0 ? money(sum.shipping) : t('SALES_ORDER.SUMMARY.NO_SHIPPING')} note={sum.reasonLabel ? t('SALES_ORDER.SUMMARY.WHY', { reason: sum.reasonLabel }) : null} />
                <SumRow label={t('SALES_ORDER.SUMMARY.TOTAL')} value={money(sum.total)} strong />
                {sum.pendingConfirm > 0 ? <SumRow label={t('SALES_PENDING.SUMMARY')} value={money(sum.pendingConfirm)} /> : null}
              </View>
              {/* requerimiento 9: lo que el cliente todavía tiene que confirmar, con «Confirmar» y «Descartar» (esta pantalla ya exige sales.create) */}
              <PendingConfirmBlock
                tenantId={tenantId}
                order={o}
                canAct
                onChanged={() => {
                  void qc.invalidateQueries({ queryKey: ['my-sales-orders'] });
                  void order.refetch();
                }}
              />
            </>
          )}
        </ScrollView>
        <View style={styles.sheetFoot}>
          {/* 2026-12-15 (requerimiento 13): el PDF de la orden para el cliente */}
          {o ? <OrderPdfActions tenantId={tenantId} publicId={publicId} number={o.number} /> : null}
          {canEdit ?<Button label={t('SALES_AUTH.EDIT')} onPress={() => onEdit(publicId)} testID="auth-edit" /> : null}
          <Button kind={canEdit ? 'outline' : 'primary'} label={t('SALES_ORDER.CLOSE')} onPress={onClose} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  head: { gap: 10, paddingBottom: 6 },
  title: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: 6 },
  statuses: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  status: { borderWidth: 1, borderColor: colors.gray, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, minHeight: 34, justifyContent: 'center' },
  statusText: { fontSize: 13, fontWeight: '600' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.gray, borderRadius: 12, paddingHorizontal: 12, minHeight: 46 },
  search: { flex: 1, fontSize: 16, paddingVertical: 8 },
  listBody: { paddingHorizontal: 20, paddingBottom: 24, gap: 10 },
  empty: { textAlign: 'center', marginTop: 16, color: colors.muted },
  row: { borderWidth: 1, borderColor: colors.gray, borderRadius: 13, padding: 14, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  number: { fontWeight: '700', fontSize: 15, color: colors.text },
  statusLabel: { fontWeight: '700', fontSize: 12, color: colors.primary },
  client: { fontWeight: '600', fontSize: 14, color: colors.text },
  sub: { fontSize: 12, color: colors.muted },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  continue: { fontSize: 13, fontWeight: '600', color: colors.primary, marginTop: 2 },
  sheetBody: { padding: 20, gap: 10 },
  sheetTitle: { fontSize: 22, fontWeight: '700', color: colors.text },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: colors.gray, paddingVertical: 8 },
  sumBox: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, backgroundColor: colors.backgroundSecondary, marginTop: 6 },
  sheetFoot: { padding: 16, gap: 10, borderTopWidth: 1, borderTopColor: colors.gray },
  authNote: { fontSize: 13, color: colors.text },
  okText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  loosenedBox: { borderWidth: 1, borderRadius: 10, padding: 10, backgroundColor: colors.backgroundSecondary },
  loosenedNote: { fontSize: 13, color: colors.text },
  confirmedWith: { fontSize: 13, color: colors.text },
  sent: { borderWidth: 1, borderColor: colors.primary, borderRadius: 12, padding: 12, gap: 8, backgroundColor: colors.backgroundSecondary },
  sentHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  sentTitle: { fontSize: 15, fontWeight: '700', color: colors.text, flex: 1, minWidth: 0 },
  sentBody: { fontSize: 13, color: colors.text },
  pendingLink: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.primary, borderRadius: 12, padding: 12, backgroundColor: colors.backgroundSecondary },
  pendingTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
});
