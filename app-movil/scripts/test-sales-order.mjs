// Prueba de las reglas puras del PEDIDO en la app del personal (Lote 226). Uso: npm run test:sales (Node 22+).
// La primera parte repite, caso por caso, web-app/src/features/sales/wizard/wizardRules.test.ts (las reglas son copia: deben seguir dando lo mismo);
// la segunda prueba lo propio del teléfono (Mis pedidos, la huella al enviar, la firma, los errores del API).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addressLine, afterBiometric, cartQuantity, cartSummary, cartToLines, emptyNewClient, emptyWizard, errorMessage, firstAuthStep, firstInvalidStep,
  isMine, isPaymentChanged, money, myOrders, newClientIssues, opensWizard, orderBadges, orderSummary, removeFromCart, requiredDateValid, resumeStep,
  setCartPieces, setCartQuantity, signatureAction, signatureBase64, stateFromDraft, stepCartQuantity, stepError, stepRequest, submitBody, submitOutcome,
  toApiError, toBasicClientRequest, withClient, withClientPayment, withPaymentMethod, withServerPrices, MY_ORDER_STATUSES, WIZARD_STEPS, CLIENT_DOC_TYPES,
  ORDER_MEDIUMS, DEFAULT_ORDER_MEDIUM, toggleOrderMedium, isPackMultiple, packExamples, packIssue, packNumber, packOf, packStep, packsFromUnits, unitsFromPacks, cleanPacksText,
  canAdjustPrice, cartLineAmount, isAdjustedPrice, priceAboveListIssue, priceFloorIssue, setCartPrice,
  cartPendingSummary, confirmPendingBody, lineConfirmed, pendingIssue, pendingLines, pendingQtyIssue, pendingRouteKey, setCartPending, withPartial,
  cartLineDiscount, cartLineNet, cartLinePacks, fullPacks, lineOfferPack, offerPack, offerPackOf, packDiscount, packNet, packOfferText, packSaving,
} from '../src/utils/salesOrderRules.ts';
import { packDiscount as packDiscountOffline } from '../src/utils/offlineSalesRules.ts';
import { ownPackDiscount } from '../src/utils/ownOrderRules.ts';

const GLOVES = { productPublicId: 'p-1', sku: '52800', name: 'Guantes', price: 6.25, priceSource: 'CLIENT_LIST' };
const BOX = { productPublicId: 'p-2', sku: '070120', name: 'Caja', price: 3.5, priceSource: 'GENERAL_LIST' };
const KIT = { productPublicId: 'k-1', sku: 'OFERTA1', name: 'Oferta 1', price: 41.94, isKit: true, kitAdjustable: true, isPromotion: true };
const NOPRICE = { productPublicId: 'p-3', sku: 'X', name: 'Sin precio', price: null };
const NO_SIG = { requiresSignature: false, hasSignature: false };
const ready = () => ({ ...emptyWizard(), clientPublicId: 'c-1', clientLabel: 'C1 · Farmacia', cart: setCartQuantity([], GLOVES, '2'), consigneePublicId: 'l-1' });
const like = (actual, expected, msg) => { for (const [k, v] of Object.entries(expected)) assert.deepEqual(actual[k], v, `${msg ?? ''} (${k})`); };

// ---------------- carrito
{
  let cart = setCartQuantity([], GLOVES, '3');
  assert.equal(cart.length, 1);
  like(cart[0], { productPublicId: 'p-1', sku: '52800', price: 6.25, quantity: '3', priceSource: 'CLIENT_LIST' }, 'línea nueva');
  cart = setCartQuantity(cart, BOX, '1');
  assert.deepEqual(cart.map((l) => l.sku), ['52800', '070120']);
  cart = setCartQuantity(cart, GLOVES, '5');
  assert.equal(cartQuantity(cart, 'p-1'), '5');
  assert.equal(setCartQuantity(cart, GLOVES, '').length, 1);
  assert.equal(setCartQuantity(cart, GLOVES, '0').length, 1);
  assert.deepEqual(removeFromCart(cart, 'p-2').map((l) => l.sku), ['52800']);

  const bad = setCartQuantity([], GLOVES, 'abc');
  assert.equal(bad[0].quantity, 'abc', 'el texto inválido se queda');
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: bad }, NO_SIG), 'quantity');

  let offer = stepCartQuantity([], KIT, 1);
  offer = stepCartQuantity(offer, KIT, 1);
  assert.equal(cartQuantity(offer, 'k-1'), '2');
  offer = stepCartQuantity(offer, KIT, -1);
  assert.equal(cartQuantity(offer, 'k-1'), '1');
  assert.deepEqual(stepCartQuantity(offer, KIT, -1), []);
  assert.deepEqual(stepCartQuantity([], KIT, -1), []);

  assert.deepEqual(cartSummary(setCartQuantity(setCartQuantity([], GLOVES, '3'), BOX, '2.5')), { lines: 2, units: 5.5, subtotal: 27.5, discount: 0 });
  assert.deepEqual(cartSummary([]), { lines: 0, units: 0, subtotal: 0, discount: 0 });

  let withKit = setCartQuantity(setCartQuantity([], GLOVES, '3'), KIT, '1');
  withKit = setCartPieces(withKit, 'k-1', [{ productPublicId: 'p-1', sku: '52800', name: 'Guantes', quantity: '6' }]);
  const lines = cartToLines(withKit);
  assert.deepEqual(lines[0], { productPublicId: 'p-1', quantity: 3, components: undefined });
  assert.deepEqual(lines[1], { productPublicId: 'k-1', quantity: 1, components: [{ productPublicId: 'p-1', quantity: 6 }] });
  assert.ok(lines.every((l) => !('unitPrice' in l)), 'el precio no viaja');

  const priced = withServerPrices(setCartQuantity([], GLOVES, '1'), [{ productPublicId: 'p-1', unitPrice: 5.9 }]);
  assert.equal(priced[0].price, 5.9);
  assert.equal(withServerPrices(priced, null)[0].price, 5.9);
}

// ---------------- cliente y forma de pago
{
  like(withClient({ ...ready(), consigneePublicId: 'l-1' }, 'c-2', 'C2 · Otro'), { clientPublicId: 'c-2', clientLabel: 'C2 · Otro', consigneePublicId: null });
  assert.equal(withClient(ready(), 'c-1', '').consigneePublicId, 'l-1');
  like(withClientPayment(emptyWizard(), 'NET30'), { paymentMethod: 'CREDIT', paymentTerm: 'NET30', isConsignment: false });
  like(withClientPayment(emptyWizard(), 'CONSIGNMENT'), { paymentMethod: 'CONSIGNMENT', isConsignment: true });
  const credit = withClientPayment(emptyWizard(), 'NET30');
  const cash = withPaymentMethod(credit, 'COD_CASH');
  like(cash, { paymentMethod: 'COD_CASH', paymentTerm: '', isConsignment: false });
  assert.equal(isPaymentChanged(credit, 'NET30'), false);
  assert.equal(isPaymentChanged(cash, 'NET30'), true);
  assert.equal(withPaymentMethod(withClientPayment(emptyWizard(), 'CONSIGNMENT'), 'CREDIT').isConsignment, false);
  assert.equal(isPaymentChanged(withPaymentMethod(emptyWizard(), 'COD_ACH'), 'COD'), false, 'COD con ACH no es cambio');
}

// ---------------- validación por paso
{
  assert.equal(stepError('CLIENT', emptyWizard(), NO_SIG), 'client');
  assert.equal(stepError('CLIENT', ready(), { ...NO_SIG, needsWarehouse: true }), 'warehouse');
  assert.equal(stepError('CLIENT', { ...ready(), warehousePublicId: 'w-1' }, { ...NO_SIG, needsWarehouse: true }), null);
  assert.equal(stepError('CLIENT', { ...ready(), notes: 'x'.repeat(501) }, NO_SIG), 'notes');
  assert.equal(stepError('CLIENT', { ...ready(), notes: 'x'.repeat(500) }, NO_SIG), null);
  assert.equal(stepError('CLIENT', { ...ready(), paymentMethod: 'CREDIT' }, NO_SIG), 'creditNeedsTerm');

  assert.equal(stepError('PRODUCTS', { ...ready(), cart: [] }, NO_SIG), 'cartEmpty');
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: setCartQuantity([], GLOVES, '1.2345') }, NO_SIG), 'quantityDecimals');
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: setCartQuantity([], KIT, '1.5') }, NO_SIG), 'kitWhole');
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: setCartPieces(setCartQuantity([], KIT, '1'), 'k-1', [{ productPublicId: 'p-1', sku: '', name: '', quantity: '0' }]) }, NO_SIG), 'kitPiece');
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: setCartQuantity([], NOPRICE, '1') }, NO_SIG), 'noPrice');
  assert.equal(stepError('PRODUCTS', ready(), NO_SIG), null);

  assert.equal(stepError('DELIVERY', { ...ready(), consigneePublicId: null }, NO_SIG), 'consignee');
  assert.equal(stepError('DELIVERY', { ...ready(), consigneePublicId: null, deliveryMode: 'PICKUP' }, NO_SIG), null);
  assert.equal(stepError('DELIVERY', { ...ready(), isConsignment: true, paymentMethod: 'CREDIT' }, NO_SIG), 'consignmentNeedsMethod');

  assert.equal(stepError('AUTHORIZATION', ready(), NO_SIG), null);
  assert.equal(stepError('AUTHORIZATION', { ...ready(), authorizedByName: 'x'.repeat(151) }, NO_SIG), 'authorizedByMax');
  assert.equal(stepError('AUTHORIZATION', ready(), { requiresSignature: true, hasSignature: true }), 'authorizedByRequired');
  assert.equal(stepError('AUTHORIZATION', { ...ready(), authorizedByName: 'Ana' }, { requiresSignature: true, hasSignature: false }), 'signatureRequired');
  assert.equal(stepError('AUTHORIZATION', { ...ready(), authorizedByName: 'Ana' }, { requiresSignature: true, hasSignature: true }), null);

  assert.deepEqual(firstInvalidStep({ ...ready(), cart: [] }, NO_SIG), { step: 'PRODUCTS', error: 'cartEmpty' });
  assert.equal(firstInvalidStep(ready(), NO_SIG), null);
}

