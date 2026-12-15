import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { Button, Help } from '@components/sales/ui';
import { useIsOnline } from '@hooks/useIsOnline';
import { useStyles } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { PdfError, openOrderPdf } from '@services/salesPdf';
import { pdfErrorKey } from '@utils/salesPdfRules';

// 2026-12-15 (requerimiento 13 del plan de ventas y rutas) — en el detalle de una orden de «Mis pedidos»: «Ver PDF» (lo abre en el visor del teléfono para
// revisarlo) y «Compartir PDF» (la hoja del sistema: WhatsApp, correo…). El documento lo arma el servidor en el idioma de la app, así que sin señal los botones
// se apagan y lo dicen. Cada toque baja el PDF de nuevo (datos vigentes).
export default function OrderPdfActions({ tenantId, publicId, number }: { tenantId: number; publicId: string; number: string }) {
  const { t, i18n } = useTranslation();
  const styles = useStyles(createStyles);
  const online = useIsOnline();
  const [busy, setBusy] = useState<'VIEW' | 'SHARE' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (what: 'VIEW' | 'SHARE') => {
    setBusy(what);
    setError(null);
    try {
      await openOrderPdf(what, tenantId, publicId, number, i18n.language, t('SALES_PDF.SHARE_TITLE', { number }));
    } catch (e) {
      const err = e instanceof PdfError ? e : null;
      setError(t(pdfErrorKey(err ?? { status: 500 })));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.box} testID="order-pdf">
      <View style={styles.row}>
        <Button kind="outline" flex={1} label={t('SALES_PDF.VIEW')} onPress={() => void run('VIEW')} busy={busy === 'VIEW'} disabled={!online || busy !== null} testID="order-pdf-view" />
        <Button kind="outline" flex={1} label={t('SALES_PDF.SHARE')} onPress={() => void run('SHARE')} busy={busy === 'SHARE'} disabled={!online || busy !== null} testID="order-pdf-share" />
      </View>
      {busy ? <Help>{t('SALES_PDF.LOADING')}</Help> : !online ? <Help>{t('SALES_PDF.NEEDS_SIGNAL')}</Help> : error ? null : <Help>{t('SALES_PDF.HELP')}</Help>}
      {error ? <Text style={styles.error} accessibilityRole="alert" testID="order-pdf-error">{error}</Text> : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  box: { gap: 6 },
  row: { flexDirection: 'row', gap: 10 },
  error: { fontSize: 13, color: colors.danger },
});
