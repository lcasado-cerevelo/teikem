// Verificación VISUAL de la app de almacén en el navegador con Playwright (2026-10-22): registra el aparato, entra con PIN y recorre las pantallas principales en un teléfono (390×844) contra un
// API simulado (fixtures aquí mismo; no toca ningún servidor). La app corre como web con sql.js en lugar de expo-sqlite y expo-secure-store sobre localStorage (ver metro.config.js y scripts/visual/).
// Uso:  npm run export:visual  y luego  npm run visual   →  capturas en visual-shots/ (o PORTAL_SHOTS_DIR).
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const ROOT = process.env.ALMACEN_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const EN = LANG === 'en'
const T = (es, en) => (EN ? en : es)
const OUT = process.env.ALMACEN_SHOTS_DIR || path.join(__dirname, '..', 'visual-shots')
// Lote 265: VISUAL_SALES_MODE=ORDER pone la compañía en «despacho por orden» y recorre el listado Hoy / Más tarde, la búsqueda y los ítems de la orden (capturas 18 a 25)
const SALES_MODE = process.env.VISUAL_SALES_MODE === 'ORDER' ? 'ORDER' : 'BATCH'
fs.mkdirSync(OUT, { recursive: true })
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.ttf': 'font/ttf' }

const server = http.createServer((req, res) => {
  let f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]))
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(ROOT, 'index.html')
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
})

