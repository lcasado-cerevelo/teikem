// Lote 258 — Autorización de ventas a clientes con facturas vencidas contra el API REAL de pruebas (SIN correo: Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false;
// nunca el API del dueño). La preparación va por el API: enciende SALES_ORDERS, crea un producto con existencia en ALM-01, clientes INVENTADOS (un juego para
// escritorio y otro para móvil: así la promesa de pago de uno no destraba al otro), un reporte «Facturas abiertas» de QuickBooks SINTÉTICO (nombres inventados,
// números 2025-9xxx; nunca datos reales) que se confirma por el API, pone la COMPAÑÍA en BLOCK (al final la deja como estaba), una vendedora con el rol «Sales»
// (sin orders.overdue_override) y un supervisor con el permiso y tope de 500.
// Recorre: el bloqueo al solicitar → «Pedir autorización» con nota → la orden «Pendiente de autorización» (cuenta atrás, chip en la lista, solo lectura) → la cola de la
// vendedora; la cola del supervisor (su tope, «Puede autorizarla» / «Requiere un tope mayor»), el detalle (vencido por antigüedad, facturas más viejas), autorizar con
// promesa de pago (el 422 del tope de la promesa tal cual, luego un monto dentro del tope) → la orden ya solicitada; rechazar (motivo obligatorio) → la vendedora ve el
// motivo; retirar la solicitud; la promesa de pago en la ficha del cliente (dar con fecha y monto, revocar) y «Autorizar a vender» en Morosidad; el tope en la ficha
// del usuario; las horas de caducidad en Ajustes; y la caducidad (con E2E_SQL_DB se adelanta la caducidad por SQL y autorizar responde que caducó; sin la variable
// ese paso se salta). Escritorio y móvil (360 px, sin scroll horizontal), claro/oscuro y es/en.
// Capturas: docs/manual/frontend/img/l258-web-*.png (escritorio) y l258-web-movil-*.png (móvil).
// Correr: API_URL=http://localhost:5000 npx playwright test lote258-autorizacion-ventas --project escritorio --project movil --trace off
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { manualLang, manualTarget } from './manualLang'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok, tenantDay } from './staffHelpers'
import { releaseTurn, takeTurn } from './turnHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(300_000)
test.describe.configure({ mode: 'serial' })

const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }
const SQL_DB = process.env.E2E_SQL_DB
/** Una sola preparación por corrida: los trabajadores de Playwright son hijos del mismo proceso (process.ppid). */
const SHARED = join(tmpdir(), `teikem-l258-${process.ppid}`)

interface Client {
  publicId: string
  name: string
}
interface ClientSet {
  /** Token único de sus nombres (buscador de la cola). */
  token: string
  alfa: Client
  gama: Client
  beta: Client
  delta: Client
  eps: Client
}
interface Person {
  email: string
  id: number
  name: string
}
interface Seed {
  sfx: string
  warehouse: string
  product: string
  sets: Record<'d' | 'm', ClientSet>
  seller: Person
  sup: Person
  /** El reporte «Facturas abiertas» de este recorrido (se confirma al empezar cada tamaño). */
  csv: string
  origMode: string
}
let seed: Seed

// ------------------------------------------------------------------ preparación (API)

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }), 'reautenticación de la plataforma')
  return re.accessToken
}

