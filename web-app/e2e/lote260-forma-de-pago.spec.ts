// Lote 260 (con la regla del Lote 271) — La forma de pago de una orden es la del perfil del cliente; solo quien tiene «Cambiar términos de pago» la cambia, contra el API REAL de pruebas (SIN correo: Brevo__ApiKey vacía,
// Auth__Onboarding__Enabled=false; nunca el API del dueño). La preparación va por el API: enciende SALES_ORDERS, crea un producto con existencia en ALM-01, un cliente
// INVENTADO con término NET30, un vendedor con el rol «Sales» (sin sales.payment.loosen) y un supervisor con «Sales» + «SalesSupervisor» (el rol del supervisor trae
// el permiso pero no sales.create: para capturar pedidos también vende).
// Recorre: el vendedor en el pedido guiado ve la forma del cliente (Crédito · 30 días) de solo lectura, con la explicación, y no puede cambiarla ni más flexible ni más
// estricta (el servidor tampoco lo deja); el supervisor ve todas, las distintas marcadas, al escoger 45 días el campo «Motivo» es obligatorio (no avanza sin él) y se
// guarda con la orden; la orden (ya solicitada) muestra el chip «Pago distinto» junto a «Cambió la forma de pago» y el motivo, también en la lista. Escritorio y móvil
// (360 px, sin scroll horizontal), claro/oscuro y es/en.
// Capturas: docs/manual/frontend/img/l260-web-*.png (escritorio) y l260-web-movil-*.png (móvil).
// Correr: API_URL=http://localhost:5000 npx playwright test lote260-forma-de-pago --project escritorio --project movil --trace off
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { manualLang, manualTarget } from './manualLang'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, ok } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(300_000)
test.describe.configure({ mode: 'serial' })

const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }
/** Una sola preparación por corrida: los trabajadores de Playwright son hijos del mismo proceso (process.ppid). */
const SHARED = join(tmpdir(), `teikem-l260-${process.ppid}`)
const WHY = 'Cliente de 10 años, siempre paga a tiempo'

