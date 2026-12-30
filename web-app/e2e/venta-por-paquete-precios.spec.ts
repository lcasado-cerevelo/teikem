// 2026-12-30 — Parte 2 de «Empaques y venta por paquete»: la regla y el ajuste de precio en las pantallas de PRECIOS, contra el API real de pruebas (SIN correo).
// Casos de docs/empaques-y-venta-por-paquete-diseno.md §9.2, en español e inglés, claro y oscuro, escritorio y 360 px:
//   V12 la ficha del producto: la casilla ya no está en «Empaque», va junto al precio de venta con sus propias unidades · V13 lista de precios: casilla y cantidad por
//   renglón; la cantidad se habilita con la casilla; al agregar propone la regla de la ficha · P9 «Precio más bajo» / «Precio del cliente» / «Precio de la cadena»: se ve,
//   se guarda, se recuerda y el pedido siguiente ya usa el precio que toca · P10 la oferta avisa a quién no le aplica; y el aviso OWN_ABOVE_GENERAL.
// Capturas: docs/manual/frontend/img/venta-paquete-precios-*.png. Al terminar se desactivan las listas y ofertas de la corrida.
// Correr: API_URL=http://localhost:<api> npx playwright test venta-por-paquete-precios --no-deps --workers=1 --trace off --output test-results-precios
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(240_000)

const L = {
  es: {
    prices: 'Precios', packaging: 'Empaque', sell: 'Se vende solo por paquete', qty: 'Unidades del paquete de venta', required: 'Indique cuántas unidades trae el paquete de venta.',
    multiples: 'En los pedidos se pide de 6 en 6.', save: 'Guardar', cancel: 'Cancelar', close: 'Cerrar', product: 'Producto o kit', price: 'Precio', add: 'Agregar',
    fromCard: 'Es la regla de la ficha del producto', special: 'Precios especiales', clientLabel: 'Precio que se le da al cliente', chainLabel: 'Precio que se les da a los clientes de la cadena',
    lowest: 'Precio más bajo', clientOwn: 'Precio del cliente', chainOwn: 'Precio de la cadena', saved: 'Precio que se le da guardado.', addSpecial: 'Agregar precio especial', pack6: 'Paquete de 6',
    above: (sku: string) => `Precio propio más caro que la lista general: ${sku} a $12.00 y en la lista general a $10.00. Se cobra el precio propio, como dice la ficha.`,
    edit: 'Cambiar precio', warnings: 'Avisos (no impiden guardar)', offer: (sku: string) => `La oferta no les aplica en ${sku} a estos clientes o cadenas: se les cobra el precio de su lista, como dice su ficha.`,
    owner: { client: 'Cliente', chain: 'Cadena' },
  },
  en: {
    prices: 'Prices', packaging: 'Packaging', sell: 'Sold by pack only', qty: 'Units per sale pack', required: 'Specify how many units the sale pack contains.',
    multiples: 'On orders it is ordered 6 at a time.', save: 'Save', cancel: 'Cancel', close: 'Close', product: 'Product or kit', price: 'Price', add: 'Add',
    fromCard: "This is the rule on the product's page", special: 'Special prices', clientLabel: 'Price given to the client', chainLabel: "Price given to the chain's clients",
    lowest: 'Lowest price', clientOwn: 'Client price', chainOwn: 'Chain price', saved: 'Price setting saved.', addSpecial: 'Add special price', pack6: 'Pack of 6',
    above: (sku: string) => `Own price higher than the general list: ${sku} at $12.00 and on the general list at $10.00. The own price is charged, as the record says.`,
    edit: 'Change price', warnings: 'Warnings (they do not block saving)', offer: (sku: string) => `The offer does not apply on ${sku} to these clients or chains: they are charged the price on their list, as their record says.`,
    owner: { client: 'Client', chain: 'Chain' },
  },
} as const
type Lang = keyof typeof L

const IMG = 'venta-paquete-precios-'