const mdy = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`

function sql(query: string) {
  const args = ['-S', process.env.E2E_SQL_SERVER ?? 'localhost,1433', '-C', '-I', '-b', '-d', SQL_DB!, '-Q', query]
  if (process.env.E2E_SQL_USER) args.push('-U', process.env.E2E_SQL_USER, '-P', process.env.E2E_SQL_PASSWORD ?? '')
  else args.push('-E')
  execFileSync(process.env.E2E_SQLCMD ?? 'sqlcmd', args)
}

async function createSeed(request: APIRequestContext): Promise<Seed> {
  const headers = await apiHeaders(request)
  const sfx = `A${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  const ptok = await platformToken(request, me.tenantId)
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), 'encender SALES_ORDERS')

  // producto con existencia en el almacén principal (posición propia)
  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `Z${sfx}`.slice(0, 10), name: `Autoriza ${sfx}`, zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `AU-${sfx}` } }), 'posición')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `L258${sfx}`, name: `Guantes de prueba ${sfx}`, brand: 'AUTORIZA258', purchaseCost: 4, salePrice: 12.5 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 900, reason: 'FOUND', notes: 'recorrido L258' } }), 'existencia')

  // clientes inventados: un juego por proyecto (d = escritorio, m = móvil)
  const mk = async (name: string): Promise<Client> => {
    const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name, paymentTerm: 'NET30', creditLimit: 5000, contract: { startDate: '2026-01-01' } } }), `cliente ${name}`)
    return { publicId: c.publicId, name }
  }
  const sets = {} as Record<'d' | 'm', ClientSet>
  for (const p of ['d', 'm'] as const) {
    const token = `${sfx}${p.toUpperCase()}`
    sets[p] = {
      token,
      alfa: await mk(`Farmacia Alfa Autoriza ${token}`),
      gama: await mk(`Botica Gama Grande ${token}`),
      beta: await mk(`Colmado Beta Retira ${token}`),
      delta: await mk(`Tienda Delta Promesa ${token}`),
      eps: await mk(`Drogueria Epsilon Caduca ${token}`),
    }
  }

  // el reporte «Facturas abiertas» SINTÉTICO: dos facturas vencidas por cliente (90 y 15 días) y una por vencer
  const up = (s: string) => s.toUpperCase()
  let csv = ',"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"\r\n'
  let grand = 0
  let n = 0
  for (const set of Object.values(sets))
    for (const c of [set.alfa, set.gama, set.beta, set.delta, set.eps]) {
      const name = up(c.name)
      const rows = [
        `,"Invoice","${mdy(tenantDay(-120))}","2025-9${String(++n).padStart(3, '0')}",,"${name}","Net 30","${mdy(tenantDay(-90))}",,"90",300.00`,
        `,"Invoice","${mdy(tenantDay(-45))}","2025-9${String(++n).padStart(3, '0')}",,"${name}","Net 30","${mdy(tenantDay(-15))}",,"15",45.00`,
        `,"Invoice","${mdy(tenantDay(-5))}","2025-9${String(++n).padStart(3, '0')}",,"${name}","Net 30","${mdy(tenantDay(25))}",,,80.00`,
      ]
      csv += `"${name}",,,,,,,,,,\r\n${rows.join('\r\n')}\r\n"Total ${name}",,,,,,,,,,425.00\r\n`
      grand += 425
    }
  csv += `"TOTAL",,,,,,,,,,${grand.toFixed(2)}\r\n`
  // el modo del bloqueo de la compañía antes del recorrido (cada tamaño lo pone en BLOCK al empezar y lo devuelve al terminar)
  const settings = await ok<{ overdueGuardMode: string }>(request.get(`${API_URL}/api/v1/tenant/settings`, { headers }), 'ajustes')

  // la vendedora (rol «Sales», sin orders.overdue_override) y el supervisor (los permisos de «Sales» + ver las órdenes de todos + autorizar el vencido + ver el análisis; tope 500)
  const roles = await ok<{ name: string; permissions: string[] }[]>(request.get(`${API_URL}/api/v1/roles`, { headers }), 'roles')
  const salesPerms = roles.find((r) => r.name === 'Sales')?.permissions ?? ['sales.view', 'sales.create', 'clients.read', 'products.view', 'warehouses.view']
  expect(salesPerms).not.toContain('orders.overdue_override')
  // desde el 2026-12-15 cada vendedor ve solo sus órdenes: sin este permiso el supervisor no abriría la de Vera (404)
  expect(salesPerms).not.toContain('sales.viewall')
  const supRole = `Supervisa vencido L258 ${sfx}`
  await ok(request.post(`${API_URL}/api/v1/roles`, { headers, data: { name: supRole, permissions: [...new Set([...salesPerms, 'sales.viewall', 'orders.overdue_override', 'sales.analysis.view'])] } }), 'rol del supervisor')
  const mkUser = async (email: string, fullName: string, role: string): Promise<Person> => {
    const u = await ok<{ user: { id: number } }>(request.post(`${API_URL}/api/v1/users`, { headers, data: { email, fullName, password: ADMIN.password, roles: [role] } }), fullName)
    return { email, id: u.user.id, name: fullName }
  }
  const seller = await mkUser(`vera.l258.${sfx.toLowerCase()}@teikem.local`, `Vera Vendedora ${sfx}`, 'Sales')
  const sup = await mkUser(`sergio.l258.${sfx.toLowerCase()}@teikem.local`, `Sergio Supervisor ${sfx}`, supRole)
  await ok(request.put(`${API_URL}/api/v1/users/${sup.id}/overdue-auth-limit`, { headers, data: { maxAmount: 500 } }), 'tope del supervisor')

  return { sfx, warehouse: wh.publicId, product: prod.product.publicId, sets, seller, sup, csv, origMode: settings.overdueGuardMode }
}

