// Turnos entre recorridos: algunas cosas de la compañía de las pruebas son UNA sola (la foto vigente de cuentas por cobrar, el ajuste «maneja fotos de productos»)
// y dos recorridos que las cambian a la vez, cada uno en su trabajador de Playwright, se estropean el resultado. El que las usa toma el turno en `beforeAll`
// y lo suelta en `afterAll`; el otro espera. Es una carpeta en el temporal del sistema (mkdir es atómico) con el pid del dueño: si ese proceso ya no vive
// (corrida interrumpida), el turno se da por suelto.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dirOf = (name: string) => join(tmpdir(), `teikem-turno-${name}`)
const mine = new Set<string>()

function ownerAlive(dir: string): boolean {
  let pid: number
  try {
    pid = Number(readFileSync(join(dir, 'pid'), 'utf8'))
  } catch {
    return true // recién tomado: todavía no ha escrito su pid
  }
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Espera su turno (hasta `maxWaitMs`) y lo toma. El `beforeAll` que lo llama tiene que darse un tiempo mayor (`info.setTimeout`). */
export async function takeTurn(name: string, maxWaitMs = 20 * 60_000): Promise<void> {
  if (mine.has(name)) return
  const dir = dirOf(name)
  const until = Date.now() + maxWaitMs
  for (;;) {
    try {
      mkdirSync(dir)
      writeFileSync(join(dir, 'pid'), String(process.pid))
      mine.add(name)
      return
    } catch {
      if (!ownerAlive(dir)) {
        rmSync(dir, { recursive: true, force: true })
        continue
      }
      if (Date.now() > until) throw new Error(`No llegó el turno «${name}» en ${Math.round(maxWaitMs / 1000)} s: otro recorrido lo tiene (${dir}).`)
      await new Promise((r) => setTimeout(r, 500))
    }
  }
}

export function releaseTurn(name: string): void {
  if (!mine.delete(name)) return
  rmSync(dirOf(name), { recursive: true, force: true })
}
