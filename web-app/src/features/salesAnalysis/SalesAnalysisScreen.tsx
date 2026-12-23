// Lote 241 — Análisis → Análisis de ventas (`/analytics/sales`, `sales.analysis.view|manage` + módulo SALES_ORDERS). Pestañas en
// `?tab=` (route = sin parámetro, rep, chain, movement, field, charts, setup; la sección de Configuración en `?sec=`): «Por ruta» (la vista por
// omisión, Lote 244), «Por representante» (el libro mensual del dueño), «Movimiento de productos» (su segundo libro), «Ruta del vendedor» (Lote 256: las
// jornadas de la app móvil; la jornada abierta en `?session=`), «Morosidad» (Lote 257: cuentas por cobrar del reporte de QuickBooks; sub-sección en `?sec=` y
// el cliente abierto en `?arClient=`), «Gráficos» (para presentar) y «Configuración». Arriba, el
// aviso del ESTADO del análisis (clientes sin representante, marcas sin línea, historial sin emparejar, sin fecha de corte o
// traslape, sin historial) con enlaces a la sección donde se arregla.
import { Link, useSearchParams } from 'react-router-dom'
import { Can, useCan } from '../../kernel/access'
import { useT } from '../../kernel/i18n/useT'
import { Tabs } from '../../kernel/ui/Tabs'
import { ByRepTab } from './ByRepTab'
import { ByRouteTab } from './ByRouteTab'
import { ChainSalesTab } from '../chains/ChainSalesTab'
import { ChartsTab } from './ChartsTab'
import { FieldRouteTab } from './FieldRouteTab'
import { MovementTab } from './MovementTab'
import { PurchaseFrequencyTab } from './PurchaseFrequencyTab'
import { ReceivablesTab } from './ReceivablesTab'
import { SetupTab } from './SetupTab'
import { VisitReportsTab } from './VisitReportsTab'
import { useSalesStatus } from './salesAnalysisApi'
import { statusIssues } from './salesAnalysisRules'
import './salesAnalysis.css'

// 2026-12-15 (requerimiento 14): «Frecuencia de compra» (`?tab=frequency`, la ventana en `?months=`)
// 2026-12-15 (requerimiento 1): «Informes de visitas» (`?tab=visits`; el informe abierto en `?seller=&day=`), solo con sales.visitreport.review
const SA_TABS = ['route', 'rep', 'chain', 'movement', 'field', 'frequency', 'visits', 'receivables', 'charts', 'setup'] as const
type SaTab = (typeof SA_TABS)[number]

export default function SalesAnalysisScreen() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') as SaTab | null
  const canReview = useCan('sales.visitreport.review')
  const tabs = SA_TABS.filter((k) => k !== 'visits' || canReview)
  const tab: SaTab = raw && tabs.includes(raw) ? raw : 'route'
  const setTab = (k: SaTab) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('sec')
        next.delete('session')
        next.delete('arClient')
        next.delete('months')
        next.delete('seller')
        next.delete('day')
        if (k === 'route') next.delete('tab')
        else next.set('tab', k)
        return next
      },
      { replace: true },
    )
  return (
    <div className="sa-screen">
      <div className="head sa-noprint">
        <div>
          <h1>{t('salesAnalysis.title')}</h1>
          <p>{t('salesAnalysis.subtitle')}</p>
        </div>
        <div className="act">
          <Can perm="sales.pricelist">
            <Link className="btn" to="/money/offer-suggestions">
              {t('offerSuggestions.open')}
            </Link>
          </Can>
        </div>
      </div>
      <StatusBanner />
      <div className="sa-noprint">
        <Tabs<SaTab>
          label={t('salesAnalysis.tabs.label')}
          value={tab}
          onChange={setTab}
          tabs={tabs.map((k) => ({ key: k, label: t(`salesAnalysis.tabs.${k}`) }))}
        />
      </div>
      {tab === 'route' ? <ByRouteTab /> : tab === 'rep' ? <ByRepTab /> : tab === 'chain' ? <ChainSalesTab /> : tab === 'movement' ? <MovementTab /> : tab === 'field' ? <FieldRouteTab /> : tab === 'frequency' ? <PurchaseFrequencyTab /> : tab === 'visits' ? <VisitReportsTab /> : tab === 'receivables' ? <ReceivablesTab /> : tab === 'charts' ? <ChartsTab /> : <SetupTab />}
    </div>
  )
}

/** Aviso del estado del análisis con enlaces a donde se arregla (solo si hay algo que arreglar). */
export function StatusBanner() {
  const t = useT()
  const status = useSalesStatus()
  const issues = statusIssues(status.data)
  if (issues.length === 0) return null
  return (
    <aside className="sa-status sa-noprint" aria-label={t('salesAnalysis.statusBanner.title')}>
      <strong>{t('salesAnalysis.statusBanner.title')}</strong>
      <ul>
        {issues.map((i) => (
          <li key={i.key}>
            <span>{t(`salesAnalysis.statusBanner.${i.key}`, { n: i.count })}</span>{' '}
            <Link to={`?tab=setup&sec=${i.section}`}>{t(i.key === 'clientsWithoutRoute' ? 'salesAnalysis.statusBanner.fix.clientsRoute' : `salesAnalysis.statusBanner.fix.${i.section}`)}</Link>
          </li>
        ))}
      </ul>
    </aside>
  )
}
