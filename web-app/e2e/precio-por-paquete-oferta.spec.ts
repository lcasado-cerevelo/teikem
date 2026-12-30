// 2026-12-30 — Parte 3 de «Empaques y venta por paquete»: el PRECIO POR PAQUETE en la ficha de la oferta y en «Agregar varios productos», contra el API real de pruebas
// (SIN correo). Casos de docs/empaques-y-venta-por-paquete-diseno.md §9.3, en español e inglés, claro y oscuro, escritorio y 360 px:
//   O22 las tres formas de venta (suelto, suelto o por paquete, solo por paquete), el amarre precio ↔ % en los dos sentidos (O5, O6, O7), el texto del resultado, cada error en
//   su casilla (propio y del servidor) y el aviso de la lista que le gana al precio por unidad · O16d un kit no ofrece precio por paquete · O23 «Agregar varios productos» con su paquete.
// Capturas: docs/manual/frontend/img/precio-paquete-oferta-*.png. Al terminar se desactivan las ofertas, la lista y los productos de la corrida.
// Correr: API_URL=http://localhost:<api> npx playwright test precio-por-paquete-oferta --no-deps --workers=1 --trace off --output test-results-oferta
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2, actionTimeout: 30_000 })
test.setTimeout(240_000)

const L = {
  es: {
    open: /Abrir oferta/, addPack: (s: string) => `Poner paquete a ${s}`, editPack: (s: string) => `Cambiar el precio por paquete de ${s}`, dialog: (s: string) => `Precio por paquete: ${s}`,
    unit: 'Precio por unidad', qty: 'Paquete de', price: 'Precio del paquete', pct: '% de descuento', only: 'Solo por paquete', save: 'Guardar', remove: 'Quitar paquete', add: 'Poner paquete',
    result: 'Paquete de 3 = $5.00; sin descuento serían $6.00 (16.67 % menos).', both: 'Se vende suelto a $2.00 la unidad o por paquete.', loose: 'Se vende suelto, a su precio por unidad.',
    onlyText: 'Se vende solo por paquete: en los pedidos se pide de 3 en 3.', summary: 'Paquete de 3 = $5.00', off: '16.67 % menos; sin descuento serían $6.00', noDiscount: 'Sin descuento',
    tooHigh: 'El precio del paquete ($7.00) no puede ser mayor que el de sus 3 unidades sueltas ($6.00).', tooHighServer: 'El precio del paquete ($5.00) no puede ser mayor que el de sus 3 unidades sueltas ($4.50).',
    qtyRequired: 'Indique cuántas unidades trae el paquete de la oferta.', onlyNeeds: 'Para vender solo por paquete, indique las unidades y el precio del paquete.',
    kit: 'Kit: solo por unidad', offerPrice: (s: string) => `Precio de oferta de ${s}`,
    loses: (s: string) => `El precio por unidad de ${s} en la oferta no le gana al de estas listas.`, general: (n: string) => `Lista general ${n} · $1.90`,
    pick: 'Escoger un producto', newPrice: 'Precio de oferta', addItem: 'Agregar', several: 'Agregar varios productos', severalTitle: 'Agregar varios productos a la oferta', search: 'SKU o nombre',
    addN: 'Agregar (3)', check: (s: string) => `Revise el paquete de: ${s}.`, removed: 'Paquete quitado: el producto se vende suelto.',
  },
  en: {
    open: /Open offer/, addPack: (s: string) => `Add pack to ${s}`, editPack: (s: string) => `Change the pack price of ${s}`, dialog: (s: string) => `Pack price: ${s}`,
    unit: 'Unit price', qty: 'Pack of', price: 'Pack price', pct: 'Discount %', only: 'By pack only', save: 'Save', remove: 'Remove pack', add: 'Add pack',
    result: 'Pack of 3 = $5.00; without the discount it would be $6.00 (16.67% off).', both: 'Sold as loose units at $2.00 each or by the pack.', loose: 'Sold as loose units, at the unit price.',
    onlyText: 'Sold by pack only: on orders it is ordered 3 at a time.', summary: 'Pack of 3 = $5.00', off: '16.67% off; regularly $6.00', noDiscount: 'No discount',
    tooHigh: 'The pack price ($7.00) cannot be higher than the price of its 3 loose units ($6.00).', tooHighServer: 'The pack price ($5.00) cannot be higher than the price of its 3 loose units ($4.50).',
    qtyRequired: 'Specify how many units the offer pack contains.', onlyNeeds: 'To sell by pack only, specify the units and the price of the pack.',
    kit: 'Kit: by unit only', offerPrice: (s: string) => `Offer price of ${s}`,
    loses: (s: string) => `The unit price of ${s} in the offer does not beat the one on these lists.`, general: (n: string) => `General list ${n} · $1.90`,
    pick: 'Pick a product', newPrice: 'Offer price', addItem: 'Add', several: 'Add several products', severalTitle: 'Add several products to the offer', search: 'SKU or name',
    addN: 'Add (3)', check: (s: string) => `Check the pack of: ${s}.`, removed: 'Pack removed: the product is sold as loose units.',
  },
} as const
type Lang = keyof typeof L
type Headers = Record<string, string>
interface Item { sku: string; price: number; packQty?: number | null; packPrice?: number | null; packOnly?: boolean; packDiscountPct?: number | null }

