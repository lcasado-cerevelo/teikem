// Prueba del MOTOR DE SUBIDA y de la RESOLUCIÓN de los pedidos de venta tomados sin conexión (Lote 268). Uso: npm run test:salessync (Node 22+).
// Con un servidor SIMULADO (fakeServer) que imita POST /api/v1/sync/sales/orders del Lote 266: clave + revisión (crear, repetir, revisión nueva, vieja), CHECK
// sin solicitar, SUBMIT con la confirmación una vez por envío, faltante, descarte. Casos: éxito, respuesta parcial, red caída a medias (la respuesta se pierde y
// el reintento no duplica), 4xx de un pedido que no detiene a los demás, envío duplicado, revisión nueva, confirmación única para 25 pedidos (lotes de 20 + 5),
// contraseña equivocada y verificación vencida, envío demasiado grande, backoff; más qué se manda, el resultado por pedido, los errores, las acciones de cada
// motivo y su aplicación, los contadores y las secciones de «Pendientes de enviar».
process.env.TZ = 'America/Puerto_Rico';
import assert from 'node:assert/strict';
import {
  applyResolution, backoffMs, canEditLocally, chunk, stepForCode, clampCaptured, classifyPushError, defaultActions, displayState, effectiveState, isInfoProblem, isReady, markSending,
  MAX_ORDERS_PER_PUSH, mergeResult, pendingSections, problemKey, prunable, resolveActions, resolvedDraft, revertSending, runTenantSync, selectWork, serverOffset,
  stepForField, syncCounts, toLocalProblem, unsentHint, wasAttempted, IN_RUN_RETRY_DELAYS_MS, REFRESH_AWAITING_MINUTES,
} from '../src/utils/salesSyncRules.ts';
import { estimateTotals, isUnsent, markReady, newLocalOrder, reviseLocalOrder, toPushOrder, unsentCount } from '../src/utils/offlineSalesRules.ts';
import { localOrderToRow, rowToLocalOrder } from '../src/offline/salesSchema.ts';
import { emptyWizard } from '../src/utils/salesOrderRules.ts';

const T0 = Date.parse('2026-12-10T14:00:00Z');
const CLIENT = '00000000-0000-4000-8000-000000000011';
const P1 = '00000000-0000-4000-8000-000000000041';
const P2 = '00000000-0000-4000-8000-000000000042';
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

const line = (id, sku, price, quantity) => ({ productPublicId: id, sku, name: sku, price, priceSource: 'GENERAL', isKit: false, kitAdjustable: false, isPromotion: false, imagePublicId: null, quantity, components: null });
const wizard = (over = {}) => ({ ...emptyWizard(), clientPublicId: CLIENT, clientLabel: '1042 · Cliente PRUEBA', paymentMethod: 'COD_CASH', deliveryMode: 'PICKUP', cart: [line(P1, 'PRB-1', 7, '2'), line(P2, 'PRB-2', 5, '4')], ...over });
const draft = (over = {}, w = {}) => ({ wizard: wizard(w), payNote: '', paymentChangeNote: null, signature: null, allowBackorder: false, requestAuthorization: null, lastStep: 'AUTHORIZATION', ...over });
let keySeq = 0;
const key = () => `7b0c0000-0000-4000-8000-${String(++keySeq).padStart(12, '0')}`;
/** Un pedido «Pendiente de enviar» tomado hace `minAgo` minutos. */
const pending = (minAgo = 10, over = {}, d = {}) => ({
  ...markReady(newLocalOrder({ key: key(), tenantId: 1, userId: 7, draft: draft(d), now: T0 - minAgo * 60_000, catalogGeneratedAtUtc: '2026-12-10T11:00:00Z', estimatedTotal: 34 }), T0 - minAgo * 60_000, 'BIOMETRIC'),
  ...over,
});
const httpErr = (status, data) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });
const netErr = () => Object.assign(new Error('Network Error'), { response: undefined });
const clone = (x) => JSON.parse(JSON.stringify(x));

/** Imita el servidor del Lote 266 (SalesOfflinePushService) con lo que el teléfono necesita comprobar. */
function fakeServer(opts = {}) {
  const orders = new Map();
  const calls = [];
  let seq = 0;
  const stock = opts.stock ?? {};
  const state = (e) => ({ publicId: e.publicId, number: e.number, status: e.status, total: e.total, updatedAtUtc: e.updatedAtUtc });
  const respond = (body) => {
    if (body.mode === 'SUBMIT') {
      const a = body.auth ?? {};
      if (!a.authMethod) throw httpErr(400, { title: 'Validación', errors: { authMethod: ['Indique cómo confirma el envío.'] } });
      if (a.authMethod === 'PASSWORD' && a.password !== 'bien') throw httpErr(400, { title: 'Validación', errors: { password: ['Contraseña incorrecta.'] } });
      if ((a.authMethod === 'SESSION' || a.authMethod === 'BIOMETRIC') && opts.aal2Expired) throw httpErr(403, { title: 'Esta acción requiere reautenticación reciente (AAL2).', code: 'aal2_required' });
    }
    const results = body.orders.map((o) => {
      let e = orders.get(o.clientOrderKey);
      const out = (outcome, problems = []) => ({ clientOrderKey: o.clientOrderKey, revision: o.revision, outcome, order: e ? state(e) : undefined, problems });
      if (o.discard) {
        if (!e) return out('DISCARDED');
        if (e.status === 'DRAFT') { e.status = 'CANCELLED'; return out('DISCARDED'); }
        if (e.status === 'CANCELLED') return out('DISCARDED');
        return out('NEEDS_ATTENTION', [{ code: 'validation', message: `La orden ${e.number} ya se solicitó; no se puede descartar desde la app.`, actions: ['EDIT'] }]);
      }
      if (!e) {
        e = { publicId: `srv-${o.clientOrderKey}`, number: `OV-${String(++seq).padStart(5, '0')}`, status: 'DRAFT', revision: o.revision, lines: o.lines, total: 40, updatedAtUtc: new Date(T0).toISOString(), requested: 0, emails: 0 };
        orders.set(o.clientOrderKey, e);
      } else if (e.status === 'CANCELLED') {
        return out('CANCELLED', [{ code: 'order_cancelled', message: `La orden ${e.number} se canceló en la oficina; este pedido ya no se puede enviar.`, actions: ['DISCARD'] }]);
      } else if (e.status !== 'DRAFT') {
        return out('ACCEPTED');
      } else if (o.revision < e.revision) {
        return out('CHECKED');
      } else if (o.revision > e.revision) {
        e.revision = o.revision;
        e.lines = o.lines;
        e.applied = (e.applied ?? 0) + 1;
      }
      const short = o.allowBackorder ? [] : (e.lines ?? []).filter((l) => stock[l.productPublicId] != null && l.quantity > stock[l.productPublicId]).map((l, i) => ({
        code: 'insufficient_stock', message: `No alcanza el inventario de ${l.productPublicId}: pedido ${l.quantity}, disponible ${stock[l.productPublicId]}.`, lineNo: i + 1,
        productPublicId: l.productPublicId, ordered: l.quantity, available: stock[l.productPublicId], actions: ['CHANGE_QUANTITY', 'REMOVE_PRODUCT', 'BACKORDER', 'RETRY'],
      }));
      if (short.length) return out('NEEDS_ATTENTION', short);
      if (body.mode === 'CHECK') return out('CHECKED');
      e.status = 'REQUESTED';
      e.requested++;
      e.emails++;
      return out('ACCEPTED');
    });
    return { serverTimeUtc: new Date(T0 + 5_000).toISOString(), results };
  };
  return {
    orders,
    calls,
    async push(tenantId, body) {
      calls.push(clone(body));
      if (opts.before) opts.before(body, calls.length);
      const r = respond(clone(body));
      if (opts.after) return opts.after(r, body, calls.length);
      return r;
    },
  };
}

