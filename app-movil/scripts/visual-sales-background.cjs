// Verificación VISUAL del Lote 270 en la app móvil exportada a web (que los pedidos tomados sin conexión suban solos lo más posible). Con Playwright y un API
// SIMULADO (api() y push() de este archivo, con la semántica del Lote 266): no toca ningún servidor real ni manda correo. En la web no hay avisos del sistema
// ni tarea en segundo plano: los avisos locales se anotan en window.__teikemLocalNotices (salesNotify.ts) y aquí se comprueban.
//  1) «stale»: dos pedidos tomados hace 8 h sin señal y la última sincronización (hecha en segundo plano) hace 7 h → «Pendientes de enviar» con «Última
//     sincronización: hace 7 h», «La hizo el teléfono en segundo plano» y el aviso de más de 6 h; el recordatorio programado («Tienes 2 pedidos sin enviar»,
//     solo de 8:00 a 20:00, cada 2 h como mínimo); descartar ambos → el recordatorio se cancela.
//  2) «attention»: sin señal en Inicio con dos pedidos; vuelve la señal → la sincronización automática (CHECK) deja uno «Requiere atención» (inventario) →
//     el aviso local «Un pedido necesita tu atención» UNA vez; otra vuelta de la señal no lo repite; «Pendientes de enviar» con «hace un momento».
//  3) «backoff»: un pedido en su espera más larga (30 min) por falta de señal: al abrir no se manda (respeta el backoff); al volver la señal se manda ya.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/ EXPO_PUBLIC_VISUAL_BIOMETRIC=1 npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light npm run visual:salesbackground
// Capturas a 360 px en ../docs/manual/frontend/img/l270-app-*.png.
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
}
for (const c of Object.values(CLIENTS)) Object.assign(c, { paymentTerm: null, requireOrderSignature: false, physicalAddress: null, consignees: [], credit: null, allowedPaymentOptions: OPTS, paymentOptions: OPTS })
const P = { a: uuid(41), b: uuid(42) }
const PRODUCTS = [
  { publicId: P.a, sku: 'PRB-100', name: T('Producto PRUEBA A', 'TEST product A'), brand: 'PRUEBA', soldToAll: true, price: 7, priceSource: 'GENERAL', taxRatePct: 11.5 },
  { publicId: P.b, sku: 'PRB-200', name: T('Producto PRUEBA B', 'TEST product B'), brand: 'PRUEBA', soldToAll: true, price: 5, priceSource: 'GENERAL', taxRatePct: 11.5 },
]
const SERVER_STOCK = { [P.a]: 100, [P.b]: 3 }
const META = () => ({
  serverTimeUtc: new Date().toISOString(), generatedAtUtc: new Date().toISOString(), maxAgeHours: 72, warnAgeHours: 12, photosEnabled: false, submitMode: 'ALWAYS',
  paymentMethods: [{ code: 'COD_CASH', label: OPTS[0].methodLabel }], paymentTerms: [], warehouses: [WAREHOUSE], sharedConsignees: [],
  permissions: { canPrice: false, canLoosenPayment: false, canOverrideCredit: false, canOverrideOverdue: false }, portfolioMode: 'ROUTE',
  counts: { clients: 2, products: 2, offerPhotos: 0, clientsCapped: false }, maxOrdersPerPush: 20, maxPageSize: 500,
})

