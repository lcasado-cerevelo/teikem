import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { authenticate } from '@services/auth/biometricAuth';
import { registerDeviceKey, revokeDeviceKey } from '@services/salesApi';
import { checkPin, generateKeyPair, hashPin, publicKeySpki, fromBase64, signCanonical, type PinRecord } from '@utils/deviceKeyCrypto';
import { afterPinAttempt, deviceNameFor, MAX_PIN_ATTEMPTS, type DeviceKeyStatus, type DeviceProtection, type DeviceTenantReg } from '@utils/deviceKeyRules';
import { errorMessage, toApiError } from '@utils/salesOrderRules';

// 2026-12-30 (pedido de Luis: los pedidos sin conexión suben solos) — LA LLAVE DEL TELÉFONO: dónde vive y cómo se usa. Reglas en utils/deviceKeyRules.ts;
// criptografía en utils/deviceKeyCrypto.ts.
//  - La llave PRIVADA (ECDSA P-256) se genera en el teléfono y se guarda en el almacén seguro del sistema (expo-secure-store: Keychain en iOS, Keystore en
//    Android; «solo con el teléfono desbloqueado, solo este teléfono»). Nunca sale del teléfono ni se copia a otro. La pública se registra en el servidor con la
//    contraseña (POST /sales-orders/device-keys), una vez por compañía.
//  - Para FIRMAR hay que desbloquearla: la huella o el rostro del teléfono (BIOMETRIC, con services/auth/biometricAuth.ts) o el PIN de la app (PIN, para el
//    teléfono sin huella). Del PIN solo se guarda un derivado lento con sal (PBKDF2) y el contador de intentos; 5 fallos seguidos BORRAN la llave (y se revoca en
//    el servidor en cuanto haya señal). La contraseña nunca se guarda.
//  - Una llave por teléfono y persona: si entra otra persona, el teléfono cuenta como no registrado y al registrarlo se reemplaza.
// En la web (vista previa y recorrido visual) el almacén es localStorage: no es un almacén seguro y solo sirve para ver las pantallas.

const KEY = 'teikem.ventas.devicekey';
const REVOKE_KEY = 'teikem.ventas.devicekey.revocar';
const DEVICE_ID_KEY = 'teikem.ventas.deviceid';
const ACCESS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

interface StoredKey extends DeviceKeyStatus {   // `stale` viene de DeviceKeyStatus
  v: 1;
  /** La llave privada (32 bytes, base64). */
  privateKey: string;
  pin?: PinRecord | null;
  pinFailed?: number;
}

interface PendingRevoke {
  tenantId: number;
  publicId: string;
}

async function getItem(key: string): Promise<string | null> {
  try {
    return Platform.OS === 'web' ? localStorage.getItem(key) : await SecureStore.getItemAsync(key, ACCESS);
  } catch {
    return null;
  }
}

async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') localStorage.setItem(key, value);
  else await SecureStore.setItemAsync(key, value, ACCESS);
}

async function delItem(key: string): Promise<void> {
  try {
    if (Platform.OS === 'web') localStorage.removeItem(key);
    else await SecureStore.deleteItemAsync(key, ACCESS);
  } catch {
    /* ya no estaba */
  }
}

const random = (n: number): Uint8Array => Crypto.getRandomBytes(n);

async function read(): Promise<StoredKey | null> {
  const raw = await getItem(KEY);
  if (!raw) return null;
  try {
    const k = JSON.parse(raw) as StoredKey;
    return k && k.v === 1 && typeof k.userId === 'number' && !!k.privateKey && !!k.deviceId && k.tenants && typeof k.tenants === 'object' ? k : null;
  } catch {
    return null;
  }
}

const statusOf = (k: StoredKey | null): DeviceKeyStatus | null =>
  k ? { userId: k.userId, deviceId: k.deviceId, deviceName: k.deviceName, protection: k.protection, createdAtUtc: k.createdAtUtc, tenants: k.tenants, stale: k.stale === true } : null;

// ---------------------------------------------------------------- lo que ven las pantallas

export const useDeviceKeyStore = create<{ status: DeviceKeyStatus | null; loaded: boolean }>(() => ({ status: null, loaded: false }));

async function write(k: StoredKey | null): Promise<void> {
  if (k) await setItem(KEY, JSON.stringify(k));
  else await delItem(KEY);
  useDeviceKeyStore.setState({ status: statusOf(k), loaded: true });
}

/** Lee el registro del teléfono (sin la llave) y lo deja en el estado de las pantallas. Nunca lanza. */
export async function loadDeviceKey(): Promise<DeviceKeyStatus | null> {
  const status = statusOf(await read());
  useDeviceKeyStore.setState({ status, loaded: true });
  return status;
}

/** El identificador que el teléfono se da a sí mismo (estable mientras la app esté instalada). */
async function deviceId(): Promise<string> {
  const known = await getItem(DEVICE_ID_KEY);
  if (known) return known;
  const id = Crypto.randomUUID();
  await setItem(DEVICE_ID_KEY, id).catch(() => undefined);
  return id;
}

