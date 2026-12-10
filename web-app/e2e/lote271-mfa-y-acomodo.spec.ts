// Lote 271 — contra el API REAL de pruebas (SIN correo: Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false; nunca el API del dueño).
// (A) Una vendedora con MFA inscrito (TOTP confirmado por el API) en la compañía demo, que NO exige MFA: al «Enviar pedido» la ventana pide SOLO la contraseña
//     (sin el campo del código), el campo no se autocompleta ni se guarda (autocomplete="new-password", nombre neutro) y el pedido sale sin código.
// (C) Un producto acomodado una vez en la posición P1: la tarea de acomodo del recibo siguiente trae P1 prellenada con «Sugerida: última usada (P1)»;
//     con la posición preferida del producto (P2) la sugerencia pasa a «Sugerida: preferida (P2)».
// Escritorio con capturas es (docs/manual/frontend/img/l271-*.png) y en (docs/manual/en/frontend/img/l271-*.png) en la misma corrida, y la misma
// pantalla a 360 px sin scroll horizontal.
// Correr: API_URL=http://localhost:5271 npx playwright test lote271-mfa-y-acomodo --project escritorio --trace off
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { totp } from './portalHelpers'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, ok } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(300_000)

const EN_DIR = fileURLToPath(new URL('../../docs/manual/en/frontend/img/', import.meta.url))
const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }

async function switchLang(page: Page, lang: 'es' | 'en') {
  const dd = page.locator('.langdd').first()
  const btn = dd.locator('button[aria-haspopup="menu"]')
  if (((await btn.locator('.lbl').textContent()) ?? '').trim().toLowerCase() === lang) return
  await btn.dispatchEvent('click')
  await dd.locator('button[role="menuitemradio"]').filter({ hasText: lang === 'en' ? /English|Inglés/ : /Español|Spanish/ }).first().dispatchEvent('click')
  await expect(btn.locator('.lbl')).toHaveText(lang.toUpperCase(), { timeout: 5_000 })
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(300)
}

