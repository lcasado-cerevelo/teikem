// 2026-12-15 (requerimiento 1 de docs/ventas-y-rutas-plan-2026-12-15.md) — INFORME DIARIO DE VISITAS contra el API REAL de pruebas (SIN correo:
// scripts/api-para-pruebas.ps1, Brevo__ApiKey vacía; nunca el API del dueño). Los datos se llenan POR EL API como lo hará la app móvil: una vendedora con
// sales.fieldtrack registra tres visitas «sin rastreo», toma un pedido en la primera (se liga solo a la visita), recibe un pedido por teléfono, llena los
// formularios (acciones, con quién habló, razón de no orden, inventario, competencia, cobro, nota), intenta someter con una pendiente (400 con el mensaje exacto),
// la completa y somete (después, 409 de solo lectura). Luego el administrador (con «Revisar informes de visitas») recorre Análisis de ventas › Informes de visitas:
// la lista con el estado, el detalle con las tres secciones de la plantilla, la frecuencia de compra y la duración, y reabre con motivo. Escritorio y móvil
// (360 px, sin scroll horizontal), claro/oscuro y es/en; se mide el alto de las filas. Capturas: docs/manual/frontend/img/vrd-*.png.
// Correr: API_URL=http://localhost:5077 WEB_URL=http://localhost:3000 npx playwright test ventas-informe-visitas --trace off --workers=2
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok, todayVisitClock, VISIT_CLOCK_MAX_WAIT_MS } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(300_000)
test.describe.configure({ mode: 'serial' })

const SF = `${API_URL}/api/v1/sales-field`
const VR = `${SF}/visit-report`
const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }

interface Seed {
  seller: string
  sellerId: number
  date: string
  orderNumber: string
  metro: string
  kirie: string
  isla: string
}
let seed: Seed

// reloj de las visitas sembradas: siempre dentro del día de hoy de la compañía (ver todayVisitClock); lo pone beforeAll
let ago: (m: number) => string = (m) => new Date(Date.now() - m * 60_000).toISOString()

async function acceptLegal(request: APIRequestContext, headers: Record<string, string>) {
  const status = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers })).json()) as { required?: boolean; currentVersion?: string }
  if (status.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers, data: { version: status.currentVersion, lang: 'es' } })
}

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }), 'reautenticación')
  await acceptLegal(request, { Authorization: `Bearer ${re.accessToken}` })
  return re.accessToken
}

type Catalog = { inventoryCategories: { publicId: string; code: string }[]; competitorBrands: { publicId: string; name: string }[] }

