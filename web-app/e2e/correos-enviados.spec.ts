// «Correos enviados» (2026-12-17) con el API real SIN correo (scripts/api-para-pruebas.ps1: sin llave de Brevo, así que el aviso al administrador sale
// solo por la campana y su correo queda «Sin correo»), como administrador de la plataforma: el botón en Ajustes, el consumo con filtros y totales, crear
// un límite (y que el que ya pasó el 80 % avise al guardar), el historial de avisos y la cuenta de Brevo (el nombre de la variable: uno ajeno se rechaza).
// Deja todo como estaba (borra sus límites y quita la variable). Capturas del manual: docs/manual/frontend/img/correos-enviados-<paso>.png; capturas de
// revisión (claro/oscuro, es/en, 360 px) en la carpeta de resultados de la prueba.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { sqlcmd } from './sqlHelpers'
import { companyName } from './companyHelpers'
import { LETTERS, shot } from './staffHelpers'

const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_ADMIN_PASSWORD ?? 'Teikem_Admin_2026!' }

test.use({ locale: 'es-PR' })
test.setTimeout(240_000)

/** Entra como la plataforma a la compañía de las pruebas (`company`): ve todas, y la primera de la lista puede ser una que dejó otra corrida (o estar desactivada). */
async function loginAsPlatform(page: Page, company: string) {
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(PLATFORM.email)
  await page.getByLabel('Contraseña', { exact: true }).fill(PLATFORM.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname !== '/login', { timeout: 30_000 })
  if (new URL(page.url()).pathname === '/select-tenant') await page.locator('.tenant-list button').filter({ hasText: company }).first().click()
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 })
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((th) => { localStorage.setItem('teikem.theme', th); document.documentElement.setAttribute('data-theme', th) }, theme)
}

/** Sin scroll horizontal de página ni contenido fuera del ancho (como en f6.spec.ts; `.seg` tiene scroll propio). */
async function expectNoHorizontalScroll(page: Page) {
  const offenders = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const out: string[] = []
    const describe = (el: Element) => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')}`
    for (const sel of ['.stage', '.main', '.bar'])
      document.querySelectorAll<HTMLElement>(sel).forEach((el) => { if (el.scrollWidth > el.clientWidth + 1) out.push(`${describe(el)} ${el.scrollWidth} > ${el.clientWidth}`) })
    document.querySelectorAll('.stage *').forEach((el) => {
      if (el.parentElement?.closest('.seg')) return
      const s = getComputedStyle(el)
      if (s.visibility === 'hidden' || s.display === 'none') return
      const r = el.getBoundingClientRect()
      if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) out.push(`${describe(el)} [${Math.round(r.left)}, ${Math.round(r.right)}]`)
    })
    return out
  })
  expect(offenders, offenders.slice(0, 5).join('\n')).toEqual([])
}

/** Captura de revisión (no del manual): tema y ancho en el nombre. */
async function review(page: Page, info: TestInfo, name: string) {
  await page.waitForLoadState('networkidle')
  await page.mouse.move(0, 0)
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true, animations: 'disabled', caret: 'hide' })
}

async function openTab(page: Page, label: string) {
  await page.getByRole('tab', { name: label }).click()
}

