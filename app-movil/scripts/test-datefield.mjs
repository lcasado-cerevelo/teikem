// Prueba de las reglas puras del campo de fecha con calendario (DateField): formateo, mínimo hoy y «Quitar fecha». Uso: npm run test:datefield (Node 22+).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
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

// ---------------- REGLA DEL DUEÑO — FECHAS (2026-12-11; auditoría en docs/auditoria-campos-de-fecha-2026-12-15.md): todo campo de fecha de la app lleva
// CALENDARIO como ícono y tocar el campo vacío lo abre: aquí eso es el `DateField` (components/DateField.tsx). Escáner de los .tsx de producción con el analizador
// de TypeScript (los comentarios no cuentan): falla ante un `placeholder` literal con forma de fecha, un TextInput/FormInput/Field cuya etiqueta o ejemplo es
// una clave de fecha (…DATE…, …FECHA…, …EXPIR…) o un <input type="date"> fuera del DateField. Excepciones abajo, cada una con su porqué.
const EXCEPTIONS = {
  // el propio DateField en la web (solo el recorrido visual): es el <input type="date"> del navegador, con su ícono y abre al tocarlo vacío (showPicker)
  'components/DateField.tsx:native': 'kit: versión web del DateField',
};
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const DATE_LIKE = /^\s*((AAAA|YYYY|aaaa|yyyy|\d{4})[-/.](MM|mm|\d{1,2})[-/.](DD|dd|\d{1,2})|(DD|MM|dd|mm|\d{1,2})[-/.](MM|DD|mm|dd|\d{1,2})[-/.](AAAA|YYYY|aaaa|yyyy|\d{4}))\s*$/;
const DATE_KEY = /(^|[._])(\w*DATE\w*|\w*FECHA\w*|\w*EXPIR\w*)$/i;
const TEXT_FIELDS = new Set(['TextInput', 'FormInput', 'Field', 'PasswordInput']);
const tsxFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  if (e.isDirectory()) return e.name === 'node_modules' ? [] : tsxFiles(p);
  return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : [];
});
const literalOf = (init) => {
  if (!init) return null;
  if (ts.isStringLiteral(init)) return init.text;
  if (ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression))) return init.expression.text;
  return null;
};
const tKeyOf = (init) => {
  if (!init || !ts.isJsxExpression(init) || !init.expression || !ts.isCallExpression(init.expression)) return null;
  const arg = init.expression.arguments[0];
  return init.expression.expression.getText() === 't' && arg && ts.isStringLiteral(arg) ? arg.text : null;
};
const findings = [];
for (const file of tsxFiles(SRC)) {
  const rel = relative(SRC, file).split(sep).join('/');
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const add = (node, rule, what) => findings.push({ key: `${rel}:${rule}`, where: `${rel}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${what}` });
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      const attrs = new Map();
      for (const p of node.attributes.properties) if (ts.isJsxAttribute(p)) attrs.set(p.name.getText(sf), p.initializer);
      const ph = literalOf(attrs.get('placeholder'));
      if (ph && DATE_LIKE.test(ph)) add(node, 'placeholder', `placeholder "${ph}" con forma de fecha: use DateField`);
      if (TEXT_FIELDS.has(tag)) {
        const key = tKeyOf(attrs.get('label')) ?? tKeyOf(attrs.get('placeholder')) ?? tKeyOf(attrs.get('accessibilityLabel'));
        if (key && DATE_KEY.test(key)) add(node, 'text', `${tag} de texto para «${key}»: use DateField`);
      }
    }
    // createElement('input', { type: 'date' }) (la versión web)
    if (ts.isCallExpression(node) && node.expression.getText(sf) === 'createElement' && node.arguments[0] && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === 'input') {
      const props = node.arguments[1];
      if (props && /type:\s*'(date|datetime-local|month|week)'/.test(props.getText(sf))) add(node, 'native', '<input type="date">: use DateField');
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}
assert.deepEqual(findings.filter((f) => !(f.key in EXCEPTIONS)).map((f) => f.where), [], 'campos de fecha sin calendario');
const foundKeys = new Set(findings.map((f) => f.key));
assert.deepEqual(Object.keys(EXCEPTIONS).filter((k) => !foundKeys.has(k)), [], 'excepciones que ya no hacen falta');
// el DateField sigue trayendo el ícono del calendario y abriéndolo al tocar el campo vacío
const dateField = readFileSync(join(SRC, 'components/DateField.tsx'), 'utf8');
assert.match(dateField, /name="calendar-outline"/);
assert.match(dateField, /onFocus=\{\(\) => \{ if \(value === ''\) \{ Keyboard\.dismiss\(\); open\(\); \} \}\}/);
assert.match(dateField, /showPicker\(\)/);

console.log('DateField: formateo, mínimo hoy, quitar fecha y regla de fechas (escáner) OK');
