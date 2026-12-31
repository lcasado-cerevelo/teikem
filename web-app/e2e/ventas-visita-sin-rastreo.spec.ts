// 2026-12-15 — Visita sin rastreo GPS (requerimiento 5 de docs/ventas-y-rutas-plan-2026-12-15.md), contra el API REAL de pruebas (SIN correo: Brevo__ApiKey
// quitada, Auth__Onboarding__Enabled=false; nunca el API del dueño). Los datos se llenan POR EL API como lo haría la app móvil: una vendedora con sales.fieldtrack
// registra con «Registrar visita» una visita SIN ubicación y sin jornada abierta (va a la jornada «Sin rastreo» del día) y, ya con una jornada «Solo llegadas»
// abierta, una visita con ubicación y otra sin rastreo. Después recorre Análisis de ventas → «Ruta del vendedor»: la jornada «Sin rastreo» en la tabla, su
// detalle (sin pines ni camino, la visita con «Sin rastreo» y su duración) y la jornada «Solo llegadas» (un pin; la visita sin rastreo listada y fuera del mapa),
// en escritorio y en móvil (360 px, sin scroll horizontal), claro/oscuro y es/en.
// Capturas: docs/manual/frontend/img/l5sr-web-*.png (escritorio) y l5sr-web-movil-*.png (móvil).
// Correr: API_URL=http://localhost:5000 npx playwright test ventas-visita-sin-rastreo --trace off --workers=2
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(300_000)
test.describe.configure({ mode: 'serial' })

const SF = `${API_URL}/api/v1/sales-field`
const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }

interface Seed {
  seller: string
  noTrackId: string
  checkinId: string
  clients: { alfa: string; beta: string; gama: string }
}
let seed: Seed

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(
    request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }),
    'reautenticación de la plataforma',
  )
  return re.accessToken
}

