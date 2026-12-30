// Prueba de las reglas puras de «Mis pedidos»: cambiar y borrar el pedido propio mientras no se recolecte (2026-12-15, requerimiento 10). Uso: npm run test:ownorders (Node 22+).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OWN_CHANNELS, deleteConfirmKeys, deleteDoneKey, deliveryChanged, isPackMultipleOwn, ownChangeBody, ownFormFrom, ownIssues, ownLineMoney, ownLinesDiscount, ownLinesTotal, ownOutcome, ownPackDiscount, ownRowActions,
  parseQty, stepOwnQty,
} from '../src/utils/ownOrderRules.ts';
import { packsFromUnits, unitsFromPacks } from '../src/utils/salesOrderRules.ts';

// ---------------- botones de la fila (el servidor vuelve a decidir al tocar)
assert.deepEqual(ownRowActions({ status: 'DRAFT' }), { edit: 'EDIT_DRAFT', del: 'DISCARD', locked: null, pendingChange: false });
assert.deepEqual(ownRowActions({ status: 'draft', awaitingAuthorization: true }), { edit: null, del: 'DISCARD', locked: null, pendingChange: false }, 'espera autorización: no se edita');
assert.deepEqual(ownRowActions({ status: 'REQUESTED' }), { edit: 'MODIFY', del: 'CANCEL', locked: null, pendingChange: false });
assert.deepEqual(ownRowActions({ status: 'REQUESTED', hasPendingChange: true }), { edit: null, del: 'CANCEL', locked: null, pendingChange: true });
assert.deepEqual(ownRowActions({ status: 'PARTIAL' }), { edit: null, del: null, locked: 'COLLECTED', pendingChange: false });
assert.deepEqual(ownRowActions({ status: 'SHIPPED' }), { edit: null, del: null, locked: 'COLLECTED', pendingChange: false });
assert.deepEqual(ownRowActions({ status: 'CANCELLED' }), { edit: null, del: null, locked: 'CANCELLED', pendingChange: false });
assert.equal(ownRowActions({ status: null }).locked, 'COLLECTED', 'un estatus desconocido no se toca');

// ---------------- confirmación y aviso
assert.deepEqual(deleteConfirmKeys('CANCEL'), { title: 'SALES_OWN.CONFIRM.CANCEL.TITLE', body: 'SALES_OWN.CONFIRM.CANCEL.BODY', yes: 'SALES_OWN.CONFIRM.CANCEL.YES' });
assert.equal(deleteDoneKey('DELETED'), 'SALES_OWN.DONE.DELETED');
assert.equal(deleteDoneKey('discarded'), 'SALES_OWN.DONE.DISCARDED');
assert.equal(deleteDoneKey('CANCELLED'), 'SALES_OWN.DONE.CANCELLED');
assert.equal(deleteDoneKey(undefined), 'SALES_OWN.DONE.CANCELLED');

// ---------------- cantidades y paquetes
assert.equal(parseQty('6'), 6);
assert.equal(parseQty(' 1,5 '), 1.5);
assert.equal(parseQty('1.2345'), null);
assert.equal(parseQty('abc'), null);
assert.equal(parseQty(''), null);
assert.ok(isPackMultipleOwn(12, 6));
assert.ok(!isPackMultipleOwn(7, 6));
assert.ok(isPackMultipleOwn(7, null));
assert.ok(isPackMultipleOwn(1.5, 0.5));
assert.equal(stepOwnQty(6, 6, 1), 12);
assert.equal(stepOwnQty(7, 6, 1), 12, 'de 7 sube al siguiente paquete');
assert.equal(stepOwnQty(7, 6, -1), 6);
assert.equal(stepOwnQty(6, 6, -1), 6, 'nunca baja de un paquete (quitar es «Quitar»)');
assert.equal(stepOwnQty(3, null, -1), 2);
assert.equal(stepOwnQty(1, null, -1), 1);
// 2026-12-30 (V14 en «Cambiar mi pedido»): Paquetes ⇄ Unidades con el paquete de la línea (own-options conserva packQty)
assert.equal(packsFromUnits('12', 6), '2');
assert.equal(unitsFromPacks('3', 6), '18');
assert.equal(packsFromUnits('7', 6), '', 'no múltiplo: Paquetes vacío');
assert.equal(packsFromUnits(String(stepOwnQty(7, 6, 1)), 6), '2');

