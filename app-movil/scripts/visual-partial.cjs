// Verificación VISUAL de los PEDIDOS PARCIALES (2026-12-15, requerimiento 9) en la app móvil exportada a web, con Playwright y un API SIMULADO (api() de este archivo,
// sobre el modelo de visual-price-floor.cjs y visual-own-orders.cjs): no toca ningún servidor real ni manda correo. Recorre: (1) el carrito del pedido nuevo con
// «Confirmar parcial» (apagado por omisión), lo por confirmar de cada línea y el subtotal de lo confirmado; (2) «Mis pedidos» con el distintivo «Con líneas por
// confirmar»; (3) el detalle con el bloque «Por confirmar» y sus botones; (4) «Confirmar» con la cantidad y «dejar en backorder»; (5) «Descartar» con el motivo
// obligatorio. Mide el alto de las filas y que nada salga de los 360 px. Capturas en ../docs/manual/frontend/img/parcial-app-*-{es|en}-{claro|oscuro}.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npx expo export --platform web --output-dir <carpeta> && MOVIL_EXPORT_DIR=<carpeta> VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-partial.cjs
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = process.env.MOVIL_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', '..', 'docs', 'manual', 'frontend', 'img')
const PORT = 8098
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
const PERMS = ['sales.create', 'sales.view', 'clients.read', 'inventory.view', 'locations.read']
const WAREHOUSE = { publicId: uuid(21), code: 'PR1', name: 'Bayamón', isMain: true }
const CLIENT = { publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE', paymentTerm: 'CASH' }
const DRAFT_ID = uuid(300)
const ORDER_ID = uuid(501)
const item = (n, sku, name, price) => ({ productPublicId: uuid(100 + n), sku, name, price, priceSource: 'GENERAL_LIST' })
const CATALOG = {
  clientPublicId: CLIENT.publicId, date: '2026-12-15', photosEnabled: false, clientPaymentTerm: 'CASH', clientPaymentTermLabel: T('Efectivo', 'Cash'),
  allowedPaymentOptions: [{ method: 'COD_CASH', methodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), term: null, termLabel: null, isPrefill: true, isLooser: false }],
  paymentOptions: [{ method: 'COD_CASH', methodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), term: null, termLabel: null, isPrefill: true, isLooser: false }],
  canLoosenPayment: false,
  brands: [{ brand: 'Alfa', offers: [], products: [item(1, 'TIR-050', T('Tirillas de glucosa, caja de 50', 'Glucose test strips, box of 50'), 10), item(2, 'LAN-100', T('Lancetas estériles, caja de 100', 'Sterile lancets, box of 100'), 20)] }],
}
const draft = () => ({
  publicId: DRAFT_ID, number: 'OV-00431', status: 'DRAFT', statusLabel: T('Borrador', 'Draft'), clientPublicId: CLIENT.publicId, clientName: CLIENT.name, warehousePublicId: WAREHOUSE.publicId,
  consigneePublicId: null, requiredDate: null, notes: '', subtotal: 0, taxAmount: 0, total: 0, hasBackorder: false, createdAtUtc: '2026-12-15T13:00:00Z', lines: [],
  terms: { isUrgent: false, deliveryMode: 'DELIVERY', deliveryModeSet: false, paymentMethod: 'COD_CASH', paymentTerm: null, paymentChanged: false, shippingCharge: 0, shippingTaxAmount: 0,
    isConsignment: false, authorizedByName: null, signatureFilePublicId: null, awaitingClientApproval: false, clientIsProspect: false, clientRequiresSignature: false },
})
const ROW = { publicId: ORDER_ID, number: 'OV-00501', status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), clientName: CLIENT.name, requestedDate: '2026-12-15', total: 60, lineCount: 2,
  hasBackorder: false, requestedByName: 'Ana Rivera', createdAtUtc: '2026-12-15T13:00:00Z', hasPendingConfirm: true }
