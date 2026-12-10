// Prueba de las reglas puras del selector de FORMA DE PAGO en «Nuevo pedido» (Lote 260). Uso: npm run test:paymentoptions (Node 22+).
// Qué lista se ve (corta sin el permiso, completa con sales.payment.loosen), cuándo es de solo lectura, cuándo se pide el «Motivo», qué viaja en paymentChangeNote,
// cómo se leen el 403 y el 400 del servidor y el chip «Forma de pago más flexible» de la lista y el detalle.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fixedChoice, hasPaymentOptions, keptChoice, loosenedChip, noteAfterPick, noteToSend, optionKey, optionLabel, paymentNoteError, paymentProblem, paymentView,
  sameChoice, withOption, withPaymentNote, PAYMENT_NOTE_MAX,
} from '../src/utils/paymentOptionsRules.ts';
import { emptyWizard, errorMessage, stepRequest, toApiError, withClientPayment } from '../src/utils/salesOrderRules.ts';

// el catálogo de un cliente con crédito a 30 días (lo que devuelve el servidor: de más estricta a más flexible)
const opt = (method, term, methodLabel, termLabel, flags = {}) => ({ method, methodLabel, term, termLabel, isPrefill: false, isLooser: false, ...flags });
const ALL = [
  opt('COD_CHECK', null, 'Contra entrega (cheque)', null),
  opt('COD_CASH', null, 'Contra entrega (efectivo)', null),
  opt('COD_ACH', null, 'Contra entrega (ACH)', null),
  opt('CREDIT', 'NET15', 'Crédito', '15 días'),
  opt('CREDIT', 'NET20', 'Crédito', '20 días'),
  opt('CREDIT', 'NET30', 'Crédito', '30 días', { isPrefill: true }),
  opt('CREDIT', 'NET45', 'Crédito', '45 días', { isLooser: true }),
  opt('CREDIT', 'NET60', 'Crédito', '60 días', { isLooser: true }),
  opt('CREDIT', 'PK_BY_REP', 'Crédito', 'Cobra el representante', { isLooser: true }),
  opt('CONSIGNMENT', null, 'Consignación', null, { isLooser: true }),
];
const catalog = (canLoosenPayment, over = {}) => ({
  clientPaymentTerm: 'NET30', clientPaymentTermLabel: 'Net 30', allowedPaymentOptions: ALL.filter((o) => !o.isLooser), paymentOptions: ALL, canLoosenPayment, ...over,
});
const NET30 = { method: 'CREDIT', term: 'NET30' };
const NET45 = { method: 'CREDIT', term: 'NET45' };
const NONE = { method: '', term: '' };

// ---------------- sin catálogo nuevo: el selector de siempre
{
  assert.equal(paymentView(null, NET30).mode, 'LEGACY', 'sin catálogo');
  assert.equal(paymentView(undefined, NET30).mode, 'LEGACY');
  assert.equal(paymentView({ brands: [] }, NET30).mode, 'LEGACY', 'servidor viejo: sin los campos');
  assert.equal(paymentView({ allowedPaymentOptions: null, paymentOptions: null, canLoosenPayment: false }, NET30).mode, 'LEGACY', 'sin cliente: los campos en null');
  assert.equal(paymentView({ allowedPaymentOptions: [], paymentOptions: [], canLoosenPayment: true }, NET30).mode, 'LEGACY', 'catálogo vacío');
  assert.equal(hasPaymentOptions(catalog(false)), true);
  const v = paymentView(null, NET45);
  assert.equal(v.noteMode, 'NONE', 'sin catálogo no se pide motivo');
  assert.equal(noteToSend(v, 'algo'), undefined);
}

