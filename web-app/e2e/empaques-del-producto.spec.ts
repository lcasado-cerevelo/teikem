// 2026-12-30 — Parte 1 de «Empaques y venta por paquete»: recibo, almacenaje y despacho en el producto, contra el API real de pruebas (SIN correo).
// Casos E15–E18 del diseño (docs/empaques-y-venta-por-paquete-diseno.md §9.1), en español e inglés, claro y oscuro, escritorio y 360 px:
//   E15 producto nuevo: casilla marcada, un renglón «Por unidad», bloque Empaque aparte · E16 desmarcar con Caja de 12: tres renglones iguales; vaciar
//   Almacenaje dice «Por unidad» · E17 volver a marcar con renglones distintos: pide confirmar y deja los tres con el de recibo · E18 lista de productos:
//   columna Empaque y equivalente del disponible con el empaque de almacenaje.
// Capturas: test-results/empaques/*.png (se miran al cerrar la parte; no van al manual).
// Correr: WEB_URL=http://localhost:<web> API_URL=http://localhost:<api> npx playwright test empaques-del-producto --project=escritorio --project=movil --no-deps --workers=1
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { API_URL, LETTERS, apiHeaders, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR', actionTimeout: 30_000 })
test.setTimeout(240_000)

const SHOTS = 'test-results/empaques'
/** Los más nuevos primero: la lista sale por SKU, así el producto de esta corrida queda en la primera página. */
const FIRST = `0-${(10_000_000_000_000 - Date.now()).toString(36).toUpperCase()}`

const L = {
  es: {
    create: 'Nuevo producto', block: 'Empaque', same: 'Mismo empaque para recibo, almacenaje y despacho', perUnit: 'Por unidad',
    rows: ['Recibo', 'Almacenaje', 'Despacho'], unit: 'Empaque (opcional)', qty: 'Unidades por empaque', box: 'Caja', pallet: 'Tarima', clear: 'Quitar', save: 'Guardar', cancel: 'Cancelar',
    name: /^Nombre/, ask: '¿Usar el mismo empaque para los tres?', message: 'Almacenaje y despacho quedarán con el empaque de recibo (Tarima de 480).', use: 'Usar el de recibo',
    list: 'Caja de 12', equivalent: '= 3 Caja + 4',
  },
  en: {
    create: 'New product', block: 'Packaging', same: 'Same packaging for receiving, storage and dispatch', perUnit: 'Per unit',
    rows: ['Receiving', 'Storage', 'Dispatch'], unit: 'Packaging (optional)', qty: 'Units per pack', box: 'Box', pallet: 'Pallet', clear: 'Remove', save: 'Save', cancel: 'Cancel',
    name: /^Name/, ask: 'Use the same packaging for all three?', message: 'Storage and dispatch will take the receiving packaging (Pallet of 480).', use: 'Use receiving',
    list: 'Box of 12', equivalent: '= 3 Box + 4',
  },
} as const
type Lang = keyof typeof L

interface Packs {
  packUomCode?: string | null; packQty?: number | null
  storagePackUomCode?: string | null; storagePackQty?: number | null
  dispatchPackUomCode?: string | null; dispatchPackQty?: number | null
}

async function setLang(page: Page, lang: Lang) {
  await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
}

/** Captura en claro y en oscuro, comprobando antes que la página no se desplace de lado. */
async function shot(page: Page, name: string, target: Locator | Page = page) {
  mkdirSync(SHOTS, { recursive: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${name}: sin desplazamiento horizontal`).toBe(true)
  await page.mouse.move(0, 0)
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((v) => document.documentElement.setAttribute('data-theme', v), theme)
    await page.waitForTimeout(250)
    await target.screenshot({ path: `${SHOTS}/${name}-${theme === 'light' ? 'claro' : 'oscuro'}.png`, animations: 'disabled', caret: 'hide' })
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
}

/** Nada del bloque se sale de su ancho (cuadros, rótulos y textos). */
const fits = (block: Locator) =>
  block.evaluate((el) => {
    const right = el.getBoundingClientRect().right + 1
    return el.scrollWidth <= el.clientWidth + 1 && Array.from(el.querySelectorAll('input, label, p')).every((x) => x.getBoundingClientRect().right <= right)
  })

async function packsOf(request: APIRequestContext, publicId: string): Promise<Packs> {
  const p = await ok<{ product: Packs }>(request.get(`${API_URL}/api/v1/products/${publicId}`, { headers: await apiHeaders(request) }), 'producto')
  const { packUomCode, packQty, storagePackUomCode, storagePackQty, dispatchPackUomCode, dispatchPackQty } = p.product
  // el API omite los campos vacíos: aquí vacío siempre es null
  return { packUomCode: packUomCode ?? null, packQty: packQty ?? null, storagePackUomCode: storagePackUomCode ?? null, storagePackQty: storagePackQty ?? null, dispatchPackUomCode: dispatchPackUomCode ?? null, dispatchPackQty: dispatchPackQty ?? null }
}

for (const lang of ['es', 'en'] as const) {
  test(`E15–E17 (${lang}): el bloque Empaque del producto con la casilla y los tres renglones`, async ({ page, request, isMobile }) => {
    const x = L[lang]
    const device = isMobile ? 'movil' : 'escritorio'
    const sku = `EMP-${LETTERS}-${lang.toUpperCase()}${isMobile ? 'M' : 'D'}`
    await login(page)
    await setLang(page, lang)

    // ---- E15: producto nuevo
    await page.goto('/warehouse/products')
    await page.getByRole('button', { name: x.create, exact: true }).click()
    let dlg = page.getByRole('dialog', { name: x.create })
    let block = dlg.getByRole('region', { name: x.block, exact: true })
    const same = () => block.getByRole('switch', { name: x.same })
    const row = (i: number) => block.getByRole('group', { name: x.rows[i], exact: true })
    const unit = (scope: Locator) => scope.getByRole('combobox', { name: x.unit })
    const qty = (scope: Locator) => scope.getByRole('spinbutton', { name: x.qty })
    await expect(same()).toBeChecked({ timeout: 30_000 })
    await expect(block.getByRole('group')).toHaveCount(0)
    await expect(unit(block)).toHaveCount(1)
    await expect(unit(block)).toHaveValue('')
    await expect(qty(block)).toHaveValue('')
    await expect(block.getByText(x.perUnit, { exact: true })).toBeVisible()
    expect(await fits(block)).toBe(true)
    expect((await block.boundingBox())!.height, 'el bloque con un renglón es compacto').toBeLessThan(isMobile ? 400 : 270)
    await shot(page, `e15-nuevo-${lang}-${device}`, block)
    await block.scrollIntoViewIfNeeded()
    await shot(page, `e15-nuevo-ventana-${lang}-${device}`)

    // ---- E16: Caja de 12, desmarcar y vaciar Almacenaje
    await dlg.getByLabel(/^SKU/).fill(sku)
    await dlg.getByLabel(x.name).fill(`Empaques ${sku}`)
    await unit(block).click()
    await block.getByRole('option', { name: x.box, exact: true }).click()
    await qty(block).fill('12')
    await expect(block.getByText(x.perUnit, { exact: true })).toHaveCount(0)
    await same().click()
    for (const i of [0, 1, 2]) {
      await expect(unit(row(i))).toHaveValue(x.box)
      await expect(qty(row(i))).toHaveValue('12')
    }
    await shot(page, `e16-tres-iguales-${lang}-${device}`, block)
    await row(1).getByRole('button', { name: x.clear }).click()
    await qty(row(1)).fill('')
    await expect(row(1).getByText(x.perUnit, { exact: true })).toBeVisible()
    await expect(block.getByText(x.perUnit, { exact: true })).toHaveCount(1)
    expect(await fits(block)).toBe(true)
    expect((await block.boundingBox())!.height, 'el bloque con tres renglones').toBeLessThan(isMobile ? 620 : 460)
    await shot(page, `e16-almacenaje-vacio-${lang}-${device}`, block)

    const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/v1/products'))
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    const response = await created
    expect(response.ok(), await response.text()).toBeTruthy()
    const publicId = ((await response.json()) as { product: { publicId: string } }).product.publicId
    expect(await packsOf(request, publicId)).toEqual({ packUomCode: 'BOX', packQty: 12, storagePackUomCode: null, storagePackQty: null, dispatchPackUomCode: 'BOX', dispatchPackQty: 12 })

    // ---- E17: tres distintos; volver a marcar pide confirmar
    await ok(
      request.patch(`${API_URL}/api/v1/products/${publicId}`, {
        headers: await apiHeaders(request),
        data: { packUom: 'PALLET', packQty: 480, storagePackUom: 'BOX', storagePackQty: 12, dispatchPackUom: 'BOX', dispatchPackQty: 6 },
      }),
      'tres empaques distintos',
    )
    await page.goto(`/warehouse/products/${publicId}`)   // la ficha abre el editor sola
    dlg = page.getByRole('dialog').first()
    block = dlg.getByRole('region', { name: x.block, exact: true })
    await expect(same()).not.toBeChecked({ timeout: 30_000 })
    await expect(qty(row(0))).toHaveValue('480')
    await expect(qty(row(1))).toHaveValue('12')
    await expect(qty(row(2))).toHaveValue('6')
    await shot(page, `e17-tres-distintos-${lang}-${device}`, block)

    await same().click()
    const ask = page.getByRole('dialog', { name: x.ask })
    await expect(ask).toContainText(x.message)
    await shot(page, `e17-confirmar-${lang}-${device}`)
    await ask.getByRole('button', { name: x.cancel, exact: true }).click()
    await expect(ask).toHaveCount(0)
    await expect(same()).not.toBeChecked()
    await expect(qty(row(1))).toHaveValue('12')

    await same().click()
    await ask.getByRole('button', { name: x.use, exact: true }).click()
    await expect(same()).toBeChecked()
    await expect(block.getByRole('group')).toHaveCount(0)
    await expect(unit(block)).toHaveValue(x.pallet)
    await expect(qty(block)).toHaveValue('480')
    const patched = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith(`/api/v1/products/${publicId}`))
    await dlg.getByRole('button', { name: x.save, exact: true }).click()
    expect((await patched).ok()).toBeTruthy()
    expect(await packsOf(request, publicId)).toEqual({
      packUomCode: 'PALLET', packQty: 480, storagePackUomCode: 'PALLET', storagePackQty: 480, dispatchPackUomCode: 'PALLET', dispatchPackQty: 480,
    })
  })
}

test('E18: la lista de productos usa el empaque de almacenaje en la columna y en el equivalente del disponible', async ({ page, request, isMobile }) => {
  const device = isMobile ? 'movil' : 'escritorio'
  const tag = `${LETTERS}${isMobile ? 'M' : 'D'}`
  const headers = await apiHeaders(request)
  const sku = `${FIRST}-${isMobile ? 'M' : 'D'}1`
  const looseSku = `${FIRST}-${isMobile ? 'M' : 'D'}2`
  const three = await ok<{ product: { publicId: string } }>(
    request.post(`${API_URL}/api/v1/products`, {
      headers,
      data: { sku, name: 'Tres empaques', trackingType: 'NONE', packUom: 'PALLET', packQty: 480, storagePackUom: 'BOX', storagePackQty: 12, dispatchPackUom: 'PACK', dispatchPackQty: 6 },
    }),
    'producto con tres empaques',
  )
  // se recibe por tarima pero se guarda suelto: la columna queda vacía
  await ok(
    request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: looseSku, name: 'Se guarda suelto', trackingType: 'NONE', packUom: 'PALLET', packQty: 20, clearStoragePack: true, clearDispatchPack: true } }),
    'producto que se guarda por unidad',
  )
  const wh = (await ok<{ publicId: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes'))[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `E${tag}`.slice(0, 10), name: `Empaques ${tag}`, zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `EMP-${tag}` } }), 'posición')
  await ok(
    request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: three.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 40, reason: 'FOUND', notes: 'recorrido de empaques' } }),
    'existencia',
  )

  await login(page)
  for (const lang of ['es', 'en'] as const) {
    const x = L[lang]
    await setLang(page, lang)
    await page.goto('/warehouse/products')
    // en escritorio es una fila de la tabla; a 360 px, una tarjeta
    const item = (code: string) => page.locator('tbody tr, li.dt-card', { hasText: code })
    await expect(item(sku)).toBeVisible({ timeout: 30_000 })
    await expect(item(sku).getByText(x.list, { exact: true })).toBeVisible()
    await expect(item(sku).getByTitle(x.equivalent)).toHaveText('40')
    await expect(item(sku)).not.toContainText(x.pallet)
    await expect(item(looseSku)).toBeVisible()
    await expect(item(looseSku)).not.toContainText(x.pallet)
    if (!isMobile) expect((await item(sku).boundingBox())!.height, 'la fila no crece').toBeLessThanOrEqual(64)
    await item(sku).scrollIntoViewIfNeeded()
    await shot(page, `e18-lista-${lang}-${device}`)
  }
})