// ------------------------------------------------------------------------------------------------ API simulado
const WH = '11111111-1111-4111-8111-111111111111'
const CLIENT = '22222222-2222-4222-8222-222222222222'
const now = new Date().toISOString()
const prod = (id, sku, name, barcode) => ({ id, publicId: `33333333-3333-4333-8333-${String(id).padStart(12, '0')}`, sku, name, barcode, trackingTypeCode: 'NONE', baseUomCode: 'EA', categoryId: null, ownerClientPublicId: CLIENT, ownerName: 'AxisCare', preferredBinId: null, isActive: true })
const products = [prod(1, '10270KDRSV-1', 'EXERCISE PEDDLE SILVER VEIN', '7501001'), prod(2, '171-AC-201-M', T('GUANTES DE EXAMEN M', 'EXAM GLOVES M'), '7501002'), prod(3, '1040P', T('CAMA 1040 P PEDRIATICA', 'PEDIATRIC BED 1040 P'), '7501003')]
// Lote 262: un producto por lote; la línea del aviso trae lote y vencimiento (la app los propone y el vencimiento es obligatorio)
products.push({ ...prod(4, 'JRB-500', T('JARABE PARA LA TOS 500 ML', 'COUGH SYRUP 500 ML'), '7501004'), trackingTypeCode: 'LOT' })
const bins = [
  { id: 1, code: 'R1', warehousePublicId: WH, zoneId: 1, zoneCode: 'STG', zoneName: T('Recepción', 'Receiving'), zoneTypeCode: 'STAGING', isActive: true, isProvisional: false, maxCapacityQty: 40 },
  { id: 2, code: '01-A-04', warehousePublicId: WH, zoneId: 2, zoneCode: 'PCK', zoneName: 'Picking', zoneTypeCode: 'PICKING', isActive: true, isProvisional: false, maxCapacityQty: 100 },
  { id: 3, code: '01-E-03', warehousePublicId: WH, zoneId: 2, zoneCode: 'PCK', zoneName: 'Picking', zoneTypeCode: 'PICKING', isActive: true, isProvisional: false, maxCapacityQty: 40 },
]
const asns = [
  { id: 5, number: 'LLE-00005', warehousePublicId: WH, clientPublicId: CLIENT, clientName: 'AxisCare', reference: T('PRUEBA-N1', 'TEST-N1'), expectedDate: now.slice(0, 10), statusCode: 'EXPECTED', isActive: true, assignedToUserId: 1, lines: [{ id: 51, productPublicId: products[0].publicId, sku: products[0].sku, productName: products[0].name, expectedQty: 15, postedQty: 0 }, { id: 52, productPublicId: products[1].publicId, sku: products[1].sku, productName: products[1].name, expectedQty: 6, postedQty: 0 }, { id: 53, productPublicId: products[3].publicId, sku: products[3].sku, productName: products[3].name, expectedQty: 12, postedQty: 0, lotNumber: 'L-2030A', expiryDate: '2030-03-31' }] },
  { id: 6, number: 'LLE-00006', warehousePublicId: WH, clientPublicId: CLIENT, clientName: 'AxisCare', reference: T('PRUEBA-N2', 'TEST-N2'), expectedDate: now.slice(0, 10), statusCode: 'EXPECTED', isActive: true, assignedToUserId: null, lines: [{ id: 61, productPublicId: products[2].publicId, sku: products[2].sku, productName: products[2].name, expectedQty: 4, postedQty: 0 }] },
]
const exits = [{ id: 9, publicId: '44444444-4444-4444-8444-000000000009', number: 'SAL-00009', warehousePublicId: WH, clientName: 'AxisCare', reference: T('PRUEBA-S1', 'TEST-S1'), destination: T('Cliente de prueba, San Juan', 'Test customer, San Juan'), statusCode: 'REQUESTED', requiredDate: now.slice(0, 10), requestedAtUtc: now, isActive: true, assignedToUserId: 1, lines: [{ id: 91, productPublicId: products[0].publicId, sku: products[0].sku, productName: products[0].name, qtyOrdered: 5, qtyReserved: 5, qtyShipped: 0, qtyBackordered: 0, reservations: [{ id: 1, binId: 2, binCode: '01-A-04', quantity: 5 }] }] }]
const balances = [{ id: 1, warehousePublicId: WH, binId: 2, productId: 1, productPublicId: products[0].publicId, lotId: null, lotNumber: null, lotExpiryDate: null, qtyOnHand: 40, qtyReserved: 5, updatedAtUtc: now, isActive: true }, { id: 2, warehousePublicId: WH, binId: 3, productId: 2, productPublicId: products[1].publicId, lotId: null, lotNumber: null, lotExpiryDate: null, qtyOnHand: 120, qtyReserved: 0, updatedAtUtc: now, isActive: true }]
// Lote 265: órdenes de venta listas para despachar (hoy, urgente con su documento DSP, mañana a Isla y una que espera la aprobación del cliente)
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const TODAY = isoDay(new Date())
const TOMORROW = isoDay(new Date(Date.now() + 36 * 3600 * 1000))
const soLine = (id, p, qty, binId, binCode, lot) => ({ id, productPublicId: p.publicId, sku: p.sku, productName: p.name, qtyOrdered: qty, qtyReserved: qty, qtyShipped: 0, qtyBackordered: 0, isKit: false, components: null, reservations: [{ binId, binCode, lotId: lot ? 41 : null, lotNumber: lot ?? null, quantity: qty }] })
const so = (id, client, over, lines) => ({ id, publicId: `66666666-6666-4666-8666-${String(id).padStart(12, '0')}`, number: `OV-000${id}`, warehousePublicId: WH, clientName: client, consigneeName: null, statusCode: 'REQUESTED', requiredDate: null, requestedAtUtc: now, isActive: true, assignedToUserId: null, isUrgent: false, awaitingClientApproval: false, dispatchZoneCode: null, zoneGroupCode: null, dispatchDate: TODAY, boardRank: null, dispatchDocumentNumber: null, ...over, lines })
const salesOrders = [
  so(21, T('Farmacia San Juan', 'San Juan Pharmacy'), { consigneeName: T('Sucursal Hato Rey', 'Hato Rey branch'), boardRank: 2, dispatchZoneCode: 'METRO-1', zoneGroupCode: 'METRO' }, [soLine(211, products[0], 5, 2, '01-A-04'), soLine(212, products[1], 3, 3, '01-E-03'), soLine(213, products[3], 4, 3, '01-E-03', 'L-2030A')]),
  so(22, T('Colmado El Coquí', 'El Coquí Grocery'), { isUrgent: true, boardRank: 1, dispatchDocumentNumber: 'DSP-00004' }, [soLine(221, products[1], 2, 3, '01-E-03')]),
  so(23, T('Supermercado Ponce', 'Ponce Supermarket'), { dispatchDate: TOMORROW, boardRank: 3, dispatchZoneCode: 'PONCE', zoneGroupCode: 'ISLA' }, [soLine(231, products[0], 1, 2, '01-A-04')]),
  so(24, T('Cliente nuevo', 'New customer'), { awaitingClientApproval: true, boardRank: 4 }, [soLine(241, products[0], 1, 2, '01-A-04')]),
]
const tasks = [{ id: 70, typeCode: 'PUTAWAY', type: T('Acomodo', 'Putaway'), statusCode: 'PENDING', status: T('Pendiente', 'Pending'), priority: 0, warehousePublicId: WH, warehouseCode: 'ALM-DEPOT', productPublicId: products[0].publicId, sku: products[0].sku, productName: products[0].name, quantity: 5, fromBinId: 1, fromBinCode: 'R1', toBinId: 2, toBinCode: '01-A-04', refEntityCode: 'RECEIPT', refId: 12, refLabel: 'REC-00005', assignedToUserId: 1 }]