/** Un pedido guardado en el teléfono («Pendiente de enviar») tomado hace `minAgo` minutos. */
function localOrder(n, client, lines, minAgo, over = {}) {
  const captured = Date.now() - minAgo * 60_000
  const cart = lines.map(([p, qty]) => {
    const prod = PRODUCTS.find((x) => x.publicId === p)
    return { productPublicId: p, sku: prod.sku, name: prod.name, price: prod.price, priceSource: 'GENERAL', isKit: false, kitAdjustable: false, isPromotion: false, imagePublicId: null, quantity: String(qty), components: null }
  })
  const sub = cart.reduce((a, l) => a + Number(l.quantity) * l.price, 0)
  const total = Math.round(sub * 1.115 * 100) / 100
  return {
    key: uuid(900 + n), tenantId: 1, userId: 7, revision: 2, state: 'PENDING',
    draft: {
      wizard: { orderPublicId: null, number: null, clientPublicId: client.publicId, clientLabel: `${client.code} · ${client.name}`, warehousePublicId: WAREHOUSE.publicId, isUrgent: false, notes: '', paymentMethod: 'COD_CASH', paymentTerm: '', isConsignment: false, cart, deliveryMode: 'PICKUP', consigneePublicId: null, requiredDate: '', authorizedByName: 'Carmen PRUEBA' },
      payNote: '', paymentChangeNote: null, signature: null, allowBackorder: false, requestAuthorization: null, lastStep: 'AUTHORIZATION',
    },
    problems: [], serverPublicId: null, number: null, serverUpdatedAtUtc: null, capturedAt: new Date(captured).toISOString(), createdAt: captured, updatedAt: captured,
    catalogGeneratedAtUtc: new Date(captured - 3600_000).toISOString(), localConfirmation: 'BIOMETRIC', clientPublicId: client.publicId, clientName: client.name, estimatedTotal: total, lastSentRevision: null,
    ...over,
  }
}

