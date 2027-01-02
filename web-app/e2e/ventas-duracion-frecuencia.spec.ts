// 2026-12-15 (requerimientos 12 y 14 de docs/ventas-y-rutas-plan-2026-12-15.md) — duración de la visita (medida, estimada o ajustada a mano), pedido ligado a
// la visita y frecuencia de compra del cliente, contra el API REAL de pruebas (SIN correo: scripts/api-para-pruebas.ps1, Brevo__ApiKey vacía; nunca el API del
// dueño). Los datos se llenan POR EL API como lo haría la app móvil: una vendedora con sales.fieldtrack registra tres visitas «sin rastreo» (Alfa con salida, Beta
// con salida, Gama todavía abierta), pide una orden para Alfa (se liga sola a su visita) y corrige las horas de Beta (queda «Ajustada a mano»). Después recorre
// Análisis de ventas › Ruta del vendedor (duración con su origen, pedidos de la visita, visitas con y sin venta), la pestaña «Frecuencia de compra» (3/6/12
// meses) y el panel de la ficha del cliente, en escritorio y móvil (360 px, sin scroll horizontal), claro/oscuro y es/en.
// Capturas: docs/manual/frontend/img/vr-*.png. Correr: API_URL=http://localhost:5077 WEB_URL=http://localhost:3000 npx playwright test ventas-duracion-frecuencia --trace off --workers=2
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok, todayVisitClock, VISIT_CLOCK_MAX_WAIT_MS } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(300_000)
test.describe.configure({ mode: 'serial' })

const SA = `${API_URL}/api/v1/sales-analysis`
const SF = `${API_URL}/api/v1/sales-field`
const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }

interface Seed {
  seller: string
  sellerId: number
  sellerHeaders: Record<string, string>
  sessionId: string
  orderNumber: string
  alfa: { name: string; publicId: string }
  beta: string
  gama: string
}
let seed: Seed

// reloj de las visitas sembradas: siempre dentro del día de hoy de la compañía (ver todayVisitClock); lo pone beforeAll
let min: (m: number) => number = (m) => m
let ago: (m: number) => string = (m) => new Date(Date.now() - m * 60_000).toISOString()

/** Una base nueva pide aceptar la política y los términos antes de cualquier acción (cada usuario, una vez). */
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

