// Parte 1 — Empaques del producto en el almacén (web), casos E19–E22 de docs/empaques-y-venta-por-paquete-diseno.md, contra el API real de pruebas (SIN correo:
// Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false). El producto tiene tres empaques independientes (recibo, almacenaje, despacho) y cada pantalla usa el suyo;
// lo que se guarda son siempre unidades. Siembra por API un almacén propio, un cliente y cuatro productos:
//  E19) recibo y despacho en Caja de 12, almacenaje vacío → la calculadora del conteo solo ofrece unidades;
//  E20) almacenaje en Caja de 12 → la calculadora ofrece unidades o cajas; 2 × 3 cajas + 5 sueltas = 77 unidades guardadas;
//  E21) recibo en Tarima de 480 → en el recibo, «Por empaque»: 3 tarimas entran como 1440 unidades;
//  E22) despacho en Paquete de 6 → el aviso de salida y su despacho muestran «= 3 × Paquete de 6 + 2 sueltas»; se despachan 18 unidades (3 paquetes).
//  Además, la misma medida en las demás ventanas con la ayuda de empaque: «Agregar lo encontrado» (E20), «Repartir» del recibo (E21), «Nuevo aviso de salida» y «Cambiar la
//  cantidad» (E22), el panel Recolección y el despacho de una orden de venta (con el
//  producto de E19, que se despacha en Caja de 12; este último se salta si el módulo SALES_ORDERS está apagado en la compañía).
// Mide: sin scroll horizontal de página (también a 360 px), ventanas sin nada cortado por la derecha y alto de las filas del recibo. Escritorio en tema claro, móvil (360 px) en
// tema oscuro. Capturas en docs/manual/frontend/img/empaques-almacen-*.png (con MANUAL_LANG=en MANUAL_IMG_DIR=…/en/frontend/img/, en inglés).
// Correr: API_URL=http://localhost:5271 npx playwright test empaques-en-almacen --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { components } from '../src/kernel/api/schema'
import { manualLang, manualTarget } from './manualLang'
import { API_URL, IMG_DIR, LETTERS, apiHeaders, createClient, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(240_000)
test.describe.configure({ mode: 'serial' })

type Schemas = components['schemas']
type Json = Record<string, unknown>
const SUFFIX = `${LETTERS}${Math.floor(Math.random() * 90 + 10)}`
const sku = (n: number) => `PK${n}${SUFFIX}`
const ctx = { count: 0, receipt: '', notice: '', noticeNumber: '', warehouseId: '', clientId: '', p19: '', warehouse: `WP${SUFFIX}`, client: `Empaques ${SUFFIX}` }

test.beforeAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  const post = <T>(path: string, data: Json, what: string) => ok<T>(request.post(`${API_URL}${path}`, { headers, data }), what)
  const w = await post<{ warehouse: { publicId: string } }>('/api/v1/warehouses', { code: ctx.warehouse, name: `Empaques ${SUFFIX}` }, 'almacén')
  const wid = w.warehouse.publicId
  const zs = await post<{ id: number }>(`/api/v1/warehouses/${wid}/zones`, { code: 'STG', name: 'Recepción', zoneType: 'STAGING' }, 'zona de recepción')
  const zp = await post<{ id: number }>(`/api/v1/warehouses/${wid}/zones`, { code: 'PCK', name: 'Picking', zoneType: 'PICKING' }, 'zona de picking')
  const staging = await post<{ id: number }>(`/api/v1/warehouses/${wid}/bins`, { zoneId: zs.id, code: 'S-01' }, 'posición de recepción')
  const picking = await post<{ id: number }>(`/api/v1/warehouses/${wid}/bins`, { zoneId: zp.id, code: 'P-01' }, 'P-01')
  const client = await createClient(request, headers, ctx.client)

  const product = async (n: number, name: string, packs: Json) => {
    const p = await post<Schemas['ProductDetailDto']>('/api/v1/products', { sku: sku(n), name: `${name} ${SUFFIX}`, purchaseCost: 1, salePrice: 2, ...packs }, `producto E${n}`)
    return p.product!
  }
  const p19 = await product(19, 'Guantes', { packUom: 'BOX', packQty: 12, clearStoragePack: true, dispatchPackUom: 'BOX', dispatchPackQty: 12 })
  expect(p19.storagePackQty ?? null).toBeNull()
  expect(p19.dispatchPackQty).toBe(12)
  const p20 = await product(20, 'Vendas', { storagePackUom: 'BOX', storagePackQty: 12, clearDispatchPack: true })
  const p21 = await product(21, 'Agua', { packUom: 'PALLET', packQty: 480, clearStoragePack: true, clearDispatchPack: true })
  const p22 = await product(22, 'Jabón', { ownerClientPublicId: client.publicId, clearStoragePack: true, dispatchPackUom: 'PACK', dispatchPackQty: 6 })
  for (const [p, quantity] of [[p19, 60], [p20, 77], [p22, 20]] as const)
    await post('/api/v1/inventory/adjustments', { productPublicId: p.publicId, warehousePublicId: wid, binId: picking.id, quantity, reason: 'FOUND', notes: 'e2e empaques' }, 'existencia')

  const count = await post<Schemas['CycleCountDetailDto']>('/api/v1/cycle-counts', { warehousePublicId: wid, productPublicIds: [p19.publicId, p20.publicId] }, 'conteo')
  ctx.count = count.count!.id!
  const receipt = await post<Schemas['ReceiptDetailDto']>(
    '/api/v1/receipts',
    { warehousePublicId: wid, type: 'BLIND', receivingMode: 'PUTAWAY', stagingBinId: staging.id, lines: [{ productPublicId: p21.publicId, expectedQty: 1440, receivedQty: 0 }] },
    'recibo',
  )
  ctx.receipt = receipt.header!.publicId!
  const notice = await post<Schemas['ExitNoticeDto']>(
    '/api/v1/exit-notices',
    { warehousePublicId: wid, clientPublicId: client.publicId, reference: 'e2e', destination: 'Muelle', lines: [{ productPublicId: p22.publicId, quantity: 20 }] },
    'aviso de salida',
  )
  ctx.notice = notice.publicId!
  ctx.noticeNumber = notice.number!
  expect(notice.lines![0].qtyReserved).toBe(20)
  ctx.warehouseId = wid
  ctx.clientId = client.publicId
  ctx.p19 = p19.publicId!
})

