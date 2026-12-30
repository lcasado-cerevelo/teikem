// 2026-12-30 — CRIPTOGRAFÍA de la llave del teléfono (los pedidos sin conexión que suben solos). JavaScript puro y auditado: @noble/curves (ECDSA P-256) y
// @noble/hashes (SHA-256, PBKDF2). Sin módulos nativos nuevos: los bytes aleatorios los da quien llama (expo-crypto en el teléfono, node:crypto en las pruebas).
//  - Par de llaves ECDSA P-256; la pública se exporta en SubjectPublicKeyInfo (DER) en base64: 26 bytes fijos + el punto sin comprimir (0x04 ‖ X ‖ Y) = 91 bytes.
//  - Firma: ECDSA P-256 + SHA-256 sobre los bytes UTF-8 de la cadena canónica, formato IEEE P1363 (r ‖ s, 64 bytes), base64 estándar (DER no vale en el servidor).
//    Determinista (RFC 6979): firmar no necesita aleatorios.
//  - PIN de la app: PBKDF2-HMAC-SHA256 con sal de 16 bytes; se guarda solo el derivado (nunca el PIN).
// Se carga tal cual con node --experimental-strip-types (scripts/test-device-key.mjs): sin alias ni importaciones relativas.

import { p256 } from '@noble/curves/nist.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

/** Prefijo SPKI de una llave EC P-256 (id-ecPublicKey, prime256v1) con BIT STRING de 66 bytes: después va el punto sin comprimir. */
export const P256_SPKI_PREFIX_HEX = '3059301306072a8648ce3d020106082a8648ce3d030107034200';
export const P256_SPKI_LENGTH = 91;
/** Vueltas de PBKDF2 del PIN (en JavaScript puro dentro del teléfono: cerca de un segundo en uno modesto). El contador de 5 intentos es lo que de verdad frena. */
export const PIN_ITERATIONS = 40_000;

// ---------------------------------------------------------------- base64 y texto (sin Buffer ni atob: Hermes no siempre los trae)

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}

/** base64 estándar → bytes; null si no es base64 válido. */
export function fromBase64(text: string): Uint8Array | null {
  const s = (text ?? '').trim();
  if (s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n = (B64.indexOf(s[i]) << 18) | (B64.indexOf(s[i + 1]) << 12) | ((s[i + 2] === '=' ? 0 : B64.indexOf(s[i + 2])) << 6) | (s[i + 3] === '=' ? 0 : B64.indexOf(s[i + 3]));
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** UTF-8 (la cadena canónica es ASCII; el PIN, dígitos). Sin TextEncoder para no depender de que el motor lo traiga. */
export function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

const hexToBytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/.{2}/g) ?? [], (h) => parseInt(h, 16));
const SPKI_PREFIX = hexToBytes(P256_SPKI_PREFIX_HEX);

// ---------------------------------------------------------------- llaves

export type RandomBytes = (count: number) => Uint8Array;

export interface DeviceKeyPair {
  /** La llave privada (32 bytes) en base64: solo vive en el almacén seguro del teléfono. */
  privateKey: string;
  /** La llave pública en SPKI base64 (lo que se registra en el servidor). */
  publicKey: string;
}

/** Genera el par con los aleatorios que da el teléfono (se reintenta si el escalar no sirve: pasa una vez en 2^32). */
export function generateKeyPair(random: RandomBytes): DeviceKeyPair {
  for (let i = 0; i < 16; i++) {
    const secret = random(32);
    if (secret.length !== 32 || !p256.utils.isValidSecretKey(secret)) continue;
    return { privateKey: toBase64(secret), publicKey: publicKeySpki(secret) };
  }
  throw new Error('device-key-random');
}

/** La pública de una privada, en SPKI base64: prefijo fijo de P-256 + punto sin comprimir (65 bytes). */
export function publicKeySpki(secret: Uint8Array): string {
  const point = p256.getPublicKey(secret, false);
  const der = new Uint8Array(SPKI_PREFIX.length + point.length);
  der.set(SPKI_PREFIX, 0);
  der.set(point, SPKI_PREFIX.length);
  return toBase64(der);
}

/** El punto sin comprimir (65 bytes) de una pública en SPKI base64; null si no es una llave P-256 en esa forma. */
export function pointFromSpki(spkiBase64: string): Uint8Array | null {
  const der = fromBase64(spkiBase64);
  if (!der || der.length !== P256_SPKI_LENGTH) return null;
  for (let i = 0; i < SPKI_PREFIX.length; i++) if (der[i] !== SPKI_PREFIX[i]) return null;
  const point = der.slice(SPKI_PREFIX.length);
  return point[0] === 4 && p256.utils.isValidPublicKey(point, false) ? point : null;
}

// ---------------------------------------------------------------- firmar y verificar

/** Firma la cadena canónica: P1363 (r ‖ s, 64 bytes) en base64. null si la llave no sirve. */
export function signCanonical(canonical: string, privateKeyBase64: string): string | null {
  const secret = fromBase64(privateKeyBase64);
  if (!secret || secret.length !== 32) return null;
  try {
    const sig = p256.sign(utf8(canonical), secret);   // SHA-256 adentro (prehash), compacta, determinista
    return sig.length === 64 ? toBase64(sig) : null;
  } catch {
    return null;
  }
}

/** Verifica como el servidor: firma P1363 en base64 sobre la cadena, con la pública en SPKI base64. Nunca lanza. */
export function verifyCanonical(canonical: string, signatureBase64: string, publicKeySpkiBase64: string): boolean {
  const sig = fromBase64(signatureBase64);
  const point = pointFromSpki(publicKeySpkiBase64);
  if (!sig || sig.length !== 64 || !point) return false;
  try {
    // lowS: false = como .NET (acepta s alta o baja); las firmas de este archivo salen con s baja
    return p256.verify(sig, utf8(canonical), point, { lowS: false });
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- el PIN de la app

export interface PinRecord {
  /** Sal aleatoria de 16 bytes, base64. */
  salt: string;
  /** PBKDF2-HMAC-SHA256(PIN, sal, iterations), 32 bytes, base64. */
  hash: string;
  iterations: number;
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  return pbkdf2Async(sha256, utf8(pin), salt, { c: iterations, dkLen: 32 });
}

/** El derivado del PIN que se guarda (nunca el PIN). */
export async function hashPin(pin: string, random: RandomBytes, iterations = PIN_ITERATIONS): Promise<PinRecord> {
  const salt = random(16);
  return { salt: toBase64(salt), hash: toBase64(await derive(pin, salt, iterations)), iterations };
}

/** ¿Es ese el PIN? Comparación en tiempo constante. */
export async function checkPin(pin: string, rec: PinRecord): Promise<boolean> {
  const salt = fromBase64(rec.salt);
  const want = fromBase64(rec.hash);
  if (!salt || !want || !(rec.iterations > 0)) return false;
  const got = await derive(pin, salt, rec.iterations);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
