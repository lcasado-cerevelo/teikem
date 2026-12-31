// Lote 263 (web) — Despacho por orden: modo de despacho, hora de corte del nivel, zona forzada del cliente y zona/día de la orden de venta, contra el API REAL de
// pruebas (SIN correo: Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false; nunca el API del dueño).
// Preparación por el API: enciende SALES_ORDERS (plataforma), CATALOG y LTL_GROUND; un producto con existencia en ALM-01; dos niveles propios (ISLA… sin corte todavía
// y METRO… sin corte), dos zonas con un código postal cada una (Isla y Metro) y dos clientes inventados con su consignatario en el código postal de Isla.
// Recorre en pantalla: Ajustes → Operación → «Modo de despacho» (Por orden y de vuelta a Por lotes); Flota → Zonas → Niveles: «Hora de corte» del nivel Isla (un
// par de minutos antes de ahora, para que la orden entre después del corte) y la columna «Corte»; la ficha del cliente B con «Zona de despacho forzada» = la zona
// de Metro. Por el API se crean y solicitan tres órdenes (A a Isla, B forzada a Metro, C de recogida) y se comprueba en pantalla: la columna «Zona y día» («Sale
// {fecha}» + «Entró después del corte» en A, «Sale hoy» en B y C), los filtros «Nivel de zona» y «Zona de despacho» (con «Sin zona»), la ficha de A (Isla con su
// corte) y la de B («Forzada por el cliente»), «Recalcular zonas» con el resultado de las órdenes de venta y, con la exigencia de documento simulada en el
// navegador (no se cambia el ajuste de la compañía para no estorbar a otros recorridos), el aviso de la recolección libre con el texto exacto del 409.
// Escritorio y móvil (360 px, sin scroll horizontal); claro/oscuro y es/en (con MANUAL_LANG=en y MANUAL_IMG_DIR=docs/manual/en/frontend/img/ las capturas salen en inglés).
// Capturas: docs/manual/frontend/img/l263-web-*.png (escritorio) y l263-web-movil-*.png (móvil).
// Correr: API_URL=http://localhost:5273 WEB_URL=http://localhost:5283 npx playwright test lote263-zonas-corte-modo --project escritorio --project movil --workers 1 --trace off
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { showMostRows } from './listHelpers'
import { manualLang, manualTarget } from './manualLang'
import { ADMIN, API_URL, IMG_DIR, apiHeaders, freshLetters, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(420_000)

const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }
const COLLECT_MSG = 'La compañía exige despachar contra una orden de venta. Despache desde la orden; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.'

interface Seed {
  sfx: string
  warehouse: string
  product: string
  isla: { id: number; code: string; name: string }
  metro: { id: number; code: string; name: string }
  zIsla: { id: number; code: string; name: string }
  zMetro: { id: number; code: string; name: string }
  clientA: { publicId: string; name: string; consignee: string }
  clientB: { publicId: string; name: string; consignee: string }
}

// ------------------------------------------------------------------ preparación (API)

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }), 'reautenticación de la plataforma')
  return re.accessToken
}

