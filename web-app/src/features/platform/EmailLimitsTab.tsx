// «Correos enviados» → Límites (2026-12-17): cada límite con su ámbito (toda la plataforma, una compañía o una cuenta de Brevo), período (día, semana,
// mes; calendario UTC), tope en destinatarios, barra de consumo del período actual, cuándo salieron los avisos del 80 % y del 100 %, encender/apagar,
// cambiar y eliminar. Guardar revisa el límite al instante: si ya se pasó un umbral, el aviso sale en ese momento (una sola vez por período).
import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import {
  Chip, ConfirmDialog, DataTable, Field, IconEdit, IconPlus, IconTrash, NumberInput, Panel, Select, TextInput, Toggle, toast, type DataColumn,
} from '../../kernel/ui'
import { IconDoc } from '../../kernel/ui/screenIcons'
import { FormModal } from '../clients/contractUi'
import { useBrevoAccounts, useEmailLimitMutations, useEmailLimits, type EmailUsageLimitDto } from './emailUsageApi'
import { barWidth, isValidAccountKey, knownAccounts, PERIODS, SCOPES, usageTone, whoText } from './emailUsageRules'

const NO_LIMITS: EmailUsageLimitDto[] = []

/** La barra del consumo del período: color por umbral y el porcentaje al lado (lo que pasa de 100 % deja la barra llena). */
export function UsageMeter({ percent, isActive, label }: { percent: number; isActive: boolean; label: string }) {
  const tone = usageTone(percent, isActive)
  return (
    <div className="eu-meter">
      <div className="eu-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(barWidth(percent))}>
        <span className={`eu-fill eu-${tone}`} style={{ width: `${barWidth(percent)}%` }} />
      </div>
      <span className="eu-pct">{`${percent} %`}</span>
    </div>
  )
}

