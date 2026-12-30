// 2026-12-15 (requerimiento 7 del plan de ventas y rutas) — ajuste de precios por producto y cliente contra el API REAL de pruebas (SIN correo: Brevo__ApiKey
// vacía, Auth__Onboarding__Enabled=false; nunca el API del dueño). Datos por API: un producto propio (precio de venta 10), un cliente con su consignatario y su
// PRECIO ESPECIAL de 9 con «Permitir ajuste del vendedor» y mínimo 7; una VENDEDORA nueva (rol Sales, SIN sales.price) con un borrador sin productos.
// - API: un mínimo mayor que el precio especial es 400 con el mensaje exacto; la vendedora no puede guardar 6.50 (400 con el mensaje exacto) ni 9.50 (403).
// - Pantalla (vendedora): solo esa fila trae el precio editable con «Mínimo: $7.00»; 6.5 sale en rojo bajo la fila y «Siguiente» no avanza; 9.5 también avisa;
//   8 dice «Precio ajustado», avanza y la línea queda en 8 con el de lista (9) en resolvedUnitPrice.
// - Pantalla (administrador): la ficha del cliente, «Precios especiales» con el chip «Mín. $7.00» y el alta con la casilla y el precio mínimo.
// Se mide el alto de las filas y que no haya desplazamiento horizontal (escritorio y 360 px); capturas claro y oscuro en docs/manual/frontend/img/minimo-*.png
// (y las de escritorio en inglés en docs/manual/en/frontend/img/).
// Correr: API_URL=http://localhost:5317 WEB_URL=http://localhost:3017 npx playwright test precio-minimo
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'

import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, createClient, createConsignee, login, ok, openClientPanels, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(300_000)

const EN_DIR = fileURLToPath(new URL('../../docs/manual/en/frontend/img/', import.meta.url))
const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function switchLang(page: Page, lang: 'es' | 'en') {
  const dd = page.locator('.langdd').first()
  const btn = dd.locator('button[aria-haspopup="menu"]')
  if (((await btn.locator('.lbl').textContent()) ?? '').trim().toLowerCase() === lang) return
  await btn.dispatchEvent('click')
  await dd.locator('button[role="menuitemradio"]').filter({ hasText: lang === 'en' ? /English|Inglés/ : /Español|Spanish/ }).first().dispatchEvent('click')
  await expect(btn.locator('.lbl')).toHaveText(lang.toUpperCase(), { timeout: 5_000 })
  await page.waitForTimeout(400)
}

/** Claro y oscuro (y, si se pide, la clara en inglés) del mismo recorte. */
async function shot(page: Page, name: string, target: Locator, english = false) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  const handle = (await target.elementHandle())!
  const take = (path: string) => handle.screenshot({ path, animations: 'disabled', caret: 'hide' })
  await take(`${IMG_DIR}${name}.png`)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(300)
  await take(`${IMG_DIR}${name}-oscuro.png`)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await page.waitForTimeout(150)
  if (english) {
    mkdirSync(EN_DIR, { recursive: true })
    await switchLang(page, 'en')
    await take(`${EN_DIR}${name}.png`)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
    await page.waitForTimeout(300)
    await take(`${EN_DIR}${name}-oscuro.png`)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
    await switchLang(page, 'es')
  }
}

async function loginUi(page: Page, email: string) {
  await page.context().clearCookies()
  if (page.url().startsWith('http')) await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
  await page.goto('/login')
  // se borró también el idioma elegido: sin él, al entrar manda la preferencia guardada en la cuenta (compartida: otro recorrido pudo dejar al administrador en inglés)
  await page.evaluate(() => localStorage.setItem('teikem.lang', 'es'))
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login', { timeout: 30_000 })
  if (new URL(page.url()).pathname === '/select-tenant') await page.locator('.tenant-list button').first().click()
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 })
}

