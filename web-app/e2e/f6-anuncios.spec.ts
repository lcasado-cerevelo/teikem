// Mensajes bilingües F6 (M2) — «Enviar avisos» con versión en inglés opcional. Contra el API real de pruebas (SIN correo).
// El administrador (español) envía a Carlos (que lee en inglés) un aviso solo en español y otro con las dos versiones: la campanita de Carlos
// muestra el primero tal cual y el segundo en inglés; el historial del administrador muestra las dos versiones. Capturas es/en, claro/oscuro:
// docs/manual/frontend/img/f6-*.png.
// Correr: WEB_URL=http://localhost:5721 API_URL=http://localhost:5720 npx playwright test f6-anuncios --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { ADMIN, API_URL, LETTERS, type AuthResultDto } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 1 })
test.setTimeout(240_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const CARLOS = { email: 'teikem+dispatch@cerevelo.com', password: ADMIN.password }

async function apiToken(request: APIRequestContext, who: { email: string; password: string }): Promise<string> {
  let res = await request.post(`${API_URL}/api/v1/auth/login`, { data: who })
  let body = (await res.json()) as AuthResultDto
  if (body.status === 'tenant_selection') {
    const tenant = body.tenants?.find((t) => t.isDefault) ?? body.tenants?.[0]
    res = await request.post(`${API_URL}/api/v1/auth/login`, { data: { ...who, tenantId: tenant?.tenantId } })
    body = (await res.json()) as AuthResultDto
  }
  expect(body.status).toBe('ok')
  return body.tokens?.accessToken ?? ''
}

async function loginAs(page: Page, who: { email: string; password: string }) {
  await page.goto('/login')
  await page.getByLabel(/Correo electrónico|Email/).fill(who.email)
  await page.getByLabel(/^(Contraseña|Password)$/).fill(who.password)
  await page.getByRole('button', { name: /Entrar|Sign in/ }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
  if (new URL(page.url()).pathname === '/select-tenant') await page.locator('.tenant-list button').first().click()
  await page.waitForURL((url) => url.pathname === '/')
}

async function setLang(page: Page, lang: 'es' | 'en') {
  await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
  await page.reload()
  await page.waitForLoadState('networkidle')
}

async function shotTheme(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((th) => { localStorage.setItem('teikem.theme', th); document.documentElement.setAttribute('data-theme', th) }, theme)
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(SHOTS, `f6-${name}-${theme}.png`), fullPage: true, animations: 'disabled', caret: 'hide' })
  }
  await page.evaluate(() => { localStorage.setItem('teikem.theme', 'light'); document.documentElement.setAttribute('data-theme', 'light') })
}

