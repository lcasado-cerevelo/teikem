// 2026-12-23 (pedido de Luis) — el shopper (la circular) de una oferta, contra el API real de pruebas (SIN correo: scripts/api-para-pruebas.ps1).
// Siembra por API departamentos (categorías), seis productos con foto dibujada aquí mismo (dos sin ella), una lista general (para el precio regular) y una oferta. Escribe
// en pantalla los textos libres de un renglón, abre «Shopper», mira la vista previa y baja PDF, Excel y CSV. 1440 px es/claro y en/oscuro; 360 px es/oscuro y en/claro.
// Al terminar desactiva lo que sembró. Capturas del manual (escritorio) en docs/manual/frontend/img/ofl-*.png y docs/manual/en/frontend/img; las demás en SHOTS_DIR.
// Correr: WEB_URL=http://localhost:5183 API_URL=http://localhost:5010 npx playwright test shopper-de-la-oferta --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

import { API_URL, apiHeaders, LETTERS, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(180_000)
test.describe.configure({ mode: 'serial' })

const IMG = (lang: string) => fileURLToPath(new URL(lang === 'es' ? '../../docs/manual/frontend/img/' : '../../docs/manual/en/frontend/img/', import.meta.url))
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../test-results/shopper/', import.meta.url))
const OFFER = `Especiales de Navidad ${LETTERS}`
const HEADLINE = { es: 'Especiales de Navidad', en: 'Christmas Specials' }

interface Seed {
  key: string
  name: string
  brand?: string
  category: string | null
  price: number
  regular: number
  color?: string
  priceText?: string
  finePrint?: string
  highlight?: string
}
// los textos de la leche se escriben en la pantalla, no por API
const ITEMS: Seed[] = [
  { key: 'RES', name: 'Carne molida 80/20', brand: 'La Finca', category: 'Res', price: 3.99, regular: 5.49, color: '#9f1d20', priceText: 'lb', highlight: 'Solo esta semana' },
  { key: 'POL', name: 'Pechuga de pollo sin hueso', brand: 'El Corral', category: 'Carnicería', price: 2.79, regular: 3.59, color: '#e8a33d', priceText: 'lb', finePrint: 'Paquete familiar\nLímite 4 paquetes' },
  { key: 'LEC', name: 'Leche fresca entera, galón', brand: 'Vaquería Sol', category: 'Dairy', price: 2, regular: 2.75, color: '#2f6fb3' },
  { key: 'QUE', name: 'Queso de papa', brand: 'Vaquería Sol', category: 'Dairy', price: 4.25, regular: 4.25, color: '#f0c419', highlight: 'Nuevo' },
  { key: 'NAM', name: 'Ñame', category: 'Produce', price: 1.29, regular: 1.79, priceText: 'lb', finePrint: 'De Barranquitas' },
  { key: 'BOL', name: 'Bolsas para basura, 40 unidades', category: null, price: 6.99, regular: 8.99, finePrint: 'Una por cliente' },
]
const sku = (key: string) => `${key}-${LETTERS}`
const ids = { created: [] as number[], offer: '', list: '', products: {} as Record<string, string>, categories: {} as Record<string, number>, defaultFinePrint: null as string | null }
const FINE = 'Precios válidos hasta agotar existencias.\nNo se combina con otras ofertas. Las fotos son ilustrativas.'

test.beforeAll(async ({ request, browser }) => {
  const headers = await apiHeaders(request)
  ids.defaultFinePrint = (await ok<{ finePrintDefault: string | null }>(request.get(`${API_URL}/api/v1/offers/flyer-settings`, { headers }), 'letras pequeñas')).finePrintDefault
  for (const [name, parent] of [['Carnicería', null], ['Res', 'Carnicería'], ['Dairy', null], ['Produce', null]] as const) {
    const all = await ok<{ id: number; name: string; parentId: number | null }[]>(request.get(`${API_URL}/api/v1/product-categories`, { headers }), 'categorías')
    const parentId = parent ? ids.categories[parent] : null
    const found = all.find((c) => c.name === name && (c.parentId ?? null) === parentId)
    if (!found) ids.created.push((ids.categories[name] = (await ok<{ id: number }>(request.post(`${API_URL}/api/v1/product-categories`, { headers, data: { name, parentId } }), name)).id))
    else ids.categories[name] = found.id
  }
  const canvasPage = await browser.newPage()
  for (const p of ITEMS) {
    const created = await ok<{ product: { publicId: string } }>(
      request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: sku(p.key), name: p.name, brand: p.brand, trackingType: 'NONE', salePrice: p.regular, purchaseCost: 1, categoryId: p.category ? ids.categories[p.category] : null } }),
      p.name,
    )
    ids.products[p.key] = created.product.publicId
    if (!p.color) continue
    const dataUrl = await canvasPage.evaluate(([color, label]) => {
      const c = document.createElement('canvas')
      c.width = 900
      c.height = 700
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'
      g.fillRect(0, 0, 900, 700)
      g.fillStyle = color
      g.beginPath()
      g.roundRect(170, 70, 560, 560, 60)
      g.fill()
      g.fillStyle = '#fff'
      g.beginPath()
      g.roundRect(220, 250, 460, 200, 24)
      g.fill()
      g.fillStyle = '#222'
      g.font = 'bold 64px sans-serif'
      g.textAlign = 'center'
      g.fillText(label, 450, 372)
      return c.toDataURL('image/jpeg', 0.9)
    }, [p.color, p.brand ?? p.name] as const)
    await ok(request.post(`${API_URL}/api/v1/products/${ids.products[p.key]}/image`, { headers, multipart: { file: { name: `${p.key}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(dataUrl.split(',')[1], 'base64') } } }), `foto ${p.key}`)
  }
  await canvasPage.close()
  ids.list = (await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/price-lists`, { headers, data: { name: `Lista del shopper ${LETTERS}`, validFrom: tenantDay(0), appliesToAll: true } }), 'lista')).publicId
  await ok(request.post(`${API_URL}/api/v1/price-lists/${ids.list}/items`, { headers, data: { items: ITEMS.map((p) => ({ productPublicId: ids.products[p.key], price: p.regular })) } }), 'renglones de la lista')
  await ok(request.post(`${API_URL}/api/v1/price-lists/${ids.list}/publish`, { headers }), 'publicar')
  ids.offer = (await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/offers`, { headers, data: { name: OFFER, validFrom: tenantDay(0), validTo: tenantDay(8), flyerTitle: HEADLINE.es, finePrint: FINE } }), 'oferta')).publicId
  await ok(
    request.post(`${API_URL}/api/v1/offers/${ids.offer}/items`, { headers, data: { items: ITEMS.map(({ key, price, priceText, finePrint, highlight }) => ({ productPublicId: ids.products[key], price, priceText, finePrint, highlight })) } }),
    'renglones',
  )
})

// lo sembrado se da de baja (el sistema no borra): oferta, lista, productos y las categorías que creó esta corrida (hijas primero)
test.afterAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  if (ids.offer) await request.post(`${API_URL}/api/v1/offers/${ids.offer}/deactivate`, { headers })
  if (ids.list) await request.post(`${API_URL}/api/v1/price-lists/${ids.list}/deactivate`, { headers })
  for (const id of Object.values(ids.products)) await request.post(`${API_URL}/api/v1/products/${id}/deactivate`, { headers })
  for (const id of [...ids.created].reverse()) await request.post(`${API_URL}/api/v1/product-categories/${id}/deactivate`, { headers })
  await request.put(`${API_URL}/api/v1/offers/flyer-settings`, { headers, data: { finePrintDefault: ids.defaultFinePrint ?? '' } })
})

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(([l, th]) => {
    localStorage.setItem('teikem.lang', l)
    localStorage.setItem('teikem.theme', th)
  }, [lang, theme] as const)
  await page.reload()
}

async function noHScroll(page: Page, what: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, `scroll horizontal de la página: ${what}`).toBeLessThanOrEqual(1)
  for (const box of await page.getByRole('dialog').all()) expect(await box.locator('.pb').first().evaluate((el) => el.scrollWidth - el.clientWidth), `ventana: ${what}`).toBeLessThanOrEqual(1)
}

const LOOKS = [
  { lang: 'es', theme: 'light', width: 1440, tag: 'escritorio' },
  { lang: 'en', theme: 'dark', width: 1440, tag: 'escritorio' },
  { lang: 'es', theme: 'dark', width: 360, tag: 'movil' },
  { lang: 'en', theme: 'light', width: 360, tag: 'movil' },
] as const

for (const { lang, theme, width, tag } of LOOKS) {
  test(`Shopper ${tag} ${lang}/${theme}`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'el recorrido fija sus propios anchos (1440 y 360)')
    const L = lang === 'es'
    const manual = tag === 'escritorio'
    const dir = manual ? IMG(lang) : SHOTS
    mkdirSync(dir, { recursive: true })
    mkdirSync(SHOTS, { recursive: true })
    const shot = async (name: string, height: number) => {
      await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
      await page.setViewportSize({ width, height })
      await page.screenshot({ path: join(dir, manual ? `ofl-${name}.png` : `ofl-${name}-${tag}-${lang}.png`), animations: 'disabled', caret: 'hide' })
    }
    await login(page)
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/money/prices')
    await setLook(page, lang, theme)
    const card = page.getByRole('article', { name: OFFER })
    await card.getByRole('button', { name: L ? /Abrir oferta/ : /Open offer/ }).click({ timeout: 30_000 })
    const editor = page.getByRole('dialog', { name: OFFER, exact: true })
    await expect(editor.getByText(sku('LEC')).first()).toBeVisible({ timeout: 30_000 })

    // ---- los textos del renglón: se escriben y salen tal cual, con su salto de línea
    await editor.getByRole('button', { name: L ? `Textos del shopper de ${sku('LEC')}` : `Shopper texts for ${sku('LEC')}` }).click()
    const texts = page.getByRole('dialog', { name: /^(Textos del shopper|Shopper texts): / })
    await texts.getByLabel(L ? 'Texto de precio (junto al precio)' : 'Price text (next to the price)').fill('3 x $6')
    await texts.getByLabel(L ? /^Letras pequeñas del producto/ : /^Product fine print/).fill('$2.00 c/u\nLímite 6 por cliente')
    await texts.getByLabel(L ? /^Dato especial/ : /^Highlight/).fill('Límite 6')
    await noHScroll(page, `textos ${tag} ${lang}`)
    await shot('textos', 760)
    await texts.getByRole('button', { name: L ? 'Guardar' : 'Save' }).click()
    await expect(texts).toBeHidden()
    await expect(editor.getByText('3 x $6')).toBeVisible()
    await noHScroll(page, `ficha ${tag} ${lang}`)
    if (manual) {
      const rows = editor.getByRole('table').locator('tbody tr')
      for (let i = 0; i < (await rows.count()); i++) expect((await rows.nth(i).boundingBox())!.height, `alto de la fila ${i}`).toBeLessThanOrEqual(90)
    }
    await shot('ficha', manual ? 2300 : 5200)

    // ---- la categoría filtra el buscador de productos (con las que cuelgan de ella)
    await page.setViewportSize({ width, height: 1000 })
    await editor.getByLabel(L ? 'Categoría' : 'Category', { exact: true }).selectOption({ label: 'Carnicería' })
    const picker = editor.getByRole('combobox', { name: L ? 'Escoger un producto' : 'Pick a product' })
    await picker.click()
    await picker.fill(LETTERS)
    await expect(editor.locator('[role="option"]')).toHaveCount(2, { timeout: 15_000 }) // Carnicería y Carnicería › Res
    await page.keyboard.press('Escape')

    // ---- la ventana «Shopper»
    await editor.getByRole('button', { name: 'Shopper', exact: true }).click()
    const flyer = page.getByRole('dialog', { name: L ? `Shopper de ${OFFER}` : `Shopper for ${OFFER}` })
    await expect(flyer.getByRole('img', { name: L ? /^Página 1 de/ : /^Page 1 of/ })).toBeVisible({ timeout: 40_000 })
    await noHScroll(page, `shopper ${tag} ${lang}`)
    if (manual) await expect(flyer.getByRole('button', { name: L ? 'Bajar PDF' : 'Download PDF' })).toBeInViewport() // sin bajar por la ventana
    await shot('vista-previa', manual ? 1000 : 1500)

    if (manual) {
      for (const [format, name, head] of [['pdf', 'PDF', '%PDF'], ['xlsx', 'Excel', 'PK'], ['csv', 'CSV', '\uFEFF']] as const) {
        const [file] = await Promise.all([page.waitForEvent('download'), flyer.getByRole('button', { name: `${L ? 'Bajar' : 'Download'} ${name}` }).click()])
        expect(file.suggestedFilename()).toMatch(new RegExp(`^shopper-especiales-de-navidad-.*\\.${format}$`))
        const path = join(SHOTS, `shopper-${lang}.${format}`)
        await file.saveAs(path)
        expect(readFileSync(path, 'utf8').startsWith(head), format).toBeTruthy()
      }
      expect(readFileSync(join(SHOTS, `shopper-${lang}.csv`), 'utf8')).toContain('2.00,3 x $6,')
    }
    // solo un departamento
    for (const d of ['Dairy (2)', 'Produce (1)', L ? 'Otros (1)' : 'Other (1)']) await flyer.getByLabel(d).uncheck()
    await flyer.getByLabel(L ? 'Diseño' : 'Layout').selectOption('list')
    await expect(flyer.getByRole('region', { name: L ? 'Vista previa del shopper' : 'Shopper preview' })).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 })
    await expect(flyer.getByRole('img')).toHaveCount(1, { timeout: 30_000 })
    await page.waitForTimeout(800)
    if (manual) await shot('departamento', 1000)
  })
}
