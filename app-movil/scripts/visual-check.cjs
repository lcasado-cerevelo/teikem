// Verificación VISUAL de la app móvil exportada a web (Lote 256, «Ruta de visitas» del vendedor) con Playwright y un API SIMULADO (api() de este archivo):
// no toca ningún servidor real ni manda correo. Sirve el export (npm run export:visual) y guarda capturas a 360 px en ../docs/manual/frontend/img/l256-app-*.png.
// Uso: npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light npm run visual   (es|en, light|dark)
// Lo que la web NO prueba: la tarea en segundo plano, los permisos del teléfono y la notificación local (en la web no existen); eso se prueba en el teléfono.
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
const today = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString() }
const PERMS = ['sales.create', 'sales.view', 'sales.fieldtrack', 'clients.read', 'inventory.view']
const CLIENTS = [
  { publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE' },
  { publicId: uuid(12), code: '1077', name: T('Colmado La Esquina', 'Corner Grocery'), status: 'ACTIVE' },
  { publicId: uuid(13), code: '1103', name: T('Ferretería Central', 'Central Hardware'), status: 'ACTIVE' },
]

// Estado del API simulado (uno por recorrido)
function newState(open) {
  return {
    session: open
      ? {
          publicId: uuid(500), mode: 'TRACK', startedAtUtc: today(8, 5), endedAtUtc: null,
          visits: [
            { publicId: uuid(601), clientPublicId: CLIENTS[1].publicId, clientCode: CLIENTS[1].code, clientName: CLIENTS[1].name, arrivedAtUtc: today(8, 40), leftAtUtc: today(9, 5), source: 'MANUAL', distanceToClientM: null, clientLocationUpdated: true, note: null },
            { publicId: uuid(602), clientPublicId: CLIENTS[2].publicId, clientCode: CLIENTS[2].code, clientName: CLIENTS[2].name, arrivedAtUtc: today(9, 32), leftAtUtc: null, source: 'SUGGESTED', distanceToClientM: 18, clientLocationUpdated: false, note: null },
          ],
        }
      : null,
    calls: [],
  }
}

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  st.calls.push(`${method} ${p}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Ana Rivera', email: 'ana@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sales-field/config') return json({ pingEverySeconds: 300, minDistanceMeters: 100, uploadEverySeconds: 300, nearbyRadiusMeters: 75, stopMinutes: 3, stopRadiusMeters: 50, suggestCooldownMinutes: 120, maxPointsPerBatch: 200, retentionDays: 60 })
  if (p === '/sales-field/sessions/current') return json({ active: !!st.session, session: st.session })
  if (p === '/sales-field/sessions' && method === 'POST') {
    const b = JSON.parse(body || '{}')
    st.session = { publicId: uuid(501), mode: b.mode, startedAtUtc: new Date().toISOString(), endedAtUtc: null, visits: [] }
    return json(st.session)
  }
  let m = p.match(/^\/sales-field\/sessions\/([^/]+)\/visits$/)
  if (m && method === 'POST') {
    const b = JSON.parse(body || '{}')
    const c = CLIENTS.find((x) => x.publicId === b.clientId) ?? CLIENTS[0]
    const v = { publicId: uuid(700 + st.session.visits.length), clientPublicId: c.publicId, clientCode: c.code, clientName: c.name, arrivedAtUtc: new Date().toISOString(), leftAtUtc: null, source: b.source, arrivedSent: b.arrivedAtUtc, distanceToClientM: b.source === 'MANUAL' ? 140 : 22, clientLocationUpdated: b.source === 'MANUAL', note: null }
    st.session.visits.push(v)
    return json(v)
  }
  m = p.match(/^\/sales-field\/sessions\/([^/]+)\/visits\/([^/]+)\/leave$/)
  if (m) { const v = st.session.visits.find((x) => x.publicId === m[2]); if (v) v.leftAtUtc = new Date().toISOString(); return json(v ?? {}) }
  if (/\/sales-field\/sessions\/[^/]+\/end$/.test(p)) { st.session = null; return json({}) }
  if (/\/sales-field\/sessions\/[^/]+\/pings$/.test(p)) return json({ accepted: 0 })
  if (p === '/sales-field/nearby') return json([{ publicId: CLIENTS[0].publicId, code: CLIENTS[0].code, name: CLIENTS[0].name, distanceM: 22 }])
  if (p === '/clients') { const q = (u.searchParams.get('search') || '').toLowerCase(); return json(CLIENTS.filter((c) => !q || c.name.toLowerCase().includes(q) || c.code.includes(q))) }
  if (p.startsWith('/driver-app/')) return json([])
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME}`

  async function run(name, { open = false, route = '/FieldRoute', pending = false, steps } = {}) {
    const st = newState(open)
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, geolocation: { latitude: 18.4655, longitude: -66.1057, accuracy: 8 }, permissions: ['geolocation'], colorScheme: THEME })
    await ctx.addInitScript(({ theme, pending, sessionId }) => {
      localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Ana Rivera' }, companies: [], driverOnly: false }))
      localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme }))
      if (pending) {
        localStorage.setItem('salesfield.session', JSON.stringify({ tenantId: 1, sessionId, mode: 'TRACK', startedAtUtc: new Date().toISOString() }))
        localStorage.setItem('salesfield.pending', JSON.stringify({ tenantId: 1, sessionId, client: pending, lat: 18.4655, lng: -66.1057, arrivedAtMs: Date.now() - 4 * 60000, createdAtMs: Date.now() }))
      }
    }, { theme: THEME, pending: pending ? { publicId: CLIENTS[0].publicId, code: CLIENTS[0].code, name: CLIENTS[0].name, distanceM: 22 } : null, sessionId: uuid(500) })
    const pg = await ctx.newPage()
    const errors = []
    pg.on('pageerror', (e) => errors.push(String(e)))
    pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await pg.route(`http://localhost:${PORT}/api/**`, async (r) => {
      const req = r.request()
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h })
      const res = api(st, req.method(), req.url(), req.postData())
      return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
    })
    if (LANG === 'en') {
      // en la web el idioma del aparato no se guarda (SecureStore no existe): se cambia con el selector de Perfil y se navega por la app, sin recargar
      await pg.goto(`http://localhost:${PORT}/profile`)
      await pg.getByText('Inglés').first().click({ timeout: 10000 })
      await pg.waitForTimeout(500)
      await pg.locator('a[href="/"]').first().click()
      await pg.waitForTimeout(1200)
      if (route === '/FieldRoute') await pg.getByText('Visit route').first().click({ timeout: 10000 })
    } else {
      await pg.goto(`http://localhost:${PORT}${route}`)
    }
    await pg.waitForTimeout(2500)
    const shots = []
    const shot = async (n) => {
      await pg.waitForTimeout(600)
      const file = path.join(OUT, `l256-app-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
      shots.push(file)
    }
    try {
      await steps(pg, shot, st)
    } catch (e) {
      notes.push(`${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `l256-app-${name}-FALLO-${suffix}.png`) })
    }
    notes.push(`${name}: ${errors.filter((e) => !/favicon|ERR_NAME|404/.test(e)).length ? 'ERRORES ' + errors.slice(0, 3).join(' | ') : 'sin errores de consola'} · llamadas: ${[...new Set(st.calls.filter((c) => c.includes('sales-field')))].join(', ')}`)
    await ctx.close()
  }

  // 1) Inicio: la entrada «Ruta de visitas» (con sales.fieldtrack)
  await run('inicio', { route: '/', steps: async (pg, shot) => { await pg.getByText(T('Ruta de visitas', 'Visit route')).first().waitFor({ timeout: 8000 }); await shot('inicio') } })
  // 2) Sin jornada -> aviso de privacidad -> aceptar -> jornada abierta (Persígueme) -> Llegué a un cliente -> visita registrada -> terminar
  await run('flujo', {
    steps: async (pg, shot) => {
      await pg.getByTestId('field-start').waitFor({ timeout: 8000 })
      await shot('sin-jornada')
      await pg.getByTestId('field-start').click()
      await pg.getByTestId('field-privacy').waitFor({ timeout: 5000 })
      await shot('aviso')
      await pg.getByTestId('field-privacy-yes').click()
      await pg.getByTestId('field-arrived').waitFor({ timeout: 8000 })
      await shot('jornada-nueva')
      await pg.getByTestId('field-arrived').click()
      await pg.getByTestId('field-pick-search').fill(T('farm', 'phar'))
      await pg.getByText(CLIENTS[0].name).first().waitFor({ timeout: 5000 })
      await shot('llegue')
      await pg.getByText(CLIENTS[0].name).first().click()
      await pg.getByTestId('field-notice').waitFor({ timeout: 10000 })
      await shot('visita-registrada')
      await pg.getByTestId('field-end').click()
      await pg.getByTestId('field-end-confirm').waitFor({ timeout: 5000 })
      await shot('terminar')
      await pg.getByTestId('field-end-confirm-yes').click()
      await pg.getByTestId('field-start').waitFor({ timeout: 8000 })
    },
  })
  // 3) Jornada abierta con visitas y la sugerencia «Llegaste a …»
  await run('jornada', {
    open: true,
    pending: true,
    steps: async (pg, shot, st) => {
      await pg.getByTestId('field-suggestion').waitFor({ timeout: 8000 })
      await shot('jornada')
      await pg.evaluate(() => { for (const e of document.querySelectorAll('div')) if (e.scrollHeight > e.clientHeight + 20) e.scrollTop = e.scrollHeight })
      await shot('jornada-abajo')
      // «Sí, registrar»: visita con origen SUGGESTED y llegada = cuando se paró
      await pg.getByText(T('Sí, registrar', 'Yes, record')).click()
      await pg.getByTestId('field-notice').waitFor({ timeout: 10000 })
      const v = st.session.visits[st.session.visits.length - 1]
      notes.push(`sugerencia aceptada: ${v.source === 'SUGGESTED' && v.clientPublicId === CLIENTS[0].publicId ? 'OK (SUGGESTED, ' + v.clientName + ', llegada enviada hace ' + Math.round((Date.now() - Date.parse(v.arrivedSent)) / 60000) + ' min)' : 'MAL ' + JSON.stringify(v)}`)
      await pg.evaluate(() => { for (const e of document.querySelectorAll('div')) if (e.scrollHeight > e.clientHeight + 20) e.scrollTop = 0 })
      await shot('sugerencia-registrada')
    },
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
