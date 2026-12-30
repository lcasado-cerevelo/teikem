// Mensajes bilingües F5 (K2) — los roles de plantilla se muestran en el idioma de la pantalla («Despachador» / «Dispatcher») sin cambiar la base:
// Sistema → Roles y usuarios: la lista de roles, los chips de rol de cada usuario y el selector de roles del usuario. Un rol renombrado se queda tal cual.
// Contra el API real de pruebas (SIN correo). Capturas es/en: SHOTS_DIR (por omisión docs/manual/frontend/img/f5-*.png).
// Correr: WEB_URL=http://localhost:5472 API_URL=http://localhost:5471 npx playwright test f5-nombres-roles --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { showMostRows } from './listHelpers'
import { login } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 1 })
test.setTimeout(180_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))

async function setLang(page: Page, lang: 'es' | 'en') {
  await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
  await page.reload()
  await page.waitForLoadState('networkidle')
}

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true, animations: 'disabled', caret: 'hide' })
}

test('los roles de plantilla salen en el idioma de la pantalla', async ({ page, isMobile }) => {
  test.skip(isMobile, 'solo escritorio')
  await login(page)
  await page.goto('/system/users')
  await page.waitForLoadState('networkidle')

  for (const lang of ['es', 'en'] as const) {
    await setLang(page, lang)
    const names = lang === 'es' ? ['Despachador', 'Facturación', 'Admin de compañía'] : ['Dispatcher', 'Billing', 'Tenant admin']
    // pestaña Roles (la primera): la lista con los nombres traducidos y sin la clave interna
    const table = page.locator('table').first()
    await expect(table).toBeVisible()
    await showMostRows(page)
    for (const n of names) await expect(table.getByText(n, { exact: true }).first()).toBeVisible()
    await expect(table.getByText('TenantAdmin', { exact: true })).toHaveCount(0)
    await expect(table.getByText('WarehouseOperator', { exact: true })).toHaveCount(0)
    await shot(page, `f5-roles-${lang}`)

    // pestaña Usuarios: los chips de rol
    await page.getByRole('tab', { name: lang === 'es' ? 'Usuarios' : 'Users' }).click()
    await page.waitForLoadState('networkidle')
    await expect(page.locator('.chip', { hasText: lang === 'es' ? 'Admin de compañía' : 'Tenant admin' }).first()).toBeVisible()
    await expect(page.locator('.chip', { hasText: /^TenantAdmin$/ })).toHaveCount(0)
    await shot(page, `f5-usuarios-${lang}`)
    // el selector de roles del usuario
    await page.locator('button.linklike', { hasText: lang === 'es' ? 'Admin de compañía' : 'Tenant admin' }).first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(lang === 'es' ? 'Admin de compañía' : 'Tenant admin').first()).toBeVisible()
    await shot(page, `f5-usuario-roles-${lang}`)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.getByRole('tab', { name: 'Roles' }).click()
    await page.waitForLoadState('networkidle')
  }
})