const made = { offers: [] as string[], lists: [] as string[], products: [] as string[] }
test.afterAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  for (const id of made.offers) await request.post(`${API_URL}/api/v1/offers/${id}/deactivate`, { headers })
  for (const id of made.lists) await request.post(`${API_URL}/api/v1/price-lists/${id}/deactivate`, { headers })
  for (const id of [...made.products].reverse()) await request.post(`${API_URL}/api/v1/products/${id}/deactivate`, { headers })
})

async function product(request: APIRequestContext, headers: Headers, sku: string, name: string) {
  const { publicId } = (await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku, name, trackingType: 'NONE', salePrice: 2.5 } }), sku)).product
  made.products.push(publicId)
  return publicId
}

async function offer(request: APIRequestContext, headers: Headers, name: string, items: object[]) {
  const { publicId } = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/offers`, { headers, data: { name, validFrom: tenantDay(-1), validTo: tenantDay(8) } }), 'oferta')
  made.offers.push(publicId)
  if (items.length) await ok(request.post(`${API_URL}/api/v1/offers/${publicId}/items`, { headers, data: { items } }), 'renglones')
  return publicId
}

const itemOf = async (request: APIRequestContext, headers: Headers, id: string, sku: string) =>
  (await ok<{ items: Item[] }>(request.get(`${API_URL}/api/v1/offers/${id}`, { headers }), 'oferta')).items.find((i) => i.sku === sku)

async function openOffer(page: Page, lang: Lang, name: string) {
  await login(page)
  await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
  await page.goto('/money/prices')
  await page.getByRole('article', { name, exact: true }).getByRole('button', { name: L[lang].open }).click()
  return page.getByRole('dialog', { name, exact: true })
}

/** Captura en claro y en oscuro: antes mide que nada se desplace de lado ni se salga de la ventana; en oscuro, que ninguna casilla quede blanca. */
async function shot(page: Page, name: string, dialog: Locator, themes: readonly ('light' | 'dark')[] = ['light', 'dark']) {
  mkdirSync(IMG_DIR, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  await page.addStyleTag({ content: '.kemi{display:none !important}' })
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: 1050 }) // la ventana entera, con su pie
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: scroll horizontal de la página`).toBeLessThanOrEqual(1)
  const body = dialog.locator('.pb').first()
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth), `${name}: scroll horizontal de la ventana`).toBeLessThanOrEqual(1)
  const over = await dialog.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return Array.from(el.querySelectorAll('input, select, label, p, button, .chip, b')).filter((x) => {
      const r = x.getBoundingClientRect()
      return r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1) && !x.closest('.tw')
    }).map((x) => x.outerHTML.slice(0, 120))
  })
  expect(over, `${name}: se sale de la ventana`).toEqual([])
  await page.mouse.move(0, 0)
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), theme)
    await page.waitForTimeout(250)
    if (theme === 'dark') {
      const white = await dialog.evaluate((el) =>
        Array.from(el.querySelectorAll('input:not([type=checkbox]):not([type=file]), select')).filter((x) => {
          const [r, g, b, a = 1] = (getComputedStyle(x).backgroundColor.match(/[\d.]+/g) ?? []).map(Number)
          return a > 0.5 && (r + g + b) / 3 > 150
        }).map((x) => x.outerHTML.slice(0, 120)),
      )
      expect(white, `${name}: casillas blancas en oscuro`).toEqual([])
    }
    if (themes.includes(theme)) await page.screenshot({ path: `${IMG_DIR}precio-paquete-oferta-${name}${theme === 'dark' ? '-oscuro' : ''}.png`, animations: 'disabled', caret: 'hide' })
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await page.setViewportSize(size)
}

