// 2026-12-15 (requerimiento 6 del plan de ventas y rutas) — venta por paquete contra el API real (API SIN correo: Brevo__ApiKey vacía). Datos por API: un producto
// propio «Se vende solo por paquete» (paquete de 6), un cliente con su consignatario y un borrador sin productos (se retoma en el paso Productos). Se mide el alto
// del renglón (con y sin el aviso), que no haya desplazamiento horizontal (escritorio y 360 px), que «Siguiente» no avance con una cantidad que no es múltiplo y
// se guardan las capturas claro y oscuro en docs/manual/frontend/img/paquete-*.png (el paso, el carrito y la casilla del editor de producto).
import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'

import { API_URL, IMG_DIR, LETTERS, apiHeaders, createClient, createConsignee, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(240_000)

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function shot(page: Page, name: string, target: Locator) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await target.scrollIntoViewIfNeeded()
  await target.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(300)
  await target.screenshot({ path: `${IMG_DIR}${name}-oscuro.png`, animations: 'disabled', caret: 'hide' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await page.waitForTimeout(150)
}

test('Venta por paquete: «Paquete de 6», el aviso en rojo bajo la fila, no avanza hasta corregir y la casilla del producto', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const tag = `${LETTERS}${isMobile ? 'M' : 'D'}`
  const sku = `PAQ-${tag}`
  const product = await ok<{ product: { publicId: string; sellByPack?: boolean } }>(request.post(`${API_URL}/api/v1/products`, {
    headers, data: { sku, name: 'Guantes de nitrilo (paquete de 6)', brand: 'Paquete E2E', packUom: 'PACK', packQty: 6, sellByPack: true, salePrice: 4.5 },
  }), 'producto por paquete')
  expect(product.product.sellByPack).toBe(true)
  const client = await createClient(request, headers, `Farmacia paquete ${tag}`)
  await createConsignee(request, headers, client.publicId, `Farmacia paquete ${tag}`)
  const draft = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers, data: { clientPublicId: client.publicId, step: 'CLIENT' } }), 'borrador')

  // el servidor también lo exige: 2 no es múltiplo de 6 (400 con el mensaje exacto)
  const bad = await request.patch(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers, data: { lines: [{ productPublicId: product.product.publicId, quantity: 2 }], step: 'PRODUCTS' } })
  expect(bad.status()).toBe(400)
  expect(await bad.text()).toContain(`La cantidad de ${sku} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.`)

  await login(page)
  await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })
  await page.getByPlaceholder('Buscar por SKU o nombre').fill(sku)
  const qty = page.getByRole('textbox', { name: `Cantidad de ${sku}` }).first()
  const row = page.locator('li.wz-prod', { has: qty })
  await expect(row.getByText('Paquete de 6', { exact: true })).toBeVisible()
  const plain = (await row.boundingBox())!

  await qty.fill('2')
  const alert = row.getByRole('alert')
  await expect(alert).toHaveText(`La cantidad de ${sku} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.`)
  // medidas: el renglón crece solo lo del aviso (una o dos líneas) y nada se sale de la pantalla
  const withError = (await row.boundingBox())!
  expect(plain.height).toBeLessThan(isMobile ? 260 : 110)   // a 360 px la cantidad y el precio van debajo del nombre
  expect(withError.height).toBeGreaterThan(plain.height)
  const alertBox = (await alert.boundingBox())!
  // el aviso ocupa una línea en escritorio y hasta tres a 360 px (el renglón crece además por el aviso de backorder: el producto no tiene existencia)
  expect(alertBox.height).toBeLessThan(isMobile ? 70 : 30)
  expect(alertBox.x + alertBox.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1)
  expect(await noHScroll(page)).toBe(true)
  if (isMobile) {
    // a 360 px el carrito fijo tapa el pie de la pantalla: el renglón al centro y la captura de lo que se ve (el aviso completo, encima del carrito)
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(200)
    const footer = await page.locator('.wz-foot, .wz-cart').first().boundingBox()
    const ab = (await alert.boundingBox())!
    if (footer) expect(ab.y + ab.height).toBeLessThanOrEqual(footer.y + 1)
    await shot(page, 'paquete-error-movil', page.locator('body'))
  } else await shot(page, 'paquete-error', row)

  // «Siguiente» no avanza: el aviso del paso
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Hay cantidades que no son múltiplo de su paquete: corríjalas (el detalle sale en rojo bajo cada producto).')).toBeVisible()
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible()

  // el carrito: el paquete en chico y el mismo aviso
  await page.getByRole('button', { name: /Carrito: 1 producto/ }).click()
  const region = page.getByRole('region', { name: 'Carrito' })
  const cartLine = region.locator('li', { hasText: sku })
  await expect(cartLine.getByText('Paquete de 6', { exact: true })).toBeVisible()
  await expect(cartLine.getByRole('alert')).toContainText('debe ser múltiplo de 6')
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'paquete-carrito', cartLine)

  // corregido a 12: sin aviso, avanza y el borrador queda con 12
  await qty.fill('12')
  await expect(row.getByRole('alert')).toHaveCount(0)
  if (!isMobile) await shot(page, 'paquete-ok', row)
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })
  const saved = await ok<{ lines: { productPublicId: string; qtyOrdered: number }[] }>(request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }), 'borrador guardado')
  expect(saved.lines.find((l) => l.productPublicId === product.product.publicId)?.qtyOrdered).toBe(12)

  // el editor de producto: la casilla junto al empaque, marcada
  if (!isMobile) {
    // la ficha del producto abre el editor sola
    await page.goto(`/warehouse/products/${product.product.publicId}`)
    const dlg = page.getByRole('dialog')
    const sbp = dlg.getByRole('switch', { name: 'Se vende solo por paquete' })
    await expect(sbp).toBeChecked({ timeout: 20_000 })
    await expect(sbp).toBeEnabled()
    await expect(dlg.getByText('En los pedidos se pide de 6 en 6.')).toBeVisible()
    const block = sbp.locator('xpath=ancestor::section[contains(@class,"pe-block")]')
    await shot(page, 'paquete-producto', block)
    await page.keyboard.press('Escape')
  }

  // limpieza: el borrador de prueba se cancela
  await request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/cancel`, { headers, data: {} })
})
