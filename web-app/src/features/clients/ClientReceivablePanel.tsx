// Lote 257 — ficha del cliente → «Cuentas por cobrar» (módulo SALES_ORDERS; verlo: clients.read o sales.view): la foto del último reporte de cobros de QuickBooks
// confirmado («Cobros al …»), vencido, por vencer, créditos, saldo neto, antigüedad, sus facturas con saldo y créditos, la regla efectiva del bloqueo por vencido con
// su mensaje, y el campo «Bloqueo por vencido» (Usar el de la compañía / Avisar / Bloquear / Nunca) que se guarda con el PATCH del perfil (clients.update; sin el
// permiso se ve en solo lectura). Un error de la consulta se muestra en el panel sin sacar de la ficha.
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Can, ModuleKeys, useCan, useCanAny, useModule } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Panel, Spinner, toast } from '../../kernel/ui'
import { IconCash } from '../../kernel/ui/screenIcons'
import { AgingBar, ArCreditsTable, ArInvoicesTable, DecisionChip, SnapshotLine } from '../salesAnalysis/ArParts'
import { guardModeKey } from '../salesAnalysis/receivablesRules'
import { useSaFormat } from '../salesAnalysis/saFormat'
import { clientReceivableKey, useClientReceivable } from '../sales/overdue/overdueApi'
import { useUpdateClientProfile } from './api'
import type { ClientDetail } from './clientRules'

const K = 'clients.receivable'
const CLIENT_OVERDUE_GUARDS = ['INHERIT', 'WARN', 'BLOCK', 'NEVER'] as const
type Guard = (typeof CLIENT_OVERDUE_GUARDS)[number]
const asGuard = (v: string | null | undefined): Guard => ((CLIENT_OVERDUE_GUARDS as readonly string[]).includes((v ?? '').toUpperCase()) ? ((v ?? '').toUpperCase() as Guard) : 'INHERIT')

export function ClientReceivablePanel({ client }: { client: ClientDetail }) {
  const sales = useModule(ModuleKeys.SalesOrders)
  const canRead = useCanAny('clients.read', 'sales.view')
  if (!sales || !canRead || !client.publicId) return null
  return <ReceivableBody client={client} />
}

