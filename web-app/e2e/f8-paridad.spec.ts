// Mensajes bilingües F8 (6.6) — paridad es/en del frontend. Los ejemplos de los campos (placeholders) que estaban escritos en
// español directo en el código ahora salen del diccionario: con la pantalla en inglés se ven en inglés y en español siguen igual.
// (a) Integraciones: alta con conector Correo (asunto, nombre del adjunto) y SFTP (servidor, carpeta).
// (b) Impresoras: alta de impresora (nombre de ejemplo).
// Contra el API real de pruebas (SIN correo). Capturas: test-results/f8-*.png (no van al manual: es una revisión de huecos).
// Correr: WEB_URL=http://localhost:<web> API_URL=http://localhost:<api> npx playwright test f8-paridad --project=escritorio --project=movil --no-deps --trace off --workers=1
import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { login } from './staffHelpers'

test.use({ locale: 'es-PR' })
const SHOTS = 'test-results/f8'

async function setLang(page: Page, lang: 'es' | 'en') {
  await page.evaluate((l) => localStorage.setItem('teikem.lang', l), lang)
  await page.reload()
  await page.waitForLoadState('networkidle')
}

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled', caret: 'hide' })
}

test('los ejemplos de integraciones e impresoras salen en el idioma de la pantalla', async ({ page }, testInfo) => {
  const device = testInfo.project.name
  await login(page)

  for (const lang of ['en', 'es'] as const) {
    await setLang(page, lang)
    const L = lang === 'en'
      ? { newIntegration: 'New integration', connector: 'Connector', subject: 'Subject', subjectPh: 'PR Order', cancel: 'Cancel', server: /^Server/, serverPh: 'sftp.client.com', newPrinter: 'New printer', name: /^Name/, namePh: 'Zebra ZD420 — Front desk 1' }
      : { newIntegration: 'Nueva integración', connector: 'Conector', subject: 'Asunto', subjectPh: 'PR Orden', cancel: 'Cancelar', server: /^Servidor/, serverPh: 'sftp.cliente.com', newPrinter: 'Nueva impresora', name: /^Nombre/, namePh: 'Zebra ZD420 — Mostrador 1' }

    // (a) integraciones
    await page.goto('/system/integrations')
    await page.getByRole('button', { name: L.newIntegration }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel(L.connector).selectOption('EMAIL')
    await expect(dialog.getByLabel(L.subject, { exact: true })).toHaveAttribute('placeholder', L.subjectPh)
    await dialog.getByLabel(L.subject, { exact: true }).scrollIntoViewIfNeeded()
    await shot(page, `f8-integracion-correo-${lang}-${device}`)
    await dialog.getByLabel(L.connector).selectOption('SFTP')
    await expect(dialog.getByLabel(L.server).first()).toHaveAttribute('placeholder', L.serverPh)
    await dialog.getByLabel(L.server).first().scrollIntoViewIfNeeded()
    await shot(page, `f8-integracion-sftp-${lang}-${device}`)
    await dialog.getByRole('button', { name: L.cancel }).click()

    // (b) impresoras
    await page.goto('/system/printers')
    await page.getByRole('button', { name: L.newPrinter }).first().click()
    const printer = page.getByRole('dialog')
    await expect(printer.getByLabel(L.name).first()).toHaveAttribute('placeholder', L.namePh)
    await shot(page, `f8-impresora-${lang}-${device}`)
    await printer.getByRole('button', { name: L.cancel }).click()
  }
})
