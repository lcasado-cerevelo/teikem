// Prueba de las reglas puras de «Pedir autorización» por facturas vencidas (Lote 258). Uso: npm run test:authrequest (Node 22+).
// Cómo se lee el 422 overdue_blocked con los campos nuevos, qué se ofrece (pedir, ya pendiente, autorizar, nada), la nota, «Vence en N h», el estado de la orden
// (pendiente, rechazada con motivo, vencida) y qué abre un renglón de «Mis pedidos».
import assert from 'node:assert/strict';
import {
  AUTH_NOTE_MAX, authBlockExtras, authNoteError, authRequestBody, blockedOffer, expiryView, latestByOrder, normalizeAuthStatus, orderAuthView, parseUtc, promiseKey,
  rowOpens,
} from '../src/utils/authRequestRules.ts';
import { overdueBlockFrom } from '../src/utils/overdueRules.ts';
import { errorMessage, submitOutcome, toApiError } from '../src/utils/salesOrderRules.ts';

const blocked = (extra = {}) => ({
  status: 422,
  code: 'overdue_blocked',
  title: 'El cliente tiene 2410.50 vencido (la factura más vieja lleva 47 días).',
  errors: { overdue: ['2410.50'], oldestDays: ['47'], ...extra },
});
const PENDING_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PROMISE_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

// ---------------- el estado de la solicitud
{
  assert.equal(normalizeAuthStatus('PENDING'), 'PENDING');
  assert.equal(normalizeAuthStatus(' rejected '), 'REJECTED');
  assert.equal(normalizeAuthStatus('EXPIRED'), 'EXPIRED');
  assert.equal(normalizeAuthStatus('withdrawn'), 'WITHDRAWN');
  assert.equal(normalizeAuthStatus('APPROVED'), 'APPROVED');
  assert.equal(normalizeAuthStatus(''), null);
  assert.equal(normalizeAuthStatus(null), null);
  assert.equal(normalizeAuthStatus('OTRO'), null);
}

// ---------------- el 422 overdue_blocked con los campos del Lote 258
{
  // se puede pedir
  const can = authBlockExtras(blocked({ canRequestAuthorization: ['true'] }));
  assert.deepEqual(can, { canRequest: true, pendingRequestId: null, activePromise: null });
  // los campos de antes no cambian (lo sigue leyendo overdueRules)
  assert.deepEqual(overdueBlockFrom(blocked({ canRequestAuthorization: ['true'] })), { message: blocked().title, amount: 2410.5, oldestDays: 47 });
  // «false» o ausente (servidor anterior) = no se puede
  assert.equal(authBlockExtras(blocked({ canRequestAuthorization: ['false'] })).canRequest, false);
  assert.equal(authBlockExtras(blocked()).canRequest, false, 'sin el campo (servidor del Lote 257) no se ofrece pedir');
  assert.equal(authBlockExtras(blocked({ canRequestAuthorization: ['True'] })).canRequest, true, 'sin distinguir mayúsculas');
  // ya hay una pendiente: no se puede pedir otra aunque dijera true
  const pend = authBlockExtras(blocked({ canRequestAuthorization: ['false'], pendingRequestId: [PENDING_ID] }));
  assert.deepEqual(pend, { canRequest: false, pendingRequestId: PENDING_ID, activePromise: null });
  assert.equal(authBlockExtras(blocked({ canRequestAuthorization: ['true'], pendingRequestId: [PENDING_ID] })).canRequest, false);
  // la promesa de pago vigente que no alcanza: fecha y lo que queda (con o sin formato de dinero)
  const prom = authBlockExtras(blocked({ canRequestAuthorization: ['true'], activeAuthorization: [PROMISE_ID], activeAuthorizationValidUntil: ['2026-12-15'], activeAuthorizationRemaining: ['$1,250.00'] }));
  assert.deepEqual(prom.activePromise, { id: PROMISE_ID, validUntil: '2026-12-15', remaining: 1250 });
  assert.equal(promiseKey(prom.activePromise), 'PROMISE_FULL');
  // sin lo que queda (otra orden la consumió mientras tanto)
  const raced = authBlockExtras(blocked({ canRequestAuthorization: ['true'], activeAuthorization: [PROMISE_ID], activeAuthorizationValidUntil: ['2026-12-15'] }));
  assert.deepEqual(raced.activePromise, { id: PROMISE_ID, validUntil: '2026-12-15', remaining: null });
  assert.equal(promiseKey(raced.activePromise), 'PROMISE_NO_REMAINING');
  // fecha rara o ausente
  assert.equal(promiseKey(authBlockExtras(blocked({ activeAuthorization: [PROMISE_ID], activeAuthorizationValidUntil: ['15/12/2026'] })).activePromise), 'PROMISE_NO_DATE');
  // sin el id no hay promesa aunque vengan la fecha y el monto
  assert.equal(authBlockExtras(blocked({ activeAuthorizationValidUntil: ['2026-12-15'], activeAuthorizationRemaining: ['10'] })).activePromise, null);
  // nombres con «$.» o en otra caja, como los manda ASP.NET a veces
  assert.equal(authBlockExtras(blocked({ '$.CanRequestAuthorization': ['true'] })).canRequest, true);
  // otro error: null
  assert.equal(authBlockExtras({ status: 422, code: 'credit_exceeded', errors: {} }), null);
  assert.equal(authBlockExtras(null), null);
  // el 422 se sigue clasificando como «overdue» y su mensaje es el título (los campos nuevos son datos, no mensajes)
  const axiosLike = { response: { status: 422, data: blocked({ canRequestAuthorization: ['true'], pendingRequestId: [PENDING_ID] }) } };
  const api = toApiError(axiosLike);
  assert.equal(submitOutcome(api), 'overdue');
  assert.equal(errorMessage(api), blocked().title);
  assert.equal(authBlockExtras(api).pendingRequestId, PENDING_ID);
}

