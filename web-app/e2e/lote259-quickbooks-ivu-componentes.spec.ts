// Lote 259 — Ajustes → Operación → QuickBooks: la tabla «Ítem de impuesto por componente» contra el API REAL de pruebas (SIN correo: Brevo__ApiKey vacía,
// Auth__Onboarding__Enabled=false; nunca el API del dueño). Requiere los módulos SALES_ORDERS y TAX encendidos (los enciende el administrador de la plataforma; p. ej.
// scripts/smoke-compras-quickbooks.sh). Preparación por el API: si la compañía no tiene una tasa con los componentes STATE y CITY, crea una (IVU 10.5 % + 1 %; NO la
// pone por omisión). Recorre: la tabla con cada componente (nombre, porcentaje, código), la ayuda y el
// ejemplo; escribir los dos ítems y guardar (el aviso «guardados» y lo que devuelve el API); vaciar uno y guardar (se quita); claro/oscuro y es/en; móvil a 360 px
// sin scroll horizontal. Al final deja el mapa como estaba.
// Capturas: docs/manual/frontend/img/l259-ajustes-qb-ivu-*.png.
// Correr: API_URL=http://localhost:5090 VITE_API_URL=http://localhost:5090 npx playwright test lote259-quickbooks-ivu-componentes --project escritorio --project movil --trace off
import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { API_URL, IMG_DIR, apiHeaders, enableModules, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(180_000)
test.describe.configure({ mode: 'serial' })

interface Settings {
  taxComponentItems?: { code?: string | null; name?: string | null; percent?: number; quickBooksItem?: string | null }[] | null
}

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(
    ([l, th]) => {
      localStorage.setItem('teikem.lang', l)
      localStorage.setItem('teikem.theme', th)
    },
    [lang, theme] as const,
  )
}

/** Captura SOLO el bloque (centrado en la ventana), sin avisos encima: espera que se vayan los toasts y cierra la burbuja de avisos de Kemi si sale. */
async function snap(page: Page, name: string, target: Locator) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  const kemi = page.getByRole('button', { name: /Cerrar el aviso de Kemi|Close Kemi/i })
  if (await kemi.count()) await kemi.first().click().catch(() => {})
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await target.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
}

async function expectNoHorizontalScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
}

/** El bloque «Ítem de impuesto por componente» del panel QuickBooks (encabezado, tabla y ayuda). */
function qbPanel(page: Page) {
  return page.locator('section.kit-panel', { has: page.getByRole('heading', { name: 'QuickBooks', exact: true }) })
}