async function seedVisits(request: APIRequestContext, variant: 'E' | 'M'): Promise<Seed> {
  const headers = await apiHeaders(request)
  const sfx = `${variant}${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  const ptok = await platformToken(request, me.tenantId)
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), 'encender SALES_ORDERS')

  const role = `Campo VR ${sfx}`
  await ok(request.post(`${API_URL}/api/v1/roles`, { headers, data: { name: role, permissions: ['sales.view', 'sales.create', 'sales.fieldtrack'] } }), 'rol de campo')
  const seller = variant === 'E' ? `Marilyn Ortiz ${sfx}` : `Santa Vélez ${sfx}`
  const email = `visitas.${sfx.toLowerCase()}@teikem.local`
  const user = await ok<{ user: { id: number } }>(request.post(`${API_URL}/api/v1/users`, { headers, data: { email, fullName: seller, password: ADMIN.password, roles: [role] } }), 'vendedora')
  const sLogin = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), 'login de la vendedora')
  const sh = { Authorization: `Bearer ${sLogin.tokens.accessToken}` }
  await acceptLegal(request, sh)

  const mk = async (name: string) => ok<{ id: number; publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: `${name} ${sfx}`, contract: { startDate: '2026-01-01' } } }), `cliente ${name}`)
  const alfa = await mk('Farmacia Alfa')
  const beta = await mk('Farmacia Beta')
  const gama = await mk('Farmacia Gama')
  const wh = await ok<{ warehouse: { publicId: string } }>(request.post(`${API_URL}/api/v1/warehouses`, { headers, data: { code: `VR${sfx}`.slice(0, 20), name: `Visitas ${sfx}` } }), 'almacén')
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.warehouse.publicId}/zones`, { headers, data: { code: 'PCK', name: 'Picking', zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.warehouse.publicId}/bins`, { headers, data: { zoneId: zone.id, code: 'P-01' } }), 'posición')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `VR${sfx}`.slice(0, 30), name: `Tirillas ${sfx}`, purchaseCost: 2, salePrice: 9.5 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.warehouse.publicId, binId: bin.id, quantity: 50, reason: 'FOUND', notes: 'recorrido VR' } }), 'existencia')

  // tres visitas sin rastreo (sin GPS): Alfa y Beta con salida, Gama sigue abierta
  const va = await ok<{ publicId: string; durationMinutes: number; durationSource: string }>(request.post(`${SF}/visits`, { headers: sh, data: { clientId: alfa.publicId, arrivedAtUtc: ago(120), leftAtUtc: ago(95), note: 'Tomé orden' } }), 'visita Alfa')
  expect([va.durationMinutes, va.durationSource]).toEqual([min(120) - min(95), 'MEASURED'])   // 25 min con el día avanzado
  const vb = await ok<{ publicId: string }>(request.post(`${SF}/visits`, { headers: sh, data: { clientId: beta.publicId, arrivedAtUtc: ago(80), leftAtUtc: ago(60) } }), 'visita Beta')
  await ok(request.post(`${SF}/visits`, { headers: sh, data: { clientId: gama.publicId, arrivedAtUtc: ago(30) } }), 'visita Gama')

  // la orden de Alfa se liga sola a su visita al solicitarla
  const order = await ok<{ publicId: string; number: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers: sh, data: { warehousePublicId: wh.warehouse.publicId, clientPublicId: alfa.publicId, lines: [{ productPublicId: prod.product.publicId, quantity: 6 }] } }), 'orden')
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${order.publicId}/request`, { headers: sh }), 'solicitar la orden')

  // corregir las horas de Beta: queda «Ajustada a mano» (40 min); una salida antes de la llegada da 400 con el mensaje exacto
  const bad = await request.patch(`${SF}/visits/${vb.publicId}`, { headers: sh, data: { arrivedAtUtc: ago(85), leftAtUtc: ago(90) } })
  expect(bad.status()).toBe(400)
  expect(JSON.stringify(await bad.json())).toContain('La hora de salida no puede ser anterior a la llegada.')
  const edited = await ok<{ durationMinutes: number; durationSource: string; timesEdited: boolean }>(request.patch(`${SF}/visits/${vb.publicId}`, { headers: sh, data: { arrivedAtUtc: ago(85), leftAtUtc: ago(45) } }), 'corregir Beta')
  expect([edited.durationMinutes, edited.durationSource, edited.timesEdited]).toEqual([min(85) - min(45), 'MANUAL', true])   // 40 min con el día avanzado

  // las visitas del día con duración y frecuencia (lo que usa el informe diario)
  const day = await ok<{ visits: { visit: { clientName: string; orderCount: number; orderNumbers: string[] }; frequency: { orderCount: number } | null }[]; totals: { visitsWithOrder: number; visitsWithoutOrder: number } }>(
    request.get(`${SF}/day-visits?months=3`, { headers: sh }),
    'mis visitas del día',
  )
  const a = day.visits.find((v) => v.visit.clientName === `Farmacia Alfa ${sfx}`)!
  expect([a.visit.orderCount, a.visit.orderNumbers, a.frequency?.orderCount]).toEqual([1, [order.number], 1])
  expect([day.totals.visitsWithOrder, day.totals.visitsWithoutOrder]).toEqual([1, 2])
  const freq = await ok<{ orderCount: number; enoughData: boolean; daysSinceLast: number }>(request.get(`${API_URL}/api/v1/clients/${alfa.publicId}/purchase-frequency?months=6`, { headers: sh }), 'frecuencia de Alfa')
  expect([freq.orderCount, freq.enoughData, freq.daysSinceLast]).toEqual([1, false, 0])
  expect((await request.get(`${API_URL}/api/v1/clients/${alfa.publicId}/purchase-frequency?months=5`, { headers: sh })).status()).toBe(400)

  const sessions = await ok<{ rows: { sessionPublicId: string; userId: number }[] }>(request.get(`${SA}/field/days?userId=${user.user.id}`, { headers }), 'jornadas')
  return {
    seller, sellerId: user.user.id, sellerHeaders: sh, sessionId: sessions.rows[0].sessionPublicId, orderNumber: order.number,
    alfa: { name: `Farmacia Alfa ${sfx}`, publicId: alfa.publicId }, beta: `Farmacia Beta ${sfx}`, gama: `Farmacia Gama ${sfx}`,
  }
}