interface Person {
  email: string
  name: string
}
interface Seed {
  sfx: string
  warehouse: string
  product: string
  sku: string
  brand: string
  client: { publicId: string; name: string }
  seller: Person
  sup: Person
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
  const sfx = `F${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  const ptok = await platformToken(request, me.tenantId)
  await ok(request.put(`${API_URL}/api/v1/modules/SALES_ORDERS`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), 'encender SALES_ORDERS')

  // producto con existencia en el almacén principal (posición propia)
  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `Z${sfx}`.slice(0, 10), name: `Pago ${sfx}`, zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `FP-${sfx}` } }), 'posición')
  const brand = `PAGO260${sfx}`
  const sku = `L260${sfx}`
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku, name: `Mascarillas de prueba ${sfx}`, brand, trackingType: 'NONE', purchaseCost: 3, salePrice: 9.5 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 500, reason: 'FOUND', notes: 'recorrido L260' } }), 'existencia')

  // el cliente inventado con término NET30
  const name = `Farmacia Plazo Treinta ${sfx}`
  const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name, paymentTerm: 'NET30', creditLimit: 9000, contract: { startDate: '2026-01-01' } } }), 'cliente NET30')

  // los roles de la compañía: «Sales» sin el permiso y «SalesSupervisor» con él
  const roles = await ok<{ name: string; permissions: string[] }[]>(request.get(`${API_URL}/api/v1/roles`, { headers }), 'roles')
  expect(roles.find((r) => r.name === 'Sales')?.permissions).not.toContain('sales.payment.loosen')
  expect(roles.find((r) => r.name === 'SalesSupervisor')?.permissions).toContain('sales.payment.loosen')
  const mkUser = async (email: string, fullName: string, roleNames: string[]): Promise<Person> => {
    await ok(request.post(`${API_URL}/api/v1/users`, { headers, data: { email, fullName, password: ADMIN.password, roles: roleNames } }), fullName)
    return { email, name: fullName }
  }
  const seller = await mkUser(`victor.l260.${sfx.toLowerCase()}@teikem.local`, `Víctor Vendedor ${sfx}`, ['Sales'])
  const sup = await mkUser(`sara.l260.${sfx.toLowerCase()}@teikem.local`, `Sara Supervisora ${sfx}`, ['Sales', 'SalesSupervisor'])
  return { sfx, warehouse: wh.publicId, product: prod.product.publicId, sku, brand, client: { publicId: c.publicId, name }, seller, sup }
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
  info.setTimeout(600_000)
  seed = await sharedSeed(request)
})

async function tokenOf(request: APIRequestContext, email: string): Promise<Record<string, string>> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), `login de ${email}`)
  return { Authorization: `Bearer ${l.tokens.accessToken}` }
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

const optionValues = (select: Locator) => select.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))
const optionTexts = (select: Locator) => select.locator('option').evaluateAll((os) => os.map((o) => o.textContent ?? ''))

/** Abre el pedido guiado y escoge el cliente NET30 (los ids no dependen del idioma). */
async function openWizardWithClient(page: Page) {
  await page.goto('/sales-orders/new-order')
  // con un solo cliente en la compañía (base recién creada) el asistente ya lo escoge solo
  await expect(page.locator('#wz-client-q, .wz-picked').first()).toBeVisible({ timeout: 30_000 })
  if ((await page.locator('.wz-picked').count()) === 0) {
    await page.locator('#wz-client-q').fill(seed.client.name)
    await page.locator('.wz-results button', { hasText: seed.client.name }).click()
  }
  await expect(page.locator('.wz-picked')).toContainText(seed.client.name)
}

/** Con el permiso: las listas de la forma y del término, con la del cliente ya escogida. */
async function expectClientPaymentPicked(page: Page) {
  await expect(page.locator('#wz-pay')).toHaveValue('CREDIT', { timeout: 30_000 })
  await expect(page.locator('#wz-term')).toHaveValue('NET30')
}

const step = (page: Page) => page.locator('.wz-step')

// ------------------------------------------------------------------ recorrido

test('Vendedor sin el permiso: la forma de pago es la del cliente NET30, de solo lectura y con la explicación', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l260-web-movil' : 'l260-web'
  await loginAs(page, seed.seller.email)
  await setLook(page, 'es', 'light')
  await openWizardWithClient(page)
  // una sola forma posible: un campo de solo lectura, no una lista; sin término aparte ni motivo
  const pay = page.locator('input#wz-pay')
  await expect(pay).toHaveValue('Crédito · 30 días', { timeout: 30_000 })
  await expect(pay).toHaveAttribute('readonly', '')
  await expect(page.locator('select#wz-pay')).toHaveCount(0)
  await expect(page.locator('#wz-term')).toHaveCount(0)
  await expect(page.locator('#wz-pay-help')).toContainText('La forma de pago es la del cliente (30 días). Solo quien tiene el permiso «Cambiar términos de pago» puede cambiarlo')
  await expect(page.locator('#wz-pay-note')).toHaveCount(0)
  // el servidor tampoco lo deja por fuera de la pantalla: ni más flexible (45 días) ni más estricta (15 días)
  const vh = await tokenOf(request, seed.seller.email)
  for (const paymentTerm of ['NET45', 'NET15']) {
    const res = await request.post(`${API_URL}/api/v1/sales-orders`, { headers: vh, data: { clientPublicId: seed.client.publicId, step: 'CLIENT', paymentMethod: 'CREDIT', paymentTerm } })
    expect(res.status(), `${paymentTerm}: ${await res.text()}`).toBe(403)
  }
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-vendedor`, step(page))
  if (!isMobile) {
    for (const [lang, theme] of [
      ['es', 'dark'],
      ['en', 'light'],
    ] as const) {
      await setLook(page, lang, theme)
      await openWizardWithClient(page)
      await expect(page.locator('#wz-pay-help')).toContainText(lang === 'es' ? 'La forma de pago es la del cliente' : "The payment method is the client's", { timeout: 30_000 })
      await snap(page, `${tag}-vendedor-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`, step(page))
    }
    await setLook(page, 'es', 'light')
  }
})