async function seedUntracked(request: APIRequestContext, variant: 'E' | 'M'): Promise<Seed> {
  const headers = await apiHeaders(request)
  // la «S» la distingue de la Marilyn Ortiz de `ventas-duracion-frecuencia`, que cae en el mismo trabajador con el mismo sufijo (dos opciones iguales en «Vendedor»)
  const sfx = `${variant}S${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  const ptok = await platformToken(request, me.tenantId)
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), 'encender SALES_ORDERS')

  const role = `Campo SR ${sfx}`
  await ok(request.post(`${API_URL}/api/v1/roles`, { headers, data: { name: role, permissions: ['sales.view', 'sales.create', 'sales.fieldtrack'] } }), 'rol de campo')
  const seller = variant === 'E' ? `Marilyn Ortiz ${sfx}` : `Luz Vega ${sfx}`
  const email = `sinrastreo.${sfx.toLowerCase()}@teikem.local`
  await ok(request.post(`${API_URL}/api/v1/users`, { headers, data: { email, fullName: seller, password: ADMIN.password, roles: [role] } }), 'vendedora')
  const sLogin = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), 'login de la vendedora')
  const sh = { Authorization: `Bearer ${sLogin.tokens.accessToken}` }
  // a un usuario nuevo se le pide primero aceptar el documento legal (como hace la app la primera vez)
  const legal = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers: sh })).json()) as { required?: boolean; currentVersion?: string }
  if (legal.required) await ok(request.post(`${API_URL}/api/v1/legal/accept`, { headers: sh, data: { version: legal.currentVersion, lang: 'es' } }), 'documento legal')

  const mk = async (name: string) => ok<{ id: number; publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: `${name} ${sfx}`, contract: { startDate: '2026-01-01' } } }), `cliente ${name}`)
  const alfa = await mk('Farmacia Alfa')
  const beta = await mk('Farmacia Beta')
  const gama = await mk('Farmacia Gama')

  // sin jornada abierta: «Registrar visita» (sin ubicación) a Alfa, llegó hace 20 min y ya salió
  const now = Date.now()
  const iso = (ms: number) => new Date(ms).toISOString()
  const va = await ok<{ publicId: string; untracked: boolean; latitude: number | null }>(
    request.post(`${SF}/visits`, { headers: sh, data: { clientId: alfa.publicId, arrivedAtUtc: iso(now - 20 * 60_000), leftAtUtc: iso(now - 2 * 60_000), note: 'Sin señal en el pueblo' } }),
    'visita sin rastreo (Alfa)',
  )
  expect(va.untracked).toBe(true)
  expect(va.latitude ?? null).toBeNull() // el API omite los null
  const cur = await ok<{ active: boolean }>(request.get(`${SF}/sessions/current`, { headers: sh }), 'sin jornada abierta')
  expect(cur.active).toBe(false)
  const today = await ok<{ publicId: string }[]>(request.get(`${SF}/visits/untracked`, { headers: sh }), 'visitas sin rastreo de hoy')
  expect(today.map((v) => v.publicId)).toContain(va.publicId)

  // jornada «Solo llegadas» abierta: una visita con ubicación (Beta) y otra sin rastreo (Gama) con su salida marcada después
  const checkin = await ok<{ publicId: string }>(request.post(`${SF}/sessions`, { headers: sh, data: { mode: 'CHECKIN' } }), 'abrir CHECKIN')
  await ok(request.post(`${SF}/sessions/${checkin.publicId}/visits`, { headers: sh, data: { clientId: beta.publicId, lat: 18.43012, lng: -66.06485, source: 'MANUAL' } }), 'visita con GPS (Beta)')
  const vg = await ok<{ publicId: string }>(request.post(`${SF}/visits`, { headers: sh, data: { clientId: gama.publicId } }), 'visita sin rastreo (Gama)')
  await ok(request.post(`${SF}/visits/${vg.publicId}/leave`, { headers: sh, data: {} }), 'salida de Gama')

  // la jornada «Sin rastreo» del día (la que tiene la visita a Alfa)
  const list = await ok<{ publicId: string; mode: string }[]>(request.get(`${SF}/sessions`, { headers: sh }), 'historial')
  const noTrack = list.find((s) => s.mode === 'NOTRACK')
  expect(noTrack, 'jornada «Sin rastreo»').toBeTruthy()
  return { seller, noTrackId: noTrack!.publicId, checkinId: checkin.publicId, clients: { alfa: `Farmacia Alfa ${sfx}`, beta: `Farmacia Beta ${sfx}`, gama: `Farmacia Gama ${sfx}` } }
}

test.beforeAll(async ({ request }, info) => {
  info.setTimeout(300_000)
  seed = await seedUntracked(request, info.project.name.startsWith('movil') ? 'M' : 'E')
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

async function expectNoHorizontalScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
}

const TXT = {
  es: { seller: 'Vendedor', sessions: 'Jornadas', visits: 'Visitas de la jornada', untracked: 'Sin rastreo', checkin: 'Solo llegadas', map: /Mapa de la jornada/, offMap: 'Visitas sin rastreo que no salen en el mapa: 1.', noTrackPath: /Jornada «Sin rastreo»/ },
  en: { seller: 'Seller', sessions: 'Workdays', visits: 'Workday visits', untracked: 'No tracking', checkin: 'Arrivals only', map: /Map of/, offMap: 'Visits without tracking not shown on the map: 1.', noTrackPath: /"No tracking" workday/ },
}

async function openSession(page: Page, lang: 'es' | 'en', id: string) {
  const x = TXT[lang]
  await page.goto(`/analytics/sales?tab=field&session=${id}`)
  const sellerBox = page.getByRole('combobox', { name: x.seller, exact: true })
  await expect(sellerBox.locator('option', { hasText: seed.seller })).toHaveCount(1, { timeout: 30_000 })
  await sellerBox.selectOption({ label: seed.seller })
  return x
}

test('Visita sin rastreo: la jornada «Sin rastreo» y la visita fuera del mapa en «Ruta del vendedor» (escritorio y móvil, claro/oscuro, es/en)', async ({ page, isMobile }) => {
  mkdirSync(IMG_DIR, { recursive: true })
  const tag = isMobile ? 'l5sr-web-movil' : 'l5sr-web'
  await login(page)
  await page.goto('/analytics/sales?tab=field')
  await setLook(page, 'es', 'light')

  // ---- la jornada «Sin rastreo»: sin pines ni camino; la visita listada con «Sin rastreo» y su duración (18 min) ----
  const x = await openSession(page, 'es', seed.noTrackId)
  await expect(page.getByText(x.noTrackPath)).toBeVisible({ timeout: 30_000 })
  const detail = page.locator('.frt-detail')
  await expect(page.getByRole('group', { name: x.map })).toHaveCount(0) // sin mapa: no hay nada que pintar
  if (isMobile) {
    const card = detail.locator('.dt-card', { hasText: seed.clients.alfa })
    await expect(card).toContainText(x.untracked)
    await expect(card).toContainText('18 min')
  } else {
    const row = page.getByRole('table', { name: x.visits }).getByRole('row').filter({ hasText: seed.clients.alfa })
    await expect(row).toContainText(x.untracked)
    await expect(row).toContainText('18 min')
    await expect(row).toContainText('Sin señal en el pueblo')
    const box = (await row.boundingBox())!
    expect(box.height, 'alto de la fila de la visita').toBeLessThanOrEqual(90)
    const sessionRow = page.getByRole('table', { name: x.sessions, exact: true }).getByRole('row').filter({ hasText: seed.seller }).filter({ hasText: x.untracked })
    await expect(sessionRow).toHaveCount(1)
    const sbox = (await sessionRow.boundingBox())!
    expect(sbox.height, 'alto de la fila de la jornada').toBeLessThanOrEqual(90)
  }
  await expectNoHorizontalScroll(page)

  // ---- la jornada «Solo llegadas»: un pin (Beta); Gama listada «Sin rastreo» y fuera del mapa ----
  await openSession(page, 'es', seed.checkinId)
  const map = page.getByRole('group', { name: x.map })
  await expect(map).toBeVisible({ timeout: 30_000 })
  await expect(map.getByRole('button', { name: /Visita 1 · / })).toBeVisible()
  await expect(map.getByRole('button', { name: new RegExp(seed.clients.gama) })).toHaveCount(0)
  await expect(page.getByTestId('frt-offmap')).toHaveText(x.offMap)
  if (!isMobile) {
    const gama = page.getByRole('table', { name: x.visits }).getByRole('row').filter({ hasText: seed.clients.gama })
    await expect(gama).toContainText(x.untracked)
    await expect(gama).not.toContainText('estimada')
  }
  await expectNoHorizontalScroll(page)

  // ---- capturas: claro/oscuro × es/en del detalle de cada jornada (ventana alta para que entre la tabla de visitas) ----
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: isMobile ? 4200 : 1800 })
  for (const [lang, theme] of [
    ['es', 'light'],
    ['es', 'dark'],
    ['en', 'light'],
    ['en', 'dark'],
  ] as const) {
    await setLook(page, lang, theme)
    const t = TXT[lang]
    for (const [which, id] of [
      ['sin-rastreo', seed.noTrackId],
      ['solo-llegadas', seed.checkinId],
    ] as const) {
      await openSession(page, lang, id)
      await expect(page.locator('.frt-detail').getByText(t.untracked).first()).toBeVisible({ timeout: 30_000 })
      await page.waitForLoadState('networkidle')
      await page.mouse.move(0, 0)
      await expectNoHorizontalScroll(page)
      await page.locator('.frt-detail').screenshot({ path: `${IMG_DIR}${tag}-${which}-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}.png`, animations: 'disabled', caret: 'hide' })
    }
  }
  await page.setViewportSize(size)
  await setLook(page, 'es', 'light')
})
