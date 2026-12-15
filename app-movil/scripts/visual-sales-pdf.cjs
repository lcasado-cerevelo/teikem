// Verificación VISUAL del PDF de la orden (requerimiento 13, 2026-12-15) en la app móvil exportada a web: en «Mis pedidos», el detalle de una orden solicitada
// trae «Ver PDF» y «Compartir PDF»; tocar «Ver PDF» pide GET /sales-orders/{id}/pdf?lang=… con la firma de la compañía y abre el documento (en la web, en una
// pestaña nueva); sin señal los botones se apagan y dicen que hace falta señal; un 404 muestra su mensaje. API SIMULADO (api() de este archivo): no toca ningún
// servidor real ni manda correo. El PDF que se sirve es uno real del servidor (PDF_SAMPLE, generado por SalesOrderPdfTests con TEIKEM_PDF_OUT).
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/ npx expo export --platform web --output-dir dist-visual-pdf &&
//      MOVIL_EXPORT_DIR=dist-visual-pdf PDF_SAMPLE=<ruta a un .pdf> VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-sales-pdf.cjs   (es|en, light|dark)
// Lo que la web NO prueba: el visor de PDF y la hoja de compartir del teléfono (WhatsApp, correo); eso se prueba en el aparato con el APK nuevo.
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = path.resolve(__dirname, '..', process.env.MOVIL_EXPORT_DIR || 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', '..', 'docs', 'manual', 'frontend', 'img')
const PDF = process.env.PDF_SAMPLE ? fs.readFileSync(process.env.PDF_SAMPLE) : Buffer.from('%PDF-1.4\n%%EOF\n')
const PORT = Number(process.env.VISUAL_PORT || 8097) // el puerto con que se compiló EXPO_PUBLIC_BASE_URL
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
const ORDER = { id: uuid(300), number: 'OV-00417', total: 194.1 }
const GONE = { id: uuid(301), number: 'OV-00398', total: 86.0 }

function detail(o) {
  return {
    publicId: o.id, number: o.number, status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), clientPublicId: uuid(11), clientName: T('Farmacia Central', 'Central Pharmacy'),
    warehousePublicId: uuid(21), warehouseName: 'Bayamón', consigneePublicId: uuid(51), consigneeName: T('Farmacia Central — Sucursal Ponce', 'Central Pharmacy — Ponce branch'),
    requestedDate: '2026-12-15', requiredDate: '2026-12-17', notes: '', subtotal: 179.9, taxAmount: 9.2, total: o.total, hasBackorder: false, createdAtUtc: '2026-12-15T13:00:00Z',
    lines: [
      { id: 1, lineNo: 1, productPublicId: uuid(41), sku: 'MED-500', productName: T('Acetaminofén 500 mg (caja de 100)', 'Acetaminophen 500 mg (box of 100)'), qtyOrdered: 3, qtyBackordered: 0, unitPrice: 12.5, lineSubtotal: 37.5, isKit: false },
      { id: 2, lineNo: 2, productPublicId: uuid(42), sku: 'GUA-L', productName: T('Guantes de nitrilo talla L', 'Nitrile gloves size L'), qtyOrdered: 10, qtyBackordered: 0, unitPrice: 9.99, lineSubtotal: 99.9, isKit: false },
    ],
    terms: { isUrgent: false, deliveryMode: 'DELIVERY', deliveryModeSet: true, paymentMethod: 'CREDIT', paymentMethodLabel: T('Crédito', 'Credit'), paymentTerm: 'NET30', paymentTermLabel: T('30 días', '30 days'),
      paymentChanged: false, shippingCharge: 5, shippingTaxAmount: 0, shippingReason: null, isConsignment: false, authorizedByName: null, signatureFilePublicId: null, awaitingClientApproval: false,
      clientIsProspect: false, clientRequiresSignature: false, orderMedium: 'PHONE', orderMediumLabel: T('Llamada telefónica', 'Phone call') },
  }
}

const listItem = (o) => ({ publicId: o.id, number: o.number, status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), clientName: T('Farmacia Central', 'Central Pharmacy'), requestedDate: '2026-12-15', total: o.total, lineCount: 2, requestedByName: 'Ana Rivera', createdAtUtc: '2026-12-15T13:00:00Z', deliveryMode: 'DELIVERY' })

