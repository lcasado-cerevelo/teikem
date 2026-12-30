// Lote 252 (Lote C del plan de numeración) — formato propio del cliente con comodines, contra el API real de pruebas (SIN correo: Brevo__ApiKey vacía,
// Auth__Onboarding__Enabled=false). Prepara por API un cliente con contrato y tarifa y un consignatario con código C0457. Recorre la ficha del cliente →
// panel «Numeración»: la ayuda con los comodines, el SIGUIENTE número de ejemplo que arma el servidor con {consignee} y el año, el patrón de la compañía
// que usa la factura del cliente sin formato propio (FCL-#####), guardar, el rechazo de {client} con el mensaje exacto del servidor, y crea un envío por
// API comprobando que su número es el del ejemplo; luego lo busca en la lista de envíos. Mide: sin scroll horizontal, el panel no se desborda y las
// líneas del ejemplo no se cortan. Escritorio (es/claro y en/oscuro) y 360 px (proyecto «movil»: es/oscuro y en/claro).
// Capturas en SHOTS_DIR (por omisión docs/frontend/lote252-capturas/).
// Correr: WEB_URL=http://localhost:3002 API_URL=http://localhost:5082 npx playwright test lote252-numeracion-cliente --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

import { API_URL, LETTERS, apiHeaders, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(240_000)
test.describe.configure({ mode: 'serial' })

const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/frontend/lote252-capturas/', import.meta.url))
const FORMAT = 'AX-{consignee}-{yyyy}-###'
/** El mensaje exacto del servidor, que contesta en el idioma de la pantalla. */
const CLIENT_MESSAGE = {
  es: 'El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.',
  en: "The client format cannot include {client}: the number already carries this client's own sequence.",
}

const ctx = { clientPublicId: '', consigneePublicId: '', clientName: `NUMERACION L252 ${LETTERS}` }
type Json = Record<string, unknown>

test.beforeAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  const post = <T>(path: string, data: Json, what: string) => ok<T>(request.post(`${API_URL}${path}`, { headers, data }), what)
  const day = tenantDay(-30)
  const client = await post<{ publicId: string; currentContract?: { publicId?: string } | null }>('/api/v1/clients', { name: ctx.clientName, contract: { startDate: day, title: 'Contrato L252' } }, 'cliente')
  const contract = client.currentContract?.publicId ?? ''
  await post(`/api/v1/contracts/${contract}/rate-components`, { kind: 'PER_SERVICE', serviceType: 'STANDARD', packageType: 'BOX', rate: 10, effectiveFrom: day }, 'tarifa')
  await post(`/api/v1/contracts/${contract}/status`, { toCode: 'ACTIVE' }, 'contrato activo')
  const loc = await post<{ publicId: string }>('/api/v1/locations', {
    clientPublicId: client.publicId, code: 'C0457', name: `Farmacia Central ${LETTERS}`, locationType: 'DELIVERY', line1: 'Calle 5 #12', city: 'Ponce', postalCode: '00716', country: 'PR',
  }, 'consignatario')
  ctx.clientPublicId = client.publicId
  ctx.consigneePublicId = loc.publicId
})

async function noHScroll(page: Page, what: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, `scroll horizontal de la página: ${what}`).toBeLessThanOrEqual(1)
}

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(([l, th]) => {
    localStorage.setItem('teikem.lang', l)
    localStorage.setItem('teikem.theme', th)
    Object.keys(localStorage).filter((k) => k.startsWith('teikem.panel.')).forEach((k) => localStorage.removeItem(k))
  }, [lang, theme] as const)
  await page.reload()
}

