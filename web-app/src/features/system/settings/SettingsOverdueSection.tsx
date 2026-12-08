// Lote 257 — Ajustes → Operación → Ventas → «Clientes con facturas vencidas» (admin.tenant, módulo SALES_ORDERS): si las órdenes de venta nuevas de un cliente con
// facturas vencidas se dejan pasar (Apagado), solo avisan o se bloquean; los días de gracia (con días de crédito y con términos inmediatos: cheque, ACH, efectivo),
// el monto vencido mínimo que cuenta y la edad máxima del reporte de cobros de QuickBooks (más viejo, no bloquea: solo avisa). Cada cliente puede tener su excepción
// en su ficha (Cuentas por cobrar → «Bloqueo por vencido»). Lote 258: «Horas para que caduque una solicitud de autorización» (1–720; al caducar, la orden vuelve a
// ser editable y se avisa al vendedor). Se guarda con PUT /tenant/settings; los errores del servidor salen tal cual.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useT } from '../../../kernel/i18n'
import { Panel, toast } from '../../../kernel/ui'
import { IconCash } from '../../../kernel/ui/screenIcons'
import { useSaveTenantSettings, type TenantSettingsDto } from '../tenantSettingsApi'
import { OVERDUE_MODES, overdueDraftOf, overdueIssues, overdueRequest, sameOverdueDraft, type OverdueDraft, type OverdueField } from './overdueSettings'

const K = 'system.settings.overdue'

export function SettingsOverdueSection({ settings, canEdit }: { settings: TenantSettingsDto; canEdit: boolean }) {
  const t = useT()
  const save = useSaveTenantSettings()
  const saved = overdueDraftOf(settings)
  const [draft, setDraft] = useState<OverdueDraft>(saved)
  const [issues, setIssues] = useState<Partial<Record<OverdueField, string>>>({})
  const [error, setError] = useState<string | null>(null)

  // al cambiar lo guardado (otra pestaña, recarga) el borrador vuelve a lo guardado
  const savedKey = JSON.stringify(saved)
  const [prevKey, setPrevKey] = useState(savedKey)
  if (prevKey !== savedKey) {
    setPrevKey(savedKey)
    setDraft(saved)
  }

  const dirty = !sameOverdueDraft(draft, saved)
  const set = (patch: Partial<OverdueDraft>) => {
    setError(null)
    setIssues({})
    setDraft((d) => ({ ...d, ...patch }))
  }

  const submit = async () => {
    const found = overdueIssues(draft)
    if (Object.keys(found).length > 0) {
      setIssues(Object.fromEntries(Object.entries(found).map(([k, v]) => [k, t(`${K}.errors.${v}`)])))
      return
    }
    setError(null)
    try {
      await save.mutateAsync(overdueRequest(draft))
      toast.success(t(`${K}.saved`))
    } catch (e) {
      const p = applyProblemDetails(e)
      setError(p.title)
    }
  }

  const num = (field: OverdueField, inputMode: 'numeric' | 'decimal') => (
    <div className="f">
      <label htmlFor={`set-ovd-${field}`}>{t(`${K}.${field}`)}</label>
      <input
        id={`set-ovd-${field}`}
        inputMode={inputMode}
        className="mono"
        value={draft[field]}
        aria-invalid={issues[field] ? true : undefined}
        aria-describedby={`set-ovd-${field}-help${issues[field] ? ` set-ovd-${field}-err` : ''}`}
        onChange={(e) => set({ [field]: e.target.value })}
      />
      <p className="help" id={`set-ovd-${field}-help`}>{t(`${K}.${field}Help`)}</p>
      {issues[field] && <p className="ferr" id={`set-ovd-${field}-err`} role="alert">{issues[field]}</p>}
    </div>
  )

  return (
    <Panel icon={<IconCash />} title={t(`${K}.title`)} subtitle={t(`${K}.subtitle`)}>
      <fieldset className="set-fs" disabled={!canEdit}>
        <div className="f">
          <label htmlFor="set-ovd-mode">{t(`${K}.mode`)}</label>
          <select id="set-ovd-mode" value={draft.mode} onChange={(e) => set({ mode: e.target.value as OverdueDraft['mode'] })} aria-describedby="set-ovd-mode-help">
            {OVERDUE_MODES.map((m) => (
              <option key={m} value={m}>{t(`${K}.modes.${m}`)}</option>
            ))}
          </select>
          <p className="help" id="set-ovd-mode-help">{t(`${K}.modeHelp.${draft.mode}`)}</p>
        </div>
        <div className="r2">
          {num('graceDays', 'numeric')}
          {num('graceDaysImmediate', 'numeric')}
        </div>
        <div className="r2">
          {num('minAmount', 'decimal')}
          {num('maxStaleDays', 'numeric')}
        </div>
        <div className="r2">{num('expiryHours', 'numeric')}</div>
        <p className="help">{t(`${K}.clientHelp`)}</p>
        <p className="help">
          {t(`${K}.reportHelp`)} <Link to="/analytics/sales?tab=receivables">{t(`${K}.reportLink`)}</Link>
        </p>
      </fieldset>
      {error && <p className="ferr" role="alert">{error}</p>}
      {canEdit && (
        <div className="set-actions">
          <button type="button" className="btn" disabled={!dirty || save.isPending} onClick={() => { setDraft(saved); setIssues({}); setError(null) }}>{t('system.settings.discard')}</button>
          <button type="button" className="btn flow" disabled={!dirty || save.isPending} onClick={() => void submit()}>{save.isPending ? t('system.settings.saving') : t('system.settings.save')}</button>
        </div>
      )}
    </Panel>
  )
}
