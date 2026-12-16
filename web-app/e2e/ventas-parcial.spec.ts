// 2026-12-15 (requerimiento 9 del plan de ventas y rutas) — pedidos parciales contra el API real (API SIN correo: Brevo__ApiKey vacía). Datos por API: dos productos
// propios (sin existencia: lo confirmado queda en backorder), un cliente con su consignatario y un borrador sin productos. En el pedido guiado: el carrito con
// «Confirmar parcial» (apagado por omisión), lo por confirmar de cada línea y el resumen con «Por confirmar» aparte del total. Solicitada por API, en la ficha: el
// distintivo, el bloque «Por confirmar», «Confirmar» una parte (con backorder) y «Descartar» con motivo; en la lista, el distintivo. Se mide el alto de las filas,
// que no haya desplazamiento horizontal (escritorio y 360 px) y se guardan las capturas claro y oscuro en docs/manual/frontend/img/parcial-*.png.
import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'

import { manualLang, manualTarget } from './manualLang'
import { API_URL, IMG_DIR, LETTERS, apiHeaders, createClient, createConsignee, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(300_000)

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

/** Captura clara y oscura (con MANUAL_LANG=en, en inglés: el elemento se resuelve antes de cambiar el idioma). */
async function shot(page: Page, name: string, target: Locator) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await target.scrollIntoViewIfNeeded()
  const el = await manualTarget(target)
  await manualLang(page, 'en', `${IMG_DIR}${name}.png`)
  await page.waitForTimeout(300)
  await el.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(300)
  await el.screenshot({ path: `${IMG_DIR}${name}-oscuro.png`, animations: 'disabled', caret: 'hide' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await manualLang(page, 'es')
  await page.waitForTimeout(150)
}

interface Line { id: number; productPublicId: string; qtyOrdered: number; qtyPendingConfirm: number; qtyBackordered: number; isRemoved?: boolean }
interface Order { publicId: string; number: string; status: string; hasPendingConfirm: boolean; pendingConfirmAmount: number; subtotal: number; lines: Line[] }

test('Pedidos parciales: «Confirmar parcial» en el carrito, el resumen aparte y, en la ficha, confirmar y descartar lo por confirmar', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const tag = `${LETTERS}${isMobile ? 'M' : 'D'}`
  const mk = async (sku: string, name: string, price: number) =>
    (await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku, name, brand: 'Parcial E2E', salePrice: price } }), sku)).product.publicId
  const skuA = `PAR-A-${tag}`
  const skuB = `PAR-B-${tag}`
  const prodA = await mk(skuA, 'Tirillas de glucosa (caja de 50)', 10)
  const prodB = await mk(skuB, 'Lancetas estériles (caja de 100)', 20)
  const client = await createClient(request, headers, `Farmacia parcial ${tag}`)
  await createConsignee(request, headers, client.publicId, `Farmacia parcial ${tag}`)
  const draft = await ok<{ publicId: string; number: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers, data: { clientPublicId: client.publicId, step: 'CLIENT' } }), 'borrador')

  // el servidor exige que lo por confirmar no pase de la cantidad (400 con el mensaje exacto)
  const bad = await request.patch(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers, data: { lines: [{ productPublicId: prodA, quantity: 2, pendingQuantity: 3 }], step: 'PRODUCTS' } })
  expect(bad.status()).toBe(400)
  expect(await bad.text()).toContain('La cantidad por confirmar no puede pasar de la cantidad de la línea.')

  await login(page)
  await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })
  for (const [sku, qty] of [[skuA, '10'], [skuB, '3']] as const) {
    await page.getByPlaceholder('Buscar por SKU o nombre').fill(sku)
    await page.getByRole('textbox', { name: `Cantidad de ${sku}` }).first().fill(qty)
  }
  await page.getByPlaceholder('Buscar por SKU o nombre').fill('')

  // el carrito: «Confirmar parcial» apagado por omisión; encendido, cada línea dice cuánto queda por confirmar
  await page.getByRole('button', { name: /Carrito: 2 producto/ }).click()
  const region = page.getByRole('region', { name: 'Carrito' })
  const toggle = region.getByRole('switch', { name: 'Confirmar parcial' })
  await expect(toggle).not.toBeChecked()
  await expect(region.getByText('Por omisión el pedido se confirma completo.', { exact: false })).toBeVisible()
  await toggle.check()
  await region.getByRole('textbox', { name: `Cantidad por confirmar de ${skuA}` }).fill('4')
  await region.getByRole('textbox', { name: `Cantidad por confirmar de ${skuB}` }).fill('3')
  const lineA = region.locator('li.wz-cart-line', { hasText: skuA })
  await expect(lineA.getByText('Confirmado: 6')).toBeVisible()
  await expect(page.getByRole('button', { name: /Carrito: 2 producto/ })).toContainText('$60.00')   // solo lo confirmado
  await expect(page.getByRole('button', { name: /Carrito: 2 producto/ })).toContainText('Por confirmar: $100.00')
  // más de la cantidad: el aviso en rojo bajo la línea
  await region.getByRole('textbox', { name: `Cantidad por confirmar de ${skuA}` }).fill('11')
  await expect(lineA.getByRole('alert')).toHaveText('Lo por confirmar no puede ser negativo ni pasar de la cantidad del producto.')
  await region.getByRole('textbox', { name: `Cantidad por confirmar de ${skuA}` }).fill('4')
  await expect(lineA.getByRole('alert')).toHaveCount(0)
  const lineBox = (await lineA.boundingBox())!
  // con la fila de «Por confirmar» y el aviso de backorder (sin existencia) la línea queda en unas cuatro líneas de texto
  expect(lineBox.height).toBeLessThan(isMobile ? 260 : 170)
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'parcial-carrito', region)

  // Siguiente guarda: lo confirmado y lo por confirmar en la orden; el resumen lleva lo por confirmar aparte
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })
  const summary = page.locator('.wz-summary')
  await expect(summary.getByText('Por confirmar (no se cobra todavía)')).toBeVisible()
  await expect(summary.getByText('$100.00')).toBeVisible()
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'parcial-resumen', summary)
  const saved = await ok<Order>(request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }), 'borrador guardado')
  expect(saved.lines.map((l) => [l.qtyOrdered, l.qtyPendingConfirm])).toEqual([[6, 4], [0, 3]])
  expect(saved.subtotal).toBe(60)

  // se solicita por API (sin existencia: lo confirmado queda en backorder); lo por confirmar no reserva
  const requested = await ok<Order>(request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/request`, { headers, data: { allowBackorder: true } }), 'solicitar')
  expect(requested.status).toBe('REQUESTED')
  expect(requested.hasPendingConfirm).toBe(true)

  // la lista: el distintivo «Con líneas por confirmar» y su filtro
  await page.goto('/sales-orders')
  await page.getByPlaceholder(/Buscar/).first().fill(requested.number)
  const listRow = page.locator('tr, li', { hasText: requested.number }).filter({ hasText: 'Con líneas por confirmar' }).first()
  await expect(listRow).toBeVisible({ timeout: 30_000 })
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'parcial-lista', listRow)

  // la ficha: el distintivo, la columna, el bloque «Por confirmar» con sus botones
  await page.goto(`/sales-orders?order=${draft.publicId}`)
  const dialog = page.getByRole('dialog', { name: new RegExp(requested.number) })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog.getByText('Con líneas por confirmar').first()).toBeVisible()
  const block = dialog.getByTestId('pending-confirm')
  await expect(block.getByText('4 por confirmar')).toBeVisible()
  await expect(block.getByText('3 por confirmar')).toBeVisible()
  for (const li of await block.locator('li.spc-line').all()) expect((await li.boundingBox())!.height).toBeLessThan(isMobile ? 130 : 70)
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'parcial-ficha', block)

  // confirmar 2 de A (no hay existencia: con «dejar en backorder lo que falte»)
  await block.getByRole('button', { name: `Confirmar lo por confirmar de ${skuA}` }).click()
  const confirm = page.getByRole('dialog', { name: `Confirmar ${skuA}` })
  await expect(confirm.getByText('Lo confirmado se suma a esta orden y se reserva ahora.')).toBeVisible()
  await confirm.getByLabel('Cantidad que confirmó el cliente').fill('2')
  await confirm.getByRole('checkbox', { name: /dejar en backorder/ }).check()
  if (!isMobile) await shot(page, 'parcial-confirmar', confirm)
  await confirm.getByRole('button', { name: 'Confirmar' }).click()
  await expect(confirm).toHaveCount(0, { timeout: 30_000 })
  await expect(block.getByText('2 por confirmar')).toBeVisible()

  // descartar B con motivo (sin motivo no deja)
  await block.getByRole('button', { name: `Descartar lo por confirmar de ${skuB}` }).click()
  const discard = page.getByRole('dialog', { name: `Descartar ${skuB}` })
  await discard.getByRole('button', { name: 'Descartar' }).click()
  await expect(discard.getByRole('alert')).toHaveText('Indique el motivo para descartar lo que estaba por confirmar.')
  await discard.getByLabel(/Motivo/).fill('El cliente no las necesita este mes.')
  if (!isMobile) await shot(page, 'parcial-descartar', discard)
  await discard.getByRole('button', { name: 'Descartar' }).click()
  await expect(discard).toHaveCount(0, { timeout: 30_000 })

  const after = await ok<Order>(request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }), 'orden tras confirmar y descartar')
  const a = after.lines.find((l) => l.productPublicId === prodA)!
  const b = after.lines.find((l) => l.productPublicId === prodB)!
  expect([a.qtyOrdered, a.qtyPendingConfirm, a.qtyBackordered]).toEqual([8, 2, 8])
  expect([b.qtyPendingConfirm, b.isRemoved]).toEqual([0, true])
  expect(after.subtotal).toBe(80)

  // limpieza: la orden de prueba se cancela
  await request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/cancel`, { headers, data: {} })
})
