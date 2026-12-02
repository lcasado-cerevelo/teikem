// Prueba del idioma preferido (Lote F2). Uso: npm run test:language (Node 22+).
import assert from 'node:assert/strict';
import { createLanguageSync } from '../src/lang/languageSync.ts';

function make({ local = null, session = true, fail = false } = {}) {
  const st = { local, screen: 'es', puts: [], session, fail };
  const sync = createLanguageSync({
    readLocal: async () => st.local,
    writeLocal: async (l) => { st.local = l; },
    apply: async (l) => { st.screen = l; },
    hasSession: () => st.session,
    putServer: async (l) => { if (st.fail) throw new Error('red'); st.puts.push(l); },
  });
  return { st, sync };
}

// El selector guarda local, aplica y llama al servidor una sola vez por cambio.
{
  const { st, sync } = make();
  await sync.choose('en');
  assert.deepEqual([st.local, st.screen, st.puts], ['en', 'en', ['en']]);
  await sync.choose('es');
  assert.deepEqual(st.puts, ['en', 'es']);
}
// Sin sesión no llama al servidor, pero sí guarda local.
{
  const { st, sync } = make({ session: false });
  await sync.choose('en');
  assert.deepEqual([st.local, st.puts.length], ['en', 0]);
}
// Si falla la red no lanza ni bloquea; el idioma local queda.
{
  const { st, sync } = make({ fail: true });
  await sync.choose('en');
  assert.deepEqual([st.local, st.screen], ['en', 'en']);
  // al iniciar sesión se reintenta porque el servidor aún no lo tiene
  st.fail = false;
  await sync.onServerLanguage('es');
  assert.deepEqual(st.puts, ['en']);
}
// La preferencia del servidor NO pisa la elección local.
{
  const { st, sync } = make({ local: 'en' });
  await sync.restore();
  await sync.onServerLanguage('en');
  assert.equal(st.screen, 'en');
  assert.equal(st.puts.length, 0, 'ya coinciden: no se llama');
  await sync.onServerLanguage('es');
  assert.equal(st.screen, 'en', 'manda el aparato');
  assert.deepEqual(st.puts, ['en']);
}
// Aparato nuevo (sin elección): se aplica el idioma del servidor, sin fijarlo como elección.
{
  const { st, sync } = make();
  await sync.restore();
  await sync.onServerLanguage('en');
  assert.deepEqual([st.screen, st.local, st.puts.length], ['en', null, 0]);
  await sync.onServerLanguage(null);
  assert.equal(st.screen, 'en');
  await sync.onServerLanguage('xx');
  assert.equal(st.screen, 'en');
}
console.log('test-language-sync: ok');
