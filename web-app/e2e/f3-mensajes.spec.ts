// Mensajes bilingües F3 (G3) — lo que el servidor guarda o arma ahora sale en el idioma de la pantalla. Contra el API real de pruebas (SIN correo).
// (a) Registro de avisos: un aviso omitido («El usuario silenció este aviso.») se lee en inglés y en español, con el mismo recorrido.
// (b) Trabajos programados: «Ejecutar ahora» deja el resultado («Nada que limpiar.») y se lee en los dos idiomas.
// (c) Bandeja de integraciones: el motivo de lo rechazado y el CSV que se baja: encabezados y NOMBRE del archivo en el idioma de la pantalla
//     (el nombre lo manda el servidor en Content-Disposition; el cliente ya no lo fija en español).
// Capturas es/en y claro/oscuro: docs/manual/frontend/img/f3-*.png.
// Requiere el módulo LTL_GROUND e INTEGRATIONS encendidos por SQL y el API con Notifications__PollSeconds=2, Jobs__Enabled=true y Jobs__PollSeconds=3, y Files__Root propio (carpeta de entrada en INTEGRATIONS_ROOT = <Files__Root>/..., ver abajo).
// Correr: WEB_URL=http://localhost:5392 API_URL=http://localhost:5391 npx playwright test f3-mensajes --project=escritorio --no-deps --trace off --workers=1
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { contractData, withRates } from './rates'
import { ADMIN, API_URL, apiHeaders, enableModule, LETTERS, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 1 })
test.setTimeout(300_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const FOLDER_ROOT = resolve(process.env.INTEGRATIONS_ROOT ?? 'test-results/integrations')
const TENANT_ID = process.env.TEIKEM_TENANT_ID ?? '1'

type Lang = 'es' | 'en'

/** Cambia el idioma de la pantalla como lo hace el selector (se guarda en el navegador) y recarga. */
async function setLang(page: Page, lang: Lang) {
  await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
  await page.reload()
  await page.waitForLoadState('networkidle')
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((th) => { localStorage.setItem('teikem.theme', th); document.documentElement.setAttribute('data-theme', th) }, theme)
  await page.waitForTimeout(250)
}

/** Foto de la pantalla (ancho completo) y comprobación de que no hay scroll horizontal de página. */
async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: join(SHOTS, `f3-${name}.png`), animations: 'disabled', caret: 'hide' })
}

