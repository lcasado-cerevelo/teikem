// Verificación VISUAL del cambio de término de pago (2026-12-15, requerimiento 2) en «Mis pedidos» de la app móvil exportada a web, con Playwright y un API
// SIMULADO (api() de este archivo): no toca ningún servidor real ni manda correo. Lista con un pedido solicitado y PENDIENTE del cambio de término (chip ámbar), uno
// RECHAZADO (vuelve al término del cliente) y uno normal; el detalle del pendiente con el panel. Mide el alto de las filas y que nada se salga de los 360 px.
// Capturas: ../docs/manual/frontend/img/termino-pago-app-*.png (es) y ../docs/manual/en/frontend/img/termino-pago-app-*.png (en), claro y oscuro.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npx expo export --platform web --output-dir dist-visual-pt
//      && MOVIL_EXPORT_DIR=dist-visual-pt VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-payment-term.cjs   (es|en, light|dark)
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = path.resolve(__dirname, '..', process.env.MOVIL_EXPORT_DIR || 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', '..', 'docs', 'manual', ...(LANG === 'en' ? ['en'] : []), 'frontend', 'img')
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
const PERMS = ['sales.create', 'sales.view', 'clients.read', 'inventory.view', 'locations.read', 'sales.payment.loosen']
const CLIENT = { publicId: uuid(11), name: T('Farmacia Norte', 'North Pharmacy') }
const LBL60 = T('Crédito (60 días)', 'Credit (Net 60)')
const LBL45 = T('Crédito (45 días)', 'Credit (Net 45)')
const LBL30 = T('30 días', 'Net 30')
const row = (n, number, extra = {}) => ({
  publicId: uuid(600 + n), number, status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), clientName: CLIENT.name, requestedDate: '2026-12-15', total: 420, lineCount: 2,
  hasBackorder: false, requestedByName: 'Ana Rivera', createdAtUtc: '2026-12-15T13:00:00Z', ...extra,
})
const ROWS = [
  row(1, 'OV-00601', { awaitingPaymentTermAuthorization: true }),
  row(2, 'OV-00602'),
  row(3, 'OV-00603'),
]
const soon = new Date(Date.now() + 47 * 3_600_000).toISOString().replace('Z', '')
const REQS = [
  { publicId: uuid(701), kind: 'PAYMENT_TERM', status: 'PENDING', orderPublicId: ROWS[0].publicId, orderNumber: 'OV-00601', requestedAtUtc: '2026-12-15T14:00:00', expiresAtUtc: soon,
    requestNote: T('Cliente de 10 años, siempre paga a tiempo', 'Ten-year client, always pays on time'), requestedPaymentLabel: LBL60, clientPaymentLabel: LBL30, paymentTerm: 'NET60', isMine: true, canWithdraw: true },
  { publicId: uuid(702), kind: 'PAYMENT_TERM', status: 'REJECTED', orderPublicId: ROWS[1].publicId, orderNumber: 'OV-00602', requestedAtUtc: '2026-12-15T12:00:00', expiresAtUtc: soon,
    requestedPaymentLabel: LBL45, clientPaymentLabel: LBL30, decisionNote: T('El cliente no tiene crédito a 45 días', 'The client has no Net 45 credit'), decidedByName: 'Sergio Rivera' },
]
const order = (r) => {
  const req = REQS.find((q) => q.orderPublicId === r.publicId)
  return {
    publicId: r.publicId, number: r.number, status: r.status, statusLabel: r.statusLabel, clientPublicId: CLIENT.publicId, clientName: CLIENT.name, subtotal: 420, taxAmount: 0, total: 420,
    lines: [{ id: 71, lineNo: 1, sku: 'MED-1', productName: T('Tirillas de glucosa, caja de 50', 'Glucose strips, box of 50'), qtyOrdered: 12, unitPrice: 35 }],
    terms: { deliveryMode: 'DELIVERY', shippingCharge: 0, paymentMethod: 'CREDIT', paymentMethodLabel: T('Crédito', 'Credit'), paymentTerm: r.number === 'OV-00601' ? 'NET60' : 'NET30',
      paymentTermLabel: r.number === 'OV-00601' ? T('60 días', 'Net 60') : LBL30 },
    awaitingPaymentTermAuthorization: !!r.awaitingPaymentTermAuthorization,
    paymentTermAuthorization: req ? { ...req } : null,
  }
}

