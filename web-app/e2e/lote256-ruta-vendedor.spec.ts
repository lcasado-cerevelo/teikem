// Lote 256 — Análisis de ventas → «Ruta del vendedor», contra el API REAL de pruebas (SIN correo: Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false;
// nunca el API del dueño). Los datos se llenan POR EL API como lo haría la app móvil: enciende SALES_ORDERS, crea una vendedora con sales.fieldtrack, su
// representante con ruta, cuatro clientes asignados (uno en una cadena), abre una jornada «Persígueme» (TRACK), manda una línea de 16 puntos con sus horas,
// registra tres visitas (MANUAL que actualiza la ubicación del cliente, SUGGESTED, y una con salida marcada), la vendedora pide una orden de venta ese día,
// cierra la jornada y abre otra «Solo llegadas» (CHECKIN) con una visita. Después recorre la pestaña: filtros, tabla, detalle con el plano, cobertura,
// «Exportar a Excel» (el archivo se descarga y trae las tres hojas), en escritorio y en móvil (360 px, sin scroll horizontal), claro/oscuro y es/en.
// La jornada TRACK dura ~4 minutos de verdad: el servidor solo acepta horas dentro de la jornada y hasta 5 min en el futuro, así que se espera a que pase
// la última salida antes de cerrarla (si no, los minutos del informe saldrían en cero).
// Capturas: docs/manual/frontend/img/l256-web-*.png (escritorio) y l256-web-movil-*.png (móvil).
// Correr: API_URL=http://localhost:5000 npx playwright test lote256-ruta-vendedor --trace off --workers=2
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(600_000)
test.describe.configure({ mode: 'serial' })

const SA = `${API_URL}/api/v1/sales-analysis`
const SF = `${API_URL}/api/v1/sales-field`
const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }
const ROUTE_NAME = { E: 'Norte Campo', M: 'Sur Campo' } as const

interface Seed {
  seller: string
  route: string
  trackId: string
  checkinId: string
  clients: { alfa: string; beta: string; gama: string; delta: string }
}
let seed: Seed

// la ruta de la jornada TRACK: Alfa → Beta → Gama (~1.2 km), segundos desde el inicio de la jornada
const A = { lat: 18.43, lng: -66.065 }
const B = { lat: 18.426, lng: -66.0612 }
const C = { lat: 18.4225, lng: -66.0577 }
const PATH: [number, number, number][] = [
  [-60, 18.4325, -66.0672],
  [-35, 18.4313, -66.0661],
  [-12, 18.4301, -66.0651],
  [15, 18.43002, -66.06502],
  [40, 18.42998, -66.06498],
  [62, 18.42995, -66.06495],
  [80, 18.4285, -66.0636],
  [97, 18.4272, -66.0623],
  [110, 18.4261, -66.0613],
  [130, 18.42602, -66.06118],
  [150, 18.42598, -66.06123],
  [168, 18.4245, -66.0597],
  [185, 18.4233, -66.0585],
  [200, 18.42255, -66.05775],
  [220, 18.42248, -66.05768],
  [228, 18.42251, -66.05771],
]
const END_AFTER = 240

