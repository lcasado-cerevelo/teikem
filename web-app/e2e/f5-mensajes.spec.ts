// Mensajes bilingües F5 (K3) — los nombres que SIEMBRA la plataforma salen en el idioma de la pantalla y lo que una persona renombró se queda tal cual:
// (a) análisis: lista de informes, de indicadores y de gráficos; (b) el Pulso; (c) Sistema → Roles y usuarios: lista de roles y selector de roles de «Nuevo usuario»,
// con un rol renombrado que NO se traduce; (d) plantilla de exportación «Formato estándar» (Contabilización de compras).
// Contra el API real de pruebas (SIN correo). La base guarda el español: el recorrido lo comprueba por SQL. Capturas es/en y claro/oscuro: docs/manual/frontend/img/f5-*.png.
// Requiere la base de pruebas en TEIKEM_E2E_DB (el módulo PURCHASING viene encendido en la compañía demo).
// Correr: WEB_URL=http://localhost:5492 API_URL=http://localhost:5491 TEIKEM_E2E_DB=Teikem_k3 npx playwright test f5-mensajes --project=escritorio --no-deps --trace off --workers=1
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { login } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 1 })
test.setTimeout(150_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const DB = process.env.TEIKEM_E2E_DB ?? 'Teikem_k3'

type Lang = 'es' | 'en'

function sql(query: string): string {
  return execFileSync('/opt/mssql-tools18/bin/sqlcmd', ['-S', 'localhost', '-U', 'sa', '-P', 'Teikem_Dev_2026!', '-C', '-I', '-d', DB, '-h', '-1', '-W', '-Q', `SET NOCOUNT ON; ${query}`]).toString().trim()
}

async function setLang(page: Page, lang: Lang) {
  await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
  await page.reload()
  await page.waitForLoadState('networkidle')
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((th) => { localStorage.setItem('teikem.theme', th); document.documentElement.setAttribute('data-theme', th) }, theme)
  await page.waitForTimeout(250)
}

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.mouse.move(0, 0)
  await page.waitForTimeout(1200) // las gráficas terminan su animación de entrada
  await page.screenshot({ path: join(SHOTS, `f5-${name}.png`), animations: 'disabled', caret: 'hide' })
}

/** Abre todos los grupos plegados de la galería de informes. */
async function openAllGroups(page: Page) {
  const toggles = page.locator('button.vw-toggle[aria-expanded="false"]')
  for (let n = await toggles.count(); n > 0; n = await toggles.count()) await toggles.first().click()
}