test('Un aviso solo en español y otro con las dos versiones: quien lee en inglés recibe cada uno como corresponde', async ({ page, request, browser, isMobile }) => {
  test.skip(isMobile, 'solo escritorio')
  const onlyEs = `Aviso solo español ${LETTERS}`
  const bothEs = `Cierre de inventario ${LETTERS}`
  const bothEn = `Inventory closing ${LETTERS}`

  // Carlos lee en inglés (idioma preferido en el servidor)
  const carlosToken = await apiToken(request, CARLOS)
  const put = await request.put(`${API_URL}/api/v1/me/language`, { headers: { Authorization: `Bearer ${carlosToken}` }, data: { lang: 'en' } })
  expect(put.ok(), await put.text()).toBeTruthy()

  const carlosCtx = await browser.newContext({ locale: 'es-PR', viewport: { width: 1280, height: 900 } })
  const carlos = await carlosCtx.newPage()
  await loginAs(carlos, CARLOS)
  await carlos.evaluate(() => localStorage.setItem('teikem.lang', 'en'))
  await carlos.reload()

  await page.setViewportSize({ width: 1280, height: 1350 })   // la página se mueve dentro del shell: se alarga la ventana para ver todo
  await loginAs(page, ADMIN)
  await page.evaluate(() => localStorage.setItem('teikem.lang', 'es'))
  await page.goto('/system/announcements')
  await expect(page.getByRole('heading', { level: 1, name: 'Enviar avisos' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Si solo escribe un idioma, todos reciben ese; si escribe los dos, cada persona lo recibe en el suyo.')).toBeVisible()
  await shotTheme(page, 'formulario-es')

  const pickCarlos = async () => {
    await page.getByRole('combobox', { name: 'Para' }).fill('carlos')
    await page.getByRole('listbox').getByRole('option').filter({ hasText: 'Carlos Rivera' }).click()
  }

  // 1) solo español
  await pickCarlos()
  await page.getByLabel('Título', { exact: true }).fill(onlyEs)
  await page.getByLabel('Texto (opcional)').fill('Texto solo en español.')
  await page.getByRole('button', { name: 'Enviar aviso' }).click()
  await expect(page.locator('.toast.on').first()).toContainText('Aviso enviado a 1 personas')

  // 2) con un error del servidor: título en inglés sin texto en inglés → el mensaje sale bajo el campo y no se pierde lo escrito
  await pickCarlos()
  await page.getByLabel('Título', { exact: true }).fill(bothEs)
  await page.getByLabel('Texto (opcional)').fill('Cerramos el inventario el viernes.')
  await page.getByLabel('Título en inglés').fill(bothEn)
  await page.getByRole('button', { name: 'Enviar aviso' }).click()
  await expect(page.getByText('Escriba también el texto del aviso en inglés.')).toBeVisible()
  await expect(page.getByLabel('Título en inglés')).toHaveValue(bothEn)
  await shotTheme(page, 'formulario-error-es')

  // 3) con las dos versiones
  await page.getByLabel('Texto en inglés').fill('We close the inventory on Friday.')
  await page.getByRole('button', { name: 'Enviar aviso' }).click()
  await expect(page.locator('.toast.on').first()).toContainText('Aviso enviado a 1 personas')

  // la campanita de Carlos (en inglés): el primero en español (no hay otro), el segundo en inglés
  await carlos.reload()
  const bell = carlos.getByRole('button', { name: /^(Notices|Avisos)/ })
  await expect(bell).toBeVisible({ timeout: 20_000 })
  await bell.click()
  const pop = carlos.getByRole('dialog', { name: /Notices|Avisos/ })
  await expect(pop).toContainText(onlyEs)
  await expect(pop).toContainText('Texto solo en español.')
  await expect(pop).toContainText(bothEn)
  await expect(pop).toContainText('We close the inventory on Friday.')
  await expect(pop).not.toContainText(bothEs)
  await expect(pop).not.toContainText('Cerramos el inventario el viernes.')
  await shotTheme(carlos, 'campanita-en')

  // historial del administrador: las dos versiones (es y en)
  await page.reload()
  const row = page.locator('tr', { hasText: bothEs })
  await expect(row).toContainText(bothEn)
  await expect(row).toContainText('We close the inventory on Friday.')
  await expect(page.locator('tr', { hasText: onlyEs })).not.toContainText('EN')
  await page.getByRole('heading', { name: 'Avisos enviados' }).scrollIntoViewIfNeeded()
  await shotTheme(page, 'historial-es')
  await setLang(page, 'en')
  await expect(page.getByRole('heading', { level: 1, name: 'Send notices' })).toBeVisible()
  await expect(page.getByText('Optional. If you only write one language, everyone receives that one; if you write both, each person receives it in their own.', { exact: false })).toBeVisible()
  await shotTheme(page, 'formulario-en')

  await carlosCtx.close()
  // Carlos vuelve a su idioma por omisión para no dejar la base rara
  await request.put(`${API_URL}/api/v1/me/language`, { headers: { Authorization: `Bearer ${carlosToken}` }, data: { lang: 'es' } })
})
