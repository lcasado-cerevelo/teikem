// 2026-12-15 (requerimiento 2 del plan de ventas y rutas, «Cambio de término de pago y autorización») contra el API REAL de pruebas (SIN correo: Brevo__ApiKey
// vacía, Auth__Onboarding__Enabled=false; nunca el API del dueño). Dos personas nuevas en la compañía demo: una VENDEDORA con «Cambiar términos de pago»
// (sales.payment.loosen, sin aprobar) y un SUPERVISOR con «Aprobar cambios de término de pago» (sales.payment.approve). Un cliente inventado a 30 días.
// - API: la vendedora envía un pedido a 60 días con su motivo → la orden queda SOLICITADA y pendiente del cambio (no se despacha: 422); el supervisor rechaza otra
//   (vuelve a 30 días); la vendedora no puede aprobar (403).
// - Pantalla: el chip «Pendiente de autorización del cambio de término» en la lista y el aviso en la ficha (vendedora); la cola con el tipo «Término de pago» y el
//   detalle con el término pedido y el del cliente (supervisor); la ficha de la rechazada. Se mide el alto de las filas y que no haya desplazamiento horizontal
//   (escritorio y 360 px) y se guardan las capturas claro y oscuro en docs/manual/frontend/img/termino-pago-*.png (y en inglés en docs/manual/en/frontend/img/).
// Correr: API_URL=http://localhost:5077 npx playwright test ventas-termino-de-pago
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2 })
test.setTimeout(300_000)

const EN_DIR = fileURLToPath(new URL('../../docs/manual/en/frontend/img/', import.meta.url))
const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }
const WHY = 'Cliente de 10 años, siempre paga a tiempo'

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function switchLang(page: Page, lang: 'es' | 'en') {
  const dd = page.locator('.langdd').first()
  const btn = dd.locator('button[aria-haspopup="menu"]')
  if (((await btn.locator('.lbl').textContent()) ?? '').trim().toLowerCase() === lang) return
  await btn.dispatchEvent('click')
  await dd.locator('button[role="menuitemradio"]').filter({ hasText: lang === 'en' ? /English|Inglés/ : /Español|Spanish/ }).first().dispatchEvent('click')
  await expect(btn.locator('.lbl')).toHaveText(lang.toUpperCase(), { timeout: 5_000 })
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(400)
}

/** Claro y oscuro en español y, en inglés, claro y oscuro del mismo recorte. */
async function shot(page: Page, name: string, target: Locator) {
  mkdirSync(IMG_DIR, { recursive: true })
  mkdirSync(EN_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await page.waitForLoadState('networkidle').catch(() => {})
  const handle = (await target.elementHandle())!
  const take = (path: string) => handle.screenshot({ path, animations: 'disabled', caret: 'hide' })
  const both = async (dir: string) => {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
    await page.waitForTimeout(200)
    await take(`${dir}${name}.png`)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
    await page.waitForTimeout(300)
    await take(`${dir}${name}-oscuro.png`)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  }
  await both(IMG_DIR)
  await switchLang(page, 'en')
  await both(EN_DIR)
  await switchLang(page, 'es')
}

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const headers = { Authorization: `Bearer ${l.tokens.accessToken}` }
  const status = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers })).json()) as { required?: boolean; currentVersion?: string }
  if (status.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers, data: { version: status.currentVersion, lang: 'es' } })
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers, data: { password: PLATFORM.password } }), 'reautenticación')
  return re.accessToken
}

async function person(request: APIRequestContext, admin: Record<string, string>, email: string, fullName: string, role: string) {
  await ok(request.post(`${API_URL}/api/v1/users`, { headers: admin, data: { email, fullName, password: ADMIN.password, roles: [role] } }), `usuario ${role}`)
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), `login ${role}`)
  const headers = { Authorization: `Bearer ${l.tokens.accessToken}` }
  const status = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers })).json()) as { required?: boolean; currentVersion?: string }
  if (status.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers, data: { version: status.currentVersion, lang: 'es' } })
  return { headers, email }
}

async function loginUi(page: Page, email: string) {
  await page.context().clearCookies()
  if (page.url().startsWith('http')) await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login', { timeout: 30_000 })
  if (new URL(page.url()).pathname === '/select-tenant') await page.locator('.tenant-list button').first().click()
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 })
}

