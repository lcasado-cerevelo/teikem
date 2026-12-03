// Verificación VISUAL del portal (web) con Playwright: sirve el export web (npm run export:visual) con un API simulado y guarda capturas de las pantallas principales en visual-shots/.
// Uso: npm run visual  (o node scripts/visual-check.cjs). El API simulado vive en este archivo (api()); no toca ningún servidor real.
// Recorre el portal compilado (web) con Playwright contra un API simulado y guarda capturas. Uso: node run.js
const http = require('http')
const fs = require('fs')
fs.mkdirSync(process.env.PORTAL_SHOTS_DIR || require('path').join(__dirname, '..', 'visual-shots'), { recursive: true })
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = process.env.PORTAL_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const OUT = process.env.PORTAL_SHOTS_DIR || path.join(__dirname, '..', 'visual-shots')
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.css': 'text/css', '.svg': 'image/svg+xml' }

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0])
  let f = path.join(ROOT, p)
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, 'index.html')
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
})

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const consignees = [
  { publicId: uuid(1), name: T('Farmacia Norte', 'North Pharmacy'), line1: 'Calle 1 #12', city: 'Bayamón', state: 'PR' },
  { publicId: uuid(2), name: T('Colmado Sur', 'South Grocery'), line1: T('Av. Principal 22', 'Main Ave. 22'), city: 'Ponce', state: 'PR' },
  { publicId: uuid(3), name: T('Farmacia del Sur', 'Southside Pharmacy'), line1: 'Calle 9', city: 'Ponce', state: 'PR' },
  { publicId: uuid(4), name: T('Clínica San Pablo', 'Saint Paul Clinic'), line1: 'Carr. 2 km 10', city: 'Caguas', state: 'PR' },
]
const statuses = [['DELIVERED', T('Entregada', 'Delivered')], ['IN_TRANSIT', T('En tránsito', 'In transit')], ['FAILED', T('Intento fallido', 'Failed attempt')], ['PICKED_UP', T('Recogida', 'Picked up')]]
const orders = Array.from({ length: 9 }, (_, i) => ({
  publicId: uuid(100 + i), waybillNumber: `W-${1000 + i}`, orderNumber: `ORD-${200 + i}`, clientInvoiceNumber: `F-${50 + i}`,
  consigneeName: consignees[i % 4].name, consigneeCity: consignees[i % 4].city, consigneeState: 'PR', serviceTypeLabel: T('Entrega estándar', 'Standard delivery'),
  totalPieces: (i % 3) + 1, codAmount: i % 2 ? 25.5 * (i + 1) : 0, status: statuses[i % 4][0], statusLabel: statuses[i % 4][1], createdAtUtc: `2026-10-${String(10 + i).padStart(2, '0')}T14:00:00Z`,
}))
const page = (items) => ({ items, total: items.length, skip: 0, take: 20 })
const stock = Array.from({ length: 8 }, (_, i) => ({ productPublicId: uuid(300 + i), sku: `SKU-${100 + i}`, productName: `${T('Producto de ejemplo', 'Sample product')} ${i + 1}`, warehousePublicId: uuid(9), warehouseCode: 'ALM-DEPOT', warehouseName: 'Advance Depot', lotNumber: i % 3 ? null : `L${i}`, expiryDate: i % 3 ? null : '2027-03-01', onHand: 100 + i * 7, reserved: i, available: 100 + i * 6 }))

const svgLogo = '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="36" viewBox="0 0 180 36"><rect width="36" height="36" rx="8" fill="#F37123"/><text x="46" y="25" font-family="Arial" font-weight="700" font-size="20" fill="#ffffff">ADVANCE</text></svg>'