async function noHScroll(page: Page, what: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, `scroll horizontal de la página: ${what}`).toBeLessThanOrEqual(1)
}

/** Nada visible se sale por la derecha de la ventana (o panel) ni de su cuerpo: `.pb` y `.dt-scroll` tienen su propio desplazamiento y esconderían un corte. */
async function fits(box: Locator, what: string) {
  const out = await box.evaluate((el) => {
    const bad: string[] = []
    const right = el.getBoundingClientRect().right
    for (const n of [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))]) {
      if (n.closest('.sr-only, thead, svg') || !n.checkVisibility()) continue
      const name = `${n.tagName.toLowerCase()}.${(n.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')}`
      const r = n.getBoundingClientRect()
      if (r.width > 0 && r.right > right + 1) bad.push(`${name} se sale ${Math.round(r.right - right)} px`)
      if (n.matches('.pb, .dt-scroll, table') && n.scrollWidth - n.clientWidth > 1) bad.push(`${name} desborda ${n.scrollWidth - n.clientWidth} px`)
    }
    return bad.concat(el.scrollWidth - el.clientWidth > 1 ? [`desborda ${el.scrollWidth - el.clientWidth} px`] : [])
  })
  expect(out, `nada cortado: ${what}`).toEqual([])
}

/** Las casillas de texto visibles no salen con el blanco del navegador en el tema oscuro. */
async function noWhiteInputs(box: Locator, what: string) {
  const white = await box.locator('input:visible:not([type=checkbox]):not([type=radio])').evaluateAll((els) => els.filter((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 255, 255)').map((e) => e.getAttribute('aria-label') ?? e.id))
  expect(white, `casillas blancas en oscuro: ${what}`).toEqual([])
}

async function pick(page: Page, box: Locator, text: string) {
  await box.click()
  await box.fill(text)
  await page.getByRole('option', { name: new RegExp(text) }).first().click()
}

/** Sesión y tema: claro en escritorio, oscuro en móvil. */
async function start(page: Page, isMobile: boolean, path: string) {
  await login(page)
  await page.evaluate((th) => localStorage.setItem('teikem.theme', th), isMobile ? 'dark' : 'light')
  await page.goto(path)
}

async function capture(page: Page, isMobile: boolean, name: string, target: Locator) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  mkdirSync(IMG_DIR, { recursive: true })
  const file = `${IMG_DIR}empaques-almacen-${name}${isMobile ? '-movil' : ''}.png`
  await page.mouse.move(0, 0)
  // el botón flotante de Kemi taparía lo de abajo en la foto (solo durante la captura)
  await page.locator('.kemi-fab').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')))
  // un elemento más alto que la ventana saldría con zonas en blanco: la ventana crece mientras dura la foto
  const size = page.viewportSize()!
  const tall = await target.evaluate((n) => Math.max(n.scrollHeight, n.getBoundingClientRect().height, ...Array.from(n.querySelectorAll('.pb')).map((b) => b.scrollHeight + 160)))
  if (tall + 160 > size.height) {
    await page.setViewportSize({ width: size.width, height: Math.min(Math.ceil(tall) + 240, 4000) })
    await page.waitForTimeout(250)
  }
  const el = await manualTarget(target)
  await manualLang(page, 'en', file)
  await el.screenshot({ path: file, animations: 'disabled', caret: 'hide' })
  await manualLang(page, 'es')
  if (page.viewportSize()!.height !== size.height) await page.setViewportSize(size)
  await page.locator('.kemi-fab').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = '')))
}

