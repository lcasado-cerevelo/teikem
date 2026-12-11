// Verificación VISUAL del Lote 267 en la app móvil exportada a web (pedido de venta SIN CONEXIÓN: descarga y pedido local): la descarga con su avance en «Mis
// pedidos», el asistente sin señal con la cartera descargada (precio del cliente, vencido, crédito estimado, existencias, «Total estimado» y «El envío se calcula al
// enviar»), «Guardar para enviar» con la huella simulada, el pedido «Pendiente de enviar» en «Mis pedidos» y el aviso «Tienes N pedidos sin enviar» en Inicio;
// el aviso de las 12 h y el bloqueo de las 72 h; sin datos descargados. (Lote 268: el pedido se retoma desde «Pendientes de enviar» → «Corregir el pedido».) Con Playwright y un API SIMULADO (api() de este archivo): no toca ningún servidor real ni
// manda correo. «Sin señal» = el contexto del navegador sin red (navigator.onLine = false, NetInfo lo ve) y el API simulado corta toda llamada.
// La web guarda lo descargado en memoria y localStorage (db.web.ts); el teléfono usa SQLite (no se prueba aquí).
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/ EXPO_PUBLIC_VISUAL_BIOMETRIC=1 npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light npm run visual:offline
// Capturas a 360 px en ../docs/manual/frontend/img/l267-app-*.png.
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = process.env.MOVIL_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', '..', 'docs', 'manual', 'frontend', 'img')
const PORT = 8097
fs.mkdirSync(OUT, { recursive: true })
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.css': 'text/css', '.svg': 'image/svg+xml' }

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0])
  let f = path.join(ROOT, p)
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, 'index.html')
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
})

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const PERMS = ['sales.create', 'sales.view', 'sales.offline', 'clients.read', 'clients.create_basic', 'locations.read', 'inventory.view']
const WAREHOUSE = { publicId: uuid(21), code: 'PR1', name: 'Bayamón', isMain: true }
const OPTS = [
  { method: 'COD_CASH', methodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), isPrefill: false },
  { method: 'CREDIT', methodLabel: T('Crédito', 'Credit'), term: 'NET30', termLabel: T('Neto 30', 'Net 30'), isPrefill: true },
]
const CLIENTS = [
  {
    publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE', paymentTerm: 'NET30', paymentTermLabel: T('Neto 30', 'Net 30'), requireOrderSignature: false, taxExempt: 'NONE',
    physicalAddress: { publicId: uuid(51), name: 'Física', line1: 'Calle 1', city: 'Bayamón', postalCode: '00961' },
    consignees: [{ publicId: uuid(52), name: T('Almacén Norte', 'North Warehouse'), line1: 'Carr. 2 km 10', city: 'Bayamón', postalCode: '00959' }],
    credit: { limit: 500, exposure: 380, available: 120 },
    overdue: { decision: 'BLOCK', overdue: 1234.5, oldestDays: 45, message: T('El cliente tiene $1,234.50 vencido (la factura más vieja lleva 45 días).', 'The client has $1,234.50 overdue (the oldest invoice is 45 days old).'), stale: false, cutoffDate: '2026-12-05' },
    allowedPaymentOptions: OPTS, paymentOptions: OPTS, canLoosenPayment: false,
  },
  { publicId: uuid(12), code: '2001', name: T('Colmado Ángel', 'Angel Grocery'), status: 'ACTIVE', paymentTerm: 'CASH', requireOrderSignature: false, taxExempt: 'ALL', physicalAddress: { publicId: uuid(53), line1: 'Calle Sol 5', city: 'Caguas' }, consignees: [], credit: { limit: null, exposure: 0 }, overdue: { decision: 'NONE', overdue: 0 }, allowedPaymentOptions: [OPTS[0]], paymentOptions: OPTS },
  { publicId: uuid(13), code: '3001', name: T('Bodega Sur', 'South Store'), status: 'PROSPECT', paymentTerm: null, requireOrderSignature: true, taxExempt: 'NONE', physicalAddress: null, consignees: [], credit: null, overdue: null, allowedPaymentOptions: [OPTS[0]], paymentOptions: OPTS },
]
const P = { gloves: uuid(41), glovesL: uuid(42), mask: uuid(43), alcohol: uuid(44), kit: uuid(45), tape: uuid(46) }
const PRODUCTS = [
  { publicId: P.gloves, sku: '52800', name: T('Guantes de nitrilo M', 'Nitrile gloves M'), brand: 'Kimtech', soldToAll: true, price: 7, priceSource: 'GENERAL', taxRatePct: 11.5 },
  { publicId: P.glovesL, sku: '52810', name: T('Guantes de nitrilo L', 'Nitrile gloves L'), brand: 'Kimtech', soldToAll: true, price: 7.5, priceSource: 'GENERAL', taxRatePct: 0 },
  { publicId: P.mask, sku: '61000', name: T('Mascarilla N95', 'N95 mask'), brand: 'Kimtech', soldToAll: true, price: 2, priceSource: 'OFFER', isPromotion: true, offerName: T('Diciembre', 'December'), offerValidFrom: '2026-12-01', offerValidTo: '2026-12-31', imagePublicId: uuid(901), taxRatePct: 11.5 },
  { publicId: P.alcohol, sku: '70010', name: T('Alcohol 70 %', 'Alcohol 70%'), brand: null, soldToAll: true, price: 3.25, priceSource: 'GENERAL', taxRatePct: 11.5 },
  { publicId: P.kit, sku: 'KIT-NAV', name: T('Kit navideño', 'Holiday kit'), brand: 'Kimtech', isKit: true, isOfferKit: true, soldToAll: false, price: null, taxRatePct: 0 },
  { publicId: P.tape, sku: '80000', name: T('Cinta 3M', '3M tape'), brand: '3M', soldToAll: true, price: 4, priceSource: 'GENERAL', taxRatePct: 11.5 },
]
const PRICES = [
  { clientPublicId: uuid(11), productPublicId: P.gloves, available: true, price: 6.25, priceSource: 'CLIENT_LIST' },
  { clientPublicId: uuid(11), productPublicId: P.kit, available: true, price: 18, priceSource: 'OFFER', isPromotion: true, offerName: T('Solo Norte', 'North only'), offerValidFrom: '2026-12-01', offerValidTo: '2026-12-20' },
  { clientPublicId: uuid(11), productPublicId: P.tape, available: false, price: null, priceSource: 'NONE' },
]
const STOCK = {
  warehouses: [WAREHOUSE],
  products: [
    { productPublicId: P.gloves, stock: [{ warehousePublicId: WAREHOUSE.publicId, available: 100 }] },
    { productPublicId: P.glovesL, stock: [{ warehousePublicId: WAREHOUSE.publicId, available: 3 }] },
    { productPublicId: P.mask, stock: [{ warehousePublicId: WAREHOUSE.publicId, available: 40 }] },
    { productPublicId: P.alcohol, stock: [{ warehousePublicId: WAREHOUSE.publicId, available: 12 }] },
  ],
  kits: [],
}
const META = () => ({
  serverTimeUtc: new Date().toISOString(), generatedAtUtc: new Date().toISOString(), today: '2026-12-09', maxAgeHours: 72, warnAgeHours: 12, photosEnabled: true, submitMode: 'ALWAYS', submitWindowMinutes: 30,
  paymentMethods: [{ code: 'COD_CASH', label: OPTS[0].methodLabel }, { code: 'CREDIT', label: OPTS[1].methodLabel }], paymentTerms: [{ code: 'NET30', label: OPTS[1].termLabel }],
  warehouses: [WAREHOUSE], sharedConsignees: [{ publicId: uuid(60), name: T('Centro de distribución', 'Distribution center'), line1: 'Calle 5', city: 'Caguas' }],
  permissions: { canPrice: false, canLoosenPayment: false, canOverrideCredit: false, canOverrideOverdue: false }, portfolioMode: 'ROUTE',
  counts: { clients: CLIENTS.length, products: PRODUCTS.length, offerPhotos: 1, clientsCapped: false }, maxOrdersPerPush: 20, maxPageSize: 500,
})
/** Una firma dibujada (PNG 300×90, trazo azul marino sobre blanco): la web no tiene el lienzo de la firma (WebView), así que el pedido retomado la trae puesta. */
function signaturePng() {
  const zlib = require('zlib')
  const w = 300
  const h = 90
  const px = Buffer.alloc((w * 3 + 1) * h, 255)
  for (let y = 0; y < h; y++) px[y * (w * 3 + 1)] = 0
  const dot = (x, y) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const xx = Math.round(x) + dx
      const yy = Math.round(y) + dy
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
      const i = yy * (w * 3 + 1) + 1 + xx * 3
      px[i] = 3; px[i + 1] = 32; px[i + 2] = 75
    }
  }
  for (let x = 20; x < 280; x += 0.25) dot(x, 45 + Math.sin(x / 11) * 22 * Math.sin(x / 60) + (x > 200 ? (x - 200) / 6 : 0))
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(px)), chunk('IEND', Buffer.alloc(0))])
  return `data:image/png;base64,${png.toString('base64')}`
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64')

