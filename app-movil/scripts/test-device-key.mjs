// Prueba de la LLAVE DEL TELÉFONO (2026-12-30, pedido de Luis: los pedidos tomados sin conexión suben y se solicitan solos). Uso: npm run test:devicekey (Node 22+).
//  1) Cadena canónica v1: formato de decimales, orden, minúsculas, lo que no se puede firmar; y que se arma con lo MISMO que viaja (toPushOrder).
//  2) Criptografía: los DOS VECTORES del contrato del servidor (la cadena la construye canonicalOrderString con datos equivalentes y la firma dada se verifica
//     con la llave pública dada), firma y verificación de ida y vuelta, SPKI de P-256, base64, y contra node:crypto (el mismo formato que usa .NET: P1363).
//  3) PIN de la app: longitud, confirmación, derivado con sal (nunca el PIN), 5 intentos borran.
//  4) Qué pedir al guardar (registrado o no, huella o PIN), la oferta después de entrar y el modo de registro.
//  5) La cola automática: qué se manda firmado y sin confirmación, qué queda; el resultado por pedido (ACCEPTED, firma rechazada, llave revocada…); la firma
//     deja de valer al editar; segundo plano y avisos.
//  6) Orden de otro vendedor (403 sales_edit_others_forbidden / edit_signature_required, 404): la app muestra el mensaje del servidor.
//  7) Componentes: todo campo de contraseña o PIN de las pantallas de la llave usa PasswordInput (el ojito) y los textos van con t('CLAVE').
process.env.TZ = 'America/Puerto_Rico';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createPublicKey, createSign, createVerify, generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  afterPinAttempt, CANONICAL_HEADER, canonicalFromPush, canonicalOrderString, canonicalQuantity, canonicalUuid, DEVICE_OFFER_EVERY_DAYS, DEVICE_PROBLEMS, deviceNameFor, isDeviceProblem, isKeyGone,
  isRegisteredFor, isSignedAt, MAX_PIN_ATTEMPTS, missingTenants, needsSignature, offerAskedValue, pinError, protectionFor, registerMode, saveSignPlan, shouldOfferDevice, toPushSignature, validSignature,
} from '../src/utils/deviceKeyRules.ts';
import {
  checkPin, fromBase64, generateKeyPair, hashPin, P256_SPKI_LENGTH, P256_SPKI_PREFIX_HEX, PIN_ITERATIONS, pointFromSpki, publicKeySpki, signCanonical, toBase64, utf8, verifyCanonical,
} from '../src/utils/deviceKeyCrypto.ts';
import {
  defaultActions, isDeviceProblemCode, isReady, mergeResult, markSending, problemKey, resolveActions, runTenantSync, selectWork, signatureOf, syncCounts,
} from '../src/utils/salesSyncRules.ts';
import { attentionDecision, backgroundWorkCount, reminderCount } from '../src/utils/salesBackgroundRules.ts';
import { markReady, newLocalOrder, reviseLocalOrder, toPushOrder } from '../src/utils/offlineSalesRules.ts';
import { localOrderToRow, rowToLocalOrder } from '../src/offline/salesSchema.ts';
import { emptyWizard, errorMessage, toApiError } from '../src/utils/salesOrderRules.ts';
import { paymentProblem } from '../src/utils/paymentOptionsRules.ts';

let count = 0;
const test = async (name, fn) => {
  try {
    await fn();
    count++;
  } catch (e) {
    console.error(`FALLA: ${name}`);
    throw e;
  }
};
const random = (n) => new Uint8Array(randomBytes(n));

