// 2026-12-30 — Parte 3 de «Empaques y venta por paquete»: el PRECIO POR PAQUETE de la oferta en el pedido, la factura y la nota de crédito, contra el API real de pruebas
// (SIN correo). Casos de docs/empaques-y-venta-por-paquete-diseno.md §9.3, con una oferta de $2.00 la unidad y 3 por $5.00:
//   O24 y O1 pedido guiado (un solo renglón: 7 × $2.00, −$2.00, neto $12.00, el ahorro en el carrito y en el resumen) · O3 «solo por paquete» con «Paquetes» y «Unidades» ·
//   O16 precio a mano sin descuento · O14 modificar de 7 a 9 · O10 factura parcial 4 y 3 = $7.00 y $5.00 · O11 devolución de 1 = $2.00 y de otra = $1.00 (con el 422 de la factura en borrador
//   completo en pantalla) · O19 los montos del documento de despacho · O9 el IVU se calcula sobre el neto (la compañía de pruebas tiene una tasa por omisión) · los campos de descuento de QuickBooks.
// Escritorio y 360 px, español e inglés, claro y oscuro; mide que nada se salga ni se pise. Capturas: docs/manual/frontend/img/precio-paquete-pedido-*.png.
// Al terminar se cancela lo que se pueda y se desactivan las ofertas de la corrida; el modo de captura de la persona se devuelve.
// Correr: API_URL=http://localhost:<api> npx playwright test precio-por-paquete-pedido --no-deps --workers=1 --trace off --output test-results-pedido3
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, createClient, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(300_000)

type Headers = Record<string, string>
const ORDERS = `${API_URL}/api/v1/sales-orders`
const OFFERS = `${API_URL}/api/v1/offers`
const RUNS = `${API_URL}/api/v1/billing/runs`
const RETURNS = `${API_URL}/api/v1/sales-returns`
const ENTRY_MODE = `${API_URL}/api/v1/me/preferences/sales.entryMode`

interface Line { id: number; productPublicId: string; qtyOrdered: number; unitPrice: number; lineAmount: number; discountAmount: number; lineSubtotal: number; taxAmount: number; taxRatePct: number | null; isTaxExempt: boolean; packQty: number | null; packPrice: number | null }
interface Order { publicId: string; number: string; subtotal: number; discountAmount: number; taxAmount: number; total: number; lines: Line[] }
interface Invoice { publicId: string; number: string; status: string; subtotal: number; discountAmount: number; taxAmount: number; total: number; lines: Line[] }

let savedEntryMode: string | null = null
test.beforeAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  savedEntryMode = (await ok<{ value?: string | null }>(request.get(ENTRY_MODE, { headers }), 'modo de captura')).value ?? null
  await ok(request.put(ENTRY_MODE, { headers, data: { value: 'full' } }), 'modo de captura')
})
test.afterAll(async ({ request }) => {
  if (savedEntryMode) await ok(request.put(ENTRY_MODE, { headers: await apiHeaders(request), data: { value: savedEntryMode } }), 'modo de captura')
})

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