// ---------------- cuerpo de cada paso
{
  like(stepRequest('CLIENT', { ...emptyWizard(), clientPublicId: 'c-1', isUrgent: true, notes: 'Urge' }),
    { step: 'CLIENT', clientPublicId: 'c-1', isUrgent: true, notes: 'Urge', lines: [], paymentMethod: undefined, deliveryMode: undefined }, 'CLIENT al crear');
  const s = { ...ready(), orderPublicId: 'o-1', paymentMethod: 'COD_CASH' };
  assert.equal(stepRequest('CLIENT', s).lines, undefined);
  assert.equal(stepRequest('CLIENT', s).paymentMethod, 'COD_CASH');
  like(stepRequest('PRODUCTS', s), { step: 'PRODUCTS', lines: [{ productPublicId: 'p-1', quantity: 2, components: undefined }], deliveryMode: 'DELIVERY', consigneePublicId: 'l-1' });
  const p = { ...ready(), orderPublicId: 'o-1', deliveryMode: 'PICKUP', requiredDate: '', authorizedByName: '  Ana  ' };
  like(stepRequest('PRODUCTS', p), { deliveryMode: 'PICKUP', consigneePublicId: undefined, clearConsignee: true, requiredDate: undefined, clearRequiredDate: undefined });
  like(stepRequest('DELIVERY', p), { clearRequiredDate: true, authorizedByName: undefined });
  like(stepRequest('DELIVERY', { ...p, requiredDate: '2026-11-20' }), { requiredDate: '2026-11-20', clearRequiredDate: undefined });
  assert.equal(stepRequest('AUTHORIZATION', p).authorizedByName, 'Ana');
}

// ---------------- resumen del servidor
{
  assert.deepEqual(orderSummary({ subtotal: 100, taxAmount: 11.5, total: 125.88, terms: { shippingCharge: 12, shippingTaxAmount: 1.38, shippingReason: 'COMPANY_RULE', shippingReasonLabel: 'Regla de la compañía' } }),
    { subtotal: 100, tax: 12.88, shipping: 12, shippingTax: 1.38, total: 125.88, reason: 'COMPANY_RULE', reasonLabel: 'Regla de la compañía', pendingConfirm: 0, discount: 0 });
  like(orderSummary(null), { subtotal: 0, tax: 0, shipping: 0, total: 0, reason: null });
  like(orderSummary({ subtotal: 10, total: 10, terms: { shippingCharge: 0, shippingReason: 'PICKUP', shippingReasonLabel: 'Recogido' } }), { shipping: 0, reason: 'PICKUP' });
}

// ---------------- retomar un borrador
{
  const draft = {
    publicId: 'o-1', number: 'OV-00042', status: 'DRAFT', clientPublicId: 'c-1', clientName: 'Farmacia', notes: 'nota',
    lines: [{ productPublicId: 'p-1', sku: '52800', productName: 'Guantes', qtyOrdered: 4, unitPrice: 6.25 }],
    terms: { isUrgent: true, deliveryMode: 'PICKUP', deliveryModeSet: true, paymentMethod: 'CREDIT', paymentTerm: 'NET30', authorizedByName: 'Ana' },
  };
  const st = stateFromDraft(draft);
  like(st, { orderPublicId: 'o-1', number: 'OV-00042', isUrgent: true, deliveryMode: 'PICKUP', paymentTerm: 'NET30', authorizedByName: 'Ana' });
  like(st.cart[0], { sku: '52800', quantity: '4', price: 6.25 });
  assert.equal(resumeStep({ ...draft, clientPublicId: undefined }), 'CLIENT');
  assert.equal(resumeStep({ ...draft, lines: [] }), 'PRODUCTS');
  assert.equal(resumeStep({ ...draft, terms: { ...draft.terms, deliveryModeSet: false } }), 'DELIVERY');
  assert.equal(resumeStep(draft), 'AUTHORIZATION');
}

// ---------------- qué pasó al enviar
{
  assert.equal(submitOutcome({ status: 409, code: 'insufficient_stock' }), 'shortage');
  assert.equal(submitOutcome({ status: 409, code: 'conflict' }), 'other');
  assert.equal(submitOutcome({ status: 422, code: 'credit_exceeded' }), 'credit');
  assert.equal(submitOutcome({ status: 400, code: 'validation', errors: { password: ['Contraseña incorrecta.'] } }), 'password');
  assert.equal(submitOutcome({ status: 400, code: 'validation', errors: { MfaCode: ['Código MFA inválido.'] } }), 'mfa');
  assert.equal(submitOutcome({ status: 403, code: 'aal2_required' }), 'reauth');
  assert.equal(submitOutcome({ status: 400, code: 'validation', errors: { signature: ['x'] } }), 'other');
  assert.equal(submitOutcome(null), 'other');
}

// ---------------- cliente nuevo
{
  const ok = { ...emptyNewClient(), name: 'Colmado Luis', contactName: 'Luis', phone: '(787) 555-1234', physicalLine1: 'Calle 1', physicalCity: 'Bayamón' };
  like(newClientIssues(emptyNewClient()), { name: 'nameRequired', contactName: 'contactRequired', phone: 'phoneRequired', physicalLine1: 'addressRequired', physicalCity: 'cityRequired' });
  assert.deepEqual(newClientIssues(ok), {});
  assert.equal(newClientIssues({ ...ok, phone: '555-1234' }).phone, 'phoneTenDigits');
  assert.equal(newClientIssues({ ...ok, phone2: '123' }).phone2, 'phoneTenDigits');
  assert.equal(newClientIssues({ ...ok, phoneExtension: '12a' }).phoneExtension, 'extensionInvalid');
  assert.equal(newClientIssues({ ...ok, email: 'no-es-correo' }).email, 'emailInvalid');
  assert.equal(newClientIssues({ ...ok, merchantRegistration: 'x'.repeat(51) }).merchantRegistration, 'suriMax');
  like(newClientIssues({ ...ok, hasPostal: true }), { postalLine1: 'postalLineRequired', postalCity: 'cityRequired' });
  const body = toBasicClientRequest({ ...ok, physicalPostalCode: '00961', paymentTerm: 'NET30' });
  like(body, { name: 'Colmado Luis', phone: '7875551234', phone2: undefined, email: undefined, paymentTerm: 'NET30', postalAddress: undefined });
  like(body.physicalAddress, { line1: 'Calle 1', city: 'Bayamón', postalCode: '00961', line2: undefined });
  like(toBasicClientRequest({ ...ok, hasPostal: true, postalLine1: 'PO Box 1', postalCity: 'Bayamón' }).postalAddress, { line1: 'PO Box 1' });
  assert.equal(addressLine({ line1: 'Calle 1', line2: '', city: 'Bayamón', postalCode: '00961' }), 'Calle 1, Bayamón 00961');
  assert.equal(addressLine(null), '');
}

// ================ propio del teléfono

// Mis pedidos: las que capturé yo (por nombre o, sin nombre, por correo), los distintivos y qué abre cada una
{
  const me = { fullName: 'Ana Vendedora', email: 'ana@solutions.pr' };
  const rows = [
    { publicId: 'a', status: 'DRAFT', requestedByName: 'Ana Vendedora' },
    { publicId: 'b', status: 'REQUESTED', requestedByName: ' ana vendedora ' },
    { publicId: 'c', status: 'REQUESTED', requestedByName: 'Pedro' },
    { publicId: 'd', status: 'SHIPPED', requestedByName: 'ana@solutions.pr' },
    { publicId: 'e', status: 'SHIPPED', requestedByName: null },
  ];
  assert.deepEqual(myOrders(rows, me).map((r) => r.publicId), ['a', 'b', 'd']);
  assert.equal(isMine(rows[0], null), false, 'sin sesión nada es mío');
  assert.equal(isMine({ requestedByName: '' }, { fullName: '', email: '' }), false, 'vacío con vacío no cuenta');
  assert.deepEqual(orderBadges({ isUrgent: true, awaitingClientApproval: true, isConsignment: true, deliveryMode: 'PICKUP', hasBackorder: true }), ['URGENT', 'AWAITING', 'CONSIGNMENT', 'PICKUP', 'BACKORDER']);
  assert.deepEqual(orderBadges({ deliveryMode: 'DELIVERY' }), []);
  assert.equal(opensWizard({ status: 'DRAFT' }), true);
  assert.equal(opensWizard({ status: 'requested' }), false);
}

