// Las casillas «qué componentes de la tasa se eximen» (Estatal, Municipal…), con su nombre y porcentaje. Compartidas por la captura de la exención del cliente,
// su edición y el período de exención por temporada. Las opciones son los componentes de la tasa por omisión vigente; `keep` = los códigos ya guardados, para
// que no se pierdan si la tasa de hoy no los tiene.
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { useComponentOptions } from './useComponentOptions'

export interface ComponentChecksProps {
  value: readonly string[]
  onChange: (codes: string[]) => void
  keep?: readonly string[]
}

export function ComponentChecks({ value, onChange, keep }: ComponentChecksProps) {
  const t = useT()
  const f = useFormat()
  const options = useComponentOptions(keep)
  if (options.length === 0) return <p className="help" role="status">{t('tax.exemptions.noComponents')}</p>
  return (
    <div className="tax-scope-options" role="group" aria-label={t('tax.exemptions.components')}>
      {options.map((o) => (
        <label key={o.code} className="tax-check">
          <input type="checkbox" checked={value.includes(o.code)} onChange={(e) => onChange(e.target.checked ? [...value.filter((c) => c !== o.code), o.code] : value.filter((c) => c !== o.code))} />
          <span>{o.percent === null ? t('tax.exemptions.componentNotInRate', { name: o.name }) : t('tax.exemptions.componentOption', { name: o.name, pct: f.number(o.percent, { maximumFractionDigits: 4 }) })}</span>
        </label>
      ))}
    </div>
  )
}
