// 2026-12-30 (pedido de Luis) — firmar con la contraseña propia para editar la orden de otro vendedor. Envuelve una pantalla de ventas (Órdenes de venta, pedido
// guiado): `useEditSignature().ensure(order)` la pide antes de editar y, si el servidor responde 403 `edit_signature_required` (la firma venció a medio camino),
// `signedEdit` abre esta misma ventana y repite la acción. La firma vale unos minutos, solo para esa orden y esa persona.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useT } from '../../../kernel/i18n'
import { Modal } from '../../../kernel/ui'
import { PasswordBox } from '../../../kernel/ui/PasswordBox'
import { useSignEdit, useSubmitAuth } from './editSignatureApi'
import { EditSignatureContext, type EditSignatureApi } from './editSignatureContext'
import { editAccess, validSignature } from './editSignatureRules'
import { registerSignHandler } from './signedEdit'
import './editSignature.css'

interface Target {
  orderPublicId: string
  number: string | null
}

export function EditSignatureProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null)
  const [signed, setSigned] = useState<Record<string, string>>({})
  const signedRef = useRef(signed)
  const pending = useRef<{ promise: Promise<boolean>; resolve: (ok: boolean) => void } | null>(null)

  /** Una sola ventana a la vez: dos acciones que la piden juntas esperan la misma firma. */
  const open = useCallback((next: Target): Promise<boolean> => {
    if (pending.current) return pending.current.promise
    let resolve: (ok: boolean) => void = () => {}
    const promise = new Promise<boolean>((r) => {
      resolve = r
    })
    pending.current = { promise, resolve }
    setTarget(next)
    return promise
  }, [])

  const finish = useCallback((ok: boolean) => {
    pending.current?.resolve(ok)
    pending.current = null
    setTarget(null)
  }, [])

  useEffect(() => registerSignHandler((orderPublicId) => open({ orderPublicId, number: null })), [open])
  // si la pantalla se cierra con la ventana abierta, quien esperaba la firma no se queda colgado
  useEffect(() => () => pending.current?.resolve(false), [])

  const value = useMemo<EditSignatureApi>(
    () => ({
      signedUntil: (id) => (id ? (signed[id] ?? null) : null),
      ensure: async (order) => {
        if (!order?.publicId || editAccess(order) !== 'SIGN') return true
        if (validSignature(order.editSignatureValidUntilUtc, signedRef.current[order.publicId], Date.now())) return true
        return open({ orderPublicId: order.publicId, number: order.number ?? null })
      },
    }),
    [open, signed],
  )

  return (
    <EditSignatureContext.Provider value={value}>
      {children}
      {target && (
        <SignDialog
          target={target}
          onCancel={() => finish(false)}
          onSigned={(expiresAtUtc) => {
            signedRef.current = { ...signedRef.current, [target.orderPublicId]: expiresAtUtc }
            setSigned(signedRef.current)
            finish(true)
          }}
        />
      )}
    </EditSignatureContext.Provider>
  )
}

function SignDialog({ target, onCancel, onSigned }: { target: Target; onCancel: () => void; onSigned: (expiresAtUtc: string) => void }) {
  const t = useT()
  const auth = useSubmitAuth(true)
  const sign = useSignEdit()
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState<{ password?: string; mfaCode?: string; general?: string }>({})
  const [codeAsked, setCodeAsked] = useState(false)
  const withCode = codeAsked || auth.data?.requiresMfaCode === true
  const busy = sign.isPending

  // Escape cierra solo la firma: las ventanas de debajo (el borrador con lo escrito) también lo escuchan
  const cancelRef = useRef(onCancel)
  useEffect(() => {
    cancelRef.current = busy ? () => {} : onCancel
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      cancelRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const submit = async () => {
    if (password === '') return setErrors({ password: t('salesEditSign.required') })
    setErrors({})
    try {
      const r = await sign.mutateAsync({ orderPublicId: target.orderPublicId, password, mfaCode: withCode ? code.trim() : undefined })
      onSigned(r.expiresAtUtc ?? '')
    } catch (e) {
      const p = applyProblemDetails(e)
      const [pwd, mfa] = [p.errors.password?.[0], p.errors.mfaCode?.[0]]
      if (mfa) setCodeAsked(true)
      setErrors({ password: pwd, mfaCode: mfa, general: pwd || mfa ? undefined : p.title })
    }
  }

  return (
    <Modal
      open
      size="sm"
      title={target.number ? t('salesEditSign.titleOf', { number: target.number }) : t('salesEditSign.title')}
      onClose={onCancel}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>{t('common.cancel')}</button>
          <button type="submit" form="ses-form" className="btn flow" disabled={busy}>{busy ? t('salesEditSign.signing') : t('salesEditSign.sign')}</button>
        </>
      }
    >
      <form
        id="ses-form"
        className="ses-form"
        autoComplete="off"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void submit()
        }}
      >
        <div className="f">
          <label htmlFor="ses-pwd">{t('auth.fields.password')}</label>
          <PasswordBox
            id="ses-pwd"
            noSave
            value={password}
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'ses-pwd-err ses-help' : 'ses-help'}
            onChange={(e) => setPassword(e.target.value)}
          />
          {errors.password && <p className="ferr" role="alert" id="ses-pwd-err">{errors.password}</p>}
        </div>
        {withCode && (
          <div className="f">
            <label htmlFor="ses-mfa">{t('auth.fields.mfaCode')}</label>
            <input
              id="ses-mfa"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={10}
              value={code}
              aria-invalid={errors.mfaCode ? true : undefined}
              aria-describedby={errors.mfaCode ? 'ses-mfa-err' : undefined}
              onChange={(e) => setCode(e.target.value)}
            />
            {errors.mfaCode && <p className="ferr" role="alert" id="ses-mfa-err">{errors.mfaCode}</p>}
          </div>
        )}
        <p className="help" id="ses-help">{t('salesEditSign.help')}</p>
        {errors.general && <p className="ferr" role="alert">{errors.general}</p>}
      </form>
    </Modal>
  )
}
