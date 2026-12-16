// 2026-12-15 (requerimiento 14) — «Análisis de ventas › Frecuencia de compra» (`?tab=frequency`; sales.analysis.view|manage + SALES_ORDERS): los clientes
// activos con alguna compra, los que llevan más días sin comprar primero. Ventana de 3, 6 o 12 meses (`?months=`), filtro de ruta de venta y buscador libre;
// tarjetas (clientes, con datos suficientes, a los que ya les toca comprar, total) y la tabla (exporta CSV, PDF y Excel con el menú de la tabla). Sin
// sales.viewall, el servidor solo trae los clientes del usuario (se avisa). Solo lectura.
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Can } from '../../kernel/access'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n/useT'
import { Chip } from '../../kernel/ui/Chip'
import { DataTable, type DataColumn } from '../../kernel/ui/DataTable'
import { EmptyState } from '../../kernel/ui/EmptyState'
import { Filters, SelectFilter } from '../../kernel/ui/Filters'
import { Panel } from '../../kernel/ui/Panel'
import { QBox } from '../../kernel/ui/QBox'
import { Spinner } from '../../kernel/ui/Spinner'
import { MonthsToggle } from './PurchaseFrequencyParts'
import { usePurchaseFrequencyList } from './purchaseFrequencyApi'
import { avgDaysLabel, avgSortValue, daysSinceLabel, isDue, matchesClient, parseMonths, type FrequencyMonths, type PurchaseFrequency } from './purchaseFrequencyRules'
import { useSalesRoutes } from './salesAnalysisApi'
import { KpiTiles, QueryError } from './SaParts'
import { useSaFormat } from './saFormat'
import './purchaseFrequency.css'

const NO_ROWS: never[] = []
const K = 'purchaseFrequency'

export function PurchaseFrequencyTab() {
  const t = useT()
  return (
    <Can perm="sales.analysis.view|sales.analysis.manage" fallback={<p className="note" role="alert">{t(`${K}.noAccess`)}</p>}>
      <FrequencyBody />
    </Can>
  )
}