/** Abre la calculadora del conteo en la línea de ese producto. */
async function openCalculator(page: Page, code: string): Promise<Locator> {
  const row = page.locator('.cc-lines tbody tr, .cc-lines li.dt-card').filter({ hasText: code })
  await row.getByRole('button', { name: /^Calculadora de la línea/ }).click()
  const dialog = page.getByRole('dialog', { name: new RegExp(`^Contar ${code}`) })
  await expect(dialog.getByTestId('quantity-calculator')).toBeVisible()
  return dialog
}

test('E19 y E20: el conteo usa el empaque de almacenaje (sin él, solo unidades)', async ({ page, request, isMobile }) => {
  await start(page, isMobile, `/warehouse/cycle-counts?count=${ctx.count}`)
  await expect(page.locator('.cc-lines').getByText(sku(19)).first()).toBeVisible({ timeout: 30_000 })

  // E19: la ficha del producto ya respondió y aun así no hay unidad que escoger ni empaques sueltos
  const product = page.waitForResponse((r) => /\/api\/v1\/products\/[0-9a-f-]{36}$/.test(new URL(r.url()).pathname) && r.request().method() === 'GET' && r.ok())
  const d19 = await openCalculator(page, sku(19))
  await product
  await page.waitForLoadState('networkidle').catch(() => {})
  await expect(d19.getByRole('combobox', { name: 'Unidad del bloque 1' })).toHaveCount(0)
  await expect(d19.getByText(/Empaque:/)).toHaveCount(0)
  await expect(d19.getByText(/Caja/)).toHaveCount(0)
  await d19.getByRole('textbox', { name: 'Filas del bloque 1' }).fill('2')
  await d19.getByRole('textbox', { name: 'Columnas del bloque 1' }).fill('12')
  await expect(d19.getByTestId('quantity-calculator-total')).toHaveText('Total: 24')
  await fits(d19, 'E19')
  await noHScroll(page, 'E19')
  await capture(page, isMobile, 'e19-conteo-unidades', d19)
  await d19.getByRole('button', { name: 'Cancelar' }).click()

  // E20: unidades o cajas
  const d20 = await openCalculator(page, sku(20))
  const unit = d20.getByRole('combobox', { name: 'Unidad del bloque 1' })
  await expect(unit.locator('option')).toHaveText(['Unidades', 'Caja (de 12)'])
  await d20.getByRole('textbox', { name: 'Filas del bloque 1' }).fill('2')
  await d20.getByRole('textbox', { name: 'Columnas del bloque 1' }).fill('3')
  await expect(d20.getByTestId('quantity-calculator-total')).toHaveText('Total: 6')
  await unit.selectOption('pack')
  await d20.getByRole('textbox', { name: 'Sueltas', exact: true }).fill('5')
  await expect(d20.getByTestId('quantity-calculator-total')).toHaveText('Total: 77')
  await fits(d20, 'E20')
  await noHScroll(page, 'E20')
  await capture(page, isMobile, 'e20-conteo-cajas', d20)
  await d20.getByRole('button', { name: 'Guardar' }).click()
  await expect(d20).toBeHidden()

  // «Agregar lo encontrado» con el producto de E20: la misma ayuda, con su empaque de almacenaje
  await page.getByRole('button', { name: 'Agregar lo encontrado' }).click()
  const found = page.getByRole('dialog', { name: 'Agregar lo encontrado' })
  await pick(page, found.getByRole('combobox', { name: /^Producto/ }), sku(20))
  await found.getByLabel(/^Cantidad contada/).fill('26')
  await expect(found.getByText('= 2 × Caja de 12 + 2 sueltas')).toBeVisible()
  await fits(found, 'agregar lo encontrado')
  await capture(page, isMobile, 'e20-agregar-encontrado', found)
  await found.getByRole('button', { name: 'Cancelar' }).click()

  const headers = await apiHeaders(request)
  const saved = await ok<Schemas['CycleCountDetailDto']>(request.get(`${API_URL}/api/v1/cycle-counts/${ctx.count}`, { headers }), 'conteo guardado')
  expect(saved.lines!.find((l) => l.sku === sku(20))!.countedQty).toBe(77)
})

