// Verificación VISUAL del Lote 260 en la app móvil exportada a web (la forma de pago del pedido no puede ser más flexible que la del perfil del cliente): vendedor sin
// sales.payment.loosen con la lista corta (y con una sola forma, de solo lectura), supervisor con todas, «Más flexible» y el «Motivo» obligatorio, el 403 del
// servidor tal cual y el chip «Forma de pago más flexible» en «Mis pedidos» y en el detalle con el motivo. Con Playwright y un API SIMULADO (api() de este archivo):
// no toca ningún servidor real ni manda correo. Sirve el export y guarda capturas a 360 px en ../docs/manual/frontend/img/l260-app-*.png.
// Uso: EXPO_PUBLIC_BASE_URL=http://localhost:8097/api/ npm run export:visual && VISUAL_LANG=es VISUAL_THEME=light npm run visual:paymentoptions   (es|en, light|dark)
// Lo que la web NO prueba: el teclado del teléfono sobre el motivo, la huella y el aspecto en un teléfono real; eso se prueba en el aparato.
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
const SUP_PERMS = [...BASE_PERMS, 'sales.payment.loosen']
const WAREHOUSE = { publicId: uuid(21), code: 'PR1', name: 'Bayamón', isMain: true }
const CLIENTS = [
  { publicId: uuid(11), code: '1042', name: T('Farmacia Norte', 'North Pharmacy'), status: 'ACTIVE', paymentTerm: 'NET30' },
  { publicId: uuid(12), code: '1077', name: T('Farmacia del Pueblo', 'Town Pharmacy'), status: 'ACTIVE', paymentTerm: 'CASH' },
]
const ORDER_ID = uuid(300)
const LOOSE_ID = uuid(301)
const NOTE = T('Cliente de 12 años; pidió 45 días por la temporada.', 'Client for 12 years; asked for 45 days for the season.')

const opt = (method, term, methodLabel, termLabel, flags = {}) => ({ method, methodLabel, term, termLabel, isPrefill: false, isLooser: false, ...flags })
const credit = T('Crédito', 'Credit')
const days = (n) => T(`${n} días`, `${n} days`)
/** Las formas del catálogo del pedido (de más estricta a más flexible) para el cliente escogido. */
function paymentOptions(c) {
  if (c.paymentTerm === 'CASH') {
    const only = [opt('COD_CASH', null, T('Contra entrega (efectivo)', 'COD (cash)'), null, { isPrefill: true })]
    return { clientPaymentTerm: 'CASH', clientPaymentTermLabel: T('Efectivo', 'Cash'), allowedPaymentOptions: only, paymentOptions: [...only, opt('CREDIT', 'NET30', credit, days(30), { isLooser: true })] }
  }
  const all = [
    opt('COD_CHECK', null, T('Contra entrega (cheque)', 'COD (check)'), null),
    opt('COD_CASH', null, T('Contra entrega (efectivo)', 'COD (cash)'), null),
    opt('COD_ACH', null, T('Contra entrega (ACH)', 'COD (ACH)'), null),
    opt('CREDIT', 'NET15', credit, days(15)),
    opt('CREDIT', 'NET30', credit, days(30), { isPrefill: true }),
    opt('CREDIT', 'NET45', credit, days(45), { isLooser: true }),
    opt('CREDIT', 'NET60', credit, days(60), { isLooser: true }),
    opt('CREDIT', 'PK_BY_REP', credit, T('Cobra el representante', 'Collected by the rep'), { isLooser: true }),
    opt('CONSIGNMENT', null, T('Consignación', 'Consignment'), null, { isLooser: true }),
  ]
  return { clientPaymentTerm: 'NET30', clientPaymentTermLabel: 'Net 30', allowedPaymentOptions: all.filter((o) => !o.isLooser), paymentOptions: all }
}

const looserCodes = ['NET45', 'NET60', 'PK_BY_REP']
function isLooser(c, method, term) {
  if (c.paymentTerm === 'CASH') return method === 'CREDIT' || method === 'CONSIGNMENT'
  return (method === 'CREDIT' && looserCodes.includes(term)) || method === 'CONSIGNMENT'
}

