// Selector de idioma (es / en) del aparato: guarda la elección en este aparato y la manda al servidor (chooseLang).
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { LANGS, type Lang } from '../i18n/i18n'
import { chooseLang } from '../i18n/languagePreference'
import { useT } from '../i18n/useT'
import { colors, fontSize, radius, spacing } from './theme'

export function LanguageSelector() {
  const { t, lang } = useT()
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t('language.label')}>
      {LANGS.map((l: Lang) => (
        <Pressable
          key={l}
          accessibilityRole="radio"
          accessibilityState={{ selected: l === lang }}
          accessibilityLabel={t(`language.${l}`)}
          testID={`lang-${l}`}
          hitSlop={6}
          onPress={() => void chooseLang(l)}
          style={[styles.pill, l === lang && styles.pillActive]}
        >
          <Text style={[styles.text, l === lang && styles.textActive]}>{l.toUpperCase()}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
  pill: { minHeight: 40, minWidth: 56, paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, justifyContent: 'center', alignItems: 'center' },
  pillActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  text: { color: colors.muted, fontSize: fontSize.message, fontWeight: '700' },
  textActive: { color: colors.onStrong },
})