test('E21: el recibo captura por tarima y entran unidades', async ({ page, request, isMobile }) => {
  await start(page, isMobile, `/warehouse/receipts?receipt=${ctx.receipt}`)
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 1000 })
  const lines = page.locator('.rcp-lines')
  await expect(lines).toBeVisible({ timeout: 30_000 })
  await lines.getByRole('button', { name: 'Por empaque: Recibido de la línea 1' }).click()
  const dialog = page.getByRole('dialog', { name: 'Cantidad por empaque: Tarima de 480' })
  const packs = dialog.getByRole('textbox', { name: 'Cuántos empaques (Tarima de 480)' })
  await expect(packs).toBeFocused()
  await packs.fill('3')
  await expect(dialog.getByTestId('quantity-calculator-total')).toHaveText('Total: 1440')
  await fits(dialog, 'E21')
  await noHScroll(page, 'E21: captura')
  await capture(page, isMobile, 'e21-recibo-por-tarima', dialog)
  await dialog.getByRole('button', { name: 'Usar el total (1440)' }).click()
  await expect(dialog).toBeHidden()

  await expect(page.getByRole('textbox', { name: 'Recibido de la línea 1' })).toHaveValue('1440')
  await expect(lines.getByText('= 3 × Tarima de 480')).toBeVisible()
  const headers = await apiHeaders(request)
  await expect
    .poll(async () => (await ok<Schemas['ReceiptDetailDto']>(request.get(`${API_URL}/api/v1/receipts/${ctx.receipt}`, { headers }), 'recibo guardado')).lines![0].receivedQty)
    .toBe(1440)
  if (!isMobile) {
    const heights = await page.locator('.rcp-lines tbody tr').evaluateAll((rows) => rows.map((r) => Math.round(r.getBoundingClientRect().height)))
    expect(Math.max(...heights), `alto de filas ${heights.join(',')}`).toBeLessThanOrEqual(120)
  }
  await noHScroll(page, 'E21: recibo')
  if (isMobile) await noWhiteInputs(lines, 'recibo')
  await capture(page, isMobile, 'e21-recibo-equivalente', page.locator('.rcp-detail'))

  await lines.getByRole('button', { name: 'Repartir en varias posiciones o lotes' }).click()
  const split = page.getByRole('dialog', { name: `Repartir ${sku(21)}` })
  await expect(split.getByRole('button', { name: 'Por empaque: Parte 1 · Cantidad' })).toBeVisible()
  await fits(split, 'repartir')
  await noHScroll(page, 'repartir')
  await capture(page, isMobile, 'e21-repartir', split)
  await split.getByRole('button', { name: 'Cancelar' }).click()
})

