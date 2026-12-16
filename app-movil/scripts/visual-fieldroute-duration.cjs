// Verificación VISUAL de la duración de la visita y «Corregir horas» (2026-12-15, requerimiento 12 de docs/ventas-y-rutas-plan-2026-12-15.md) en la app móvil
// exportada a web («Ruta de visitas»), con Playwright y un API SIMULADO (api() de este archivo): no toca ningún servidor real ni manda correo. Sin jornada abierta
// salen dos visitas sin rastreo de hoy con su duración («Medida»); el vendedor toca «Corregir horas» en la primera, la hoja llega llena (fecha con calendario,
// llegada y salida con selector de hora), adelanta la llegada 15 min y guarda: la visita queda «Ajustada a mano» con 40 min. Una salida antes de la llegada
// muestra el aviso sin llamar al servidor. Capturas a 360 px en ../docs/manual/frontend/img/vr-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npx expo export --platform web --output-dir <carpeta> &&
//      MOVIL_EXPORT_DIR=<carpeta> VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-fieldroute-duration.cjs   (es|en, light|dark)
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = process.env.MOVIL_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', '..', 'docs', 'manual', 'frontend', 'img')
const PORT = 8098 // el export se compila con EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/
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
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString()
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  st.calls.push(`${method} ${p}${body ? ' ' + body : ''}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Marilyn Ortiz', email: 'marilyn@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sales-field/config') return json({ pingEverySeconds: 300, minDistanceMeters: 100, uploadEverySeconds: 300, nearbyRadiusMeters: 75, stopMinutes: 3, stopRadiusMeters: 50, suggestCooldownMinutes: 120, maxPointsPerBatch: 200, retentionDays: 60 })
  if (p === '/sales-field/sessions/current') return json({ active: false })
  if (p === '/sales-field/visits/untracked') return json(st.visits)
  const m = p.match(/^\/sales-field\/visits\/([^/]+)$/)
  if (m && method === 'PATCH') {
    const v = st.visits.find((x) => x.publicId === m[1])
    const b = JSON.parse(body || '{}')
    v.arrivedAtUtc = b.arrivedAtUtc
    v.leftAtUtc = b.leftAtUtc
    v.durationMinutes = Math.round((Date.parse(b.leftAtUtc) - Date.parse(b.arrivedAtUtc)) / MIN)
    v.durationSource = 'MANUAL'
    v.timesEdited = true
    return json(v)
  }
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME === 'light' ? 'claro' : 'oscuro'}`
  const now = Date.now()
  const st = {
    calls: [],
    visits: [
      { publicId: uuid(501), clientPublicId: uuid(11), clientCode: '1042', clientName: T('Farmacia Norte', 'North Pharmacy'), arrivedAtUtc: iso(120 * MIN), leftAtUtc: iso(95 * MIN), source: 'MANUAL', untracked: true, durationMinutes: 25, durationSource: 'MEASURED' },
      { publicId: uuid(502), clientPublicId: uuid(12), clientCode: '1077', clientName: T('Farmacia La Esquina', 'Corner Pharmacy'), arrivedAtUtc: iso(40 * MIN), source: 'MANUAL', untracked: true },
    ],
  }
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME })
  await ctx.addInitScript(({ theme }) => {
    localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Marilyn Ortiz' }, companies: [], driverOnly: false }))
    localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
  }, { theme: THEME })
  const pg = await ctx.newPage()
  const errors = []
  pg.on('pageerror', (e) => errors.push(String(e)))
  pg.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
  await pg.route(`http://localhost:${PORT}/api/**`, async (r) => {
    const req = r.request()
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h })
    const res = api(st, req.method(), req.url(), req.postData())
    return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
  })
  const shot = async (n) => {
    await pg.waitForTimeout(600)
    const file = path.join(OUT, `vr-app-${n}-${suffix}.png`)
    await pg.screenshot({ path: file })
    const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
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
    await pg.getByText(T('Ruta de visitas', 'Visit route'), { exact: true }).first().click({ timeout: 10000 })
    await pg.getByTestId('field-visit-duration').first().waitFor({ timeout: 10000 })
    await pg.getByTestId('field-visit').last().scrollIntoViewIfNeeded()
    const dur = await pg.getByTestId('field-visit-duration').allInnerTexts()
    notes.push(`duración en la tarjeta: ${dur.join(' | ')} ${dur.length === 1 && /25 min/.test(dur[0]) && new RegExp(T('Medida', 'Measured')).test(dur[0]) ? 'OK' : 'MAL'}`)
    const card = await pg.getByTestId('field-visit').first().boundingBox()
    notes.push(`alto de la tarjeta de la visita: ${Math.round(card.height)} px`)
    await shot('visitas')

    // «Corregir horas» de la que está abierta (sin salida): la hoja llega llena; la visita de 25 min es la primera de la lista por llegada? se toma por nombre
    const target = pg.getByTestId('field-visit').filter({ hasText: T('Farmacia Norte', 'North Pharmacy') })
    await target.getByTestId('field-edit-times').click()
    await pg.getByTestId('field-times').waitFor({ timeout: 8000 })
    const arrivedInput = pg.getByTestId('field-times-arrived-input')
    const leftInput = pg.getByTestId('field-times-left-input')
    const dateInput = pg.getByTestId('field-times-date-input')
    notes.push(`hoja llena: fecha ${await dateInput.inputValue()} · llegada ${await arrivedInput.inputValue()} · salida ${await leftInput.inputValue()}`)
    await shot('corregir')

    // una salida antes de la llegada: aviso sin llamar al servidor
    const before = st.calls.length
    await leftInput.fill(hhmm(new Date(now - 130 * MIN)))
    await pg.getByTestId('field-times-save').click()
    await pg.waitForTimeout(400)
    notes.push(`salida antes de la llegada: ${st.calls.slice(before).some((c) => c.startsWith('PATCH')) ? 'MAL llamó al servidor' : 'OK sin llamar'}`)
    await shot('corregir-aviso')

    // adelantar la llegada 15 min y la salida igual: 40 min, «Ajustada a mano»
    await arrivedInput.fill(hhmm(new Date(now - 135 * MIN)))
    await leftInput.fill(hhmm(new Date(now - 95 * MIN)))
    await pg.getByTestId('field-times-save').click()
    await pg.getByTestId('field-notice').waitFor({ timeout: 8000 })
    await pg.waitForTimeout(800)
    const patch = st.calls.find((c) => c.startsWith('PATCH /sales-field/visits/'))
    notes.push(`PATCH: ${patch ? 'OK ' + patch.slice(0, 140) : 'MAL no se llamó'}`)
    const after = await pg.getByTestId('field-visit-duration').allInnerTexts()
    notes.push(`después: ${after.join(' | ')} ${after.some((x) => /40 min/.test(x) && new RegExp(T('Ajustada a mano', 'Adjusted by hand')).test(x)) ? 'OK' : 'MAL'}`)
    await shot('corregida')
  } catch (e) {
    notes.push(`FALLO: ${String(e.message).split('\n')[0]}`)
    await pg.screenshot({ path: path.join(OUT, `vr-app-FALLO-${suffix}.png`) })
  }
  const real = errors.filter((e) => !/favicon|ERR_NAME|404/.test(e))
  notes.push(real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola')
  await ctx.close()
  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
