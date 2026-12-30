// Prueba de las reglas puras del PEDIDO SIN CONEXIÓN en la app del vendedor (Lote 267: descarga y pedido local). Uso: npm run test:offlinesales (Node 22+).
// Antigüedad de la descarga (aviso 12 h, bloqueo 72 h o lo de la compañía), cuándo se descarga sola, el modo del asistente, los estados del pedido en el teléfono,
// la clave y la revisión, el armado de lo que viajará al servidor (Lote 268), el total y el crédito estimados, el catálogo de un cliente con lo descargado
// (precio general + su excepción, igual que el catálogo del servidor), los consignatarios, el vencido, la búsqueda en la cartera y la migración de las tablas.
process.env.TZ = 'America/Puerto_Rico';
import assert from 'node:assert/strict';
import {
  AUTO_REFRESH_HOURS, SALES_CATALOG_VERSION, canStartLocalOrder, canTransition, catalogAge, catalogOutdated, clientCatalog, packRuleFor, clientForOrder, consigneeOptions, creditEstimate, downloadDue, downloadPercent,
  estimateTotals, foldText, isEditable, isUnsent, localModeFor, LOCAL_STATES, lookupOptions, markReady, newLocalOrder, nextCursor, pendingTotalFor, receivableFromSync,
  resumeLocal, reviseLocalOrder, sameContent, searchClients, signatureData, sortLocalOrders, taxRatesOf, toPushOrder, unsentCount, unsentNoticeKey,
} from '../src/utils/offlineSalesRules.ts';
import { localOrderToRow, migrationStatements, rowToLocalOrder, SALES_INDEXES, SALES_TABLES } from '../src/offline/salesSchema.ts';
import { overdueChip } from '../src/utils/overdueRules.ts';
import { fixedChoice, paymentView } from '../src/utils/paymentOptionsRules.ts';
import { cartSummary, emptyWizard, firstInvalidStep, packOf, setCartQuantity, stepCartQuantity } from '../src/utils/salesOrderRules.ts';

const H = 3_600_000;
const T0 = Date.parse('2026-12-09T12:00:00Z');
const info = (hoursAgo, meta = {}) => ({ meta: { maxAgeHours: 72, warnAgeHours: 12, ...meta }, downloadedAt: T0 - hoursAgo * H, catalogVersion: SALES_CATALOG_VERSION, clients: 3, products: 5, prices: 2 });
let count = 0;
const test = (name, fn) => {
  try {
    fn();
    count++;
  } catch (e) {
    console.error(`FALLA: ${name}`);
    throw e;
  }
};

// ---------------- antigüedad de la descarga (D4)
test('antigüedad', () => {
  assert.equal(catalogAge(null, T0).level, 'NONE');
  assert.equal(catalogAge(undefined, T0).hours, 0);
  const fresh = catalogAge(info(3.5), T0);
  assert.deepEqual([fresh.level, fresh.hours, fresh.warnAt, fresh.maxAt], ['FRESH', 3, 12, 72]);
  assert.equal(catalogAge(info(11.99), T0).level, 'FRESH');
  assert.equal(catalogAge(info(12), T0).level, 'WARN', 'aviso desde las 12 h');
  assert.equal(catalogAge(info(71.9), T0).level, 'WARN');
  assert.equal(catalogAge(info(72), T0).level, 'BLOCKED', 'bloqueo a las 72 h');
  assert.equal(catalogAge(info(80), T0).hours, 80);
  // horas de la compañía (salesOfflineMaxAgeHours, 1..720)
  assert.equal(catalogAge(info(25, { maxAgeHours: 24 }), T0).level, 'BLOCKED');
  assert.equal(catalogAge(info(7, { maxAgeHours: 8 }), T0).level, 'FRESH');
  assert.equal(catalogAge(info(8, { maxAgeHours: 8 }), T0).level, 'BLOCKED', 'con un límite menor que el aviso, se bloquea sin pasar por el aviso');
  assert.equal(catalogAge(info(8, { maxAgeHours: 8 }), T0).warnAt, 8);
  assert.equal(catalogAge(info(100, { maxAgeHours: 720 }), T0).level, 'WARN');
  // sin dato o fuera de rango: 12 y 72
  assert.equal(catalogAge(info(73, { maxAgeHours: 0 }), T0).level, 'BLOCKED');
  assert.equal(catalogAge(info(73, { maxAgeHours: 9999 }), T0).maxAt, 72);
  assert.equal(catalogAge(info(13, { warnAgeHours: undefined }), T0).level, 'WARN');
  // el reloj del teléfono que va hacia atrás cuenta como 0 h
  assert.deepEqual([catalogAge(info(-5), T0).level, catalogAge(info(-5), T0).hours], ['FRESH', 0]);
  assert.equal(canStartLocalOrder(catalogAge(info(1), T0)), true);
  assert.equal(canStartLocalOrder(catalogAge(info(20), T0)), true, 'con aviso todavía se toman pedidos');
  assert.equal(canStartLocalOrder(catalogAge(info(72), T0)), false);
  assert.equal(canStartLocalOrder(catalogAge(null, T0)), false, 'sin descarga no hay pedido sin conexión');
});

test('cuándo se descarga sola', () => {
  assert.equal(downloadDue(null, T0, true), true, 'nunca se descargó');
  assert.equal(downloadDue(null, T0, false), false, 'sin señal nunca');
  assert.equal(downloadDue(info(1), T0, true), false);
  assert.equal(downloadDue(info(AUTO_REFRESH_HOURS), T0, true), true);
  assert.equal(downloadDue(info(30), T0, false), false);
  assert.equal(downloadDue(info(2), T0, true, 1), true, 'con otro intervalo');
});

test('modo del asistente', () => {
  const base = { hasPermission: true, online: true, preferLocal: false, resumingLocal: false, hasServerDraft: false };
  assert.equal(localModeFor(base), false, 'con señal: el envío inmediato de siempre');
  assert.equal(localModeFor({ ...base, online: false }), true, 'sin señal: en el teléfono');
  assert.equal(localModeFor({ ...base, preferLocal: true }), true, 'el vendedor lo pidió');
  assert.equal(localModeFor({ ...base, online: false, hasPermission: false }), false, 'sin sales.offline, como antes (avisa «sin señal»)');
  assert.equal(localModeFor({ ...base, online: false, hasServerDraft: true }), false, 'un borrador del servidor sigue en línea');
  assert.equal(localModeFor({ ...base, resumingLocal: true }), true, 'un pedido del teléfono sigue en el teléfono aunque haya señal');
});

// ---------------- estados del pedido en el teléfono
test('estados', () => {
  assert.equal(LOCAL_STATES.length, 8);
  assert.equal(canTransition('LOCAL_DRAFT', 'PENDING'), true);
  assert.equal(canTransition('LOCAL_DRAFT', 'SENDING'), false, 'un borrador a medias nunca se envía');
  assert.equal(canTransition('PENDING', 'SENDING'), true);
  assert.equal(canTransition('SENDING', 'NEEDS_ATTENTION'), true);
  assert.equal(canTransition('NEEDS_ATTENTION', 'PENDING'), true, 'editar lo vuelve pendiente');
  assert.equal(canTransition('SENT', 'PENDING'), false, 'lo enviado no vuelve');
  assert.equal(canTransition('DISCARDED', 'PENDING'), false);
  assert.equal(canTransition('SENT', 'SENT'), true, 'repetir la misma escritura');
  assert.deepEqual(LOCAL_STATES.filter(isUnsent), ['LOCAL_DRAFT', 'PENDING', 'SENDING', 'NEEDS_CONFIRM', 'NEEDS_ATTENTION']);
  assert.deepEqual(LOCAL_STATES.filter(isEditable), ['LOCAL_DRAFT', 'PENDING', 'NEEDS_CONFIRM', 'NEEDS_ATTENTION']);
  assert.deepEqual([0, 1, 2, 7].map(unsentNoticeKey), ['NONE', 'ONE', 'MANY', 'MANY']);
});