function draft(st) {
  const d = st.draft
  const c = CLIENTS.find((x) => x.publicId === d.clientPublicId) ?? CLIENTS[0]
  return {
    publicId: ORDER_ID, number: 'OV-00431', status: 'DRAFT', statusLabel: T('Borrador', 'Draft'), clientPublicId: c.publicId, clientName: c.name, warehousePublicId: WAREHOUSE.publicId,
    consigneePublicId: null, requiredDate: null, notes: '', subtotal: 0, taxAmount: 0, total: 0, hasBackorder: false, createdAtUtc: '2026-12-09T13:00:00Z', lines: [],
    terms: { isUrgent: false, deliveryMode: 'DELIVERY', deliveryModeSet: false, paymentMethod: d.paymentMethod || null, paymentTerm: d.paymentTerm || null, paymentChanged: !!d.paymentChangeNote,
      paymentLoosened: !!d.paymentChangeNote, paymentChangeNote: d.paymentChangeNote || null, shippingCharge: 0, shippingTaxAmount: 0, isConsignment: false, authorizedByName: null,
      signatureFilePublicId: null, awaitingClientApproval: false, clientIsProspect: false, clientRequiresSignature: false },
  }
}

const LIST = () => [
  { publicId: LOOSE_ID, number: 'OV-00428', status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), clientName: CLIENTS[0].name, requestedDate: '2026-12-09', total: 1840.5, lineCount: 4, requestedByName: 'Ana Rivera', createdAtUtc: '2026-12-09T12:00:00Z', deliveryMode: 'DELIVERY', paymentChanged: true, paymentLoosened: true },
  { publicId: uuid(302), number: 'OV-00425', status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), clientName: CLIENTS[1].name, requestedDate: '2026-12-08', total: 312.0, lineCount: 2, requestedByName: 'Ana Rivera', createdAtUtc: '2026-12-08T12:00:00Z', deliveryMode: 'PICKUP', paymentLoosened: false },
]
const LOOSE_ORDER = () => ({
  publicId: LOOSE_ID, number: 'OV-00428', status: 'REQUESTED', statusLabel: T('Solicitada', 'Requested'), clientPublicId: CLIENTS[0].publicId, clientName: CLIENTS[0].name, warehousePublicId: WAREHOUSE.publicId,
  consigneePublicId: uuid(51), consigneeName: T('Farmacia Norte (física)', 'North Pharmacy (physical)'), requiredDate: null, notes: '', subtotal: 1650.9, taxAmount: 189.6, total: 1840.5, hasBackorder: false, createdAtUtc: '2026-12-09T12:00:00Z',
  lines: [{ id: 1, lineNo: 1, productPublicId: uuid(41), sku: '52800', productName: T('Guantes de nitrilo', 'Nitrile gloves'), qtyOrdered: 120, qtyBackordered: 0, unitPrice: 6.25, lineSubtotal: 750, isKit: false },
    { id: 2, lineNo: 2, productPublicId: uuid(42), sku: '070120', productName: T('Caja de mascarillas', 'Mask box'), qtyOrdered: 60, qtyBackordered: 0, unitPrice: 15.0149, lineSubtotal: 900.9, isKit: false }],
  terms: { isUrgent: false, deliveryMode: 'DELIVERY', deliveryModeSet: true, paymentMethod: 'CREDIT', paymentMethodLabel: credit, paymentTerm: 'NET45', paymentTermLabel: days(45), paymentChanged: true,
    paymentLoosened: true, paymentChangeNote: NOTE, shippingCharge: 0, shippingTaxAmount: 0, isConsignment: false, authorizedByName: null, awaitingClientApproval: false, clientIsProspect: false, clientRequiresSignature: false },
})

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
  if (m) return json({ title: 'No existe.' }, 404)
  m = p.match(/^\/clients\/([^/]+)$/)
  if (m) { const c = CLIENTS.find((x) => x.publicId === m[1]) ?? CLIENTS[0]; return json({ ...c, physicalAddress: { publicId: uuid(51), line1: 'Calle 1', city: 'Bayamón', postalCode: '00961', isActive: true }, requireOrderSignature: false }) }
  if (p === '/catalogs/SalesPaymentMethod') return json([{ code: 'COD_CASH', label: T('Contra entrega (efectivo)', 'COD (cash)'), sortOrder: 1 }, { code: 'CREDIT', label: credit, sortOrder: 2 }])
  if (p === '/catalogs/PaymentTerm') return json([{ code: 'NET30', label: 'Net 30', sortOrder: 1 }])
  if (p === '/sales-orders/stock') return json({ warehouses: [WAREHOUSE], products: [], kits: [] })
  if (p === '/sales-orders/catalog') {
    const c = CLIENTS.find((x) => x.publicId === u.searchParams.get('clientPublicId')) ?? CLIENTS[0]
    return json({ clientPublicId: c.publicId, date: '2026-12-09', brands: [], photosEnabled: false, ...paymentOptions(c), canLoosenPayment: st.canLoosen })
  }
  if (p === '/sales-orders' && method === 'GET') return json({ items: LIST(), total: 2 })
  if (p === `/sales-orders/${LOOSE_ID}` && method === 'GET') return json(LOOSE_ORDER())
  if ((p === '/sales-orders' && method === 'POST') || (p === `/sales-orders/${ORDER_ID}` && method === 'PATCH')) {
    const b = JSON.parse(body || '{}')
    st.saves.push(b)
    const c = CLIENTS.find((x) => x.publicId === (b.clientPublicId ?? st.draft.clientPublicId)) ?? CLIENTS[0]
    const same = st.draft.paymentMethod === (b.paymentMethod ?? '') && (st.draft.paymentTerm ?? '') === (b.paymentTerm ?? '')
    if (!same && isLooser(c, b.paymentMethod, b.paymentTerm)) {
      if (!st.serverCanLoosen) {
        const label = `${credit} · ${days(b.paymentTerm?.replace('NET', '') ?? '')}`
        return json({ type: 'https://teikem.app/errors/forbidden', status: 403, code: 'forbidden', title: T("Falta el permiso 'sales.payment.loosen'.", "Missing permission 'sales.payment.loosen'."),
          errors: { paymentMethod: [T(`La forma de pago ${label} es más flexible que la del cliente (Net 30): solo quien tiene el permiso 'sales.payment.loosen' puede escogerla, con un motivo.`,
            `The payment method ${label} is more flexible than the client's (Net 30): only someone with the 'sales.payment.loosen' permission can choose it, with a reason.`)] } }, 403)
      }
      if (!(b.paymentChangeNote ?? '').trim()) return json({ status: 400, title: 'One or more validation errors occurred.', errors: { paymentChangeNote: [T('Indique el motivo de la forma de pago más flexible que la del cliente.', "Enter the reason for the payment method that is more flexible than the client's.")] } }, 400)
    }
    st.draft = { clientPublicId: c.publicId, paymentMethod: b.paymentMethod ?? '', paymentTerm: b.paymentTerm ?? '', paymentChangeNote: same ? st.draft.paymentChangeNote : isLooser(c, b.paymentMethod, b.paymentTerm) ? b.paymentChangeNote : null }
    return json(draft(st))
  }
  if (p === `/sales-orders/${ORDER_ID}` && method === 'GET') return json(draft(st))
  return json([])
}