test.beforeAll(async ({ request }, info) => {
  // las visitas tienen que caer en el día de HOY de la compañía (el pedido se liga a la visita del mismo día): el reloj de la siembra las
  // acomoda en lo que va del día, a cualquier hora (antes este recorrido no corría hasta las 3:00 a. m.)
  info.setTimeout(300_000 + VISIT_CLOCK_MAX_WAIT_MS)
  ;({ min, ago } = await todayVisitClock(120))
  seed = await seedVisits(request, info.project.name.startsWith('movil') ? 'M' : 'E')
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

test('Ruta del vendedor: duración con su origen, pedidos de la visita y visitas con y sin venta', async ({ page, isMobile }) => {
  mkdirSync(IMG_DIR, { recursive: true })
  const tag = isMobile ? 'vr-duracion-movil' : 'vr-duracion'
  await login(page)
  await setLook(page, 'es', 'light')
  await page.goto(`/analytics/sales?tab=field&session=${seed.sessionId}`)
  const detail = page.locator('.frt-detail')
  await expect(detail).toContainText(seed.alfa.name, { timeout: 30_000 })
  await expect(detail).toContainText('Ajustada a mano')
  await expect(detail).toContainText('Medida')
  await expect(detail).toContainText(seed.orderNumber)
  await expect(detail).toContainText('1 con venta · 2 sin venta')
  if (!isMobile) {
    const beta = page.getByRole('table', { name: 'Visitas de la jornada' }).getByRole('row').filter({ hasText: seed.beta })
    await expect(beta).toContainText(`${min(85) - min(45)} min`)
    expect((await beta.boundingBox())!.height, 'alto de la fila de la visita').toBeLessThanOrEqual(90)
  }
  await expectNoHorizontalScroll(page)
  const size = page.viewportSize()!
  for (const [lang, theme] of LOOKS) {
    await setLook(page, lang, theme)
    await page.goto(`/analytics/sales?tab=field&session=${seed.sessionId}`)
    await expect(page.locator('.frt-detail')).toContainText(seed.beta, { timeout: 30_000 })
    await page.waitForLoadState('networkidle')
    await expectNoHorizontalScroll(page)
    // la ventana alta: la captura del elemento sale entera (en móvil las visitas son tarjetas)
    await page.setViewportSize({ width: size.width, height: isMobile ? 4200 : 1400 })
    await page.locator('.frt-detail').screenshot({ path: file(tag, lang, theme), animations: 'disabled', caret: 'hide' })
    await page.setViewportSize(size)
  }
  await page.setViewportSize(size)
  await setLook(page, 'es', 'light')
})

test('Frecuencia de compra: pestaña de Análisis de ventas (3/6/12 meses) y panel de la ficha del cliente', async ({ page, isMobile }) => {
  const tag = isMobile ? 'vr-frecuencia-movil' : 'vr-frecuencia'
  await login(page)
  await setLook(page, 'es', 'light')
  await page.goto('/analytics/sales?tab=frequency')
  await expect(page.getByRole('tab', { name: 'Frecuencia de compra' })).toHaveAttribute('aria-selected', 'true')
  await page.getByPlaceholder('Buscar cliente por código o nombre').fill(seed.alfa.name)
  const item = isMobile ? page.locator('.pf-tab .dt-card', { hasText: seed.alfa.name }) : page.getByRole('table', { name: 'Frecuencia de compra' }).getByRole('row').filter({ hasText: seed.alfa.name })
  await expect(item).toHaveCount(1, { timeout: 30_000 })
  await expect(item).toContainText('Sin datos suficientes')
  await expect(item).toContainText('Hoy')
  if (!isMobile) expect((await item.boundingBox())!.height, 'alto de la fila').toBeLessThanOrEqual(80)
  await page.getByRole('button', { name: '12 meses' }).click()
  await expect(page).toHaveURL(/months=12/)
  await expect(page.getByRole('button', { name: '12 meses' })).toHaveAttribute('aria-pressed', 'true')
  await expectNoHorizontalScroll(page)
  const size = page.viewportSize()!
  for (const [lang, theme] of LOOKS) {
    await setLook(page, lang, theme)
    await page.goto('/analytics/sales?tab=frequency&months=6')
    await expect(page.locator('.pf-tab .kit-panel')).toBeVisible({ timeout: 30_000 })
    await page.waitForLoadState('networkidle')
    await expectNoHorizontalScroll(page)
    await page.setViewportSize({ width: size.width, height: isMobile ? 3600 : 1200 })
    await page.locator('.pf-tab').screenshot({ path: file(tag, lang, theme), animations: 'disabled', caret: 'hide' })
    await page.setViewportSize(size)
  }

  // el panel informativo de la ficha del cliente
  await setLook(page, 'es', 'light')
  await page.goto(`/catalog/clients?client=${seed.alfa.publicId}`)
  const panel = page.locator('.kit-panel').filter({ has: page.getByRole('heading', { name: 'Frecuencia de compra', exact: true }) })
  await expect(panel).toBeVisible({ timeout: 30_000 })
  const fold = panel.locator('.kit-fold')
  if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.click()
  await expect(panel.getByTestId('pf-facts')).toContainText('Sin datos suficientes')
  await panel.getByRole('button', { name: '3 meses' }).click()
  await expect(panel.getByRole('button', { name: '3 meses' })).toHaveAttribute('aria-pressed', 'true')
  await expectNoHorizontalScroll(page)
  for (const [lang, theme] of LOOKS) {
    await setLook(page, lang, theme)
    await page.goto(`/catalog/clients?client=${seed.alfa.publicId}`)
    const title = lang === 'es' ? 'Frecuencia de compra' : 'Purchase frequency'
    const p = page.locator('.kit-panel').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    await expect(p.getByTestId('pf-facts')).toBeVisible({ timeout: 30_000 })
    await p.scrollIntoViewIfNeeded()
    await p.screenshot({ path: file(`${tag}-ficha`, lang, theme), animations: 'disabled', caret: 'hide' })
  }
  await setLook(page, 'es', 'light')
})
