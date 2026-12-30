// Un pedido mío (Lote 255), solo lectura: encabezado con su estatus, las líneas (pedido, despachado y por despachar), los totales, el historial de estatus y las facturas que ya lo incluyen. No hay ninguna acción:
// el pedido lo maneja la compañía. Un pedido de otro cliente responde igual que uno inexistente: «no encontrada».
// 2026-12-30 (precio por paquete en la oferta, caso O26): `lineSubtotal` es el NETO del renglón (importe − descuento por paquete) y `subtotal` ya trae el descuento
// restado. Si el pedido lleva descuento, cada renglón muestra precio por unidad, importe, descuento por paquete y neto, y el resumen el total del descuento; un
// pedido sin descuento se ve como siempre.
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Text, View } from 'react-native'

import { apiErrorMessage } from '../../kernel/api/client'
import { useT } from '../../kernel/i18n/useT'
import { CellText, DataTable, type Column } from '../../kernel/ui/desk'
import { useIsWide } from '../../kernel/ui/layout'
import { Button, Card, Chip, Muted, Notice, Screen, Spinner, Title, useColors } from '../../kernel/ui/ui'
import { useAsync } from '../../kernel/ui/useAsync'
import { invoiceTone } from '../invoices/invoiceRules'
import { formatDate, formatDateTime, formatMoney, formatQty } from '../format'
import { getSalesOrder } from '../portalApi'
import type { PortalSalesOrderDto } from '../portalApi'
import { salesOrderTone } from './salesOrderRules'

type Line = NonNullable<PortalSalesOrderDto['lines']>[number]

