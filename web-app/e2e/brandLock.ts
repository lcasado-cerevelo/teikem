// Candado para los recorridos que cambian la MARCA de la compañía de pruebas (Ajustes → Marca): es un solo ajuste compartido y el CI corre con 2
// procesos a la vez; si dos recorridos la cambian al mismo tiempo, uno devuelve «advance» mientras el otro espera ver «vino» (pasó en el CI,
// Lote 213). El candado es una carpeta en el directorio temporal (crearla es atómico): quien la crea tiene la marca hasta que la suelta.
import { mkdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const LOCK = join(tmpdir(), 'teikem-e2e-marca.lock')
const STALE_MS = 6 * 60_000   // un recorrido que murió con el candado puesto no bloquea a los demás para siempre

/** Toma el candado de la marca (espera hasta 5 minutos) y devuelve cómo soltarlo; úsese con try/finally. */
export async function lockBrand(): Promise<() => void> {
  const deadline = Date.now() + 5 * 60_000
  for (;;) {
    try {
      mkdirSync(LOCK)
      return () => rmSync(LOCK, { recursive: true, force: true })
    } catch {
      try {
        if (Date.now() - statSync(LOCK).mtimeMs > STALE_MS) rmSync(LOCK, { recursive: true, force: true })
      } catch {
        /* lo soltaron entre un intento y el otro */
      }
      if (Date.now() > deadline) throw new Error('No se pudo tomar el candado de la marca de la compañía en 5 minutos.')
      await new Promise((r) => setTimeout(r, 500))
    }
  }
}
