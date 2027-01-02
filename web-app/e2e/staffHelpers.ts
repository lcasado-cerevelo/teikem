// Ayudantes comunes de los recorridos de la web del personal (Lotes 111–115): sesión del administrador por API y por pantalla, datos por API, capturas.
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { MANUAL_LANG, manualImgDir, manualLang, manualTarget } from './manualLang'
import type { components } from '../src/kernel/api/schema'

export type AuthResultDto = components['schemas']['AuthResultDto']

export const API_URL = process.env.API_URL ?? 'http://localhost:5000'
export const ADMIN = { email: process.env.TEIKEM_ADMIN_EMAIL ?? 'teikem+admin@cerevelo.com', password: process.env.TEIKEM_ADMIN_PASSWORD ?? 'Teikem_Admin_2026!' }
export const IMG_DIR = manualImgDir(fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url)))
/** Sufijo solo de letras (los dígitos del sello pasan a letras). */
export const LETTERS = String(Date.now())
  .slice(-6)
  .replace(/\d/g, (d) => 'ABCDEFGHJK'[Number(d)])

/**
 * Sufijo solo de letras NUEVO en cada llamada. `LETTERS` se calcula una vez por proceso (worker): dos recorridos que corren seguidos en el mismo worker reciben
 * el mismo, y si siembran códigos con el mismo patrón chocan («Ya existe un nivel de zona con ese código», 409: Lotes 263 y 264 con `ISLA…`/`METRO…`).
 */
export function freshLetters(): string {
  return String(Date.now())
    .slice(-6)
    .replace(/\d/g, (d) => 'ABCDEFGHJK'[Number(d)])
}

/** Captura de documentación (solo escritorio, para no pisarla con la móvil). */
export async function shot(page: Page, isMobile: boolean, name: string, height = 1000, only?: Locator) {
  if (isMobile) return
  await page.waitForLoadState('networkidle')
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await page.evaluate(() => document.querySelectorAll('*').forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0 }))
  const size = page.viewportSize()
  if (size) await page.setViewportSize({ width: size.width, height })
  const manualShot1 = await manualTarget((only ?? page))
  await manualLang(page, 'en', `${IMG_DIR}${name}.png`)
  await manualShot1.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
  await manualLang(page, 'es')
  if (size) await page.setViewportSize(size)
}

export async function apiHeaders(request: APIRequestContext): Promise<Record<string, string>> {
  let res = await request.post(`${API_URL}/api/v1/auth/login`, { data: { email: ADMIN.email, password: ADMIN.password } })
  expect(res.ok()).toBeTruthy()
  let body = (await res.json()) as AuthResultDto
  if (body.status === 'tenant_selection') {
    const tenant = body.tenants?.find((t) => t.isDefault) ?? body.tenants?.[0]
    res = await request.post(`${API_URL}/api/v1/auth/login`, { data: { email: ADMIN.email, password: ADMIN.password, tenantId: tenant?.tenantId } })
    body = (await res.json()) as AuthResultDto
  }
  expect(body.status).toBe('ok')
  const headers = { Authorization: `Bearer ${body.tokens?.accessToken ?? ''}` }
  // con el documento legal exigido, el administrador de las pruebas lo acepta por API
  const status = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers })).json()) as { required?: boolean; currentVersion?: string }
  if (status.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers, data: { version: status.currentVersion, lang: 'es' } })
  return headers
}