async function seedReport(request: APIRequestContext, variant: 'E' | 'M'): Promise<Seed> {
  const headers = await apiHeaders(request)
  const sfx = `${variant}${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${await platformToken(request, me.tenantId)}` }, data: { isEnabled: true } }), 'SALES_ORDERS')

  const role = `Campo informe ${sfx}`
  await ok(request.post(`${API_URL}/api/v1/roles`, { headers, data: { name: role, permissions: ['sales.view', 'sales.create', 'sales.fieldtrack'] } }), 'rol de campo')
  // la «I» la distingue de la Marilyn Ortiz de otros recorridos de ventas que caen en el mismo trabajador (mismo sufijo)
  const seller = variant === 'E' ? `Marilyn Ortiz I${sfx}` : `Indhyra Ortiz I${sfx}`
  const email = `informe.${sfx.toLowerCase()}@teikem.local`
  const user = await ok<{ user: { id: number } }>(request.post(`${API_URL}/api/v1/users`, { headers, data: { email, fullName: seller, password: ADMIN.password, roles: [role] } }), 'vendedora')
  const sLogin = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), 'login de la vendedora')
  const sh = { Authorization: `Bearer ${sLogin.tokens.accessToken}` }
  await acceptLegal(request, sh)

  const mk = async (name: string, city: string) => {
    const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: `${name} ${sfx}`, contract: { startDate: '2026-01-01' } } }), `cliente ${name}`)
    await ok(request.post(`${API_URL}/api/v1/locations`, { headers, data: { clientPublicId: c.publicId, locationType: 'DELIVERY', name: `${name} ${sfx}`, line1: 'Calle 1', city, postalCode: '00979', country: 'PR' } }), `dirección ${name}`)
    return { ...c, name: `${name} ${sfx}` }
  }
  const metro = await mk('Farmacia Metrópolis', 'Carolina')
  const kirie = await mk('Farmacia Kirie', 'Carolina')
  const isla = await mk('Farmacia Isla Verde', 'Carolina')
  const expresso = await mk('Farma Expresso', 'Cidra')
  const wh = await ok<{ warehouse: { publicId: string } }>(request.post(`${API_URL}/api/v1/warehouses`, { headers, data: { code: `IV${sfx}`.slice(0, 20), name: `Informe ${sfx}` } }), 'almacén')
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.warehouse.publicId}/zones`, { headers, data: { code: 'PCK', name: 'Picking', zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.warehouse.publicId}/bins`, { headers, data: { zoneId: zone.id, code: 'P-01' } }), 'posición')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `IV${sfx}`.slice(0, 30), name: `Tirillas Prodigy ${sfx}`, purchaseCost: 2, salePrice: 5.5 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.warehouse.publicId, binId: bin.id, quantity: 200, reason: 'FOUND', notes: 'recorrido informe' } }), 'existencia')

  // tres visitas sin rastreo; el pedido de Metrópolis se liga solo a su visita; el de Farma Expresso es por teléfono (sin visita)
  const vm = await ok<{ publicId: string }>(request.post(`${SF}/visits`, { headers: sh, data: { clientId: metro.publicId, arrivedAtUtc: ago(150), leftAtUtc: ago(115) } }), 'visita Metrópolis')
  const vk = await ok<{ publicId: string }>(request.post(`${SF}/visits`, { headers: sh, data: { clientId: kirie.publicId, arrivedAtUtc: ago(100), leftAtUtc: ago(85) } }), 'visita Kirie')
  const vi = await ok<{ publicId: string }>(request.post(`${SF}/visits`, { headers: sh, data: { clientId: isla.publicId, arrivedAtUtc: ago(60), leftAtUtc: ago(35) } }), 'visita Isla Verde')
  const order = await ok<{ publicId: string; number: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers: sh, data: { warehousePublicId: wh.warehouse.publicId, clientPublicId: metro.publicId, lines: [{ productPublicId: prod.product.publicId, quantity: 40 }] } }), 'orden')
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${order.publicId}/request`, { headers: sh }), 'solicitar la orden')
  const phone = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers: sh, data: { warehousePublicId: wh.warehouse.publicId, clientPublicId: expresso.publicId, orderMedium: 'PHONE', lines: [{ productPublicId: prod.product.publicId, quantity: 12 }] } }), 'orden por teléfono')
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${phone.publicId}/request`, { headers: sh }), 'solicitar la orden por teléfono')

  // el catálogo y los formularios (lo que tocará el vendedor en el móvil)
  const cat = await ok<Catalog>(request.get(`${VR}/catalog`, { headers: sh }), 'catálogo')
  const catId = (code: string) => cat.inventoryCategories.find((c) => c.code === code)!.publicId
  const brand = (name: string) => cat.competitorBrands.find((b) => b.name === name)!.publicId
  const ctx = await ok<{ form: { actions: string[]; saved: boolean }; hasLinkedOrder: boolean; town: string }>(request.get(`${VR}/visits/${vm.publicId}`, { headers: sh }), 'formulario Metrópolis')
  expect([ctx.form.saved, ctx.form.actions, ctx.hasLinkedOrder, ctx.town]).toEqual([false, ['ORDER'], true, 'Carolina'])
  await ok(request.put(`${VR}/visits/${vm.publicId}`, { headers: sh, data: {
    actions: ['ORDER', 'OFFER', 'COLLECTION'], contactRole: 'PHARMACY_COUNTER', contactName: 'Edamirie Rodríguez', collectionAmount: 150,
    inventory: [{ categoryId: catId('M'), quantity: 6 }, { categoryId: catId('T'), quantity: 5 }],
    competitors: [{ place: 'FLOOR', brandId: brand('QC') }, { place: 'FLOOR', brandId: brand('Leader') }, { place: 'FLOOR', brandId: brand('Cardinal Health') }],
    note: 'Hablé con la licenciada: orden de tirillas y oferta MedPride.' } }), 'formulario Metrópolis')
  await ok(request.put(`${VR}/visits/${vk.publicId}`, { headers: sh, data: {
    actions: ['FOLLOWUP', 'INFO_SENT'], contactRole: 'NOBODY', noOrderReason: 'HAS_STOCK', followUpDate: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10),
    inventory: [{ categoryId: catId('M'), quantity: 4 }, { categoryId: catId('T'), quantity: 25 }], competitors: [{ place: 'PHARMACY_COUNTER', otherName: 'Global' }],
    note: 'La compradora no estaba: le envié la oferta por mensaje.' } }), 'formulario Kirie')
  // a medias: falta con quién habló y la razón
  await ok(request.put(`${VR}/visits/${vi.publicId}`, { headers: sh, data: { actions: ['OFFER'] } }), 'formulario Isla Verde a medias')
  const pending = await request.post(`${VR}/submit`, { headers: sh, data: {} })
  expect(pending.status()).toBe(400)
  const problem = (await pending.json()) as { errors?: Record<string, string[]> }
  expect(problem.errors?.pending?.[0]).toBe(`Quedan visitas por completar (1): ${isla.name}.`)
  expect(problem.errors?.visits).toEqual([vi.publicId])
  await ok(request.put(`${VR}/visits/${vi.publicId}`, { headers: sh, data: { actions: ['OFFER'], contactRole: 'BUYER', contactName: 'Salomé', noOrderReason: 'EVALUATING',
    inventory: [{ categoryId: catId('M'), quantity: 3 }, { categoryId: catId('T'), quantity: 12 }, { categoryId: catId('LD'), quantity: 2 }], note: 'Evaluará la oferta con la dueña.' } }), 'formulario Isla Verde')
  const sub = await ok<{ status: string; date: string; summary: { visitCount: number; orderCount: number; ordersWithoutVisit: number; collections: number } }>(
    request.post(`${VR}/submit`, { headers: sh, data: { conclusion: 'Ajustar la ruta del viernes por la reunión.' } }), 'someter')
  expect([sub.status, sub.summary.visitCount, sub.summary.orderCount, sub.summary.ordersWithoutVisit, sub.summary.collections]).toEqual(['SUBMITTED', 3, 2, 1, 1])
  // sometido: solo lectura
  const locked = await request.put(`${VR}/visits/${vi.publicId}`, { headers: sh, data: { actions: ['OFFER'] } })
  expect(locked.status()).toBe(409)
  expect(JSON.stringify(await locked.json())).toContain('El informe de este día ya se sometió: pide al supervisor que lo reabra para cambiarlo.')
  // la vendedora no ve la lista del supervisor
  expect((await request.get(`${API_URL}/api/v1/sales-analysis/visit-reports`, { headers: sh })).status()).toBe(403)
  return { seller, sellerId: user.user.id, date: sub.date, orderNumber: order.number, metro: metro.name, kirie: kirie.name, isla: isla.name }
}