async function createSeed(request: APIRequestContext, tag: string): Promise<Seed> {
  const headers = await apiHeaders(request)
  // sufijo nuevo en cada siembra y con la marca del lote: el Lote 264 siembra niveles, zonas y clientes con el mismo patrón y, corriendo seguido en el mismo worker, chocaba (409)
  const sfx = `${tag}C${freshLetters()}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  const ptok = await platformToken(request, me.tenantId)
  for (const key of ['SALES_ORDERS', 'CATALOG', 'LTL_GROUND']) await ok(request.put(`${API_URL}/api/v1/modules/${key}`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), `encender ${key}`)

  // producto con existencia en el almacén principal (posición propia)
  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `Z${sfx}`.slice(0, 10), name: `Corte ${sfx}`, zoneType: 'PICKING' } }), 'zona del almacén')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `ZC-${sfx}` } }), 'posición')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `L263${sfx}`, name: `Cajas de guantes ${sfx}`, brand: `CORTE${sfx}`, trackingType: 'NONE', purchaseCost: 3, salePrice: 9.5 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 500, reason: 'FOUND', notes: 'recorrido L263' } }), 'existencia')

  // niveles propios (el corte de Isla se pone en pantalla) y una zona con su código postal en cada uno
  const zipIsla = `9${String(Date.now()).slice(-4)}`
  const zipMetro = `8${String(Date.now()).slice(-4)}`
  const isla = await ok<{ id: number; code: string; name: string }>(request.post(`${API_URL}/api/v1/zone-groups`, { headers, data: { code: `ISLA${sfx}`, name: `Isla ${sfx}`, sortOrder: 2 } }), 'nivel isla')
  const metro = await ok<{ id: number; code: string; name: string }>(request.post(`${API_URL}/api/v1/zone-groups`, { headers, data: { code: `METRO${sfx}`, name: `Metro ${sfx}`, sortOrder: 1 } }), 'nivel metro')
  const zIsla = await ok<{ id: number; code: string; name: string }>(request.post(`${API_URL}/api/v1/dispatch-zones`, { headers, data: { code: `ZS${sfx}`, name: `Sur ${sfx}`, zoneGroupId: isla.id } }), 'zona isla')
  const zMetro = await ok<{ id: number; code: string; name: string }>(request.post(`${API_URL}/api/v1/dispatch-zones`, { headers, data: { code: `ZJ${sfx}`, name: `San Juan ${sfx}`, zoneGroupId: metro.id } }), 'zona metro')
  await ok(request.post(`${API_URL}/api/v1/dispatch-zones/${zIsla.id}/members`, { headers, data: { matchType: 'POSTAL_CODE', matchValue: zipIsla } }), 'zip isla')
  await ok(request.post(`${API_URL}/api/v1/dispatch-zones/${zMetro.id}/members`, { headers, data: { matchType: 'POSTAL_CODE', matchValue: zipMetro } }), 'zip metro')

  // dos clientes inventados con su consignatario en el código postal de Isla
  const mkClient = async (name: string) => {
    const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name, creditLimit: 9000, contract: { startDate: '2026-01-01' } } }), name)
    const loc = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/locations`, { headers, data: { clientPublicId: c.publicId, name: `Almacén ${name}`, locationType: 'DELIVERY', line1: 'Carr. 2 km 5', city: 'Ponce', postalCode: zipIsla, country: 'PR' } }), `consignatario ${name}`)
    return { publicId: c.publicId, name, consignee: loc.publicId }
  }
  const clientA = await mkClient(`Colmado La Isla ${sfx}`)
  const clientB = await mkClient(`Farmacia Ruta Fija ${sfx}`)
  return { sfx, warehouse: wh.publicId, product: prod.product.publicId, isla, metro, zIsla, zMetro, clientA, clientB }
}

