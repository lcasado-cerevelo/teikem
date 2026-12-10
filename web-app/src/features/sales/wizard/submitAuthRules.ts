// Lote 261 — Confirmación del envío del pedido de venta: reglas puras (sin React; la app móvil las puede copiar).
// La compañía escoge en su política de seguridad cómo se confirma «Enviar pedido» (`Tenant.SalesSubmitReauthMode`):
//   ALWAYS           → contraseña y, si la persona tiene MFA, el código (como siempre; valor por omisión).
//   (Lote 271: en cualquier modo, el código solo si la compañía o la membresía exigen MFA — `companyRequiresMfa`; con el MFA apagado, solo la contraseña.)
//   WINDOW           → con la sesión verificada dentro de la ventana de reautenticación se envía con `authMethod = SESSION`, sin pedir nada.
//   TRUSTED_NETWORK  → desde una IP de la red preferida de la compañía, solo la contraseña (sin el código).
// `GET /api/v1/sales-orders/submit-auth` dice qué pedir para ESTA sesión y ESTA IP; sin respuesta (cargando, servidor anterior, error) se pide lo de siempre:
// nunca se bloquea el envío por esa consulta. Si el servidor rechaza SESSION (403 aal2_required: la ventana venció; 400 en authMethod: la compañía cambió de
// modo) la pantalla cae sola al formulario de contraseña y reintenta.
import { parseApiDate } from '../../../kernel/api/dates'

export const SUBMIT_REAUTH_MODES = ['ALWAYS', 'WINDOW', 'TRUSTED_NETWORK'] as const
export type SubmitReauthMode = (typeof SUBMIT_REAUTH_MODES)[number]

/** El modo tal cual lo guarda el servidor; vacío o desconocido = ALWAYS (como `SalesSubmitReauthRules.Normalize`). */
export function normalizeSubmitMode(v: string | null | undefined): SubmitReauthMode {
  const m = (v ?? '').trim().toUpperCase()
  return (SUBMIT_REAUTH_MODES as readonly string[]).includes(m) ? (m as SubmitReauthMode) : 'ALWAYS'
}

/** Lo que se usa de `SalesSubmitAuthDto` (el serializador omite los null). */
export interface SubmitAuthInfo {
  mode?: string | null
  sessionAllowed?: boolean
  sessionVerifiedUntilUtc?: string | null
  requiresMfaCode?: boolean
  trustedNetworkSkipsMfa?: boolean
  /** Lote 271: la compañía o la membresía exigen MFA; con false la contraseña nunca va con el código (también al caer de SESSION a la contraseña). */
  companyRequiresMfa?: boolean
}

/** Qué pide la pantalla al «Enviar pedido». */
export type SubmitAuthPlan =
  /** WINDOW con la sesión verificada: se envía con SESSION sin pedir nada; `verifiedUntilUtc` = hasta cuándo vale (para el aviso). */
  | { kind: 'session'; verifiedUntilUtc: string | null }
  /** La ventana de la contraseña; `mfa` = también el código; `trustedNetwork` = el código no se pide por la red de confianza (se avisa). */
  | { kind: 'password'; mfa: boolean; trustedNetwork: boolean }

export interface SubmitAuthOptions {
  /** La cuenta tiene MFA (`/me`): lo de siempre cuando no hay respuesta de submit-auth o la sesión ya no vale. */
  mfaEnabled: boolean
  /** El servidor ya rechazó SESSION con esta respuesta de submit-auth (cae a la contraseña). */
  sessionFailed?: boolean
  /** Ahora (ms); si la verificación ya venció a esta hora, no se intenta SESSION. Sin él no se compara. */
  nowMs?: number
}

/** Qué pedir según la respuesta de submit-auth (o su ausencia), la cuenta y lo que ya pasó al intentar SESSION. */
export function submitAuthPlan(info: SubmitAuthInfo | null | undefined, opts: SubmitAuthOptions): SubmitAuthPlan {
  // Lote 271: con el MFA apagado en la compañía y la membresía (companyRequiresMfa = false) el código no se pide aunque la cuenta tenga MFA
  const mfaByPolicy = opts.mfaEnabled && info?.companyRequiresMfa !== false
  const always: SubmitAuthPlan = { kind: 'password', mfa: mfaByPolicy, trustedNetwork: false }
  if (!info) return always
  const mode = normalizeSubmitMode(info.mode)
  if (mode === 'WINDOW' && info.sessionAllowed === true) {
    const until = info.sessionVerifiedUntilUtc ?? null
    const untilMs = until ? parseApiDate(until)?.getTime() ?? null : null
    const expired = opts.nowMs != null && untilMs != null && untilMs <= opts.nowMs
    if (!opts.sessionFailed && !expired) return { kind: 'session', verifiedUntilUtc: until }
    // la respuesta decía «sin pedir nada» (requiresMfaCode = false) pero la sesión ya no vale: lo de siempre
    return always
  }
  if (mode === 'TRUSTED_NETWORK' && info.trustedNetworkSkipsMfa === true) return { kind: 'password', mfa: false, trustedNetwork: true }
  return { kind: 'password', mfa: info.requiresMfaCode ?? mfaByPolicy, trustedNetwork: false }
}

/** Errores del envío con SESSION que hacen caer al formulario de contraseña (403 aal2_required o 400 en authMethod). */
export function sessionSubmitRejected(err: { status?: number; code?: string; errors?: Record<string, string[]> } | null | undefined): boolean {
  if (!err) return false
  if (err.code === 'aal2_required') return true
  const fields = Object.keys(err.errors ?? {}).map((k) => k.replace(/^\$\./, '').toLowerCase())
  return err.status === 400 && fields.includes('authmethod')
}

export const SUBMITTED_WITH_AUTH = ['PASSWORD', 'BIOMETRIC', 'SESSION'] as const
export type SubmittedWithAuth = (typeof SUBMITTED_WITH_AUTH)[number]

/** Cómo se confirmó el envío de una orden (`terms.submittedWithAuth`); null si no viene o es desconocido (no se pinta). */
export function submittedWithAuthOf(v: string | null | undefined): SubmittedWithAuth | null {
  const m = (v ?? '').trim().toUpperCase()
  return (SUBMITTED_WITH_AUTH as readonly string[]).includes(m) ? (m as SubmittedWithAuth) : null
}

/** El aviso de la política para TRUSTED_NETWORK: la función apagada en el servidor y/o sin IPs preferidas activas cargadas. */
export function trustedNetworkNotice(mode: string | null | undefined, featureEnabled: boolean | null | undefined, activeNetworks: number | null): { featureOff: boolean; noNetworks: boolean } {
  if (normalizeSubmitMode(mode) !== 'TRUSTED_NETWORK') return { featureOff: false, noNetworks: false }
  return { featureOff: featureEnabled === false, noNetworks: activeNetworks === 0 }
}
