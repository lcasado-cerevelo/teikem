import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from '@components/Text';
import { useStyles } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { cleanPacksText, packsFromUnits, unitsFromPacks } from '@utils/salesOrderRules';

// 2026-12-30 (venta por paquete en los precios, casos V14 a V16) — la cantidad de un producto que se vende SOLO por paquete para ese cliente: dos casillas
// amarradas, «Paquetes» y «Unidades», entre el − y el +. La que manda (y la que viaja al servidor) es Unidades: escribir 2 en Paquetes pone 2 × N en Unidades,
// escribir 18 en Unidades (N = 6) pone 3 en Paquetes, y unas unidades que no son múltiplo (7) dejan Paquetes vacío: el aviso de múltiplos lo pinta quien la usa.
// El − y el + van de paquete en paquete (el primer + pone 1 paquete = N unidades). Sin regla de paquete NO se usa: queda la casilla única de siempre.
// Va a todo lo ancho bajo la fila (las filas envuelven) para que quepa en 360 px. Los colores salen del tema (claro y oscuro).

export default function PackQtyFields({ sku, name, pack, units, onUnits, onStep, editable = true, canLess = true, testID }: {
  sku: string;
  /** Para la voz del − y el + (nombre o SKU). */
  name: string;
  /** Unidades por paquete de la regla (> 0). */
  pack: number;
  /** El texto de la cantidad de la línea, en unidades ('' = no está en el pedido). */
  units: string;
  onUnits: (text: string) => void;
  /** −1 / +1 paquete. */
  onStep: (delta: number) => void;
  editable?: boolean;
  canLess?: boolean;
  testID?: string;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const id = testID ?? `pack-${sku}`;
  return (
    <View style={styles.packRow} testID={id}>
      <Pressable style={[styles.packStep, (!editable || !canLess) && styles.packOff]} disabled={!editable || !canLess} onPress={() => onStep(-1)} accessibilityRole="button" accessibilityLabel={t('SALES_ORDER.PRODUCTS.LESS_PACK', { name })} testID={`${id}-less`}>
        <Text style={styles.packStepText}>−</Text>
      </Pressable>
      <View style={styles.packField}>
        <Text style={styles.packLabel}>{t('SALES_ORDER.PRODUCTS.PACKS')}</Text>
        <TextInput
          style={[styles.packInput, !editable && styles.packOff]}
          value={packsFromUnits(units, pack)}
          onChangeText={(text) => onUnits(unitsFromPacks(cleanPacksText(text), pack))}
          editable={editable}
          keyboardType="number-pad"
          placeholder="0"
          accessibilityLabel={t('SALES_ORDER.PRODUCTS.PACKS_OF', { sku })}
          testID={`${id}-packs`}
        />
      </View>
      <View style={styles.packField}>
        <Text style={styles.packLabel}>{t('SALES_ORDER.PRODUCTS.UNITS')}</Text>
        <TextInput
          style={[styles.packInput, !editable && styles.packOff]}
          value={units}
          onChangeText={onUnits}
          editable={editable}
          keyboardType="decimal-pad"
          placeholder="0"
          accessibilityLabel={t('SALES_ORDER.PRODUCTS.UNITS_OF', { sku })}
          testID={`${id}-units`}
        />
      </View>
      <Pressable style={[styles.packStep, !editable && styles.packOff]} disabled={!editable} onPress={() => onStep(1)} accessibilityRole="button" accessibilityLabel={t('SALES_ORDER.PRODUCTS.MORE_PACK', { name })} testID={`${id}-more`}>
        <Text style={styles.packStepText}>+</Text>
      </Pressable>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  packRow: { width: '100%', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
  packField: { alignItems: 'center', gap: 2 },
  packLabel: { fontSize: 12, fontWeight: '600', color: colors.muted },
  packInput: { width: 76, borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 8, fontSize: 16, textAlign: 'center', color: colors.text },
  packStep: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  packStepText: { fontSize: 22, fontWeight: '700', color: colors.primary },
  packOff: { opacity: 0.45 },
});
