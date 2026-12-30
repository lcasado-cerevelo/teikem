// Mensajes bilingües F1 — con la interfaz en INGLÉS, errores que manda el servidor en formularios y por API, contra el API real de pruebas (SIN correo).
// Comprueba que no queda texto en español en los mensajes y deja capturas en SHOTS_DIR (por omisión docs/manual/frontend/img/f1-mensajes-*.png).
// Correr: WEB_URL=http://localhost:5176 API_URL=http://localhost:5111 npx playwright test mensajes-f1 --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { API_URL, LETTERS, apiHeaders, login } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2 })
test.setTimeout(90_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
/** Palabras y signos que delatan español en un mensaje (heurística: acentos, ñ, ¿¡ y palabras comunes de los mensajes). */
const SPANISH = /[áéíóúñ¿¡]|\b(no puede|debe|indique|obligatorio|obligatoria|ya existe|no existe|no encontrad[oa]|el|la|los|las|del|con|para|una?)\b /i
const limpio = (texto: string) => expect(texto, `texto en español: ${texto}`).not.toMatch(SPANISH)

async function toEnglish(page: Page) {
  await page.evaluate(() => localStorage.setItem('teikem.lang', 'en'))
  await page.reload()
}

test('Errores del servidor en inglés: por API en cada tipo', async ({ request }) => {
  const h = { ...(await apiHeaders(request)), 'Accept-Language': 'en' }
  const casos: Array<[string, string, object | undefined, number]> = [
    ['POST', '/api/v1/clients', {}, 400],
    ['GET', '/api/v1/clients/00000000-0000-0000-0000-000000000001', undefined, 404],
    ['POST', '/api/v1/products', { sku: '', name: '' }, 400],
    ['GET', '/api/v1/sales-orders/00000000-0000-0000-0000-000000000001', undefined, 404],
    ['POST', '/api/v1/sales-orders/00000000-0000-0000-0000-000000000001/request', {}, 404],
  ]
  for (const [m, p, body, status] of casos) {
    const res = await request.fetch(`${API_URL}${p}`, { method: m, headers: h, data: body })
    expect(res.status(), `${m} ${p}`).toBe(status)
    const json = (await res.json()) as { title?: string; errors?: Record<string, string[]> }
    limpio(json.title ?? '')
    for (const msgs of Object.values(json.errors ?? {})) for (const msg of msgs) limpio(msg)
  }
  // sin cabecera de idioma: español como siempre
  const es = await request.fetch(`${API_URL}/api/v1/clients`, { method: 'POST', headers: await apiHeaders(request), data: {} })
  const esJson = (await es.json()) as { title?: string; errors?: Record<string, string[]> }
  expect(JSON.stringify(esJson)).toMatch(/[áéíóúñ]|obligatorio|Indique|Datos/i)
})

test('Errores del servidor en inglés: formularios de la pantalla', async ({ page, request }) => {
  // el SKU que se va a repetir es propio de esta corrida (antes era uno fijo que solo existía en la base donde se escribió el recorrido)
  const sku = `F1REP-${LETTERS}${Math.random().toString(36).slice(2, 5).toUpperCase()}`
  const first = await request.post(`${API_URL}/api/v1/products`, { headers: await apiHeaders(request), data: { sku, name: 'First product', trackingType: 'NONE' } })
  expect(first.ok(), await first.text()).toBeTruthy()
  mkdirSync(SHOTS, { recursive: true })
  await login(page)
  await toEnglish(page)
  const dialog = () => page.getByRole('dialog').last()

  // 1) Clientes: «Nuevo cliente» sin nombre → error por campo del servidor
  await page.goto('/catalog/clients')
  await page.getByRole('button', { name: /^New client$/ }).click()
  await dialog().getByRole('button', { name: /^(Save|Create)/ }).click()
  await page.waitForTimeout(1500)
  const texto1 = (await dialog().innerText()) + ' ' + (await page.locator('[role=alert], .ferr, .toast').allInnerTexts()).join(' ')
  await page.screenshot({ path: join(SHOTS, 'f1-mensajes-cliente-sin-nombre.png') })
  limpio(texto1.replace(/\s+/g, ' ').slice(0, 1200))

  // 2) Productos: SKU repetido → error del servidor
  await page.goto('/warehouse/products')
  await page.getByRole('button', { name: /^New product$/ }).click()
  await dialog().getByLabel(/^SKU/).fill(sku)
  await dialog().getByLabel(/^Name/).first().fill('Duplicado de prueba')
  await dialog().getByRole('button', { name: /^(Save|Create)/ }).click()
  await page.waitForTimeout(2000)
  await dialog().evaluate((el) => el.querySelectorAll('*').forEach((n) => { if (n.scrollTop > 0) n.scrollTop = 0 }))
  const avisos = [...(await dialog().locator('[role=alert], .ferr, .err, .toast').allInnerTexts()), ...(await page.locator('.toast').allInnerTexts())].filter(Boolean)
  console.log('AVISOS:', JSON.stringify(avisos))
  expect(avisos.length, 'el servidor debe haber respondido con un error visible').toBeGreaterThan(0)
  await dialog().locator('.ferr, [role=alert]').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(SHOTS, 'f1-mensajes-producto-repetido.png') })
  const texto2 = (await dialog().innerText()) + ' ' + avisos.join(' ')
  limpio(texto2.replace(/\s+/g, ' ').slice(0, 1200))
})