// ---------------- el pedido local: clave, revisión, listo
const CLIENT_ID = '00000000-0000-4000-8000-000000000011';
const P1 = '00000000-0000-4000-8000-000000000041';
const P2 = '00000000-0000-4000-8000-000000000042';
const line = (id, sku, price, quantity) => ({ productPublicId: id, sku, name: sku, price, priceSource: 'GENERAL', isKit: false, kitAdjustable: false, isPromotion: false, imagePublicId: null, quantity, components: null });
const wizard = (over = {}) => ({ ...emptyWizard(), clientPublicId: CLIENT_ID, clientLabel: '1042 · Farmacia Norte', paymentMethod: 'COD_CASH', deliveryMode: 'PICKUP', cart: [line(P1, '52800', 7, '2')], ...over });
const draft = (over = {}, w = {}) => ({ wizard: wizard(w), payNote: '', paymentChangeNote: null, signature: null, allowBackorder: false, requestAuthorization: null, lastStep: 'CLIENT', ...over });

test('pedido nuevo y revisión', () => {
  const o = newLocalOrder({ key: 'k-1', tenantId: 1, userId: 7, draft: draft(), now: T0, catalogGeneratedAtUtc: '2026-12-09T11:00:00Z', estimatedTotal: 14.001 });
  assert.deepEqual([o.revision, o.state, o.clientName, o.estimatedTotal, o.capturedAt, o.localConfirmation], [1, 'LOCAL_DRAFT', 'Farmacia Norte', 14, null, 'NONE']);
  // guardar lo mismo no sube la revisión
  const same = reviseLocalOrder(o, draft({ lastStep: 'PRODUCTS' }), T0 + 1000, 14, '2026-12-09T11:00:00Z');
  assert.equal(same.revision, 1, 'el paso alcanzado no es contenido');
  assert.equal(same.updatedAt, T0 + 1000);
  // cambiar la cantidad sí
  const changed = reviseLocalOrder(same, draft({}, { cart: [line(P1, '52800', 7, '3')] }), T0 + 2000, 21, '2026-12-09T13:00:00Z');
  assert.deepEqual([changed.revision, changed.state, changed.estimatedTotal, changed.catalogGeneratedAtUtc], [2, 'LOCAL_DRAFT', 21, '2026-12-09T13:00:00Z']);
  // «Guardar para enviar»: PENDING con la fecha de captura y la confirmación del teléfono
  const ready = markReady(changed, T0 + 3000, 'BIOMETRIC');
  assert.deepEqual([ready.state, ready.localConfirmation, ready.capturedAt], ['PENDING', 'BIOMETRIC', new Date(T0 + 3000).toISOString()]);
  const again = markReady(reviseLocalOrder(ready, draft({}, { notes: 'Dejar en recepción' }), T0 + 9000, 21, null), T0 + 9000, 'NONE');
  assert.equal(again.capturedAt, ready.capturedAt, 'la captura es la primera vez que quedó listo');
  assert.equal(again.revision, 3);
  // un pedido con motivos que se corrige vuelve a PENDING y pierde los motivos viejos
  const attention = { ...ready, state: 'NEEDS_ATTENTION', problems: [{ code: 'insufficient_stock', message: 'No alcanza' }] };
  const fixed = reviseLocalOrder(attention, draft({}, { cart: [line(P1, '52800', 7, '1')] }), T0 + 5000, 7, null);
  assert.deepEqual([fixed.state, fixed.problems.length, fixed.revision], ['PENDING', 0, ready.revision + 1]);
  const untouched = reviseLocalOrder(attention, attention.draft, T0 + 5000, 21, null);
  assert.deepEqual([untouched.state, untouched.problems.length], ['NEEDS_ATTENTION', 1], 'sin cambios no se toca');
  // contenido: la firma, el motivo, el backorder y la nota de autorización cuentan
  assert.equal(sameContent(draft(), draft({ signature: 'data:image/png;base64,AAA' })), false);
  assert.equal(sameContent(draft(), draft({ allowBackorder: true })), false);
  assert.equal(sameContent(draft(), draft({ requestAuthorization: { note: 'x' } })), false);
  assert.equal(sameContent(draft(), draft({ payNote: 'borrador del motivo' })), true, 'el texto escrito sin viajar no cuenta');
  assert.equal(sameContent(draft({}, { deliveryMode: 'PICKUP', consigneePublicId: 'a' }), draft({}, { deliveryMode: 'PICKUP', consigneePublicId: 'b' })), true, 'el consignatario no cuenta con recogido');
});

test('retomar', () => {
  const o = newLocalOrder({ key: 'k', tenantId: 1, userId: 7, draft: draft({ lastStep: 'PRODUCTS', signature: 'data:x' }), now: T0, catalogGeneratedAtUtc: null, estimatedTotal: 14 });
  assert.equal(resumeLocal(o).step, 'DELIVERY', 'sigue en el paso que no se guardó');
  assert.equal(resumeLocal({ ...o, draft: draft({ lastStep: 'AUTHORIZATION' }) }).step, 'AUTHORIZATION');
  assert.equal(resumeLocal({ ...o, draft: draft({}, { cart: [] }) }).step, 'PRODUCTS');
  assert.equal(resumeLocal({ ...o, draft: draft({}, { clientPublicId: null }) }).step, 'CLIENT');
  assert.equal(resumeLocal({ ...o, state: 'PENDING' }).step, 'AUTHORIZATION', 'uno listo se abre en Autorización');
  assert.equal(resumeLocal(o).signature, 'data:x');
  assert.equal(resumeLocal({ ...o, draft: draft({}, { orderPublicId: 'x', number: 'OV-1' }) }).wizard.orderPublicId, null, 'nunca un borrador del servidor');
});

