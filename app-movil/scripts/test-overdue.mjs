// Prueba de las reglas puras del VENCIDO en «Nuevo pedido» (Lote 257). Uso: npm run test:overdue (Node 22+).
// Qué chip se pinta con GET /clients/{id}/receivable, cómo se lee el 422 overdue_blocked, cuándo se ofrece «Autorizar y solicitar» y la nota de la pantalla final.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  doneOverdueNote, normalizeDecision, overdueBlockedAction, overdueBlockFrom, overdueChip, parseAmount, OVERDUE_OVERRIDE_PERMISSION,
} from '../src/utils/overdueRules.ts';
import { errorMessage, submitOutcome, toApiError } from '../src/utils/salesOrderRules.ts';

const snapshot = (over = {}) => ({ hasData: true, cutoffDate: '2026-12-05', ageDays: 3, stale: false, ...over });
const receivable = (guard = {}, snap = {}) => ({
  snapshot: snapshot(snap),
  overdue: 1500,
  oldestOverdueDays: 62,
  guard: { effectiveMode: 'BLOCK', overdueCounted: 1234.567, oldestOverdueDays: 45, stale: false, decision: 'BLOCK', message: 'El cliente tiene 1234.57 vencido (la factura más vieja lleva 45 días).', canOverride: false, ...guard },
});

// ---------------- la decisión del servidor
{
  assert.equal(normalizeDecision('BLOCK'), 'BLOCK');
  assert.equal(normalizeDecision('warn'), 'WARN');
  assert.equal(normalizeDecision('NONE'), 'NONE');
  assert.equal(normalizeDecision('OK'), 'NONE', '«OK» se trata como nada que mostrar');
  assert.equal(normalizeDecision(null), 'NONE');
  assert.equal(normalizeDecision('  '), 'NONE');
  assert.equal(normalizeDecision('raro'), 'NONE');
}

// ---------------- el chip del cliente escogido
{
  // BLOCK: rojo, el vencido que cuenta (con gracia, menos créditos) redondeado, días de la guarda, explicación según el permiso
  const block = overdueChip(receivable());
  assert.deepEqual(block, { tone: 'block', amount: 1234.57, oldestDays: 45, stale: false, cutoffDate: '2026-12-05', explain: 'BLOCK' });
  assert.equal(overdueChip(receivable(), true).explain, 'BLOCK_CAN_AUTHORIZE', 'con orders.overdue_override se dice que puede autorizarla');
  assert.equal(overdueChip(receivable({ canOverride: true })).explain, 'BLOCK_CAN_AUTHORIZE', 'el servidor también lo dice (guard.canOverride)');

  // WARN: ámbar, no detiene
  const warn = overdueChip(receivable({ decision: 'WARN', effectiveMode: 'WARN' }));
  assert.equal(warn.tone, 'warn');
  assert.equal(warn.explain, 'WARN');
  assert.equal(overdueChip(receivable({ decision: 'WARN' }), true).explain, 'WARN', 'en WARN no hay nada que autorizar');

  // datos desactualizados: el servidor responde WARN (nunca bloquea) y se avisa
  const stale = overdueChip(receivable({ decision: 'WARN', stale: true }, { stale: true, ageDays: 12 }));
  assert.deepEqual({ tone: stale.tone, stale: stale.stale, explain: stale.explain }, { tone: 'warn', stale: true, explain: 'STALE' });
  assert.equal(overdueChip(receivable({ decision: 'WARN', stale: undefined }, { stale: true })).stale, true, 'sin guard.stale vale el de la foto');
  // si el servidor dijera BLOCK con el dato viejo, se respeta lo que dice (rojo) y se avisa igual
  const odd = overdueChip(receivable({ decision: 'BLOCK', stale: true }));
  assert.equal(odd.tone, 'block');
  assert.equal(odd.stale, true);

  // nada que mostrar
  assert.equal(overdueChip(null), null);
  assert.equal(overdueChip(undefined), null);
  assert.equal(overdueChip({}), null, 'sin guard');
  assert.equal(overdueChip(receivable({ decision: 'NONE' })), null, 'NONE');
  assert.equal(overdueChip(receivable({ decision: 'OK' })), null, 'OK');
  assert.equal(overdueChip(receivable({}, { hasData: false })), null, 'sin reporte de cobros confirmado');
  assert.equal(overdueChip(receivable({ overdueCounted: 0 })), null, 'BLOCK sin monto que cuente');

  // datos que faltan: el monto cae al vencido sin gracia, los días a los del resumen; días negativos no se muestran
  const partial = overdueChip({ snapshot: snapshot(), overdue: 80, oldestOverdueDays: 9, guard: { decision: 'WARN' } });
  assert.deepEqual({ amount: partial.amount, oldestDays: partial.oldestDays }, { amount: 80, oldestDays: 9 });
  assert.equal(overdueChip(receivable({ oldestOverdueDays: null }, {})).oldestDays, 62);
  assert.equal(overdueChip({ guard: { decision: 'BLOCK', overdueCounted: 30, oldestOverdueDays: -1 } }).oldestDays, null);
  assert.equal(overdueChip({ guard: { decision: 'BLOCK', overdueCounted: 30 } }).cutoffDate, null, 'sin foto en la respuesta no hay fecha');
}

