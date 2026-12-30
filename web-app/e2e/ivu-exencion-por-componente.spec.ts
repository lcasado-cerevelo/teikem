// Exención temporal del IVU por componente (casos I20 e I21) contra el API real de pruebas, SIN correo. Prepara por API: los módulos de impuestos y órdenes de venta, la tasa
// (Estatal 10.5 % + Municipal 1 %) como tasa por omisión, dos productos, un período VIGENTE que exime el estatal solo para uno de ellos y un pedido con los dos.
// I20: la lista dice qué exime cada período; un período nuevo exige al menos un componente, abre el calendario al tocar la fecha vacía y guarda «Solo: Estatal»; el ya empezado
//      se ve en solo lectura; el simulador lo refleja con el producto.
// I21: en el pedido, el renglón del producto cubierto dice 1 % y «Exención temporal parcial»; el otro, 11.5 % sin etiqueta.
// Escritorio (1440 px) es/claro y en/oscuro; móvil (360 px) es/oscuro y en/claro, midiendo que nada se desborde. Va en los proyectos `*-impuestos` (deja la tasa y el módulo encendidos).
// Capturas: docs/manual/frontend/img/ivu-componente-<paso>-<escritorio|movil>-<idioma>-<tema>.png
// Correr: API_URL=http://localhost:5000 npx playwright test ivu-exencion-por-componente --project=escritorio-impuestos --project=movil-impuestos --no-deps --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { API_URL, LETTERS, apiHeaders, enableModule, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2 })
test.setTimeout(240_000)
test.describe.configure({ mode: 'serial' })

const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const RATE = 'IVUCOMP'
const S = { order: '', number: '', skuIn: '', skuOut: '', period: '', created: [] as string[] }

test.beforeAll(async ({ request }, info) => {
  const headers = await apiHeaders(request)
  // encender un módulo por API exige ser administrador de la plataforma; si el de prueba no lo es, se encienden antes por SQL en TenantModule (como en los Lotes 248 y 249)
  const modules = await ok<{ key: string; isEnabled: boolean }[]>(request.get(`${API_URL}/api/v1/modules`, { headers }), 'módulos')
  for (const key of ['TAX', 'SALES_ORDERS']) if (!modules.some((m) => m.key === key && m.isEnabled)) await enableModule(request, key)
  const post = <T>(path: string, data: Record<string, unknown>, what: string) => ok<T>(request.post(`${API_URL}/api/v1${path}`, { headers, data }), what)
  const suffix = `${info.project.name.startsWith('movil') ? 'M' : 'D'}${LETTERS}`
  const rates = await ok<{ code: string }[]>(request.get(`${API_URL}/api/v1/tax/rates`, { headers }), 'tasas')
  if (!rates.some((r) => r.code === RATE))
    await post('/tax/rates', { code: RATE, name: 'IVU 11.5 %', effectiveFrom: '2020-01-01', components: [{ code: 'STATE', name: 'Estatal', percent: 10.5 }, { code: 'CITY', name: 'Municipal', percent: 1 }] }, 'tasa')
  await ok(request.patch(`${API_URL}/api/v1/tax/settings`, { headers, data: { defaultRateCode: RATE } }), 'tasa por omisión')
  const warehouse = (await ok<{ publicId: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes'))[0].publicId
  const product = async (sku: string, name: string) => {
    const id = (await post<{ product: { publicId: string } }>('/products', { sku, name, trackingType: 'NONE', salePrice: 100, purchaseCost: 1 }, 'producto')).product.publicId
    await post('/inventory/adjustments', { productPublicId: id, warehousePublicId: warehouse, binId: 2, quantity: 20, reason: 'FOUND', notes: 'e2e IVU por componente' }, 'existencia')
    return id
  }
  S.skuIn = `GEN-${suffix}`
  S.skuOut = `CAF-${suffix}`
  const inside = await product(S.skuIn, 'Generador portátil')
  const outside = await product(S.skuOut, 'Cafetera')
  S.period = `Emergencia ${suffix}`
  const period = await post<{ publicId: string; state: string; taxScope: string; componentCodes: string[] }>(
    '/tax/exemption-periods',
    { name: S.period, reason: 'Orden administrativa 2026-012', validFrom: tenantDay(), validTo: tenantDay(20), scope: 'SELECTED', productPublicIds: [inside], taxScope: 'COMPONENTS', componentCodes: ['STATE'] },
    'período',
  )
  expect(period).toMatchObject({ state: 'ACTIVE', taxScope: 'COMPONENTS', componentCodes: ['STATE'] })
  S.created = [period.publicId]
  const client = await post<{ publicId: string }>('/clients', { name: `Ferretería ${suffix}` }, 'cliente')
  const order = await post<{ publicId: string; number: string }>('/sales-orders', { clientPublicId: client.publicId, warehousePublicId: warehouse, deliveryMode: 'PICKUP', lines: [{ productPublicId: inside, quantity: 1 }, { productPublicId: outside, quantity: 1 }] }, 'orden')
  await post(`/sales-orders/${order.publicId}/request`, { allowBackorder: true }, 'solicitar')
  S.order = order.publicId
  S.number = order.number
})

// los períodos de la prueba quedan de baja: no eximen nada en otros recorridos
test.afterAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  for (const id of S.created) await ok(request.post(`${API_URL}/api/v1/tax/exemption-periods/${id}/deactivate`, { headers }), 'dar de baja el período')
})

