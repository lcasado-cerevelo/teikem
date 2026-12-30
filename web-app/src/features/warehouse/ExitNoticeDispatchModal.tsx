// Lote 145 — despachar contra un aviso de salida: por línea con algo reservado se escribe cuánto sale (por omisión todo lo reservado; 0 = no sale esa línea).
// El servidor consume la reserva, saca el inventario y crea la recolección enlazada; la posición/lote son los reservados (que ya siguen la rotación). Permiso warehouse.pick.
import { useState } from 'react'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Modal, toast } from '../../kernel/ui'
import { useExitNoticeMutations, type ExitNoticeDto } from './exitNoticeApi'
import { dispatchLines, dispatchQuantityIssue } from './exitNoticeRules'
import { PackCapture, PackEquivalent } from './PackQuantity'
import { useProductPacks } from './useProductPacks'

export function ExitNoticeDispatchModal({ notice, onClose, onDone }: { notice: ExitNoticeDto; onClose: () => void; onDone?: () => void }) {
  const t = useT()
  const f = useFormat()
  const { dispatch } = useExitNoticeMutations()
  const lines = (notice.lines ?? []).filter((l) => (l.qtyReserved ?? 0) > 0)
  // empaque de DESPACHO (2026-12-30): equivalente y captura por empaque; salen unidades
  const packOf = useProductPacks(lines.map((l) => l.productPublicId), 'dispatch')
  const [qtys, setQtys] = useState<Record<number, number | null>>(() => Object.fromEntries(lines.map((l) => [l.id!, l.qtyReserved ?? 0])))
  const [note, setNote] = useState('')
  // por omisión sale todo lo reservado con un solo clic; las cantidades por línea quedan detrás de «Ajustar cantidades»
  const [adjust, setAdjust] = useState(false)
  const totalReserved = lines.reduce((sum, l) => sum + (l.qtyReserved ?? 0), 0)
  const issues = Object.fromEntries(lines.map((l) => [l.id!, dispatchQuantityIssue(qtys[l.id!], l.qtyReserved ?? 0)]))
  const body = dispatchLines(qtys)
  const invalid = Object.values(issues).some(Boolean) || body.length === 0

  const submit = async () => {
    try {
      const r = await dispatch.mutateAsync({ id: notice.publicId!, body: { lines: body, note: note.trim() || null } })
      toast.success(t('warehouse.exitNotices.dispatched', { number: r.pickBatchNumber ?? '' }))
      ;(onDone ?? onClose)()
    } catch (e) {
      toast.error(applyProblemDetails(e).title)
    }
  }

  return (
    <Modal
      open
      size="md"
      title={t('warehouse.exitNotices.dispatchTitle', { number: notice.number ?? '' })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn flow" disabled={invalid || dispatch.isPending} onClick={() => void submit()}>
            {dispatch.isPending ? t('common.loading') : adjust ? t('warehouse.exitNotices.dispatchConfirm') : t('warehouse.exitNotices.dispatchAll')}
          </button>
        </>
      }
    >
      {!adjust ? (
        <>
          <p>{t('warehouse.exitNotices.dispatchAllBody', { units: f.number(totalReserved), lines: lines.length })}</p>
          <ul className="split-list">
            {lines.map((l) => (
              <li key={l.id}>
                <span>
                  <b className="mono">{l.sku}</b> · {l.productName}
                  {l.lotNumber ? ` · ${l.lotNumber}` : ''}
                </span>
                <span className="mono wpk-qty">
                  <span>{f.number(l.qtyReserved ?? 0)}</span>
                  <PackEquivalent quantity={l.qtyReserved} pack={packOf(l.productPublicId)} />
                </span>
              </li>
            ))}
          </ul>
          <button type="button" className="btn sm" onClick={() => setAdjust(true)}>
            {t('warehouse.exitNotices.dispatchAdjust')}
          </button>
        </>
      ) : (
        <p className="help">{t('warehouse.exitNotices.dispatchHelp')}</p>
      )}
      <div className="dt-scroll" hidden={!adjust}>
        <table className="lst wpk-stack">
          <thead>
            <tr>
              <th>{t('warehouse.exitNotices.col.product')}</th>
              <th>{t('warehouse.exitNotices.col.lot')}</th>
              <th className="wpk-r">{t('warehouse.exitNotices.col.reserved')}</th>
              <th className="wpk-r">{t('warehouse.exitNotices.dispatchQty')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const issue = issues[l.id!]
              return (
                <tr key={l.id}>
                  <td>
                    <b className="mono">{l.sku}</b>
                    <div className="sub">{l.productName}</div>
                  </td>
                  <td data-label={t('warehouse.exitNotices.col.lot')}>{l.lotNumber ?? '—'}</td>
                  <td className="mono wpk-r" data-label={t('warehouse.exitNotices.col.reserved')}>
                    {f.number(l.qtyReserved ?? 0)}
                  </td>
                  <td className="wpk-r" data-label={t('warehouse.exitNotices.dispatchQty')}>
                    <div className="wpk-end">
                      <input
                        id={`dq-${l.id}`}
                        className="wpk-input"
                        type="number"
                        min={0}
                        step="0.001"
                        inputMode="decimal"
                        aria-label={t('warehouse.exitNotices.dispatchQtyOf', { sku: l.sku ?? '' })}
                        value={qtys[l.id!] ?? ''}
                        aria-invalid={issue ? true : undefined}
                        onChange={(e) => setQtys((s) => ({ ...s, [l.id!]: e.target.value === '' ? null : Number(e.target.value) }))}
                      />
                      {issue && (
                        <p className="ferr" role="alert" style={{ margin: '4px 0 0' }}>
                          {t(issue)}
                        </p>
                      )}
                      <PackCapture
                        pack={packOf(l.productPublicId)}
                        quantity={qtys[l.id!]}
                        label={t('warehouse.exitNotices.dispatchQtyOf', { sku: l.sku ?? '' })}
                        onUse={(units) => setQtys((s) => ({ ...s, [l.id!]: units }))}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="f" style={{ marginTop: 12 }}>
        <label htmlFor="dispatch-note">{t('warehouse.exitNotices.dispatchNote')}</label>
        <input id="dispatch-note" type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  )
}