/** La misma foto en español y en inglés (el diálogo sigue abierto; el selector de idioma del shell cambia el diccionario sin recargar). */
async function snapBoth(page: Page, name: string, target: Locator) {
  mkdirSync(IMG_DIR, { recursive: true })
  mkdirSync(EN_DIR, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.mouse.move(0, 0)
  const handle = await target.elementHandle()
  await handle!.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
  await switchLang(page, 'en')
  await handle!.screenshot({ path: `${EN_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
  await switchLang(page, 'es')
}

async function expectNoHorizontalScroll(page: Page) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))
  expect(sw).toBeLessThanOrEqual(iw)
}

async function loginUi(page: Page, email: string, secret?: string) {
  await page.context().clearCookies()
  if (page.url().startsWith('http')) await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  if (secret) {
    const code = page.getByLabel(/Código de verificación/)
    await expect(code).toBeVisible({ timeout: 30_000 })
    await code.fill(totp(secret))
    await page.getByRole('button', { name: /Verificar|Entrar/ }).first().click()
  }
  await page.waitForURL((url) => url.pathname !== '/login', { timeout: 30_000 })
  if (new URL(page.url()).pathname === '/select-tenant') await page.locator('.tenant-list button').first().click()
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 })
}

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }), 'reautenticación')
  return re.accessToken
}

test('Lote 271: el envío pide solo la contraseña sin MFA en la compañía, y el acomodo trae la posición sugerida', async ({ page, request }) => {
  const headers = await apiHeaders(request)
  const sfx = `L${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${await platformToken(request, me.tenantId)}` }, data: { isEnabled: true } }), 'SALES_ORDERS')
  // la compañía demo no exige MFA (DemoTenantSeeder la deja así); el modo del envío, el de siempre
  await ok(request.put(`${API_URL}/api/v1/tenant/settings`, { headers, data: { salesSubmitReauthMode: 'ALWAYS' } }), 'modo ALWAYS')

  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `Z${sfx}`.slice(0, 10), name: `Acomodo ${sfx}`, zoneType: 'PICKING' } }), 'zona')
  const p1 = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `P1-${sfx}` } }), 'P1')
  const p2 = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `P2-${sfx}` } }), 'P2')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `L271${sfx}`, name: `Jeringas ${sfx}`, trackingType: 'NONE', purchaseCost: 2, salePrice: 6 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.publicId, binId: p2.id, quantity: 50, reason: 'FOUND', notes: 'recorrido L271' } }), 'existencia')

  // ---------------------------------------------------------------- (A) vendedora con MFA inscrito, compañía sin MFA
  const email = `vera.l271.${sfx.toLowerCase()}@teikem.local`
  await ok(request.post(`${API_URL}/api/v1/users`, { headers, data: { email, fullName: `Vera ${sfx}`, password: ADMIN.password, roles: ['Sales'] } }), 'vendedora')
  const sl = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), 'login vendedora')
  const sh = { Authorization: `Bearer ${sl.tokens.accessToken}` }
  const enroll = await ok<{ secret: string }>(request.post(`${API_URL}/api/v1/auth/mfa/totp/enroll`, { headers: sh, data: {} }), 'inscribir TOTP')
  await ok(request.post(`${API_URL}/api/v1/auth/mfa/totp/confirm`, { headers: sh, data: { code: totp(enroll.secret) } }), 'confirmar TOTP')
  const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: `Farmacia ${sfx}`, paymentTerm: 'CASH', contract: { startDate: '2026-01-01' } } }), 'cliente')
  const o = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers: sh, data: { step: 'CLIENT', warehousePublicId: wh.publicId, clientPublicId: c.publicId, paymentMethod: 'COD_CASH', lines: [] } }), 'borrador')
  await ok(request.patch(`${API_URL}/api/v1/sales-orders/${o.publicId}`, { headers: sh, data: { step: 'PRODUCTS', lines: [{ productPublicId: prod.product.publicId, quantity: 1 }], deliveryMode: 'PICKUP' } }), 'productos')
  await ok(request.patch(`${API_URL}/api/v1/sales-orders/${o.publicId}`, { headers: sh, data: { step: 'DELIVERY', deliveryMode: 'PICKUP' } }), 'entrega')

  await loginUi(page, email, enroll.secret)
  await page.goto(`/sales-orders/new-order?order=${o.publicId}`)
  await expect(page.locator('#wz-step-title')).toBeVisible({ timeout: 30_000 })
  await page.waitForLoadState('networkidle')
  await page.locator('.wz-nav .btn.flow').click()
  const dialog = page.getByRole('dialog', { name: 'Confirme con su contraseña' })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog.locator('#wz-mfa')).toHaveCount(0)   // tiene MFA, pero la compañía no lo exige
  await expect(dialog.locator('#wz-pwd')).toHaveAttribute('autocomplete', 'new-password')
  await expect(dialog.locator('#wz-pwd')).toHaveAttribute('name', 'confirmation-secret')
  await snapBoth(page, 'l271-web-enviar-solo-contrasena', dialog)
  await page.setViewportSize({ width: 360, height: 780 })
  await expectNoHorizontalScroll(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await dialog.locator('#wz-pwd').fill(ADMIN.password)
  await dialog.getByRole('button', { name: 'Enviar pedido' }).click()
  await expect(page.locator('#wz-done-title')).toBeVisible({ timeout: 30_000 })

  // ---------------------------------------------------------------- (E) sin «Cambiar términos de pago»: la forma de pago queda bloqueada a la del cliente
  const net30 = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: `Clínica Neto ${sfx}`, paymentTerm: 'NET30', contract: { startDate: '2026-01-01' } } }), 'cliente NET30')
  // un pedido con contra entrega (más estricta) para ese cliente: el servidor la rechaza con 403 y la explicación
  const denied = await request.post(`${API_URL}/api/v1/sales-orders`, { headers: sh, data: { step: 'CLIENT', warehousePublicId: wh.publicId, clientPublicId: net30.publicId, paymentMethod: 'COD_CASH', lines: [] } })
  expect(denied.status()).toBe(403)
  expect(JSON.stringify(await denied.json())).toContain('es distinta de la del cliente')
  await page.goto('/sales-orders/new-order')
  await page.getByRole('searchbox', { name: 'Buscar cliente' }).fill(`Neto ${sfx}`)
  await page.getByRole('button', { name: new RegExp(`Clínica Neto ${sfx}`) }).click()
  const payField = page.getByRole('textbox', { name: 'Forma de pago' })
  await expect(payField).toHaveAttribute('readonly', '', { timeout: 30_000 })
  await expect(payField).toHaveValue(/30/)
  await expect(page.getByText(/Solo quien tiene el permiso «Cambiar términos de pago» puede cambiarlo/)).toBeVisible()
  const payBlock = page.locator('.f', { has: payField }).locator('xpath=..')
  await snapBoth(page, 'l271-web-forma-pago-bloqueada', payBlock)
  await page.setViewportSize({ width: 360, height: 780 })
  await expectNoHorizontalScroll(page)
  await page.setViewportSize({ width: 1280, height: 900 })

  // ---------------------------------------------------------------- (C) acomodo: última usada y preferida
  const receipt = async () => {
    const r = await ok<{ header: { publicId: string }; putawayTasks?: { id: number }[] }>(
      request.post(`${API_URL}/api/v1/receipts`, { headers, data: { warehousePublicId: wh.publicId, type: 'BLIND', receivingMode: 'PUTAWAY', confirm: true, lines: [{ productPublicId: prod.product.publicId, receivedQty: 4 }] } }),
      'recibo',
    )
    return r
  }
  const first = await receipt()
  const firstDetail = await ok<{ putawayTasks?: { id: number }[] }>(request.get(`${API_URL}/api/v1/receipts/${first.header.publicId}`, { headers }), 'detalle 1')
  for (const t of firstDetail.putawayTasks ?? []) await ok(request.post(`${API_URL}/api/v1/warehouse-tasks/${t.id}/complete`, { headers, data: { toBinId: p1.id } }), 'acomodar en P1')
  const second = await receipt()
  const detail = await ok<{ putawayTasks?: { id: number; suggestedBy?: string; suggestedBinCode?: string }[] }>(request.get(`${API_URL}/api/v1/receipts/${second.header.publicId}`, { headers }), 'detalle 2')
  expect(detail.putawayTasks?.[0]).toMatchObject({ suggestedBy: 'LAST', suggestedBinCode: `P1-${sfx}` })

  await loginUi(page, ADMIN.email)
  await page.goto(`/warehouse/receipts?receipt=${second.header.publicId}`)
  const side = page.locator('.rcp-side')
  await expect(side).toBeVisible({ timeout: 30_000 })
  const row = side.getByRole('row').filter({ hasText: `L271${sfx}` }).filter({ has: page.getByRole('button', { name: 'Completar' }) }).first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  await row.getByRole('button', { name: 'Completar' }).click()
  const complete = page.getByRole('dialog', { name: 'Completar tarea' })
  await expect(complete).toBeVisible()
  await expect(complete.getByText(`Sugerida: última usada (P1-${sfx}). Puede cambiarla o escanear otra.`)).toBeVisible()
  await expect(complete.getByRole('combobox', { name: 'Posición destino' })).toHaveValue(new RegExp(`P1-${sfx}`), { timeout: 15_000 })
  await snapBoth(page, 'l271-web-acomodo-sugerida', complete)
  await page.setViewportSize({ width: 360, height: 780 })
  await expectNoHorizontalScroll(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await complete.getByRole('button', { name: 'Cancelar' }).click()

  // preferida del producto: manda sobre la última usada
  await ok(request.patch(`${API_URL}/api/v1/products/${prod.product.publicId}`, { headers, data: { preferredWarehousePublicId: wh.publicId, preferredBinId: p2.id } }), 'preferida P2')
  const again = await ok<{ putawayTasks?: { suggestedBy?: string; suggestedBinCode?: string }[] }>(request.get(`${API_URL}/api/v1/receipts/${second.header.publicId}`, { headers }), 'detalle 3')
  expect(again.putawayTasks?.[0]).toMatchObject({ suggestedBy: 'PREFERRED', suggestedBinCode: `P2-${sfx}` })
})
