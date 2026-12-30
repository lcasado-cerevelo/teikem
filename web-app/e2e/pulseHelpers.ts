// Ayudante de los recorridos que leen el Pulso. La pantalla monta de inmediato solo las dos primeras secciones y las demás al acercarse a la
// pantalla (`LazySection`, src/features/analytics/Pulse.tsx): en el teléfono el Radar o los indicadores quedan muy abajo y no EXISTEN hasta que se
// baja, como hace la persona.
import { expect, type Locator, type Page } from '@playwright/test'

/** Baja hasta el panel `key` del Pulso ('RADAR', 'INDICATORS', 'CHARTS'…) y espera a que esté montado. Devuelve su sección. */
export async function scrollToPulsePanel(page: Page, key: string): Promise<Locator> {
  const section = page.locator(`.pulse-sec[data-panel="${key}"]`)
  await expect(section).toBeAttached({ timeout: 30_000 })
  // las secciones de arriba crecen al llegar sus datos y empujan a esta: se vuelve a bajar hasta que deja de ser el hueco vacío
  await expect(async () => {
    await section.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await expect(section.locator(':scope > :not([aria-hidden="true"])').first()).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  return section
}
