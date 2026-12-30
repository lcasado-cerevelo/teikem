// 2026-12-30 (pedido de Luis: los pedidos tomados SIN CONEXIÓN suben y se solicitan SOLOS) — LLAVE DEL TELÉFONO. Reglas PURAS (sin React Native, Expo ni
// criptografía): scripts/test-device-key.mjs las prueba con node. La criptografía (P-256, SHA-256, PBKDF2) está en utils/deviceKeyCrypto.ts y el cableado con el
// almacén seguro del teléfono y el servidor en services/deviceKey.ts.
//  - El teléfono se REGISTRA una vez con la contraseña (POST /sales-orders/device-keys, por compañía): genera un par ECDSA P-256, guarda la privada en el almacén
//    seguro y manda la pública. Protección: BIOMETRIC (la huella o el rostro del teléfono) o PIN (un PIN de la app de 4 a 6 dígitos, para el teléfono sin huella
//    ni bloqueo). El PIN nunca se guarda en claro: un derivado lento con sal; 5 intentos fallidos seguidos borran la llave.
//  - Al «Guardar para enviar» se pide la huella o el PIN y se FIRMA el pedido (cadena canónica v1 del servidor; firma P1363 en base64). La firma queda junto al
//    pedido y vale para ESA revisión: si el pedido se edita, la revisión sube y la firma deja de valer (hay que firmar otra vez).
//  - La sincronización automática manda los pedidos firmados en SUBMIT con su `deviceSignature` y sin `auth` (ver salesSyncRules.ts).
// Solo `import type`: el archivo se carga tal cual con node --experimental-strip-types (sin alias ni extensiones).

import type { LocalOrder } from './offlineSalesRules';

// ---------------------------------------------------------------- la cadena canónica v1 (SalesDeviceKeyRules.Canonical del servidor)

export const CANONICAL_HEADER = 'TEIKEM-SALES-ORDER-V1';

export interface CanonicalLine {
  productPublicId: string;
  quantity: number;
  pendingQuantity?: number | null;
}