// ---------------- qué se ofrece en el aviso del bloqueo
{
  const can = { canRequest: true, pendingRequestId: null, activePromise: null };
  const cannot = { canRequest: false, pendingRequestId: null, activePromise: null };
  const pend = { canRequest: false, pendingRequestId: PENDING_ID, activePromise: null };
  assert.equal(blockedOffer(can, false), 'REQUEST', 'sin el permiso: «Pedir autorización»');
  assert.equal(blockedOffer(can, true), 'AUTHORIZE', 'con orders.overdue_override se autoriza a sí mismo (Lote 257): no se pide');
  assert.equal(blockedOffer(pend, false), 'PENDING', 'ya hay una pendiente');
  assert.equal(blockedOffer(pend, true), 'PENDING', 'con una pendiente ni quien autoriza la solicita por aquí (la decide en la cola)');
  assert.equal(blockedOffer(cannot, false), 'NONE');
  assert.equal(blockedOffer(null, false), 'NONE', 'servidor anterior: solo el mensaje');
  assert.equal(blockedOffer(null, true), 'AUTHORIZE');
}

// ---------------- la nota para quien autoriza
{
  assert.equal(AUTH_NOTE_MAX, 500);
  assert.equal(authNoteError(''), null, 'la nota es opcional');
  assert.equal(authNoteError('x'.repeat(500)), null);
  assert.equal(authNoteError('x'.repeat(501)), 'TOO_LONG');
  assert.equal(authNoteError(`  ${'x'.repeat(500)}  `), null, 'los espacios de las orillas no cuentan');
  assert.deepEqual(authRequestBody('  el cliente paga el viernes '), { note: 'el cliente paga el viernes' });
  assert.deepEqual(authRequestBody('   '), {}, 'vacía no viaja');
}

// ---------------- «Vence en N h»
{
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.deepEqual(expiryView('2026-12-10T12:00:00Z', now), { kind: 'HOURS', hours: 48 });
  assert.deepEqual(expiryView('2026-12-10T11:30:00Z', now), { kind: 'HOURS', hours: 48 }, 'se redondea hacia arriba (47.5 → 48)');
  assert.deepEqual(expiryView('2026-12-08T13:00:00Z', now), { kind: 'HOURS', hours: 1 });
  assert.deepEqual(expiryView('2026-12-08T12:59:00Z', now), { kind: 'UNDER_HOUR' });
  assert.deepEqual(expiryView('2026-12-08T11:50:00Z', now), { kind: 'ANY_MOMENT' }, 'ya pasó: el trabajo programado la marca en minutos');
  assert.deepEqual(expiryView('2026-12-10T12:00:00', now), { kind: 'HOURS', hours: 48 }, 'sin «Z» es UTC (DateTime del servidor)');
  assert.equal(expiryView(null, now), null);
  assert.equal(expiryView('mañana', now), null);
  assert.equal(parseUtc('2026-12-08T12:00:00+00:00'), now);
  assert.equal(parseUtc(''), null);
}