test('Supervisor con el permiso: ve todas; 45 días pide el motivo obligatorio, se guarda y la orden lleva el chip «Pago distinto»', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l260-web-movil' : 'l260-web'
  await loginAs(page, seed.sup.email)

  // las variantes de idioma y tema para el manual (sin guardar nada)
  if (!isMobile) {
    for (const [lang, theme] of [
      ['es', 'dark'],
      ['en', 'light'],
    ] as const) {
      await setLook(page, lang, theme)
      await openWizardWithClient(page)
      await expectClientPaymentPicked(page)
      await expect.poll(() => optionValues(page.locator('#wz-term')), { timeout: 30_000 }).toContain('NET45')
      await page.locator('#wz-term').selectOption('NET45')
      await page.locator('#wz-pay-note').fill(lang === 'es' ? WHY : 'Ten-year client, always pays on time')
      await snap(page, `${tag}-supervisor-motivo-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`, step(page))
    }
  }

  await setLook(page, 'es', 'light')
  await openWizardWithClient(page)
  await expectClientPaymentPicked(page)
  await expect.poll(() => optionValues(page.locator('#wz-pay')), { timeout: 30_000 }).toEqual(['', 'COD_CHECK', 'COD_CASH', 'COD_ACH', 'CREDIT', 'CONSIGNMENT'])
  expect(await optionValues(page.locator('#wz-term'))).toEqual(['', 'NET15', 'NET20', 'NET30', 'NET45', 'NET60', 'PK_BY_REP'])
  const termTexts = await optionTexts(page.locator('#wz-term'))
  // todas menos la del cliente (NET30) van marcadas
  expect(termTexts.filter((x) => x.includes('distinta de la del cliente'))).toHaveLength(5)
  await expect(page.locator('#wz-pay-help')).toContainText('Puede cambiar la forma de pago del cliente (30 días): las marcadas son distintas de la suya y piden un motivo.')

  // 45 días: aparece el motivo obligatorio; sin él no avanza
  await page.locator('#wz-term').selectOption('NET45')
  await expect(step(page).getByText('Distinta de la del cliente', { exact: true })).toBeVisible()
  const note = page.getByLabel('Motivo de la forma de pago distinta (obligatorio)')
  await expect(note).toBeVisible()
  await expect(note).toHaveAttribute('maxlength', '300')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.locator('.wz-foot .ferr')).toHaveText('Indique el motivo de la forma de pago distinta de la del cliente.')
  await expect(page.getByText('Paso 1 de 4: Cliente')).toBeVisible()
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-supervisor-sin-motivo`, page.locator('.wz-screen'), isMobile ? 2000 : 1500)
  // volver a una permitida lo quita; otra vez 45 días lo pide vacío
  await note.fill('Escrito por error')
  await page.locator('#wz-term').selectOption('NET30')
  await expect(page.locator('#wz-pay-note')).toHaveCount(0)
  await page.locator('#wz-term').selectOption('NET45')
  await expect(page.locator('#wz-pay-note')).toHaveValue('')
  await page.locator('#wz-pay-note').fill(WHY)
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-supervisor-motivo`, step(page))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })
  await expect(page).toHaveURL(/order=/)
  const orderId = new URL(page.url()).searchParams.get('order')!

  // el borrador quedó con la forma distinta y el motivo
  const sh = await tokenOf(request, seed.sup.email)
  const draft = await ok<{ number: string; terms: { paymentTerm: string; paymentLoosened: boolean; paymentChangeNote: string } }>(request.get(`${API_URL}/api/v1/sales-orders/${orderId}`, { headers: sh }), 'borrador')
  expect(draft.terms).toMatchObject({ paymentTerm: 'NET45', paymentLoosened: true, paymentChangeNote: WHY })

  // un producto y se solicita (la forma guardada no se vuelve a revisar)
  await page.getByRole('tab', { name: seed.brand }).click()
  await page.getByLabel(`Cantidad de ${seed.sku}`).fill('3')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })
  // recogido (el cliente inventado no tiene dirección para entregar) y solicitar
  await ok(request.patch(`${API_URL}/api/v1/sales-orders/${orderId}`, { headers: sh, data: { deliveryMode: 'PICKUP' } }), 'recogido')
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${orderId}/request`, { headers: sh, data: {} }), 'solicitar')

  // la ficha: el chip junto a «Cambió la forma de pago» y el motivo
  await page.goto(`/sales-orders?order=${orderId}`)
  const view = page.getByRole('dialog', { name: `Orden ${draft.number}`, exact: true })
  await expect(view).toBeVisible({ timeout: 30_000 })
  const chip = view.locator('.sales-badges .chip', { hasText: 'Pago distinto' })
  await expect(chip).toBeVisible()
  await expect(chip).toHaveAttribute('title', `La forma de pago es distinta de la del cliente. Motivo: ${WHY}`)
  await expect(view.locator('.sales-badges')).toContainText('Cambió la forma de pago')
  await expect(view.locator('.pyc-fact')).toContainText(`Motivo de la forma de pago${WHY}`)
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-orden`, view, 2000)
  if (!isMobile) {
    for (const [lang, theme] of [
      ['es', 'dark'],
      ['en', 'light'],
    ] as const) {
      await setLook(page, lang, theme)
      await page.goto(`/sales-orders?order=${orderId}`)
      const v = page.getByRole('dialog', { name: lang === 'es' ? `Orden ${draft.number}` : `Order ${draft.number}`, exact: true })
      await expect(v.locator('.sales-badges')).toContainText(lang === 'es' ? 'Pago distinto' : 'Different payment', { timeout: 30_000 })
      await snap(page, `${tag}-orden-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`, v, 2000)
    }
    await setLook(page, 'es', 'light')
  }
  await page.keyboard.press('Escape')

  // la lista: el chip en la fila (escritorio) o la tarjeta (móvil)
  await page.goto('/sales-orders')
  await page.getByPlaceholder('Buscar por número, cliente o producto').fill(draft.number)
  const row = isMobile ? page.locator('.dt-card', { hasText: draft.number }) : page.locator('tbody tr', { hasText: draft.number })
  await expect(row).toContainText('Pago distinto', { timeout: 30_000 })
  await expect(row).toContainText('Cambió la forma de pago')
  if (!isMobile) expect((await row.boundingBox())!.height, 'alto de la fila de la lista').toBeLessThanOrEqual(110)
  if (isMobile) await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-lista`, isMobile ? row : page.locator('.panel').first(), 1200)
})