/** El teléfono: un almacén en memoria y las dependencias del motor. */
function phone(server, list, over = {}) {
  const db = new Map(list.map((o) => [o.key, o]));
  const saves = [];
  const sleeps = [];
  let now = T0;
  const deps = {
    now: () => now,
    sleep: async (ms) => { sleeps.push(ms); },
    push: (t, b) => server.push(t, b),
    save: async (o) => { saves.push(o.state); db.set(o.key, o); },
    toPush: toPushOrder,
    ...over,
  };
  return {
    db, saves, sleeps, deps,
    get: (k) => db.get(k),
    all: () => [...db.values()],
    tick: (ms) => { now += ms; },
    run: (trigger, auth = null) => runTenantSync(deps, { tenantId: 1, orders: [...db.values()], trigger, auth }),
  };
}

// ---------------- éxito: CHECK automático y después SUBMIT con una confirmación
await test('éxito: CHECK automático y SUBMIT confirmado', async () => {
  const srv = fakeServer();
  const a = pending(30);
  const b = pending(20);
  const c = pending(10);
  const ph = phone(srv, [c, a, b]);
  const r1 = await ph.run('auto');
  assert.equal(srv.calls.length, 1, 'un solo envío para los tres');
  assert.equal(srv.calls[0].mode, 'CHECK');
  assert.equal(srv.calls[0].auth, undefined, 'CHECK nunca lleva la confirmación');
  assert.deepEqual(srv.calls[0].orders.map((o) => o.clientOrderKey), [a.key, b.key, c.key], 'en el orden en que se tomaron');
  assert.equal(srv.calls[0].orders.every((o) => o.discard === undefined), true);
  assert.deepEqual([r1.pushed, r1.confirm, r1.sent, r1.error], [3, 3, 0, null]);
  for (const o of ph.all()) {
    assert.equal(o.state, 'NEEDS_CONFIRM', 'quedó como borrador en el servidor: falta confirmar');
    assert.equal(o.serverPublicId, `srv-${o.key}`);
    assert.equal(o.lastSentRevision, o.revision);
    assert.ok(o.number?.startsWith('OV-'));
    assert.equal(isUnsent(o.state), true, 'sigue contando como sin enviar');
  }
  assert.ok(ph.saves.includes('SENDING'), 'pasó por «Enviando»');
  // otra sincronización automática sin cambios no vuelve a mandar nada
  await ph.run('auto');
  assert.equal(srv.calls.length, 1, 'sin cambios no hay nada que revisar');
  // «Sincronizar» con la contraseña: SUBMIT, una confirmación para los tres
  const r2 = await ph.run('manual', { authMethod: 'PASSWORD', password: 'bien', mfaCode: '123456' });
  assert.equal(srv.calls.length, 2);
  assert.equal(srv.calls[1].mode, 'SUBMIT');
  assert.deepEqual(srv.calls[1].auth, { authMethod: 'PASSWORD', password: 'bien', mfaCode: '123456' });
  assert.deepEqual([r2.sent, r2.submitTried, r2.error], [3, 3, null]);
  assert.equal(ph.all().every((o) => o.state === 'SENT' && o.sync.serverTotal === 40), true);
  assert.equal([...srv.orders.values()].every((e) => e.requested === 1 && e.emails === 1), true, 'cada orden se solicitó una vez (un correo)');
  assert.equal(unsentCount(ph.all()), 0);
  // la contraseña nunca queda guardada en el pedido
  assert.equal(JSON.stringify(ph.all()).includes('bien'), false, 'la contraseña no se guarda en el teléfono');
});

await test('SESSION en automático solicita sin pedir nada', async () => {
  const srv = fakeServer();
  const ph = phone(srv, [pending(5)]);
  const r = await ph.run('auto', { authMethod: 'SESSION' });
  assert.equal(srv.calls[0].mode, 'SUBMIT');
  assert.deepEqual(srv.calls[0].auth, { authMethod: 'SESSION' });
  assert.equal(r.sent, 1);
});

