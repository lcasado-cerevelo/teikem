// Prueba de las reglas puras del INFORME DIARIO DE VISITAS en el teléfono (2026-12-15, requerimientos 1, 12 y 14): normalizadores del contrato, estado
// Completa / Pendiente y lo que falta, el cuerpo del PUT armado desde el formulario, los toques (acciones, una opción, − / +, marcas), los mensajes del servidor
// por campo, el resultado de «Someter», la frecuencia de compra, el indicador del guardado y el retraso del guardado automático.
// Uso: npm run test:visitreport (Node 22+).
import assert from 'node:assert/strict';
import {
  toCatalog, toVisitContext, toDailyReport, toDayVisit, stateFromForm, toggleAction, pickOne, showReason, showFollowUp, showCollection, typedQuantity, stepQuantity,
  parseAmount, typedAmount, toggleBrand, hasBrand, addOther, removeCompetitor, othersAt, formBody, localMissing, visitState, followUpIssue, addDays, frequencyLine,
  fieldErrors, submitProblem, pendingVisits, firstPending, dayCounts, saveIndicator, createDebouncer, VR_API, VISIT_ACTIONS, CONTACT_ROLES, NO_ORDER_REASONS,
  AUTOSAVE_MS, orderActions,
} from '../src/fieldroute/visitReportTypes.ts';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CAT = {
  actions: VISIT_ACTIONS.map((code) => ({ code, label: `L-${code}` })),
  contactRoles: CONTACT_ROLES.map((code) => ({ code, label: code })),
  noOrderReasons: NO_ORDER_REASONS.map((code) => ({ code, label: code })),
  competitorPlaces: [{ code: 'PHARMACY_COUNTER', label: 'Recetario' }, { code: 'FLOOR', label: 'Piso' }],
  inventoryCategories: [
    { publicId: id(2), code: 'T', label: 'Tirillas', labels: { es: 'Tirillas' }, sortOrder: 20, isActive: true },
    { publicId: id(1), code: 'M', label: 'Monitores', labels: { es: 'Monitores' }, sortOrder: 10, isActive: true },
    { publicId: id(3), code: 'X', label: 'Vieja', labels: {}, sortOrder: 5, isActive: false },
  ],
  competitorBrands: [{ publicId: id(10), name: 'QC', sortOrder: 10, isActive: true }, { publicId: id(11), name: 'Leader', sortOrder: 20, isActive: true }, { publicId: id(12), name: 'Baja', sortOrder: 1, isActive: false }],
};

// ---------------------------------------------------------------- catálogo
{
  const c = toCatalog(CAT);
  assert.deepEqual(c.categories.map((x) => x.code), ['M', 'T'], 'solo activas y en su orden');
  assert.deepEqual(c.brands.map((x) => x.name), ['QC', 'Leader'], 'marcas activas en su orden');
  assert.equal(c.actions[0].label, 'L-ORDER');
  const empty = toCatalog({});
  assert.deepEqual(empty.actions.map((a) => a.code), [...VISIT_ACTIONS], 'sin catálogo: los códigos conocidos');
  assert.equal(empty.actions[0].label, 'ORDER', 'la etiqueta de respaldo es el código');
  assert.equal(VR_API.visit('a b'), 'sales-field/visit-report/visits/a%20b');
  assert.equal(VR_API.pdf('2026-12-15', 'en-US'), 'sales-field/visit-report/pdf?date=2026-12-15&lang=en');
  assert.equal(VR_API.pdf('2026-12-15', 'es'), 'sales-field/visit-report/pdf?date=2026-12-15&lang=es');
}

