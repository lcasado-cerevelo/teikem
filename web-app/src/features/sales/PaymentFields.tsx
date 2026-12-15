// Lote 260 — los campos de la FORMA DE PAGO de una orden de venta (forma, término del crédito y, si hace falta, el motivo), con la regla del perfil del cliente:
// sin `sales.payment.loosen` solo las formas iguales o más estrictas que la del cliente (con una sola posible, de solo lectura y con la explicación); con el permiso,
// todas, las más flexibles marcadas, y al escoger una de ellas el MOTIVO obligatorio (hasta 300). Sin regla (sin cliente o sin catálogo) se comporta como siempre:
// todas las formas del catálogo de valores. Devuelve los campos sueltos (`.f`) para que cada pantalla los acomode en su rejilla. Lo usan el asistente, la ventana
// de la orden y «Modificar la orden».
// 2026-12-15: con una forma distinta y sin sales.payment.approve avisa que, al enviar, el cambio queda pendiente de aprobación (la orden sigue su curso).
import type { ReactNode } from 'react'
import { useCan } from '../../kernel/access'
import { useT } from '../../kernel/i18n'
import { Chip } from '../../kernel/ui'
import { isCreditTerm } from './salesRules'
import {
  isLooserChoice,
  isShownMethod,
  isShownTerm,
  methodChoices,
  optionText,
  PAYMENT_NOTE_MAX,
  termChoices,
  type PaymentPolicy,
  type PaymentServerErrors,
} from './paymentChoice'
import './paymentFields.css'

export interface PaymentFieldsLabels {
  payment: string
  paymentNone: string
  term: string
  termNone: string
}

export interface PaymentFieldsProps {
  /** Prefijo de los id (`wz` → `wz-pay`, `wz-term`, `wz-pay-note`). */
  idPrefix: string
  policy: PaymentPolicy | null
  method: string
  term: string
  note: string
  /** Hace falta el motivo (lo escogido es más flexible y distinto de lo guardado). */
  noteNeeded: boolean
  onMethod: (method: string) => void
  onTerm: (term: string) => void
  onNote: (note: string) => void
  /** Textos de cada pantalla (ya traducidos): la etiqueta de la forma, «sin escoger», la del término y «escoja el término». */
  labels: PaymentFieldsLabels
  /** Sin regla: las formas y los términos del catálogo de valores (como siempre). */
  fallbackMethods: readonly { code: string; label: string }[]
  fallbackTerms: readonly { code: string; label: string }[]
  disabled?: boolean
  /** Mensajes del servidor tal cual (403 en la forma, 400 en el motivo). */
  serverErrors?: PaymentServerErrors
  /** Problema local del motivo, ya traducido. */
  noteError?: string | null
  /** Lo que va debajo del campo de la forma (p. ej. la marca «Cambió la forma de pago»). */
  methodExtra?: ReactNode
}

