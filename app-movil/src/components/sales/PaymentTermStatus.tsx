import { StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import type { TermView } from '@utils/paymentTermAuthRules';
import { expiryText } from './AuthStatus';
import { Help } from './ui';

// 2026-12-15 (requerimiento 2) — el cambio de término de pago de un pedido, con los colores de la paleta (claro y oscuro):
//  - TermChip: el chip de «Mis pedidos» y del detalle: «Pendiente de autorización del cambio de término · Vence en N h» (ámbar), «Cambio de término rechazado» (rojo),
//    «Cambio de término aprobado» (verde), «Cambio de término sin respuesta» (ámbar).
//  - TermPanel: el detalle: pendiente = qué se pidió, que la orden sigue su curso pero no se despacha ni se factura, y el motivo; rechazado = el motivo y que volvió
//    a la forma de pago del cliente; aprobado / sin respuesta = una línea. Qué pintar lo decide paymentTermView() (utils/paymentTermAuthRules.ts).

type Tone = { color: string; icon: keyof typeof MaterialIcons.glyphMap; key: string };

function useTone(view: TermView): Tone {
  const { colors } = useTheme();
  if (view.status === 'PENDING') return { color: colors.warning, icon: 'hourglass-empty', key: 'SALES_TERM_AUTH.CHIP_PENDING' };
  if (view.status === 'REJECTED') return { color: colors.danger, icon: 'block', key: 'SALES_TERM_AUTH.CHIP_REJECTED' };
  if (view.status === 'APPROVED') return { color: colors.primary, icon: 'check-circle-outline', key: 'SALES_TERM_AUTH.CHIP_APPROVED' };
  return { color: colors.warning, icon: 'schedule', key: 'SALES_TERM_AUTH.CHIP_EXPIRED' };
}

/** El texto completo del chip (también para el lector de pantalla del renglón). */
export function termChipText(t: (k: string, o?: Record<string, unknown>) => string, view: TermView): string {
  const label = t(view.status === 'PENDING' ? 'SALES_TERM_AUTH.CHIP_PENDING' : view.status === 'REJECTED' ? 'SALES_TERM_AUTH.CHIP_REJECTED' : view.status === 'APPROVED' ? 'SALES_TERM_AUTH.CHIP_APPROVED' : 'SALES_TERM_AUTH.CHIP_EXPIRED');
  const exp = view.status === 'PENDING' ? expiryText(t, view.expiry) : null;
  return exp ? `${label} · ${exp}` : label;
}

export function TermChip({ view }: { view: TermView }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const tone = useTone(view);
  return (
    <View style={[styles.pill, { borderColor: tone.color }]} testID={`term-chip-${view.status.toLowerCase()}`}>
      <MaterialIcons name={tone.icon} size={15} color={tone.color} />
      <Text style={[styles.pillText, { color: tone.color }]}>{termChipText(t, view)}</Text>
    </View>
  );
}

export function TermPanel({ view }: { view: TermView }) {
  const { t } = useTranslation();
  const styles = useStyles(createStyles);
  const tone = useTone(view);
  return (
    <View style={[styles.panel, { borderColor: tone.color }]} testID={`term-panel-${view.status.toLowerCase()}`}>
      <TermChip view={view} />
      {view.status === 'PENDING' ? (
        <>
          <Text style={styles.body}>{t('SALES_TERM_AUTH.PENDING_TEXT', { term: view.term, client: view.client })}</Text>
          {view.note ? <Help>{t('SALES_TERM_AUTH.REASON', { note: view.note })}</Help> : null}
        </>
      ) : view.status === 'REJECTED' ? (
        <>
          <Text style={styles.strong} testID="term-rejected-reason">
            {view.reason ? t('SALES_TERM_AUTH.REJECTED_REASON', { term: view.term, reason: view.reason }) : t('SALES_TERM_AUTH.REJECTED_NO_REASON', { term: view.term })}
          </Text>
          {view.decidedBy ? <Help>{t('SALES_AUTH.REJECTED_BY', { name: view.decidedBy })}</Help> : null}
          <Text style={styles.body}>{t('SALES_TERM_AUTH.BACK_TO_CLIENT', { client: view.client })}</Text>
        </>
      ) : view.status === 'APPROVED' ? (
        <Text style={styles.body}>{t('SALES_TERM_AUTH.APPROVED_TEXT', { term: view.term })}</Text>
      ) : (
        <Text style={styles.body}>{t('SALES_TERM_AUTH.EXPIRED_TEXT', { term: view.term, client: view.client })}</Text>
      )}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: colors.background },
  pillText: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  panel: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8, backgroundColor: colors.backgroundSecondary },
  body: { fontSize: 14, color: colors.text },
  strong: { fontSize: 14, fontWeight: '700', color: colors.text },
});