// ---------------------------------------------------------------- contexto de la visita (lo que pinta la pantalla)
const CTX_RAW = {
  visit: {
    sessionPublicId: id(90), sessionMode: 'CHECKIN',
    visit: { seq: 2, visitPublicId: id(500), clientPublicId: id(40), clientCode: '1042', clientName: 'Farmacia Norte', arrivedAtUtc: '2026-12-15T13:10:00Z', leftAtUtc: '2026-12-15T13:35:00Z', durationMinutes: 25, durationSource: 'MEASURED', orderCount: 1, orderTotal: 245.5, orderNumbers: ['OV-00012'], untracked: true },
    frequency: { months: 6, orderCount: 5, avgDaysBetween: 21.4, enoughData: true, lastPurchaseDate: '2026-12-01', daysSinceLast: 14, totalAmount: 1200 },
  },
  date: '2026-12-15', reportStatus: 'DRAFT', readOnly: false,
  form: {
    visitPublicId: id(500), saved: false, actions: ['ORDER'], contactRole: 'BUYER', contactName: 'Ana', noOrderReason: null, followUpDate: null, collectionAmount: null, note: null,
    inventory: [{ categoryPublicId: id(1), code: 'M', label: 'Monitores', quantity: 4 }, { categoryPublicId: id(3), code: 'X', label: 'Vieja', quantity: 2 }],
    competitors: [{ place: 'FLOOR', brandPublicId: id(10), name: 'QC', isOther: false }, { place: 'PHARMACY_COUNTER', brandPublicId: null, name: 'Lucky', isOther: true }, { place: 'NOPE', name: 'x' }],
    missing: [], pending: false, updatedAtUtc: null,
  },
  previous: { visitPublicId: id(400), date: '2026-12-08', sellerName: 'Marilyn' },
  contacts: [{ name: 'Ana Rivera', role: 'Compradora' }, { name: ' ', role: null }],
  town: 'Bayamón', hasLinkedOrder: true,
};
{
  const ctx = toVisitContext(CTX_RAW);
  assert.equal(ctx.visit.visitPublicId, id(500));
  assert.equal(ctx.visit.durationSource, 'MEASURED');
  assert.deepEqual(ctx.visit.orderNumbers, ['OV-00012']);
  assert.equal(ctx.visit.frequency.avgDaysBetween, 21.4);
  assert.equal(ctx.form.competitors.length, 2, 'un lugar inválido se descarta');
  assert.equal(ctx.form.competitors[1].isOther, true);
  assert.equal(ctx.contacts.length, 1, 'contactos sin nombre fuera');
  assert.equal(ctx.previous.date, '2026-12-08');
  assert.equal(ctx.readOnly, false);
  assert.equal(toVisitContext({ ...CTX_RAW, readOnly: false, reportStatus: 'SUBMITTED' }).readOnly, true, 'sometido = solo lectura aunque no lo diga');
  assert.equal(toDayVisit({ visitPublicId: id(1), clientName: 'x' }).visitPublicId, id(1), 'también la visita sola');
  assert.equal(toDayVisit({ visit: {} }).frequency, null);
}

// ---------------------------------------------------------------- estado del formulario y toques
{
  const ctx = toVisitContext(CTX_RAW);
  const s = stateFromForm(ctx.form);
  assert.deepEqual(s.actions, ['ORDER']);
  assert.equal(s.quantities[id(1)], '4');
  assert.equal(s.contactName, 'Ana');

  // toggleAction: orden del catálogo; «Tomé orden» quita la razón
  let x = { ...s, actions: [], noOrderReason: 'HAS_STOCK' };
  x = toggleAction(x, 'COLLECTION');
  x = toggleAction(x, 'OFFER');
  assert.deepEqual(x.actions, ['OFFER', 'COLLECTION'], 'en el orden del catálogo');
  assert.equal(x.noOrderReason, 'HAS_STOCK');
  x = toggleAction(x, 'ORDER');
  assert.equal(x.noOrderReason, null, 'con orden no va la razón');
  x = toggleAction(x, 'OFFER');
  assert.deepEqual(x.actions, ['ORDER', 'COLLECTION'], 'tocar otra vez la quita');
  assert.deepEqual(orderActions(['phone_close', 'order', 'ORDER']), ['ORDER', 'PHONE_CLOSE']);

  assert.equal(pickOne(null, 'BUYER'), 'BUYER');
  assert.equal(pickOne('BUYER', 'BUYER'), null, 'tocar la escogida la quita');
  assert.equal(pickOne('BUYER', 'OWNER'), 'OWNER');

  assert.equal(showReason({ actions: [] }, false), true);
  assert.equal(showReason({ actions: [] }, true), false, 'con pedido ligado no se pregunta');
  assert.equal(showReason({ actions: ['ORDER'] }, false), false);
  assert.equal(showFollowUp({ actions: ['FOLLOWUP'] }), true);
  assert.equal(showCollection({ actions: ['OFFER'] }), false);

  // cantidades
  assert.equal(typedQuantity('0012'), '12');
  assert.equal(typedQuantity('1a2b3456789'), '12345', 'solo dígitos, a lo sumo 5');
  assert.equal(typedQuantity(''), '');
  assert.equal(stepQuantity('', 1), '1');
  assert.equal(stepQuantity('', -1), '0', 'vacío con − = 0 (no tiene)');
  assert.equal(stepQuantity('0', -1), '0', 'nunca negativo');
  assert.equal(stepQuantity('99999', 1), '99999', 'tope');
  assert.equal(stepQuantity('4', 1), '5');

  // monto
  assert.deepEqual(parseAmount(''), { value: null, bad: false });
  assert.deepEqual(parseAmount('$1,250.50'), { value: 1250.5, bad: false });
  assert.equal(parseAmount('12.345').bad, true);
  assert.equal(parseAmount('abc').bad, true);
  assert.equal(parseAmount('1000000').bad, true, 'menor de 1,000,000');
  assert.equal(typedAmount('12a.3.45'), '12.34');
  assert.equal(typedAmount('250'), '250');

  // marcas
  const QC = { publicId: id(10), name: 'QC', sortOrder: 10 };
  let c = toggleBrand([], 'FLOOR', QC);
  assert.equal(hasBrand(c, 'FLOOR', id(10)), true);
  assert.equal(hasBrand(c, 'PHARMACY_COUNTER', id(10)), false, 'cada lugar aparte');
  c = toggleBrand(c, 'PHARMACY_COUNTER', QC);
  assert.equal(c.length, 2);
  c = toggleBrand(c, 'FLOOR', QC);
  assert.equal(c.length, 1, 'tocar otra vez la quita');
  c = addOther(c, 'FLOOR', '  Lucky ');
  c = addOther(c, 'FLOOR', 'lucky');
  assert.equal(othersAt(c, 'FLOOR').length, 1, 'otra repetida (sin mayúsculas) no se duplica');
  assert.equal(othersAt(c, 'FLOOR')[0].name, 'Lucky');
  assert.equal(addOther(c, 'FLOOR', '   ').length, c.length, 'vacía no cambia nada');
  c = addOther(c, 'FLOOR', 'qc', [QC]);
  assert.equal(hasBrand(c, 'FLOOR', id(10)), true, 'si está en el catálogo se marca esa');
  c = removeCompetitor(c, othersAt(c, 'FLOOR')[0]);
  assert.equal(othersAt(c, 'FLOOR').length, 0);
  assert.equal(addOther([], 'FLOOR', 'x'.repeat(80))[0].name.length, 60);
}