export interface CanonicalInput {
  tenantId: number;
  userId: number;
  clientOrderKey: string;
  revision: number;
  clientPublicId: string;
  lines: readonly CanonicalLine[];
  /** El texto exacto de `new Date().toISOString()` (el mismo que viaja en deviceSignature.signedAtUtc). */
  signedAtUtc: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIGNED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Un UUID en minúsculas y con guiones (como lo escribe el servidor: Guid.ToString("D")); null si no lo es. */
export function canonicalUuid(value: string | null | undefined): string | null {
  const v = (value ?? '').trim().toLowerCase();
  return UUID.test(v) ? v : null;
}

/** Una cantidad con tres decimales y punto («12.000»); null si no es un número finito y no negativo. */
export function canonicalQuantity(n: number | null | undefined): string | null {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n.toFixed(3) : null;
}

/** ¿Es el instante de la firma tal como lo da `new Date().toISOString()`? (UTC con milisegundos; cualquier otra forma no vale en el servidor). */
export function isSignedAt(value: string | null | undefined): boolean {
  return typeof value === 'string' && SIGNED_AT.test(value) && Number.isFinite(Date.parse(value));
}

/**
 * La CADENA CANÓNICA v1 que firma el teléfono: ASCII, líneas unidas con «\n», sin salto final, en este orden exacto: encabezado, tenant, user, order, revision,
 * client, una `line:` por producto en el orden del pedido (cantidad y por confirmar con tres decimales; sin por confirmar = 0.000) y signedAt. Los UUID van en
 * minúsculas. null si algún dato no vale (sin cliente, sin líneas, una cantidad que no es número…): ese pedido no se puede firmar.
 */
export function canonicalOrderString(i: CanonicalInput): string | null {
  const order = canonicalUuid(i.clientOrderKey);
  const client = canonicalUuid(i.clientPublicId);
  if (!order || !client) return null;
  if (!Number.isInteger(i.tenantId) || !Number.isInteger(i.userId) || !Number.isInteger(i.revision) || i.revision < 1) return null;
  if (!isSignedAt(i.signedAtUtc) || i.lines.length === 0) return null;
  const out = [CANONICAL_HEADER, `tenant:${i.tenantId}`, `user:${i.userId}`, `order:${order}`, `revision:${i.revision}`, `client:${client}`];
  for (const l of i.lines) {
    const product = canonicalUuid(l.productPublicId);
    const quantity = canonicalQuantity(l.quantity);
    const pending = canonicalQuantity(l.pendingQuantity ?? 0);
    if (!product || !quantity || !pending) return null;
    out.push(`line:${product}:${quantity}:${pending}`);
  }
  out.push(`signedAt:${i.signedAtUtc}`);
  return out.join('\n');
}

/** Lo que hace falta del pedido que viaja (toPushOrder de offlineSalesRules) para armar la cadena: se firma EXACTAMENTE lo que se manda. */
export interface PushOrderLike {
  clientOrderKey?: string | null;
  revision?: number | null;
  clientPublicId?: string | null;
  lines?: readonly { productPublicId?: string | null; quantity?: number | null; pendingQuantity?: number | null }[] | null;
}

/** La cadena canónica del pedido que viaja, de la persona y la compañía dadas. null = no se puede firmar. */
export function canonicalFromPush(p: PushOrderLike, who: { tenantId: number; userId: number }, signedAtUtc: string): string | null {
  const lines: CanonicalLine[] = [];
  for (const l of p.lines ?? []) {
    if (typeof l.quantity !== 'number') return null;
    lines.push({ productPublicId: l.productPublicId ?? '', quantity: l.quantity, pendingQuantity: l.pendingQuantity ?? 0 });
  }
  return canonicalOrderString({
    tenantId: who.tenantId, userId: who.userId, clientOrderKey: p.clientOrderKey ?? '', revision: p.revision ?? 0, clientPublicId: p.clientPublicId ?? '', lines, signedAtUtc,
  });
}

// ---------------------------------------------------------------- la firma guardada junto al pedido

/** La firma del teléfono como se guarda junto al pedido pendiente (en `sync.deviceSignature`). `revision` = la revisión que se firmó. */
export interface StoredDeviceSignature {
  deviceId: string;
  signedAtUtc: string;
  /** ECDSA P-256 + SHA-256, formato IEEE P1363 (r‖s, 64 bytes), base64 estándar. */
  signature: string;
  revision: number;
}

/** Lo que viaja en `orders[i].deviceSignature`. */
export interface PushDeviceSignature {
  deviceId: string;
  signedAtUtc: string;
  signature: string;
}

/** La firma del pedido SI VALE para su revisión actual (un pedido editado después de firmar ya no la tiene: hay que firmar otra vez). */
export function validSignature(o: Pick<LocalOrder, 'revision' | 'sync'>): StoredDeviceSignature | null {
  const s = o.sync?.deviceSignature ?? null;
  if (!s || s.revision !== o.revision) return null;
  return s.deviceId && s.signature && isSignedAt(s.signedAtUtc) ? s : null;
}

export function toPushSignature(s: StoredDeviceSignature): PushDeviceSignature {
  return { deviceId: s.deviceId, signedAtUtc: s.signedAtUtc, signature: s.signature };
}

/** ¿Se puede firmar este pedido ahora? Listo para enviar (pendiente o falta confirmar), sin descartar y sin una firma que valga. */
export function needsSignature(o: LocalOrder): boolean {
  const st = o.state === 'SENDING' ? o.sync?.prevState ?? 'PENDING' : o.state;
  return (st === 'PENDING' || st === 'NEEDS_CONFIRM') && !o.sync?.discardRequested && !validSignature(o);
}

// ---------------------------------------------------------------- motivos del servidor por la firma

/** Los motivos con que el servidor deja un pedido firmado sin solicitar (POST /sync/sales/orders). Se reenvía SIN firma y con la confirmación de siempre. */
export const DEVICE_PROBLEMS = ['device_signature_invalid', 'device_key_revoked', 'device_key_not_registered', 'confirmation_required'] as const;
export type DeviceProblem = (typeof DEVICE_PROBLEMS)[number];

export function isDeviceProblem(code: string | null | undefined): code is DeviceProblem {
  return (DEVICE_PROBLEMS as readonly string[]).includes(code ?? '');
}

/** La llave de este teléfono ya no existe en el servidor (revocada o nunca registrada): hay que registrar el teléfono otra vez. */
export function isKeyGone(code: string | null | undefined): boolean {
  return code === 'device_key_revoked' || code === 'device_key_not_registered';
}

// ---------------------------------------------------------------- el PIN de la app

export const PIN_MIN = 4;
export const PIN_MAX = 6;
/** Intentos fallidos SEGUIDOS del PIN antes de borrar la llave del teléfono (hay que registrarlo de nuevo con la contraseña). */
export const MAX_PIN_ATTEMPTS = 5;

export type PinError = 'LENGTH' | 'DIGITS' | 'MISMATCH';

/** ¿Vale el PIN nuevo? De 4 a 6 dígitos y escrito igual las dos veces. null = vale. */
export function pinError(pin: string, confirm: string): PinError | null {
  if (!/^\d*$/.test(pin)) return 'DIGITS';
  if (pin.length < PIN_MIN || pin.length > PIN_MAX) return 'LENGTH';
  return pin === confirm ? null : 'MISMATCH';
}

/**
 * Después de un intento del PIN: correcto = el contador vuelve a cero; incorrecto = sube y, al llegar a 5 seguidos, `wipe` (se borra la llave local y se
 * intenta revocar en el servidor cuando haya señal). `left` = cuántos intentos quedan.
 */
export function afterPinAttempt(failedBefore: number, ok: boolean, max = MAX_PIN_ATTEMPTS): { failed: number; left: number; wipe: boolean } {
  if (ok) return { failed: 0, left: max, wipe: false };
  const failed = Math.max(0, failedBefore) + 1;
  return { failed, left: Math.max(0, max - failed), wipe: failed >= max };
}

// ---------------------------------------------------------------- el registro guardado en el teléfono

export type DeviceProtection = 'BIOMETRIC' | 'PIN';

/** El registro en UNA compañía (la llave se registra por compañía: el servidor la guarda con su TenantId). */
export interface DeviceTenantReg {
  /** publicId de la llave en el servidor (para quitarla). */
  publicId: string;
  createdAtUtc: string;
}

/** Lo que se ve del registro (sin la llave privada ni el derivado del PIN). */
export interface DeviceKeyStatus {
  userId: number;
  deviceId: string;
  deviceName: string;
  protection: DeviceProtection;
  /** Cuándo se generó la llave en este teléfono (ISO UTC). */
  createdAtUtc: string;
  tenants: Record<string, DeviceTenantReg>;
  /** El servidor dijo que esta llave ya no vale en alguna compañía: el próximo registro genera una llave nueva (y pide el PIN otra vez). */
  stale?: boolean;
}

/**
 * Cómo se registra: ADD = el teléfono ya firma para esta persona y solo faltan compañías (la misma llave; solo la contraseña); NEW = llave nueva (primera vez,
 * otra persona, o la llave anterior quedó revocada en el servidor).
 */
export function registerMode(status: DeviceKeyStatus | null | undefined, userId: number | null | undefined): 'NEW' | 'ADD' {
  return !!status && status.userId === userId && !status.stale && Object.keys(status.tenants).length > 0 ? 'ADD' : 'NEW';
}

/** ¿El teléfono está registrado para firmar los pedidos de esa persona en esa compañía? */
export function isRegisteredFor(status: DeviceKeyStatus | null | undefined, userId: number | null | undefined, tenantId: number | null | undefined): boolean {
  return !!status && userId != null && tenantId != null && status.userId === userId && !!status.tenants[String(tenantId)];
}

/** Las compañías (de las que toman pedidos sin conexión) donde falta registrar este teléfono. */
export function missingTenants(status: DeviceKeyStatus | null | undefined, userId: number | null | undefined, tenantIds: readonly number[]): number[] {
  if (!status || status.userId !== userId) return [...tenantIds];
  return tenantIds.filter((id) => !status.tenants[String(id)]);
}

/** Con qué se protege la llave al registrar: la huella si el teléfono la tiene; si no, el PIN de la app. */
export function protectionFor(biometricAvailable: boolean): DeviceProtection {
  return biometricAvailable ? 'BIOMETRIC' : 'PIN';
}

// ---------------------------------------------------------------- qué pedir al «Guardar para enviar»

export type SaveSignPlan =
  /** Registrado con huella y el teléfono la tiene: se pide la huella y se firma. */
  | 'SIGN_BIOMETRIC'
  /** Registrado con PIN: se pide el PIN de la app y se firma. */
  | 'SIGN_PIN'
  /** Registrado con huella pero el teléfono ya no la tiene: no se puede firmar (se guarda sin firma y se ofrece registrar otra vez). */
  | 'UNAVAILABLE'
  /** Sin registrar, con huella: como antes (la huella como intención; el envío se confirma al sincronizar). */
  | 'LEGACY_BIOMETRIC'
  /** Sin registrar y sin huella: como antes (se guarda sin pedir nada). */
  | 'LEGACY_NONE';

export function saveSignPlan(o: { registered: boolean; protection: DeviceProtection | null; biometricAvailable: boolean }): SaveSignPlan {
  if (o.registered && o.protection === 'PIN') return 'SIGN_PIN';
  if (o.registered && o.protection === 'BIOMETRIC') return o.biometricAvailable ? 'SIGN_BIOMETRIC' : 'UNAVAILABLE';
  return o.biometricAvailable ? 'LEGACY_BIOMETRIC' : 'LEGACY_NONE';
}

// ---------------------------------------------------------------- la oferta de registrar el teléfono después de entrar

/** Clave de las preferencias del teléfono con la última vez que se ofreció registrar (milisegundos), por persona. */
export const DEVICE_OFFER_KEY = 'saleskey.offer.askedAt';
/** «Ahora no»: no se vuelve a ofrecer antes de estos días (en Perfil → «Este teléfono» se puede registrar cuando quiera). */
export const DEVICE_OFFER_EVERY_DAYS = 7;

/**
 * ¿Se ofrece «Registrar este teléfono para firmar pedidos»? Con señal, si la persona toma pedidos sin conexión en alguna compañía donde falta el registro y no
 * se le preguntó en los últimos 7 días (el valor guardado es «userId:milisegundos»: lo que se le preguntó a otra persona no cuenta).
 */
export function shouldOfferDevice(o: { online: boolean; userId: number | null; missing: number; askedRaw: string | null | undefined; now: number }): boolean {
  if (!o.online || o.userId == null || o.missing <= 0) return false;
  const [who, at] = (o.askedRaw ?? '').split(':');
  const asked = Number(at);
  if (who !== String(o.userId) || !Number.isFinite(asked) || asked <= 0) return true;
  return o.now - asked >= DEVICE_OFFER_EVERY_DAYS * 86_400_000;
}

export function offerAskedValue(userId: number, now: number): string {
  return `${userId}:${now}`;
}

/** El nombre del teléfono que viaja al servidor (hasta 100 caracteres; nunca vacío). */
export function deviceNameFor(deviceName: string | null | undefined, modelName: string | null | undefined, fallback: string): string {
  const name = (deviceName ?? '').trim() || (modelName ?? '').trim() || fallback.trim() || 'Phone';
  return name.slice(0, 100);
}