const order = (st) => ({
  publicId: ORDER_ID, number: 'OV-00501', status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), clientPublicId: CLIENT.publicId, clientName: CLIENT.name,
  consigneePublicId: uuid(61), consigneeName: T('Farmacia Norte (Bayamón)', 'North Pharmacy (Bayamón)'), subtotal: 60, taxAmount: 0, total: 60, hasBackorder: false,
  hasPendingConfirm: st.pendingA + st.pendingB > 0, pendingConfirmAmount: st.pendingA * 10 + st.pendingB * 20, pendingConfirmRoute: 'IN_PLACE',
  lines: [
    { id: 71, lineNo: 1, sku: 'TIR-050', productName: T('Tirillas de glucosa, caja de 50', 'Glucose test strips, box of 50'), qtyOrdered: 6, unitPrice: 10, qtyPendingConfirm: st.pendingA, pendingConfirmAmount: st.pendingA * 10 },
    { id: 72, lineNo: 2, sku: 'LAN-100', productName: T('Lancetas estériles, caja de 100', 'Sterile lancets, box of 100'), qtyOrdered: 0, unitPrice: 20, qtyPendingConfirm: st.pendingB, pendingConfirmAmount: st.pendingB * 20, isRemoved: st.pendingB === 0 },
  ],
  terms: { deliveryMode: 'DELIVERY', shippingCharge: 0 },
})

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Ana Rivera', email: 'ana@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/clients') return json([CLIENT])
  if (/^\/clients\/[^/]+\/receivable$/.test(p)) return json({ title: 'No existe.' }, 404)
  if (/^\/clients\/[^/]+$/.test(p)) return json({ ...CLIENT, physicalAddress: { publicId: uuid(51), line1: 'Calle 1', city: 'Bayamón', postalCode: '00961', isActive: true }, requireOrderSignature: false })
  if (p === '/catalogs/SalesPaymentMethod') return json([{ code: 'COD_CASH', label: T('Contra entrega (efectivo)', 'COD (cash)'), sortOrder: 1 }])
  if (p === '/catalogs/PaymentTerm') return json([])
  if (p === '/sales-orders/stock') return json({ warehouses: [WAREHOUSE], products: [], kits: [] })
  if (p === '/sales-orders/catalog') return json(CATALOG)
  if (p === '/sales-orders/authorizations') return json({ items: [] })
  if (p === '/sales-orders' && method === 'GET') return json({ items: [{ ...ROW, hasPendingConfirm: st.pendingA + st.pendingB > 0 }], total: 1 })
  if ((p === '/sales-orders' && method === 'POST') || p === `/sales-orders/${DRAFT_ID}`) return json(draft())
  if (p === `/sales-orders/${ORDER_ID}` && method === 'GET') return json(order(st))
  if (p === `/sales-orders/${ORDER_ID}/own-options`) return json({ orderPublicId: ORDER_ID, number: 'OV-00501', status: 'REQUESTED', isOwner: true, deleteAction: 'CANCEL', modifyAction: 'MODIFY', lines: [], rowVersion: 'AAAAAAAAB9E=' })
  const m = p.match(/^\/sales-orders\/[^/]+\/lines\/(\d+)\/(confirm|discard)-pending$/)
  if (m && method === 'POST') {
    const b = JSON.parse(body || '{}')
    st.calls.push({ line: Number(m[1]), kind: m[2], body: b })
    const key = m[1] === '71' ? 'pendingA' : 'pendingB'
    st[key] = Math.max(0, st[key] - (b.quantity ?? st[key]))
    return json(order(st))
  }
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME === 'light' ? 'claro' : 'oscuro'}`
  const st = { pendingA: 4, pendingB: 3, calls: [] }
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME })
  await ctx.addInitScript(({ theme }) => {
    try { Object.defineProperty(Navigator.prototype, 'connection', { get: () => undefined, configurable: true }) } catch { /* sin cambio */ }
    localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Ana Rivera' }, companies: [], driverOnly: false }))
    localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
  }, { theme: THEME })
  const pg = await ctx.newPage()
  const errors = []
  pg.on('pageerror', (e) => errors.push(String(e)))
  pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await pg.route(`http://localhost:${PORT}/api/**`, async (r) => {
    const req = r.request()
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h })
    const res = api(st, req.method(), req.url(), req.postData())
    return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
  })
  const shot = async (n) => {
    await pg.waitForTimeout(600)
    const file = path.join(OUT, `parcial-app-${n}-${suffix}.png`)
    await pg.screenshot({ path: file })
    const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
  }
  const boxOf = (testId) => pg.evaluate((id) => {
    const el = [...document.querySelectorAll(`[data-testid="${id}"]`)].find((e) => e.getBoundingClientRect().height > 0)
    if (!el) return null
    const r = el.getBoundingClientRect()
    const out = [...el.querySelectorAll('*')].filter((c) => { const b = c.getBoundingClientRect(); return b.width > 0 && (b.right > 360.5 || b.left < -0.5) }).map((c) => c.textContent.slice(0, 20))
    return { height: Math.round(r.height), out }
  }, testId)
  const visible = (text) => pg.getByText(text, { exact: false }).locator('visible=true').count()

  /** Al inicio, en el idioma de la corrida (recargar la página vuelve al español: el inglés se escoge otra vez en el perfil). */
  const home = async () => {
    if (LANG === 'en') {
      await pg.goto(`http://localhost:${PORT}/profile`)
      await pg.getByText('Inglés').first().click({ timeout: 10000 })
      await pg.waitForTimeout(500)
      await pg.locator('a[href="/"]').first().click()
      await pg.waitForTimeout(1200)
    } else {
      await pg.goto(`http://localhost:${PORT}/`)
      await pg.waitForTimeout(1500)
    }
  }

  try {
    await home()
    await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).first().click({ timeout: 10000 })

    // (2) «Mis pedidos»: el distintivo en la fila
    await pg.getByTestId('sales-row-OV-00501').waitFor({ timeout: 10000 })
    notes.push(`chip en la fila: ${(await pg.getByTestId('pending-chip-OV-00501').count()) ? 'OK' : 'MAL'}; fila ${JSON.stringify(await boxOf('sales-row-OV-00501'))}`)
    await shot('lista')

    // (3) el detalle con el bloque «Por confirmar»
    await pg.getByTestId('sales-row-OV-00501').click()
    await pg.getByTestId('pending-confirm').waitFor({ timeout: 10000 })
    await pg.getByTestId('pending-confirm').evaluate((e) => e.scrollIntoView({ block: 'start' }))
    notes.push(`bloque: ${JSON.stringify(await boxOf('pending-confirm'))}`)
    await shot('detalle')

    // (4) confirmar 2 de TIR-050 con backorder
    await pg.getByTestId('pending-confirm-TIR-050').click()
    await pg.getByTestId('pending-qty').waitFor({ timeout: 8000 })
    await pg.getByTestId('pending-qty').fill('2')
    await pg.getByTestId('pending-backorder').click()
    await shot('confirmar')
    await pg.getByTestId('pending-save').click()
    await pg.waitForTimeout(800)
    const c = st.calls.find((x) => x.kind === 'confirm')
    notes.push(`confirmar: ${JSON.stringify(c?.body)} ${c && c.body.quantity === 2 && c.body.allowBackorder === true ? 'OK' : 'MAL'}`)
    notes.push(`quedan 2 por confirmar: ${(await visible(T('2 por confirmar', '2 pending'))) ? 'OK' : 'MAL'}`)

    // (5) descartar LAN-100: sin motivo no deja
    await pg.getByTestId('pending-discard-LAN-100').click()
    await pg.getByTestId('pending-qty').waitFor({ timeout: 8000 })
    await pg.getByTestId('pending-save').click()
    await pg.waitForTimeout(300)
    notes.push(`descartar sin motivo: ${(await visible(T('Indique el motivo', 'Enter the reason'))) ? 'OK lo pide' : 'MAL'}`)
    await pg.getByTestId('pending-reason').fill(T('El cliente no las necesita este mes.', 'The client does not need them this month.'))
    await shot('descartar')
    await pg.getByTestId('pending-save').click()
    await pg.waitForTimeout(800)
    notes.push(`descartar: ${JSON.stringify(st.calls.find((x) => x.kind === 'discard')?.body)}`)
    await pg.keyboard.press('Escape')
    await pg.waitForTimeout(400)

    // (1) el pedido nuevo: el carrito con «Confirmar parcial»
    await home()
    await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).first().click({ timeout: 10000 })
    await pg.getByTestId('sales-new').waitFor({ timeout: 10000 })
    await pg.getByTestId('sales-new').click()
    await pg.getByLabel(T('Buscar cliente', 'Search client')).first().fill(CLIENT.code)
    await pg.getByText(CLIENT.name, { exact: true }).locator('visible=true').first().click({ timeout: 8000 })
    await pg.getByTestId('sales-next').click()
    await pg.getByText('TIR-050', { exact: true }).first().waitFor({ timeout: 8000 })
    await pg.getByLabel(T('Cantidad de TIR-050', 'Quantity of TIR-050'), { exact: false }).locator('visible=true').first().fill('10')
    await pg.getByLabel(T('Cantidad de LAN-100', 'Quantity of LAN-100'), { exact: false }).locator('visible=true').first().fill('3')
    await pg.waitForTimeout(400)
    await pg.getByText(T('Ver carrito', 'View cart'), { exact: true }).locator('visible=true').first().click()
    await pg.getByTestId('partial-toggle').waitFor({ timeout: 8000 })
    notes.push(`sin «Confirmar parcial» no hay casillas: ${(await pg.getByTestId('pending-TIR-050').count()) === 0 ? 'OK' : 'MAL'}`)
    await shot('carrito-apagado')
    await pg.getByTestId('partial-toggle').click()
    await pg.getByTestId('pending-TIR-050').fill('4')
    await pg.getByTestId('pending-LAN-100').fill('3')
    await pg.waitForTimeout(400)
    notes.push(`subtotal de lo confirmado $60.00: ${(await visible('$60.00')) ? 'OK' : 'MAL'}; por confirmar $100.00: ${(await visible('$100.00')) ? 'OK' : 'MAL'}`)
    await shot('carrito')
    await pg.getByTestId('pending-TIR-050').fill('11')
    await pg.waitForTimeout(300)
    notes.push(`más que la cantidad: ${(await visible(T('no puede ser negativo ni pasar', 'cannot be negative or exceed'))) ? 'OK aviso en rojo' : 'MAL'}`)
    await shot('carrito-error')
  } catch (e) {
    notes.push(`FALLO: ${String(e.message).split('\n')[0]}`)
    await pg.screenshot({ path: path.join(OUT, `parcial-app-FALLO-${suffix}.png`) })
  }
  const real = errors.filter((e) => !/favicon|ERR_NAME|404/.test(e))
  notes.push(real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola')
  await ctx.close()
  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
