// 2026-12-23 (pedido de Luis) — «Sugerencias de ofertas» contra el API real de pruebas (SIN correo: scripts/api-para-pruebas.ps1). Siembra por API departamentos, cinco
// productos (un lote que vence en 12 días, uno con la venta en caída que va junto con el anterior, uno de temporada, uno que compraba un cliente inactivo y uno sin espacio
// para descontar), un historial de ventas del último año y un pedido de hoy. «Sin movimiento», «Sobreinventario», «Margen alto» y «Nuevo sin arrancar» piden productos con
// días de creados, que por el API no se pueden sembrar: los cubren las pruebas del cálculo. Recorre: llegar desde Precios y ofertas y desde Análisis de ventas, filtros por motivo y departamento, crear la
// oferta EN BORRADOR con un precio cambiado, descartar y restaurar, y los criterios. Mide el alto de las filas y el scroll horizontal. Al terminar da de baja lo sembrado.
// Capturas del manual (escritorio): docs/manual/frontend/img/sugerencias-de-ofertas-<paso>.png; de revisión (claro/oscuro, es/en, 360 px) en SHOTS_DIR.
// Correr: npx playwright test sugerencias-de-ofertas --project=escritorio --no-deps --trace off --workers=1   (y --project=movil)
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { API_URL, apiHeaders, LETTERS, login, ok, shot, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(240_000)
test.describe.configure({ mode: 'serial' })

const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../test-results/sugerencias/', import.meta.url))
const SCREEN = '/money/offer-suggestions'

interface Seed { key: string; name: string; category: string | null; price: number; cost: number; stock: number; expiry?: string }
const PRODUCTS: Seed[] = [
  { key: 'RES', name: 'Bistec de res congelado', category: 'Res', price: 7.99, cost: 4.5, stock: 60, expiry: tenantDay(12) },
  { key: 'CER', name: 'Chuletas de cerdo ahumadas', category: 'Carnicería', price: 5.49, cost: 3.1, stock: 180 },
  { key: 'QUE', name: 'Queso suizo en lonjas', category: 'Dairy', price: 4.25, cost: 2.6, stock: 90 },
  { key: 'PLA', name: 'Plátano verde, caja de 40 libras', category: 'Produce', price: 24, cost: 15, stock: 35 },
  { key: 'ARR', name: 'Arroz grano mediano, saco de 20 libras', category: null, price: 10, cost: 9.8, stock: 120, expiry: tenantDay(45) },
]
const S = { headers: {} as Record<string, string>, brand: '', sfx: '', ids: {} as Record<string, string>, clients: [] as string[], order: '', warehouse: '', bin: 0 }
const sku = (key: string) => `${key}-${S.sfx}`
const day = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`

async function seed(request: APIRequestContext) {
  const { headers } = S
  const categories: Record<string, number> = {}
  for (const [name, parent] of [['Carnicería', null], ['Res', 'Carnicería'], ['Dairy', null], ['Produce', null]] as const) {
    const all = await ok<{ id: number; name: string; parentId: number | null }[]>(request.get(`${API_URL}/api/v1/product-categories`, { headers }), 'categorías')
    const parentId = parent ? categories[parent] : null
    const found = all.find((c) => c.name === name && (c.parentId ?? null) === parentId)
    categories[name] = found?.id ?? (await ok<{ id: number }>(request.post(`${API_URL}/api/v1/product-categories`, { headers, data: { name, parentId } }), name)).id
  }
  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `S${S.sfx}`.slice(0, 10), name: `Ofertas ${S.sfx}`, zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `SO-${S.sfx}` } }), 'posición')
  S.warehouse = wh.publicId
  S.bin = bin.id
  for (const p of PRODUCTS) {
    const created = await ok<{ product: { publicId: string } }>(
      request.post(`${API_URL}/api/v1/products`, {
        headers, data: { sku: sku(p.key), name: p.name, brand: S.brand, trackingType: p.expiry ? 'LOT' : 'NONE', salePrice: p.price, purchaseCost: p.cost, categoryId: p.category ? categories[p.category] : null },
      }), p.name)
    S.ids[p.key] = created.product.publicId
    await ok(
      request.post(`${API_URL}/api/v1/inventory/adjustments`, {
        headers, data: { productPublicId: S.ids[p.key], warehousePublicId: wh.publicId, binId: bin.id, quantity: p.stock, reason: 'FOUND', notes: 'recorrido sugerencias', ...(p.expiry ? { lot: { number: `L-${S.sfx}`, expiryDate: p.expiry } } : {}) },
      }), `existencia ${p.key}`)
  }
  const names = [`Colmado Don Pepe ${S.sfx}`, `Mini Mercado Sol ${S.sfx}`]
  for (const name of names) S.clients.push((await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name, creditLimit: 9000, contract: { startDate: '2026-01-01' } } }), name)).publicId)
  // historial de QuickBooks: Mini Mercado llevaba el bistec y las chuletas en la misma factura hasta hace 70 días; el queso se vendió fuerte hace un año por estas
  // fechas; el plátano lo compraba Don Pepe, que no ha vuelto
  const line = (ago: number, num: string, client: string, qty: number, price: number) => `,"Invoice","${day(tenantDay(-ago))}","${num}","x","${client}",${qty},${price.toFixed(2)},${(qty * price).toFixed(2)},0.00\r\n`
  const block = (key: string, lines: string[]) => `"${sku(key)} (PRUEBA)",,,,,,,,,""\r\n${lines.join('')}"Total ${sku(key)} (PRUEBA)",,,,,,1,,1.00,1.00\r\n`
  const together = [115, 107, 98, 89, 80, 71]
  const csv = ',"Type","Date","Num","Memo","Name","Qty","Sales Price","Amount","Balance"\r\n"Inventory",,,,,,,,,""\r\n'
    + block('RES', together.map((ago, i) => line(ago, `S-${i}`, names[1], 8, 7.99)))
    + block('CER', together.map((ago, i) => line(ago, `S-${i}`, names[1], 20, 5.49)))
    + block('PLA', [line(262, 'S-11', names[0], 12, 24), line(250, 'S-12', names[0], 15, 24)])
    + block('QUE', [line(364, 'S-20', names[1], 10, 4.25), line(355, 'S-21', names[1], 40, 4.25), line(345, 'S-22', names[1], 30, 4.25), line(200, 'S-23', names[1], 6, 4.25)])
    + '"Total Inventory",,,,,,1,,1.00,1.00\r\n"TOTAL",,,,,,1,,1.00,1.00\r\n'
  await ok(request.post(`${API_URL}/api/v1/sales-analysis/import`, { headers, multipart: { salesFile: { name: `ventas-${S.sfx}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv, 'latin1') }, dryRun: 'false' } }), 'historial')
  // y un pedido de hoy: solo 6 chuletas, cuando antes eran 40 al mes
  const draft = await ok<{ publicId: string }>(
    request.post(`${API_URL}/api/v1/sales-orders`, { headers, data: { warehousePublicId: wh.publicId, clientPublicId: S.clients[1], deliveryMode: 'PICKUP', lines: [{ productPublicId: S.ids.CER, quantity: 6 }] } }), 'pedido')
  S.order = draft.publicId
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/request`, { headers, data: { allowBackorder: true } }), 'solicitar')
}

test.beforeAll(async ({ request }, info) => {
  const mobile = info.project.name.startsWith('movil')
  S.sfx = `${mobile ? 'M' : 'E'}${LETTERS}`
  S.brand = mobile ? 'Finca Real M' : 'Finca Real'
  S.headers = await apiHeaders(request)
  await seed(request)
})

// el sistema no borra: el pedido se cancela, la existencia sale por ajuste y lo sembrado se da de baja (con existencia el producto no se puede desactivar)
test.afterAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  const offers = await ok<{ publicId: string; name: string }[]>(request.get(`${API_URL}/api/v1/offers?q=${encodeURIComponent(S.sfx)}`, { headers }), 'ofertas')
  for (const o of offers) await request.post(`${API_URL}/api/v1/offers/${o.publicId}/deactivate`, { headers })
  if (S.order) await ok(request.post(`${API_URL}/api/v1/sales-orders/${S.order}/cancel`, { headers, data: { reason: 'recorrido' } }), 'cancelar el pedido')
  for (const p of PRODUCTS.filter((x) => S.ids[x.key])) {
    const lots = p.expiry ? await ok<{ id: number }[]>(request.get(`${API_URL}/api/v1/products/${S.ids[p.key]}/lots`, { headers }), 'lotes') : []
    await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: S.ids[p.key], warehousePublicId: S.warehouse, binId: S.bin, quantity: -p.stock, reason: 'LOSS', notes: 'recorrido sugerencias', lotId: lots[0]?.id } }), `sacar ${p.key}`)
    await ok(request.post(`${API_URL}/api/v1/products/${S.ids[p.key]}/deactivate`, { headers }), `baja ${p.key}`)
  }
  for (const id of S.clients) await request.post(`${API_URL}/api/v1/clients/${id}/deactivate`, { headers })
})

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(([l, th]) => {
    localStorage.setItem('teikem.lang', l)
    localStorage.setItem('teikem.theme', th)
  }, [lang, theme] as const)
  await page.reload()
  await page.waitForLoadState('networkidle')
}

async function noHorizontalScroll(page: Page) {
  const out = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const bad: string[] = document.documentElement.scrollWidth > vw + 1 ? [`página ${document.documentElement.scrollWidth} > ${vw}`] : []
    // la tabla ancha tiene su propio scroll (.dt-scroll); fuera de ella nada se sale
    document.querySelectorAll('.osg-screen *, .kit-pal *, .wrap > .head *').forEach((el) => {
      if (el.closest('.dt-scroll') || el.closest('[role=tablist]')) return
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.right > vw + 1 && getComputedStyle(el).visibility !== 'hidden') bad.push(`${el.tagName}.${el.getAttribute('class')} ${Math.round(r.right)}`)
    })
    return bad
  })
  expect(out, out.slice(0, 5).join('\n')).toEqual([])
}

async function review(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.mouse.move(0, 0)
  // la página se desplaza dentro de su marco: se agranda la ventana para verla entera
  const size = page.viewportSize()!
  const height = await page.evaluate(() => Math.max(window.innerHeight, ...[...document.querySelectorAll('.stage, .main')].map((el) => el.scrollHeight + 80)))
  await page.setViewportSize({ width: size.width, height: Math.min(height, 4200) })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: 'disabled', caret: 'hide' })
  await page.setViewportSize(size)
}

const card = (page: Page, name: string) => page.locator('tr, li.dt-card').filter({ has: page.getByRole('checkbox', { name: `Escoger ${name}` }) })

test('Sugerencias de ofertas: motivos, departamento, borrador, descartar y criterios', async ({ page }, info) => {
  const mobile = info.project.name.startsWith('movil')
  const tag = mobile ? '360' : 'escritorio'
  if (!mobile) await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page)

  // ---- se llega desde Precios y ofertas y desde Análisis de ventas
  await page.goto('/money/prices')
  await expect(page.getByRole('link', { name: 'Sugerencias de ofertas' })).toBeVisible()
  await noHorizontalScroll(page)
  await review(page, `entrada-precios-${tag}`)
  await page.getByRole('link', { name: 'Sugerencias de ofertas' }).click()
  await expect(page).toHaveURL(new RegExp(`${SCREEN}$`))
  await page.goto('/analytics/sales')
  await expect(page.getByRole('link', { name: 'Sugerencias de ofertas' })).toBeVisible()
  await review(page, `entrada-analisis-${tag}`)
  await noHorizontalScroll(page)
  await page.getByRole('link', { name: 'Sugerencias de ofertas' }).click()
  await expect(page.getByRole('heading', { name: 'Sugerencias de ofertas' })).toBeVisible()

  // ---- la lista: motivo, departamento y precio
  await page.getByLabel('Marca', { exact: true }).selectOption(S.brand)
  await expect(card(page, 'Bistec de res congelado')).toContainText('Por vencer')
  await expect(card(page, 'Bistec de res congelado')).toContainText('Carnicería › Res')
  await expect(card(page, 'Chuletas de cerdo ahumadas')).toContainText('Venta en caída')
  // el queso junta varios motivos y la fila enseña los dos de más peso: el de temporada puede quedar tras «Ver N más» (depende de lo demás que haya en la base)
  const cheese = card(page, 'Queso suizo en lonjas')
  await expect(cheese).toBeVisible()
  const more = cheese.getByRole('button', { name: /^Ver \d+ más$/ })
  const folded = (await more.count()) > 0
  if (folded) await more.click()
  await expect(cheese).toContainText('De temporada')
  if (folded) await cheese.getByRole('button', { name: 'Ver menos' }).click()
  await expect(card(page, 'Plátano verde, caja de 40 libras')).toContainText('Clientes inactivos')
  await expect(card(page, 'Arroz grano mediano, saco de 20 libras')).toContainText('Sin espacio para descontar')
  await expect(page.getByRole('checkbox', { name: 'Escoger Arroz grano mediano, saco de 20 libras' })).toBeDisabled()
  await noHorizontalScroll(page)
  if (!mobile) {
    const rows = page.locator('.osg-table tbody tr')
    for (let i = 0; i < (await rows.count()); i++) expect((await rows.nth(i).boundingBox())!.height, `alto de la fila ${i}`).toBeLessThanOrEqual(150)
    const wide = await page.locator('.osg-table .dt-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(wide, 'la tabla cabe sin su propio scroll a 1440').toBeLessThanOrEqual(1)
  }
  await shot(page, mobile, 'sugerencias-de-ofertas-lista', 1100)
  await review(page, `lista-${tag}-es-claro`)
  await setLook(page, 'es', 'dark')
  await page.getByLabel('Marca', { exact: true }).selectOption(S.brand)
  await review(page, `lista-${tag}-es-oscuro`)
  await setLook(page, 'en', 'light')
  await page.getByLabel('Brand', { exact: true }).selectOption(S.brand)
  await review(page, `lista-${tag}-en-claro`)
  await noHorizontalScroll(page)
  await setLook(page, 'es', 'light')
  await page.getByLabel('Marca', { exact: true }).selectOption(S.brand)

  // ---- el departamento trae lo de sus subcategorías
  await page.getByLabel('Departamento o categoría').selectOption({ label: 'Carnicería' })
  await expect(page.getByRole('checkbox', { name: /^Escoger / })).toHaveCount(2)

  // ---- crear la oferta en borrador
  await page.getByRole('checkbox', { name: 'Escoger Bistec de res congelado' }).check()
  await expect(page.getByText('Escogidos: 1')).toBeVisible()
  await page.getByRole('button', { name: 'Crear oferta en borrador' }).click()
  const dialog = page.getByRole('dialog', { name: 'Crear oferta en borrador' })
  const name = dialog.getByRole('textbox', { name: /^Nombre/ })
  await expect(name).toHaveValue(/^Ofertas de Carnicería — semana del /)
  await dialog.getByRole('button', { name: 'Agregarlo también' }).click()   // las chuletas, que van en la misma factura
  await expect(dialog.getByLabel('Precio de oferta de Chuletas de cerdo ahumadas')).toBeVisible()
  const price = dialog.getByLabel('Precio de oferta de Bistec de res congelado')
  await price.fill('4')
  await expect(dialog.getByText(/No puede ser menor que \$4\.73/)).toBeVisible()   // 4.50 + 5 %, hacia arriba
  await price.fill('5.99')
  await noHorizontalScroll(page)
  if (!mobile) await shot(page, mobile, 'sugerencias-de-ofertas-crear', 1000)
  await review(page, `crear-${tag}-es-claro`)
  await name.fill(`${await name.inputValue()} ${S.sfx}`)
  await dialog.getByRole('button', { name: 'Crear borrador' }).click()
  const offer = page.getByRole('dialog', { name: new RegExp(S.sfx) })
  await expect(offer).toBeVisible()
  await expect(offer.getByText('Borrador').first()).toBeVisible()
  await review(page, `ficha-${tag}-es-claro`)
  await offer.locator('footer, .ft').getByRole('button', { name: 'Cerrar' }).click()
  await expect(card(page, 'Bistec de res congelado')).toContainText('Ya está en la oferta en borrador')

  // ---- descartar y restaurar
  await page.getByLabel('Departamento o categoría').selectOption('')
  await card(page, 'Queso suizo en lonjas').getByRole('button', { name: 'Descartar' }).click()
  const dismiss = page.getByRole('dialog', { name: 'Descartar: Queso suizo en lonjas' })
  await dismiss.getByLabel('Motivo (opcional)').fill('Se vende en Navidad')
  await review(page, `descartar-${tag}-es-claro`)
  await dismiss.getByRole('button', { name: 'Descartar' }).click()
  await expect(page.getByRole('checkbox', { name: 'Escoger Queso suizo en lonjas' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Descartadas' }).click()
  await page.getByRole('searchbox').fill(sku('QUE'))
  await expect(page.getByText('Se vende en Navidad')).toBeVisible()
  await noHorizontalScroll(page)
  await shot(page, mobile, 'sugerencias-de-ofertas-descartadas', 620)
  await review(page, `descartadas-${tag}-es-claro`)
  await page.getByRole('button', { name: 'Restaurar' }).click()
  await expect(page.getByText('No hay sugerencias descartadas.')).toBeVisible()

  // ---- criterios: un valor fuera de límites no se guarda
  await page.getByRole('tab', { name: 'Criterios' }).click()
  const days = page.getByLabel('Por vencer: días')
  await expect(days).toHaveValue('60')
  await noHorizontalScroll(page)
  await shot(page, mobile, 'sugerencias-de-ofertas-criterios', 1100)
  await review(page, `criterios-${tag}-es-claro`)
  await days.fill('0')
  await page.getByRole('button', { name: 'Guardar criterios' }).click()
  await expect(page.getByText('Este criterio debe ser un número entero entre 1 y 365.')).toBeVisible()
  await days.fill('60')
  await page.getByRole('button', { name: 'Guardar criterios' }).click()
  await expect(page.getByText(/^Último cambio: /)).toBeVisible()
  await setLook(page, 'en', 'dark')
  await expect(page.getByLabel('Expiring soon: days')).toBeVisible()
  await noHorizontalScroll(page)
  await review(page, `criterios-${tag}-en-oscuro`)
})

test('sin sesión el API no responde sugerencias', async ({ request }) => {
  const res = await request.get(`${API_URL}/api/v1/offer-suggestions`)
  expect(res.status()).toBe(401)
})