test('Avisos omitidos, resultado de trabajos y CSV de la bandeja salen en el idioma de la pantalla', async ({ page, request }) => {
  const s = LETTERS
  // los módulos LTL_GROUND e INTEGRATIONS se encienden por SQL en TenantModule antes de correr (solo el administrador de la plataforma los cambia por API)
  // el módulo de integraciones solo lo enciende la plataforma (antes lo dejaba encendido otro recorrido como administrador de la compañía)
  await enableModule(request, 'INTEGRATIONS')
  const headers = await apiHeaders(request)
  const auth = { ...headers }

  // ---------------------------------------------------------------- (a) aviso omitido
  // quien silencia es Carlos (despacho) y no el administrador: así, ni a la vez ni si este recorrido se corta a medias, queda silenciado el aviso de prueba
  // que esperan los recorridos del administrador (Lote 52)
  const carlosLogin = await ok<{ tokens?: { accessToken?: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: 'teikem+dispatch@cerevelo.com', password: ADMIN.password } }), 'login de despacho')
  const carlos = { Authorization: `Bearer ${carlosLogin.tokens?.accessToken ?? ''}` }
  const carlosId = (await ok<{ userId: number }>(request.get(`${API_URL}/api/v1/me`, { headers: carlos }), 'me de despacho')).userId
  const rule = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/notifications/rules`, {
    headers: auth, data: { eventCode: 'TEST', name: `Regla F3 ${s}`, isActive: true, channels: [{ channel: 'APP', isEnabled: true }], recipients: [{ kind: 'USER', userId: carlosId }] },
  }), 'regla')
  await ok(request.patch(`${API_URL}/api/v1/notifications/rules/${rule.publicId}`, { headers: auth, data: { isActive: true } }), 'activar')
  await ok(request.put(`${API_URL}/api/v1/inbox/prefs/TEST`, { headers: carlos, data: { muted: true } }), 'silenciar')
  await ok(request.post(`${API_URL}/api/v1/notifications/test-event`, { headers: auth, data: { message: `F3 ${s}` } }), 'evento')
  await expect.poll(async () => {
    const log = (await (await request.get(`${API_URL}/api/v1/notifications/log?take=100`, { headers: auth })).json()) as { items: { ruleName: string; status: string }[] }
    return log.items.some((i) => i.ruleName === `Regla F3 ${s}` && i.status === 'SKIPPED')
  }, { timeout: 30_000 }).toBe(true)
  await ok(request.put(`${API_URL}/api/v1/inbox/prefs/TEST`, { headers: carlos, data: { muted: false } }), 'des-silenciar')
  await ok(request.patch(`${API_URL}/api/v1/notifications/rules/${rule.publicId}`, { headers: auth, data: { isActive: false } }), 'apagar la regla')

  // ---------------------------------------------------------------- (b) trabajo programado corrido a mano
  await ok(request.post(`${API_URL}/api/v1/jobs/JOB_RUN_PURGE/run`, { headers: auth }), 'trabajo')
  await expect.poll(async () => ((await (await request.get(`${API_URL}/api/v1/jobs/JOB_RUN_PURGE`, { headers: auth })).json()) as { lastStatus: string }).lastStatus, { timeout: 40_000 }).not.toBe('NEVER')

  // ---------------------------------------------------------------- (c) integración con filas rechazadas
  const client = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers: auth, data: { name: `Integra F3 ${s}`, contract: contractData() } }), 'cliente')
  await withRates(request, auth, client as never)
  await ok(request.patch(`${API_URL}/api/v1/clients/${client.publicId}/number-settings`, { headers: auth, data: { clientAssignsOrderNumber: true, clientAssignsInvoiceNumber: true } }), 'numeración')
  const columns = [
    { position: 1, field: 'orderNumber' }, { position: 3, field: 'pieceNumber' }, { position: 4, field: 'description' }, { position: 5, field: 'consigneeName' },
    { position: 6, field: 'line1' }, { position: 7, field: 'city' }, { position: 8, field: 'weightKg' },
  ]
  const lineRules = [{ kind: 'INVOICE', position: 2, operator: 'EQUALS', value: 'Invoice' }, { kind: 'DESCRIPTION', position: 2, operator: 'IN', value: 'Drum | Item' }]
  const template = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/import-templates`, {
    headers: auth, data: { name: `Plantilla F3 ${s}`, columns, defaults: { serviceType: 'STANDARD', packageType: 'BOX' }, clientPublicId: client.publicId, multiLine: true, lineRules },
  }), 'plantilla')
  const folder = `f3${s.toLowerCase()}`
  const integration = await ok<{ publicId: string; name: string }>(request.post(`${API_URL}/api/v1/integrations`, {
    headers: auth, data: { name: `Integración F3 ${s}`, description: 'F3', clientPublicId: client.publicId, connectorKind: 'FOLDER', folder, templatePublicId: template.publicId, scopes: ['files.orders_import'], retentionDays: 30 },
  }), 'integración')
  const dir = join(FOLDER_ROOT, TENANT_ID, folder)
  mkdirSync(dir, { recursive: true })
  const p = (n: number) => `PCS-${s}-${n}`
  writeFileSync(join(dir, 'ordenes.csv'), [
    'orden,tipo,label,descripcion,consignatario,direccion,pueblo,peso',
    `A-${s},Box,${p(1)},,Colmado Uno ${s},Calle 1,Ponce,2.5`,
    `C-${s},Drum,,Solo descripcion,Colmado Tres ${s},Calle 3,Ponce,`,
    `D-${s},Box,${p(1)},,Colmado Cuatro ${s},Calle 4,Ponce,1`,
  ].join('\n'), 'utf-8')
  const run = await ok<{ rejected: number; message?: string }>(request.post(`${API_URL}/api/v1/integrations/${integration.publicId}/run`, { headers: auth }), 'correr')
  expect(run.rejected).toBeGreaterThan(0)

  // lo que dice el API en cada idioma (la pantalla solo lo pinta)
  const inboxEn = await ok<{ items: { reason: string }[] }>(request.get(`${API_URL}/api/v1/integrations/inbox?integration=${integration.publicId}&status=PENDING`, { headers: { ...auth, 'Accept-Language': 'en' } }), 'bandeja en')
  const inboxEs = await ok<{ items: { reason: string }[] }>(request.get(`${API_URL}/api/v1/integrations/inbox?integration=${integration.publicId}&status=PENDING`, { headers: { ...auth, 'Accept-Language': 'es' } }), 'bandeja es')
  expect(inboxEn.items.length).toBeGreaterThan(0)
  console.log('MOTIVOS en:', inboxEn.items.map((i) => i.reason).join(' | '))
  console.log('MOTIVOS es:', inboxEs.items.map((i) => i.reason).join(' | '))

  // ---------------------------------------------------------------- pantallas, en los dos idiomas
  await login(page)
  for (const lang of ['en', 'es'] as const) {
    // registro de avisos
    await page.goto('/system/notifications')
    await setLang(page, lang)
    await page.getByRole('tab', { name: lang === 'en' ? /Log/ : /Registro/ }).click()
    const wanted = lang === 'en' ? 'The user muted this notice.' : 'El usuario silenció este aviso.'
    const row = page.locator('tbody tr, .dt-cards > li').filter({ hasText: `Regla F3 ${s}` }).first()   // en el teléfono cada fila es una tarjeta
    await expect(row).toBeVisible({ timeout: 30_000 })
    await expect(row).toContainText(wanted)
    if (lang === 'en') await expect(row).not.toContainText('silenció')
    await shot(page, `avisos-omitidos-${lang}`)
    await setTheme(page, 'dark')
    await shot(page, `avisos-omitidos-${lang}-dark`)
    await setTheme(page, 'light')

    // trabajos programados
    await page.goto('/system/jobs')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('body')).toContainText(lang === 'en' ? /Nothing to clean up\.|old runs deleted\./ : /Nada que limpiar\.|corridas viejas borradas\./, { timeout: 30_000 })
    if (lang === 'en') await expect(page.locator('body')).not.toContainText(/Nada que limpiar|corridas viejas/)
    await shot(page, `trabajos-${lang}`)
    await setTheme(page, 'dark')
    await shot(page, `trabajos-${lang}-dark`)
    await setTheme(page, 'light')

    // bandeja de integraciones + CSV
    await page.goto(`/system/integrations?tab=inbox&integration=${integration.publicId}`)
    await page.waitForLoadState('networkidle')
    const reason = lang === 'en' ? inboxEn.items[0].reason : inboxEs.items[0].reason
    await expect(page.locator('body')).toContainText(reason.slice(0, 25), { timeout: 30_000 })
    await shot(page, `bandeja-${lang}`)
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: lang === 'en' ? /Download/ : /Descargar/ }).first().click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe(lang === 'en' ? 'integrations-inbox.csv' : 'bandeja-integraciones.csv')
    const path = await download.path()
    const csv = readFileSync(path, 'utf-8').replace(/^﻿/, '')
    const header = csv.split(/\r?\n/)[0]
    console.log(`CSV ${lang}:`, download.suggestedFilename(), '|', header)
    if (lang === 'en') expect(header).not.toMatch(/Integración|Motivo|Estado/)
    else expect(header).not.toMatch(/Integration|Reason|Status/)
  }
  await setLang(page, 'es')
})
