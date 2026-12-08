import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import type { OverdueChipView } from '@utils/overdueRules';
import { money } from '@utils/salesOrderRules';

// Lote 257 — el chip «Vencido $X · la más vieja N días» del cliente escogido en «Nuevo pedido» (y repetido antes de enviar): rojo si el pedido se detendrá al
// enviarlo (BLOCK), ámbar si solo avisa (WARN o datos de cobros desactualizados). Debajo, la explicación corta y, si aplica, el aviso de datos desactualizados.
// Colores de la paleta del tema (danger / warning), claro y oscuro. Qué pintar lo decide overdueChip() (utils/overdueRules.ts).
export default function OverdueChip({ view }: { view: OverdueChipView }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const color = view.tone === 'block' ? colors.danger : colors.warning;
  const amount = money(view.amount);
  const label = view.oldestDays === null ? t('SALES_ORDER.OVERDUE.CHIP_NO_DAYS', { amount }) : t('SALES_ORDER.OVERDUE.CHIP', { amount, days: view.oldestDays });
  const explain = t(`SALES_ORDER.OVERDUE.EXPLAIN_${view.explain}`);
  const stale = view.stale ? (view.cutoffDate ? t('SALES_ORDER.OVERDUE.STALE', { date: view.cutoffDate }) : t('SALES_ORDER.OVERDUE.STALE_NO_DATE')) : null;
  return (
    <View
      style={[styles.box, { borderColor: color }]}
      testID={`overdue-chip-${view.tone}`}
      accessible
      accessibilityRole={view.tone === 'block' ? 'alert' : 'text'}
      accessibilityLabel={[label, explain, stale].filter(Boolean).join('. ')}
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.pill, { borderColor: color }]}>
        <MaterialIcons name={view.tone === 'block' ? 'block' : 'warning-amber'} size={16} color={color} />
        <Text style={[styles.pillText, { color }]}>{label}</Text>
      </View>
      <Text style={styles.explain}>{explain}</Text>
      {stale ? <Text style={[styles.stale, { color: colors.warning }]}>{stale}</Text> : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 6, backgroundColor: colors.backgroundSecondary },
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: colors.background },
  pillText: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  explain: { fontSize: 13, color: colors.text },
  stale: { fontSize: 12, fontWeight: '600' },
});
