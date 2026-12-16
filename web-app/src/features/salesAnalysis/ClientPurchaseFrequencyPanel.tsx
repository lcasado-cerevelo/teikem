// 2026-12-15 (requerimiento 14) — «Frecuencia de compra» en la ficha del cliente (solo informativo): compras en la ventana (3, 6 o 12 meses), promedio de
// días entre compras («Sin datos suficientes» con menos de dos días con compra), la última compra, los días desde ella y el total sin IVU. Se pinta con el
// módulo Órdenes de venta y `sales.view` o el Análisis de ventas (se protege solo: la ficha lo monta sin envoltorio).
import { useState } from 'react'
import { useAccess, useCanAny } from '../../kernel/access'
import { ModuleKeys } from '../../kernel/access/modules'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n/useT'
import { Panel } from '../../kernel/ui/Panel'
import { IconClock } from '../../kernel/ui/screenIcons'
import { Spinner } from '../../kernel/ui/Spinner'
import type { ClientDetail } from '../clients/clientRules'
import { FrequencyFacts, MonthsToggle } from './PurchaseFrequencyParts'
import { useClientPurchaseFrequency } from './purchaseFrequencyApi'
import { DEFAULT_FREQUENCY_MONTHS, avgDaysLabel, daysSinceLabel, type FrequencyMonths } from './purchaseFrequencyRules'
import { SALES_ANALYSIS_MANAGE, SALES_ANALYSIS_VIEW } from './salesAnalysisRules'

export function ClientPurchaseFrequencyPanel({ client }: { client: ClientDetail }) {
  const { modules } = useAccess()
  const canView = useCanAny('sales.view', SALES_ANALYSIS_VIEW, SALES_ANALYSIS_MANAGE)
  if (!modules.has(ModuleKeys.SalesOrders) || !canView || !client.publicId) return null
  return <FrequencyBody publicId={client.publicId} />
}

function FrequencyBody({ publicId }: { publicId: string }) {
  const t = useT()
  const f = useFormat()
  const [months, setMonths] = useState<FrequencyMonths>(DEFAULT_FREQUENCY_MONTHS)
  const q = useClientPurchaseFrequency(publicId, months)
  if (q.isError) return null
  const data = q.data
  const summary = data
    ? t('purchaseFrequency.summary', { orders: data.orderCount ?? 0, avg: avgDaysLabel(data, t, f.number), last: daysSinceLabel(data, t) })
    : undefined
  return (
    <Panel icon={<IconClock />} title={t('purchaseFrequency.title')} collapsible defaultCollapsed summary={summary} storageKey="clients.purchaseFrequency">
      <div className="pf-head">
        <MonthsToggle value={months} onChange={setMonths} idPrefix={`pf-client-${publicId}`} />
        {data && <p className="pf-window">{t('purchaseFrequency.windowRange', { from: f.date(data.from), to: f.date(data.to) })}</p>}
      </div>
      {!data ? <Spinner block label={t('common.loading')} /> : <FrequencyFacts data={data} />}
      {data?.historyUntil && (data.historyOrders ?? 0) > 0 && <p className="pf-note">{t('purchaseFrequency.historyUntil', { date: f.date(data.historyUntil) })}</p>}
      <p className="pf-note">{t('purchaseFrequency.help')}</p>
    </Panel>
  )
}