// ---------------- respuesta parcial
await test('respuesta parcial: lo que no volvió se queda para el próximo intento', async () => {
  const a = pending(30);
  const b = pending(20);
  const srv = fakeServer({ after: (r) => ({ ...r, results: r.results.filter((x) => x.clientOrderKey !== b.key) }) });
  const ph = phone(srv, [a, b]);
  const r = await ph.run('auto');
  assert.equal(ph.get(a.key).state, 'NEEDS_CONFIRM');
  const bb = ph.get(b.key);
  assert.equal(bb.state, 'PENDING', 'sin resultado vuelve a pendiente');
  assert.deepEqual([bb.sync.attempts, bb.sync.lastError, bb.sync.nextAttemptAt > T0], [1, 'SERVER', true]);
  assert.equal(wasAttempted(bb), true, 'ya salió del teléfono (el servidor puede tener su borrador)');
  assert.deepEqual([r.pushed, r.notSent, r.error?.kind], [1, 1, 'SERVER']);
});

// ---------------- red caída a medias: la respuesta se pierde, el reintento no duplica
await test('red caída a medias: la respuesta se pierde y el reintento no duplica', async () => {
  let lost = 0;
  const srv = fakeServer({ after: (r, _b, n) => { if (n === 1) { lost++; throw netErr(); } return r; } });
  const o = pending(5);
  const ph = phone(srv, [o]);
  const r = await ph.run('manual', { authMethod: 'PASSWORD', password: 'bien' });
  assert.equal(lost, 1);
  assert.equal(srv.calls.length, 2, 'se reintentó en el momento');
  assert.deepEqual(ph.sleeps, [IN_RUN_RETRY_DELAYS_MS[0]]);
  assert.equal(srv.orders.size, 1, 'una sola orden en el servidor');
  const e = srv.orders.get(o.key);
  assert.deepEqual([e.requested, e.emails], [1, 1], 'solicitada una vez: el segundo envío es una repetición');
  assert.deepEqual([ph.get(o.key).state, ph.get(o.key).number, r.sent], ['SENT', e.number, 1]);
});

await test('sin señal: dos reintentos y después backoff', async () => {
  const srv = fakeServer({ before: () => { throw netErr(); } });
  const o = pending(5);
  const ph = phone(srv, [o]);
  const r = await ph.run('auto');
  assert.equal(srv.calls.length, 3, 'el primero y dos reintentos');
  assert.deepEqual(ph.sleeps, [...IN_RUN_RETRY_DELAYS_MS]);
  const back = ph.get(o.key);
  assert.deepEqual([back.state, back.sync.attempts, back.sync.lastError, back.sync.nextAttemptAt], ['PENDING', 1, 'NETWORK', T0 + backoffMs(1)]);
  assert.equal(r.error.kind, 'NETWORK');
  // antes de que toque, la automática no lo vuelve a mandar; «Sincronizar» a mano sí
  await ph.run('auto');
  assert.equal(srv.calls.length, 3, 'espera su backoff');
  await ph.run('manual');
  assert.equal(srv.calls.length, 6, 'a mano no espera');
  assert.equal(ph.get(o.key).sync.attempts, 2);
  assert.equal(ph.get(o.key).sync.nextAttemptAt, T0 + backoffMs(2));
  assert.deepEqual([backoffMs(0), backoffMs(1), backoffMs(2), backoffMs(6), backoffMs(99)], [30_000, 30_000, 60_000, 1_800_000, 1_800_000]);
});

await test('error del servidor (500) que se recupera en el reintento', async () => {
  const srv = fakeServer({ before: (_b, n) => { if (n === 1) throw httpErr(500, { title: 'Error' }); } });
  const ph = phone(srv, [pending(5)]);
  const r = await ph.run('auto');
  assert.deepEqual([srv.calls.length, r.confirm, r.error], [2, 1, null]);
});

// ---------------- 4xx de un pedido: no detiene a los demás
await test('400 de un pedido: ese queda en atención y los demás se mandan', async () => {
  const a = pending(30);
  const b = pending(20);
  const c = pending(10);
  const srv = fakeServer({ before: (body) => {
    const i = body.orders.findIndex((o) => o.clientOrderKey === b.key);
    if (i >= 0) throw httpErr(400, { title: 'Validación', errors: { [`orders[${i}].capturedAtUtc`]: ['La fecha en que se tomó el pedido no puede ser futura.'] } });
  } });
  const ph = phone(srv, [a, b, c]);
  const r = await ph.run('auto');
  assert.equal(srv.calls.length, 2, 'se volvió a mandar sin el rechazado');
  assert.equal(srv.calls[1].orders.length, 2);
  const bb = ph.get(b.key);
  assert.deepEqual([bb.state, bb.problems[0].code, bb.problems[0].message, bb.problems[0].field], ['NEEDS_ATTENTION', 'validation', 'La fecha en que se tomó el pedido no puede ser futura.', 'capturedAtUtc']);
  assert.deepEqual([ph.get(a.key).state, ph.get(c.key).state], ['NEEDS_CONFIRM', 'NEEDS_CONFIRM']);
  assert.deepEqual([r.attention, r.confirm, r.error], [1, 2, null]);
  // el que requiere atención no se vuelve a mandar solo
  await ph.run('manual');
  assert.equal(srv.calls.length, 2, 'espera a que el vendedor lo resuelva');
});

