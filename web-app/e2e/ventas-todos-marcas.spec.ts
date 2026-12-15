// 2026-12-15 (requerimiento 4 del plan de ventas y rutas) — paso «Productos» del pedido guiado: la pestaña «Todos» es la primera y la escogida por omisión; la lista
// y las ofertas son las de todas las marcas; escoger una marca filtra; el buscador cruza marcas; sin desplazamiento horizontal (escritorio y 360 px); capturas claro y
// oscuro en docs/manual/frontend/img/ventas-todos-*.png. Contra el API real (API SIN correo: Brevo__ApiKey vacía). Datos por API: dos marcas propias con un
// producto y una oferta (kit) cada una, un cliente y un borrador sin productos (se retoma en el paso Productos).
import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'

import { API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(240_000)

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

// la pantalla se desplaza dentro de un contenedor con la barra fija: se captura la ventana (no el elemento) con la lista de pestañas arriba
async function shot(page: Page, name: string, target: Locator) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await target.getByRole('tablist').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await page.evaluate(() => (document.querySelector('.stage') as HTMLElement | null)?.scrollBy({ top: -70, behavior: 'instant' as ScrollBehavior }))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${IMG_DIR}${name}-oscuro.png`, animations: 'disabled', caret: 'hide' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await page.waitForTimeout(150)
}

test('Productos del pedido: «Todos» por omisión con todas las marcas, una marca filtra y el buscador cruza marcas', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const tag = `${LETTERS}${isMobile ? 'M' : 'D'}`
  const brandA = `Marca Uno ${tag}`
  const brandB = `Marca Dos ${tag}`
  const product = async (sku: string, name: string, brand: string, price: number) =>
    (await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku, name, brand, salePrice: price } }), `producto ${sku}`)).product.publicId
  const a1 = await product(`TA1-${tag}`, 'Guantes marca uno', brandA, 5)
  await product(`TA2-${tag}`, 'Mascarilla marca uno', brandA, 7.25)
  const b1 = await product(`TB1-${tag}`, 'Termómetro marca dos', brandB, 8.99)
  await product(`TB2-${tag}`, 'Gasa marca dos', brandB, 3.5)
  const offer = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/offers`, { headers, data: { name: `Oferta todos ${tag}`, validFrom: tenantDay(-1) } }), 'oferta')
  for (const [sku, brand, comp] of [[`OFA-${tag}`, brandA, a1], [`OFB-${tag}`, brandB, b1]] as const) {
    await ok(request.post(`${API_URL}/api/v1/offers/${offer.publicId}/kits`, { headers, data: { sku, name: `Kit ${brand}`, price: 9.99, brand, components: [{ productPublicId: comp, quantity: 2 }] } }), `kit ${sku}`)
  }
  const client = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: `Farmacia todos ${tag}` } }), 'cliente')
  const draft = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers, data: { clientPublicId: client.publicId, step: 'CLIENT' } }), 'borrador')

  await login(page)
  await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })

  // las pestañas: «Todos» primera y escogida; después las marcas
  const tabs = page.getByRole('tablist', { name: 'Marcas' }).getByRole('tab')
  await expect(tabs.first()).toHaveText('Todos')
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: brandA })).toHaveAttribute('aria-selected', 'false')
  await expect(page.getByRole('tab', { name: brandB })).toHaveAttribute('aria-selected', 'false')

  // «Todos»: productos y ofertas de las dos marcas
  const list = page.locator('ul.wz-prods')
  const offers = page.locator('ul.wz-offers')
  for (const sku of ['TA1', 'TA2', 'TB1', 'TB2']) await expect(list.locator('li.wz-prod', { hasText: `${sku}-${tag}` })).toHaveCount(1)
  for (const sku of ['OFA', 'OFB']) await expect(offers.locator('li.wz-offer', { hasText: `${sku}-${tag}` })).toHaveCount(1)
  expect(await noHScroll(page)).toBe(true)
  // medidas: una fila de producto, de alto razonable (con foto opcional)
  const row = list.locator('li.wz-prod', { hasText: `TA1-${tag}` })
  const rowBox = (await row.boundingBox())!
  expect(rowBox.height).toBeGreaterThan(40)
  expect(rowBox.height).toBeLessThan(isMobile ? 220 : 130)
  expect(rowBox.x + rowBox.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1)
  await shot(page, isMobile ? 'ventas-todos-movil' : 'ventas-todos', page.locator('section.wz-step'))

  // escoger una marca filtra (productos y ofertas) y la pestaña queda escogida
  await page.getByRole('tab', { name: brandA }).click()
  await expect(page.getByRole('tab', { name: brandA })).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'false')
  await expect(list.locator('li.wz-prod', { hasText: `TA1-${tag}` })).toHaveCount(1)
  await expect(list.locator('li.wz-prod', { hasText: `TB1-${tag}` })).toHaveCount(0)
  await expect(offers.locator('li.wz-offer', { hasText: `OFA-${tag}` })).toHaveCount(1)
  await expect(offers.locator('li.wz-offer', { hasText: `OFB-${tag}` })).toHaveCount(0)
  expect(await noHScroll(page)).toBe(true)
  await shot(page, isMobile ? 'ventas-marca-movil' : 'ventas-marca', page.locator('section.wz-step'))

  // el buscador, desde una marca, busca en todas
  const q = page.getByPlaceholder('Buscar por SKU o nombre')
  await q.fill(`TB2-${tag}`)
  await expect(list.locator('li.wz-prod')).toHaveCount(1)
  await expect(list.locator('li.wz-prod', { hasText: `TB2-${tag}` })).toHaveCount(1)
  // buscar «marca dos» cruza (los dos productos de la marca dos y no los de la uno)
  await q.fill('marca dos')
  await expect(list.locator('li.wz-prod', { hasText: `TB1-${tag}` })).toHaveCount(1)
  await expect(list.locator('li.wz-prod', { hasText: `TA1-${tag}` })).toHaveCount(0)
  // sin coincidencias
  await q.fill('zzzz-no-existe')
  await expect(page.getByText('Ningún producto ni oferta coincide con la búsqueda.', { exact: true })).toBeVisible()
  expect(await noHScroll(page)).toBe(true)

  // volver a «Todos» limpia el buscador y trae todo de nuevo
  await page.getByRole('tab', { name: 'Todos', exact: true }).click()
  await expect(q).toHaveValue('')
  await expect(list.locator('li.wz-prod', { hasText: `TB1-${tag}` })).toHaveCount(1)
  await expect(list.locator('li.wz-prod', { hasText: `TA1-${tag}` })).toHaveCount(1)

  // limpieza: el borrador de prueba se cancela
  await request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/cancel`, { headers, data: {} })
})