// ---------------- el formulario y el cuerpo de POST own-changes
const LINES = [
  { lineId: 11, sku: 'MED-1', name: 'Guantes x 6', qtyOrdered: 12, unitPrice: 2, packQty: 6 },
  { lineId: 12, sku: 'MED-2', name: 'Caja', qtyOrdered: 3, unitPrice: 10 },
  { lineId: 13, sku: 'KIT-1', name: 'Kit', qtyOrdered: 1, unitPrice: 40, isKit: true },
];
const base = ownFormFrom(LINES, { deliveryMode: 'DELIVERY', consigneePublicId: 'loc-1' }, '  Ana Ruiz ');
assert.equal(base.who, 'Ana Ruiz', 'prellenado con quien autorizó el pedido');
assert.equal(base.channel, 'IN_PERSON');
assert.deepEqual(base.delivery, { mode: 'DELIVERY', consigneePublicId: 'loc-1' });
assert.equal(base.lines[0].packQty, 6);
assert.equal(base.lines[1].packQty, null);
assert.deepEqual(OWN_CHANNELS, ['IN_PERSON', 'PHONE', 'MESSAGE', 'EMAIL']);
assert.deepEqual(ownFormFrom([], { deliveryMode: 'PICKUP', consigneePublicId: 'loc-1' }).delivery, { mode: 'PICKUP', consigneePublicId: null });
assert.deepEqual(ownFormFrom([], { deliveryMode: 'DELIVERY', consigneePublicId: null }).delivery, { mode: 'PICKUP', consigneePublicId: null }, 'sin consignatario es recogido');

assert.deepEqual(ownIssues(base), ['nothing', 'reason'], 'sin cambios y sin motivo');
const withReason = { ...base, reason: 'La farmacia pidió menos.' };
assert.deepEqual(ownIssues(withReason), ['nothing']);

const set = (f, lineId, patch) => ({ ...f, lines: f.lines.map((l) => (l.lineId === lineId ? { ...l, ...patch } : l)) });
assert.deepEqual(ownIssues(set(withReason, 11, { quantity: '7' })), ['pack']);
assert.deepEqual(ownIssues(set(withReason, 11, { quantity: '0' })), ['quantity']);
assert.deepEqual(ownIssues(set(withReason, 13, { quantity: '1.5' })), ['kitWhole']);
const allOut = withReason.lines.reduce((f, l) => set(f, l.lineId, { removed: true }), withReason);
assert.deepEqual(ownIssues(allOut), ['allRemoved']);
assert.deepEqual(ownIssues({ ...withReason, who: ' ', delivery: { mode: 'DELIVERY', consigneePublicId: null } }), ['consignee', 'who']);

const changed = set(set(withReason, 11, { quantity: '6' }), 12, { removed: true });
assert.deepEqual(ownIssues(changed), []);
assert.equal(ownLinesTotal(changed), 6 * 2 + 1 * 40);
assert.deepEqual(ownChangeBody(changed, { rowVersion: 'AAAA' }), {
  ops: [{ kind: 'QTY', lineId: 11, quantity: 6 }, { kind: 'REMOVE', lineId: 12 }],
  authorizedByName: 'Ana Ruiz', authorizationChannel: 'IN_PERSON', reason: 'La farmacia pidió menos.', terms: undefined, rowVersion: 'AAAA', allowBackorder: undefined,
});

// la entrega: recogido, otro consignatario y de vuelta al mismo (no es cambio)
const pickup = { ...withReason, delivery: { mode: 'PICKUP', consigneePublicId: null } };
assert.ok(deliveryChanged(pickup));
assert.deepEqual(ownIssues(pickup), []);
const pb = ownChangeBody(pickup, { allowBackorder: true });
assert.deepEqual(pb.ops, [{ kind: 'TERMS' }]);
assert.deepEqual(pb.terms, { deliveryMode: 'PICKUP' });
assert.equal(pb.allowBackorder, true);
const other = { ...withReason, delivery: { mode: 'DELIVERY', consigneePublicId: 'loc-2' } };
assert.deepEqual(ownChangeBody(other).terms, { deliveryMode: 'DELIVERY', consigneePublicId: 'loc-2' });
assert.ok(!deliveryChanged({ ...withReason, delivery: { mode: 'DELIVERY', consigneePublicId: 'loc-1' } }));

// ---------------- errores
assert.equal(ownOutcome({ network: true }), 'network');
assert.equal(ownOutcome({ status: 409, code: 'insufficient_stock' }), 'shortage');
assert.equal(ownOutcome({ status: 422, code: 'status_rule' }), 'other');
assert.equal(ownOutcome(null), 'other');

