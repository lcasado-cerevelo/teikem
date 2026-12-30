// Prueba de las reglas puras de «Mis pedidos»: cambiar y borrar el pedido propio mientras no se recolecte (2026-12-15, requerimiento 10). Uso: npm run test:ownorders (Node 22+).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OWN_CHANNELS, deleteConfirmKeys, deleteDoneKey, deliveryChanged, isPackMultipleOwn, ownChangeBody, ownFormFrom, ownIssues, ownLinesTotal, ownOutcome, ownRowActions,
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

console.log('test-own-orders: ok');
