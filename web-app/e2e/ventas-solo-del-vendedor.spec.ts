// 2026-12-15 (pendiente del 2026-12-11, «ventas del vendedor» punto 2) — el vendedor solo ve SUS ventas, contra el API REAL de pruebas (SIN correo:
// Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false; nunca el API del dueño). Dos personas nuevas en la compañía demo: una VENDEDORA (rol Sales, sin
// sales.viewall) y una persona de OFICINA (rol SalesOffice o, si la compañía no lo tiene, uno propio con sales.viewall). La vendedora captura una orden y el administrador otra para el mismo cliente:
// - API: la lista de la vendedora trae solo la suya (también con el filtro sellerUserId de otro), el detalle de la otra es 404 y la búsqueda global no la
//   encuentra; la oficina ve las dos.
// - Pantalla: la vendedora ve el filtro «Vendedor» deshabilitado con su nombre y solo su orden; la oficina ve las dos y el filtro se puede cambiar.
// Se mide el alto de las filas y que no haya desplazamiento horizontal (escritorio y 360 px) y se guardan las capturas claro y oscuro en
// docs/manual/frontend/img/ventas-solo-del-vendedor-*.png (y las de escritorio en inglés en docs/manual/en/frontend/img/).
// Correr: API_URL=http://localhost:5312 WEB_URL=http://localhost:3000 npx playwright test ventas-solo-del-vendedor
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2 })
test.setTimeout(300_000)

const EN_DIR = fileURLToPath(new URL('../../docs/manual/en/frontend/img/', import.meta.url))
const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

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

/** Claro y oscuro (y, si se pide, la clara en inglés) del mismo recorte. */
async function shot(page: Page, name: string, target: Locator, english = false) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await page.waitForLoadState('networkidle').catch(() => {})
  // el elemento fijo (no el localizador): al cambiar a inglés el nombre del grupo de filtros cambia y el localizador ya no lo encontraría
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
    await switchLang(page, 'es')
  }
}

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }), 'reautenticación')
  return re.accessToken
}

/** Una persona nueva con su rol: su token (con el documento legal aceptado) y su id. */
async function person(request: APIRequestContext, admin: Record<string, string>, email: string, fullName: string, role: string) {
  await ok(request.post(`${API_URL}/api/v1/users`, { headers: admin, data: { email, fullName, password: ADMIN.password, roles: [role] } }), `usuario ${role}`)
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), `login ${role}`)
  const headers = { Authorization: `Bearer ${l.tokens.accessToken}` }
  const status = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers })).json()) as { required?: boolean; currentVersion?: string }
  if (status.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers, data: { version: status.currentVersion, lang: 'es' } })
  const me = await ok<{ userId: number; permissions: string[] }>(request.get(`${API_URL}/api/v1/me`, { headers }), `me ${role}`)
  return { headers, id: me.userId, permissions: me.permissions }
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