function FrequencyBody() {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const [params, setParams] = useSearchParams()
  const months = parseMonths(params.get('months'))
  const setMonths = (m: FrequencyMonths) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('months', String(m))
        return next
      },
      { replace: true },
    )
  const [routeId, setRouteId] = useState('')
  const [q, setQ] = useState('')
  const list = usePurchaseFrequencyList(months, routeId)
  const routes = useSalesRoutes()
  const routeOptions = useMemo(() => (routes.data ?? []).map((r) => ({ value: String(r.id ?? ''), label: r.name ?? '' })), [routes.data])
  const all = list.data?.items ?? NO_ROWS
  const rows = useMemo(() => all.filter((x) => matchesClient(q, x)), [all, q])

  const columns = useMemo<DataColumn<PurchaseFrequency>[]>(
    () => [
      { id: 'code', header: t(`${K}.col.code`), cell: (r) => <span className="mono">{r.clientCode}</span>, sortValue: (r) => r.clientCode ?? '', exportValue: (r) => r.clientCode ?? '' },
      { id: 'client', header: t(`${K}.col.client`), cell: (r) => r.clientName ?? '', sortValue: (r) => r.clientName ?? '', card: 'title' },
      { id: 'orders', header: t(`${K}.orders`), cell: (r) => f.number(r.orderCount ?? 0), sortValue: (r) => r.orderCount ?? 0, align: 'end', exportValue: (r) => r.orderCount ?? 0 },
      {
        id: 'avg',
        header: t(`${K}.avgDays`),
        cell: (r) => (r.enoughData ? avgDaysLabel(r, t, f.number) : <span className="pf-muted" title={t(`${K}.notEnoughHelp`)}>{t(`${K}.notEnough`)}</span>),
        sortValue: avgSortValue,
        align: 'end',
        exportValue: (r) => (r.enoughData ? (r.avgDaysBetween ?? null) : t(`${K}.notEnough`)),
      },
      { id: 'last', header: t(`${K}.lastPurchase`), cell: (r) => (r.lastPurchaseDate ? f.date(r.lastPurchaseDate) : '—'), sortValue: (r) => r.lastPurchaseDate ?? null, exportValue: (r) => (r.lastPurchaseDate ? f.date(r.lastPurchaseDate) : '') },
      {
        id: 'since',
        header: t(`${K}.daysSince`),
        cell: (r) => (
          <span className="pf-since">
            {daysSinceLabel(r, t)}
            {isDue(r) && (
              <Chip tone="warn" title={t(`${K}.dueHelp`)}>
                {t(`${K}.due`)}
              </Chip>
            )}
          </span>
        ),
        sortValue: (r) => r.daysSinceLast ?? null,
        align: 'end',
        exportValue: (r) => r.daysSinceLast ?? null,
      },
      { id: 'total', header: t(`${K}.total`), cell: (r) => fm.money(r.totalAmount ?? 0), sortValue: (r) => r.totalAmount ?? 0, align: 'end', exportValue: (r) => r.totalAmount ?? 0 },
      {
        id: 'source',
        header: t(`${K}.col.source`),
        cell: (r) => ((r.historyOrders ?? 0) > 0 ? t(`${K}.sourcesValue`, { teikem: r.teikemOrders ?? 0, history: r.historyOrders ?? 0 }) : t(`${K}.sourceTeikem`)),
        sortValue: (r) => r.historyOrders ?? 0,
      },
    ],
    [t, f, fm],
  )

  const due = rows.filter(isDue).length
  const enough = rows.filter((r) => r.enoughData).length
  return (
    <div className="sa-tab pf-tab">
      <div className="sa-toolbar sa-noprint">
        <Filters label={t(`${K}.filters`)} onClear={routeId || q ? () => (setRouteId(''), setQ('')) : undefined}>
          <MonthsToggle value={months} onChange={setMonths} idPrefix="pf-tab" />
          <SelectFilter label={t(`${K}.col.route`)} value={routeId} onChange={setRouteId} options={routeOptions} allLabel={t(`${K}.allRoutes`)} />
        </Filters>
      </div>
      {list.isError ? (
        <QueryError error={list.error} />
      ) : !list.data ? (
        <Spinner block label={t('common.loading')} />
      ) : (
        <>
          <KpiTiles
            label={t(`${K}.kpis`)}
            loading={list.isFetching}
            items={[
              { key: 'clients', label: t(`${K}.kpi.clients`), value: f.number(rows.length) },
              { key: 'enough', label: t(`${K}.kpi.enough`), value: f.number(enough) },
              { key: 'due', label: t(`${K}.kpi.due`), value: f.number(due), tone: due > 0 ? 'below' : 'none' },
              { key: 'total', label: t(`${K}.kpi.total`), value: fm.money(rows.reduce((s, r) => s + (r.totalAmount ?? 0), 0)) },
            ]}
          />
          <Panel
            title={t(`${K}.title`)}
            subtitle={t(`${K}.windowRange`, { from: f.date(list.data.from), to: f.date(list.data.to) })}
            badge={rows.length}
            flush
          >
            <div className="qrow pf-qrow">
              <QBox value={q} onChange={setQ} placeholder={t(`${K}.search`)} />
            </div>
            {list.data.restricted && (
              <p className="pf-note pf-restricted" role="status">
                {t(`${K}.restricted`)}
              </p>
            )}
            <DataTable
              label={t(`${K}.title`)}
              columns={columns}
              rows={rows}
              rowKey={(r) => r.clientPublicId ?? String(r.clientId)}
              rowClassName={(r) => (isDue(r) ? 'pf-due' : undefined)}
              empty={<EmptyState title={t(`${K}.empty`)} body={t(`${K}.emptyBody`)} />}
            />
            <p className="pf-note pf-foot">{t(`${K}.help`)}</p>
          </Panel>
        </>
      )}
    </div>
  )
}