const page = (items) => ({ items, nextCursor: null, serverTimeUtc: new Date().toISOString() })

function api(method, url, body) {
  const u = new URL(url)
  const p = u.pathname
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  if (p === '/api/v1/devices/enroll') return json({ devicePublicId: '55555555-5555-4555-8555-555555555555', deviceSecret: 'secreto', tenantName: 'Advance Depot', defaultWarehousePublicId: WH, theme: null, defaultWarehouseReceivingMode: 'PUTAWAY', receiptRequirement: 'FREE', salesDispatchMode: SALES_MODE, receiptBackdateDays: 3 })
  if (p === '/api/v1/auth/device/users') return json([{ userId: 1, fullName: T('Operador Uno', 'Operator One'), initials: 'OU' }, { userId: 2, fullName: T('Supervisor Almacén', 'Warehouse Supervisor'), initials: 'SA' }])
  if (p === '/api/v1/me/language' && method === 'PUT') return json({ lang: JSON.parse(body).lang })
  if (p === '/api/v1/auth/device/login') return json({ preferredLang: EN ? 'es' : 'en', accessToken: 'a.b.c', accessExpiresAtUtc: '2099-01-01T00:00:00Z', refreshToken: 'r', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', tenantId: 1 })
  // Lote 269: la compañía permite registrar recibos de hasta 3 días atrás (el registro y el latido traen receiptBackdateDays)
  if (p === '/api/v1/devices/heartbeat') return json({ isActive: true, defaultWarehousePublicId: WH, theme: null, defaultWarehouseReceivingMode: 'PUTAWAY', receiptRequirement: 'FREE', salesDispatchMode: SALES_MODE, receiptBackdateDays: 3 })
  if (p === '/api/v1/me') return json({ userId: 1, fullName: T('Operador Uno', 'Operator One'), tenantId: 1, tenantName: 'Advance Depot', permissions: ['sales.view', 'warehouse.receive', 'warehouse.pick', 'warehouse.count', 'warehouse.count.capture', 'warehouse.damage', 'warehouse.transfer', 'warehouse.issue', 'inventory.view'], enabledModules: ['WMS_LOTSERIAL'] })
  if (p === '/api/v1/tenant/settings') return json({ name: 'Advance Depot', regionCode: 'PR', timeZoneId: 'America/Puerto_Rico', currencyCode: 'USD', currencySymbol: '$', currencySymbolPosition: 'BEFORE', currencyDecimals: 2, dateOrder: 'MDY', dateSeparator: '/' })
  if (p === '/api/v1/warehouses') return json([{ id: 1, publicId: WH, code: 'ALM-DEPOT', name: 'Advance Depot', statusCode: 'ACTIVE', isActive: true, receivingModeCode: 'PUTAWAY', defaultReceivingBinId: 1, defaultReceivingBinCode: 'R1' }])
  if (p === '/api/v1/sync/products') return json(page(products))
  if (p === '/api/v1/sync/asns') return json(page(asns))
  if (p === '/api/v1/sync/exit-notices') return json(page(exits))
  if (p === '/api/v1/sync/sales-orders') return json(page(salesOrders))
  if (/^\/api\/v1\/sales-orders\/[^/]+\/dispatch$/.test(p) && method === 'POST') {
    // la orden despachada completa ya no está abierta: deja de venir en la siguiente bajada
    const at = salesOrders.findIndex((o) => p.includes(o.publicId))
    if (at >= 0) salesOrders.splice(at, 1)
    return json({ pickBatchPublicId: '77777777-7777-4777-8777-000000000001', pickBatchNumber: 'EMP-00031', order: {} })
  }
  if (p === '/api/v1/sync/bins') return json(page(bins))
  if (p === '/api/v1/sync/balances') return json(page(balances))
  if (p.startsWith('/api/v1/sync/')) return json(page([]))
  if (p === '/api/v1/warehouse-tasks') return json({ items: tasks, total: tasks.length })
  if (p === '/api/v1/warehouse-tasks/assignees') return json([])
  if (p === '/api/v1/warehouse-tasks/putaway-suggestions') return json([])
  if (p === '/api/v1/inventory/exit-options' || p === '/api/v1/manual-issues/reasons') return json([])
  if (p === '/api/v1/receipts' && method === 'GET') return json({ items: [], total: 0 })
  return json({})
}

async function main() {
  await new Promise((r) => server.listen(8097, r))
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  // La base local (sql.js) nace vacía en cada carga: se simula una elección local previa leyendo 'lang' de la tabla kv como LANG.
  // El servidor devuelve el idioma contrario (preferredLang) para comprobar que NO pisa lo elegido en el aparato.
  await ctx.addInitScript((lang) => {
    let sqljs
    Object.defineProperty(globalThis, '__SQLJS__', {
      configurable: true,
      get: () => sqljs,
      set: (v) => {
        const orig = v.Database.prototype.prepare
        v.Database.prototype.prepare = function (sql, ...rest) {
          const st = orig.call(this, sql, ...rest)
          if (!/FROM kv WHERE key/i.test(sql)) return st
          let params = null, done = false
          const b = st.bind.bind(st), s = st.step.bind(st), g = st.getAsObject.bind(st)
          st.bind = (p) => { params = p; done = false; return b(p) }
          st.step = () => (params && params[0] === 'lang' ? (done ? false : (done = true)) : s())
          st.getAsObject = () => (params && params[0] === 'lang' ? { value: lang } : g())
          return st
        }
        sqljs = v
      },
    })
  }, LANG)
  const pg = await ctx.newPage()
  const errors = []
  const langCalls = []
  // Lote 269: cuerpos de los recibos que sube la cola (fecha de recepción y momento de la captura)
  const receiptPosts = []
  pg.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  await pg.route('http://api.test/**', async (route) => {
    const req = route.request()
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h })
    const r = api(req.method(), req.url(), req.postData())
    if (new URL(req.url()).pathname === '/api/v1/me/language') langCalls.push({ withSession: !!req.headers().authorization, body: req.postData() })
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/v1/receipts') receiptPosts.push(req.postData())
    return route.fulfill({ status: r.status, headers: h, body: r.body })
  })
  const shot = async (name) => { await pg.waitForTimeout(700); await pg.screenshot({ path: path.join(OUT, `${name}.png`) }); console.log('captura', name) }
  const tryStep = async (name, fn) => { try { await fn() } catch (e) { console.log('FALLO', name, String(e.message).split('\n')[0]) } }

  await pg.goto('http://localhost:8097/')
  await pg.waitForTimeout(2500)
  await shot('01-registrar')
  await tryStep('registrar', async () => {
    await pg.getByTestId('server-url-input').fill('http://api.test/')
    await pg.getByTestId('enroll-code-input').fill('ABCD1234')
    await pg.getByText(T('Registrar', 'Register'), { exact: true }).last().click()
    await pg.waitForTimeout(2500)
  })
  await shot('02-quien-eres')
  const checks = []
  const check = (name, ok, extra = '') => { checks.push(ok); console.log(ok ? 'OK   ' : 'MAL  ', name, extra) }
  const OTHER = EN ? 'es' : 'en'
  const titleOf = (lang) => (lang === 'en' ? 'Choose your name' : 'Elige tu nombre')
  // Selector SIN sesión: cambia el idioma sin recargar y NO llama al servidor.
  await tryStep('selector sin sesión', async () => {
    const boxes = await Promise.all(['es', 'en'].map((l) => pg.getByTestId(`lang-${l}`).boundingBox()))
    check('botones del selector >= 44 px', boxes.every((b) => b && b.height >= 44 && b.width >= 44), JSON.stringify(boxes.map((b) => b && [Math.round(b.width), Math.round(b.height)])))
    check('el servidor no pisa la elección local (' + LANG + ')', await pg.getByText(titleOf(LANG), { exact: true }).count() > 0)
    await pg.evaluate(() => { globalThis.__marca = 'sin-recargar' })
    await pg.getByTestId(`lang-${OTHER}`).click()
    await pg.waitForTimeout(500)
    check('cambia a ' + OTHER + ' sin recargar', (await pg.getByText(titleOf(OTHER), { exact: true }).count()) > 0 && (await pg.evaluate(() => globalThis.__marca)) === 'sin-recargar')
    await shot(`f2b-login-usuarios-${OTHER}`)
    check('sin sesión: 0 llamadas PUT /me/language', langCalls.length === 0, String(langCalls.length))
    await pg.getByTestId(`lang-${LANG}`).click()
    await pg.waitForTimeout(500)
    check('vuelve a ' + LANG, (await pg.getByText(titleOf(LANG), { exact: true }).count()) > 0)
    check('sin sesión: sigue en 0 llamadas', langCalls.length === 0, String(langCalls.length))
    await shot(`f2b-login-usuarios-${LANG}`)
  })
  await tryStep('usuario', async () => {
    await pg.getByText(T('Operador Uno', 'Operator One')).first().click()
    await pg.waitForTimeout(800)
  })
  await shot('03-pin')
  await tryStep('pin', async () => {
    for (const d of ['1', '2', '3', '4']) await pg.getByText(d, { exact: true }).first().click()
    await pg.waitForTimeout(500)
    const enter = pg.getByText(T('Entrar', 'Sign in'), { exact: true })
    if (await enter.count()) await enter.first().click()
    await pg.waitForTimeout(4000)
  })
  await shot('04-menu')
  await tryStep('selector con sesión', async () => {
    // Al entrar solo sale lo que quedó pendiente de antes (la última elección hecha sin sesión): una llamada, con sesión.
    check('al entrar: 1 llamada pendiente, con sesión, idioma ' + LANG, langCalls.length === 1 && langCalls[0].withSession && JSON.parse(langCalls[0].body).lang === LANG, JSON.stringify(langCalls))
    check('el idioma del servidor (' + OTHER + ') no pisó la elección local', (await pg.getByText(T('Teikem Almacén', 'Teikem Warehouse'), { exact: false }).count()) > 0)
    const before = langCalls.length
    await pg.getByTestId(`lang-${OTHER}`).scrollIntoViewIfNeeded()
    await pg.getByTestId(`lang-${OTHER}`).click()
    await pg.waitForTimeout(800)
    check('inicio cambia a ' + OTHER, (await pg.getByText(OTHER === 'en' ? 'Sign out' : 'Cerrar sesión', { exact: true }).count()) > 0)
    check('una llamada con sesión y el idioma elegido', langCalls.length === before + 1 && langCalls.at(-1).withSession && JSON.parse(langCalls.at(-1).body).lang === OTHER, JSON.stringify(langCalls.slice(before)))
    await pg.getByTestId(`lang-${OTHER}`).scrollIntoViewIfNeeded()
    await shot(`f2b-inicio-${OTHER}`)
    await pg.getByTestId(`lang-${LANG}`).click()
    await pg.waitForTimeout(800)
    check('vuelve a ' + LANG + ' con otra llamada', langCalls.length === before + 2 && JSON.parse(langCalls.at(-1).body).lang === LANG)
    await pg.getByTestId(`lang-${LANG}`).scrollIntoViewIfNeeded()
    await shot(`f2b-inicio-${LANG}`)
    await pg.evaluate(() => window.scrollTo(0, 0))
  })

  const open = async (label, name, extra) => {
    await tryStep(name, async () => {
      await pg.getByText(label, { exact: false }).first().click()
      await pg.waitForTimeout(1500)
      if (extra) await extra()
      await shot(name)
    })
  }
  const back = async () => { await tryStep('volver', async () => { await pg.goBack(); await pg.waitForTimeout(900) }) }

  const home = async () => { for (let i = 0; i < 6; i++) { if ((await pg.locator('body').innerText()).includes(T('Teikem Almacén', 'Teikem Warehouse'))) return; await pg.goBack(); await pg.waitForTimeout(700) } }
  // Primero lo que no deja un documento abierto; el recibo en curso bloquea los demás mosaicos, así que va al final.
  await open(T('Mis tareas', 'My tasks'), '05-mis-tareas')
  await home()
  await open(T('Acomodar', 'Putaway'), '10-acomodar')
  await home()
  await open(T('Despacho', 'Dispatch'), '11-despacho')
  const noHScrollAt = async () => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  if (SALES_MODE === 'ORDER') {
    // Lote 265: despacho por orden — solo órdenes, «Hoy» / «Más tarde» en el orden del tablero, búsqueda y la vista «ítems de la orden»
    const txt = async () => pg.locator('body').innerText()
    await tryStep('orden: listado', async () => {
      const body = await txt()
      check('por orden: Hoy (2) y Más tarde (1)', body.includes(T('Hoy (2)', 'Today (2)')) && body.includes(T('Más tarde (1)', 'Later (1)')))
      check('por orden: sin avisos de salida ni «Seleccionar varios»', !body.includes('SAL-00009') && !body.includes(T('Seleccionar varios', 'Select several')))
      const order = await pg.locator('[data-testid^="board-order-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
      check('por orden: orden del tablero (urgente primero)', JSON.stringify(order) === JSON.stringify(['board-order-OV-00022', 'board-order-OV-00021', 'board-order-OV-00023']), JSON.stringify(order))
      check('por orden: la que espera aprobación no se lista', !body.includes('OV-00024'))
      await pg.setViewportSize({ width: 360, height: 800 })
      await pg.waitForTimeout(500)
      check('por orden 360 px: sin desplazamiento horizontal (listado)', await noHScrollAt())
      await shot('18-orden-lista-360')
      await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await shot('18b-orden-lista-360-abajo')
    })
    await tryStep('orden: buscar', async () => {
      await pg.evaluate(() => window.scrollTo(0, 0))
      await pg.getByLabel(T('Mostrar teclado', 'Show keyboard')).first().click()
      await pg.getByTestId('board-search').fill(T('coquí', 'coquí'))
      await pg.waitForTimeout(700)
      const order = await pg.locator('[data-testid^="board-order-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
      check('buscar por cliente filtra mientras se escribe', JSON.stringify(order) === JSON.stringify(['board-order-OV-00022']), JSON.stringify(order))
      await shot('19-orden-buscar-360')
      await pg.getByTestId('board-search').fill('OV-00021')
      await pg.getByText(T('Aceptar', 'OK'), { exact: true }).first().click()
      await pg.waitForTimeout(1500)
      check('aceptar el número abre la orden', (await txt()).includes(T('Ítems de la orden', 'Order items')))
      check('ítems 360 px: sin desplazamiento horizontal', await noHScrollAt())
      await shot('20-orden-items-360')
    })
    await tryStep('orden: escanear producto', async () => {
      await pg.getByTestId('sales-scan-product').fill('7501001')
      await pg.getByText(T('Aceptar', 'OK'), { exact: true }).first().click()
      await pg.waitForTimeout(900)
      check('escanear sugiere lo pendiente (5)', (await pg.getByTestId('sales-qty').inputValue()) === '5')
      check('confirmar 360 px: sin desplazamiento horizontal', await noHScrollAt())
      await shot('21-orden-confirmar-360')
      await pg.getByTestId('sales-qty').fill('2')
      await pg.getByTestId('sales-qty-accept').click()
      await pg.waitForTimeout(900)
      check('confirmado 2 · falta 3', (await txt()).includes(T('Confirmado 2 · Falta 3', 'Confirmed 2 · Missing 3')))
      await pg.getByTestId('sales-scan-product').fill('NOPE-1')
      await pg.getByText(T('Aceptar', 'OK'), { exact: true }).first().click()
      await pg.waitForTimeout(700)
      check('producto que no es de la orden: error claro', (await txt()).includes(T('no es un producto de esta orden', 'is not a product of this order')))
      await shot('22-orden-avance-error-360')
    })
    await tryStep('orden: todo despachado', async () => {
      await pg.getByTestId('sales-all-dispatched').click()
      await pg.waitForTimeout(700)
      await shot('23-orden-todo-confirmar-360')
      await pg.getByTestId('sales-all-yes').click()
      await pg.waitForTimeout(900)
      check('todo despachado: 3 de 3 ítems', (await pg.getByTestId('order-progress').innerText()).startsWith(T('3 de 3', '3 of 3')))
      await shot('24-orden-todo-hecho-360')
      await pg.getByTestId('sales-finish').click()
      await pg.waitForTimeout(800)
      const body = await txt()
      check('terminar: sin Retiro ni Entrega', !body.includes(T('Retiro (el cliente recoge)', 'Pickup (the customer collects)')) && !body.includes(T('Entrega (la lleva un chofer)', 'Delivery (a driver takes it)')))
      await shot('25-orden-terminar-360')
      await pg.getByTestId('sales-send').click()
      await pg.waitForTimeout(1500)
      check('enviado: vuelve al listado con el aviso', (await txt()).includes('EMP-00031'))
      check('enviado: la orden despachada ya no está en la lista', (await pg.getByTestId('board-order-OV-00021').count()) === 0)
      await shot('25b-orden-enviado-360')
      await pg.setViewportSize({ width: 390, height: 844 })
    })
  }
  await home()
  await open(T('Consultar', 'Lookup'), '12-consultar')
  await home()
  await open(T('Conteo', 'Count'), '13-conteo')
  await home()
  await open(T('Recibir', 'Receive'), '06-recibir')
  // Lote 269: «Fecha de recepción» al empezar el recibo — hoy por omisión; la lista ofrece hoy y 3 días atrás; se elige ayer
  const prDay = (msBack) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Puerto_Rico' }).format(new Date(Date.now() - msBack))
  const YESTERDAY = prDay(86400000)
  const noHScroll269 = async () => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  await tryStep('fecha de recepción', async () => {
    check('fecha: hoy por omisión', (await pg.getByTestId('receive-date-value').innerText()).startsWith(T('Hoy', 'Today')))
    await pg.setViewportSize({ width: 360, height: 800 })
    await pg.waitForTimeout(500)
    check('fecha 360 px: sin desplazamiento horizontal (inicio del recibo)', await noHScroll269())
    await shot('l269-pistola-fecha-hoy')
    await pg.getByTestId('receive-date').click()
    await pg.waitForTimeout(900)
    const n = await pg.locator('[data-testid^="receive-date-20"]').count()
    check('fecha: ofrece hoy y 3 días atrás (4 días)', n === 4, String(n))
    check('fecha 360 px: sin desplazamiento horizontal (lista de días)', await noHScroll269())
    await shot('l269-pistola-fecha-lista')
    await pg.getByTestId(`receive-date-${YESTERDAY}`).click()
    await pg.waitForTimeout(700)
    check('fecha: ayer elegida', (await pg.getByTestId('receive-date-value').innerText()).startsWith(T('Ayer', 'Yesterday')))
    await shot('l269-pistola-fecha-ayer')
    await pg.setViewportSize({ width: 390, height: 844 })
    await pg.waitForTimeout(300)
  })
  await tryStep('abrir aviso', async () => {
    await pg.getByText(T('PRUEBA-N1', 'TEST-N1')).first().click()
    await pg.waitForTimeout(1500)
    const mode = pg.getByText(T('Con acomodo', 'With putaway'), { exact: true })
    if (await mode.count()) { await mode.first().click(); await pg.waitForTimeout(1200) }
    await shot('07-recibir-aviso')
    // Lote 269: el recibo abierto dice con qué fecha se registra
    check('recibo abierto con fecha de ayer', (await pg.getByTestId('receive-date-chosen').first().innerText()).includes(T('Ayer', 'Yesterday')))
    await pg.setViewportSize({ width: 360, height: 800 })
    await pg.waitForTimeout(500)
    check('recibo abierto 360 px: sin desplazamiento horizontal', await noHScroll269())
    await shot('l269-pistola-recibo-ayer')
    await pg.setViewportSize({ width: 390, height: 844 })
    await pg.waitForTimeout(300)
  })
  await tryStep('capturar linea', async () => {
    await pg.getByText('EXERCISE PEDDLE SILVER VEIN').first().click()
    await pg.waitForTimeout(1000)
    await shot('08-recibir-linea')
    await pg.keyboard.press('Control+A')
    await pg.keyboard.type('5')
    await pg.getByText(T('Agregar', 'Add'), { exact: true }).first().click()
    await pg.waitForTimeout(1200)
    await shot('09-recibir-parte')
  })
  // Lote 262: producto por lote contra el aviso — lote y vencimiento propuestos, vencimiento obligatorio y aviso de «vence pronto» (no bloquea)
  const noHScroll = async () => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  await tryStep('lote propuesto', async () => {
    await pg.getByTestId('receive-expected-JRB-500').click()
    await pg.waitForTimeout(1000)
    check('lote propuesto del aviso', (await pg.getByTestId('receive-lot').inputValue()) === 'L-2030A')
    check('vencimiento propuesto del aviso (MM/DD/AAAA)', (await pg.getByTestId('receive-expiry').inputValue()) === '03/31/2030')
    await shot('14-recibir-lote')
    await pg.setViewportSize({ width: 360, height: 800 })
    await pg.waitForTimeout(500)
    check('360 px: sin desplazamiento horizontal', await noHScroll())
    await shot('14b-recibir-lote-360')
    await pg.setViewportSize({ width: 390, height: 844 })
  })
  await tryStep('lote sin vencimiento', async () => {
    await pg.getByTestId('receive-expiry').fill('')
    await pg.waitForTimeout(500)
    check('sin vencimiento: lo pide', (await pg.getByText(T('Escribe la fecha de vencimiento del lote: sin ella no se puede recibir.', 'Type the lot expiry date: it cannot be received without it.'), { exact: true }).count()) > 0)
    // «Agregar» queda apagado (Playwright ni lo deja tocar): se intenta con poco tiempo y la captura sigue abierta
    await pg.getByText(T('Agregar', 'Add'), { exact: true }).first().click({ timeout: 1500 }).catch(() => undefined)
    await pg.waitForTimeout(500)
    check('sin vencimiento: Agregar no agrega', (await pg.getByTestId('receive-lot').count()) > 0)
    await pg.getByTestId('receive-expiry').scrollIntoViewIfNeeded()
    await shot('15-recibir-lote-sin-vencimiento')
  })
  // Regla del dueño de FECHAS (2026-12-11): el vencimiento lleva el calendario como botón con ícono, y tocar el campo VACÍO también lo abre
  await tryStep('vencimiento con calendario', async () => {
    check('vencimiento: botón del calendario junto al campo', (await pg.getByTestId('receive-expiry-calendar').count()) > 0)
    // en la web de prueba se toca el ícono (react-native-web no pasa onPressIn del campo; tocar el campo vacío lo prueban las pruebas de jest)
    await pg.getByTestId('receive-expiry-calendar').click()
    await pg.waitForTimeout(700)
    check('el ícono del vencimiento abre el calendario', (await pg.getByTestId('receive-expiry-picker').count()) > 0)
    await shot('15b-recibir-lote-calendario')
    await pg.setViewportSize({ width: 360, height: 800 })
    await pg.waitForTimeout(500)
    check('calendario a 360 px: sin desplazamiento horizontal', await noHScroll())
    await shot('15c-recibir-lote-calendario-360')
    await pg.setViewportSize({ width: 390, height: 844 })
    await pg.getByTestId('receive-expiry-picker-next').click()
    const next = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 15)
    const iso = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-15`
    await pg.getByTestId(`receive-expiry-picker-day-${iso}`).click()
    await pg.waitForTimeout(500)
    check('el día escogido queda escrito con el formato de la compañía', (await pg.getByTestId('receive-expiry').inputValue()) === `${iso.slice(5, 7)}/15/${iso.slice(0, 4)}`)
    await pg.getByTestId('receive-expiry').scrollIntoViewIfNeeded()
    await shot('15d-recibir-lote-fecha-escogida')
  })
  await tryStep('lote por vencer', async () => {
    const soon = new Date(Date.now() + 20 * 86400000)
    const mdy = `${String(soon.getMonth() + 1).padStart(2, '0')}/${String(soon.getDate()).padStart(2, '0')}/${soon.getFullYear()}`
    await pg.getByTestId('receive-expiry').fill(mdy)
    await pg.waitForTimeout(500)
    check('por vencer: solo avisa', (await pg.getByTestId('receive-expiry-warning').count()) > 0)
    await pg.getByTestId('receive-expiry').scrollIntoViewIfNeeded()
    await shot('16-recibir-lote-por-vencer')
    await pg.getByTestId('receive-expiry').fill('03/31/2030')
    await pg.waitForTimeout(300)
    await pg.getByText(T('Agregar', 'Add'), { exact: true }).first().click()
    await pg.waitForTimeout(1200)
    check('la línea muestra lote y vencimiento', (await pg.getByText(T('L-2030A · vence 03/31/2030', 'L-2030A · exp. 03/31/2030'), { exact: false }).count()) > 0)
    await shot('17-recibir-lineas-lote')
  })
  // Lote 269: al confirmar, el recibo sube con receivedDate = ayer y capturedAtUtc (el momento de la captura en el aparato)
  await tryStep('confirmar con fecha', async () => {
    await pg.getByText(T('Confirmar recibo', 'Confirm receipt'), { exact: true }).first().click()
    await pg.waitForTimeout(3500)
    const b = receiptPosts.map((x) => JSON.parse(x)).at(-1)
    check('el recibo sube con receivedDate = ayer y capturedAtUtc', Boolean(b) && b.receivedDate === YESTERDAY && typeof b.capturedAtUtc === 'string', JSON.stringify(b ? { receivedDate: b.receivedDate, capturedAtUtc: b.capturedAtUtc } : null))
  })
  console.log(checks.every(Boolean) ? 'COMPROBACIONES: todas bien' : 'COMPROBACIONES: HAY FALLOS')
  console.log('errores de página:', errors.length ? errors.slice(0, 3).join(' | ') : 'ninguno')
  await browser.close()
  server.close()
}
// Q5 (barrido en inglés): el recorrido de web-app/e2e reutiliza el API simulado sin correr la verificación visual.
module.exports = { api }
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1) })
