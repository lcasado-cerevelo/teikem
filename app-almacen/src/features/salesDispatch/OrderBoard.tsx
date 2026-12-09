// Lote 265 — despacho POR ORDEN en la pistola: el listado de órdenes listas para despachar, en dos secciones («Hoy» / «Más tarde») y en el orden del tablero de la web, con un solo
// campo para ESCANEAR el número de la orden (o del documento de despacho DSP-#####) o ESCRIBIRLO: mientras se escribe la lista se filtra por número o cliente; al leer o aceptar un
// código que está en la lista, la orden se abre directo. Lo usan /exit-dispatch y /sales-dispatch cuando la compañía despacha por orden (sin avisos de salida mezclados ni
// «Recolectar juntos»).
import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useFormat } from '../../kernel/format/useFormat'
import { useT } from '../../kernel/i18n/useT'
import { ScanField } from '../../kernel/ui/ScanField'
import { vibrateError } from '../../kernel/ui/feedback'
import { colors, fontSize, radius, spacing } from '../../kernel/ui/theme'
import type { DispatchScope } from '../dispatch/dispatchScope'
import { listBoardOrders, type LocalSalesOrder } from './localSales'
import { boardSections, filterBoard, localToday, matchScanned } from './orderBoard'

export interface OrderBoardProps {
  warehousePublicId: string
  scope: DispatchScope
  myId: number | null
  /** Aviso del último envío (enviado, guardado sin señal). */
  notice?: string | null
  /** Error que viene de afuera (el servidor rechazó el último envío). */
  error?: string | null
  /** Cambia para volver a leer la copia local (después de enviar o sincronizar). */
  tick: number
  onOpen: (order: LocalSalesOrder) => void
  /** Lote 265: la fecha local del aparato (pruebas); por omisión, hoy. */
  today?: string
}

export function OrderBoard({ warehousePublicId, scope, myId, notice, error, tick, onOpen, today }: OrderBoardProps) {
  const { t } = useT()
  const f = useFormat()
  const [query, setQuery] = useState('')
  const [scanError, setScanError] = useState<string | null>(null)
  // tick fuerza releer la copia local.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const orders = useMemo(() => listBoardOrders(warehousePublicId, scope), [warehousePublicId, scope, tick])
  const day = today ?? localToday()
  const sections = useMemo(() => boardSections(filterBoard(orders, query), day), [orders, query, day])
  const ready = useMemo(() => boardSections(orders, day), [orders, day])
  const total = ready.today.length + ready.later.length
  const shown = sections.today.length + sections.later.length

  function scan(code: string) {
    const found = matchScanned(orders, code)
    if (!found) {
      setScanError(t('orderBoard.notFound', { code }))
      vibrateError()
      return
    }
    if (found.awaitingClientApproval) {
      setScanError(t('orderBoard.awaitingOne', { number: found.number }))
      vibrateError()
      return
    }
    setScanError(null)
    onOpen(found)
  }

  const card = (o: LocalSalesOrder) => (
    <Pressable
      key={o.id}
      accessibilityRole="button"
      accessibilityLabel={t('salesDispatch.openOrder', { number: o.number })}
      onPress={() => {
        setScanError(null)
        onOpen(o)
      }}
      style={({ pressed }) => [styles.card, o.isUrgent && styles.cardUrgent, pressed && styles.cardPressed]}
      testID={`board-order-${o.number}`}
    >
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{o.number}</Text>
        {o.isUrgent ? <Text style={styles.urgent}>{t('orderBoard.urgent')}</Text> : null}
      </View>
      <Text style={styles.help}>{[o.clientName, o.consigneeName].filter(Boolean).join(' · ')}</Text>
      <Text style={styles.help}>
        {o.zoneCode ? t('orderBoard.zone', { zone: [o.zoneCode, o.zoneGroupCode].filter(Boolean).join(' · ') }) : t('orderBoard.noZone')}
        {o.dispatchDate && o.dispatchDate.slice(0, 10) > day ? ' · ' + t('orderBoard.leavesOn', { date: f.date(o.dispatchDate.slice(0, 10)) }) : ''}
      </Text>
      <Text style={styles.help}>
        {t('salesDispatch.toDispatch', { qty: f.qty(o.reserved) })}
        {o.dispatchDocNumber ? ' · ' + o.dispatchDocNumber : ''}
      </Text>
      {o.assignedToUserId != null && o.assignedToUserId === myId ? <Text style={styles.mine}>{t('exitDispatch.assignedToYou')}</Text> : null}
    </Pressable>
  )

  return (
    <View style={styles.wrap}>
      <ScanField
        label={t('orderBoard.search')}
        help={t('orderBoard.searchHelp')}
        error={scanError ?? error ?? null}
        notice={notice ?? null}
        onSubmit={scan}
        onChangeValue={(text) => {
          setQuery(text)
          if (scanError) setScanError(null)
        }}
        testID="board-search"
      />
      {query.trim() ? <Text style={styles.help} testID="board-filter-count">{t('orderBoard.filtered', { n: shown, q: query.trim() })}</Text> : null}
      {total === 0 ? <Text style={styles.help}>{t('orderBoard.empty')}</Text> : null}

      <Text style={styles.section} accessibilityRole="header" testID="board-today">
        {t('orderBoard.today', { n: sections.today.length })}
      </Text>
      {sections.today.length === 0 ? <Text style={styles.help}>{t('orderBoard.todayEmpty')}</Text> : sections.today.map(card)}

      <Text style={styles.section} accessibilityRole="header" testID="board-later">
        {t('orderBoard.later', { n: sections.later.length })}
      </Text>
      {sections.later.length === 0 ? <Text style={styles.help}>{t('orderBoard.laterEmpty')}</Text> : sections.later.map(card)}

      {ready.awaiting > 0 ? <Text style={styles.help} testID="board-awaiting">{t('orderBoard.awaiting', { n: ready.awaiting })}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  help: { color: colors.muted, fontSize: fontSize.message },
  section: { color: colors.text, fontSize: fontSize.listTitle, fontWeight: '700', marginTop: spacing.sm },
  card: { gap: 2, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelAlt },
  cardUrgent: { borderColor: colors.warn, borderWidth: 2 },
  cardPressed: { backgroundColor: colors.panel },
  cardHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  cardTitle: { color: colors.text, fontSize: fontSize.label, fontWeight: '700', flexShrink: 1 },
  urgent: { color: colors.warn, fontSize: fontSize.message, fontWeight: '700' },
  mine: { color: colors.brand, fontSize: fontSize.message, fontWeight: '600' },
})
