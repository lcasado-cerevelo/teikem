// Lote 261 — CONFIRMACIÓN DEL ENVÍO del pedido en la app del personal: qué pedir al tocar «Enviar pedido» según lo que dice el servidor
// (GET /sales-orders/submit-auth) y la huella del teléfono, cuándo ofrecer activar «Abrir con huella» y cómo se confirmó una orden ya enviada.
// Lógica pura (sin React ni almacenamiento) para probarla con node: scripts/test-submitauth.mjs.
//
// Modos de la compañía (Tenant.SalesSubmitReauthMode, ver docs/lote261-decisiones.md):
//   ALWAYS           contraseña y, con MFA confirmado, el código (o la huella con una verificación reciente de la sesión). Como siempre.
//   (Lote 271: en cualquier modo el código solo si la compañía o la membresía exigen MFA — companyRequiresMfa; con el MFA apagado, solo la contraseña.)
//   WINDOW           además, dentro de la ventana de verificación de la sesión, se envía SIN pedir nada (authMethod SESSION).
//   TRUSTED_NETWORK  desde la red de confianza de la compañía, la contraseña sola (sin el código MFA).
// El servidor vuelve a decidir al enviar: si SESSION ya no vale (403 aal2_required) o la compañía cambió de modo (400 en authMethod), se cae a la huella o a la contraseña.

/** Respuesta de GET sales-orders/submit-auth (el serializador omite los null: todo es opcional aquí). */
export interface SubmitAuthInfo {
  mode?: string | null;
  windowMinutes?: number | null;
  sessionVerified?: boolean | null;
  sessionVerifiedUntilUtc?: string | null;
  requiresPassword?: boolean | null;
  requiresMfaCode?: boolean | null;
  trustedNetworkSkipsMfa?: boolean | null;
  biometricAllowed?: boolean | null;
  sessionAllowed?: boolean | null;
  trustedNetworkEnabled?: boolean | null;
  /** Lote 271: la compañía o la membresía exigen MFA; con false la contraseña va sola (nunca el código), también al caer de SESSION o de la huella. */
  companyRequiresMfa?: boolean | null;
}

/** Por qué se pide la contraseña (cada uno tiene su texto en SALES_ORDER.SEND.WHY_*). */
export type PasswordReason = 'NO_BIOMETRIC' | 'BIOMETRIC_FAILED' | 'EXPIRED' | 'VERIFY' | 'TRUSTED' | 'ENABLED';

/** Lo que se pide con la contraseña: `mfa` = mostrar el campo del código (null = no se sabe: vale lo que diga la cuenta, como antes). */
export interface PasswordPlan {
  kind: 'PASSWORD';
  reason: PasswordReason;
  mfa: boolean | null;
  /** Está en la red de confianza de la compañía: no se pide el código (se muestra el aviso). */
  trustedNetwork: boolean;
}

export type SubmitPlan =
  /** WINDOW con la sesión verificada: se envía sin pedir nada (authMethod SESSION). `verifiedUntilUtc` = hasta cuándo vale. */
  | { kind: 'SESSION'; verifiedUntilUtc: string | null }
  /** La huella o el rostro del teléfono (authMethod BIOMETRIC); si no se confirma, `fallback`. */
  | { kind: 'BIOMETRIC'; fallback: PasswordPlan }
  | PasswordPlan;

export const SUBMIT_AUTH_MODES = ['ALWAYS', 'WINDOW', 'TRUSTED_NETWORK'] as const;
export type SubmitAuthMode = (typeof SUBMIT_AUTH_MODES)[number];

/** El modo en mayúsculas; uno desconocido (o vacío) cuenta como ALWAYS, igual que en el servidor. */
export function normalizeMode(mode: string | null | undefined): SubmitAuthMode {
  const m = (mode ?? '').trim().toUpperCase();
  return (SUBMIT_AUTH_MODES as readonly string[]).includes(m) ? (m as SubmitAuthMode) : 'ALWAYS';
}

