// Consultas directas a la base DESECHABLE de las pruebas, para lo que el API no expone (una columna interna, sembrar una fila de bitácora).
// Dos maneras de llegar a `sqlcmd`, la misma idea que SMOKE_SQL en los humos:
//   · E2E_SQL_RUN: el comando completo hasta antes de las opciones, p. ej. en el CI (el corredor no trae sqlcmd en /opt/mssql-tools18: se usa el
//     del contenedor de SQL Server):  E2E_SQL_RUN="docker exec <contenedor> /opt/mssql-tools18/bin/sqlcmd"
//   · sin la variable: el sqlcmd local, E2E_SQLCMD (la ruta, como en los Lotes 257 y 258) o /opt/mssql-tools18/bin/sqlcmd (scripts/dev-sqlserver.sh).
// Base: E2E_DB (o TEIKEM_E2E_DB), por omisión «Teikem», la del CI. Servidor y usuario: E2E_SQL_SERVER (localhost), E2E_SQL_USER (sa) y
// E2E_SQL_PASSWORD. Solo la base desechable de las pruebas: nunca TEST ni producción.
import { execFileSync } from 'node:child_process'

export const E2E_DB = process.env.E2E_DB ?? process.env.TEIKEM_E2E_DB ?? process.env.E2E_SQL_DB ?? 'Teikem'

/** Hay manera de llegar a la base desechable: el CI define E2E_SQL_RUN; en una máquina de desarrollo basta E2E_SQL_DB (o E2E_DB) con el sqlcmd local. */
export const SQL_AVAILABLE = Boolean(process.env.E2E_SQL_RUN || process.env.E2E_SQL_DB || process.env.E2E_DB || process.env.TEIKEM_E2E_DB)

/** Ejecuta `query` en la base de las pruebas y devuelve la salida de sqlcmd sin encabezados (-h -1 -W). `extra`: opciones adicionales (p. ej. ['-I']). */
export function sqlcmd(query: string, extra: string[] = []): string {
  const args = ['-S', process.env.E2E_SQL_SERVER ?? 'localhost', '-U', process.env.E2E_SQL_USER ?? 'sa', '-P', process.env.E2E_SQL_PASSWORD ?? 'Teikem_Dev_2026!', '-C', ...extra, '-d', E2E_DB, '-b', '-h', '-1', '-W', '-Q', query]
  const wrapper = (process.env.E2E_SQL_RUN ?? '').trim().split(/\s+/).filter(Boolean)
  const [cmd, ...pre] = wrapper.length > 0 ? wrapper : [process.env.E2E_SQLCMD ?? '/opt/mssql-tools18/bin/sqlcmd']
  // Un choque pasajero con el API (interbloqueo, bloqueo en espera) no debe tumbar un recorrido: se reintenta, y si falla se muestra lo que dijo sqlcmd
  let last = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return execFileSync(cmd, [...pre, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString()
    } catch (e) {
      const err = e as { stdout?: Buffer; stderr?: Buffer; message?: string }
      last = `${err.stdout?.toString() ?? ''}${err.stderr?.toString() ?? ''}`.trim() || (err.message ?? '')
      if (attempt < 3) execFileSync('sleep', ['2'])
    }
  }
  throw new Error(`sqlcmd falló tres veces: ${last}\n${query}`)
}
