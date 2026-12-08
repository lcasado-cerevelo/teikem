// Verificación VISUAL del Lote 257 en la app móvil exportada a web («Nuevo pedido»: chip de vencido, bloqueo 422 overdue_blocked y «Autorizar y solicitar»)
// con Playwright y un API SIMULADO (api() de este archivo): no toca ningún servidor real ni manda correo. Sirve el export y guarda capturas a 360 px en
// ../docs/manual/frontend/img/l257-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/ npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light npm run visual:overdue   (es|en, light|dark)
// Lo que la web NO prueba: la huella del teléfono (en la web se pide la contraseña) ni el aspecto en un teléfono real; eso se prueba en el aparato.
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = process.env.MOVIL_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', '..', 'docs', 'manual', 'frontend', 'img')
const PORT = 8097 // el export se compila con EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/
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
const BASE_PERMS = ['sales.create', 'sales.view', 'clients.read', 'inventory.view']
const AUTH_PERMS = [...BASE_PERMS, 'orders.overdue_override']
const CLIENTS = [
  { publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE' },
  { publicId: uuid(12), code: '1077', name: T('Farmacia La Esquina', 'Corner Pharmacy'), status: 'ACTIVE' },
  { publicId: uuid(13), code: '1103', name: T('Farmacia Central', 'Central Pharmacy'), status: 'ACTIVE' },
]
const WAREHOUSE = { publicId: uuid(21), code: 'PR1', name: 'Bayamón', isMain: true }
const ORDER_ID = uuid(300)
const SIGNATURE_ID = uuid(900)
// PNG de 1x1 (la firma ya guardada del borrador)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64')

// El resumen de cobros de cada cliente (ClientReceivableDto): A = BLOCK, B = WARN con datos desactualizados, C = sin vencido (NONE)
function receivable(c) {
  const snap = (stale) => ({ hasData: true, batchPublicId: uuid(800), cutoffDate: stale ? '2026-11-20' : '2026-12-05', importedAtUtc: '2026-12-05T14:00:00Z', importedByName: 'Luis', fileName: 'open.csv', ageDays: stale ? 18 : 3, stale, maxStaleDays: 7 })
  const aging = { current: 0, days1To30: 0, days31To60: 0, days61To90: 0, over90: 0 }
  const base = { clientPublicId: c.publicId, clientCode: c.code, clientName: c.name, credits: 0, aging, invoices: [], creditItems: [], pending: [] }
  if (c.publicId === CLIENTS[0].publicId)
    return { ...base, snapshot: snap(false), openTotal: 4210.5, notYetDue: 1800, overdue: 2410.5, netBalance: 4210.5, oldestOverdueDays: 47,
      guard: { companyMode: 'BLOCK', clientMode: 'INHERIT', effectiveMode: 'BLOCK', graceDays: 5, graceDaysImmediate: 30, minAmount: 25, maxStaleDays: 7, overdueCounted: 2410.5, oldestOverdueDays: 47, stale: false, decision: 'BLOCK', message: 'El cliente tiene 2410.50 vencido (la factura más vieja lleva 47 días).', canOverride: false } }
  if (c.publicId === CLIENTS[1].publicId)
    return { ...base, snapshot: snap(true), openTotal: 900, notYetDue: 0, overdue: 900, netBalance: 900, oldestOverdueDays: 33,
      guard: { companyMode: 'BLOCK', clientMode: 'INHERIT', effectiveMode: 'BLOCK', graceDays: 5, graceDaysImmediate: 30, minAmount: 25, maxStaleDays: 7, overdueCounted: 900, oldestOverdueDays: 33, stale: true, decision: 'WARN', message: 'El cliente tiene 900.00 vencido (la factura más vieja lleva 33 días).', canOverride: false } }
  return { ...base, snapshot: snap(false), openTotal: 300, notYetDue: 300, overdue: 0, netBalance: 300, oldestOverdueDays: null,
    guard: { companyMode: 'BLOCK', clientMode: 'INHERIT', effectiveMode: 'BLOCK', graceDays: 5, graceDaysImmediate: 30, minAmount: 25, maxStaleDays: 7, overdueCounted: 0, oldestOverdueDays: null, stale: false, decision: 'NONE', message: null, canOverride: false } }
}

function draft(status = 'DRAFT') {
  const c = CLIENTS[0]
  return {
    publicId: ORDER_ID, number: 'OV-00417', status, statusLabel: status, clientPublicId: c.publicId, clientName: c.name, warehousePublicId: WAREHOUSE.publicId,
    consigneePublicId: null, requiredDate: null, notes: '', subtotal: 125, taxAmount: 14.38, total: 139.38, hasBackorder: false, createdAtUtc: '2026-12-08T13:00:00Z',
    lines: [{ id: 1, lineNo: 1, productPublicId: uuid(41), sku: '52800', productName: T('Guantes de nitrilo', 'Nitrile gloves'), qtyOrdered: 20, qtyBackordered: 0, unitPrice: 6.25, lineSubtotal: 125, isKit: false }],
    terms: { isUrgent: false, deliveryMode: 'PICKUP', deliveryModeSet: true, paymentMethod: 'COD_CASH', paymentMethodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), paymentTerm: null, paymentChanged: false,
      shippingCharge: 0, shippingTaxAmount: 0, shippingReason: 'PICKUP', isConsignment: false, authorizedByName: 'Carmen Ortiz', signatureFilePublicId: SIGNATURE_ID, awaitingClientApproval: false, clientIsProspect: false, clientRequiresSignature: false },
  }
}

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  st.calls.push(`${method} ${p}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: st.perms, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Ana Rivera', email: 'ana@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/clients') { const q = (u.searchParams.get('search') || '').toLowerCase(); return json(CLIENTS.filter((c) => !q || c.name.toLowerCase().includes(q) || c.code.includes(q))) }
  let m = p.match(/^\/clients\/([^/]+)\/receivable$/)
  if (m) { const c = CLIENTS.find((x) => x.publicId === m[1]); st.receivables.push(m[1]); return c ? json(receivable(c)) : json({ title: 'No existe.' }, 404) }
  m = p.match(/^\/clients\/([^/]+)$/)
  if (m) { const c = CLIENTS.find((x) => x.publicId === m[1]) ?? CLIENTS[0]; return json({ ...c, paymentTerm: 'CASH', physicalAddress: { publicId: uuid(51), line1: 'Calle 1', city: 'Bayamón', postalCode: '00961', isActive: true }, requireOrderSignature: false }) }
  if (p === '/catalogs/SalesPaymentMethod') return json([{ code: 'COD_CASH', label: T('Contra entrega (efectivo)', 'COD (cash)'), sortOrder: 1 }, { code: 'CREDIT', label: T('Crédito', 'Credit'), sortOrder: 2 }])
  if (p === '/catalogs/PaymentTerm') return json([{ code: 'NET30', label: 'Net 30', sortOrder: 1 }])
  if (p === '/sales-orders/stock') return json({ warehouses: [WAREHOUSE], products: [], kits: [] })
  if (p === '/sales-orders' && method === 'GET') return json({ items: [{ publicId: ORDER_ID, number: 'OV-00417', status: 'DRAFT', statusLabel: T('Borrador', 'Draft'), clientName: CLIENTS[0].name, total: 139.38, lineCount: 1, requestedByName: 'Ana Rivera', createdAtUtc: '2026-12-08T13:00:00Z', deliveryMode: 'PICKUP' }], total: 1 })
  if (p === `/sales-orders/${ORDER_ID}` && (method === 'GET' || method === 'PATCH')) return json(draft())
  if (p === `/sales-orders/${ORDER_ID}/submit`) {
    const b = JSON.parse(body || '{}')
    st.submits.push(b)
    if (b.overrideOverdue !== true)
      return json({ type: 'https://teikem.app/errors/overdue_blocked', status: 422, code: 'overdue_blocked', title: T('El cliente tiene 2410.50 vencido (la factura más vieja lleva 47 días).', 'The client has 2410.50 overdue (the oldest invoice is 47 days past due).'), errors: { overdue: ['2410.50'], oldestDays: ['47'] } }, 422)
    return json({ ...draft('REQUESTED'), overdue: { decision: 'BLOCK', overdue: 2410.5, oldestDays: 47, message: null, stale: false, overridden: true, cutoffDate: '2026-12-05' } })
  }
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME}`

  async function run(name, perms, steps) {
    const st = { perms, calls: [], submits: [], receivables: [] }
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
      if (/\/files\//.test(req.url())) return r.fulfill({ status: 200, headers: { ...h, 'content-type': 'image/png' }, body: PNG })
      const res = api(st, req.method(), req.url(), req.postData())
      return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
    })
    // siempre se entra por «Pedidos» navegando dentro de la app (en la web el idioma no se guarda: se cambia en Perfil y se navega sin recargar)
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
    await pg.waitForTimeout(800)
    const shot = async (n) => {
      await pg.waitForTimeout(600)
      const file = path.join(OUT, `l257-app-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
    }
    try {
      await steps(pg, shot, st)
    } catch (e) {
      notes.push(`${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `l257-app-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|404|422/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  const pickClient = async (pg, c) => {
    await pg.getByLabel(T('Buscar cliente', 'Search client')).first().fill(T('farm', 'phar'))
    // la lista de «Pedidos» queda detrás (con el mismo nombre en el borrador): solo lo visible
    await pg.getByText(c.name, { exact: true }).locator('visible=true').first().click({ timeout: 8000 })
  }

  /** Abre el borrador OV-00417 (paso Autorización), envía con la contraseña y espera el aviso del bloqueo. */
  const sendDraft = async (pg, shot) => {
    await pg.getByText('OV-00417').first().click({ timeout: 8000 })
    await pg.getByTestId('sales-send').waitFor({ timeout: 10000 })
    await pg.getByTestId('overdue-chip-block').waitFor({ timeout: 8000 })
    await shot('antes-de-enviar')
    await pg.getByTestId('sales-send').click()
    const pw = pg.getByLabel(T('Contraseña', 'Password')).first()
    await pw.waitFor({ timeout: 8000 })
    await pw.fill('secreta-de-prueba')
    await pg.getByRole('button', { name: T('Enviar', 'Send'), exact: true }).last().click()
    await pg.getByTestId('overdue-blocked').waitFor({ timeout: 8000 })
  }

  // 1) Escoger el cliente: chip rojo (BLOCK), ámbar con datos desactualizados (WARN) y nada (NONE)
  await run('chip', AUTH_PERMS, async (pg, shot, st) => {
    await pg.getByTestId('sales-new').click()
    await pickClient(pg, CLIENTS[0])
    await pg.getByTestId('overdue-chip-block').waitFor({ timeout: 8000 })
    await shot('chip-bloqueo')
    await pg.getByRole('button', { name: T('Cambiar', 'Change'), exact: true }).locator('visible=true').first().click()
    await pickClient(pg, CLIENTS[1])
    await pg.getByTestId('overdue-chip-warn').waitFor({ timeout: 8000 })
    await shot('chip-aviso')
    await pg.getByRole('button', { name: T('Cambiar', 'Change'), exact: true }).locator('visible=true').first().click()
    await pickClient(pg, CLIENTS[2])
    await pg.waitForTimeout(1500)
    await pg.getByTestId('sales-next').waitFor({ timeout: 5000 })
    const chips = await pg.locator('[data-testid^="overdue-chip"]').locator('visible=true').count()
    notes.push(`cliente sin vencido (NONE): ${chips === 0 ? 'OK sin chip' : `MAL ${chips} chip(s)`} · consultas de cobros: ${st.receivables.length}`)
  })

  // 2) Sin orders.overdue_override: el 422 muestra solo el mensaje, sin «Autorizar y solicitar»
  await run('sin-permiso', BASE_PERMS, async (pg, shot, st) => {
    await sendDraft(pg, shot)
    await shot('bloqueo-sin-permiso')
    const btn = await pg.getByTestId('overdue-authorize').count()
    notes.push(`sin permiso: ${btn === 0 ? 'OK sin botón de autorizar' : 'MAL hay botón'} · envíos: ${JSON.stringify(st.submits.map((b) => b.overrideOverdue ?? null))}`)
  })

  // 3) Con orders.overdue_override: «Autorizar y solicitar» → confirmación → reenvío con overrideOverdue = true → pedido enviado con la nota
  await run('autorizar', AUTH_PERMS, async (pg, shot, st) => {
    await sendDraft(pg, shot)
    await shot('bloqueo-con-permiso')
    await pg.getByTestId('overdue-authorize').click()
    await pg.getByTestId('overdue-confirm').waitFor({ timeout: 5000 })
    await shot('autorizar-confirmar')
    await pg.getByTestId('overdue-confirm-yes').click()
    await pg.getByText(T('Pedido enviado', 'Order sent')).first().waitFor({ timeout: 8000 })
    await shot('autorizado')
    const flags = st.submits.map((b) => b.overrideOverdue ?? null)
    notes.push(`autorizar: envíos overrideOverdue = ${JSON.stringify(flags)} ${flags.length === 2 && flags[0] === null && flags[1] === true ? 'OK' : 'MAL'} · método ${st.submits.map((b) => b.authMethod).join(',')}`)
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