export async function login(page: Page) {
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

export async function ok<T>(p: Promise<import('@playwright/test').APIResponse>, what: string): Promise<T> {
  const res = await p
  expect(res.ok(), `${what}: ${res.status()} ${await res.text()}`).toBeTruthy()
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** Minutos que lleva el día de la compañía demo (America/Puerto_Rico). */
export function minutesIntoTenantDay(): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Puerto_Rico', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number)
  return h * 60 + m
}

/** Lo mínimo que tiene que llevar el día para sembrar visitas «de hoy» (con menos, varias visitas caerían en el mismo minuto). */
const VISIT_ROOM_MIN = 20

/**
 * Reloj para sembrar visitas «de hace un rato» que SIEMPRE caen en el día de hoy de la compañía, a cualquier hora (antes, los recorridos de
 * visitas no corrían hasta las 3:00 a. m. de Puerto Rico: «hace 150 minutos» caía en ayer y el informe de hoy salía vacío).
 * `span` es lo más atrás que el recorrido siembra. Con el día ya avanzado, `min(m)` es `m` (igual que antes). De madrugada, los minutos se
 * encogen en proporción para que todo quepa en lo que va del día: el orden entre horas se conserva y las duraciones esperadas se calculan con
 * `min()` (p. ej. `min(120) - min(95)`), no con números fijos. En los primeros 22 minutos del día espera a que pasen (una sola vez, en beforeAll).
 * `E2E_VISITS_ROOM` fuerza el espacio disponible (en minutos) para probar a cualquier hora el camino de madrugada.
 */
export async function todayVisitClock(span: number): Promise<{ min: (m: number) => number; ago: (m: number) => string; waitedMs: number }> {
  let waitedMs = 0
  const short = VISIT_ROOM_MIN + 2 - minutesIntoTenantDay()
  if (short > 0) {
    waitedMs = short * 60_000
    await new Promise((r) => setTimeout(r, waitedMs))
  }
  const forced = Number(process.env.E2E_VISITS_ROOM)
  const room = Math.min(span, forced > 0 ? forced : minutesIntoTenantDay() - 2)
  const min = (m: number) => (room >= span ? m : Math.floor((m * room) / span))
  return { min, ago: (m: number) => new Date(Date.now() - min(m) * 60_000).toISOString(), waitedMs }
}

/** Cuánto puede tardar `todayVisitClock` esperando (para sumarlo al tiempo límite del beforeAll). */
export const VISIT_CLOCK_MAX_WAIT_MS = (VISIT_ROOM_MIN + 2) * 60_000

/** "Hoy" de la compañía demo (America/Puerto_Rico) y días después, 'YYYY-MM-DD'. */
export function tenantDay(plus = 0): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Puerto_Rico', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + plus)
  return d.toISOString().slice(0, 10)
}

export interface TestClient {
  publicId: string
  name: string
  code: string
  contractId: string
}

/** Un cliente con contrato activo y tarifa (el cernidor es al someter la orden). */
export async function createClient(request: APIRequestContext, headers: Record<string, string>, name: string): Promise<TestClient> {
  const client = await ok<{ publicId: string; code?: string; currentContract?: { publicId?: string } | null }>(
    request.post(`${API_URL}/api/v1/clients`, { headers, data: { name, contract: { startDate: tenantDay(-30), title: 'Contrato de prueba' } } }),
    'cliente',
  )
  const contractId = client.currentContract?.publicId ?? ''
  await ok(request.post(`${API_URL}/api/v1/contracts/${contractId}/rate-components`, { headers, data: { kind: 'PER_SERVICE', serviceType: 'STANDARD', packageType: 'BOX', rate: 10, effectiveFrom: tenantDay(-30) } }), 'tarifa')
  await ok(request.post(`${API_URL}/api/v1/contracts/${contractId}/status`, { headers, data: { toCode: 'ACTIVE' } }), 'contrato activo')
  return { publicId: client.publicId, name, code: client.code ?? '', contractId }
}

export async function createConsignee(request: APIRequestContext, headers: Record<string, string>, clientPublicId: string, name: string) {
  return ok<{ id: number; publicId: string }>(
    request.post(`${API_URL}/api/v1/locations`, { headers, data: { clientPublicId, name, locationType: 'DELIVERY', line1: 'Calle 5 #12', city: 'Ponce', postalCode: '00716', country: 'PR' } }),
    'consignatario',
  )
}

export interface TestOrder {
  publicId: string
  orderNumber: string
  waybillNumber?: string
  pieceNumbers: string[]
}

export async function createOrder(request: APIRequestContext, headers: Record<string, string>, clientPublicId: string, consigneePublicId: string, pieces = 1): Promise<TestOrder> {
  const o = await ok<{ publicId: string; orderNumber: string; waybillNumber?: string; packages: { pieceNumbers: string[] }[] }>(
    request.post(`${API_URL}/api/v1/orders`, { headers, data: { clientPublicId, consigneeLocationPublicId: consigneePublicId, packages: [{ pieces, description: MANUAL_LANG === 'en' ? 'Test boxes' : 'Cajas de prueba' }] } }),
    'orden',
  )
  return { publicId: o.publicId, orderNumber: o.orderNumber, waybillNumber: o.waybillNumber, pieceNumbers: o.packages.flatMap((p) => p.pieceNumbers) }
}

/** Una acción de la estación de escaneo (PICKUP, ARRIVE, ROUTE, DEPART, RETURN) sobre una pieza. */
export async function scan(request: APIRequestContext, headers: Record<string, string>, action: string, code: string) {
  return ok<Record<string, unknown>>(request.post(`${API_URL}/api/v1/scan/action`, { headers, data: { action, code } }), `escaneo ${action}`)
}

/** La ficha del cliente abre todos sus paneles cerrados (arrancan plegados cada vez que se abre): se esperan a que cargue la ficha y se despliegan todos. */
export async function openClientPanels(page: Page) {
  await page.getByRole('heading', { name: 'Direcciones', exact: true }).waitFor({ timeout: 30_000 })
  const closed = page.getByRole('button', { name: 'Abrir el panel' })
  for (let i = 0; i < 20 && (await closed.count()) > 0; i++) await closed.first().click()
}

