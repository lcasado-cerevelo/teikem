// Mensajes bilingües F7 (N3) — Kemi y la FAQ completos en inglés, en pantalla. Contra el API real de pruebas (SIN correo).
// (a) Personal: con la interfaz en inglés, Kemi responde en inglés con su fuente; se cambia a español SIN recargar y la siguiente respuesta sale en español.
// (b) Portal del cliente (app-cliente exportada a web, con el API simulado como visual-check.cjs): lo mismo y NADA del personal.
// Capturas es/en y claro/oscuro: docs/manual/frontend/img/f7-*.png.
// Requisito del portal: `npm run export:visual` en app-cliente (genera dist-visual).
// Correr: WEB_URL=http://localhost:5732 API_URL=http://localhost:5731 npx playwright test f7-kemi-ingles --project=escritorio --no-deps --trace off --workers=1
import { createServer, type Server } from 'node:http'
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { login } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 1 })
test.setTimeout(120_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const PORTAL_DIR = process.env.PORTAL_EXPORT_DIR ?? fileURLToPath(new URL('../../app-cliente/dist-visual/', import.meta.url))
const PORTAL_PORT = Number(process.env.PORTAL_PORT ?? 5733)

type Lang = 'es' | 'en'
const readDict = (l: Lang) => JSON.parse(readFileSync(fileURLToPath(new URL(`../src/kernel/i18n/${l}.json`, import.meta.url)), 'utf-8')) as Record<string, unknown>
const dict: Record<Lang, Record<string, unknown>> = { es: readDict('es'), en: readDict('en') }
/** Texto de interfaz de la web del personal en un idioma. */
const tr = (lang: Lang, key: string): string => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict[lang]) as string
/** El nombre del idioma («Español») es legítimo dentro de un texto en inglés. */
const noName = (s: string) => s.replace(/Español/g, '')
const SPANISH = /[áéíóúñ¿¡]|\b(el|la|los|las|para|cómo|con|una|que)\b/i
const ENGLISH_STOP = /\b(the|and|how|you|with|your|this)\b/i

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((th) => { localStorage.setItem('teikem.theme', th); document.documentElement.setAttribute('data-theme', th) }, theme)
  await page.waitForTimeout(250)
}

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: join(SHOTS, `f7-${name}.png`), animations: 'disabled', caret: 'hide' })
}

