import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { AUTH_NOTE_MAX, authNoteError } from '@utils/authRequestRules';
import { Button, Field, Help } from './ui';

// Lote 258 — lo que se pinta en el aviso del bloqueo (OverdueBlockedNotice.requestSlot) para quien NO autoriza vencidos:
//  - REQUEST: la explicación y «Pedir autorización»; al tocarlo, en la misma hoja, la nota opcional para quien autoriza (hasta 500 caracteres) y «Enviar».
//    Va en la misma tarjeta (no en otra hoja encima): en iOS una hoja no se abre mientras otra está abierta o cerrándose.
//  - PENDING: «Ya hay una solicitud pendiente para esta orden» y cómo cambiar el pedido (retirar la solicitud en «Mis pedidos»).
export default function AuthRequestSlot({ offer, busy, onSend }: {
  offer: 'REQUEST' | 'PENDING';
  busy: boolean;
  /** POST request-authorization con la nota (vacía = sin nota). */
  onSend: (note: string) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const noteErr = authNoteError(note);

  if (offer === 'PENDING') {
    return (
      <View style={styles.box} testID="auth-already-pending">
        <View style={styles.head}>
          <MaterialIcons name="hourglass-empty" size={18} color={colors.warning} />
          <Text style={[styles.strong, { color: colors.warning }]} accessibilityRole="alert">{t('SALES_AUTH.ALREADY_PENDING')}</Text>
        </View>
        <Help>{t('SALES_AUTH.ALREADY_PENDING_HELP')}</Help>
      </View>
    );
  }

  if (!writing) {
    return (
      <View style={styles.list}>
        <Text style={styles.body}>{t('SALES_AUTH.REQUEST_HELP')}</Text>
        <Button label={t('SALES_AUTH.REQUEST')} onPress={() => setWriting(true)} disabled={busy} testID="auth-request" />
      </View>
    );
  }

  const send = () => {
    setTried(true);
    if (noteErr) return;
    onSend(note);
  };
  return (
    <View style={styles.box} testID="auth-note-sheet">
      <Text style={styles.strong} accessibilityRole="header">{t('SALES_AUTH.REQUEST')}</Text>
      <Field
        label={t('SALES_AUTH.NOTE_LABEL')}
        value={note}
        onChangeText={setNote}
        placeholder={t('SALES_AUTH.NOTE_PLACEHOLDER')}
        multiline
        maxLength={AUTH_NOTE_MAX + 50}
        help={t('SALES_AUTH.NOTE_HELP', { max: AUTH_NOTE_MAX })}
        error={tried || note.length > AUTH_NOTE_MAX ? (noteErr ? t('SALES_AUTH.NOTE_TOO_LONG', { max: AUTH_NOTE_MAX }) : null) : null}
        testID="auth-note"
        autoFocus
      />
      <View style={styles.actions}>
        <Button kind="outline" flex={1} label={t('COMMON.CANCEL')} onPress={() => { setWriting(false); setTried(false); }} disabled={busy} />
        <Button flex={1.4} label={t('SALES_AUTH.SEND')} onPress={send} busy={busy} testID="auth-send" />
      </View>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  list: { gap: 10 },
  box: { borderWidth: 1, borderColor: colors.gray, borderRadius: 10, padding: 10, gap: 8, backgroundColor: colors.backgroundSecondary },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  strong: { fontSize: 15, fontWeight: '700', color: colors.text, flexShrink: 1 },
  body: { fontSize: 14, color: colors.text },
  actions: { flexDirection: 'row', gap: 10 },
});