const setLang = (page: Page, lang: Lang) => page.evaluate((l) => {
  localStorage.setItem('teikem.lang', l)
  Object.keys(localStorage).filter((k) => k.startsWith('teikem.panel.special-prices')).forEach((k) => localStorage.removeItem(k))
}, lang)

/** Captura en claro y en oscuro; antes comprueba que la página no se desplaza de lado y que nada del objetivo se sale de su ancho. */
async function shot(page: Page, name: string, target: Locator, view = false) {
  mkdirSync(IMG_DIR, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  // Kemi flota encima de la esquina y un panel más alto que la ventana sale cortado: fuera de la foto y ventana alta
  await page.addStyleTag({ content: '.kemi{display:none !important}' })
  const size = page.viewportSize()!
  if (!view) await page.setViewportSize({ width: size.width, height: 1700 })
  await target.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: scroll horizontal de la página`).toBeLessThanOrEqual(1)
  const over = await target.evaluate((el) => {
    const right = el.getBoundingClientRect().right + 1
    return Array.from(el.querySelectorAll('input:not([type=checkbox]), select, label, p, .chip')).filter((x) => x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().right > right && !x.closest('.tw')).map((x) => x.outerHTML.slice(0, 120))
  })
  expect(over, `${name}: se sale de su bloque`).toEqual([])
  await page.mouse.move(0, 0)
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), theme)
    await page.waitForTimeout(250)
    await (view ? page : target).screenshot({ path: `${IMG_DIR}${IMG}${name}${theme === 'dark' ? '-oscuro' : ''}.png`, animations: 'disabled', caret: 'hide' })
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  if (!view) await page.setViewportSize(size)
}

type Headers = Record<string, string>
interface Rule { sellByPack?: boolean; salePackQty?: number | null }

async function newProduct(request: APIRequestContext, headers: Headers, sku: string, extra: object = {}) {
  return (await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku, name: `Guantes de nitrilo ${sku}`, trackingType: 'NONE', salePrice: 15, ...extra } }), sku)).product.publicId
}

/** Lista general publicada con sus renglones. */
async function generalList(request: APIRequestContext, headers: Headers, name: string, items: object[]) {
  const list = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/price-lists`, { headers, data: { name, validFrom: tenantDay(-10), appliesToAll: true } }), 'lista')
  await ok(request.post(`${API_URL}/api/v1/price-lists/${list.publicId}/items`, { headers, data: { items } }), 'renglones')
  await ok(request.post(`${API_URL}/api/v1/price-lists/${list.publicId}/publish`, { headers }), 'publicar')
  return list.publicId
}

/** Lo que cobraría el pedido siguiente de ese cliente. */
async function catalogPrice(request: APIRequestContext, headers: Headers, client: string, sku: string) {
  const catalog = await ok<{ brands: { products: { sku: string; price?: number; priceSource?: string }[] }[] }>(request.get(`${API_URL}/api/v1/sales-orders/catalog?clientPublicId=${client}`, { headers }), 'catálogo')
  const p = catalog.brands.flatMap((b) => b.products).find((x) => x.sku === sku)
  return { price: p?.price, source: p?.priceSource }
}