// ---------------- el 422 overdue_blocked
{
  const res = { response: { status: 422, data: { title: 'El cliente tiene 1234.56 vencido (la factura más vieja lleva 45 días).', code: 'overdue_blocked', status: 422, errors: { overdue: ['1234.56'], oldestDays: ['45'] } } } };
  const api = toApiError(res);
  assert.equal(submitOutcome(api), 'overdue');
  assert.equal(errorMessage(api), 'El cliente tiene 1234.56 vencido (la factura más vieja lleva 45 días).', 'el mensaje es el título, no el monto del campo');
  assert.deepEqual(overdueBlockFrom(api), { message: 'El cliente tiene 1234.56 vencido (la factura más vieja lleva 45 días).', amount: 1234.56, oldestDays: 45 });

  // en inglés el servidor traduce el título; los campos siguen siendo datos
  const en = toApiError({ response: { status: 422, data: { title: 'The client has 80.00 overdue (the oldest invoice is 9 days past due).', code: 'overdue_blocked', errors: { Overdue: ['80.00'], OldestDays: ['9'] } } } });
  assert.deepEqual(overdueBlockFrom(en), { message: 'The client has 80.00 overdue (the oldest invoice is 9 days past due).', amount: 80, oldestDays: 9 });

  // sin título: la pantalla arma el mensaje con monto y días
  assert.deepEqual(overdueBlockFrom({ code: 'overdue_blocked', errors: { overdue: ['1,000.00'], oldestDays: ['x'] } }), { message: null, amount: 1000, oldestDays: null });
  assert.deepEqual(overdueBlockFrom({ code: 'overdue_blocked' }), { message: null, amount: null, oldestDays: null });

  // otros errores no son el bloqueo
  assert.equal(overdueBlockFrom({ status: 422, code: 'credit_exceeded', title: 'x' }), null);
  assert.equal(overdueBlockFrom(null), null);
  assert.equal(submitOutcome({ status: 422, code: 'credit_exceeded' }), 'credit', 'el crédito sigue igual');
}

// ---------------- ¿se ofrece «Autorizar y solicitar»?
{
  assert.equal(OVERDUE_OVERRIDE_PERMISSION, 'orders.overdue_override');
  assert.equal(overdueBlockedAction(['sales.create', 'orders.overdue_override'], false), 'AUTHORIZE');
  assert.equal(overdueBlockedAction(['sales.create', 'orders.credit_override'], false), 'NONE', 'el permiso del crédito no autoriza el vencido');
  assert.equal(overdueBlockedAction([], false), 'NONE');
  assert.equal(overdueBlockedAction(null, false), 'NONE');
  assert.equal(overdueBlockedAction(['orders.overdue_override'], true), 'NONE', 'ya autorizó en este envío y el servidor lo volvió a detener: no se repite');
}

// ---------------- la pantalla final
{
  assert.equal(doneOverdueNote({ decision: 'WARN', overridden: false }), 'WARN');
  assert.equal(doneOverdueNote({ decision: 'BLOCK', overridden: true }), 'OVERRIDDEN');
  assert.equal(doneOverdueNote({ decision: 'NONE' }), null);
  assert.equal(doneOverdueNote(null), null);
  assert.equal(doneOverdueNote(undefined), null);
}

// ---------------- montos
{
  assert.equal(parseAmount('1234.56'), 1234.56);
  assert.equal(parseAmount('$1,234.5'), 1234.5);
  assert.equal(parseAmount(' 25 '), 25);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount(null), null);
}

// ---------------- los textos existen en los dos idiomas
for (const lang of ['es', 'en']) {
  const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER.OVERDUE;
  for (const k of ['CHIP', 'CHIP_NO_DAYS', 'EXPLAIN_BLOCK', 'EXPLAIN_BLOCK_CAN_AUTHORIZE', 'EXPLAIN_WARN', 'EXPLAIN_STALE', 'STALE', 'STALE_NO_DATE', 'BLOCKED_TITLE',
    'BLOCKED_FALLBACK', 'BLOCKED_FALLBACK_NO_DAYS', 'CAN_AUTHORIZE', 'NO_PERMISSION', 'AUTHORIZE', 'CONFIRM_TITLE', 'CONFIRM_BODY', 'CONFIRM_YES', 'BACK', 'DONE_WARN', 'DONE_OVERRIDDEN']) {
    assert.ok(tr?.[k], `${lang}: SALES_ORDER.OVERDUE.${k}`);
  }
}

console.log('test-overdue: ok');