await test('motivo por pedido (faltante) dentro del 200: los demás se solicitan', async () => {
  const a = pending(30, {}, { wizard: wizard({ cart: [line(P1, 'PRB-1', 7, '2')] }) });
  const b = pending(20, {}, { wizard: wizard({ cart: [line(P1, 'PRB-1', 7, '1'), line(P2, 'PRB-2', 5, '9')] }) });
  const srv = fakeServer({ stock: { [P2]: 6 } });
  const ph = phone(srv, [a, b]);
  const r = await ph.run('manual', { authMethod: 'BIOMETRIC' });
  assert.equal(ph.get(a.key).state, 'SENT');
  const bb = ph.get(b.key);
  assert.deepEqual([bb.state, bb.problems[0].code, bb.problems[0].available, bb.problems[0].ordered], ['NEEDS_ATTENTION', 'insufficient_stock', 6, 9]);
  assert.deepEqual([r.sent, r.attention], [1, 1]);
  // resolver: «Dejar solo lo disponible (6)» y volver a enviar
  const acts = resolveActions(bb, { canOverrideCredit: false, canOverrideOverdue: false });
  assert.deepEqual(acts.map((x) => x.kind), ['SET_QUANTITY', 'REMOVE_PRODUCT', 'BACKORDER', 'EDIT', 'RETRY']);
  const set = acts[0];
  assert.deepEqual([set.productPublicId, set.quantity, set.sku], [P2, 6, 'PRB-2']);
  const revise = (prev, d) => reviseLocalOrder(prev, d, T0 + 60_000, estimateTotals(d.wizard.cart, {}, 'NONE').total, null);
  const fixed = applyResolution(bb, set, T0 + 60_000, revise);
  assert.deepEqual([fixed.state, fixed.revision, fixed.problems.length, fixed.draft.wizard.cart[1].quantity, fixed.estimatedTotal], ['PENDING', bb.revision + 1, 0, '6', 37]);
  ph.db.set(fixed.key, fixed);
  await ph.run('manual', { authMethod: 'BIOMETRIC' });
  const last = srv.calls.at(-1);
  assert.equal(last.orders.length, 1, 'solo el corregido');
  assert.equal(last.orders[0].revision, bb.revision + 1, 'con la revisión nueva');
  assert.equal(ph.get(b.key).state, 'SENT');
  assert.equal(srv.orders.get(b.key).applied, 1, 'el servidor reaplicó el contenido (revisión mayor)');
});

// ---------------- envío duplicado
await test('envío duplicado: misma clave y revisión, misma orden', async () => {
  const srv = fakeServer();
  const o = pending(5);
  const first = await srv.push(1, { mode: 'SUBMIT', auth: { authMethod: 'SESSION' }, orders: [toPushOrder(o)] });
  const second = await srv.push(1, { mode: 'SUBMIT', auth: { authMethod: 'SESSION' }, orders: [toPushOrder(o)] });
  assert.equal(first.results[0].order.number, second.results[0].order.number);
  assert.equal(srv.orders.get(o.key).requested, 1);
  // el teléfono que ya la tenía «Enviada» no la vuelve a mandar
  const ph = phone(srv, [mergeResult(markSending(o), second.results[0], T0)]);
  await ph.run('manual', { authMethod: 'SESSION' });
  assert.equal(srv.calls.length, 2);
});

// ---------------- revisión nueva y resultado viejo
await test('revisión nueva: editar uno por confirmar lo vuelve a mandar con la revisión mayor', async () => {
  const srv = fakeServer();
  const o = pending(5);
  const ph = phone(srv, [o]);
  await ph.run('auto');
  const checked = ph.get(o.key);
  assert.equal(checked.state, 'NEEDS_CONFIRM');
  const edited = reviseLocalOrder(checked, draft({}, { notes: 'Dejar en recepción' }), T0 + 1000, 34, null);
  assert.deepEqual([edited.state, edited.revision, edited.serverUpdatedAtUtc], ['PENDING', checked.revision + 1, checked.serverUpdatedAtUtc]);
  ph.db.set(o.key, edited);
  await ph.run('auto');
  assert.equal(srv.calls[1].orders[0].revision, checked.revision + 1);
  assert.equal(srv.calls[1].orders[0].serverUpdatedAtUtc, checked.serverUpdatedAtUtc, 'manda la hora de la orden que vio (D12)');
  assert.equal(srv.orders.get(o.key).applied, 1);
  // un resultado de una revisión vieja (el vendedor editó mientras se enviaba) no cuenta: vuelve a pendiente
  const sending = markSending({ ...edited, revision: edited.revision + 1 });
  const stale = mergeResult(sending, { clientOrderKey: o.key, revision: edited.revision, outcome: 'CHECKED', order: { publicId: 'srv', number: 'OV-1' } }, T0);
  assert.deepEqual([stale.state, stale.number, stale.lastSentRevision], ['PENDING', 'OV-1', edited.revision]);
  // pero lo que ya pasó en el servidor (solicitada) manda
  const accepted = mergeResult(sending, { clientOrderKey: o.key, revision: edited.revision, outcome: 'ACCEPTED', order: { publicId: 'srv', number: 'OV-1', status: 'REQUESTED' } }, T0);
  assert.equal(accepted.state, 'SENT');
});

// ---------------- confirmación única
await test('confirmación única: 25 pedidos = 20 + 5 con la misma confirmación', async () => {
  const srv = fakeServer();
  const list = Array.from({ length: 25 }, (_, i) => pending(100 - i));
  const ph = phone(srv, list);
  const progress = [];
  ph.deps.onProgress = (p) => progress.push(`${p.mode}:${p.done}/${p.total}`);
  const r = await ph.run('manual', { authMethod: 'PASSWORD', password: 'bien', mfaCode: '111111' });
  assert.deepEqual(srv.calls.map((c) => c.orders.length), [20, 5], 'lotes de 1 a 20');
  assert.equal(srv.calls.every((c) => c.mode === 'SUBMIT' && c.auth?.password === 'bien'), true, 'la misma confirmación en los dos (una sola vez para el vendedor)');
  assert.equal(r.sent, 25);
  assert.deepEqual(progress.at(-1), 'SUBMIT:25/25');
  assert.equal(chunk([1, 2, 3], 2).length, 2);
  assert.equal(MAX_ORDERS_PER_PUSH, 20);
});

await test('contraseña equivocada: nada se envía y los pedidos quedan como estaban', async () => {
  const srv = fakeServer();
  const a = pending(10);
  const b = pending(5, { state: 'NEEDS_CONFIRM', lastSentRevision: 1, serverPublicId: 'srv-x' });
  const ph = phone(srv, [a, b]);
  const r = await ph.run('manual', { authMethod: 'PASSWORD', password: 'mal' });
  assert.deepEqual([r.error.kind, r.error.message, r.error.field], ['AUTH_PASSWORD', 'Contraseña incorrecta.', 'password']);
  assert.deepEqual([ph.get(a.key).state, ph.get(b.key).state], ['PENDING', 'NEEDS_CONFIRM']);
  assert.equal(ph.get(a.key).sync.attempts ?? 0, 0, 'una confirmación rechazada no cuenta como intento del pedido');
  assert.equal(srv.calls.length, 1, 'sin reintentos');
});

