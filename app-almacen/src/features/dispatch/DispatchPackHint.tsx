// Empaques del producto (2026-12-30): equivalente en el empaque de DESPACHO de la cantidad que se va a sacar («= 2 Paquete + 3 sueltas»), bajo el campo de
// cantidad de los tres despachos (manual, orden de venta y aviso de salida). Solo informa: lo que sale se captura y se guarda en unidades base. Un producto
// sin empaque de despacho va por unidad y no muestra nada.
import { StyleSheet, Text } from 'react-native'

import { packHint, packLabel } from '../count/quantityCalc'
import { useT } from '../../kernel/i18n/useT'
import { findProductPack } from '../../kernel/warehouse/productLookup'
import { colors, fontSize } from '../../kernel/ui/theme'

export interface DispatchPackHintProps {
  productPublicId?: string | null
  sku?: string | null
  /** Lo escrito en el campo de cantidad (unidades base). */
  qtyText: string
  testID?: string
}

export function DispatchPackHint({ productPublicId, sku, qtyText, testID }: DispatchPackHintProps) {
  const { t } = useT()
  const pack = findProductPack({ publicId: productPublicId, sku }, 'dispatch')
  const hint = packHint(qtyText, pack)
  if (!pack || !hint) return null
  const text =
    hint.kind === 'split'
      ? t('dispatch.packSplit', { packs: hint.packs, name: pack.name, loose: hint.loose })
      : t('dispatch.packInfo', { pack: packLabel(pack, t('calc.of')) })
  return (
    <Text style={styles.packHint} testID={testID ?? 'dispatch-pack-hint'}>
      {text}
    </Text>
  )
}

const styles = StyleSheet.create({
  packHint: { color: colors.muted, fontSize: fontSize.message },
})
