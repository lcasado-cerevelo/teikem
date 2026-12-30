// Verificación VISUAL de la LLAVE DEL TELÉFONO (2026-12-30, pedido de Luis: los pedidos sin conexión suben solos) en la app móvil exportada a web, con Playwright y
// un API SIMULADO (no toca ningún servidor real ni manda correo). Recorridos:
//   pin      Perfil → «Este teléfono» sin registrar (teléfono sin huella) → registrar con contraseña y PIN (PIN que no coincide → error; bien → listo) → el
//            apartado registrado con PIN → «Cambiar PIN».
//   huella   la OFERTA después de entrar (teléfono con huella simulada) → registrar con la huella → el apartado protegido con huella → «Quitar registro».
//   firmar   «Pendientes de enviar» con un pedido sin firmar y el teléfono registrado con PIN → «Firmar 1 pedido» → hoja del PIN (PIN incorrecto → quedan 4
//            intentos; correcto → firmado) → sube SOLO: el POST /sync/sales/orders lleva `deviceSignature` y no lleva `auth`, y la firma se VERIFICA aquí con
//            node:crypto contra la cadena canónica (lo mismo que hace el servidor).
//   rechazo  un pedido firmado que el servidor no acepta (device_key_revoked) → queda «Falta confirmar» con el mensaje y «Confirmar y enviar» / «Registrar».
// Capturas a 360 px (device-key-*.png) en dist-visual/shots (o MOVIL_SHOTS_DIR).
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8098/api/ EXPO_PUBLIC_VISUAL_BIOMETRIC=1 npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light node scripts/visual-device-key.cjs
// Lo que la web NO prueba: el almacén seguro del teléfono (aquí es localStorage), la huella real, el teclado numérico ni la tarea en segundo plano.
const http = require('http')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { Buffer } = require('buffer')
const { chromium } = require(path.join(__dirname, '..', '..', 'web-app', 'node_modules', 'playwright'))

const LANG = process.env.VISUAL_LANG === 'en' ? 'en' : 'es'
const THEME = process.env.VISUAL_THEME === 'dark' ? 'dark' : 'light'
const T = (es, en) => (LANG === 'en' ? en : es)
const ROOT = process.env.MOVIL_EXPORT_DIR || path.join(__dirname, '..', 'dist-visual')
const OUT = process.env.MOVIL_SHOTS_DIR || path.join(__dirname, '..', 'dist-visual', 'shots')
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
const PERMS = ['sales.create', 'sales.view', 'sales.offline', 'clients.read', 'inventory.view']
const CLIENT = uuid(11)
const P1 = uuid(41)
const ORDER_KEY = '7b0c0000-0000-4000-8000-000000000001'
const KEY_ID = uuid(700)

