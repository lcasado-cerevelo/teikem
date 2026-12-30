// Prueba de las reglas puras de la CONFIRMACIÓN DEL ENVÍO del pedido en la app del personal (Lote 261). Uso: npm run test:submitauth (Node 22+).
// Qué pedir según GET sales-orders/submit-auth y la huella del teléfono, la caída cuando el servidor rechaza SESSION, «Verificado hasta las HH:MM», cuándo ofrecer
// activar «Abrir con huella» (y cuándo no) y el texto de cómo se confirmó una orden enviada.
process.env.TZ = 'America/Puerto_Rico'; // UTC-4 sin horario de verano: la hora «HH:MM» de la prueba no depende de la máquina
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  afterOffer, BIOMETRIC_OFFER_EVERY_DAYS, BIOMETRIC_OFFER_KEY, normalizeMode, parseAskedAt, parseUtc, passwordPlan, planSubmit, sessionRejected, sessionSubmitAllowed,
  shouldOfferBiometric, submittedWith, trustedNetworkSkips, verifiedUntilTime,
} from '../src/utils/submitAuthRules.ts';
import { submitBody } from '../src/utils/salesOrderRules.ts';

const PHONE = { biometricAvailable: true };
const NO_PHONE = { biometricAvailable: false };
// Respuestas tal como las arma el servidor (SalesSubmitReauthRules.Plan; el serializador omite los null)
const ALWAYS_MFA = { mode: 'ALWAYS', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: true, trustedNetworkSkipsMfa: false, biometricAllowed: false, sessionAllowed: false, trustedNetworkEnabled: true };
const ALWAYS_VERIFIED = { ...ALWAYS_MFA, sessionVerified: true, sessionVerifiedUntilUtc: '2026-12-09T14:45:00Z', biometricAllowed: true };
const ALWAYS_NO_MFA = { ...ALWAYS_MFA, requiresMfaCode: false };
const WINDOW_OK = { mode: 'WINDOW', windowMinutes: 30, sessionVerified: true, sessionVerifiedUntilUtc: '2026-12-09T14:45:00Z', requiresPassword: false, requiresMfaCode: false, trustedNetworkSkipsMfa: false, biometricAllowed: true, sessionAllowed: true, trustedNetworkEnabled: true };
const WINDOW_EXPIRED = { mode: 'WINDOW', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: true, trustedNetworkSkipsMfa: false, biometricAllowed: false, sessionAllowed: false, trustedNetworkEnabled: true };
const TRUSTED_IN = { mode: 'TRUSTED_NETWORK', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: false, trustedNetworkSkipsMfa: true, biometricAllowed: false, sessionAllowed: false, trustedNetworkEnabled: true };
const TRUSTED_OUT = { ...TRUSTED_IN, requiresMfaCode: true, trustedNetworkSkipsMfa: false };
const TRUSTED_OFF = { ...TRUSTED_OUT, trustedNetworkEnabled: false };

// ---------------- modo y banderas
{
  assert.equal(normalizeMode('window'), 'WINDOW');
  assert.equal(normalizeMode(' trusted_network '), 'TRUSTED_NETWORK');
  assert.equal(normalizeMode(''), 'ALWAYS');
  assert.equal(normalizeMode(undefined), 'ALWAYS');
  assert.equal(normalizeMode('OTRO'), 'ALWAYS', 'desconocido = ALWAYS, como en el servidor');
  assert.equal(trustedNetworkSkips(TRUSTED_IN), true);
  assert.equal(trustedNetworkSkips(TRUSTED_OUT), false);
  assert.equal(trustedNetworkSkips({ ...TRUSTED_IN, mode: 'ALWAYS' }), false, 'la bandera solo vale en TRUSTED_NETWORK');
  assert.equal(trustedNetworkSkips(null), false);
  assert.equal(sessionSubmitAllowed(WINDOW_OK), true);
  assert.equal(sessionSubmitAllowed(WINDOW_OK, true), false, 'el servidor acaba de rechazar SESSION');
  assert.equal(sessionSubmitAllowed(WINDOW_EXPIRED), false);
  assert.equal(sessionSubmitAllowed({ ...WINDOW_OK, mode: 'ALWAYS' }), false, 'SESSION solo con WINDOW');
  assert.equal(sessionSubmitAllowed({ mode: 'WINDOW' }), false, 'sin sessionAllowed (omitido) no se adivina');
  assert.equal(sessionSubmitAllowed(null), false);
}

