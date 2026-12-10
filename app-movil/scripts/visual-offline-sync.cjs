// Verificación VISUAL del Lote 268 en la app móvil exportada a web (PENDIENTES DE ENVIAR, SINCRONIZACIÓN y RESOLUCIÓN de los pedidos de venta tomados sin
// conexión). Con Playwright y un API SIMULADO (api() y push() de este archivo, con la semántica del Lote 266: clave + revisión, CHECK sin solicitar, SUBMIT con la
// confirmación una vez, faltante, precio que subió, vencido con «pedir autorización», descarte): no toca ningún servidor real ni manda correo.
//  1) «sync»: cuatro pedidos guardados sin señal → «Pedidos» con el aviso y el acceso → «Pendientes de enviar» sin señal → vuelve la señal: la sincronización
//     automática los sube en CHECK (falta confirmar / requieren atención) → Inicio con «requieren atención» → resolver el faltante («Dejar 3 …») y el precio
//     («Aceptar los precios nuevos») → «Sincronizar» con UNA huella para todos → enviados y uno esperando autorización → «Sincronizar» otra vez no duplica.
//  2) «password»: sin huella en el teléfono: la hoja de la contraseña con el resumen, una contraseña equivocada (el mensaje del servidor) y la buena.
//  3) «office»: un pedido que la oficina cambió (edited_elsewhere) y descartar uno ya subido (el servidor cancela el borrador).
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/ EXPO_PUBLIC_VISUAL_BIOMETRIC=1 npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light npm run visual:offlinesync
// Capturas a 360 px en ../docs/manual/frontend/img/l268-app-*.png.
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
const PERMS = ['sales.create', 'sales.view', 'sales.offline', 'clients.read', 'locations.read', 'inventory.view']
const WAREHOUSE = { publicId: uuid(21), code: 'PR1', name: 'Almacén PRUEBA', isMain: true }
const OPTS = [{ method: 'COD_CASH', methodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), isPrefill: true }]
const CLIENTS = {
  a: { publicId: uuid(11), code: '1001', name: T('Cliente PRUEBA Norte', 'TEST Client North'), status: 'ACTIVE', taxExempt: 'NONE', overdue: { decision: 'NONE', overdue: 0 } },
  b: { publicId: uuid(12), code: '1002', name: T('Cliente PRUEBA Sur', 'TEST Client South'), status: 'ACTIVE', taxExempt: 'NONE', overdue: { decision: 'NONE', overdue: 0 } },
  c: { publicId: uuid(13), code: '1003', name: T('Cliente PRUEBA Este', 'TEST Client East'), status: 'ACTIVE', taxExempt: 'NONE', overdue: { decision: 'NONE', overdue: 0 } },
  d: { publicId: uuid(14), code: '1004', name: T('Cliente PRUEBA Oeste', 'TEST Client West'), status: 'ACTIVE', taxExempt: 'NONE', overdue: { decision: 'BLOCK', overdue: 1234.5, oldestDays: 45 } },
}
for (const c of Object.values(CLIENTS)) Object.assign(c, { paymentTerm: null, requireOrderSignature: false, physicalAddress: null, consignees: [], credit: null, allowedPaymentOptions: OPTS, paymentOptions: OPTS })
const P = { a: uuid(41), b: uuid(42), c: uuid(43) }
const PRODUCTS = [
  { publicId: P.a, sku: 'PRB-100', name: T('Producto PRUEBA A', 'TEST product A'), brand: 'PRUEBA', soldToAll: true, price: 7, priceSource: 'GENERAL', taxRatePct: 11.5 },
  { publicId: P.b, sku: 'PRB-200', name: T('Producto PRUEBA B', 'TEST product B'), brand: 'PRUEBA', soldToAll: true, price: 5, priceSource: 'GENERAL', taxRatePct: 11.5 },
  { publicId: P.c, sku: 'PRB-300', name: T('Producto PRUEBA C', 'TEST product C'), brand: 'PRUEBA', soldToAll: true, price: 3.25, priceSource: 'GENERAL', taxRatePct: 11.5 },
]
/** Lo disponible HOY en el servidor simulado (el B no alcanza para 10) y el precio de HOY (el C subió de 3.25 a 3.50). */
const SERVER_STOCK = { [P.a]: 100, [P.b]: 3, [P.c]: 50 }
const SERVER_PRICE = { [P.a]: 7, [P.b]: 5, [P.c]: 3.5 }
const META = () => ({
  serverTimeUtc: new Date().toISOString(), generatedAtUtc: new Date().toISOString(), maxAgeHours: 72, warnAgeHours: 12, photosEnabled: false, submitMode: 'ALWAYS',
  paymentMethods: [{ code: 'COD_CASH', label: OPTS[0].methodLabel }], paymentTerms: [], warehouses: [WAREHOUSE], sharedConsignees: [],
  permissions: { canPrice: false, canLoosenPayment: false, canOverrideCredit: false, canOverrideOverdue: false }, portfolioMode: 'ROUTE',
  counts: { clients: 4, products: 3, offerPhotos: 0, clientsCapped: false }, maxOrdersPerPush: 20, maxPageSize: 500,
})
const money = (n) => `$${n.toFixed(2)}`

