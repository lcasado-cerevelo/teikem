// Verificación VISUAL de «Registrar visita» sin rastreo (2026-12-15, requerimiento 5 de docs/ventas-y-rutas-plan-2026-12-15.md) en la app móvil exportada a
// web («Ruta de visitas»), con Playwright y un API SIMULADO (api() de este archivo): no toca ningún servidor real ni manda correo. Sin jornada abierta, el
// vendedor toca «Registrar visita (sin GPS)», escoge la farmacia, «Hace 30 min» y «Ya salí», y la visita sale en «Visitas sin rastreo» con su distintivo; otra
// visita «Ahora / Sigo aquí» queda con «Marcar salida». Comprueba que NO se pidió la ubicación (el navegador no da permiso de geolocalización y ninguna llamada
// lleva lat/lng) y guarda capturas a 360 px en ../docs/manual/frontend/img/l5sr-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npx expo export --platform web --output-dir <carpeta> &&
//      MOVIL_EXPORT_DIR=<carpeta> VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-fieldroute-untracked.cjs   (es|en, light|dark)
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
const CLIENTS = [
  { publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE' },
  { publicId: uuid(12), code: '1077', name: T('Farmacia La Esquina', 'Corner Pharmacy'), status: 'ACTIVE' },
]

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  st.calls.push(`${method} ${p}${body ? ' ' + body : ''}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Marilyn Ortiz', email: 'marilyn@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/clients') { const q = (u.searchParams.get('search') || '').toLowerCase(); return json(CLIENTS.filter((c) => !q || c.name.toLowerCase().includes(q) || c.code.includes(q))) }
  if (p === '/sales-field/config') return json({ pingEverySeconds: 300, minDistanceMeters: 100, uploadEverySeconds: 300, nearbyRadiusMeters: 75, stopMinutes: 3, stopRadiusMeters: 50, suggestCooldownMinutes: 120, maxPointsPerBatch: 200, retentionDays: 60 })
  if (p === '/sales-field/sessions/current') return json({ active: false })
  if (p === '/sales-field/visits/untracked') return json(st.visits)
  if (p === '/sales-field/visits' && method === 'POST') {
    const b = JSON.parse(body || '{}')
    const c = CLIENTS.find((x) => x.publicId === b.clientId) ?? CLIENTS[0]
    // el servidor omite los null (como el API real)
    const v = { publicId: uuid(500 + st.visits.length), clientPublicId: c.publicId, clientCode: c.code, clientName: c.name, arrivedAtUtc: b.arrivedAtUtc, source: 'MANUAL', clientLocationUpdated: false, untracked: true }
    if (b.leftAtUtc) v.leftAtUtc = b.leftAtUtc
    st.visits.push(v)
    return json(v)
  }
  const m = p.match(/^\/sales-field\/visits\/([^/]+)\/leave$/)
  if (m) { const v = st.visits.find((x) => x.publicId === m[1]); if (v) v.leftAtUtc = new Date().toISOString(); return v ? json(v) : json({ title: 'No existe.' }, 404) }
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME === 'light' ? 'claro' : 'oscuro'}`
  const st = { calls: [], visits: [] }
  // sin permiso de geolocalización: si la pantalla pidiera la ubicación, la llamada fallaría y se notaría
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME, permissions: [] })
  await ctx.addInitScript(({ theme }) => {
    localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Marilyn Ortiz' }, companies: [], driverOnly: false }))
    localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
    // cuenta cada vez que algo le pide la ubicación al navegador
    window.__geo = 0
    const g = navigator.geolocation
    if (g) {
      const wrap = (fn) => function (...a) { window.__geo++; return fn.apply(g, a) }
      g.getCurrentPosition = wrap(g.getCurrentPosition)
      g.watchPosition = wrap(g.watchPosition)
    }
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
    const file = path.join(OUT, `l5sr-app-${n}-${suffix}.png`)
    await pg.screenshot({ path: file })
    const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
  }
  try {
    // se entra por Inicio → «Ruta de visitas» navegando dentro de la app (en la web el idioma no se guarda: se cambia en Perfil y se navega sin recargar)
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
    await pg.getByTestId('field-untracked-open').waitFor({ timeout: 10000 })
    await shot('pantalla')

    // 1) «Hace 30 min» y «Ya salí»
    await pg.getByTestId('field-untracked-open').click()
    await pg.getByTestId('field-pick-search').fill(T('farm', 'phar'))
    await pg.getByText(CLIENTS[0].name, { exact: true }).first().click({ timeout: 8000 })
    await pg.getByTestId('field-untracked').waitFor({ timeout: 8000 })
    await shot('registrar')
    await pg.getByTestId('field-untracked-ago-30').click()
    await pg.getByTestId('field-untracked-left').click()
    await shot('registrar-hace-30')
    await pg.getByTestId('field-untracked-save').click()
    await pg.getByTestId('field-notice').waitFor({ timeout: 8000 })
    await pg.getByTestId('field-visit-untracked').first().waitFor({ timeout: 8000 })

    // 2) «Ahora / Sigo aquí»: queda con «Marcar salida»
    await pg.getByTestId('field-untracked-open').click()
    await pg.getByTestId('field-pick-search').fill(T('esq', 'corn'))
    await pg.getByText(CLIENTS[1].name, { exact: true }).first().click({ timeout: 8000 })
    await pg.getByTestId('field-untracked-save').click()
    await pg.getByTestId('field-notice').waitFor({ timeout: 8000 })
    await pg.waitForTimeout(800)
    await pg.getByTestId('field-visit').last().scrollIntoViewIfNeeded()
    await shot('visitas')
    const leaveButtons = await pg.getByTestId('field-leave').count()
    notes.push(`«Marcar salida» en las visitas sin salida: ${leaveButtons === 1 ? 'OK (1)' : `MAL (${leaveButtons})`}`)
    await pg.getByTestId('field-leave').first().click()
    await pg.waitForTimeout(800)
    notes.push(`salida sin jornada: ${st.calls.some((c) => /POST \/sales-field\/visits\/[^/]+\/leave/.test(c)) ? 'OK POST /visits/{id}/leave' : 'MAL no se llamó'}`)

    const posts = st.calls.filter((c) => c.startsWith('POST /sales-field/visits '))
    const withCoords = posts.filter((c) => /"lat"|"lng"/.test(c))
    notes.push(`visitas registradas: ${posts.length} · con ubicación en el cuerpo: ${withCoords.length ? 'MAL ' + withCoords.length : 'OK ninguna'}`)
    const first = JSON.parse(posts[0].slice('POST /sales-field/visits '.length))
    const mins = Math.round((Date.parse(first.leftAtUtc) - Date.parse(first.arrivedAtUtc)) / 60000)
    notes.push(`«Hace 30 min» + «Ya salí»: ${mins === 30 ? 'OK 30 min' : `MAL ${mins} min`}`)
    notes.push(`jornada abierta: ${st.calls.some((c) => c.startsWith('POST /sales-field/sessions')) ? 'MAL se abrió una' : 'OK ninguna'}`)
    notes.push(`ubicación pedida al navegador: ${await pg.evaluate(() => window.__geo)} vez/veces`)
  } catch (e) {
    notes.push(`FALLO: ${String(e.message).split('\n')[0]}`)
    await pg.screenshot({ path: path.join(OUT, `l5sr-app-FALLO-${suffix}.png`) })
  }
  const real = errors.filter((e) => !/favicon|ERR_NAME|404/.test(e))
  notes.push(real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola')
  await ctx.close()
  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