// ---------------- qué pedir (planSubmit)
{
  // WINDOW con la sesión verificada: nada que escribir, aunque el teléfono tenga huella
  assert.deepEqual(planSubmit(WINDOW_OK, PHONE), { kind: 'SESSION', verifiedUntilUtc: '2026-12-09T14:45:00Z' });
  assert.deepEqual(planSubmit(WINDOW_OK, NO_PHONE), { kind: 'SESSION', verifiedUntilUtc: '2026-12-09T14:45:00Z' });
  assert.deepEqual(planSubmit({ ...WINDOW_OK, sessionVerifiedUntilUtc: undefined }, NO_PHONE), { kind: 'SESSION', verifiedUntilUtc: null });
  // WINDOW, SESSION rechazado (403 / 400): la huella si el servidor la acepta, si no la contraseña
  assert.equal(planSubmit(WINDOW_OK, PHONE, { sessionRejected: true }).kind, 'BIOMETRIC');
  assert.deepEqual(planSubmit(WINDOW_OK, NO_PHONE, { sessionRejected: true }), { kind: 'PASSWORD', reason: 'EXPIRED', mfa: null, trustedNetwork: false },
    'la respuesta era para enviar sin contraseña: el código lo decide la cuenta');
  assert.deepEqual(planSubmit(WINDOW_EXPIRED, PHONE, { sessionRejected: true }), { kind: 'PASSWORD', reason: 'EXPIRED', mfa: true, trustedNetwork: false });
  assert.deepEqual(planSubmit(WINDOW_EXPIRED, NO_PHONE, { sessionRejected: true }), { kind: 'PASSWORD', reason: 'EXPIRED', mfa: true, trustedNetwork: false }, 'se dice que la verificación venció');
  assert.deepEqual(planSubmit(TRUSTED_IN, NO_PHONE, { sessionRejected: true }), { kind: 'PASSWORD', reason: 'TRUSTED', mfa: false, trustedNetwork: true }, '400: la compañía pasó a TRUSTED_NETWORK');
  // WINDOW fuera de la ventana: como ALWAYS
  assert.deepEqual(planSubmit(WINDOW_EXPIRED, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: true, trustedNetwork: false });
  assert.deepEqual(planSubmit(WINDOW_EXPIRED, PHONE), { kind: 'PASSWORD', reason: 'VERIFY', mfa: true, trustedNetwork: false }, 'el servidor no acepta la huella sin verificación reciente');

  // TRUSTED_NETWORK desde la red: solo la contraseña, sin el código
  assert.deepEqual(planSubmit(TRUSTED_IN, NO_PHONE), { kind: 'PASSWORD', reason: 'TRUSTED', mfa: false, trustedNetwork: true });
  assert.deepEqual(planSubmit(TRUSTED_IN, PHONE), { kind: 'PASSWORD', reason: 'TRUSTED', mfa: false, trustedNetwork: true });
  // … con la huella aceptada por el servidor y en el teléfono, la huella (menos que escribir); si falla, la contraseña sola
  const trustedBio = planSubmit({ ...TRUSTED_IN, sessionVerified: true, biometricAllowed: true }, PHONE);
  assert.equal(trustedBio.kind, 'BIOMETRIC');
  assert.deepEqual(trustedBio.fallback, { kind: 'PASSWORD', reason: 'BIOMETRIC_FAILED', mfa: false, trustedNetwork: true });
  // fuera de la red o con la función apagada: como ALWAYS (contraseña y código)
  assert.deepEqual(planSubmit(TRUSTED_OUT, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: true, trustedNetwork: false });
  assert.deepEqual(planSubmit(TRUSTED_OFF, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: true, trustedNetwork: false });

  // ALWAYS: contraseña y código; sin MFA en la cuenta, solo la contraseña
  assert.deepEqual(planSubmit(ALWAYS_MFA, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: true, trustedNetwork: false });
  assert.deepEqual(planSubmit(ALWAYS_NO_MFA, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: false, trustedNetwork: false });
  assert.deepEqual(planSubmit(ALWAYS_MFA, PHONE), { kind: 'PASSWORD', reason: 'VERIFY', mfa: true, trustedNetwork: false });
  // ALWAYS con verificación reciente y huella en el teléfono: la huella; si no se confirma, contraseña y código
  const bio = planSubmit(ALWAYS_VERIFIED, PHONE);
  assert.equal(bio.kind, 'BIOMETRIC');
  assert.deepEqual(bio.fallback, { kind: 'PASSWORD', reason: 'BIOMETRIC_FAILED', mfa: true, trustedNetwork: false });
  assert.deepEqual(planSubmit(ALWAYS_VERIFIED, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: true, trustedNetwork: false });

  // Sin respuesta de submit-auth: como antes (huella si el teléfono la tiene; si no, contraseña con el código según la cuenta). Nunca bloquea.
  assert.equal(planSubmit(null, PHONE).kind, 'BIOMETRIC');
  assert.deepEqual(planSubmit(null, PHONE).fallback, { kind: 'PASSWORD', reason: 'BIOMETRIC_FAILED', mfa: null, trustedNetwork: false });
  assert.deepEqual(planSubmit(undefined, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: null, trustedNetwork: false });
  assert.deepEqual(planSubmit(null, PHONE, { sessionRejected: true }).kind, 'BIOMETRIC');
  // respuesta vacía (todo omitido): ALWAYS sin huella aceptada → contraseña, el código según la cuenta
  assert.deepEqual(planSubmit({}, PHONE), { kind: 'PASSWORD', reason: 'VERIFY', mfa: null, trustedNetwork: false });

  // la contraseña tras un 403 con la huella
  assert.deepEqual(passwordPlan(ALWAYS_VERIFIED, false, 'EXPIRED'), { kind: 'PASSWORD', reason: 'EXPIRED', mfa: true, trustedNetwork: false });
  assert.deepEqual(passwordPlan(null, false, 'EXPIRED'), { kind: 'PASSWORD', reason: 'EXPIRED', mfa: null, trustedNetwork: false });
}

