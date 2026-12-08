// Lote 258 — la promesa de pago: «Autorizar a vender hasta [fecha] por [monto]» (fecha Y monto OBLIGATORIOS; nota opcional) con el tope propio a la vista. Los
// campos los usan la casilla al autorizar una solicitud, la ficha del cliente y el informe de Morosidad; `GrantPromiseDialog` es el diálogo de la ficha y del informe
// (POST /clients/{id}/overdue-authorizations): crear otra promesa cierra la vigente (una sola por cliente) y un 422 del tope sale con el mensaje del servidor tal cual.
import { useState } from 'react'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { DateField, Modal, toast } from '../../../kernel/ui'
import { MyLimitText } from './AuthParts'
import { usePromiseMutations } from './salesAuthApi'
import { EMPTY_PROMISE, MAX_NOTE, exceedsLimit, hasIssues, maxPromiseDate, parseAmount, promiseIssues, promiseRequest, type ClientPromise, type PromiseDraft, type PromiseIssues } from './salesAuthRules'
import './salesAuth.css'

export interface PromiseFieldsProps {
  idPrefix: string
  draft: PromiseDraft
  onChange: (patch: Partial<PromiseDraft>) => void
  issues: PromiseIssues
  myLimit: number | null | undefined
  showNote?: boolean
}

export function PromiseFields({ idPrefix, draft, onChange, issues, myLimit, showNote = true }: PromiseFieldsProps) {
  const t = useT()
  const f = useFormat()
  const today = f.today()
  const decimal = f.settings.decimalSeparator === ',' ? ',' : '.'
  const amount = parseAmount(draft.maxAmount, decimal)
  const over = exceedsLimit(amount, myLimit)
  const err = (k: keyof PromiseIssues) => (issues[k] ? t(`salesAuth.errors.${issues[k]}`) : null)
  return (
    <>
      <div className="r2">
        <div className="f">
          <label htmlFor={`${idPrefix}-until`}>{t('salesAuth.promise.validUntil')}</label>
          <DateField
            id={`${idPrefix}-until`}
            value={draft.validUntil}
            min={today}
            max={maxPromiseDate(today)}
            autoOpen={false}
            onChange={(v) => onChange({ validUntil: v })}
            aria-required
            aria-invalid={issues.validUntil ? true : undefined}
            aria-describedby={issues.validUntil ? `${idPrefix}-until-err` : `${idPrefix}-until-help`}
          />
          {err('validUntil') ? <p className="ferr" id={`${idPrefix}-until-err`} role="alert">{err('validUntil')}</p> : <p className="help" id={`${idPrefix}-until-help`}>{t('salesAuth.promise.validUntilHelp')}</p>}
        </div>
        <div className="f">
          <label htmlFor={`${idPrefix}-amount`}>{t('salesAuth.promise.maxAmount')}</label>
          <input
            id={`${idPrefix}-amount`}
            className="mono"
            inputMode="decimal"
            autoComplete="off"
            value={draft.maxAmount}
            onChange={(e) => onChange({ maxAmount: e.target.value })}
            aria-required
            aria-invalid={issues.maxAmount ? true : undefined}
            aria-describedby={`${idPrefix}-amount-help${issues.maxAmount ? ` ${idPrefix}-amount-err` : ''}`}
          />
          <p className="help" id={`${idPrefix}-amount-help`}>
            <MyLimitText limit={myLimit} />
            {over && myLimit != null && <> · <span className="sau-late">{t('salesAuth.promise.overLimit', { amount: f.money(myLimit) })}</span></>}
          </p>
          {err('maxAmount') && <p className="ferr" id={`${idPrefix}-amount-err`} role="alert">{err('maxAmount')}</p>}
        </div>
      </div>
      {showNote && (
        <div className="f">
          <label htmlFor={`${idPrefix}-note`}>{t('salesAuth.promise.note')}</label>
          <textarea id={`${idPrefix}-note`} rows={2} maxLength={MAX_NOTE} value={draft.note} onChange={(e) => onChange({ note: e.target.value })} />
          {err('note') && <p className="ferr" role="alert">{err('note')}</p>}
        </div>
      )}
    </>
  )
}

export interface GrantPromiseDialogProps {
  open: boolean
  clientPublicId: string
  clientName: string
  myLimit: number | null | undefined
  /** La promesa vigente (crear otra la cierra). */
  current?: ClientPromise | null
  onClose: () => void
}

export function GrantPromiseDialog({ open, clientPublicId, clientName, myLimit, current, onClose }: GrantPromiseDialogProps) {
  const t = useT()
  const f = useFormat()
  const { grant } = usePromiseMutations()
  const decimal = f.settings.decimalSeparator === ',' ? ',' : '.'
  const [draft, setDraft] = useState<PromiseDraft>(EMPTY_PROMISE)
  const [issues, setIssues] = useState<PromiseIssues>({})
  const [error, setError] = useState<string | null>(null)
  const busy = grant.isPending
  const close = () => {
    if (busy) return
    setDraft(EMPTY_PROMISE)
    setIssues({})
    setError(null)
    onClose()
  }
  const save = async () => {
    setError(null)
    const found = promiseIssues(draft, f.today(), decimal)
    setIssues(found)
    if (hasIssues(found)) return
    try {
      await grant.mutateAsync({ clientPublicId, body: promiseRequest(draft, decimal) })
      toast.success(t('salesAuth.promise.granted', { name: clientName }))
      setDraft(EMPTY_PROMISE)
      onClose()
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }
  return (
    <Modal
      open={open}
      size="md"
      title={t('salesAuth.promise.grantTitle', { name: clientName })}
      onClose={close}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={close} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className="btn flow" onClick={() => void save()} disabled={busy}>{busy ? t('common.loading') : t('salesAuth.promise.grant')}</button>
        </>
      }
    >
      <div className="pb sau-form">
        <p className="help">{t('salesAuth.promise.grantHelp')}</p>
        {current?.isCurrent && (
          <p className="note" role="status">{t('salesAuth.promise.replaces', { date: f.date(current.validUntil), amount: f.money(current.maxAmount ?? 0), remaining: f.money(current.remaining ?? 0) })}</p>
        )}
        <PromiseFields
          idPrefix="sau-grant"
          draft={draft}
          onChange={(p) => {
            setIssues({})
            setError(null)
            setDraft((d) => ({ ...d, ...p }))
          }}
          issues={issues}
          myLimit={myLimit}
        />
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
