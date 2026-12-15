// Verificación VISUAL del paso «Productos» del pedido (2026-12-15, requerimientos de ventas 3, 4 y 8) en la app móvil exportada a web, con Playwright y un API
// SIMULADO (api() de este archivo): no toca ningún servidor real ni manda correo. Catálogo de 3 marcas (la tercera sin marca), ofertas, productos con y sin foto,
// priceSource OFFER / CLIENT_LIST / CHAIN_LIST / GENERAL_LIST, sin precio, y photosEnabled true y false. Comprueba: «Todos» primero y activa; una marca filtra;
// el buscador; foto de 64 px y su ampliación; alto de las filas; etiquetas del tipo de precio sin cortarse; nada fuera de los 360 px; sin foto si photosEnabled=false.
// Capturas a 360 px en ../docs/manual/frontend/img/prods-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-products-step.cjs   (es|en, light|dark)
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
        item(2, 'ALF-001', T('Mascarilla quirúrgica de tres capas con elástico, caja de 50 unidades', 'Three-layer surgical mask with elastic, box of 50'), 15.0149, 'CLIENT_LIST', { imagePublicId: IMG(2) }),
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
      const file = path.join(OUT, `prods-app-${name}-${n}-${suffix}.png`)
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
      await pg.screenshot({ path: path.join(OUT, `prods-app-${name}-FALLO-${suffix}.png`) })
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

  // 1) con fotos
  await run('fotos', true, async (pg, shot) => {
    const tabs = await tabState(pg)
    notes.push(`pestañas: ${JSON.stringify(tabs)} ${tabs[0] === `${T('Todos', 'All')}:true` && tabs.filter((x) => x.endsWith(':true')).length === 1 ? 'OK «Todos» primero y activa' : 'MAL'}`)
    const all = await skusShown(pg)
    notes.push(`«Todos» muestra ${[...new Set(all)].join(',')} ${['ALF-001', 'BET-001', 'SIN-001', 'ALF-OFF1'].every((s) => all.includes(s)) ? 'OK las 3 marcas y la oferta' : 'MAL'}`)
    await shot('todos')
    for (const sku of ['ALF-001', 'ALF-002', 'ALF-003', 'BET-001', 'BET-002', 'BET-003', 'SIN-001']) {
      await pg.getByText(sku, { exact: true }).first().scrollIntoViewIfNeeded()
      const r = await rowInfo(pg, sku)
      notes.push(`fila ${sku}: ${r ? `alto ${r.height}px, ancho ${r.width} (${r.left}-${r.right}), foto ${r.img ?? 'recuadro vacío'}${r.clipped.length ? ' DESBORDA ' + r.clipped.join(' | ') : ''}` : 'NO ENCONTRADA'}`)
    }
    await pg.getByText('ALF-001', { exact: true }).first().scrollIntoViewIfNeeded()
    await shot('filas-alfa')
    await pg.getByText('BET-001', { exact: true }).first().scrollIntoViewIfNeeded()
    await shot('filas-beta')
    // ampliar la foto de ALF-001
    await pg.getByText('ALF-001', { exact: true }).first().scrollIntoViewIfNeeded()
    const zoomBtn = pg.getByLabel(T(`Ampliar la foto de `, `Enlarge the photo of `), { exact: false }).locator('visible=true')
    notes.push(`botones de ampliar visibles: ${await zoomBtn.count()} (esperadas 5 con foto en productos + 3 en ofertas/otras según vista)`)
    await pg.getByLabel(T('Ampliar la foto de Mascarilla', 'Enlarge the photo of Three-layer'), { exact: false }).first().click()
    await pg.waitForTimeout(500)
    const big = await pg.evaluate(() => [...document.querySelectorAll('img')].map((i) => i.getBoundingClientRect()).sort((a, b) => b.width - a.width)[0])
    notes.push(`ampliación: imagen mayor ${Math.round(big.width)}x${Math.round(big.height)} ${big.width > 200 ? 'OK ampliada' : 'MAL no se amplió'}`)
    await shot('ampliada')
    await pg.getByLabel(T('Cerrar', 'Close'), { exact: false }).first().click().catch(() => pg.mouse.click(180, 400))
    await pg.waitForTimeout(400)
    // una marca filtra
    await pg.getByRole('tab', { name: 'Beta' }).locator('visible=true').first().click()
    await pg.waitForTimeout(500)
    const beta = await skusShown(pg)
    notes.push(`marca Beta: ${[...new Set(beta)].join(',')} ${[...new Set(beta)].every((s) => s.startsWith('BET')) && beta.length ? 'OK solo Beta' : 'MAL'}`)
    const tabsB = await tabState(pg)
    notes.push(`pestañas con Beta: ${JSON.stringify(tabsB)}`)
    await shot('beta')
    // sin marca
    await pg.getByRole('tab', { name: T('Sin marca', 'No brand'), exact: false }).click().catch(() => notes.push('pestaña «Sin marca»: no encontrada por nombre'))
    await pg.waitForTimeout(400)
    // buscador desde Todos
    await pg.getByRole('tab', { name: T('Todos', 'All'), exact: true }).locator('visible=true').last().click()
    await pg.waitForTimeout(300)
    await pg.getByPlaceholder(T('Buscar por SKU o nombre', 'Search by SKU or name')).locator('visible=true').first().fill(T('guantes', 'gloves'))
    await pg.waitForTimeout(500)
    const found = await skusShown(pg)
    notes.push(`buscar «guantes» en Todos: ${[...new Set(found)].join(',')} ${found.includes('BET-003') && found.includes('ALF-OFF1') ? 'OK cruza marcas' : 'MAL'}`)
    await shot('buscar')
    // escribir una cantidad: la fila queda marcada
    await pg.getByLabel(T('Cantidad de BET-003', 'Quantity of BET-003'), { exact: false }).locator('visible=true').first().fill('4').catch(() => notes.push('casilla de cantidad no hallada por etiqueta'))
    await pg.waitForTimeout(500)
    await shot('cantidad')
  })

  // 2) sin fotos en la compañía
  await run('sinfotos', false, async (pg, shot) => {
    const imgs = await pg.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.getBoundingClientRect().width > 0).length)
    const zoom = await pg.getByLabel(T('Ampliar la foto', 'Enlarge the photo'), { exact: false }).count()
    const sinFoto = await pg.getByText(T('Sin foto', 'No photo'), { exact: true }).count()
    notes.push(`photosEnabled=false: imágenes ${imgs}, botones de ampliar ${zoom}, recuadros «Sin foto» ${sinFoto} ${imgs === 0 && zoom === 0 && sinFoto === 0 ? 'OK ninguna foto ni recuadro' : 'MAL'}`)
    for (const sku of ['ALF-001', 'BET-001', 'BET-002']) {
      await pg.getByText(sku, { exact: true }).first().scrollIntoViewIfNeeded()
      const r = await rowInfo(pg, sku)
      notes.push(`fila ${sku} (sin fotos): ${r ? `alto ${r.height}px${r.clipped.length ? ' DESBORDA ' + r.clipped.join(' | ') : ''}` : 'NO ENCONTRADA'}`)
    }
    await pg.getByText('ALF-001', { exact: true }).first().scrollIntoViewIfNeeded()
    await shot('todos')
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