// ---------------- Lote 271: MFA apagado en la compañía y la membresía (companyRequiresMfa = false)
{
  const OFF = { ...ALWAYS_NO_MFA, companyRequiresMfa: false };
  assert.deepEqual(planSubmit(OFF, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: false, trustedNetwork: false }, 'solo la contraseña');
  // la huella falla o la sesión de WINDOW ya no vale: la contraseña sigue sin código (antes «lo que diga la cuenta»)
  assert.deepEqual(planSubmit({ ...ALWAYS_VERIFIED, requiresMfaCode: false, companyRequiresMfa: false }, PHONE), { kind: 'BIOMETRIC', fallback: { kind: 'PASSWORD', reason: 'BIOMETRIC_FAILED', mfa: false, trustedNetwork: false } });
  assert.deepEqual(planSubmit({ ...WINDOW_OK, companyRequiresMfa: false }, NO_PHONE, { sessionRejected: true }), { kind: 'PASSWORD', reason: 'EXPIRED', mfa: false, trustedNetwork: false });
  // exigido: igual que antes
  assert.deepEqual(planSubmit({ ...ALWAYS_MFA, companyRequiresMfa: true }, NO_PHONE), { kind: 'PASSWORD', reason: 'NO_BIOMETRIC', mfa: true, trustedNetwork: false });
  assert.deepEqual(planSubmit({ ...WINDOW_OK, companyRequiresMfa: true }, NO_PHONE, { sessionRejected: true }).mfa, null);
}

