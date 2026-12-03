// Lote 254 (Lote E del plan de numeración) — el formato de paquete del cliente DEBE llevar {client}. Contra el API real de pruebas (SIN correo: Brevo__ApiKey
// vacía, Auth__Onboarding__Enabled=false). Crea un cliente por API y recorre su ficha → panel «Numeración»: la ayuda explica que el paquete lleva {client},
// un formato sin {client} se rechaza con el mensaje exacto del servidor en el idioma de la pantalla (en vivo y al guardar), uno con {client} muestra el
// siguiente número de ejemplo con el código del cliente y se guarda.
// Mide: sin scroll horizontal y el panel no se desborda. Escritorio (es/claro y en/oscuro) y 360 px (es/oscuro y en/claro).
// Capturas en SHOTS_DIR (por omisión docs/frontend/lote254-capturas/).
// Correr: API_URL=http://localhost:5084 npx playwright test lote254-paquete --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

import { API_URL, LETTERS, apiHeaders, login, ok, tenantDay } from './staffHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(240_000)
test.describe.configure({ mode: 'serial' })

const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/frontend/lote254-capturas/', import.meta.url))
const MSG_ES = 'El formato del paquete debe llevar {client}: es lo que evita que dos clientes repitan el mismo número de paquete.'
const MSG_EN = 'The package format must include {client}: it is what prevents two clients from repeating the same package number.'

const ctx = { clientPublicId: '', clientCode: '', clientName: `PAQUETE L254 ${LETTERS}` }
type Json = Record<string, unknown>

test.beforeAll(async ({ request }) => {
  const headers = await apiHeaders(request)
  const post = <T>(path: string, data: Json, what: string) => ok<T>(request.post(`${API_URL}${path}`, { headers, data }), what)
  const client = await post<{ publicId: string; code?: string }>('/api/v1/clients', { name: ctx.clientName, contract: { startDate: tenantDay(-30), title: 'Contrato L254' } }, 'cliente')
  ctx.clientPublicId = client.publicId
  ctx.clientCode = client.code ?? ''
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

test('Formato de paquete: {client} obligatorio, mensaje en el idioma, ejemplo con el código y se guarda', async ({ page, request, isMobile }) => {
  mkdirSync(SHOTS, { recursive: true })
  const headers = await apiHeaders(request)
  const tag = isMobile ? 'movil' : 'escritorio'
  await login(page)
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: 1700 })
  const looks = isMobile ? ([['es', 'dark'], ['en', 'light']] as const) : ([['es', 'light'], ['en', 'dark']] as const)

  for (const [lang, theme] of looks) {
    const es = lang === 'es'
    const shot = (name: string) => page.screenshot({ path: join(SHOTS, `l254-${name}-${tag}-${lang}-${theme}.png`), fullPage: true })

    await page.goto(`/catalog/clients?client=${ctx.clientPublicId}`)
    await setLook(page, lang, theme)
    const heading = page.getByRole('heading', { name: es ? 'Numeración' : 'Numbering', exact: true }).first()
    await expect(heading).toBeVisible({ timeout: 30_000 })
    await heading.click()
    const panel = heading.locator('xpath=ancestor::section[1]')
    const pkg = panel.getByRole('textbox', { name: es ? 'Número de paquete' : 'Package number', exact: true })
    await expect(pkg).toBeVisible()
    // la ayuda explica que el paquete lleva {client}
    await expect(panel.getByText(es ? 'El formato del paquete tiene que llevar {client}' : 'The package format must include {client} (the client code)', { exact: false }).first()).toBeVisible()

    // 1) un formato SIN {client}: el mensaje exacto del servidor, en el idioma de la pantalla, en vivo y al guardar
    await pkg.fill('PQT-#####')
    await expect(panel.getByText(es ? MSG_ES : MSG_EN).first()).toBeVisible({ timeout: 30_000 })
    await panel.getByRole('button', { name: es ? 'Guardar' : 'Save' }).click()
    await expect(panel.getByText(es ? MSG_ES : MSG_EN).first()).toBeVisible()
    await noHScroll(page, `sin {client} ${tag} ${lang} ${theme}`)
    await shot('sin-client')

    // 2) con {client}: el ejemplo trae el código del cliente y se guarda
    await pkg.fill('PQT-{client}-#####')
    const example = panel.locator('.cnum-ex').last()
    await expect(example.locator('.cnum-val')).toHaveText(new RegExp(`^PQT-${ctx.clientCode}-\\d{5}$`), { timeout: 30_000 })
    const save = panel.getByRole('button', { name: es ? 'Guardar' : 'Save' })
    if (await save.isEnabled()) {
      await save.click()
      await expect(page.locator('.toast.on')).toBeVisible({ timeout: 15_000 })
    }
    await expect(panel.getByText(es ? 'El formato de paquete guardado no lleva {client}' : 'The saved package format does not include {client}')).toHaveCount(0)
    const over = await panel.evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(over, 'el panel no se desborda').toBeLessThanOrEqual(1)
    await noHScroll(page, `con {client} ${tag} ${lang} ${theme}`)
    await shot('con-client')
  }
})