// ---------------- Lote 271 (pedido de Luis): sin «Cambiar términos de pago» el servidor manda SOLO la del cliente → bloqueada (FIXED), sin motivo
{
  const locked = ALL.map((o) => ({ ...o, isLooser: !(o.method === 'CREDIT' && o.term === 'NET30') }));
  const c271 = catalog(false, { allowedPaymentOptions: locked.filter((o) => !o.isLooser), paymentOptions: locked });
  const v = paymentView(c271, NET30);
  assert.equal(v.mode, 'FIXED', 'una sola opción: la del cliente, sin poder cambiarla');
  assert.deepEqual(v.options.map((o) => o.key), ['CREDIT|NET30']);
  assert.equal(v.selected?.key, 'CREDIT|NET30');
  assert.equal(v.noteMode, 'NONE');
  // una más estricta (contra entrega) ya no está en la lista: no se selecciona (el servidor respondería 403)
  assert.equal(paymentView(c271, { method: 'COD_CASH', term: '' }).selected, null);
  // con el permiso: todas; la más estricta también pide el motivo (es distinta de la del cliente)
  const full = paymentView({ ...c271, canLoosenPayment: true }, { method: 'COD_CASH', term: '' });
  assert.equal(full.mode, 'FULL');
  assert.equal(full.noteMode, 'EDIT');
  // un cliente contra entrega sin decir cómo: las tres de contra entrega (SHORT), sin motivo
  const cod = ALL.slice(0, 3).map((o) => ({ ...o, isLooser: false }));
  assert.equal(paymentView(catalog(false, { clientPaymentTerm: 'COD', allowedPaymentOptions: cod, paymentOptions: cod }), { method: 'COD_ACH', term: '' }).mode, 'SHORT');
}

// ---------------- vendedor sin el permiso: solo la lista corta, con la del cliente escogida
{
  const v = paymentView(catalog(false), NET30);
  assert.equal(v.mode, 'SHORT');
  assert.equal(v.canLoosen, false);
  assert.deepEqual(v.options.map((o) => o.key), ['COD_CHECK|', 'COD_CASH|', 'COD_ACH|', 'CREDIT|NET15', 'CREDIT|NET20', 'CREDIT|NET30'], 'iguales o más estrictas, en el orden del servidor');
  assert.equal(v.options.some((o) => o.isLooser), false, 'ninguna más flexible');
  assert.equal(v.selected?.key, 'CREDIT|NET30');
  assert.equal(v.selected?.isPrefill, true, 'la del cliente');
  assert.equal(v.clientTermLabel, 'Net 30');
  assert.equal(v.noteMode, 'NONE', 'la del cliente no pide motivo');
  assert.equal(paymentNoteError(v, ''), null);
  assert.equal(paymentView(catalog(false), { method: 'COD_CASH', term: '' }).noteMode, 'NONE', 'más estricta: sin motivo');
  assert.equal(paymentView(catalog(false), { method: 'CREDIT', term: 'NET15' }).noteMode, 'NONE');
  // una más flexible que no está en la lista (llegó de otro lado): no se selecciona y no se pide motivo (el servidor respondería 403)
  const bad = paymentView(catalog(false), NET45);
  assert.equal(bad.selected, null);
  assert.equal(bad.noteMode, 'NONE');
  assert.equal(paymentView(catalog(false), NONE).selected, null, 'cliente contra entrega o sin término: nada prellenado');
}

// ---------------- sin el permiso y una sola opción: de solo lectura (y se escoge sola si no había nada)
{
  const only = [opt('COD_CASH', null, 'Contra entrega (efectivo)', null, { isPrefill: true })];
  const c = catalog(false, { clientPaymentTerm: 'CASH', clientPaymentTermLabel: 'Efectivo', allowedPaymentOptions: only, paymentOptions: [...only, opt('CREDIT', 'NET30', 'Crédito', '30 días', { isLooser: true })] });
  const v = paymentView(c, NONE);
  assert.equal(v.mode, 'FIXED');
  assert.equal(v.options.length, 1);
  assert.deepEqual(fixedChoice(v, NONE), { method: 'COD_CASH', term: '' }, 'nada escogido: se escoge la única');
  const v2 = paymentView(c, { method: 'COD_CASH', term: '' });
  assert.equal(v2.selected?.key, 'COD_CASH|');
  assert.equal(fixedChoice(v2, { method: 'COD_CASH', term: '' }), null, 'ya escogida: no se toca');
  assert.equal(fixedChoice(paymentView(catalog(false), NONE), NONE), null, 'con varias opciones no se escoge sola');
  assert.equal(fixedChoice(paymentView(catalog(true, { paymentOptions: only, allowedPaymentOptions: only }), NONE), NONE), null, 'con el permiso nunca es fija');
  assert.equal(paymentView(catalog(false, { allowedPaymentOptions: [] }), NONE).mode, 'FIXED', 'sin ninguna permitida: fija (sin opciones)');
}