/** POST /sync/sales/orders simulado (CHECK: borrador y faltante; lo que necesita la prueba). */
function push(st, body) {
  st.pushes.push(JSON.parse(JSON.stringify(body)))
  const now = new Date().toISOString()
  const results = body.orders.map((o) => {
    let e = st.server.get(o.clientOrderKey)
    if (!e) {
      st.seq++
      e = { publicId: uuid(700 + st.seq), number: `OV-${String(300 + st.seq).padStart(5, '0')}`, status: 'DRAFT', requested: 0, updatedAtUtc: now, total: 0 }
      st.server.set(o.clientOrderKey, e)
    }
    const order = { publicId: e.publicId, number: e.number, status: e.status, total: e.total, updatedAtUtc: e.updatedAtUtc }
    const problems = []
    ;(o.lines || []).forEach((l, i) => {
      const av = SERVER_STOCK[l.productPublicId]
      if (l.quantity > av) {
        const sku = PRODUCTS.find((p) => p.publicId === l.productPublicId).sku
        problems.push({ code: 'insufficient_stock', message: T(`No alcanza el inventario de ${sku}: pedido ${l.quantity}, disponible ${av}, faltante ${l.quantity - av}.`, `Not enough inventory of ${sku}: ordered ${l.quantity}, available ${av}, missing ${l.quantity - av}.`), field: `lines[${i}]`, lineNo: i + 1, productPublicId: l.productPublicId, ordered: l.quantity, available: av, actions: ['CHANGE_QUANTITY', 'REMOVE_PRODUCT', 'BACKORDER', 'RETRY'] })
      }
    })
    return { clientOrderKey: o.clientOrderKey, revision: o.revision, outcome: problems.length ? 'NEEDS_ATTENTION' : body.mode === 'CHECK' ? 'CHECKED' : 'ACCEPTED', order, problems }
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
    const st = { offline: !!init.startOffline, calls: [], blocked: [], pushes: [], server: new Map(), seq: 0, ...init }
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME, timezoneId: 'America/Puerto_Rico' })
    const seed = {
      catalog: JSON.stringify({ gen: Date.now() - 3600_000, clients: Object.values(CLIENTS), products: PRODUCTS, prices: [], stock: JSON.stringify({ warehouses: [WAREHOUSE], products: [], kits: [] }) }),
      info: JSON.stringify({ meta: META(), downloadedAt: Date.now() - 3600_000, clients: 2, products: 2, prices: 0 }), gen: String(Date.now() - 3600_000),
      orders: JSON.stringify(init.orders ?? []), syncinfo: init.syncinfo ? JSON.stringify(init.syncinfo) : null, perms: PERMS,
    }
    await ctx.addInitScript(({ theme, seed }) => {
      try { Object.defineProperty(Navigator.prototype, 'connection', { get: () => undefined, configurable: true }) } catch { /* sin cambio */ }
      if (sessionStorage.getItem('visual.init')) return
      sessionStorage.setItem('visual.init', '1')
      // con las compañías guardadas (como las deja la app): así arranca también sin señal con el permiso de ventas sin conexión
      localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Vendedor PRUEBA' }, companies: [{ tenantId: 1, name: 'Compañía PRUEBA', blocked: null, permissions: seed.perms, isDriver: false }], driverOnly: false }))
      localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
      localStorage.setItem('teikem.visual.biometric', JSON.stringify({ available: true, enabled: false, ok: true }))
      localStorage.setItem('teikem.sales.catalog.1', seed.catalog)
      localStorage.setItem('sales.info.1', seed.info)
      localStorage.setItem('sales.gen.1', seed.gen)
      localStorage.setItem('teikem.sales.orders', seed.orders)
      // la sesión de ventas que deja la app (Lote 270: la usa la tarea en segundo plano) y lo guardado de la última sincronización
      localStorage.setItem('sales.session', JSON.stringify({ userId: 7, tenantIds: [1] }))
      if (seed.syncinfo) localStorage.setItem('sales.syncinfo.1', seed.syncinfo)
    }, { theme: THEME, seed })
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
    st.goOnline = async () => { st.offline = false; await ctx.setOffline(false); await pg.waitForTimeout(600) }
    st.orders = () => pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.sales.orders') ?? '[]'))
    st.notices = () => pg.evaluate(() => ({ list: globalThis.__teikemLocalNotices ?? [], shows: globalThis.__teikemLocalNoticeShows ?? {} }))
    if (LANG === 'en') {
      // el idioma se cambia en Perfil (necesita la app arrancada; sin señal también funciona)
      await pg.goto(`http://localhost:${PORT}/profile`)
      await pg.getByText('Inglés').first().click({ timeout: 15000 })
      await pg.waitForTimeout(500)
      await pg.locator('a[href="/"]').first().click()
      await pg.waitForTimeout(1000)
    } else {
      await pg.goto(`http://localhost:${PORT}/`)
      await pg.waitForTimeout(1200)
    }
    // sin señal desde el arranque: el API simulado ya rechazaba todo; ahora también el navegador dice «sin conexión»
    if (init.startOffline) {
      await ctx.setOffline(true)
      await pg.waitForTimeout(800)
    }
    const shot = async (n, tall = 0) => {
      if (tall) await pg.setViewportSize({ width: 360, height: tall })
      await pg.waitForTimeout(600)
      const file = path.join(OUT, `l270-app-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
      ok(w.sw <= w.cw, `${n}: sin desplazamiento horizontal`)
      if (tall) await pg.setViewportSize({ width: 360, height: 780 })
    }
    try {
      await steps(pg, shot, st)
    } catch (e) {
      notes.push(`MAL ${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `l270-app-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|ERR_INTERNET_DISCONNECTED|Failed to load resource|404|403|400|500|Network ?Error/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    ok(real.length === 0, `${name}: sin errores de consola`)
    await ctx.close()
  }

  const visible = (loc) => loc.locator('visible=true').first()
  const toPending = async (pg) => {
    await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).first().click({ timeout: 15000 })
    await visible(pg.getByTestId('pending-link')).click({ timeout: 10000 })
    await visible(pg.getByTestId('sync-panel')).waitFor({ timeout: 10000 })
    // el intento del arranque (el navegador todavía creía tener señal) termina con sus dos reintentos: se espera a que quede quieto
    await pg.getByTestId('sync-running').locator('visible=true').first().waitFor({ state: 'detached', timeout: 20000 }).catch(() => undefined)
    await pg.waitForTimeout(500)
  }
  const waitFor = async (pg, fn, timeout = 15000) => {
    const end = Date.now() + timeout
    for (;;) {
      if (await fn()) return true
      if (Date.now() > end) return false
      await pg.waitForTimeout(300)
    }
  }
  const localHour = (ms) => { const d = new Date(new Date(ms).toLocaleString('en-US', { timeZone: 'America/Puerto_Rico' })); return d.getHours() + d.getMinutes() / 60 }

  // 1) Más de 6 h sin sincronizar: «hace 7 h», hecha en segundo plano, el aviso; el recordatorio programado y cancelado al quedar en cero
  const A = localOrder(1, CLIENTS.a, [[P.a, 5]], 8 * 60)
  const B = localOrder(2, CLIENTS.b, [[P.a, 2]], 8 * 60 - 20)
  await run('stale', { startOffline: true, orders: [A, B], syncinfo: { lastRunAt: Date.now() - 7 * 3600_000, lastOkAt: Date.now() - 7 * 3600_000, source: 'background' } }, async (pg, shot, st) => {
    await toPending(pg)
    const ago = await visible(pg.getByTestId('sync-ago')).innerText()
    ok(ago.includes(T('hace 7 h', '7 h ago')), `última sincronización: «${ago.replace(/\n/g, ' / ')}»`)
    ok((await pg.getByTestId('sync-ago-background').locator('visible=true').count()) === 1, 'dice que la hizo el teléfono en segundo plano')
    const stale = await visible(pg.getByTestId('sync-stale')).innerText()
    ok(stale.includes(T('más de 6 h', 'more than 6 h')) && stale.includes(T('Abre la app con señal', 'Open the app with signal')), `aviso de más de 6 h: «${stale.replace(/\n/g, ' / ')}»`)
    await shot('pendientes-atrasados', 1000)
    const got = await waitFor(pg, async () => (await st.notices()).list.some((n) => n.kind === 'SALES_PENDING_REMINDER'))
    const rem = (await st.notices()).list.filter((n) => n.kind === 'SALES_PENDING_REMINDER').sort((a, b) => a.at - b.at)
    ok(got && rem.length === 21, `recordatorio: ${rem.length} programados`)
    ok(rem.length > 0 && rem[0].body.includes(T('Tienes 2 pedidos sin enviar', 'You have 2 unsent orders')), `texto: «${rem[0]?.title} — ${rem[0]?.body}»`)
    ok(rem.every((n) => localHour(n.at) >= 8 && localHour(n.at) <= 20), `todos de 8:00 a 20:00 (${rem.slice(0, 3).map((n) => new Date(n.at).toLocaleTimeString('es-PR', { timeZone: 'America/Puerto_Rico', hour: '2-digit', minute: '2-digit' })).join(', ')} …)`)
    ok(rem.every((n, i) => i === 0 || n.at - rem[i - 1].at >= 2 * 3600_000), 'nunca dos en menos de 2 h')
    ok(rem[0].at - Date.now() >= 29 * 60_000, 'el primero no suena enseguida (30 min como mínimo)')
    // descartar los dos (nunca salieron del teléfono) → el recordatorio se cancela
    for (const o of [A, B]) {
      await visible(pg.getByTestId(`pending-row-${o.key}`)).click()
      await visible(pg.getByTestId('action-DISCARD')).click()
      await visible(pg.getByTestId('discard-yes')).click()
      await visible(pg.getByTestId('resolve-done')).waitFor({ timeout: 8000 })
      await visible(pg.getByTestId('resolve-close')).click()
      await pg.waitForTimeout(400)
    }
    const cancelled = await waitFor(pg, async () => !(await st.notices()).list.some((n) => n.kind === 'SALES_PENDING_REMINDER'), 8000)
    ok(cancelled, 'sin pedidos sin enviar: el recordatorio se canceló')
    ok((await pg.getByTestId('sync-stale').locator('visible=true').count()) === 0, 'sin pedidos esperando, ya no sale el aviso de más de 6 h')
    ok(st.pushes.length === 0, 'sin señal no se mandó nada')
  })

  // 2) Vuelve la señal en Inicio: la automática deja uno en atención → «Un pedido necesita tu atención» una sola vez
  const C = localOrder(3, CLIENTS.a, [[P.a, 4]], 50)
  const D = localOrder(4, CLIENTS.b, [[P.b, 10]], 40)
  await run('attention', { startOffline: true, orders: [C, D] }, async (pg, shot, st) => {
    await pg.waitForTimeout(800)
    ok(st.pushes.length === 0, 'sin señal no se mandó nada')
    await st.goOnline()
    const settled = await waitFor(pg, async () => {
      const list = await st.orders()
      return list.find((o) => o.key === C.key)?.state === 'NEEDS_CONFIRM' && list.find((o) => o.key === D.key)?.state === 'NEEDS_ATTENTION'
    })
    ok(settled && st.pushes.length === 1 && st.pushes[0].mode === 'CHECK' && !st.pushes[0].auth, `vuelve la señal: CHECK automático sin confirmación (${st.pushes.map((p) => `${p.mode}:${p.orders.length}`).join(', ')})`)
    const n1 = await waitFor(pg, async () => ((await st.notices()).shows['sales-attention'] ?? 0) === 1, 8000)
    const att = (await st.notices()).list.find((n) => n.kind === 'SALES_NEEDS_ATTENTION')
    ok(n1 && att && att.title === T('Un pedido necesita tu atención', 'An order needs your attention'), `aviso: «${att?.title} — ${att?.body}»`)
    ok(att && att.body.includes(T('No alcanza el inventario', 'Not enough inventory')) && att.data.tenant === '1', 'el aviso dice el cliente y el motivo, y abre la compañía del pedido')
    // otra vuelta de la señal: nada nuevo que mandar ni que avisar
    await st.goOffline()
    await st.goOnline()
    await pg.waitForTimeout(1500)
    ok(((await st.notices()).shows['sales-attention'] ?? 0) === 1, 'no se repite el aviso del mismo pedido')
    ok(st.server.size === 2 && [...st.server.values()].every((e) => e.requested === 0), 'en CHECK nada se solicitó (sin reserva ni correo)')
    await toPending(pg)
    const ago = await visible(pg.getByTestId('sync-ago')).innerText()
    ok(ago.includes(T('hace un momento', 'just now')) || ago.includes(T('hace 1 min', '1 min ago')), `última sincronización: «${ago.replace(/\n/g, ' / ')}»`)
    ok((await pg.getByTestId('sync-stale').locator('visible=true').count()) === 0, 'sin aviso de más de 6 h')
    await shot('pendientes-atencion', 880)
  })

  // 3) El backoff del Lote 268 se respeta al abrir y se reinicia al volver la señal
  const E = localOrder(5, CLIENTS.a, [[P.a, 1]], 30, { sync: { attempts: 6, nextAttemptAt: Date.now() + 30 * 60_000, lastError: 'NETWORK', attempted: false } })
  await run('backoff', { orders: [E] }, async (pg, shot, st) => {
    await pg.waitForTimeout(2500)
    ok(st.pushes.length === 0, `al abrir con señal respeta la espera de 30 min (${st.pushes.length} envíos)`)
    await st.goOffline()
    await st.goOnline()
    const sent = await waitFor(pg, async () => (await st.orders()).find((o) => o.key === E.key)?.state === 'NEEDS_CONFIRM')
    const e = (await st.orders()).find((o) => o.key === E.key)
    ok(sent && st.pushes.length === 1 && st.pushes[0].mode === 'CHECK', `al volver la señal se mandó ya (${st.pushes.length} envío, estado ${e?.state})`)
    ok(e && (e.sync?.attempts ?? 0) === 0, `el backoff empezó de nuevo (intentos ${e?.sync?.attempts})`)
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
  const bad = notes.filter((n) => n.startsWith('MAL') || n.includes('SCROLL HORIZONTAL') || n.includes('ERRORES'))
  console.log(`\n${notes.filter((n) => n.startsWith('OK ')).length} OK, ${bad.length} mal`)
}

main().catch((e) => { console.error(e); process.exit(1) })
