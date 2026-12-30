// Verificación VISUAL de «Mis pedidos»: cambiar y borrar el pedido propio (2026-12-15, requerimiento 10) en la app móvil exportada a web, con Playwright y un API
// SIMULADO (api() de este archivo): no toca ningún servidor real ni manda correo. Lista con un borrador, una solicitada, una solicitada con un cambio por aprobar, una
// recolectada (parcial) y una cancelada. Comprueba: qué botones salen en cada fila y su alto; la confirmación de borrar (borrador y solicitada) y el aviso; la hoja
// «Cambiar el pedido» (+ de paquete en paquete, Quitar, entrega, quién, cómo, motivo) y el cuerpo que manda; sin señal los botones se apagan con el aviso; nada fuera
// de los 360 px. Capturas a 360 px en ../docs/manual/frontend/img/own-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ npx expo export --platform web --output-dir dist-visual-own
//      && MOVIL_EXPORT_DIR=dist-visual-own VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-own-orders.cjs   (es|en, light|dark)
// Lo que la web NO prueba: el toque real, el teclado del teléfono y el aspecto en un aparato; eso se prueba en el aparato.
const http = require('http')
const fs = require('fs')
const path = require('path')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = path.resolve(__dirname, '..', process.env.MOVIL_EXPORT_DIR || 'dist-visual')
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
const PERMS = ['sales.create', 'sales.view', 'clients.read', 'inventory.view', 'locations.read']
const CLIENT = { publicId: uuid(11), name: T('Farmacia Norte', 'North Pharmacy') }
const row = (n, number, status, statusLabel, extra = {}) => ({
  publicId: uuid(500 + n), number, status, statusLabel, clientName: CLIENT.name, requestedDate: '2026-12-15', total: 52.5, lineCount: 2, hasBackorder: false,
  requestedByName: 'Ana Rivera', createdAtUtc: '2026-12-15T13:00:00Z', ...extra,
})
const ROWS = [
  row(1, 'OV-00501', 'DRAFT', T('Borrador', 'Draft')),
  row(2, 'OV-00502', 'REQUESTED', T('Solicitada', 'Requested')),
  row(3, 'OV-00503', 'REQUESTED', T('Solicitada', 'Requested'), { hasPendingChange: true }),
  row(4, 'OV-00504', 'PARTIAL', T('Despachada en parte', 'Partially shipped')),
  row(5, 'OV-00505', 'CANCELLED', T('Cancelada', 'Cancelled')),
]
const REQ = ROWS[1]
const LINES = [
  { lineId: 71, lineNo: 1, sku: 'MED-1', name: T('Guantes de nitrilo, caja de 100', 'Nitrile gloves, box of 100'), qtyOrdered: 12, unitPrice: 2.5, isKit: false, packQty: 6 },
  { lineId: 72, lineNo: 2, sku: 'MED-2', name: T('Gasa estéril 4x4', 'Sterile gauze 4x4'), qtyOrdered: 3, unitPrice: 7.5, isKit: false, packQty: null },
]
const order = (r) => ({
  publicId: r.publicId, number: r.number, status: r.status, statusLabel: r.statusLabel, clientPublicId: CLIENT.publicId, clientName: CLIENT.name,
  consigneePublicId: uuid(61), consigneeName: T('Farmacia Norte (Bayamón)', 'North Pharmacy (Bayamón)'), subtotal: 52.5, taxAmount: 0, total: 52.5,
  lines: LINES.map((l) => ({ id: l.lineId, lineNo: l.lineNo, sku: l.sku, productName: l.name, qtyOrdered: l.qtyOrdered, unitPrice: l.unitPrice })),
  terms: { deliveryMode: 'DELIVERY', authorizedByName: 'Carmen Díaz', shippingCharge: 0 },
})

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Ana Rivera', email: 'ana@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sales-orders/authorizations') return json({ items: [] })
  if (p === '/sales-orders' && method === 'GET') return json({ items: st.rows, total: st.rows.length })
  if (p === '/locations') return json([
    { publicId: uuid(61), name: T('Farmacia Norte (Bayamón)', 'North Pharmacy (Bayamón)'), line1: 'Calle 1', city: 'Bayamón', postalCode: '00961' },
    { publicId: uuid(62), name: T('Farmacia Norte (Cataño)', 'North Pharmacy (Cataño)'), line1: 'Ave. Barbosa 20', city: 'Cataño', postalCode: '00962' },
  ])
  const m = p.match(/^\/sales-orders\/([^/]+)(?:\/(.+))?$/)
  if (m) {
    const r = st.rows.find((x) => x.publicId === m[1]) ?? REQ
    if (!m[2] && method === 'GET') return json(order(r))
    if (m[2] === 'own-options') {
      const pending = !!r.hasPendingChange
      return json({ orderPublicId: r.publicId, number: r.number, status: r.status, isOwner: true, deleteAction: r.status === 'DRAFT' ? 'DISCARD' : 'CANCEL',
        modifyAction: pending ? null : r.status === 'DRAFT' ? 'EDIT_DRAFT' : 'MODIFY', deleteBlockedReason: null,
        modifyBlockedReason: pending ? T('El pedido tiene un cambio esperando aprobación: espere la decisión antes de cambiarlo otra vez.', 'The order has a change awaiting approval: wait for the decision before changing it again.') : null,
        authorizedByName: 'Carmen Díaz', lines: LINES, rowVersion: 'AAAAAAAAB9E=' })
    }
    if (m[2] === 'own-delete' && method === 'POST') {
      st.deleted.push(r.number)
      st.rows = st.rows.map((x) => (x.publicId === r.publicId ? { ...x, status: 'CANCELLED', statusLabel: T('Cancelada', 'Cancelled') } : x))
      return json({ result: r.status === 'DRAFT' ? 'DISCARDED' : 'CANCELLED', order: { publicId: r.publicId, number: r.number, status: 'CANCELLED' } })
    }
    if (m[2] === 'own-changes' && method === 'POST') {
      st.changes.push(JSON.parse(body || '{}'))
      return json({ item: { changeNo: 1, isPending: false, summary: '' } })
    }
  }
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME === 'light' ? 'claro' : 'oscuro'}`
  const st = { rows: ROWS.map((r) => ({ ...r })), deleted: [], changes: [] }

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
    const res = api(st, req.method(), req.url(), req.postData())
    return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
  })
  const shot = async (n, full = false) => {
    await pg.waitForTimeout(600)
    const file = path.join(OUT, `own-app-${n}-${suffix}.png`)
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
    await pg.getByTestId('sales-row-OV-00502').waitFor({ timeout: 10000 })

    // 1) la lista: botones por fila
    for (const r of ROWS) {
      const i = await rowInfo(r.number)
      notes.push(`fila ${r.number} (${r.status}${r.hasPendingChange ? ', cambio por aprobar' : ''}): ${i ? `alto ${i.height}px, botones [${i.btns.join(', ')}]${i.out.length ? ' DESBORDA ' + i.out.join(' | ') : ''}` : 'NO ENCONTRADA'}`)
    }
    const expect = { 'OV-00501': ['own-edit', 'own-delete'], 'OV-00502': ['own-edit', 'own-delete'], 'OV-00503': ['own-delete'], 'OV-00504': ['own-locked'], 'OV-00505': [] }
    for (const [n, ids] of Object.entries(expect)) {
      const found = []
      for (const id of ['own-edit', 'own-delete', 'own-locked']) if (await pg.getByTestId(`${id}-${n}`).count()) found.push(id)
      notes.push(`${n}: ${JSON.stringify(found)} ${JSON.stringify(found) === JSON.stringify(ids) ? 'OK' : 'MAL, se esperaba ' + JSON.stringify(ids)}`)
    }
    await shot('lista')
    await pg.getByTestId('sales-row-OV-00503').scrollIntoViewIfNeeded()
    await shot('lista-abajo')
    await pg.getByTestId('sales-row-OV-00505').scrollIntoViewIfNeeded()
    await shot('lista-final')

    // 2) cambiar una solicitada
    await pg.getByTestId('own-edit-OV-00502').click()
    await pg.getByTestId('own-line-MED-1').waitFor({ timeout: 8000 })
    await shot('cambiar')
    // 2026-12-30 (V14): la línea por paquete tiene Paquetes y Unidades amarradas; la suelta, su casilla de siempre
    const pk = async () => `${await pg.getByTestId('own-pack-MED-1-packs').inputValue()}/${await pg.getByTestId('own-pack-MED-1-units').inputValue()}`
    notes.push(`MED-1 al abrir (paquete de 6, tenía 12): ${await pk()} ${(await pk()) === '2/12' ? 'OK' : 'MAL'}`)
    notes.push(`MED-2 (suelto): casilla única ${await pg.getByTestId('own-qty-MED-2').count()}, de paquetes ${await pg.getByTestId('own-pack-MED-2-packs').count()} ${(await pg.getByTestId('own-qty-MED-2').count()) === 1 && (await pg.getByTestId('own-pack-MED-2-packs').count()) === 0 ? 'OK' : 'MAL'}`)
    await pg.getByTestId('own-pack-MED-1-units').fill('7')
    notes.push(`7 en Unidades: ${await pk()} ${(await pk()) === '/7' ? 'OK Paquetes vacío' : 'MAL'}; aviso ${await pg.getByText(T('no es múltiplo de su paquete', 'not a multiple of its pack'), { exact: false }).locator('visible=true').count()}`)
    await shot('cambiar-no-multiplo')
    await pg.getByTestId('own-pack-MED-1-packs').fill('2')
    notes.push(`2 en Paquetes: ${await pk()} ${(await pk()) === '2/12' ? 'OK' : 'MAL'}`)
    await pg.getByTestId('own-pack-MED-1-more').click()
    await pg.waitForTimeout(300)
    const q1 = await pg.getByTestId('own-pack-MED-1-units').inputValue()
    notes.push(`+ en MED-1 (paquete de 6, tenía 12): ${await pk()} ${q1 === '18' ? 'OK de paquete en paquete' : 'MAL'}`)
    const row = await pg.getByTestId('own-line-MED-1').boundingBox()
    notes.push(`fila MED-1: ${Math.round(row.width)}x${Math.round(row.height)} px (${Math.round(row.x)}-${Math.round(row.x + row.width)})`)
    await shot('cambiar-paquetes')
    await pg.getByLabel(`${T('Quitar', 'Remove')} MED-2`, { exact: true }).locator('visible=true').first().click()
    await pg.getByTestId('own-save').click()
    await pg.waitForTimeout(500)
    notes.push(`guardar sin motivo: ${st.changes.length === 0 ? 'OK no manda (pide el motivo)' : 'MAL mandó'}`)
    await pg.getByTestId('own-reason').locator('visible=true').first().scrollIntoViewIfNeeded()
    await shot('cambiar-falta-motivo')
    await pg.getByTestId('own-reason').locator('visible=true').first().fill(T('La farmacia pidió más guantes y ya no quiere la gasa.', 'The pharmacy wanted more gloves and no longer wants the gauze.'))
    await pg.getByText(T('Farmacia Norte (Cataño)', 'North Pharmacy (Cataño)'), { exact: true }).locator('visible=true').first().click()
    await pg.getByTestId('own-save').scrollIntoViewIfNeeded()
    await shot('cambiar-listo')
    await pg.getByTestId('own-save').click()
    await pg.getByTestId('own-notice').waitFor({ timeout: 5000 })
    const body = st.changes[0]
    const okBody = body && JSON.stringify(body.ops) === JSON.stringify([{ kind: 'QTY', lineId: 71, quantity: 18 }, { kind: 'REMOVE', lineId: 72 }, { kind: 'TERMS' }])
      && body.authorizedByName === 'Carmen Díaz' && body.authorizationChannel === 'IN_PERSON' && body.rowVersion === 'AAAAAAAAB9E=' && body.terms?.consigneePublicId === uuid(62)
    notes.push(`cuerpo de own-changes: ${JSON.stringify(body)} ${okBody ? 'OK' : 'MAL'}`)
    await pg.getByTestId('own-notice').scrollIntoViewIfNeeded()
    notes.push(`aviso: «${(await pg.getByTestId('own-notice').textContent()) ?? ''}»`)
    await shot('cambiado')

    await pg.getByText(T('Entendido', 'Got it'), { exact: true }).locator('visible=true').first().click().catch(() => {})
    // 3) borrar un borrador: la confirmación (y «No, volver»)
    await pg.getByTestId('sales-row-OV-00501').scrollIntoViewIfNeeded()
    await pg.getByTestId('own-delete-OV-00501').click()
    await pg.getByTestId('own-delete-dialog').waitFor({ timeout: 5000 })
    await shot('borrar-borrador')
    await pg.getByTestId('own-delete-no').click()
    await pg.waitForTimeout(400)
    notes.push(`«No, volver»: ${st.deleted.length === 0 ? 'OK no borró nada' : 'MAL borró'}`)

    // 4) borrar una solicitada: confirmación, «Sí» y el aviso
    await pg.getByTestId('own-delete-OV-00502').click()
    await pg.getByTestId('own-delete-dialog').waitFor({ timeout: 5000 })
    await shot('borrar-pedido')
    await pg.getByTestId('own-delete-yes').click()
    await pg.getByTestId('own-notice').waitFor({ timeout: 5000 })
    notes.push(`borrar OV-00502: ${st.deleted.join(',') === 'OV-00502' ? 'OK llamó own-delete' : 'MAL ' + st.deleted.join(',')}`)
    await pg.getByTestId('own-notice').scrollIntoViewIfNeeded()
    await shot('borrado')
    notes.push(`aviso: «${(await pg.getByTestId('own-notice').textContent()) ?? ''}»`)

    // 5) (el cambio por aprobar se ve en la fila OV-00503)
    // 6) sin señal: los botones se apagan y la lista lo dice
    await pg.getByText(T('Entendido', 'Got it'), { exact: true }).locator('visible=true').first().click().catch(() => {})
    await ctx.setOffline(true)
    await pg.waitForTimeout(800)
    const disabled = await pg.getByTestId('own-delete-OV-00501').getAttribute('aria-disabled')
    const offlineText = await pg.getByText(T('Sin señal: para cambiar o borrar un pedido hace falta conexión.', 'No signal: changing or deleting an order needs a connection.'), { exact: true }).count()
    notes.push(`sin señal: botón Borrar aria-disabled=${disabled}, aviso ${offlineText ? 'visible' : 'NO visible'} ${disabled === 'true' && offlineText ? 'OK' : 'REVISAR'}`)
    await pg.getByTestId('sales-new').scrollIntoViewIfNeeded()
    await shot('sin-senal')
    await ctx.setOffline(false)
  } catch (e) {
    notes.push(`FALLO: ${String(e.message).split('\n')[0]}`)
    await pg.screenshot({ path: path.join(OUT, `own-app-FALLO-${suffix}.png`) })
  }
  const real = errors.filter((e) => !/favicon|ERR_NAME|404|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e))
  notes.push(`consola: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores'}`)
  await ctx.close()
  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
