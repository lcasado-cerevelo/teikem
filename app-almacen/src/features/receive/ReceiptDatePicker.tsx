// Lote 269 — «Fecha de recepción» al empezar el recibo en la pistola: una fila grande con el día elegido (Hoy por omisión) que abre la lista de días que se
// pueden elegir (hoy … hoy − N; con el permiso, hasta 365). Con N = 0 y sin permiso no se abre: solo hoy. Colores y medidas del kit de la app (theme.ts).
import { useState } from 'react'
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native'

import { useFormat } from '../../kernel/format/useFormat'
import { useT } from '../../kernel/i18n/useT'
import { BigButton } from '../../kernel/ui/BigButton'
import { colors, fontSize, radius, spacing, touchTarget } from '../../kernel/ui/theme'
import { receiptDateOptions } from './receiptDate'
import { useDayLabel } from './useDayLabel'

export interface ReceiptDatePickerProps {
  value: string
  today: string
  backdateDays: number
  canBackdate: boolean
  onChange: (date: string) => void
}

export function ReceiptDatePicker({ value, today, backdateDays, canBackdate, onChange }: ReceiptDatePickerProps) {
  const { t } = useT()
  const f = useFormat()
  const dayLabel = useDayLabel()
  const [open, setOpen] = useState(false)
  const options = receiptDateOptions(today, backdateDays, canBackdate)
  const fixed = options.length <= 1
  const help = canBackdate ? t('receive.dateBackdateHelp') : fixed ? t('receive.dateTodayOnly') : t('receive.dateLimitHelp', { days: backdateDays })
  const earlier = value < today
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('receive.dateLabel')}: ${dayLabel(value, today)} ${f.date(value)}`}
        accessibilityHint={fixed ? undefined : t('receive.dateChange')}
        disabled={fixed}
        onPress={() => setOpen(true)}
        style={[styles.row, earlier && styles.rowEarlier]}
        testID="receive-date"
      >
        <View style={styles.rowText}>
          <Text style={styles.label}>{t('receive.dateLabel')}</Text>
          <Text style={[styles.value, earlier && styles.valueEarlier]} testID="receive-date-value">
            {dayLabel(value, today)} · {f.date(value)}
          </Text>
        </View>
        {!fixed && <Text style={styles.change}>{t('receive.dateChange')}</Text>}
      </Pressable>
      <Text style={styles.help}>{help}</Text>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.screen} testID="receive-date-picker">
          <Text style={styles.title}>{t('receive.dateTitle')}</Text>
          <Text style={styles.help}>{t('receive.dateHelp')}</Text>
          <FlatList
            style={styles.list}
            data={options}
            keyExtractor={(d) => d}
            initialNumToRender={12}
            renderItem={({ item }) => {
              const current = item === value
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${dayLabel(item, today)} ${f.date(item)}`}
                  accessibilityState={{ selected: current }}
                  onPress={() => {
                    onChange(item)
                    setOpen(false)
                  }}
                  style={[styles.option, current && styles.optionCurrent]}
                  testID={`receive-date-${item}`}
                >
                  <Text style={styles.optionTitle}>{dayLabel(item, today)}</Text>
                  <Text style={styles.help}>{f.date(item)}</Text>
                </Pressable>
              )
            }}
          />
          <BigButton label={t('common.cancel')} variant="secondary" onPress={() => setOpen(false)} />
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  row: {
    minHeight: touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.panelAlt,
  },
  rowEarlier: { borderColor: colors.warn },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  label: { color: colors.muted, fontSize: fontSize.label, fontWeight: '600' },
  value: { color: colors.text, fontSize: fontSize.listTitle, fontWeight: '700' },
  valueEarlier: { color: colors.warn },
  change: { color: colors.brand, fontSize: fontSize.label, fontWeight: '700' },
  help: { color: colors.muted, fontSize: fontSize.message },
  screen: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: 48, gap: spacing.md },
  title: { color: colors.text, fontSize: fontSize.title, fontWeight: '700' },
  list: { flex: 1 },
  option: { minHeight: 64, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.panelAlt, borderRadius: radius.md, marginBottom: spacing.sm, borderWidth: 2, borderColor: 'transparent' },
  optionCurrent: { borderColor: colors.brand },
  optionTitle: { color: colors.text, fontSize: fontSize.listTitle, fontWeight: '600' },
})
