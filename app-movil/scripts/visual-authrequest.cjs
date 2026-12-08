// Verificación VISUAL del Lote 258 en la app móvil exportada a web («Pedir autorización» tras el 422 overdue_blocked, chip «Pendiente de autorización» en «Mis
// pedidos», detalle con «Retirar solicitud», rechazada con motivo y vencida) con Playwright y un API SIMULADO (api() de este archivo): no toca ningún servidor real
// ni manda correo. Sirve el export y guarda capturas a 360 px en ../docs/manual/frontend/img/l258-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/ npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light npm run visual:authrequest   (es|en, light|dark)
// Lo que la web NO prueba: la huella del teléfono (en la web se pide la contraseña), el teclado del teléfono sobre la nota, los avisos push y el aspecto en un
// teléfono real; eso se prueba en el aparato.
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
const CLIENT = { publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE' }
const WAREHOUSE = { publicId: uuid(21), code: 'PR1', name: 'Bayamón', isMain: true }
const SIGNATURE_ID = uuid(900)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64')
// tres borradores de Ana: el que se va a pedir (o ya pendiente), uno rechazado y uno vencido
const ORDERS = {
  main: { id: uuid(300), number: 'OV-00417', total: 139.38 },
  rejected: { id: uuid(301), number: 'OV-00398', total: 860.0 },
  expired: { id: uuid(302), number: 'OV-00385', total: 412.75 },
}
const REJECT_REASON = T('Primero que pague la factura de octubre; el viernes lo vemos.', 'They must pay the October invoice first; we will review it on Friday.')
const iso = (msFromNow) => new Date(Date.now() + msFromNow).toISOString()
const H = 3_600_000

function authState(st, key) {
  if (key === 'main' && st.pending) return { publicId: uuid(700), status: 'PENDING', requestedAtUtc: iso(-4 * H), expiresAtUtc: iso(19.5 * H), requestedByUserId: 7, requestedByName: 'Ana Rivera', requestNote: st.note || null, orderTotal: 139.38 }
  if (key === 'main' && st.withdrawn) return { publicId: uuid(700), status: 'WITHDRAWN', requestedAtUtc: iso(-4 * H), expiresAtUtc: iso(19.5 * H), requestedByUserId: 7, requestedByName: 'Ana Rivera', requestNote: st.note || null, orderTotal: 139.38 }
  if (key === 'rejected') return { publicId: uuid(701), status: 'REJECTED', requestedAtUtc: iso(-30 * H), expiresAtUtc: iso(18 * H), requestedByUserId: 7, requestedByName: 'Ana Rivera', requestNote: null, orderTotal: 860, decidedAtUtc: iso(-26 * H), decidedByName: 'Luis Pérez', decisionNote: REJECT_REASON }
  if (key === 'expired') return { publicId: uuid(702), status: 'EXPIRED', requestedAtUtc: iso(-60 * H), expiresAtUtc: iso(-12 * H), requestedByUserId: 7, requestedByName: 'Ana Rivera', requestNote: null, orderTotal: 412.75 }
  return null
}

function draft(st, key) {
  const o = ORDERS[key]
  const auth = authState(st, key)
  return {
    publicId: o.id, number: o.number, status: 'DRAFT', statusLabel: T('Borrador', 'Draft'), clientPublicId: CLIENT.publicId, clientName: CLIENT.name, warehousePublicId: WAREHOUSE.publicId,
    consigneePublicId: null, requiredDate: null, notes: '', subtotal: o.total, taxAmount: 0, total: o.total, hasBackorder: false, createdAtUtc: '2026-12-08T13:00:00Z',
    lines: [{ id: 1, lineNo: 1, productPublicId: uuid(41), sku: '52800', productName: T('Guantes de nitrilo', 'Nitrile gloves'), qtyOrdered: 20, qtyBackordered: 0, unitPrice: o.total / 20, lineSubtotal: o.total, isKit: false }],
    terms: { isUrgent: false, deliveryMode: 'PICKUP', deliveryModeSet: true, paymentMethod: 'COD_CASH', paymentMethodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), paymentTerm: null, paymentChanged: false,
      shippingCharge: 0, shippingTaxAmount: 0, shippingReason: 'PICKUP', isConsignment: false, authorizedByName: 'Carmen Ortiz', signatureFilePublicId: SIGNATURE_ID, awaitingClientApproval: false, clientIsProspect: false, clientRequiresSignature: false },
    awaitingAuthorization: auth?.status === 'PENDING',
    authorization: auth,
  }
}

