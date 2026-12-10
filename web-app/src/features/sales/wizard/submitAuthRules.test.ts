// Lote 261 — reglas puras de la confirmación del envío del pedido: qué pedir según `submit-auth` y el modo de la compañía, cuándo cae a la contraseña, cómo
// quedó confirmada la orden y el aviso de la política para la red preferida.
import { describe, expect, it } from 'vitest'
import { normalizeSubmitMode, sessionSubmitRejected, submitAuthPlan, submittedWithAuthOf, trustedNetworkNotice } from './submitAuthRules'

const UNTIL = '2026-12-09T15:30:00'   // UTC sin zona, como lo manda el API
const UNTIL_MS = Date.UTC(2026, 11, 9, 15, 30)

describe('normalizeSubmitMode', () => {
  it('los tres modos tal cual (sin importar mayúsculas); vacío o desconocido = ALWAYS, como el servidor', () => {
    expect(['ALWAYS', 'window', ' Trusted_Network '].map(normalizeSubmitMode)).toEqual(['ALWAYS', 'WINDOW', 'TRUSTED_NETWORK'])
    expect([null, undefined, '', 'PIN'].map(normalizeSubmitMode)).toEqual(['ALWAYS', 'ALWAYS', 'ALWAYS', 'ALWAYS'])
  })
})