test('Los nombres sembrados salen en el idioma de la pantalla y lo renombrado se queda tal cual', async ({ page, isMobile }) => {
  test.skip(isMobile, 'solo escritorio')
  // renombres de una persona (la base sigue en español)
  sql(`UPDATE Role SET Name = N'Almacén propio' WHERE TenantId = 1 AND Name IN (N'WarehouseOperator', N'Almacén propio')`)
  sql(`UPDATE ChartDefinition SET Name = N'Mis movimientos' WHERE TenantId = 1 AND SeedKey = 'MOVEMENTS_BY_TYPE'`)
  // una corrida de contabilización de compras ya aceptada (para abrir «Exportar» y ver la plantilla), sembrada por SQL
  sql(`IF NOT EXISTS (SELECT 1 FROM AccountingRun WHERE TenantId = 1 AND Number = N'CMP-99901') INSERT INTO AccountingRun (PublicId, TenantId, Kind, Number, PeriodStart, PeriodEnd, StatusCodeId, CurrencyLookupId, LineCount, TotalAmount, UnpricedLineCount, GeneratedAtUtc)
    VALUES (NEWID(), 1, 'PURCHASES', N'CMP-99901', '2026-11-01', '2026-11-30', (SELECT StatusCodeId FROM StatusCode WHERE Entity = 'AccountingRunStatus' AND InternalCode = 'ACCEPTED'), (SELECT LookupCodeId FROM LookupCode WHERE Entity = 'Currency' AND InternalCode = 'USD'), 0, 0, 0, SYSUTCDATETIME())`)
  await login(page)

  // ------------------------------------------------------------ (a) análisis
  for (const lang of ['es', 'en'] as const) {
    const L = lang === 'es'
    await page.goto('/analytics/reports')
    await page.waitForLoadState('networkidle')
    await setLang(page, lang)
    await openAllGroups(page)
    await expect(page.locator('.vw-open b', { hasText: new RegExp(`^${L ? 'Actividad reciente' : 'Recent activity'}$`) }).first()).toBeVisible()
    await expect(page.locator('.vw-open b', { hasText: new RegExp(`^${L ? 'Kárdex de movimientos' : 'Movement ledger'}$`) }).first()).toBeVisible()
    // en inglés ningún informe de sistema queda con su nombre en español
    if (!L) for (const es of ['Actividad reciente', 'Kárdex de movimientos', 'Inventario bajo mínimo']) await expect(page.locator('.vw-open b', { hasText: new RegExp(`^${es}$`) })).toHaveCount(0)
    await shot(page, `informes-${lang}`)

    await page.goto('/analytics/indicators')
    await page.waitForLoadState('networkidle')
    await expect(page.getByText(L ? 'Usuarios activos' : 'Active users', { exact: true }).first()).toBeVisible()
    if (!L) await expect(page.getByText('Usuarios activos', { exact: true })).toHaveCount(0)
    await shot(page, `indicadores-${lang}`)

    await page.goto('/analytics/charts')
    await page.waitForLoadState('networkidle')
    const heading = (name: string) => page.getByRole('heading', { level: 2, name: new RegExp(`^${name}`) })
    await expect(heading(L ? 'Valor de inventario por categoría' : 'Inventory value by category').first()).toBeVisible()
    // el gráfico sembrado que una persona renombró se queda con su nombre en los dos idiomas
    await expect(heading('Mis movimientos').first()).toBeVisible()
    await expect(heading(L ? 'Movements by type' : 'Movimientos de inventario por tipo')).toHaveCount(0)
    if (!L) await expect(heading('Valor de inventario por categoría')).toHaveCount(0)
    await shot(page, `graficos-${lang}`)
  }
  // la base no cambió: sigue en español
  expect(sql(`SELECT COUNT(*) FROM ReportDefinition WHERE TenantId = 1 AND Name = N'Actividad reciente'`)).toBe('1')
  expect(sql(`SELECT COUNT(*) FROM ChartDefinition WHERE TenantId = 1 AND Name = N'Valor de inventario por categoría'`)).toBe('1')
  expect(sql(`SELECT COUNT(*) FROM ChartDefinition WHERE TenantId = 1 AND Name = N'Mis movimientos'`)).toBe('1')

  // ------------------------------------------------------------ (b) Pulso
  for (const lang of ['es', 'en'] as const) {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await setLang(page, lang)
    await expect(page.locator('main, #main').first()).toBeVisible()
    if (lang === 'en') {
      // ningún nombre sembrado en español asoma en el Pulso con la pantalla en inglés
      for (const es of ['Usuarios activos', 'Accesos fallidos', 'Documentos por vencer', 'Envíos en curso', 'Permisos denegados']) await expect(page.getByText(es, { exact: true })).toHaveCount(0)
    }
    await shot(page, `pulso-${lang}`)
  }
  await setTheme(page, 'dark')
  await shot(page, 'pulso-en-oscuro')
  await setTheme(page, 'light')

  // ------------------------------------------------------------ (c) roles y usuarios
  for (const lang of ['es', 'en'] as const) {
    const L = lang === 'es'
    await page.goto('/system/users')
    await page.waitForLoadState('networkidle')
    await setLang(page, lang)
    const table = page.locator('table').first()
    for (const n of L ? ['Despachador', 'Facturación', 'Admin de compañía'] : ['Dispatcher', 'Billing', 'Tenant admin']) await expect(table.getByText(n, { exact: true }).first()).toBeVisible()
    // el rol renombrado se queda tal cual y la clave interna no asoma
    await expect(table.getByText('Almacén propio', { exact: true })).toBeVisible()
    await expect(table.getByText('WarehouseOperator', { exact: true })).toHaveCount(0)
    await shot(page, `lista-roles-${lang}`)

    await page.getByRole('tab', { name: L ? 'Usuarios' : 'Users' }).click()
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: L ? 'Nuevo usuario' : 'New user' }).first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await dialog.getByLabel(L ? 'Roles' : 'Roles').first().click()
    await expect(page.getByRole('option', { name: L ? 'Despachador' : 'Dispatcher' }).first()).toBeVisible()
    await expect(page.getByRole('option', { name: 'Almacén propio' }).first()).toBeVisible()
    await expect(page.getByRole('option', { name: 'Dispatcher', exact: true })).toHaveCount(L ? 0 : 1)
    await expect(page.getByRole('option', { name: 'TenantAdmin', exact: true })).toHaveCount(0)
    await page.setViewportSize({ width: 1280, height: 1000 }) // la lista de roles abierta cabe entera
    await shot(page, `nuevo-usuario-roles-${lang}`)
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  expect(sql(`SELECT COUNT(*) FROM Role WHERE TenantId = 1 AND Name = N'Dispatcher'`)).toBe('1')
  await setTheme(page, 'dark')
  await page.goto('/system/users')
  await page.waitForLoadState('networkidle')
  await shot(page, 'lista-roles-en-oscuro')
  await setTheme(page, 'light')

  // ------------------------------------------------------------ (d) plantilla de exportación
  for (const lang of ['es', 'en'] as const) {
    const L = lang === 'es'
    await page.goto('/money/purchases')
    await page.waitForLoadState('networkidle')
    await setLang(page, lang)
    await page.getByText('CMP-99901', { exact: true }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: L ? 'Exportar' : 'Export', exact: true }).click()
    await expect(page.getByRole('dialog', { name: /CMP-99901/ }).last()).toBeVisible()
    const std = page.locator('#acct-template option', { hasText: L ? 'Formato estándar' : 'Standard format' })
    await expect(std.first()).toBeAttached()
    if (!L) await expect(page.locator('#acct-template option', { hasText: 'Formato estándar' })).toHaveCount(0)
    await shot(page, `plantilla-exportacion-${lang}`)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  expect(sql(`SELECT COUNT(*) FROM ExportTemplate WHERE TenantId = 1 AND Name = N'Formato estándar'`)).not.toBe('0')
})