function listItem(st, key) {
  const d = draft(st, key)
  return { publicId: d.publicId, number: d.number, status: 'DRAFT', statusLabel: d.statusLabel, clientName: d.clientName, requestedDate: '2026-12-08', total: d.total, lineCount: 1, requestedByName: 'Ana Rivera', createdAtUtc: d.createdAtUtc, deliveryMode: 'PICKUP', awaitingAuthorization: d.awaitingAuthorization }
}

function requestItem(st, key) {
  const a = authState(st, key)
  if (!a) return null
  const o = ORDERS[key]
  return { publicId: a.publicId, kind: 'OVERDUE', status: a.status, orderPublicId: o.id, orderNumber: o.number, orderStatus: 'DRAFT', clientPublicId: CLIENT.publicId, clientCode: CLIENT.code, clientName: CLIENT.name,
    orderTotal: o.total, overdueAmount: 2410.5, oldestDaysOverdue: 47, requestNote: a.requestNote, requestedByUserId: 7, requestedByName: 'Ana Rivera', requestedAtUtc: a.requestedAtUtc, expiresAtUtc: a.expiresAtUtc,
    decidedByUserId: null, decidedByName: a.decidedByName ?? null, decidedAtUtc: a.decidedAtUtc ?? null, decisionNote: a.decisionNote ?? null, clientAuthorizationPublicId: null, isMine: true, canAuthorize: false,
    requiresHigherLimit: false, canWithdraw: a.status === 'PENDING' }
}