describe('submitAuthPlan', () => {
  it('sin respuesta de submit-auth (cargando, error, servidor anterior): lo de siempre, con el código si la cuenta tiene MFA', () => {
    expect(submitAuthPlan(null, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
    expect(submitAuthPlan(undefined, { mfaEnabled: false })).toEqual({ kind: 'password', mfa: false, trustedNetwork: false })
  })

  it('ALWAYS: contraseña y el código solo si el servidor lo pide (requiresMfaCode)', () => {
    expect(submitAuthPlan({ mode: 'ALWAYS', requiresMfaCode: true }, { mfaEnabled: false })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
    expect(submitAuthPlan({ mode: 'ALWAYS', requiresMfaCode: false }, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: false, trustedNetwork: false })
    // sin el campo (null omitido): lo de la cuenta
    expect(submitAuthPlan({ mode: 'ALWAYS' }, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
  })

  it('WINDOW con la sesión verificada: SESSION sin pedir nada, con la hora hasta la que vale', () => {
    const info = { mode: 'WINDOW', sessionAllowed: true, sessionVerifiedUntilUtc: UNTIL, requiresMfaCode: false }
    expect(submitAuthPlan(info, { mfaEnabled: true })).toEqual({ kind: 'session', verifiedUntilUtc: UNTIL })
    // un minuto antes de vencer, todavía
    expect(submitAuthPlan(info, { mfaEnabled: true, nowMs: UNTIL_MS - 60_000 })).toEqual({ kind: 'session', verifiedUntilUtc: UNTIL })
    // sin la hora (omitida) también: el servidor decide al enviar
    expect(submitAuthPlan({ mode: 'WINDOW', sessionAllowed: true }, { mfaEnabled: false })).toEqual({ kind: 'session', verifiedUntilUtc: null })
  })

  it('WINDOW que ya venció a la hora de pulsar, o que el servidor ya rechazó: contraseña y el código de la cuenta (la respuesta decía que no)', () => {
    const info = { mode: 'WINDOW', sessionAllowed: true, sessionVerifiedUntilUtc: UNTIL, requiresMfaCode: false }
    expect(submitAuthPlan(info, { mfaEnabled: true, nowMs: UNTIL_MS })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
    expect(submitAuthPlan(info, { mfaEnabled: true, sessionFailed: true })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
    expect(submitAuthPlan(info, { mfaEnabled: false, sessionFailed: true })).toEqual({ kind: 'password', mfa: false, trustedNetwork: false })
  })

  it('WINDOW sin la sesión verificada: lo que diga el servidor (contraseña y código)', () => {
    expect(submitAuthPlan({ mode: 'WINDOW', sessionAllowed: false, requiresMfaCode: true }, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
  })

  it('TRUSTED_NETWORK desde la red de confianza: solo la contraseña (y se avisa); fuera de la red, como ALWAYS', () => {
    expect(submitAuthPlan({ mode: 'TRUSTED_NETWORK', trustedNetworkSkipsMfa: true, requiresMfaCode: false }, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: false, trustedNetwork: true })
    expect(submitAuthPlan({ mode: 'TRUSTED_NETWORK', trustedNetworkSkipsMfa: false, requiresMfaCode: true }, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
  })

  it('Lote 271: con el MFA apagado en la compañía y la membresía (companyRequiresMfa = false) solo la contraseña, también al caer de SESSION', () => {
    expect(submitAuthPlan({ mode: 'ALWAYS', requiresMfaCode: false, companyRequiresMfa: false }, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: false, trustedNetwork: false })
    expect(submitAuthPlan({ mode: 'ALWAYS', companyRequiresMfa: false }, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: false, trustedNetwork: false })
    const window = { mode: 'WINDOW', sessionAllowed: true, sessionVerifiedUntilUtc: UNTIL, requiresMfaCode: false, companyRequiresMfa: false }
    expect(submitAuthPlan(window, { mfaEnabled: true, sessionFailed: true })).toEqual({ kind: 'password', mfa: false, trustedNetwork: false })
    // exigido: como antes (lo que diga el servidor o la cuenta)
    expect(submitAuthPlan({ ...window, companyRequiresMfa: true }, { mfaEnabled: true, sessionFailed: true })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
  })

  it('sessionAllowed con un modo que no es WINDOW no se usa (el servidor respondería 400)', () => {
    expect(submitAuthPlan({ mode: 'ALWAYS', sessionAllowed: true, requiresMfaCode: true }, { mfaEnabled: true })).toEqual({ kind: 'password', mfa: true, trustedNetwork: false })
  })
})

describe('sessionSubmitRejected', () => {
  it('cae a la contraseña con 403 aal2_required o 400 en authMethod; nada más', () => {
    expect(sessionSubmitRejected({ status: 403, code: 'aal2_required' })).toBe(true)
    expect(sessionSubmitRejected({ status: 400, code: 'validation', errors: { authMethod: ['La compañía no permite confirmar el envío con la verificación de la sesión.'] } })).toBe(true)
    expect(sessionSubmitRejected({ status: 400, code: 'validation', errors: { '$.AuthMethod': ['x'] } })).toBe(true)
    expect(sessionSubmitRejected({ status: 409, code: 'insufficient_stock' })).toBe(false)
    expect(sessionSubmitRejected({ status: 400, errors: { password: ['Contraseña incorrecta.'] } })).toBe(false)
    expect(sessionSubmitRejected({ status: 403, code: 'forbidden' })).toBe(false)
    expect(sessionSubmitRejected(null)).toBe(false)
  })
})

describe('submittedWithAuthOf', () => {
  it('PASSWORD, BIOMETRIC y SESSION; sin dato o desconocido no se pinta', () => {
    expect(['PASSWORD', 'biometric', 'SESSION'].map(submittedWithAuthOf)).toEqual(['PASSWORD', 'BIOMETRIC', 'SESSION'])
    expect([null, undefined, '', 'PIN'].map(submittedWithAuthOf)).toEqual([null, null, null, null])
  })
})

describe('trustedNetworkNotice', () => {
  it('solo con TRUSTED_NETWORK: función apagada en el servidor y/o sin IPs preferidas activas (null = no se sabe, sin aviso)', () => {
    expect(trustedNetworkNotice('ALWAYS', false, 0)).toEqual({ featureOff: false, noNetworks: false })
    expect(trustedNetworkNotice('WINDOW', false, 0)).toEqual({ featureOff: false, noNetworks: false })
    expect(trustedNetworkNotice('TRUSTED_NETWORK', false, 2)).toEqual({ featureOff: true, noNetworks: false })
    expect(trustedNetworkNotice('TRUSTED_NETWORK', true, 0)).toEqual({ featureOff: false, noNetworks: true })
    expect(trustedNetworkNotice('TRUSTED_NETWORK', undefined, null)).toEqual({ featureOff: false, noNetworks: false })
    expect(trustedNetworkNotice('TRUSTED_NETWORK', false, 0)).toEqual({ featureOff: true, noNetworks: true })
  })
})
