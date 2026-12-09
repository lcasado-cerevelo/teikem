// Verificación VISUAL del Lote 261 en la app móvil exportada a web (confirmación del envío del pedido según la compañía): WINDOW sin pedir nada («Verificado hasta
// las HH:MM», authMethod SESSION) y su caída a la contraseña cuando el servidor ya no lo acepta, TRUSTED_NETWORK con la contraseña sola, ALWAYS con contraseña y
// código, la oferta de activar «Abrir con huella» (Activar / Ahora no / no sale si ya está activa, si no hay huella o si se preguntó hace menos de 7 días) y el
// detalle con «Confirmado con…». Con Playwright y un API SIMULADO (api() de este archivo): no toca ningún servidor real ni manda correo.
// La web no tiene huella: el export se compila con EXPO_PUBLIC_VISUAL_BIOMETRIC=1 y la huella se simula en localStorage («teikem.visual.biometric», ver
// src/services/auth/biometricAuth.ts). Guarda capturas a 360 px en ../docs/manual/frontend/img/l261-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/ EXPO_PUBLIC_VISUAL_BIOMETRIC=1 npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light npm run visual:submitauth
// Lo que la web NO prueba: la huella real del teléfono (el lector, el PIN de respaldo, los permisos del sistema) ni el aspecto en un teléfono real.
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
const PERMS = ['sales.create', 'sales.view', 'clients.read', 'inventory.view']
const CLIENT = { publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE' }
const WAREHOUSE = { publicId: uuid(21), code: 'PR1', name: 'Bayamón', isMain: true }
const SIGNATURE_ID = uuid(900)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64')
const DRAFT_ID = uuid(300)
const SENT = {
  SESSION: { id: uuid(310), number: 'OV-00431', total: 1840.5 },
  BIOMETRIC: { id: uuid(311), number: 'OV-00429', total: 312.0 },
  PASSWORD: { id: uuid(312), number: 'OV-00426', total: 139.38 },
}

// Respuestas de GET sales-orders/submit-auth como las arma el servidor (el serializador omite los null)
const UNTIL = '2026-12-09T14:45:00Z' // 10:45 en Puerto Rico (el contexto del navegador usa esa zona)
const INFO = {
  WINDOW_OK: { mode: 'WINDOW', windowMinutes: 30, sessionVerified: true, sessionVerifiedUntilUtc: UNTIL, requiresPassword: false, requiresMfaCode: false, trustedNetworkSkipsMfa: false, biometricAllowed: true, sessionAllowed: true, trustedNetworkEnabled: true },
  WINDOW_EXPIRED: { mode: 'WINDOW', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: true, trustedNetworkSkipsMfa: false, biometricAllowed: false, sessionAllowed: false, trustedNetworkEnabled: true },
  TRUSTED_IN: { mode: 'TRUSTED_NETWORK', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: false, trustedNetworkSkipsMfa: true, biometricAllowed: false, sessionAllowed: false, trustedNetworkEnabled: true },
  ALWAYS_MFA: { mode: 'ALWAYS', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: true, trustedNetworkSkipsMfa: false, biometricAllowed: false, sessionAllowed: false, trustedNetworkEnabled: true },
  ALWAYS_VERIFIED: { mode: 'ALWAYS', windowMinutes: 30, sessionVerified: true, sessionVerifiedUntilUtc: UNTIL, requiresPassword: true, requiresMfaCode: true, trustedNetworkSkipsMfa: false, biometricAllowed: true, sessionAllowed: false, trustedNetworkEnabled: true },
}

function order(st, o, status, submittedWithAuth) {
  return {
    publicId: o.id, number: o.number, status, statusLabel: status === 'DRAFT' ? T('Borrador', 'Draft') : T('Solicitada', 'Requested'), clientPublicId: CLIENT.publicId, clientName: CLIENT.name,
    warehousePublicId: WAREHOUSE.publicId, consigneePublicId: null, requiredDate: null, notes: '', subtotal: o.total, taxAmount: 0, total: o.total, hasBackorder: false, createdAtUtc: '2026-12-09T13:00:00Z',
    lines: [{ id: 1, lineNo: 1, productPublicId: uuid(41), sku: '52800', productName: T('Guantes de nitrilo', 'Nitrile gloves'), qtyOrdered: 20, qtyBackordered: 0, unitPrice: o.total / 20, lineSubtotal: o.total, isKit: false }],
    terms: { isUrgent: false, deliveryMode: 'PICKUP', deliveryModeSet: true, paymentMethod: 'COD_CASH', paymentMethodLabel: T('Contra entrega (efectivo)', 'COD (cash)'), paymentTerm: null, paymentChanged: false,
      shippingCharge: 0, shippingTaxAmount: 0, shippingReason: 'PICKUP', isConsignment: false, authorizedByName: 'Carmen Ortiz', signatureFilePublicId: SIGNATURE_ID, awaitingClientApproval: false,
      clientIsProspect: false, clientRequiresSignature: false, ...(submittedWithAuth ? { submittedWithAuth } : {}) },
  }
}
const DRAFT = (st) => order(st, { id: DRAFT_ID, number: 'OV-00433', total: 139.38 }, st.sentWith ? 'REQUESTED' : 'DRAFT', st.sentWith)
const row = (o, status, label) => ({ publicId: o.id, number: o.number, status, statusLabel: label, clientName: CLIENT.name, requestedDate: '2026-12-09', total: o.total, lineCount: 1, requestedByName: 'Ana Rivera', createdAtUtc: '2026-12-09T13:00:00Z', deliveryMode: 'PICKUP' })

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  st.calls.push(`${method} ${p}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Advance Depot', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Ana Rivera', email: 'ana@ejemplo.com', preferredLang: LANG, mfaEnabled: st.accountMfa })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === `/clients/${CLIENT.publicId}/receivable`) return json({ title: 'No existe.' }, 404)
  if (p === `/clients/${CLIENT.publicId}`) return json({ ...CLIENT, paymentTerm: 'CASH', physicalAddress: { publicId: uuid(51), line1: 'Calle 1', city: 'Bayamón', postalCode: '00961', isActive: true }, requireOrderSignature: false })
  if (p === '/catalogs/SalesPaymentMethod') return json([{ code: 'COD_CASH', label: T('Contra entrega (efectivo)', 'COD (cash)'), sortOrder: 1 }])
  if (p === '/catalogs/PaymentTerm') return json([{ code: 'NET30', label: 'Net 30', sortOrder: 1 }])
  if (p === '/sales-orders/stock') return json({ warehouses: [WAREHOUSE], products: [], kits: [] })
  if (p === '/sales-orders/authorizations') return json({ items: [], total: 0, skip: 0, take: 200, myLimit: null, canAuthorize: false })
  if (p === '/sales-orders/submit-auth') {
    st.authReads += 1
    const info = st.infos[Math.min(st.authReads - 1, st.infos.length - 1)]
    return info ? json(info) : json({ title: 'Error' }, 500)
  }
  if (p === '/sales-orders' && method === 'GET') {
    const req = T('Solicitada', 'Requested')
    const items = st.list === 'sent' ? [row(SENT.SESSION, 'REQUESTED', req), row(SENT.BIOMETRIC, 'REQUESTED', req), row(SENT.PASSWORD, 'REQUESTED', req)] : [row({ id: DRAFT_ID, number: 'OV-00433', total: 139.38 }, 'DRAFT', T('Borrador', 'Draft'))]
    return json({ items, total: items.length })
  }
  for (const [how, o] of Object.entries(SENT)) if (p === `/sales-orders/${o.id}` && method === 'GET') return json(order(st, o, 'REQUESTED', how))
  if (p === `/sales-orders/${DRAFT_ID}` && (method === 'GET' || method === 'PATCH')) return json(DRAFT(st))
  if (p === `/sales-orders/${DRAFT_ID}/submit`) {
    const b = JSON.parse(body || '{}')
    st.submits.push(b)
    const reject = b.authMethod === 'SESSION' ? st.rejectSession : null
    if (reject === '403') return json({ type: 'https://teikem.app/errors/aal2_required', status: 403, code: 'aal2_required', title: T('Se requiere una verificación reciente.', 'A recent verification is required.') }, 403)
    if (reject === '400') return json({ status: 400, title: 'One or more validation errors occurred.', errors: { authMethod: [T('La compañía no permite confirmar el envío con la verificación de la sesión.', 'The company does not allow confirming the submission with the session verification.')] } }, 400)
    st.sentWith = b.authMethod
    return json(DRAFT(st))
  }
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME}`
  const ok = (cond, what) => notes.push(`${cond ? 'OK ' : 'MAL'} ${what}`)

  /** `bio` = la huella simulada del teléfono (null = sin huella, como la web); `askedAt` = la última oferta guardada en las preferencias del teléfono. */
  async function run(name, init, steps) {
    const st = { infos: [INFO.ALWAYS_MFA], authReads: 0, accountMfa: true, rejectSession: null, sentWith: null, list: 'draft', calls: [], submits: [], bio: null, askedAt: null, ...init }
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME, timezoneId: 'America/Puerto_Rico' })
    await ctx.addInitScript(({ theme, bio, askedAt }) => {
      localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Ana Rivera' }, companies: [], driverOnly: false }))
      const prefs = { themeMode: theme }
      if (askedAt) prefs['salesorder.biometricoffer.askedAt'] = String(askedAt)
      localStorage.setItem('teikem.choferes.prefs', JSON.stringify(prefs))
      if (bio) localStorage.setItem('teikem.visual.biometric', JSON.stringify(bio))
      else localStorage.removeItem('teikem.visual.biometric')
    }, { theme: THEME, bio: st.bio, askedAt: st.askedAt })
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
      await pg.getByText('Inglés').first().click({ timeout: 15000 })
      await pg.waitForTimeout(500)
      await pg.locator('a[href="/"]').first().click()
      await pg.waitForTimeout(1200)
    } else {
      await pg.goto(`http://localhost:${PORT}/`)
      await pg.waitForTimeout(1500)
    }
    await pg.getByText(T('Pedidos', 'Orders'), { exact: true }).first().click({ timeout: 15000 })
    await pg.getByTestId('sales-new').waitFor({ timeout: 10000 })
    await pg.waitForTimeout(800)
    const shot = async (n) => {
      await pg.waitForTimeout(700)
      const file = path.join(OUT, `l261-app-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
    }
    try {
      await steps(pg, shot, st)
    } catch (e) {
      notes.push(`MAL ${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `l261-app-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|404|403|400|500/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  const visible = (loc) => loc.locator('visible=true').first()
  const sim = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.visual.biometric') ?? 'null'))
  const askedAt = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.choferes.prefs') ?? '{}')['salesorder.biometricoffer.askedAt'] ?? null)
  const passwordField = (pg) => pg.getByLabel(T('Contraseña', 'Password'), { exact: true })
  const mfaField = (pg) => pg.getByLabel(T('Código de verificación (MFA)', 'Verification code (MFA)'), { exact: true })
  const openDraft = async (pg) => {
    await visible(pg.getByTestId('sales-row-OV-00433')).click({ timeout: 8000 })
    await pg.getByTestId('sales-send').waitFor({ timeout: 10000 })
    await pg.waitForTimeout(600)
  }
  const send = async (pg) => {
    await pg.getByTestId('sales-send').click()
    await pg.waitForTimeout(900)
  }
  const confirmPassword = async (pg, withCode) => {
    await visible(passwordField(pg)).fill('secreta-de-prueba')
    if (withCode) await visible(mfaField(pg)).fill('123456')
    await pg.getByRole('button', { name: T('Enviar', 'Send'), exact: true }).last().click()
    await visible(pg.getByText(T('¡Pedido enviado!', 'Order sent!'), { exact: false })).waitFor({ timeout: 8000 }).catch(() => {})
    await pg.waitForTimeout(600)
  }
  const doneVisible = (pg, st) => st.sentWith !== null

  // 1) WINDOW con la sesión verificada: «Verificado hasta las 10:45», «Enviar pedido» sin pedir nada (authMethod SESSION)
  await run('window', { infos: [INFO.WINDOW_OK] }, async (pg, shot, st) => {
    await openDraft(pg)
    await visible(pg.getByTestId('session-verified')).waitFor({ timeout: 8000 })
    const foot = await visible(pg.getByTestId('session-until-foot')).innerText()
    ok(foot.includes('10:45'), `window: pie «${foot}»`)
    await visible(pg.getByTestId('session-verified')).evaluate((n) => n.scrollIntoView({ block: 'center' }))
    await shot('window')
    await send(pg)
    const pw = await passwordField(pg).locator('visible=true').count()
    ok(pw === 0, `window: sin hoja de contraseña (${pw})`)
    ok(st.submits.length === 1 && st.submits[0].authMethod === 'SESSION' && !('password' in st.submits[0]) && !('mfaCode' in st.submits[0]), `window: cuerpo ${JSON.stringify(st.submits)}`)
    ok(doneVisible(pg, st), 'window: enviado')
    const how = await visible(pg.getByTestId('done-submitted-with')).innerText({ timeout: 5000 })
    ok(how === T('Confirmado con la verificación de la sesión', 'Confirmed with the session verification'), `window: pantalla final «${how}»`)
    await shot('window-enviado')
  })

  // 2) WINDOW pero el servidor ya no acepta SESSION (403 aal2_required): vuelve a preguntar y cae solo a la contraseña con el código
  await run('window-caida', { infos: [INFO.WINDOW_OK, INFO.WINDOW_OK, INFO.WINDOW_EXPIRED], rejectSession: '403' }, async (pg, shot, st) => {
    await openDraft(pg)
    await send(pg)
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    const code = await mfaField(pg).locator('visible=true').count()
    ok(code === 1, `window-caida: contraseña y código tras el 403 (código visible: ${code}) · consultas a submit-auth ${st.authReads}`)
    await shot('window-caida')
    await confirmPassword(pg, true)
    ok(st.submits.map((b) => b.authMethod).join(',') === 'SESSION,PASSWORD' && st.submits[1].mfaCode === '123456', `window-caida: envíos ${st.submits.map((b) => b.authMethod).join(',')}`)
  })

  // 2b) La compañía cambió de modo (400 en authMethod) y el teléfono tiene huella con «Abrir con huella» activo: cae a la huella (el servidor la acepta)
  await run('window-400', { infos: [INFO.WINDOW_OK, INFO.WINDOW_OK, INFO.ALWAYS_VERIFIED], rejectSession: '400', bio: { available: true, enabled: true, ok: true } }, async (pg, shot, st) => {
    await openDraft(pg)
    await send(pg)
    await pg.waitForTimeout(800)
    const s = await sim(pg)
    ok(st.submits.map((b) => b.authMethod).join(',') === 'SESSION,BIOMETRIC', `window-400: envíos ${st.submits.map((b) => b.authMethod).join(',')} · huellas pedidas ${s?.prompts ?? 0} (1 del bloqueo + 1 del envío)`)
  })

  // 3) TRUSTED_NETWORK desde la red de confianza: solo la contraseña, sin el campo del código, con el aviso
  await run('red', { infos: [INFO.TRUSTED_IN] }, async (pg, shot, st) => {
    await openDraft(pg)
    await send(pg)
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    const code = await mfaField(pg).locator('visible=true').count()
    const note = await visible(pg.getByTestId('trusted-network-note')).innerText()
    ok(code === 0, `red: sin campo de código (${code}) aunque la cuenta tiene MFA`)
    ok(note === T('Está en una red de confianza: no se pide el código.', 'You are on a trusted network: the code is not requested.'), `red: aviso «${note}»`)
    await shot('red')
    await confirmPassword(pg, false)
    ok(st.submits.length === 1 && st.submits[0].authMethod === 'PASSWORD' && !('mfaCode' in st.submits[0]), `red: cuerpo ${JSON.stringify(st.submits.map((b) => ({ ...b, password: b.password ? '***' : undefined })))}`)
  })

  // 4) ALWAYS: contraseña y código (sin huella en el teléfono: no se ofrece activarla)
  await run('siempre', { infos: [INFO.ALWAYS_MFA] }, async (pg, shot, st) => {
    await openDraft(pg)
    await send(pg)
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    ok((await pg.getByTestId('biometric-offer').locator('visible=true').count()) === 0, 'siempre: sin huella en el teléfono no hay oferta')
    ok((await mfaField(pg).locator('visible=true').count()) === 1, 'siempre: con el campo del código')
    await shot('siempre')
    await confirmPassword(pg, true)
    ok(st.submits.length === 1 && st.submits[0].authMethod === 'PASSWORD' && st.submits[0].mfaCode === '123456', 'siempre: PASSWORD con mfaCode')
  })

  // 5) La oferta: huella en el teléfono, «Abrir con huella» apagado y el servidor pide verificar → «Activar» pide la huella, la activa y sigue con la contraseña
  await run('oferta', { infos: [INFO.ALWAYS_MFA], bio: { available: true, enabled: false, ok: true } }, async (pg, shot, st) => {
    await openDraft(pg)
    await send(pg)
    await visible(pg.getByTestId('biometric-offer')).waitFor({ timeout: 8000 })
    ok((await passwordField(pg).locator('visible=true').count()) === 0, 'oferta: sale ANTES de la contraseña')
    await shot('oferta')
    await visible(pg.getByTestId('biometric-offer-enable')).click()
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    const s = await sim(pg)
    ok(s.enabled === true && s.prompts === 1, `oferta: activada tras pasar la huella (${JSON.stringify(s)})`)
    ok((await askedAt(pg)) !== null, 'oferta: guardó cuándo se preguntó')
    await shot('oferta-activada')
    await confirmPassword(pg, true)
    ok(st.submits.length === 1 && st.submits[0].authMethod === 'PASSWORD', 'oferta: enviado con la contraseña (el servidor no aceptaba la huella todavía)')
  })

  // 6) «Ahora no»: la contraseña; al volver a tocar «Enviar pedido» en el mismo envío no se pregunta otra vez
  await run('ahora-no', { infos: [INFO.ALWAYS_MFA], bio: { available: true, enabled: false, ok: true } }, async (pg, shot, st) => {
    await openDraft(pg)
    await send(pg)
    await visible(pg.getByTestId('biometric-offer-later')).click({ timeout: 8000 })
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    const s = await sim(pg)
    ok(!s.enabled && !s.prompts, `ahora-no: no se activó ni pidió la huella (${JSON.stringify(s)})`)
    ok((await askedAt(pg)) !== null, 'ahora-no: guardó cuándo se preguntó')
    await pg.getByRole('button', { name: T('Cancelar', 'Cancel'), exact: true }).last().click()
    await pg.waitForTimeout(600)
    await send(pg)
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    ok((await pg.getByTestId('biometric-offer').locator('visible=true').count()) === 0, 'ahora-no: no vuelve a preguntar en este envío')
  })

  // 7) Se preguntó hace 2 días: no se insiste (menos de 7 días)
  await run('no-insiste', { infos: [INFO.ALWAYS_MFA], bio: { available: true, enabled: false, ok: true }, askedAt: Date.now() - 2 * 86_400_000 }, async (pg) => {
    await openDraft(pg)
    await send(pg)
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    ok((await pg.getByTestId('biometric-offer').locator('visible=true').count()) === 0, 'no-insiste: hace 2 días, sin oferta')
  })

  // 8) Ya activa: no se ofrece; el servidor pide verificar → la contraseña con «la huella sirve cuando la sesión se verificó hace poco»
  await run('ya-activa', { infos: [INFO.ALWAYS_MFA], bio: { available: true, enabled: true, ok: true } }, async (pg, shot) => {
    await openDraft(pg)
    await send(pg)
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    ok((await pg.getByTestId('biometric-offer').locator('visible=true').count()) === 0, 'ya-activa: sin oferta')
    await shot('ya-activa')
  })

  // 9) Huella en el teléfono y el servidor la acepta: se envía con la huella (sin oferta ni contraseña)
  await run('huella', { infos: [INFO.ALWAYS_VERIFIED], bio: { available: true, enabled: false, ok: true } }, async (pg, shot, st) => {
    await openDraft(pg)
    await send(pg)
    await pg.waitForTimeout(600)
    ok((await pg.getByTestId('biometric-offer').locator('visible=true').count()) === 0 && st.submits.length === 1 && st.submits[0].authMethod === 'BIOMETRIC', `huella: envíos ${st.submits.map((b) => b.authMethod).join(',')}`)
  })

  // 10) Sin respuesta de submit-auth (500): como antes, contraseña con el código según la cuenta; el envío no se bloquea
  await run('sin-respuesta', { infos: [null], accountMfa: true }, async (pg, shot, st) => {
    await openDraft(pg)
    ok((await pg.getByTestId('session-verified').locator('visible=true').count()) === 0, 'sin-respuesta: sin aviso de sesión')
    await send(pg)
    await visible(passwordField(pg)).waitFor({ timeout: 8000 })
    ok((await mfaField(pg).locator('visible=true').count()) === 1, 'sin-respuesta: código según la cuenta (mfaEnabled)')
    await confirmPassword(pg, true)
    ok(st.submits.length === 1 && st.submits[0].authMethod === 'PASSWORD', 'sin-respuesta: enviado')
  })

  // 11) El detalle de las órdenes enviadas: «Confirmado con…»
  await run('detalle', { list: 'sent' }, async (pg, shot) => {
    const expected = {
      SESSION: T('Confirmado con la verificación de la sesión', 'Confirmed with the session verification'),
      BIOMETRIC: T('Confirmado con huella', 'Confirmed with fingerprint'),
      PASSWORD: T('Confirmado con contraseña', 'Confirmed with password'),
    }
    for (const [how, o] of Object.entries(SENT)) {
      await visible(pg.getByTestId(`sales-row-${o.number}`)).click({ timeout: 8000 })
      const txt = await visible(pg.getByTestId('submitted-with')).innerText({ timeout: 8000 })
      ok(txt === expected[how], `detalle ${how}: «${txt}»`)
      if (how === 'SESSION') await shot('detalle-sesion')
      if (how === 'PASSWORD') await shot('detalle-contrasena')
      await pg.getByRole('button', { name: T('Cerrar', 'Close'), exact: true }).last().click()
      await pg.waitForTimeout(500)
    }
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
