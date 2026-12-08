// Lote 258 — ficha del cliente → «Promesa de pago» (módulo SALES_ORDERS; verla: orders.overdue_override o sales.analysis.view/manage; darla y revocarla:
// orders.overdue_override). La promesa vigente (hasta qué fecha, el monto, lo usado y lo que queda, quién la dio y su nota) con «Revocar» (nota opcional), el
// historial (vigentes, vencidas, revocadas o reemplazadas) y «Autorizar a vender hasta…» (fecha Y monto obligatorios, con el tope propio a la vista; crear otra cierra
// la vigente). Mientras la promesa esté vigente y le alcance, las órdenes del cliente pasan aunque tenga vencido (y la consumen). Un error no saca de la ficha.
import { useMemo, useState } from 'react'
import { Can, ModuleKeys, useCan, useModule } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { DataTable, Modal, Panel, Spinner, toast, type DataColumn } from '../../kernel/ui'
import { IconCash } from '../../kernel/ui/screenIcons'
import { MyLimitText, PromiseStatusChip } from '../sales/authorizations/AuthParts'
import { GrantPromiseDialog } from '../sales/authorizations/PromiseFields'
import { useClientPromises, usePromiseMutations } from '../sales/authorizations/salesAuthApi'
import { MAX_NOTE, type ClientPromise } from '../sales/authorizations/salesAuthRules'
import '../sales/authorizations/salesAuth.css'
import type { ClientDetail } from './clientRules'

const K = 'salesAuth.promise'

export function ClientPromisePanel({ client }: { client: ClientDetail }) {
  const sales = useModule(ModuleKeys.SalesOrders)
  const canView = useCan('orders.overdue_override|sales.analysis.view|sales.analysis.manage')
  if (!sales || !canView || !client.publicId) return null
  return <PromiseBody clientPublicId={client.publicId} clientName={client.name ?? ''} />
}

