// Lote 262 (web) — recibo con lotes obligatorios y recibo repartido en varias posiciones y lotes, contra el API real de pruebas (SIN correo:
// Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false). Siembra por API un almacén propio (recepción S-01, picking P-01 y P-02), un producto por
// lote y uno sin seguimiento, y una orden de compra de 100 + 10 con su recibo (con acomodo). En la pantalla Recibo:
//  1) se capturan 60 del producto por lote sin lote: la fila dice «Falta el lote…» y Confirmar queda bloqueado con el motivo;
//  2) «Repartir en varias posiciones o lotes» (con documento, con acomodo): parte 1 = 60 del lote A (vence en 20 días: aviso, no bloquea) en P-01,
//     parte 2 = 40 del lote B en P-02; sin el vencimiento de B sale el mensaje exacto del servidor y no se manda; con él, UN POST …/split;
//  3) la rejilla agrupa las hermanas: fila principal con lo esperado del documento (100), «↳ parte 1/2» con su lote, vencimiento y aviso;
//  4) se quita la parte 2 con ✕ y se vuelve a repartir; Confirmar queda habilitado y el recibo se confirma SIN diferencia.
// Mide: sin scroll horizontal de página (también a 360 px), alto de las filas de la rejilla y que el modal no se desborde. Escritorio en tema claro,
// móvil (360 px) en tema oscuro. Capturas en docs/manual/frontend/img/l262-web-*.png (con MANUAL_LANG=en MANUAL_IMG_DIR=…/en/frontend/img/, en inglés).
// Correr: API_URL=http://localhost:5271 npx playwright test lote262-recibo-lotes-reparto --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { manualLang, manualTarget } from './manualLang'
import { API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(300_000)
test.describe.configure({ mode: 'serial' })

type Json = Record<string, unknown>
const SUFFIX = `${LETTERS}${Math.floor(Math.random() * 90 + 10)}`
const ctx = { receipt: '', receiptNumber: '', skuLot: `LT262${SUFFIX}`, skuNone: `NT262${SUFFIX}`, warehouse: `W262${SUFFIX}` }
const EXPIRY_MSG = (sku: string) => `El producto ${sku} se controla por lote: indique la fecha de vencimiento del lote.`

test.beforeAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  const post = <T>(path: string, data: Json, what: string) => ok<T>(request.post(`${API_URL}${path}`, { headers, data }), what)
  const w = await post<{ warehouse: { publicId: string } }>('/api/v1/warehouses', { code: ctx.warehouse, name: `Lotes L262 ${SUFFIX}` }, 'almacén')
  const wid = w.warehouse.publicId
  const zs = await post<{ id: number }>(`/api/v1/warehouses/${wid}/zones`, { code: 'STG', name: 'Recepción', zoneType: 'STAGING' }, 'zona de recepción')
  const zp = await post<{ id: number }>(`/api/v1/warehouses/${wid}/zones`, { code: 'PCK', name: 'Picking', zoneType: 'PICKING' }, 'zona de picking')
  const bs = await post<{ id: number }>(`/api/v1/warehouses/${wid}/bins`, { zoneId: zs.id, code: 'S-01' }, 'posición de recepción')
  await post(`/api/v1/warehouses/${wid}/bins`, { zoneId: zp.id, code: 'P-01' }, 'P-01')
  await post(`/api/v1/warehouses/${wid}/bins`, { zoneId: zp.id, code: 'P-02' }, 'P-02')
  const pl = await post<{ product: { publicId: string } }>('/api/v1/products', { sku: ctx.skuLot, name: `Jarabe L262 ${SUFFIX}`, trackingType: 'LOT', purchaseCost: 2 }, 'producto por lote')
  const pn = await post<{ product: { publicId: string } }>('/api/v1/products', { sku: ctx.skuNone, name: `Tornillo L262 ${SUFFIX}`, purchaseCost: 1 }, 'producto sin lote')
  const sup = await post<{ id: number }>('/api/v1/suppliers', { name: `Proveedor L262 ${SUFFIX}` }, 'proveedor')
  const po = await post<{ publicId: string }>(
    '/api/v1/purchase-orders',
    { supplierId: sup.id, warehousePublicId: wid, lines: [{ productPublicId: pl.product.publicId, qtyOrdered: 100, unitCost: 2 }, { productPublicId: pn.product.publicId, qtyOrdered: 10, unitCost: 1 }] },
    'orden de compra',
  )
  await post(`/api/v1/purchase-orders/${po.publicId}/send`, {}, 'enviar la orden')
  const rc = await post<{ header: { publicId: string; number: string } }>('/api/v1/receipts', { purchaseOrderPublicId: po.publicId, stagingBinId: bs.id }, 'recibo de la orden')
  ctx.receipt = rc.header.publicId
  ctx.receiptNumber = rc.header.number
})

