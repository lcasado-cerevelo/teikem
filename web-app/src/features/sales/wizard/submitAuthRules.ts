// Lote 261 — Confirmación del envío del pedido de venta: reglas puras de la política de la compañía (`Tenant.SalesSubmitReauthMode`: ALWAYS, WINDOW, TRUSTED_NETWORK)
// y de cómo se confirmó una orden. 2026-12-30: la política vale en el teléfono (contraseña o huella); en la web «Enviar pedido» no pide nada.
export const SUBMIT_REAUTH_MODES = ['ALWAYS', 'WINDOW', 'TRUSTED_NETWORK'] as const
export type SubmitReauthMode = (typeof SUBMIT_REAUTH_MODES)[number]

/** El modo tal cual lo guarda el servidor; vacío o desconocido = ALWAYS (como `SalesSubmitReauthRules.Normalize`). */
export function normalizeSubmitMode(v: string | null | undefined): SubmitReauthMode {
  const m = (v ?? '').trim().toUpperCase()
  return (SUBMIT_REAUTH_MODES as readonly string[]).includes(m) ? (m as SubmitReauthMode) : 'ALWAYS'
}

/** 2026-12-30: DEVICE_KEY = el pedido sin conexión subió solo, con la firma del teléfono registrado del vendedor. */
export const SUBMITTED_WITH_AUTH = ['PASSWORD', 'BIOMETRIC', 'SESSION', 'DEVICE_KEY'] as const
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
