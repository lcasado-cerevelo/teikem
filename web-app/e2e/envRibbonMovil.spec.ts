// Cinta de ambiente en celular (2026-12-11): la pastilla roja de abajo («STAGING · base · Ambiente de pruebas: no es producción») tapaba la pantalla
// del teléfono. En ≤ 640 px debe quedar solo la etiqueta, chica y en la esquina, sin tapar los botones; en escritorio sigue completa.
// /health se simula (el servidor de desarrollo no lo reenvía al API); el inicio de sesión sí va al API real de pruebas.
// Correr: API_URL=http://localhost:5088 npx playwright test envRibbonMovil --no-deps --workers=1
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

import { login } from './staffHelpers'

test.use({ locale: 'es-PR' })
const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/frontend/env-cinta-capturas/', import.meta.url))

test('la cinta de ambiente no tapa la pantalla en el celular y sigue completa en escritorio', async ({ page, isMobile }) => {
  mkdirSync(SHOTS, { recursive: true })
  const tag = isMobile ? 'movil' : 'escritorio'
  await page.route('**/health', (r) => r.fulfill({ json: { status: 'ok', environment: 'STAGING', database: 'Teikem_Staging' } }))
  await page.goto('/login')
  const ribbon = page.locator('.env-ribbon')
  await expect(ribbon).toBeVisible()
  const box = (await ribbon.boundingBox())!
  if (isMobile) {
    expect(box.height, 'alto de la cinta en el celular').toBeLessThanOrEqual(24)
    expect(box.width, 'ancho de la cinta en el celular').toBeLessThanOrEqual(120)
    await expect(ribbon).toContainText('STAGING')
    await expect(ribbon.locator('.env-more').first()).toBeHidden()
    const entrar = (await page.getByRole('button', { name: 'Entrar' }).boundingBox())!
    const choca = box.x < entrar.x + entrar.width && box.x + box.width > entrar.x && box.y < entrar.y + entrar.height && box.y + box.height > entrar.y
    expect(choca, 'la cinta no debe tapar el botón Entrar').toBe(false)
  } else {
    await expect(ribbon).toContainText('Teikem_Staging')
    await expect(ribbon).toContainText('Ambiente de pruebas: no es producción')
  }
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, 'scroll horizontal').toBeLessThanOrEqual(1)
  await page.screenshot({ path: join(SHOTS, `cinta-login-${tag}.png`) })

  await login(page)
  await expect(page.locator('.env-ribbon')).toBeVisible()
  await page.screenshot({ path: join(SHOTS, `cinta-inicio-${tag}.png`) })
})