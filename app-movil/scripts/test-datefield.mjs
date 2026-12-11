// Prueba de las reglas puras del campo de fecha con calendario (DateField): formateo, mínimo hoy y «Quitar fecha». Uso: npm run test:datefield (Node 22+).
import assert from 'node:assert/strict';
import { clearedDate, formatTypedDate, fromIsoDate, isBeforeMin, pickedValue, pickerStart, toIsoDate, todayIso } from '../src/utils/dateField.ts';

// ---------------- formateo (día LOCAL, no UTC: a las 22:00 en Puerto Rico ya es «mañana» en UTC)
assert.equal(toIsoDate(new Date(2026, 10, 20)), '2026-11-20');
assert.equal(toIsoDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
assert.equal(todayIso(new Date(2026, 11, 11, 22, 30)), '2026-12-11');
assert.equal(fromIsoDate('2026-11-20')?.getTime(), new Date(2026, 10, 20).getTime());
assert.equal(fromIsoDate(' 2026-11-20 ')?.getDate(), 20);
for (const bad of ['', '2026-02-30', '2026-13-01', '2026-1-5', '20261120', 'mañana', null, undefined]) assert.equal(fromIsoDate(bad), null, `inválida: ${bad}`);
assert.equal(fromIsoDate('2028-02-29')?.getDate(), 29, 'bisiesto');

// lo escrito a mano: los guiones se ponen solos, solo números, máximo 8 dígitos
assert.equal(formatTypedDate('2026'), '2026');
assert.equal(formatTypedDate('20261'), '2026-1');
assert.equal(formatTypedDate('202611'), '2026-11');
assert.equal(formatTypedDate('2026112'), '2026-11-2');
assert.equal(formatTypedDate('20261120'), '2026-11-20');
assert.equal(formatTypedDate('2026-11-20'), '2026-11-20', 'ya con guiones queda igual');
assert.equal(formatTypedDate('2026/11/20'), '2026-11-20');
assert.equal(formatTypedDate('2026-11-209'), '2026-11-20', 'no pasa de 8 dígitos');
assert.equal(formatTypedDate('2026-'), '2026', 'borrar el guion deja el año');
assert.equal(formatTypedDate('abc'), '');
assert.equal(formatTypedDate(''), '');

// ---------------- mínimo hoy
const now = new Date(2026, 11, 11, 9, 0);
const today = todayIso(now);
assert.equal(toIsoDate(pickerStart('', today, now)), '2026-12-11', 'vacía: abre en hoy');
assert.equal(toIsoDate(pickerStart('2026-12-24', today, now)), '2026-12-24', 'válida y futura: abre en ella');
assert.equal(toIsoDate(pickerStart('2026-12-11', today, now)), '2026-12-11', 'hoy mismo se puede');
assert.equal(toIsoDate(pickerStart('2026-12-01', today, now)), '2026-12-11', 'pasada: abre en el mínimo');
assert.equal(toIsoDate(pickerStart('2026-02-30', today, now)), '2026-12-11', 'mal escrita: abre en el mínimo');
assert.equal(toIsoDate(pickerStart('', null, now)), '2026-12-11', 'sin mínimo: abre en hoy');
assert.equal(pickedValue(new Date(2026, 11, 24, 15, 0), today), '2026-12-24');
assert.equal(pickedValue(new Date(2026, 11, 10), today), '2026-12-11', 'nunca antes del mínimo');
assert.equal(pickedValue(new Date(2026, 11, 10), null), '2026-12-10', 'sin mínimo, lo escogido');
assert.equal(isBeforeMin('2026-12-10', today), true);
assert.equal(isBeforeMin('2026-12-11', today), false);
assert.equal(isBeforeMin('2027-01-01', today), false);
assert.equal(isBeforeMin('', today), false, 'vacía no avisa');
assert.equal(isBeforeMin('2026-12', today), false, 'a medio escribir no avisa (lo dice la validación de formato)');
assert.equal(isBeforeMin('2026-12-10', null), false);

// ---------------- quitar fecha
assert.equal(clearedDate(), '');

console.log('DateField: formateo, mínimo hoy y quitar fecha OK');