// ---------------------------------------------------------------- cuerpo del PUT
{
  const catalog = toCatalog(CAT);
  const ctx = toVisitContext(CTX_RAW);
  const s = stateFromForm(ctx.form);
  const b = formBody(s, true, catalog);
  assert.deepEqual(b.actions, ['ORDER']);
  assert.deepEqual(b.inventory, [{ categoryId: id(1), quantity: 4 }], 'la categoría inactiva (X) no se manda');
  assert.deepEqual(b.competitors, [{ place: 'FLOOR', brandId: id(10) }, { place: 'PHARMACY_COUNTER', otherName: 'Lucky' }]);
  assert.equal(b.noOrderReason, null);
  assert.equal(b.collectionAmount, null);
  assert.equal(b.note, null);
  assert.equal(b.contactName, 'Ana');

  // sin orden: va la razón; la fecha solo con Seguimiento; el monto solo con cobro y si se entiende
  let x = { ...s, actions: ['FOLLOWUP', 'COLLECTION'], noOrderReason: 'EVALUATING', followUpDate: '2026-12-22', collectionText: '300.5', note: '  llamar el lunes  ', contactName: '   ' };
  let y = formBody(x, false, catalog);
  assert.equal(y.noOrderReason, 'EVALUATING');
  assert.equal(y.followUpDate, '2026-12-22');
  assert.equal(y.collectionAmount, 300.5);
  assert.equal(y.note, 'llamar el lunes');
  assert.equal(y.contactName, null, 'nombre en blanco = null');
  y = formBody({ ...x, actions: ['COLLECTION'] }, false, catalog);
  assert.equal(y.followUpDate, null, 'sin Seguimiento no va la fecha');
  y = formBody({ ...x, actions: ['FOLLOWUP'] }, false, catalog);
  assert.equal(y.collectionAmount, null, 'sin cobro no va el monto');
  y = formBody({ ...x, collectionText: '12.345' }, false, catalog);
  assert.equal(y.collectionAmount, null, 'monto que no se entiende no se manda (la pantalla lo avisa)');
  y = formBody({ ...x, noOrderReason: 'EVALUATING' }, true, catalog);
  assert.equal(y.noOrderReason, null, 'con pedido ligado no va la razón (el servidor daría 400)');
  y = formBody({ ...x, followUpDate: '2026-1' }, false, catalog);
  assert.equal(y.followUpDate, null, 'fecha a medio escribir no se manda');
  y = formBody({ ...x, quantities: { [id(1)]: '', [id(2)]: '0' } }, false, catalog);
  assert.deepEqual(y.inventory, [{ categoryId: id(2), quantity: 0 }], 'vacío = sin contestar; 0 sí se manda');
  assert.equal(formBody({ ...x, note: 'n'.repeat(1200) }, false, null).note.length, 1000, 'tope de la nota');
  assert.equal(formBody(x, false, null).inventory.length, 2, 'sin catálogo no filtra');
}