test('Ajustes → QuickBooks: ítem de impuesto por componente', async ({ page, request, isMobile }) => {
  // los enciende la plataforma (al empezar los recorridos el módulo de impuestos está apagado: ver e2e/globalSetup.ts)
  await enableModules(request, ['SALES_ORDERS', 'TAX'])
  const headers = await apiHeaders(request)
  const before = await ok<Settings>(request.get(`${API_URL}/api/v1/sales-orders/quickbooks/settings`, { headers }), 'ajustes')
  const codes = (before.taxComponentItems ?? []).map((c) => c.code)
  if (!codes.includes('STATE') || !codes.includes('CITY')) {
    await ok(request.post(`${API_URL}/api/v1/tax/rates`, {
      headers,
      data: { code: `IVU259${Date.now() % 100000}`, name: 'IVU 259', effectiveFrom: tenantDay(-30), components: [{ code: 'STATE', name: 'IVU estatal', percent: 10.5 }, { code: 'CITY', name: 'IVU municipal', percent: 1 }] },
    }), 'tasa')
  }
  const restore = Object.fromEntries((before.taxComponentItems ?? []).map((c) => [c.code ?? '', c.quickBooksItem ?? '']))
  // móvil: solo mira (llena sin guardar) para no pisar el mapa que cambia el recorrido de escritorio, que corre al mismo tiempo
  if (isMobile) {
    await login(page)
    await page.goto('/system/settings?tab=ops')
    const panel = qbPanel(page)
    await expect(panel.getByRole('heading', { name: 'Ítem de impuesto por componente' })).toBeVisible({ timeout: 30_000 })
    await panel.getByLabel(/^Ítem de impuesto en QuickBooks de .*estatal/i).first().fill('Sales Tax Estatal')
    await panel.getByLabel(/^Ítem de impuesto en QuickBooks de .*municipal/i).first().fill('Sales Tax Municipal')
    await panel.locator('.qb-taxitems').scrollIntoViewIfNeeded()
    await expectNoHorizontalScroll(page)
    await snap(page, 'l259-ajustes-qb-ivu-movil', panel.locator('.qb-taxblock'))
    return
  }
  await ok(request.patch(`${API_URL}/api/v1/sales-orders/quickbooks/settings`, { headers, data: { taxComponentItems: { STATE: '', CITY: '' } } }), 'sin mapa')

  try {
    await login(page)
    await page.goto('/system/settings?tab=ops')
    const panel = qbPanel(page)
    await expect(panel).toBeVisible({ timeout: 30_000 })
    await expect(panel.getByRole('heading', { name: 'Ítem de impuesto por componente' })).toBeVisible()
    const state = panel.getByLabel(/^Ítem de impuesto en QuickBooks de .*estatal/i).first()
    const city = panel.getByLabel(/^Ítem de impuesto en QuickBooks de .*municipal/i).first()
    await expect(state).toHaveAttribute('placeholder', 'p. ej. Sales Tax Estatal')
    await expect(panel.getByText('Escriba el nombre exacto del ítem de impuesto en QuickBooks, p. ej. Sales Tax Estatal.', { exact: false })).toBeVisible()
    await expect(panel.locator('.qb-taxitems')).toContainText('STATE')
    await expect(panel.locator('.qb-taxitems')).toContainText('CITY')
    await state.fill('Sales Tax Estatal')
    await city.fill('Sales Tax Municipal')
    await panel.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.locator('.toast.on').filter({ hasText: 'Ajustes de QuickBooks guardados.' })).toHaveCount(1, { timeout: 20_000 })
    const saved = await ok<Settings>(request.get(`${API_URL}/api/v1/sales-orders/quickbooks/settings`, { headers }), 'ajustes guardados')
    expect(saved.taxComponentItems?.filter((c) => c.code === 'STATE' || c.code === 'CITY').map((c) => c.quickBooksItem)).toEqual(['Sales Tax Estatal', 'Sales Tax Municipal'])

    // la sección de la tabla (desde su encabezado hasta la ayuda)
    const block = panel.locator('.qb-taxitems')
    await block.scrollIntoViewIfNeeded()
    {
      // alto de las filas: un renglón de tabla normal (sin heredar alturas mínimas globales)
      const rowH = await block.locator('tbody tr').first().evaluate((el) => el.getBoundingClientRect().height)
      expect(rowH).toBeLessThan(80)
      await snap(page, 'l259-ajustes-qb-ivu', panel.locator('.qb-taxblock'))
      for (const [lang, theme] of [
        ['es', 'dark'],
        ['en', 'light'],
        ['en', 'dark'],
      ] as const) {
        await setLook(page, lang, theme)
        await page.goto('/system/settings?tab=ops')
        const p = qbPanel(page)
        await expect(p.getByRole('heading', { name: lang === 'es' ? 'Ítem de impuesto por componente' : 'Tax item by component' })).toBeVisible({ timeout: 30_000 })
        await expect(p.getByLabel(lang === 'es' ? /^Ítem de impuesto en QuickBooks de .*estatal/i : /^Tax item in QuickBooks of .*estatal/i).first()).toHaveValue('Sales Tax Estatal')
        await snap(page, `l259-ajustes-qb-ivu-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`, p.locator('.qb-taxblock'))
      }
      await setLook(page, 'es', 'light')
      await page.goto('/system/settings?tab=ops')
    }

    // vaciar uno lo quita del mapa
    const panel2 = qbPanel(page)
    await expect(panel2.getByRole('heading', { name: 'Ítem de impuesto por componente' })).toBeVisible({ timeout: 30_000 })
    await panel2.getByLabel(/^Ítem de impuesto en QuickBooks de .*municipal/i).first().fill('')
    await panel2.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.locator('.toast.on').filter({ hasText: 'Ajustes de QuickBooks guardados.' })).toHaveCount(1, { timeout: 20_000 })
    const cleared = await ok<Settings>(request.get(`${API_URL}/api/v1/sales-orders/quickbooks/settings`, { headers }), 'ajustes sin municipal')
    expect(cleared.taxComponentItems?.find((c) => c.code === 'CITY')?.quickBooksItem ?? null).toBeNull()
  } finally {
    await ok(request.patch(`${API_URL}/api/v1/sales-orders/quickbooks/settings`, { headers, data: { taxComponentItems: restore } }), 'restaurar el mapa')
  }
})
