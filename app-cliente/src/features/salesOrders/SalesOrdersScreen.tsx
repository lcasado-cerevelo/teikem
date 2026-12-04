// Mis pedidos (Lote 255): las órdenes de venta del cliente de la sesión, solo lectura. Es del portal de todas las compañías con el módulo de órdenes de venta. Búsqueda (número del pedido o producto),
// estatus, fechas con rangos predefinidos, «Cargar más» (20 por página) y exportar TODO lo filtrado. Los borradores nunca llegan (el servidor no los manda).
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import { apiErrorMessage } from '../../kernel/api/client'
import { useT } from '../../kernel/i18n/useT'
import { CellText, DataTable, ExportButton, PageHeader, type Column } from '../../kernel/ui/desk'
import { csvDay, fetchAll, filtersSentence, runExport, type ExportFormat } from '../../kernel/ui/tableExport'
import { DateRangeFilter } from '../../kernel/ui/DateRangeFilter'
import { type DayRange, hasRange } from '../../kernel/ui/dateRanges'
import { useIsWide } from '../../kernel/ui/layout'
import { Button, Card, Chip, Field, Muted, Notice, Screen, Spinner, Title, useColors } from '../../kernel/ui/ui'
import { formatDate, formatMoney } from '../format'
import { listSalesOrders, PAGE_SIZE, type PortalSalesOrderListItemDto } from '../portalApi'
import { SALES_ORDER_FILTERS, salesOrderTone } from './salesOrderRules'

