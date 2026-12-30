// 2026-12-15 (requerimiento 9, pedidos parciales) — en la ficha de la orden de venta: el bloque «Por confirmar» con lo que el cliente todavía tiene que confirmar
// (producto, cantidad e importe) y, por línea, «Confirmar» (todo o una parte; con «dejar en backorder lo que falte») y «Descartar» (con motivo). Lo ve todo el
// que ve la orden; los botones, el dueño del pedido (sales.create) o quien tenga sales.modify (el servidor revisa que sea el dueño: si no, 403 con el motivo).
// Cómo se confirma lo dice el servidor (pendingConfirmRoute): en el borrador pasa a confirmado sin reservar; en una solicitada sin recolectar la línea reserva;
// con algo ya recolectado o facturado nace una orden de adición.
import { useState } from 'react'
import { Can } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Chip, Modal, toast } from '../../kernel/ui'
import { useEditSignature } from './editSignature/editSignatureContext'
import { PackOfferHint } from './PackDiscountParts'
import { pricedPackOf } from './packDiscountRules'
import { PackQtyFields, usePackErrorText } from './PackQtyFields'
import { parseNumber } from './salesRules'
import { useSalesMutations, type SalesOrderDto, type SalesOrderLineDto } from './salesApi'
import { pendingLines, pendingQtyIssue, routeHelpKey } from './pendingConfirmRules'
import { catalogItemOf } from './wizard/priceSource'
import { useSalesCatalog } from './wizard/wizardApi'
import { packOf } from './wizard/wizardRules'

import './pendingConfirm.css'

type Action = { kind: 'confirm' | 'discard'; line: SalesOrderLineDto }

function PendingDialog({ order, action, onClose }: { order: SalesOrderDto; action: Action; onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const { confirmPending, discardPending } = useSalesMutations()
  const pending = action.line.qtyPendingConfirm ?? 0
  const [qty, setQty] = useState(String(pending))
  const [backorder, setBackorder] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = confirmPending.isPending || discardPending.isPending
  const confirming = action.kind === 'confirm'
  // 2026-12-30: se confirma en múltiplos del paquete de venta del precio de hoy (descartar no lo exige); sin regla, una casilla
  const catalog = useSalesCatalog(confirming ? order.clientPublicId ?? null : null)
  const pack = confirming ? packOf(catalogItemOf(catalog.data, action.line.productPublicId)) : null
  const packError = usePackErrorText()

  const save = async () => {
    setError(null)
    const issue = pendingQtyIssue(qty, pending)
    if (issue) return setError(t(`salesPending.errors.${issue}`, { n: f.number(pending) }))
    const badPack = packError(action.line.sku ?? '', pack, qty)
    if (badPack) return setError(badPack)
    const q = parseNumber(qty)!
    const quantity = q === pending ? undefined : q
    try {
      if (confirming) {
        await confirmPending.mutateAsync({ id: order.publicId!, lineId: action.line.id!, quantity, allowBackorder: backorder || undefined })
        toast.success(t('salesPending.confirmed', { n: f.number(q), sku: action.line.sku ?? '' }))
      } else {
        if (reason.trim() === '') return setError(t('salesPending.errors.reason'))
        await discardPending.mutateAsync({ id: order.publicId!, lineId: action.line.id!, quantity, reason: reason.trim() })
        toast.success(t('salesPending.discarded', { n: f.number(q), sku: action.line.sku ?? '' }))
      }
      onClose()
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }

  return (
    <Modal
      open
      size="sm"
      title={t(confirming ? 'salesPending.confirmTitle' : 'salesPending.discardTitle', { sku: action.line.sku ?? '' })}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className={confirming ? 'btn flow' : 'btn danger'} onClick={() => void save()} disabled={busy}>
            {busy ? t('common.loading') : t(confirming ? 'salesPending.confirm' : 'salesPending.discard')}
          </button>
        </>
      }
    >
      <div className="pb sales-form">
        <p className="help">{action.line.productName}</p>
        <PackOfferHint pack={pricedPackOf(action.line.unitPrice, action.line)} packOnly={pack !== null} />
        {confirming && <p className="note" role="status">{t(routeHelpKey(order.pendingConfirmRoute))}</p>}
        <div className="f">
          {pack ? (
            <PackQtyFields sku={action.line.sku ?? ''} name={action.line.productName ?? ''} pack={pack} quantity={qty} keepOne onSet={(v) => (setQty(v), setError(null))} />
          ) : (
            <>
              <label htmlFor="spc-qty">{t(confirming ? 'salesPending.qtyConfirm' : 'salesPending.qtyDiscard')}</label>
              <input id="spc-qty" inputMode="decimal" className="sales-qty" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))} />
            </>
          )}
          <p className="help">{t('salesPending.qtyHelp', { n: f.number(pending) })}</p>
        </div>
        {confirming && order.pendingConfirmRoute !== 'DRAFT_IN_PLACE' && (
          <label className="spc-check">
            <input type="checkbox" checked={backorder} onChange={(e) => setBackorder(e.target.checked)} />
            <span>{t('salesPending.allowBackorder')}</span>
          </label>
        )}
        {!confirming && (
          <div className="f">
            <label htmlFor="spc-reason">{t('salesPending.reason')}<span className="req" aria-hidden="true"> *</span></label>
            <textarea id="spc-reason" rows={3} maxLength={300} value={reason} aria-required onChange={(e) => (setReason(e.target.value), setError(null))} />
          </div>
        )}
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

