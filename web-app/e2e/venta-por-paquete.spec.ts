// 2026-12-15 (requerimiento 6 del plan de ventas y rutas) y 2026-12-30 (parte 2 de docs/empaques-y-venta-por-paquete-diseno.md, §9.2) — venta por paquete en el PEDIDO
// GUIADO contra el API real (SIN correo: Brevo__ApiKey vacía). La regla va con el PRECIO (ficha o lista) y no depende de ningún empaque: los productos se crean sin empaque
// de recibo y, en V4, con uno de despacho distinto. Datos por API; cada recorrido retoma un borrador sin productos en el paso Productos.
//   1) lo de siempre: el servidor rechaza 2 (400 exacto), el aviso en rojo bajo la fila, «Siguiente» no avanza, el carrito, y 12 se guarda · V14 «Paquetes» y «Unidades»
//   amarradas y + / − de 6 en 6 · V15 sin regla, una sola casilla · V5 y V5b la regla sale de donde sale el precio y cambia al cambiar de cliente.
//   · las demás altas y ediciones de líneas: tarjeta de oferta, formulario completo y «Modificar la orden», con las mismas dos casillas.
// Mide el alto del renglón, que nada se salga de su fila y que no haya desplazamiento horizontal (escritorio y 360 px); claro y oscuro, es/en en V14/V15.
// Capturas: docs/manual/frontend/img/paquete-*.png y venta-paquete-pedido-*.png. Al terminar se cancela lo sembrado y se desactivan las listas.
// Correr: API_URL=http://localhost:<api> npx playwright test venta-por-paquete.spec --no-deps --workers=1 --trace off --output test-results-pedido
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'

