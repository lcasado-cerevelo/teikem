// Prueba de las reglas del Lote 270 (que los pedidos tomados sin conexión suban solos lo más posible): horario y repetición del recordatorio local, cuándo
// programarlo / mantenerlo / cancelarlo, el aviso de «requiere atención» sin repetir, «Última sincronización: hace X» y el aviso de más de 6 h, el reinicio
// del backoff al volver la señal, qué hace la tarea en segundo plano (solo CHECK, nunca SUBMIT) y el cableado de cuándo se sincroniza con la app abierta
// (al abrir, al volver al frente, al volver la señal, cada 15 min). Uso: npm run test:salesbackground (Node 22+).
process.env.TZ = 'America/Puerto_Rico'; // UTC−4 todo el año (sin horario de verano): las horas locales de la prueba no se mueven
import assert from 'node:assert/strict';
import {
  agoParts, alignToWindow, attentionDecision, attentionId, autoAuthMethod, BACKGROUND_AUTO, backgroundWorkCount, FOREGROUND_AUTO, inReminderWindow, lastFired,
  mergeAutoOptions, nextSyncInfo, REMINDER_MAX_SCHEDULED, REMINDER_TOP_UP_BELOW, reminderCount, reminderPlan, reminderSince, reminderSlots, resetBackoff,
  shouldRegisterBackground, staleInfo, STALE_HOURS, wireCatchUp,
} from '../src/utils/salesBackgroundRules.ts';
import { revertSending, markSending, runTenantSync, selectWork, backoffMs } from '../src/utils/salesSyncRules.ts';
import { markReady, newLocalOrder, toPushOrder } from '../src/utils/offlineSalesRules.ts';
import { emptyWizard } from '../src/utils/salesOrderRules.ts';