// La huella al enviar: primero la huella si el teléfono la tiene; si no o si falla, la contraseña
{
  assert.equal(firstAuthStep(true), 'BIOMETRIC');
  assert.equal(firstAuthStep(false), 'PASSWORD');
  assert.equal(afterBiometric(true), 'send');
  assert.equal(afterBiometric(false), 'password');
  assert.deepEqual(submitBody({ method: 'BIOMETRIC' }, { mfa: true }), { authMethod: 'BIOMETRIC', password: undefined, mfaCode: undefined, allowBackorder: undefined, overrideCredit: undefined, overrideOverdue: undefined });
  assert.deepEqual(submitBody({ method: 'PASSWORD', password: 'x1', mfaCode: ' 123456 ' }, { mfa: true, allowBackorder: true }),
    { authMethod: 'PASSWORD', password: 'x1', mfaCode: '123456', allowBackorder: true, overrideCredit: undefined, overrideOverdue: undefined });
  assert.equal(submitBody({ method: 'PASSWORD', password: 'x1', mfaCode: '123456' }, { mfa: false }).mfaCode, undefined, 'sin MFA no se manda código');
  assert.equal(submitBody({ method: 'BIOMETRIC' }, { mfa: false, overrideCredit: true }).overrideCredit, true);
  assert.equal(submitBody({ method: 'BIOMETRIC' }, { mfa: false, overrideOverdue: true }).overrideOverdue, true, 'Lote 257: autorizar el vencido');
  assert.equal(submitBody({ method: 'BIOMETRIC' }, { mfa: false, overrideOverdue: false }).overrideOverdue, undefined);
}

// La firma del lienzo: solo el base64; subirla, quitarla o dejarla
{
  assert.equal(signatureBase64('data:image/png;base64,iVBORw0KGgo='), 'iVBORw0KGgo=');
  assert.equal(signatureBase64(null), '');
  assert.equal(signatureAction(false, 'data:image/png;base64,AAA', null), 'none');
  assert.equal(signatureAction(true, 'data:image/png;base64,AAA', null), 'upload');
  assert.equal(signatureAction(true, null, 'f-1'), 'remove');
  assert.equal(signatureAction(true, null, null), 'none');
}

// Errores del API (axios) y otros detalles
{
  const e409 = toApiError({ response: { status: 409, data: { title: 'Falta inventario.', code: 'insufficient_stock' } } });
  like(e409, { network: false, status: 409, code: 'insufficient_stock', title: 'Falta inventario.' });
  assert.equal(submitOutcome(e409), 'shortage');
  const e400 = toApiError({ response: { status: 400, data: { title: 'One or more validation errors occurred.', errors: { password: ['Contraseña incorrecta.'] } } } });
  assert.equal(submitOutcome(e400), 'password');
  assert.equal(errorMessage(e400), 'Contraseña incorrecta.', 'el mensaje del campo manda');
  assert.equal(toApiError(new Error('Network Error')).network, true);
  assert.equal(errorMessage({ title: 'X' }), 'X');
  assert.equal(money(1234.5), '$1,234.50');
  assert.equal(money(0), '$0.00');
  assert.equal(money(41.94), '$41.94');
  assert.equal(money(1000000), '$1,000,000.00');
  assert.equal(requiredDateValid(''), true);
  assert.equal(requiredDateValid('2026-11-20'), true);
  assert.equal(requiredDateValid('2026-02-30'), false);
  assert.equal(requiredDateValid('20/11/2026'), false);
}