/** Hay red de confianza que salta el código en ESTE envío (modo TRUSTED_NETWORK y el servidor lo confirma). */
export function trustedNetworkSkips(info: SubmitAuthInfo | null | undefined): boolean {
  return !!info && normalizeMode(info.mode) === 'TRUSTED_NETWORK' && info.trustedNetworkSkipsMfa === true;
}

/** ¿Se puede enviar sin pedir nada? Solo WINDOW con `sessionAllowed` (y si el servidor no acaba de rechazar SESSION en este envío). */
export function sessionSubmitAllowed(info: SubmitAuthInfo | null | undefined, sessionRejected = false): boolean {
  return !sessionRejected && !!info && normalizeMode(info.mode) === 'WINDOW' && info.sessionAllowed === true;
}

/**
 * La hoja de la contraseña según el servidor: en la red de confianza sin el código; si el servidor dice que este envío pide contraseña, el código cuando
 * `requiresMfaCode`; sin respuesta (o si la respuesta era para enviar sin contraseña), null = lo que diga la cuenta (como antes del Lote 261).
 */
export function passwordPlan(info: SubmitAuthInfo | null | undefined, biometricAvailable: boolean, reason?: PasswordReason): PasswordPlan {
  const trusted = trustedNetworkSkips(info);
  // Lote 271: con el MFA apagado en la compañía y la membresía (companyRequiresMfa = false) nunca se pide el código, aunque la cuenta lo tenga
  const mfa = trusted || info?.companyRequiresMfa === false ? false : info && info.requiresPassword === true ? info.requiresMfaCode === true : null;
  const why: PasswordReason = reason ?? (trusted ? 'TRUSTED' : !info || !biometricAvailable ? 'NO_BIOMETRIC' : 'VERIFY');
  return { kind: 'PASSWORD', reason: why, mfa, trustedNetwork: trusted };
}

/**
 * Qué pedir al tocar «Enviar pedido», sin adivinar:
 *  1. WINDOW con `sessionAllowed` → SESSION (nada que escribir).
 *  2. La huella si el teléfono la tiene y el servidor la acepta ahora (`biometricAllowed`). Sin respuesta del servidor, la huella si el teléfono la tiene (como antes).
 *  3. La contraseña: sola en la red de confianza (`trustedNetworkSkipsMfa`); si no, con el código cuando `requiresMfaCode`.
 * `sessionRejected` = el servidor acaba de rechazar SESSION (403 aal2_required o 400 en authMethod): se sigue con 2 y 3.
 */
export function planSubmit(info: SubmitAuthInfo | null | undefined, phone: { biometricAvailable: boolean }, opts: { sessionRejected?: boolean } = {}): SubmitPlan {
  if (sessionSubmitAllowed(info, opts.sessionRejected)) return { kind: 'SESSION', verifiedUntilUtc: info?.sessionVerifiedUntilUtc ?? null };
  const serverTakesBiometric = !info || info.biometricAllowed === true;
  if (phone.biometricAvailable && serverTakesBiometric) {
    return { kind: 'BIOMETRIC', fallback: passwordPlan(info, true, 'BIOMETRIC_FAILED') };
  }
  // tras el rechazo de SESSION se dice por qué ahora sí se pide la contraseña (la verificación de la sesión venció); en la red de confianza, su aviso
  return passwordPlan(info, phone.biometricAvailable, opts.sessionRejected && !trustedNetworkSkips(info) ? 'EXPIRED' : undefined);
}

/** El envío con SESSION falló porque la sesión ya no vale (403 aal2_required) o la compañía ya no lo permite (400 en el campo authMethod). */
export function sessionRejected(err: { status?: number; code?: string; errors?: Record<string, string[]> } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === 'aal2_required') return true;
  const fields = Object.keys(err.errors ?? {}).map((k) => k.replace(/^\$\./, '').toLowerCase());
  return err.status === 400 && fields.includes('authmethod');
}

// ---------------------------------------------------------------- «Verificado hasta las HH:MM»