import { API_URL, IMG_DIR, LETTERS, apiHeaders, createClient, createConsignee, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(240_000)

const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function shot(page: Page, name: string, target: Locator) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.mouse.move(0, 0)
  await page.locator('.kemi-fab, [class*="kemi-bubble"]').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')))
  await target.scrollIntoViewIfNeeded()
  await target.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await page.waitForTimeout(300)
  await target.screenshot({ path: `${IMG_DIR}${name}-oscuro.png`, animations: 'disabled', caret: 'hide' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await page.waitForTimeout(150)
}

test('Venta por paquete: el aviso en rojo bajo la fila, no avanza hasta corregir y la casilla del producto', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const tag = `${LETTERS}${isMobile ? 'M' : 'D'}`
  const sku = `PAQ-${tag}`
  const product = await ok<{ product: { publicId: string; sellByPack?: boolean; salePackQty?: number; packQty?: number | null } }>(request.post(`${API_URL}/api/v1/products`, {
    headers, data: { sku, name: 'Guantes de nitrilo (paquete de 6)', brand: 'Paquete E2E', sellByPack: true, salePackQty: 6, salePrice: 4.5 },
  }), 'producto por paquete')
  expect(product.product).toMatchObject({ sellByPack: true, salePackQty: 6 })
  expect(product.product.packQty ?? null).toBeNull()   // V3: sin empaque, la regla funciona
  const client = await createClient(request, headers, `Farmacia paquete ${tag}`)
  await createConsignee(request, headers, client.publicId, `Farmacia paquete ${tag}`)
  const draft = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers, data: { clientPublicId: client.publicId, step: 'CLIENT' } }), 'borrador')

  // el servidor también lo exige: 2 no es múltiplo de 6 (400 con el mensaje exacto)
  const bad = await request.patch(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers, data: { lines: [{ productPublicId: product.product.publicId, quantity: 2 }], step: 'PRODUCTS' } })
  expect(bad.status()).toBe(400)
  expect(await bad.text()).toContain(`La cantidad de ${sku} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.`)

  await login(page)
  await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })
  await page.getByPlaceholder('Buscar por SKU o nombre').fill(sku)
  const qty = page.getByRole('textbox', { name: `Unidades de ${sku}` }).first()
  const row = page.locator('li.wz-prod', { has: qty })
  await expect(row.getByText('Paquete de 6', { exact: true })).toBeVisible()
  const plain = (await row.boundingBox())!

  await qty.fill('2')
  const alert = row.getByRole('alert')
  await expect(alert).toHaveText(`La cantidad de ${sku} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.`)
  // medidas: el renglón crece solo lo del aviso (una o dos líneas) y nada se sale de la pantalla
  const withError = (await row.boundingBox())!
  expect(plain.height).toBeLessThan(isMobile ? 280 : 110)   // a 360 px la cantidad y el precio van debajo del nombre
  expect(withError.height).toBeGreaterThan(plain.height)
  const alertBox = (await alert.boundingBox())!
  // el aviso ocupa una línea en escritorio y hasta tres a 360 px (el renglón crece además por el aviso de backorder: el producto no tiene existencia)
  expect(alertBox.height).toBeLessThan(isMobile ? 70 : 30)
  expect(alertBox.x + alertBox.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1)
  expect(await noHScroll(page)).toBe(true)
  if (isMobile) {
    // a 360 px el carrito fijo tapa el pie de la pantalla: el renglón al centro y la captura de lo que se ve (el aviso completo, encima del carrito)
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(200)
    const footer = await page.locator('.wz-foot, .wz-cart').first().boundingBox()
    const ab = (await alert.boundingBox())!
    if (footer) expect(ab.y + ab.height).toBeLessThanOrEqual(footer.y + 1)
    await shot(page, 'paquete-error-movil', page.locator('body'))
  } else await shot(page, 'paquete-error', row)

  // «Siguiente» no avanza: el aviso del paso
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Hay cantidades que no son múltiplo de su paquete: corríjalas (el detalle sale en rojo bajo cada producto).')).toBeVisible()
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible()

  // el carrito: el paquete en chico y el mismo aviso
  await page.getByRole('button', { name: /Carrito: 1 producto/ }).click()
  const region = page.getByRole('region', { name: 'Carrito' })
  const cartLine = region.locator('li', { hasText: sku })
  await expect(cartLine.getByText('Paquete de 6', { exact: true })).toBeVisible()
  await expect(cartLine.getByRole('alert')).toContainText('debe ser múltiplo de 6')
  expect(await noHScroll(page)).toBe(true)
  if (!isMobile) await shot(page, 'paquete-carrito', cartLine)

  // corregido a 12: sin aviso, avanza y el borrador queda con 12
  await qty.fill('12')
  await expect(row.getByRole('alert')).toHaveCount(0)
  if (!isMobile) await shot(page, 'paquete-ok', row)
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })
  const saved = await ok<{ lines: { productPublicId: string; qtyOrdered: number }[] }>(request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }), 'borrador guardado')
  expect(saved.lines.find((l) => l.productPublicId === product.product.publicId)?.qtyOrdered).toBe(12)

  // la ficha del producto: la casilla sigue marcada, ahora con sus propias unidades (sus capturas y su recorrido: venta-por-paquete-precios.spec.ts)
  if (!isMobile) {
    await page.goto(`/warehouse/products/${product.product.publicId}`)
    const sbp = page.getByRole('dialog').getByRole('switch', { name: 'Se vende solo por paquete' })
    await expect(sbp).toBeChecked({ timeout: 20_000 })
    await expect(page.getByRole('dialog').getByText('En los pedidos se pide de 6 en 6.')).toBeVisible()
    await page.keyboard.press('Escape')
  }

  // limpieza: el borrador de prueba se cancela
  await request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/cancel`, { headers, data: {} })
})

// ---------------------------------------------------------------- V14, V15, V5 y V5b (2026-12-30)

const T = {
  es: { step: 'Paso 2 de 4: Productos', search: 'Buscar por SKU o nombre', packs: 'Paquetes', units: 'Unidades', of: 'de', qty: 'Cantidad de', more: 'Agregar un paquete de', less: 'Quitar un paquete de', packOf: 'Paquete de 6',
    error: (sku: string) => `La cantidad de ${sku} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.`, cart: /^Carrito:/, cartTitle: 'Carrito', next: 'Siguiente', delivery: 'Paso 3 de 4: Entrega' },
  en: { step: 'Step 2 of 4: Products', search: 'Search by SKU or name', packs: 'Packs', units: 'Units', of: 'of', qty: 'Quantity of', more: 'Add one pack of', less: 'Remove one pack of', packOf: 'Pack of 6',
    error: (sku: string) => `The quantity of ${sku} must be a multiple of 6 (pack of 6 units). For example: 6, 12, 18.`, cart: /^Cart:/, cartTitle: 'Cart', next: 'Next', delivery: 'Step 3 of 4: Delivery' },
} as const

type Headers = Record<string, string>
const newProduct = async (request: APIRequestContext, headers: Headers, data: object) =>
  (await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data }), 'producto')).product.publicId

/** Lista de precios publicada con un renglón, para todos o para un cliente. */
async function priceList(request: APIRequestContext, headers: Headers, name: string, item: object, client?: string) {
  const url = `${API_URL}/api/v1/price-lists`
  const { publicId } = await ok<{ publicId: string }>(request.post(url, { headers, data: { name, validFrom: tenantDay(-10), appliesToAll: !client } }), 'lista')
  await ok(request.post(`${url}/${publicId}/items`, { headers, data: { items: [item] } }), 'renglón')
  if (client) await ok(request.post(`${url}/${publicId}/clients`, { headers, data: { clientPublicIds: [client] } }), 'cliente de la lista')
  await ok(request.post(`${url}/${publicId}/publish`, { headers, data: {} }), 'publicar')
  return publicId
}

/** Nada de la fila se sale por la derecha ni se pisa con lo de al lado, y las casillas no salen blancas en el tema oscuro. */
async function rowFits(row: Locator, what: string) {
  const bad = await row.evaluate((el) => {
    const out: string[] = []
    const box = el.getBoundingClientRect()
    const cells = Array.from(el.children).filter((c) => c.getBoundingClientRect().width > 0)
    for (const n of Array.from(el.querySelectorAll('*'))) {
      const b = n.getBoundingClientRect()
      if (b.width > 0 && (b.right > box.right + 1 || b.left < box.left - 1)) out.push(`${n.tagName}.${n.getAttribute('class') ?? ''} se sale`)
    }
    for (let i = 0; i < cells.length; i++)
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i].getBoundingClientRect()
        const b = cells[j].getBoundingClientRect()
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${cells[i].className} pisa ${cells[j].className}`)
      }
    // lo escrito cabe en su casilla
    for (const i of Array.from(el.querySelectorAll('.opq input, .wz-qty'))) if (i.scrollWidth > i.clientWidth + 1) out.push(`${i.getAttribute('aria-label')} no cabe`)
    return out
  })
  expect(bad, what).toEqual([])
}

