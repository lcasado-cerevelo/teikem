// Lote 249 (Lote E) — las dos pantallas que faltaban del recorrido de «Modificar orden»: (a) la segunda aprobación vista por OTRA persona (un usuario con el rol «Supervisor de
// ventas», que trae sales.modify.approve, distinto de quien registró la modificación): el botón «Aprobar y aplicar» antes de aprobar y la ficha después; (b) una orden de venta ya
// FACTURADA (base de facturación «al solicitar»; se factura por una corrida) que, al abrir «Modificar orden», avisa que solo admite adición y muestra la factura en la ficha.
// Contra el API real de pruebas (SIN correo: Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false). Los módulos se encienden por SQL en TenantModule.
// Capturas en SHOTS_DIR (por omisión docs/manual/frontend/img/l249-aprobar-*.png y l249-facturada-*.png): 1440 px es/claro y en/oscuro; 390 px es/oscuro y en/claro (deviceScaleFactor 2).
// Correr: WEB_URL=http://localhost:5176 API_URL=http://localhost:5111 npx playwright test lote249-aprobar --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { ADMIN, API_URL, LETTERS, apiHeaders, login, ok, tenantDay, enableModules } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2 })
test.setTimeout(300_000)
test.describe.configure({ mode: 'serial' })

const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))

const LOOKS = [
  { lang: 'es', theme: 'light', width: 1440, height: 1500, tag: 'escritorio' },
  { lang: 'en', theme: 'dark', width: 1440, height: 1500, tag: 'escritorio' },
  { lang: 'es', theme: 'dark', width: 390, height: 2400, tag: 'movil' },
  { lang: 'en', theme: 'light', width: 390, height: 2400, tag: 'movil' },
] as const

type Json = Record<string, unknown>
type H = Record<string, string>

const APPROVER = { email: `aprobador.${LETTERS.toLowerCase()}@teikem.local`, password: `Aprobador_${LETTERS}_2026!x`, fullName: `Marta Supervisora ${LETTERS}` }

interface Ids {
  pending: { orderId: string; number: string }[] // una modificación pendiente por aspecto (aprobarla cambia la orden)
  invoiced: { orderId: string; number: string; invoiceNumber: string }
}
let S: Ids
let previousTrigger = 'ON_DISPATCH'