function LimitModal({ limit, onClose }: { limit: EmailUsageLimitDto | null; onClose: () => void }) {
  const t = useT()
  const { create, update } = useEmailLimitMutations()
  const accounts = useBrevoAccounts()
  const limits = useEmailLimits()
  const schema = useMemo(
    () =>
      z
        .object({
          name: z.string().trim().min(1, t('platform.emailUsage.errors.nameRequired')).max(100, t('platform.emailUsage.errors.nameMax')),
          scope: z.enum(SCOPES),
          tenantPublicId: z.string(),
          accountKey: z.string().trim(),
          period: z.enum(PERIODS),
          cap: z.number(t('platform.emailUsage.errors.cap')).int(t('platform.emailUsage.errors.cap')).min(1, t('platform.emailUsage.errors.cap')).max(10_000_000, t('platform.emailUsage.errors.capMax')).nullable()
            .refine((v) => v !== null, t('platform.emailUsage.errors.cap')),
          isActive: z.boolean(),
        })
        .superRefine((v, ctx) => {
          if (v.scope === 'TENANT' && !v.tenantPublicId) ctx.addIssue({ code: 'custom', path: ['tenantPublicId'], message: t('platform.emailUsage.errors.tenant') })
          if (v.scope === 'BREVO_ACCOUNT' && !isValidAccountKey(v.accountKey)) ctx.addIssue({ code: 'custom', path: ['accountKey'], message: t('platform.emailUsage.errors.account') })
        }),
    [t],
  )
  type Values = z.input<typeof schema>
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: limit?.name ?? '',
      scope: (limit?.scope as Values['scope']) ?? 'PLATFORM',
      tenantPublicId: limit?.tenantPublicId ?? '',
      accountKey: limit?.accountKey ?? '',
      period: (limit?.period as Values['period']) ?? 'DAY',
      cap: limit?.cap ?? null,
      isActive: limit?.isActive ?? true,
    },
  })
  const scope = useWatch({ control: form.control, name: 'scope' })
  const tenantOptions = (accounts.data?.tenants ?? []).map((x) => ({ value: x.tenantPublicId, label: x.tenantName }))
  const accountList = knownAccounts(accounts.data, limits.data ?? NO_LIMITS)
  return (
    <FormModal
      id="email-limit"
      size="md"
      title={limit ? t('platform.emailUsage.limit.editTitle', { name: limit.name }) : t('platform.emailUsage.limit.newTitle')}
      open
      onClose={onClose}
      form={form}
      onSubmit={async (v) => {
        const body = {
          name: v.name.trim(),
          scope: v.scope,
          tenantPublicId: v.scope === 'TENANT' ? v.tenantPublicId : null,
          accountKey: v.scope === 'BREVO_ACCOUNT' ? v.accountKey.trim() : null,
          period: v.period,
          cap: v.cap,
          isActive: v.isActive,
        }
        if (limit) await update.mutateAsync({ publicId: limit.publicId, body })
        else await create.mutateAsync(body)
        toast.success(t(limit ? 'platform.emailUsage.limit.saved' : 'platform.emailUsage.limit.created', { name: body.name }))
        onClose()
      }}
    >
      <Field name="name" label={t('platform.emailUsage.limit.name')} required>
        <TextInput maxLength={100} placeholder={t('platform.emailUsage.limit.namePlaceholder')} />
      </Field>
      <div className="r2">
        <Field name="scope" label={t('platform.emailUsage.limit.scope')} required>
          <Select options={SCOPES.map((s) => ({ value: s, label: t(`platform.emailUsage.scope.${s}`) }))} />
        </Field>
        <Field name="period" label={t('platform.emailUsage.limit.period')} required help={t('platform.emailUsage.limit.periodHelp')}>
          <Select options={PERIODS.map((p) => ({ value: p, label: t(`platform.emailUsage.period.${p}`) }))} />
        </Field>
      </div>
      {scope === 'TENANT' && (
        <Field name="tenantPublicId" label={t('platform.emailUsage.limit.tenant')} required>
          <Select options={tenantOptions} placeholder={t('platform.emailUsage.limit.tenantPlaceholder')} />
        </Field>
      )}
      {scope === 'BREVO_ACCOUNT' && (
        <Field name="accountKey" label={t('platform.emailUsage.limit.account')} required help={t('platform.emailUsage.limit.accountHelp')}>
          <Select options={accountList.map((a) => ({ value: a, label: a }))} placeholder={t('platform.emailUsage.limit.accountPlaceholder')} />
        </Field>
      )}
      <div className="r2">
        <Field name="cap" label={t('platform.emailUsage.limit.cap')} required help={t('platform.emailUsage.limit.capHelp')}>
          <NumberInput min={1} max={10_000_000} step={1} />
        </Field>
        <Field name="isActive" label={t('platform.emailUsage.limit.active')}>
          <Toggle text={t('platform.emailUsage.limit.activeText')} />
        </Field>
      </div>
      <p className="eu-help">{t('platform.emailUsage.limit.thresholdsHelp')}</p>
    </FormModal>
  )
}

