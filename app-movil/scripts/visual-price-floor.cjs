// Verificación VISUAL del AJUSTE DE PRECIO del vendedor (2026-12-15, requerimiento 7) en el paso «Productos» de la app móvil exportada a web, con Playwright y un
// API SIMULADO (api() de este archivo, copiado de visual-products-step.cjs): no toca ningún servidor real ni manda correo. ALF-001 es la combinación producto +
// cliente con «Permitir ajuste del vendedor» (precio especial 15.0149, mínimo 12); los demás no se ajustan. Comprueba: solo esa fila trae el campo de precio con
// «Lista · Mínimo»; un precio por debajo del mínimo sale en rojo y no deja avanzar; uno por encima del de lista también; uno válido dice «Precio ajustado»;
// alto de la fila y nada fuera de los 360 px. Capturas en ../docs/manual/frontend/img/minimo-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-price-floor.cjs   (es|en, light|dark)
// Lo que la web NO prueba: el toque real, el teclado del teléfono y el aspecto en un aparato; eso se prueba en el aparato.
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = process.env.MOVIL_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', '..', 'docs', 'manual', 'frontend', 'img')
const PORT = 8098 // el export se compila con EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ (Metro cachea la variable: se usa el mismo puerto que visual-fieldroute-untracked)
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
const PERMS = ['sales.create', 'sales.view', 'clients.read', 'inventory.view']
const WAREHOUSE = { publicId: uuid(21), code: 'PR1', name: 'Bayamón', isMain: true }
const CLIENT = { publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE', paymentTerm: 'CASH' }
const ORDER_ID = uuid(300)
const IMG = (n) => uuid(900 + n)

const item = (n, sku, name, price, priceSource, extra = {}) => ({ productPublicId: uuid(100 + n), sku, name, price, priceSource, ...extra })
const CATALOG = (photosEnabled) => ({
  clientPublicId: CLIENT.publicId, date: '2026-12-15', photosEnabled,
  clientPaymentTerm: 'CASH', clientPaymentTermLabel: T('Efectivo', 'Cash'),
  allowedPaymentOptions: [{ method: 'COD_CASH', methodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), term: null, termLabel: null, isPrefill: true, isLooser: false }],
  paymentOptions: [{ method: 'COD_CASH', methodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), term: null, termLabel: null, isPrefill: true, isLooser: false }],
  canLoosenPayment: false,
  brands: [
    {
      brand: 'Alfa',
      offers: [item(1, 'ALF-OFF1', T('Guantes de nitrilo caja de 100 (oferta de diciembre)', 'Nitrile gloves box of 100 (December offer)'), 6.25, 'OFFER', { imagePublicId: IMG(1), isPromotion: true })],
      products: [
        item(2, 'ALF-001', T('Mascarilla quirúrgica de tres capas con elástico, caja de 50 unidades', 'Three-layer surgical mask with elastic, box of 50'), 15.0149, 'CLIENT_LIST', { imagePublicId: IMG(2), priceAdjustable: true, minPrice: 12 }),
        item(3, 'ALF-002', T('Gasa estéril 4x4', 'Sterile gauze 4x4'), 3.5, 'GENERAL_LIST'),
        item(4, 'ALF-003', T('Alcohol isopropílico 70% galón', 'Isopropyl alcohol 70% gallon'), 12, 'CHAIN_LIST', { imagePublicId: IMG(4), chainName: 'Farmacias Unidas' }),
      ],
    },
    {
      brand: 'Beta',
      offers: [],
      products: [
        item(5, 'BET-001', T('Termómetro digital', 'Digital thermometer'), 8.99, 'OFFER', { imagePublicId: IMG(5), offerName: T('Oferta de enero', 'January offer') }),
        item(6, 'BET-002', T('Producto sin precio todavía', 'Product with no price yet'), null, null),
        item(7, 'BET-003', T('Guantes de látex medianos', 'Medium latex gloves'), 5, 'GENERAL_LIST', { imagePublicId: IMG(7) }),
      ],
    },
    { brand: null, offers: [], products: [item(8, 'SIN-001', T('Bolsa de basura biomédica', 'Biomedical waste bag'), 21.5, 'GENERAL_LIST')] },
  ],
})

const draft = () => ({
  publicId: ORDER_ID, number: 'OV-00431', status: 'DRAFT', statusLabel: T('Borrador', 'Draft'), clientPublicId: CLIENT.publicId, clientName: CLIENT.name, warehousePublicId: WAREHOUSE.publicId,
  consigneePublicId: null, requiredDate: null, notes: '', subtotal: 0, taxAmount: 0, total: 0, hasBackorder: false, createdAtUtc: '2026-12-15T13:00:00Z', lines: [],
  terms: { isUrgent: false, deliveryMode: 'DELIVERY', deliveryModeSet: false, paymentMethod: 'COD_CASH', paymentTerm: null, paymentChanged: false, paymentLoosened: false, shippingCharge: 0, shippingTaxAmount: 0,
    isConsignment: false, authorizedByName: null, signatureFilePublicId: null, awaitingClientApproval: false, clientIsProspect: false, clientRequiresSignature: false },
})