/** Un pedido guardado en el teléfono («Pendiente de enviar»), como lo deja el Lote 267. */
function localOrder(n, client, lines, extra = {}) {
  const captured = Date.now() - (60 - n) * 60_000
  const cart = lines.map(([p, qty]) => {
    const prod = PRODUCTS.find((x) => x.publicId === p)
    return { productPublicId: p, sku: prod.sku, name: prod.name, price: prod.price, priceSource: 'GENERAL', isKit: false, kitAdjustable: false, isPromotion: false, imagePublicId: null, quantity: String(qty), components: null }
  })
  const sub = cart.reduce((a, l) => a + Number(l.quantity) * l.price, 0)
  const total = Math.round((sub + cart.reduce((a, l) => a + Math.round(Number(l.quantity) * l.price * 11.5) / 100, 0)) * 100) / 100
  return {
    key: uuid(800 + n), tenantId: 1, userId: 7, revision: 2, state: 'PENDING',
    draft: {
      wizard: { orderPublicId: null, number: null, clientPublicId: client.publicId, clientLabel: `${client.code} · ${client.name}`, warehousePublicId: WAREHOUSE.publicId, isUrgent: false, notes: '', paymentMethod: 'COD_CASH', paymentTerm: '', isConsignment: false, cart, deliveryMode: 'PICKUP', consigneePublicId: null, requiredDate: '', authorizedByName: 'Carmen PRUEBA' },
      payNote: '', paymentChangeNote: null, signature: null, allowBackorder: false, requestAuthorization: extra.ask ? { note: T('Cliente de años', 'Long-time client') } : null, lastStep: 'AUTHORIZATION',
    },
    problems: [], serverPublicId: null, number: null, serverUpdatedAtUtc: null, capturedAt: new Date(captured).toISOString(), createdAt: captured, updatedAt: captured,
    catalogGeneratedAtUtc: new Date(captured - 3600_000).toISOString(), localConfirmation: 'BIOMETRIC', clientPublicId: client.publicId, clientName: client.name, estimatedTotal: total, lastSentRevision: null,
    ...extra.over,
  }
}