test('lo que viajará al servidor (Lote 268)', () => {
  const o = markReady(newLocalOrder({
    key: '7b0c0000-0000-4000-8000-000000000001', tenantId: 1, userId: 7, now: T0, catalogGeneratedAtUtc: '2026-12-09T11:00:00Z', estimatedTotal: 25.62,
    draft: draft({ signature: 'data:image/png;base64,iVBORw0', paymentChangeNote: 'Cliente de años', allowBackorder: true, requestAuthorization: { note: '  Paga el viernes ' } }, {
      deliveryMode: 'DELIVERY', consigneePublicId: 'c-1', requiredDate: ' 2026-12-15 ', authorizedByName: ' María ', paymentMethod: 'CREDIT', paymentTerm: 'NET30',
      warehousePublicId: 'w-1', notes: 'Puerta 2', cart: [line(P1, '52800', 7, '2'), line(P2, '61000', 4.5, '2,5')],
    }),
  }), T0 + 60_000, 'BIOMETRIC');
  const req = toPushOrder(o);
  assert.equal(req.clientOrderKey, o.key);
  assert.equal(req.revision, 1);
  assert.equal(req.capturedAtUtc, new Date(T0 + 60_000).toISOString());
  assert.equal(req.catalogGeneratedAtUtc, '2026-12-09T11:00:00Z');
  assert.equal(req.serverUpdatedAtUtc, undefined);
  assert.deepEqual([req.clientPublicId, req.warehousePublicId, req.deliveryMode, req.consigneePublicId, req.requiredDate, req.authorizedByName], [CLIENT_ID, 'w-1', 'DELIVERY', 'c-1', '2026-12-15', 'María']);
  assert.deepEqual([req.paymentMethod, req.paymentTerm, req.paymentChangeNote, req.notes], ['CREDIT', 'NET30', 'Cliente de años', 'Puerta 2']);
  assert.equal(req.signaturePngBase64, 'iVBORw0', 'solo el base64');
  assert.deepEqual(req.lines, [{ productPublicId: P1, quantity: 2, expectedUnitPrice: 7 }, { productPublicId: P2, quantity: 2.5, expectedUnitPrice: 4.5 }], 'el precio mostrado viaja como el esperado; el precio lo pone el servidor');
  assert.equal(req.lines.some((l) => 'unitPrice' in l), false, 'sin precio a mano');
  assert.deepEqual([req.allowBackorder, req.overrideCredit, req.overrideOverdue, req.acceptNewPrices], [true, false, false, false]);
  assert.deepEqual(req.requestAuthorization, { note: 'Paga el viernes' });
  assert.equal(req.localConfirmation, 'BIOMETRIC');
  assert.equal(req.expectedTotal, 25.62);
  // recogido: sin consignatario; sin firma ni fecha: no viajan
  const pickup = toPushOrder(newLocalOrder({ key: 'k2', tenantId: 1, userId: 7, now: T0, catalogGeneratedAtUtc: null, estimatedTotal: 14, draft: draft({}, { consigneePublicId: 'c-1' }) }));
  assert.deepEqual([pickup.consigneePublicId, pickup.signaturePngBase64, pickup.requiredDate, pickup.requestAuthorization, pickup.paymentTerm, pickup.localConfirmation], [undefined, undefined, undefined, undefined, undefined, 'NONE']);
  assert.equal(pickup.capturedAtUtc, new Date(T0).toISOString(), 'sin captura (borrador) la fecha de la última edición');
  assert.equal(signatureData('data:image/png;base64,QUJD'), 'QUJD');
  assert.equal(signatureData(null), '');
});

test('2026-12-15: el medio del pedido cuenta para la revisión y viaja al servidor', () => {
  assert.equal(sameContent(draft(), draft({}, { orderMedium: 'PHONE' })), false, 'cambiar el medio sube la revisión');
  assert.equal(sameContent(draft({}, { orderMedium: undefined }), draft({}, { orderMedium: '' })), true, 'un pedido de antes sin medio es lo mismo que sin medio');
  const o = newLocalOrder({ key: 'k-m', tenantId: 1, userId: 7, now: T0, catalogGeneratedAtUtc: null, estimatedTotal: 14, draft: draft({}, { orderMedium: 'MESSAGE' }) });
  assert.equal(toPushOrder(o).orderMedium, 'MESSAGE');
  assert.equal(toPushOrder({ ...o, draft: draft({}, { orderMedium: '' }) }).orderMedium, undefined, 'sin medio no viaja');
  assert.equal(toPushOrder({ ...o, draft: draft({}, { orderMedium: undefined }) }).orderMedium, undefined);
  assert.equal(resumeLocal(o).wizard.orderMedium, 'MESSAGE');
});

test('lista y totales pendientes', () => {
  const mk = (key, state, total, client = CLIENT_ID, updatedAt = T0) => ({ ...newLocalOrder({ key, tenantId: 1, userId: 7, now: updatedAt, catalogGeneratedAtUtc: null, estimatedTotal: total, draft: draft({}, { clientPublicId: client }) }), state });
  const list = [mk('a', 'PENDING', 100), mk('b', 'NEEDS_ATTENTION', 50), mk('c', 'SENT', 999), mk('d', 'LOCAL_DRAFT', 10), mk('e', 'PENDING', 70, 'otro'), mk('f', 'AWAITING_AUTH', 30)];
  assert.equal(pendingTotalFor(list, CLIENT_ID, null), 160, 'lo sin enviar del mismo cliente (no lo enviado ni lo que espera autorización)');
  assert.equal(pendingTotalFor(list, CLIENT_ID, 'a'), 60, 'sin el pedido que se está tomando');
  assert.equal(pendingTotalFor(list, null, null), 0);
  assert.equal(unsentCount(list), 4);
  const sorted = sortLocalOrders([mk('old', 'PENDING', 1, CLIENT_ID, T0 - 1000), mk('sent', 'SENT', 1, CLIENT_ID, T0 + 5000), mk('new', 'LOCAL_DRAFT', 1, CLIENT_ID, T0)]);
  assert.deepEqual(sorted.map((o) => o.key), ['new', 'old', 'sent'], 'los sin enviar arriba, los más recientes primero');
});

// ---------------- total y crédito estimados (D14, D7)
test('total estimado', () => {
  const cart = [line(P1, '52800', 7, '2'), line(P2, '61000', 4.5, '3'), line('p3', 'X', null, '1'), line('p4', 'Y', 3, 'abc')];
  const rates = taxRatesOf([{ publicId: P1, taxRatePct: 11.5 }, { publicId: P2, taxRatePct: 0 }, { publicId: 'p3' }]);
  assert.deepEqual(rates, { [P1]: 11.5 });
  assert.deepEqual(estimateTotals(cart, rates, 'NONE'), { subtotal: 27.5, discount: 0, tax: 1.61, total: 29.11, taxPartial: false, taxExempt: false }, '14 × 11.5 % = 1.61; sin precio o sin cantidad no suman');
  assert.deepEqual(estimateTotals(cart, rates, 'ALL'), { subtotal: 27.5, discount: 0, tax: 0, total: 27.5, taxPartial: false, taxExempt: true });
  assert.equal(estimateTotals(cart, rates, 'PARTIAL').taxPartial, true, 'parcial: se estima completo y se avisa');
  assert.equal(estimateTotals(cart, rates, 'PARTIAL').tax, 1.61);
  assert.equal(estimateTotals([], rates, null).total, 0);
  // redondeo por línea, como el servidor
  const many = [line('a', 'A', 0.99, '3'), line('b', 'B', 0.99, '3')];
  assert.equal(estimateTotals(many, { a: 11.5, b: 11.5 }, 'NONE').tax, 0.68, '2.97 × 11.5 % = 0.34 por línea');
});

test('crédito estimado', () => {
  assert.equal(creditEstimate(null, 0, 10), null);
  assert.equal(creditEstimate({ limit: null, exposure: 50 }, 0, 10), null, 'sin límite no hay aviso');
  assert.deepEqual(creditEstimate({ limit: 1000, exposure: 400, available: 600 }, 0, 100), { limit: 1000, available: 600, afterOrder: 500, exceeded: false, pendingOthers: 0 });
  assert.deepEqual(creditEstimate({ limit: 1000, exposure: 400, available: 600 }, 550, 100), { limit: 1000, available: 50, afterOrder: -50, exceeded: true, pendingOthers: 550 }, 'resta lo pendiente del mismo cliente');
  assert.equal(creditEstimate({ limit: 500, exposure: 200 }, 0, 0).available, 300, 'sin disponible, límite menos en curso');
  assert.equal(creditEstimate({ limit: 500, exposure: 700, available: 0 }, 0, 1).exceeded, true);
});

