// Lote 264 (web) — tablero de despacho por orden y documento de despacho DSP-#####, contra el API REAL de pruebas (SIN Brevo: Brevo__ApiKey vacía,
// Auth__Onboarding__Enabled=false; el correo, si lo hay, es un buzón SMTP local de Development que nunca sale a la calle; nunca el API del dueño).
// Preparación por el API: SALES_ORDERS (plataforma), CATALOG y LTL_GROUND; un producto sin lote y uno por lote (con vencimiento) con existencia en ALM-01; dos niveles
// propios (ISLA con corte dos minutos antes de ahora, METRO sin corte) con una zona y su código postal cada uno; cuatro clientes (Isla, Metro, de recogida y un
// PROSPECTO del Lote 222); el modo de despacho «Por orden» va simulado SOLO en el navegador del recorrido (no se cambia el ajuste de la compañía). Órdenes solicitadas: A a Isla (entra después del corte → «Sale después»), B a Metro URGENTE, C de recogida
// y D del prospecto (cliente nuevo pendiente de aprobación: NO sale en el tablero, pedido de Luis 2026-12-11); E ya despachada por el API (sale en «Despachados»).
// En pantalla (escritorio): arriba la lista por documento sin Maestras ni «Recolectar juntos»; las dos columnas con sus tarjetas (alto de cada tarjeta medido); el filtro
// único (solo urgentes); el documento de una orden (el PDF que arma el navegador se captura y se pasa a PNG con pdftoppm para mirarlo); «Imprimir todas» = un solo PDF
// con una hoja por orden; «Recolectar» B sin la pregunta de después → sale de «Sale hoy» y entra en «Despachados»; reimpresión; tema oscuro; y en Sistema → Reglas de
// aviso el evento del almacén en el catálogo y la casilla «Un solo correo para todos los destinatarios» en la regla del correo al grupo.
// Móvil (360 px): sin scroll horizontal, columnas una debajo de la otra y tarjetas medidas.
// Plegables (pedido de Luis, 2026-12-11): al entrar la lista de arriba («Documentos y movimientos») y «Despachados» salen CERRADOS y el tablero abierto (se mide que
// quede cerca de arriba); los pasos que las tocan primero las abren. «Solo con pendiente por sacar» sale marcado en «Por documento». Al recargar vuelven a cerrarse.
// Capturas: docs/manual/frontend/img/l264-web-*.png (escritorio) y l264-web-movil-*.png (móvil); con MANUAL_LANG=en y MANUAL_IMG_DIR=docs/manual/en/frontend/img/ en inglés.
// Correr: API_URL=http://localhost:5274 WEB_URL=http://localhost:5284 PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test lote264-despacho-por-orden --project escritorio --project movil --workers 1 --trace off
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { MANUAL_LANG, manualLang, manualTarget } from './manualLang'
import { ADMIN, API_URL, IMG_DIR, apiHeaders, freshLetters, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(480_000)

const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }

interface Order {
  publicId: string
  number: string
}
interface Seed {
  sfx: string
  a: Order
  b: Order
  c: Order
  d: Order
  e: Order
}

// ------------------------------------------------------------------ preparación (API)

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }), 'reautenticación de la plataforma')
  return re.accessToken
}

/** Hora de corte dos minutos antes de ahora en Puerto Rico (00:00 como mínimo): lo que se solicite ahora entra después del corte. */
function cutoffBeforeNow(): string {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Puerto_Rico', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number)
  const total = Math.max(0, h * 60 + m - 2)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/**
 * El modo de despacho «Por orden» SOLO en este navegador: la respuesta de GET /tenant/settings sale con `salesDispatchMode` = ORDER. El modo es un ajuste de TODA
 * la compañía y lo único que cambia es qué pinta la web en Almacén → Recolecciones (el tablero y los documentos DSP salen del servidor igual en los dos modos), así
 * que cambiarlo de verdad durante los ~8 minutos de este recorrido le quitaba «Recolecciones» a cualquier otro recorrido que corriera a la vez, y el del Lote 263
 * (que prueba el ajuste de verdad y lo deja en BATCH) le quitaba el tablero a este: en el CI, con dos workers, los dos fallaban juntos (este se quedaba 480 s
 * esperando el buscador del tablero tras recargar). Guardar el ajuste de verdad lo cubren lote263-zonas-corte-modo.spec.ts y scripts/smoke-despacho-zonas.sh.
 */
async function dispatchByOrderInThisBrowser(page: Page) {
  await page.route('**/api/v1/tenant/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const res = await route.fetch()
    const body = await res.json()
    await route.fulfill({ response: res, json: { ...body, salesDispatchMode: 'ORDER' } })
  })
}

