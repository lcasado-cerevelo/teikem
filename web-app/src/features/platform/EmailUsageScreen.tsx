// Plataforma → «Correos enviados» (/platform/email-usage, 2026-12-17; SOLO el administrador de la plataforma: el API lo exige con la política
// PlatformAdmin y la pantalla se defiende igual). Cuatro pestañas (?tab=): Consumo (por día o por mes, con filtros y exportación), Límites (tope por
// toda la plataforma, una compañía o una cuenta de Brevo; avisos al 80 % y al 100 %), Avisos (historial) y Cuenta de Brevo (solo el NOMBRE de la
// variable de entorno con la llave; la llave nunca se ve). Se llega desde Ajustes de la compañía (botón «Correos enviados») o desde la campana.
import { useContext, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SessionContext } from '../../app/session'
import { ForbiddenScreen } from '../../kernel/access/AccessScreens'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import {
  Chip, DataTable, DateRangeFilter, Filters, matchesQ, Panel, QBox, SelectFilter, SummaryBar, Tabs, type DataColumn, type DateRange,
} from '../../kernel/ui'
import { IconChart, IconClock, IconDoc, IconLock } from '../../kernel/ui/screenIcons'
import { BrevoAccountTab } from './BrevoAccountTab'
import { EmailLimitsTab } from './EmailLimitsTab'
import { useBrevoAccounts, useEmailAlerts, useEmailUsage, type EmailUsageAlertDto, type EmailUsageRowDto } from './emailUsageApi'
import { KINDS, knownAccounts, thisMonthUtc, whoText } from './emailUsageRules'
import './emailUsage.css'

const TABS = ['usage', 'limits', 'alerts', 'account'] as const
type Tab = (typeof TABS)[number]
const NO_ROWS: EmailUsageRowDto[] = []
const NO_ALERTS: EmailUsageAlertDto[] = []