await test('verificación vencida (403 aal2_required) con la huella: REAUTH', async () => {
  const srv = fakeServer({ aal2Expired: true });
  const ph = phone(srv, [pending(5)]);
  const r = await ph.run('manual', { authMethod: 'BIOMETRIC' });
  assert.equal(r.error.kind, 'REAUTH');
  assert.equal(ph.all()[0].state, 'PENDING');
});

await test('CHECK sin señal: no se intenta SUBMIT', async () => {
  const srv = fakeServer({ before: () => { throw netErr(); } });
  const awaiting = pending(30, { state: 'AWAITING_AUTH', serverPublicId: 's', lastSentRevision: 1 });
  const ready = pending(10);
  const ph = phone(srv, [awaiting, ready]);
  const r = await ph.run('manual', { authMethod: 'SESSION' });
  assert.equal(srv.calls.every((c) => c.mode === 'CHECK'), true);
  assert.equal(r.error.kind, 'NETWORK');
  assert.deepEqual([ph.get(awaiting.key).state, ph.get(ready.key).state], ['AWAITING_AUTH', 'PENDING']);
  assert.equal(ph.get(ready.key).sync, undefined, 'el listo ni se tocó');
});

// ---------------- demasiado grande (firmas)
await test('413: el lote se parte en dos y uno solo que no cabe pide atención', async () => {
  const big = pending(30);
  const small = pending(20);
  const srv = fakeServer({ before: (body) => { if (body.orders.some((o) => o.clientOrderKey === big.key)) throw httpErr(413, { title: 'Payload Too Large' }); } });
  const ph = phone(srv, [big, small]);
  const r = await ph.run('auto');
  assert.deepEqual(srv.calls.map((c) => c.orders.length), [2, 1, 1]);
  assert.equal(ph.get(small.key).state, 'NEEDS_CONFIRM');
  assert.deepEqual([ph.get(big.key).state, ph.get(big.key).problems[0].code], ['NEEDS_ATTENTION', 'too_large']);
  assert.equal(r.attention, 1);
});

// ---------------- qué se manda
await test('qué se manda en cada sincronización', async () => {
  const now = T0;
  const draftOnly = newLocalOrder({ key: key(), tenantId: 1, userId: 7, draft: draft(), now, catalogGeneratedAtUtc: null, estimatedTotal: 1 });
  const p = pending(10);
  const conf = pending(9, { state: 'NEEDS_CONFIRM', lastSentRevision: 1 });
  const confEdited = pending(8, { state: 'NEEDS_CONFIRM', lastSentRevision: 1, revision: 2 });
  const att = pending(7, { state: 'NEEDS_ATTENTION' });
  const waitFresh = pending(6, { state: 'AWAITING_AUTH', sync: { checkedAt: now - 60_000 } });
  const waitOld = pending(5, { state: 'AWAITING_AUTH', sync: { checkedAt: now - REFRESH_AWAITING_MINUTES * 60_000 } });
  const sent = pending(4, { state: 'SENT' });
  const stuck = pending(3, { state: 'SENDING', sync: { prevState: 'NEEDS_CONFIRM', attempted: true }, lastSentRevision: 1 });
  const discLocal = pending(2, { sync: { discardRequested: true } });
  const discServer = pending(1, { state: 'NEEDS_ATTENTION', serverPublicId: 's', sync: { discardRequested: true } });
  const later = pending(0, { sync: { nextAttemptAt: now + 10_000, attempts: 1 } });
  const all = [draftOnly, p, conf, confEdited, att, waitFresh, waitOld, sent, stuck, discLocal, discServer, later];
  const keys = (l) => l.map((w) => w.order?.key ?? w.key);
  const auto = selectWork(all, { trigger: 'auto', now, canSubmit: false });
  assert.deepEqual(keys(auto.check), [p.key, confEdited.key, waitOld.key, discServer.key], 'en el orden en que se tomaron');
  assert.ok(!keys(auto.check).includes(conf.key), 'por confirmar sin cambios: no se revisa otra vez');
  assert.ok(!keys(auto.check).includes(stuck.key), 'atorado «Enviando» por confirmar sin cambios: tampoco');
  assert.ok(!keys(auto.check).includes(att.key) && !keys(auto.check).includes(draftOnly.key) && !keys(auto.check).includes(sent.key) && !keys(auto.check).includes(waitFresh.key));
  assert.ok(!keys(auto.check).includes(later.key), 'espera su backoff');
  assert.deepEqual(keys(auto.localDiscard), [discLocal.key], 'el que nunca salió se descarta en el teléfono');
  assert.equal(auto.check.find((w) => w.order.key === discServer.key).discard, true);
  const manual = selectWork(all, { trigger: 'manual', now, canSubmit: true });
  assert.deepEqual(keys(manual.submit).sort(), [p.key, conf.key, confEdited.key, stuck.key, later.key].sort(), 'con confirmación: todos los listos');
  assert.ok(keys(manual.check).includes(waitFresh.key), 'a mano también pregunta por los que esperan autorización');
  // el orden en que se tomaron
  const fifo = selectWork([pending(1), pending(50), pending(20)], { trigger: 'auto', now, canSubmit: false });
  assert.deepEqual(fifo.check.map((w) => Date.parse(w.order.capturedAt)), [T0 - 50 * 60_000, T0 - 20 * 60_000, T0 - 60_000]);
});

