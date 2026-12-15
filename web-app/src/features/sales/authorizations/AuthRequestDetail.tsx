// Lote 258 — detalle de una solicitud de autorización (GET /sales-orders/authorizations/{id}): la orden, el cliente, el total (al pedir y hoy), el vencido del cliente
// por antigüedad y sus facturas más viejas (del resumen de cuentas por cobrar del Lote 257), el límite de crédito, la promesa de pago vigente, la nota del vendedor, la
// cuenta atrás y el tope de quien mira. Acciones (orders.overdue_override, solo PENDIENTE):
//  · «Autorizar» (comentario opcional; casilla «Autorizar también a este cliente hasta [fecha] por [monto]» con fecha y monto OBLIGATORIOS; confirma antes) → la orden
//    se solicita sola. Faltante (409 insufficient_stock) → se ofrece reservar lo disponible; crédito (422 credit_exceeded) → autorizar el crédito con
//    orders.credit_override; el 422 del tope sale con su mensaje tal cual. Con «Requiere un tope mayor» el botón queda apagado y se explica.
//  · «Rechazar» (motivo obligatorio: lo recibe el vendedor).
//  · «Retirar solicitud» para quien la pidió (si no autoriza).
// 2026-12-15 (requerimiento 2): la del CAMBIO DE TÉRMINO DE PAGO (kind PAYMENT_TERM; decide sales.payment.approve): el término pedido, el del cliente y el motivo; la
// orden ya está solicitada, así que «Aprobar» solo la deja despachar y facturar (comentario opcional, sin tope ni promesa) y «Rechazar» la devuelve a la forma de pago
// del cliente. El vencido del cliente y sus facturas se siguen viendo como contexto.
import { useMemo, useState } from 'react'
import { useCan } from '../../../kernel/access'
import { applyProblemDetails, toApiError } from '../../../kernel/api/problem'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { ConfirmDialog, DataTable, Modal, Spinner, toast, type DataColumn } from '../../../kernel/ui'
import { AgingBar, OriginChip } from '../../salesAnalysis/ArParts'
import { AbilityChip, AuthKindChip, AuthStatusChip, ExpiresIn } from './AuthParts'
import { PromiseFields } from './PromiseFields'
import { useAuthRequest, useSalesAuthMutations } from './salesAuthApi'
import {
  EMPTY_PROMISE,
  MAX_NOTE,
  authStatusKey,
  DECIDE_PERM,
  authKindKey,
  hasIssues,
  limitExceededOf,
  oldestInvoices,
  promiseIssues,
  promiseRequest,
  requiredNoteIssue,
  rowAbility,
  type PromiseDraft,
  type PromiseIssues,
  type SalesAuthApproveResult,
  type SalesAuthDetail,
} from './salesAuthRules'
import './salesAuth.css'

type ArInvoice = NonNullable<SalesAuthDetail['receivable']['invoices']>[number]

export interface AuthRequestDetailProps {
  requestId: string
  onClose: () => void
  /** Abrir la orden (tras autorizar: la orden ya solicitada). */
  onOpenOrder?: (orderPublicId: string) => void
}

