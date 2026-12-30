// Mensajes bilingües P4 — el selector de idioma guarda la preferencia en el servidor (PUT /api/v1/me/language), contra el API real de pruebas (SIN correo).
// (a) cambiar a inglés con el selector y entrar en un navegador NUEVO (sin localStorage): la pantalla arranca en inglés (viene del servidor);
// (b) con elección local en español, la preferencia guardada en inglés NO la pisa.
// Correr: WEB_URL=http://localhost:5175 API_URL=http://localhost:5174 npx playwright test mensajes-p4 --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Browser } from '@playwright/test'
import { ADMIN, API_URL, apiHeaders, login } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2 })
test.setTimeout(120_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))

/** Navegador nuevo: contexto sin localStorage ni sesión; entra y devuelve la página ya dentro. */
async function freshLogin(browser: Browser, localLang?: 'es' | 'en') {
  // contexto VACÍO a propósito: la configuración de los recorridos deja el idioma elegido en español en todo navegador (playwright.config.ts)
  const context = await browser.newContext({ locale: 'es-PR', deviceScaleFactor: 2, storageState: { cookies: [], origins: [] } })
  if (localLang) await context.addInitScript((l) => localStorage.setItem('teikem.lang', l), localLang)
  const page = await context.newPage()
  await login(page)
  return { context, page }
}

test('El idioma elegido se guarda en el servidor y un navegador nuevo arranca en él', async ({ page, browser, request }) => {
  mkdirSync(SHOTS, { recursive: true })
  const headers = await apiHeaders(request)
  // punto de partida: la cuenta guarda español
  await request.put(`${API_URL}/api/v1/me/language`, { headers, data: { lang: 'es' } })

  // (a) con sesión se cambia a inglés con el selector: una sola llamada PUT
  await login(page)
  const puts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().endsWith('/api/v1/me/language')) puts.push(r.postData() ?? '')
  })
  await page.getByRole('button', { name: 'Idioma' }).click()
  await page.getByRole('menuitemradio', { name: 'English' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect.poll(() => puts.length).toBe(1)
  const me = await request.get(`${API_URL}/api/v1/me`, { headers })
  expect(((await me.json()) as { preferredLang?: string }).preferredLang).toBe('en')

  // navegador NUEVO, sin localStorage: tras el login la pantalla está en inglés
  const nuevo = await freshLogin(browser)
  await expect(nuevo.page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(nuevo.page.locator('html')).toHaveAttribute('lang', 'en')
  expect(await nuevo.page.evaluate(() => localStorage.getItem('teikem.lang'))).toBe('en')
  await nuevo.page.waitForLoadState('networkidle')
  await nuevo.page.screenshot({ path: join(SHOTS, 'p4-idioma-navegador-nuevo-en.png') })
  await nuevo.context.close()

  // (b) elección local en español: la preferencia del servidor (inglés) no la pisa
  const local = await freshLogin(browser, 'es')
  await expect(local.page.getByRole('button', { name: 'Salir' })).toBeVisible()
  await expect(local.page.locator('html')).toHaveAttribute('lang', 'es')
  await local.page.waitForTimeout(1500)
  await expect(local.page.getByRole('button', { name: 'Salir' })).toBeVisible()
  const meDespues = await request.get(`${API_URL}/api/v1/me`, { headers })
  expect(((await meDespues.json()) as { preferredLang?: string }).preferredLang).toBe('en')
  await local.page.screenshot({ path: join(SHOTS, 'p4-idioma-eleccion-local-es.png') })
  await local.context.close()

  // se deja la cuenta como estaba
  await request.put(`${API_URL}/api/v1/me/language`, { headers, data: { lang: 'es' } })
  expect(ADMIN.email).toBeTruthy()
})