/** Abre Órdenes de venta y busca las órdenes del cliente de la prueba. */
async function openOrders(page: Page, client: string) {
  await page.goto('/sales-orders')
  await expect(page.getByRole('heading', { level: 1, name: 'Órdenes de venta' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('searchbox', { name: 'Buscar por número, cliente o producto' }).fill(client)
  await page.waitForLoadState('networkidle').catch(() => {})
}

test('El vendedor solo ve sus ventas; la oficina ve las de todos', async ({ page, request, isMobile }) => {
  const admin = await apiHeaders(request)
  const sfx = `V${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers: admin }), 'me')
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${await platformToken(request, me.tenantId)}` }, data: { isEnabled: true } }), 'SALES_ORDERS')

  // datos: un cliente propio de la prueba y un producto con existencia
  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers: admin }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const bins = await ok<{ id: number }[]>(request.get(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers: admin }), 'posiciones').catch(() => [] as { id: number }[])
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers: admin, data: { sku: `SV${sfx}`.slice(0, 30), name: `Tirillas ${sfx}`, trackingType: 'NONE', purchaseCost: 2, salePrice: 9 } }), 'producto')
  if (bins[0]) await request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers: admin, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.publicId, binId: bins[0].id, quantity: 20, reason: 'FOUND', notes: 'recorrido ventas del vendedor' } })
  const clientName = `Farmacia Solo ${sfx}`
  const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers: admin, data: { name: clientName, paymentTerm: 'CASH', contract: { startDate: '2026-01-01' } } }), 'cliente')

  // las dos personas
  const sellerName = `Vera Vendedora ${sfx}`
  const seller = await person(request, admin, `vera.solo.${sfx.toLowerCase()}@teikem.local`, sellerName, 'Sales')
  // la oficina: el rol «SalesOffice» de la compañía; si la compañía es de antes de esa plantilla (no lo tiene), uno propio con lo mismo que ve la oficina
  const roles = await ok<{ name: string; isActive: boolean; isTemplate: boolean }[]>(request.get(`${API_URL}/api/v1/roles`, { headers: admin }), 'roles')
  let officeRole = 'SalesOffice'
  if (!roles.some((r) => r.name === officeRole && r.isActive && !r.isTemplate)) {
    officeRole = 'Oficina e2e ventas'   // nombre fijo: se crea una sola vez en la base de pruebas
    if (!roles.some((r) => r.name === officeRole)) await ok(request.post(`${API_URL}/api/v1/roles`, { headers: admin, data: { name: officeRole, permissions: ['sales.view', 'sales.viewall', 'sales.create', 'sales.analysis.view', 'clients.read', 'pulse.sales'] } }), 'rol de oficina')
  }
  const office = await person(request, admin, `olga.oficina.${sfx.toLowerCase()}@teikem.local`, `Olga Oficina ${sfx}`, officeRole)
  expect(seller.permissions).not.toContain('sales.viewall')
  expect(office.permissions).toContain('sales.viewall')

  // una orden capturada por la vendedora y otra por el administrador, del mismo cliente
  const draft = (h: Record<string, string>) => ok<{ publicId: string; number: string }>(request.post(`${API_URL}/api/v1/sales-orders`, {
    headers: h, data: { warehousePublicId: wh.publicId, clientPublicId: c.publicId, paymentMethod: 'COD_CASH', deliveryMode: 'PICKUP', lines: [{ productPublicId: prod.product.publicId, quantity: 1 }] },
  }), 'borrador')
  const mine = await draft(seller.headers)
  const other = await draft(admin)

  // ---------------------------------------------------------------- el API
  type Page_ = { items: { publicId: string }[]; total: number }
  const list = (h: Record<string, string>, extra: Record<string, string | number> = {}) =>
    ok<Page_>(request.get(`${API_URL}/api/v1/sales-orders`, { headers: h, params: { q: clientName, take: 50, ...extra } }), 'lista')
  const sellerList = await list(seller.headers)
  expect(sellerList.items.map((i) => i.publicId)).toEqual([mine.publicId])
  expect(sellerList.total).toBe(1)
  expect((await list(seller.headers, { sellerUserId: office.id })).total).toBe(0)   // el filtro de otro no abre nada
  expect((await list(office.headers)).items.map((i) => i.publicId).sort()).toEqual([mine.publicId, other.publicId].sort())
  const foreign = await request.get(`${API_URL}/api/v1/sales-orders/${other.publicId}`, { headers: seller.headers })
  expect(foreign.status()).toBe(404)
  expect(JSON.stringify(await foreign.json())).toContain('Orden de venta no encontrada.')
  expect((await request.get(`${API_URL}/api/v1/sales-orders/${other.publicId}`, { headers: office.headers })).status()).toBe(200)
  const search = (h: Record<string, string>, q: string) => ok<{ hits: { type: string; id: string }[] }>(request.get(`${API_URL}/api/v1/search`, { headers: h, params: { q } }), 'búsqueda')
  expect((await search(seller.headers, other.number)).hits.filter((x) => x.type === 'SALES_ORDER').map((x) => x.id)).not.toContain(other.publicId)
  expect((await search(office.headers, other.number)).hits.filter((x) => x.type === 'SALES_ORDER').map((x) => x.id)).toContain(other.publicId)

  // ---------------------------------------------------------------- la pantalla de la vendedora
  await loginUi(page, `vera.solo.${sfx.toLowerCase()}@teikem.local`)
  await openOrders(page, clientName)
  const bar = page.getByRole('group', { name: 'Filtros de las órdenes de venta' })
  const sellerFilter = bar.getByRole('combobox', { name: 'Vendedor' })
  await expect(sellerFilter).toBeDisabled()
  await expect(sellerFilter.locator('option:checked')).toHaveText(sellerName)
  await expect(page.getByText(mine.number).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(other.number)).toHaveCount(0)
  expect(await noHScroll(page)).toBe(true)
  const filterBox = (await sellerFilter.boundingBox())!
  expect(filterBox.height).toBeGreaterThanOrEqual(28)
  expect(filterBox.height).toBeLessThan(56)
  if (!isMobile) {
    const row = page.locator('table tbody tr').filter({ hasText: mine.number }).first()
    const h = (await row.boundingBox())!.height
    expect(h).toBeGreaterThanOrEqual(30)
    expect(h).toBeLessThan(90)
  }
  const panel = page.locator('.panel').filter({ has: bar }).first()
  // a 360 px el panel entero es más alto que la pantalla: se fotografía la fila de filtros (con «Vendedor» fijo)
  await shot(page, isMobile ? 'ventas-solo-del-vendedor-movil' : 'ventas-solo-del-vendedor-vendedor', isMobile ? bar : panel, !isMobile)

  // ---------------------------------------------------------------- la pantalla de la oficina
  await loginUi(page, `olga.oficina.${sfx.toLowerCase()}@teikem.local`)
  await openOrders(page, clientName)
  await expect(page.getByText(mine.number).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(other.number).first()).toBeVisible()
  const officeFilter = page.getByRole('group', { name: 'Filtros de las órdenes de venta' }).getByRole('combobox', { name: 'Vendedor' })
  await expect(officeFilter).toBeEnabled()
  await expect(officeFilter.locator('option:checked')).toHaveText('Todos los vendedores')
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'ventas-solo-del-vendedor-oficina', page.locator('.panel').filter({ has: page.getByRole('group', { name: 'Filtros de las órdenes de venta' }) }).first(), true)

  // limpieza: los borradores de prueba se cancelan
  for (const o of [mine, other]) await request.post(`${API_URL}/api/v1/sales-orders/${o.publicId}/cancel`, { headers: admin, data: {} })
})