/** El bloque «Por confirmar» de la ficha (nada si la orden no tiene nada por confirmar). `readOnly` = la orden de otro vendedor sin permiso para editarla: sin botones. */
export function PendingConfirmSection({ order, readOnly = false }: { order: SalesOrderDto; readOnly?: boolean }) {
  const t = useT()
  const f = useFormat()
  const sign = useEditSignature()
  const [action, setAction] = useState<Action | null>(null)
  const start = (a: Action) => void sign.ensure(order).then((yes) => yes && setAction(a))
  const lines = pendingLines(order)
  if (lines.length === 0) return null
  const actionable = !readOnly && order.pendingConfirmRoute != null && order.pendingConfirmRoute !== 'BLOCKED'
  return (
    <section className="spc" aria-labelledby="spc-title" data-testid="pending-confirm">
      <h4 id="spc-title">
        {t('salesPending.title')} <Chip tone="warn">{t('salesPending.amount', { amount: f.money(order.pendingConfirmAmount ?? 0) })}</Chip>
      </h4>
      <p className="help">{t('salesPending.help')}</p>
      <ul className="spc-lines">
        {lines.map((l) => (
          <li key={l.id} className="spc-line">
            <div className="spc-main">
              <b className="mono">{l.sku}</b>
              <span className="help">{l.productName}</span>
              <PackOfferHint pack={pricedPackOf(l.unitPrice, l)} />
            </div>
            <span className="mono spc-qty">{t('salesPending.lineQty', { n: f.number(l.qtyPendingConfirm ?? 0) })}</span>
            <span className="mono spc-amt">{f.money(l.pendingConfirmAmount ?? 0)}</span>
            {actionable && (
              <Can perm="sales.create|sales.modify">
                <span className="spc-actions">
                  <button type="button" className="btn sm flow" onClick={() => start({ kind: 'confirm', line: l })} aria-label={t('salesPending.confirmOf', { sku: l.sku ?? '' })}>
                    {t('salesPending.confirm')}
                  </button>
                  <button type="button" className="btn sm" onClick={() => start({ kind: 'discard', line: l })} aria-label={t('salesPending.discardOf', { sku: l.sku ?? '' })}>
                    {t('salesPending.discard')}
                  </button>
                </span>
              </Can>
            )}
          </li>
        ))}
      </ul>
      {action && <PendingDialog order={order} action={action} onClose={() => setAction(null)} />}
    </section>
  )
}
