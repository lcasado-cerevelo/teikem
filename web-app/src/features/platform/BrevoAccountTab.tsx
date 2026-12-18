// «Correos enviados» → Cuenta de Brevo (2026-12-17, dictado de Luis): SOLO el NOMBRE de la variable de entorno que tiene la llave de Brevo, el global y,
// si se quiere, uno por compañía (así una compañía usa otra cuenta). La llave nunca se ve, ni una parte, ni si la variable existe: se ve y se cambia el
// nombre. Solo se aceptan nombres Brevo__ + letras, números o «_» (el servidor lo vuelve a validar: 400 con el mensaje exacto).
import { useMemo, useState } from 'react'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useT } from '../../kernel/i18n'
import { ConfirmDialog, DataTable, IconEdit, IconTrash, Modal, Panel, toast, type DataColumn } from '../../kernel/ui'
import { IconLock } from '../../kernel/ui/screenIcons'
import { useBrevoAccountMutations, useBrevoAccounts, type BrevoTenantAccountDto } from './emailUsageApi'
import { isValidBrevoVariable } from './emailUsageRules'

const NO_TENANTS: BrevoTenantAccountDto[] = []

/** Campo del nombre de la variable con su validación (vacío = quitar). */
function VariableInput({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error: string | null }) {
  const t = useT()
  return (
    <div className="f">
      <label htmlFor={id}>{t('platform.emailUsage.account.variable')}</label>
      <input id={id} className="eu-var" value={value} maxLength={67} autoComplete="off" spellCheck={false} placeholder={t('platform.emailUsage.account.placeholder')}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : `${id}-help`} onChange={(e) => onChange(e.target.value)} />
      {error ? <p id={`${id}-err`} className="ferr" role="alert">{error}</p> : <p id={`${id}-help`} className="help">{t('platform.emailUsage.account.rule')}</p>}
    </div>
  )
}

/** Valida en la pantalla (el servidor manda): vacío = quitar; si no, el patrón. */
function useVariableCheck() {
  const t = useT()
  return (v: string) => (v.trim() === '' || isValidBrevoVariable(v.trim()) ? null : t('platform.emailUsage.account.invalid'))
}

function TenantVariableModal({ tenant, onClose }: { tenant: BrevoTenantAccountDto; onClose: () => void }) {
  const t = useT()
  const { setTenant } = useBrevoAccountMutations()
  const check = useVariableCheck()
  const [value, setValue] = useState(tenant.variable ?? '')
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    const local = check(value)
    if (local) return setError(local)
    try {
      await setTenant.mutateAsync({ publicId: tenant.tenantPublicId, variable: value.trim() || null })
      toast.success(t('platform.emailUsage.account.savedTenant', { name: tenant.tenantName }))
      onClose()
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }
  return (
    <Modal open size="sm" title={t('platform.emailUsage.account.tenantTitle', { name: tenant.tenantName })} onClose={onClose} dismissible={!setTenant.isPending}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn flow" disabled={setTenant.isPending} onClick={() => void save()}>{t('ui.form.save')}</button>
        </>
      }>
      <VariableInput id="eu-tenant-var" value={value} onChange={(v) => { setValue(v); setError(null) }} error={error} />
      <p className="eu-help">{t('platform.emailUsage.account.tenantHelp')}</p>
    </Modal>
  )
}