test('E22: el aviso de salida y su despacho muestran el equivalente en paquetes; salen unidades', async ({ page, request, isMobile }) => {
  await start(page, isMobile, `/warehouse/notices?tab=exit-notices&notice=${ctx.notice}`)
  const notice = page.getByRole('dialog', { name: `Aviso de salida ${ctx.noticeNumber}` })
  await expect(notice.getByText('= 3 × Paquete de 6 + 2 sueltas').first()).toBeVisible({ timeout: 30_000 })
  await fits(notice, 'E22: aviso')
  await noHScroll(page, 'E22: aviso')
  await capture(page, isMobile, 'e22-aviso-de-salida', notice)

  await notice.getByRole('button', { name: 'Cambiar cantidad' }).click()
  const change = page.getByRole('dialog', { name: `Cambiar la cantidad de ${sku(22)}` })
  await expect(change.getByText('= 3 × Paquete de 6 + 2 sueltas')).toBeVisible()
  await fits(change, 'cambiar cantidad')
  await capture(page, isMobile, 'e22-cambiar-cantidad', change)
  await change.getByRole('button', { name: 'Cancelar' }).click()

  await notice.locator('footer').getByRole('button', { name: 'Despachar' }).click()
  const dispatch = page.getByRole('dialog', { name: `Despachar contra ${ctx.noticeNumber}` })
  await expect(dispatch.getByText('= 3 × Paquete de 6 + 2 sueltas').first()).toBeVisible()
  await dispatch.getByRole('button', { name: 'Ajustar cantidades' }).click()
  await dispatch.getByRole('button', { name: `Por empaque: Cantidad a despachar de ${sku(22)}` }).click()
  const byPack = page.getByRole('dialog', { name: 'Cantidad por empaque: Paquete de 6' })
  await expect(byPack.getByRole('textbox', { name: 'Cuántos empaques (Paquete de 6)' })).toHaveValue('3')
  await byPack.getByRole('textbox', { name: 'Unidades sueltas' }).fill('')
  await byPack.getByRole('button', { name: 'Usar el total (18)' }).click()
  await expect(dispatch.getByRole('spinbutton', { name: `Cantidad a despachar de ${sku(22)}` })).toHaveValue('18')
  await fits(dispatch, 'E22: despacho')
  await noHScroll(page, 'E22: despacho')
  if (isMobile) await noWhiteInputs(dispatch, 'despacho')
  await capture(page, isMobile, 'e22-despacho', dispatch)
  await dispatch.getByRole('button', { name: 'Despachar', exact: true }).click()
  await expect(dispatch).toBeHidden()

  // salieron 18 UNIDADES y la ficha de la recolección las muestra también en paquetes
  const headers = await apiHeaders(request)
  const after = await ok<Schemas['ExitNoticeDto']>(request.get(`${API_URL}/api/v1/exit-notices/${ctx.notice}`, { headers }), 'aviso despachado')
  expect(after.lines![0].qtyShipped).toBe(18)
  await page.goto(`/warehouse/pick-batches/${after.dispatches![0].pickBatchPublicId}`)
  await expect(page.getByText('= 3 × Paquete de 6', { exact: true })).toBeVisible({ timeout: 30_000 })
  await noHScroll(page, 'E22: recolección')
  await capture(page, isMobile, 'e22-recoleccion', page.locator('.collect-detail'))
})