// ---------------- resultado por pedido
await test('resultado por pedido (mergeResult)', async () => {
  const o = markSending(pending(5));
  const ord = { publicId: 'srv-1', number: 'OV-00042', status: 'DRAFT', total: 41.5, updatedAtUtc: '2026-12-10T14:00:01.123Z' };
  const m = (outcome, extra = {}) => mergeResult(o, { clientOrderKey: o.key, revision: o.revision, outcome, order: ord, problems: [], ...extra }, T0);
  assert.deepEqual([m('ACCEPTED').state, m('ACCEPTED').number, m('ACCEPTED').sync.serverTotal], ['SENT', 'OV-00042', 41.5]);
  assert.equal(m('AWAITING_AUTHORIZATION').state, 'AWAITING_AUTH');
  assert.equal(m('CHECKED').state, 'NEEDS_CONFIRM');
  assert.equal(m('CHECKED').serverUpdatedAtUtc, '2026-12-10T14:00:01.123Z', 'la hora de la orden que vio el teléfono');
  assert.equal(m('DISCARDED').state, 'DISCARDED');
  const cancelled = m('CANCELLED', { problems: [{ code: 'order_cancelled', message: 'La orden OV-00042 se canceló en la oficina; este pedido ya no se puede enviar.', actions: ['DISCARD'] }] });
  assert.deepEqual([cancelled.state, cancelled.problems[0].actions], ['NEEDS_ATTENTION', ['DISCARD']]);
  const elsewhere = m('NEEDS_ATTENTION', { problems: [{ code: 'edited_elsewhere', message: 'La orden OV-00042 se modificó en la oficina; revise antes de enviar.', actions: ['USE_SERVER_VERSION', 'DISCARD'] }] });
  assert.deepEqual([elsewhere.state, elsewhere.problems[0].code], ['NEEDS_ATTENTION', 'edited_elsewhere']);
  const noProblems = m('NEEDS_ATTENTION');
  assert.equal(noProblems.problems[0].code, 'validation', 'nunca «requiere atención» sin decir por qué');
  const info = m('ACCEPTED', { problems: [{ code: 'price_lowered', message: 'Bajó el precio de 1 producto(s)…' }] });
  assert.deepEqual([info.state, info.problems[0].actions], ['SENT', []]);
  const unknown = m('ALGO_NUEVO');
  assert.deepEqual([unknown.state, unknown.sync.lastError], ['PENDING', 'SERVER']);
  // descartar uno ya solicitado: queda enviado con el porqué; de otra persona o nunca creado: se cierra
  const disc = markSending(pending(5, { sync: { discardRequested: true, attempted: true } }));
  const asked = mergeResult(disc, { clientOrderKey: disc.key, revision: disc.revision, outcome: 'NEEDS_ATTENTION', order: { ...ord, status: 'REQUESTED' }, problems: [{ code: 'validation', message: 'La orden OV-00042 ya se solicitó; no se puede descartar desde la app.' }] }, T0);
  assert.deepEqual([asked.state, asked.sync.discardRequested, asked.problems[0].actions], ['SENT', false, []]);
  assert.equal(mergeResult(disc, { clientOrderKey: disc.key, revision: 1, outcome: 'NEEDS_ATTENTION', problems: [{ code: 'key_conflict', message: 'Ese pedido pertenece a otro usuario.' }] }, T0).state, 'DISCARDED');
  assert.equal(mergeResult(disc, { clientOrderKey: disc.key, revision: 1, outcome: 'CANCELLED', order: ord }, T0).state, 'DISCARDED');
  // volver a como estaba
  const back = revertSending(markSending(pending(5, { state: 'NEEDS_CONFIRM' })), T0, 'NETWORK');
  assert.deepEqual([back.state, back.sync.prevState, back.sync.attempts], ['NEEDS_CONFIRM', null, 1]);
  assert.equal(effectiveState({ ...o, sync: { prevState: 'AWAITING_AUTH' } }), 'AWAITING_AUTH');
});

// ---------------- errores del envío completo
await test('errores del envío (classifyPushError)', async () => {
  assert.equal(classifyPushError(undefined).kind, 'NETWORK');
  assert.equal(classifyPushError({ status: 503 }).kind, 'SERVER');
  assert.equal(classifyPushError({ status: 429 }).kind, 'SERVER');
  assert.equal(classifyPushError({ status: 413 }).kind, 'TOO_LARGE');
  assert.equal(classifyPushError({ status: 401 }).kind, 'SESSION');
  assert.deepEqual(classifyPushError({ status: 403, data: { title: 'Esta acción requiere reautenticación reciente (AAL2).', code: 'aal2_required' } }), { kind: 'REAUTH', message: 'Esta acción requiere reautenticación reciente (AAL2).' });
  assert.deepEqual(classifyPushError({ status: 403, data: { title: "El módulo 'SALES_ORDERS' no está habilitado para esta compañía." } }).kind, 'FORBIDDEN');
  assert.deepEqual(classifyPushError({ status: 400, data: { errors: { password: ['Contraseña incorrecta.'] } } }), { kind: 'AUTH_PASSWORD', message: 'Contraseña incorrecta.', field: 'password' });
  assert.equal(classifyPushError({ status: 400, data: { errors: { mfaCode: ['El código no es válido.'] } } }).kind, 'AUTH_MFA');
  assert.equal(classifyPushError({ status: 400, data: { errors: { '$.authMethod': ['x'] } } }).kind, 'REAUTH');
  assert.deepEqual(classifyPushError({ status: 400, data: { errors: { 'orders[3].revision': ['La revisión del pedido debe ser 1 o mayor.'] } } }), { kind: 'ORDER', message: 'La revisión del pedido debe ser 1 o mayor.', index: 3, field: 'revision' });
  assert.deepEqual(classifyPushError({ status: 400, data: { title: 'Validación', errors: { orders: ['Mande entre 1 y 20 pedidos por sincronización.'] } } }), { kind: 'BATCH', message: 'Mande entre 1 y 20 pedidos por sincronización.' });
});

// ---------------- reloj del teléfono
await test('fecha de captura y desfase del reloj', async () => {
  assert.equal(clampCaptured('2026-12-10T14:30:00.000Z', T0, 0), '2026-12-10T14:00:00.000Z', 'un teléfono adelantado no manda fechas futuras');
  assert.equal(clampCaptured('2026-12-10T13:00:00.000Z', T0, 0), '2026-12-10T13:00:00.000Z');
  assert.equal(clampCaptured('2026-12-10T14:30:00.000Z', T0, 3_600_000), '2026-12-10T14:30:00.000Z', 'con el servidor una hora adelante, cabe');
  assert.equal(serverOffset('2026-12-10T14:00:05Z', T0), 5000);
  assert.equal(serverOffset(null, T0), 0);
});