// ---------------- la cartera descargada
const client = {
  publicId: CLIENT_ID, code: '1042', name: 'Farmacia Norte', status: 'ACTIVE', paymentTerm: 'NET30', paymentTermLabel: 'Neto 30', requireOrderSignature: true, taxExempt: 'NONE',
  chainName: 'Cadena Íntima', physicalAddress: { publicId: 'loc-phys', name: 'Física', line1: 'Calle 1', city: 'Bayamón', postalCode: '00961' },
  consignees: [{ publicId: 'loc-1', name: 'Almacén Norte', line1: 'Carr. 2 km 10', city: 'Bayamón', postalCode: '00959' }],
  credit: { limit: 1000, exposure: 250, available: 750 },
  overdue: { decision: 'BLOCK', overdue: 1234.5, oldestDays: 45, message: 'El cliente tiene $1,234.50 vencido.', stale: false, cutoffDate: '2026-12-01' },
  allowedPaymentOptions: [{ method: 'COD_CASH', methodLabel: 'Efectivo' }, { method: 'CREDIT', term: 'NET30', methodLabel: 'Crédito', termLabel: 'Neto 30', isPrefill: true }],
  paymentOptions: [{ method: 'COD_CASH', methodLabel: 'Efectivo' }, { method: 'CREDIT', term: 'NET30', methodLabel: 'Crédito', termLabel: 'Neto 30', isPrefill: true }, { method: 'CREDIT', term: 'NET45', methodLabel: 'Crédito', termLabel: 'Neto 45', isLooser: true }],
  canLoosenPayment: false,
};

test('ficha, consignatarios, vencido y formas de pago', () => {
  const f = clientForOrder(client);
  assert.deepEqual([f.publicId, f.code, f.name, f.status, f.paymentTerm, f.requireOrderSignature, f.physicalAddress.publicId, f.physicalAddress.isActive], [CLIENT_ID, '1042', 'Farmacia Norte', 'ACTIVE', 'NET30', true, 'loc-phys', true]);
  assert.equal(clientForOrder({ publicId: 'x' }).physicalAddress, null);
  const shared = [{ publicId: 'loc-s', name: 'Centro de distribución', line1: 'Calle 5', city: 'Caguas' }, { publicId: 'loc-1', name: 'Repetido' }];
  assert.deepEqual(consigneeOptions(client, shared), [
    { publicId: 'loc-1', name: 'Almacén Norte', address: 'Carr. 2 km 10, Bayamón 00959' },
    { publicId: 'loc-s', name: 'Centro de distribución', address: 'Calle 5, Caguas' },
  ], 'propios y compartidos, sin repetir');
  // el vencido descargado da el mismo chip que GET /clients/{id}/receivable (Lote 257)
  const chip = overdueChip(receivableFromSync(client.overdue), false);
  assert.deepEqual([chip.tone, chip.amount, chip.oldestDays, chip.cutoffDate, chip.explain], ['block', 1234.5, 45, '2026-12-01', 'BLOCK']);
  assert.equal(overdueChip(receivableFromSync({ decision: 'WARN', overdue: 10, stale: true, cutoffDate: '2026-10-01' }), false).explain, 'STALE');
  assert.equal(overdueChip(receivableFromSync({ decision: 'NONE', overdue: 0 }), false), null);
  assert.equal(receivableFromSync(null), null);
  // las formas de pago del Lote 260 con lo descargado: la lista corta sin el permiso, la completa con él (paymentOptionsRules sin cambios)
  const cat = clientCatalog([], [], client, true);
  const view = paymentView(cat, { method: 'CREDIT', term: 'NET30' });
  assert.deepEqual([view.mode, view.options.length, view.selected?.key, view.clientTermLabel], ['SHORT', 2, 'CREDIT|NET30', 'Neto 30']);
  const loosen = paymentView({ ...cat, canLoosenPayment: true }, { method: 'CREDIT', term: 'NET45' });
  assert.deepEqual([loosen.mode, loosen.options.length, loosen.noteMode], ['FULL', 3, 'EDIT']);
  assert.deepEqual(fixedChoice(paymentView({ ...cat, allowedPaymentOptions: [{ method: 'COD_CASH' }] }, { method: '', term: '' }), { method: '', term: '' }), { method: 'COD_CASH', term: '' });
  assert.deepEqual(lookupOptions([{ code: 'NET30', label: 'Neto 30' }, { code: '', label: 'x' }, { code: 'CASH', label: ' ' }]), [{ code: 'NET30', label: 'Neto 30' }, { code: 'CASH', label: 'CASH' }]);
});

test('búsqueda en la cartera', () => {
  const list = [client, { publicId: 'c2', code: '2001', name: 'Ángel Colmado' }, { publicId: 'c3', code: '3001', name: 'Bodega Sur', chainName: 'Cadena Íntima' }];
  assert.equal(foldText('  Ángel ÍÑIGO '), 'angel inigo');
  assert.deepEqual(searchClients(list, 'angel').map((c) => c.code), ['2001'], 'sin tildes');
  assert.deepEqual(searchClients(list, 'intima').map((c) => c.code), ['3001', '1042'], 'por cadena, ordenado por nombre');
  assert.deepEqual(searchClients(list, '1042').map((c) => c.code), ['1042'], 'por número');
  assert.deepEqual(searchClients(list, '').map((c) => c.name), ['Ángel Colmado', 'Bodega Sur', 'Farmacia Norte'], 'vacío = los primeros por nombre');
  assert.equal(searchClients(list, '', 2).length, 2);
});