async function noHScroll(page: Page, what: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, `scroll horizontal de la página: ${what}`).toBeLessThanOrEqual(1)
}

async function noOverflow(target: Locator, what: string) {
  const over = await target.first().evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(over, `${what} no se desborda`).toBeLessThanOrEqual(1)
}

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(([l, th]) => {
    localStorage.setItem('teikem.lang', l)
    localStorage.setItem('teikem.theme', th)
    Object.keys(localStorage).filter((k) => k.startsWith('teikem.panel.')).forEach((k) => localStorage.removeItem(k))
  }, [lang, theme] as const)
  await page.reload()
}

const LOOKS = [
  { mobile: false, lang: 'es', theme: 'light' },
  { mobile: false, lang: 'en', theme: 'dark' },
  { mobile: true, lang: 'es', theme: 'dark' },
  { mobile: true, lang: 'en', theme: 'light' },
] as const

for (const look of LOOKS) {
  const tag = look.mobile ? 'movil' : 'escritorio'
  test(`Exención del IVU por componente ${tag} ${look.lang}/${look.theme}`, async ({ page, isMobile }) => {
    test.skip(isMobile !== look.mobile, 'cada proyecto corre sus dos combinaciones de idioma y tema')
    mkdirSync(SHOTS, { recursive: true })
    const { lang, theme } = look
    const L = lang === 'es'
    const file = (name: string) => join(SHOTS, `ivu-componente-${name}-${tag}-${lang}-${theme}.png`)
    const row = (scope: Page | Locator, text: string) => scope.locator('tbody tr, .dt-cards > li').filter({ hasText: text }).first()
    const settled = async () => {
      await page.waitForLoadState('networkidle')
      await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
    }
    await page.setViewportSize(look.mobile ? { width: 360, height: 1500 } : { width: 1440, height: 1100 })
    await login(page)

    // ---- I20: la lista
    await page.goto('/money/tax')
    await setLook(page, lang, theme)
    const openTab = () => page.getByRole('tab', { name: L ? 'Exención por temporada' : 'Seasonal exemption' }).click()
    await openTab()
    await expect(row(page, S.period)).toContainText(L ? 'Solo: Estatal' : 'Only: Estatal', { timeout: 30_000 })
    await expect(row(page, S.period)).toContainText(L ? 'Vigente' : 'In effect')

    // ---- I20: un período nuevo que exime solo el estatal
    const name = `${L ? 'Huracán' : 'Hurricane'} ${S.period.split(' ')[1]}`
    await page.getByRole('button', { name: L ? 'Nuevo período' : 'New period' }).click()
    const dialog = page.getByRole('dialog', { name: L ? 'Nuevo período' : 'New period' })
    await expect(dialog.getByRole('radio', { name: L ? 'Todo el IVU' : 'All sales tax' })).toBeChecked()
    await dialog.getByLabel(L ? 'Nombre' : 'Name', { exact: true }).fill(name)
    await dialog.getByLabel(L ? 'Motivo' : 'Reason', { exact: true }).fill(L ? 'Orden administrativa 2027-03' : 'Administrative order 2027-03')
    const from = dialog.getByLabel(L ? 'Vale desde' : 'Valid from')
    await from.click()
    await expect(page.locator('.datepop')).toBeVisible()   // tocar la fecha vacía abre el calendario
    await from.fill(tenantDay(200))
    await from.press('Escape')
    const to = dialog.getByLabel(L ? 'Vale hasta (obligatorio)' : 'Valid until (required)')
    await to.fill(tenantDay(230))
    await to.press('Escape')
    await dialog.getByRole('radio', { name: L ? 'Solo estos componentes' : 'Only these components' }).check()
    const state = dialog.getByRole('checkbox', { name: /^Estatal \(10\.5/ })
    await expect(state).toBeVisible()
    await expect(dialog.getByRole('checkbox', { name: /^Municipal \(1/ })).toBeVisible()
    await dialog.getByRole('button', { name: L ? 'Guardar período' : 'Save period' }).click()
    await expect(dialog.getByRole('alert')).toHaveText(L ? 'Marque al menos un componente del impuesto que la exención cubre.' : 'Check at least one tax component that the exemption covers.')
    await state.check()
    await dialog.getByRole('radio', { name: L ? 'Categorías o productos escogidos' : 'Chosen categories or products' }).check()
    await dialog.getByRole('button', { name: /^(Categoría o producto|Category or product)/ }).click()
    await dialog.getByRole('combobox').last().fill(S.skuIn)
    await page.getByRole('option').filter({ hasText: S.skuIn }).first().click()
    await expect(dialog.locator('.txp-picked')).toContainText(S.skuIn)
    await expect(dialog.getByRole('alert')).toHaveCount(0)   // al corregir, el aviso anterior se quita
    await page.mouse.move(0, 0)
    await noOverflow(page.locator('.pal'), 'la ventana del período')
    await noHScroll(page, 'período')
    await page.screenshot({ path: file('periodo') })
    const saved = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/tax/exemption-periods'))
    await dialog.getByRole('button', { name: L ? 'Guardar período' : 'Save period' }).click()
    const body = (await (await saved).json()) as { publicId: string; taxScope: string; componentCodes: string[] }
    S.created.push(body.publicId)
    expect(body).toMatchObject({ taxScope: 'COMPONENTS', componentCodes: ['STATE'] })
    await expect(row(page, name)).toContainText(L ? 'Solo: Estatal' : 'Only: Estatal')
    await expect(row(page, name)).toContainText(L ? 'Programado' : 'Scheduled')
    await settled()
    await noHScroll(page, 'lista de períodos')
    if (!look.mobile) expect((await row(page, name).boundingBox())!.height, 'alto de la fila').toBeLessThanOrEqual(56)
    await page.screenshot({ path: file('lista') })

    // ---- I20: el ya empezado se ve en solo lectura
    await row(page, S.period).getByRole('button', { name: L ? 'Editar período' : 'Edit period' }).click()
    const started = page.getByRole('dialog', { name: L ? 'Editar período' : 'Edit period' })
    await expect(started.getByRole('radio', { name: L ? 'Solo estos componentes' : 'Only these components' })).toBeDisabled()
    await expect(started.getByRole('checkbox', { name: /^Estatal/ })).toBeChecked()
    await expect(started.getByRole('checkbox', { name: /^Estatal/ })).toBeDisabled()
    // la fecha final es el primer campo que se puede tocar: recibe el foco y abre su calendario, que taparía lo que se fotografía
    await started.getByLabel(L ? 'Vale hasta (obligatorio)' : 'Valid until (required)').press('Escape')
    await expect(page.locator('.datepop')).toHaveCount(0)
    await noOverflow(page.locator('.pal'), 'el período ya empezado')
    await page.screenshot({ path: file('empezado') })
    await started.getByRole('button', { name: L ? 'Cancelar' : 'Cancel' }).click()

    // ---- el simulador, con el producto cubierto
    await page.getByRole('tab', { name: L ? 'Simulador' : 'Simulator' }).click()
    await page.getByLabel(L ? 'Producto de la línea 1 (opcional)' : 'Line 1 product (optional)').fill(S.skuIn)
    await page.getByRole('option').filter({ hasText: S.skuIn }).first().click()
    await page.getByRole('button', { name: L ? 'Calcular' : 'Calculate' }).click()
    const result = page.locator('.tax-result')
    await expect(result).toContainText(L ? 'Exención temporal parcial' : 'Temporary partial exemption')
    await expect(result).toContainText(L ? 'Se cobró el 1 %' : '1% was charged')
    await expect(result).toContainText(`${L ? 'Período' : 'Period'}: ${S.period}`)
    await expect(result).toContainText(L ? 'Estatal: exento (período de exención) · Municipal: $1.00' : 'Estatal: exempt (exemption period) · Municipal: $1.00')
    await expect(result.locator('tfoot')).toContainText('$101.00')
    await settled()
    await noOverflow(result.locator('table'), 'el resultado del simulador')
    await noHScroll(page, 'simulador')
    await page.screenshot({ path: file('simulador') })

    // ---- I21: el pedido con un artículo dentro del período y otro fuera
    await page.goto(`/sales-orders?order=${S.order}`)
    const order = page.getByRole('dialog', { name: new RegExp(S.number) })
    const inside = row(order, S.skuIn)
    await expect(inside).toContainText(L ? 'Exención temporal parcial' : 'Temporary partial exemption', { timeout: 30_000 })
    await expect(inside).toContainText('$1.00')
    await expect(inside.locator('.taxl-amount small')).toHaveText(L ? '1 %' : '1%')
    const outside = row(order, S.skuOut)
    await expect(outside).toContainText('$11.50')
    await expect(outside.locator('.taxl-amount small')).toHaveText(L ? '11.5 %' : '11.5%')
    await expect(outside).not.toContainText(L ? 'Exención temporal' : 'exemption')
    await inside.scrollIntoViewIfNeeded()
    await settled()
    await noOverflow(page.locator('.pal'), 'la ventana del pedido')
    await noHScroll(page, 'pedido')
    await page.screenshot({ path: file('pedido') })
  })
}
