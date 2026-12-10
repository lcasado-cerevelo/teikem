import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import { useSalesOffline } from '@hooks/useSalesOffline';
import type { Colors } from '@constants/theme';
import { canStartLocalOrder } from '@utils/offlineSalesRules';
import { Badge, Button, Help, SwitchRow } from './ui';

// Lote 267 — el estado de las VENTAS SIN CONEXIÓN arriba del pedido y de «Mis pedidos»: con o sin señal, de cuándo son los datos descargados («Datos del 09/12
// 10:30 (hace 3 h)»), el aviso a las 12 h y el bloqueo a las 72 h (D4), el avance de la descarga, «Actualizar datos» (con señal) y, con señal y sin pedido
// empezado, «Tomar este pedido sin conexión». `compact` = una sola línea (en los pasos 2 a 4 del pedido).

/** «09/12 10:30» con el reloj del teléfono. */
export function stamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function OfflineBar({ tenantId, online, local, hasPermission, canToggle, preferLocal, onTogglePreferLocal, compact }: {
  tenantId: number;
  online: boolean;
  /** El pedido se está tomando en el teléfono (sin conexión). */
  local: boolean;
  /** La persona tiene sales.offline en esta compañía. */
  hasPermission: boolean;
  /** Se puede escoger «Tomar este pedido sin conexión» (con señal, sin pedido empezado). */
  canToggle?: boolean;
  preferLocal?: boolean;
  onTogglePreferLocal?: (v: boolean) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const { status, age, refresh } = useSalesOffline(hasPermission ? tenantId : 0);
  const dataLine = age.level === 'NONE' ? t('SALES_OFFLINE.NO_DATA') : t('SALES_OFFLINE.DATA_FROM', { date: stamp(age.downloadedAt ?? 0), hours: age.hours });

  if (compact) {
    if (!local) return null;
    return (
      <Text style={[styles.compact, age.level === 'BLOCKED' ? { color: colors.danger } : age.level === 'WARN' ? { color: colors.warning } : null]} testID="offline-compact">
        {`${t(online ? 'SALES_OFFLINE.MODE_LOCAL' : 'SALES_OFFLINE.OFFLINE')} · ${dataLine}`}
      </Text>
    );
  }

  const phase = status.phase ? t(`SALES_OFFLINE.PHASE.${status.phase}`) : '';
  return (
    <View style={styles.box} testID="offline-bar" accessibilityLabel={t('SALES_OFFLINE.TITLE')}>
      <View style={styles.top}>
        <View style={[styles.chip, { backgroundColor: online ? colors.online : colors.offline }]}>
          <Text style={styles.chipText}>{t(online ? 'SALES_OFFLINE.ONLINE' : 'SALES_OFFLINE.OFFLINE')}</Text>
        </View>
        {local ? <Badge label={t('SALES_OFFLINE.MODE_LOCAL')} testID="offline-mode-local" /> : null}
      </View>
      {!hasPermission ? (
        !online ? <Help>{t('SALES_OFFLINE.NO_PERMISSION')}</Help> : null
      ) : (
        <>
          <Text style={styles.data} testID="offline-age">{dataLine}</Text>
          {age.level === 'WARN' ? <Text style={[styles.note, { color: colors.warning }]} testID="offline-warn">{t('SALES_OFFLINE.AGE_WARN', { hours: age.warnAt })}</Text> : null}
          {age.level === 'BLOCKED' ? <Text style={[styles.note, { color: colors.danger }]} testID="offline-blocked">{t('SALES_OFFLINE.AGE_BLOCKED', { hours: age.maxAt })}</Text> : null}
          {status.running ? (
            <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={t('SALES_OFFLINE.DOWNLOADING', { percent: status.percent })} accessibilityValue={{ min: 0, max: 100, now: status.percent }}>
              <Text style={styles.data} testID="offline-progress">{`${t('SALES_OFFLINE.DOWNLOADING', { percent: status.percent })}${phase ? ` · ${phase}` : ''}`}</Text>
              <View style={styles.bar}><View style={[styles.fill, { width: `${status.percent}%` }]} /></View>
            </View>
          ) : null}
          {!status.running && status.error ? <Text style={[styles.note, { color: colors.danger }]}>{t(`SALES_OFFLINE.ERROR_${status.error}`)}</Text> : null}
          {online && !status.running ? <Button kind="outline" label={t('SALES_OFFLINE.UPDATE')} onPress={refresh} testID="offline-update" /> : null}
          {canToggle && onTogglePreferLocal && canStartLocalOrder(age) ? (
            <SwitchRow label={t('SALES_OFFLINE.PREFER_LOCAL')} help={t('SALES_OFFLINE.PREFER_LOCAL_HELP')} value={!!preferLocal} onChange={onTogglePreferLocal} />
          ) : null}
        </>
      )}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  box: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, gap: 6, backgroundColor: colors.backgroundSecondary },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  data: { fontSize: 13, color: colors.text },
  note: { fontSize: 13, fontWeight: '600' },
  compact: { fontSize: 12, color: colors.muted },
  progress: { gap: 4 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.gray, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.primary },
});
