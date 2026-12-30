import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { money, packNumber, packOfferText, packSaving, type OfferPack } from '@utils/salesOrderRules';
import { SumRow } from './ui';

// 2026-12-30 (precio por paquete en la oferta, parte 3) — lo que se LEE del paquete con precio de una oferta en el pedido del vendedor:
//  - `PackOfferHint`: «3 por $5.00» bajo el precio por unidad (en la lista, en la tarjeta de la oferta y en el carrito); solo si el paquete rebaja algo.
//  - `PackSavingsRows`: en el resumen, «Importe» y «Ahorro por paquete» antes del Subtotal (que ya es el neto).
//  - `PackLineMoney`: las cuentas del renglón cuando lleva descuento — «7 × $2.00 c/u», Importe, Descuento por paquete (con los paquetes completos) y Neto.
// El renglón es UNO solo, al precio por unidad; el ahorro va como descuento en dinero del renglón completo. Va a todo lo ancho bajo la fila (las filas envuelven)
// para que quepa en 360 px. Los colores salen del tema (claro y oscuro); los estilos llevan prefijo propio.

/** «3 por $5.00» (nada si no hay paquete con precio o si no cuesta menos que sus unidades sueltas). */
export function PackOfferHint({ pack, unitPrice, testID }: { pack: OfferPack | null | undefined; unitPrice: number | null | undefined; testID?: string }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  if (!pack || packSaving(unitPrice, pack) <= 0) return null;
  return <Text style={styles.ppHint} testID={testID}>{t('SALES_ORDER.PACK_PRICE.OFFER', packOfferText(pack))}</Text>;
}

/** Las dos filas del resumen cuando hay ahorro: el importe (subtotal + ahorro) y el ahorro por paquete. `subtotal` es el NETO. Quien la usa decide si hay ahorro. */
export function PackSavingsRows({ subtotal, discount }: { subtotal: number; discount: number }) {
  const { t } = useTranslation();
  return (
    <>
      <SumRow label={t('SALES_ORDER.PACK_PRICE.AMOUNT')} value={money(subtotal + discount)} />
      <SumRow label={t('SALES_ORDER.PACK_PRICE.SAVINGS')} value={`−${money(discount)}`} />
    </>
  );
}

/** Las cuentas de un renglón con descuento por paquete. Sin descuento no pinta nada (el renglón se ve como siempre). */
export function PackLineMoney({ quantity, unitPrice, amount, discount, net, packs, testID }: {
  quantity: number;
  unitPrice: number | null | undefined;
  /** Importe: cantidad × precio por unidad. */
  amount: number;
  /** Descuento por paquete del renglón completo (≥ 0). */
  discount: number;
  /** Neto: importe − descuento. */
  net: number;
  /** Paquetes completos que entran (0 = no se sabe: no se dice). */
  packs?: number;
  testID?: string;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  if (!(discount > 0)) return null;
  return (
    <View style={styles.ppBox} testID={testID}>
      <Text style={styles.ppMuted}>{t('SALES_ORDER.PACK_PRICE.UNIT', { qty: packNumber(quantity), price: money(unitPrice) })}</Text>
      <View style={styles.ppRow}>
        <Text style={styles.ppLabel}>{t('SALES_ORDER.PACK_PRICE.AMOUNT')}</Text>
        <Text style={styles.ppValue}>{money(amount)}</Text>
      </View>
      <View style={styles.ppRow}>
        <View style={styles.ppFlex}>
          <Text style={styles.ppLabel}>{t('SALES_ORDER.PACK_PRICE.DISCOUNT')}</Text>
          {packs && packs > 0 ? <Text style={styles.ppMuted}>{t('SALES_ORDER.PACK_PRICE.FULL_PACKS', { n: packs })}</Text> : null}
        </View>
        <Text style={styles.ppSaving}>{`−${money(discount)}`}</Text>
      </View>
      <View style={styles.ppRow}>
        <Text style={styles.ppNet}>{t('SALES_ORDER.PACK_PRICE.NET')}</Text>
        <Text style={styles.ppNet}>{money(net)}</Text>
      </View>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  ppHint: { fontSize: 13, fontWeight: '700', color: colors.primary },
  ppBox: { width: '100%', gap: 2, borderTopWidth: 1, borderTopColor: colors.gray, paddingTop: 6 },
  ppRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  ppFlex: { flex: 1, minWidth: 0 },
  ppLabel: { fontSize: 13, color: colors.text },
  ppValue: { fontSize: 13, color: colors.text },
  ppMuted: { fontSize: 12, color: colors.muted },
  ppSaving: { fontSize: 13, fontWeight: '700', color: colors.primary },
  ppNet: { fontSize: 14, fontWeight: '700', color: colors.text },
});