function api(st, method, url) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b), type: 'application/json' })
  st.calls.push(`${method} ${p}${u.search}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Ana Rivera', email: 'ana@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sales-orders' && method === 'GET') return json({ items: [listItem(ORDER), listItem(GONE)], total: 2 })
  if (p === '/sales-orders/authorizations') return json({ items: [], total: 0, skip: 0, take: 200, myLimit: null, canAuthorize: false })
  if (p === `/sales-orders/${ORDER.id}/pdf`) return { status: 200, body: PDF, type: 'application/pdf' }
  if (p === `/sales-orders/${GONE.id}/pdf`) return json({ status: 404, title: T('Orden de venta no encontrada.', 'Sales order not found.') }, 404)
  if (p === `/sales-orders/${ORDER.id}`) return json(detail(ORDER))
  if (p === `/sales-orders/${GONE.id}`) return json(detail(GONE))
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME}`

  async function run(name, steps) {
    const st = { calls: [], auth: [] }
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME })
    await ctx.addInitScript(({ theme }) => {
      // como visual-offline: sin navigator.connection, NetInfo web usa navigator.onLine y los eventos online/offline (los mueve setOffline)
      try { Object.defineProperty(Navigator.prototype, 'connection', { get: () => undefined, configurable: true }) } catch { /* sin cambio */ }
      localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Ana Rivera' }, companies: [], driverOnly: false }))
      localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
    }, { theme: THEME })
    const pg = await ctx.newPage()
    const errors = []
    pg.on('pageerror', (e) => errors.push(String(e)))
    pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    if (process.env.VISUAL_DEBUG) pg.on('request', (r) => /api|8097\/[^_]/.test(r.url()) && console.log('REQ', r.method(), r.url()))
    if (process.env.VISUAL_DEBUG) pg.on('console', (m) => console.log('CONSOLE', m.type(), m.text().slice(0, 200)))
    await pg.route(`http://localhost:${PORT}/api/**`, async (r) => {
      const req = r.request()
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h })
      if (/\/pdf/.test(req.url())) st.auth.push(req.headers()['authorization'] ?? '')
      const res = api(st, req.method(), req.url())
      return r.fulfill({ status: res.status, headers: { ...h, 'content-type': res.type }, body: res.body })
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
    if (process.env.VISUAL_DEBUG) await pg.screenshot({ path: path.join(OUT, `debug-home-${suffix}.png`) })
    await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).first().click({ timeout: 10000 })
    await pg.getByTestId('sales-new').waitFor({ timeout: 10000 })
    await pg.waitForTimeout(800)
    const shot = async (n) => {
      await pg.waitForTimeout(700)
      const file = path.join(OUT, `r13-app-pdf-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
    }
    try {
      await steps(pg, shot, st, ctx)
    } catch (e) {
      notes.push(`${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `r13-app-pdf-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|404|ERR_INTERNET_DISCONNECTED/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  const visible = (loc) => loc.locator('visible=true').first()
  const measure = async (pg) => pg.evaluate(() => ['order-pdf-view', 'order-pdf-share'].map((id) => {
    const r = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect()
    return r ? `${id}=${Math.round(r.width)}x${Math.round(r.height)}px` : `${id}=NO ESTÁ`
  }).join(' '))

  await run('detalle', async (pg, shot, st, ctx) => {
    await visible(pg.getByTestId(`sales-row-${ORDER.number}`)).click({ timeout: 8000 })
    await visible(pg.getByTestId('order-pdf-view')).waitFor({ timeout: 8000 })
    await shot('detalle')
    notes.push(`botones: ${await measure(pg)}`)
    const popup = ctx.waitForEvent('page', { timeout: 10000 })
    await visible(pg.getByTestId('order-pdf-view')).click()
    const tab = await popup
    await tab.waitForLoadState('domcontentloaded').catch(() => {})
    await tab.waitForTimeout(500)
    notes.push(`«Ver PDF» abrió una pestaña nueva: OK${tab.url() ? ` (${tab.url().slice(0, 30)})` : ''}`)
    const pdfCall = st.calls.find((c) => c.includes('/pdf'))
    notes.push(`petición: ${pdfCall} ${pdfCall?.endsWith(`?lang=${LANG}`) ? 'OK idioma' : 'MAL idioma'} · firma: ${st.auth[0] === 'Bearer a1' ? 'OK' : `MAL (${st.auth[0]})`}`)
    await tab.close()
  })

  await run('sin-senal', async (pg, shot, st, ctx) => {
    await visible(pg.getByTestId(`sales-row-${ORDER.number}`)).click({ timeout: 8000 })
    await visible(pg.getByTestId('order-pdf-view')).waitFor({ timeout: 8000 })
    await ctx.setOffline(true)
    await pg.waitForTimeout(1200)
    await shot('sin-senal')
    const disabled = await pg.evaluate(() => document.querySelector('[data-testid="order-pdf-view"]')?.getAttribute('aria-disabled'))
    notes.push(`sin señal: botón apagado ${disabled === 'true' ? 'OK' : `MAL (${disabled})`}`)
    await ctx.setOffline(false)
  })

  await run('no-existe', async (pg, shot) => {
    await visible(pg.getByTestId(`sales-row-${GONE.number}`)).click({ timeout: 8000 })
    await visible(pg.getByTestId('order-pdf-share')).click({ timeout: 8000 })
    await visible(pg.getByTestId('order-pdf-error')).waitFor({ timeout: 8000 })
    await shot('no-existe')
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); server.close(); process.exit(1) })