/** La preparación la hace el primer trabajador que llega (mkdir es atómico); los demás esperan su resultado. */
async function sharedSeed(request: APIRequestContext): Promise<Seed> {
  const file = join(SHARED, 'seed.json')
  const failed = join(SHARED, 'error.txt')
  let mine = false
  try {
    mkdirSync(SHARED)
    mine = true
  } catch {
    mine = false
  }
  if (mine) {
    try {
      const s = await createSeed(request)
      writeFileSync(file, JSON.stringify(s))
      return s
    } catch (e) {
      writeFileSync(failed, String(e))
      throw e
    }
  }
  for (let i = 0; i < 600; i++) {
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Seed
    if (existsSync(failed)) throw new Error(`la preparación compartida falló: ${readFileSync(failed, 'utf8')}`)
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error('la preparación compartida no terminó en 10 minutos')
}

test.beforeAll(async ({ request }, info) => {
  // la foto de cobros y el modo del bloqueo son de toda la compañía: se turna con el recorrido del Lote 257, que confirma su propio reporte
  info.setTimeout(1_800_000)
  await takeTurn('cuentas-por-cobrar')
  seed = await sharedSeed(request)
  const headers = await apiHeaders(request)
  // el reporte de este recorrido como la foto vigente (el del 257 pudo reemplazarla entre los dos tamaños; el mismo archivo reemplaza su propio lote)
  const imp = await ok<{ dryRun: boolean }>(
    request.post(`${API_URL}/api/v1/receivables/import`, { headers, multipart: { file: { name: `Open Invoices L258 ${seed.sfx}.csv`, mimeType: 'text/csv', buffer: Buffer.from(seed.csv, 'latin1') }, dryRun: 'false', cutoffDate: tenantDay(0) } }),
    'confirmar el reporte',
  )
  expect(imp.dryRun).toBe(false)
  // la compañía en BLOCK con 48 h de caducidad
  await ok(request.put(`${API_URL}/api/v1/tenant/settings`, { headers, data: { overdueGuardMode: 'BLOCK', authRequestExpiryHours: 48 } }), 'compañía en BLOCK')
})

/** Cada tamaño deja el modo del bloqueo de la compañía como estaba y suelta el turno. */
test.afterAll(async ({ request }) => {
  if (seed) await request.put(`${API_URL}/api/v1/tenant/settings`, { headers: await apiHeaders(request), data: { overdueGuardMode: seed.origMode } })
  releaseTurn('cuentas-por-cobrar')
})

async function tokenOf(request: APIRequestContext, email: string): Promise<Record<string, string>> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), `login de ${email}`)
  return { Authorization: `Bearer ${l.tokens.accessToken}` }
}

/** Borrador de la vendedora (la dueña de la orden) con N piezas para el cliente. */
async function draftOrder(request: APIRequestContext, sellerHeaders: Record<string, string>, clientPublicId: string, qty: number): Promise<{ publicId: string; number: string }> {
  return ok<{ publicId: string; number: string }>(
    request.post(`${API_URL}/api/v1/sales-orders`, { headers: sellerHeaders, data: { warehousePublicId: seed.warehouse, clientPublicId, lines: [{ productPublicId: seed.product, quantity: qty }] } }),
    'borrador',
  )
}