function api(st, method, url) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Ana Rivera', email: 'ana@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sales-orders/authorizations') return json({ items: REQS })
  if (p === '/sales-orders' && method === 'GET') return json({ items: st.rows, total: st.rows.length })
  const m = p.match(/^\/sales-orders\/([^/]+)(?:\/(.+))?$/)
  if (m) {
    const r = st.rows.find((x) => x.publicId === m[1]) ?? ROWS[0]
    if (!m[2] && method === 'GET') return json(order(r))
    if (m[2] === 'own-options') return json({ orderPublicId: r.publicId, number: r.number, status: r.status, isOwner: true, deleteAction: 'CANCEL', modifyAction: 'MODIFY', lines: [], rowVersion: 'AAAAAAAAB9E=' })
  }
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME === 'light' ? 'claro' : 'oscuro'}`
  const st = { rows: ROWS.map((r) => ({ ...r })) }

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
  await pg.route(`http://localhost:${PORT}/api/**`, async (r) => {
    const req = r.request()
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h })
    const res = api(st, req.method(), req.url())
    return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
  })
  const shot = async (n, full = false) => {
    await pg.waitForTimeout(600)
    const file = path.join(OUT, `termino-pago-app-${n}${THEME === 'dark' ? '-oscuro' : ''}.png`)
    await pg.screenshot({ path: file, fullPage: full })
    const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
  }
  /** Alto de la fila (data-testid sales-row-…) y lo que se sale de los 360 px. */
  const rowInfo = (number) => pg.evaluate((n) => {
    const el = document.querySelector(`[data-testid="sales-row-${n}"]`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    const out = [...el.querySelectorAll('*')].filter((c) => { const b = c.getBoundingClientRect(); return b.width > 0 && (b.right > 360.5 || b.left < -0.5) }).map((c) => c.textContent.slice(0, 20))
    const btns = [...el.querySelectorAll('[role="button"]')].filter((b) => b.getBoundingClientRect().height > 0).map((b) => `${b.getAttribute('aria-label')}:${Math.round(b.getBoundingClientRect().height)}px`)
    return { height: Math.round(r.height), out, btns }
  }, number)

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
    await pg.getByTestId('sales-row-OV-00601').waitFor({ timeout: 10000 })
    await pg.getByTestId('term-chip-pending').first().waitFor({ timeout: 10000 })
    for (const r of ROWS) {
      const i = await rowInfo(r.number)
      notes.push(`fila ${r.number}: ${i ? `alto ${i.height}px${i.out.length ? ' DESBORDA ' + i.out.join(' | ') : ''}` : 'NO ENCONTRADA'}`)
    }
    notes.push(`chips: pendiente ${await pg.getByTestId('term-chip-pending').count()}, rechazado ${await pg.getByTestId('term-chip-rejected').count()} (se esperaba 1 y 1)`)
    await shot('lista')
    await pg.getByTestId('sales-row-OV-00601').click()
    await pg.getByTestId('term-panel-pending').waitFor({ timeout: 8000 })
    notes.push(`panel: «${(await pg.getByTestId('term-panel-pending').textContent()) ?? ''}»`)
    await shot('detalle')
    } catch (e) {
    notes.push(`FALLO: ${String(e.message).split('\n')[0]}`)
    await pg.screenshot({ path: path.join(OUT, `termino-pago-app-FALLO-${suffix}.png`) })
  }
  const real = errors.filter((e) => !/favicon|ERR_NAME|404|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e))
  notes.push(`consola: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores'}`)
  await ctx.close()
  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