/** Crea y solicita una orden de venta; devuelve la ficha ya solicitada. */
async function requestedOrder(request: APIRequestContext, headers: Record<string, string>, seed: Seed, client: { publicId: string; consignee: string }, pickup = false) {
  const draft = await ok<{ publicId: string; number: string }>(
    request.post(`${API_URL}/api/v1/sales-orders`, {
      headers,
      data: { warehousePublicId: seed.warehouse, clientPublicId: client.publicId, ...(pickup ? { deliveryMode: 'PICKUP' } : { consigneePublicId: client.consignee, deliveryMode: 'DELIVERY' }), lines: [{ productPublicId: seed.product, quantity: 2 }] },
    }),
    'borrador',
  )
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/request`, { headers, data: {} }), 'solicitar')
  return ok<{ publicId: string; number: string; dispatchZoneCode: string | null; zoneGroupCode: string | null; dispatchZoneForced: boolean; dispatchDate: string | null; dispatchDay: string | null; afterCutoff: boolean }>(
    request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }),
    'ficha',
  )
}

/** Hora de corte para que lo que se solicite ahora ya haya pasado el corte: dos minutos antes de ahora en Puerto Rico (00:00 como mínimo). */
function cutoffBeforeNow(): string {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Puerto_Rico', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number)
  const total = Math.max(0, h * 60 + m - 2)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** El modo de despacho de la compañía por el API (el recorrido lo deja siempre en BATCH, el valor de siempre). */
async function setDispatchMode(request: APIRequestContext, mode: 'BATCH' | 'ORDER') {
  const headers = await apiHeaders(request)
  await ok(request.put(`${API_URL}/api/v1/tenant/settings`, { headers, data: { salesDispatchMode: mode } }), `modo ${mode}`)
}

/**
 * «Guardar cambios» del panel del modo: devuelve el modo que el API contestó que quedó guardado (respuesta del PUT /tenant/settings que manda la pantalla). Se mira la respuesta
 * de ESE guardado y no una lectura posterior del ajuste: el modo es de toda la compañía y otro recorrido (o este mismo en el otro proyecto) puede cambiarlo entre
 * el guardado y la lectura.
 */
async function saveMode(page: Page, modePanel: Locator): Promise<string> {
  const put = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname.endsWith('/api/v1/tenant/settings'))
  await modePanel.getByRole('button', { name: 'Guardar cambios' }).click()
  const res = await put
  expect(res.ok(), `guardar el modo de despacho: ${res.status()}`).toBeTruthy()
  return ((await res.json()) as { salesDispatchMode?: string }).salesDispatchMode ?? ''
}

test.afterEach(async ({ request }) => {
  await setDispatchMode(request, 'BATCH')
})

// ------------------------------------------------------------------ ayudas de pantalla

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(
    ([l, th]) => {
      localStorage.setItem('teikem.lang', l)
      localStorage.setItem('teikem.theme', th)
    },
    [lang, theme] as const,
  )
}

/** Nada se sale del ancho de la ventana (los contenedores con desplazamiento propio se miden ellos mismos). */
async function expectNoHorizontalScroll(page: Page, scope = '.stage *, .bar *, .scrim *') {
  const { scrollWidth, innerWidth, offenders } = await page.evaluate((sel) => {
    const vw = document.documentElement.clientWidth
    const out: string[] = []
    document.querySelectorAll(sel).forEach((el) => {
      if (el.parentElement?.closest('.seg, svg, .sr-only, .dt-scroll, .tabs')) return
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || style.display === 'none') return
      if (el.matches('.sw input, .sr-only')) return
      const r = el.getBoundingClientRect()
      if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) out.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')} [${Math.round(r.left)}, ${Math.round(r.right)}]`)
    })
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, offenders: out.slice(0, 10) }
  }, scope)
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
  expect(offenders).toEqual([])
}

/** Captura de un elemento (ventana alta para que quepa). Con MANUAL_LANG=en la foto sale en inglés (manualLang). */
async function snap(page: Page, name: string, target: Locator, tall = 1400) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.mouse.move(0, 0)
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  const size = page.viewportSize()!
  const file = `${IMG_DIR}${name}.png`
  await page.setViewportSize({ width: size.width, height: tall })
  await target.scrollIntoViewIfNeeded()
  const t = await manualTarget(target)
  await manualLang(page, 'en', file)
  await t.screenshot({ path: file, animations: 'disabled', caret: 'hide' })
  await manualLang(page, 'es')
  await page.setViewportSize(size)
}

/** Fila de la tabla (escritorio) o tarjeta (móvil) que contiene el texto. */
const rowOf = (page: Page, text: string) => page.locator('tr, .dt-cards > li').filter({ hasText: text })

async function openLevels(page: Page) {
  await page.goto('/catalog/fleet?tab=zones')
  await expect(page.getByRole('heading', { name: 'Niveles de zona' })).toBeVisible({ timeout: 30_000 })
  const panel = page.locator('section.panel', { has: page.getByRole('heading', { name: 'Niveles de zona' }) })
  // la base es compartida y cada corrida deja niveles: con más de 25 el de este recorrido cae en la segunda página (la lista va por orden y código)
  await showMostRows(page, panel)
  return panel
}