function api(method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace('/api/v1/portal', '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b), ctype: 'application/json' })
  if (u.pathname.endsWith('/brand/logos/lockup-inverted')) return { status: 200, body: svgLogo, ctype: 'image/svg+xml' }
  if (u.pathname === '/api/v1/me/language' && method === 'PUT') return json({ lang: JSON.parse(body).lang })
  if (p === '/auth/login' && method === 'POST') return json({ status: 'ok', tokens: { accessToken: 'a', refreshToken: 'r', accessExpiresAtUtc: '2099-01-01T00:00:00Z', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', tenantId: 1, preferredLang: LANG === 'en' ? 'es' : 'en' } })
  if (p === '/me') return json({ fullName: 'Luis Casado', email: 'luis@axiscare.com', mfaEnabled: true, currentClient: { publicId: uuid(7), name: 'AxisCare', tenantName: 'Advance Logistics', isCurrent: true }, clients: [{ publicId: uuid(7), name: 'AxisCare', tenantName: 'Advance Logistics', isCurrent: true }], capabilities: { transport: true, warehouse: true, canSeeValue: true, canCreateProducts: false, canCreateArrivals: false, canCreateExits: false, companyName: 'Advance Depot' } })
  if (p === '/brand') return json({ brandingJson: process.env.BRAND_JSON ?? null, logoSlots: ['lockup-inverted'] })
  if (p === '/summary') return json({ totalOrders: 128, byStatus: statuses.map(([s, l], i) => ({ status: s, statusLabel: l, count: [90, 20, 6, 12][i] })), recentOrders: orders.slice(0, 6) })
  if (p === '/indicators') return json({ created: 40, delivered: 30, onTimePct: 96, onTime: 29, deliveredWithPromise: 30, avgDeliveryHours: 22.5, failedAttempts: 3, openNow: 12, inTransitNow: 4, invoiceBalance: 1520.5, overdueInvoices: 1, codToRemit: 350 })
  if (p === '/orders' && method === 'GET') return json(page(orders))
  if (p === '/orders' && method === 'POST') return json({ publicId: uuid(555), waybillNumber: `W-${2000 + Math.floor(Math.random() * 900)}`, orderNumber: 'ORD-900', status: 'SUBMITTED', statusLabel: T('Sometida', 'Submitted') })
  if (p === '/order-form') return json({ canCreate: true, consignees: consignees.map((c, i) => ({ ...c, code: `C-${100 + i}`, postalCode: '00959', phone: i % 2 ? '+1 787 555 0100' : null })), pickups: [], maxPackages: 50, clientTypesInvoiceNumber: true, clientAssignsOrderNumber: false, serviceTypes: [{ code: 'STD', label: T('Entrega estándar', 'Standard delivery') }, { code: 'EXP', label: T('Expreso', 'Express') }], packageTypes: [{ code: 'BOX', label: T('Caja', 'Box') }, { code: 'ENV', label: T('Sobre', 'Envelope') }], defaultServiceType: 'STD', defaultPackageType: 'BOX' })
  if (p === '/consignee-notices/consignees/bulk') return json({ done: 2, failed: 1, items: [{ publicId: uuid(1), name: T('Farmacia Norte', 'North Pharmacy'), ok: true }, { publicId: uuid(2), name: T('Colmado Sur', 'South Grocery'), ok: true }, { publicId: uuid(3), name: T('Farmacia del Sur', 'Southside Pharmacy'), ok: false, message: T('El consignatario no tiene correo registrado.', 'The consignee has no email on file.') }] })
  if (u.pathname.endsWith('/auth/trusted-browsers')) return json([])
  if (p === '/invoices') return json(page([{ publicId: uuid(401), number: 'F-0001', status: 'ISSUED', statusLabel: T('Emitida', 'Issued'), issueDate: '2026-10-05', dueDate: '2026-11-04', currency: 'USD', total: 1200, paid: 200, balance: 1000 }, { publicId: uuid(402), number: 'F-0002', status: 'OVERDUE', statusLabel: T('Vencida', 'Overdue'), issueDate: '2026-09-01', dueDate: '2026-09-30', currency: 'USD', total: 520.5, paid: 0, balance: 520.5 }, { publicId: uuid(403), number: 'F-0003', status: 'PAID', statusLabel: T('Pagada', 'Paid'), issueDate: '2026-08-01', dueDate: '2026-08-31', currency: 'USD', total: 300, paid: 300, balance: 0 }]))
  if (p === '/warehouse/stock') return json({ ...page(stock), total: stock.length })
  if (p === '/warehouse/products') return json(page(stock.map((s, i) => ({ publicId: s.productPublicId, sku: s.sku, name: s.productName, brand: T('Marca', 'Brand'), category: 'General', barcode: `77700${i}`, onHand: s.onHand, available: s.available, trackingType: i % 3 ? 'NONE' : 'LOT' }))))
  if (p === '/warehouse/movements') return json(page(stock.map((s, i) => ({ id: i + 1, type: i % 2 ? T('Salida', 'Outbound') : T('Entrada', 'Inbound'), sku: s.sku, productName: s.productName, quantity: i % 2 ? -5 : 20, warehouseCode: 'ALM-DEPOT', lotNumber: null, reference: `REC-0000${i}`, reason: null, createdAtUtc: `2026-10-${String(10 + i).padStart(2, '0')}T12:00:00Z` }))))
  if (p === '/warehouse/valuation') return json({ ...page(stock.map((s) => ({ productPublicId: s.productPublicId, sku: s.sku, productName: s.productName, onHand: s.onHand, unitCost: 4.25, value: s.onHand * 4.25 }))), totalValue: 5200, totalQty: 900, unvaluedQty: 0, method: 'AVERAGE' })
  if (p.startsWith('/orders/')) return json({ ...orders[0], promisedDate: '2026-10-12', stepLabels: [T('Sometida', 'Submitted'), T('Recogida', 'Picked up'), T('En tránsito', 'In transit'), T('Entregada', 'Delivered')], delivery: { name: T('Farmacia Norte', 'North Pharmacy'), line1: 'Calle 1 #12', city: 'Bayamón', state: 'PR', postalCode: '00959' }, packages: [{ description: T('Cajas de medicina', 'Boxes of medicine'), pieces: 2, weightKg: 4.5 }], timeline: [] })
  if (p === '/messages/unread') return json({ unread: 2 })
  if (p === '/messages' && method === 'GET') return json({ messages: [{ id: 1, body: T('Buenas, ¿cuándo sale el envío W-1003?', 'Hi, when does shipment W-1003 go out?'), mine: true, senderName: 'Luis Casado', createdAtUtc: '2026-10-21T14:00:00Z' }, { id: 2, body: T('Sale hoy en la ruta de la tarde. Le avisamos al entregar.', 'It goes out today on the afternoon route. We will let you know on delivery.'), mine: false, senderName: 'Maria', createdAtUtc: '2026-10-21T14:20:00Z' }], hasMore: false, unread: 0 })
  if (p === '/consignee-messages/unread') return json({ unread: 1 })
  if (p === '/consignee-messages' && method === 'GET') return json(page([{ publicId: uuid(1), consigneeName: T('Farmacia Norte', 'North Pharmacy'), personName: 'Ana Rivera', lastMessagePreview: T('¿A qué hora llega hoy?', 'What time does it arrive today?'), lastMessageAtUtc: '2026-10-22T13:00:00Z', unread: 1 }, { publicId: uuid(2), consigneeName: T('Colmado Sur', 'South Grocery'), personName: 'Pedro Díaz', lastMessagePreview: T('Recibido, gracias.', 'Received, thank you.'), lastMessageAtUtc: '2026-10-20T10:00:00Z', unread: 0 }]))
  if (p === '/consignee-notices' && method === 'GET') return json({ enabled: true, lang: LANG, emailConfigured: true, canEdit: true })
  if (p === '/consignee-notices/consignees') return json(page(consignees.map((c, i) => ({ publicId: c.publicId, name: c.name, city: c.city, email: i % 3 === 2 ? null : `contacto${i}@ejemplo.com`, phone: i % 2 ? '+17875550100' : null, acceptsEmail: i === 0, acceptsSms: false }))))
  if (p === '/auth/config') return json({ captchaRequired: false })
  if (u.pathname.endsWith('/legal/status')) return json({ required: false, accepted: true })
  if (u.pathname.endsWith('/legal/current')) return json({ version: '1', lang: LANG, privacy: T('<p>Política de privacidad de ejemplo</p>', '<p>Sample privacy policy</p>'), terms: T('<p>Términos de ejemplo</p>', '<p>Sample terms</p>'), title: 'Legal' })
  return json({})
}

async function main() {
  await new Promise((r) => server.listen(8099, r))
  const browser = await chromium.launch()
  const notes = []
  async function open(viewport, name, route, { brand = null, run, noSession = false } = {}) {
    process.env.BRAND_JSON = brand ?? ''
    const ctx = await browser.newContext({ viewport })
    const pg = await ctx.newPage()
    const errors = []
    pg.on('pageerror', (e) => errors.push(String(e)))
    pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await ctx.addInitScript((lang) => { localStorage.setItem('teikem.cliente.lang', lang) }, LANG)
    if (!noSession) await ctx.addInitScript((lang) => {
      localStorage.setItem('teikem.cliente.session', JSON.stringify({ accessToken: 'a', refreshToken: 'r', accessExpiresAtUtc: '2099-01-01T00:00:00Z', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', tenantId: 1 }))
      localStorage.setItem('teikem.cliente.lang', lang)
    }, LANG)
    await pg.route('**/api/v1/**', async (route) => {
      const req = route.request()
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h })
      const r = api(req.method(), req.url())
      return route.fulfill({ status: r.status, headers: { ...h, 'content-type': r.ctype }, body: r.body })
    })
    await pg.goto(`http://localhost:8099${route}`)
    await pg.waitForTimeout(1500)
    try { if (run) await run(pg) } catch (e) { notes.push(name + ' FALLO: ' + String(e.message).split(String.fromCharCode(10))[0]) }
    await pg.waitForTimeout(500)
    await pg.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false })
    notes.push(`${name}: ${errors.length ? 'ERRORES ' + errors.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  // Selector de idioma (Lote F2): sin recargar, una llamada PUT /me/language por cambio y solo con sesión; el idioma del servidor no pisa lo elegido en el aparato.
  async function langChecks() {
    const OTHER = LANG === 'en' ? 'es' : 'en'
    const ok = (name, cond, extra = '') => { notes.push(`${cond ? 'OK   ' : 'MAL  '} ${name} ${extra}`) }
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
    await ctx.addInitScript((lang) => { localStorage.setItem('teikem.cliente.lang', lang) }, LANG)
    const pg = await ctx.newPage()
    const calls = []
    await pg.route('**/api/v1/**', async (route) => {
      const req = route.request()
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h })
      if (new URL(req.url()).pathname === '/api/v1/me/language') calls.push({ withSession: !!req.headers().authorization, body: req.postData() })
      const r = api(req.method(), req.url(), req.postData())
      return route.fulfill({ status: r.status, headers: { ...h, 'content-type': r.ctype }, body: r.body })
    })
    const shot = async (name) => { await pg.waitForTimeout(500); await pg.screenshot({ path: path.join(OUT, `${name}.png`) }) }
    const submitLabel = (lang) => (lang === 'en' ? 'Sign in' : 'Entrar')
    const sizes = async () => Promise.all(['es', 'en'].map((l) => pg.getByTestId(`lang-${l}`).first().boundingBox()))
    // 1) Login, sin sesión
    await pg.goto('http://localhost:8099/login')
    await pg.waitForTimeout(1500)
    const b1 = await sizes()
    ok('login: botones del selector >= 44 px', b1.every((b) => b && b.height >= 44), JSON.stringify(b1.map((b) => b && [Math.round(b.width), Math.round(b.height)])))
    ok('login: idioma local ' + LANG, (await pg.getByTestId('login-submit').innerText()).trim() === submitLabel(LANG))
    await pg.evaluate(() => { globalThis.__marca = 'x' })
    await pg.getByTestId(`lang-${OTHER}`).click()
    await pg.waitForTimeout(500)
    ok('login: cambia a ' + OTHER + ' sin recargar', (await pg.getByTestId('login-submit').innerText()).trim() === submitLabel(OTHER) && (await pg.evaluate(() => globalThis.__marca)) === 'x')
    await shot(`f2b-login-${OTHER}`)
    await pg.getByTestId(`lang-${LANG}`).click()
    await pg.waitForTimeout(500)
    ok('login: sin sesión, 0 llamadas PUT /me/language', calls.length === 0, String(calls.length))
    await shot(`f2b-login-${LANG}`)
    // 2) Entrar: el servidor devuelve el idioma contrario y no debe pisar lo elegido aquí
    await pg.getByTestId('login-email').fill('luis@axiscare.com')
    await pg.getByTestId('login-password').fill('Clave-de-prueba-1')
    await pg.getByTestId('login-submit').click()
    await pg.waitForTimeout(2500)
    ok('al entrar: llegó a la app', !pg.url().includes('/login'), pg.url())
    const welcome = await pg.locator('body').innerText()
    ok('al entrar: el idioma del servidor (' + OTHER + ') no pisó el del aparato', LANG === 'en' ? welcome.includes('Settings') || welcome.includes('Orders') : welcome.includes('Ajustes') || welcome.includes('Órdenes') || welcome.includes('Envíos'))
    ok('al entrar: 0 llamadas (nada pendiente)', calls.length === 0, String(calls.length))
    // 3) Ajustes, con sesión
    await pg.goto('http://localhost:8099/settings')
    await pg.waitForTimeout(1500)
    const b2 = await sizes()
    ok('ajustes: botones del selector >= 44 px', b2.every((b) => b && b.height >= 44), JSON.stringify(b2.map((b) => b && [Math.round(b.width), Math.round(b.height)])))
    await pg.evaluate(() => { globalThis.__marca = 'y' })
    await pg.getByTestId(`lang-${OTHER}`).click()
    await pg.waitForTimeout(800)
    ok('ajustes: cambia a ' + OTHER + ' sin recargar', (await pg.locator('body').innerText()).includes(OTHER === 'en' ? 'Settings' : 'Ajustes') && (await pg.evaluate(() => globalThis.__marca)) === 'y')
    ok('ajustes: UNA llamada con sesión y el idioma elegido', calls.length === 1 && calls[0].withSession && JSON.parse(calls[0].body).lang === OTHER, JSON.stringify(calls))
    await shot(`f2b-ajustes-${OTHER}`)
    await pg.getByTestId(`lang-${LANG}`).click()
    await pg.waitForTimeout(800)
    ok('ajustes: volver a ' + LANG + ' = segunda llamada', calls.length === 2 && JSON.parse(calls[1].body).lang === LANG, String(calls.length))
    await shot(`f2b-ajustes-${LANG}`)
    await ctx.close()
  }

  const D = { width: 1440, height: 900 }
  const M = { width: 390, height: 844 }
  await open(D, '01-home', '/home')
  await open(D, '02-orders', '/orders')
  await open(D, '03-new-order-quick', '/order/new')
  await open(D, '04-new-order-quick-filled', '/order/new', {
    run: async (pg) => {
      // todo con el teclado: Tab recorre, flechas y Enter escogen el consignatario, Enter guarda
      await pg.getByTestId('quick-invoice').focus()
      await pg.keyboard.press('Tab')   // consignatario (desde la fecha, Tab recorre primero mes/día/año del calendario del navegador)
      await pg.keyboard.type(T('farm', 'phar'))
      await pg.waitForTimeout(300)
      await pg.keyboard.press('Enter')   // toma el primero y el foco pasa al desplegable Paquete
      await pg.waitForTimeout(200)
      await pg.keyboard.press('ArrowDown')   // en el desplegable: cambia a «Sobre»
      await pg.keyboard.press('Tab')   // COD
      await pg.keyboard.type('40')
      await pg.keyboard.press('Tab')   // desplegable Servicio
      await pg.keyboard.press('ArrowDown')   // «Expreso»
      await pg.keyboard.press('Enter')   // Enter en el desplegable guarda la fila
      await pg.waitForTimeout(800)
      await pg.getByTestId('quick-consignee').fill(T('colmado', 'groc'))
      await pg.waitForTimeout(300)
    },
  })
  await open(D, '05-invoices', '/invoices')
  await open(D, '06-warehouse', '/warehouse')
  await open(D, '07-reports', '/reports', {
    run: async (pg) => {
      await pg.getByTestId('report-shipments').click()
      await pg.getByTestId('report-run').click()
      await pg.waitForTimeout(800)
    },
  })
  await open(D, '08-home-brand-carretera', '/home', { brand: '{"preset":"carretera"}' })
  await open(M, '09-mobile-home', '/home')
  await open(M, '10-mobile-new-order', '/order/new')
  await open(D, '11-accept-invite', '/accept-invite?email=ana%40cliente.co&token=abc', { noSession: true })
  await open(D, '12-order-detail', '/order/' + uuid(100))
  await open(D, '13-reports-bystatus', '/reports', { run: async (pg) => { await pg.getByTestId('report-byStatus').click(); await pg.getByTestId('report-run').click(); await pg.waitForTimeout(800) } })
  await open(D, '14-login', '/login', { noSession: true })
  await open(D, '15-messages', '/messages')
  await open(D, '15b-messages-consignee', '/messages', { run: async (pg) => { await pg.getByTestId('conv-' + uuid(1)).click(); await pg.waitForTimeout(600) } })
  await open(D, '16-consignee-notices', '/consignee-notices')
  await open(D, '16b-consignee-notices-bulk', '/consignee-notices', { run: async (pg) => { await pg.getByTestId('notices-select-visible').click(); await pg.getByTestId('notices-bulk-email-on').click(); await pg.waitForTimeout(300) } })
  await open(D, '17-new-order-detailed', '/order/new', { run: async (pg) => { await pg.getByTestId('neworder-mode-detailed').click(); await pg.waitForTimeout(400); await pg.getByTestId('consignee').fill('cl'); await pg.waitForTimeout(300); await pg.getByTestId('consignee-suggest-0').click(); await pg.waitForTimeout(300) } })
  await open(D, '02b-orders-range', '/orders', { run: async (pg) => { await pg.getByTestId('orders-range-preset').selectOption('custom'); await pg.waitForTimeout(300); await pg.getByTestId('orders-range-from').fill('2026-10-01'); await pg.waitForTimeout(300) } })
  await open(M, '21-mobile-new-order-detailed', '/order/new', { run: async (pg) => { await pg.getByTestId('consignee').fill(T('farm', 'phar')); await pg.waitForTimeout(300); await pg.getByTestId('consignee-suggest-0').click(); await pg.waitForTimeout(300) } })
  await open(M, '22-mobile-consignee-notices', '/consignee-notices')
  await open(M, '18-mobile-orders', '/orders')
  await open(D, '19-settings', '/settings')
  await open(M, '20-mobile-messages', '/messages')
  await langChecks()
  console.log(notes.join('\n'))
  await browser.close()
  server.close()
}
// Q5 (barrido en inglés): el recorrido de web-app/e2e reutiliza el API simulado sin correr la verificación visual.
module.exports = { api }
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1) })