// Textos: español e inglés con las mismas claves, y las claves que las pantallas arman con un código (errores, estatus, distintivos, pasos…) existen
{
  const read = (lang) => JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER;
  const flat = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${pre}${k}.`) : [`${pre}${k}`]));
  const es = read('es');
  const en = read('en');
  assert.deepEqual(flat(es).sort(), flat(en).sort(), 'es y en con las mismas claves');
  const has = (path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), es) !== undefined;
  const wizardErrors = ['client', 'warehouse', 'notes', 'creditNeedsTerm', 'termOnlyWithCredit', 'consignmentNeedsMethod', 'cartEmpty', 'quantity', 'quantityDecimals',
    'kitWhole', 'kitPiece', 'noPrice', 'consignee', 'authorizedByMax', 'authorizedByRequired', 'signatureRequired', 'requiredDate'];
  const newClientErrors = ['nameRequired', 'nameMax', 'legalNameMax', 'contactRequired', 'contactMax', 'phoneRequired', 'phoneTenDigits', 'extensionInvalid', 'emailInvalid',
    'suriMax', 'addressRequired', 'cityRequired', 'postalLineRequired'];
  const dynamic = [
    ...wizardErrors.map((k) => `ERRORS.${k}`),
    ...newClientErrors.map((k) => `NEW_CLIENT.ERRORS.${k}`),
    ...MY_ORDER_STATUSES.map((s) => `STATUS.${s || 'ALL'}`),
    ...['URGENT', 'AWAITING', 'CONSIGNMENT', 'PICKUP', 'BACKORDER'].map((b) => `BADGE.${b}`),
    ...WIZARD_STEPS.map((s) => `STEPS.${s}`),
    ...CLIENT_DOC_TYPES.map((d) => `NEW_CLIENT.DOC_${d}`),
    ...['NO_BIOMETRIC', 'BIOMETRIC_FAILED', 'EXPIRED'].map((r) => `SEND.WHY_${r}`),
    'DELIVERY.DELIVERY', 'DELIVERY.DELIVERY_HELP', 'DELIVERY.PICKUP', 'DELIVERY.PICKUP_HELP',
  ];
  for (const k of dynamic) assert.ok(has(k), `falta SALES_ORDER.${k}`);
  // las claves fijas que usan las pantallas
  const sources = ['src/app/(auth)/SalesOrders/index.tsx', 'src/app/(auth)/NewSalesOrder/index.tsx', 'src/components/sales/ClientStep.tsx', 'src/components/sales/NewClientModal.tsx',
    'src/components/sales/ProductsStep.tsx', 'src/components/sales/DeliveryStep.tsx', 'src/components/sales/AuthorizationStep.tsx', 'src/components/sales/SubmitSheets.tsx'];
  for (const f of sources) {
    const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    for (const m of text.matchAll(/t\('SALES_ORDER\.([A-Za-z0-9_.]+)'/g)) assert.ok(has(m[1]), `falta SALES_ORDER.${m[1]} (usada en ${f})`);
  }
  // los mensajes que repiten los del servidor (Lote 223) son exactos
  assert.equal(es.ERRORS.cartEmpty, 'Agregue al menos un producto a la orden.');
  assert.equal(es.ERRORS.consignee, 'Escoja a dónde se entrega el pedido o márquelo como recogido.');
  assert.equal(es.ERRORS.signatureRequired, 'Dibuje la firma de quien autoriza el pedido.');
  assert.equal(es.SEND.PASSWORD_MISSING, 'Escriba su contraseña para enviar el pedido.');
}

// ---------------- Lote 235: almacén de la orden, disponible, backorder marcado (no bloquea) y nota de otros almacenes (copia de web-app/.../stockRules.test.ts)
{
  const {
    anyBackorder, availableElsewhere, availableIn, backorderQty, lineStock, mainWarehouseId, orderWarehouseId, shortHeadKey, showWarehouseField, warehouseLabel,
  } = await import('../src/utils/salesStockRules.ts');
  const ONE = { warehouses: [{ publicId: 'w-1', code: 'ALM-01', name: 'Bayamón', isMain: true }], products: [{ productPublicId: 'p-1', stock: [{ warehousePublicId: 'w-1', available: 5 }] }] };
  const THREE = {
    warehouses: [
      { publicId: 'w-1', code: 'ALM-01', name: 'Bayamón', isMain: false },
      { publicId: 'w-2', code: 'ALM-02', name: 'Ponce', isMain: true },
      { publicId: 'w-3', code: 'ALM-03', name: 'Mayagüez', isMain: false },
    ],
    products: [
      { productPublicId: 'p-1', stock: [{ warehousePublicId: 'w-1', available: 12 }, { warehousePublicId: 'w-2', available: 5 }, { warehousePublicId: 'w-3', available: 3 }] },
      { productPublicId: 'p-2', stock: [{ warehousePublicId: 'w-3', available: 8 }] },
    ],
  };
  // con un solo almacén no se pregunta; con varios, el principal por omisión
  assert.equal(showWarehouseField(ONE), false);
  assert.equal(orderWarehouseId(ONE, null), 'w-1');
  assert.equal(showWarehouseField(THREE), true);
  assert.equal(mainWarehouseId(THREE), 'w-2');
  assert.equal(orderWarehouseId(THREE, null), 'w-2');
  assert.equal(orderWarehouseId(THREE, 'w-3'), 'w-3');
  assert.equal(warehouseLabel(THREE, 'w-2'), 'Ponce');
  assert.equal(showWarehouseField(null), false);
  assert.equal(orderWarehouseId(undefined, null), null);
  // disponible
  assert.equal(availableIn(THREE, 'p-1', 'w-2'), 5);
  assert.equal(availableIn(THREE, 'p-2', 'w-2'), 0);
  // pedir de más NO se bloquea: se cuenta el backorder
  assert.equal(backorderQty('5', 5), 0);
  assert.equal(backorderQty('8', 5), 3);
  assert.equal(backorderQty('4', 0), 4);
  assert.equal(backorderQty('', 5), 0);
  assert.equal(shortHeadKey(0), 'shortNone');
  assert.equal(shortHeadKey(1), 'shortOne');
  assert.equal(shortHeadKey(5), 'shortMany');
  assert.deepEqual(lineStock(THREE, 'p-1', 'w-2', '8'), {
    available: 5, backorder: 3, elsewhere: [{ warehousePublicId: 'w-1', name: 'Bayamón', available: 12 }, { warehousePublicId: 'w-3', name: 'Mayagüez', available: 3 }],
  });
  assert.equal(lineStock(null, 'p-1', 'w-2', '8'), null);
  // la nota de otros almacenes
  assert.deepEqual(availableElsewhere(ONE, 'p-1', 'w-1'), []);
  assert.deepEqual(availableElsewhere(THREE, 'p-1', 'w-1').map((e) => e.name), ['Ponce', 'Mayagüez']);
  assert.equal(anyBackorder(THREE, 'w-2', [{ productPublicId: 'p-1', quantity: '5' }]), false);
  assert.equal(anyBackorder(THREE, 'w-2', [{ productPublicId: 'p-2', quantity: '1' }]), true);
  // el paso Productos ya no se frena por la cantidad disponible (solo por las reglas de siempre)
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: setCartQuantity([], GLOVES, '999') }, NO_SIG), null);
  // los textos del aviso
  for (const lang of ['es', 'en']) {
    const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER.STOCK;
    for (const k of ['AVAILABLE', 'BACKORDER_CHIP', 'shortMany', 'shortOne', 'shortNone', 'backMany', 'backOne', 'ELSEWHERE_ONE', 'ELSEWHERE_MANY', 'BACKORDER_HELP']) assert.ok(tr[k], `${lang}: STOCK.${k}`);
  }
}

// ---------------- Lote 236: el disponible de un kit que se arma al pedir, desglosado por pieza (copia de web-app/.../stockRules.test.ts)
{
  const { anyBackorder, isBuiltOnOrderKit, kitStock, lineStock, orderKitPieces, KIT_PIECES_UNFOLDED } = await import('../src/utils/salesStockRules.ts');
  const KITS = {
    warehouses: [{ publicId: 'w-1', code: 'ALM-01', name: 'Bayamón', isMain: true }, { publicId: 'w-2', code: 'ALM-02', name: 'Ponce', isMain: false }],
    products: [
      { productPublicId: 'strips', stock: [{ warehousePublicId: 'w-1', available: 14022 }, { warehousePublicId: 'w-2', available: 13 }] },
      { productPublicId: 'monitor', stock: [{ warehousePublicId: 'w-1', available: 5000 }, { warehousePublicId: 'w-2', available: 1 }] },
      { productPublicId: 'other', stock: [{ warehousePublicId: 'w-1', available: 40 }] },
      { productPublicId: 'kit', stock: [{ warehousePublicId: 'w-1', available: 2337 }, { warehousePublicId: 'w-2', available: 1 }] },
      { productPublicId: 'assembled', stock: [{ warehousePublicId: 'w-1', available: 7 }] },
    ],
    kits: [{ kitPublicId: 'kit', components: [{ productPublicId: 'strips', sku: '52800', name: 'Tirillas', qtyPerKit: 6 }, { productPublicId: 'monitor', sku: '070120', name: 'Monitor', qtyPerKit: 1 }] }],
  };
  assert.deepEqual(kitStock(KITS, 'kit', 'w-1'), {
    available: 2337,
    pieces: [
      { productPublicId: 'strips', sku: '52800', name: 'Tirillas', qtyPerKit: 6, available: 14022, kits: 2337, limiting: true },
      { productPublicId: 'monitor', sku: '070120', name: 'Monitor', qtyPerKit: 1, available: 5000, kits: 5000, limiting: false },
    ],
  });
  assert.deepEqual(kitStock(KITS, 'kit', 'w-2').pieces.map((p) => p.limiting), [false, true]);
  // un kit armado no se desglosa: su existencia
  assert.equal(kitStock(KITS, 'assembled', 'w-1'), null);
  assert.equal(isBuiltOnOrderKit(KITS, 'assembled'), false);
  assert.deepEqual(lineStock(KITS, 'assembled', 'w-1', '9'), { available: 7, backorder: 2, elsewhere: [] });
  // el renglón del kit: backorder y otros almacenes con las piezas
  const line = lineStock(KITS, 'kit', 'w-1', '2400');
  assert.equal(line.available, 2337);
  assert.equal(line.backorder, 63);
  assert.deepEqual(line.elsewhere, [{ warehousePublicId: 'w-2', name: 'Ponce', available: 1 }]);
  // con piezas cambiadas en la orden, la pieza real
  const pieces = [{ productPublicId: 'other', sku: '52900', name: 'Tirillas alternas', quantity: '6' }, { productPublicId: 'monitor', sku: '070120', name: 'Monitor', quantity: '1' }];
  assert.equal(kitStock(KITS, 'kit', 'w-1', pieces).available, 6);
  assert.equal(anyBackorder(KITS, 'w-1', [{ productPublicId: 'kit', quantity: '10', components: pieces }]), true);
  assert.equal(anyBackorder(KITS, 'w-1', [{ productPublicId: 'kit', quantity: '10' }]), false);
  assert.equal(orderKitPieces(null, undefined), null);
  assert.equal(KIT_PIECES_UNFOLDED, 3);
  for (const lang of ['es', 'en']) {
    const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER.STOCK;
    for (const k of ['KIT_AVAILABLE', 'PIECE_AVAILABLE', 'KIT_LIMIT', 'KIT_SHOW', 'KIT_HIDE', 'KIT_LIMITED_BY']) assert.ok(tr[k], `${lang}: STOCK.${k}`);
  }
}

// ---------------- 2026-12-15: medio del pedido (por omisión «Visita presencial» en el teléfono; tocar el escogido lo quita)
{
  assert.deepEqual([...ORDER_MEDIUMS], ['IN_PERSON', 'PHONE', 'MESSAGE', 'EMAIL', 'OTHER']);
  assert.equal(emptyWizard().orderMedium, 'IN_PERSON');
  assert.equal(DEFAULT_ORDER_MEDIUM, 'IN_PERSON');
  assert.equal(toggleOrderMedium('IN_PERSON', 'PHONE'), 'PHONE');
  assert.equal(toggleOrderMedium('PHONE', 'PHONE'), '');
  assert.equal(toggleOrderMedium(undefined, 'EMAIL'), 'EMAIL');
  // viaja en cada paso: al crear, el de omisión; en un PATCH '' lo quita
  assert.equal(stepRequest('CLIENT', { ...emptyWizard(), clientPublicId: 'c-1' }).orderMedium, 'IN_PERSON');
  assert.equal(stepRequest('CLIENT', { ...emptyWizard(), clientPublicId: 'c-1', orderMedium: '' }).orderMedium, undefined);
  assert.equal(stepRequest('DELIVERY', { ...ready(), orderPublicId: 'o-1', orderMedium: 'MESSAGE' }).orderMedium, 'MESSAGE');
  assert.equal(stepRequest('DELIVERY', { ...ready(), orderPublicId: 'o-1', orderMedium: '' }).orderMedium, '');
  assert.equal(stepRequest('DELIVERY', { ...ready(), orderPublicId: 'o-1', orderMedium: undefined }).orderMedium, '', 'un pedido local de antes sin medio');
  // un borrador guardado conserva el suyo (sin medio = sin medio: el de omisión es solo para un pedido nuevo)
  assert.equal(stateFromDraft({ publicId: 'o-1', clientPublicId: 'c-1', terms: { orderMedium: 'EMAIL' } }).orderMedium, 'EMAIL');
  assert.equal(stateFromDraft({ publicId: 'o-1', clientPublicId: 'c-1', terms: { orderMedium: null } }).orderMedium, '');
  for (const lang of ['es', 'en']) {
    const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER;
    for (const m of ORDER_MEDIUMS) assert.ok(tr.ORDER_MEDIUM[m], `${lang}: ORDER_MEDIUM.${m}`);
    assert.ok(tr.DELIVERY.ORDER_MEDIUM && tr.DELIVERY.ORDER_MEDIUM_HELP, `${lang}: DELIVERY.ORDER_MEDIUM`);
  }
}

// ---------------- 2026-12-15 (requerimiento 6): venta por paquete (los mismos casos de wizardRules.test.ts de la web)
{
  const SIX = { productPublicId: 'p-6', sku: 'MED-1', name: 'Guantes x 6', price: 2, priceSource: 'GENERAL_LIST', packQty: 6, sellByPack: true };
  const INFO = { ...SIX, productPublicId: 'p-7', sku: 'MED-2', sellByPack: false };
  assert.equal(packOf(SIX), 6);
  assert.equal(packOf(INFO), null, 'el empaque solo es informativo');
  assert.equal(packOf({ ...SIX, packQty: null }), null);
  assert.equal(packOf({ ...SIX, packQty: 0 }), null);

  assert.ok([6, 12, 18].every((q) => isPackMultiple(q, 6)));
  assert.equal(isPackMultiple(2, 6), false);
  assert.equal(isPackMultiple(1.5, 0.5), true);
  assert.equal(isPackMultiple(1.499, 0.5), false);
  assert.equal(isPackMultiple(0.3, 0.1), true, 'sin errores de coma flotante');
  assert.equal(isPackMultiple(7, null), true);
  assert.deepEqual(packExamples(6), [6, 12, 18]);
  assert.deepEqual(packExamples(0.1), [0.1, 0.2, 0.3]);
  assert.equal(packNumber(6), '6');
  assert.equal(packNumber(0.5), '0.5');

  assert.equal(packIssue('2', 6), 6);
  assert.equal(packIssue('12', 6), null);
  assert.equal(packIssue('', 6), null);
  assert.equal(packIssue('abc', 6), null);
  assert.equal(packIssue('2', null), null);

  assert.deepEqual([packStep(0, 6, 1), packStep(6, 6, 1), packStep(7, 6, 1), packStep(7, 6, -1), packStep(6, 6, -1), packStep(0, 6, -1)], [6, 12, 12, 6, 0, 0]);
  assert.equal(packStep(0.2, 0.1, 1), 0.3);
  assert.equal(packStep(2, null, 1), 3);
  let cart = stepCartQuantity([], SIX, 1);
  assert.equal(cartQuantity(cart, 'p-6'), '6', '+ salta de a paquete');
  cart = stepCartQuantity(cart, SIX, 1);
  assert.equal(cartQuantity(cart, 'p-6'), '12');
  assert.equal(cart[0].packQty, 6);
  assert.deepEqual(stepCartQuantity(stepCartQuantity(cart, SIX, -1), SIX, -1), []);
  assert.equal(cartQuantity(stepCartQuantity([], INFO, 1), 'p-7'), '1', 'sin la casilla, de uno en uno');

  const bad = { ...ready(), cart: setCartQuantity([], SIX, '2') };
  assert.equal(stepError('PRODUCTS', bad, NO_SIG), 'packMultiple', 'no múltiplo bloquea avanzar');
  assert.deepEqual(firstInvalidStep(bad, NO_SIG), { step: 'PRODUCTS', error: 'packMultiple' }, 'y enviar');
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: setCartQuantity([], SIX, '18') }, NO_SIG), null);
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: setCartQuantity([], INFO, '2') }, NO_SIG), null);

  // un borrador retomado no trae el paquete: lo toma del catálogo al cambiar la cantidad; las líneas de siempre no cambian de forma
  const resumed = stateFromDraft({ publicId: 'o-1', clientPublicId: 'c-1', lines: [{ productPublicId: 'p-6', sku: 'MED-1', productName: 'Guantes x 6', qtyOrdered: 12, unitPrice: 2 }] });
  assert.equal(resumed.cart[0].packQty, undefined);
  const changed = setCartQuantity(resumed.cart, SIX, '13');
  assert.equal(changed[0].packQty, 6);
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: changed }, NO_SIG), 'packMultiple');
  assert.equal('packQty' in setCartQuantity([], GLOVES, '1')[0], false);

  for (const lang of ['es', 'en']) {
    const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER;
    for (const k of ['PACK_OF', 'PACK_ERROR', 'LESS_PACK', 'MORE_PACK']) assert.ok(tr.PRODUCTS[k], `${lang}: PRODUCTS.${k}`);
    assert.ok(tr.ERRORS.packMultiple, `${lang}: ERRORS.packMultiple`);
  }
}

// ---------------- 2026-12-30 (venta por paquete en los precios): la regla va con el precio del cliente; Paquetes ⇄ Unidades (V14, V15, V16)
{
  const base = { productPublicId: 'p-6', sku: 'MED-1', name: 'Guantes', price: 2, priceSource: 'GENERAL_LIST' };
  // con regla: las unidades son las del paquete de VENTA (salePackQty), no las del empaque
  assert.equal(packOf({ ...base, sellByPack: true, packQty: 6, salePackQty: 6 }), 6);
  assert.equal(packOf({ ...base, sellByPack: true, packQty: 480, salePackQty: 6 }), 6, 'manda salePackQty');
  // sin regla: salePackQty = null y packQty es el empaque de despacho, solo ayuda (V4, V15)
  assert.equal(packOf({ ...base, sellByPack: false, packQty: 480, salePackQty: null }), null);
  assert.equal(packOf({ ...base, sellByPack: false, packQty: 480, salePackQty: 6 }), null, 'sin la casilla no hay regla');
  // servidor de antes: sellByPack sin salePackQty → cae a packQty
  assert.equal(packOf({ ...base, sellByPack: true, packQty: 6 }), 6);
  assert.equal(packOf({ ...base, sellByPack: true, packQty: 6, salePackQty: null }), 6);
  assert.equal(packOf({ ...base, sellByPack: true, packQty: 6, salePackQty: 0 }), 6);
  assert.equal(packOf({ ...base, sellByPack: true, packQty: null, salePackQty: null }), null);

  // Paquetes → Unidades
  assert.equal(unitsFromPacks('1', 6), '6');
  assert.equal(unitsFromPacks('2', 6), '12', 'V14: 2 paquetes ponen 12 unidades');
  assert.equal(unitsFromPacks(' 3 ', 0.5), '1.5');
  assert.equal(unitsFromPacks('3', 0.1), '0.3', 'sin errores de coma flotante');
  assert.equal(unitsFromPacks('', 6), '');
  assert.equal(unitsFromPacks('0', 6), '', 'cero paquetes = sin unidades (sale del pedido)');
  assert.equal(unitsFromPacks('1.5', 6), '', 'los paquetes van enteros');
  assert.equal(unitsFromPacks('abc', 6), '');
  assert.equal(unitsFromPacks('2', null), '');
  assert.equal(cleanPacksText('1.5a'), '15');
  assert.equal(cleanPacksText('2'), '2');
  // Unidades → Paquetes
  assert.equal(packsFromUnits('6', 6), '1');
  assert.equal(packsFromUnits('18', 6), '3', 'V14: 18 unidades ponen 3 paquetes');
  assert.equal(packsFromUnits('1,5', 0.5), '3');
  assert.equal(packsFromUnits('0.3', 0.1), '3');
  assert.equal(packsFromUnits('7', 6), '', 'no múltiplo: Paquetes queda vacío (y sale el aviso de múltiplos)');
  assert.equal(packIssue('7', 6), 6, 'el aviso de múltiplos de siempre');
  assert.equal(packsFromUnits('', 6), '');
  assert.equal(packsFromUnits('abc', 6), '');
  assert.equal(packsFromUnits('0', 6), '');
  assert.equal(packsFromUnits('12', null), '');
  // ida y vuelta
  for (const k of ['1', '2', '10', '125']) assert.equal(packsFromUnits(unitsFromPacks(k, 6), 6), k);

  // en el carrito (V14): el primer + arranca en 1 paquete = 6 unidades; escribir en Paquetes o en Unidades deja lo mismo
  const SIX = { ...base, sellByPack: true, packQty: 480, salePackQty: 6 };
  let cart = stepCartQuantity([], SIX, 1);
  assert.deepEqual([cart[0].quantity, cart[0].packQty, packsFromUnits(cart[0].quantity, cart[0].packQty)], ['6', 6, '1']);
  cart = setCartQuantity(cart, SIX, unitsFromPacks('2', packOf(SIX)));
  assert.equal(cart[0].quantity, '12');
  cart = setCartQuantity(cart, SIX, '18');
  assert.equal(packsFromUnits(cart[0].quantity, cart[0].packQty), '3');
  cart = setCartQuantity(cart, SIX, '7');
  assert.equal(packsFromUnits(cart[0].quantity, cart[0].packQty), '');
  assert.equal(stepError('PRODUCTS', { ...ready(), cart }, NO_SIG), 'packMultiple', '7 unidades no pasa');
  cart = stepCartQuantity(cart, SIX, 1);
  assert.equal(cart[0].quantity, '12', 'el + va al siguiente paquete');
  cart = stepCartQuantity(stepCartQuantity(cart, SIX, -1), SIX, -1);
  assert.deepEqual(cart, [], 'el − de 6 en 6 hasta salir del pedido');
  assert.deepEqual(setCartQuantity(stepCartQuantity([], SIX, 1), SIX, unitsFromPacks('', 6)), [], 'borrar Paquetes quita la línea');
  // V15: sin regla, la línea de siempre (sin packQty) aunque el producto traiga su empaque de despacho
  const LOOSE = { ...base, productPublicId: 'p-9', sellByPack: false, packQty: 480, salePackQty: null };
  cart = setCartQuantity([], LOOSE, '7');
  assert.equal('packQty' in cart[0], false);
  assert.equal(stepError('PRODUCTS', { ...ready(), cart }, NO_SIG), null);
  assert.equal(stepCartQuantity(cart, LOOSE, 1)[0].quantity, '8');
  // el mismo producto cambia de regla con el cliente: al retocar la línea se pone al día con el catálogo de ESE cliente
  cart = setCartQuantity(setCartQuantity([], SIX, '6'), { ...SIX, sellByPack: false, salePackQty: null }, '7');
  assert.equal(cart[0].packQty, null);
  assert.equal(stepError('PRODUCTS', { ...ready(), cart }, NO_SIG), null);

  for (const lang of ['es', 'en']) {
    const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER;
    for (const k of ['PACKS', 'UNITS', 'PACKS_OF', 'UNITS_OF']) assert.ok(tr.PRODUCTS[k], `${lang}: PRODUCTS.${k}`);
  }
  assert.equal(JSON.parse(readFileSync(new URL('../src/lang/en.json', import.meta.url), 'utf8')).translation.SALES_ORDER.PRODUCTS.PACKS, 'Packs');
  assert.equal(JSON.parse(readFileSync(new URL('../src/lang/en.json', import.meta.url), 'utf8')).translation.SALES_ORDER.PRODUCTS.UNITS, 'Units');
}

// ---------------- 2026-12-15 (requerimiento 7): ajuste del vendedor hasta el mínimo (espejo de wizardRules.test.ts y de SalesPriceFloorRules)
{
  const ADJ = { productPublicId: 'p-9', sku: 'MED-1', name: 'Tirillas', price: 9, priceSource: 'CLIENT_LIST', priceAdjustable: true, minPrice: 7 };
  assert.equal(canAdjustPrice(ADJ), true);
  assert.equal(canAdjustPrice(GLOVES), false, 'sin la combinación no se ajusta');
  assert.equal(canAdjustPrice({ ...ADJ, price: 6 }), false, 'un precio resuelto más bajo que el mínimo no deja ajustar');
  let cart = setCartQuantity([], ADJ, '2');
  like(cart[0], { minPrice: 7, priceAdjustable: true }, 'la línea guarda el mínimo');
  assert.equal('minPrice' in setCartQuantity([], GLOVES, '1')[0], false, 'las líneas de siempre no cambian de forma');
  cart = setCartPrice(cart, ADJ, '6.5');
  assert.equal(priceFloorIssue(cart[0]), 7);
  assert.equal(stepError('PRODUCTS', { ...ready(), cart }, NO_SIG), 'priceBelowMin', 'por debajo del mínimo bloquea avanzar');
  assert.deepEqual(firstInvalidStep({ ...ready(), cart }, NO_SIG), { step: 'PRODUCTS', error: 'priceBelowMin' }, 'y enviar');
  cart = setCartPrice(cart, ADJ, '9,5');
  assert.equal(priceAboveListIssue(cart[0]), 9);
  assert.equal(stepError('PRODUCTS', { ...ready(), cart }, NO_SIG), 'priceAboveList', 'el ajuste solo baja');
  cart = setCartPrice(cart, ADJ, '8');
  assert.equal(stepError('PRODUCTS', { ...ready(), cart }, NO_SIG), null);
  assert.equal(isAdjustedPrice(cart[0]), true, '«Precio ajustado»');
  assert.equal(cartLineAmount(cart[0]), 16);
  assert.deepEqual(cartToLines(cart), [{ productPublicId: 'p-9', quantity: 2, unitPrice: 8, components: undefined }], 'el ajustado viaja como unitPrice');
  assert.deepEqual(cartToLines(setCartQuantity([], GLOVES, '1')), [{ productPublicId: 'p-1', quantity: 1, components: undefined }], 'sin ajuste el precio no viaja');
  // tras guardar, la línea ajustada conserva su precio de lista
  assert.equal(withServerPrices(cart, [{ productPublicId: 'p-9', unitPrice: 8 }])[0].price, 9);
  // retomar un borrador con el precio bajado: vuelve el de lista y el ajustado escrito
  const resumed = stateFromDraft({ publicId: 'o-9', clientPublicId: 'c-1', lines: [{ productPublicId: 'p-9', sku: 'MED-1', qtyOrdered: 2, unitPrice: 8, resolvedUnitPrice: 9 }] });
  like(resumed.cart[0], { price: 9, typedPrice: '8' }, 'retomar');
  assert.equal(stateFromDraft({ publicId: 'o-9', clientPublicId: 'c-1', lines: [{ productPublicId: 'p-9', qtyOrdered: 2, unitPrice: 9, resolvedUnitPrice: 9 }] }).cart[0].typedPrice, undefined);
  for (const lang of ['es', 'en']) {
    const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER;
    for (const k of ['PRICE_ADJUSTED', 'ADJUST_PRICE_OF', 'ADJUST_HINT', 'BELOW_MIN', 'ABOVE_LIST']) assert.ok(tr.PRODUCTS[k], `${lang}: PRODUCTS.${k}`);
    for (const k of ['priceBelowMin', 'priceAboveList']) assert.ok(tr.ERRORS[k], `${lang}: ERRORS.${k}`);
  }
}

// ---------------- 2026-12-15 (requerimiento 9): «Confirmar parcial» (mismas reglas que wizardRules.partial.test.ts de la web)
{
  const MED = { productPublicId: 'p-9', sku: 'MED-1', name: 'Tirillas', price: 10, priceSource: 'GENERAL_LIST' };
  let s = { ...ready(), cart: setCartQuantity([], MED, '10') };
  assert.equal(cartSummary(s.cart).subtotal, 100, 'por omisión todo confirmado');
  assert.equal(cartToLines(s.cart)[0].pendingQuantity, undefined);
  s = withPartial(s, true);
  s = { ...s, cart: setCartPending(s.cart, 'p-9', '4') };
  assert.equal(lineConfirmed(s.cart[0]), 6);
  assert.equal(cartSummary(s.cart).subtotal, 60, 'solo lo confirmado suma');
  assert.deepEqual(cartPendingSummary(s.cart), { lines: 1, units: 4, amount: 40 });
  assert.equal(stepRequest('PRODUCTS', s).lines[0].pendingQuantity, 4, 'viaja al servidor');
  assert.equal(stepError('PRODUCTS', s), null);
  assert.equal(pendingIssue({ ...s.cart[0], pending: '11' }), 'pendingAbove');
  assert.equal(pendingIssue({ ...s.cart[0], pending: '1.2345' }), 'pendingDecimals');
  assert.equal(pendingIssue({ ...s.cart[0], pending: '4', packQty: 6, quantity: '12' }), 'pendingPack');
  assert.equal(pendingIssue({ ...s.cart[0], pending: '1.5', isKit: true }), 'pendingKit');
  assert.equal(stepError('PRODUCTS', { ...s, cart: setCartPending(s.cart, 'p-9', '10') }), 'nothingConfirmed');
  const off = withPartial(s, false);
  assert.equal(off.cart[0].pending, undefined, 'apagarlo borra lo por confirmar');
  assert.equal(cartSummary(off.cart).subtotal, 100);
  // retomar el borrador: cantidad = confirmado + por confirmar, con el modo encendido
  const back = stateFromDraft({ publicId: 'o-1', clientPublicId: 'c-1', lines: [{ productPublicId: 'p-9', sku: 'MED-1', qtyOrdered: 6, qtyPendingConfirm: 4, unitPrice: 10 }] });
  assert.equal(back.partial, true);
  like(back.cart[0], { quantity: '10', pending: '4' }, 'retomar parcial');
  assert.equal(orderSummary({ subtotal: 60, total: 60, pendingConfirmAmount: 40 }).pendingConfirm, 40);
  // «Mis pedidos»: el chip, las líneas por confirmar, la cantidad a confirmar o descartar y el cuerpo
  assert.deepEqual(orderBadges({ hasPendingConfirm: true, isUrgent: true }), ['URGENT', 'PENDING_CONFIRM']);
  assert.deepEqual(pendingLines([{ id: 1, qtyPendingConfirm: 0 }, { id: 2, qtyPendingConfirm: 3 }, { id: 3, qtyPendingConfirm: 1, isRemoved: true }]).map((l) => l.id), [2]);
  assert.equal(pendingQtyIssue('', 4), 'QTY_REQUIRED');
  assert.equal(pendingQtyIssue('5', 4), 'QTY_ABOVE');
  assert.equal(pendingQtyIssue('1.0001', 4), 'QTY_DECIMALS');
  assert.equal(pendingQtyIssue('2', 4), null);
  assert.deepEqual(confirmPendingBody('4', 4, false), {}, 'todo = sin cantidad');
  assert.deepEqual(confirmPendingBody('2', 4, true), { quantity: 2, allowBackorder: true });
  assert.equal(pendingRouteKey('ADDITION'), 'SALES_PENDING.ROUTE_ADDITION');
  assert.equal(pendingRouteKey('DRAFT_IN_PLACE'), 'SALES_PENDING.ROUTE_DRAFT');
  assert.equal(pendingRouteKey('IN_PLACE'), 'SALES_PENDING.ROUTE_IN_PLACE');
  for (const lang of ['es', 'en']) {
    const all = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation;
    for (const k of ['ON', 'OFF', 'HELP_ON', 'HELP_OFF', 'PENDING', 'PENDING_OF', 'CONFIRMED', 'BAR', 'SEND_NOTE', 'DONE_NOTE']) assert.ok(all.SALES_ORDER.PARTIAL[k], `${lang}: PARTIAL.${k}`);
    for (const k of ['pendingAbove', 'pendingDecimals', 'pendingPack', 'pendingKit', 'nothingConfirmed']) assert.ok(all.SALES_ORDER.ERRORS[k], `${lang}: ERRORS.${k}`);
    assert.ok(all.SALES_ORDER.BADGE.PENDING_CONFIRM, `${lang}: BADGE.PENDING_CONFIRM`);
    for (const k of ['QTY_REQUIRED', 'QTY_DECIMALS', 'QTY_ABOVE', 'ROUTE_DRAFT', 'ROUTE_IN_PLACE', 'ROUTE_ADDITION', 'REASON_REQUIRED']) assert.ok(all.SALES_PENDING[k], `${lang}: SALES_PENDING.${k}`);
  }
}

// ---------------- 2026-12-30 (parte 3, precio por paquete en la oferta): la cuenta del renglón, igual que el servidor (casos O1, O2, O4, O16; O25 con conexión)
{
  const PACK = { qty: 3, price: 5 };   // unidad a $2.00, 3 por $5.00
  // O1: cantidades 1, 2, 3, 6, 7 → descuento $0, $0, $1.00, $2.00, $2.00 y neto $2.00, $4.00, $5.00, $10.00, $12.00
  assert.deepEqual([1, 2, 3, 6, 7].map((q) => packDiscount(q, 2, PACK)), [0, 0, 1, 2, 2], 'O1: descuento');
  assert.deepEqual([1, 2, 3, 6, 7].map((q) => packNet(q, 2, PACK)), [2, 4, 5, 10, 12], 'O1: neto');
  assert.deepEqual([1, 2, 3, 6, 7].map((q) => fullPacks(q, 3)), [0, 0, 1, 2, 2]);
  // O2: 300 unidades = $500.00 exacto (por unidad serían 300 × $1.6667 = $500.01)
  assert.equal(packNet(300, 2, PACK), 500, 'O2');
  assert.equal(packDiscount(300, 2, PACK), 100);
  // O13 / O14 (cerrar con faltante en 5, modificar de 7 a 9): la misma función
  assert.deepEqual([packNet(5, 2, PACK), packNet(9, 2, PACK), packDiscount(9, 2, PACK)], [9, 15, 3]);
  // O4: solo precio por unidad (sin paquete) → descuento 0 con cualquier cantidad
  for (const q of [1, 3, 7, 300, 0.5]) assert.equal(packDiscount(q, 2, null), 0, 'O4');
  assert.equal(packNet(7, 2, null), 14);
  assert.equal(offerPack(3, null), null);
  assert.equal(offerPack(null, 5), null);
  assert.equal(offerPack(0, 5), null);
  assert.deepEqual(offerPack(3, 5), PACK);
  // el paquete que NO rebaja (su precio llega a lo que cuestan sueltas sus unidades, al centavo o a 4 decimales): descuento 0 con cualquier cantidad
  assert.equal(packDiscount(7, 2, { qty: 3, price: 6 }), 0, 'paquete a su precio normal');
  assert.equal(packDiscount(120, 0.8334, { qty: 12, price: 10 }), 0, '12 × $0.8334 = $10.0008: un paquete de $10.00 no rebaja nada, ni en 10 paquetes');
  assert.equal(packDiscount(120, 0.8334, { qty: 12, price: 10.0008 }), 0, 'el que pasó la actualización (4 decimales)');
  assert.equal(packDiscount(120, 0.8334, { qty: 12, price: 9.99 }), 0.11, '10 × ($10.0008 − $9.99) = $0.108 → $0.11');
  assert.equal(packSaving(2, PACK), 1);
  assert.equal(packSaving(2, { qty: 3, price: 6 }), 0);
  assert.equal(packSaving(null, PACK), 0);
  // cantidades con decimales: paquetes = parte entera de q ÷ N; TODO lo demás va suelto (nada se redondea a un paquete)
  assert.equal(packDiscount(4.5, 2, PACK), 1, '4.5 = 1 paquete + 1.5 sueltas');
  assert.equal(packDiscount(1.25, 2, { qty: 0.5, price: 0.9 }), 0.2, 'paquete de 0.5: 1.25 = 2 paquetes + 0.25 sueltas');
  assert.equal(packDiscount(2.999, 2, PACK), 0);
  assert.equal(packDiscount(0.3, 1, { qty: 0.1, price: 0.05 }), 0.15, 'sin errores de coma flotante (0.3 ÷ 0.1)');
  // O7: unidad $1.99, paquete de 3 por $4.96 → cada paquete ahorra $1.01
  assert.equal(packDiscount(7, 1.99, { qty: 3, price: 4.96 }), 2.02);
  // redondeo a centavos, mitad lejos de cero: 5 paquetes × $0.001 = $0.005 → $0.01
  assert.equal(packDiscount(5, 0.337, { qty: 1, price: 0.336 }), 0.01);
  // sin cantidad, negativa o sin precio: 0
  assert.equal(packDiscount(0, 2, PACK), 0);
  assert.equal(packDiscount(-3, 2, PACK), 0);
  assert.equal(packDiscount(null, 2, PACK), 0);
  assert.equal(packDiscount(3, null, PACK), 0);
  // las TRES copias de la cuenta (pedido en línea, sin conexión y «Cambiar mi pedido») dan lo mismo
  for (const [unit, qty, price] of [[2, 3, 5], [1.99, 3, 4.96], [0.8334, 12, 10], [0.8334, 12, 9.99], [12.5, 6, 70], [0.337, 1, 0.336], [3.3333, 0.5, 1.6], [2, 3, 6], [2, 3, 7]]) {
    for (const q of [0, 0.25, 1, 2, 2.999, 3, 4.5, 6, 7, 11, 12, 100, 300, 12345.678]) {
      const d = packDiscount(q, unit, { qty, price });
      assert.equal(packDiscountOffline(q, unit, { qty, price }), d, `sin conexión: ${q} × ${unit}, ${qty} por ${price}`);
      assert.equal(ownPackDiscount(q, unit, qty, price), d, `mi pedido: ${q} × ${unit}, ${qty} por ${price}`);
      assert.ok(d >= 0 && Math.round(d * 100) === Math.round(d * 100 * 1e6) / 1e6, 'a centavos y nunca negativo');
    }
  }

  // --- el catálogo: con packPrice, packQty son las unidades de ESE paquete
  const base = { productPublicId: 'p-o', sku: 'OF-1', name: 'Guantes', price: 2, priceSource: 'OFFER', isPromotion: true };
  const LOOSE_OR_PACK = { ...base, packQty: 3, packPrice: 5, packOnly: false, sellByPack: false, salePackQty: null };    // suelto o por paquete
  const PACK_ONLY = { ...base, productPublicId: 'p-p', sku: 'OF-2', packQty: 3, packPrice: 5, packOnly: true, sellByPack: true, salePackQty: 3 };   // solo por paquete
  const PLAIN = { ...base, productPublicId: 'p-q', sku: 'OF-3', packQty: 480, packPrice: null, packOnly: false, sellByPack: false, salePackQty: null };   // suelto (packQty = empaque, ayuda)
  assert.deepEqual(offerPackOf(LOOSE_OR_PACK), PACK);
  assert.equal(offerPackOf(PLAIN), null, 'sin packPrice, packQty es solo la ayuda de la parte 2');
  assert.equal(offerPackOf({ ...base }), null, 'un servidor de antes no manda nada');
  assert.equal(packOf(LOOSE_OR_PACK), null, 'suelto o por paquete: cualquier cantidad');
  assert.equal(packOf(PACK_ONLY), 3, 'solo por paquete: Paquetes / Unidades con el paquete de la oferta');
  assert.deepEqual(packOfferText(PACK), { n: '3', price: '$5.00' });

  // --- el carrito: suelto o por paquete (O24 en la app): 7 → un solo renglón 7 × $2.00, descuento $2.00, neto $12.00; el resumen muestra el ahorro
  let cart = setCartQuantity([], LOOSE_OR_PACK, '7');
  like(cart[0], { quantity: '7', price: 2, offerPackQty: 3, offerPackPrice: 5 }, 'la línea lleva el paquete de la oferta');
  assert.equal('packQty' in cart[0], false, 'sin regla de múltiplos');
  assert.deepEqual([cartLineAmount(cart[0]), cartLineDiscount(cart[0]), cartLineNet(cart[0]), cartLinePacks(cart[0])], [14, 2, 12, 2]);
  assert.deepEqual(cartSummary(cart), { lines: 1, units: 7, subtotal: 12, discount: 2 });
  assert.equal(stepError('PRODUCTS', { ...ready(), cart }, NO_SIG), null, '7 se puede pedir');
  for (const [q, net, off] of [['1', 2, 0], ['2', 4, 0], ['3', 5, 1], ['6', 10, 2], ['7', 12, 2]]) {
    const c = setCartQuantity(cart, LOOSE_OR_PACK, q);
    assert.deepEqual([cartLineNet(c[0]), cartLineDiscount(c[0])], [net, off], `O1 en el carrito: ${q}`);
  }
  assert.equal(stepCartQuantity(cart, LOOSE_OR_PACK, 1)[0].quantity, '8', 'el + va de unidad en unidad');
  assert.deepEqual(cartSummary(setCartQuantity(setCartQuantity([], LOOSE_OR_PACK, '300'), GLOVES, '2')), { lines: 2, units: 302, subtotal: 512.5, discount: 100 }, 'O2 + una línea de siempre');
  // lo que viaja en línea no cambia (el servidor resuelve el precio y el descuento)
  assert.deepEqual(cartToLines(cart), [{ productPublicId: 'p-o', quantity: 7, components: undefined }]);
  // solo por paquete: de 3 en 3 con las casillas de la parte 2; 7 no pasa (O3 lo repite el servidor)
  cart = stepCartQuantity([], PACK_ONLY, 1);
  like(cart[0], { quantity: '3', packQty: 3, offerPackQty: 3, offerPackPrice: 5 }, 'el primer + pone 1 paquete');
  assert.deepEqual([cartLineNet(cart[0]), cartLineDiscount(cart[0]), packsFromUnits(cart[0].quantity, cart[0].packQty)], [5, 1, '1']);
  assert.equal(stepError('PRODUCTS', { ...ready(), cart: setCartQuantity(cart, PACK_ONLY, '7') }, NO_SIG), 'packMultiple');
  // O16: precio escrito a mano → sin descuento por paquete; igual al de lista no es un ajuste (como en el servidor: el paquete va si el precio es el de la oferta)
  const ADJ = { ...LOOSE_OR_PACK, priceAdjustable: true, minPrice: 1.5 };
  cart = setCartPrice(setCartQuantity([], ADJ, '7'), ADJ, '1.8');
  assert.equal(lineOfferPack(cart[0]), null, 'O16');
  assert.deepEqual([cartLineAmount(cart[0]), cartLineDiscount(cart[0]), cartLineNet(cart[0]), cartLinePacks(cart[0])], [12.6, 0, 12.6, 0]);
  assert.deepEqual(cartSummary(cart), { lines: 1, units: 7, subtotal: 12.6, discount: 0 });
  cart = setCartPrice(cart, ADJ, '2');
  assert.deepEqual([cartLineDiscount(cart[0]), cartLineNet(cart[0])], [2, 12], 'escribir el mismo precio de lista conserva el paquete');
  cart = setCartPrice(cart, ADJ, '');
  assert.deepEqual([cartLineDiscount(cart[0]), cartLineNet(cart[0])], [2, 12], 'borrar el precio escrito vuelve al de la oferta');
  // con «Confirmar parcial» el descuento va sobre lo CONFIRMADO (lo por confirmar no se cobra): 7 con 2 por confirmar = 5 → 1 paquete
  cart = setCartPending(withPartial({ ...ready(), cart: setCartQuantity([], LOOSE_OR_PACK, '7') }, true).cart, 'p-o', '2');
  assert.deepEqual([cartLineAmount(cart[0]), cartLineDiscount(cart[0]), cartLineNet(cart[0])], [10, 1, 9]);
  // el catálogo deja de traer el paquete (la oferta terminó y el precio es el mismo): al retocar la línea se queda sin descuento
  cart = setCartQuantity(setCartQuantity([], LOOSE_OR_PACK, '7'), { ...LOOSE_OR_PACK, packPrice: null, packQty: 480 }, '6');
  assert.equal('offerPackQty' in cart[0], false);
  assert.equal(cartLineDiscount(cart[0]), 0);
  // una línea de siempre no cambia de forma
  cart = setCartQuantity([], GLOVES, '3');
  assert.equal('offerPackQty' in cart[0] || 'offerPackPrice' in cart[0], false);
  assert.equal(cartLineNet(cart[0]), cartLineAmount(cart[0]));
  assert.equal(cartLineDiscount({ ...cart[0], quantity: 'abc', offerPackQty: 3, offerPackPrice: 5 }), 0, 'cantidad inválida');

  // --- tras guardar: la línea toma el precio Y la copia del paquete que dejó el servidor
  cart = withServerPrices(setCartQuantity([], GLOVES, '7'), [{ productPublicId: 'p-1', unitPrice: 2, packQty: 3, packPrice: 5 }]);
  assert.deepEqual([cart[0].price, cartLineDiscount(cart[0]), cartLineNet(cart[0])], [2, 2, 12]);
  cart = withServerPrices(cart, [{ productPublicId: 'p-1', unitPrice: 1.9, packQty: null, packPrice: null }]);
  assert.deepEqual([cart[0].price, 'offerPackQty' in cart[0], cartLineNet(cart[0])], [1.9, false, 13.3], 'O16b: ganó una lista: sin paquete');
  cart = withServerPrices(setCartQuantity([], LOOSE_OR_PACK, '7'), [{ productPublicId: 'p-o', unitPrice: 2 }]);
  assert.equal(cartLineDiscount(cart[0]), 2, 'un servidor de antes (sin packPrice) no le quita el paquete a la línea');

  // --- retomar un borrador: la copia del paquete de cada línea (O15: aunque la oferta ya haya cambiado)
  const resumed = stateFromDraft({ publicId: 'o-1', lines: [
    { productPublicId: 'p-o', sku: 'OF-1', productName: 'Guantes', qtyOrdered: 7, unitPrice: 2, lineAmount: 14, discountAmount: 2, lineSubtotal: 12, packQty: 3, packPrice: 5 },
    { productPublicId: 'p-1', sku: '52800', productName: 'Guantes', qtyOrdered: 2, unitPrice: 6.25, lineAmount: 12.5, discountAmount: 0, lineSubtotal: 12.5, packQty: null, packPrice: null },
  ] });
  assert.deepEqual([cartLineDiscount(resumed.cart[0]), cartLineNet(resumed.cart[0]), 'offerPackQty' in resumed.cart[1]], [2, 12, false]);
  assert.deepEqual(cartSummary(resumed.cart), { lines: 2, units: 9, subtotal: 24.5, discount: 2 });
  // retocar la línea retomada con un catálogo que hoy da OTRO precio no le cambia la copia (el servidor la recalcula al guardar)
  assert.equal(cartLineDiscount(setCartQuantity(resumed.cart, { ...LOOSE_OR_PACK, price: 1.9, packPrice: null }, '6')[0]), 2);

  // --- el resumen del servidor: el subtotal ya es el neto y el descuento viene aparte
  assert.equal(orderSummary({ subtotal: 12, discountAmount: 2, taxAmount: 1.38, total: 13.38 }).discount, 2);
  assert.equal(orderSummary({ subtotal: 12, taxAmount: 1.38, total: 13.38 }).discount, 0, 'un servidor de antes');
  assert.equal(orderSummary(null).discount, 0);

  for (const lang of ['es', 'en']) {
    const tr = JSON.parse(readFileSync(new URL(`../src/lang/${lang}.json`, import.meta.url), 'utf8')).translation.SALES_ORDER.PACK_PRICE;
    for (const k of ['OFFER', 'UNIT', 'AMOUNT', 'DISCOUNT', 'FULL_PACKS', 'NET', 'SAVINGS', 'SAVINGS_BAR']) assert.ok(tr[k], `${lang}: PACK_PRICE.${k}`);
    assert.ok(tr.OFFER.includes('{{n}}') && tr.OFFER.includes('{{price}}'));
  }
  const en = JSON.parse(readFileSync(new URL('../src/lang/en.json', import.meta.url), 'utf8')).translation.SALES_ORDER.PACK_PRICE;
  assert.deepEqual([en.OFFER, en.DISCOUNT, en.NET, en.SAVINGS], ['{{n}} for {{price}}', 'Pack discount', 'Net', 'Pack savings']);
}

console.log('test-sales-order: ok');