export function EmailLimitsTab() {
  const t = useT()
  const f = useFormat()
  const limits = useEmailLimits()
  const { setActive, remove } = useEmailLimitMutations()
  const [editing, setEditing] = useState<EmailUsageLimitDto | 'new' | null>(null)
  const [deleting, setDeleting] = useState<EmailUsageLimitDto | null>(null)

  const columns = useMemo<DataColumn<EmailUsageLimitDto>[]>(
    () => [
      { id: 'name', header: t('platform.emailUsage.col.limit'), cell: (l) => (<><b>{l.name}</b><div className="eu-sub">{whoText(l.scope, l.tenantName, l.accountKey, t)}</div></>),
        exportValue: (l) => `${l.name} (${whoText(l.scope, l.tenantName, l.accountKey, t)})`, sortValue: (l) => l.name, card: 'title' },
      { id: 'period', header: t('platform.emailUsage.col.period'), cell: (l) => (<>{t(`platform.emailUsage.period.${l.period}`)}<div className="eu-sub">{t('platform.emailUsage.resetsOn', { date: f.date(l.resetsOn) })}</div></>),
        exportValue: (l) => `${t(`platform.emailUsage.period.${l.period}`)} · ${t('platform.emailUsage.resetsOn', { date: f.date(l.resetsOn) })}`, sortValue: (l) => l.period },
      { id: 'usage', header: t('platform.emailUsage.col.consumed'),
        cell: (l) => (<><UsageMeter percent={l.percent} isActive={l.isActive} label={t('platform.emailUsage.meterLabel', { name: l.name })} /><div className="eu-sub">{t('platform.emailUsage.usedOf', { used: f.number(l.consumed), cap: f.number(l.cap) })}</div></>),
        exportValue: (l) => `${t('platform.emailUsage.usedOf', { used: f.number(l.consumed), cap: f.number(l.cap) })} (${l.percent} %)`, sortValue: (l) => l.percent },
      { id: 'alerts', header: t('platform.emailUsage.col.alerts'),
        cell: (l) => (
          <div className="eu-alerts">
            {l.alerted80AtUtc ? <Chip tone="warn" title={f.dateTime(l.alerted80AtUtc)}>{t('platform.emailUsage.alerted', { n: 80 })}</Chip> : null}
            {l.alerted100AtUtc ? <Chip tone="fail" title={f.dateTime(l.alerted100AtUtc)}>{t('platform.emailUsage.alerted', { n: 100 })}</Chip> : null}
            {!l.alerted80AtUtc && !l.alerted100AtUtc ? <span className="eu-sub">{t('platform.emailUsage.noAlerts')}</span> : null}
          </div>
        ),
        exportValue: (l) => [l.alerted80AtUtc ? `80 % ${f.dateTime(l.alerted80AtUtc)}` : '', l.alerted100AtUtc ? `100 % ${f.dateTime(l.alerted100AtUtc)}` : ''].filter(Boolean).join(' · '),
        sortValue: (l) => (l.alerted100AtUtc ? 2 : l.alerted80AtUtc ? 1 : 0) },
      { id: 'active', header: t('platform.emailUsage.col.active'),
        cell: (l) => (
          <label className="sw">
            <input type="checkbox" role="switch" aria-label={t('platform.emailUsage.activeFor', { name: l.name })} checked={l.isActive} disabled={setActive.isPending}
              onChange={(e) => {
                const next = e.target.checked
                setActive.mutateAsync({ publicId: l.publicId, isActive: next })
                  .then(() => toast.success(t(next ? 'platform.emailUsage.turnedOn' : 'platform.emailUsage.turnedOff', { name: l.name })))
                  .catch((err: unknown) => toast.error(applyProblemDetails(err).title))
              }} />
            <span className="tk" aria-hidden="true" />
          </label>
        ),
        exportValue: (l) => (l.isActive ? t('platform.emailUsage.yes') : t('platform.emailUsage.no')), sortValue: (l) => (l.isActive ? 1 : 0) },
    ],
    [t, f, setActive],
  )

  return (
    <>
      <Panel
        flush
        icon={<IconDoc />}
        title={t('platform.emailUsage.limitsPanel')}
        badge={limits.data ? limits.data.length : undefined}
        actions={
          <button type="button" className="btn flow sm" data-testid="new-limit" onClick={() => setEditing('new')}>
            <IconPlus /> {t('platform.emailUsage.limit.new')}
          </button>
        }
      >
        {limits.isError ? (
          <p className="pb ferr" role="alert">{applyProblemDetails(limits.error).title}</p>
        ) : (
          <DataTable label={t('platform.emailUsage.limitsPanel')} columns={columns} rows={limits.data ?? NO_LIMITS} rowKey={(l) => l.publicId} defaultSort={{ id: 'name', desc: false }}
            loading={limits.isPending} empty={t('platform.emailUsage.limitsEmpty')} rowClassName={(l) => (l.isActive ? undefined : 'dim')}
            rowActions={[
              { key: 'edit', label: t('platform.emailUsage.limit.edit'), icon: <IconEdit />, onClick: (l) => setEditing(l) },
              { key: 'delete', label: t('platform.emailUsage.limit.delete'), icon: <IconTrash />, tone: 'danger', onClick: (l) => setDeleting(l) },
            ]} />
        )}
        <p className="eu-help eu-pad">{t('platform.emailUsage.limitsHelp')}</p>
      </Panel>
      {editing && <LimitModal key={editing === 'new' ? 'new' : editing.publicId} limit={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        tone="danger"
        title={t('platform.emailUsage.limit.deleteTitle')}
        message={t('platform.emailUsage.limit.deleteBody', { name: deleting?.name ?? '' })}
        confirmLabel={t('platform.emailUsage.limit.delete')}
        onConfirm={async () => {
          if (!deleting) return
          await remove.mutateAsync(deleting.publicId)
          toast.success(t('platform.emailUsage.limit.deleted', { name: deleting.name }))
        }}
        onClose={() => setDeleting(null)}
      />
    </>
  )
}
