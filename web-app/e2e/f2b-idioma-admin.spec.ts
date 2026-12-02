// Mensajes bilingües F2b — el idioma lo pueden cambiar también los administradores; nadie se queda sin idioma. Contra el API real de pruebas (SIN correo).
// (a) ficha del cliente: «Idioma de los avisos» se cambia a English, se guarda (PATCH del perfil) y se relee; (b) Ajustes de la compañía: se cambia el idioma por omisión;
// (c) Nuevo usuario sin elegir idioma: sale preseleccionado el de la compañía y la persona queda con él; (d) «Nueva compañía» pide el idioma (por omisión español).
// Capturas es/en y claro/oscuro: docs/manual/frontend/img/f2b-*.png.
// Correr: WEB_URL=http://localhost:5185 API_URL=http://localhost:5184 npx playwright test f2b-idioma --project=escritorio --no-deps --trace off --workers=1
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { API_URL, apiHeaders, createClient, login, LETTERS } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 1 })
test.setTimeout(240_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const DB = process.env.E2E_DB ?? 'TeikemL2web'

/** Lee la columna PreferredLang de un usuario directo de la base desechable. */
function userLang(email: string): string {
  const out = execFileSync('/opt/mssql-tools18/bin/sqlcmd', ['-S', 'localhost', '-U', 'sa', '-P', 'Teikem_Dev_2026!', '-C', '-d', DB, '-h', '-1', '-W', '-Q', `SET NOCOUNT ON; SELECT PreferredLang FROM dbo.AspNetUsers WHERE Email = N'${email}'`]).toString()
  return out.trim()
}

async function shotTheme(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((th) => { localStorage.setItem('teikem.theme', th); document.documentElement.setAttribute('data-theme', th) }, theme)
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(SHOTS, `f2b-${name}-${theme}.png`) })
  }
  await page.evaluate(() => { localStorage.setItem('teikem.theme', 'light'); document.documentElement.setAttribute('data-theme', 'light') })
}

