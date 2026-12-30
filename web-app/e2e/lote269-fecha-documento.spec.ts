// Lote 269 (pantallas) — fecha del DOCUMENTO en el recibo y en la orden de compra, contra el API real de pruebas (SIN correo: Brevo__ApiKey vacía,
// Auth__Onboarding__Enabled=false). Siembra por API un almacén propio (recepción S-01), un producto, un proveedor, órdenes de compra (una enviada y marcada
// «en QuickBooks», con la edición en Enviada permitida mientras dura el recorrido) y deja la compañía con «Días hacia atrás para registrar recibos» = 3; crea un rol que recibe SIN `warehouse.receive_backdate` y su usuario.
//  1) Orden de compra: el alta trae «Fecha de la orden» = hoy y rechaza una futura con el mensaje exacto; en la ficha se cambia la fecha y se usa
//     «Quitar fecha esperada» (PATCH con orderDate y clearExpectedDate); la orden marcada «en QuickBooks» muestra el 409 del servidor tal cual.
//  2) Recibo (administrador, con el permiso): en el encabezado «Fecha de recepción» = hoy por omisión; se pone AYER (PATCH receivedDate), se captura y se
//     confirma (el diálogo dice la fecha); la ficha muestra «Fecha de recepción», «Registrado el» y «Con fecha anterior»; la lista, el distintivo.
//  3) Kárdex: el movimiento sale con la fecha EFECTIVA (ayer) y la columna «Registrado» con hoy; vistas guardadas RECEIPT / INVENTORY_TRANSACTION corren.
//  4) Ajustes → Operación: «Recibos con fecha anterior» (fuera de rango no se envía).
//  5) Quien recibe sin el permiso: una fecha antes del límite da el mensaje exacto del servidor (422) en pantalla y no se manda; el API dice lo mismo.
// Mide: sin scroll horizontal de página (también a 360 px). Escritorio en tema claro, móvil (360 px) en tema oscuro.
// Capturas en docs/manual/frontend/img/l269-web-*.png (con MANUAL_LANG=en MANUAL_IMG_DIR=…/en/frontend/img/, en inglés).
// Correr: API_URL=http://localhost:5279 npx playwright test lote269-fecha-documento --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { manualLang, manualTarget } from './manualLang'
import { API_URL, IMG_DIR, LETTERS, apiHeaders, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(300_000)
test.describe.configure({ mode: 'serial' })

type Json = Record<string, unknown>
type H = Record<string, string>
const mdy = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`
const LIMIT_MSG = (days: number, from: string) =>
  `La compañía permite registrar recibos de hasta ${days} días atrás (desde el ${from}). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite».`

interface Seed {
  sfx: string
  headers: H
  sku: string
  productId: string
  po: string
  poNumber: string
  poQb: string
  receipt: string
  receiptNumber: string
  receipt2: string
  receiver: { email: string; password: string }
  /** El día anterior con que se recibe: ayer o, si una contabilización de compras viva lo cubre, el más cercano que quede libre. */
  pastDay: string
}
let S: Seed

/**
 * El día anterior más cercano (desde ayer) que no cae en ninguna contabilización de compras viva: el servidor no deja fechar un recibo dentro de una corrida (422), y en
 * el CI el humo de contabilidad, que corre antes, deja una EXPORTADA que cubre ayer. El administrador tiene el permiso de pasar el límite de la compañía.
 */
async function freePastDay(request: APIRequestContext, headers: H): Promise<string> {
  const runs = await ok<{ items: { statusCode: string; periodStart: string; periodEnd: string }[] }>(request.get(`${API_URL}/api/v1/purchase-accounting?take=200`, { headers }), 'contabilizaciones de compras')
  const live = runs.items.filter((r) => r.statusCode !== 'CANCELLED')
  for (let back = 1; back <= 300; back++) {
    const day = tenantDay(-back)
    if (!live.some((r) => r.periodStart.slice(0, 10) <= day && day <= r.periodEnd.slice(0, 10))) return day
  }
  throw new Error('no queda un día anterior sin contabilizar')
}

async function seed(request: APIRequestContext, tag: string): Promise<Seed> {
  const sfx = `${LETTERS}${tag}${Math.floor(Math.random() * 90 + 10)}`
  const headers = await apiHeaders(request)
  const post = <T>(path: string, data: Json, what: string, h: H = headers) => ok<T>(request.post(`${API_URL}${path}`, { headers: h, data }), what)
  await ok(request.put(`${API_URL}/api/v1/tenant/settings`, { headers, data: { receiptBackdateDays: 3 } }), 'días hacia atrás = 3')
  const w = await post<{ warehouse: { publicId: string } }>('/api/v1/warehouses', { code: `W269${sfx}`, name: `Fecha L269 ${sfx}` }, 'almacén')
  const wid = w.warehouse.publicId
  const zs = await post<{ id: number }>(`/api/v1/warehouses/${wid}/zones`, { code: 'STG', name: 'Recepción', zoneType: 'STAGING' }, 'zona de recepción')
  const bs = await post<{ id: number }>(`/api/v1/warehouses/${wid}/bins`, { zoneId: zs.id, code: 'S-01' }, 'posición de recepción')
  const sku = `FD269${sfx}`
  const p = await post<{ product: { publicId: string } }>('/api/v1/products', { sku, name: `Guantes L269 ${sfx}`, purchaseCost: 2 }, 'producto')
  const sup = await post<{ id: number }>('/api/v1/suppliers', { name: `Proveedor L269 ${sfx}` }, 'proveedor')
  const mkPo = (expectedDate: string | null) =>
    post<{ publicId: string; number: string }>('/api/v1/purchase-orders', { supplierId: sup.id, warehousePublicId: wid, orderDate: tenantDay(-2), expectedDate, lines: [{ productPublicId: p.product.publicId, qtyOrdered: 10, unitCost: 2 }] }, 'orden de compra')
  const po = await mkPo(tenantDay(5))
  // la marcada «en QuickBooks»: solo se marcan las enviadas, así que la edición en Enviada se permite mientras dura el recorrido (se devuelve al final)
  const poQb = await mkPo(null)
  await post(`/api/v1/purchase-orders/${poQb.publicId}/send`, {}, 'enviar la orden de QuickBooks')
  await post('/api/v1/purchase-orders/quickbooks/mark', { purchaseOrderIds: [poQb.publicId] }, 'marcar en QuickBooks')
  await ok(request.put(`${API_URL}/api/v1/status/capabilities/PURCHASE_ORDER?statusDomain=PurchaseOrderStatus`, { headers, data: [{ statusCode: 'SENT', capability: 'EDIT_PURCHASE_ORDER', isAllowed: true }] }), 'editar en Enviada')
  // la orden del recibo: otra, enviada (la de la ficha queda en borrador para editar su fecha)
  const poRc = await mkPo(null)
  await post(`/api/v1/purchase-orders/${poRc.publicId}/send`, {}, 'enviar la orden')
  const rc = await post<{ header: { publicId: string; number: string } }>('/api/v1/receipts', { purchaseOrderPublicId: poRc.publicId, stagingBinId: bs.id }, 'recibo de la orden')
  const rc2 = await post<{ header: { publicId: string } }>('/api/v1/receipts', { warehousePublicId: wid, type: 'BLIND', stagingBinId: bs.id }, 'recibo ciego')
  // quien recibe sin el permiso de fecha anterior
  const role = `Recibe269${sfx}`
  await post('/api/v1/roles', { name: role, permissions: ['inventory.view', 'warehouse.receive'] }, 'rol que recibe')
  const receiver = { email: `recibe.${sfx.toLowerCase()}@teikem.local`, password: `Recibe_${sfx}_2026!x` }
  await post('/api/v1/users', { email: receiver.email, fullName: `Rosa Recibe ${sfx}`, password: receiver.password, roles: [role] }, 'usuario que recibe')
  return { sfx, headers, sku, productId: p.product.publicId, po: po.publicId, poNumber: po.number, poQb: poQb.publicId, receipt: rc.header.publicId, receiptNumber: rc.header.number, receipt2: rc2.header.publicId, receiver, pastDay: await freePastDay(request, headers) }
}

test.beforeAll(async ({ request }, testInfo) => {
  S = await seed(request, testInfo.project.name.startsWith('movil') ? 'M' : 'D')
})

test.afterAll(async ({ request }) => {
  // la compañía vuelve al valor por omisión (7) para los demás recorridos
  const headers = await apiHeaders(request)
  await request.put(`${API_URL}/api/v1/tenant/settings`, { headers, data: { receiptBackdateDays: 7 } })
  await request.put(`${API_URL}/api/v1/status/capabilities/PURCHASE_ORDER?statusDomain=PurchaseOrderStatus`, { headers, data: [{ statusCode: 'SENT', capability: 'EDIT_PURCHASE_ORDER', isAllowed: false }] })
})

async function noHScroll(page: Page, what: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, `scroll horizontal de la página: ${what}`).toBeLessThanOrEqual(1)
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((th) => localStorage.setItem('teikem.theme', th), theme)
  await page.reload()
}

async function loginAs(page: Page, who: { email: string; password: string }) {
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(who.email)
  await page.getByLabel('Contraseña', { exact: true }).fill(who.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
  if (new URL(page.url()).pathname === '/select-tenant') {
    const def = page.locator('.tenant-list button', { hasText: 'Predeterminada' })
    await ((await def.count()) > 0 ? def.first() : page.locator('.tenant-list button').first()).click()
  }
  await page.waitForURL((url) => url.pathname !== '/select-tenant' && url.pathname !== '/login')
}

/** Captura de documentación (escritorio y móvil, con su sufijo); con MANUAL_LANG=en sale en inglés. */
async function capture(page: Page, name: string, target?: Locator) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.locator('.kemi-fab').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')))
  const size = page.viewportSize()!
  const tall = target ? await target.evaluate((n) => Math.max(n.scrollHeight, n.getBoundingClientRect().height)) : 0
  if (tall + 160 > size.height) {
    await page.setViewportSize({ width: size.width, height: Math.min(Math.ceil(tall) + 240, 4000) })
    await page.waitForTimeout(250)
  }
  const el = await manualTarget(target ?? page)
  await manualLang(page, 'en', `${IMG_DIR}${name}.png`)
  await el.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide', ...('goto' in el ? { fullPage: true } : {}) })
  await manualLang(page, 'es')
  if (page.viewportSize()!.height !== size.height) await page.setViewportSize(size)
  await page.locator('.kemi-fab').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = '')))
}

/** Rellena un campo de fecha del kit (acepta el ISO pegado) y sale del campo. */
async function fillDate(field: Locator, iso: string) {
  await field.fill(iso)
  await field.press('Tab')
}

test('Orden de compra: fecha de la orden (hoy por omisión, sin futuras), quitar fecha esperada y el 409 de QuickBooks', async ({ page, isMobile, request }) => {
  const tag = isMobile ? '-movil' : ''
  await loginAs(page, { email: process.env.TEIKEM_ADMIN_EMAIL ?? 'teikem+admin@cerevelo.com', password: process.env.TEIKEM_ADMIN_PASSWORD ?? 'Teikem_Admin_2026!' })
  await page.goto('/warehouse/purchase-orders')
  await setTheme(page, isMobile ? 'dark' : 'light')
  if (!isMobile) await page.setViewportSize({ width: 1366, height: 900 })

  // alta: hoy por omisión; una futura da el mensaje exacto del servidor y no se crea nada
  await page.getByRole('button', { name: /Nueva orden de compra/ }).first().click()
  const create = page.getByRole('dialog', { name: 'Nueva orden de compra' })
  const orderDate = create.getByLabel(/^Fecha de la orden/)
  await expect(orderDate).toHaveValue(mdy(tenantDay(0)))
  await fillDate(orderDate, tenantDay(1))
  await create.getByRole('button', { name: 'Guardar' }).click()
  await expect(create.getByText('La fecha de la orden no puede ser posterior a hoy.')).toBeVisible()
  await fillDate(orderDate, tenantDay(-1))
  await expect(create.getByText('La fecha de la orden no puede ser posterior a hoy.')).toHaveCount(0)
  // el calendario que abre el campo siguiente al salir con Tab se cierra con un clic fuera (en el título de la ventana)
  await create.getByRole('heading', { name: 'Nueva orden de compra' }).click()
  await expect(page.locator('.datepop')).toHaveCount(0)
  const over = await create.evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(over, 'el modal no se desborda').toBeLessThanOrEqual(1)
  await noHScroll(page, 'alta de la orden')
  await capture(page, `l269-web-oc-alta${tag}`, create)
  await create.getByRole('button', { name: 'Cancelar' }).click()

  // ficha: cambiar la fecha y quitar la esperada → PATCH con orderDate y clearExpectedDate
  await page.goto(`/warehouse/purchase-orders/${S.po}`)
  const od = page.getByLabel(/^Fecha de la orden/)
  await expect(od).toHaveValue(mdy(tenantDay(-2)))
  await expect(page.getByLabel(/^Fecha esperada/)).toHaveValue(mdy(tenantDay(5)))
  await fillDate(od, tenantDay(-3))
  await page.getByRole('button', { name: 'Quitar fecha esperada' }).click()
  await expect(page.getByText('La fecha esperada se quitará al guardar.')).toBeVisible()
  await noHScroll(page, 'ficha de la orden')
  await capture(page, `l269-web-oc-ficha${tag}`, page.locator('.wrap').first())
  // (el cuerpo de un fetch con openapi-fetch no se puede leer desde Playwright: se comprueba lo guardado en el servidor)
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.locator('.toast.on', { hasText: 'Cambios guardados.' })).toBeVisible({ timeout: 15_000 })
  const saved = await ok<{ orderDate: string; expectedDate: string | null }>(request.get(`${API_URL}/api/v1/purchase-orders/${S.po}`, { headers: S.headers }), 'orden guardada')
  expect(saved.orderDate).toBe(tenantDay(-3))
  expect(saved.expectedDate ?? null).toBeNull()
  await expect(page.getByLabel(/^Fecha esperada/)).toHaveValue('')

  // marcada «en QuickBooks»: aviso y el 409 tal cual en el formulario
  await page.goto(`/warehouse/purchase-orders/${S.poQb}`)
  await expect(page.getByText('La orden está marcada «en QuickBooks»: para cambiar su fecha, quítele la marca primero.')).toBeVisible()
  await fillDate(page.getByLabel(/^Fecha de la orden/), tenantDay(-4))
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.locator('.form-alert')).toContainText(/ya está marcada como en QuickBooks: su fecha ya no se cambia aquí\. Quítele la marca, cambie la fecha y vuelva a pasarla\./)
  await noHScroll(page, '409 de QuickBooks')
  await capture(page, `l269-web-oc-quickbooks${tag}`, page.locator('.wrap').first())
})

test('Recibo con fecha anterior: encabezado, confirmación, ficha y lista con «Con fecha anterior», Kárdex por fecha efectiva y Ajustes', async ({ page, isMobile, request }) => {
  const tag = isMobile ? '-movil' : ''
  await loginAs(page, { email: process.env.TEIKEM_ADMIN_EMAIL ?? 'teikem+admin@cerevelo.com', password: process.env.TEIKEM_ADMIN_PASSWORD ?? 'Teikem_Admin_2026!' })
  await page.goto(`/warehouse/receipts?receipt=${S.receipt}`)
  await setTheme(page, isMobile ? 'dark' : 'light')
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 1000 })
  await expect(page.locator('.rcp-lines')).toBeVisible({ timeout: 30_000 })
  // abierto sin fecha: «Hoy (el día en que se confirme)»
  await expect(page.locator('.rcp-meta')).toContainText('Hoy (el día en que se confirme)')

  // encabezado: hoy por omisión → la fecha anterior
  await page.getByRole('button', { name: 'Editar el encabezado del recibo' }).click()
  const modal = page.getByRole('dialog', { name: new RegExp(`Encabezado del recibo ${S.receiptNumber}`) })
  const date = modal.getByLabel(/^Fecha de recepción/)
  await expect(date).toHaveValue(mdy(tenantDay(0)))
  await expect(modal.getByText(/Tiene el permiso «Recibir con fecha anterior al límite»/)).toBeVisible()
  await fillDate(date, tenantDay(1))
  await modal.getByRole('button', { name: 'Guardar' }).click()
  await expect(modal.getByText(`La fecha de recepción no puede ser posterior a hoy (${tenantDay(0)}).`)).toBeVisible()
  await fillDate(date, S.pastDay)
  const over = await modal.evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(over, 'el modal no se desborda').toBeLessThanOrEqual(1)
  await noHScroll(page, 'encabezado con fecha')
  await capture(page, `l269-web-recibo-encabezado${tag}`, modal)
  await modal.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.locator('.toast.on', { hasText: `Encabezado del recibo ${S.receiptNumber} guardado.` })).toBeVisible({ timeout: 15_000 })
  const savedRc = await ok<{ header: { receivedDate: string | null } }>(request.get(`${API_URL}/api/v1/receipts/${S.receipt}`, { headers: S.headers }), 'recibo guardado')
  expect(savedRc.header.receivedDate).toBe(S.pastDay)
  await expect(page.locator('.rcp-meta')).toContainText(mdy(S.pastDay))

  // capturar y confirmar: el diálogo dice la fecha
  const received = page.getByRole('textbox', { name: 'Recibido de la línea 1' })
  await received.fill('10')
  await received.press('Enter')
  await expect(page.getByRole('button', { name: /Confirmar recibo/ })).toBeEnabled({ timeout: 15_000 })
  await page.getByRole('button', { name: /Confirmar recibo/ }).click()
  const confirm = page.getByRole('dialog', { name: /Confirmar recibo/ })
  await expect(confirm).toContainText(`Se registrará con fecha de recepción ${mdy(S.pastDay)}.`)
  await capture(page, `l269-web-recibo-confirmar${tag}`, confirm)
  await confirm.getByRole('button', { name: /Confirmar recibo/ }).click()
  await expect(page.locator('.toast.on', { hasText: `Recibo ${S.receiptNumber} confirmado` }).first()).toBeVisible({ timeout: 20_000 })

  // ficha: fecha del documento, «Registrado el» y «Con fecha anterior»
  const detail = page.locator('.rcp-detail')
  await expect(detail.getByText('Con fecha anterior')).toBeVisible()
  await expect(detail.locator('.rcp-meta')).toContainText('Fecha de recepción')
  await expect(detail.locator('.rcp-meta')).toContainText(mdy(S.pastDay))
  await expect(detail.locator('.rcp-meta')).toContainText('Registrado el')
  await expect(detail.locator('.rcp-meta')).toContainText(mdy(tenantDay(0)))
  // lista: «Recibido {fecha anterior}» y el distintivo
  const row = page.locator('.unrow', { hasText: S.receiptNumber })
  await expect(row).toContainText(`Recibido ${mdy(S.pastDay)}`)
  await expect(row.getByText('Con fecha anterior')).toBeVisible()
  await noHScroll(page, 'ficha confirmada')
  await capture(page, `l269-web-recibo-ficha${tag}`, isMobile ? detail : page.locator('.rcp-cols'))

  // Kárdex: fecha efectiva (la anterior) y «Registrado» (hoy)
  await page.goto(`/warehouse/kardex?product=${S.productId}`)
  const kx = isMobile ? page.locator('li.dt-card').filter({ hasText: S.sku }).first() : page.locator('tbody tr').filter({ hasText: S.sku }).first()
  await expect(kx).toBeVisible({ timeout: 30_000 })
  await expect(kx).toContainText(mdy(S.pastDay))
  if (!isMobile) {
    await expect(page.getByRole('columnheader', { name: /Registrado/ })).toBeVisible()
    await expect(kx.locator('.kx-recorded')).toContainText(mdy(tenantDay(0)))
  }
  // el detalle del movimiento: «Registrado el»
  await kx.click()
  const txn = page.getByRole('dialog').first()
  await expect(txn).toContainText('Registrado el')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await noHScroll(page, 'Kárdex')
  await capture(page, `l269-web-kardex${tag}`, isMobile ? page.locator('.panel').filter({ has: kx }).first() : page.locator('.main').first())

  // vistas guardadas de las fuentes RECEIPT e INVENTORY_TRANSACTION: corren, y los campos nuevos de RECEIPT traen la fecha del documento
  const views = await ok<Array<{ id: number; name: string; baseEntityType?: string }>>(request.get(`${API_URL}/api/v1/analytics/reports`, { headers: S.headers }), 'vistas')
  for (const v of views.filter((x) => ['Kárdex de movimientos', 'Ajustes de inventario', 'Recepciones con diferencia'].includes(x.name)))
    await ok(request.post(`${API_URL}/api/v1/analytics/reports/${v.id}/run`, { headers: S.headers, data: {} }), `vista ${v.name}`)
  const preview = await ok<{ rows?: Array<Record<string, unknown>> }>(
    request.post(`${API_URL}/api/v1/analytics/reports/RECEIPT/preview`, {
      headers: S.headers,
      data: { name: `L269 ${S.sfx}`, columns: ['Number', 'ReceivedAtUtc', 'ConfirmedAtUtc', 'ReceivedDate', 'IsBackdated'], filterJson: JSON.stringify({ and: [{ field: 'Number', op: 'eq', value: S.receiptNumber }] }) },
    }),
    'vista previa RECEIPT',
  )
  const pr = JSON.stringify(preview)
  expect(pr).toContain(S.pastDay)

  // Ajustes → Operación: el control del límite (fuera de rango no se envía)
  await page.goto('/system/settings?tab=ops')
  const panel = page.locator('.panel', { hasText: 'Recibos con fecha anterior' })
  const days = panel.getByLabel('Días hacia atrás para registrar recibos')
  await expect(days).toHaveValue('3')
  await days.fill('400')
  await panel.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(panel.getByText('Los días hacia atrás para registrar recibos deben estar entre 0 y 365.')).toBeVisible()
  await noHScroll(page, 'Ajustes')
  await capture(page, `l269-web-ajustes${tag}`, panel)
  await panel.getByRole('button', { name: 'Descartar' }).click()
})

test('Quien recibe sin el permiso: una fecha antes del límite da el mensaje exacto (422) y no se manda', async ({ page, isMobile, request }) => {
  const tag = isMobile ? '-movil' : ''
  // el servidor: 422 con el mensaje exacto
  const login = await ok<{ tokens?: { accessToken?: string }; status?: string }>(request.post(`${API_URL}/api/v1/auth/login`, { data: S.receiver }), 'entrar como quien recibe')
  const h = { Authorization: `Bearer ${login.tokens?.accessToken ?? ''}`, 'Accept-Language': 'es' }
  const res = await request.patch(`${API_URL}/api/v1/receipts/${S.receipt2}`, { headers: h, data: { receivedDate: tenantDay(-5) } })
  expect(res.status()).toBe(422)
  expect(((await res.json()) as { title: string }).title).toBe(LIMIT_MSG(3, tenantDay(-3)))

  // la pantalla: el mismo mensaje bajo el campo y ninguna petición
  await loginAs(page, S.receiver)
  await page.goto(`/warehouse/receipts?receipt=${S.receipt2}`)
  await setTheme(page, isMobile ? 'dark' : 'light')
  await expect(page.locator('.rcp-detail')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Editar el encabezado del recibo' }).click()
  const modal = page.getByRole('dialog', { name: /Encabezado del recibo/ })
  await expect(modal.getByText(/Puede elegir hasta 3 días atrás/)).toBeVisible()
  let patches = 0
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && r.url().includes('/receipts/')) patches++
  })
  await fillDate(modal.getByLabel(/^Fecha de recepción/), tenantDay(-5))
  await modal.getByRole('button', { name: 'Guardar' }).click()
  await expect(modal.getByText(LIMIT_MSG(3, tenantDay(-3)))).toBeVisible()
  expect(patches).toBe(0)
  await noHScroll(page, 'límite sin permiso')
  await capture(page, `l269-web-recibo-limite${tag}`, modal)
})