test('Recolección y nuevo aviso de salida: la misma ayuda, sin nada cortado', async ({ page, isMobile }) => {
  await start(page, isMobile, '/warehouse/pick-batches')
  // panel Recolección (no se graba)
  const panel = page.locator('.collect-panel')
  await pick(page, panel.getByRole('combobox', { name: /^Almacén/ }), ctx.warehouse)
  await pick(page, panel.getByRole('combobox', { name: 'Producto de la línea 1' }), sku(19))
  await panel.getByRole('spinbutton', { name: 'Cantidad de la línea 1' }).fill('26')
  await expect(panel.getByText('= 2 × Caja de 12 + 2 sueltas')).toBeVisible()
  await fits(panel, 'recolección')
  await noHScroll(page, 'recolección')
  await capture(page, isMobile, 'e22-recolectar', panel)

  // nuevo aviso de salida (no se graba)
  await page.goto('/warehouse/notices?tab=exit-notices')
  await page.getByRole('button', { name: 'Nuevo aviso de salida' }).click()
  const create = page.getByRole('dialog', { name: 'Nuevo aviso de salida' })
  await pick(page, create.getByRole('combobox', { name: /^Almacén/ }), ctx.warehouse)
  await pick(page, create.getByRole('combobox', { name: /^Cliente dueño/ }), ctx.client)
  await pick(page, create.getByRole('combobox', { name: /^Producto de la línea 1/ }), sku(22))
  await create.getByRole('spinbutton', { name: /^Cantidad de la línea 1/ }).fill('20')
  await expect(create.getByText('= 3 × Paquete de 6 + 2 sueltas')).toBeVisible()
  await fits(create, 'nuevo aviso de salida')
  await noHScroll(page, 'nuevo aviso de salida')
  await capture(page, isMobile, 'e22-nuevo-aviso', create)
})

test('Despacho de una orden de venta: equivalente y captura en el empaque de despacho; salen unidades', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const created = await request.post(`${API_URL}/api/v1/sales-orders`, {
    headers,
    data: { warehousePublicId: ctx.warehouseId, clientPublicId: ctx.clientId, lines: [{ productPublicId: ctx.p19, quantity: 26 }], deliveryMode: 'PICKUP' },
  })
  test.skip(created.status() === 403 && (await created.text()).includes('module_disabled'), 'el módulo SALES_ORDERS está apagado en la compañía del API de pruebas')
  expect(created.ok(), await created.text()).toBeTruthy()
  const draft = (await created.json()) as Schemas['SalesOrderDto']
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/request`, { headers, data: { allowBackorder: true } }), 'solicitar la orden')
  const number = draft.number!
  await start(page, isMobile, `/sales-orders?order=${draft.publicId}`)
  const sheet = page.getByRole('dialog', { name: new RegExp(number) })
  await sheet.getByRole('button', { name: 'Despachar', exact: true }).click({ timeout: 30_000 })
  const dispatch = page.getByRole('dialog', { name: new RegExp(`Despachar la orden ${number}`) })
  await expect(dispatch.getByText('= 2 × Caja de 12 + 2 sueltas')).toHaveCount(2)
  await dispatch.getByRole('button', { name: `Por empaque: Cantidad a despachar de ${sku(19)}` }).click()
  const byPack = page.getByRole('dialog', { name: 'Cantidad por empaque: Caja de 12' })
  await byPack.getByRole('textbox', { name: 'Unidades sueltas' }).fill('')
  await byPack.getByRole('button', { name: 'Usar el total (24)' }).click()
  await expect(dispatch.getByRole('textbox', { name: `Cantidad a despachar de ${sku(19)}` })).toHaveValue('24')
  await fits(dispatch, 'despacho de la orden de venta')
  await noHScroll(page, 'despacho de la orden de venta')
  if (isMobile) await noWhiteInputs(dispatch, 'despacho de la orden de venta')
  await capture(page, isMobile, 'e22-despacho-orden-de-venta', dispatch)
  await dispatch.getByRole('button', { name: 'Despachar', exact: true }).click()
  await expect(dispatch).toBeHidden()
  const order = await ok<Schemas['SalesOrderDto']>(request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }), 'orden despachada')
  expect(order.lines![0].qtyShipped).toBe(24)
})
