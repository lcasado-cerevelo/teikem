// Mensajes bilingües F4 (H4) — lo que el servidor guardó en español sale en el idioma de la pantalla. Contra el API real de pruebas (SIN correo).
// (a) Historial de estatus de una orden: el comentario que escribió el sistema («Crédito excedido autorizado por …») se lee traducido; el que escribió
//     una persona se queda como lo escribió. (b) Resultado de una importación de órdenes con errores por fila (vista previa). (c) Bandeja de integraciones:
//     el motivo COMPLETO (varios tramos «Fila N · campo: mensaje») traducido. Lo del chofer (avisos) no se lista en la web: lo lee la app del chofer.
// Capturas es/en y claro/oscuro: docs/manual/frontend/img/f4-*.png.
// Requiere los módulos LTL_GROUND e INTEGRATIONS encendidos por SQL (TenantModule) y el API con Files__Root propio.
// Correr: WEB_URL=http://localhost:5482 API_URL=http://localhost:5481 npx playwright test f4-mensajes --project=escritorio --no-deps --trace off --workers=1
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { contractData, withRates } from './rates'
import { API_URL, apiHeaders, createConsignee, LETTERS, login, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 1 })
test.setTimeout(300_000)
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const FOLDER_ROOT = resolve(process.env.INTEGRATIONS_ROOT ?? 'test-results/integrations')
const TENANT_ID = process.env.TEIKEM_TENANT_ID ?? '1'
const DB = process.env.TEIKEM_E2E_DB ?? 'Teikem_h4'

type Lang = 'es' | 'en'

function sql(query: string): string {
  return execFileSync('/opt/mssql-tools18/bin/sqlcmd', ['-S', 'localhost', '-U', 'sa', '-P', 'Teikem_Dev_2026!', '-C', '-d', DB, '-h', '-1', '-W', '-Q', `SET NOCOUNT ON; ${query}`]).toString().trim()
}

async function setLang(page: Page, lang: Lang) {
  await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
  await page.reload()
  await page.waitForLoadState('networkidle')
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((th) => { localStorage.setItem('teikem.theme', th); document.documentElement.setAttribute('data-theme', th) }, theme)
  await page.waitForTimeout(250)
}

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  await expect(page.locator('.toast.on')).toHaveCount(0, { timeout: 15_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: join(SHOTS, `f4-${name}.png`), animations: 'disabled', caret: 'hide' })
}

