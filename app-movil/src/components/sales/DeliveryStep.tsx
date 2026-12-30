import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import type { ClientForOrder, SalesOrder } from '@services/salesApi';
import { LIVE_SOURCE, type SalesSource } from '@services/salesSource';
import type { EstimatedTotals } from '@utils/offlineSalesRules';
import { addressLine, cartPendingSummary, money, ORDER_MEDIUMS, orderSummary, requiredDateValid, toggleOrderMedium, type DeliveryChoice, type WizardState } from '@utils/salesOrderRules';
import { lineStock, type StockInput } from '@utils/salesStockRules';
import { Text } from '@components/Text';
import DateField from '@components/DateField';
import { todayIso } from '@utils/dateField';
import StockInfo from './StockInfo';
import { Choice, ChoiceChip, Help, SectionTitle, SumRow, SwitchRow } from './ui';
import { PackSavingsRows } from './PackPriceInfo';

// Lote 226 — paso 3 del pedido en el teléfono: ENTREGA o RECOGIDO. Con entrega, a dónde (por omisión la dirección física del cliente; con locations.read se puede
// escoger otro consignatario del cliente). Resumen calculado por el servidor al guardar el borrador: subtotal, IVU, cargo de envío con su porqué y total.
// «En consignación» solo con esa forma de pago. Fecha requerida opcional (AAAA-MM-DD), escrita o escogida en el calendario (DateField, desde hoy).
// Lote 267: sin conexión (`estimate`) el resumen es el «Total estimado» (subtotal + IVU estimado) y «El envío se calcula al enviar» (D14); los consignatarios
// salen de lo descargado (propios del cliente y compartidos).
export default function DeliveryStep({ tenantId, state, onChange, onRecalc, client, saved, recalculating, canPickOther, stock, warehouseId, source = LIVE_SOURCE, estimate }: {
  /** Lote 267: de dónde salen los consignatarios. */
  source?: SalesSource;
  /** Lote 267: el total estimado sin conexión (null = el resumen del servidor). */
  estimate?: EstimatedTotals | null;
  /** Lote 235: lo disponible y el almacén de la orden, para avisar en el resumen qué líneas quedan en backorder. */
  stock?: StockInput | null;
  warehouseId?: string | null;
  tenantId: number;
  state: WizardState;
  onChange: (next: (s: WizardState) => WizardState) => void;
  /** Cambió la entrega o el consignatario: hay que volver a calcular el envío (guarda el borrador). */
  onRecalc: (patch: Partial<WizardState>) => void;
  client: ClientForOrder | undefined;
  saved: SalesOrder | null;
  recalculating: boolean;
  canPickOther: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const physical = client?.physicalAddress?.isActive === false ? null : client?.physicalAddress ?? null;
  const others = useQuery({
    queryKey: ['sales-consignees', source.mode, tenantId, state.clientPublicId ?? ''],
    queryFn: () => source.consignees(tenantId, state.clientPublicId!),
    enabled: canPickOther && !!state.clientPublicId && state.deliveryMode === 'DELIVERY',
    staleTime: 60_000,
  });
  const summary = orderSummary(saved);
  const mode = (m: DeliveryChoice) => onRecalc({ deliveryMode: m, consigneePublicId: m === 'DELIVERY' ? state.consigneePublicId ?? physical?.publicId ?? null : state.consigneePublicId });
  const otherList = (others.data ?? []).filter((c) => c.publicId !== physical?.publicId);
  const dateBad = !requiredDateValid(state.requiredDate);

  const short = stock && warehouseId ? state.cart.filter((l) => (lineStock(stock, l.productPublicId, warehouseId, l.quantity, l.components)?.backorder ?? 0) > 0) : [];

  return (
    <View style={styles.step}>
      <SectionTitle>{t('SALES_ORDER.DELIVERY.TITLE')}</SectionTitle>
      <View style={styles.block} accessibilityRole="radiogroup" accessibilityLabel={t('SALES_ORDER.DELIVERY.HOW')}>
        {(['DELIVERY', 'PICKUP'] as const).map((m) => (
          <Choice key={m} label={t(`SALES_ORDER.DELIVERY.${m}`)} help={t(`SALES_ORDER.DELIVERY.${m}_HELP`)} selected={state.deliveryMode === m} onPress={() => mode(m)} disabled={recalculating} />
        ))}
      </View>

      {state.deliveryMode === 'DELIVERY' ? (
        <View style={styles.block} accessibilityRole="radiogroup" accessibilityLabel={t('SALES_ORDER.DELIVERY.WHERE')}>
          <SectionTitle>{t('SALES_ORDER.DELIVERY.WHERE')}</SectionTitle>
          {physical?.publicId ? (
            <Choice label={t('SALES_ORDER.DELIVERY.PHYSICAL')} help={addressLine(physical)} selected={state.consigneePublicId === physical.publicId} onPress={() => onRecalc({ consigneePublicId: physical.publicId ?? null })} disabled={recalculating} />
          ) : (
            <Help>{t('SALES_ORDER.DELIVERY.NO_PHYSICAL')}</Help>
          )}
          {canPickOther && others.isFetching && !others.data ? <ActivityIndicator color={colors.primary} /> : null}
          {otherList.map((c) => (
            <Choice key={c.publicId} label={c.name} help={c.address} selected={state.consigneePublicId === c.publicId} onPress={() => onRecalc({ consigneePublicId: c.publicId })} disabled={recalculating} />
          ))}
        </View>
      ) : null}

      {state.paymentMethod === 'CONSIGNMENT' ? (
        <SwitchRow label={t('SALES_ORDER.DELIVERY.CONSIGNMENT')} value={state.isConsignment} onChange={(v) => onChange((s) => ({ ...s, isConsignment: v }))} />
      ) : null}

      {/* 2026-12-15 (requerimiento 11): por qué medio se recibió el pedido; por omisión «Visita presencial», opcional (tocar el escogido lo quita) */}
      <View style={styles.block}>
        <SectionTitle>{t('SALES_ORDER.DELIVERY.ORDER_MEDIUM')}</SectionTitle>
        <View style={styles.chips} accessibilityLabel={t('SALES_ORDER.DELIVERY.ORDER_MEDIUM')}>
          {ORDER_MEDIUMS.map((m) => (
            <ChoiceChip
              key={m}
              testID={`sales-medium-${m}`}
              label={t(`SALES_ORDER.ORDER_MEDIUM.${m}`)}
              selected={(state.orderMedium ?? '') === m}
              onPress={() => onChange((s) => ({ ...s, orderMedium: toggleOrderMedium(s.orderMedium, m) }))}
            />
          ))}
        </View>
        <Help>{t('SALES_ORDER.DELIVERY.ORDER_MEDIUM_HELP')}</Help>
      </View>

      {/* Fecha requerida: se escribe (AAAA-MM-DD) o se escoge en el calendario, desde hoy; «Quitar fecha» la deja vacía (es opcional) */}
      <DateField
        testID="sales-required-date"
        label={t('SALES_ORDER.DELIVERY.REQUIRED_DATE')}
        value={state.requiredDate}
        onChange={(v) => onChange((s) => ({ ...s, requiredDate: v }))}
        minimumDate={todayIso()}
        placeholder={t('SALES_ORDER.DELIVERY.DATE_PLACEHOLDER')}
        help={t('SALES_ORDER.DELIVERY.REQUIRED_DATE_HELP')}
        error={dateBad ? t('SALES_ORDER.ERRORS.requiredDate') : null}
      />

      <View style={styles.summary} accessibilityLabel={t('SALES_ORDER.SUMMARY.TITLE')}>
        <View style={styles.inline}>
          <SectionTitle>{t('SALES_ORDER.SUMMARY.TITLE')}</SectionTitle>
          {recalculating ? <ActivityIndicator color={colors.primary} accessibilityLabel={t('SALES_ORDER.SUMMARY.CALCULATING')} /> : null}
        </View>
        {estimate ? (
          <>
            {estimate.discount > 0 ? <PackSavingsRows subtotal={estimate.subtotal} discount={estimate.discount} /> : null}
            <SumRow label={t('SALES_ORDER.SUMMARY.SUBTOTAL')} value={money(estimate.subtotal)} />
            <SumRow label={t('SALES_OFFLINE.TAX_ESTIMATED')} value={money(estimate.tax)} note={estimate.taxExempt ? t('SALES_OFFLINE.TAX_EXEMPT') : estimate.taxPartial ? t('SALES_OFFLINE.TAX_PARTIAL') : null} />
            <SumRow label={t('SALES_ORDER.SUMMARY.SHIPPING')} value="—" note={t('SALES_OFFLINE.SHIPPING_LATER')} />
            <SumRow label={t('SALES_OFFLINE.TOTAL_ESTIMATED')} value={money(estimate.total)} strong />
            <Help>{t('SALES_OFFLINE.SUMMARY_HELP')}</Help>
          </>
        ) : (
          <>
            {summary.discount > 0 ? <PackSavingsRows subtotal={summary.subtotal} discount={summary.discount} /> : null}
            <SumRow label={t('SALES_ORDER.SUMMARY.SUBTOTAL')} value={money(summary.subtotal)} />
            <SumRow label={t('SALES_ORDER.SUMMARY.TAX')} value={money(summary.tax)} />
            <SumRow
              label={t('SALES_ORDER.SUMMARY.SHIPPING')}
              value={summary.shipping > 0 ? money(summary.shipping) : t('SALES_ORDER.SUMMARY.NO_SHIPPING')}
              note={summary.reasonLabel ? t('SALES_ORDER.SUMMARY.WHY', { reason: summary.reasonLabel }) : null}
            />
            <SumRow label={t('SALES_ORDER.SUMMARY.TOTAL')} value={money(summary.total)} strong />
            {cartPendingSummary(state.cart).lines > 0 ? <SumRow label={t('SALES_PENDING.SUMMARY')} value={money(cartPendingSummary(state.cart).amount)} /> : null}
            <Help>{t('SALES_ORDER.SUMMARY.HELP')}</Help>
          </>
        )}
        {/* Lote 235: lo que pasa de lo disponible queda marcado (no bloquea): se puede enviar y eso queda en backorder */}
        {short.map((l) => (
          <View key={l.productPublicId} style={styles.shortLine}>
            <Text style={styles.shortName}>{`${l.sku} · ${l.name}`}</Text>
            <StockInfo stock={stock} warehouseId={warehouseId} productPublicId={l.productPublicId} quantity={l.quantity} pieces={l.components} onlyBackorder />
          </View>
        ))}
        {short.length > 0 ? <Help>{t('SALES_ORDER.STOCK.BACKORDER_HELP')}</Help> : null}
      </View>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  step: { gap: 14 },
  block: { gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  shortLine: { marginTop: 6, borderWidth: 1, borderColor: colors.danger, borderRadius: 10, padding: 8, gap: 2 },
  shortName: { fontSize: 13, fontWeight: '700', color: colors.text },
  summary: { gap: 2, borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, backgroundColor: colors.backgroundSecondary },
});