// un SVG de color con el id de la foto (el navegador lo pinta como imagen)
const svg = (id) => {
  const n = Number(id.slice(-3)) - 900
  const hue = (n * 67) % 360
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="hsl(${hue},60%,55%)"/><text x="200" y="215" font-size="120" text-anchor="middle" fill="#fff" font-family="sans-serif">${n}</text></svg>`
}

function api(st, method, url) {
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
  if (p === '/sales-orders/catalog') return json(CATALOG(st.photos))
  if (p === '/sales-orders' && method === 'GET') return json({ items: [], total: 0 })
  if ((p === '/sales-orders' && method === 'POST') || (p === `/sales-orders/${ORDER_ID}` && method === 'PATCH') || (p === `/sales-orders/${ORDER_ID}` && method === 'GET')) return json(draft())
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME === 'light' ? 'claro' : 'oscuro'}`
  const st = { photos: true }
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME })
  await ctx.addInitScript(({ theme }) => {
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
    const fm = new URL(req.url()).pathname.match(/\/files\/([^/]+)$/)
    if (fm) return r.fulfill({ status: 200, headers: { ...h, 'content-type': 'image/svg+xml' }, body: svg(fm[1]) })
    const res = api(st, req.method(), req.url())
    return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
  })
  const shot = async (n) => {
    await pg.waitForTimeout(600)
    const file = path.join(OUT, `minimo-app-${n}-${suffix}.png`)
    await pg.screenshot({ path: file })
    const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
  }
  /** Alto de la fila (ancestro con borde y radio 12) del SKU y lo que se sale de los 360 px. */
  const rowInfo = (sku) => pg.evaluate((s) => {
    const el = [...document.querySelectorAll('div,span')].find((e) => e.children.length === 0 && e.textContent === s && e.getBoundingClientRect().height > 0)
    if (!el) return null
    let n = el
    while (n && !(getComputedStyle(n).borderTopWidth !== '0px' && getComputedStyle(n).borderTopLeftRadius === '12px')) n = n.parentElement
    if (!n) return null
    const r = n.getBoundingClientRect()
    const clipped = []
    for (const c of n.querySelectorAll('*')) {
      const b = c.getBoundingClientRect()
      if (b.width === 0) continue
      if (b.right > 360.5 || b.left < -0.5) clipped.push(`${c.textContent.slice(0, 20)}@${Math.round(b.left)}-${Math.round(b.right)}`)
    }
    return { height: Math.round(r.height), clipped }
  }, sku)
  try {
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
    await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).first().click({ timeout: 10000 })
    await pg.getByTestId('sales-new').waitFor({ timeout: 10000 })
    await pg.getByTestId('sales-new').click()
    await pg.getByLabel(T('Buscar cliente', 'Search client')).first().fill(CLIENT.code)
    await pg.getByText(CLIENT.name, { exact: true }).locator('visible=true').first().click({ timeout: 8000 })
    await pg.getByTestId('sales-next').click()
    await pg.getByText('ALF-001', { exact: true }).first().waitFor({ timeout: 8000 })
    const priceBox = () => pg.getByLabel(T('Precio de ALF-001', 'Price of ALF-001'), { exact: true }).locator('visible=true').first()
    const fields = await pg.getByLabel(T('Precio de ', 'Price of '), { exact: false }).locator('visible=true').count()
    notes.push(`campos de precio visibles: ${fields} ${fields === 1 ? 'OK solo la combinación con ajuste' : 'MAL'}`)
    await priceBox().evaluate((e) => e.scrollIntoView({ block: 'center' }))
    notes.push(`fila ALF-001 sin cantidad: ${JSON.stringify(await rowInfo('ALF-001'))}`)
    await shot('fila')
    await pg.getByLabel(T('Cantidad de ALF-001', 'Quantity of ALF-001'), { exact: false }).locator('visible=true').first().fill('2')
    await priceBox().fill('10')
    await pg.waitForTimeout(400)
    const below = await pg.getByText(T('no puede ser menor que el mínimo', 'cannot be lower than the minimum'), { exact: false }).locator('visible=true').count()
    notes.push(`10 (< 12): aviso en rojo ${below ? 'OK' : 'MAL'}; fila ${JSON.stringify(await rowInfo('ALF-001'))}`)
    await priceBox().evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await shot('menor')
    await pg.getByTestId('sales-next').click()
    await pg.waitForTimeout(500)
    const blocked = await pg.getByText(T('Hay un precio por debajo del mínimo', 'A price is below the minimum'), { exact: false }).locator('visible=true').count()
    notes.push(`Siguiente con 10: ${blocked ? 'OK no avanza y lo dice' : 'MAL'}`)
    await shot('bloqueo')
    await priceBox().fill('16')
    await pg.waitForTimeout(400)
    const above = await pg.getByText(T('solo se puede bajar', 'can only be lowered'), { exact: false }).locator('visible=true').count()
    notes.push(`16 (> lista): aviso ${above ? 'OK' : 'MAL'}`)
    await priceBox().fill('13.5')
    await pg.waitForTimeout(400)
    const adjusted = await pg.getByText(T('Precio ajustado', 'Adjusted price'), { exact: true }).locator('visible=true').count()
    const anyErr = await pg.getByText(T('no puede ser menor', 'cannot be lower'), { exact: false }).locator('visible=true').count()
    notes.push(`13.5: «Precio ajustado» ${adjusted ? 'OK' : 'MAL'}, sin aviso ${anyErr === 0 ? 'OK' : 'MAL'}; fila ${JSON.stringify(await rowInfo('ALF-001'))}`)
    await priceBox().evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await shot('ajustado')
  } catch (e) {
    notes.push(`FALLO: ${String(e.message).split('\n')[0]}`)
    await pg.screenshot({ path: path.join(OUT, `minimo-app-FALLO-${suffix}.png`) })
  }
  const real = errors.filter((e) => !/favicon|ERR_NAME|404/.test(e))
  notes.push(real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola')
  await ctx.close()
  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