// ---------------- acciones por motivo y su aplicación
await test('acciones de cada motivo, según permisos', async () => {
  const base = pending(5, { state: 'NEEDS_ATTENTION', serverPublicId: 's-1', lastSentRevision: 1 });
  const withP = (problems) => ({ ...base, problems: problems.map(toLocalProblem) });
  const none = { canOverrideCredit: false, canOverrideOverdue: false };
  const all = { canOverrideCredit: true, canOverrideOverdue: true };
  assert.deepEqual(resolveActions(withP([{ code: 'credit_exceeded', message: 'x' }]), none).map((a) => a.kind), ['EDIT', 'RETRY'], 'sin orders.credit_override no se ofrece autorizar');
  assert.deepEqual(resolveActions(withP([{ code: 'credit_exceeded', message: 'x' }]), all).map((a) => a.kind), ['OVERRIDE_CREDIT', 'EDIT', 'RETRY']);
  assert.deepEqual(resolveActions(withP([{ code: 'overdue_blocked', message: 'x' }]), none).map((a) => a.kind), ['REQUEST_AUTHORIZATION', 'RETRY']);
  assert.deepEqual(resolveActions(withP([{ code: 'overdue_blocked', message: 'x' }]), all).map((a) => a.kind), ['REQUEST_AUTHORIZATION', 'OVERRIDE_OVERDUE', 'RETRY']);
  assert.deepEqual(resolveActions(withP([{ code: 'price_changed', message: 'x' }]), none).map((a) => a.kind), ['ACCEPT_PRICES', 'EDIT', 'DISCARD']);
  assert.deepEqual(resolveActions(withP([{ code: 'price_changed', message: 'x' }]), none)[1], { kind: 'EDIT', step: 'PRODUCTS' }, 'un precio se corrige en Productos');
  assert.deepEqual([stepForCode('product_unavailable'), stepForCode('payment_not_allowed'), stepForCode('otro')], ['PRODUCTS', 'CLIENT', 'AUTHORIZATION']);
  // «Corregir» no se ofrece cuando corregir no resuelve (la oficina la cambió o canceló, es de otro, espera autorización)
  assert.equal(canEditLocally(withP([{ code: 'edited_elsewhere', message: 'x' }])), false);
  assert.equal(canEditLocally(withP([{ code: 'order_cancelled', message: 'x' }])), false);
  assert.equal(canEditLocally(withP([{ code: 'insufficient_stock', message: 'x' }])), true);
  assert.equal(canEditLocally({ ...base, state: 'SENT' }), false);
  assert.equal(canEditLocally({ ...base, sync: { discardRequested: true } }), false);
  assert.deepEqual(resolveActions(withP([{ code: 'product_unavailable', message: 'x', productPublicId: P2 }]), none), [{ kind: 'REMOVE_PRODUCT', productPublicId: P2, sku: 'PRB-2' }]);
  const single = { ...withP([{ code: 'product_unavailable', message: 'x', productPublicId: P1 }]), draft: draft({}, { cart: [line(P1, 'PRB-1', 7, '2')] }) };
  assert.deepEqual(resolveActions(single, none), [{ kind: 'EDIT', step: 'PRODUCTS' }], 'el único producto no se quita: se corrige en el pedido');
  assert.deepEqual(resolveActions(withP([{ code: 'payment_not_allowed', message: 'x' }]), none), [{ kind: 'EDIT', step: 'CLIENT' }]);
  assert.deepEqual(resolveActions(withP([{ code: 'signature_required', message: 'x' }]), none), [{ kind: 'EDIT', step: 'AUTHORIZATION' }]);
  assert.deepEqual(resolveActions(withP([{ code: 'validation', message: 'x', field: 'consigneePublicId' }]), none), [{ kind: 'EDIT', step: 'DELIVERY' }]);
  assert.deepEqual(resolveActions(withP([{ code: 'edited_elsewhere', message: 'x' }]), none).map((a) => a.kind), ['USE_SERVER_VERSION', 'DISCARD']);
  assert.deepEqual(resolveActions(withP([{ code: 'order_locked', message: 'x' }]), none).map((a) => a.kind), ['VIEW_ORDER']);
  assert.deepEqual(resolveActions(withP([{ code: 'key_conflict', message: 'x' }]), none).map((a) => a.kind), ['DISCARD']);
  assert.deepEqual(resolveActions(withP([{ code: 'price_lowered', message: 'x' }]), none), [], 'los informativos no piden nada');
  assert.deepEqual(resolveActions({ ...withP([{ code: 'insufficient_stock', message: 'x' }]), draft: draft({ allowBackorder: true }) }, none).map((a) => a.kind), ['EDIT', 'RETRY'], 'backorder ya escogido: no se ofrece otra vez');
  // sin acciones del servidor, las de siempre
  assert.deepEqual(toLocalProblem({ code: 'client_suspended', message: 'x' }).actions, ['DISCARD']);
  assert.deepEqual(defaultActions('otro'), ['EDIT']);
  assert.deepEqual([problemKey('price_changed'), problemKey('nuevo'), isInfoProblem('overdue_warning'), isInfoProblem('price_changed')], ['price_changed', 'other', true, false]);
  assert.deepEqual([stepForField('lines[0].quantity'), stepForField('paymentMethod'), stepForField('signature'), stepForField(null)], ['PRODUCTS', 'CLIENT', 'AUTHORIZATION', 'AUTHORIZATION']);
});