function UsageTab() {
  const t = useT()
  const f = useFormat()
  const [range, setRange] = useState<DateRange>(() => thisMonthUtc())
  const [groupBy, setGroupBy] = useState<'DAY' | 'MONTH'>('DAY')
  const [tenant, setTenant] = useState('')
  const [kind, setKind] = useState('')
  const [account, setAccount] = useState('')
  const [q, setQ] = useState('')
  const accounts = useBrevoAccounts()
  const usage = useEmailUsage({ from: range.from, to: range.to, groupBy, tenant, kind, account })

  const tenantOptions = useMemo(
    () => [{ value: 'none', label: t('platform.emailUsage.noCompany') }, ...(accounts.data?.tenants ?? []).map((x) => ({ value: x.tenantPublicId, label: x.tenantName }))],
    [accounts.data, t],
  )
  const kindOptions = useMemo(() => KINDS.map((k) => ({ value: k, label: t(`platform.emailUsage.kinds.${k}`) })), [t])
  const accountOptions = useMemo(() => [...knownAccounts(accounts.data), 'SMTP'].map((a) => ({ value: a, label: a })), [accounts.data])

  const rows = useMemo(
    () => (usage.data?.rows ?? NO_ROWS).filter((r) => matchesQ(q, r.period, r.tenantName ?? t('platform.emailUsage.noCompany'), r.accountKey, t(`platform.emailUsage.kinds.${r.kind}`))),
    [usage.data, q, t],
  )
  const columns = useMemo<DataColumn<EmailUsageRowDto>[]>(
    () => {
      const periodText = (p: string) => (p.length === 10 ? f.date(p) : p)
      return [
      { id: 'period', header: t('platform.emailUsage.col.period'), cell: (r) => periodText(r.period), sortValue: (r) => r.period, card: 'title' },
      { id: 'company', header: t('platform.emailUsage.col.company'), cell: (r) => r.tenantName ?? <span className="eu-sub">{t('platform.emailUsage.noCompany')}</span>,
        exportValue: (r) => r.tenantName ?? t('platform.emailUsage.noCompany'), sortValue: (r) => r.tenantName ?? '' },
      { id: 'account', header: t('platform.emailUsage.col.account'), cell: (r) => <span className="eu-var">{r.accountKey || '—'}</span>, exportValue: (r) => r.accountKey, sortValue: (r) => r.accountKey },
      { id: 'kind', header: t('platform.emailUsage.col.kind'), cell: (r) => t(`platform.emailUsage.kinds.${r.kind}`), sortValue: (r) => t(`platform.emailUsage.kinds.${r.kind}`) },
      { id: 'recipients', header: t('platform.emailUsage.col.recipients'), cell: (r) => f.number(r.recipients), sortValue: (r) => r.recipients, align: 'end' },
      { id: 'messages', header: t('platform.emailUsage.col.messages'), cell: (r) => f.number(r.messages), sortValue: (r) => r.messages, align: 'end' },
      { id: 'failed', header: t('platform.emailUsage.col.failed'), cell: (r) => f.number(r.failed), sortValue: (r) => r.failed, align: 'end' },
      { id: 'uncounted', header: t('platform.emailUsage.col.uncounted'), cell: (r) => f.number(r.uncounted), sortValue: (r) => r.uncounted, align: 'end' },
      ]
    },
    [t, f],
  )
  const totals = usage.data?.totals
  return (
    <>
      <Filters
        onClear={() => {
          setRange(thisMonthUtc())
          setGroupBy('DAY')
          setTenant('')
          setKind('')
          setAccount('')
          setQ('')
        }}
      >
        <DateRangeFilter label={t('platform.emailUsage.filter.dates')} value={range} onChange={setRange}
          presets={['today', 'yesterday', 'last7', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'thisYear', 'custom']} />
        <SelectFilter label={t('platform.emailUsage.filter.groupBy')} value={groupBy} allLabel={null} onChange={(v) => setGroupBy(v === 'MONTH' ? 'MONTH' : 'DAY')}
          options={[{ value: 'DAY', label: t('platform.emailUsage.filter.byDay') }, { value: 'MONTH', label: t('platform.emailUsage.filter.byMonth') }]} />
        <SelectFilter label={t('platform.emailUsage.filter.company')} value={tenant} onChange={setTenant} options={tenantOptions} />
        <SelectFilter label={t('platform.emailUsage.filter.kind')} value={kind} onChange={setKind} options={kindOptions} />
        <SelectFilter label={t('platform.emailUsage.filter.account')} value={account} onChange={setAccount} options={accountOptions} />
      </Filters>
      <SummaryBar
        label={t('platform.emailUsage.totals')}
        loading={usage.isFetching}
        items={[
          { key: 'r', label: t('platform.emailUsage.col.recipients'), value: f.number(totals?.recipients ?? 0), tone: 'in', title: t('platform.emailUsage.recipientsHelp') },
          { key: 'm', label: t('platform.emailUsage.col.messages'), value: f.number(totals?.messages ?? 0) },
          { key: 'f', label: t('platform.emailUsage.col.failed'), value: f.number(totals?.failed ?? 0), tone: (totals?.failed ?? 0) > 0 ? 'out' : undefined },
          { key: 'u', label: t('platform.emailUsage.col.uncounted'), value: f.number(totals?.uncounted ?? 0), tone: 'muted', title: t('platform.emailUsage.uncountedHelp') },
        ]}
      />
      <Panel flush icon={<IconChart />} title={t('platform.emailUsage.usagePanel')} badge={usage.data ? rows.length : undefined}>
        <div className="qrow">
          <QBox value={q} onChange={setQ} />
        </div>
        {usage.isError ? (
          <p className="pb ferr" role="alert">{applyProblemDetails(usage.error).title}</p>
        ) : (
          <DataTable label={t('platform.emailUsage.usagePanel')} columns={columns} rows={rows} rowKey={(r) => `${r.period}|${r.tenantPublicId ?? '-'}|${r.accountKey}|${r.kind}`}
            defaultSort={{ id: 'period', desc: true }} loading={usage.isPending} empty={t('platform.emailUsage.usageEmpty')} />
        )}
        <p className="eu-help eu-pad">{t('platform.emailUsage.usageHelp')}</p>
      </Panel>
    </>
  )
}

const EMAIL_TONE: Record<string, 'deliv' | 'fail' | 'neutral' | 'warn'> = { SENT: 'deliv', FAILED: 'fail', SKIPPED: 'neutral', SUPERSEDED: 'warn' }