export function AuthRequestDetailModal({ requestId, onClose, onOpenOrder }: AuthRequestDetailProps) {
  const t = useT()
  const f = useFormat()
  const q = useAuthRequest(requestId)
  const d0 = q.data?.request
  const payment = authKindKey(d0?.kind) === 'PAYMENT_TERM'   // 2026-12-15
  const canAuthorizePerm = useCan(DECIDE_PERM[payment ? 'PAYMENT_TERM' : 'OVERDUE'])
  const { withdraw } = useSalesAuthMutations()
  const [approving, setApproving] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const d = q.data
  const r = d?.request
  const pending = authStatusKey(r?.status) === 'PENDING'
  const ability = r ? rowAbility(r) : 'none'
  const oldest = useMemo(() => oldestInvoices(d?.receivable?.invoices, 5), [d?.receivable?.invoices])

  const invColumns = useMemo<DataColumn<ArInvoice>[]>(
    () => [
      { id: 'doc', header: t('salesAuth.detail.invoice'), cell: (i) => <b className="mono">{i.docNumber ?? '—'}</b>, sortValue: (i) => i.docNumber ?? '', card: 'title' },
      { id: 'due', header: t('salesAuth.detail.due'), cell: (i) => (i.dueDate ? f.date(i.dueDate) : '—'), sortValue: (i) => i.dueDate ?? '' },
      { id: 'days', header: t('salesAuth.detail.days'), cell: (i) => t('salesAuth.days', { n: i.daysOverdue ?? 0 }), sortValue: (i) => i.daysOverdue ?? 0, align: 'end' },
      { id: 'balance', header: t('salesAuth.detail.balance'), cell: (i) => f.money(i.openBalance ?? 0), sortValue: (i) => i.openBalance ?? 0, align: 'end' },
      { id: 'origin', header: t('salesAuth.detail.origin'), cell: (i) => <OriginChip origin={i.origin} />, sortValue: (i) => i.origin ?? '' },
    ],
    [t, f],
  )

  const footer = (
    <>
      <button type="button" className="btn" onClick={onClose}>{t('sales.close')}</button>
      {r && pending && r.canWithdraw && r.isMine && !canAuthorizePerm && (
        <button type="button" className="btn" onClick={() => setWithdrawing(true)}>{t('salesAuth.withdraw.button')}</button>
      )}
      {r && pending && canAuthorizePerm && (
        <>
          <button type="button" className="btn danger" onClick={() => setRejecting(true)}>{t('salesAuth.reject.button')}</button>
          <button type="button" className="btn flow" disabled={!r.canAuthorize} onClick={() => setApproving(true)}>{t('salesAuth.approve.button')}</button>
        </>
      )}
    </>
  )

  return (
    <Modal open size="lg" title={r ? t('salesAuth.detail.title', { number: r.orderNumber ?? '' }) : t('salesAuth.detail.loading')} onClose={onClose} footer={footer}>
      <div className="pb sau-form" data-testid="auth-detail">
        {q.isError ? (
          <p className="ferr" role="alert">{applyProblemDetails(q.error).title}</p>
        ) : !d || !r ? (
          <Spinner block label={t('common.loading')} />
        ) : (
          <>
            <p className="sau-detail-chips">
              <AuthKindChip kind={r.kind} /> <AuthStatusChip status={r.status} /> <AbilityChip ability={ability} /> {pending && <ExpiresIn expiresAtUtc={r.expiresAtUtc} />}
            </p>
            {payment && <p className="help" data-testid="sau-term-help">{t('salesAuth.term.detailHelp')}</p>}
            {ability === 'higherLimit' && (
              <p className="sau-higher" role="alert">
                {t('salesAuth.detail.higherLimit', { total: f.money(d.currentOrderTotal ?? r.orderTotal ?? 0), limit: f.money(d.myLimit ?? 0) })}
              </p>
            )}
            <dl className="sau-facts" aria-label={t('salesAuth.detail.facts')}>
              <div>
                <dt>{t('salesAuth.col.order')}</dt>
                <dd>{onOpenOrder ? <button type="button" className="linklike" onClick={() => onOpenOrder(r.orderPublicId!)}>{r.orderNumber}</button> : r.orderNumber}</dd>
              </div>
              <div><dt>{t('salesAuth.col.client')}</dt><dd>{r.clientCode ? `${r.clientCode} · ${r.clientName ?? ''}` : r.clientName}</dd></div>
              <div>
                <dt>{t('salesAuth.detail.orderTotal')}</dt>
                <dd>
                  <span className="mono">{f.money(d.currentOrderTotal ?? r.orderTotal ?? 0)}</span>
                  {d.currentOrderTotal != null && r.orderTotal != null && Math.abs(d.currentOrderTotal - r.orderTotal) > 0.004 && <span className="sau-cell-sub">{t('salesAuth.detail.totalAtRequest', { amount: f.money(r.orderTotal) })}</span>}
                </dd>
              </div>
              {payment ? (
                <>
                  <div><dt>{t('salesAuth.term.requested')}</dt><dd data-testid="sau-term-requested">{r.requestedPaymentLabel || '—'}</dd></div>
                  <div><dt>{t('salesAuth.term.client')}</dt><dd>{r.clientPaymentLabel || '—'}</dd></div>
                </>
              ) : (
                <div>
                  <dt>{t('salesAuth.detail.overdueAtRequest')}</dt>
                  <dd>
                    <span className="mono">{f.money(r.overdueAmount ?? 0)}</span>
                    {r.oldestDaysOverdue != null && <span className="sau-cell-sub">{t('salesAuth.oldest', { n: r.oldestDaysOverdue })}</span>}
                  </dd>
                </div>
              )}
              <div><dt>{t('salesAuth.detail.creditLimit')}</dt><dd className="mono">{d.creditLimit != null ? f.money(d.creditLimit) : t('salesAuth.detail.noCreditLimit')}</dd></div>
              {!payment && <div><dt>{t('salesAuth.detail.yourLimit')}</dt><dd className="mono">{d.myLimit != null ? f.money(d.myLimit) : t('salesAuth.limit.none')}</dd></div>}
              <div><dt>{t('salesAuth.col.requestedBy')}</dt><dd>{r.requestedByName ?? '—'}<span className="sau-cell-sub">{f.dateTime(r.requestedAtUtc)}</span></dd></div>
              {r.requestNote && <div><dt>{payment ? t('salesAuth.term.reason') : t('salesAuth.col.note')}</dt><dd>{r.requestNote}</dd></div>}
              {!payment && d.activeAuthorization?.isCurrent && (
                <div>
                  <dt>{t('salesAuth.detail.promise')}</dt>
                  <dd>{t('salesAuth.detail.promiseLine', { date: f.date(d.activeAuthorization.validUntil), amount: f.money(d.activeAuthorization.maxAmount ?? 0), remaining: f.money(d.activeAuthorization.remaining ?? 0) })}</dd>
                </div>
              )}
              {!pending && (
                <div>
                  <dt>{t('salesAuth.detail.decided')}</dt>
                  <dd>{r.decidedByName ?? '—'}<span className="sau-cell-sub">{r.decidedAtUtc ? f.dateTime(r.decidedAtUtc) : f.dateTime(r.expiresAtUtc)}</span></dd>
                </div>
              )}
              {!pending && r.decisionNote && <div><dt>{t('salesAuth.detail.decisionNote')}</dt><dd>{r.decisionNote}</dd></div>}
            </dl>
            <h3 className="sau-h3">{t('salesAuth.detail.agingTitle', { amount: f.money(d.receivable?.overdue ?? 0) })}</h3>
            <AgingBar aging={d.receivable?.aging} label={t('salesAuth.detail.agingTitle', { amount: f.money(d.receivable?.overdue ?? 0) })} />
            <h3 className="sau-h3">{t('salesAuth.detail.oldestTitle', { n: oldest.length })}</h3>
            <DataTable label={t('salesAuth.detail.oldestTitle', { n: oldest.length })} columns={invColumns} rows={oldest} rowKey={(i) => `${i.docNumber ?? ''}-${i.docDate ?? ''}`} pagination={false} exportable={false} empty={t('salesAuth.detail.noInvoices')} />
          </>
        )}
      </div>
      {approving && d && !payment && <ApproveDialog detail={d} onClose={() => setApproving(false)} onApproved={(res) => { setApproving(false); onClose(); if (onOpenOrder && res.order?.publicId) onOpenOrder(res.order.publicId) }} />}
      {approving && d && payment && <PaymentTermApproveDialog detail={d} onClose={() => setApproving(false)} onApproved={() => { setApproving(false); onClose() }} />}
      {rejecting && r && <RejectDialog requestId={r.publicId!} number={r.orderNumber ?? ''} onClose={() => setRejecting(false)} onRejected={() => setRejecting(false)} />}
      <ConfirmDialog
        open={withdrawing}
        title={t('salesAuth.withdraw.title', { number: r?.orderNumber ?? '' })}
        message={payment ? t('salesAuth.term.withdrawBody') : t('salesAuth.withdraw.body')}
        confirmLabel={t('salesAuth.withdraw.button')}
        onConfirm={async () => {
          await withdraw.mutateAsync({ orderPublicId: r!.orderPublicId!, kind: payment ? 'PAYMENT_TERM' : undefined })
          toast.success(t('salesAuth.withdraw.done', { number: r?.orderNumber ?? '' }))
          setWithdrawing(false)
        }}
        onClose={() => setWithdrawing(false)}
      />
    </Modal>
  )
}