const H = 3_600_000;
const M = 60_000;
/** Hora local de Puerto Rico (10 de diciembre de 2026 por omisión). */
const at = (h, m = 0, day = 10) => new Date(2026, 11, day, h, m, 0, 0).getTime();
const hm = (ms) => { const d = new Date(ms); return `${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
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

const CLIENT = '00000000-0000-4000-8000-000000000011';
const P1 = '00000000-0000-4000-8000-000000000041';
const line = (id, sku, price, quantity) => ({ productPublicId: id, sku, name: sku, price, priceSource: 'GENERAL', isKit: false, kitAdjustable: false, isPromotion: false, imagePublicId: null, quantity, components: null });
const draft = () => ({ wizard: { ...emptyWizard(), clientPublicId: CLIENT, clientLabel: '1042 · Cliente PRUEBA', paymentMethod: 'COD_CASH', deliveryMode: 'PICKUP', cart: [line(P1, 'PRB-1', 7, '2')] }, payNote: '', paymentChangeNote: null, signature: null, allowBackorder: false, requestAuthorization: null, lastStep: 'AUTHORIZATION' });
let seq = 0;
/** Un pedido tomado a la hora `taken` (ms) en el estado `state`. */
const order = (taken, state = 'PENDING', over = {}) => {
  const base = markReady(newLocalOrder({ key: `7b0c0000-0000-4000-8000-${String(++seq).padStart(12, '0')}`, tenantId: 1, userId: 7, draft: draft(), now: taken, catalogGeneratedAtUtc: null, estimatedTotal: 15.61 }), taken, 'NONE');
  return { ...base, state, ...over };
};

// ---------------------------------------------------------------- 1) la ventana de 8:00 a 20:00

await test('ventana: de 8:00 a 20:00 en punto, hora local', () => {
  assert.equal(inReminderWindow(at(7, 59)), false);
  assert.equal(inReminderWindow(at(8, 0)), true);
  assert.equal(inReminderWindow(at(13, 30)), true);
  assert.equal(inReminderWindow(at(20, 0)), true);
  assert.equal(inReminderWindow(at(20, 1)), false);
  assert.equal(inReminderWindow(at(23, 0)), false);
});

await test('alinear: antes de las 8 → 8:00 del día; después de las 20 → 8:00 del siguiente; dentro, igual', () => {
  assert.equal(hm(alignToWindow(at(6, 15))), '10 08:00');
  assert.equal(hm(alignToWindow(at(21, 10))), '11 08:00');
  assert.equal(hm(alignToWindow(at(0, 30, 11))), '11 08:00');
  assert.equal(alignToWindow(at(12, 34)), at(12, 34));
  assert.equal(alignToWindow(at(20, 0)), at(20, 0));
});

// ---------------------------------------------------------------- 2) las horas de los recordatorios

await test('slots: 2 h después de que hubo pedidos sin enviar y cada 2 h, solo de 8 a 20', () => {
  const s = reminderSlots({ now: at(9, 5), count: 2, since: at(9, 0), lastFiredAt: null });
  assert.equal(s.length, REMINDER_MAX_SCHEDULED);
  assert.deepEqual(s.slice(0, 7).map(hm), ['10 11:00', '10 13:00', '10 15:00', '10 17:00', '10 19:00', '11 08:00', '11 10:00']);
  for (const x of s) assert.ok(inReminderWindow(x), `fuera de la ventana: ${hm(x)}`);
  for (let i = 1; i < s.length; i++) assert.ok(s[i] - s[i - 1] >= 2 * H, `menos de 2 h entre ${hm(s[i - 1])} y ${hm(s[i])}`);
});

await test('slots: pedido guardado a las 19:00 → el primero a las 8:00 del día siguiente (nunca de noche)', () => {
  const s = reminderSlots({ now: at(19, 0), count: 1, since: at(19, 0), lastFiredAt: null });
  assert.equal(hm(s[0]), '11 08:00');
  assert.equal(hm(s[1]), '11 10:00');
});

await test('slots: sin pedidos no hay recordatorios', () => {
  assert.deepEqual(reminderSlots({ now: at(10), count: 0, since: at(9), lastFiredAt: null }), []);
});

await test('slots: pedidos de hace horas y nada programado antes → el primero 30 min después de ahora (no suena enseguida)', () => {
  const s = reminderSlots({ now: at(10, 0), count: 3, since: at(6, 0), lastFiredAt: null });
  assert.equal(hm(s[0]), '10 10:30');
});

await test('slots: nunca antes de 2 h después del último que sonó', () => {
  const prev = reminderSlots({ now: at(9, 5), count: 2, since: at(9, 0), lastFiredAt: null });
  const now = at(13, 10); // ya sonaron 11:00 y 13:00
  assert.equal(hm(lastFired(prev, now)), '10 13:00');
  const s = reminderSlots({ now, count: 3, since: at(9, 0), lastFiredAt: lastFired(prev, now) });
  assert.equal(hm(s[0]), '10 15:00');
});

await test('nunca más de uno cada 2 h ni fuera de 8-20, aunque se reprograme a cada rato (abrir la app, sincronizar, guardar)', () => {
  // simula 3 días con reprogramaciones cada 17-97 min y cantidades que cambian; lo que «suena» es lo programado que pasa antes de la siguiente reprogramación
  let prev = null;
  let now = at(7, 40);
  const end = at(7, 40, 13);
  const fired = [];
  let rnd = 7;
  const next = () => (rnd = (rnd * 48271) % 2147483647);
  const orders = [order(at(7, 30))];
  while (now < end) {
    const step = (17 + (next() % 80)) * M;
    if (next() % 5 === 0) orders.push(order(now));
    const plan = reminderPlan({ now, orders, prev, lang: 'es', permitted: true });
    if (plan.action === 'SCHEDULE' || plan.action === 'KEEP') prev = plan.state;
    const until = now + step;
    for (const s of prev?.slots ?? []) if (s > now && s <= until && !fired.includes(s)) fired.push(s);
    now = until;
  }
  fired.sort((a, b) => a - b);
  assert.ok(fired.length >= 15, `sonaron ${fired.length}`);
  for (const f of fired) assert.ok(inReminderWindow(f), `sonó fuera de la ventana: ${hm(f)}`);
  for (let i = 1; i < fired.length; i++) assert.ok(fired[i] - fired[i - 1] >= 2 * H, `dos recordatorios en menos de 2 h: ${hm(fired[i - 1])} y ${hm(fired[i])}`);
});

// ---------------------------------------------------------------- 3) cuándo programar, mantener o cancelar

await test('qué cuenta: pendiente, enviándose, falta confirmar y requiere atención; no borradores, esperando autorización, enviados, descartados ni descartando', () => {
  const list = [
    order(at(9), 'PENDING'), order(at(9), 'NEEDS_CONFIRM'), order(at(9), 'NEEDS_ATTENTION'),
    { ...order(at(9), 'SENDING'), sync: { prevState: 'PENDING' } },
    order(at(9), 'LOCAL_DRAFT'), order(at(9), 'AWAITING_AUTH'), order(at(9), 'SENT'), order(at(9), 'DISCARDED'),
    { ...order(at(9), 'NEEDS_CONFIRM'), sync: { discardRequested: true, attempted: true } },
  ];
  assert.equal(reminderCount(list), 4);
  assert.equal(reminderSince([order(at(11)), order(at(9, 30)), order(at(8), 'SENT')]), at(9, 30));
  assert.equal(reminderSince([order(at(8), 'SENT')]), null);
});

await test('plan: primer pedido sin enviar → programar; sin cambios → mantener; otro pedido → reprogramar con la cantidad nueva', () => {
  const a = order(at(9));
  const p1 = reminderPlan({ now: at(9, 1), orders: [a], prev: null, lang: 'es', permitted: true });
  assert.equal(p1.action, 'SCHEDULE');
  assert.equal(p1.state.count, 1);
  assert.equal(hm(p1.state.slots[0]), '10 11:00');
  const p2 = reminderPlan({ now: at(9, 40), orders: [a], prev: p1.state, lang: 'es', permitted: true });
  assert.equal(p2.action, 'KEEP');
  const p3 = reminderPlan({ now: at(9, 50), orders: [a, order(at(9, 45))], prev: p1.state, lang: 'es', permitted: true });
  assert.equal(p3.action, 'SCHEDULE');
  assert.equal(p3.state.count, 2);
  assert.equal(hm(p3.state.slots[0]), '10 11:00'); // la cadencia sigue desde el más viejo: no se corre por guardar otro
});

await test('plan: cambia el idioma → reprogramar (el texto va en el idioma de la app)', () => {
  const a = order(at(9));
  const p1 = reminderPlan({ now: at(9, 1), orders: [a], prev: null, lang: 'es', permitted: true });
  assert.equal(reminderPlan({ now: at(9, 2), orders: [a], prev: p1.state, lang: 'en', permitted: true }).action, 'SCHEDULE');
});

await test('plan: quedan pocos programados a futuro → se vuelven a programar (siempre hay ~3 días por delante)', () => {
  const a = order(at(9));
  const p1 = reminderPlan({ now: at(9, 1), orders: [a], prev: null, lang: 'es', permitted: true });
  const late = p1.state.slots[REMINDER_MAX_SCHEDULED - REMINDER_TOP_UP_BELOW + 1] + M; // ya pasaron casi todos
  const p2 = reminderPlan({ now: late, orders: [a], prev: p1.state, lang: 'es', permitted: true });
  assert.equal(p2.action, 'SCHEDULE');
  assert.ok(p2.state.slots[0] - lastFired(p1.state.slots, late) >= 2 * H);
});

await test('plan: se cancela al quedar en cero (y no hace nada si no había)', () => {
  const a = order(at(9));
  const p1 = reminderPlan({ now: at(9, 1), orders: [a], prev: null, lang: 'es', permitted: true });
  const sent = { ...a, state: 'SENT' };
  const p2 = reminderPlan({ now: at(10), orders: [sent], prev: p1.state, lang: 'es', permitted: true });
  assert.equal(p2.action, 'CANCEL');
  assert.equal(p2.state, null);
  assert.equal(reminderPlan({ now: at(10), orders: [sent], prev: null, lang: 'es', permitted: true }).action, 'NONE');
});

await test('plan: sin permiso de avisos no se programa nada (y se cancela lo que hubiera)', () => {
  const a = order(at(9));
  assert.equal(reminderPlan({ now: at(9, 1), orders: [a], prev: null, lang: 'es', permitted: false }).action, 'NONE');
  const p1 = reminderPlan({ now: at(9, 1), orders: [a], prev: null, lang: 'es', permitted: true });
  assert.equal(reminderPlan({ now: at(9, 30), orders: [a], prev: p1.state, lang: 'es', permitted: false }).action, 'CANCEL');
});

// ---------------------------------------------------------------- 4) «Un pedido necesita tu atención» sin repetir

await test('atención: avisa el pedido nuevo en atención, una sola vez por pedido y revisión', () => {
  const b = order(at(9), 'NEEDS_ATTENTION', { problems: [{ code: 'insufficient_stock', message: 'No alcanza…' }] });
  const c = order(at(9), 'NEEDS_CONFIRM');
  const d1 = attentionDecision({ orders: [b, c], notified: [], suppress: false });
  assert.deepEqual(d1.notify.map((o) => o.key), [b.key]);
  assert.deepEqual(d1.remember, [attentionId(b)]);
  const d2 = attentionDecision({ orders: [b, c], notified: d1.remember, suppress: false });
  assert.equal(d2.notify.length, 0, 'la misma revisión no vuelve a avisar');
  const b2 = { ...b, revision: b.revision + 1 };
  const d3 = attentionDecision({ orders: [b2, c], notified: d2.remember, suppress: false });
  assert.deepEqual(d3.notify.map((o) => o.key), [b.key], 'una revisión nueva que vuelve a fallar sí avisa');
});

await test('atención: «Reintentar» sin cambiar la revisión y vuelve a fallar igual → no repite', () => {
  const b = order(at(9), 'NEEDS_ATTENTION');
  const d1 = attentionDecision({ orders: [b], notified: [], suppress: false });
  const d2 = attentionDecision({ orders: [{ ...b, state: 'PENDING' }], notified: d1.remember, suppress: false }); // se reintenta
  assert.deepEqual(d2.remember, [attentionId(b)], 'se recuerda mientras siga sin enviarse');
  const d3 = attentionDecision({ orders: [b], notified: d2.remember, suppress: false }); // vuelve a fallar con la misma revisión
  assert.equal(d3.notify.length, 0);
});

await test('atención: no se avisa si el vendedor está mirando o tocó «Sincronizar» (pero queda como avisado)', () => {
  const b = order(at(9), 'NEEDS_ATTENTION');
  const d = attentionDecision({ orders: [b], notified: [], suppress: true });
  assert.equal(d.notify.length, 0);
  assert.deepEqual(d.remember, [attentionId(b)]);
  assert.equal(attentionDecision({ orders: [b], notified: d.remember, suppress: false }).notify.length, 0);
});

await test('atención: enviados y descartados salen de lo recordado; los que se están descartando no avisan', () => {
  const b = order(at(9), 'NEEDS_ATTENTION');
  const d1 = attentionDecision({ orders: [b], notified: [], suppress: false });
  assert.deepEqual(attentionDecision({ orders: [{ ...b, state: 'SENT' }], notified: d1.remember, suppress: false }).remember, []);
  const x = order(at(9), 'NEEDS_ATTENTION', { sync: { discardRequested: true } });
  assert.equal(attentionDecision({ orders: [x], notified: [], suppress: false }).notify.length, 0);
});

// ---------------------------------------------------------------- 5) «Última sincronización: hace X» y el aviso de más de 6 h

await test('hace X: un momento, minutos, horas, días', () => {
  assert.deepEqual(agoParts(at(10), at(10, 0) + 30_000), { unit: 'NOW', count: 0 });
  assert.deepEqual(agoParts(at(10), at(10, 42)), { unit: 'MIN', count: 42 });
  assert.deepEqual(agoParts(at(10), at(17, 5)), { unit: 'HOUR', count: 7 });
  assert.deepEqual(agoParts(at(10, 0, 7), at(10, 0, 10)), { unit: 'DAY', count: 3 });
  assert.deepEqual(agoParts(at(11), at(10)), { unit: 'NOW', count: 0 }, 'un reloj que se atrasa no da negativos');
});

await test('más de 6 h: pedidos esperando señal y sin sincronizar desde que se tomaron → aviso', () => {
  const a = order(at(9));
  assert.equal(staleInfo({ now: at(15, 1), lastOkAt: null, orders: [a] }).stale, true);
  assert.equal(staleInfo({ now: at(15, 0), lastOkAt: null, orders: [a] }).stale, false, 'justo 6 h todavía no');
  assert.equal(STALE_HOURS, 6);
});

await test('más de 6 h: se cuenta desde la última sincronización buena si fue después de tomarlos', () => {
  const a = order(at(9));
  assert.equal(staleInfo({ now: at(16), lastOkAt: at(12), orders: [a] }).stale, false);
  assert.equal(staleInfo({ now: at(18, 30), lastOkAt: at(12), orders: [a] }).stale, true);
  // una sincronización buena de antes de tomar el pedido no lo «tapa»
  assert.equal(staleInfo({ now: at(15, 30), lastOkAt: at(7), orders: [a] }).stale, true);
});

await test('más de 6 h: los que requieren atención, enviados o borradores no cuentan (esperan al vendedor, no a la señal)', () => {
  const list = [order(at(1), 'NEEDS_ATTENTION'), order(at(1), 'SENT'), order(at(1), 'LOCAL_DRAFT'), order(at(1), 'AWAITING_AUTH')];
  const r = staleInfo({ now: at(15), lastOkAt: null, orders: list });
  assert.equal(r.stale, false);
  assert.equal(r.waiting, 0);
  assert.equal(staleInfo({ now: at(15), lastOkAt: null, orders: [order(at(1), 'NEEDS_CONFIRM')] }).stale, true, 'falta confirmar también necesita señal');
});

await test('lo guardado de la sincronización: la buena solo si el servidor respondió; sin nada que mandar, se queda la anterior', () => {
  const i1 = nextSyncInfo(null, { pushed: 3, serverTimeUtc: '2026-12-10T14:00:00Z', attempted: true }, at(10), 'background');
  assert.deepEqual(i1, { lastRunAt: at(10), lastOkAt: at(10), source: 'background' });
  const i2 = nextSyncInfo(i1, { pushed: 0, serverTimeUtc: null, attempted: true }, at(11), 'foreground'); // sin señal
  assert.deepEqual(i2, { lastRunAt: at(11), lastOkAt: at(10), source: 'background' }, 'un intento fallido no cambia quién hizo la última buena');
  const i3 = nextSyncInfo(i2, { pushed: 0, serverTimeUtc: null, attempted: false }, at(12), 'foreground'); // nada que mandar
  assert.deepEqual(i3, i2);
});

// ---------------------------------------------------------------- 6) el backoff del Lote 268 se reinicia al volver la señal

await test('backoff: sin señal espera cada vez más (30 s → 30 min) en automático; al volver la señal se intenta ya y empieza de nuevo', () => {
  let a = order(at(9));
  for (let i = 0; i < 6; i++) a = revertSending(markSending(a), at(10), 'NETWORK');
  assert.equal(a.sync.attempts, 6);
  assert.equal(a.sync.nextAttemptAt, at(10) + backoffMs(6));
  assert.equal(backoffMs(6), 30 * M);
  assert.equal(selectWork([a], { trigger: 'auto', now: at(10, 5), canSubmit: false }).check.length, 0, 'todavía en su espera');
  const r = resetBackoff(a, at(10, 5));
  assert.equal(r.sync.attempts, 0);
  assert.equal(r.sync.nextAttemptAt, 0);
  assert.equal(r.sync.lastError, 'NETWORK', 'la tarjeta sigue diciendo que no llegó hasta el próximo resultado');
  assert.equal(selectWork([r], { trigger: 'auto', now: at(10, 5), canSubmit: false }).check.length, 1, 'al volver la señal sale ya');
  const again = revertSending(markSending(r), at(10, 6), 'NETWORK');
  assert.equal(again.sync.nextAttemptAt - at(10, 6), 30_000, 'si vuelve a fallar, el backoff empieza otra vez en 30 s');
});

await test('backoff: un error del servidor no se reinicia con la señal; sin espera no se toca; enviados tampoco', () => {
  const s = revertSending(markSending(order(at(9))), at(10), 'SERVER');
  assert.equal(resetBackoff(s, at(10, 1)), null);
  assert.equal(resetBackoff(order(at(9)), at(10)), null);
  assert.equal(resetBackoff({ ...order(at(9), 'SENT'), sync: { attempts: 2, nextAttemptAt: at(11) } }, at(10)), null);
});

// ---------------------------------------------------------------- 7) la tarea en segundo plano: qué hace y cuándo se registra

await test('segundo plano: trabajo = pendientes, falta confirmar con revisión nueva, descartes por avisar y esperando autorización', () => {
  const list = [
    order(at(9), 'PENDING'),
    order(at(9), 'NEEDS_CONFIRM', { lastSentRevision: 1, revision: 2 }),
    order(at(9), 'NEEDS_CONFIRM', { lastSentRevision: 2, revision: 2 }), // ya está en el servidor: falta la confirmación del vendedor
    order(at(9), 'NEEDS_ATTENTION'), // espera al vendedor
    order(at(9), 'AWAITING_AUTH'),
    order(at(9), 'LOCAL_DRAFT'),
    { ...order(at(9), 'NEEDS_CONFIRM'), sync: { discardRequested: true, attempted: true } },
    { ...order(at(9), 'PENDING'), sync: { discardRequested: true } }, // nunca salió: se cierra en el teléfono
  ];
  assert.equal(backgroundWorkCount(list), 4);
  assert.equal(shouldRegisterBackground({ hasSession: true, work: 4 }), true);
  assert.equal(shouldRegisterBackground({ hasSession: true, work: 0 }), false);
  assert.equal(shouldRegisterBackground({ hasSession: false, work: 4 }), false);
});

await test('segundo plano: NUNCA solicita (ni con la sesión verificada en modo WINDOW); al frente sí puede', () => {
  assert.equal(autoAuthMethod({ allowSession: BACKGROUND_AUTO.allowSession, ready: 3, planKind: 'SESSION' }), null);
  assert.equal(autoAuthMethod({ allowSession: FOREGROUND_AUTO.allowSession, ready: 3, planKind: 'SESSION' }), 'SESSION');
  assert.equal(autoAuthMethod({ allowSession: true, ready: 3, planKind: 'BIOMETRIC' }), null);
  assert.equal(autoAuthMethod({ allowSession: true, ready: 0, planKind: 'SESSION' }), null);
  // una automática al frente y otra en segundo plano que se juntan: gana lo prudente
  assert.deepEqual(mergeAutoOptions(FOREGROUND_AUTO, BACKGROUND_AUTO), { allowSession: false, source: 'background' });
  assert.deepEqual(mergeAutoOptions(null, FOREGROUND_AUTO), FOREGROUND_AUTO);
  assert.deepEqual(mergeAutoOptions(FOREGROUND_AUTO, FOREGROUND_AUTO), FOREGROUND_AUTO);
});

await test('segundo plano: con el motor del Lote 268 y sin confirmación sube en CHECK (borrador) aunque haya pedidos listos', async () => {
  const a = order(at(9));
  const b = order(at(9, 10), 'NEEDS_CONFIRM', { lastSentRevision: 1, revision: 2 });
  const bodies = [];
  const saved = new Map();
  const auth = autoAuthMethod({ allowSession: BACKGROUND_AUTO.allowSession, ready: 2, planKind: 'SESSION' });
  const r = await runTenantSync(
    {
      now: () => at(10),
      sleep: async () => {},
      push: async (_t, body) => {
        bodies.push(body);
        return { serverTimeUtc: '2026-12-10T14:00:00Z', results: body.orders.map((o) => ({ clientOrderKey: o.clientOrderKey, revision: o.revision, outcome: 'CHECKED', order: { publicId: 'p', number: 'OV-1', status: 'DRAFT', total: 15.61, updatedAtUtc: '2026-12-10T14:00:00Z' }, problems: [] })) };
      },
      save: async (o) => { saved.set(o.key, o); },
      toPush: toPushOrder,
    },
    { tenantId: 1, orders: [a, b], trigger: 'auto', auth: auth ? { authMethod: auth } : null },
  );
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].mode, 'CHECK');
  assert.equal('auth' in bodies[0], false);
  assert.equal(r.submitTried, 0);
  assert.equal(saved.get(a.key).state, 'NEEDS_CONFIRM');
  const info = nextSyncInfo(null, { pushed: r.pushed, serverTimeUtc: r.serverTimeUtc, attempted: true }, at(10), 'background');
  assert.equal(info.lastOkAt, at(10));
});

// ---------------------------------------------------------------- 8) cuándo se sincroniza con la app abierta (el cableado de OfflineProvider)

function fakeDeps({ online = true, active = true } = {}) {
  const runs = [];
  let onOnline = null;
  let onApp = null;
  let tick = null;
  const state = { online, active, stopped: 0 };
  return {
    runs,
    state,
    goOnline: (v) => { state.online = v; onOnline?.(v); },
    app: (s) => { state.active = s === 'active'; onApp?.(s); },
    tick: () => tick?.(),
    deps: {
      isOnline: () => state.online,
      isActive: () => state.active,
      onOnlineChange: (cb) => { onOnline = cb; return () => { onOnline = null; state.stopped++; }; },
      onAppStateChange: (cb) => { onApp = cb; return () => { onApp = null; state.stopped++; }; },
      every: (_ms, cb) => { tick = cb; return () => { tick = null; state.stopped++; }; },
      run: (reason) => runs.push(reason),
    },
  };
}

await test('cableado: al abrir sincroniza una vez', () => {
  const f = fakeDeps();
  wireCatchUp(f.deps, 15 * M);
  assert.deepEqual(f.runs, ['open']);
});

await test('cableado: al volver al frente (de segundo plano o inactiva a activa) sincroniza; quedarse activa no', () => {
  const f = fakeDeps();
  wireCatchUp(f.deps, 15 * M);
  f.app('background');
  f.app('active');
  f.app('inactive');
  f.app('active');
  f.app('active');
  assert.deepEqual(f.runs, ['open', 'foreground', 'foreground']);
});

await test('cableado: al volver la señal sincroniza con «reconnect» (ahí se reinicia el backoff); con señal que sigue, no', () => {
  const f = fakeDeps({ online: false });
  wireCatchUp(f.deps, 15 * M);
  f.goOnline(true);
  f.goOnline(true);
  f.goOnline(false);
  f.goOnline(true);
  assert.deepEqual(f.runs, ['open', 'reconnect', 'reconnect']);
});

await test('cableado: la app arranca creyendo que hay señal, NetInfo dice que no y luego vuelve → una sola sincronización por la señal', () => {
  const f = fakeDeps({ online: true });
  wireCatchUp(f.deps, 15 * M);
  f.goOnline(false);
  f.goOnline(true);
  assert.deepEqual(f.runs, ['open', 'reconnect']);
});

await test('cableado: cada 15 min solo con la app al frente; al desconectar no queda nada escuchando', () => {
  const f = fakeDeps();
  const stop = wireCatchUp(f.deps, 15 * M);
  f.tick();
  f.app('background');
  f.tick();
  assert.deepEqual(f.runs, ['open', 'timer']);
  stop();
  assert.equal(f.state.stopped, 3);
  f.goOnline(false);
  f.goOnline(true);
  f.app('active');
  f.tick();
  assert.deepEqual(f.runs, ['open', 'timer'], 'nada después de desconectar');
});

console.log(`test-sales-background: ${count} grupos OK`);