for (const lang of ['es', 'en'] as const) {
  const x = L[lang]

  test(`V12 (${lang}): la venta por paquete en la ficha del producto va con el precio`, async ({ page, request, isMobile }) => {
    const headers = await apiHeaders(request)
    const device = isMobile ? 'movil' : 'escritorio'
    const publicId = await newProduct(request, headers, `VPP-${LETTERS}-V12${lang.toUpperCase()}${isMobile ? 'M' : 'D'}`)
    await login(page)
    await setLang(page, lang)
    await page.goto(`/warehouse/products/${publicId}`) // la ficha abre el editor sola
    const dlg = page.getByRole('dialog').first()
    const block = dlg.getByRole('region', { name: x.prices, exact: true })
    const sell = block.getByRole('switch', { name: x.sell })
    const qty = block.getByRole('spinbutton', { name: x.qty })
    await expect(sell).toBeEnabled({ timeout: 30_000 }) // sin empaque de recibo
    await expect(dlg.getByRole('region', { name: x.packaging, exact: true }).getByRole('switch', { name: x.sell })).toHaveCount(0)
    await expect(qty).toBeDisabled()
    await sell.click()
    await expect(qty).toBeEnabled()
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    await expect(block.getByText(x.required)).toBeVisible()
    await qty.fill('6')
    await expect(block.getByText(x.multiples)).toBeVisible()
    await shot(page, `producto-${lang}-${device}`, block)
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/products/${publicId}`))
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    expect((await saved).ok()).toBeTruthy()
    const p = await ok<{ product: Rule }>(request.get(`${API_URL}/api/v1/products/${publicId}`, { headers }), 'producto')
    expect(p.product).toMatchObject({ sellByPack: true, salePackQty: 6 })
  })

  test(`V13 (${lang}): casilla y cantidad por renglón en la lista de precios`, async ({ page, request, isMobile }) => {
    const headers = await apiHeaders(request)
    const device = isMobile ? 'movil' : 'escritorio'
    const tag = `${LETTERS}-V13${lang.toUpperCase()}${isMobile ? 'M' : 'D'}`
    const a = `VPP-${tag}A`
    const b = `VPP-${tag}B`
    const idA = await newProduct(request, headers, a)
    await newProduct(request, headers, b, { sellByPack: true, salePackQty: 6 })
    const name = `Lista por paquete ${tag}`
    const list = await generalList(request, headers, name, [{ productPublicId: idA, price: 10 }])
    const items = async () => (await ok<{ items: ({ sku: string; price: number } & Rule)[] }>(request.get(`${API_URL}/api/v1/price-lists/${list}`, { headers }), 'lista')).items
    await login(page)
    await setLang(page, lang)
    await page.goto('/money/prices')
    await page.getByText(name).first().click()
    const dlg = page.getByRole('dialog', { name })
    const sell = dlg.getByRole('switch', { name: `${x.sell}: ${a}` })
    const qty = dlg.getByRole('textbox', { name: new RegExp(`^${x.qty} .*${a}$`) })
    await expect(sell).not.toBeChecked({ timeout: 30_000 })
    await expect(qty).toBeDisabled()
    await sell.click()
    await expect(qty).toBeEnabled()
    await expect(qty).toBeFocused()
    await qty.press('Tab')
    await expect(dlg.getByText(x.required)).toBeVisible()
    await qty.fill('12')
    await qty.press('Enter')
    await expect.poll(async () => (await items()).find((i) => i.sku === a)).toMatchObject({ price: 10, sellByPack: true, salePackQty: 12 })
    await expect(dlg.getByText(x.required)).toHaveCount(0)

    // agregar: propone la regla de la ficha
    await dlg.getByRole('combobox', { name: x.product }).fill(b)
    await page.getByRole('option', { name: new RegExp(b) }).click()
    await expect(dlg.getByRole('switch', { name: x.sell, exact: true })).toBeChecked()
    await expect(dlg.getByRole('textbox', { name: x.qty, exact: true })).toHaveValue('6')
    await expect(dlg.getByText(x.fromCard)).toBeVisible()
    await dlg.getByRole('textbox', { name: x.price, exact: true }).fill('9')
    await shot(page, `lista-agregar-${lang}-${device}`, dlg, true)
    await dlg.getByRole('button', { name: x.add, exact: true }).click()
    await expect(dlg.getByRole('switch', { name: `${x.sell}: ${b}` })).toBeChecked()
    expect((await items()).find((i) => i.sku === b)).toMatchObject({ price: 9, sellByPack: true, salePackQty: 6 })
    if (!isMobile) for (const row of await dlg.locator('tbody tr').all()) expect((await row.boundingBox())!.height, 'alto de la fila').toBeLessThanOrEqual(60)
    await sell.scrollIntoViewIfNeeded()
    await shot(page, `lista-${lang}-${device}`, dlg.getByRole('switch', { name: `${x.sell}: ${b}` }), true)

    // apagarla se guarda en seguida
    await sell.click()
    await expect(qty).toBeDisabled()
    await expect.poll(async () => (await items()).find((i) => i.sku === a)?.sellByPack).toBe(false)
    await ok(request.post(`${API_URL}/api/v1/price-lists/${list}/deactivate`, { headers }), 'desactivar lista')
  })

  test(`P9 y P10 (${lang}): el precio que se le da al cliente y a la cadena, y el aviso de la oferta`, async ({ page, request, isMobile }) => {
    const headers = await apiHeaders(request)
    const device = isMobile ? 'movil' : 'escritorio'
    const tag = `${LETTERS}-P9${lang.toUpperCase()}${isMobile ? 'M' : 'D'}`
    const sku = `VPP-${tag}`
    const product = await newProduct(request, headers, sku, { sellByPack: true, salePackQty: 6 })
    const clientName = `Farmacia Central ${tag}`
    const chainName = `Farmacias del Sur ${tag}`
    const client = (await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: clientName } }), 'cliente')).publicId
    const member = (await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name: `Farmacia de cadena ${tag}` } }), 'cliente de la cadena')).publicId
    const chain = (await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/client-chains`, { headers, data: { name: chainName } }), 'cadena')).publicId
    await ok(request.post(`${API_URL}/api/v1/client-chains/${chain}/clients`, { headers, data: { clientPublicIds: [member] } }), 'asignar')
    const list = await generalList(request, headers, `General ${tag}`, [{ productPublicId: product, price: 10 }])
    await ok(request.post(`${API_URL}/api/v1/special-prices/chains/${chain}`, { headers, data: { productPublicId: product, price: 12, validFrom: tenantDay(-5) } }), 'precio de la cadena')
    const offerName = `Oferta ${tag}`
    const offer = (await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/offers`, { headers, data: { name: offerName, validFrom: tenantDay(-5), validTo: tenantDay(20), audienceMode: 'ALL' } }), 'oferta')).publicId
    await ok(request.post(`${API_URL}/api/v1/offers/${offer}/items`, { headers, data: { items: [{ productPublicId: product, price: 8 }] } }), 'renglón de la oferta')

    await login(page)
    await setLang(page, lang)

    // ---- P9, cliente: por omisión el más bajo; se agrega su precio especial con la regla propuesta
    const openClient = async () => {
      await page.goto(`/catalog/clients?client=${client}`)
      await page.getByRole('heading', { name: x.special, exact: true }).click({ timeout: 30_000 })
      return page.locator('section, .panel').filter({ has: page.getByRole('heading', { name: x.special, exact: true }) }).last()
    }
    let panel = await openClient()
    const select = () => page.getByRole('combobox', { name: x.clientLabel })
    await expect(select()).toHaveValue('LOWEST')
    await expect(select().locator('option')).toHaveText([x.lowest, x.clientOwn])
    await panel.getByRole('combobox', { name: x.product }).fill(sku)
    await page.getByRole('option', { name: new RegExp(sku) }).click()
    await expect(panel.getByRole('switch', { name: x.sell })).toBeChecked()
    await expect(panel.getByRole('textbox', { name: x.qty })).toHaveValue('6')
    await panel.getByRole('textbox', { name: x.price, exact: true }).fill('12')
    await shot(page, `cliente-agregar-${lang}-${device}`, panel)
    await panel.getByRole('button', { name: x.addSpecial }).click()
    await expect(panel.getByText(x.pack6, { exact: true })).toBeVisible()
    expect(await catalogPrice(request, headers, client, sku)).toEqual({ price: 8, source: 'OFFER' })

    await select().selectOption('OWN')
    await panel.getByRole('button', { name: x.save, exact: true }).click()
    await expect(page.getByText(x.saved)).toBeVisible()
    await expect(panel.getByText(x.above(sku))).toBeVisible() // OWN_ABOVE_GENERAL
    expect(await catalogPrice(request, headers, client, sku)).toEqual({ price: 12, source: 'CLIENT_LIST' })
    await setLang(page, lang)
    panel = await openClient() // se recuerda al volver a abrir la ficha
    await expect(select()).toHaveValue('OWN')
    await expect(panel.getByText(x.above(sku))).toBeVisible()
    await shot(page, `cliente-${lang}-${device}`, panel)
    if (!isMobile) {
      // con el panel ancho la tabla es tabla: una línea por fila, sin desbordar
      const size = page.viewportSize()!
      await page.setViewportSize({ width: 1920, height: 1080 })
      const table = panel.getByRole('table', { name: x.special })
      await expect(table).toBeVisible()
      for (const row of await table.locator('tbody tr').all()) expect((await row.boundingBox())!.height, 'alto de la fila').toBeLessThanOrEqual(56)
      expect(await table.evaluate((el) => el.getBoundingClientRect().right - el.parentElement!.getBoundingClientRect().right), 'la tabla cabe en su panel').toBeLessThanOrEqual(1)
      await shot(page, `cliente-tabla-${lang}-${device}`, panel)
      await page.setViewportSize(size)
    }
    // cambiar el precio: la regla guardada se ve y la cantidad vacía no pasa
    await panel.getByRole('button', { name: x.edit }).click()
    const edit = page.getByRole('dialog')
    await expect(edit.getByRole('switch', { name: x.sell })).toBeChecked()
    await edit.getByRole('textbox', { name: x.qty }).fill('')
    await edit.getByRole('button', { name: x.save, exact: true }).click()
    await expect(edit.getByText(x.required)).toBeVisible()
    await shot(page, `cliente-cambiar-${lang}-${device}`, edit, true)
    await edit.getByRole('switch', { name: x.sell }).click()
    await edit.getByRole('button', { name: x.save, exact: true }).click()
    await expect(edit).toHaveCount(0)
    await expect(panel.getByText(x.pack6, { exact: true })).toHaveCount(0)

    // ---- P9, cadena
    expect(await catalogPrice(request, headers, member, sku)).toEqual({ price: 8, source: 'OFFER' })
    await page.goto(`/catalog/chains?id=${chain}`)
    const chainSelect = page.getByRole('combobox', { name: x.chainLabel })
    await expect(chainSelect).toHaveValue('LOWEST', { timeout: 30_000 })
    await expect(chainSelect.locator('option')).toHaveText([x.lowest, x.chainOwn])
    await chainSelect.selectOption('OWN')
    const chainPanel = page.locator('section, .panel').filter({ has: chainSelect }).last()
    await chainPanel.getByRole('button', { name: x.save, exact: true }).click()
    await expect(page.getByText(x.saved)).toBeVisible()
    await page.reload()
    await expect(chainSelect).toHaveValue('OWN', { timeout: 30_000 })
    await expect(chainPanel.getByText(x.above(sku))).toBeVisible()
    expect(await catalogPrice(request, headers, member, sku)).toEqual({ price: 12, source: 'CHAIN_LIST' })
    await shot(page, `cadena-${lang}-${device}`, chainPanel)

    // ---- P10: la oferta dice a quién no le aplica
    await page.goto('/money/prices')
    await page.getByRole('article', { name: offerName }).getByRole('button').first().click()
    const dlg = page.getByRole('dialog', { name: offerName })
    const warns = dlg.getByRole('status', { name: x.warnings })
    await expect(warns).toContainText(x.offer(sku), { timeout: 30_000 })
    await expect(warns.getByText(`${x.owner.client} ${clientName} · $12.00`)).toBeVisible()
    await expect(warns.getByText(`${x.owner.chain} ${chainName} · $12.00`)).toBeVisible()
    await shot(page, `oferta-${lang}-${device}`, dlg, true)

    await ok(request.post(`${API_URL}/api/v1/offers/${offer}/deactivate`, { headers }), 'desactivar oferta')
    await ok(request.post(`${API_URL}/api/v1/price-lists/${list}/deactivate`, { headers }), 'desactivar lista')
  })
}
