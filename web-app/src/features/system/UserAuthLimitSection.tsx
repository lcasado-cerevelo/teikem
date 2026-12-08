// Lote 258 — ficha del usuario (Sistema → Roles y usuarios → Editar) → «Tope de autorización de ventas con vencido» (admin.users, módulo SALES_ORDERS): el monto
// máximo de UNA orden o UNA promesa de pago que esta persona puede autorizar a un cliente con facturas vencidas (no es un acumulado). Sin tope = sin límite (lo de
// siempre). Se pone o cambia con PUT y se quita con DELETE (/users/{id}/overdue-auth-limit); queda en la bitácora. Los errores del servidor salen tal cual.
import { useState } from 'react'
import { ModuleKeys, useCan, useModule } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { toast } from '../../kernel/ui'
import { useUserAuthLimit, useUserAuthLimitMutations } from '../sales/authorizations/salesAuthApi'
import { limitIssue, parseAmount } from '../sales/authorizations/salesAuthRules'
import '../sales/authorizations/salesAuth.css'

export function UserAuthLimitSection({ userId }: { userId: number | null | undefined }) {
  const sales = useModule(ModuleKeys.SalesOrders)
  const canAdmin = useCan('admin.users')
  if (!sales || !canAdmin || !userId) return null
  return <LimitBody userId={userId} />
}

function LimitBody({ userId }: { userId: number }) {
  const t = useT()
  const f = useFormat()
  const decimal = f.settings.decimalSeparator === ',' ? ',' : '.'
  const q = useUserAuthLimit(userId)
  const { set, remove } = useUserAuthLimitMutations()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = set.isPending || remove.isPending
  const d = q.data
  const id = `sau-limit-${userId}`

  const save = async () => {
    setError(null)
    const issue = limitIssue(text, decimal)
    if (issue) return setError(t(`salesAuth.errors.${issue === 'amountRequired' ? 'limitRequired' : 'limitInvalid'}`))
    try {
      await set.mutateAsync({ userId, maxAmount: parseAmount(text, decimal) ?? 0 })
      setText('')
      toast.success(t('salesAuth.limit.saved'))
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }
  const clear = async () => {
    setError(null)
    try {
      await remove.mutateAsync({ userId })
      setText('')
      toast.success(t('salesAuth.limit.removed'))
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }

  return (
    <section className="sau-user-limit" aria-labelledby={`${id}-h`} data-testid="user-auth-limit">
      <h3 id={`${id}-h`}>{t('salesAuth.limit.title')}</h3>
      {q.isError ? (
        <p className="ferr" role="alert">{applyProblemDetails(q.error).title}</p>
      ) : (
        <>
          <p className="help">{t('salesAuth.limit.help')}</p>
          <p role="status">
            <b>{!d ? t('common.loading') : d.hasLimit && d.maxAmount != null ? t('salesAuth.limit.current', { amount: f.money(d.maxAmount) }) : t('salesAuth.limit.none')}</b>
            {d?.updatedAtUtc && <span className="sau-cell-sub">{t('salesAuth.limit.updated', { name: d.updatedByName ?? '—', when: f.dateTime(d.updatedAtUtc) })}</span>}
          </p>
          <div className="sau-user-limit-row">
            <div className="f">
              <label htmlFor={id}>{t('salesAuth.limit.amount')}</label>
              <input id={id} className="mono" inputMode="decimal" autoComplete="off" value={text} onChange={(e) => (setText(e.target.value), setError(null))} aria-invalid={error ? true : undefined} />
            </div>
            <button type="button" className="btn flow" onClick={() => void save()} disabled={busy}>{t('salesAuth.limit.save')}</button>
            {d?.hasLimit && (
              <button type="button" className="btn" onClick={() => void clear()} disabled={busy}>{t('salesAuth.limit.remove')}</button>
            )}
          </div>
          {error && <p className="ferr" role="alert">{error}</p>}
        </>
      )}
    </section>
  )
}
