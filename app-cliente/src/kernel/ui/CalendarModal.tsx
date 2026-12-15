// Calendario del campo de fecha en el TELÉFONO (regla del dueño de FECHAS, 2026-12-11): lo abren el ícono de calendario del campo y tocar el campo vacío.
// Dibujado con vistas de React Native (sin módulo nativo, no exige APK nuevo por una dependencia): mes con flechas, la cuadrícula de días (los que quedan fuera de
// mín./máx. no se pueden tocar), «Hoy», «Quitar fecha» y «Cancelar». Colores de la paleta del tema (claro y oscuro); textos con t('clave').
import { useMemo, useState } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'

import { useT } from '../i18n/useT'
import { inRange, monthGrid, shiftMonth, todayIso, viewOf } from './calendarGrid'
import { useColors } from './theme'

export interface CalendarModalProps {
  visible: boolean
  /** «AAAA-MM-DD» o '' (abre en el mes de hoy). */
  value: string
  min?: string
  max?: string
  onPick: (iso: string) => void
  onClear: () => void
  onClose: () => void
  testID?: string
}

export function CalendarModal({ visible, value, min, max, onPick, onClear, onClose, testID = 'calendar' }: CalendarModalProps) {
  const c = useColors()
  const { t } = useT()
  // se monta al abrir (DateInput lo pinta solo abierto): abre en el mes de la fecha escrita o en el de hoy
  const [view, setView] = useState(() => viewOf(value))
  const grid = useMemo(() => monthGrid(view.year, view.month, 0), [view])
  const months = t('calendar.months').split(',')
  const weekdays = t('calendar.weekdays').split(',')
  const today = todayIso()
  const go = (delta: number) => setView((v) => shiftMonth(v.year, v.month, delta))

  const nav = { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: c.line, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: c.bg }
  const foot = { flex: 1, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: c.line, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 8 }
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('calendar.cancel')} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
        {/* el panel no cierra al tocarlo (solo el fondo) */}
        <Pressable onPress={() => {}} accessible={false} testID={testID} style={{ width: '100%', maxWidth: 340, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, padding: 12, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Pressable onPress={() => go(-1)} accessibilityRole="button" accessibilityLabel={t('calendar.prevMonth')} style={nav} testID={`${testID}-prev`}>
              <Text style={{ color: c.text, fontSize: 20 }}>‹</Text>
            </Pressable>
            <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }} accessibilityLiveRegion="polite" testID={`${testID}-title`}>
              {`${months[view.month] ?? ''} ${view.year}`}
            </Text>
            <Pressable onPress={() => go(1)} accessibilityRole="button" accessibilityLabel={t('calendar.nextMonth')} style={nav} testID={`${testID}-next`}>
              <Text style={{ color: c.text, fontSize: 20 }}>›</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row' }} accessible={false} importantForAccessibility="no-hide-descendants">
            {weekdays.map((w, i) => (
              <Text key={i} style={{ flex: 1, flexBasis: 0, minWidth: 0, textAlign: 'center', color: c.muted, fontSize: 12, fontWeight: '600' }}>{w}</Text>
            ))}
          </View>
          {grid.map((week, wi) => (
            <View key={wi} style={{ flexDirection: 'row' }}>
              {week.map((iso, di) => {
                if (!iso) return <View key={di} style={{ flex: 1, flexBasis: 0, minWidth: 0, height: 42, margin: 1, borderWidth: 1, borderColor: 'transparent' }} />
                const on = iso === value
                const ok = inRange(iso, min, max)
                return (
                  <Pressable
                    key={iso}
                    disabled={!ok}
                    onPress={() => onPick(iso)}
                    accessibilityRole="button"
                    accessibilityLabel={iso}
                    accessibilityState={{ selected: on, disabled: !ok }}
                    testID={`${testID}-day-${iso}`}
                    style={{ flex: 1, flexBasis: 0, minWidth: 0, height: 42, margin: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.flow : 'transparent', borderWidth: 1, borderColor: iso === today && !on ? c.link : 'transparent', opacity: ok ? 1 : 0.35 }}
                  >
                    <Text style={{ color: on ? c.onFlow : c.text, fontSize: 15, fontWeight: on ? '700' : '400' }}>{Number(iso.slice(8))}</Text>
                  </Pressable>
                )
              })}
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={() => onPick(today)} disabled={!inRange(today, min, max)} accessibilityRole="button" style={[foot, { opacity: inRange(today, min, max) ? 1 : 0.5 }]} testID={`${testID}-today`}>
              <Text style={{ color: c.link, fontWeight: '600' }}>{t('calendar.today')}</Text>
            </Pressable>
            <Pressable onPress={onClear} accessibilityRole="button" style={foot} testID={`${testID}-clear`}>
              <Text style={{ color: c.link, fontWeight: '600' }}>{t('calendar.clear')}</Text>
            </Pressable>
          </View>
          {/* «Cancelar» en su propia fila: en 360 px tres botones parten «Quitar fecha» en dos líneas */}
          <Pressable onPress={onClose} accessibilityRole="button" style={[foot, { flex: 0 }]} testID={`${testID}-cancel`}>
            <Text style={{ color: c.text, fontWeight: '600' }}>{t('calendar.cancel')}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