await test('aplicar cada corrección en el teléfono', async () => {
  const base = pending(5, { state: 'NEEDS_ATTENTION', problems: [{ code: 'price_changed', message: 'x' }], serverPublicId: 's-1', lastSentRevision: 1, sync: { attempts: 3, nextAttemptAt: T0 + 999_999, attempted: true } });
  const revise = (prev, d) => reviseLocalOrder(prev, d, T0, estimateTotals(d.wizard.cart, {}, 'NONE').total, null);
  const acc = applyResolution(base, { kind: 'ACCEPT_PRICES' }, T0, revise);
  assert.deepEqual([acc.state, acc.revision, acc.draft.acceptNewPrices, acc.problems.length, acc.sync.attempts, acc.sync.nextAttemptAt], ['PENDING', 2, true, 0, 0, 0]);
  assert.equal(toPushOrder(acc).acceptNewPrices, true, 'viaja al servidor');
  assert.equal(toPushOrder(applyResolution(base, { kind: 'OVERRIDE_CREDIT' }, T0, revise)).overrideCredit, true);
  assert.equal(toPushOrder(applyResolution(base, { kind: 'OVERRIDE_OVERDUE' }, T0, revise)).overrideOverdue, true);
  assert.equal(toPushOrder(applyResolution(base, { kind: 'BACKORDER' }, T0, revise)).allowBackorder, true);
  assert.deepEqual(toPushOrder(applyResolution(base, { kind: 'REQUEST_AUTHORIZATION', note: '  Cliente de años  ' }, T0, revise)).requestAuthorization, { note: 'Cliente de años' });
  const removed = applyResolution(base, { kind: 'REMOVE_PRODUCT', productPublicId: P2, sku: 'PRB-2' }, T0, revise);
  assert.deepEqual([removed.draft.wizard.cart.length, removed.estimatedTotal, removed.revision], [1, 14, 2]);
  const retry = applyResolution(base, { kind: 'RETRY' }, T0, revise);
  assert.deepEqual([retry.state, retry.revision, retry.problems.length, retry.sync.attempts], ['PENDING', 1, 0, 0], 'reintentar no cambia la revisión');
  assert.equal(resolvedDraft(base, { kind: 'SET_QUANTITY', productPublicId: P2, sku: 'PRB-2', quantity: 0 }), null);
  assert.equal(applyResolution(base, { kind: 'EDIT', step: 'PRODUCTS' }, T0, revise), null, 'corregir abre el asistente');
  // descartar: si salió del teléfono, «Descartando» hasta avisar al servidor; si nunca salió, se cierra aquí
  const disc = applyResolution(base, { kind: 'DISCARD' }, T0, revise);
  assert.deepEqual([disc.state, disc.sync.discardRequested, displayState(disc)], ['NEEDS_ATTENTION', true, 'DISCARDING']);
  const never = applyResolution(pending(5), { kind: 'DISCARD' }, T0, revise);
  assert.deepEqual([never.state, displayState(never)], ['DISCARDED', 'DISCARDED']);
  assert.equal(applyResolution(pending(5, { state: 'SENT' }), { kind: 'DISCARD' }, T0, revise), null, 'una enviada no se descarta');
  // usar la versión de la oficina (D12)
  const office = applyResolution(base, { kind: 'USE_SERVER_VERSION' }, T0, revise);
  assert.deepEqual([office.state, displayState(office), isUnsent(office.state)], ['DISCARDED', 'SERVER_VERSION', false]);
  // el descarte pendiente sale en la siguiente sincronización y el servidor cancela el borrador
  const srv = fakeServer();
  await srv.push(1, { mode: 'CHECK', orders: [toPushOrder(base)] });
  const ph = phone(srv, [disc]);
  const r = await ph.run('auto');
  assert.equal(srv.calls.at(-1).orders[0].discard, true);
  assert.deepEqual([ph.get(base.key).state, srv.orders.get(base.key).status, r.discarded], ['DISCARDED', 'CANCELLED', 1]);
});

// ---------------- contadores, secciones, aviso, borrado de lo viejo
await test('contadores, secciones y aviso', async () => {
  const list = [
    pending(9, { state: 'NEEDS_ATTENTION' }), pending(8, { state: 'NEEDS_CONFIRM', estimatedTotal: 100.25 }), pending(7, { estimatedTotal: 10 }), pending(6, { state: 'SENT', updatedAt: T0 - 8 * 86_400_000 }),
    pending(5, { state: 'AWAITING_AUTH' }), pending(4, { state: 'DISCARDED', updatedAt: T0 - 1000 }),
    newLocalOrder({ key: key(), tenantId: 1, userId: 7, draft: draft(), now: T0, catalogGeneratedAtUtc: null, estimatedTotal: 1 }),
  ];
  const c = syncCounts(list);
  assert.deepEqual([c.unsent, c.attention, c.confirm, c.pending, c.awaiting, c.sent, c.drafts, c.ready, c.readyTotal], [4, 1, 1, 1, 1, 1, 1, 2, 110.25]);
  assert.deepEqual(pendingSections(list).map((s) => s.section), ['NEEDS_ATTENTION', 'NEEDS_CONFIRM', 'PENDING', 'LOCAL_DRAFT', 'AWAITING_AUTH', 'SENT', 'DISCARDED']);
  assert.deepEqual([unsentHint(c), unsentHint({ attention: 0, confirm: 2 }), unsentHint({ attention: 0, confirm: 0 })], ['ATTENTION', 'CONFIRM', 'WAIT']);
  assert.deepEqual(prunable(list, T0), [list[3].key], 'lo enviado de hace más de 7 días se borra del teléfono');
  assert.equal(isReady(pending(1, { sync: { discardRequested: true } })), false);
});

await test('lo que recuerda la sincronización viaja a la fila y vuelve', async () => {
  const o = { ...pending(5), sync: { attempts: 2, nextAttemptAt: T0 + 60_000, attempted: true, lastError: 'NETWORK', serverTotal: 41.5 } };
  const row = localOrderToRow(o);
  assert.equal(typeof row.sync_json, 'string');
  assert.deepEqual(rowToLocalOrder(row), o);
  const plain = pending(5);
  assert.equal('sync' in rowToLocalOrder(localOrderToRow(plain)), false, 'sin nada que recordar no se agrega');
  assert.equal('sync' in rowToLocalOrder({ ...localOrderToRow(plain), sync_json: 'roto' }), false);
  assert.equal('sync' in rowToLocalOrder({ ...localOrderToRow(plain), sync_json: undefined }), false, 'fila de un teléfono con el Lote 267');
});

console.log(`sales-sync: ${count} grupos de pruebas OK`);