test('Numeración del cliente: comodines, siguiente número, {client} rechazado y el envío con ese número', async ({ page, request, isMobile }) => {
  mkdirSync(SHOTS, { recursive: true })
  const headers = await apiHeaders(request)
  const tag = isMobile ? 'movil' : 'escritorio'
  const year = tenantDay(0).slice(0, 4)
  await login(page)
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: 1600 })
  const looks = isMobile ? ([['es', 'dark'], ['en', 'light']] as const) : ([['es', 'light'], ['en', 'dark']] as const)

  for (const [lang, theme] of looks) {
    const es = lang === 'es'
    const shot = (name: string) => page.screenshot({ path: join(SHOTS, `l252-${name}-${tag}-${lang}-${theme}.png`), fullPage: true })

    // 1) la ficha del cliente → panel «Numeración»
    await page.goto(`/catalog/clients?client=${ctx.clientPublicId}`)
    await setLook(page, lang, theme)
    const heading = page.getByRole('heading', { name: es ? 'Numeración' : 'Numbering', exact: true }).first()
    await expect(heading).toBeVisible({ timeout: 30_000 })
    await heading.click()
    const panel = heading.locator('xpath=ancestor::section[1]')
    const order = panel.getByRole('textbox', { name: es ? 'Número de envío' : 'Shipment number', exact: true })
    await expect(order).toBeVisible()
    // la ayuda con los comodines ({client} no)
    await expect(panel.getByText('{consignee}', { exact: true })).toBeVisible()
    await expect(panel.getByText(es ? 'En el número de envío y en la factura {client} no se usa: el consecutivo ya es de este cliente. El paquete sí lleva {client}.' : '{client} is not used in the shipment number or the invoice: the sequence already belongs to this client. The package does use {client}.')).toBeVisible()
    // la factura del cliente sin formato propio usa el de la compañía: FCL-
    await expect(panel.getByText('FCL-#####').first()).toBeVisible({ timeout: 30_000 })
    await expect(panel.locator('.cnum-val', { hasText: /^FCL-\d{5}$/ })).toBeVisible()

    // 2) un formato con comodines: el ejemplo del siguiente número lo arma el servidor con el consignatario del cliente y el año
    await order.fill(FORMAT)
    const example = panel.locator('.cnum-ex').first()
    await expect(example.locator('.cnum-val')).toHaveText(new RegExp(`^AX-C0457-${year}-\\d{3}$`), { timeout: 30_000 })
    await expect(example).toContainText('C0457')
    await noHScroll(page, `numeración ${tag} ${lang} ${theme}`)
    const over = await panel.evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(over, 'el panel no se desborda').toBeLessThanOrEqual(1)
    // cada línea del ejemplo es de una o dos líneas de texto (nada cortado ni amontonado)
    for (const p of await example.locator('p').all()) expect((await p.boundingBox())!.height, 'alto de una línea del ejemplo').toBeLessThanOrEqual(isMobile ? 48 : 34)
    await heading.scrollIntoViewIfNeeded()
    await shot('formato')

    // 3) guardar: el ejemplo pasa a ser el formato guardado (y sigue siendo el siguiente número)
    // (en la segunda vuelta el formato ya está guardado: el botón queda apagado porque no hay cambios)
    const save = panel.getByRole('button', { name: es ? 'Guardar' : 'Save' })
    if (await save.isEnabled()) {
      await save.click()
      await expect(page.locator('.toast.on')).toBeVisible({ timeout: 15_000 })
    }
    await expect(example.locator('.cnum-val')).toHaveText(new RegExp(`^AX-C0457-${year}-\\d{3}$`), { timeout: 30_000 })
    const expected = (await example.locator('.cnum-val').textContent())!.trim()

    // 4) {client} no se admite: el mensaje exacto del servidor, en vivo y al guardar
    await order.fill('AX-{client}-###')
    await expect(panel.getByText(CLIENT_MESSAGE[lang]).first()).toBeVisible({ timeout: 30_000 })
    await panel.getByRole('button', { name: es ? 'Guardar' : 'Save' }).click()
    await expect(panel.getByText(CLIENT_MESSAGE[lang]).first()).toBeVisible()
    await noHScroll(page, `error {client} ${tag} ${lang} ${theme}`)
    await shot('client-rechazado')

    // 5) un envío del cliente sale con el número del ejemplo
    const created = await ok<{ orderNumber: string; clientInvoiceNumber: string }>(request.post(`${API_URL}/api/v1/orders`, {
      headers, data: { clientPublicId: ctx.clientPublicId, consigneeLocationPublicId: ctx.consigneePublicId, serviceType: 'STANDARD', packages: [{ packageType: 'BOX', description: 'Cajas', pieces: 1 }] },
    }), 'envío')
    expect(created.orderNumber).toBe(expected)
    expect(created.clientInvoiceNumber).toMatch(/^FCL-\d{5}$/)

    // 6) el envío en la lista con su número
    await page.goto(`/orders?q=${encodeURIComponent(created.orderNumber)}`)
    await expect(page.getByText(created.orderNumber).first()).toBeVisible({ timeout: 30_000 })
    await noHScroll(page, `envíos ${tag} ${lang} ${theme}`)
    if (!isMobile) {
      const row = page.getByRole('row').filter({ hasText: created.orderNumber }).first()
      if ((await row.count()) > 0) expect((await row.boundingBox())!.height, 'alto de la fila del envío').toBeLessThanOrEqual(64)
    }
    await shot('envio')
  }
})