async function noHScroll(page: Page, what: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, `scroll horizontal de la página: ${what}`).toBeLessThanOrEqual(1)
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((th) => localStorage.setItem('teikem.theme', th), theme)
  await page.reload()
}

/** Captura de documentación (escritorio y móvil, con su sufijo); con MANUAL_LANG=en sale en inglés. */
async function capture(page: Page, name: string, target?: Locator) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  // el botón flotante de Kemi taparía lo de abajo en la foto (solo durante la captura)
  await page.locator('.kemi-fab').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')))
  // la foto de un elemento más alto que la ventana sale cortada (zonas en blanco y la barra fija encima): la ventana crece mientras dura la foto
  const size = page.viewportSize()!
  const tall = target ? await target.evaluate((n) => Math.max(n.scrollHeight, n.getBoundingClientRect().height)) : 0
  if (tall + 160 > size.height) {
    await page.setViewportSize({ width: size.width, height: Math.min(Math.ceil(tall) + 240, 4000) })
    await page.waitForTimeout(250)
  }
  const el = await manualTarget(target ?? page)
  await manualLang(page, 'en', `${IMG_DIR}${name}.png`)
  await el.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide', ...('goto' in el ? { fullPage: true } : {}) })
  await manualLang(page, 'es')
  if (page.viewportSize()!.height !== size.height) await page.setViewportSize(size)
  await page.locator('.kemi-fab').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = '')))
}

/** Fila (escritorio) o tarjeta (móvil) de la rejilla de líneas que contiene ese texto. */
const lineRow = (page: Page, text: string | RegExp) => page.locator('.rcp-lines tbody tr, .rcp-lines li.dt-card').filter({ hasText: text })

async function pickBin(scope: Locator, code: string) {
  const box = scope.getByRole('combobox', { name: /Posición destino/ })
  await box.click()
  await box.fill(code)
  await scope.page().getByRole('option', { name: new RegExp(`^${code}`) }).first().click()
}

