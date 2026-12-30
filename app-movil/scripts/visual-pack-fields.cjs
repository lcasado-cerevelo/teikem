// Verificación VISUAL de «Paquetes / Unidades» en el paso «Productos» del pedido (2026-12-30, venta por paquete en los precios, casos V14 y V15) en la app móvil
// exportada a web, con Playwright y un API SIMULADO (no toca ningún servidor real ni manda correo). Catálogo: un producto que se vende solo por paquete de 6 para
// el cliente (con y sin foto), uno suelto cuyo empaque de despacho es 480 (una sola casilla) y una oferta por paquete. Comprueba: el primer + pone Paquetes 1 /
// Unidades 6; 2 en Paquetes pone 12; 18 en Unidades pone 3; 7 en Unidades deja Paquetes vacío y muestra el aviso de múltiplos; el + va al siguiente paquete; el
// producto suelto tiene UNA casilla; nada se sale de los 360 px; y lo mismo en el carrito. Capturas a 360 px (pack-app-*.png).
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-pack-fields.cjs   (es|en, light|dark)
// Lo que la web NO prueba: el toque real, el teclado del teléfono y el aspecto en un aparato; eso se prueba en el aparato.
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = process.env.MOVIL_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', 'dist-visual', 'shots')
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
const PACK6 = { sellByPack: true, packQty: 6, salePackQty: 6 }
const CATALOG = (photosEnabled) => ({
  clientPublicId: CLIENT.publicId, date: '2026-12-30', photosEnabled,
  clientPaymentTerm: 'CASH', clientPaymentTermLabel: T('Efectivo', 'Cash'),
  allowedPaymentOptions: [{ method: 'COD_CASH', methodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), term: null, termLabel: null, isPrefill: true, isLooser: false }],
  paymentOptions: [{ method: 'COD_CASH', methodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), term: null, termLabel: null, isPrefill: true, isLooser: false }],
  canLoosenPayment: false,
  brands: [
    {
      brand: 'Alfa',
      offers: [item(1, 'ALF-OFF1', T('Guantes de nitrilo caja de 100 (oferta de diciembre)', 'Nitrile gloves box of 100 (December offer)'), 6.25, 'OFFER', { imagePublicId: IMG(1), isPromotion: true, ...PACK6 })],
      products: [
        item(2, 'ALF-001', T('Mascarilla quirúrgica de tres capas con elástico, caja de 50 unidades', 'Three-layer surgical mask with elastic, box of 50'), 2, 'CLIENT_LIST', { imagePublicId: IMG(2), ...PACK6 }),
        item(3, 'ALF-002', T('Gasa estéril 4x4', 'Sterile gauze 4x4'), 3.5, 'GENERAL_LIST', { sellByPack: false, packQty: 480, salePackQty: null }),
        item(4, 'ALF-003', T('Alcohol isopropílico 70% galón', 'Isopropyl alcohol 70% gallon'), 12, 'GENERAL_LIST', { sellByPack: true, packQty: 4 }),
      ],
    },
  ],
})