for (const lang of ['es', 'en'] as const) {
  const x = L[lang]

  test(`O22 y O16d (${lang}): el precio por paquete en los renglones de la oferta`, async ({ page, request, isMobile }) => {
    const headers = await apiHeaders(request)
    const device = isMobile ? 'movil' : 'escritorio'
    const tag = `${LETTERS}-${lang.toUpperCase()}${isMobile ? 'M' : 'D'}`
    const [a, b, c, d, k] = ['A', 'B', 'C', 'D', 'K'].map((n) => `PPO${n}-${tag}`)
    const es = lang === 'es'
    const idA = await product(request, headers, a, es ? 'Jugo de china, 64 oz' : 'Orange juice, 64 oz')
    const idB = await product(request, headers, b, es ? 'Agua de coco, 16 oz' : 'Coconut water, 16 oz')
    const idC = await product(request, headers, c, es ? 'Galletas de soda' : 'Soda crackers')
    await product(request, headers, d, es ? 'Café molido, 8 oz' : 'Ground coffee, 8 oz')
    const name = `${es ? 'Llévese tres' : 'Take three'} ${tag}`
    const id = await offer(request, headers, name, [{ productPublicId: idA, price: 2 }, { productPublicId: idB, price: 2 }, { productPublicId: idC, price: 1.99 }])
    const kit = await ok<{ productPublicId: string }>(request.post(`${API_URL}/api/v1/offers/${id}/kits`, { headers, data: { sku: k, name: es ? 'Kit de merienda' : 'Snack kit', price: 5, components: [{ productPublicId: idA, quantity: 1 }, { productPublicId: idC, quantity: 1 }] } }), 'kit de oferta')
    made.products.push(kit.productPublicId)
    const listName = `General ${tag}`
    const list = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/price-lists`, { headers, data: { name: listName, validFrom: tenantDay(-10), appliesToAll: true } }), 'lista')
    made.lists.push(list.publicId)
    await ok(request.post(`${API_URL}/api/v1/price-lists/${list.publicId}/items`, { headers, data: { items: [{ productPublicId: idB, price: 1.9 }] } }), 'renglón de la lista')
    await ok(request.post(`${API_URL}/api/v1/price-lists/${list.publicId}/publish`, { headers }), 'publicar')

    const editor = await openOffer(page, lang, name)
    const field = (dlg: Locator, label: string) => dlg.getByRole('textbox', { name: label, exact: true })

    // ---- suelto o por paquete: los dos sentidos del amarre y el texto (O5, O6)
    await editor.getByRole('button', { name: x.addPack(a), exact: true }).click()
    let dlg = page.getByRole('dialog', { name: x.dialog(a), exact: true })
    await expect(field(dlg, x.unit)).toHaveValue('2')
    await expect(dlg.getByText(x.loose)).toBeVisible()
    await dlg.getByRole('checkbox', { name: x.only }).check()
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    await expect(dlg.getByRole('alert')).toHaveText(x.onlyNeeds)
    await dlg.getByRole('checkbox', { name: x.only }).uncheck()
    await field(dlg, x.pct).fill('15')
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    await expect(dlg.getByRole('alert')).toHaveText(x.qtyRequired)
    await field(dlg, x.qty).fill('3')
    await expect(field(dlg, x.price)).toHaveValue('5.10')
    await field(dlg, x.price).fill('7')
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    await expect(dlg.getByRole('alert')).toHaveText(x.tooHigh)
    await expect(field(dlg, x.price)).toHaveAttribute('aria-invalid', 'true')
    await field(dlg, x.price).fill('5')
    await expect(field(dlg, x.pct)).toHaveValue('16.67')
    await expect(dlg.getByText(x.result)).toBeVisible()
    await expect(dlg.getByText(x.both)).toBeVisible()
    await shot(page, `renglon-${lang}-${device}`, dlg, isMobile && !es ? ['light'] : undefined)
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    await expect(dlg).toBeHidden()
    await expect(editor.getByText(x.summary, { exact: true })).toBeVisible()
    await expect(editor.getByText(x.off)).toBeVisible()
    expect(await itemOf(request, headers, id, a)).toMatchObject({ price: 2, packQty: 3, packPrice: 5, packOnly: false, packDiscountPct: 16.67 })

    // ---- solo por paquete: 17 % de 3 × $1.99 queda en $4.96 y vuelve como 16.92 (O7)
    await editor.getByRole('button', { name: x.addPack(c), exact: true }).click()
    dlg = page.getByRole('dialog', { name: x.dialog(c), exact: true })
    await field(dlg, x.qty).fill('3')
    await field(dlg, x.pct).fill('17')
    await expect(field(dlg, x.price)).toHaveValue('4.96')
    await field(dlg, x.pct).press('Tab')
    await expect(field(dlg, x.pct)).toHaveValue('16.92')
    await dlg.getByRole('checkbox', { name: x.only }).check()
    await expect(dlg.getByText(x.onlyText)).toBeVisible()
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    await expect(dlg).toBeHidden()
    expect(await itemOf(request, headers, id, c)).toMatchObject({ price: 1.99, packQty: 3, packPrice: 4.96, packOnly: true, packDiscountPct: 16.92 })
    await expect(editor.locator('.opk-cell').getByText(x.only, { exact: true })).toBeVisible()

    // ---- la lista que le gana al precio por unidad: el aviso la nombra con su precio
    await editor.getByRole('button', { name: x.addPack(b), exact: true }).click()
    dlg = page.getByRole('dialog', { name: x.dialog(b), exact: true })
    await field(dlg, x.qty).fill('3')
    await field(dlg, x.price).fill('5')
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    await expect(dlg).toBeHidden()
    await expect(editor.getByText(x.loses(b))).toBeVisible()
    await expect(editor.getByText(x.general(listName), { exact: true })).toBeVisible()

    // ---- bajar solo la unidad deja el paquete más caro: el mensaje del servidor sale en su casilla; con la ventana se cambian los dos
    const inline = editor.getByRole('textbox', { name: x.offerPrice(a), exact: true })
    await inline.fill('1.5')
    await inline.press('Enter')
    await expect(editor.locator('.opk-pricecell').getByRole('alert')).toHaveText(x.tooHighServer)
    await inline.fill('2')
    await inline.press('Enter')
    await expect(editor.locator('.opk-pricecell').getByRole('alert')).toHaveCount(0)

    // ---- O16d: el kit de oferta no ofrece precio por paquete
    await expect(editor.getByText(x.kit, { exact: true })).toBeVisible()
    await expect(editor.getByRole('button', { name: x.addPack(k), exact: true })).toHaveCount(0)

    if (es) {
      await editor.locator('.of-warns').evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await shot(page, `aviso-es-${device}`, editor, [isMobile ? 'dark' : 'light'])
    }
    await editor.locator(isMobile ? '.dt-card' : 'tbody tr').filter({ hasText: a }).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    if (!isMobile) for (const row of await editor.locator('tbody tr').all()) expect((await row.boundingBox())!.height, 'alto de la fila').toBeLessThanOrEqual(110)
    await shot(page, `ficha-${lang}-${device}`, editor)

    // ---- agregar un producto con su paquete de una vez
    await editor.getByRole('combobox', { name: x.pick }).fill(d)
    await page.getByRole('option', { name: new RegExp(d) }).click()
    await field(editor, x.newPrice).fill('2')
    await editor.getByRole('button', { name: x.add, exact: true }).click()
    await field(editor, x.qty).fill('3')
    await field(editor, x.pct).fill('0')
    await expect(field(editor, x.price)).toHaveValue('6.00')
    await editor.getByRole('button', { name: x.addItem, exact: true }).click()
    await expect(editor.getByRole('button', { name: x.editPack(d), exact: true })).toBeVisible()
    await expect(editor.getByText(x.noDiscount, { exact: true })).toBeVisible()
    expect(await itemOf(request, headers, id, d)).toMatchObject({ price: 2, packQty: 3, packPrice: 6, packOnly: false, packDiscountPct: 0 })

    // ---- quitar el paquete: vuelve a venderse suelto y se va el aviso
    await editor.getByRole('button', { name: x.editPack(b), exact: true }).click()
    dlg = page.getByRole('dialog', { name: x.dialog(b), exact: true })
    await dlg.getByRole('button', { name: x.remove, exact: true }).click()
    await expect(page.getByText(x.removed)).toBeVisible()
    await expect(editor.getByText(x.loses(b))).toHaveCount(0)
    expect((await itemOf(request, headers, id, b))?.packQty ?? null).toBeNull()
  })

  test(`O23 (${lang}): «Agregar varios productos» con precio por paquete`, async ({ page, request, isMobile }) => {
    const headers = await apiHeaders(request)
    const device = isMobile ? 'movil' : 'escritorio'
    const es = lang === 'es'
    const tag = `${LETTERS}-V${lang.toUpperCase()}${isMobile ? 'M' : 'D'}`
    const [a, b, c] = ['A', 'B', 'C'].map((n) => `PPV${n}-${tag}`)
    await product(request, headers, a, es ? 'Jugo de china, 64 oz' : 'Orange juice, 64 oz')
    await product(request, headers, b, es ? 'Agua de coco, 16 oz' : 'Coconut water, 16 oz')
    await product(request, headers, c, es ? 'Galletas de soda' : 'Soda crackers')
    const name = `${es ? 'Varios por paquete' : 'Several by the pack'} ${tag}`
    const id = await offer(request, headers, name, [])
    const editor = await openOffer(page, lang, name)
    await editor.getByRole('button', { name: x.several, exact: true }).click()
    const bulk = page.getByRole('dialog', { name: x.severalTitle, exact: true })
    await bulk.getByLabel(x.search).fill(`-${tag}`)
    await expect(bulk.getByRole('listitem')).toHaveCount(3)
    const box = (label: string, sku: string) => bulk.getByRole('textbox', { name: `${label}: ${sku}`, exact: true })

    for (const sku of [a, b, c]) await bulk.getByRole('textbox', { name: x.offerPrice(sku), exact: true }).fill('2')
    await bulk.getByRole('button', { name: x.addPack(a), exact: true }).click()
    await box(x.qty, a).fill('3')
    await box(x.price, a).fill('7')
    await bulk.getByRole('button', { name: x.addPack(b), exact: true }).click()
    await box(x.qty, b).fill('3')
    await box(x.pct, b).fill('15')
    await expect(box(x.price, b)).toHaveValue('5.10')
    await bulk.getByRole('checkbox', { name: `${x.only}: ${b}`, exact: true }).check()

    // el que está mal se nombra arriba y se marca en su casilla
    await bulk.getByRole('button', { name: x.addN, exact: true }).click()
    await expect(bulk.getByText(x.check(a))).toBeVisible()
    await expect(bulk.getByText(x.tooHigh)).toBeVisible()
    await box(x.price, a).fill('5')
    await expect(bulk.getByText(x.tooHigh)).toHaveCount(0)
    await expect(box(x.pct, a)).toHaveValue('16.67')
    await expect(bulk.getByText(x.result)).toBeVisible()
    await bulk.getByRole('listitem').first().evaluate((el) => el.scrollIntoView({ block: 'nearest' }))
    await shot(page, `varios-${lang}-${device}`, bulk, isMobile && !es ? ['light'] : undefined)

    await bulk.getByRole('button', { name: x.addN, exact: true }).click()
    await expect(bulk).toBeHidden()
    await expect(editor.getByText(x.summary, { exact: true })).toBeVisible()
    expect(await itemOf(request, headers, id, a)).toMatchObject({ price: 2, packQty: 3, packPrice: 5, packOnly: false })
    expect(await itemOf(request, headers, id, b)).toMatchObject({ price: 2, packQty: 3, packPrice: 5.1, packOnly: true, packDiscountPct: 15 })
    expect((await itemOf(request, headers, id, c))?.packQty ?? null).toBeNull()
  })
}
