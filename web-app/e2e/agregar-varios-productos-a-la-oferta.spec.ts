// 2026-12-23 (pedido de Luis) — «Agregar varios productos» a una oferta, contra el API real de pruebas (SIN correo: scripts/api-para-pruebas.ps1).
// Cada recorrido siembra por API una subcategoría, cuatro productos en ella y una oferta vacía; en pantalla abre la oferta, «Agregar varios productos», filtra por
// la categoría MADRE (trae los de la subcategoría), marca todos, deja uno sin precio (el aviso lo nombra), lo desmarca y agrega los otros tres de una vez. Abre de
// nuevo la ventana: los agregados ya no salen. 1440 px es/claro y en/oscuro; 360 px es/oscuro y en/claro. Al terminar desactiva lo que sembró.
// Capturas del manual (escritorio) en docs/manual/frontend/img/ofl-varios.png y docs/manual/en/frontend/img; las demás en SHOTS_DIR.
// Correr: WEB_URL=http://localhost:5173 npx playwright test agregar-varios-productos --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

import { API_URL, apiHeaders, LETTERS, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(180_000)
test.describe.configure({ mode: 'serial' })

const IMG = (lang: string) => fileURLToPath(new URL(lang === 'es' ? '../../docs/manual/frontend/img/' : '../../docs/manual/en/frontend/img/', import.meta.url))
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../test-results/varios-productos/', import.meta.url))
const PARENT = `Lácteos ${LETTERS}`
const CHILD = 'Quesos'
const NAMES = ['Queso de papa', 'Queso blanco del país', 'Queso suizo en lonjas', 'Queso crema, 8 oz']
const made = { categories: [] as number[], products: [] as string[], offers: [] as string[] }

test.afterAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  for (const id of made.offers) await request.post(`${API_URL}/api/v1/offers/${id}/deactivate`, { headers })
  for (const id of made.products) await request.post(`${API_URL}/api/v1/products/${id}/deactivate`, { headers })
  for (const id of [...made.categories].reverse()) await request.post(`${API_URL}/api/v1/product-categories/${id}/deactivate`, { headers })
})

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(([l, th]) => {
    localStorage.setItem('teikem.lang', l)
    localStorage.setItem('teikem.theme', th)
  }, [lang, theme] as const)
  await page.reload()
}

const LOOKS = [
  { lang: 'es', theme: 'light', width: 1440, tag: 'escritorio' },
  { lang: 'en', theme: 'dark', width: 1440, tag: 'escritorio' },
  { lang: 'es', theme: 'dark', width: 360, tag: 'movil' },
  { lang: 'en', theme: 'light', width: 360, tag: 'movil' },
] as const

for (const [n, { lang, theme, width, tag }] of LOOKS.entries()) {
  test(`Agregar varios productos ${tag} ${lang}/${theme}`, async ({ page, request, isMobile }) => {
    test.skip(isMobile, 'el recorrido fija sus propios anchos (1440 y 360)')
    const L = lang === 'es'
    const manual = tag === 'escritorio'
    const dir = manual ? IMG(lang) : SHOTS
    mkdirSync(dir, { recursive: true })

    // ---- siembra: categoría madre (una por corrida) → subcategoría; cuatro productos en la subcategoría; oferta vacía
    const headers = await apiHeaders(request)
    if (made.categories.length === 0) {
      made.categories.push((await ok<{ id: number }>(request.post(`${API_URL}/api/v1/product-categories`, { headers, data: { name: PARENT, parentId: null } }), 'categoría')).id)
      made.categories.push((await ok<{ id: number }>(request.post(`${API_URL}/api/v1/product-categories`, { headers, data: { name: CHILD, parentId: made.categories[0] } }), 'subcategoría')).id)
    }
    const skus = NAMES.map((_, i) => `QV${n}${i}-${LETTERS}`)
    for (const [i, name] of NAMES.entries()) {
      const created = await ok<{ product: { publicId: string } }>(
        request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: skus[i], name, trackingType: 'NONE', salePrice: 4.25 + i, purchaseCost: 1, categoryId: made.categories[1] } }),
        name,
      )
      made.products.push(created.product.publicId)
    }
    const offerName = `Quesos de la semana ${n} ${LETTERS}`
    made.offers.push((await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/offers`, { headers, data: { name: offerName, validFrom: tenantDay(0), validTo: tenantDay(8) } }), 'oferta')).publicId)

    await login(page)
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/money/prices')
    await setLook(page, lang, theme)
    await page.getByRole('article', { name: offerName }).getByRole('button', { name: L ? /Abrir oferta/ : /Open offer/ }).click({ timeout: 30_000 })
    const editor = page.getByRole('dialog', { name: offerName, exact: true })
    const open = editor.getByRole('button', { name: L ? 'Agregar varios productos' : 'Add several products' })
    await open.click({ timeout: 30_000 })
    const bulk = page.getByRole('dialog', { name: L ? 'Agregar varios productos a la oferta' : 'Add several products to the offer' })

    // ---- la categoría madre trae los productos de la subcategoría
    await bulk.getByLabel(L ? 'Categoría' : 'Category', { exact: true }).selectOption({ label: PARENT })
    await bulk.getByLabel(L ? 'SKU o nombre' : 'SKU or name').fill(`QV${n}`)
    const rows = bulk.getByRole('listitem')
    await expect(rows).toHaveCount(4, { timeout: 30_000 })

    // ---- marcar todos, tres con precio: el aviso nombra al que le falta
    await bulk.getByLabel(L ? 'Marcar los 4 de la lista' : 'Check the 4 on the list').check()
    for (const i of [0, 1, 2]) await bulk.getByLabel(L ? `Precio de oferta de ${skus[i]}` : `Offer price of ${skus[i]}`).fill(String(3.5 + i))
    await bulk.getByRole('button', { name: L ? 'Agregar (4)' : 'Add (4)' }).click()
    await expect(bulk.getByRole('alert')).toContainText(skus[3])

    // ---- medidas: sin scroll horizontal y filas de alto decente
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'scroll horizontal de la página').toBeLessThanOrEqual(1)
    expect(await bulk.locator('.pb').first().evaluate((el) => el.scrollWidth - el.clientWidth), 'scroll horizontal de la ventana').toBeLessThanOrEqual(1)
    for (let i = 0; i < 4; i++) expect((await rows.nth(i).boundingBox())!.height, `alto de la fila ${i}`).toBeLessThanOrEqual(manual ? 64 : 130)
    await page.screenshot({ path: join(dir, manual ? 'ofl-varios.png' : `ofl-varios-${tag}-${lang}.png`), animations: 'disabled', caret: 'hide' })

    // ---- se desmarca el que no lleva precio y entran los otros tres de una vez
    await bulk.getByLabel(L ? `Marcar ${skus[3]}` : `Check ${skus[3]}`).uncheck()
    await bulk.getByRole('button', { name: L ? 'Agregar (3)' : 'Add (3)' }).click()
    await expect(bulk).toBeHidden({ timeout: 30_000 })
    for (const i of [0, 1, 2]) await expect(editor.getByText(skus[i]).first()).toBeVisible()
    await expect(editor.getByText(skus[3])).toHaveCount(0)

    // ---- los que ya están en la oferta no se vuelven a ofrecer
    await open.click()
    await bulk.getByLabel(L ? 'SKU o nombre' : 'SKU or name').fill(`QV${n}`)
    await expect(rows).toHaveCount(1, { timeout: 30_000 })
    await expect(rows.first()).toContainText(skus[3])
  })
}
