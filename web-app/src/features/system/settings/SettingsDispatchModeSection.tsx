// Lote 263 — Ajustes → Operación → Ventas → «Modo de despacho» (admin.tenant, módulo SALES_ORDERS): por lotes (BATCH, el de siempre y el valor por omisión)
// o por orden (ORDER). En este lote el modo solo se guarda y se muestra; el tablero de despacho (Lote 264) y la pistola (Lote 265) lo leen. La zona y el día de
// despacho se calculan igual en los dos modos. Se guarda con PUT /tenant/settings (`salesDispatchMode`); el 400 del servidor sale bajo el selector, tal cual.
import { useState } from 'react'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useT } from '../../../kernel/i18n'
import { Panel, toast } from '../../../kernel/ui'
import { IconCart } from '../../../kernel/ui/screenIcons'
import { useSaveTenantSettings, type TenantSettingsDto } from '../tenantSettingsApi'
import { dispatchModeOf, SALES_DISPATCH_MODES, type SalesDispatchMode } from './dispatchMode'

export function SettingsDispatchModeSection({ settings, canEdit }: { settings: TenantSettingsDto; canEdit: boolean }) {
  const t = useT()
  const save = useSaveTenantSettings()
  const saved = dispatchModeOf(settings)
  const [mode, setMode] = useState<SalesDispatchMode>(saved)
  const [error, setError] = useState<string | null>(null)

  // al cambiar lo guardado (otra pestaña, recarga) el borrador vuelve a lo guardado
  const [prev, setPrev] = useState(saved)
  if (prev !== saved) {
    setPrev(saved)
    setMode(saved)
  }

  const submit = async () => {
    setError(null)
    try {
      await save.mutateAsync({ salesDispatchMode: mode })
      toast.success(t('salesZone.mode.saved'))
    } catch (e) {
      const p = applyProblemDetails(e)
      setError(p.errors?.salesDispatchMode?.[0] ?? p.title)
    }
  }

  return (
    <Panel className="szn-mode-panel" icon={<IconCart />} title={t('salesZone.mode.title')} subtitle={t('salesZone.mode.subtitle')}>
      <fieldset className="set-fs" disabled={!canEdit}>
        <div className="f">
          <label htmlFor="set-dsp-mode">{t('salesZone.mode.label')}</label>
          <select
            id="set-dsp-mode"
            value={mode}
            aria-invalid={error ? true : undefined}
            aria-describedby={`set-dsp-mode-help${error ? ' set-dsp-mode-err' : ''}`}
            onChange={(e) => {
              setError(null)
              setMode(e.target.value === 'ORDER' ? 'ORDER' : 'BATCH')
            }}
          >
            {SALES_DISPATCH_MODES.map((m) => (
              <option key={m} value={m}>
                {t(`salesZone.mode.options.${m}`)}
              </option>
            ))}
          </select>
          <p className="help" id="set-dsp-mode-help">
            {t(`salesZone.mode.help.${mode}`)}
          </p>
          {error && (
            <p className="ferr" id="set-dsp-mode-err" role="alert">
              {error}
            </p>
          )}
        </div>
        <p className="help">{t('salesZone.mode.note')}</p>
      </fieldset>
      {canEdit && (
        <div className="set-actions">
          <button type="button" className="btn" disabled={mode === saved || save.isPending} onClick={() => (setMode(saved), setError(null))}>
            {t('system.settings.discard')}
          </button>
          <button type="button" className="btn flow" disabled={mode === saved || save.isPending} onClick={() => void submit()}>
            {save.isPending ? t('system.settings.saving') : t('system.settings.save')}
          </button>
        </div>
      )}
    </Panel>
  )
}
