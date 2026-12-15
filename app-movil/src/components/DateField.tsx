import { createElement, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useTranslation } from 'react-i18next';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { Text } from '@components/Text';
import { clearedDate, formatTypedDate, isBeforeMin, pickedValue, pickerStart } from '@utils/dateField';

// Campo de FECHA con calendario (regla del dueño: toda fecha se escribe O se escoge en el calendario). El valor es texto «AAAA-MM-DD» (vacío = sin fecha).
// En el teléfono: la caja se puede escribir (los guiones se ponen solos) y el ícono de calendario (y tocar el campo cuando está vacío) abre el selector nativo (diálogo en Android, calendario
// en línea en iOS) con la fecha mínima. En la web (recorrido visual) es un <input type="date">. «Quitar fecha» lo deja vacío.
// La validación de formato la pone quien lo usa (`error`); si la fecha escrita es anterior al mínimo, el campo lo avisa (sin bloquear).
// Requiere el módulo nativo @react-native-community/datetimepicker: un APK/IPA compilado antes de agregarlo no lo trae.
export default function DateField({ label, value, onChange, minimumDate, help, error, placeholder, testID }: {
  label: string;
  /** «AAAA-MM-DD» o vacío. */
  value: string;
  onChange: (value: string) => void;
  /** «AAAA-MM-DD»: el calendario no deja escoger antes (p. ej. hoy). */
  minimumDate?: string | null;
  help?: string | null;
  error?: string | null;
  placeholder?: string;
  testID?: string;
}) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const styles = useStyles(createStyles);
  const [iosOpen, setIosOpen] = useState(false);
  const id = testID ?? 'date-field';
  const early = !error && isBeforeMin(value, minimumDate);

  const open = () => {
    const start = pickerStart(value, minimumDate);
    const min = pickerStart('', minimumDate);
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: start,
        mode: 'date',
        minimumDate: min,
        onChange: (e: DateTimePickerEvent, d?: Date) => {
          if (e.type === 'set' && d) onChange(pickedValue(d, minimumDate));
        },
      });
    } else {
      setIosOpen((o) => !o);
    }
  };

  const clear = () => {
    setIosOpen(false);
    onChange(clearedDate());
  };

  const input = Platform.OS === 'web'
    ? createElement('input', {
      type: 'date',
      value,
      min: minimumDate ?? undefined,
      'aria-label': label,
      'data-testid': `${id}-input`,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      // campo vacío: tocarlo abre el calendario del navegador (como en el teléfono), no solo su ícono
      onClick: (e: { currentTarget: { value: string; showPicker?: () => void } }) => {
        if (e.currentTarget.value !== '' || typeof e.currentTarget.showPicker !== 'function') return;
        try { e.currentTarget.showPicker(); } catch { /* el navegador lo negó: queda el ícono */ }
      },
      // estilo DOM (no de React Native): mismas medidas y colores de la paleta que la caja del teléfono; el foco conserva el contorno del navegador
      style: {
        flex: 1, minWidth: 0, minHeight: 44, boxSizing: 'border-box', padding: '10px 12px', fontSize: 16, fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        border: `1px solid ${error ? colors.danger : colors.gray}`, borderRadius: 10, color: colors.text, backgroundColor: colors.background, colorScheme: scheme,
      },
    })
    : (
      <TextInput
        testID={`${id}-input`}
        value={value}
        onChangeText={(v) => onChange(formatTypedDate(v))}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        keyboardType="number-pad"
        maxLength={10}
        // campo vacío: al tocarlo sale el calendario (sin teclado); con una fecha escrita se puede editar a mano
        onFocus={() => { if (value === '') { Keyboard.dismiss(); open(); } }}
        accessibilityLabel={label}
        accessibilityHint={t('DATE_FIELD.TYPE_HINT')}
        style={[styles.input, styles.flex, error ? styles.inputError : null]}
      />
    );

  return (
    <View style={styles.field} testID={id}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {input}
        {Platform.OS !== 'web' ? (
          <Pressable
            testID={`${id}-open`}
            onPress={open}
            style={({ pressed }) => [styles.button, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={t('DATE_FIELD.OPEN', { label })}
            accessibilityState={{ expanded: Platform.OS === 'ios' ? iosOpen : undefined }}
          >
            <Ionicons name="calendar-outline" size={20} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
      {Platform.OS === 'ios' && iosOpen ? (
        <View style={styles.iosPanel}>
          <DateTimePicker
            testID={`${id}-picker`}
            value={pickerStart(value, minimumDate)}
            mode="date"
            display="inline"
            minimumDate={pickerStart('', minimumDate)}
            themeVariant={scheme === 'dark' ? 'dark' : 'light'}
            accentColor={colors.primary}
            onChange={(_e: DateTimePickerEvent, d?: Date) => { if (d) onChange(pickedValue(d, minimumDate)); }}
          />
          <Pressable onPress={() => setIosOpen(false)} style={styles.done} accessibilityRole="button" accessibilityLabel={t('DATE_FIELD.DONE')}>
            <Text style={styles.buttonText}>{t('DATE_FIELD.DONE')}</Text>
          </Pressable>
        </View>
      ) : null}
      {value !== '' ? (
        <Pressable testID={`${id}-clear`} onPress={clear} style={styles.clear} accessibilityRole="button" accessibilityLabel={t('DATE_FIELD.CLEAR_LABEL', { label })} hitSlop={8}>
          <Ionicons name="close-circle-outline" size={18} color={colors.primary} />
          <Text style={styles.clearText}>{t('DATE_FIELD.CLEAR')}</Text>
        </Pressable>
      ) : null}
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>
      ) : early ? (
        <Text style={styles.warn} accessibilityLiveRegion="polite">{t('DATE_FIELD.BEFORE_MIN')}</Text>
      ) : help ? (
        <Text style={styles.help}>{help}</Text>
      ) : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  field: { gap: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  flex: { flex: 1 },
  input: { borderWidth: 1, borderColor: colors.gray, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text, backgroundColor: colors.background },
  inputError: { borderColor: colors.danger },
  button: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.primary, borderRadius: 10, width: 44, minHeight: 44 },
  pressed: { opacity: 0.7 },
  buttonText: { fontSize: 15, fontWeight: '600', color: colors.primary },
  iosPanel: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 8, backgroundColor: colors.backgroundSecondary },
  done: { alignSelf: 'flex-end', paddingHorizontal: 12, paddingVertical: 8 },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingVertical: 4 },
  clearText: { fontSize: 14, fontWeight: '600', color: colors.primary },
  help: { fontSize: 12, color: colors.muted },
  warn: { fontSize: 13, color: colors.warning },
  error: { fontSize: 13, color: colors.danger },
});
