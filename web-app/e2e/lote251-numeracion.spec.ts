// Lote 251 (Lote B del plan de numeración de los documentos de la compañía) — Ajustes → Numeración contra el API real de pruebas (SIN correo: Brevo__ApiKey
// vacía, Auth__Onboarding__Enabled=false). En cada aspecto (1440 px es/claro y en/oscuro; 360 px es/oscuro y en/claro): abre la pestaña, escribe un comodín
// desconocido (mensaje exacto del servidor bajo el patrón), pide reiniciar cada año sin comodín de fecha (mensaje bajo el reinicio), escribe un patrón
// válido y ve el ejemplo en vivo, guarda (confirmando la identidad si el sistema la pide), sube el siguiente número y restablece la fábrica. Mide: sin
// scroll horizontal (la página y cada elemento visible), filas de la tabla ≤ 72 px en escritorio y el texto del documento sin cortar.
// Deja la orden de compra con el patrón de fábrica (el contador solo sube: por eso el recorrido lee el número actual por API).
// Capturas en SHOTS_DIR (por omisión docs/manual/frontend/img/l251-*.png).
// Correr: WEB_URL=http://localhost:3000 API_URL=http://localhost:5081 npx playwright test lote251-numeracion --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { ADMIN, API_URL, apiHeaders, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2 })
test.setTimeout(240_000)
test.describe.configure({ mode: 'serial' })

const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const KIND = 'PURCHASE'

type Doc = { kind: string; pattern: string; nextValue: number; isFactory: boolean }

async function reauthHeaders(request: APIRequestContext): Promise<Record<string, string>> {
  const headers = await apiHeaders(request)
  const res = await request.post(`${API_URL}/api/v1/auth/reauth`, { headers, data: { password: ADMIN.password } })
  expect(res.ok(), await res.text()).toBeTruthy()
  return { Authorization: `Bearer ${((await res.json()) as { accessToken: string }).accessToken}` }
}

/** La orden de compra vuelve a la fábrica (si alguien la dejó cambiada) y se devuelve su estado. */
async function factory(request: APIRequestContext): Promise<Doc> {
  const headers = await apiHeaders(request)
  const list = await ok<Doc[]>(request.get(`${API_URL}/api/v1/tenant/numbering`, { headers }), 'numeración')
  const doc = list.find((d) => d.kind === KIND)
  expect(doc, 'la orden de compra está en la numeración (módulo de Compras encendido)').toBeTruthy()
  if (!doc!.isFactory) return ok<Doc>(request.post(`${API_URL}/api/v1/tenant/numbering/${KIND}/reset`, { headers: await reauthHeaders(request) }), 'restablecer')
  return doc!
}

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(
    ([l, th]) => {
      localStorage.setItem('teikem.lang', l)
      localStorage.setItem('teikem.theme', th)
    },
    [lang, theme] as const,
  )
  await page.reload()
}

async function expectNoHorizontalScroll(page: Page, what: string) {
  const { scrollWidth, innerWidth, offenders } = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const out: string[] = []
    const describe = (el: Element) => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')}`
    for (const sel of ['.stage', '.main', '.bar']) {
      document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
        if (el.scrollWidth > el.clientWidth + 1) out.push(`${describe(el)} scrollWidth ${el.scrollWidth} > ${el.clientWidth}`)
      })
    }
    const roots = document.querySelectorAll('.stage, .bar')
    for (const root of roots.length > 0 ? Array.from(roots) : [document.body]) {
      root.querySelectorAll('*').forEach((el) => {
        if (el.parentElement?.closest('.seg')) return
        const style = getComputedStyle(el)
        if (style.visibility === 'hidden' || style.display === 'none') return
        const r = el.getBoundingClientRect()
        if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) out.push(`${describe(el)} [${Math.round(r.left)}, ${Math.round(r.right)}] fuera de 0..${vw}`)
      })
    }
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, offenders: out.slice(0, 10) }
  })
  expect(scrollWidth, `scroll horizontal: ${what}`).toBeLessThanOrEqual(innerWidth)
  expect(offenders, `elementos fuera de la pantalla: ${what}`).toEqual([])
}

/** Alto de cada fila de la tabla (solo escritorio, donde es tabla): todas ≤ max. Devuelve los altos para el informe. */
async function rowHeights(page: Page, table: string, max: number): Promise<number[]> {
  const rows = page.getByRole('table', { name: table }).locator('tbody tr')
  const n = await rows.count()
  expect(n, `filas de «${table}»`).toBeGreaterThan(0)
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const h = Math.round((await rows.nth(i).boundingBox())!.height)
    out.push(h)
    expect(h, `alto de la fila ${i} de «${table}»`).toBeLessThanOrEqual(max)
  }
  return out
}

/** Ningún nombre de documento queda cortado (sin elipsis ni desborde). */
async function namesNotCut(page: Page) {
  const cut = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('.numb-doc-name b')).filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
  )
  expect(cut, 'nombres de documento cortados').toEqual([])
}