const draft = () => ({
  publicId: ORDER_ID, number: 'OV-00431', status: 'DRAFT', statusLabel: T('Borrador', 'Draft'), clientPublicId: CLIENT.publicId, clientName: CLIENT.name, warehousePublicId: WAREHOUSE.publicId,
  consigneePublicId: null, requiredDate: null, notes: '', subtotal: 0, taxAmount: 0, total: 0, hasBackorder: false, createdAtUtc: '2026-12-30T13:00:00Z', lines: [],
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

  async function run(name, photos, steps) {
    const st = { photos }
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
    const shot = async (n, full = false) => {
      await pg.waitForTimeout(600)
      const file = path.join(OUT, `pack-app-${name}-${n}-${suffix}.png`)
      await pg.screenshot({ path: file, fullPage: full })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
    }
    try {
      await pg.getByTestId('sales-new').click()
      await pg.getByLabel(T('Buscar cliente', 'Search client')).first().fill(CLIENT.code)
      await pg.getByText(CLIENT.name, { exact: true }).locator('visible=true').first().click({ timeout: 8000 })
      await pg.getByTestId('sales-next').click()
      await pg.getByText(T('Paso 2 de 4', 'Step 2 of 4'), { exact: false }).first().waitFor({ timeout: 8000 })
      await pg.getByText('ALF-001', { exact: true }).first().waitFor({ timeout: 8000 })
      await steps(pg, shot)
    } catch (e) {
      notes.push(`${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `pack-app-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|404/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  /** Altura de la fila (el ancestro con borde de 1 px y radio 12) de un SKU, y lo que se sale de los 360 px (menos el carrusel de pestañas, que se desplaza a propósito). */
  const rowInfo = (pg, sku) => pg.evaluate((s) => {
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
      if (c.children.length === 0 && c.scrollWidth > c.clientWidth + 1 && getComputedStyle(c).overflow !== 'visible') clipped.push(`texto cortado: ${c.textContent.slice(0, 20)}`)
    }
    const img = n.querySelector('img')
    const ib = img ? img.getBoundingClientRect() : null
    return { height: Math.round(r.height), width: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right), clipped, img: ib ? `${Math.round(ib.width)}x${Math.round(ib.height)}` : null }
  }, sku)
  // en la web exportada «aria-selected» no sale: la pestaña activa es la de fondo relleno (distinto del transparente) entre las de las marcas
const tabState = (pg) => pg.evaluate(() => {
  const all = [...document.querySelectorAll('[role="tab"]')].filter((e) => e.getBoundingClientRect().height > 0)
  const i = all.findIndex((e) => e.textContent === 'Alfa' || e.textContent === 'Alfa')
  const brandTabs = i > 0 ? all.slice(i - 1) : all
  return brandTabs.map((e) => `${e.textContent}:${getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)' && getComputedStyle(e).backgroundColor !== 'rgb(255, 255, 255)' ? 'true' : 'false'}`)
})
  const skusShown = (pg) => pg.evaluate(() => [...document.body.innerText.matchAll(/\b(ALF|BET|SIN)-(?:OFF)?\d+\b/g)].map((m) => m[0]))

  const val = (pg, id) => pg.getByTestId(id).locator('visible=true').first().inputValue()
  const pair = async (pg, base) => `${await val(pg, `${base}-packs`)}/${await val(pg, `${base}-units`)}`
  const check = (what, got, want) => notes.push(`${what}: ${got} ${got === want ? 'OK' : `MAL (esperado ${want})`}`)

  for (const photos of [true, false]) {
    await run(photos ? 'fotos' : 'sinfotos', photos, async (pg, shot) => {
      const base = 'pack-ALF-001'
      // V15: el suelto tiene UNA casilla y ninguna de paquetes
      check('ALF-002 (suelto, empaque 480): casillas de paquetes', String(await pg.getByTestId('pack-ALF-002-packs').count()), '0')
      check('ALF-002: casilla única', String(await pg.getByLabel(T('Cantidad de ALF-002', 'Quantity of ALF-002'), { exact: false }).locator('visible=true').count()), '1')
      check('ALF-001 al empezar', await pair(pg, base), '/')
      await shot('inicio')
      await pg.getByTestId(`${base}-more`).locator('visible=true').first().click()
      check('V14 primer +', await pair(pg, base), '1/6')
      await pg.getByTestId(`${base}-packs`).locator('visible=true').first().fill('2')
      check('V14 2 en Paquetes', await pair(pg, base), '2/12')
      await pg.getByTestId(`${base}-units`).locator('visible=true').first().fill('18')
      check('V14 18 en Unidades', await pair(pg, base), '3/18')
      await shot('tres-paquetes')
      await pg.getByTestId(`${base}-units`).locator('visible=true').first().fill('7')
      check('V14 7 en Unidades', await pair(pg, base), '/7')
      check('aviso de múltiplos', String(await pg.getByText(T('debe ser múltiplo de 6', 'must be a multiple of 6'), { exact: false }).locator('visible=true').count()), '1')
      await pg.getByText('ALF-001', { exact: true }).first().scrollIntoViewIfNeeded()
      await shot('error')
      await pg.getByTestId(`${base}-more`).locator('visible=true').first().click()
      check('V14 + desde 7', await pair(pg, base), '2/12')
      await pg.getByTestId(`${base}-less`).locator('visible=true').first().click()
      check('V14 −', await pair(pg, base), '1/6')
      // servidor de antes (sin salePackQty): cae a packQty = 4
      await pg.getByTestId('pack-ALF-003-more').locator('visible=true').first().click()
      check('ALF-003 sin salePackQty (cae a packQty 4)', await pair(pg, 'pack-ALF-003'), '1/4')
      // la oferta por paquete
      await pg.getByTestId('pack-offer-ALF-OFF1-more').locator('visible=true').first().click()
      check('oferta primer +', await pair(pg, 'pack-offer-ALF-OFF1'), '1/6')
      await pg.getByLabel(T('Cantidad de ALF-002', 'Quantity of ALF-002'), { exact: false }).locator('visible=true').first().fill('5')
      for (const sku of ['ALF-OFF1', 'ALF-001', 'ALF-002', 'ALF-003']) {
        await pg.getByText(sku, { exact: true }).first().scrollIntoViewIfNeeded()
        const r = await rowInfo(pg, sku)
        notes.push(`fila ${sku}: ${r ? `alto ${r.height}px, ancho ${r.width} (${r.left}-${r.right})${r.clipped.length ? ' DESBORDA ' + r.clipped.join(' | ') : ''}` : 'NO ENCONTRADA'}`)
      }
      const box = await pg.getByTestId(`${base}-units`).locator('visible=true').first().boundingBox()
      const lbl = await pg.getByTestId(base).locator('visible=true').first().boundingBox()
      notes.push(`casilla Unidades: ${Math.round(box.width)}x${Math.round(box.height)} px; bloque Paquetes/Unidades: ${Math.round(lbl.width)}x${Math.round(lbl.height)} px (${Math.round(lbl.x)}-${Math.round(lbl.x + lbl.width)})`)
      await pg.getByText('ALF-OFF1', { exact: true }).first().scrollIntoViewIfNeeded()
      await shot('oferta')
      await pg.getByText('ALF-001', { exact: true }).first().scrollIntoViewIfNeeded()
      await shot('lista')
      await shot('lista-completa', true)
      // el carrito
      await pg.getByText(T('Ver carrito', 'View cart'), { exact: false }).locator('visible=true').first().click().catch(() => notes.push('carrito: no se pudo abrir por texto'))
      await pg.waitForTimeout(700)
      if (await pg.getByTestId('pack-cart-ALF-001-units').count()) {
        check('carrito ALF-001', await pair(pg, 'pack-cart-ALF-001'), '1/6')
        await pg.getByTestId('pack-cart-ALF-001-packs').locator('visible=true').first().fill('4')
        check('carrito 4 en Paquetes', await pair(pg, 'pack-cart-ALF-001'), '4/24')
        await pg.getByTestId('pack-cart-ALF-001-less').locator('visible=true').first().click()
        check('carrito −', await pair(pg, 'pack-cart-ALF-001'), '3/18')
        check('carrito: suelto sin casillas de paquete', String(await pg.getByTestId('pack-cart-ALF-002-units').count()), '0')
      } else notes.push('carrito: MAL no aparecen las casillas de paquete')
      await shot('carrito')
    })
  }

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
  if (notes.some((n) => /MAL|FALLO|DESBORDA|SCROLL HORIZONTAL|ERRORES/.test(n))) process.exitCode = 1
}

main().catch((e) => { console.error(e); process.exit(1) })