test.beforeAll(async ({ request }, info) => {
  // las visitas tienen que caer en el día de HOY de la compañía (el pedido se liga a la visita del mismo día): el reloj de la siembra las
  // acomoda en lo que va del día, a cualquier hora (antes este recorrido no corría hasta las 3:00 a. m.)
  info.setTimeout(300_000 + VISIT_CLOCK_MAX_WAIT_MS)
  ;({ ago } = await todayVisitClock(150))
  seed = await seedReport(request, info.project.name.startsWith('movil') ? 'M' : 'E')
})

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(([l, th]) => { localStorage.setItem('teikem.lang', l); localStorage.setItem('teikem.theme', th) }, [lang, theme] as const)
}

async function expectNoHorizontalScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
}

const LOOKS = [['es', 'light'], ['es', 'dark'], ['en', 'light'], ['en', 'dark']] as const
const file = (tag: string, lang: string, theme: string) => `${IMG_DIR}${tag}-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}.png`

test('Informes de visitas: la lista con el estado y el detalle con las tres secciones de la plantilla', async ({ page, isMobile }) => {
  mkdirSync(IMG_DIR, { recursive: true })
  await login(page)
  await setLook(page, 'es', 'light')
  await page.goto('/analytics/sales?tab=visits')
  await expect(page.getByRole('tab', { name: 'Informes de visitas' })).toHaveAttribute('aria-selected', 'true')
  await page.getByPlaceholder('Buscar por vendedor, ruta o fecha').fill(seed.seller)
  const item = isMobile ? page.locator('.vrp .dt-card', { hasText: seed.seller }) : page.getByRole('table', { name: 'Informes de visitas' }).getByRole('row').filter({ hasText: seed.seller })
  await expect(item).toHaveCount(1, { timeout: 30_000 })
  await expect(item).toContainText('Sometido')
  if (!isMobile) expect((await item.boundingBox())!.height, 'alto de la fila de la lista').toBeLessThanOrEqual(64)
  await expectNoHorizontalScroll(page)
  const size = page.viewportSize()!
  const listTag = isMobile ? 'vrd-lista-movil' : 'vrd-lista'
  for (const [lang, theme] of LOOKS) {
    await setLook(page, lang, theme)
    await page.goto('/analytics/sales?tab=visits')
    await expect(page.locator('.vrp .kit-panel').first()).toBeVisible({ timeout: 30_000 })
    await page.waitForLoadState('networkidle')
    await expectNoHorizontalScroll(page)
    // en el celular solo el principio de la lista (los filtros, las tarjetas de totales y los primeros informes)
    const listShot = isMobile ? page.locator('.vrp .kit-panel').first() : page.locator('.vrp')
    await page.setViewportSize({ width: size.width, height: isMobile ? 2600 : 900 })
    await listShot.screenshot({ path: file(listTag, lang, theme), animations: 'disabled', caret: 'hide' })
    await page.setViewportSize(size)
  }

  // el detalle (las tres secciones de la plantilla)
  await setLook(page, 'es', 'light')
  await page.goto(`/analytics/sales?tab=visits&seller=${seed.sellerId}&day=${seed.date}`)
  const detail = page.locator('.vrp-detail')
  await expect(detail).toContainText('1. Resumen del día', { timeout: 30_000 })
  await expect(detail).toContainText('2. Órdenes del día')
  await expect(detail).toContainText('3. Visitas y seguimiento')
  await expect(detail).toContainText(seed.orderNumber)
  await expect(detail).toContainText('M6, T5')
  await expect(detail).toContainText('Edamirie Rodríguez · Recetario')
  await expect(detail).toContainText('Tiene inventario')
  await expect(detail).toContainText('Llamada telefónica')
  await expect(detail).toContainText('Medida')
  await expect(detail).toContainText('Ajustar la ruta del viernes por la reunión.')
  if (!isMobile) {
    const row = page.getByRole('table', { name: '3. Visitas y seguimiento' }).getByRole('row').filter({ hasText: seed.kirie })
    await expect(row).toContainText('M4, T25')
    // la nota trae debajo las gestiones, la competencia y el seguimiento (hasta 5 renglones cortos)
    expect((await row.boundingBox())!.height, 'alto de la fila de una visita').toBeLessThanOrEqual(130)
  }
  await page.getByRole('button', { name: '12 meses' }).click()
  await expect(page).toHaveURL(/months=12/)
  await expectNoHorizontalScroll(page)
  const detailTag = isMobile ? 'vrd-detalle-movil' : 'vrd-detalle'
  for (const [lang, theme] of LOOKS) {
    await setLook(page, lang, theme)
    await page.goto(`/analytics/sales?tab=visits&seller=${seed.sellerId}&day=${seed.date}`)
    await expect(page.locator('.vrp-detail')).toContainText(seed.isla, { timeout: 30_000 })
    await page.waitForLoadState('networkidle')
    await expectNoHorizontalScroll(page)
    // la ventana tan alta como el detalle: la captura sale entera y sin franjas en blanco
    const tall = Math.ceil((await page.locator('.vrp-detail').boundingBox())!.height) + 200
    await page.setViewportSize({ width: size.width, height: Math.min(tall, 9000) })
    await page.locator('.vrp-detail').screenshot({ path: file(detailTag, lang, theme), animations: 'disabled', caret: 'hide' })
    await page.setViewportSize(size)
  }
  await setLook(page, 'es', 'light')
})

test('Informes de visitas: el supervisor reabre con motivo y vuelve a borrador', async ({ page }) => {
  await login(page)
  await setLook(page, 'es', 'light')
  await page.goto(`/analytics/sales?tab=visits&seller=${seed.sellerId}&day=${seed.date}`)
  await page.getByRole('button', { name: 'Reabrir', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Reabrir el informe' }).click()
  await expect(dialog).toContainText('Escribe el motivo para reabrir el informe.')
  await dialog.getByLabel('Motivo').fill('Falta la nota de la Farmacia Kirie')
  await dialog.getByRole('button', { name: 'Reabrir el informe' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.vrp-detail')).toContainText('Falta la nota de la Farmacia Kirie', { timeout: 15_000 })
  await expect(page.locator('.vrp-detail .vrp-facts')).toContainText('Borrador')
  await expectNoHorizontalScroll(page)
})