/** El administrador de la PLATAFORMA (soporte de Teikem): el único que enciende o apaga módulos y cambia el nombre de una compañía. */
export const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? process.env.TEIKEM_ADMIN_PASSWORD ?? ADMIN.password }

/**
 * Sesión del administrador de la plataforma DENTRO de la compañía de las pruebas (la del administrador de los recorridos), con verificación reciente
 * (reauth). Se pide siempre con `tenantId`: la plataforma ve todas las compañías (las que crean los humos y «Compañía nueva» también) y, sin decirle
 * cuál, el login contesta `tenant_selection` y la primera de la lista puede ser otra o estar desactivada.
 */
export async function platformToken(request: APIRequestContext, tenantId?: number): Promise<string> {
  const tid = tenantId ?? (testTenantId ??= (await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers: await apiHeaders(request) }), 'me')).tenantId)
  // un recorrido suele encender dos o tres módulos seguidos: se reutiliza la sesión un minuto para no gastar el tope de logins por minuto del API (60 por IP → 429)
  const cached = platformTokens.get(tid)
  if (cached && Date.now() - cached.at < 60_000) return cached.token
  const l = await ok<AuthResultDto>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId: tid } }), 'login de la plataforma')
  expect(l.status, `login de la plataforma: ${JSON.stringify({ ...l, tokens: undefined })}`).toBe('ok')
  const headers = { Authorization: `Bearer ${l.tokens?.accessToken ?? ''}` }
  const status = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers })).json()) as { required?: boolean; currentVersion?: string }
  if (status.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers, data: { version: status.currentVersion, lang: 'es' } })
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers, data: { password: PLATFORM.password } }), 'reautenticación de la plataforma')
  platformTokens.set(tid, { token: re.accessToken, at: Date.now() })
  return re.accessToken
}
/**
 * Abre la web como el administrador de la plataforma DENTRO de la compañía de las pruebas. No pasa por el formulario de login: la pantalla nunca pregunta la
 * compañía y el API entra a la ÚLTIMA en la que la persona trabajó (AspNetUsers.DefaultTenantId, pedido del 2026-11-11), y esa la cambia cualquier recorrido
 * que entre a otra compañía (compania-nueva.spec.ts crea una y se queda en ella: como exige segundo factor, el login siguiente de la plataforma caía en
 * «Configure la verificación en dos pasos» y nunca llegaba al Pulso). Aquí la sesión se pide al API con `tenantId` (no cambia esa «última compañía») y se deja
 * en sessionStorage, que es de donde la web la lee al cargar (src/kernel/auth/tokens.ts).
 */
export async function loginAsPlatform(page: Page, request: APIRequestContext) {
  const tid = (testTenantId ??= (await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers: await apiHeaders(request) }), 'me')).tenantId)
  const l = await ok<AuthResultDto>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId: tid } }), 'login de la plataforma')
  expect(l.status, `login de la plataforma: ${JSON.stringify({ ...l, tokens: undefined })}`).toBe('ok')
  const headers = { Authorization: `Bearer ${l.tokens?.accessToken ?? ''}` }
  const status = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers })).json()) as { required?: boolean; currentVersion?: string }
  if (status.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers, data: { version: status.currentVersion, lang: 'es' } })
  await page.goto('/login')
  await page.evaluate((tokens) => sessionStorage.setItem('teikem.auth', JSON.stringify(tokens)), l.tokens)
  await page.goto('/')
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 })
  await expect(page.locator('.stage').first()).toBeVisible({ timeout: 30_000 })
}
/** Por proceso de Playwright (cada worker tiene el suyo): la compañía de las pruebas y la última sesión de la plataforma en ella. */
let testTenantId: number | undefined
const platformTokens = new Map<number, { token: string; at: number }>()

/** Enciende módulos de la compañía de prueba. Solo la plataforma puede («Solo el administrador de la plataforma puede encender o apagar módulos.», 403 para el de la compañía). */
export async function enableModules(request: APIRequestContext, keys: string[]) {
  const token = await platformToken(request)
  for (const key of keys)
    await ok(request.put(`${API_URL}/api/v1/modules/${key}`, { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': crypto.randomUUID() }, data: { isEnabled: true } }), `encender el módulo ${key}`)
}

/** Enciende un módulo de la compañía de prueba (como la plataforma, con verificación reciente). */
export async function enableModule(request: APIRequestContext, key: string) {
  await enableModules(request, [key])
}
