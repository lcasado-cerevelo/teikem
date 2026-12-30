// Lote 223 (P3) — paso 4 del pedido guiado: AUTORIZACIÓN. Nombre de quien autoriza el pedido en el negocio del cliente y su firma dibujada (obligatorias solo si
// el cliente las exige; si no, opcionales) y el resumen final. 2026-12-30: en la web «Enviar pedido» no pide contraseña.
import { useId } from 'react'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { SignaturePad, type SignatureStroke } from '../../../kernel/ui'
import type { SalesOrderDto } from '../salesApi'
import { TaxNoticeBanner } from './TaxNoticeBanner'
import { AUTHORIZED_BY_MAX, orderSummary, type WizardState } from './wizardRules'

export interface AuthorizationStepProps {
  state: WizardState
  onChange: (next: (s: WizardState) => WizardState) => void
  strokes: SignatureStroke[]
  onStrokes: (strokes: SignatureStroke[]) => void
  requiresSignature: boolean
  /** La orden ya tiene una firma subida (y no se ha vuelto a dibujar). */
  hasSavedSignature: boolean
  saved: SalesOrderDto | null
}

export function AuthorizationStep({ state, onChange, strokes, onStrokes, requiresSignature, hasSavedSignature, saved }: AuthorizationStepProps) {
  const t = useT()
  const f = useFormat()
  const summary = orderSummary(saved)
  const helpId = useId()
  return (
    <section className="wz-step" aria-labelledby="wz-step-title">
      <h2 id="wz-step-title">{t('salesWizard.auth.title')}</h2>
      {requiresSignature && <p className="note" role="status">{t('salesWizard.auth.required')}</p>}
      <div className="f">
        <label htmlFor="wz-auth-name">
          {t('salesWizard.auth.name')}
          {requiresSignature && <span className="req" aria-hidden="true"> *</span>}
        </label>
        <input
          id="wz-auth-name"
          value={state.authorizedByName}
          maxLength={AUTHORIZED_BY_MAX}
          autoComplete="off"
          aria-required={requiresSignature || undefined}
          onChange={(e) => onChange((s) => ({ ...s, authorizedByName: e.target.value }))}
        />
      </div>
      <SignaturePad label={t('salesWizard.auth.signature')} value={strokes} onChange={onStrokes} required={requiresSignature} describedBy={helpId} />
      <p className="help" id={helpId}>
        {hasSavedSignature && strokes.length === 0 ? t('salesWizard.auth.savedSignature') : requiresSignature ? t('salesWizard.auth.signatureRequiredHelp') : t('salesWizard.auth.signatureOptional')}
      </p>
      <dl className="wz-final-sum">
        <div><dt>{t('salesWizard.auth.client')}</dt><dd>{saved?.clientName ?? state.clientLabel}</dd></div>
        <div><dt>{t('salesWizard.auth.lines')}</dt><dd>{state.cart.length}</dd></div>
        {summary.savings > 0 && <div><dt>{t('packDiscount.savings')}</dt><dd className="mono">{f.money(summary.savings)}</dd></div>}
        <div><dt>{t('salesWizard.summary.total')}</dt><dd className="mono">{f.money(summary.total)}</dd></div>
        {summary.pendingConfirm > 0 && (
          <div><dt>{t('salesWizard.partial.summaryPending')}</dt><dd className="mono">{f.money(summary.pendingConfirm)}</dd></div>
        )}
      </dl>
      {summary.pendingConfirm > 0 && <p className="note" role="status">{t('salesWizard.partial.sendNote')}</p>}
      <TaxNoticeBanner clientPublicId={state.clientPublicId} />
      <p className="help">{t('salesWizard.auth.sendHelp')}</p>
    </section>
  )
}