function PromiseBody({ clientPublicId, clientName }: { clientPublicId: string; clientName: string }) {
  const t = useT()
  const f = useFormat()
  const q = useClientPromises(clientPublicId)
  const [granting, setGranting] = useState(false)
  const [revoking, setRevoking] = useState<ClientPromise | null>(null)
  const d = q.data
  const cur = d?.current?.isCurrent ? d.current : null
  const summary = !d ? t('common.loading') : cur ? t(`${K}.summary`, { date: f.date(cur.validUntil), remaining: f.money(cur.remaining ?? 0) }) : t(`${K}.summaryNone`)

  const columns = useMemo<DataColumn<ClientPromise>[]>(
    () => [
      { id: 'until', header: t(`${K}.col.until`), cell: (p) => <b>{f.date(p.validUntil)}</b>, exportValue: (p) => p.validUntil ?? '', sortValue: (p) => p.validUntil ?? '', card: 'title' },
      { id: 'status', header: t(`${K}.col.status`), cell: (p) => <PromiseStatusChip status={p.status} />, exportValue: (p) => t(`${K}.status.${p.status ?? 'ACTIVE'}`), sortValue: (p) => p.status ?? '' },
      { id: 'amount', header: t(`${K}.col.amount`), cell: (p) => f.money(p.maxAmount ?? 0), sortValue: (p) => p.maxAmount ?? 0, align: 'end' },
      { id: 'used', header: t(`${K}.col.used`), cell: (p) => f.money(p.usedAmount ?? 0), sortValue: (p) => p.usedAmount ?? 0, align: 'end' },
      {
        id: 'by',
        header: t(`${K}.col.by`),
        cell: (p) => (
          <>
            {p.grantedByName ?? '—'}
            <span className="sau-cell-sub">{f.dateTime(p.grantedAtUtc)}</span>
          </>
        ),
        exportValue: (p) => p.grantedByName ?? '',
        sortValue: (p) => p.grantedAtUtc ?? '',
      },
      { id: 'note', header: t(`${K}.col.note`), cell: (p) => (p.note ? <span className="sau-note-cell">{p.note}</span> : '—'), exportValue: (p) => p.note ?? '', sortValue: (p) => p.note ?? '' },
      {
        id: 'revoked',
        header: t(`${K}.col.revoked`),
        cell: (p) =>
          p.revokedAtUtc ? (
            <>
              {p.revokedByName ?? '—'}
              <span className="sau-cell-sub">{f.dateTime(p.revokedAtUtc)}{p.revokeNote ? ` · ${p.revokeNote}` : ''}</span>
            </>
          ) : (
            '—'
          ),
        exportValue: (p) => (p.revokedAtUtc ? `${p.revokedByName ?? ''} ${p.revokeNote ?? ''}`.trim() : ''),
        sortValue: (p) => p.revokedAtUtc ?? '',
      },
    ],
    [t, f],
  )

  return (
    <Panel icon={<IconCash />} title={t(`${K}.title`)} collapsible defaultCollapsed summary={summary}>
      {q.isError ? (
        <p className="ferr" role="alert">{applyProblemDetails(q.error).title}</p>
      ) : !d ? (
        <Spinner block label={t('common.loading')} />
      ) : (
        <div data-testid="client-promise">
          <p className="help">{t(`${K}.help`)}</p>
          {cur ? (
            <div className="sau-banner sau-b-approved sau-promise-now" role="status">
              <p>
                <b>{t(`${K}.current`, { date: f.date(cur.validUntil) })}</b>
              </p>
              <p>{t(`${K}.amounts`, { amount: f.money(cur.maxAmount ?? 0), used: f.money(cur.usedAmount ?? 0), remaining: f.money(cur.remaining ?? 0) })}</p>
              <p className="sau-muted">{t(`${K}.grantedBy`, { name: cur.grantedByName ?? '—', when: f.dateTime(cur.grantedAtUtc) })}</p>
              {cur.note && <p>{t('salesAuth.order.note', { note: cur.note })}</p>}
            </div>
          ) : (
            <p className="note" role="status">{t(`${K}.none`)}</p>
          )}
          <div className="sau-promise-acts">
            <Can perm="orders.overdue_override">
              {d.canGrant && <button type="button" className="btn flow" onClick={() => setGranting(true)}>{t(`${K}.grantButton`)}</button>}
              {cur && <button type="button" className="btn danger" onClick={() => setRevoking(cur)}>{t(`${K}.revoke`)}</button>}
            </Can>
          </div>
          {d.canGrant && (
            <p className="help">
              <MyLimitText limit={d.myLimit} />
            </p>
          )}
          {(d.items ?? []).length > 0 && (
            <>
              <h3 className="sau-h3">{t(`${K}.history`, { n: (d.items ?? []).length })}</h3>
              <DataTable label={t(`${K}.history`, { n: (d.items ?? []).length })} columns={columns} rows={d.items ?? []} rowKey={(p) => p.publicId ?? ''} pageSize={10} />
            </>
          )}
        </div>
      )}
      {granting && <GrantPromiseDialog open clientPublicId={clientPublicId} clientName={clientName} myLimit={d?.myLimit} current={cur} onClose={() => setGranting(false)} />}
      {revoking && <RevokePromiseDialog clientPublicId={clientPublicId} promise={revoking} onClose={() => setRevoking(null)} />}
    </Panel>
  )
}

export function RevokePromiseDialog({ clientPublicId, promise, onClose }: { clientPublicId: string; promise: ClientPromise; onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const { revoke } = usePromiseMutations()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = revoke.isPending
  const send = async () => {
    setError(null)
    if (note.trim().length > MAX_NOTE) return setError(t('salesAuth.errors.noteTooLong'))
    try {
      await revoke.mutateAsync({ clientPublicId, authorizationId: promise.publicId!, note: note.trim() || undefined })
      toast.success(t(`${K}.revoked`))
      onClose()
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }
  return (
    <Modal
      open
      size="sm"
      title={t(`${K}.revokeTitle`)}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className="btn danger" onClick={() => void send()} disabled={busy}>{busy ? t('common.loading') : t(`${K}.revoke`)}</button>
        </>
      }
    >
      <div className="pb sau-form">
        <p>{t(`${K}.revokeBody`, { date: f.date(promise.validUntil), remaining: f.money(promise.remaining ?? 0) })}</p>
        <div className="f">
          <label htmlFor="sau-rev-note">{t(`${K}.revokeNote`)}</label>
          <textarea id="sau-rev-note" rows={2} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
