// Reglas puras de «Correos enviados» (2026-12-17): tono de la barra de consumo, ancho de la barra, cuentas de Brevo conocidas para escoger en un límite
// y el nombre de la variable de entorno (espejo de BrevoAccountRules del servidor; el servidor manda: esto solo avisa antes de enviar).
import type { TParams } from '../../kernel/i18n/i18n'
import type { ChipTone, DateRange } from '../../kernel/ui'
import type { BrevoAccountsDto, EmailUsageLimitDto } from './emailUsageApi'

export const SCOPES = ['PLATFORM', 'TENANT', 'BREVO_ACCOUNT'] as const
export type LimitScope = (typeof SCOPES)[number]
export const PERIODS = ['DAY', 'WEEK', 'MONTH'] as const
export type LimitPeriod = (typeof PERIODS)[number]
export const KINDS = [
  'AUTH', 'PORTAL_INVITE', 'NOTIFICATION', 'CLIENT_NOTICE', 'CONSIGNEE_NOTICE', 'CONSIGNEE_MESSAGE', 'PORTAL_NOTICE', 'REPORT', 'TRUSTED_BROWSER', 'TRUSTED_NETWORK', 'USAGE_ALERT', 'OTHER',
] as const
/** La cuenta cuando la llave sale de la configuración (Brevo:ApiKey). */
export const CONFIG_ACCOUNT = 'Brevo:ApiKey'

/** Mismo patrón que el servidor (^Brevo__[A-Za-z0-9_]{1,60}$, sin salto de línea al final). */
const VARIABLE = /^Brevo__[A-Za-z0-9_]{1,60}$/

export function isValidBrevoVariable(name: string): boolean {
  return VARIABLE.test(name) && !name.includes('\n')
}

/** Una cuenta válida para un límite: un nombre de variable válido o Brevo:ApiKey. */
export function isValidAccountKey(key: string): boolean {
  return key === CONFIG_ACCOUNT || isValidBrevoVariable(key)
}

/** Tono de la barra: verde bajo el 80 %, ámbar desde el 80 %, rojo desde el 100 %; apagado = neutro. */
export function usageTone(percent: number, isActive = true): ChipTone {
  if (!isActive) return 'neutral'
  if (percent >= 100) return 'fail'
  if (percent >= 80) return 'warn'
  return 'deliv'
}

/** Ancho de la barra en % (0–100; lo que pasa de 100 se queda lleno). */
export function barWidth(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0
  return Math.min(100, percent)
}

/** Las cuentas de Brevo conocidas (para el límite «una cuenta de Brevo»): la global, las de cada compañía y Brevo:ApiKey, sin repetir y en orden. */
export function knownAccounts(accounts: BrevoAccountsDto | undefined, limits: readonly EmailUsageLimitDto[] = []): string[] {
  const set = new Set<string>([CONFIG_ACCOUNT])
  if (accounts?.globalVariable) set.add(accounts.globalVariable)
  for (const t of accounts?.tenants ?? []) if (t.variable) set.add(t.variable)
  for (const l of limits) if (l.accountKey) set.add(l.accountKey)
  return [...set].sort((a, b) => (a === CONFIG_ACCOUNT ? -1 : b === CONFIG_ACCOUNT ? 1 : a.localeCompare(b)))
}

/** Quién: la compañía, «toda la plataforma» o la cuenta de Brevo (nombre de la variable, nunca la llave). Recibe `t` ya hecho. */
export function whoText(scope: string, tenantName: string | null | undefined, accountKey: string | null | undefined, t: (k: string, p?: TParams) => string): string {
  if (scope === 'TENANT') return tenantName ?? t('platform.emailUsage.scope.TENANT')
  if (scope === 'BREVO_ACCOUNT') return t('platform.emailUsage.accountOf', { account: accountKey ?? '' })
  return t('platform.emailUsage.scope.PLATFORM')
}

/** El mes en curso completo, 'YYYY-MM-DD' (calendario UTC, como el servidor; igual que «Este mes» del filtro de fechas). */
export function thisMonthUtc(now = new Date()): DateRange {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const mm = String(m + 1).padStart(2, '0')
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` }
}