async function createSeed(request: APIRequestContext, tag: string): Promise<Seed> {
  const headers = await apiHeaders(request)
  // sufijo nuevo en cada siembra y con la marca del lote: el Lote 263 siembra niveles, zonas y clientes con el mismo patrón y, corriendo seguido en el mismo worker
  // (mismo `LETTERS`), el segundo recibía «Ya existe un nivel de zona con ese código» (409); además el buscador del tablero filtra por este sufijo
  const sfx = `${tag}T${freshLetters()}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  const ptok = await platformToken(request, me.tenantId)
  for (const key of ['SALES_ORDERS', 'CATALOG', 'LTL_GROUND']) await ok(request.put(`${API_URL}/api/v1/modules/${key}`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), `encender ${key}`)

  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `D${sfx}`.slice(0, 10), name: `Despacho ${sfx}`, zoneType: 'PICKING' } }), 'zona del almacén')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `DP-${sfx}` } }), 'posición')
  const plain = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `L264G${sfx}`, name: `Cajas de guantes de nitrilo ${sfx}`, trackingType: 'NONE', purchaseCost: 3, salePrice: 9.5 } }), 'producto')
  const lot = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `L264J${sfx}`, name: `Jarabe para la tos ${sfx}`, trackingType: 'LOT', purchaseCost: 2, salePrice: 6.25 } }), 'producto por lote')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: plain.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 500, reason: 'FOUND', notes: 'recorrido L264' } }), 'existencia')
  await ok(
    request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: lot.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 200, reason: 'FOUND', notes: 'recorrido L264', lot: { number: `LT-${sfx}`, expiryDate: '2027-06-30' } } }),
    'existencia por lote',
  )

  // niveles y zonas: Isla con corte antes de ahora, Metro sin corte
  const zipIsla = `9${String(Date.now()).slice(-4)}`
  const zipMetro = `8${String(Date.now()).slice(-4)}`
  const isla = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/zone-groups`, { headers, data: { code: `ISLA${sfx}`, name: `Isla ${sfx}`, sortOrder: 2 } }), 'nivel isla')
  await ok(request.patch(`${API_URL}/api/v1/zone-groups/${isla.id}`, { headers, data: { cutoffTime: cutoffBeforeNow() } }), 'corte isla')
  const metro = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/zone-groups`, { headers, data: { code: `METRO${sfx}`, name: `Metro ${sfx}`, sortOrder: 1 } }), 'nivel metro')
  const zIsla = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/dispatch-zones`, { headers, data: { code: `ZS${sfx}`, name: `Sur ${sfx}`, zoneGroupId: isla.id } }), 'zona isla')
  const zMetro = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/dispatch-zones`, { headers, data: { code: `ZJ${sfx}`, name: `San Juan ${sfx}`, zoneGroupId: metro.id } }), 'zona metro')
  await ok(request.post(`${API_URL}/api/v1/dispatch-zones/${zIsla.id}/members`, { headers, data: { matchType: 'POSTAL_CODE', matchValue: zipIsla } }), 'zip isla')
  await ok(request.post(`${API_URL}/api/v1/dispatch-zones/${zMetro.id}/members`, { headers, data: { matchType: 'POSTAL_CODE', matchValue: zipMetro } }), 'zip metro')

  const mkClient = async (name: string, zip: string | null) => {
    const c = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name, creditLimit: 9000, contract: { startDate: '2026-01-01' } } }), name)
    if (!zip) return { publicId: c.publicId, consignee: null as string | null }
    const loc = await ok<{ publicId: string }>(
      request.post(`${API_URL}/api/v1/locations`, { headers, data: { clientPublicId: c.publicId, name: `Almacén ${name}`, locationType: 'DELIVERY', line1: 'Carr. 2 km 5', city: zip === zipIsla ? 'Ponce' : 'San Juan', postalCode: zip, country: 'PR' } }),
      `consignatario ${name}`,
    )
    return { publicId: c.publicId, consignee: loc.publicId as string | null }
  }
  const cA = await mkClient(`Colmado La Isla ${sfx}`, zipIsla)
  const cB = await mkClient(`Farmacia Central ${sfx}`, zipMetro)
  const cC = await mkClient(`Ferretería Recoge ${sfx}`, null)
  const prospect = await ok<{ publicId: string }>(
    request.post(`${API_URL}/api/v1/clients/basic`, { headers, data: { name: `Cliente Nuevo ${sfx}`, contactName: 'Ana Pérez', phone: '7875550101', physicalAddress: { line1: 'Calle 1', city: 'Caguas' } } }),
    'prospecto',
  )
  const cD = { publicId: prospect.publicId, consignee: null as string | null }

  const order = async (client: { publicId: string; consignee: string | null }, opts: { urgent?: boolean; lot?: boolean } = {}): Promise<Order> => {
    const lines = [{ productPublicId: plain.product.publicId, quantity: 3 }, ...(opts.lot ? [{ productPublicId: lot.product.publicId, quantity: 2 }] : [])]
    const draft = await ok<Order>(
      request.post(`${API_URL}/api/v1/sales-orders`, {
        headers,
        data: { warehousePublicId: wh.publicId, clientPublicId: client.publicId, ...(client.consignee ? { consigneePublicId: client.consignee, deliveryMode: 'DELIVERY' } : { deliveryMode: 'PICKUP' }), isUrgent: opts.urgent ?? false, notes: opts.urgent ? 'Llamar al llegar' : undefined, lines },
      }),
      'borrador',
    )
    await ok(request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/request`, { headers, data: { allowBackorder: true } }), 'solicitar')
    return { publicId: draft.publicId, number: draft.number }
  }
  const a = await order(cA, { lot: true })
  const b = await order(cB, { urgent: true, lot: true })
  const c = await order(cC)
  const d = await order(cD)
  const e = await order(cC)
  // E ya despachada (sale en «Despachados»)
  const full = await ok<{ lines: { id: number; qtyReserved: number }[] }>(request.get(`${API_URL}/api/v1/sales-orders/${e.publicId}`, { headers }), 'ficha E')
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${e.publicId}/dispatch`, { headers, data: { lines: full.lines.filter((l) => l.qtyReserved > 0).map((l) => ({ lineId: l.id, quantity: l.qtyReserved })) } }), 'despachar E')
  return { sfx, a, b, c, d, e }
}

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
  // el asistente flotante (Kemi) y su globo de avisos no tapan la foto
  const style = await page.addStyleTag({ content: '.kemi{visibility:hidden !important}' })
  await manualLang(page, 'en', file)
  await t.screenshot({ path: file, animations: 'disabled', caret: 'hide' })
  await manualLang(page, 'es')
  await style.evaluate((el) => el.remove())
  await page.setViewportSize(size)
}

/** La pantalla completa (ventana alta); el asistente flotante (Kemi) se oculta solo para la foto. */
async function fullPage(page: Page, name: string, height = 2300) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.mouse.move(0, 0)
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  const style = await page.addStyleTag({ content: '.kemi{visibility:hidden !important}' })
  const file = `${IMG_DIR}${name}.png`
  await manualLang(page, 'en', file)
  // el shell se desplaza por dentro (no la página): ventana alta para que quepa todo y la foto de la ventana
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height })
  await page.evaluate(() => document.querySelectorAll('*').forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0 }))
  await page.screenshot({ path: file, animations: 'disabled', caret: 'hide' })
  await manualLang(page, 'es')
  await style.evaluate((el) => el.remove())
  await page.setViewportSize(size)
}

/** Guarda el último PDF que armó el navegador para imprimir (capturado al crear su URL de objeto) y devuelve la ruta y cuántas páginas tiene. */
async function lastPdf(page: Page, count: number): Promise<{ file: string; pages: number }> {
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pdfs: string[] }).__pdfs.length), { timeout: 30_000 }).toBeGreaterThanOrEqual(count)
  const b64 = await page.evaluate(() => {
    const list = (window as unknown as { __pdfs: string[] }).__pdfs
    return list[list.length - 1]
  })
  const dir = mkdtempSync(join(tmpdir(), 'l264-pdf-'))
  const file = join(dir, 'doc.pdf')
  writeFileSync(file, Buffer.from(b64, 'base64'))
  const text = Buffer.from(b64, 'base64').toString('latin1')
  const pages = (text.match(/\/Type \/Page\b(?!s)/g) ?? []).length
  return { file, pages }
}

/** Primera página del PDF a PNG (pdftoppm) en la carpeta de capturas, para mirarla y para el manual. */
function pdfToPng(pdf: string, name: string) {
  mkdirSync(IMG_DIR, { recursive: true })
  execFileSync('pdftoppm', ['-png', '-r', '80', '-f', '1', '-l', '1', '-singlefile', pdf, `${IMG_DIR}${name}`])
}

/** Flecha de un panel plegable (kit `Panel collapsible`). */
const foldOf = (panel: Locator) => panel.getByRole('button', { name: /^(Abrir|Cerrar) el panel$/ }).first()
async function setOpen(panel: Locator, open: boolean) {
  const fold = foldOf(panel)
  if ((await fold.getAttribute('aria-expanded')) !== String(open)) await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', String(open))
}

const card = (page: Page, number: string) => page.locator('.dspb-card', { has: page.getByRole('link', { name: number, exact: true }) })
const column = (page: Page, name: string | RegExp) => page.getByRole('region', { name })

async function cardHeights(page: Page): Promise<number[]> {
  return page.locator('.dspb-card').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
}

// ------------------------------------------------------------------ recorrido

test('Lote 264 (web): tablero de despacho por orden, documento DSP con códigos de barras, recolectar y «Un solo correo para todos»', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l264-web-movil' : 'l264-web'
  const seed = await createSeed(request, isMobile ? 'M' : 'D')
  // la impresión del navegador va a un iframe con una URL de objeto: se guarda el PDF para mirarlo (y el diálogo no se abre en el recorrido)
  await page.addInitScript(() => {
    const w = window as unknown as { __pdfs: string[] }
    w.__pdfs = []
    const original = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (obj: Blob | MediaSource) => {
      if (obj instanceof Blob && obj.type === 'application/pdf') {
        void obj.arrayBuffer().then((buf) => {
          let s = ''
          const bytes = new Uint8Array(buf)
          for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
          w.__pdfs.push(btoa(s))
        })
      }
      return original(obj)
    }
    window.print = () => {}
  })
  await dispatchByOrderInThisBrowser(page)
  await login(page)
  await setLook(page, 'es', 'light')

  // ---- 1. El tablero: al entrar, la lista de arriba y «Despachados» CERRADAS (con su resumen) y el tablero abierto, cerca de arriba
  await page.goto('/warehouse/pick-batches')
  await expect(page.getByRole('heading', { name: 'Tablero de despacho' })).toBeVisible({ timeout: 30_000 })
  const topPanel = page.locator('section.panel.dspb-toppanel')
  const dispatched = page.locator('section.panel', { has: page.getByRole('heading', { name: 'Despachados' }) })
  await expect(foldOf(topPanel)).toHaveAttribute('aria-expanded', 'false')
  await expect(foldOf(dispatched)).toHaveAttribute('aria-expanded', 'false')
  await expect(topPanel).toContainText('Las recolecciones por documento y por movimiento. Ábralo para ver la lista.')
  await expect(dispatched).toContainText(/Órdenes despachadas hoy: \d+/, { timeout: 30_000 })
  await expect(page.getByRole('tab', { name: 'Por documento' })).toHaveCount(0)   // la lista de arriba no se monta (ni consulta) hasta abrirla
  await expect(page.getByRole('switch', { name: 'Solo urgentes' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Imprimir todas/ })).toBeVisible()
  // el tablero queda a la vista sin bajar: su cabecera y el filtro dentro de la primera pantalla
  const boardTop = (await page.getByRole('heading', { name: 'Tablero de despacho' }).boundingBox())!.y
  const urgentTop = (await page.getByRole('switch', { name: 'Solo urgentes' }).boundingBox())!.y
  console.log(`[l264] cabecera del tablero a ${Math.round(boardTop)} px, «Solo urgentes» a ${Math.round(urgentTop)} px (ventana ${page.viewportSize()!.height} px)`)
  expect(boardTop).toBeLessThan(isMobile ? 420 : 340)
  expect(urgentTop).toBeLessThan(page.viewportSize()!.height)
  await expectNoHorizontalScroll(page)

  // la lista de arriba: se abre con su flecha; sin Maestras ni «Recolectar juntos»; «Solo con pendiente por sacar» marcado
  await setOpen(topPanel, true)
  await expect(page.getByRole('tab', { name: 'Por documento' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Cargas' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Recolectar juntos' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Recolectar (bajar de inventario)' })).toHaveCount(0)
  await expect(topPanel.getByRole('switch', { name: 'Solo con pendiente por sacar' })).toBeChecked()
  // solo los documentos de este recorrido (la base es compartida): la foto queda corta también a 360 px, donde la tabla pasa a tarjetas
  await topPanel.getByPlaceholder('Buscar por número o cliente…').fill(seed.sfx)
  await expect(topPanel.getByText(`Colmado La Isla ${seed.sfx}`)).toBeVisible({ timeout: 30_000 })
  await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-arriba`, topPanel, isMobile ? 2400 : 1000)
  // se puede desmarcar; al cerrar y volver a abrir sigue desmarcado
  await topPanel.getByRole('switch', { name: 'Solo con pendiente por sacar' }).uncheck()
  await setOpen(topPanel, false)
  await expect(topPanel).toContainText(/Documentos: \d+/)
  await setOpen(topPanel, true)
  await expect(topPanel.getByRole('switch', { name: 'Solo con pendiente por sacar' })).not.toBeChecked()
  await topPanel.getByRole('switch', { name: 'Solo con pendiente por sacar' }).check()
  await setOpen(topPanel, false)

  // el filtro del buscador deja solo las órdenes de este recorrido (la otra corrida comparte la base)
  await page.getByPlaceholder('Buscar por número de orden o cliente…').fill(seed.sfx)
  const today = column(page, /^Sale hoy/)
  const later = column(page, /^Sale después/)
  await expect(card(page, seed.b.number)).toBeVisible({ timeout: 30_000 })
  await expect(today.locator('.dspb-card').first()).toContainText(seed.b.number) // urgente primero
  await expect(card(page, seed.b.number)).toContainText('Urgente')
  await expect(card(page, seed.c.number)).toContainText('Recoge')
  // D (cliente nuevo pendiente de aprobación): no sale a despacho (ni «Sale hoy» ni «Sale después»)
  await expect(card(page, seed.d.number)).toHaveCount(0)
  await expect(later.locator('.dspb-card', { hasText: seed.a.number })).toContainText('Entró después del corte')
  await expect(today.locator('.dspb-card')).toHaveCount(2)
  await expect(later.locator('.dspb-card')).toHaveCount(1)
  // «Despachados» ya viene filtrado (misma consulta del tablero): se abre y está E
  await setOpen(dispatched, true)
  await expect(dispatched).toContainText(seed.e.number)
  // su propio buscador (2026-12-11): solo filtra «Despachados»; las columnas no cambian
  const doneSearch = dispatched.getByPlaceholder('Buscar orden o cliente…')
  await doneSearch.fill(seed.b.number)
  await expect(dispatched).not.toContainText(seed.e.number, { timeout: 20_000 })
  await expect(today.locator('.dspb-card')).toHaveCount(2)
  await expect(later.locator('.dspb-card')).toHaveCount(1)
  await doneSearch.fill('')
  await expect(dispatched).toContainText(seed.e.number, { timeout: 20_000 })
  await expectNoHorizontalScroll(page)
  await setOpen(dispatched, false)

  // tarjetas compactas: una fila de la lista no pasa de ~135 px en escritorio (hasta tres renglones de chips con los códigos largos del recorrido; con códigos reales, ~85 px) ni de ~200 px a 360 px (botones abajo y chips en varios renglones)
  const heights = await cardHeights(page)
  expect(Math.max(...heights)).toBeLessThanOrEqual(isMobile ? 200 : 135)
  await expectNoHorizontalScroll(page)

  if (!isMobile) {
    // columnas lado a lado en escritorio
    const tb = (await today.boundingBox())!
    const lb = (await later.boundingBox())!
    expect(Math.abs(tb.y - lb.y)).toBeLessThan(2)
    expect(lb.x).toBeGreaterThan(tb.x + tb.width - 1)
  } else {
    // a 360 px una debajo de la otra
    const tb = (await today.boundingBox())!
    const lb = (await later.boundingBox())!
    expect(lb.y).toBeGreaterThan(tb.y + tb.height - 1)
  }
  const boardPanel = page.locator('section.panel', { has: page.getByRole('heading', { name: 'Tablero de despacho' }) })
  // la pantalla como se ve al entrar: los dos plegables cerrados (con su resumen) y el tablero abierto
  await expect(foldOf(topPanel)).toHaveAttribute('aria-expanded', 'false')
  await expect(foldOf(dispatched)).toHaveAttribute('aria-expanded', 'false')
  if (isMobile) {
    await fullPage(page, `${tag}-pantalla`, 1560)
    await snap(page, `${tag}-tablero`, boardPanel, 1800)
  } else {
    await fullPage(page, `${tag}-pantalla`, 1000)
    await snap(page, `${tag}-tablero`, boardPanel, 1100)
  }

  // ---- 2. El filtro único: «Solo urgentes» deja solo B en las columnas
  await page.getByRole('switch', { name: 'Solo urgentes' }).check()
  await expect(today.locator('.dspb-card')).toHaveCount(1)
  await expect(later.locator('.dspb-card')).toHaveCount(0)
  await expect(today).toContainText(seed.b.number)
  if (!isMobile) await snap(page, `${tag}-filtro`, boardPanel, 900)
  await page.getByRole('switch', { name: 'Solo urgentes' }).uncheck()
  await expect(today.locator('.dspb-card')).toHaveCount(2)

  // ---- 3. Documento de una orden: ícono de imprimir de A (Isla, con lote) → PDF de una hoja
  if (MANUAL_LANG === 'en') await manualLang(page, 'en')
  await card(page, seed.a.number).getByRole('button', { name: /Imprimir el documento de despacho|Print the dispatch document/ }).click()
  const one = await lastPdf(page, 1)
  expect(one.pages).toBe(1)
  if (!isMobile) pdfToPng(one.file, `${tag}-documento`)
  if (MANUAL_LANG === 'en') await manualLang(page, 'es')
  await expect(card(page, seed.a.number)).toContainText(/DSP-\d{5} · impreso 1/, { timeout: 20_000 })

  // ---- 4. «Imprimir todas»: un solo PDF con una hoja por orden de las dos columnas (3 con el filtro del buscador; D no está en el tablero)
  // se cuenta desde lo que ya había: el primer documento puede haber dejado más de un PDF en la lista y «el último» sería ese, de una hoja
  const printedBefore = await page.evaluate(() => (window as unknown as { __pdfs: string[] }).__pdfs.length)
  await page.getByRole('button', { name: 'Imprimir todas (3)' }).click()
  await expect.poll(async () => (await lastPdf(page, printedBefore + 1)).pages, { timeout: 30_000 }).toBe(3)
  const all = await lastPdf(page, printedBefore + 1)
  expect(all.pages).toBe(3)
  await expect(card(page, seed.a.number)).toContainText('impreso 2', { timeout: 20_000 })
  await expect(card(page, seed.c.number)).toContainText(/DSP-\d{5} · impreso 1/)

  // ---- 5. «Recolectar» B: el despacho de la orden SIN la pregunta de después; B sale de «Sale hoy» y entra en «Despachados»
  await card(page, seed.b.number).getByRole('button', { name: `Recolectar la orden ${seed.b.number}` }).click()
  const dlg = page.getByRole('dialog', { name: new RegExp(`Despachar la orden ${seed.b.number}`) })
  await expect(dlg).toBeVisible({ timeout: 20_000 })
  if (!isMobile) await snap(page, `${tag}-recolectar`, dlg, 900)
  await dlg.getByRole('button', { name: 'Despachar', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 20_000 })
  await expect(page.getByText('¿Qué sigue con lo despachado?')).toHaveCount(0)
  await expect(today.locator('.dspb-card', { hasText: seed.b.number })).toHaveCount(0, { timeout: 20_000 })
  await setOpen(dispatched, true)
  await expect(dispatched).toContainText(seed.b.number, { timeout: 20_000 })
  const order = await ok<{ status: string }>(request.get(`${API_URL}/api/v1/sales-orders/${seed.b.publicId}`, { headers: await apiHeaders(request) }), 'orden B')
  expect(order.status).toBe('SHIPPED')
  await expectNoHorizontalScroll(page)
  if (isMobile) await snap(page, `${tag}-despachados`, dispatched, 1400)
  else await snap(page, `${tag}-despachados`, dispatched, 900)

  // ---- 6. Reimprimir desde «Despachados» (el mismo número)
  const before = await page.evaluate(() => (window as unknown as { __pdfs: string[] }).__pdfs.length)
  const row = dispatched.locator('tr, .dt-cards > li').filter({ hasText: seed.b.number }).first()
  const reprint = row.getByRole('button', { name: 'Reimprimir el documento de despacho' })
  if (await reprint.isVisible().catch(() => false)) await reprint.click()
  else {
    await row.getByRole('button', { name: /Más acciones|Acciones/ }).first().click()
    await page.getByRole('menuitem', { name: 'Reimprimir el documento de despacho' }).click()
  }
  const re = await lastPdf(page, before + 1)
  expect(re.pages).toBe(1)

  // ---- 7. Tema oscuro (la paleta del tema: tarjetas y columnas legibles)
  if (!isMobile) {
    await setLook(page, 'es', 'dark')
    await page.reload()
    await page.getByPlaceholder('Buscar por número de orden o cliente…').fill(seed.sfx)
    await expect(card(page, seed.a.number)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.dspb-card')).toHaveCount(2, { timeout: 30_000 })   // el buscador ya aplicado (B ya se recolectó: quedan A y C)
    // una visita nueva: los dos plegables vuelven a salir cerrados (no se recuerda)
    await expect(foldOf(topPanel)).toHaveAttribute('aria-expanded', 'false')
    await expect(foldOf(dispatched)).toHaveAttribute('aria-expanded', 'false')
    await fullPage(page, `${tag}-pantalla-oscuro`, 1000)
    await snap(page, `${tag}-tablero-oscuro`, page.locator('section.panel', { has: page.getByRole('heading', { name: 'Tablero de despacho' }) }), 1000)
    await setLook(page, 'es', 'light')
    await page.reload()
  }

  // ---- 8. Reglas de aviso: el aviso al almacén en el catálogo de eventos y «Un solo correo para todos» en la regla del correo al grupo
  if (!isMobile) {
    await page.goto('/system/notifications')
    await expect(page.getByText('Almacén: orden nueva (campana)').first()).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: /Nueva regla/ }).first().click()
    const nueva = page.getByRole('dialog')
    await expect(nueva.getByLabel('Evento').locator('option', { hasText: 'Orden de venta por despachar (almacén)' })).toHaveCount(1)
    await nueva.getByRole('button', { name: 'Cancelar' }).click()
    await page.locator('tr', { hasText: 'Almacén: orden nueva (correo al grupo)' }).first().getByRole('button', { name: 'Editar regla' }).click()
    const regla = page.getByRole('dialog')
    const email = regla.locator('[data-channel="EMAIL"]')
    await expect(email).toBeVisible({ timeout: 20_000 })
    // la regla sembrada manda UN solo correo al grupo
    const rh = await apiHeaders(request)
    const rules = await ok<{ name: string; channels: { channel: string; singleMessage: boolean }[] }[]>(request.get(`${API_URL}/api/v1/notifications/rules`, { headers: rh }), 'reglas de aviso')
    expect(rules.find((r) => r.name === 'Almacén: orden nueva (correo al grupo)')?.channels.find((c) => c.channel === 'EMAIL')?.singleMessage).toBe(true)
    const channels = await ok<{ channel: string; isConfigured: boolean }[]>(request.get(`${API_URL}/api/v1/notifications/channels`, { headers: rh }), 'canales')
    const single = regla.getByRole('checkbox', { name: 'Un solo correo para todos los destinatarios' })
    if (channels.find((c) => c.channel === 'EMAIL')?.isConfigured) {
      await expect(single).toBeVisible()
      await expect(single).toBeChecked()
      await single.scrollIntoViewIfNeeded()
      await snap(page, `${tag}-regla`, email, 1000)
    } else {
      // el API de las pruebas va SIN correo: un canal sin configurar no muestra sus textos ni la casilla, solo lo dice (la casilla la cubre RuleModal.l264.test.tsx)
      await expect(email).toContainText('Este canal todavía no está configurado en Teikem.')
      await expect(single).toHaveCount(0)
    }
    await regla.getByRole('button', { name: 'Cancelar' }).click()
  }
})