test.beforeAll(async ({ request }) => {
  // los enciende la plataforma: al empezar los recorridos el módulo de impuestos está apagado (e2e/globalSetup.ts) y este corre con los de impuestos
  await enableModules(request, ['SALES_ORDERS', 'TAX'])
  const headers = await apiHeaders(request)
  const post = <T>(path: string, data: Json, what: string, h: H = headers) => ok<T>(request.post(`${API_URL}${path}`, { headers: h, data }), what)
  const get = <T>(path: string, what: string) => ok<T>(request.get(`${API_URL}${path}`, { headers }), what)
  const rates = await get<{ code: string }[]>('/api/v1/tax/rates', 'tasas')
  if (!rates.some((r) => r.code === 'IVU249')) {
    await post('/api/v1/tax/rates', { code: 'IVU249', name: 'IVU 11.5 %', effectiveFrom: tenantDay(-400), components: [{ code: 'STATE', name: 'Estatal', percent: 10.5 }, { code: 'CITY', name: 'Municipal', percent: 1 }] }, 'tasa')
  }
  await ok(request.patch(`${API_URL}/api/v1/tax/settings`, { headers, data: { defaultRateCode: 'IVU249' } }), 'tasa por omisión')
  const warehouse = (await get<{ publicId: string }[]>('/api/v1/warehouses', 'almacenes'))[0].publicId
  const p = await post<{ product: { publicId: string } }>('/api/v1/products', { sku: `SOA1-${LETTERS}`, name: `Guantes de nitrilo ${LETTERS}`, trackingType: 'NONE', salePrice: 12.5, purchaseCost: 1 }, 'producto')
  await post('/api/v1/inventory/adjustments', { productPublicId: p.product.publicId, warehousePublicId: warehouse, binId: 2, quantity: 200, reason: 'FOUND', notes: 'e2e lote 249' }, 'existencia')
  const product = p.product.publicId

  // la persona que da la segunda aprobación: rol «Supervisor de ventas» (trae sales.modify.approve), distinta del administrador que registra
  await post('/api/v1/users', { email: APPROVER.email, fullName: APPROVER.fullName, password: APPROVER.password, roles: ['SalesSupervisor'] }, 'usuario aprobador')

  const auth = { authorizedByName: 'Marta Ríos', authorizedByTitle: 'Compras', authorizationChannel: 'PHONE', reason: 'El cliente llamó para cambiar la cantidad.' }
  const order = async (client: string, qty: number) => {
    const o = await post<{ publicId: string; number: string }>('/api/v1/sales-orders', { warehousePublicId: warehouse, clientPublicId: client, lines: [{ productPublicId: product, quantity: qty }], deliveryMode: 'DELIVERY' }, 'orden')
    await post(`/api/v1/sales-orders/${o.publicId}/request`, { allowBackorder: true }, 'solicitar')
    return o
  }
  // (a) cuatro órdenes con segunda aprobación SIEMPRE y una modificación pendiente cada una (el administrador la registra)
  const pending: Ids['pending'] = []
  for (let i = 0; i < LOOKS.length; i++) {
    const client = (await post<{ publicId: string }>('/api/v1/clients', { name: `Cliente SOA ${i + 1} ${LETTERS}` }, 'cliente')).publicId
    await ok(request.patch(`${API_URL}/api/v1/sales-order-changes/settings/clients/${client}`, { headers, data: { approvalMode: 'ALWAYS' } }), 'ajuste del cliente')
    const o = await order(client, 4)
    const full = await get<{ lines: { id: number }[] }>(`/api/v1/sales-orders/${o.publicId}`, 'orden')
    await post(`/api/v1/sales-orders/${o.publicId}/changes`, { ops: [{ kind: 'QTY', lineId: full.lines[0].id, quantity: 6 }], ...auth }, 'modificación pendiente')
    pending.push({ orderId: o.publicId, number: o.number })
  }
  // (b) una orden facturada: base «al solicitar» → la corrida factura lo pedido sin esperar el despacho
  const billing = await get<{ salesBillingTrigger: string }>('/api/v1/billing/settings', 'ajustes de facturación')
  previousTrigger = billing.salesBillingTrigger
  await ok(request.put(`${API_URL}/api/v1/billing/settings`, { headers, data: { salesBillingTrigger: 'ON_REQUEST' } }), 'base «al solicitar»')
  const clientF = (await post<{ publicId: string }>('/api/v1/clients', { name: `Cliente SOA Facturada ${LETTERS}` }, 'cliente facturado')).publicId
  const f = await order(clientF, 5)
  const run = await post<{ id: number }>('/api/v1/billing/runs', { clientPublicId: clientF, periodStart: tenantDay(-30), periodEnd: tenantDay(1) }, 'corrida')
  await post(`/api/v1/billing/runs/${run.id}/review`, {}, 'revisar')
  const reauth = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers, data: { password: ADMIN.password } }), 'reautenticar')
  await post(`/api/v1/billing/runs/${run.id}/approve`, {}, 'aprobar la corrida', { Authorization: `Bearer ${reauth.accessToken}` })
  const runFull = await get<{ invoices: { number: string }[] }>(`/api/v1/billing/runs/${run.id}`, 'corrida')
  expect(runFull.invoices.length, 'la corrida emitió la factura').toBeGreaterThan(0)
  S = { pending, invoiced: { orderId: f.publicId, number: f.number, invoiceNumber: runFull.invoices[0].number } }
})

test.afterAll(async ({ request }: { request: APIRequestContext }) => {
  const headers = await apiHeaders(request)
  await request.put(`${API_URL}/api/v1/billing/settings`, { headers, data: { salesBillingTrigger: previousTrigger } })
})

async function noHScroll(page: Page, what: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, `scroll horizontal de la página: ${what}`).toBeLessThanOrEqual(1)
}

async function noOverflow(page: Page, selector: string, what: string) {
  const over = await page.locator(selector).first().evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(over, `${what} no se desborda`).toBeLessThanOrEqual(1)
}

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(([l, th]) => {
    localStorage.setItem('teikem.lang', l)
    localStorage.setItem('teikem.theme', th)
    Object.keys(localStorage).filter((k) => k.startsWith('teikem.panel.')).forEach((k) => localStorage.removeItem(k))
  }, [lang, theme] as const)
  await page.reload()
}