// ---------------- supervisor con el permiso: todas, las más flexibles marcadas, motivo obligatorio
{
  const v = paymentView(catalog(true), NET30);
  assert.equal(v.mode, 'FULL');
  assert.equal(v.options.length, 10);
  assert.deepEqual(v.options.filter((o) => o.isLooser).map((o) => o.key), ['CREDIT|NET45', 'CREDIT|NET60', 'CREDIT|PK_BY_REP', 'CONSIGNMENT|']);
  assert.equal(v.noteMode, 'NONE', 'la del cliente: sin motivo');

  const loose = paymentView(catalog(true), NET45);
  assert.equal(loose.selected?.key, 'CREDIT|NET45');
  assert.equal(loose.noteMode, 'EDIT');
  assert.equal(paymentNoteError(loose, ''), 'paymentNoteRequired');
  assert.equal(paymentNoteError(loose, '    '), 'paymentNoteRequired', 'solo espacios = vacío');
  assert.equal(paymentNoteError(loose, 'x'.repeat(PAYMENT_NOTE_MAX)), null, '300 caracteres');
  assert.equal(paymentNoteError(loose, 'x'.repeat(PAYMENT_NOTE_MAX + 1)), 'paymentNoteMax', '301 caracteres');
  assert.equal(paymentNoteError(loose, `  ${'x'.repeat(PAYMENT_NOTE_MAX)}  `), null, 'se recorta antes de contar');
  assert.equal(noteToSend(loose, '  Cliente de 10 años, pidió 45 días  '), 'Cliente de 10 años, pidió 45 días', 'recortado');
  assert.equal(noteToSend(loose, '  '), undefined);
  assert.equal(paymentView(catalog(true), { method: 'CONSIGNMENT', term: '' }).noteMode, 'EDIT', 'consignación a un cliente de crédito');

  // vuelve a una permitida: el motivo se limpia y ya no viaja
  const back = paymentView(catalog(true), { method: 'CREDIT', term: 'NET15' });
  assert.equal(noteAfterPick('Cliente de 10 años', back), '');
  assert.equal(noteAfterPick('Cliente de 10 años', paymentView(catalog(true), { method: 'CREDIT', term: 'NET60' })), 'Cliente de 10 años', 'de una flexible a otra: se conserva');
  assert.equal(noteToSend(back, 'Cliente de 10 años'), undefined);
}

// ---------------- borrador ya guardado con una forma más flexible (decisión 4: lo que no cambia no se vuelve a revisar)
{
  const kept = NET45;
  const sup = paymentView(catalog(true), NET45, kept);
  assert.equal(sup.noteMode, 'KEPT', 'el motivo ya se guardó: no se vuelve a pedir');
  assert.equal(paymentNoteError(sup, ''), null);
  assert.equal(noteToSend(sup, 'otro'), undefined, 'no se manda (el servidor conserva el suyo)');
  assert.equal(sup.options.find((o) => o.key === 'CREDIT|NET45')?.isKept, true);
  // el supervisor cambia a otra más flexible: ahora sí, motivo nuevo
  assert.equal(paymentView(catalog(true), { method: 'CREDIT', term: 'NET60' }, kept).noteMode, 'EDIT');

  // el vendedor sin el permiso retoma ese borrador: la guardada se sigue viendo (al final) y se conserva sin motivo
  const vend = paymentView(catalog(false), NET45, kept);
  assert.equal(vend.mode, 'SHORT');
  assert.deepEqual(vend.options.map((o) => o.key).slice(-2), ['CREDIT|NET30', 'CREDIT|NET45']);
  assert.equal(vend.selected?.isKept, true);
  assert.equal(vend.noteMode, 'KEPT');
  // si se pasa a una permitida, la guardada sigue en la lista (puede volver a ella sin permiso)
  const moved = paymentView(catalog(false), NET30, kept);
  assert.equal(moved.options.some((o) => o.key === 'CREDIT|NET45'), true);
  assert.equal(moved.noteMode, 'NONE');
  // un borrador guardado con una permitida no agrega nada
  assert.equal(paymentView(catalog(false), NET30, NET30).options.length, 6);
  assert.equal(paymentView(catalog(false), NET30, NONE).options.length, 6, 'borrador sin forma');

  assert.deepEqual(keptChoice({ clientPublicId: 'c-1', terms: { paymentMethod: 'credit', paymentTerm: 'net45' } }, 'c-1'), NET45, 'en mayúsculas');
  assert.equal(keptChoice({ clientPublicId: 'c-1', terms: { paymentMethod: 'CREDIT', paymentTerm: 'NET45' } }, 'c-2'), null, 'cambió el cliente: se vuelve a revisar');
  assert.equal(keptChoice(null, 'c-1'), null);
  assert.equal(keptChoice({ clientPublicId: 'c-1' }, null), null);
  assert.deepEqual(keptChoice({ clientPublicId: 'c-1', terms: { paymentMethod: 'COD_CASH', paymentTerm: null } }, 'c-1'), { method: 'COD_CASH', term: '' });
}