// ---------------------------------------------------------------- lo que falta y el estado de la visita
{
  assert.deepEqual(localMissing({ actions: [], contactRole: null, noOrderReason: null }, false), ['ACTIONS', 'CONTACT_ROLE', 'NO_ORDER_REASON']);
  assert.deepEqual(localMissing({ actions: ['OFFER'], contactRole: 'BUYER', noOrderReason: null }, false), ['NO_ORDER_REASON']);
  assert.deepEqual(localMissing({ actions: ['OFFER'], contactRole: 'BUYER', noOrderReason: null }, true), [], 'con pedido ligado no pide razón');
  assert.deepEqual(localMissing({ actions: ['ORDER'], contactRole: 'NOBODY', noOrderReason: null }, false), []);
  assert.equal(visitState({ pending: true, missing: ['FORM'] }), 'PENDING');
  assert.equal(visitState({ pending: false, missing: [] }), 'COMPLETE');

  assert.equal(followUpIssue('2026-12-14', '2026-12-15'), 'BEFORE');
  assert.equal(followUpIssue('2027-12-16', '2026-12-15'), null, '366 días es el tope');
  assert.equal(followUpIssue('2027-12-17', '2026-12-15'), 'TOO_FAR');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
}

// ---------------------------------------------------------------- frecuencia
{
  assert.deepEqual(frequencyLine({ months: 6, orderCount: 5, avgDaysBetween: 21.4, enoughData: true, lastPurchaseDate: '2026-12-01', daysSinceLast: 14, totalAmount: 1 }), { kind: 'EVERY', days: 21, sinceDays: 14 });
  assert.deepEqual(frequencyLine({ months: 6, orderCount: 1, avgDaysBetween: null, enoughData: false, lastPurchaseDate: '2026-10-01', daysSinceLast: 75, totalAmount: 1 }), { kind: 'NOT_ENOUGH', sinceDays: 75 });
  assert.deepEqual(frequencyLine({ months: 6, orderCount: 0, avgDaysBetween: null, enoughData: false, lastPurchaseDate: null, daysSinceLast: null, totalAmount: 0 }), { kind: 'NEVER' });
  assert.deepEqual(frequencyLine(null), { kind: 'NOT_ENOUGH', sinceDays: null });
}

// ---------------------------------------------------------------- mensajes del servidor
{
  const e = fieldErrors({ status: 400, title: 'Datos inválidos.', errors: { noOrderReason: ['La razón de no orden solo va cuando no hubo orden.'] } });
  assert.deepEqual(e, { noOrderReason: 'La razón de no orden solo va cuando no hubo orden.' }, 'el mensaje EXACTO bajo su campo');
  assert.deepEqual(fieldErrors({ status: 400, errors: { '$.inventory[0].quantity': ['La cantidad del inventario debe ser un número entero entre 0 y 99999.'] } }), { inventory: 'La cantidad del inventario debe ser un número entero entre 0 y 99999.' });
  assert.deepEqual(fieldErrors({ status: 400, errors: { FollowUpDate: ['x'] } }), { followUpDate: 'x' }, 'sin importar mayúsculas');
  assert.deepEqual(fieldErrors({ status: 400, errors: { raro: ['y'] } }), { general: 'y' });
  assert.deepEqual(fieldErrors({ status: 400, title: 'Algo' }), { general: 'Algo' });
  assert.deepEqual(fieldErrors({ network: true }), {});

  const msg = 'Quedan visitas por completar (2): Farmacia Norte, Farmacia Sur.';
  assert.deepEqual(submitProblem({ status: 400, title: msg, errors: { pending: [msg], visits: [id(1), id(2)] } }), { kind: 'PENDING', message: msg, visitIds: [id(1), id(2)] });
  assert.deepEqual(submitProblem({ status: 409, title: 'El informe de este día ya está sometido.' }), { kind: 'CONFLICT', message: 'El informe de este día ya está sometido.' });
  assert.deepEqual(submitProblem({ status: 400, title: 'Datos inválidos.', errors: { date: ['Este día no tiene visitas ni pedidos: no hay nada que someter.'] } }), { kind: 'OTHER', message: 'Este día no tiene visitas ni pedidos: no hay nada que someter.' });
  assert.deepEqual(submitProblem({ network: true }), { kind: 'NETWORK' });
}

