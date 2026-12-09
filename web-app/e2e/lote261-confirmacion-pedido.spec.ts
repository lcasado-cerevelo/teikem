// Lote 261 — Confirmación del envío del pedido de venta, contra el API REAL de pruebas (SIN correo: Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false;
// nunca el API del dueño). La preparación va por el API: enciende SALES_ORDERS, crea un producto con existencia en ALM-01, un cliente INVENTADO de contado y un
// vendedor con el rol «Sales» (sin MFA). Cada pedido es un borrador ya listo (cliente, producto, recogido) creado por el API a nombre del vendedor; la pantalla lo
// retoma en el paso «Autorización» (`/sales-orders/new-order?order=`).
// Recorre: el administrador escoge el modo en Seguridad y auditoría → Sesiones y MFA → «Confirmación del envío del pedido» (guardar y recargar) y el vendedor
// envía un pedido en cada modo: ALWAYS pide la contraseña; WINDOW pide la contraseña en el primero y el segundo sale sin pedir nada («Verificado hasta las HH:MM»,
// la orden dice «Confirmado con la verificación de la sesión»); TRUSTED_NETWORK desde loopback (nunca está en una red de confianza) pide la contraseña como
// siempre, y la política avisa que la función está apagada en el servidor y que no hay IPs preferidas. Escritorio y móvil (360 px, sin scroll horizontal);
// claro/oscuro y es/en en las capturas principales. Al final deja la compañía en ALWAYS.
// Los dos proyectos cambian el mismo ajuste de la compañía: cada prueba toma un candado compartido (mkdir atómico) para no pisarse aunque corran a la vez.
// Capturas: docs/manual/frontend/img/l261-web-*.png (escritorio) y l261-web-movil-*.png (móvil).
// Correr: API_URL=http://localhost:5000 npx playwright test lote261-confirmacion-pedido --project escritorio --project movil --trace off
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { manualLang, manualTarget } from './manualLang'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, ok } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(600_000)
test.describe.configure({ mode: 'serial' })

const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }
/** Una sola preparación por corrida: los trabajadores de Playwright son hijos del mismo proceso (process.ppid). */
const SHARED = join(tmpdir(), `teikem-l261-${process.ppid}`)
const LOCK = join(SHARED, 'lock')
const GROUP = 'Confirmación del envío del pedido'

interface Seed {
  sfx: string
  warehouse: string
  product: string
  client: { publicId: string; name: string }
  seller: { email: string; name: string }
}
let seed: Seed

// ------------------------------------------------------------------ preparación (API)

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }), 'reautenticación de la plataforma')
  return re.accessToken
}