const isoAt = (base: number, sec: number) => new Date(base + sec * 1000).toISOString()

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const login = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(
    request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${login.tokens.accessToken}` }, data: { password: PLATFORM.password } }),
    'reautenticación de la plataforma',
  )
  return re.accessToken
}

async function seedField(request: APIRequestContext, variant: 'E' | 'M'): Promise<Seed> {
  const headers = await apiHeaders(request)
  const sfx = `${variant}${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  // SALES_ORDERS lo enciende la plataforma (encenderlo otra vez no hace daño)
  const ptok = await platformToken(request, me.tenantId)
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), 'encender SALES_ORDERS')

  // la vendedora: un rol con sales.fieldtrack y su usuario
  const role = `Campo L256 ${sfx}`
  await ok(request.post(`${API_URL}/api/v1/roles`, { headers, data: { name: role, permissions: ['sales.view', 'sales.create', 'sales.fieldtrack'] } }), 'rol de campo')
  const seller = variant === 'E' ? `Ana Rivera ${sfx}` : `Beto Soto ${sfx}`
  const email = `campo.${sfx.toLowerCase()}@teikem.local`
  const user = await ok<{ user: { id: number } }>(request.post(`${API_URL}/api/v1/users`, { headers, data: { email, fullName: seller, password: ADMIN.password, roles: [role] } }), 'vendedora')
  const sLogin = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), 'login de la vendedora')
  const sh = { Authorization: `Bearer ${sLogin.tokens.accessToken}` }

  // ruta y representante (los clientes asignados al representante son la cobertura de la vendedora)
  const routeName = ROUTE_NAME[variant]
  const routes = await ok<{ id: number; name: string }[]>(request.get(`${SA}/routes?includeInactive=true`, { headers }), 'rutas')
  const routeId = routes.find((r) => r.name === routeName)?.id ?? (await ok<{ id: number }>(request.post(`${SA}/routes`, { headers, data: { name: routeName } }), 'ruta')).id
  // si otro recorrido toca las personas de la misma ruta a la vez, el servidor responde 409 («recargue e intente de nuevo»): se reintenta
  let repRes = await request.post(`${SA}/reps`, { headers, data: { name: `Rep ${seller}`, routeId, userId: user.user.id } })
  for (let i = 0; i < 4 && repRes.status() === 409; i++) {
    await new Promise((r) => setTimeout(r, 500 * (i + 1)))
    repRes = await request.post(`${SA}/reps`, { headers, data: { name: `Rep ${seller}`, routeId, userId: user.user.id } })
  }
  const rep = await ok<{ id: number }>(Promise.resolve(repRes), 'representante')
  const mk = async (name: string) => ok<{ id: number; publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: `${name} ${sfx}`, contract: { startDate: '2026-01-01' } } }), `cliente ${name}`)
  const alfa = await mk('Farmacia Alfa')
  const beta = await mk('Colmado Beta')
  const gama = await mk('Farmacia Gama')
  const delta = await mk('Colmado Delta')
  await ok(request.post(`${SA}/clients/assign-rep`, { headers, data: { clientIds: [alfa.id, beta.id, gama.id, delta.id], repId: rep.id } }), 'asignar al representante')
  const chain = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/client-chains`, { headers, data: { name: `Farmacias del Norte ${sfx}` } }), 'cadena')
  await ok(request.post(`${API_URL}/api/v1/client-chains/${chain.publicId}/clients`, { headers, data: { clientPublicIds: [alfa.publicId, gama.publicId] } }), 'clientes de la cadena')

  // un almacén con existencia para la orden de venta
  const wh = await ok<{ warehouse: { publicId: string } }>(request.post(`${API_URL}/api/v1/warehouses`, { headers, data: { code: `L256${sfx}`, name: `Campo ${sfx}` } }), 'almacén')
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.warehouse.publicId}/zones`, { headers, data: { code: 'PCK', name: 'Picking', zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.warehouse.publicId}/bins`, { headers, data: { zoneId: zone.id, code: 'P-01' } }), 'posición')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `L256${sfx}`, name: `Tiras de prueba ${sfx}`, purchaseCost: 2, salePrice: 7.25 } }), 'producto')
  await ok(
    request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.warehouse.publicId, binId: bin.id, quantity: 50, reason: 'FOUND', notes: 'recorrido L256' } }),
    'existencia',
  )

  // jornada «Persígueme»
  const track = await ok<{ publicId: string; startedAtUtc: string }>(request.post(`${SF}/sessions`, { headers: sh, data: { mode: 'TRACK', lat: 18.4326, lng: -66.0673 } }), 'abrir TRACK')
  const t0 = Date.parse(`${track.startedAtUtc.replace(/Z$/, '')}Z`)
  const pings = await ok<{ accepted: number }>(
    request.post(`${SF}/sessions/${track.publicId}/pings`, { headers: sh, data: { points: PATH.map(([s, lat, lng]) => ({ capturedAtUtc: isoAt(t0, s), lat, lng, accuracyM: 8, speedMps: 9 })) } }),
    'puntos',
  )
  expect(pings.accepted).toBe(PATH.length)
  await ok(request.post(`${SF}/sessions/${track.publicId}/visits`, { headers: sh, data: { clientId: alfa.publicId, ...A, accuracyM: 6, source: 'MANUAL', arrivedAtUtc: isoAt(t0, 2), note: 'Pidió el catálogo de diciembre' } }), 'visita Alfa')
  await ok(request.post(`${SF}/sessions/${track.publicId}/visits`, { headers: sh, data: { clientId: beta.publicId, ...B, source: 'SUGGESTED', arrivedAtUtc: isoAt(t0, 108) } }), 'visita Beta')
  const vg = await ok<{ publicId: string }>(request.post(`${SF}/sessions/${track.publicId}/visits`, { headers: sh, data: { clientId: gama.publicId, ...C, source: 'MANUAL', arrivedAtUtc: isoAt(t0, 198), note: 'Dejó muestras' } }), 'visita Gama')
  await ok(request.post(`${SF}/sessions/${track.publicId}/visits/${vg.publicId}/leave`, { headers: sh, data: { leftAtUtc: isoAt(t0, 232) } }), 'salida de Gama')

  // la vendedora pide una orden de venta para Gama ese día
  const order = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers: sh, data: { warehousePublicId: wh.warehouse.publicId, clientPublicId: gama.publicId, lines: [{ productPublicId: prod.product.publicId, quantity: 12 }] } }), 'orden')
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${order.publicId}/request`, { headers: sh }), 'solicitar la orden')

  // se cierra después de la última salida (el reloj de esta máquina es el del API de pruebas)
  const wait = t0 + END_AFTER * 1000 - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  await ok(request.post(`${SF}/sessions/${track.publicId}/end`, { headers: sh, data: { lat: 18.42245, lng: -66.0576 } }), 'cerrar TRACK')

  // jornada «Solo llegadas», abierta, con otra pasada por Alfa (la distancia a su ubicación anterior sale en el informe)
  const checkin = await ok<{ publicId: string }>(request.post(`${SF}/sessions`, { headers: sh, data: { mode: 'CHECKIN' } }), 'abrir CHECKIN')
  await ok(request.post(`${SF}/sessions/${checkin.publicId}/visits`, { headers: sh, data: { clientId: alfa.publicId, lat: 18.43012, lng: -66.06485, source: 'MANUAL' } }), 'visita CHECKIN')

  return { seller, route: routeName, trackId: track.publicId, checkinId: checkin.publicId, clients: { alfa: `Farmacia Alfa ${sfx}`, beta: `Colmado Beta ${sfx}`, gama: `Farmacia Gama ${sfx}`, delta: `Colmado Delta ${sfx}` } }
}