// ---------------- el catálogo de un cliente: precio general + su excepción (lo mismo que SalesCatalogService.CatalogAsync)
test('catálogo del cliente', () => {
  const products = [
    { publicId: 'p-a', sku: 'b-200', name: 'Guantes M', brand: 'Kimtech ', price: 7, priceSource: 'GENERAL', soldToAll: true, taxRatePct: 11.5 },
    { publicId: 'p-b', sku: 'A-100', name: 'Guantes S', brand: 'kimtech', price: 6.5, priceSource: 'GENERAL', soldToAll: true },
    { publicId: 'p-c', sku: 'C-1', name: 'Mascarilla', brand: 'Kimtech', price: 2, priceSource: 'OFFER', isPromotion: true, offerName: 'Diciembre', offerValidFrom: '2026-12-01', offerValidTo: '2026-12-31', soldToAll: true, imagePublicId: 'img-c' },
    { publicId: 'p-d', sku: 'KIT-1', name: 'Kit de oferta', brand: 'Kimtech', isKit: true, isOfferKit: true, isPromotion: true, price: 20, soldToAll: true },
    { publicId: 'p-e', sku: 'KIT-2', name: 'Kit solo para él', brand: 'Kimtech', isKit: true, isOfferKit: true, soldToAll: false, price: null },
    { publicId: 'p-f', sku: 'Z-9', name: 'Alcohol', brand: null, price: 3, soldToAll: true },
    { publicId: 'p-g', sku: 'Y-1', name: 'No se le vende', brand: '3M', price: 9, soldToAll: true },
    { publicId: 'p-h', sku: 'S-0', name: 'Sin precio', brand: '3M', price: null, priceSource: 'NONE', soldToAll: true },
  ];
  const rows = [
    { clientPublicId: CLIENT_ID, productPublicId: 'p-a', available: true, price: 6.25, priceSource: 'CLIENT_LIST' },
    { clientPublicId: CLIENT_ID, productPublicId: 'p-e', available: true, price: 18, priceSource: 'OFFER', isPromotion: true, offerName: 'Solo Norte', offerValidFrom: '2026-12-01', offerValidTo: '2026-12-20' },
    { clientPublicId: CLIENT_ID, productPublicId: 'p-g', available: false, price: null, priceSource: 'NONE' },
    { clientPublicId: 'otro', productPublicId: 'p-b', available: true, price: 1 },
  ];
  const cat = clientCatalog(products, rows, client, true);
  assert.deepEqual(cat.brands.map((b) => b.brand), ['3M', 'Kimtech', null], 'marcas sin distinguir mayúsculas, las sin marca al final');
  const kim = cat.brands[1];
  assert.deepEqual(kim.products.map((p) => p.sku), ['A-100', 'b-200', 'C-1'], 'por SKU sin mayúsculas; los kits de oferta no van en la lista');
  assert.deepEqual(kim.offers.map((p) => p.sku), ['C-1', 'KIT-1', 'KIT-2'], 'ofertas: lo que se presenta en oferta (y el kit que solo él compra)');
  assert.equal(kim.products.find((p) => p.sku === 'b-200').price, 6.25, 'su lista gana al precio general');
  assert.equal(kim.products.find((p) => p.sku === 'b-200').priceSource, 'CLIENT_LIST');
  assert.equal(kim.products.find((p) => p.sku === 'A-100').price, 6.5, 'sin renglón: el general (el renglón de otro cliente no cuenta)');
  const kit2 = kim.offers.find((p) => p.sku === 'KIT-2');
  assert.deepEqual([kit2.price, kit2.isPromotion, kit2.promoTo, kit2.isKit], [18, true, '2026-12-20', true]);
  assert.equal(kim.offers.find((p) => p.sku === 'C-1').imagePublicId, 'img-c');
  assert.equal(cat.brands[0].products.map((p) => p.sku).join(), 'S-0', 'available = false lo quita; sin precio se ve (no se puede pedir)');
  assert.equal(cat.brands[0].products[0].price, null);
  assert.equal(kim.brand, 'Kimtech', 'la etiqueta de la marca es la forma más usada');
  // otro cliente sin renglones: no ve el kit que no es para todos
  const other = clientCatalog(products, rows, { publicId: 'zzz' }, false);
  assert.equal(other.brands[1].offers.some((p) => p.sku === 'KIT-2'), false);
  assert.equal(other.brands[0].products.some((p) => p.sku === 'Y-1'), true, 'a otro cliente sí se le vende');
  assert.equal(other.photosEnabled, false);
  assert.deepEqual([cat.clientPaymentTerm, cat.clientPaymentTermLabel, cat.canLoosenPayment], ['NET30', 'Neto 30', false]);
  // una marca que se queda sin nada no se muestra
  assert.deepEqual(clientCatalog([{ publicId: 'x', sku: 'X', brand: 'Solo', soldToAll: false }], [], client, true).brands, []);
});

test('2026-12-15 (requerimiento 6): el catálogo descargado lleva el paquete y la casilla; una descarga de antes, de a uno', () => {
  const cat = clientCatalog([
    { publicId: 'p-6', sku: 'MED-1', brand: 'Kim', price: 2, priceSource: 'GENERAL_LIST', packQty: 6, sellByPack: true },
    { publicId: 'p-7', sku: 'MED-2', brand: 'Kim', price: 1, priceSource: 'GENERAL_LIST', packQty: 12, sellByPack: false },
    { publicId: 'p-8', sku: 'MED-3', brand: 'Kim', price: 1, priceSource: 'GENERAL_LIST' },
  ], [], null, true);
  const items = cat.brands[0].products;
  assert.deepEqual(items.map((p) => [p.sku, p.packQty, p.sellByPack]), [['MED-1', 6, true], ['MED-2', 12, false], ['MED-3', null, false]]);
  // el pedido local valida igual que en línea: no múltiplo no pasa
  const w = { ...emptyWizard(), clientPublicId: 'c-1', consigneePublicId: 'l-1', cart: setCartQuantity([], items[0], '4') };
  assert.deepEqual(firstInvalidStep(w, { requiresSignature: false, hasSignature: false }), { step: 'PRODUCTS', error: 'packMultiple' });
  assert.equal(firstInvalidStep({ ...w, cart: setCartQuantity([], items[0], '12') }, { requiresSignature: false, hasSignature: false }), null);
});

test('2026-12-30 (venta por paquete en los precios): la regla del cliente REEMPLAZA la del producto (V5, V5b, V6, P8)', () => {
  const NO = { requiresSignature: false, hasSignature: false };
  const products = [
    // general con paquete de venta de 6 (el empaque de despacho es otro: 480)
    { publicId: 'p-a', sku: 'A', brand: 'Kim', price: 1.8, priceSource: 'GENERAL_LIST', packQty: 6, sellByPack: true, salePackQty: 6 },
    // general suelto; packQty = empaque de despacho, solo ayuda
    { publicId: 'p-b', sku: 'B', brand: 'Kim', price: 3, priceSource: 'GENERAL_LIST', packQty: 480, sellByPack: false, salePackQty: null },
    // ficha del producto con regla de 6 (V6)
    { publicId: 'p-c', sku: 'C', brand: 'Kim', price: 5, priceSource: 'PRODUCT', packQty: 6, sellByPack: true, salePackQty: 6 },
  ];
  const rows = [
    // V5b: gana la lista del cliente a 1.70, sin regla → suelto aunque la general exija 6
    { clientPublicId: 'c-1', productPublicId: 'p-a', price: 1.7, priceSource: 'CLIENT_LIST', available: true, packQty: 480, sellByPack: false, salePackQty: null },
    // la lista del cliente exige paquete de 12 donde la general vende suelto
    { clientPublicId: 'c-1', productPublicId: 'p-b', price: 2.5, priceSource: 'CLIENT_LIST', available: true, packQty: 12, sellByPack: true, salePackQty: 12 },
    // V5: otro cliente con renglón (p. ej. por el ajuste del vendedor) donde ganó la general: trae la regla de la general
    { clientPublicId: 'c-2', productPublicId: 'p-a', price: 1.8, priceSource: 'GENERAL_LIST', available: true, packQty: 6, sellByPack: true, salePackQty: 6 },
  ];
  const of = (cat, sku) => cat.brands[0].products.find((p) => p.sku === sku);
  const c1 = clientCatalog(products, rows, { publicId: 'c-1' }, true);
  assert.deepEqual([of(c1, 'A').price, of(c1, 'A').priceSource, of(c1, 'A').sellByPack, of(c1, 'A').salePackQty, packOf(of(c1, 'A'))], [1.7, 'CLIENT_LIST', false, null, null]);
  assert.equal(of(c1, 'A').packQty, 480, 'sin regla, packQty es el empaque de despacho (ayuda)');
  assert.deepEqual([of(c1, 'B').sellByPack, of(c1, 'B').salePackQty, packOf(of(c1, 'B'))], [true, 12, 12]);
  assert.deepEqual([of(c1, 'C').price, packOf(of(c1, 'C'))], [5, 6], 'sin renglón: la regla del producto');
  const c2 = clientCatalog(products, rows, { publicId: 'c-2' }, true);
  assert.deepEqual([of(c2, 'A').price, of(c2, 'A').priceSource, packOf(of(c2, 'A'))], [1.8, 'GENERAL_LIST', 6]);
  assert.equal(packOf(of(c2, 'B')), null, 'a este cliente B se le vende suelto');
  // el pedido local valida con la regla de ESE cliente (el servidor revisa igual al sincronizar, V9)
  const w1 = { ...emptyWizard(), clientPublicId: 'c-1', consigneePublicId: 'l-1' };
  assert.equal(firstInvalidStep({ ...w1, cart: setCartQuantity([], of(c1, 'A'), '7') }, NO), null, 'c-1 pide A suelto');
  assert.deepEqual(firstInvalidStep({ ...w1, cart: setCartQuantity([], of(c1, 'B'), '7') }, NO), { step: 'PRODUCTS', error: 'packMultiple' });
  assert.deepEqual(firstInvalidStep({ ...w1, cart: setCartQuantity([], of(c2, 'A'), '7') }, NO), { step: 'PRODUCTS', error: 'packMultiple' }, 'c-2 pide A de 6 en 6');
  // V14 sin conexión: el primer + pone 1 paquete del cliente (12 unidades)
  assert.equal(stepCartQuantity([], of(c1, 'B'), 1)[0].quantity, '12');
  assert.equal(stepCartQuantity([], of(c1, 'B'), 1)[0].packQty, 12);

  // la regla se toma ENTERA de un solo sitio (no se mezcla el renglón con el producto)
  const NO_PACK_PRICE = { packPrice: null, packOnly: false };   // parte 3: sin precio por paquete de oferta
  assert.deepEqual(packRuleFor({ packQty: 6, sellByPack: true, salePackQty: 6 }, { packQty: null, sellByPack: false, salePackQty: null }), { packQty: null, sellByPack: false, salePackQty: null, ...NO_PACK_PRICE });
  assert.deepEqual(packRuleFor({ packQty: 6, sellByPack: true, salePackQty: 6 }, null), { packQty: 6, sellByPack: true, salePackQty: 6, ...NO_PACK_PRICE });
  // un renglón de una descarga vieja (sin sellByPack) no dice nada de la regla: vale la del producto, como antes
  const oldRow = { clientPublicId: 'c-9', productPublicId: 'p-a', price: 1.5, priceSource: 'CLIENT_LIST', available: true };
  assert.deepEqual(packRuleFor(products[0], oldRow), { packQty: 6, sellByPack: true, salePackQty: 6, ...NO_PACK_PRICE });
  const c9 = clientCatalog([{ publicId: 'p-a', sku: 'A', brand: 'Kim', price: 1.8, packQty: 6, sellByPack: true }], [oldRow], { publicId: 'c-9' }, true);
  assert.deepEqual([of(c9, 'A').price, of(c9, 'A').salePackQty, packOf(of(c9, 'A'))], [1.5, null, 6], 'descarga vieja: cae a packQty');
});