function ReceivableBody({ client }: { client: ClientDetail }) {
  const t = useT()
  const f = useFormat()
  const fm = useSaFormat()
  const qc = useQueryClient()
  const publicId = client.publicId ?? ''
  const q = useClientReceivable(publicId)
  const canEdit = useCan('clients.update')
  const save = useUpdateClientProfile(publicId)
  const saved = asGuard(client.overdueGuard)
  const [guard, setGuard] = useState<Guard>(saved)
  const [error, setError] = useState<string | null>(null)
  // lo guardado cambió (otra pestaña, recarga de la ficha): el selector vuelve a lo guardado
  const [prevSaved, setPrevSaved] = useState<Guard>(saved)
  if (prevSaved !== saved) {
    setPrevSaved(saved)
    setGuard(saved)
  }

  const d = q.data
  const g = d?.guard
  const summary = !d
    ? t(`${K}.summaryLoading`)
    : !d.snapshot?.hasData
      ? t(`${K}.summaryNone`)
      : t(`${K}.summary`, { overdue: fm.money(d.overdue ?? 0), open: fm.money(d.openTotal ?? 0), date: f.date(d.snapshot?.cutoffDate) })

  const submit = async () => {
    setError(null)
    try {
      await save.mutateAsync({ overdueGuard: guard, rowVersion: client.rowVersion })
      await qc.invalidateQueries({ queryKey: clientReceivableKey(publicId) })
      toast.success(t(`${K}.saved`))
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }

  const companyMode = guardModeKey(g?.companyMode)
  const clientMode = guardModeKey(g?.clientMode)
  const effective = guardModeKey(g?.effectiveMode)

  return (
    <Panel icon={<IconCash />} title={t(`${K}.title`)} collapsible defaultCollapsed summary={summary}>
      {q.isError ? (
        <p className="ferr" role="alert">{applyProblemDetails(q.error).title}</p>
      ) : !d ? (
        <Spinner block label={t('common.loading')} />
      ) : (
        <div className="arx-cl">
          <SnapshotLine snapshot={d.snapshot} compact />
          {d.snapshot?.hasData && (
            <>
              <dl className="arx-facts" aria-label={t(`${K}.facts`)} style={{ marginTop: 12 }}>
                <div><dt>{t(`${K}.overdue`)}</dt><dd className={(d.overdue ?? 0) > 0 ? 'arx-late' : undefined}>{fm.money(d.overdue ?? 0)}</dd></div>
                <div><dt>{t(`${K}.notYetDue`)}</dt><dd>{fm.money(d.notYetDue ?? 0)}</dd></div>
                <div><dt>{t(`${K}.credits`)}</dt><dd>{fm.money(d.credits ?? 0)}</dd></div>
                <div><dt>{t(`${K}.net`)}</dt><dd>{fm.money(d.netBalance ?? 0)}</dd></div>
                <div><dt>{t(`${K}.oldest`)}</dt><dd className="arx-txt">{d.oldestOverdueDays != null ? t('salesAnalysis.ar.daysLate', { n: d.oldestOverdueDays }) : t('salesAnalysis.ar.notDue')}</dd></div>
              </dl>
              <AgingBar aging={d.aging} label={t(`${K}.aging`)} />
            </>
          )}
          {g && (
            <div className="arx-rule" role="status">
              <p>
                <b>{t(`${K}.rule`)}</b>{' '}
                {effective ? t(`${K}.mode.${effective}`) : (g.effectiveMode ?? '—')}{' '}
                <span className="sa-muted">
                  ({t(`${K}.ruleFrom`, { company: companyMode ? t(`${K}.mode.${companyMode}`) : (g.companyMode ?? '—'), client: clientMode ? t(`${K}.mode.${clientMode}`) : (g.clientMode ?? '—') })})
                </span>
              </p>
              <p>
                {t(`${K}.decisionNow`)} <DecisionChip decision={g.decision} />
                {(g.overdueCounted ?? 0) > 0 && <> · {t(`${K}.counted`, { amount: fm.money(g.overdueCounted ?? 0) })}</>}
              </p>
              {g.message && <p>{g.message}</p>}
              <p className="sa-muted">{t(`${K}.ruleSettings`, { grace: g.graceDays ?? 0, graceImmediate: g.graceDaysImmediate ?? 0, min: fm.money(g.minAmount ?? 0), stale: g.maxStaleDays ?? 0 })}</p>
            </div>
          )}
          <div className="arx-guard f">
            <label htmlFor={`cl-ovd-${publicId}`}>{t(`${K}.guard`)}</label>
            <div className="arx-guard-row">
              <select id={`cl-ovd-${publicId}`} value={guard} disabled={!canEdit || save.isPending} onChange={(e) => (setGuard(e.target.value as Guard), setError(null))} aria-describedby={`cl-ovd-${publicId}-help`}>
                {CLIENT_OVERDUE_GUARDS.map((m) => (
                  <option key={m} value={m}>{t(`${K}.guards.${m}`)}</option>
                ))}
              </select>
              {canEdit && (
                <button type="button" className="btn flow" disabled={guard === saved || save.isPending} onClick={() => void submit()}>
                  {save.isPending ? t('common.loading') : t('ui.form.save')}
                </button>
              )}
            </div>
            <p className="help" id={`cl-ovd-${publicId}-help`}>{t(`${K}.guardHelp.${guard}`)}</p>
          </div>
          {error && <p className="ferr" role="alert">{error}</p>}
          {d.snapshot?.hasData && (
            <>
              <h3 className="arx-h3">{t(`${K}.invoices`, { n: d.invoices?.length ?? 0 })}</h3>
              <ArInvoicesTable rows={d.invoices ?? []} label={t(`${K}.invoicesTable`)} />
              {(d.creditItems?.length ?? 0) > 0 && (
                <>
                  <h3 className="arx-h3">{t(`${K}.creditItems`, { n: d.creditItems?.length ?? 0 })}</h3>
                  <ArCreditsTable rows={d.creditItems ?? []} label={t(`${K}.creditsTable`)} />
                </>
              )}
            </>
          )}
          <Can perm="sales.analysis.view|sales.analysis.manage">
            <p className="help" style={{ marginTop: 10 }}>
              <Link to={`/analytics/sales?tab=receivables&arClient=${encodeURIComponent(publicId)}`}>{t(`${K}.openReport`)}</Link>
            </p>
          </Can>
        </div>
      )}
    </Panel>
  )
}
