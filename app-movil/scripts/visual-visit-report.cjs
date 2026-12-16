// Verificación VISUAL del INFORME DIARIO DE VISITAS en el teléfono (2026-12-15, requerimiento 1 de docs/ventas-y-rutas-plan-2026-12-15.md) en la app móvil
// exportada a web, con Playwright y un API SIMULADO (api() de este archivo, que aplica las reglas del servidor: lo que falta, razón solo sin orden, fecha de
// seguimiento a lo sumo un año, someter con pendientes = 400, sometido = solo lectura): no toca ningún servidor real ni manda correo. Recorre:
// (1) Ruta de visitas › «Informe del día» y un día sin visitas (estado vacío); (2) hoy: tres visitas (una completa con pedido, dos pendientes) y los conteos;
// (3) «Someter» con pendientes: la hoja dice cuáles y «Ir a la primera»; (4) el formulario de esa visita precargado «igual que la última vez»; (5) contestarlo a
// toques (acciones, con quién, razón, seguimiento con calendario, inventario − / +, competencia y «+ Otra», cobro, nota) y el guardado solo; (6) un 400 del
// servidor bajo su campo; (7) sin conexión: el aviso del indicador y al salir; (8) «Someter» con una visita nueva que llegó al servidor (400 del servidor con
// errors.visits), borrarla, someter: sometido en solo lectura con el PDF; (9) una visita del día sometido en solo lectura.
// Mide el alto de las filas y de lo que se toca (≥ 44 px) y que nada salga de los 360 px. Capturas en ../docs/manual/frontend/img/vrd-movil-*-{es|en}-{claro|oscuro}.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npx expo export --platform web --output-dir <carpeta> &&
//      MOVIL_EXPORT_DIR=<carpeta> VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-visit-report.cjs   (es|en, light|dark; VISUAL_FULL=0 = solo las principales)
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const FULL = process.env.VISUAL_FULL !== '0'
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
const PERMS = ['sales.create', 'sales.view', 'clients.read', 'sales.fieldtrack']
const MIN = 60000
const pad = (n) => String(n).padStart(2, '0')
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const TODAY = localDay(new Date())
const YESTERDAY = localDay(new Date(Date.now() - 86400000))
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString()

const L = {
  actions: [['ORDER', T('Tomé orden', 'Took an order')], ['OFFER', T('Presenté la oferta', 'Presented the offer')], ['FOLLOWUP', T('Seguimiento', 'Follow-up')],
    ['COLLECTION', T('Recogí cheque/cobro', 'Collected check/payment')], ['INFO_SENT', T('Envié información', 'Sent information')], ['PHONE_CLOSE', T('Cierre telefónico', 'Phone close')],
    ['PROPOSAL_SENT', T('Propuesta enviada', 'Proposal sent')]],
  roles: [['BUYER', T('Compradora', 'Buyer')], ['PHARMACY_COUNTER', T('Recetario', 'Pharmacy counter')], ['FLOOR', T('Piso', 'Floor')], ['OWNER', T('Dueño', 'Owner')],
    ['MANAGER', T('Encargado', 'Manager')], ['NOBODY', T('Nadie disponible', 'Nobody available')]],
  reasons: [['HAS_STOCK', T('Tiene inventario', 'Has stock')], ['NO_SPACE', T('No hay espacio', 'No space')], ['OTHER_SUPPLIER', T('Compra a otro suplidor', 'Buys from another supplier')],
    ['INVENTORY_CLOSE', T('Cierre de inventario', 'Inventory close')], ['NO_AUTHORIZED', T('Sin persona autorizada', 'No authorized person')], ['EVALUATING', T('Evalúa la oferta', 'Evaluating the offer')],
    ['COME_BACK', T('Volver otro día', 'Come back another day')]],
}
const cl = (pairs) => pairs.map(([code, label]) => ({ code, label }))
const CATS = [{ publicId: uuid(1), code: 'M', label: T('Monitores', 'Meters'), sortOrder: 10 }, { publicId: uuid(2), code: 'T', label: T('Tirillas', 'Strips'), sortOrder: 20 },
  { publicId: uuid(3), code: 'L', label: T('Lancetas', 'Lancets'), sortOrder: 30 }, { publicId: uuid(4), code: 'LD', label: T('Lanzadores', 'Lancing devices'), sortOrder: 40 }]