/** Captura de lo que se ve (o de un bloque) en claro y en oscuro, sin el botón flotante; en oscuro ninguna casilla queda blanca. */
async function pair(page: Page, name: string, target: Locator, view: boolean) {
  mkdirSync(IMG_DIR, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  await page.locator('.kemi-fab, [class*="kemi-bubble"]').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = 'hidden')))
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.mouse.move(0, 0)
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), theme)
    await page.waitForTimeout(300)
    if (theme === 'dark') expect(await target.locator('input:visible').evaluateAll((els) => els.filter((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 255, 255)').length), `${name}: casillas blancas en oscuro`).toBe(0)
    await (view ? page : target).screenshot({ path: `${IMG_DIR}venta-paquete-pedido-${name}${theme === 'dark' ? '-oscuro' : ''}.png`, animations: 'disabled', caret: 'hide' })
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
}

for (const lang of ['es', 'en'] as const) {
  const x = T[lang]

  test(`V14 y V15 (${lang}): «${x.packs}» y «${x.units}» amarradas; sin regla, una sola casilla`, async ({ page, request, isMobile }) => {
    const headers = await apiHeaders(request)
    const device = isMobile ? 'movil' : 'escritorio'
    const tag = `${LETTERS}${lang.toUpperCase()}${isMobile ? 'M' : 'D'}`
    const sku = `VPQ-${tag}-A`
    const loose = `VPQ-${tag}-B`
    const name = lang === 'es' ? 'Guantes de nitrilo talla M' : 'Nitrile gloves size M'
    // V4: el empaque de despacho (paleta de 480) no tiene que ver con la regla de venta (de 6 en 6); el de B es solo ayuda y no obliga
    const stocked = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
    const main = stocked.find((w) => w.code === 'ALM-01')!.publicId
    const id = await newProduct(request, headers, { sku, name, brand: 'Paquete E2E', sellByPack: true, salePackQty: 6, salePrice: 2, dispatchPackUom: 'PALLET', dispatchPackQty: 480 })
    const idB = await newProduct(request, headers, { sku: loose, name: lang === 'es' ? 'Vendas elásticas' : 'Elastic bandages', brand: 'Paquete E2E', salePrice: 1.5, dispatchPackUom: 'BOX', dispatchPackQty: 12 })
    // con existencia en el almacén principal: sin avisos de backorder que alarguen el renglón
    for (const productPublicId of [id, idB])
      await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId, warehousePublicId: main, binId: 2, quantity: 240, reason: 'FOUND', notes: 'e2e venta por paquete' } }), 'existencia')
    const client = await createClient(request, headers, `Farmacia VPQ ${tag}`)
    await createConsignee(request, headers, client.publicId, `Farmacia VPQ ${tag}`)
    const draft = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers, data: { clientPublicId: client.publicId, step: 'CLIENT' } }), 'borrador')

    await login(page)
    await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
    await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
    await expect(page.getByText(x.step)).toBeVisible({ timeout: 30_000 })
    await page.getByPlaceholder(x.search).fill(`VPQ-${tag}`)
    const list = page.locator('.wz-prods')
    const row = page.locator('li.wz-prod', { hasText: sku })
    const packs = row.getByRole('textbox', { name: `${x.packs} ${x.of} ${sku}` })
    const units = row.getByRole('textbox', { name: `${x.units} ${x.of} ${sku}` })
    const plus = row.getByRole('button', { name: `${x.more} ${name}` })
    const minus = row.getByRole('button', { name: `${x.less} ${name}` })
    await expect(row.getByText(x.packOf, { exact: true })).toBeVisible()
    await expect(row.getByText(x.packs, { exact: true })).toBeVisible()
    await expect(row.getByText(x.units, { exact: true })).toBeVisible()
    const both = async (p: string, u: string) => {
      await expect(packs).toHaveValue(p)
      await expect(units).toHaveValue(u)
    }

    // V15: una sola casilla, sin anuncio de paquete
    const looseRow = page.locator('li.wz-prod', { hasText: loose })
    const single = looseRow.getByRole('textbox', { name: `${x.qty} ${loose}` })
    await expect(looseRow.locator('.opq')).toHaveCount(0)
    await expect(looseRow.locator('.wz-pack')).toHaveCount(0)

    // V14: al agregarlo 1 y 6; el + / − va de 6 en 6
    await expect(minus).toBeDisabled()
    await plus.click()
    await both('1', '6')
    await plus.click()
    await both('2', '12')
    await minus.click()
    await both('1', '6')
    await packs.fill('2')
    await both('2', '12')
    await units.fill('18')
    await both('3', '18')
    await expect(row.getByRole('alert')).toHaveCount(0)
    await single.fill('5')
    await expect(looseRow.getByRole('alert')).toHaveCount(0)
    // el precio sigue por unidad: 18 × $2.00 + 5 × $1.50
    await expect(page.getByRole('button', { name: x.cart })).toContainText('$43.50')

    expect((await row.boundingBox())!.height).toBeLessThan(isMobile ? 230 : 110)
    await rowFits(row, `V14 ${lang} ${device}`)
    await rowFits(looseRow, `V15 ${lang} ${device}`)
    expect(await noHScroll(page)).toBe(true)
    await pair(page, `lista-${lang}-${device}`, isMobile ? row : list, isMobile)

    // 7 unidades: el mismo mensaje del servidor
    await units.fill('7')
    await expect(row.getByRole('alert')).toHaveText(x.error(sku))
    await expect(packs).toHaveValue('')
    await rowFits(row, `V14 error ${lang} ${device}`)
    expect(await noHScroll(page)).toBe(true)
    await pair(page, `error-${lang}-${device}`, row, isMobile)
    await plus.click()   // desde 7, al múltiplo de al lado
    await both('2', '12')

    // el carrito: las mismas casillas; el − no baja del primer paquete
    await page.getByRole('button', { name: x.cart }).click()
    const region = page.getByRole('region', { name: x.cartTitle })
    const line = region.locator('li.wz-cart-line', { hasText: sku })
    await line.getByRole('textbox', { name: `${x.packs} ${x.of} ${sku}` }).fill('1')
    await both('1', '6')
    await expect(line.getByRole('button', { name: `${x.less} ${name}` })).toBeDisabled()
    await line.getByRole('button', { name: `${x.more} ${name}` }).click()
    await line.getByRole('button', { name: `${x.more} ${name}` }).click()
    await both('3', '18')
    await rowFits(line, `carrito ${lang} ${device}`)
    await rowFits(region.locator('li.wz-cart-line', { hasText: loose }), `carrito sin regla ${lang} ${device}`)
    expect(await noHScroll(page)).toBe(true)
    await pair(page, `carrito-${lang}-${device}`, isMobile ? line : region, isMobile)

    await page.getByRole('button', { name: x.next, exact: true }).click()
    await expect(page.getByText(x.delivery)).toBeVisible({ timeout: 30_000 })
    const saved = await ok<{ lines: { productPublicId: string; qtyOrdered: number; unitPrice: number }[] }>(request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }), 'borrador guardado')
    expect(saved.lines.find((l) => l.productPublicId === id)).toMatchObject({ qtyOrdered: 18, unitPrice: 2 })
    await request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/cancel`, { headers, data: {} })
  })
}

test('V5 y V5b: la regla sale de donde sale el precio y cambia al cambiar de cliente', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const tag = `${LETTERS}V5${isMobile ? 'M' : 'D'}`
  const sku = `VPQ-${tag}`
  const id = await newProduct(request, headers, { sku, name: 'Mascarillas de tres capas', brand: 'Paquete E2E', salePrice: 5 })
  // dos clientes con su lista SIN regla: a $2.00 gana la general (V5); a $1.70 gana la suya (V5b)
  const a = await createClient(request, headers, `Clínica Alta ${tag}`)
  const b = await createClient(request, headers, `Clínica Baja ${tag}`)
  const lists = [
    await priceList(request, headers, `General ${tag}`, { productPublicId: id, price: 1.8, sellByPack: true, salePackQty: 6 }),
    await priceList(request, headers, `Alta ${tag}`, { productPublicId: id, price: 2 }, a.publicId),
    await priceList(request, headers, `Baja ${tag}`, { productPublicId: id, price: 1.7 }, b.publicId),
  ]
  const draft = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers, data: { clientPublicId: a.publicId, step: 'CLIENT' } }), 'borrador')
  try {
    await login(page)
    await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
    await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })
    const search = page.getByPlaceholder('Buscar por SKU o nombre')
    await search.fill(sku)
    const row = page.locator('li.wz-prod', { hasText: sku })
    // V5: $1.80 de la lista general y de 6 en 6
    await expect(row.locator('.mono', { hasText: '$1.80' })).toBeVisible()
    await row.getByRole('textbox', { name: `Paquetes de ${sku}` }).fill('2')
    await expect(row.getByRole('textbox', { name: `Unidades de ${sku}` })).toHaveValue('12')
    await expect(page.getByRole('button', { name: /^Carrito:/ })).toContainText('$21.60')

    // V5b: el mismo pedido para el otro cliente: $1.70 y suelto; la cantidad escrita se queda
    await page.getByRole('button', { name: 'Atrás' }).click()
    await page.getByRole('button', { name: 'Cambiar cliente' }).click()
    await page.getByRole('searchbox', { name: 'Buscar cliente' }).fill(b.name)
    await page.getByRole('list', { name: 'Clientes encontrados' }).getByRole('button', { name: new RegExp(b.name) }).click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })
    await search.fill(sku)
    await expect(row.locator('.mono', { hasText: '$1.70' })).toBeVisible()
    await expect(row.locator('.opq')).toHaveCount(0)
    const single = row.getByRole('textbox', { name: `Cantidad de ${sku}` })
    await expect(single).toHaveValue('12')
    await expect(page.getByRole('button', { name: /^Carrito:/ })).toContainText('$20.40')
    await single.fill('7')
    await expect(row.getByRole('alert')).toHaveCount(0)
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })
    const saved = await ok<{ lines: { qtyOrdered: number; unitPrice: number }[] }>(request.get(`${API_URL}/api/v1/sales-orders/${draft.publicId}`, { headers }), 'borrador guardado')
    expect(saved.lines[0]).toMatchObject({ qtyOrdered: 7, unitPrice: 1.7 })
  } finally {
    await request.post(`${API_URL}/api/v1/sales-orders/${draft.publicId}/cancel`, { headers, data: {} })
    for (const l of lists) await request.post(`${API_URL}/api/v1/price-lists/${l}/deactivate`, { headers, data: {} })
  }
})

test('Las mismas dos casillas en la tarjeta de oferta, el formulario completo y «Modificar la orden»', async ({ page, request, isMobile }) => {
  const headers = await apiHeaders(request)
  const device = isMobile ? 'movil' : 'escritorio'
  const tag = `${LETTERS}F${isMobile ? 'M' : 'D'}`
  const sku = `VPQ-${tag}-A`
  const other = `VPQ-${tag}-B`
  const name = 'Guantes de nitrilo talla L'
  const id = await newProduct(request, headers, { sku, name, brand: 'Paquete E2E', salePrice: 5 })
  await newProduct(request, headers, { sku: other, name: 'Gasas estériles', brand: 'Paquete E2E', sellByPack: true, salePackQty: 12, salePrice: 1 })
  const client = await createClient(request, headers, `Farmacia VPF ${tag}`)
  const consignee = await createConsignee(request, headers, client.publicId, `Farmacia VPF ${tag}`)
  // la oferta ($2.50) no gana: se cobra la lista general ($1.80), que exige paquete de 6; la tarjeta lleva esa regla
  const list = await priceList(request, headers, `General ${tag}`, { productPublicId: id, price: 1.8, sellByPack: true, salePackQty: 6 })
  const offers = `${API_URL}/api/v1/offers`
  const { publicId: offer } = await ok<{ publicId: string }>(request.post(offers, { headers, data: { name: `Oferta ${tag}`, validFrom: tenantDay(-2), validTo: tenantDay(10), audienceMode: 'ALL' } }), 'oferta')
  await ok(request.post(`${offers}/${offer}/items`, { headers, data: { items: [{ productPublicId: id, price: 2.5 }] } }), 'renglón de la oferta')
  await ok(request.post(`${offers}/${offer}/publish`, { headers, data: {} }), 'publicar oferta')
  const url = `${API_URL}/api/v1/sales-orders`
  const draft = await ok<{ publicId: string; number: string }>(request.post(url, { headers, data: { clientPublicId: client.publicId, step: 'CLIENT' } }), 'borrador')
  const packsOf = (box: Locator, code: string) => box.getByRole('textbox', { name: `Paquetes de ${code}` })
  const unitsOf = (box: Locator, code: string) => box.getByRole('textbox', { name: `Unidades de ${code}` })
  try {
    await login(page)
    await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
    await page.getByPlaceholder('Buscar por SKU o nombre').fill(sku)
    const card = page.locator('li.wz-offer', { hasText: sku })
    await card.getByRole('button', { name: `Agregar un paquete de ${name}` }).click()
    await expect(packsOf(card, sku)).toHaveValue('1')
    await unitsOf(card, sku).fill('1200')
    await expect(packsOf(card, sku)).toHaveValue('200')
    await rowFits(card, `oferta ${device}`)
    expect(await noHScroll(page)).toBe(true)
    // en el teléfono el carrito fijo taparía el pie de la tarjeta en la foto (solo durante la captura)
    const foot = (v: string) => page.locator('.wz-foot').evaluate((e, x) => ((e as HTMLElement).style.visibility = x), v)
    await foot('hidden')
    await pair(page, `oferta-es-${device}`, card, false)
    await foot('')
    await unitsOf(card, sku).fill('12')
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })

    // el formulario completo, con ese mismo borrador
    await page.goto(`/sales-orders?order=${draft.publicId}`)
    const form = page.getByRole('dialog').first()
    await expect(unitsOf(form, sku)).toHaveValue('12', { timeout: 30_000 })
    await unitsOf(form, sku).fill('7')
    const text = `La cantidad de ${sku} debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.`
    await expect(form.locator('.sales-line').getByRole('alert')).toHaveText(text)
    const line = form.locator('.sales-line')
    await rowFits(line, `formulario ${device}`)
    expect(await noHScroll(page)).toBe(true)
    await pair(page, `formulario-es-${device}`, line, false)
    await form.getByRole('button', { name: 'Guardar borrador' }).click()
    await expect(form.getByText(text)).toHaveCount(2)   // no se guarda: el mismo mensaje al pie
    await packsOf(form, sku).fill('3')
    await form.getByRole('button', { name: 'Guardar borrador' }).click()
    await expect(form).toBeHidden({ timeout: 30_000 })

    // solicitada: «Modificar la orden»
    await ok(request.patch(`${url}/${draft.publicId}`, { headers, data: { consigneePublicId: consignee.publicId } }), 'consignatario')
    await ok(request.post(`${url}/${draft.publicId}/request`, { headers, data: { allowBackorder: true } }), 'solicitar')
    await page.goto(`/sales-orders?order=${draft.publicId}`)
    await page.getByRole('button', { name: 'Modificar orden', exact: true }).first().click()
    const dlg = page.getByRole('dialog', { name: /^Modificar la orden/ })
    await expect(unitsOf(dlg, sku)).toHaveValue('18', { timeout: 30_000 })
    await expect(packsOf(dlg, sku)).toHaveValue('3')
    await dlg.getByRole('combobox', { name: 'Agregar un producto' }).fill(other)
    await page.getByRole('option', { name: new RegExp(other) }).first().click()
    await expect(unitsOf(dlg, other)).toHaveValue('12')   // arranca en un paquete
    await expect(packsOf(dlg, other)).toHaveValue('1')
    await unitsOf(dlg, sku).fill('7')
    await expect(dlg.getByRole('alert')).toHaveText(text)
    await expect(dlg.getByRole('button', { name: 'Siguiente' })).toBeDisabled()
    for (const l of await dlg.locator('li.soc-line').all()) await rowFits(l, `modificar ${device}`)
    expect(await noHScroll(page)).toBe(true)
    await pair(page, `modificar-es-${device}`, dlg.locator('li.soc-line').first(), true)
    await packsOf(dlg, sku).fill('4')
    await expect(unitsOf(dlg, sku)).toHaveValue('24')
    await expect(dlg.getByRole('button', { name: 'Siguiente' })).toBeEnabled()
  } finally {
    await request.post(`${url}/${draft.publicId}/cancel`, { headers, data: {} })
    await request.post(`${offers}/${offer}/deactivate`, { headers, data: {} })
    await request.post(`${API_URL}/api/v1/price-lists/${list}/deactivate`, { headers, data: {} })
  }
})