test.beforeAll(async ({ request }, info) => {
  info.setTimeout(600_000)
  seed = await seedField(request, info.project.name.startsWith('movil') ? 'M' : 'E')
})

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(
    ([l, th]) => {
      localStorage.setItem('teikem.lang', l)
      localStorage.setItem('teikem.theme', th)
    },
    [lang, theme] as const,
  )
}

/** Nada se sale del ancho de la ventana (el SVG del plano recorta su contenido: sus teselas no cuentan). */
async function expectNoHorizontalScroll(page: Page) {
  const { scrollWidth, innerWidth, offenders } = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const out: string[] = []
    document.querySelectorAll('.stage *, .bar *').forEach((el) => {
      if (el.parentElement?.closest('.seg, svg, .sr-only')) return
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || style.display === 'none') return
      if (el.matches('.sw input, .sr-only')) return
      const r = el.getBoundingClientRect()
      if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) out.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')} [${Math.round(r.left)}, ${Math.round(r.right)}]`)
    })
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, offenders: out.slice(0, 10) }
  })
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
  expect(offenders).toEqual([])
}

const TXT = {
  es: { seller: 'Vendedor', route: 'Ruta de venta', sessions: 'Jornadas', visits: 'Visitas de la jornada', coverage: 'Cobertura de clientes', missing: 'Clientes sin visita', track: 'Persígueme', checkin: 'Solo llegadas', open: 'Abierta', export: 'Exportar a Excel', map: /Mapa de la jornada/ },
  en: { seller: 'Seller', route: 'Sales route', sessions: 'Workdays', visits: 'Workday visits', coverage: 'Client coverage', missing: 'Clients not visited', track: 'Follow me', checkin: 'Arrivals only', open: 'Open', export: 'Export to Excel', map: /Map of/ },
}