test('2026-12-30: una descarga guardada con la versión anterior se vuelve a bajar completa en cuanto hay señal', () => {
  assert.equal(SALES_CATALOG_VERSION, 3, 'parte 3: packPrice / packOnly en productos y precios');
  const old = { meta: {}, downloadedAt: T0 - 1 * H, clients: 3, products: 5, prices: 2 };   // sin catalogVersion = 1
  assert.equal(catalogOutdated(old), true);
  assert.equal(catalogOutdated({ ...old, catalogVersion: 1 }), true);
  assert.equal(catalogOutdated({ ...old, catalogVersion: 2 }), true, 'la descarga de la parte 2 (sin precio por paquete) se vuelve a bajar completa');
  assert.equal(downloadDue({ ...old, catalogVersion: 2 }, T0, true), true);
  assert.equal(catalogOutdated({ ...old, catalogVersion: SALES_CATALOG_VERSION }), false);
  assert.equal(catalogOutdated(null), false, 'sin descarga no hay nada viejo (ya toca bajar por nunca haber bajado)');
  assert.equal(downloadDue(old, T0, true), true, 'reciente pero de la versión anterior: toca');
  assert.equal(downloadDue(old, T0, false), false, 'sin señal no se intenta (lo que hay se sigue usando)');
  assert.equal(downloadDue({ ...old, catalogVersion: SALES_CATALOG_VERSION }, T0, true), false, 'ya al día y reciente: no toca');
  // lo viejo no bloquea tomar pedidos: la antigüedad se mide igual
  assert.equal(canStartLocalOrder(catalogAge(old, T0)), true);
  // la base del teléfono no cambia de forma: productos y precios van como JSON (los campos nuevos entran solos con la descarga)
  assert.deepEqual(migrationStatements(Object.fromEntries(SALES_TABLES.map((t) => [t.name, t.columns.map((c) => c.name)]))), SALES_INDEXES);
});

test('el pedido local pasa las mismas validaciones del asistente', () => {
  const ctx = { requiresSignature: true, hasSignature: false };
  assert.deepEqual(firstInvalidStep(wizard({ deliveryMode: 'PICKUP' }), ctx), { step: 'AUTHORIZATION', error: 'authorizedByRequired' });
  assert.equal(firstInvalidStep(wizard({ authorizedByName: 'María' }), { requiresSignature: true, hasSignature: true }), null);
  assert.deepEqual(firstInvalidStep(wizard({ cart: [line(P1, 'X', null, '1')] }), { requiresSignature: false, hasSignature: false }), { step: 'PRODUCTS', error: 'noPrice' });
});

// ---------------- la descarga por páginas
test('páginas y avance', () => {
  assert.equal(nextCursor({ nextCursor: 'abc' }, null), 'abc');
  assert.equal(nextCursor({ nextCursor: null }, 'abc'), null);
  assert.equal(nextCursor({ nextCursor: 'abc' }, 'abc'), null, 'un cursor repetido corta el ciclo');
  assert.equal(nextCursor(null, null), null);
  assert.equal(downloadPercent('META', 0, null), 0);
  assert.equal(downloadPercent('CLIENTS', 250, { clients: 500 }), 20);
  assert.equal(downloadPercent('CLIENTS', 900, { clients: 500 }), 35, 'no pasa de su parte');
  assert.equal(downloadPercent('PRODUCTS', 0, { products: 0 }), 35);
  assert.equal(downloadPercent('STOCK', 0, null), 92);
});

// ---------------- migración de las tablas (PRAGMA table_info)
test('migración', () => {
  const fresh = migrationStatements({});
  assert.equal(fresh.filter((s) => s.startsWith('CREATE TABLE IF NOT EXISTS')).length, SALES_TABLES.length, 'teléfono sin las tablas: se crean todas');
  assert.ok(fresh.some((s) => s.startsWith('CREATE TABLE IF NOT EXISTS sales_order_local (key TEXT NOT NULL') && s.endsWith('PRIMARY KEY (key))')));
  assert.ok(fresh.some((s) => s.includes('PRIMARY KEY (tenant, gen, client_id, product_id)')));
  assert.deepEqual(fresh.slice(-SALES_INDEXES.length), SALES_INDEXES, 'los índices al final (IF NOT EXISTS)');
  const all = Object.fromEntries(SALES_TABLES.map((t) => [t.name, t.columns.map((c) => c.name.toUpperCase())]));
  assert.deepEqual(migrationStatements(all), SALES_INDEXES, 'al día: nada que cambiar (sin distinguir mayúsculas)');
  const old = { ...all, sales_order_local: ['key', 'tenant', 'user_id', 'revision', 'state', 'payload'] };
  const alters = migrationStatements(old).filter((s) => s.startsWith('ALTER'));
  assert.ok(alters.includes("ALTER TABLE sales_order_local ADD COLUMN problems_json TEXT NOT NULL DEFAULT '[]'"));
  assert.ok(alters.includes('ALTER TABLE sales_order_local ADD COLUMN last_sent_revision INTEGER'));
  assert.equal(alters.length, SALES_TABLES.find((t) => t.name === 'sales_order_local').columns.length - 6, 'solo las que faltan');
  assert.equal(alters.every((s) => !/NOT NULL(?! DEFAULT)/.test(s.replace(/NOT NULL DEFAULT/g, ''))), true);
  assert.equal(alters.some((s) => / ADD COLUMN key /.test(s)), false, 'nunca la llave');
  for (const t of SALES_TABLES) for (const c of t.columns) {
    if (t.primaryKey.includes(c.name)) continue;
    assert.ok(!c.type.includes('NOT NULL') || c.type.includes('DEFAULT'), `${t.name}.${c.name}: NOT NULL sin DEFAULT no se puede agregar con ALTER`);
  }
  assert.equal(migrationStatements({ sales_client: [] }).filter((s) => s.startsWith('CREATE TABLE')).length, SALES_TABLES.length, 'tabla vacía = no existe');
});