// ---------------------------------------------------------------- los vectores del contrato (contrato-ventas-firma.md §3)
const SERVER_PUBLIC_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEStrtba5bRypElZ/eLXaoPz96kLJPuSp+PX2qGp3+KKA19usaPCP29MdzaycrQr5APL6J6cFcBGNkO/87jVAnBg==';
const VECTOR_1 = {
  input: {
    tenantId: 7, userId: 42, clientOrderKey: '3F2B8C1E-5D4A-4E6F-9A7B-0C1D2E3F4A5B', revision: 1, clientPublicId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    lines: [{ productPublicId: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', quantity: 12 }], signedAtUtc: '2026-12-30T15:04:05.123Z',
  },
  canonical: 'TEIKEM-SALES-ORDER-V1\ntenant:7\nuser:42\norder:3f2b8c1e-5d4a-4e6f-9a7b-0c1d2e3f4a5b\nrevision:1\nclient:9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d\nline:1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed:12.000:0.000\nsignedAt:2026-12-30T15:04:05.123Z',
  signature: 'Tp5nVRx7Vh51FOQnA8PuGcwCLp3BWwwxvmX7NZUKGlDdo8cyzathkh1e/Qp6hGJJiDGkCglO0fXWno3z6lC7aw==',
};
const VECTOR_2 = {
  input: {
    tenantId: 7, userId: 42, clientOrderKey: 'c0a80101-7f3e-4c2b-8d1a-6e5f4d3c2b1a', revision: 3, clientPublicId: '9B1DEB4D-3B7D-4BAD-9BDD-2B0D7B3DCB6D',
    lines: [
      { productPublicId: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', quantity: 7.5, pendingQuantity: 2 },
      { productPublicId: '6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b', quantity: 100, pendingQuantity: null },
    ],
    signedAtUtc: '2026-12-31T00:00:00.000Z',
  },
  canonical: 'TEIKEM-SALES-ORDER-V1\ntenant:7\nuser:42\norder:c0a80101-7f3e-4c2b-8d1a-6e5f4d3c2b1a\nrevision:3\nclient:9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d\nline:1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed:7.500:2.000\nline:6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b:100.000:0.000\nsignedAt:2026-12-31T00:00:00.000Z',
  signature: 'EA6lLFaGMPMahUHktiDY5d2u3+UeOaLnCY/44EW26PdB1DcK5rXoDovOxN7X/QCKEKf8rXamm6a3k9weN63ELQ==',
};

// ---------------------------------------------------------------- pedidos de prueba (como test-sales-sync.mjs)
const T0 = Date.parse('2026-12-30T14:00:00Z');
const CLIENT = '00000000-0000-4000-8000-000000000011';
const P1 = '00000000-0000-4000-8000-000000000041';
const P2 = '00000000-0000-4000-8000-000000000042';
const line = (id, sku, price, quantity, extra = {}) => ({ productPublicId: id, sku, name: sku, price, priceSource: 'GENERAL', isKit: false, kitAdjustable: false, isPromotion: false, imagePublicId: null, quantity, components: null, ...extra });
const wizard = (over = {}) => ({ ...emptyWizard(), clientPublicId: CLIENT, clientLabel: '1042 · Cliente PRUEBA', paymentMethod: 'COD_CASH', deliveryMode: 'PICKUP', cart: [line(P1, 'PRB-1', 7, '2'), line(P2, 'PRB-2', 5, '4,5', { pending: '1' })], ...over });
const draft = (over = {}, w = {}) => ({ wizard: wizard(w), payNote: '', paymentChangeNote: null, signature: null, allowBackorder: false, requestAuthorization: null, lastStep: 'AUTHORIZATION', ...over });
let keySeq = 0;
const key = () => `7b0c0000-0000-4000-8000-${String(++keySeq).padStart(12, '0')}`;
const pending = (minAgo = 10, over = {}, d = {}) => ({
  ...markReady(newLocalOrder({ key: key(), tenantId: 1, userId: 7, draft: draft(d), now: T0 - minAgo * 60_000, catalogGeneratedAtUtc: '2026-12-30T11:00:00Z', estimatedTotal: 34 }), T0 - minAgo * 60_000, 'NONE'),
  ...over,
});
const PAIR = generateKeyPair(random);
const DEVICE_ID = 'tel-0001';
/** Firma un pedido como lo hace offline/salesSign.ts (withSignature): la cadena de lo que viaja + la llave del teléfono. */
const sign = (o, pair = PAIR, at = T0) => {
  const signedAtUtc = new Date(at).toISOString();
  const canonical = canonicalFromPush(toPushOrder(o), { tenantId: o.tenantId, userId: o.userId }, signedAtUtc);
  return { ...o, sync: { ...(o.sync ?? {}), deviceSignature: { deviceId: DEVICE_ID, signedAtUtc, signature: signCanonical(canonical, pair.privateKey), revision: o.revision }, deviceRejected: null } };
};
const httpErr = (status, data) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

/**
 * Imita POST /sync/sales/orders del servidor con la llave del teléfono: en SUBMIT sin `auth`, cada pedido con `deviceSignature` se verifica con la llave
 * registrada (cadena canónica armada con lo que llegó) y se solicita; firma que no vale / llave revocada / sin registrar → NEEDS_ATTENTION con su código; sin
 * firma en un lote sin auth → confirmation_required (si ninguno trae firma, 400). En CHECK la firma se ignora.
 */
function fakeServer(opts = {}) {
  const calls = [];
  const requested = new Map();
  let seq = 430;
  const keys = opts.keys ?? { [DEVICE_ID]: { publicKey: PAIR.publicKey, revoked: false } };
  const problem = (code, message, actions) => ({ outcome: 'NEEDS_ATTENTION', problems: [{ code, message, actions }] });
  const push = async (tenantId, body) => {
    calls.push(JSON.parse(JSON.stringify(body)));
    if (opts.fail) throw opts.fail();
    const anySigned = body.orders.some((o) => o.deviceSignature);
    if (body.mode === 'SUBMIT' && !body.auth && !anySigned) throw httpErr(400, { title: 'Validación', errors: { authMethod: ['Indique cómo confirma el envío.'] } });
    if (body.mode === 'SUBMIT' && body.auth?.authMethod === 'PASSWORD' && body.auth.password !== 'bien') throw httpErr(400, { title: 'Validación', errors: { password: ['Contraseña incorrecta.'] } });
    const results = body.orders.map((o) => {
      const base = { clientOrderKey: o.clientOrderKey, revision: o.revision };
      const accept = () => {
        if (!requested.has(o.clientOrderKey)) requested.set(o.clientOrderKey, `OV-00${++seq}`);
        return { ...base, outcome: 'ACCEPTED', order: { publicId: `srv-${o.clientOrderKey}`, number: requested.get(o.clientOrderKey), status: 'REQUESTED', total: o.expectedTotal } };
      };
      if (requested.has(o.clientOrderKey)) return accept();   // reenviar uno ya solicitado no duplica
      if (body.mode === 'CHECK') return { ...base, outcome: 'CHECKED', order: { publicId: `srv-${o.clientOrderKey}`, number: 'OV-BORR', status: 'DRAFT', total: o.expectedTotal } };
      if (body.auth) return accept();
      const s = o.deviceSignature;
      if (!s) return { ...base, ...problem('confirmation_required', 'Confirme el envío de este pedido con su contraseña o su huella.', ['CONFIRM']) };
      const k = keys[s.deviceId];
      if (!k) return { ...base, ...problem('device_key_not_registered', 'Este teléfono no está registrado para firmar sus pedidos: regístrelo o confirme el pedido con su contraseña o su huella.', ['REGISTER_DEVICE', 'CONFIRM']) };
      if (k.revoked) return { ...base, ...problem('device_key_revoked', 'La llave de este teléfono ya no vale: regístrelo otra vez o confirme el pedido con su contraseña o su huella.', ['REGISTER_DEVICE', 'CONFIRM']) };
      const canonical = canonicalFromPush(o, { tenantId, userId: 7 }, s.signedAtUtc);
      if (!canonical || !verifyCanonical(canonical, s.signature, k.publicKey)) return { ...base, ...problem('device_signature_invalid', 'La firma del teléfono no corresponde a este pedido: confírmelo con su contraseña o su huella.', ['CONFIRM']) };
      if (opts.stockShort) return { ...base, outcome: 'NEEDS_ATTENTION', order: { publicId: `srv-${o.clientOrderKey}`, number: 'OV-BORR', status: 'DRAFT' }, problems: [{ code: 'insufficient_stock', message: 'No alcanza.', productPublicId: P1, ordered: 2, available: 1 }] };
      return accept();
    });
    return { serverTimeUtc: new Date(T0).toISOString(), results };
  };
  return { push, calls, requested };
}
/** El teléfono: los pedidos guardados y el motor con el servidor simulado. */
function phone(orders, server) {
  const store = new Map(orders.map((o) => [o.key, o]));
  const deps = { now: () => T0 + 60_000, sleep: async () => undefined, push: server.push, save: async (o) => void store.set(o.key, o), toPush: toPushOrder };
  const run = (trigger, auth = null) => runTenantSync(deps, { tenantId: 1, orders: [...store.values()], trigger, auth });
  return { store, run, get: (k) => store.get(k) };
}

// ================================================================ 1) cadena canónica
await test('cadena canónica: formato exacto de los dos vectores del contrato', () => {
  assert.equal(canonicalOrderString(VECTOR_1.input), VECTOR_1.canonical, 'UUID en mayúsculas → minúsculas; 12 → 12.000; sin por confirmar → 0.000');
  assert.equal(canonicalOrderString(VECTOR_2.input), VECTOR_2.canonical, '7.5 → 7.500; por confirmar 2 → 2.000; null → 0.000; las líneas en el orden del pedido');
  assert.equal(VECTOR_1.canonical.split('\n')[0], CANONICAL_HEADER);
  assert.ok(!VECTOR_1.canonical.endsWith('\n'), 'sin salto final');
  assert.ok(/^[\x20-\x7e\n]+$/.test(canonicalOrderString(VECTOR_2.input)), 'todo ASCII');
});
await test('cadena canónica: decimales, orden y minúsculas', () => {
  assert.equal(canonicalQuantity(12), '12.000');
  assert.equal(canonicalQuantity(7.5), '7.500');
  assert.equal(canonicalQuantity(0.125), '0.125');
  assert.equal(canonicalQuantity(1234567.1), '1234567.100', 'sin separador de miles');
  assert.equal(canonicalQuantity(0), '0.000');
  assert.equal(canonicalQuantity(-1), null);
  assert.equal(canonicalQuantity(NaN), null);
  assert.equal(canonicalQuantity(undefined), null);
  assert.equal(canonicalUuid(' 3F2B8C1E-5D4A-4E6F-9A7B-0C1D2E3F4A5B '), '3f2b8c1e-5d4a-4e6f-9a7b-0c1d2e3f4a5b');
  assert.equal(canonicalUuid('3f2b8c1e5d4a4e6f9a7b0c1d2e3f4a5b'), null, 'sin guiones no vale');
  assert.equal(canonicalUuid(null), null);
  // el orden de las líneas es el del pedido (no se ordenan)
  const swapped = canonicalOrderString({ ...VECTOR_2.input, lines: [...VECTOR_2.input.lines].reverse() });
  assert.notEqual(swapped, VECTOR_2.canonical);
  assert.ok(swapped.indexOf('line:6ec0bd7f') < swapped.indexOf('line:1b9d6bcd'));
  // el mismo producto dos veces: una línea por cada una
  const twice = canonicalOrderString({ ...VECTOR_1.input, lines: [VECTOR_1.input.lines[0], VECTOR_1.input.lines[0]] });
  assert.equal(twice.split('\n').filter((l) => l.startsWith('line:')).length, 2);
});
await test('cadena canónica: lo que no se puede firmar da null', () => {
  const v = VECTOR_1.input;
  assert.equal(canonicalOrderString({ ...v, clientPublicId: '' }), null, 'sin cliente');
  assert.equal(canonicalOrderString({ ...v, lines: [] }), null, 'sin líneas');
  assert.equal(canonicalOrderString({ ...v, lines: [{ productPublicId: 'x', quantity: 1 }] }), null, 'producto sin UUID');
  assert.equal(canonicalOrderString({ ...v, lines: [{ productPublicId: v.lines[0].productPublicId, quantity: NaN }] }), null);
  assert.equal(canonicalOrderString({ ...v, revision: 0 }), null);
  assert.equal(canonicalOrderString({ ...v, tenantId: 1.5 }), null);
  assert.equal(canonicalOrderString({ ...v, signedAtUtc: '2026-12-30T15:04:05Z' }), null, 'sin milisegundos no es toISOString()');
  assert.equal(canonicalOrderString({ ...v, signedAtUtc: '2026-12-30T11:04:05.123-04:00' }), null, 'tiene que ser UTC con Z');
  assert.equal(isSignedAt(new Date().toISOString()), true);
  assert.equal(isSignedAt('2026-13-40T99:99:99.000Z'), false);
});
await test('cadena canónica: se arma con lo MISMO que viaja (toPushOrder)', () => {
  const o = pending();
  const p = toPushOrder(o);
  const c = canonicalFromPush(p, { tenantId: o.tenantId, userId: o.userId }, '2026-12-30T14:00:00.000Z');
  assert.equal(c, [
    'TEIKEM-SALES-ORDER-V1', 'tenant:1', 'user:7', `order:${o.key}`, 'revision:1', `client:${CLIENT}`, `line:${P1}:2.000:0.000`, `line:${P2}:4.500:1.000`, 'signedAt:2026-12-30T14:00:00.000Z',
  ].join('\n'), 'la coma decimal del teléfono viaja como 4.5 y lo por confirmar como 1');
  // una cantidad que no se pudo leer no se firma
  const bad = pending(10, {}, {});
  bad.draft.wizard.cart[0].quantity = 'abc';
  assert.equal(canonicalFromPush(toPushOrder(bad), { tenantId: 1, userId: 7 }, '2026-12-30T14:00:00.000Z'), null);
});

// ================================================================ 2) criptografía
await test('VECTORES DEL CONTRATO: la firma dada se verifica con la llave pública dada sobre la cadena que arma la app', () => {
  for (const v of [VECTOR_1, VECTOR_2]) {
    const canonical = canonicalOrderString(v.input);
    assert.equal(canonical, v.canonical);
    assert.equal(verifyCanonical(canonical, v.signature, SERVER_PUBLIC_KEY), true, 'vector del servidor');
    // y node:crypto (OpenSSL) dice lo mismo: P-256 + SHA-256, firma IEEE P1363
    const pub = createPublicKey({ key: Buffer.from(SERVER_PUBLIC_KEY, 'base64'), format: 'der', type: 'spki' });
    assert.equal(createVerify('SHA256').update(canonical, 'utf8').verify({ key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(v.signature, 'base64')), true);
    // cualquier cambio en la cadena invalida la firma
    assert.equal(verifyCanonical(canonical.replace('revision:', 'revision:1'), v.signature, SERVER_PUBLIC_KEY), false);
    assert.equal(verifyCanonical(`${canonical}\n`, v.signature, SERVER_PUBLIC_KEY), false, 'con salto final no vale');
    assert.equal(verifyCanonical(canonical.replace(/12\.000|7\.500/, '13.000'), v.signature, SERVER_PUBLIC_KEY), false);
  }
  assert.equal(verifyCanonical(VECTOR_1.canonical, VECTOR_2.signature, SERVER_PUBLIC_KEY), false, 'la firma de otro pedido no vale');
});
await test('firmar y verificar ida y vuelta (y contra node:crypto, como el servidor)', () => {
  const pair = generateKeyPair(random);
  const sig = signCanonical(VECTOR_2.canonical, pair.privateKey);
  assert.equal(fromBase64(sig).length, 64, 'P1363: r ‖ s, 64 bytes (no DER)');
  assert.ok(/^[A-Za-z0-9+/]{86}==$/.test(sig), 'base64 estándar');
  assert.equal(verifyCanonical(VECTOR_2.canonical, sig, pair.publicKey), true);
  assert.equal(verifyCanonical(VECTOR_1.canonical, sig, pair.publicKey), false);
  assert.equal(verifyCanonical(VECTOR_2.canonical, sig, generateKeyPair(random).publicKey), false, 'otra llave no la verifica');
  assert.equal(signCanonical(VECTOR_2.canonical, pair.privateKey), sig, 'determinista (RFC 6979): firmar no necesita aleatorios');
  // el servidor (.NET) importa el SPKI y verifica P1363: lo mismo que hace OpenSSL aquí
  const pub = createPublicKey({ key: Buffer.from(pair.publicKey, 'base64'), format: 'der', type: 'spki' });
  assert.equal(pub.asymmetricKeyType, 'ec');
  assert.equal(pub.asymmetricKeyDetails.namedCurve, 'prime256v1');
  assert.equal(createVerify('SHA256').update(VECTOR_2.canonical, 'utf8').verify({ key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64')), true);
  // y al revés: una firma de OpenSSL se verifica con la implementación de la app
  const node = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spki = node.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const nodeSig = createSign('SHA256').update(VECTOR_1.canonical, 'utf8').sign({ key: node.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
  assert.equal(verifyCanonical(VECTOR_1.canonical, nodeSig, spki), true);
  // una firma en DER (ASN.1) no vale
  const der = createSign('SHA256').update(VECTOR_1.canonical, 'utf8').sign(node.privateKey).toString('base64');
  assert.equal(verifyCanonical(VECTOR_1.canonical, der, spki), false);
  assert.equal(signCanonical('x', 'no-es-base64!'), null);
  assert.equal(verifyCanonical('x', 'AAAA', pair.publicKey), false);
});
await test('la llave pública va en SPKI base64 de P-256 (prefijo fijo + punto sin comprimir)', () => {
  const pair = generateKeyPair(random);
  const der = fromBase64(pair.publicKey);
  assert.equal(der.length, P256_SPKI_LENGTH);
  assert.equal(Buffer.from(der.slice(0, 27)).toString('hex'), `${P256_SPKI_PREFIX_HEX}04`, 'igual que P256SpkiPrefix del servidor');
  assert.equal(P256_SPKI_PREFIX_HEX.toUpperCase() + '04', '3059301306072A8648CE3D020106082A8648CE3D03010703420004');
  assert.equal(fromBase64(pair.privateKey).length, 32);
  assert.equal(publicKeySpki(fromBase64(pair.privateKey)), pair.publicKey);
  assert.ok(pointFromSpki(SERVER_PUBLIC_KEY));
  assert.equal(pointFromSpki(pair.publicKey.replace(/^MFkw/, 'MFkx')), null);
  assert.equal(pointFromSpki('AAAA'), null);
  assert.notEqual(generateKeyPair(random).privateKey, pair.privateKey);
  // aleatorios que no sirven (todo ceros) se rechazan: nunca sale una llave débil
  assert.throws(() => generateKeyPair(() => new Uint8Array(32)));
  let calls = 0;
  const flaky = generateKeyPair((n) => (++calls === 1 ? new Uint8Array(32) : random(n)));
  assert.equal(calls, 2);
  assert.equal(fromBase64(flaky.publicKey).length, 91);
});
await test('base64 y UTF-8 propios (sin Buffer ni atob) iguales a los de node', () => {
  for (const n of [0, 1, 2, 3, 4, 31, 32, 64, 91]) {
    const b = random(n);
    assert.equal(toBase64(b), Buffer.from(b).toString('base64'));
    assert.deepEqual([...fromBase64(toBase64(b))], [...b]);
  }
  assert.equal(fromBase64('abc'), null);
  assert.equal(fromBase64('ab*='), null);
  assert.deepEqual([...utf8('añ€😀')], [...Buffer.from('añ€😀', 'utf8')]);
});

// ================================================================ 3) PIN
await test('PIN: de 4 a 6 dígitos y escrito igual las dos veces', () => {
  assert.equal(pinError('1234', '1234'), null);
  assert.equal(pinError('123456', '123456'), null);
  assert.equal(pinError('123', '123'), 'LENGTH');
  assert.equal(pinError('1234567', '1234567'), 'LENGTH');
  assert.equal(pinError('', ''), 'LENGTH');
  assert.equal(pinError('12a4', '12a4'), 'DIGITS');
  assert.equal(pinError('1234', '1235'), 'MISMATCH');
  assert.equal(pinError('1234', ''), 'MISMATCH');
});
await test('PIN: se guarda un derivado lento con sal, nunca el PIN', async () => {
  const rec = await hashPin('4821', random, 2000);
  assert.equal(fromBase64(rec.salt).length, 16);
  assert.equal(fromBase64(rec.hash).length, 32);
  assert.ok(!JSON.stringify(rec).includes('4821'), 'el PIN no aparece en lo guardado');
  assert.equal(await checkPin('4821', rec), true);
  assert.equal(await checkPin('4822', rec), false);
  assert.equal(await checkPin('', rec), false);
  const again = await hashPin('4821', random, 2000);
  assert.notEqual(again.hash, rec.hash, 'la sal cambia el derivado');
  assert.equal(await checkPin('4821', { ...rec, salt: 'xx' }), false);
  assert.ok(PIN_ITERATIONS >= 10_000, 'lento');
  assert.equal((await hashPin('0000', random)).iterations, PIN_ITERATIONS);
});
await test('PIN: 5 intentos fallidos seguidos borran la llave; uno correcto reinicia la cuenta', () => {
  assert.equal(MAX_PIN_ATTEMPTS, 5);
  let failed = 0;
  const steps = [];
  for (let i = 0; i < 5; i++) {
    const r = afterPinAttempt(failed, false);
    failed = r.failed;
    steps.push([r.failed, r.left, r.wipe]);
  }
  assert.deepEqual(steps, [[1, 4, false], [2, 3, false], [3, 2, false], [4, 1, false], [5, 0, true]]);
  assert.deepEqual(afterPinAttempt(4, true), { failed: 0, left: 5, wipe: false }, 'correcto: vuelve a cero');
  assert.deepEqual(afterPinAttempt(0, false), { failed: 1, left: 4, wipe: false });
  assert.equal(afterPinAttempt(7, false).wipe, true);
});

// ================================================================ 4) qué pedir al guardar, el registro y la oferta
await test('al guardar: registrado con huella o PIN se firma; sin registrar, como antes', () => {
  assert.equal(saveSignPlan({ registered: true, protection: 'BIOMETRIC', biometricAvailable: true }), 'SIGN_BIOMETRIC');
  assert.equal(saveSignPlan({ registered: true, protection: 'PIN', biometricAvailable: false }), 'SIGN_PIN');
  assert.equal(saveSignPlan({ registered: true, protection: 'PIN', biometricAvailable: true }), 'SIGN_PIN', 'registrado con PIN: el PIN aunque después pusiera huella');
  assert.equal(saveSignPlan({ registered: true, protection: 'BIOMETRIC', biometricAvailable: false }), 'UNAVAILABLE', 'quitó la huella del teléfono: no se puede firmar');
  assert.equal(saveSignPlan({ registered: false, protection: null, biometricAvailable: true }), 'LEGACY_BIOMETRIC');
  assert.equal(saveSignPlan({ registered: false, protection: null, biometricAvailable: false }), 'LEGACY_NONE');
  assert.equal(protectionFor(true), 'BIOMETRIC');
  assert.equal(protectionFor(false), 'PIN', 'sin huella ni bloqueo: el PIN de la app');
});
await test('registro por persona y por compañía; modo de registro', () => {
  const status = { userId: 7, deviceId: 'd', deviceName: 'Tel', protection: 'PIN', createdAtUtc: '2026-12-30T12:00:00.000Z', tenants: { 1: { publicId: 'k1', createdAtUtc: 'x' } } };
  assert.equal(isRegisteredFor(status, 7, 1), true);
  assert.equal(isRegisteredFor(status, 7, 2), false, 'otra compañía');
  assert.equal(isRegisteredFor(status, 8, 1), false, 'otra persona en el mismo teléfono');
  assert.equal(isRegisteredFor(null, 7, 1), false);
  assert.deepEqual(missingTenants(status, 7, [1, 2]), [2]);
  assert.deepEqual(missingTenants(status, 8, [1, 2]), [1, 2]);
  assert.deepEqual(missingTenants(null, 7, [1]), [1]);
  assert.equal(registerMode(status, 7), 'ADD', 'solo faltan compañías: la misma llave, solo la contraseña');
  assert.equal(registerMode(status, 8), 'NEW');
  assert.equal(registerMode({ ...status, stale: true }, 7), 'NEW', 'el servidor revocó la llave: una nueva');
  assert.equal(registerMode({ ...status, tenants: {} }, 7), 'NEW');
  assert.equal(registerMode(null, 7), 'NEW');
  assert.equal(deviceNameFor('  Galaxy de Ana ', 'SM-A15', 'Teléfono'), 'Galaxy de Ana');
  assert.equal(deviceNameFor(null, 'SM-A15', 'Teléfono'), 'SM-A15');
  assert.equal(deviceNameFor(null, null, 'Teléfono'), 'Teléfono');
  assert.equal(deviceNameFor('x'.repeat(150), null, 'T').length, 100, 'tope del servidor');
});
await test('la oferta después de entrar: con señal, si falta registrar, y no antes de 7 días tras «Ahora no»', () => {
  const now = T0;
  const base = { online: true, userId: 7, missing: 1, askedRaw: null, now };
  assert.equal(shouldOfferDevice(base), true);
  assert.equal(shouldOfferDevice({ ...base, online: false }), false, 'registrar necesita señal');
  assert.equal(shouldOfferDevice({ ...base, missing: 0 }), false, 'ya registrado (o no toma pedidos sin conexión)');
  assert.equal(shouldOfferDevice({ ...base, userId: null }), false);
  assert.equal(shouldOfferDevice({ ...base, askedRaw: offerAskedValue(7, now - 86_400_000) }), false, 'se preguntó ayer');
  assert.equal(shouldOfferDevice({ ...base, askedRaw: offerAskedValue(7, now - DEVICE_OFFER_EVERY_DAYS * 86_400_000) }), true);
  assert.equal(shouldOfferDevice({ ...base, askedRaw: offerAskedValue(8, now - 1000) }), true, 'se le preguntó a otra persona');
  assert.equal(shouldOfferDevice({ ...base, askedRaw: 'basura' }), true);
});

// ================================================================ 5) la cola automática
await test('la firma vale para UNA revisión: al editar el pedido se borra y hay que firmar otra vez', () => {
  const o = sign(pending());
  assert.ok(validSignature(o));
  assert.ok(signatureOf(o));
  assert.equal(needsSignature(o), false);
  assert.deepEqual(Object.keys(toPushSignature(validSignature(o))).sort(), ['deviceId', 'signature', 'signedAtUtc'], 'lo que viaja: sin la revisión local');
  // guardar sin cambios: la firma sigue
  const same = reviseLocalOrder(o, o.draft, T0 + 1000, 34, null);
  assert.ok(validSignature(same));
  // editar (otra cantidad): la revisión sube y la firma se borra
  const d2 = draft({}, { cart: [line(P1, 'PRB-1', 7, '3')] });
  const edited = reviseLocalOrder(o, d2, T0 + 2000, 21, null);
  assert.equal(edited.revision, 2);
  assert.equal(edited.sync.deviceSignature, null);
  assert.equal(validSignature(edited), null);
  assert.equal(needsSignature(edited), true, 'se vuelve a pedir al guardar');
  // aunque quedara una firma vieja pegada, no vale para otra revisión
  assert.equal(validSignature({ ...o, revision: 2 }), null);
  assert.equal(signatureOf({ ...o, revision: 2 }), null);
  // se guarda y se lee del teléfono tal cual (columna sync_json)
  const back = rowToLocalOrder(localOrderToRow(o));
  assert.deepEqual(back.sync.deviceSignature, o.sync.deviceSignature);
  // un borrador a medias o uno que requiere atención no se firma
  assert.equal(needsSignature({ ...pending(), state: 'LOCAL_DRAFT' }), false);
  assert.equal(needsSignature({ ...pending(), state: 'NEEDS_ATTENTION' }), false);
  assert.equal(needsSignature({ ...pending(), state: 'NEEDS_CONFIRM' }), true);
  assert.equal(needsSignature({ ...pending(), sync: { discardRequested: true } }), false);
});
await test('qué se manda: firmados en SUBMIT sin confirmación; los demás en CHECK; con confirmación, todos juntos', () => {
  const a = sign(pending(30));
  const b = pending(20);
  const c = sign({ ...pending(10), state: 'NEEDS_CONFIRM', lastSentRevision: 1 });
  const draftOnly = { ...pending(5), state: 'LOCAL_DRAFT' };
  const auto = selectWork([a, b, c, draftOnly], { trigger: 'auto', now: T0, canSubmit: false });
  assert.deepEqual(auto.signed.map((w) => w.order.key), [a.key, c.key], 'firmados, en el orden en que se tomaron');
  assert.deepEqual(auto.check.map((w) => w.order.key), [b.key], 'sin firma: CHECK como siempre');
  assert.equal(auto.submit.length, 0);
  const manual = selectWork([a, b, c], { trigger: 'manual', now: T0, canSubmit: true });
  assert.equal(manual.submit.length, 3, 'con la confirmación van todos con ella');
  assert.equal(manual.signed.length, 0);
  // un firmado que espera su backoff no sale en automático
  const waiting = { ...a, sync: { ...a.sync, nextAttemptAt: T0 + 60_000 } };
  assert.equal(selectWork([waiting], { trigger: 'auto', now: T0, canSubmit: false }).signed.length, 0);
  assert.equal(selectWork([waiting], { trigger: 'manual', now: T0, canSubmit: false }).signed.length, 1);
  const counts = syncCounts([a, b, c, draftOnly]);
  assert.equal(counts.ready, 3);
  assert.equal(counts.readySigned, 2);
  assert.equal(counts.readyUnsigned, 1, '«Sincronizar» solo pide confirmación si hay alguno sin firmar');
  assert.equal(counts.readyUnsignedTotal, 34);
});
await test('subida automática: los firmados se solicitan SOLOS (sin auth) y salen de pendientes', async () => {
  const a = sign(pending(30));
  const b = sign(pending(20));
  const plain = pending(10);
  const server = fakeServer();
  const ph = phone([a, b, plain], server);
  const r = await ph.run('auto');
  assert.equal(r.error, null);
  assert.equal(r.sent, 2);
  assert.equal(r.confirm, 1, 'el que no estaba firmado queda «Falta confirmar» (CHECK), como siempre');
  assert.deepEqual(r.signedSent.map((s) => s.key), [a.key, b.key], 'para el aviso «Pedido … enviado»');
  assert.ok(r.signedSent[0].number.startsWith('OV-'));
  assert.equal(ph.get(a.key).state, 'SENT');
  assert.equal(ph.get(a.key).sync.deviceSignature, null, 'ya solicitado: la firma no hace falta');
  assert.equal(ph.get(plain.key).state, 'NEEDS_CONFIRM');
  const submit = server.calls.find((c) => c.mode === 'SUBMIT');
  assert.equal(submit.auth, undefined, 'sin confirmación: la firma del teléfono basta');
  assert.equal(submit.orders.length, 2);
  for (const o of submit.orders) {
    assert.deepEqual(Object.keys(o.deviceSignature).sort(), ['deviceId', 'signature', 'signedAtUtc']);
    assert.equal(o.deviceSignature.deviceId, DEVICE_ID);
    assert.equal(o.localConfirmation, 'NONE');
  }
  const check = server.calls.find((c) => c.mode === 'CHECK');
  assert.equal(check.orders.length, 1);
  assert.equal(check.orders[0].deviceSignature, undefined);
  // otra sincronización: nada más que mandar (no se repite)
  const before = server.calls.length;
  const again = await ph.run('auto');
  assert.equal(again.pushed, 0);
  assert.equal(server.calls.length, before);
});
await test('un envío firmado que no llega (sin señal) se reintenta tal cual y no duplica', async () => {
  const a = sign(pending(30));
  let fail = true;
  const good = fakeServer();
  const server = { calls: good.calls, push: async (t, body) => { if (fail) throw Object.assign(new Error('Network Error'), { response: undefined }); return good.push(t, body); } };
  const ph = phone([a], server);
  const r1 = await ph.run('auto');
  assert.equal(r1.error.kind, 'NETWORK');
  assert.equal(ph.get(a.key).state, 'PENDING');
  assert.ok(signatureOf(ph.get(a.key)), 'la firma se conserva: no caduca');
  fail = false;
  const r2 = await ph.run('manual');   // «Sincronizar» sin confirmación: los firmados van con su firma
  assert.equal(r2.sent, 1);
  assert.equal(ph.get(a.key).state, 'SENT');
  assert.equal(good.requested.size, 1);
});
await test('firma que no corresponde: queda «Falta confirmar» con el mensaje, sin la firma, y se envía con la confirmación', async () => {
  const other = generateKeyPair(random);
  const a = sign(pending(30), other);   // firmado con una llave que el servidor no tiene para ese teléfono
  const ok = sign(pending(20));
  const server = fakeServer();
  const ph = phone([a, ok], server);
  const r = await ph.run('auto');
  assert.equal(r.sent, 1, 'el bueno sale aunque el otro falle');
  assert.equal(r.deviceKeyGone, undefined, 'firma inválida no es llave revocada');
  const left = ph.get(a.key);
  assert.equal(left.state, 'NEEDS_CONFIRM');
  assert.equal(left.sync.deviceRejected, 'device_signature_invalid');
  assert.equal(left.sync.deviceSignature, null, 'no se vuelve a mandar esa firma');
  assert.equal(left.problems[0].message, 'La firma del teléfono no corresponde a este pedido: confírmelo con su contraseña o su huella.');
  assert.deepEqual(left.problems[0].actions, ['CONFIRM']);
  assert.equal(isReady(left), true, 'listo para «Sincronizar» con la confirmación de siempre');
  assert.equal(needsSignature(left), true, 'o para firmarlo otra vez');
  // la sincronización automática ya no lo manda (no hay bucle)
  const n = server.calls.length;
  await ph.run('auto');
  assert.equal(server.calls.length, n);
  // con la contraseña: sin deviceSignature y con auth
  const r2 = await ph.run('manual', { authMethod: 'PASSWORD', password: 'bien' });
  assert.equal(r2.sent, 1);
  const last = server.calls.at(-1);
  assert.equal(last.auth.authMethod, 'PASSWORD');
  assert.equal(last.orders[0].deviceSignature, undefined);
  assert.equal(ph.get(a.key).state, 'SENT');
  assert.equal(ph.get(a.key).sync.deviceRejected, null);
});
await test('llave revocada o teléfono sin registrar: el motivo, las acciones y el aviso para dejar de firmar', async () => {
  for (const [keys, code] of [[{ [DEVICE_ID]: { publicKey: PAIR.publicKey, revoked: true } }, 'device_key_revoked'], [{}, 'device_key_not_registered']]) {
    const a = sign(pending(30));
    const ph = phone([a], fakeServer({ keys }));
    const r = await ph.run('auto');
    assert.equal(r.deviceKeyGone, true, 'el teléfono deja de firmar en esa compañía');
    const left = ph.get(a.key);
    assert.equal(left.state, 'NEEDS_CONFIRM');
    assert.equal(left.sync.deviceRejected, code);
    assert.deepEqual(left.problems[0].actions, ['REGISTER_DEVICE', 'CONFIRM']);
    assert.equal(isKeyGone(code), true);
  }
  assert.equal(isKeyGone('device_signature_invalid'), false);
  // sin `actions` del servidor, las del teléfono son las mismas
  assert.deepEqual(defaultActions('device_key_revoked'), ['REGISTER_DEVICE', 'CONFIRM']);
  assert.deepEqual(defaultActions('device_key_not_registered'), ['REGISTER_DEVICE', 'CONFIRM']);
  assert.deepEqual(defaultActions('device_signature_invalid'), ['CONFIRM']);
  assert.deepEqual(defaultActions('confirmation_required'), ['CONFIRM']);
  for (const c of DEVICE_PROBLEMS) {
    assert.equal(problemKey(c), c, 'cada código tiene su título y su sugerencia');
    assert.equal(isDeviceProblem(c), true);
    assert.equal(isDeviceProblemCode(c), true);
  }
  assert.equal(isDeviceProblem('insufficient_stock'), false);
});
await test('confirmation_required y firmar otra vez tras registrar: vuelve a subir solo', async () => {
  const o = pending(30);
  const merged = mergeResult(markSending(sign(o)), { clientOrderKey: o.key, revision: 1, outcome: 'NEEDS_ATTENTION', problems: [{ code: 'confirmation_required', message: 'Confirme el envío de este pedido con su contraseña o su huella.', actions: ['CONFIRM'] }] }, T0);
  assert.equal(merged.state, 'NEEDS_CONFIRM');
  assert.equal(merged.sync.deviceRejected, 'confirmation_required');
  // las acciones de corregir el pedido no aplican a estos motivos (la pantalla ofrece «Confirmar y enviar» / «Registrar este teléfono»)
  assert.deepEqual(resolveActions({ ...merged, state: 'NEEDS_ATTENTION' }, { canOverrideCredit: true, canOverrideOverdue: true }), []);
  // el vendedor registra el teléfono y firma de nuevo (signLocalOrders): los motivos de la firma se quitan y sube solo
  const resigned = sign({ ...merged, problems: merged.problems.filter((p) => !isDeviceProblemCode(p.code)) });
  const server = fakeServer();
  const ph = phone([resigned], server);
  const r = await ph.run('auto');
  assert.equal(r.sent, 1);
  assert.equal(server.calls.at(-1).auth, undefined);
});
await test('los demás motivos siguen como antes: un firmado sin inventario queda «Requiere atención» con sus acciones', async () => {
  const a = sign(pending(30));
  const ph = phone([a], fakeServer({ stockShort: true }));
  const r = await ph.run('auto');
  assert.equal(r.attention, 1);
  const left = ph.get(a.key);
  assert.equal(left.state, 'NEEDS_ATTENTION');
  assert.equal(left.sync.deviceRejected ?? null, null);
  assert.ok(signatureOf(left), 'la firma sigue: «Reintentar» (sin cambiar el pedido) vuelve a subir solo');
  const kinds = resolveActions(left, { canOverrideCredit: false, canOverrideOverdue: false }).map((x) => x.kind);
  assert.ok(kinds.includes('SET_QUANTITY') && kinds.includes('BACKORDER') && kinds.includes('RETRY'));
  // firma rechazada junto con otro motivo: requiere atención (no «Falta confirmar») y la firma se borra
  const mixed = mergeResult(markSending(a), { clientOrderKey: a.key, revision: 1, outcome: 'NEEDS_ATTENTION', problems: [{ code: 'device_signature_invalid', message: 'x' }, { code: 'client_inactive', message: 'y' }] }, T0);
  assert.equal(mixed.state, 'NEEDS_ATTENTION');
  assert.equal(mixed.sync.deviceSignature, null);
});
await test('segundo plano y avisos: un firmado tiene trabajo aunque ya esté revisado; la firma rechazada avisa una vez', () => {
  const checked = { ...pending(30), state: 'NEEDS_CONFIRM', lastSentRevision: 1 };
  assert.equal(backgroundWorkCount([checked]), 0, 'sin firma: espera la confirmación del vendedor');
  assert.equal(backgroundWorkCount([sign(checked)]), 1, 'firmado: la tarea en segundo plano lo solicita');
  assert.equal(backgroundWorkCount([sign(pending(5))]), 1);
  const rejected = { ...checked, problems: [{ code: 'device_key_revoked', message: 'm' }], sync: { deviceRejected: 'device_key_revoked', deviceSignature: null } };
  assert.equal(reminderCount([rejected]), 1, 'cuenta para el recordatorio «pedidos sin enviar»');
  const d = attentionDecision({ orders: [rejected, checked], notified: [], suppress: false });
  assert.deepEqual(d.notify.map((o) => o.key), [rejected.key], 'el vendedor creía que subía solo: se le avisa');
  const d2 = attentionDecision({ orders: [rejected], notified: d.remember, suppress: false });
  assert.equal(d2.notify.length, 0, 'una sola vez por pedido y revisión');
});
await test('sin teléfono registrado todo sigue como antes del cambio', async () => {
  const a = pending(30);
  const b = pending(20);
  const server = fakeServer();
  const ph = phone([a, b], server);
  const r = await ph.run('auto');
  assert.equal(r.confirm, 2);
  assert.equal(r.signedSent, undefined);
  assert.ok(server.calls.every((c) => c.mode === 'CHECK'));
  const r2 = await ph.run('manual', { authMethod: 'BIOMETRIC' });
  assert.equal(r2.sent, 2);
});

// ================================================================ 6) orden de otro vendedor: el mensaje del servidor
await test('403 sales_edit_others_forbidden / edit_signature_required y 404 al editar: se muestra el mensaje del servidor', () => {
  const cases = [
    [403, { title: 'Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.', code: 'sales_edit_others_forbidden' }],
    [403, { title: 'Firme con su contraseña para editar la orden de otro vendedor.', code: 'edit_signature_required' }],
    [404, { title: 'Orden de venta no encontrada.' }],
  ];
  for (const [status, data] of cases) {
    const api = toApiError(httpErr(status, data));
    assert.equal(api.network, false);
    assert.equal(api.status, status);
    assert.equal(errorMessage(api), data.title, 'el texto exacto del servidor');
    assert.equal(paymentProblem(api), null, 'no se confunde con el 403 de la forma de pago (no manda al paso Cliente)');
  }
  assert.equal(toApiError(httpErr(403, cases[0][1])).code, 'sales_edit_others_forbidden');
  // una respuesta rara (sin cuerpo) no rompe: sin mensaje, la pantalla pone su texto general
  assert.equal(errorMessage(toApiError(httpErr(403, null))), null);
  assert.equal(errorMessage(toApiError(httpErr(404, 'no-json'))), null);
});

// ================================================================ 7) componentes: contraseña y PIN con el ojito, textos con t()
await test('las pantallas de la llave usan PasswordInput para la contraseña y el PIN, y nunca guardan la contraseña', () => {
  const src = readFileSync(new URL('../src/components/sales/DeviceKey.tsx', import.meta.url), 'utf8');
  assert.ok(!/secureTextEntry/.test(src), 'nada de secureTextEntry suelto');
  assert.ok(!/<TextInput\b/.test(src), 'nada de TextInput suelto para la contraseña o el PIN');
  assert.equal((src.match(/<PasswordInput\b/g) ?? []).length, 4, 'contraseña, PIN nuevo, repetir PIN y PIN para firmar');
  for (const id of ['device-password', 'device-pin', 'device-pin-repeat', 'device-pin-entry']) assert.ok(src.includes(`testID="${id}"`), id);
  assert.equal((src.match(/keyboardType="number-pad"\s+maxLength=\{PIN_MAX\}/g) ?? []).length, 3, 'los tres campos de PIN: teclado numérico y tope de 6');
  const service = readFileSync(new URL('../src/services/deviceKey.ts', import.meta.url), 'utf8');
  const stored = service.slice(service.indexOf('interface StoredKey'), service.indexOf('interface PendingRevoke'));
  assert.ok(!/password/i.test(stored), 'lo guardado en el teléfono no tiene la contraseña');
  assert.ok(/pin\?: PinRecord/.test(stored), 'del PIN, solo el derivado');
  assert.ok(service.includes('WHEN_UNLOCKED_THIS_DEVICE_ONLY'), 'almacén seguro: solo este teléfono');
  // la pantalla de guardar firma con la llave y «Pendientes» y Perfil tienen sus apartados
  const order = readFileSync(new URL('../src/app/(auth)/NewSalesOrder/index.tsx', import.meta.url), 'utf8');
  assert.ok(order.includes('signer.unlock(tenantId') && order.includes('signLocalOrders([rec.key], unlocked.signer)'));
  assert.ok(readFileSync(new URL('../src/app/(auth)/(tabs)/profile.tsx', import.meta.url), 'utf8').includes('<DevicePanel />'));
  const es = JSON.parse(readFileSync(new URL('../src/lang/es.json', import.meta.url), 'utf8')).translation;
  for (const c of DEVICE_PROBLEMS) assert.ok(es.SALES_SYNC.PROBLEM[c] && es.SALES_SYNC.HINT[c], `texto de ${c}`);
  for (const k of ['ERROR_LENGTH', 'ERROR_DIGITS', 'ERROR_MISMATCH']) assert.ok(es.DEVICE_KEY.PIN[k]);
  assert.equal(es.DEVICE_KEY.PANEL.TITLE, 'Este teléfono');
});

console.log(`test-device-key: ok (${count} casos)`);