export function BrevoAccountTab() {
  const t = useT()
  const accounts = useBrevoAccounts()
  const { setGlobal, removeTenant } = useBrevoAccountMutations()
  const check = useVariableCheck()
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<BrevoTenantAccountDto | null>(null)
  const [removing, setRemoving] = useState<BrevoTenantAccountDto | null>(null)
  const global = draft ?? accounts.data?.globalVariable ?? ''

  const saveGlobal = async (value: string) => {
    const local = check(value)
    if (local) return setError(local)
    try {
      await setGlobal.mutateAsync(value.trim() || null)
      setDraft(null)
      toast.success(t('platform.emailUsage.account.savedGlobal'))
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }

  const columns = useMemo<DataColumn<BrevoTenantAccountDto>[]>(
    () => [
      { id: 'company', header: t('platform.emailUsage.col.company'), cell: (x) => (<><b>{x.tenantName}</b>{!x.tenantIsActive && <div className="eu-sub">{t('platform.emailUsage.account.inactive')}</div>}</>),
        exportValue: (x) => x.tenantName, sortValue: (x) => x.tenantName, card: 'title' },
      { id: 'variable', header: t('platform.emailUsage.account.own'), cell: (x) => (x.variable ? <span className="eu-var">{x.variable}</span> : <span className="eu-sub">{t('platform.emailUsage.account.inherits')}</span>),
        exportValue: (x) => x.variable ?? t('platform.emailUsage.account.inherits'), sortValue: (x) => x.variable ?? '' },
      { id: 'effective', header: t('platform.emailUsage.account.effective'), cell: (x) => <span className="eu-var">{x.effectiveAccount}</span>, exportValue: (x) => x.effectiveAccount, sortValue: (x) => x.effectiveAccount },
    ],
    [t],
  )

  if (accounts.isError) return <p className="ferr" role="alert">{applyProblemDetails(accounts.error).title}</p>
  return (
    <>
      <Panel icon={<IconLock />} title={t('platform.emailUsage.account.globalTitle')}>
        <div className="eu-global">
          <VariableInput id="eu-global-var" value={global} onChange={(v) => { setDraft(v); setError(null) }} error={error} />
          <div className="eu-actions">
            <button type="button" className="btn flow" data-testid="save-global-var" disabled={setGlobal.isPending || accounts.isPending} onClick={() => void saveGlobal(global)}>
              {t('ui.form.save')}
            </button>
            {accounts.data?.globalVariable && (
              <button type="button" className="btn" disabled={setGlobal.isPending} onClick={() => void saveGlobal('')}>
                {t('platform.emailUsage.account.clear')}
              </button>
            )}
          </div>
        </div>
        <p className="eu-help">
          {accounts.data?.globalVariable
            ? t('platform.emailUsage.account.globalNow', { variable: accounts.data.globalVariable })
            : t('platform.emailUsage.account.globalNone', { fallback: accounts.data?.fallbackAccount ?? 'Brevo:ApiKey' })}
        </p>
        <p className="eu-help">{t('platform.emailUsage.account.restartHelp')}</p>
      </Panel>
      <Panel flush icon={<IconLock />} title={t('platform.emailUsage.account.tenantsTitle')} badge={accounts.data ? accounts.data.tenants.length : undefined}>
        <DataTable label={t('platform.emailUsage.account.tenantsTitle')} columns={columns} rows={accounts.data?.tenants ?? NO_TENANTS} rowKey={(x) => x.tenantPublicId}
          defaultSort={{ id: 'company', desc: false }} loading={accounts.isPending} empty={t('platform.emailUsage.account.noTenants')}
          rowActions={[
            { key: 'edit', label: t('platform.emailUsage.account.change'), icon: <IconEdit />, onClick: (x) => setEditing(x) },
            { key: 'remove', label: t('platform.emailUsage.account.remove'), icon: <IconTrash />, tone: 'danger', visible: (x) => !!x.variable, onClick: (x) => setRemoving(x) },
          ]} />
      </Panel>
      {editing && <TenantVariableModal key={editing.tenantPublicId} tenant={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={removing !== null}
        tone="danger"
        title={t('platform.emailUsage.account.removeTitle')}
        message={t('platform.emailUsage.account.removeBody', { name: removing?.tenantName ?? '' })}
        confirmLabel={t('platform.emailUsage.account.remove')}
        onConfirm={async () => {
          if (!removing) return
          await removeTenant.mutateAsync(removing.tenantPublicId)
          toast.success(t('platform.emailUsage.account.removed', { name: removing.tenantName }))
        }}
        onClose={() => setRemoving(null)}
      />
    </>
  )
}