// ---------------------------------------------------------------- informe del día: pendientes
{
  const form = (pending, missing = []) => ({ visitPublicId: '', saved: !pending, actions: [], pending, missing });
  const r = toDailyReport({
    date: '2026-12-15', status: 'DRAFT', statusLabel: 'Borrador', canEdit: true,
    summary: { visitCount: 3, orderCount: 1, orderTotal: 245.5, towns: ['Bayamón'] },
    visits: [
      { day: { visit: { visitPublicId: id(1), clientName: 'A', seq: 1 } }, form: form(false) },
      { day: { visit: { visitPublicId: id(2), clientName: 'B', seq: 2 } }, form: form(true, ['FORM']) },
      { day: { visit: { visitPublicId: id(3), clientName: 'C', seq: 3 } }, form: form(true, ['CONTACT_ROLE']) },
      { day: { visit: {} }, form: form(true) },
    ],
    orders: [{ orderPublicId: id(7), number: 'OV-1', clientName: 'A', total: 245.5, visitPublicId: null }],
    pendingVisitIds: [id(2), id(3)],
  });
  assert.equal(r.visits.length, 3, 'sin id se descarta');
  assert.equal(r.summary.orderTotal, 245.5);
  assert.equal(r.orders[0].visitPublicId, null);
  assert.deepEqual(dayCounts(r), { complete: 1, pending: 2 });
  assert.deepEqual(pendingVisits(r).map((v) => v.day.clientName), ['B', 'C'], 'en su orden');
  assert.equal(firstPending(r), id(2));
  const done = { ...r, visits: [r.visits[0]], pendingVisitIds: [] };
  assert.equal(firstPending(done), null);
  assert.equal(firstPending(done, [id(1)]), id(1), 'las que dice el servidor al someter cuentan');
  assert.equal(toDailyReport({ status: 'SUBMITTED' }).canEdit, false, 'sometido sin canEdit = no se cambia');
}

// ---------------------------------------------------------------- indicador del guardado
{
  const base = { online: true, saving: false, dirty: false, failed: false, everSaved: false };
  assert.equal(saveIndicator(base), 'IDLE');
  assert.equal(saveIndicator({ ...base, saving: true }), 'SAVING');
  assert.equal(saveIndicator({ ...base, dirty: true }), 'SAVING', 'esperando el retraso ya dice «Guardando…»');
  assert.equal(saveIndicator({ ...base, dirty: true, online: false }), 'OFFLINE');
  assert.equal(saveIndicator({ ...base, online: false, everSaved: true }), 'SAVED', 'sin señal pero sin cambios: guardado');
  assert.equal(saveIndicator({ ...base, dirty: true, failed: true }), 'ERROR');
  assert.equal(saveIndicator({ ...base, everSaved: true }), 'SAVED');
}

// ---------------------------------------------------------------- retraso del guardado (relojes falsos)
{
  let now = 0;
  const timers = [];
  const fake = {
    set: (fn, ms) => { const t = { fn, at: now + ms, live: true }; timers.push(t); return t; },
    clear: (t) => { t.live = false; },
  };
  const advance = (ms) => { now += ms; for (const t of timers) if (t.live && t.at <= now) { t.live = false; t.fn(); } };
  let calls = 0;
  const d = createDebouncer(() => { calls += 1; }, AUTOSAVE_MS, fake);
  assert.equal(AUTOSAVE_MS, 800);
  d.schedule();
  advance(500);
  d.schedule(); // otro toque: vuelve a empezar
  advance(500);
  assert.equal(calls, 0, 'todavía no: el segundo toque reinició la espera');
  advance(300);
  assert.equal(calls, 1, '800 ms después del último toque');
  assert.equal(d.pending(), false);
  assert.equal(d.flush(), false, 'nada programado: flush no hace nada');
  d.schedule();
  assert.equal(d.flush(), true, 'al salir se guarda ya');
  assert.equal(calls, 2);
  advance(1000);
  assert.equal(calls, 2, 'y no otra vez');
  d.schedule();
  d.cancel();
  advance(1000);
  assert.equal(calls, 2, 'cancelado no guarda');
}

console.log('test-visit-report: OK');
