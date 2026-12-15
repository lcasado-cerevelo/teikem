// Campo de fecha del kit (2026-10-23). Versión del TELÉFONO: se escribe AAAA-MM-DD (teclado numérico) y, por la regla del dueño de FECHAS (2026-12-11), lleva el
// CALENDARIO como ícono dentro del campo; tocar el campo vacío también lo abre (CalendarModal, dibujado sin módulo nativo). En la web (DateInput.web.tsx) es el
// <input type="date"> del navegador, con su calendario, que se maneja con el teclado. El valor siempre viaja como AAAA-MM-DD ('' = vacío).
import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Keyboard, Pressable, TextInput, View } from 'react-native'

import { useT } from '../i18n/useT'
import { CalendarModal } from './CalendarModal'
import { typedDate } from './calendarGrid'
import { useColors } from './theme'

export interface DateInputProps {
  value: string
  onChange: (value: string) => void
  accessibilityLabel: string
  /** AAAA-MM-DD mínimo y máximo: el calendario no deja escoger fuera (la validación es de cada pantalla). */
  min?: string
  max?: string
  disabled?: boolean
  compact?: boolean
  invalid?: boolean
  onEnter?: () => void
  inputRef?: (el: { focus: () => void } | null) => void
  testID?: string
}

export function DateInput({ value, onChange, accessibilityLabel, min, max, disabled, compact, invalid, onEnter, inputRef, testID }: DateInputProps) {
  const c = useColors()
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const show = () => {
    if (disabled) return
    Keyboard.dismiss()
    setOpen(true)
  }
  const icon = compact ? 18 : 20
  return (
    <View style={{ position: 'relative', justifyContent: 'center', opacity: disabled ? 0.6 : 1 }}>
      <TextInput
        ref={(el) => inputRef?.(el)}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        value={value}
        onChangeText={(v) => onChange(typedDate(v))}
        editable={!disabled}
        placeholder="AAAA-MM-DD"
        placeholderTextColor={c.muted}
        autoCapitalize="none"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        // campo vacío: tocarlo abre el calendario (con una fecha ya escrita, se corrige a mano)
        onPressIn={() => {
          if (value === '') show()
        }}
        onSubmitEditing={onEnter}
        blurOnSubmit={false}
        style={{ minHeight: compact ? 40 : 48, borderRadius: compact ? 8 : 10, borderWidth: 1, borderColor: invalid ? c.danger : c.line, backgroundColor: c.card, color: c.text, paddingLeft: compact ? 8 : 12, paddingRight: compact ? 34 : 42, fontSize: compact ? 14 : 16 }}
      />
      <Pressable
        onPress={show}
        disabled={disabled}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={t('calendar.open', { label: accessibilityLabel })}
        testID={testID ? `${testID}-calendar` : undefined}
        style={{ position: 'absolute', right: compact ? 4 : 6, width: compact ? 28 : 34, height: compact ? 28 : 34, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name="calendar-outline" size={icon} color={c.link} />
      </Pressable>
      {open && (
        <CalendarModal
          visible
          value={value}
          min={min}
          max={max}
          onPick={(iso) => {
            onChange(iso)
            setOpen(false)
          }}
          onClear={() => {
            onChange('')
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
          testID={testID ? `${testID}-picker` : undefined}
        />
      )}
    </View>
  )
}