// ---------------------------------------------------------------- registrar

export interface RegisterInput {
  userId: number;
  /** Las compañías donde la persona toma pedidos sin conexión (se registra en todas con la misma contraseña). */
  tenantIds: number[];
  password: string;
  mfaCode?: string;
  protection: DeviceProtection;
  /** El PIN nuevo de la app (solo con protección PIN y llave nueva o «Cambiar PIN»). */
  pin?: string | null;
  /**
   * ADD = el teléfono ya está registrado para esta persona y solo faltan compañías: se usa la misma llave. KEEP_KEY = «Cambiar PIN»: la misma llave (las
   * firmas de los pedidos pendientes siguen valiendo) con el PIN nuevo. NEW = llave nueva (las firmas pendientes dejan de valer: las borra quien llama).
   */
  mode: 'NEW' | 'ADD' | 'KEEP_KEY';
  /** Nombre por omisión del teléfono (traducido) si el sistema no da ninguno. */
  fallbackName: string;
}

export interface RegisterResult {
  /** Compañías donde quedó registrado ahora. */
  ok: number[];
  /** La primera que falló: el mensaje exacto del servidor (o null = sin señal) y el campo (password, mfaCode…). */
  failed: { tenantId: number; message: string | null; field: string | null; network: boolean } | null;
  /** Se generó una llave nueva: las firmas de los pedidos pendientes ya no valen. */
  newKey: boolean;
}

/**
 * Registra el teléfono: genera (o conserva) el par de llaves, manda la pública a cada compañía con la contraseña y guarda la privada en el almacén seguro. Se
 * detiene en la primera compañía que falla (contraseña mala, sin señal); lo ya registrado se conserva. Nunca lanza.
 */
export async function registerDevice(input: RegisterInput): Promise<RegisterResult> {
  const prev = await read();
  const mine = prev && prev.userId === input.userId ? prev : null;
  const reuse = !!mine && !mine.stale && (input.mode === 'ADD' || input.mode === 'KEEP_KEY');
  let key: StoredKey;
  try {
    if (reuse && mine) {
      key = { ...mine, tenants: { ...mine.tenants } };
    } else {
      const pair = generateKeyPair(random);
      key = {
        v: 1, userId: input.userId, deviceId: await deviceId(), deviceName: deviceNameFor(Device.deviceName, Device.modelName, input.fallbackName), protection: input.protection,
        createdAtUtc: new Date().toISOString(), tenants: {}, privateKey: pair.privateKey, pin: null, pinFailed: 0,
      };
    }
    if (input.protection === 'PIN' && input.pin && (!reuse || input.mode === 'KEEP_KEY')) {
      key.pin = await hashPin(input.pin, random);
      key.pinFailed = 0;
    }
    key.protection = reuse && input.mode === 'ADD' && mine ? mine.protection : input.protection;
  } catch {
    return { ok: [], failed: { tenantId: input.tenantIds[0] ?? 0, message: null, field: null, network: false }, newKey: false };
  }
  const secret = fromBase64(key.privateKey);
  if (!secret) return { ok: [], failed: { tenantId: input.tenantIds[0] ?? 0, message: null, field: null, network: false }, newKey: false };
  const publicKey = publicKeySpki(secret);
  const ok: number[] = [];
  let failed: RegisterResult['failed'] = null;
  const targets = input.mode === 'ADD' && reuse ? input.tenantIds.filter((id) => !key.tenants[String(id)]) : input.tenantIds;
  for (const tenantId of targets) {
    try {
      const dto = await registerDeviceKey(tenantId, {
        password: input.password, mfaCode: input.mfaCode || undefined, deviceId: key.deviceId, deviceName: key.deviceName, publicKey, protection: key.protection,
      });
      const reg: DeviceTenantReg = { publicId: dto.publicId, createdAtUtc: dto.createdAtUtc ?? new Date().toISOString() };
      key.tenants[String(tenantId)] = reg;
      ok.push(tenantId);
    } catch (e) {
      const api = toApiError(e);
      const field = api.errors ? Object.keys(api.errors)[0]?.replace(/^\$\./, '') ?? null : null;
      failed = { tenantId, message: api.network ? null : errorMessage(api), field, network: api.network };
      break;
    }
  }
  if (ok.length === 0) return { ok, failed, newKey: false };
  // una llave nueva reemplaza a la anterior: lo que la anterior tenía registrado en compañías que ahora no se tocaron se revoca cuando haya señal
  if (!reuse && mine) await queueRevokes(Object.entries(mine.tenants).filter(([id]) => !key.tenants[id]).map(([id, r]) => ({ tenantId: Number(id), publicId: r.publicId })));
  key.stale = false;
  try {
    await write(key);
  } catch {
    // sin almacén seguro la llave no sirve: lo registrado se revoca
    for (const id of ok) await revokeDeviceKey(id, key.tenants[String(id)].publicId).catch(() => undefined);
    return { ok: [], failed: { tenantId: ok[0], message: null, field: 'storage', network: false }, newKey: false };
  }
  return { ok, failed, newKey: !reuse };
}

