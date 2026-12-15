// 2026-12-15 (requerimiento 11 del plan de ventas y rutas) — «Medio del pedido» en el paso Entrega del pedido guiado y en la ficha de la orden, contra el API real
// (API SIN correo: Brevo__ApiKey vacía). Datos por API: un borrador con productos de un cliente que ya existe (se retoma en el paso Entrega). Se mide el alto de los
// chips, que no haya desplazamiento horizontal (escritorio y 360 px) y se guardan las capturas claro y oscuro en docs/manual/frontend/img/medio-pedido-*.png.
import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

import { API_URL, IMG_DIR, apiHeaders, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(180_000)

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function shot(page: Page, name: string, target?: import('@playwright/test').Locator) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  const take = (file: string) => (target ? target.screenshot({ path: `${IMG_DIR}${file}.png`, animations: 'disabled', caret: 'hide' }) : page.screenshot({ path: `${IMG_DIR}${file}.png`, animations: 'disabled', caret: 'hide' }))
  await take(name)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(300)
  await take(`${name}-oscuro`)
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await page.waitForTimeout(150)
}

async function login(page: Page) {
  const { ADMIN } = await import('./staffHelpers')
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(ADMIN.email)
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
  if (new URL(page.url()).pathname === '/select-tenant') {
    const def = page.locator('.tenant-list button', { hasText: 'Predeterminada' })
    await ((await def.count()) > 0 ? def.first() : page.locator('.tenant-list button').first()).click()
  }
  await page.waitForURL((url) => url.pathname === '/')
}

test('Medio del pedido: chips en el paso Entrega, se guarda y se ve en la ficha', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  // un cliente activo con algún producto con precio en su catálogo
  const clients = await ok<{ publicId: string; name: string }[]>(request.get(`${API_URL}/api/v1/clients`, { headers, params: { includeInactive: false } }), 'clientes')
  let chosen: { client: string; product: string } | null = null
  for (const c of clients.slice(0, 40)) {
    const cat = await ok<{ brands: { products: { productPublicId: string; price?: number | null; isKit?: boolean }[] }[] }>(
      request.get(`${API_URL}/api/v1/sales-orders/catalog`, { headers, params: { clientPublicId: c.publicId } }), 'catálogo')
    const p = cat.brands.flatMap((b) => b.products).find((x) => (x.price ?? 0) > 0 && !x.isKit)
    if (p) { chosen = { client: c.publicId, product: p.productPublicId }; break }
  }
  expect(chosen, 'hace falta un cliente con un producto con precio en la base de pruebas').not.toBeNull()
  const draft = await ok<{ publicId: string; number: string }>(request.post(`${API_URL}/api/v1/sales-orders`, {
    headers, data: { clientPublicId: chosen!.client, lines: [{ productPublicId: chosen!.product, quantity: 1 }], step: 'PRODUCTS' },
  }), 'borrador')

  await login(page)
  await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
  await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })
  const group = page.getByRole('group', { name: 'Medio del pedido' })
  await expect(group.getByRole('button')).toHaveCount(5)
  // en la web no viene ninguno escogido
  for (const b of await group.getByRole('button').all()) await expect(b).toHaveAttribute('aria-pressed', 'false')
  await group.getByRole('button', { name: 'Llamada telefónica' }).click()
  await expect(group.getByRole('button', { name: 'Llamada telefónica' })).toHaveAttribute('aria-pressed', 'true')

  // medidas: chips de una sola línea y de alto razonable; sin desplazamiento horizontal
  for (const b of await group.getByRole('button').all()) {
    const box = (await b.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(26)
    expect(box.height).toBeLessThan(44)
  }
  expect(await noHScroll(page)).toBe(true)
  const field = group.locator('xpath=..')
  await field.scrollIntoViewIfNeeded()
  await shot(page, isMobile ? 'medio-pedido-movil' : 'medio-pedido-paso3', field)

  // «Siguiente» guarda el paso con el medio
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 4 de 4: Autorización')).toBeVisible({ timeout: 30_000 })
  const saved = await ok<{ terms: { orderMedium?: string | null; orderMediumLabel?: string | null } }>(request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }), 'orden')
  expect([saved.terms.orderMedium, saved.terms.orderMediumLabel]).toEqual(['PHONE', 'Llamada telefónica'])

  // la ficha de la orden lo dice (la de una orden solicitada; el borrador se abre en el formulario)
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/request`, { headers, data: { allowBackorder: true, overrideCredit: true, overrideOverdue: true } }), 'solicitar')
  await page.goto(`/sales-orders?order=${draft.publicId}`)
  const dialog = page.getByRole('dialog', { name: new RegExp(`Orden ${draft.number}`) })
  await expect(dialog.locator('.so-medium-fact')).toContainText('Llamada telefónica', { timeout: 30_000 })
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'medio-pedido-ficha', dialog.locator('.sales-facts'))

  // limpieza: el borrador de prueba se cancela
  await request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/cancel`, { headers, data: {} })
})