test('Historial, importación y bandeja de integraciones salen en el idioma de la pantalla', async ({ page, request }) => {
  const s = LETTERS
  const auth = await apiHeaders(request)

  // ---------------------------------------------------------------- datos
  const client = await ok<{ publicId: string; name: string }>(request.post(`${API_URL}/api/v1/clients`, { headers: auth, data: { name: `Cliente F4 ${s}`, creditLimit: 100000, contract: contractData() } }), 'cliente')
  await withRates(request, auth, client as never)
  const consignee = await createConsignee(request, auth, client.publicId, `Colmado F4 ${s}`)

  // (a) orden con su historial: el comentario del sistema se guardó en español (como lo dejaron las versiones anteriores) y el de una persona es libre
  const order = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/orders`, { headers: auth, data: { clientPublicId: client.publicId, consigneeLocationPublicId: consignee.publicId, serviceType: 'STANDARD', packages: [{ packageType: 'BOX', description: 'Cajas', pieces: 1 }] } }), 'orden')
  const orderId = sql(`SELECT TransportOrderId FROM TransportOrder WHERE PublicId = '${order.publicId}'`)
  const typeId = `(SELECT LookupCodeId FROM LookupCode WHERE Entity = 'EntityType' AND InternalCode = 'TRANSPORT_ORDER')`
  expect(orderId).toMatch(/^\d+$/)
  sql(`UPDATE EntityStatusHistory SET Comment = N'Crédito excedido autorizado por Ana Rivera (límite 5,000.00, en curso 4,800.00, esta orden 450.00)' WHERE EntityId = ${orderId} AND EntityTypeLookupId = ${typeId} AND EntityStatusHistoryId = (SELECT MIN(EntityStatusHistoryId) FROM EntityStatusHistory WHERE EntityId = ${orderId} AND EntityTypeLookupId = ${typeId})`)

  // (b) importación de órdenes con errores por fila
  const fields = ['consigneeName', 'line1', 'city', 'serviceType', 'packageType', 'pieces', 'codAmount']
  const template = await ok<{ publicId: string; name: string }>(request.post(`${API_URL}/api/v1/import-templates`, {
    headers: auth, data: { name: `Plantilla importación F4 ${s}`, delimiter: ',', hasHeader: true, columns: fields.map((field, i) => ({ position: i + 1, field })) },
  }), 'plantilla de órdenes')
  const csv = [
    'Consignatario,Dirección,Pueblo,Servicio,Paquete,Piezas,COD',
    `Farmacia Sol F4 ${s},Calle Sol 123,Ponce,STANDARD,BOX,2,40`,
    `Colmado Roto F4 ${s},Calle 3,Ponce,STANDARD,XYZ,1,`,
    `Tienda Dos F4 ${s},Calle 4,Ponce,STANDARD,BOX,0,`,
    `Tienda Tres F4 ${s},Calle 5,Ponce,STANDARD,BOX,abc,`,
  ].join('\n')

  // (c) integración con filas rechazadas (motivo con varios tramos)
  const columns = [
    { position: 1, field: 'orderNumber' }, { position: 3, field: 'pieceNumber' }, { position: 4, field: 'description' }, { position: 5, field: 'consigneeName' },
    { position: 6, field: 'line1' }, { position: 7, field: 'city' }, { position: 8, field: 'weightKg' },
  ]
  const lineRules = [{ kind: 'INVOICE', position: 2, operator: 'EQUALS', value: 'Invoice' }, { kind: 'DESCRIPTION', position: 2, operator: 'IN', value: 'Drum | Item' }]
  const itemplate = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/import-templates`, {
    headers: auth, data: { name: `Plantilla F4 ${s}`, columns, defaults: { serviceType: 'STANDARD', packageType: 'BOX' }, clientPublicId: client.publicId, multiLine: true, lineRules },
  }), 'plantilla de integración')
  await ok(request.patch(`${API_URL}/api/v1/clients/${client.publicId}/number-settings`, { headers: auth, data: { clientAssignsOrderNumber: true, clientAssignsInvoiceNumber: true } }), 'numeración')
  const folder = `f4${s.toLowerCase()}`
  const integration = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/integrations`, {
    headers: auth, data: { name: `Integración F4 ${s}`, description: 'F4', clientPublicId: client.publicId, connectorKind: 'FOLDER', folder, templatePublicId: itemplate.publicId, scopes: ['files.orders_import'], retentionDays: 30 },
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
  const run = await ok<{ rejected: number }>(request.post(`${API_URL}/api/v1/integrations/${integration.publicId}/run`, { headers: auth }), 'correr')
  expect(run.rejected).toBeGreaterThan(0)
  const inboxUrl = `${API_URL}/api/v1/integrations/inbox?integration=${integration.publicId}&status=PENDING`
  const inboxEn = await ok<{ items: { reason: string }[] }>(request.get(inboxUrl, { headers: { ...auth, 'Accept-Language': 'en' } }), 'bandeja en')
  const inboxEs = await ok<{ items: { reason: string }[] }>(request.get(inboxUrl, { headers: { ...auth, 'Accept-Language': 'es' } }), 'bandeja es')
  console.log('MOTIVOS en:', inboxEn.items.map((i) => i.reason).join(' || '))
  console.log('MOTIVOS es:', inboxEs.items.map((i) => i.reason).join(' || '))
  const withParts = inboxEs.items.find((i) => i.reason.includes(' | '))

  // lo que dice el API de importación en cada idioma
  for (const lang of ['en', 'es'] as const) {
    const res = await request.post(`${API_URL}/api/v1/orders/import/validate`, {
      headers: { ...auth, 'Accept-Language': lang },
      data: { templatePublicId: template.publicId, clientPublicId: client.publicId, content: csv },
    })
    console.log(`VALIDATE ${lang}:`, res.status(), (await res.text()).slice(0, 900))
  }

  // ---------------------------------------------------------------- pantallas
  await page.setViewportSize({ width: 1280, height: 1100 })
  await login(page)
  for (const lang of ['en', 'es'] as const) {
    // (a) historial de la orden
    await page.goto(`/orders/${order.publicId}`)
    await setLang(page, lang)
    const history = page.getByRole('list', { name: lang === 'en' ? /status history/i : /historial/i })
    await expect(history).toBeVisible({ timeout: 30_000 })
    const credit = lang === 'en' ? /Credit limit exceeded, authorized by Ana Rivera \(limit 5,000\.00, outstanding 4,800\.00, this order 450\.00\)/ : /Crédito excedido autorizado por Ana Rivera \(límite 5,000\.00, en curso 4,800\.00, esta orden 450\.00\)/
    await expect(history).toContainText(credit)
    if (lang === 'en') await expect(history).not.toContainText('Crédito')
    await history.scrollIntoViewIfNeeded()
    await shot(page, `historial-${lang}`)
    await setTheme(page, 'dark')
    await shot(page, `historial-${lang}-dark`)
    await setTheme(page, 'light')

    // (b) importación de órdenes: vista previa con errores por fila
    await page.goto('/orders')
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: lang === 'en' ? 'Import' : 'Importar', exact: true }).click()
    const dialog = page.getByRole('dialog').first()
    await dialog.locator('#oi-tpl').selectOption({ label: template.name })
    const value = await dialog.locator('#oi-client option', { hasText: client.name }).first().getAttribute('value')
    await dialog.locator('#oi-client').selectOption(value ?? '')
    await page.waitForTimeout(500)
    await dialog.locator('#oi-file').setInputFiles({ name: 'ordenes.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') })
    await expect(dialog.locator('.cs-stat.bad').first()).toBeVisible({ timeout: 30_000 })
    const body = dialog.locator('table').last()
    if (lang === 'en') {
      await expect(dialog).toContainText(/Unknown package type: XYZ\./)
      await expect(dialog).not.toContainText(/desconocido|debe ser/)
    } else {
      await expect(dialog).toContainText(/Tipo de paquete desconocido: XYZ\./)
    }
    await expect(body).toBeVisible()
    await shot(page, `importacion-${lang}`)
    await setTheme(page, 'dark')
    await shot(page, `importacion-${lang}-dark`)
    await setTheme(page, 'light')
    await dialog.getByRole('button', { name: lang === 'en' ? 'Discard file' : 'Descartar archivo' }).click()
    await page.keyboard.press('Escape')

    // (c) bandeja de integraciones: motivo completo
    await page.goto(`/system/integrations?tab=inbox&integration=${integration.publicId}`)
    await page.waitForLoadState('networkidle')
    const reasons = lang === 'en' ? inboxEn.items : inboxEs.items
    await expect(page.locator('body')).toContainText(reasons[0].reason.slice(0, 25), { timeout: 30_000 })
    if (lang === 'en') {
      await expect(page.locator('body')).not.toContainText(/Fila \d+ ·/)
      if (withParts) await expect(page.locator('body')).toContainText(/Row \d+ · /)
    } else if (withParts) await expect(page.locator('body')).toContainText(/Fila \d+ · /)
    await shot(page, `bandeja-${lang}`)
    await setTheme(page, 'dark')
    await shot(page, `bandeja-${lang}-dark`)
    await setTheme(page, 'light')
  }
  await setLang(page, 'es')
})