/** Panel de la pestaña por su título (en móvil las tablas pasan a tarjetas y ya no son `table`). */
const panel = (page: Page, title: string) => page.locator('.frt .panel').filter({ has: page.getByRole('heading', { name: title, exact: true }) })

/** Abre la pestaña con la jornada TRACK en el detalle y el filtro de la vendedora. */
async function openTab(page: Page, lang: 'es' | 'en') {
  const x = TXT[lang]
  await page.goto(`/analytics/sales?tab=field&session=${seed.trackId}`)
  const sellerBox = page.getByRole('combobox', { name: x.seller, exact: true })
  await expect(sellerBox.locator('option', { hasText: seed.seller })).toHaveCount(1, { timeout: 30_000 })
  await sellerBox.selectOption({ label: seed.seller })
  const table = page.getByRole('table', { name: x.sessions, exact: true })
  return { x, table }
}

test('Ruta del vendedor: filtros, jornadas, detalle con el plano, cobertura y Excel (escritorio y móvil, claro/oscuro, es/en)', async ({ page, isMobile }) => {
  mkdirSync(IMG_DIR, { recursive: true })
  const tag = isMobile ? 'l256-web-movil' : 'l256-web'
  await login(page)
  await page.goto('/analytics/sales?tab=field')
  await expect(page.getByRole('tab', { name: 'Ruta del vendedor' })).toHaveAttribute('aria-selected', 'true')

  // ---- filtros y tabla (español, claro) ----
  await setLook(page, 'es', 'light')
  const { x, table } = await openTab(page, 'es')
  // a 360 px la tabla pasa a tarjetas: una por jornada
  const sessionItems = () => (isMobile ? panel(page, x.sessions).locator('.dt-card', { hasText: seed.seller }) : table.getByRole('row').filter({ hasText: seed.seller }))
  await expect(sessionItems()).toHaveCount(2)
  if (isMobile) {
    const cards = sessionItems()
    await expect(cards.filter({ hasText: x.track })).toHaveCount(1)
    await expect(cards.filter({ hasText: x.checkin }).filter({ hasText: x.open })).toHaveCount(1)
  } else {
    const trackRow = table.getByRole('row').filter({ hasText: x.track })
    await expect(trackRow).toHaveCount(1)
    await expect(trackRow).toContainText(seed.route)
    await expect(table.getByRole('row').filter({ hasText: x.checkin }).filter({ hasText: x.open })).toHaveCount(1)
    // fila de alto normal
    const box = (await trackRow.boundingBox())!
    expect(box.height, 'alto de la fila de la jornada').toBeLessThanOrEqual(90)
  }
  // filtro de ruta: la de la vendedora deja sus dos jornadas
  await page.getByRole('combobox', { name: x.route, exact: true }).selectOption({ label: seed.route })
  await expect(sessionItems()).toHaveCount(2)
  await page.getByRole('combobox', { name: x.route, exact: true }).selectOption('')
  await expect(sessionItems()).toHaveCount(2)

  // ---- detalle: plano con el camino y las visitas numeradas; tabla de visitas ----
  const map = page.getByRole('group', { name: x.map })
  await expect(map).toBeVisible({ timeout: 30_000 })
  await expect(map.locator('path.rmap-track')).toHaveCount(1)
  await expect(map.getByRole('button', { name: /Visita 1 · / })).toBeVisible()
  await expect(map.getByRole('button', { name: /Visita 3 · / })).toBeVisible()
  const visits = page.getByRole('table', { name: x.visits })
  if (isMobile) {
    await expect(page.locator('.frt-detail .dt-card')).toHaveCount(3)
  } else {
    await expect(visits.getByRole('row')).toHaveCount(4) // encabezado + 3
    const alfa = visits.getByRole('row').filter({ hasText: seed.clients.alfa })
    await expect(alfa).toContainText('Manual')
    await expect(alfa).toContainText('Farmacias del Norte')
    await expect(alfa).toContainText('Pidió el catálogo de diciembre')
    await expect(visits.getByRole('row').filter({ hasText: seed.clients.beta })).toContainText('Sugerida')
    const gama = visits.getByRole('row').filter({ hasText: seed.clients.gama })
    await expect(gama).toContainText('$')
  }

  // ---- cobertura: 4 asignados, 3 visitados, falta Delta (nunca visitado) ----
  const covRow = isMobile ? panel(page, x.coverage).locator('.dt-card', { hasText: seed.seller }) : page.getByRole('table', { name: x.coverage }).getByRole('row').filter({ hasText: seed.seller })
  await expect(covRow).toHaveCount(1)
  await expect(covRow).toContainText('75.0%')
  const missing = isMobile ? panel(page, x.missing).locator('.dt-card', { hasText: seed.clients.delta }) : page.getByRole('table', { name: x.missing }).getByRole('row').filter({ hasText: seed.clients.delta })
  await expect(missing).toContainText('Nunca')

  await expectNoHorizontalScroll(page)

  // ---- Excel: se descarga y trae las tres hojas con las visitas del período ----
  if (!isMobile) {
    const dir = mkdtempSync(join(tmpdir(), 'l256-xlsx-'))
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: x.export }).click()])
    const file = join(dir, download.suggestedFilename())
    await download.saveAs(file)
    const wb = XLSX.read(readFileSync(file))
    expect(wb.SheetNames).toEqual(['Jornadas', 'Visitas del período', 'Cobertura'])
    const visitsSheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Visitas del período'], { header: 1 })
    expect(visitsSheet.some((r) => r.includes(seed.clients.gama))).toBe(true)
    const coverageSheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Cobertura'], { header: 1 })
    expect(coverageSheet.some((r) => r.includes(seed.clients.delta))).toBe(true)
  }

  // ---- capturas: claro/oscuro × es/en (la página entera con el detalle abierto) y, en claro y español, cada parte ----
  const size = page.viewportSize()!
  for (const [lang, theme] of [
    ['es', 'light'],
    ['es', 'dark'],
    ['en', 'light'],
    ['en', 'dark'],
  ] as const) {
    await setLook(page, lang, theme)
    const look = await openTab(page, lang)
    await expect(page.getByRole('group', { name: look.x.map })).toBeVisible({ timeout: 30_000 })
    await expect(panel(page, look.x.missing)).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.mouse.move(0, 0)
    await page.setViewportSize({ width: size.width, height: isMobile ? 5200 : 2600 })
    await page.evaluate(() => document.querySelectorAll('*').forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0 }))
    await expectNoHorizontalScroll(page)
    await page.screenshot({ path: `${IMG_DIR}${tag}-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}.png`, fullPage: true, animations: 'disabled', caret: 'hide' })
    if (lang === 'es' && theme === 'light') {
      await page.locator('.frt .sa-toolbar').screenshot({ path: `${IMG_DIR}${tag}-filtros.png`, animations: 'disabled' })
      await panel(page, look.x.sessions).screenshot({ path: `${IMG_DIR}${tag}-jornadas.png`, animations: 'disabled' })
      await page.locator('.frt-detail').screenshot({ path: `${IMG_DIR}${tag}-detalle.png`, animations: 'disabled' })
      await panel(page, look.x.coverage).screenshot({ path: `${IMG_DIR}${tag}-cobertura.png`, animations: 'disabled' })
    }
    await page.setViewportSize(size)
  }
  await setLook(page, 'es', 'light')
})