/** La fecha UTC del servidor como Date (sin zona = UTC; inválida = null). */
export function parseUtc(iso: string | null | undefined): Date | null {
  const s = (iso ?? '').trim();
  if (!s) return null;
  const withZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s) ? s : `${s}Z`;
  const d = new Date(withZone);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** «HH:MM» en la hora del teléfono (24 h, con cero a la izquierda); null sin fecha. */
export function verifiedUntilTime(iso: string | null | undefined): string | null {
  const d = parseUtc(iso);
  if (!d) return null;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- oferta de «Abrir con huella» al enviar (pedido de Luis)

/** Clave del almacén de preferencias del teléfono (prefsStorage) con la última vez que se ofreció (milisegundos). */
export const BIOMETRIC_OFFER_KEY = 'salesorder.biometricoffer.askedAt';
/** No se vuelve a ofrecer antes de estos días. */
export const BIOMETRIC_OFFER_EVERY_DAYS = 7;
const DAY_MS = 86_400_000;

/** El valor guardado como milisegundos (vacío o inválido = nunca se preguntó). */
export function parseAskedAt(raw: string | null | undefined): number | null {
  const n = Number((raw ?? '').trim());
  return (raw ?? '').trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * ¿Se ofrece activar la huella antes de la hoja de la contraseña? Solo si el teléfono TIENE huella o rostro registrado, «Abrir con huella» NO está activo en
 * Teikem, lo que sigue es escribir la contraseña (no porque la huella acabe de fallar), no se preguntó ya en este envío y la última vez fue hace al menos 7
 * días (o nunca).
 */
export function shouldOfferBiometric(input: {
  plan: SubmitPlan;
  biometricAvailable: boolean;
  biometricEnabled: boolean;
  askedThisSubmit: boolean;
  lastAskedAt: number | null;
  now: number;
}): boolean {
  if (input.plan.kind !== 'PASSWORD') return false;
  // si acaba de fallar o cancelar la huella del teléfono, no se le vuelve a pedir para activarla
  if (input.plan.reason === 'BIOMETRIC_FAILED') return false;
  if (!input.biometricAvailable || input.biometricEnabled || input.askedThisSubmit) return false;
  if (input.lastAskedAt === null) return true;
  return input.now - input.lastAskedAt >= BIOMETRIC_OFFER_EVERY_DAYS * DAY_MS;
}

/**
 * Después de la oferta. ENABLED = pasó la huella del teléfono y se activó «Abrir con huella»: si el servidor acepta la huella ahora se envía con ella (la huella
 * de la activación sirve: no se pide otra vez); si no, la contraseña con el aviso de que la huella quedó activada. FAILED (no pasó la huella) y DECLINED
 * («Ahora no»): la misma contraseña que se iba a pedir.
 */
export function afterOffer(choice: 'ENABLED' | 'FAILED' | 'DECLINED', pending: PasswordPlan, info: SubmitAuthInfo | null | undefined): { kind: 'BIOMETRIC_SEND' } | PasswordPlan {
  if (choice !== 'ENABLED') return pending;
  if (info?.biometricAllowed === true) return { kind: 'BIOMETRIC_SEND' };
  return { ...pending, reason: 'ENABLED' };
}

// ---------------------------------------------------------------- cómo se confirmó una orden enviada

/** 2026-12-30: DEVICE_KEY = el pedido sin conexión subió solo, con la firma del teléfono registrado. */
export type SubmittedWith = 'PASSWORD' | 'BIOMETRIC' | 'SESSION' | 'DEVICE_KEY';

/** `terms.submittedWithAuth` de la orden → la clave del texto «Confirmado con…» (null = no se sabe o es una orden de antes). */
export function submittedWith(value: string | null | undefined): SubmittedWith | null {
  const v = (value ?? '').trim().toUpperCase();
  return v === 'PASSWORD' || v === 'BIOMETRIC' || v === 'SESSION' || v === 'DEVICE_KEY' ? v : null;
}
