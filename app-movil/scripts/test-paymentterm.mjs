// Prueba de las reglas puras del cambio de término de pago en la app del vendedor (2026-12-15, requerimiento 2). Uso: npm run test:paymentterm (Node 22+).
// El estado del pedido (pendiente, rechazado con motivo, aprobado, sin respuesta, retirado), la solicitud más reciente por orden (solo las del término), el aviso
// al enviar y el aviso «quedará pendiente de aprobación» del selector de pago.
import assert from 'node:assert/strict';
import { isPaymentTermKind, latestTermByOrder, needsApprovalNotice, paymentTermView, submittedTermNotice } from '../src/utils/paymentTermAuthRules.ts';
import { latestByOrder } from '../src/utils/authRequestRules.ts';

const now = Date.parse('2026-12-15T15:00:00Z');
const base = { kind: 'PAYMENT_TERM', requestedPaymentLabel: 'Crédito (60 días)', clientPaymentLabel: '30 días', requestNote: ' Cliente de 10 años ', expiresAtUtc: '2026-12-17T15:00:00' };

// ---------------- la clase
assert.equal(isPaymentTermKind('payment_term'), true);
assert.equal(isPaymentTermKind('OVERDUE'), false);
assert.equal(isPaymentTermKind(undefined), false);

// ---------------- el estado de la orden
{
  const pending = paymentTermView({ awaitingPaymentTermAuthorization: true, paymentTermAuthorization: { ...base, status: 'PENDING' } }, now);
  assert.deepEqual(pending, { status: 'PENDING', term: 'Crédito (60 días)', client: '30 días', note: 'Cliente de 10 años', expiry: { kind: 'HOURS', hours: 48 } });
  // la lista solo trae la marca: la solicitud de «mis autorizaciones» completa lo demás
  assert.equal(paymentTermView({ awaitingPaymentTermAuthorization: true }, now, { ...base, status: 'PENDING' })?.status, 'PENDING');
  assert.equal(paymentTermView({ awaitingPaymentTermAuthorization: true }, now)?.term, '—');
  const rejected = paymentTermView({ paymentTermAuthorization: { ...base, status: 'REJECTED', decisionNote: 'Sin crédito', decidedByName: 'Sol' } }, now);
  assert.deepEqual(rejected, { status: 'REJECTED', term: 'Crédito (60 días)', client: '30 días', reason: 'Sin crédito', decidedBy: 'Sol' });
  assert.deepEqual(paymentTermView({ paymentTermAuthorization: { ...base, status: 'APPROVED', decidedByName: 'Sol' } }, now), { status: 'APPROVED', term: 'Crédito (60 días)', decidedBy: 'Sol' });
  assert.deepEqual(paymentTermView({ paymentTermAuthorization: { ...base, status: 'EXPIRED' } }, now), { status: 'EXPIRED', term: 'Crédito (60 días)', client: '30 días' });
  assert.equal(paymentTermView({ paymentTermAuthorization: { ...base, status: 'WITHDRAWN' } }, now), null);
  assert.equal(paymentTermView({}, now), null);
  assert.equal(paymentTermView(null, now), null);
  // la de la orden (recién leída) manda sobre la de la lista
  assert.equal(paymentTermView({ paymentTermAuthorization: { ...base, status: 'APPROVED' } }, now, { ...base, status: 'PENDING' })?.status, 'APPROVED');
  // el término sin etiqueta: el código
  assert.equal(paymentTermView({ paymentTermAuthorization: { status: 'PENDING', paymentTerm: 'NET60' } }, now)?.term, 'NET60');
}

// ---------------- la solicitud más reciente por orden (y la del vencido no se mezcla)
{
  const items = [
    { orderPublicId: 'o1', kind: 'PAYMENT_TERM', status: 'WITHDRAWN', requestedAtUtc: '2026-12-15T10:00:00' },
    { orderPublicId: 'o1', kind: 'PAYMENT_TERM', status: 'PENDING', requestedAtUtc: '2026-12-15T12:00:00' },
    { orderPublicId: 'o1', kind: 'OVERDUE', status: 'APPROVED', requestedAtUtc: '2026-12-15T13:00:00' },
    { orderPublicId: 'o2', kind: 'OVERDUE', status: 'PENDING', requestedAtUtc: '2026-12-15T09:00:00' },
  ];
  const term = latestTermByOrder(items);
  assert.equal(term.get('o1')?.status, 'PENDING');
  assert.equal(term.has('o2'), false);
  const overdue = latestByOrder(items);
  assert.equal(overdue.get('o1')?.status, 'APPROVED');
  assert.equal(overdue.get('o2')?.status, 'PENDING');
}

// ---------------- al enviar y al escoger la forma de pago
assert.equal(submittedTermNotice({ awaitingPaymentTermAuthorization: true, paymentTermAuthorization: base }), 'Crédito (60 días)');
assert.equal(submittedTermNotice({ awaitingPaymentTermAuthorization: false, paymentTermAuthorization: base }), null);
assert.equal(submittedTermNotice(null), null);
assert.equal(needsApprovalNotice(true, false), true);
assert.equal(needsApprovalNotice(true, true), false);
assert.equal(needsApprovalNotice(false, false), false);

console.log('test-paymentterm: OK');