// ---------------- escoger una opción, etiquetas, claves
{
  const s = { ...withClientPayment(emptyWizard(), 'CONSIGNMENT'), clientPublicId: 'c-1' };
  assert.equal(s.isConsignment, true);
  const credit = withOption(s, { method: 'CREDIT', term: 'NET60' });
  assert.equal(credit.paymentMethod, 'CREDIT');
  assert.equal(credit.paymentTerm, 'NET60');
  assert.equal(credit.isConsignment, false, 'la consignación solo con su forma');
  const cod = withOption(credit, { method: 'COD_CHECK', term: 'NET30' });
  assert.equal(cod.paymentTerm, '', 'el término solo con crédito');
  assert.equal(withOption(s, { method: 'CONSIGNMENT', term: '' }).isConsignment, true);

  assert.equal(optionLabel(ALL[5]), 'Crédito · 30 días');
  assert.equal(optionLabel(ALL[0]), 'Contra entrega (cheque)');
  assert.equal(optionLabel({ method: 'CREDIT', term: 'NET90' }), 'CREDIT · NET90', 'sin etiqueta, el código');
  assert.equal(optionKey(' credit ', 'net30'), 'CREDIT|NET30');
  assert.equal(optionKey('COD_CASH', null), 'COD_CASH|');
  assert.equal(sameChoice({ method: 'credit', term: 'net30' }, NET30), true);
  assert.equal(sameChoice(NET30, null), false);
}

// ---------------- el cuerpo del borrador con el motivo
{
  const s = { ...emptyWizard(), clientPublicId: 'c-1', paymentMethod: 'CREDIT', paymentTerm: 'NET45' };
  const body = stepRequest('CLIENT', s);
  const loose = paymentView(catalog(true), NET45);
  const withNote = withPaymentNote(body, loose, ' Pidió 45 días ');
  assert.equal(withNote.paymentChangeNote, 'Pidió 45 días');
  assert.equal(withNote.paymentMethod, 'CREDIT');
  assert.equal('paymentChangeNote' in withPaymentNote(body, paymentView(catalog(true), NET30), 'algo'), false, 'sin aflojar no viaja');
  assert.equal('paymentChangeNote' in withPaymentNote(body, paymentView(null, NET45), 'algo'), false, 'sin catálogo no viaja');
  assert.equal('paymentChangeNote' in withPaymentNote(body, paymentView(catalog(true), NET45, NET45), 'algo'), false, 'forma guardada: no viaja');
}