async function createSeed(request: APIRequestContext): Promise<Seed> {
  const headers = await apiHeaders(request)
  const sfx = `C${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  const ptok = await platformToken(request, me.tenantId)
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), 'encender SALES_ORDERS')

  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `Z${sfx}`.slice(0, 10), name: `Envío ${sfx}`, zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `CE-${sfx}` } }), 'posición')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `L261${sfx}`, name: `Guantes de prueba ${sfx}`, brand: `CONF261${sfx}`, trackingType: 'NONE', purchaseCost: 3, salePrice: 9.5 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 500, reason: 'FOUND', notes: 'recorrido L261' } }), 'existencia')

  const name = `Farmacia Confirmación ${sfx}`
  const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name, paymentTerm: 'CASH', contract: { startDate: '2026-01-01' } } }), 'cliente de contado')
  const email = `vera.l261.${sfx.toLowerCase()}@teikem.local`
  const sellerName = `Vera Vendedora ${sfx}`
  await ok(request.post(`${API_URL}/api/v1/users`, { headers, data: { email, fullName: sellerName, password: ADMIN.password, roles: ['Sales'] } }), 'vendedora')
  return { sfx, warehouse: wh.publicId, product: prod.product.publicId, client: { publicId: c.publicId, name }, seller: { email, name: sellerName } }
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

/** El ajuste es de la compañía: escritorio y móvil se turnan (mkdir atómico como candado). */
async function withLock(fn: () => Promise<void>) {
  for (let i = 0; ; i++) {
    try {
      mkdirSync(LOCK)
      break
    } catch {
      if (i > 1200) throw new Error('el candado del modo de la compañía no se liberó en 20 minutos')
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
  try {
    await fn()
  } finally {
    rmSync(LOCK, { recursive: true, force: true })
  }
}

test.beforeAll(async ({ request }, info) => {
  info.setTimeout(600_000)
  seed = await sharedSeed(request)
})

async function tokenOf(request: APIRequestContext, email: string): Promise<Record<string, string>> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), `login de ${email}`)
  return { Authorization: `Bearer ${l.tokens.accessToken}` }
}

/** Un borrador listo para enviar (cliente, un producto, recogido, contado) a nombre de la vendedora. */
async function draftOf(request: APIRequestContext): Promise<{ publicId: string; number: string }> {
  const h = await tokenOf(request, seed.seller.email)
  const o = await ok<{ publicId: string; number: string }>(
    request.post(`${API_URL}/api/v1/sales-orders`, { headers: h, data: { step: 'CLIENT', warehousePublicId: seed.warehouse, clientPublicId: seed.client.publicId, paymentMethod: 'COD_CASH', lines: [] } }),
    'borrador',
  )
  await ok(request.patch(`${API_URL}/api/v1/sales-orders/${o.publicId}`, { headers: h, data: { step: 'PRODUCTS', lines: [{ productPublicId: seed.product, quantity: 2 }], deliveryMode: 'PICKUP' } }), 'productos')
  await ok(request.patch(`${API_URL}/api/v1/sales-orders/${o.publicId}`, { headers: h, data: { step: 'DELIVERY', deliveryMode: 'PICKUP' } }), 'entrega')
  return o
}

async function setModeApi(request: APIRequestContext, mode: string) {
  const headers = await apiHeaders(request)
  await ok(request.put(`${API_URL}/api/v1/tenant/settings`, { headers, data: { salesSubmitReauthMode: mode } }), `modo ${mode}`)
}

// ------------------------------------------------------------------ ayudas de pantalla

async function loginAs(page: Page, email: string) {
  await page.context().clearCookies()
  if (page.url().startsWith('http')) await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
  if (new URL(page.url()).pathname === '/select-tenant') {
    const def = page.locator('.tenant-list button', { hasText: 'Predeterminada' })
    await ((await def.count()) > 0 ? def.first() : page.locator('.tenant-list button').first()).click()
  }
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
      if (el.parentElement?.closest('.seg, svg, .sr-only, .wz-progress')) return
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

/** Captura de un elemento (con la ventana alta para que quepa entero). Con MANUAL_LANG=en la foto sale en inglés (manualLang). */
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

const variant = (lang: 'es' | 'en', theme: 'light' | 'dark') => `${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`
const VARIANTS = [
  ['es', 'dark'],
  ['en', 'light'],
] as const

/** El panel de la política (Sesiones y MFA) con el control nuevo. */
async function openPolicy(page: Page) {
  await page.goto('/system/audit?tab=sessions')
  const group = page.getByRole('group', { name: GROUP })
  await expect(group).toBeVisible({ timeout: 30_000 })
  return group
}
const policyPanel = (page: Page) => page.locator('.panel', { has: page.locator('.aud-submit') })

/** El administrador escoge el modo en la pantalla, guarda, recarga y lo comprueba. */
async function chooseMode(page: Page, label: RegExp, value: string) {
  const group = await openPolicy(page)
  const radio = group.getByRole('radio', { name: label })
  if (!(await radio.isChecked())) {
    await radio.check()
    await expect(page.getByText('Hay cambios sin guardar.')).toBeVisible()
    await page.getByRole('button', { name: 'Guardar política' }).click()
    await expect(page.getByText('Política guardada')).toBeVisible({ timeout: 30_000 })
  }
  await page.reload()
  await expect(page.getByRole('group', { name: GROUP }).getByRole('radio', { name: label })).toBeChecked({ timeout: 30_000 })
  await expect(page.getByRole('group', { name: GROUP }).locator(`input[value="${value}"]`)).toBeChecked()
}

/** Abre el borrador en el paso «Autorización» del pedido guiado. */
async function openStep(page: Page, orderId: string) {
  await page.goto(`/sales-orders/new-order?order=${orderId}`)
  await expect(page.locator('.wz-progress-text')).toContainText(/4/, { timeout: 30_000 })
  await expect(page.locator('#wz-step-title')).toBeVisible()
  await page.waitForLoadState('networkidle')
}

const sendButton = (page: Page) => page.locator('.wz-nav .btn.flow')

async function expectSent(page: Page) {
  await expect(page.locator('#wz-done-title')).toBeVisible({ timeout: 30_000 })
}

async function openOrder(page: Page, orderId: string, number: string, lang: 'es' | 'en' = 'es') {
  await page.goto(`/sales-orders?order=${orderId}`)
  const view = page.getByRole('dialog', { name: lang === 'es' ? `Orden ${number}` : `Order ${number}`, exact: true })
  await expect(view).toBeVisible({ timeout: 30_000 })
  return view
}

// ------------------------------------------------------------------ recorrido

test('ALWAYS (por omisión): la política lo muestra marcado y el vendedor confirma cada pedido con su contraseña', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l261-web-movil' : 'l261-web'
  await withLock(async () => {
    await loginAs(page, ADMIN.email)
    await setLook(page, 'es', 'light')
    await chooseMode(page, /Siempre contraseña y MFA/, 'ALWAYS')
    const group = page.getByRole('group', { name: GROUP })
    await expect(group.getByRole('radio')).toHaveCount(3)
    await expect(group).toContainText('Cada pedido pide la contraseña')
    if (isMobile) await expectNoHorizontalScroll(page)

    const order = await draftOf(request)
    await loginAs(page, seed.seller.email)
    await openStep(page, order.publicId)
    await expect(page.locator('.wz-verified')).toHaveCount(0)
    await sendButton(page).click()
    const dialog = page.getByRole('dialog', { name: 'Confirme con su contraseña' })
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    await expect(dialog.locator('#wz-mfa')).toHaveCount(0)   // la vendedora no tiene MFA
    await expect(dialog.locator('.wz-verified')).toHaveCount(0)
    if (isMobile) await expectNoHorizontalScroll(page)
    await snap(page, `${tag}-enviar-siempre`, dialog, 1000)
    // contraseña mala: el error en su campo
    await dialog.locator('#wz-pwd').fill('NoEsLaClave1!')
    await dialog.getByRole('button', { name: 'Enviar pedido' }).click()
    await expect(dialog.locator('#wz-pwd-err')).toHaveText('Contraseña incorrecta.', { timeout: 30_000 })
    await dialog.locator('#wz-pwd').fill(ADMIN.password)
    await dialog.getByRole('button', { name: 'Enviar pedido' }).click()
    await expectSent(page)

    const view = await openOrder(page, order.publicId, order.number)
    await expect(view.locator('.so-submitted-fact')).toContainText('Confirmación del envío')
    await expect(view.locator('.so-submitted-fact')).toContainText('Confirmado con contraseña')
  })
})

test('WINDOW: el administrador lo escoge (guardar y recargar); el primer pedido pide la contraseña y el segundo sale sin pedir nada', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l261-web-movil' : 'l261-web'
  await withLock(async () => {
    await loginAs(page, ADMIN.email)
    await setLook(page, 'es', 'light')
    await chooseMode(page, /Una vez por ventana/, 'WINDOW')
    const group = page.getByRole('group', { name: GROUP })
    await expect(group.getByRole('radio', { name: /Una vez por ventana/ })).toHaveAccessibleDescription(/ventana de reautenticación \(30 minutos\).*computadora desatendida/)
    await expect(page.getByText('Hay cambios sin guardar.')).toHaveCount(0)
    if (isMobile) await expectNoHorizontalScroll(page)
    await snap(page, `${tag}-politica`, policyPanel(page), isMobile ? 2400 : 1600)
    if (!isMobile) {
      for (const [lang, theme] of VARIANTS) {
        await setLook(page, lang, theme)
        await page.goto('/system/audit?tab=sessions')
        await expect(page.locator('.aud-submit input[value="WINDOW"]')).toBeChecked({ timeout: 30_000 })
        await expect(page.locator('.aud-submit legend')).toHaveText(lang === 'es' ? GROUP : 'Order submission confirmation')
        await snap(page, `${tag}-politica-${variant(lang, theme)}`, page.locator('.panel', { has: page.locator('.aud-submit') }), 1600)
      }
      await setLook(page, 'es', 'light')
    }

    // el vendedor: el primero con contraseña (entró sin MFA: su sesión no está verificada)
    const first = await draftOf(request)
    const second = await draftOf(request)
    await loginAs(page, seed.seller.email)
    await openStep(page, first.publicId)
    await sendButton(page).click()
    const dialog = page.getByRole('dialog', { name: 'Confirme con su contraseña' })
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    await dialog.locator('#wz-pwd').fill(ADMIN.password)
    await dialog.getByRole('button', { name: 'Enviar pedido' }).click()
    await expectSent(page)

    // el segundo, dentro de la ventana: «Verificado hasta las HH:MM» y se envía sin pedir nada
    await openStep(page, second.publicId)
    const verified = page.locator('.wz-step .wz-verified')
    await expect(verified).toHaveText(/^Verificado hasta las \d{1,2}:\d{2}\s?(a\. m\.|p\. m\.)?: el pedido se envía sin pedirle la contraseña\.$/, { timeout: 30_000 })
    await expect(page.locator('.wz-step')).toContainText('«Enviar pedido» lo envía con la verificación de su sesión')
    if (isMobile) await expectNoHorizontalScroll(page)
    await snap(page, `${tag}-enviar-ventana`, page.locator('.wz-screen'), isMobile ? 2000 : 1400)
    if (!isMobile) {
      for (const [lang, theme] of VARIANTS) {
        await setLook(page, lang, theme)
        await openStep(page, second.publicId)
        await expect(page.locator('.wz-step .wz-verified')).toContainText(lang === 'es' ? 'Verificado hasta las' : 'Verified until', { timeout: 30_000 })
        await snap(page, `${tag}-enviar-ventana-${variant(lang, theme)}`, page.locator('.wz-screen'), 1400)
      }
      await setLook(page, 'es', 'light')
      await openStep(page, second.publicId)
      await expect(verified).toBeVisible({ timeout: 30_000 })
    }
    let submits = 0
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith(`/sales-orders/${second.publicId}/submit`)) submits++
    })
    await sendButton(page).click()
    await expectSent(page)
    // un solo envío, sin la ventana de la contraseña (el cuerpo lo confirma el servidor abajo: submittedWithAuth = SESSION)
    await expect(page.getByRole('dialog', { name: 'Confirme con su contraseña' })).toHaveCount(0)
    expect(submits).toBe(1)

    const sh = await tokenOf(request, seed.seller.email)
    const saved = await ok<{ status: string; terms: { submittedWithAuth: string } }>(request.get(`${API_URL}/api/v1/sales-orders/${second.publicId}`, { headers: sh }), 'orden enviada')
    expect(saved.terms.submittedWithAuth).toBe('SESSION')
    const view = await openOrder(page, second.publicId, second.number)
    await expect(view.locator('.so-submitted-fact')).toContainText('Confirmado con la verificación de la sesión')
    if (isMobile) await expectNoHorizontalScroll(page)
    await snap(page, `${tag}-orden-sesion`, view, isMobile ? 2400 : 1800)
    if (!isMobile) {
      for (const [lang, theme] of VARIANTS) {
        await setLook(page, lang, theme)
        const v = await openOrder(page, second.publicId, second.number, lang)
        await expect(v.locator('.so-submitted-fact')).toContainText(lang === 'es' ? 'Confirmado con la verificación de la sesión' : 'Confirmed with the session verification', { timeout: 30_000 })
        await snap(page, `${tag}-orden-sesion-${variant(lang, theme)}`, v, 1800)
      }
      await setLook(page, 'es', 'light')
    }
  })
})

test('TRUSTED_NETWORK: la política avisa (función apagada, sin IPs preferidas) y, fuera de la red, el vendedor confirma como siempre', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l261-web-movil' : 'l261-web'
  await withLock(async () => {
    try {
      const headers = await apiHeaders(request)
      const settings = await ok<{ trustedNetworkEnabled: boolean }>(request.get(`${API_URL}/api/v1/tenant/settings`, { headers }), 'ajustes')
      const nets = await ok<{ items: { isActive: boolean; isExpired: boolean }[] }>(request.get(`${API_URL}/api/v1/tenant/trusted-networks`, { headers }), 'IPs preferidas')
      const noNetworks = nets.items.filter((n) => n.isActive && !n.isExpired).length === 0

      await loginAs(page, ADMIN.email)
      await setLook(page, 'es', 'light')
      await chooseMode(page, /Desde la red preferida, solo la contraseña/, 'TRUSTED_NETWORK')
      const group = page.getByRole('group', { name: GROUP })
      const off = group.getByText('La función de redes de confianza está apagada en el servidor: esta opción se comporta como “Siempre”.')
      if (settings.trustedNetworkEnabled) await expect(off).toHaveCount(0)
      else await expect(off).toBeVisible()
      const go = group.getByRole('button', { name: 'Ir a IPs preferidas' })
      if (noNetworks) {
        await expect(group.getByText(/Todavía no hay IPs preferidas cargadas/)).toBeVisible({ timeout: 30_000 })
        if (isMobile) await expectNoHorizontalScroll(page)
        await snap(page, `${tag}-politica-red`, policyPanel(page), isMobile ? 2400 : 1600)
        if (!isMobile) {
          await setLook(page, 'en', 'light')
          await page.goto('/system/audit?tab=sessions')
          await expect(page.locator('.aud-submit .aud-submit-warn').first()).toContainText(/turned off|preferred IPs/, { timeout: 30_000 })
          await snap(page, `${tag}-politica-red-en-claro`, page.locator('.panel', { has: page.locator('.aud-submit') }), 1600)
          await setLook(page, 'es', 'light')
          await openPolicy(page)
        }
        await page.getByRole('group', { name: GROUP }).getByRole('button', { name: 'Ir a IPs preferidas' }).click()
        await expect(page.locator('#aud-trusted-networks')).toBeFocused()
        await expect(page.locator('#aud-trusted-networks')).toBeInViewport()
      } else {
        await expect(go).toHaveCount(0)
      }

      // el vendedor desde loopback (nunca está en una red de confianza): la contraseña como siempre, sin el aviso de la red
      const order = await draftOf(request)
      await loginAs(page, seed.seller.email)
      const sh = await tokenOf(request, seed.seller.email)
      const plan = await ok<{ mode: string; trustedNetworkSkipsMfa: boolean; requiresPassword: boolean }>(request.get(`${API_URL}/api/v1/sales-orders/submit-auth`, { headers: sh }), 'submit-auth')
      expect(plan).toMatchObject({ mode: 'TRUSTED_NETWORK', trustedNetworkSkipsMfa: false, requiresPassword: true })
      await openStep(page, order.publicId)
      await expect(page.locator('.wz-verified')).toHaveCount(0)
      await sendButton(page).click()
      const dialog = page.getByRole('dialog', { name: 'Confirme con su contraseña' })
      await expect(dialog).toBeVisible({ timeout: 30_000 })
      await expect(dialog.getByText('Está en una red de confianza de la compañía: no se pide el código.')).toHaveCount(0)
      if (isMobile) await expectNoHorizontalScroll(page)
      await snap(page, `${tag}-enviar-red`, dialog, 1000)
      await dialog.locator('#wz-pwd').fill(ADMIN.password)
      await dialog.getByRole('button', { name: 'Enviar pedido' }).click()
      await expectSent(page)
      const view = await openOrder(page, order.publicId, order.number)
      await expect(view.locator('.so-submitted-fact')).toContainText('Confirmado con contraseña')
    } finally {
      // la compañía queda como estaba (lo de siempre)
      await setModeApi(request, 'ALWAYS')
    }
  })
})