/** POST /sync/sales/orders simulado (SalesOfflinePushService del Lote 266, lo que se necesita para la prueba). */
function push(st, body) {
  st.pushes.push(JSON.parse(JSON.stringify(body)))
  const now = new Date().toISOString()
  if (body.mode === 'SUBMIT') {
    const a = body.auth || {}
    if (a.authMethod === 'PASSWORD' && a.password !== 'Prueba-2026!') return { status: 400, body: { title: T('Hay errores de validación.', 'There are validation errors.'), errors: { password: [T('Contraseña incorrecta.', 'Incorrect password.')] } } }
  }
  const results = body.orders.map((o) => {
    let e = st.server.get(o.clientOrderKey)
    const state = () => (e ? { publicId: e.publicId, number: e.number, status: e.status, total: e.total, updatedAtUtc: e.updatedAtUtc } : undefined)
    const out = (outcome, problems = []) => ({ clientOrderKey: o.clientOrderKey, revision: o.revision, outcome, order: state(), problems })
    if (o.discard) {
      if (!e) return out('DISCARDED')
      if (e.status === 'DRAFT') { e.status = 'CANCELLED'; return out('DISCARDED') }
      return out('DISCARDED')
    }
    if (!e) {
      st.seq++
      e = { publicId: uuid(700 + st.seq), number: `OV-${String(100 + st.seq).padStart(5, '0')}`, status: 'DRAFT', revision: o.revision, requested: 0, updatedAtUtc: now, total: 0 }
      st.server.set(o.clientOrderKey, e)
    } else if (e.status === 'CANCELLED') {
      return out('CANCELLED', [{ code: 'order_cancelled', message: T(`La orden ${e.number} se canceló en la oficina; este pedido ya no se puede enviar.`, `Order ${e.number} was cancelled at the office; this order can no longer be sent.`), actions: ['DISCARD'] }])
    } else if (e.status !== 'DRAFT') {
      return out('ACCEPTED')
    } else if (e.awaiting) {
      return out('AWAITING_AUTHORIZATION')   // con la solicitud pendiente (Lote 258) no se toca: se dice cómo va
    } else if (o.revision > e.revision) {
      e.revision = o.revision
      e.updatedAtUtc = now
    }
    const lines = o.lines || []
    e.total = Math.round(lines.reduce((a, l) => a + l.quantity * SERVER_PRICE[l.productPublicId] * 1.115, 0) * 100) / 100
    const problems = []
    const raised = lines.filter((l) => SERVER_PRICE[l.productPublicId] > (l.expectedUnitPrice ?? 0))
    if (raised.length && !o.acceptNewPrices) {
      const oldT = lines.reduce((a, l) => a + l.quantity * l.expectedUnitPrice, 0)
      const newT = lines.reduce((a, l) => a + l.quantity * SERVER_PRICE[l.productPublicId], 0)
      problems.push({ code: 'price_changed', message: T(`Cambió el precio de ${raised.length} producto(s) desde la descarga: el total pasa de ${money(oldT)} a ${money(newT)}.`, `The price of ${raised.length} product(s) changed since the download: the total goes from ${money(oldT)} to ${money(newT)}.`), oldPrice: oldT, newPrice: newT, actions: ['ACCEPT_PRICES', 'EDIT', 'DISCARD'] })
    }
    if (!o.allowBackorder) {
      lines.forEach((l, i) => {
        const av = SERVER_STOCK[l.productPublicId]
        if (l.quantity > av) {
          const sku = PRODUCTS.find((p) => p.publicId === l.productPublicId).sku
          problems.push({ code: 'insufficient_stock', message: T(`No alcanza el inventario de ${sku}: pedido ${l.quantity}, disponible ${av}, faltante ${l.quantity - av}.`, `Not enough inventory of ${sku}: ordered ${l.quantity}, available ${av}, missing ${l.quantity - av}.`), field: `lines[${i}]`, lineNo: i + 1, productPublicId: l.productPublicId, ordered: l.quantity, available: av, actions: ['CHANGE_QUANTITY', 'REMOVE_PRODUCT', 'BACKORDER', 'RETRY'] })
        }
      })
    }
    const blocked = o.clientPublicId === CLIENTS.d.publicId
    const overdueMsg = T('El cliente tiene $1,234.50 vencido (la factura más vieja lleva 45 días).', 'The client has $1,234.50 overdue (the oldest invoice is 45 days old).')
    if (blocked && !o.requestAuthorization) problems.push({ code: 'overdue_blocked', message: overdueMsg, actions: ['REQUEST_AUTHORIZATION', 'OVERRIDE_OVERDUE', 'RETRY'] })
    if (problems.length) return out('NEEDS_ATTENTION', problems)
    if (body.mode === 'CHECK') return out('CHECKED', blocked ? [{ code: 'overdue_warning', message: overdueMsg, actions: [] }] : [])
    if (blocked) { e.awaiting = true; return out('AWAITING_AUTHORIZATION') }
    e.status = 'REQUESTED'
    e.requested++
    return out('ACCEPTED')
  })
  return { status: 200, body: { serverTimeUtc: now, results } }
}

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  st.calls.push(`${method} ${p}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Compañía PRUEBA', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Vendedor PRUEBA', email: 'vendedor@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sync/sales/meta') return json(META())
  if (p === '/sync/sales/clients') return json({ items: Object.values(CLIENTS), nextCursor: null })
  if (p === '/sync/sales/products') return json({ items: PRODUCTS, nextCursor: null })
  if (p === '/sync/sales/prices') return json({ items: [], nextCursor: null })
  if (p === '/sync/sales/stock') return json({ warehouses: [WAREHOUSE], products: [], kits: [] })
  if (p === '/sync/sales/orders' && method === 'POST') {
    const r = push(st, JSON.parse(body || '{}'))
    return { status: r.status, body: JSON.stringify(r.body) }
  }
  if (p === '/sales-orders/submit-auth') return json({ mode: 'ALWAYS', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: false, biometricAllowed: true, sessionAllowed: false, trustedNetworkEnabled: false })
  if (p === '/sales-orders') return json({ items: [], total: 0 })
  if (p === '/sales-orders/authorizations') return json({ items: [], total: 0 })
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME}`
  const ok = (cond, what) => notes.push(`${cond ? 'OK ' : 'MAL'} ${what}`)

  async function run(name, init, steps) {
    const st = { offline: false, calls: [], blocked: [], pushes: [], server: new Map(), seq: 0, bio: { available: true, enabled: false, ok: true }, ...init }
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME, timezoneId: 'America/Puerto_Rico' })
    const seed = { catalog: JSON.stringify({ gen: Date.now() - 3600_000, clients: Object.values(CLIENTS), products: PRODUCTS, prices: [], stock: JSON.stringify({ warehouses: [WAREHOUSE], products: [], kits: [] }) }), info: JSON.stringify({ meta: META(), downloadedAt: Date.now() - 3600_000, clients: 4, products: 3, prices: 0 }), gen: String(Date.now() - 3600_000) }
    await ctx.addInitScript(({ theme, seed, bio }) => {
      try { Object.defineProperty(Navigator.prototype, 'connection', { get: () => undefined, configurable: true }) } catch { /* sin cambio */ }
      if (sessionStorage.getItem('visual.init')) return
      sessionStorage.setItem('visual.init', '1')
      localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Vendedor PRUEBA' }, companies: [], driverOnly: false }))
      localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
      localStorage.setItem('teikem.visual.biometric', JSON.stringify(bio))
      localStorage.setItem('teikem.sales.catalog.1', seed.catalog)
      localStorage.setItem('sales.info.1', seed.info)
      localStorage.setItem('sales.gen.1', seed.gen)
    }, { theme: THEME, seed, bio: st.bio })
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
      const res = api(st, req.method(), req.url(), req.postData())
      return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
    })
    st.goOffline = async () => { st.offline = true; await ctx.setOffline(true); await pg.waitForTimeout(800) }
    st.goOnline = async () => { st.offline = false; await ctx.setOffline(false); await pg.waitForTimeout(400) }
    st.seedOrders = (list) => pg.evaluate((l) => localStorage.setItem('teikem.sales.orders', JSON.stringify(l)), list)
    st.orders = () => pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.sales.orders') ?? '[]'))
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
    const shot = async (n, tall = 0) => {
      if (tall) await pg.setViewportSize({ width: 360, height: tall })
      await pg.waitForTimeout(600)
      const file = path.join(OUT, `l268-app-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
      if (tall) await pg.setViewportSize({ width: 360, height: 780 })
    }
    try {
      await steps(pg, shot, st)
    } catch (e) {
      notes.push(`MAL ${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `l268-app-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|ERR_INTERNET_DISCONNECTED|Failed to load resource|404|403|400|500|Network ?Error/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  const visible = (loc) => loc.locator('visible=true').first()
  const toOrders = async (pg) => {
    await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).first().click({ timeout: 15000 })
    await pg.getByTestId('sales-new').waitFor({ timeout: 10000 })
    await pg.waitForTimeout(500)
  }
  const toPending = async (pg) => {
    await visible(pg.getByTestId('pending-link')).click({ timeout: 10000 })
    await visible(pg.getByTestId('sync-panel')).waitFor({ timeout: 10000 })
    await pg.waitForTimeout(500)
  }
  const stateOf = async (st, key) => (await st.orders()).find((o) => o.key === key)?.state
  const waitStates = async (pg, st, want, timeout = 15000) => {
    const end = Date.now() + timeout
    for (;;) {
      const list = await st.orders()
      if (Object.entries(want).every(([k, s]) => list.find((o) => o.key === k)?.state === s)) return true
      if (Date.now() > end) return false
      await pg.waitForTimeout(300)
    }
  }
  const openRow = async (pg, key) => {
    await visible(pg.getByTestId(`pending-row-${key}`)).click()
    await visible(pg.getByTestId('resolve-sheet')).waitFor({ timeout: 8000 })
    await pg.waitForTimeout(400)
  }
  const closeSheet = async (pg) => {
    await visible(pg.getByTestId('resolve-close')).click()
    await pg.waitForTimeout(500)
  }

  // 1) Sin señal → vuelve la señal (CHECK automático) → resolver → «Sincronizar» con UNA huella → no duplica
  await run('sync', {}, async (pg, shot, st) => {
    const A = localOrder(1, CLIENTS.a, [[P.a, 5]])
    const B = localOrder(2, CLIENTS.b, [[P.a, 2], [P.b, 10]])
    const C = localOrder(3, CLIENTS.c, [[P.c, 8]])
    const D = localOrder(4, CLIENTS.d, [[P.a, 1]], { ask: true })
    await st.goOffline()
    await st.seedOrders([A, B, C, D])
    await toOrders(pg)
    await visible(pg.getByTestId('pending-link')).waitFor({ timeout: 8000 })
    const banner = await visible(pg.getByTestId('unsent-banner')).innerText()
    ok(banner.includes(T('Tienes 4 pedidos sin enviar', 'You have 4 unsent orders')), `pedidos: aviso «${banner.split('\n')[0]}»`)
    await shot('mis-pedidos')
    await toPending(pg)
    ok((await pg.getByTestId('pending-section-PENDING').locator('visible=true').count()) === 1, 'pendientes: los cuatro en «Pendientes de enviar» sin señal')
    ok(st.pushes.length === 0, `sin señal no se mandó nada (${st.pushes.length})`)
    await shot('pendientes-sin-senal', 920)

    await st.goOnline()
    const settled = await waitStates(pg, st, { [A.key]: 'NEEDS_CONFIRM', [B.key]: 'NEEDS_ATTENTION', [C.key]: 'NEEDS_ATTENTION', [D.key]: 'NEEDS_CONFIRM' })
    ok(settled, 'vuelve la señal: CHECK automático (A y D falta confirmar; B faltante y C precio requieren atención)')
    ok(st.pushes.length === 1 && st.pushes[0].mode === 'CHECK' && !st.pushes[0].auth && st.pushes[0].orders.length === 4, `CHECK automático: un envío de 4 sin confirmación (${st.pushes.map((p) => `${p.mode}:${p.orders.length}`).join(', ')})`)
    ok(st.pushes[0].orders.every((o) => !('Idempotency-Key' in o)) && [...st.server.values()].every((e) => e.requested === 0), 'CHECK no solicitó ninguna orden (sin reserva ni correo)')
    await pg.waitForTimeout(600)
    await shot('pendientes-revisados', 1200)

    // Inicio con el aviso de atención
    for (let i = 0; i < 4; i++) {
      await pg.goBack()
      await pg.waitForTimeout(700)
      if ((await pg.getByTestId('sales-new').locator('visible=true').count()) === 0 && (await pg.getByTestId('sync-panel').locator('visible=true').count()) === 0) break
    }
    await visible(pg.getByTestId('unsent-banner')).waitFor({ timeout: 8000 })
    const home = await visible(pg.getByTestId('unsent-banner')).innerText()
    ok(home.includes(T('requieren atención', 'need attention')), `inicio: «${home.replace(/\n/g, ' / ')}»`)
    await shot('inicio-atencion')
    await visible(pg.getByTestId('unsent-banner')).click()
    await visible(pg.getByTestId('sync-panel')).waitFor({ timeout: 8000 })

    // resolver el faltante: «Dejar 3 de PRB-200 (lo disponible)»
    await openRow(pg, B.key)
    ok((await pg.getByTestId('problem-insufficient_stock').locator('visible=true').count()) === 1, 'faltante: qué pasó con el mensaje del servidor')
    await shot('resolver-faltante', 940)
    await visible(pg.getByTestId('action-SET_QUANTITY')).click()
    await visible(pg.getByTestId('resolve-done')).waitFor({ timeout: 8000 })
    const b = (await st.orders()).find((o) => o.key === B.key)
    ok(b.revision === 3 && b.draft.wizard.cart[1].quantity === '3', `faltante: revisión ${b.revision}, cantidad ${b.draft.wizard.cart[1].quantity}`)
    await closeSheet(pg)
    // resolver el precio: «Aceptar los precios nuevos»
    await openRow(pg, C.key)
    await shot('resolver-precio', 1100)
    await visible(pg.getByTestId('action-ACCEPT_PRICES')).click()
    await visible(pg.getByTestId('resolve-done')).waitFor({ timeout: 8000 })
    await closeSheet(pg)
    const rechecked = await waitStates(pg, st, { [B.key]: 'NEEDS_CONFIRM', [C.key]: 'NEEDS_CONFIRM' })
    ok(rechecked, 'corregidos: el servidor los revisó otra vez (falta confirmar)')
    ok(st.pushes.slice(1).every((p) => p.mode === 'CHECK') && st.pushes.slice(1).some((p) => p.orders.some((o) => o.clientOrderKey === C.key && o.acceptNewPrices === true && o.revision === 3)), 'precio: viaja acceptNewPrices con la revisión nueva')

    // «Sincronizar» con UNA huella para los cuatro
    const before = st.pushes.length
    await visible(pg.getByTestId('sync-ready')).waitFor()
    const ready = await visible(pg.getByTestId('sync-ready')).innerText()
    ok(ready.includes('4'), `listos: «${ready}»`)
    await visible(pg.getByTestId('sync-now')).click()
    const sent = await waitStates(pg, st, { [A.key]: 'SENT', [B.key]: 'SENT', [C.key]: 'SENT', [D.key]: 'AWAITING_AUTH' })
    ok(sent, 'sincronizar: tres enviadas y una esperando autorización (vencido con «pedir autorización»)')
    const submits = st.pushes.slice(before).filter((p) => p.mode === 'SUBMIT')
    ok(submits.length === 1 && submits[0].orders.length === 4 && submits[0].auth?.authMethod === 'BIOMETRIC', `confirmación única: ${submits.map((p) => `${p.orders.length} con ${p.auth?.authMethod}`).join(', ')}`)
    const sim = await pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.visual.biometric') ?? '{}'))
    ok(sim.prompts === 1 && (sim.lastPrompt ?? '').includes(T('Enviar 4 pedido(s)', 'Send 4 order(s)')), `huella pedida una vez: «${sim.lastPrompt}» (${sim.prompts})`)
    await pg.waitForTimeout(600)
    await shot('sincronizado', 1000)
    // otra vez: nada listo → solo pregunta por el que espera autorización; no duplica
    await visible(pg.getByTestId('sync-now')).click()
    await pg.waitForTimeout(1500)
    const requested = [...st.server.values()].map((e) => e.requested)
    ok(st.server.size === 4 && requested.every((n) => n <= 1) && st.pushes.filter((p) => p.mode === 'SUBMIT').length === 1, `sin duplicar: ${st.server.size} órdenes, solicitadas ${requested.join('/')}`)
    ok((await stateOf(st, D.key)) === 'AWAITING_AUTH', 'el que espera autorización sigue esperando')
    const local = JSON.stringify(await st.orders())
    ok(!local.includes('Prueba-2026'), 'ninguna contraseña en el teléfono')
    await openRow(pg, A.key)
    await shot('enviado-detalle')
    await closeSheet(pg)
  })

  // 2) Sin huella: la contraseña con el resumen; una equivocada (mensaje del servidor) y la buena
  await run('password', { bio: { available: false, enabled: false, ok: false } }, async (pg, shot, st) => {
    const A = localOrder(5, CLIENTS.a, [[P.a, 2]], { over: { state: 'NEEDS_CONFIRM' } })
    const B = localOrder(6, CLIENTS.b, [[P.a, 1]])
    await st.seedOrders([A, B])
    await toOrders(pg)
    await toPending(pg)
    await visible(pg.getByTestId('sync-now')).click()
    await visible(pg.getByTestId('password-summary')).waitFor({ timeout: 8000 })
    const sum = await visible(pg.getByTestId('password-summary')).innerText()
    ok(sum.includes(T('2 pedido(s)', '2 order(s)')), `contraseña: resumen «${sum}»`)
    await shot('confirmar-contrasena')
    const pw = visible(pg.getByLabel(T('Contraseña', 'Password'), { exact: true }))
    await pw.fill('equivocada')
    await visible(pg.getByRole('button', { name: T('Enviar', 'Send'), exact: true })).click()
    await visible(pg.getByText(T('Contraseña incorrecta.', 'Incorrect password.'))).waitFor({ timeout: 8000 })
    ok((await stateOf(st, A.key)) === 'NEEDS_CONFIRM' && ['PENDING', 'NEEDS_CONFIRM'].includes(await stateOf(st, B.key)), 'contraseña equivocada: nada se envió, quedan como estaban')
    await shot('contrasena-mal')
    await pw.fill('Prueba-2026!')
    await visible(pg.getByRole('button', { name: T('Enviar', 'Send'), exact: true })).click()
    const sent = await waitStates(pg, st, { [A.key]: 'SENT', [B.key]: 'SENT' })
    const subs = st.pushes.filter((p) => p.mode === 'SUBMIT')
    ok(sent && subs.length === 2 && subs.every((p) => p.auth?.authMethod === 'PASSWORD' && p.orders.length === 2), `contraseña buena: enviadas (${subs.length} intentos de SUBMIT)`)
    ok(!JSON.stringify(await st.orders()).includes('Prueba-2026') && !(await pg.evaluate(() => JSON.stringify(localStorage))).includes('Prueba-2026'), 'la contraseña no quedó guardada')
  })

  // 3) La oficina cambió la orden (edited_elsewhere) y descartar uno ya subido
  await run('office', {}, async (pg, shot, st) => {
    const E = localOrder(7, CLIENTS.a, [[P.a, 4]], { over: { state: 'NEEDS_ATTENTION', revision: 3, lastSentRevision: 2, serverPublicId: uuid(791), number: 'OV-00191', problems: [{ code: 'edited_elsewhere', message: T('La orden OV-00191 se modificó en la oficina; revise antes de enviar.', 'Order OV-00191 was modified at the office; review it before sending.'), actions: ['USE_SERVER_VERSION', 'DISCARD'] }] } })
    const F = localOrder(8, CLIENTS.b, [[P.a, 1]], { over: { state: 'NEEDS_CONFIRM', lastSentRevision: 2, serverPublicId: uuid(792), number: 'OV-00192', sync: { attempted: true } } })
    st.server.set(E.key, { publicId: uuid(791), number: 'OV-00191', status: 'DRAFT', revision: 2, requested: 0, total: 31.22 })
    st.server.set(F.key, { publicId: uuid(792), number: 'OV-00192', status: 'DRAFT', revision: 2, requested: 0, total: 7.81 })
    await st.seedOrders([E, F])
    await toOrders(pg)
    await toPending(pg)
    await openRow(pg, E.key)
    ok((await pg.getByTestId('action-USE_SERVER_VERSION').locator('visible=true').count()) === 1, 'oficina: «Usar la versión de la oficina» y «Descartar»')
    await shot('resolver-oficina', 1100)
    await closeSheet(pg)
    await openRow(pg, F.key)
    await visible(pg.getByTestId('action-DISCARD')).click()
    await visible(pg.getByTestId('discard-confirm')).waitFor({ timeout: 8000 })
    await shot('descartar', 1000)
    await visible(pg.getByTestId('discard-yes')).click()
    await visible(pg.getByTestId('resolve-done')).waitFor({ timeout: 8000 })
    await closeSheet(pg)
    const gone = await waitStates(pg, st, { [F.key]: 'DISCARDED' })
    ok(gone && st.server.get(F.key).status === 'CANCELLED' && st.pushes.some((p) => p.orders.some((o) => o.clientOrderKey === F.key && o.discard === true)), 'descartar: el servidor canceló el borrador (discard)')
    await pg.waitForTimeout(500)
    await shot('descartado', 1000)
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