export function PaymentFields({ idPrefix, policy, method, term, note, noteNeeded, onMethod, onTerm, onNote, labels, fallbackMethods, fallbackTerms, disabled, serverErrors, noteError, methodExtra }: PaymentFieldsProps) {
  const t = useT()
  const payId = `${idPrefix}-pay`
  const termId = `${idPrefix}-term`
  const noteId = `${idPrefix}-pay-note`
  const helpId = `${idPrefix}-pay-help`
  const errId = `${idPrefix}-pay-err`
  const clientTerm = policy ? policy.clientTermLabel ?? t('salesPayment.clientNoTerm') : ''
  const looser = isLooserChoice(policy, method, term)
  // 2026-12-15 (requerimiento 2): sin «Aprobar cambios de término de pago», el término distinto queda pendiente de aprobación al enviar la orden
  const canApprove = useCan('sales.payment.approve')
  const tag = (c: { isLooser: boolean; isStored: boolean; label: string }) =>
    [c.label, c.isLooser ? t('salesPayment.looserTag') : '', c.isStored ? t('salesPayment.storedTag') : ''].filter(Boolean).join(' · ')

  const methodOptions = policy
    ? methodChoices(policy).map((m) => ({ code: m.code, label: tag(m) }))
    : fallbackMethods.map((m) => ({ code: m.code, label: m.label }))
  // un valor que no está en la lista (p. ej. de otra pantalla) se sigue viendo, para que el select no mienta
  if (policy && !isShownMethod(policy, method)) methodOptions.push({ code: method, label: method })
  const termOptions = policy
    ? termChoices(policy, method).map((o) => ({ code: o.code, label: tag(o) }))
    : fallbackTerms.filter((o) => isCreditTerm(o.code)).map((o) => ({ code: o.code, label: o.label }))
  if (policy && !isShownTerm(policy, method, term)) termOptions.push({ code: term, label: term })

  const describedBy = [policy ? helpId : '', serverErrors?.paymentMethod ? errId : ''].filter(Boolean).join(' ') || undefined
  const help = policy && (
    <p className="help pyc-help" id={helpId}>
      {policy.readOnly
        ? t('salesPayment.readOnlyHelp', { term: clientTerm })
        : policy.canLoosen
          ? t('salesPayment.loosenHelp', { term: clientTerm })
          : t('salesPayment.restrictedHelp', { term: clientTerm })}
    </p>
  )
  const only = policy?.readOnly ? policy.options[0] : undefined

  return (
    <>
      <div className="f">
        <label htmlFor={payId}>{labels.payment}</label>
        {only ? (
          <input id={payId} className="pyc-readonly" readOnly value={optionText(only)} aria-describedby={describedBy} />
        ) : (
          <select id={payId} value={method} disabled={disabled} aria-describedby={describedBy} aria-invalid={serverErrors?.paymentMethod ? true : undefined} onChange={(e) => onMethod(e.target.value)}>
            <option value="">{labels.paymentNone}</option>
            {methodOptions.map((m) => (
              <option key={m.code} value={m.code}>{m.label}</option>
            ))}
          </select>
        )}
        {help}
        {looser && (
          <p className="help pyc-looser">
            <Chip tone="warn">{t('salesPayment.looserChip')}</Chip>
          </p>
        )}
        {looser && !canApprove && (
          <p className="help pyc-approval" data-testid="pyc-approval">{t('salesPayment.needsApproval')}</p>
        )}
        {serverErrors?.paymentMethod && <p className="ferr" id={errId} role="alert">{serverErrors.paymentMethod}</p>}
        {methodExtra}
      </div>
      {method === 'CREDIT' && !only && (
        <div className="f">
          <label htmlFor={termId}>{labels.term}</label>
          <select id={termId} value={term} disabled={disabled} onChange={(e) => onTerm(e.target.value)}>
            <option value="">{labels.termNone}</option>
            {termOptions.map((o) => (
              <option key={o.code} value={o.code}>{o.label}</option>
            ))}
          </select>
        </div>
      )}
      {noteNeeded && (
        <div className="f pyc-note">
          <label htmlFor={noteId}>{t('salesPayment.noteLabel')}</label>
          <textarea
            id={noteId}
            rows={2}
            maxLength={PAYMENT_NOTE_MAX}
            value={note}
            required
            aria-required="true"
            disabled={disabled}
            aria-invalid={noteError || serverErrors?.paymentChangeNote ? true : undefined}
            aria-describedby={`${noteId}-help`}
            onChange={(e) => onNote(e.target.value)}
          />
          <p className="help" id={`${noteId}-help`}>
            {t('salesPayment.noteHelp')} {t('salesPayment.noteCount', { n: note.length, max: PAYMENT_NOTE_MAX })}
          </p>
          {(serverErrors?.paymentChangeNote || noteError) && <p className="ferr" role="alert">{serverErrors?.paymentChangeNote ?? noteError}</p>}
        </div>
      )}
    </>
  )
}