function AlertsTab() {
  const t = useT()
  const f = useFormat()
  const alerts = useEmailAlerts()
  const [q, setQ] = useState('')
  const rows = useMemo(
    () => (alerts.data ?? NO_ALERTS).filter((a) => matchesQ(q, a.limitName, whoText(a.scope, a.tenantName, a.accountKey, t), t(`platform.emailUsage.emailStatus.${a.emailStatus}`))),
    [alerts.data, q, t],
  )
  const columns = useMemo<DataColumn<EmailUsageAlertDto>[]>(
    () => [
      { id: 'at', header: t('platform.emailUsage.col.at'), cell: (a) => f.dateTime(a.createdAtUtc), sortValue: (a) => a.createdAtUtc, card: 'title' },
      { id: 'limit', header: t('platform.emailUsage.col.limit'), cell: (a) => (<><b>{a.limitName}</b><div className="eu-sub">{whoText(a.scope, a.tenantName, a.accountKey, t)}</div></>),
        exportValue: (a) => `${a.limitName} (${whoText(a.scope, a.tenantName, a.accountKey, t)})`, sortValue: (a) => a.limitName },
      { id: 'threshold', header: t('platform.emailUsage.col.threshold'), cell: (a) => <Chip tone={a.threshold >= 100 ? 'fail' : 'warn'}>{`${a.threshold} %`}</Chip>, exportValue: (a) => `${a.threshold} %`, sortValue: (a) => a.threshold },
      { id: 'usage', header: t('platform.emailUsage.col.consumed'), cell: (a) => t('platform.emailUsage.usedOf', { used: f.number(a.consumed), cap: f.number(a.cap) }), sortValue: (a) => a.consumed },
      { id: 'period', header: t('platform.emailUsage.col.period'), cell: (a) => `${t(`platform.emailUsage.period.${a.period}`)} · ${f.date(a.periodStart)}`, sortValue: (a) => a.periodStart },
      { id: 'bell', header: t('platform.emailUsage.col.bell'), cell: (a) => f.number(a.bellCount), sortValue: (a) => a.bellCount, align: 'end' },
      { id: 'email', header: t('platform.emailUsage.col.email'), cell: (a) => <Chip tone={EMAIL_TONE[a.emailStatus] ?? 'neutral'}>{t(`platform.emailUsage.emailStatus.${a.emailStatus}`)}</Chip>,
        exportValue: (a) => t(`platform.emailUsage.emailStatus.${a.emailStatus}`), sortValue: (a) => a.emailStatus },
    ],
    [t, f],
  )
  return (
    <Panel flush icon={<IconClock />} title={t('platform.emailUsage.alertsPanel')} badge={alerts.data ? rows.length : undefined}>
      <div className="qrow">
        <QBox value={q} onChange={setQ} />
      </div>
      {alerts.isError ? (
        <p className="pb ferr" role="alert">{applyProblemDetails(alerts.error).title}</p>
      ) : (
        <DataTable label={t('platform.emailUsage.alertsPanel')} columns={columns} rows={rows} rowKey={(a) => String(a.id)} defaultSort={{ id: 'at', desc: true }}
          loading={alerts.isPending} empty={t('platform.emailUsage.alertsEmpty')} />
      )}
      <p className="eu-help eu-pad">{t('platform.emailUsage.alertsHelp')}</p>
    </Panel>
  )
}

export default function EmailUsageScreen() {
  const t = useT()
  const isPlatformAdmin = !!useContext(SessionContext)?.me?.isPlatformAdmin
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? '') ? (raw as Tab) : 'usage'
  if (!isPlatformAdmin) return <ForbiddenScreen />

  const change = (next: Tab) => {
    const p = new URLSearchParams(params)
    if (next === 'usage') p.delete('tab')
    else p.set('tab', next)
    setParams(p, { replace: true })
  }
  const ICON: Record<Tab, ReactNode> = { usage: <IconChart />, limits: <IconDoc />, alerts: <IconClock />, account: <IconLock /> }
  let body: ReactNode
  if (tab === 'usage') body = <UsageTab />
  else if (tab === 'limits') body = <EmailLimitsTab />
  else if (tab === 'alerts') body = <AlertsTab />
  else body = <BrevoAccountTab />
  return (
    <div className="wrap eu-screen">
      <div className="head">
        <div>
          <h1>{t('platform.emailUsage.title')}</h1>
          <p>{t('platform.emailUsage.subtitle')}</p>
        </div>
      </div>
      <div className="eu-tabs">
        <Tabs<Tab>
          label={t('platform.emailUsage.tabs.label')}
          value={tab}
          onChange={change}
          tabs={TABS.map((k) => ({ key: k, label: <>{ICON[k]} {t(`platform.emailUsage.tabs.${k}`)}</> }))}
        />
      </div>
      {body}
    </div>
  )
}