export function SalesOrderDetailScreen() {
  const colors = useColors()
  const wide = useIsWide()   // en escritorio no hay encabezado de pila: la pantalla trae su título y «← Atrás»
  const { t, lang } = useT()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const order = useAsync(() => getSalesOrder(String(id)), [id])
  const o = order.data
  const money = (n: number | null | undefined) => formatMoney(n, lang)
  const row = (label: string, value: string, bold = false) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 2 }}>
      <Muted>{label}</Muted>
      <Text style={{ color: colors.text, fontWeight: bold ? '800' : '600', flexShrink: 1, textAlign: 'right' }}>{value}</Text>
    </View>
  )
  const lines = o?.lines ?? []
  // el importe (cantidad × precio): lo manda el servidor; uno de antes no lo trae y es el neto más el descuento
  const gross = (l: Line) => l.lineAmount || (l.lineSubtotal ?? 0) + (l.discountAmount ?? 0)
  const hasDiscount = (o?.discountAmount ?? 0) > 0 || lines.some((l) => (l.discountAmount ?? 0) > 0)
  const orderDiscount = (o?.discountAmount ?? 0) > 0 ? o?.discountAmount ?? 0 : lines.reduce((s, l) => s + (l.discountAmount ?? 0), 0)
  const columns: Column<Line>[] = [
    { key: 'sku', title: t('salesOrders.line.sku'), width: 200, render: (l) => <CellText bold>{l.sku}</CellText> },
    { key: 'name', title: t('salesOrders.line.product'), flex: 2, render: (l) => <CellText>{l.productName}</CellText> },
    { key: 'ordered', title: t('salesOrders.line.ordered'), width: 100, align: 'right', render: (l) => <CellText align="right">{formatQty(l.qtyOrdered, lang)}</CellText> },
    { key: 'shipped', title: t('salesOrders.line.shipped'), width: 135, align: 'right', render: (l) => <CellText align="right">{formatQty(l.qtyShipped, lang)}</CellText> },
    { key: 'pending', title: t('salesOrders.line.pending'), width: 145, align: 'right', render: (l) => <CellText align="right" muted={!(l.qtyPending ?? 0)}>{formatQty(l.qtyPending, lang)}</CellText> },
    { key: 'price', title: t('salesOrders.line.price'), width: 110, align: 'right', render: (l) => <CellText align="right">{money(l.unitPrice)}</CellText> },
    { key: 'amount', title: t('salesOrders.line.amount'), width: 120, align: 'right', render: (l) => <CellText align="right" bold={!hasDiscount}>{money(gross(l))}</CellText> },
    ...(hasDiscount ? [
      { key: 'discount', title: t('salesOrders.line.discount'), width: 150, align: 'right', render: (l) => <CellText align="right" muted={!(l.discountAmount ?? 0)}>{(l.discountAmount ?? 0) > 0 ? `−${money(l.discountAmount)}` : money(0)}</CellText> },
      { key: 'net', title: t('salesOrders.line.net'), width: 120, align: 'right', render: (l) => <CellText align="right" bold>{money(l.lineSubtotal)}</CellText> },
    ] satisfies Column<Line>[] : []),
  ]

  return (
    <>
      <Stack.Screen options={{ title: o?.number ?? t('salesOrders.detailTitle'), headerShown: !wide }} />
      <Screen wide>
        {!!order.error && (
          <>
            <Notice>{apiErrorMessage(order.error)}</Notice>
            <Button title={t('common.retry')} variant="secondary" onPress={order.reload} />
          </>
        )}
        {order.loading && !o && <Spinner />}
        {!!o && (
          <>
            <Title>{o.number}</Title>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Chip label={o.statusLabel ?? o.status ?? ''} tone={salesOrderTone(o.status)} />
              {!!o.hasBackorder && <Chip label={t('salesOrders.backorder')} tone="warn" />}
            </View>
            <Card>
              {row(t('salesOrders.requestedLabel'), formatDate(o.requestedDate, lang))}
              {!!o.requiredDate && row(t('salesOrders.requiredLabel'), formatDate(o.requiredDate, lang))}
              {!!o.consigneeName && row(t('salesOrders.consigneeLabel'), o.consigneeName)}
              {!!o.parentNumber && row(t('salesOrders.parentLabel'), t('salesOrders.parentValue', { number: o.parentNumber }))}
            </Card>
            {wide ? (
              <DataTable columns={columns} rows={lines} keyOf={(l) => String(l.lineNo)} testID="salesorder-lines" />
            ) : (
              <Card>
                <Text style={{ fontWeight: '700', color: colors.text }}>{t('salesOrders.lines')}</Text>
                {lines.map((l) => (
                  <View key={l.lineNo} style={{ paddingVertical: 4 }}>
                    <Text style={{ color: colors.text, fontWeight: '600' }}>{l.productName}</Text>
                    <Muted>{`${l.sku} · ${t('salesOrders.line.summary', { ordered: formatQty(l.qtyOrdered, lang), shipped: formatQty(l.qtyShipped, lang), pending: formatQty(l.qtyPending, lang) })}`}</Muted>
                    <Muted>{`${formatQty(l.qtyOrdered, lang)} × ${money(l.unitPrice)} = ${money(gross(l))}`}</Muted>
                    {(l.discountAmount ?? 0) > 0 && <Muted>{t('salesOrders.line.discountSummary', { discount: `−${money(l.discountAmount)}`, net: money(l.lineSubtotal) })}</Muted>}
                  </View>
                ))}
              </Card>
            )}
            <Card>
              {hasDiscount && row(t('salesOrders.gross'), money((o.subtotal ?? 0) + orderDiscount))}
              {hasDiscount && row(t('salesOrders.discount'), `−${money(orderDiscount)}`)}
              {row(t('salesOrders.subtotal'), money(o.subtotal))}
              {row(t('salesOrders.tax'), money(o.taxAmount))}
              {(o.shippingCharge ?? 0) > 0 && row(t('salesOrders.shipping'), money((o.shippingCharge ?? 0) + (o.shippingTaxAmount ?? 0)))}
              {row(t('salesOrders.total'), money(o.total), true)}
            </Card>
            <Card>
              <Text style={{ fontWeight: '700', color: colors.text }}>{t('salesOrders.timeline')}</Text>
              {(o.timeline ?? []).length === 0 && <Muted>{t('salesOrders.noTimeline')}</Muted>}
              {(o.timeline ?? []).map((e, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 4 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 5, backgroundColor: colors.flow }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '600', color: colors.text }}>{e.statusLabel ?? e.status}</Text>
                    <Muted>{formatDateTime(e.changedAtUtc, lang)}</Muted>
                  </View>
                </View>
              ))}
            </Card>
            {(o.invoices ?? []).length > 0 && (
              <Card>
                <Text style={{ fontWeight: '700', color: colors.text }}>{t('salesOrders.invoices')}</Text>
                {(o.invoices ?? []).map((i) => (
                  <View key={i.publicId} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 4 }}>
                    <Text accessibilityRole="link" testID={`salesorder-invoice-${i.number}`} onPress={() => router.push({ pathname: '/invoice/[id]', params: { id: i.publicId as string } })} style={{ color: colors.link, fontWeight: '700' }}>{i.number}</Text>
                    <Chip label={i.statusLabel ?? i.status ?? ''} tone={invoiceTone(i.status)} />
                  </View>
                ))}
              </Card>
            )}
          </>
        )}
      </Screen>
    </>
  )
}
