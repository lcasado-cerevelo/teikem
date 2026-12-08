// Lote 258 — «Pedir autorización» (sales.create): lo que se ofrece dentro del aviso de bloqueo por vencido (`OverdueBlockedNotice`, ventana de la orden y asistente) a
// quien NO puede autorizar. Si el servidor dice que se puede pedir (`canRequestAuthorization`), el botón abre el diálogo con una nota opcional para quien autoriza
// («el cliente paga el viernes») → POST /sales-orders/{id}/request-authorization; la orden sigue en borrador, «Pendiente de autorización», bloqueada para editar y sin
// reservar. Si ya hay una solicitud pendiente (`pendingRequestId`) solo lo dice. Los errores del servidor (409 «ya tiene una solicitud pendiente», «el cliente no
// está bloqueado»…) salen tal cual en el diálogo.
import { useState } from 'react'
import { Can } from '../../../kernel/access'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useT } from '../../../kernel/i18n'
import { Modal, toast } from '../../../kernel/ui'
import type { OverdueBlock } from '../overdue/overdueRules'
import { useSalesAuthMutations } from './salesAuthApi'
import { MAX_NOTE, type SalesAuthItem } from './salesAuthRules'
import './salesAuth.css'

export interface RequestAuthorizationDialogProps {
  open: boolean
  order: { publicId: string; number?: string | null }
  onClose: () => void
  /** La solicitud quedó creada (PENDING). */
  onDone: (item: SalesAuthItem) => void
}

export function RequestAuthorizationDialog({ open, order, onClose, onDone }: RequestAuthorizationDialogProps) {
  const t = useT()
  const { request } = useSalesAuthMutations()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = request.isPending
  const close = () => {
    if (busy) return
    setNote('')
    setError(null)
    onClose()
  }
  const send = async () => {
    setError(null)
    if (note.trim().length > MAX_NOTE) return setError(t('salesAuth.errors.noteTooLong'))
    try {
      const item = await request.mutateAsync({ orderPublicId: order.publicId, note: note.trim() || undefined })
      toast.success(t('salesAuth.request.done', { number: order.number ?? '' }))
      setNote('')
      onDone(item)
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }
  return (
    <Modal
      open={open}
      size="sm"
      title={t('salesAuth.request.title', { number: order.number ?? '' })}
      onClose={close}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={close} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className="btn flow" onClick={() => void send()} disabled={busy}>{busy ? t('common.loading') : t('salesAuth.request.send')}</button>
        </>
      }
    >
      <div className="pb sau-form">
        <p>{t('salesAuth.request.body')}</p>
        <div className="f">
          <label htmlFor="sau-req-note">{t('salesAuth.request.note')}</label>
          <textarea id="sau-req-note" rows={3} maxLength={MAX_NOTE} value={note} placeholder={t('salesAuth.request.notePlaceholder')} onChange={(e) => setNote(e.target.value)} aria-describedby="sau-req-note-help" />
          <p className="help" id="sau-req-note-help">{t('salesAuth.request.noteHelp')}</p>
        </div>
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

/**
 * Lo que va dentro del aviso de bloqueo para quien no puede autorizar: «Ya hay una solicitud pendiente» o el botón «Pedir autorización» (si el servidor lo permite).
 * Sin `sales.create` no se pinta.
 */
export function RequestAuthorizationAction({ block, order, onRequested, disabled }: { block: OverdueBlock; order: { publicId: string; number?: string | null }; onRequested: (item: SalesAuthItem) => void; disabled?: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (block.pendingRequestId) return <p className="odu-line sau-pending-line" role="status">{t('salesAuth.notice.pending')}</p>
  if (!block.canRequestAuthorization) return null
  return (
    <Can perm="sales.create">
      <p className="odu-line odu-muted">{t('salesAuth.notice.canRequest')}</p>
      <div className="odu-acts">
        <button type="button" className="btn flow" disabled={disabled} onClick={() => setOpen(true)}>{t('salesAuth.request.send')}</button>
      </div>
      <RequestAuthorizationDialog
        open={open}
        order={order}
        onClose={() => setOpen(false)}
        onDone={(item) => {
          setOpen(false)
          onRequested(item)
        }}
      />
    </Can>
  )
}