// ---------------- SESSION rechazado
{
  assert.equal(sessionRejected({ status: 403, code: 'aal2_required' }), true);
  assert.equal(sessionRejected({ status: 400, errors: { authMethod: ['La compañía no permite confirmar el envío con la verificación de la sesión.'] } }), true);
  assert.equal(sessionRejected({ status: 400, errors: { AuthMethod: ['x'] } }), true, 'sin importar mayúsculas');
  assert.equal(sessionRejected({ status: 400, errors: { '$.authMethod': ['x'] } }), true);
  assert.equal(sessionRejected({ status: 400, errors: { password: ['Contraseña incorrecta.'] } }), false);
  assert.equal(sessionRejected({ status: 409, code: 'insufficient_stock' }), false);
  assert.equal(sessionRejected({ status: 422, code: 'overdue_blocked' }), false);
  assert.equal(sessionRejected({ status: 403, code: 'forbidden' }), false);
  assert.equal(sessionRejected(null), false);
  // el cuerpo con SESSION no lleva contraseña ni código
  assert.deepEqual(submitBody({ method: 'SESSION' }, { mfa: true }), { authMethod: 'SESSION', password: undefined, mfaCode: undefined, allowBackorder: undefined, overrideCredit: undefined, overrideOverdue: undefined });
  // la contraseña sola en la red de confianza: sin código escrito no viaja mfaCode
  assert.equal(submitBody({ method: 'PASSWORD', password: 'x', mfaCode: '' }, { mfa: true }).mfaCode, undefined);
}

// ---------------- «Verificado hasta las HH:MM» (hora del teléfono; en la prueba, Puerto Rico = UTC-4)
{
  assert.equal(verifiedUntilTime('2026-12-09T14:45:00Z'), '10:45');
  assert.equal(verifiedUntilTime('2026-12-09T14:45:00'), '10:45', 'sin zona = UTC');
  assert.equal(verifiedUntilTime('2026-12-09T14:45:00.1234567Z'), '10:45');
  assert.equal(verifiedUntilTime('2026-12-09T04:05:00+00:00'), '00:05');
  assert.equal(verifiedUntilTime('2026-12-10T03:30:00Z'), '23:30');
  assert.equal(verifiedUntilTime(null), null);
  assert.equal(verifiedUntilTime(''), null);
  assert.equal(verifiedUntilTime('mañana'), null);
  assert.equal(parseUtc('2026-12-09T14:45:00')?.toISOString(), '2026-12-09T14:45:00.000Z');
}

// ---------------- oferta de «Abrir con huella»
{
  const NOW = Date.parse('2026-12-09T15:00:00Z');
  const DAY = 86_400_000;
  const pwd = planSubmit(ALWAYS_MFA, PHONE);
  const base = { plan: pwd, biometricAvailable: true, biometricEnabled: false, askedThisSubmit: false, lastAskedAt: null, now: NOW };
  assert.equal(BIOMETRIC_OFFER_KEY, 'salesorder.biometricoffer.askedAt');
  assert.equal(BIOMETRIC_OFFER_EVERY_DAYS, 7);
  assert.equal(shouldOfferBiometric(base), true, 'huella en el teléfono, apagada en Teikem, va a escribir la contraseña');
  assert.equal(shouldOfferBiometric({ ...base, biometricAvailable: false }), false, 'nunca sin huella registrada en el teléfono');
  assert.equal(shouldOfferBiometric({ ...base, biometricEnabled: true }), false, 'ya está activa');
  assert.equal(shouldOfferBiometric({ ...base, askedThisSubmit: true }), false, '«Ahora no» en este envío');
  assert.equal(shouldOfferBiometric({ ...base, lastAskedAt: NOW - 6 * DAY }), false, 'hace menos de 7 días');
  assert.equal(shouldOfferBiometric({ ...base, lastAskedAt: NOW - 7 * DAY + 1 }), false);
  assert.equal(shouldOfferBiometric({ ...base, lastAskedAt: NOW - 7 * DAY }), true, '7 días después');
  assert.equal(shouldOfferBiometric({ ...base, lastAskedAt: NOW + DAY }), false, 'reloj atrasado: no insiste');
  assert.equal(shouldOfferBiometric({ ...base, plan: planSubmit(WINDOW_OK, PHONE) }), false, 'SESSION: no hay contraseña que escribir');
  assert.equal(shouldOfferBiometric({ ...base, plan: planSubmit(ALWAYS_VERIFIED, PHONE) }), false, 'ya va con la huella');
  assert.equal(shouldOfferBiometric({ ...base, plan: planSubmit(ALWAYS_VERIFIED, PHONE).fallback }), false, 'la huella acaba de fallar: no se le vuelve a pedir');
  assert.equal(shouldOfferBiometric({ ...base, plan: planSubmit(TRUSTED_IN, PHONE) }), true, 'también antes de la contraseña sola');
  assert.equal(shouldOfferBiometric({ ...base, plan: passwordPlan(ALWAYS_VERIFIED, true, 'EXPIRED') }), true);

  assert.equal(parseAskedAt(null), null);
  assert.equal(parseAskedAt(''), null);
  assert.equal(parseAskedAt('abc'), null);
  assert.equal(parseAskedAt('0'), null);
  assert.equal(parseAskedAt(String(NOW)), NOW);

  // después de la oferta
  assert.deepEqual(afterOffer('ENABLED', pwd, ALWAYS_VERIFIED), { kind: 'BIOMETRIC_SEND' }, 'el servidor acepta la huella: se envía con la de la activación');
  assert.deepEqual(afterOffer('ENABLED', pwd, ALWAYS_MFA), { ...pwd, reason: 'ENABLED' }, 'hace falta verificar: la contraseña con el aviso');
  const trusted = planSubmit(TRUSTED_IN, PHONE);
  assert.deepEqual(afterOffer('ENABLED', trusted, TRUSTED_IN), { kind: 'PASSWORD', reason: 'ENABLED', mfa: false, trustedNetwork: true });
  assert.deepEqual(afterOffer('ENABLED', pwd, null), { ...pwd, reason: 'ENABLED' });
  assert.deepEqual(afterOffer('DECLINED', pwd, ALWAYS_VERIFIED), pwd, '«Ahora no»: la contraseña de siempre');
  assert.deepEqual(afterOffer('FAILED', pwd, ALWAYS_VERIFIED), pwd, 'no pasó la huella: no se activa y sigue la contraseña');
}

