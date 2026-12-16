// 2026-12-15 (requerimiento 14) — piezas de la frecuencia de compra que comparten la ficha del cliente y Análisis de ventas: el selector de la ventana
// (3, 6 o 12 meses, botones con aria-pressed) y los datos de un cliente (compras, promedio entre compras, última compra, días desde ella y total).
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n/useT'
import { Chip } from '../../kernel/ui/Chip'
import { useSaFormat } from './saFormat'
import { FREQUENCY_MONTHS, avgDaysLabel, daysSinceLabel, isDue, type FrequencyMonths, type PurchaseFrequency } from './purchaseFrequencyRules'
import './purchaseFrequency.css'

export function MonthsToggle({ value, onChange, idPrefix }: { value: FrequencyMonths; onChange: (m: FrequencyMonths) => void; idPrefix: string }) {
  const t = useT()
  return (
    <fieldset className="pf-months" aria-labelledby={`${idPrefix}-months`}>
      <legend id={`${idPrefix}-months`}>{t('purchaseFrequency.window')}</legend>
      <div className="seg sm">
        {FREQUENCY_MONTHS.map((m) => (
          <button key={m} type="button" className={value === m ? 'on' : undefined} aria-pressed={value === m} onClick={() => onChange(m)} data-testid={`${idPrefix}-m${m}`}>
            {t('purchaseFrequency.monthsOption', { n: m })}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/** Las cifras de la frecuencia de un cliente (la ficha y el detalle). */
export function FrequencyFacts({ data }: { data: PurchaseFrequency }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const due = isDue(data)
  return (
    <dl className="pf-facts" data-testid="pf-facts">
      <div>
        <dt>{t('purchaseFrequency.orders')}</dt>
        <dd>
          {f.number(data.orderCount ?? 0)}
          {(data.historyOrders ?? 0) > 0 && <span className="pf-sub">{t('purchaseFrequency.sourcesValue', { teikem: data.teikemOrders ?? 0, history: data.historyOrders ?? 0 })}</span>}
        </dd>
      </div>
      <div>
        <dt>{t('purchaseFrequency.avgDays')}</dt>
        <dd>
          {data.enoughData ? avgDaysLabel(data, t, f.number) : <span className="pf-muted" title={t('purchaseFrequency.notEnoughHelp')}>{t('purchaseFrequency.notEnough')}</span>}
        </dd>
      </div>
      <div>
        <dt>{t('purchaseFrequency.lastPurchase')}</dt>
        <dd>{data.lastPurchaseDate ? f.date(data.lastPurchaseDate) : <span className="pf-muted">{t('purchaseFrequency.never')}</span>}</dd>
      </div>
      <div>
        <dt>{t('purchaseFrequency.daysSince')}</dt>
        <dd>
          {daysSinceLabel(data, t)}
          {due && (
            <Chip tone="warn" title={t('purchaseFrequency.dueHelp')}>
              {t('purchaseFrequency.due')}
            </Chip>
          )}
        </dd>
      </div>
      <div>
        <dt>{t('purchaseFrequency.total')}</dt>
        <dd>{fm.money(data.totalAmount ?? 0)}</dd>
      </div>
    </dl>
  )
}
