import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { useAccess } from '@hooks/access';
import { PAYMENT_NOTE_MAX, type OptionView, type PaymentView } from '@utils/paymentOptionsRules';
import { needsApprovalNotice } from '@utils/paymentTermAuthRules';
import { Badge, Choice, Field, Help } from './ui';

// Lote 260 — el selector de FORMA DE PAGO del asistente «Nuevo pedido» cuando el catálogo del pedido trae las formas del cliente. Sin sales.payment.loosen: solo
// las iguales o más estrictas que la del perfil (con la del cliente escogida); con una sola, de solo lectura con su explicación. Con el permiso: todas, las más
// flexibles con el distintivo ámbar «Más flexible», y al escoger una de esas, el «Motivo» obligatorio (hasta 300) que viaja en paymentChangeNote. Una forma más
// flexible ya guardada en el borrador se conserva (sin pedir motivo otra vez: el servidor no revisa lo que no cambia). Qué pintar lo decide paymentView()
// (utils/paymentOptionsRules.ts). Colores de la paleta del tema (claro y oscuro).
export default function PaymentOptionsPicker({ view, loading, note, onNote, onPick, noteError, keptNote }: {
  view: PaymentView;
  /** El catálogo del cliente se está cargando (no se pinta la lista larga mientras tanto). */
  loading: boolean;
  note: string;
  onNote: (text: string) => void;
  onPick: (option: OptionView) => void;
  /** El error del motivo (validación local o el 400 del servidor, tal cual). */
  noteError?: string | null;
  /** El motivo que ya tiene guardado la orden (terms.paymentChangeNote). */
  keptNote?: string | null;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const canApprove = useAccess().can('sales.payment.approve');   // 2026-12-15: sin él, el término distinto queda pendiente de aprobación al enviar

  if (loading) {
    return (
      <View style={styles.loading} accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.primary} />
        <Help>{t('SALES_ORDER.PAYMENT_OPTIONS.LOADING')}</Help>
      </View>
    );
  }

  const clientTerm = view.clientTermLabel ? t('SALES_ORDER.PAYMENT_OPTIONS.CLIENT_TERM', { term: view.clientTermLabel }) : t('SALES_ORDER.PAYMENT_OPTIONS.CLIENT_NO_TERM');
  const looser = t('SALES_ORDER.PAYMENT_OPTIONS.LOOSER');
  const kept = t('SALES_ORDER.PAYMENT_OPTIONS.KEPT');
  const fixed = view.mode === 'FIXED' ? view.options[0] ?? null : null;

  return (
    <View style={styles.block} testID={`payment-options-${view.mode.toLowerCase()}`}>
      <Text style={styles.clientTerm} testID="payment-client-term">{clientTerm}</Text>
      <Help>{t(`SALES_ORDER.PAYMENT_OPTIONS.${view.mode === 'FULL' ? 'FULL' : view.mode === 'FIXED' ? 'FIXED' : 'SHORT'}_HELP`)}</Help>

      {view.mode === 'FIXED' ? (
        fixed ? (
          <View style={styles.fixed} accessible accessibilityRole="text" accessibilityLabel={[fixed.label, fixed.isKept ? kept : null].filter(Boolean).join('. ')} testID="payment-fixed">
            <Text style={styles.fixedLabel}>{fixed.label}</Text>
            {fixed.isKept ? <Badge tone="caution" label={kept} /> : null}
          </View>
        ) : (
          <Help>{t('SALES_ORDER.PAYMENT_OPTIONS.NONE_AVAILABLE')}</Help>
        )
      ) : (
        <View style={styles.block} accessibilityRole="radiogroup" accessibilityLabel={t('SALES_ORDER.CLIENT.PAYMENT')}>
          {view.options.map((o) => {
            const tag = o.isKept ? kept : o.isLooser ? looser : null;
            return (
              <Choice
                key={o.key}
                testID={`payment-option-${o.key}`}
                label={o.label}
                selected={view.selected?.key === o.key}
                onPress={() => onPick(o)}
                badge={tag ? <Badge tone="caution" label={tag} /> : null}
                badgeText={tag}
              />
            );
          })}
        </View>
      )}

      {needsApprovalNotice(!!view.selected?.isLooser && !view.selected?.isKept, canApprove) ? (
        <View testID="payment-needs-approval"><Help>{t('SALES_ORDER.PAYMENT_OPTIONS.NEEDS_APPROVAL')}</Help></View>
      ) : null}
      {view.noteMode === 'EDIT' ? (
        <Field
          testID="payment-note"
          label={t('SALES_ORDER.PAYMENT_OPTIONS.NOTE_LABEL')}
          required
          value={note}
          onChangeText={onNote}
          multiline
          maxLength={PAYMENT_NOTE_MAX}
          placeholder={t('SALES_ORDER.PAYMENT_OPTIONS.NOTE_PLACEHOLDER')}
          help={t('SALES_ORDER.PAYMENT_OPTIONS.NOTE_HELP', { n: note.length, max: PAYMENT_NOTE_MAX })}
          error={noteError ?? null}
        />
      ) : null}
      {view.noteMode === 'KEPT' ? (
        <View style={styles.keptBox} testID="payment-note-kept">
          <Help>{t('SALES_ORDER.PAYMENT_OPTIONS.KEPT_HELP')}</Help>
          {keptNote ? <Text style={styles.keptNote}>{t('SALES_ORDER.PAYMENT_OPTIONS.NOTE_KEPT', { note: keptNote })}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  block: { gap: 8 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  clientTerm: { fontSize: 14, fontWeight: '600', color: colors.text },
  fixed: { gap: 4, borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, backgroundColor: colors.backgroundSecondary },
  fixedLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
  keptBox: { gap: 4, borderWidth: 1, borderColor: colors.warning, borderRadius: 12, padding: 10, backgroundColor: colors.backgroundSecondary },
  keptNote: { fontSize: 13, color: colors.text },
});