// ---------------- textos en los dos idiomas
for (const lang of ['es', 'en']) {
  const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_OWN;
  for (const k of ['EDIT', 'CHANGE', 'DELETE', 'LOCKED_COLLECTED', 'PENDING_CHANGE', 'OFFLINE', 'ERROR', 'CHANGE_DONE', 'CHANGE_PENDING']) assert.ok(tr[k], `${lang}: ${k}`);
  for (const a of ['DISCARD', 'CANCEL']) for (const k of ['TITLE', 'BODY', 'YES']) assert.ok(tr.CONFIRM[a][k], `${lang}: CONFIRM.${a}.${k}`);
  for (const r of ['DELETED', 'DISCARDED', 'CANCELLED']) assert.ok(tr.DONE[r].includes('{{number}}'), `${lang}: DONE.${r}`);
  for (const c of OWN_CHANNELS) assert.ok(tr.CHANNEL[c], `${lang}: CHANNEL.${c}`);
  for (const i of ['nothing', 'quantity', 'pack', 'kitWhole', 'allRemoved', 'consignee', 'who', 'reason']) assert.ok(tr.ISSUE[i], `${lang}: ISSUE.${i}`);
}

// ---------------- 2026-12-30 (parte 3, precio por paquete en la oferta): «Cambiar mi pedido» recalcula el descuento con la COPIA del paquete de la línea (O14, O15)
{
  // own-options: unidad $2.00, 3 por $5.00; la línea tiene 7 (descuento $2.00). La segunda es de siempre; la tercera, «solo por paquete» (packQty = múltiplo de la copia)
  const form = ownFormFrom([
    { lineId: 1, sku: 'OF-1', name: 'Guantes', qtyOrdered: 7, unitPrice: 2, packQty: null, discountAmount: 2, offerPackQty: 3, offerPackPrice: 5 },
    { lineId: 2, sku: 'PR-3', name: 'Gasa', qtyOrdered: 2, unitPrice: 3.5, packQty: null },
    { lineId: 3, sku: 'OF-2', name: 'Mascarilla', qtyOrdered: 6, unitPrice: 2, packQty: 3, discountAmount: 2, offerPackQty: 3, offerPackPrice: 5 },
  ], { deliveryMode: 'PICKUP' });
  assert.deepEqual([form.lines[0].offerPackQty, form.lines[0].offerPackPrice, form.lines[0].discountAmount], [3, 5, 2]);
  assert.deepEqual([form.lines[1].offerPackQty, form.lines[1].offerPackPrice, form.lines[1].discountAmount], [null, null, 0], 'una línea de siempre (o un servidor de antes)');
  assert.deepEqual(ownLineMoney(form.lines[0]), { amount: 14, discount: 2, net: 12, packs: 2 });
  assert.deepEqual(ownLineMoney(form.lines[1]), { amount: 7, discount: 0, net: 7, packs: 0 });
  assert.equal(ownLinesTotal(form), 12 + 7 + 10, 'el total proyectado es el NETO');
  assert.equal(ownLinesDiscount(form), 4);
  // O14: de 7 a 9 → neto $15.00, descuento $3.00; O13: a 5 → neto $9.00
  const nine = { ...form, lines: form.lines.map((l) => (l.lineId === 1 ? { ...l, quantity: '9' } : l)) };
  assert.deepEqual(ownLineMoney(nine.lines[0]), { amount: 18, discount: 3, net: 15, packs: 3 });
  assert.deepEqual(ownLineMoney({ ...form.lines[0], quantity: '5' }), { amount: 10, discount: 1, net: 9, packs: 1 });
  assert.deepEqual(ownChangeBody({ ...nine, who: 'Ana', reason: 'Pidió más' }).ops, [{ kind: 'QTY', lineId: 1, quantity: 9 }], 'solo viaja la cantidad: el servidor recalcula');
  // quitada o con la cantidad mal escrita: no suma
  assert.deepEqual(ownLineMoney({ ...form.lines[0], removed: true }), { amount: 0, discount: 0, net: 0, packs: 0 });
  assert.deepEqual(ownLineMoney({ ...form.lines[0], quantity: 'abc' }), { amount: 0, discount: 0, net: 0, packs: 0 });
  // O1 y O2 con la copia de «Mi pedido»
  assert.deepEqual([1, 2, 3, 6, 7].map((q) => ownPackDiscount(q, 2, 3, 5)), [0, 0, 1, 2, 2]);
  assert.equal(300 * 2 - ownPackDiscount(300, 2, 3, 5), 500);
  assert.equal(ownPackDiscount(7, 2, null, null), 0);
  assert.equal(ownPackDiscount(7, 2, 3, null), 0);
  // «solo por paquete»: 7 no es múltiplo del paquete de la copia
  assert.ok(ownIssues({ ...form, who: 'Ana', reason: 'x', lines: form.lines.map((l) => (l.lineId === 3 ? { ...l, quantity: '7' } : l)) }).includes('pack'));
}

console.log('test-own-orders: ok');