// ---------------------------------------------------------------- quitar el registro

async function pendingRevokes(): Promise<PendingRevoke[]> {
  try {
    const list = JSON.parse((await getItem(REVOKE_KEY)) ?? '[]') as PendingRevoke[];
    return Array.isArray(list) ? list.filter((r) => r && typeof r.tenantId === 'number' && typeof r.publicId === 'string') : [];
  } catch {
    return [];
  }
}

async function queueRevokes(more: PendingRevoke[]): Promise<void> {
  if (more.length === 0) return;
  const all = [...(await pendingRevokes()), ...more];
  await setItem(REVOKE_KEY, JSON.stringify(all.slice(-20))).catch(() => undefined);
}

/**
 * Revoca en el servidor las llaves que quedaron por revocar (se borraron del teléfono sin señal: 5 PIN fallidos, «Quitar registro»). Se llama con señal (al
 * sincronizar). 204 y 404 (ya no existía) cuentan como hecho; lo demás se queda para la próxima. Nunca lanza.
 */
export async function flushDeviceRevokes(): Promise<number> {
  const list = await pendingRevokes();
  if (list.length === 0) return 0;
  const left: PendingRevoke[] = [];
  for (const r of list) {
    try {
      await revokeDeviceKey(r.tenantId, r.publicId);
    } catch (e) {
      const status = (e as { response?: { status?: number } }).response?.status;
      if (status !== 404) left.push(r);
    }
  }
  if (left.length === 0) await delItem(REVOKE_KEY);
  else await setItem(REVOKE_KEY, JSON.stringify(left)).catch(() => undefined);
  return list.length - left.length;
}

/** Borra la llave del teléfono y la revoca en el servidor (ahora si hay señal; si no, en cuanto la haya). Nunca lanza. */
export async function removeDevice(): Promise<void> {
  const k = await read();
  await write(null).catch(() => undefined);
  if (!k) return;
  await queueRevokes(Object.entries(k.tenants).map(([id, r]) => ({ tenantId: Number(id), publicId: r.publicId })));
  await flushDeviceRevokes();
}

/** El servidor dijo que la llave ya no existe en esa compañía (revocada o sin registrar): el teléfono deja de firmar ahí y el próximo registro usa una llave nueva. */
export async function markDeviceKeyGone(tenantId: number): Promise<void> {
  const k = await read();
  if (!k || !k.tenants[String(tenantId)]) return;
  const tenants = { ...k.tenants };
  delete tenants[String(tenantId)];
  await write({ ...k, tenants, stale: true }).catch(() => undefined);
}

// ---------------------------------------------------------------- desbloquear y firmar

/** La llave desbloqueada, solo en memoria mientras se firman los pedidos de ese momento. */
export interface DeviceSigner {
  deviceId: string;
  userId: number;
  /** Firma la cadena canónica: P1363 en base64, o null si no se pudo. */
  sign(canonical: string): string | null;
}

const signerOf = (k: StoredKey): DeviceSigner => ({ deviceId: k.deviceId, userId: k.userId, sign: (canonical) => signCanonical(canonical, k.privateKey) });

/** Con la huella o el rostro del teléfono (protección BIOMETRIC). null = no se confirmó o el teléfono no está registrado para esa persona. */
export async function unlockWithBiometric(userId: number, prompt: string, cancelLabel: string): Promise<DeviceSigner | null> {
  const k = await read();
  if (!k || k.userId !== userId || k.protection !== 'BIOMETRIC') return null;
  if (!(await authenticate(prompt, cancelLabel))) return null;
  return signerOf(k);
}

export type PinUnlock =
  | { ok: true; signer: DeviceSigner }
  /** PIN incorrecto: `left` intentos antes de borrar la llave. */
  | { ok: false; wiped: false; left: number }
  /** 5 fallos seguidos (o no hay llave con PIN): la llave se borró; hay que registrar el teléfono de nuevo con la contraseña. */
  | { ok: false; wiped: true; left: 0 };

/** Con el PIN de la app (protección PIN). Cuenta los fallos seguidos en el almacén seguro; al quinto borra la llave y la deja por revocar. */
export async function unlockWithPin(userId: number, pin: string): Promise<PinUnlock> {
  const k = await read();
  if (!k || k.userId !== userId || k.protection !== 'PIN' || !k.pin) return { ok: false, wiped: true, left: 0 };
  const ok = await checkPin(pin, k.pin);
  const next = afterPinAttempt(k.pinFailed ?? 0, ok, MAX_PIN_ATTEMPTS);
  if (next.wipe) {
    await removeDevice();
    return { ok: false, wiped: true, left: 0 };
  }
  if ((k.pinFailed ?? 0) !== next.failed) await write({ ...k, pinFailed: next.failed }).catch(() => undefined);
  return ok ? { ok: true, signer: signerOf(k) } : { ok: false, wiped: false, left: next.left };
}