const BRANDS = ['QC', 'Leader', 'Cardinal Health', 'Good Neighbor', 'Lucky', 'McPrice'].map((name, i) => ({ publicId: uuid(10 + i), name, sortOrder: (i + 1) * 10, isActive: true }))
const CATALOG = {
  actions: cl(L.actions), contactRoles: cl(L.roles), noOrderReasons: cl(L.reasons), competitorPlaces: [{ code: 'PHARMACY_COUNTER', label: T('Recetario', 'Counter') }, { code: 'FLOOR', label: T('Piso', 'Floor') }],
  inventoryCategories: CATS.map((c) => ({ ...c, labels: { es: c.label }, isActive: true })), competitorBrands: BRANDS,
}
const labelOf = (pairs, code) => (pairs.find((p) => p[0] === code) ?? [code, code])[1]
const catOf = (id) => CATS.find((c) => c.publicId === id)
const brandOf = (id) => BRANDS.find((b) => b.publicId === id)

function missingOf(v) {
  const f = v.form
  if (!f) return ['FORM']
  const m = []
  if (f.actions.length === 0) m.push('ACTIONS')
  if (!f.contactRole) m.push('CONTACT_ROLE')
  if (!v.orderNumbers.length && !f.actions.includes('ORDER') && !f.noOrderReason) m.push('NO_ORDER_REASON')
  return m
}
function formDto(v) {
  const f = v.form
  const missing = missingOf(v)
  if (!f) {
    // valores iniciales: ORDER si hay pedido; con quién habló, inventario y competencia de la última visita
    const prev = v.previous
    return { visitPublicId: v.id, saved: false, actions: v.orderNumbers.length ? ['ORDER'] : [], contactRole: prev?.contactRole ?? null, contactName: prev?.contactName ?? null, noOrderReason: null,
      followUpDate: null, collectionAmount: null, note: null, inventory: prev?.inventory ?? [], competitors: prev?.competitors ?? [], missing, pending: true, updatedAtUtc: null }
  }
  return { visitPublicId: v.id, saved: true, ...f, missing, pending: missing.length > 0, updatedAtUtc: new Date().toISOString() }
}
function dayVisit(v, months = 6) {
  return {
    sessionPublicId: uuid(90), sessionMode: 'CHECKIN',
    visit: { seq: v.seq, visitPublicId: v.id, clientPublicId: v.clientId, clientCode: v.code, clientName: v.name, arrivedAtUtc: v.arrived, leftAtUtc: v.left, durationMinutes: v.left ? Math.round((Date.parse(v.left) - Date.parse(v.arrived)) / MIN) : null,
      durationSource: v.left ? 'MEASURED' : null, timesEdited: false, orderCount: v.orderNumbers.length, orderTotal: v.orderTotal, orderNumbers: v.orderNumbers, untracked: v.untracked },
    frequency: v.freq ? { months, orderCount: v.freq.n, avgDaysBetween: months === 3 ? v.freq.avg - 3 : months === 12 ? v.freq.avg + 4 : v.freq.avg, enoughData: true, lastPurchaseDate: TODAY, daysSinceLast: v.freq.since, totalAmount: 900 }
      : { months, orderCount: 1, avgDaysBetween: null, enoughData: false, lastPurchaseDate: YESTERDAY, daysSinceLast: 40, totalAmount: 90 },
  }
}
function context(st, v, months) {
  return { visit: dayVisit(v, months), date: TODAY, reportStatus: st.status, readOnly: st.status === 'SUBMITTED', form: formDto(v),
    previous: v.previous ? { visitPublicId: uuid(400), date: v.previous.date, sellerName: 'Marilyn Ortiz', contactRole: v.previous.contactRole, contactName: v.previous.contactName, inventory: v.previous.inventory, competitors: v.previous.competitors } : null,
    contacts: v.contacts ?? [], town: v.town, hasLinkedOrder: v.orderNumbers.length > 0 }
}
function report(st, date) {
  const visits = date === TODAY ? st.visits : []
  const pending = visits.filter((v) => missingOf(v).length > 0)
  const orders = date === TODAY ? [{ orderPublicId: uuid(700), number: 'OV-00012', clientPublicId: uuid(41), clientName: visits[0]?.name ?? '', town: 'Bayamón', lines: [], productsText: T('Tirillas', 'Strips'), quantityText: '10', paymentLabel: T('COD cheque', 'COD check'), mediumCode: null, mediumLabel: null, total: 245.5, visitPublicId: uuid(501) },
    { orderPublicId: uuid(701), number: 'OV-00013', clientPublicId: uuid(49), clientName: T('Farmacia del Pueblo', 'Town Pharmacy'), town: 'Cataño', lines: [], productsText: T('Lancetas', 'Lancets'), quantityText: '4', paymentLabel: T('Crédito 30', 'Credit 30'), mediumCode: 'PHONE', mediumLabel: T('Llamada telefónica', 'Phone call'), total: 120, visitPublicId: null }] : []
  const forms = visits.map((v) => v.form).filter(Boolean)
  return {
    reportPublicId: date === TODAY ? uuid(800) : null, date, userId: 7, userName: 'Marilyn Ortiz', routeName: T('Ruta Bayamón', 'Bayamón route'), status: date === TODAY ? st.status : 'DRAFT',
    statusLabel: date === TODAY && st.status === 'SUBMITTED' ? T('Sometido', 'Submitted') : T('Borrador', 'Draft'), canEdit: !(date === TODAY && st.status === 'SUBMITTED'),
    submittedAtUtc: st.status === 'SUBMITTED' && date === TODAY ? st.submittedAt : null, submittedByName: null, reopenedAtUtc: null, reopenedByName: null, reopenReason: null,
    routeNote: date === TODAY ? st.routeNote : null, conclusion: date === TODAY ? st.conclusion : null, months: 6,
    summary: { visitCount: visits.length, visitsWithOrder: visits.filter((v) => v.orderNumbers.length).length, visitsWithoutOrder: 0, orderCount: orders.length, orderTotal: orders.reduce((a, o) => a + o.total, 0),
      ordersWithoutVisit: 1, ordersWithoutVisitTotal: 120, salesByPayment: [], collections: forms.filter((f) => f.actions.includes('COLLECTION')).length,
      collectionAmount: forms.reduce((a, f) => a + (f.collectionAmount ?? 0), 0), phoneCloses: forms.filter((f) => f.actions.includes('PHONE_CLOSE')).length,
      proposalsSent: forms.filter((f) => f.actions.includes('PROPOSAL_SENT')).length, offersPresented: 0, infoSent: 0, followUps: forms.filter((f) => f.followUpDate).length,
      towns: [...new Set(visits.map((v) => v.town))], visitMinutes: 60, avgVisitMinutes: 20, barriers: [], pendingVisits: pending.length },
    visits: visits.map((v) => ({ day: dayVisit(v), town: v.town, form: formDto(v), actionLabels: [], contactRoleLabel: null, noOrderReasonLabel: null, inventoryText: '', competitorsCounter: [], competitorsFloor: [], hasLinkedOrder: v.orderNumbers.length > 0 })),
    orders, pendingVisitIds: pending.map((v) => v.id), narrative: [],
  }
}

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  const problem = (status, title, errors) => json({ type: 'x', title, status, code: status === 409 ? 'conflict' : 'validation', errors }, status)
  st.calls.push(`${method} ${p}${u.search}${body ? ' ' + body : ''}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Marilyn Ortiz', email: 'marilyn@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sales-field/config') return json({ pingEverySeconds: 300, minDistanceMeters: 100, uploadEverySeconds: 300, nearbyRadiusMeters: 75, stopMinutes: 3, stopRadiusMeters: 50, suggestCooldownMinutes: 120, maxPointsPerBatch: 200, retentionDays: 60 })
  if (p === '/sales-field/sessions/current') return json({ active: false })
  if (p === '/sales-field/visits/untracked') return json([])
  if (p === '/sales-field/visit-report/catalog') return json(CATALOG)
  if (p === '/sales-field/visit-report' && method === 'GET') return json(report(st, u.searchParams.get('date') || TODAY))
  if (p === '/sales-field/visit-report/day' && method === 'PUT') {
    const b = JSON.parse(body || '{}')
    if (st.status === 'SUBMITTED') return problem(409, 'El informe de este día ya se sometió: pide al supervisor que lo reabra para cambiarlo.')
    st.routeNote = b.routeNote
    st.conclusion = b.conclusion
    return json(report(st, b.date || TODAY))
  }
  if (p === '/sales-field/visit-report/submit' && method === 'POST') {
    if (st.status === 'SUBMITTED') return problem(409, 'El informe de este día ya está sometido.')
    if (st.raceOnce) {
      // mientras tanto llegó al servidor una visita nueva (la sugerencia del GPS desde otro momento): el servidor la cuenta como pendiente
      st.raceOnce = false
      st.visits.push({ id: uuid(504), seq: 4, clientId: uuid(44), code: '1101', name: T('Farmacia Sur', 'South Pharmacy'), town: 'Cataño', arrived: iso(20 * MIN), left: null, orderNumbers: [], orderTotal: 0, untracked: false, form: null })
    }
    const pending = st.visits.filter((v) => missingOf(v).length > 0)
    if (pending.length > 0) {
      const msg = T(`Quedan visitas por completar (${pending.length}): ${pending.map((v) => v.name).join(', ')}.`, `There are visits still to complete (${pending.length}): ${pending.map((v) => v.name).join(', ')}.`)
      return problem(400, msg, { pending: [msg], visits: pending.map((v) => v.id) })
    }
    st.status = 'SUBMITTED'
    st.submittedAt = new Date().toISOString()
    return json(report(st, TODAY))
  }
  if (p.startsWith('/sales-field/visit-report/pdf')) return { status: 200, body: '%PDF-1.4\n%%EOF', type: 'application/pdf' }
  const m = p.match(/^\/sales-field\/visit-report\/visits\/([^/]+)$/)
  if (m) {
    const v = st.visits.find((x) => x.id === m[1])
    if (!v) return problem(404, T('Visita no encontrada.', 'Visit not found.'))
    const months = Number(u.searchParams.get('months') || 6)
    if (method === 'GET') return json(context(st, v, months))
    if (method === 'DELETE') {
      if (st.status === 'SUBMITTED') return problem(409, T('El informe de este día ya se sometió: pide al supervisor que lo reabra para cambiarlo.', 'The report for this day was already submitted: ask your supervisor to reopen it to change it.'))
      if (v.orderNumbers.length) return problem(409, T('La visita tiene pedidos ligados: no se puede eliminar.', 'The visit has linked orders: it cannot be deleted.'))
      st.visits = st.visits.filter((x) => x !== v)
      return { status: 204, body: '' }
    }
    if (method === 'PUT') {
      if (st.status === 'SUBMITTED') return problem(409, T('El informe de este día ya se sometió: pide al supervisor que lo reabra para cambiarlo.', 'The report for this day was already submitted: ask your supervisor to reopen it to change it.'))
      const b = JSON.parse(body || '{}')
      const actions = [...(b.actions ?? [])]
      if (v.orderNumbers.length && !actions.includes('ORDER')) actions.unshift('ORDER')
      if (b.noOrderReason && (v.orderNumbers.length || actions.includes('ORDER'))) return problem(400, 'Datos inválidos.', { noOrderReason: [T('La razón de no orden solo va cuando no hubo orden.', 'The reason for no order only goes when there was no order.')] })
      if (b.followUpDate) {
        const max = new Date(Date.parse(TODAY + 'T12:00:00') + 366 * 86400000)
        if (b.followUpDate > localDay(max)) return problem(400, 'Datos inválidos.', { followUpDate: [T('La fecha de seguimiento puede ser a lo sumo un año después de la visita.', 'The follow-up date can be at most one year after the visit.')] })
      }
      if (b.collectionAmount != null && !actions.includes('COLLECTION')) return problem(400, 'Datos inválidos.', { collectionAmount: ['El monto cobrado solo va si marcaste «Recogí cheque/cobro».'] })
      v.form = {
        actions, contactRole: b.contactRole ?? null, contactName: b.contactName ?? null, noOrderReason: b.noOrderReason ?? null, followUpDate: b.followUpDate ?? null,
        collectionAmount: b.collectionAmount ?? null, note: b.note ?? null,
        inventory: (b.inventory ?? []).map((i) => ({ categoryPublicId: i.categoryId, code: catOf(i.categoryId)?.code ?? '?', label: catOf(i.categoryId)?.label ?? '?', quantity: i.quantity })),
        competitors: (b.competitors ?? []).map((c) => (c.brandId ? { place: c.place, brandPublicId: c.brandId, name: brandOf(c.brandId)?.name ?? '?', isOther: false } : { place: c.place, brandPublicId: null, name: c.otherName, isOther: true })),
      }
      st.puts.push(b)
      return json(context(st, v, months))
    }
  }
  if (p === '/clients') return json([{ publicId: uuid(45), code: '1200', name: T('Farmacia Central', 'Central Pharmacy'), status: 'ACTIVE' }])
  return json([])
}

const PREV = { date: YESTERDAY, contactRole: 'PHARMACY_COUNTER', contactName: 'Luz', inventory: [{ categoryPublicId: uuid(1), code: 'M', label: T('Monitores', 'Meters'), quantity: 4 }, { categoryPublicId: uuid(2), code: 'T', label: T('Tirillas', 'Strips'), quantity: 25 }],
  competitors: [{ place: 'FLOOR', brandPublicId: uuid(10), name: 'QC', isOther: false }] }

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME === 'light' ? 'claro' : 'oscuro'}`
  const st = {
    calls: [], puts: [], status: 'DRAFT', submittedAt: null, routeNote: null, conclusion: null, raceOnce: true,
    visits: [
      { id: uuid(501), seq: 1, clientId: uuid(41), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), town: 'Bayamón', arrived: iso(180 * MIN), left: iso(155 * MIN), orderNumbers: ['OV-00012'], orderTotal: 245.5, untracked: false, freq: { n: 7, avg: 21, since: 0 },
        form: { actions: ['ORDER', 'OFFER'], contactRole: 'BUYER', contactName: 'Ana Rivera', noOrderReason: null, followUpDate: null, collectionAmount: null, note: null, inventory: [], competitors: [] } },
      { id: uuid(502), seq: 2, clientId: uuid(42), code: '1077', name: T('Farmacia La Esquina', 'Corner Pharmacy'), town: 'Bayamón', arrived: iso(130 * MIN), left: iso(110 * MIN), orderNumbers: [], orderTotal: 0, untracked: true, freq: { n: 4, avg: 35, since: 41 },
        previous: PREV, contacts: [{ name: 'Luz Medina', role: T('Recetario', 'Counter') }, { name: 'Pedro Soto', role: T('Dueño', 'Owner') }], form: null },
      { id: uuid(503), seq: 3, clientId: uuid(43), code: '1090', name: T('Farmacia Santa Rosa', 'Santa Rosa Pharmacy'), town: 'Cataño', arrived: iso(80 * MIN), left: iso(60 * MIN), orderNumbers: [], orderTotal: 0, untracked: false, freq: null,
        form: { actions: ['FOLLOWUP'], contactRole: null, contactName: null, noOrderReason: 'COME_BACK', followUpDate: null, collectionAmount: null, note: null, inventory: [], competitors: [] } },
    ],
  }
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME })
  await ctx.addInitScript(({ theme }) => {
    localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Marilyn Ortiz' }, companies: [], driverOnly: false }))
    localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
    window.open = () => null // «Ver PDF» en la web abre una pestaña: aquí no
  }, { theme: THEME })
  const pg = await ctx.newPage()
  const errors = []
  pg.on('pageerror', (e) => errors.push(String(e)))
  pg.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
  await pg.route(`http://localhost:${PORT}/api/**`, async (r) => {
    const req = r.request()
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h })
    if (st.offline) return r.abort('internetdisconnected')
    const res = api(st, req.method(), req.url(), req.postData())
    return r.fulfill({ status: res.status, headers: { ...h, 'content-type': res.type ?? 'application/json' }, body: res.body })
  })
  const shot = async (n, always = false) => {
    if (!FULL && !always) return
    await pg.waitForTimeout(500)
    const file = path.join(OUT, `vrd-movil-${n}-${suffix}.png`)
    await pg.screenshot({ path: file })
    const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : 'sin scroll horizontal'}`)
  }
  const heights = async (sel, label) => {
    const hs = await pg.locator(sel).evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => Math.round(e.getBoundingClientRect().height)))
    notes.push(`${label}: ${hs.length ? `${Math.min(...hs)}–${Math.max(...hs)} px (${hs.length})` : 'ninguno'}`)
    return hs
  }
  const tap = (id) => pg.getByTestId(id).first().click()
  const waitSaved = async (timeout = 8000) => {
    await pg.getByTestId('vr-save-SAVED').waitFor({ timeout })
  }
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
    // (1) Inicio tiene «Informe de visitas»; Ruta de visitas tiene «Informe del día»
    notes.push(`Inicio › ${T('Informe de visitas', 'Visit report')}: ${(await pg.getByText(T('Informe de visitas', 'Visit report'), { exact: true }).count()) > 0 ? 'OK' : 'MAL no está'}`)
    await pg.getByText(T('Ruta de visitas', 'Visit route'), { exact: true }).first().click({ timeout: 10000 })
    await pg.getByTestId('field-visit-report').waitFor({ timeout: 10000 })
    await shot('ruta-enlace')
    await tap('field-visit-report')
    await pg.getByTestId('vr-summary').waitFor({ timeout: 10000 })

    // día sin visitas (ayer): estado vacío
    await pg.getByTestId('vr-date-input').fill(YESTERDAY)
    await pg.getByTestId('vr-empty').waitFor({ timeout: 8000 })
    await shot('vacio')
    await pg.getByTestId('vr-date-input').fill(TODAY)
    await pg.getByTestId('vr-visit').first().waitFor({ timeout: 8000 })

    // (2) la lista de hoy
    const rows = await heights('[data-testid="vr-visit"]', 'alto de las filas de visitas')
    notes.push(`filas: ${rows.length === 3 ? 'OK 3' : 'MAL ' + rows.length} · completas ${await pg.getByTestId('vr-visit-COMPLETE').count()} · pendientes ${await pg.getByTestId('vr-visit-PENDING').count()}`)
    await shot('dia', true)
    await pg.getByTestId('vr-submit').scrollIntoViewIfNeeded()
    await heights('[data-testid="vr-submit"], [data-testid="vr-add"], [data-testid="vr-pdf-view"]', 'alto de los botones del día')
    await shot('dia-abajo')

    // (3) someter con pendientes: la hoja (sin llamar al servidor)
    const before = st.calls.length
    await tap('vr-submit')
    await pg.getByTestId('vr-pending').waitFor({ timeout: 5000 })
    notes.push(`someter con pendientes: ${st.calls.slice(before).some((c) => c.startsWith('POST')) ? 'MAL llamó al servidor' : 'OK sin llamar'} · «${await pg.getByTestId('vr-pending-message').innerText()}»`)
    await shot('pendientes', true)
    await tap('vr-pending-go')

    // (4) el formulario de la primera pendiente, precargado
    await pg.getByTestId('vr-head').waitFor({ timeout: 8000 })
    notes.push(`visita abierta: ${(await pg.getByTestId('vr-head').innerText()).split('\n')[0]}`)
    notes.push(`precarga: inv M=${await pg.getByTestId('vr-inv-M-input').inputValue()} T=${await pg.getByTestId('vr-inv-T-input').inputValue()} · rol ${await pg.getByTestId('vr-role-PHARMACY_COUNTER').getAttribute('aria-checked')} · QC piso ${await pg.getByTestId('vr-brand-FLOOR-QC').getAttribute('aria-checked')}`)
    notes.push(`frecuencia: ${await pg.getByTestId('vr-freq-text').innerText()}`)
    await shot('visita', true)
    await heights('[data-testid^="vr-action-"], [data-testid^="vr-role-"], [data-testid^="vr-freq-"]:not([data-testid="vr-freq-text"])', 'alto de los chips')
    await tap('vr-freq-12')
    await pg.waitForTimeout(800)
    notes.push(`frecuencia 12 meses: ${await pg.getByTestId('vr-freq-text').innerText()}`)
    await tap('vr-freq-6')

    // (5) contestar a toques
    await tap('vr-action-OFFER')
    await tap('vr-action-FOLLOWUP')
    await tap('vr-action-COLLECTION')
    await tap('vr-role-BUYER')
    await pg.getByTestId('vr-contacts').getByText('Luz Medina', { exact: false }).first().click()
    await tap('vr-reason-EVALUATING')
    await pg.getByTestId('vr-followup-input').fill(localDay(new Date(Date.now() + 7 * 86400000)))
    await tap('vr-inv-T-more')
    await tap('vr-inv-L-more')
    await tap('vr-inv-L-more')
    await tap('vr-brand-PHARMACY_COUNTER-Leader')
    await tap('vr-other-FLOOR')
    await pg.getByTestId('vr-other-FLOOR-input').fill('Qyusi')
    await tap('vr-other-FLOOR-add')
    await pg.getByTestId('vr-collection').fill('300')
    await pg.getByTestId('vr-note').fill(T('Pidió precio de tirillas para la semana próxima.', 'Asked for the strips price for next week.'))
    await waitSaved()
    const put = st.puts[st.puts.length - 1]
    notes.push(`PUT: ${st.puts.length} guardado(s) · último ${JSON.stringify(put).slice(0, 400)}`)
    notes.push(`guardado: ${put && put.noOrderReason === 'EVALUATING' && put.collectionAmount === 300 && put.inventory.find((i) => i.categoryId === uuid(3))?.quantity === 2 && put.competitors.some((c) => c.otherName === 'Qyusi') ? 'OK' : 'MAL'}`)
    notes.push(`menos PUT que toques (retraso): ${st.puts.length < 10 ? 'OK' : 'MAL ' + st.puts.length}`)
    await pg.getByTestId('vr-action-OFFER').scrollIntoViewIfNeeded()
    await shot('contestada-1', true)
    await pg.getByTestId('vr-inventory').scrollIntoViewIfNeeded()
    await heights('[data-testid^="vr-inv-"][data-testid$="-more"], [data-testid^="vr-inv-"][data-testid$="-less"]', 'botones − / + del inventario')
    await heights('[data-testid="vr-inventory"] > div', 'alto de las filas del inventario')
    await shot('contestada-2', true)
    await pg.getByTestId('vr-comp-FLOOR').scrollIntoViewIfNeeded()
    await shot('contestada-3')
    await pg.getByTestId('vr-delete').scrollIntoViewIfNeeded()
    notes.push(`estado: ${(await pg.getByTestId('vr-complete').count()) ? 'OK completa' : 'MAL no completa'}`)
    await shot('contestada-4')

    // (6) un 400 del servidor bajo su campo (fecha de seguimiento a más de un año)
    await pg.getByTestId('vr-followup-input').fill(localDay(new Date(Date.now() + 400 * 86400000)))
    await pg.getByTestId('vr-err-followUpDate').or(pg.getByText(T('a lo sumo un año', 'at most one year'), { exact: false })).first().waitFor({ timeout: 8000 })
    await pg.getByTestId('vr-followup').scrollIntoViewIfNeeded()
    notes.push(`400 bajo el campo: ${(await pg.getByText(T('La fecha de seguimiento puede ser a lo sumo un año después de la visita.', 'The follow-up date can be at most one year after the visit.'), { exact: true }).count()) > 0 ? 'OK mensaje exacto' : 'MAL'} · indicador ${await pg.getByTestId('vr-save').innerText()}`)
    await shot('error-campo', true)
    await pg.getByTestId('vr-followup-input').fill(localDay(new Date(Date.now() + 7 * 86400000)))
    await waitSaved()

    // (7) sin conexión: el indicador y salir
    st.offline = true
    await ctx.setOffline(true)
    await pg.waitForTimeout(600)
    await pg.getByTestId('vr-note').fill(T('Volver el lunes.', 'Come back on Monday.'))
    await pg.waitForTimeout(1200)
    notes.push(`sin conexión: ${await pg.getByTestId('vr-save').innerText()}`)
    await pg.getByTestId('vr-note').scrollIntoViewIfNeeded()
    await shot('sin-conexion', true)
    await pg.locator('[role="button"]:visible').first().click() // la flecha de atrás
    const leave = await pg.getByTestId('vr-leave').waitFor({ timeout: 4000 }).then(() => true).catch(() => false)
    notes.push(`salir sin señal: ${leave ? 'OK avisa' : 'MAL no avisó'}`)
    await shot('salir-sin-conexion')
    if (leave) await tap('vr-leave-no')
    st.offline = false
    await ctx.setOffline(false)
    await waitSaved(15000).catch(() => notes.push('MAL no guardó al volver la señal'))
    notes.push(`al volver la señal: ${st.puts[st.puts.length - 1]?.note}`)
    await pg.locator('[role="button"]:visible').first().click()
    await pg.getByTestId('vr-summary').waitFor({ timeout: 8000 })
    await pg.waitForTimeout(600)
    notes.push(`de vuelta: completas ${await pg.getByTestId('vr-visit-COMPLETE').count()} · pendientes ${await pg.getByTestId('vr-visit-PENDING').count()}`)

    // la tercera (Santa Rosa): le falta con quién habló
    await pg.getByTestId('vr-visit').nth(2).click()
    await pg.getByTestId('vr-head').waitFor({ timeout: 8000 })
    await tap('vr-role-NOBODY')
    await waitSaved()
    await pg.locator('[role="button"]:visible').first().click()
    await pg.getByTestId('vr-summary').waitFor({ timeout: 8000 })

    // (8) someter: el servidor dice que hay una pendiente nueva (400 con errors.visits)
    await pg.getByTestId('vr-route-note').fill('Bayamón, Cataño')
    await pg.getByTestId('vr-conclusion').fill(T('Llamar a Farmacia La Esquina el lunes.', 'Call Corner Pharmacy on Monday.'))
    await tap('vr-submit')
    await pg.getByTestId('vr-confirm').waitFor({ timeout: 5000 })
    await shot('confirmar', true)
    await tap('vr-confirm-yes')
    await pg.getByTestId('vr-pending').waitFor({ timeout: 8000 })
    notes.push(`400 del servidor: «${await pg.getByTestId('vr-pending-message').innerText()}»`)
    await shot('error-pendientes', true)
    await tap('vr-pending-go')
    await pg.getByTestId('vr-head').waitFor({ timeout: 8000 })
    notes.push(`fue a: ${(await pg.getByTestId('vr-head').innerText()).split('\n')[0]}`)
    // borrar esa visita registrada por error
    await pg.getByTestId('vr-delete').scrollIntoViewIfNeeded()
    await tap('vr-delete')
    await pg.getByTestId('vr-delete-confirm').waitFor({ timeout: 5000 })
    await shot('borrar')
    await tap('vr-delete-confirm-yes')
    await pg.getByTestId('vr-summary').waitFor({ timeout: 8000 })
    await pg.waitForTimeout(600)
    notes.push(`borrada: filas ${await pg.getByTestId('vr-visit').count()}`)
    await tap('vr-submit')
    await pg.getByTestId('vr-confirm').waitFor({ timeout: 5000 })
    await tap('vr-confirm-yes')
    await pg.getByTestId('vr-submitted').waitFor({ timeout: 8000 })
    const submit = st.calls.filter((c) => c.startsWith('POST /sales-field/visit-report/submit')).pop()
    notes.push(`sometido: OK · ${submit?.slice(0, 200)}`)
    await pg.getByTestId('vr-date').scrollIntoViewIfNeeded()
    await shot('sometido', true)
    await pg.getByTestId('vr-pdf').scrollIntoViewIfNeeded()
    notes.push(`solo lectura: someter ${(await pg.getByTestId('vr-submit').count()) ? 'MAL visible' : 'OK oculto'} · PDF ${(await pg.getByTestId('vr-pdf-view').count()) ? 'OK' : 'MAL'}`)
    await shot('sometido-abajo')
    // (9) una visita del día sometido
    await pg.getByTestId('vr-visit').first().scrollIntoViewIfNeeded()
    await pg.getByTestId('vr-visit').nth(1).click()
    await pg.getByTestId('vr-readonly').waitFor({ timeout: 8000 })
    const disabled = await pg.getByTestId('vr-action-OFFER').getAttribute('aria-disabled')
    notes.push(`visita sometida: aviso OK · chips apagados ${disabled === 'true' ? 'OK' : 'MAL ' + disabled} · borrar ${(await pg.getByTestId('vr-delete').count()) ? 'MAL visible' : 'OK oculto'}`)
    await shot('visita-solo-lectura', true)
  } catch (e) {
    notes.push(`FALLO: ${String(e.message).split('\n')[0]}`)
    await pg.screenshot({ path: path.join(OUT, `vrd-movil-FALLO-${suffix}.png`) })
  }
  const real = errors.filter((e) => !/favicon|ERR_NAME|404|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e))
  notes.push(real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola')
  await ctx.close()
  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
