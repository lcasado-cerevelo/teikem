// Cambiar el idioma de los avisos de un chofer desde su ficha (PATCH /drivers/{id} con preferredLang). API de pruebas SIN correo.
// Captura: docs/manual/frontend/img/f9-chofer-idioma-*.png
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

const API_URL = process.env.API_URL ?? 'http://localhost:5000'
const ADMIN = { email: process.env.TEIKEM_ADMIN_EMAIL ?? 'teikem+admin@cerevelo.com', password: process.env.TEIKEM_ADMIN_PASSWORD ?? 'Teikem_Admin_2026!' }
const IMG_DIR = process.env.SHOTS_DIR ? `${process.env.SHOTS_DIR}/` : fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const SUFFIX = String(Date.now()).slice(-6).replace(/\d/g, (d) => 'ABCDEFGHJK'[Number(d)])

test.use({ locale: 'es-PR' })
test.setTimeout(180_000)

async function token(request: import('@playwright/test').APIRequestContext): Promise<string> {
  let res = await request.post(`${API_URL}/api/v1/auth/login`, { data: ADMIN })
  let body = await res.json()
  if (body.status === 'tenant_selection') {
    const t = body.tenants?.find((x: { isDefault?: boolean }) => x.isDefault) ?? body.tenants?.[0]
    res = await request.post(`${API_URL}/api/v1/auth/login`, { data: { ...ADMIN, tenantId: t?.tenantId } })
    body = await res.json()
  }
  return body.tokens?.accessToken ?? ''
}

async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(ADMIN.email)
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
  if (new URL(page.url()).pathname === '/select-tenant') await page.locator('.tenant-list button').first().click()
  await page.waitForURL((url) => url.pathname === '/')
}

test('el idioma de los avisos del chofer se cambia en su ficha y queda guardado', async ({ page, request }, testInfo) => {
  const headers = { Authorization: `Bearer ${await token(request)}` }
  const code = `ID${SUFFIX}`
  const name = `Chofer idioma ${SUFFIX}`
  const created = await request.post(`${API_URL}/api/v1/drivers`, { headers, data: { code, fullName: name } })
  expect(created.ok(), await created.text()).toBeTruthy()
  const driver = (await created.json()) as { publicId: string; preferredLang: string }
  expect(driver.preferredLang).toBe('es')

  await login(page)
  await page.goto('/catalog/drivers')
  await page.getByText(name).first().click()
  const ficha = page.getByRole('heading', { level: 2, name: 'Ficha del chofer', exact: true }).locator('xpath=ancestor::section[1]')
  // la lista abre sola la ficha del primer chofer: hasta que cambie a la del nuestro, el «Idioma» que se ve es el del otro
  await expect(ficha.getByLabel(/^Nombre/)).toHaveValue(name)
  await expect(ficha.getByLabel('Idioma')).toHaveValue('es')
  await ficha.getByLabel('Idioma').selectOption('en')
  await page.screenshot({ path: `${IMG_DIR}f9-chofer-idioma-es.png`, animations: 'disabled' })
  await ficha.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.locator('.toast.on', { hasText: 'Cambios guardados.' })).toBeVisible()
  const saved = await request.get(`${API_URL}/api/v1/drivers/${driver.publicId}`, { headers })
  expect(((await saved.json()) as { preferredLang: string }).preferredLang).toBe('en')

  if (!testInfo.project.name.startsWith('movil')) {
    mkdirSync(IMG_DIR, { recursive: true })
    await page.evaluate(() => { localStorage.setItem('teikem.theme', 'dark'); document.documentElement.setAttribute('data-theme', 'dark') })
    await page.mouse.move(0, 0)
    await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
    await page.screenshot({ path: `${IMG_DIR}f9-chofer-idioma-oscuro.png`, animations: 'disabled' })
  }
})