async function askAuthorization(request: APIRequestContext, sellerHeaders: Record<string, string>, orderPublicId: string, note: string): Promise<{ publicId: string }> {
  return ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders/${orderPublicId}/request-authorization`, { headers: sellerHeaders, data: { note } }), 'pedir autorización')
}

// ------------------------------------------------------------------ ayudas de pantalla

async function loginAs(page: Page, email: string) {
  // otra persona en la misma ventana: se cierra la sesión anterior (cookies y almacenamiento) antes de entrar
  await page.context().clearCookies()
  if (page.url().startsWith('http')) await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
  if (new URL(page.url()).pathname === '/select-tenant') await page.locator('.tenant-list button').first().click()
  await page.waitForURL((url) => url.pathname === '/')
}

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
      if (el.parentElement?.closest('.seg, svg, .sr-only, .sa-scroll')) return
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

/**
 * Captura de un elemento (con la ventana alta para que quepa entero) o de la página completa (el shell desplaza dentro de su panel: se mide lo que falta y se
 * agranda la ventana). Con MANUAL_LANG=en la foto sale en inglés (manualLang).
 */
async function snap(page: Page, name: string, opts: { target?: Locator; tall?: number } = {}) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.mouse.move(0, 0)
  const size = page.viewportSize()!
  const file = `${IMG_DIR}${name}.png`
  if (opts.target) {
    if (opts.tall) await page.setViewportSize({ width: size.width, height: opts.tall })
    await opts.target.scrollIntoViewIfNeeded()
    const target = await manualTarget(opts.target)
    await manualLang(page, 'en', file)
    await target.screenshot({ path: file, animations: 'disabled', caret: 'hide' })
    await manualLang(page, 'es')
    if (opts.tall) await page.setViewportSize(size)
    return
  }
  await page.evaluate(() => document.querySelectorAll('*').forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0 }))
  const need = await page.evaluate(() => {
    let extra = 0
    document.querySelectorAll('*').forEach((el) => {
      const oy = getComputedStyle(el).overflowY
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight - el.clientHeight > extra && el.clientHeight > 200) extra = el.scrollHeight - el.clientHeight
    })
    return Math.ceil(window.innerHeight + extra + 16)
  })
  await page.setViewportSize({ width: size.width, height: Math.min(Math.max(need, size.height), size.width < 500 ? 3200 : 4000) })
  await page.waitForTimeout(300)
  await manualLang(page, 'en', file)
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled', caret: 'hide' })
  await manualLang(page, 'es')
  await page.setViewportSize(size)
}

/** Fila (escritorio) o tarjeta (móvil) de una tabla del kit que contiene el texto. */
const item = (scope: Locator | Page, isMobile: boolean, text: string | RegExp) => (isMobile ? scope.locator('.dt-card', { hasText: text }) : scope.locator('tbody tr', { hasText: text }))
const toast = (page: Page, text: string | RegExp) => page.locator('.toast.on', { hasText: text })

/** Estado que pasa de una prueba a la siguiente (mismo proyecto, en fila). */
const state: { alfaOrder?: { publicId: string; number: string }; gamaOrder?: { publicId: string; number: string } } = {}

// ------------------------------------------------------------------ recorrido

test('Vendedora: bloqueo → «Pedir autorización» → orden pendiente (chip, cuenta atrás, solo lectura) → su cola; retirar la solicitud', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l258-web-movil' : 'l258-web'
  const set = seed.sets[isMobile ? 'm' : 'd']
  const sh = await tokenOf(request, seed.seller.email)
  const order = await draftOrder(request, sh, set.alfa.publicId, 2)
  state.alfaOrder = order
  await loginAs(page, seed.seller.email)
  await setLook(page, 'es', 'light')

  // ---- la ventana del borrador: «Solicitar…» → el bloqueo con «Pedir autorización»
  await page.goto(`/sales-orders?order=${order.publicId}`)
  const draft = page.getByRole('dialog', { name: `Orden ${order.number} (borrador)`, exact: true })
  await expect(draft).toBeVisible({ timeout: 30_000 })
  await draft.getByRole('button', { name: 'Solicitar…' }).click()
  const check = page.getByRole('dialog', { name: `Solicitar la orden ${order.number}`, exact: true })
  const blocked = check.getByTestId('overdue-blocked')
  await expect(blocked).toContainText('El cliente tiene 345.00 vencido (la factura más vieja lleva 90 días).', { timeout: 30_000 })
  await expect(blocked).toContainText('Puede pedir autorización')
  await expect(check.getByRole('button', { name: 'Autorizar y solicitar' })).toHaveCount(0)
  await expect(check.getByRole('button', { name: 'Solicitar y reservar' })).toBeDisabled()
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-bloqueo-pedir`, { target: check, tall: 1600 })
  await blocked.getByRole('button', { name: 'Pedir autorización' }).click()
  const ask = page.getByRole('dialog', { name: `Pedir autorización para la orden ${order.number}`, exact: true })
  await ask.getByLabel('Nota para quien autoriza (opcional)').fill('El cliente paga el viernes')
  if (!isMobile) await snap(page, `${tag}-pedir-dialogo`, { target: ask })
  await ask.getByRole('button', { name: 'Pedir autorización' }).click()
  await expect(toast(page, `Se pidió la autorización de la orden ${order.number}.`)).toHaveCount(1, { timeout: 20_000 })

  // ---- la orden pendiente: en solo lectura con el chip, la cuenta atrás, la nota y «Retirar solicitud»
  const view = page.getByRole('dialog', { name: `Orden ${order.number}`, exact: true })
  const banner = view.getByTestId('order-auth')
  await expect(banner).toContainText('Pendiente de autorización', { timeout: 30_000 })
  await expect(banner).toContainText(/Vence en (1 d 2\d h|2 d 0 h)/)
  await expect(banner).toContainText('Nota: El cliente paga el viernes')
  await expect(banner.getByRole('button', { name: 'Retirar solicitud' })).toBeVisible()
  await expect(view.getByRole('button', { name: 'Solicitar…' })).toHaveCount(0)
  if (isMobile) await expectNoHorizontalScroll(page)
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  await snap(page, `${tag}-orden-pendiente`, { target: view, tall: 2000 })
  if (!isMobile) {
    for (const [lang, theme] of [
      ['es', 'dark'],
      ['en', 'light'],
    ] as const) {
      await setLook(page, lang, theme)
      await page.goto(`/sales-orders?order=${order.publicId}`)
      const v = page.getByRole('dialog', { name: lang === 'es' ? `Orden ${order.number}` : `Order ${order.number}`, exact: true })
      await expect(v.getByTestId('order-auth')).toContainText(lang === 'es' ? 'Pendiente de autorización' : 'Pending authorization', { timeout: 30_000 })
      await snap(page, `${tag}-orden-pendiente-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`, { target: v, tall: 2000 })
    }
    await setLook(page, 'es', 'light')
    await page.goto(`/sales-orders?order=${order.publicId}`)
  }
  await page.keyboard.press('Escape')

  // ---- la lista: el chip «Pendiente de autorización»
  await page.goto('/sales-orders')
  await page.getByPlaceholder('Buscar por número, cliente o producto').fill(order.number)
  const listRow = item(page, isMobile, order.number)
  await expect(listRow).toContainText('Pendiente de autorización', { timeout: 30_000 })
  if (isMobile) await expectNoHorizontalScroll(page)

  // ---- «Pendientes de autorización» de la vendedora: las suyas
  await page.goto('/sales-orders?tab=authorizations')
  await expect(page.getByRole('tab', { name: 'Pendientes de autorización' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Aquí ve las solicitudes de autorización que usted pidió')).toBeVisible()
  const mine = item(page, isMobile, order.number)
  await expect(mine).toContainText('Pendiente', { timeout: 30_000 })
  await expect(mine).toContainText('El cliente paga el viernes')
  await expect(page.getByRole('switch', { name: 'Solo las que pedí' })).toHaveCount(0)
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-cola-vendedora`)

  // ---- retirar: la orden vuelve a ser un borrador editable
  const beta = await draftOrder(request, sh, set.beta.publicId, 3)
  await askAuthorization(request, sh, beta.publicId, 'Lo hablo con el cliente')
  await page.goto(`/sales-orders?order=${beta.publicId}`)
  const bv = page.getByRole('dialog', { name: `Orden ${beta.number}`, exact: true })
  await bv.getByTestId('order-auth').getByRole('button', { name: 'Retirar solicitud' }).click()
  const wd = page.getByRole('dialog', { name: `¿Retirar la solicitud de autorización de la orden ${beta.number}?`, exact: true })
  await wd.getByRole('button', { name: 'Retirar solicitud' }).click()
  await expect(toast(page, `Se retiró la solicitud de autorización de la orden ${beta.number}.`)).toHaveCount(1, { timeout: 20_000 })
  const bd = page.getByRole('dialog', { name: `Orden ${beta.number} (borrador)`, exact: true })
  await expect(bd.getByTestId('order-auth')).toContainText('La solicitud de autorización se retiró', { timeout: 30_000 })
  await expect(bd.getByRole('button', { name: 'Solicitar…' })).toBeVisible()
})

test('Supervisor: la cola con su tope, el detalle, el 422 del tope de la promesa, autorizar con promesa → orden solicitada; «Requiere un tope mayor» y rechazar', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l258-web-movil' : 'l258-web'
  const set = seed.sets[isMobile ? 'm' : 'd']
  const sh = await tokenOf(request, seed.seller.email)
  const alfa = state.alfaOrder!
  const gama = await draftOrder(request, sh, set.gama.publicId, 60)
  await askAuthorization(request, sh, gama.publicId, 'Pedido grande de fin de mes')
  state.gamaOrder = gama
  await loginAs(page, seed.sup.email)
  await setLook(page, 'es', 'light')

  // ---- la cola: el tope propio y lo que puede hacer en cada fila
  await page.goto('/sales-orders?tab=authorizations')
  await expect(page.getByText('Su tope de autorización: $500.00')).toBeVisible({ timeout: 30_000 })
  await page.getByPlaceholder('Buscar por orden o cliente').fill(set.token)
  const rowA = item(page, isMobile, alfa.number)
  const rowG = item(page, isMobile, gama.number)
  await expect(rowA).toContainText('Puede autorizarla', { timeout: 30_000 })
  await expect(rowA).toContainText('Vera Vendedora')
  await expect(rowA).toContainText('90 días')
  await expect(rowG).toContainText('Requiere un tope mayor')
  await expect(rowG).toContainText('Pedido grande de fin de mes')
  if (!isMobile) expect((await rowA.boundingBox())!.height, 'alto de la fila de la cola').toBeLessThanOrEqual(110)
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-cola-es-claro`)
  for (const [lang, theme] of (isMobile ? [['en', 'dark']] : [['es', 'dark'], ['en', 'light'], ['en', 'dark']]) as ['es' | 'en', 'light' | 'dark'][]) {
    await setLook(page, lang, theme)
    await page.goto('/sales-orders?tab=authorizations')
    await page.getByPlaceholder(lang === 'es' ? 'Buscar por orden o cliente' : 'Search by order or client').fill(set.token)
    await expect(item(page, isMobile, gama.number)).toContainText(lang === 'es' ? 'Requiere un tope mayor' : 'Requires a higher limit', { timeout: 30_000 })
    if (isMobile) await expectNoHorizontalScroll(page)
    await snap(page, `${tag}-cola-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`)
  }
  await setLook(page, 'es', 'light')

  // ---- el detalle de Alfa: vencido por antigüedad, facturas más viejas, límite de crédito y su tope
  await page.goto('/sales-orders?tab=authorizations')
  await page.getByPlaceholder('Buscar por orden o cliente').fill(set.token)
  await item(page, isMobile, alfa.number).first().click()
  const det = page.getByRole('dialog', { name: `Solicitud de autorización · orden ${alfa.number}`, exact: true })
  const body = det.getByTestId('auth-detail')
  await expect(body).toContainText('Vencido del cliente hoy por antigüedad: $345.00', { timeout: 30_000 })
  await expect(body).toContainText('Facturas vencidas más viejas (2)')
  await expect(body).toContainText('$5,000.00')
  await expect(body.locator('.sau-facts')).toContainText('Su tope$500.00')
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-detalle`, { target: det, tall: 2400 })

  // ---- autorizar con promesa: el 422 del tope de la promesa sale tal cual; con un monto dentro del tope pasa
  await det.getByRole('button', { name: 'Autorizar' }).click()
  const appr = page.getByRole('dialog', { name: `Autorizar la orden ${alfa.number}`, exact: true })
  await appr.getByLabel('Comentario (opcional)').fill('Paga el viernes; lo hablé con el dueño')
  await appr.getByRole('switch', { name: /Autorizar también a/ }).check()
  await appr.getByRole('button', { name: 'Continuar' }).click()
  await expect(appr).toContainText('Indique hasta qué fecha se autoriza al cliente.')
  await expect(appr).toContainText('Indique hasta qué monto se autoriza al cliente.')
  const until = appr.getByLabel('Hasta la fecha (inclusive)')
  await until.fill(tenantDay(10))
  await until.press('Tab')
  await appr.getByLabel('Hasta el monto').fill('900')
  await expect(appr).toContainText('pasa de su tope de $500.00')
  await appr.getByRole('button', { name: 'Continuar' }).click()
  await expect(appr.getByRole('status')).toContainText(`¿Autorizar y solicitar la orden ${alfa.number}?`)
  if (!isMobile) await snap(page, `${tag}-autorizar-confirmar`, { target: appr })
  await appr.getByRole('button', { name: 'Sí, autorizar y solicitar' }).click()
  await expect(appr).toContainText('El total de la promesa (900.00) pasa de su tope de autorización (500.00). Pídale a alguien con un tope mayor.', { timeout: 30_000 })
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-autorizar-tope`, { target: appr, tall: 1800 })
  await appr.getByLabel('Hasta el monto').fill('400')
  await appr.getByRole('button', { name: 'Continuar' }).click()
  await appr.getByRole('button', { name: 'Sí, autorizar y solicitar' }).click()
  await expect(toast(page, `Se autorizó y se solicitó la orden ${alfa.number}.`)).toHaveCount(1, { timeout: 30_000 })
  // la orden ya solicitada, con quién la autorizó
  const done = page.getByRole('dialog', { name: `Orden ${alfa.number}`, exact: true })
  await expect(done.getByTestId('order-auth')).toContainText(`Vencido autorizado por ${seed.sup.name}`, { timeout: 30_000 })
  await expect(done).toContainText('Solicitada')
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  await snap(page, `${tag}-orden-autorizada`, { target: done, tall: 2000 })
  await page.keyboard.press('Escape')

  // ---- Gama: «Requiere un tope mayor» (Autorizar apagado) y rechazar con motivo obligatorio
  await page.goto('/sales-orders?tab=authorizations')
  await page.getByPlaceholder('Buscar por orden o cliente').fill(set.token)
  await item(page, isMobile, gama.number).first().click()
  const gd = page.getByRole('dialog', { name: `Solicitud de autorización · orden ${gama.number}`, exact: true })
  await expect(gd).toContainText('pasa de su tope de autorización ($500.00)', { timeout: 30_000 })
  await expect(gd.getByRole('button', { name: 'Autorizar' })).toBeDisabled()
  if (!isMobile) await snap(page, `${tag}-tope-mayor`, { target: gd, tall: 2400 })
  await gd.getByRole('button', { name: 'Rechazar' }).click()
  const rej = page.getByRole('dialog', { name: `Rechazar la autorización de la orden ${gama.number}`, exact: true })
  await rej.getByRole('button', { name: 'Rechazar' }).click()
  await expect(rej).toContainText('Escriba el motivo del rechazo.')
  await rej.getByLabel('Motivo del rechazo').fill('Que pague la factura de agosto primero')
  if (!isMobile) await snap(page, `${tag}-rechazar`, { target: rej })
  await rej.getByRole('button', { name: 'Rechazar' }).click()
  await expect(toast(page, `Se rechazó la solicitud de la orden ${gama.number}.`)).toHaveCount(1, { timeout: 20_000 })
  await page.keyboard.press('Escape')
  // «Todas»: la autorizada y la rechazada con su estado
  await page.getByLabel('Estado').selectOption('ALL')
  await expect(item(page, isMobile, alfa.number)).toContainText('Autorizada', { timeout: 30_000 })
  await expect(item(page, isMobile, gama.number)).toContainText('Rechazada')
})