// ---------------------------------------------------------------- autorizar

type ApproveStep = 'form' | 'confirm'

export function ApproveDialog({ detail, onClose, onApproved }: { detail: SalesAuthDetail; onClose: () => void; onApproved: (r: SalesAuthApproveResult) => void }) {
  const t = useT()
  const f = useFormat()
  const decimal = f.settings.decimalSeparator === ',' ? ',' : '.'
  const { approve } = useSalesAuthMutations()
  const canCredit = useCan('orders.credit_override')
  const r = detail.request
  const [note, setNote] = useState('')
  const [grant, setGrant] = useState(false)
  const [draft, setDraft] = useState<PromiseDraft>(EMPTY_PROMISE)
  const [issues, setIssues] = useState<PromiseIssues>({})
  const [step, setStep] = useState<ApproveStep>('form')
  const [error, setError] = useState<string | null>(null)
  const [shortage, setShortage] = useState(false)
  const [allowBackorder, setAllowBackorder] = useState(false)
  const [credit, setCredit] = useState(false)
  const [overrideCredit, setOverrideCredit] = useState(false)
  const busy = approve.isPending
  const total = detail.currentOrderTotal ?? r.orderTotal ?? 0

  const next = () => {
    setError(null)
    if (note.trim().length > MAX_NOTE) return setError(t('salesAuth.errors.noteTooLong'))
    if (grant) {
      const found = promiseIssues({ ...draft, note: '' }, f.today(), decimal)
      setIssues(found)
      if (hasIssues(found)) return
    }
    setStep('confirm')
  }

  const send = async () => {
    setError(null)
    try {
      const res = await approve.mutateAsync({
        requestId: r.publicId!,
        body: {
          note: note.trim() || undefined,
          grantClient: grant ? promiseRequest({ ...draft, note: '' }, decimal) : undefined,
          allowBackorder: allowBackorder || undefined,
          overrideCredit: overrideCredit || undefined,
        },
      })
      toast.success(t('salesAuth.approve.done', { number: r.orderNumber ?? '' }))
      onApproved(res)
    } catch (e) {
      const err = toApiError(e)
      const limit = limitExceededOf(err)
      if (err.code === 'insufficient_stock') setShortage(true)
      if (err.code === 'credit_exceeded') setCredit(true)
      // el 422 del tope (y cualquier otro) con el mensaje del servidor tal cual; se vuelve al formulario para corregir (p. ej. el monto de la promesa)
      setError(limit ? limit.message : applyProblemDetails(e).title)
      if (limit?.kind === 'PROMISE') setIssues({})
      setStep('form')
    }
  }

  return (
    <Modal
      open
      size="md"
      title={t('salesAuth.approve.title', { number: r.orderNumber ?? '' })}
      onClose={onClose}
      dismissible={!busy}
      footer={
        step === 'form' ? (
          <>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
            <button type="button" className="btn flow" onClick={next} disabled={busy}>{t('salesAuth.approve.next')}</button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={() => setStep('form')} disabled={busy}>{t('salesAuth.approve.back')}</button>
            <button type="button" className="btn flow" onClick={() => void send()} disabled={busy}>{busy ? t('common.loading') : t('salesAuth.approve.confirm')}</button>
          </>
        )
      }
    >
      <div className="pb sau-form">
        {step === 'form' ? (
          <>
            <p className="help">{t('salesAuth.approve.help', { total: f.money(total), overdue: f.money(r.overdueAmount ?? 0) })}</p>
            <div className="f">
              <label htmlFor="sau-appr-note">{t('salesAuth.approve.note')}</label>
              <textarea id="sau-appr-note" rows={2} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby="sau-appr-note-help" />
              <p className="help" id="sau-appr-note-help">{t('salesAuth.approve.noteHelp')}</p>
            </div>
            <label className="sw sau-sw">
              <input type="checkbox" role="switch" checked={grant} onChange={(e) => (setGrant(e.target.checked), setIssues({}), setError(null))} />
              <span className="tk" aria-hidden="true" />
              <span>{t('salesAuth.approve.grant', { name: r.clientName ?? '' })}</span>
            </label>
            {grant && (
              <div className="sau-grant">
                <PromiseFields idPrefix="sau-appr" draft={draft} onChange={(p) => (setIssues({}), setError(null), setDraft((d) => ({ ...d, ...p })))} issues={issues} myLimit={detail.myLimit} showNote={false} />
                <p className="help">{t('salesAuth.approve.grantHelp')}</p>
              </div>
            )}
            {shortage && (
              <label className="sw sau-sw">
                <input type="checkbox" role="switch" checked={allowBackorder} onChange={(e) => setAllowBackorder(e.target.checked)} />
                <span className="tk" aria-hidden="true" />
                <span>{t('salesAuth.approve.backorder')}</span>
              </label>
            )}
            {credit &&
              (canCredit ? (
                <label className="sw sau-sw">
                  <input type="checkbox" role="switch" checked={overrideCredit} onChange={(e) => setOverrideCredit(e.target.checked)} />
                  <span className="tk" aria-hidden="true" />
                  <span>{t('sales.check.override')}</span>
                </label>
              ) : (
                <p className="help">{t('sales.check.needOverride')}</p>
              ))}
          </>
        ) : (
          <div className="sau-confirm" role="status">
            <p><b>{t('salesAuth.approve.confirmTitle', { number: r.orderNumber ?? '' })}</b></p>
            <p>{t('salesAuth.approve.confirmBody', { total: f.money(total), client: r.clientName ?? '', overdue: f.money(r.overdueAmount ?? 0) })}</p>
            {grant && <p>{t('salesAuth.approve.confirmGrant', { date: f.date(draft.validUntil), amount: f.money(promiseRequest(draft, decimal).maxAmount) })}</p>}
            {allowBackorder && <p>{t('salesAuth.approve.confirmBackorder')}</p>}
          </div>
        )}
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- 2026-12-15: aprobar el cambio de término de pago

export function PaymentTermApproveDialog({ detail, onClose, onApproved }: { detail: SalesAuthDetail; onClose: () => void; onApproved: (r: SalesAuthApproveResult) => void }) {
  const t = useT()
  const { approve } = useSalesAuthMutations()
  const r = detail.request
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = approve.isPending
  const send = async () => {
    setError(null)
    if (note.trim().length > MAX_NOTE) return setError(t('salesAuth.errors.noteTooLong'))
    try {
      const res = await approve.mutateAsync({ requestId: r.publicId!, body: { note: note.trim() || undefined } })
      toast.success(t('salesAuth.term.approved', { number: r.orderNumber ?? '' }))
      onApproved(res)
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }
  return (
    <Modal
      open
      size="sm"
      title={t('salesAuth.term.approveTitle', { number: r.orderNumber ?? '' })}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className="btn flow" onClick={() => void send()} disabled={busy}>{busy ? t('common.loading') : t('salesAuth.approve.button')}</button>
        </>
      }
    >
      <div className="pb sau-form">
        <div className="sau-confirm" role="status">
          <p>{t('salesAuth.term.approveBody', { term: r.requestedPaymentLabel || '—', client: r.clientPaymentLabel || '—' })}</p>
        </div>
        <div className="f">
          <label htmlFor="sau-term-note">{t('salesAuth.approve.note')}</label>
          <textarea id="sau-term-note" rows={2} maxLength={MAX_NOTE} value={note} onChange={(e) => (setNote(e.target.value), setError(null))} />
        </div>
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- rechazar

export function RejectDialog({ requestId, number, onClose, onRejected }: { requestId: string; number: string; onClose: () => void; onRejected: () => void }) {
  const t = useT()
  const { reject } = useSalesAuthMutations()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = reject.isPending
  const send = async () => {
    setError(null)
    const issue = requiredNoteIssue(note)
    if (issue) return setError(t(`salesAuth.errors.${issue}`))
    try {
      await reject.mutateAsync({ requestId, note: note.trim() })
      toast.success(t('salesAuth.reject.done', { number }))
      onRejected()
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }
  return (
    <Modal
      open
      size="sm"
      title={t('salesAuth.reject.title', { number })}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className="btn danger" onClick={() => void send()} disabled={busy}>{busy ? t('common.loading') : t('salesAuth.reject.button')}</button>
        </>
      }
    >
      <div className="pb sau-form">
        <div className="f">
          <label htmlFor="sau-rej-note">{t('salesAuth.reject.note')}</label>
          <textarea id="sau-rej-note" rows={3} maxLength={MAX_NOTE} value={note} aria-required onChange={(e) => (setNote(e.target.value), setError(null))} aria-describedby="sau-rej-note-help" />
          <p className="help" id="sau-rej-note-help">{t('salesAuth.reject.noteHelp')}</p>
        </div>
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
