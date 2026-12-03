// Paridad es/en y escáner de literales en español (Lote F8). Uso: npm run test:i18n (Node 22+).
// 1) es.json y en.json con las mismas claves y los mismos marcadores {{nombre}}.
// 2) Valores iguales en ambos idiomas con más de 12 caracteres: solo los de SAME_OK.
// 3) Ningún .ts/.tsx de producción con texto visible en español escrito directo
//    (texto JSX, atributos de texto, Alert/Toast, throw new Error), salvo LITERAL_OK.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, 'src/lang', f), 'utf8'));

// Valores que se escriben igual en los dos idiomas (nombres propios, siglas, términos de uso común).
const SAME_OK = new Set([
  'translation.POWERED_BY', // nombre de marca
  'translation.PROFILE.AUTO_SYNC_MINUTES', // «{{count}} min» es igual en ambos idiomas
  'translation.SALES_ORDER.STOCK.BACKORDER_CHIP', // «Backorder» es el término de uso en ambos idiomas
]);

// Literales permitidos: archivo (relativo a src) -> fragmentos de texto aceptados y por qué.
const LITERAL_OK = {
  'config/env.ts': ['Falta la variable'], // error de desarrollo al compilar sin .env; nunca lo ve un usuario
  'services/auth/teikemAuth.ts': ['Respuesta de autenticación sin tokens'], // error interno; la pantalla de acceso muestra un texto genérico traducido
};

function flat(o, p = '', r = {}) {
  for (const [k, v] of Object.entries(o)) {
    const q = p ? `${p}.${k}` : k;
    if (v && typeof v === 'object') flat(v, q, r); else r[q] = String(v);
  }
  return r;
}
const marks = (s) => (s.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).map((x) => x.replace(/[{}\s]/g, '')).sort().join(',');

const es = flat(read('es.json'));
const en = flat(read('en.json'));
const kes = Object.keys(es);
const missingEn = kes.filter((k) => !(k in en));
const missingEs = Object.keys(en).filter((k) => !(k in es));
assert.deepEqual(missingEn, [], `Claves de es.json que faltan en en.json:\n${missingEn.join('\n')}`);
assert.deepEqual(missingEs, [], `Claves de en.json que faltan en es.json:\n${missingEs.join('\n')}`);

const badMarks = kes.filter((k) => marks(es[k]) !== marks(en[k]));
assert.deepEqual(badMarks, [], `Marcadores {{...}} distintos entre idiomas:\n${badMarks.join('\n')}`);

const same = kes.filter((k) => es[k] === en[k] && es[k].length > 12 && !SAME_OK.has(k));
assert.deepEqual(same, [], `Inglés idéntico al español (traduzca o agregue a SAME_OK):\n${same.map((k) => `${k} = ${es[k]}`).join('\n')}`);
console.log(`paridad: ${kes.length} claves, ${SAME_OK.size} iguales declaradas`);

// --- Escáner de literales ---
const SPANISH_CHARS = /[áéíóúñÁÉÍÓÚÑ¿¡]/;
const SPANISH_WORDS = /\b(el|la|los|las|del|para|por|sin|con|una|se|que|sus|falta|error|guardar|cancelar|aceptar|enviar|cargando|pedido|entrega|ruta|cliente|siguiente|atrás|volver|buscar)\b/i;
const looksSpanish = (s) => {
  const t = s.trim();
  if (t.length < 3) return false;
  if (!/\s/.test(t)) return SPANISH_CHARS.test(t) || /^(cancelar|aceptar|guardar|enviar|cargando|buscar|volver|siguiente|error)$/i.test(t);
  return SPANISH_CHARS.test(t) || (new Set(t.toLowerCase().match(new RegExp(SPANISH_WORDS.source, 'gi')) ?? []).size >= 2 && /^[A-Za-zÀ-ÿ¿¡][^<>{}=;]*$/.test(t));
};
const TEXT_ATTRS = new Set(['title', 'placeholder', 'accessibilityLabel', 'accessibilityHint', 'alt', 'label', 'subtitle', 'description', 'headerTitle']);

function files(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'lang') files(p, out); }
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\./.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const found = [];
for (const f of files(path.join(root, 'src'))) {
  const rel = path.relative(path.join(root, 'src'), f).split(path.sep).join('/');
  const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const report = (node, text) => {
    if (!looksSpanish(text)) return;
    if ((LITERAL_OK[rel] ?? []).some((frag) => text.includes(frag))) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
    found.push(`${rel}:${line + 1}: ${text.trim().slice(0, 80)}`);
  };
  const textOf = (n) => (ts.isStringLiteralLike(n) ? n.text : ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((s) => s.literal.text).join(' ') : null);
  const visit = (n) => {
    if (ts.isJsxText(n)) report(n, n.getText());
    else if (ts.isJsxAttribute(n) && TEXT_ATTRS.has(n.name.getText()) && n.initializer) {
      const init = ts.isJsxExpression(n.initializer) ? n.initializer.expression : n.initializer;
      const t = init && textOf(init);
      if (t != null) report(n, t);
    } else if (ts.isNewExpression(n) && n.expression.getText() === 'Error' && n.arguments?.[0]) {
      const t = textOf(n.arguments[0]);
      if (t != null) report(n, t);
    } else if (ts.isCallExpression(n) && /^(Alert\.alert|ToastAndroid\.show)$/.test(n.expression.getText())) {
      for (const a of n.arguments) { const t = textOf(a); if (t != null) report(a, t); }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
assert.deepEqual(found, [], `Texto en español escrito directo (use t('CLAVE') en es y en):\n${found.join('\n')}`);
console.log('literales: sin texto en español escrito directo');