async function main() {
  await new Promise((r) => server.listen(PORT, r))
  const browser = await chromium.launch()
  const notes = []
  const suffix = `${LANG}-${THEME}`

  async function run(name, init, steps) {
    const st = { perms: BASE_PERMS, canLoosen: false, serverCanLoosen: false, calls: [], saves: [], draft: { clientPublicId: null, paymentMethod: '', paymentTerm: '', paymentChangeNote: null }, ...init }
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
      const res = api(st, req.method(), req.url(), req.postData())
      return r.fulfill({ status: res.status, headers: { ...h, 'content-type': 'application/json' }, body: res.body })
    })
    // se entra por «Pedidos» navegando dentro de la app (en la web el idioma no se guarda: se cambia en Perfil y se navega sin recargar)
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
      const file = path.join(OUT, `l260-app-${n}-${suffix}.png`)
      await pg.screenshot({ path: file })
      const w = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
      notes.push(`${path.basename(file)}: ${w.sw > w.cw ? `SCROLL HORIZONTAL ${w.sw}>${w.cw}` : `sin scroll horizontal (${w.sw}/${w.cw})`}`)
    }
    try {
      await steps(pg, shot, st)
    } catch (e) {
      notes.push(`${name} FALLO: ${String(e.message).split('\n')[0]}`)
      await pg.screenshot({ path: path.join(OUT, `l260-app-${name}-FALLO-${suffix}.png`) })
    }
    const real = errors.filter((e) => !/favicon|ERR_NAME|404|403|400/.test(e))
    notes.push(`${name}: ${real.length ? 'ERRORES ' + real.slice(0, 3).join(' | ') : 'sin errores de consola'}`)
    await ctx.close()
  }

  const visible = (loc) => loc.locator('visible=true').first()
  const pickClient = async (pg, c) => {
    await pg.getByTestId('sales-new').click()
    await pg.getByLabel(T('Buscar cliente', 'Search client')).first().fill(c.code)
    await visible(pg.getByText(c.name, { exact: true })).click({ timeout: 8000 })
  }
  /** Lleva la sección de la forma de pago a la vista (arriba de la pantalla). */
  const showPayment = async (pg, testId) => {
    const el = visible(pg.getByTestId(testId))
    await el.waitFor({ timeout: 8000 })
    await el.evaluate((node) => node.scrollIntoView({ block: 'start' }))
    await pg.waitForTimeout(300)
  }
  const optionIds = (pg) => pg.evaluate(() => [...document.querySelectorAll('[data-testid^="payment-option-"]')].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.getAttribute('data-testid').replace('payment-option-', '')))

  // 1) Vendedor sin el permiso: solo la lista corta (de contra entrega a crédito 30 días), con la del cliente escogida; «Siguiente» sin motivo
  await run('vendedor', {}, async (pg, shot, st) => {
    await pickClient(pg, CLIENTS[0])
    await showPayment(pg, 'payment-options-short')
    const ids = await optionIds(pg)
    notes.push(`vendedor: opciones ${JSON.stringify(ids)} ${ids.length === 5 && !ids.includes('CREDIT|NET45') ? 'OK lista corta' : 'MAL'}`)
    const checked = await pg.evaluate(() => [...document.querySelectorAll('[data-testid^="payment-option-"][aria-checked="true"]')].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.getAttribute('data-testid').replace('payment-option-', '')))
    notes.push(`vendedor: escogida ${JSON.stringify(checked)} ${checked.length === 1 && checked[0] === 'CREDIT|NET30' ? 'OK la del cliente' : 'MAL'}`)
    await shot('vendedor-lista-corta')
    await pg.getByTestId('sales-next').click()
    await pg.waitForTimeout(1200)
    const b = st.saves[0] ?? {}
    notes.push(`vendedor: guardado ${b.paymentMethod}/${b.paymentTerm} motivo=${'paymentChangeNote' in b ? 'MAL viajó' : 'OK no viaja'}`)
  })

  // 2) Vendedor y cliente con una sola forma posible: de solo lectura, con la explicación
  await run('fija', {}, async (pg, shot) => {
    await pickClient(pg, CLIENTS[1])
    await showPayment(pg, 'payment-options-fixed')
    await visible(pg.getByTestId('payment-fixed')).waitFor({ timeout: 5000 })
    await shot('vendedor-solo-una')
  })

  // 3) Supervisor con el permiso: todas con «Más flexible»; escoge 45 días → el motivo es obligatorio → lo escribe → viaja en paymentChangeNote; al volver, «Motivo guardado»
  await run('supervisor', { perms: SUP_PERMS, canLoosen: true, serverCanLoosen: true }, async (pg, shot, st) => {
    await pickClient(pg, CLIENTS[0])
    await showPayment(pg, 'payment-options-full')
    const ids = await optionIds(pg)
    notes.push(`supervisor: ${ids.length} opciones ${ids.length === 9 ? 'OK todas' : 'MAL'}`)
    await shot('supervisor-todas')
    await visible(pg.getByTestId('payment-option-CREDIT|NET45')).click()
    await visible(pg.getByTestId('payment-note')).waitFor({ timeout: 5000 })
    await pg.getByTestId('sales-next').click()
    await pg.waitForTimeout(500)
    notes.push(`supervisor: sin motivo → guardados ${st.saves.length} ${st.saves.length === 0 ? 'OK no se mandó' : 'MAL'}`)
    await showPayment(pg, 'payment-options-full')
    await visible(pg.getByTestId('payment-option-CREDIT|NET45')).evaluate((node) => node.scrollIntoView({ block: 'start' }))
    await shot('supervisor-motivo-falta')
    await visible(pg.getByTestId('payment-note')).fill(NOTE)
    await visible(pg.getByTestId('payment-option-CREDIT|NET45')).evaluate((node) => node.scrollIntoView({ block: 'start' }))
    await shot('supervisor-motivo')
    // vuelve a una permitida: el motivo se limpia; y de nuevo a 45 días: vacío
    await visible(pg.getByTestId('payment-option-CREDIT|NET30')).click()
    const gone = await pg.getByTestId('payment-note').locator('visible=true').count()
    await visible(pg.getByTestId('payment-option-CREDIT|NET45')).click()
    const val = await visible(pg.getByTestId('payment-note')).inputValue()
    notes.push(`supervisor: volver a 30 días quita el campo ${gone === 0 ? 'OK' : 'MAL'} y limpia el motivo ${val === '' ? 'OK' : 'MAL'}`)
    await visible(pg.getByTestId('payment-note')).fill(NOTE)
    await pg.getByTestId('sales-next').click()
    await pg.getByText(T('Paso 2 de 4', 'Step 2 of 4'), { exact: false }).first().waitFor({ timeout: 8000 })
    const b = st.saves[st.saves.length - 1] ?? {}
    notes.push(`supervisor: guardado ${b.paymentMethod}/${b.paymentTerm} motivo=${JSON.stringify(b.paymentChangeNote)} ${b.paymentChangeNote === NOTE ? 'OK' : 'MAL'}`)
    await pg.getByRole('button', { name: T('Atrás', 'Back'), exact: true }).locator('visible=true').first().click()
    await showPayment(pg, 'payment-note-kept')
    await shot('supervisor-guardada')
  })

  // 4) El catálogo dice que puede aflojar pero el servidor ya no (le quitaron el permiso): el 403 con su explicación, tal cual
  await run('prohibido', { perms: SUP_PERMS, canLoosen: true, serverCanLoosen: false }, async (pg, shot) => {
    await pickClient(pg, CLIENTS[0])
    await showPayment(pg, 'payment-options-full')
    await visible(pg.getByTestId('payment-option-CREDIT|NET60')).click()
    await visible(pg.getByTestId('payment-note')).fill(NOTE)
    await pg.getByTestId('sales-next').click()
    await visible(pg.getByText(T("Falta el permiso 'sales.payment.loosen'.", "Missing permission 'sales.payment.loosen'."), { exact: false })).waitFor({ timeout: 8000 })
    await shot('prohibido')
  })

  // 5) «Mis pedidos»: el chip «Forma de pago más flexible»; el detalle con el chip y el motivo
  await run('lista', {}, async (pg, shot) => {
    await visible(pg.getByTestId('loosened-chip-OV-00428')).waitFor({ timeout: 8000 })
    const other = await pg.getByTestId('loosened-chip-OV-00425').count()
    notes.push(`lista: chip solo en la aflojada ${other === 0 ? 'OK' : 'MAL'}`)
    await visible(pg.getByTestId('sales-row-OV-00428')).evaluate((node) => node.scrollIntoView({ block: 'start' }))
    await shot('lista')
    const rowH = await pg.evaluate(() => [...document.querySelectorAll('[data-testid^="sales-row-"]')].map((e) => `${e.getAttribute('data-testid').replace('sales-row-', '')}=${Math.round(e.getBoundingClientRect().height)}px`).join(' '))
    notes.push(`alto de renglones: ${rowH}`)
    await visible(pg.getByTestId('sales-row-OV-00428')).click()
    await visible(pg.getByTestId('loosened-note')).waitFor({ timeout: 8000 })
    await shot('detalle')
  })

  await browser.close()
  server.close()
  console.log(notes.join('\n'))
}

main().catch((e) => { console.error(e); process.exit(1) })
