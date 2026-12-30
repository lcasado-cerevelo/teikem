// Auditoría de campos de fecha (2026-12-15, REGLA DEL DUEÑO de FECHAS 2026-12-11; docs/auditoria-campos-de-fecha-2026-12-15.md): los campos que se
// arreglaron en la web abren el calendario del kit (ícono junto al campo; tocar el campo lo abre) y la fecha y hora trae su ícono de reloj. Mide que no haya
// scroll horizontal (360 px) y deja capturas en SHOTS_DIR (si existe).
import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { enableModule, login } from './staffHelpers'

test.use({ locale: 'es-PR' })

const SHOTS = process.env.SHOTS_DIR ?? ''

async function noHScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, 'scroll horizontal de la página').toBeLessThanOrEqual(1)
}

async function snap(page: Page, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.mouse.move(0, 0)
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false })
}

test('Análisis de ventas: «Fecha de corte» con el calendario del kit', async ({ page, isMobile }) => {
  await login(page)
  await page.goto('/analytics/sales?tab=setup&sec=settings')
  const cutoff = page.locator('#sa-set-cutoff')
  await expect(cutoff).toBeVisible()
  // ya no es el <input type="date"> del navegador: texto con el formato de la compañía y el ícono del calendario
  await expect(cutoff).toHaveAttribute('type', 'text')
  await expect(page.locator('.datefield-btn').first()).toBeVisible()
  await cutoff.click()
  await expect(page.locator('.datepop')).toBeVisible()
  await noHScroll(page)
  const box = await cutoff.boundingBox()
  expect(box?.height ?? 0).toBeLessThan(48)
  await snap(page, `fecha-corte-${isMobile ? 'movil' : 'escritorio'}`)
  await page.keyboard.press('Escape')
  await expect(page.locator('.datepop')).toHaveCount(0)
})

test('Citas de muelle: fecha y hora con calendario y reloj', async ({ page, isMobile, request }) => {
  await enableModule(request, 'CROSSDOCK')   // nace apagado: sin él la pantalla dice «Módulo apagado»
  await login(page)
  await page.goto('/warehouse/cross-dock-plans?tab=appointments')
  await page.getByRole('button', { name: 'Nueva cita' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  // cada fecha y hora: el ícono del calendario y, en la hora, el ícono del reloj (sin la palabra «Calendario» en un botón)
  await expect(dialog.getByRole('button', { name: 'Elegir la hora' }).first()).toBeAttached()
  await expect(dialog.getByRole('button', { name: /^Calendario$/ })).toHaveCount(0)
  const time = dialog.getByLabel('Hora').first()
  const clock = dialog.getByRole('button', { name: 'Elegir la hora' }).first()
  const tb = await time.boundingBox()
  const cb = await clock.boundingBox()
  // el reloj va DENTRO del campo de la hora, a la derecha
  expect(cb && tb && cb.x > tb.x && cb.x + cb.width <= tb.x + tb.width + 1).toBeTruthy()
  await noHScroll(page)
  await snap(page, `cita-muelle-${isMobile ? 'movil' : 'escritorio'}`)
})