function receivable() {
  return { clientPublicId: CLIENT.publicId, clientCode: CLIENT.code, clientName: CLIENT.name, credits: 0, invoices: [], creditItems: [], pending: [],
    snapshot: { hasData: true, cutoffDate: '2026-12-05', ageDays: 3, stale: false, maxStaleDays: 7 }, openTotal: 4210.5, notYetDue: 1800, overdue: 2410.5, oldestOverdueDays: 47,
    guard: { companyMode: 'BLOCK', clientMode: 'INHERIT', effectiveMode: 'BLOCK', overdueCounted: 2410.5, oldestOverdueDays: 47, stale: false, decision: 'BLOCK', message: null, canOverride: false } }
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
  if (p === `/clients/${CLIENT.publicId}/receivable`) return json(receivable())
  if (p === `/clients/${CLIENT.publicId}`) return json({ ...CLIENT, paymentTerm: 'CASH', physicalAddress: { publicId: uuid(51), line1: 'Calle 1', city: 'Bayamón', postalCode: '00961', isActive: true }, requireOrderSignature: false })
  if (p === '/catalogs/SalesPaymentMethod') return json([{ code: 'COD_CASH', label: T('Contra entrega (efectivo)', 'COD (cash)'), sortOrder: 1 }])
  if (p === '/catalogs/PaymentTerm') return json([{ code: 'NET30', label: 'Net 30', sortOrder: 1 }])
  if (p === '/sales-orders/stock') return json({ warehouses: [WAREHOUSE], products: [], kits: [] })
  if (p === '/sales-orders' && method === 'GET') return json({ items: ['main', 'rejected', 'expired'].map((k) => listItem(st, k)), total: 3 })
  if (p === '/sales-orders/authorizations' && method === 'GET') {
    st.authLists.push(u.searchParams.get('mine'))
    const items = ['main', 'rejected', 'expired'].map((k) => requestItem(st, k)).filter(Boolean)
    return json({ items, total: items.length, skip: 0, take: 200, myLimit: null, canAuthorize: false })
  }
  for (const key of Object.keys(ORDERS)) {
    const o = ORDERS[key]
    if (p === `/sales-orders/${o.id}` && (method === 'GET' || method === 'PATCH')) return json(draft(st, key))
    if (p === `/sales-orders/${o.id}/submit`) {
      st.submits.push(JSON.parse(body || '{}'))
      const errors = { overdue: ['2410.50'], oldestDays: ['47'] }
      if (st.pending) Object.assign(errors, { canRequestAuthorization: ['false'], pendingRequestId: [uuid(700)] })
      else Object.assign(errors, { canRequestAuthorization: ['true'], activeAuthorization: [uuid(710)], activeAuthorizationValidUntil: ['2026-12-15'], activeAuthorizationRemaining: ['85.00'] })
      return json({ type: 'https://teikem.app/errors/overdue_blocked', status: 422, code: 'overdue_blocked', title: T('El cliente tiene 2410.50 vencido (la factura más vieja lleva 47 días).', 'The client has 2410.50 overdue (the oldest invoice is 47 days past due).'), errors }, 422)
    }
    if (p === `/sales-orders/${o.id}/request-authorization` && method === 'POST') {
      const b = JSON.parse(body || '{}')
      st.requests.push(b)
      st.pending = true
      st.note = b.note ?? ''
      return json(requestItem(st, key))
    }
    if (p === `/sales-orders/${o.id}/request-authorization/withdraw` && method === 'POST') {
      st.withdraws.push(o.number)
      st.pending = false
      st.withdrawn = true
      return json(requestItem(st, key))
    }
  }
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME}`

  async function run(name, init, steps) {
    const st = { perms: BASE_PERMS, calls: [], submits: [], requests: [], withdraws: [], authLists: [], pending: false, withdrawn: false, note: '', ...init }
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
      await pg.waitForTimeout(700)
      const file = path.join(OUT, `l258-app-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
    }
    try {
      await steps(pg, shot, st)
    } catch (e) {
      notes.push(`${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `l258-app-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|404|422/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  const visible = (loc) => loc.locator('visible=true').first()

  /** Abre el borrador OV-00417, envía con la contraseña y espera el aviso del bloqueo. */
  const sendDraft = async (pg) => {
    await visible(pg.getByTestId('sales-row-OV-00417')).click({ timeout: 8000 })
    await pg.getByTestId('sales-send').waitFor({ timeout: 10000 })
    await pg.getByTestId('sales-send').click()
    const pw = pg.getByLabel(T('Contraseña', 'Password')).first()
    await pw.waitFor({ timeout: 8000 })
    await pw.fill('secreta-de-prueba')
    await pg.getByRole('button', { name: T('Enviar', 'Send'), exact: true }).last().click()
    await pg.getByTestId('overdue-blocked').waitFor({ timeout: 8000 })
  }

  // 1) Sin el permiso: el 422 ofrece «Pedir autorización» (con la promesa de pago que no alcanza) → nota → enviar → «Mis pedidos» con el aviso y el chip
  await run('pedir', {}, async (pg, shot, st) => {
    await sendDraft(pg)
    await pg.getByTestId('auth-request').waitFor({ timeout: 5000 })
    const promise = await pg.getByTestId('overdue-promise').count()
    notes.push(`promesa que no alcanza: ${promise === 1 ? 'OK se ve' : 'MAL no se ve'} · autorizar: ${(await pg.getByTestId('overdue-authorize').count()) === 0 ? 'OK sin botón' : 'MAL hay botón'}`)
    await shot('bloqueo-pedir')
    await pg.getByTestId('auth-request').click()
    await pg.getByTestId('auth-note-sheet').waitFor({ timeout: 5000 })
    await pg.getByLabel(T('Nota para quien autoriza (opcional)', 'Note for the approver (optional)')).first().fill(T('El cliente paga el viernes.', 'The client pays on Friday.'))
    await shot('nota')
    await pg.getByTestId('auth-send').click()
    await visible(pg.getByTestId('auth-sent')).waitFor({ timeout: 8000 })
    await visible(pg.getByTestId('auth-chip-pending')).waitFor({ timeout: 8000 })
    await shot('enviada')
    notes.push(`solicitud: ${JSON.stringify(st.requests)} ${st.requests.length === 1 && st.requests[0].note ? 'OK con nota' : 'MAL'} · envíos ${st.submits.length} (overrideOverdue ${JSON.stringify(st.submits.map((b) => b.overrideOverdue ?? null))}) · mine=${st.authLists[0] ?? '—'}`)
  })

  // 2) «Mis pedidos»: pendiente con «Vence en N h», rechazada con su motivo y vencida
  await run('lista', { pending: true, note: T('El cliente paga el viernes.', 'The client pays on Friday.') }, async (pg, shot) => {
    await visible(pg.getByTestId('auth-chip-pending')).waitFor({ timeout: 8000 })
    await visible(pg.getByTestId('auth-chip-rejected')).waitFor({ timeout: 8000 })
    await visible(pg.getByTestId('auth-chip-expired')).waitFor({ timeout: 8000 })
    await pg.mouse.wheel(0, 260)
    await shot('lista')
    const rowH = await pg.evaluate(() => [...document.querySelectorAll('[data-testid^="sales-row-"]')].map((e) => `${e.getAttribute('data-testid').replace('sales-row-', '')}=${Math.round(e.getBoundingClientRect().height)}px`).join(' '))
    notes.push(`alto de renglones: ${rowH}`)
  })

  // 3) El detalle de la pendiente: no se edita (por qué), la nota, «Retirar solicitud» → confirmación → retirada → «Editar pedido»
  await run('detalle', { pending: true, note: T('El cliente paga el viernes.', 'The client pays on Friday.') }, async (pg, shot, st) => {
    await visible(pg.getByTestId('sales-row-OV-00417')).click({ timeout: 8000 })
    await visible(pg.getByTestId('auth-panel-pending')).waitFor({ timeout: 8000 })
    await shot('detalle-pendiente')
    await visible(pg.getByTestId('auth-withdraw')).click()
    await visible(pg.getByTestId('auth-withdraw-confirm')).waitFor({ timeout: 5000 })
    await shot('retirar-confirmar')
    await visible(pg.getByTestId('auth-withdraw-yes')).click()
    await visible(pg.getByTestId('auth-withdrawn')).waitFor({ timeout: 8000 })
    await visible(pg.getByTestId('auth-edit')).waitFor({ timeout: 5000 })
    await shot('retirada')
    notes.push(`retirar: ${JSON.stringify(st.withdraws)} ${st.withdraws.length === 1 ? 'OK' : 'MAL'} · el pedido abrió el asistente: ${st.calls.some((c) => c.startsWith('PATCH')) ? 'MAL' : 'no (OK)'}`)
  })

  // 4) Ya hay una solicitud pendiente (p. ej. pedida desde la web) y se intenta enviar otra vez: lo dice
  await run('ya-pendiente', { pending: false }, async (pg, shot, st) => {
    st.pending = false
    await visible(pg.getByTestId('sales-row-OV-00417')).click({ timeout: 8000 })
    await pg.getByTestId('sales-send').waitFor({ timeout: 10000 })
    st.pending = true   // la piden desde otro lado mientras el vendedor tenía abierto el pedido
    await pg.getByTestId('sales-send').click()
    const pw = pg.getByLabel(T('Contraseña', 'Password')).first()
    await pw.waitFor({ timeout: 8000 })
    await pw.fill('secreta-de-prueba')
    await pg.getByRole('button', { name: T('Enviar', 'Send'), exact: true }).last().click()
    await pg.getByTestId('auth-already-pending').waitFor({ timeout: 8000 })
    await shot('ya-pendiente')
  })

  // 5) Rechazada: al retomarla se ve el motivo y cómo volver a editar
  await run('rechazada', {}, async (pg, shot) => {
    await visible(pg.getByTestId('sales-row-OV-00398')).click({ timeout: 8000 })
    await pg.getByTestId('auth-panel-rejected').waitFor({ timeout: 10000 })
    await shot('rechazada')
  })

  // 6) Vencida: «Venció sin respuesta» y cómo volver a editar
  await run('caducada', {}, async (pg, shot) => {
    await visible(pg.getByTestId('sales-row-OV-00385')).click({ timeout: 8000 })
    await pg.getByTestId('auth-panel-expired').waitFor({ timeout: 10000 })
    await shot('caducada')
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