test('pedido local ⇄ fila', () => {
  const o = markReady(newLocalOrder({ key: 'k-row', tenantId: 3, userId: 9, now: T0, catalogGeneratedAtUtc: '2026-12-09T11:00:00Z', estimatedTotal: 12.5, draft: draft({ signature: 'data:image/png;base64,AA' }) }), T0, 'BIOMETRIC');
  const row = localOrderToRow({ ...o, problems: [{ code: 'price_changed', message: 'Cambió', oldPrice: 7, newPrice: 7.5 }], serverPublicId: 's-1', number: 'OV-00012', lastSentRevision: 1 });
  assert.equal(typeof row.payload, 'string');
  const back = rowToLocalOrder(row);
  assert.deepEqual(back, { ...o, problems: [{ code: 'price_changed', message: 'Cambió', oldPrice: 7, newPrice: 7.5 }], serverPublicId: 's-1', number: 'OV-00012', lastSentRevision: 1 }, 'ida y vuelta sin perder nada');
  assert.equal(rowToLocalOrder({ ...row, payload: '{roto' }), null, 'una fila dañada se ignora');
  assert.equal(rowToLocalOrder({ ...row, payload: '{}' }), null, 'sin el asistente se ignora');
  assert.equal(rowToLocalOrder({ ...row, state: 'OTRO' }).state, 'LOCAL_DRAFT');
  assert.equal(rowToLocalOrder({ ...row, problems_json: 'x' }).problems.length, 0);
  assert.equal(rowToLocalOrder({ ...row, local_confirmation: 'PIN' }).localConfirmation, 'NONE');
});

test('2026-12-15 (requerimiento 7): ajuste del vendedor sin conexión — el mínimo baja con el renglón del cliente, el ajustado viaja como unitPrice', () => {
  const products = [{ publicId: 'p-a', sku: 'MED-1', name: 'Tirillas', brand: 'X', price: 10, priceSource: 'PRODUCT', soldToAll: true, taxRatePct: 11.5 }];
  const rows = [{ clientPublicId: CLIENT_ID, productPublicId: 'p-a', available: true, price: 9, priceSource: 'CLIENT_LIST', priceAdjustable: true, minPrice: 7 }];
  const item = clientCatalog(products, rows, { publicId: CLIENT_ID }, true).brands[0].products[0];
  assert.deepEqual([item.price, item.priceAdjustable, item.minPrice], [9, true, 7]);
  const plain = clientCatalog(products, [], { publicId: CLIENT_ID }, true).brands[0].products[0];
  assert.deepEqual([plain.priceAdjustable, plain.minPrice], [false, null], 'sin renglón (o un catálogo de antes): sin ajuste');
  const adjusted = { ...line('p-a', 'MED-1', 9, '2'), typedPrice: '8', minPrice: 7, priceAdjustable: true };
  const o = newLocalOrder({ key: 'k-adj', tenantId: 1, userId: 7, now: T0, catalogGeneratedAtUtc: null, estimatedTotal: 16, draft: draft({}, { cart: [adjusted, line(P2, '61000', 4.5, '1')] }) });
  assert.deepEqual(toPushOrder(o).lines, [{ productPublicId: 'p-a', quantity: 2, unitPrice: 8 }, { productPublicId: P2, quantity: 1, expectedUnitPrice: 4.5 }]);
  assert.deepEqual(estimateTotals([adjusted], { 'p-a': 11.5 }, 'NONE'), { subtotal: 16, discount: 0, tax: 1.84, total: 17.84, taxPartial: false, taxExempt: false }, 'el total estimado usa el precio ajustado');
});

test('2026-12-15 (requerimiento 9): el pedido sin conexión lleva lo por confirmar — viaja, cuenta para la revisión y no suma al total estimado', () => {
  const partial = { ...line('p-a', 'MED-1', 10, '10'), pending: '4' };
  const o = newLocalOrder({ key: 'k-par', tenantId: 1, userId: 7, now: T0, catalogGeneratedAtUtc: null, estimatedTotal: 60, draft: draft({}, { partial: true, cart: [partial, line(P2, '61000', 4.5, '1')] }) });
  assert.deepEqual(toPushOrder(o).lines, [{ productPublicId: 'p-a', quantity: 10, expectedUnitPrice: 10, pendingQuantity: 4 }, { productPublicId: P2, quantity: 1, expectedUnitPrice: 4.5 }]);
  assert.equal(o.draft.wizard.partial, true, 'el borrador local lleva la marca');
  assert.deepEqual(estimateTotals([partial], { 'p-a': 11.5 }, 'NONE'), { subtotal: 60, discount: 0, tax: 6.9, total: 66.9, taxPartial: false, taxExempt: false }, 'solo lo confirmado');
  const other = draft({}, { partial: true, cart: [{ ...partial, pending: '3' }, line(P2, '61000', 4.5, '1')] });
  assert.equal(sameContent(o.draft, other), false, 'cambiar lo por confirmar es un cambio del pedido');
});