// ---------------- cómo se confirmó
{
  assert.equal(submittedWith('PASSWORD'), 'PASSWORD');
  assert.equal(submittedWith('biometric'), 'BIOMETRIC');
  assert.equal(submittedWith(' SESSION '), 'SESSION');
  assert.equal(submittedWith('device_key'), 'DEVICE_KEY', 'la firma del teléfono (pedido sin conexión que subió solo)');
  assert.equal(submittedWith(null), null);
  assert.equal(submittedWith(undefined), null);
  assert.equal(submittedWith('OTRO'), null);
}

// ---------------- los textos existen en los dos idiomas
{
  const es = JSON.parse(readFileSync(new URL('../src/lang/es.json', import.meta.url), 'utf8')).translation.SALES_ORDER;
  const en = JSON.parse(readFileSync(new URL('../src/lang/en.json', import.meta.url), 'utf8')).translation.SALES_ORDER;
  for (const lang of [es, en]) {
    for (const r of ['NO_BIOMETRIC', 'BIOMETRIC_FAILED', 'EXPIRED', 'VERIFY', 'ENABLED']) assert.ok(lang.SEND[`WHY_${r}`], `WHY_${r}`);
    for (const k of ['SESSION_READY', 'SESSION_UNTIL', 'TRUSTED_NOTE']) assert.ok(lang.SEND[k], k);
    for (const k of ['TITLE', 'BODY', 'ENABLE', 'LATER']) assert.ok(lang.BIO_OFFER[k], k);
    for (const k of ['PASSWORD', 'BIOMETRIC', 'SESSION', 'DEVICE_KEY']) assert.ok(lang.SUBMITTED_WITH[k], k);
  }
  assert.equal(es.SEND.TRUSTED_NOTE, 'Está en una red de confianza: no se pide el código.');
  assert.equal(es.SEND.SESSION_UNTIL, 'Verificado hasta las {{time}}');
  assert.equal(es.BIO_OFFER.TITLE, '¿Quiere usar su huella para enviar pedidos y abrir la app?');
  assert.deepEqual([es.SUBMITTED_WITH.PASSWORD, es.SUBMITTED_WITH.BIOMETRIC, es.SUBMITTED_WITH.SESSION],
    ['Confirmado con contraseña', 'Confirmado con huella', 'Confirmado con la verificación de la sesión']);
  assert.deepEqual([es.SUBMITTED_WITH.DEVICE_KEY, en.SUBMITTED_WITH.DEVICE_KEY], ['Enviada con la firma del teléfono', "Sent with the phone's signature"]);
}

console.log('submitAuthRules: OK');
