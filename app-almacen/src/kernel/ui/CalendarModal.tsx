// Calendario de los campos de fecha del aparato (regla del dueño de FECHAS, 2026-12-11; en el aparato se deja el teclado y el calendario va como BOTÓN CON
// ÍCONO junto al campo, y tocar el campo vacío también lo abre). Pantalla completa como la lista de días del recibo (ReceiptDatePicker): mes con flechas, días
// grandes para el dedo con guantes (los que quedan fuera de mín./máx. no se pueden tocar), «Hoy», «Quitar fecha» y «Cancelar». Dibujado con vistas de React
// Native: no necesita módulo nativo (no exige APK nuevo por una dependencia). Colores y medidas del kit (theme.ts; el aparato es solo tema claro de la app).
import { useMemo, useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'

import { inRange, monthGrid, shiftMonth, viewOf } from '../format/calendarGrid'
import { useFormat } from '../format/useFormat'
import { useT } from '../i18n/useT'
import { BigButton } from './BigButton'
import { colors, fontSize, radius, spacing, touchTarget } from './theme'

export interface CalendarModalProps {
  /** Título (la etiqueta del campo). */
  title: string
  /** «YYYY-MM-DD» o '' (abre en el mes de hoy). */
  value: string
  min?: string | null
  max?: string | null
  onPick: (iso: string) => void
  onClear: () => void
  onClose: () => void
  testID?: string
}

/** Se monta al abrir (`{open && <CalendarModal …/>}`): abre en el mes de la fecha escrita o en el de hoy. */
export function CalendarModal({ title, value, min, max, onPick, onClear, onClose, testID = 'calendar' }: CalendarModalProps) {
  const { t } = useT()
  const f = useFormat()
  const today = f.today()
  const [view, setView] = useState(() => viewOf(value, today))
  const grid = useMemo(() => monthGrid(view.year, view.month, 0), [view])
  const months = t('calendar.months').split(',')
  const weekdays = t('calendar.weekdays').split(',')
  const go = (delta: number) => setView((v) => shiftMonth(v.year, v.month, delta))
  const todayOk = inRange(today, min, max)
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen} testID={testID}>
        <Text style={styles.title}>{title}</Text>
        <View style={styles.head}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('calendar.prevMonth')} onPress={() => go(-1)} style={styles.nav} testID={`${testID}-prev`}>
            <Text style={styles.navText}>‹</Text>
          </Pressable>
          <Text style={styles.month} accessibilityLiveRegion="polite" testID={`${testID}-title`}>
            {`${months[view.month] ?? ''} ${view.year}`}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('calendar.nextMonth')} onPress={() => go(1)} style={styles.nav} testID={`${testID}-next`}>
            <Text style={styles.navText}>›</Text>
          </Pressable>
        </View>
        <View style={styles.week} accessible={false} importantForAccessibility="no-hide-descendants">
          {weekdays.map((w, i) => (
            <Text key={i} style={styles.weekday}>
              {w}
            </Text>
          ))}
        </View>
        <View>
          {grid.map((week, wi) => (
            <View key={wi} style={styles.week}>
              {week.map((iso, di) => {
                if (!iso) return <View key={di} style={styles.pad} />
                const on = iso === value
                const ok = inRange(iso, min, max)
                return (
                  <Pressable
                    key={iso}
                    disabled={!ok}
                    accessibilityRole="button"
                    accessibilityLabel={f.date(iso)}
                    accessibilityState={{ selected: on, disabled: !ok }}
                    onPress={() => onPick(iso)}
                    style={[styles.day, iso === today && styles.dayToday, on && styles.dayOn, !ok && styles.dayOff]}
                    testID={`${testID}-day-${iso}`}
                  >
                    <Text style={[styles.dayText, on && styles.dayTextOn]}>{Number(iso.slice(8))}</Text>
                  </Pressable>
                )
              })}
            </View>
          ))}
        </View>
        <View style={styles.row}>
          <View style={styles.half}>
            <BigButton label={t('calendar.today')} variant="secondary" onPress={() => onPick(today)} disabled={!todayOk} />
          </View>
          <View style={styles.half}>
            <BigButton label={t('calendar.clear')} variant="secondary" onPress={onClear} />
          </View>
        </View>
        <BigButton label={t('common.cancel')} variant="secondary" onPress={onClose} testID={`${testID}-cancel`} />
      </View>
    </Modal>
  )
}

/** Ícono de calendario dibujado (marco, argollas y días), de un solo color: no depende de fuentes de íconos ni de emojis del aparato. Decorativo. */
export function CalendarIcon({ color = colors.text, size = 24 }: { color?: string; size?: number }) {
  const stroke = Math.max(2, Math.round(size / 12))
  const dot = Math.max(2, Math.round(size / 8))
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, justifyContent: 'flex-end' }} testID="calendar-icon">
      <View style={{ position: 'absolute', top: 0, left: Math.round(size * 0.25), width: stroke, height: Math.round(size * 0.3), backgroundColor: color, borderRadius: 1 }} />
      <View style={{ position: 'absolute', top: 0, right: Math.round(size * 0.25), width: stroke, height: Math.round(size * 0.3), backgroundColor: color, borderRadius: 1 }} />
      <View style={{ height: Math.round(size * 0.82), borderWidth: stroke, borderColor: color, borderRadius: Math.round(size / 6), paddingHorizontal: dot / 2, paddingTop: Math.round(size * 0.18), gap: dot / 2 }}>
        {[0, 1].map((r) => (
          <View key={r} style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
            {[0, 1, 2].map((c) => (
              <View key={c} style={{ width: dot, height: dot, backgroundColor: color, borderRadius: 1 }} />
            ))}
          </View>
        ))}
      </View>
    </View>
  )
}

/** Botón con el ícono del calendario, al lado del botón del teclado (mismo tamaño). */
export function CalendarButton({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  const { t } = useT()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('calendar.open', { label })} onPress={onPress} style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]} testID={testID}>
      <CalendarIcon />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: 48, gap: spacing.md },
  title: { color: colors.text, fontSize: fontSize.title, fontWeight: '700' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  nav: { width: touchTarget, height: touchTarget, borderRadius: radius.md, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.panelAlt, alignItems: 'center', justifyContent: 'center' },
  navText: { color: colors.text, fontSize: 28, lineHeight: 32 },
  month: { color: colors.text, fontSize: fontSize.listTitle, fontWeight: '700' },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, flexBasis: 0, minWidth: 0, textAlign: 'center', color: colors.muted, fontSize: fontSize.listSubtitle, fontWeight: '600', paddingVertical: spacing.xs },
  // la casilla vacía lleva el mismo borde (transparente) que un día: así todas las columnas miden igual
  pad: { flex: 1, flexBasis: 0, minWidth: 0, height: 52, margin: 2, borderWidth: 2, borderColor: 'transparent' },
  day: { flex: 1, flexBasis: 0, minWidth: 0, height: 52, margin: 2, borderRadius: radius.sm, borderWidth: 2, borderColor: 'transparent', backgroundColor: colors.panelAlt, alignItems: 'center', justifyContent: 'center' },
  dayToday: { borderColor: colors.brand },
  dayOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  dayOff: { opacity: 0.35 },
  dayText: { color: colors.text, fontSize: fontSize.listTitle, fontWeight: '600' },
  dayTextOn: { color: colors.onStrong, fontWeight: '700' },
  row: { flexDirection: 'row', gap: spacing.md },
  half: { flex: 1 },
  btn: { minHeight: touchTarget, width: 44, borderRadius: radius.md, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  btnPressed: { backgroundColor: colors.panelAlt },
})
