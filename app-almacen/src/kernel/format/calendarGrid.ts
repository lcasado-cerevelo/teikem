// Reglas PURAS del calendario de los campos de fecha del aparato (CalendarButton, regla del dueño de FECHAS 2026-12-11): la cuadrícula de un mes, moverse de
// mes y si un día cae dentro de los límites. Fechas «YYYY-MM-DD» (día de calendario, sin zona). El calendario se dibuja con vistas de React Native: no hace
// falta un módulo nativo nuevo (ni un APK nuevo por una dependencia). Mismas reglas que web-app/src/kernel/format/dateInput.ts y app-cliente/.../calendarGrid.ts.

const pad = (n: number) => String(n).padStart(2, '0')

/** «YYYY-MM-DD» de un año, mes (0–11) y día. */
export const isoOf = (year: number, month: number, day: number) => `${String(year).padStart(4, '0')}-${pad(month + 1)}-${pad(day)}`

/** ¿Es un día que existe («2026-02-30» no)? */
export function isIsoDay(v: string | null | undefined): v is string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v ?? '').trim())
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
}

/** Mes que abre el calendario: el de la fecha (si es válida) o el de `today` («YYYY-MM-DD», el hoy de la compañía). */
export function viewOf(value: string | null | undefined, today: string): { year: number; month: number } {
  const v = isIsoDay(value) ? value : today
  return { year: Number(v.slice(0, 4)), month: Number(v.slice(5, 7)) - 1 }
}

/** Mes movido `delta` meses. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + month + delta
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 }
}

/** Semanas del mes (7 casillas cada una; `null` = casilla vacía). `weekStart` 0 = domingo. */
export function monthGrid(year: number, month: number, weekStart = 0): (string | null)[][] {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay()
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const lead = (first - weekStart + 7) % 7
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = 1; d <= days; d++) cells.push(isoOf(year, month, d))
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** ¿El día cae entre `min` y `max` (incluidos; vacío = sin límite)? */
export function inRange(iso: string, min?: string | null, max?: string | null): boolean {
  if (min && isIsoDay(min) && iso < min) return false
  if (max && isIsoDay(max) && iso > max) return false
  return true
}