export function SalesOrdersScreen() {
  const colors = useColors()
  const { t, lang } = useT()
  const router = useRouter()
  const wide = useIsWide()
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<string>('')
  const [range, setRange] = useState<DayRange>({ from: '', to: '' })
  const [items, setItems] = useState<PortalSalesOrderListItemDto[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)

  // la búsqueda espera a que se deje de escribir
  useEffect(() => {
    const id = setTimeout(() => setQuery(search.trim()), 350)
    return () => clearTimeout(id)
  }, [search])

  const load = useCallback(
    async (skip: number) => {
      const mine = ++seq.current
      setLoading(true)
      setError(null)
      try {
        const page = await listSalesOrders({ search: query, status, range, skip, take: PAGE_SIZE })
        if (mine !== seq.current) return
        setItems((prev) => (skip === 0 ? (page.items ?? []) : [...prev, ...(page.items ?? [])]))
        setTotal(page.total ?? 0)
      } catch (e) {
        if (mine === seq.current) setError(apiErrorMessage(e))
      } finally {
        if (mine === seq.current) setLoading(false)
      }
    },
    [query, status, range],
  )

  useEffect(() => {
    void load(0)
  }, [load])

  const filtered = !!query || !!status || hasRange(range)
  const noneText = filtered ? t('salesOrders.noMatches') : t('salesOrders.empty')
  const open = (o: PortalSalesOrderListItemDto) => router.push({ pathname: '/sales-order/[id]', params: { id: o.publicId as string } })
  const columns: Column<PortalSalesOrderListItemDto>[] = [
    { key: 'number', title: t('salesOrders.col.number'), width: 130, render: (o) => <CellText bold>{o.number}</CellText>, csv: (o) => o.number },
    { key: 'date', title: t('salesOrders.col.date'), width: 120, render: (o) => <CellText>{formatDate(o.requestedDate, lang)}</CellText>, csv: (o) => csvDay(o.requestedDate) },
    { key: 'required', title: t('salesOrders.col.required'), width: 120, render: (o) => <CellText muted>{o.requiredDate ? formatDate(o.requiredDate, lang) : '—'}</CellText>, csv: (o) => (o.requiredDate ? csvDay(o.requiredDate) : '') },
    { key: 'lines', title: t('salesOrders.col.lines'), width: 80, align: 'right', render: (o) => <CellText align="right">{String(o.lineCount ?? 0)}</CellText>, csv: (o) => o.lineCount ?? 0 },
    { key: 'total', title: t('salesOrders.col.total'), flex: 1, align: 'right', render: (o) => <CellText align="right" bold>{formatMoney(o.total, lang)}</CellText>, csv: (o) => o.total },
    { key: 'status', title: t('salesOrders.col.status'), width: 170, render: (o) => <Chip label={o.statusLabel ?? o.status ?? ''} tone={salesOrderTone(o.status)} />, csv: (o) => o.statusLabel ?? o.status },
  ]
  // exportar: TODO lo que cumple el filtro (búsqueda, estatus y fechas), no solo lo cargado
  const exportAll = async (format: ExportFormat) => {
    const all = await fetchAll((skip, take) => listSalesOrders({ search: query, status, range, skip, take }))
    const filters = filtersSentence([!!query && t('table.fSearch', { q: query }), !!status && t('table.fStatus', { status: t(`salesOrders.filter.${status}`) }), hasRange(range) && t('table.fRange', { from: range.from || '…', to: range.to || '…' })])
    await runExport({ format, title: t('salesOrders.title'), columns, rows: all.items, filters })
  }

  const chips = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {SALES_ORDER_FILTERS.map((f) => (
        <Pressable key={f || 'all'} onPress={() => setStatus(f)} accessibilityRole="button" accessibilityState={{ selected: status === f }} testID={`salesorders-filter-${f || 'all'}`}
          style={{ paddingVertical: 6, paddingHorizontal: wide ? 14 : 12, borderRadius: 18, borderWidth: 1, borderColor: status === f ? colors.brand : colors.line, backgroundColor: status === f ? colors.brand : wide ? colors.card : 'transparent' }}>
          <Text style={{ color: status === f ? colors.onBrand : colors.text, fontWeight: '600' }}>{t(`salesOrders.filter.${f || 'all'}`)}</Text>
        </Pressable>
      ))}
    </View>
  )
  const errorBox = !!error && (
    <>
      <Notice>{error}</Notice>
      <Button title={t('common.retry')} variant="secondary" onPress={() => void load(0)} />
    </>
  )

  if (wide) {
    return (
      <Screen wide>
        <PageHeader title={t('salesOrders.title')} subtitle={total > 0 ? t('salesOrders.count', { n: total }) : t('salesOrders.readOnly')}>
          <View style={{ width: 300 }}>
            <Field label={t('salesOrders.search')} value={search} onChangeText={setSearch} placeholder={t('salesOrders.searchPlaceholder')} autoCapitalize="none" returnKeyType="search" testID="salesorders-search" />
          </View>
          <DateRangeFilter value={range} onChange={setRange} testID="salesorders-range" />
        </PageHeader>
        {chips}
        {errorBox}
        <DataTable columns={columns} rows={items} keyOf={(o) => String(o.publicId)} onRowPress={open} empty={loading ? undefined : noneText} total={loading && items.length === 0 ? undefined : total} onExport={exportAll} testID="salesorders-table" />
        {loading && <Spinner />}
        {!loading && items.length < total && <Button title={t('orders.loadMore', { shown: items.length, total })} variant="secondary" onPress={() => void load(items.length)} />}
      </Screen>
    )
  }

  return (
    <Screen wide>
      <Title>{t('salesOrders.title')}</Title>
      <Muted>{t('salesOrders.readOnly')}</Muted>
      <Field label={t('salesOrders.search')} value={search} onChangeText={setSearch} placeholder={t('salesOrders.searchPlaceholder')} autoCapitalize="none" returnKeyType="search" testID="salesorders-search" />
      <DateRangeFilter value={range} onChange={setRange} testID="salesorders-range" />
      {chips}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        {!loading && total > 0 ? <Muted>{t('table.count', { shown: items.length, total })}</Muted> : <View />}
        {total > 0 && <ExportButton onExport={exportAll} testID="salesorders-export" />}
      </View>
      {errorBox}
      {!loading && !error && items.length === 0 && <Muted>{noneText}</Muted>}
      {items.map((o) => (
        <Card key={o.publicId} onPress={() => open(o)}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '700', color: colors.text }}>{o.number}</Text>
            <Chip label={o.statusLabel ?? o.status ?? ''} tone={salesOrderTone(o.status)} />
          </View>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>{formatMoney(o.total, lang)}</Text>
          <Muted>{[formatDate(o.requestedDate, lang), t((o.lineCount ?? 0) === 1 ? 'salesOrders.lineCount.one' : 'salesOrders.lineCount.many', { n: o.lineCount ?? 0 })].join(' · ')}</Muted>
        </Card>
      ))}
      {loading && <Spinner />}
      {!loading && items.length < total && <Button title={t('orders.loadMore', { shown: items.length, total })} variant="secondary" onPress={() => void load(items.length)} />}
    </Screen>
  )
}