// ---------------- errores del servidor tal cual
{
  const axiosErr = (status, data) => ({ response: { status, data } });
  const explain = "La forma de pago Crédito · 45 días es más flexible que la del cliente (Net 30): solo quien tiene el permiso 'sales.payment.loosen' puede escogerla, con un motivo.";
  const forbidden = toApiError(axiosErr(403, { title: "Falta el permiso 'sales.payment.loosen'.", status: 403, code: 'forbidden', errors: { paymentMethod: [explain] } }));
  assert.deepEqual(paymentProblem(forbidden), { kind: 'forbidden', message: `Falta el permiso 'sales.payment.loosen'.\n${explain}` });
  assert.deepEqual(paymentProblem(toApiError(axiosErr(403, { title: "Falta el permiso 'sales.payment.loosen'.", status: 403 }))), { kind: 'forbidden', message: "Falta el permiso 'sales.payment.loosen'." }, '403 sin explicación');
  assert.equal(paymentProblem(toApiError(axiosErr(403, { title: "Falta el permiso 'sales.create'.", status: 403 }))), null, 'otro permiso: no es de este lote');

  const noNote = toApiError(axiosErr(400, { title: 'One or more validation errors occurred.', status: 400, errors: { paymentChangeNote: ['Indique el motivo de la forma de pago distinta de la del cliente.'] } }));
  assert.deepEqual(paymentProblem(noNote), { kind: 'note', message: 'Indique el motivo de la forma de pago distinta de la del cliente.' });
  assert.equal(errorMessage(noNote), 'Indique el motivo de la forma de pago distinta de la del cliente.', 'el mensaje general también es el del campo');
  const longNote = toApiError(axiosErr(400, { status: 400, errors: { '$.paymentChangeNote': ['El motivo de la forma de pago puede tener hasta 300 caracteres.'] } }));
  assert.equal(paymentProblem(longNote)?.message, 'El motivo de la forma de pago puede tener hasta 300 caracteres.');
  assert.equal(paymentProblem(toApiError(axiosErr(400, { status: 400, errors: { notes: ['La nota admite hasta 500 caracteres.'] } }))), null, 'otro 400');
  assert.equal(paymentProblem(toApiError(new Error('sin red'))), null, 'sin señal');
  assert.equal(paymentProblem(null), null);
}

// ---------------- el chip de la lista y del detalle
{
  assert.deepEqual(loosenedChip({ paymentLoosened: true }), { note: null }, 'la lista no trae el motivo');
  assert.deepEqual(loosenedChip({ terms: { paymentLoosened: true, paymentChangeNote: '  Cliente de 10 años  ' } }), { note: 'Cliente de 10 años' });
  assert.deepEqual(loosenedChip({ terms: { paymentLoosened: true, paymentChangeNote: ' ' } }), { note: null });
  assert.equal(loosenedChip({ paymentLoosened: false }), null);
  assert.equal(loosenedChip({ terms: { paymentChanged: true } }), null, 'cambió pero no se aflojó con permiso (orden vieja): sin chip');
  assert.equal(loosenedChip(null), null);
}

// ---------------- textos es/en del lote
{
  const es = JSON.parse(readFileSync(new URL('../src/lang/es.json', import.meta.url), 'utf8')).translation;
  const en = JSON.parse(readFileSync(new URL('../src/lang/en.json', import.meta.url), 'utf8')).translation;
  for (const lang of [es, en]) {
    const p = lang.SALES_ORDER.PAYMENT_OPTIONS;
    for (const k of ['CLIENT_TERM', 'CLIENT_NO_TERM', 'SHORT_HELP', 'FIXED_HELP', 'FULL_HELP', 'LOOSER', 'KEPT', 'NOTE_LABEL', 'NOTE_HELP', 'NOTE_KEPT', 'KEPT_HELP', 'NOTE_PLACEHOLDER', 'NONE_AVAILABLE', 'LOADING', 'CHIP_NOTE']) {
      assert.ok(typeof p[k] === 'string' && p[k].trim() !== '', `falta SALES_ORDER.PAYMENT_OPTIONS.${k}`);
    }
    assert.ok(lang.SALES_ORDER.ERRORS.paymentNoteRequired && lang.SALES_ORDER.ERRORS.paymentNoteMax);
    assert.ok(lang.SALES_ORDER.BADGE.LOOSENED);
  }
  assert.equal(es.SALES_ORDER.ERRORS.paymentNoteRequired, 'Indique el motivo de la forma de pago distinta de la del cliente.', 'el mismo texto del servidor');
  assert.equal(es.SALES_ORDER.ERRORS.paymentNoteMax, 'El motivo de la forma de pago puede tener hasta 300 caracteres.');
}

console.log('test-paymentoptions: OK');