function api(st, method, url, body) {
  const u = new URL(url)
  const p = u.pathname.replace(/^\/api(\/v1)?/, '')
  const json = (b, status = 200) => ({ status, body: JSON.stringify(b) })
  st.calls.push(`${method} ${p}`)
  if (p === '/driver-app/auth/company-tokens') return json({ refreshToken: 'r2', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', userKind: 'INTERNAL', driverOnly: false, companies: [{ tenantId: 1, tenantName: 'Compañía PRUEBA', accessToken: 'a1', permissions: PERMS, isDriver: false }] })
  if (p === '/me') return json({ userId: 7, fullName: 'Vendedor PRUEBA', email: 'vendedor@ejemplo.com', preferredLang: LANG, mfaEnabled: false })
  if (p === '/legal/status') return json({ required: false, accepted: true })
  if (p === '/me/language') return json({ lang: LANG })
  if (p === '/sales-orders/submit-auth') return json({ mode: 'ALWAYS', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: false, trustedNetworkSkipsMfa: false, biometricAllowed: false, sessionAllowed: false, trustedNetworkEnabled: false, companyRequiresMfa: false })
  if (p === '/sync/sales/meta') return json({ title: 'x' }, 500)
  if (p === '/sales-orders/device-keys' && method === 'POST') {
    const b = JSON.parse(body || '{}')
    st.registers.push(b)
    if (b.password !== 'secreta-de-prueba') return json({ status: 400, title: 'Validación', errors: { password: [T('Contraseña incorrecta.', 'Incorrect password.')] } }, 400)
    return json({ publicId: KEY_ID, deviceId: b.deviceId, deviceName: b.deviceName, protection: b.protection, createdAtUtc: '2026-12-30T15:04:05Z' })
  }
  if (p === `/sales-orders/device-keys/${KEY_ID}` && method === 'DELETE') { st.revokes += 1; return { status: 204, body: '' } }
  if (p === '/sync/sales/orders' && method === 'POST') {
    const b = JSON.parse(body || '{}')
    st.pushes.push(b)
    return json({
      serverTimeUtc: new Date().toISOString(),
      results: b.orders.map((o) => {
        if (b.mode === 'SUBMIT' && o.deviceSignature && st.revoked) {
          return { clientOrderKey: o.clientOrderKey, revision: o.revision, outcome: 'NEEDS_ATTENTION', order: { publicId: uuid(900), number: 'OV-00440', status: 'DRAFT', total: 34 },
            problems: [{ code: 'device_key_revoked', message: T('La llave de este teléfono ya no vale: regístrelo otra vez o confirme el pedido con su contraseña o su huella.', "This phone's key is no longer valid: register it again or confirm the order with your password or fingerprint."), actions: ['REGISTER_DEVICE', 'CONFIRM'] }] }
        }
        if (b.mode === 'SUBMIT') return { clientOrderKey: o.clientOrderKey, revision: o.revision, outcome: 'ACCEPTED', order: { publicId: uuid(900), number: 'OV-00441', status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), total: 34 } }
        return { clientOrderKey: o.clientOrderKey, revision: o.revision, outcome: 'CHECKED', order: { publicId: uuid(900), number: 'OV-00440', status: 'DRAFT', total: 34 } }
      }),
    })
  }
  return json([])
}

async function main() {
  // las reglas y la criptografía de la app (TypeScript, cargadas tal cual) para sembrar el teléfono y verificar lo que manda
  const rules = await import('../src/utils/deviceKeyRules.ts')
  const dk = await import('../src/utils/deviceKeyCrypto.ts')
  const sales = await import('../src/utils/offlineSalesRules.ts')
  const wiz = await import('../src/utils/salesOrderRules.ts')
  const random = (n) => new Uint8Array(crypto.randomBytes(n))
  const pair = dk.generateKeyPair(random)
  const pinRec = await dk.hashPin('4821', random)
  const NOW = Date.now()
  const storedKey = (protection) => JSON.stringify({
    v: 1, userId: 7, deviceId: 'tel-visual-1', deviceName: 'Galaxy A15', protection, createdAtUtc: new Date(NOW - 3 * 86400000).toISOString(),
    tenants: { 1: { publicId: KEY_ID, createdAtUtc: new Date(NOW - 3 * 86400000).toISOString() } }, privateKey: pair.privateKey, pin: protection === 'PIN' ? pinRec : null, pinFailed: 0,
  })
  const line = { productPublicId: P1, sku: '52800', name: T('Guantes de nitrilo', 'Nitrile gloves'), price: 8.5, priceSource: 'GENERAL', isKit: false, kitAdjustable: false, isPromotion: false, imagePublicId: null, quantity: '4', components: null }
  const draft = { wizard: { ...wiz.emptyWizard(), clientPublicId: CLIENT, clientLabel: T('1042 · Farmacia Norte', '1042 · North Pharmacy'), paymentMethod: 'COD_CASH', deliveryMode: 'PICKUP', cart: [line] }, payNote: '', paymentChangeNote: null, signature: null, allowBackorder: false, requestAuthorization: null, lastStep: 'AUTHORIZATION' }
  const pendingOrder = () => sales.markReady(sales.newLocalOrder({ key: ORDER_KEY, tenantId: 1, userId: 7, draft, now: NOW - 40 * 60000, catalogGeneratedAtUtc: null, estimatedTotal: 34 }), NOW - 40 * 60000, 'NONE')
  const signedOrder = () => {
    const o = pendingOrder()
    const signedAtUtc = new Date(NOW - 39 * 60000).toISOString()
    const canonical = rules.canonicalFromPush(sales.toPushOrder(o), { tenantId: 1, userId: 7 }, signedAtUtc)
    return { ...o, sync: { deviceSignature: { deviceId: 'tel-visual-1', signedAtUtc, signature: dk.signCanonical(canonical, pair.privateKey), revision: 1 } } }
  }

  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME === 'dark' ? 'oscuro' : 'claro'}`
  const ok = (cond, what) => notes.push(`${cond ? 'OK ' : 'MAL'} ${what}`)

  async function run(name, init, steps) {
    // `asked` = ya se le ofreció registrar hace poco (la oferta de después de entrar no sale): todos los recorridos menos el de la oferta
    const st = { calls: [], registers: [], pushes: [], revokes: 0, revoked: false, bio: null, key: null, orders: [], start: '/profile', asked: true, ...init }
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, colorScheme: THEME, timezoneId: 'America/Puerto_Rico' })
    await ctx.addInitScript(({ theme, bio, key, orders, asked }) => {
      if (sessionStorage.getItem('visual.init')) return
      sessionStorage.setItem('visual.init', '1')
      localStorage.setItem('teikem.choferes.session', JSON.stringify({ refreshToken: 'r', refreshExpiresAt: 4102444800000, user: { userId: 7, fullName: 'Vendedor PRUEBA' }, companies: [], driverOnly: false }))
      localStorage.setItem('teikem.choferes.prefs', JSON.stringify({ themeMode: theme, ...(asked ? { 'saleskey.offer.askedAt': `7:${Date.now()}` } : {}) }))
      if (bio) localStorage.setItem('teikem.visual.biometric', JSON.stringify(bio))
      else localStorage.removeItem('teikem.visual.biometric')
      if (key) localStorage.setItem('teikem.ventas.devicekey', key)
      localStorage.setItem('teikem.sales.orders', JSON.stringify(orders))
    }, { theme: THEME, bio: st.bio, key: st.key, orders: st.orders, asked: st.asked })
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
    await pg.goto(`http://localhost:${PORT}/profile`)
    if (LANG === 'en') {
      await pg.getByText('Inglés').first().click({ timeout: 15000 })
      await pg.waitForTimeout(500)
    }
    // sin recargar la página (el idioma escogido no sobrevive a una recarga en la web): se navega dentro de la app
    const go = async (to) => {
      await pg.evaluate((href) => { window.history.pushState({}, '', href); window.dispatchEvent(new PopStateEvent('popstate')) }, to)
      await pg.waitForTimeout(800)
    }
    await pg.getByText(T('Perfil', 'Profile'), { exact: true }).first().waitFor({ timeout: 15000 })
    await pg.waitForTimeout(600)
    if (st.start !== '/profile') await go(st.start)
    await pg.waitForTimeout(1500)
    const shot = async (n, full = false) => {
      await pg.waitForTimeout(700)
      const file = path.join(OUT, `device-key-${n}-${suffix}.png`)
      await pg.screenshot({ path: file, fullPage: full })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
    }
    try {
      await steps(pg, shot, st, go)
    } catch (e) {
      notes.push(`MAL ${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `device-key-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|404|403|400|500/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  const visible = (loc) => loc.locator('visible=true').first()
  const stored = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.ventas.devicekey') ?? 'null'))
  /** Que nada de la hoja se salga de los 360 px ni quede tapado: el ancho de la tarjeta y de sus botones. */
  const fits = async (pg, testId) => {
    const box = await visible(pg.getByTestId(testId)).boundingBox()
    ok(!!box && box.x >= 0 && box.x + box.width <= 360.5, `${testId}: cabe en 360 px (${box ? Math.round(box.x) + '+' + Math.round(box.width) : 'sin caja'})`)
  }

  // 1) teléfono SIN huella: «Este teléfono» sin registrar → registrar con contraseña y PIN → registrado con PIN → «Cambiar PIN»
  await run('pin', {}, async (pg, shot, st) => {
    const panel = visible(pg.getByTestId('device-panel'))
    await panel.waitFor({ timeout: 15000 })
    await panel.scrollIntoViewIfNeeded()
    ok((await visible(pg.getByTestId('device-state')).innerText()).includes(T('Sin registrar', 'Not registered')), 'pin: el apartado dice que no está registrado')
    await shot('panel-sin-registrar')
    await visible(pg.getByTestId('device-register-open')).click()
    await visible(pg.getByTestId('device-register')).waitFor({ timeout: 8000 })
    ok((await visible(pg.getByTestId('device-protection')).innerText()).includes('PIN'), 'pin: sin huella se pide un PIN de la app')
    await fits(pg, 'device-register')
    await shot('registro-pin')
    // el ojito existe en los tres campos (contraseña, PIN, repetir)
    ok((await pg.getByTestId('password-eye').locator('visible=true').count()) === 3, 'pin: tres campos con el ojito')
    await visible(pg.getByTestId('device-password')).fill('secreta-de-prueba')
    await visible(pg.getByTestId('device-pin')).fill('4821')
    await visible(pg.getByTestId('device-pin-repeat')).fill('4822')
    await visible(pg.getByTestId('device-register-confirm')).click()
    await pg.waitForTimeout(500)
    ok((await pg.getByText(T('Los dos PIN no coinciden.', 'The two PINs do not match.')).locator('visible=true').count()) === 1, 'pin: los dos PIN no coinciden → error y no se registra')
    ok(st.registers.length === 0, 'pin: no se llamó al servidor con el PIN mal')
    await pg.getByTestId('password-eye').locator('visible=true').nth(1).click()   // el ojito deja ver el PIN
    await shot('registro-pin-error')
    await visible(pg.getByTestId('device-pin-repeat')).fill('4821')
    await visible(pg.getByTestId('device-register-confirm')).click()
    await visible(pg.getByTestId('device-register-done')).waitFor({ timeout: 15000 })
    const b = st.registers[0] ?? {}
    ok(b.protection === 'PIN' && !!b.deviceId && !!b.deviceName, `pin: registro con protection PIN, deviceId y deviceName (${b.deviceName})`)
    ok(!!dk.pointFromSpki(b.publicKey ?? ''), 'pin: la llave pública es P-256 en SPKI base64 (91 bytes, punto válido)')
    const k = await stored(pg)
    ok(!!k && !JSON.stringify(k).includes('4821') && !JSON.stringify(k).includes('secreta'), 'pin: en el teléfono no queda ni el PIN ni la contraseña')
    ok(!!k && k.pin && k.pin.iterations >= 10000 && (await dk.checkPin('4821', k.pin)), 'pin: queda el derivado lento con sal y corresponde al PIN')
    ok(!!k && dk.publicKeySpki(dk.fromBase64(k.privateKey)) === b.publicKey, 'pin: la privada guardada es la de la pública registrada')
    await shot('registro-listo')
    await visible(pg.getByTestId('device-register-close')).click()
    await pg.waitForTimeout(500)
    await visible(pg.getByTestId('device-panel')).scrollIntoViewIfNeeded()
    ok((await visible(pg.getByTestId('device-panel')).innerText()).includes(T('PIN de la app', 'app PIN')), 'pin: el apartado dice «protegido con el PIN de la app»')
    await shot('panel-pin')
    await shot('perfil-completo', true)
    await visible(pg.getByTestId('device-change-pin')).click()
    await visible(pg.getByTestId('device-register')).waitFor({ timeout: 8000 })
    await shot('cambiar-pin')
    await visible(pg.getByTestId('device-password')).fill('secreta-de-prueba')
    await visible(pg.getByTestId('device-pin')).fill('135790')
    await visible(pg.getByTestId('device-pin-repeat')).fill('135790')
    await visible(pg.getByTestId('device-register-confirm')).click()
    await visible(pg.getByTestId('device-register-done')).waitFor({ timeout: 15000 })
    const k2 = await stored(pg)
    ok(st.registers.length === 2 && st.registers[1].publicKey === b.publicKey, 'pin: «Cambiar PIN» conserva la llave (las firmas pendientes siguen valiendo)')
    ok(!!k2 && (await dk.checkPin('135790', k2.pin)) && !(await dk.checkPin('4821', k2.pin)), 'pin: el PIN nuevo vale y el anterior ya no')
  })

  // 2) teléfono CON huella: la oferta después de entrar → registrar con la huella → apartado con huella → quitar registro
  await run('huella', { bio: { available: true, enabled: false, ok: true }, start: '/', asked: false }, async (pg, shot, st, go) => {
    await visible(pg.getByTestId('device-offer')).waitFor({ timeout: 15000 })
    await fits(pg, 'device-offer')
    await shot('oferta')
    await visible(pg.getByTestId('device-offer-register')).click()
    await visible(pg.getByTestId('device-register')).waitFor({ timeout: 8000 })
    ok((await pg.getByTestId('device-pin').locator('visible=true').count()) === 0, 'huella: con huella no se pide PIN')
    await shot('registro-huella')
    await visible(pg.getByTestId('device-password')).fill('mala')
    await visible(pg.getByTestId('device-register-confirm')).click()
    await pg.waitForTimeout(1200)
    ok((await pg.getByText(T('Contraseña incorrecta.', 'Incorrect password.')).locator('visible=true').count()) === 1, 'huella: contraseña mala → el mensaje del servidor')
    ok((await stored(pg)) === null, 'huella: con la contraseña mala no queda nada guardado')
    await shot('registro-huella-error')
    await visible(pg.getByTestId('device-password')).fill('secreta-de-prueba')
    await visible(pg.getByTestId('device-register-confirm')).click()
    await visible(pg.getByTestId('device-register-done')).waitFor({ timeout: 15000 })
    ok(st.registers.at(-1).protection === 'BIOMETRIC', 'huella: registro con protection BIOMETRIC')
    const sim = await pg.evaluate(() => JSON.parse(localStorage.getItem('teikem.visual.biometric') ?? '{}'))
    ok((sim.prompts ?? 0) >= 1, 'huella: se pidió la huella del teléfono para registrar')
    await visible(pg.getByTestId('device-register-close')).click()
    await go('/profile')
    await visible(pg.getByTestId('device-panel')).waitFor({ timeout: 15000 })
    await visible(pg.getByTestId('device-panel')).scrollIntoViewIfNeeded()
    await shot('panel-huella')
    ok((await pg.getByTestId('device-change-pin').locator('visible=true').count()) === 0, 'huella: sin «Cambiar PIN»')
    ok((await pg.getByTestId('device-offer').locator('visible=true').count()) === 0, 'huella: registrado ya no se ofrece')
    await visible(pg.getByTestId('device-remove')).click()
    await visible(pg.getByTestId('device-remove-confirm')).waitFor({ timeout: 5000 })
    await visible(pg.getByTestId('device-panel')).scrollIntoViewIfNeeded()
    await shot('quitar-confirmar')
    await visible(pg.getByTestId('device-remove-yes')).click()
    await pg.waitForTimeout(1200)
    ok(st.revokes === 1 && (await stored(pg)) === null, 'huella: «Quitar registro» revoca en el servidor y borra la llave del teléfono')
    await shot('panel-quitado')
  })

  // 3) «Pendientes de enviar»: firmar con el PIN y que suba SOLO
  await run('firmar', { key: storedKey('PIN'), orders: [pendingOrder()], start: '/SalesPending' }, async (pg, shot, st) => {
    await visible(pg.getByTestId('sync-sign')).waitFor({ timeout: 15000 })
    // al entrar, la sincronización automática lo subió en CHECK (borrador): todavía sin firma
    await pg.waitForTimeout(1500)
    ok(st.pushes.every((b) => b.mode === 'CHECK'), 'firmar: sin firma, la subida automática es solo CHECK (como antes)')
    await shot('pendientes-sin-firmar', true)
    await visible(pg.getByTestId('sync-sign')).click()
    await visible(pg.getByTestId('device-pin-sheet')).waitFor({ timeout: 8000 })
    await fits(pg, 'device-pin-sheet')
    await shot('pin-firmar')
    await visible(pg.getByTestId('device-pin-entry')).fill('1111')
    await visible(pg.getByTestId('device-pin-confirm')).click()
    await visible(pg.getByText(T('PIN incorrecto. Te quedan 4 intento(s).', 'Wrong PIN. You have 4 attempt(s) left.'))).waitFor({ timeout: 15000 })
    ok(((await stored(pg)) ?? {}).pinFailed === 1, 'firmar: el contador de intentos queda guardado (1)')
    await shot('pin-incorrecto')
    await visible(pg.getByTestId('device-pin-entry')).fill('4821')
    await visible(pg.getByTestId('device-pin-confirm')).click()
    await visible(pg.getByTestId('device-pin-sheet')).waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
    for (let i = 0; i < 40 && !st.pushes.some((b) => b.mode === 'SUBMIT'); i++) await pg.waitForTimeout(250)
    ok(((await stored(pg)) ?? {}).pinFailed === 0, 'firmar: con el PIN correcto el contador vuelve a 0')
    await pg.waitForTimeout(1500)
    const submit = st.pushes.find((b) => b.mode === 'SUBMIT')
    ok(!!submit && submit.auth === undefined, 'firmar: sube SOLO en SUBMIT y sin `auth`')
    const o = submit?.orders?.[0] ?? {}
    const s = o.deviceSignature ?? {}
    ok(s.deviceId === 'tel-visual-1' && rules.isSignedAt(s.signedAtUtc), `firmar: deviceSignature con deviceId y signedAtUtc (${s.signedAtUtc})`)
    const canonical = rules.canonicalFromPush(o, { tenantId: 1, userId: 7 }, s.signedAtUtc ?? '')
    const pub = crypto.createPublicKey({ key: Buffer.from(pair.publicKey, 'base64'), format: 'der', type: 'spki' })
    const good = !!canonical && crypto.createVerify('SHA256').update(canonical, 'utf8').verify({ key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s.signature ?? '', 'base64'))
    ok(good, 'firmar: la firma que mandó la app se VERIFICA con node:crypto sobre la cadena canónica (P-256 + SHA-256, P1363)')
    ok((canonical ?? '').includes(`line:${P1}:4.000:0.000`) && (canonical ?? '').startsWith('TEIKEM-SALES-ORDER-V1\ntenant:1\nuser:7\norder:' + ORDER_KEY), 'firmar: la cadena lleva la compañía, la persona, la clave y la línea con tres decimales')
    await visible(pg.getByTestId(`pending-state-${ORDER_KEY}`)).waitFor({ timeout: 8000 })
    ok((await visible(pg.getByTestId(`pending-state-${ORDER_KEY}`)).innerText()).includes('OV-00441'), 'firmar: el pedido queda «Enviada · OV-00441»')
    const notices = await pg.evaluate(() => (globalThis.__teikemLocalNotices ?? []).map((n) => n.kind))
    notes.push(`firmar: avisos locales anotados: ${JSON.stringify(notices)} (mirando «Pendientes» no se avisa «enviado»)`)
    await shot('pendientes-enviado', true)
  })

  // 4) firma que el servidor no acepta (llave revocada): mensaje y acciones
  await run('rechazo', { key: storedKey('PIN'), orders: [signedOrder()], revoked: true, start: '/SalesPending' }, async (pg, shot, st) => {
    await visible(pg.getByTestId(`pending-row-${ORDER_KEY}`)).waitFor({ timeout: 15000 })
    await pg.waitForTimeout(2500)
    const submit = st.pushes.find((b) => b.mode === 'SUBMIT')
    ok(!!submit && !!submit.orders[0].deviceSignature && submit.auth === undefined, 'rechazo: el pedido firmado salió solo con su firma')
    ok((await visible(pg.getByTestId(`pending-row-${ORDER_KEY}`)).innerText()).includes(T('ya no vale', 'no longer valid')), 'rechazo: la tarjeta muestra el mensaje del servidor')
    ok(((await stored(pg)) ?? { tenants: { 1: 1 } }).tenants[1] === undefined, 'rechazo: el teléfono deja de firmar en esa compañía (hay que registrarlo otra vez)')
    await shot('rechazo-lista', true)
    const n = st.pushes.length
    await visible(pg.getByTestId(`pending-row-${ORDER_KEY}`)).click()
    await visible(pg.getByTestId('action-CONFIRM')).waitFor({ timeout: 8000 })
    ok((await pg.getByTestId('action-REGISTER_DEVICE').locator('visible=true').count()) === 1, 'rechazo: se ofrece «Registrar este teléfono»')
    await shot('rechazo-hoja', true)
    await visible(pg.getByTestId('action-CONFIRM')).click()
    await visible(pg.getByLabel(T('Contraseña', 'Password'), { exact: true })).waitFor({ timeout: 8000 })
    await shot('rechazo-confirmar')
    await visible(pg.getByLabel(T('Contraseña', 'Password'), { exact: true })).fill('secreta-de-prueba')
    await pg.getByRole('button', { name: T('Enviar', 'Send'), exact: true }).last().click()
    await pg.waitForTimeout(2500)
    const last = st.pushes.at(-1) ?? {}
    ok(st.pushes.length > n && last.mode === 'SUBMIT' && last.auth?.authMethod === 'PASSWORD' && last.orders[0].deviceSignature === undefined, 'rechazo: se reenvía SIN firma y con la contraseña (como hoy)')
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
  if (notes.some((n) => n.startsWith('MAL') || n.includes('SCROLL HORIZONTAL') || n.includes('ERRORES'))) process.exitCode = 1
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