/** Cambia el idioma con el selector de la barra (sin recargar). */
async function pickLang(page: Page, from: Lang, to: Lang) {
  await page.getByRole('button', { name: tr(from, 'shell.language') }).click()
  await page.getByRole('menuitemradio', { name: tr(to, 'lang.' + to) }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', to)
}

/** Abre Kemi, entra a «Pregúntame…», hace la pregunta y devuelve la lista de opciones (título, fuente). */
async function askStaff(page: Page, lang: Lang, question: string) {
  const panel = page.getByRole('dialog', { name: tr(lang, 'notifications.kemi.name') })
  if (!(await panel.isVisible())) await page.getByRole('button', { name: tr(lang, 'notifications.kemi.fab') }).click()
  await panel.getByRole('button', { name: tr(lang, 'notifications.kemi.optAsk') }).click()
  await panel.getByRole('textbox', { name: tr(lang, 'notifications.kemi.askLabel') }).fill(question)
  await panel.getByRole('button', { name: tr(lang, 'notifications.kemi.askSend'), exact: true }).click()
  const hits = panel.locator('.kemi-hit')
  await expect(hits.first()).toBeVisible({ timeout: 30_000 })
  return { panel, hits }
}

test('Kemi del personal responde en inglés con su fuente y cambia a español sin recargar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page)
  await page.evaluate(() => { (window as unknown as { __marca: string }).__marca = 'sin-recarga' })
  // el idioma de la cuenta queda guardado en el servidor: se parte de lo que muestre la pantalla
  const current = (await page.locator('html').getAttribute('lang')) === 'en' ? 'en' : 'es'
  if (current !== 'en') await pickLang(page, current, 'en')

  const questions = ['how do I sign in and recover my password', 'how do I create a warehouse transfer', 'how do I import orders from a file']
  let n = 0
  for (const q of questions) {
    const { panel, hits } = await askStaff(page, 'en', q)
    const count = await hits.count()
    expect(count).toBeGreaterThan(0)
    // cada opción trae título y su fuente (capítulo › sección) en inglés
    for (let i = 0; i < count; i++) {
      const text = (await hits.nth(i).innerText()).trim()
      expect(noName(text), `opción ${i} de «${q}»`).not.toMatch(SPANISH)
      expect(await hits.nth(i).locator('small').innerText()).toMatch(/\S/)
    }
    if (n === 0) {
      await shot(page, 'kemi-personal-en-lista')
      await setTheme(page, 'dark')
      await shot(page, 'kemi-personal-en-lista-dark')
      await setTheme(page, 'light')
    }
    await hits.first().click()
    const answer = panel.getByRole('article')
    await expect(answer).toBeVisible()
    const body = await answer.innerText()
    expect(body.length).toBeGreaterThan(40)
    expect(noName(body), `respuesta a «${q}»`).not.toMatch(/[áéíóúñ¿¡]/)
    expect(body).toMatch(ENGLISH_STOP)
    if (n === 0) {
      await shot(page, 'kemi-personal-en')
      await setTheme(page, 'dark')
      await shot(page, 'kemi-personal-en-dark')
      await setTheme(page, 'light')
    }
    n++
    await panel.getByRole('button', { name: tr('en', 'notifications.kemi.askBack'), exact: true }).last().click()
  }

  // a español SIN recargar: el panel se cierra al tocar el selector y la siguiente respuesta sale en español
  await pickLang(page, 'en', 'es')
  expect(await page.evaluate(() => (window as unknown as { __marca?: string }).__marca)).toBe('sin-recarga')
  const { panel, hits } = await askStaff(page, 'es', 'cómo importo órdenes desde un archivo')
  const text = (await hits.first().innerText()).trim()
  expect(text).not.toMatch(/\b(the|how|you|with)\b/i)
  await hits.first().click()
  const body = await panel.getByRole('article').innerText()
  expect(body).toMatch(/[áéíóúñ]|\b(el|la|los|para|con)\b/i)
  expect(body).not.toMatch(/\b(the|and|you|with|your)\b/i)
  await shot(page, 'kemi-personal-es')
  await setTheme(page, 'dark')
  await shot(page, 'kemi-personal-es-dark')
  await setTheme(page, 'light')
  expect(await page.evaluate(() => (window as unknown as { __marca?: string }).__marca)).toBe('sin-recarga')
})

// ---------------------------------------------------------------- portal del cliente
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.css': 'text/css', '.svg': 'image/svg+xml' }
let portal: Server