/** Nada visible de la caja se sale por los lados ni de la pantalla, y los hijos directos no se pisan. */
async function fits(box: Locator, what: string) {
  const bad = await box.evaluate((el) => {
    const out: string[] = []
    const r = el.getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    if (r.right > vw + 1 || r.left < -1) out.push('la caja se sale de la pantalla')
    for (const n of Array.from(el.querySelectorAll('*'))) {
      const b = n.getBoundingClientRect()
      if (b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden' && (b.right > r.right + 1 || b.left < r.left - 1)) out.push(`${n.tagName}.${n.getAttribute('class') ?? ''} se sale`)
    }
    const cells = Array.from(el.children).filter((c) => c.getBoundingClientRect().width > 0)
    for (let i = 0; i < cells.length; i++)
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i].getBoundingClientRect()
        const b = cells[j].getBoundingClientRect()
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${cells[i].className} pisa ${cells[j].className}`)
      }
    return out
  })
  expect(bad, what).toEqual([])
}

/** La tabla (o las tarjetas) de una ventana cabe en ella: nada pasa del borde derecho de su contenido. */
async function tableFits(dialog: Locator, what: string) {
  const over = await dialog.locator('.dt').first().evaluate((el) => {
    const right = el.getBoundingClientRect().right
    return Array.from(el.querySelectorAll('*')).map((n) => Math.round(n.getBoundingClientRect().right - right)).reduce((m, x) => Math.max(m, x), 0)
  })
  expect(over, `${what}: px que se salen`).toBeLessThanOrEqual(1)
}

/** Captura en claro y, si se pide, en oscuro; sin el botón flotante ni los avisos. `view` = lo que se ve en la pantalla (con el bloque al centro). */
async function shot(page: Page, name: string, target: Locator, opts: { dark?: boolean; view?: boolean } = {}) {
  mkdirSync(IMG_DIR, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  await page.locator('.kemi-fab, [class*="kemi-bubble"]').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')))
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.mouse.move(0, 0)
  for (const theme of opts.dark ? ['light', 'dark'] : ['light']) {
    await page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), theme)
    await page.waitForTimeout(300)
    await (opts.view ? page : target).screenshot({ path: `${IMG_DIR}precio-paquete-pedido-${name}${theme === 'dark' ? '-oscuro' : ''}.png`, animations: 'disabled', caret: 'hide' })
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
}

/** Dos productos con existencia y una oferta publicada: el primero suelto o por paquete (3 por $5.00) y el segundo solo por paquete (3 por $5.00). */
async function seed(request: APIRequestContext, headers: Headers, tag: string, names: [string, string]) {
  const skus = [`PPQ-${tag}-A`, `PPQ-${tag}-B`] as const
  const warehouses = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const warehouse = (warehouses.find((w) => w.code === 'ALM-01') ?? warehouses[0]).publicId
  const ids: string[] = []
  for (const [i, sku] of skus.entries()) {
    const { product } = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku, name: names[i], brand: 'Paquete E2E', trackingType: 'NONE', salePrice: 3 } }), 'producto')
    ids.push(product.publicId)
    await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: product.publicId, warehousePublicId: warehouse, binId: 2, quantity: 240, reason: 'FOUND', notes: 'e2e precio por paquete' } }), 'existencia')
  }
  const { publicId: offer } = await ok<{ publicId: string }>(request.post(OFFERS, { headers, data: { name: `Oferta ${tag}`, validFrom: tenantDay(-2), validTo: tenantDay(10), audienceMode: 'ALL' } }), 'oferta')
  await ok(request.post(`${OFFERS}/${offer}/items`, { headers, data: { items: [{ productPublicId: ids[0], price: 2, packQty: 3, packPrice: 5 }, { productPublicId: ids[1], price: 2, packQty: 3, packPrice: 5, packOnly: true }] } }), 'renglones de la oferta')
  await ok(request.post(`${OFFERS}/${offer}/publish`, { headers, data: {} }), 'publicar oferta')
  const client = await createClient(request, headers, `Farmacia PPQ ${tag}`)
  return { skus, ids, warehouse, offer, client }
}

const cents = (n: number) => Math.round(n * 100) / 100
/** O9: el impuesto de la línea sale del NETO (o es exenta). */
function taxOnNet(l: Line) {
  const exact = l.isTaxExempt ? 0 : (l.lineSubtotal * (l.taxRatePct ?? 0)) / 100
  expect(Math.abs(l.taxAmount - exact), `IVU sobre el neto: ${l.taxAmount} contra ${exact}`).toBeLessThan(0.00501)   // el servidor redondea al centavo
}

const T = {
  es: { step: 'Paso 2 de 4: Productos', search: 'Buscar por SKU o nombre', qty: 'Cantidad de', packs: 'Paquetes de', units: 'Unidades de', offer: 'Paquete de 3 por $5.00', only: 'Solo por paquete: 3 por $5.00', notYet: 'Con 3 unidades se completa un paquete y baja el precio.',
    discount: 'Descuento por paquete', packs2: '(2 paquetes)', pack1: '(1 paquete)', net: 'Neto', saves: 'Ahorra', cart: /^Carrito:/, cartTitle: 'Carrito', next: 'Siguiente', delivery: 'Paso 3 de 4: Entrega', amount: 'Importe', subtotal: 'Subtotal', summary: 'Resumen', savings: 'Ahorro por paquete',
    multiple: (s: string) => `La cantidad de ${s} debe ser múltiplo de 3 (paquete de 3 unidades). Por ejemplo: 3, 6, 9.`, price: 'Precio de', invoice: /^Factura /, note: /^Nota de crédito /, names: ['Guantes de vinilo talla M', 'Gasas estériles 4 x 4'] as [string, string] },
  en: { step: 'Step 2 of 4: Products', search: 'Search by SKU or name', qty: 'Quantity of', packs: 'Packs of', units: 'Units of', offer: 'Pack of 3 for $5.00', only: 'Packs only: 3 for $5.00', notYet: '3 units complete a pack and lower the price.',
    discount: 'Pack discount', packs2: '(2 packs)', pack1: '(1 pack)', net: 'Net', saves: 'Saves', cart: /^Cart:/, cartTitle: 'Cart', next: 'Next', delivery: 'Step 3 of 4: Delivery', amount: 'Amount', subtotal: 'Subtotal', summary: 'Summary', savings: 'Pack savings',
    multiple: (s: string) => `The quantity of ${s} must be a multiple of 3 (pack of 3 units). For example: 3, 6, 9.`, price: 'Price of', invoice: /^Invoice /, note: /^Credit note /, names: ['Vinyl gloves size M', 'Sterile gauze 4 x 4'] as [string, string] },
} as const

for (const lang of ['es', 'en'] as const) {
  const x = T[lang]

  test(`O24, O1, O3 y O16 (${lang}): el pedido guiado enseña el descuento por paquete y coincide con el servidor`, async ({ page, request, isMobile }) => {
    const headers = await apiHeaders(request)
    const device = isMobile ? 'movil' : 'escritorio'
    const s = await seed(request, headers, `${LETTERS}${lang.toUpperCase()}${isMobile ? 'M' : 'D'}`, x.names)
    const [a, b] = s.skus
    const draft = await ok<{ publicId: string }>(request.post(ORDERS, { headers, data: { clientPublicId: s.client.publicId, step: 'CLIENT' } }), 'borrador')
    try {
      await login(page)
      await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
      await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
      await expect(page.getByText(x.step)).toBeVisible({ timeout: 30_000 })
      await page.getByPlaceholder(x.search).fill(a.slice(0, -1))
      const row = page.locator('li.wz-prod', { hasText: a })
      const only = page.locator('li.wz-prod', { hasText: b })
      const qty = row.getByRole('textbox', { name: `${x.qty} ${a}` })
      const math = row.getByTestId('pack-math')
      await expect(row.getByText(x.offer, { exact: true })).toBeVisible()
      await expect(only.getByText(x.only, { exact: true })).toBeVisible()

      // O1: suelto o por paquete admite cualquier cantidad
      await qty.fill('2')
      await expect(row.getByText(x.notYet)).toBeVisible()
      await expect(math).toHaveCount(0)
      await qty.fill('3')
      await expect(math).toContainText(`−$1.00 ${x.pack1}`)
      await expect(math).toContainText(`${x.net} $5.00`)
      // O16: un precio escrito a mano no lleva descuento
      const price = row.getByRole('textbox', { name: `${x.price} ${a}` })
      await price.fill('1.90')
      await expect(math).toHaveCount(0)
      await price.fill('')
      // O24
      await qty.fill('7')
      await expect(math).toContainText('7 × $2.00 = $14.00')
      await expect(math).toContainText(`${x.discount} −$2.00 ${x.packs2}`)
      await expect(math).toContainText(`${x.net} $12.00`)

      // O3: solo por paquete, de 3 en 3
      const units = only.getByRole('textbox', { name: `${x.units} ${b}` })
      await units.fill('7')
      await expect(only.getByRole('alert')).toHaveText(x.multiple(b))
      await only.getByRole('textbox', { name: `${x.packs} ${b}` }).fill('2')
      await expect(units).toHaveValue('6')
      await expect(only.getByRole('alert')).toHaveCount(0)
      await expect(only.getByTestId('pack-math')).toContainText(`${x.net} $10.00`)

      for (const [r, n] of [[row, 'A'], [only, 'B']] as const) await fits(r, `renglón ${n} ${device} ${lang}`)
      expect((await row.boundingBox())!.height, 'alto del renglón').toBeLessThan(isMobile ? 330 : 150)
      expect(await noHScroll(page)).toBe(true)
      const foot = (v: string) => page.locator('.wz-foot').evaluate((e, y) => ((e as HTMLElement).style.visibility = y), v)
      await foot('hidden')
      if (!isMobile || lang === 'es') await shot(page, `guiado-${lang}-${device}`, isMobile ? row : page.locator('.wz-prods'), { dark: lang === 'es' })
      await foot('')

      // el carrito: $22.00 y el ahorro de $4.00
      const cart = page.getByRole('button', { name: x.cart })
      await expect(cart).toContainText('$22.00')
      await expect(cart).toContainText(`${x.saves} $4.00`)
      await cart.click()
      const line = page.getByRole('region', { name: x.cartTitle }).locator('li.wz-cart-line', { hasText: a })
      await expect(line).toHaveCount(1)   // un solo renglón
      await expect(line.getByTestId('pack-math')).toContainText(`${x.net} $12.00`)
      await expect(line.locator('.wz-amount')).toHaveText('$12.00')
      await fits(line, `carrito ${device} ${lang}`)
      expect(await noHScroll(page)).toBe(true)
      if (lang === 'es') await shot(page, `carrito-${lang}-${device}`, isMobile ? page.locator('.wz-foot') : page.locator('.wz-cart'))

      // el resumen del paso de entrega (lo que devolvió el servidor) dice lo mismo
      await page.getByRole('button', { name: x.next }).click()
      await expect(page.getByText(x.delivery)).toBeVisible({ timeout: 30_000 })
      const saved = await ok<Order>(request.get(`${ORDERS}/${draft.publicId}`, { headers }), 'borrador guardado')
      expect(saved.lines).toHaveLength(2)
      expect(saved.lines.find((l) => l.productPublicId === s.ids[0])).toMatchObject({ qtyOrdered: 7, unitPrice: 2, lineAmount: 14, discountAmount: 2, lineSubtotal: 12, packQty: 3, packPrice: 5 })
      expect(saved.lines.find((l) => l.productPublicId === s.ids[1])).toMatchObject({ qtyOrdered: 6, lineAmount: 12, discountAmount: 2, lineSubtotal: 10 })
      expect(saved).toMatchObject({ subtotal: 22, discountAmount: 4 })
      saved.lines.forEach(taxOnNet)
      const summary = page.getByRole('region', { name: x.summary, exact: true })
      const value = (label: string) => summary.locator('dl > div', { has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd')
      await expect(value(x.amount)).toHaveText('$26.00')
      await expect(value(x.discount)).toHaveText('−$4.00')
      await expect(value(x.subtotal)).toHaveText('$22.00')
      await fits(summary, `resumen ${device} ${lang}`)
      if (!isMobile && lang === 'es') await shot(page, `resumen-${lang}-${device}`, summary)
    } finally {
      await request.post(`${ORDERS}/${draft.publicId}/cancel`, { headers, data: {} })
      await request.post(`${OFFERS}/${s.offer}/deactivate`, { headers, data: {} })
    }
  })
}

test('O14 y O16: el formulario completo y «Modificar la orden» calculan igual que el servidor', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const device = isMobile ? 'movil' : 'escritorio'
  const s = await seed(request, headers, `${LETTERS}F${isMobile ? 'M' : 'D'}`, T.es.names)
  const [a, b] = s.skus
  const order = await ok<Order>(request.post(ORDERS, { headers, data: { clientPublicId: s.client.publicId, warehousePublicId: s.warehouse, deliveryMode: 'PICKUP', lines: [{ productPublicId: s.ids[0], quantity: 7 }] } }), 'orden')
  try {
    await login(page)
    await page.goto(`/sales-orders?order=${order.publicId}`)
    const form = page.getByRole('dialog').first()
    const line = form.locator('.sales-line').first()
    await expect(line.getByTestId('pack-math')).toContainText('Neto $12.00', { timeout: 30_000 })
    await expect(form.getByText('Ahorro por paquete: $2.00')).toBeVisible()
    await expect(form.getByText('Subtotal: $12.00')).toBeVisible()
    // O16: precio a mano → sin descuento; vacío → el de la oferta otra vez
    const price = form.getByLabel('Precio de la línea 1')
    await price.fill('1.9')
    await expect(line.getByTestId('pack-math')).toHaveCount(0)
    await expect(form.getByText('Subtotal: $13.30')).toBeVisible()
    await price.fill('')
    await expect(form.getByText('Subtotal: $12.00')).toBeVisible()
    // un producto nuevo: el precio de hoy del cliente ($2.00), no el de la ficha ($3.00), y arranca en un paquete
    await form.getByRole('button', { name: 'Agregar producto' }).click()
    await form.getByLabel('Producto de la línea 2').fill(b)
    await page.getByRole('option', { name: new RegExp(b) }).first().click()
    const second = form.locator('.sales-line').nth(1)
    await expect(second.getByRole('textbox', { name: `Unidades de ${b}` })).toHaveValue('3')
    await expect(second.getByTestId('pack-math')).toContainText('3 × $2.00 = $6.00')
    await expect(form.getByText('Subtotal: $17.00')).toBeVisible()
    await fits(line, `formulario ${device}`)
    await fits(second, `formulario, línea nueva ${device}`)
    expect(await noHScroll(page)).toBe(true)
    await shot(page, `formulario-es-${device}`, isMobile ? line : form.locator('fieldset', { has: page.locator('.sales-line') }))
    await form.getByRole('button', { name: 'Guardar borrador' }).click()
    await expect(form).toBeHidden({ timeout: 30_000 })
    const saved = await ok<Order>(request.get(`${ORDERS}/${order.publicId}`, { headers }), 'guardada')
    expect(saved).toMatchObject({ subtotal: 17, discountAmount: 3 })
    saved.lines.forEach(taxOnNet)

    // solicitada: modificar de 7 a 9 (O14: neto $15.00, descuento $3.00)
    await ok(request.post(`${ORDERS}/${order.publicId}/request`, { headers, data: { allowBackorder: true } }), 'solicitar')
    // O19: lo que se imprime en el documento de despacho (importe, descuento y neto) es lo de la orden; su dibujo se prueba en dispatchDocPdf.test.ts
    const documents = await ok<{ subtotal: number; total: number; lines: { sku: string; lineAmount: number; discountAmount: number; amount: number }[] }[]>(request.post(`${API_URL}/api/v1/sales-dispatch/documents`, { headers, data: { orderPublicIds: [order.publicId] } }), 'documento de despacho')
    const asked = await ok<Order>(request.get(`${ORDERS}/${order.publicId}`, { headers }), 'solicitada')
    expect(documents[0].lines.find((l) => l.sku === a)).toMatchObject({ lineAmount: 14, discountAmount: 2, amount: 12 })
    expect({ subtotal: documents[0].subtotal, total: documents[0].total }).toEqual({ subtotal: asked.subtotal, total: asked.total })
    await page.goto(`/sales-orders?order=${order.publicId}`)
    // abierta, la ficha lleva además los botones de cada línea: la tabla tiene que caber igual
    const view = page.getByRole('dialog', { name: new RegExp(order.number) })
    await expect(view.getByText('2 paquetes', { exact: true })).toBeVisible({ timeout: 30_000 })
    await tableFits(view, `tabla de la orden abierta ${device}`)
    await page.getByRole('button', { name: 'Modificar orden', exact: true }).first().click()
    const dlg = page.getByRole('dialog', { name: /^Modificar la orden/ })
    const pos = dlg.locator('li.soc-line', { hasText: a })
    await expect(pos.getByTestId('pack-math')).toContainText('Neto $12.00', { timeout: 30_000 })
    await pos.getByLabel('Cantidad', { exact: true }).fill('9')
    await expect(pos.getByTestId('pack-math')).toContainText('−$3.00 (3 paquetes)')
    await expect(pos.getByTestId('pack-math')).toContainText('Neto $15.00')
    await fits(pos, `modificar ${device}`)
    expect(await noHScroll(page)).toBe(true)
    // la vista previa del servidor: la diferencia dice el descuento de antes y de después
    await dlg.getByRole('button', { name: 'Siguiente' }).click()
    await expect(dlg.getByLabel('Notas')).toBeVisible()
    await dlg.getByRole('button', { name: 'Siguiente' }).click()
    await dlg.getByLabel('Nombre de quien autorizó').fill('Ana Ruiz')
    await dlg.getByLabel('Cómo autorizó').selectOption('PHONE')
    await dlg.getByLabel('Motivo del cambio').fill('Pidió dos más')
    await dlg.getByRole('button', { name: 'Siguiente' }).click()
    const diff = dlg.locator('.soc-diff-item', { hasText: a })
    await expect(diff.locator('dt', { hasText: 'Descuento por paquete' })).toBeVisible({ timeout: 30_000 })
    await expect(diff).toContainText('$2.00 → $3.00')
    await fits(diff, `diferencia ${device}`)
    if (!isMobile) await shot(page, `modificar-es-${device}`, diff)
  } finally {
    await request.post(`${ORDERS}/${order.publicId}/cancel`, { headers, data: {} })
    await request.post(`${OFFERS}/${s.offer}/deactivate`, { headers, data: {} })
  }
})

test('O10 y O11: factura parcial de $7.00 y $5.00 y notas de crédito de $2.00 y $1.00, en pantalla', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const device = isMobile ? 'movil' : 'escritorio'
  const s = await seed(request, headers, `${LETTERS}B${isMobile ? 'M' : 'D'}`, T.es.names)
  const order = await ok<Order>(request.post(ORDERS, { headers, data: { clientPublicId: s.client.publicId, warehousePublicId: s.warehouse, deliveryMode: 'PICKUP', lines: [{ productPublicId: s.ids[0], quantity: 7 }] } }), 'orden')
  await ok(request.post(`${ORDERS}/${order.publicId}/request`, { headers, data: {} }), 'solicitar')
  // la oferta termina: el pedido, su factura y su devolución usan la copia guardada en el renglón (O15)
  await ok(request.post(`${OFFERS}/${s.offer}/deactivate`, { headers, data: {} }), 'desactivar oferta')
  const lineId = (await ok<Order>(request.get(`${ORDERS}/${order.publicId}`, { headers }), 'orden')).lines[0].id
  const strong = async () => ({ Authorization: `Bearer ${(await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers, data: { password: ADMIN.password } }), 'reautenticar')).accessToken}` })
  const dispatch = (quantity: number) => ok(request.post(`${ORDERS}/${order.publicId}/dispatch`, { headers, data: { lines: [{ lineId, quantity }] } }), 'despachar')
  const bill = async () => {
    const run = await ok<{ id: number }>(request.post(RUNS, { headers, data: { clientPublicId: s.client.publicId, periodStart: '2020-01-01', periodEnd: '2099-12-31', includeFreight: false } }), 'corrida')
    const { invoices } = await ok<{ invoices: { publicId: string }[] }>(request.get(`${RUNS}/${run.id}`, { headers }), 'corrida')
    return { run: run.id, invoice: await ok<Invoice>(request.get(`${API_URL}/api/v1/billing/invoices/${invoices[0].publicId}`, { headers }), 'factura') }
  }
  const approve = async (run: number) => {
    await ok(request.post(`${RUNS}/${run}/review`, { headers, data: {} }), 'revisar')
    await ok(request.post(`${RUNS}/${run}/approve`, { headers: await strong(), data: {} }), 'aprobar')
  }

  await dispatch(4)
  const first = await bill()
  expect(first.invoice.lines[0]).toMatchObject({ lineAmount: 8, discountAmount: 1, lineSubtotal: 7 })
  await approve(first.run)
  await dispatch(3)
  const second = await bill()
  expect(second.invoice.lines[0]).toMatchObject({ lineAmount: 6, discountAmount: 1, lineSubtotal: 5 })
  expect(cents(first.invoice.subtotal + second.invoice.subtotal)).toBe(12)
  taxOnNet(first.invoice.lines[0])
  taxOnNet(second.invoice.lines[0])

  // la devolución de 1, recibida; la segunda factura sigue en borrador
  const ret = await ok<{ publicId: string; number: string; lines: { id: number }[] }>(request.post(RETURNS, { headers, data: { salesOrderPublicId: order.publicId, reason: 'NOT_NEEDED', lines: [{ salesOrderLineId: lineId, quantity: 1 }] } }), 'devolución')
  await ok(request.post(`${RETURNS}/${ret.publicId}/authorize`, { headers, data: {} }), 'autorizar')
  await ok(request.post(`${RETURNS}/${ret.publicId}/receive`, { headers, data: { lines: [{ lineId: ret.lines[0].id, goodQty: 1 }] } }), 'recibir')

  await login(page)
  // la ficha de la orden: importe, descuento y neto
  await page.goto(`/sales-orders?order=${order.publicId}`)
  const card = page.getByRole('dialog', { name: new RegExp(order.number) })
  await expect(card.getByText('2 paquetes', { exact: true })).toBeVisible({ timeout: 30_000 })
  await tableFits(card, `tabla de la orden ${device}`)
  await expect(card.getByText('Importe $14.00 · Descuento por paquete −$2.00')).toBeVisible()
  await expect(card.locator('.sales-totals')).toContainText('Subtotal $12.00')
  expect(await noHScroll(page)).toBe(true)
  await fits(card.locator('.sales-totals'), `totales de la orden ${device}`)
  await shot(page, `orden-es-${device}`, card.locator('.sales-totals').first(), { dark: !isMobile, view: true })

  // el 422 completo: hay una factura en borrador de ese renglón
  await page.goto('/sales-orders?tab=returns')
  await page.getByRole('tab', { name: 'Devoluciones' }).click()
  await page.getByPlaceholder(/Buscar/).last().fill(ret.number)
  await page.getByText(ret.number, { exact: true }).first().click()
  const box = page.getByRole('dialog', { name: new RegExp(`Devolución ${ret.number}`) })
  await box.getByRole('button', { name: 'Acreditar' }).click()
  const ask = page.getByRole('dialog', { name: new RegExp(`Acreditar ${ret.number}`) })
  await ask.getByRole('button', { name: 'Acreditar' }).click()
  const alert = ask.getByRole('alert')
  await expect(alert).toContainText(`Emita o cancele la factura en borrador ${second.invoice.number} antes de acreditar la devolución:`, { timeout: 20_000 })
  expect(await alert.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 1), 'el mensaje se ve completo').toBe(true)
  expect(await noHScroll(page)).toBe(true)
  if (isMobile) await shot(page, `devolucion-aviso-es-${device}`, ask, { view: true })
  // emitida, sí deja
  await approve(second.run)
  await ask.getByRole('button', { name: 'Acreditar' }).click()
  await expect(ask).toBeHidden({ timeout: 20_000 })
  await expect(box.getByRole('alert')).toHaveCount(0)   // el rechazo de antes no se queda en la ficha
  const credited = await ok<{ creditNotes: { publicId: string; number: string; total: number }[] }>(request.get(`${RETURNS}/${ret.publicId}`, { headers }), 'devolución')
  expect(credited.creditNotes).toHaveLength(1)
  const note = await ok<Invoice>(request.get(`${API_URL}/api/v1/billing/credit-notes/${credited.creditNotes[0].publicId}`, { headers }), 'nota')
  expect(note.subtotal).toBe(2)   // O11
  taxOnNet(note.lines[0])

  // devuelve otra: se queda con 5 ($9.00) → se acredita $1.00 ($2.00 menos el descuento del paquete que pierde)
  const again = await ok<{ publicId: string; lines: { id: number }[] }>(request.post(RETURNS, { headers, data: { salesOrderPublicId: order.publicId, reason: 'NOT_NEEDED', lines: [{ salesOrderLineId: lineId, quantity: 1 }] } }), 'devolución 2')
  await ok(request.post(`${RETURNS}/${again.publicId}/authorize`, { headers, data: {} }), 'autorizar 2')
  await ok(request.post(`${RETURNS}/${again.publicId}/receive`, { headers, data: { lines: [{ lineId: again.lines[0].id, goodQty: 1 }] } }), 'recibir 2')
  const more = await ok<{ creditNotes: { publicId: string }[] }>(request.post(`${RETURNS}/${again.publicId}/credit`, { headers, data: {} }), 'acreditar 2')
  const less = await ok<Invoice>(request.get(`${API_URL}/api/v1/billing/credit-notes/${more.creditNotes[0].publicId}`, { headers }), 'nota 2')
  expect(less.lines[0]).toMatchObject({ lineAmount: 2, discountAmount: 1, lineSubtotal: 1 })
  taxOnNet(less.lines[0])

  for (const lang of ['es', 'en'] as const) {
    const x = T[lang]
    await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
    // la primera factura: $8.00 − $1.00 = $7.00
    await page.goto(`/money/billing?q=${first.invoice.number}`)
    await page.getByText(first.invoice.number, { exact: true }).first().click()
    const inv = page.getByRole('dialog', { name: x.invoice })
    await expect(inv.locator('.sales-totals')).toContainText(`${x.amount} $8.00 · ${x.discount} −$1.00`, { timeout: 30_000 })
    await expect(inv.locator('.sales-totals')).toContainText('$7.00')
    await expect(inv.getByText('−$1.00', { exact: true })).toBeVisible()
    expect(await noHScroll(page)).toBe(true)
    await tableFits(inv, `tabla de la factura ${device} ${lang}`)
    await fits(inv.locator('.sales-totals'), `totales de la factura ${device} ${lang}`)
    if (!isMobile || lang === 'es') await shot(page, `factura-${lang}-${device}`, inv, { dark: lang === 'es' && !isMobile, view: isMobile })
  }

  // la nota de crédito de la segunda: importe, descuento que se resta y neto
  await page.evaluate(() => localStorage.setItem('teikem.lang', 'es'))
  await page.goto('/money/billing')
  await page.getByRole('tab', { name: 'Notas de crédito' }).click()
  await page.getByPlaceholder(/Buscar/).last().fill(less.number)
  await page.getByText(less.number, { exact: true }).first().click()
  const credit = page.getByRole('dialog', { name: T.es.note })
  await expect(credit.locator('.sales-totals')).toContainText('Importe $2.00 · Descuento por paquete −$1.00', { timeout: 30_000 })
  await expect(credit.locator('.sales-totals')).toContainText(/Subtotal \$1\.00/)
  await tableFits(credit, `tabla de la nota ${device}`)
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, `nota-es-${device}`, credit)

  // una nota a mano sobre la primera factura: dice el descuento de la línea y no estima más del neto
  await page.goto(`/money/billing?q=${first.invoice.number}`)
  await page.getByText(first.invoice.number, { exact: true }).first().click()
  await page.getByRole('dialog', { name: T.es.invoice }).getByRole('button', { name: 'Crear nota de crédito' }).click()
  const editor = page.getByRole('dialog', { name: 'Nueva nota de crédito' })
  await expect(editor.getByText('Descuento por paquete −$1.00 · se cobró $7.00')).toBeVisible({ timeout: 30_000 })
  await expect(editor.locator('.sales-totals')).toContainText('$7.00')
  expect(await noHScroll(page)).toBe(true)
  await fits(editor.locator('.credit-lines > li').first(), `línea de la nota a mano ${device}`)
  if (isMobile) await shot(page, `nota-nueva-es-${device}`, editor.locator('.credit-lines'), { view: true })
})

test('Ajustes de QuickBooks: el ítem y la cuenta del descuento', async ({ page, isMobile }) => {
  await login(page)
  await page.goto('/system/settings?tab=operation')
  const item = page.getByLabel('Ítem de descuento')
  if (!(await item.isVisible().catch(() => false))) await page.getByRole('tab', { name: 'Operación' }).click()
  await expect(item).toBeVisible({ timeout: 30_000 })
  await expect(item).toHaveAttribute('maxlength', '31')
  await expect(page.getByLabel('Cuenta de descuentos')).toHaveAttribute('maxlength', '159')
  await expect(item).not.toHaveValue('')
  await item.scrollIntoViewIfNeeded()
  expect(await noHScroll(page)).toBe(true)
  await expect(page.getByText(/^El descuento por paquete de una oferta sale en la factura de QuickBooks/)).toBeVisible()
  if (!isMobile) {
    await page.locator('.kemi-fab, [class*="kemi-bubble"]').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')))
    await item.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const b = (await page.locator('fieldset.set-fs .r2', { has: item }).boundingBox())!
    await page.screenshot({ path: `${IMG_DIR}precio-paquete-pedido-quickbooks-es-escritorio.png`, clip: { x: b.x - 12, y: b.y - 34, width: b.width + 24, height: b.height + 120 }, animations: 'disabled', caret: 'hide' })
  }
})