test('2026-12-30 (parte 3, precio por paquete en la oferta): sin conexión da el mismo neto que el servidor (O1, O2, O4, O16, O25)', () => {
  // unidad $2.00, 3 por $5.00. p-o: oferta general «suelto o por paquete»; p-p: oferta «solo por paquete»; p-q: sin paquete (packQty = empaque, ayuda)
  const products = [
    { publicId: 'p-o', sku: 'OF-1', brand: 'Kim', price: 2, priceSource: 'OFFER', isPromotion: true, taxRatePct: 11.5, packQty: 3, sellByPack: false, salePackQty: null, packPrice: 5, packOnly: false },
    { publicId: 'p-p', sku: 'OF-2', brand: 'Kim', price: 2, priceSource: 'OFFER', isPromotion: true, packQty: 3, sellByPack: true, salePackQty: 3, packPrice: 5, packOnly: true },
    { publicId: 'p-q', sku: 'PR-3', brand: 'Kim', price: 3, priceSource: 'GENERAL_LIST', packQty: 480, sellByPack: false, salePackQty: null, packPrice: null, packOnly: false },
  ];
  const rows = [
    // O16b: a c-1 le gana su lista a $1.90 → sin precio por paquete, aunque el producto (precio general) lo traiga
    { clientPublicId: 'c-1', productPublicId: 'p-o', price: 1.9, priceSource: 'CLIENT_LIST', available: true, packQty: 480, sellByPack: false, salePackQty: null, packPrice: null, packOnly: false },
    // a c-2 le gana OTRA oferta en el producto que para todos va suelto: 6 por $15.00 (unidad $3.00 → cada paquete ahorra $3.00)
    { clientPublicId: 'c-2', productPublicId: 'p-q', price: 3, priceSource: 'OFFER', available: true, packQty: 6, sellByPack: false, salePackQty: null, packPrice: 15, packOnly: false },
  ];
  const of = (cat, sku) => [...cat.brands[0].offers, ...cat.brands[0].products].find((p) => p.sku === sku);
  const general = clientCatalog(products, rows, { publicId: 'c-9' }, true);
  assert.deepEqual([of(general, 'OF-1').packQty, of(general, 'OF-1').packPrice, of(general, 'OF-1').packOnly, packOf(of(general, 'OF-1'))], [3, 5, false, null], 'suelto o por paquete');
  assert.deepEqual([of(general, 'OF-2').packPrice, of(general, 'OF-2').packOnly, packOf(of(general, 'OF-2'))], [5, true, 3], 'solo por paquete: de 3 en 3');
  assert.deepEqual([of(general, 'PR-3').packPrice, of(general, 'PR-3').packOnly], [null, false]);
  const c1 = clientCatalog(products, rows, { publicId: 'c-1' }, true);
  assert.deepEqual([of(c1, 'OF-1').price, of(c1, 'OF-1').packPrice, of(c1, 'OF-1').packOnly], [1.9, null, false], 'el renglón del cliente REEMPLAZA el paquete del producto');
  const c2 = clientCatalog(products, rows, { publicId: 'c-2' }, true);
  assert.deepEqual([of(c2, 'PR-3').packQty, of(c2, 'PR-3').packPrice], [6, 15]);
  // la regla y el precio por paquete salen ENTEROS de un solo sitio
  assert.deepEqual(packRuleFor(products[0], null), { packQty: 3, sellByPack: false, salePackQty: null, packPrice: 5, packOnly: false });
  assert.deepEqual(packRuleFor(products[0], rows[0]), { packQty: 480, sellByPack: false, salePackQty: null, packPrice: null, packOnly: false });
  // un renglón de una descarga vieja (sin sellByPack) trae SU precio pero no su paquete: nunca hereda el precio por paquete del producto (es de otro precio)
  assert.deepEqual(packRuleFor(products[0], { clientPublicId: 'c-8', productPublicId: 'p-o', price: 1.5, available: true }), { packQty: 3, sellByPack: false, salePackQty: null, packPrice: null, packOnly: false });

  // O1: cantidades 1, 2, 3, 6, 7 → neto $2.00, $4.00, $5.00, $10.00, $12.00 y descuento $0, $0, $1.00, $2.00, $2.00 (lo mismo que calcula el servidor)
  const totals = (cat, sku, q, extra = {}) => estimateTotals([{ ...setCartQuantity([], of(cat, sku), q)[0], ...extra }], {}, 'NONE');
  assert.deepEqual(['1', '2', '3', '6', '7'].map((q) => totals(general, 'OF-1', q).subtotal), [2, 4, 5, 10, 12], 'O1: neto');
  assert.deepEqual(['1', '2', '3', '6', '7'].map((q) => totals(general, 'OF-1', q).discount), [0, 0, 1, 2, 2], 'O1: descuento');
  // O2: 300 unidades = $500.00 exacto
  assert.deepEqual([totals(general, 'OF-1', '300').subtotal, totals(general, 'OF-1', '300').discount], [500, 100], 'O2');
  // O4: sin paquete → descuento 0 con cualquier cantidad
  for (const q of ['1', '7', '480', '300']) assert.equal(totals(general, 'PR-3', q).discount, 0, 'O4');
  assert.equal(totals(c1, 'OF-1', '7').subtotal, 13.3, 'O16b: 7 × $1.90, sin descuento');
  assert.deepEqual([totals(c2, 'PR-3', '13').subtotal, totals(c2, 'PR-3', '13').discount], [33, 6], '13 = 2 paquetes de 6 + 1 suelta');
  // O9: el impuesto va sobre el NETO ($12.00 × 11.5 % = $1.38), no sobre el importe ($14.00 → $1.61)
  const seven = setCartQuantity([], of(general, 'OF-1'), '7');
  assert.deepEqual(estimateTotals(seven, { 'p-o': 11.5 }, 'NONE'), { subtotal: 12, discount: 2, tax: 1.38, total: 13.38, taxPartial: false, taxExempt: false });
  assert.deepEqual(estimateTotals(seven, { 'p-o': 11.5 }, 'ALL'), { subtotal: 12, discount: 2, tax: 0, total: 12, taxPartial: false, taxExempt: true });
  // O16: precio escrito a mano → sin descuento por paquete; escrito igual al de la oferta, lo conserva
  assert.deepEqual([totals(general, 'OF-1', '7', { typedPrice: '1.8' }).subtotal, totals(general, 'OF-1', '7', { typedPrice: '1.8' }).discount], [12.6, 0], 'O16');
  assert.equal(totals(general, 'OF-1', '7', { typedPrice: '2' }).discount, 2);
  // con «Confirmar parcial», sobre lo confirmado: 7 con 2 por confirmar = 5 → 1 paquete
  assert.deepEqual([totals(general, 'OF-1', '7', { pending: '2' }).subtotal, totals(general, 'OF-1', '7', { pending: '2' }).discount], [9, 1]);
  // lo mismo que la barra del carrito (la cuenta con conexión)
  assert.deepEqual([cartSummary(seven).subtotal, cartSummary(seven).discount], [12, 2]);

  // lo que viaja: el paquete con que el teléfono calculó (el servidor compara el neto y avisa con price_lowered si hoy da otro, sin detener)
  const cart = [seven[0], setCartQuantity([], of(general, 'OF-2'), '6')[0], setCartQuantity([], of(general, 'PR-3'), '2')[0], { ...seven[0], productPublicId: 'p-x', typedPrice: '1.8' }];
  const o = newLocalOrder({ key: 'k-pack', tenantId: 1, userId: 7, now: T0, catalogGeneratedAtUtc: null, estimatedTotal: estimateTotals(cart, {}, 'NONE').total, draft: draft({}, { cart }) });
  assert.deepEqual(toPushOrder(o).lines, [
    { productPublicId: 'p-o', quantity: 7, expectedUnitPrice: 2, expectedPackQty: 3, expectedPackPrice: 5 },
    { productPublicId: 'p-p', quantity: 6, expectedUnitPrice: 2, expectedPackQty: 3, expectedPackPrice: 5 },
    { productPublicId: 'p-q', quantity: 2, expectedUnitPrice: 3 },
    { productPublicId: 'p-x', quantity: 7, unitPrice: 1.8 },
  ], 'las líneas de siempre viajan igual que antes; el precio a mano no manda paquete');
  assert.equal(toPushOrder(o).expectedTotal, 12 + 10 + 6 + 12.6, 'el total esperado es el NETO');
  // el pedido local valida «solo por paquete» con el paquete de la oferta (O3 lo repite el servidor al sincronizar)
  const w = { ...emptyWizard(), clientPublicId: 'c-9', consigneePublicId: 'l-1' };
  const NO = { requiresSignature: false, hasSignature: false };
  assert.deepEqual(firstInvalidStep({ ...w, cart: setCartQuantity([], of(general, 'OF-2'), '7') }, NO), { step: 'PRODUCTS', error: 'packMultiple' });
  assert.equal(firstInvalidStep({ ...w, cart: seven }, NO), null, 'suelto o por paquete: 7 se puede pedir');
  assert.equal(stepCartQuantity([], of(general, 'OF-2'), 1)[0].quantity, '3');
});

console.log(`offline-sales: ${count} grupos de pruebas OK`);