test.describe('portal del cliente', () => {
  test.skip(!existsSync(PORTAL_DIR), 'falta la exportación web de app-cliente (npm run export:visual)')
  test.beforeAll(async () => {
    portal = createServer((req, res) => {
      let f = join(PORTAL_DIR, decodeURIComponent((req.url ?? '/').split('?')[0]))
      if (!existsSync(f) || statSync(f).isDirectory()) f = join(PORTAL_DIR, 'index.html')
      res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' })
      createReadStream(f).pipe(res)
    })
    await new Promise<void>((r) => portal.listen(PORTAL_PORT, r))
  })
  test.afterAll(async () => { portal.closeAllConnections(); await new Promise((r) => portal.close(r)) })

  const ptr = (lang: Lang, key: string): string => tr(lang, key)

  test('Kemi del portal responde en inglés y en español, sin nada del personal', async ({ page }) => {
    const uuid = '00000000-0000-4000-8000-000000000007'
    await page.addInitScript(() => {
      localStorage.setItem('teikem.cliente.lang', 'en')
      localStorage.setItem('teikem.cliente.session', JSON.stringify({ accessToken: 'a', refreshToken: 'r', accessExpiresAtUtc: '2099-01-01T00:00:00Z', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', tenantId: 1 }))
    })
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request()
      const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h })
      const p = new URL(req.url()).pathname.replace('/api/v1/portal', '')
      const json = (b: unknown) => route.fulfill({ status: 200, headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify(b) })
      if (p === '/me') return json({ fullName: 'Luis Casado', email: 'luis@axiscare.com', mfaEnabled: true, currentClient: { publicId: uuid, name: 'AxisCare', tenantName: 'Advance Logistics', isCurrent: true }, clients: [{ publicId: uuid, name: 'AxisCare', tenantName: 'Advance Logistics', isCurrent: true }], capabilities: { transport: true, warehouse: true, canSeeValue: true, canCreateProducts: false, canCreateArrivals: false, canCreateExits: false, companyName: 'Advance Depot' } })
      if (p === '/brand') return json({ brandingJson: null, logoSlots: [] })
      if (p === '/summary') return json({ totalOrders: 0, byStatus: [], recentOrders: [] })
      if (p === '/messages/unread' || p === '/consignee-messages/unread') return json({ unread: 0 })
      if (req.url().endsWith('/api/v1/me/language')) return json({ lang: 'en' })
      if (req.url().endsWith('/auth/trusted-browsers')) return json([])
      if (p === '/consignee-notices' && req.method() === 'GET') return json({ enabled: false, lang: 'en', emailConfigured: false, canEdit: false })
      if (p === '/auth/config') return json({ captchaRequired: false })
      return json({})
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`http://localhost:${PORTAL_PORT}/`)
    const fab = page.getByTestId('kemi-fab')
    await expect(fab).toBeVisible({ timeout: 60_000 })

    const askPortal = async (q: string) => {
      if (!(await page.getByTestId('kemi-panel').isVisible())) await fab.click()
      await page.getByTestId('kemi-opt-ask').click()
      await page.getByTestId('kemi-input').fill(q)
      await page.getByTestId('kemi-send').click()
      await expect(page.getByTestId('kemi-hit-0')).toBeVisible({ timeout: 30_000 })
    }
    const backToStart = async () => {
      await page.getByTestId('kemi-hit-0').or(page.getByTestId('kemi-answer')).first().waitFor()
      for (let i = 0; i < 3 && (await page.getByTestId('kemi-ask').isVisible()); i++) {
        const back = page.getByTestId('kemi-ask').getByRole('button', { name: /^(Back|Volver)/ }).last()
        await back.click()
        if (await page.getByTestId('kemi-opt-ask').isVisible()) break
      }
    }
    const STAFF = /\b(dispatcher|despachador|ruta del chofer|driver app|permission|permiso|RequirePermission|backoffice)\b/i

    for (const [i, q] of ['how do I track my shipment', 'how do I see my invoices', 'how do I change the language'].entries()) {
      await askPortal(q)
      const hitsText = await page.locator('[data-testid^="kemi-hit-"]').allInnerTexts()
      expect(hitsText.length).toBeGreaterThan(0)
      for (const h of hitsText) expect(noName(h), `opción de «${q}»`).not.toMatch(SPANISH)
      expect(hitsText.join(' ')).not.toMatch(STAFF)
      await page.getByTestId('kemi-hit-0').click()
      const body = await page.getByTestId('kemi-answer').innerText()
      expect(body.length).toBeGreaterThan(30)
      expect(noName(body)).not.toMatch(/[áéíóúñ¿¡]/)
      expect(body).not.toMatch(STAFF)
      if (i === 0) {
        await shot(page, 'kemi-portal-en')
        await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400)
        await shot(page, 'kemi-portal-en-dark')
        await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(400)
      }
      await page.getByRole('button', { name: ptr('en', 'notifications.kemi.askBack'), exact: true }).last().click()
      await page.getByTestId('kemi-close').click()
    }

    // a español SIN recargar (selector de Ajustes): la siguiente respuesta sale en español
    await page.evaluate(() => { (window as unknown as { __marca: string }).__marca = 'sin-recarga' })
    await page.getByRole('tab', { name: /Settings/ }).or(page.getByRole('link', { name: /Settings/ })).first().click()
    await page.getByTestId('lang-es').click()
    await expect(page.getByRole('tab', { name: /Ajustes/ }).or(page.getByRole('link', { name: /Ajustes/ })).first()).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __marca?: string }).__marca)).toBe('sin-recarga')
    await askPortal('cómo veo mis facturas')
    const hitsEs = (await page.locator('[data-testid^="kemi-hit-"]').allInnerTexts()).join(' ')
    expect(hitsEs).not.toMatch(/\b(the|how|you|with|your)\b/i)
    expect(hitsEs).not.toMatch(STAFF)
    await page.getByTestId('kemi-hit-0').click()
    const bodyEs = await page.getByTestId('kemi-answer').innerText()
    expect(bodyEs).toMatch(/[áéíóúñ]|\b(el|la|los|para|con|tus)\b/i)
    expect(bodyEs).not.toMatch(/\b(the|and|you|with|your)\b/i)
    expect(bodyEs).not.toMatch(STAFF)
    await shot(page, 'kemi-portal-es')
    await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400)
    await shot(page, 'kemi-portal-es-dark')
    await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(400)
    await page.getByTestId('kemi-close').click()
    await page.getByTestId('lang-en').click()
  })
})