function api(st, method, url) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  st.calls.push(`${method} ${p}${u.search}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Ana Rivera', email: 'ana@ejemplo.com', preferredLang: LANG, mfaEnabled: true })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sync/sales/meta') return st.metaFails ? json({ title: 'Error' }, 500) : json(META())
  if (p === '/sync/sales/clients') {
    // dos páginas para probar el cursor
    const cursor = u.searchParams.get('cursor')
    return cursor === 'c2' ? json({ items: CLIENTS.slice(2), nextCursor: null }) : json({ items: CLIENTS.slice(0, 2), nextCursor: 'c2' })
  }
  if (p === '/sync/sales/products') return json({ items: PRODUCTS, nextCursor: null })
  if (p === '/sync/sales/prices') return json({ items: PRICES, nextCursor: null })
  if (p === '/sync/sales/stock') return json(STOCK)
  if (p === '/sales-orders') return json({ items: [], total: 0 })
  if (p === '/sales-orders/authorizations') return json({ items: [], total: 0 })
  return json([])
}

/** Lo que el teléfono tendría de una descarga de hace `hoursAgo` horas (para los avisos de 12 h y 72 h sin esperar). */
function seeded(hoursAgo) {
  const gen = Date.now() - hoursAgo * 3600_000
  const meta = META()
  return {
    catalog: JSON.stringify({ gen, clients: CLIENTS, products: PRODUCTS, prices: PRICES, stock: JSON.stringify(STOCK) }),
    info: JSON.stringify({ meta, downloadedAt: gen, clients: CLIENTS.length, products: PRODUCTS.length, prices: PRICES.length }),
    gen: String(gen),
  }
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME}`
  const ok = (cond, what) => notes.push(`${cond ? 'OK ' : 'MAL'} ${what}`)

  async function run(name, init, steps) {
    const st = { offline: false, metaFails: false, pricesDelay: 0, calls: [], blocked: [], seed: null, ...init }
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME, timezoneId: 'America/Puerto_Rico' })
    await ctx.addInitScript(({ theme, seed }) => {
      // Chromium de escritorio trae navigator.connection sin «type»: NetInfo web lo daría siempre por conectado. Sin él usa navigator.onLine y los eventos
      // online/offline, que es lo que mueve setOffline (en el teléfono, NetInfo nativo).
      try { Object.defineProperty(Navigator.prototype, 'connection', { get: () => undefined, configurable: true }) } catch { /* sin cambio */ }
      if (sessionStorage.getItem('visual.init')) return
      sessionStorage.setItem('visual.init', '1')
      localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Ana Rivera' }, companies: [], driverOnly: false }))
      localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
      localStorage.setItem('teikem.visual.biometric', JSON.stringify({ available: true, enabled: false, ok: true }))
      if (seed) {
        localStorage.setItem('teikem.sales.catalog.1', seed.catalog)
        localStorage.setItem('sales.info.1', seed.info)
        localStorage.setItem('sales.gen.1', seed.gen)
      }
    }, { theme: THEME, seed: st.seed })
    const pg = await ctx.newPage()
    const errors = []
    pg.on('pageerror', (e) => errors.push(String(e)))
    pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await pg.route(`http://localhost:${PORT}/api/**`, async (r) => {
      const req = r.request()
      if (st.offline) {
        st.blocked.push(`${req.method()} ${new URL(req.url()).pathname}`)
        return r.abort('internetdisconnected')
      }
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h })
      if (/\/files\//.test(req.url())) return r.fulfill({ status: 200, headers: { ...h, 'content-type': 'image/png' }, body: PNG })
      if (/\/sync\/sales\/prices/.test(req.url()) && st.pricesDelay) await new Promise((res) => setTimeout(res, st.pricesDelay))
      const res = api(st, req.method(), req.url())
      return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
    })
    st.goOffline = async () => {
      st.offline = true
      await ctx.setOffline(true)
      await pg.waitForTimeout(800)
    }
    if (LANG === 'en') {
      await pg.goto(`http://localhost:${PORT}/profile`)
      await pg.getByText('Inglés').first().click({ timeout: 15000 })
      await pg.waitForTimeout(500)
      await pg.locator('a[href="/"]').first().click()
      await pg.waitForTimeout(1000)
    } else {
      await pg.goto(`http://localhost:${PORT}/`)
      await pg.waitForTimeout(1200)
    }
    const shot = async (n) => {
      await pg.waitForTimeout(600)
      const file = path.join(OUT, `l267-app-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
    }
    try {
      await steps(pg, shot, st)
    } catch (e) {
      notes.push(`MAL ${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `l267-app-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|ERR_INTERNET_DISCONNECTED|Failed to load resource|404|403|400|500|Network Error/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  const visible = (loc) => loc.locator('visible=true').first()
  const toOrders = async (pg) => {
    await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).first().click({ timeout: 15000 })
    await pg.getByTestId('sales-new').waitFor({ timeout: 10000 })
    await pg.waitForTimeout(500)
  }
  const center = (pg, testId) => visible(pg.getByTestId(testId)).evaluate((n) => n.scrollIntoView({ block: 'center' }))
  const next = async (pg) => {
    await pg.getByTestId('sales-next').click()
    await pg.waitForTimeout(700)
  }

  // 1) La descarga con su avance (precios lentos), terminada en «Mis pedidos»; luego el pedido completo SIN SEÑAL y «Guardar para enviar»
  await run('pedido', { pricesDelay: 5000 }, async (pg, shot, st) => {
    await toOrders(pg)
    await visible(pg.getByTestId('offline-progress')).waitFor({ timeout: 8000 })
    const prog = await visible(pg.getByTestId('offline-progress')).innerText()
    ok(/%/.test(prog), `descarga: avance «${prog}»`)
    await shot('descarga')
    await visible(pg.getByTestId('offline-update')).waitFor({ timeout: 15000 })
    const age = await visible(pg.getByTestId('offline-age')).innerText()
    ok(age.includes(T('hace 0 h', '0 h ago')), `descarga: «${age}»`)
    ok(st.calls.includes('GET /sync/sales/clients?take=500&cursor=c2'), 'descarga: segunda página de clientes con el cursor')
    ok(st.calls.some((c) => c.startsWith('GET /sync/sales/stock')), 'descarga: existencias')
    await shot('descargado')

    await st.goOffline()
    await pg.getByTestId('sales-new').click()
    await visible(pg.getByTestId('offline-mode-local')).waitFor({ timeout: 8000 })
    await visible(pg.getByTestId('client-hit-1042')).waitFor({ timeout: 8000 })
    ok((await pg.getByText(T('Para dar de alta un cliente necesitas conexión.', 'You need a connection to add a new client.')).locator('visible=true').count()) === 1, 'cliente nuevo: sin conexión no se ofrece (D11), con el aviso')
    await shot('cliente-buscar')
    await visible(pg.getByTestId('client-hit-1042')).click()
    await visible(pg.getByTestId('credit-estimate')).waitFor({ timeout: 8000 })
    await center(pg, 'credit-estimate')
    await shot('cliente')
    await next(pg)
    await visible(pg.getByLabel(T('Cantidad de 52800', 'Quantity of 52800'), { exact: true })).fill('10')
    await visible(pg.getByLabel(T('Cantidad de 52810', 'Quantity of 52810'), { exact: true })).fill('10')
    await pg.waitForTimeout(500)
    const priceShown = await pg.getByText('$6.25').locator('visible=true').count()
    ok(priceShown > 0, 'productos: el precio del cliente (6.25, no el general 7.00)')
    ok((await pg.getByText('80000').locator('visible=true').count()) === 0, 'productos: lo que no se le vende no sale')
    await visible(pg.getByLabel(T('Cantidad de 52810', 'Quantity of 52810'), { exact: true })).evaluate((n) => n.scrollIntoView({ block: 'center' }))
    await shot('productos')
    await next(pg)
    await visible(pg.getByText(T('El envío se calcula al enviar', 'Shipping is calculated when sending'))).waitFor({ timeout: 8000 })
    await visible(pg.getByText(T('Total estimado', 'Estimated total'))).evaluate((n) => n.scrollIntoView({ block: 'center' }))
    const total = await pg.getByText('$144.69').locator('visible=true').count()
    ok(total > 0, 'entrega: total estimado 62.50 + 75.00 + IVU 7.19 = 144.69')
    await shot('entrega')
    // Fecha requerida con CALENDARIO (DateField): en la web es <input type="date"> con mínimo hoy; «Quitar fecha» la deja vacía
    const dateInput = visible(pg.getByTestId('sales-required-date-input'))
    const today = await pg.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
    ok((await dateInput.getAttribute('type')) === 'date' && (await dateInput.getAttribute('min')) === today, `fecha: calendario con mínimo hoy (${await dateInput.getAttribute('min')})`)
    await dateInput.fill('2026-12-24')
    await dateInput.blur()
    await center(pg, 'sales-required-date')
    ok((await visible(pg.getByTestId('sales-required-date-clear')).count()) === 1, 'fecha: escogida, con «Quitar fecha»')
    const box = await dateInput.boundingBox()
    ok(box && box.height >= 40 && box.height <= 56, `fecha: alto de la caja ${box && Math.round(box.height)} px`)
    await pg.waitForTimeout(600)
    await pg.screenshot({ path: path.join(OUT, `app-fecha-requerida-${suffix}.png`) })
    const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    ok(w.sw <= w.cw, `fecha: sin scroll horizontal (${w.sw}/${w.cw})`)
    await visible(pg.getByTestId('sales-required-date-clear')).click()
    await pg.waitForTimeout(300)
    ok((await dateInput.inputValue()) === '' && (await pg.getByTestId('sales-required-date-clear').locator('visible=true').count()) === 0, 'fecha: «Quitar fecha» la deja vacía')
    await next(pg)
    await visible(pg.getByLabel(T('Nombre de quien autoriza', 'Authorized by (name)'), { exact: true })).fill('Carmen Ortiz')
    await visible(pg.getByTestId('credit-exceeded')).waitFor({ timeout: 8000 })
    await visible(pg.getByRole('switch', { name: T('Pedir autorización al sincronizar', 'Request authorization when syncing') })).click()
    await pg.waitForTimeout(400)
    await pg.getByTestId('sales-save-local').click()
    await visible(pg.getByTestId('local-saved')).waitFor({ timeout: 8000 })
    const sim = await pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.visual.biometric') ?? '{}'))
    ok(sim.prompts === 1, `guardar: huella pedida una vez (${sim.prompts})`)
    const orders = await pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.sales.orders') ?? '[]'))
    const o = orders[0] ?? {}
    ok(orders.length === 1 && o.state === 'PENDING' && o.localConfirmation === 'BIOMETRIC' && /^[0-9a-f-]{36}$/.test(o.key) && o.revision >= 1, `guardar: pedido local ${o.state} rev ${o.revision} ${o.localConfirmation}`)
    ok(o.draft?.allowBackorder === false && o.draft?.requestAuthorization && o.estimatedTotal === 144.69, `guardar: pedir autorización y total ${o.estimatedTotal}`)
    const sent = [...st.calls, ...st.blocked].filter((c) => /sync\/sales\/orders|POST \/(api\/v1\/)?sales-orders/.test(c))
    ok(sent.length === 0, `guardar: ningún pedido se intentó mandar al servidor (${sent.join(', ') || 'ninguno'}; POST en línea antes: ${st.calls.filter((c) => c.startsWith('POST')).join(', ') || 'ninguno'})`)
    await shot('guardado')
    // la web no tiene el lienzo de la firma (WebView): se le pone al pedido guardado una firma dibujada, como la dejaría el teléfono
    const sig = signaturePng()
    await pg.evaluate((dataUrl) => {
      const list = JSON.parse(localStorage.getItem('teikem.sales.orders') ?? '[]')
      if (list[0]) list[0].draft.signature = dataUrl
      localStorage.setItem('teikem.sales.orders', JSON.stringify(list))
    }, sig)
    await pg.getByRole('button', { name: T('Mis pedidos', 'My orders'), exact: true }).last().click()
    // Lote 268: «Pedidos» ya no lista los pedidos del teléfono: tiene el acceso a «Pendientes de enviar», donde se abre el pedido para corregirlo
    await visible(pg.getByTestId('pending-link')).waitFor({ timeout: 8000 })
    await shot('mis-pedidos')
    await visible(pg.getByTestId('pending-link')).click()
    await visible(pg.locator('[data-testid^="pending-row-"]')).click({ timeout: 8000 })
    await visible(pg.getByTestId('action-EDIT-ANY')).click({ timeout: 8000 })
    await visible(pg.getByTestId('local-state')).waitFor({ timeout: 8000 })
    // el paso 4 entero (alto de pantalla mayor para que se vean juntos los avisos, la firma y el botón)
    await pg.setViewportSize({ width: 360, height: 1480 })
    await pg.waitForTimeout(500)
    await shot('autorizacion')
    await pg.setViewportSize({ width: 360, height: 780 })
    const stateTxt = await visible(pg.getByTestId('local-state')).innerText()
    ok(stateTxt === T('Pendiente de enviar', 'Pending to send'), `retomar: abre en Autorización «${stateTxt}»`)
    await shot('retomar')
    // de vuelta al Inicio por el historial (sin señal no se puede recargar la página)
    for (let i = 0; i < 5; i++) {
      await pg.goBack()
      await pg.waitForTimeout(700)
      if ((await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).locator('visible=true').count()) > 0 && (await pg.getByTestId('sales-new').locator('visible=true').count()) === 0) break
    }
    await visible(pg.getByTestId('unsent-banner')).waitFor({ timeout: 8000 })
    const banner = await visible(pg.getByTestId('unsent-banner')).innerText()
    ok(banner.includes(T('Tienes 1 pedido sin enviar', 'You have 1 unsent order')), `inicio: «${banner.split('\n')[0]}»`)
    await shot('inicio')
  })

  // 2) Descarga de hace 20 h (falla la nueva): el aviso de las 12 h; el pedido se puede tomar
  await run('aviso', { seed: seeded(20), metaFails: true }, async (pg, shot, st) => {
    await toOrders(pg)
    await st.goOffline()
    await pg.getByTestId('sales-new').click()
    await visible(pg.getByTestId('offline-warn')).waitFor({ timeout: 8000 })
    ok((await pg.getByTestId('client-hit-1042').locator('visible=true').count()) === 1, 'aviso: se puede tomar el pedido')
    await shot('aviso-12h')
  })

  // 3) Descarga de hace 80 h: no se toman pedidos nuevos sin conexión
  await run('bloqueo', { seed: seeded(80), metaFails: true }, async (pg, shot, st) => {
    await toOrders(pg)
    await visible(pg.getByTestId('offline-blocked')).waitFor({ timeout: 8000 })
    await st.goOffline()
    await pg.getByTestId('sales-new').click()
    await visible(pg.getByTestId('offline-cannot-start')).waitFor({ timeout: 8000 })
    const txt = await visible(pg.getByTestId('offline-blocked')).innerText()
    ok(txt.includes('72') && (await pg.getByTestId('client-hit-1042').locator('visible=true').count()) === 0, `bloqueo: sin asistente, «${txt}»`)
    await shot('bloqueo-72h')
  })

  // 4) Sin datos descargados y sin señal
  await run('sin-datos', { metaFails: true }, async (pg, shot, st) => {
    await toOrders(pg)
    await st.goOffline()
    await pg.getByTestId('sales-new').click()
    await visible(pg.getByTestId('offline-cannot-start')).waitFor({ timeout: 8000 })
    await shot('sin-datos')
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