type Order = { publicId: string; number: string; status: string; awaitingPaymentTermAuthorization?: boolean; paymentTermAuthorization?: { publicId: string } | null; lines: { id: number }[] }

test('Cambio de término de pago: la orden se somete y queda pendiente hasta que se apruebe', async ({ page, request, isMobile }) => {
  const admin = await apiHeaders(request)
  const sfx = `T${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers: admin }), 'me')
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${await platformToken(request, me.tenantId)}` }, data: { isEnabled: true } }), 'SALES_ORDERS')

  // datos inventados: producto con existencia en ALM-01 y un cliente a 30 días
  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers: admin }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers: admin, data: { code: `Z${sfx}`.slice(0, 10), name: `Término ${sfx}`, zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers: admin, data: { zoneId: zone.id, code: `TP-${sfx}`.slice(0, 20) } }), 'posición')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers: admin, data: { sku: `TP${sfx}`.slice(0, 30), name: `Tirillas de prueba ${sfx}`, purchaseCost: 4, salePrice: 12.5 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers: admin, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 200, reason: 'FOUND', notes: 'recorrido término de pago' } }), 'existencia')
  const clientName = `Farmacia Plazo ${sfx}`
  const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers: admin, data: { name: clientName, paymentTerm: 'NET30', creditLimit: 5000, contract: { startDate: '2026-01-01' } } }), 'cliente')

  // la vendedora (Sales + cambiar términos) y el supervisor (Sales + aprobar + ver todas)
  const roles = await ok<{ name: string; permissions: string[] }[]>(request.get(`${API_URL}/api/v1/roles`, { headers: admin }), 'roles')
  const salesPerms = roles.find((r) => r.name === 'Sales')?.permissions ?? ['sales.view', 'sales.create', 'clients.read', 'inventory.view']
  expect(salesPerms).not.toContain('sales.payment.approve')
  const sellerRole = `Vendedora termino ${sfx}`
  const bossRole = `Supervisor termino ${sfx}`
  await ok(request.post(`${API_URL}/api/v1/roles`, { headers: admin, data: { name: sellerRole, permissions: [...new Set([...salesPerms, 'sales.payment.loosen'])] } }), 'rol vendedora')
  await ok(request.post(`${API_URL}/api/v1/roles`, { headers: admin, data: { name: bossRole, permissions: [...new Set([...salesPerms, 'sales.payment.loosen', 'sales.payment.approve', 'sales.viewall'])] } }), 'rol supervisor')
  const seller = await person(request, admin, `vera.plazo.${sfx.toLowerCase()}@teikem.local`, `Vera Vendedora ${sfx}`, sellerRole)
  const boss = await person(request, admin, `sergio.plazo.${sfx.toLowerCase()}@teikem.local`, `Sergio Supervisor ${sfx}`, bossRole)

  // ---------------------------------------------------------------- el API
  const submit = async (term: string, qty: number) => {
    const d = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, {
      headers: seller.headers,
      data: { warehousePublicId: wh.publicId, clientPublicId: c.publicId, deliveryMode: 'PICKUP', paymentMethod: 'CREDIT', paymentTerm: term, paymentChangeNote: WHY,
        lines: [{ productPublicId: prod.product.publicId, quantity: qty }] },
    }), 'borrador')
    return ok<Order>(request.post(`${API_URL}/api/v1/sales-orders/${d.publicId}/request`, { headers: seller.headers, data: {} }), 'solicitar')
  }
  const pending = await submit('NET60', 3)
  expect(pending.status).toBe('REQUESTED')
  expect(pending.awaitingPaymentTermAuthorization).toBe(true)
  const hold = await request.post(`${API_URL}/api/v1/sales-orders/${pending.publicId}/dispatch`, { headers: admin, data: { lines: [{ lineId: pending.lines[0].id, quantity: 1 }] } })
  expect(hold.status()).toBe(422)
  expect(JSON.stringify(await hold.json())).toContain('La orden espera la autorización del cambio de término de pago')
  const denied = await request.post(`${API_URL}/api/v1/sales-orders/authorizations/${pending.paymentTermAuthorization!.publicId}/approve`, { headers: seller.headers, data: {} })
  expect(denied.status()).toBe(403)
  const rejected = await submit('NET45', 2)
  await ok(request.post(`${API_URL}/api/v1/sales-orders/authorizations/${rejected.paymentTermAuthorization!.publicId}/reject`, { headers: boss.headers, data: { note: 'El cliente no tiene crédito a 45 días' } }), 'rechazar')
  const afterReject = await ok<{ terms: { paymentTerm: string } }>(request.get(`${API_URL}/api/v1/sales-orders/${rejected.publicId}`, { headers: seller.headers }), 'rechazada')
  expect(afterReject.terms.paymentTerm).toBe('NET30')

  // ---------------------------------------------------------------- la vendedora: lista y ficha
  await loginUi(page, seller.email)
  await page.goto('/sales-orders')
  await expect(page.getByRole('heading', { level: 1, name: 'Órdenes de venta' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('searchbox', { name: 'Buscar por número, cliente o producto' }).fill(clientName)
  await page.waitForLoadState('networkidle').catch(() => {})
  const chip = page.getByText('Pendiente de autorización del cambio de término').first()
  await expect(chip).toBeVisible({ timeout: 20_000 })
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) {
    const row = page.locator('tr', { hasText: pending.number }).first()
    const h = (await row.boundingBox())!.height
    expect(h).toBeLessThan(110)   // el chip no estira la fila
    await shot(page, 'termino-pago-lista', page.locator('table').first())
  }

  await page.goto(`/sales-orders?order=${pending.publicId}`)
  const banner = page.getByTestId('order-term-auth')
  await expect(banner).toBeVisible({ timeout: 20_000 })
  await expect(banner).toContainText('Se pidió cambiar el término de pago a')
  await expect(banner).toContainText(WHY)
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'termino-pago-orden-pendiente', banner)

  await page.goto(`/sales-orders?order=${rejected.publicId}`)
  const rej = page.getByTestId('order-term-auth')
  await expect(rej).toContainText('El cliente no tiene crédito a 45 días', { timeout: 20_000 })
  await expect(rej).toContainText('La orden volvió a la forma de pago del cliente')
  if (!isMobile) await shot(page, 'termino-pago-rechazado', rej)

  // ---------------------------------------------------------------- el supervisor: la cola y el detalle
  await loginUi(page, boss.email)
  await page.goto('/sales-orders?tab=authorizations')
  await page.getByRole('searchbox', { name: 'Buscar por orden o cliente' }).fill(clientName)
  await page.waitForLoadState('networkidle').catch(() => {})
  const qrow = page.locator('tr', { hasText: pending.number }).first()
  if (!isMobile) {
    await expect(qrow).toContainText('Término de pago', { timeout: 20_000 })
    await expect(qrow).toContainText('Pide Crédito (60 días)')
    expect((await qrow.boundingBox())!.height).toBeLessThan(110)
    await shot(page, 'termino-pago-cola', page.locator('table').first())
  } else {
    await expect(page.getByText('Pide Crédito (60 días)').first()).toBeVisible({ timeout: 20_000 })
  }
  expect(await noHScroll(page)).toBe(true)

  await page.goto(`/sales-orders?tab=authorizations&request=${pending.paymentTermAuthorization!.publicId}`)
  const detail = page.getByTestId('auth-detail')
  await expect(detail.getByTestId('sau-term-requested')).toHaveText('Crédito (60 días)', { timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Autorizar' })).toBeEnabled()
  if (!isMobile) await shot(page, 'termino-pago-detalle', page.locator('.kit-pal').filter({ has: detail }).first())
  expect(await noHScroll(page)).toBe(true)

  // aprobar desde la pantalla: la orden ya se despacha
  await page.getByRole('button', { name: 'Autorizar' }).click()
  await expect(page.getByText('La orden seguirá con Crédito (60 días)')).toBeVisible()
  await page.getByRole('button', { name: 'Autorizar' }).last().click()
  await expect(page.getByTestId('auth-detail')).toHaveCount(0, { timeout: 20_000 })
  const after = await ok<Order>(request.get(`${API_URL}/api/v1/sales-orders/${pending.publicId}`, { headers: admin }), 'aprobada')
  expect(after.awaitingPaymentTermAuthorization).toBe(false)
})