test('Vendedora: ve el motivo del rechazo en su orden', async ({ page, isMobile }) => {
  const tag = isMobile ? 'l258-web-movil' : 'l258-web'
  const gama = state.gamaOrder!
  await loginAs(page, seed.seller.email)
  await setLook(page, 'es', 'light')
  await page.goto(`/sales-orders?order=${gama.publicId}`)
  const d = page.getByRole('dialog', { name: `Orden ${gama.number} (borrador)`, exact: true })
  const b = d.getByTestId('order-auth')
  await expect(b).toContainText(`Autorización rechazada por ${seed.sup.name}`, { timeout: 30_000 })
  await expect(b).toContainText('Motivo: Que pague la factura de agosto primero')
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-orden-rechazada`, { target: b })
})

test('Administrador: promesa de pago en la ficha (dar y revocar) y en Morosidad, tope en la ficha del usuario y horas de caducidad', async ({ page, isMobile }) => {
  const tag = isMobile ? 'l258-web-movil' : 'l258-web'
  const set = seed.sets[isMobile ? 'm' : 'd']
  await login(page)
  await setLook(page, 'es', 'light')

  // ---- ficha de Delta: «Promesa de pago» → dar (fecha y monto obligatorios) → vigente → revocar
  await page.goto(`/catalog/clients?client=${set.delta.publicId}`)
  const head = page.getByRole('heading', { name: 'Promesa de pago' })
  await expect(head).toBeVisible({ timeout: 30_000 })
  await head.click()
  const pp = page.getByTestId('client-promise')
  await expect(pp).toContainText('El cliente no tiene una promesa de pago vigente.', { timeout: 30_000 })
  await pp.getByRole('button', { name: 'Autorizar a vender hasta…' }).click()
  const gdlg = page.getByRole('dialog', { name: `Autorizar a vender a ${set.delta.name}`, exact: true })
  await gdlg.getByRole('button', { name: 'Autorizar', exact: true }).click()
  await expect(gdlg).toContainText('Indique hasta qué fecha se autoriza al cliente.')
  await expect(gdlg).toContainText('Indique hasta qué monto se autoriza al cliente.')
  const until = gdlg.getByLabel('Hasta la fecha (inclusive)')
  await until.fill(tenantDay(14))
  await until.press('Tab')
  await gdlg.getByLabel('Hasta el monto').fill('300')
  await gdlg.getByLabel('Nota (opcional)').fill('Paga el día 15')
  if (!isMobile) await snap(page, `${tag}-promesa-dar`, { target: gdlg })
  await gdlg.getByRole('button', { name: 'Autorizar', exact: true }).click()
  await expect(toast(page, 'quedó autorizado a vender con la promesa de pago')).toHaveCount(1, { timeout: 20_000 })
  await expect(pp).toContainText('Monto $300.00 · usado $0.00 · le quedan $300.00', { timeout: 30_000 })
  await expect(pp).toContainText('Nota: Paga el día 15')
  await pp.scrollIntoViewIfNeeded()
  if (isMobile) await expectNoHorizontalScroll(page)
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  const promisePanel = page.locator('section.kit-panel').filter({ has: page.getByRole('heading', { name: 'Promesa de pago' }) })
  await snap(page, `${tag}-promesa`, { target: promisePanel, tall: 2400 })
  if (!isMobile) {
    await setLook(page, 'es', 'dark')
    await page.goto(`/catalog/clients?client=${set.delta.publicId}`)
    await page.getByRole('heading', { name: 'Promesa de pago' }).click()
    await expect(page.getByTestId('client-promise')).toContainText('Monto $300.00', { timeout: 30_000 })
    await snap(page, `${tag}-promesa-oscuro`, { target: page.locator('section.kit-panel').filter({ has: page.getByRole('heading', { name: 'Promesa de pago' }) }), tall: 2400 })
    await setLook(page, 'es', 'light')
    await page.goto(`/catalog/clients?client=${set.delta.publicId}`)
    await page.getByRole('heading', { name: 'Promesa de pago' }).click()
  }
  const pp2 = page.getByTestId('client-promise')
  await pp2.getByRole('button', { name: 'Revocar' }).click()
  const rv = page.getByRole('dialog', { name: '¿Revocar la promesa de pago?' })
  await rv.getByLabel('Motivo (opcional)').fill('No cumplió el pago')
  await rv.getByRole('button', { name: 'Revocar' }).click()
  await expect(toast(page, 'Se revocó la promesa de pago.')).toHaveCount(1, { timeout: 20_000 })
  await expect(pp2).toContainText('El cliente no tiene una promesa de pago vigente.', { timeout: 30_000 })
  await expect(pp2).toContainText('Revocada')
  await expect(pp2).toContainText('No cumplió el pago')

  // ---- Morosidad: el detalle de Alfa con su promesa vigente (la del supervisor) y «Autorizar a vender»
  await page.goto(`/analytics/sales?tab=receivables&arClient=${set.alfa.publicId}`)
  const detail = page.locator('.arx-detail')
  await expect(detail.getByTestId('ar-promise')).toContainText('Promesa de pago vigente hasta', { timeout: 30_000 })
  await expect(detail.getByTestId('ar-promise')).toContainText('$400.00')
  await detail.getByRole('button', { name: 'Autorizar a vender' }).click()
  const mdlg = page.getByRole('dialog', { name: `Autorizar a vender a ${set.alfa.name}`, exact: true })
  await expect(mdlg).toContainText('la nueva la reemplaza')
  await expect(mdlg).toContainText('Usted no tiene tope de autorización (sin límite).')
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-morosidad-autorizar`, { target: mdlg })
  await mdlg.getByRole('button', { name: 'Cancelar' }).click()

  // ---- Sistema → Roles y usuarios → ficha del supervisor: «Tope de autorización de ventas con vencido»
  await page.goto('/system/users')
  await page.getByRole('tab', { name: 'Usuarios' }).click()
  await page.getByPlaceholder('Buscar por nombre o correo…').fill(seed.sup.name)
  const urow = item(page, isMobile, seed.sup.name)
  await expect(urow).toHaveCount(1, { timeout: 30_000 })
  await urow.getByRole('button', { name: 'Editar' }).click()
  const udlg = page.getByRole('dialog', { name: 'Editar usuario' })
  const lim = udlg.getByTestId('user-auth-limit')
  await expect(lim).toContainText('Tope actual: $500.00', { timeout: 30_000 })
  if (!isMobile) {
    await lim.getByLabel('Nuevo tope').fill('0')
    await lim.getByRole('button', { name: 'Guardar tope' }).click()
    await expect(lim).toContainText('El tope de autorización debe ser mayor que 0, hasta 100,000,000, con dos decimales.')
    await lim.getByLabel('Nuevo tope').fill('600')
    await lim.getByRole('button', { name: 'Guardar tope' }).click()
    await expect(lim).toContainText('Tope actual: $600.00', { timeout: 20_000 })
    await lim.getByLabel('Nuevo tope').fill('500')
    await lim.getByRole('button', { name: 'Guardar tope' }).click()
    await expect(lim).toContainText('Tope actual: $500.00', { timeout: 20_000 })
  }
  // solo la ficha (el diálogo): la cabecera de «Roles y usuarios» (.act / .seg) ya se sale a 360 px desde antes de este lote (reportado aparte)
  if (isMobile) await expectNoHorizontalScroll(page, '.scrim *')
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  await snap(page, `${tag}-usuario-tope`, { target: udlg, tall: 1600 })
  await page.keyboard.press('Escape')

  // ---- Ajustes → Operación → Clientes con facturas vencidas: horas de caducidad (se valida y no se cambia)
  await page.goto('/system/settings?tab=ops')
  const setPanel = page.locator('section.kit-panel').filter({ has: page.getByRole('heading', { name: 'Clientes con facturas vencidas' }) })
  await expect(setPanel).toBeVisible({ timeout: 30_000 })
  const hours = setPanel.getByLabel('Horas para que caduque una solicitud de autorización')
  await expect(hours).toHaveValue('48')
  await setPanel.scrollIntoViewIfNeeded()
  if (!isMobile) {
    await hours.fill('800')
    await setPanel.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(setPanel).toContainText('Escriba un número entero de horas entre 1 y 720.')
    await hours.fill('48')
    await expect(setPanel.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()
  }
  if (isMobile) await expectNoHorizontalScroll(page, '.kit-panel:has(#set-ovd-mode) *')
  await snap(page, `${tag}-ajustes-caducidad`, { target: setPanel, tall: 2200 })
})