test('Correos enviados: consumo, límite que avisa al guardar, historial y cuenta de Brevo', async ({ page, request }, testInfo) => {
  const mobile = testInfo.project.name.startsWith('movil')
  if (!mobile) await page.setViewportSize({ width: 1366, height: 900 })
  // la compañía de las pruebas se llama distinto en cada base («Advance Logistics» en el CI): se pregunta al API
  const company = await companyName(request)
  // consumo del día: contra los límites solo cuenta lo que sale por el proveedor, y este API no tiene llave (NUNCA se manda un correo de verdad), así que se
  // siembra un renglón de la bitácora diaria (solo números) para que el límite chico nazca pasado del 80 %; se borra al terminar
  const account = `E2E_${LETTERS}${mobile ? 'M' : 'D'}`
  sqlcmd(`SET NOCOUNT ON; INSERT INTO dbo.EmailUsageDay (UsageDate, SenderTenantId, AccountKey, Kind, Channel, Recipients, Messages) SELECT CAST(SYSUTCDATETIME() AS DATE), TenantId, '${account}', 'OTHER', 'PROVIDER', 5, 5 FROM dbo.Tenant WHERE Name = N'${company.replace(/'/g, "''")}'`, ['-I'])
  await loginAsPlatform(page, company)

  // ---- se llega desde Ajustes de la compañía (solo la plataforma ve el botón)
  await page.goto('/system/settings')
  await page.getByTestId('email-usage-link').click()
  await expect(page).toHaveURL(/\/platform\/email-usage$/)
  await expect(page.getByRole('heading', { name: 'Correos enviados' })).toBeVisible()

  // ---- consumo: tabla con totales y filtros
  await expect(page.getByRole('group', { name: 'Totales del período' })).toBeVisible()
  await expect(page.getByText('Destinatarios').first()).toBeVisible()
  if (mobile) await expectNoHorizontalScroll(page)
  await shot(page, mobile, 'correos-enviados-consumo', 1000)
  await review(page, testInfo, mobile ? 'consumo-360-claro' : 'consumo-escritorio-claro')
  await setTheme(page, 'dark')
  await review(page, testInfo, mobile ? 'consumo-360-oscuro' : 'consumo-escritorio-oscuro')
  await setTheme(page, 'light')

  // ---- límites: alta con validación y un límite chico que ya pasó el 80 % (avisa al guardar: la campana; sin llave, sin correo)
  await openTab(page, 'Límites')
  await page.getByTestId('new-limit').click()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Guardar' }).click()
  await expect(dialog.getByText('El nombre del límite es obligatorio.')).toBeVisible()
  await expect(dialog.getByText('El tope debe ser un número entero mayor que 0.')).toBeVisible()
  const small = `E2E diario ${LETTERS}${mobile ? 'M' : ''}`
  await dialog.getByLabel(/Nombre/).fill(small)
  await dialog.getByLabel(/Tope/).fill('2')
  await dialog.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('progressbar', { name: `Consumo de ${small}` })).toBeVisible()

  // otro por compañía, por mes
  const depot = `E2E Depot ${LETTERS}${mobile ? 'M' : ''}`
  await page.getByTestId('new-limit').click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel(/Nombre/).fill(depot)
  await dialog.getByLabel('Ámbito').selectOption('TENANT')
  await dialog.getByLabel('Compañía').selectOption({ label: company })
  await dialog.getByLabel('Período').selectOption('MONTH')
  await dialog.getByLabel(/Tope/).fill('5000')
  await shot(page, mobile, 'correos-enviados-limite', 900, dialog)
  await dialog.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('progressbar', { name: `Consumo de ${depot}` })).toBeVisible()
  if (mobile) await expectNoHorizontalScroll(page)
  await shot(page, mobile, 'correos-enviados-limites', 900)
  await review(page, testInfo, mobile ? 'limites-360-claro' : 'limites-escritorio-claro')
  await setTheme(page, 'dark')
  await review(page, testInfo, mobile ? 'limites-360-oscuro' : 'limites-escritorio-oscuro')
  await setTheme(page, 'light')

  // ---- avisos: el del límite chico (sin correo porque el API de pruebas no tiene llave)
  await openTab(page, 'Avisos')
  await expect(page.getByText(small).first()).toBeVisible()
  await expect(page.getByText('Sin correo').first()).toBeVisible()
  if (mobile) await expectNoHorizontalScroll(page)
  await shot(page, mobile, 'correos-enviados-avisos', 800)
  await review(page, testInfo, mobile ? 'avisos-360-claro' : 'avisos-escritorio-claro')

  // ---- cuenta de Brevo: un nombre ajeno se rechaza; uno válido se guarda y se quita
  await openTab(page, 'Cuenta de Brevo')
  const input = page.locator('#eu-global-var')
  await input.fill('ConnectionStrings__Default')
  await page.getByTestId('save-global-var').click()
  await expect(page.getByRole('alert').filter({ hasText: 'debe empezar con Brevo__' })).toBeVisible()
  await input.fill(`Brevo__ApiKey_E2E${LETTERS}`)
  await page.getByTestId('save-global-var').click()
  await expect(page.getByText(`Todas las compañías sin variable propia usan Brevo__ApiKey_E2E${LETTERS}`)).toBeVisible()
  await expect(page.locator('input[type="password"]')).toHaveCount(0)   // nunca un campo para la llave
  if (mobile) await expectNoHorizontalScroll(page)
  await shot(page, mobile, 'correos-enviados-cuenta', 900)
  await review(page, testInfo, mobile ? 'cuenta-360-claro' : 'cuenta-escritorio-claro')
  await setTheme(page, 'dark')
  await review(page, testInfo, mobile ? 'cuenta-360-oscuro' : 'cuenta-escritorio-oscuro')
  await setTheme(page, 'light')
  await page.getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(page.getByText(/Sin nombre: se usa Brevo:ApiKey/)).toBeVisible()

  // ---- en inglés (el selector de idioma recuerda la elección): la pestaña y los textos cambian sin recargar
  if (!mobile) {
    await page.evaluate(() => localStorage.setItem('teikem.lang', 'en'))
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Emails sent' })).toBeVisible()
    await page.getByRole('tab', { name: 'Limits' }).click()
    await expect(page.getByRole('progressbar', { name: `Usage of ${small}` })).toBeVisible()
    await review(page, testInfo, 'limites-escritorio-en')
    await page.evaluate(() => localStorage.setItem('teikem.lang', 'es'))
    await page.reload()
  }

  // ---- deja todo como estaba: borra sus dos límites
  await openTab(page, 'Límites')
  for (const name of [small, depot]) {
    const row = page.locator('tr, .dt-card').filter({ hasText: name }).first()
    await row.getByRole('button', { name: 'Eliminar' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Eliminar' }).click()
    await expect(page.getByRole('progressbar', { name: `Consumo de ${name}` })).toHaveCount(0)
  }
  sqlcmd(`DELETE FROM dbo.EmailUsageDay WHERE AccountKey = '${account}'`, ['-I'])
})