async function maybeReauth(page: Page, L: boolean) {
  const dialog = page.getByRole('dialog').filter({ hasText: L ? 'Confirme su identidad' : 'Confirm your identity' })
  const appeared = await dialog.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true).catch(() => false)
  if (appeared) {
    await page.locator('#reauth-password').fill(ADMIN.password)
    await dialog.getByRole('button', { name: L ? 'Confirmar' : 'Confirm' }).click()
  }
  return appeared
}

const LOOKS = [
  { lang: 'es', theme: 'light', width: 1440, height: 1100, tag: 'escritorio' },
  { lang: 'en', theme: 'dark', width: 1440, height: 1100, tag: 'escritorio' },
  { lang: 'es', theme: 'dark', width: 360, height: 780, tag: 'movil' },
  { lang: 'en', theme: 'light', width: 360, height: 780, tag: 'movil' },
] as const

for (const look of LOOKS) {
  test(`Numeración ${look.tag} ${look.lang}/${look.theme}`, async ({ page, request, isMobile }) => {
    test.skip(isMobile, 'el recorrido fija sus propios anchos (1440 y 360)')
    mkdirSync(SHOTS, { recursive: true })
    const { lang, theme, tag } = look
    const L = lang === 'es'
    const desktop = look.width >= 720
    const shot = (name: string, full = true) => page.screenshot({ path: join(SHOTS, `l251-${name}-${tag}-${lang}-${theme}.png`), fullPage: full })
    const start = await factory(request)

    await login(page)
    await page.setViewportSize({ width: look.width, height: look.height })
    await page.goto('/system/settings?tab=numbering')
    await setLook(page, lang, theme)

    // ---- la pestaña: aviso fijo, ayuda y la tabla de Compras
    await expect(page.getByRole('tab', { name: L ? 'Numeración' : 'Numbering' })).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 })
    await expect(page.getByText(L ? 'Los documentos ya creados conservan su número; el cambio vale para los nuevos.' : 'Documents already created keep their number; the change applies to new ones.')).toBeVisible()
    const pattern = page.getByLabel(L ? 'Patrón de «Orden de compra»' : 'Pattern of “Purchase order”')
    await expect(pattern).toHaveValue('PO-#####', { timeout: 30_000 })
    const purchasing = L ? 'Numeración: Compras' : 'Numbering: Purchasing'
    const warehouse = L ? 'Numeración: Almacén' : 'Numbering: Warehouse'
    if (desktop) {
      const hs = [...(await rowHeights(page, purchasing, 72)), ...(await rowHeights(page, warehouse, 72))]
      console.log(`[l251] ${tag} ${lang}/${theme} alto de filas (px): ${hs.join(', ')}`)
    }
    await namesNotCut(page)
    await expectNoHorizontalScroll(page, `pestaña ${tag} ${lang} ${theme}`)
    await shot('pestana')
    if (desktop) {
      // el final de la página (las tablas de abajo): la última fila a la vista
      await page.locator('.numb tbody tr').last().scrollIntoViewIfNeeded()
      await shot('pestana-fin', false)
      await page.locator('.numb tbody tr').first().scrollIntoViewIfNeeded()
    } else {
      // en el teléfono la ayuda empieza plegada y se abre con su resumen
      const help = page.locator('.numb-help')
      await expect(help).not.toHaveAttribute('open', '')
      await help.locator('summary').click()
      await expect(help.getByText('{consignee}', { exact: true })).toBeVisible()
      await help.locator('summary').click()
    }

    // ---- documentos por cliente (Lote 252: número de envío y factura del cliente): «Por cliente», sin «Siguiente número» que editar
    const transport = page.locator('.panel').filter({ has: page.getByRole('heading', { name: L ? 'Transporte' : 'Transport', exact: true }) })
    for (const name of L ? ['Número de envío', 'Factura del cliente (del envío)'] : ['Shipment number', 'Client invoice (shipment)']) {
      await expect(transport.getByText(name, { exact: true })).toBeVisible()
      await expect(page.getByLabel(L ? `Siguiente número de «${name}»` : `Next number of “${name}”`)).toHaveCount(0)
    }
    await expect(transport.getByText(L ? 'Por cliente' : 'Per client', { exact: true })).toHaveCount(2)
    await expect(page.getByLabel(L ? 'Siguiente número de «Ruta»' : 'Next number of “Route”')).toBeVisible()
    if (desktop) await transport.screenshot({ path: join(SHOTS, `l251-transporte-${tag}-${lang}-${theme}.png`) })
    else {
      // el panel en tarjetas es más alto que la pantalla: se muestra la tarjeta del número de envío y la siguiente
      await transport.getByText(L ? 'Número de envío' : 'Shipment number', { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.screenshot({ path: join(SHOTS, `l251-transporte-${tag}-${lang}-${theme}.png`) })
    }
    await pattern.scrollIntoViewIfNeeded()

    // ---- comodín desconocido: el mensaje exacto del servidor bajo el patrón (sin guardar)
    await pattern.fill('OC-{zz}-#####')
    // (PENDIENTE del servidor: la vista previa de la compañía devuelve su mensaje en español también con la pantalla en inglés; al guardar sí sale traducido. Se acepta
    // el español de hoy o su traducción, que ya existe en Localization/en/system-analytics.json; cuando el servidor lo traduzca, en inglés debe exigirse el inglés.)
    const wildcard = 'El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.'
    await expect(L ? page.getByText(wildcard) : page.getByText(wildcard).or(page.getByText(/^The wildcard \{zz\} does not exist\. Use /))).toBeVisible()
    await expect(pattern).toHaveAttribute('aria-invalid', 'true')

    // ---- reiniciar cada año sin comodín de fecha: el mensaje bajo el reinicio
    const reset = page.getByLabel(L ? 'Reiniciar el consecutivo de «Orden de compra»' : 'Restart the sequence of “Purchase order”')
    await pattern.fill('OC-#####')
    await reset.selectOption('YEAR')
    const yearly = 'Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.'
    await expect(L ? page.getByText(yearly) : page.getByText(yearly).or(page.getByText('To reset every year, the pattern must include {yyyy} or {yy}.'))).toBeVisible()
    await expectNoHorizontalScroll(page, `error del reinicio ${tag} ${lang} ${theme}`)
    if (desktop) await page.getByRole('table', { name: purchasing }).screenshot({ path: join(SHOTS, `l251-error-${tag}-${lang}-${theme}.png`) })
    else {
      await pattern.scrollIntoViewIfNeeded()
      await shot('error', false)
    }

    // ---- patrón válido con el año: el ejemplo en vivo y la sugerencia de reinicio. El consecutivo del año es aparte del de siempre: arranca en 1 y sigue
    // donde lo dejó la vuelta anterior (el contador solo sube), así que el número esperado se le pregunta al servidor con la misma vista previa.
    await reset.selectOption('NEVER')
    await pattern.fill('OC-{yyyy}-#####')
    const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Puerto_Rico', year: 'numeric' }).format(new Date())
    const example = page.getByTestId(`numb-example-${KIND}`)
    await expect(example).toHaveText(new RegExp(`^OC-${year}-\\d{5}$`))
    await page.getByRole('button', { name: L ? 'Usar «Cada año»' : 'Use “Every year”' }).click()
    await expect(reset).toHaveValue('YEAR')
    const preview = await ok<{ example: string }>(
      request.post(`${API_URL}/api/v1/tenant/numbering/preview`, { headers: await apiHeaders(request), data: { kind: KIND, pattern: 'OC-{yyyy}-#####', resetPeriod: 'YEAR' } }),
      'vista previa del consecutivo del año',
    )
    expect(preview.example).toMatch(new RegExp(`^OC-${year}-\\d{5}$`))
    await expect(example).toHaveText(preview.example)
    await expectNoHorizontalScroll(page, `editando ${tag} ${lang} ${theme}`)
    if (desktop) await page.getByRole('table', { name: purchasing }).screenshot({ path: join(SHOTS, `l251-editando-${tag}-${lang}-${theme}.png`) })
    else {
      await pattern.scrollIntoViewIfNeeded()
      await shot('editando', false)
    }

    // ---- guardar: confirma la identidad si el sistema la pide y queda «Personalizado»
    await page.getByTestId(`numb-save-${KIND}`).click()
    await maybeReauth(page, L)
    await expect(page.getByTestId(`numb-save-${KIND}`)).toHaveCount(0, { timeout: 30_000 })
    await expect(pattern).toHaveValue('OC-{yyyy}-#####')
    await expect(page.getByTestId(`numb-restore-${KIND}`)).toBeVisible()

    // ---- subir el siguiente número (del período de este año): solo hacia arriba
    const next = page.getByLabel(L ? 'Siguiente número de «Orden de compra»' : 'Next number of “Purchase order”')
    const current = Number(await next.inputValue())
    expect(current, 'el siguiente número guardado es el del ejemplo').toBe(Number(preview.example.slice(-5)))
    await next.fill(String(Math.max(current - 1, 0)))
    if (current > 1) await expect(page.getByText(L ? `No puede ser menor que el siguiente actual (${current}).` : `It cannot be lower than the current next number (${current}).`)).toBeVisible()
    await next.fill(String(current + 5))
    await page.getByTestId(`numb-raise-${KIND}`).click()
    await maybeReauth(page, L)
    await expect(next).toHaveValue(String(current + 5), { timeout: 30_000 })
    await expect(page.getByTestId(`numb-raise-${KIND}`)).toHaveCount(0)
    await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
    await next.scrollIntoViewIfNeeded()
    await shot('guardado', false)

    // ---- restablecer: confirma y vuelve a la fábrica (el consecutivo de la compañía sigue donde iba)
    await page.getByTestId(`numb-restore-${KIND}`).click()
    const dialog = page.getByRole('dialog').filter({ hasText: 'PO-#####' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: L ? 'Restablecer' : 'Restore' }).click()
    await maybeReauth(page, L)
    await expect(pattern).toHaveValue('PO-#####', { timeout: 30_000 })
    await expect(page.getByTestId(`numb-restore-${KIND}`)).toHaveCount(0)
    await expect(next).toHaveValue(String(start.nextValue))
    await expectNoHorizontalScroll(page, `restablecido ${tag} ${lang} ${theme}`)
  })
}