test('Caducidad: una solicitud vencida no se autoriza y la vendedora la ve caducada (con E2E_SQL_DB)', async ({ page, request, isMobile }) => {
  test.skip(!SQL_DB, 'sin E2E_SQL_DB no se puede adelantar la caducidad (la cubren las pruebas de vitest y xunit)')
  const tag = isMobile ? 'l258-web-movil' : 'l258-web'
  const set = seed.sets[isMobile ? 'm' : 'd']
  const sh = await tokenOf(request, seed.seller.email)
  const order = await draftOrder(request, sh, set.eps.publicId, 2)
  const req = await askAuthorization(request, sh, order.publicId, 'Se me pasó')
  sql(`UPDATE dbo.SalesOrderAuthRequest SET ExpiresAtUtc = DATEADD(minute, -5, SYSUTCDATETIME()) WHERE PublicId = '${req.publicId}'`)

  // el administrador intenta autorizarla: caducó
  await login(page)
  await setLook(page, 'es', 'light')
  await page.goto(`/sales-orders?tab=authorizations&request=${req.publicId}`)
  const det = page.getByRole('dialog', { name: `Solicitud de autorización · orden ${order.number}`, exact: true })
  await expect(det).toContainText('Caducó', { timeout: 30_000 })
  await det.getByRole('button', { name: 'Autorizar' }).click()
  const appr = page.getByRole('dialog', { name: `Autorizar la orden ${order.number}`, exact: true })
  await appr.getByRole('button', { name: 'Continuar' }).click()
  await appr.getByRole('button', { name: 'Sí, autorizar y solicitar' }).click()
  await expect(appr).toContainText('La solicitud de autorización caducó: el vendedor puede volver a pedirla.', { timeout: 30_000 })
  await page.keyboard.press('Escape')

  // la vendedora: la orden vuelve a ser editable y dice que caducó
  await loginAs(page, seed.seller.email)
  await page.goto(`/sales-orders?order=${order.publicId}`)
  const d = page.getByRole('dialog', { name: `Orden ${order.number} (borrador)`, exact: true })
  await expect(d.getByTestId('order-auth')).toContainText('caducó', { timeout: 30_000 })
  await expect(d.getByTestId('order-auth')).toContainText('puede volver a pedir autorización')
  await snap(page, `${tag}-caducada`, { target: d.getByTestId('order-auth') })
})