// ---------------- el estado de la orden (detalle, lista y al retomar el pedido)
{
  const now = Date.parse('2026-12-08T12:00:00Z');
  const pendingOrder = {
    status: 'DRAFT', awaitingAuthorization: true,
    authorization: { status: 'PENDING', expiresAtUtc: '2026-12-09T12:00:00Z', requestNote: ' el cliente paga el viernes ', decisionNote: null, decidedByName: null },
  };
  assert.deepEqual(orderAuthView(pendingOrder, now), { status: 'PENDING', expiry: { kind: 'HOURS', hours: 24 }, note: 'el cliente paga el viernes', canWithdraw: true });
  // la lista solo trae awaitingAuthorization: pendiente sin caducidad hasta que llegue la solicitud
  assert.deepEqual(orderAuthView({ status: 'DRAFT', awaitingAuthorization: true }, now), { status: 'PENDING', expiry: null, note: null, canWithdraw: true });
  // con la solicitud de …?mine=true (canWithdraw del servidor)
  assert.deepEqual(
    orderAuthView({ status: 'DRAFT', awaitingAuthorization: true }, now, { status: 'PENDING', expiresAtUtc: '2026-12-08T20:00:00Z', canWithdraw: false }),
    { status: 'PENDING', expiry: { kind: 'HOURS', hours: 8 }, note: null, canWithdraw: false },
  );
  // rechazada: el motivo y quién
  const rejected = { status: 'DRAFT', awaitingAuthorization: false, authorization: { status: 'REJECTED', decisionNote: 'Primero que pague la factura de octubre.', decidedByName: 'Luis Pérez' } };
  assert.deepEqual(orderAuthView(rejected, now), { status: 'REJECTED', reason: 'Primero que pague la factura de octubre.', decidedBy: 'Luis Pérez' });
  assert.deepEqual(orderAuthView({ ...rejected, authorization: { status: 'REJECTED', decisionNote: '  ' } }, now), { status: 'REJECTED', reason: null, decidedBy: null });
  // vencida
  assert.deepEqual(orderAuthView({ status: 'DRAFT', authorization: { status: 'EXPIRED' } }, now), { status: 'EXPIRED' });
  // aprobada o retirada: nada que decir
  assert.equal(orderAuthView({ status: 'DRAFT', authorization: { status: 'WITHDRAWN' } }, now), null);
  assert.equal(orderAuthView({ status: 'REQUESTED', authorization: { status: 'APPROVED' } }, now), null);
  // ya no es borrador: ni el rechazo ni el vencimiento importan
  assert.equal(orderAuthView({ status: 'REQUESTED', authorization: { status: 'REJECTED', decisionNote: 'x' } }, now), null);
  assert.equal(orderAuthView({ status: 'CANCELLED', awaitingAuthorization: true }, now), null);
  assert.equal(orderAuthView(null, now), null);
  // la solicitud de la lista manda sobre la de la orden (más fresca)
  assert.deepEqual(orderAuthView({ status: 'DRAFT', authorization: { status: 'PENDING' } }, now, { status: 'EXPIRED' }), { status: 'EXPIRED' });
}

// ---------------- la más reciente por orden y qué abre cada renglón
{
  const items = [
    { orderPublicId: 'A', status: 'REJECTED', requestedAtUtc: '2026-12-01T10:00:00Z' },
    { orderPublicId: 'A', status: 'PENDING', requestedAtUtc: '2026-12-07T10:00:00Z' },
    { orderPublicId: 'B', status: 'EXPIRED', requestedAtUtc: '2026-12-02T10:00:00Z' },
    { orderPublicId: null, status: 'PENDING', requestedAtUtc: '2026-12-08T10:00:00Z' },
  ];
  const m = latestByOrder(items);
  assert.equal(m.size, 2);
  assert.equal(m.get('A').status, 'PENDING');
  assert.equal(m.get('B').status, 'EXPIRED');
  assert.equal(latestByOrder(null).size, 0);

  assert.equal(rowOpens({ status: 'DRAFT' }), 'WIZARD');
  assert.equal(rowOpens({ status: 'DRAFT', awaitingAuthorization: true }), 'DETAIL', 'la orden pendiente no se edita: se abre su detalle');
  assert.equal(rowOpens({ status: 'REQUESTED' }), 'DETAIL');
  assert.equal(rowOpens({ status: 'draft', awaitingAuthorization: false }), 'WIZARD');
}

console.log('authRequestRules: todas las pruebas pasan');