/** Entra con el aprobador (cierra antes la sesión del navegador). */
async function loginApprover(page: Page) {
  await page.context().clearCookies()
  await page.goto('/login')
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  await page.getByLabel('Correo electrónico').fill(APPROVER.email)
  await page.getByLabel('Contraseña', { exact: true }).fill(APPROVER.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login')
  if (new URL(page.url()).pathname === '/select-tenant') {
    const def = page.locator('.tenant-list button', { hasText: 'Predeterminada' })
    await ((await def.count()) > 0 ? def.first() : page.locator('.tenant-list button').first()).click()
  }
  await page.waitForURL((url) => url.pathname === '/')
}

LOOKS.forEach((look, i) => {
  const { lang, theme, tag } = look
  const L = lang === 'es'
  const dialog = (page: Page) => page.getByRole('dialog').last()

  test(`Segunda aprobación por otra persona ${tag} ${lang}/${theme}`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'el recorrido fija sus propios anchos (1440 y 390)')
    mkdirSync(SHOTS, { recursive: true })
    const shot = (name: string) => page.screenshot({ path: join(SHOTS, `l249-aprobar-${name}-${tag}-${lang}-${theme}.png`) })
    const target = S.pending[i]
    await page.setViewportSize({ width: look.width, height: look.height })
    await loginApprover(page)
    await page.goto(`/sales-orders?order=${target.orderId}`)
    await setLook(page, lang, theme)
    await expect(dialog(page)).toContainText(target.number, { timeout: 30_000 })
    const banner = page.locator('.soc-pending')
    await expect(banner).toBeVisible({ timeout: 30_000 })
    const approve = banner.getByRole('button', { name: L ? 'Aprobar y aplicar' : 'Approve and apply' })
    await expect(approve).toBeVisible()
    await noOverflow(page, '.soc-pending', 'el aviso pendiente')
    const box = (await approve.boundingBox())!
    expect(box.x + box.width, 'el botón «Aprobar y aplicar» cabe en la pantalla').toBeLessThanOrEqual(look.width)
    await noHScroll(page, `aprobar ${tag} ${lang} ${theme}`)
    await banner.scrollIntoViewIfNeeded()
    await shot('pendiente')

    // el detalle de la modificación (sus mismos botones de decisión)
    await banner.getByRole('button', { name: L ? 'Ver el antes y el después' : 'See the before and after' }).click()
    const detail = page.getByRole('dialog', { name: L ? /Modificación n\.º \d+ de/ : /Modification #\d+ of/ })
    await expect(detail).toBeVisible({ timeout: 30_000 })
    await expect(detail.getByRole('button', { name: L ? 'Aprobar y aplicar' : 'Approve and apply' })).toBeVisible()
    await noOverflow(page, '.soc-facts', 'el detalle')
    await shot('detalle')
    await detail.getByRole('button', { name: L ? 'Cerrar' : 'Close' }).last().click()

    // aprobar: se aplica y la ficha queda con la modificación en el historial
    await approve.click()
    await expect(page.locator('.toast.on').filter({ hasText: L ? 'aplicada' : 'applied' })).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.soc-pending')).toHaveCount(0, { timeout: 30_000 })
    await expect(dialog(page).getByText('Marta Ríos').first()).toBeVisible({ timeout: 30_000 })
    await noHScroll(page, `aprobada ${tag} ${lang} ${theme}`)
    await shot('aplicada')
  })

  test(`Orden facturada ${tag} ${lang}/${theme}`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'el recorrido fija sus propios anchos (1440 y 390)')
    mkdirSync(SHOTS, { recursive: true })
    const shot = (name: string) => page.screenshot({ path: join(SHOTS, `l249-facturada-${name}-${tag}-${lang}-${theme}.png`) })
    const { orderId, number, invoiceNumber } = S.invoiced
    await page.setViewportSize({ width: look.width, height: look.height })
    await login(page)
    await page.goto(`/sales-orders?order=${orderId}`)
    await setLook(page, lang, theme)
    await expect(dialog(page)).toContainText(number, { timeout: 30_000 })
    await expect(dialog(page)).toContainText(invoiceNumber, { timeout: 30_000 })
    await noHScroll(page, `ficha facturada ${tag} ${lang} ${theme}`)
    await shot('ficha')
    await dialog(page).getByRole('button', { name: L ? 'Modificar orden' : 'Modify order' }).click()
    await expect(page.getByText(L ? 'ya está facturada' : /already invoiced|is already billed/i).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(L ? 'solo se le puede añadir' : 'it can only be added to').first()).toBeVisible()
    await expect(page.getByText(invoiceNumber).first()).toBeVisible()
    await noHScroll(page, `modificar facturada ${tag} ${lang} ${theme}`)
    await shot('modificar')
  })
})