test('Precio mínimo: el vendedor ajusta hacia abajo hasta el mínimo, nunca menos; la ficha del cliente lo configura', async ({ page, request, isMobile }) => {
  const admin = await apiHeaders(request)
  const tag = `${LETTERS}${isMobile ? 'M' : 'D'}`
  const sku = `MIN-${tag}`.slice(0, 30)
  const product = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, {
    headers: admin, data: { sku, name: 'Tirillas para glucómetro (caja de 50)', brand: 'Mínimo E2E', trackingType: 'NONE', purchaseCost: 2, salePrice: 10 },
  }), 'producto')
  const clientName = `Farmacia mínimo ${tag}`
  const client = await createClient(request, admin, clientName)
  await createConsignee(request, admin, client.publicId, clientName)

  // el precio especial con ajuste: el mínimo no puede pasar del precio (400 exacto) y con 7 se guarda
  const special = (minPrice: number) => request.post(`${API_URL}/api/v1/special-prices/clients/${client.publicId}`, {
    headers: admin, data: { productPublicId: product.product.publicId, price: 9, validFrom: tenantDay(-1), allowSellerAdjust: true, minPrice },
  })
  const above = await special(9.5)
  expect(above.status()).toBe(400)
  expect(await above.text()).toContain('El precio mínimo no puede ser mayor que el precio especial.')
  const saved = await ok<{ rows: { allowSellerAdjust: boolean; minPrice: number }[] }>(special(7), 'precio especial con ajuste')
  expect(saved.rows[0]).toMatchObject({ allowSellerAdjust: true, minPrice: 7 })

  // la vendedora (rol Sales, sin sales.price)
  const email = `vera.minimo.${tag.toLowerCase()}@teikem.local`
  await ok(request.post(`${API_URL}/api/v1/users`, { headers: admin, data: { email, fullName: `Vera Mínimo ${tag}`, password: ADMIN.password, roles: ['Sales'] } }), 'vendedora')
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), 'login vendedora')
  const seller = { Authorization: `Bearer ${l.tokens.accessToken}` }
  const st = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers: seller })).json()) as { required?: boolean; currentVersion?: string }
  if (st.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers: seller, data: { version: st.currentVersion, lang: 'es' } })
  const me = await ok<{ permissions: string[] }>(request.get(`${API_URL}/api/v1/me`, { headers: seller }), 'me vendedora')
  expect(me.permissions).not.toContain('sales.price')

  // el catálogo del cliente trae el mínimo; el servidor no deja bajar de 7 ni subir sin el permiso
  const catalog = await ok<{ brands: { products: { productPublicId: string; priceAdjustable: boolean; minPrice: number | null }[] }[] }>(
    request.get(`${API_URL}/api/v1/sales-orders/catalog`, { headers: seller, params: { clientPublicId: client.publicId } }), 'catálogo')
  expect(catalog.brands.flatMap((b) => b.products).find((p) => p.productPublicId === product.product.publicId)).toMatchObject({ priceAdjustable: true, minPrice: 7 })
  const draft = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers: seller, data: { clientPublicId: client.publicId, step: 'CLIENT' } }), 'borrador')
  const line = (unitPrice: number) => request.patch(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, {
    headers: seller, data: { lines: [{ productPublicId: product.product.publicId, quantity: 2, unitPrice }], step: 'PRODUCTS' },
  })
  const low = await line(6.5)
  expect(low.status()).toBe(400)
  expect(await low.text()).toContain(`El precio de ${sku} no puede ser menor que el mínimo permitido para este cliente ($7.00).`)
  expect((await line(9.5)).status()).toBe(403)

  // ---------------------------------------------------------------- la pantalla de la vendedora
  await loginUi(page, email)
  await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })
  await page.getByPlaceholder('Buscar por SKU o nombre').fill(sku)
  const qty = page.getByRole('textbox', { name: `Cantidad de ${sku}` }).first()
  const row = page.locator('li.wz-prod', { has: qty })
  await expect(row.getByText('Mínimo: $7.00', { exact: true })).toBeVisible()
  const plain = (await row.boundingBox())!
  expect(plain.height).toBeLessThan(isMobile ? 300 : 110)
  await qty.fill('2')
  const price = row.getByRole('textbox', { name: `Precio de ${sku}` })
  await price.fill('6.5')
  const alert = row.getByRole('alert')
  await expect(alert).toHaveText(`El precio de ${sku} no puede ser menor que el mínimo permitido para este cliente ($7.00).`)
  const alertBox = (await alert.boundingBox())!
  expect(alertBox.height).toBeLessThan(isMobile ? 70 : 30)
  expect(alertBox.x + alertBox.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1)
  expect(await noHScroll(page)).toBe(true)
  if (isMobile) {
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(200)
    await shot(page, 'minimo-web-menor-movil', page.locator('body'))
  } else await shot(page, 'minimo-web-menor', row, true)

  // «Siguiente» no avanza
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Hay un precio por debajo del mínimo permitido para este cliente: corríjalo para seguir.')).toBeVisible()
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible()

  // subir del de lista tampoco
  await price.fill('9.5')
  await expect(row.getByRole('alert')).toHaveText(`El precio de ${sku} solo se puede bajar: no puede pasar del precio de lista ($9.00).`)

  // 8: «Precio ajustado», sin aviso, avanza y la línea queda ajustada con el original guardado
  await price.fill('8')
  await expect(row.getByRole('alert')).toHaveCount(0)
  await expect(row.getByText('Precio ajustado', { exact: true })).toBeVisible()
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'minimo-web-ajustado', row, true)
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })
  const order = await ok<{ lines: { productPublicId: string; unitPrice: number; resolvedUnitPrice: number | null }[] }>(
    request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers: admin }), 'borrador guardado')
  expect(order.lines.find((x) => x.productPublicId === product.product.publicId)).toMatchObject({ unitPrice: 8, resolvedUnitPrice: 9 })

  // ---------------------------------------------------------------- la ficha del cliente (administrador)
  if (!isMobile) {
    await loginUi(page, ADMIN.email).catch(() => login(page))
    await page.goto(`/catalog/clients?client=${client.publicId}`)
    await openClientPanels(page)
    // en la ficha el panel es angosto (< 900 px): la tabla pasa a tarjetas (lista); con tabla, la fila cabe en una línea
    const grid = page.getByRole('table', { name: 'Precios especiales' }).or(page.getByRole('list', { name: 'Precios especiales' })).first()
    const panel = page.locator('section.kit-panel', { has: grid }).first()
    await expect(grid.getByText('Mín. $7.00', { exact: true })).toBeVisible({ timeout: 30_000 })
    const card = grid.locator('tr, li', { hasText: sku }).first()
    const isTable = (await grid.evaluate((e) => e.tagName)) === 'TABLE'
    expect((await card.boundingBox())!.height).toBeLessThanOrEqual(isTable ? 60 : 260)
    // el alta: la casilla abre el precio mínimo
    await panel.getByRole('switch', { name: 'Permitir ajuste del vendedor' }).check()
    await panel.getByLabel('Precio mínimo').fill('5')
    expect(await noHScroll(page)).toBe(true)
    await shot(page, 'minimo-ficha', panel, true)
  }

  // limpieza: el borrador de prueba se cancela
  await request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/cancel`, { headers: admin, data: {} })
})