test('El administrador cambia el idioma del cliente y de la compañía; el usuario nuevo toma el de la compañía', async ({ page, request }) => {
  const headers = await apiHeaders(request)
  const settings = (await (await request.get(`${API_URL}/api/v1/tenant/settings`, { headers })).json()) as { defaultLangCode: string }
  expect(['es', 'en']).toContain(settings.defaultLangCode)
  const originalLang = settings.defaultLangCode
  const putCompanyLang = (lang: string) => request.put(`${API_URL}/api/v1/tenant/settings`, { headers, data: { defaultLangCode: lang } })
  await putCompanyLang('es')
  const client = await createClient(request, headers, `Idioma F2b ${LETTERS}`)
  expect(((await (await request.get(`${API_URL}/api/v1/clients/${client.publicId}`, { headers })).json()) as { noticeLang: string }).noticeLang).toBe('es')   // cliente nuevo sin idioma: el de la compañía

  await login(page)

  // ---- (a) ficha del cliente
  await page.goto(`/catalog/clients?client=${client.publicId}`)
  await page.getByText('Avisos al cliente', { exact: true }).first().click()
  const sel = page.getByLabel('Idioma de los avisos')
  await expect(sel).toBeVisible({ timeout: 30_000 })
  await expect(sel).toHaveValue('es')   // cliente nuevo: el de la compañía
  await sel.scrollIntoViewIfNeeded()
  await shotTheme(page, 'cliente-avisos-es')
  const patch = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith(`/clients/${client.publicId}/profile`))
  await sel.selectOption('en')
  expect((await patch).ok()).toBeTruthy()
  const detail = (await (await request.get(`${API_URL}/api/v1/clients/${client.publicId}`, { headers })).json()) as { noticeLang: string }
  expect(detail.noticeLang).toBe('en')
  await page.reload()
  await page.getByText('Avisos al cliente', { exact: true }).first().click()
  await expect(page.getByLabel('Idioma de los avisos')).toHaveValue('en', { timeout: 30_000 })
  await page.getByLabel('Idioma de los avisos').scrollIntoViewIfNeeded()
  await shotTheme(page, 'cliente-avisos-en')

  // ---- (b) Ajustes de la compañía: idioma por omisión
  await page.goto('/system/settings')
  const lang = page.getByLabel('Idioma por defecto')
  await expect(lang).toBeVisible({ timeout: 30_000 })
  await expect(lang).toHaveValue('es')
  await shotTheme(page, 'compania-es')
  await lang.selectOption('en')
  await page.getByRole('button', { name: 'Guardar' }).first().click()
  await expect.poll(async () => ((await (await request.get(`${API_URL}/api/v1/tenant/settings`, { headers })).json()) as { defaultLangCode: string }).defaultLangCode).toBe('en')
  await page.reload()
  await expect(page.getByLabel('Idioma por defecto')).toHaveValue('en', { timeout: 30_000 })

  // ---- (c) Nuevo usuario sin tocar el idioma: preseleccionado el de la compañía (English) y queda con él
  await page.goto('/system/users')
  await page.getByRole('tab', { name: 'Usuarios', exact: true }).click()
  await page.getByRole('button', { name: 'Nuevo usuario' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Idioma')).toHaveValue('en', { timeout: 30_000 })
  const email = `f2b.${LETTERS.toLowerCase()}@demo.test`
  await dialog.getByLabel('Correo electrónico').fill(email)
  await dialog.getByLabel('Nombre', { exact: true }).fill('Persona Idioma')
  await shotTheme(page, 'usuario-nuevo')
  const post = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/v1/users'))
  await dialog.getByRole('button', { name: 'Guardar' }).click()
  const res = await post
  expect(res.ok(), await res.text()).toBeTruthy()
  expect(JSON.parse(res.request().postData() ?? '{}')).not.toHaveProperty('preferredLang')   // no tocó el selector: lo pone el servidor
  expect(userLang(email)).toBe('en')
  await page.getByRole('button', { name: 'Listo' }).click()

  // el mismo alta eligiendo español
  await page.getByRole('button', { name: 'Nuevo usuario' }).click()
  const d2 = page.getByRole('dialog')
  await d2.getByLabel('Idioma').selectOption('es')
  const email2 = `f2b2.${LETTERS.toLowerCase()}@demo.test`
  await d2.getByLabel('Correo electrónico').fill(email2)
  await d2.getByLabel('Nombre', { exact: true }).fill('Persona Idioma Dos')
  const post2 = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/v1/users'))
  await d2.getByRole('button', { name: 'Guardar' }).click()
  expect((await post2).ok()).toBeTruthy()
  expect(userLang(email2)).toBe('es')
  await page.getByRole('button', { name: 'Listo' }).click()

  // ---- (d) la misma pantalla con la interfaz en inglés (elección local del navegador: no toca lo guardado en el servidor)
  await page.evaluate(() => localStorage.setItem('teikem.lang', 'en'))
  await page.goto(`/catalog/clients?client=${client.publicId}`)
  await page.getByText('Client notifications', { exact: true }).first().click()
  const selEn = page.getByLabel('Language of notices')
  await expect(selEn).toHaveValue('en', { timeout: 30_000 })
  await selEn.scrollIntoViewIfNeeded()
  await shotTheme(page, 'cliente-ui-en')
  await page.goto('/system/users')
  await page.getByRole('tab', { name: 'Users', exact: true }).click()
  await page.getByRole('button', { name: 'New user' }).click()
  await expect(page.getByRole('dialog').getByLabel('Language')).toHaveValue('en', { timeout: 30_000 })
  await shotTheme(page, 'usuario-nuevo-ui-en')
  await page.evaluate(() => localStorage.setItem('teikem.lang', 'es'))

  // ---- (e) se deja la compañía como estaba
  await putCompanyLang(originalLang)
})
