import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import type { AuthView, ExpiryView } from '@utils/authRequestRules';
import { Button, ErrorText, Help } from './ui';

// Lote 258 — el estado de la autorización por vencido de un pedido, con los colores de la paleta (claro y oscuro):
//  - AuthChip: el chip de «Mis pedidos» y del detalle: «Pendiente de autorización · Vence en N h» (ámbar), «Autorización rechazada» (rojo), «Solicitud vencida» (ámbar).
//  - AuthPanel: el detalle: pendiente = por qué no se edita, la nota y «Retirar solicitud» (con confirmación); rechazada = el motivo, quién y cómo volver a editar;
//    vencida = «Venció sin respuesta» y cómo volver a editar. Qué pintar lo decide orderAuthView() (utils/authRequestRules.ts).

type ChipTone = { color: string; icon: keyof typeof MaterialIcons.glyphMap; label: string };

function useTone(view: AuthView): ChipTone {
  const { t } = useTranslation();
  const { colors } = useTheme();
  if (view.status === 'PENDING') return { color: colors.warning, icon: 'hourglass-empty', label: t('SALES_AUTH.CHIP_PENDING') };
  if (view.status === 'REJECTED') return { color: colors.danger, icon: 'block', label: t('SALES_AUTH.CHIP_REJECTED') };
  return { color: colors.warning, icon: 'schedule', label: t('SALES_AUTH.CHIP_EXPIRED') };
}

/** «Vence en N h» / «Vence en menos de 1 h» / «Está por vencer». */
export function expiryText(t: (k: string, o?: Record<string, unknown>) => string, e: ExpiryView | null): string | null {
  if (!e) return null;
  if (e.kind === 'HOURS') return t('SALES_AUTH.EXPIRES_HOURS', { n: e.hours });
  return e.kind === 'UNDER_HOUR' ? t('SALES_AUTH.EXPIRES_UNDER_HOUR') : t('SALES_AUTH.EXPIRES_ANY_MOMENT');
}

/** El texto completo del chip (también para el lector de pantalla del renglón). */
export function authChipText(t: (k: string, o?: Record<string, unknown>) => string, view: AuthView): string {
  const label = view.status === 'PENDING' ? t('SALES_AUTH.CHIP_PENDING') : view.status === 'REJECTED' ? t('SALES_AUTH.CHIP_REJECTED') : t('SALES_AUTH.CHIP_EXPIRED');
  const exp = view.status === 'PENDING' ? expiryText(t, view.expiry) : null;
  return exp ? `${label} · ${exp}` : label;
}

export function AuthChip({ view }: { view: AuthView }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const tone = useTone(view);
  const exp = view.status === 'PENDING' ? expiryText(t, view.expiry) : null;
  return (
    <View style={[styles.pill, { borderColor: tone.color }]} testID={`auth-chip-${view.status.toLowerCase()}`}>
      <MaterialIcons name={tone.icon} size={15} color={tone.color} />
      <Text style={[styles.pillText, { color: tone.color }]}>{exp ? `${tone.label} · ${exp}` : tone.label}</Text>
    </View>
  );
}

export function AuthPanel({ view, number, busy, error, onWithdraw }: {
  view: AuthView;
  number: string;
  busy?: boolean;
  error?: string | null;
  /** Retirar la solicitud pendiente (sin él no se ofrece). */
  onWithdraw?: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const tone = useTone(view);
  const [confirming, setConfirming] = useState(false);
  return (
    <View style={[styles.panel, { borderColor: tone.color }]} testID={`auth-panel-${view.status.toLowerCase()}`} accessible={false}>
      <AuthChip view={view} />
      {view.status === 'PENDING' ? (
        <>
          <Text style={styles.body}>{t('SALES_AUTH.LOCKED')}</Text>
          {view.note ? <Help>{t('SALES_AUTH.YOUR_NOTE', { note: view.note })}</Help> : null}
          {onWithdraw && view.canWithdraw ? (
            confirming ? (
              <View style={styles.confirm} testID="auth-withdraw-confirm">
                <Text style={styles.strong} accessibilityRole="header">{t('SALES_AUTH.WITHDRAW_CONFIRM_TITLE')}</Text>
                <Text style={styles.body}>{t('SALES_AUTH.WITHDRAW_CONFIRM_BODY', { number })}</Text>
                <View style={styles.actions}>
                  <Button kind="outline" flex={1} label={t('COMMON.CANCEL')} onPress={() => setConfirming(false)} disabled={busy} />
                  <Button kind="danger" flex={1.2} label={t('SALES_AUTH.WITHDRAW_YES')} onPress={onWithdraw} busy={busy} testID="auth-withdraw-yes" />
                </View>
              </View>
            ) : (
              <Button kind="outline" label={t('SALES_AUTH.WITHDRAW')} onPress={() => setConfirming(true)} disabled={busy} testID="auth-withdraw" />
            )
          ) : null}
        </>
      ) : view.status === 'REJECTED' ? (
        <>
          <Text style={styles.strong} testID="auth-rejected-reason">{view.reason ? t('SALES_AUTH.REJECTED_REASON', { reason: view.reason }) : t('SALES_AUTH.REJECTED_NO_REASON')}</Text>
          {view.decidedBy ? <Help>{t('SALES_AUTH.REJECTED_BY', { name: view.decidedBy })}</Help> : null}
          <Text style={styles.body}>{t('SALES_AUTH.REJECTED_HOW')}</Text>
        </>
      ) : (
        <>
          <Text style={styles.strong}>{t('SALES_AUTH.EXPIRED_TEXT')}</Text>
          <Text style={styles.body}>{t('SALES_AUTH.EXPIRED_HOW')}</Text>
        </>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: colors.background },
  pillText: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  panel: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8, backgroundColor: colors.backgroundSecondary },
  body: { fontSize: 14, color: colors.text },
  strong: { fontSize: 14, fontWeight: '700', color: colors.text },
  confirm: { borderWidth: 1, borderColor: colors.danger, borderRadius: 10, padding: 10, gap: 6, backgroundColor: colors.background },
  actions: { flexDirection: 'row', gap: 10 },
});