test('Recibo contra orden de compra: lote y vencimiento obligatorios, reparto en dos lotes y dos posiciones, hermanas agrupadas', async ({ page, isMobile }) => {
  const tag = isMobile ? '-movil' : ''
  await login(page)
  await page.goto(`/warehouse/receipts?receipt=${ctx.receipt}`)
  await setTheme(page, isMobile ? 'dark' : 'light')
  const size = page.viewportSize()!
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 1000 })
  const table = page.locator('.rcp-lines')
  await expect(table).toBeVisible({ timeout: 30_000 })

  // 1) 60 del producto por lote, sin lote: aviso en la fila y Confirmar bloqueado con su motivo
  const received = page.getByRole('textbox', { name: 'Recibido de la línea 1' })
  await received.fill('60')
  await received.press('Enter')
  const lotRow = lineRow(page, ctx.skuLot)
  await expect(lotRow.getByText('Falta el lote: indíquelo con «Lote y series».')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Confirmar recibo/ })).toBeDisabled()
  await expect(page.getByText('Falta el lote o su vencimiento en 1 línea(s) por lote.')).toBeVisible()
  await noHScroll(page, 'falta el lote')
  await capture(page, `l262-web-falta-lote${tag}`, page.locator('.rcp-detail'))

  // 2) Repartir: con documento y con acomodo también se ofrece
  await lotRow.getByRole('button', { name: 'Repartir en varias posiciones o lotes' }).click()
  const dialog = page.getByRole('dialog', { name: `Repartir ${ctx.skuLot}` })
  await expect(dialog).toBeVisible()
  const part1 = dialog.getByRole('group', { name: /Parte 1/ })
  const part2 = dialog.getByRole('group', { name: /Parte 2/ })
  await expect(part1.getByLabel(/^Cantidad/)).toHaveValue('60')
  await expect(part2.getByLabel(/^Cantidad/)).toHaveValue('40')
  await part1.getByLabel(/^Lote/).fill(`A-${SUFFIX}`)
  await part1.getByLabel(/^Vencimiento/).fill(tenantDay(20))
  await part1.getByLabel(/^Vencimiento/).press('Tab')
  await expect(part1.getByText('Este lote vence en 20 días.')).toBeVisible()
  await pickBin(part1, 'P-01')
  await part2.getByLabel(/^Lote/).fill(`B-${SUFFIX}`)
  await pickBin(part2, 'P-02')
  // sin el vencimiento del lote B: el mensaje exacto del servidor, la fecha marcada y no se manda nada
  let posts = 0
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes(`/receipts/${ctx.receipt}/lines/`) && r.url().endsWith('/split')) posts++
  })
  await dialog.getByRole('button', { name: 'Repartir', exact: true }).click()
  await expect(part2.getByText(EXPIRY_MSG(ctx.skuLot))).toBeVisible()
  await expect(part2.getByLabel(/^Vencimiento/)).toHaveAttribute('aria-invalid', 'true')
  expect(posts).toBe(0)
  const over = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(over, 'el modal no se desborda').toBeLessThanOrEqual(1)
  await noHScroll(page, 'modal de reparto')
  await capture(page, `l262-web-reparto-sin-vencimiento${tag}`, dialog)

  await part2.getByLabel(/^Vencimiento/).fill(tenantDay(300))
  await part2.getByLabel(/^Vencimiento/).press('Tab')
  await expect(part2.getByText(EXPIRY_MSG(ctx.skuLot))).toHaveCount(0)
  await expect(dialog.getByText(/Suma de las partes: 100/)).toBeVisible()
  await capture(page, `l262-web-reparto${tag}`, dialog)
  await dialog.getByRole('button', { name: 'Repartir', exact: true }).click()
  await expect(page.locator('.toast.on', { hasText: 'Línea repartida en 2 partes.' })).toBeVisible({ timeout: 15_000 })
  await expect(dialog).toBeHidden()
  expect(posts).toBe(1)

  // 3) hermanas agrupadas: fila principal (100 del documento) y «↳ parte n» con su lote, vencimiento y aviso
  const head = lineRow(page, 'Línea del documento en 2 partes')
  await expect(head).toBeVisible()
  await expect(head).toContainText('100')
  const p1 = lineRow(page, '↳ parte 1')
  const p2 = lineRow(page, '↳ parte 2')
  await expect(p1).toContainText(`Lote A-${SUFFIX}`)
  await expect(p1.getByText('Este lote vence en 20 días.')).toBeVisible()
  await expect(p2).toContainText(`Lote B-${SUFFIX}`)
  await expect(page.getByRole('button', { name: /Confirmar recibo/ })).toBeEnabled()
  if (!isMobile) {
    // filas sanas: ninguna fila de la rejilla pasa de 140 px (con el lote y el aviso caben en dos o tres renglones)
    const heights = await page.locator('.rcp-lines tbody tr').evaluateAll((rows) => rows.map((r) => Math.round(r.getBoundingClientRect().height)))
    expect(Math.max(...heights), `alto de filas ${heights.join(',')}`).toBeLessThanOrEqual(140)
  }
  await noHScroll(page, 'hermanas')
  await capture(page, `l262-web-hermanas${tag}`, page.locator('.rcp-detail'))

  // 4) ✕ quita la parte 2 (vuelve a ser una sola línea con lo esperado completo) y se vuelve a repartir
  await p2.getByRole('button', { name: 'Quitar esta parte' }).click()
  const confirm = page.getByRole('dialog', { name: 'Quitar la parte' })
  await confirm.getByRole('button', { name: 'Quitar la parte' }).click()
  await expect(page.locator('.toast.on', { hasText: 'Parte quitada.' })).toBeVisible({ timeout: 15_000 })
  await expect(lineRow(page, '↳ parte 2')).toHaveCount(0)
  await lineRow(page, ctx.skuLot).getByRole('button', { name: 'Repartir en varias posiciones o lotes' }).click()
  await expect(dialog).toBeVisible()
  await expect(part2.getByLabel(/^Cantidad/)).toHaveValue('40')
  await part2.getByLabel(/^Lote/).fill(`B-${SUFFIX}`)
  // el lote B ya existe con su vencimiento: se escribe el mismo
  await part2.getByLabel(/^Vencimiento/).fill(tenantDay(300))
  await part2.getByLabel(/^Vencimiento/).press('Tab')
  await pickBin(part2, 'P-02')
  await dialog.getByRole('button', { name: 'Repartir', exact: true }).click()
  await expect(page.locator('.toast.on', { hasText: 'Línea repartida en 2 partes.' })).toBeVisible({ timeout: 15_000 })
  await expect(lineRow(page, '↳ parte 2')).toBeVisible()

  // el producto sin lote: 10 de 10; confirmar sin diferencia
  const noneRow = lineRow(page, ctx.skuNone)
  const noneQty = noneRow.getByRole('textbox', { name: /^Recibido de la línea/ })
  await noneQty.fill('10')
  await noneQty.press('Enter')
  await expect(page.getByRole('button', { name: /Confirmar recibo/ })).toBeEnabled({ timeout: 15_000 })
  await page.getByRole('button', { name: /Confirmar recibo/ }).click()
  const confirmDialog = page.getByRole('dialog', { name: /Confirmar recibo/ })
  await confirmDialog.getByRole('button', { name: /Confirmar recibo/ }).click()
  await expect(page.locator('.toast.on', { hasText: `Recibo ${ctx.receiptNumber} confirmado` }).first()).toBeVisible({ timeout: 20_000 })
  await expect(lineRow(page, 'Línea del documento en 2 partes')).toContainText('100')
  await noHScroll(page, 'confirmado')
  if (!isMobile) await page.setViewportSize(size)
})