/** Abre una acción de la fila (en móvil van en el menú «⋯» de la tarjeta). */
async function rowAction(page: Page, row: Locator, name: string) {
  const direct = row.getByRole('button', { name, exact: true })
  if (await direct.isVisible().catch(() => false)) return direct.click()
  await row.getByRole('button', { name: /Más acciones|Acciones/ }).first().click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

// ------------------------------------------------------------------ recorrido

test('Lote 263 (web): modo de despacho, hora de corte del nivel, zona forzada y zona/día de la orden de venta con sus filtros', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l263-web-movil' : 'l263-web'
  const seed = await createSeed(request, isMobile ? 'M' : 'D')
  const headers = await apiHeaders(request)
  await login(page)
  await setLook(page, 'es', 'light')

  // ---- 1. Ajustes → Operación → «Modo de despacho»: Por orden y de vuelta a Por lotes (el valor de siempre; el afterEach lo deja así aunque algo falle)
  await setDispatchMode(request, 'BATCH')
  await page.goto('/system/settings?tab=ops')
  const modePanel = page.locator('section.szn-mode-panel')
  await expect(modePanel).toBeVisible({ timeout: 30_000 })
  const modeSelect = modePanel.getByLabel('Modo de despacho')
  await expect(modeSelect).toHaveValue('BATCH')
  await modeSelect.selectOption('ORDER')
  await expect(modePanel.getByText(/El almacén trabaja cada orden por separado/)).toBeVisible()
  expect(await saveMode(page, modePanel)).toBe('ORDER')
  // … y de vuelta enseguida: el modo es de TODA la compañía y, mientras está «Por orden», la pestaña Recolecciones de cualquier otro recorrido que corra a la vez
  // pasa a ser el tablero de despacho (le pasó a este mismo recorrido en el otro proyecto). Se guarda de verdad en los dos sentidos, pero ORDER dura un instante.
  await modePanel.getByLabel('Modo de despacho').selectOption('BATCH')
  expect(await saveMode(page, modePanel)).toBe('BATCH')
  // las capturas de «Por orden» (claro y oscuro) salen con el modo simulado SOLO en este navegador
  await page.route('**/api/v1/tenant/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), salesDispatchMode: 'ORDER' } })
  })
  await page.reload()
  await expect(modePanel.getByLabel('Modo de despacho')).toHaveValue('ORDER', { timeout: 30_000 })
  await expect(modePanel.getByText(/El almacén trabaja cada orden por separado/)).toBeVisible()
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-modo`, modePanel, 900)
  if (!isMobile) {
    await setLook(page, 'es', 'dark')
    await page.reload()
    await expect(modePanel.getByLabel('Modo de despacho')).toHaveValue('ORDER', { timeout: 30_000 })
    await snap(page, `${tag}-modo-oscuro`, modePanel, 900)
    await setLook(page, 'es', 'light')
  }
  await page.unroute('**/api/v1/tenant/settings')

  // ---- 2. Flota → Zonas → Niveles de zona: la hora de corte del nivel Isla (dos minutos antes de ahora) y la columna «Corte»
  const cutoff = cutoffBeforeNow()
  let levels = await openLevels(page)
  const islaRow = rowOf(page, seed.isla.code).first()
  await expect(islaRow).toBeVisible({ timeout: 30_000 })
  await rowAction(page, islaRow, 'Editar')
  const modal = page.getByRole('dialog', { name: 'Editar nivel' })
  await expect(modal).toBeVisible()
  const noCutoff = modal.getByRole('switch', { name: 'Sin corte' })
  await expect(noCutoff).toBeChecked()
  // sin «Sin corte» y sin hora: el mensaje de la pantalla
  await noCutoff.click()
  await modal.getByRole('button', { name: 'Guardar' }).click()
  await expect(modal.getByText('Escriba la hora de corte (HH:mm) o marque «Sin corte».')).toBeVisible()
  await modal.getByLabel(/Hora de corte \(HH:mm\)/).fill(cutoff)
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-corte`, modal, 1100)
  await modal.getByRole('button', { name: 'Guardar' }).click()
  await expect(modal).toBeHidden({ timeout: 15_000 })
  const level = (await ok<{ id: number; cutoffTime: string | null }[]>(request.get(`${API_URL}/api/v1/zone-groups`, { headers }), 'niveles')).find((g) => g.id === seed.isla.id)
  expect(level?.cutoffTime).toBe(cutoff)
  levels = await openLevels(page)
  await expect(rowOf(page, seed.metro.code).first()).toContainText('Sin corte')
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-niveles`, isMobile ? rowOf(page, seed.isla.code).first() : levels, 1200)

  // ---- 3. Ficha del cliente B: «Zona de despacho forzada» = la zona de Metro
  await page.goto(`/catalog/clients?client=${seed.clientB.publicId}`)
  const profile = page.locator('section.panel', { has: page.getByRole('heading', { name: 'Perfil fiscal' }) })
  await expect(profile).toBeVisible({ timeout: 30_000 })
  const fold = profile.getByRole('button', { name: 'Abrir el panel' })
  if (await fold.isVisible().catch(() => false)) await fold.click()
  const forced = profile.getByLabel('Zona de despacho forzada')
  await expect(forced.locator(`option[value="${seed.zMetro.code}"]`)).toHaveCount(1, { timeout: 30_000 })
  await forced.selectOption(seed.zMetro.code)
  await profile.locator('button[type="submit"]', { hasText: 'Guardar' }).click()
  await expect.poll(async () => (await ok<{ forcedDispatchZoneCode: string | null }>(request.get(`${API_URL}/api/v1/clients/${seed.clientB.publicId}`, { headers }), 'cliente B')).forcedDispatchZoneCode, { timeout: 15_000 }).toBe(seed.zMetro.code)
  if (isMobile) await expectNoHorizontalScroll(page)
  await expect(profile.locator('button[type="submit"]', { hasText: 'Guardar' })).toBeDisabled({ timeout: 15_000 })
  await snap(page, `${tag}-zona-forzada`, isMobile ? forced.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," f ")][1]') : profile, 2000)

  // ---- 4. Tres órdenes solicitadas por el API: A a Isla (después del corte), B forzada a Metro (hoy), C de recogida (sin zona, hoy)
  const a = await requestedOrder(request, headers, seed, seed.clientA)
  const b = await requestedOrder(request, headers, seed, seed.clientB)
  const c = await requestedOrder(request, headers, seed, seed.clientA, true)
  expect(a).toMatchObject({ dispatchZoneCode: seed.zIsla.code, zoneGroupCode: seed.isla.code, dispatchDay: 'LATER', afterCutoff: true, dispatchZoneForced: false })
  expect(b).toMatchObject({ dispatchZoneCode: seed.zMetro.code, zoneGroupCode: seed.metro.code, dispatchDay: 'TODAY', afterCutoff: false, dispatchZoneForced: true })
  // el API no manda los nulos: sin zona = sin el campo
  expect(c.dispatchZoneCode ?? null).toBeNull()
  expect(c.dispatchDay).toBe('TODAY')

  // ---- 5. Lista de órdenes de venta: la columna «Zona y día» y los filtros por nivel y por zona (con «Sin zona»)
  await page.goto('/sales-orders')
  await expect(page.getByRole('heading', { level: 1, name: 'Órdenes de venta' })).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('Nivel de zona').click()
  await page.getByRole('listbox').getByLabel(`${seed.isla.code} · ${seed.isla.name}`).click()
  await page.keyboard.press('Escape')
  await expect(rowOf(page, a.number)).toHaveCount(1, { timeout: 30_000 })
  await expect(rowOf(page, b.number)).toHaveCount(0)
  await expect(rowOf(page, c.number)).toHaveCount(0)
  const rowA = rowOf(page, a.number).first()
  await expect(rowA).toContainText(seed.zIsla.code)
  await expect(rowA).toContainText(seed.isla.code)
  await expect(rowA).toContainText(/Sale \S/)
  await expect(rowA).toContainText('Entró después del corte')
  // + la zona de Metro: entra también B (nivel O zona O sin zona)
  await page.getByLabel('Zona de despacho').click()
  await page.getByRole('listbox').getByLabel(`${seed.zMetro.code} · ${seed.zMetro.name}`).click()
  await page.getByRole('listbox').getByLabel('Sin zona').click()
  await page.keyboard.press('Escape')
  await expect(rowOf(page, b.number)).toHaveCount(1, { timeout: 30_000 })
  await expect(rowOf(page, c.number)).toHaveCount(1)
  await expect(rowOf(page, b.number).first()).toContainText('Sale hoy')
  await expect(rowOf(page, c.number).first()).toContainText('Sale hoy')
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-lista`, isMobile ? rowA : page.locator('.sales-screen'), 1300)
  if (!isMobile) {
    await setLook(page, 'es', 'dark')
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Órdenes de venta' })).toBeVisible({ timeout: 30_000 })
    await page.getByLabel('Nivel de zona').click()
    await page.getByRole('listbox').getByLabel(`${seed.isla.code} · ${seed.isla.name}`).click()
    await page.keyboard.press('Escape')
    await expect(rowOf(page, a.number)).toHaveCount(1, { timeout: 30_000 })
    await snap(page, `${tag}-lista-oscuro`, page.locator('.sales-screen'), 1300)
    await setLook(page, 'es', 'light')
  }

  // ---- 6. Fichas: A (Isla con su corte, «Sale {fecha}», «Entró después del corte») y B («Forzada por el cliente», «Sale hoy»)
  await page.goto(`/sales-orders?order=${a.publicId}`)
  const viewA = page.getByRole('dialog', { name: `Orden ${a.number}`, exact: true })
  await expect(viewA).toBeVisible({ timeout: 30_000 })
  const factA = viewA.locator('.szn-fact')
  await expect(factA).toContainText(`${seed.zIsla.code} · ${seed.zIsla.name}`)
  await expect(factA).toContainText(`${seed.isla.code} · corte`)
  await expect(factA).toContainText('Entró después del corte')
  await expect(viewA.locator('.szn-fact-day')).toContainText('Día de despacho')
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-ficha`, viewA, isMobile ? 2400 : 1500)
  await page.goto(`/sales-orders?order=${b.publicId}`)
  const viewB = page.getByRole('dialog', { name: `Orden ${b.number}`, exact: true })
  await expect(viewB).toBeVisible({ timeout: 30_000 })
  await expect(viewB.locator('.szn-fact')).toContainText('Forzada por el cliente')
  await expect(viewB.locator('.szn-fact')).toContainText('Sale hoy')
  await expect(viewB.locator('.szn-fact')).toContainText(`${seed.metro.code} · sin corte`)
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-ficha-forzada`, viewB.locator('.sales-facts'), isMobile ? 1800 : 1100)

  // ---- 7. «Recalcular zonas» (sin «todas»): el resultado trae lo de las órdenes de venta
  levels = await openLevels(page)
  await levels.getByRole('button', { name: 'Recalcular zonas' }).click()
  const recalc = page.getByRole('dialog', { name: 'Recalcular zonas' })
  await expect(recalc).toBeVisible()
  await expect(recalc).toContainText('El día de despacho de las órdenes no cambia')
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-recalcular`, recalc, 900)
  await recalc.getByRole('button', { name: 'Recalcular', exact: true }).click()
  await expect(recalc).toBeHidden({ timeout: 30_000 })
  await expect(levels.getByText(/Órdenes de venta revisadas: \d+; con zona: \d+; sin zona: \d+\./)).toBeVisible()
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-recalcular-resultado`, isMobile ? levels.getByText(/Órdenes de venta revisadas/) : levels, 1200)

  // ---- 8. D-11: con la exigencia de documento la recolección libre avisa con el texto exacto del 409 (ajuste simulado SOLO en este navegador)
  await page.route('**/api/v1/tenant/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const res = await route.fetch()
    const body = await res.json()
    // y el modo «Por lotes» fijo: en «Por orden» esta pestaña es el tablero y la recolección libre no sale
    await route.fulfill({ response: res, json: { ...body, dispatchRequirement: 'SALES_ORDER', salesDispatchMode: 'BATCH' } })
  })
  await page.goto('/warehouse/pick-batches')
  const blocked = page.getByText(COLLECT_MSG)
  await expect(blocked).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('link', { name: 'Ir a Órdenes de venta' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recolectar (bajar de inventario)' })).toBeDisabled()
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-recolectar-bloqueado`, page.locator('.collect-top'), 1000)
  await page.unroute('**/api/v1/tenant/settings')
})
